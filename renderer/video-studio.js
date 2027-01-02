// Video Studio utility — split a video into parts, trim the ends, cut out the middle
// (join the kept parts) or pull the audio, all through ffmpeg in main
// (window.api.videoStudio.* → ipc/video-studio.js).
//
// Model: `segs` is an ordered, gap-free list [{ start, end, keep, name }] covering
// 0..duration. A cut splits the segment under it; removing a cut merges two neighbours;
// dragging a cut moves the shared boundary. "Trim start/end" = cut + switch the outer
// part off. Export sends the kept segments to main as separate files, one joined file,
// or audio only. Playback skips switched-off parts (optional), so a trim previews as-is.
//
// The source plays in a <video> from its file:// URL. Codecs Chromium can't decode
// (some HEVC/ProRes) fall back to ffmpeg still frames at the scrub position. A
// filmstrip of ffmpeg thumbnails backs the timeline. "Frame → Photo Studio" hands the
// current frame to photoStudio.openImageBytes(). Desktop-only utility.

const videoStudio = (() => {
  const STRIP_THUMBS = 14;
  let root = null;
  let mounted = false;
  let active = false;
  let ffmpeg = null;          // { ok, path, version } from videoStudio:status
  let info = null;            // probe result
  let segs = [];
  let playable = true;
  let busy = false;
  let outDir = null;
  let results = [];
  let stripToken = 0;
  let fallbackTimer = null;
  let fallbackUrl = null;
  let raf = 0;
  let drag = null;            // { idx } while dragging a cut handle
  let lastSkipAt = -1;

  const $ = (sel) => root && root.querySelector(sel);
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  const prefs = () => (dataManager.settings.videoStudio || {});
  const savePrefs = (patch) => dataManager.updateSettings({ videoStudio: { ...prefs(), ...patch } });

  function fmtTime(sec, ms = true) {
    sec = Math.max(0, Number(sec) || 0);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const ss = ms ? s.toFixed(2).padStart(5, '0') : String(Math.floor(s)).padStart(2, '0');
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + ss;
  }
  // "1:02:03.5", "12:30", "90", "90.5" → seconds (null if unparseable)
  function parseTime(str) {
    const parts = String(str || '').trim().split(':').map(p => p.trim());
    if (!parts.length || parts.some(p => p === '' || isNaN(Number(p)))) return null;
    return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  }
  function fmtBytes(n) {
    if (!n) return '';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }
  const dur = () => (info && info.duration) || 0;
  const video = () => $('#vst-video');
  function now() {
    const v = video();
    return playable && v ? v.currentTime : (root && Number(root.dataset.t)) || 0;
  }

  // ---- mount / skeleton -------------------------------------------------------
  function mount(container) {
    if (mounted && root === container) return;
    root = container;
    mounted = true;
    root.innerHTML = `
      <div class="vst">
        <div id="vst-ffmpeg" class="vst-banner hidden"></div>
        <div id="vst-empty" class="vst-empty">
          <div class="vst-drop" id="vst-drop">
            <div class="vst-drop-icon">🎬</div>
            <div class="vst-drop-title">Drop a video here</div>
            <div class="vst-drop-sub">or</div>
            <button class="kicad-btn kicad-btn-start" id="vst-open">Open video…</button>
            <div class="vst-drop-hint">Split it into parts, trim the ends, cut out the middle, or save just the audio.</div>
          </div>
        </div>
        <div id="vst-editor" class="vst-editor hidden">
          <div class="vst-filebar">
            <span class="vst-file-name" id="vst-file-name"></span>
            <span class="vst-file-meta" id="vst-file-meta"></span>
            <span class="vst-spacer"></span>
            <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-frame" title="Open the current frame in Photo Studio">📸 Frame → Photo Studio</button>
            <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-open2">Open another…</button>
          </div>
          <div class="vst-stage">
            <video id="vst-video" class="vst-video" preload="auto"></video>
            <img id="vst-still" class="vst-video hidden" alt="">
            <div id="vst-stage-note" class="vst-stage-note hidden"></div>
          </div>
          <div class="vst-controls">
            <button class="vst-ctl" id="vst-play" title="Play / pause (Space)">▶</button>
            <span class="vst-time"><input id="vst-time" class="vst-time-in" spellcheck="false" title="Type a time and press Enter to jump"> / <span id="vst-dur"></span></span>
            <span class="vst-sep"></span>
            <button class="kicad-btn kicad-btn-start vst-sm" id="vst-split" title="Split at the playhead (S)">✂ Split here</button>
            <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-half" title="Split into two equal halves">½ Split in half</button>
            <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-in" title="Drop everything before the playhead (I)">⇤ Trim start</button>
            <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-out" title="Drop everything after the playhead (O)">Trim end ⇥</button>
            <span class="vst-spacer"></span>
            <label class="vst-chk" title="While playing, jump over parts that are switched off"><input type="checkbox" id="vst-skip"> Skip removed parts</label>
            <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-reset" title="Remove every cut">Reset</button>
          </div>
          <div class="vst-timeline" id="vst-timeline" title="Click to seek · double-click to split · drag a cut to move it">
            <div class="vst-strip" id="vst-strip"></div>
            <div class="vst-segs" id="vst-segs"></div>
            <div class="vst-cuts" id="vst-cuts"></div>
            <div class="vst-playhead" id="vst-playhead"></div>
          </div>
          <div class="vst-ruler" id="vst-ruler"></div>
          <div class="vst-bottom">
            <div class="vst-parts">
              <div class="vst-h">Parts <span class="vst-muted" id="vst-parts-sum"></span></div>
              <div class="vst-list" id="vst-list"></div>
            </div>
            <div class="vst-export">
              <div class="vst-h">Export</div>
              <label class="vst-row">Cut mode
                <select id="vst-mode" class="kicad-input vst-select">
                  <option value="copy">Fast, lossless (cuts snap to keyframes)</option>
                  <option value="precise">Precise, re-encode (frame-exact, slower)</option>
                </select>
              </label>
              <div class="vst-row">Save to
                <span class="vst-dir" id="vst-dir"></span>
                <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-dir-btn">Change…</button>
              </div>
              <div class="vst-actions">
                <button class="kicad-btn kicad-btn-start" id="vst-exp-parts">Save parts as separate videos</button>
                <button class="kicad-btn kicad-btn-outline" id="vst-exp-join" title="Glue the kept parts back together, so removed sections are cut out">Join kept parts into one</button>
                <span class="vst-audio">
                  <button class="kicad-btn kicad-btn-outline" id="vst-exp-audio">Audio only</button>
                  <select id="vst-afmt" class="kicad-input vst-select vst-afmt"><option>mp3</option><option>m4a</option><option>wav</option></select>
                </span>
              </div>
              <div class="vst-progress hidden" id="vst-progress">
                <div class="vst-bar"><div class="vst-bar-fill" id="vst-bar-fill"></div></div>
                <span class="vst-prog-label" id="vst-prog-label"></span>
                <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-cancel">Cancel</button>
              </div>
              <div class="vst-status" id="vst-status"></div>
              <div class="vst-results" id="vst-results"></div>
            </div>
          </div>
        </div>
      </div>`;
    bind();
  }

  function bind() {
    $('#vst-open').addEventListener('click', pickVideo);
    $('#vst-open2').addEventListener('click', pickVideo);
    const drop = $('#vst-drop');
    const pane = root;
    pane.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); drop.classList.add('over'); } });
    pane.addEventListener('dragleave', (e) => { if (e.target === drop || !pane.contains(e.relatedTarget)) drop.classList.remove('over'); });
    pane.addEventListener('drop', (e) => {
      drop.classList.remove('over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      const p = window.api.videoStudio.pathForFile(f);
      if (p) load(p);
    });

    const v = video();
    v.addEventListener('loadedmetadata', () => { playable = true; showStage(); });
    v.addEventListener('error', () => { playable = false; showStage(); updatePlayhead(); });
    v.addEventListener('play', () => { $('#vst-play').textContent = '⏸'; loop(); });
    v.addEventListener('pause', () => { $('#vst-play').textContent = '▶'; cancelAnimationFrame(raf); updatePlayhead(); });
    v.addEventListener('seeked', updatePlayhead);
    v.addEventListener('click', togglePlay);

    $('#vst-play').addEventListener('click', togglePlay);
    $('#vst-split').addEventListener('click', () => splitAt(now()));
    $('#vst-half').addEventListener('click', () => splitAt(dur() / 2));
    $('#vst-in').addEventListener('click', () => trim('start'));
    $('#vst-out').addEventListener('click', () => trim('end'));
    $('#vst-reset').addEventListener('click', () => { resetSegs(); renderTimeline(); });
    $('#vst-frame').addEventListener('click', frameToPhoto);

    const timeIn = $('#vst-time');
    timeIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const t = parseTime(timeIn.value); if (t != null) seek(t); timeIn.blur(); }
      if (e.key === 'Escape') timeIn.blur();
    });
    timeIn.addEventListener('blur', updatePlayhead);

    const skip = $('#vst-skip');
    skip.checked = prefs().skipRemoved !== false;
    skip.addEventListener('change', () => savePrefs({ skipRemoved: skip.checked }));

    const mode = $('#vst-mode');
    mode.value = prefs().mode === 'precise' ? 'precise' : 'copy';
    mode.addEventListener('change', () => savePrefs({ mode: mode.value }));
    const afmt = $('#vst-afmt');
    afmt.value = ['mp3', 'm4a', 'wav'].includes(prefs().audioFormat) ? prefs().audioFormat : 'mp3';
    afmt.addEventListener('change', () => savePrefs({ audioFormat: afmt.value }));

    $('#vst-dir-btn').addEventListener('click', async () => {
      const d = await window.api.videoStudio.chooseDir(outDir || (info && info.dir));
      if (d) { outDir = d; renderDir(); }
    });
    $('#vst-exp-parts').addEventListener('click', () => doExport('parts'));
    $('#vst-exp-join').addEventListener('click', () => doExport('join'));
    $('#vst-exp-audio').addEventListener('click', () => doExport('audio'));
    $('#vst-cancel').addEventListener('click', () => window.api.videoStudio.cancel());

    bindTimeline();
    window.api.videoStudio.onProgress((d) => {
      const fill = $('#vst-bar-fill'), lab = $('#vst-prog-label');
      if (fill) fill.style.width = Math.round((d.pct || 0) * 100) + '%';
      if (lab) lab.textContent = `${d.label || ''} · ${Math.round((d.pct || 0) * 100)}%`;
    });
    document.addEventListener('keydown', onKey);
    new ResizeObserver(() => { if (info) renderTimeline(); }).observe($('#vst-timeline'));
  }

  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');

  // ---- ffmpeg availability ------------------------------------------------------
  async function checkFfmpeg(force) {
    ffmpeg = await window.api.videoStudio.status(force);
    const b = $('#vst-ffmpeg');
    if (!b) return;
    if (ffmpeg && ffmpeg.ok) { b.classList.add('hidden'); b.innerHTML = ''; return; }
    b.classList.remove('hidden');
    b.innerHTML = `
      <div><b>ffmpeg isn't installed.</b> Video Studio uses it to cut and export (free, open source).
      Click Install to open a terminal running <code>winget install Gyan.FFmpeg</code>, then Re-check.</div>
      <div class="vst-banner-btns">
        <button class="kicad-btn kicad-btn-start vst-sm" id="vst-ff-install">Install ffmpeg</button>
        <button class="kicad-btn kicad-btn-outline vst-sm" id="vst-ff-recheck">Re-check</button>
      </div>`;
    b.querySelector('#vst-ff-install').addEventListener('click', async () => {
      const r = await window.api.videoStudio.installFfmpeg();
      if (r && r.error) setStatus(r.error, 'err');
    });
    b.querySelector('#vst-ff-recheck').addEventListener('click', async () => {
      await checkFfmpeg(true);
      if (ffmpeg && ffmpeg.ok && info) load(info.path);
    });
  }

  // ---- loading ---------------------------------------------------------------------
  async function pickVideo() {
    const p = await window.api.videoStudio.selectVideo();
    if (p) load(p);
  }

  async function load(filePath) {
    if (busy) return;
    setStatus('Reading video…');
    const r = await window.api.videoStudio.probe(filePath);
    if (!r || r.error) { setStatus('Could not read that file: ' + ((r && r.error) || 'unknown error'), 'err'); return; }
    info = r;
    results = [];
    outDir = info.dir;
    playable = true;
    root.dataset.t = '0';
    $('#vst-empty').classList.add('hidden');
    $('#vst-editor').classList.remove('hidden');
    $('#vst-file-name').textContent = info.name;
    $('#vst-file-name').title = info.path;
    const bits = [];
    if (info.width) bits.push(`${info.width}×${info.height}`);
    if (info.fps) bits.push(`${info.fps} fps`);
    if (info.vcodec) bits.push(info.vcodec.toUpperCase());
    if (!info.hasAudio && !info.noFfmpeg) bits.push('no audio');
    bits.push(fmtBytes(info.size));
    $('#vst-file-meta').textContent = bits.join(' · ');
    $('#vst-exp-audio').disabled = !info.hasAudio;

    const v = video();
    v.src = info.url;
    v.load();
    resetSegs();
    renderDir();
    renderResults();
    setStatus(info.noFfmpeg ? 'Install ffmpeg to see the length and export parts.' : '');
    if (!dur()) {
      // No ffprobe: take the duration from the player once it knows.
      v.addEventListener('loadedmetadata', function once() {
        v.removeEventListener('loadedmetadata', once);
        if (!info.duration && isFinite(v.duration)) { info.duration = v.duration; resetSegs(); renderTimeline(); }
      });
    }
    $('#vst-dur').textContent = fmtTime(dur());
    renderTimeline();
    buildStrip();
  }

  function resetSegs() {
    segs = dur() ? [{ start: 0, end: dur(), keep: true, name: '' }] : [];
  }

  function showStage() {
    const v = video(), img = $('#vst-still'), note = $('#vst-stage-note');
    v.classList.toggle('hidden', !playable);
    img.classList.toggle('hidden', playable);
    note.classList.toggle('hidden', playable);
    $('#vst-play').disabled = !playable;
    if (!playable) {
      note.textContent = `This app can't play ${info && info.vcodec ? info.vcodec.toUpperCase() : 'this format'} directly, so you see still frames while scrubbing. Cutting and exporting still work.`;
      requestStill();
    }
  }

  // Fallback preview for undecodable codecs: one ffmpeg frame per (debounced) scrub.
  function requestStill() {
    if (playable || !info || !ffmpeg || !ffmpeg.ok) return;
    clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(async () => {
      const r = await window.api.videoStudio.frame(info.path, now(), 960);
      if (!r || !r.bytes) return;
      if (fallbackUrl) URL.revokeObjectURL(fallbackUrl);
      fallbackUrl = URL.createObjectURL(new Blob([r.bytes], { type: 'image/jpeg' }));
      $('#vst-still').src = fallbackUrl;
    }, 120);
  }

  async function buildStrip() {
    const strip = $('#vst-strip');
    strip.innerHTML = '';
    if (!info || !dur() || !ffmpeg || !ffmpeg.ok) return;
    const token = ++stripToken;
    const forPath = info.path;
    for (let i = 0; i < STRIP_THUMBS; i++) {
      const cell = document.createElement('div');
      cell.className = 'vst-thumb';
      strip.appendChild(cell);
    }
    for (let i = 0; i < STRIP_THUMBS; i++) {
      if (token !== stripToken || !info || info.path !== forPath) return;
      const t = (dur() * (i + 0.5)) / STRIP_THUMBS;
      const r = await window.api.videoStudio.frame(forPath, t, 200);
      if (token !== stripToken) return;
      if (r && r.bytes) {
        const url = URL.createObjectURL(new Blob([r.bytes], { type: 'image/jpeg' }));
        const cell = strip.children[i];
        if (cell) cell.style.backgroundImage = `url("${url}")`;
      }
    }
  }

  // ---- playback ------------------------------------------------------------------------
  function togglePlay() {
    const v = video();
    if (!playable || !v) return;
    if (v.paused) {
      // Starting inside a removed part with skipping on: start at the next kept part.
      if ($('#vst-skip').checked) { const k = nextKeptStart(v.currentTime); if (k != null && k !== v.currentTime) v.currentTime = k; }
      v.play().catch(() => {});
    } else v.pause();
  }

  function seek(t) {
    t = Math.min(Math.max(0, t), dur() || 0);
    const v = video();
    if (playable && v) v.currentTime = t;
    else { root.dataset.t = String(t); requestStill(); }
    updatePlayhead();
  }

  function nextKeptStart(t) {
    const i = segs.findIndex(s => t >= s.start && t < s.end);
    if (i < 0) return null;
    if (segs[i].keep) return t;
    for (let j = i + 1; j < segs.length; j++) if (segs[j].keep) return segs[j].start;
    return null;
  }

  function loop() {
    cancelAnimationFrame(raf);
    const v = video();
    const step = () => {
      if (!v || v.paused) return;
      if ($('#vst-skip').checked && segs.some(s => !s.keep)) {
        const k = nextKeptStart(v.currentTime);
        if (k == null) { v.pause(); }
        else if (k > v.currentTime + 0.01 && Math.abs(k - lastSkipAt) > 0.01) { lastSkipAt = k; v.currentTime = k; }
      }
      updatePlayhead();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function updatePlayhead() {
    if (!info) return;
    const t = now(), d = dur();
    const ph = $('#vst-playhead');
    if (ph) ph.style.left = (d ? (t / d) * 100 : 0) + '%';
    const ti = $('#vst-time');
    if (ti && document.activeElement !== ti) ti.value = fmtTime(t);
    const cur = segs.findIndex(s => t >= s.start && (t < s.end || s === segs[segs.length - 1]));
    root.querySelectorAll('.vst-item').forEach((el, i) => el.classList.toggle('current', i === cur));
  }

  // ---- editing -----------------------------------------------------------------------
  const MIN_SEG = 0.1;
  function splitAt(t) {
    if (!segs.length) return;
    const i = segs.findIndex(s => t > s.start + MIN_SEG && t < s.end - MIN_SEG);
    if (i < 0) { setStatus('Too close to an existing cut.', 'err'); return; }
    const s = segs[i];
    segs.splice(i, 1, { start: s.start, end: t, keep: s.keep, name: '' }, { start: t, end: s.end, keep: s.keep, name: '' });
    setStatus('');
    renderTimeline();
  }

  function trim(which) {
    const t = now();
    if (t <= MIN_SEG || t >= dur() - MIN_SEG) return;
    if (!segs.some(s => Math.abs(s.start - t) < 0.001)) splitAt(t);
    segs.forEach(s => {
      if (which === 'start' && s.end <= t + 0.001) s.keep = false;
      if (which === 'end' && s.start >= t - 0.001) s.keep = false;
    });
    renderTimeline();
  }

  function removeCut(idx) { // merge segs[idx] and segs[idx+1]
    const a = segs[idx], b = segs[idx + 1];
    if (!a || !b) return;
    segs.splice(idx, 2, { start: a.start, end: b.end, keep: a.keep || b.keep, name: a.name || b.name });
    renderTimeline();
  }

  // ---- timeline -------------------------------------------------------------------------
  function renderTimeline() {
    const d = dur();
    const segEl = $('#vst-segs'), cutEl = $('#vst-cuts');
    if (!segEl) return;
    const pct = (t) => (d ? (t / d) * 100 : 0);
    segEl.innerHTML = segs.map((s, i) => `
      <div class="vst-seg${s.keep ? '' : ' off'}" data-i="${i}" style="left:${pct(s.start)}%;width:${pct(s.end - s.start)}%">
        <span class="vst-seg-num">${i + 1}</span>
      </div>`).join('');
    cutEl.innerHTML = segs.slice(0, -1).map((s, i) => `
      <div class="vst-cut" data-i="${i}" style="left:${pct(s.end)}%" title="${fmtTime(s.end)} · drag to move · right-click to remove">
        <span class="vst-cut-knob"></span>
      </div>`).join('');
    renderRuler();
    renderList();
    updatePlayhead();
  }

  function renderRuler() {
    const el = $('#vst-ruler'), d = dur();
    if (!el) return;
    if (!d) { el.innerHTML = ''; return; }
    const w = el.clientWidth || 600;
    const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    const step = steps.find(s => (w / d) * s >= 70) || 3600;
    let html = '';
    for (let t = 0; t <= d + 0.001; t += step) html += `<span style="left:${(t / d) * 100}%">${fmtTime(t, false)}</span>`;
    el.innerHTML = html;
  }

  function timeAtX(clientX) {
    const r = $('#vst-timeline').getBoundingClientRect();
    return Math.min(Math.max(0, (clientX - r.left) / r.width), 1) * dur();
  }

  function bindTimeline() {
    const tl = $('#vst-timeline');
    tl.addEventListener('mousedown', (e) => {
      if (!info || e.button !== 0) return;
      const cut = e.target.closest('.vst-cut');
      if (cut) { drag = { idx: Number(cut.dataset.i) }; e.preventDefault(); return; }
      drag = { scrub: true };
      seek(timeAtX(e.clientX));
    });
    tl.addEventListener('dblclick', (e) => { if (info && !e.target.closest('.vst-cut')) splitAt(timeAtX(e.clientX)); });
    tl.addEventListener('contextmenu', (e) => {
      const cut = e.target.closest('.vst-cut');
      if (cut) { e.preventDefault(); removeCut(Number(cut.dataset.i)); }
    });
    window.addEventListener('mousemove', (e) => {
      if (!drag) return;
      const t = timeAtX(e.clientX);
      if (drag.scrub) { seek(t); return; }
      const a = segs[drag.idx], b = segs[drag.idx + 1];
      if (!a || !b) return;
      const nt = Math.min(Math.max(t, a.start + MIN_SEG), b.end - MIN_SEG);
      a.end = nt; b.start = nt;
      const d = dur();
      const cutEl = root.querySelector(`.vst-cut[data-i="${drag.idx}"]`);
      if (cutEl) cutEl.style.left = (nt / d) * 100 + '%';
      root.querySelectorAll('.vst-seg').forEach((el, i) => {
        el.style.left = (segs[i].start / d) * 100 + '%';
        el.style.width = ((segs[i].end - segs[i].start) / d) * 100 + '%';
      });
      seek(nt);
    });
    window.addEventListener('mouseup', () => { if (drag && !drag.scrub) renderTimeline(); drag = null; });
  }

  // ---- parts list ------------------------------------------------------------------------
  function renderList() {
    const list = $('#vst-list');
    if (!list) return;
    const kept = segs.filter(s => s.keep);
    $('#vst-parts-sum').textContent = segs.length
      ? `· ${kept.length} of ${segs.length} kept · ${fmtTime(kept.reduce((n, s) => n + s.end - s.start, 0), false)}`
      : '';
    if (!segs.length) { list.innerHTML = `<div class="kicad-empty">Waiting for the video length…</div>`; return; }
    list.innerHTML = segs.map((s, i) => `
      <div class="vst-item${s.keep ? '' : ' off'}" data-i="${i}">
        <label class="vst-keep" title="${s.keep ? 'Kept — click to remove this part' : 'Removed — click to keep this part'}">
          <input type="checkbox" data-act="keep" ${s.keep ? 'checked' : ''}>
          <span class="vst-swatch">${i + 1}</span>
        </label>
        <button class="vst-range" data-act="go" title="Jump to the start of this part">${fmtTime(s.start)} – ${fmtTime(s.end)}</button>
        <span class="vst-len">${fmtTime(s.end - s.start, false)}</span>
        <input class="kicad-input vst-name" data-act="name" placeholder="${esc(defaultName(i))}" value="${esc(s.name)}" spellcheck="false">
        ${i < segs.length - 1 ? `<button class="fmerge-mini" data-act="merge" title="Remove the cut after this part (merge with the next)">⨯</button>` : '<span class="vst-mini-gap"></span>'}
      </div>`).join('');
    list.querySelectorAll('.vst-item').forEach(row => {
      const i = Number(row.dataset.i);
      row.querySelector('[data-act="keep"]').addEventListener('change', (e) => { segs[i].keep = e.target.checked; renderTimeline(); });
      row.querySelector('[data-act="go"]').addEventListener('click', () => seek(segs[i].start + 0.001));
      row.querySelector('[data-act="name"]').addEventListener('input', (e) => { segs[i].name = e.target.value; });
      const m = row.querySelector('[data-act="merge"]');
      if (m) m.addEventListener('click', () => removeCut(i));
    });
  }

  function defaultName(i) {
    const stem = info ? info.name.replace(/\.[^.]+$/, '') : 'video';
    return `${stem} - part ${i + 1}`;
  }

  // ---- export --------------------------------------------------------------------------
  function renderDir() {
    const el = $('#vst-dir');
    if (el) { el.textContent = outDir || ''; el.title = outDir || ''; }
  }

  function setStatus(msg, kind) {
    const el = $('#vst-status');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'vst-status' + (kind ? ' vst-status-' + kind : '');
  }

  function setBusy(on) {
    busy = on;
    ['#vst-exp-parts', '#vst-exp-join', '#vst-exp-audio', '#vst-open2', '#vst-dir-btn'].forEach(s => { const b = $(s); if (b) b.disabled = on || (s === '#vst-exp-audio' && info && !info.hasAudio); });
    $('#vst-progress').classList.toggle('hidden', !on);
    if (on) { $('#vst-bar-fill').style.width = '0%'; $('#vst-prog-label').textContent = 'Starting…'; }
  }

  async function doExport(kind) {
    if (busy || !info) return;
    if (!ffmpeg || !ffmpeg.ok) { setStatus('Install ffmpeg first (see the banner above).', 'err'); return; }
    const kept = segs.map((s, i) => ({ ...s, i })).filter(s => s.keep);
    if (!kept.length) { setStatus('Every part is switched off — tick at least one to export.', 'err'); return; }
    if (kind === 'join' && kept.length === segs.length && segs.length > 1) {
      setStatus('All parts are kept, so joining would just rebuild the original. Untick the parts you want cut out first.', 'err');
      return;
    }
    const v = video();
    if (v && !v.paused) v.pause();
    setBusy(true);
    setStatus('');
    const job = {
      src: info.path,
      kind,
      mode: $('#vst-mode').value,
      outDir: outDir || info.dir,
      audioFormat: $('#vst-afmt').value,
      segments: kept.map(s => ({ start: s.start, end: s.end, name: (s.name || '').trim() || (kind === 'audio' ? '' : defaultName(s.i)) })),
    };
    const r = await window.api.videoStudio.export(job);
    setBusy(false);
    if (r && r.cancelled) { setStatus('Cancelled.'); return; }
    if (!r || r.error) { setStatus('Export failed: ' + ((r && r.error) || 'unknown error'), 'err'); return; }
    results = r.outputs || [];
    setStatus(`Saved ${results.length} file${results.length === 1 ? '' : 's'}.`, 'ok');
    renderResults();
  }

  function renderResults() {
    const el = $('#vst-results');
    if (!el) return;
    el.innerHTML = results.map((p, i) => `
      <div class="vst-result">
        <span class="vst-result-name" title="${esc(p)}">${esc(p.split(/[\\/]/).pop())}</span>
        <button class="fmerge-mini vst-wide" data-act="open" data-i="${i}" title="Open">▶</button>
        <button class="fmerge-mini vst-wide" data-act="show" data-i="${i}" title="Show in folder">📁</button>
      </div>`).join('');
    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const p = results[Number(b.dataset.i)];
      if (b.dataset.act === 'open') window.api.openPath(p);
      else window.api.videoStudio.reveal(p);
    }));
  }

  // ---- frame → Photo Studio ------------------------------------------------------------
  async function frameToPhoto() {
    if (!info) return;
    const t = now();
    let bytes = null;
    const v = video();
    if (playable && v && v.videoWidth) {
      const c = document.createElement('canvas');
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      const blob = await new Promise(res => c.toBlob(res, 'image/png'));
      bytes = blob && await blob.arrayBuffer();
    } else {
      const r = await window.api.videoStudio.frame(info.path, t, 0, 'png');
      bytes = r && r.bytes;
    }
    if (!bytes) { setStatus('Could not grab that frame.', 'err'); return; }
    const name = `${info.name.replace(/\.[^.]+$/, '')} @ ${fmtTime(t).replace(/:/g, '-')}.png`;
    if (v && !v.paused) v.pause();
    await engineeringUtilities.select('photo-studio');
    photoStudio.openImageBytes(bytes, name);
  }

  // ---- keyboard ------------------------------------------------------------------------
  function onKey(e) {
    if (!active || !info || e.ctrlKey || e.metaKey || e.altKey) return;
    const pane = document.getElementById('eng-util-video-studio');
    if (!pane || !pane.classList.contains('active') || !pane.offsetParent) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable)) return;
    if (document.querySelector('.modal-overlay:not(.hidden), .settings-modal-overlay:not(.hidden)')) return;
    const frame = info.fps ? 1 / info.fps : 1 / 30;
    let handled = true;
    switch (e.key) {
      case ' ': togglePlay(); break;
      case 's': case 'S': splitAt(now()); break;
      case 'i': case 'I': trim('start'); break;
      case 'o': case 'O': trim('end'); break;
      case 'ArrowLeft': seek(now() - (e.shiftKey ? 5 : 1)); break;
      case 'ArrowRight': seek(now() + (e.shiftKey ? 5 : 1)); break;
      case ',': seek(now() - frame); break;
      case '.': seek(now() + frame); break;
      case 'Home': seek(0); break;
      case 'End': seek(dur()); break;
      default: handled = false;
    }
    if (handled) e.preventDefault();
  }

  // ---- public API --------------------------------------------------------------------------
  return {
    mount,
    activate() { active = true; checkFfmpeg(false); if (info) renderTimeline(); },
    deactivate() { active = false; const v = video(); if (v && !v.paused) v.pause(); },
    open(filePath) { if (filePath) load(filePath); },
  };
})();
