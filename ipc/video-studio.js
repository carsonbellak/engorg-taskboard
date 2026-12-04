// IPC handlers: Video Studio utility — split, trim, join and extract audio with ffmpeg.
//
// The renderer (renderer/video-studio.js) owns the timeline: it plays the source in a
// <video> element and keeps a list of cut points / kept segments. Everything that needs
// Node lives here: finding ffmpeg, probing a file (ffprobe JSON), grabbing still frames
// (filmstrip + fallback preview for codecs Chromium can't play), and running the export.
//
// ffmpeg is NOT bundled (it would add ~100 MB to the installer). findFfmpeg() looks on
// PATH, then in the usual winget/choco/manual install folders — winget's package folder is
// globbed directly because a PATH change from a fresh `winget install` doesn't reach an
// already-running app. `videoStudio:installFfmpeg` opens a visible terminal running
// `winget install Gyan.FFmpeg` so the user sees (and accepts) it themselves.
//
// Export modes:
//   copy    — stream copy, lossless and near-instant; cuts snap to the nearest earlier
//             keyframe (ffmpeg -ss before -i), so a cut can land up to a GOP early.
//   precise — re-encode (H.264 CRF 18 + AAC 192k) for frame-exact cuts; slower.
// Progress streams to the calling window as `videoStudio:progress` ({ pct, label }).
// Desktop-only.
const { ipcMain, dialog, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

const VIDEO_EXTS = ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', '3gp'];
const AUDIO_FORMATS = {
  mp3: ['-c:a', 'libmp3lame', '-q:a', '2'],
  m4a: ['-c:a', 'aac', '-b:a', '192k'],
  wav: ['-c:a', 'pcm_s16le'],
};

let cached = null;      // { ffmpeg, ffprobe, version }
let current = null;     // running export child process
let cancelled = false;

// ---- locating ffmpeg ------------------------------------------------------
function exists(p) { try { return fs.statSync(p).isFile(); } catch (_) { return false; } }

function wingetCandidates() {
  const out = [];
  const root = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  let pkgs = [];
  try { pkgs = fs.readdirSync(root).filter(n => /ffmpeg/i.test(n)); } catch (_) {}
  for (const pkg of pkgs) {
    const dir = path.join(root, pkg);
    let subs = [];
    try { subs = fs.readdirSync(dir); } catch (_) {}
    for (const s of subs) out.push(path.join(dir, s, 'bin', 'ffmpeg.exe'));
    out.push(path.join(dir, 'bin', 'ffmpeg.exe'));
  }
  out.push(path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'));
  return out;
}

function whereFfmpeg() {
  return new Promise(resolve => {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    execFile(cmd, ['ffmpeg'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null);
      const first = String(stdout).split(/\r?\n/).map(s => s.trim()).find(Boolean);
      resolve(first || null);
    });
  });
}

function versionOf(exe) {
  return new Promise(resolve => {
    execFile(exe, ['-version'], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
      if (err) return resolve(null);
      const m = String(stdout).match(/ffmpeg version (\S+)/);
      resolve(m ? m[1] : 'unknown');
    });
  });
}

async function findFfmpeg(force) {
  if (cached && !force) return cached;
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const candidates = [
    process.env.ENGORG_FFMPEG,
    await whereFfmpeg(),
    ...wingetCandidates(),
    'C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe',
    path.join(os.homedir(), 'scoop', 'shims', 'ffmpeg.exe'),
    path.join(pf, 'ffmpeg', 'bin', 'ffmpeg.exe'),
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
  ].filter(Boolean);
  for (const exe of candidates) {
    if (!exists(exe)) continue;
    const version = await versionOf(exe);
    if (!version) continue;
    const probe = path.join(path.dirname(exe), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    cached = { ffmpeg: exe, ffprobe: exists(probe) ? probe : null, version };
    return cached;
  }
  cached = null;
  return null;
}

// ---- helpers --------------------------------------------------------------
function run(exe, args, { timeout = 60000, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024, encoding: binary ? 'buffer' : 'utf8' },
      (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).pop() || err.message;
          return reject(new Error(msg));
        }
        resolve(stdout);
      });
  });
}

const ts = (sec) => Math.max(0, Number(sec) || 0).toFixed(3);

function safeName(s) {
  return String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+$/, '').slice(0, 150) || 'part';
}

// Pick a free path: "name.ext", then "name (2).ext", …
function freePath(dir, base, ext) {
  let p = path.join(dir, base + ext);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

// Run one ffmpeg job with `-progress pipe:1`, reporting 0..1 of `dur` seconds.
function ffmpegJob(exe, args, dur, onFrac) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...args], { windowsHide: true });
    current = child;
    let errTail = '';
    child.stdout.on('data', d => {
      const m = String(d).match(/out_time_(?:us|ms)=(\d+)/g);
      if (m && dur > 0) {
        const us = Number(m[m.length - 1].split('=')[1]);
        onFrac(Math.min(1, us / 1e6 / dur));
      }
    });
    child.stderr.on('data', d => { errTail = (errTail + String(d)).slice(-4000); });
    child.on('error', reject);
    child.on('close', code => {
      current = null;
      if (cancelled) return reject(new Error('Cancelled'));
      if (code === 0) return resolve();
      const line = errTail.split(/\r?\n/).map(s => s.trim()).filter(Boolean).pop() || `ffmpeg exited with code ${code}`;
      reject(new Error(line));
    });
  });
}

// Args that cut [start, start+dur) out of `src` into `out`.
function cutArgs(src, start, dur, out, mode) {
  const ext = path.extname(out).toLowerCase();
  const mp4ish = ['.mp4', '.mov', '.m4v'].includes(ext);
  const args = ['-ss', ts(start), '-i', src, '-t', ts(dur), '-map', '0:v:0?', '-map', '0:a?'];
  if (mode === 'precise') {
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k');
  } else {
    args.push('-c', 'copy', '-avoid_negative_ts', 'make_zero');
  }
  if (mp4ish) args.push('-movflags', '+faststart');
  args.push(out);
  return args;
}

function sendProgress(sender, pct, label) {
  try { if (!sender.isDestroyed()) sender.send('videoStudio:progress', { pct, label }); } catch (_) {}
}

module.exports = function register(getMainWindow) {
  ipcMain.handle('videoStudio:status', async (event, force) => {
    const f = await findFfmpeg(!!force);
    return f ? { ok: true, path: f.ffmpeg, version: f.version, ffprobe: !!f.ffprobe } : { ok: false };
  });

  // Opens a visible terminal running winget so the user sees and accepts the install.
  ipcMain.handle('videoStudio:installFfmpeg', async () => {
    if (process.platform !== 'win32') return { error: 'Install ffmpeg with your package manager' };
    try {
      spawn('cmd.exe', ['/c', 'start "Install ffmpeg" cmd /k winget install --id Gyan.FFmpeg -e'],
        { detached: true, windowsHide: false, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
      return { ok: true };
    } catch (err) { return { error: err.message }; }
  });

  ipcMain.handle('videoStudio:selectVideo', async () => {
    const r = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Open a video',
      properties: ['openFile'],
      filters: [{ name: 'Videos', extensions: VIDEO_EXTS }, { name: 'All Files', extensions: ['*'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });

  ipcMain.handle('videoStudio:chooseDir', async (event, defaultPath) => {
    const r = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Save the parts to…', defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });

  // → { path, name, dir, url, size, duration, width, height, fps, vcodec, acodec, hasAudio } | { error }
  ipcMain.handle('videoStudio:probe', async (event, filePath) => {
    try {
      if (typeof filePath !== 'string' || !filePath) throw new Error('No file');
      const st = await fs.promises.stat(filePath);
      const f = await findFfmpeg();
      const base = {
        path: filePath, name: path.basename(filePath), dir: path.dirname(filePath),
        url: pathToFileURL(filePath).href, size: st.size,
      };
      if (!f) return { ...base, duration: 0, noFfmpeg: true };
      let info = null;
      if (f.ffprobe) {
        const out = await run(f.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath], { timeout: 30000 });
        info = JSON.parse(out);
      }
      const streams = (info && info.streams) || [];
      const v = streams.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
      const a = streams.find(s => s.codec_type === 'audio');
      let fps = 0;
      if (v && v.avg_frame_rate && v.avg_frame_rate.includes('/')) {
        const [n, d] = v.avg_frame_rate.split('/').map(Number);
        if (d) fps = n / d;
      }
      const rot = v && v.side_data_list && v.side_data_list.find(s => s.rotation != null);
      const sideways = rot && Math.abs(Number(rot.rotation)) % 180 === 90;
      return {
        ...base,
        duration: Number(info && info.format && info.format.duration) || Number(v && v.duration) || 0,
        width: v ? (sideways ? v.height : v.width) : 0,
        height: v ? (sideways ? v.width : v.height) : 0,
        fps: Math.round(fps * 100) / 100,
        vcodec: v ? v.codec_name : null,
        acodec: a ? a.codec_name : null,
        hasAudio: !!a,
      };
    } catch (err) {
      return { error: err.message };
    }
  });

  // One still frame at `t` seconds as JPEG bytes (filmstrip thumbs / preview fallback /
  // "send frame to Photo Studio" when Chromium can't decode the codec). width 0 = full size.
  ipcMain.handle('videoStudio:frame', async (event, filePath, t, width, format) => {
    try {
      const f = await findFfmpeg();
      if (!f) throw new Error('ffmpeg not found');
      const png = format === 'png';
      const vf = width ? ['-vf', `scale=${Math.round(width)}:-2`] : [];
      const buf = await run(f.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', ts(t), '-i', filePath,
        '-frames:v', '1', ...vf, '-f', 'image2pipe', '-vcodec', png ? 'png' : 'mjpeg', ...(png ? [] : ['-q:v', '4']), 'pipe:1'],
        { timeout: 30000, binary: true });
      if (!buf || !buf.length) throw new Error('No frame');
      return { bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    } catch (err) {
      return { error: err.message };
    }
  });

  // job: { src, segments:[{start,end,name}], mode:'copy'|'precise', outDir,
  //        kind:'parts'|'join'|'audio', audioFormat:'mp3'|'m4a'|'wav', joinName }
  // → { outputs:[path] } | { error } | { cancelled:true }
  ipcMain.handle('videoStudio:export', async (event, job) => {
    const sender = event.sender;
    if (current) return { error: 'An export is already running' };
    cancelled = false;
    const tmpDirs = [];
    try {
      const f = await findFfmpeg();
      if (!f) throw new Error('ffmpeg not found — install it first');
      const src = job && job.src;
      if (!src || !fs.existsSync(src)) throw new Error('Source video not found');
      const segs = (job.segments || []).map(s => ({ start: Number(s.start), end: Number(s.end), name: s.name }))
        .filter(s => s.end - s.start > 0.05);
      if (!segs.length) throw new Error('Nothing to export — every part is switched off');
      const outDir = job.outDir || path.dirname(src);
      await fs.promises.mkdir(outDir, { recursive: true });
      const mode = job.mode === 'precise' ? 'precise' : 'copy';
      const srcExt = path.extname(src).toLowerCase() || '.mp4';
      const vidExt = mode === 'precise' ? '.mp4' : srcExt;
      const stem = path.basename(src, path.extname(src));
      const total = segs.reduce((n, s) => n + (s.end - s.start), 0);
      let doneSec = 0;
      const outputs = [];

      if (job.kind === 'audio') {
        const fmt = AUDIO_FORMATS[job.audioFormat] ? job.audioFormat : 'mp3';
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i], dur = s.end - s.start;
          const base = safeName(s.name || (segs.length > 1 ? `${stem} - audio ${i + 1}` : `${stem} - audio`));
          const out = freePath(outDir, base, '.' + fmt);
          const label = `Audio ${i + 1}/${segs.length}`;
          await ffmpegJob(f.ffmpeg, ['-ss', ts(s.start), '-i', src, '-t', ts(dur), '-vn', '-map', '0:a:0', ...AUDIO_FORMATS[fmt], out], dur,
            fr => sendProgress(sender, (doneSec + fr * dur) / total, label));
          doneSec += dur;
          outputs.push(out);
        }
      } else if (job.kind === 'join') {
        // Cut each kept part to a temp file, then concat them (stream copy) into one file.
        const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'engorg-vstudio-'));
        tmpDirs.push(tmp);
        const parts = [];
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i], dur = s.end - s.start;
          const p = path.join(tmp, `p${i}${vidExt}`);
          const label = `Cutting part ${i + 1}/${segs.length}`;
          await ffmpegJob(f.ffmpeg, cutArgs(src, s.start, dur, p, mode), dur,
            fr => sendProgress(sender, 0.9 * (doneSec + fr * dur) / total, label));
          doneSec += dur;
          parts.push(p);
        }
        const out = freePath(outDir, safeName(job.joinName || `${stem} - edited`), vidExt);
        if (parts.length === 1) {
          await fs.promises.copyFile(parts[0], out);
        } else {
          const list = path.join(tmp, 'list.txt');
          await fs.promises.writeFile(list, parts.map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
          const mp4ish = ['.mp4', '.mov', '.m4v'].includes(vidExt);
          await ffmpegJob(f.ffmpeg, ['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', ...(mp4ish ? ['-movflags', '+faststart'] : []), out], total,
            fr => sendProgress(sender, 0.9 + 0.1 * fr, 'Joining'));
        }
        outputs.push(out);
      } else {
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i], dur = s.end - s.start;
          const base = safeName(s.name || `${stem} - part ${i + 1}`);
          const out = freePath(outDir, base, vidExt);
          const label = `Part ${i + 1}/${segs.length}`;
          await ffmpegJob(f.ffmpeg, cutArgs(src, s.start, dur, out, mode), dur,
            fr => sendProgress(sender, (doneSec + fr * dur) / total, label));
          doneSec += dur;
          outputs.push(out);
        }
      }
      sendProgress(sender, 1, 'Done');
      return { outputs };
    } catch (err) {
      if (cancelled) return { cancelled: true };
      return { error: err.message };
    } finally {
      current = null;
      for (const d of tmpDirs) fs.promises.rm(d, { recursive: true, force: true }).catch(() => {});
    }
  });

  ipcMain.handle('videoStudio:cancel', async () => {
    if (!current) return { ok: false };
    cancelled = true;
    try { current.kill(); } catch (_) {}
    return { ok: true };
  });

  ipcMain.handle('videoStudio:reveal', async (event, filePath) => {
    if (typeof filePath === 'string' && filePath) shell.showItemInFolder(filePath);
    return { ok: true };
  });

  // ---- Photo Studio (miniPaint) — native open/save dialogs; editing runs in its iframe ----
  ipcMain.handle('photoStudio:openImage', async () => {
    const r = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Open an image', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'ico', 'avif', 'json'] }, { name: 'All Files', extensions: ['*'] }],
    });
    if (r.canceled) return [];
    const out = [];
    for (const p of r.filePaths) {
      const buf = await fs.promises.readFile(p);
      out.push({ name: path.basename(p), path: p, bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) });
    }
    return out;
  });

  ipcMain.handle('photoStudio:saveImage', async (event, bytes, defaultName) => {
    try {
      const r = await dialog.showSaveDialog(getMainWindow(), {
        title: 'Save image', defaultPath: defaultName || 'image.png',
        filters: [
          { name: 'PNG', extensions: ['png'] }, { name: 'JPEG', extensions: ['jpg', 'jpeg'] },
          { name: 'WebP', extensions: ['webp'] }, { name: 'miniPaint project', extensions: ['json'] },
        ],
      });
      if (r.canceled || !r.filePath) return { canceled: true };
      await fs.promises.writeFile(r.filePath, Buffer.from(bytes));
      return { path: r.filePath };
    } catch (err) {
      return { error: err.message };
    }
  });
};

// Clip Finder reuses the ffmpeg lookup (yt-dlp needs it to cut out sections).
module.exports.findFfmpeg = findFfmpeg;
