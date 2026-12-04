"""Clip finishing for EngOrg's Clip Finder (free, runs offline on this PC).

Turns a clip into a ready-to-post vertical short:
  1. Transcribe with faster-whisper (word timestamps) -> word-by-word captions (ASS).
  2. Track faces with OpenCV (Haar cascade, ~4 samples/s, scene-cut aware, smoothed)
     and crop a 9:16 window that follows the speaker. With no usable faces, or a
     portrait source, it uses "fit": the whole frame over a blurred copy of itself.
  3. Render: frames go through a pipe to ffmpeg, which adds the original audio and
     burns in the captions + hook title (libass), H.264/AAC 1080x1920.

Usage:  python clip_finish.py <job.json>
job = { src, out, ffmpeg, hook, layout: auto|face|fit|center, captions: bool,
        model: tiny|base|small|medium, words: 3, upper: true, color: "#FFD400",
        position: lower|middle|bottom, hookSeconds: 0 (= whole clip), font: "Arial Black",
        trimSilence: true, maxPause: 0.25, zoom: true, shake: true, flash: false,
        progressBar: true, loudness: true }
Pacing + effects: pauses longer than maxPause are shortened where the audio is really quiet
(plan_keep; laughs/music are kept), on frame boundaries so audio and video stay in sync and the
captions are re-timed (map_time). Loud moments (emphasis_peaks) get a quick zoom punch-in, the
strongest a short shake (and an optional white flash); the framing alternates 1.00/1.06 at every
cut; a progress bar runs along the bottom; audio is levelled to about -14 LUFS (loudnorm).
stdout: one JSON object per line — {"stage", "pct"} progress, then {"done": true, ...}
or {"error": "..."}. Exit code 0 on success.

Also importable for tests: chunk_words(), build_ass(), smooth_track().
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

OUT_W, OUT_H = 1080, 1920
FONT_FILES = {"arial black": "ariblk.ttf", "impact": "impact.ttf", "arial": "arialbd.ttf", "segoe ui": "segoeuib.ttf"}


def emit(**kw):
    print(json.dumps(kw), flush=True)


# ---- captions -----------------------------------------------------------------
def chunk_words(words, max_words=3, max_gap=0.6):
    """Group words into short caption chunks: at most `max_words`, broken at pauses
    longer than `max_gap` seconds and after sentence punctuation."""
    chunks, cur = [], []
    for w in words:
        if cur and (len(cur) >= max_words or w["s"] - cur[-1]["e"] > max_gap or cur[-1]["t"][-1:] in ".?!,;:"):
            chunks.append(cur)
            cur = []
        cur.append(w)
    if cur:
        chunks.append(cur)
    return chunks


def ass_time(t):
    t = max(0.0, t)
    cs = int(round(t * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def ass_inline_color(hexstr):
    h = (hexstr or "#FFD400").lstrip("#")
    if len(h) != 6:
        h = "FFD400"
    r, g, b = h[0:2], h[2:4], h[4:6]
    return f"&H{b}{g}{r}&".upper()


def ass_escape(t):
    return str(t).replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ")


def build_ass(words, hook, opts, duration):
    font = opts.get("font") or "Arial Black"
    hi = ass_inline_color(opts.get("color"))
    upper = opts.get("upper", True)
    cap_v = {"bottom": 260, "middle": 860}.get(opts.get("position"), 520)
    out = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {OUT_W}",
        f"PlayResY: {OUT_H}",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
        "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
        "MarginR, MarginV, Encoding",
        f"Style: Cap,{font},86,&H00FFFFFF,&H00FFFFFF,&H00000000,&H78000000,-1,0,0,0,100,100,0,0,1,7,3,2,70,70,{cap_v},1",
        f"Style: Hook,{font},60,&H00FFFFFF,&H00FFFFFF,&H33000000,&H33000000,-1,0,0,0,100,100,0,0,3,18,0,8,90,90,190,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    hook = (hook or "").strip()
    if hook:
        secs = float(opts.get("hookSeconds") or 0)
        end = duration if secs <= 0 else min(duration, secs)
        out.append(f"Dialogue: 1,{ass_time(0)},{ass_time(end)},Hook,,0,0,0,,{{\\fad(150,250)}}{ass_escape(hook)}")
    if words and opts.get("captions", True):
        chunks = chunk_words(words, max(1, int(opts.get("words") or 3)))
        for ci, ch in enumerate(chunks):
            start, end = ch[0]["s"], ch[-1]["e"]
            nxt = chunks[ci + 1][0]["s"] if ci + 1 < len(chunks) else end + 0.6
            end_ext = max(end, min(nxt, end + 0.5))
            for wi, w in enumerate(ch):
                ws = start if wi == 0 else w["s"]
                we = ch[wi + 1]["s"] if wi + 1 < len(ch) else end_ext
                if we - ws < 0.02:
                    continue
                parts = []
                for k, x in enumerate(ch):
                    raw = x["t"].rstrip(",.;:") or x["t"]  # captions read cleaner without commas/periods
                    txt = ass_escape(raw.upper() if upper else raw)
                    if k == wi:
                        parts.append(f"{{\\c{hi}\\fscx112\\fscy112}}{txt}{{\\c&HFFFFFF&\\fscx100\\fscy100}}")
                    else:
                        parts.append(txt)
                pop = "{\\fscx88\\fscy88\\t(0,90,\\fscx100\\fscy100)}" if wi == 0 else ""
                out.append(f"Dialogue: 0,{ass_time(ws)},{ass_time(we)},Cap,,0,0,0,,{pop}{' '.join(parts)}")
    return "\n".join(out) + "\n"


def load_audio(np, ffmpeg, src):
    """16 kHz mono float32 via our ffmpeg. faster-whisper's own reader (PyAV) breaks across
    PyAV versions (`metadata_errors` was removed), so it never gets a file path."""
    r = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-i", src, "-vn", "-ac", "1", "-ar", "16000",
                        "-f", "f32le", "-"], capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode != 0:
        return None
    return np.frombuffer(r.stdout, dtype=np.float32).copy()


def transcribe(audio, model_name):
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
    from faster_whisper import WhisperModel
    if audio is None or not len(audio):
        return []
    emit(stage="Loading the speech model (first time downloads it)", pct=4)
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    emit(stage="Transcribing", pct=6)
    segments, info = model.transcribe(audio, word_timestamps=True, vad_filter=True, beam_size=1)
    dur = float(info.duration or 1)
    words = []
    for seg in segments:
        for w in seg.words or []:
            t = (w.word or "").strip()
            if t:
                words.append({"s": float(w.start), "e": float(w.end), "t": t})
        emit(stage="Transcribing", pct=6 + 30 * min(1.0, float(seg.end) / dur))
    return words


# ---- pacing: cut dead air -----------------------------------------------------------
def energy(np, mono, sr, hop_s=0.02):
    hop = max(1, int(sr * hop_s))
    n = len(mono) // hop
    if n <= 0:
        return np.zeros(0)
    return np.sqrt(np.mean(mono[:n * hop].reshape(n, hop) ** 2, axis=1))


def plan_keep(np, words, mono, sr, dur, max_pause=0.25):
    """Segments [(s, e)] of the source to keep. A pause longer than `max_pause` is shortened to
    `max_pause` (half kept on each side) — but only where the audio really is quiet, so laughs,
    music and reactions between words are never cut. Leading/trailing silence is trimmed to
    0.15 s. Returns [(0, dur)] when there's nothing to cut."""
    if mono is None or not len(mono) or dur <= 0:
        return [(0.0, dur)]
    e = energy(np, mono, sr)
    hop = 0.02
    loud = float(np.percentile(e, 95)) if len(e) else 0.0
    quiet = e < max(0.06 * loud, 0.004)

    def quiet_frac(a, b):
        i, j = int(a / hop), max(int(a / hop) + 1, int(b / hop))
        seg = quiet[i:j]
        return float(seg.mean()) if len(seg) else 0.0

    gaps = []
    if words:
        if words[0]["s"] > 0.3:
            gaps.append((0.0, words[0]["s"], "lead"))
        for a, b in zip(words, words[1:]):
            if b["s"] - a["e"] > max_pause + 0.1:
                gaps.append((a["e"], b["s"], "mid"))
        if dur - words[-1]["e"] > 0.4:
            gaps.append((words[-1]["e"], dur, "tail"))
    else:  # no transcript: runs of quiet audio
        run = None
        for k, q in enumerate(list(quiet) + [False]):
            if q and run is None:
                run = k
            elif not q and run is not None:
                a, b = run * hop, k * hop
                if b - a > max_pause + 0.15:
                    gaps.append((a, min(b, dur), "lead" if a <= 0 else "tail" if b >= dur - hop else "mid"))
                run = None
    cuts = []
    for a, b, kind in gaps:
        if quiet_frac(a, b) < 0.8:
            continue  # something's happening in there (laughing, music): keep it
        if kind == "lead":
            cuts.append((0.0, max(0.0, b - 0.15)))
        elif kind == "tail":
            cuts.append((min(dur, a + 0.15), dur))
        else:
            cuts.append((a + max_pause / 2, b - max_pause / 2))
    keep, t = [], 0.0
    for a, b in sorted(cuts):
        if a - t > 0.08:
            keep.append((t, a))
        t = max(t, b)
    if dur - t > 0.08:
        keep.append((t, dur))
    return keep or [(0.0, dur)]


def frame_ranges(keep, fps, n_frames):
    """Kept segments as frame ranges [a, b), so video and audio are cut on the same frames."""
    out = []
    for s, e in keep:
        a, b = int(round(s * fps)), min(n_frames, int(round(e * fps)))
        if b > a:
            if out and a <= out[-1][1]:
                out[-1] = (out[-1][0], max(out[-1][1], b))
            else:
                out.append((a, b))
    return out


def map_time(t, ranges, fps):
    """Source time → output time after the cuts (times inside a cut snap to the next kept frame)."""
    acc = 0
    for a, b in ranges:
        if t * fps < a:
            return acc / fps
        if t * fps < b:
            return (acc + t * fps - a) / fps
        acc += b - a
    return acc / fps


# ---- emphasis: zoom punch-ins + shake ----------------------------------------------------
def emphasis_peaks(np, mono, sr, max_count):
    """Loud moments (laughs, yells, big lines) in output time: 100 ms RMS, robust z ≥ 2.5,
    local maxima ≥ 2.5 s apart, at most `max_count`. Returns [(t, z)], strongest first."""
    e = energy(np, mono, sr, 0.1)
    if len(e) < 20:
        return []
    sm = np.convolve(e, np.ones(3) / 3, mode="same")
    med = float(np.median(sm))
    mad = float(np.median(np.abs(sm - med))) * 1.4826 or 1e-6
    z = (sm - med) / mad
    cand = [i for i in range(1, len(z) - 1) if z[i] >= 2.5 and z[i] >= z[i - 1] and z[i] >= z[i + 1]]
    cand.sort(key=lambda i: -z[i])
    picked = []
    for i in cand:
        if len(picked) >= max_count:
            break
        if all(abs(i - j) * 0.1 >= 2.5 for j in picked):
            picked.append(i)
    return [(i * 0.1, float(z[i])) for i in picked]


def ease(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def punch_amount(t, peaks):
    """0..1 punch-in envelope: fast in (0.12 s before the peak), hold 0.5 s, ease out 0.5 s."""
    best = 0.0
    for p, _z in peaks:
        dt = t - p
        if dt < -0.12 or dt > 1.0:
            continue
        k = ease((dt + 0.12) / 0.12) if dt < 0 else 1.0 if dt < 0.5 else 1 - ease((dt - 0.5) / 0.5)
        best = max(best, k)
    return best


def shake_offset(t, peaks, amp=9.0):
    """A short decaying shake after the strongest peaks (z ≥ 4)."""
    import math
    dx = dy = 0.0
    for p, z in peaks:
        dt = t - p
        if z < 4 or dt < 0 or dt > 0.35:
            continue
        a = amp * (1 - dt / 0.35)
        dx += a * math.sin(2 * math.pi * 13 * dt)
        dy += a * math.cos(2 * math.pi * 17 * dt)
    return dx, dy


def write_wav(np, path, stereo, sr):
    import wave
    pcm = (np.clip(stereo, -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(stereo.shape[1] if stereo.ndim == 2 else 1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def load_audio_hq(np, ffmpeg, src, sr=48000):
    r = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-i", src, "-vn", "-ac", "2", "-ar", str(sr),
                        "-f", "f32le", "-"], capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode != 0 or not r.stdout:
        return None
    a = np.frombuffer(r.stdout, dtype=np.float32)
    return a[: len(a) // 2 * 2].reshape(-1, 2).copy()


def cut_audio(np, stereo, sr, ranges, fps):
    """Concatenate the kept frame ranges' audio with 5 ms fades at every join (no clicks)."""
    parts, fade = [], int(sr * 0.005)
    for a, b in ranges:
        seg = stereo[int(round(a * sr / fps)): int(round(b * sr / fps))].copy()
        if len(seg) > 2 * fade and len(ranges) > 1:
            ramp = np.linspace(0, 1, fade, dtype=np.float32)
            if seg.ndim == 2:
                ramp = ramp[:, None]
            seg[:fade] *= ramp
            seg[-fade:] *= ramp[::-1]
        parts.append(seg)
    return np.concatenate(parts) if parts else stereo[:0]


# ---- face tracking ------------------------------------------------------------
def analyze_faces(cv2, src, fps, n_frames, w, h):
    if not hasattr(cv2, "CascadeClassifier"):  # OpenCV 5 dropped it; "auto" then falls back to fit
        return [], 0
    cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    cap = cv2.VideoCapture(src)
    step = max(1, int(round(fps / 4)))
    scale = 480.0 / w if w > 480 else 1.0
    sw, sh = int(w * scale), int(h * scale)
    samples, prev_hist, idx = [], None, 0
    while True:
        if not cap.grab():
            break
        if idx % step == 0:
            ok, frame = cap.retrieve()
            if not ok:
                break
            gray = cv2.cvtColor(cv2.resize(frame, (sw, sh)), cv2.COLOR_BGR2GRAY)
            hist = cv2.calcHist([gray], [0], None, [32], [0, 256])
            cv2.normalize(hist, hist)
            cut = prev_hist is not None and cv2.compareHist(prev_hist, hist, cv2.HISTCMP_BHATTACHARYYA) > 0.35
            prev_hist = hist
            found = cascade.detectMultiScale(cv2.equalizeHist(gray), scaleFactor=1.1, minNeighbors=6,
                                             minSize=(max(20, sh // 12), max(20, sh // 12)))
            faces = [((x + fw / 2.0) / scale, fw / scale) for (x, y, fw, fh) in found]
            samples.append((idx, faces, cut))
            if len(samples) % 8 == 0:
                emit(stage="Finding faces", pct=38 + 22 * idx / max(1, n_frames))
        idx += 1
    cap.release()
    return samples, idx


def pick_centers(samples):
    """One face x-centre per sample (None when no face): the largest face, but stick with
    the one nearest the previous pick while it stays at least 60% of the largest."""
    out, last = [], None
    for idx, faces, cut in samples:
        if cut:
            last = None
        if faces:
            biggest = max(faces, key=lambda f: f[1])
            pick = biggest
            if last is not None:
                near = min(faces, key=lambda f: abs(f[0] - last))
                if near[1] >= 0.6 * biggest[1]:
                    pick = near
            last = pick[0]
            out.append((idx, pick[0], cut))
        else:
            out.append((idx, None, cut))
    return out


def smooth_track(np, picks, n_frames, w, cw):
    """Per-frame crop left edge. Scenes (split at cuts) are filled, median-filtered and
    smoothed both ways (no lag); the crop jumps at cuts instead of sliding."""
    half, maxx = cw / 2.0, max(0.0, w - cw)
    xs = np.full(n_frames, maxx / 2.0)
    if not picks:
        return xs
    seg_starts = [i for i, p in enumerate(picks) if i == 0 or p[2]]
    seg_starts.append(len(picks))
    for a, b in zip(seg_starts[:-1], seg_starts[1:]):
        seg = picks[a:b]
        known = [c for _, c, _ in seg if c is not None]
        if not known:
            vals = [w / 2.0] * len(seg)
        else:
            vals, prev = [], None
            first = known[0]
            for _, c, _ in seg:
                prev = c if c is not None else (prev if prev is not None else first)
                vals.append(prev)
        arr = np.array(vals, dtype=float)
        if len(arr) >= 5:
            pad = np.pad(arr, 2, mode="edge")
            arr = np.array([np.median(pad[i:i + 5]) for i in range(len(arr))])
        alpha = 0.3
        fwd = arr.copy()
        for i in range(1, len(fwd)):
            fwd[i] = fwd[i - 1] + alpha * (arr[i] - fwd[i - 1])
        bwd = fwd.copy()
        for i in range(len(bwd) - 2, -1, -1):
            bwd[i] = bwd[i + 1] + alpha * (fwd[i] - bwd[i + 1])
        left = np.clip(bwd - half, 0, maxx)
        f0 = seg[0][0]
        f1 = picks[b][0] if b < len(picks) else n_frames
        frames = np.arange(f0, f1)
        sample_frames = np.array([p[0] for p in seg], dtype=float)
        xs[f0:f1] = np.interp(frames, sample_frames, left)
    return xs


# ---- render -------------------------------------------------------------------
def fit_frame(cv2, np, frame):
    h, w = frame.shape[:2]
    s = max(OUT_W / w, OUT_H / h)
    bw, bh = int(w * s + 0.5), int(h * s + 0.5)
    small = cv2.resize(frame, (max(1, bw // 10), max(1, bh // 10)), interpolation=cv2.INTER_AREA)
    small = cv2.GaussianBlur(small, (0, 0), 6)
    bg = cv2.resize(small, (bw, bh), interpolation=cv2.INTER_LINEAR)
    x0, y0 = (bw - OUT_W) // 2, (bh - OUT_H) // 2
    bg = (bg[y0:y0 + OUT_H, x0:x0 + OUT_W].astype(np.float32) * 0.55).astype(np.uint8)
    fs = OUT_W / w
    fw, fh = OUT_W, min(OUT_H, int(h * fs + 0.5))
    fg = cv2.resize(frame, (fw, fh), interpolation=cv2.INTER_AREA)
    y = max(0, min(OUT_H - fh, int(OUT_H * 0.44 - fh / 2)))
    bg[y:y + fh, 0:fw] = fg
    return bg


def main():
    with open(sys.argv[1], encoding="utf-8-sig") as f:  # -sig: tolerate a BOM
        job = json.load(f)
    try:
        import numpy as np
        import cv2
    except ImportError as e:
        emit(error="missing-deps: " + str(e))
        return 2
    src, out, ffmpeg = job["src"], job["out"], job["ffmpeg"]
    tmp = tempfile.mkdtemp(prefix="engorg-finish-")
    try:
        return finish(job, np, cv2, src, out, ffmpeg, tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def readable(cv2, path):
    cap = cv2.VideoCapture(path)
    ok = cap.isOpened() and cap.read()[0]
    cap.release()
    return ok


def finish(job, np, cv2, src, out, ffmpeg, tmp):
    # Frames come from `vsrc`; audio always from the original. OpenCV can't decode some codecs
    # (AV1 especially), so those get a quick H.264 copy first.
    vsrc = src
    if not readable(cv2, src):
        emit(stage="Converting the video", pct=1)
        vsrc = os.path.join(tmp, "frames.mp4")
        r = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", src, "-map", "0:v:0", "-an",
                            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", vsrc],
                           capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if r.returncode != 0 or not readable(cv2, vsrc):
            emit(error="Couldn't read the video.")
            return 1
    cap = cv2.VideoCapture(vsrc)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    if fps <= 1 or fps > 240:
        fps = 30.0
    n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    cap.release()
    duration = n_frames / fps if n_frames else 0

    emit(stage="Reading the audio", pct=2)
    mono = load_audio(np, ffmpeg, src)          # 16 kHz mono: speech, pacing and emphasis analysis
    stereo = load_audio_hq(np, ffmpeg, src)     # 48 kHz stereo: what ends up in the video
    if not duration and mono is not None:
        duration = len(mono) / 16000.0

    words = []
    if job.get("captions", True):
        try:
            words = transcribe(mono, job.get("model") or "small")
        except ImportError:
            emit(error="missing-deps: faster_whisper")
            return 2

    layout = job.get("layout") or "auto"
    landscape = w / max(1, h) > 0.9
    if not landscape:
        layout = "fit"
    cw = int(round(h * 9 / 16)) // 2 * 2
    xs = None
    if layout in ("auto", "face"):
        emit(stage="Finding faces", pct=38)
        samples, counted = analyze_faces(cv2, vsrc, fps, n_frames or 1, w, h)
        n_frames = max(n_frames, counted)
        picks = pick_centers(samples)
        seen = sum(1 for p in picks if p[1] is not None)
        if layout == "auto" and (not picks or seen < 0.4 * len(picks)):
            layout = "fit"
        else:
            layout = "face"
            xs = smooth_track(np, picks, n_frames, w, cw)
    total_frames = n_frames or int(duration * fps) + 1
    if layout == "center":
        xs = np.full(max(1, total_frames), max(0, (w - cw) / 2.0))

    # Pacing: shorten dead air, on frame boundaries so picture and sound stay in sync.
    trim = bool(job.get("trimSilence", True)) and mono is not None
    keep = plan_keep(np, words, mono, 16000, duration, float(job.get("maxPause") or 0.25)) if trim else [(0.0, duration)]
    ranges = frame_ranges(keep, fps, total_frames) or [(0, total_frames)]
    out_frames = sum(b - a for a, b in ranges)
    out_dur = out_frames / fps
    cut = ranges != [(0, total_frames)]
    if cut and words:
        words = [{**x, "s": map_time(x["s"], ranges, fps), "e": map_time(x["e"], ranges, fps)} for x in words]
        words = [x for x in words if x["e"] - x["s"] > 0.01]

    # Emphasis: loud moments in the finished timeline drive punch-ins, shake and flashes.
    zoom_on, shake_on, flash_on = job.get("zoom", True), job.get("shake", True), job.get("flash", False)
    peaks = []
    if mono is not None and (zoom_on or shake_on or flash_on):
        mono_out = cut_audio(np, mono, 16000, ranges, fps) if cut else mono
        peaks = emphasis_peaks(np, mono_out, 16000, max(1, int(out_dur / 5)))
    bar_on = job.get("progressBar", True)
    hexc = (job.get("color") or "#FFD400").lstrip("#")
    bar_bgr = (int(hexc[4:6], 16), int(hexc[2:4], 16), int(hexc[0:2], 16)) if len(hexc) == 6 else (0, 212, 255)
    cy = OUT_H * (0.44 if layout == "fit" else 0.40)

    errlog = None
    try:
        vf = None
        if (words and job.get("captions", True)) or (job.get("hook") or "").strip():
            with open(os.path.join(tmp, "subs.ass"), "w", encoding="utf-8") as f:
                f.write(build_ass(words, job.get("hook"), job, out_dur or 60))
            fonts = os.path.join(tmp, "fonts")
            os.makedirs(fonts, exist_ok=True)
            ff = FONT_FILES.get((job.get("font") or "Arial Black").lower())
            win_fonts = os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts")
            if ff and os.path.isfile(os.path.join(win_fonts, ff)):
                shutil.copy(os.path.join(win_fonts, ff), fonts)
            vf = "ass=subs.ass:fontsdir=fonts"
        cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
               "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{OUT_W}x{OUT_H}", "-r", f"{fps:.6f}", "-i", "-"]
        if stereo is not None and len(stereo):
            write_wav(np, os.path.join(tmp, "audio.wav"), cut_audio(np, stereo, 48000, ranges, fps) if cut else stereo, 48000)
            cmd += ["-i", "audio.wav", "-map", "0:v:0", "-map", "1:a:0"]
        else:
            cmd += ["-map", "0:v:0"]
        if vf:
            cmd += ["-vf", vf]
        if stereo is not None and job.get("loudness", True):
            cmd += ["-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "48000"]   # YouTube plays back at about -14 LUFS
        cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", out]
        errlog = open(os.path.join(tmp, "ffmpeg.log"), "w+", encoding="utf-8", errors="replace")
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=errlog, cwd=tmp,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        cap = cv2.VideoCapture(vsrc)
        i = j = ri = 0
        white = None
        try:
            while ri < len(ranges):
                ok, frame = cap.read()
                if not ok:
                    break
                while ri < len(ranges) and i >= ranges[ri][1]:
                    ri += 1
                if ri >= len(ranges):
                    break
                if i < ranges[ri][0]:
                    i += 1
                    continue
                if layout == "fit":
                    img = fit_frame(cv2, np, frame)
                else:
                    x0 = int(xs[min(i, len(xs) - 1)])
                    img = cv2.resize(frame[:, x0:x0 + cw], (OUT_W, OUT_H), interpolation=cv2.INTER_LINEAR)
                t = j / fps
                z = 1.0
                if zoom_on:
                    if cut and ri % 2 == 1:
                        z *= 1.06            # alternate framing at every cut hides the jump
                    z *= 1 + 0.14 * punch_amount(t, peaks)
                dx, dy = shake_offset(t, peaks) if shake_on else (0.0, 0.0)
                if dx or dy:
                    z = max(z, 1.05)         # zoomed in a touch so the shake never shows an edge
                if z > 1.001 or dx or dy:
                    M = np.float32([[z, 0, (1 - z) * OUT_W / 2 + dx], [0, z, (1 - z) * cy + dy]])
                    img = cv2.warpAffine(img, M, (OUT_W, OUT_H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
                if flash_on:
                    a = max([0.35 * (1 - (t - p) / 0.12) for p, zz in peaks if zz >= 3 and 0 <= t - p < 0.12] or [0])
                    if a > 0:
                        if white is None:
                            white = np.full_like(img, 255)
                        img = cv2.addWeighted(img, 1 - a, white, a, 0)
                if bar_on:
                    frac = j / max(1, out_frames - 1)
                    band = img[OUT_H - 12:OUT_H]
                    band[:] = (band * 0.35).astype(np.uint8)
                    band[:, :int(OUT_W * frac)] = bar_bgr
                proc.stdin.write(img.tobytes())
                if j % 15 == 0:
                    emit(stage="Rendering", pct=60 + 39 * min(1.0, j / max(1, out_frames)))
                i += 1
                j += 1
        except BrokenPipeError:
            pass
        finally:
            cap.release()
            try:
                proc.stdin.close()
            except Exception:
                pass
        code = proc.wait()
        if code != 0:
            errlog.seek(0)
            tail = [l.strip() for l in errlog.read().splitlines() if l.strip()]
            emit(error="ffmpeg: " + (tail[-1] if tail else f"exit {code}"))
            return 1
        emit(done=True, out=out, layout=layout, words=len(words), trimmed=round(duration - out_dur, 2),
             cuts=len(ranges) - 1, punches=len(peaks))
        return 0
    finally:
        if errlog:
            errlog.close()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # report anything unexpected as one line the app can show
        emit(error=f"{type(e).__name__}: {e}")
        sys.exit(1)
