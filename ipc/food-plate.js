// Scan my plate: the local AI (local-ai.js, Ollama on this PC) looks at a photo or two and says which
// foods it sees and roughly how many grams. It is never asked for calories: those come from the food
// lists (FoodSmart.matchPlate), so a wrong guess is a wrong portion, not an invented number.
const { chat } = require('./local-ai');
const HOW = 'Install Ollama from ollama.com, then run “ollama pull qwen3.5:9b” once.';

const FOOD = {
  type: 'object', required: ['name', 'other_names', 'size', 'grams', 'sure'],
  properties: {
    name: { type: 'string' }, other_names: { type: 'array', items: { type: 'string' }, maxItems: 3 },
    size: { type: 'string' }, grams: { type: 'number' }, sure: { type: 'boolean' },
  },
};
const SCHEMA = { type: 'object', required: ['foods'], properties: { foods: { type: 'array', items: FOOD, maxItems: 10 } } };

const prompt = (count, note) => [
  `You estimate food portions from ${count > 1 ? 'two photos of the SAME meal: the first from above, the second from the side (use it for height and depth; never count a food twice)' : 'one photo of a meal'}.`,
  'List each separate food or drink you can see. Name a mixed dish as one dish ("butter chicken", "pad thai"), not its ingredients. Keep things served apart separate (curry, rice, naan).',
  'For each: name = the common menu name, 1 to 4 words, no brand. other_names = simpler or more general names for the same food, best first ("chicken curry"). size = its width, length and height in cm, worked out from something of known size: a bank card is 8.6 by 5.4 cm, a dinner plate about 27 cm across, a fork about 19 cm long, a takeaway bowl about 15 cm across. grams = the weight of the edible part as served, from that size. 1 cup of curry is about 240 g, 1 cup of cooked rice 160 g, one naan 90 g, a chicken breast 150 g. sure = false when you are guessing what it is.',
  'Leave out plates, cutlery, napkins, cards and anything that is not food. If there is no food, return an empty list.',
  note ? `The person says about it: "${note}". Trust that for WHAT the food is; judge the amounts yourself.` : '',
].filter(Boolean).join('\n');

const text = (s) => String(s || '').replace(/[^\p{L}\p{N} '&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
/** What the AI said, made safe to use: known shapes, sane weights, nothing twice. */
function tidy(j) {
  const seen = new Set(), out = [];
  for (const f of (j && Array.isArray(j.foods) ? j.foods : [])) {
    const name = text(f && f.name), g = Math.round(Number(f && f.grams)); if (!name || !(g > 0) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, names: (Array.isArray(f.other_names) ? f.other_names : []).map(text).filter(Boolean).slice(0, 3), grams: Math.min(1500, Math.max(2, g)), sure: f.sure !== false });
  }
  return out.slice(0, 10);
}
// photos = base64 JPEGs without the "data:" part → { foods } or { error: words for the user }
async function readPlate({ photos, note } = {}) {
  const images = (Array.isArray(photos) ? photos : []).filter(p => typeof p === 'string' && p.length < 1.5e6 && /^[A-Za-z0-9+/=]+$/.test(p)).slice(0, 2);
  if (!images.length) return { error: 'There is no photo to look at.' };
  try { return { foods: tidy(await chat({ prompt: prompt(images.length, String(note || '').replace(/["\n]/g, ' ').slice(0, 200)), schema: SCHEMA, images, temperature: 0.1, max: 1200, keep: '2m', ms: 240000 })) }; }
  catch (e) { return { error: /installed/.test(e.message) ? 'The AI isn’t set up on your PC. ' + HOW : 'Your PC couldn’t read the photo. Try again in a minute.' }; }
}
module.exports = { readPlate, tidy };
