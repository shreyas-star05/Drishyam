// Local test server: serves the app and stands in for Firebase so you can try
// the game on your own Wi-Fi without any setup.
//   cd dev && npm install && node server.mjs
// Then open http://<your-laptop-ip>:5173 on each phone (same Wi-Fi).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 5173);
const LATENCY = Number(process.env.LATENCY || 0); // ms, to mimic a slow network in tests

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain'
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || file.includes(`${path.sep}dev${path.sep}`) || file.includes('node_modules')) {
    res.writeHead(404); return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

// ---------- in-memory JSON tree with Firebase-like semantics ----------
let tree = {};
const segs = p => String(p || '').split('/').filter(Boolean);

function getAt(p) {
  let n = tree;
  for (const s of segs(p)) { if (n == null || typeof n !== 'object') return null; n = n[s]; }
  return n === undefined ? null : n;
}
function clean(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const o = {};
    v.forEach((x, i) => { const c = clean(x); if (c !== null) o[i] = c; });
    return toArrayIfDense(o);
  }
  if (typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) { const c = clean(x); if (c !== null) o[k] = c; }
    return Object.keys(o).length ? toArrayIfDense(o) : null;
  }
  return v;
}
function toArrayIfDense(o) {
  const keys = Object.keys(o);
  if (!keys.length) return null;
  if (keys.every((k, i) => String(i) === k)) return keys.map(k => o[k]);
  return o;
}
function setAt(p, v) {
  const s = segs(p);
  v = clean(v);
  if (!s.length) { tree = v && typeof v === 'object' ? v : {}; return; }
  let n = tree;
  const stack = [];
  for (let i = 0; i < s.length - 1; i++) {
    if (Array.isArray(n[s[i]])) n[s[i]] = Object.assign({}, n[s[i]]);
    if (n[s[i]] == null || typeof n[s[i]] !== 'object') {
      if (v === null) return;
      n[s[i]] = {};
    }
    stack.push([n, s[i]]);
    n = n[s[i]];
  }
  const last = s[s.length - 1];
  if (v === null) delete n[last]; else n[last] = v;
  // prune empty parents, and keep arrays as arrays when keys are dense
  for (let i = stack.length - 1; i >= 0; i--) {
    const [parent, key] = stack[i];
    const child = parent[key];
    if (child && typeof child === 'object' && !Object.keys(child).length) delete parent[key];
    else if (child && typeof child === 'object') parent[key] = toArrayIfDense({ ...child });
  }
}
const overlaps = (a, b) => {
  const x = segs(a), y = segs(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return false;
  return true;
};

// ---------- sockets ----------
const wss = new WebSocketServer({ server, path: '/db' });
const clients = new Set();

function notify(changed) {
  for (const c of clients) {
    for (const [id, p] of c.subs) {
      if (!changed.some(ch => overlaps(ch, p))) continue;
      const json = JSON.stringify(getAt(p));
      if (c.last.get(id) === json) continue;
      c.last.set(id, json);
      c.send({ op: 'val', id, value: JSON.parse(json) });
    }
  }
}

wss.on('connection', ws => {
  const c = {
    subs: new Map(), last: new Map(), disc: new Map(),
    send: m => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }
  };
  clients.add(c);
  ws.on('message', raw => {
    const handle = () => {
      const m = JSON.parse(raw);
      switch (m.op) {
        case 'sub': {
          c.subs.set(m.id, m.path);
          const json = JSON.stringify(getAt(m.path));
          c.last.set(m.id, json);
          c.send({ op: 'val', id: m.id, value: JSON.parse(json) });
          break;
        }
        case 'unsub': c.subs.delete(m.id); c.last.delete(m.id); break;
        case 'get': c.send({ op: 'ack', id: m.id, value: getAt(m.path) }); break;
        case 'set': setAt(m.path, m.value); notify([m.path]); c.send({ op: 'ack', id: m.id }); break;
        case 'update': {
          const changed = [];
          for (const [k, v] of Object.entries(m.value || {})) {
            const full = segs(m.path).concat(segs(k)).join('/');
            setAt(full, v); changed.push(full);
          }
          notify(changed); c.send({ op: 'ack', id: m.id });
          break;
        }
        case 'ondisc': c.disc.set(m.path, m.value); break;
        case 'ondisc-cancel': c.disc.delete(m.path); break;
      }
    };
    if (LATENCY) setTimeout(handle, LATENCY * (0.5 + Math.random())); else handle();
  });
  ws.on('close', () => {
    clients.delete(c);
    const changed = [];
    for (const [p, v] of c.disc) { setAt(p, v); changed.push(p); }
    if (changed.length) notify(changed);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log(`Drishyam Game test server running`);
  console.log(`  on this computer: http://localhost:${PORT}`);
  ips.forEach(ip => console.log(`  on phones (same Wi-Fi): http://${ip}:${PORT}/?dev`));
});
