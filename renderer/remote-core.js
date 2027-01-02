// Remote Desktop, the connection: one PC shows its screen and takes mouse/keyboard (host), the other watches and controls
// (viewer). No page elements in here, and the way the two find each other is passed in as [signal], so the test
// (tests/remote-desktop.test.js) runs the real thing between two windows without an account.
//
// signal:  call(hostId, callId, sealedOffer) · onAnswer(callId, cb(sealed)) → stop · onCall(hostId, cb(callId, sealedOffer)) → stop
//          answer(callId, sealedAnswer) · done(callId)
// api:     window.api.remote (ipc/remote-desktop.js). It seals the offer and the answer with the pairing code.
// Channels: 'ctl' (keys, buttons, small messages, in order) · 'move' (mouse position: only the newest counts) · 'file' (updates)
//          'helper' (opened later, when that PC has the EngOrg Helper: the lock screen. Only passed on here, sealed: ipc/remote-helper.js)
// Besides that, work(): a quiet connection with one channel, 'work'. No picture, no mouse: a screen here asks the program there and gets its news.
const RemoteCore = (() => {
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  const CHUNK = 64 * 1024, HIGH = 4 * 1024 * 1024;
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const must = (r) => { if (r && r.error) throw new Error(r.error); return r; };

  /** Resolves when every address is known (or after [ms]): then one message each way is enough. */
  function gathered(pc, ms = 4000) {
    return new Promise(res => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, ms);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }
  const LOST = 'The connection was lost.';
  const roomOn = (ch) => () => ch.bufferedAmount < HIGH ? null : new Promise(r => { const f = () => { ch.removeEventListener('bufferedamountlow', f); ch.removeEventListener('close', f); r(); }; ch.addEventListener('bufferedamountlow', f); ch.addEventListener('close', f); });
  const squeeze = (data, S) => new Response(new Blob([data]).stream().pipeThrough(new S('gzip')));
  /** Any number of questions at the same time, each answered when it's ready, and news the other side sends by itself. Of any size: packed, in pieces. */
  function talk(ch, answer, onNews = () => {}) {
    ch.binaryType = 'arraybuffer'; ch.bufferedAmountLowThreshold = HIGH / 4;
    let n = 0, out = Promise.resolve(), inn = Promise.resolve(), into = null; const open = new Map(), room = roomOn(ch);
    const send = (o) => {
      const p = out.then(async () => {
        const b = new Uint8Array(await squeeze(JSON.stringify(o), CompressionStream).arrayBuffer());
        if (ch.readyState !== 'open') throw new Error(LOST); ch.send(JSON.stringify({ n: b.length }));
        for (let i = 0; i < b.length; i += CHUNK) { await room(); if (ch.readyState !== 'open') throw new Error(LOST); ch.send(b.subarray(i, i + CHUNK)); }
      });
      out = p.catch(() => {}); return p;
    };
    const got = async (parts) => {
      const m = JSON.parse(await squeeze(new Blob(parts), DecompressionStream).text());
      if (m.re) { const p = open.get(m.re); open.delete(m.re); if (p) m.error ? p.no(new Error(m.error)) : p.yes(m.r); }
      else if (m.id) (async () => { let r, error; try { r = await answer(m.q); } catch (e) { error = e.message || String(e); } send({ re: m.id, r, error }).catch(() => {}); })();
      else onNews(m.news);
    };
    ch.addEventListener('message', ({ data }) => {
      if (typeof data === 'string') { into = { need: JSON.parse(data).n, got: 0, parts: [] }; return; }
      if (!into) return; into.parts.push(data); into.got += data.byteLength;
      if (into.got >= into.need) { const { parts } = into; into = null; inn = inn.then(() => got(parts)).catch(() => {}); }
    });
    ch.addEventListener('close', () => { for (const p of open.values()) p.no(new Error(LOST)); open.clear(); });
    return { ask: (q) => new Promise((yes, no) => { const id = ++n; open.set(id, { yes, no }); send({ id, q }).catch(e => { open.delete(id); no(e); }); }), news: (x) => send({ news: x }).catch(() => {}), get waiting() { return open.size; } };
  }
  /** Messages with an answer, and whole files, over one data channel. */
  function link(ch, handlers) {
    ch.binaryType = 'arraybuffer'; ch.bufferedAmountLowThreshold = HIGH / 4;
    let n = 0, into = null, queue = Promise.resolve(); const open = new Map();
    const raw = (o) => { if (ch.readyState !== 'open') throw new Error('The connection was lost.'); ch.send(JSON.stringify(o)); };
    const handle = async (data) => {
      if (typeof data !== 'string') { if (into) { into.parts.push(new Uint8Array(data)); into.got += data.byteLength; } return; }
      const m = JSON.parse(data);
      if (m.re) { const p = open.get(m.re); open.delete(m.re); if (p) m.error ? p.no(new Error(m.error)) : p.yes(m.r); return; }
      if (m.q === 'blob') { into = { id: m.id, head: m.a, parts: [], got: 0 }; return; }
      const f = m.q === 'blobEnd' ? into && handlers[into.head.q] : handlers[m.q];
      let r, error;
      try {
        if (!f) throw new Error('That PC has an older version and doesn’t know this.');
        if (m.q === 'blobEnd') { const b = new Uint8Array(into.got); let o = 0; for (const p of into.parts) { b.set(p, o); o += p.length; } const h = into.head; into = null; r = await f(h, b); }
        else r = await f(m.a);
      } catch (e) { error = e.message || String(e); into = null; }
      if (ch.readyState === 'open') raw({ re: m.id, r, error });
    };
    ch.addEventListener('message', e => { queue = queue.then(() => handle(e.data)).catch(() => {}); });
    ch.addEventListener('close', () => { for (const p of open.values()) p.no(new Error('The connection was lost.')); open.clear(); });
    const ask = (q, a) => new Promise((yes, no) => { const id = ++n; open.set(id, { yes, no }); try { raw({ q, id, a }); } catch (e) { open.delete(id); no(e); } });
    const room = roomOn(ch);
    async function sendFile(head, bytes) {
      raw({ q: 'blob', a: head });
      for (let i = 0; i < bytes.length; i += CHUNK) { await room(); if (ch.readyState !== 'open') throw new Error('The connection was lost.'); ch.send(bytes.subarray(i, i + CHUNK)); }
      return ask('blobEnd');
    }
    return { ask, sendFile };
  }

  // ---- the PC being controlled ------------------------------------------------------------------
  /** worker() → what this PC answers without showing its screen: { answer(question), listen(tell) → stop }, or null. */
  function host({ signal, api, hostId, onState = () => {}, worker = () => null }) {
    let stop = null, cur = null; const seen = new Set(), quiet = new Set();
    /** A locked PC may never answer this, so don't wait for it for ever. */
    async function capture(source, w, h) {
      let late = false; const st = open(source, w, h); st.then(s => { if (late) s.getTracks().forEach(t => t.stop()); }, () => {});
      return Promise.race([st, wait(8000).then(() => { late = true; throw new Error('That PC’s screen can’t be seen right now.'); })]);
    }
    function open(source, w, h) {
      return navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: source, maxWidth: w, maxHeight: h, maxFrameRate: 30 } } });
    }
    async function tune(s, mode) {
      const p = s.sender.getParameters(); if (!p.encodings || !p.encodings.length) return;
      p.encodings[0].maxBitrate = mode === 'fast' ? 3e6 : 15e6; p.encodings[0].scaleResolutionDownBy = mode === 'fast' ? 1.6 : 1; p.encodings[0].maxFramerate = 30;
      p.degradationPreference = mode === 'fast' ? 'maintain-framerate' : 'maintain-resolution';
      await s.sender.setParameters(p).catch(() => {});
    }
    async function show(s, id) {
      const l = must(await api.screens()).list; if (!l.length) throw new Error('No screen found on that PC.');
      const d = l.find(x => x.id === id) || l[0], st = await capture(d.source, d.w, d.h), track = st.getVideoTracks()[0];
      track.contentHint = 'detail';
      if (s.ended) { track.stop(); return; }
      if (s.sender) await s.sender.replaceTrack(track); else s.sender = s.pc.addTrack(track, st);
      if (s.track) s.track.stop();
      s.track = track; s.dark = false; await api.target(d.id);
      s.screens = { list: l.map(({ id, main, x, y, w, h }) => ({ id, main, x, y, w, h })), now: d.id };
      return s.screens;
    }
    function end(s, why) {
      if (!s || s.ended) return; s.ended = true;
      if (s.track) s.track.stop(); try { s.pc.close(); } catch (_) {} clearTimeout(s.timer); clearTimeout(s.retry);
      if (cur === s) { cur = null; api.session(false); onState({ on: false, why }); }
    }
    async function take(callId, sealed) {
      if (seen.has(callId)) return; seen.add(callId);
      const o = (await api.unseal(hostId, callId, 'offer', sealed) || {}).body;
      if (!o || !o.sdp) return;                                  // not from a PC that knows the code: no answer at all
      if (o.kind === 'work') return takeWork(callId, o);
      if (cur) end(cur, 'another PC took over');
      const pc = new RTCPeerConnection({ iceServers: ICE }), s = { pc, name: o.name || 'your other PC' }; cur = s;
      const say = (e) => api.input(Array.isArray(e) ? e : [e]);
      pc.addEventListener('datachannel', ({ channel }) => {
        if (channel.label === 'move') channel.addEventListener('message', e => { if (cur === s) { try { const [x, y] = JSON.parse(e.data); say({ t: 'm', x, y }); } catch (_) {} } });
        else if (channel.label === 'ctl') {
          channel.addEventListener('open', () => { if (s.screens) channel.send(JSON.stringify({ t: 'screens', ...s.screens })); if (s.desk === 'locked') channel.send(JSON.stringify({ t: 'desk', s: s.desk })); });
          s.ctl = channel;
          channel.addEventListener('message', async e => {
            if (cur !== s) return; let m; try { m = JSON.parse(e.data); } catch (_) { return; }
            if (m.t === 'in') say(m.l);
            else if (m.t === 'release') api.release();
            else if (m.t === 'screen') show(s, m.id).then(() => channel.send(JSON.stringify({ t: 'screens', ...s.screens }))).catch(() => {});
            else if (m.t === 'mode') tune(s, m.mode);
            else if (m.t === 'paste') { await api.clipWrite(m.s); say([{ t: 'k', c: 'ControlLeft', d: 1 }, { t: 'k', c: 'KeyV', d: 1 }, { t: 'k', c: 'KeyV', d: 0 }, { t: 'k', c: 'ControlLeft', d: m.held ? 1 : 0 }]); }
            else if (m.t === 'copied') { await wait(250); const t = await api.clipRead(); if (channel.readyState === 'open') channel.send(JSON.stringify({ t: 'clip', s: t })); }
            else if (m.t === 'hkey') { const r = await api.helperKnow(m.id, s.name, m.pub); if (channel.readyState === 'open' && !r.error) channel.send(JSON.stringify({ t: 'helper', ...r })); }
            else if (m.t === 'ping') channel.send(JSON.stringify({ t: 'pong', at: m.at }));
            else if (m.t === 'bye') end(s, 'ended');
          });
        } else if (channel.label === 'helper') {
          channel.binaryType = 'arraybuffer'; if (s.help) s.help.close(); s.help = channel; if (cur === s) api.helperOpen();
          channel.addEventListener('message', e => { if (cur === s && s.help === channel && typeof e.data !== 'string') api.helperWrite(new Uint8Array(e.data)); });
          channel.addEventListener('close', () => { if (s.help === channel) { s.help = null; if (cur === s) api.helperClose(); } });
        } else if (channel.label === 'file') link(channel, {
          manifest: async () => must(await api.manifest()).files,
          start: async () => { must(await api.updateStart()); },
          file: async (h, bytes) => { must(await api.updateFile(h.rel, bytes, h.sha)); },
          finish: async (a) => must(await api.updateFinish(a.count)),
          restart: async () => { must(await api.restart()); },
          health: async () => must(await api.health()),
          helperLog: async () => must(await api.helperLog()).text,
          workList: async () => must(await api.workList()).list,
          workPart: async (a) => must(await api.workPart(a.rel, a.at)),
        });
      });
      pc.addEventListener('connectionstatechange', () => {
        clearTimeout(s.timer);
        if (pc.connectionState === 'connected') { s.up = true; onState({ on: true, name: s.name }); tune(s, 'sharp'); }
        else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') end(s, 'lost');
        else if (pc.connectionState === 'disconnected') { api.release(); s.timer = setTimeout(() => end(s, 'lost'), 15000); }
      });
      s.timer = setTimeout(() => { if (!s.up) end(s, 'never connected'); }, 45000);
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
        must(await api.session(true, s.name));
        // Locked, it may have no picture to show. Connect anyway: the helper shows that screen, and the normal picture follows after unlocking.
        await show(s).catch(e => { const v = pc.getTransceivers().find(t => t.receiver.track.kind === 'video'); if (!v || s.ended) throw e; v.direction = 'sendonly'; s.sender = v.sender; s.dark = true; lit(s); });
        await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
        if (s.ended) return;
        await signal.answer(callId, must(await api.seal(hostId, callId, 'answer', { sdp: pc.localDescription.sdp })).sealed);
      } catch (e) {
        const r = await api.seal(hostId, callId, 'answer', { error: e.message }).catch(() => null); if (r && r.sealed) signal.answer(callId, r.sealed).catch(() => {});
        end(s, e.message);
      }
    }
    const tellScreens = (s) => { if (s.screens && s.ctl && s.ctl.readyState === 'open') s.ctl.send(JSON.stringify({ t: 'screens', ...s.screens })); };
    /** No picture yet: look again every few seconds until there is one. */
    function lit(s) { clearTimeout(s.retry); s.retry = setTimeout(() => { if (s.ended || !s.dark) return; if (s.desk === 'locked') return lit(s); show(s).then(() => tellScreens(s)).catch(() => lit(s)); }, 3000); }
    /** A screen on another PC that works with the program here. Doesn't touch whoever is controlling this PC. */
    async function takeWork(callId, o) {
      const pc = new RTCPeerConnection({ iceServers: ICE }), s = { pc, off: null, timer: 0 }; quiet.add(s);
      s.end = () => { if (!quiet.delete(s)) return; clearTimeout(s.timer); if (s.off) s.off(); try { pc.close(); } catch (_) {} };
      while (quiet.size > 4) [...quiet][0].end();
      pc.addEventListener('datachannel', ({ channel }) => {
        if (channel.label !== 'work') return; const w = worker(), t = talk(channel, (q) => w.answer(q));
        const up = () => { if (!s.off && quiet.has(s)) s.off = w.listen(x => { if (channel.readyState === 'open') t.news(x); }); };
        channel.addEventListener('open', up); if (channel.readyState === 'open') up(); channel.addEventListener('close', s.end);
      });
      pc.addEventListener('connectionstatechange', () => {
        clearTimeout(s.timer);
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') s.end(); else if (pc.connectionState === 'disconnected') s.timer = setTimeout(s.end, 15000);
      });
      s.timer = setTimeout(() => { if (pc.connectionState !== 'connected') s.end(); }, 45000);
      const reply = async (body) => signal.answer(callId, must(await api.seal(hostId, callId, 'answer', body)).sealed);
      try {
        if (!worker()) throw new Error('That PC has nothing running that can be controlled this way.');
        await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
        if (quiet.has(s)) await reply({ sdp: pc.localDescription.sdp });
      } catch (e) { s.end(); reply({ error: e.message }).catch(() => {}); }
    }
    return {
      start() { if (!stop) stop = signal.onCall(hostId, (id, sealed) => take(id, sealed).catch(() => {})); },
      stop() { if (stop) stop(); stop = null; end(cur, 'stopped'); for (const s of [...quiet]) s.end(); },
      drop() { end(cur, 'stopped here'); },
      /** What the helper here says, for the PC that controls this one. */
      helperBytes(b) { const c = cur && cur.help; if (c && c.readyState === 'open') for (let i = 0; i < b.length; i += CHUNK) c.send(b.subarray(i, i + CHUNK)); },
      helperEnd() { const c = cur && cur.help; if (c) { cur.help = null; c.close(); } },
      blocked(on) { if (cur && cur.ctl && cur.ctl.readyState === 'open') cur.ctl.send(JSON.stringify({ t: 'blocked', on })); },
      /** A screen saver or the lock screen came or went there: the picture of before it is dead, so take a new one. */
      desk(state) {
        const s = cur; if (!s) return; const was = s.desk; s.desk = state;
        if (s.ctl && s.ctl.readyState === 'open') s.ctl.send(JSON.stringify({ t: 'desk', s: state }));
        if (state === 'ok' && was && was !== 'ok' && s.screens) show(s, s.screens.now).then(() => tellScreens(s)).catch(() => { s.dark = true; lit(s); });
      },
      get busy() { return !!cur; },
    };
  }

  // ---- the PC in front of you ---------------------------------------------------------------------
  const newCall = () => 'call_' + [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(36).padStart(2, '0')).join('');
  /** Calls the other PC; resolves when every one of [chans] is open. */
  async function dial({ signal, api, hostId, callId, pc, chans, offer, timeout }) {
    let stopAnswer = () => {};
    try {
      await new Promise((yes, no) => {
        const t = setTimeout(() => no(Object.assign(new Error('That PC didn’t answer. Is it on, with EngOrg open and “Let my PCs connect” switched on?'), { code: 'silent' })), timeout);
        const fail = (e) => { clearTimeout(t); no(e); };
        const open = () => { if (chans.every(c => c.readyState === 'open')) { clearTimeout(t); yes(); } };      // they open one after the other
        for (const c of chans) c.addEventListener('open', open);
        pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') fail(Object.assign(new Error('The two PCs found each other, but one of the networks blocks a direct connection.'), { code: 'network' })); });
        (async () => {
          await pc.setLocalDescription(await pc.createOffer()); await gathered(pc);
          stopAnswer = signal.onAnswer(callId, async (sealed) => {
            const a = (await api.unseal(hostId, callId, 'answer', sealed) || {}).body;
            if (!a || pc.signalingState !== 'have-local-offer') return;
            stopAnswer();
            if (a.error) return fail(new Error(a.error));
            await pc.setRemoteDescription({ type: 'answer', sdp: a.sdp }).catch(fail);
          });
          await signal.call(hostId, callId, must(await api.seal(hostId, callId, 'offer', { ...offer, sdp: pc.localDescription.sdp })).sealed);
        })().catch(fail);
      });
    } finally { stopAnswer(); signal.done(callId); }
  }
  /** Ends the connection when it stays gone for 15 s. */
  function watch(pc, end) {
    let lost = 0;
    pc.addEventListener('connectionstatechange', () => {
      clearTimeout(lost);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') end('lost');
      else if (pc.connectionState === 'disconnected') lost = setTimeout(() => end('lost'), 15000);
    });
  }
  /** The quiet connection (see the top): → { ask(question), waiting, close(), ended }. */
  async function work({ signal, api, hostId, name, onNews = () => {}, onState = () => {}, timeout = 30000 }) {
    const pc = new RTCPeerConnection({ iceServers: ICE }), ch = pc.createDataChannel('work'), t = talk(ch, () => { throw new Error('Nothing to ask here.'); }, onNews);
    let ended = false; const end = (why) => { if (ended) return; ended = true; try { pc.close(); } catch (_) {} onState({ on: false, why }); };
    try { await dial({ signal, api, hostId, callId: newCall(), pc, chans: [ch], offer: { name, kind: 'work' }, timeout }); } catch (e) { ended = true; try { pc.close(); } catch (_) {} throw e; }
    watch(pc, end); ch.addEventListener('close', () => end('ended'));
    return { ask: t.ask, get waiting() { return t.waiting; }, close: () => end('closed'), get ended() { return ended; } };
  }
  /** Connects once. Resolves when it's up; onState({ on:false }) when it ends. */
  async function connect({ signal, api, hostId, name, onStream, onMessage = () => {}, onState = () => {}, timeout = 40000 }) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pc.addTransceiver('video', { direction: 'recvonly' });
    const ctl = pc.createDataChannel('ctl'), move = pc.createDataChannel('move', { ordered: false, maxRetransmits: 0 }), file = pc.createDataChannel('file'), files = link(file, {});
    let ended = false, beat = 0;
    const end = (why) => { if (ended) return; ended = true; clearInterval(beat); try { pc.close(); } catch (_) {} onState({ on: false, why }); };
    const tell = (o) => { if (ctl.readyState === 'open') ctl.send(JSON.stringify(o)); };
    pc.addEventListener('track', ({ track, streams }) => { if (track.kind === 'video') onStream(streams[0] || new MediaStream([track]), track); });
    ctl.addEventListener('message', e => { try { const m = JSON.parse(e.data); if (m.t === 'pong') onMessage({ t: 'delay', ms: Math.round(performance.now() - m.at) }); else onMessage(m); } catch (_) {} });
    try { await dial({ signal, api, hostId, callId: newCall(), pc, chans: [ctl, file], offer: { name }, timeout }); } catch (e) { end(e.message); throw e; }
    watch(pc, end);
    ctl.addEventListener('close', () => end('ended'));
    Promise.resolve(api.helperKey()).then(k => { if (k && k.pub) tell({ t: 'hkey', id: k.id, pub: k.pub }); }, () => {});      // so the helper there can let this PC in; the answer says if there is one
    beat = setInterval(() => tell({ t: 'ping', at: performance.now() }), 2000);
    return {
      tell, input: (l) => tell({ t: 'in', l }), move: (x, y) => { if (move.readyState === 'open' && move.bufferedAmount < 2000) move.send(JSON.stringify([x, y])); },
      /** A way to the helper there: → { send(bytes), close() } */
      helper(data, gone) { const c = pc.createDataChannel('helper'); c.binaryType = 'arraybuffer'; c.addEventListener('message', e => data(new Uint8Array(e.data))); c.addEventListener('close', gone); return { send(b) { if (c.readyState === 'open') c.send(b); }, close: () => c.close() }; },
      files, stats: () => pc.getStats(), close() { tell({ t: 'bye' }); setTimeout(() => end('closed'), 50); }, get ended() { return ended; },
    };
  }
  return { host, connect, work };
})();
