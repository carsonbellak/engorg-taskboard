/* What Food works out by itself: what to order with the calories left, the weight plan and what it
   learns from the weigh-ins, better swaps, a typed or spoken sentence, and patterns.
   No DOM. renderer/food-smart.js and pwa/food-smart.js are the same file: change both. */
const FoodSmart = (() => {
  const FC = typeof FoodCore !== 'undefined' ? FoodCore : require('./food-core.js');
  const { num, r1, addDays, dayKey, keyDate, dayEntries, dayTotal, nutrition, defaultQty } = FC;
  const LB_KCAL = 3500, days_ = (a, b) => Math.round((keyDate(b) - keyDate(a)) / 864e5);
  const plain = (s) => String(s || '').toLowerCase().replace(/['’.®™]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();

  // ---------------------------------------------------------------- what should I eat right now?
  const NOT_FOOD = /beverage|dessert|topping|baked goods/i;
  const NOT_ONE = /\bkids?\b|happy meal|catering|family|platter|\btray\b|bucket|party|\bdozen\b|sauce$|dressing|\bcup of\b/i;
  const DRINK = /\b(tea|lemonade|coffee|latte|frapp|mocha|smoothie|shake|juice|refresher|soda|water|milk|cappuccino|americano|macchiato|cocoa|chocolate jug|mcflurry|frosty|margarita)\b/i;
  const MORNING = /breakfast|biscuit|mcmuffin|mcgriddle|hotcake|pancake|waffle(?! (potato )?(fries|chips))|omelet|oatmeal|egg white grill|scramble|chicken minis|hash ?brown|croissan|bagel|french toast|\begg\b(?! roll| drop)|griddle/i;
  const PIECES = /(\d+)[ -]*(?:count|ct|pc|pieces?)\b|(?:count|pieces?)[ -]*(\d+)/i;
  const one = (f) => nutrition(f, 0, defaultQty(f, 0));
  // 'main', 'side' or null (a drink, a dessert, a sauce, food for several people).
  function dishRole(f) {
    const n = f.n || {}, kcal = num(n.kcal), m = PIECES.exec(f.name), pieces = m ? +(m[1] || m[2]) : 0;
    if (n.p == null || NOT_ONE.test(f.name) || NOT_FOOD.test(f.cat) || DRINK.test(f.name) || pieces > 12) return null;
    if (/appetizer|side|fried potato|soup/i.test(f.cat)) return kcal >= 40 && kcal <= 450 ? 'side' : null;
    if (/pizza/i.test(f.cat)) return kcal >= 100 ? 'main' : null;
    return kcal >= 180 ? 'main' : kcal >= 40 ? 'side' : null;
  }
  // How much of what's left this meal may use: all of it in the evening, a share before that, so
  // lunch doesn't eat up dinner.
  function mealRoom(left, day, now = new Date()) {
    const h = now.getHours() + now.getMinutes() / 60, had = (m) => dayEntries(day, m).length > 0;
    const share = h >= 16 || had('dinner') ? 1 : h < 10.75 ? (had('breakfast') ? 0.45 : 0.3) : had('lunch') ? 0.4 : 0.5;
    return { kcal: Math.max(0, Math.round(num(left.kcal) * share)), p: Math.max(0, Math.round(num(left.p) * share)), share, morning: h >= 4 && h < 10.75 };
  }
  function fit(n, room) {
    if (n.kcal > room.kcal || n.kcal < Math.min(200, room.kcal * 0.4)) return -1;
    const protein = room.p > 0 ? Math.min(1, num(n.p) / room.p) : 0.7, full = Math.min(1, n.kcal / (room.kcal * 0.85));
    return protein * 3 + full * 1.2 + Math.min(1, num(n.fb) / 8) * 0.3 - Math.max(0, num(n.na) - 1500) / 2500;
  }
  // The best sensible orders on one menu: one main, with at most one side (pizza: up to 3 slices).
  function orders(menu, room, limit = 3) {
    const mains = [], sides = [];
    for (const f of menu) { const r = dishRole(f); if (!r || MORNING.test(f.name) !== !!room.morning) continue; (r === 'main' ? mains : sides).push({ f, n: one(f) }); }
    const out = [];
    const add = (items) => { const n = FC.sum(items.map(i => i.n)), s = fit(n, room); if (s > 0) out.push({ items: items.map(i => ({ food: i.f, sv: 0, q: i.q || 1, n: i.n })), n, score: s - (items.length - 1) * 0.25 }); };
    for (const m of mains) {
      if (/pizza/i.test(m.f.cat)) { for (const q of [1, 2, 3]) add([{ f: m.f, q, n: nutrition(m.f, 0, q) }]); continue; }
      add([m]);
      for (const s of sides) if (m.n.kcal + s.n.kcal <= room.kcal) add([m, s]);
    }
    out.sort((a, b) => b.score - a.score);
    const used = new Set(), best = [];
    for (const o of out) { const k = plain(o.items[0].food.name.split(',')[0]); if (used.has(k)) continue; used.add(k); best.push(o); if (best.length >= limit) break; }
    return best;
  }
  // One order per restaurant. The user's own places (picked, then most used) come first.
  function whatToEat({ left, day, days, places = [], now = new Date(), limit = 12 }) {
    const room = mealRoom(left, day, now); if (room.kcal < 80) return { room, home: [], out: [] };
    const mine = [...new Set([...places, ...FC.usedChains(days).map(c => c.name)])], list = [];
    for (const c of FC.CHAINS) {
      const menu = FC.freshMenu(c); if (!menu) continue;
      const best = orders(menu, room, 1)[0], rank = mine.indexOf(c.name);
      if (best) list.push({ chain: c, mine: rank >= 0, rank: rank < 0 ? 99 : rank, ...best });
    }
    list.sort((a, b) => a.rank - b.rank || b.score - a.score);
    const home = FC.usualFoods(days, null, dayKey(now), 80).filter(u => u.food.src !== 'menu')
      .map(u => ({ ...u, score: fit(u.n || {}, room) })).filter(u => u.score > 0.8).sort((a, b) => b.score - a.score).slice(0, 4);
    return { room, home, out: list.slice(0, limit) };
  }

  // ---------------------------------------------------------------- the weight plan
  const floorOf = (sex) => (sex === 'f' ? 1200 : 1500);
  const healthyLow = (inches) => Math.ceil(18.5 * inches * inches / 703); // BMI 18.5, in lb
  const toLb = (v, unit) => num(v) * (unit === 'kg' ? 2.20462262 : 1);
  const fromLb = (v, unit) => r1(unit === 'kg' ? v * 0.45359237 : v);
  const weighIns = (weights, unit) => Object.entries(weights || {}).filter(([, v]) => num(v) > 0).map(([date, v]) => ({ date, lb: toLb(v, unit) })).sort((a, b) => a.date.localeCompare(b.date));
  // Where the weight really is: the mean of the last week's weigh-ins, since one morning can be 3 lb off.
  function weightNow(weights, unit) {
    const w = weighIns(weights, unit); if (!w.length) return null;
    const last = w[w.length - 1], near = w.filter(x => days_(x.date, last.date) <= 6);
    return near.reduce((s, x) => s + x.lb, 0) / near.length;
  }
  const hasHealth = (days, today = dayKey()) => { for (let i = 0; i < 7; i++) { const h = (days[addDays(today, -i)] || {}).health; if (h && num(h.kcal) > 0) return true; } return false; };
  // What this body really burns on a day without exercise: what was eaten, corrected by what the scale
  // did. Needs two weeks; trusted more with each week, never further than 25% from the formula.
  function learnBurn({ days, weights, unit, formula, today = dayKey() }) {
    const from = addDays(today, -28), w = weighIns(weights, unit).filter(x => x.date >= from && x.date <= today);
    const need = (why) => ({ ready: false, why, weighIns: w.length });
    if (w.length < 5 || days_(w[0].date, w[w.length - 1].date) < 13) return need('weigh');
    const a = w[0].date, b = w[w.length - 1].date, span = days_(a, b);
    let eaten = 0, ex = 0, full = 0;
    for (let k = a; k < b; k = addDays(k, 1)) { const t = dayTotal(days[k]).kcal; if (t >= Math.max(800, num(formula) * 0.4)) { eaten += t; ex += FC.burned(days[k]); full++; } }
    if (full < 10 || full < span * 0.7) return { ...need('log'), full, span };
    const xs = w.map(p => days_(a, p.date)), mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = w.reduce((s, p) => s + p.lb, 0) / w.length;
    const top = w.reduce((s, p, i) => s + (xs[i] - mx) * (p.lb - my), 0), low = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
    const slope = top / low, raw = eaten / full - ex / full - slope * LB_KCAL, trust = Math.min(0.9, span / 28);
    const kept = Math.max(num(formula) * 0.75, Math.min(num(formula) * 1.25, raw));
    return { ready: true, burn: Math.round((kept * trust + num(formula) * (1 - trust)) / 10) * 10, raw: Math.round(raw), slope: slope * 7, full, span, weighIns: w.length };
  }
  // body = { sex, age, inches, activity }, all weights in lb. Returns the goal and when it's reached.
  function makePlan({ body, lb, goalLb, pace, burn, today = dayKey() }) {
    const base = FC.suggestGoals({ ...body, pounds: lb, pace: 0 });
    if (!base) return { error: 'Check your age (18 or over), height and weight.' };
    if (!(num(goalLb) > 0)) return { error: 'Enter the weight you want to reach.' };
    const least = healthyLow(body.inches);
    if (goalLb < least && goalLb < lb) return { error: `For your height, the lowest healthy weight is about ${least} lb.`, least };
    const dir = Math.abs(goalLb - lb) < 0.5 ? 0 : goalLb < lb ? -1 : 1, use = num(burn) || base.burn;
    const most = dir < 0 ? Math.min(2, lb * 0.01) : 1, want = dir * Math.min(most, Math.max(0.25, Math.abs(num(pace)) || 1));
    const floor = floorOf(body.sex), kcal = Math.round(Math.max(floor, use + want * LB_KCAL / 7) / 10) * 10;
    const real = dir ? (kcal - use) * 7 / LB_KCAL : 0, weeks = dir && real * dir > 0.05 ? Math.abs(goalLb - lb) / Math.abs(real) : null;
    return { kcal, burn: use, dir, pace: Math.round(Math.abs(real) * 100) / 100, asked: Math.abs(want), floored: kcal === floor && use + want * LB_KCAL / 7 < floor - 5,
      weeks, date: dir === 0 ? today : weeks ? addDays(today, Math.round(weeks * 7)) : null, macros: macrosFor(kcal, lb) };
  }
  function macrosFor(kcal, lb) {
    const p = Math.round(Math.min(num(lb) * 0.8, kcal * 0.35 / 4)), f = Math.round(kcal * 0.28 / 9);
    return { kcal, p, f, c: Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4)) };
  }
  const bodyOf = (calc) => ({ sex: calc.sex, age: num(calc.age), inches: num(calc.ft) * 12 + num(calc.in), activity: num(calc.activity) || 1.2 });
  // Everything the plan screen shows, from the store. null = no plan yet.
  function planFrom(store, { pace, goalLb, today = dayKey() } = {}) {
    const calc = store.prefs.calc, plan = store.prefs.plan; if (!calc || (!plan && pace == null)) return null;
    const unit = store.prefs.weightUnit, body = bodyOf(calc), lb = weightNow(store.weights, unit) || num(calc.lb);
    // A phone or watch that reports activity already counts it: the formula mustn't count it again.
    if (hasHealth(store.days, today)) body.activity = 1.2;
    const formula = (FC.suggestGoals({ ...body, pounds: lb, pace: 0 }) || {}).burn, learned = learnBurn({ days: store.days, weights: store.weights, unit, formula, today });
    const p = makePlan({ body, lb, goalLb: goalLb || num(plan && plan.goalLb), pace: pace == null ? plan.pace : pace, burn: learned.ready ? learned.burn : formula, today });
    return { ...p, lb, formula, learned, start: plan };
  }
  // Once a week the goal follows what the weigh-ins showed. At most 150 kcal a time, so it never jumps.
  function weeklyFix(store, today = dayKey()) {
    const plan = store.prefs.plan; if (!plan || !plan.checked || days_(plan.checked, today) < 7) return null;
    const p = planFrom(store, { today }); if (!p || p.error || !p.learned.ready) return null;
    const was = store.goals.kcal, to = Math.round(Math.max(was - 150, Math.min(was + 150, p.kcal)) / 10) * 10;
    return { was, to, change: to - was, why: p.learned, goals: macrosFor(to, p.lb) };
  }
  // Starts or changes the plan. Returns what undoes it, or { error }.
  function startPlan(store, { goalLb, pace }, today = dayKey()) {
    const p = planFrom(store, { goalLb, pace, today }); if (!p) return { error: 'Fill in your age, height and weight first.' }; if (p.error) return p;
    const was = { plan: store.prefs.plan, goals: store.profile.goals, w: store.prefs.goalWeight }, old = was.plan, same = old && Math.abs(old.goalLb - goalLb) < 0.1;
    store.setGoals({ ...store.goals, ...p.macros }); store.setPref('goalWeight', fromLb(goalLb, store.prefs.weightUnit));
    store.setPref('plan', { goalLb: r1(goalLb), pace: Math.abs(num(pace)), kcal: p.kcal, startLb: same ? old.startLb : r1(p.lb), start: same ? old.start : today, checked: today });
    return { plan: p, undo: () => { store.setPref('plan', was.plan || null); if (was.goals) store.setGoals(was.goals); store.setPref('goalWeight', was.w || null); } };
  }
  // The weekly correction, applied. A goal the user typed in themselves is left alone.
  function applyWeekly(store, today = dayKey()) {
    const plan = store.prefs.plan, f = weeklyFix(store, today); if (!f) return null;
    if (store.goals.kcal !== plan.kcal) { store.setPref('plan', { ...plan, checked: today }); return null; }
    if (f.change) store.setGoals({ ...store.goals, ...f.goals });
    store.setPref('plan', { ...plan, checked: today, kcal: f.to, ...(f.change ? { last: { was: f.was, to: f.to, on: today } } : {}) });
    return f.change ? f : null;
  }
  // "If every day were like today, in 5 weeks you'd weigh…"
  function fiveWeeks({ eaten, ex, burn, lb }) {
    if (!(num(eaten) >= 800 && num(burn) > 0 && num(lb) > 0)) return null;
    return Math.round((lb + Math.max(-10, Math.min(10, (num(eaten) - burn - num(ex)) * 35 / LB_KCAL))) * 10) / 10;
  }

  // ---------------------------------------------------------------- saving up for a big meal
  // Spread over the days before it, at most 15% a day and never under the safe minimum.
  function planSave({ goal, extra, date, sex, today = dayKey() }) {
    const n = days_(today, date); if (n < 1 || n > 13) return { error: 'Pick a day in the next two weeks.' };
    const most = Math.max(0, Math.floor(Math.min(num(goal) * 0.15, num(goal) - floorOf(sex)) / 10) * 10);
    if (!most) return { error: 'Your daily goal is already as low as it should go.' };
    const cut = Math.min(most, Math.ceil(num(extra) / n / 10) * 10), got = Math.min(num(extra), cut * n);
    return { save: { from: today, date, cut, extra: Math.round(got) }, days: n, short: Math.max(0, Math.round(num(extra) - got)) };
  }

  // ---------------------------------------------------------------- better swaps
  const LITTLE = new Set('with and the a of on in large medium small regular piece count inch'.split(' '));
  const keyWords = (s) => plain(s).split(' ').filter(w => w.length > 2 && !LITTLE.has(w) && !/^\d/.test(w));
  function swapsFor(food, menu, limit = 2) {
    const n = one(food), kind = dishRole(food), mine = new Set(keyWords(food.name)), out = [];
    if (n.kcal < 250) return [];
    for (const f of menu) {
      if (f.id === food.id || dishRole(f) !== kind || MORNING.test(f.name) !== MORNING.test(food.name)) continue;
      const m = one(f), save = n.kcal - m.kcal; if (save < 100 || m.kcal < n.kcal * 0.4 || num(m.p) < num(n.p) - (kind ? 0 : 1)) continue;
      const shared = keyWords(f.name).filter(w => mine.has(w)).length; if (!shared && f.cat !== food.cat) continue;
      out.push({ food: f, save: Math.round(save), p: Math.round(num(m.p) - num(n.p)), score: shared * 250 + save + (num(m.p) - num(n.p)) * 6 });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }
  // For the dishes eaten at least twice in 60 days, biggest saving over a month first.
  function swaps(days, today = dayKey(), limit = 6) {
    const m = new Map();
    for (const [d, day] of Object.entries(days || {})) if (d <= today && days_(d, today) <= 60) for (const e of dayEntries(day)) if (e.food.src === 'menu') { const k = e.food.brand + e.food.id, c = m.get(k) || { food: e.food, times: 0 }; c.times++; m.set(k, c); }
    const out = [];
    for (const { food, times } of m.values()) {
      const c = times > 1 && FC.CHAINS.find(x => x.name === food.brand), menu = c && FC.freshMenu(c), full = menu && menu.find(f => f.id === food.id); if (!full) continue;
      const best = swapsFor(full, menu, 1)[0]; if (best) out.push({ from: full, times, ...best });
    }
    return out.sort((a, b) => b.save * b.times - a.save * a.times).slice(0, limit);
  }

  // ---------------------------------------------------------------- "a double cheeseburger, medium fries and a Coke from McDonald's"
  const ALSO = [[/\b(diet coke|coke zero|diet pepsi|pepsi zero|zero sugar cola)\b/, 'diet cola'], [/\b(coke|coca cola|pepsi)\b/, 'cola'], [/\b(sprite|7up|7 up|starry)\b/, 'lemon-lime soda'], [/\bburger\b/, 'hamburger'], [/\bfrench fries\b/, 'fries']];
  const SIZE = /\b(extra large|large|medium|small|regular|grande|venti|tall)\b/i;
  function pickMenu(menu, text) {
    const hits = FC.filterMenu(menu, text); if (!hits.length) return null;
    if (SIZE.test(text)) return hits[0];
    const base = (f) => plain(f.name.replace(/[,(].*$/, '')), same = hits.slice(0, 8).filter(f => base(f) === base(hits[0]));
    return same.find(f => /medium|regular|grande/i.test(f.name)) || hits[0];
  }
  const COLA = { cola: ['Cola, fountain drink', 42, 10.6], 'diet cola': ['Diet cola, fountain drink', 0, 0], 'lemon-lime soda': ['Lemon-lime soda, fountain drink', 41, 10.4] };
  const CUPS = { small: 12, medium: 16, large: 24 }; // the drink without the ice
  function soda(kind, text) {
    const [name, kcal, c] = COLA[kind], size = (/(small|large)/i.exec(text) || ['medium'])[0].toLowerCase(), oz = (l, n) => ({ l, g: n * 30.8 });
    const sv = [oz(`${size} (about ${CUPS[size]} fl oz)`, CUPS[size]), oz('1 can (12 fl oz)', 12), oz('1 fl oz', 1)];
    return { id: 'soda_' + plain(name).replace(/ /g, '_'), src: 'usda', name, base: 'g', n: { kcal, p: 0, c, f: 0, sg: c }, sv };
  }
  function findSaid(text, menu, mine) {
    const t = plain(text); if (!t) return null;
    let also = t; for (const [re, to] of ALSO) if (re.test(also)) { also = also.replace(re, to); break; }
    if (menu) { const f = pickMenu(menu, t) || (also !== t && pickMenu(menu, also)); if (f) return { food: f, sv: 0, q: 1 }; }
    for (const k of ['diet cola', 'lemon-lime soda', 'cola']) if (plain(also).includes(plain(k))) return { food: soda(k, t), sv: 0, q: 1 };
    const own = mine(t)[0]; if (own) return { food: own.food, sv: own.sv || 0, q: own.q || 1 };
    const f = FC.searchBasics(t, 1)[0] || (also !== t && FC.searchBasics(also, 1)[0]);
    return f ? { food: f, sv: 0, q: 1 } : null;
  }
  // → { chain, items: [{ text, food, sv, q }] }; a part nothing was found for has no food.
  function readMeal(sentence, { profile = {}, days = {} } = {}) {
    let s = String(sentence || '').replace(/[’]/g, "'").replace(/\s+/g, ' ').trim().slice(0, 400);
    s = s.replace(/^(i|we)?\s*('ve |have |just )*(had|ate|eaten|got|ordered|drank|log|add)\s+/i, '').replace(/[.!?]+$/, '');
    const meal = /\bfor (breakfast|lunch|dinner|(?:a )?snacks?)\b/i.exec(s); if (meal) s = s.replace(meal[0], ' ').trim();
    let chain = null; const at = /\s*\b(?:from|at)\s+([^,]+)$/i.exec(s) || /^(?:from|at)\s+([^,]+),\s*/i.exec(s);
    const hit = at && FC.splitChain(at[1]); if (hit && !hit.rest.trim()) { chain = hit.chain; s = s.replace(at[0], ''); }
    if (!chain) { const h = FC.splitChain(s); if (h && h.rest) { chain = h.chain; s = plainCut(s, h.chain); } }
    const menu = chain && FC.freshMenu(chain), mine = (t) => FC.searchMine(profile, days, t, 1);
    const parts = s.split(/\s*(?:,\s*and\s+|,|;|\+|&|\band\b|\bplus\b|\bwith\b)\s*/i).filter(Boolean), items = [];
    const strip = (t) => t.replace(/^(some|the|my|of)\s+/i, '').trim();
    for (let i = 0; i < parts.length; i++) {
      let got = null, used = 1;
      // "mac and cheese", "bacon, egg and cheese biscuit": the longest run the menu knows as ONE dish.
      for (let j = Math.min(parts.length, i + 4); j > i + 1 && !got; j--) {
        const whole = strip(parts.slice(i, j).join(' ')).replace(/^an?\s+/i, ''), f = menu ? pickMenu(menu, whole) : FC.searchBasics(whole, 1)[0], words = new Set(f ? plain(f.name + ' ' + (f.alt || '')).split(' ') : []);
        if (f && plain(whole).split(' ').every(w => words.has(w) || words.has(w.replace(/s$/, '')))) { got = { food: f, sv: 0, q: 1 }; used = j - i; }
      }
      const text = strip(parts.slice(i, i + used).join(' and '));
      if (!got) {
        const pieces = menu && /^\d+\s*(pc|piece|count|ct|inch)/i.test(text) && findSaid(text, menu, mine); // "10 piece nuggets" is a dish, not ten of them
        if (pieces) got = pieces;
        else { const a = FC.readAmount(text), rest = a ? strip(a[1].replace(/^(x|orders? of|pieces? of|slices? of|cups? of|bowls? of|glass(es)? of)\s+/i, '')) : text; got = findSaid(rest || text, menu, mine); if (got && a && rest) got.q = Math.max(0.25, Math.min(20, a[0])) * got.q; }
      }
      items.push({ text, ...(got || {}) }); i += used - 1;
    }
    return { chain, meal: meal ? (/snack/i.test(meal[1]) ? 'snacks' : meal[1].toLowerCase()) : null, items };
  }
  // What the AI saw on the plate ({ name, names, grams, sure }) → foods from our own lists, in grams.
  // others = what else it could be, for the person to pick from.
  function matchPlate(foods) {
    return (foods || []).map(f => {
      const hits = []; let first = null;
      for (const name of [f.name, ...(f.names || [])]) for (const h of FC.searchBasics(name, 5)) if (!hits.some(x => x.id === h.id)) { hits.push(h); if (!first) first = h; }
      const food = first || null;
      return { text: f.name, grams: f.grams, sure: !!f.sure, food, others: hits.slice(0, 8) };
    });
  }
  // [food] weighed out: the serving is one gram, so the log reads "180 g".
  function weighed(food, grams) {
    const g = Math.max(1, Math.round(grams)); let sv = food.sv.findIndex(s => s.g === 1);
    if (sv < 0) { food = { ...food, sv: [...food.sv, { l: '1 g', g: 1 }] }; sv = food.sv.length - 1; }
    return { food, sv, q: g };
  }
  function plainCut(s, chain) { // the sentence without the restaurant's name
    const names = [chain.db, chain.name, ...chain.alt].sort((a, b) => b.length - a.length);
    for (const n of names) { const re = new RegExp('\\b' + n.toLowerCase().replace(/[^a-z0-9]+/g, '[^a-z0-9]*') + "(?:'?s)?\\b", 'i'); if (re.test(s)) return s.replace(re, ' ').replace(/\s+/g, ' ').trim(); }
    return s;
  }

  // ---------------------------------------------------------------- patterns
  // Only what holds up: 6 days on each side, 150 kcal apart, and clearly more than the usual ups and downs.
  function compare(rows, test) {
    const a = rows.filter(r => test(r)).map(r => r.kcal), b = rows.filter(r => !test(r)).map(r => r.kcal); if (a.length < 6 || b.length < 6) return null;
    const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length, vari = (x, m) => x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1);
    const ma = mean(a), mb = mean(b), se = Math.sqrt(vari(a, ma) / a.length + vari(b, mb) / b.length), diff = ma - mb;
    return Math.abs(diff) >= 150 && Math.abs(diff) > 2.5 * se ? { diff: Math.round(diff / 10) * 10, a: a.length, b: b.length } : null;
  }
  // due = { 'YYYY-MM-DD': how many assignments are due }
  function patterns(days, { due = {}, today = dayKey() } = {}) {
    const rows = [];
    for (let i = 1; i <= 90; i++) { const date = addDays(today, -i), t = dayTotal(days[date]); if (t.kcal >= 800) rows.push({ date, kcal: t.kcal, day: days[date], wd: keyDate(date).getDay() }); }
    const nice = (n) => Math.abs(n).toLocaleString('en-US'), out = [];
    const say = (id, test, more, less) => { const r = compare(rows, test); if (r) out.push({ id, ...r, text: `You eat about ${nice(r.diff)} kcal ${r.diff > 0 ? 'more' : 'less'} ${r.diff > 0 ? more : less || more}.` }); };
    say('due', r => (due[r.date] || 0) + (due[addDays(r.date, 1)] || 0) >= 2, 'when two or more things are due that day or the next');
    say('weekend', r => r.wd === 0 || r.wd === 6, 'on weekends');
    say('friday', r => r.wd === 5, 'on Fridays');
    say('nobreakfast', r => !dayEntries(r.day, 'breakfast').length, 'on days without breakfast');
    say('out', r => dayEntries(r.day).some(e => e.food.src === 'menu'), 'on days with restaurant food');
    say('move', r => FC.burned(r.day) >= 200, 'on days you exercise');
    return { list: out.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)), days: rows.length, need: 14 };
  }

  return { dishRole, mealRoom, orders, whatToEat, weightNow, healthyLow, toLb, fromLb, learnBurn, makePlan, macrosFor, bodyOf, planFrom, startPlan, applyWeekly, weeklyFix, fiveWeeks, planSave, swapsFor, swaps, readMeal, matchPlate, weighed, patterns, hasHealth, days: days_ };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FoodSmart;
