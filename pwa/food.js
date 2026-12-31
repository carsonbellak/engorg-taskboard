// Food tab (PWA). The logic, lookups, sync and barcode reader are in food-core.js (shared verbatim
// with the desktop, whose screens are renderer/food.js). This file is the phone's day page, search
// and sheet machinery; food-pages.js has the other pages (Progress, Nutrition, Recipes, exercise,
// fasting, reminders). Both load before app.js; it uses app.js globals (db, auth, render, closeOverlay…) when called.

const FC = FoodCore;
let foodStore = null;
let foodDate = null;              // null = today, so the page rolls over at midnight by itself
let foodSheet = { stack: [] };    // the open sheet: a stack of pages, the last one showing

const foodEsc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const foodInt = (v) => Math.round(v || 0).toLocaleString();
const foodDay = () => foodDate || FC.dayKey();
const foodMealName = (m) => (FC.MEALS.find(x => x[0] === m) || FC.MEALS[3])[1];
const FOOD_SRC = { usda: 'USDA', off: 'Open Food Facts', on: 'OpenNutrition', mine: 'Your food', recipe: 'Your recipe' };
// OpenNutrition's licence asks for this link on every screen that shows its numbers.
const foodOpenLink = `<a href="${FC.MORE_URL}" target="_blank" rel="noopener">OpenNutrition</a>`;
const foodCredit = () => `<p class="food-credit">Food data: ${foodOpenLink} (ODbL), USDA FoodData Central, <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a> and NYC Health MenuStat (${FC.MENU_YEAR}).</p>`;
const foodIcon = {
  search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>',
  scan: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 8V6a2 2 0 0 1 2-2h2M17 4h2a2 2 0 0 1 2 2v2M21 16v2a2 2 0 0 1-2 2h-2M7 20H5a2 2 0 0 1-2-2v-2M7 8.5v7M10.5 8.5v7M13.5 8.5v7M17 8.5v7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  cal: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5.5" width="16" height="15" rx="3"/><path d="M4 10.5h16M8.5 3v4M15.5 3v4"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>',
  goal: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/></svg>',
};

// ===================== START / SYNC =====================
// The big list (2025 menus, more everyday foods) comes in when Food is first opened, not at launch.
FC.setMoreLoader(() => new Promise((ok, no) => {
  let left = 2; // the dishes, then the menus: either one alone is still useful
  for (const src of ['food-dishes.js', 'food-more.js']) { const s = document.createElement('script'); s.src = src; s.onload = () => { if (!--left) ok(); }; s.onerror = () => { if (src === 'food-more.js') no(); else if (!--left) ok(); }; document.head.appendChild(s); }
}));
function startFood(uid) {
  const KEY = 'engorg_food_' + uid;
  // Whole restaurant menus are kept in their own cache so they open at once, signal or not.
  if ('caches' in window) FC.setMenuCache({
    get: async (k) => { const r = await (await caches.open('engorg-food-menus')).match('/__food/' + k); return r ? r.json() : null; },
    set: async (k, v) => (await caches.open('engorg-food-menus')).put('/__food/' + k, new Response(JSON.stringify(v))),
  });
  const store = foodStore = new FC.Store({
    source: 'pwa', keepDays: 45,
    local: { load: () => JSON.parse(localStorage.getItem(KEY) || 'null'), save: (o) => localStorage.setItem(KEY, JSON.stringify(o)) },
  });
  let queued = false;
  store.onChange(() => {
    if (queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; if (foodStore !== store) return; const a = document.activeElement; if (currentView === 'food' && !(a && a.dataset && a.dataset.pf && !a.closest('.food-sheet'))) render(); foodPlan.plateNews(); foodAskCheck(); foodTidySoon(); foodPlan.weekly(); });
  });
  const tick = setInterval(foodFastTick, 30000);
  store.connect({ db, uid, FieldValue: firebase.firestore.FieldValue });
  store.init();
  return () => { clearInterval(tick); store.disconnect(); if (foodStore === store) foodStore = null; };
}
// Coming back the next morning should show the new day.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { foodScanStop(); return; }
  if (typeof currentView !== 'undefined' && currentView === 'food') { if (foodDate && foodDate < FC.dayKey()) foodDate = null; render(); }
  if (foodStore) foodTidySoon();
});

// ===================== THE DAY =====================
const foodDayRow = (date) => `<div class="food-dayrow">
      <label class="food-daylabel">${foodEsc(FC.dayLabel(date))}${foodIcon.cal}<input type="date" value="${date}" aria-label="Pick a day" onchange="foodPickDay(this.value)"></label>
      <button class="food-round" data-f="day" data-n="-1" aria-label="Previous day">${foodIcon.back}</button>
      <button class="food-round" data-f="day" data-n="1" aria-label="Next day">${foodIcon.next}</button>
    </div>`;
// The smart screens (food-plan.js) and what they need from this app.
const foodPlan = FoodPlan({
  store: () => foodStore, date: () => foodDay(), due: () => FoodPlan.dueCounts(typeof data === 'undefined' ? [] : data.tasks),
  toast: (m, u) => foodToast(m, u), redraw: () => render(), repaint: (top) => { if (foodPage() && foodPage().type === 'smart') (top ? foodPaint : foodRepaint)(); },
  open: (v) => { if (v === 'goals') { foodOpen({ type: 'goals' }); return; } foodOpen({ type: 'smart', v }); if (v === 'say') { const t = document.getElementById('fp-say'); if (t) t.focus({ preventScroll: true }); } },
  close: () => foodClose(), search: (q, meal) => foodOpen({ type: 'add', meal, q }),
  healthUrl: async () => { const t = await getApiToken(); return t ? `${location.origin}/api/logHealth?token=${t}&steps=&kcal=&weight=` : null; },
  copy: async (t) => { try { await navigator.clipboard.writeText(t); foodToast('Link copied'); } catch (e) { foodToast('Copying didn\'t work. Try again.'); } },
});
const foodSmartHtml = (p, head) => { const h = head(foodPlan.TITLES[p.v]), b = foodPlan.sheet(p.v); return p.v === 'big' ? h + b : `<div class="food-top">${h}</div><div class="food-scroll">${b}${p.v === 'eat' || p.v === 'say' || p.v === 'plate' ? foodCredit() : ''}</div>`; };
const foodTyped = (ev) => { const t = ev.target; if (t.dataset && t.dataset.pf && foodStore) foodPlan.input(t.dataset.pf, t.value, ev.type === 'change'); };
const foodWrap = (html) => `<div class="food" onclick="foodTap(event)" oninput="foodTyped(event)" onchange="foodTyped(event)">${foodTabs()}${html}${foodCredit()}</div>`;
function renderFood() {
  FC.loadMore(); // so the menus are there before the first search
  if (!foodStore) return '<div class="loading">Loading…</div>';
  if (foodTab !== 'day') return foodWrap(foodPageHtml());
  const st = foodStore, date = foodDay(), day = st.day(date), g = st.goalsOn(date), t = FC.dayTotal(day), today = FC.dayKey(), room = FC.budget(day, g), moved = room - g.kcal;
  const left = room - t.kcal, over = left < 0, C = 2 * Math.PI * 52, part = Math.min(1, t.kcal / (room || 1));
  const macro = (k, name) => {
    const pct = Math.min(100, t[k] / (g[k] || 1) * 100);
    return `<span class="food-macro"><span class="food-macro-top"><span class="food-dot food-${k}"></span><span>${name}</span><b>${foodInt(t[k])}<i> / ${foodInt(g[k])} g</i></b></span>
      <span class="food-bar food-${k}" role="img" aria-label="${name}: ${foodInt(t[k])} of ${foodInt(g[k])} grams"><span style="width:${pct}%"></span></span></span>`;
  };
  const meal = date === today ? FC.mealForTime() : null;
  const usual = FC.usualFoods(st.days, meal, date, 10);
  const inMore = typeof navOverflowIds !== 'undefined' && navOverflowIds.includes('food') && !localStorage.getItem('engorg_food_nopin');

  return foodWrap(`${foodDayRow(date)}
    ${foodWeek(st, date, st.goals)}

    <section class="food-hero">
      <button class="food-ring${over ? ' over' : ''}" data-f="goals" aria-label="${foodInt(Math.abs(left))} kcal ${over ? 'over' : 'left'}. Change your goals">
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="food-ring-bg" cx="60" cy="60" r="52"/><circle class="food-ring-fg" cx="60" cy="60" r="52" stroke-dasharray="${C * part} ${C}" ${part ? '' : 'style="opacity:0"'}/></svg>
        <span class="food-ring-num"><b>${foodInt(Math.abs(left))}</b><span>kcal ${over ? 'over' : 'left'}</span></span>
      </button>
      <button class="food-macros" data-f="tab" data-v="nutrition" aria-label="All nutrients">${macro('p', 'Protein')}${macro('c', 'Carbs')}${macro('f', 'Fat')}</button>
      <p class="food-eaten">${foodInt(t.kcal)} of ${foodInt(room)} kcal eaten${moved ? ` (${foodInt(moved)} earned by exercise)` : ''}</p>
    </section>
    ${foodPlan.saveNote()}
    ${foodPlan.dayCard()}
    ${foodPlan.plateCard()}
    ${st.hasGoals ? '' : `<button class="food-nudge" data-f="tab" data-v="plan"><span><b>Set your daily goal</b>2,000 kcal is only a placeholder.</span>${foodIcon.next}</button>`}
    ${inMore ? `<div class="food-nudge"><span><b>Keep Food in the bottom bar?</b>It's under More right now.</span><button class="food-pill" data-f="pin">Pin it</button><button class="food-x" data-f="nopin" aria-label="Not now">&times;</button></div>` : ''}

    <div class="food-find">
      <button class="food-searchbtn" data-f="add">${foodIcon.search}<span>Food or restaurant</span></button>
      <button class="food-scanbtn soft" data-p="open" data-v="say" aria-label="Say or type what you ate">${foodIcon.mic}</button>
      <button class="food-scanbtn" data-f="scan" aria-label="Scan a barcode">${foodIcon.scan}</button>
    </div>
    ${usual.length ? `<div class="food-chips no-sheet-drag" aria-label="One tap${meal ? ` for ${foodMealName(meal).toLowerCase()}` : ''}">${usual.map((u, i) => `<button class="food-chip" data-f="usual" data-i="${i}"><span>${foodEsc(u.food.name)}</span><small>+ ${foodInt(u.n.kcal)} kcal</small></button>`).join('')}</div>` : ''}

    <section class="food-card food-list">${FC.MEALS.map(([m, name]) => foodMealRow(date, day, m, name)).join('')}${foodExerciseRow(st, day)}</section>

    <div class="food-pair">
      <div class="food-card food-mini">
        <span class="food-mini-title">Water</span><b>${foodInt(day.water)}<i> / ${foodInt(g.water)} oz</i></b>
        <div class="food-mini-row"><button class="food-round" data-f="water" data-n="-8" aria-label="Remove 8 ounces">&minus;</button><button class="food-pill" data-f="water" data-n="8">+ 8 oz</button></div>
      </div>
      <button class="food-card food-mini" data-f="weight">
        <span class="food-mini-title">Weight</span>${foodWeightText(st)}
      </button>
      ${foodFastTile(st)}${foodRemindTile()}
    </div>`);
}
// One line a meal. Tapping it opens the meal, with every food in it.
const foodLine = (name, sub, kcal, open, add, label) => `<div class="food-line"><button class="food-line-main" ${open}><span class="food-row-main"><b>${name}</b>${sub}</span>${kcal ? `<span class="food-row-kcal">${foodInt(kcal)}</span>` : ''}</button><button class="food-round food-addbtn" ${add} aria-label="${label}">${foodIcon.plus}</button></div>`;
function foodMealRow(date, day, m, name) {
  const list = FC.dayEntries(day, m), before = list.length ? [] : FC.dayEntries(foodStore.day(FC.addDays(date, -1)), m);
  const add = `data-f="add" data-m="${m}"`, sub = (t, cls = '') => `<span class="food-row-sub${cls}">${t}</span>`;
  if (list.length) return foodLine(name, sub(foodEsc(list.map(e => e.food.name).join(', '))), FC.dayTotal(day, m).kcal, `data-f="meal" data-m="${m}"`, add, `Add to ${name}`);
  if (before.length) return foodLine(name, sub(`Same as ${date === FC.dayKey() ? 'yesterday' : 'the day before'}, ${foodInt(FC.sum(before.map(e => e.n)).kcal)} kcal`, ' again'), 0, `data-f="again" data-m="${m}"`, add, `Add to ${name}`);
  return foodLine(name, '', 0, add, add, `Add to ${name}`);
}
function foodWeightText(st) {
  const k = Object.keys(st.weights).sort().pop(), unit = st.prefs.weightUnit || 'lb';
  return k ? `<b>${st.weights[k]}<i> ${unit}</i></b><small>${foodEsc(FC.dayLabel(k))}</small>` : '<b class="food-muted">Tap to add</b>';
}
// The week around the shown day: a small bar a day, and a way to get there.
function foodWeek(st, date, g) {
  const end = date > FC.addDays(FC.dayKey(), -7) && date <= FC.dayKey() ? FC.dayKey() : date, s = FC.rangeStats(st.days, FC.addDays(end, -6), end, g);
  return `<div class="food-weekbars" role="group" aria-label="This week">${s.list.map(d => { const part = d.t ? d.t.kcal / (d.goal || 1) : 0;
    return `<button data-f="goto" data-d="${d.date}" class="${d.date === date ? 'on' : ''}${part > 1.1 ? ' over' : ''}" aria-label="${foodEsc(FC.dayLabel(d.date))}: ${d.t ? foodInt(d.t.kcal) + ' kcal' : 'nothing logged'}"><small>${FC.keyDate(d.date).toLocaleDateString(undefined, { weekday: 'narrow' })}</small><span class="food-weekcol"><span style="height:${Math.min(100, part * 100)}%"></span></span></button>`; }).join('')}</div>`;
}
function foodPickDay(v) { if (v) foodGoTo(v); }
function foodGoTo(k) {
  foodDate = k === FC.dayKey() ? null : k;
  if (foodStore) foodStore.loadFrom(FC.addDays(k, -7));
  render();
}

function foodTap(ev) {
  const s = foodStore && ev.target.closest('[data-p]'); if (s && s.dataset.p) { foodPlan.tap(s.dataset); return; }
  const b = ev.target.closest('[data-f]'); if (!b || !foodStore) return;
  const st = foodStore, date = foodDay(), d = b.dataset;
  switch (d.f) {
    case 'day': foodGoTo(FC.addDays(date, +d.n)); break;
    case 'goto': foodGoTo(d.d); break;
    case 'add': openFoodAdd(d.m); break;
    case 'scan': foodScanOpen(); break;
    case 'goals': foodOpen({ type: 'goals' }); break;
    case 'weight': foodOpen({ type: 'weight' }); break;
    case 'meal': foodOpen({ type: 'meal', meal: d.m }); break;
    case 'water': st.setWater(date, (st.day(date).water || 0) + +d.n); break;
    case 'again': {
      const ids = st.copyMeal(FC.addDays(date, -1), d.m, date);
      foodToast(`${ids.length} added to ${foodMealName(d.m).toLowerCase()}`, () => ids.forEach(id => st.removeEntry(date, id))); break;
    }
    case 'usual': {
      const meal = date === FC.dayKey() ? FC.mealForTime() : null, u = FC.usualFoods(st.days, meal, date, 10)[+d.i];
      if (u) foodLog(u.food, u.sv, u.q, meal || u.meal); break;
    }
    case 'entry': { const e = (st.day(date).entries || {})[d.id]; if (e) foodOpen({ type: 'detail', food: e.food, sv: e.sv, q: e.q, meal: e.meal, entry: d.id }); break; }
    case 'pin': {
      const ids = orderedNavIds().filter(id => id !== 'food'), hidden = new Set(pwaSettings.navHidden || []);
      let at = 0, shown = 0; while (at < ids.length && shown < 3) { if (!hidden.has(ids[at])) shown++; at++; }
      ids.splice(at, 0, 'food'); savePwaSettings({ navOrder: ids }); render(); break;
    }
    case 'nopin': localStorage.setItem('engorg_food_nopin', '1'); render(); break;
    default: foodPagesTap(d);
  }
}
// The round + button: a new recipe on the Recipes page, food everywhere else.
function foodFab() { if (foodTab === 'recipes') foodOpen(foodNewRecipe()); else openFoodAdd(); }
function foodLog(food, sv, q, meal, quiet) {
  const st = foodStore, date = foodDay(), id = st.addEntry(date, { meal, food, sv, q });
  const n = FC.nutrition(food, sv, q);
  foodSheet.added = (foodSheet.added || []).concat({ id, kcal: n.kcal });
  if (!quiet) foodToast(`${food.name} · ${foodInt(n.kcal)} kcal`, () => { st.removeEntry(date, id); foodSheet.added = (foodSheet.added || []).filter(a => a.id !== id); foodAddedBar(); });
  return id;
}
// What the search, menus and scanner do with a food: log it, or put it in the recipe being edited.
function foodPut(food, sv, q, meal, quiet) {
  const into = foodInto(); if (!into) return foodLog(food, sv, q, meal, quiet);
  const at = foodSheet.stack.find(x => x.slot != null), f = FC.compactFood(food);
  if (at) { into.r.items[at.slot] = { food: f, sv, q, line: into.r.items[at.slot].line }; foodSheet.stack.length = foodSheet.stack.indexOf(into) + 1; foodPaint(); return null; }
  into.r.items.push({ food: f, sv, q }); (into.fresh = into.fresh || []).push({ kcal: FC.nutrition(f, sv, q).kcal });
  if (!quiet) foodToast(`${food.name} is in the recipe`);
  return null;
}
// After adding from a sheet on top: back to the recipe's search, or everything closed.
function foodReturn() {
  const into = foodInto(); if (!into) { foodClose(); return; }
  while (foodPage() !== into && foodPage().type !== 'add') foodSheet.stack.pop();
  foodPaint();
}
let _foodToastT = null;
function foodToast(msg, undo) {
  let el = document.getElementById('food-toast');
  if (!el) { el = document.createElement('div'); el.id = 'food-toast'; el.className = 'food-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<span>${foodEsc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`;
  if (undo) el.querySelector('button').onclick = () => { undo(); el.classList.remove('show'); };
  el.classList.add('show');
  clearTimeout(_foodToastT); _foodToastT = setTimeout(() => el.classList.remove('show'), 4500);
}

// ===================== THE SHEET =====================
const foodPage = () => foodSheet.stack[foodSheet.stack.length - 1];
function foodOpen(page) {
  const ov = document.getElementById('food-overlay'), fresh = ov.classList.contains('hidden');
  if (ov.classList.contains('closing')) { setTimeout(() => foodOpen(page), 280); return; } // still sliding away
  if (fresh) foodSheet = { stack: [], added: [] };
  foodSheet.stack.push(page);
  foodPaint();
  if (fresh) ov.classList.remove('hidden');
}
function foodBack() {
  foodSheet.stack.pop();
  if (foodSheet.stack.length) foodPaint(); else foodClose();
}
function foodClose() { if (document.activeElement) document.activeElement.blur(); closeOverlay('food-overlay'); }
document.addEventListener('DOMContentLoaded', () => {
  const ov = document.getElementById('food-overlay');
  ov.addEventListener('click', (e) => { if (e.target === ov) foodClose(); else foodSheetTap(e); });
  ov.addEventListener('input', foodSheetInput);
  ov.addEventListener('change', foodSheetInput);
  // Scrolling the results puts the keyboard away, like in any iPhone app.
  ov.addEventListener('touchmove', (e) => { const a = document.activeElement; if (a && /^food-(q|cq|mq|xq)$/.test(a.id) && e.target.closest('.food-scroll')) a.blur(); }, { passive: true });
});

function openFoodAdd(meal) {
  FC.loadMore();
  foodOpen({ type: 'add', meal: meal || (foodDay() === FC.dayKey() ? FC.mealForTime() : 'breakfast'), q: '' });
  // Focus inside the tap, or iOS won't bring the keyboard up.
  const i = document.getElementById('food-q'); if (i) i.focus({ preventScroll: true });
}

function foodPaint() {
  const el = document.getElementById('food-sheet'), p = foodPage(); if (!p) return;
  el.className = 'overlay-sheet food-sheet' + (['weight', 'meal', 'savedmeal'].includes(p.type) || p.v === 'big' ? ' small' : '');
  const back = foodSheet.stack.length > 1;
  const head = (title, extra = '') => `<div class="food-shead"><button class="food-round" data-s="${back ? 'back' : 'close'}" aria-label="${back ? 'Back' : 'Close'}">${back ? foodIcon.back : '&times;'}</button><h2>${foodEsc(title)}</h2>${extra || '<span class="food-round-space"></span>'}</div>`;
  el.innerHTML = { add: foodAddHtml, chains: foodChainsHtml, menu: foodMenuHtml, detail: foodDetailHtml, create: foodCreateHtml, goals: foodGoalsHtml, weight: foodWeightHtml, meal: foodMealHtml, nut: foodNutHtml, recipe: foodRecipeHtml, import: foodImportHtml, savedmeal: foodSavedMealHtml, exercise: foodExerciseHtml, exone: foodExOneHtml, fast: foodFastHtml, remind: foodRemindHtml, smart: foodSmartHtml, wait: (p, h) => h('Looking it up') + '<div class="food-scroll"><div class="food-empty">Checking barcode ' + foodEsc(p.code) + '…</div></div>' }[p.type](p, head);
  if (p.type === 'add') foodResults();
  if (p.type === 'menu') foodMenuLoad(p);
  foodAddedBar();
}
const foodMealPick = (cur) => `<div class="food-seg" role="group" aria-label="Meal">${FC.MEALS.map(([m, n]) => `<button data-s="setmeal" data-m="${m}" class="${m === cur ? 'on' : ''}" aria-pressed="${m === cur}">${n}</button>`).join('')}</div>`;

// ---- search
function foodAddHtml(p) {
  return `<div class="food-top"><div class="food-shead"><div class="food-field">${foodIcon.search}<input id="food-q" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Food or restaurant" value="${foodEsc(p.q)}"><button data-s="clear" class="food-x" aria-label="Clear" ${p.q ? '' : 'hidden'}>&times;</button></div>
      <button class="food-scanbtn" data-s="scan" aria-label="Scan a barcode">${foodIcon.scan}</button>${foodInto() ? '<button class="food-x" data-s="back" aria-label="Back to the recipe">&times;</button>' : ''}</div>${foodInto() ? '' : `<div class="food-segrow">${foodMealPick(p.meal)}${foodSelBtn()}</div>`}</div>
    <div class="food-scroll" id="food-results"></div><div class="food-added" id="food-added" hidden></div>`;
}
let _foodRows = [];   // what's on screen, so a tap can find its food
const foodOld = (f) => (f.src === 'menu' && f.yr === FC.MENU_YEAR ? `${FC.MENU_YEAR} menu` : '');
// "Select": ticks stay across searches and menus, then everything goes in at once.
const foodSelBtn = () => `<button class="food-pill food-selbtn${foodSheet.sel ? ' on' : ''}" data-s="sel" aria-pressed="${!!foodSheet.sel}">${foodSheet.sel ? 'Cancel' : 'Select'}</button>`;
const foodPicked = (food) => !!(foodSheet.sel && foodSheet.sel.has(FC.foodKey(food)));
function foodRow(food, sv = 0, q = null) {
  if (q == null) q = FC.defaultQty(food, sv);
  const i = _foodRows.push({ food, sv, q }) - 1, n = FC.nutrition(food, sv, q);
  const sub = [food.brand, FC.qtyText(food, sv, q), foodOld(food)].filter(Boolean).join(' · ');
  if (foodSheet.sel) return `<button class="food-res food-tick${foodPicked(food) ? ' on' : ''}" data-s="tick" data-i="${i}" aria-pressed="${foodPicked(food)}"><span class="food-res-main"><span class="food-row-name">${foodEsc(food.name)}</span><span class="food-row-sub">${foodEsc(sub)}</span></span><span class="food-row-kcal">${foodInt(n.kcal)}</span><i aria-hidden="true"></i></button>`;
  return `<div class="food-res"><button class="food-res-main" data-s="pick" data-i="${i}"><span class="food-row-name">${foodEsc(food.name)}</span><span class="food-row-sub">${foodEsc(sub)}</span></button>
    <span class="food-row-kcal">${food.approx ? '~' : ''}${foodInt(n.kcal)}</span><button class="food-round food-addbtn" data-s="quick" data-i="${i}" aria-label="Add ${foodEsc(food.name)}">${foodIcon.plus}</button></div>`;
}
const foodSection = (title, rows, right = '') => rows ? `<div class="food-sec"><div class="food-label">${title}${right}</div>${rows}</div>` : '';
const foodChainTile = (c) => `<button class="food-tile" data-s="chain" data-c="${foodEsc(c.db)}"><span>${foodEsc(c.name)}</span>${foodIcon.next}</button>`;

let _foodSeq = 0, _foodTimer = null;
function foodResults() {
  const p = foodPage(), box = document.getElementById('food-results'); if (!p || p.type !== 'add' || !box) return;
  const st = foodStore, q = p.q.trim(), seq = ++_foodSeq;
  clearTimeout(_foodTimer);
  if (!q) {
    _foodRows = [];
    const usual = FC.usualFoods(st.days, p.meal, foodDay(), 12), meals = Object.values(st.meals), mine = FC.usedChains(st.days).slice(0, 4);
    const own = Object.values(st.foods).slice(-8).reverse();
    box.innerHTML = foodSection('Usual', usual.map(u => foodRow(u.food, u.sv, u.q)).join(''))
      + foodSection('Saved meals', meals.map(m => `<div class="food-res"><button class="food-res-main" data-s="logmeal" data-id="${m.id}"><span class="food-row-name">${foodEsc(m.name)}</span><span class="food-row-sub">${m.items.length} item${m.items.length === 1 ? '' : 's'}</span></button><span class="food-row-kcal">${foodInt(FC.sum(m.items.map(i => FC.nutrition(i.food, i.sv, i.q))).kcal)}</span><button class="food-round food-addbtn" data-s="logmeal" data-id="${m.id}" aria-label="Add ${foodEsc(m.name)}">${foodIcon.plus}</button></div>`).join(''))
      + foodSection('Restaurants', mine.map(foodChainTile).join('') + `<button class="food-tile" data-s="chains"><span>All ${FC.CHAINS.length} restaurants</span>${foodIcon.next}</button>`)
      + foodSection('Your foods and recipes', own.map(f => foodRow(f)).join(''))
      + `<div class="food-sec food-two"><button class="btn-secondary" data-s="create" data-quick="1">Quick calories</button><button class="btn-secondary" data-s="create">New food</button></div>` + foodCredit();
    return;
  }
  const hit = FC.splitChain(q), paint = (remote) => {
    _foodRows = [];
    const chains = hit ? [hit.chain] : FC.findChains(q, 3);
    const mine = FC.searchMine(st.profile, st.days, q, 6), basic = FC.searchBasics(q, 8);
    const r = remote || {}, rest = hit && !hit.rest ? null : r.menus;
    const near = rest === undefined ? FC.searchFresh(q, 15) : rest; // the 2025 menus are already here
    const wait = (x) => (x === undefined ? '<div class="food-empty">Searching…</div>' : x === null ? '<div class="food-empty">No connection to this list right now.</div>' : '');
    const menuSec = hit && !hit.rest ? '' : foodSection('Restaurants', near && near.length ? near.map(f => foodRow(f)).join('') : wait(rest));
    const packSec = foodSection('Packaged', r.packs && r.packs.length ? r.packs.map(f => foodRow(f)).join('') : wait(r.packs));
    box.innerHTML = foodSection('Yours', mine.map(m => foodRow(m.food, m.sv, m.q)).join(''))
      + (chains.length ? `<div class="food-sec">${chains.map(foodChainTile).join('')}</div>` : '') + (hit ? menuSec : '')
      + foodSection('Everyday foods', basic.map(f => foodRow(f)).join('')) + (hit ? '' : menuSec) + packSec
      + `<div class="food-sec"><button class="btn-secondary-full" data-s="create">Can't find it? Add “${foodEsc(q)}”</button></div>` + foodCredit();
  };
  const remote = {};
  paint(remote);
  if (!FC.freshMenu(FC.CHAINS[1])) FC.loadMore().then(ok => { if (ok && seq === _foodSeq) paint(remote); });
  _foodTimer = setTimeout(() => {
    const got = (key, pr) => pr.then(v => v, () => null).then(v => { if (seq !== _foodSeq) return; remote[key] = v; const y = box.scrollTop; paint(remote); box.scrollTop = y; });
    if (!(hit && !hit.rest)) got('menus', FC.searchMenus(q, 15)); else FC.chainMenu(hit.chain).catch(() => {}); // warm it up
    got('packs', FC.searchPackaged(q, 12));
  }, 320);
}
function foodAddedBar() {
  const bar = document.getElementById('food-added'); if (!bar) return;
  const into = foodInto(), sel = foodSheet.sel && [...foodSheet.sel.values()], a = into ? into.fresh || [] : foodSheet.added || [];
  bar.hidden = sel ? !sel.length : !a.length;
  if (sel) bar.innerHTML = sel.length ? `<span><b>${sel.length} selected</b> ${foodInt(sel.reduce((s, x) => s + FC.nutrition(x.food, x.sv, x.q).kcal, 0))} kcal</span><button class="btn-primary" data-s="addsel">Add ${sel.length}</button>` : '';
  else bar.innerHTML = a.length ? `<span><b>${a.length} added</b> ${foodInt(a.reduce((s, x) => s + x.kcal, 0))} kcal</span><button class="btn-primary" data-s="${into ? 'torecipe' : 'close'}">Done</button>` : '';
}

// ---- restaurants
function foodChainsHtml(p, head) {
  const used = FC.usedChains(foodStore.days), q = (p.f || '').trim();
  const list = q ? FC.findChains(q, 40) : [...FC.CHAINS].sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="food-top">${head('Restaurants')}<div class="food-field">${foodIcon.search}<input id="food-cq" type="text" inputmode="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Find a restaurant" value="${foodEsc(p.f || '')}"></div></div>
    <div class="food-scroll" id="food-chainlist">${foodChainList(used, list, q)}</div>`;
}
const foodChainList = (used, list, q) => (!q && used.length ? foodSection('Your places', used.map(foodChainTile).join('')) : '')
  + (list.length ? foodSection(q ? 'Matches' : 'All', list.map(foodChainTile).join('')) : '<div class="food-empty">Not in the list. You can add one of its dishes yourself and it\'s saved for next time.</div><button class="btn-secondary-full" data-s="create">Add a dish</button>');
function foodMenuHtml(p, head) {
  return `<div class="food-top">${head(p.chain.name, foodInto() ? '' : foodSelBtn())}<div class="food-field">${foodIcon.search}<input id="food-mq" type="text" inputmode="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Search the menu" value="${foodEsc(p.f || '')}"></div>
      <div class="food-chips no-sheet-drag" id="food-cats"></div></div>
    <div class="food-scroll" id="food-menu"><div class="food-empty">Opening the menu…</div></div><div class="food-added" id="food-added" hidden></div>`;
}
async function foodMenuLoad(p) {
  try { p.items = p.items || await FC.chainMenu(p.chain); p.err = false; } catch (e) { p.err = true; }
  if (foodPage() === p) foodMenuPaint(p);
  if (p.err || p.older) return;
  // Dishes only the longer 2018 list has go underneath. No signal: the 2025 menu is enough.
  try { p.older = await FC.olderItems(p.chain); } catch (e) { return; }
  if (foodPage() !== p || !p.older.length) return;
  const box = document.getElementById('food-menu'), y = box ? box.scrollTop : 0;
  p.items = p.items.concat(p.older); foodMenuPaint(p); if (box) box.scrollTop = y;
}
function foodMenuPaint(p) {
  const box = document.getElementById('food-menu'), cats = document.getElementById('food-cats'); if (!box) return;
  if (p.err) { box.innerHTML = '<div class="food-empty">Couldn\'t load this menu. Check your connection and try again.</div><button class="btn-secondary-full" data-s="menuretry">Try again</button>'; return; }
  const all = [...new Set(p.items.map(f => f.cat))];
  cats.innerHTML = [''].concat(all).map(c => `<button class="food-chip small${(p.cat || '') === c ? ' on' : ''}" data-s="cat" data-c="${foodEsc(c)}">${c ? foodEsc(c) : 'All'}</button>`).join('');
  let list = p.cat ? p.items.filter(f => f.cat === p.cat) : p.items;
  if ((p.f || '').trim()) list = FC.filterMenu(list, p.f);
  _foodRows = [];
  const shown = list.slice(0, p.show || 80);
  let html = '', cat = null;
  const fresh = FC.freshMenu(p.chain), all25 = fresh && !(p.f || '').trim();
  for (const f of shown) {
    const h = all25 && foodOld(f) ? `Older dishes, ${FC.MENU_YEAR} numbers` : p.cat ? '' : f.cat;
    if (!(p.f || '').trim() && h !== cat) { cat = h; if (h) html += `<div class="food-label">${foodEsc(h)}</div>`; }
    html += foodRow({ ...f, brand: '' , _b: f.brand });
  }
  box.innerHTML = `<p class="food-note">${fresh ? `Menu from 2025, by ${foodOpenLink}. Recipes can change.` : `These numbers are from ${FC.MENU_YEAR}. Newer items may be missing, and recipes can change.`}</p>`
    + (html || '<div class="food-empty">Nothing on this menu matches.</div>')
    + (list.length > shown.length ? `<button class="btn-secondary-full" data-s="more">Show more (${list.length - shown.length})</button>` : '')
    + `<button class="btn-secondary-full" data-s="create" data-brand="${foodEsc(p.chain.name)}" style="margin-top:10px">Add a missing dish</button>`;
}
// Menu rows hide the restaurant's name on screen; put it back on what gets saved.
const foodWhole = (f) => (f._b ? { ...f, brand: f._b, _b: undefined } : f);

// ---- one food
function foodDetailHtml(p, head) {
  const f = p.food, n = FC.nutrition(f, p.sv, p.q);
  const src = f.src === 'menu' ? `${f.brand} menu, ${f.yr || FC.MENU_YEAR}` : f.src === 'on' ? '' : FOOD_SRC[f.src] || '';
  const from = [f.src === 'menu' ? '' : f.brand, src].filter(Boolean).map(foodEsc).concat(FC.fromOpen(f) ? foodOpenLink : []).join(' · ');
  const big = (k, name) => `<div><b id="fd-${k}">${n[k] == null ? '–' : foodInt(n[k])}<i> g</i></b><span><span class="food-dot food-${k}"></span>${name}</span></div>`;
  const into = foodInto(), ing = p.ing != null;
  return `<div class="food-top">${head(p.entry || ing ? 'Edit' : 'Add')}</div><div class="food-scroll">
    <div class="food-dname">${foodEsc(f.name)}</div><div class="food-dsub">${from}</div>
    ${f.desc ? `<div class="food-dsub">${foodEsc(f.desc)}</div>` : ''}
    <div class="food-dkcal"><b id="fd-kcal">${foodInt(n.kcal)}</b> kcal</div>${p.entry || foodInto() ? '' : foodPlan.swapFor(f)}
    <div class="food-d3">${big('p', 'Protein')}${big('c', 'Carbs')}${big('f', 'Fat')}</div>
    <label for="fd-sv">Serving</label>
    <select id="fd-sv" class="form-input">${f.sv.map((s, i) => `<option value="${i}" ${i === p.sv ? 'selected' : ''}>${foodEsc(s.l)}${f.base === 'g' && !/\d\s*(g|ml)\b/i.test(s.l) && s.l !== 'gram' ? ` (${Math.round(s.g)} g)` : ''}</option>`).join('')}</select>
    <label for="fd-q">How many</label>
    <div class="food-step"><button class="food-round" data-s="step" data-n="-1" aria-label="Less">&minus;</button><input id="fd-q" class="form-input" type="text" inputmode="decimal" value="${+(+p.q).toFixed(2)}" onfocus="this.select()"><button class="food-round" data-s="step" data-n="1" aria-label="More">${foodIcon.plus}</button></div>
    <div class="food-chips">${[[0.5, '½'], [1, '1'], [1.5, '1½'], [2, '2'], [3, '3']].map(([v, l]) => `<button class="food-chip small" data-s="setq" data-n="${v}">${l}</button>`).join('')}</div>
    ${into ? '' : `<label>Meal</label>${foodMealPick(p.meal)}`}
    <div class="food-more" id="fd-more">${foodMoreHtml(n)}</div>
    ${into ? '' : f.src === 'recipe' ? (foodStore.foods[f.id] ? '<button class="btn-secondary-full" data-s="editrecipe">Edit the recipe</button>' : '') : `<button class="btn-secondary-full" data-s="fix">${f.src === 'mine' ? 'Edit this food' : 'Numbers wrong? Fix them'}</button>`}
    ${!into && (f.src === 'mine' || f.src === 'recipe') && foodStore.foods[f.id] ? '<button class="food-link danger" data-s="delfood">Remove from your foods</button>' : ''}
    </div><div class="sheet-actions food-actions">${p.entry ? '<button class="btn-danger-sm" data-s="del">Delete</button>' : ''}<button class="btn-primary" data-s="save">${p.entry || ing ? 'Save' : into ? 'Add to the recipe' : `Add to ${foodMealName(p.meal).toLowerCase()}`}</button></div>`;
}
// The label's own lines, with the vitamins folded away. The percent is of the user's daily goal.
function foodMoreHtml(n) {
  const g = foodStore.nutGoals, row = (k) => `<div><span>${FC.NUT_INFO[k][0]}</span><b>${k === 'na' ? foodInt(n[k]) : n[k]} ${FC.NUT_INFO[k][1]}${g[k] ? ` <i>${Math.round(n[k] / g[k] * 100)}%</i>` : ''}</b></div>`;
  const main = ['fb', 'sg', 'sf', 'tf', 'ch', 'na'], has = (k) => n[k] != null, rest = FC.EXTRA.filter(k => !main.includes(k) && has(k));
  return main.filter(has).map(row).join('') + (rest.length ? `<details><summary>Vitamins and minerals</summary>${rest.map(row).join('')}</details>` : '');
}
function foodDetailLive(p) {
  const n = FC.nutrition(p.food, p.sv, p.q);
  document.getElementById('fd-kcal').textContent = foodInt(n.kcal);
  for (const k of ['p', 'c', 'f']) document.getElementById('fd-' + k).innerHTML = `${n[k] == null ? '–' : foodInt(n[k])}<i> g</i>`;
  const more = document.getElementById('fd-more'), was = more.querySelector('details'), open = was && was.open;
  more.innerHTML = foodMoreHtml(n); const now = more.querySelector('details'); if (now && open) now.open = true;
}

// ---- your own food, or just a number
function foodCreateHtml(p, head) {
  const n = p.n || {}, f = (id, label, val, extra = '') => `<div><label for="fc-${id}">${label}</label><input id="fc-${id}" class="form-input" type="text" inputmode="decimal" value="${val == null ? '' : val}" ${extra}></div>`;
  return `<div class="food-top">${head(p.quick ? 'Quick calories' : p.id ? 'Edit food' : 'New food')}</div><div class="food-scroll">
    ${p.msg ? `<p class="food-note">${foodEsc(p.msg)}</p>` : ''}
    ${p.quick ? '' : `<label for="fc-name">Name</label><input id="fc-name" class="form-input" type="text" value="${foodEsc(p.name || '')}" placeholder="e.g. Chicken bowl">
    <label for="fc-brand">Restaurant or brand (optional)</label><input id="fc-brand" class="form-input" type="text" value="${foodEsc(p.brand || '')}">
    <label for="fc-sv">One serving is</label><input id="fc-sv" class="form-input" type="text" value="${foodEsc(p.sv || '1 serving')}">`}
    <div class="food-grid2">${f('kcal', 'Calories', n.kcal)}${f('p', 'Protein (g)', n.p)}${f('c', 'Carbs (g)', n.c)}${f('f', 'Fat (g)', n.f)}</div>
    ${p.quick ? '' : `<details><summary>Fiber, sugar, saturated fat, sodium</summary><div class="food-grid2">${f('fb', 'Fiber (g)', n.fb)}${f('sg', 'Sugar (g)', n.sg)}${f('sf', 'Sat. fat (g)', n.sf)}${f('na', 'Sodium (mg)', n.na)}</div></details>
    <details><summary>Vitamins and everything else</summary><div class="food-grid2">${FC.EXTRA.map(k => f(k, `${FC.NUT_INFO[k][0]} (${FC.NUT_INFO[k][1]})`, n[k])).join('')}</div></details>`}
    <p class="food-err" id="fc-err" hidden></p></div>
    <div class="sheet-actions food-actions"><button class="btn-primary" data-s="savefood">${p.entry ? 'Save' : foodInto() ? 'Add to the recipe' : `Add to ${foodMealName(p.meal).toLowerCase()}`}</button></div>`;
}
function foodSaveCreated(p) {
  const val = (id) => { const e = document.getElementById('fc-' + id); return e ? e.value.trim() : ''; }, n = {};
  for (const k of FC.NUTS) { const v = val(k).replace(',', '.'); if (v !== '') n[k] = Math.max(0, FC.num(v)); }
  // Leaving calories empty is fine when the macros are there.
  if (n.kcal == null && (n.p || n.c || n.f)) n.kcal = Math.round((n.p || 0) * 4 + (n.c || 0) * 4 + (n.f || 0) * 9);
  const name = val('name'), err = document.getElementById('fc-err');
  const bad = !p.quick && !name ? 'Give it a name.' : n.kcal == null ? 'Enter the calories.' : '';
  if (bad) { err.textContent = bad; err.hidden = false; return; }
  let food = { id: p.id || FC.uid('f_'), src: p.quick ? 'quick' : 'mine', name: name || 'Quick calories', brand: val('brand'), base: 'x', n, sv: [{ l: val('sv') || '1 serving', x: 1 }], ...(p.code ? { code: p.code } : {}) };
  if (!p.quick) food = foodStore.saveFood(food);
  if (p.entry) { foodStore.updateEntry(foodDay(), p.entry, { food: FC.compactFood(food), sv: 0, q: p.q || 1 }); foodClose(); return; }
  foodPut(food, 0, 1, p.meal);
  foodReturn();
}

// ---- goals
function foodGoalsHtml(p, head) {
  const g = p.g || foodStore.goals, pr = foodStore.prefs.calc || {}, kc = g.p * 4 + g.c * 4 + g.f * 9;
  const f = (k, label) => `<div><label for="fg-${k}">${label}</label><input id="fg-${k}" class="form-input" type="text" inputmode="numeric" value="${g[k]}"></div>`;
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('');
  return `<div class="food-top">${head('Daily goals')}</div><div class="food-scroll">
    <div class="food-grid2">${f('kcal', 'Calories')}${f('p', 'Protein (g)')}${f('c', 'Carbs (g)')}${f('f', 'Fat (g)')}${f('water', 'Water (oz)')}
      <div><label for="fg-unit">Weight in</label><select id="fg-unit" class="form-input">${opt([['lb', 'Pounds'], ['kg', 'Kilograms']], foodStore.prefs.weightUnit || 'lb')}</select></div></div>
    <p class="food-note" id="fg-sum">These macros add up to ${foodInt(kc)} kcal.</p>
    <label class="food-switch"><span>Add exercise to my calories<small>What you burn can be eaten on top of the goal.</small></span><span class="alarm-switch"><input type="checkbox" id="fe-count" ${foodStore.goals.ex ? 'checked' : ''}><span class="alarm-switch-track"></span></span></label>
    <details ${p.calc ? 'open' : ''}><summary>Work it out for me</summary>
      <div class="food-grid2">
        <div><label for="fx-sex">Sex</label><select id="fx-sex" class="form-input">${opt([['m', 'Male'], ['f', 'Female']], pr.sex || 'm')}</select></div>
        <div><label for="fx-age">Age</label><input id="fx-age" class="form-input" type="text" inputmode="numeric" value="${pr.age || ''}"></div>
        <div><label for="fx-ft">Height (ft)</label><input id="fx-ft" class="form-input" type="text" inputmode="numeric" value="${pr.ft || ''}"></div>
        <div><label for="fx-in">and inches</label><input id="fx-in" class="form-input" type="text" inputmode="numeric" value="${pr.in == null ? '' : pr.in}"></div>
        <div><label for="fx-lb">Weight (lb)</label><input id="fx-lb" class="form-input" type="text" inputmode="decimal" value="${pr.lb || ''}"></div>
        <div><label for="fx-pace">Aim</label><select id="fx-pace" class="form-input">${opt([[-1, 'Lose 1 lb a week'], [-0.5, 'Lose ½ lb a week'], [0, 'Stay the same'], [0.5, 'Gain ½ lb a week']], pr.pace == null ? 0 : pr.pace)}</select></div>
      </div>
      <label for="fx-act">Activity</label><select id="fx-act" class="form-input">${opt(FC.ACTIVITY, pr.activity || 1.375)}</select>
      <button class="btn-secondary-full" data-s="calc" style="margin-top:12px">Fill in my goals</button>
      <p class="food-note" id="fx-out">A standard estimate for adults (Mifflin-St Jeor). Adjust it by what the scale does over a few weeks. If you log your exercise, pick “Mostly sitting” so it isn't counted twice.</p>
    </details>
    <details><summary>Every other nutrient</summary><p class="food-note">Empty = the daily value on US food labels, shown in grey. 0 = no goal.</p>
      <div class="food-grid2">${FC.NUT_GROUPS.flatMap(x => x[1]).map(k => { const own = (foodStore.profile.nut || {})[k]; return `<div><label for="fn-${k}">${FC.NUT_INFO[k][0]} (${FC.NUT_INFO[k][1]})</label><input id="fn-${k}" class="form-input" type="text" inputmode="decimal" value="${own == null ? '' : own}" placeholder="${FC.DAILY[k] || 'none'}"></div>`; }).join('')}</div></details></div>
    <div class="sheet-actions food-actions"><button class="btn-primary" data-s="savegoals">Save</button></div>`;
}
function foodCalc() {
  const v = (id) => document.getElementById('fx-' + id).value.trim();
  const calc = { sex: v('sex'), age: FC.num(v('age')), ft: FC.num(v('ft')), in: FC.num(v('in')), lb: FC.num(v('lb')), pace: FC.num(v('pace')), activity: FC.num(v('act')) };
  const g = FC.suggestGoals({ sex: calc.sex, age: calc.age, inches: calc.ft * 12 + calc.in, pounds: calc.lb, activity: calc.activity, pace: calc.pace });
  const out = document.getElementById('fx-out');
  if (!g) { out.textContent = 'Fill in age (18 or older), height and weight.'; return; }
  foodStore.setPref('calc', calc);
  for (const k of ['kcal', 'p', 'c', 'f']) document.getElementById('fg-' + k).value = g[k];
  document.getElementById('fg-sum').textContent = `These macros add up to ${foodInt(g.p * 4 + g.c * 4 + g.f * 9)} kcal.`;
  out.textContent = `You burn about ${foodInt(g.burn)} kcal a day.${g.floored ? ' That pace would go below a safe minimum, so this is the lowest it will suggest.' : ''} Filled in above. Save to keep it.`;
}

// ---- weight and a whole meal
function foodWeightHtml(p, head) {
  const st = foodStore, date = foodDay(), last = Object.keys(st.weights).sort().pop();
  return `${head('Weight')}<label for="fw-v">${foodEsc(FC.dayLabel(date))}, in ${st.prefs.weightUnit || 'lb'}</label><input id="fw-v" class="form-input" type="text" inputmode="decimal" value="${st.weights[date] || (last ? st.weights[last] : '')}" onfocus="this.select()">
    <label for="fw-goal">Goal weight (optional)</label><input id="fw-goal" class="form-input" type="text" inputmode="decimal" value="${st.prefs.goalWeight || ''}">
    <div class="sheet-actions">${st.weights[date] ? '<button class="btn-danger-sm" data-s="delweight">Delete</button>' : ''}<button class="btn-primary" data-s="saveweight">Save</button></div>`;
}
function foodMealHtml(p, head) {
  const date = foodDay(), t = FC.dayTotal(foodStore.day(date), p.meal), today = FC.dayKey();
  return `${head(foodMealName(p.meal))}<div class="food-sec">${FC.dayEntries(foodStore.day(date), p.meal).map(e => `<button class="food-row" data-s="entry" data-id="${e.id}"><span class="food-row-main"><span class="food-row-name">${foodEsc(e.food.name)}</span><span class="food-row-sub">${foodEsc([e.food.brand, FC.qtyText(e.food, e.sv, e.q)].filter(Boolean).join(' · '))}</span></span><span class="food-row-kcal">${foodInt(e.n.kcal)}</span></button>`).join('')}</div><div class="food-d3">${[['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']].map(([k, n]) => `<div><b>${foodInt(t[k])}<i> g</i></b><span><span class="food-dot food-${k}"></span>${n}</span></div>`).join('')}</div>
    <div class="food-more">${foodMoreHtml(t)}</div>
    <label for="fm-name">Save as a meal, to log it in one tap</label><div class="food-shead"><input id="fm-name" class="form-input" type="text" placeholder="e.g. Usual breakfast"><button class="btn-primary food-inline" data-s="savemeal">Save</button></div>
    <button class="btn-secondary-full" data-s="copymeal" style="margin-top:12px">Copy to ${date === today ? 'tomorrow' : 'today'}</button>${foodCredit()}`;
}

// ===================== SHEET EVENTS =====================
function foodSheetInput(ev) {
  const p = foodPage(), t = ev.target; if (!p) return;
  if (t.dataset && t.dataset.pf) { foodPlan.input(t.dataset.pf, t.value, ev.type === 'change'); return; }
  if (t.id === 'food-q') { if (p.q === t.value) return; p.q = t.value; t.parentElement.querySelector('.food-x').hidden = !t.value; foodResults(); }
  else if (t.id === 'food-cq') { p.f = t.value; const q = p.f.trim(); document.getElementById('food-chainlist').innerHTML = foodChainList(FC.usedChains(foodStore.days), q ? FC.findChains(q, 40) : [...FC.CHAINS].sort((a, b) => a.name.localeCompare(b.name)), q); }
  else if (t.id === 'food-mq') { if (p.f === t.value) return; p.f = t.value; p.show = 80; if (p.items) foodMenuPaint(p); }
  else if (t.id === 'fd-sv' && ev.type === 'change') { p.sv = +t.value; p.q = FC.defaultQty(p.food, p.sv); document.getElementById('fd-q').value = p.q; foodDetailLive(p); }
  else if (t.id === 'fd-q') { p.q = Math.max(0, FC.num(t.value.replace(',', '.'))); foodDetailLive(p); }
  else if (/^fg-[pcf]$/.test(t.id)) { const v = (k) => FC.num(document.getElementById('fg-' + k).value); document.getElementById('fg-sum').textContent = `These macros add up to ${foodInt(v('p') * 4 + v('c') * 4 + v('f') * 9)} kcal.`; }
  else foodPagesInput(p, t, ev);
}
function foodSheetTap(ev) {
  const s = foodStore && ev.target.closest('[data-p]'); if (s && s.dataset.p) { foodPlan.tap(s.dataset); return; }
  const b = ev.target.closest('[data-s]'); if (!b) return;
  const p = foodPage(), st = foodStore, d = b.dataset, date = foodDay(); if (!p || !st) return;
  const meal = (foodSheet.stack.find(x => x.meal) || {}).meal || FC.mealForTime();
  switch (d.s) {
    case 'close': foodClose(); break;
    case 'back': foodBack(); break;
    case 'clear': { p.q = ''; const i = document.getElementById('food-q'); i.value = ''; b.hidden = true; i.focus(); foodResults(); break; }
    case 'scan': foodScanOpen(meal); break;
    case 'setmeal':
      for (const x of foodSheet.stack) if (x.meal && !x.entry) x.meal = d.m;
      p.meal = d.m;
      b.parentElement.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
      if (p.type === 'add' && !p.q.trim()) foodResults();
      if (p.type === 'detail' && !p.entry) b.closest('.food-sheet').querySelector('[data-s="save"]').textContent = `Add to ${foodMealName(d.m).toLowerCase()}`;
      break;
    case 'pick': { const r = _foodRows[+d.i]; foodOpen({ type: 'detail', food: foodWhole(r.food), sv: r.sv, q: r.q, meal }); break; }
    case 'quick': {
      const r = _foodRows[+d.i]; foodPut(foodWhole(r.food), r.sv, r.q, meal); if (foodPage() !== p) break;
      b.classList.add('did'); setTimeout(() => b.classList.remove('did'), 900); foodAddedBar(); break;
    }
    case 'sel': foodSheet.sel = foodSheet.sel ? null : new Map(); foodSelRedraw(p); break;
    case 'tick': {
      const r = _foodRows[+d.i], food = foodWhole(r.food), k = FC.foodKey(food), on = !foodSheet.sel.has(k);
      if (on) foodSheet.sel.set(k, { food, sv: r.sv, q: r.q }); else foodSheet.sel.delete(k);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); foodAddedBar(); break;
    }
    case 'addsel': {
      const list = [...foodSheet.sel.values()], ids = list.map(x => foodLog(x.food, x.sv, x.q, meal, true));
      foodSheet.sel = null; foodSelRedraw(p);
      foodToast(`${list.length} added to ${foodMealName(meal).toLowerCase()}`, () => { ids.forEach(id => st.removeEntry(date, id)); foodSheet.added = foodSheet.added.filter(a => !ids.includes(a.id)); foodAddedBar(); }); break;
    }
    case 'editrecipe': foodEditRecipe(st.foods[p.food.id]); break;
    case 'logmeal': { const m = st.meals[d.id]; if (!m) break; if (foodInto()) { m.items.forEach(i => foodPut(i.food, i.sv, i.q, null, true)); foodAddedBar(); foodToast(`${m.name} is in the recipe`); break; } const ids = st.logMeal(date, meal, m); foodToast(`${m.name} added`, () => ids.forEach(id => st.removeEntry(date, id))); foodClose(); break; }
    case 'entry': { const e = (st.day(date).entries || {})[d.id]; if (e) foodOpen({ type: 'detail', food: e.food, sv: e.sv, q: e.q, meal: e.meal, entry: d.id }); break; }
    case 'chains': foodOpen({ type: 'chains', meal }); break;
    case 'chain': foodOpen({ type: 'menu', chain: FC.CHAINS.find(c => c.db === d.c), meal }); break;
    case 'cat': p.cat = d.c; p.show = 80; foodMenuPaint(p); document.getElementById('food-menu').scrollTop = 0; break;
    case 'more': p.show = (p.show || 80) + 120; foodMenuPaint(p); break;
    case 'menuretry': p.err = false; foodPaint(); break;
    case 'create': foodOpen({ type: 'create', quick: !!d.quick, meal, name: d.quick ? '' : (p.type === 'add' ? p.q.trim() : ''), brand: d.brand || '' }); break;
    case 'step': { const l = FC.servingLabel(p.food, p.sv), by = l === 'gram' ? 10 : p.q < 1 || (p.q === 1 && +d.n < 0) ? 0.25 : p.q < 3 ? 0.5 : 1; p.q = Math.max(l === 'gram' ? 1 : 0.25, FC.num((p.q + by * +d.n).toFixed(2))); document.getElementById('fd-q').value = p.q; foodDetailLive(p); break; }
    case 'setq': p.q = +d.n; document.getElementById('fd-q').value = p.q; foodDetailLive(p); break;
    case 'save':
      if (!(p.q > 0)) { document.getElementById('fd-q').focus(); break; }
      if (p.entry) { st.updateEntry(date, p.entry, { sv: p.sv, q: p.q, meal: p.meal }); foodClose(); }
      else if (p.ing != null) { const r = foodInto().r; r.items[p.ing] = { ...r.items[p.ing], sv: p.sv, q: p.q, rough: undefined }; foodBack(); }
      else { foodPut(p.food, p.sv, p.q, p.meal); if (foodPage() !== p) break; if (foodSheet.stack.length > 1) foodBack(); else foodClose(); }
      break;
    case 'del': { const e = st.removeEntry(date, p.entry), id = p.entry; foodClose(); if (e) foodToast('Deleted', () => st.restoreEntry(date, id, e)); break; }
    case 'fix': {
      const own = p.food.src === 'mine' && p.food.base === 'x', n = own ? p.food.n : FC.nutrition(p.food, p.sv, 1);
      foodOpen({ type: 'create', id: p.food.src === 'mine' ? p.food.id : null, name: p.food.name, brand: p.food.brand, sv: FC.servingLabel(p.food, p.sv), n, code: p.food.code, meal: p.meal, entry: p.entry, q: p.q }); break;
    }
    case 'delfood': if (confirm('Remove it from your foods? Days you already logged keep it.')) { st.deleteFood(p.food.id); foodClose(); } break;
    case 'savefood': foodSaveCreated(p); break;
    case 'calc': foodCalc(); break;
    case 'savegoals': {
      const g = {}; for (const k of Object.keys(FC.DEFAULT_GOALS)) g[k] = FC.num(document.getElementById('fg-' + k).value);
      if (!(g.kcal >= 500)) { document.getElementById('fg-kcal').focus(); break; }
      st.setGoals(g); st.setWeightUnit(document.getElementById('fg-unit').value);
      for (const k of FC.NUT_GROUPS.flatMap(x => x[1])) { const e = document.getElementById('fn-' + k), v = e ? e.value.trim().replace(',', '.') : '', own = (st.profile.nut || {})[k]; if (v !== (own == null ? '' : String(own))) st.setNutGoal(k, v); }
      foodClose(); break;
    }
    case 'saveweight': st.setWeight(date, document.getElementById('fw-v').value.replace(',', '.')); { const w = FC.num(document.getElementById('fw-goal').value.replace(',', '.')); if (w !== FC.num(st.prefs.goalWeight)) st.setPref('goalWeight', w > 0 ? FC.r1(w) : null); } foodClose(); break;
    case 'delweight': st.setWeight(date, null); foodClose(); break;
    case 'savemeal': { const i = document.getElementById('fm-name'), name = i.value.trim(); if (!name) { i.focus(); break; } st.saveMeal(name, FC.dayEntries(st.day(date), p.meal)); foodClose(); foodToast(`Saved “${name}”`); break; }
    case 'copymeal': { const to = date === FC.dayKey() ? FC.addDays(date, 1) : FC.dayKey(), ids = st.copyMeal(date, p.meal, to); foodClose(); foodToast(`Copied to ${FC.dayLabel(to).toLowerCase()}`, () => ids.forEach(id => st.removeEntry(to, id))); break; }
    default: foodPagesSheet(d, p);
  }
}
// Switching "Select" on or off redraws the list and its button, not the search field.
function foodSelRedraw(p) {
  const btn = document.querySelector('#food-sheet .food-selbtn'); if (btn) btn.outerHTML = foodSelBtn();
  const box = document.getElementById(p.type === 'menu' ? 'food-menu' : 'food-results'), y = box ? box.scrollTop : 0;
  if (p.type === 'menu') { if (p.items) foodMenuPaint(p); } else foodResults();
  if (box) box.scrollTop = y; foodAddedBar();
}

// ===================== BARCODE CAMERA =====================
let foodCam = null;
async function foodScanOpen(meal) {
  if (document.activeElement) document.activeElement.blur();
  foodScanStop();
  const el = document.createElement('div');
  el.className = 'food-scan'; el.id = 'food-scan';
  el.innerHTML = `<video playsinline muted autoplay></video><div class="food-scan-frame"><i></i></div>
    <button class="food-scan-x" data-c="close" aria-label="Close">&times;</button><p class="food-scan-msg">Hold the barcode in the box, about 8 inches away</p>
    <div class="food-scan-row"><button data-c="torch" hidden>Light</button><button data-c="photo">Use a photo</button><button data-c="type">Type the number</button></div><input type="file" accept="image/*" hidden>`;
  document.body.appendChild(el);
  const cam = foodCam = { el, meal, on: true, vote: FC.barcodeVoter(), n: 0 };
  const msg = (t) => { el.querySelector('.food-scan-msg').textContent = t; };
  el.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-c]'); if (!c) return;
    if (c.dataset.c === 'close') foodScanStop();
    if (c.dataset.c === 'torch') { cam.torch = !cam.torch; try { await cam.track.applyConstraints({ advanced: [{ torch: cam.torch }] }); } catch (err) { c.hidden = true; } }
    if (c.dataset.c === 'type') { const v = (prompt('Barcode number') || '').replace(/\D/g, ''); if (v.length >= 6) foodScanDone(v, cam); }
    if (c.dataset.c === 'photo') el.querySelector('input').click();
  });
  el.querySelector('input').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    msg('Reading the photo…');
    const code = await foodReadPhoto(file).catch(() => null);
    if (code) foodScanDone(code, cam); else msg('No barcode found in that photo. Try a closer, sharper one.');
    e.target.value = '';
  });
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no camera');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (foodCam !== cam) { stream.getTracks().forEach(t => t.stop()); return; } // closed while asking
    cam.stream = stream; cam.track = stream.getVideoTracks()[0];
    const video = el.querySelector('video'); video.srcObject = stream; await video.play().catch(() => {});
    // Newer iPhone lenses can't focus up close: zooming in lets the phone stay back and stay sharp.
    const cap = cam.track.getCapabilities ? cam.track.getCapabilities() : {};
    if (cap.zoom && cap.zoom.max >= 2) cam.track.applyConstraints({ advanced: [{ zoom: 2 }] }).catch(() => {});
    if (cap.torch) el.querySelector('[data-c="torch"]').hidden = false;
    foodScanLoop(cam, video);
  } catch (e) {
    if (foodCam === cam) msg(e && e.name === 'NotAllowedError' ? 'The camera is blocked for this app. Allow it in Settings, or use a photo or the number.' : 'No camera here. Use a photo or type the number.');
  }
}
function foodScanLoop(cam, video) {
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  const tick = () => {
    if (foodCam !== cam) return;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (vw && video.readyState >= 2) {
      const box = video.getBoundingClientRect(), k = Math.max(box.width / vw, box.height / vh), seen = box.width / k; // object-fit: cover
      const upright = ++cam.n % 4 === 0; // every fourth look is for a barcode turned on its side
      const long = Math.min(seen * 0.94, vw), short = Math.min(long * 0.34, vh);
      const w = upright ? short : long, h = upright ? Math.min(long, vh) : short, s = Math.min(1, 1200 / Math.max(w, h));
      cv.width = Math.round(w * s); cv.height = Math.round(h * s);
      cx.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, cv.width, cv.height);
      const px = cx.getImageData(0, 0, cv.width, cv.height), code = cam.vote(FC.readBarcode(px.data, cv.width, cv.height, { vertical: upright }));
      if (code) { foodScanDone(code, cam); return; }
    }
    cam.t = setTimeout(tick, 90);
  };
  tick();
}
async function foodReadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    // Several sizes, both ways round: a far-away barcode needs detail, a blurry one needs less.
    for (const max of [1600, 1000, 2400, 700]) {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement('canvas');
      cv.width = Math.round(img.naturalWidth * s); cv.height = Math.round(img.naturalHeight * s);
      const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, cv.width, cv.height);
      const px = cx.getImageData(0, 0, cv.width, cv.height);
      for (const vertical of [false, true]) { const hit = FC.readBarcode(px.data, cv.width, cv.height, { lines: 60, vertical }); if (hit && (hit.votes > 1 || hit.code.length === 13)) return hit.code; }
    }
    return null;
  } finally { URL.revokeObjectURL(url); }
}
function foodScanStop() {
  const c = foodCam; foodCam = null; if (!c) return;
  clearTimeout(c.t); if (c.stream) c.stream.getTracks().forEach(t => t.stop()); c.el.remove();
}
async function foodScanDone(code, cam) {
  if (navigator.vibrate) navigator.vibrate(40);
  foodScanStop();
  const ov = document.getElementById('food-overlay'), meal = cam.meal || (foodDay() === FC.dayKey() ? FC.mealForTime() : 'snacks');
  const mine = foodStore && foodStore.foodByCode(code);
  if (mine) { foodOpen({ type: 'detail', food: mine, sv: 0, q: FC.defaultQty(mine, 0), meal }); return; }
  const wait = { type: 'wait', code, meal }; foodOpen(wait);
  let food = null, offline = false;
  try { food = await FC.lookupBarcode(code); } catch (e) { offline = true; }
  if (foodPage() !== wait || ov.classList.contains('hidden')) return; // closed in the meantime
  foodSheet.stack.pop();
  if (food) foodOpen({ type: 'detail', food, sv: 0, q: FC.defaultQty(food, 0), meal });
  else foodOpen({ type: 'create', meal, code, msg: offline ? 'Couldn\'t reach the food list. Copy the label and this barcode will work from now on.' : 'This one isn\'t in the food list yet. Copy the label once and the barcode will work from now on.' });
}
