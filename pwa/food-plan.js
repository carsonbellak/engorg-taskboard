/* The Food tab's smart screens: the weight plan, "What should I eat?", "Say what you ate", "Scan my plate", saving up
   for a big meal, swaps, patterns and Apple Health. The numbers come from food-smart.js.
   renderer/food-plan.js and pwa/food-plan.js are the same file: change both. Each app passes a host:
   { store(), date(), due(), toast(msg, undo), redraw(), repaint(top), open(what), close(), search(text, meal), healthUrl(), copy(text) }
   healthUrl is left out where the iPhone shortcut can't be built (the desktop).
   Buttons are data-p, fields data-pf, styles .fp-* (in both stylesheets). */
const FoodPlan = (host) => {
  const FC = FoodCore, FS = FoodSmart, num = FC.num;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const int = (v) => Math.round(v || 0).toLocaleString('en-US');
  const st = () => host.store(), $ = (id) => document.getElementById(id), unit = () => st().prefs.weightUnit || 'lb';
  const mealName = (m) => (FC.MEALS.find(x => x[0] === m) || FC.MEALS[3])[1], mealNow = () => S.meal || (host.date() === FC.dayKey() ? FC.mealForTime() : 'dinner');
  const lbText = (lb) => `${FS.fromLb(lb, unit())} ${unit()}`, paceText = (lb) => `${unit() === 'kg' ? Math.round(lb * 45.36) / 100 : lb} ${unit()} a week`;
  const longDate = (k) => { const far = k.slice(0, 4) !== FC.dayKey().slice(0, 4); return FC.keyDate(k).toLocaleDateString(undefined, { month: 'long', day: 'numeric', ...(far ? { year: 'numeric' } : {}) }); };
  const wkday = (k) => FC.keyDate(k).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const btn = (p, label, cls = '', d = {}) => `<button type="button" class="fp-btn ${cls}" data-p="${p}"${Object.entries(d).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${label}</button>`;
  const field = (id, label, value, mode = 'numeric') => `<label class="fp-field">${label}<input id="fp-${id}" data-pf="${id}" data-k="fp-${id}" type="text" inputmode="${mode}" autocomplete="off" value="${esc(value == null ? '' : value)}"></label>`;
  const pick = (id, label, list, cur) => `<label class="fp-field">${label}<select id="fp-${id}" data-pf="${id}" data-k="fp-${id}">${list.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const arrow = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const S = { edit: false, meal: null, place: null, text: '', said: null, extra: 800, big: null, draft: {}, plate: null, shots: [], note: '', items: null };
  const DRAFT = ['now', 'goal', 'ft', 'in', 'age', 'sex', 'act']; // typed but not saved yet: a redraw must not lose it

  const leftNow = () => { const s = st(), d = s.day(host.date()), g = s.goalsOn(host.date()), t = FC.dayTotal(d); return { kcal: FC.budget(d, g) - t.kcal, p: g.p - t.p }; };
  const eat = (limit) => FS.whatToEat({ left: leftNow(), day: st().day(host.date()), days: st().days, places: st().prefs.places || [], now: host.date() === FC.dayKey() ? new Date() : new Date(2026, 0, 1, 18), limit });
  const orderName = (o) => o.items.map(i => (i.q > 1 ? `${i.q} × ` : '') + i.food.name).join(' + ');

  // ===================== THE DAY'S CARDS =====================
  // Under the day's numbers. Quiet when there's nothing left to eat.
  let memo = {}; // finding an order goes through 48 menus, too slow for every redraw on a phone
  function dayCard() {
    const left = leftNow(), d = host.date(), eaten = FC.dayEntries(st().day(d)).map(e => e.meal).join(); let hint = 'Orders that fit what you have left';
    if (left.kcal < 80) return '';
    const key = [Math.round(left.kcal / 10), Math.round(left.p / 5), d, new Date().getHours(), st().prefs.places, eaten].join('|');
    if (memo.key === key) hint = memo.hint;
    else if (FC.freshMenu(FC.CHAINS[1])) { const r = eat(1), o = r.out[0]; if (o) hint = `${o.chain.name}: ${orderName(o)} · ${int(o.n.kcal)} kcal, ${int(o.n.p)} g protein`; memo = { key, hint }; }
    else if (!memo.wait) { memo.wait = true; FC.loadMore().then(ok => { if (ok && st()) host.redraw(); }); }
    return `<button type="button" class="fp-eat" data-p="open" data-v="eat"><span><b>What should I eat?</b><small>${esc(hint)}</small></span>${arrow}</button>`;
  }
  function saveNote() { // the day's goal is lower or higher because of a big meal
    const g = st().goalsOn(host.date()); if (!g.saved) return '';
    return `<button type="button" class="fp-note" data-p="open" data-v="big">${g.saved > 0 ? `Your big day: ${int(g.saved)} kcal saved up for it.` : `Saving ${int(-g.saved)} kcal today for ${esc(wkday(g.save.date))}.`}</button>`;
  }

  // ===================== THE PLAN =====================
  function planHtml() {
    const s = st(), p = FS.planFrom(s);
    if (!p || S.edit || p.error) return setupHtml(p) + extrasHtml();
    const plan = s.prefs.plan, l = p.learned, t = FC.dayTotal(s.day(FC.dayKey())), ex = FC.burned(s.day(FC.dayKey()));
    const five = FS.fiveWeeks({ eaten: t.kcal, ex: s.goals.ex ? ex : 0, burn: p.burn, lb: p.lb }), hour = new Date().getHours();
    const why = l.ready ? `Learned from ${l.full} days of food and ${l.weighIns} weigh-ins. It's checked every week.`
      : l.why === 'weigh' ? `An estimate for now. Weigh in every few days for two weeks and this becomes your real number (${Math.min(5, l.weighIns)} of 5 weigh-ins so far).`
        : `An estimate for now. It needs your food logged on most days (${l.full} of ${l.span} so far).`;
    return `<section class="fp-card fp-main"><div class="fp-head"><span class="fp-sub">${p.dir ? (p.date ? `You'd reach ${lbText(plan.goalLb)} around` : `Your goal is ${lbText(plan.goalLb)}`) : 'You\'re at your goal'}</span>${btn('edit', 'Edit', 'quiet')}</div>
        <div class="fp-date" id="fp-date" aria-live="polite">${p.dir ? (p.date ? longDate(p.date) : 'No date at this goal') : lbText(p.lb)}</div>
        ${chart(p)}
        ${p.dir ? `<label class="fp-pace"><span><b>Pace</b><span id="fp-ptext">${paceText(p.asked)}</span></span><input id="fp-pace" data-pf="pace" type="range" min="0.25" max="${p.dir < 0 ? 2 : 1}" step="0.25" value="${plan.pace}"><span class="fp-sub"><span>Gentle</span><span>Fast</span></span></label>` : ''}
        <p class="fp-sub" id="fp-warn">${warn({ ...p, want: plan.pace })}</p></section>
      <div class="fp-two"><div class="fp-card"><span class="fp-sub">Eat a day</span><b class="fp-num" id="fp-kcal">${int(s.goals.kcal)}</b></div><div class="fp-card"><span class="fp-sub">You burn</span><b class="fp-num">${int(p.burn)}</b></div></div>
      <p class="fp-sub fp-why">${why}${plan.last && FS.days(plan.last.on, FC.dayKey()) < 7 ? ` Your goal went from ${int(plan.last.was)} to ${int(plan.last.to)} kcal this week.` : ''}</p>
      ${five && hour >= 17 ? `<section class="fp-card"><b>If every day were like today</b><span class="fp-sub">you'd weigh about ${lbText(five)} in 5 weeks.</span></section>` : ''}
      ${extrasHtml()}`;
  }
  const warn = (p) => (p.floored ? `${int(p.kcal)} kcal is the lowest safe goal, so the real pace is about ${paceText(p.pace)}.` : p.asked < num(p.want || 0) ? 'That is as fast as is safe at your weight.' : '');
  function extrasHtml() {
    const s = st(), save = s.prefs.save, on = save && save.date >= FC.dayKey(), h = Object.keys(s.days).filter(k => s.days[k].health).sort().pop();
    const row = (v, title, sub) => `<button type="button" class="fp-row" data-p="open" data-v="${v}"><span><b>${title}</b><small>${esc(sub)}</small></span>${arrow}</button>`;
    return `<section class="fp-card fp-rows">${row('goals', 'Daily goals', `${int(s.goals.kcal)} kcal, ${int(s.goals.p)} g protein${s.hasGoals ? '' : ' (only a placeholder)'}`)}
        ${row('big', 'Big meal coming up?', on ? `Saving ${int(save.extra)} kcal for ${wkday(save.date)}` : 'Save calories for it over the days before')}
        ${row('health', 'Apple Health', h ? `Last sent ${FC.dayLabel(h).toLowerCase()}` : 'Send your steps, workouts and weight here')}</section>
      ${swapsHtml()}${patternsHtml()}`;
  }
  // The weigh-ins (7-day average) running into the dotted line of the plan.
  function chart(p) {
    const today = FC.dayKey(), u = unit(), w = FC.weightSeries(st().weights, FC.addDays(today, -60), today).map(x => ({ d: x.date, v: FS.toLb(x.avg, u) })), goal = num(p.start.goalLb);
    if (!p.dir) return '';
    const pts = w.length ? w : [{ d: today, v: p.lb }], from = pts[0].d, end = p.date || FC.addDays(today, 90), span = Math.max(1, FS.days(from, end)), last = pts[pts.length - 1];
    const vs = pts.map(x => x.v).concat(goal, p.lb), lo = Math.min(...vs), hi = Math.max(...vs), W = 320, x = (d) => 6 + FS.days(from, d) / span * (W - 12), y = (v) => 16 + (hi - v) / Math.max(1, hi - lo) * 72, f = (n) => n.toFixed(1);
    return `<svg class="fp-chart" viewBox="0 0 ${W} 112" role="img" aria-label="Weight now ${lbText(p.lb)}, goal ${lbText(goal)}"><line x1="0" x2="${W}" y1="${f(y(goal))}" y2="${f(y(goal))}" class="fp-goal"/><path class="fp-line" d="${pts.map((q, i) => `${i ? 'L' : 'M'}${f(x(q.d))} ${f(y(q.v))}`).join(' ')}"/><path class="fp-dots" d="M${f(x(last.d))} ${f(y(last.v))} L${f(x(end))} ${f(y(goal))}"/><circle cx="${f(x(last.d))}" cy="${f(y(last.v))}" r="5"/><text x="0" y="110">Goal ${lbText(goal)}</text><text x="${W}" y="110" text-anchor="end">Now ${lbText(p.lb)}</text></svg>`;
  }
  function setupHtml(p) {
    const s = st(), c = s.prefs.calc || {}, plan = s.prefs.plan, u = unit(), now = FS.weightNow(s.weights, u) || num(c.lb), D = (id, v) => (S.draft[id] == null ? v : S.draft[id]);
    return `<section class="fp-card"><div class="fp-head"><b class="fp-title">${plan ? 'Your plan' : 'Plan your weight'}</b>${plan ? btn('editoff', 'Cancel', 'quiet') : ''}</div>
      ${plan ? '' : '<p class="fp-sub">You get a daily goal and a finish date. It then learns from your weigh-ins and corrects itself every week.</p>'}
      <div class="fp-form">${field('now', `Weight now (${u})`, D('now', now ? FS.fromLb(now, u) : ''), 'decimal')}${field('goal', `Goal weight (${u})`, D('goal', plan ? FS.fromLb(plan.goalLb, u) : s.prefs.goalWeight || ''), 'decimal')}
        ${field('ft', 'Height (ft)', D('ft', c.ft || ''))}${field('in', 'and inches', D('in', c.in))}${field('age', 'Age', D('age', c.age || ''))}${pick('sex', 'Sex', [['m', 'Male'], ['f', 'Female']], D('sex', c.sex || 'm'))}</div>
      ${pick('act', 'Your usual day', FC.ACTIVITY, D('act', c.activity || 1.2))}
      <p class="fp-err" id="fp-err" role="alert">${p && p.error ? esc(p.error) : ''}</p>
      <div class="fp-actions">${plan ? btn('stop', 'Stop the plan', 'quiet danger') : ''}${btn('start', plan ? 'Save' : 'Make my plan', 'main')}</div>
      <p class="fp-sub">For adults. If you're pregnant or have a health condition, ask your doctor for a goal instead.</p></section>`;
  }
  function start() {
    const s = st(), v = (id) => String(($('fp-' + id) || {}).value || '').trim().replace(',', '.'), u = unit(), lb = FS.toLb(v('now'), u), goalLb = FS.toLb(v('goal'), u), err = (m) => { $('fp-err').textContent = m; };
    const calc = { ...(s.prefs.calc || {}), sex: v('sex') || 'm', age: num(v('age')), ft: num(v('ft')), in: num(v('in')), lb: FC.r1(lb), activity: num(v('act')) || 1.2 };
    const pace = (s.prefs.plan || {}).pace || 1, test = FS.makePlan({ body: FS.bodyOf(calc), lb, goalLb, pace }); if (test.error) { err(test.error); return; }
    s.setPref('calc', calc); const today = FC.dayKey(), typed = FS.fromLb(lb, u), known = FS.weightNow(s.weights, u);
    if (!known || Math.abs(FS.fromLb(known, u) - typed) > 0.05) s.setWeight(today, typed);
    const r = FS.startPlan(s, { goalLb, pace }); if (r.error) { err(r.error); return; }
    S.edit = false; S.draft = {}; host.redraw(); host.toast(`Your goal is ${int(r.plan.kcal)} kcal a day`, r.undo);
  }
  function paceLive(v) { // while the slider moves: nothing is saved yet
    const plan = st().prefs.plan, p = FS.planFrom(st(), { pace: v, goalLb: plan.goalLb }); if (!p || p.error) return;
    $('fp-date').textContent = p.date ? longDate(p.date) : 'No date at this goal'; $('fp-ptext').textContent = paceText(p.asked); $('fp-kcal').textContent = int(p.kcal); $('fp-warn').textContent = warn({ ...p, want: v });
  }

  // ===================== WHAT SHOULD I EAT? =====================
  function eatHtml() {
    const r = eat(14), left = leftNow(), places = new Set(st().prefs.places || []), ready = FC.freshMenu(FC.CHAINS[1]);
    if (!ready) { FC.loadMore().then(ok => { if (ok) host.repaint(); }); return '<p class="fp-sub">Opening the menus…</p>'; }
    if (left.kcal < 80) return '<p class="fp-sub">You\'ve used today\'s calories. If you\'re hungry, eat something small anyway: one day over changes nothing.</p>';
    const top = `<div class="fp-left"><div><b>${int(left.kcal)}</b><span class="fp-sub">kcal left</span></div><div><b>${left.p > 0 ? int(left.p) + ' g' : 'Done'}</b><span class="fp-sub">protein to go</span></div></div>${r.room.share < 1 ? `<p class="fp-sub">These use up to ${int(r.room.kcal)} kcal, so there's room for the rest of the day.</p>` : ''}`;
    const order = (o, chain, i) => `<div class="fp-order"><div><b>${chain ? esc(chain.name) : ''}</b><span>${esc(orderName(o))}</span><small>${int(o.n.kcal)} kcal · ${int(o.n.p)} g protein · ${int(o.n.na)} mg sodium</small></div>${btn('eatadd', 'Add', '', { i })}${chain ? `<button type="button" class="fp-star${places.has(chain.name) ? ' on' : ''}" data-p="star" data-v="${esc(chain.name)}" aria-pressed="${places.has(chain.name)}" aria-label="Keep ${esc(chain.name)} on top">★</button>` : ''}</div>`;
    S.orders = [];
    const put = (o, chain) => order(o, chain, S.orders.push(o) - 1);
    if (S.place) {
      const c = FC.CHAINS.find(x => x.name === S.place), list = FS.orders(FC.freshMenu(c) || [], r.room, 8);
      return `${top}${btn('place', '‹ All places', 'quiet', { v: '' })}<h3>${esc(S.place)}</h3>${list.map(o => put(o)).join('') || '<p class="fp-sub">Nothing on this menu fits right now.</p>'}`;
    }
    const indy = ['Chick-fil-A', 'Panda Express', 'Pizza Hut'];
    return `${top}${r.home.length ? `<h3>Things you already eat</h3>${r.home.map(h => put({ items: [{ food: h.food, sv: h.sv, q: h.q }], n: h.n })).join('')}` : ''}
      <h3>Eating out</h3>${indy.every(n => places.has(n)) ? '' : btn('indy', 'I eat at IU Indianapolis', 'quiet')}
      ${r.out.map(o => put(o, o.chain) + `<button type="button" class="fp-more" data-p="place" data-v="${esc(o.chain.name)}">More that fits at ${esc(o.chain.name)}</button>`).join('') || '<p class="fp-sub">No full meal fits in what\'s left. A snack from the search would.</p>'}
      <p class="fp-sub">Tap a star to keep a place on top. Menus are from 2025, so check the board.</p>`;
  }
  function logAll(items, text) {
    const s = st(), date = host.date(), m = mealNow(), ids = items.map(i => s.addEntry(date, { meal: m, food: i.food, sv: i.sv || 0, q: i.q || 1 }));
    host.close(); host.toast(`${text} · ${mealName(m)}`, () => ids.forEach(id => s.removeEntry(date, id)));
  }

  // ===================== SAY WHAT YOU ATE =====================
  const mealPick = () => `<div class="fp-meals" role="group" aria-label="Meal">${FC.MEALS.map(([m, n]) => `<button type="button" data-p="meal" data-v="${m}" class="${m === mealNow() ? 'on' : ''}" aria-pressed="${m === mealNow()}">${n}</button>`).join('')}</div>`;
  function sayHtml() {
    return `<textarea id="fp-say" data-pf="say" data-k="fp-say" rows="3" aria-label="What you ate" placeholder="A double cheeseburger, medium fries and a Coke from McDonald's">${esc(S.text)}</textarea>
      <p class="fp-sub">On a phone, tap the microphone on your keyboard and just say it.</p><div id="fp-said">${saidHtml()}</div>`;
  }
  function saidHtml() {
    const r = S.said; if (!r || !r.items.length) return '';
    const good = r.items.filter(i => i.food), kcal = good.reduce((s, i) => s + FC.nutrition(i.food, i.sv, i.q).kcal, 0);
    return `${mealPick()}${r.items.map((i, n) => (i.food ? `<div class="fp-order"><div><b>${esc(i.food.name)}</b><small>${esc([i.food.brand, FC.servingLabel(i.food, i.sv)].filter(Boolean).join(' · '))} · ${int(FC.nutrition(i.food, i.sv, i.q).kcal)} kcal</small></div><span class="fp-step">${btn('sayq', '−', 'round', { i: n, n: -1 })}<b>${FC.r1(i.q)}</b>${btn('sayq', '+', 'round', { i: n, n: 1 })}</span>${btn('saydel', '×', 'quiet', { i: n })}</div>`
      : `<div class="fp-order miss"><div><b>${esc(i.text)}</b><small>Not found</small></div>${btn('sayfind', 'Search', '', { i: n })}${btn('saydel', '×', 'quiet', { i: n })}</div>`)).join('')}
      ${good.length ? `<div class="fp-actions">${btn('sayadd', `Add ${good.length === 1 ? 'it' : `all ${good.length}`} · ${int(kcal)} kcal`, 'main')}</div>` : ''}`;
  }
  let sayT = null;
  function sayTyped(v) {
    S.text = v; clearTimeout(sayT);
    sayT = setTimeout(async () => { await FC.loadMore(); if (S.text !== v) return; const s = st(); S.said = v.trim().length > 2 ? FS.readMeal(v, { profile: s.profile, days: s.days }) : null; if (S.said && S.said.meal) S.meal = S.said.meal; const b = $('fp-said'); if (b) b.innerHTML = saidHtml(); }, 350);
  }

  // ===================== SCAN MY PLATE =====================
  // Photos → the PC's local AI (food-plate.js there) → foods and grams, checked here before they're logged.
  const cam = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/></svg>';
  const plates = () => st().plates || [], late = (p) => Date.now() - Date.parse(p.at) > 40000;
  const plateSays = (p) => (p.status === 'done' ? ((p.foods || []).length ? 'Ready to check' : 'No food found') : p.status === 'err' ? 'That didn\'t work' : p.status === 'reading' ? 'Your PC is looking at it…' : late(p) ? 'Waiting for your PC. Open EngOrg there.' : 'Sending it to your PC…');
  // On the day: the way in, and every plate that isn't logged yet.
  function plateCard() {
    const card = (d, title, sub, on) => `<button type="button" class="fp-eat${on ? '' : ' alt'}" ${d}><span><b>${title}</b><small>${esc(sub)}</small></span>${arrow}</button>`;
    return plates().map(p => card(`data-p="plate" data-v="${esc(p.id)}"`, `Your plate${p.date === FC.dayKey() ? '' : `, ${esc(FC.dayLabel(p.date).toLowerCase())}`}`, plateSays(p), p.status === 'done')).join('') + card('data-p="open" data-v="plate"', 'Scan my plate', 'Take a photo and check what it finds');
  }
  function plateHtml() {
    if (S.plate) {
      const p = plates().find(x => x.id === S.plate); if (!p) return '<p class="fp-sub">Sending…</p>';
      const pic = p.thumb ? `<img class="fp-thumb" src="data:image/jpeg;base64,${esc(p.thumb)}" alt="Your plate">` : '', foot = (main) => `<div class="fp-actions">${btn('platedrop', 'Delete', 'quiet danger')}${main}</div>`;
      if (p.status === 'err') return `${pic}<p>${esc(p.err || 'Something went wrong.')}</p>${foot(btn('plateagain', 'Try again', 'main'))}`;
      if (p.status !== 'done') return `${pic}<p aria-live="polite"><b>${plateSays(p)}</b></p><p class="fp-sub">It can take a minute or two. You can close this: it shows up on your day when it's ready.</p>${foot('')}`;
      if (!(p.foods || []).length) return `${pic}<p>No food was found in that photo. Try again with more light, from right above.</p>${foot(btn('open', 'New photo', 'main', { v: 'plate' }))}`;
      if (!S.items || S.items.of !== p.id) {
        if (!FC.dishFoods().length) FC.loadMore().then(ok => { if (ok) host.repaint(); });
        S.items = Object.assign(FS.matchPlate(p.foods), { of: p.id, early: !FC.dishFoods().length }); if (!S.meal) S.meal = p.meal;
      } else if (S.items.early && FC.dishFoods().length) S.items = Object.assign(FS.matchPlate(p.foods), { of: p.id });
      return `${pic}${mealPick()}<div id="fp-plate">${plateItems()}</div><p class="fp-sub">The amounts are guesses from a photo, and butter, oil and cream don't show. Fix what looks wrong.</p>${foot(btn('plateadd', plateSum(), 'main'))}`;
    }
    const shot = (n, title, sub) => `<label class="fp-shot${S.shots[n] ? ' on' : ''}">${S.shots[n] ? `<img src="data:image/jpeg;base64,${S.shots[n]}" alt="">` : cam}<b>${S.shots[n] ? 'Retake' : title}</b><small>${sub}</small><input id="fp-shot${n}" data-pf="shot${n}" type="file" accept="image/*" capture="environment"></label>`;
    return `<div class="fp-two">${shot(0, 'From above', 'The whole plate')}${shot(1, 'From the side', 'Optional, shows the height')}</div>
      <label class="fp-link">Use a photo you already have<input id="fp-shotold" data-pf="shotold" type="file" accept="image/*"></label>
      <p class="fp-sub">Lay a bank-size card face down next to the plate. It shows how big everything is.</p>
      <label class="fp-field">What is it? It helps a lot.<input id="fp-pnote" data-pf="pnote" data-k="fp-pnote" type="text" maxlength="200" autocomplete="off" placeholder="Butter chicken, rice, garlic naan" value="${esc(S.note)}"></label>
      <p class="fp-err" id="fp-perr" role="alert"></p>
      <div class="fp-actions">${btn('platesend', 'Read my plate', 'main')}</div>
      <p class="fp-sub">The AI on your own PC reads the photo, so EngOrg has to be open there. The photo is deleted once it has been read.</p>`;
  }
  const kcalOf = (i) => { if (!i.food) return 0; const w = FS.weighed(i.food, i.grams); return FC.nutrition(w.food, w.sv, w.q).kcal; };
  const plateSum = () => { const l = S.items.filter(i => i.food); return l.length ? `Add ${int(l.reduce((s, i) => s + kcalOf(i), 0))} kcal` : 'Nothing to add'; };
  function plateItems() {
    return S.items.map((i, n) => (i.food ? `<div class="fp-pitem"><div class="fp-prow"><select id="fp-plf${n}" data-pf="plf${n}" aria-label="What it is">${[i.food, ...i.others.filter(o => o.id !== i.food.id)].map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select>${btn('platedel', '×', 'quiet', { i: n })}</div>
        <div class="fp-prow"><span class="fp-step">${btn('plateq', '−', 'round', { i: n, n: -1 })}<label class="fp-g"><input id="fp-plg${n}" data-pf="plg${n}" data-k="fp-plg${n}" type="text" inputmode="numeric" value="${i.grams}" aria-label="Grams of ${esc(i.food.name)}">g</label>${btn('plateq', '+', 'round', { i: n, n: 1 })}</span><b id="fp-plk${n}">${int(kcalOf(i))} kcal</b></div>${i.sure ? '' : `<small>Not sure: it looked like ${esc(i.text.toLowerCase())}.</small>`}${i.food.brand === FC.EST ? `<small>${FC.EST}</small>` : ''}</div>`
      : `<div class="fp-order miss"><div><b>${esc(i.text)}</b><small>Not in the food lists</small></div>${btn('platefind', 'Search', '', { i: n })}${btn('platedel', '×', 'quiet', { i: n })}</div>`)).join('');
  }
  function plateLive(n) { // a weight changed: the numbers follow without redrawing the field
    const k = S.items[n] && $('fp-plk' + n); if (k) k.textContent = `${int(kcalOf(S.items[n]))} kcal`;
    const b = typeof document.querySelector === 'function' && document.querySelector('[data-p="plateadd"]'); if (b) b.textContent = plateSum();
  }
  // A photo, no bigger than the AI needs and small enough for one database document.
  async function shrink(file, side, most) {
    const pic = await createImageBitmap(file), k = Math.min(1, side / Math.max(pic.width, pic.height)), c = document.createElement('canvas');
    c.width = Math.round(pic.width * k); c.height = Math.round(pic.height * k); c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
    for (let q = 0.85; ; q -= 0.12) { const s = c.toDataURL('image/jpeg', q).split(',')[1]; if (s.length < most || q < 0.4) return s; }
  }
  async function takeShot(n, el) {
    const file = el && el.files && el.files[0]; if (!file) return;
    try { S.shots[n] = await shrink(file, 1024, 380000); if (!n) S.thumb = await shrink(file, 240, 40000); host.repaint(); }
    catch (e) { const m = $('fp-perr'); if (m) m.textContent = 'That photo could not be opened. Try another one.'; }
  }
  function plateSend() {
    if (!S.shots[0] && !S.shots[1]) { $('fp-perr').textContent = 'Take a photo first.'; return; }
    const id = st().sendPlate({ photos: S.shots.filter(Boolean), thumb: S.thumb || '', note: S.note.trim(), date: host.date(), meal: mealNow() });
    if (!id) { $('fp-perr').textContent = 'Not signed in yet. Try again in a moment.'; return; }
    S.shots = []; S.thumb = ''; S.note = ''; S.plate = id; S.items = null; host.repaint(true);
  }
  function plateAdd() {
    const s = st(), p = plates().find(x => x.id === S.plate), l = S.items.filter(i => i.food && i.grams > 0); if (!p || !l.length) return;
    const m = mealNow(), ids = l.map(i => s.addEntry(p.date, { meal: m, ...FS.weighed(i.food, i.grams) }));
    s.dropPlate(p.id); S.plate = null; S.items = null; host.close(); host.redraw(); host.toast(`${l.length === 1 ? l[0].food.name : `${l.length} foods`} · ${mealName(m)}`, () => ids.forEach(id => s.removeEntry(p.date, id)));
  }
  // The open plate moved on (the PC began, finished or failed): show it, but only then, so a weight
  // being typed isn't disturbed by other changes.
  let plateWas = '';
  function plateNews() { const p = S.plate && plates().find(x => x.id === S.plate), now = p ? p.id + p.status : ''; if (now === plateWas) return; plateWas = now; if (now) host.repaint(); }
  const itemsAgain = () => { const b = $('fp-plate'); if (b) b.innerHTML = plateItems(); plateLive(-1); };

  // ===================== A BIG MEAL =====================
  function bigHtml() {
    const s = st(), save = s.prefs.save, today = FC.dayKey(), on = save && save.date >= today, date = S.big || FC.addDays(today, 3);
    if (on) return `<p><b>${int(save.extra)} kcal</b> extra on <b>${esc(wkday(save.date))}</b>.</p><p class="fp-sub">Until then your goal is ${int(save.cut)} kcal lower each day. On the day it's ${int(s.goals.kcal + save.extra)} kcal.</p><div class="fp-actions">${btn('bigoff', 'Cancel it', 'danger')}</div>`;
    return `<p class="fp-sub">Eat a little less on the days before, and all of it is there on the day. Your week stays the same.</p>
      <label class="fp-field">When is it?<input id="fp-bigday" data-pf="bigday" type="date" min="${FC.addDays(today, 1)}" max="${FC.addDays(today, 13)}" value="${date}"></label>
      <span class="fp-sub">How big?</span><div class="fp-meals">${[[500, 'Bigger dinner'], [800, 'Eating out'], [1300, 'A feast']].map(([n, l]) => `<button type="button" data-p="bigq" data-n="${n}" class="${S.extra === n ? 'on' : ''}" aria-pressed="${S.extra === n}">${l}<small>+${int(n)}</small></button>`).join('')}</div>
      <p id="fp-bigout">${bigText(date)}</p><div class="fp-actions">${btn('bigsave', 'Save up for it', 'main')}</div>`;
  }
  const bigPlan = (date) => FS.planSave({ goal: st().goals.kcal, extra: S.extra, date, sex: (st().prefs.calc || {}).sex });
  function bigText(date) { const r = bigPlan(date); return r.error || `${int(r.save.cut)} kcal less a day for ${r.days} day${r.days === 1 ? '' : 's'}, then ${int(st().goals.kcal + r.save.extra)} kcal on ${wkday(date)}.${r.short ? ` There are too few days to save all ${int(S.extra)}.` : ''}`; }

  // ===================== SWAPS AND PATTERNS =====================
  function swapsHtml() {
    if (!FC.freshMenu(FC.CHAINS[1])) return '';
    const list = FS.swaps(st().days); if (!list.length) return '';
    return `<section class="fp-card"><b class="fp-title">Better swaps</b><p class="fp-sub">At the places you already go.</p>${list.map(x => `<div class="fp-swap"><span>${esc(x.from.brand)}: ${esc(x.from.name)}</span><b>${esc(x.food.name)}</b><small>${int(x.save)} kcal less${x.p > 1 ? `, ${x.p} g more protein` : ''}</small></div>`).join('')}</section>`;
  }
  // On a dish's own page, before it's logged.
  function swapFor(food) {
    const c = food.src === 'menu' && FC.CHAINS.find(x => x.name === food.brand), menu = c && FC.freshMenu(c), x = menu && FS.swapsFor(food, menu, 1)[0];
    return x ? `<p class="fp-tip"><b>${esc(x.food.name)}</b> has ${int(x.save)} kcal less${x.p > 1 ? ` and ${x.p} g more protein` : ''}.</p>` : '';
  }
  function patternsHtml() {
    const r = FS.patterns(st().days, { due: host.due() });
    return `<section class="fp-card"><b class="fp-title">Your patterns</b>${r.list.length ? r.list.map(x => `<p class="fp-pat">${esc(x.text)}<small>${x.a} days against ${x.b} others</small></p>`).join('') : `<p class="fp-sub">${r.days < r.need ? `After about two weeks of logging, this shows what makes you eat more or less, like busy weeks with things due (${r.days} of ${r.need} days so far).` : 'Nothing stands out: your days are much alike.'}</p>`}</section>`;
  }

  // ===================== APPLE HEALTH =====================
  let link = null, linkErr = false;
  function healthHtml() {
    const s = st(), k = Object.keys(s.days).filter(d => s.days[d].health).sort().pop(), h = k && s.days[k].health;
    const seen = h ? `<div class="fp-left"><div><b>${int(h.steps)}</b><span class="fp-sub">steps</span></div><div><b>${int(h.kcal)}</b><span class="fp-sub">kcal burned moving</span></div></div><p class="fp-sub">${esc(FC.dayLabel(k))}. A workout you also type in isn't counted twice.</p>` : '';
    if (!host.healthUrl) return `${seen}<p class="fp-sub">${h ? 'Your iPhone sends these.' : 'Apple Health is set up on your iPhone: open Food, Plan, Apple Health there. Your steps, workouts and weight then show up here too.'}</p>`;
    if (!link && !linkErr) Promise.resolve(host.healthUrl()).then(u => { link = u; linkErr = !u; host.repaint(); }, () => { linkErr = true; host.repaint(); });
    const step = (t) => `<li>${t}</li>`, find = (type, how) => `Add <b>Find Health Samples</b>: <b>${type}</b>, Start Date <b>is today</b>. ${how}`;
    return `${seen}
      <p class="fp-sub">Apple doesn't let web apps read Health, so a small shortcut on your iPhone sends the numbers. You build it once, in about 5 minutes.</p>
      <div class="fp-copy"><code>${linkErr ? 'Your link could not be loaded. Check your connection and open this again.' : link ? 'Your private link is ready' : 'Getting your link…'}</code>${link ? btn('copylink', 'Copy link') : ''}</div>
      <ol class="fp-steps">${[
        'Open <b>Shortcuts</b> on your iPhone, tap <b>+</b> and name it <b>Send Health</b>.',
        find('Steps', 'Then add <b>Calculate Statistics</b> and set it to <b>Sum</b>.'),
        find('Active Calories', 'Then <b>Calculate Statistics</b>, <b>Sum</b> again.'),
        'Add <b>Find Health Samples</b>: <b>Weight</b>, Start Date <b>is today</b>, sort by <b>Start Date</b>, <b>Latest First</b>, limit <b>1</b>.',
        'Add <b>Get Contents of URL</b> and paste your link. After <b>steps=</b> insert the first Sum, after <b>kcal=</b> the second, and after <b>weight=</b> the Health Sample.',
        'Run it once and allow Health. The numbers show up here.',
        'To run it by itself: <b>Automation</b>, <b>+</b>, <b>App</b>, pick an app you open every evening, <b>Is Opened</b>, <b>Run Immediately</b>, <b>Send Health</b>. Health can only be read while the phone is unlocked, so an app is safer than a time of day.',
      ].map(step).join('')}</ol>
      <details><summary>Put your calories in Apple Health too</summary><p class="fp-sub">At the end of the shortcut, add <b>Get Dictionary Value</b> with the key <b>addKcal</b>, then <b>Log Health Sample</b>: <b>Dietary Energy</b>, with that value. Do the same with <b>addProtein</b> and <b>Protein</b>. Each run only sends what's new.</p></details>
      <p class="fp-sub">The link is private: anyone who has it can change your board and food log.</p>`;
  }

  // ===================== EVENTS =====================
  const TITLES = { eat: 'What should I eat?', say: 'Say what you ate', plate: 'Scan my plate', big: 'A big meal', health: 'Apple Health' };
  const sheet = (v) => ({ eat: eatHtml, say: sayHtml, plate: plateHtml, big: bigHtml, health: healthHtml }[v]());
  function fresh(v) { S.meal = null; S.place = null; if (v === 'say') { S.text = ''; S.said = null; } if (v === 'plate') { S.plate = null; S.items = null; S.shots = []; S.thumb = ''; S.note = ''; } if (v === 'health') linkErr = false; }
  function tap(d) {
    const s = st(); if (!s) return;
    switch (d.p) {
      case 'open': fresh(d.v); host.open(d.v); break;
      case 'edit': S.edit = true; S.draft = {}; host.redraw(); break;
      case 'editoff': S.edit = false; S.draft = {}; host.redraw(); break;
      case 'start': start(); break;
      case 'stop': { const was = s.prefs.plan; s.setPref('plan', null); S.edit = false; host.redraw(); host.toast('Plan stopped. Your daily goal stays as it is.', () => { s.setPref('plan', was); host.redraw(); }); break; }
      case 'star': { const l = s.prefs.places || []; s.setPref('places', l.includes(d.v) ? l.filter(x => x !== d.v) : [d.v, ...l]); host.repaint(); break; }
      case 'indy': s.setPref('places', [...new Set([...(s.prefs.places || []), 'Chick-fil-A', 'Panda Express', 'Pizza Hut'])]); host.repaint(); break;
      case 'place': S.place = d.v || null; host.repaint(true); break;
      case 'eatadd': { const o = S.orders[+d.i]; if (o) logAll(o.items, orderName(o)); break; }
      case 'meal': S.meal = d.v; { const b = $('fp-said'); if (b) b.innerHTML = saidHtml(); } break;
      case 'sayq': { const i = S.said.items[+d.i], by = i.q < 1 || (i.q === 1 && +d.n < 0) ? 0.25 : i.q < 3 ? 0.5 : 1; i.q = Math.max(0.25, i.q + by * +d.n); $('fp-said').innerHTML = saidHtml(); break; }
      case 'saydel': S.said.items.splice(+d.i, 1); $('fp-said').innerHTML = saidHtml(); break;
      case 'sayfind': { const i = S.said.items[+d.i], good = S.said.items.filter(x => x.food); if (good.length) logAll(good, `${good.length} added`); host.search(i.text, mealNow()); break; }
      case 'sayadd': { const l = S.said.items.filter(i => i.food); if (l.length) logAll(l, l.length === 1 ? l[0].food.name : `${l.length} added`); break; }
      case 'plate': { fresh('plate'); S.plate = d.v; host.open('plate'); break; }
      case 'platesend': plateSend(); break;
      case 'plateadd': plateAdd(); break;
      case 'plateagain': s.setPlate(S.plate, { status: 'new', at: new Date().toISOString() }); break;
      case 'platedrop': s.dropPlate(S.plate); S.plate = null; host.close(); host.redraw(); break;
      case 'plateq': { const i = S.items[+d.i], step = i.grams < 40 ? 5 : i.grams < 200 ? 10 : 25; i.grams = Math.max(1, Math.round((i.grams + step * +d.n) / 5) * 5 || 1); $('fp-plg' + d.i).value = i.grams; plateLive(+d.i); break; }
      case 'platedel': S.items.splice(+d.i, 1); itemsAgain(); break;
      case 'platefind': { const i = S.items[+d.i]; S.items.splice(+d.i, 1); host.search(i.text, mealNow()); break; }
      case 'bigq': { S.big = $('fp-bigday').value || S.big; S.extra = +d.n; host.repaint(); break; }
      case 'bigsave': { const r = bigPlan($('fp-bigday').value || FC.addDays(FC.dayKey(), 3)); if (r.error) { $('fp-bigout').textContent = r.error; break; } s.setPref('save', r.save); S.big = null; host.close(); host.redraw(); host.toast(`Saving up for ${wkday(r.save.date)}`, () => s.setPref('save', null)); break; }
      case 'bigoff': { const was = s.prefs.save; s.setPref('save', null); host.close(); host.redraw(); host.toast('Cancelled', () => s.setPref('save', was)); break; }
      case 'copylink': host.copy(link); break;
    }
  }
  // settled = the value is final (a "change" event), not still being typed or dragged.
  function input(id, value, settled) {
    if (DRAFT.includes(id)) S.draft[id] = value;
    else if (id === 'say') { if (value !== S.text) sayTyped(value); }
    else if (id === 'pnote') S.note = value;
    else if (/^shot/.test(id)) { if (settled) takeShot(id === 'shot1' ? 1 : 0, $('fp-' + id)); }
    else if (/^pl[fg]\d+$/.test(id)) {
      const n = +id.slice(3), i = S.items && S.items[n]; if (!i) return;
      if (id[2] === 'g') { i.grams = Math.min(3000, Math.max(0, Math.round(num(value)))); plateLive(n); }
      else if (settled) { const f = [i.food, ...i.others].find(o => String(o.id) === value); if (f) { if (!i.others.some(o => o.id === i.food.id)) i.others.push(i.food); i.food = f; i.sure = true; itemsAgain(); } }
    } else if (id === 'pace') {
      if (!settled) { paceLive(+value); return; }
      const plan = st().prefs.plan; if (!plan || +value === plan.pace) return;
      const r = FS.startPlan(st(), { goalLb: plan.goalLb, pace: +value }); if (!r.error) { host.redraw(); host.toast(`Your goal is ${int(r.plan.kcal)} kcal a day`, () => { r.undo(); host.redraw(); }); }
    } else if (id === 'bigday' && settled && value) { S.big = value; $('fp-bigout').textContent = bigText(value); }
  }
  // Called when the log changes: once a week the goal follows the weigh-ins.
  let weekT = null;
  function weekly() {
    clearTimeout(weekT); weekT = setTimeout(() => { const s = st(); if (!s || !s.prefs.plan) return; const f = FS.applyWeekly(s); if (f) host.toast(`Your goal is now ${int(f.to)} kcal, from what your weigh-ins showed`); }, 6000);
  }
  return { dayCard, plateCard, plateNews, saveNote, planHtml, sheet, fresh, tap, input, weekly, swapFor, patternsHtml, swapsHtml, TITLES, S };
};
// How many things are due per day, from the board's notes.
FoodPlan.dueCounts = (tasks) => { const m = {}; for (const t of tasks || []) if (t && t.dueDate) { const k = String(t.dueDate).slice(0, 10); m[k] = (m[k] || 0) + 1; } return m; };
if (typeof module !== 'undefined' && module.exports) module.exports = FoodPlan;
