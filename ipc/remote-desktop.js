// IPC handlers: Remote Desktop. See and control another of your own PCs, and send it this PC's version of the program.
//
// The picture, mouse/keyboard events and files travel over WebRTC in the RENDERER (renderer/remote-core.js +
// remote-desktop.js); the two PCs find each other through the user's own Firestore path. This module owns what needs Node:
//  - the pairing code. The offer and the answer (they carry the keys of the encrypted connection) are sealed with it here, so
//    being signed in to the account is not enough to get in, and the code never reaches Firestore.
//  - pressing keys and moving the mouse (a small PowerShell/C# helper around SendInput), the screens, the clipboard.
//  - the program files of an update: checked, backed up, put in place, and taken back when the new version doesn't come up
//    (ipc/remote-guard.js).
//  - staying reachable while the window is closed: tray icon, no sleep, start with Windows.
// Windows that run as administrator, the UAC prompt and the lock screen don't take input from a normal program, and the last two can't
// be seen either. For those there is the EngOrg Helper, a service the user installs once at that PC (remote-helper.js / .cs).
const { ipcMain, app, safeStorage, screen, desktopCapturer, clipboard, powerSaveBlocker, Notification, Tray, Menu } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../config');
const files = require('../core/program-files');
const helperApp = require('./remote-helper');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(config.DATA_DIR, 'remote_desktop.json');
const WORK = path.join(config.DATA_DIR, 'remote_updates');       // staged files, backups, pending.json, ok.json
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';             // no 0/O, 1/I: it gets typed over by hand
const MAX_AGE = 10 * 60000;                                      // an offer older than this is ignored (two PCs' clocks differ a little)

// ---- settings of this PC ----------------------------------------------------------------------
function load() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (_) {}
  return { hosting: false, hostId: '', codeEnc: '', paired: {}, helperPcs: {}, ...s };      // helperPcs: { hostId: { name, pub } } = who the helper here may let in
}
function save(s) { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(s, null, 2)); fs.renameSync(FILE + '.tmp', FILE); }
const lock = (plain) => { if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows can’t store the pairing code safely right now.'); return safeStorage.encryptString(plain).toString('base64'); };
const unlock = (enc) => { try { return enc ? safeStorage.decryptString(Buffer.from(enc, 'base64')) : ''; } catch (_) { return ''; } };
const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const showCode = (c) => (c.match(/.{1,5}/g) || []).join('-');
function newCode() { let c = ''; for (const b of crypto.randomBytes(20)) c += ALPHABET[b & 31]; return c; }      // 100 bits

/** This PC's id and code; made the first time (or when the stored one can't be read: another Windows account). */
function identity() {
  const s = load();
  if (!s.hostId) s.hostId = 'pc_' + crypto.randomBytes(8).toString('hex');
  let code = unlock(s.codeEnc);
  if (!code) { code = newCode(); s.codeEnc = lock(code); save(s); }
  return { hostId: s.hostId, code };
}
/** What this PC proves itself with to the helper on another one. Its private half never leaves this PC. */
function helperKey() {
  const s = load(); let k = unlock(s.helperKeyEnc);
  if (!k) { k = helperApp.newKey(); s.helperKeyEnc = lock(k); save(s); }
  return k;
}
/** The helper on this PC: { on, old, pcs: [names it lets in], more: [names it would let in after installing again] } */
function helperView(s) {
  const h = helperApp.state(), known = Object.values(s.helperPcs);
  return { on: h.on, old: h.old, pcs: known.filter(p => h.allowed.includes(p.pub)).map(p => p.name), more: known.filter(p => !h.allowed.includes(p.pub)).map(p => p.name) };
}
/** What the screen shows. Never the codes of the other PCs. */
function view() {
  const s = load(), me = identity();
  let movedIn = 0; try { movedIn = JSON.parse(fs.readFileSync(path.join(path.dirname(FILE), 'moved_in.json'), 'utf8')).at || 0; } catch (_) {}   // this install was copied here from another PC
  return { movedIn, name: os.hostname(), hostId: me.hostId, code: showCode(me.code), hosting: !!s.hosting, startup: startsWithWindows(), helper: helperView(s),
    paired: Object.entries(s.paired).map(([id, p]) => ({ id, name: p.name })) };
}

// ---- sealing what goes through Firestore --------------------------------------------------------
const keyOf = (code, hostId) => Buffer.from(crypto.hkdfSync('sha256', cleanCode(code), 'engorg-remote:' + hostId, 'signal', 32));
function seal(code, hostId, callId, role, body) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(code, hostId), iv);
  c.setAAD(Buffer.from(`${hostId}|${callId}|${role}`));
  const d = Buffer.concat([c.update(JSON.stringify({ ...body, at: Date.now() }), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64');
}
/** The sealed body, or null when it was made with another code, for another call, or too long ago. */
function unseal(code, hostId, callId, role, sealed) {
  try {
    const b = Buffer.from(String(sealed), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', keyOf(code, hostId), b.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(`${hostId}|${callId}|${role}`)); d.setAuthTag(b.subarray(12, 28));
    const o = JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    return Math.abs(Date.now() - o.at) < MAX_AGE ? o : null;
  } catch (_) { return null; }
}

// ---- mouse and keyboard -------------------------------------------------------------------------
// KeyboardEvent.code → hardware scan code (+0x100 = extended key), so the key pressed there is the same key here on any layout.
const SCAN = (() => {
  const m = { Escape: 1, Minus: 12, Equal: 13, Backspace: 14, Tab: 15, BracketLeft: 26, BracketRight: 27, Enter: 28, ControlLeft: 29, Semicolon: 39, Quote: 40, Backquote: 41,
    ShiftLeft: 42, Backslash: 43, Comma: 51, Period: 52, Slash: 53, ShiftRight: 54, NumpadMultiply: 55, AltLeft: 56, Space: 57, CapsLock: 58, ScrollLock: 70, NumpadSubtract: 74, NumpadAdd: 78,
    NumpadDecimal: 83, IntlBackslash: 86, F11: 87, F12: 88, NumpadEnter: 0x11C, ControlRight: 0x11D, NumpadDivide: 0x135, PrintScreen: 0x137, AltRight: 0x138, NumLock: 0x145, Home: 0x147, ArrowUp: 0x148,
    PageUp: 0x149, ArrowLeft: 0x14B, ArrowRight: 0x14D, End: 0x14F, ArrowDown: 0x150, PageDown: 0x151, Insert: 0x152, Delete: 0x153, MetaLeft: 0x15B, MetaRight: 0x15C, ContextMenu: 0x15D };
  '1234567890'.split('').forEach((c, i) => { m['Digit' + c] = 2 + i; });
  'QWERTYUIOP'.split('').forEach((c, i) => { m['Key' + c] = 16 + i; });
  'ASDFGHJKL'.split('').forEach((c, i) => { m['Key' + c] = 30 + i; });
  'ZXCVBNM'.split('').forEach((c, i) => { m['Key' + c] = 44 + i; });
  for (let i = 1; i <= 10; i++) m['F' + i] = 58 + i;
  [[7, 71], [8, 72], [9, 73], [4, 75], [5, 76], [6, 77], [1, 79], [2, 80], [3, 81], [0, 82]].forEach(([n, s]) => { m['Numpad' + n] = s; });
  return m;
})();
const HELPER = `
$src = @'
using System; using System.Text; using System.Threading; using System.Runtime.InteropServices;
public static class EngIn {
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public U u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] p, int size);
  static bool Mouse(int x, int y, uint data, uint flags) { var i = new INPUT[1]; i[0].type = 0; i[0].u.mi.dx = x; i[0].u.mi.dy = y; i[0].u.mi.data = data; i[0].u.mi.flags = flags; return SendInput(1, i, Marshal.SizeOf(typeof(INPUT))) == 1; }
  static bool Key(ushort scan, uint flags) { var i = new INPUT[1]; i[0].type = 1; i[0].u.ki.scan = scan; i[0].u.ki.flags = flags; return SendInput(1, i, Marshal.SizeOf(typeof(INPUT))) == 1; }
  delegate bool EnumProc(IntPtr w, IntPtr l);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint f, bool i, uint access);
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr OpenDesktop(string n, uint f, bool i, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int l, out int r);
  [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr h, EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);
  // A screen saver and the lock screen run on a desktop of their own: no picture, no input. A screen saver gets closed, like a mouse move would.
  static void Watch() {
    string was = "";
    while (true) {
      string now = "locked"; IntPtr h = OpenInputDesktop(0, false, 1);
      if (h != IntPtr.Zero) { var n = new StringBuilder(200); int r; if (GetUserObjectInformation(h, 2, n, 200, out r)) now = n.ToString(); CloseDesktop(h); }
      if (now == "Screen-saver") { IntPtr d = OpenDesktop("Screen-saver", 0, false, 0x81); if (d != IntPtr.Zero) { EnumDesktopWindows(d, (w, l) => { if (IsWindowVisible(w)) PostMessage(w, 0x10, IntPtr.Zero, IntPtr.Zero); return true; }, IntPtr.Zero); CloseDesktop(d); } }
      if (now != was) { was = now; Console.WriteLine("desk " + now); }
      Thread.Sleep(700);
    }
  }
  public static void Run() {
    var t = new Thread(Watch); t.IsBackground = true; t.Start();
    Console.WriteLine("ready"); string s; bool was = true;
    while ((s = Console.In.ReadLine()) != null) {
      var a = s.Split(' '); bool ok = true;
      try {
        if (a[0] == "m") ok = Mouse(int.Parse(a[1]), int.Parse(a[2]), 0, 0xC001);
        else if (a[0] == "b") ok = Mouse(0, 0, 0, uint.Parse(a[1]));
        else if (a[0] == "w") ok = Mouse(0, 0, unchecked((uint)int.Parse(a[2])), uint.Parse(a[1]));
        else if (a[0] == "k") ok = Key(ushort.Parse(a[1]), uint.Parse(a[2]));
        else if (a[0] == "u") ok = Key(ushort.Parse(a[1]), 4) && Key(ushort.Parse(a[1]), 6);
      } catch (Exception) { }
      if (ok != was) { was = ok; Console.WriteLine(ok ? "ok" : "blocked"); }
    }
  }
}
'@
Add-Type -TypeDefinition $src
[EngIn]::Run()
`;
let helper = null; const downHere = new Set();
let target = null, tellBlocked = () => {}, tellDesk = () => {};
function startHelper() {
  if (helper && helper.exitCode === null && !helper.killed) return helper;
  helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(HELPER, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  helper.stdin.on('error', () => {});
  helper.on('error', () => {});
  helper.stdout.on('data', d => { for (const l of String(d).split(/\r?\n/)) { if (l === 'blocked') tellBlocked(true); else if (l === 'ok') tellBlocked(false); else if (l.startsWith('desk ')) tellDesk(l === 'desk Default' ? 'ok' : l === 'desk Screen-saver' ? 'saver' : 'locked'); } });
  return helper;
}
const put = (line) => { const h = startHelper(); if (h.stdin.writable) h.stdin.write(line + '\n'); };
function releaseAll() { for (const h of downHere) put(h); downHere.clear(); }
function stopHelper() { if (!helper) return; releaseAll(); const h = helper; helper = null; try { h.stdin.end(); } catch (_) {} }

const clamp = (v, a, b) => Math.min(b, Math.max(a, +v || 0));
const physical = (d) => screen.dipToScreenRect(null, d.bounds);
/** 0..1 on the screen [r] → 0..65535 over all of them together. */
function spread(x, y, r, all) {
  const left = Math.min(...all.map(b => b.x)), top = Math.min(...all.map(b => b.y)), w = Math.max(...all.map(b => b.x + b.width)) - left, h = Math.max(...all.map(b => b.y + b.height)) - top;
  return [Math.round((r.x - left + clamp(x, 0, 1) * (r.width - 1)) * 65535 / Math.max(1, w - 1)), Math.round((r.y - top + clamp(y, 0, 1) * (r.height - 1)) * 65535 / Math.max(1, h - 1))];
}
/** 0..1 on the shared screen → 0..65535 over all screens together (what SendInput wants). */
function toDesk(x, y, displays = screen.getAllDisplays(), id = target) {
  const d = displays.find(k => String(k.id) === String(id)) || screen.getPrimaryDisplay();
  return spread(x, y, physical(d), displays.map(physical));
}
const BUTTON = [[2, 4], [0x20, 0x40], [8, 0x10]];      // left, middle, right: down, up
/** One event from the other PC → lines for the helper. Anything unknown is ignored. */
function lines(e, held = downHere) {
  if (!e || typeof e !== 'object') return [];
  if (e.t === 'm') { const [x, y] = toDesk(e.x, e.y); return [`m ${x} ${y}`]; }
  if (e.t === 'b') {
    const b = BUTTON[e.b]; if (!b) return [];
    const up = `b ${b[1]}`; if (e.d) held.add(up); else held.delete(up);
    return [e.d ? `b ${b[0]}` : up];
  }
  if (e.t === 'w') return [[0x800, -e.y], [0x1000, e.x]].map(([f, v]) => [f, Math.round(clamp(v, -2400, 2400))]).filter(([, v]) => v).map(([f, v]) => `w ${f} ${v}`);
  if (e.t === 'k') {
    const s = Object.prototype.hasOwnProperty.call(SCAN, e.c) ? SCAN[e.c] : 0; if (!s) return [];
    const ext = s > 0xFF ? 1 : 0, up = `k ${s & 0xFF} ${8 | ext | 2}`; if (e.d) held.add(up); else held.delete(up);
    return [e.d ? `k ${s & 0xFF} ${8 | ext}` : up];
  }
  if (e.t === 'text') return [...String(e.s || '').slice(0, 5000)].flatMap(ch => ch === '\n' ? [`k 28 8`, `k 28 10`] : ch.split('').map(u => `u ${u.charCodeAt(0)}`));
  return [];
}

/** The same events for the EngOrg Helper on the other PC, made here because nobody in between may see them. secure = the lock screen or
 *  an administrator prompt is in front (always on the main screen); otherwise [screens] = { list: [{ id, x, y, w, h }], now }. */
function viewLines(list, secure, screens) {
  const out = [], all = ((screens && screens.list) || []).filter(s => Number.isFinite(s.x)).map(s => ({ id: s.id, x: s.x, y: s.y, width: s.w, height: s.h })), at = all.find(s => s.id === screens.now) || all[0];
  for (const e of (Array.isArray(list) ? list : []).slice(0, 200)) {
    if (e && e.t === 'release') out.push('r');
    else if (e && e.t === 'm') { if (secure) out.push(`p ${Math.round(clamp(e.x, 0, 1) * 65535)} ${Math.round(clamp(e.y, 0, 1) * 65535)}`); else if (at) out.push('m ' + spread(e.x, e.y, at, all).join(' ')); }
    else out.push(...lines(e, new Set()));                     // what is down is remembered by the helper itself
  }
  return out;
}

// ---- reachable while nobody is looking -----------------------------------------------------------
const STARTUP = () => app.isPackaged ? { path: process.execPath, args: [], name: 'EngOrg' } : { path: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe'), args: [`"${path.join(ROOT, 'launch.vbs')}"`], name: 'EngOrg' };
function startsWithWindows() {
  try { const o = STARTUP(), it = (app.getLoginItemSettings(o).launchItems || []).find(i => i.name === o.name); return !!it && it.enabled !== false; } catch (_) { return false; }
}
function setStartup(on) { app.setLoginItemSettings({ ...STARTUP(), openAtLogin: !!on, enabled: !!on }); }

let getWin = () => null, awake = null, awakeScreen = null, tray = null, live = false;
function applyHosting() {
  const on = !!load().hosting, win = getWin();
  if (on && awake == null) awake = powerSaveBlocker.start('prevent-app-suspension');
  if (!on && awake != null) { powerSaveBlocker.stop(awake); awake = null; }
  if (win && !win.isDestroyed()) win.webContents.setBackgroundThrottling(!on);       // a hidden window has to keep answering
  if (on && !tray) {
    try {
      tray = new Tray(path.join(ROOT, 'assets', 'icon.ico'));
      tray.setToolTip('EngOrg: your other PCs can connect');
      const open = () => { const w = getWin(); if (w && !w.isDestroyed()) { w.show(); w.focus(); } };
      tray.on('click', open);
      tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open EngOrg', click: open }, { label: 'Stop letting my PCs connect', click: () => { setHosting(false); const w = getWin(); if (w) w.webContents.send('remote:changed'); open(); } }, { type: 'separator' }, { label: 'Quit EngOrg', click: () => app.quit() }]));
    } catch (_) { tray = null; }
  }
  if (!on && tray) { tray.destroy(); tray = null; }
}
function setHosting(on) {
  const s = load(), was = !!s.hosting; s.hosting = !!on; save(s); identity();
  if (on && !was) setStartup(true);                       // after a restart it has to be reachable again; its own switch turns this off
  applyHosting();
}
/** Should closing the window only hide it? (main.js) */
const keepsRunning = () => !!load().hosting && !!tray;

// ---- program updates from the other PC -----------------------------------------------------------
let staged = null;      // { dir, files: Map(rel → sha) }
async function takeFile(rel, bytes, sha) {
  if (!live || !staged) throw new Error('No update is running.');
  if (!files.allowed(rel)) throw new Error(`${rel} is not a program file.`);
  const buf = Buffer.from(bytes);
  if (files.sha(buf) !== sha) throw new Error(`${rel} arrived damaged.`);
  const broken = files.syntax(rel, buf);
  if (broken) throw new Error(`${rel} has a mistake in it, so nothing was changed: ${broken}`);
  const to = path.join(staged.dir, rel); await fs.promises.mkdir(path.dirname(to), { recursive: true }); await fs.promises.writeFile(to, buf);
  staged.files.set(rel, sha);
}
async function restartAll(pending, again = false) {
  if (pending) spawn(process.execPath, [path.join(__dirname, 'remote-guard.js'), ROOT, WORK, String(process.pid)], { cwd: ROOT, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  app.relaunch({ args: process.argv.slice(1).filter(a => a !== '--relaunched').concat('--relaunched') });
  app.quit();
}

module.exports = function register(getMainWindow) {
  getWin = getMainWindow;
  const send = (ch, d) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, d); };
  tellBlocked = (on) => send('remote:blocked', on);
  tellDesk = (state) => send('remote:desk', state);
  const safe = (fn) => async (e, ...a) => { try { const r = await fn(e, ...a); return r === undefined ? { ok: true } : r; } catch (err) { return { error: err.message }; } };
  const codeFor = (id) => { const me = identity(); if (id === me.hostId) return me.code; const p = load().paired[id]; return p ? unlock(p.codeEnc) : ''; };

  ipcMain.handle('remote:state', safe(() => view()));
  ipcMain.handle('remote:setHosting', safe((e, on) => { setHosting(on); return view(); }));
  ipcMain.handle('remote:setStartup', safe((e, on) => { setStartup(on); return view(); }));
  ipcMain.handle('remote:newCode', safe(() => { const s = load(); s.codeEnc = lock(newCode()); save(s); return view(); }));
  ipcMain.handle('remote:pair', safe((e, id, name, code) => {
    const c = cleanCode(code);
    if (c.length !== 20 || [...c].some(k => !ALPHABET.includes(k))) throw new Error('That isn’t a full code. It has 20 letters and numbers, shown on the other PC.');
    const s = load(); s.paired[String(id)] = { name: String(name || 'PC').slice(0, 60), codeEnc: lock(c) }; save(s); return view();
  }));
  ipcMain.handle('remote:unpair', safe((e, id) => { const s = load(); delete s.paired[String(id)]; save(s); return view(); }));
  ipcMain.handle('remote:seal', safe((e, hostId, callId, role, body) => { const c = codeFor(hostId); if (!c) throw new Error('Pair this PC again: its code isn’t here.'); return { sealed: seal(c, hostId, callId, role, body) }; }));
  ipcMain.handle('remote:unseal', safe((e, hostId, callId, role, sealed) => { const c = codeFor(hostId); return { body: c ? unseal(c, hostId, callId, role, sealed) : null }; }));

  // The PC being controlled.
  ipcMain.handle('remote:screens', safe(async () => {
    const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }), main = screen.getPrimaryDisplay().id;
    const list = screen.getAllDisplays().map((d, i) => { const s = src.find(k => k.display_id === String(d.id)) || src[i], r = physical(d); return s && { id: String(d.id), source: s.id, main: d.id === main, x: r.x, y: r.y, w: r.width, h: r.height }; }).filter(Boolean);
    return { list: list.sort((a, b) => b.main - a.main) };
  }));
  ipcMain.handle('remote:session', safe((e, on, who) => {
    if (on && !load().hosting) throw new Error('That PC doesn’t let others connect right now.');
    const was = live; live = !!on;
    if (live) { startHelper(); if (awakeScreen == null) awakeScreen = powerSaveBlocker.start('prevent-display-sleep'); }
    else { stopHelper(); if (wire) { const w = wire; wire = null; w.close(); } target = null; staged = null; if (awakeScreen != null) { powerSaveBlocker.stop(awakeScreen); awakeScreen = null; } }
    if (live !== was && Notification.isSupported()) new Notification({ title: live ? 'Somebody is controlling this PC' : 'Remote control ended', body: live ? `Connected from ${String(who || 'your other PC').slice(0, 60)}` : 'Nobody is connected now.', silent: !live }).show();
  }));
  // The EngOrg Helper on this PC: which PCs it may let in (told by them, over the connection the pairing code protects), installing it,
  // and passing on what it and the PC that controls this one say to each other. All of that is sealed between those two.
  let wire = null;
  ipcMain.handle('remote:helperKnow', safe((e, id, name, pub) => {
    if (!live) throw new Error('Nobody is connected.'); const s = load(), h = helperApp.state();
    if (helperApp.goodPub(pub) && String(id).length < 80 && (s.helperPcs[id] || Object.keys(s.helperPcs).length < 8)) { const p = { name: String(name || 'PC').slice(0, 60), pub: String(pub) }; if (JSON.stringify(s.helperPcs[id]) !== JSON.stringify(p)) { s.helperPcs[String(id)] = p; save(s); send('remote:changed'); } }
    return { on: h.on, old: h.old, listed: h.allowed.includes(String(pub)) };
  }));
  ipcMain.handle('remote:helperInstall', safe(async () => { const l = Object.values(load().helperPcs); if (!l.length) throw new Error('Connect to this PC from the other one first, so it knows which PC to let in.'); await helperApp.install(l); return view(); }));
  ipcMain.handle('remote:helperRemove', safe(async () => { await helperApp.remove(); return view(); }));
  ipcMain.handle('remote:helperForget', safe((e, name) => { const s = load(); for (const [id, p] of Object.entries(s.helperPcs)) if (p.name === name) delete s.helperPcs[id]; save(s); return view(); }));
  ipcMain.handle('remote:helperLog', safe(() => ({ text: helperApp.log() })));
  ipcMain.handle('remote:helperSave', safe((e, text) => { fs.mkdirSync(WORK, { recursive: true }); fs.writeFileSync(path.join(WORK, 'helper-log.txt'), String(text).slice(0, 60000)); }));
  ipcMain.handle('remote:helperOpen', safe(() => {
    if (!live) throw new Error('Nobody is connected.'); if (wire) { const w = wire; wire = null; w.close(); }
    const w = helperApp.relay({ data: b => { if (wire === w) send('remote:helperBytes', b); }, end: why => { if (wire === w) { wire = null; send('remote:helperEnd', why); } } }); wire = w;
  }));
  ipcMain.handle('remote:helperWrite', (e, b) => { if (wire && b.byteLength <= 262144) wire.write(b); });
  ipcMain.handle('remote:helperClose', () => { if (wire) { const w = wire; wire = null; w.close(); } });
  // The PC that controls: this side of it. Answers go to the frame that asked (the page may be in a split window).
  let view1 = null;
  ipcMain.handle('remote:helperKey', safe(() => ({ id: identity().hostId, pub: helperApp.pubOf(helperKey()) })));
  ipcMain.handle('remote:viewStart', safe((e, hostId) => {
    const frame = e.senderFrame, tell = (ch, ...a) => { if (view1 === me) try { frame.send(ch, ...a); } catch (_) {} }, p = load().paired[String(hostId)] || {}, me = {};
    me.v = helperApp.viewer({ key: helperKey(), known: p.helperPub || '', out: b => tell('remote:viewOut', b), on: (what, d) => {
      if (what === 'up' && !p.helperPub) { const s = load(); if (s.paired[String(hostId)]) { s.paired[String(hostId)].helperPub = d.pub; save(s); } }      // the first time: remember which helper it was
      tell('remote:viewEvent', what, d);
    } });
    view1 = me;
  }));
  ipcMain.handle('remote:viewData', (e, b) => { if (view1) view1.v.data(b); });
  ipcMain.handle('remote:viewInput', (e, list, secure, screens) => { if (view1) view1.v.input(viewLines(list, !!secure, screens)); });
  ipcMain.handle('remote:viewGot', () => { if (view1) view1.v.got(); });
  ipcMain.handle('remote:viewStop', () => { view1 = null; });
  ipcMain.handle('remote:viewTrust', safe((e, hostId) => { const s = load(), p = s.paired[String(hostId)]; if (p) { delete p.helperPub; save(s); } }));

  ipcMain.on('remote:input', (e, list) => { if (live && Array.isArray(list)) for (const ev of list.slice(0, 200)) for (const l of lines(ev)) put(l); });
  ipcMain.on('remote:release', () => { if (helper) releaseAll(); });
  ipcMain.handle('remote:target', safe((e, id) => { target = String(id); }));
  ipcMain.handle('remote:clipRead', () => clipboard.readText().slice(0, 200000));
  ipcMain.handle('remote:clipWrite', safe((e, s) => { clipboard.writeText(String(s || '').slice(0, 200000)); }));
  // While the picture has the keyboard, Ctrl+R or Ctrl+Shift+I belong to the other PC, not to this window.
  ipcMain.on('remote:grab', (e, on) => e.sender.setIgnoreMenuShortcuts(!!on));

  // Program updates. manifest/read run on the PC that sends, the rest on the one that gets them.
  ipcMain.handle('remote:manifest', safe(async () => ({ files: await files.manifest(ROOT) })));
  ipcMain.handle('remote:readFile', safe(async (e, rel) => { if (!files.allowed(rel)) throw new Error('Not a program file.'); const b = await fs.promises.readFile(path.join(ROOT, rel)); return { bytes: b, sha: files.sha(b) }; }));
  ipcMain.handle('remote:updateStart', safe(async () => {
    if (!live) throw new Error('Nobody is connected.');
    const dir = path.join(WORK, 'new'); await fs.promises.rm(dir, { recursive: true, force: true }); await fs.promises.mkdir(dir, { recursive: true }); staged = { dir, files: new Map() };
  }));
  ipcMain.handle('remote:updateFile', safe((e, rel, bytes, sha) => takeFile(rel, bytes, sha)));
  ipcMain.handle('remote:updateFinish', safe(async (e, count) => {
    if (!live || !staged) throw new Error('No update is running.');
    if (!staged.files.size || staged.files.size !== count) throw new Error(`Only ${staged.files.size} of ${count} files arrived, so nothing was changed.`);
    const done = await files.put(ROOT, WORK, staged.dir, [...staged.files.keys()]); staged = null;
    setTimeout(() => restartAll(true).catch(() => {}), 800);       // the answer has to get out first
    return { ok: true, files: done.files.length, backup: done.backup, id: path.basename(done.backup) };
  }));
  ipcMain.handle('remote:restart', safe(() => { if (!live) throw new Error('Nobody is connected.'); setTimeout(() => restartAll(false).catch(() => {}), 800); }));
  // The renderer says it's listening again: the new version works (remote-guard.js waits for this).
  ipcMain.handle('remote:listening', safe(() => { applyHosting(); files.markOk(WORK); const note = files.takeNote(WORK); return { note }; }));

  // How the last update went here ({ id, ok, text }, written by remote-guard.js). The PC that sent it asks until it's known.
  ipcMain.handle('remote:health', safe(() => ({ last: files.read(path.join(WORK, 'last.json')), pending: fs.existsSync(path.join(WORK, 'pending.json')) })));
  // The guard took an update back while this program runs: start again with the old files.
  fs.watchFile(path.join(WORK, 'restart.json'), { interval: 1500 }, () => { const r = files.read(path.join(WORK, 'restart.json')); if (!r) return; try { fs.unlinkSync(path.join(WORK, 'restart.json')); } catch (_) {} restartAll(false, !!r.also).catch(() => {}); });

  // ---- sending this PC's changes in one go (renderer sendChanges, send-to-desktop.js) ----
  // What the other PC had after the last time: a file that is different there now was changed there, not here.
  const SENT = path.join(WORK, 'sent.json');
  ipcMain.handle('remote:sent', safe((e, id, map) => { fs.mkdirSync(WORK, { recursive: true }); fs.writeFileSync(SENT, JSON.stringify({ ...files.read(SENT), [id]: map })); }));
  ipcMain.handle('remote:plan', safe(async (e, id, theirs) => { const mine = await files.manifest(ROOT); return { ...files.plan(mine, theirs, (files.read(SENT) || {})[id]), now: Object.fromEntries(Object.entries(mine).map(([r, f]) => [r, f.sha])) }; }))
  ipcMain.handle('remote:precheck', safe(async (e, list) => ({ bad: await files.precheck(ROOT, list) })));
  const CTL = path.join(path.dirname(FILE), 'remote_ctl.json'), OUT = path.join(path.dirname(FILE), 'remote_ctl_out.json'); let lastAsk = '';
  const asked = () => { const c = files.read(CTL); if (!c || !c.id || c.id === lastAsk || Date.now() - c.at > 120000) return; lastAsk = c.id; try { fs.unlinkSync(CTL); } catch (_) {} send('remote:do', c); };
  ipcMain.handle('remote:canDo', () => { fs.watchFile(CTL, { interval: 700 }, asked); asked(); });
  ipcMain.handle('remote:report', safe((e, r) => { fs.writeFileSync(OUT + '.tmp', JSON.stringify(r)); fs.renameSync(OUT + '.tmp', OUT); }));
  // The numbers of the work that runs on the other PC, to look at here. Read there, put in a folder of their own here.
  let work = { list: () => [], read: () => null, save: () => '' };
  ipcMain.handle('remote:workList', safe(() => { if (!live) throw new Error('Nobody is connected.'); return { list: work.list() }; }));
  ipcMain.handle('remote:workPart', safe((e, rel, at) => { if (!live) throw new Error('Nobody is connected.'); return work.read(rel, at); }));
  ipcMain.handle('remote:workSave', safe((e, rel, b64) => ({ dir: work.save(rel, b64) })));

  app.on('will-quit', stopHelper);
};
module.exports.keepsRunning = keepsRunning;
module.exports._test = { seal, unseal, newCode, cleanCode, showCode, lines, SCAN, HELPER, releaseAll, held: () => downHere, viewLines };
