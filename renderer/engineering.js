// Utilities tab (view id 'engineering'; was "Engineering Utilities") — hosts installable utilities (Printer, Slicer,
// KiCad Importer, and GitHub-installed remote utilities) under one tab with a
// sub-nav and a Utility Store. Built-in utilities ship with the app; remote
// utilities render as self-contained HTML in a sandboxed iframe (no app access).

const engineeringUtilities = (() => {
  const STORE_ID = '__store__';
  const HOME_ID = '__home__';   // Utility Home — where the tab always lands
  const RECENT_KEY = 'engorg_util_recent'; // device-local [{ id, at }]
  let currentId = null;
  const remotePanes = {}; // id -> pane element for remote utilities

  // ---- Built-in utility registry -----------------------------------------
  const BUILTIN = {
    printer: {
      id: 'printer', name: '3D Printer', icon: '🖨️',
      color: '#F97316', tagline: 'Live camera, temperatures and print controls for the K1C.',
      description: 'Moonraker status, live camera feed, and print controls.',
      paneId: 'eng-util-printer',
      activate() {
        if (document.querySelector('#view-printer .printer-dashboard')) printerController.startPolling();
        else printerController.init();
      },
      deactivate() { if (typeof printerController !== 'undefined') printerController.stopPolling(); },
    },
    slicer: {
      id: 'slicer', name: 'Slicer', icon: '⚙️',
      color: '#EAB308', tagline: 'Arrange, slice and send models straight to the printer.',
      description: 'Slice STL/STEP models with OrcaSlicer and send to the printer.',
      paneId: 'eng-util-slicer',
      activate() { slicerController.activate(); },
      deactivate() { slicerController.deactivate(); },
    },
    'kicad-importer': {
      id: 'kicad-importer', name: 'KiCad Importer', icon: '🔌',
      color: '#84CC16', tagline: 'Merge part ZIPs into one KiCad library with DigiKey data.',
      description: 'Consolidate UltraLibrarian / SnapMagic ZIPs into one KiCad library with DigiKey metadata.',
      paneId: 'eng-util-kicad-importer',
      activate() { kicadImporter.mount(document.getElementById('view-kicad-importer')); kicadImporter.activate(); },
      deactivate() {},
    },
    'wifi-checker': {
      id: 'wifi-checker', name: 'WiFi Checker', icon: '📶',
      color: '#06B6D4', tagline: 'Ping, SSH-check and schedule meters over Wi-Fi.',
      description: 'Scan meters over WiFi — ping + SSH check, temp shutdown, continuous & scheduled pings.',
      paneId: 'eng-util-wifi-checker',
      activate() { wifiChecker.mount(document.getElementById('view-wifi-checker')); wifiChecker.activate(); },
      deactivate() { wifiChecker.deactivate(); },
    },
    'uart-bridge': {
      id: 'uart-bridge', name: 'UART Bridge', icon: '🔌',
      color: '#8B5CF6', tagline: 'Wire serial ports together, send data and watch the traffic.',
      description: 'Wire up COM/UART ports and FTDI bit-bang devices on a canvas — drag TX→RX to bridge, send hex/ASCII/pulses, and monitor traffic.',
      paneId: 'eng-util-uart-bridge',
      activate() { uartBridge.mount(document.getElementById('view-uart-bridge')); uartBridge.activate(); },
      deactivate() { uartBridge.deactivate(); },
    },
    'git-manager': {
      id: 'git-manager', name: 'Git Manager', icon: '🌿',
      color: '#10B981', tagline: 'Commit, branch, sync and browse history without the terminal.',
      description: 'GitHub-Desktop-style git client — commit, branch, fetch/pull/push/sync, stash, history and diffs with buttons, plus an optional raw git terminal.',
      paneId: 'eng-util-git-manager',
      activate() { gitManager.mount(document.getElementById('view-git-manager')); gitManager.activate(); },
      deactivate() { gitManager.deactivate(); },
    },
    'engink': {
      id: 'engink', name: 'EngInk', icon: '🖋️',
      color: '#D946EF', tagline: 'A live view of your tablet notebook, page by page.',
      description: 'A live reflection of your tablet’s EngInk notebook over Wi-Fi — watch pages and strokes appear as you write, then export the mirrored notebook to PDF.',
      paneId: 'eng-util-engink',
      activate() { enginkMirror.mount(document.getElementById('view-engink')); enginkMirror.activate(); },
      deactivate() { enginkMirror.deactivate(); },
    },
    'file-merger': {
      id: 'file-merger', name: 'File Merger', icon: '📎',
      color: '#EF4444', tagline: 'Combine PDFs and images into a single document.',
      description: 'Combine PDFs and images into a single PDF — add files, drag to arrange the order, and export one document.',
      paneId: 'eng-util-file-merger',
      activate() { fileMerger.mount(document.getElementById('view-file-merger')); fileMerger.activate(); },
      deactivate() { fileMerger.deactivate(); },
    },
    handwriter: {
      id: 'handwriter', name: 'Handwriter', icon: '✍️',
      color: '#EC4899', tagline: 'LaTeX in, your own handwriting out.',
      description: 'Paste or drop LaTeX and get it back in your own handwriting font on EngInk paper, with connected letters, real fractions and roots. Export a PDF or copy page images.',
      paneId: 'eng-util-handwriter',
      activate() { handwriter.mount(document.getElementById('view-handwriter')); handwriter.activate(); },
      deactivate() { handwriter.deactivate(); },
    },
    'circuit-lab': {
      id: 'circuit-lab', name: 'Circuit Lab', icon: '⚡',
      color: '#F59E0B', tagline: 'Draw a schematic, simulate it, and analyze the result.',
      description: 'Schematic editor with a SPICE-style simulator — live DC operating point, transient scope and AC Bode sweeps of R/L/C, sources, diodes, LEDs and op-amps, plus power balance, Thevenin/Norton and waveform/Bode measurements.',
      paneId: 'eng-util-circuit-lab',
      activate() { circuitLab.mount(document.getElementById('view-circuit-lab')); circuitLab.activate(); },
      deactivate() { circuitLab.deactivate(); },
    },
    'trace-designer': {
      id: 'trace-designer', name: 'Trace Designer', icon: '🧵',
      color: '#14B8A6', tagline: 'Route PCB traces sized for the current they carry.',
      description: 'Two-layer PCB trace editor — import a Circuit Lab schematic, route with 45° bends and vias or autoroute, size traces with the IPC-2221 calculator, check DRC, and export Gerbers + drill files.',
      paneId: 'eng-util-trace-designer',
      activate() { traceDesigner.mount(document.getElementById('view-trace-designer')); traceDesigner.activate(); },
      deactivate() { traceDesigner.deactivate(); },
    },
    'thermo-lab': {
      id: 'thermo-lab', name: 'Thermo Lab', icon: '🔥',
      color: '#EF4444', tagline: 'Reservoirs, power and refrigeration cycles, devices and property tables.',
      description: 'Thermodynamics I companion (Moran & Shapiro style): heat engines, refrigerators and heat pumps between hot and cold reservoirs with Carnot limits and σ_cycle; Rankine, Brayton, Otto, Diesel and vapor-compression cycles with T-s diagrams; turbines, compressors, nozzles and throttles; steam, R-134a and air tables.',
      paneId: 'eng-util-thermo-lab',
      activate() { thermoLab.mount(document.getElementById('view-thermo-lab')); thermoLab.activate(); },
      deactivate() { thermoLab.deactivate(); },
    },
    'video-studio': {
      id: 'video-studio', name: 'Video Studio', icon: '🎬',
      color: '#F43F5E', tagline: 'Split, trim and cut videos, or pull out the audio.',
      description: 'Open any video, split it into parts at the playhead or in half, trim the start and end, cut out sections and join the rest, or save just the audio. Lossless fast cuts or frame-exact re-encode, powered by ffmpeg.',
      paneId: 'eng-util-video-studio',
      activate() { videoStudio.mount(document.getElementById('view-video-studio')); videoStudio.activate(); },
      deactivate() { videoStudio.deactivate(); },
    },
    'photo-studio': {
      id: 'photo-studio', name: 'Photo Studio', icon: '🎨',
      color: '#A855F7', tagline: 'A Photoshop-style image editor with layers and filters.',
      description: 'Full image editor (miniPaint, open source): layers, selections, brushes, clone tool, crop/resize/rotate, adjustments and effects, text and shapes. Open and save PNG, JPEG, WebP, or a layered project file. Works offline.',
      paneId: 'eng-util-photo-studio',
      activate() { photoStudio.mount(document.getElementById('view-photo-studio')); photoStudio.activate(); },
      deactivate() { photoStudio.deactivate(); },
    },
    'pc-optimizer': {
      id: 'pc-optimizer', name: 'PC Optimizer', icon: '🧹',
      color: '#0EA5E9', tagline: 'See what fills your drive, clear it safely, and speed Windows up.',
      description: 'A map of what fills your drives, with your games, largest files, duplicates and the folders that grew. Clears caches and leftovers, shows what is using your PC right now, and switches off apps that start with Windows.',
      paneId: 'eng-util-pc-optimizer',
      activate() { pcOptimizer.mount(document.getElementById('view-pc-optimizer')); pcOptimizer.activate(); },
      deactivate() { pcOptimizer.deactivate(); },
    },
    'remote-desktop': {
      id: 'remote-desktop', name: 'Remote Desktop', icon: '🖥️',
      color: '#6366F1', tagline: 'See and control your other PC from anywhere.',
      description: 'Shows the screen of another of your PCs and lets you use its mouse and keyboard over the internet, without opening ports on your router. Can also send it this PC’s version of EngOrg. Both PCs use your EngOrg account plus a pairing code.',
      paneId: 'eng-util-remote-desktop',
      activate() { remoteDesktop.mount(document.getElementById('view-remote-desktop')); remoteDesktop.activate(); },
      deactivate() { remoteDesktop.deactivate(); },
    },
    share: {
      id: 'share', name: 'Share', icon: '📤',
      color: '#3B82F6', tagline: 'Links, notes and files between your devices.',
      ownHeader: true, // share.js renders its own title row (shared with the PWA)
      description: 'Send links, notes and files between your PCs and phone through your EngOrg account. Drop, paste or type, and it shows up on every signed-in device.',
      paneId: 'eng-util-share',
      activate() { shareView.mount(document.getElementById('view-share')); shareView.activate(); },
      deactivate() { shareView.deactivate(); },
    },
  };
  const BUILTIN_ORDER = ['share', 'remote-desktop', 'printer', 'slicer', 'kicad-importer', 'wifi-checker', 'uart-bridge', 'git-manager', 'engink', 'file-merger', 'handwriter', 'circuit-lab', 'trace-designer', 'thermo-lab', 'video-studio', 'photo-studio', 'pc-optimizer'];

  // Home groups utilities by what they're for. Remote (store) utilities land in "community".
  const CATEGORIES = [
    ['make', 'Make & print'],
    ['electronics', 'Electronics'],
    ['science', 'Engineering'],
    ['media', 'Media & creative'],
    ['docs', 'Documents & writing'],
    ['pc', 'This PC'],
    ['devices', 'Devices & sync'],
    ['code', 'Code'],
    ['community', 'From the community'],
  ];
  const CAT_OF = {
    printer: 'make', slicer: 'make',
    'kicad-importer': 'electronics', 'circuit-lab': 'electronics', 'trace-designer': 'electronics', 'uart-bridge': 'electronics',
    'thermo-lab': 'science',
    'video-studio': 'media', 'photo-studio': 'media',
    'file-merger': 'docs', handwriter: 'docs',
    share: 'devices', 'remote-desktop': 'devices', engink: 'devices', 'wifi-checker': 'devices',
    'git-manager': 'code',
    'pc-optimizer': 'pc',
  };

  function getRecent() {
    try { const l = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (_) { return []; }
  }
  function pushRecent(id) {
    try {
      const l = [{ id, at: Date.now() }, ...getRecent().filter(r => r.id !== id)].slice(0, 8);
      localStorage.setItem(RECENT_KEY, JSON.stringify(l));
    } catch (_) {}
  }
  function timeAgo(ms) {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    const d = Math.round(s / 86400);
    return d === 1 ? 'yesterday' : d + ' days ago';
  }

  // ---- Settings-backed install state --------------------------------------
  function getInstalled() {
    let list = dataManager.settings.installedUtilities;
    if (!Array.isArray(list)) {
      list = ['kicad-importer'];
      if (dataManager.settings.printerEnabled) list.push('printer', 'slicer');
      dataManager.updateSettings({ installedUtilities: list });
    }
    // Share arrived after most installs were set up: install it once so it shows up without a
    // trip to the store (uninstalling it afterwards sticks).
    if (!dataManager.settings.shareUtilSeeded) {
      if (!list.includes('share')) list = [...list, 'share'];
      dataManager.updateSettings({ installedUtilities: list, shareUtilSeeded: true });
    }
    // Same for the circuit tools (Circuit Lab hands off to Trace Designer, so they come as a pair).
    if (!dataManager.settings.circuitUtilsSeeded) {
      list = [...list, ...['circuit-lab', 'trace-designer'].filter(id => !list.includes(id))];
      dataManager.updateSettings({ installedUtilities: list, circuitUtilsSeeded: true });
    }
    if (!dataManager.settings.thermoUtilSeeded) {
      if (!list.includes('thermo-lab')) list = [...list, 'thermo-lab'];
      dataManager.updateSettings({ installedUtilities: list, thermoUtilSeeded: true });
    }
    // Video Studio + Photo Studio arrived together; install them once (uninstalling sticks).
    if (!dataManager.settings.mediaUtilsSeeded) {
      list = [...list, ...['video-studio', 'photo-studio'].filter(id => !list.includes(id))];
      dataManager.updateSettings({ installedUtilities: list, mediaUtilsSeeded: true });
    }
    if (!dataManager.settings.pcOptimizerSeeded) {
      if (!list.includes('pc-optimizer')) list = [...list, 'pc-optimizer'];
      dataManager.updateSettings({ installedUtilities: list, pcOptimizerSeeded: true });
    }
    if (!dataManager.settings.remoteDesktopSeeded) {
      if (!list.includes('remote-desktop')) list = [...list, 'remote-desktop'];
      dataManager.updateSettings({ installedUtilities: list, remoteDesktopSeeded: true });
    }
    list = list.filter(id => id !== 'clip-finder');          // retired: it may still be in someone's settings
    return list;
  }
  function getRemoteMeta() { return dataManager.settings.remoteUtilities || {}; }
  function isInstalled(id) { return getInstalled().includes(id); }
  function isRemote(id) { return !BUILTIN[id]; }

  async function install(id, entry) {
    const list = getInstalled();
    if (!list.includes(id)) list.push(id);
    const patch = { installedUtilities: list };

    if (id === 'printer') {
      patch.printerEnabled = true;
      if (window.api?.printer?.setEnabled) await window.api.printer.setEnabled(true);
    }
    if (entry && entry.entry) { // remote utility — download its HTML bundle
      const r = await window.api.store.downloadUtility(entry);
      if (r.error) { alert('Download failed: ' + r.error); return; }
      patch.remoteUtilities = { ...getRemoteMeta(), [id]: entry };
    }
    await dataManager.updateSettings(patch);
    if (id === 'printer' && typeof printerController !== 'undefined') printerController.startBackground();
    renderSubnav();
    renderStore();
  }

  async function uninstall(id) {
    const list = getInstalled().filter(x => x !== id);
    const patch = { installedUtilities: list };
    if (id === 'printer') {
      patch.printerEnabled = false;
      if (window.api?.printer?.setEnabled) await window.api.printer.setEnabled(false);
    }
    if (isRemote(id)) {
      await window.api.store.removeUtility(id);
      const meta = { ...getRemoteMeta() }; delete meta[id];
      patch.remoteUtilities = meta;
      const pane = remotePanes[id];
      if (pane) { pane.remove(); delete remotePanes[id]; }
    }
    await dataManager.updateSettings(patch);
    if (id === 'printer' && typeof printerController !== 'undefined') printerController.stopBackground();
    if (currentId === id) currentId = null;
    renderSubnav();
    renderStore();
  }

  // ---- Sub-nav ------------------------------------------------------------
  // Utilities promoted to their own top-bar (hotbar) tab — hidden from this sub-nav.
  function getHotbar() { const l = dataManager.settings.hotbarUtilities; return Array.isArray(l) ? l : []; }
  function metaOf(id) {
    if (BUILTIN[id]) return { id, name: BUILTIN[id].name, icon: BUILTIN[id].icon, color: BUILTIN[id].color };
    const m = getRemoteMeta()[id];
    return { id, name: (m && m.name) || id, icon: (m && m.icon) || '🧩' };
  }
  // Each utility has its own colour (like a project): it tints the pane's cards, header
  // tile and sub-nav item via --util-color. Remote utilities fall back to the theme accent.
  const colorStyle = (c) => (c ? ` style="--util-color:${c}"` : '');

  // Shared page header (icon tile + title + tagline) — the Notes view's title row, for utilities.
  function pageHeadHtml(u, actions = '') {
    return `
      <div class="eng-page-head">
        <div class="eng-page-icon">${u.icon || '🧩'}</div>
        <div class="eng-page-titles">
          <h2 class="eng-page-title">${escapeHtml(u.name)}</h2>
          <div class="eng-page-sub" title="${escapeHtml(u.description || '').replace(/"/g, '&quot;')}">${escapeHtml(u.tagline || u.description || '')}</div>
        </div>
        <div class="eng-page-actions">${actions}</div>
      </div>`;
  }
  function ensurePageHead(pane, u) {
    if (!pane) return;
    if (u.color) pane.style.setProperty('--util-color', u.color);
    if (u.ownHeader || pane.querySelector(':scope > .eng-page-head')) return;
    pane.insertAdjacentHTML('afterbegin', pageHeadHtml(u));
  }

  function installedUtilityList() {
    const installed = getInstalled();
    const promoted = getHotbar();
    const builtins = BUILTIN_ORDER.filter(id => installed.includes(id) && !promoted.includes(id)).map(id => BUILTIN[id]);
    const meta = getRemoteMeta();
    const remotes = installed.filter(id => isRemote(id) && !promoted.includes(id)).map(id => ({
      id, name: (meta[id] && meta[id].name) || id, icon: (meta[id] && meta[id].icon) || '🧩', remote: true,
    }));
    return [...builtins, ...remotes];
  }

  function renderSubnav() {
    const nav = document.getElementById('eng-subnav');
    if (!nav) return;
    const utils = installedUtilityList();
    nav.innerHTML = `
      <button class="eng-nav-item eng-nav-home${currentId === HOME_ID ? ' active' : ''}" data-util="${HOME_ID}">
        <span class="eng-nav-icon">🏠</span><span class="eng-nav-name">Home</span>
      </button>
      <div class="eng-nav-label">INSTALLED</div>
      <div class="eng-nav-list">` + utils.map(u => `
      <button class="eng-nav-item${currentId === u.id ? ' active' : ''}" data-util="${u.id}"${colorStyle(u.color)} title="${escapeHtml(u.tagline || u.name)}">
        <span class="eng-nav-icon">${u.icon}</span><span class="eng-nav-name">${escapeHtml(u.name)}</span>
      </button>`).join('') + `
      </div>
      <button class="eng-nav-item eng-nav-store${currentId === STORE_ID ? ' active' : ''}" data-util="${STORE_ID}">
        <span class="eng-nav-icon">🛒</span><span class="eng-nav-name">Utility Store</span>
      </button>`;
    nav.querySelectorAll('.eng-nav-item').forEach(b => {
      b.addEventListener('click', () => select(b.dataset.util));
    });
    if (typeof shareView !== 'undefined') shareView.refreshBadge(); // re-attach its unread badge
  }

  // ---- Pane switching -----------------------------------------------------
  function hideAllPanes() {
    document.querySelectorAll('#view-engineering .eng-util-pane').forEach(p => p.classList.remove('active'));
  }
  function showPaneEl(el) { hideAllPanes(); if (el) el.classList.add('active'); }

  async function select(id) {
    // Deactivate the previously shown built-in utility
    if (currentId && BUILTIN[currentId] && currentId !== id) BUILTIN[currentId].deactivate();
    currentId = id;
    renderSubnav();

    if (id === HOME_ID) {
      showPaneEl(document.getElementById('eng-util-home'));
      renderHome();
      return;
    }
    if (id === STORE_ID) {
      showPaneEl(document.getElementById('eng-util-store'));
      renderStore();
      return;
    }
    if (BUILTIN[id]) {
      const pane = document.getElementById(BUILTIN[id].paneId);
      ensurePageHead(pane, BUILTIN[id]);
      showPaneEl(pane);
      BUILTIN[id].activate();
      pushRecent(id);
      return;
    }
    // Remote utility
    pushRecent(id);
    await showRemote(id);
  }

  // ---- Utility Home ---------------------------------------------------------
  // The landing page of the tab: search, "Jump back in" (recently opened) and every
  // installed utility as a tile grouped by category. Hotbar-promoted utilities are listed
  // too (they're hidden from the sub-nav, not uninstalled).
  let homeQuery = '';

  function homeEntries() {
    const installed = getInstalled();
    const meta = getRemoteMeta();
    const builtins = BUILTIN_ORDER.filter(id => installed.includes(id)).map(id => ({ ...BUILTIN[id], cat: CAT_OF[id] || 'community' }));
    const remotes = installed.filter(id => isRemote(id)).map(id => ({
      id, remote: true, cat: 'community',
      name: (meta[id] && meta[id].name) || id, icon: (meta[id] && meta[id].icon) || '🧩',
      tagline: (meta[id] && meta[id].description) || '', description: (meta[id] && meta[id].description) || '',
    }));
    return [...builtins, ...remotes];
  }
  const matches = (u, q) => !q || `${u.name} ${u.tagline || ''} ${u.description || ''}`.toLowerCase().includes(q);

  function tileHtml(u, promoted) {
    return `
      <button class="uh-tile" data-util="${u.id}"${colorStyle(u.color)}>
        <span class="uh-tile-glow"></span>
        <span class="uh-tile-icon">${u.icon || '🧩'}</span>
        <span class="uh-tile-text">
          <span class="uh-tile-name">${escapeHtml(u.name)}${promoted ? '<span class="uh-pin" title="Also on your hotbar">📌</span>' : ''}</span>
          <span class="uh-tile-sub">${escapeHtml(u.tagline || u.description || '')}</span>
        </span>
        <span class="uh-tile-go">→</span>
      </button>`;
  }

  function renderHome() {
    const el = document.getElementById('view-utility-home');
    if (!el) return;
    if (!el.dataset.built) {
      el.innerHTML = `
        <div class="uh">
          <div class="uh-hero">
            <div class="uh-hero-text">
              <h2 class="uh-title">Utilities</h2>
              <div class="uh-sub" id="uh-sub"></div>
            </div>
            <div class="uh-search">
              <span class="uh-search-icon">🔍</span>
              <input id="uh-search" class="uh-search-in" placeholder="Find a utility…" spellcheck="false" autocomplete="off">
            </div>
          </div>
          <div id="uh-body" class="uh-body"></div>
        </div>`;
      el.dataset.built = '1';
      const input = el.querySelector('#uh-search');
      input.addEventListener('input', () => { homeQuery = input.value.trim().toLowerCase(); renderHomeBody(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { const first = el.querySelector('#uh-body .uh-tile'); if (first) select(first.dataset.util); }
        if (e.key === 'Escape') { input.value = ''; homeQuery = ''; renderHomeBody(); }
      });
      el.querySelector('#uh-body').addEventListener('click', (e) => {
        const t = e.target.closest('[data-util]');
        if (t) select(t.dataset.util);
      });
    }
    renderHomeBody();
  }

  function renderHomeBody() {
    const body = document.getElementById('uh-body');
    if (!body) return;
    const all = homeEntries();
    const promoted = getHotbar();
    const sub = document.getElementById('uh-sub');
    if (sub) {
      const nPromoted = all.filter(u => promoted.includes(u.id)).length;
      sub.textContent = `${all.length} installed${nPromoted ? ` · ${nPromoted} on your hotbar` : ''}. Pick one to open it.`;
    }
    const q = homeQuery;
    let html = '';

    if (!q) {
      const byId = new Map(all.map(u => [u.id, u]));
      const recent = getRecent().filter(r => byId.has(r.id)).slice(0, 4);
      if (recent.length) {
        html += `<div class="uh-section"><div class="uh-section-title">Jump back in</div><div class="uh-recent">` +
          recent.map(r => {
            const u = byId.get(r.id);
            return `<button class="uh-recent-card" data-util="${u.id}"${colorStyle(u.color)}>
              <span class="uh-recent-icon">${u.icon || '🧩'}</span>
              <span class="uh-recent-text"><span class="uh-recent-name">${escapeHtml(u.name)}</span>
              <span class="uh-recent-when">Opened ${timeAgo(r.at)}</span></span></button>`;
          }).join('') + `</div></div>`;
      }
    }

    const shown = all.filter(u => matches(u, q));
    for (const [cat, label] of CATEGORIES) {
      const items = shown.filter(u => u.cat === cat);
      if (!items.length) continue;
      html += `<div class="uh-section"><div class="uh-section-title">${label}<span class="uh-count">${items.length}</span></div>
        <div class="uh-grid">${items.map(u => tileHtml(u, promoted.includes(u.id))).join('')}</div></div>`;
    }
    if (q && !shown.length) {
      html += `<div class="uh-empty">No installed utility matches “${escapeHtml(q)}”. <button class="uh-link" data-util="${STORE_ID}">Look in the Utility Store</button></div>`;
    }
    if (!all.length) {
      html += `<div class="uh-empty">Nothing installed yet.</div>`;
    }
    html += `
      <button class="uh-store-card" data-util="${STORE_ID}">
        <span class="uh-store-icon">🛒</span>
        <span class="uh-tile-text"><span class="uh-tile-name">Utility Store</span>
        <span class="uh-tile-sub">Install more built-in tools, or community utilities from GitHub.</span></span>
        <span class="uh-tile-go">→</span>
      </button>`;
    body.innerHTML = html;
  }

  async function showRemote(id) {
    let pane = remotePanes[id];
    if (!pane) {
      pane = document.createElement('div');
      pane.className = 'eng-util-pane';
      pane.id = 'eng-util-' + id;
      document.querySelector('#view-engineering .eng-content').appendChild(pane);
      const lp = await window.api.store.getLocalPath(id);
      if (lp.localPath) {
        const url = await window.api.files.getFileUrl(lp.localPath);
        const iframe = document.createElement('iframe');
        iframe.className = 'eng-remote-frame';
        iframe.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups');
        iframe.src = url;
        pane.appendChild(iframe);
      } else {
        pane.innerHTML = '<div class="kicad-empty">Utility files missing — reinstall from the store.</div>';
      }
      remotePanes[id] = pane;
    }
    showPaneEl(pane);
  }

  // ---- Utility Store ------------------------------------------------------
  let catalogCache = null;

  async function renderStore() {
    const el = document.getElementById('view-utility-store');
    if (!el) return;
    if (!el.dataset.built) {
      el.innerHTML = pageHeadHtml(
        { icon: '🛒', name: 'Utility Store', tagline: 'Install built-in tools or community utilities from GitHub.' },
        '<button id="store-refresh" class="kicad-btn kicad-btn-outline">↻ Refresh</button>') + `
        <div class="store-body">
        <div id="store-status" class="store-status"></div>
        <div class="store-section-title">Built-in</div>
        <div id="store-builtin" class="store-grid"></div>
        <div class="store-section-title">From GitHub</div>
        <div id="store-remote" class="store-grid"></div>
        </div>`;
      el.dataset.built = '1';
      el.querySelector('#store-refresh').addEventListener('click', () => loadCatalog(true));
    }

    // Built-in cards
    document.getElementById('store-builtin').innerHTML =
      BUILTIN_ORDER.map(id => storeCard(BUILTIN[id], false)).join('');
    bindStoreCards(document.getElementById('store-builtin'), null);

    // Remote cards (from cached catalog)
    const remoteWrap = document.getElementById('store-remote');
    const entries = (catalogCache || []).filter(e => !BUILTIN[e.id]);
    if (!catalogCache) {
      remoteWrap.innerHTML = '<div class="kicad-empty">Loading catalog…</div>';
      loadCatalog(false);
    } else if (!entries.length) {
      remoteWrap.innerHTML = '<div class="kicad-empty">No remote utilities available.</div>';
    } else {
      remoteWrap.innerHTML = entries.map(e => storeCard(e, true)).join('');
      bindStoreCards(remoteWrap, entries);
    }
  }

  function storeCard(u, remote) {
    const installed = isInstalled(u.id);
    const ver = u.version ? `<span class="store-ver">v${escapeHtml(u.version)}</span>` : '';
    const state = installed ? '<span class="store-installed">Installed</span>' : '';
    return `
      <div class="store-card${installed ? ' is-installed' : ''}"${colorStyle(u.color)}>
        <div class="store-card-head"><span class="store-card-icon">${u.icon || '🧩'}</span>
          <span class="store-card-titles"><span class="store-card-name">${escapeHtml(u.name)}</span>${ver}</span>${state}</div>
        <div class="store-card-desc">${escapeHtml(u.description || '')}</div>
        <button class="kicad-btn ${installed ? 'kicad-btn-outline' : 'kicad-btn-start'} store-action"
          data-id="${u.id}" data-remote="${remote ? 1 : 0}">${installed ? 'Uninstall' : 'Install'}</button>
      </div>`;
  }

  function bindStoreCards(wrap, entries) {
    wrap.querySelectorAll('.store-action').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        btn.disabled = true;
        if (isInstalled(id)) {
          await uninstall(id);
        } else {
          const entry = entries ? entries.find(e => e.id === id) : null;
          await install(id, entry);
        }
        btn.disabled = false;
      });
    });
  }

  async function loadCatalog(force) {
    const status = document.getElementById('store-status');
    if (status) status.textContent = 'Fetching catalog…';
    try {
      const res = await window.api.store.fetchCatalog();
      if (res.error) {
        catalogCache = catalogCache || [];
        if (status) status.textContent = 'Catalog unavailable: ' + res.error;
      } else {
        catalogCache = res.utilities || [];
        if (status) status.textContent = `${catalogCache.length} utilit${catalogCache.length === 1 ? 'y' : 'ies'} in catalog.`;
      }
    } catch (e) {
      catalogCache = catalogCache || [];
      if (status) status.textContent = 'Catalog error: ' + e.message;
    }
    renderStore();
  }

  function escapeHtml(str) { const d = document.createElement('div'); d.textContent = str == null ? '' : str; return d.innerHTML; }

  // ---- Public API (called from app.js view router) ------------------------
  return {
    // Clicking the Utilities tab always lands on Utility Home (callers that want a specific
    // utility call select(id) right after, e.g. window.openEngineeringUtility).
    activate() {
      select(HOME_ID);
    },
    deactivate() {
      if (currentId && BUILTIN[currentId]) BUILTIN[currentId].deactivate();
    },
    // ---- Hotbar integration -------------------------------------------------
    select(id) { return select(id); },           // open a utility directly (from a hotbar tab)
    meta(id) { return metaOf(id); },              // { id, name, icon } for building a tab
    listInstalled() { return getInstalled().map(metaOf); }, // for the hotbar editor
    refresh() { renderSubnav(); },                // re-render sub-nav after promote/demote
  };
})();
