// EngInk live mirror — desktop server side.
//
// The native EngInk (Android) app streams the strokes you write to this desktop over the LAN, and
// the Engineering > EngInk utility reflects them read-only. This module owns the two sockets:
//   - a WebSocket server (ws) on ENGINK_MIRROR_PORT that the tablet connects to and pushes strokes at
//   - a UDP socket on ENGINK_DISCOVERY_PORT for zero-config discovery (the tablet broadcasts a probe,
//     we reply with our host/port/pairing-code so the tablet can list nearby PCs)
//
// Everything stays on the local network — no cloud. A 6-digit pairing code (shown in the utility)
// gates connections so a random LAN device can't silently mirror. Parsed client messages are
// forwarded to the renderer via the 'engink:message' channel; the renderer does all the drawing.
//
// Ink tool: the same port also answers HTTP at /ink/* for `tools/engink/ink.js` (used by Claude Code
// to rearrange real handwriting). It relays to the paired tablet: inkGet → inkPages (a page's exact
// saved JSON + rev), inkSet → inkSetResult (whole pages replaced as one undo step on the tablet).
// Loopback only, no browser Origin, and a custom header — so neither the LAN nor a web page can drive it.

const os = require('os');
const http = require('http');
const crypto = require('crypto');
const dgram = require('dgram');
const { ipcMain } = require('electron');
const WebSocketServer = require('ws').Server;
const config = require('./../config');
const state = require('./../state');

// Pick this machine's primary LAN IPv4 (first non-internal). Shown to the user so they can also
// pair by typing host:port if discovery is blocked on their network.
function localLanIp() {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const addr of list) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }
  return '127.0.0.1';
}

function newCode() {
  return String(Math.floor(100000 + Math.random() * 900000)); // 6 digits
}

let getWin = () => null;
function send(channel, payload) {
  try { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(channel, payload); } catch (_) {}
}

function statusObject() {
  const m = state.enginkMirror;
  if (!m) return { running: false };
  return {
    running: true,
    host: localLanIp(),
    port: config.ENGINK_MIRROR_PORT,
    code: m.code,
    clients: [...m.clients.values()].filter(c => c.authed).map(c => ({ device: c.device, version: c.version })),
  };
}

// ---- ink tool relay ----
const TOOL_REPLIES = new Set(['inkPages', 'inkSetResult', 'inkError']);

// The tablet to talk to: the most recently authed live socket.
function tabletSocket(m) {
  let best = null;
  for (const [ws, info] of m.clients) if (info.authed && ws.readyState === 1 && (!best || info.since > best.info.since)) best = { ws, info };
  return best;
}

function askTablet(m, msg, timeoutMs) {
  const t = tabletSocket(m);
  if (!t) return Promise.resolve({ t: 'inkError', error: 'No tablet is mirroring to this PC over Wi-Fi. In EngInk, start the mirror and pick this PC (the internet mirror is view-only).' });
  const req = crypto.randomBytes(6).toString('hex');
  return new Promise((resolve) => {
    const timer = setTimeout(() => { m.pending.delete(req); resolve({ t: 'inkError', error: 'The tablet did not answer in time. Is EngInk open on that notebook? (Older EngInk builds ignore the ink tool.)' }); }, timeoutMs);
    m.pending.set(req, (reply) => { clearTimeout(timer); resolve(reply); });
    try { t.ws.send(JSON.stringify({ ...msg, req })); }
    catch (e) { clearTimeout(timer); m.pending.delete(req); resolve({ t: 'inkError', error: String(e && e.message || e) }); }
  });
}

function isLoopback(addr) { return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'; }

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleTool(m, req, res) {
  const reply = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  // Local tool only: not from the LAN, not from a web page (browsers always send Origin, and can't add
  // the custom header cross-origin without a preflight we never answer).
  if (!isLoopback(req.socket.remoteAddress) || req.headers.origin || req.headers['x-engink-tool'] !== '1') return reply(403, { error: 'forbidden' });
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/ink/status') {
      const t = tabletSocket(m);
      return reply(200, { running: true, tablet: t ? { device: t.info.device, version: t.info.version } : null, notebook: m.lastOpen || null });
    }
    if (req.method === 'POST' && (url.pathname === '/ink/get' || url.pathname === '/ink/set')) {
      const body = JSON.parse((await readBody(req, 64 * 1024 * 1024)) || '{}');
      const get = url.pathname === '/ink/get';
      const msg = get ? { t: 'inkGet', pages: Array.isArray(body.pages) ? body.pages : null }
        : { t: 'inkSet', nb: String(body.nb || ''), pages: Array.isArray(body.pages) ? body.pages : [], force: !!body.force };
      const out = await askTablet(m, msg, get ? 30000 : 60000);
      delete out.req;
      return reply(out.t === 'inkError' ? 409 : 200, out);
    }
    return reply(404, { error: 'unknown route' });
  } catch (e) {
    return reply(400, { error: String(e && e.message || e) });
  }
}

function stop() {
  const m = state.enginkMirror;
  if (!m) return;
  try { m.udp && m.udp.close(); } catch (_) {}
  try {
    for (const ws of m.wss.clients) { try { ws.terminate(); } catch (_) {} }
    m.wss.close();
  } catch (_) {}
  try { m.server && m.server.close(); } catch (_) {}
  for (const done of m.pending.values()) { try { done({ t: 'inkError', error: 'mirror stopped' }); } catch (_) {} }
  if (m.heartbeat) clearInterval(m.heartbeat);
  state.enginkMirror = null;
  send('engink:message', { t: 'server', running: false });
}

function start() {
  if (state.enginkMirror) return statusObject();

  const code = newCode();
  const clients = new Map(); // ws -> { device, version, authed, since }
  const pending = new Map(); // ink-tool req id -> resolve(reply)
  const m = { code, clients, pending, lastOpen: null };

  // ---- WebSocket server (stroke stream), sharing its port with the ink tool's HTTP routes ----
  const server = http.createServer((req, res) => {
    if (req.url && req.url.startsWith('/ink/')) { handleTool(m, req, res); return; }
    res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('Upgrade Required');
  });
  const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 * 1024 });

  wss.on('connection', (ws) => {
    const info = { device: '', version: '', authed: false, since: 0 };
    clients.set(ws, info);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch (_) { return; }
      if (!msg || typeof msg.t !== 'string') return;

      // Gate everything behind a valid pairing code (sent in the first `hello`).
      if (!info.authed) {
        if (msg.t !== 'hello') return;
        if (String(msg.code || '') !== code) {
          try { ws.send(JSON.stringify({ t: 'reject', reason: 'code' })); } catch (_) {}
          try { ws.close(); } catch (_) {}
          return;
        }
        info.authed = true;
        info.since = Date.now();
        info.device = String(msg.device || 'Tablet').slice(0, 60);
        info.version = String(msg.version || '').slice(0, 20);
        try { ws.send(JSON.stringify({ t: 'welcome' })); } catch (_) {}
        send('engink:message', { t: 'client', connected: true, device: info.device, version: info.version });
        send('engink:status', statusObject());
        // The renderer pops a "tablet connected" card; flash the taskbar so it's noticed from the background.
        try { const w = getWin(); if (w && !w.isDestroyed() && !w.isFocused()) w.flashFrame(true); } catch (_) {}
        return;
      }

      // Replies to the ink tool go to whoever asked, not the renderer.
      if (TOOL_REPLIES.has(msg.t)) {
        const done = pending.get(msg.req);
        if (done) { pending.delete(msg.req); done(msg); }
        return;
      }
      if (msg.t === 'open') m.lastOpen = { id: msg.id, title: msg.title, pageCount: msg.pageCount };

      // Authed stroke/notebook traffic — hand straight to the renderer to draw.
      send('engink:message', msg);
    });

    const drop = () => {
      if (!clients.has(ws)) return;
      clients.delete(ws);
      if (info.authed) {
        send('engink:message', { t: 'client', connected: false, device: info.device });
        send('engink:status', statusObject());
      }
    };
    ws.on('close', drop);
    ws.on('error', drop);
  });

  const onError = (err) => {
    send('engink:message', { t: 'server', running: false, error: String(err && err.message || err) });
  };
  wss.on('error', onError);
  server.on('error', onError);
  server.listen(config.ENGINK_MIRROR_PORT);

  // Drop dead sockets so a tablet that vanished doesn't linger as "connected".
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) { try { ws.terminate(); } catch (_) {} continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch (_) {}
    }
  }, 15000);

  // ---- UDP discovery responder ----
  const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udp.on('message', (buf, rinfo) => {
    let probe;
    try { probe = JSON.parse(buf.toString()); } catch (_) { return; }
    if (!probe || probe.engink !== 'discover') return;
    const reply = Buffer.from(JSON.stringify({
      engink: 'here', name: os.hostname(), port: config.ENGINK_MIRROR_PORT, code,
    }));
    try { udp.send(reply, rinfo.port, rinfo.address); } catch (_) {}
  });
  udp.on('error', () => { /* discovery is best-effort; manual pairing still works */ });
  try { udp.bind(config.ENGINK_DISCOVERY_PORT); } catch (_) {}

  state.enginkMirror = Object.assign(m, { wss, server, udp, heartbeat });
  send('engink:message', { t: 'server', running: true });
  return statusObject();
}

module.exports = function registerEnginkMirror(getMainWindow) {
  getWin = getMainWindow;
  // Listen from launch, so starting a mirror on the tablet finds this PC without first opening
  // Engineering > EngInk here. Delayed a moment so it never competes with window startup.
  setTimeout(() => { try { start(); } catch (_) { /* port busy etc. — the utility can retry */ } }, 2000);
  ipcMain.handle('engink:start', () => { try { return start(); } catch (e) { return { running: false, error: String(e && e.message || e) }; } });
  ipcMain.handle('engink:stop', () => { stop(); return { running: false }; });
  ipcMain.handle('engink:status', () => statusObject());
};

module.exports.stop = stop;
