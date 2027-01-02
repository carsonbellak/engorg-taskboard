// Photo Studio utility — a Photoshop-style image editor (layers, selections, brushes,
// clone/heal, crop/resize/rotate, filters & adjustments, text, shapes) powered by
// miniPaint v4.14.3 (MIT, github.com/viliusle/miniPaint), bundled offline in
// renderer/lib/minipaint/ and run in an iframe.
//
// The iframe has no window.api (preload only exposes it to renderer/index.html), so this
// module does the file work: native open/save dialogs live in main
// (window.api.photoStudio.* → ipc/video-studio.js), and the bytes cross into the editor via
// lib/minipaint/bridge.js over postMessage ({ mp:'open' } / { mp:'export' }). miniPaint's own
// File menu, drag-and-drop and paste keep working inside the frame too.
// openImageBytes() is the entry point other utilities use (Video Studio's "Frame → Photo
// Studio"). Desktop-only utility.

const photoStudio = (() => {
  let root = null;
  let frame = null;
  let ready = false;
  let queue = [];            // messages waiting for the editor to boot
  let pending = new Map();   // id → { resolve }
  let seq = 0;
  let docName = 'image';     // base name used for "Save as…"

  const $ = (sel) => root && root.querySelector(sel);
  const prefs = () => (dataManager.settings.photoStudio || {});
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', avif: 'image/avif', json: 'application/json' };

  function mount(container) {
    if (root === container && frame) return;
    root = container;
    root.innerHTML = `
      <div class="pst">
        <div class="pst-bar">
          <button class="kicad-btn kicad-btn-start vst-sm" id="pst-open">Open image…</button>
          <span class="pst-sep"></span>
          <select id="pst-fmt" class="kicad-input vst-select" title="Save format">
            <option value="png">PNG</option>
            <option value="jpeg">JPEG</option>
            <option value="webp">WebP</option>
            <option value="json">Project (.json, keeps layers)</option>
          </select>
          <button class="kicad-btn kicad-btn-outline vst-sm" id="pst-save">Save as…</button>
          <span class="pst-status" id="pst-status"></span>
          <span class="vst-spacer"></span>
          <span class="pst-hint">Drop or paste images straight onto the canvas · each one opens as a layer</span>
        </div>
        <iframe class="pst-frame" id="pst-frame" src="lib/minipaint/index.html" title="Photo Studio editor"></iframe>
      </div>`;
    frame = $('#pst-frame');
    ready = false;
    const fmt = $('#pst-fmt');
    fmt.value = ['png', 'jpeg', 'webp', 'json'].includes(prefs().format) ? prefs().format : 'png';
    fmt.addEventListener('change', () => dataManager.updateSettings({ photoStudio: { ...prefs(), format: fmt.value } }));
    $('#pst-open').addEventListener('click', pickImages);
    $('#pst-save').addEventListener('click', saveAs);
  }

  window.addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data || {};
    if (m.mp === 'ready') {
      ready = true;
      const q = queue; queue = [];
      q.forEach(([msg, transfer]) => frame.contentWindow.postMessage(msg, '*', transfer));
    } else if (m.mp === 'result' && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });

  function send(msg) {
    msg.id = ++seq;
    return new Promise((resolve) => {
      pending.set(msg.id, resolve);
      if (ready && frame) frame.contentWindow.postMessage(msg, '*');
      else queue.push([msg, undefined]);
    });
  }

  function setStatus(msg, kind) {
    const el = $('#pst-status');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'pst-status' + (kind ? ' vst-status-' + kind : '');
    if (msg && kind === 'ok') setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 4000);
  }

  async function openImageBytes(bytes, name) {
    if (!root) {
      // Not mounted yet (called from another utility before Photo Studio was ever opened).
      const pane = document.getElementById('view-photo-studio');
      if (pane) mount(pane);
    }
    name = name || 'image.png';
    const ext = (name.split('.').pop() || '').toLowerCase();
    docName = name.replace(/\.[^.]+$/, '') || 'image';
    const r = await send({ mp: 'open', name, mime: MIME[ext] || '', bytes });
    if (r && r.error) setStatus('Could not open: ' + r.error, 'err');
  }

  async function pickImages() {
    const files = await window.api.photoStudio.openImage();
    for (const f of files || []) await openImageBytes(f.bytes, f.name);
  }

  async function saveAs() {
    const fmt = $('#pst-fmt').value;
    setStatus('Exporting…');
    const r = await send({ mp: 'export', format: fmt, quality: 0.92 });
    if (!r || r.error || !r.bytes) { setStatus('Export failed: ' + ((r && r.error) || 'editor not ready'), 'err'); return; }
    const ext = fmt === 'jpeg' ? 'jpg' : fmt;
    const res = await window.api.photoStudio.saveImage(r.bytes, `${docName}.${ext}`);
    if (res && res.path) { docName = res.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''); setStatus('Saved ' + res.path.split(/[\\/]/).pop(), 'ok'); }
    else if (res && res.error) setStatus('Save failed: ' + res.error, 'err');
    else setStatus('');
  }

  return {
    mount,
    activate() {},
    deactivate() {},
    openImageBytes,
  };
})();
