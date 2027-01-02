// Apple Health → the Food tab. The iPhone's "Send Health" shortcut (set-up guide: renderer/food-plan.js
// healthHtml) opens /api/logHealth?token=…&steps=…&kcal=…&weight=… and this puts the numbers in the log.
// This is the kept copy. It runs as functions/health.js in the repo, wired in functions/index.js with:
//   exports.logHealth = require('./health').logHealth({ onRequest, db, verifyApiToken, validTimeZone, zonedParts });
// Tests: node --test tests/food-health.test.js
const num = (s) => { // "8,234 count", "82,5 kg", "181.4 lb"
  const m = /\d[\d.,\s\u00a0\u202f]*/.exec(String(s == null ? '' : s)); if (!m) return 0;
  let t = m[0].replace(/[\s\u00a0\u202f]/g, '').replace(/[.,]+$/, '');
  if (/,\d{3}(?!\d)/.test(t) && !/^0,/.test(t)) t = t.replace(/,/g, ''); else t = t.replace(',', '.');
  return parseFloat(t) || 0;
};
const r1 = (v) => Math.round(v * 10) / 10;

// What to write, from what came in and what's there already. Pure, so it can be tested.
function plan({ q, day = {}, food = {}, date, at }) {
  const old = day.health || {}, unit = (food.prefs || {}).weightUnit === 'kg' ? 'kg' : 'lb', out = { day: null, weight: null };
  const steps = Math.round(num(q.steps)), kcal = Math.round(num(q.kcal) * (/kj/i.test(q.kcal) ? 1 / 4.184 : 1));
  // A day only grows, so an empty or half-read answer never takes numbers away.
  const health = { steps: Math.max(old.steps || 0, steps <= 150000 ? steps : 0), kcal: Math.max(old.kcal || 0, kcal <= 15000 ? kcal : 0), at };
  // What Health hasn't been told about yet, for the shortcut's optional last step.
  const eaten = Object.values(day.entries || {}).reduce((s, e) => ({ kcal: s.kcal + ((e.n || {}).kcal || 0), p: s.p + ((e.n || {}).p || 0) }), { kcal: 0, p: 0 });
  const addKcal = Math.max(0, Math.round(eaten.kcal - (old.sentKcal || 0))), addProtein = Math.max(0, Math.round(eaten.p - (old.sentP || 0)));
  health.sentKcal = (old.sentKcal || 0) + addKcal; health.sentP = (old.sentP || 0) + addProtein;
  if (health.steps || health.kcal || addKcal || addProtein) out.day = { date, health };
  // The user's own weigh-in of today wins.
  const w = num(q.weight), from = /kg/i.test(q.weight) ? 'kg' : /lb|pound/i.test(q.weight) ? 'lb' : unit, v = r1(from === unit ? w : unit === 'kg' ? w * 0.45359237 : w / 0.45359237), lb = unit === 'kg' ? v / 0.45359237 : v;
  if (w && lb >= 60 && lb <= 800 && !(food.weights || {})[date]) out.weight = v;
  return { ...out, reply: { ok: true, date, steps: health.steps, kcal: health.kcal, weight: out.weight || (food.weights || {})[date] || null, addKcal, addProtein } };
}

const logHealth = ({ onRequest, db, verifyApiToken, validTimeZone, zonedParts }) => onRequest({ cors: true, invoker: 'public' }, async (req, res) => {
  try {
    const uid = await verifyApiToken(req, res); if (!uid) return; // it has answered already
    const body = req.body && typeof req.body === 'object' ? req.body : {}, q = { ...req.query, ...body };
    const data = db.collection('users').doc(uid).collection('data'), settings = await data.doc('settings').get();
    const now = Date.now(), date = zonedParts(now, validTimeZone((settings.data() || {}).timeZone)).date;
    const foodRef = data.doc('food'), dayRef = foodRef.collection('days').doc(date);
    const reply = await db.runTransaction(async (t) => {
      const [f, d] = [await t.get(foodRef), await t.get(dayRef)];
      const p = plan({ q, day: d.data() || {}, food: f.data() || {}, date, at: new Date(now).toISOString() });
      if (p.day) t.set(dayRef, p.day, { merge: true });
      if (p.weight) t.set(foodRef, { weights: { [date]: p.weight } }, { merge: true });
      return p.reply;
    });
    res.set('Cache-Control', 'no-store').json(reply);
  } catch (err) {
    console.error('logHealth error:', err && err.message); // never the numbers or the token
    res.status(500).json({ error: 'Internal error' });
  }
});
module.exports = { logHealth, plan, num };
