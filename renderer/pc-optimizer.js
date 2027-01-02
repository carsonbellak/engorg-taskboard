// PC Optimizer (Utilities → PC Optimizer): what fills the drive, what can go, and what slows Windows.
//
// Desktop-only. Five pages: Overview (what would help most), Storage (map, games, largest files,
// duplicates, what grew, file types), Clean up, Startup and Speed. All the work happens in main
// (ipc/pc-optimizer.js); this file only knows ids, never deletes by path, and asks before anything
// is deleted for good. Colours on the map say what a block IS: yours, apps, clearable, Windows.
const pcOptimizer = (() => {
  const GB = 1073741824, MB = 1048576, DAY = 86400000;
  const PAGES = [['home', 'Overview'], ['storage', 'Storage'], ['clean', 'Clean up'], ['startup', 'Startup'], ['speed', 'Speed']];
  const SUBS = [['map', 'Map'], ['games', 'Games'], ['largest', 'Largest files'], ['dups', 'Duplicates'], ['grown', 'What grew'], ['kinds', 'File types']];
  const CLS = ['win', 'yours', 'apps', 'clear'];
  const CLS_NAME = ['Windows', 'Your files', 'Apps and games', 'Can be cleared'];
  const KIND = { video: ['🎬', 'Videos'], image: ['🖼️', 'Pictures'], audio: ['🎵', 'Audio'], doc: ['📄', 'Documents'], archive: ['🗜️', 'ZIPs and archives'], installer: ['📦', 'Installers and programs'], disk: ['💽', 'Disk images'], model: ['🧠', 'AI models and data'], cad: ['📐', 'CAD and 3D'], code: ['⌨️', 'Code and build files'], program: ['⚙️', 'Program parts'], other: ['📁', 'Everything else'] };

  let root = null, shown = false, page = 'home', sub = 'map', wired = false;
  let timer = null, hist = [], last = null, names = {}, notice = null;
  const data = {};            // overview, sizes, games, startup, switches: { at, v } | { busy } | { err }
  let scan = null;            // summary of the scan in memory
  let scanning = null;        // { dirs, files, bytes, used } while one runs
  let seen = null, gamesKey = '', checking = false, checkedAt = 0, checkCost = 0; // see keepUp()
  let view = null, nodes = new Map();
  let big = { kind: 'all', older: 0, everything: false, res: null }, dups = null, dupBusy = null, grown = null, kinds = null;
  let picked = new Map();     // id → bytes, for the "move to Recycle Bin" bar
  let ticks = null, cleaning = null, cleaned = null, sysClean = false;
  let sortBy = 'mem', resize = null;
  const openFolds = new Set();

  // ---- small helpers -----------------------------------------------------------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (b) => (b >= 1024 * GB ? (b / GB / 1024).toFixed(2) + ' TB' : b >= 100 * GB ? Math.round(b / GB) + ' GB' : b >= GB ? (b / GB).toFixed(1) + ' GB' : b >= MB ? Math.round(b / MB) + ' MB' : b > 0 ? Math.max(1, Math.round(b / 1024)) + ' KB' : '0');
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many || one + 's'}`;
  const ago = (ms) => {
    const d = (Date.now() - ms) / DAY;
    if (d < 1) return 'today'; if (d < 2) return 'yesterday'; if (d < 60) return Math.round(d) + ' days ago';
    if (d < 730) return Math.round(d / 30.4) + ' months ago'; return Math.floor(d / 365) + ' years ago';
  };
  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const ask = (o) => (window._showConfirm ? window._showConfirm(o) : Promise.resolve(confirm(o.message)));
  const btn = (act, label, cls = '', extra = '') => `<button class="pco-btn ${cls}" data-act="${act}" ${extra}>${label}</button>`;
  async function call(name, ...args) {
    const r = await window.api.pcOptimizer[name](...args);
    if (r && r.error) throw new Error(r.error);
    return r;
  }
  function say(text, kind = 'ok', act = null) { notice = { text, kind, act }; render(); }
  async function guarded(fn) { try { return await fn(); } catch (e) { say(e.message, 'bad'); return null; } }

  // Loads something once and keeps it; `force` loads it again.
  async function load(key, fn, force) {
    const d = data[key];
    if (d && (d.busy || (!force && d.v && Date.now() - d.at < 10 * 60000))) return;
    data[key] = { ...(d || {}), busy: true, err: null };
    if (force) render();
    try { data[key] = { v: await fn(), at: Date.now() }; } catch (e) { data[key] = { ...(d || {}), busy: false, err: e.message }; }
    if (shown) render();
  }
  const got = (k) => data[k] && data[k].v;
  const loadOverview = (f) => load('overview', () => call('overview'), f);
  const loadSizes = (f) => load('sizes', async () => { const v = await call('cleanSizes'); if (!ticks) ticks = new Set(v.items.filter(i => i.on).map(i => i.id)); return v; }, f);
  const loadGames = (f) => load('games', () => call('games'), f);
  const loadStartup = (f) => load('startup', () => call('startup'), f);
  const loadSwitches = (f) => load('switches', () => call('switches'), f);

  // Steam only counts a launch from Steam, so something that starts with Windows isn't idle.
  const startsAlone = (g) => (got('startup') || []).some(s => s.on && s.path && s.path.toLowerCase().startsWith(g.path.toLowerCase() + '\\'));
  const isIdle = (g) => !startsAlone(g) && (g.played === 0 || (g.played > 0 && Date.now() - g.played > 90 * DAY));

  // ---- overview ----------------------------------------------------------------
  const lowDrive = (d) => (d.free / d.size < 0.05 ? 'bad' : d.free / d.size < 0.12 ? 'warn' : 'ok');
  const DRIVE_WORD = { bad: '⛔ Almost full', warn: '⚠️ Getting full', ok: '✓ Plenty of room' };

  function advice() {
    const out = [], add = (lvl, icon, title, text, act, label, extra) => out.push({ lvl, icon, title, text, act, label, extra });
    const o = got('overview'), sizes = got('sizes'), games = got('games'), st = got('startup');
    if (o) {
      for (const d of o.health.disks || []) if (d.health && d.health !== 'Healthy') add('bad', '🛑', `Windows reports a problem with ${esc(d.name)}`, 'Copy your files somewhere else before you do anything with this drive.');
      if (o.bin.bytes > 200 * MB) add('warn', '🗑️', `The Recycle Bin holds ${fmt(o.bin.bytes)}`, `${plural(o.bin.items, 'item')} you already deleted.`, 'empty-bin', 'Empty');
      if (o.health.reboot) add('warn', '🔄', 'Windows is waiting for a restart', 'An update finishes installing when you restart.', 'open', 'Windows Update', 'data-what="update"');
      const plan = (o.plans || []).find(p => p.active);
      if (plan && /saver|silent|eco|quiet/i.test(plan.name)) add('tip', '🔋', `The “${esc(plan.name)}” power plan is on`, 'It holds the processor back to save power.', 'page', 'Change', 'data-page="speed"');
    }
    if (games) {
      const idle = games.filter(isIdle);
      const sum = idle.reduce((s, g) => s + g.bytes, 0);
      if (sum > 5 * GB) add('warn', '🎮', `${fmt(sum)} in games you haven’t played for 3 months`, idle.slice(0, 3).map(g => `${esc(g.name)} (${fmt(g.bytes)})`).join(', ') + (idle.length > 3 ? ` and ${idle.length - 3} more.` : '.'), 'sub', 'Look at games', 'data-sub="games"');
    }
    if (sizes) {
      const safe = sizes.items.filter(i => i.group === 'safe').reduce((s, i) => s + i.bytes, 0);
      if (safe > 200 * MB) add('warn', '🧹', `${fmt(safe)} of caches and leftovers`, 'Nothing you would miss. Apps make what they need again.', 'page', 'Clean up', 'data-page="clean"');
      const dl = sizes.spots.find(s => s.id === 'downloads');
      if (dl && dl.bytes > 5 * GB) add('tip', '📥', `Downloads holds ${fmt(dl.bytes)}`, 'Old installers and ZIPs usually pile up here.', 'open', 'Open', 'data-what="spot:downloads"');
    }
    if (st) {
      const on = st.filter(s => s.on);
      if (on.length > 5) add('tip', '🚀', `${on.length} apps start with Windows`, 'Fewer of them means a quicker start and more free memory.', 'page', 'Choose', 'data-page="startup"');
    }
    if (last) {
      const used = 1 - last.memFree / last.memTotal;
      const top = [...last.apps].filter(a => !a.system && !a.own).sort((a, b) => b.mem - a.mem)[0];
      if (used > 0.85) add('warn', '🧠', `Memory is ${Math.round(used * 100)}% full`, top ? `${esc(nameOf(top))} uses the most: ${fmt(top.mem)}.` : '', 'page', 'See what’s running', 'data-page="speed"');
      if (last.uptime > 10 * 86400) add('tip', '⏱️', `Windows has been running for ${Math.floor(last.uptime / 86400)} days`, 'A restart clears what apps left behind. Shut down doesn’t do the same.');
    }
    const rank = { bad: 0, warn: 1, tip: 2 };
    return out.sort((a, b) => rank[a.lvl] - rank[b.lvl]);
  }

  function driveCard(d) {
    const lvl = lowDrive(d), pct = d.used / d.size * 100;
    return `
      <div class="pco-card pco-drive s-${lvl}">
        <div class="pco-drive-top">
          <div><span class="pco-hero">${fmt(d.free)}</span> <span class="pco-dim">free of ${fmt(d.size)}</span>
            <div class="pco-dim">${esc(d.name || (d.system ? 'Windows drive' : 'Drive'))} (${d.letter})</div></div>
          <span class="pco-pill s-${lvl}">${DRIVE_WORD[lvl]}</span>
        </div>
        <div class="pco-meter" role="img" aria-label="${Math.round(pct)}% used"><i style="width:${pct.toFixed(1)}%"></i></div>
        ${btn('scan-drive', 'See what’s using it', 'pri', `data-root="${esc(d.root)}"`)}
      </div>`;
  }
  function homeHtml() {
    const o = got('overview');
    const list = advice();
    const loading = ['overview', 'sizes', 'games', 'startup'].some(k => !data[k] || data[k].busy);
    return `
      <div class="pco-row2">${o ? o.drives.map(driveCard).join('') : '<div class="pco-card pco-empty">Reading your drives…</div>'}</div>
      <div class="pco-tiles" data-live="tiles">${tilesHtml()}</div>
      <div class="pco-h">What would help most${loading ? '<span class="pco-dim pco-spin">Still checking…</span>' : btn('refresh-home', 'Check again', 'link')}</div>
      <div class="pco-list">${list.map(a => `
        <div class="pco-item s-${a.lvl}"><span class="pco-item-i">${a.icon}</span>
          <span class="pco-item-t"><b>${a.title}</b><small>${a.text}</small></span>
          ${a.act ? btn(a.act, a.label, '', a.extra || '') : ''}</div>`).join('') || (loading ? '' : '<div class="pco-item s-ok"><span class="pco-item-i">✓</span><span class="pco-item-t"><b>Nothing needs attention</b><small>Come back when the drive fills up or the PC feels slow.</small></span></div>')}</div>`;
  }

  // ---- live numbers --------------------------------------------------------------
  function spark(key, max) {
    const W = 220, H = 42, pts = hist.map((h, i) => [W - (hist.length - 1 - i) * (W / 59), H - 2 - Math.min(1, h[key] / max) * (H - 4)]);
    if (pts.length < 2) return `<svg class="pco-spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"></svg>`;
    const line = pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ');
    return `<svg class="pco-spark" data-spark="${key}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <polygon points="${pts[0][0].toFixed(1)},${H} ${line} ${W},${H}"/><polyline points="${line}" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function tilesHtml() {
    const s = last;
    const tile = (key, label, value, subText, max) => `
      <div class="pco-tile-stat"><span>${label}</span><b data-val="${key}">${value}</b>${spark(key, max)}<small data-sub-of="${key}">${subText}</small></div>`;
    if (!s) return tile('cpu', 'Processor', '…', '&nbsp;', 100) + tile('mem', 'Memory', '…', '&nbsp;', 100) + tile('io', 'Apps reading and writing', '…', '&nbsp;', 1);
    const memPct = 100 * (1 - s.memFree / s.memTotal);
    const top = Math.max(20 * MB, ...hist.map(h => h.io));
    return tile('cpu', 'Processor', Math.round(s.cpu) + '%', plural(s.processes, 'process', 'processes') + ' running', 100)
      + tile('mem', 'Memory', Math.round(memPct) + '%', `${fmt(s.memTotal - s.memFree)} of ${fmt(s.memTotal)}`, 100)
      + tile('io', 'Apps reading and writing', fmt(s.io) + '/s', 'All drives together', top);
  }
  async function tickLive() {
    if (!shown || document.hidden || (page !== 'home' && page !== 'speed')) return;
    const s = await window.api.pcOptimizer.sample().catch(() => null);
    if (!s || s.error || !shown) return;
    const first = !last || s.at - last.at > 10000;
    if (first && last) hist = [];
    last = s;
    if (s.cpu > 0 || hist.length) hist.push({ at: s.at, cpu: s.cpu, mem: 100 * (1 - s.memFree / s.memTotal), io: s.io });
    if (hist.length > 60) hist.shift();
    const tiles = root.querySelector('[data-live="tiles"]');
    if (tiles && !tiles.querySelector('.reading')) tiles.innerHTML = tilesHtml();
    const apps = root.querySelector('[data-live="apps"]');
    if (apps && !apps.matches(':hover')) apps.innerHTML = appsHtml(); // rows hold still while you point at them
    if (first) setTimeout(tickLive, 700); // processor use needs two readings
  }
  function onSparkMove(e) {
    const svg = e.target.closest && e.target.closest('.pco-spark[data-spark]');
    root.querySelectorAll('.pco-tile-stat.reading').forEach(t => { if (!svg || !t.contains(svg)) t.classList.remove('reading'); });
    if (!svg || hist.length < 2) return;
    const r = svg.getBoundingClientRect(), x = 1 - (e.clientX - r.left) / r.width;
    const h = hist[Math.max(0, Math.min(hist.length - 1, Math.round(hist.length - 1 - x * 59)))];
    const key = svg.dataset.spark, tile = svg.closest('.pco-tile-stat');
    tile.classList.add('reading');
    tile.querySelector('b').textContent = key === 'io' ? fmt(h.io) + '/s' : Math.round(h[key]) + '%';
    tile.querySelector('small').textContent = `${Math.round((Date.now() - h.at) / 1000)} seconds ago`;
  }

  // ---- storage --------------------------------------------------------------------
  async function startScan(target) {
    if (scanning) return;
    if (page !== 'storage' || sub === 'games') sub = 'map';
    page = 'storage'; notice = null;
    scanning = { dirs: 0, files: 0, bytes: 0, used: 0, root: target };
    render();
    try {
      const r = await call('scan', target);
      scanning = null;
      if (!r.cancelled) { scan = r; seen = null; view = null; big.res = dups = grown = kinds = null; picked.clear(); await openFolder('d0'); loadSub(); keepUp(true); return; }
    } catch (e) { scanning = null; say(e.message, 'bad'); return; }
    render();
  }
  // Games get uninstalled in Steam and files deleted in File Explorer, so what's on screen is checked
  // against the drive: when you come back to it, after anything that deletes, and every few seconds
  // whenever the free space moves. `force` checks right away; `all` includes Windows' own folders.
  async function keepUp(force, all) {
    if (!shown || document.hidden || checking || scanning || cleaning) return;
    const since = Date.now() - checkedAt;
    if (!force && since < 5000) return;
    const api = window.api.pcOptimizer, good = (v) => (v && !v.error ? v : null);
    checking = true;
    try {
      const p = good(await api.pulse());
      if (!p) return;
      const o = got('overview'), free = Object.fromEntries(p.drives.map(d => [d.root, d.free]));
      const by = (was) => (was ? Math.max(0, ...Object.keys({ ...free, ...was.free }).map(k => Math.abs((free[k] || 0) - (was.free[k] || 0)))) : Infinity);
      const shownAs = (x) => x.drives.map(d => d.root + fmt(d.free)).join() + x.bin.items + fmt(x.bin.bytes);
      let redraw = false;
      if (o && shownAs(o) !== shownAs(p)) { o.drives = p.drives; o.bin = p.bin; if (got('sizes')) got('sizes').bin = p.bin; redraw = true; }

      if (p.games && p.games !== gamesKey && !(data.games && data.games.busy)) {
        if (gamesKey && data.games) { data.games.at = 0; if (page === 'home' || (page === 'storage' && sub === 'games')) loadGames(); }
        gamesKey = p.games;
      }
      // A download or a copy keeps the free space moving, so wait longer when a check takes longer.
      const moved = by(seen), late = Date.now() - (seen ? seen.at : 0);
      if (force || (late > Math.max(8000, 10 * checkCost) && moved > (late > 60000 ? 5 : 50) * MB)) {
        if (seen && moved > 50 * MB && data.sizes && Date.now() - data.sizes.at > 60000) { data.sizes.at = 0; if (page === 'home' || page === 'clean') loadSizes(); }
        seen = { at: Date.now(), free };
        if (scan) {
          const began = Date.now(), r = await api.refresh(!!all);
          checkCost = Date.now() - began;
          if (scanning) return;
          if (!r) { // the scan was dropped from memory while you were away
            const drive = scan.root;
            scan = view = null; big.res = dups = grown = kinds = null; picked.clear();
            if (page === 'storage' && sub !== 'games') startScan(drive); else render();
            return;
          }
          if (!r.error) {
            const other = r.at !== scan.at, changed = other || r.rev !== scan.rev;
            scan = r;
            if (other) { view = null; big.res = dups = grown = kinds = null; picked.clear(); await openFolder('d0'); loadSub(); } else if (changed) { await reread(); redraw = false; } else { const el = root.querySelector('[data-live="when"]'); if (el) el.textContent = whenText(); }
          }
        }
      }
      if (redraw && shown && !scanning) render();
    } catch (_) { /* the next check tries again */ } finally { checking = false; checkedAt = Date.now(); }
  }
  const whenText = () => `Up to date at ${clock(scan.checked || scan.at)}`;
  // Loads what's on screen again after the scan changed, and swaps it in without a flash.
  async function reread() {
    const api = window.api.pcOptimizer, good = (p) => p.then(v => (v && !v.error ? v : null)).catch(() => null);
    const ids = [...new Set([...picked.keys(), ...(dups || []).flatMap(g => g.files.map(f => f.id))])];
    const here = view, opts = big;
    const [alive, list, k, g] = await Promise.all([
      ids.length ? good(api.alive(ids)) : null,
      big.res ? good(api.largest({ kind: big.kind, older: big.older, everything: big.everything, limit: 200 })) : null,
      sub === 'kinds' && kinds ? good(api.kinds()) : null, sub === 'grown' && grown ? good(api.grown()) : null]);
    let v = null; // the folder you're in, or the nearest one above it that still exists
    if (here) for (const c of [...here.crumbs].reverse()) { v = await good(api.view(c.id)); if (v) break; }
    if (alive) {
      const ok = new Set(alive);
      for (const id of [...picked.keys()]) if (!ok.has(id)) picked.delete(id);
      if (dups) dups = dups.map(x => { const files = x.files.filter(f => ok.has(f.id)); return { ...x, files, waste: files.slice(1).reduce((s, f) => s + f.bytes, 0) }; }).filter(x => x.files.length > 1);
    }
    if (list && big === opts) big.res = list;
    kinds = k; grown = g;
    if (v && view === here) { view = v; nodes = new Map(); index(v.kids, ''); }
    if (shown) { render(); loadSub(); }
  }
  async function openFolder(id) {
    const v = await guarded(() => call('view', id));
    if (!v) return;
    view = v; nodes = new Map();
    index(v.kids, '');
    render();
  }
  function index(kids, inside) { for (const k of kids) { nodes.set(k.id, inside ? { ...k, inside } : k); if (k.kids) index(k.kids, inside ? inside + ' › ' + k.name : k.name); } }
  async function loadSub(force) {
    if (page !== 'storage' || scanning) return;
    if (sub === 'games') { loadStartup(); return loadGames(force); }
    if (!scan) return;
    if (sub === 'map' && !view) return openFolder('d0');
    if (sub === 'largest' && (force || !big.res)) { big.res = await guarded(() => call('largest', { kind: big.kind, older: big.older, everything: big.everything, limit: 200 })); render(); }
    if (sub === 'grown' && (force || !grown)) { grown = await guarded(() => call('grown')); render(); }
    if (sub === 'kinds' && (force || !kinds)) { kinds = await guarded(() => call('kinds')); render(); }
  }

  function storageHtml() {
    const o = got('overview');
    const drives = o ? o.drives : [];
    const head = `
      <div class="pco-bar">
        ${drives.map(d => `<button class="pco-chip${scan && scan.root === d.root ? ' on' : ''}" data-act="scan-drive" data-root="${esc(d.root)}" ${scanning ? 'disabled' : ''}>💽 ${d.letter} <span>${fmt(d.free)} free</span></button>`).join('')}
        <button class="pco-chip" data-act="scan-folder" ${scanning ? 'disabled' : ''}>📂 Pick a folder…</button>
        <span class="pco-grow"></span>
        ${scan && !scanning ? `<span class="pco-dim" data-live="when" title="Changes you make in Steam or File Explorer show up here by themselves.">${whenText()}</span>${btn('rescan', '↻ Scan again', '', 'title="Reads the whole drive from scratch"')}` : ''}
      </div>
      <div class="pco-subs" role="tablist">${SUBS.map(([k, l]) => `<button role="tab" aria-selected="${sub === k}" class="${sub === k ? 'on' : ''}" data-act="sub" data-sub="${k}">${l}</button>`).join('')}</div>`;
    if (sub === 'games') return head + gamesHtml();
    if (scanning) return head + scanningHtml();
    if (!scan) return head + `<div class="pco-card pco-empty">Pick a drive above to see what fills it.</div>`;
    return head + ({ map: mapHtml, largest: largestHtml, dups: dupsHtml, grown: grownHtml, kinds: kindsHtml }[sub])();
  }
  function scanningHtml() {
    const s = scanning, pct = s.used ? Math.min(99, 100 * s.bytes / s.used) : 0;
    return `<div class="pco-card pco-scan" data-live="scan">
      <b>Reading ${esc(s.root)}</b>
      <div class="pco-meter${s.used ? '' : ' wait'}"><i style="width:${pct.toFixed(1)}%"></i></div>
      <span class="pco-dim">${plural(s.files, 'file')} in ${plural(s.dirs, 'folder')}, ${fmt(s.bytes)} so far. The first scan takes up to a minute.</span>
      ${btn('cancel-scan', 'Stop')}</div>`;
  }

  // Squarified treemap: rows of blocks, each as close to square as it gets.
  function squarify(items, x, y, w, h) {
    const out = [], total = items.reduce((s, i) => s + i.bytes, 0);
    if (!total || w <= 0 || h <= 0) return out;
    const k = w * h / total;
    let i = 0;
    while (i < items.length && w > 0.5 && h > 0.5) {
      const side = Math.min(w, h);
      let row = [], area = 0, worst = Infinity;
      while (i + row.length < items.length) {
        const a = items[i + row.length].bytes * k, sum = area + a;
        const max = Math.max(a, ...row.map(r => r.a)), min = Math.min(a, ...row.map(r => r.a));
        const ratio = Math.max(side * side * max / (sum * sum), (sum * sum) / (side * side * Math.max(min, 1e-9)));
        if (row.length && ratio > worst) break;
        row.push({ a, item: items[i + row.length] }); area = sum; worst = ratio;
      }
      const thick = area / side;
      let at = 0;
      for (const r of row) {
        const len = r.a / thick;
        out.push(w >= h ? { item: r.item, x, y: y + at, w: thick, h: len } : { item: r.item, x: x + at, y, w: len, h: thick });
        at += len;
      }
      if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
      i += row.length;
    }
    return out;
  }
  function tilesFor(W, H) {
    const HEAD = 21;
    const box = (r) => `left:${(r.x + 1).toFixed(1)}px;top:${(r.y + 1).toFixed(1)}px;width:${Math.max(0, r.w - 2).toFixed(1)}px;height:${Math.max(0, r.h - 2).toFixed(1)}px`;
    const leaf = (r) => {
      const k = r.item;
      if (r.w < 4 || r.h < 4) return '';
      const label = r.w > 56 && r.h > 20 ? `<b>${esc(k.name)}</b>${r.h > 38 ? `<span>${fmt(k.bytes)}</span>` : ''}` : '';
      return `<div class="pco-leaf c-${CLS[k.cls]}${k.dir ? ' dir' : ''}" data-node="${k.id}" style="${box(r)}">${label}</div>`;
    };
    const draw = (r) => {
      let k = r.item, name = k.name;
      // A folder that only holds one other folder shares its title row with it.
      while (k.kids && k.kids[0] && k.kids[0].kids && k.kids[0].bytes > k.bytes * 0.97) { k = k.kids[0]; name += ' › ' + k.name; }
      if (!(k.kids && k.kids.length && r.w > 90 && r.h > 64)) return leaf(r);
      const inner = squarify(k.kids, 0, 0, r.w - 6, r.h - HEAD - 5).map(draw).join('');
      return `<div class="pco-box dir" data-node="${k.id}" data-top="${r.item.id}" style="${box(r)}"><div class="pco-box-h"><b>${esc(name)}</b><span>${r.w > 150 ? fmt(r.item.bytes) : ''}</span></div><div class="pco-box-in">${inner}</div></div>`;
    };
    return squarify(view.kids.filter(k => k.bytes > 0), 0, 0, W, H).map(draw).join('');
  }
  function mapHtml() {
    if (!view) return '<div class="pco-card pco-empty">Opening…</div>';
    const n = view.node, max = view.kids.length ? view.kids[0].bytes : 1;
    return `
      <div class="pco-crumbs">${view.crumbs.map((c, i) => (i === view.crumbs.length - 1 ? `<b>${esc(c.name)}</b>` : `<button data-act="go" data-id="${c.id}">${esc(c.name)}</button><i>›</i>`)).join('')}
        <span class="pco-dim">${fmt(n.bytes)} in ${plural(n.files, 'file')}</span></div>
      <div class="pco-map-row">
        <div class="pco-map-col">
          <div class="pco-map" aria-hidden="true"></div>
          <div class="pco-legend">${[1, 2, 3, 0].map(c => `<span><i class="c-${CLS[c]}"></i>${CLS_NAME[c]}</span>`).join('')}<span class="pco-dim">Click to go in, right-click for more</span></div>
        </div>
        <div class="pco-side"><div class="pco-side-list">${view.kids.map(k => `
          <div class="pco-line${k.dir ? ' dir' : ''}" data-node="${k.id}" data-top="${k.id}">
            <i class="c-${CLS[k.cls]}" title="${CLS_NAME[k.cls]}"></i>
            ${k.group ? `<span class="pco-line-n">${esc(k.name)}</span>` : `<button class="pco-line-n" data-act="${k.dir ? 'go' : 'menu'}" data-id="${k.id}">${k.dir ? '' : '📄 '}${esc(k.name)}</button>`}
            <span class="pco-line-s">${fmt(k.bytes)}</span>
            ${k.group ? '<span></span>' : `<button class="pco-dots" data-act="menu" data-id="${k.id}" aria-label="More for ${esc(k.name)}">⋯</button>`}
            <span class="pco-line-b"><i style="width:${(100 * k.bytes / max).toFixed(1)}%"></i></span>
          </div>`).join('')}</div></div>
      </div>`;
  }
  function drawMap() {
    const el = root && root.querySelector('.pco-map');
    if (!el || !view) return;
    const W = el.clientWidth, H = el.clientHeight;
    if (W > 40 && H > 40) el.innerHTML = tilesFor(W, H);
  }

  // ---- lists under Storage ---------------------------------------------------------
  function pickBar() {
    if (!picked.size) return '';
    const sum = [...picked.values()].reduce((a, b) => a + b, 0);
    return `<div class="pco-pickbar"><b>${plural(picked.size, 'file')} ticked, ${fmt(sum)}</b><span class="pco-grow"></span>${btn('unpick', 'Clear', 'link')}${btn('trash-picked', 'Move to Recycle Bin', 'pri')}</div>`;
  }
  const folderOf = (p) => p.slice(0, p.lastIndexOf('\\')) || p;
  function fileRow(f) {
    const g = f.guard || {};
    return `<div class="pco-file" data-node="${f.id}">
      <label><input type="checkbox" data-pick="${f.id}" data-bytes="${f.bytes}" ${picked.has(f.id) ? 'checked' : ''} ${g.block ? `disabled title="${esc(g.block)}"` : ''} aria-label="Tick ${esc(f.name)}"></label>
      <span class="pco-file-t"><b title="${esc(f.name)}">${esc(f.name)}</b><small title="${esc(f.path)}">${esc(folderOf(f.path))}${g.warn ? ` · ⚠️ ${esc(g.warn)}` : ''}</small></span>
      <span class="pco-dim">${ago(f.newest)}</span><span class="pco-size">${fmt(f.bytes)}</span>
      <button class="pco-dots" data-act="menu" data-id="${f.id}" aria-label="More for ${esc(f.name)}">⋯</button></div>`;
  }
  function largestHtml() {
    const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    const r = big.res;
    return `
      <div class="pco-bar">
        <select data-big="kind" aria-label="Type">${opt('all', 'All types', big.kind)}${Object.entries(KIND).map(([k, [, l]]) => opt(k, l, big.kind)).join('')}</select>
        <select data-big="older" aria-label="Age">${opt(0, 'Any age', big.older)}${opt(90, 'Not changed for 3 months', big.older)}${opt(365, 'Not changed for a year', big.older)}${opt(1095, 'Not changed for 3 years', big.older)}</select>
        <label class="pco-check"><input type="checkbox" data-big="everything" ${big.everything ? 'checked' : ''}> Include apps and Windows</label>
        <span class="pco-grow"></span>${r ? `<span class="pco-dim">${plural(r.count, 'file')}, ${fmt(r.bytes)}</span>` : ''}
      </div>
      <div class="pco-list flat">${!r ? '<div class="pco-empty">Sorting…</div>' : r.rows.map(fileRow).join('') || '<div class="pco-empty">No files of 1 MB or more match.</div>'}</div>${pickBar()}`;
  }
  function dupsHtml() {
    if (dupBusy) return `<div class="pco-card pco-scan" data-live="dups"><b>${esc(dupBusy.label)}…</b><div class="pco-meter"><i style="width:${(100 * dupBusy.frac).toFixed(1)}%"></i></div><span class="pco-dim pco-cut">${esc(dupBusy.file || '')}</span>${btn('cancel-dups', 'Stop')}</div>`;
    if (!dups) return `<div class="pco-card pco-empty"><p>Finds files of 1 MB and up that exist more than once in your own folders. Every match is compared byte for byte, so it can take a few minutes.</p>${btn('find-dups', 'Find duplicates', 'pri')}</div>`;
    const waste = dups.reduce((s, g) => s + g.waste, 0);
    return `
      <div class="pco-bar"><b>${dups.length ? `${fmt(waste)} in extra copies` : 'No duplicates found'}</b><span class="pco-grow"></span>
        ${dups.length ? btn('tick-extras', 'Tick all but the oldest') : ''}${btn('find-dups', '↻ Look again')}</div>
      ${dups.slice(0, 150).map(g => `<div class="pco-dup"><div class="pco-dup-h"><b>${g.files.length} copies</b><span class="pco-dim">${fmt(g.files[0].bytes)} each</span></div>${g.files.map(fileRow).join('')}</div>`).join('')}
      ${dups.length > 150 ? `<div class="pco-dim">Showing the 150 biggest of ${num(dups.length)} groups.</div>` : ''}${pickBar()}`;
  }
  function grownHtml() {
    if (!grown) return '<div class="pco-card pco-empty">Comparing…</div>';
    if (!grown.since) return '<div class="pco-card pco-empty">This was the first scan of this drive. Scan again in a day or more and the folders that grew show up here.</div>';
    return `<div class="pco-bar"><b>Grew since ${Date.now() - grown.since < 0.8 * DAY ? clock(grown.since) : new Date(grown.since).toLocaleDateString([], { month: 'long', day: 'numeric' })}</b></div>
      <div class="pco-list flat">${grown.rows.map(r => `
        <div class="pco-file" data-node="${r.id}"><i class="pco-dot c-${CLS[r.cls]}" title="${CLS_NAME[r.cls]}"></i>
          <span class="pco-file-t"><b>${esc(r.name)}</b><small title="${esc(r.path)}">${esc(folderOf(r.path))}${r.note ? ' · ' + esc(r.note) : ''}</small></span>
          <span class="pco-dim">now ${fmt(r.bytes)}</span><span class="pco-size">+${fmt(r.grew)}</span>
          ${btn('go-map', 'Open', '', `data-id="${r.id}"`)}</div>`).join('') || '<div class="pco-empty">No folder grew by 100 MB or more.</div>'}</div>`;
  }
  function kindsHtml() {
    if (!kinds) return '<div class="pco-card pco-empty">Adding up…</div>';
    const max = kinds.length ? kinds[0].bytes : 1;
    return `<div class="pco-list flat">${kinds.map(k => `
      <button class="pco-kind" data-act="kind" data-kind="${k.kind}"><span>${KIND[k.kind][0]}</span>
        <span class="pco-file-t"><b>${KIND[k.kind][1]}</b><small>${k.exts.slice(0, 4).map(([e]) => esc(e === 'no extension' ? e : '.' + e)).join(', ')} · ${plural(k.count, 'file')}</small></span>
        <span class="pco-kind-b"><i style="width:${(100 * k.bytes / max).toFixed(1)}%"></i></span><span class="pco-size">${fmt(k.bytes)}</span></button>`).join('')}</div>`;
  }
  function gamesHtml() {
    const d = data.games || {}, list = d.v;
    if (!list) return `<div class="pco-card pco-empty">${d.err ? esc(d.err) : 'Measuring your games…'}</div>`;
    if (!list.length) return '<div class="pco-card pco-empty">No games from Steam, Epic, Riot or Xbox found.</div>';
    const total = list.reduce((s, g) => s + g.bytes, 0), max = list[0].bytes;
    return `<div class="pco-bar"><b>${fmt(total)} in ${plural(list.length, 'game')}</b><span class="pco-grow"></span><span class="pco-dim">Saves usually stay in Steam Cloud. Check a game’s page if you’re not sure.</span>${btn('refresh-games', '↻')}</div>
      <div class="pco-list flat">${list.map(g => {
        const old = isIdle(g), auto = startsAlone(g);
        const when = auto ? 'Starts with Windows' : g.played === 0 ? 'Never played' : g.played ? 'Played ' + ago(g.played) : g.store;
        return `<div class="pco-game"><span class="pco-file-t"><b>${esc(g.name)}</b><small>${old ? '💤 ' : ''}${when}${g.extra > 500 * MB ? ` · ${fmt(g.extra)} of it is workshop content` : ''}</small></span>
          <span class="pco-kind-b"><i style="width:${(100 * g.bytes / max).toFixed(1)}%"></i></span><span class="pco-size">${fmt(g.bytes)}</span>
          ${btn('open-game', 'Folder', 'link', `data-id="${esc(g.id)}"`)}${btn('uninstall-game', 'Uninstall…', '', `data-id="${esc(g.id)}"`)}</div>`;
      }).join('')}</div>`;
  }

  // ---- clean up ----------------------------------------------------------------------
  function cleanHtml() {
    const d = data.sizes || {}, v = d.v;
    if (!v) return `<div class="pco-card pco-empty">${d.err ? esc(d.err) : 'Measuring what can go…'}</div>`;
    const open = new Set((last ? last.apps : []).map(a => a.key));
    const row = (i) => `
      <label class="pco-item"><input type="checkbox" data-tick="${i.id}" ${ticks.has(i.id) ? 'checked' : ''} ${cleaning ? 'disabled' : ''}>
        <span class="pco-item-t"><b>${esc(i.name)}</b><small>${esc(i.why)}${i.detail ? ` <span title="${esc(i.detail)}">Found: ${esc(i.detail.split(', ').slice(0, 4).join(', '))}${i.detail.split(', ').length > 4 ? '…' : ''}</span>` : ''}${i.waiting > 50 * MB ? ` Another ${fmt(i.waiting)} is too recent to touch.` : ''}${i.exe && open.has(i.exe) ? `<em>⚠️ ${esc(i.app)} is open. Close it first, or its cache is skipped.</em>` : ''}</small></span>
        <span class="pco-size">${fmt(i.bytes)}</span></label>`;
    const safe = v.items.filter(i => i.group === 'safe'), redo = v.items.filter(i => i.group === 'redo');
    const sum = v.items.filter(i => ticks.has(i.id)).reduce((s, i) => s + i.bytes, 0);
    const res = cleaned && !cleaning ? `<div class="pco-card pco-done"><b>✓ ${fmt(cleaned.freed)} freed</b><span class="pco-dim">${cleaned.freeNow ? `${fmt(cleaned.freeNow)} free now.` : ''}</span>
      ${cleaned.results.filter(r => r.locked || r.error).map(r => `<small>⚠️ ${esc(r.name || r.id)}: ${r.error ? esc(r.error) : 'some of it is in use and was skipped.'}</small>`).join('')}</div>` : '';
    return `
      ${res}
      <div class="pco-card pco-total">
        ${cleaning ? `<div class="pco-grow" data-live="clean"><b>${esc(cleaning.label || 'Starting')}…</b> <span class="pco-dim">${fmt(cleaning.freed)} freed so far</span></div>${btn('cancel-clean', 'Stop')}`
        : `<div class="pco-grow"><span class="pco-hero">${fmt(sum)}</span> <span class="pco-dim">ticked below</span></div>${btn('refresh-sizes', d.busy ? 'Measuring…' : '↻', 'link', d.busy ? 'disabled' : 'aria-label="Measure again"')}${btn('clean', 'Clean up', 'pri', sum ? '' : 'disabled')}`}
      </div>
      <div class="pco-h">Safe to clear</div>
      <div class="pco-list">${safe.map(row).join('') || '<div class="pco-empty">Nothing here right now.</div>'}
        ${v.bin.items ? `<div class="pco-item"><span class="pco-item-i">🗑️</span><span class="pco-item-t"><b>Recycle Bin</b><small>${plural(v.bin.items, 'item')} you deleted. Look inside first if you’re not sure.</small></span><span class="pco-size">${fmt(v.bin.bytes)}</span>${btn('open', 'Look', 'link', 'data-what="bin"')}${btn('empty-bin', 'Empty')}</div>` : ''}
        <div class="pco-item"><span class="pco-item-i">🛡️</span><span class="pco-item-t"><b>Windows clean-up</b><small>Clears installed updates and old Windows parts. Asks for administrator rights and can take 10 minutes or more.</small></span>${btn('system-clean', sysClean ? 'Running…' : 'Run', '', sysClean ? 'disabled' : '')}</div></div>
      ${redo.length ? `<div class="pco-h">Comes back when needed</div><div class="pco-list">${redo.map(row).join('')}</div>` : ''}
      ${v.spots.length ? `<div class="pco-h">Big things only you can decide on</div><div class="pco-list">
        ${v.spots.map(s => `<div class="pco-item"><span class="pco-item-t"><b>${esc(s.name)}</b><small>${esc(s.tip)}</small></span><span class="pco-size">${fmt(s.bytes)}</span>${s.open ? btn('open', 'Open', '', `data-what="${s.open === 'cleanmgr' ? 'cleanmgr' : 'spot:' + s.id}"`) : ''}</div>`).join('')}</div>` : ''}`;
  }
  async function runClean() {
    const v = got('sizes'), items = v.items.filter(i => ticks.has(i.id));
    const sum = items.reduce((s, i) => s + i.bytes, 0);
    const ok = await ask({ title: `Delete ${fmt(sum)} for good?`, message: `${items.map(i => i.name).join(', ')}. This skips the Recycle Bin and can’t be undone.`, confirmText: 'Clean up', danger: true });
    if (!ok) return;
    cleaning = { label: '', freed: 0 }; cleaned = null; notice = null; render();
    try { cleaned = await call('clean', items.map(i => i.id)); } catch (e) { notice = { text: e.message, kind: 'bad' }; }
    cleaning = null; render();
    loadSizes(true); loadOverview(true); keepUp(true);
  }
  async function emptyBin() {
    const o = await guarded(() => call('overview'));
    if (!o) return;
    if (!o.bin.items) { say('The Recycle Bin is already empty.'); return; }
    if (!(await ask({ title: 'Empty the Recycle Bin?', message: `${plural(o.bin.items, 'item')} (${fmt(o.bin.bytes)}) are deleted for good. This can’t be undone.`, confirmText: 'Empty', danger: true }))) return;
    const r = await guarded(() => call('emptyBin'));
    if (r) say(r.left ? `${fmt(r.freed)} freed. ${plural(r.left, 'item')} couldn’t be deleted.` : `${fmt(r.freed)} freed.`);
    loadOverview(true); if (got('sizes')) loadSizes(true); keepUp(true);
  }
  async function systemClean() {
    if (!(await ask({ title: 'Run Windows clean-up?', message: 'Windows asks for administrator rights, then a window shows the progress. It deletes installed update files and replaced Windows parts for good. Updates you already have stay installed.', confirmText: 'Run' }))) return;
    sysClean = true; render();
    const r = await guarded(() => call('systemClean'));
    sysClean = false;
    if (r) say(r.denied ? 'Windows clean-up didn’t run, because it needs administrator rights.' : r.ok ? 'Windows clean-up finished.' : `Windows clean-up stopped early (code ${r.code}).`, r.ok ? 'ok' : 'warn');
    loadOverview(true); keepUp(true, true);
  }

  // ---- startup -------------------------------------------------------------------------
  function startupHtml() {
    const d = data.startup || {}, v = d.v;
    if (!v) return `<div class="pco-card pco-empty">${d.err ? esc(d.err) : 'Reading what starts with Windows…'}</div>`;
    const row = (s) => `
      <div class="pco-item"><button class="pco-switch${s.on ? ' on' : ''}" role="switch" aria-checked="${s.on}" aria-label="${esc(s.name)}" data-act="startup" data-id="${esc(s.id)}" ${s.locked || s.busy ? 'disabled' : ''}><i></i></button>
        <span class="pco-item-t"><b>${esc(s.name)}</b><small>${[s.by, s.note, s.missing ? 'The program is gone, so this does nothing.' : '', s.admin ? '🛡️ Needs administrator rights to change.' : ''].filter(Boolean).map(esc).join(' · ')}</small></span>
        ${s.mem ? `<span class="pco-dim">using ${fmt(s.mem)} now</span>` : ''}</div>`;
    const on = v.filter(s => s.on), off = v.filter(s => !s.on);
    return `<div class="pco-bar"><b>${plural(on.length, 'app')} start${on.length === 1 ? 's' : ''} with Windows</b><span class="pco-grow"></span><span class="pco-dim">Off only stops the automatic start. The app still opens when you want it.</span>${btn('refresh-startup', '↻', 'link', 'aria-label="Refresh"')}</div>
      <div class="pco-list">${on.map(row).join('')}</div>
      <details data-k="off" ${openFolds.has('off') ? 'open' : ''}><summary class="pco-h">Off (${off.length})</summary><div class="pco-list">${off.map(row).join('')}</div></details>`;
  }
  async function toggleStartup(id) {
    const s = got('startup').find(x => x.id === id);
    if (!s || s.busy) return;
    if (s.on && s.keep && !(await ask({ title: `Turn off ${s.name}?`, message: s.note, confirmText: 'Turn off' }))) return;
    s.busy = true; s.on = !s.on; render();
    const r = await guarded(() => call('setStartup', id, s.on));
    s.busy = false;
    if (!r || r.denied) s.on = !s.on;
    if (r && r.denied) say('Nothing changed, because Windows needs administrator rights for that one.', 'warn'); else render();
  }

  // ---- speed ---------------------------------------------------------------------------
  const nameOf = (a) => (names[a.key] && names[a.key].name) || a.name.replace(/\.exe$/i, '');
  function appsHtml() {
    if (!last) return '<div class="pco-empty">Reading…</div>';
    const own = last.apps.filter(a => !a.system).sort((a, b) => b[sortBy] - a[sortBy]).slice(0, 14);
    const sys = last.apps.filter(a => a.system);
    const max = Math.max(...own.map(a => a.mem), 1);
    return own.map(a => `
      <div class="pco-app"><span class="pco-file-t"><b title="${esc(a.name)}">${esc(a.own ? 'EngOrg' : nameOf(a))}</b><small>${plural(a.count, 'process', 'processes')}</small></span>
        <span class="pco-kind-b"><i style="width:${(100 * a.mem / max).toFixed(1)}%"></i></span><span class="pco-size">${fmt(a.mem)}</span><span class="pco-size">${a.cpu < 0.1 ? '0' : a.cpu.toFixed(1)}%</span>
        ${a.own ? '<span></span>' : btn('end', 'Close', '', `data-key="${esc(a.key)}"`)}</div>`).join('')
      + `<div class="pco-app"><span class="pco-file-t"><b>Windows and services</b><small>${plural(sys.reduce((s, a) => s + a.count, 0), 'process', 'processes')}</small></span><span></span><span class="pco-size">${fmt(sys.reduce((s, a) => s + a.mem, 0))}</span><span class="pco-size">${sys.reduce((s, a) => s + a.cpu, 0).toFixed(1)}%</span><span></span></div>`;
  }
  function speedHtml() {
    const o = got('overview'), sw = got('switches');
    return `
      <div class="pco-tiles" data-live="tiles">${tilesHtml()}</div>
      ${o && o.plans.length ? `<div class="pco-h">Power plan</div><div class="pco-seg">${o.plans.map(p => `<button class="${p.active ? 'on' : ''}" aria-pressed="${p.active}" data-act="plan" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>` : ''}
      <div class="pco-h">Running now<span class="pco-seg small"><button class="${sortBy === 'mem' ? 'on' : ''}" data-act="sort" data-by="mem">By memory</button><button class="${sortBy === 'cpu' ? 'on' : ''}" data-act="sort" data-by="cpu">By processor</button></span>${btn('open', 'Task Manager', 'link', 'data-what="taskmgr"')}</div>
      <div class="pco-list flat" data-live="apps">${appsHtml()}</div>
      <div class="pco-h">Windows settings</div>
      <div class="pco-list">${sw ? sw.map(s => `
        <div class="pco-item"><button class="pco-switch${s.on ? ' on' : ''}" role="switch" aria-checked="${s.on}" aria-label="${esc(s.name)}" data-act="switch" data-id="${s.id}"><i></i></button>
          <span class="pco-item-t"><b>${esc(s.name)}</b><small>${esc(s.hint)}</small></span></div>`).join('') : '<div class="pco-empty">Reading…</div>'}</div>`;
  }
  async function endApp(key) {
    const a = last && last.apps.find(x => x.key === key);
    if (!a) return;
    const label = nameOf(a);
    if (!(await ask({ title: `Close ${label}?`, message: 'Save your work in it first.', confirmText: 'Close' }))) return;
    let r = await guarded(() => call('endApp', key, false));
    if (r && !r.closed && await ask({ title: `${label} is still open`, message: 'It may be asking you to save. Forcing it closed loses anything unsaved.', confirmText: 'Force it closed', cancelText: 'Leave it', danger: true })) r = await guarded(() => call('endApp', key, true));
    if (r && r.closed) say(`${label} is closed.`);
    tickLive();
  }

  // ---- menu, tooltip -------------------------------------------------------------------
  function closeMenu() { const m = document.querySelector('.pco-menu'); if (m) m.remove(); }
  async function openMenu(id, x, y) {
    closeMenu(); hideTip();
    if (!/^[df]\d+$/.test(id)) return;
    const f = await guarded(() => call('info', id));
    if (!f) return;
    const g = f.guard || {};
    const m = document.createElement('div');
    m.className = 'pco-menu';
    const name = f.path.split('\\').filter(Boolean).pop();
    m.innerHTML = `<div class="pco-menu-h"><b>${esc(name)}</b><span>${fmt(f.bytes)}</span></div>
      ${f.dir ? '<button data-m="go">Go into this folder</button>' : ''}<button data-m="reveal">Show in File Explorer</button><button data-m="copy">Copy its path</button>
      ${g.block ? `<div class="pco-menu-why">🔒 ${esc(g.block)}</div>${{ apps: '<button data-m="apps">Open Installed apps</button>', games: '<button data-m="games">Open the Games list</button>', clean: '<button data-m="clean">Go to Clean up</button>' }[g.go] || ''}`
        : `<button data-m="trash" class="bad">Move to Recycle Bin</button>`}`;
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
    m.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
    m.addEventListener('click', async (e) => {
      const what = e.target.dataset.m;
      if (!what) return;
      closeMenu();
      if (what === 'go') { sub = 'map'; openFolder(id); }
      if (what === 'reveal') guarded(() => call('reveal', id));
      if (what === 'copy') { await navigator.clipboard.writeText(f.path).catch(() => {}); say('Path copied.'); }
      if (what === 'apps') guarded(() => call('open', 'apps'));
      if (what === 'games') goTo('storage', 'games');
      if (what === 'clean') goTo('clean');
      if (what === 'trash' && (await ask({ title: `Move “${name}” to the Recycle Bin?`, message: `${fmt(f.bytes)}. ${g.warn ? g.warn + ' ' : ''}You can put it back until you empty the bin.`, confirmText: 'Move', danger: !!g.warn }))) trash([id]);
    });
  }
  async function trash(ids) {
    say(`Moving ${plural(ids.length, 'item')} to the Recycle Bin…`, 'busy');
    const r = await guarded(() => call('trash', ids));
    if (!r) return;
    if (r.state) scan = { ...scan, ...r.state };
    const bad = r.failed.length ? ` ${plural(r.failed.length, 'item')} stayed: ${r.failed[0].why}` : '';
    if (r.done.length) notice = { text: `${fmt(r.bytes)} moved to the Recycle Bin. The space comes back when you empty it.${bad}`, kind: bad ? 'warn' : 'ok', act: ['empty-bin', 'Empty it now'] };
    else notice = { text: bad.trim() || 'Nothing was moved.', kind: 'warn' };
    await reread();
    loadOverview(true); keepUp(true);
  }
  let tip = null;
  function hideTip() { if (tip) tip.style.display = 'none'; }
  function onMapMove(e) {
    const el = e.target.closest && e.target.closest('.pco-map [data-node]');
    root.querySelectorAll('.pco-line.hl').forEach(l => l.classList.remove('hl'));
    if (!el || !view) { hideTip(); return; }
    const n = nodes.get(el.dataset.node);
    if (!n) return;
    const line = [...root.querySelectorAll('.pco-map > [data-node]')].find(t => t.contains(el));
    const row = line && root.querySelector(`.pco-line[data-top="${line.dataset.top || line.dataset.node}"]`);
    if (row) row.classList.add('hl');
    if (!tip) { tip = document.createElement('div'); tip.className = 'pco-tip'; document.body.appendChild(tip); }
    tip.innerHTML = `<b>${esc(n.name)}</b><span>${fmt(n.bytes)} · ${(100 * n.bytes / view.node.bytes).toFixed(1)}% of ${esc(view.node.name)}</span><span><i class="c-${CLS[n.cls]}"></i>${CLS_NAME[n.cls]}${n.inside ? ' · in ' + esc(n.inside) : ''}</span>${n.note ? `<em>${esc(n.note)}</em>` : ''}`;
    tip.style.display = 'flex';
    const r = tip.getBoundingClientRect();
    tip.style.left = Math.min(e.clientX + 14, innerWidth - r.width - 8) + 'px';
    tip.style.top = (e.clientY + 18 + r.height > innerHeight ? e.clientY - r.height - 10 : e.clientY + 18) + 'px';
  }

  // ---- drawing and clicks ----------------------------------------------------------------
  function render() {
    if (!root) return;
    const body = root.querySelector('.pco-body');
    root.querySelectorAll('.pco-tab').forEach(t => { const on = t.dataset.page === page; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); });
    const key = page + '/' + (page === 'storage' ? sub : '');
    const top = body.dataset.key === key ? body.scrollTop : 0;
    const side = body.dataset.key === key && view && body.dataset.dir === view.node.id ? (body.querySelector('.pco-side-list') || {}).scrollTop : 0;
    const note = notice ? `<div class="pco-notice s-${notice.kind}" role="status"><span>${{ ok: '✓', warn: '⚠️', bad: '⛔', busy: '⏳' }[notice.kind]} ${esc(notice.text)}</span>${notice.act ? btn(notice.act[0], notice.act[1]) : ''}${notice.kind === 'busy' ? '' : '<button class="pco-dots" data-act="hush" aria-label="Dismiss">✕</button>'}</div>` : '';
    body.innerHTML = note + { home: homeHtml, storage: storageHtml, clean: cleanHtml, startup: startupHtml, speed: speedHtml }[page]();
    body.classList.toggle('fill', page === 'storage' && sub === 'map' && !!scan && !scanning);
    body.dataset.key = key; body.dataset.dir = view ? view.node.id : '';
    body.scrollTop = top;
    const s = body.querySelector('.pco-side-list'); if (s && side) s.scrollTop = side;
    hideTip();
    drawMap();
  }
  function goTo(p, s) {
    page = p; if (s) sub = s;
    notice = null; closeMenu();
    render(); enter();
  }
  // What a page needs when you land on it.
  async function enter() {
    loadOverview();
    if (page === 'home') { loadSizes(); loadGames(); loadStartup(); }
    if (page === 'clean') { loadSizes(); if (!last) last = await window.api.pcOptimizer.sample().catch(() => null); }
    if (page === 'startup') loadStartup();
    if (page === 'speed') { loadSwitches(); if (!Object.keys(names).length) window.api.pcOptimizer.appNames().then(n => { if (!n || n.error) return; names = n; const el = root.querySelector('[data-live="apps"]'); if (el) el.innerHTML = appsHtml(); }).catch(() => {}); }
    if (page === 'home' || page === 'speed') tickLive();
    if (page === 'storage') {
      if (scan && !scanning) keepUp(true);
      if (!scan && !scanning) {
        scan = await window.api.pcOptimizer.state().catch(() => null);
        if (scan && scan.error) scan = null;
        // Nothing scanned yet: the map is why you came, so start with the Windows drive.
        if (!scan && sub !== 'games') { await loadOverview(); const o = got('overview') || await guarded(() => call('overview')); const d = o && (o.drives.find(x => x.system) || o.drives[0]); if (d && !scanning && page === 'storage') startScan(d.root); return; }
        render();
        if (scan) keepUp(true);
      }
      loadSub();
    } else keepUp(true);
  }

  async function findDups() {
    if (dupBusy) return;
    dupBusy = { label: 'Comparing files', frac: 0 }; picked.clear(); render();
    const r = await guarded(() => call('duplicates'));
    dupBusy = null;
    if (r && !r.cancelled) dups = r;
    render();
  }

  const ACTS = {
    page: (b) => goTo(b.dataset.page),
    sub: (b) => { picked.clear(); goTo('storage', b.dataset.sub); },
    hush: () => { notice = null; render(); },
    'refresh-home': () => { loadOverview(true); loadSizes(true); loadGames(true); loadStartup(true); },
    'refresh-games': () => loadGames(true), 'refresh-sizes': () => loadSizes(true), 'refresh-startup': () => loadStartup(true),
    'scan-drive': (b) => { if (scan && scan.root === b.dataset.root && !scanning) { goTo('storage', 'map'); openFolder('d0'); } else startScan(b.dataset.root); },
    'scan-folder': async () => { const p = await guarded(() => call('pickFolder')); if (p) startScan(p); },
    rescan: () => startScan(scan.root),
    'cancel-scan': () => call('cancel', 'scan').catch(() => {}),
    'cancel-dups': () => call('cancel', 'dups').catch(() => {}),
    'cancel-clean': () => call('cancel', 'clean').catch(() => {}),
    go: (b) => openFolder(b.dataset.id),
    'go-map': (b) => { sub = 'map'; openFolder(b.dataset.id); },
    menu: (b, e) => openMenu(b.dataset.id, e.clientX || b.getBoundingClientRect().left, e.clientY || b.getBoundingClientRect().bottom),
    kind: (b) => { big = { ...big, kind: b.dataset.kind, everything: true, res: null }; goTo('storage', 'largest'); },
    'find-dups': findDups,
    'tick-extras': () => { picked.clear(); for (const g of dups) for (const f of g.files.slice(1)) if (!(f.guard && (f.guard.block || f.guard.warn))) picked.set(f.id, f.bytes); render(); },
    unpick: () => { picked.clear(); render(); },
    'trash-picked': async () => { const sum = [...picked.values()].reduce((a, b) => a + b, 0); if (await ask({ title: `Move ${plural(picked.size, 'file')} to the Recycle Bin?`, message: `${fmt(sum)}. You can put them back until you empty the bin.`, confirmText: 'Move' })) trash([...picked.keys()]); },
    'open-game': (b) => guarded(() => call('openGame', b.dataset.id)),
    'uninstall-game': async (b) => { const r = await guarded(() => call('uninstallGame', b.dataset.id)); if (r) say(r.store === 'Steam' ? 'Steam opens and asks you to confirm. This list updates by itself when it’s done.' : 'Find the game in the list that opened, then choose Uninstall. This list updates by itself.'); },
    clean: runClean, 'empty-bin': emptyBin, 'system-clean': systemClean,
    open: (b) => guarded(() => call('open', b.dataset.what)),
    startup: (b) => toggleStartup(b.dataset.id),
    switch: async (b) => { const s = got('switches').find(x => x.id === b.dataset.id); s.on = !s.on; render(); const r = await guarded(() => call('setSwitch', s.id, s.on)); if (!r || !r.ok) { s.on = !s.on; if (r) say('Windows didn’t keep that change.', 'warn'); else render(); } },
    plan: async (b) => { const r = await guarded(() => call('setPlan', b.dataset.id)); if (r && r.ok) { for (const p of got('overview').plans) p.active = p.id === b.dataset.id; render(); } else if (r) say('Windows didn’t switch the plan.', 'warn'); },
    sort: (b) => { sortBy = b.dataset.by; render(); },
    end: (b) => endApp(b.dataset.key),
  };
  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (b && !b.disabled) { ACTS[b.dataset.act](b, e); return; }
    const t = e.target.closest('.pco-map [data-node]');
    if (t) { const n = nodes.get(t.dataset.node); if (n && n.dir) openFolder(n.id); else if (n && !n.group) openMenu(n.id, e.clientX, e.clientY); }
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.tick) { if (t.checked) ticks.add(t.dataset.tick); else ticks.delete(t.dataset.tick); render(); }
    if (t.dataset.pick) {
      const g = dups && sub === 'dups' && dups.find(x => x.files.some(f => f.id === t.dataset.pick));
      if (t.checked && g && g.files.filter(f => f.id !== t.dataset.pick).every(f => picked.has(f.id))) { say('One copy has to stay, so the last one can’t be ticked.', 'warn'); return; }
      if (t.checked) picked.set(t.dataset.pick, Number(t.dataset.bytes)); else picked.delete(t.dataset.pick);
      render();
    }
    if (t.dataset.big) { big = { ...big, [t.dataset.big]: t.type === 'checkbox' ? t.checked : t.dataset.big === 'older' ? Number(t.value) : t.value, res: null }; picked.clear(); render(); loadSub(); }
  }
  function goUp() { if (view && view.crumbs.length > 1) openFolder(view.crumbs[view.crumbs.length - 2].id); }
  const onMapPage = () => shown && root && root.offsetParent && page === 'storage' && sub === 'map' && view && !scanning;

  function wire() {
    if (wired) return;
    wired = true;
    window.api.pcOptimizer.onProgress((p) => {
      if (p.kind === 'scan' && scanning) { Object.assign(scanning, p); const el = root.querySelector('[data-live="scan"]'); if (el) el.outerHTML = scanningHtml(); }
      if (p.kind === 'dups' && dupBusy) { Object.assign(dupBusy, p); const el = root.querySelector('[data-live="dups"]'); if (el) el.outerHTML = dupsHtml(); }
      if (p.kind === 'clean' && cleaning) { Object.assign(cleaning, p); const el = root.querySelector('[data-live="clean"]'); if (el) el.innerHTML = `<b>${esc(p.label)}…</b> <span class="pco-dim">${fmt(p.freed)} freed so far</span>`; }
    });
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('.pco-menu')) closeMenu(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeMenu();
      if (e.key === 'Backspace' && onMapPage() && !e.target.closest('input,textarea,select,[contenteditable]')) { e.preventDefault(); goUp(); }
    });
    const back = () => { if (shown && Date.now() - checkedAt > 3000) keepUp(true); }; // from Steam, Explorer or Windows' app list
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    document.addEventListener('mouseup', (e) => { if (e.button === 3 && onMapPage()) goUp(); }); // the mouse's back button
  }

  return {
    mount(el) {
      if (!el || root === el) return;
      root = el;
      root.classList.add('pco');
      root.innerHTML = `<div class="pco-tabs" role="tablist">${PAGES.map(([k, l]) => `<button class="pco-tab" role="tab" data-act="page" data-page="${k}">${l}</button>`).join('')}</div><div class="pco-body"></div>`;
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      root.addEventListener('contextmenu', (e) => { const n = e.target.closest('[data-node]'); if (n) { e.preventDefault(); openMenu(n.dataset.node, e.clientX, e.clientY); } });
      root.addEventListener('mousemove', (e) => { onMapMove(e); onSparkMove(e); });
      root.addEventListener('mouseleave', () => { hideTip(); onSparkMove({ target: root }); });
      root.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.k; if (k) { if (e.target.open) openFolds.add(k); else openFolds.delete(k); } }, true);
      resize = new ResizeObserver(() => drawMap());
      resize.observe(root);
      wire();
    },
    activate() {
      shown = true;
      render(); enter();
      clearInterval(timer);
      timer = setInterval(() => { tickLive(); keepUp(); }, 2000);
    },
    deactivate() { shown = false; clearInterval(timer); timer = null; closeMenu(); hideTip(); },
    openAt(p, s) { goTo(p, s); },
    _squarify: squarify,
  };
})();
window.pcOptimizer = pcOptimizer;
