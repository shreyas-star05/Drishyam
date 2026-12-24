// Pure game rules — no network, no DOM. Everything here is unit-tested.
import { PACKS, packPairs, parseCustom } from './words.js';

export const ROLE = {
  CIV: 'civilian',
  UC: 'undercover',
  MW: 'mrwhite',
  JESTER: 'jester',
  DET: 'detective'
};

export const ROLE_INFO = {
  civilian:   { name: 'Civilian',   team: 'civ',   emoji: '😇' },
  detective:  { name: 'Detective',  team: 'civ',   emoji: '🔍' },
  undercover: { name: 'Undercover', team: 'infil', emoji: '🕵️' },
  mrwhite:    { name: 'Mr. White',  team: 'infil', emoji: '🎩' },
  jester:     { name: 'Jester',     team: 'solo',  emoji: '🃏' }
};

export const POINTS = { civilian: 2, undercover: 10, mrwhite: 6, jester: 8, lovers: 3 };

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 20;

// ---------- randomness ----------
export function makeRng(seed) {
  if (seed === undefined) {
    return () => {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] / 4294967296;
    };
  }
  // mulberry32 for tests
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- setup ----------
export function suggestCounts(n) {
  if (n <= 4) return { uc: 1, mw: false };
  if (n <= 6) return { uc: 1, mw: true };
  if (n <= 9) return { uc: 2, mw: true };
  if (n <= 12) return { uc: 3, mw: true };
  return { uc: Math.floor(n / 4), mw: true };
}

export function countRoles(n, s) {
  const infil = (s.uc || 0) + (s.mw ? 1 : 0);
  const jester = s.jester ? 1 : 0;
  return { infil, jester, civ: n - infil - jester };
}

// Returns a message explaining what to change, or null when the game can start.
export function validateSetup(n, s, pool) {
  if (n < MIN_PLAYERS) return `Need at least ${MIN_PLAYERS} players. ${n === 1 ? 'Share the code' : 'One more to go'}.`;
  if (n > MAX_PLAYERS) return `Max ${MAX_PLAYERS} players in a room.`;
  const { infil, civ } = countRoles(n, s);
  if (infil < 1) return 'Add at least one Undercover or Mr. White.';
  if (civ <= infil) return `Too many infiltrators for ${n} players. Civilians must outnumber them.`;
  if (s.lovers && n < 4) return 'Lovers need at least 4 players.';
  if (pool !== undefined && pool < 1) return 'Pick at least one word pack.';
  return null;
}

// ---------- words ----------
export function buildPool(settings) {
  const packs = settings.packs || {};
  const custom = parseCustom(settings.custom || '');
  if (settings.customOnly && custom.length) return custom;
  let pool = [];
  for (const p of PACKS) {
    if (!packs[p.id]) continue;
    for (const pair of packPairs(p)) {
      if (settings.lang === 'en' && pair.hinglish) continue;
      pool.push(pair);
    }
  }
  return pool.concat(custom);
}

// Picks an unused pair; randomly decides which word goes to the Civilians.
export function pickPair(pool, used, rng) {
  if (!pool.length) return null;
  let fresh = pool.filter(p => !used || !used[p.id]);
  let reset = false;
  if (!fresh.length) { fresh = pool; reset = true; }
  const p = fresh[Math.floor(rng() * fresh.length)];
  const flip = rng() < 0.5;
  return { id: p.id, civ: flip ? p.b : p.a, uc: flip ? p.a : p.b, reset };
}

// ---------- roles ----------
// Returns { [pid]: { role, word, lover } }
export function assignRoles(pids, s, pair, rng) {
  const order = shuffle(pids, rng);
  const secrets = {};
  let i = 0;
  for (let k = 0; k < (s.uc || 0); k++) secrets[order[i++]] = { role: ROLE.UC, word: pair.uc };
  if (s.mw) secrets[order[i++]] = { role: ROLE.MW, word: null };
  if (s.jester) secrets[order[i++]] = { role: ROLE.JESTER, word: pair.civ };
  let detDone = !s.detective;
  for (; i < order.length; i++) {
    if (!detDone) { secrets[order[i]] = { role: ROLE.DET, word: pair.civ }; detDone = true; }
    else secrets[order[i]] = { role: ROLE.CIV, word: pair.civ };
  }
  for (const pid of pids) secrets[pid].lover = null;
  if (s.lovers && pids.length >= 4) {
    const two = shuffle(pids, rng).slice(0, 2);
    secrets[two[0]].lover = two[1];
    secrets[two[1]].lover = two[0];
  }
  return secrets;
}

export function isInfil(role) { return role === ROLE.UC || role === ROLE.MW; }
export function isCiv(role) { return role === ROLE.CIV || role === ROLE.DET; }

// Speaking order: random, but Mr. White never goes first.
export function makeOrder(alivePids, secrets, rng) {
  const o = shuffle(alivePids, rng);
  if (o.length > 1 && secrets[o[0]] && secrets[o[0]].role === ROLE.MW) {
    const j = 1 + Math.floor(rng() * (o.length - 1));
    [o[0], o[j]] = [o[j], o[0]];
  }
  return o;
}

// ---------- voting ----------
// votes: { voterPid: targetPid }. Only counts votes from alive voters for valid candidates.
export function tally(votes, alivePids, candidates) {
  const valid = new Set(candidates && candidates.length ? candidates : alivePids);
  const alive = new Set(alivePids);
  const counts = {};
  for (const [voter, target] of Object.entries(votes || {})) {
    if (!alive.has(voter) || !valid.has(target) || voter === target) continue;
    counts[target] = (counts[target] || 0) + 1;
  }
  let max = 0;
  for (const c of Object.values(counts)) max = Math.max(max, c);
  const top = max > 0 ? Object.keys(counts).filter(k => counts[k] === max) : [];
  return { counts, top, max };
}

// Who leaves when `target` is voted out. Includes a heartbroken lover.
export function eliminationList(target, secrets, aliveMap) {
  const out = [{ pid: target, role: secrets[target].role, why: 'vote' }];
  const lover = secrets[target].lover;
  if (lover && aliveMap[lover]) out.push({ pid: lover, role: secrets[lover].role, why: 'heart' });
  return out;
}

export function checkWin(secrets, aliveMap) {
  let infil = 0, civ = 0;
  for (const [pid, alive] of Object.entries(aliveMap)) {
    if (!alive || !secrets[pid]) continue;
    const r = secrets[pid].role;
    if (isInfil(r)) infil++;
    else if (isCiv(r)) civ++;
  }
  if (infil === 0) return 'civilians';
  if (civ <= 1) return 'infiltrators';
  return null;
}

// ---------- scoring ----------
// winner: 'civilians' | 'infiltrators' | 'mrwhite'
export function scoreGame(secrets, winner, aliveMap, jesterWins) {
  const pts = {};
  const add = (pid, n) => { pts[pid] = (pts[pid] || 0) + n; };
  for (const [pid, s] of Object.entries(secrets)) {
    if (winner === 'civilians' && isCiv(s.role)) add(pid, POINTS.civilian);
    if (winner === 'infiltrators' && s.role === ROLE.UC) add(pid, POINTS.undercover);
    if (winner === 'infiltrators' && s.role === ROLE.MW) add(pid, POINTS.mrwhite);
    if (winner === 'mrwhite' && s.role === ROLE.MW) add(pid, POINTS.mrwhite);
    if (jesterWins && jesterWins[pid]) add(pid, POINTS.jester);
  }
  const lovers = Object.keys(secrets).filter(p => secrets[p].lover);
  if (lovers.length === 2 && aliveMap[lovers[0]] && aliveMap[lovers[1]]) {
    add(lovers[0], POINTS.lovers);
    add(lovers[1], POINTS.lovers);
  }
  return pts;
}

// ---------- Mr. White's guess ----------
export function normWord(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/s$/, '');
}

export function editDistance(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

// Forgives small typos on longer words ("Biryaani" for "Biryani").
export function guessMatches(guess, word) {
  const g = normWord(guess), w = normWord(word);
  if (!g || !w) return false;
  if (g === w) return true;
  const allowed = w.length >= 9 ? 2 : w.length >= 5 ? 1 : 0;
  return editDistance(g, w) <= allowed;
}

// ---------- room codes ----------
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export function makeCode(rng) {
  let c = '';
  for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)];
  return c;
}
export function cleanCode(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}
