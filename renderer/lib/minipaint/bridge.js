// EngOrg ↔ miniPaint bridge. Runs inside the Photo Studio iframe BEFORE miniPaint's bundle.
// This frame has no window.api (preload.js only exposes it to renderer/index.html), so all
// file access goes through the parent (renderer/photo-studio.js) over postMessage:
//   parent → { mp: 'open', id, name, mime, bytes }          open an image / .json project
//   parent → { mp: 'export', id, format, quality }          format: png | jpeg | webp | json
//   frame  → { mp: 'ready' }  |  { mp: 'result', id, bytes?, error? }
(function () {
  // miniPaint's "exit confirmation" registers a beforeunload handler. Inside Electron that
  // silently cancels closing / reloading / restarting the whole app, so never let it attach.
  const addEL = window.addEventListener;
  window.addEventListener = function (type, fn, opts) {
    if (type === 'beforeunload') return;
    return addEL.call(this || window, type, fn, opts);
  };
  Object.defineProperty(window, 'onbeforeunload', { configurable: false, get() { return null; }, set() {} });

  const reply = (msg) => { try { window.parent.postMessage(msg, '*'); } catch (_) {} };

  function exportCanvas(format, quality) {
    return new Promise((resolve, reject) => {
      const L = window.Layers;
      if (!L) return reject(new Error('Editor not ready'));
      const dim = L.get_dimensions();
      const c = document.createElement('canvas');
      c.width = dim.width; c.height = dim.height;
      const ctx = c.getContext('2d');
      if (format === 'jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
      L.convert_layers_to_canvas(ctx);
      c.toBlob(b => (b ? b.arrayBuffer().then(resolve, reject) : reject(new Error('Export failed'))),
        'image/' + format, typeof quality === 'number' ? quality : 0.92);
    });
  }

  addEL.call(window, 'message', async (e) => {
    if (e.source !== window.parent) return;
    const m = e.data || {};
    if (m.mp === 'open') {
      try {
        if (!window.FileOpen) throw new Error('Editor not ready');
        const file = new File([m.bytes], m.name || 'image.png', { type: m.mime || '' });
        await window.FileOpen.open_handler({ target: { files: [file] } });
        reply({ mp: 'result', id: m.id });
      } catch (err) { reply({ mp: 'result', id: m.id, error: err.message }); }
    } else if (m.mp === 'export') {
      try {
        let bytes;
        if (m.format === 'json') bytes = new TextEncoder().encode(window.FileSave.export_as_json()).buffer;
        else bytes = await exportCanvas(m.format === 'jpeg' || m.format === 'webp' ? m.format : 'png', m.quality);
        reply({ mp: 'result', id: m.id, bytes });
      } catch (err) { reply({ mp: 'result', id: m.id, error: err.message }); }
    }
  });

  addEL.call(window, 'load', () => {
    // FileOpen/Layers are set during miniPaint's own load handler; poll briefly for them.
    let n = 0;
    const t = setInterval(() => {
      if ((window.FileOpen && window.Layers) || ++n > 100) { clearInterval(t); reply({ mp: 'ready' }); }
    }, 50);
  });
})();
