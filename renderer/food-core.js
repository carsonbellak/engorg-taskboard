/* Food tracker core: nutrition math, food lookups, the synced log, and the barcode reader.
   Shared by the desktop and the PWA. renderer/food-core.js and pwa/food-core.js are VERBATIM
   copies (like tour.js): edit one, copy it over the other. No DOM and no app globals in here. */
const FoodCore = (() => {
  'use strict';

  // ---------------------------------------------------------------- nutrients
  // Everything is stored with these keys, in the unit shown here. MAIN is what every source has, and
  // the order the packed rows of food-more.js use; the rest is there when a source publishes it.
  const MAIN = ['kcal', 'p', 'c', 'f', 'fb', 'sg', 'sf', 'na'];
  const EXTRA = ['ch', 'tf', 'mu', 'pu', 'k', 'ca', 'fe', 'mg', 'zn', 'va', 'vc', 'vd', 've', 'vk', 'b6', 'b9', 'b12'];
  const NUTS = MAIN.concat(EXTRA);
  const NUT_INFO = { // name, unit, decimals
    kcal: ['Calories', 'kcal', 0], p: ['Protein', 'g', 1], c: ['Carbs', 'g', 1], f: ['Fat', 'g', 1],
    fb: ['Fiber', 'g', 1], sg: ['Sugar', 'g', 1], sf: ['Saturated fat', 'g', 1], na: ['Sodium', 'mg', 0],
    ch: ['Cholesterol', 'mg', 0], tf: ['Trans fat', 'g', 1], mu: ['Monounsaturated fat', 'g', 1], pu: ['Polyunsaturated fat', 'g', 1],
    k: ['Potassium', 'mg', 0], ca: ['Calcium', 'mg', 0], fe: ['Iron', 'mg', 1], mg: ['Magnesium', 'mg', 0], zn: ['Zinc', 'mg', 1],
    va: ['Vitamin A', 'µg', 0], vc: ['Vitamin C', 'mg', 1], vd: ['Vitamin D', 'µg', 1], ve: ['Vitamin E', 'mg', 1], vk: ['Vitamin K', 'µg', 0],
    b6: ['Vitamin B6', 'mg', 2], b9: ['Folate', 'µg', 0], b12: ['Vitamin B12', 'µg', 2],
  };
  const NUT_GROUPS = [
    ['Carbs and fats', ['fb', 'sg', 'sf', 'tf', 'mu', 'pu', 'ch']],
    ['Minerals', ['na', 'k', 'ca', 'fe', 'mg', 'zn']],
    ['Vitamins', ['va', 'vc', 'vd', 've', 'vk', 'b6', 'b9', 'b12']],
  ];
  // The Daily Values on US food labels (FDA, adults). No official number: no goal until the user sets one.
  const DAILY = { fb: 28, sf: 20, na: 2300, ch: 300, k: 4700, ca: 1300, fe: 18, mg: 420, zn: 11, va: 900, vc: 90, vd: 20, ve: 15, vk: 120, b6: 1.7, b9: 400, b12: 2.4 };
  const LIMITS = new Set(['sg', 'sf', 'tf', 'na', 'ch']); // stay under these; reach the others
  const MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snacks', 'Snacks']];
  const DEFAULT_GOALS = { kcal: 2000, p: 125, c: 225, f: 65, water: 64 };

  const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const r1 = (v) => Math.round(v * 10) / 10;
  const roundNut = (k, v) => { const m = 10 ** ((NUT_INFO[k] || [])[2] || 0); return Math.round(v * m) / m; };
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // A food: { id, src, name, brand, base, n, sv, code?, cat?, desc?, yr? }
  //   base 'g' → n is per 100 g and each serving is { l, g }
  //   base 'x' → n is per one serving and each serving is { l, x }
  function servingFactor(food, sv, q) {
    const s = (food.sv && food.sv[sv]) || (food.sv && food.sv[0]) || { x: 1, g: 100 };
    return (food.base === 'g' ? num(s.g) / 100 : (s.x == null ? 1 : num(s.x))) * num(q);
  }
  // Foods logged before vitamins were kept only have the first eight: a USDA one gets the rest by its id.
  function fullNut(food) {
    if (food.src !== 'usda' || !food.n || food.n.k != null) return food.n;
    const b = basicById(food.id); return b ? { ...b.n, ...food.n } : food.n;
  }
  function nutrition(food, sv, q) {
    const k = servingFactor(food, sv, q), out = {}, n = fullNut(food);
    for (const key of NUTS) if (n && n[key] != null) out[key] = roundNut(key, num(n[key]) * k);
    if (out.kcal == null) out.kcal = 0;
    return out;
  }
  function sum(list) {
    const t = {}; for (const k of NUTS) t[k] = 0;
    for (const n of list) for (const k of NUTS) t[k] += num(n && n[k]);
    for (const k of NUTS) t[k] = roundNut(k, t[k]);
    return t;
  }
  const foodKey = (food) => `${food.src}:${food.id}`;
  const servingLabel = (food, sv) => ((food.sv && (food.sv[sv] || food.sv[0])) || { l: 'serving' }).l;
  function qtyText(food, sv, q) {
    const l = servingLabel(food, sv);
    if (l === 'gram') return `${r1(num(q))} g`;
    if (l === 'ounce') return `${r1(num(q))} oz`;
    if (num(q) === 1) return l;
    return `${Math.round(num(q) * 100) / 100} × ${l}`;
  }
  // The copy of a food kept inside a log entry: enough to edit it or log it again later.
  function compactFood(f) {
    const o = { id: String(f.id), src: f.src, name: String(f.name || 'Food').slice(0, 140), base: f.base === 'g' ? 'g' : 'x', n: {}, sv: [] };
    if (f.brand) o.brand = String(f.brand).slice(0, 80);
    if (f.code) o.code = String(f.code);
    if (f.yr) o.yr = f.yr;
    const n = fullNut(f);
    for (const k of NUTS) if (n && n[k] != null && Number.isFinite(+n[k])) o.n[k] = Math.round(+n[k] * 100) / 100;
    for (const s of (f.sv || []).slice(0, 8)) o.sv.push(o.base === 'g' ? { l: s.l, g: num(s.g) } : { l: s.l, x: s.x == null ? 1 : num(s.x) });
    if (!o.sv.length) o.sv.push(o.base === 'g' ? { l: '100 g', g: 100 } : { l: '1 serving', x: 1 });
    return o;
  }
  // Foods measured by weight can always be entered in grams or ounces as well.
  function withWeights(food) {
    if (food.base !== 'g') return food;
    const has = (l) => food.sv.some(s => s.l === l);
    if (!has('gram')) food.sv.push({ l: 'gram', g: 1 });
    if (!has('ounce')) food.sv.push({ l: 'ounce', g: 28.35 });
    return food;
  }
  const defaultQty = (food, sv) => { const l = servingLabel(food, sv); return l === 'gram' ? 100 : l === 'ounce' ? 4 : 1; };

  // ---------------------------------------------------------------- dates
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const keyDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (k, n) => { const d = keyDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
  function dayLabel(k, today = dayKey()) {
    if (k === today) return 'Today';
    if (k === addDays(today, -1)) return 'Yesterday';
    if (k === addDays(today, 1)) return 'Tomorrow';
    const d = keyDate(k), sameYear = k.slice(0, 4) === today.slice(0, 4);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  }
  function mealForTime(d = new Date()) {
    const h = d.getHours() + d.getMinutes() / 60;
    if (h >= 4 && h < 10.75) return 'breakfast';
    if (h >= 10.75 && h < 14.75) return 'lunch';
    if (h >= 17 && h < 21.5) return 'dinner';
    return 'snacks';
  }

  // ---------------------------------------------------------------- text matching
  const stem = (w) => (w.length > 4 && w.endsWith('ies')) ? w.slice(0, -3) + 'y'
    : (w.length > 4 && /(oes|ches|shes|xes)$/.test(w)) ? w.slice(0, -2)
    : (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) ? w.slice(0, -1) : w;
  const words = (s) => String(s || '').toLowerCase().replace(/['’.]/g, '').split(/[^a-z0-9%]+/).filter(Boolean).map(stem);
  const wordMemo = new Map(); // thousands of names are compared on every letter typed
  const nameWords = (s) => { let w = wordMemo.get(s); if (!w) { if (wordMemo.size > 2e4) wordMemo.clear(); wordMemo.set(s, w = words(s)); } return w; };
  // 0 = no match. Every typed word has to start some word of the food.
  function matchScore(qWords, name, brand) {
    if (!qWords.length) return 0;
    const nw = nameWords(name || ''), all = brand ? nw.concat(nameWords(brand)) : nw;
    let score = 0;
    for (const q of qWords) {
      let best = 0;
      for (let i = 0; i < all.length; i++) {
        const inName = i < nw.length;
        if (all[i] === q) best = Math.max(best, (inName ? 10 : 8) + (i === 0 ? 5 : 0));
        else if (all[i].startsWith(q)) best = Math.max(best, (inName ? 6 : 5) + (i === 0 ? 3 : 0));
      }
      if (!best) return 0;
      score += best;
    }
    return score - Math.min(8, Math.max(0, nw.length - qWords.length) * 0.9);
  }

  // ---------------------------------------------------------------- network
  // The desktop replaces this: its pages can't call every food site directly (see ipc/food.js).
  let http = async (url) => {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl && setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(url, ctl ? { signal: ctl.signal } : undefined);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { if (t) clearTimeout(t); }
  };
  const setHttp = (fn) => { http = fn; };

  // ---------------------------------------------------------------- 2025 menus + extra foods (OpenNutrition)
  // food-more.js is big, so the app only fetches it once Food is opened: setMoreLoader(() => promise).
  // Its licence (ODbL) asks for a credit with a link on every screen that shows any of it.
  const MORE_URL = 'https://www.opennutrition.app';
  const fromOpen = (f) => !!f && (f.src === 'on' || (f.src === 'menu' && f.yr === '2025'));
  let moreLoader = null, moreWait = null;
  const setMoreLoader = (fn) => { moreLoader = fn; };
  // Asked through globalThis: a bare `typeof FOOD_MORE` can keep answering "no" after the file has loaded.
  const more = () => globalThis.FOOD_MORE || null;
  function loadMore() { // never fails: without it the app has the 2018 menus and the USDA foods
    if (more() || !moreLoader) return Promise.resolve(!!more());
    if (!moreWait) moreWait = Promise.resolve().then(moreLoader).then(() => !!more(), () => false).then(ok => { if (!ok) moreWait = null; return ok; });
    return moreWait;
  }
  const eight = (r, i) => { const n = {}; MAIN.forEach((k, j) => { if (r[i + j] != null) n[k] = r[i + j]; }); return n; };
  let extra = null;
  function moreFoods() {
    if (extra || !more()) return extra || [];
    extra = more().foods.map(r => {
      const ml = r[3] === 1, amount = /\d (g|ml)$/.test(r[12]) ? r[12] : `${r[12]} (${r[13]} ${ml ? 'ml' : 'g'})`;
      const f = { id: r[0], src: 'on', name: r[1], alt: r[2], base: 'g', n: eight(r, 4), sv: [{ l: amount, g: r[13] }] };
      if (!ml) return withWeights(f);
      if (!/^1 fl oz/.test(amount)) f.sv.push({ l: '1 fl oz (30 ml)', g: 29.57 });
      if (!/^1 cup/.test(amount)) f.sv.push({ l: '1 cup (237 ml)', g: 236.6 });
      return f;
    });
    return extra;
  }

  // ---------------------------------------------------------------- basics (USDA FNDDS, bundled)
  let basics = null, basicMap = null;
  // The columns after the servings, in the order the builder writes them (USDA has no trans fat).
  const BASIC_REST = EXTRA.filter(k => k !== 'tf');
  const restOf = (r) => { const n = {}; if (r) BASIC_REST.forEach((k, i) => { if (r[i] != null) n[k] = r[i]; }); return n; };
  const basicById = (id) => { if (!basicMap) basicMap = new Map(basicFoods().map(f => [f.id, f])); return basicMap.get(String(id)); };
  const BASIC_ALT = {
    'Rice, cooked': 'rice|white rice|steamed rice|jasmine rice|basmati rice', 'Ramen bowl': 'ramen',
    'Pizza, cheese, from restaurant or fast food, medium crust': 'pizza|cheese pizza', 'Pizza with pepperoni, from restaurant or fast food, medium crust': 'pepperoni pizza',
  };
  function basicFoods() {
    if (basics) return basics;
    const raw = (typeof FOOD_BASICS !== 'undefined' && FOOD_BASICS) || [];
    basics = raw.map(r => withWeights({
      id: r[0], src: 'usda', name: r[1], base: 'g', ...(BASIC_ALT[r[1]] ? { alt: BASIC_ALT[r[1]] } : {}),
      n: { kcal: r[2], p: r[3], c: r[4], f: r[5], fb: r[6], sg: r[7], sf: r[8], na: r[9], ...restOf(r[11]) },
      sv: (r[10] || []).map(([l, g]) => ({ l, g })).concat(r[10] && r[10].length ? [] : [{ l: '100 g', g: 100 }]),
    }));
    return basics;
  }
  // Dishes (food-dishes.js, comes in with food-more.js). Some are worked out from a recipe, and say so.
  const EST = 'Estimated from a recipe';
  let dishes = null;
  function dishFoods() {
    if (dishes || !globalThis.FOOD_DISHES) return dishes || [];
    return (dishes = globalThis.FOOD_DISHES.map(r => withWeights({
      id: r[0], src: 'usda', name: r[1], base: 'g', ...(r[12] ? { alt: r[12] } : {}), ...(r[13] ? { brand: EST } : {}),
      n: { kcal: r[2], p: r[3], c: r[4], f: r[5], fb: r[6], sg: r[7], sf: r[8], na: r[9], ...restOf(r[11]) }, sv: r[10].map(([l, g]) => ({ l, g })),
    })));
  }
  // Words that can be dropped without changing the food: "white rice" may find "Rice, cooked", but
  // "butter chicken" must never fall back to any chicken.
  const PLAIN = new Set(['white', 'plain', 'fresh', 'steamed', 'cooked', 'hot', 'homemade', 'large', 'small', 'medium', 'big', 'little', 'grilled', 'baked', 'roasted', 'boiled', 'some', 'of', 'the', 'a', 'my', 'with', 'side', 'bowl', 'cup', 'plate', 'piece', 'slice', 'glass', 'whole', 'regular', 'restaurant', 'indian', 'thai', 'chinese', 'japanese', 'korean', 'mexican', 'italian', 'vietnamese', 'greek'].flatMap(x => words(x)));
  // Dry rice and noodles that don't say so: cooked ones never have this many calories.
  const isDry = (f) => f.src === 'on' && f.n.kcal > 300 && /\b(rice|noodles?|ramen|pasta|spaghetti|quinoa|couscous|lentils?|beans|chickpeas)$/i.test(f.name.split(',')[0]) && !/fried|cake|crisp/i.test(f.name);
  function searchBasics(query, limit = 15) {
    const q = words(query); if (!q.length) return [];
    // Nobody logs raw meat or dry rice by accident: those only lead when they're asked for.
    const uncooked = /\b(raw|dry|dried|uncooked)\b/i, cookable = /beef|pork|chicken|turkey|lamb|veal|fish|salmon|tuna|cod|shrimp|steak|bacon|sausage|rice|pasta|quinoa|noodle|spaghetti|macaroni|oat|bean|lentil/i;
    const swapped = /\b(meatless|imitation|substitute|plant-based|vegan|gluten-free|jerky)\b/i;
    const look = (w) => {
      const typed = w.join(' '), out = [];
      const add = (f, less) => {
        let s = matchScore(w, f.name, '');
        // "Beef, steak" and "Flank Steak" are steak; "Steak Sauce" only mentions it.
        if (s) { const parts = f.name.split(',').map(p => nameWords(p).join(' ')); s += parts.includes(typed) ? 6.5 : parts[0].endsWith(' ' + typed) ? 6 : 0; }
        // Another name for it only counts as a whole: "pizza cheese" isn't pizza.
        if (f.alt) for (const a of f.alt.split('|')) { const aw = nameWords(a), m = aw.length === w.length && matchScore(w, a, ''); if (m) s = Math.max(s, m + (aw.join(' ') === typed ? (f.src === 'usda' ? 8 : 4) : -1)); }
        if (!s) return;
        for (const re of [uncooked, swapped]) if ((re.test(f.name) || (re === uncooked && isDry(f))) && !re.test(query) && (re === swapped || cookable.test(f.name) || isDry(f))) s -= re === swapped ? 10 : 6;
        out.push([s - less, f]);
      };
      for (const f of basicFoods()) add(f, 0);
      for (const f of dishFoods()) add(f, 2);
      for (const f of moreFoods()) add(f, 1.5); // the USDA list knows more household servings, so it wins a near tie
      return out;
    };
    let out = look(q);
    if (!out.length && q.length > 1) { const rest = q.filter(w => !PLAIN.has(w)); if (rest.length && rest.length < q.length) out = look(rest); } // "white rice": there's only "Rice, cooked"
    return out.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length).slice(0, limit).map(x => x[1]);
  }

  // ---------------------------------------------------------------- restaurants (NYC Health MenuStat, 2018)
  // [name in the dataset, name shown, extra spellings]
  const CHAINS = [
    ['7 Eleven', '7-Eleven', 'seven eleven'], ["Applebee's"], ["Arby's"], ["Auntie Anne's"], ['Baskin Robbins', 'Baskin-Robbins'],
    ["BJ's Restaurant & Brewhouse", "BJ's Brewhouse", 'bjs'], ['Bob Evans'], ['Bojangles', "Bojangles"], ['Bonefish Grill'], ['Boston Market'],
    ['Burger King', 'Burger King', 'bk'], ['California Pizza Kitchen', 'California Pizza Kitchen', 'cpk'], ["Captain D's"], ["Carl's Jr."],
    ["Carrabba's Italian Grill", "Carrabba's", 'carrabbas'], ["Casey's General Store", "Casey's", 'caseys'], ["Checker's Drive-In/Rallys", "Checkers & Rally's", 'checkers|rallys'],
    ['Chick-Fil-A', 'Chick-fil-A', 'chickfila|chick fila|cfa'], ["Chili's", "Chili's", 'chilis grill and bar'], ['Chipotle', 'Chipotle', 'chipotle mexican grill'], ['Chuck E. Cheese', 'Chuck E. Cheese', 'chuck e cheese'], ["Church's Chicken", "Church's Chicken", 'churchs'],
    ["Ci Ci's Pizza", "Cicis Pizza", 'cicis'], ["Culver's"], ['Dairy Queen', 'Dairy Queen', 'dq'], ['Del Taco'], ["Denny's"], ["Dickey's Barbeque Pit", "Dickey's Barbecue Pit", 'dickeys'],
    ['Dominos', "Domino's", 'dominos pizza'], ["Dunkin' Donuts", "Dunkin'", 'dunkin'], ['Einstein Bros', 'Einstein Bros. Bagels', 'einstein'], ['El Pollo Loco'], ["Famous Dave's"], ['Firehouse Subs', 'Firehouse Subs', 'firehouse'],
    ['Five Guys'], ["Friendly's"], ["Frisch's Big Boy", "Frisch's Big Boy", 'frischs|big boy'], ['Golden Corral'], ["Hardee's"], ['Hooters'], ['IHOP'], ['In-N-Out Burger', 'In-N-Out Burger', 'in n out|innout'],
    ['Jack in the Box'], ['Jamba Juice', 'Jamba', 'jamba'], ["Jason's Deli"], ["Jersey Mike's Subs", "Jersey Mike's", 'jersey mikes'], ["Jimmy John's"], ["Joe's Crab Shack"], ['KFC', 'KFC', 'kentucky fried chicken'],
    ['Krispy Kreme'], ['Krystal'], ['Little Caesars'], ['LongHorn Steakhouse', 'LongHorn Steakhouse', 'longhorn'], ["Long John Silver's"], ["Marco's Pizza", "Marco's Pizza", 'marcos'], ["McAlister's Deli", "McAlister's Deli", 'mcalisters'],
    ["McDonald's", "McDonald's", 'mcdonald|mcds|mickey ds'], ["Moe's Southwest Grill", "Moe's", 'moes'], ['Noodles & Company', 'Noodles & Company', 'noodles and company'], ["O'Charley's"], ['Olive Garden'], ['On the Border'],
    ['Outback Steakhouse', 'Outback Steakhouse', 'outback'], ['Panda Express', 'Panda Express', 'panda'], ['Panera Bread', 'Panera Bread', 'panera'], ["Papa John's"], ["Papa Murphy's"], ['Perkins'], ["PF Chang's", "P.F. Chang's"],
    ['Pizza Hut'], ['Popeyes', 'Popeyes', 'popeyes louisiana kitchen'], ['Potbelly Sandwich Shop', 'Potbelly', 'potbelly'], ['Qdoba'], ['Quiznos'], ['Red Lobster'], ['Red Robin'], ["Romano's Macaroni Grill", 'Macaroni Grill', 'macaroni grill'],
    ['Round Table Pizza', 'Round Table Pizza', 'round table'], ['Ruby Tuesday'], ['Sbarro'], ['Sheetz'], ['Sonic', 'Sonic', 'sonic drive in'], ['Starbucks'], ["Steak 'N Shake", "Steak 'n Shake", 'steak n shake|steak and shake'], ['Subway'], ['Taco Bell'],
    ["TGI Friday's", 'TGI Fridays', 'tgi fridays|fridays'], ['The Capital Grille', 'The Capital Grille', 'capital grille'], ['Tim Hortons'], ['Wawa'], ["Wendy's"], ['Whataburger'], ['White Castle'], ['Wingstop'], ['Yard House'], ["Zaxby's"],
  ].map(([db, name, alt]) => ({ db, name: name || db, alt: alt ? alt.split('|') : [] })).concat([
    // Only in the 2025 menus. `db` is just their key here.
    ['Blue Bottle Coffee', 'blue bottle'], ['Cava'], ['Cracker Barrel'], ['Just Salad'], ['Shake Shack'], ['Smoothie King'], ['Sweetgreen'],
    ['The Cheesecake Factory', 'cheesecake factory'], ['Tropical Smoothie Cafe', 'tropical smoothie'], ['Waffle House'],
  ].map(([name, alt]) => ({ db: name, name, alt: alt ? [alt] : [], recent: true })));
  const squash = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  const CHAIN_KEYS = CHAINS.map(c => ({ c, keys: [...new Set([c.db, c.name, ...c.alt].map(squash))] }));

  // "mcdonalds big mac" → { chain: McDonald's, rest: 'big mac' }
  function splitChain(query) {
    const w = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    let best = null;
    for (let i = 0; i < w.length; i++) for (let j = w.length; j > i; j--) {
      const s = squash(w.slice(i, j).join(''));
      if (s.length < 2) continue;
      for (const { c, keys } of CHAIN_KEYS) {
        if (keys.includes(s) && (!best || s.length > best.len)) best = { chain: c, len: s.length, rest: w.slice(0, i).concat(w.slice(j)).join(' ') };
      }
    }
    return best && { chain: best.chain, rest: best.rest };
  }
  function findChains(query, limit = 4) {
    const s = squash(query); if (s.length < 2) return [];
    return CHAIN_KEYS.filter(({ keys }) => keys.some(k => k.startsWith(s) || (s.length > 3 && k.includes(s)))).slice(0, limit).map(x => x.c);
  }

  const MENU_URL = 'https://data.cityofnewyork.us/resource/qgc5-ecnb.json';
  const MENU_YEAR = '2018';
  const MENU_COLS = 'menu_item_id,restaurant,item_name,item_description,food_category,serving_size,serving_size_unit,serving_size_household,calories,calories_text,total_fat,saturated_fat,trans_fat,cholesterol,sodium,carbohydrates,protein,sugar,dietary_fiber';
  const soql = (s) => String(s).replace(/'/g, "''");
  const menuQuery = (where, limit) => `${MENU_URL}?$select=${MENU_COLS}&$where=${encodeURIComponent(where)}&$limit=${limit}`;
  const chainByDb = new Map(CHAINS.map(c => [c.db, c]));

  function menuFood(r) {
    let kcal = r.calories != null && r.calories !== '' ? num(r.calories) : null, approx = false;
    if (kcal == null) { // some rows only give a range, "410-560": use the middle and say so
      const m = /(\d+)\s*(?:-|–|to)\s*(\d+)/.exec(r.calories_text || '');
      if (!m) return null;
      kcal = Math.round((+m[1] + +m[2]) / 2); approx = true;
    }
    const n = { kcal };
    const put = (k, v) => { if (v != null && v !== '') n[k] = num(v); };
    put('p', r.protein); put('c', r.carbohydrates); put('f', r.total_fat); put('fb', r.dietary_fiber);
    put('sg', r.sugar); put('sf', r.saturated_fat); put('na', r.sodium); put('tf', r.trans_fat); put('ch', r.cholesterol);
    const size = r.serving_size ? `${r1(num(r.serving_size))} ${r.serving_size_unit || 'g'}` : '';
    const house = (r.serving_size_household || '').trim();
    const chain = chainByDb.get(r.restaurant);
    const desc = String(r.item_description || '').replace(/\s+/g, ' ').trim();
    return {
      id: 'm' + r.menu_item_id, src: 'menu', name: String(r.item_name || '').trim(), brand: chain ? chain.name : r.restaurant,
      base: 'x', n, sv: [{ l: house && size ? `${house} (${size})` : house || (size ? `1 item (${size})` : '1 item'), x: 1 }],
      cat: r.food_category || 'Other', desc: desc && desc !== r.item_name ? desc.slice(0, 160) : '', yr: MENU_YEAR, ...(approx ? { approx: true } : {}),
    };
  }
  // Optional cache for whole menus: { get(key), set(key, value) }, both may be async.
  let menuCache = null;
  const setMenuCache = (c) => { menuCache = c; };
  // Same dish in both lists, whatever the word order: "Fries, Medium" = "Medium Fries".
  // "Wendy's Chili, Large" on Wendy's own list is the "Chili, Large" of the older one.
  const dishKey = (s, brand) => { const k = dishWords(s), b = brand ? dishWords(brand).split(' ') : [], left = k.split(' ').filter(w => !b.includes(w)); return left.length ? left.join(' ') : k; };
  const dishWords = (s) => String(s).toLowerCase().replace(/['’.®™]/g, '').replace(/\b(the|w|with|and|a|of|our)\b/g, ' ').split(/[^a-z0-9%]+/).filter(Boolean).map(stem).sort().join(' ');
  const freshMem = new Map();
  // The 2025 menu of a chain, or null when there is none (or food-more.js isn't here yet).
  function freshMenu(chain) {
    const m = more(), rows = m && m.menus[chain.name]; if (!rows) return null;
    if (!freshMem.has(chain.db)) freshMem.set(chain.db, rows.map(r => ({ id: r[0], src: 'menu', name: r[1], brand: chain.name, base: 'x', n: eight(r, 4), sv: [{ l: r[2], x: 1 }], cat: m.cats[r[3]] || 'Other', desc: '', yr: m.year })));
    return freshMem.get(chain.db);
  }
  // A chain's menu: 2025 where we have it, else 2018.
  async function chainMenu(chain) {
    await loadMore();
    const fresh = freshMenu(chain); if (fresh) return fresh;
    if (chain.recent) throw new Error('Menu unavailable');
    return oldMenu(chain);
  }
  // What only the longer 2018 list has, for a chain that also has a 2025 menu.
  async function olderItems(chain) {
    const fresh = freshMenu(chain); if (!fresh || chain.recent) return [];
    const have = new Set(fresh.map(f => dishKey(f.name, f.brand)));
    return (await oldMenu(chain)).filter(f => !have.has(dishKey(f.name, f.brand)));
  }
  const menuMem = new Map();
  async function oldMenu(chain) {
    if (menuMem.has(chain.db)) return menuMem.get(chain.db);
    const key = squash(chain.db) + MENU_YEAR + 'b'; // b: with trans fat and cholesterol
    let rows = null;
    try { rows = menuCache && await menuCache.get(key); } catch (e) { /* cache unavailable */ }
    if (!rows) {
      rows = await http(menuQuery(`restaurant='${soql(chain.db)}' AND year='${MENU_YEAR}'`, 2000));
      if (!Array.isArray(rows)) throw new Error('Menu unavailable');
      try { if (menuCache && rows.length) await menuCache.set(key, rows); } catch (e) { /* full: works without it */ }
    }
    const seen = new Set();
    const foods = rows.map(menuFood).filter(f => f && f.name && !seen.has(f.name + f.sv[0].l + f.n.kcal) && seen.add(f.name + f.sv[0].l + f.n.kcal));
    foods.sort((a, b) => a.cat.localeCompare(b.cat) || a.name.localeCompare(b.name));
    menuMem.set(chain.db, foods);
    return foods;
  }
  function filterMenu(foods, query) {
    const q = words(query); if (!q.length) return foods;
    return foods.map(f => [matchScore(q, f.name, f.desc), f]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  }
  // The 2025 menus are on the device, so their matches show at once…
  function searchFresh(query, limit = 20) {
    const hit = splitChain(query), q = words(query);
    if (hit) return filterMenu(freshMenu(hit.chain) || [], hit.rest).slice(0, limit);
    const out = [];
    for (const c of CHAINS) for (const f of freshMenu(c) || []) { const s = matchScore(q, f.name, ''); if (s) out.push([s, f]); }
    return out.sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1]);
  }
  // …and the 2018 ones follow underneath, so nothing moves while someone is about to tap.
  async function searchMenus(query, limit = 20) {
    await loadMore();
    const fresh = searchFresh(query, limit);
    let old = [];
    try { old = await searchOld(query, limit); } catch (e) { if (!fresh.length) throw e; }
    const have = new Set(fresh.map(f => f.brand + dishKey(f.name, f.brand)));
    return fresh.concat(old.filter(f => !have.has(f.brand + dishKey(f.name, f.brand))).slice(0, Math.max(5, limit - fresh.length)));
  }
  async function searchOld(query, limit) {
    const hit = splitChain(query);
    if (hit) return hit.chain.recent ? [] : filterMenu(freshMenu(hit.chain) ? await olderItems(hit.chain) : await oldMenu(hit.chain), hit.rest).slice(0, limit);
    const w = String(query).toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter(x => x.length > 1).slice(0, 5);
    if (!w.length) return [];
    const like = w.map(x => `upper(item_name) like '%${x}%'`).join(' AND ');
    const rows = await http(menuQuery(`year='${MENU_YEAR}' AND ${like}`, 120));
    const q = words(query);
    return (rows || []).map(menuFood).filter(Boolean).map(f => [matchScore(q, f.name, '') || 0.1, f])
      .sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1]);
  }

  // ---------------------------------------------------------------- packaged foods (Open Food Facts)
  const OFF_FIELDS = 'code,product_name,brands,serving_size,serving_quantity,nutriments';
  const OFF_MORE = [['ch', 'cholesterol'], ['tf', 'trans-fat'], ['mu', 'monounsaturated-fat'], ['pu', 'polyunsaturated-fat'], ['k', 'potassium'], ['ca', 'calcium'], ['fe', 'iron'], ['mg', 'magnesium'], ['zn', 'zinc'],
    ['va', 'vitamin-a'], ['vc', 'vitamin-c'], ['vd', 'vitamin-d'], ['ve', 'vitamin-e'], ['vk', 'vitamin-k'], ['b6', 'vitamin-b6'], ['b9', 'vitamin-b9'], ['b12', 'vitamin-b12']];
  function offFood(p) {
    if (!p || !p.nutriments) return null;
    const nm = p.nutriments, name = String(p.product_name || '').trim();
    if (!name) return null;
    const at = (suffix) => {
      const g = (k) => (nm[k + suffix] == null || nm[k + suffix] === '' ? null : num(nm[k + suffix]));
      let kcal = g('energy-kcal');
      if (kcal == null) { const kj = g('energy-kj') != null ? g('energy-kj') : g('energy'); if (kj != null) kcal = kj / 4.184; }
      if (kcal == null) return null;
      const n = { kcal }, put = (k, v, m = 1) => { if (v != null) n[k] = v * m; };
      put('p', g('proteins')); put('c', g('carbohydrates')); put('f', g('fat')); put('fb', g('fiber'));
      put('sg', g('sugars')); put('sf', g('saturated-fat')); put('na', g('sodium'), 1000);
      // Everything is stored in grams there. More than 20 days' worth in one go is a typing mistake.
      for (const [k, name] of OFF_MORE) { const v = g(name), m = NUT_INFO[k][1] === 'mg' ? 1e3 : NUT_INFO[k][1] === 'µg' ? 1e6 : 1; if (v != null && v >= 0 && v * m <= (DAILY[k] ? DAILY[k] * 20 : 100)) n[k] = v * m; }
      return n;
    };
    const brand = (Array.isArray(p.brands) ? p.brands.join(', ') : String(p.brands || '')).split(',')[0].replace(/^xx:/, '').trim();
    const common = { id: String(p.code), src: 'off', code: String(p.code), name, brand };
    const label = String(p.serving_size || '').replace(/(\d)\.0+(?=\s*(g|ml)\b)/gi, '$1').replace(/\uFFFD/g, '').trim();
    const inText = /([\d.]+)\s*(?:g|ml)\b/i.exec(label);
    const grams = num(p.serving_quantity) || (inText ? num(inText[1]) : 0);
    const per100 = at('_100g');
    if (per100) {
      // The database is typed in by volunteers: drop numbers that can't be real.
      if (per100.kcal > 950 || num(per100.p) + num(per100.c) + num(per100.f) > 110) return null;
      if (per100.na > 40000) delete per100.na;
      const sv = grams > 0 && grams < 3000 ? [{ l: /\d/.test(label) ? label : `1 serving (${grams} g)`, g: grams }] : [];
      sv.push({ l: '100 g', g: 100 });
      return withWeights({ ...common, base: 'g', n: per100, sv });
    }
    const each = at('_serving');
    return each && each.kcal < 4000 ? { ...common, base: 'x', n: each, sv: [{ l: label || '1 serving', x: 1 }] } : null;
  }
  async function searchPackaged(query, limit = 15) {
    const q = String(query).replace(/[^\p{L}\p{N} ]+/gu, ' ').trim(); if (q.length < 2) return [];
    const j = await http(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=${limit * 3}&fields=${OFF_FIELDS}`);
    const seen = new Set(), us = (h) => /^0\d{12}$/.test(String(h.code).padStart(13, '0')); // 0… = a US or Canadian barcode
    const hits = (j && j.hits) || [];
    // Volunteers mistype labels: rows whose calories don't fit their own macros go to the end.
    const odd = (f) => { const e = num(f.n.p) * 4 + num(f.n.c) * 4 + num(f.n.f) * 9; return Math.abs(e - f.n.kcal) > Math.max(40, f.n.kcal * 0.35) ? 1 : 0; };
    const foods = hits.filter(us).concat(hits.filter(h => !us(h))).map(offFood).filter(f => {
      if (!f) return false;
      const k = squash(f.name + f.brand) + Math.round(f.n.kcal);
      return !seen.has(k) && seen.add(k);
    });
    return foods.filter(f => !odd(f)).concat(foods.filter(odd)).slice(0, limit);
  }
  async function lookupBarcode(code) {
    const j = await http(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`);
    return j && j.product ? offFood({ ...j.product, code: j.product.code || code }) : null;
  }
  // 12-digit UPC-A and 13-digit EAN name the same product: compare without leading zeros.
  const sameCode = (a, b) => !!a && !!b && String(a).replace(/^0+/, '') === String(b).replace(/^0+/, '');

  // ---------------------------------------------------------------- the user's own numbers
  function dayEntries(day, meal) {
    const all = Object.entries((day && day.entries) || {}).map(([id, e]) => ({ ...e, id })).filter(e => e.food);
    return all.filter(e => !meal || e.meal === meal).sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  }
  const dayTotal = (day, meal) => sum(dayEntries(day, meal).map(e => e.n));

  // What the user eats often, best first for this meal. Each result carries the serving they last used.
  function usualFoods(days, meal, today = dayKey(), limit = 12) {
    const map = new Map();
    for (const [date, day] of Object.entries(days || {})) {
      const age = Math.round((keyDate(today) - keyDate(date)) / 864e5);
      if (age < 0 || age > 60) continue;
      for (const e of dayEntries(day)) {
        const k = foodKey(e.food), w = Math.exp(-age / 21) * (!meal || e.meal === meal ? 1 : 0.15);
        const cur = map.get(k) || { score: 0, last: '', e };
        cur.score += w;
        const stamp = date + (e.meal === meal ? '1' : '0') + (e.at || '');
        if (stamp > cur.last) { cur.last = stamp; cur.e = e; }
        if (date === today && e.meal === meal) cur.used = true;
        map.set(k, cur);
      }
    }
    return [...map.values()].filter(x => !x.used).sort((a, b) => b.score - a.score).slice(0, limit)
      .map(x => ({ food: x.e.food, sv: x.e.sv || 0, q: x.e.q || 1, n: x.e.n, meal: x.e.meal }));
  }
  function searchMine(profile, days, query, limit = 10) {
    const q = words(query), out = new Map();
    const add = (food, sv, qty, bonus) => {
      const s = q.length ? matchScore(q, food.name, food.brand) : 1;
      if (!s) return;
      const k = foodKey(food), prev = out.get(k);
      if (!prev || s + bonus > prev.s) out.set(k, { s: s + bonus, food, sv, q: qty });
    };
    for (const f of Object.values((profile && profile.foods) || {})) add(f, 0, 1, 3);
    for (const u of usualFoods(days, null, dayKey(), 200)) add(u.food, u.sv, u.q, 2);
    return [...out.values()].sort((a, b) => b.s - a.s).slice(0, limit);
  }
  function usedChains(days) {
    const count = new Map();
    for (const day of Object.values(days || {})) for (const e of dayEntries(day)) if (e.food.src === 'menu') count.set(e.food.brand, (count.get(e.food.brand) || 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => CHAINS.find(c => c.name === n)).filter(Boolean);
  }

  // A recipe is one of the user's foods: nutrition per portion, worked out from its ingredients.
  // site = the nutrition an imported recipe's own page gives per portion; useSite takes that instead.
  // An imported line nothing was found for is an item without a food.
  function recipeFood({ id, name, portions, items, url, site, useSite }) {
    const known = items.filter(i => i.food), all = known.map(i => nutrition(i.food, i.sv, i.q));
    const total = sum(all), k = 1 / Math.max(0.25, num(portions) || 1), n = {};
    // A vitamin only counts as known when most of the food (by calories) lists it: broth alone can't say
    // that a beef chili has no cholesterol.
    const lists = (key) => { const with_ = all.filter(x => x[key] != null); return with_.length && with_.reduce((s, x) => s + num(x.kcal), 0) >= total.kcal * 0.75; };
    for (const key of NUTS) if (MAIN.includes(key) || lists(key)) n[key] = roundNut(key, total[key] * k);
    if (useSite && site && site.kcal) { for (const key of NUTS) delete n[key]; Object.assign(n, site); }
    return { id: id || uid('r_'), src: 'recipe', name, base: 'x', n, sv: [{ l: '1 portion', x: 1 }], portions: num(portions) || 1,
      items: items.map(i => ({ ...(i.food ? { food: compactFood(i.food), sv: i.sv, q: i.q } : {}), ...(i.line ? { line: String(i.line).slice(0, 200) } : {}) })),
      ...(url ? { url } : {}), ...(site ? { site } : {}), ...(useSite ? { useSite: true } : {}) };
  }

  // Mifflin-St Jeor resting burn × activity, then the chosen pace. Never suggests below the usual
  // minimums (1,500 kcal men, 1,200 women) or losing faster than 2 lb a week.
  const ACTIVITY = [[1.2, 'Mostly sitting'], [1.375, 'Light exercise 1–3 days a week'], [1.55, 'Exercise 3–5 days a week'], [1.725, 'Hard exercise 6–7 days a week']];
  function suggestGoals({ sex, age, inches, pounds, activity, pace }) {
    const kg = num(pounds) * 0.45359237, cm = num(inches) * 2.54;
    if (!(kg > 25 && kg < 350 && cm > 120 && cm < 230 && num(age) >= 18 && num(age) < 100)) return null;
    const rest = 10 * kg + 6.25 * cm - 5 * num(age) + (sex === 'f' ? -161 : 5);
    const burn = rest * (num(activity) || 1.2), floor = sex === 'f' ? 1200 : 1500;
    const want = burn + Math.max(-2, Math.min(1, num(pace))) * 500;
    const kcal = Math.round(Math.max(floor, want) / 10) * 10;
    const p = Math.round(Math.min(num(pounds) * 0.8, kcal * 0.35 / 4)), f = Math.round(kcal * 0.28 / 9);
    return { kcal, p, f, c: Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4)), burn: Math.round(burn / 10) * 10, floored: want < floor };
  }

  function rangeStats(days, from, to, goals) {
    const list = [];
    for (let k = from; k <= to; k = addDays(k, 1)) { const t = days[k] && dayEntries(days[k]).length ? dayTotal(days[k]) : null; list.push({ date: k, t, ex: burned(days[k]), goal: goals ? budget(days[k], goalsOn(goals, k)) : 0 }); }
    const logged = list.filter(d => d.t), avg = {};
    for (const n of NUTS) avg[n] = logged.length ? roundNut(n, logged.reduce((s, d) => s + d.t[n], 0) / logged.length) : 0;
    const g = num(goals && goals.kcal);
    return { list, logged: logged.length, avg, onTarget: g ? logged.filter(d => Math.abs(d.t.kcal - d.goal) <= d.goal * 0.1).length : 0, burned: list.reduce((s, d) => s + d.ex, 0), workouts: list.filter(d => d.ex > 0).length };
  }
  function streak(days, today = dayKey()) {
    const has = (k) => days[k] && dayEntries(days[k]).length > 0;
    let k = has(today) ? today : addDays(today, -1), n = 0;
    while (has(k)) { n++; k = addDays(k, -1); }
    return n;
  }
  function topFoods(days, from, to, limit = 10) {
    const m = new Map();
    for (const [date, day] of Object.entries(days)) if (date >= from && date <= to) for (const e of dayEntries(day)) {
      const k = foodKey(e.food), c = m.get(k) || { food: e.food, times: 0, kcal: 0, p: 0 };
      c.times++; c.kcal += num(e.n && e.n.kcal); c.p += num(e.n && e.n.p); m.set(k, c);
    }
    return [...m.values()].sort((a, b) => b.kcal - a.kcal).slice(0, limit);
  }
  // Weigh-ins with a 7-day average, which is the line worth watching.
  function weightSeries(weights, from, to) {
    const pts = Object.entries(weights || {}).filter(([k, v]) => k <= to && num(v) > 0).map(([date, v]) => ({ date, v: num(v) })).sort((a, b) => a.date.localeCompare(b.date));
    return pts.map(p => {
      const lo = addDays(p.date, -6), w = pts.filter(x => x.date >= lo && x.date <= p.date);
      return { ...p, avg: r1(w.reduce((s, x) => s + x.v, 0) / w.length) };
    }).filter(p => p.date >= from);
  }
  // Columns for a chart of a range: days, or weeks and months once days would be too thin to read.
  // key = a nutrient (average of the logged days) or 'ex' (exercise calories, added up).
  function chartPoints(stats, key) {
    const n = stats.list.length, size = n <= 31 ? 'day' : n <= 120 ? 'week' : 'month', groups = new Map();
    stats.list.forEach((d, i) => { const id = size === 'day' ? d.date : size === 'week' ? Math.floor((n - 1 - i) / 7) : d.date.slice(0, 7); if (!groups.has(id)) groups.set(id, []); groups.get(id).push(d); });
    return [...groups.values()].map(g => {
      const on = g.filter(d => d.t), ex = g.reduce((s, d) => s + d.ex, 0);
      return { size, from: g[0].date, to: g[g.length - 1].date, days: on.length, v: key === 'ex' ? (ex || null) : on.length ? roundNut(key, on.reduce((s, d) => s + num(d.t[key]), 0) / on.length) : null };
    });
  }
  // "Tue, Dec 22", "Dec 14 – 20", "December 2026"
  function pointName(p) {
    if (p.size === 'day') return dayLabel(p.from);
    if (p.size === 'month') return keyDate(p.from).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const f = (k, o) => keyDate(k).toLocaleDateString(undefined, o), same = p.from.slice(0, 7) === p.to.slice(0, 7);
    return `${f(p.from, { month: 'short', day: 'numeric' })} – ${f(p.to, same ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
  }
  const niceTop = (v) => { const m = 10 ** Math.floor(Math.log10(Math.max(1, v))), k = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(x => x * m >= v); return k * m; };
  function toCSV(days, from, to) {
    // A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
    const cell = (v) => { let s = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [['Date', 'Meal', 'Food', 'Brand', 'Amount', ...NUTS.map(k => `${NUT_INFO[k][0]} (${NUT_INFO[k][1]})`)]];
    for (const date of Object.keys(days).sort()) if (date >= from && date <= to) for (const [m, label] of MEALS) for (const e of dayEntries(days[date], m)) {
      const n = entryNut(e);
      rows.push([date, label, e.food.name, e.food.brand || '', qtyText(e.food, e.sv, e.q), ...NUTS.map(k => (n[k] != null ? n[k] : ''))]);
    }
    for (const date of Object.keys(days).sort()) if (date >= from && date <= to) for (const x of dayExercise(days[date])) rows.push([date, 'Exercise', x.name, '', exerciseText(x), -Math.round(num(x.kcal))]);
    return rows.map(r => r.map(cell).join(',')).join('\r\n');
  }

  // ---------------------------------------------------------------- exercise
  // [name, MET, other words for it]. METs are from the 2024 Adult Compendium of Physical Activities.
  const EXERCISES = [
    ['Steps', 3, 'step count pedometer'],
    ['Walking, easy', 2.8, 'stroll 2.5 mph'], ['Walking, normal pace', 3.8, 'walk 3 mph treadmill'], ['Walking, brisk', 4.8, 'fast walk 3.5 mph treadmill'], ['Walking, very brisk', 5.5, 'power walk 4 mph treadmill'],
    ['Walking uphill', 5.3, 'incline treadmill'], ['Walking the dog', 3, 'dog walk'], ['Hiking', 6, 'hike trail'], ['Backpacking', 7.8, 'hike with a pack rucking'],
    ['Jogging', 7.5, 'jog run slow'], ['Running, 5 mph (12 min mile)', 8.5, 'run treadmill'], ['Running, 6 mph (10 min mile)', 9.3, 'run treadmill'], ['Running, 6.7 mph (9 min mile)', 10.5, 'run treadmill'], ['Running, 7.5 mph (8 min mile)', 11.8, 'run treadmill'], ['Running, 8.6 mph (7 min mile)', 12.5, 'run treadmill sprint'],
    ['Weight lifting', 3.5, 'weights strength lifting gym resistance training bench'], ['Weight lifting, heavy', 6, 'weights strength powerlifting bodybuilding squats deadlift gym'],
    ['Body-weight exercises', 3.8, 'push-ups pull-ups sit-ups squats lunges calisthenics core abs'], ['Circuit training', 7.5, 'crossfit bootcamp gym'], ['Interval training (HIIT)', 7, 'high intensity tabata crossfit'], ['Kettlebell swings', 9.8, 'gym'],
    ['Stationary bike, easy', 4, 'cycling gym peloton'], ['Stationary bike', 6.8, 'cycling gym peloton'], ['Spin class', 9, 'cycling indoor peloton'], ['Elliptical', 5, 'cross trainer gym'], ['Elliptical, hard', 9, 'cross trainer gym'], ['Rowing machine', 5, 'row erg gym'], ['Rowing machine, hard', 7.5, 'row erg gym'],
    ['Stair climber', 9.3, 'stairmaster gym'], ['Climbing stairs', 6.8, 'steps'], ['Jump rope', 11.8, 'skipping rope'], ['Aerobics', 7.3, 'step class'], ['Aerobics, low impact', 4.8, 'class'], ['Zumba', 6.5, 'dance class'],
    ['Yoga', 2.3, 'hatha'], ['Yoga, power', 4, 'vinyasa'], ['Pilates', 2.8, 'reformer'], ['Stretching', 2.3, 'mobility'],
    ['Cycling, easy', 5.8, 'bike ride bicycle'], ['Cycling, 10–12 mph', 6.8, 'bike ride bicycle'], ['Cycling, 12–14 mph', 8, 'bike ride bicycle'], ['Cycling, 14–16 mph', 10, 'bike ride bicycle fast'], ['Mountain biking', 8.5, 'bike ride bicycle trail'],
    ['Swimming, easy', 6, 'swim pool lake'], ['Swimming laps', 5.8, 'swim pool freestyle'], ['Swimming laps, fast', 9.8, 'swim pool freestyle'], ['Water aerobics', 5.5, 'pool'],
    ['Basketball', 6, 'hoops pickup'], ['Basketball, game', 8, 'hoops'], ['Basketball, shooting', 5, 'hoops'], ['Soccer', 7, 'football pickup'], ['Soccer, match', 9.5, 'football game'], ['Football, flag or touch', 8, 'american football'], ['Volleyball', 4], ['Beach volleyball', 8, 'sand'],
    ['Tennis, singles', 8], ['Tennis, doubles', 6], ['Pickleball', 4.5], ['Table tennis', 4, 'ping pong'], ['Badminton', 5.5], ['Racquetball', 7], ['Squash', 7.3], ['Baseball or softball', 5], ['Golf, walking', 4.3], ['Golf, with a cart', 3.5], ['Bowling', 3.8], ['Disc golf', 3.8, 'frisbee golf'], ['Ultimate frisbee', 8],
    ['Hockey', 8, 'ice field'], ['Lacrosse', 8], ['Rugby', 8.3], ['Gymnastics', 3.8], ['Trampoline', 6.3], ['Boxing, punching bag', 5.8, 'bag work'], ['Boxing, sparring', 7.8], ['Kickboxing', 7.3], ['Martial arts', 5.3, 'karate judo taekwondo practice'], ['Martial arts, hard', 10.3, 'jiu jitsu bjj judo mma karate'], ['Wrestling', 6],
    ['Rock climbing', 5.8, 'climb gym rope bouldering'], ['Rock climbing, hard', 8, 'climb gym rope bouldering'], ['Skateboarding', 5], ['Roller skating', 7, 'rollerblading inline'], ['Ice skating', 7],
    ['Skiing or snowboarding', 6.3, 'downhill ski'], ['Cross-country skiing', 8.5, 'ski nordic'], ['Kayaking', 5], ['Canoeing', 3.5], ['Paddleboarding', 6.5, 'sup'], ['Surfing', 3], ['Horse riding', 5.5, 'horseback'],
    ['Dancing', 5, 'club party'], ['Dancing, energetic', 5.5, 'line hip hop'], ['Playing with kids', 3.5, 'children'],
    ['House cleaning', 3.3, 'chores mopping vacuuming'], ['Mowing the lawn', 5.5, 'yard push mower'], ['Yard work', 4, 'gardening raking weeding'], ['Shoveling snow', 5.3, 'snow'], ['Moving furniture', 5.8, 'boxes lifting'],
  ].map(([name, met, alt]) => ({ name, met, alt: alt || '', ...(name === 'Steps' ? { steps: true } : {}) }));
  function searchExercises(query, limit = 30) {
    const q = words(query); if (!q.length) return [];
    return EXERCISES.map(x => [matchScore(q, x.name, x.alt), x]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1]);
  }
  // What it burns on top of sitting still (MET − 1), because the day's calories already include sitting
  // still. It's the same number a watch calls "active calories". 100 steps are about a minute.
  const exerciseKcal = (x, amount, kg) => Math.round(Math.max(0, num(x.met) - 1) * num(kg) * (x.steps ? num(amount) / 100 : num(amount)) / 60);
  const dayExercise = (day) => Object.entries((day && day.exercise) || {}).map(([id, x]) => ({ ...x, id })).sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  const exerciseText = (x) => (x.steps ? `${num(x.amount).toLocaleString()} steps` : num(x.amount) > 0 ? `${num(x.amount)} min` : 'Calories only');
  // A phone or watch (day.health, from Apple Health) usually saw the workout that was typed in too, so
  // the larger of the two counts, never both.
  const burned = (day) => Math.max(dayExercise(day).reduce((s, x) => s + num(x.kcal), 0), Math.round(num(day && day.health && day.health.kcal)));
  // Saving up for a big meal (goals.save): a little less on the days before it, all of it on the day.
  function goalsOn(goals, date) {
    const v = goals.save; if (!v || !date || date < v.from || date > v.date) return goals;
    const kcal = Math.max(0, num(goals.kcal) + (date === v.date ? num(v.extra) : -num(v.cut))), k = num(goals.kcal) ? kcal / num(goals.kcal) : 1;
    return { ...goals, kcal, c: Math.round(num(goals.c) * k), f: Math.round(num(goals.f) * k), saved: date === v.date ? num(v.extra) : -num(v.cut) };
  }
  const budget = (day, goals) => num(goals.kcal) + (goals.ex === false ? 0 : burned(day));
  function usualExercises(days, today = dayKey(), limit = 8) {
    const m = new Map();
    for (const date of Object.keys(days || {}).sort()) if (date <= today) for (const x of dayExercise(days[date])) { const c = m.get(x.name) || { n: 0 }; m.set(x.name, { n: c.n + 1, x, date }); }
    return [...m.values()].sort((a, b) => b.n - a.n || b.date.localeCompare(a.date)).slice(0, limit).map(v => v.x);
  }

  // ---------------------------------------------------------------- every nutrient
  // An entry's numbers, with the vitamins of USDA foods logged before those were kept.
  const entryNut = (e) => (e.food && e.food.src === 'usda' && e.n && e.n.k == null ? { ...nutrition(e.food, e.sv, e.q), ...e.n } : e.n || {});
  const loggedIn = (days, from, to) => Object.keys(days || {}).filter(k => k >= from && k <= to && dayEntries(days[k]).length);
  // Per logged day. `have` of `foods` = how many of the foods publish that number: restaurants never
  // list vitamins, so a low total can just mean nobody knows.
  function nutrientReport(days, from, to, goals = {}) {
    const dates = loggedIn(days, from, to), rows = {}; let foods = 0;
    for (const k of NUTS) rows[k] = { v: 0, have: 0, goal: num(goals[k]), limit: LIMITS.has(k) };
    for (const d of dates) for (const e of dayEntries(days[d])) { foods++; const n = entryNut(e); for (const k of NUTS) if (n[k] != null) { rows[k].v += num(n[k]); rows[k].have++; } }
    for (const k of NUTS) rows[k].v = rows[k].have ? roundNut(k, rows[k].v / dates.length) : null;
    return { days: dates.length, foods, rows };
  }
  function nutrientFoods(days, from, to, key, limit = 10) {
    const m = new Map(); let all = 0;
    for (const d of loggedIn(days, from, to)) for (const e of dayEntries(days[d])) {
      const v = num(entryNut(e)[key]); if (!v) continue;
      const k = foodKey(e.food), c = m.get(k) || { food: e.food, v: 0, times: 0 }; c.v += v; c.times++; all += v; m.set(k, c);
    }
    return [...m.values()].sort((a, b) => b.v - a.v).slice(0, limit).map(x => ({ ...x, v: roundNut(key, x.v), share: Math.round(x.v / all * 100) }));
  }
  function mealShare(days, from, to) {
    const dates = loggedIn(days, from, to), out = MEALS.map(([m, name]) => ({ meal: m, name, kcal: dates.reduce((s, d) => s + dayTotal(days[d], m).kcal, 0) })), all = out.reduce((s, x) => s + x.kcal, 0);
    return out.map(x => ({ ...x, kcal: dates.length ? Math.round(x.kcal / dates.length) : 0, share: all ? Math.round(x.kcal / all * 100) : 0 }));
  }
  // Where the calories come from, in percent.
  function macroShare(t) {
    const p = num(t.p) * 4, c = num(t.c) * 4, f = num(t.f) * 9, all = p + c + f; if (!all) return null;
    const a = Math.round(p / all * 100), b = Math.round(c / all * 100); return { p: a, c: b, f: Math.max(0, 100 - a - b) };
  }

  // ---------------------------------------------------------------- fasting
  const FASTS = [12, 14, 16, 18, 20];
  const hoursText = (ms) => { const m = Math.max(0, Math.floor(ms / 6e4)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
  function fastNow(fast, now = Date.now()) {
    if (!fast || !fast.start) return null;
    const start = Date.parse(fast.start), goal = num(fast.hours) * 36e5, gone = Math.max(0, now - start);
    return { gone, goal, part: Math.min(1, gone / (goal || 1)), done: gone >= goal, end: new Date(start + goal), start: new Date(start) };
  }
  function fastStats(fasts) {
    const list = Object.entries(fasts || {}).map(([id, f]) => ({ ...f, id, h: r1((Date.parse(f.end) - Date.parse(f.start)) / 36e5) })).filter(f => f.h > 0).sort((a, b) => b.end.localeCompare(a.end));
    const last = list.slice(0, 7);
    return { list, avg: last.length ? r1(last.reduce((s, f) => s + f.h, 0) / last.length) : 0, best: list.reduce((m, f) => Math.max(m, f.h), 0), hit: list.filter(f => f.h >= f.hours).length };
  }
  // The last thing eaten, as the likely start of a fast.
  function lastAte(days, now = new Date()) {
    let best = null; const t = dayKey(now);
    for (const k of [t, addDays(t, -1)]) for (const e of dayEntries(days[k])) { const at = Date.parse(e.at); if (at && dayKey(new Date(at)) === k && at <= +now && (!best || at > best)) best = at; }
    return best && +now - best < 16 * 36e5 ? new Date(best) : null;
  }

  // ---------------------------------------------------------------- reminders
  // They are ordinary alarms (settings.alarms), so the server already sends them to the phone with the
  // app closed. `all` = the days they're for; `days` leaves out today once that meal is logged, so
  // nobody is reminded of something they've done.
  const REMINDERS = [['breakfast', 'Breakfast', '09:30', 'Log your breakfast'], ['lunch', 'Lunch', '13:30', 'Log your lunch'], ['dinner', 'Dinner', '20:00', 'Log your dinner'], ['weigh', 'Weigh-in', '07:30', 'Step on the scale']];
  const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
  const isFoodAlarm = (a) => !!a && String(a.id).startsWith('food_');
  const getReminder = (alarms, what) => (alarms || []).find(a => a && a.id === 'food_' + what) || null;
  function setReminder(alarms, what, { on, time, days }) {
    const def = REMINDERS.find(r => r[0] === what), id = 'food_' + what, old = getReminder(alarms, what), rest = (alarms || []).filter(a => !a || a.id !== id);
    if (!def || !on) return rest;
    const all = (days && days.length ? days : old && old.all) || EVERY_DAY;
    return rest.concat({ id, label: def[3], time: /^\d{2}:\d{2}$/.test(time || '') ? time : (old && old.time) || def[2], days: [...all], all: [...all], enabled: true, sound: 'classic', lastFired: null, createdAt: (old && old.createdAt) || new Date().toISOString() });
  }
  // → a new list, or null when nothing has to change.
  function tidyReminders(alarms, store, now = new Date()) {
    let changed = false; const today = dayKey(now), dow = now.getDay();
    const next = (alarms || []).map(a => {
      if (!isFoodAlarm(a) || !Array.isArray(a.all)) return a;
      const what = a.id.slice(5), done = what === 'weigh' ? num(store.weights[today]) > 0 : dayEntries(store.day(today), what).length > 0;
      const left = done ? a.all.filter(d => d !== dow) : a.all, days = left.length ? left : a.all; // an empty list would mean "once"
      if (days.join() === (a.days || []).join()) return a;
      changed = true; return { ...a, days: [...days] };
    });
    return changed ? next : null;
  }

  // ---------------------------------------------------------------- recipes from a web page or pasted text
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔', deg: '°', eacute: 'é', ntilde: 'ñ' };
  const plain = (s) => { let t = String(s == null ? '' : s); for (let i = 0; i < 2; i++) t = t.replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, (/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) || 32)) : ENT[e.toLowerCase()] || m)); return t.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); };
  const firstNum = (v) => { const m = /\d+(\.\d+)?/.exec(Array.isArray(v) ? v.join(' ') : String(v == null ? '' : v)); return m ? num(m[0]) : 0; };
  const SITE_NUTS = { calories: 'kcal', proteinContent: 'p', carbohydrateContent: 'c', fatContent: 'f', fiberContent: 'fb', sugarContent: 'sg', saturatedFatContent: 'sf', transFatContent: 'tf', cholesterolContent: 'ch', sodiumContent: 'na' };
  // Recipe sites describe the recipe for Google in a block of JSON (schema.org/Recipe). That is all
  // this reads: the name, portions, ingredients and nutrition, never the instructions or pictures.
  function parseRecipePage(html, url) {
    const found = [], look = (o, depth) => {
      if (!o || typeof o !== 'object' || depth > 6) return;
      if (Array.isArray(o)) { o.forEach(x => look(x, depth + 1)); return; }
      if ([].concat(o['@type'] || []).some(t => /(^|\/)recipe$/i.test(String(t)))) found.push(o);
      for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) if (o[k]) look(o[k], depth + 1);
    };
    for (const m of String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      const t = m[1].replace(/^\s*(<!--|\/\/<!\[CDATA\[)|(-->|\/\/\]\]>)\s*$/g, '');
      try { look(JSON.parse(t), 0); } catch (e) { try { look(JSON.parse(t.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([\]}])/g, '$1')), 0); } catch (e2) { /* broken block */ } }
    }
    const lines = (o) => [].concat(o.recipeIngredient || o.ingredients || []).map(plain).filter(Boolean);
    const r = found.sort((a, b) => lines(b).length - lines(a).length)[0];
    let out = r && lines(r).length ? { name: plain(r.name || r.headline), portions: firstNum(r.recipeYield || r.yield), lines: lines(r) } : null;
    if (!out) { // older pages mark each ingredient instead
      const l = [...String(html).matchAll(/<(\w+)[^>]*itemprop=["'](?:recipeIngredient|ingredients)["'][^>]*>([\s\S]*?)<\/\1>/gi)].map(m => plain(m[2])).filter(Boolean);
      const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html), y = /itemprop=["']recipeYield["'][^>]*>([^<]*)/i.exec(html);
      if (!l.length) return null;
      out = { name: plain(t && t[1]).split(/ [|–-] /)[0], portions: firstNum(y && y[1]), lines: l };
    }
    const nu = r && r.nutrition, site = {};
    if (nu && typeof nu === 'object') for (const [k, id] of Object.entries(SITE_NUTS)) if (nu[k] != null && /\d/.test(String(nu[k]))) {
      let v = firstNum(String(nu[k]).replace(/,/g, '')); const s = String(nu[k]);
      if (/\bkj\b/i.test(s) && !/cal/i.test(s)) v /= 4.184;
      if (NUT_INFO[id][1] === 'mg' && /\d\s*g(rams?)?\b/i.test(s)) v *= 1000; else if (NUT_INFO[id][1] === 'g' && /\d\s*(mg|milligrams?)\b/i.test(s)) v /= 1000;
      site[id] = roundNut(id, v);
    }
    return { name: out.name.slice(0, 140) || 'Recipe', portions: out.portions > 0 && out.portions <= 100 ? out.portions : 4, lines: out.lines.slice(0, 60).map(l => l.slice(0, 200)), ...(site.kcal > 0 && site.kcal < 5000 ? { site } : {}), ...(url ? { url: String(url).slice(0, 500) } : {}) };
  }
  // A recipe copied out of a page, a message or a note.
  function parseRecipeText(text) {
    const all = String(text || '').split(/\r?\n/).map(l => plain(l).replace(/^[\s•▢☐□*·‣–-]+/, '').trim()).filter(Boolean); if (!all.length) return null;
    const y = /\b(?:serves|servings?|makes|yields?|portions?)\b\D{0,12}(\d+)|(\d+)\s*(?:servings|portions|people)\b/i.exec(all.join('\n'));
    const start = all.findIndex(l => /^ingredients?\b/i.test(l) && l.length < 40), from = start >= 0 ? start + 1 : 0;
    const stop = all.findIndex((l, i) => i >= from && l.length < 40 && /^(instructions?|directions?|method|steps?|preparation|how to make|notes?|nutrition)\b/i.test(l));
    const part = all.slice(from, stop < 0 ? undefined : stop), amount = /^(\d|[½¼¾⅓⅔⅛⅜⅝⅞⅙⅚⅕]|an?\s|one\s|two\s|three\s|half\s|pinch|dash|salt|pepper)/i;
    const lines = part.filter(l => l.length < 160 && !/^\D*\b(serves|servings?|makes|yields?|prep|cook|total) ?(time|:|\d)/i.test(l) && (amount.test(l) || start >= 0 && !/:$/.test(l) && l.split(' ').length < 9)).filter(l => amount.test(l) || start >= 0);
    if (!lines.length) return null;
    const title = (start > 0 ? all.slice(0, start) : all.slice(0, all.indexOf(lines[0]))).find(l => l.length < 90 && !/^(recipe|by |serves|servings?|makes|yield|prep|cook|total|jump to|print)/i.test(l));
    return { name: title || 'Recipe', portions: y ? num(y[1] || y[2]) || 4 : 4, lines: lines.slice(0, 60) };
  }

  const FRAC = { '½': .5, '¼': .25, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': .125, '⅜': .375, '⅝': .625, '⅞': .875, '⅙': 1 / 6, '⅚': 5 / 6, '⅕': .2 };
  const SAID = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, half: .5, dozen: 12 };
  // Volumes in cups, weights in grams.
  const VOL = { cup: 1, c: 1, tablespoon: 1 / 16, tbsp: 1 / 16, tbs: 1 / 16, tbl: 1 / 16, teaspoon: 1 / 48, tsp: 1 / 48, 'fl oz': 1 / 8, 'fluid ounce': 1 / 8, pint: 2, pt: 2, quart: 4, qt: 4, ml: 1 / 236.6, milliliter: 1 / 236.6, millilitre: 1 / 236.6, l: 1000 / 236.6, liter: 1000 / 236.6, litre: 1000 / 236.6, pinch: 1 / 768, dash: 1 / 384 };
  const MASS = { g: 1, gram: 1, gm: 1, kg: 1000, kilogram: 1000, oz: 28.35, ounce: 28.35, lb: 453.6, pound: 453.6 };
  const CANS = { can: 1, tin: 1, jar: 1, package: 1, pkg: 1, packet: 1, bag: 1, box: 1, carton: 1, container: 1, block: 1, bottle: 1 };
  const PIECES = ['clove', 'slice', 'stick', 'stalk', 'rib', 'head', 'bunch', 'sprig', 'ear', 'fillet', 'strip', 'leaf', 'leave', 'piece', 'scoop', 'sheet', 'handful', 'knob', 'link'];
  const unitOf = (w) => { const s = String(w || '').toLowerCase().replace(/\.$/, ''), one = s.length > 2 ? s.replace(/(?<=ch)es$|s$/, '') : s; for (const [kind, map] of [['vol', VOL], ['mass', MASS], ['can', CANS]]) for (const k of [s, one]) if (Object.hasOwn(map, k)) return { kind, by: map[k], u: k }; return w === 'T' ? { kind: 'vol', by: 1 / 16, u: 'tbsp' } : PIECES.includes(one) ? { kind: 'piece', u: one === 'leave' ? 'leaf' : one } : null; };
  function readAmount(s) { // → [number, what's left] or null
    let t = s.replace(/^(about|approx\.?|approximately|roughly|heaping|scant|generous|a generous)\s+/i, '');
    const one = (x) => {
      let m = /^(\d+)\s*(?:and\s+)?([½¼¾⅓⅔⅛⅜⅝⅞⅙⅚⅕])/.exec(x) || /^()([½¼¾⅓⅔⅛⅜⅝⅞⅙⅚⅕])/.exec(x); if (m) return [num(m[1]) + FRAC[m[2]], x.slice(m[0].length)];
      m = /^(\d+)(?:\s+|-|\s*and\s+)(\d+)\s*[/⁄]\s*(\d+)/.exec(x); if (m && +m[3]) return [num(m[1]) + m[2] / m[3], x.slice(m[0].length)];
      m = /^(\d+)\s*[/⁄]\s*(\d+)/.exec(x); if (m && +m[2]) return [m[1] / m[2], x.slice(m[0].length)];
      m = /^\d{1,3}(?:,\d{3})+|^\d*\.?\d+/.exec(x); if (m) return [num(m[0].replace(/,/g, '')), x.slice(m[0].length)];
      m = /^([a-z]+)\b/i.exec(x); if (m && SAID[m[1].toLowerCase()]) { const rest = x.slice(m[0].length).trim(), next = /^(a|dozen)\s+/i.exec(rest); return next && /dozen/i.test(next[1]) ? [SAID[m[1].toLowerCase()] * 12, rest.slice(next[0].length)] : [SAID[m[1].toLowerCase()], next && /half/i.test(m[1]) ? rest.slice(next[0].length) : rest]; }
      return null;
    };
    const a = one(t); if (!a) return null;
    const r = /^\s*(?:-|–|—|to|or)\s*(?=[\d½¼¾⅓⅔⅛])/.exec(a[1]), b = r && one(a[1].slice(r[0].length)); // "2 to 3": the middle
    return b && b[0] > a[0] ? [(a[0] + b[0]) / 2, b[1].trim()] : [a[0], a[1].trim()];
  }
  const PREP = /\b(fresh|freshly|finely|roughly|coarsely|thinly|thickly|lightly|chopped|minced|diced|sliced|grated|shredded|crumbled|peeled|seeded|cored|pitted|trimmed|cubed|halved|quartered|julienned|mashed|melted|softened|chilled|cold|warm|hot water|boiling|toasted|roasted|drained|rinsed|beaten|packed|divided|optional|organic|large|small|medium|medium-size|jumbo|extra-large|ripe|good-quality|store-bought|homemade|favorite|halves|pieces|cubes|wedges|chunks|florets|leaves|of|the)\b/gi;
  // "1 (15 oz) can black beans, drained" → { qty: 1, grams: 425, can: true, name: 'black beans' }
  function parseIngredient(line) {
    let s = plain(line).replace(/^[\s•▢☐□*·‣–-]+/, '').replace(/([a-z])\/([a-z])/gi, '$1 $2'), qty = null, unit = null, grams = null, can = false;
    const weigh = (t) => { const m = /(\d[\d./\s½¼¾⅓⅔⅛]*)[\s-]*(kg|kilograms?|g|grams?|ounces?|oz|lbs?|pounds?)\b/i.exec(t); if (!m) return null; const a = readAmount(m[1].trim()), u = unitOf(m[2]); return a && u && u.kind === 'mass' ? a[0] * u.by : null; };
    const am = readAmount(s);
    if (am) {
      qty = am[0]; s = am[1];
      const size = /^\(([^)]*)\)\s*/.exec(s), dash = !size && /^(\d[\d.]*)[\s-]*(ounces?|oz|g|grams?|pounds?|lbs?)\.?\s+(?=(cans?|jars?|packages?|pkgs?|bags?|box|boxes|cartons?|containers?|tins?|blocks?|bottles?)\b)/i.exec(s);
      let each = null;
      if (size) { each = weigh(size[1]); s = s.slice(size[0].length); } else if (dash) { each = weigh(dash[0]); s = s.slice(dash[0].length); }
      const fl = /^(fl\.? ?oz\.?|fluid ounces?)\s+/i.exec(s), w = fl ? [fl[0], 'fl oz'] : /^([a-z]+)\.?(?=[\s,(]|$)\s*/i.exec(s), sized = /^(small|medium|large|big)\s+/i.exec(s);
      const u = w && (fl ? { kind: 'vol', by: 1 / 8, u: 'fl oz' } : unitOf(w[1])) || (sized && (() => { const x = /^([a-z]+)\b/i.exec(s.slice(sized[0].length)); return x && (unitOf(x[1]) || {}).kind === 'piece' ? { ...unitOf(x[1]), skip: sized[0].length + x[0].length } : null; })());
      if (u) { unit = u; s = u.skip ? s.slice(u.skip) : s.slice(w[0].length); can = u.kind === 'can'; }
      if (unit && unit.kind === 'mass') grams = qty * unit.by;
      else if (each) grams = qty * each;
      const also = /^\s*\(([^)]*)\)/.exec(s); if (grams == null && also && weigh(also[1])) grams = weigh(also[1]) * (can || /each/i.test(also[1]) ? qty : 1);
      const later = !unit && grams == null && /\(([^)]*)\)/.exec(s); if (later && weigh(later[1])) grams = weigh(later[1]) * (/each/i.test(later[1]) ? qty : 1); // "1 whole chicken (about 4 pounds)"
      const plus = /^\s*(?:plus|\+|and)\s+/i.exec(s), more = plus && readAmount(s.slice(plus[0].length)); // "1 cup plus 2 tablespoons"
      if (more && unit && unit.kind === 'vol') { const w2 = /^([a-z]+)\.?\s*/i.exec(more[1]), u2 = w2 && unitOf(w2[1]); if (u2 && u2.kind === 'vol') { qty += more[0] * u2.by / unit.by; s = more[1].slice(w2[0].length); } }
    }
    const size = (/\b(small|medium|large)\b/i.exec(s) || [])[1];
    const dozen = qty && /^dozen\s+/i.exec(s); if (dozen) { qty *= 12; s = s.slice(dozen[0].length); }
    let name = s.replace(/\([^)]*\)?/g, ' ').replace(/\b(boneless|skinless|bone-in|skin-on|skin on)\b,?/gi, ' ').trim().split(/,|;| - | – /)[0].split(/\s+(?:or|plus|for|to taste|as needed|such as|like|at room|cut into|with|from|in)\s+/i)[0].replace(PREP, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!/\b(beef|pork|turkey|chicken|lamb|veal|bison|sausage|meat)\b/.test(name)) name = name.replace(/\bground\b/g, ' ').replace(/\s+/g, ' ').trim();
    return { line: plain(line), qty, unit: unit ? unit.u : null, kind: unit ? unit.kind : null, by: unit ? unit.by : null, grams, can, size: size ? size.toLowerCase() : null, name: name.slice(0, 80) };
  }
  // What recipes mean by a word, and what a cup of it weighs in grams (USDA household weights).
  // words | food | a cup | one of it
  const PANTRY = `
flour|All-purpose flour|125;bread flour|Bread Flour|125;cake flour|All-purpose flour|114;whole wheat flour|Whole Wheat Flour|120;almond flour|Almond Flour|104;coconut flour|Coconut Flour|112;sugar|Sugar|200;brown sugar|Brown Sugar|213;powdered sugar|Powdered Sugar|120
confectioner sugar|Powdered Sugar|120;icing sugar|Powdered Sugar|120;honey|Honey|339;maple syrup|Maple Syrup|315;syrup||320;butter|Butter|227;peanut butter|Peanut Butter|258;almond butter|Almond Butter|250;margarine|Butter|227
shortening|Vegetable oil|205;oil|Vegetable oil|218;olive oil|Olive Oil|218;sesame oil|Sesame Oil|218;coconut oil|Coconut Oil|218;egg|Egg, whole, raw|243|50;egg yolk|Egg Yolk|243|18;egg white|Egg Whites|243|33;milk|Milk, whole|244
skim milk||244;buttermilk|Buttermilk|245;heavy cream|Heavy Cream|238;whipping cream|Heavy Cream|238;double cream|Heavy Cream|238;half and half|Half and Half|242;cream||238;sour cream|Sour Cream|230;cream cheese|Cream Cheese|232
yogurt|Yogurt, whole milk, plain|245;greek yogurt|Greek Yogurt|245;coconut milk|Unsweetened Coconut Milk|226;condensed milk|Sweetened Condensed Milk|306;evaporated milk|Evaporated Milk|252;cheese|Cheddar Cheese|113;cheddar cheese|Cheddar Cheese|113;cheddar|Cheddar Cheese|113;mozzarella|Cheese, Mozzarella|113
mozzarella cheese|Cheese, Mozzarella|113;parmesan|Parmesan Cheese|100;parmesan cheese|Parmesan Cheese|100;feta|Feta Cheese|150;feta cheese|Feta Cheese|150;ricotta|Ricotta Cheese|246;ricotta cheese|Ricotta Cheese|246;cottage cheese|Cottage Cheese|226;baking powder|Baking Powder|221
baking soda|Baking Soda|221;salt|Table Salt|288;yeast|Active Dry Yeast|192|7;vanilla|Imitation Vanilla|208;vanilla extract|Imitation Vanilla|208;cocoa|Cocoa powder, unsweetened|86;cocoa powder|Cocoa powder, unsweetened|86;cornstarch|Cornstarch|128;corn starch|Cornstarch|128
chocolate chip|Chocolate Chips|170;chocolate|Semi-Sweet Chocolate|170;oat|Rolled Oats, dry|85;rolled oat|Rolled Oats, dry|85;bread crumb|Bread crumbs, dry|108;breadcrumb|Bread crumbs, dry|108;panko|Bread crumbs, dry|60;panko breadcrumb|Bread crumbs, dry|60;panko bread crumb|Bread crumbs, dry|60
rice|Enriched White Rice, dry|185;white rice|Enriched White Rice, dry|185;jasmine rice|Jasmine White Rice, dry|185;basmati rice|Basmati White Rice, dry|185;brown rice|Brown rice, dry|185;arborio rice|Enriched White Rice, dry|190;quinoa|Quinoa, dry|170;lentil|Brown Lentils, dry|192;couscous|Couscous, dry|173
pasta|Macaroni, dry|100;spaghetti|Macaroni, dry|100;penne|Macaroni, dry|95;macaroni|Macaroni, dry|116;rigatoni|Macaroni, dry|85;fettuccine|Macaroni, dry|100;linguine|Macaroni, dry|100;rotini|Macaroni, dry|90;elbow macaroni|Macaroni, dry|116
orzo|Orzo|170;farfalle|Macaroni, dry|80;noodle|Macaroni, dry|80;egg noodle|Egg Noodles, dry|50;lasagna noodle|Macaroni, dry|100|22;broth|Vegetable broth|240;stock|Vegetable broth|240;chicken broth|Vegetable broth|240;chicken stock|Vegetable broth|240
beef broth|Vegetable broth|240;beef stock|Vegetable broth|240;vegetable broth|Vegetable broth|240;vegetable stock|Vegetable broth|240;lemon juice|Lemon juice|244|45;lime juice|Lime juice|242|30;lemon|Lemon juice|212|45;lime|Lime juice|212|30;orange juice|Orange Juice|248
vinegar|Vinegar|239;apple cider vinegar|Vinegar|239;red wine vinegar|Vinegar|239;rice vinegar|Vinegar|239;white vinegar|Vinegar|239;balsamic vinegar|Balsamic vinegar|255;white wine|White wine|235;red wine|Red Wine|235;beer|Beer|237|355
soy sauce|Soy Sauce|255;worcestershire sauce|Worcestershire Sauce|275;fish sauce||288;hot sauce|Extra Hot Sauce|240;sriracha|Sriracha Sauce|270;ketchup|Tomato Ketchup|240;mustard|Yellow Mustard|249;dijon mustard|Spicy Brown Mustard|249;mayonnaise|Mayonnaise|220
mayo|Mayonnaise|220;salsa|Salsa Roja|259;barbecue sauce|Sweet Barbecue Sauce|280;hoisin sauce|Hoisin Sauce|256;tomato|Tomatoes, raw|180|123;cherry tomato|Cherry Tomatoes|149|17;grape tomato|Cherry Tomatoes|149|8;canned tomato|Tomatoes, Canned, Drained|240|411;crushed tomato|Tomatoes, Canned, Drained|240|411
tomato paste|Tomato Paste|262|170;tomato sauce|Tomato Sauce|245|245;marinara sauce|Marinara Sauce|250;onion|Onions, raw|160|150;yellow onion|Onions, raw|160|150;white onion|Onions, raw|160|150;red onion|Onions, raw|160|150;green onion|Green Onions, Frozen|100|15;scallion|Green Onions, Frozen|100|15
shallot|Onions, raw|160|40;garlic|Garlic, raw|136|3;garlic clove|Garlic, raw|136|3;leek|Onions, raw|89|89;carrot|Carrots, raw|128|61;celery|Celery, raw|101|40;bell pepper|Bell Peppers|149|119;red pepper|Red Bell Pepper|149|119;green pepper|Bell Peppers|149|119
jalapeno|Jalapenos|90|14;jalapeno pepper|Jalapenos|90|14;potato|White Potatoes|150|213;sweet potato|Sweet potato|133|150;broccoli|Broccoli, raw|91|300;cauliflower|Cauliflower, raw|107|575;spinach|Spinach, raw|30;kale|Kale, raw|21;lettuce|Lettuce, raw|36|300
cabbage|Cabbage, green, raw|89|900;mushroom|Mushrooms, raw|70|18;zucchini|Zucchini|124|196;cucumber|Cucumber, raw|104|300;corn|Corn Kernels|150|100;pea|Green peas, raw|145;frozen pea|Green Peas, Frozen|134;green bean|Green beans, raw|125;asparagus|Green Asparagus|134|16
avocado|Avocado, raw|150|150;eggplant|Italian Eggplant|82|458;black bean|Black Beans, Canned and Drained|177|255;kidney bean|Kidney Beans, Canned and Drained|177|255;pinto bean|Canned Pinto Beans, Drained|177|255;white bean|White Beans, Canned and Drained|177|255;cannellini bean|Cannellini Beans, Canned and Drained|177|255;chickpea|Chickpeas, Canned and Drained|164|250;garbanzo bean|Chickpeas, Canned and Drained|164|250
bean|Canned Pinto Beans, Drained|177|255;apple|Apple, raw|125|182;banana|Banana, raw|225|118;blueberry|Blueberries, raw|148;strawberry|Strawberries, raw|152|12;raisin|Raisins|165;orange|Orange, raw|180|131;walnut|Walnuts|117;pecan|Pecans|109
almond|Almonds|143;peanut|Peanuts, Roasted|146;cashew|Cashews, Roasted|137;chicken breast|Boneless Skinless Chicken Breast, Raw|140|200;chicken|Boneless Skinless Chicken Breast, Raw|140;chicken thigh|Chicken Thighs, Boneless Skinless, Raw|140|115;shredded chicken|Chicken Breast, Boneless Skinless, Cooked|140;cooked chicken|Chicken Breast, Boneless Skinless, Cooked|140;rotisserie chicken|Chicken Breast, Boneless Skinless, Cooked|140|600
ground beef|80% Lean Ground Beef, Raw|225;lean ground beef|90% Extra Lean Ground Beef, raw|225;ground turkey|Ground Turkey, Raw|225;ground chicken|Ground Chicken, Raw|225;ground pork|Ground Pork, Raw|225;bacon|Bacon, Cooked|80|8;shrimp|Brown Shrimp, raw|145|8;salmon|Atlantic Salmon, Raw||170;ham|Ham|140
sausage|Hot Italian Pork Sausage, Raw|140|85;parsley|Parsley, raw|60|60;cilantro|Cilantro, raw|16|45;basil|Basil, raw|24|25;dill|Dill|9;mint|Mint|25;thyme||43;rosemary|Rosemary|28;ginger|Ginger|96|15
tortilla|Enriched Flour Tortilla||44;flour tortilla|Enriched Flour Tortilla||44;corn tortilla|Corn Tortillas||26;bread|White Bread|45|29;protein powder|Whey Protein Powder|120|30;great northern bean|Great Northern Beans, Canned and Drained|177|255;navy bean|Canned Navy Beans, Drained|177|255;bbq sauce|Sweet Barbecue Sauce|280;oyster sauce|Oyster Sauce|288
teriyaki sauce|Teriyaki Sauce|288;almond milk|Almond milk|244;swiss cheese|Swiss Cheese|108|21;monterey jack cheese|Monterey Jack Cheese|113;dark chocolate|Dark Chocolate|170;pumpkin puree|Pumpkin Puree|245;pumpkin|Canned Pumpkin|245;italian sausage|Hot Italian Pork Sausage, Raw|140|85;pork chop|Boneless Pork Chop, Raw||170
flank steak|Flank Steak, Raw||680;chuck roast|Chuck Roast, Raw||1360;sirloin steak|Beef Sirloin Steak, Raw||227;stew meat|Chuck Roast, Raw|225;pork shoulder|Boneless Pork Shoulder, Raw||1360;pork tenderloin|Berkshire Pork Tenderloin, Raw||454;tofu|Firm Tofu|250|397;tortilla chip|Tortilla Chips|30;whole wheat bread|Whole Wheat Bread|45|32
russet potato|Russet Potatoes|150|213;red potato|Red Potatoes|150|150;red cabbage|Cabbage, red, raw|89|840`
    .trim().split(/[\n;]/).map(l => { const [w, food, cup, each] = l.split('|'); return { w: words(w), food: food || '', cup: num(cup), each: num(each) }; });
  const SPICE = /\b(pepper|cumin|paprika|cinnamon|oregano|powder|seasoning|nutmeg|clove|cayenne|flake|turmeric|coriander|thyme|rosemary|sage|cardamom|allspice|spice|herb|bay)\b/;
  let namedMap = null;
  function namedFood(name) {
    if (!namedMap || namedMap.more !== !!more()) { namedMap = new Map(); namedMap.more = !!more(); for (const f of moreFoods().concat(basicFoods())) namedMap.set(f.name.toLowerCase(), f); }
    return namedMap.get(name.toLowerCase()) || null;
  }
  // Grams in one cup of a food, from its own servings.
  function cupOf(food) {
    for (const s of food.sv || []) {
      const m = /^([\d.]+|[½¼¾⅓⅔⅛])?\s*(cups?|tbsps?|tablespoons?|tsps?|teaspoons?|fl oz)\b/i.exec(s.l); if (!m || !s.g) continue;
      const u = m[2].toLowerCase().replace(/s$/, ''), n = m[1] ? FRAC[m[1]] || num(m[1]) : 1; if (n) return s.g / (n * VOL[u]);
    }
    return 0;
  }
  // → { food, sv, q, line } (rough: true = worth a look), { line } when nothing fits, null for
  // what adds nothing: water, "salt to taste".
  function matchIngredient(line) {
    const p = parseIngredient(line), w = words(p.name), last = w[w.length - 1];
    if (!w.length || /^(water|ice|ice water|cooking spray|nonstick spray|nonstick cooking spray)$/.test(p.name)) return p.name ? null : { line: p.line };
    if (p.qty == null && (/^(salt|pepper|black pepper|salt and pepper|salt pepper|kosher salt|sea salt|salt black pepper)/.test(p.name) || /to taste|for (serving|garnish|dusting|frying|greasing)|optional|as needed/i.test(p.line))) return null;
    const have = p.can ? w.concat('canned') : w;
    const best = PANTRY.filter(x => x.w.every(y => have.includes(y)) && (x.w.includes(last) || x.w.includes('canned'))).sort((a, b) => b.w.length - a.w.length)[0];
    let food = best && best.food ? namedFood(best.food) : null, rough = !food;
    if (!food) for (let i = 0; i < w.length && !food; i++) food = searchBasics(w.slice(i).join(' '), 6).find(f => nameWords(f.name).length <= w.length - i + 2 && w.slice(i).every(x => nameWords(f.name + ' ' + (f.alt || '')).some(y => y.startsWith(x)))) || null;
    if (!food) return { line: p.line };
    if (best && best.food && w.length > best.w.length + 2) rough = true;
    const byG = (g, r) => { const i = food.sv.findIndex(s => s.l === 'gram'); return i >= 0 ? { food, sv: i, q: Math.max(1, Math.round(g)), line: p.line, ...(r ? { rough: true } : {}) } : { food, sv: 0, q: r1(g / (food.sv[0].g || 100)) || 0.1, line: p.line, ...(r ? { rough: true } : {}) }; };
    // A 15 oz can of beans holds about 9 oz of beans; the rest is the liquid that's poured off.
    if (p.grams) return byG(p.can && best && best.each && /drained/i.test(food.name) && !w.includes('tomato') ? p.grams * best.each / 425 : p.grams, rough);
    const cup = (best && best.cup) || cupOf(food) || (SPICE.test(p.name) ? 120 : 0);
    // "2 tbsp soy sauce" stays 2 tablespoons when the food has that serving.
    const same = p.kind === 'vol' ? { cup: 'cup', c: 'cup', tablespoon: 'tbsp|tablespoon', tbsp: 'tbsp|tablespoon', teaspoon: 'tsp|teaspoon', tsp: 'tsp|teaspoon' }[p.unit] : null;
    const like = same ? food.sv.findIndex(s => s.g && new RegExp(`^1 (${same})( \\(|$)`, 'i').test(s.l) && Math.abs(s.g / ((cup || s.g / p.by) * p.by) - 1) < 0.2) : -1;
    if (like >= 0) return { food, sv: like, q: Math.round(p.qty * 100) / 100 || 0.1, line: p.line, ...(rough ? { rough: true } : {}) };
    if (p.kind === 'vol') return byG((cup || 150) * p.by * p.qty, rough || !cup);
    if (p.qty == null) return byG((best && best.each) || 5, true);
    if (p.unit === 'stick' && w.includes('butter')) return byG(113 * p.qty, rough);
    // "2 large eggs", "3 cloves garlic": the food's own serving when it has that one.
    const own = food.sv.findIndex(s => s.g && (p.unit ? new RegExp('\\b' + p.unit, 'i').test(s.l) : (p.size && new RegExp('^1 ' + p.size + '\\b', 'i').test(s.l))));
    if (own >= 0) return { food, sv: own, q: r1(p.qty) || 0.1, line: p.line, ...(rough ? { rough: true } : {}) };
    const small = { slice: 28, sprig: 1, leaf: 1, handful: 30, knob: 15, strip: 15, bunch: 60 }[p.unit];
    const each = (p.unit === 'slice' || p.unit === 'strip') && best && best.each && best.each < 60 ? best.each : (p.unit && small) || (best && best.each) || (food.sv.find(s => s.g && !/^(gram|ounce)$|cup|tbsp|tsp|tablespoon|teaspoon|oz\b|100 g/i.test(s.l)) || {}).g;
    const scale = p.size === 'small' ? 0.7 : p.size === 'large' ? 1.3 : 1;
    return byG((each || 100) * (best && best.each && !p.unit && !/egg/.test(p.name) ? scale : 1) * p.qty, rough || !each);
  }
  // Everything an imported recipe needs to open in the editor.
  function draftRecipe(r) {
    const items = [], left = [];
    for (const l of r.lines) { const m = matchIngredient(l); if (m) items.push(m); else left.push(plain(l)); }
    return { id: null, name: r.name, portions: r.portions, items, left, ...(r.site ? { site: r.site } : {}), ...(r.url ? { url: r.url } : {}) };
  }

  // ---------------------------------------------------------------- the synced log
  // Firestore: users/{uid}/data/food (goals, nut, foods, meals, weights, prefs, fasts, asks) and one document per day
  // in users/{uid}/data/food/days/{YYYY-MM-DD}. Every change is a write to one field, so two devices
  // never overwrite each other's lists. Changes are kept in `pending` on the device until the server
  // has them, so food logged with no signal survives closing the app.
  const FAST_LABEL = 'Fasting goal'; // pwa/sw.js words the notification by this
  class Store {
    // local: { load(): obj|null|Promise, save(obj) }
    constructor({ local, keepDays = 60, source = 'app' }) {
      this.local = local; this.keepDays = keepDays; this.source = source;
      this.base = { profile: {}, days: {} };
      this.profile = {}; this.days = {};
      this.pending = {}; this._sent = {}; this._seq = 0;
      this._subs = new Set(); this._unsub = []; this.fb = null; this.loadedFrom = null;
    }
    async init() {
      let saved = null;
      try { saved = await this.local.load(); } catch (e) { console.warn('Food log cache:', e); }
      if (saved) {
        // Anything logged while the cache was still loading is newer than the cache.
        this.pending = { ...(saved.pending || {}), ...this.pending };
        for (const [k, d] of Object.entries(saved.days || {})) if (!this.base.days[k]) this.base.days[k] = d;
        if (!Object.keys(this.base.profile).length) this.base.profile = saved.profile || {};
        this._rebuild();
      }
      this._emit();
      this._flush();
      return this;
    }
    onChange(fn) { this._subs.add(fn); return () => this._subs.delete(fn); }
    _emit() { for (const fn of this._subs) { try { fn(); } catch (e) { console.error(e); } } }

    // ex: false = exercise doesn't add to the day's calories.
    get goals() { return { ...DEFAULT_GOALS, ...(this.profile.goals || {}), ex: this.prefs.exCount !== false, save: this.prefs.save || null }; }
    goalsOn(date) { return goalsOn(this.goals, date); }
    // A goal for every nutrient: the user's own, else the Daily Value on food labels. 0 = none.
    get nutGoals() { return { ...DAILY, ...(this.profile.nut || {}), ...this.goals }; }
    get fasts() { return this.profile.fasts || {}; }
    get asks() { return this.profile.asks || {}; }
    get hasGoals() { return !!(this.profile.goals && this.profile.goals.kcal); }
    get foods() { return this.profile.foods || {}; }
    get meals() { return this.profile.meals || {}; }
    get weights() { return this.profile.weights || {}; }
    get prefs() { return this.profile.prefs || {}; }
    day(k) { return this.days[k] || {}; }

    // ---- changes. path = ['p', field] | ['p', map, id] | ['d', date, field] | ['d', date, 'entries', id]
    _write(path, value) {
      const v = value === undefined ? null : JSON.parse(JSON.stringify(value));
      this.pending[path.join('|')] = { v, s: ++this._seq + Date.now() * 1000 };
      this._rebuild(path);
      this._save(true); this._emit(); this._flush();
    }
    _apply(doc, path, v) { // path inside the document
      if (path.length === 1) { if (v === null) delete doc[path[0]]; else doc[path[0]] = v; return; }
      const m = doc[path[0]] = { ...(doc[path[0]] || {}) };
      if (v === null) delete m[path[1]]; else m[path[1]] = v;
    }
    // What's shown = the last server copy with this device's unsent changes on top.
    _rebuild(only) {
      if (!only || only[0] === 'p') { this.profile = { ...this.base.profile }; }
      if (!only) this.days = {};
      const dates = only ? (only[0] === 'd' ? [only[1]] : []) : Object.keys(this.base.days);
      for (const k of dates) this.days[k] = { ...(this.base.days[k] || {}) };
      for (const [key, { v }] of Object.entries(this.pending)) {
        const p = key.split('|');
        if (only && (p[0] !== only[0] || (p[0] === 'd' && p[1] !== only[1]))) continue;
        if (p[0] === 'p') this._apply(this.profile, p.slice(1), v);
        else this._apply(this.days[p[1]] = this.days[p[1]] || {}, p.slice(2), v);
      }
    }
    _save(now) {
      clearTimeout(this._saveT);
      const go = () => {
        const cut = addDays(dayKey(), -this.keepDays), days = {};
        for (const [k, d] of Object.entries(this.base.days)) if (k >= cut) days[k] = d;
        try { const r = this.local.save({ v: 1, profile: this.base.profile, days, pending: this.pending }); if (r && r.catch) r.catch(e => console.warn('Food log cache:', e)); }
        catch (e) { console.warn('Food log cache:', e); }
      };
      if (now) go(); else this._saveT = setTimeout(go, 500);
    }

    // ---- Firestore. fb = { db, uid, FieldValue }
    connect(fb) {
      this.disconnect();
      this.fb = fb;
      this.profileRef = fb.db.collection('users').doc(fb.uid).collection('data').doc('food');
      this.daysCol = this.profileRef.collection('days');
      const clean = (d) => { const o = { ...d }; delete o._updatedAt; delete o._source; return o; };
      this._clean = clean;
      const warn = (e) => console.warn('Food sync:', e && e.message);
      this._unsub.push(this.profileRef.onSnapshot(s => {
        if (s.metadata && s.metadata.hasPendingWrites) return; // our own change on its way: already shown
        this.base.profile = s.exists ? clean(s.data()) : {};
        this._rebuild(['p']); this._save(); this._emit();
      }, warn));
      // Plate photos on their way to the PC and what it saw in them. Not part of the log, so not in _save.
      this.plates = []; this.platesCol = this.profileRef.collection('plates');
      if (this.platesCol.onSnapshot) this._unsub.push(this.platesCol.onSnapshot(s => { this.plates = s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => String(a.at).localeCompare(String(b.at))); this._emit(); }, warn));
      const from = addDays(dayKey(), -40);
      this.loadedFrom = from;
      this._unsub.push(this.daysCol.where('date', '>=', from).onSnapshot(s => {
        let changed = false;
        s.docChanges().forEach(c => {
          if (c.doc.metadata && c.doc.metadata.hasPendingWrites) return;
          if (c.type === 'removed') delete this.base.days[c.doc.id]; else this.base.days[c.doc.id] = clean(c.doc.data());
          this._rebuild(['d', c.doc.id]); changed = true;
        });
        if (changed) { this._save(); this._emit(); }
      }, warn));
      this._sent = {};
      this._flush();
    }
    disconnect() { this._unsub.forEach(fn => fn()); this._unsub = []; this.fb = null; clearTimeout(this._retryT); }
    // Older days than the live window, for looking back and for the long trend charts.
    async loadFrom(from) {
      if (!this.fb || (this.loadedFrom && from >= this.loadedFrom)) return;
      const to = this.loadedFrom; this.loadedFrom = from;
      try {
        const s = await this.daysCol.where('date', '>=', from).where('date', '<', to).get();
        s.forEach(d => { this.base.days[d.id] = this._clean(d.data()); this._rebuild(['d', d.id]); });
        this._save(); this._emit();
      } catch (e) { this.loadedFrom = to; console.warn('Food history:', e && e.message); }
    }
    _flush() {
      if (!this.fb) return;
      const docs = {};
      for (const [key, op] of Object.entries(this.pending)) {
        if (this._sent[key] === op.s) continue;
        const p = key.split('|'), id = p[0] === 'p' ? 'p' : p[1];
        (docs[id] = docs[id] || []).push({ key, op, path: p.slice(p[0] === 'p' ? 1 : 2) });
      }
      const { FieldValue } = this.fb;
      for (const [id, ops] of Object.entries(docs)) {
        const body = { _updatedAt: FieldValue.serverTimestamp(), _source: this.source }, fields = ['_updatedAt', '_source'];
        if (id !== 'p') { body.date = id; fields.push('date'); }
        for (const { op, path } of ops) {
          const v = op.v === null ? FieldValue.delete() : op.v;
          if (path.length === 1) body[path[0]] = v; else (body[path[0]] = body[path[0]] || {})[path[1]] = v;
          fields.push(path.join('.'));
        }
        ops.forEach(o => { this._sent[o.key] = o.op.s; });
        const ref = id === 'p' ? this.profileRef : this.daysCol.doc(id);
        ref.set(body, { mergeFields: fields }).then(() => {
          // Fold into the server copy at once, so nothing flickers while the snapshot catches up.
          const doc = id === 'p' ? this.base.profile : (this.base.days[id] = this.base.days[id] || { date: id });
          for (const o of ops) {
            this._apply(doc, o.path, o.op.v);
            if (this.pending[o.key] && this.pending[o.key].s === o.op.s) { delete this.pending[o.key]; delete this._sent[o.key]; }
          }
          this._save();
        }).catch(e => {
          console.warn('Food sync:', e && e.message);
          ops.forEach(o => { if (this._sent[o.key] === o.op.s) delete this._sent[o.key]; });
          clearTimeout(this._retryT); this._retryT = setTimeout(() => this._flush(), 30000);
        });
      }
    }

    // ---- what the screens call
    addEntry(date, { meal, food, sv = 0, q = 1, at }) {
      const f = compactFood(food), id = uid('e_');
      this._write(['d', date, 'entries', id], { meal, food: f, sv, q: num(q), n: nutrition(f, sv, q), at: at || new Date().toISOString() });
      return id;
    }
    updateEntry(date, id, patch) {
      const cur = ((this.days[date] || {}).entries || {})[id]; if (!cur) return;
      const e = { ...cur, ...patch }; e.q = num(e.q); e.n = nutrition(e.food, e.sv, e.q);
      this._write(['d', date, 'entries', id], e);
    }
    removeEntry(date, id) {
      const cur = ((this.days[date] || {}).entries || {})[id]; if (!cur) return null;
      this._write(['d', date, 'entries', id], null); return cur;
    }
    restoreEntry(date, id, entry) { this._write(['d', date, 'entries', id], entry); }
    copyMeal(from, meal, to, toMeal) {
      return dayEntries(this.days[from], meal).map(e => this.addEntry(to, { meal: toMeal || meal, food: e.food, sv: e.sv, q: e.q }));
    }
    setWater(date, oz) { this._write(['d', date, 'water'], Math.max(0, Math.round(num(oz)))); }
    // What exercise is worked out with: the latest weigh-in, else the weight typed under Goals.
    bodyKg() {
      const k = Object.keys(this.weights).sort().pop(), kg = (this.prefs.weightUnit === 'kg') ? 1 : 0.45359237, v = k ? num(this.weights[k]) * kg : num((this.prefs.calc || {}).lb) * 0.45359237;
      return v > 25 && v < 350 ? v : null;
    }
    addExercise(date, x) {
      const id = uid('x_'); this._write(['d', date, 'exercise', id], { name: String(x.name || 'Exercise').slice(0, 80), kcal: Math.max(0, Math.round(num(x.kcal))), amount: num(x.amount), ...(x.met ? { met: num(x.met) } : {}), ...(x.steps ? { steps: true } : {}), at: x.at || new Date().toISOString() });
      return id;
    }
    updateExercise(date, id, patch) { const cur = ((this.days[date] || {}).exercise || {})[id]; if (cur) this._write(['d', date, 'exercise', id], { ...cur, ...patch }); }
    removeExercise(date, id) { const cur = ((this.days[date] || {}).exercise || {})[id]; if (!cur) return null; this._write(['d', date, 'exercise', id], null); return cur; }
    restoreExercise(date, id, x) { this._write(['d', date, 'exercise', id], x); }
    // null = back to the standard goal, 0 = no goal
    setNutGoal(k, v) { if (EXTRA.includes(k) || ['fb', 'sg', 'sf', 'na'].includes(k)) this._write(['p', 'nut', k], v == null || v === '' ? null : Math.max(0, roundNut(k, num(v)))); }
    // Changing the unit converts the weigh-ins too, so the graph doesn't jump.
    setWeightUnit(unit) {
      const was = this.prefs.weightUnit || 'lb'; if (unit === was) return;
      const by = unit === 'kg' ? 0.45359237 : 2.20462262;
      for (const [k, v] of Object.entries(this.weights)) this._write(['p', 'weights', k], r1(num(v) * by));
      if (this.prefs.goalWeight) this.setPref('goalWeight', r1(this.prefs.goalWeight * by));
      this.setPref('weightUnit', unit);
    }

    // ---- fasting. One fast at a time in prefs.fast, finished ones in fasts. Its end is one of the
    // app's normal timers, so the server tells the phone even while the app is closed.
    startFast(hours, start = new Date()) {
      const old = this.prefs.fast; if (old) this._stopTimer(old);
      const f = { start: new Date(start).toISOString(), hours: Math.min(24, Math.max(1, num(hours) || 16)) };
      f.timer = this._startTimer(new Date(+new Date(f.start) + f.hours * 36e5), f.hours);
      this.setPref('fast', f); this.setPref('fastHours', f.hours);
    }
    endFast(end = new Date()) {
      const f = this.prefs.fast; if (!f) return null;
      this._stopTimer(f); this.setPref('fast', null);
      if (+new Date(end) - Date.parse(f.start) < 6e5) return null; // under 10 minutes: a slip
      const id = uid('q_'); this._write(['p', 'fasts', id], { start: f.start, end: new Date(end).toISOString(), hours: f.hours }); return id;
    }
    deleteFast(id) { const f = this.fasts[id]; this._write(['p', 'fasts', id], null); return f; }
    restoreFast(id, f) { this._write(['p', 'fasts', id], f); }
    _startTimer(end, hours) {
      if (!this.fb || +end <= Date.now()) return null;
      const id = `timer_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      this.fb.db.collection('timers').doc(id).set({ uid: this.fb.uid, label: FAST_LABEL, durationSeconds: Math.round(hours * 3600), repeat: false, startedAt: new Date(+end - hours * 36e5), expiresAt: end, status: 'active', notificationSent: false, createdAt: new Date().toISOString(), createdVia: 'food' }).catch(e => console.warn('Fast timer:', e && e.message));
      return id;
    }
    _stopTimer(f) { // one that has already rung is the server's to close
      if (!this.fb || !f.timer || Date.parse(f.start) + f.hours * 36e5 <= Date.now()) return;
      this.fb.db.collection('timers').doc(f.timer).update({ status: 'cancelled' }).catch(e => console.warn('Fast timer:', e && e.message));
    }

    // ---- plate photos. The phone sends them here, the PC's local AI reads them and deletes them.
    // { at, date, meal, note, photos: [base64], thumb, status: 'new' | 'reading' | 'done' | 'err', foods?, err? }
    sendPlate(p) { if (!this.platesCol) return null; const id = uid('pl_'); this.platesCol.doc(id).set({ ...p, status: 'new', at: new Date().toISOString() }).catch(e => console.warn('Plate:', e && e.message)); return id; }
    setPlate(id, o) { const b = { ...o }; if (b.photos === null) b.photos = this.fb.FieldValue.delete(); return this.platesCol.doc(id).update(b).catch(e => console.warn('Plate:', e && e.message)); }
    dropPlate(id) { this.plates = (this.plates || []).filter(p => p.id !== id); if (this.platesCol) this.platesCol.doc(id).delete().catch(e => console.warn('Plate:', e && e.message)); }

    // ---- recipe links. A phone's browser may not open other sites' pages, so the PC does it: the
    // phone leaves the link here and the desktop app puts the ingredients beside it.
    askRecipe(url) { const id = uid('a_'); this._write(['p', 'asks', id], { url, at: new Date().toISOString() }); return id; }
    answerAsk(id, got) { const a = this.asks[id]; if (a) this._write(['p', 'asks', id], { url: a.url, at: a.at, ...got }); }
    dropAsk(id) { if (this.asks[id]) this._write(['p', 'asks', id], null); }

    setWeight(date, v) { this._write(['p', 'weights', date], num(v) > 0 ? r1(num(v)) : null); }
    setGoals(g) { const o = {}; for (const k of Object.keys(DEFAULT_GOALS)) o[k] = Math.max(0, Math.round(num(g[k]))); this._write(['p', 'goals'], o); }
    setPref(k, v) { this._write(['p', 'prefs', k], v); }
    saveFood(food) {
      const f = food.src === 'recipe' ? food : { ...compactFood(food), src: food.src || 'mine' };
      if (!f.id || f.id === 'undefined') f.id = uid('f_');
      this._write(['p', 'foods', f.id], f); return f;
    }
    deleteFood(id) { this._write(['p', 'foods', id], null); }
    saveMeal(name, items, id = uid('m_')) {
      this._write(['p', 'meals', id], { id, name, items: items.map(i => ({ food: compactFood(i.food), sv: i.sv || 0, q: num(i.q) || 1 })) }); return id;
    }
    deleteMeal(id) { this._write(['p', 'meals', id], null); }
    logMeal(date, meal, saved) { return saved.items.map(i => this.addEntry(date, { meal, ...i })); }
    foodByCode(code) {
      const mine = Object.values(this.foods).find(f => sameCode(f.code, code));
      if (mine) return mine;
      for (const d of Object.values(this.days)) for (const e of dayEntries(d)) if (sameCode(e.food.code, code)) return e.food;
      return null;
    }
  }

  // ---------------------------------------------------------------- barcode reader
  // iPhone browsers have no built-in barcode reader, so this reads UPC-A, EAN-13, EAN-8 and UPC-E
  // from plain grayscale pixels. It works on edge positions (steepest brightness change), which hold
  // up better than a black/white cut-off when the picture is soft or unevenly lit.
  const L_WIDTHS = [[3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2], [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2]];
  const G_WIDTHS = L_WIDTHS.map(w => [...w].reverse());
  const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const UPCE_PARITY = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'];

  function checkDigitOk(code) { // works for 8, 12 and 13 digits
    let s = 0;
    for (let i = 0; i < code.length; i++) s += +code[code.length - 1 - i] * (i % 2 ? 3 : 1);
    return s % 10 === 0;
  }
  function expandUpcE(ns, d, chk) {
    const last = +d[5];
    const body = last <= 2 ? d.slice(0, 2) + d[5] + '0000' + d.slice(2, 5)
      : last === 3 ? d.slice(0, 3) + '00000' + d.slice(3, 5)
      : last === 4 ? d.slice(0, 4) + '00000' + d[4]
      : d.slice(0, 5) + '0000' + d[5];
    return ns + body + chk;
  }
  // Box blur, run twice (close to a Gaussian), in one pass each.
  function blurLine(line, r) {
    let a = line;
    for (let k = 0; k < 2; k++) {
      const n = a.length, o = new Float32Array(n); let t = 0;
      for (let i = -r; i <= r; i++) t += a[Math.max(0, i)];
      for (let i = 0; i < n; i++) { o[i] = t / (2 * r + 1); t += a[Math.min(n - 1, i + r + 1)] - a[Math.max(0, i - r)]; }
      a = o;
    }
    return a;
  }
  function edgesOf(s) {
    const n = s.length;
    const d = new Float32Array(n);
    let peak = 0;
    for (let i = 1; i < n - 1; i++) { d[i] = s[i + 1] - s[i - 1]; const a = Math.abs(d[i]); if (a > peak) peak = a; }
    if (peak < 10) return [];
    // A local strength window keeps faint bars in a shaded corner without letting noise in elsewhere.
    const win = Math.max(12, n >> 4), loc = new Float32Array(Math.ceil(n / win) + 2);
    for (let i = 0; i < n; i++) { const b = (i / win) | 0, a = Math.abs(d[i]); if (a > loc[b]) loc[b] = a; }
    const out = [];
    let sign = 0, best = 0, bi = -1;
    const push = () => {
      if (bi < 1) return;
      const a = Math.abs(d[bi - 1]), b = Math.abs(d[bi]), c = Math.abs(d[bi + 1]), den = a - 2 * b + c;
      out.push({ x: bi + (den ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0), sign });
    };
    for (let i = 1; i < n - 1; i++) {
      const b = (i / win) | 0, near = Math.max(loc[b], loc[b + 1], b ? loc[b - 1] : 0);
      const a = Math.abs(d[i]);
      if (a < Math.max(5, near * 0.16, peak * 0.05)) continue;
      const sg = d[i] > 0 ? 1 : -1;
      if (sg !== sign) { push(); sign = sg; best = a; bi = i; } else if (a > best) { best = a; bi = i; }
    }
    push();
    return out;
  }
  function readDigit(w, i, unit) {
    const sumW = w[i] + w[i + 1] + w[i + 2] + w[i + 3];
    if (sumW < unit * 5.6 || sumW > unit * 8.4) return null;
    const k = 7 / sumW, a = w[i] * k, b = w[i + 1] * k, c = w[i + 2] * k, e = w[i + 3] * k;
    let best = null, second = 99;
    for (let set = 0; set < 2; set++) {
      const pats = set ? G_WIDTHS : L_WIDTHS;
      for (let v = 0; v < 10; v++) {
        const p = pats[v];
        // Edge-to-matching-edge distances ignore ink spread; the plain widths break the ties.
        const err = Math.abs(a + b - p[0] - p[1]) + Math.abs(b + c - p[1] - p[2]) + 0.4 * (Math.abs(a - p[0]) + Math.abs(b - p[1]) + Math.abs(c - p[2]) + Math.abs(e - p[3]));
        if (!best || err < best.err) { if (best) second = best.err; best = { v, g: set === 1, err }; } else if (err < second) second = err;
      }
    }
    best.gap = second - best.err;
    return best.err < 1.5 && best.gap > 0.12 ? best : null;
  }
  const near1 = (w, unit) => w > unit * 0.45 && w < unit * 1.65;
  // Printing and blur make every bar a little wide and every space a little narrow (or the reverse).
  // The guard bars are all exactly one unit wide, so they show by how much: undo it before reading.
  // marks = offsets of the guard runs from the first bar; even offsets are bars.
  function evenOut(w, i, len, marks) {
    let bar = 0, nb = 0, gap = 0, ng = 0;
    for (const m of marks) if (m % 2) { gap += w[i + m]; ng++; } else { bar += w[i + m]; nb++; }
    const g = (bar / nb - gap / ng) / 2, out = w.slice(i, i + len);
    for (let k = 0; k < len; k++) out[k] = Math.max(0.05, out[k] + (k % 2 ? g : -g));
    return out;
  }
  const EAN13_MARKS = [0, 1, 2, 27, 28, 29, 30, 31, 56, 57, 58], EAN8_MARKS = [0, 1, 2, 19, 20, 21, 22, 23, 40, 41, 42], UPCE_MARKS = [0, 1, 2, 27, 28, 29, 30, 31, 32];
  function decodeRuns(raw, i0) { // raw[i0] is the first bar of a possible start guard
    let w = raw, i = i0;
    const quiet = i > 0 ? w[i - 1] : 1e9;
    const span = (n) => { let s = 0; for (let k = 0; k < n; k++) s += w[i + k]; return s; };
    const digits = (at, n, unit) => { const o = []; for (let k = 0; k < n; k++) { const d = readDigit(w, at + k * 4, unit); if (!d) return null; o.push(d); } return o; };
    const guard = (at, n, unit) => { for (let k = 0; k < n; k++) if (!near1(w[at + k], unit)) return false; return true; };
    const after = (at) => (at < raw.length ? raw[at] : 1e9);
    const use = (len, marks) => { w = evenOut(raw, i0, len, marks); i = 0; };
    const reset = () => { w = raw; i = i0; };
    if (i + 59 <= w.length) {
      const u = span(59) / 95, clear = quiet > u * 4 && after(i + 59) > u * 4;
      if (clear) use(59, EAN13_MARKS);
      if (clear && guard(i, 3, u) && guard(i + 27, 5, u) && guard(i + 56, 3, u)) {
        const l = digits(i + 3, 6, u), r = l && digits(i + 32, 6, u);
        if (l && r && r.every(d => !d.g)) {
          const first = EAN_PARITY.indexOf(l.map(d => (d.g ? 'G' : 'L')).join(''));
          const code = first + l.map(d => d.v).join('') + r.map(d => d.v).join('');
          if (first >= 0 && checkDigitOk(code)) return code;
        }
      }
    }
    reset();
    if (i + 43 <= w.length) {
      const u = span(43) / 67, clear = quiet > u * 5 && after(i + 43) > u * 5;
      if (clear) use(43, EAN8_MARKS);
      if (clear && guard(i, 3, u) && guard(i + 19, 5, u) && guard(i + 40, 3, u)) {
        const l = digits(i + 3, 4, u), r = l && digits(i + 24, 4, u);
        if (l && r && l.every(d => !d.g) && r.every(d => !d.g)) {
          const code = l.map(d => d.v).join('') + r.map(d => d.v).join('');
          if (checkDigitOk(code)) return code;
        }
      }
    }
    reset();
    if (i + 33 <= w.length) {
      const u = span(33) / 51, clear = quiet > u * 6 && after(i + 33) > u * 6;
      if (clear) use(33, UPCE_MARKS);
      if (clear && guard(i, 3, u) && guard(i + 27, 6, u)) {
        const l = digits(i + 3, 6, u);
        // Six digits and one weak check: only take it when every digit is clear-cut.
        if (l && l.every(d => d.err < 1.1 && d.gap > 0.35)) {
          const par = l.map(d => (d.g ? 'G' : 'L')).join(''), inv = par.replace(/[GL]/g, c => (c === 'G' ? 'L' : 'G'));
          const ns = UPCE_PARITY.includes(par) ? '0' : UPCE_PARITY.includes(inv) ? '1' : null;
          if (ns) {
            const code = expandUpcE(ns, l.map(d => d.v).join(''), String(UPCE_PARITY.indexOf(ns === '0' ? par : inv)));
            if (checkDigitOk(code)) return code;
          }
        }
      }
    }
    return null;
  }
  // As it is, then smoothed (grainy pictures), then sharpened at three strengths (out of focus).
  function decodeLine(line) {
    const hit = decodeEdges(line);
    if (hit) return hit;
    const n = line.length, soft = new Float32Array(n);
    for (let i = 0; i < n; i++) soft[i] = (line[i > 0 ? i - 1 : 0] + 2 * line[i] + line[i < n - 1 ? i + 1 : n - 1]) / 4;
    const h2 = decodeEdges(soft);
    if (h2) return h2;
    for (const [r, k] of [[2, 1.5], [3, 2.2], [5, 2.5]]) {
      const b = blurLine(soft, r), o = new Float32Array(n);
      for (let i = 0; i < n; i++) o[i] = soft[i] + k * (soft[i] - b[i]);
      const h = decodeEdges(o);
      if (h) return h;
    }
    return null;
  }
  function decodeEdges(line) {
    const e = edgesOf(line);
    if (e.length < 34) return null;
    const w = []; for (let i = 1; i < e.length; i++) w.push(e[i].x - e[i - 1].x);
    for (let i = 0; i + 33 <= w.length; i++) if (e[i].sign < 0) { const c = decodeRuns(w, i); if (c) return c; } // dark run
    const back = [...w].reverse();
    for (let i = 0; i + 33 <= back.length; i++) if (e[e.length - 1 - i].sign > 0) { const c = decodeRuns(back, i); if (c) return c; }
    return null;
  }
  // rgba: ImageData.data. Reads several lines across the picture and returns { code, votes } or null.
  function readBarcode(rgba, w, h, { lines = 13, vertical = false } = {}) {
    const len = vertical ? h : w, across = vertical ? w : h, votes = new Map(), buf = new Float32Array(len);
    for (let i = 0; i < lines; i++) {
      const c = Math.min(across - 2, Math.max(1, Math.round((i + 0.5) / lines * across)));
      for (let x = 0; x < len; x++) {
        let v = 0;
        for (let o = -1; o <= 1; o++) { const j = 4 * (vertical ? x * w + c + o : (c + o) * w + x); v += rgba[j] * 0.3 + rgba[j + 1] * 0.59 + rgba[j + 2] * 0.11; }
        buf[x] = v / 3;
      }
      const code = decodeLine(buf);
      if (code) votes.set(code, (votes.get(code) || 0) + 1);
    }
    let best = null;
    for (const [code, n] of votes) if (!best || n > best.votes) best = { code, votes: n };
    return best;
  }
  // Collects reads over camera frames and only answers once separate frames agree. The two short
  // formats carry less error checking than EAN-13, so they need one more.
  function barcodeVoter() {
    const seen = new Map();
    return (hit) => {
      if (!hit) return null;
      const n = (seen.get(hit.code) || 0) + 1; seen.set(hit.code, n);
      return n >= (hit.code.length === 13 ? 2 : 3) ? hit.code : null;
    };
  }

  return {
    NUTS, MAIN, EXTRA, NUT_INFO, NUT_GROUPS, DAILY, LIMITS, MEALS,
    EXERCISES, searchExercises, exerciseKcal, dayExercise, exerciseText, burned, budget, goalsOn, readAmount, usualExercises,
    chartPoints, pointName, niceTop, entryNut, nutrientReport, nutrientFoods, mealShare, macroShare, roundNut,
    FASTS, FAST_LABEL, hoursText, fastNow, fastStats, lastAte,
    REMINDERS, isFoodAlarm, getReminder, setReminder, tidyReminders,
    parseRecipePage, parseRecipeText, parseIngredient, matchIngredient, draftRecipe, DEFAULT_GOALS, ACTIVITY, CHAINS, MENU_YEAR,
    num, r1, uid, nutrition, sum, foodKey, servingLabel, qtyText, compactFood, defaultQty,
    dayKey, keyDate, addDays, dayLabel, mealForTime,
    setHttp, setMenuCache, setMoreLoader, loadMore, freshMenu, olderItems, searchFresh, dishKey, basicFoods, dishFoods, EST, fromOpen, MORE_URL, searchBasics, splitChain, findChains, chainMenu, filterMenu, searchMenus, searchPackaged, lookupBarcode,
    dayEntries, dayTotal, usualFoods, searchMine, usedChains, recipeFood, suggestGoals, rangeStats, streak, topFoods, weightSeries, toCSV,
    Store, readBarcode, barcodeVoter, checkDigitOk,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FoodCore;
