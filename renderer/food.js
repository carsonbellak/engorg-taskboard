// Food tab (desktop). The logic, lookups and sync are in food-core.js (shared verbatim with the PWA,
// whose screens are pwa/food.js + pwa/food-pages.js). The phone has the quick daily log; this has room
// for more:
//   Log       — the day as an editable table (food, exercise), with the search panel open beside it
//   Week      — seven days side by side; drag food between days and meals (Ctrl = copy)
//   Plan      — the weight plan, from food-plan.js (shared with the phone)
//   Trends    — calories, macros, exercise, weight, most eaten
//   Nutrition — every nutrient against its goal; the panel shows which foods it came from
//   Recipes   — build one from ingredients, or import one from a link or its text
//   My foods  — own foods, saved meals, spreadsheet export
// The panel on the right is one of: search, create, goals, exercise, fast, remind, nut,
// or smart = a sheet of food-plan.js (P.mode).
const foodView = (() => {
  const FC = FoodCore;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const int = (v) => Math.round(v || 0).toLocaleString();
  const val = (v) => (v == null ? '–' : int(v));
  const mealName = (m) => (FC.MEALS.find(x => x[0] === m) || FC.MEALS[3])[1];
  const PAGES = [['log', 'Today'], ['week', 'Week'], ['plan', 'Plan'], ['trends', 'Trends'], ['nutrition', 'Nutrition'], ['recipes', 'Recipes'], ['foods', 'My foods']];
  const MACROS = [['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']];
  const MORE = ['fb', 'sg', 'sf', 'na'];
  const SRC = { usda: 'USDA', off: 'Open Food Facts', on: '', menu: 'Restaurant menu', mine: 'Your food', recipe: 'Your recipe', quick: 'Quick calories' };

  let root = null, store = null, date = null, page = 'log', range = 30, nutDays = 1, queued = false, drag = null, swapping = false;
  const P = { mode: 'search', q: '', src: 'all', sort: 'best', meal: null, chain: null, cat: '', open: null, sel: 0, seq: 0, show: 80, nut: 'kcal', xq: '', many: null };
  const blank = () => ({ id: null, name: '', portions: 4, items: [], left: [] });
  let R = blank();
  let rows = [];

  const day = () => date || FC.dayKey();
  const meal = () => P.meal || (day() === FC.dayKey() ? FC.mealForTime() : 'breakfast');
  const $ = (s) => root && root.querySelector(s);
  const home = () => (page === 'nutrition' ? 'nut' : 'search');
  // The smart screens (food-plan.js) and what they need from this app. healthUrl is the iPhone's job.
  const plan = FoodPlan({
    store: () => store, date: () => day(), due: () => FoodPlan.dueCounts(typeof dataManager === 'undefined' ? [] : dataManager.tasks),
    toast: (m, u) => toast(m, u), redraw: () => render(), repaint: (top) => { if (P.mode === 'smart') { panel(); if (top) $('#fd-panel').scrollTop = 0; } },
    open: (v) => { if (v === 'goals') { act('goals', {}); return; } if (page !== 'log' && page !== 'plan') go('log'); P.mode = 'smart'; P.smart = v; panel(); const t = v === 'say' && $('#fp-say'); if (t) t.focus(); },
    close: () => { P.mode = home(); panel(); }, search: (q, m) => { P.meal = m; P.mode = 'search'; P.chain = null; P.q = q; $('#fd-panel')._html = null; if (page !== 'log') go('log'); else panel(); focusSearch(); },
  });
  const smartHtml = () => `<div class="fd-phead"><button class="fd-btn" data-a="panelback">‹ Back</button><b>${plan.TITLES[P.smart]}</b></div><div class="fp">${plan.sheet(P.smart)}</div>${/eat|say|plate/.test(P.smart) ? credit() : ''}`;
  const unit = () => (store && store.prefs.weightUnit) || 'lb';

  // ===================== DATA =====================
  FC.setHttp(async (url) => { const r = await window.api.food.get(url); if (r.error) throw new Error(r.error); return r.data; });
  FC.setMenuCache({ get: (k) => window.api.food.menuGet(k), set: (k, v) => window.api.food.menuSet(k, v) });
  // The big list (2025 menus, more everyday foods) comes in when Food is first opened, not at launch.
  FC.setMoreLoader(() => new Promise((ok, no) => {
    let left = 2; // the dishes, then the menus: either one alone is still useful
    for (const src of ['food-dishes.js', 'food-more.js']) { const s = document.createElement('script'); s.src = src; s.onload = () => { if (!--left) ok(); }; s.onerror = () => { if (src === 'food-more.js') no(); else if (!--left) ok(); }; document.head.appendChild(s); }
  }));
  const old = (f) => (f.src === 'menu' && f.yr === FC.MENU_YEAR ? `${FC.MENU_YEAR} menu` : '');

  // The main window keeps food.json. Split-window panes each keep their own small copy, so two
  // panes never write the same file.
  function localFor(uid) {
    const q = new URLSearchParams(location.search);
    if (q.get('embedded') === '1') {
      const key = `engorg_food_${uid}_${q.get('pane') || 0}`;
      return { load: () => JSON.parse(localStorage.getItem(key) || 'null'), save: (o) => localStorage.setItem(key, JSON.stringify(o)) };
    }
    let next = null, busy = false;
    const run = async () => { // one write at a time, and only the newest
      if (busy) return; busy = true;
      while (next) { const o = next; next = null; try { await window.api.saveData('food.json', o); } catch (e) { console.warn('food.json:', e); } }
      busy = false;
    };
    return {
      load: async () => { const o = await window.api.loadData('food.json'); return o && o.uid === uid ? o : null; },
      save: (o) => { next = JSON.parse(JSON.stringify({ ...o, uid })); run(); },
    };
  }
  async function start() {
    const user = firebaseSync.user;
    if (store) { store.disconnect(); store = null; }
    if (!user) return;
    const s = store = new FC.Store({ local: localFor(user.uid), keepDays: 120, source: 'desktop' });
    s.onChange(() => { soon(); plan.plateNews(); answerAsks(); answerPlates(); tidySoon(); if (HOST) plan.weekly(); });
    await s.init();
    await (firebaseSync._persistenceReady || Promise.resolve());
    if (store === s && firebaseSync.db) s.connect({ db: firebaseSync.db, uid: user.uid, FieldValue: firebase.firestore.FieldValue });
  }
  window.addEventListener('auth-changed', () => start().catch(e => console.warn('Food:', e)));
  window.addEventListener('focus', () => { if (visible()) soon(); }); // the next morning shows the new day
  const visible = () => root && root.classList.contains('active');

  // One window does the background work: the main one, or the first pane of a split window.
  const HOST = (() => { const q = new URLSearchParams(location.search); return q.get('embedded') !== '1' || (q.get('desktop') !== '1' && (q.get('pane') || '0') === '0'); })();
  async function getRecipe(url) {
    const r = await window.api.food.page(url); if (r.error) throw new Error(r.error);
    const got = FC.parseRecipePage(r.html, r.url); if (!got) throw new Error('There is no recipe on that page that EngOrg can read.');
    return got;
  }
  // The phone can't open other websites itself, so it leaves the link in the log and this answers.
  const asking = new Set();
  function answerAsks() {
    const s = store; if (!HOST || !s) return;
    for (const [id, a] of Object.entries(s.asks)) {
      if (a.recipe || a.err || asking.has(id)) continue;
      asking.add(id);
      getRecipe(a.url).then(recipe => ({ recipe }), e => ({ err: e.message })).then(got => { if (store === s) s.answerAsk(id, got); asking.delete(id); });
    }
  }
  // Plate photos: read one at a time by this PC's local AI, then deleted. A photo left half-read by a
  // PC that was switched off is taken up again.
  let platesBusy = false; const platesSeen = new Map();
  async function answerPlates() {
    const s = store; if (!HOST || !s || platesBusy) return;
    for (const p of s.plates || []) if (Date.now() - Date.parse(p.at) > 7 * 864e5) s.dropPlate(p.id);
    const p = (s.plates || []).find(x => (x.status === 'new' || (x.status === 'reading' && !(Date.now() - Date.parse(x.since) < 6 * 60000))) && platesSeen.get(x.id) !== x.at); if (!p) return;
    platesBusy = true; platesSeen.set(p.id, p.at);
    try {
      await s.setPlate(p.id, { status: 'reading', since: new Date().toISOString() });
      const r = await window.api.food.plate({ photos: p.photos || [], note: p.note || '' }).catch(() => ({ error: 'Your PC couldn’t read the photo. Try again in a minute.' }));
      if (store === s) await s.setPlate(p.id, r.error ? { status: 'err', err: r.error } : { status: 'done', foods: r.foods, photos: null });
    } finally { platesBusy = false; }
    answerPlates();
  }
  setInterval(answerPlates, 60000);
  // Reminders are the app's own alarms. A meal that's logged needs none that day. The cloud's list is
  // read first, so a PC that was off doesn't put back alarms changed on the phone.
  const alarms = () => (typeof dataManager !== 'undefined' && dataManager.settings ? dataManager.getAlarms() : []);
  let tidyT = null;
  function tidySoon() {
    if (!HOST) return; clearTimeout(tidyT);
    tidyT = setTimeout(async () => {
      if (!store || !store.fb || !alarms().some(FC.isFoodAlarm)) return;
      const doc = firebaseSync.db.collection('users').doc(firebaseSync.user.uid).collection('data').doc('settings');
      try {
        const now = await doc.get({ source: 'server' }), list = now.exists && now.data().alarms, next = Array.isArray(list) && FC.tidyReminders(list, store); if (!next) return;
        dataManager.settings.alarms = next; await window.api.saveData('settings.json', dataManager.settings);
        await doc.set({ alarms: next }, { merge: true });
      } catch (e) { console.warn('Food reminders:', e); }
    }, 5000);
  }
  function saveReminder(what, on, time) {
    const next = FC.setReminder(alarms(), what, { on, time }); dataManager.settings.alarms = store ? FC.tidyReminders(next, store) || next : next;
    dataManager._saveSettings(); window.dispatchEvent(new CustomEvent('alarms-changed')); render(); panel();
  }
  setInterval(() => { // the running fast, twice a minute
    const f = visible() && FC.fastNow(store && store.prefs.fast); if (!f) return;
    root.querySelectorAll('[data-fast]').forEach(e => { e.textContent = fastText(f, e.dataset.fast); });
  }, 30000);

  function soon() {
    if (queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; if (visible() && !drag) { render(); if (P.mode === 'search') { if (!P.q && P.draw) results(); } else if (P.mode !== 'create' && P.mode !== 'goals') panel(); } });
  }
  // Redraws without losing the field being typed in, open sections or the scroll position.
  function swap(el, html) {
    if (!el || el._html === html) return;
    const a = document.activeElement, k = a && el.contains(a) ? a.dataset.k : null, was = k && { v: a.value, s: a.selectionStart, e: a.selectionEnd };
    swapping = true;
    const y = el.scrollTop, open = [...el.querySelectorAll('details[open]')].map(d => d.dataset.d);
    el.innerHTML = html; el._html = html;
    el.querySelectorAll('details').forEach(d => { if (open.includes(d.dataset.d)) d.open = true; });
    el.scrollTop = y;
    const n = k && el.querySelector(`[data-k="${CSS.escape(k)}"]`);
    if (n) { if (n.tagName !== 'SELECT') n.value = was.v; n.focus({ preventScroll: true }); try { n.setSelectionRange(was.s, was.e); } catch (e) { /* not a text field */ } }
    swapping = false;
  }

  // ===================== FRAME =====================
  function activate() {
    root = document.getElementById('view-food');
    FC.loadMore(); // so the menus are there before the first search
    if (!root._ready) {
      root._ready = true;
      root.innerHTML = '<div class="fd"><header class="fd-head" id="fd-head"></header><div class="fd-body"><main class="fd-main" id="fd-main"></main><aside class="fd-panel" id="fd-panel"></aside></div><div class="fd-toast" id="fd-toast" role="status"></div><div class="fd-tip" id="fd-tip"></div></div>';
      bind();
    }
    render(); panel();
  }
  function render() {
    if (!root) return;
    if (!store) { swap($('#fd-main'), '<div class="fd-empty">Sign in to see your food log.</div>'); return; }
    const nav = page === 'log' || page === 'week' || (page === 'nutrition' && nutDays === 1), wk = weekOf(day());
    const label = page === 'week' ? `${FC.keyDate(wk[0]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${FC.keyDate(wk[6]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : FC.dayLabel(day());
    swap($('#fd-head'), `<div class="fd-tabs" role="tablist">${PAGES.map(([id, n]) => `<button role="tab" aria-selected="${id === page}" class="${id === page ? 'on' : ''}" data-a="page" data-v="${id}">${n}</button>`).join('')}</div>
      ${nav ? `<div class="fd-nav"><button data-a="day" data-v="${page === 'week' ? -7 : -1}" title="Earlier" aria-label="Earlier">‹</button><label>${esc(label)}<input type="date" data-c="date" value="${day()}" aria-label="Pick a day"></label><button data-a="day" data-v="${page === 'week' ? 7 : 1}" title="Later" aria-label="Later">›</button>${day() !== FC.dayKey() ? '<button class="fd-txt" data-a="today">Today</button>' : ''}</div>` : ''}
      <span class="fd-grow"></span><button class="fd-btn" data-a="mode" data-v="remind">Reminders</button><button class="fd-btn" data-a="goals">Goals</button>`);
    root.querySelector('.fd').classList.toggle('wide', page === 'week' || page === 'trends');
    swap($('#fd-main'), { log: logHtml, week: weekHtml, plan: () => `<div class="fp fd-plan">${plan.planHtml()}</div>`, trends: trendsHtml, nutrition: nutritionHtml, recipes: recipesHtml, foods: foodsHtml }[page]() + credit());
  }
  function go(p) {
    page = p; P.open = null;
    P.mode = home(); P.many = null;
    $('#fd-main').scrollTop = 0;
    render(); panel();
  }
  const weekOf = (k) => { const d = FC.keyDate(k), back = (d.getDay() + 6) % 7; return Array.from({ length: 7 }, (_, i) => FC.addDays(k, i - back)); };

  let toastT = null;
  function toast(msg, undo) {
    const el = $('#fd-toast'); if (!el) return;
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`;
    if (undo) el.querySelector('button').onclick = () => { undo(); el.classList.remove('show'); };
    el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 5000);
  }

  // ===================== LOG =====================
  const servingSelect = (food, sv, attrs) => `<select ${attrs} aria-label="Serving">${food.sv.map((s, i) => `<option value="${i}" ${i === sv ? 'selected' : ''}>${esc(s.l)}</option>`).join('')}</select>`;
  const macroCells = (n) => MACROS.map(([k]) => `<span class="fd-n">${n[k] == null ? '–' : int(n[k])}</span>`).join('');
  function logHtml() {
    const k = day(), d = store.day(k), g = store.goalsOn(k), t = FC.dayTotal(d), room = FC.budget(d, g), moved = room - g.kcal, left = room - t.kcal, C = 2 * Math.PI * 52, part = Math.min(1, t.kcal / (room || 1));
    const fast = FC.fastNow(store.prefs.fast), run = FC.streak(store.days);
    const bar = (key, name) => `<div class="fd-macro"><div><span class="fd-dot food-${key}"></span>${name}<b>${int(t[key])}<i> / ${int(g[key])} g</i></b></div><div class="fd-bar food-${key}"><span style="width:${Math.min(100, t[key] / (g[key] || 1) * 100)}%"></span></div></div>`;
    return `<section class="fd-hero">
        <div class="fd-ring${left < 0 ? ' over' : ''}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52" stroke-dasharray="${C * part} ${C}" ${part ? '' : 'style="opacity:0"'}/></svg><div><b>${int(Math.abs(left))}</b><span>${left < 0 ? 'over' : 'left'}</span></div></div>
        <div class="fd-macros">${MACROS.map(([a, b]) => bar(a, b)).join('')}<div class="fd-sub">${int(g.kcal)} goal − ${int(t.kcal)} food${moved ? ` + ${int(moved)} exercise` : ''}${store.hasGoals ? '' : ' (placeholder) · <button class="fd-txt" data-a="goals">Set your goal</button>'}${run > 1 ? ` · ${run} days in a row` : ''}</div></div>
        <div class="fd-side"><div>Water<b>${int(d.water)}<i> / ${int(g.water)} oz</i></b><span><button data-a="water" data-v="-8" aria-label="Remove 8 ounces">−</button><button data-a="water" data-v="8">+ 8 oz</button></span></div>
          <div>Weight<span><input data-k="weight" data-c="weight" inputmode="decimal" value="${store.weights[k] || ''}" placeholder="–" aria-label="Weight"> ${unit()}</span></div></div>
        <div class="fd-side near"><div>Fasting<b data-fast="gone">${fast ? fastText(fast, 'gone') : '–'}</b><span><button data-a="mode" data-v="fast">${fast ? (fast.done ? 'Goal reached' : 'Until ' + esc(clock(fast.end))) : 'Start a fast'}</button></span></div>
          <div>Exercise<b>${int(FC.burned(d))}<i> kcal</i></b><span><button data-a="mode" data-v="exercise">+ Exercise</button></span></div></div>
      </section>
      <div class="fp fd-smart">${plan.dayCard()}<button class="fp-note" data-p="open" data-v="say">Type what you ate</button>${plan.plateCard()}${plan.saveNote()}</div>
      <div class="fd-cols"><span></span><span>Amount</span><span></span><span class="fd-n">kcal</span>${MACROS.map(([a, b]) => `<span class="fd-n"><span class="fd-dot food-${a}"></span>${b}</span>`).join('')}<span></span></div>
      ${FC.MEALS.map(([m, name]) => logMeal(k, d, m, name)).join('')}
      ${logExercise(d, g)}
      <section class="fd-more">${MORE.map(x => `<div><span>${FC.NUT_INFO[x][0]}</span><b>${x === 'na' ? int(t[x]) : t[x]} ${FC.NUT_INFO[x][1]}</b></div>`).join('')}<button class="fd-txt" data-a="page" data-v="nutrition">All nutrients</button></section>
`;
  }
  function logExercise(d, g) {
    const list = FC.dayExercise(d), h = d.health;
    return `<section class="fd-meal"><div class="fd-mealhead fd-row"><span class="fd-mealname">Exercise<button data-a="mode" data-v="exercise" title="Add exercise" aria-label="Add exercise">+</button></span><span></span><span></span>${list.length ? `<b class="fd-n">${int(FC.burned(d))}</b><span class="fd-sub" style="grid-column:span 3">${g.ex ? '' : 'not added'}</span>` : '<span></span><span></span><span></span><span></span>'}<span></span></div>
      ${list.map(x => `<div class="fd-row fd-entry"><span class="fd-name">${esc(x.name)}</span><input data-k="xa${x.id}" data-c="xa" data-id="${x.id}" inputmode="numeric" value="${x.amount || ''}" placeholder="–" aria-label="${x.steps ? 'Steps' : 'Minutes'}"><span class="fd-sub">${x.steps ? 'steps' : 'minutes'}</span><input class="fd-n" data-k="xk${x.id}" data-c="xk" data-id="${x.id}" inputmode="numeric" value="${x.kcal}" aria-label="Calories burned"><span></span><span></span><span></span><button class="fd-del" data-a="xdel" data-id="${x.id}" title="Delete" aria-label="Delete ${esc(x.name)}">×</button></div>`).join('') || (h ? '' : '<div class="fd-none">Nothing yet</div>')}${h ? `<div class="fd-row fd-entry"><span class="fd-name" title="The higher of this and what you log counts">Apple Health</span><span class="fd-n">${h.steps ? int(h.steps) : ''}</span><span class="fd-sub">${h.steps ? 'steps' : ''}</span><span class="fd-n">${int(h.kcal)}</span></div>` : ''}</section>`;
  }
  function logMeal(k, d, m, name) {
    const list = FC.dayEntries(d, m), t = FC.dayTotal(d, m), before = list.length ? [] : FC.dayEntries(store.day(FC.addDays(k, -1)), m);
    return `<section class="fd-meal" data-drop="${k}|${m}"><div class="fd-mealhead fd-row"><span class="fd-mealname">${name}<button data-a="addto" data-v="${m}" title="Add to ${name.toLowerCase()}" aria-label="Add to ${name}">+</button>${list.length ? `<button data-a="copynext" data-v="${m}">Copy to tomorrow</button><button data-a="savemeal" data-v="${m}">Save as a meal</button>` : ''}</span><span></span><span></span>${list.length ? `<b class="fd-n">${int(t.kcal)}</b>${macroCells(t)}` : '<span></span><span></span><span></span><span></span>'}<span></span></div>
      ${list.map(e => `<div class="fd-row fd-entry" draggable="true" data-drag="${k}|${e.id}"><span class="fd-name" title="Drag to another meal">${esc(e.food.name)}${e.food.brand ? `<small>${esc(e.food.brand)}</small>` : ''}</span><input data-k="q${e.id}" data-c="qty" data-id="${e.id}" inputmode="decimal" value="${+(+e.q).toFixed(2)}" aria-label="Amount">${servingSelect(e.food, e.sv, `data-k="s${e.id}" data-c="sv" data-id="${e.id}"`)}<b class="fd-n">${int(e.n.kcal)}</b>${macroCells(e.n)}<button class="fd-del" data-a="del" data-d="${k}" data-id="${e.id}" title="Delete" aria-label="Delete ${esc(e.food.name)}">×</button></div>`).join('')}
      ${before.length ? `<button class="fd-again" data-a="again" data-v="${m}">Same as the day before · ${before.map(e => esc(e.food.name)).slice(0, 3).join(', ')} · ${int(FC.sum(before.map(e => e.n)).kcal)} kcal</button>` : list.length ? '' : '<div class="fd-none">Nothing yet</div>'}</section>`;
  }
  // OpenNutrition's licence asks for this link on every screen that shows its numbers.
  const openLink = `<button class="fd-txt" data-a="link" data-v="${FC.MORE_URL}">OpenNutrition</button>`;
  const credit = () => `<p class="fd-credit">Food data: ${openLink} (ODbL), USDA FoodData Central, <button class="fd-txt" data-a="link" data-v="https://world.openfoodfacts.org">Open Food Facts</button> and NYC Health <button class="fd-txt" data-a="link" data-v="https://catalog.data.gov/dataset/dohmh-menustat-historical">MenuStat</button> (${FC.MENU_YEAR}).</p>`;

  // ===================== WEEK =====================
  function weekHtml() {
    const days = weekOf(day()), g = store.goals, today = FC.dayKey(), s = FC.rangeStats(store.days, days[0], days[6], g);
    return `<div class="fd-weekbar"><span>${s.logged ? `${int(s.avg.kcal)} kcal and ${int(s.avg.p)} g protein a day on average` : 'Plan the week: add food to any day, then drag it around.'}</span><span class="fd-grow"></span><span class="fd-sub">Drag to move, hold Ctrl to copy</span>${s.logged ? '<button class="fd-btn" data-a="copyweek">Copy to next week</button>' : ''}</div>
      <div class="fd-week"><span></span>${days.map(k => `<button class="fd-wday${k === today ? ' today' : ''}" data-a="openday" data-v="${k}">${FC.keyDate(k).toLocaleDateString(undefined, { weekday: 'short' })}<b>${FC.keyDate(k).getDate()}</b></button>`).join('')}
      ${FC.MEALS.map(([m, name]) => `<span class="fd-wmeal">${name}</span>${days.map(k => { const list = FC.dayEntries(store.day(k), m); return `<div class="fd-cell" data-drop="${k}|${m}">${list.map(e => `<div class="fd-chip" draggable="true" data-drag="${k}|${e.id}" title="${esc(e.food.name + ' · ' + FC.qtyText(e.food, e.sv, e.q))}"><span>${esc(e.food.name)}</span><small>${int(e.n.kcal)}</small><button data-a="del" data-d="${k}" data-id="${e.id}" aria-label="Delete ${esc(e.food.name)}">×</button></div>`).join('')}<button class="fd-celladd" data-a="addday" data-d="${k}" data-v="${m}" aria-label="Add to ${name}, ${esc(FC.dayLabel(k))}">+</button></div>`; }).join('')}`).join('')}
      <span class="fd-wmeal">Total</span>${days.map(k => { const t = FC.dayTotal(store.day(k)), goal = store.goalsOn(k).kcal, over = t.kcal > goal * 1.1; return `<div class="fd-wtotal"><b>${t.kcal ? int(t.kcal) : '–'}</b><div class="fd-bar"><span class="${over ? 'over' : ''}" style="width:${Math.min(100, t.kcal / (goal || 1) * 100)}%"></span></div><small>${t.kcal ? `${int(t.p)} g protein${over ? ' · over' : ''}` : ''}</small></div>`; }).join('')}</div>`;
  }

  // ===================== TRENDS =====================
  const nice = (max) => { const raw = Math.max(1, max) / 4, e = Math.pow(10, Math.floor(Math.log10(raw))), s = [1, 2, 2.5, 5, 10].find(x => x * e >= raw) * e; return { step: s, top: Math.ceil(max / s) * s }; };
  const short = (k) => FC.keyDate(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  // One chart = one measure, so the title is the legend. Long ranges are weekly averages.
  function columns({ title, note, pts, goal, unit, cls = '', tall }) {
    const max = Math.max(goal || 0, ...pts.map(p => p.v || 0)), { step, top } = nice(max * 1.08), every = Math.ceil(pts.length / (tall ? 10 : 5));
    const lines = []; for (let v = 0; v <= top + 1e-9; v += step) if (tall || v === 0 || Math.abs(v - top) < 1e-6 || Math.abs(v - top / 2) < step / 2) lines.push(v);
    return `<section class="fd-card"><h3>${title}<small>${note}</small></h3><div class="fd-plot${tall ? ' tall' : ''} ${cls}">
      ${lines.map(v => `<span class="fd-grid" style="bottom:${v / top * 100}%"><i>${int(v)}</i></span>`).join('')}
      ${goal ? `<span class="fd-goal" style="bottom:${goal / top * 100}%"><i>Goal ${int(goal)}${unit === 'kcal' ? '' : ' ' + unit}</i></span>` : ''}
      <div class="fd-bars">${pts.map((p, i) => `<button data-a="openday" data-v="${p.date}" data-tip="${esc(p.label)}\n${p.v == null ? p.none || 'Nothing logged' : `${int(p.v)} ${unit}${goal ? ` · ${int(Math.abs(p.v - goal))} ${p.v > goal ? 'over' : 'under'}` : ''}`}" aria-label="${esc(p.label)}: ${p.v == null ? 'nothing logged' : int(p.v) + ' ' + unit}"><span style="height:${p.v ? Math.max(0.8, p.v / top * 100) : 0}%"></span>${i % every ? '' : `<small>${esc(p.x)}</small>`}</button>`).join('')}</div></div></section>`;
  }
  function weightChart(from, to) {
    const u = unit(), goal = FC.num(store.prefs.goalWeight), pts = FC.weightSeries(store.weights, from, to);
    if (pts.length < 2) return `<section class="fd-card"><h3>Weight</h3><div class="fd-empty">Two weigh-ins or more draw a line here. Add them on the Today page or your phone.</div></section>`;
    const vs = pts.flatMap(p => [p.v, p.avg]).concat(goal ? [goal] : []), pad = Math.max(1, (Math.max(...vs) - Math.min(...vs)) * 0.15), lo = Math.floor(Math.min(...vs) - pad), hi = Math.ceil(Math.max(...vs) + pad);
    const span = Math.max(1, FC.keyDate(to) - FC.keyDate(from)), x = (k) => (FC.keyDate(k) - FC.keyDate(from)) / span * 100, y = (v) => (v - lo) / (hi - lo) * 100;
    const change = FC.r1(pts[pts.length - 1].avg - pts[0].avg);
    return `<section class="fd-card"><h3>Weight<small>${change === 0 ? 'No change' : `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)} ${u}`} by the 7-day average</small><span class="fd-legend"><span><i class="line"></i>7-day average</span><span><i class="dot"></i>Weigh-ins</span></span></h3><div class="fd-plot tall weight">
      ${[lo, (lo + hi) / 2, hi].map(v => `<span class="fd-grid" style="bottom:${y(v)}%"><i>${FC.r1(v)}</i></span>`).join('')}
      ${goal ? `<span class="fd-goal" style="bottom:${y(goal)}%"><i>Goal ${goal} ${u}</i></span>` : ''}
      <div class="fd-line"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.map(p => `${x(p.date).toFixed(2)},${(100 - y(p.avg)).toFixed(2)}`).join(' ')}"/></svg>
      ${pts.map((p, i) => { const l = i ? (x(pts[i - 1].date) + x(p.date)) / 2 : Math.max(0, x(p.date) - 2), r = i < pts.length - 1 ? (x(pts[i + 1].date) + x(p.date)) / 2 : Math.min(100, x(p.date) + 2); return `<span class="fd-pt" style="left:${x(p.date)}%;bottom:${y(p.v)}%"></span><span class="fd-hit" style="left:${l}%;width:${Math.max(0.5, r - l)}%" data-tip="${esc(short(p.date))}\n${p.v} ${u} · average ${p.avg}"></span>`; }).join('')}</div>
      <span class="fd-x" style="left:0">${short(from)}</span><span class="fd-x" style="right:0">${short(to)}</span></div></section>`;
  }
  function trendsHtml() {
    const to = FC.dayKey(), from = FC.addDays(to, -(range - 1)), g = store.goals, s = FC.rangeStats(store.days, from, to, g), top = FC.topFoods(store.days, from, to, 12);
    const seg = `<div class="fd-weekbar"><div class="fd-seg">${[[14, '2 weeks'], [30, '30 days'], [90, '3 months'], [365, '1 year']].map(([n, l]) => `<button data-a="range" data-v="${n}" class="${n === range ? 'on' : ''}">${l}</button>`).join('')}</div><span class="fd-grow"></span><button class="fd-btn" data-a="csv">Export to a spreadsheet</button></div>`;
    if (!s.logged) return seg + '<div class="fd-empty">Nothing logged in this range yet.</div>' + weightChart(from, to);
    let pts;
    if (range <= 90) pts = s.list.map(d => ({ date: d.date, label: FC.dayLabel(d.date), x: short(d.date), t: d.t, ex: d.ex }));
    else { pts = []; for (let i = 0; i < s.list.length; i += 7) { const w = s.list.slice(i, i + 7), w2 = FC.rangeStats(store.days, w[0].date, w[w.length - 1].date, g); pts.push({ date: w[0].date, label: `Week of ${short(w[0].date)}`, x: short(w[0].date), t: w2.logged ? w2.avg : null, ex: w2.burned }); } }
    const of = (k) => pts.map(p => ({ ...p, v: p.t ? p.t[k] : null })), per = range <= 90 ? 'per day' : 'weekly average, per day';
    return seg + `<div class="fd-tiles"><div><b>${int(s.avg.kcal)}</b>kcal a day on average</div><div><b>${int(s.avg.p)} g</b>protein a day</div><div><b>${s.onTarget} of ${s.logged}</b>logged days within 10% of goal</div><div><b>${s.logged} of ${range}</b>days logged</div><div><b>${FC.streak(store.days)}</b>days in a row now</div><div><b>${int(s.burned)} kcal</b>burned on ${s.workouts} day${s.workouts === 1 ? '' : 's'}</div></div>
      ${columns({ title: 'Calories', note: `kcal ${per}`, pts: of('kcal'), goal: g.kcal, unit: 'kcal', tall: true })}
      <div class="fd-three">${MACROS.map(([k, n]) => columns({ title: n, note: `grams ${per}`, pts: of(k), goal: g[k], unit: 'g', cls: 'food-' + k })).join('')}</div>
      ${s.burned ? columns({ title: 'Exercise', note: `kcal ${range <= 90 ? 'per day' : 'per week'}`, pts: pts.map(p => ({ ...p, v: p.ex || null, none: 'No exercise' })), unit: 'kcal' }) : ''}
      ${weightChart(from, to)}
      <section class="fd-card"><h3>Where the calories came from</h3><table class="fd-table"><thead><tr><th>Food</th><th class="fd-n">Times</th><th class="fd-n">kcal</th><th class="fd-n">Share</th><th class="fd-n">Protein</th></tr></thead><tbody>${top.map(f => `<tr><td>${esc(f.food.name)}${f.food.brand ? ` <small>${esc(f.food.brand)}</small>` : ''}</td><td class="fd-n">${f.times}</td><td class="fd-n">${int(f.kcal)}</td><td class="fd-n">${Math.round(f.kcal / Math.max(1, s.avg.kcal * s.logged) * 100)}%</td><td class="fd-n">${int(f.p)} g</td></tr>`).join('')}</tbody></table></section>
      <details data-d="table"><summary>Show every number</summary><table class="fd-table"><thead><tr><th>${range <= 90 ? 'Day' : 'Week'}</th>${FC.MAIN.map(k => `<th class="fd-n">${FC.NUT_INFO[k][0]}</th>`).join('')}</tr></thead><tbody>${pts.filter(p => p.t).reverse().map(p => `<tr><td>${esc(p.label)}</td>${FC.MAIN.map(k => `<td class="fd-n">${k === 'kcal' || k === 'na' ? int(p.t[k]) : p.t[k]}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
  }

  // ===================== NUTRITION =====================
  const nutSpan = () => { const to = nutDays === 1 ? day() : FC.dayKey(); return [FC.addDays(to, 1 - nutDays), to]; };
  const amount = (k, v) => (v == null ? '–' : `${v >= 1000 ? int(v) : v} ${FC.NUT_INFO[k][1]}`);
  function nutritionHtml() {
    const [from, to] = nutSpan(), g = store.nutGoals, r = FC.nutrientReport(store.days, from, to, g), v = (k) => r.rows[k].v || 0, share = FC.macroShare({ p: v('p'), c: v('c'), f: v('f') }), want = FC.macroShare(g);
    const seg = `<div class="fd-weekbar"><div class="fd-seg">${[[1, 'Day'], [7, '7 days'], [30, '30 days']].map(([n, l]) => `<button data-a="nutdays" data-v="${n}" class="${n === nutDays ? 'on' : ''}">${l}</button>`).join('')}</div><span class="fd-sub">${nutDays === 1 ? '' : `Average of ${r.days} logged day${r.days === 1 ? '' : 's'}`}</span></div>`;
    if (!r.foods || !share) return seg + '<div class="fd-empty">Nothing logged here yet.</div>';
    const row = (k) => { const x = r.rows[k], over = x.limit && x.goal && x.v > x.goal; return `<button class="fd-nut${P.mode === 'nut' && P.nut === k ? ' on' : ''}" data-a="nut" data-v="${k}"><span>${FC.NUT_INFO[k][0]}</span><b>${x.v == null ? '–' : x.v >= 1000 ? int(x.v) : x.v}<i>${x.goal ? ' / ' + (x.goal >= 1000 ? int(x.goal) : x.goal) : ''} ${FC.NUT_INFO[k][1]}</i></b><small>${over ? `<em>${Math.round(x.v / x.goal * 100)}% of limit</em>` : x.goal && x.v != null ? Math.round(x.v / x.goal * 100) + '%' : ''}</small>${x.goal ? `<span class="fd-bar"><span class="${over ? 'over' : ''}" style="width:${Math.min(100, (x.v || 0) / x.goal * 100)}%"></span></span>` : '<span></span>'}<small>${x.have < r.foods ? `${x.have} of ${r.foods} foods` : ''}</small></button>`; };
    return seg + `<div class="fd-two"><section class="fd-card"><h3>Calories<small>${int(v('kcal'))} kcal</small></h3><div class="fd-split" role="img" aria-label="Protein ${share.p}%, carbs ${share.c}%, fat ${share.f}%">${MACROS.map(([k]) => (share[k] ? `<span class="food-${k}" style="flex:${share[k]}"></span>` : '')).join('')}</div>
      <table class="fd-table"><tbody>${MACROS.map(([k, n]) => `<tr><td><span class="fd-dot food-${k}"></span> ${n}</td><td class="fd-n"><b>${share[k]}%</b></td><td class="fd-n">goal ${want ? want[k] : '–'}%</td><td class="fd-n">${int(v(k))} g</td></tr>`).join('')}</tbody></table></section>
      <section class="fd-card"><h3>By meal</h3><table class="fd-table"><tbody>${FC.mealShare(store.days, from, to).map(m => `<tr><td>${m.name}</td><td style="width:45%"><div class="fd-bar"><span style="width:${m.share}%"></span></div></td><td class="fd-n">${m.share}%</td><td class="fd-n">${int(m.kcal)} kcal</td></tr>`).join('')}</tbody></table></section></div>
      <div class="fd-two">${FC.NUT_GROUPS.map(([name, list]) => `<section class="fd-card"><h3>${name}</h3>${list.map(row).join('')}</section>`).join('')}</div>
      <p class="fd-note">“3 of 5 foods” means only that many list it. Restaurants and most labels don’t publish vitamins, so those totals are at least this much.</p>`;
  }
  function nutHtml() {
    const [from, to] = nutSpan(), k = P.nut, list = FC.nutrientFoods(store.days, from, to, k, 25), std = FC.DAILY[k], own = (store.profile.nut || {})[k], can = FC.NUT_GROUPS.some(x => x[1].includes(k));
    return `<div class="fd-phead"><b>${FC.NUT_INFO[k][0]}</b><span class="fd-sub">where it came from</span></div>
      ${can ? `<form class="fd-form tight" data-form="nut"><label>${FC.LIMITS.has(k) ? 'Daily limit' : 'Daily goal'} (${FC.NUT_INFO[k][1]})<input id="fn-goal" data-k="fn-goal" inputmode="decimal" value="${own == null ? '' : own}" placeholder="${std || 'No goal'}"></label><div class="fd-actions"><span class="fd-note">${std ? `Empty = ${std}, the US daily value. 0 = none.` : 'No official value for this one.'}</span><span class="fd-grow"></span><button class="fd-btn" type="submit">Save</button></div></form>` : ''}
      <div class="fd-res">${list.map(f => `<div class="fd-from"><span>${esc(f.food.name)}${f.food.brand ? ` <small>${esc(f.food.brand)}</small>` : ''}</span><b>${amount(k, f.v)}</b><div class="fd-bar"><span style="width:${f.share}%"></span></div></div>`).join('') || '<div class="fd-empty">None of the foods logged here list it.</div>'}</div>`;
  }

  // ===================== EXERCISE, FASTING, REMINDERS (in the panel) =====================
  const phead = (t) => `<div class="fd-phead"><button class="fd-btn" data-a="panelback">‹ Back</button><b>${t}</b></div>`;
  const kg = () => store.bodyKg() || 77;
  let exs = [];
  function exerciseHtml() {
    const g = store.goals, q = P.xq.trim(), twice = g.ex && (store.prefs.calc || {}).activity >= 1.375; exs = [];
    const row = (x, n) => { const i = exs.push({ x, n }) - 1; return `<div class="fd-item"><button class="fd-pick" data-a="xadd" data-v="${i}"><span>${esc(x.name)}</span><small>${esc(FC.exerciseText({ ...x, amount: n }))}</small></button><span class="fd-n"><b>${int(x.met ? FC.exerciseKcal(x, n, kg()) : x.kcal)}</b></span><button class="fd-plus" data-a="xadd" data-v="${i}" aria-label="Add ${esc(x.name)}">+</button></div>`; };
    const std = (x) => row(x, x.steps ? 5000 : 30);
    return `${phead('Exercise')}<div class="fd-search"><input data-k="xq" data-c="xq" type="text" spellcheck="false" autocomplete="off" placeholder="Find an exercise" value="${esc(P.xq)}"></div>
      <form class="fd-form tight" data-form="exercise"><div class="fd-openrow"><input id="xo-name" data-k="xo-name" placeholder="From a watch or machine" aria-label="Name"><input id="xo-kcal" data-k="xo-kcal" inputmode="numeric" placeholder="kcal" aria-label="Calories burned"><button class="fd-btn" type="submit">Add</button></div></form>
      <div class="fd-res">${q ? FC.searchExercises(q).map(std).join('') || '<div class="fd-empty">Not in the list. Type its calories above.</div>' : section('Usual', FC.usualExercises(store.days).map(x => row(x, x.amount)).join('')) + section('All', FC.EXERCISES.map(std).join(''))}</div>
      <div class="fd-foot"><label class="fd-check"><input type="checkbox" data-c="excount" ${g.ex ? 'checked' : ''}> Add exercise to my calories</label><p class="fd-note">${twice ? 'Your goal was worked out with regular exercise already in it, so this counts some of it twice. Turn it off, or work the goal out again with “Mostly sitting”.' : `Change the minutes in the log and the calories follow. Estimated for ${store.bodyKg() ? 'your weight' : '170 lb'}, on top of sitting still.`}</p></div>`;
  }
  const clock = (d) => { const k = FC.dayKey(d), t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); return k === FC.dayKey() ? t : `${FC.dayLabel(k)}, ${t}`; };
  const localTime = (d) => `${FC.dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const fastText = (f, what) => (what === 'gone' ? FC.hoursText(f.gone) : f.done ? 'Goal reached' : `${FC.hoursText(f.goal - f.gone)} to go`);
  function fastHtml() {
    const f = FC.fastNow(store.prefs.fast), h = f ? store.prefs.fast.hours : P.hours || FC.num(store.prefs.fastHours) || 16, s = FC.fastStats(store.fasts), ate = f ? null : FC.lastAte(store.days);
    const pick = `<div class="fd-seg wide">${[...new Set(FC.FASTS.concat(h))].sort((a, b) => a - b).map(v => `<button data-a="fasthours" data-v="${v}" class="${v === h ? 'on' : ''}">${v} h</button>`).join('')}</div>`;
    return `${phead('Fasting')}<div class="fd-res">${f ? `<div class="fd-fast"><b data-fast="gone">${fastText(f, 'gone')}</b><span data-fast="left">${fastText(f, 'left')}</span></div>${pick}<div class="fd-form"><label>Started<input type="datetime-local" data-c="faststart" value="${localTime(f.start)}" max="${localTime(new Date())}"></label></div><button class="fd-btn main full" data-a="fastend">End the fast</button><button class="fd-btn full" data-a="fastdrop">Cancel it, don’t keep it</button>`
      : `${pick}<button class="fd-btn main full" data-a="faststart">Start now, until ${esc(clock(new Date(Date.now() + h * 36e5)))}</button>${ate ? `<button class="fd-btn full" data-a="faststart" data-v="${ate.toISOString()}">Start from my last meal, ${esc(clock(ate))}</button>` : ''}`}
      ${s.list.length ? `<h4>Average ${s.avg} h, longest ${s.best} h, goal reached ${s.hit} of ${s.list.length}</h4><table class="fd-table"><tbody>${s.list.slice(0, 30).map(x => `<tr><td>${esc(clock(new Date(x.end)))}</td><td class="fd-n"><b>${x.h} h</b></td><td class="fd-n">goal ${x.hours} h</td><td class="fd-tact"><button data-a="fastdel" data-v="${x.id}">Delete</button></td></tr>`).join('')}</tbody></table>` : ''}
      <p class="fd-note">Fasting isn’t for everyone. Ask a doctor first if you’re under 18, pregnant, diabetic, on medicine you take with food, or have had an eating disorder.</p></div>`;
  }
  const remindHtml = () => `${phead('Reminders')}<div class="fd-res">${FC.REMINDERS.map(([k, name, time]) => { const a = FC.getReminder(alarms(), k); return `<div class="fd-remind"><label class="fd-check"><input type="checkbox" data-c="remind" data-id="${k}" ${a ? 'checked' : ''}> ${name}</label><input type="time" data-c="remindat" data-id="${k}" id="fm-${k}" value="${a ? a.time : time}" aria-label="${name} time"></div>`; }).join('')}<p class="fd-note">On this PC and your phone. Once a meal is logged, its reminder stays quiet that day. The phone needs its notifications turned on under Reminders in its Food tab.</p></div>`;

  // ===================== RECIPES =====================
  function recipesHtml() {
    const list = Object.values(store.foods).filter(f => f.src === 'recipe').sort((a, b) => a.name.localeCompare(b.name)), f = FC.recipeFood({ ...R, id: 'x' }), ready = R.useSite || R.items.some(i => i.food);
    return `<div class="fd-recs">${list.map(r => `<button class="${r.id === R.id ? 'on' : ''}" data-a="recopen" data-v="${r.id}">${esc(r.name)}<small>${int(r.n.kcal)} kcal</small></button>`).join('')}${Object.entries(store.asks).filter(([, a]) => a.recipe).map(([id, a]) => `<button data-a="askopen" data-v="${id}">${esc(a.recipe.name)}<small>from your phone, not saved yet</small></button>`).join('')}<button class="fd-new${R.id ? '' : ' on'}" data-a="recnew">+ New recipe</button></div>
      <form class="fd-import" data-form="import"><textarea id="fr-in" data-k="import" rows="2" placeholder="Import: paste a link to a recipe, or the recipe’s whole text" aria-label="Link or text of a recipe"></textarea><button class="fd-btn" type="submit" id="fr-go">Import</button></form>
      <section class="fd-card"><div class="fd-recname"><input data-k="rname" data-c="rname" value="${esc(R.name)}" placeholder="Recipe name" aria-label="Recipe name"><label>Makes <input data-k="rportions" data-c="rportions" inputmode="decimal" value="${R.portions}"> portions</label></div>
      ${R.items.length ? `<div class="fd-cols"><span></span><span>Amount</span><span></span><span class="fd-n">kcal</span>${MACROS.map(([a, b]) => `<span class="fd-n"><span class="fd-dot food-${a}"></span>${b}</span>`).join('')}<span></span></div>` : '<div class="fd-empty">Search for each ingredient on the right and press + to add it.</div>'}
      ${R.items.map((i, x) => { if (!i.food) return `<div class="fd-row fd-entry fd-miss${R.slot === x ? ' on' : ''}"><button class="fd-name" data-a="recfind" data-v="${x}">${esc(i.line)}<small>not found, click to search for it</small></button><button class="fd-del" data-a="recdel" data-v="${x}" aria-label="Remove ${esc(i.line)}">×</button></div>`; const n = FC.nutrition(i.food, i.sv, i.q); return `<div class="fd-row fd-entry"><span class="fd-name"${i.line ? ` title="${esc(i.line)}"` : ''}>${esc(i.food.name)}${i.rough ? `<small class="fd-rough">check: ${esc(i.line)}</small>` : i.line ? `<small>${esc(i.line)}</small>` : i.food.brand ? `<small>${esc(i.food.brand)}</small>` : ''}</span><input data-k="rq${x}" data-c="rq" data-id="${x}" inputmode="decimal" value="${+(+i.q).toFixed(2)}" aria-label="Amount">${servingSelect(i.food, i.sv, `data-k="rs${x}" data-c="rs" data-id="${x}"`)}<b class="fd-n">${int(n.kcal)}</b>${macroCells(n)}<button class="fd-del" data-a="recdel" data-v="${x}" aria-label="Remove ${esc(i.food.name)}">×</button></div>`; }).join('')}
      <div class="fd-portion"><span>One portion</span><b>${int(f.n.kcal)} kcal</b>${MACROS.map(([k, n]) => `<span><span class="fd-dot food-${k}"></span>${n} <b>${val(f.n[k])} g</b></span>`).join('')}</div>
      ${R.site ? `<label class="fd-check"><input type="checkbox" data-c="rsite" ${R.useSite ? 'checked' : ''}> Use the website’s numbers instead: ${int(R.site.kcal)} kcal a portion</label>` : ''}
      ${R.left && R.left.length ? `<p class="fd-note">Left out, no calories to speak of: ${esc(R.left.join('; '))}</p>` : ''}${/^https?:/i.test(R.url || '') ? `<p class="fd-note">From <button class="fd-txt" data-a="link" data-v="${esc(R.url)}">${esc(host(R.url))}</button></p>` : ''}
      <div class="fd-actions">${R.id ? '<button class="fd-btn danger" data-a="recdelall">Delete</button>' : ''}<span class="fd-grow"></span><button class="fd-btn" data-a="recsave" ${ready ? '' : 'disabled'}>Save</button><button class="fd-btn main" data-a="recsavelog" ${ready ? '' : 'disabled'}>Save and log a portion</button></div></section>`;
  }
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return String(u).slice(0, 40); } };
  function openDraft(r) { R = { ...blank(), ...FC.draftRecipe(r) }; $('#fd-main').scrollTop = 0; render(); }
  async function importRecipe() {
    const box = $('#fr-in'), go = $('#fr-go'), t = box.value.trim(); if (!t) { box.focus(); return; }
    let r; go.disabled = true; go.textContent = 'Reading…';
    try { await FC.loadMore(); r = /^(https?:\/\/|www\.)\S+$/i.test(t) ? await getRecipe(/^www/i.test(t) ? 'https://' + t : t) : FC.parseRecipeText(t); if (!r) throw new Error('No ingredients found in that text.'); } catch (e) { toast(`${e.message} You can paste the recipe’s text instead.`); }
    go.disabled = false; go.textContent = 'Import'; if (r) { box.value = ''; openDraft(r); }
  }
  function saveRecipe() {
    if (!R.name.trim()) { const i = $('[data-c="rname"]'); i.focus(); i.classList.add('bad'); toast('Give the recipe a name first'); return null; }
    const f = store.saveFood(FC.recipeFood({ ...R, name: R.name.trim() })); R.id = f.id; toast(`Saved “${f.name}”`); render(); return f;
  }

  // ===================== MY FOODS =====================
  function foodsHtml() {
    const all = Object.values(store.foods).sort((a, b) => a.name.localeCompare(b.name)), meals = Object.values(store.meals).sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="fd-weekbar"><span class="fd-sub">Foods you typed in, corrected or cooked. They come up first when you search, here and on your phone.</span><span class="fd-grow"></span><button class="fd-btn" data-a="csv">Export the log</button><button class="fd-btn main" data-a="create">+ New food</button></div>
      <section class="fd-card"><h3>Foods and recipes</h3>${all.length ? `<table class="fd-table"><thead><tr><th>Name</th><th>Serving</th><th class="fd-n">kcal</th>${MACROS.map(([, n]) => `<th class="fd-n">${n}</th>`).join('')}<th></th></tr></thead><tbody>${all.map(f => { const n = FC.nutrition(f, 0, 1); return `<tr><td>${esc(f.name)}${f.brand ? ` <small>${esc(f.brand)}</small>` : ''}${f.src === 'recipe' ? ' <small>Recipe</small>' : ''}${f.code ? ' <small>Barcode saved</small>' : ''}</td><td>${esc(FC.servingLabel(f, 0))}</td><td class="fd-n">${int(n.kcal)}</td>${MACROS.map(([k]) => `<td class="fd-n">${val(n[k])}</td>`).join('')}<td class="fd-tact"><button data-a="foodlog" data-v="${f.id}">Log</button><button data-a="foodedit" data-v="${f.id}">Edit</button><button data-a="fooddel" data-v="${f.id}">Delete</button></td></tr>`; }).join('')}</tbody></table>` : '<div class="fd-empty">None yet.</div>'}</section>
      <section class="fd-card"><h3>Saved meals</h3>${meals.length ? `<table class="fd-table"><tbody>${meals.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.items.map(i => i.food.name).join(', '))}</td><td class="fd-n">${int(FC.sum(m.items.map(i => FC.nutrition(i.food, i.sv, i.q))).kcal)} kcal</td><td class="fd-tact"><button data-a="logmeal" data-v="${m.id}">Log</button><button data-a="mealname" data-v="${m.id}">Rename</button><button data-a="mealdel" data-v="${m.id}">Delete</button></td></tr>`).join('')}</tbody></table>` : '<div class="fd-empty">On the Log page, press “Save as a meal” beside a meal to log it again in one click.</div>'}</section>`;
  }

  // ===================== SEARCH PANEL =====================
  function panel() {
    const el = $('#fd-panel'); if (!el || !store) return;
    if (P.mode === 'create') { swap(el, createHtml()); return; }
    const other = { goals: goalsHtml, exercise: exerciseHtml, fast: fastHtml, remind: remindHtml, nut: nutHtml, smart: smartHtml }[P.mode];
    if (other) { swap(el, other()); return; }
    const c = P.chain, cats = c && c.items ? [...new Set(c.items.map(f => f.cat))] : [];
    swap(el, `<div class="fd-phead">${c ? `<button class="fd-btn" data-a="unchain">‹ Back</button><b>${esc(c.chain.name)}</b>` : `<b>${page === 'recipes' ? 'Add ingredients' : 'Add food'}</b>`}<span class="fd-grow"></span><button class="fd-txt" data-a="many">${P.many ? 'Cancel' : 'Select several'}</button></div>
      <div class="fd-search"><input id="fd-q" data-k="q" data-c="q" type="text" spellcheck="false" autocomplete="off" placeholder="${c ? `Search the ${esc(c.chain.name)} menu` : 'Food, restaurant or barcode number'}" value="${esc(P.q)}"><button data-a="clear" aria-label="Clear">×</button></div>
      ${page === 'recipes' ? '' : `<div class="fd-seg wide">${FC.MEALS.map(([m, n]) => `<button data-a="meal" data-v="${m}" class="${m === meal() ? 'on' : ''}">${n}</button>`).join('')}</div>`}
      <div class="fd-tools">${c ? `<select data-c="cat" aria-label="Part of the menu"><option value="">Whole menu</option>${cats.map(x => `<option ${x === P.cat ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`
        : `<select data-c="src" aria-label="Where to look">${[['all', 'Everywhere'], ['mine', 'Your foods'], ['menu', 'Restaurants'], ['usda', 'Everyday foods'], ['off', 'Packaged']].map(([v, l]) => `<option value="${v}" ${v === P.src ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
        <select data-c="sort" aria-label="Order">${[['best', 'Best match'], ...(page === 'recipes' ? [] : [['fit', 'Fits what’s left today']]), ['ppc', 'Most protein per calorie'], ['low', 'Fewest calories']].map(([v, l]) => `<option value="${v}" ${v === P.sort ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="fd-res" id="fd-res"></div><div id="fd-many">${manyHtml()}</div>`);
    results();
  }
  const manyHtml = () => (P.many ? `<div class="fd-foot fd-actions"><b>${P.many.size} selected</b><span class="fd-sub">${int([...P.many.values()].reduce((s, x) => s + FC.nutrition(x.food, x.sv, x.q).kcal, 0))} kcal</span><span class="fd-grow"></span><button class="fd-btn main" data-a="addmany" ${P.many.size ? '' : 'disabled'}>Add ${P.many.size || ''}</button></div>` : '');
  function sorted(list) {
    const n = (r) => FC.nutrition(r.food, r.sv, r.q), by = (f) => list.map(r => [f(n(r)), r]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    if (P.sort === 'ppc') return by(x => (x.kcal > 0 && x.p != null ? x.p / x.kcal : -1));
    if (P.sort === 'low') return by(x => -x.kcal);
    if (P.sort === 'fit') { const d = store.day(day()), left = FC.budget(d, store.goalsOn(day())) - FC.dayTotal(d).kcal; return by(x => (x.kcal <= left ? 1e6 + FC.num(x.p) : -x.kcal)); }
    return list;
  }
  const asRow = (food) => ({ food, sv: 0, q: FC.defaultQty(food, 0) });
  function rowHtml(r, sec, hideBrand) {
    const key = sec + FC.foodKey(r.food), open = P.open && P.open.key === key;
    if (open) { r = { ...r, sv: P.open.sv, q: P.open.q }; }
    const i = rows.push({ ...r, key }) - 1, f = r.food, n = FC.nutrition(f, r.sv, r.q);
    return `<div class="fd-item${open ? ' open' : ''}${i === P.sel && P.q ? ' sel' : ''}" data-i="${i}"><button class="fd-pick" data-a="pick" data-v="${i}"><span>${esc(f.name)}</span><small>${esc([hideBrand ? '' : f.brand, FC.qtyText(f, r.sv, r.q), old(f)].filter(Boolean).join(' · '))}</small></button><span class="fd-n"><b>${f.approx ? '~' : ''}${int(n.kcal)}</b><small>${n.p == null ? '' : int(n.p) + ' g protein'}</small></span>${P.many ? `<button class="fd-plus fd-tick${P.many.has(FC.foodKey(f)) ? ' on' : ''}" data-a="tick" data-v="${i}" aria-pressed="${P.many.has(FC.foodKey(f))}" aria-label="Select ${esc(f.name)}">${P.many.has(FC.foodKey(f)) ? '✓' : ''}</button>` : `<button class="fd-plus" data-a="add" data-v="${i}" title="Add" aria-label="Add ${esc(f.name)}">+</button>`}
      ${open ? `<div class="fd-open">${plan.swapFor(f)}${f.desc ? `<p>${esc(f.desc)}</p>` : ''}<div class="fd-openrow"><input data-k="oq" data-c="oq" inputmode="decimal" value="${+(+r.q).toFixed(2)}" aria-label="Amount">${servingSelect(f, r.sv, 'data-k="os" data-c="os"')}</div><div class="fd-openmac">${MACROS.map(([k, l]) => `<span><span class="fd-dot food-${k}"></span>${l} <b>${val(n[k])} g</b></span>`).join('')}${MORE.filter(k => n[k] != null).map(k => `<span>${FC.NUT_INFO[k][0]} <b>${k === 'na' ? int(n[k]) : n[k]} ${FC.NUT_INFO[k][1]}</b></span>`).join('')}</div>${FC.EXTRA.some(k => n[k] != null) ? `<details data-d="vit"><summary>Vitamins and the rest</summary><div class="fd-openmac">${FC.EXTRA.filter(k => n[k] != null).map(k => `<span>${FC.NUT_INFO[k][0]} <b>${n[k]} ${FC.NUT_INFO[k][1]}</b></span>`).join('')}</div></details>` : ''}
        <div class="fd-actions"><button class="fd-txt" data-a="fix" data-v="${i}">Fix the numbers</button><span class="fd-sub">${SRC[f.src] || ''}${f.yr ? ' ' + f.yr : ''}${FC.fromOpen(f) ? `${f.src === 'on' ? '' : ', '}${openLink}` : ''}</span><span class="fd-grow"></span><button class="fd-btn main" data-a="add" data-v="${i}">Add</button></div></div>` : ''}</div>`;
  }
  const section = (title, html) => (html ? `<h4>${title}</h4>${html}` : '');
  const chainBtn = (c) => `<button class="fd-chain" data-a="chain" data-v="${esc(c.db)}">${esc(c.name)}<span>Menu ›</span></button>`;

  function results() {
    const seq = ++P.seq, q = P.q.trim(); clearTimeout(P.t);
    const show = (fn) => { P.draw = () => { rows = []; swap($('#fd-res'), fn()); }; P.draw(); };
    if (P.chain) return menuResults(show);
    if (!q) {
      return show(() => {
        const usual = FC.usualFoods(store.days, page === 'recipes' ? null : meal(), day(), 14), meals = page === 'recipes' ? [] : Object.values(store.meals), used = FC.usedChains(store.days);
        const own = Object.values(store.foods), want = (s) => P.src === 'all' || P.src === s;
        return (want('mine') ? section('Usual', sorted(usual).map(r => rowHtml(r, 'u')).join(''))
          + section('Saved meals', meals.map(m => `<div class="fd-item"><button class="fd-pick" data-a="logmeal" data-v="${m.id}"><span>${esc(m.name)}</span><small>${esc(m.items.map(i => i.food.name).join(', '))}</small></button><span class="fd-n"><b>${int(FC.sum(m.items.map(i => FC.nutrition(i.food, i.sv, i.q))).kcal)}</b></span><button class="fd-plus" data-a="logmeal" data-v="${m.id}" aria-label="Add ${esc(m.name)}">+</button></div>`).join(''))
          + section('Your foods and recipes', sorted(own.map(asRow)).slice(0, 30).map(r => rowHtml(r, 'o')).join('')) : '')
          + (want('menu') ? section('Restaurants', used.map(chainBtn).join('') + FC.CHAINS.filter(c => !used.includes(c)).sort((a, b) => a.name.localeCompare(b.name)).map(chainBtn).join('')) : '')
          + `<button class="fd-btn full" data-a="create">Add your own food</button>`;
      });
    }
    if (/^\d{8,14}$/.test(q)) {
      const mine = store.foodByCode(q); let food = mine, state = mine ? '' : 'Looking up the barcode…';
      const draw = () => { if (food) P.open = P.open || { key: 'b' + FC.foodKey(food), ...asRow(food) }; show(() => (food ? section('Barcode', rowHtml(asRow(food), 'b')) : `<div class="fd-empty">${state}</div>${/Looking/.test(state) ? '' : '<button class="fd-btn full" data-a="create">Add it from the label</button>'}`)); };
      draw();
      if (!mine) P.t = setTimeout(async () => { try { food = await FC.lookupBarcode(q); state = 'Not in the food list yet. Add it once and the barcode works from then on.'; } catch (e) { state = 'No connection to the food list right now.'; } if (seq === P.seq) draw(); }, 200);
      return;
    }
    const hit = FC.splitChain(q), only = hit && !hit.rest, r = {}, want = (s) => P.src === 'all' || P.src === s;
    const wait = (x) => (x === undefined ? '<div class="fd-empty">Searching…</div>' : x === null ? '<div class="fd-empty">No connection to this list right now.</div>' : '');
    // The 2025 menus are already here; until the older ones answer, show those (or "Searching…").
    const near = () => { const l = FC.searchFresh(q, 30); return l.length ? l : undefined; };
    const draw = () => show(() => {
      const chains = want('menu') ? (hit ? [hit.chain] : FC.findChains(q, 4)).map(chainBtn).join('') : '';
      const mine = want('mine') ? FC.searchMine(store.profile, store.days, q, 8) : [], basic = want('usda') ? FC.searchBasics(q, 14).map(asRow) : [];
      const menus = want('menu') && !only ? (r.menus === undefined ? near() : r.menus) : [], packs = want('off') ? r.packs : [];
      const tail = `<button class="fd-btn full" data-a="create">Add “${esc(q)}” yourself</button>`;
      if (P.sort !== 'best') {
        const seen = new Set(), all = [...mine, ...basic, ...(menus || []).map(asRow), ...(packs || []).map(asRow)].filter(x => { const k = FC.foodKey(x.food); return !seen.has(k) && seen.add(k); });
        return chains + sorted(all).map(x => rowHtml(x, 'a')).join('') + (menus === undefined || packs === undefined ? wait(undefined) : '') + tail;
      }
      const menuSec = section('Restaurants', wait(menus) || menus.map(f => rowHtml(asRow(f), 'm')).join(''));
      return section('Yours', mine.map(x => rowHtml(x, 'y')).join('')) + chains + (hit ? menuSec : '') + section('Everyday foods', basic.map(x => rowHtml(x, 'e')).join('')) + (hit ? '' : menuSec)
        + section('Packaged', wait(packs) || packs.map(f => rowHtml(asRow(f), 'p')).join('')) + tail;
    });
    draw();
    if (!FC.freshMenu(FC.CHAINS[1])) FC.loadMore().then(ok => { if (ok && seq === P.seq) draw(); });
    P.t = setTimeout(() => {
      const got = (key, pr) => pr.then(v => v, () => null).then(v => { if (seq === P.seq) { r[key] = v; draw(); } });
      if (want('menu') && !only) got('menus', FC.searchMenus(q, 30));
      if (want('off')) got('packs', FC.searchPackaged(q, 20));
    }, 260);
  }
  function menuResults(show) {
    const c = P.chain;
    show(() => {
      if (c.err) return '<div class="fd-empty">Couldn’t load this menu. Check your connection.</div><button class="fd-btn full" data-a="menuretry">Try again</button>';
      if (!c.items) return '<div class="fd-empty">Opening the menu…</div>';
      let list = P.cat ? c.items.filter(f => f.cat === P.cat) : c.items;
      const q = P.q.trim(); if (q) list = FC.filterMenu(list, q);
      const all = sorted(list.map(asRow)), some = all.slice(0, P.show), grouped = !q && P.sort === 'best', fresh = FC.freshMenu(c.chain);
      const head = (f) => (fresh && old(f) ? `Older dishes, ${FC.MENU_YEAR} numbers` : P.cat ? '' : f.cat);
      let cat = null;
      return `<p class="fd-note">${fresh ? `Menu from 2025, by ${openLink}. Recipes can change.` : `Numbers from ${FC.MENU_YEAR}. Newer items may be missing, and recipes can change.`}</p>` + some.map(r => { const t = grouped ? head(r.food) : '', h = grouped && t !== cat ? (cat = t) && `<h4>${esc(t)}</h4>` : ''; return h + rowHtml(r, 'c', true); }).join('')
        + (all.length ? '' : '<div class="fd-empty">Nothing on this menu matches.</div>') + (all.length > some.length ? `<button class="fd-btn full" data-a="showmore">Show more (${all.length - some.length})</button>` : '') + '<button class="fd-btn full" data-a="create">Add a missing dish</button>';
    });
  }
  async function openChain(chain) {
    const c = P.chain = { chain, was: P.q }; P.q = ''; P.cat = ''; P.show = 80; P.open = null; P.sel = 0; panel(); focusSearch();
    try { c.items = await FC.chainMenu(chain); } catch (e) { c.err = true; }
    if (P.chain !== c) return;
    panel();
    if (c.err) return;
    // Dishes only the longer 2018 list has go underneath. No connection: the 2025 menu is enough.
    try { const more = await FC.olderItems(chain); if (P.chain === c && more.length) { c.items = c.items.concat(more); panel(); } } catch (e) { /* fine without */ }
  }
  function focusSearch() { const i = $('#fd-q'); if (i) i.focus(); }

  function add(food, sv, q) {
    if (!(q > 0)) return;
    if (page === 'recipes') {
      const it = { food: FC.compactFood(food), sv, q };
      if (R.slot != null && R.items[R.slot]) R.items[R.slot] = { ...it, line: R.items[R.slot].line }; else R.items.push(it);
      R.slot = null; P.open = null; render(); results(); return;
    }
    const k = day(), m = meal(), id = store.addEntry(k, { meal: m, food, sv, q });
    P.open = null;
    toast(`${food.name} added to ${mealName(m).toLowerCase()}${k === FC.dayKey() ? '' : ', ' + FC.dayLabel(k)}`, () => store.removeEntry(k, id));
    if (P.draw) P.draw();
  }

  // ---- your own food, and goals
  function createHtml() {
    const c = P.create, n = c.n || {}, f = (k) => `<label>${FC.NUT_INFO[k][0]}${k === 'kcal' ? '' : ` (${FC.NUT_INFO[k][1]})`}<input id="fc-${k}" inputmode="decimal" value="${n[k] == null ? '' : n[k]}"></label>`;
    return `<div class="fd-phead"><button class="fd-btn" data-a="panelback">‹ Back</button><b>${c.id ? 'Edit food' : 'New food'}</b></div><form class="fd-form" data-form="create"><label>Name<input id="fc-name" value="${esc(c.name || '')}"></label><label>Restaurant or brand (optional)<input id="fc-brand" value="${esc(c.brand || '')}"></label><label>One serving is<input id="fc-sv" value="${esc(c.sv || '1 serving')}"></label><label>Barcode number (optional)<input id="fc-code" inputmode="numeric" value="${esc(c.code || '')}"></label>
      <div class="fd-form2">${FC.MAIN.map(f).join('')}</div><details data-d="rest"><summary>Vitamins and everything else</summary><div class="fd-form2">${FC.EXTRA.map(f).join('')}</div></details><p class="fd-err" id="fc-err"></p><div class="fd-actions"><span class="fd-grow"></span><button class="fd-btn" type="submit" data-v="save">Save</button>${page === 'log' || page === 'recipes' ? '<button class="fd-btn main" type="submit" data-v="add">Save and add</button>' : ''}</div></form>`;
  }
  function openCreate(c = {}) { P.mode = 'create'; P.create = c; panel(); const i = $('#fc-name'); if (i) { i.focus(); i.select(); } }
  function submitCreate(how) {
    const v = (k) => $('#fc-' + k).value.trim(), n = {}, c = P.create;
    for (const k of FC.NUTS) { const x = v(k).replace(',', '.'); if (x !== '') n[k] = Math.max(0, FC.num(x)); }
    if (n.kcal == null && (n.p || n.c || n.f)) n.kcal = Math.round((n.p || 0) * 4 + (n.c || 0) * 4 + (n.f || 0) * 9);
    const bad = !v('name') ? 'Give it a name.' : n.kcal == null ? 'Enter the calories.' : '';
    if (bad) { $('#fc-err').textContent = bad; return; }
    const code = v('code').replace(/\D/g, '');
    const food = store.saveFood({ id: c.id || FC.uid('f_'), src: 'mine', name: v('name'), brand: v('brand'), base: 'x', n, sv: [{ l: v('sv') || '1 serving', x: 1 }], ...(code ? { code } : {}) });
    P.mode = home(); P.q = ''; panel();
    if (how === 'add') add(food, 0, 1); else toast(`Saved “${food.name}”`);
  }
  function goalsHtml() {
    const g = store.goals, c = store.prefs.calc || {}, f = (k, l) => `<label>${l}<input id="fg-${k}" inputmode="numeric" value="${g[k]}"></label>`;
    const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="fd-phead"><button class="fd-btn" data-a="panelback">‹ Back</button><b>Daily goals</b></div><form class="fd-form" data-form="goals"><div class="fd-form2">${f('kcal', 'Calories')}${f('p', 'Protein (g)')}${f('c', 'Carbs (g)')}${f('f', 'Fat (g)')}${f('water', 'Water (oz)')}<label>Weight in<select id="fg-unit">${opt([['lb', 'Pounds'], ['kg', 'Kilograms']], unit())}</select></label><label>Goal weight (optional)<input id="fg-goalw" inputmode="decimal" value="${store.prefs.goalWeight || ''}"></label></div><p class="fd-note" id="fg-sum">These macros add up to ${int(g.p * 4 + g.c * 4 + g.f * 9)} kcal.</p><label class="fd-check"><input type="checkbox" id="fg-ex" ${g.ex ? 'checked' : ''}> Add exercise to my calories</label>
      <details data-d="nuts"><summary>Every other nutrient</summary><p class="fd-note">Empty = the daily value on US food labels, shown in grey. 0 = no goal.</p><div class="fd-form2">${FC.NUT_GROUPS.flatMap(x => x[1]).map(k => { const own = (store.profile.nut || {})[k]; return `<label>${FC.NUT_INFO[k][0]} (${FC.NUT_INFO[k][1]})<input id="fn-${k}" inputmode="decimal" value="${own == null ? '' : own}" placeholder="${FC.DAILY[k] || 'none'}"></label>`; }).join('')}</div></details><div class="fd-actions"><span class="fd-grow"></span><button class="fd-btn main" type="submit">Save</button></div>
      <h4>Work it out for me</h4><div class="fd-form2"><label>Sex<select id="fx-sex">${opt([['m', 'Male'], ['f', 'Female']], c.sex || 'm')}</select></label><label>Age<input id="fx-age" inputmode="numeric" value="${c.age || ''}"></label><label>Height (ft)<input id="fx-ft" inputmode="numeric" value="${c.ft || ''}"></label><label>and inches<input id="fx-in" inputmode="numeric" value="${c.in == null ? '' : c.in}"></label><label>Weight (lb)<input id="fx-lb" inputmode="decimal" value="${c.lb || ''}"></label><label>Aim<select id="fx-pace">${opt([[-1, 'Lose 1 lb a week'], [-0.5, 'Lose ½ lb a week'], [0, 'Stay the same'], [0.5, 'Gain ½ lb a week']], c.pace == null ? 0 : c.pace)}</select></label></div><label>Activity<select id="fx-act">${opt(FC.ACTIVITY, c.activity || 1.375)}</select></label><button type="button" class="fd-btn full" data-a="calc">Fill in my goals</button><p class="fd-note" id="fx-out">A standard estimate for adults (Mifflin-St Jeor). Adjust it by what the scale does over a few weeks. If you log your exercise, pick “Mostly sitting” so it isn’t counted twice.</p></form>`;
  }
  function calc() {
    const v = (k) => $('#fx-' + k).value.trim(), c = { sex: v('sex'), age: FC.num(v('age')), ft: FC.num(v('ft')), in: FC.num(v('in')), lb: FC.num(v('lb')), pace: FC.num(v('pace')), activity: FC.num(v('act')) };
    const g = FC.suggestGoals({ sex: c.sex, age: c.age, inches: c.ft * 12 + c.in, pounds: c.lb, activity: c.activity, pace: c.pace });
    if (!g) { $('#fx-out').textContent = 'Fill in age (18 or older), height and weight.'; return; }
    store.setPref('calc', c);
    for (const k of ['kcal', 'p', 'c', 'f']) $('#fg-' + k).value = g[k];
    macroSum();
    $('#fx-out').textContent = `You burn about ${int(g.burn)} kcal a day.${g.floored ? ' That pace would go below a safe minimum, so this is the lowest it will suggest.' : ''} Filled in above. Save to keep it.`;
  }
  const macroSum = () => { const v = (k) => FC.num($('#fg-' + k).value); $('#fg-sum').textContent = `These macros add up to ${int(v('p') * 4 + v('c') * 4 + v('f') * 9)} kcal.`; };

  async function exportCsv() {
    const to = FC.dayKey(), from = page === 'trends' ? FC.addDays(to, -(range - 1)) : FC.addDays(to, -365);
    await store.loadFrom(from);
    const res = await window.api.share.saveDownload(new TextEncoder().encode('\ufeff' + FC.toCSV(store.days, from, to)), `Food log ${from} to ${to}.csv`);
    toast(res && res.error ? 'Couldn’t save the file' : 'Saved to Downloads');
  }

  // ===================== EVENTS =====================
  function move(from, id, to, m, copy) {
    const e = (store.day(from).entries || {})[id]; if (!e) return;
    if (from === to && e.meal === m && !copy) return;
    if (from === to && !copy) { store.updateEntry(from, id, { meal: m }); toast(`Moved to ${mealName(m).toLowerCase()}`, () => store.updateEntry(from, id, { meal: e.meal })); return; }
    const nid = store.addEntry(to, { meal: m, food: e.food, sv: e.sv, q: e.q });
    if (!copy) store.removeEntry(from, id);
    toast(`${copy ? 'Copied' : 'Moved'} to ${FC.dayLabel(to)}, ${mealName(m).toLowerCase()}`, () => { store.removeEntry(to, nid); if (!copy) store.restoreEntry(from, id, e); });
  }
  const undoAll = (list) => () => list.forEach(([k, id]) => store.removeEntry(k, id));

  async function act(a, d, el) {
    const k = day();
    switch (a) {
      case 'page': go(d.v); if (d.v === 'trends') store.loadFrom(FC.addDays(FC.dayKey(), -range)); break;
      case 'day': date = FC.addDays(k, +d.v); if (date === FC.dayKey()) date = null; store.loadFrom(FC.addDays(day(), -7)); P.meal = null; render(); panel(); break;
      case 'today': date = null; P.meal = null; render(); panel(); break;
      case 'openday': date = d.v === FC.dayKey() ? null : d.v; go('log'); break;
      case 'addday': date = d.d === FC.dayKey() ? null : d.d; P.meal = d.v; go('log'); focusSearch(); break;
      case 'addto': case 'meal': P.meal = d.v; if (P.mode !== 'search') P.mode = 'search'; panel(); focusSearch(); break;
      case 'water': store.setWater(k, (store.day(k).water || 0) + +d.v); break;
      case 'del': { const e = store.removeEntry(d.d, d.id); if (e) toast(`${e.food.name} deleted`, () => store.restoreEntry(d.d, d.id, e)); break; }
      case 'again': { const ids = store.copyMeal(FC.addDays(k, -1), d.v, k); toast(`${ids.length} added to ${mealName(d.v).toLowerCase()}`, undoAll(ids.map(i => [k, i]))); break; }
      case 'copynext': { const to = FC.addDays(k, 1), ids = store.copyMeal(k, d.v, to); toast(`${mealName(d.v)} copied to ${FC.dayLabel(to).toLowerCase()}`, undoAll(ids.map(i => [to, i]))); break; }
      case 'copyweek': { const done = []; for (const w of weekOf(k)) for (const [m] of FC.MEALS) store.copyMeal(w, m, FC.addDays(w, 7)).forEach(i => done.push([FC.addDays(w, 7), i])); date = FC.addDays(k, 7); render(); toast(`${done.length} foods copied to next week`, undoAll(done)); break; }
      case 'savemeal': { const name = await window._showPrompt({ title: 'Save as a meal', message: 'Log it again in one click, here or on your phone.', placeholder: 'e.g. Usual breakfast', confirmText: 'Save' }); if (name && name.trim()) { store.saveMeal(name.trim(), FC.dayEntries(store.day(k), d.v)); toast(`Saved “${name.trim()}”`); } break; }
      case 'logmeal': { const m = store.meals[d.v]; if (m) { const w = meal(), ids = store.logMeal(k, w, m); toast(`${m.name} added to ${mealName(w).toLowerCase()}`, undoAll(ids.map(i => [k, i]))); } break; }
      case 'mealname': { const m = store.meals[d.v], name = m && await window._showPrompt({ title: 'Rename meal', defaultValue: m.name, confirmText: 'Rename' }); if (name && name.trim()) store.saveMeal(name.trim(), m.items, m.id); break; }
      case 'mealdel': { const m = store.meals[d.v]; if (m) { store.deleteMeal(m.id); toast(`“${m.name}” deleted`, () => store.saveMeal(m.name, m.items, m.id)); } break; }
      case 'foodlog': { const f = store.foods[d.v]; if (f) { const id = store.addEntry(k, { meal: meal(), food: f }), m = meal(); toast(`${f.name} added to ${mealName(m).toLowerCase()}, ${FC.dayLabel(k).toLowerCase()}`, () => store.removeEntry(k, id)); } break; }
      case 'foodedit': { const f = store.foods[d.v]; if (!f) break; if (f.src === 'recipe') { openRecipe(f); go('recipes'); } else openCreate({ id: f.id, name: f.name, brand: f.brand, sv: FC.servingLabel(f, 0), n: FC.nutrition(f, 0, 1), code: f.code }); break; }
      case 'fooddel': { const f = store.foods[d.v]; if (f) { store.deleteFood(f.id); toast(`${f.name} deleted`, () => store.saveFood(f)); } break; }
      case 'goals': case 'mode': { const m = a === 'goals' ? 'goals' : d.v; if (page === 'week' || page === 'trends') { page = 'log'; render(); } P.mode = P.mode === m ? home() : m; panel(); if (m === 'exercise' && P.mode === m) { const i = $('[data-c="xq"]'); if (i) i.focus(); } break; }
      case 'calc': calc(); break;
      case 'panelback': P.mode = home(); panel(); break;
      case 'nutdays': nutDays = +d.v; if (nutDays > 1) date = null; render(); panel(); break;
      case 'nut': P.nut = d.v; P.mode = 'nut'; render(); panel(); break;
      // exercise and fasting
      case 'xadd': { const { x, n } = exs[+d.v], id = store.addExercise(k, { name: x.name, met: x.met, steps: x.steps, amount: n, kcal: x.met ? FC.exerciseKcal(x, n, kg()) : x.kcal }); toast(`${x.name} added`, () => store.removeExercise(k, id)); break; }
      case 'xdel': { const x = store.removeExercise(k, d.id); if (x) toast(`${x.name} deleted`, () => store.restoreExercise(k, d.id, x)); break; }
      case 'fasthours': { const f = store.prefs.fast; P.hours = +d.v; if (f) store.startFast(+d.v, f.start); panel(); break; }
      case 'faststart': store.startFast(P.hours || FC.num(store.prefs.fastHours) || 16, d.v ? new Date(d.v) : new Date()); break;
      case 'fastend': case 'fastdrop': { const f = store.prefs.fast, id = store.endFast(); if (!f) break; if (a === 'fastdrop' && id) store.deleteFast(id); if (a === 'fastend' && id) toast(`Fast ended after ${FC.hoursText(Date.now() - Date.parse(f.start))}`); else toast('Fast cancelled', () => store.startFast(f.hours, f.start)); break; }
      case 'fastdel': { const f = store.deleteFast(d.v); toast('Deleted', () => store.restoreFast(d.v, f)); break; }
      case 'range': range = +d.v; render(); store.loadFrom(FC.addDays(FC.dayKey(), -range)); break;
      case 'csv': exportCsv().catch(() => toast('Couldn’t save the file')); break;
      case 'link': window.api.openExternal(d.v); break;
      // panel
      case 'clear': P.q = ''; P.open = null; P.sel = 0; $('#fd-q').value = ''; focusSearch(); results(); break;
      case 'chain': openChain(FC.CHAINS.find(c => c.db === d.v)); break;
      case 'unchain': P.q = P.chain.was || ''; P.chain = null; P.open = null; $('#fd-panel')._html = null; panel(); focusSearch(); break;
      case 'menuretry': openChain(P.chain.chain); break;
      case 'showmore': P.show += 150; P.draw(); break;
      case 'pick': { const r = rows[+d.v]; P.open = P.open && P.open.key === r.key ? null : { key: r.key, sv: r.sv, q: r.q }; P.draw(); break; }
      case 'add': { const r = rows[+d.v]; add(r.food, r.sv, r.q); break; }
      case 'many': P.many = P.many ? null : new Map(); panel(); break;
      case 'tick': { const r = rows[+d.v], key = FC.foodKey(r.food); if (!P.many.delete(key)) P.many.set(key, { food: r.food, sv: r.sv, q: r.q }); P.draw(); swap($('#fd-many'), manyHtml()); break; }
      case 'addmany': {
        const list = [...P.many.values()], m = meal(); P.many = null;
        if (page === 'recipes') { list.forEach(x => R.items.push({ food: FC.compactFood(x.food), sv: x.sv, q: x.q })); render(); panel(); break; }
        const ids = list.map(x => store.addEntry(k, { meal: m, food: x.food, sv: x.sv, q: x.q })); panel(); toast(`${ids.length} added to ${mealName(m).toLowerCase()}`, undoAll(ids.map(i => [k, i]))); break;
      }
      case 'fix': { const r = rows[+d.v], f = r.food; openCreate({ id: f.src === 'mine' ? f.id : null, name: f.name, brand: f.brand, sv: FC.servingLabel(f, r.sv), n: FC.nutrition(f, r.sv, 1), code: f.code }); break; }
      case 'create': { const q = P.q.trim(), code = /^\d{8,14}$/.test(q); openCreate({ name: code || P.chain ? '' : q, brand: P.chain ? P.chain.chain.name : '', code: code ? q : '' }); break; }
      // recipes
      case 'recnew': R = blank(); render(); $('[data-c="rname"]').focus(); break;
      case 'recopen': openRecipe(store.foods[d.v]); render(); break;
      case 'recdel': R.items.splice(+d.v, 1); R.slot = null; render(); break;
      case 'recfind': R.slot = +d.v; P.mode = 'search'; P.chain = null; P.open = null; P.sel = 0; P.q = FC.parseIngredient(R.items[+d.v].line).name; render(); $('#fd-panel')._html = null; panel(); focusSearch(); break;
      case 'askopen': { const r = store.asks[d.v]; if (r && r.recipe) { store.dropAsk(d.v); await FC.loadMore(); openDraft(r.recipe); } break; }
      case 'recsave': saveRecipe(); break;
      case 'recsavelog': { const f = saveRecipe(); if (f) { const m = meal(), id = store.addEntry(k, { meal: m, food: f }); toast(`Saved, and one portion added to ${mealName(m).toLowerCase()}`, () => store.removeEntry(k, id)); } break; }
      case 'recdelall': { const f = store.foods[R.id]; if (f) { store.deleteFood(f.id); toast(`${f.name} deleted`, () => { store.saveFood(f); }); } R = blank(); render(); break; }
    }
  }
  const openRecipe = (f) => { R = { ...blank(), id: f.id, name: f.name, portions: f.portions || 1, items: JSON.parse(JSON.stringify(f.items || [])), ...(f.url ? { url: f.url } : {}), ...(f.site ? { site: { ...f.site } } : {}), useSite: !!f.useSite }; };

  // Fields. `live` = while typing, otherwise when the value is settled.
  function field(el, live) {
    if (el.dataset.pf) { plan.input(el.dataset.pf, el.value, !live); return; }
    const c = el.dataset.c, v = el.value, n = () => FC.num(String(v).replace(',', '.')), k = day();
    if (live) {
      if (c === 'q') { if (P.q === v) return; P.q = v; P.sel = 0; P.open = null; P.show = 80; results(); }
      else if (c === 'oq' && P.open) { P.open.q = n(); P.draw(); }
      else if (c === 'xq') { if (P.xq !== v) { P.xq = v; panel(); } }
      else if (c === 'rname') { R.name = v; el.classList.remove('bad'); }
      else if (/^fg-[pcf]$/.test(el.id)) macroSum();
      return;
    }
    if (c === 'qty') { const e = (store.day(k).entries || {})[el.dataset.id]; if (e && n() > 0) { if (n() !== e.q) store.updateEntry(k, el.dataset.id, { q: n() }); } else if (e) el.value = e.q; }
    else if (c === 'sv') { const e = store.day(k).entries[el.dataset.id]; store.updateEntry(k, el.dataset.id, { sv: +v, q: FC.defaultQty(e.food, +v) }); const i = $(`[data-k="q${el.dataset.id}"]`); if (i) i.value = FC.defaultQty(e.food, +v); }
    else if (c === 'date') { if (v) { date = v === FC.dayKey() ? null : v; P.meal = null; store.loadFrom(FC.addDays(v, -7)); render(); panel(); } }
    else if (c === 'weight') { if (n() !== FC.num(store.weights[k])) store.setWeight(k, n()); }
    else if (c === 'src' || c === 'sort' || c === 'cat') { P[c] = v; P.open = null; P.show = 80; results(); }
    else if (c === 'os' && P.open) { const r = rows.find(x => x.key === P.open.key); P.open.sv = +v; P.open.q = FC.defaultQty(r.food, +v); P.draw(); }
    else if (c === 'rportions') { R.portions = Math.max(0.25, n() || 1); render(); }
    else if (c === 'rq') { const i = R.items[+el.dataset.id]; if (n() > 0) { i.q = n(); delete i.rough; } render(); }
    else if (c === 'rsite') { R.useSite = el.checked; render(); }
    else if (c === 'xa' || c === 'xk') { const x = (store.day(k).exercise || {})[el.dataset.id], q = Math.max(0, Math.round(n())); if (!x || (c === 'xa' ? q === x.amount : q === x.kcal || !q)) { if (x && c === 'xk') el.value = x.kcal; return; } store.updateExercise(k, el.dataset.id, c === 'xk' ? { kcal: q } : { amount: q, ...(x.met && q ? { kcal: FC.exerciseKcal(x, q, kg()) } : {}) }); }
    else if (c === 'excount') store.setPref('exCount', el.checked);
    else if (c === 'faststart') { const s = new Date(v), f = store.prefs.fast; if (f && +s && +s <= Date.now() && Date.now() - s < 72 * 36e5) store.startFast(f.hours, s); else panel(); }
    else if (c === 'remind' || c === 'remindat') { const id = el.dataset.id, on = c === 'remind' ? el.checked : !!FC.getReminder(alarms(), id); if (c === 'remind' || on) saveReminder(id, on, c === 'remindat' ? v : $('#fm-' + id).value); }
    else if (c === 'rs') { const i = R.items[+el.dataset.id]; i.sv = +v; i.q = FC.defaultQty(i.food, +v); render(); }
  }
  function bind() {
    root.addEventListener('click', (e) => { const p = store && e.target.closest('[data-p]'); if (p && p.dataset.p) { plan.tap(p.dataset); return; } const b = e.target.closest('[data-a]'); if (b && store) act(b.dataset.a, b.dataset, b); });
    root.addEventListener('input', (e) => { if (store) field(e.target, true); });
    root.addEventListener('change', (e) => { if (store) field(e.target, false); });
    root.addEventListener('submit', (e) => {
      e.preventDefault(); if (!store) return;
      const form = e.target.dataset.form;
      if (form === 'create') submitCreate(e.submitter ? e.submitter.dataset.v : 'save');
      else if (form === 'import') importRecipe();
      else if (form === 'nut') { store.setNutGoal(P.nut, $('#fn-goal').value.trim().replace(',', '.')); toast('Goal saved'); }
      else if (form === 'exercise') { const kcal = Math.round(FC.num($('#xo-kcal').value)); if (!(kcal > 0)) { $('#xo-kcal').focus(); return; } const k = day(), id = store.addExercise(k, { name: $('#xo-name').value.trim() || 'Workout', kcal }); $('#xo-name').value = ''; $('#xo-kcal').value = ''; toast('Exercise added', () => store.removeExercise(k, id)); }
      else {
        const g = {}; for (const k of Object.keys(FC.DEFAULT_GOALS)) g[k] = FC.num($('#fg-' + k).value);
        if (!(g.kcal >= 500)) { $('#fg-kcal').focus(); return; }
        const gw = FC.num($('#fg-goalw').value.replace(',', '.'));
        store.setGoals(g); if (gw !== FC.num(store.prefs.goalWeight)) store.setPref('goalWeight', gw > 0 ? FC.r1(gw) : null);
        store.setWeightUnit($('#fg-unit').value); if ($('#fg-ex').checked !== store.goals.ex) store.setPref('exCount', $('#fg-ex').checked);
        for (const k of FC.NUT_GROUPS.flatMap(x => x[1])) { const v = $('#fn-' + k).value.trim().replace(',', '.'), own = (store.profile.nut || {})[k]; if (v !== (own == null ? '' : String(own))) store.setNutGoal(k, v); }
        P.mode = home(); panel(); toast('Goals saved');
      }
    });
    root.addEventListener('keydown', (e) => {
      const c = e.target.dataset && e.target.dataset.c;
      if (c === 'q') {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); P.sel = Math.max(0, Math.min(rows.length - 1, P.sel + (e.key === 'ArrowDown' ? 1 : -1))); P.draw(); const s = $('.fd-item.sel'); if (s) s.scrollIntoView({ block: 'nearest' }); }
        else if (e.key === 'Enter' && P.q.trim() && rows[P.sel]) { const r = rows[P.sel]; if (P.many) act('tick', { v: P.sel }); else add(r.food, r.sv, r.q); e.target.select(); }
        else if (e.key === 'Escape' && P.q) act('clear', {});
      } else if (e.key === 'Enter' && c === 'oq') { const r = rows.find(x => P.open && x.key === P.open.key); if (r) { add(r.food, r.sv, r.q); focusSearch(); } }
      else if (e.key === 'Enter' && e.target.tagName === 'INPUT' && c) e.target.blur();
      else if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'fr-in' && /^\s*(https?:\/\/|www\.)\S+\s*$/i.test(e.target.value)) { e.preventDefault(); importRecipe(); }
    });
    // Drag food between meals and days.
    const clear = () => root.querySelectorAll('.fd-drop').forEach(x => x.classList.remove('fd-drop'));
    root.addEventListener('dragstart', (e) => { const el = e.target.closest && e.target.closest('[data-drag]'); if (!el) return; const [k, id] = el.dataset.drag.split('|'); drag = { k, id }; e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/plain', el.innerText.split('\n')[0]); });
    root.addEventListener('dragover', (e) => { const el = drag && e.target.closest('[data-drop]'); if (!el) return; e.preventDefault(); e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move'; if (!el.classList.contains('fd-drop')) { clear(); el.classList.add('fd-drop'); } });
    root.addEventListener('drop', (e) => { const el = drag && e.target.closest('[data-drop]'); if (!el) return; e.preventDefault(); const d = drag, [k, m] = el.dataset.drop.split('|'); drag = null; clear(); move(d.k, d.id, k, m, e.ctrlKey); render(); });
    root.addEventListener('dragend', () => { drag = null; clear(); render(); });
    // Chart numbers, by mouse or keyboard.
    const tip = (el, x, y) => { const t = $('#fd-tip'); if (!el) { t.classList.remove('show'); return; } t.textContent = el.dataset.tip; t.classList.add('show'); const w = t.offsetWidth; t.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px'; t.style.top = Math.max(8, y - t.offsetHeight - 14) + 'px'; };
    root.addEventListener('mousemove', (e) => tip(e.target.closest('[data-tip]'), e.clientX, e.clientY));
    root.addEventListener('mouseleave', () => tip(null));
    root.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el && el.matches(':focus-visible')) { const b = el.getBoundingClientRect(); tip(el, b.left + b.width / 2, b.top); } });
    // A redraw can swallow the browser's own "change", so settle a typed number on the way out too.
    root.addEventListener('focusout', (e) => { tip(null); const el = e.target; if (!swapping && store && /^(qty|weight|rq|rportions|xa|xk)$/.test(el.dataset.c || '') && el.value !== el.defaultValue) field(el, false); });
  }

  const search = () => { if (page !== 'log' && page !== 'recipes') go('log'); if (P.mode !== 'search') { P.mode = 'search'; panel(); } focusSearch(); };

  return { activate, search };
})();
