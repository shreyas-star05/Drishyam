// Host-side game flow. Only the host's phone runs this: it deals cards, moves the game
// from phase to phase, counts votes and keeps score. Everyone else just reads the state.
import * as E from './engine.js';
import { PACKS } from './words.js';

export const DEFAULT_SETTINGS = {
  uc: 1, mw: false, auto: true,
  jester: false, detective: false, lovers: false,
  packs: Object.fromEntries(PACKS.map(p => [p.id, true])),
  lang: 'mix', custom: '', customOnly: false
};

export function namedPlayers(pub) {
  return Object.entries((pub && pub.players) || {})
    .filter(([, p]) => p && p.name)
    .sort((a, b) => (a[1].joined || 0) - (b[1].joined || 0))
    .map(([id]) => id);
}

export function createHost(ctx) {
  // ctx: { db, code(), pub(), sec(), me() }
  const rng = E.makeRng();
  const done = new Set();
  const write = obj => ctx.db.update(`rooms/${ctx.code()}`, obj);
  const once = (token, fn) => { if (done.has(token)) return false; done.add(token); fn(); return true; };

  const isHost = () => { const p = ctx.pub(); return !!(p && p.meta && p.meta.host === ctx.me()); };
  const present = pub => pid => !!(pub.players && pub.players[pid] && pub.players[pid].name);
  const aliveOf = g => (g.players || []).filter(p => g.alive && g.alive[p]);

  // ---------- automatic steps ----------
  // Firebase fires listeners synchronously on local writes, so a write inside tick() can call
  // tick() again. Never run two at once: finish the current pass, then re-check with fresh state.
  let ticking = false, again = false;
  function tick() {
    if (ticking) { again = true; return; }
    ticking = true;
    try {
      do { again = false; tickOnce(); } while (again);
    } finally { ticking = false; }
  }

  function tickOnce() {
    if (!isHost()) return;
    const pub = ctx.pub();
    const g = pub.game;
    if (!g) return lobbyTick(pub);
    const sec = ctx.sec();
    if (!sec || !sec._game) return;
    const here = present(pub);

    // Someone left the room mid-game: they're out, and that might decide the game.
    if (!['result', 'mrwhite', 'over'].includes(g.phase)) {
      const gone = aliveOf(g).filter(p => !here(p)).sort();
      if (gone.length) {
        once(`gone:${g.no}:${gone.join(',')}`, () => {
          const alive = { ...g.alive };
          const upd = {};
          gone.forEach(p => { alive[p] = false; upd[`pub/game/left/${p}`] = true; });
          upd['pub/game/alive'] = alive;
          write(upd);
        });
        return;
      }
      if (g.left) {
        const win = E.checkWin(sec, g.alive);
        if (win) return finish(pub, g, sec, win);
      }
    }

    const active = aliveOf(g).filter(here);

    const req = pub.req || {};
    for (const [pid, kinds] of Object.entries(req)) {
      for (const [k, r] of Object.entries(kinds || {})) handleReq(pub, g, sec, pid, k, r);
    }

    if (g.phase === 'reveal') {
      const ready = pub.ready || {};
      if (active.every(p => ready[p] === g.no)) {
        once(`reveal:${g.no}`, () => write({ 'pub/game/phase': 'describe', 'pub/game/turn': 0 }));
      }
    } else if (g.phase === 'describe') {
      const cur = (g.order || [])[g.turn];
      if (cur !== undefined && (!here(cur) || !g.alive[cur])) advanceTurn(g);
    } else if (g.phase === 'vote' && g.vote) {
      const votes = pub.votes || {};
      if (active.length && active.every(p => votes[p] && votes[p].id === g.vote.id)) {
        once(`vote:${g.vote.id}`, () => resolveVote(pub, g, sec));
      }
    }
  }

  function lobbyTick(pub) {
    const s = pub.settings;
    if (!s || !s.auto) return;
    const n = namedPlayers(pub).length;
    const want = E.suggestCounts(Math.max(n, 3));
    if (s.uc !== want.uc || !!s.mw !== want.mw) {
      once(`auto:${n}:${s.uc}:${s.mw}`, () => write({ 'pub/settings/uc': want.uc, 'pub/settings/mw': want.mw }));
    }
  }

  function handleReq(pub, g, sec, pid, k, r) {
    if (!r) return;
    once(`req:${pid}:${k}:${r.n}`, () => {
      const clear = { [`pub/req/${pid}/${k}`]: null };
      if (k === 'done') {
        write(clear);
        if (g.phase === 'describe' && (g.order || [])[g.turn] === pid && r.round === g.round && r.turn === g.turn) advanceTurn(g);
      } else if (k === 'det') {
        const ok = !g.detUsed && sec[pid] && sec[pid].role === E.ROLE.DET && g.alive[pid] &&
          ['describe', 'discuss', 'vote'].includes(g.phase) &&
          r.a !== r.b && r.a !== pid && r.b !== pid && g.alive[r.a] && g.alive[r.b] && sec[r.a] && sec[r.b];
        if (!ok) return write(clear);
        const same = sec[r.a].word != null && sec[r.a].word === sec[r.b].word;
        write({ ...clear, 'pub/game/detUsed': true, [`sec/${pid}/det`]: { a: r.a, b: r.b, same } });
      } else if (k === 'guess') {
        if (g.phase !== 'mrwhite' || !g.mw || g.mw.pid !== pid || g.mw.guess != null) return write(clear);
        const text = String(r.text || '').trim().slice(0, 40) || '…';
        if (E.guessMatches(text, sec._game.civ)) {
          write(clear);
          finish(pub, g, sec, 'mrwhite', text);
        } else {
          write({ ...clear, 'pub/game/mw/guess': text, 'pub/game/mw/ok': false });
        }
      } else {
        write(clear);
      }
    });
  }

  function advanceTurn(g) {
    once(`turn:${g.no}:${g.round}:${g.turn}`, () => {
      const next = g.turn + 1;
      if (next >= (g.order || []).length) write({ 'pub/game/turn': next, 'pub/game/phase': 'discuss' });
      else write({ 'pub/game/turn': next });
    });
  }

  function resolveVote(pub, g, sec) {
    const votes = {};
    for (const [v, x] of Object.entries(pub.votes || {})) if (x && x.id === g.vote.id) votes[v] = x.t;
    const t = E.tally(votes, aliveOf(g), g.vote.cands);
    const result = { id: g.vote.id, votes, counts: t.counts, attempt: g.vote.attempt || 1 };
    const upd = {};
    if (t.top.length === 1) {
      const target = t.top[0];
      const out = E.eliminationList(target, sec, g.alive);
      const alive = { ...g.alive };
      out.forEach(o => { alive[o.pid] = false; });
      result.out = out;
      if (sec[target].role === E.ROLE.JESTER) { result.jester = target; upd[`pub/game/jesterWins/${target}`] = true; }
      const mwOut = out.find(o => o.role === E.ROLE.MW);
      const win = E.checkWin(sec, alive);
      if (mwOut) { result.next = 'mrwhite'; result.mw = mwOut.pid; }
      else if (win) { result.next = 'over'; result.winner = win; }
      else result.next = 'continue';
      upd['pub/game/alive'] = alive;
    } else if (t.top.length > 1 && (g.vote.attempt || 1) === 1) {
      result.tie = t.top; result.next = 'revote';
    } else {
      result.tie = t.top; result.next = 'continue';
    }
    upd['pub/game/result'] = result;
    upd['pub/game/phase'] = 'result';
    write(upd);
  }

  function newRound(g, sec) {
    once(`round:${g.no}:${g.round}`, () => {
      write({
        'pub/game/phase': 'describe', 'pub/game/round': g.round + 1, 'pub/game/turn': 0,
        'pub/game/order': E.makeOrder(aliveOf(g), sec, rng),
        'pub/game/result': null, 'pub/game/mw': null, 'pub/game/vote': null, 'pub/votes': null
      });
    });
  }

  function finish(pub, g, sec, winner, mwGuess) {
    once(`finish:${g.no}`, () => {
      const secrets = {};
      (g.players || []).forEach(p => { if (sec[p]) secrets[p] = sec[p]; });
      const pts = E.scoreGame(secrets, winner, g.alive, g.jesterWins);
      const scores = pub.scores || {};
      const upd = {};
      for (const [p, n] of Object.entries(pts)) upd[`pub/scores/${p}`] = (scores[p] || 0) + n;
      const roles = {}, lovers = [];
      for (const [p, s] of Object.entries(secrets)) { roles[p] = s.role; if (s.lover) lovers.push(p); }
      upd['pub/game/over'] = {
        winner, civ: sec._game.civ, uc: sec._game.uc, roles,
        lovers: lovers.length === 2 ? lovers : null, points: pts, mwGuess: mwGuess || null
      };
      if (mwGuess && winner === 'mrwhite') { upd['pub/game/mw/guess'] = mwGuess; upd['pub/game/mw/ok'] = true; }
      upd['pub/game/phase'] = 'over';
      write(upd);
    });
  }

  // ---------- host buttons ----------
  return {
    tick,

    startGame() {
      const pub = ctx.pub();
      const players = namedPlayers(pub);
      const s = { ...DEFAULT_SETTINGS, ...(pub.settings || {}) };
      const pool = E.buildPool(s);
      const err = E.validateSetup(players.length, s, pool.length);
      if (err) return err;
      const no = ((pub.meta && pub.meta.games) || 0) + 1;
      if (!once(`start:${no}`, () => {})) return null;
      const pair = E.pickPair(pool, pub.used, rng);
      const secrets = E.assignRoles(players, s, pair, rng);
      const names = {}, alive = {}, secOut = {};
      players.forEach(p => {
        names[p] = { name: pub.players[p].name, av: pub.players[p].av || '🐯' };
        alive[p] = true;
      });
      players.forEach(p => {
        const x = secrets[p];
        secOut[p] = { no, role: x.role, word: x.word, lover: x.lover, loverName: x.lover ? names[x.lover].name : null };
      });
      secOut._game = { civ: pair.civ, uc: pair.uc, pair: pair.id };
      const game = {
        no, phase: 'reveal', round: 1, turn: 0, players, alive, names,
        order: E.makeOrder(players, secrets, rng), detUsed: false, started: Date.now()
      };
      const upd = {
        'pub/game': game, 'pub/ready': null, 'pub/votes': null, 'pub/req': null,
        'sec': secOut, 'pub/meta/games': no
      };
      if (pair.reset) upd['pub/used'] = { [pair.id]: true };
      else upd[`pub/used/${pair.id}`] = true;
      write(upd);
      return null;
    },

    skipTurn() {
      const g = ctx.pub().game;
      if (g && g.phase === 'describe') advanceTurn(g);
    },

    everyoneReady() {
      const g = ctx.pub().game;
      if (g && g.phase === 'reveal') once(`reveal:${g.no}`, () => write({ 'pub/game/phase': 'describe', 'pub/game/turn': 0 }));
    },

    startVote() {
      const g = ctx.pub().game;
      if (!g || !['describe', 'discuss'].includes(g.phase)) return;
      once(`startvote:${g.no}:${g.round}`, () => write({
        'pub/game/phase': 'vote', 'pub/game/vote': { id: `${g.no}-${g.round}-1`, attempt: 1 }, 'pub/votes': null
      }));
    },

    closeVote() {
      const pub = ctx.pub(), g = pub.game;
      if (g && g.phase === 'vote' && g.vote) once(`vote:${g.vote.id}`, () => resolveVote(pub, g, ctx.sec()));
    },

    continueFromResult() {
      const pub = ctx.pub(), g = pub.game, sec = ctx.sec();
      if (!g || g.phase !== 'result' || !g.result) return;
      const r = g.result;
      once(`cont:${r.id}:${r.next}`, () => {
        if (r.next === 'revote') {
          write({ 'pub/game/phase': 'vote', 'pub/game/vote': { id: `${g.no}-${g.round}-2`, cands: r.tie, attempt: 2 }, 'pub/votes': null });
        } else if (r.next === 'mrwhite') {
          write({ 'pub/game/phase': 'mrwhite', 'pub/game/mw': { pid: r.mw } });
        } else if (r.next === 'over') {
          finish(pub, g, sec, r.winner);
        } else {
          newRound(g, sec);
        }
      });
    },

    // After a wrong guess (or when Mr. White doesn't answer)
    afterGuess(accept) {
      const pub = ctx.pub(), g = pub.game, sec = ctx.sec();
      if (!g || g.phase !== 'mrwhite') return;
      if (accept) return finish(pub, g, sec, 'mrwhite', g.mw && g.mw.guess);
      if (g.mw && g.mw.guess == null) {
        return write({ 'pub/game/mw/guess': '—', 'pub/game/mw/ok': false });
      }
      const win = E.checkWin(sec, g.alive);
      if (win) finish(pub, g, sec, win);
      else newRound(g, sec);
    },

    backToLobby() {
      write({ 'pub/game': null, 'pub/ready': null, 'pub/votes': null, 'pub/req': null, 'sec': null });
    },

    kick(pid) {
      write({ [`pub/players/${pid}`]: null });
    },

    setSetting(patch) {
      const upd = {};
      for (const [k, v] of Object.entries(patch)) upd[`pub/settings/${k}`] = v;
      write(upd);
    }
  };
}
