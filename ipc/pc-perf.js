// PC Optimizer: what is running, what starts with Windows, power plans and a few Windows switches.
//
// Electron-free (ipc/pc-optimizer.js wraps it). Everything here can be undone from the same screen:
// startup entries are switched off the way Task Manager does it (StartupApproved), never removed.
//
// Left out on purpose: registry cleaners, "RAM boosters" and service tweaks. They don't make a PC
// faster, and the last two can make it slower or break it.
'use strict';
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---- helpers -----------------------------------------------------------------
const encode = (script) => Buffer.from(script, 'utf16le').toString('base64');
const PS_HEAD = "$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);";

function ps(script, { env = {}, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encode(PS_HEAD + script)],
      { windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ...env } },
      (err, stdout, stderr) => (err ? reject(new Error(String(stderr || '').split(/\r?\n/).find(Boolean) || err.message)) : resolve(String(stdout).trim())));
  });
}
const psJson = async (script, opts) => { const out = await ps(script, opts); return out ? JSON.parse(out) : null; };

// Runs a script as administrator. Windows shows its own prompt; saying no gives { denied: true }.
// The script travels inside the command, never as a file another program could swap.
async function elevated(script, { show = false, timeout = 60 * 60000 } = {}) {
  const inner = encode(script);
  const out = await ps(`$ErrorActionPreference='Stop'; try { $p = Start-Process powershell.exe -Verb RunAs -PassThru -Wait ${show ? '' : '-WindowStyle Hidden '}-ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','${inner}'; 'exit ' + $p.ExitCode } catch { if ($_.Exception.InnerException.NativeErrorCode -eq 1223 -or $_.Exception.NativeErrorCode -eq 1223 -or "$_" -match 'cancel') { 'denied' } else { 'error ' + $_ } }`, { timeout });
  if (out === 'denied') return { denied: true };
  const m = /^exit (-?\d+)/.exec(out);
  if (m) return { ok: Number(m[1]) === 0, code: Number(m[1]) };
  return { error: out.replace(/^error /, '') || 'Windows didn’t start it.' };
}

let nat;
function native() {
  if (nat !== undefined) return nat;
  try {
    const koffi = require('koffi');
    const k32 = koffi.load('kernel32.dll'), nt = koffi.load('ntdll.dll'), user = koffi.load('user32.dll'), sh = koffi.load('shell32.dll');
    const BIN = koffi.struct('ENG_SHQUERYRBINFO', { cbSize: 'uint32_t', i64Size: 'int64_t', i64NumItems: 'int64_t' });
    nat = {
      koffi, BIN,
      drives: k32.func('uint32_t __stdcall GetLogicalDrives()'),
      driveType: k32.func('uint32_t __stdcall GetDriveTypeW(str16 root)'),
      volume: k32.func('bool __stdcall GetVolumeInformationW(str16 root, void *name, uint32_t nameLen, void *serial, void *comp, void *flags, void *fs, uint32_t fsLen)'),
      query: nt.func('long __stdcall NtQuerySystemInformation(int cls, void *buf, uint32_t len, _Out_ uint32_t *ret)'),
      spi: user.func('bool __stdcall SystemParametersInfoW(uint32_t action, uint32_t n, void *data, uint32_t flags)'),
      spiSet: user.func('__stdcall', 'SystemParametersInfoW', 'bool', ['uint32_t', 'uint32_t', 'intptr_t', 'uint32_t']),
      send: user.func('intptr_t __stdcall SendMessageTimeoutW(intptr_t hWnd, uint32_t msg, uintptr_t w, str16 l, uint32_t flags, uint32_t timeout, void *res)'),
      binQuery: sh.func('__stdcall', 'SHQueryRecycleBinW', 'long', ['str16', koffi.inout(koffi.pointer(BIN))]),
      binEmpty: sh.func('long __stdcall SHEmptyRecycleBinW(intptr_t hwnd, str16 root, uint32_t flags)'),
    };
  } catch (_) { nat = null; }
  return nat;
}
const later = (fn, ...args) => new Promise((resolve, reject) => fn.async(...args, (e, r) => (e ? reject(e) : resolve(r))));

// ---- drives and Recycle Bin --------------------------------------------------
function drives() {
  const n = native();
  if (!n) return [];
  const mask = n.drives(), out = [];
  for (let i = 0; i < 26; i++) {
    if (!(mask & (1 << i))) continue;
    const root = String.fromCharCode(65 + i) + ':\\';
    const type = n.driveType(root); // 2 removable, 3 fixed
    if (type !== 2 && type !== 3) continue;
    try {
      const st = fs.statfsSync(root);
      const size = st.blocks * st.bsize, free = st.bfree * st.bsize;
      if (!size) continue;
      const name = Buffer.alloc(522), fsn = Buffer.alloc(522);
      n.volume(root, name, 261, null, null, null, fsn, 261);
      const str = (b) => b.toString('utf16le').split('\0')[0];
      out.push({ root, letter: root.slice(0, 2), name: str(name), fs: str(fsn), size, free, used: size - free, removable: type === 2, system: root.slice(0, 2).toLowerCase() === (process.env.SystemDrive || 'C:').toLowerCase() });
    } catch (_) { /* empty card reader, locked drive */ }
  }
  return out;
}
function recycleBin() {
  const n = native();
  if (!n) return { bytes: 0, items: 0 };
  const info = { cbSize: n.koffi.sizeof(n.BIN), i64Size: 0, i64NumItems: 0 };
  return n.binQuery(null, info) === 0 ? { bytes: Number(info.i64Size), items: Number(info.i64NumItems) } : { bytes: 0, items: 0 };
}
async function emptyBin() {
  const n = native();
  const before = recycleBin();
  if (!n || !before.items) return { freed: 0 };
  await later(n.binEmpty, 0, null, 7); // no confirmation, no progress window, no sound: the app already asked
  const after = recycleBin();
  return { freed: Math.max(0, before.bytes - after.bytes), left: after.items };
}

// ---- running programs --------------------------------------------------------
// One NtQuerySystemInformation call lists every process with its memory, CPU time and disk
// traffic (about 9 ms), so watching the PC doesn't slow it down.
let procBuf = null, prev = null, prevCpu = null;
function readProcesses() {
  const n = native();
  if (!n) return [];
  if (!procBuf) procBuf = Buffer.from(new ArrayBuffer(4 << 20));
  const ret = [0];
  let st = n.query(5, procBuf, procBuf.length, ret);
  if (st !== 0) { procBuf = Buffer.from(new ArrayBuffer(Math.max(procBuf.length * 2, ret[0] + (1 << 20)))); st = n.query(5, procBuf, procBuf.length, ret); }
  if (st !== 0) return [];
  const b = procBuf, base = BigInt(n.koffi.address(b)), out = [];
  for (let o = 0; ;) {
    const next = b.readUInt32LE(o), len = b.readUInt16LE(o + 56), pid = Number(b.readBigUInt64LE(o + 80));
    if (pid) {
      const at = len ? Number(b.readBigUInt64LE(o + 64) - base) : 0;
      out.push({
        pid, name: len && at > 0 && at + len <= b.length ? b.toString('utf16le', at, at + len) : 'System',
        session: b.readUInt32LE(o + 100), born: Number(b.readBigInt64LE(o + 32)),
        cpu: Number(b.readBigInt64LE(o + 40) + b.readBigInt64LE(o + 48)) / 1e4, // ms
        mem: Number(b.readBigInt64LE(o + 8)),
        io: Number(b.readBigInt64LE(o + 232) + b.readBigInt64LE(o + 240)),
      });
    }
    if (!next) break;
    o += next;
  }
  return out;
}

const SYSTEM_NAMES = new Set(['system', 'registry', 'memory compression', 'secure system', 'smss.exe', 'csrss.exe', 'wininit.exe', 'winlogon.exe', 'services.exe', 'lsass.exe', 'lsaiso.exe', 'svchost.exe', 'dwm.exe', 'explorer.exe', 'fontdrvhost.exe', 'sihost.exe', 'taskhostw.exe', 'ctfmon.exe', 'runtimebroker.exe', 'shellexperiencehost.exe', 'startmenuexperiencehost.exe', 'searchhost.exe', 'textinputhost.exe', 'audiodg.exe', 'conhost.exe', 'msmpeng.exe', 'nissrv.exe', 'securityhealthservice.exe', 'securityhealthsystray.exe', 'spoolsv.exe', 'wudfhost.exe', 'applicationframehost.exe', 'logonui.exe', 'userinit.exe', 'dllhost.exe', 'vgc.exe', 'vgtray.exe', 'dashost.exe', 'wmiprvse.exe', 'searchindexer.exe']);
const OWN = path.basename(process.execPath).toLowerCase();

function sample() {
  const now = Date.now(), list = readProcesses(), cores = os.cpus().length;
  const cur = new Map(list.map(p => [p.pid + ':' + p.born, p]));
  const mine = list.find(p => p.pid === process.pid);
  const secs = prev ? (now - prev.at) / 1000 : 0;
  const groups = new Map();
  let io = 0;
  for (const [key, p] of cur) {
    const was = prev && prev.map.get(key);
    const g = groups.get(p.name.toLowerCase()) || { name: p.name, count: 0, mem: 0, cpu: 0, io: 0, session: p.session };
    g.count++; g.mem += p.mem;
    if (was && secs > 0) { g.cpu += Math.max(0, p.cpu - was.cpu) / (secs * 1000 * cores) * 100; const d = Math.max(0, p.io - was.io) / secs; g.io += d; io += d; }
    groups.set(p.name.toLowerCase(), g);
  }
  prev = { at: now, map: cur };
  const t = os.cpus().reduce((s, c) => { for (const k in c.times) s.all += c.times[k]; s.idle += c.times.idle; return s; }, { all: 0, idle: 0 });
  const cpu = prevCpu && t.all > prevCpu.all ? 100 * (1 - (t.idle - prevCpu.idle) / (t.all - prevCpu.all)) : 0;
  prevCpu = t;
  const apps = [...groups.entries()].map(([k, g]) => ({
    key: k, name: g.name, count: g.count, mem: g.mem, cpu: g.cpu, io: g.io,
    own: k === OWN, system: SYSTEM_NAMES.has(k) || (mine ? g.session !== mine.session : g.session === 0),
  }));
  return { at: now, cpu, io, memTotal: os.totalmem(), memFree: os.freemem(), uptime: os.uptime(), processes: list.length, apps };
}

// Names and folders for the list ("chrome.exe" → "Google Chrome").
let namesCache = null;
async function appNames(force) {
  if (namesCache && !force) return namesCache;
  const rows = await psJson("$o=@{}; Get-Process | Where-Object { $_.Path } | ForEach-Object { $k=[IO.Path]::GetFileName($_.Path).ToLower(); if (-not $o.ContainsKey($k)) { $o[$k]=@{ d=\"$($_.Description)\"; p=$_.Path } } }; ConvertTo-Json $o -Compress -Depth 3").catch(() => null);
  namesCache = {};
  for (const [k, v] of Object.entries(rows || {})) namesCache[k] = { name: String(v.d || '').trim(), path: v.p };
  return namesCache;
}

// Closes an app by its process name. Politely first (like clicking ✕); force only when asked to.
async function endApp(key, force) {
  const name = String(key || '').toLowerCase();
  const list = readProcesses();
  const mine = list.find(p => p.pid === process.pid);
  const pids = list.filter(p => p.name.toLowerCase() === name && (!mine || p.session === mine.session)).map(p => p.pid);
  if (!pids.length) return { closed: true, left: 0 };
  if (SYSTEM_NAMES.has(name)) return { error: 'Windows needs this one.' };
  if (name === OWN) return { error: 'That is EngOrg itself.' };
  const args = pids.flatMap(p => ['/PID', String(p)]);
  await new Promise(r => execFile('taskkill.exe', force ? ['/F', ...args] : args, { windowsHide: true, timeout: 15000 }, () => r()));
  for (let i = 0; i < (force ? 6 : 12); i++) {
    await new Promise(r => setTimeout(r, 400));
    const alive = new Set(readProcesses().filter(p => p.name.toLowerCase() === name).map(p => p.pid));
    if (!pids.some(p => alive.has(p))) return { closed: true, left: 0 };
  }
  return { closed: false, left: pids.length };
}

// ---- what starts with Windows ------------------------------------------------
const STARTUP_PS = `
$out = New-Object Collections.ArrayList
$cv = 'Software\\Microsoft\\Windows\\CurrentVersion'
function Off($hive, $sub, $name) { $k = $hive.OpenSubKey("$cv\\Explorer\\StartupApproved\\$sub"); if (-not $k) { return $false }; $v = $k.GetValue($name); if ($v -is [byte[]] -and $v.Length) { return (($v[0] -band 1) -eq 1) }; return $false }
$cu = [Microsoft.Win32.Registry]::CurrentUser; $lm = [Microsoft.Win32.Registry]::LocalMachine
foreach ($r in @(@($cu,"$cv\\Run",'HKCU','Run'), @($lm,"$cv\\Run",'HKLM','Run'), @($lm,'Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run','HKLM','Run32'))) {
  $k = $r[0].OpenSubKey($r[1]); if (-not $k) { continue }
  foreach ($n in $k.GetValueNames()) { if ($n) { [void]$out.Add(@{ kind='run'; hive=$r[2]; sub=$r[3]; name=$n; cmd=[string]$k.GetValue($n); off=(Off $r[0] $r[3] $n) }) } }
}
$sh = New-Object -ComObject WScript.Shell
foreach ($f in @(@([Environment]::GetFolderPath('Startup'),'HKCU',$cu), @([Environment]::GetFolderPath('CommonStartup'),'HKLM',$lm))) {
  foreach ($i in Get-ChildItem -LiteralPath $f[0] -File -Force) { if ($i.Name -eq 'desktop.ini') { continue }
    $t = $i.FullName; if ($i.Extension -eq '.lnk') { $l = $sh.CreateShortcut($i.FullName); $t = '"' + $l.TargetPath + '" ' + $l.Arguments }
    [void]$out.Add(@{ kind='run'; hive=$f[1]; sub='StartupFolder'; name=$i.Name; cmd=$t; off=(Off $f[2] 'StartupFolder' $i.Name) }) }
}
$starts = @{}; Get-StartApps | ForEach-Object { if ($_.AppID -match '^(.+?)!') { if (-not $starts.ContainsKey($matches[1])) { $starts[$matches[1]] = $_.Name } } }
$base = 'Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\SystemAppData'
$sys = $cu.OpenSubKey($base)
if ($sys) { foreach ($p in $sys.GetSubKeyNames()) { $pk = $sys.OpenSubKey($p); foreach ($t in $pk.GetSubKeyNames()) { $tk = $pk.OpenSubKey($t); $s = $tk.GetValue('State'); if ($s -ne $null -and $tk.GetValueNames() -contains 'State') {
  [void]$out.Add(@{ kind='store'; pkg=$p; task=$t; name=[string]$starts[$p]; cmd=''; state=[int]$s; off=([int]$s -ne 2 -and [int]$s -ne 4) }) } } } }
foreach ($e in $out) { if ($e.kind -ne 'run') { continue }
  $c = [Environment]::ExpandEnvironmentVariables($e.cmd); $x = $null
  if ($c -match '^\\s*"([^"]+)"') { $x = $matches[1] } elseif ($c -match '^\\s*(.+?\\.exe)(\\s|$)') { $x = $matches[1] }
  if ($x -and -not (Test-Path -LiteralPath $x)) { $e.gone = $true }
  if ($x -and (Test-Path -LiteralPath $x)) { $e.exe = $x; $v = (Get-Item -LiteralPath $x).VersionInfo; $e.desc = [string]$v.FileDescription; $e.by = [string]$v.CompanyName }
}
ConvertTo-Json @($out) -Compress -Depth 4`;

// Worth knowing before switching these off.
const STARTUP_NOTES = [
  [/^securityhealth$/i, 'The Windows Security icon. Leave it on.', true],
  [/vanguard/i, 'Valorant only starts if this ran when the PC did. Off means a restart before you play.'],
  [/onedrive/i, 'Off means your files stop syncing until you open OneDrive.'],
  [/(realtek|audio|synaptics|touchpad|hotkey|armoury|asus)/i, 'May run your sound, touchpad or special keys.'],
  [/microsoftdefender/i, 'The Microsoft Defender app’s icon. Your antivirus runs without it.'],
];
const words = (s) => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').trim();

let startupSeen = new Map();
async function startup() {
  const rows = (await psJson(STARTUP_PS)) || [];
  const running = new Map(sample().apps.map(a => [a.key, a.mem]));
  startupSeen = new Map();
  const out = rows.map((r) => {
    const id = r.kind === 'store' ? `store|${r.pkg}|${r.task}` : `${r.hive}|${r.sub}|${r.name}`;
    startupSeen.set(id, r);
    // "Update.exe --processStart Discord.exe" really starts Discord.
    const real = /--processStart\s+"?([^"\s]+\.exe)/i.exec(r.cmd || '');
    let exe = real ? real[1].toLowerCase() : r.exe ? path.basename(r.exe).toLowerCase() : '';
    const plain = exe === 'electron.exe'; // the bare runtime EngOrg runs on: its details name no app
    if (plain) exe = '';
    const raw = r.kind === 'store' ? r.name || words(r.pkg.split('_')[0].split('.').slice(1).join(' ') || r.pkg.split('_')[0])
      : real ? real[1].replace(/\.exe$/i, '')
        : /AutoLaunch_|^electron\.app\./.test(r.name) ? (r.desc || words(r.name.split('_')[0].replace(/^electron\.app\./, '')))
          : /^electron$/i.test(r.desc || '') ? r.name : (r.desc && r.desc.length < 40 ? r.desc : words(r.name.replace(/\.(lnk|cmd|bat|exe)$/i, '')));
    const note = STARTUP_NOTES.find(([re]) => re.test(r.name) || re.test(r.task || ''));
    return {
      id, name: raw, by: plain ? '' : r.by || '', on: !r.off, admin: r.hive === 'HKLM', mem: exe ? running.get(exe) || 0 : 0,
      note: note ? note[1] : '', keep: !!(note && note[2]), locked: r.kind === 'store' && (r.state === 3 || r.state === 4),
      missing: !!r.gone, path: r.exe || '', task: r.kind === 'store' ? words(r.task.replace(/(StartupId|StartupTask|Startup|\.Start)$/i, '')) : '',
    };
  });
  // One app can bring several entries (Calendar, Files, People): tell them apart by their task.
  const seen = {};
  for (const o of out) seen[o.name] = (seen[o.name] || 0) + 1;
  for (const o of out) { if (seen[o.name] > 1 && o.task && o.task !== o.name) o.name += ` (${o.task})`; delete o.task; }
  return out.sort((a, b) => (b.on - a.on) || (b.mem - a.mem) || a.name.localeCompare(b.name));
}

const q = (s) => "'" + String(s).replace(/['‘’‚‛]/g, m => m + m) + "'"; // PowerShell treats curly quotes as quotes too
async function setStartup(id, on) {
  const r = startupSeen.get(id);
  if (!r) return { error: 'That entry is gone. Refresh the list.' };
  if (r.kind === 'store') {
    if (r.state === 3 || r.state === 4) return { error: 'Your organisation controls this one.' };
    await ps(`[Microsoft.Win32.Registry]::SetValue(${q('HKEY_CURRENT_USER\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\SystemAppData\\' + r.pkg + '\\' + r.task)}, 'State', ${on ? 2 : 1}, 'DWord')`);
    r.state = on ? 2 : 1;
  } else {
    const root = r.hive === 'HKLM' ? 'HKEY_LOCAL_MACHINE' : 'HKEY_CURRENT_USER';
    const key = `${root}\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\${r.sub}`;
    const bytes = on ? '[byte[]](2,0,0,0,0,0,0,0,0,0,0,0)' : '[byte[]](@(3,0,0,0) + [BitConverter]::GetBytes([DateTime]::Now.ToFileTime()))';
    const script = `[Microsoft.Win32.Registry]::SetValue(${q(key)}, ${q(r.name)}, ${bytes}, 'Binary')`;
    if (r.hive === 'HKLM') { const e = await elevated(script); if (!e.ok) return e.denied ? { denied: true } : { error: e.error || 'Windows refused the change.' }; } else await ps(script);
  }
  const now = (await startup()).find(x => x.id === id);
  return now && now.on === !!on ? { ok: true } : { error: 'Windows didn’t keep the change.' };
}

// ---- power plans -------------------------------------------------------------
const run = (exe, args) => new Promise((resolve, reject) => execFile(exe, args, { windowsHide: true, timeout: 15000 }, (e, out) => (e ? reject(e) : resolve(String(out)))));
async function plans() {
  const out = await run('powercfg.exe', ['/list']).catch(() => '');
  return [...out.matchAll(/([0-9a-f]{8}-[0-9a-f-]{27})\s+\((.+?)\)(\s*\*)?/gi)].map(m => ({ id: m[1].toLowerCase(), name: m[2], active: !!m[3] }));
}
async function setPlan(id) {
  if (!(await plans()).some(p => p.id === id)) return { error: 'That plan is gone.' };
  await run('powercfg.exe', ['/setactive', id]);
  return { ok: (await plans()).some(p => p.id === id && p.active) };
}

// ---- Windows switches --------------------------------------------------------
const K_PERS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
const K_DVR = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR';
const K_GAME = 'HKCU\\System\\GameConfigStore';
const K_SENSE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\StorageSense\\Parameters\\StoragePolicy';
async function regGet(key, name, dflt) {
  const out = await run('reg.exe', ['query', key, '/v', name]).catch(() => '');
  const m = /REG_DWORD\s+0x([0-9a-f]+)/i.exec(out);
  return m ? parseInt(m[1], 16) : dflt;
}
const regSet = (key, name, v) => run('reg.exe', ['add', key, '/v', name, '/t', 'REG_DWORD', '/d', String(v), '/f']);

const SWITCHES = [
  {
    id: 'sense', name: 'Let Windows clean up by itself', hint: 'Storage Sense clears temporary files when the drive runs low. It leaves Downloads alone unless you told it otherwise.',
    get: async () => (await regGet(K_SENSE, '01', 0)) === 1,
    set: (on) => regSet(K_SENSE, '01', on ? 1 : 0),
  },
  {
    id: 'anim', name: 'Window animations', hint: 'Off makes menus and windows open at once. The biggest change you can feel on a slow PC.',
    get: async () => { const n = native(); if (!n) return true; const b = Buffer.alloc(4); n.spi(0x1042, 0, b, 0); return b.readUInt32LE(0) !== 0; },
    set: async (on) => {
      const n = native();
      const info = Buffer.alloc(8); info.writeUInt32LE(8, 0); info.writeInt32LE(on ? 1 : 0, 4);
      await later(n.spi, 0x49, 8, info, 3);               // minimise and maximise
      await later(n.spiSet, 0x1043, 0, on ? 1 : 0, 3);    // everything else
    },
  },
  {
    id: 'glass', name: 'See-through effects', hint: 'Off saves a little graphics work. Start, the taskbar and EngOrg’s Liquid Glass theme turn solid.',
    get: async () => (await regGet(K_PERS, 'EnableTransparency', 1)) === 1,
    set: async (on) => {
      await regSet(K_PERS, 'EnableTransparency', on ? 1 : 0);
      const n = native();
      if (n) await later(n.send, 0xffff, 0x001A, 0, 'ImmersiveColorSet', 2, 1000, null).catch(() => {});
    },
  },
  {
    id: 'dvr', name: 'Game recording (Xbox Game Bar)', hint: 'Off frees a little graphics power in games. Win+G can’t record while it is off.',
    get: async () => (await regGet(K_DVR, 'AppCaptureEnabled', 1)) === 1 && (await regGet(K_GAME, 'GameDVR_Enabled', 1)) === 1,
    set: async (on) => { await regSet(K_DVR, 'AppCaptureEnabled', on ? 1 : 0); await regSet(K_GAME, 'GameDVR_Enabled', on ? 1 : 0); },
  },
];
const switches = () => Promise.all(SWITCHES.map(async s => ({ id: s.id, name: s.name, hint: s.hint, on: await s.get().catch(() => false) })));
async function setSwitch(id, on) {
  const s = SWITCHES.find(x => x.id === id);
  if (!s) return { error: 'Unknown setting' };
  await s.set(!!on);
  return { ok: (await s.get()) === !!on };
}

// ---- health ------------------------------------------------------------------
async function health() {
  const r = await psJson(`
$d = @(Get-PhysicalDisk | ForEach-Object { @{ name=[string]$_.FriendlyName; type=[string]$_.MediaType; health=[string]$_.HealthStatus } })
$cv = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion'
$reboot = (Test-Path "$cv\\WindowsUpdate\\Auto Update\\RebootRequired") -or (Test-Path "$cv\\Component Based Servicing\\RebootPending")
$trim = (fsutil behavior query DisableDeleteNotify | Select-String 'NTFS.*= (\\d)').Matches | ForEach-Object { $_.Groups[1].Value }
ConvertTo-Json @{ disks=$d; reboot=$reboot; trim=[string]$trim } -Compress -Depth 4`).catch(() => null);
  return r || { disks: [], reboot: false, trim: '' };
}

// ---- Windows clean-up (administrator) ----------------------------------------
// Runs in a window of its own, so you can watch it. rd /s removes a junction itself, never what it
// points at. No /ResetBase: that would stop you from uninstalling recent updates.
const SYSTEM_CLEAN_PS = `
$Host.UI.RawUI.WindowTitle = 'EngOrg - Windows clean-up'
$ProgressPreference = 'SilentlyContinue'
$drive = Get-PSDrive ($env:SystemDrive.TrimEnd(':')); $before = $drive.Free
Write-Host 'Windows clean-up. This can take several minutes. Leave this window open.' -ForegroundColor Cyan
Write-Host ''
Write-Host '1/4  Temporary Windows files'
$cut = (Get-Date).AddDays(-3)
Get-ChildItem -LiteralPath "$env:SystemRoot\\Temp" -Force -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt $cut -and $_.CreationTime -lt $cut } | ForEach-Object {
  if ($_.PSIsContainer) { cmd /c rd /s /q "$($_.FullName)" 2>$null } else { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue } }
Write-Host '2/4  Downloaded updates that are already installed'
$was = (Get-Service wuauserv).Status
Stop-Service wuauserv -Force -ErrorAction SilentlyContinue
Get-ChildItem -LiteralPath "$env:SystemRoot\\SoftwareDistribution\\Download" -Force -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.PSIsContainer) { cmd /c rd /s /q "$($_.FullName)" 2>$null } else { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue } }
if ($was -eq 'Running') { Start-Service wuauserv -ErrorAction SilentlyContinue }
Write-Host '3/4  Update files kept for other PCs'
Delete-DeliveryOptimizationCache -Force -ErrorAction SilentlyContinue
Write-Host '4/4  Old versions of Windows parts (the slow one)'
& "$env:SystemRoot\\System32\\Dism.exe" /Online /Cleanup-Image /StartComponentCleanup
$code = $LASTEXITCODE
$freed = [math]::Max(0, ((Get-PSDrive ($env:SystemDrive.TrimEnd(':'))).Free - $before) / 1GB)
Write-Host ''
Write-Host ('Done. {0:N1} GB freed.' -f $freed) -ForegroundColor Green
Start-Sleep -Seconds 6
exit $code`;
const systemClean = () => elevated(SYSTEM_CLEAN_PS, { show: true });

module.exports = { drives, recycleBin, emptyBin, sample, appNames, endApp, startup, setStartup, plans, setPlan, switches, setSwitch, health, systemClean, ps, _test: { readProcesses, SYSTEM_CLEAN_PS, STARTUP_PS, elevated, q } };
