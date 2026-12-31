// IPC handlers: Food tab — the food databases, a disk cache of whole restaurant menus, and recipe pages.
//
// The logic is in renderer/food-core.js. The desktop page can't call these sites itself (its CSP
// blocks them, and one refuses pages opened from a file), so main fetches the JSON for it. Only
// these three hosts can be asked. No keys, no account, nothing about the user is sent. Recipe links go
// through food-page.js, which has its own rules.
const { ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { DATA_DIR } = require('../config');
const { readPage } = require('./food-page');
const { readPlate } = require('./food-plate');

const HOSTS = new Set(['data.cityofnewyork.us', 'search.openfoodfacts.org', 'world.openfoodfacts.org']);
const MAX_BYTES = 12 * 1024 * 1024;
const MENU_DIR = path.join(DATA_DIR, 'food_menus');

const allowed = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && HOSTS.has(u.hostname); } catch { return false; } };
const menuFile = (key) => (/^[a-z0-9]{2,60}$/.test(String(key)) ? path.join(MENU_DIR, key + '.json') : null);

module.exports = function register() {
  // → { data } (null when the site has no such product) or { error }
  ipcMain.handle('food:get', async (event, url) => {
    if (!allowed(url)) return { error: 'Not a food site' };
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'FoodLog/1.0', Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (!allowed(res.url)) return { error: 'Not a food site' };
      if (res.status === 404) return { data: null };
      if (!res.ok) return { error: 'HTTP ' + res.status };
      if (Number(res.headers.get('content-length')) > MAX_BYTES) return { error: 'Too large' };
      return { data: await res.json() };
    } catch (e) { return { error: e.name === 'TimeoutError' ? 'Timed out' : 'No connection' }; }
  });

  // → { html, url } or { error: words for the user }
  ipcMain.handle('food:page', (event, url) => readPage(url));

  // { photos: [base64 JPEG], note } → { foods: [{ name, names, grams, sure }] } or { error }; the photos stay on this PC
  ipcMain.handle('food:plate', (event, job) => readPlate(job));

  ipcMain.handle('food:menuGet', async (event, key) => {
    const file = menuFile(key); if (!file) return null;
    try { return JSON.parse(await fs.promises.readFile(file, 'utf8')); } catch { return null; }
  });
  ipcMain.handle('food:menuSet', async (event, key, rows) => {
    const file = menuFile(key); if (!file || !Array.isArray(rows)) return false;
    await fs.promises.mkdir(MENU_DIR, { recursive: true });
    await fs.promises.writeFile(file, JSON.stringify(rows), 'utf8');
    return true;
  });
};
