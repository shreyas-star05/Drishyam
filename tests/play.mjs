// Full multi-phone play-tests against the local test server.
// Usage: node tests/play.mjs <screenshot-dir> [scenario...]
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { launch, newPhone, st, waitFor, createRoom, joinRoom, hold, btn, shot, playGame, idsWith, BASE } from './harness.mjs';

const DIR = process.argv[2];
const ONLY = process.argv.slice(3);
const NAMES = ['Shreyas', 'Piyu', 'Aman', 'Riya', 'Kabir', 'Neha', 'Omkar', 'Tanvi', 'Yash', 'Isha'];

async function room(env, n, device) {
  const players = [];
  for (let i = 0; i < n; i++) players.push(await newPhone(env, NAMES[i], i === 1 && device ? device : 'Pixel 7'));
  const host = players[0];
  const code = await createRoom(host, 0);
  for (let i = 1; i < n; i++) await joinRoom(players[i], code, i);
  await waitFor(host, s => Object.values(s.pub.players).filter(p => p.name).length === n, 'all joined');
  return { players, host, code };
}

async function toggle(host, label) {
  await host.page.getByRole('button', { name: label, exact: true }).click();
}

function checkOutcome(res, hostState) {
  const { over, game } = res;
  const sec = hostState.allSec;
  if (over.winner !== 'mrwhite') assert.equal(over.winner, E.checkWin(sec, game.alive), 'winner matches rules');
  const pts = E.scoreGame(Object.fromEntries(game.players.map(p => [p, sec[p]])), over.winner, game.alive, game.jesterWins);
  assert.deepEqual(over.points || {}, pts, 'points match rules');
}

const scenarios = {
  // Every optional role on, a tie + re-vote, a Jester win, a wrong Mr. White guess, the Detective's clue.
  async allRoles(env) {
    const { players, host } = await room(env, 6, 'iPhone 13');
    await shot(players[1], DIR, 'a0-lobby-guest');
    for (const r of ['Jester', 'Detective', 'Lovers']) await toggle(host, r);
    await waitFor(host, s => s.pub.settings.jester && s.pub.settings.detective && s.pub.settings.lovers, 'roles on');
    await shot(host, DIR, 'a0-lobby-host');
    await btn(host, 'Start game').click();
    await waitFor(host, s => s.pub.game && s.allSec, 'dealt');

    let detUsed = false;
    const plan = { round: 0 };
    const strategy = {
      vote(voter, s) {
        const g = s.pub.game;
        const alive = g.players.filter(x => g.alive[x]);
        const not = x => alive.filter(y => y !== x && y !== voter);
        if (g.vote.attempt === 2) return g.vote.cands.find(c => c !== voter);
        const jester = idsWith(s, r => r === 'jester')[0];
        if (g.round === 1 && jester) return voter === jester ? not(jester)[0] : jester;
        if (g.round === 2) {
          // force a tie between two non-infiltrators
          const civs = idsWith(s, r => r === 'civilian' || r === 'detective');
          const [a, b] = civs.length >= 2 ? civs : alive;
          if (voter === a) return b;
          if (voter === b) return a;
          const others = alive.filter(x => x !== a && x !== b);
          const i = others.indexOf(voter);
          if (others.length % 2 === 1 && i === others.length - 1) return others.find(x => x !== voter) || a;
          return i % 2 === 0 ? a : b;
        }
        const mw = idsWith(s, r => r === 'mrwhite')[0];
        const uc = idsWith(s, r => r === 'undercover')[0];
        const t = mw || uc || not(voter)[0];
        return t === voter ? not(voter)[0] : t;
      },
      guess: () => 'definitely not it',
      afterGuess: () => 'continue'
    };
    const res = await playGame(players, host, strategy, {
      shots: { who: players[2], dir: DIR, prefix: 'a' },
      onDiscuss: async s => {
        if (detUsed) return;
        const det = idsWith(s, r => r === 'detective')[0];
        if (!det) return;
        detUsed = true;
        const p = players.find(x => x.id === det);
        await p.page.getByRole('button', { name: '🎟️ My card' }).click();
        const chips = p.page.locator('.sheet .chip');
        await chips.nth(0).click();
        await chips.nth(1).click();
        await btn(p, 'Compare these two').click();
        const ds = await waitFor(p, x => x.sec && x.sec.det, 'detective answer');
        const a = s.allSec[ds.sec.det.a].word, b = s.allSec[ds.sec.det.b].word;
        assert.equal(ds.sec.det.same, a != null && a === b, 'detective answer is correct');
        await shot(p, DIR, 'a-detective');
        await p.page.getByRole('button', { name: 'Close' }).click();
      }
    });
    const hs = await st(host);
    checkOutcome(res, hs);
    console.log('allRoles log', JSON.stringify(res.log), 'winner', res.over.winner);
    assert.ok(res.log.some(l => l.next === 'revote'), 'had a re-vote');
    assert.ok(res.game.jesterWins, 'jester won');
    assert.ok(detUsed, 'detective used clue');
    // everyone sees the same final screen
    for (const p of players) await p.page.waitForSelector('.win-banner');
    await shot(players[3], DIR, 'a-over-guest');
    return players;
  },

  // Mr. White caught in round 1 and guesses the word with a typo -> wins.
  async mrWhiteWins(env) {
    const { players, host } = await room(env, 5);
    await btn(host, 'Start game').click();
    await waitFor(host, s => s.pub.game && s.allSec, 'dealt');
    const strategy = {
      vote(voter, s) {
        const mw = idsWith(s, r => r === 'mrwhite')[0];
        const alive = s.pub.game.players.filter(x => s.pub.game.alive[x]);
        return voter === mw ? alive.find(x => x !== voter) : mw;
      },
      guess(s) {
        const w = s.allSec._game.civ;
        return w.length >= 5 ? w.slice(0, -1) + w.slice(-1).repeat(2) : w.toLowerCase();
      }
    };
    const res = await playGame(players, host, strategy, { shots: { who: players[1], dir: DIR, prefix: 'b' } });
    assert.equal(res.over.winner, 'mrwhite');
    checkOutcome(res, await st(host));
    return players;
  },

  // Infiltrators win by voting out civilians; then "Play again" deals a fresh word and scores add up.
  async infilWinAndReplay(env) {
    const { players, host } = await room(env, 4);
    await btn(host, 'Start game').click();
    await waitFor(host, s => s.pub.game && s.allSec, 'dealt');
    const civFirst = {
      vote(voter, s) {
        const civs = idsWith(s, r => r === 'civilian').filter(x => x !== voter);
        const alive = s.pub.game.players.filter(x => s.pub.game.alive[x] && x !== voter);
        return civs[0] || alive[0];
      }
    };
    const r1 = await playGame(players, host, civFirst, {});
    assert.equal(r1.over.winner, 'infiltrators');
    checkOutcome(r1, await st(host));
    const s1 = await st(host);
    const word1 = s1.allSec._game.pair;
    await btn(host, 'Play again').click();
    await waitFor(host, s => s.pub.game && s.pub.game.no === 2 && s.allSec && s.allSec._game.pair !== word1, 'game 2 dealt fresh word');
    const ucFirst = {
      vote(voter, s) {
        const uc = idsWith(s, r => r === 'undercover')[0];
        const alive = s.pub.game.players.filter(x => s.pub.game.alive[x] && x !== voter);
        return uc && uc !== voter ? uc : alive[0];
      }
    };
    const r2 = await playGame(players, host, ucFirst, { shots: { who: players[3], dir: DIR, prefix: 'c' } });
    checkOutcome(r2, await st(host));
    const total = (await st(host)).pub.scores;
    const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
    assert.equal(sum(total), sum(r1.over.points) + sum(r2.over.points), 'leaderboard adds up');
    await btn(host, 'Change settings').click();
    await waitFor(host, s => !s.pub.game, 'back to lobby');
    for (const p of players) await waitFor(p, s => !s.pub.game && !s.sec, 'lobby for all');
    await shot(host, DIR, 'c-lobby-with-scores');
    return players;
  },

  // Rough edges: kick, reload mid-game, host leaves mid-game, takeover, own words only, absent voter.
  async robustness(env) {
    const { players, host, code } = await room(env, 6);
    // kick one player in the lobby
    const kicked = players[5];
    await host.page.getByRole('button', { name: `Remove ${kicked.name}` }).click();
    await waitFor(kicked, s => s.view === 'home' && !s.code, 'kicked player sent home');
    const ks = await st(kicked);
    assert.match(ks.toast || '', /removed/);
    const live = players.slice(0, 5);
    // own words only
    await host.page.locator('details.more summary').click();
    await host.page.fill('textarea.words', 'Goa, Gokarna\nMaggi / Pasta');
    await toggle(host, 'Only use our words');
    await waitFor(host, s => s.pub.settings.customOnly && /Gokarna/.test(s.pub.settings.custom), 'custom saved');
    await waitFor(live[2], s => /Gokarna/.test(s.pub.settings.custom), 'guest sees custom words');
    await btn(host, 'Start game').click();
    const s0 = await waitFor(host, s => s.pub.game && s.allSec, 'dealt');
    assert.ok(['Goa', 'Gokarna', 'Maggi', 'Pasta'].includes(s0.allSec._game.civ), 'used custom words');

    // reveal for everyone except player 3, who reloads first
    const reloader = live[3];
    await reloader.page.reload();
    await waitFor(reloader, s => s.pub && s.pub.game && s.sec, 'reloader back in game');
    for (const p of live) { await hold(p); await btn(p, 'Got it').click(); }
    await waitFor(host, s => s.pub.game.phase === 'describe', 'describe');

    // host leaves mid-game; a guest takes over
    await host.page.getByRole('button', { name: 'Menu' }).click();
    await host.page.locator('.sheet').getByRole('button', { name: 'Leave room' }).click();
    await host.page.locator('.sheet').getByRole('button', { name: 'Leave', exact: true }).click();
    await waitFor(host, s => s.view === 'home', 'host left');
    const newHost = await (async () => {
      const s = await waitFor(live[1], x => x.pub.meta.host !== host.id, 'host handed over');
      return live.find(p => p.id === s.pub.meta.host);
    })();
    assert.ok(newHost, 'someone became host');
    const rest = live.filter(p => p !== host);
    // the departed host was alive: speaking order must skip them and the game must finish
    const strategy = {
      vote(voter, s) {
        const target = idsWith(s, r => r === 'undercover' || r === 'mrwhite').find(x => x !== voter && s.pub.players[x]);
        const alive = s.pub.game.players.filter(x => s.pub.game.alive[x] && x !== voter && s.pub.players[x]);
        return target || alive[0];
      },
      guess: () => 'nope'
    };
    const res = await playGame(rest, newHost, strategy, {
      abstain: (id, s) => !s.pub.players[id],
      shots: { who: rest[1], dir: DIR, prefix: 'd' }
    });
    assert.ok(res.over.winner);
    await shot(rest[0], DIR, 'd-over');
    // the old host can rejoin with the code
    await host.page.fill('#join-code', code);
    await btn(host, 'Join', true).click();
    await waitFor(host, s => s.pub && s.pub.players[s.me], 'old host rejoined');
    return players;
  },

  // Glitch hunting: wrong code, double taps, host reloads, dropped connection, changed votes.
  async edgeCases(env) {
    const { players, host, code } = await room(env, 5);
    // wrong code
    const stray = await newPhone(env, 'Stray');
    await stray.page.goto(`${BASE}/?dev`);
    await stray.page.fill('#join-code', code === 'ZZZZ' ? 'YYYY' : 'ZZZZ');
    await btn(stray, 'Join', true).click();
    await stray.page.fill('#pname', 'Stray');
    await btn(stray, 'Join room').click();
    await stray.page.waitForSelector('.err');
    assert.match(await stray.page.locator('.err').innerText(), /no room called/i);
    await stray.ctx.close();

    await btn(host, 'Start game').click();
    await waitFor(host, s => s.pub.game && s.allSec, 'dealt');
    // host reloads during the reveal
    await host.page.reload();
    await waitFor(host, s => s.pub && s.pub.game && s.allSec, 'host back after reload');
    for (const p of players) { await hold(p); await btn(p, 'Got it').click(); }
    let s = await waitFor(host, x => x.pub.game.phase === 'describe', 'describe after host reload');

    // speaker double-taps "I'm done"
    const first = players.find(p => p.id === s.pub.game.order[0]);
    const done = first.page.getByRole('button', { name: "I'm done" });
    await done.dblclick();
    await waitFor(host, x => x.pub.game.turn >= 1, 'turn advanced');
    await host.page.waitForTimeout(800);
    s = await st(host);
    assert.equal(s.pub.game.turn, 1, 'double tap advanced only one turn');
    // rest of the speakers
    while ((s = await st(host)).pub.game.phase === 'describe') {
      const p = players.find(x => x.id === s.pub.game.order[s.pub.game.turn]);
      await btn(p, "I'm done").click();
      await waitFor(host, x => x.pub.game.phase !== 'describe' || x.pub.game.turn !== s.pub.game.turn, 'next');
    }
    await btn(host, 'Open the vote').click();
    s = await waitFor(host, x => x.pub.game.phase === 'vote', 'vote');
    const g = s.pub.game;
    const civ = g.players.filter(x => s.allSec[x].role === 'civilian');
    const infil = g.players.find(x => s.allSec[x].role !== 'civilian');
    // A votes, then changes their vote
    const A = players.find(p => p.id === civ[0]);
    const firstPick = g.players.find(x => x !== A.id && x !== infil);
    await A.page.locator(`.vote-tile[data-v="${firstPick}"]`).click();
    await A.page.locator('.dock .btn-rani').click();
    await waitFor(host, x => x.pub.votes && x.pub.votes[A.id] && x.pub.votes[A.id].t === firstPick, 'first vote');
    await A.page.locator(`.vote-tile[data-v="${infil}"]`).click();
    await A.page.getByRole('button', { name: /Change vote to/ }).click();
    await waitFor(host, x => x.pub.votes[A.id].t === infil, 'changed vote');
    // B's connection drops mid-vote and comes back
    const B = players.find(p => p.id === civ[1]);
    await B.page.evaluate(() => window.__cr.db._drop());
    await waitFor(host, x => x.pub.players[B.id].on === false, 'B shows as away');
    await waitFor(B, x => x.connected, 'B reconnected');
    await waitFor(host, x => x.pub.players[B.id].on === true, 'B back online');
    // host reloads mid-vote
    await host.page.reload();
    await waitFor(host, x => x.pub && x.pub.game && x.pub.game.phase === 'vote' && x.allSec, 'host back in vote');
    // everyone else votes for the infiltrator
    for (const p of players) {
      if (p === A || !g.alive[p.id]) continue;
      const t = p.id === infil ? firstPick : infil;
      await p.page.locator(`.vote-tile[data-v="${t}"]`).click();
      await p.page.locator('.dock .btn-rani').click();
    }
    s = await waitFor(host, x => x.pub.game.phase === 'result', 'result');
    assert.equal(s.pub.game.result.out[0].pid, infil, 'changed vote counted');
    // host double-taps continue
    const cont = host.page.locator('.dock .btn-primary');
    const roundBefore = s.pub.game.round;
    await cont.dblclick();
    await host.page.waitForTimeout(900);
    s = await st(host);
    assert.ok(['over', 'mrwhite'].includes(s.pub.game.phase) || s.pub.game.round === roundBefore + 1, `continue applied once (phase ${s.pub.game.phase}, round ${s.pub.game.round})`);
    return players;
  },

  // Screens with sheets, the invite QR, a long word, a narrow phone.
  async visuals(env) {
    const { players, host } = await room(env, 3, 'iPhone SE');
    await host.page.getByRole('button', { name: 'Show QR code' }).click();
    await shot(host, DIR, 'e-invite');
    await host.page.getByRole('button', { name: 'Close' }).click();
    await host.page.getByRole('button', { name: 'Menu' }).click();
    await host.page.locator('.sheet').getByRole('button', { name: 'How to play' }).click();
    await shot(host, DIR, 'e-rules');
    await host.page.keyboard.press('Escape');
    await host.page.locator('details.more summary').click();
    await host.page.fill('textarea.words', 'Taarak Mehta Ka Ooltah Chashmah, The Kapil Sharma Show');
    await toggle(host, 'Only use our words');
    await waitFor(host, s => s.pub.settings.customOnly && s.pub.settings.custom, 'custom');
    await btn(host, 'Start game').click();
    await waitFor(players[1], s => s.pub.game && s.sec, 'dealt');
    const p = players[1];
    await p.page.waitForSelector('[data-peek]');
    const t = p.page.locator('[data-peek]').first();
    const b = await t.boundingBox();
    await shot(p, DIR, 'e-reveal-hidden-se');
    await p.page.mouse.move(b.x + 40, b.y + 40);
    await p.page.mouse.down();
    await p.page.waitForTimeout(300);
    await p.page.screenshot({ path: `${DIR}/e-reveal-open-se.png` });
    await p.page.mouse.up();
    await p.page.waitForTimeout(100);
    const hidden = await p.page.locator('.ticket.open').count();
    assert.equal(hidden, 0, 'word hides again after letting go');
    // overflow check on narrow phone
    const overflow = await p.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(overflow, false, 'no sideways scroll on narrow phone');
    return players;
  }
};

const env = await launch();
let failed = 0;
for (const [name, fn] of Object.entries(scenarios)) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  const t0 = Date.now();
  let players = [];
  try {
    players = await fn(env) || [];
    console.log(`PASS ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.stack}`);
  }
  for (const p of players) await p.ctx.close().catch(() => {});
}
await env.browser.close();
const errs = env.errors.filter(e => !/favicon/.test(e));
console.log(errs.length ? `BROWSER ERRORS:\n${errs.join('\n')}` : 'No browser errors');
process.exit(failed || errs.length ? 1 : 0);
