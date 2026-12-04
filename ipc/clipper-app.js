// EngOrg Clipper — Clip Finder's background work as its own Windows startup app.
//
// The same Electron install run with `--clipper` (main.js hands over before anything else
// loads): no window, just a tray icon. It runs the very same modules as EngOrg
// (ipc/clip-finder.js: daily run + Autopilot; ipc/clip-upload.js: the upload worker), so it
// finds, makes and posts clips with EngOrg fully closed. While it runs it owns that work
// (ipc/clip-owner.js heartbeat) and EngOrg's Clip Finder screen only shows and edits it: both
// share appdata/clip_finder/, and each watches the files the other writes.
//
// It has its OWN app profile ("%APPDATA%\EngOrg Clipper"), so it never touches EngOrg's
// Local Storage / IndexedDB and has its own single-instance lock (Electron keys both on the
// profile). That's also why secrets are DPAPI-sealed (ipc/clip-secrets.js), not safeStorage.
//
// Startup: a Windows "Run" entry named "EngOrg Clipper" (separate from any EngOrg entry),
// turned on/off from Clip Finder → Autopilot or the tray. EngOrg asks a running clipper to quit
// through clipper_ctl.json (a clean app.quit, never a process kill).
const { app, Tray, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const owner = require('./clip-owner');

const NAME = 'EngOrg Clipper';
const ROOT = path.join(__dirname, '..');
// Dev installs run `electron .`, so the app folder goes before our flags; a packaged exe needs none.
const launchArgs = (extra) => (app.isPackaged ? extra : [ROOT, ...extra]);
const loginOpts = () => ({ path: process.execPath, args: launchArgs(['--clipper']), name: NAME });
// start.bat puts the bundled Node on PATH; a launch from Windows sign-in doesn't.
const withPath = () => ({ ...process.env, PATH: `${path.join(ROOT, 'nodejs')};${process.env.PATH || ''}` });

/** Is the clipper set to start with Windows? */
function startupEnabled() {
  try {
    const s = app.getLoginItemSettings(loginOpts());
    const it = (s.launchItems || []).find(i => i.name === NAME);
    return it ? it.enabled !== false : !!s.openAtLogin;
  } catch (_) { return false; }
}
function setStartup(on) {
  try { app.setLoginItemSettings({ ...loginOpts(), openAtLogin: !!on, enabled: !!on }); } catch (_) {}
}

/** Start the clipper now (from EngOrg), unless one is already running. */
function launch() {
  if (owner.clipperAlive()) return;
  try {
    spawn(process.execPath, launchArgs(['--clipper']), { cwd: ROOT, env: withPath(), detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch (_) {}
}

/** Open EngOrg on Clip Finder (a running EngOrg gets it through its second-instance handler). */
function openEngOrg(step) {
  const args = ['--open-clip-finder', ...(step ? [`--clip-step=${step}`] : [])];
  try { spawn(process.execPath, launchArgs(args), { cwd: ROOT, env: withPath(), detached: true, stdio: 'ignore' }).unref(); } catch (_) {}
}

// ---- the clipper process itself ----------------------------------------------------------
function run() {
  app.setName(NAME);
  app.setPath('userData', path.join(app.getPath('appData'), NAME));
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  process.env.PATH = withPath().PATH;
  app.on('window-all-closed', () => {});   // there are none; never quit for that reason

  let tray = null, clipFinder = null, clipUpload = null, menuT = 0, menuTimer = null;
  const started = Date.now();
  const quit = () => { owner.releaseClipper(); app.quit(); };

  function statusLine(s) {
    if (!s.on) return 'Autopilot is paused';
    if (s.problem) return '⚠ ' + s.problem;
    if (s.label) return s.label;
    return s.openSlots === 0 ? 'Schedule is full' : 'Watching your posting schedule';
  }
  function buildMenu() {
    if (!tray) return;
    // throttled: the status changes every few percent while a clip downloads
    const wait = 2000 - (Date.now() - menuT);
    if (wait > 0) { if (!menuTimer) menuTimer = setTimeout(() => { menuTimer = null; buildMenu(); }, wait); return; }
    menuT = Date.now();
    const s = clipFinder.autopilotStatus();
    const line = statusLine(s);
    const up = (() => { try { return clipUpload.status(); } catch (_) { return null; } })();
    const queued = up ? up.queue.filter(x => x.state === 'queued' || x.state === 'uploading').length : 0;
    tray.setToolTip(`${NAME}\n${line}`.slice(0, 127));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: NAME, enabled: false },
      { label: line.length > 70 ? line.slice(0, 69) + '…' : line, enabled: false },
      ...(queued ? [{ label: `${queued} clip${queued === 1 ? '' : 's'} waiting to upload${up && up.paused ? ' (daily limit, resuming later)' : ''}`, enabled: false }] : []),
      { type: 'separator' },
      { label: s.on ? 'Pause autopilot' : 'Resume autopilot', click: () => { clipFinder.setAutopilotOn(!s.on); setTimeout(buildMenu, 300); } },
      { label: 'Check now', click: () => { clipFinder.autopilotTick(); clipUpload.kick(); } },
      { label: 'Open Clip Finder', click: () => openEngOrg() },
      { type: 'separator' },
      { label: 'Start with Windows', type: 'checkbox', checked: startupEnabled(), click: (mi) => setStartup(mi.checked) },
      { label: 'Quit clipper', click: quit },
    ]));
  }

  app.whenReady().then(() => {
    owner.becomeClipper();
    clipFinder = require('./clip-finder');
    clipUpload = require('./clip-upload');
    clipFinder(() => null);
    clipUpload(() => null);
    clipFinder.setOpenUi((step) => openEngOrg(step));
    clipFinder.onStatus(() => buildMenu());

    tray = new Tray(path.join(ROOT, 'assets', 'icon.ico'));
    tray.on('click', () => tray.popUpContextMenu());
    tray.on('double-click', () => openEngOrg());
    buildMenu();
    setInterval(buildMenu, 60000);

    // EngOrg turned "run on its own" off → step down cleanly.
    fs.watchFile(owner.CONTROL_FILE, { interval: 2000 }, () => { if (owner.quitRequestedSince(started)) quit(); });
    app.on('before-quit', () => owner.releaseClipper());

    // Don't wait for the modules' own first ticks (30 s / 2 min).
    setTimeout(() => { clipUpload.kick(); clipFinder.autopilotTick(); }, 15000);
  });
}

module.exports = { run, launch, setStartup, startupEnabled, openEngOrg, NAME };
