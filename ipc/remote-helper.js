// The EngOrg Helper, seen from EngOrg (the helper itself: remote-helper.cs, what it's for and the packets: at its top).
//   On the PC being controlled: is it there, install/remove it (one Yes at that PC), and pass bytes along between the helper's pipe
//   and the connection. EngOrg there can't read or change them.
//   On the PC that controls: viewer() proves who this is, checks that it's the same helper as last time, and seals every key pressed.
// Electron-free (tests/remote-helper.test.js).
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

const VER = 1;                                                   // = Conf.VER in remote-helper.cs: raise both when the helper changes
const DIR = process.env.ENGORG_HELPER_DIR || path.join(process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files', 'EngOrg Helper');
const PIPE = '\\\\.\\pipe\\' + (process.env.ENGORG_HELPER_PIPE || 'EngOrgHelper');      // both only changed by tests; a wrong helper can't pass for the real one anyway
const sha = (b) => crypto.createHash('sha256').update(b).digest();

// ---- keys: P-256, the public one as 65 bytes ------------------------------------------------------------
const HEAD = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');      // what comes before those 65 bytes in a DER key
const pubOf = (key) => crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-65);
const toKey = (b) => crypto.createPublicKey({ key: Buffer.concat([HEAD, b]), type: 'spki', format: 'der' });
function newKey() { return crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }); }
/** Is this (base64, from another PC) really a public key? */
function goodPub(s) { try { const b = Buffer.from(String(s), 'base64'); return b.length === 65 && b[0] === 4 && b.toString('base64') === s && !!toKey(b); } catch (_) { return false; } }

const packet = (kind, body) => { const h = Buffer.alloc(5); h.writeInt32LE(body.length + 1); h[4] = kind.charCodeAt(0); return Buffer.concat([h, body]); };
/** Bytes in any pieces → whole packets. */
function unpack(on, max = 20e6) {
  let have = Buffer.alloc(0);
  return (b) => {
    have = have.length ? Buffer.concat([have, b]) : Buffer.from(b);
    while (have.length >= 4) { const n = have.readInt32LE(0); if (n < 1 || n > max) throw new Error('The helper there sent something wrong.'); if (have.length < 4 + n) return; const p = have.subarray(4, 4 + n); have = have.subarray(4 + n); on(String.fromCharCode(p[0]), p.subarray(1)); }
  };
}
/**
 * The side that controls. key = this PC's private key, known = the helper's public key from last time ('' = first time).
 *   out(bytes) → to the helper · on(what, data): 'up' { pub } · 'desk' { name, w, h } · 'pic' jpeg · 'black' true/false ·
 *   'no' reason: 'unknown' (this PC isn't on its list) 'other' (somebody else's screen) 'version' 'changed' { pub } 'wrong'
 */
function viewer({ key, known, out, on }) {
  const once = crypto.createECDH('prime256v1'), mine = pubOf(key); once.generateKeys(); const e = once.getPublicKey();
  let step = 'h', theirs = null, k = null, nOut = 0n, nIn = 0n, over = false;
  const no = (why, more = {}) => { over = true; on('no', { why, ...more }); };
  const mac = (key2, n, b) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(n); return crypto.createHmac('sha256', key2).update(c).update(b).digest(); };
  const tell = (what, body = Buffer.alloc(0)) => {
    if (!k || over) return; const iv = crypto.randomBytes(16), c = crypto.createCipheriv('aes-256-cbc', k.encOut, iv), b = Buffer.concat([iv, c.update(Buffer.concat([Buffer.from(what), body])), c.final()]);
    out(packet('s', Buffer.concat([b, mac(k.macOut, nOut++, b)])));
  };
  const open = (b) => {
    const a = b.subarray(0, -32); if (b.length < 64 || !crypto.timingSafeEqual(mac(k.macIn, nIn, a), b.subarray(-32))) throw new Error('wrong'); nIn++;
    const d = crypto.createDecipheriv('aes-256-cbc', k.encIn, a.subarray(0, 16)); return Buffer.concat([d.update(a.subarray(16)), d.final()]);
  };
  const take = unpack((kind, b) => {
    if (over) return;
    if (kind === 'x') return no(b.toString());
    if (step === 'h' && kind === 'h') {
      const [ver, pub, state] = b.toString().split('|'); if (+ver !== VER) return no('version'); if (state !== 'ok') return no('other'); if (!goodPub(pub)) return no('wrong');
      if (known && known !== pub) return no('changed', { pub });
      theirs = Buffer.from(pub, 'base64'); step = 'r'; return out(packet('i', Buffer.concat([mine, e])));
    }
    if (step === 'r' && kind === 'r' && b.length === 129) {
      const eH = b.subarray(0, 65), t = sha(Buffer.concat([mine, e, theirs, eH]));
      if (!crypto.verify('sha256', Buffer.concat([Buffer.from('engorg-helper-1H'), t]), { key: toKey(theirs), dsaEncoding: 'ieee-p1363' }, b.subarray(65))) return no('wrong');
      const z = once.computeSecret(eH), d = (n) => sha(Buffer.concat([z, Buffer.from('engorg-helper-1'), t, Buffer.from([n])]));
      out(packet('g', crypto.sign('sha256', Buffer.concat([Buffer.from('engorg-helper-1L'), t]), { key, dsaEncoding: 'ieee-p1363' })));
      k = { encOut: d(1), macOut: d(2), encIn: d(3), macIn: d(4) }; step = 's'; return on('up', { pub: theirs.toString('base64') });
    }
    if (step !== 's' || kind !== 's') return no('wrong');
    const m = open(b), w = String.fromCharCode(m[0]), r = m.subarray(1);
    if (w === 'D') { const [name, W, H] = r.toString().split('|'); on('desk', { name, w: +W, h: +H }); }
    else if (w === 'J') on('pic', r);
    else if (w === 'B') on('black', r.toString() === '1');
  });
  return {
    data(b) { if (over) return; try { take(Buffer.from(b)); } catch (_) { no('wrong'); } },
    input(lines) { if (lines.length) tell('I', Buffer.from(lines.join('\n'))); },
    got() { tell('A'); },                                        // one picture was drawn: the next may come
  };
}

// ---- the PC being controlled ------------------------------------------------------------------------------
/** { on: is it installed, ver, old: needs installing again, allowed: [public keys] } */
function state(dir = DIR) {
  try { const s = JSON.parse(fs.readFileSync(path.join(dir, 'helper.json'), 'utf8')); return { on: true, ver: s.ver, old: s.ver !== VER, allowed: s.allowed || [] }; } catch (_) { return { on: false, ver: 0, old: false, allowed: [] }; }
}
/** The end of what it wrote down, for when something doesn't work. No keys, no PINs: it never writes those. */
function log(dir = DIR) { const t = (n) => { try { return fs.readFileSync(path.join(dir, n), 'utf8').slice(-20000); } catch (_) { return ''; } }; return `install: ${t('install.txt').trim()}\n${t('log.txt')}`; }
/** Passes bytes along: pipe ↔ whoever asked. → { write(bytes), close() } */
function relay({ data, end, pipe = PIPE, patience = 8000 }) {
  let over = false, c = null, t = 0; const began = Date.now(), stop = (why) => { if (over) return; over = true; clearTimeout(t); c.destroy(); end(why); };
  // It takes one visitor at a time and needs a moment after the last one (or after somebody signed in), so try for a while.
  const go = () => { let up = false; c = net.connect(pipe); c.on('connect', () => { up = true; }); c.on('data', data); c.on('error', () => { if (over) return; if (up) stop('ended'); else if (Date.now() - began > patience) stop('not running'); else t = setTimeout(go, 250); }); c.on('close', () => { if (up) stop('ended'); }); };
  go();
  return { write(b) { if (!over) c.write(Buffer.from(b)); }, close() { stop('closed'); } };
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
/** What runs as administrator: reads the two files, refuses them when they changed since [the question was asked], and starts. */
function command(what, allow, dir = __dirname) {
  const f = (n) => { const p = path.join(dir, n); return `(Get-Checked ${q(p)} ${q(sha(fs.readFileSync(p)).toString('hex'))})`; };
  return `$ErrorActionPreference='Stop'; function Get-Checked($f,$h){ $b=[IO.File]::ReadAllBytes($f); $s=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)).Replace('-',''); if($s -ne $h){ exit 9 }; (New-Object Text.UTF8Encoding $false).GetString($b).TrimStart([char]0xFEFF) }; `
    + `$what=${q(what)}; $sid='{SID}'; $allow=@(${allow.map(a => q(`${a.pub}|${Buffer.from(a.name).toString('base64')}`)).join(',')}); $cs=${f('remote-helper.cs')}; & ([scriptblock]::Create(${f('remote-helper-install.ps1')}))`;
}
let busy = null;
/** Asks Windows for the one Yes and waits until it's done. allow = [{ pub, name }] */
function run(what, allow = []) {
  if (busy) return busy;
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const outer = `$ErrorActionPreference='Stop'; $c=(${q(command(what, allow))}).Replace('{SID}',[Security.Principal.WindowsIdentity]::GetCurrent().User.Value); $e=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($c)); `
    + `try { $p=Start-Process -FilePath ${q(ps)} -Verb RunAs -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',$e } catch { exit 5 }; $p.WaitForExit(); exit $p.ExitCode`;
  const began = Date.now(), note = path.join(DIR, 'install.txt'), fresh = () => { try { return fs.statSync(note).mtimeMs > began - 2000 ? fs.readFileSync(note, 'utf8').replace(/^\uFEFF/, '').trim() : ''; } catch (_) { return ''; } };
  // What counts is what is there afterwards, not only what the installer's window said.
  const there = () => { const s = state(); return what === 'remove' ? !s.on : s.on && !s.old && allow.every(a => s.allowed.includes(a.pub)) && fresh() === 'ok'; };
  busy = new Promise((yes, no) => {
    const p = spawn(ps, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(outer, 'utf16le').toString('base64')], { windowsHide: true, stdio: 'ignore' });
    p.on('error', no);
    p.on('exit', code => {
      if (there()) return yes();
      if (code === 5) return no(new Error('Windows didn’t get the Yes, so nothing was changed.'));
      if (code === 9) return no(new Error('EngOrg’s files changed in the meantime, so nothing was changed. Try again.'));
      const why = fresh();
      no(new Error(`The helper couldn’t be ${what === 'remove' ? 'removed' : 'installed'}.${why && why !== 'ok' ? ' ' + why : ''}`));
    });
  }).finally(() => { busy = null; });
  return busy;
}

module.exports = { VER, DIR, newKey, pubOf: (k) => pubOf(k).toString('base64'), goodPub, viewer, state, log, relay, install: (allow) => run('install', allow), remove: () => run('remove'), _test: { command, packet, unpack } };
