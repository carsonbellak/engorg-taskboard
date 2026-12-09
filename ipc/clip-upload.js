// IPC handlers: Clip Finder → YouTube posting.
//
// Sign-in: the user's own OAuth client (type "Desktop app", created in their Google Cloud
// project and imported here as the downloaded JSON). The consent page opens in the system
// browser (Google blocks sign-in inside embedded webviews) with PKCE and a loopback redirect
// to a one-shot http server on 127.0.0.1:<random port>. The refresh token and the client
// secret are sealed (see below); access tokens live only in memory.
// The refresh token and client secret are sealed with DPAPI (ipc/clip-secrets.js) so the
// standalone EngOrg Clipper can upload too. The upload worker runs in ONE process
// (ipc/clip-owner.js): the clipper while it's running, else EngOrg.
// Scopes: youtube.upload (post) + youtube.readonly (show which channel is connected).
// If the consent screen is left in "Testing", Google expires the refresh token after 7 days,
// so the UI tells the user to press "Publish app" once.
//
// Posting: a persisted queue (appdata/clip_finder/uploads.json). Each item is uploaded with the
// resumable protocol in 8 MB chunks (progress → clipFinder:uploadProgress), one at a time.
// "spread" scheduling gives every clip its own publish slot (startHour, then every N hours,
// at most perDay a day) and uploads it right away as private + status.publishAt, which YouTube
// flips to public on time. Uploads use their own quota bucket (100 a day, 1 unit each), not
// the 10,000 units Clip Finder reads with. Since 2 Nov 2026 unaudited projects are no longer
// forced to private. The worker resumes 30 s after launch and after every enqueue.
// Desktop-only.
const { ipcMain, shell, dialog } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { CLIP_FINDER_DIR } = require('../config');
const secrets = require('./clip-secrets');
const owner = require('./clip-owner');

const DIR = CLIP_FINDER_DIR;
const CFG_FILE = path.join(DIR, 'youtube.json');
const QUEUE_FILE = path.join(DIR, 'uploads.json');
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
const CHUNK = 8 * 1024 * 1024; // multiple of 256 KiB, as the resumable protocol requires
const DEFAULT_OPTS = {
  privacy: 'public',          // when posting right away (schedule "now")
  schedule: 'spread',         // 'spread' = one publish slot each; 'now' = publish on upload
  startHour: 10, every: 3, perDay: 4,
  titleTpl: '{hook}',
  descTpl: '{hook}\n\nFrom {channel}: {url}\n\n#shorts',
  tags: 'shorts',
  category: '24',             // Entertainment
  autoPost: false,            // post every clip as soon as it's made
  autoMake: false,            // after the daily find, make the top N clips by itself
  autoMakeCount: 5,
};

let getWin = () => null;
let tokenCache = null;        // { token, exp }
let working = false;
let pausedUntil = 0;          // daily upload limit hit → wait until then
let pauseWhy = '';            // 'limit' | 'quota' | 'offline'

// ---- storage ------------------------------------------------------------------
function readJson(f, fb) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return fb; } }
function writeJson(f, o) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(f + '.tmp', f); }
function cfg() { const c = readJson(CFG_FILE, {}) || {}; c.opts = { ...DEFAULT_OPTS, ...(c.opts || {}) }; return c; }
function saveCfg(c) { writeJson(CFG_FILE, c); }
function queue() { return readJson(QUEUE_FILE, []) || []; }
function saveQueue(q) { writeJson(QUEUE_FILE, q.slice(-500)); }
const enc = (s) => secrets.protect(s);     // async
const dec = (s) => secrets.unprotect(s);   // async; null if missing or unreadable here
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function send(ch, data) {
  const w = getWin();
  try { if (w && !w.isDestroyed()) w.webContents.send(ch, data); } catch (_) {}
}
const changed = () => send('clipFinder:uploadsChanged', {});

// ---- OAuth --------------------------------------------------------------------------
async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(), signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error_description || j.error || `HTTP ${r.status}`); e.code = j.error; throw e; }
  return j;
}
async function accessToken() {
  if (tokenCache && tokenCache.exp - Date.now() > 120000) return tokenCache.token;
  const c = cfg();
  const refresh = await dec(c.refreshEnc);
  if (c.clientId && c.refreshEnc && !refresh) throw Object.assign(new Error('Open EngOrg once so the clipper can use your YouTube sign-in.'), { code: 'locked' });
  if (!c.clientId || !refresh) throw Object.assign(new Error('Connect your YouTube channel first.'), { code: 'not_connected' });
  try {
    const j = await tokenRequest({ client_id: c.clientId, client_secret: (await dec(c.clientSecretEnc)) || '', refresh_token: refresh, grant_type: 'refresh_token' });
    tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
    return tokenCache.token;
  } catch (e) {
    if (e.code === 'invalid_grant') {
      const c2 = cfg(); c2.needsReconnect = true; saveCfg(c2); changed();
      throw Object.assign(new Error('YouTube sign-in expired. Reconnect in Clip Finder → ⚙ (and press "Publish app" on the consent screen so it stops expiring).'), { code: 'reconnect' });
    }
    throw e;
  }
}
async function yt(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${await accessToken()}`, ...(opts.headers || {}) }, signal: AbortSignal.timeout(60000) });
  return r;
}
function connect(getMainWindow) {
  const c = cfg();
  if (!c.clientId) return Promise.resolve({ error: 'Import your OAuth client JSON first.' });
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  return new Promise((resolve) => {
    let done = false;
    const finish = (res) => { if (done) return; done = true; clearTimeout(timer); try { server.close(); } catch (_) {} resolve(res); };
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/') { res.writeHead(404); res.end(); return; }
      const page = (msg) => `<!doctype html><meta charset="utf-8"><title>EngOrg</title><body style="font:16px system-ui;padding:40px;background:#111;color:#eee">${msg}</body>`;
      if (u.searchParams.get('state') !== state) { res.writeHead(400, { 'Content-Type': 'text/html' }); res.end(page('Sign-in link didn’t match. Try again from EngOrg.')); return; }
      const err = u.searchParams.get('error');
      if (err) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(page('Sign-in was cancelled. You can close this tab.')); finish({ error: err === 'access_denied' ? 'Sign-in was cancelled.' : err }); return; }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(page('✅ Connected. You can close this tab and go back to EngOrg.'));
      try {
        const j = await tokenRequest({
          code: u.searchParams.get('code'), client_id: c.clientId, client_secret: (await dec(c.clientSecretEnc)) || '',
          redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier,
        });
        if (!j.refresh_token) throw new Error('Google didn’t return a long-lived token. Remove EngOrg from your Google account’s third-party access and connect again.');
        tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
        const sealed = await enc(j.refresh_token);
        const c2 = cfg();
        c2.refreshEnc = sealed;
        c2.needsReconnect = false;
        const r = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${j.access_token}` } });
        const cj = await r.json().catch(() => ({}));
        const ch = (cj.items || [])[0];
        c2.channel = ch ? { id: ch.id, title: ch.snippet.title, thumb: ((ch.snippet.thumbnails || {}).default || {}).url || '' } : null;
        saveCfg(c2);
        const w = getMainWindow();
        if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
        finish({ ok: true, channel: c2.channel, noChannel: !ch });
        kick();
      } catch (e) { finish({ error: e.message }); }
    });
    let redirect = '';
    const timer = setTimeout(() => finish({ error: 'Sign-in timed out. Try again.' }), 5 * 60000);
    server.listen(0, '127.0.0.1', () => {
      redirect = `http://127.0.0.1:${server.address().port}`;
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      Object.entries({
        client_id: c.clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '),
        access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state,
      }).forEach(([k, v]) => url.searchParams.set(k, v));
      shell.openExternal(url.toString());
    });
    server.on('error', (e) => finish({ error: e.message }));
  });
}

// ---- scheduling + templates -----------------------------------------------------------
function nextSlots(n, opts, taken) {
  const takenMin = new Set(taken.map(t => Math.round(t / 60000)));
  const minT = Date.now() + 20 * 60000;
  const out = [];
  const every = Math.max(0.5, +opts.every || 3), perDay = Math.max(1, Math.round(+opts.perDay || 4)), start = Math.min(23, Math.max(0, +opts.startHour || 0));
  for (let d = 0; out.length < n && d < 120; d++) {
    for (let k = 0; k < perDay && out.length < n; k++) {
      const h = start + k * every;
      if (h >= 24) break;
      const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + d);
      t.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
      const ms = t.getTime(), key = Math.round(ms / 60000);
      if (ms < minT || takenMin.has(key)) continue;
      takenMin.add(key); out.push(ms);
    }
  }
  return out;
}
function fill(tpl, v) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : ''));
}
const clean = (s, max) => String(s || '').replace(/[<>]/g, '').replace(/[ \t]+\n/g, '\n').trim().slice(0, max);

// ---- the upload worker ---------------------------------------------------------------
async function uploadOne(item) {
  const st = fs.statSync(item.path);
  const total = st.size;
  const meta = {
    snippet: { title: item.title, description: item.description, tags: item.tags, categoryId: item.category || '24' },
    status: item.publishAt
      ? { privacyStatus: 'private', publishAt: new Date(item.publishAt).toISOString(), selfDeclaredMadeForKids: false }
      : { privacyStatus: item.privacy || 'public', selfDeclaredMadeForKids: false },
  };
  let uploadUrl = item.uploadUrl;
  if (!uploadUrl) {
    const r = await yt('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(total) },
      body: JSON.stringify(meta),
    });
    if (!r.ok) throw await apiError(r);
    uploadUrl = r.headers.get('location');
    if (!uploadUrl) throw new Error('YouTube didn’t start the upload.');
    item.uploadUrl = uploadUrl;
    persistItem(item);
  }
  // Where to (re)start: ask YouTube how much it already has.
  let offset = 0;
  {
    const r = await yt(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes */${total}` } });
    if (r.status === 200 || r.status === 201) return (await r.json()).id;
    if (r.status === 308) { const rg = r.headers.get('range'); offset = rg ? (+rg.split('-')[1] + 1) : 0; }
    else if (r.status === 404 || r.status === 410) { item.uploadUrl = null; persistItem(item); return uploadOne(item); }
  }
  const fd = fs.openSync(item.path, 'r');
  try {
    while (offset < total) {
      const len = Math.min(CHUNK, total - offset);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, offset);
      let r, tries = 0;
      for (;;) {
        try {
          r = await yt(uploadUrl, { method: 'PUT', headers: { 'Content-Length': String(len), 'Content-Range': `bytes ${offset}-${offset + len - 1}/${total}` }, body: buf });
          if (r.status >= 500 && tries < 3) throw new Error(`HTTP ${r.status}`);
          break;
        } catch (e) {
          if (++tries > 3) throw e;
          await new Promise(res => setTimeout(res, 2000 * tries));
        }
      }
      if (r.status === 200 || r.status === 201) { send('clipFinder:uploadProgress', { qid: item.qid, pct: 100 }); return (await r.json()).id; }
      if (r.status !== 308) throw await apiError(r);
      const rg = r.headers.get('range');
      offset = rg ? (+rg.split('-')[1] + 1) : offset + len;
      send('clipFinder:uploadProgress', { qid: item.qid, pct: Math.round(100 * offset / total) });
    }
  } finally { fs.closeSync(fd); }
  throw new Error('Upload ended without a video id.');
}
async function apiError(r) {
  const j = await r.json().catch(() => ({}));
  const reason = j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason;
  let msg = (j.error && j.error.message) || `HTTP ${r.status}`;
  if (reason === 'uploadLimitExceeded') msg = 'Your channel hit YouTube’s daily upload limit (lower for newer channels; verifying your phone in YouTube Studio raises it). The rest go up later.';
  else if (reason === 'quotaExceeded') msg = 'The app’s daily upload quota (100) is used up. The rest go up after midnight Pacific.';
  if (reason === 'invalidPublishAt') msg = 'YouTube rejected the scheduled time.';
  if (reason === 'youtubeSignupRequired') msg = 'That Google account has no YouTube channel yet. Create one, then reconnect.';
  return Object.assign(new Error(msg.replace(/<[^>]+>/g, '')), { reason, status: r.status });
}
function persistItem(item) {
  const q = queue();
  const i = q.findIndex(x => x.qid === item.qid);
  if (i >= 0) { q[i] = item; saveQueue(q); }
}
async function kick() {
  if (working || Date.now() < pausedUntil || !owner.isOwner()) return;
  const c = cfg();
  if (!c.refreshEnc || c.needsReconnect) return;
  working = true;
  try {
    for (;;) {
      const item = queue().find(x => x.state === 'queued');
      if (!item) break;
      if (!fs.existsSync(item.path)) { Object.assign(item, { state: 'error', error: 'The clip file is gone.' }); persistItem(item); changed(); continue; }
      if (item.publishAt && item.publishAt < Date.now() + 15 * 60000) { // its slot passed while waiting: take the next one
        const taken = queue().filter(x => x.publishAt && x.qid !== item.qid && x.state !== 'error').map(x => x.publishAt);
        item.publishAt = nextSlots(1, cfg().opts, taken)[0] || null;
      }
      item.state = 'uploading'; persistItem(item); changed();
      try {
        const id = await uploadOne(item);
        Object.assign(item, { state: 'done', netFails: 0, videoId: id, url: `https://youtube.com/shorts/${id}`, doneAt: Date.now(), uploadUrl: null, error: null });
      } catch (e) {
        if (e.reason === 'uploadLimitExceeded' || e.reason === 'quotaExceeded') {
          item.state = 'queued'; item.error = e.message;
          // The app's quota resets at midnight Pacific (check back every 3 h); the channel's own
          // upload limit is a rolling window, so try again every hour to post as soon as it allows.
          pausedUntil = Date.now() + (e.reason === 'uploadLimitExceeded' ? 1 : 3) * 3600e3;
          pauseWhy = e.reason === 'uploadLimitExceeded' ? 'limit' : 'quota';
          persistItem(item); changed();
          break;
        }
        if (e.code === 'reconnect' || e.code === 'not_connected' || e.code === 'locked') { item.state = 'queued'; item.error = e.message; persistItem(item); changed(); break; }
        // No internet (the PC asleep or just woken, Wi-Fi dropping): not the clip's fault. Keep it
        // queued and try again in 10 min (the upload resumes where it stopped); only after many
        // such tries in a row does it count as failed.
        if (!e.status && !e.reason && /fetch failed|timed? ?out|aborted|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|network|socket/i.test(`${e.name} ${e.message} ${e.cause && e.cause.code || ''}`)
          && (item.netFails = (item.netFails || 0) + 1) < 12) {
          item.state = 'queued'; item.error = 'No internet, trying again shortly';
          pausedUntil = Date.now() + 10 * 60000; pauseWhy = 'offline';
          persistItem(item); changed();
          setTimeout(kick, 10 * 60000 + 1000);
          break;
        }
        Object.assign(item, { state: 'error', error: e.message });
      }
      persistItem(item); changed();
    }
  } finally { working = false; }
}

function status() {
  const c = cfg();
  return {
    hasClient: !!c.clientId, connected: !!c.refreshEnc && !c.needsReconnect, needsReconnect: !!c.needsReconnect,
    channel: c.channel || null, opts: c.opts, defaults: DEFAULT_OPTS,
    queue: queue().slice(-200), paused: Date.now() < pausedUntil, pausedUntil: Date.now() < pausedUntil ? pausedUntil : 0, pauseWhy: Date.now() < pausedUntil ? pauseWhy : '', working,
  };
}

// items: [{ path, hook, title (source video), channel (source channel), sourceId, cta?, hashtags? }]
// mode: 'spread' (scheduled slots) | 'now' (public on upload) | omitted = the saved setting.
function enqueue(items, mode) {
  const c = cfg();
  const o = { ...c.opts, ...(mode === 'spread' || mode === 'now' ? { schedule: mode } : {}) };
  const q = queue();
  const fresh = (Array.isArray(items) ? items : []).filter(it => it && typeof it.path === 'string' && fs.existsSync(it.path)
    && !q.some(x => x.path === it.path && x.state !== 'error'));
  const taken = q.filter(x => x.publishAt && x.state !== 'error').map(x => x.publishAt);
  const slots = o.schedule === 'spread' ? nextSlots(fresh.length, o, taken) : [];
  const tags = String(o.tags || '').split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
  fresh.forEach((it, i) => {
    // From the AI edit (Clip Finder): an end question and topical hashtags.
    const hashtags = (Array.isArray(it.hashtags) ? it.hashtags : []).map(t => String(t).replace(/[^\w]/g, '')).filter(Boolean).slice(0, 5);
    const vars = {
      hook: it.hook || it.title || '', title: it.title || '', channel: it.channel || '',
      url: it.sourceId ? `https://youtu.be/${it.sourceId}` : '', date: new Date().toLocaleDateString(),
      cta: it.cta || '', hashtags: hashtags.map(t => '#' + t).join(' '),
    };
    // Templates saved before these existed don't mention them: the question leads the
    // description (it's what invites comments) and the hashtags go before the closing #shorts.
    let desc = fill(o.descTpl, vars);
    if (vars.cta && !/\{cta\}/.test(o.descTpl || '')) desc = `${vars.cta}\n\n${desc}`;
    if (vars.hashtags && !/\{hashtags\}/.test(o.descTpl || '')) desc = /#shorts\s*$/i.test(desc) ? desc.replace(/#shorts\s*$/i, `${vars.hashtags} #shorts`) : `${desc}\n\n${vars.hashtags}`;
    q.push({
      qid: crypto.randomBytes(6).toString('hex'), path: it.path, sourceId: it.sourceId || null,
      title: clean(fill(o.titleTpl, vars), 100) || 'Clip',
      description: clean(desc, 4900),
      tags: [...tags, ...(it.channel ? [it.channel] : []), ...hashtags].slice(0, 15),
      category: o.category, privacy: o.privacy, publishAt: slots[i] || null,
      state: 'queued', addedAt: Date.now(),
    });
  });
  saveQueue(q);
  changed();
  kick();
  return { ok: true, added: fresh.length, skipped: (items || []).length - fresh.length };
}

// How many more clips the posting schedule can take in the next [days] days: free 'spread'
// slots in that window, or (posting right away) what's left of perDay today. Clips that are
// queued, uploading or scheduled for later already hold their slot; failed ones don't.
// mode 'spread' (the Autopilot always passes it) counts the schedule's time slots even when the
// saved "When" setting is "Right away", which only applies to clips posted by hand.
function openSlots(days, mode) {
  const base = cfg().opts;
  const o = mode === 'spread' || mode === 'now' ? { ...base, schedule: mode } : base;
  const q = queue(), now = Date.now();
  const perDay = Math.max(1, Math.round(+o.perDay || 4));
  if (o.schedule === 'now') {
    const today = new Date().toDateString();
    const used = q.filter(x => x.state === 'queued' || x.state === 'uploading' || (x.state === 'done' && x.doneAt && new Date(x.doneAt).toDateString() === today)).length;
    return Math.max(0, perDay - used);
  }
  const taken = q.filter(x => x.publishAt && x.state !== 'error').map(x => x.publishAt);
  const unslotted = q.filter(x => !x.publishAt && (x.state === 'queued' || x.state === 'uploading')).length;
  const until = now + Math.max(1, days) * 86400e3;
  const free = nextSlots(perDay * (Math.max(1, days) + 1), o, taken).filter(t => t <= until).length;
  return Math.max(0, free - unslotted);
}

module.exports = function register(getMainWindow) {
  getWin = getMainWindow;
  // An upload that was running when the app closed resumes from where YouTube says it stopped.
  try {
    const q = queue();
    if (q.some(x => x.state === 'uploading')) { q.forEach(x => { if (x.state === 'uploading') x.state = 'queued'; }); saveQueue(q); }
  } catch (_) {}

  ipcMain.handle('clipFinder:ytStatus', () => status());
  // The OAuth client JSON downloaded from Google Cloud ("Desktop app" type).
  ipcMain.handle('clipFinder:ytImportClient', async () => {
    const r = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Pick the OAuth client JSON you downloaded', properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    let j;
    try { j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch (_) { return { error: 'That isn’t a valid JSON file.' }; }
    const inst = j.installed;
    if (!inst) return { error: j.web ? 'That’s a "Web application" client. Create one of type "Desktop app" instead.' : 'That file doesn’t look like an OAuth client JSON.' };
    if (!inst.client_id) return { error: 'No client_id in that file.' };
    const c = cfg();
    c.clientId = inst.client_id;
    c.clientSecretEnc = inst.client_secret ? await enc(inst.client_secret) : null;
    c.refreshEnc = null; c.channel = null; tokenCache = null;
    saveCfg(c);
    return { ok: true };
  });
  ipcMain.handle('clipFinder:ytConnect', () => connect(getMainWindow));
  ipcMain.handle('clipFinder:ytDisconnect', async () => {
    const c = cfg();
    const refresh = await dec(c.refreshEnc);
    if (refresh) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(refresh), { method: 'POST' }).catch(() => {});
    c.refreshEnc = null; c.channel = null; c.needsReconnect = false; tokenCache = null;
    saveCfg(c);
    return { ok: true };
  });
  ipcMain.handle('clipFinder:ytOpenConsole', (event, which) => {
    const urls = {
      client: 'https://console.cloud.google.com/auth/clients/create',
      audience: 'https://console.cloud.google.com/auth/audience',
    };
    shell.openExternal(urls[which] || urls.client);
    return { ok: true };
  });
  ipcMain.handle('clipFinder:ytSetOpts', (event, patch) => {
    const c = cfg();
    const o = c.opts;
    for (const [k, v] of Object.entries(patch || {})) {
      if (k === 'privacy' && ['public', 'unlisted', 'private'].includes(v)) o.privacy = v;
      else if (k === 'schedule' && ['spread', 'now'].includes(v)) o.schedule = v;
      else if (k === 'startHour') o.startHour = Math.min(23, Math.max(0, Math.round(+v) || 0));
      else if (k === 'every') o.every = Math.min(24, Math.max(0.5, +v || 3));
      else if (k === 'perDay') o.perDay = Math.min(24, Math.max(1, Math.round(+v) || 1));
      else if (k === 'autoMakeCount') o.autoMakeCount = Math.min(50, Math.max(1, Math.round(+v) || 1));
      else if (['titleTpl', 'descTpl', 'tags'].includes(k)) o[k] = String(v || '').slice(0, 4000);
      else if (k === 'category' && /^\d{1,3}$/.test(String(v))) o.category = String(v);
      else if (k === 'autoPost' || k === 'autoMake') o[k] = !!v;
    }
    saveCfg(c);
    return { ok: true, opts: o };
  });
  ipcMain.handle('clipFinder:ytQueue', (event, items, mode) => enqueue(items, mode));
  ipcMain.handle('clipFinder:ytRetry', (event, qid) => {
    const q = queue(); const it = q.find(x => x.qid === qid);
    if (it && it.state === 'error') { it.state = 'queued'; it.error = null; it.retryAt = Date.now(); saveQueue(q); changed(); pausedUntil = 0; kick(); }
    return { ok: true };
  });
  ipcMain.handle('clipFinder:ytRemove', (event, qid) => {
    const q = queue().filter(x => !(x.qid === qid && x.state !== 'uploading'));
    saveQueue(q); changed();
    return { ok: true };
  });
  ipcMain.handle('clipFinder:ytOpen', (event, url) => {
    if (/^https:\/\/(www\.)?(youtube\.com|youtu\.be|studio\.youtube\.com)\//.test(String(url))) shell.openExternal(url);
    return { ok: true };
  });

  // The other process changed the queue. Clipper: upload what EngOrg queued now (a Retry there
  // also lifts a daily-limit pause). EngOrg: refresh the screen with the clipper's progress.
  let seen = Date.now();
  fs.watchFile(QUEUE_FILE, { interval: 3000 }, () => {
    if (owner.role === 'clipper') {
      if (queue().some(x => x.retryAt > seen)) pausedUntil = 0;
      seen = Date.now();
      kick();
    } else if (!owner.isOwner()) changed();
  });
  // EngOrg re-seals sign-ins saved by safeStorage as DPAPI, so the clipper can read them.
  if (owner.role === 'app') setTimeout(async () => {
    try {
      const c = cfg();
      if (!secrets.isLegacy(c.refreshEnc) && !secrets.isLegacy(c.clientSecretEnc)) return;
      const r = await secrets.reseal(c.refreshEnc), cs = await secrets.reseal(c.clientSecretEnc);
      const c2 = cfg();
      if (c.refreshEnc && r) c2.refreshEnc = r;
      if (c.clientSecretEnc && cs) c2.clientSecretEnc = cs;
      saveCfg(c2);
    } catch (_) {}
  }, 6000);

  setTimeout(() => { kick(); }, 30000);
  setInterval(() => { kick(); }, 15 * 60000); // picks up after the daily-limit pause or a reconnect
};

module.exports._test = { nextSlots, fill, clean, DEFAULT_OPTS };
// For the Clip Finder Autopilot (ipc/clip-finder.js), which fills the schedule by itself.
module.exports.enqueue = enqueue;
module.exports.openSlots = openSlots;
module.exports.status = status;
module.exports.kick = () => kick();
