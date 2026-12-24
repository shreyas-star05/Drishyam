// Tiny realtime-database wrapper. Two backends with the same shape:
//  - Firebase Realtime Database (for real games)
//  - a local test server over WebSocket (for development and automated play-tests)
//
// API: sub(path, cb) -> unsubscribe, get(path), set(path, v), update(path, obj),
//      remove(path), onDisconnectSet(path, v), onDisconnectCancel(path), onConnected(cb)

export async function openDb(config) {
  const params = new URLSearchParams(location.search);
  const fb = config && config.firebase;
  const hasFirebase = fb && fb.apiKey && !/PASTE|YOUR_/i.test(fb.apiKey) && fb.databaseURL;
  if (params.has('dev') || (!hasFirebase && isLocalHost())) return devDb();
  if (!hasFirebase) return null;
  return firebaseDb(fb);
}

function isLocalHost() {
  return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}

async function firebaseDb(cfg) {
  const F = await import('./vendor/firebase.mjs');
  const app = F.initializeApp(cfg);
  const db = F.getDatabase(app);
  const r = p => F.ref(db, p);
  return {
    kind: 'firebase',
    sub(path, cb, onErr) {
      return F.onValue(r(path), snap => cb(snap.val()), err => onErr && onErr(err));
    },
    get: path => F.get(r(path)).then(s => s.val()),
    set: (path, v) => F.set(r(path), v === undefined ? null : v),
    update: (path, obj) => F.update(r(path), obj),
    remove: path => F.remove(r(path)),
    onDisconnectSet: (path, v) => F.onDisconnect(r(path)).set(v),
    onDisconnectCancel: path => F.onDisconnect(r(path)).cancel(),
    onConnected(cb) {
      return F.onValue(r('.info/connected'), s => cb(s.val() === true));
    }
  };
}

function devDb() {
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/db';
  let ws = null, open = false, seq = 0;
  const subs = new Map();      // id -> { path, cb }
  const waiting = new Map();   // id -> resolve
  const disc = new Map();      // path -> value
  const connCbs = new Set();
  let queue = [];

  function send(msg) {
    if (open) ws.send(JSON.stringify(msg));
    else queue.push(msg);
  }
  function request(msg) {
    return new Promise(res => { const id = ++seq; waiting.set(id, res); send({ ...msg, id }); });
  }
  function connect() {
    ws = new WebSocket(url);
    ws.onopen = () => {
      open = true;
      for (const [id, s] of subs) ws.send(JSON.stringify({ op: 'sub', id, path: s.path }));
      for (const [path, value] of disc) ws.send(JSON.stringify({ op: 'ondisc', path, value }));
      const q = queue; queue = [];
      q.forEach(m => ws.send(JSON.stringify(m)));
      connCbs.forEach(cb => cb(true));
    };
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.op === 'val') { const s = subs.get(m.id); if (s) s.cb(m.value); }
      else if (m.op === 'ack') { const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m.value); } }
    };
    ws.onclose = () => {
      const was = open; open = false;
      if (was) connCbs.forEach(cb => cb(false));
      setTimeout(connect, 600);
    };
  }
  connect();

  return {
    kind: 'dev',
    sub(path, cb) {
      const id = ++seq;
      subs.set(id, { path, cb });
      send({ op: 'sub', id, path });
      return () => { subs.delete(id); send({ op: 'unsub', id }); };
    },
    get: path => request({ op: 'get', path }),
    set: (path, value) => request({ op: 'set', path, value: value === undefined ? null : value }),
    update: (path, value) => request({ op: 'update', path, value }),
    remove: path => request({ op: 'set', path, value: null }),
    onDisconnectSet(path, value) { disc.set(path, value); send({ op: 'ondisc', path, value }); return Promise.resolve(); },
    onDisconnectCancel(path) { disc.delete(path); send({ op: 'ondisc-cancel', path }); return Promise.resolve(); },
    onConnected(cb) { connCbs.add(cb); if (open) cb(true); return () => connCbs.delete(cb); },
    // test hook: simulate a dropped connection
    _drop() { ws && ws.close(); }
  };
}
