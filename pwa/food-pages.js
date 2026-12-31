// Food tab (PWA), everything beside the day itself: the Progress, Nutrition and Recipes pages, and the
// sheets for exercise, fasting, reminders and recipe import. The day, the search and the sheet's
// machinery are in food.js (loaded just before this). The desktop's version is renderer/food.js.

let foodTab = 'day', foodRange = 30, foodPlot = 'kcal', foodNutDays = 1;
const FOOD_TABS = [['day', 'Today'], ['plan', 'Plan'], ['progress', 'Progress'], ['recipes', 'Recipes']]; // Nutrition is the second half of Progress
const foodTabOn = (v) => v === (foodTab === 'nutrition' ? 'progress' : foodTab);
const foodTabs = () => `<div class="food-seg food-tabs" role="tablist">${FOOD_TABS.map(([v, n]) => `<button role="tab" data-f="tab" data-v="${v}" class="${foodTabOn(v) ? 'on' : ''}" aria-selected="${foodTabOn(v)}">${n}</button>`).join('')}</div>`;
const foodSeg = (f, list, cur) => `<div class="food-seg">${list.map(([v, n]) => `<button data-f="${f}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}" aria-pressed="${String(v) === String(cur)}">${n}</button>`).join('')}</div>`;
const foodAmount = (k, v) => (v == null ? '–' : `${v >= 1000 ? foodInt(v) : v} ${FC.NUT_INFO[k][1]}`);
const foodShort = (k) => FC.keyDate(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const foodUnit = () => foodStore.prefs.weightUnit || 'lb';
const foodPageHtml = () => ({ plan: () => foodPlan.planHtml(), progress: foodProgressHtml, nutrition: foodNutritionHtml, recipes: foodRecipesHtml }[foodTab](foodStore));

// ===================== PROGRESS =====================
const foodProgSeg = () => `<div class="food-two food-half">${[['progress', 'Calories and weight'], ['nutrition', 'Nutrients']].map(([v, n]) => `<button class="food-chip small${v === foodTab ? ' on' : ''}" data-f="tab" data-v="${v}" aria-pressed="${v === foodTab}">${n}</button>`).join('')}</div>`;
let _foodPlotted = null, _foodWeighed = null; // what the two graphs show, for the finger on them
function foodProgressHtml(st) {
  const to = FC.dayKey(), from = FC.addDays(to, 1 - foodRange), g = st.goals, s = FC.rangeStats(st.days, from, to, g), run = FC.streak(st.days);
  const w = FC.weightSeries(st.weights, from, to), diff = w.length > 1 ? FC.r1(w[w.length - 1].avg - w[0].avg) : null, top = FC.topFoods(st.days, from, to, 8);
  const tile = (name, big, small) => `<div class="food-tilebox"><span>${name}</span><b>${big}</b><small>${small}</small></div>`;
  return `${foodProgSeg()}${foodSeg('range', [[14, '2 weeks'], [30, '30 days'], [90, '3 months'], [365, '1 year']], foodRange)}
    <div class="food-tiles">
      ${tile('Calories a day', s.logged ? foodInt(s.avg.kcal) : '–', `goal ${foodInt(g.kcal)}`)}
      ${tile('Protein a day', s.logged ? foodInt(s.avg.p) + ' g' : '–', `goal ${foodInt(g.p)} g`)}
      ${tile('Streak', run + (run === 1 ? ' day' : ' days'), 'logged in a row')}
      ${tile('On target', s.logged ? `${s.onTarget} of ${s.logged}` : '–', 'days within 10%')}
      ${tile('Exercise', s.workouts + (s.workouts === 1 ? ' day' : ' days'), `${foodInt(s.burned)} kcal`)}
      ${tile('Weight', diff == null ? '–' : `${diff > 0 ? '+' : diff < 0 ? '&minus;' : ''}${Math.abs(diff)} ${foodUnit()}`, diff == null ? 'needs 2 weigh-ins' : 'change')}
    </div>
    <section class="food-card food-graph"><div class="food-chips no-sheet-drag">${[['kcal', 'Calories'], ['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat'], ['ex', 'Exercise']].map(([k, n]) => `<button class="food-chip small${foodPlot === k ? ' on' : ''}" data-f="plot" data-v="${k}" aria-pressed="${foodPlot === k}">${n}</button>`).join('')}</div>
      ${foodPlotHtml(s, g)}</section>
    <section class="food-card food-graph"><div class="food-mealhead"><span class="food-mealname">Weight</span><button class="food-pill" data-f="weight">Weigh in</button></div>${foodWeightPlot(w, st)}</section>
    ${top.length ? `<section class="food-card"><div class="food-mealhead"><span class="food-mealname">Where the calories came from</span></div>${top.map(t => `<div class="food-row"><span class="food-row-main"><span class="food-row-name">${foodEsc(t.food.name)}</span><span class="food-row-sub">${foodEsc([t.food.brand, `${t.times} time${t.times === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}</span></span><span class="food-row-kcal">${foodInt(t.kcal)}</span></div>`).join('')}</section>` : ''}`;
}
function foodPlotHtml(s, g) {
  const key = foodPlot, pts = FC.chartPoints(s, key), goal = key === 'ex' ? 0 : FC.num(g[key]), unit = key === 'kcal' || key === 'ex' ? 'kcal' : 'g';
  const top = FC.niceTop(Math.max(goal * 1.1, ...pts.map(p => p.v || 0), 10)), pct = (v) => (v / top * 100).toFixed(1);
  _foodPlotted = { pts, unit, key, goal, avg: key === 'ex' ? s.burned : s.avg[key], logged: s.logged, range: foodRange };
  if (!pts.some(p => p.v)) return `<div class="food-empty">${key === 'ex' ? 'No exercise in this time yet. Add some on the Today page.' : 'Nothing logged in this time yet.'}</div>`;
  return `<div class="food-read" id="food-read" aria-live="polite">${foodPlotRead(-1)}</div>
    <div class="food-plot" role="img" aria-label="${foodEsc(foodPlotRead(-1).replace(/<[^>]+>/g, ' '))}" onpointerdown="foodPlotAt(event)" onpointermove="foodPlotAt(event)">
      <span class="food-grid" style="bottom:100%"><small>${foodInt(top)}</small></span><span class="food-grid" style="bottom:50%"><small>${foodInt(top / 2)}</small></span>
      <div class="food-cols food-${key}">${pts.map(p => `<span class="food-colx"><i style="height:${p.v ? Math.max(1.5, +pct(p.v)) : 0}%"></i></span>`).join('')}</div>
      ${goal ? `<span class="food-goalline" style="bottom:${pct(goal)}%"></span>` : ''}</div>
    <div class="food-xl"><small>${foodShort(pts[0].from)}</small><small>${foodShort(pts[Math.floor(pts.length / 2)].from)}</small><small>${foodShort(pts[pts.length - 1].to)}</small></div>
    ${goal ? `<p class="food-key"><i></i>Your goal, ${foodInt(goal)} ${unit}</p>` : ''}
    <details><summary>Show the numbers</summary><div class="food-more">${[...pts].reverse().filter(p => p.v).map(p => `<div><span>${foodEsc(FC.pointName(p))}</span><b>${foodInt(p.v)} ${unit}</b></div>`).join('')}</div></details>`;
}
function foodPlotRead(i) {
  const d = _foodPlotted, p = d.pts[i];
  if (!p) return d.key === 'ex' ? `<b>${foodInt(d.avg)} kcal</b> burned in ${d.range} days` : `<b>${foodInt(d.avg)} ${d.unit}</b> a day on average, ${d.logged} day${d.logged === 1 ? '' : 's'} logged`;
  const what = p.size === 'day' ? '' : d.key === 'ex' ? ' in all' : ' a day';
  return `<b>${p.v == null ? 'Nothing' : `${foodInt(p.v)} ${d.unit}`}</b>${p.v == null ? '' : what} ${foodEsc(FC.pointName(p))}`;
}
const foodAt = (ev, n) => { const r = ev.currentTarget.querySelector('.food-cols').getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor((ev.clientX - r.left) / r.width * n))); };
function foodPlotAt(ev) {
  const d = _foodPlotted; if (!d) return;
  const i = foodAt(ev, d.pts.length);
  ev.currentTarget.querySelectorAll('.food-colx').forEach((c, j) => c.classList.toggle('on', j === i));
  document.getElementById('food-read').innerHTML = foodPlotRead(i);
}
function foodWeightPlot(w, st) {
  const goal = FC.num(st.prefs.goalWeight), unit = foodUnit();
  _foodWeighed = null;
  if (!w.length) return `<div class="food-empty">No weigh-ins in this time. Weigh in a few times a week and the trend shows up here.</div>`;
  const all = w.flatMap(p => [p.v, p.avg]).concat(goal ? [goal] : []), pad = Math.max(1, (Math.max(...all) - Math.min(...all)) * 0.12), lo = Math.min(...all) - pad, hi = Math.max(...all) + pad;
  const t0 = +FC.keyDate(w[0].date), t1 = Math.max(t0 + 864e5, +FC.keyDate(w[w.length - 1].date)), x = (p) => +((+FC.keyDate(p.date) - t0) / (t1 - t0) * 100).toFixed(2), y = (v) => +((v - lo) / (hi - lo) * 100).toFixed(2);
  _foodWeighed = { w, x: w.map(x), unit, goal };
  return `<div class="food-read" id="food-wread" aria-live="polite">${foodWeightRead(-1)}</div>
    <div class="food-plot food-wplot" role="img" aria-label="${foodEsc(foodWeightRead(-1).replace(/<[^>]+>/g, ' '))}" onpointerdown="foodWeightAt(event)" onpointermove="foodWeightAt(event)">
      <span class="food-grid" style="bottom:100%"><small>${FC.r1(hi)}</small></span><span class="food-grid" style="bottom:0"><small>${FC.r1(lo)}</small></span>
      <div class="food-cols"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${w.map((p, i) => `${i ? 'L' : 'M'}${x(p)} ${(100 - y(p.avg)).toFixed(2)}`).join('')}"/></svg>
        ${w.map(p => `<i class="food-wdot" style="left:${x(p)}%;bottom:${y(p.v)}%"></i>`).join('')}</div>
      ${goal ? `<span class="food-goalline" style="bottom:${y(goal)}%"></span>` : ''}</div>
    <div class="food-xl"><small>${foodShort(w[0].date)}</small><small>${foodShort(w[w.length - 1].date)}</small></div>
    <p class="food-key"><i class="solid"></i>7-day average<i class="dot"></i>Weigh-ins${goal ? `<i></i>Goal ${goal} ${unit}` : ''}</p>`;
}
function foodWeightRead(i) {
  const { w, unit, goal } = _foodWeighed, last = w[w.length - 1], p = w[i];
  if (p) return `<b>${p.v} ${unit}</b> ${foodEsc(FC.dayLabel(p.date))}, average ${p.avg}`;
  const left = goal ? FC.r1(Math.abs(last.avg - goal)) : 0;
  return `<b>${last.avg} ${unit}</b> 7-day average${goal ? (left < 0.5 ? ', at your goal' : `, ${left} ${unit} from your goal`) : ''}`;
}
function foodWeightAt(ev) {
  const d = _foodWeighed; if (!d) return;
  const r = ev.currentTarget.querySelector('.food-cols').getBoundingClientRect(), at = (ev.clientX - r.left) / r.width * 100;
  let i = 0; d.x.forEach((x, j) => { if (Math.abs(x - at) < Math.abs(d.x[i] - at)) i = j; });
  ev.currentTarget.querySelectorAll('.food-wdot').forEach((c, j) => c.classList.toggle('on', j === i));
  document.getElementById('food-wread').innerHTML = foodWeightRead(i);
}

// ===================== NUTRITION =====================
const foodNutSpan = () => { const to = foodNutDays === 1 ? foodDay() : FC.dayKey(); return [FC.addDays(to, 1 - foodNutDays), to]; };
function foodNutritionHtml(st) {
  const [from, to] = foodNutSpan(), g = st.nutGoals, r = FC.nutrientReport(st.days, from, to, g), v = (k) => r.rows[k].v || 0;
  const share = FC.macroShare({ p: v('p'), c: v('c'), f: v('f') }), want = FC.macroShare(g), meals = FC.mealShare(st.days, from, to);
  const row = (k) => {
    const x = r.rows[k], over = x.limit && x.goal && x.v > x.goal, pct = x.goal && x.v != null ? Math.min(100, x.v / x.goal * 100) : 0;
    return `<button class="food-nut" data-f="nut" data-k="${k}"><span class="food-nut-top"><span>${FC.NUT_INFO[k][0]}</span><b>${x.v == null ? '–' : x.v >= 1000 ? foodInt(x.v) : x.v}<i>${x.goal ? ` / ${foodInt(x.goal) === '0' || x.goal % 1 ? x.goal : foodInt(x.goal)}` : ''} ${FC.NUT_INFO[k][1]}</i></b></span>
      ${x.goal ? `<span class="food-bar${over ? ' over' : ''}"><span style="width:${pct}%"></span></span>` : ''}${x.have < r.foods || over ? `<small>${over ? `<em>${Math.round(x.v / x.goal * 100)}% of the limit</em>` : ''}${x.have < r.foods ? `known for ${x.have} of ${r.foods} foods` : ''}</small>` : ''}</button>`;
  };
  return `${foodProgSeg()}${foodSeg('nutdays', [[1, 'Day'], [7, '7 days'], [30, '30 days']], foodNutDays)}
    ${foodNutDays === 1 ? foodDayRow(foodDay()) : ''}
    ${r.foods ? '' : '<div class="food-card food-empty" style="padding:16px">Nothing logged here yet.</div>'}
    ${share ? `<section class="food-card food-pad"><div class="food-mealname">Calories<small>${foodInt(v('kcal'))} kcal${foodNutDays === 1 ? '' : ` a day, ${r.days} day${r.days === 1 ? '' : 's'} logged`}</small></div>
      <div class="food-split" role="img" aria-label="Protein ${share.p}%, carbs ${share.c}%, fat ${share.f}%">${['p', 'c', 'f'].map(k => (share[k] ? `<span class="food-${k}" style="flex:${share[k]}"></span>` : '')).join('')}</div>
      <div class="food-more">${['p', 'c', 'f'].map(k => `<div><span><span class="food-dot food-${k}"></span> ${FC.NUT_INFO[k][0]}</span><b>${share[k]}% <i>of ${want ? want[k] : '–'}% · ${foodInt(v(k))} g</i></b></div>`).join('')}</div></section>
    <section class="food-card food-pad"><div class="food-mealname">By meal</div>${meals.map(m => `<div class="food-nut"><span class="food-nut-top"><span>${m.name}</span><b>${foodInt(m.kcal)}<i> kcal · ${m.share}%</i></b></span><span class="food-bar"><span style="width:${m.share}%"></span></span></div>`).join('')}</section>
    ${FC.NUT_GROUPS.map(([name, list]) => `<section class="food-card food-pad"><div class="food-mealname">${name}</div>${list.map(row).join('')}</section>`).join('')}
    <p class="food-note">Restaurants and most labels don't publish vitamins, so those totals are at least this much. Tap a line to see which foods it came from, or to change its goal.</p>` : ''}`;
}
function foodNutHtml(p, head) {
  const st = foodStore, k = p.k, [from, to] = foodNutSpan(), info = FC.NUT_INFO[k], x = FC.nutrientReport(st.days, from, to, st.nutGoals).rows[k], list = FC.nutrientFoods(st.days, from, to, k, 12), std = FC.DAILY[k], own = (st.profile.nut || {})[k];
  return `<div class="food-top">${head(info[0])}</div><div class="food-scroll">
    <div class="food-dkcal"><b>${x.v == null ? '–' : x.v >= 1000 ? foodInt(x.v) : x.v}</b> ${info[1]}${foodNutDays === 1 ? '' : ' a day'}</div>
    ${foodSection('Most of it came from', list.map(f => `<div class="food-nut"><span class="food-nut-top"><span>${foodEsc(f.food.name)}</span><b>${foodAmount(k, f.v)}</b></span><span class="food-bar"><span style="width:${f.share}%"></span></span></div>`).join('')) || '<div class="food-empty">None of the foods logged here list it.</div>'}
    <label for="fn-goal">${FC.LIMITS.has(k) ? 'Daily limit' : 'Daily goal'} (${info[1]})</label><input id="fn-goal" class="form-input" type="text" inputmode="decimal" value="${own == null ? '' : own}" placeholder="${std || 'No goal'}">
    <p class="food-note">${std ? `Empty = ${std} ${info[1]}, the daily value on US food labels. 0 = no goal.` : 'There is no official daily value for this one. Empty = no goal.'}</p></div>
    <div class="sheet-actions food-actions"><button class="btn-primary" data-s="savenut">Save</button></div>`;
}

// ===================== RECIPES =====================
const foodHost = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return String(u).slice(0, 40); } };
function foodRecipesHtml(st) {
  const all = Object.values(st.foods).reverse(), rec = all.filter(f => f.src === 'recipe'), own = all.filter(f => f.src !== 'recipe'), meals = Object.values(st.meals).reverse(), asks = Object.entries(st.asks);
  const row = (f, sub, open, kcal) => `<div class="food-res"><button class="food-res-main" ${open}><span class="food-row-name">${foodEsc(f.name)}</span><span class="food-row-sub">${foodEsc(sub)}</span></button><span class="food-row-kcal">${foodInt(kcal)}</span><button class="food-round food-addbtn" data-f="logone" data-id="${f.id}" aria-label="Log ${foodEsc(f.name)}">${foodIcon.plus}</button></div>`;
  const card = (name, rows) => (rows ? `<section class="food-card food-pad"><div class="food-mealname">${name}</div>${rows}</section>` : '');
  return `<div class="food-two"><button class="btn-primary" data-f="newrecipe">New recipe</button><button class="btn-secondary" data-f="import">Import a recipe</button></div>
    ${asks.map(([id, a]) => `<div class="food-nudge"><button class="food-asktext" ${a.recipe ? `data-f="askopen" data-id="${id}"` : 'disabled'}><b>${a.recipe ? foodEsc(a.recipe.name) : foodEsc(foodHost(a.url))}</b>${a.recipe ? 'Ready. Tap to check it and save.' : a.err ? foodEsc(a.err) : 'Waiting for EngOrg on your PC.'}</button><button class="food-x" data-f="askdrop" data-id="${id}" aria-label="Remove">&times;</button></div>`).join('')}
    ${card('Recipes', rec.map(f => row(f, `${f.portions || 1} portion${f.portions === 1 ? '' : 's'} · ${foodInt(f.n.p)} g protein each`, `data-f="recipe" data-id="${f.id}"`, f.n.kcal)).join(''))}
    ${card('Saved meals', meals.map(m => row(m, `${m.items.length} item${m.items.length === 1 ? '' : 's'}`, `data-f="savedmeal" data-id="${m.id}"`, FC.sum(m.items.map(i => FC.nutrition(i.food, i.sv, i.q))).kcal)).join(''))}
    ${card('Your foods', own.map(f => row(f, [f.brand, FC.qtyText(f, 0, 1)].filter(Boolean).join(' · '), `data-f="ownfood" data-id="${f.id}"`, FC.nutrition(f, 0, 1).kcal)).join(''))}
    ${rec.length || meals.length || own.length || asks.length ? '' : '<div class="food-card food-empty" style="padding:16px">Put a recipe together from its ingredients, or import one from a link or its text. EngOrg works out the calories per portion.</div>'}`;
}
// The recipe being edited lives on its page of the sheet. While that page is open, the search adds
// ingredients to it instead of logging them (foodPut in food.js).
const foodInto = () => [...foodSheet.stack].reverse().find(x => x.type === 'recipe') || null;
const foodNewRecipe = (r) => ({ type: 'recipe', meal: foodDay() === FC.dayKey() ? FC.mealForTime() : 'dinner', r: { id: null, name: '', portions: 4, items: [], left: [], ...r } });
function foodRecipeHtml(p, head) {
  const r = p.r, f = FC.recipeFood({ ...r, name: r.name }), n = f.n, miss = r.items.filter(i => !i.food).length;
  return `<div class="food-top">${head(r.id ? 'Edit recipe' : 'New recipe')}</div><div class="food-scroll">
    <input id="fr-name" class="form-input" type="text" placeholder="Name of the recipe" value="${foodEsc(r.name)}" aria-label="Name">
    <div class="food-dkcal"><b>${foodInt(n.kcal)}</b> kcal a portion</div>
    <div class="food-d3">${[['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']].map(([k, name]) => `<div><b>${n[k] == null ? '–' : foodInt(n[k])}<i> g</i></b><span><span class="food-dot food-${k}"></span>${name}</span></div>`).join('')}</div>
    ${r.site ? `<label class="food-switch"><span>Use the website's numbers<small>It says ${foodInt(r.site.kcal)} kcal a portion. ${r.useSite ? 'The ingredients below are kept, but not counted.' : 'Now it\'s worked out from the ingredients.'}</small></span><span class="alarm-switch"><input type="checkbox" id="fr-site" ${r.useSite ? 'checked' : ''}><span class="alarm-switch-track"></span></span></label>` : ''}
    <label for="fr-por">Makes how many portions</label>
    <div class="food-step"><button class="food-round" data-s="portion" data-n="-1" aria-label="Fewer">&minus;</button><input id="fr-por" class="form-input" type="text" inputmode="decimal" value="${r.portions}" onfocus="this.select()"><button class="food-round" data-s="portion" data-n="1" aria-label="More">${foodIcon.plus}</button></div>
    <div class="food-label">Ingredients${miss ? ` <i>${miss} still to find</i>` : ''}</div>
    ${r.items.map((i, at) => { const known = !!i.food; return `<div class="food-res${known ? '' : ' miss'}"><button class="food-res-main" data-s="${known ? 'ing' : 'ingfind'}" data-i="${at}"><span class="food-row-name">${foodEsc(known ? i.food.name : i.line)}</span><span class="food-row-sub">${known ? foodEsc(FC.qtyText(i.food, i.sv, i.q)) + (i.line ? ` · ${i.rough ? 'check: ' : ''}${foodEsc(i.line)}` : '') : 'Nothing found. Tap to search for it.'}</span></button><span class="food-row-kcal">${known ? foodInt(FC.nutrition(i.food, i.sv, i.q).kcal) : ''}</span><button class="food-x" data-s="ingdel" data-i="${at}" aria-label="Remove">&times;</button></div>`; }).join('')}
    <button class="btn-secondary-full" data-s="addto" style="margin-top:12px">Add ingredients</button>
    ${r.left && r.left.length ? `<p class="food-note">Left out, no calories to speak of: ${foodEsc(r.left.join('; '))}</p>` : ''}
    ${r.url && /^https?:/i.test(r.url) ? `<p class="food-note">From <a href="${foodEsc(r.url)}" target="_blank" rel="noopener">${foodEsc(foodHost(r.url))}</a></p>` : ''}${foodCredit()}
    </div><div class="sheet-actions food-actions">${r.id ? '<button class="btn-danger-sm" data-s="recdel">Delete</button>' : ''}<button class="btn-secondary" data-s="recsave" data-log="1">Save and log</button><button class="btn-primary" data-s="recsave">Save</button></div>`;
}
function foodImportHtml(p, head) {
  return `<div class="food-top">${head('Import a recipe')}</div><div class="food-scroll">
    <label for="fi-url">Link to the recipe</label><div class="food-shead"><input id="fi-url" class="form-input" type="url" inputmode="url" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="https://…" value="${foodEsc(p.url || '')}"><button class="btn-primary food-inline" data-s="importurl">Get it</button></div>
    <p class="food-note" id="fi-msg">Your PC fetches the page, so EngOrg has to be open on it. If it isn't, the recipe will be waiting under Recipes once it is.</p>
    <label for="fi-text">Or paste the recipe's text</label><textarea id="fi-text" class="form-input" rows="9" placeholder="Name, how many it serves, and the ingredients, one on each line">${foodEsc(p.text || '')}</textarea>
    <p class="food-note">This works without the PC.</p></div>
    <div class="sheet-actions food-actions"><button class="btn-secondary" data-s="importpaste">Paste</button><button class="btn-primary" data-s="importtext">Read the text</button></div>`;
}
function foodImportMsg(t) { const m = document.getElementById('fi-msg'); if (m) m.textContent = t; }
function foodOpenDraft(r, ask) {
  if (ask) foodStore.dropAsk(ask);
  const page = foodNewRecipe(FC.draftRecipe(r));
  if (foodPage() && foodPage().type === 'import') { foodSheet.stack.pop(); foodSheet.stack.push(page); foodPaint(); } else foodOpen(page);
}
// The PC's answer arrives through the sync while the sheet is open.
function foodAskCheck() {
  const ov = document.getElementById('food-overlay'), p = foodPage(); if (!p || p.type !== 'import' || !p.ask || ov.classList.contains('hidden')) return;
  const a = foodStore.asks[p.ask]; if (!a) return;
  if (a.recipe) foodOpenDraft(a.recipe, p.ask);
  else if (a.err) { foodStore.dropAsk(p.ask); p.ask = null; foodImportMsg(a.err + ' Copy the recipe\'s text and paste it below instead.'); }
}
function foodSavedMealHtml(p, head) {
  const m = foodStore.meals[p.id] || { name: '', items: [] }, t = FC.sum(m.items.map(i => FC.nutrition(i.food, i.sv, i.q)));
  return `${head(m.name)}<div class="food-dkcal"><b>${foodInt(t.kcal)}</b> kcal</div>${m.items.map(i => `<div class="food-row"><span class="food-row-main"><span class="food-row-name">${foodEsc(i.food.name)}</span><span class="food-row-sub">${foodEsc(FC.qtyText(i.food, i.sv, i.q))}</span></span><span class="food-row-kcal">${foodInt(FC.nutrition(i.food, i.sv, i.q).kcal)}</span></div>`).join('')}
    <div class="sheet-actions"><button class="btn-danger-sm" data-s="mealdel">Delete</button><button class="btn-primary" data-s="logmeal" data-id="${foodEsc(p.id)}">Log it</button></div>`;
}

// ===================== EXERCISE =====================
function foodExerciseRow(st, day) {
  const list = FC.dayExercise(day), h = day.health, sum = FC.burned(day), names = list.map(x => x.name).concat(h && h.steps ? [`${foodInt(h.steps)} steps`] : []).join(', ');
  return foodLine('Exercise', sum ? `<span class="food-row-sub">${foodEsc(names || 'Apple Health')}${st.goals.ex ? '' : ', not added to your calories'}</span>` : '', sum, 'data-f="exercise"', 'data-f="exercise"', 'Add exercise');
}
const foodExToday = () => { const d = foodStore.day(foodDay()), h = d.health; return foodSection('Logged', FC.dayExercise(d).map(x => `<button class="food-row" data-s="exone" data-id="${x.id}"><span class="food-row-main"><span class="food-row-name">${foodEsc(x.name)}</span><span class="food-row-sub">${foodEsc(FC.exerciseText(x))}</span></span><span class="food-row-kcal">${foodInt(x.kcal)}</span></button>`).join('')
  + (h ? `<div class="food-row"><span class="food-row-main"><span class="food-row-name">Apple Health</span><span class="food-row-sub">${h.steps ? foodInt(h.steps) + ' steps. ' : ''}The higher of this and what you log counts.</span></span><span class="food-row-kcal">${foodInt(h.kcal)}</span></div>` : '')); };
let _foodEx = [];
const foodKg = () => foodStore.bodyKg() || 77;
function foodExerciseHtml(p, head) {
  const g = foodStore.goals, calc = foodStore.prefs.calc || {}, twice = g.ex && calc.activity >= 1.375;
  return `<div class="food-top">${head('Exercise')}<div class="food-field">${foodIcon.search}<input id="food-xq" type="text" inputmode="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Find an exercise" value="${foodEsc(p.f || '')}"></div></div>
    <div class="food-scroll"><div id="food-xlist">${foodExerciseList(p)}</div>
    <label class="food-switch"><span>Add exercise to my calories<small>${twice ? 'Your goal was worked out with regular exercise already in it, so this counts some of it twice. Turn this off, or work your goal out again with “Mostly sitting”.' : 'What you burn can be eaten on top of your daily goal.'}</small></span><span class="alarm-switch"><input type="checkbox" id="fe-count" ${g.ex ? 'checked' : ''}><span class="alarm-switch-track"></span></span></label></div><div class="food-added" id="food-added" hidden></div>`;
}
function foodExerciseList(p) {
  _foodEx = [];
  const q = (p.f || '').trim(), kg = foodKg();
  const row = (x, amount) => { const i = _foodEx.push({ x, amount }) - 1, kcal = x.met ? FC.exerciseKcal(x, amount, kg) : x.kcal;
    return `<div class="food-res"><button class="food-res-main" data-s="expick" data-i="${i}"><span class="food-row-name">${foodEsc(x.name)}</span><span class="food-row-sub">${foodEsc(FC.exerciseText({ ...x, amount }))}</span></button><span class="food-row-kcal">${foodInt(kcal)}</span><button class="food-round food-addbtn" data-s="exquick" data-i="${i}" aria-label="Add ${foodEsc(x.name)}">${foodIcon.plus}</button></div>`; };
  const rows = (list) => list.map(x => row(x, x.steps ? 5000 : 30)).join(''), own = '<button class="food-tile" data-s="exown"><span>Type the calories, from a watch or machine</span>' + foodIcon.next + '</button>';
  if (q) { const hit = FC.searchExercises(q); return (hit.length ? foodSection('Matches', rows(hit)) : '<div class="food-empty">Not in the list.</div>') + own; }
  return foodExToday() + own + foodSection('Usual', FC.usualExercises(foodStore.days).map(x => row(x, x.amount)).join('')) + foodSection('All', rows(FC.EXERCISES));
}
function foodExOneHtml(p, head) {
  const x = p.x, kg = foodStore.bodyKg(), chips = x.steps ? [2000, 5000, 8000, 10000] : [15, 20, 30, 45, 60, 90];
  return `<div class="food-top">${head(p.id ? 'Edit' : 'Add exercise')}</div><div class="food-scroll">
    ${x.met ? `<div class="food-dname">${foodEsc(x.name)}</div>` : `<label for="fe-name">What did you do?</label><input id="fe-name" class="form-input" type="text" value="${foodEsc(x.name || '')}" placeholder="Workout">`}
    <label for="fe-kcal">Calories burned</label><input id="fe-kcal" class="form-input food-big" type="text" inputmode="numeric" value="${p.kcal || ''}" placeholder="0" onfocus="this.select()">
    <label for="fe-q">${x.steps ? 'How many steps' : `Minutes${x.met ? '' : ' (optional)'}`}</label>
    <div class="food-step"><button class="food-round" data-s="exstep" data-n="-1" aria-label="Less">&minus;</button><input id="fe-q" class="form-input" type="text" inputmode="numeric" value="${p.amount || ''}" onfocus="this.select()"><button class="food-round" data-s="exstep" data-n="1" aria-label="More">${foodIcon.plus}</button></div>
    <div class="food-chips">${chips.map(v => `<button class="food-chip small" data-s="exset" data-n="${v}">${foodInt(v)}</button>`).join('')}</div>
    <p class="food-note">${x.met ? `An estimate for ${kg ? `your weight (${foodUnit() === 'kg' ? FC.r1(kg) + ' kg' : foodInt(kg / 0.45359237) + ' lb'})` : '170 lb; add your weight to make it yours'}. Like a watch's active calories, it leaves out what you'd burn sitting still. Type over it if you have a better number.` : 'Use the active calories, not the total, if your watch shows both.'}</p>
    </div><div class="sheet-actions food-actions">${p.id ? '<button class="btn-danger-sm" data-s="exdel">Delete</button>' : ''}<button class="btn-primary" data-s="exsave">${p.id ? 'Save' : 'Add'}</button></div>`;
}
function foodExLive(p) { // the calories follow the minutes until they're typed by hand
  if (p.x.met && !p.typed) { p.kcal = FC.exerciseKcal(p.x, p.amount, foodKg()); document.getElementById('fe-kcal').value = p.kcal || ''; }
}
function foodAddExercise(x, amount, kcal) {
  const st = foodStore, date = foodDay(), id = st.addExercise(date, { ...x, amount, kcal });
  foodToast(`${x.name || 'Exercise'} · ${foodInt(kcal)} kcal`, () => st.removeExercise(date, id));
}

// ===================== FASTING =====================
const foodClock = (d) => { const k = FC.dayKey(d), t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); return k === FC.dayKey() ? t : `${FC.dayLabel(k)}, ${t}`; };
const foodLocalTime = (d) => `${FC.dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function foodFastTile(st) {
  const f = FC.fastNow(st.prefs.fast);
  return `<button class="food-card food-mini" data-f="fast"><span class="food-mini-title">Fasting</span>${f ? `<b id="ff-tile">${FC.hoursText(f.gone)}</b><small id="ff-tile2">${f.done ? 'Goal reached' : `until ${foodEsc(foodClock(f.end))}`}</small>` : '<b class="food-muted">Tap to start</b>'}</button>`;
}
function foodFastHtml(p, head) {
  const st = foodStore, f = FC.fastNow(st.prefs.fast), h = f ? st.prefs.fast.hours : p.hours || FC.num(st.prefs.fastHours) || 16, s = FC.fastStats(st.fasts), C = 2 * Math.PI * 52, ate = f ? null : FC.lastAte(st.days);
  const pick = `<div class="food-chips">${[...new Set(FC.FASTS.concat(h))].sort((a, b) => a - b).map(v => `<button class="food-chip small${v === h ? ' on' : ''}" data-s="fasthours" data-n="${v}" aria-pressed="${v === h}">${v} h</button>`).join('')}<button class="food-chip small" data-s="fasthours">Other</button></div>`;
  return `<div class="food-top">${head('Fasting')}</div><div class="food-scroll">
    ${f ? `<div class="food-ring food-fastring${f.done ? ' done' : ''}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="food-ring-bg" cx="60" cy="60" r="52"/><circle class="food-ring-fg" id="ff-ring" cx="60" cy="60" r="52" stroke-dasharray="${C * f.part} ${C}"/></svg><div class="food-ring-num"><b id="ff-gone">${FC.hoursText(f.gone)}</b><span id="ff-left">${foodFastLeft(f)}</span></div></div>
      <label>Goal</label>${pick}
      <label for="ff-start">Started</label><input id="ff-start" class="form-input" type="datetime-local" value="${foodLocalTime(f.start)}" max="${foodLocalTime(new Date())}">
      <button class="btn-primary-full" data-s="fastend" style="margin-top:16px">End the fast</button><button class="food-link danger" data-s="fastdrop">Cancel it, don't keep it</button>`
    : `<label>How long</label>${pick}
      <button class="btn-primary-full" data-s="faststart" style="margin-top:16px">Start now, until ${foodEsc(foodClock(new Date(Date.now() + h * 36e5)))}</button>
      ${ate ? `<button class="btn-secondary-full" data-s="faststart" data-at="${ate.toISOString()}" style="margin-top:10px">Start from my last meal, ${foodEsc(foodClock(ate))}</button>` : ''}`}
    ${foodPushNote('You get a notification when you reach the goal')}
    ${s.list.length ? `<div class="food-tiles" style="margin-top:18px"><div class="food-tilebox"><span>Average</span><b>${s.avg} h</b><small>last ${Math.min(7, s.list.length)}</small></div><div class="food-tilebox"><span>Longest</span><b>${s.best} h</b><small>&nbsp;</small></div><div class="food-tilebox"><span>Goal reached</span><b>${s.hit} of ${s.list.length}</b><small>&nbsp;</small></div></div>
      ${foodSection('History', s.list.slice(0, 14).map(x => `<div class="food-res"><span class="food-res-main"><span class="food-row-name">${x.h} hours</span><span class="food-row-sub">${foodEsc(foodClock(new Date(x.end)))} · goal ${x.hours} h</span></span><button class="food-x" data-s="fastdel" data-id="${x.id}" aria-label="Remove">&times;</button></div>`).join(''))}` : ''}
    <p class="food-note">Fasting isn't for everyone. Ask a doctor first if you're under 18, pregnant, diabetic, on medicine you take with food, or have had an eating disorder.</p></div>`;
}
const foodFastLeft = (f) => (f.done ? 'goal reached' : `${FC.hoursText(f.goal - f.gone)} to go`);
function foodFastTick() { // twice a minute, only the numbers
  const f = foodStore && FC.fastNow(foodStore.prefs.fast); if (!f || document.hidden) return;
  const set = (id, t) => { const e = document.getElementById(id); if (e) e.textContent = t; };
  set('ff-tile', FC.hoursText(f.gone)); set('ff-tile2', f.done ? 'Goal reached' : `until ${foodClock(f.end)}`); set('ff-gone', FC.hoursText(f.gone)); set('ff-left', foodFastLeft(f));
  const ring = document.getElementById('ff-ring'), C = 2 * Math.PI * 52; if (ring) ring.setAttribute('stroke-dasharray', `${C * f.part} ${C}`);
}

// ===================== REMINDERS =====================
// They are the app's own alarms (settings.alarms), sent by the server, so they arrive with the app closed.
const foodAlarms = () => ((typeof data !== 'undefined' && data.settings && data.settings.alarms) || []);
const foodAlarmDoc = (uid) => db.collection('users').doc(uid).collection('data').doc('settings');
function foodSaveAlarms(list) {
  const uid = auth.currentUser && auth.currentUser.uid;
  if (!uid || !Object.keys(data.settings || {}).length) { foodToast('Still loading your settings. Try again in a moment.'); return false; }
  data.settings.alarms = list;
  foodAlarmDoc(uid).set({ alarms: list, _updatedAt: firebase.firestore.FieldValue.serverTimestamp(), _source: 'pwa' }, { merge: true }).catch(e => console.error('Reminders:', e));
  return true;
}
// A meal that's logged needs no reminder today. Runs after every change to the log. The list is read
// from the server first, so an old copy on this phone never brings back alarms changed elsewhere.
let _foodTidyT = null;
function foodTidySoon() {
  clearTimeout(_foodTidyT);
  _foodTidyT = setTimeout(async () => {
    const uid = auth.currentUser && auth.currentUser.uid; if (!foodStore || !uid || !FC.tidyReminders(foodAlarms(), foodStore)) return;
    try { const now = await foodAlarmDoc(uid).get({ source: 'server' }), list = now.exists && now.data().alarms, next = Array.isArray(list) && foodStore && FC.tidyReminders(list, foodStore); if (next) foodSaveAlarms(next); } catch (e) { /* offline: the next change tries again */ }
  }, 1500);
}
const foodTime12 = (t) => { const [h, m] = String(t).split(':').map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
function foodRemindTile() {
  const on = foodAlarms().filter(FC.isFoodAlarm).sort((a, b) => a.time.localeCompare(b.time));
  return `<button class="food-card food-mini" data-f="remind"><span class="food-mini-title">Reminders</span>${on.length ? `<b>${on.length} on</b><small>${foodEsc(on.map(a => foodTime12(a.time)).join(', '))}</small>` : '<b class="food-muted">Tap to set</b>'}</button>`;
}
function foodPushNote(ok) {
  const has = typeof Notification !== 'undefined', on = has && Notification.permission === 'granted';
  if (on) return `<p class="food-note">${ok}, with the app closed too.</p>`;
  if (typeof NATIVE_AUTH !== 'undefined' && NATIVE_AUTH && !has) return '<p class="food-note"><b>The Android app can\'t show notifications.</b> They arrive on your other devices: the PC, and an iPhone or browser where you turned them on.</p>';
  if (!has || Notification.permission === 'denied') return `<p class="food-note"><b>Notifications are off here.</b> ${has ? 'Allow them for EngOrg in this device\'s settings.' : 'On an iPhone, add the app to your Home Screen and open it from there first.'}</p>`;
  return `<div class="food-nudge" style="margin:14px 0"><span><b>Notifications are off</b>${ok} once they're on.</span><button class="food-pill" data-s="pushon">Turn on</button></div>`;
}
function foodRemindHtml(p, head) {
  return `<div class="food-top">${head('Reminders')}</div><div class="food-scroll">
    ${FC.REMINDERS.map(([k, name, time]) => { const a = FC.getReminder(foodAlarms(), k); return `<div class="food-remind"><span>${name}</span><input type="time" id="fm-t-${k}" class="form-input" value="${a ? a.time : time}" aria-label="${name} time"><label class="alarm-switch"><input type="checkbox" id="fm-on-${k}" ${a ? 'checked' : ''} aria-label="${name} reminder"><span class="alarm-switch-track"></span></label></div>`; }).join('')}
    <p class="food-note">Only when it isn't logged yet: once lunch is in, the lunch reminder stays quiet that day.</p>${foodPushNote('Reminders reach this phone')}</div>`;
}

// ===================== TAPS AND TYPING =====================
function foodPagesTap(d) { // on the page
  const st = foodStore;
  switch (d.f) {
    case 'tab': foodTab = d.v; if (d.v === 'progress') st.loadFrom(FC.addDays(FC.dayKey(), 1 - foodRange)); render(); { const c = document.getElementById('app-content'); if (c) c.scrollTop = 0; } break;
    case 'range': foodRange = +d.v; st.loadFrom(FC.addDays(FC.dayKey(), 1 - foodRange)); render(); break;
    case 'plot': foodPlot = d.v; render(); break;
    case 'nutdays': foodNutDays = +d.v; render(); break;
    case 'nut': foodOpen({ type: 'nut', k: d.k }); break;
    case 'newrecipe': foodOpen(foodNewRecipe()); break;
    case 'import': foodOpen({ type: 'import' }); break;
    case 'askopen': { const a = st.asks[d.id]; if (a && a.recipe) foodOpenDraft(a.recipe, d.id); break; }
    case 'askdrop': st.dropAsk(d.id); break;
    case 'recipe': foodEditRecipe(st.foods[d.id]); break;
    case 'savedmeal': foodOpen({ type: 'savedmeal', id: d.id, meal: FC.mealForTime() }); break;
    case 'ownfood': { const f = st.foods[d.id]; if (f) foodOpen({ type: 'detail', food: f, sv: 0, q: FC.defaultQty(f, 0), meal: FC.mealForTime() }); break; }
    case 'logone': {
      const meal = foodDay() === FC.dayKey() ? FC.mealForTime() : 'snacks', m = st.meals[d.id], f = st.foods[d.id], date = foodDay();
      if (f) foodLog(f, 0, FC.defaultQty(f, 0), meal);
      else if (m) { const ids = st.logMeal(date, meal, m); foodToast(`${m.name} added to ${foodMealName(meal).toLowerCase()}`, () => ids.forEach(id => st.removeEntry(date, id))); } break;
    }
    case 'exercise': foodOpen({ type: 'exercise' }); break;
    case 'exone': { const x = ((st.day(foodDay()).exercise) || {})[d.id]; if (x) foodOpen({ type: 'exone', id: d.id, x, amount: x.amount, kcal: x.kcal, typed: !x.met }); break; }
    case 'fast': foodOpen({ type: 'fast' }); break;
    case 'remind': foodOpen({ type: 'remind' }); break;
  }
}
function foodEditRecipe(f) {
  if (!f) return;
  foodOpen(foodNewRecipe({ id: f.id, name: f.name, portions: f.portions || 1, items: (f.items || []).map(i => ({ ...i })), ...(f.url ? { url: f.url } : {}), ...(f.site ? { site: f.site } : {}), useSite: !!f.useSite }));
}
const foodField = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
const foodRepaint = () => { const b = document.querySelector('#food-sheet .food-scroll'), y = b ? b.scrollTop : 0; foodPaint(); const n = document.querySelector('#food-sheet .food-scroll'); if (n) n.scrollTop = y; };
async function foodPagesSheet(d, p) { // on the sheet
  const st = foodStore, date = foodDay();
  switch (d.s) {
    case 'savenut': st.setNutGoal(p.k, foodField('fn-goal').replace(',', '.')); foodClose(); break;
    // recipes
    case 'portion': p.r.portions = Math.max(1, Math.round(FC.num(p.r.portions)) + +d.n); foodRepaint(); break;
    case 'ing': { const i = p.r.items[+d.i]; foodOpen({ type: 'detail', food: i.food, sv: i.sv, q: i.q, ing: +d.i }); break; }
    case 'ingdel': p.r.items.splice(+d.i, 1); foodRepaint(); break;
    case 'ingfind': { const name = FC.parseIngredient(p.r.items[+d.i].line).name; foodOpen({ type: 'add', q: name, slot: +d.i }); break; }
    case 'addto': { p.fresh = []; foodOpen({ type: 'add', q: '' }); const i = document.getElementById('food-q'); if (i) i.focus({ preventScroll: true }); break; }
    case 'torecipe': while (foodPage() && foodPage().type !== 'recipe') foodSheet.stack.pop(); foodPaint(); break;
    case 'recsave': {
      if (!p.r.name.trim()) { const i = document.getElementById('fr-name'); i.focus(); break; }
      if (!p.r.items.some(i => i.food) && !p.r.useSite) { foodToast('Add at least one ingredient'); break; }
      const f = st.saveFood(FC.recipeFood({ ...p.r, name: p.r.name.trim() })); foodClose();
      if (d.log) foodLog(f, 0, 1, p.meal); else foodToast(`Saved “${f.name}”`); break;
    }
    case 'recdel': if (confirm('Delete this recipe? Days you already logged keep it.')) { st.deleteFood(p.r.id); foodClose(); } break;
    case 'mealdel': if (confirm('Delete this saved meal?')) { st.deleteMeal(p.id); foodClose(); } break;
    case 'importurl': {
      let u = foodField('fi-url'); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
      if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u)) { document.getElementById('fi-url').focus(); foodImportMsg('That doesn\'t look like a link.'); break; }
      p.url = u; const ask = p.ask = st.askRecipe(u); foodImportMsg('Asking your PC…');
      setTimeout(() => { if (p.ask === ask && foodPage() === p) foodImportMsg('Your PC isn\'t answering, so EngOrg is probably closed there. The recipe will be waiting under Recipes when it\'s back, or paste the text below now.'); }, 25000); break;
    }
    case 'importpaste': {
      let t = ''; try { t = (await navigator.clipboard.readText()).trim(); } catch (e) { foodImportMsg('Hold a finger in the box and choose Paste.'); break; }
      if (foodPage() !== p || !t) break;
      if (/^https?:\/\/\S+$/i.test(t)) { document.getElementById('fi-url').value = t; await foodPagesSheet({ s: 'importurl' }, p); } else document.getElementById('fi-text').value = t; break;
    }
    case 'importtext': {
      const r = FC.parseRecipeText(foodField('fi-text')); if (!r) { document.getElementById('fi-text').focus(); break; }
      await FC.loadMore(); if (foodPage() === p) foodOpenDraft(r); break;
    }
    // exercise
    case 'exone': { const x = (st.day(date).exercise || {})[d.id]; if (x) foodOpen({ type: 'exone', id: d.id, x, amount: x.amount, kcal: x.kcal, typed: !x.met }); break; }
    case 'expick': { const e = _foodEx[+d.i]; foodOpen({ type: 'exone', x: { name: e.x.name, ...(e.x.met ? { met: e.x.met } : {}), ...(e.x.steps ? { steps: true } : {}) }, amount: e.amount, kcal: e.x.met ? FC.exerciseKcal(e.x, e.amount, foodKg()) : e.x.kcal }); break; }
    case 'exquick': { const e = _foodEx[+d.i]; foodAddExercise({ name: e.x.name, met: e.x.met, steps: e.x.steps }, e.amount, e.x.met ? FC.exerciseKcal(e.x, e.amount, foodKg()) : e.x.kcal); foodClose(); break; }
    case 'exown': foodOpen({ type: 'exone', x: { name: (p.f || '').trim() }, amount: 0, kcal: 0, typed: true }); { const i = document.getElementById('fe-kcal'); if (i) i.focus({ preventScroll: true }); } break;
    case 'exstep': { const by = p.x.steps ? 500 : 5; p.amount = Math.max(0, FC.num(p.amount) + by * +d.n); document.getElementById('fe-q').value = p.amount; foodExLive(p); break; }
    case 'exset': p.amount = +d.n; document.getElementById('fe-q').value = p.amount; foodExLive(p); break;
    case 'exsave': {
      const x = { ...p.x, name: p.x.met ? p.x.name : foodField('fe-name') || 'Workout' };
      if (!(p.kcal > 0)) { document.getElementById('fe-kcal').focus(); break; }
      if (p.id) st.updateExercise(date, p.id, { name: x.name, amount: FC.num(p.amount), kcal: Math.round(p.kcal) }); else foodAddExercise(x, FC.num(p.amount), Math.round(p.kcal));
      foodClose(); break;
    }
    case 'exdel': { const x = st.removeExercise(date, p.id), id = p.id; foodClose(); if (x) foodToast('Deleted', () => st.restoreExercise(date, id, x)); break; }
    // fasting
    case 'fasthours': {
      let h = +d.n; if (!h) { h = FC.num(prompt('How many hours? (up to 24)') || ''); if (!(h >= 1 && h <= 24)) break; }
      const f = st.prefs.fast; if (f) st.startFast(h, f.start); else p.hours = h; foodRepaint(); break;
    }
    case 'faststart': st.startFast(p.hours || FC.num(st.prefs.fastHours) || 16, d.at ? new Date(d.at) : new Date()); foodRepaint(); break;
    case 'fastend': { const f = st.prefs.fast, id = st.endFast(); foodRepaint(); foodToast(id ? `Fast ended after ${FC.hoursText(Date.now() - Date.parse(f.start))}` : 'Fast cancelled'); break; }
    case 'fastdrop': { const f = st.prefs.fast, id = st.endFast(); if (id) st.deleteFast(id); foodRepaint(); foodToast('Fast cancelled', () => st.startFast(f.hours, f.start)); break; }
    case 'fastdel': { const f = st.deleteFast(d.id); foodRepaint(); foodToast('Deleted', () => { st.restoreFast(d.id, f); if (foodPage() === p) foodRepaint(); }); break; }
    case 'pushon': { const ok = await Notification.requestPermission(); if (ok === 'granted') await subscribeToPush(auth.currentUser.uid); if (foodPage() === p) foodRepaint(); break; }
  }
}
function foodPagesInput(p, t, ev) {
  if (t.id === 'fr-name') p.r.name = t.value;
  else if (t.id === 'fr-por' && ev.type === 'change') { p.r.portions = Math.max(0.25, FC.num(t.value.replace(',', '.')) || 1); foodRepaint(); }
  else if (t.id === 'fr-site' && ev.type === 'change') { p.r.useSite = t.checked; foodRepaint(); }
  else if (t.id === 'food-xq') { if (p.f === t.value) return; p.f = t.value; document.getElementById('food-xlist').innerHTML = foodExerciseList(p); }
  else if (t.id === 'fe-count' && ev.type === 'change') { foodStore.setPref('exCount', t.checked); }
  else if (t.id === 'fe-kcal') { p.kcal = FC.num(t.value.replace(',', '')); p.typed = true; }
  else if (t.id === 'fe-q') { p.amount = Math.max(0, FC.num(t.value.replace(',', ''))); foodExLive(p); }
  else if (t.id === 'ff-start' && ev.type === 'change') { const d = new Date(t.value); if (+d && +d <= Date.now() && Date.now() - d < 72 * 36e5) foodStore.startFast(foodStore.prefs.fast.hours, d); foodRepaint(); }
  else if (/^fm-(t|on)-/.test(t.id) && ev.type === 'change') {
    const k = t.id.replace(/^fm-(t|on)-/, ''), on = document.getElementById('fm-on-' + k), time = document.getElementById('fm-t-' + k).value;
    const next = FC.setReminder(foodAlarms(), k, { on: on.checked, time }); if (!foodSaveAlarms(FC.tidyReminders(next, foodStore) || next)) on.checked = false; else if (currentView === 'food') render();
  }
}
