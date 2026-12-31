// PC Optimizer: what may be cleaned, what must be left alone, and the deleting itself.
//
// Electron-free. Used by ipc/disk-scan.js (the child process) and ipc/pc-optimizer.js (main).
//
// Rules this file exists to keep:
//   - The renderer never names a path to delete for good. It sends a target id from TARGETS;
//     the paths are worked out here.
//   - A folder is renamed before it is deleted. Windows refuses to rename a folder while any
//     program has a file open inside it, so "in use" is found out before anything is lost.
//   - Links and junctions are never followed, so a link inside Temp can't lead to real files.
//   - guard() decides what the storage map may send to the Recycle Bin.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const DAY = 86400000;
const TEMP_DAYS = 3;            // a Temp entry is left alone until nothing in it changed for this long
const DOOMED = '.engorg-old';   // suffix a folder gets between the rename and the delete

const env = process.env;
const HOME = os.homedir();
const LOCAL = env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const ROAMING = env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const LOCALLOW = path.join(HOME, 'AppData', 'LocalLow');
const WIN = env.SystemRoot || 'C:\\Windows';
const SYS = (env.SystemDrive || 'C:') + '\\';
const PROGRAMDATA = env.ProgramData || path.join(SYS, 'ProgramData');
const PF = env.ProgramFiles || path.join(SYS, 'Program Files');
const PF86 = env['ProgramFiles(x86)'] || path.join(SYS, 'Program Files (x86)');
const INSTALL = path.resolve(__dirname, '..');

const low = (p) => path.resolve(p).toLowerCase().replace(/\\+$/, '');
const under = (p, root) => p === root || p.startsWith(root + '\\');
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } };
const ls = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch (_) { return []; } };
const subdirs = (p) => ls(p).filter(e => e.isDirectory()).map(e => e.name);

// ---- clean-up targets --------------------------------------------------------
// how: 'folder' = the whole folder goes (the app makes a new one)
//      'files'  = the files inside go one by one, busy ones are skipped
//      'old'    = each entry goes only when nothing in it changed for TEMP_DAYS
const CHROMIUM_CACHES = ['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'GraphiteDawnCache'];

function chromiumPaths(userData) {
  const out = [];
  if (!isDir(userData)) return out;
  const roots = [userData, ...subdirs(userData).filter(n => /^(Default|Profile \d+|Guest Profile)$/.test(n)).map(n => path.join(userData, n))];
  for (const r of roots) for (const c of CHROMIUM_CACHES) { const p = path.join(r, c); if (isDir(p)) out.push({ how: 'folder', path: p }); }
  return out;
}
const browser = (id, name, userData, exe) => ({
  id, name: `${name} cache`, group: 'safe', on: true, app: name, exe,
  why: 'Saved copies of web pages and images. Sign-ins, history and bookmarks stay.',
  paths: () => chromiumPaths(userData),
});

// Any Electron app keeps its cache next to its settings, in the same three folders.
const ELECTRON_SKIP = /^(engineering[- ]task[- ]?board|engorg)/i; // our own profile, always in use
function electronApps() {
  return subdirs(ROAMING).filter(n => !ELECTRON_SKIP.test(n) && isDir(path.join(ROAMING, n, 'Code Cache')));
}

const TARGETS = [
  {
    id: 'temp', name: 'Temporary files', group: 'safe', on: true,
    why: `Leftovers from installers and apps, untouched for at least ${TEMP_DAYS} days.`,
    paths: () => [{ how: 'old', path: env.TEMP || path.join(LOCAL, 'Temp') }],
  },
  browser('chrome', 'Chrome', path.join(LOCAL, 'Google', 'Chrome', 'User Data'), 'chrome.exe'),
  browser('edge', 'Edge', path.join(LOCAL, 'Microsoft', 'Edge', 'User Data'), 'msedge.exe'),
  browser('brave', 'Brave', path.join(LOCAL, 'BraveSoftware', 'Brave-Browser', 'User Data'), 'brave.exe'),
  browser('vivaldi', 'Vivaldi', path.join(LOCAL, 'Vivaldi', 'User Data'), 'vivaldi.exe'),
  {
    id: 'firefox', name: 'Firefox cache', group: 'safe', on: true, app: 'Firefox', exe: 'firefox.exe',
    why: 'Saved copies of web pages and images. Sign-ins, history and bookmarks stay.',
    paths: () => { const r = path.join(LOCAL, 'Mozilla', 'Firefox', 'Profiles'); return subdirs(r).map(n => ({ how: 'folder', path: path.join(r, n, 'cache2') })); },
  },
  {
    id: 'appcache', name: 'App caches', group: 'safe', on: true,
    why: 'Web caches that desktop apps such as Discord, Slack and VS Code keep. They rebuild on their own.',
    detail: () => electronApps().join(', '),
    paths: () => {
      const out = [];
      for (const n of electronApps()) {
        const r = path.join(ROAMING, n);
        for (const c of [...CHROMIUM_CACHES, 'CachedData', 'CachedExtensionVSIXs']) { const p = path.join(r, c); if (isDir(p)) out.push({ how: 'folder', path: p }); }
      }
      return out;
    },
  },
  {
    id: 'crash', name: 'Crash reports', group: 'safe', on: true,
    why: 'Memory dumps that apps saved when they crashed.',
    paths: () => [
      { how: 'files', path: path.join(LOCAL, 'CrashDumps') },
      { how: 'files', path: path.join(LOCAL, 'Microsoft', 'Windows', 'WER', 'ReportArchive') },
      { how: 'files', path: path.join(LOCAL, 'Microsoft', 'Windows', 'WER', 'ReportQueue') },
    ],
  },
  {
    id: 'shader', name: 'Graphics shader caches', group: 'redo', on: false,
    why: 'Games and 3D apps rebuild these, so the first launch after can stutter.',
    paths: () => [
      { how: 'files', path: path.join(LOCAL, 'D3DSCache') },
      { how: 'files', path: path.join(LOCAL, 'NVIDIA', 'DXCache') },
      { how: 'files', path: path.join(LOCAL, 'NVIDIA', 'GLCache') },
      { how: 'files', path: path.join(LOCALLOW, 'NVIDIA', 'PerDriverVersion', 'DXCache') },
      { how: 'files', path: path.join(LOCAL, 'AMD', 'DxCache') },
      { how: 'files', path: path.join(LOCAL, 'AMD', 'DxcCache') },
      { how: 'files', path: path.join(LOCAL, 'AMD', 'VkCache') },
    ],
  },
  { id: 'npm', name: 'npm download cache', group: 'redo', on: false, why: 'npm downloads packages again the next time you install.', paths: () => [{ how: 'folder', path: path.join(LOCAL, 'npm-cache', '_cacache') }, { how: 'folder', path: path.join(LOCAL, 'npm-cache', '_npx') }] },
  { id: 'pip', name: 'Python download caches', group: 'redo', on: false, why: 'pip and uv download packages again the next time you install.', paths: () => [{ how: 'folder', path: path.join(LOCAL, 'pip', 'Cache') }, { how: 'folder', path: path.join(LOCAL, 'uv', 'cache') }] },
  { id: 'yarn', name: 'Yarn cache', group: 'redo', on: false, why: 'Yarn downloads packages again the next time you install.', paths: () => [{ how: 'folder', path: path.join(LOCAL, 'Yarn', 'Cache') }] },
  { id: 'gradle', name: 'Gradle caches', group: 'redo', on: false, why: 'The next Android or Java build downloads its parts again, so it needs internet and takes longer.', paths: () => [{ how: 'folder', path: path.join(HOME, '.gradle', 'caches') }] },
  { id: 'nuget', name: 'NuGet packages', group: 'redo', on: false, why: 'Visual Studio restores these on the next build.', paths: () => [{ how: 'folder', path: path.join(HOME, '.nuget', 'packages') }] },
  { id: 'cargo', name: 'Cargo download cache', group: 'redo', on: false, why: 'Rust downloads crates again on the next build.', paths: () => [{ how: 'folder', path: path.join(HOME, '.cargo', 'registry', 'cache') }] },
  { id: 'electron', name: 'Electron build caches', group: 'redo', on: false, why: 'Downloaded again the next time you install or package an Electron app.', paths: () => [{ how: 'folder', path: path.join(LOCAL, 'electron', 'Cache') }, { how: 'folder', path: path.join(LOCAL, 'electron-builder', 'Cache') }] },
  { id: 'cpptools', name: 'VS Code C++ index', group: 'redo', on: false, why: 'IntelliSense indexes your C and C++ projects again when you open them.', paths: () => [{ how: 'folder', path: path.join(LOCAL, 'Microsoft', 'vscode-cpptools', 'ipch') }] },
  { id: 'playwright', name: 'Playwright browsers', group: 'redo', on: false, why: 'Browser copies used for automated tests. Reinstall with “npx playwright install”.', paths: () => [{ how: 'folder', path: path.join(LOCAL, 'ms-playwright') }] },
];

// Big things worth a decision. Never deleted from here, only shown with where to deal with them.
const SPOTS = [
  { id: 'downloads', name: 'Downloads', path: path.join(HOME, 'Downloads'), tip: 'Old installers and ZIPs pile up here.' },
  { id: 'ollama', name: 'Ollama models', path: path.join(HOME, '.ollama', 'models'), tip: 'Local AI models. “ollama list” shows them, “ollama rm <name>” removes one.' },
  { id: 'hf', name: 'Hugging Face models', path: path.join(HOME, '.cache', 'huggingface'), tip: 'AI models downloaded by Python tools. They download again when needed.' },
  { id: 'lmstudio', name: 'LM Studio models', path: path.join(HOME, '.lmstudio', 'models'), tip: 'Remove models inside LM Studio.' },
  { id: 'androidsdk', name: 'Android SDK', path: path.join(LOCAL, 'Android', 'Sdk'), tip: 'Old platforms and system images can go in Android Studio → SDK Manager.' },
  { id: 'avd', name: 'Android emulators', path: path.join(HOME, '.android', 'avd'), tip: 'Delete virtual phones you no longer use in Android Studio → Device Manager.' },
  { id: 'docker', name: 'Docker disk', path: path.join(LOCAL, 'Docker', 'wsl'), tip: 'Run “docker system prune”, then compact the disk in Docker Desktop.' },
  { id: 'iphone', name: 'iPhone backups', path: path.join(HOME, 'Apple', 'MobileSync', 'Backup'), tip: 'Delete old backups in the Apple Devices app or iTunes.' },
  { id: 'iphone2', name: 'iPhone backups', path: path.join(ROAMING, 'Apple Computer', 'MobileSync', 'Backup'), tip: 'Delete old backups in the Apple Devices app or iTunes.' },
  { id: 'winold', name: 'Previous Windows version', path: path.join(SYS, 'Windows.old'), tip: 'Only needed to go back to the old version. Remove it in Windows’ Disk Cleanup.', open: 'cleanmgr' },
  { id: 'hiber', name: 'Hibernation file', path: path.join(SYS, 'hiberfil.sys'), file: true, tip: 'Holds memory while the PC hibernates. Keep it on a laptop.' },
  { id: 'page', name: 'Page file', path: path.join(SYS, 'pagefile.sys'), file: true, tip: 'Extra memory that Windows sizes itself. Leave it.' },
];

// ---- what each part of the disk is (map colours + one-line explanations) -------
// 1 = yours, 2 = apps, 3 = can be cleared, 0 = Windows
const CLS = { system: 0, yours: 1, apps: 2, clear: 3 };

function placeRules() {
  const r = [];
  const add = (p, cls, note) => r.push({ path: low(p), cls, note });
  add(WIN, 0, 'Windows itself.');
  add(path.join(WIN, 'WinSxS'), 0, 'Windows’ own parts store. Only “Windows clean-up” can shrink it safely.');
  add(path.join(WIN, 'Installer'), 0, 'Needed to update or uninstall programs. Leave it.');
  add(path.join(WIN, 'System32', 'DriverStore'), 0, 'Drivers for your hardware.');
  add(path.join(WIN, 'Temp'), 3, 'Windows’ temporary files. “Windows clean-up” clears them.');
  add(path.join(WIN, 'SoftwareDistribution', 'Download'), 3, 'Updates that were already installed. “Windows clean-up” clears them.');
  add(path.join(SYS, 'Windows.old'), 3, 'Your previous Windows version. Remove it with Disk Cleanup.');
  add(path.join(SYS, '$Windows.~BT'), 3, 'Leftover Windows upgrade files. Remove them with Disk Cleanup.');
  add(path.join(SYS, '$WinREAgent'), 0);
  add(path.join(SYS, 'Recovery'), 0, 'Used to repair Windows.');
  add(path.join(SYS, 'System Volume Information'), 0, 'Restore points.');
  add(path.join(SYS, '$Recycle.Bin'), 3, 'Things you deleted. Empty the Recycle Bin to get the space back.');
  add(PF, 2, 'Installed programs. Uninstall them in Windows Settings.');
  add(PF86, 2, 'Installed programs. Uninstall them in Windows Settings.');
  add(PROGRAMDATA, 2, 'Data shared by installed programs.');
  add(path.join(PROGRAMDATA, 'Microsoft', 'Windows'), 0);
  add(path.join(PROGRAMDATA, 'Package Cache'), 2, 'Installers kept for repairing programs.');
  add(path.join(HOME, 'AppData'), 2, 'Settings and data that your apps keep.');
  for (const n of ['Riot Games', 'XboxGames', 'Games', 'SteamLibrary', 'Epic Games', 'GOG Games', 'AMD', 'NVIDIA', 'Intel', 'DRIVERS', 'PerfLogs', 'MSOCache']) add(path.join(SYS, n), 2);
  for (const s of SPOTS) if (!s.file) add(s.path, under(low(s.path), low(path.join(HOME, 'Downloads'))) ? 1 : 2, s.tip);
  for (const n of subdirs(HOME)) if (n.startsWith('.')) add(path.join(HOME, n), 2);
  for (const t of TARGETS) for (const p of t.paths()) add(p.path, 3, t.why);
  return r;
}
const FILE_NOTES = {
  'pagefile.sys': 'Extra memory that Windows sizes itself. Leave it.',
  'swapfile.sys': 'Extra memory for Store apps. Leave it.',
  'hiberfil.sys': 'Holds memory while the PC hibernates.',
  'ext4.vhdx': 'A Linux (WSL) disk. Everything inside that Linux lives here.',
  'docker_data.vhdx': 'Docker’s images and containers.',
};
const DIR_NOTES = {
  node_modules: 'Packages for a code project. “npm install” brings them back.',
  '.git': 'The project’s version history.',
};

// ---- what the map may send to the Recycle Bin --------------------------------
// null = fine, { block: why, go } = never (go = the page that can help), { warn: why } = allowed,
// say this first.
let guardCache = null;
function guardLists() {
  if (guardCache) return guardCache;
  const known = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'OneDrive', 'Favorites', 'Contacts', 'Saved Games', 'Links', 'Searches', '3D Objects']
    .map(n => low(path.join(HOME, n)));
  const drives = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean).map(low);
  const inDrive = drives.flatMap(d => ['desktop', 'documents', 'pictures'].map(n => d + '\\' + n));
  guardCache = {
    home: low(HOME),
    users: low(path.dirname(HOME)),
    oneDrive: drives,
    appdata: low(path.join(HOME, 'AppData')),
    exact: new Set([low(HOME), low(path.dirname(HOME)), low(LOCAL), low(ROAMING), low(LOCALLOW), low(path.join(HOME, 'AppData')), low(path.join(LOCAL, 'Temp')), low(path.join(LOCAL, 'Packages')), low(path.join(LOCAL, 'Programs')), low(path.join(LOCAL, 'Microsoft')), low(path.join(ROAMING, 'Microsoft')), ...known, ...drives, ...inDrive]),
    windows: [WIN, path.join(SYS, 'Recovery'), path.join(SYS, 'Boot'), path.join(SYS, 'EFI'), path.join(SYS, 'System Volume Information'), path.join(SYS, '$WinREAgent'), path.join(SYS, 'Windows.old'), path.join(SYS, '$Windows.~BT'), path.join(PROGRAMDATA, 'Microsoft')].map(low),
    programs: [PF, PF86, PROGRAMDATA].map(low),
    install: low(INSTALL),
  };
  return guardCache;
}
function guard(p, dir) {
  const g = guardLists();
  const q = low(p);
  if (/^[a-z]:$/.test(q)) return { block: 'That is the whole drive.' };
  if (/^[a-z]:\\(\$recycle\.bin|system volume information)(\\|$)/.test(q)) return q.includes('recycle') ? { block: 'Already in the Recycle Bin. Empty it from Clean up.', go: 'clean' } : { block: 'Belongs to Windows.' };
  if (/^[a-z]:\\[^\\]+\.(sys|bin)$/.test(q) || /^[a-z]:\\(bootmgr|bootnxt)/.test(q)) return { block: 'Belongs to Windows.' };
  if (g.windows.some(w => under(q, w))) return { block: 'Belongs to Windows. Use “Windows clean-up” instead.', go: 'clean' };
  if (/\\steamapps(\\|$)/.test(q)) return { block: 'Part of Steam. Uninstall games from the Games list.', go: 'games' };
  if (g.programs.some(w => under(q, w))) return { block: 'Part of an installed program. Uninstall it in Windows Settings instead.', go: 'apps' };
  if (under(q, g.install) || under(g.install, q)) return { block: 'EngOrg runs from here.' };
  if (/\\ntuser\.(dat|ini)/.test(q)) return { block: 'Your Windows account’s settings.' };
  if (g.exact.has(q)) return { block: 'Windows needs this folder. Open it and pick something inside.' };
  if (under(q, g.users) && !under(q, g.home)) return { block: 'Belongs to another user of this PC.' };
  // A folder that holds any of the above can't go either.
  if (dir) for (const list of [g.exact, g.windows, g.programs]) for (const w of list) if (w.startsWith(q + '\\')) return { block: 'Holds folders that Windows needs.' };
  if (g.oneDrive.some(d => under(q, d))) return { warn: 'This is in OneDrive, so it is also removed from your other devices.' };
  if (under(q, g.appdata)) return { warn: 'An app keeps its data here. The app may lose its settings or stop working.' };
  if (/\\(\.git|\.ssh|\.gnupg)(\\|$)/.test(q)) return { warn: 'This holds keys or project history that can’t be downloaded again.' };
  return null;
}

// ---- deleting ----------------------------------------------------------------
const tick = () => new Promise(r => setImmediate(r));

// Deletes a tree without following links. `r` collects { freed, files, busy }.
async function removeTree(p, r, ctl) {
  let st;
  try { st = fs.lstatSync(p); } catch (_) { return; }
  if (ctl && ctl.cancelled) return;
  if (st.isSymbolicLink()) { try { fs.unlinkSync(p); } catch (_) { try { fs.rmdirSync(p); } catch (__) { r.busy++; } } return; }
  if (st.isDirectory()) {
    let names = [];
    try { names = fs.readdirSync(p); } catch (_) { r.busy++; return; }
    for (const n of names) await removeTree(path.join(p, n), r, ctl);
    try { fs.rmdirSync(p); } catch (_) { /* something inside was busy */ }
    return;
  }
  const bytes = st.nlink > 1 ? 0 : (st.blocks != null ? st.blocks * 512 : st.size);
  const gone = () => { fs.unlinkSync(p); r.freed += bytes; r.files++; };
  try { gone(); } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') { try { fs.chmodSync(p, 0o666); gone(); } catch (_) { r.busy++; } } else if (e.code !== 'ENOENT') r.busy++;
  }
  if (r.files % 200 === 0) { if (ctl && ctl.progress) ctl.progress(r); await tick(); }
}

// Rename first: it fails while a program holds anything inside open, and then nothing is touched.
async function removeFolder(p, r, ctl) {
  const doomed = p + DOOMED;
  if (fs.existsSync(doomed)) await removeTree(doomed, r, ctl);
  if (!fs.existsSync(p)) return true;
  // Antivirus and search indexing hold a file for a few milliseconds; a program holds it for good.
  for (let left = 3; ;) {
    try { fs.renameSync(p, doomed); break; } catch (_) {
      if (!--left) { r.busy++; r.locked = true; return false; }
      await new Promise(done => setTimeout(done, 80));
    }
  }
  await removeTree(doomed, r, ctl);
  return true;
}

// Newest time anything in the tree was written, created or changed (a copied file keeps its old
// write time, so that one alone would call fresh files old).
function newestIn(p, limit) {
  let st;
  try { st = fs.lstatSync(p); } catch (_) { return Infinity; }
  let t = Math.max(st.mtimeMs, st.birthtimeMs, st.ctimeMs);
  if (t > limit || !st.isDirectory()) return t;
  let names;
  try { names = fs.readdirSync(p); } catch (_) { return Infinity; } // can't look inside: leave it
  for (const n of names) { t = Math.max(t, newestIn(path.join(p, n), limit)); if (t > limit) return t; }
  return t;
}
function entryIsOld(p, cutoff) {
  let st;
  try { st = fs.lstatSync(p); } catch (_) { return false; }
  if (st.isSymbolicLink()) return false;
  return newestIn(p, cutoff) <= cutoff;
}

async function cleanTarget(id, ctl) {
  const t = TARGETS.find(x => x.id === id);
  if (!t) return { id, error: 'Unknown item' };
  const r = { id, name: t.name, freed: 0, files: 0, busy: 0, locked: false };
  for (const spot of t.paths()) {
    if (ctl && ctl.cancelled) break;
    if (!isDir(spot.path)) continue;
    if (spot.how === 'folder') { await removeFolder(spot.path, r, ctl); continue; }
    if (spot.how === 'files') { for (const e of ls(spot.path)) await removeTree(path.join(spot.path, e.name), r, ctl); continue; }
    const cutoff = Date.now() - TEMP_DAYS * DAY;
    for (const e of ls(spot.path)) {
      if (ctl && ctl.cancelled) break;
      const p = path.join(spot.path, e.name);
      if (e.name.endsWith(DOOMED)) { await removeTree(p, r, ctl); continue; }
      if (!entryIsOld(p, cutoff)) continue;
      if (e.isDirectory()) await removeFolder(p, r, ctl); else await removeTree(p, r, ctl);
      await tick();
    }
  }
  return r;
}

module.exports = {
  TARGETS, SPOTS, CLS, TEMP_DAYS, FILE_NOTES, DIR_NOTES, placeRules, guard, cleanTarget, entryIsOld,
  _test: { removeTree, removeFolder, newestIn, low, under, DAY, DOOMED },
};
