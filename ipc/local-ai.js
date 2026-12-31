// The local AI: talks only to Ollama on this PC (127.0.0.1:11434), so no account and nothing leaves the machine.
// `chat` asks one question and gives the answer as JSON; it throws when there is no model or no usable answer.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const BASE = 'http://127.0.0.1:11434';
const MODEL = 'qwen3.5:9b';
const PREFER = [/^qwen3\.5:9b/, /^qwen3\.5(:|$)/, /^gemma4/, /^qwen3/, /^gemma/, /^llama/];
const EXE = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');
let cache = null, triedAt = 0;

async function get(p, body, ms) {
  const r = await fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms || 3000) });
  if (!r.ok) throw new Error(`Ollama: ${((await r.json().catch(() => ({}))).error || 'HTTP ' + r.status).toString().slice(0, 200)}`);
  return r.json();
}
/** { ok, model, running } */
async function status(force) {
  if (cache && !force && Date.now() - cache.at < 60000) return cache;
  let names = null;
  try { names = ((await get('/api/tags')).models || []).map(m => m.name).filter(n => !/cloud/.test(n)); } catch (_) {}
  const model = names && (PREFER.map(re => names.find(n => re.test(n))).find(Boolean) || null);
  return (cache = { ok: !!model, model: model || null, running: !!names, at: Date.now() });
}
/** Ollama normally starts with Windows; if it isn't up, start its server (hidden). */
async function ensure() {
  const st = await status();
  if (st.running || Date.now() - triedAt < 10 * 60000 || process.platform !== 'win32' || !fs.existsSync(EXE)) return st;
  triedAt = Date.now();
  try { spawn(EXE, ['serve'], { windowsHide: true, detached: true, stdio: 'ignore' }).unref(); } catch (_) { return st; }
  for (let i = 0; i < 20 && !(await status(true)).running; i++) await new Promise(r => setTimeout(r, 1000));
  return status(true);
}
async function chat({ prompt, schema, images, temperature = 0.7, max = 500, keep = '60s', ms = 180000 }) {
  const st = await ensure();
  if (!st.ok) throw new Error('The local AI isn’t installed.');
  const j = await get('/api/chat', {
    model: st.model, stream: false, think: false, keep_alive: keep,
    messages: [{ role: 'user', content: prompt, ...(images && images.length ? { images } : {}) }],
    options: { temperature, num_ctx: 8192, num_predict: max }, format: schema,
  }, ms);
  return JSON.parse(j.message.content);
}
module.exports = { status, ensure, chat, MODEL };
