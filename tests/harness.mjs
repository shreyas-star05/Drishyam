// Shared helpers for multi-phone play-tests. Each "phone" is its own browser context.
import { chromium, devices } from 'playwright';

export const BASE = process.env.BASE || 'http://localhost:5173';
const AVS = ['🦚', '🐯', '🐘', '🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐧', '🦉', '🐢'];

export async function launch() {
  const browser = await chromium.launch();
  const errors = [];
  return { browser, errors };
}

export async function newPhone(env, name, device = 'Pixel 7') {
  const ctx = await env.browser.newContext({ ...devices[device] });
  const page = await ctx.newPage();
  page.on('pageerror', e => env.errors.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') env.errors.push(`[${name}] console: ${m.text()}`); });
  return { name, ctx, page, id: null };
}

export const st = p => p.page.evaluate(() => {
  const S = window.__cr;
  return JSON.parse(JSON.stringify({ code: S.code, me: S.me.id, view: S.view, pub: S.pub, sec: S.sec, allSec: S.allSec, sheet: S.ui.sheet, toast: S.ui.toast && S.ui.toast.msg, connected: S.connected }));
});

export async function waitFor(p, pred, label = 'condition', timeout = 10000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try { last = await st(p); if (pred(last)) return last; } catch (e) { /* page navigating */ }
    await p.page.waitForTimeout(60);
  }
  throw new Error(`Timed out waiting for ${label} on ${p.name}. Last view=${last && last.view} phase=${last && last.pub && last.pub.game && last.pub.game.phase}`);
}

export async function profile(p, name, i) {
  await p.page.fill('#pname', name);
  await p.page.getByRole('button', { name: `Avatar ${AVS[i % AVS.length]}` }).click();
}

export async function createRoom(p, i = 0) {
  await p.page.goto(`${BASE}/?dev`);
  await p.page.getByRole('button', { name: 'Create a room' }).click();
  await profile(p, p.name, i);
  await p.page.getByRole('button', { name: 'Create room' }).click();
  const s = await waitFor(p, s => s.pub && s.pub.meta, 'room created');
  p.id = s.me;
  return s.code;
}

export async function joinRoom(p, code, i) {
  await p.page.goto(`${BASE}/?room=${code}&dev`);
  await p.page.waitForSelector('#pname');
  await profile(p, p.name, i);
  await p.page.getByRole('button', { name: 'Join room' }).click();
  const s = await waitFor(p, s => s.pub && s.pub.players && s.pub.players[s.me], 'joined');
  p.id = s.me;
}

export async function hold(p, ms = 200) {
  const t = p.page.locator('[data-peek]').first();
  await t.scrollIntoViewIfNeeded();
  const b = await t.boundingBox();
  await p.page.mouse.move(b.x + b.width / 3, b.y + b.height / 2);
  await p.page.mouse.down();
  await p.page.waitForTimeout(ms);
  const shown = await p.page.locator('.ticket-word').first().innerText();
  await p.page.mouse.up();
  return shown.trim();
}

export const btn = (p, name, exact = false) => p.page.getByRole('button', { name, exact });

export async function shot(p, dir, file) {
  await p.page.waitForTimeout(950); // let entrance + stamp animations finish
  await p.page.screenshot({ path: `${dir}/${file}.png`, fullPage: false });
}

// Drives a full game. strategy.vote(voterId, state) -> targetId, strategy.guess(state) -> text,
// strategy.afterGuess(state) -> 'continue' | 'accept'
export async function playGame(players, host, strategy, opts = {}) {
  const byId = id => players.find(p => p.id === id);
  const shots = opts.shots || null;
  const seen = new Set();
  const log = [];
  for (let step = 0; step < 400; step++) {
    const s = await st(host);
    const g = s.pub && s.pub.game;
    if (!g) throw new Error('no game');
    const phaseKey = g.phase + (g.phase === 'vote' && g.vote ? g.vote.attempt : '');
    if (shots && !seen.has(phaseKey) && shots.who) {
      seen.add(phaseKey);
      await shot(shots.who, shots.dir, `${shots.prefix}-${String(seen.size).padStart(2, '0')}-${phaseKey}`);
    }
    if (g.phase === 'reveal') {
      await Promise.all(players.filter(p => g.players.includes(p.id)).map(async p => {
        const ps = await st(p);
        if (ps.pub.ready && ps.pub.ready[p.id] === g.no) return;
        await p.page.waitForSelector('[data-peek]');
        const w = await hold(p);
        if (!w) throw new Error(`${p.name} saw an empty word`);
        await btn(p, 'Got it').click();
      }));
      await waitFor(host, x => x.pub.game.phase !== 'reveal', 'leave reveal');
    } else if (g.phase === 'describe') {
      const cur = g.order[g.turn];
      const p = byId(cur);
      if (!p) { /* speaker left the room: the app should skip them by itself */ }
      else if (opts.skipSpeaker && opts.skipSpeaker(cur, g)) await btn(host, /^Skip /).click();
      else await btn(p, "I'm done").click();
      await waitFor(host, x => x.pub.game.phase !== 'describe' || x.pub.game.turn !== g.turn, 'next speaker');
    } else if (g.phase === 'discuss') {
      if (opts.onDiscuss) await opts.onDiscuss(s);
      await btn(host, 'Open the vote').click();
      await waitFor(host, x => x.pub.game.phase === 'vote', 'vote open');
    } else if (g.phase === 'vote') {
      const alive = g.players.filter(x => g.alive[x]);
      const voters = alive.filter(x => !(opts.abstain && opts.abstain(x, s)));
      await Promise.all(voters.map(async id => {
        const p = byId(id);
        const target = strategy.vote(id, s);
        await p.page.locator(`.vote-tile[data-v="${target}"]`).click();
        await p.page.locator('.dock .btn-rani').click();
      }));
      if (voters.length < alive.length) await btn(host, 'Close voting now').click();
      await waitFor(host, x => x.pub.game.phase !== 'vote' || (x.pub.game.vote && x.pub.game.vote.id !== g.vote.id), 'vote resolved');
      const r = (await st(host)).pub.game.result;
      log.push({ round: g.round, attempt: g.vote.attempt, out: r && r.out && r.out.map(o => o.role), tie: r && r.tie, next: r && r.next });
    } else if (g.phase === 'result') {
      await host.page.locator('.dock .btn-primary').click();
      await waitFor(host, x => x.pub.game.phase !== 'result' || x.pub.game.result.id !== g.result.id, 'leave result');
    } else if (g.phase === 'mrwhite') {
      if (g.mw.guess == null) {
        const p = byId(g.mw.pid);
        await p.page.fill('#mwguess', strategy.guess(s));
        await btn(p, 'Lock in my guess').click();
        await waitFor(host, x => x.pub.game.phase !== 'mrwhite' || x.pub.game.mw.guess != null, 'guess judged');
      } else {
        const choice = strategy.afterGuess ? strategy.afterGuess(s) : 'continue';
        await btn(host, choice === 'accept' ? 'It was right, just misspelled' : 'Continue').click();
        await waitFor(host, x => x.pub.game.phase !== 'mrwhite', 'after guess');
      }
    } else if (g.phase === 'over') {
      if (shots) await shot(shots.who, shots.dir, `${shots.prefix}-zz-over`);
      return { over: g.over, game: g, log, scores: s.pub.scores };
    }
  }
  throw new Error('game did not finish');
}

export const roleOf = (s, id) => s.allSec[id].role;
export const idsWith = (s, pred) => s.pub.game.players.filter(x => s.pub.game.alive[x] && pred(s.allSec[x].role, x));
