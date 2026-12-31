// IPC handlers: PC Optimizer utility (renderer/pc-optimizer.js). Desktop-only, Windows-only.
//
//   ipc/disk-scan.js  the storage engine, in a process of its own (scan, map, duplicates, cleaning)
//   ipc/pc-clean.js   what may be cleaned and what is protected
//   ipc/pc-games.js   installed games and when they were last played
//   ipc/pc-perf.js    running programs, startup apps, power plans, Windows switches
//
// The renderer works with ids, never with paths: a file or folder is an id from the last scan, a
// clean-up item is an id from pc-clean.js. Paths and protection rules are looked up again here
// right before anything happens. From the map, things only ever go to the Recycle Bin
// (Electron's trashItem fails instead of deleting when something is too big for it).
const { ipcMain, shell, dialog, app } = require('electron');
const { fork } = require('child_process');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config');
const perf = require('./pc-perf');
const clean = require('./pc-clean');

const DIR = path.join(DATA_DIR, 'pc_optimizer');
const IDLE_MS = 20 * 60000; // the scan is dropped from memory after this long without a question

let child = null, seq = 0, idleTimer = null;
const waiting = new Map();
const listeners = new Map(); // progress kind → the window that started the job

function stopChild() { const c = child; child = null; clearTimeout(idleTimer); if (c && c.connected) c.disconnect(); }
function start() {
  if (child) return child;
  const c = fork(path.join(__dirname, 'disk-scan.js'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], serialization: 'advanced', windowsHide: true });
  child = c;
  c.on('message', (m) => {
    if (m.event === 'progress') {
      const to = listeners.get(m.kind);
      if (to && !to.isDestroyed()) to.send('pcOptimizer:progress', m);
      return;
    }
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error)); else w.resolve(m.result);
  });
  const lost = () => {
    if (child === c) child = null;
    for (const [id, w] of waiting) if (w.child === c) { waiting.delete(id); w.reject(new Error('The storage engine stopped. Try again.')); }
  };
  c.on('exit', lost); c.on('error', lost);
  return c;
}
function ask(op, args) {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!waiting.size) stopChild(); }, IDLE_MS);
  return new Promise((resolve, reject) => {
    const c = start(), id = ++seq;
    waiting.set(id, { resolve, reject, child: c });
    c.send({ id, op, args });
  });
}

// Windows pages and tools the screen may open.
const sys = (f) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', f);
const PLACES = {
  apps: () => shell.openExternal('ms-settings:appsfeatures'),
  storage: () => shell.openExternal('ms-settings:storagesense'),
  startup: () => shell.openExternal('ms-settings:startupapps'),
  update: () => shell.openExternal('ms-settings:windowsupdate'),
  bin: () => shell.openExternal('shell:RecycleBinFolder'),
  cleanmgr: () => shell.openPath(sys('cleanmgr.exe')),
  defrag: () => shell.openPath(sys('dfrgui.exe')),
  taskmgr: () => shell.openPath(sys('Taskmgr.exe')),
};

module.exports = function register(getMainWindow) {
  // Every handler answers { error } instead of throwing, so the screen can say what went wrong.
  const on = (name, fn) => ipcMain.handle('pcOptimizer:' + name, async (e, ...a) => {
    try { return await fn(e, ...a); } catch (err) { return { error: err.message || String(err) }; }
  });
  const job = (kind, fn) => (e, ...a) => { listeners.set(kind, e.sender); return fn(...a); };

  // ---- overview ----
  let healthAt = 0, healthLast = null;
  on('overview', async () => {
    if (!healthLast || Date.now() - healthAt > 10 * 60000) { healthLast = await perf.health(); healthAt = Date.now(); }
    return { drives: perf.drives(), bin: perf.recycleBin(), health: healthLast, plans: await perf.plans(), supported: process.platform === 'win32' };
  });

  // ---- storage ----
  on('scan', job('scan', async (root) => {
    const drive = perf.drives().find(d => d.root.toLowerCase() === String(root).toLowerCase());
    if (drive) return ask('scan', { root: drive.root, ntfs: drive.fs === 'NTFS', used: drive.used, snapFile: path.join(DIR, `sizes_${drive.root[0]}.json`) });
    if (!path.isAbsolute(String(root)) || !fs.statSync(root).isDirectory()) throw new Error('That folder doesn’t exist.');
    const on = perf.drives().find(d => String(root).toLowerCase().startsWith(d.root.toLowerCase()));
    return ask('scan', { root: path.resolve(root), ntfs: !!on && on.fs === 'NTFS' });
  }));
  on('pickFolder', async () => {
    const r = await dialog.showOpenDialog(getMainWindow(), { title: 'Which folder?', properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  on('state', () => (child ? ask('state') : null));
  // Cheap enough to ask every few seconds: has anything on the drives or in the bin changed?
  on('pulse', async () => ({ drives: perf.drives(), bin: perf.recycleBin(), games: child ? await ask('gamesKey') : '' }));
  // Checks the scan against the drive. null = no scan in memory any more.
  on('refresh', (e, all) => (child ? ask('refresh', { drives: perf.drives().map(d => ({ root: d.root, used: d.used })), all: !!all }) : null));
  on('alive', (e, ids) => ask('alive', { ids: (ids || []).map(String) }));
  on('view', (e, id) => ask('view', { id }));
  on('largest', (e, opts) => ask('largest', opts || {}));
  on('kinds', () => ask('kinds'));
  on('grown', () => ask('grown'));
  on('duplicates', job('dups', () => ask('duplicates')));
  on('cancel', (e, kind) => (child ? ask('cancel', { kind }) : true));
  on('info', async (e, id) => (await ask('find', { ids: [String(id)] }))[0] || { error: 'That is gone. Scan again.' });
  on('reveal', async (e, id) => {
    const [f] = await ask('find', { ids: [id] });
    if (f) shell.showItemInFolder(f.path);
    return f ? { path: f.path } : { error: 'That is gone. Scan again.' };
  });
  on('trash', async (e, ids) => {
    const found = (await ask('find', { ids: (ids || []).map(String) })).sort((a, b) => a.path.length - b.path.length);
    const done = [], failed = [];
    let bytes = 0;
    for (const f of found) {
      const g = clean.guard(f.path, f.dir);
      if (g && g.block) { failed.push({ path: f.path, why: g.block }); continue; }
      if (fs.existsSync(f.path)) {
        try { await shell.trashItem(f.path); } catch (_) {
          failed.push({ path: f.path, why: 'Windows couldn’t move it. It is open in a program, or too big for the Recycle Bin.' });
          continue;
        }
      }
      done.push(f.id); bytes += f.bytes;
    }
    const state = done.length ? await ask('removed', { ids: done }) : null;
    return { done, bytes, failed, state };
  });

  // ---- games ----
  let games = [];
  on('games', async () => { games = await ask('games'); return games; });
  on('uninstallGame', async (e, id) => {
    const g = games.find(x => x.id === id);
    if (!g) throw new Error('That game is gone. Refresh the list.');
    if (g.appid) await shell.openExternal('steam://uninstall/' + g.appid); else await PLACES.apps();
    return { store: g.store };
  });
  on('openGame', async (e, id) => { const g = games.find(x => x.id === id); return g ? { error: await shell.openPath(g.path) || undefined } : { error: 'That game is gone.' }; });

  // ---- clean-up ----
  on('cleanSizes', async () => ({ ...(await ask('cleanSizes')), bin: perf.recycleBin() }));
  on('clean', job('clean', async (ids) => {
    const before = perf.drives().find(d => d.system);
    const results = await ask('clean', { ids: (ids || []).map(String) });
    const after = perf.drives().find(d => d.system);
    return { results, freed: results.reduce((s, r) => s + (r.freed || 0), 0), freeNow: after && after.free, freeBefore: before && before.free };
  }));
  on('emptyBin', () => perf.emptyBin());
  on('systemClean', () => perf.systemClean());
  on('open', async (e, what) => {
    if (PLACES[what]) { await PLACES[what](); return { ok: true }; }
    const spot = clean.SPOTS.find(s => 'spot:' + s.id === what);
    if (!spot) throw new Error('Unknown place');
    await shell.openPath(spot.path);
    return { ok: true };
  });

  // ---- speed ----
  on('sample', () => perf.sample());
  on('appNames', (e, force) => perf.appNames(force));
  on('endApp', (e, key, force) => perf.endApp(key, !!force));
  on('startup', () => perf.startup());
  on('setStartup', (e, id, state) => perf.setStartup(String(id), !!state));
  on('setPlan', (e, id) => perf.setPlan(String(id)));
  on('switches', () => perf.switches());
  on('setSwitch', (e, id, state) => perf.setSwitch(String(id), !!state));

  app.on('before-quit', stopChild);
};
