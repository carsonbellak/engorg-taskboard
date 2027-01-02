// Removes files of features that are no longer part of EngOrg. Updates add and change files but never delete any, so
// each start checks for leftovers. Only names on this list, only inside the app folder; the user's data is never touched.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const KEEP = path.join(ROOT, 'appdata', 'keep-retired-files.flag');     // a development install that still works on them
const GONE = /^(clip[-_].+|clipper-app|story[-_].+|shorts-.+|verse-.+|made-shows|race-(data|shows)|how-scripts|space-scripts|cash-scripts|trend-scout|voice_act)\.(js|py|json)$/;

function clean(root = ROOT, keep = KEEP) {
  if (fs.existsSync(keep)) return 0;
  let n = 0;
  const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); n++; } catch (_) { /* in use: next start */ } };
  for (const f of list(path.join(root, 'ipc'))) if (GONE.test(f)) rm(path.join(root, 'ipc', f));
  for (const f of list(path.join(root, 'renderer'))) if (/^clip-(finder|charts)\.js$/.test(f) || f === 'shorts-engine') rm(path.join(root, 'renderer', f));
  // Old developer notes about those features (only ours: they mention them).
  for (const d of ['', 'ipc', 'renderer', 'pwa', 'pi']) { const p = path.join(root, d, 'CLAUDE.md'); try { if (/clip[- ]?finder/i.test(fs.readFileSync(p, 'utf8'))) rm(p); } catch (_) { /* not there */ } }
  return n;
}
function list(d) { try { return fs.readdirSync(d); } catch (_) { return []; } }
module.exports = { clean };
