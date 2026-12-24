// Accessibility (axe) + "no sideways scroll at 320px" sweep across every screen.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { launch, newPhone, st, waitFor, createRoom, joinRoom, hold, btn, BASE } from './harness.mjs';
const require = createRequire(import.meta.url);
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const env = await launch();
const issues = [];
async function audit(p, label) {
  await p.page.setViewportSize({ width: 320, height: 640 });
  await p.page.waitForTimeout(700);
  const over = await p.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 1) issues.push(`${label}: page is ${over}px wider than a 320px phone`);
  await p.page.addScriptTag({ content: AXE });
  const r = await p.page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map(v => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' | ')}`));
  r.forEach(v => issues.push(`${label}: ${v}`));
  await p.page.setViewportSize({ width: 412, height: 915 });
}
const ps = [];
for (const n of ['Shreyas', 'Piyu', 'Aman']) ps.push(await newPhone(env, n));
const [h] = ps;
await h.page.goto(`${BASE}/?dev`); await h.page.waitForSelector('.home'); await audit(h, 'home');
const code = await createRoom(h, 0);
await joinRoom(ps[1], code, 1); await joinRoom(ps[2], code, 2);
await audit(h, 'lobby-host'); await audit(ps[1], 'lobby-guest');
await h.page.getByRole('button', { name: 'Show QR code' }).click(); await audit(h, 'invite-sheet'); await h.page.keyboard.press('Escape');
await btn(h, 'Start game').click();
await waitFor(ps[1], s => s.pub.game && s.sec && s.sec.no === s.pub.game.no, 'dealt');
await audit(ps[1], 'reveal');
for (const p of ps) { await hold(p); await btn(p, 'Got it').click(); }
let s = await waitFor(h, x => x.pub.game.phase === 'describe', 'describe');
await audit(ps[2], 'describe');
while ((s = await st(h)).pub.game.phase === 'describe') {
  const p = ps.find(x => x.id === s.pub.game.order[s.pub.game.turn]);
  await btn(p, "I'm done").click();
  await waitFor(h, x => x.pub.game.phase !== 'describe' || x.pub.game.turn !== s.pub.game.turn, 'next');
}
await audit(ps[1], 'discuss');
await btn(h, 'Open the vote').click();
s = await waitFor(h, x => x.pub.game.phase === 'vote', 'vote');
await audit(ps[1], 'vote');
const uc = s.pub.game.players.find(x => s.allSec[x].role !== 'civilian');
for (const p of ps) {
  const t = p.id === uc ? s.pub.game.players.find(x => x !== uc) : uc;
  await p.page.locator(`.vote-tile[data-v="${t}"]`).click();
  await p.page.locator('.dock .btn-rani').click();
}
await waitFor(h, x => x.pub.game.phase === 'result', 'result');
await audit(ps[1], 'result');
await h.page.locator('.dock .btn-primary').click();
await waitFor(h, x => x.pub.game.phase === 'over', 'over');
await audit(ps[1], 'over');
await h.page.getByRole('button', { name: 'Menu' }).click();
await h.page.locator('.sheet').getByRole('button', { name: 'How to play' }).click();
await audit(h, 'rules-sheet');
await env.browser.close();
console.log(issues.length ? issues.join('\n') : 'No accessibility or overflow issues');
console.log(env.errors.length ? env.errors.join('\n') : 'No browser errors');
