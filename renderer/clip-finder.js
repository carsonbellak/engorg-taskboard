// Clip Finder utility — a guided flow that walks you from nothing to ready-to-post Shorts.
//
// Screens (the stepper at the top; each one moves you on by itself when it's done):
//   setup    → API key, yt-dlp, ffmpeg, the Python finishing tools. Polls while something is
//              missing (winget installs finish outside the app) and advances when all are ✓.
//   channels → watchlist: paste links / @handles, drop or import a CSV, tags, keywords.
//   find     → one big "Find clips" button + the daily auto-run switch; advances to pick.
//   pick     → today's ranked picks; click moments to add them to the tray (the best moment
//              of every pick is pre-selected; All / Clear in the tray), edit each hook, then "Make N clips".
//   make     → for each selected moment: download the section (yt-dlp) → finish it
//              (vertical + captions + hook, ipc/clip_finish.py). Advances to done.
//   done     → the finished vertical clips with previews, play / show / Video Studio.
//   settings → ⚙: key, tools, daily run, clip folder, caption style, scoring knobs.
//
// All the work lives in main (window.api.clipFinder.* → ipc/clip-finder.js); this file only
// keeps the flow state and renders it. The title bar's "✂️ Clips" button opens it (openAt).
// Desktop-only utility.

const clipFinder = (() => {
  // ---- state ----------------------------------------------------------------
  let root = null;
  let mounted = false;
  let active = false;
  let st = null;            // clipFinder:getState (incl. results + downloads)
  let fin = null;           // clipFinder:finishStatus (python / packages / style opts)
  let step = null;          // current screen
  let prog = null;          // { pct, label } while a find run is going
  let lastError = '';
  let addMsg = null, imp = null, impBusy = null, impMsg = null;
  let watchFilter = '';
  let finInstall = null;    // { line } while installing the finishing tools, { error } on failure
  const clips = {};         // moment key → { path } once downloaded
  const sel = new Map();    // moment key → { key, id, start, end, title, hook, rank }
  let selFor = null;        // results.runAt the selection belongs to
  let make = null;          // { items: [...], running, cancelled }
  let yt = null;            // clipFinder:ytStatus (connection, posting options, upload queue)
  let ap = null;            // clipFinder:autopilotStatus (main keeps the schedule full by itself)
  const upPct = {};         // upload qid → percent while uploading
  const HOOKS_KEY = 'engorg_clip_out_hooks'; // finished file → the hook it was made with
  function hookOf(out) { try { return (JSON.parse(localStorage.getItem(HOOKS_KEY) || '{}') || {})[out]; } catch (_) { return undefined; } }
  function rememberHook(out, hook) {
    try { const m = JSON.parse(localStorage.getItem(HOOKS_KEY) || '{}') || {}; m[out] = hook; localStorage.setItem(HOOKS_KEY, JSON.stringify(m)); } catch (_) {}
  }
  let pollTimer = null;
  let pollSig = '';
  const SEL_KEY = 'engorg_clip_sel2'; // v2: selections now start with every pick, not the top 5
  const WATCH_MAX_ROWS = 300;
  const COLORS = ['#FFD400', '#39FF14', '#00E5FF', '#FF4FD8', '#FFFFFF'];
  const STEPS = [
    ['setup', 'Set up'], ['channels', 'Channels'], ['find', 'Find'],
    ['pick', 'Pick moments'], ['make', 'Make clips'], ['done', 'Post'],
  ];

  const $ = (s) => root && root.querySelector(s);
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; };
  const api = () => window.api.clipFinder;
  const hasApi = () => !!(window.api && window.api.clipFinder);

  // ---- formatting -------------------------------------------------------------
  function fmtNum(n) {
    if (n == null || !Number.isFinite(+n)) return '–';
    n = +n;
    if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(Math.round(n));
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.round(+sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }
  const fmtAge = (h) => (h < 1 ? Math.round(h * 60) + ' min' : h < 48 ? Math.round(h) + 'h' : Math.round(h / 24) + 'd');
  const fmtWhen = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const hourLabel = (h) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' });
  const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

  function sizeWeight(subs, tag) {
    const K = (st && st.knobs) || {};
    if (tag === 'favorite') return 1;
    if (tag === 'saturated') return K.floor;
    if (!(subs >= K.penaltyStart)) return 1;
    return Math.max(K.floor, Math.pow(0.5, (subs - K.penaltyStart) / Math.max(1, K.halfLife)));
  }

  // ---- derived state ------------------------------------------------------------
  const setupDone = () => !!(st && st.hasKey && st.ytdlp.ok && st.ffmpeg.ok && fin && fin.ready);
  const hasChannels = () => !!(st && (st.channels.length || st.keywords.length));
  const picks = () => (st && st.results && st.results.picks) || [];
  const freshResults = () => !!(st && st.results && st.results.picks && Date.now() - st.results.runAt < 20 * 3600e3);
  function madeToday() {
    const ids = new Set(picks().map(p => p.id));
    const out = new Map();
    for (const d of (st && st.downloads) || []) if (d.finished && ids.has(d.id)) out.set(d.finished, { out: d.finished, title: hookOf(d.finished) || d.title, hook: hookOf(d.finished), srcTitle: d.title, key: d.key, id: d.id });
    for (const it of (make && make.items) || []) if (it.out) out.set(it.out, { out: it.out, title: it.hook || it.title, hook: it.hook, srcTitle: it.title, channel: it.channel, key: it.key, id: it.id, cta: it.cta, hashtags: it.hashtags });
    return [...out.values()];
  }
  function autoStep() {
    if (!st) return 'setup';
    if (make && make.running) return 'make';
    if (prog) return 'find';
    if (!setupDone()) return 'setup';
    if (!hasChannels()) return 'channels';
    if (!freshResults()) return 'find';
    return 'pick';
  }
  function stepEnabled(id) {
    if (!st) return id === 'setup';
    switch (id) {
      case 'setup': case 'settings': return true;
      case 'channels': return !!st.hasKey;
      case 'find': return !!st.hasKey && hasChannels();
      case 'pick': return picks().length > 0;
      case 'make': return !!(make && make.items.length);
      case 'done': return madeToday().length > 0;
      default: return false;
    }
  }
  function stepDone(id) {
    if (!st) return false;
    switch (id) {
      case 'setup': return setupDone();
      case 'channels': return hasChannels();
      case 'find': return freshResults();
      case 'pick': return sel.size > 0 || madeToday().length > 0;
      case 'make': return !!(make && !make.running && make.items.some(i => i.state === 'done'));
      default: return false;
    }
  }

  // ---- selection (persisted per run) ----------------------------------------------
  function saveSel() {
    try { localStorage.setItem(SEL_KEY, JSON.stringify({ runAt: selFor, items: [...sel.values()] })); } catch (_) {}
  }
  function seedSelection() {
    const r = st && st.results;
    if (!r || !r.picks || selFor === r.runAt) return;
    sel.clear();
    selFor = r.runAt;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SEL_KEY) || 'null'); } catch (_) {}
    if (saved && saved.runAt === r.runAt) {
      for (const it of saved.items || []) sel.set(it.key, it);
      return;
    }
    // Pre-select the best moment of every pick that isn't made yet.
    const made = new Set(((st.downloads) || []).filter(d => d.finished).map(d => d.key));
    for (const p of r.picks) {
      const m = (p.moments || [])[0];
      if (!m) continue;
      const key = `${p.id}_${m.start}`;
      if (!made.has(key)) sel.set(key, { key, id: p.id, start: m.start, end: m.end, title: p.title, hook: p.title.slice(0, 90), rank: p.rank, channel: p.channelTitle });
    }
    saveSel();
  }

  // ---- data -------------------------------------------------------------------
  async function refresh() {
    if (!hasApi()) return;
    try {
      const [s, f, y, a] = await Promise.all([api().getState(), api().finishStatus(false), api().ytStatus(),
        api().autopilotStatus ? api().autopilotStatus().catch(() => null) : null]);
      st = s; fin = f; yt = y; ap = a;
    } catch (e) { lastError = e.message; }
    if (st && st.running) prog = st.running;
    for (const d of (st && st.downloads) || []) clips[d.key] = { path: d.path, finished: d.finished };
    seedSelection();
    render();
  }
  function go(s) {
    step = s;
    render();
    const b = $('#cf-body');
    if (b) b.scrollTop = 0;
  }

  // ---- shell ------------------------------------------------------------------
  function mount(container) {
    if (mounted && root === container) return;
    root = container;
    mounted = true;
    root.innerHTML = `
      <div class="cf cfs">
        <div class="cfs-top">
          <div class="cfs-steps" id="cfs-steps"></div>
          <button class="cfs-gear" data-act="goto" data-step="settings" title="Settings">⚙</button>
        </div>
        <div class="cf-body cfs-body" id="cf-body"></div>
      </div>`;
    const shell = root.querySelector('.cfs');
    shell.addEventListener('click', onClick);
    shell.addEventListener('change', onChange);
    shell.addEventListener('keydown', onKey);
    shell.addEventListener('input', onInput);
    // Drop a CSV/TSV/TXT anywhere on the pane to import channels.
    const body = $('#cf-body');
    body.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      body.classList.add('cf-drop');
    });
    body.addEventListener('dragleave', (e) => { if (e.target === body) body.classList.remove('cf-drop'); });
    body.addEventListener('drop', (e) => {
      body.classList.remove('cf-drop');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      const p = api().pathForFile(f);
      if (p) startImport(p);
    });
  }

  function render() {
    if (!root) return;
    const steps = $('#cfs-steps');
    if (steps) {
      steps.innerHTML = STEPS.map(([id, label], i) => {
        const done = stepDone(id), en = stepEnabled(id);
        return `${i ? '<span class="cfs-step-sep"></span>' : ''}<button class="cfs-step${step === id ? ' cur' : ''}${done ? ' done' : ''}"
          data-act="goto" data-step="${id}" ${en ? '' : 'disabled'}><span class="cfs-step-n">${done ? '✓' : i + 1}</span><span class="cfs-step-l">${label}</span></button>`;
      }).join('');
    }
    const gear = root.querySelector('.cfs-gear');
    if (gear) gear.classList.toggle('cur', step === 'settings');
    const body = $('#cf-body');
    if (!st) { body.innerHTML = '<div class="kicad-empty">Loading…</div>'; return; }
    if (!step) step = autoStep();
    const scroll = body.scrollTop;
    const html = {
      setup: setupHtml, channels: channelsHtml, find: findHtml, pick: pickHtml,
      make: makeHtml, done: doneHtml, settings: settingsHtml,
    }[step] || findHtml;
    body.innerHTML = html();
    body.scrollTop = scroll;
    if (step === 'done') hydrateVideos();
    managePolling();
  }

  function banner(html, btns = '', cls = '') {
    return `<div class="cf-banner ${cls}"><div>${html}</div>${btns ? `<div class="cf-banner-btns">${btns}</div>` : ''}</div>`;
  }
  const errBanner = () => (lastError ? banner(esc(lastError), '', 'cf-banner-err') : '');

  // ---- 1 · Setup ----------------------------------------------------------------
  function checkItem(n, ok, title, sub, body) {
    return `<div class="cfs-check${ok ? ' ok' : ''}">
      <div class="cfs-check-dot">${ok ? '✓' : n}</div>
      <div class="cfs-check-main">
        <div class="cfs-check-title">${title}</div>
        <div class="cfs-check-sub">${sub}</div>
        ${ok ? '' : `<div class="cfs-check-body">${body}</div>`}
      </div></div>`;
  }
  function setupHtml() {
    const keyBody = `
      <div class="cf-row">
        <input id="cf-key-in" type="password" class="kicad-input cf-key-in" placeholder="Paste your key (starts with AIza…)" autocomplete="off" spellcheck="false">
        <button class="kicad-btn kicad-btn-start cf-sm" data-act="save-key">Save key</button>
      </div>
      <div class="cf-hint" id="cf-key-msg"></div>
      ${keyGuideHtml(true)}`;
    let finBody;
    if (finInstall && finInstall.line) finBody = `<div class="cfs-working"><span class="cfs-spin"></span><span id="cf-install-line">${esc(finInstall.line)}</span></div>`;
    else if (fin && !fin.python.ok) finBody = `<button class="kicad-btn kicad-btn-start cf-sm" data-act="fin-install">Install Python</button><span class="cf-hint"> Accept in the window that opens; this page notices when it's done.</span>`;
    else finBody = `${finInstall && finInstall.error ? `<div class="cf-err">${esc(finInstall.error)}</div>` : ''}<button class="kicad-btn kicad-btn-start cf-sm" data-act="fin-install">Install</button><span class="cf-hint"> About 300 MB, in the background.</span>`;
    const all = setupDone();
    return `
      <div class="cfs-screen cfs-narrow">
        <h2 class="cfs-title">Let's get Clip Finder ready</h2>
        <p class="cfs-lead">Four free pieces, one click each. This page moves on by itself once they're all ✓.</p>
        ${errBanner()}
        <div class="cfs-checklist">
          ${checkItem(1, st.hasKey, 'YouTube Data API key', st.hasKey ? `Saved (ends in ${esc(st.keyHint)})` : 'Lets Clip Finder read view counts and comments. Free, 10,000 units a day.', keyBody)}
          ${checkItem(2, st.ytdlp.ok, 'yt-dlp', st.ytdlp.ok ? `Version ${esc(st.ytdlp.version)}` : 'Reads the “Most replayed” graph and downloads the moments.',
            '<button class="kicad-btn kicad-btn-start cf-sm" data-act="install-ytdlp">Install yt-dlp</button><span class="cf-hint"> Accept in the window that opens; this page notices when it’s done.</span>')}
          ${checkItem(3, st.ffmpeg.ok, 'ffmpeg', st.ffmpeg.ok ? 'Found' : 'Cuts the moments and renders the finished video.',
            '<button class="kicad-btn kicad-btn-start cf-sm" data-act="install-ffmpeg">Install ffmpeg</button><span class="cf-hint"> Accept in the window that opens.</span>')}
          ${checkItem(4, !!(fin && fin.ready), 'Captions and face tracking',
            fin && fin.ready ? `Ready (Python ${esc(fin.python.version || '')})` : 'Free speech-to-text (Whisper) and face tracking (OpenCV) that run on this PC.', finBody)}
        </div>
        ${all ? `<div class="cfs-next"><button class="kicad-btn kicad-btn-start cfs-big" data-act="auto">All set, continue →</button></div>` : ''}
      </div>`;
  }
  function keyGuideHtml(open) {
    return `<details class="cf-guide"${open ? ' open' : ''}>
      <summary>How to get a key (about 2 minutes)</summary>
      <ol>
        <li><button class="cf-link" data-act="key-help">Open the YouTube Data API page</button> in Google Cloud Console and sign in. Pick any project in the top bar, or make a new one.</li>
        <li>Press <b>Enable</b>. If it says <b>Disable API</b> instead, it's already on.</li>
        <li>In the left menu, open <b>Credentials</b>, then <b>+ Create credentials → API key</b>.</li>
        <li>Copy the new key (it starts with <code>AIza</code>). Don't reuse the "auto created by Firebase" keys; they're limited to other APIs.</li>
        <li>Optional but safer: open the key, set <b>API restrictions → Restrict key → YouTube Data API v3</b>, and Save.</li>
        <li>Paste it above and press <b>Save key</b>.</li>
      </ol>
    </details>`;
  }
  // While setup is open and something is missing, re-check every 6 s (winget installs finish
  // outside the app). Only re-renders when a status actually changed, so typing isn't lost.
  function managePolling() {
    const want = active && step === 'setup' && st && !setupDone();
    if (want && !pollTimer) {
      pollSig = statusSig();
      pollTimer = setInterval(pollSetup, 6000);
    } else if (!want && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }
  const statusSig = () => JSON.stringify([st && st.hasKey, st && st.ytdlp.ok, st && st.ffmpeg.ok, fin && fin.ready, fin && fin.python.ok]);
  async function pollSetup() {
    if (!st || (finInstall && finInstall.line)) return;
    if (!st.ytdlp.ok || !st.ffmpeg.ok) await api().toolStatus(true);
    if (!fin || !fin.ready) fin = await api().finishStatus(true);
    st = await api().getState();
    const sig = statusSig();
    if (sig === pollSig) return;
    pollSig = sig;
    if (setupDone()) go(autoStep()); else render();
  }

  // ---- 2 · Channels ---------------------------------------------------------------
  function channelsHtml() {
    const n = st.channels.length;
    const msg = addMsg ? `<div class="cf-addmsg">${addMsg.ok.map(t => `<div class="cf-ok">Added ${esc(t)}</div>`).join('')}${addMsg.err.map(t => `<div class="cf-err">${esc(t)}</div>`).join('')}</div>` : '';
    const kws = st.keywords.map((k, i) => `<span class="cf-kw">${esc(k)}<button data-act="rm-kw" data-i="${i}" title="Remove">✕</button></span>`).join('');
    return `
      <div class="cfs-screen">
        <h2 class="cfs-title">Which channels should it watch?</h2>
        <p class="cfs-lead">Paste channel links or @handles, or drop a CSV anywhere here. 100–200 mid-size channels in one niche works best.</p>
        ${errBanner()}
        <div class="cfs-add">
          <textarea id="cf-add-in" class="kicad-input cfs-add-in" rows="3" spellcheck="false"
            placeholder="https://youtube.com/@channel&#10;@another&#10;UCxxxxxxxxxxxxxxxxxxxxxx"></textarea>
          <div class="cfs-add-side">
            <button class="kicad-btn kicad-btn-start cf-sm" data-act="add-ch">Add</button>
            <button class="kicad-btn kicad-btn-outline cf-sm" data-act="import">📄 Import CSV…</button>
            <select id="cf-add-tag" class="kicad-input cf-select" title="How these channels are weighted">
              <option value="normal">Normal</option>
              <option value="favorite">⭐ Favorite</option>
              <option value="saturated">Saturated</option>
            </select>
          </div>
        </div>
        ${msg}
        ${importHtml()}
        <div class="cf-section">
          <div class="cf-h">${plural(n, 'channel')} <span class="cf-muted">saved on this PC</span>
            <span class="cf-spacer"></span>
            ${n > 8 ? `<input id="cf-watch-filter" class="kicad-input cf-filter" placeholder="Search" value="${esc(watchFilter)}" spellcheck="false">` : ''}
            ${n ? '<button class="kicad-btn kicad-btn-outline cf-xs" data-act="clear-ch">Remove all</button>' : ''}
          </div>
          <div id="cf-chan-list">${chanRowsHtml()}</div>
          <div class="cf-hint"><b>Favorite</b> = never penalized for size (big podcasts you want anyway). <b>Saturated</b> = lowest weight (over-clipped streamers).</div>
        </div>
        <details class="cf-section cfs-more"${st.keywords.length ? ' open' : ''}>
          <summary class="cf-h">Search keywords <span class="cf-muted">optional, finds channels you don't follow yet</span></summary>
          <div class="cf-kws">${kws}
            <input id="cf-kw-in" class="kicad-input cf-kw-in" placeholder="Type a keyword and press Enter" spellcheck="false">
          </div>
          <div class="cf-hint">Each keyword costs 100 of your ${fmtNum(st.quota.limit)} free daily units per run.</div>
        </details>
        <div class="cfs-next">
          <span class="cf-hint">About ${st.quota.estimate} quota units per run.</span>
          <button class="kicad-btn kicad-btn-start cfs-big" data-act="goto" data-step="find" ${hasChannels() ? '' : 'disabled'}>Continue →</button>
        </div>
      </div>`;
  }
  function chanRowsHtml() {
    const q = watchFilter;
    const all = [...st.channels].sort((a, b) => (b.subs || 0) - (a.subs || 0));
    const chans = q ? all.filter(c => `${c.title} ${c.handle || ''} ${c.id}`.toLowerCase().includes(q)) : all;
    if (!chans.length) return `<div class="kicad-empty">${all.length ? 'No channel matches that search.' : 'No channels yet.'}</div>`;
    const more = chans.length > WATCH_MAX_ROWS ? `<div class="cf-hint cf-more">Showing ${WATCH_MAX_ROWS} of ${chans.length.toLocaleString()}. Search to find the rest.</div>` : '';
    return chans.slice(0, WATCH_MAX_ROWS).map(c => {
      const w = sizeWeight(c.subs || 0, c.tag);
      const seg = [['normal', 'Normal'], ['favorite', '⭐'], ['saturated', 'Saturated']].map(([t, l]) =>
        `<button class="cf-seg${(c.tag || 'normal') === t ? ' active' : ''}" data-act="tag" data-ch="${esc(c.id)}" data-tag="${t}" title="${t}">${l}</button>`).join('');
      return `<div class="cf-chan">
        ${c.thumb ? `<img class="cf-chan-img" src="${esc(c.thumb)}" alt="">` : '<span class="cf-chan-img"></span>'}
        <div class="cf-chan-main">
          <button class="cf-link cf-chan-name" data-act="channel" data-ch="${esc(c.id)}">${esc(c.title)}</button>
          <div class="cf-chan-sub">${esc(c.handle || '')}${c.handle ? ' · ' : ''}${fmtNum(c.subs)} subs${w < 1 ? ` · <span class="cf-hot" title="Big-channel penalty">×${w.toFixed(2)}</span>` : ''}</div>
        </div>
        <div class="cf-segs">${seg}</div>
        <button class="cf-x" data-act="remove-ch" data-ch="${esc(c.id)}" title="Remove">✕</button>
      </div>`;
    }).join('') + more;
  }
  function importHtml() {
    if (impBusy) return `<div class="cf-section cf-import"><div class="cfs-working"><span class="cfs-spin"></span>Importing… <span id="cf-imp-prog">${impBusy.done.toLocaleString()} of ${impBusy.total.toLocaleString()}</span></div></div>`;
    if (!imp) return impMsg ? `<div class="cf-addmsg">${(impMsg.ok || []).map(t => `<div class="cf-ok">${esc(t)}</div>`).join('')}${(impMsg.err || []).map(t => `<div class="cf-err">${esc(t)}</div>`).join('')}</div>` : '';
    const n = (x) => Number(x).toLocaleString();
    const defMax = +(st.knobs.penaltyStart / 1e6).toFixed(1);
    return `
      <div class="cf-section cf-import">
        <div class="cf-h">📄 ${esc(imp.file)}: ${n(imp.total)} channels</div>
        <div class="cf-imp-stats">
          ${imp.withId ? `<span>${n(imp.withId)} with channel IDs (free)</span>` : ''}
          ${imp.needLookup ? `<span>${n(imp.needLookup)} to look up (${n(imp.needLookup)} units)</span>` : ''}
          ${imp.already ? `<span>${n(imp.already)} already added</span>` : ''}
        </div>
        <div class="cf-imp-sample">${imp.sample.map(s => `<span class="cf-chip">${esc(s.title)}${s.subs != null ? ` · ${fmtNum(s.subs)}` : ''}</span>`).join('')}</div>
        <div class="cf-row">
          <label class="cf-check">Tag them <select id="cf-imp-tag" class="kicad-input cf-select">
            <option value="normal">Normal</option><option value="favorite">⭐ Favorite</option><option value="saturated">Saturated</option></select></label>
          ${imp.overPenalty ? `<label class="cf-check">${n(imp.overPenalty)} over ${defMax}M subs: <select id="cf-imp-big" class="kicad-input cf-select">
            <option value="keep">import, ranked lower</option><option value="saturated">import as Saturated</option><option value="skip">don't import</option></select></label>` : ''}
          <span class="cf-spacer"></span>
          <button class="kicad-btn kicad-btn-outline cf-sm" data-act="imp-cancel">Cancel</button>
          <button class="kicad-btn kicad-btn-start cf-sm" data-act="imp-go">Import ${n(imp.total)}</button>
        </div>
      </div>`;
  }
  async function startImport(filePath) {
    impMsg = null;
    const r = await api().readImport(filePath || undefined);
    if (!r) return;
    step = 'channels';
    if (r.error) { impMsg = { err: [r.error] }; imp = null; render(); return; }
    imp = r;
    render();
  }
  async function commitImport() {
    const opts = { tag: ($('#cf-imp-tag') || {}).value || 'normal', bigMode: ($('#cf-imp-big') || {}).value || 'keep' };
    impBusy = { done: 0, total: imp.total };
    render();
    const r = await api().commitImport(opts);
    impBusy = null;
    imp = null;
    if (r.error) impMsg = { err: [r.error] };
    else {
      const parts = [`Added ${plural(r.added, 'channel')}.`];
      if (r.skippedBig) parts.push(`Skipped ${r.skippedBig.toLocaleString()} big ones.`);
      if (r.markedSat) parts.push(`${r.markedSat.toLocaleString()} marked Saturated.`);
      if (r.skippedDup) parts.push(`${r.skippedDup.toLocaleString()} were already there.`);
      impMsg = { ok: [parts.join(' ')], err: r.failedCount ? [`${r.failedCount} couldn't be added:`, ...r.failed] : [] };
    }
    await refresh();
  }
  async function addChannels() {
    const input = $('#cf-add-in');
    const text = input && input.value.trim();
    if (!text) return;
    const btn = root.querySelector('[data-act="add-ch"]');
    btn.disabled = true; btn.textContent = 'Adding…';
    const r = await api().addChannels(text, $('#cf-add-tag').value);
    addMsg = r.error ? { ok: [], err: [r.error] } : { ok: r.added.map(c => c.title), err: r.errors };
    await refresh();
    const i2 = $('#cf-add-in');
    if (i2 && r.errors && r.errors.length) i2.value = text;
  }

  // ---- 3 · Find -------------------------------------------------------------------
  function findHtml() {
    const r = st.results;
    if (prog) {
      return `<div class="cfs-screen cfs-center">
        <div class="cfs-hero-icon cfs-pulse">🔎</div>
        <h2 class="cfs-title">Finding today's clips…</h2>
        <div class="cfs-bigbar"><div class="cfs-bigbar-fill" id="cfs-find-fill" style="width:${Math.round(prog.pct)}%"></div></div>
        <div class="cfs-lead" id="cfs-find-label">${esc(prog.label || '')}</div>
        <p class="cf-hint">Usually about a minute. You can leave this page; it keeps going.</p>
        <button class="kicad-btn kicad-btn-outline cf-sm" data-act="cancel-run">Cancel</button>
      </div>`;
    }
    const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === st.runHour ? ' selected' : ''}>${hourLabel(h)}</option>`).join('');
    return `
      <div class="cfs-screen cfs-center">
        <div class="cfs-hero-icon">🔎</div>
        <h2 class="cfs-title">Find today's clips</h2>
        <p class="cfs-lead">Checks ${plural(st.channels.length, 'channel')}${st.keywords.length ? ` and ${plural(st.keywords.length, 'keyword')}` : ''} for uploads from the last ${st.knobs.lookbackHours} hours, ranks them against each channel's normal, and finds the moments worth cutting.</p>
        ${errBanner()}
        <button class="kicad-btn kicad-btn-start cfs-big cfs-huge" data-act="run">▶ Find clips</button>
        <div class="cf-hint">About ${st.quota.estimate} of your ${fmtNum(st.quota.limit)} free daily units · ${fmtNum(st.quota.used)} used today</div>
        ${ap && ap.on ? '' : `<label class="cfs-auto">
          <input type="checkbox" id="cf-auto" ${st.autoRun ? 'checked' : ''}>
          Do this automatically every day after <select id="cf-hour" class="kicad-input cf-select">${hours}</select> and notify me
        </label>`}
        <div class="cfs-ap-wrap">${apCardHtml(false)}</div>
        ${r && r.picks ? `<div class="cfs-last">Last run ${esc(fmtWhen(r.runAt))}: ${plural(r.picks.length, 'pick')}
          <button class="cf-link" data-act="goto" data-step="pick">See them →</button></div>` : ''}
      </div>`;
  }
  async function startRun() {
    lastError = '';
    if (st && !st.hasKey) { lastError = 'Add your YouTube Data API key first.'; go('setup'); return; }
    prog = { pct: 0, label: 'Starting' };   // before invoking: an instant failure sends done first
    go('find');
    const r = await api().run();
    if (r && r.error) { prog = null; lastError = r.error; render(); }
  }

  // ---- 4 · Pick ---------------------------------------------------------------------
  const PARTS = [
    ['outlier', 'Views vs normal'], ['engagement', 'Engagement'], ['discussion', 'Discussion'],
    ['replays', 'Replay peaks'], ['timestamps', 'Timestamps / chat'],
  ];
  const SRC = { replay: ['🔥', 'Most replayed'], comments: ['💬', 'Timestamped in the comments'], chat: ['📺', 'Chat spike'] };

  function pickHtml() {
    const r = st.results;
    if (!r || !r.picks) return findHtml();
    const stale = !freshResults();
    const list = r.picks.length
      ? r.picks.map(pickCardHtml).join('')
      : '<div class="kicad-empty">Nothing passed the filters. Try more channels, or a longer look-back in ⚙ Settings.</div>';
    return `
      <div class="cfs-pick">
        <div class="cfs-pick-main">
          <div class="cfs-headrow">
            <h2 class="cfs-title">Pick the moments to clip</h2>
            <span class="cf-muted">${stale ? '⚠ ' : ''}${esc(fmtWhen(r.runAt))} · ${plural(r.picks.length, 'pick')}</span>
            <span class="cf-spacer"></span>
            <button class="kicad-btn kicad-btn-outline cf-xs" data-act="run">↻ Find again</button>
          </div>
          <p class="cfs-lead">Click a moment to add it to your clips. 🔥 = most replayed, 💬 = people timestamped it, 📺 = chat went off.</p>
          ${errBanner()}
          ${r.warnings && r.warnings.length ? `<details class="cf-warn"><summary>${plural(r.warnings.length, 'warning')}</summary><ul>${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
          <div class="cfs-cards">${list}</div>
        </div>
        ${trayHtml()}
      </div>`;
  }
  function pickCardHtml(p) {
    const ratio = p.outlierX != null ? `<b class="${p.outlierX >= 2 ? 'cf-hot' : ''}">${p.outlierX >= 10 ? Math.round(p.outlierX) : p.outlierX.toFixed(1)}×</b> its normal` : 'new channel';
    const kind = [p.isPodcast ? '🎙 Podcast' : '', p.isStream ? '📺 Stream' : ''].filter(Boolean).join(' · ');
    const tag = p.tag === 'favorite' ? ' <span class="cf-chip cf-chip-fav">⭐</span>' : p.tag === 'saturated' ? ' <span class="cf-chip cf-chip-sat">Saturated</span>' : '';
    const found = p.source === 'search' ? ` <button class="cf-link" data-act="watch-ch" data-ch="${esc(p.channelId)}" title="Add this channel to your watchlist">+ watch channel</button>` : '';
    const moments = (p.moments || []).length
      ? p.moments.map(m => momentChip(p, m)).join('')
      : '<span class="cf-none">No standout moment. <button class="cf-link" data-act="watch" data-id="' + esc(p.id) + '" data-t="0">Skim it</button></span>';
    const bars = PARTS.map(([k, label]) => {
      const v = p.parts[k];
      return `<div class="cf-part${v == null ? ' cf-part-na' : ''}"><span class="cf-part-lbl">${label}</span>
        <span class="cf-part-track"><span class="cf-part-fill" style="width:${v == null ? 0 : Math.round(v * 100)}%"></span></span>
        <span class="cf-part-val">${v == null ? '–' : Math.round(v * 100)}</span></div>`;
    }).join('');
    return `
      <div class="cfs-card">
        <img class="cfs-thumb" src="${esc(p.thumb)}" alt="" data-act="watch" data-id="${esc(p.id)}" data-t="0" title="Watch on YouTube">
        <div class="cfs-card-main">
          <div class="cfs-card-title"><span class="cfs-rank">#${p.rank}</span>${p.isNew ? '<span class="cf-new">NEW</span>' : ''} ${esc(p.title)}</div>
          <div class="cf-meta"><button class="cf-link" data-act="channel" data-ch="${esc(p.channelId)}">${esc(p.channelTitle)}</button>
            <span>${fmtNum(p.subs)} subs</span>${tag}${found}</div>
          <div class="cf-stats">${fmtNum(p.views)} views · ${ratio} · ${fmtAge(p.ageH)} old · ${fmtClock(p.dur)}${kind ? ' · ' + kind : ''}</div>
          ${heatmapSvg(p)}
          <div class="cfs-moments">${moments}</div>
          <details class="cfs-why"><summary>Why this pick</summary><div class="cf-parts">${bars}</div>
            ${p.size < 1 ? `<div class="cf-hint">Big-channel penalty ×${p.size.toFixed(2)}</div>` : ''}</details>
        </div>
        <div class="cf-score" title="0–100 from views vs normal, engagement, discussion, replay peaks and timestamps/chat">
          <div class="cf-score-num">${Math.round(p.score * 100)}</div><div class="cf-score-lbl">score</div>
        </div>
      </div>`;
  }
  function momentChip(p, m) {
    const key = `${p.id}_${m.start}`;
    const on = sel.has(key);
    const made = clips[key] && clips[key].finished;
    const icons = m.srcs.map(s => (SRC[s] || ['•'])[0]).join('');
    const tip = m.srcs.map(s => (SRC[s] || ['', s])[1]).join(', ') + (m.chapter ? ` · ${m.chapter}` : '');
    return `<span class="cfs-mwrap">
      <button class="cfs-moment${on ? ' on' : ''}${made ? ' made' : ''}" data-act="toggle" data-key="${esc(key)}" data-id="${esc(p.id)}" data-s="${m.start}" data-e="${m.end}" title="${esc(tip)}">
        <span class="cfs-mcheck">${on ? '✓' : made ? '✓' : '+'}</span>${icons} ${fmtClock(m.start)}–${fmtClock(m.end)}${made && !on ? ' · made' : ''}
      </button><button class="cfs-mwatch" data-act="watch" data-id="${esc(p.id)}" data-t="${m.start}" title="Watch this moment on YouTube">▶</button></span>`;
  }
  function heatmapSvg(p) {
    if (!p.curve || p.curve.length < 2 || !p.dur) return '';
    const n = p.curve.length, W = 1000, H = 30;
    const pts = p.curve.map((v, i) => `${(i / (n - 1) * W).toFixed(1)},${(H - 2 - v * (H - 4)).toFixed(1)}`);
    const shades = (p.moments || []).map(m => {
      const on = sel.has(`${p.id}_${m.start}`);
      return `<rect x="${(m.start / p.dur * W).toFixed(1)}" y="0" width="${Math.max(5, (m.end - m.start) / p.dur * W).toFixed(1)}" height="${H}" class="cf-hm-moment${on ? ' on' : ''}"/>`;
    }).join('');
    return `<svg class="cf-heatmap" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" data-act="heat" data-id="${esc(p.id)}" data-dur="${p.dur}">
      <title>Most replayed. Click to watch from there.</title>${shades}
      <path class="cf-hm-area" d="M0,${H} L${pts.join(' L')} L${W},${H} Z"/><polyline class="cf-hm-line" points="${pts.join(' ')}"/></svg>`;
  }
  function trayHtml() {
    const items = [...sel.values()].sort((a, b) => (a.rank || 99) - (b.rank || 99) || a.start - b.start);
    return `
      <aside class="cfs-tray">
        <div class="cfs-tray-title">Your clips <span class="cfs-tray-n">${items.length}</span><span class="cf-spacer"></span>
          <button class="cf-link cfs-tray-act" data-act="sel-all" title="Best moment of every pick">All</button>
          ${items.length ? '<button class="cf-link cfs-tray-act" data-act="sel-none">Clear</button>' : ''}</div>
        ${items.length ? items.map(it => `
          <div class="cfs-tray-item">
            <div class="cfs-tray-head"><span class="cfs-rank">#${it.rank || '–'}</span>
              <span class="cfs-tray-name" title="${esc(it.title)}">${esc(it.title)}</span>
              <button class="cf-x" data-act="unsel" data-key="${esc(it.key)}" title="Remove">✕</button></div>
            <div class="cf-muted cfs-tray-time">${fmtClock(it.start)}–${fmtClock(it.end)}</div>
            <input class="kicad-input cfs-hook" data-selhook="${esc(it.key)}" value="${esc(it.hook || '')}" placeholder="Hook title at the top (empty = none)" spellcheck="false">
          </div>`).join('')
        : '<div class="cfs-tray-empty">Click moments on the left to add them.</div>'}
        <button class="kicad-btn kicad-btn-start cfs-big cfs-make-btn" data-act="make" ${items.length && setupDone() ? '' : 'disabled'}>✨ Make ${items.length ? plural(items.length, 'clip') : 'clips'}</button>
        <div class="cf-hint">Each one gets downloaded, trimmed to its best part by Claude (if connected), turned vertical (following the speaker), captioned word by word, given a voice-over intro and topped with its hook. About a minute each, on this PC.</div>
        ${!setupDone() ? '<div class="cf-err cf-hint">Finish setup first: <button class="cf-link" data-act="goto" data-step="setup">Set up</button></div>' : ''}
        <button class="cf-link cfs-tray-other" data-act="other">Make a Short from another video…</button>
      </aside>`;
  }
  function toggleMoment(el) {
    const key = el.dataset.key;
    if (sel.has(key)) sel.delete(key);
    else {
      const p = picks().find(x => x.id === el.dataset.id);
      if (!p) return;
      sel.set(key, { key, id: p.id, start: +el.dataset.s, end: +el.dataset.e, title: p.title, hook: p.title.slice(0, 90), rank: p.rank, channel: p.channelTitle });
    }
    saveSel();
    render();
  }

  // ---- 5 · Make ---------------------------------------------------------------------
  // Hands-free mode: after the daily find, make the best moment of the top N picks
  // (posting follows if "post automatically" is on). Returns true if it started.
  function autoMakeTop() {
    if (!yt || !yt.opts.autoMake || (ap && ap.on) || !setupDone() || (make && make.running)) return false;
    const made = new Set(((st && st.downloads) || []).filter(x => x.finished).map(x => x.key));
    const items = [];
    for (const p of picks()) {
      if (items.length >= yt.opts.autoMakeCount) break;
      const m = (p.moments || [])[0];
      if (!m) continue;
      const key = `${p.id}_${m.start}`;
      if (!made.has(key)) items.push({ key, id: p.id, start: m.start, end: m.end, title: p.title, hook: p.title.slice(0, 90), rank: p.rank, channel: p.channelTitle });
    }
    if (!items.length) return false;
    startMake(items);
    return true;
  }
  function startMake(items) {
    if (make && make.running) return;
    make = { items: items.map(it => ({ ...it, state: 'wait', pct: 0, stage: '' })), running: true, cancelled: false };
    go('make');
    runMake();
  }
  async function runMake() {
    for (const it of make.items) {
      if (make.cancelled) { if (it.state === 'wait') it.state = 'skipped'; continue; }
      try {
        if (!it.path) {
          const have = clips[it.key];
          if (have && have.path) it.path = have.path;
        }
        if (!it.path) {
          Object.assign(it, { state: 'download', pct: 0, stage: 'Downloading the moment' });
          updateMakeRow(it);
          const r = await api().downloadClip({ id: it.id, start: it.start, end: it.end, title: it.title, key: it.key });
          if (!r || !r.ok) throw new Error((r && r.error) || 'Download failed');
          it.path = r.path;
          clips[it.key] = { path: r.path };
        }
        if (make.cancelled) { it.state = 'skipped'; updateMakeRow(it); continue; }
        Object.assign(it, { state: 'finish', pct: 0, stage: 'Starting' });
        updateMakeRow(it);
        const f = await api().finishClip({ path: it.path, hook: it.hook || '', title: it.title, channel: it.channel || channelOf(it.id), key: it.path, overwrite: true });
        if (!f || !f.ok) throw new Error((f && f.error) || 'Finishing failed');
        // The AI edit's upload title (else its hook) replaces the source title the picker prefilled.
        const meta = f.meta || {};
        const hook = meta.title || meta.hook || it.hook || '';
        Object.assign(it, { state: 'done', out: f.path, pct: 100, stage: '', hook, cta: meta.cta, hashtags: meta.hashtags,
          note: (f.warnings && f.warnings[0]) || '' });
        rememberHook(f.path, hook);
        if (clips[it.key]) clips[it.key].finished = f.path;
        sel.delete(it.key);
        if (yt && yt.connected && yt.opts.autoPost) postClips([{ out: f.path, hook, title: it.title, channel: it.channel || channelOf(it.id), id: it.id, cta: meta.cta, hashtags: meta.hashtags }]);
      } catch (e) {
        Object.assign(it, { state: e.message === 'Cancelled' ? 'skipped' : 'error', error: e.message });
        if (e.message === 'Cancelled') make.cancelled = true;
      }
      updateMakeRow(it);
    }
    make.running = false;
    saveSel();
    st = await api().getState();
    const ok = make.items.filter(i => i.state === 'done').length;
    if (ok) {
      go('done');
    } else render();
  }
  function makeProgress() {
    const items = make.items;
    const w = { wait: 0, download: 0.25, finish: 0.25, done: 1, error: 1, skipped: 1 };
    const sum = items.reduce((a, it) => a + (it.state === 'download' ? 0.25 * it.pct / 100 : it.state === 'finish' ? 0.25 + 0.75 * it.pct / 100 : w[it.state] || 0), 0);
    return Math.round(100 * sum / Math.max(1, items.length));
  }
  function makeRowHtml(it, i) {
    const pill = (name, on, ok) => `<span class="cfs-pill${on ? ' on' : ''}${ok ? ' ok' : ''}">${name}</span>`;
    const dl = it.state === 'download', fn = it.state === 'finish', done = it.state === 'done';
    const pastDl = fn || done || (it.state === 'error' && it.path);
    const status = it.state === 'error' ? `<span class="cf-err" title="${esc(it.error)}">${esc((it.error || '').slice(0, 110))}</span>`
      : it.state === 'skipped' ? '<span class="cf-muted">Skipped</span>'
      : it.state === 'wait' ? '<span class="cf-muted">Waiting</span>'
      : done ? `<span class="cf-ok">✓ Ready</span> <button class="cf-link" data-act="play" data-path="${esc(it.out)}">▶ Play</button>${it.note ? ` <span class="cf-muted" title="${esc(it.note)}">${esc(it.note.slice(0, 90))}</span>` : ''}`
      : `<div class="cf-bar cfs-row-bar"><div class="cf-bar-fill" style="width:${Math.round(it.pct || 0)}%"></div></div><span class="cf-muted cfs-stage">${esc(it.stage || '')}</span>`;
    return `<div class="cfs-make-row s-${it.state}" id="cfs-mk-${i}">
      <div class="cfs-make-name"><span class="cfs-rank">${it.rank ? '#' + it.rank : '•'}</span> ${esc(it.hook || it.title)}
        <div class="cf-muted cfs-tray-time">${it.id ? `${fmtClock(it.start)}–${fmtClock(it.end)} · ` : ''}${esc(it.title)}</div></div>
      <div class="cfs-pills">${pill('⬇ Download', dl, pastDl)}${pill('✨ Vertical + captions', fn, done)}</div>
      <div class="cfs-make-st">${status}</div>
    </div>`;
  }
  function makeHtml() {
    if (!make) return pickHtml();
    const done = make.items.filter(i => i.state === 'done').length;
    return `
      <div class="cfs-screen">
        <div class="cfs-headrow">
          <h2 class="cfs-title">${make.running ? 'Making your clips…' : `Made ${plural(done, 'clip')}`}</h2>
          <span class="cf-spacer"></span>
          ${make.running ? '<button class="kicad-btn kicad-btn-outline cf-sm" data-act="stop-make">Stop</button>'
            : `${done ? '<button class="kicad-btn kicad-btn-start cf-sm" data-act="goto" data-step="done">See your clips →</button>' : ''}`}
        </div>
        <div class="cfs-bigbar"><div class="cfs-bigbar-fill" id="cfs-make-fill" style="width:${makeProgress()}%"></div></div>
        <p class="cf-hint" id="cfs-make-sum">${done} of ${make.items.length} done${make.running ? '. You can leave this page; it keeps going.' : ''}</p>
        <div class="cfs-make-list">${make.items.map(makeRowHtml).join('')}</div>
      </div>`;
  }
  function updateMakeRow(it) {
    if (!root || step !== 'make' || !make) return;
    const i = make.items.indexOf(it);
    const row = $(`#cfs-mk-${i}`);
    if (row) row.outerHTML = makeRowHtml(it, i);
    const fill = $('#cfs-make-fill');
    if (fill) fill.style.width = makeProgress() + '%';
    const sum = $('#cfs-make-sum');
    if (sum) sum.textContent = `${make.items.filter(x => x.state === 'done').length} of ${make.items.length} done`;
  }

  // ---- 6 · Done -----------------------------------------------------------------------
  function channelOf(id) { const p = picks().find(x => x.id === id); return p ? p.channelTitle : ''; }
  function uploadFor(path) {
    const q = (yt && yt.queue) || [];
    for (let i = q.length - 1; i >= 0; i--) if (q[i].path === path) return q[i];
    return null;
  }
  const fmtSlot = (ms) => new Date(ms).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  function uploadStateHtml(d) {
    const u = uploadFor(d.out);
    const connected = yt && yt.connected;
    if (!u) return connected ? `<button class="kicad-btn kicad-btn-start cf-xs" data-act="post" data-path="${esc(d.out)}">⬆ Post</button>` : '';
    if (u.state === 'done') {
      const when = u.publishAt && u.publishAt > Date.now() ? `Goes public ${esc(fmtSlot(u.publishAt))}` : 'Posted';
      return `<span class="cf-ok">✓ ${when}</span> <button class="cf-link" data-act="yt-open" data-url="${esc(u.url)}">Open</button>`;
    }
    if (u.state === 'uploading') return `<span class="cfs-up" data-upq="${esc(u.qid)}"><span class="cfs-spin"></span> Uploading ${upPct[u.qid] || 0}%</span>`;
    if (u.state === 'error') return `<span class="cf-err" title="${esc(u.error || '')}">Failed</span> <button class="cf-link" data-act="up-retry" data-qid="${esc(u.qid)}">Retry</button>`;
    return `<span class="cf-muted" title="${esc(u.error || '')}">${u.publishAt ? `Queued · posts ${esc(fmtSlot(u.publishAt))}` : 'Queued'}</span> <button class="cf-link" data-act="up-remove" data-qid="${esc(u.qid)}">✕</button>`;
  }
  // ---- Autopilot card (find / pick / post screens + settings) -------------------------------
  function apStatusText() {
    if (!ap) return '';
    if (ap.problem) return '⚠ ' + ap.problem;
    const slots = ap.pace === 'max' ? (!ap.pausedUntil ? 'Posting each clip as soon as it’s made'
        : ap.pauseWhy === 'offline' ? 'No internet, uploads resume shortly' : 'YouTube’s upload limit reached, posting again when it lifts')
      : ap.openSlots == null ? '' : ap.openSlots === 0 ? 'Schedule is full'
      : `${plural(ap.openSlots, 'open slot')} in the next ${ap.aheadDays === 1 ? 'day' : ap.aheadDays + ' days'}`;
    const now = ap.state === 'making' || ap.state === 'finding' ? ap.label : (ap.label || slots || 'Watching your schedule');
    return [now, ap.lastMsg && ap.state !== 'making' ? ap.lastMsg + (ap.lastAt ? ` (${fmtWhen(ap.lastAt)})` : '') : ''].filter(Boolean).join(' · ');
  }
  function apCardHtml(full) {
    if (!ap) return '';
    if (!ap.on) {
      return `<div class="cfs-ap">
        <span class="cfs-ap-icon">🤖</span>
        <div class="cfs-yt-main"><div class="cfs-yt-title">Autopilot</div>
          <div class="cf-hint">Set and forget: whenever your posting schedule has open slots, it finds clips, makes them and queues them to post. It runs as its own small tray app that starts with Windows, so it keeps going even with EngOrg closed.${yt && !yt.connected ? ' Connect YouTube first.' : ''}</div></div>
        <button class="kicad-btn kicad-btn-start cf-sm" data-act="ap-on">Turn on</button>
      </div>`;
    }
    const busy = ap.state === 'making' || ap.state === 'finding';
    return `<div class="cfs-ap on${ap.problem ? ' warn' : ''}">
      <span class="cfs-ap-icon${busy ? ' cfs-pulse' : ''}">🤖</span>
      <div class="cfs-yt-main"><div class="cfs-yt-title">Autopilot is on</div>
        <div class="cf-hint" id="cf-ap-status">${esc(apStatusText())}</div>
        ${full ? `<div class="cf-fin-opts">
          ${yt ? `<label class="cf-fin-opt">Post <select class="kicad-input cf-select" data-ap-pace="1">
            <option value="max"${ap.pace === 'max' ? ' selected' : ''}>as many as YouTube allows</option>
            ${[...new Set([2, 3, 4, 6, 8, 10, 12, +yt.opts.perDay || 4])].sort((a, b) => a - b).map(n => `<option value="${n}"${ap.pace !== 'max' && n === +yt.opts.perDay ? ' selected' : ''}>${n} a day</option>`).join('')}</select></label>` : ''}
          ${ap.pace === 'max' ? '' : `<label class="cf-fin-opt">Keep <select class="kicad-input cf-select" data-ap="aheadDays">${[1, 2, 3, 5, 7].map(d => `<option value="${d}"${d === ap.aheadDays ? ' selected' : ''}>${d === 1 ? '1 day' : d + ' days'}</option>`).join('')}</select> of posts lined up</label>`}
          <label class="cf-fin-opt" title="The EngOrg Clipper: a small tray app that starts with Windows and does the finding, making and posting, even with EngOrg fully closed"><input type="checkbox" data-ap-bool="standalone" ${ap.standalone ? 'checked' : ''}> Run on its own (starts with Windows)</label>
        </div>
        <div class="cf-hint">${ap.standalone
          ? (ap.clipperRunning ? '✓ Running in the EngOrg Clipper (tray icon), so it keeps going when you close EngOrg. Pause or quit it from the tray.' : 'The EngOrg Clipper isn’t running right now. It starts at your next sign-in, or untick and tick the box to start it now.')
          : 'Off: it only runs while EngOrg is open.'}
          ${ap.pace === 'max' ? 'Each clip goes up public the moment it’s made, until YouTube’s daily upload limit says stop; then it tries again every hour. ' : yt ? esc(schedulePlan()) + '. ' : ''}Uses the caption style, and the best moment of each fresh pick. It finds new picks when it runs out, at most every 3 hours and only with API quota to spare.</div>` : ''}
      </div>
      ${full ? '<button class="kicad-btn kicad-btn-outline cf-sm" data-act="ap-off">Turn off</button>' : '<button class="cf-link" data-act="goto" data-step="settings">Settings</button>'}
    </div>`;
  }
  function updateApStatus() {
    const el = $('#cf-ap-status');
    if (el && ap && ap.on) el.textContent = apStatusText();
    else if (active && ['find', 'pick', 'done', 'settings'].includes(step)) render();
  }

  function ytCardHtml() {
    if (!yt) return '';
    if (yt.connected) {
      const o = yt.opts;
      const plan = `Schedule: ${schedulePlan().toLowerCase()}`;
      return `<div class="cfs-yt ok">
        ${yt.channel && yt.channel.thumb ? `<img class="cfs-yt-img" src="${esc(yt.channel.thumb)}" alt="">` : '<span class="cfs-yt-logo">▶</span>'}
        <div class="cfs-yt-main"><div class="cfs-yt-title">Posting to ${esc((yt.channel && yt.channel.title) || 'your channel')}</div>
          <div class="cf-hint">${esc(plan)}${o.autoPost ? ' · new clips post automatically' : ''}${yt.paused ? ' · daily upload limit reached, resuming later' : ''}</div></div>
        <button class="cf-link" data-act="goto" data-step="settings">Change</button>
      </div>`;
    }
    const step1 = yt.hasClient;
    return `<div class="cfs-yt">
      <span class="cfs-yt-logo">▶</span>
      <div class="cfs-yt-main">
        <div class="cfs-yt-title">${yt.needsReconnect ? 'Reconnect your YouTube channel' : 'Post straight to YouTube'}</div>
        ${step1 ? `<div class="cf-hint">${yt.needsReconnect ? 'The sign-in expired. On the consent screen press <b>Publish app</b> once so it stops expiring, then reconnect.' : 'Your OAuth client is imported. Connect, pick your channel in the browser and allow access.'}</div>
          <div class="cf-row"><button class="kicad-btn kicad-btn-start cf-sm" data-act="yt-connect">Connect YouTube</button>
            <button class="cf-link" data-act="yt-import">Use a different client file…</button></div>`
        : `<ol class="cfs-yt-steps">
            <li><button class="cf-link" data-act="yt-console" data-which="client">Create an OAuth client</button> (Application type <b>Desktop app</b>, then <b>Download JSON</b>) in any Google Cloud project that has <b>YouTube Data API v3</b> turned on. The one with your API key already does. You can sign in with a different Google account than the project's.</li>
            <li>On the <button class="cf-link" data-act="yt-console" data-which="audience">Audience page</button>, press <b>Publish app</b>. Otherwise Google signs you out every 7 days.</li>
            <li><button class="kicad-btn kicad-btn-start cf-xs" data-act="yt-import">Import the JSON…</button> then Connect. Google warns the app isn't verified; it's your own, so choose <b>Advanced → Go to (app)</b>.</li>
          </ol>`}
      </div></div>`;
  }
  function doneHtml() {
    const list = madeToday();
    const unposted = list.filter(d => !uploadFor(d.out) || uploadFor(d.out).state === 'error');
    const canPost = yt && yt.connected;
    return `
      <div class="cfs-screen">
        <div class="cfs-headrow">
          <h2 class="cfs-title">Post your clips</h2>
          <span class="cf-muted">${plural(list.length, 'clip')} in ${esc(st.clipDir)}</span>
          <span class="cf-spacer"></span>
          <button class="kicad-btn kicad-btn-outline cf-sm" data-act="open-dir">📂 Folder</button>
          <button class="kicad-btn kicad-btn-outline cf-sm" data-act="goto" data-step="pick">🎯 Pick more</button>
          ${canPost && unposted.length ? `
            <button class="kicad-btn kicad-btn-outline cf-sm" data-act="post-all" data-mode="spread" title="${esc(schedulePlan())}">📅 Schedule ${unposted.length}</button>
            <button class="kicad-btn kicad-btn-start cf-sm" data-act="post-all" data-mode="now" title="Upload them all now; each goes public as soon as it's uploaded">⬆ Post all ${unposted.length} now</button>` : ''}
        </div>
        ${apCardHtml(false)}
        ${ytCardHtml()}
        ${uploadSummaryHtml()}
        ${list.length ? `<div class="cfs-done-grid">${list.map(d => `
          <div class="cfs-done-card">
            <video class="cfs-done-video" data-src="${esc(d.out)}" muted loop preload="metadata" playsinline></video>
            <div class="cfs-done-title" title="${esc(d.title)}">${esc(d.title)}</div>
            <div class="cfs-done-actions">
              <button class="cf-link" data-act="play" data-path="${esc(d.out)}">▶ Play</button>
              <button class="cf-link" data-act="show" data-path="${esc(d.out)}">Show</button>
              <button class="cf-link" data-act="studio" data-path="${esc(d.out)}">Edit</button>
            </div>
            <div class="cfs-done-post" data-postfor="${esc(d.out)}">${uploadStateHtml(d)}</div>
          </div>`).join('')}</div>`
        : '<div class="kicad-empty">No finished clips from today\'s picks yet.</div>'}
        <div class="cfs-next"><button class="cf-link" data-act="other">Make a Short from another video…</button></div>
      </div>`;
  }
  function schedulePlan() {
    const o = (yt && yt.opts) || {};
    return `First at ${hourLabel(o.startHour || 0)}, then every ${o.every} h, up to ${o.perDay} a day`;
  }
  // Live summary of this batch's uploads (shown above the clips, so you don't have to scroll).
  function uploadSummaryHtml() {
    if (!yt || !yt.connected) return '';
    const paths = new Set(madeToday().map(d => d.out));
    const q = (yt.queue || []).filter(u => paths.has(u.path));
    if (!q.length) return '';
    const now = Date.now();
    const up = q.find(u => u.state === 'uploading');
    const waiting = q.filter(u => u.state === 'queued');
    const done = q.filter(u => u.state === 'done');
    const sched = done.filter(u => u.publishAt && u.publishAt > now).sort((a, b) => a.publishAt - b.publishAt);
    const live = done.length - sched.length;
    const failed = q.filter(u => u.state === 'error');
    const pct = Math.round(100 * (done.length + (up ? (upPct[up.qid] || 0) / 100 : 0)) / q.length);
    const head = up
      ? `<span class="cfs-spin"></span><b>Uploading ${done.length + 1} of ${q.length}</b><span class="cf-muted">${esc(up.title)} · ${upPct[up.qid] || 0}%</span>`
      : waiting.length
        ? `<b>${waiting.length} waiting to upload</b>${yt.paused ? '<span class="cf-muted">daily upload limit reached, it carries on later</span>' : ''}`
        : failed.length ? `<b>${done.length} of ${q.length} uploaded</b>` : '<b>✓ All uploaded</b>';
    return `<div class="cfs-upsum">
      <div class="cfs-upsum-top">${head}</div>
      <div class="cfs-bigbar"><div class="cfs-bigbar-fill" style="width:${pct}%"></div></div>
      <div class="cfs-upsum-stats">
        ${live ? `<span>✅ ${live} live</span>` : ''}
        ${sched.length ? `<span>📅 ${sched.length} scheduled · next ${esc(fmtSlot(sched[0].publishAt))}</span>` : ''}
        ${waiting.length && up ? `<span>⏳ ${waiting.length} waiting</span>` : ''}
        ${failed.length ? `<span class="cf-err">${failed.length} failed</span><button class="cf-link" data-act="retry-all">Retry all</button>` : ''}
        <span class="cf-spacer"></span><button class="cf-link" data-act="yt-studio">Open YouTube Studio</button>
      </div></div>`;
  }
  function postClips(list, mode) {
    const items = list.map(d => ({ path: d.out, hook: d.hook || d.title, title: d.srcTitle || d.title, channel: d.channel || channelOf(d.id), sourceId: d.id, cta: d.cta, hashtags: d.hashtags }));
    return api().ytQueue(items, mode).then(async () => { yt = await api().ytStatus(); if (step === 'done') render(); });
  }
  async function hydrateVideos() {
    for (const v of root.querySelectorAll('video[data-src]')) {
      if (v.src) continue;
      try { v.src = await window.api.files.getFileUrl(v.dataset.src); } catch (_) {}
      v.addEventListener('mouseenter', () => v.play().catch(() => {}));
      v.addEventListener('mouseleave', () => { v.pause(); });
    }
  }

  // ---- ⚙ Settings ---------------------------------------------------------------------
  const KNOBS = [
    ['Ranking', [
      ['topN', 'Picks to keep', ''],
      ['lookbackHours', 'Look back (hours)', 'Uploads newer than this count as today’s.'],
      ['minDurationMin', 'Min length (minutes)', 'Drops Shorts and short uploads.'],
      ['minViews', 'Min views', 'Below this the ratios are mostly noise.'],
      ['maxPerChannel', 'Max picks per channel', ''],
      ['stage2Count', 'Deep-check count', 'How many get the heatmap, comment and chat check.'],
      ['keywordResults', 'Videos per keyword', ''],
      ['podcastBonus', 'Podcast bonus (×)', 'For long videos that look like podcast episodes.', 0.05],
    ]],
    ['Big-channel penalty', [
      ['penaltyStart', 'Starts at (M subscribers)', 'No penalty below this.', 0.5, 1e6],
      ['halfLife', 'Weight halves every (M subscribers)', 'Smaller = steeper.', 0.5, 1e6],
      ['floor', 'Lowest weight', '0 drops mega channels entirely.', 0.05],
    ]],
    ['Moments', [
      ['clipLead', 'Lead-in before a peak (s)', ''],
      ['clipLength', 'Length after the lead-in (s)', ''],
      ['chatLead', 'Lead-in before a chat spike (s)', 'Chat reacts late, so stream clips start earlier.'],
    ]],
  ];
  function settingsHtml() {
    const K = st.knobs;
    const o = (fin && fin.opts) || {};
    const sel2 = (k, opts) => `<select class="kicad-input cf-select" data-fin="${k}">${opts.map(([v, l]) => `<option value="${v}"${String(o[k]) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const groups = KNOBS.map(([title, rows]) => `
      <div class="cf-knob-group"><div class="cf-sub-h">${title}</div>
        ${rows.map(([k, label, hint, stepv = 1, scale = 1]) => `
          <label class="cf-knob" title="${esc(hint)}"><span class="cf-knob-lbl">${label}${hint ? `<span class="cf-knob-hint">${esc(hint)}</span>` : ''}</span>
            <input type="number" class="kicad-input cf-num" data-knob="${k}" data-scale="${scale}" step="${stepv}" min="0" value="${+(K[k] / scale).toFixed(3)}"></label>`).join('')}
        ${title === 'Big-channel penalty' ? penaltyPreview() : ''}
        ${title === 'Ranking' ? `<label class="cf-check"><input type="checkbox" data-knob-bool="chatReplay" ${K.chatReplay ? 'checked' : ''}> Read live-chat replays of finished streams</label>` : ''}
      </div>`).join('');
    const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === st.runHour ? ' selected' : ''}>${hourLabel(h)}</option>`).join('');
    return `
      <div class="cfs-screen">
        <div class="cfs-headrow"><h2 class="cfs-title">Settings</h2><span class="cf-spacer"></span>
          <button class="kicad-btn kicad-btn-outline cf-sm" data-act="auto">← Back</button></div>
        <div class="cf-section">
          <div class="cf-h">Autopilot</div>
          ${apCardHtml(true)}
        </div>
        ${postingSettingsHtml()}
        <div class="cf-section">
          <div class="cf-h">AI edit & voice-over</div>
          <div class="cf-fin-opts">
            <label class="cf-fin-opt" title="Claude reads the transcript, keeps the strongest self-contained part and writes the hook, the upload title and hashtags. Uses your Anthropic key (about a cent a clip)."><input type="checkbox" data-fin-bool="ai" ${o.ai !== false ? 'checked' : ''}> Let Claude pick the best part and write the hook + title</label>
            <label class="cf-fin-opt">Longest clip ${sel2('maxLength', [['20', '20 s'], ['30', '30 s'], ['40', '40 s'], ['60', '60 s']])}</label>
            <label class="cf-fin-opt" title="A narrator sets up the clip over the first seconds, with the clip's own sound turned down. Needs the AI edit."><input type="checkbox" data-fin-bool="voice" ${o.voice !== false ? 'checked' : ''}> Voice-over intro</label>
            <label class="cf-fin-opt">Voice ${sel2('voiceName', (fin && fin.voices) || [['en-US-AndrewMultilingualNeural', 'Andrew (warm, US)']])}</label>
            <label class="cf-fin-opt" title="A question for viewers in the last 3.5 s (and at the top of the description), to get comments. Needs the AI edit."><input type="checkbox" data-fin-bool="cta" ${o.cta !== false ? 'checked' : ''}> End with a question</label>
          </div>
          ${fin && fin.claude === false ? '<div class="cf-hint">Connect Claude in Settings → Linked accounts to turn these on. Without it, clips are made the old way.</div>' : ''}
          ${fin && fin.tts === false && o.voice !== false ? '<div class="cf-hint">The voice-over needs one more small package (edge-tts). <button class="kicad-btn kicad-btn-outline cf-sm" data-act="fin-install">Install it</button></div>' : ''}
        </div>
        <div class="cf-section">
          <div class="cf-h">Pace & effects</div>
          <div class="cf-fin-opts">
            <label class="cf-fin-opt"><input type="checkbox" data-fin-bool="trimSilence" ${o.trimSilence !== false ? 'checked' : ''}> Cut dead air</label>
            <label class="cf-fin-opt" title="Pauses longer than this get shortened. Laughs and music are never cut.">longest pause
              <select class="kicad-input cf-select" data-fin="maxPause">${[['0.15', 'very tight'], ['0.25', 'tight'], ['0.4', 'relaxed'], ['0.7', 'loose']]
                .map(([v, l]) => `<option value="${v}"${String(o.maxPause || 0.25) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="cf-fin-opt" title="A quick zoom on loud moments, and a slight reframe at every cut"><input type="checkbox" data-fin-bool="zoom" ${o.zoom !== false ? 'checked' : ''}> Zoom punch-ins</label>
            <label class="cf-fin-opt" title="A short shake on the biggest moments (laughs, yells)"><input type="checkbox" data-fin-bool="shake" ${o.shake !== false ? 'checked' : ''}> Shake</label>
            <label class="cf-fin-opt" title="A quick white flash on big moments"><input type="checkbox" data-fin-bool="flash" ${o.flash ? 'checked' : ''}> Flash</label>
            <label class="cf-fin-opt" title="A thin bar along the bottom in your highlight colour"><input type="checkbox" data-fin-bool="progressBar" ${o.progressBar !== false ? 'checked' : ''}> Progress bar</label>
            <label class="cf-fin-opt" title="Levels the audio to YouTube's loudness (about -14 LUFS)"><input type="checkbox" data-fin-bool="loudness" ${o.loudness !== false ? 'checked' : ''}> Even out volume</label>
          </div>
        </div>
        <div class="cf-section">
          <div class="cf-h">Caption style</div>
          <div class="cf-fin-opts">
            <label class="cf-fin-opt">Framing ${sel2('layout', [['auto', 'Auto (follow faces, else zoom)'], ['face', 'Follow faces'], ['zoom', 'Zoom (square, follows motion)'], ['fit', 'Fit, blurred background'], ['center', 'Center crop']])}</label>
            <label class="cf-fin-opt"><input type="checkbox" data-fin-bool="captions" ${o.captions ? 'checked' : ''}> Captions</label>
            <label class="cf-fin-opt">Words at a time <input type="number" class="kicad-input cf-num cf-num-sm" data-fin="words" min="1" max="6" value="${o.words || 3}"></label>
            <label class="cf-fin-opt"><input type="checkbox" data-fin-bool="upper" ${o.upper ? 'checked' : ''}> ALL CAPS</label>
            <span class="cf-fin-opt">Highlight ${COLORS.map(c => `<button class="cf-swatch${String(o.color || '').toUpperCase() === c ? ' active' : ''}" style="background:${c}" data-act="fin-color" data-color="${c}" title="${c}"></button>`).join('')}</span>
            <label class="cf-fin-opt">Position ${sel2('position', [['lower', 'Lower third'], ['middle', 'Middle'], ['bottom', 'Bottom']])}</label>
            <label class="cf-fin-opt">Font ${sel2('font', [['Arial Black', 'Arial Black'], ['Impact', 'Impact']])}</label>
            <label class="cf-fin-opt">Hook shows ${sel2('hookSeconds', [['0', 'Whole clip'], ['3', 'First 3 s'], ['5', 'First 5 s'], ['8', 'First 8 s']])}</label>
            <label class="cf-fin-opt">Speech model ${sel2('model', [['tiny', 'tiny (fastest)'], ['base', 'base'], ['small', 'small (recommended)'], ['medium', 'medium (slow)']])}</label>
          </div>
        </div>
        <div class="cf-section">
          <div class="cf-h">Daily run</div>
          <div class="cf-row"><label class="cf-check"><input type="checkbox" id="cf-auto" ${st.autoRun ? 'checked' : ''}> Find clips automatically every day after</label>
            <select id="cf-hour" class="kicad-input cf-select">${hours}</select></div>
          <div class="cf-hint">Runs once a day while EngOrg is open and sends a notification. Last run: ${st.lastRun ? esc(fmtWhen(st.lastRun)) : 'never'}.</div>
        </div>
        <div class="cf-section">
          <div class="cf-h">Clip folder</div>
          <div class="cf-row"><span class="cf-path">${esc(st.clipDir)}</span><span class="cf-spacer"></span>
            <button class="kicad-btn kicad-btn-outline cf-sm" data-act="clip-dir">Change…</button>
            <button class="kicad-btn kicad-btn-outline cf-sm" data-act="open-dir">Open</button></div>
        </div>
        <div class="cf-section">
          <div class="cf-h">YouTube API key</div>
          <div class="cf-row">${st.hasKey ? `<span class="cf-ok">✓ Saved (ends in ${esc(st.keyHint)})</span>` : '<span class="cf-err">Not set</span>'}
            <input id="cf-key-in" type="password" class="kicad-input cf-key-in" placeholder="Paste a new key to replace it" autocomplete="off" spellcheck="false">
            <button class="kicad-btn kicad-btn-outline cf-sm" data-act="save-key">Save</button>
            ${st.hasKey ? '<button class="kicad-btn kicad-btn-outline cf-sm" data-act="clear-key">Remove</button>' : ''}</div>
          <div class="cf-hint" id="cf-key-msg">${fmtNum(st.quota.used)} of ${fmtNum(st.quota.limit)} units used today.</div>
        </div>
        <div class="cf-section">
          <div class="cf-h">Tools</div>
          <div class="cf-row"><span class="cf-tool">yt-dlp</span>${st.ytdlp.ok ? `<span class="cf-ok">✓ ${esc(st.ytdlp.version)}</span>` : '<span class="cf-err">Missing</span>'}
            <span class="cf-spacer"></span><button class="kicad-btn kicad-btn-outline cf-sm" data-act="${st.ytdlp.ok ? 'update-ytdlp' : 'install-ytdlp'}">${st.ytdlp.ok ? 'Update' : 'Install'}</button></div>
          <div class="cf-row"><span class="cf-tool">ffmpeg</span>${st.ffmpeg.ok ? '<span class="cf-ok">✓ Found</span>' : '<span class="cf-err">Missing</span>'}
            <span class="cf-spacer"></span>${st.ffmpeg.ok ? '' : '<button class="kicad-btn kicad-btn-outline cf-sm" data-act="install-ffmpeg">Install</button>'}</div>
          <div class="cf-row"><span class="cf-tool">Captions</span>${fin && fin.ready ? `<span class="cf-ok">✓ Python ${esc(fin.python.version || '')}</span>` : '<span class="cf-err">Missing</span>'}
            <span class="cf-spacer"></span>${fin && fin.ready ? '' : '<button class="kicad-btn kicad-btn-outline cf-sm" data-act="goto" data-step="setup">Set up</button>'}
            <button class="kicad-btn kicad-btn-outline cf-sm" data-act="recheck">Re-check</button></div>
        </div>
        <div class="cf-section">
          <div class="cf-h">Scoring <span class="cf-spacer"></span><button class="kicad-btn kicad-btn-outline cf-xs" data-act="reset-knobs">Reset to defaults</button></div>
          <div class="cf-knobs">${groups}</div>
        </div>
      </div>`;
  }
  function postingSettingsHtml() {
    if (!yt) return '';
    const o = yt.opts;
    const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === o.startHour ? ' selected' : ''}>${hourLabel(h)}</option>`).join('');
    const head = yt.connected
      ? `<div class="cf-row"><span class="cf-ok">✓ ${esc((yt.channel && yt.channel.title) || 'Connected')}</span><span class="cf-spacer"></span>
           <button class="kicad-btn kicad-btn-outline cf-sm" data-act="yt-disconnect">Disconnect</button></div>`
      : ytCardHtml();
    return `<div class="cf-section">
      <div class="cf-h">YouTube posting</div>
      ${head}
      <div class="cf-fin-opts">
        <label class="cf-fin-opt">When <select class="kicad-input cf-select" data-yt="schedule">
          <option value="spread"${o.schedule === 'spread' ? ' selected' : ''}>Space them out (scheduled)</option>
          <option value="now"${o.schedule === 'now' ? ' selected' : ''}>Right away</option></select></label>
        ${o.schedule === 'spread'
          ? `<label class="cf-fin-opt">First at <select class="kicad-input cf-select" data-yt="startHour">${hours}</select></label>
             <label class="cf-fin-opt">then every <input type="number" class="kicad-input cf-num cf-num-sm" data-yt="every" min="0.5" step="0.5" value="${o.every}"> h</label>
             <label class="cf-fin-opt">max <input type="number" class="kicad-input cf-num cf-num-sm" data-yt="perDay" min="1" max="24" value="${o.perDay}"> a day</label>`
          : `<label class="cf-fin-opt">As <select class="kicad-input cf-select" data-yt="privacy">
              ${['public', 'unlisted', 'private'].map(v => `<option value="${v}"${o.privacy === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`}
      </div>
      <label class="cf-knob"><span class="cf-knob-lbl">Title<span class="cf-knob-hint">{hook}, {title} (the source video), {channel}</span></span>
        <input class="kicad-input cfs-tpl" data-yt="titleTpl" value="${esc(o.titleTpl)}" spellcheck="false"></label>
      <label class="cf-knob cfs-knob-top"><span class="cf-knob-lbl">Description<span class="cf-knob-hint">Also {url}, the source video link. Crediting the source is good practice.</span></span>
        <textarea class="kicad-input cfs-tpl" data-yt="descTpl" rows="4" spellcheck="false">${esc(o.descTpl)}</textarea></label>
      <label class="cf-knob"><span class="cf-knob-lbl">Tags<span class="cf-knob-hint">Comma-separated. The source channel's name is added too.</span></span>
        <input class="kicad-input cfs-tpl" data-yt="tags" value="${esc(o.tags)}" spellcheck="false"></label>
      <label class="cf-check"><input type="checkbox" data-yt-bool="autoPost" ${o.autoPost ? 'checked' : ''}> Post every clip automatically as soon as it's made</label>
      <label class="cf-check"><input type="checkbox" data-yt-bool="autoMake" ${o.autoMake ? 'checked' : ''}> After the daily find, make the top
        <input type="number" class="kicad-input cf-num cf-num-sm" data-yt="autoMakeCount" min="1" max="50" value="${o.autoMakeCount}"> clips by itself</label>
      <div class="cf-hint">${ap && ap.on ? 'The Autopilot is on, so it already finds, makes and posts by itself; these two only matter for clips you make by hand.' : 'For fully hands-free posting, turn on the Autopilot above.'} Uploads have their own limit of 100 a day.</div>
    </div>`;
  }
  function penaltyPreview() {
    return `<div class="cf-preview">${[5e6, 10e6, 15e6, 20e6, 30e6, 50e6].map(s => {
      const w = sizeWeight(s, 'normal');
      return `<div class="cf-prev-cell"><div class="cf-prev-bar"><span style="height:${Math.round(w * 100)}%"></span></div>
        <div class="cf-prev-w">×${w.toFixed(2)}</div><div class="cf-prev-s">${fmtNum(s)}</div></div>`;
    }).join('')}</div>`;
  }
  async function saveKey() {
    const inp = $('#cf-key-in'), msg = $('#cf-key-msg');
    if (!inp || !inp.value.trim()) return;
    if (msg) msg.textContent = 'Checking the key with YouTube…';
    const r = await api().setKey(inp.value);
    if (r.error) { if (msg) msg.innerHTML = `<span class="cf-err">${esc(r.error)}</span>`; return; }
    lastError = '';
    await refresh();
    if (step === 'setup' && setupDone()) go(autoStep());
  }

  // ---- shared actions -------------------------------------------------------------------
  function openInStudio(p) {
    if (p && typeof videoStudio !== 'undefined' && window.openEngineeringUtility) {
      window.openEngineeringUtility('video-studio');
      videoStudio.open(p);
    }
  }
  async function makeFromOtherVideo() {
    const paths = await api().pickVideo();
    if (!paths || !paths.length) return;
    startMake(paths.map(p => ({ key: p, path: p, title: p.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), hook: '' })));
  }
  let wantStep = null;      // screen openAt() asked for, applied by activate()
  function openFull(s) {
    wantStep = s || null;
    if (window.openEngineeringUtility) window.openEngineeringUtility('clip-finder');
    else if (s) go(s);
  }

  // ---- events -------------------------------------------------------------------------
  async function onClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const a = el.dataset.act;
    switch (a) {
      case 'goto': go(el.dataset.step); break;
      case 'auto': go(autoStep()); break;
      case 'run': startRun(); break;
      case 'cancel-run': api().cancel(); break;
      case 'toggle': toggleMoment(el); break;
      case 'unsel': sel.delete(el.dataset.key); saveSel(); render(); break;
      case 'sel-none': sel.clear(); saveSel(); render(); break;
      case 'sel-all':
        for (const p of picks()) {
          const m = (p.moments || [])[0];
          const key = m && `${p.id}_${m.start}`;
          if (m && !sel.has(key) && !(clips[key] && clips[key].finished)) sel.set(key, { key, id: p.id, start: m.start, end: m.end, title: p.title, hook: p.title.slice(0, 90), rank: p.rank, channel: p.channelTitle });
        }
        saveSel(); render(); break;
      case 'make': {
        const items = [...sel.values()].sort((x, y) => (x.rank || 99) - (y.rank || 99) || x.start - y.start);
        if (items.length) startMake(items);
        break;
      }
      case 'stop-make': if (make) { make.cancelled = true; api().cancelFinish(); render(); } break;
      case 'other': makeFromOtherVideo(); break;
      case 'watch': api().openVideo(el.dataset.id, +el.dataset.t || 0); break;
      case 'heat': {
        const box = el.getBoundingClientRect();
        api().openVideo(el.dataset.id, Math.max(0, ((e.clientX - box.left) / box.width) * (+el.dataset.dur) - 3));
        break;
      }
      case 'channel': api().openChannel(el.dataset.ch); break;
      case 'play': window.api.openPath(el.dataset.path); break;
      case 'show': api().reveal(el.dataset.path); break;
      case 'studio': openInStudio(el.dataset.path); break;
      case 'watch-ch': {
        el.disabled = true;
        const r = await api().addChannels(el.dataset.ch, 'normal');
        el.textContent = r.added && r.added.length ? 'added ✓' : 'already watched';
        break;
      }
      case 'add-ch': addChannels(); break;
      case 'import': startImport(); break;
      case 'imp-go': commitImport(); break;
      case 'imp-cancel': await api().cancelImport(); imp = null; render(); break;
      case 'clear-ch': {
        const n = st.channels.length;
        const ok = window._showConfirm
          ? await window._showConfirm({ title: 'Remove all channels?', message: `This removes all ${n.toLocaleString()} channels from the watchlist. Your picks and settings stay.`, confirmText: 'Remove all', danger: true })
          : confirm(`Remove all ${n} channels?`);
        if (ok) { await api().clearChannels(); watchFilter = ''; refresh(); }
        break;
      }
      case 'tag': await api().updateChannel(el.dataset.ch, { tag: el.dataset.tag }); refresh(); break;
      case 'remove-ch': await api().removeChannel(el.dataset.ch); refresh(); break;
      case 'rm-kw': { const k = [...st.keywords]; k.splice(+el.dataset.i, 1); await api().setKeywords(k); refresh(); break; }
      case 'save-key': saveKey(); break;
      case 'clear-key': await api().clearKey(); refresh(); break;
      case 'key-help': api().openKeyHelp(); break;
      case 'install-ytdlp': api().installYtdlp('install'); break;
      case 'update-ytdlp': api().installYtdlp('update'); break;
      case 'install-ffmpeg': if (window.api.videoStudio) window.api.videoStudio.installFfmpeg(); break;
      case 'fin-install': {
        finInstall = { line: 'Starting…' };
        render();
        const r = await api().installFinishDeps();
        finInstall = r && r.error ? { error: r.error } : null;
        fin = await api().finishStatus(true);
        await refresh();
        if (step === 'setup' && setupDone()) go(autoStep());
        break;
      }
      case 'recheck': el.disabled = true; await api().toolStatus(true); fin = await api().finishStatus(true); refresh(); break;
      case 'fin-color': { const r = await api().setFinishOpts({ color: el.dataset.color }); if (r && r.opts) fin.opts = r.opts; render(); break; }
      case 'clip-dir': { const d = await api().chooseClipDir(); if (d) refresh(); break; }
      case 'open-dir': api().reveal(st.clipDir); break;
      case 'reset-knobs': await api().resetKnobs(); refresh(); break;
      case 'post': { const d = madeToday().find(x => x.out === el.dataset.path); if (d) { el.disabled = true; await postClips([d]); } break; }
      case 'post-all': {
        const list = madeToday().filter(d => !uploadFor(d.out) || uploadFor(d.out).state === 'error');
        root.querySelectorAll('[data-act="post-all"]').forEach(b => { b.disabled = true; });
        for (const d of list) { const u = uploadFor(d.out); if (u && u.state === 'error') await api().ytRemove(u.qid); }
        await postClips(list, el.dataset.mode);
        break;
      }
      case 'retry-all': {
        for (const u of (yt.queue || []).filter(x => x.state === 'error')) await api().ytRetry(u.qid);
        yt = await api().ytStatus(); render();
        break;
      }
      case 'yt-studio': api().ytOpen('https://studio.youtube.com/'); break;
      case 'up-retry': await api().ytRetry(el.dataset.qid); yt = await api().ytStatus(); render(); break;
      case 'up-remove': await api().ytRemove(el.dataset.qid); yt = await api().ytStatus(); render(); break;
      case 'yt-open': api().ytOpen(el.dataset.url); break;
      case 'yt-console': api().ytOpenConsole(el.dataset.which); break;
      case 'yt-import': {
        const r = await api().ytImportClient();
        if (r && r.error) { lastError = r.error; }
        else if (r && r.ok) { lastError = ''; yt = await api().ytStatus(); render(); const c = await api().ytConnect(); if (c && c.error) lastError = c.error; }
        yt = await api().ytStatus(); render();
        break;
      }
      // Turning the Autopilot on also starts the standalone EngOrg Clipper (and its Windows
      // startup entry), so it keeps going with EngOrg closed. One tickbox to undo in Settings.
      case 'ap-on': el.disabled = true; ap = await api().setAutopilot({ on: true, standalone: true }); render(); break;
      case 'ap-off': ap = await api().setAutopilot({ on: false }); render(); break;
      case 'yt-connect': {
        el.disabled = true; el.textContent = 'Waiting for the browser…';
        const c = await api().ytConnect();
        lastError = c && c.error ? c.error : (c && c.noChannel ? 'Connected, but that Google account has no YouTube channel.' : '');
        yt = await api().ytStatus(); render();
        break;
      }
      case 'yt-disconnect': await api().ytDisconnect(); yt = await api().ytStatus(); render(); break;
      default: break;
    }
  }
  async function onChange(e) {
    const t = e.target;
    if (t.dataset.knob) {
      const v = parseFloat(t.value);
      if (!Number.isFinite(v)) return;
      await api().setKnobs({ [t.dataset.knob]: v * (+t.dataset.scale || 1) });
      refresh();
    } else if (t.dataset.knobBool) {
      await api().setKnobs({ [t.dataset.knobBool]: t.checked });
      refresh();
    } else if (t.dataset.fin) {
      const r = await api().setFinishOpts({ [t.dataset.fin]: t.value });
      if (r && r.opts) fin.opts = r.opts;
    } else if (t.dataset.finBool) {
      const r = await api().setFinishOpts({ [t.dataset.finBool]: t.checked });
      if (r && r.opts) fin.opts = r.opts;
    } else if (t.dataset.yt) {
      const r = await api().ytSetOpts({ [t.dataset.yt]: t.value });
      if (r && r.opts) yt.opts = r.opts;
      if (t.dataset.yt === 'schedule') render();
    } else if (t.dataset.ytBool) {
      const r = await api().ytSetOpts({ [t.dataset.ytBool]: t.checked });
      if (r && r.opts) yt.opts = r.opts;
    } else if (t.dataset.apPace) {
      // 'max' = post each clip as soon as it's made, as many as YouTube accepts. A number sets the
      // schedule instead: n posts spread evenly from the first slot to ~11 PM (in half hours).
      if (t.value !== 'max') {
        const n = Math.max(1, +t.value || 4), start = +yt.opts.startHour || 0;
        const every = n > 1 ? Math.max(0.5, Math.min(6, Math.floor(((23 - start) / (n - 1)) * 2) / 2)) : 3;
        const r = await api().ytSetOpts({ perDay: n, every });
        if (r && r.opts) yt.opts = r.opts;
      }
      ap = await api().setAutopilot({ pace: t.value === 'max' ? 'max' : 'schedule' }); // the clipper sees it at once
      render();
    } else if (t.dataset.ap) {
      ap = await api().setAutopilot({ [t.dataset.ap]: t.value });
      render();
    } else if (t.dataset.apBool) {
      ap = await api().setAutopilot({ [t.dataset.apBool]: t.checked });
      render();
    } else if (t.id === 'cf-auto' || t.id === 'cf-hour') {
      const auto = $('#cf-auto'), hour = $('#cf-hour');
      await api().setSchedule({ autoRun: auto ? auto.checked : st.autoRun, runHour: hour ? +hour.value : st.runHour });
      st = await api().getState();
    }
  }
  function onInput(e) {
    const t = e.target;
    if (t.id === 'cf-watch-filter') {
      watchFilter = t.value.trim().toLowerCase();
      const list = $('#cf-chan-list');
      if (list) list.innerHTML = chanRowsHtml();
    } else if (t.dataset.selhook) {
      const it = sel.get(t.dataset.selhook);
      if (it) { it.hook = t.value; saveSel(); }
    }
  }
  async function onKey(e) {
    const t = e.target;
    if (t.id === 'cf-kw-in' && e.key === 'Enter') {
      const v = t.value.trim();
      if (!v) return;
      await api().setKeywords([...st.keywords, v]);
      await refresh();
      const inp = $('#cf-kw-in'); if (inp) inp.focus();
    } else if (t.id === 'cf-add-in' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      addChannels();
    } else if (t.id === 'cf-key-in' && e.key === 'Enter') {
      saveKey();
    }
  }

  // ---- live updates from main (registered once at load) ------------------------------------
  if (hasApi()) {
    api().onProgress(d => {
      prog = d;
      const fill = $('#cfs-find-fill'), label = $('#cfs-find-label');
      if (fill && label) { fill.style.width = Math.round(d.pct) + '%'; label.textContent = d.label || ''; }
      else if (active && step === 'find') render();
    });
    api().onDone(async d => {
      prog = null;
      lastError = d && d.error && d.error !== 'Cancelled' ? d.error : '';
      await refresh();
      if (d && d.ok && d.trigger === 'auto' && autoMakeTop()) return;
      if (d && d.ok) {
        if (active && (step === 'find' || step === 'pick')) go('pick');
      } else if (active) render();
    });
    api().onClipProgress(d => {
      if (!d || !d.key || !make) return;
      const it = make.items.find(i => i.key === d.key && i.state === 'download');
      if (it) { it.pct = d.pct; it.stage = 'Downloading the moment'; updateMakeRow(it); }
    });
    api().onFinishProgress(d => {
      if (!d || !d.key || !make) return;
      const it = make.items.find(i => i.path === d.key && i.state === 'finish');
      if (it) { it.pct = d.pct; it.stage = d.stage; updateMakeRow(it); }
    });
    api().onInstallProgress(d => {
      if (!finInstall || !finInstall.line || !d) return;
      finInstall.line = d.line;
      const el = $('#cf-install-line');
      if (el) el.textContent = d.line;
    });
    api().onImportProgress(d => {
      if (!impBusy || !d) return;
      impBusy = d;
      const el = $('#cf-imp-prog');
      if (el) el.textContent = `${d.done.toLocaleString()} of ${d.total.toLocaleString()}`;
    });
    api().onOpen((d) => openFull((d && d.step) || 'pick'));
    if (api().onAutopilot) api().onAutopilot(async (d) => {
      const was = ap && ap.state;
      ap = d;
      if (was === 'making' && d.state !== 'making' || was === 'finding' && d.state !== 'finding') { await refresh(); return; }
      updateApStatus();
    });
    api().onUploadProgress(d => {
      if (!d || !d.qid) return;
      upPct[d.qid] = d.pct;
      const el = root && root.querySelector(`[data-upq="${CSS.escape(d.qid)}"]`);
      if (el) el.innerHTML = `<span class="cfs-spin"></span> Uploading ${d.pct}%`;
      const box = root && root.querySelector('.cfs-upsum');
      if (box) box.outerHTML = uploadSummaryHtml();
    });
    api().onUploadsChanged(async () => {
      yt = await api().ytStatus();
      if (active && (step === 'done' || step === 'settings')) render();
    });
  }

  return {
    mount,
    // Opening Clip Finder always lands on the screen you need next (setup → channels → find →
    // pick, or the run/make in progress), unless openAt() asked for a specific one.
    activate() {
      active = true;
      const want = wantStep;
      wantStep = null;
      if (want) step = want;
      refresh().then(() => go(want || autoStep()));
    },
    deactivate() { active = false; managePolling(); },
    isActive: () => active,
    openAt: openFull,
  };
})();
