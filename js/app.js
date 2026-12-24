import * as E from './engine.js';
import { PACKS } from './words.js';
import { openDb } from './db.js';
import { morphChildren } from './morph.js';
import { createHost, DEFAULT_SETTINGS, namedPlayers } from './host.js';
import qrcode from './vendor/qrcode.mjs';

const AVATARS = ['🐯', '🦚', '🐘', '🐒', '🦁', '🐮', '🐍', '🦜', '🐻', '🐼', '🦊', '🐸', '🐙', '🦄', '🐔', '🐶', '🐱', '🐭', '🐨', '🐧', '🦉', '🐢', '🐝', '🦀'];
const LS_ME = 'cr_me', LS_ROOM = 'cr_room';
const $app = document.getElementById('app');
const rng = E.makeRng();

const S = {
  db: null, host: null, view: 'boot',
  me: loadMe(),
  code: null, pub: null, sec: null, allSec: null, joined: false,
  unsub: [], allSecUnsub: null, lastKey: null,
  connected: false, everConnected: false, busy: false,
  ui: { join: '', err: '', name: '', av: null, after: null, sheet: null, sel: null, det: [], detSent: false, guess: '', peek: false, peeked: {}, toast: null, custom: null }
};

// ---------------- helpers ----------------
function loadMe() {
  let me = {};
  try { me = JSON.parse(localStorage.getItem(LS_ME) || '{}') || {}; } catch (e) { me = {}; }
  if (!me.id || !/^[a-z0-9]{8,}$/.test(me.id)) {
    const a = new Uint32Array(2); crypto.getRandomValues(a);
    me.id = a[0].toString(36) + a[1].toString(36).padStart(7, '0');
  }
  if (!AVATARS.includes(me.av)) me.av = AVATARS[Math.floor(Math.random() * AVATARS.length)];
  me.name = typeof me.name === 'string' ? me.name : '';
  localStorage.setItem(LS_ME, JSON.stringify(me));
  return me;
}
function saveMe() { localStorage.setItem(LS_ME, JSON.stringify(S.me)); }

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function colorOf(pid) {
  const i = AVATARS.indexOf(person(pid).av);
  if (i >= 0) return 'c' + (i % 6);
  let h = 2166136261; for (const ch of String(pid)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return 'c' + (h % 6);
}
// Shrinks big display words so long names never break mid-word.
function sizeClass(word) {
  const w = String(word || '');
  const longest = Math.max(0, ...w.split(/\s+/).map(t => t.length));
  if (longest >= 12 || w.length > 26) return 'xlong';
  if (longest >= 9 || w.length > 16) return 'long';
  return '';
}
function person(pid) {
  const g = S.pub && S.pub.game, pl = S.pub && S.pub.players;
  return (pl && pl[pid] && pl[pid].name && pl[pid]) || (g && g.names && g.names[pid]) ||
    (pid === S.me.id ? { name: S.me.name || 'You', av: S.me.av } : { name: 'Someone', av: '👤' });
}
const nameOf = pid => esc(person(pid).name);
function av(pid, cls = '') { return `<span class="av ${colorOf(pid)} ${cls}" aria-hidden="true">${person(pid).av || '👤'}</span>`; }
function cleanName(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 16); }
const roleTeam = r => (E.ROLE_INFO[r] || {}).team || 'civ';
const roleName = r => (E.ROLE_INFO[r] || { name: r }).name;
function list(names) { return names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]; }

function toast(msg) {
  if (!msg) return;
  const id = Date.now();
  S.ui.toast = { msg, id };
  render();
  setTimeout(() => { if (S.ui.toast && S.ui.toast.id === id) { S.ui.toast = null; render(); } }, 2800);
}
function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* ignore */ } }
function withTimeout(p, ms) { return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]); }
async function safe(fn) {
  try { await fn(); } catch (e) { console.error(e); toast("Couldn't reach the room. Check your internet and try again."); }
}

function shareUrl() {
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('room', S.code);
  if (new URLSearchParams(location.search).has('dev')) u.searchParams.set('dev', '');
  return u.toString().replace('dev=&', 'dev&').replace(/dev=$/, 'dev');
}
function updateUrl(code) {
  const u = new URL(location.href);
  if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');
  history.replaceState(null, '', u.toString().replace(/dev=(&|$)/, 'dev$1'));
}

// ---------------- derived state ----------------
function ctx() {
  const pub = S.pub || {};
  const g = pub.game || null;
  const me = S.me.id;
  const isHost = !!(pub.meta && pub.meta.host === me);
  const inGame = !!(g && (g.players || []).includes(me));
  const alive = !!(inGame && g.alive && g.alive[me]);
  const s = { ...DEFAULT_SETTINGS, ...(pub.settings || {}) };
  return { pub, g, me, isHost, inGame, alive, s, hostName: pub.meta ? nameOf(pub.meta.host) : '' };
}
const aliveIds = g => (g.players || []).filter(p => g.alive && g.alive[p]);

// ---------------- rendering ----------------
let raf = 0;
function render() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; renderNow(); });
}
function renderNow() {
  const tpl = document.createElement('template');
  tpl.innerHTML = view();
  morphChildren($app, tpl.content);
  keepAwake(!!(S.code && S.pub && S.pub.game));
}

function view() {
  let html;
  if (S.view === 'boot') html = `<div class="screen" data-key="boot"><div class="loading"><div><div class="spinner"></div>Loading…</div></div></div>`;
  else if (S.view === 'nodb') html = noDbView();
  else if (S.view === 'profile') html = profileView();
  else if (S.view === 'room') html = roomView();
  else html = homeView();
  return html + sheetView() + (S.ui.toast ? `<div class="toast" role="status" data-key="toast-${S.ui.toast.id}">${esc(S.ui.toast.msg)}</div>` : '');
}

function ticket({ word, sub, top = 'Admit one', stubPid, stubText = '', cover, open = true, cls = '', stamp, holdable }) {
  const long = open ? ' ' + sizeClass(word) : '';
  return `<div class="ticket ${cls} ${open ? 'open' : ''}" ${holdable ? 'data-peek role="button" tabindex="0" aria-label="Hold to see your card"' : ''}>
    <div class="ticket-main">
      <div class="ticket-top"><span>${esc(top)}</span><span>Drishyam</span></div>
      <div class="ticket-word${long}">${open ? esc(word) : '&nbsp;'}</div>
      <div class="ticket-sub">${open ? esc(sub || '') : '&nbsp;'}</div>
    </div>
    <div class="ticket-stub">${stubPid ? av(stubPid) : ''}<span>${esc(stubText)}</span></div>
    ${cover ? `<div class="cover"><div><b>Hold</b>${esc(cover)}</div></div>` : ''}
    ${stamp ? `<div class="stamp ${stamp.team}" data-key="stamp-${esc(stamp.key)}">${esc(stamp.text)}</div>` : ''}
  </div>`;
}

function myCard({ forceNotes = false } = {}) {
  const { g } = ctx();
  const sec = S.sec;
  if (!sec || !g || sec.no !== g.no) return `<div class="loading"><div><div class="spinner"></div>Dealing cards…</div></div>`;
  const open = S.ui.peek;
  const isMW = sec.role === E.ROLE.MW;
  const word = isMW ? 'Mr. White' : sec.word;
  const sub = isMW ? 'No word for you. Blend in.' : 'Your secret word';
  const t = ticket({
    word, sub, top: `Game ${g.no}`, stubPid: S.me.id, stubText: S.code,
    cover: open ? null : 'to see your word', open, holdable: true, cls: S.ui.peek ? 'flat' : ''
  });
  const seen = forceNotes || S.ui.peeked[g.no];
  const notes = [];
  if (!seen) notes.push(`<div class="note hidden-note">Your card details show up after you've had a look.</div>`);
  else {
    if (sec.role === E.ROLE.MW) notes.push(note('🎩', `<b>You're Mr. White.</b> Everyone else has a word, you don't. Listen, bluff a clue, and if you're caught, guess the civilians' word to win.`));
    else if (sec.role === E.ROLE.JESTER) notes.push(note('🃏', `<b>You're the Jester.</b> Your word is the civilians' word. Act suspicious and get yourself voted out to win +${E.POINTS.jester}.`));
    else if (sec.role === E.ROLE.DET) notes.push(note('🔍', `<b>You're the Detective,</b> a civilian. Once per game, open this card to check if two players share a word.`));
    else notes.push(note('🤫', `Describe your word without saying it. Someone here has a different word, and you might be them.`));
    if (sec.lover) notes.push(note('💞', `<b>You're secretly paired with ${esc(sec.loverName || person(sec.lover).name)}.</b> If one of you is voted out, the other leaves too. Both survive to the end for +${E.POINTS.lovers} each.`));
  }
  return `<div class="ticket-wrap">${t}<div class="role-notes">${notes.join('')}</div></div>`;
}
const note = (e, html) => `<div class="note"><span class="e" aria-hidden="true">${e}</span><div>${html}</div></div>`;

function topbar(mid, { card = true } = {}) {
  const { inGame } = ctx();
  return `<div class="topbar" data-key="topbar"><div class="bar">
      <button class="code-chip" data-act="sheet" data-v="invite" aria-label="Room ${S.code}. Invite friends"><span class="tag">Room</span>${S.code}</button>
      <div class="bar-mid">${mid}</div>
      ${card && inGame && S.sec && S.pub.game && S.sec.no === S.pub.game.no ? `<button class="card-btn" data-act="sheet" data-v="card">🎟️ My card</button>` : ''}
      <button class="icon-btn" data-act="sheet" data-v="menu" aria-label="Menu">☰</button>
    </div><div class="bunting"></div></div>`;
}

function banners() {
  const { pub, isHost } = ctx();
  let b = '';
  if (S.everConnected && !S.connected) b += `<div class="banner warn-b" data-key="b-net"><span>📡</span><span class="grow">Reconnecting… your moves will sync when you're back.</span></div>`;
  if (pub.meta && !isHost) {
    const h = pub.players && pub.players[pub.meta.host];
    if (!h || !h.name || h.on === false) {
      b += `<div class="banner" data-key="b-host"><span>👑</span><span class="grow">${h && h.name ? `${nameOf(pub.meta.host)}, the host, is away.` : 'The host left.'} The game waits for the host.</span><button class="btn btn-paper btn-sm" data-act="takeover">Take over</button></div>`;
    }
  }
  return b;
}

// ---------------- screens ----------------
function homeView() {
  const named = !!S.me.name;
  const code = S.ui.join;
  return `<div class="screen home" data-key="home"><div class="bunting"></div><div class="body">
    <div class="home-title">
      <h1 class="display h-xl">Drishyam<span>Game</span></h1>
      <p class="lede">Everyone gets the same secret word. Almost. Sniff out the ones with a different word before they fool you.</p>
    </div>
    ${ticket({ word: 'Vada Pav', sub: 'or was it Dabeli?', top: 'Admit one', stubPid: S.me.id, stubText: 'Tonight' })}
    ${named ? `<button class="me-chip" data-act="profile" data-v="edit-home">${av(S.me.id, 'sm')}<span>Playing as ${esc(S.me.name)}</span><span class="small">Edit</span></button>` : ''}
    <div class="invite">
      <button class="btn btn-primary btn-block" data-act="create" ${S.busy ? 'disabled' : ''}>Create a room</button>
      <div class="join-row">
        <label class="sr" for="join-code">Room code</label>
        <input id="join-code" class="code-input" data-in="join" value="${esc(code)}" placeholder="CODE" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go">
        <button class="btn btn-paper" data-act="join" ${code.length === 4 && !S.busy ? '' : 'disabled'}>Join</button>
      </div>
      ${S.ui.err ? `<p class="err" role="alert">${esc(S.ui.err)}</p>` : ''}
    </div>
    <button class="link-btn" data-act="sheet" data-v="rules" style="align-self:flex-start">How to play</button>
  </div></div>`;
}

function profileView() {
  const name = S.ui.name;
  const ok = cleanName(name).length > 0;
  const label = S.ui.after === 'create' ? 'Create room' : S.ui.after === 'join' ? 'Join room' : 'Save';
  return `<div class="screen" data-key="profile"><div class="bunting"></div><div class="body">
    <div class="phase-head"><h2 class="display h-lg">Who's playing?</h2><p class="lede">Your friends will see this name and face.</p></div>
    <div class="field"><label for="pname">Your name</label>
      <input id="pname" class="text-input" data-in="name" value="${esc(name)}" maxlength="16" autocomplete="nickname" placeholder="e.g. Shreyas" enterkeyhint="done"></div>
    <div class="field"><label>Pick a face</label>
      <div class="avatar-grid">${AVATARS.map(a => `<button data-act="pickav" data-v="${a}" aria-pressed="${S.ui.av === a}" aria-label="Avatar ${a}">${a}</button>`).join('')}</div></div>
  </div>
  <div class="dock"><div class="row">
    <button class="btn btn-ghost" data-act="profile-cancel">Back</button>
    <button class="btn btn-primary" data-act="profile-save" ${ok && !S.busy ? '' : 'disabled'}>${label}</button>
  </div></div></div>`;
}

function noDbView() {
  return `<div class="screen" data-key="nodb"><div class="bunting"></div><div class="body">
    <h1 class="display h-xl">Drishyam<span style="color:var(--marigold)"> Game</span></h1>
    <div class="panel"><p style="margin:0 0 8px;font-weight:700">This copy isn't connected to a game server yet.</p>
    <p class="small" style="margin:0">Open <b>config.js</b>, paste your Firebase settings, and upload it again. The steps are in SETUP.md.</p></div>
  </div></div>`;
}

function roomView() {
  if (!S.pub) return `<div class="screen" data-key="room-loading"><div class="loading"><div><div class="spinner"></div>Joining room…</div></div></div>`;
  const { g, inGame } = ctx();
  let inner;
  if (!g) inner = lobbyView();
  else if (!inGame) inner = spectatorView();
  else inner = ({ reveal: revealView, describe: describeView, discuss: discussView, vote: voteView, result: resultView, mrwhite: mrWhiteView, over: overView }[g.phase] || spectatorView)();
  const key = g ? `g${g.no}-${g.phase}-${g.round}-${(g.vote && g.vote.attempt) || 0}` : 'lobby';
  return `<div class="screen room" data-key="${key}">${inner}</div>`;
}

// ---------- lobby ----------
function lobbyView() {
  const { pub, isHost, s, me } = ctx();
  const ids = namedPlayers(pub);
  const n = ids.length;
  const pool = E.buildPool(s).length;
  const err = E.validateSetup(n, s, pool);
  const dis = isHost ? '' : 'disabled';
  const maxUc = Math.max(0, Math.ceil((n - 2 * (s.mw ? 1 : 0) - (s.jester ? 1 : 0)) / 2) - 1);
  const scores = pub.scores || {};
  const hasScores = Object.keys(scores).length > 0;
  const customText = S.ui.custom !== null && isHost ? S.ui.custom : (s.custom || '');

  const players = ids.map(pid => {
    const p = pub.players[pid];
    return `<li class="prow ${p.on === false ? 'off' : ''}" data-key="p-${pid}">${av(pid)}<span class="nm">${esc(p.name)}</span>
      ${pid === pub.meta.host ? '<span class="tagx host">Host</span>' : ''}${pid === me ? '<span class="tagx you">You</span>' : ''}
      ${isHost && pid !== me ? `<button class="kick" data-act="kick" data-v="${pid}" aria-label="Remove ${esc(p.name)}">✕</button>` : ''}</li>`;
  }).join('');

  const roleRow = (key, emoji, title, desc) => `<div class="set-row"><span class="role-emoji" aria-hidden="true">${emoji}</span>
    <div class="lbl"><b>${title}</b><span>${desc}</span></div>
    <button class="toggle" data-act="set" data-k="${key}" data-v="${!s[key]}" aria-pressed="${!!s[key]}" aria-label="${title}" ${dis}></button></div>`;

  return `${topbar('Lobby')}${banners()}<div class="body">
    <section class="invite enter">
      <h2 class="display h-lg">Get everyone in</h2>
      <div class="room-code" aria-label="Room code ${S.code}">${S.code.split('').map(c => `<span>${c}</span>`).join('')}</div>
      <p class="lede">Friends open your link or type this code on their phone.</p>
      <div class="row"><button class="btn btn-primary btn-sm" data-act="share">Share invite</button><button class="btn btn-paper btn-sm" data-act="sheet" data-v="invite">Show QR code</button></div>
    </section>

    <section><h3 class="section-title">Players (${n})<span class="small">3 to 20</span></h3><ul class="plist">${players}</ul>
      <button class="link-btn" data-act="profile" data-v="edit-room">Change my name or face</button></section>

    <section class="panel">
      <h3 class="section-title">Infiltrators<span class="small">${isHost ? (s.auto ? `Suggested for ${n} players` : `<button class="link-btn" data-act="set" data-k="auto" data-v="true" style="padding:0">Use suggested</button>`) : 'Host sets these'}</span></h3>
      <div class="set-row"><span class="role-emoji" aria-hidden="true">🕵️</span><div class="lbl"><b>Undercover</b><span>Gets a slightly different word</span></div>
        <div class="stepper"><button data-act="uc" data-v="-1" aria-label="Fewer undercovers" ${isHost && s.uc > 0 ? '' : 'disabled'}>−</button><output>${s.uc}</output><button data-act="uc" data-v="1" aria-label="More undercovers" ${isHost && s.uc < Math.max(maxUc, 1) ? '' : 'disabled'}>+</button></div></div>
      <div class="set-row"><span class="role-emoji" aria-hidden="true">🎩</span><div class="lbl"><b>Mr. White</b><span>Gets no word at all and has to bluff</span></div>
        <button class="toggle" data-act="set" data-k="mw" data-v="${!s.mw}" aria-pressed="${!!s.mw}" aria-label="Mr. White" ${dis}></button></div>
    </section>

    <section class="panel">
      <h3 class="section-title">Extra roles<span class="small">Optional</span></h3>
      ${roleRow('jester', '🃏', 'Jester', `Has the real word but wins (+${E.POINTS.jester}) by getting voted out`)}
      ${roleRow('detective', '🔍', 'Detective', 'A civilian who can check, once, whether two players share a word')}
      ${roleRow('lovers', '💞', 'Lovers', `Two secret partners. One goes out, both go. Survive together for +${E.POINTS.lovers}`)}
    </section>

    <section class="panel">
      <h3 class="section-title">Word packs<span class="small">${pool} pairs</span></h3>
      <div class="chips">${PACKS.map(p => `<button class="chip" data-act="pack" data-v="${p.id}" aria-pressed="${!!(s.packs && s.packs[p.id])}" ${dis}>${p.emoji} ${p.name}</button>`).join('')}</div>
      <div style="height:14px"></div>
      <div class="seg" role="group" aria-label="Word language">
        <button data-act="set" data-k="lang" data-v="mix" aria-pressed="${s.lang !== 'en'}" ${dis}>English + Hinglish</button>
        <button data-act="set" data-k="lang" data-v="en" aria-pressed="${s.lang === 'en'}" ${dis}>English only</button>
      </div>
      <div style="height:12px"></div>
      <details class="more" ${s.custom ? 'open' : ''}><summary>Add your own words</summary>
        <p class="small" style="margin:6px 0 8px">One pair per line, like <b>Goa, Gokarna</b>. Inside jokes welcome.</p>
        <textarea class="words" data-in="custom" placeholder="Goa, Gokarna&#10;Maggi, Pasta" ${dis}>${esc(customText)}</textarea>
        <div class="set-row"><div class="lbl"><b>Only use our words</b><span>Skip the packs above</span></div>
          <button class="toggle" data-act="set" data-k="customOnly" data-v="${!s.customOnly}" aria-pressed="${!!s.customOnly}" aria-label="Only use our words" ${dis}></button></div>
      </details>
    </section>

    ${hasScores ? `<section><h3 class="section-title">Room leaderboard</h3>${leaderboard()}</section>` : ''}
  </div>
  <div class="dock">
    ${isHost
      ? `${err ? `<p class="warn" role="status">${esc(err)}</p>` : ''}<button class="btn btn-primary btn-block" data-act="start" ${err ? 'disabled' : ''}>Start game</button>`
      : `<p class="hint">Waiting for ${ctx().hostName} to start the game…</p>`}
  </div>`;
}

function leaderboard(deltas) {
  const { pub } = ctx();
  const scores = pub.scores || {};
  const ids = Array.from(new Set([...Object.keys(scores), ...namedPlayers(pub)])).filter(p => person(p).name !== 'Someone');
  ids.sort((a, b) => (scores[b] || 0) - (scores[a] || 0));
  let rank = 0, prev = null;
  return `<ol class="plist">${ids.map((pid, i) => {
    const sc = scores[pid] || 0;
    if (sc !== prev) { rank = i + 1; prev = sc; }
    const d = deltas && deltas[pid];
    return `<li class="prow ${rank === 1 && sc > 0 ? 'now' : ''}" data-key="lb-${pid}"><span class="num">${rank}</span>${av(pid)}<span class="nm">${nameOf(pid)}</span>
      ${d ? `<span class="delta">+${d}</span>` : ''}<span class="score">${sc}</span></li>`;
  }).join('')}</ol>`;
}

// ---------- in game ----------
function spectatorView() {
  const { g } = ctx();
  return `${topbar(`Game ${g.no}`, { card: false })}${banners()}<div class="body">
    <div class="phase-head"><span class="kicker">Game in progress</span><h2 class="display h-lg">You're in for the next game</h2>
      <p class="lede">This one started before you joined. Watch the drama and you'll be dealt in next time.</p></div>
    ${statusList(g)}
  </div>`;
}

function statusList(g) {
  return `<ul class="plist">${(g.players || []).map(pid => `<li class="prow ${g.alive[pid] ? '' : 'dead'}" data-key="s-${pid}">${av(pid, g.alive[pid] ? '' : 'dead')}<span class="nm">${nameOf(pid)}</span>${g.alive[pid] ? '' : `<span class="tagx">${g.left && g.left[pid] ? 'Left' : 'Out'}</span>`}</li>`).join('')}</ul>`;
}

function revealView() {
  const { g, pub, me, isHost } = ctx();
  const ready = pub.ready || {};
  const ids = aliveIds(g);
  const readyN = ids.filter(p => ready[p] === g.no).length;
  const amReady = ready[me] === g.no;
  const seen = S.ui.peeked[g.no];
  return `${topbar(`Game ${g.no}`, { card: false })}${banners()}<div class="body">
    <div class="phase-head"><span class="kicker">Game ${g.no}</span><h2 class="display h-lg">Your secret card</h2>
      <p class="lede">Hold the ticket to see your word. Tilt your phone away from nosy neighbours.</p></div>
    ${myCard()}
  </div>
  <div class="dock">
    ${amReady
      ? `<p class="hint">Waiting for others: ${readyN} of ${ids.length} ready</p><div class="facepile" style="justify-content:center">${ids.map(p => av(p, ready[p] === g.no ? 'ok' : 'wait')).join('')}</div>`
      : `<button class="btn btn-primary btn-block" data-act="ready" ${seen ? '' : 'disabled'}>${seen ? 'Got it' : 'Hold the ticket first'}</button>`}
    ${isHost && amReady && readyN < ids.length ? `<button class="btn btn-ghost" data-act="host" data-v="everyoneReady">Start without waiting</button>` : ''}
  </div>`;
}

function describeView() {
  const { g, me, isHost, alive } = ctx();
  const order = g.order || [];
  const cur = order[g.turn];
  const mine = cur === me;
  const rows = order.map((pid, i) => {
    const cls = i === g.turn ? 'now' : i < g.turn ? 'done' : '';
    return `<li class="prow ${cls}" data-key="o-${pid}"><span class="num">${i < g.turn ? '✓' : i + 1}</span>${av(pid)}<span class="nm">${nameOf(pid)}</span>${pid === me ? '<span class="tagx you">You</span>' : ''}</li>`;
  }).join('');
  return `${topbar(`Round ${g.round}`)}${banners()}<div class="body">
    <div class="phase-head"><span class="kicker">Round ${g.round}</span><h2 class="display h-lg">Describe your word</h2>
      <p class="lede">One short clue each, out loud. Never say the word itself.</p></div>
    ${!alive ? note('👻', "You're out of this game. Keep watching, and no hints!") : ''}
    ${cur ? (mine
      ? `<div class="spot pulse" data-key="spot-me-${g.round}-${g.turn}">${av(me, 'lg')}<div><div class="display">Your turn</div><p>Give your clue, then tap “I'm done”.</p></div></div>`
      : `<div class="spot" style="background:var(--paper)" data-key="spot-${cur}">${av(cur, 'lg')}<div><div class="display">${nameOf(cur)}</div><p>is giving a clue. Listen closely.</p></div></div>`) : ''}
    <ul class="plist">${rows}</ul>
  </div>
  <div class="dock">
    ${mine ? `<button class="btn btn-primary btn-block" data-act="done">I'm done</button>` : `<p class="hint">Speaking order: ${g.turn + 1} of ${order.length}</p>`}
    ${isHost && !mine && cur ? `<button class="btn btn-ghost" data-act="host" data-v="skipTurn">Skip ${nameOf(cur)}</button>` : ''}
  </div>`;
}

function discussView() {
  const { g, isHost, alive, hostName } = ctx();
  const ids = aliveIds(g);
  return `${topbar(`Round ${g.round}`)}${banners()}<div class="body">
    <div class="phase-head"><span class="kicker">Round ${g.round}</span><h2 class="display h-lg">Who sounded off?</h2>
      <p class="lede">Argue it out. Whose clue didn't quite fit? ${isHost ? 'Open the vote when everyone is ready.' : `${hostName} opens the vote when you're ready.`}</p></div>
    ${!alive ? note('👻', "You're out of this game. Enjoy the show.") : ''}
    <ul class="plist">${ids.map(pid => `<li class="prow" data-key="d-${pid}">${av(pid)}<span class="nm">${nameOf(pid)}</span></li>`).join('')}</ul>
  </div>
  <div class="dock">${isHost ? `<button class="btn btn-rani btn-block" data-act="host" data-v="startVote">Open the vote</button>` : `<p class="hint">Waiting for ${hostName} to open the vote…</p>`}</div>`;
}

function voteView() {
  const { g, pub, me, isHost, alive } = ctx();
  const v = g.vote || { id: '', attempt: 1 };
  const votes = pub.votes || {};
  const ids = aliveIds(g);
  const voted = ids.filter(p => votes[p] && votes[p].id === v.id);
  const mineVote = votes[me] && votes[me].id === v.id ? votes[me].t : null;
  const cands = (v.cands && v.cands.length ? v.cands : ids).filter(p => p !== me && g.alive[p]);
  const sel = S.ui.sel && cands.includes(S.ui.sel) ? S.ui.sel : mineVote;
  const tie = v.attempt === 2;
  let btn = '';
  if (alive) {
    if (!sel) btn = `<button class="btn btn-rani btn-block" disabled>Tap someone to vote</button>`;
    else if (sel === mineVote) btn = `<button class="btn btn-paper btn-block" disabled>You voted for ${nameOf(sel)}</button>`;
    else btn = `<button class="btn btn-rani btn-block" data-act="vote" data-v="${sel}">${mineVote ? 'Change vote to' : 'Vote out'} ${nameOf(sel)}</button>`;
  }
  return `${topbar(`Round ${g.round}`)}${banners()}<div class="body">
    <div class="phase-head"><span class="kicker">${tie ? 'Tie-breaker' : `Round ${g.round} vote`}</span>
      <h2 class="display h-lg">${tie ? "It's a tie. Vote again" : 'Vote someone out'}</h2>
      <p class="lede">${tie ? `Only between ${list((v.cands || []).map(nameOf))}.` : 'Pick the player you think has a different word. Votes stay secret until everyone is in.'}</p></div>
    ${alive
      ? `<div class="vote-grid">${cands.map(pid => `<button class="vote-tile" data-key="v-${pid}" data-act="sel" data-v="${pid}" aria-pressed="${sel === pid}">${av(pid, 'lg')}<span>${nameOf(pid)}</span>${mineVote === pid ? '<span class="mine">Your vote</span>' : ''}</button>`).join('')}</div>`
      : note('👻', "You're out, so you can't vote. Watch who they pick.")}
  </div>
  <div class="dock">
    <p class="hint">${voted.length} of ${ids.length} voted</p>
    <div class="facepile" style="justify-content:center">${ids.map(p => av(p, voted.includes(p) ? 'ok' : 'wait')).join('')}</div>
    ${btn}
    ${isHost && voted.length < ids.length ? `<button class="btn btn-ghost" data-act="host" data-v="closeVote">Close voting now</button>` : ''}
  </div>`;
}

function tallyView(r) {
  const by = {};
  for (const [voter, t] of Object.entries(r.votes || {})) (by[t] = by[t] || []).push(voter);
  const rows = Object.keys(by).sort((a, b) => by[b].length - by[a].length);
  if (!rows.length) return '';
  const max = by[rows[0]].length;
  return `<section><h3 class="section-title">How everyone voted</h3><div class="tally">${rows.map(t =>
    `<div class="tally-row ${by[t].length === max ? 'top' : ''}" data-key="t-${t}">${av(t, 'sm')}<span class="nm">${nameOf(t)}</span><span class="arrow">${by[t].length}</span>
      <div class="facepile">${by[t].map(v => av(v, 'sm')).join('')}</div></div>`).join('')}</div></section>`;
}

function resultView() {
  const { g, isHost, hostName } = ctx();
  const r = g.result || {};
  let hero;
  if (r.out && r.out.length) {
    const main = r.out[0];
    const votesFor = Object.values(r.votes || {}).filter(t => t === main.pid).length;
    const role = main.role;
    hero = `<div class="result-hero"><span class="kicker" style="color:var(--marigold);font-weight:700">Round ${g.round} result</span>
      <h2 class="big-news">${nameOf(main.pid)} is out</h2></div>
      <div class="ticket-wrap shake-wrap">${ticket({ word: person(main.pid).name, sub: `${votesFor} vote${votesFor === 1 ? '' : 's'}`, top: 'Voted out', stubPid: main.pid, stubText: `Round ${g.round}`, cls: 'shake', stamp: { team: roleTeam(role), text: roleName(role), key: r.id } })}</div>`;
    if (r.out[1]) {
      const l = r.out[1];
      hero += note('💔', `<b>${nameOf(l.pid)}</b> was secretly in love with ${nameOf(main.pid)} and leaves too. ${nameOf(l.pid)} was <span class="rtag ${roleTeam(l.role)}">${roleName(l.role)}</span>`);
    }
    if (r.jester) hero += note('🃏', `<b>The Jester fooled you!</b> ${nameOf(r.jester)} wanted to be voted out and scores +${E.POINTS.jester}. The game goes on.`);
    if (r.next === 'mrwhite') hero += note('🎩', `<b>${nameOf(r.mw)}</b> was Mr. White and gets one guess at the civilians' word. A right guess wins the game.`);
  } else if (r.next === 'revote') {
    hero = `<div class="result-hero"><span class="kicker" style="color:var(--marigold);font-weight:700">Round ${g.round} result</span><h2 class="big-news">It's a tie!</h2>
      <p class="lede">${list((r.tie || []).map(nameOf))} got the same number of votes. Quick re-vote between them.</p></div>`;
  } else {
    const none = !(r.tie && r.tie.length);
    hero = `<div class="result-hero"><span class="kicker" style="color:var(--marigold);font-weight:700">Round ${g.round} result</span><h2 class="big-news">${none ? 'No votes' : 'Tie again'}</h2>
      <p class="lede">Nobody leaves this round. Next round, same words.</p></div>`;
  }
  const label = { revote: 'Start the re-vote', mrwhite: "Hear Mr. White's guess", over: 'See who won', continue: 'Next round' }[r.next] || 'Continue';
  return `${topbar(`Round ${g.round}`)}${banners()}<div class="body">${hero}${tallyView(r)}</div>
  <div class="dock">${isHost ? `<button class="btn btn-primary btn-block" data-act="host" data-v="continueFromResult">${label}</button>` : `<p class="hint">Waiting for ${hostName}…</p>`}</div>`;
}

function mrWhiteView() {
  const { g, me, isHost, hostName } = ctx();
  const mw = g.mw || {};
  const mine = mw.pid === me;
  let body, dock;
  if (mw.guess == null) {
    if (mine) {
      body = `<div class="phase-head"><span class="kicker">Mr. White's last chance</span><h2 class="display h-lg">Your one guess</h2>
        <p class="lede">What's the civilians' word? Get it right and you win the whole game.</p></div>
        <label class="sr" for="mwguess">Your guess</label>
        <input id="mwguess" class="guess-input" data-in="guess" value="${esc(S.ui.guess)}" maxlength="40" autocomplete="off" placeholder="Type the word" enterkeyhint="send">`;
      dock = `<button class="btn btn-primary btn-block" data-act="guess" ${S.ui.guess.trim() ? '' : 'disabled'}>Lock in my guess</button>`;
    } else {
      body = `<div class="result-hero"><span class="kicker" style="color:var(--marigold);font-weight:700">Mr. White's last chance</span>
        <h2 class="big-news">${nameOf(mw.pid)} is guessing…</h2><p class="lede">If Mr. White names the civilians' word, he steals the win. Poker faces, everyone.</p></div>
        <div class="spot" style="background:var(--paper)">${av(mw.pid, 'lg')}<div><div class="display">Mr. White 🎩</div><p>is thinking hard…</p></div></div>`;
      dock = isHost ? `<button class="btn btn-ghost" data-act="host" data-v="skipGuess">Skip the guess</button>` : `<p class="hint">Waiting for the guess…</p>`;
    }
  } else {
    const shown = mw.guess && mw.guess !== '—';
    body = `<div class="result-hero"><span class="kicker" style="color:var(--marigold);font-weight:700">Mr. White's guess</span>
      <h2 class="big-news">Not quite!</h2>
      <p class="lede">${shown ? `${nameOf(mw.pid)} guessed “${esc(mw.guess)}”.` : `${nameOf(mw.pid)} didn't guess in time.`} The game goes on.</p></div>`;
    dock = isHost
      ? `<button class="btn btn-primary btn-block" data-act="host" data-v="afterGuess">Continue</button>
         ${shown ? `<button class="btn btn-ghost" data-act="host" data-v="acceptGuess">It was right, just misspelled</button>` : ''}`
      : `<p class="hint">Waiting for ${hostName}…</p>`;
  }
  return `${topbar(`Round ${g.round}`)}${banners()}<div class="body">${body}</div><div class="dock">${dock}</div>`;
}

function overView() {
  const { g, isHost, hostName } = ctx();
  const o = g.over || {};
  const pts = o.points || {};
  const lovers = o.lovers || [];
  const jw = g.jesterWins || {};
  const banner = {
    civilians: `<div class="win-banner civ"><div class="display">Civilians win!</div><p>The infiltrators got caught.</p></div>`,
    infiltrators: `<div class="win-banner infil"><div class="display">Infiltrators win!</div><p>They blended in and nobody noticed.</p></div>`,
    mrwhite: `<div class="win-banner mw"><div class="display">Mr. White wins!</div><p>${g.mw && g.mw.pid ? nameOf(g.mw.pid) : 'Mr. White'} guessed the word${o.mwGuess ? ` (“${esc(o.mwGuess)}”)` : ''} with no word at all.</p></div>`
  }[o.winner] || '';
  const order = (g.players || []).slice().sort((a, b) => {
    const ta = roleTeam((o.roles || {})[a]), tb = roleTeam((o.roles || {})[b]);
    const rank = { infil: 0, solo: 1, civ: 2 };
    return rank[ta] - rank[tb];
  });
  const who = order.map(pid => {
    const role = (o.roles || {})[pid];
    const extra = (lovers.includes(pid) ? ' 💞' : '') + (jw[pid] ? ' 🃏' : '');
    return `<li class="prow ${g.alive[pid] ? '' : 'dead'}" data-key="w-${pid}">${av(pid, g.alive[pid] ? '' : 'dead')}<span class="nm">${nameOf(pid)}</span>${extra ? `<span class="extra" aria-hidden="true">${extra.trim()}</span>` : ''}
      <span class="rtag ${roleTeam(role)}">${roleName(role)}</span>${pts[pid] ? `<span class="delta">+${pts[pid]}</span>` : ''}</li>`;
  }).join('');
  return `${topbar(`Game ${g.no}`, { card: false })}${banners()}<div class="body">
    <div class="enter">${banner}</div>
    <div class="words-pair ${sizeClass(o.civ) === 'xlong' || sizeClass(o.uc) === 'xlong' ? 'stack' : ''}"><div class="wordcard civ"><span>Civilians' word</span><b class="${sizeClass(o.civ)}">${esc(o.civ)}</b></div><div class="wordcard uc"><span>Undercover word</span><b class="${sizeClass(o.uc)}">${esc(o.uc)}</b></div></div>
    <section><h3 class="section-title">Who was who</h3><ul class="plist">${who}</ul>
      ${lovers.length === 2 ? `<p class="small" style="margin:8px 0 0">💞 Lovers: ${nameOf(lovers[0])} and ${nameOf(lovers[1])}${g.alive[lovers[0]] && g.alive[lovers[1]] ? `, who survived together (+${E.POINTS.lovers} each)` : ''}</p>` : ''}</section>
    <section><h3 class="section-title">Room leaderboard</h3>${leaderboard(pts)}</section>
  </div>
  <div class="dock">${isHost
    ? `<button class="btn btn-primary btn-block" data-act="start">Play again</button><button class="btn btn-ghost" data-act="host" data-v="backToLobby">Change settings</button>`
    : `<p class="hint">Waiting for ${hostName} to start another game…</p>`}</div>`;
}

// ---------- sheets ----------
function sheetView() {
  const k = S.ui.sheet;
  if (!k) return '';
  let title = '', inner = '';
  const { g, isHost, inGame, alive } = ctx();
  if (k === 'invite' && S.code) {
    const url = shareUrl();
    title = 'Invite friends';
    inner = `<div class="qr" data-raw="${esc(url)}">${qrSvg(url)}</div>
      <div class="room-code" style="justify-content:center">${S.code.split('').map(c => `<span>${c}</span>`).join('')}</div>
      <p class="small" style="text-align:center;margin:0;overflow-wrap:anywhere">${esc(url)}</p>
      <div class="row"><button class="btn btn-primary btn-sm" data-act="share">Share invite</button><button class="btn btn-paper btn-sm" data-act="copy">Copy link</button></div>`;
  } else if (k === 'card' && g && inGame) {
    title = 'My card';
    inner = myCard({ forceNotes: true }) + detectiveTool();
  } else if (k === 'menu') {
    title = 'Menu';
    inner = `<button class="btn btn-ghost btn-block" data-act="sheet" data-v="rules">How to play</button>
      ${S.code && isHost && g ? `<button class="btn btn-ghost btn-block" data-act="sheet" data-v="end">End this game</button>` : ''}
      ${S.code ? `<button class="btn btn-ghost btn-block" data-act="sheet" data-v="leave">Leave room</button>` : ''}
      ${S.code ? `<p class="small" style="margin:0;text-align:center">Room ${S.code}, hosted by ${ctx().hostName}</p>` : ''}`;
  } else if (k === 'leave') {
    title = 'Leave the room?';
    inner = `<p class="lede">${g && inGame && alive ? "The game will carry on without you." : 'You can join again with the code.'}${isHost ? ' Someone else becomes host.' : ''}</p>
      <div class="row"><button class="btn btn-ghost" data-act="close">Stay</button><button class="btn btn-rani" data-act="leave">Leave</button></div>`;
  } else if (k === 'end') {
    title = 'End this game?';
    inner = `<p class="lede">Everyone goes back to the lobby. No points are given for this game.</p>
      <div class="row"><button class="btn btn-ghost" data-act="close">Keep playing</button><button class="btn btn-rani" data-act="host" data-v="backToLobby">End game</button></div>`;
  } else if (k === 'rules') {
    title = 'How to play';
    inner = rulesHtml();
  } else {
    return '';
  }
  return `<div class="sheet-wrap" data-act="close" data-key="sheet-${k}"><div class="sheet" data-act="noop" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="grab"></div><div class="sheet-head"><h2 class="display h-md">${esc(title)}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    ${inner}</div></div>`;
}

function detectiveTool() {
  const { g, alive, me } = ctx();
  const sec = S.sec;
  if (!sec || sec.role !== E.ROLE.DET) return '';
  if (sec.det) {
    return note('🔎', `<b>${nameOf(sec.det.a)}</b> and <b>${nameOf(sec.det.b)}</b> have ${sec.det.same ? '<b>the same word</b>' : '<b>different words</b>'}.`);
  }
  if (!alive) return '';
  if (!['describe', 'discuss', 'vote'].includes(g.phase)) return `<p class="small" style="margin:0">Your clue unlocks once the clues start.</p>`;
  if (S.ui.detSent) return `<p class="small" style="margin:0">Checking…</p>`;
  const others = aliveIds(g).filter(p => p !== me);
  const picked = S.ui.det;
  return `<section class="panel"><h3 class="section-title">Detective's clue<span class="small">Once per game</span></h3>
    <p class="small" style="margin:0 0 10px">Pick two players. You'll learn if their words match.</p>
    <div class="chips">${others.map(p => `<button class="chip" data-act="detpick" data-v="${p}" aria-pressed="${picked.includes(p)}">${person(p).av} ${nameOf(p)}</button>`).join('')}</div>
    <div style="height:12px"></div>
    <button class="btn btn-primary btn-block" data-act="detgo" ${picked.length === 2 ? '' : 'disabled'}>Compare these two</button></section>`;
}

function rulesHtml() {
  return `<div class="rules">
    <p>Everyone gets the same secret word, except a few infiltrators. Find them before they outnumber you.</p>
    <ol>
      <li><b>Look at your card.</b> Civilians share a word. The Undercover gets a slightly different one and doesn't know it. Mr. White gets no word.</li>
      <li><b>Give one clue each,</b> out loud, in the order shown. Never say the word.</li>
      <li><b>Discuss, then vote</b> on your phone. The player with most votes is out and their role is revealed. Ties get one re-vote.</li>
      <li><b>Keep going</b> with the same words until a side wins.</li>
    </ol>
    ${note('😇', `<b>Civilians</b> win when every Undercover and Mr. White is out. +${E.POINTS.civilian} each.`)}
    ${note('🕵️', `<b>Infiltrators</b> win if they survive until only one civilian is left. Undercover +${E.POINTS.undercover}, Mr. White +${E.POINTS.mrwhite}.`)}
    ${note('🎩', `<b>Mr. White</b> gets one guess when caught. Name the civilians' word and he wins alone.`)}
    ${note('🃏', `<b>Jester</b> (optional) has the real word but wins +${E.POINTS.jester} by getting voted out.`)}
    ${note('🔍', `<b>Detective</b> (optional) is a civilian who can check once whether two players share a word.`)}
    ${note('💞', `<b>Lovers</b> (optional) are two secret partners. If one is voted out, both leave. Both alive at the end: +${E.POINTS.lovers} each.`)}
  </div>`;
}

function qrSvg(text) {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return `<svg viewBox="-1 -1 ${n + 2} ${n + 2}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="QR code to join"><path d="${d}" fill="#20142B"/></svg>`;
  } catch (e) { return ''; }
}

// ---------------- room plumbing ----------------
function clearSubs() {
  S.unsub.forEach(u => { try { u(); } catch (e) { /* ignore */ } });
  S.unsub = [];
  if (S.allSecUnsub) { try { S.allSecUnsub(); } catch (e) { /* ignore */ } S.allSecUnsub = null; }
}

function enterRoom(code) {
  clearSubs();
  Object.assign(S, { code, pub: null, sec: null, allSec: null, joined: false, lastKey: null, view: 'room' });
  S.ui.custom = null; S.ui.err = '';
  localStorage.setItem(LS_ROOM, code);
  updateUrl(code);
  S.unsub.push(S.db.sub(`rooms/${code}/pub`, v => { S.pub = v; onPub(); }, onDbError));
  S.unsub.push(S.db.sub(`rooms/${code}/sec/${S.me.id}`, v => { S.sec = v; if (!v) { S.ui.detSent = false; } render(); }, onDbError));
  render();
}

function onDbError(err) {
  console.error(err);
  toast("The game server refused the connection. Check the Firebase rules in SETUP.md.");
}

function exitRoom(msg) {
  const code = S.code;
  clearSubs();
  if (code) S.db.onDisconnectCancel(`rooms/${code}/pub/players/${S.me.id}/on`).catch(() => {});
  Object.assign(S, { code: null, pub: null, sec: null, allSec: null, joined: false, lastKey: null, view: 'home' });
  S.ui.sheet = null;
  localStorage.removeItem(LS_ROOM);
  updateUrl(null);
  if (msg) toast(msg); else render();
  return code;
}

function onPub() {
  const pub = S.pub;
  if (!pub || !pub.meta) {
    // null means the room is gone; a snapshot without meta is incomplete, so wait for the next one
    if (S.code && (pub === null || S.joined)) exitRoom('That room has closed.');
    return;
  }
  const mine = pub.players && pub.players[S.me.id];
  if (mine && mine.name) S.joined = true;
  else if (S.joined) { exitRoom('You were removed from the room.'); return; }

  const amHost = pub.meta.host === S.me.id;
  if (amHost && !S.allSecUnsub) S.allSecUnsub = S.db.sub(`rooms/${S.code}/sec`, v => { S.allSec = v; S.host.tick(); }, onDbError);
  if (!amHost && S.allSecUnsub) { S.allSecUnsub(); S.allSecUnsub = null; S.allSec = null; }

  const g = pub.game;
  const key = g ? `${g.no}:${g.phase}:${g.round}:${g.turn}:${(g.vote && g.vote.id) || ''}` : 'lobby';
  if (key !== S.lastKey) { onPhaseChange(S.lastKey, key, g); S.lastKey = key; }
  S.host.tick();
  render();
}

function onPhaseChange(prev, key, g) {
  const prevPhase = prev ? prev.split(':')[1] : null;
  const phase = g ? g.phase : 'lobby';
  if (prevPhase !== phase || !g) {
    S.ui.sel = null; S.ui.guess = '';
    if (S.ui.sheet === 'card' && phase === 'over') S.ui.sheet = null;
    if (S.ui.sheet === 'end' && !g) S.ui.sheet = null;
    if (prev !== null) window.scrollTo({ top: 0 });
  }
  if (g && g.phase === 'reveal' && (!prev || !prev.startsWith(g.no + ':'))) {
    S.ui.det = []; S.ui.detSent = false;
    if (S.ui.sheet === 'card') S.ui.sheet = null;
  }
  if (g && g.phase === 'describe' && (g.order || [])[g.turn] === S.me.id) buzz([60, 40, 60]);
  if (g && (g.phase === 'result' || g.phase === 'vote') && prevPhase !== g.phase) buzz(40);
}

function registerPresence() {
  if (!S.code || !S.pub || !S.pub.players || !S.pub.players[S.me.id]) return;
  const base = `rooms/${S.code}/pub/players/${S.me.id}`;
  S.db.update(base, { on: true }).catch(() => {});
  S.db.onDisconnectSet(`${base}/on`, false).catch(() => {});
}

async function createRoom() {
  S.busy = true; render();
  await safe(async () => {
    let code = null;
    for (let i = 0; i < 8; i++) {
      const c = E.makeCode(rng);
      const m = await withTimeout(S.db.get(`rooms/${c}/pub/meta`), 10000);
      if (!m) { code = c; break; }
    }
    if (!code) throw new Error('no free code');
    const now = Date.now();
    await withTimeout(S.db.set(`rooms/${code}`, {
      pub: {
        meta: { host: S.me.id, created: now, games: 0 },
        settings: DEFAULT_SETTINGS,
        players: { [S.me.id]: { name: S.me.name, av: S.me.av, joined: now, on: true } }
      }
    }), 10000);
    await S.db.onDisconnectSet(`rooms/${code}/pub/players/${S.me.id}/on`, false);
    enterRoom(code);
  });
  S.busy = false; render();
}

async function joinRoom(code, silent) {
  code = E.cleanCode(code);
  if (code.length !== 4) return false;
  S.busy = true; S.ui.err = ''; render();
  let ok = false;
  try {
    const meta = await withTimeout(S.db.get(`rooms/${code}/pub/meta`), 10000);
    if (!meta) {
      if (!silent) S.ui.err = `There's no room called ${code}. Check the code with your host.`;
      localStorage.removeItem(LS_ROOM);
    } else {
      const players = (await withTimeout(S.db.get(`rooms/${code}/pub/players`), 10000)) || {};
      const mine = players[S.me.id];
      const count = Object.values(players).filter(p => p && p.name).length;
      if (!(mine && mine.name) && count >= E.MAX_PLAYERS) {
        S.ui.err = `Room ${code} is full (${E.MAX_PLAYERS} players).`;
      } else {
        await withTimeout(S.db.update(`rooms/${code}/pub/players/${S.me.id}`, {
          name: S.me.name, av: S.me.av, joined: (mine && mine.joined) || Date.now(), on: true
        }), 10000);
        await S.db.onDisconnectSet(`rooms/${code}/pub/players/${S.me.id}/on`, false);
        enterRoom(code);
        ok = true;
      }
    }
  } catch (e) {
    console.error(e);
    S.ui.err = "Couldn't reach the game server. Check your internet and try again.";
  }
  S.busy = false;
  if (!ok) { S.view = 'home'; updateUrl(null); }
  render();
  return ok;
}

async function leaveRoom() {
  const { pub, isHost } = ctx();
  const me = S.me.id;
  const others = namedPlayers(pub).filter(p => p !== me);
  const code = exitRoom(null);
  if (!code) return;
  await safe(async () => {
    if (!others.length) await S.db.remove(`rooms/${code}`);
    else {
      const upd = { [`pub/players/${me}`]: null };
      if (isHost) upd['pub/meta/host'] = others.find(p => pub.players[p].on !== false) || others[0];
      await S.db.update(`rooms/${code}`, upd);
    }
  });
  toast('You left the room.');
}

const roomPath = p => `rooms/${S.code}/${p}`;
const nonce = () => Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

// ---------------- wake lock ----------------
let wakeLock = null, wakeWanted = false;
async function keepAwake(on) {
  wakeWanted = on;
  try {
    if (on && !wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = 'pending';
      const l = await navigator.wakeLock.request('screen');
      wakeLock = l;
      l.addEventListener('release', () => { wakeLock = null; });
      if (!wakeWanted) { l.release(); }
    } else if (!on && wakeLock && wakeLock !== 'pending') {
      const l = wakeLock; wakeLock = null; await l.release();
    }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') keepAwake(wakeWanted);
  endPeek();
});

// ---------------- actions ----------------
const A = {
  noop() {},
  close() { S.ui.sheet = null; render(); },
  sheet(v) {
    S.ui.sheet = v;
    if (v === 'card') S.ui.det = S.ui.det || [];
    render();
  },
  create() {
    if (!S.me.name) return A.profile('create');
    createRoom();
  },
  join() {
    if (E.cleanCode(S.ui.join).length !== 4) return;
    if (!S.me.name) return A.profile('join');
    joinRoom(S.ui.join);
  },
  profile(v) {
    S.ui.after = v; S.ui.name = S.me.name; S.ui.av = S.me.av; S.ui.prevView = S.view;
    S.view = 'profile'; S.ui.err = ''; render();
  },
  pickav(v) { S.ui.av = v; render(); },
  'profile-cancel'() { S.view = S.code ? 'room' : 'home'; render(); },
  async 'profile-save'() {
    const name = cleanName(S.ui.name);
    if (!name) return;
    S.me.name = name; S.me.av = S.ui.av || S.me.av; saveMe();
    const after = S.ui.after;
    if (after === 'create') { S.view = 'home'; render(); return createRoom(); }
    if (after === 'join') { S.view = 'home'; render(); return joinRoom(S.ui.join); }
    if (after === 'edit-room' && S.code) {
      S.view = 'room'; render();
      return safe(() => S.db.update(roomPath(`pub/players/${S.me.id}`), { name: S.me.name, av: S.me.av }));
    }
    S.view = S.code ? 'room' : 'home'; render();
  },
  async share() {
    const url = shareUrl();
    const text = `Join my Drishyam Game room ${S.code} 🎟️`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Drishyam Game', text, url }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    A.copy();
  },
  async copy() {
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); toast('Invite link copied'); }
    catch (e) { toast(url); }
  },
  takeover() { safe(() => S.db.update(roomPath('pub/meta'), { host: S.me.id })); },
  kick(pid) { S.host.kick(pid); },
  set(v, el) {
    let val = v;
    if (v === 'true') val = true; else if (v === 'false') val = false;
    const k = el.dataset.k;
    const patch = { [k]: val };
    if (k === 'mw') patch.auto = false;
    S.host.setSetting(patch);
  },
  uc(v) {
    const { s } = ctx();
    S.host.setSetting({ uc: Math.max(0, (s.uc || 0) + Number(v)), auto: false });
  },
  pack(id) {
    const { s } = ctx();
    S.host.setSetting({ [`packs/${id}`]: !(s.packs && s.packs[id]) });
  },
  start() {
    const err = S.host.startGame();
    if (err) toast(err);
  },
  host(v) {
    S.ui.sheet = null;
    if (v === 'skipGuess') return S.host.afterGuess(false);
    if (v === 'acceptGuess') return S.host.afterGuess(true);
    if (v === 'afterGuess') return S.host.afterGuess(false);
    if (typeof S.host[v] === 'function') S.host[v]();
    render();
  },
  ready() {
    const { g } = ctx();
    if (!g || !S.ui.peeked[g.no]) return;
    safe(() => S.db.set(roomPath(`pub/ready/${S.me.id}`), g.no));
  },
  done() {
    const { g } = ctx();
    safe(() => S.db.set(roomPath(`pub/req/${S.me.id}/done`), { round: g.round, turn: g.turn, n: nonce() }));
  },
  sel(pid) { S.ui.sel = pid; render(); },
  vote(pid) {
    const { g } = ctx();
    if (!g.vote) return;
    S.ui.sel = pid;
    safe(() => S.db.set(roomPath(`pub/votes/${S.me.id}`), { id: g.vote.id, t: pid }));
  },
  guess() {
    const text = S.ui.guess.trim();
    if (!text) return;
    safe(() => S.db.set(roomPath(`pub/req/${S.me.id}/guess`), { text: text.slice(0, 40), n: nonce() }));
  },
  detpick(pid) {
    const d = S.ui.det.slice();
    const i = d.indexOf(pid);
    if (i >= 0) d.splice(i, 1); else { d.push(pid); if (d.length > 2) d.shift(); }
    S.ui.det = d; render();
  },
  detgo() {
    if (S.ui.det.length !== 2) return;
    S.ui.detSent = true; render();
    const [a, b] = S.ui.det;
    safe(() => S.db.set(roomPath(`pub/req/${S.me.id}/det`), { a, b, n: nonce() }));
  },
  leave() { leaveRoom(); }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  if (act === 'close' && el.classList.contains('sheet-wrap') && e.target !== el) return;
  if (A[act]) A[act](el.dataset.v, el);
});

let customTimer = null;
document.addEventListener('input', e => {
  const el = e.target;
  const k = el.dataset && el.dataset.in;
  if (!k) return;
  if (k === 'join') {
    const v = E.cleanCode(el.value);
    if (el.value !== v) el.value = v;
    S.ui.join = v; S.ui.err = '';
  } else if (k === 'name') S.ui.name = el.value;
  else if (k === 'guess') S.ui.guess = el.value;
  else if (k === 'custom') {
    S.ui.custom = el.value;
    clearTimeout(customTimer);
    customTimer = setTimeout(() => S.host.setSetting({ custom: el.value.slice(0, 4000) }), 450);
  }
  render();
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const k = e.target.dataset && e.target.dataset.in;
  if (k === 'join') A.join();
  else if (k === 'name') A['profile-save']();
  else if (k === 'guess') A.guess();
});

// hold-to-peek
function startPeek(e) {
  const t = e.target.closest && e.target.closest('[data-peek]');
  if (!t) return;
  if (e.cancelable) e.preventDefault();
  const g = S.pub && S.pub.game;
  S.ui.peek = true;
  if (g) S.ui.peeked[g.no] = true;
  renderNow();
}
function endPeek() { if (S.ui.peek) { S.ui.peek = false; renderNow(); } }
document.addEventListener('pointerdown', startPeek);
['pointerup', 'pointercancel', 'blur'].forEach(ev => window.addEventListener(ev, endPeek));
document.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && e.target.matches && e.target.matches('[data-peek]')) { e.preventDefault(); if (!e.repeat) startPeek(e); } });
document.addEventListener('keyup', e => { if ((e.key === ' ' || e.key === 'Enter') && S.ui.peek) endPeek(); });
document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('[data-peek]')) e.preventDefault(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.ui.sheet) { S.ui.sheet = null; render(); } });

// ---------------- boot ----------------
async function boot() {
  renderNow();
  try { S.db = await openDb(window.CR_CONFIG); }
  catch (e) { console.error(e); S.db = null; }
  if (!S.db) { S.view = 'nodb'; renderNow(); return; }
  S.host = createHost({ db: S.db, code: () => S.code, pub: () => S.pub, sec: () => S.allSec, me: () => S.me.id });
  S.db.onConnected(c => {
    S.connected = c;
    if (c) { S.everConnected = true; registerPresence(); }
    render();
  });
  const params = new URLSearchParams(location.search);
  const urlRoom = E.cleanCode(params.get('room') || '');
  const saved = E.cleanCode(localStorage.getItem(LS_ROOM) || '');
  if (urlRoom) S.ui.join = urlRoom;
  const code = urlRoom.length === 4 ? urlRoom : saved;
  if (code.length === 4 && S.me.name) {
    S.view = 'room'; renderNow();
    const ok = await joinRoom(code, !urlRoom);
    if (!ok && !urlRoom) { S.ui.err = ''; render(); }
    return;
  }
  S.view = urlRoom && !S.me.name ? 'profile' : 'home';
  if (S.view === 'profile') { S.ui.after = 'join'; S.ui.name = ''; S.ui.av = S.me.av; }
  renderNow();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

window.__cr = S; // handy for debugging
boot();
