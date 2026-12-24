// Checks the real Firebase code path loads cleanly, fails gracefully when the server can't be
// reached, and that an unconfigured copy on a real domain shows the setup message.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch();
const errors = [];

async function site(configJs) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  await ctx.route('https://drishyam.test/**', route => {
    let p = new URL(route.request().url()).pathname;
    if (p.endsWith('/')) p += 'index.html';
    if (p === '/config.js' && configJs) return route.fulfill({ body: configJs, contentType: 'text/javascript' });
    const file = path.join(ROOT, p);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
  // the sandbox has no route to Firebase; make that fail fast like a dead network
  await ctx.route(/firebaseio\.com|firebasedatabase\.app|googleapis\.com/, r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  return { ctx, page };
}

// 1) unconfigured copy on a real domain
{
  const { ctx, page } = await site(null);
  await page.goto('https://drishyam.test/');
  await page.waitForSelector('text=isn\'t connected to a game server yet');
  console.log('PASS unconfigured copy shows setup message');
  await ctx.close();
}

// 2) configured copy uses Firebase, boots, and reports an unreachable server clearly
{
  const cfg = `window.CR_CONFIG = { firebase: { apiKey: "AIzaSyTEST-not-real-123456789", authDomain: "demo.firebaseapp.com", databaseURL: "https://demo-default-rtdb.asia-southeast1.firebasedatabase.app", projectId: "demo", appId: "1:1:web:1" } };`;
  const { ctx, page } = await site(cfg);
  await page.goto('https://drishyam.test/');
  await page.waitForSelector('.home');
  const kind = await page.evaluate(() => window.__cr.db && window.__cr.db.kind);
  assert.equal(kind, 'firebase');
  await page.getByRole('button', { name: 'Create a room' }).click();
  await page.fill('#pname', 'Shreyas');
  await page.getByRole('button', { name: 'Create room' }).click();
  await page.waitForSelector('.toast', { timeout: 20000 });
  const t = await page.locator('.toast').innerText();
  assert.match(t, /Couldn't reach the room/);
  await page.fill('#join-code', 'ABCD');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.waitForSelector('.err', { timeout: 20000 });
  assert.match(await page.locator('.err').innerText(), /Couldn't reach the game server/);
  console.log('PASS firebase build boots and fails gracefully offline');
  await ctx.close();
}

await browser.close();
const real = errors.filter(e => !/net::|Failed to fetch|WebSocket/i.test(e));
console.log(real.length ? 'PAGE ERRORS:\n' + real.join('\n') : 'No page errors');
process.exit(real.length ? 1 : 0);
