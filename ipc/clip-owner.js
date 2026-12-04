// Which process runs Clip Finder's background work: the Autopilot, the daily find and the
// YouTube upload worker. Exactly one may, or the same clip could be made or uploaded twice.
//
//  - The standalone EngOrg Clipper (ipc/clipper-app.js, role 'clipper') always owns it while
//    it runs, and says so with a heartbeat in appdata/clip_finder/worker.json every 20 s.
//  - EngOrg (role 'app') runs it only when no clipper heartbeat is fresh, so with the clipper
//    turned off everything still works from EngOrg like before.
// The two processes share the clip_finder/ files; the owner also writes autopilot_status.json so
// EngOrg's Clip Finder screen can show what the clipper is doing.
const fs = require('fs');
const path = require('path');
const { CLIP_FINDER_DIR } = require('../config');

const WORKER_FILE = path.join(CLIP_FINDER_DIR, 'worker.json');      // { pid, role, at }
const CONTROL_FILE = path.join(CLIP_FINDER_DIR, 'clipper_ctl.json'); // { quitAt } → the clipper quits
const STATUS_FILE = path.join(CLIP_FINDER_DIR, 'autopilot_status.json');
const STALE_MS = 70000;
let role = 'app';
let beat = null;

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } }
function writeJson(f, o) {
  try { fs.mkdirSync(CLIP_FINDER_DIR, { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o)); fs.renameSync(f + '.tmp', f); } catch (_) {}
}
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

/** The running clipper's { pid, at }, or null. */
function clipperInfo() {
  const w = readJson(WORKER_FILE);
  if (!w || w.role !== 'clipper' || Date.now() - (w.at || 0) > STALE_MS || !pidAlive(w.pid)) return null;
  return w;
}
const clipperAlive = () => !!clipperInfo();

/** Should THIS process run the background work? */
function isOwner() { return role === 'clipper' || !clipperAlive(); }

/** Called once by the clipper at startup: claim the work and keep the heartbeat going. */
function becomeClipper() {
  role = 'clipper';
  const tick = () => writeJson(WORKER_FILE, { pid: process.pid, role: 'clipper', at: Date.now() });
  tick();
  beat = setInterval(tick, 20000);
}
/** The clipper is quitting: hand the work back to EngOrg right away. */
function releaseClipper() {
  if (beat) clearInterval(beat);
  const w = readJson(WORKER_FILE);
  if (w && w.pid === process.pid) { try { fs.unlinkSync(WORKER_FILE); } catch (_) {} }
}

function askClipperToQuit() { writeJson(CONTROL_FILE, { quitAt: Date.now() }); }
function quitRequestedSince(t) { const c = readJson(CONTROL_FILE); return !!(c && c.quitAt > t); }

function writeStatus(s) { if (isOwner()) writeJson(STATUS_FILE, { ...s, by: role, at: Date.now() }); }
function readStatus() { return readJson(STATUS_FILE); }

module.exports = {
  isOwner, clipperAlive, clipperInfo, becomeClipper, releaseClipper,
  askClipperToQuit, quitRequestedSince, writeStatus, readStatus,
  get role() { return role; },
  WORKER_FILE, CONTROL_FILE, STATUS_FILE,
};
