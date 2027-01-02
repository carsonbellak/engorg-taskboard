// Remote Desktop utility: see and control your other PC from anywhere, and send it this PC's version of the program.
// The connection is renderer/remote-core.js, what needs Node is ipc/remote-desktop.js. Desktop-only (no PWA mirror).
//
// The two PCs find each other under the path the existing rules already allow for the signed-in user:
//   users/{uid}/data/remote/hosts/{hostId}   { name, seen }              a PC that lets the others connect, touched every 2 min
//   users/{uid}/data/remote/calls/{callId}   { to, at, offer, answer }   sealed with the pairing code, deleted once connected
// The listener runs app-wide (start(), from app.js, main window only), so this PC is reachable on every screen.
const remoteDesktop = (() => {
  const BEAT = 120000, FRESH = 5 * 60000, OLD = 10 * 60000;
  const api = () => window.api && window.api.remote;
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML.replace(/"/g, '&quot;'); };
  const svg = (d, w = 18) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', send: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/>',
    off: '<path d="M12 3v9"/><path d="M6.3 7a8 8 0 1 0 11.4 0"/>', trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  };

  let box = null, me = null, hosts = [], host = null, offHosts = null, beat = 0, isMain = false, controlled = null, status = null;
  let ses = null, busy = '', adding = false, upd = null, again = 0, screens = null, mode = 'sharp', delay = 0, blocked = false, locked = false, stream = null;

  // The EngOrg Helper on the other PC: there = what that PC said about it, up = connected, secure = the lock screen or an administrator
  // prompt is in front, all = it also gets the normal keys and clicks (a window there runs as administrator).
  const NONE = { there: null, up: false, secure: false, all: false, black: false, no: '', w: 16, h: 9, way: null, timer: 0 }; let hv = { ...NONE };

  const signedIn = () => typeof firebaseSync !== 'undefined' && !!firebaseSync.user && !!firebaseSync.db;
  const base = () => firebaseSync.db.collection('users').doc(firebaseSync.user.uid).collection('data').doc('remote');
  const signal = {
    call: (to, id, offer) => base().collection('calls').doc(id).set({ to, offer, at: Date.now() }),
    answer: (id, answer) => base().collection('calls').doc(id).update({ answer }),
    done: (id) => { base().collection('calls').doc(id).delete().catch(() => {}); },
    onAnswer: (id, cb) => base().collection('calls').doc(id).onSnapshot(s => { const d = s.data(); if (d && d.answer) cb(d.answer); }, () => {}),
    onCall: (hostId, cb) => base().collection('calls').where('to', '==', hostId).onSnapshot(s => {
      for (const c of s.docChanges()) if (c.type === 'added') { const d = c.doc.data(); if (Date.now() - d.at > OLD) c.doc.ref.delete().catch(() => {}); else if (!d.answer) cb(c.doc.id, d.offer); }
    }, () => {}),
  };

  // ---- this PC lets the others in ----------------------------------------------------------------
  async function start() {
    if (!api()) return;
    isMain = true;
    api().onBlocked(on => host && host.blocked(on));
    api().onDesk(state => host && host.desk(state));
    api().onHelperBytes(b => host && host.helperBytes(b)); api().onHelperEnd(() => host && host.helperEnd());
    api().onChanged(() => refresh().then(listen));
    await refresh();
    // Copied here from another PC: be a device of its own in Share, or files between the two would count as its own.
    if (me && me.movedIn && localStorage.getItem('engorg_moved_in') !== String(me.movedIn)) { localStorage.removeItem('engorg_share_device_id'); localStorage.removeItem('engorg_share_device'); localStorage.setItem('engorg_moved_in', String(me.movedIn)); }
    if (typeof firebaseSync !== 'undefined' && firebaseSync.auth) firebaseSync.auth.onAuthStateChanged(() => listen());
    listen();
    api().onDo(asked); api().canDo();
  }
  async function refresh() { const r = await api().state(); if (!r.error) me = r; render(); }
  let listeningAs = '';
  function listen() {
    const want = isMain && me && me.hosting && signedIn() ? firebaseSync.user.uid : '';
    if (want === listeningAs) return;
    if (host) { host.stop(); host = null; clearInterval(beat); }
    listeningAs = want;
    if (!want) return;
    host = RemoteCore.host({ signal, api: api(), hostId: me.hostId, worker: () => worker, onState: s => { controlled = s.on ? s.name : null; pill(); render(); } });
    host.start();
    const touch = () => base().collection('hosts').doc(me.hostId).set({ name: me.name, seen: Date.now() }).catch(() => {});
    touch(); beat = setInterval(touch, BEAT);
    api().listening().then(r => { if (r && r.note) say(r.note, 'info'); });
  }
  /** Always visible while somebody has the mouse of this PC. */
  function pill() {
    let p = document.getElementById('rmt-pill');
    if (!controlled) { if (p) p.remove(); return; }
    if (!p) { p = document.createElement('div'); p.id = 'rmt-pill'; document.body.appendChild(p); p.addEventListener('click', e => { if (e.target.closest('button') && host) host.drop(); }); }
    p.innerHTML = `<span class="rmt-dot on"></span><span>${esc(controlled)} is controlling this PC</span><button>Stop</button>`;
  }

  // ---- working with the program on another one, without its screen -----------------------------------
  let worker = null;        // what this PC answers: { answer(question), listen(tell) → stop }
  /** The PCs this one can control: [{ id, name }]. */
  const pcs = async () => { if (!api()) return []; if (!me) await refresh(); return me ? me.paired.map(({ id, name }) => ({ id, name })) : []; };
  /** → { ask(question), waiting, close(), ended }. Throws at once when that PC is off. */
  async function link(id, { onNews, onState } = {}) {
    await pcs(); if (!signedIn()) throw Object.assign(new Error('Sign in to EngOrg on this PC first.'), { code: 'signin' });
    const h = (await base().collection('hosts').doc(id).get()).data();
    if (!h || Date.now() - h.seen > FRESH) throw Object.assign(new Error(`${nameOf(id)} is off, or EngOrg isn’t open there.`), { code: 'off' });
    return RemoteCore.work({ signal, api: api(), hostId: id, name: me.name, onNews, onState });
  }
  /** Opens this page with that PC's screen on it. */
  async function show(id) { if (window.openEngineeringUtility) window.openEngineeringUtility('remote-desktop'); await pcs(); if (!ses || ses.id !== id) open(id); }

  // ---- connecting to another one --------------------------------------------------------------------
  const nameOf = (id) => ((me && me.paired.find(p => p.id === id)) || hosts.find(h => h.id === id) || {}).name || 'your PC';
  const online = (id) => { const h = hosts.find(k => k.id === id); return !!h && Date.now() - h.seen < FRESH; };
  async function open(id, quiet) {
    if (ses || (busy && !quiet)) return;
    busy = `Connecting to ${nameOf(id)}…`; render();
    try {
      const s = await RemoteCore.connect({ signal, api: api(), hostId: id, name: me.name, onStream: st => { stream = st; attach(); },
        onMessage: m => {
          if (m.t === 'screens') { screens = m; bar(); }
          else if (m.t === 'delay') { delay = m.ms; const d = box && box.querySelector('.rmt-delay'); if (d) d.textContent = `${delay} ms`; }
          else if (m.t === 'clip') { if (m.s) api().clipWrite(m.s); }
          else if (m.t === 'blocked') { blocked = m.on; if (m.on && hv.up) hv.all = true; bar(); }
          else if (m.t === 'helper') { hv.there = m; if (m.on && !m.old && m.listed) helperOn(); bar(); }
          else if (m.t === 'desk') { locked = m.s === 'locked'; bar(); }
        },
        onState: x => { if (!ses || x.on) return; const back = again; ses = null; stream = null; screens = null; upd = null; blocked = locked = false; helperOff(); grab(false); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); if (back) comeBack(id, back); else { busy = ''; if (x.why === 'lost') say('The connection was lost.', 'error'); render(); } } });
      ses = { id, ...s, raw: s }; busy = ''; again = 0; render();
      return true;
    } catch (e) {
      if (quiet) throw e;
      busy = ''; say(e.code === 'network' ? e.message + ' Install the free app Tailscale on both PCs, sign in to the same account, and try again.' : e.message, 'error'); render();
    }
  }
  /** After an update or a restart: keeps trying until the other PC is back. */
  async function comeBack(id, until) {
    busy = `${nameOf(id)} is restarting. Connects again by itself…`; render();
    await new Promise(r => setTimeout(r, 12000));
    while (Date.now() < until) { try { await open(id, true); say(`${nameOf(id)} is back.`, 'success'); return; } catch (_) { busy = `${nameOf(id)} is restarting. Connects again by itself…`; render(); await new Promise(r => setTimeout(r, 4000)); } }
    again = 0; busy = ''; say(`${nameOf(id)} didn’t come back. If the new version didn’t start, it puts the old one back after 3 minutes: try again shortly.`, 'error'); render();
  }

  // ---- the lock screen and administrator prompts, through the helper there ------------------------------------------
  function helperOff() { clearTimeout(hv.timer); if (hv.way) hv.way.close(); hv = { ...NONE }; if (api().viewStop) api().viewStop(); cover(); }
  async function helperOn() {
    const s = ses; clearTimeout(hv.timer); if (!s || hv.way) return;
    const way = s.raw.helper(b => { if (hv.way === way) api().viewData(b); }, () => {
      if (hv.way !== way) return; hv.way = null; hv.up = hv.secure = hv.black = false; cover(); bar();
      if (ses === s && !hv.no) hv.timer = setTimeout(helperOn, 4000);                   // it starts again after somebody signs in or out
    });
    hv.way = way; hv.no = ''; await api().viewStart(s.id);
  }
  async function helperSays(what, d) {
    if (!hv.way) return;
    if (what === 'up') { hv.up = true; if (blocked) hv.all = true; }
    else if (what === 'desk') { hv.secure = d.name !== 'Default'; hv.w = d.w || 16; hv.h = d.h || 9; hv.black = false; cover(); }
    else if (what === 'black') hv.black = d;
    else if (what === 'no') { hv.no = d.why; if (d.why === 'other') setTimeout(() => { if (hv.no === 'other') { hv.no = ''; helperOn(); } }, 8000); const w = hv.way; hv.way = null; hv.up = hv.secure = false; w.close(); cover(); }
    else if (what === 'pic') {
      const way = hv.way; try { const i = await createImageBitmap(new Blob([d], { type: 'image/jpeg' })), c = box && box.querySelector('.rmt-lock'); if (c && hv.secure) { if (c.width !== i.width || c.height !== i.height) { c.width = i.width; c.height = i.height; } c.getContext('2d').drawImage(i, 0, 0); } i.close(); } catch (_) {}
      if (hv.way === way) api().viewGot(); return;
    }
    bar();
  }
  /** Its picture lies over the normal one while that one can't show anything. */
  function cover() { const c = box && box.querySelector('.rmt-lock'); if (c && c.hidden === hv.secure) { c.hidden = !hv.secure; c.getContext('2d').clearRect(0, 0, c.width, c.height); } }
  /** Mouse and keys go to the helper while only it can use them, otherwise the normal way. */
  const viaHelper = () => hv.up && (hv.secure || hv.all);
  const press = (l) => { if (ses) viaHelper() ? api().viewInput(l, hv.secure, screens) : ses.raw.input(l); };

  // ---- mouse, keys, clipboard ---------------------------------------------------------------------------
  let grabbed = false, next = null, ctrlDown = false;
  function grab(on) { if (grabbed === on) return; grabbed = on; api().grab(on); if (!on && ses) { ses.raw.tell({ t: 'release' }); if (hv.up) api().viewInput([{ t: 'release' }], hv.secure, screens); } const st = box && box.querySelector('.rmt-stage'); if (st) st.classList.toggle('grab', on); }
  function at(v, e) {
    const W = hv.secure ? hv.w : v.videoWidth || 16, H = hv.secure ? hv.h : v.videoHeight || 9, r = v.getBoundingClientRect(), k = Math.min(r.width / W, r.height / H), w = W * k, h = H * k;
    return [(e.clientX - r.left - (r.width - w) / 2) / w, (e.clientY - r.top - (r.height - h) / 2) / h];
  }
  function wire(stage, v) {
    const S = () => ses && ses.raw, inside = (p) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
    stage.addEventListener('pointermove', e => { const first = !next; next = at(v, e); if (first) requestAnimationFrame(() => { if (S() && next && inside(next)) viaHelper() ? press([{ t: 'm', x: next[0], y: next[1] }]) : S().move(...next); next = null; }); });
    stage.addEventListener('pointerdown', e => { const p = at(v, e); if (!S() || !inside(p)) return; e.preventDefault(); stage.focus(); try { stage.setPointerCapture(e.pointerId); } catch (_) {} press([{ t: 'm', x: p[0], y: p[1] }, { t: 'b', b: e.button, d: 1 }]); });
    stage.addEventListener('pointerup', e => { const p = at(v, e); press([{ t: 'm', x: p[0], y: p[1] }, { t: 'b', b: e.button, d: 0 }]); });
    stage.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); });
    stage.addEventListener('wheel', e => { e.preventDefault(); const k = e.deltaMode === 1 ? 40 : 1.2; press([{ t: 'w', x: e.deltaX * k, y: e.deltaY * k }]); }, { passive: false });
    const key = async (e) => {
      if (!S()) return; e.preventDefault(); e.stopPropagation();
      if (/^Control/.test(e.code)) ctrlDown = e.type === 'keydown';
      const d = e.type === 'keydown' ? 1 : 0, ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (d && ctrl && e.code === 'KeyV' && !e.repeat) { const s = await api().clipRead(); if (s && S() && hv.secure) { press([{ t: 'k', c: 'ControlLeft', d: 0 }, { t: 'text', s: s.replace(/[\r\n]+/g, '').slice(0, 200) }]); return; } if (s && S()) { S().tell({ t: 'paste', s, held: ctrlDown }); return; } }
      press([{ t: 'k', c: e.code, d }]);
      if (d && ctrl && (e.code === 'KeyC' || e.code === 'KeyX') && S()) S().tell({ t: 'copied' });
    };
    stage.addEventListener('keydown', key); stage.addEventListener('keyup', key);
    stage.addEventListener('focus', () => grab(true)); stage.addEventListener('blur', () => grab(false));
  }
  const combo = (...c) => { press([...c.map(k => ({ t: 'k', c: k, d: 1 })), ...c.slice().reverse().map(k => ({ t: 'k', c: k, d: 0 }))]); };

  // ---- sending it this PC's program ---------------------------------------------------------------------
  async function lookAtUpdate() {
    upd = { state: 'look' }; bar();
    try {
      const [a, theirs] = await Promise.all([api().manifest(), ses.raw.files.ask('manifest')]); if (a.error) throw new Error(a.error);
      const send = [], newer = [];
      for (const [r, f] of Object.entries(a.files)) { const b = theirs[r]; if (b && b.sha === f.sha) continue; (b && b.m > f.m + 2000 ? newer : send).push(r); }
      upd = { state: 'ask', send, newer, all: false, files: a.files };
    } catch (e) { upd = { state: 'done', bad: true, text: e.message }; }
    bar();
  }
  async function sendUpdate() {
    const list = [...upd.send, ...(upd.all ? upd.newer : [])], F = ses.raw.files, id = ses.id; upd = { state: 'send', n: 0, of: list.length }; bar();
    try {
      await F.ask('start');
      for (const rel of list) { const f = await api().readFile(rel); if (f.error) throw new Error(f.error); await F.sendFile({ q: 'file', rel, sha: f.sha }, new Uint8Array(f.bytes)); upd.n++; bar(); }
      again = Date.now() + 5 * 60000;                     // it restarts now: connect again by itself
      await F.ask('finish', { count: list.length });
      upd = { state: 'done', text: `Sent ${list.length} files. ${nameOf(id)} is restarting.` };
    } catch (e) { again = 0; upd = { state: 'done', bad: true, text: e.message }; }
    bar();
  }
  // ---- one step: compare, send, restart there, wait until it says it works ------------------------------
  const must = (r) => { if (r && r.error) throw new Error(r.error); return r; };
  const nap = (ms) => new Promise(r => setTimeout(r, ms));
  let working = false;
  const quiet = (id, timeout = 40000) => RemoteCore.connect({ signal, api: api(), hostId: id, name: me.name, timeout, onStream() {} });
  async function alone(job) {
    if (working) throw new Error('Something is already being sent.'); working = true;
    try { if (ses) { again = 0; ses.raw.close(); await nap(600); } return await job(); } finally { working = false; busy = ''; render(); }
  }
  /** → { ok, text, files } or { conflict: [files changed on the other PC] } when [replace] isn't set. */
  const sendChanges = (id, { replace = false, tell = () => {} } = {}) => alone(async () => {
    const name = nameOf(id), step = (t) => { busy = t; render(); tell(t); };
    step(`Connecting to ${name}…`); let c = await quiet(id), list, now, up;
    try {
      step('Looking for what changed…'); const p = must(await api().plan(id, await c.files.ask('manifest'))), { conflict } = p; now = p.now;
      if (conflict.length && !replace) return { conflict, files: p.send };
      list = [...p.send, ...conflict];
      if (!list.length) { await api().sent(id, now); return { ok: true, files: [], text: `${name} already has everything.` }; }
      const bad = must(await api().precheck(list)).bad; if (bad.length) throw new Error(`Nothing was sent, there is a mistake in: ${bad.join('; ')}`);
      await c.files.ask('start'); let n = 0;
      for (const rel of list) { step(`Sending ${++n} of ${list.length} to ${name}…`); const f = must(await api().readFile(rel)); await c.files.sendFile({ q: 'file', rel, sha: f.sha }, new Uint8Array(f.bytes)); now[rel] = f.sha; }
      up = await c.files.ask('finish', { count: list.length }); up.id = up.id || String(up.backup).split(/[\\/]/).pop();
    } finally { c.close(); }
    step(`${name} restarts with your changes. Waiting until it says everything works…`); await nap(10000);
    const until = Date.now() + 8 * 60000; let h = null;
    while (Date.now() < until) {
      try { c = await quiet(id, 15000); try { for (let i = 0; i < 100; i++) { h = await c.files.ask('health'); if (h.last && h.last.id === up.id && !h.pending) break; await nap(2000); } } finally { c.close(); } } catch (_) {}
      if (h && h.last && h.last.id === up.id && !h.pending) break; await nap(3000);
    }
    if (!h || !h.last || h.pending || h.last.id !== up.id) throw new Error(`${name} got your changes but didn’t say how it went. Is it still on? Connect to it and look.`);
    if (!h.last.ok) throw new Error(`${name}: ${h.last.text}`);
    await api().sent(id, now);
    return { ok: true, files: list, text: `${name} runs your changes (${list.length} file${list.length === 1 ? '' : 's'}).` };
  });
  /** The numbers of what runs over there, into a folder here. */
  const getNumbers = (id, { tell = () => {} } = {}) => alone(async () => {
    busy = `Getting the numbers from ${nameOf(id)}…`; render(); tell(busy); const c = await quiet(id); let dir = '', n = 0;
    try { for (const rel of await c.files.ask('workList')) { const parts = []; let at = 0; do { const p = await c.files.ask('workPart', { rel, at }); parts.push(p.b64); at = p.next; } while (at); dir = must(await api().workSave(rel, parts)).dir; n++; }
      try { await api().helperSave(await c.files.ask('helperLog')); } catch (_) {} } finally { c.close(); }
    return { ok: true, text: `${n} files from ${nameOf(id)}, in ${dir}`, dir };
  });
  async function clickSend(id) {
    try {
      let r = await sendChanges(id);
      if (r.conflict) { if (!(await sure({ title: `Changed on ${nameOf(id)} itself`, message: `These were changed there, not here: ${r.conflict.slice(0, 8).join(', ')}${r.conflict.length > 8 ? '…' : ''}. Replace them with the ones from this PC? The old ones are kept there.`, confirmText: 'Replace' }))) return; r = await sendChanges(id, { replace: true }); }
      say(r.text, 'success');
    } catch (e) { say(e.message, 'error'); }
  }
  /** send-to-desktop.js (run by hand or by Claude) asks the running program to do it. */
  async function asked(c) {
    const tell = (text, more = {}) => api().report({ id: c.id, text, ...more }); tell('EngOrg heard you.');
    try {
      for (let i = 0; i < 45 && !signedIn(); i++) await nap(1000); if (!signedIn()) throw new Error('Sign in to EngOrg on this PC first.');
      const all = me.paired.filter(p => !c.to || p.name.toLowerCase() === String(c.to).toLowerCase());
      if (all.length !== 1) throw new Error(all.length ? `Which PC? Add --to with one of: ${all.map(p => p.name).join(', ')}` : 'That PC isn’t added in Remote Desktop yet.');
      const r = c.action === 'numbers' ? await getNumbers(all[0].id, { tell }) : await sendChanges(all[0].id, { replace: !!c.replace, tell });
      await tell(r.text || 'Some files were changed on the other PC itself.', { ...r, done: true, ok: !!r.ok }); if (r.ok) say(r.text, 'success');
    } catch (e) { await tell(e.message, { done: true, ok: false }); say(e.message, 'error'); }
  }
  async function restart() {
    if (!(await sure({ title: 'Restart EngOrg there?', message: `EngOrg on ${nameOf(ses.id)} closes and opens again. You’re connected again after about half a minute.`, confirmText: 'Restart' })) || !ses) return; again = Date.now() + 5 * 60000; try { await ses.raw.files.ask('restart'); } catch (e) { again = 0; say(e.message, 'error'); }
  }

  // ---- screen ---------------------------------------------------------------------------------------------
  let sayT = 0;
  function say(msg, kind = 'info') { status = { msg, kind }; clearTimeout(sayT); sayT = setTimeout(() => { status = null; render(); }, 12000); render(); }
  function attach() { const v = box && box.querySelector('video'); if (v && stream && v.srcObject !== stream) { v.srcObject = stream; v.play().catch(() => {}); } }

  function updateHtml() {
    if (!upd) return '';
    if (upd.state === 'look') return `<div class="rmt-upd">Comparing the program on both PCs…</div>`;
    if (upd.state === 'send') return `<div class="rmt-upd">Sending file ${Math.min(upd.n + 1, upd.of)} of ${upd.of}…</div>`;
    if (upd.state === 'done') return `<div class="rmt-upd ${upd.bad ? 'bad' : ''}"><span>${esc(upd.text)}</span><button data-a="upd-close">OK</button></div>`;
    const n = upd.send.length + (upd.all ? upd.newer.length : 0), names = (l) => esc(l.slice(0, 6).join(', ')) + (l.length > 6 ? ` and ${l.length - 6} more` : '');
    if (!upd.send.length && !upd.newer.length) return `<div class="rmt-upd"><span>Both PCs have the same version.</span><button data-a="upd-close">OK</button></div>`;
    return `<div class="rmt-upd"><div><b>${upd.send.length ? `${upd.send.length} file${upd.send.length === 1 ? ' is' : 's are'} newer here` : 'Nothing is newer here'}</b>${upd.send.length ? `: ${names(upd.send)}` : ''}
      ${upd.newer.length ? `<label><input type="checkbox" data-a="upd-all" ${upd.all ? 'checked' : ''}> Also replace ${upd.newer.length} changed later on ${esc(nameOf(ses.id))}: ${names(upd.newer)}</label>` : ''}
      <small>The old files are kept there. Your data and sign-ins aren’t touched.</small></div>
      <button data-a="upd-close">Cancel</button><button class="rmt-go" data-a="upd-send" ${n ? '' : 'disabled'}>Send and restart</button></div>`;
  }
  function barHtml() {
    return `<div class="rmt-bar"><span class="rmt-dot on"></span><b>${esc(nameOf(ses.id))}</b><span class="rmt-delay">${delay ? delay + ' ms' : ''}</span>
      ${screens && screens.list.length > 1 ? `<span class="rmt-seg">${screens.list.map((s, i) => `<button data-a="screen" data-id="${esc(s.id)}" class="${s.id === screens.now ? 'on' : ''}">Screen ${i + 1}</button>`).join('')}</span>` : ''}
      <span class="rmt-seg"><button data-a="mode" data-id="sharp" class="${mode === 'sharp' ? 'on' : ''}">Sharp</button><button data-a="mode" data-id="fast" class="${mode === 'fast' ? 'on' : ''}">Fast</button></span>
      <span class="rmt-gap"></span>
      <button data-a="win" title="Press the Windows key there">Start menu</button><button data-a="alttab" title="Press Alt+Tab there">Next window</button><button data-a="task" title="Press Ctrl+Shift+Esc there">Task Manager</button>
      <button data-a="upd">${svg(IC.send, 15)} Update program</button><button data-a="restart">Restart EngOrg</button><button data-a="full">${svg(IC.full, 15)} Full screen</button><button class="rmt-end" data-a="end">${svg(IC.off, 15)} Disconnect</button></div>
      ${lockHtml()}${updateHtml()}`;
  }
  /** What to do about a lock screen or an administrator prompt there. */
  function lockHtml() {
    const pc = esc(nameOf(ses.id)), t = hv.there || {}, say = (x, bad = true) => `<div class="rmt-upd ${bad ? 'bad' : ''}">${x}</div>`;
    if (hv.secure) return say(`<span><b>${pc} is locked, or asks for an administrator.</b> ${hv.black ? 'Its picture doesn’t come through, but your keys do: click below, press Enter, then type your PIN.' : 'Click the picture and use it as if you sat there. To unlock: press Enter, then type your PIN.'}</span>`, false);
    if (hv.no === 'changed') return say(`<span>The helper on ${pc} isn’t the same as last time. That’s right if you installed it again there. If not, don’t go on.</span><button data-a="trust">I installed it again</button>`);
    if (!locked && !(blocked && !hv.all)) return '';
    const what = locked ? 'Windows is locked there, or asks for an administrator.' : 'The window in front there runs as administrator, so Windows ignores remote clicks in it.';
    const how = hv.no === 'other' ? 'Somebody else is signed in on its screen right now.' : hv.up || hv.way ? 'Connecting to the helper there…' : t.on && t.old ? 'The helper there needs an update: at that PC, open Remote Desktop and click Update.' : t.on && !t.listed ? 'The helper there doesn’t know this PC yet: at that PC, open Remote Desktop and click Add.'
      : t.on ? 'The helper there doesn’t answer. It’s tried again every few seconds.' : 'Somebody has to answer that at the PC itself. To do it from here next time, open Remote Desktop at that PC and click Install next to “Unlock this PC from my other PCs”.';
    return say(`${what} ${how}`);
  }
  const bar = () => { const t = box && box.querySelector('.rmt-top'); if (t && ses) t.innerHTML = barHtml(); };

  const and = (l) => l.map(esc).join(' and ');
  /** The helper on this PC: install, add a PC, update, remove. */
  function unlockHtml() {
    const h = me.helper; if (!h) return ''; const dis = busy ? 'disabled' : '', names = [...h.pcs, ...h.more];
    const text = !h.on ? (names.length ? `${and(names)} can then see the lock screen here, type your PIN and answer administrator prompts. Windows asks you for one Yes, and your PIN is never saved.` : 'Connect to this PC from your other one first. Then you can switch this on here.')
      : h.old ? 'The helper needs an update. Windows asks you for one Yes.' : h.more.length ? `On for ${and(h.pcs) || 'no PC yet'}. ${and(h.more)} isn’t added yet; Windows asks you for one Yes.` : `On for ${and(h.pcs)}. Your PIN is never saved.`;
    return `<div class="rmt-sw rmt-still"><span><b>Unlock this PC from my other PCs</b><small>${text}</small></span><div class="rmt-two">${!h.on || h.old || h.more.length ? `<button class="rmt-go" data-a="h-install" ${names.length ? dis : 'disabled'}>${!h.on ? 'Install' : h.old ? 'Update' : 'Add'}</button>` : ''}${h.on ? `<button data-a="h-remove" ${dis}>Remove</button>` : ''}</div></div>`;
  }
  async function helperDo(what) {
    busy = 'Windows asks for a Yes now. If you don’t see the question, look for a blinking icon in the taskbar.'; render();
    const r = what === 'remove' ? await api().helperRemove() : await api().helperInstall(); busy = '';
    if (r.error) { say(r.error, 'error'); refresh(); } else { me = r; say(what === 'remove' ? 'The helper is removed.' : `Done. You can unlock this PC from ${[...me.helper.pcs].join(' and ')} now.`, 'success'); }
  }

  function homeHtml() {
    if (!me) return '';
    const others = hosts.filter(h => h.id !== me.hostId && !me.paired.some(p => p.id === h.id));
    const row = (p) => `<div class="rmt-row"><span class="rmt-ic">${svg(IC.pc, 20)}</span><span class="rmt-who"><b>${esc(p.name)}</b><small><i class="rmt-dot ${online(p.id) ? 'on' : ''}"></i>${online(p.id) ? 'Ready' : 'Off, or not letting PCs connect'}</small></span>
      <button class="rmt-x" data-a="unpair" data-id="${esc(p.id)}" title="Forget this PC">${svg(IC.trash, 16)}</button><button data-a="ship" data-id="${esc(p.id)}" title="Sends what you changed on this PC, restarts EngOrg there and checks that it works" ${busy ? 'disabled' : ''}>${svg(IC.send, 15)} Send my changes</button><button class="rmt-go" data-a="open" data-id="${esc(p.id)}" ${busy ? 'disabled' : ''}>Connect</button></div>`;
    return `<div class="rmt">
      ${status ? `<div class="rmt-status ${status.kind}">${esc(status.msg)}</div>` : ''}
      ${busy ? `<div class="rmt-status info"><span class="rmt-spin"></span>${esc(busy)}</div>` : ''}
      ${signedIn() ? '' : '<div class="rmt-status error">Sign in to EngOrg first, with the same account on both PCs.</div>'}
      <section><h3>Control another PC</h3>
        ${me.paired.map(row).join('') || '<p class="rmt-p">No PC added yet.</p>'}
        ${others.map(h => `<form class="rmt-row rmt-add" data-id="${esc(h.id)}"><span class="rmt-ic">${svg(IC.pc, 20)}</span><span class="rmt-who"><b>${esc(h.name)}</b><small>Type the code shown on that PC</small></span><input name="code" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autocomplete="off" spellcheck="false"><button class="rmt-go">Add</button></form>`).join('')}
        ${!others.length ? '<p class="rmt-p">To add one: open this page on the other PC, switch on “Let my PCs connect”, and it shows up here.</p>' : ''}
      </section>
      <section><h3>This PC (${esc(me.name)})</h3>
        <label class="rmt-sw"><span><b>Let my PCs connect</b><small>They see this screen and use its mouse and keyboard. Closing EngOrg then only hides it, and the PC doesn’t go to sleep by itself.</small></span><input type="checkbox" data-a="hosting" ${me.hosting ? 'checked' : ''}></label>
        ${me.hosting ? `<div class="rmt-code"><span><small>Pairing code</small><code>${esc(me.code)}</code></span><button data-a="copy">${svg(IC.copy, 15)} Copy</button><button data-a="newcode" title="PCs that use the old code can't connect any more">New code</button></div>
        <label class="rmt-sw"><span><b>Start with Windows</b><small>So you can reach it after a restart. Somebody has to sign in to Windows first.</small></span><input type="checkbox" data-a="startup" ${me.startup ? 'checked' : ''}></label>
        ${unlockHtml()}` : ''}
      </section></div>`;
  }
  function render() {
    if (!box) return;
    if (ses) {
      if (!box.querySelector('.rmt-stage')) { box.innerHTML = `<div class="rmt-live"><div class="rmt-top"></div><div class="rmt-stage" tabindex="0"><video autoplay muted playsinline></video><canvas class="rmt-lock" hidden></canvas><span class="rmt-hint">Click the picture to use the keyboard there</span></div></div>`; const st = box.querySelector('.rmt-stage'); wire(st, st.querySelector('video')); attach(); cover(); setTimeout(() => st.focus(), 50); }
      bar(); return;
    }
    const f = box.querySelector('input[name=code]:focus'), typed = f && f.value, fid = f && f.closest('form').dataset.id;      // a PC's heartbeat must not wipe what's being typed
    if (f && box.querySelector('.rmt')) { if (!status && !busy) return; }
    box.innerHTML = homeHtml();
    if (fid) { const i = box.querySelector(`form[data-id="${CSS.escape(fid)}"] input`); if (i) { i.value = typed; i.focus(); } }
  }
  const sure = async (o) => window._showConfirm ? !!(await window._showConfirm(o)) : true;
  async function click(e) {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, id = b.dataset.id;
    const keep = () => { const s = box.querySelector('.rmt-stage'); if (s) s.focus(); };
    if (a === 'open') open(id);
    else if (a === 'ship') clickSend(id);
    else if (a === 'unpair') { if (await sure({ title: `Forget ${nameOf(id)}?`, message: 'You need its pairing code to connect again.', confirmText: 'Forget' })) { const r = await api().unpair(id); if (!r.error) me = r; render(); } }
    else if (a === 'copy') { await api().clipWrite(me.code); say('Code copied.', 'success'); }
    else if (a === 'newcode') { if (await sure({ title: 'Make a new code?', message: 'PCs that use the old code can’t connect until you give them the new one.', confirmText: 'New code' })) { const r = await api().newCode(); if (!r.error) me = r; if (host) host.drop(); render(); } }
    else if (a === 'h-install') helperDo('install');
    else if (a === 'h-remove') { if (await sure({ title: 'Remove the helper?', message: 'Your other PCs can’t unlock this one any more. Windows asks you for a Yes.', confirmText: 'Remove' })) helperDo('remove'); }
    else if (!ses) return;
    else if (a === 'trust') { await api().viewTrust(ses.id); hv.no = ''; helperOn(); bar(); keep(); }
    else if (a === 'end') { again = 0; ses.raw.close(); }
    else if (a === 'screen') { ses.raw.tell({ t: 'screen', id }); keep(); }
    else if (a === 'mode') { mode = id; ses.raw.tell({ t: 'mode', mode }); bar(); keep(); }
    else if (a === 'win') { combo('MetaLeft'); keep(); }
    else if (a === 'alttab') { combo('AltLeft', 'Tab'); keep(); }
    else if (a === 'task') { combo('ControlLeft', 'ShiftLeft', 'Escape'); keep(); }
    else if (a === 'full') { const l = box.querySelector('.rmt-live'); if (document.fullscreenElement) document.exitFullscreen(); else { await l.requestFullscreen().catch(() => {}); try { await navigator.keyboard.lock(); } catch (_) {} } keep(); }
    else if (a === 'upd') lookAtUpdate();
    else if (a === 'upd-close') { upd = null; bar(); keep(); }
    else if (a === 'upd-send') sendUpdate();
    else if (a === 'restart') restart();
  }
  async function change(e) {
    const a = e.target.dataset.a;
    if (a === 'upd-all') { upd.all = e.target.checked; bar(); return; }
    if (a !== 'hosting' && a !== 'startup') return;
    const r = a === 'hosting' ? await api().setHosting(e.target.checked) : await api().setStartup(e.target.checked);
    if (r.error) say(r.error, 'error'); else me = r;
    if (a === 'hosting') { if (isMain) listen(); if (!me.hosting && signedIn()) base().collection('hosts').doc(me.hostId).delete().catch(() => {}); }
    render();
  }
  async function submit(e) {
    const f = e.target.closest('.rmt-add'); if (!f) return; e.preventDefault();
    const h = hosts.find(k => k.id === f.dataset.id), r = await api().pair(h.id, h.name, f.code.value); f.code.blur();
    if (r.error) return say(r.error, 'error'); me = r; say(`${h.name} is added.`, 'success');
  }

  return {
    start, pcs, link, show,
    setWorker(w) { worker = w; },
    mount(el) { if (box || !el) return; box = el; if (api()) { api().onViewOut(b => hv.way && hv.way.send(b)); api().onViewEvent(helperSays); } box.addEventListener('click', click); box.addEventListener('change', change); box.addEventListener('submit', submit); },
    activate() {
      if (!api()) return; refresh();
      if (offHosts || !signedIn()) return;
      offHosts = base().collection('hosts').onSnapshot(s => { hosts = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, () => {});
    },
    deactivate() { grab(false); if (offHosts && !ses) { offHosts(); offHosts = null; } },
  };
})();
