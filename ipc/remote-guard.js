// Runs by itself (plain Node, started by ipc/remote-desktop.js) after an update that came from another PC: the app restarts, and if it
// isn't listening again within three minutes the old files are put back and the app is started once more. Without it one bad file
// would lock the user out of a PC they can't walk up to. How it went stays in last.json: the PC that sent the update asks for it.
//   args: program folder, work folder, pid of the app that's quitting
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const files = require('../core/program-files');
const [root, work, pid] = process.argv.slice(2), WAIT = +process.env.ENGORG_GUARD_WAIT || 180000;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const alive = (p) => { try { process.kill(+p, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function start(arg = '--relaunched') {
  if (process.env.ENGORG_GUARD_TEST) return;
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  spawn(process.execPath, [root, arg], { cwd: root, env, detached: true, stdio: 'ignore' }).unref();
}
const write = (n, o) => fs.writeFileSync(path.join(work, n), JSON.stringify(o));
(async () => {
  const pending = path.join(work, 'pending.json'), note = files.read(pending);
  if (!note) return;
  const id = path.basename(note.backup), began = Date.now(); let up = false, why = '';
  const done = (ok, text) => { fs.unlinkSync(pending); write('last.json', { id, ok, text }); write('note.json', { text }); };
  while (Date.now() - began < WAIT) {
    const ok = files.read(path.join(work, 'ok.json')); up = !!ok && ok.at > note.at;
    let rest = 'ok';
    if (rest.startsWith('bad ')) { why = rest.slice(4); break; }
    if (up && rest === 'ok') return done(true, `Updated: ${note.had.length + note.fresh.length} files.`);
    await wait(Math.min(1000, WAIT / 10));
  }
  if (!up) for (let i = 0; i < 20 && alive(pid); i++) await wait(500);
  files.restore(root, note);
  done(false, up ? `Something didn’t start with the update, so the version from before it was put back.${why ? ' ' + why : ''}` : 'The last update didn’t start, so the version from before it was put back.');
  if (up) return write('restart.json', { at: Date.now(), also: !!note.also });      // the app itself runs: it restarts both
  start();
})();
