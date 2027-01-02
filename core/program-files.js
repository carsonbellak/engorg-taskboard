// Which files are "the program" (not data, not sign-ins, not downloaded tools), and putting a newer set of them in place with a
// backup. Electron-free: used by ipc/remote-desktop.js and by ipc/remote-guard.js, which runs outside the app.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const { spawnSync } = require('child_process');

const DIRS = ['ipc', 'renderer', 'core', 'pi', 'pwa', 'assets', 'tests'];
const ROOT_FILE = /^[\w.-]+\.(js|json|md|vbs|bat|iss)$/i;
const MAX = 60 * 1024 * 1024;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Is [rel] ("ipc/share.js") a program file that may be replaced from another PC? */
function allowed(rel) {
  const r = String(rel || '');
  if (!r || r.length > 240 || /[\\:*?"<>|\x00-\x1f]/.test(r)) return false;
  const p = r.split('/');
  if (p.some(x => !x || x === '.' || x === '..' || /[. ]$/.test(x) || x === '__pycache__' || x === 'node_modules')) return false;
  return p.length === 1 ? ROOT_FILE.test(r) : DIRS.includes(p[0]);
}
const cache = new Map();      // full path → { m, n, sha }: hashing 30 MB again for every look is slow
/** { rel: { n: size, m: changed at, sha } } of every program file under [root]. */
async function manifest(root) {
  const out = {}, todo = [];
  const walk = async (rel) => {
    for (const d of await fs.promises.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => [])) {
      const r = rel ? rel + '/' + d.name : d.name;
      if (d.isDirectory()) { if (rel ? allowed(r + '/x') : DIRS.includes(d.name)) await walk(r); }
      else if (d.isFile() && allowed(r)) todo.push(r);
    }
  };
  await walk('');
  for (const r of todo) {
    const f = path.join(root, r), s = await fs.promises.stat(f).catch(() => null);
    if (!s || s.size > MAX) continue;
    let c = cache.get(f);
    if (!c || c.m !== s.mtimeMs || c.n !== s.size) { c = { m: s.mtimeMs, n: s.size, sha: sha(await fs.promises.readFile(f)) }; cache.set(f, c); }
    out[r] = { n: c.n, m: Math.round(c.m), sha: c.sha };
  }
  return out;
}
/** What [mine] would change over there: { send: [rel], newer: [rel] = changed later on the other PC, extra: count only it has }. */
function diff(mine, theirs) {
  const send = [], newer = [];
  for (const [r, a] of Object.entries(mine)) { const b = theirs[r]; if (b && b.sha === a.sha) continue; (b && b.m > a.m + 2000 ? newer : send).push(r); }
  return { send, newer, extra: Object.keys(theirs).filter(r => !mine[r]).length };
}
/** A file of the main process that doesn't even parse would keep the other PC's app from starting. → what's wrong, or ''. */
function syntax(rel, buf) {
  if (/\.json$/i.test(rel) && !rel.includes('/')) { try { JSON.parse(buf.toString('utf8')); return ''; } catch (e) { return e.message; } }
  if (!/^(?:(?:ipc|core)\/[^/]+|[^/]+)\.js$/i.test(rel)) return '';
  try { new vm.Script(Module.wrap(buf.toString('utf8').replace(/^\uFEFF/, '').replace(/^#!.*/, '')), { filename: rel }); return ''; } catch (e) { return e.message; }
}
/** Looks for mistakes in what's about to be sent. → ['ipc/x.js: what is wrong'] */
async function precheck(root, list) {
  const bad = [];
  for (const r of list) { if (!/\.js(on)?$/i.test(r) || !allowed(r)) continue; const w = syntax(r, await fs.promises.readFile(path.join(root, r))); if (w) bad.push(`${r}: ${w}`); }
  const py = list.filter(r => /\.py$/i.test(r) && allowed(r));
  if (py.length) {
    const code = 'import ast,sys\nfor f in sys.argv[1:]:\n  try: ast.parse(open(f,encoding="utf-8-sig").read())\n  except SyntaxError as e: print("BAD "+f+": "+str(e))';
    const o = spawnSync('py', ['-3', '-c', code, ...py.map(r => path.join(root, r))], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    for (const l of (o.stdout || '').split(/\r?\n/)) if (l.startsWith('BAD ')) bad.push(l.slice(4));
  }
  return bad;
}
/** What to send: { send, conflict }. [sent] = { rel: sha } the other PC had after the last time. conflict = changed over there since. */
function plan(mine, theirs, sent) {
  const send = [], conflict = [];
  for (const [r, a] of Object.entries(mine)) { const b = theirs[r]; if (b && b.sha === a.sha) continue; (b && (sent && sent[r] ? sent[r] !== b.sha : b.m > a.m + 2000) ? conflict : send).push(r); }
  return { send, conflict };
}
/** Backs up what [list] replaces, then puts the files from [from] in place. All or nothing. Leaves pending.json for the guard. */
async function put(root, work, from, list) {
  const backup = path.join(work, 'backup-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')), had = [], fresh = [];
  for (const r of list) {
    const to = path.join(root, r);
    if (fs.existsSync(to)) { const b = path.join(backup, r); await fs.promises.mkdir(path.dirname(b), { recursive: true }); await fs.promises.copyFile(to, b); had.push(r); } else fresh.push(r);
  }
  await fs.promises.mkdir(backup, { recursive: true });
  const note = { at: Date.now(), backup, had, fresh };
  await fs.promises.writeFile(path.join(backup, 'update.json'), JSON.stringify(note, null, 2));
  try {
    for (const r of list) { const to = path.join(root, r); await fs.promises.mkdir(path.dirname(to), { recursive: true }); await fs.promises.copyFile(path.join(from, r), to + '.new'); await fs.promises.rename(to + '.new', to); }
  } catch (e) { restore(root, note); throw new Error(`Couldn’t replace the files (${e.message}), so the old ones were put back.`); }
  try { fs.unlinkSync(path.join(work, 'ok.json')); } catch (_) {}
  await fs.promises.writeFile(path.join(work, 'pending.json'), JSON.stringify(note));
  await fs.promises.rm(from, { recursive: true, force: true });
  // Keep the last five backups.
  const old = (await fs.promises.readdir(work)).filter(n => /^backup-/.test(n)).sort().slice(0, -5);
  for (const n of old) await fs.promises.rm(path.join(work, n), { recursive: true, force: true });
  return { files: list, backup };
}
/** Puts a backup back: replaced files return, files that were new go away. */
function restore(root, note) {
  for (const r of note.had) if (allowed(r)) fs.copyFileSync(path.join(note.backup, r), path.join(root, r));
  for (const r of note.fresh) if (allowed(r)) { try { fs.unlinkSync(path.join(root, r)); } catch (_) {} }
}
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
/** The app is up and listening: whatever update was pending works. */
function markOk(work) {
  if (!fs.existsSync(path.join(work, 'pending.json'))) return;
  fs.writeFileSync(path.join(work, 'ok.json'), JSON.stringify({ at: Date.now() }));
}
/** What the guard wants to say ("the update was taken back"), once. */
function takeNote(work) { const f = path.join(work, 'note.json'), n = read(f); if (n) { try { fs.unlinkSync(f); } catch (_) {} } return n ? n.text : ''; }

module.exports = { DIRS, allowed, manifest, diff, plan, precheck, syntax, put, restore, markOk, takeNote, read, sha };
