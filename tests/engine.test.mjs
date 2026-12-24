import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { PACKS, packPairs, parseCustom } from '../js/words.js';

const ids = n => Array.from({ length: n }, (_, i) => 'p' + i);
const allPacks = Object.fromEntries(PACKS.map(p => [p.id, true]));

test('word packs are well formed and have no duplicate pairs', () => {
  const seen = new Set();
  let total = 0;
  for (const p of PACKS) {
    const pairs = packPairs(p);
    assert.ok(pairs.length >= 25, `${p.id} has ${pairs.length}`);
    for (const pr of pairs) {
      assert.ok(pr.a && pr.b, `bad pair in ${p.id}: ${JSON.stringify(pr)}`);
      assert.notEqual(pr.a.toLowerCase(), pr.b.toLowerCase());
      const key = [pr.a, pr.b].map(s => s.toLowerCase()).sort().join('|');
      assert.ok(!seen.has(key), 'duplicate pair ' + key);
      seen.add(key);
      total++;
    }
  }
  assert.ok(total >= 250, 'total ' + total);
});

test('english-only filter drops Hinglish pairs', () => {
  const mix = E.buildPool({ packs: allPacks, lang: 'mix' });
  const en = E.buildPool({ packs: allPacks, lang: 'en' });
  assert.ok(en.length < mix.length);
  assert.ok(en.every(p => !p.hinglish));
  assert.equal(E.buildPool({ packs: { bol: true }, lang: 'en' }).length, 0);
});

test('custom words parse in several formats', () => {
  const c = parseCustom('Aman, Rohan\nPizza / Pasta\nGoa vs Gokarna\nsingle\nsame, Same\n\nChai | Coffee');
  assert.deepEqual(c.map(p => [p.a, p.b]), [['Aman', 'Rohan'], ['Pizza', 'Pasta'], ['Goa', 'Gokarna'], ['Chai', 'Coffee']]);
  const pool = E.buildPool({ packs: {}, custom: 'A, B', customOnly: true });
  assert.equal(pool.length, 1);
});

test('pickPair avoids used pairs and resets when exhausted', () => {
  const rng = E.makeRng(1);
  const pool = [{ id: 'x', a: 'A', b: 'B' }, { id: 'y', a: 'C', b: 'D' }];
  for (let i = 0; i < 20; i++) assert.equal(E.pickPair(pool, { x: true }, rng).id, 'y');
  const r = E.pickPair(pool, { x: true, y: true }, rng);
  assert.equal(r.reset, true);
});

test('validation rules', () => {
  assert.match(E.validateSetup(2, { uc: 1 }), /at least 3/);
  assert.equal(E.validateSetup(3, { uc: 1 }), null);
  assert.match(E.validateSetup(4, { uc: 1, mw: true }), /Too many/);
  assert.equal(E.validateSetup(5, { uc: 1, mw: true }), null);
  assert.match(E.validateSetup(5, { uc: 1, mw: true, jester: true }), /Too many/);
  assert.equal(E.validateSetup(6, { uc: 1, mw: true, jester: true, detective: true, lovers: true }), null);
  assert.match(E.validateSetup(5, { uc: 0, mw: false }), /at least one/);
  assert.match(E.validateSetup(3, { uc: 1, lovers: true }), /Lovers/);
  for (let n = 3; n <= 20; n++) assert.equal(E.validateSetup(n, E.suggestCounts(n)), null, 'suggested counts valid for ' + n);
});

test('assignRoles gives right counts and words', () => {
  for (let seed = 0; seed < 200; seed++) {
    const rng = E.makeRng(seed);
    const n = 6 + (seed % 8);
    const s = { uc: 2, mw: true, jester: true, detective: true, lovers: true };
    const pair = { civ: 'Chai', uc: 'Coffee' };
    const sec = E.assignRoles(ids(n), s, pair, rng);
    const roles = Object.values(sec).map(x => x.role);
    const c = r => roles.filter(x => x === r).length;
    assert.equal(c('undercover'), 2);
    assert.equal(c('mrwhite'), 1);
    assert.equal(c('jester'), 1);
    assert.equal(c('detective'), 1);
    assert.equal(c('civilian'), n - 5);
    for (const x of Object.values(sec)) {
      if (x.role === 'undercover') assert.equal(x.word, 'Coffee');
      else if (x.role === 'mrwhite') assert.equal(x.word, null);
      else assert.equal(x.word, 'Chai');
    }
    const lovers = Object.entries(sec).filter(([, x]) => x.lover);
    assert.equal(lovers.length, 2);
    assert.equal(sec[lovers[0][1].lover].lover, lovers[0][0]);
    assert.notEqual(lovers[0][0], lovers[1][0]);
  }
});

test('Mr. White never speaks first', () => {
  for (let seed = 0; seed < 300; seed++) {
    const rng = E.makeRng(seed);
    const sec = E.assignRoles(ids(5), { uc: 1, mw: true }, { civ: 'a', uc: 'b' }, rng);
    const o = E.makeOrder(ids(5), sec, rng);
    assert.notEqual(sec[o[0]].role, 'mrwhite');
    assert.equal(new Set(o).size, 5);
  }
});

test('tally handles ties, self votes, dead voters, candidates', () => {
  const alive = ['a', 'b', 'c', 'd'];
  let t = E.tally({ a: 'b', b: 'a', c: 'b', d: 'a' }, alive);
  assert.deepEqual(t.top.sort(), ['a', 'b']);
  t = E.tally({ a: 'b', b: 'b', c: 'b', x: 'a' }, alive);
  assert.deepEqual(t.top, ['b']);
  assert.equal(t.counts.b, 2);
  t = E.tally({ a: 'c', b: 'c', c: 'a', d: 'a' }, alive, ['a', 'b']);
  assert.deepEqual(t.top, ['a']);
  t = E.tally({}, alive);
  assert.deepEqual(t.top, []);
});

test('lovers leave together', () => {
  const sec = { a: { role: 'civilian', lover: 'b' }, b: { role: 'undercover', lover: 'a' }, c: { role: 'civilian', lover: null } };
  assert.deepEqual(E.eliminationList('a', sec, { a: true, b: true, c: true }).map(x => x.pid), ['a', 'b']);
  assert.deepEqual(E.eliminationList('a', sec, { a: true, b: false, c: true }).map(x => x.pid), ['a']);
  assert.deepEqual(E.eliminationList('c', sec, { a: true, b: true, c: true }).map(x => x.pid), ['c']);
});

test('win checks', () => {
  const sec = { a: { role: 'civilian' }, b: { role: 'civilian' }, c: { role: 'detective' }, u: { role: 'undercover' }, w: { role: 'mrwhite' }, j: { role: 'jester' } };
  const all = { a: true, b: true, c: true, u: true, w: true, j: true };
  assert.equal(E.checkWin(sec, all), null);
  assert.equal(E.checkWin(sec, { ...all, u: false, w: false }), 'civilians');
  assert.equal(E.checkWin(sec, { ...all, a: false, b: false }), 'infiltrators');
  assert.equal(E.checkWin(sec, { ...all, a: false, j: false }), null);
});

test('scoring', () => {
  const sec = { a: { role: 'civilian', lover: 'u' }, d: { role: 'detective', lover: null }, u: { role: 'undercover', lover: 'a' }, w: { role: 'mrwhite', lover: null }, j: { role: 'jester', lover: null } };
  assert.deepEqual(E.scoreGame(sec, 'civilians', { a: true, d: true, u: false, w: false, j: true }, {}), { a: 2, d: 2 });
  assert.deepEqual(E.scoreGame(sec, 'infiltrators', { a: true, d: false, u: true, w: true, j: false }, { j: true }), { u: 13, w: 6, j: 8, a: 3 });
  assert.deepEqual(E.scoreGame(sec, 'mrwhite', { a: false, d: true, u: true, w: false }, {}), { w: 6 });
});

test("Mr. White's guess matching forgives small typos only on longer words", () => {
  assert.ok(E.guessMatches('vada pav', 'Vada Pav'));
  assert.ok(E.guessMatches('VadaPav', 'Vada Pav'));
  assert.ok(E.guessMatches('biryaani', 'Biryani'));
  assert.ok(E.guessMatches('momo', 'Momos'));
  assert.ok(E.guessMatches('Cafe Coffee Day', 'Café Coffee Day'));
  assert.ok(!E.guessMatches('cat', 'Bat'));
  assert.ok(!E.guessMatches('chay', 'Chai'));
  assert.ok(!E.guessMatches('', 'Chai'));
  assert.ok(!E.guessMatches('Dabeli', 'Vada Pav'));
});

test('room codes', () => {
  const rng = E.makeRng(9);
  for (let i = 0; i < 100; i++) assert.match(E.makeCode(rng), /^[A-HJKMNP-Z]{4}$/);
  assert.equal(E.cleanCode(' ab-c d9e'), 'ABCD');
});
