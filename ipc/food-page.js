// Food tab — reads a recipe page the user pasted a link to (here or on their phone). Electron-free, so
// it can be tested in Node. The link can be anything, so: only http(s) on the normal ports, never an
// address inside the home network or this PC (checked on the address really connected to, and again on
// every redirect), only web pages, 3 MB and 20 seconds at most. No cookies, nothing about the user.
// A site that turns automatic visits away is left alone; the user can paste the text instead.
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');

const MAX = 3 * 1024 * 1024, WAIT = 20000, HOPS = 5;
const inside = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) inside.addSubnet(a, n, 'ipv4');

/** Only addresses on the open internet. IPv6: just the public range, without the ones that wrap an IPv4 address. */
function isPublic(ip) {
  if (net.isIPv4(ip)) return !inside.check(ip, 'ipv4');
  return net.isIPv6(ip) && /^[23]/.test(ip) && ip.split(':')[0].length === 4 && !/^(2002|2001:0{0,4}:|2001:db8)/i.test(ip);
}
const no = (msg) => Object.assign(new Error(msg), { say: msg });
// Node asks this for the address it then connects to, so a name can't change its mind in between.
function lookup(host, opts, done) {
  dns.lookup(host, { all: true, family: opts.family || 0 }, (err, list) => {
    if (err) return done(err);
    const ok = list.filter(a => isPublic(a.address)); if (!ok.length) return done(no('That link isn\'t a public website.'));
    if (opts.all) done(null, ok); else done(null, ok[0].address, ok[0].family);
  });
}
function parse(url, from) {
  let u; try { u = new URL(url, from); } catch (e) { throw no('That doesn\'t look like a link.'); }
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) throw no('That link isn\'t a normal web page.');
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, ''))) throw no('That link isn\'t a public website.'); // an address instead of a name skips lookup()
  return u;
}

function once(u, signal) {
  return new Promise((ok, fail) => {
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup, signal, agent: false, headers: { 'User-Agent': 'RecipeReader/1.0', Accept: 'text/html', 'Accept-Language': 'en', 'Accept-Encoding': 'gzip, br' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.destroy(); ok({ to: res.headers.location }); return; }
      if (res.statusCode !== 200) { res.destroy(); fail(no(res.statusCode === 404 || res.statusCode === 410 ? 'That page doesn\'t exist any more.' : 'That website doesn\'t let apps read its pages.')); return; }
      if (!/html/i.test(res.headers['content-type'] || '')) { res.destroy(); fail(no('That link isn\'t a web page.')); return; }
      const enc = res.headers['content-encoding'], un = enc === 'gzip' ? zlib.createGunzip() : enc === 'br' ? zlib.createBrotliDecompress() : null, body = un ? res.pipe(un) : res, parts = [];
      let size = 0;
      body.on('data', (b) => { size += b.length; if (size > MAX) { res.destroy(); fail(no('That page is too large.')); } else parts.push(b); });
      body.on('end', () => ok({ html: Buffer.concat(parts).toString('utf8') }));
      body.on('error', fail); res.on('error', fail);
    });
    req.on('error', fail);
  });
}
/** → { html, url } or { error } in words the user can read. */
async function readPage(url) {
  try {
    const signal = AbortSignal.timeout(WAIT); let u = parse(String(url));
    for (let i = 0; i <= HOPS; i++) {
      const got = await once(u, signal); if (!got.to) return { html: got.html, url: u.href };
      u = parse(got.to, u);
    }
    throw no('That link goes round in circles.');
  } catch (e) { return { error: e.say || (e.name === 'AbortError' || e.name === 'TimeoutError' ? 'That website took too long.' : 'Couldn\'t open that page.') }; }
}
module.exports = { readPage, isPublic, parse };
