// EngInk "Attach & submit to assignment" — desktop side.
//
// The tablet can't log in to Gradescope (the password lives here, in main), so it hands the work to
// this PC through the signed-in account: it writes the notebook PDF in chunks plus a request doc to
// users/{uid}/data/inkSubmit/requests/{id}, then waits. Here we claim the request (a transaction, so
// a request the tablet gave up on is never submitted), upload it with gradescope:submitPdf, mark the
// assignment note done, and write the result back. When the assignment needs pages matched to
// questions, the select-pages screen opens in the browser.
//
// Requests: { type: 'submit' | 'done', status: 'pending' → 'uploading' → 'submitted' | 'failed' |
// 'expired' (or 'cancelled' by the tablet), taskId, title, courseId, assignmentId, filename, chunks,
// createdAt }. Only fresh submit requests are honored, so a PC that comes online later never submits
// something the user already handled another way.

const assignmentSubmit = (() => {
  const FRESH_MS = 2 * 60 * 1000;
  let unsub = null, started = false;
  const busy = new Set();

  function requests() {
    return firebaseSync.db.collection('users').doc(firebaseSync.user.uid).collection('data').doc('inkSubmit').collection('requests');
  }

  function markDone(taskId) {
    const t = (dataManager.tasks || []).find(x => x.id === taskId);
    if (!t || t.completed) return;
    dataManager.updateTaskStatus(taskId, 'done').then(() => {
      window.dispatchEvent(new CustomEvent('tasks-changed'));
    }).catch(e => console.warn('Mark done failed', e));
  }

  async function claim(ref) {
    return firebaseSync.db.runTransaction(async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists || d.data().status !== 'pending') return false;
      tx.update(ref, { status: 'uploading', claimedAt: Date.now() });
      return true;
    });
  }

  async function process(doc) {
    const r = doc.data() || {};
    if (busy.has(doc.id)) return;
    busy.add(doc.id);
    try {
      if (r.type === 'done') {
        markDone(r.taskId);
        await doc.ref.update({ status: 'done', doneAt: Date.now() });
        return;
      }
      if (r.type !== 'submit') return;
      if (Date.now() - (r.createdAt || 0) > FRESH_MS) { await doc.ref.update({ status: 'expired' }).catch(() => {}); return; }
      if (!(await claim(doc.ref))) return;
      let chunkDocs = [];
      try {
        const snap = await doc.ref.collection('chunks').get();
        chunkDocs = snap.docs;
        if (chunkDocs.length !== (r.chunks || 0)) throw new Error('The PDF didn’t arrive complete — try again.');
        const b64 = chunkDocs.map(d => d.data()).sort((a, b) => a.i - b.i).map(c => c.d).join('');
        const res = await window.api.gradescope.submitPdf(r.courseId, r.assignmentId, b64, r.filename || 'notebook.pdf');
        if (!res || res.error) throw new Error((res && res.error) || 'Upload failed');
        markDone(r.taskId);
        await doc.ref.update({ status: 'submitted', needsMatching: !!res.needsMatching, openUrl: res.url || '', doneAt: Date.now() });
        if (res.needsMatching && res.url) window.api.openExternal(res.url);
        card(res.needsMatching ? 'Match your pages' : 'Submitted to Gradescope',
          res.needsMatching
            ? `<b>${esc(r.title || 'Assignment')}</b> is uploaded. Gradescope is open so you can assign pages to questions.`
            : `<b>${esc(r.title || 'Assignment')}</b> was submitted and marked done.`,
          res.url);
      } catch (e) {
        await doc.ref.update({ status: 'failed', message: String(e.message || e) }).catch(() => {});
        card('Couldn’t submit', `<b>${esc(r.title || 'Assignment')}</b>: ${esc(e.message || String(e))} The tablet saved the PDF and opened the assignment instead.`, null);
      } finally {
        for (const d of chunkDocs) d.ref.delete().catch(() => {});
      }
    } catch (e) {
      console.warn('EngInk submit request failed', e);
    } finally {
      busy.delete(doc.id);
    }
  }

  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; };

  // Bottom-right card (same look as the EngInk mirror's), with an Open button when there's a link.
  let el = null, hideT = null;
  function card(title, html, url) {
    if (!el || !document.body.contains(el)) {
      el = document.createElement('div');
      el.className = 'engink-connect-card';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.innerHTML = `
      <div class="engink-connect-head"><span class="engink-connect-icon">📤</span><span class="engink-connect-title">${esc(title)}</span>
        <button class="engink-connect-x" data-act="x" title="Dismiss">×</button></div>
      <div class="engink-connect-body">${html}</div>
      ${url ? '<div class="engink-connect-actions"><button class="engink-connect-btn primary" data-act="open">Open in Gradescope</button></div>' : ''}`;
    el.onclick = (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'open' && url) window.api.openExternal(url);
      el.classList.remove('show');
    };
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(hideT); hideT = setTimeout(() => el && el.classList.remove('show'), 20000);
  }

  function attach() {
    detach();
    if (typeof firebaseSync === 'undefined' || !firebaseSync.user || !firebaseSync.db) return;
    unsub = requests().where('status', '==', 'pending').onSnapshot((snap) => {
      snap.docChanges().forEach((ch) => { if (ch.type !== 'removed') process(ch.doc); });
    }, (err) => console.warn('EngInk submit listener:', err && err.code));
  }
  function detach() { if (unsub) { unsub(); unsub = null; } }

  // ---- "Submit to an assignment" dialog (from the PC) ----
  // Shared by the EngInk mirror and the Handwriter: pick an open assignment, build the PDF, and
  // upload it straight to Gradescope through this PC's login (the same upload the tablet's Attach &
  // submit asks EngOrg to do). Other platforms, or a failed upload: save the PDF and open the assignment.

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  function openAssignments() {
    const projects = new Map((dataManager.projects || []).map(p => [p.id, p.courseShort || p.name || '']));
    return (dataManager.tasks || [])
      .filter(t => !t.completed && t.status !== 'done' && (t.category === 'assignment' || ['gradescope', 'variate', 'brightspace'].includes(t.source)))
      .map(t => ({
        t, course: projects.get(t.projectId) || '',
        gs: !!(t.gradescopeCourseId && t.gradescopeAssignmentId),
        url: ((t.links || []).find(l => /^https?:/.test(l.url || '')) || {}).url || '',
      }))
      .sort((a, b) => (!a.t.dueDate) - (!b.t.dueDate) || String(a.t.dueDate || '').localeCompare(String(b.t.dueDate || '')));
  }

  function dueLabel(d) {
    if (!d) return 'no due date';
    const day = new Date(String(d).slice(0, 10) + 'T00:00');
    if (isNaN(day)) return 'due ' + d;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const n = Math.round((day - today) / 86400000);
    const txt = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : day.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    return 'due ' + txt + (String(d).length > 11 ? ' ' + String(d).slice(11, 16) : '');
  }

  /**
   * Open the dialog. opts:
   *   buildPdf(only)  async → PDF bytes; `only` = one page index, or null for every page
   *   pageCount       pages in the whole thing
   *   currentPage     index offered as "Just page N" (null/undefined = no single-page option)
   *   filename        upload / save name, e.g. "Homework 3.pdf"
   *   what            'notebook' (default) / 'document' — wording only
   *   save(bytes, name)  optional save-dialog for the fallback (default: the File Merger's)
   */
  function openDialog(opts) {
    const what = opts.what || 'notebook';
    const filename = opts.filename || 'notebook.pdf';
    const back = document.createElement('div');
    back.className = 'engink-submit-back';
    back.innerHTML = '<div class="engink-submit"><div class="engink-submit-head"><span>📤 Submit to an assignment</span><button class="engink-connect-x" data-x>×</button></div><div class="engink-submit-body"></div></div>';
    document.body.appendChild(back);
    const body = back.querySelector('.engink-submit-body');
    const close = () => back.remove();
    back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-x]')) close(); });

    const list = () => {
      const items = openAssignments();
      body.innerHTML = items.length
        ? `<div class="engink-submit-note">Which assignment is this ${esc(what)} for?</div>` + items.slice(0, 80).map((it, i) => `
            <button class="engink-submit-row" data-i="${i}">
              <b>${esc(it.t.title || 'Untitled')}</b>
              <span>${esc([({ gradescope: 'Gradescope', variate: 'Variate', brightspace: 'Brightspace' })[it.t.source] || 'Assignment', it.gs ? 'auto-submit' : '', it.course, dueLabel(it.t.dueDate)].filter(Boolean).join(' · '))}</span>
            </button>`).join('')
        : '<div class="engink-submit-note">No open assignments in EngOrg.</div>';
      body.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => confirm(items[+b.dataset.i])));
    };

    const confirm = (it) => {
      let only = null;
      const pageNow = opts.currentPage;
      const canPick = pageNow != null && opts.pageCount > 1;
      const paint = () => body.querySelectorAll('[data-scope]').forEach(c => c.classList.toggle('active', (c.dataset.scope === 'page') === (only != null)));
      const whole = `${what === 'notebook' ? 'Whole notebook' : 'Whole document'} (${opts.pageCount} page${opts.pageCount === 1 ? '' : 's'})`;
      body.innerHTML = `
        <div class="engink-submit-title">${esc(it.t.title || 'Untitled')}</div>
        <div class="engink-submit-note">${esc([it.course, dueLabel(it.t.dueDate)].filter(Boolean).join(' · '))}</div>
        ${canPick ? `<div class="engink-submit-scope">
          <button class="engink-btn" data-scope="all">${esc(whole)}</button>
          <button class="engink-btn" data-scope="page">Just page ${pageNow + 1}</button>
        </div>` : `<div class="engink-submit-note">${esc(whole)}</div>`}
        <div class="engink-submit-note">${it.gs
          ? 'Uploads to Gradescope and marks it done. If the assignment needs pages matched to questions, Gradescope opens so you can do that.'
          : 'This one can’t be submitted automatically: you’ll save the PDF, then the assignment opens so you can upload it.'}</div>
        <div class="engink-submit-actions">
          <button class="engink-btn" data-back>Back</button>
          <button class="engink-btn active" data-go>${it.gs ? 'Submit' : 'Save PDF & open assignment'}</button>
        </div>`;
      paint();
      body.querySelectorAll('[data-scope]').forEach(c => c.addEventListener('click', () => { only = c.dataset.scope === 'page' ? pageNow : null; paint(); }));
      body.querySelector('[data-back]').addEventListener('click', list);
      body.querySelector('[data-go]').addEventListener('click', () => run(it, only));
    };

    const result = (title, html, actions) => {
      body.innerHTML = `<div class="engink-submit-title">${esc(title)}</div><div class="engink-submit-note">${html}</div>
        <div class="engink-submit-actions">${actions || ''}<button class="engink-btn active" data-done>Done</button></div>`;
      body.querySelector('[data-done]').addEventListener('click', close);
    };

    const fallback = async (it, bytes, why) => {
      const save = opts.save || ((b, n) => window.api.fileMerger.save(b, n));
      const saved = await save(bytes, filename).catch(() => null);
      if (it.url) window.api.openExternal(it.url);
      result('Not submitted automatically',
        `${esc(why)}<br>${saved && saved.path ? 'Saved to ' + esc(saved.path) + '. ' : ''}${it.url ? 'The assignment is open in your browser, so upload it there.' : 'This note has no assignment link, so upload it yourself.'}`,
        '<button class="engink-btn" data-mark>Mark it done</button>');
      const m = body.querySelector('[data-mark]');
      m.addEventListener('click', () => { markDone(it.t.id); m.textContent = 'Marked done ✓'; m.disabled = true; });
    };

    const run = async (it, only) => {
      body.innerHTML = `<div class="engink-submit-title">${esc(it.t.title || 'Untitled')}</div><div class="engink-submit-note" data-status>Making the PDF…</div>`;
      const status = body.querySelector('[data-status]');
      let bytes;
      try { bytes = await opts.buildPdf(only); } catch (e) { result('Couldn’t make the PDF', esc(e.message || String(e))); return; }
      if (!it.gs) { fallback(it, bytes, 'This assignment isn’t on Gradescope.'); return; }
      status.textContent = 'Uploading to Gradescope…';
      const res = await window.api.gradescope.submitPdf(it.t.gradescopeCourseId, it.t.gradescopeAssignmentId, toBase64(bytes), filename)
        .catch(e => ({ error: e.message }));
      if (!res || res.error) { fallback(it, bytes, (res && res.error) || 'Gradescope didn’t accept it.'); return; }
      markDone(it.t.id);
      if (res.needsMatching && res.url) window.api.openExternal(res.url);
      result(res.needsMatching ? 'Uploaded: match your pages' : 'Submitted',
        res.needsMatching ? 'It’s uploaded and marked done. Gradescope is open in your browser so you can assign pages to questions.' : 'Submitted to Gradescope and marked done.',
        res.url ? '<button class="engink-btn" data-open>Open in Gradescope</button>' : '');
      const o = body.querySelector('[data-open]');
      if (o) o.addEventListener('click', () => window.api.openExternal(res.url));
    };

    list();
  }

  return {
    openDialog,
    /** Start listening for the tablet's requests (main window only). */
    start() {
      if (started) return; started = true;
      window.addEventListener('auth-changed', (e) => { if (e.detail && e.detail.signedIn) attach(); else detach(); });
      attach();
    },
  };
})();
