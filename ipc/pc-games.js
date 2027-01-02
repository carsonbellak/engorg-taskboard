// PC Optimizer: installed games with their real size and when they were last played.
//
// Electron-free; runs in the storage process (ipc/disk-scan.js), which passes in `measure`.
// Games are never deleted from here. Steam gets asked to uninstall (steam://uninstall/<id> opens
// Steam's own confirmation); everything else goes through Windows' Installed apps page.
'use strict';
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (_) { return ''; } };
const ls = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch (_) { return []; } };
const vdf = (text, key) => { const m = new RegExp(`"${key}"\\s+"((?:[^"\\\\]|\\\\.)*)"`, 'i').exec(text); return m ? m[1].replace(/\\\\/g, '\\') : ''; };
const SKIP = new Set(['228980']); // Steamworks Common Redistributables: shared by the other games

let steamBase = '';
function steamLibraries() {
  let base = steamBase;
  if (!base) try {
    const out = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    base = (/SteamPath\s+REG_SZ\s+(.+)/.exec(out) || [])[1] || '';
  } catch (_) {}
  base = path.resolve((base || path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam')).trim());
  steamBase = base;
  const text = read(path.join(base, 'steamapps', 'libraryfolders.vdf'));
  const libs = [...text.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/gi)].map(m => path.resolve(m[1].replace(/\\\\/g, '\\')));
  return [...new Map([base, ...libs].map(p => [p.toLowerCase(), p])).values()];
}

const epicItems = () => path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
// These launchers keep one folder per game.
function folderStores() {
  const drive = (process.env.SystemDrive || 'C:') + '\\';
  const pf = process.env.ProgramFiles || path.join(drive, 'Program Files'), pf86 = process.env['ProgramFiles(x86)'] || path.join(drive, 'Program Files (x86)');
  return [
    [path.join(drive, 'Riot Games'), 'Riot', /^riot client$/i],
    [path.join(drive, 'XboxGames'), 'Xbox', /^gamesave$/i],
    [path.join(pf86, 'Ubisoft', 'Ubisoft Game Launcher', 'games'), 'Ubisoft'],
    [path.join(pf, 'EA Games'), 'EA'],
    [path.join(pf86, 'GOG Galaxy', 'Games'), 'GOG'],
  ];
}
// Changes whenever a game is installed, removed or updated. Costs a few milliseconds, so the screen
// can ask often and only measure the games again when it has to.
function key() {
  const h = crypto.createHash('sha1');
  const add = (dir, want) => { for (const e of ls(dir)) if (want(e)) { let t = 0; try { t = fs.statSync(path.join(dir, e.name)).mtimeMs; } catch (_) {} h.update(`${dir}|${e.name}|${t}\n`); } };
  for (const lib of steamLibraries()) add(path.join(lib, 'steamapps'), e => /^appmanifest_\d+\.acf$/i.test(e.name));
  add(epicItems(), e => e.name.endsWith('.item'));
  for (const [root] of folderStores()) add(root, e => e.isDirectory());
  return h.digest('hex');
}

async function games(measure, ctl) {
  const out = [];
  const size = async (p) => (fs.existsSync(p) ? (await measure(p, ctl)).bytes : 0);
  for (const lib of steamLibraries()) {
    const apps = path.join(lib, 'steamapps');
    for (const f of ls(apps)) {
      if (!/^appmanifest_\d+\.acf$/i.test(f.name)) continue;
      const t = read(path.join(apps, f.name));
      const appid = vdf(t, 'appid');
      if (!/^\d+$/.test(appid) || SKIP.has(appid)) continue;
      const dir = path.join(apps, 'common', path.basename(vdf(t, 'installdir')));
      const game = await size(dir), extra = await size(path.join(apps, 'workshop', 'content', appid));
      const played = Number(vdf(t, 'LastPlayed')) || 0;
      if (game + extra > 0) out.push({ id: 'steam:' + appid, store: 'Steam', appid, name: vdf(t, 'name') || path.basename(dir), path: dir, bytes: game + extra, extra, played: played * 1000 });
    }
  }
  const items = epicItems();
  for (const f of ls(items)) {
    if (!f.name.endsWith('.item')) continue;
    let j; try { j = JSON.parse(read(path.join(items, f.name))); } catch (_) { continue; }
    if (!j.InstallLocation) continue;
    const bytes = await size(j.InstallLocation);
    if (bytes) out.push({ id: 'epic:' + (j.AppName || f.name), store: 'Epic', name: j.DisplayName || path.basename(j.InstallLocation), path: path.resolve(j.InstallLocation), bytes, extra: 0, played: null });
  }
  for (const [root, store, skip] of folderStores()) {
    for (const d of ls(root)) {
      if (!d.isDirectory() || (skip && skip.test(d.name))) continue;
      const p = path.join(root, d.name), bytes = await size(p);
      if (bytes > 100 * 1048576) out.push({ id: `${store.toLowerCase()}:${d.name}`, store, name: d.name, path: p, bytes, extra: 0, played: null });
    }
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}

module.exports = { games, key, steamLibraries };
