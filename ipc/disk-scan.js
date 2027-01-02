// PC Optimizer: the storage engine. Runs as its own process (forked by ipc/pc-optimizer.js), so a
// scan never stalls EngOrg and its memory goes back to Windows when the process ends.
//
// One file, three roles:
//   worker thread   reads folders with GetFileInformationByHandleEx, which returns names, sizes,
//                   dates and file ids for a whole folder in one call (no stat per file)
//   child process   keeps the tree, answers questions about it, measures and cleans
//   require()       exports the pieces for tests
//
// Sizes are "size on disk" (AllocationSize), so cloud-only OneDrive files count as 0 and
// compressed files count as what they really take. A file with several hard links counts once:
// every NTFS file has a record number, and one shared bitmap marks the ones already counted.
//
// Protocol (child process): { id, op, args } in, { id, result | error } out, plus
// { event: 'progress', ... } while a scan, duplicate search or clean-up runs.
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const FILE_MIN = 1024 * 1024;       // files from here up get their own entry in the tree
const BITS = 1 << 28;               // file ids tracked for hard links (32 MB of bitmap)
const C_NEXT = 0, C_HUNGRY = 1, C_CANCEL = 2, C_DIRS = 3, C_FILES = 4, C_MB = 5;

const A_DIR = 0x10, A_REPARSE = 0x400, A_OFFLINE = 0x1000, A_RECALL_OPEN = 0x40000, A_RECALL_DATA = 0x400000;
const A_CLOUD = A_OFFLINE | A_RECALL_OPEN | A_RECALL_DATA;

// ---- reading folders ---------------------------------------------------------
function makeLister() {
  const koffi = require('koffi');
  const k32 = koffi.load('kernel32.dll');
  const open = k32.func('intptr_t __stdcall CreateFileW(str16 name, uint32_t access, uint32_t share, void *sec, uint32_t disp, uint32_t flags, void *tmpl)');
  const info = k32.func('bool __stdcall GetFileInformationByHandleEx(intptr_t h, int cls, void *buf, uint32_t size)');
  const close = k32.func('bool __stdcall CloseHandle(intptr_t h)');
  const SIZE = 256 * 1024;
  const ab = new ArrayBuffer(SIZE);
  const buf = Buffer.from(ab);
  const u32 = new Uint32Array(ab);
  const time = (o) => (u32[o + 1] * 4294967296 + u32[o]) / 10000 - 11644473600000;
  let noIds = false; // some file systems only know the plain listing (class 14)

  // each(name, attrs, size, alloc, mtime, idLow, idHigh, tag) per entry; false or null = can't be read.
  return function list(dir, each) {
    const p = dir.startsWith('\\\\') ? dir : '\\\\?\\' + dir;
    const h = Number(open(p, 1, 7, null, 3, 0x02000000, null)); // FILE_LIST_DIRECTORY, share all, OPEN_EXISTING, BACKUP_SEMANTICS
    if (h === -1) return false;
    try {
      let plain = noIds;
      for (let first = true; ; first = false) {
        if (!info(h, plain ? 14 : 10, buf, SIZE)) {
          if (first && !plain && info(h, 14, buf, SIZE)) { plain = true; noIds = true; } else return first ? null : true; // null: opened, but it wouldn't list
        }
        const nameAt = plain ? 68 : 104;
        for (let o = 0; ;) {
          const w = o >> 2;
          const next = u32[w];
          const len = u32[w + 15];
          const s = o + nameAt;
          // skip "." and ".."
          if (!(buf[s] === 46 && buf[s + 1] === 0 && (len === 2 || (len === 4 && buf[s + 2] === 46 && buf[s + 3] === 0)))) {
            each(
              buf.toString('utf16le', s, s + len), u32[w + 14],
              u32[w + 11] * 4294967296 + u32[w + 10], u32[w + 13] * 4294967296 + u32[w + 12],
              time(w + 6), plain ? 0 : u32[w + 24], plain ? 0 : u32[w + 25], u32[w + 16],
            );
          }
          if (!next) break;
          o += next;
        }
      }
    } finally { close(h); }
  };
}
const isLink = (attrs, tag) => (attrs & A_REPARSE) !== 0 && (tag & 0x20000000) !== 0; // junction, symlink
const extOf = (n) => { const i = n.lastIndexOf('.'); return i > 0 && n.length - i <= 12 ? n.slice(i + 1).toLowerCase() : ''; };

// One folder's own figures. Sub-folders go to onDir(name), files of 1 MB and up to onBig(...).
// `seen` marks file ids, so a file with several names counts once; `raw` is the sum without that.
function readFolder(list, dir, seen, onDir, onBig) {
  const r = { ok: true, own: 0, raw: 0, size: 0, files: 0, newest: 0, types: new Map() };
  r.ok = list(dir, (nm, attrs, sz, alloc, mtime, idLo, idHi, tag) => {
    if (attrs & A_DIR) { if (!isLink(attrs, tag) && !(attrs & A_RECALL_OPEN)) onDir(nm); return; }
    if (attrs & A_REPARSE && isLink(attrs, tag)) return;
    r.files++; r.raw += alloc;
    if (seen && (idHi & 0xffff) === 0 && idLo < BITS) {
      const bit = 1 << (idLo & 31);
      if (Atomics.or(seen, idLo >>> 5, bit) & bit) return; // another name of a file already counted
    }
    r.own += alloc; r.size += sz;
    if (mtime > r.newest) r.newest = mtime;
    const e = extOf(nm), t = r.types.get(e);
    if (t) { t[0] += alloc; t[1]++; } else r.types.set(e, [alloc, 1]);
    if (alloc >= FILE_MIN) onBig(nm, alloc, sz, mtime, attrs);
  });
  return r;
}

// ---- worker thread -----------------------------------------------------------
function workerMain() {
  const ctl = new Int32Array(workerData.ctl);
  const seen = workerData.bits ? new Int32Array(workerData.bits) : null;
  const list = makeLister();
  let d, f, t;
  const fresh = () => {
    d = { id: [], parent: [], name: [], own: [], raw: [], files: [], newest: [], flag: [] };
    t = { dir: [], ext: [], bytes: [], count: [] };
    f = { parent: [], name: [], alloc: [], size: [], mtime: [], attrs: [] };
  };
  const flush = () => {
    if (!d.id.length) return;
    const pack = {
      d: { id: Int32Array.from(d.id), parent: Int32Array.from(d.parent), name: d.name, own: Float64Array.from(d.own), raw: Float64Array.from(d.raw), files: Int32Array.from(d.files), newest: Float64Array.from(d.newest), flag: Uint8Array.from(d.flag) },
      f: { parent: Int32Array.from(f.parent), name: f.name, alloc: Float64Array.from(f.alloc), size: Float64Array.from(f.size), mtime: Float64Array.from(f.mtime), attrs: Uint32Array.from(f.attrs) },
      t: { dir: Int32Array.from(t.dir), ext: t.ext, bytes: Float64Array.from(t.bytes), count: Int32Array.from(t.count) },
    };
    parentPort.postMessage({ pack });
    fresh();
  };
  fresh();

  parentPort.on('message', ({ tasks, quit }) => {
    if (quit) { parentPort.close(); return; }
    const stack = tasks; // [id, parent, name, path]
    let n = 0;
    while (stack.length) {
      if (Atomics.load(ctl, C_CANCEL)) break;
      const [id, parent, name, dir] = stack.pop();
      const base = dir.endsWith('\\') ? dir : dir + '\\';
      const r = readFolder(list, dir, seen,
        (nm) => stack.push([Atomics.add(ctl, C_NEXT, 1), id, nm, base + nm]),
        (nm, alloc, sz, mtime, attrs) => { f.parent.push(id); f.name.push(nm); f.alloc.push(alloc); f.size.push(sz); f.mtime.push(mtime); f.attrs.push(attrs); });
      Atomics.add(ctl, C_DIRS, 1);
      Atomics.add(ctl, C_FILES, r.files);
      Atomics.add(ctl, C_MB, Math.round(r.own / 1048576));
      d.id.push(id); d.parent.push(parent); d.name.push(name); d.own.push(r.own); d.raw.push(r.raw); d.files.push(r.files); d.newest.push(r.newest); d.flag.push(r.ok === false ? 1 : 0);
      for (const [e, [bytes, count]] of r.types) { t.dir.push(id); t.ext.push(e); t.bytes.push(bytes); t.count.push(count); }
      if (d.id.length >= 4000) flush();
      if ((++n & 63) === 0 && stack.length > 1 && Atomics.load(ctl, C_HUNGRY) > 0) {
        parentPort.postMessage({ give: stack.splice(0, stack.length >> 1) }); // the oldest are the biggest subtrees
      }
    }
    flush();
    parentPort.postMessage({ idle: true });
  });
}

// ---- the tree ----------------------------------------------------------------
class Tree {
  constructor(root) {
    this.root = root;
    this.n = 0; this.cap = 0;
    this.name = []; this.fname = [];
    this.exts = []; this.extAt = new Map();                                   // file types, per folder:
    this.tdir = []; this.text = []; this.tbytes = []; this.tcount = []; this.tgen = []; // an entry counts while its folder is still on that generation
    this.rev = 0;                                                             // goes up whenever something changed after the scan
    this.fparent = []; this.falloc = []; this.fsize = []; this.fmtime = []; this.fattrs = [];
    this.denied = 0;
    this.grow(1 << 16);
  }
  grow(want) {
    if (want <= this.cap) return;
    let cap = Math.max(this.cap, 1 << 16);
    while (cap < want) cap *= 2;
    const up = (T, old) => { const a = new T(cap); if (old) a.set(old); return a; };
    this.parent = up(Int32Array, this.parent); this.own = up(Float64Array, this.own); this.total = up(Float64Array, this.total);
    this.files = up(Int32Array, this.files); this.newest = up(Float64Array, this.newest); this.flag = up(Uint8Array, this.flag);
    this.raw = up(Float64Array, this.raw); this.count = up(Int32Array, this.count); this.gen = up(Uint16Array, this.gen);
    this.deadDir = up(Uint8Array, this.deadDir); this.cls = up(Uint8Array, this.cls);
    const links = (old) => { const a = new Int32Array(cap).fill(-1); if (old) a.set(old); return a; };
    this.firstDir = links(this.firstDir); this.nextDir = links(this.nextDir); this.firstFile = links(this.firstFile);
    this.cap = cap;
  }
  addTypes(dir, ext, bytes, count) {
    let e = this.extAt.get(ext);
    if (e == null) { e = this.exts.length; this.exts.push(ext); this.extAt.set(ext, e); }
    this.tdir.push(dir); this.text.push(e); this.tbytes.push(bytes); this.tcount.push(count); this.tgen.push(this.gen[dir]);
  }
  add({ d, f, t }) {
    for (let i = 0; i < d.id.length; i++) {
      const id = d.id[i];
      this.grow(id + 1);
      if (id >= this.n) this.n = id + 1;
      this.parent[id] = d.parent[i]; this.name[id] = d.name[i]; this.own[id] = d.own[i]; this.files[id] = d.files[i];
      this.raw[id] = d.raw ? d.raw[i] : d.own[i]; this.count[id] = d.files[i];
      this.newest[id] = d.newest[i]; this.flag[id] = d.flag[i];
      if (d.flag[i]) this.denied++;
    }
    for (let i = 0; i < f.parent.length; i++) {
      this.fparent.push(f.parent[i]); this.fname.push(f.name[i]); this.falloc.push(f.alloc[i]); this.fsize.push(f.size[i]); this.fmtime.push(f.mtime[i]); this.fattrs.push(f.attrs[i]);
    }
    if (t) for (let i = 0; i < t.dir.length; i++) this.addTypes(t.dir[i], t.ext[i], t.bytes[i], t.count[i]);
  }
  // A folder's id is always higher than its parent's, so one pass backwards adds everything up.
  finish(rules, clean) {
    const n = this.n;
    this.clean = clean;
    this.total.set(this.own);
    for (let i = n - 1; i > 0; i--) {
      const p = this.parent[i];
      this.total[p] += this.total[i]; this.files[p] += this.files[i];
      if (this.newest[i] > this.newest[p]) this.newest[p] = this.newest[i];
    }
    for (let i = n - 1; i > 0; i--) { const p = this.parent[i]; this.nextDir[i] = this.firstDir[p]; this.firstDir[p] = i; }
    const m = this.fparent.length;
    this.nextFile = new Array(m).fill(-1); // plain arrays: files are added later too
    for (let i = m - 1; i >= 0; i--) { const p = this.fparent[i]; this.nextFile[i] = this.firstFile[p]; this.firstFile[p] = i; }
    this.deadFile = new Array(m).fill(0);
    this.classify(rules);
  }
  // Colour groups go down the tree; only folders on the way to a rule are looked up by name.
  classify(rules) {
    const trie = { kids: new Map() };
    for (const r of rules) {
      let t = trie;
      for (const seg of r.path.split('\\')) { if (!t.kids.has(seg)) t.kids.set(seg, { kids: new Map() }); t = t.kids.get(seg); }
      t.cls = r.cls; if (r.note) t.note = r.note;
    }
    this.note = new Map();
    const at = this.onRule = new Map(); // folders on the way to a rule
    let t = trie, cls = 1;
    for (const seg of this.root.toLowerCase().replace(/\\+$/, '').split('\\')) { t = t && t.kids.get(seg); if (t && t.cls != null) cls = t.cls; }
    this.cls[0] = cls; if (t) at.set(0, t);
    for (let i = 1; i < this.n; i++) this.colour(i);
  }
  colour(i) {
    const p = this.parent[i], pt = this.onRule.get(p);
    let c = this.cls[p];
    if (pt) {
      const k = pt.kids.get((this.name[i] || '').toLowerCase());
      if (k) { this.onRule.set(i, k); if (k.cls != null) c = k.cls; if (k.note) this.note.set(i, k.note); }
    }
    this.cls[i] = c;
  }
  pathOf(i) {
    const parts = [];
    for (let x = i; x > 0; x = this.parent[x]) parts.push(this.name[x]);
    const base = this.root.endsWith('\\') ? this.root : this.root + '\\';
    return parts.length ? base + parts.reverse().join('\\') : this.root;
  }
  filePath(j) { const p = this.pathOf(this.fparent[j]); return (p.endsWith('\\') ? p : p + '\\') + this.fname[j]; }
  fileCls(j) {
    const c = this.cls[this.fparent[j]];
    return this.fparent[j] === 0 && /\.sys$/i.test(this.fname[j]) ? 0 : c;
  }
  dirNode(i, withGuard) {
    const name = i ? this.name[i] : this.root;
    const o = { id: 'd' + i, dir: true, name, bytes: this.total[i], files: this.files[i], newest: this.newest[i], cls: this.cls[i] };
    const note = this.note.get(i) || this.clean.DIR_NOTES[name.toLowerCase()];
    if (note) o.note = note;
    if (this.flag[i]) o.denied = true;
    if (withGuard) o.guard = this.clean.guard(this.pathOf(i), true);
    return o;
  }
  fileNode(j, withGuard, withPath) {
    const name = this.fname[j];
    const o = { id: 'f' + j, name, bytes: this.falloc[j], newest: this.fmtime[j], cls: this.fileCls(j) };
    const note = this.clean.FILE_NOTES[name.toLowerCase()];
    if (note) o.note = note;
    if (withPath) o.path = this.filePath(j);
    if (withGuard) o.guard = this.clean.guard(withPath ? o.path : this.filePath(j), false);
    return o;
  }
  // Children of a folder, biggest first; the tail and the small files are folded into one row each.
  children(i, limit, minBytes, withGuard) {
    const kids = [];
    let big = 0;
    for (let c = this.firstDir[i]; c >= 0; c = this.nextDir[c]) if (!this.deadDir[c]) kids.push([this.total[c], c, 0]);
    for (let j = this.firstFile[i]; j >= 0; j = this.nextFile[j]) if (!this.deadFile[j]) { kids.push([this.falloc[j], j, 1]); big += this.falloc[j]; }
    kids.sort((a, b) => b[0] - a[0]);
    const out = [];
    let rest = 0, restN = 0;
    for (const [bytes, x, file] of kids) {
      if (out.length < limit && bytes >= minBytes) out.push(file ? this.fileNode(x, withGuard) : this.dirNode(x, withGuard));
      else { rest += bytes; restN++; }
    }
    const small = this.own[i] - big;
    if (small > 0 && small >= minBytes) out.push({ id: 's' + i, name: 'Small files', bytes: small, cls: this.cls[i], group: true });
    else rest += Math.max(0, small);
    if (restN && rest > 0) out.push({ id: 'r' + i, name: restN === 1 ? '1 smaller item' : `${restN.toLocaleString('en-US')} smaller items`, bytes: rest, cls: this.cls[i], group: true });
    out.sort((a, b) => b.bytes - a.bytes);
    return out;
  }
  view(id) {
    const i = Number(String(id || 'd0').slice(1)) || 0;
    if (i >= this.n || this.isDead(i)) return null;
    const node = this.dirNode(i, true);
    node.path = this.pathOf(i);
    const kids = this.children(i, 60, 0, true);
    // Everything the map can draw as a block of its own, level by level.
    const floor = this.total[i] * 0.002;
    const open = (k, depth) => {
      if (!k.dir || k.bytes < floor * 5 || depth > 7) return;
      k.kids = this.children(Number(k.id.slice(1)), 24, floor, false);
      for (const c of k.kids) open(c, depth + 1);
    };
    for (const k of kids) open(k, 1);
    const crumbs = [];
    for (let x = i; ; x = this.parent[x]) { crumbs.unshift({ id: 'd' + x, name: x ? this.name[x] : this.root }); if (!x) break; }
    if (i === 0 && this.hidden > 0) {
      kids.push({ id: 'hidden', name: 'Not readable', bytes: this.hidden, cls: 0, group: true, note: `Restore points, the drive’s own index and ${this.denied.toLocaleString('en-US')} folders that need administrator rights to read.` });
      kids.sort((a, b) => b.bytes - a.bytes);
      node.bytes += this.hidden;
    }
    return { node, crumbs, kids };
  }
  find(id) {
    const x = Number(String(id).slice(1));
    if (!Number.isInteger(x) || x < 0) return null;
    if (id[0] === 'd') return x > 0 && x < this.n && !this.isDead(x) ? { id, dir: true, path: this.pathOf(x), bytes: this.total[x], guard: this.clean.guard(this.pathOf(x), true) } : null;
    if (id[0] === 'f') return x < this.fparent.length && !this.gone(x) ? { id, dir: false, path: this.filePath(x), bytes: this.falloc[x], guard: this.clean.guard(this.filePath(x), false) } : null;
    return null;
  }
  isDead(i) { for (let x = i; x > 0; x = this.parent[x]) if (this.deadDir[x]) return true; return false; }
  gone(j) { return !!this.deadFile[j] || this.isDead(this.fparent[j]); }
  // Adds to (or takes from) a folder and every folder above it.
  shift(i, bytes, files) {
    this.rev++;
    for (let x = i; ; x = this.parent[x]) { this.total[x] += bytes; this.files[x] += files; if (!x) break; }
  }
  // Something was deleted: take it out of every folder above it.
  remove(id) {
    const x = Number(String(id).slice(1));
    if (id[0] !== 'f') {
      if (this.isDead(x)) return;
      this.deadDir[x] = 1;
      this.shift(this.parent[x], -this.total[x], -this.files[x]);
      return;
    }
    if (this.gone(x)) return;
    const p = this.fparent[x], bytes = this.falloc[x], e = this.extAt.get(extOf(this.fname[x]));
    this.deadFile[x] = 1; this.own[p] -= bytes; this.raw[p] -= bytes; this.count[p]--;
    for (let k = 0; k < this.tdir.length; k++) if (this.tdir[k] === p && this.text[k] === e && this.tgen[k] === this.gen[p]) { this.tbytes[k] -= bytes; this.tcount[k]--; break; }
    this.shift(p, -bytes, -1);
  }
  addFile(i, name, [alloc, size, mtime, attrs]) {
    const j = this.fparent.length;
    this.fparent.push(i); this.fname.push(name); this.falloc.push(alloc); this.fsize.push(size); this.fmtime.push(mtime); this.fattrs.push(attrs);
    this.nextFile.push(this.firstFile[i]); this.deadFile.push(0); this.firstFile[i] = j;
  }
  // A folder that wasn't there at the scan. Returns its number.
  addFolder(parent, name, r, big) {
    const i = this.n;
    this.grow(i + 1);
    this.n = i + 1;
    this.parent[i] = parent; this.name[i] = name; this.own[i] = r.own; this.raw[i] = r.raw; this.count[i] = r.files; this.newest[i] = r.newest; this.flag[i] = r.ok === false ? 1 : 0;
    this.nextDir[i] = this.firstDir[parent]; this.firstDir[parent] = i;
    this.colour(i);
    for (const [nm, f] of big) this.addFile(i, nm, f);
    for (const [e, [bytes, count]] of r.types) this.addTypes(i, e, bytes, count);
    this.shift(i, r.own, r.files);
    return i;
  }
  // Reads folder i again and puts right what changed directly in it. Returns the bytes that moved
  // and the names of folders that are new. A folder that can't be read now is left as it was.
  recheck(i, list) {
    const dirs = new Set(), big = new Map();
    const r = readFolder(list, this.pathOf(i), null, (nm) => dirs.add(nm), (nm, ...f) => big.set(nm, f));
    if (r.ok !== true) return { moved: 0, fresh: [] };
    let moved = 0;
    for (let c = this.firstDir[i]; c >= 0; c = this.nextDir[c]) if (!this.deadDir[c] && !dirs.delete(this.name[c])) { moved += this.total[c]; this.remove('d' + c); }
    // With hard links, some of these files were counted in another folder: then only the difference is certain.
    const plain = this.raw[i] === this.own[i];
    let files = 0;
    for (let j = this.firstFile[i]; j >= 0; j = this.nextFile[j]) {
      if (this.deadFile[j]) continue;
      const f = big.get(this.fname[j]);
      if (!f) { this.deadFile[j] = 1; files++; continue; }
      if (f[0] !== this.falloc[j]) files++;
      [this.falloc[j], this.fsize[j], this.fmtime[j], this.fattrs[j]] = f;
      big.delete(this.fname[j]);
    }
    if (plain) for (const [nm, f] of big) { this.addFile(i, nm, f); files++; }
    const n = r.files - this.count[i], d = Math.max(-this.own[i], r.raw - this.raw[i]);
    this.raw[i] = r.raw; this.count[i] = r.files;
    if (r.newest > this.newest[i]) this.newest[i] = r.newest;
    if (d || n || files) {
      this.own[i] += d;
      if (plain) { this.gen[i]++; for (const [e, [bytes, count]] of r.types) this.addTypes(i, e, bytes, count); }
      this.shift(i, d, n);
      moved += Math.abs(d);
    }
    return { moved, fresh: [...dirs] };
  }
  largest({ kind = 'all', older = 0, everything = false, limit = 300 } = {}) {
    const cutoff = older ? Date.now() - older * 86400000 : 0;
    const rows = [];
    for (let j = 0; j < this.fparent.length; j++) {
      const c = this.fileCls(j);
      if (!everything && c !== 1) continue;
      if (cutoff && this.fmtime[j] > cutoff) continue;
      if (kind !== 'all' && kindOf(extOf(this.fname[j])) !== kind) continue;
      rows.push(j);
    }
    rows.sort((a, b) => this.falloc[b] - this.falloc[a]);
    const alive = [];
    let bytes = 0, count = 0;
    for (const j of rows) { if (this.gone(j)) continue; bytes += this.falloc[j]; count++; if (alive.length < limit) alive.push(this.fileNode(j, true, true)); }
    return { rows: alive, bytes, count };
  }
  kinds() {
    const by = {}, sum = this.exts.map(() => [0, 0]), dead = this.deadBelow();
    for (let k = 0; k < this.tdir.length; k++) {
      const d = this.tdir[k];
      if (this.tgen[k] !== this.gen[d] || dead[d]) continue;
      const x = sum[this.text[k]]; x[0] += this.tbytes[k]; x[1] += this.tcount[k];
    }
    for (let x = 0; x < sum.length; x++) {
      const e = this.exts[x], [bytes, count] = sum[x], k = kindOf(e);
      if (!count) continue;
      const o = by[k] || (by[k] = { kind: k, bytes: 0, count: 0, exts: [] });
      o.bytes += bytes; o.count += count; o.exts.push([e || 'no extension', bytes]);
    }
    return Object.values(by).map(o => ({ ...o, exts: o.exts.sort((a, b) => b[1] - a[1]).slice(0, 5) })).sort((a, b) => b.bytes - a.bytes);
  }
  // 1 for every folder that is gone or inside one that is.
  deadBelow() { const a = this.deadDir.slice(0, this.n); for (let i = 1; i < this.n; i++) if (a[this.parent[i]]) a[i] = 1; return a; }
  // Folder sizes worth remembering, so the next scan can say what grew.
  snapshot(min = 50 * 1048576, depth = 7) {
    const out = {};
    const lvl = new Uint8Array(this.n);
    for (let i = 1; i < this.n; i++) {
      lvl[i] = Math.min(250, lvl[this.parent[i]] + 1);
      if (lvl[i] <= depth && this.total[i] >= min) out[this.pathOf(i)] = Math.round(this.total[i]);
    }
    return out;
  }
  // Folders that grew, each named at the deepest level that explains the growth.
  growth(old, min = 100 * 1048576) {
    const delta = new Map(), dead = this.deadBelow();
    const lvl = new Uint8Array(this.n);
    const FLOOR = 50 * 1048576;
    for (let i = 1; i < this.n; i++) {
      lvl[i] = Math.min(250, lvl[this.parent[i]] + 1);
      if (dead[i] || lvl[i] > 7 || this.total[i] < min) continue;
      // Windows links the same file into several of its folders, and whichever is read first gets the
      // size. Only the total for Windows is steady from scan to scan, so look no deeper than that.
      if (this.cls[i] === 0 && this.cls[this.parent[i]] === 0) continue;
      const was = old[this.pathOf(i)];
      const d = this.total[i] - (was != null ? was : FLOOR);
      if (d >= min) delta.set(i, { d, fresh: was == null });
    }
    const out = [];
    for (const [i, x] of delta) {
      let inside = 0;
      for (let c = this.firstDir[i]; c >= 0; c = this.nextDir[c]) if (delta.has(c)) inside += delta.get(c).d;
      if (inside > x.d * 0.6) continue; // the folders inside tell the story better
      out.push({ ...this.dirNode(i, true), path: this.pathOf(i), grew: x.d, fresh: x.fresh });
    }
    return out.sort((a, b) => b.grew - a.grew).slice(0, 40);
  }
}

const KINDS = {
  video: 'mp4 mov mkv avi webm wmv m4v flv mpg mpeg ts mts m2ts 3gp',
  image: 'jpg jpeg png gif webp bmp tif tiff heic heif raw cr2 cr3 nef arw dng psd xcf svg',
  audio: 'mp3 wav flac m4a aac ogg wma aif aiff opus',
  doc: 'pdf doc docx ppt pptx xls xlsx csv txt md rtf odt epub note one',
  archive: 'zip 7z rar gz tar tgz xz bz2 zst cab',
  installer: 'msi msix msixbundle appx appxbundle apk exe',
  disk: 'iso vhd vhdx vmdk vdi qcow2 img wim esd avhdx',
  model: 'gguf safetensors onnx pt pth ckpt bin h5 tflite',
  cad: 'stl step stp obj glb gltf 3mf f3d f3z sldprt sldasm dwg dxf gcode iges igs ipt iam blend kicad_pcb',
  code: 'js mjs ts tsx jsx py java kt c cpp h hpp cs rs go html css json xml yml yaml map pyc class jar aar dex lib a o obj pdb node whl pack idx',
  program: 'dll sys ocx pyd so mui cat drv',
};
const KIND_BY_EXT = new Map(Object.entries(KINDS).flatMap(([k, v]) => v.split(' ').map(e => [e, k])));
const kindOf = (e) => KIND_BY_EXT.get(e) || 'other';

// ---- scanning ----------------------------------------------------------------
function scan(root, { ntfs = true, used = 0, onProgress, handle = {} } = {}) {
  return new Promise((resolve, reject) => {
    const clean = require('./pc-clean');
    const began = Date.now();
    const ctl = new SharedArrayBuffer(64);
    const c = new Int32Array(ctl);
    const bits = ntfs ? new SharedArrayBuffer(BITS / 8) : null;
    const tree = new Tree(root);
    const count = Math.max(2, Math.min(8, os.cpus().length - 2));
    const idle = [], queue = [];
    const workers = [];
    let done = false;
    handle.cancel = () => Atomics.store(c, C_CANCEL, 1);
    const progress = () => onProgress && onProgress({ dirs: c[C_DIRS], files: c[C_FILES], bytes: c[C_MB] * 1048576, used });
    const timer = setInterval(progress, 300);
    const end = (err) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      // Ask, never terminate(): stopping a thread while koffi is still loading aborts the whole process,
      // and a small folder is done before the last threads are up.
      Atomics.store(c, C_HUNGRY, 0);
      if (err) Atomics.store(c, C_CANCEL, 1);
      for (const w of workers) w.postMessage({ quit: true });
      if (err) return reject(err);
      if (c[C_CANCEL]) return resolve(null);
      tree.finish(clean.placeRules(), clean);
      tree.hidden = used ? Math.max(0, used - tree.total[0]) : 0;
      tree.ms = Date.now() - began;
      tree.at = Date.now();
      progress();
      resolve(tree);
    };
    const dispatch = () => {
      while (idle.length && queue.length) {
        const share = Math.max(1, Math.ceil(queue.length / idle.length));
        idle.pop().postMessage({ tasks: queue.splice(0, share) });
      }
      Atomics.store(c, C_HUNGRY, idle.length);
      if (idle.length === count && !queue.length) end();
    };
    c[C_NEXT] = 1;
    queue.push([0, -1, '', root]);
    for (let i = 0; i < count; i++) {
      const w = new Worker(__filename, { workerData: { ctl, bits } });
      workers.push(w);
      idle.push(w);
      w.on('message', (m) => {
        if (done) return;
        if (m.pack) tree.add(m.pack);
        if (m.give) { queue.push(...m.give); dispatch(); }
        if (m.idle) {
          idle.push(w); dispatch();
        }
      });
      w.on('error', end);
    }
    dispatch();
  });
}

// ---- keeping up --------------------------------------------------------------
// Games get uninstalled in Steam and files deleted in File Explorer, so the scan is checked against
// the drive again: every folder of 4 MB and up, plus the top three levels, is listed once more
// (about a second for a full C:). Folder numbers stay the same, so an open map keeps its place.
// Windows' own folders are only included with `all`: they are many, and full of hard links.
const LOOK = 4 * 1048576;
async function refresh(tree, { used = 0, all = false, ctl = {} } = {}) {
  const list = getLister(), rev = tree.rev;
  const stack = [[0, 0]];
  let moved = 0, last = Date.now();
  const breathe = async () => { if (Date.now() - last > 25) { await new Promise(done => setImmediate(done)); last = Date.now(); } };
  while (stack.length && !ctl.cancelled) {
    const [i, depth] = stack.pop();
    if (tree.isDead(i)) continue; // moved to the Recycle Bin a moment ago
    const kids = [];
    for (let c = tree.firstDir[i]; c >= 0; c = tree.nextDir[c]) kids.push(c);
    const r = tree.recheck(i, list);
    moved += r.moved;
    for (const c of kids) if (!tree.deadDir[c] && !tree.flag[c] && (all || tree.cls[c] !== 0) && (depth < 3 || tree.total[c] >= LOOK)) stack.push([c, depth + 1]);
    const fresh = r.fresh.map(nm => [i, nm]);
    while (fresh.length && !ctl.cancelled) {
      const [parent, name] = fresh.pop(), subs = [], big = new Map();
      const base = tree.pathOf(parent);
      const f = readFolder(list, (base.endsWith('\\') ? base : base + '\\') + name, null, (nm) => subs.push(nm), (nm, ...x) => big.set(nm, x));
      const id = tree.addFolder(parent, name, f, big);
      moved += f.own;
      for (const nm of subs) fresh.push([id, nm]);
      await breathe();
    }
    await breathe();
  }
  if (used) tree.hidden = Math.max(0, used - tree.total[0]);
  tree.checked = Date.now();
  return { moved, changed: tree.rev !== rev };
}

// ---- measuring ---------------------------------------------------------------
let lister = null;
const getLister = () => lister || (lister = makeLister());
async function measure(dir, ctl) {
  const list = getLister();
  let bytes = 0, files = 0, n = 0;
  const stack = [dir];
  while (stack.length) {
    if (ctl && ctl.cancelled) break;
    const p = stack.pop();
    const base = p.endsWith('\\') ? p : p + '\\';
    list(p, (nm, attrs, sz, alloc, mt, lo, hi, tag) => {
      if (isLink(attrs, tag)) return;
      if (attrs & A_DIR) { if (!(attrs & A_RECALL_OPEN)) stack.push(base + nm); } else { bytes += alloc; files++; }
    });
    if ((++n & 511) === 0) await new Promise(r => setImmediate(r));
  }
  return { bytes, files };
}

async function cleanSizes(ctl) {
  const clean = require('./pc-clean');
  const items = [];
  for (const t of clean.TARGETS) {
    let bytes = 0, files = 0, waiting = 0;
    for (const spot of t.paths()) {
      if (spot.how !== 'old') { const m = await measure(spot.path, ctl); bytes += m.bytes; files += m.files; continue; }
      const cutoff = Date.now() - clean.TEMP_DAYS * 86400000;
      let names = [];
      try { names = fs.readdirSync(spot.path, { withFileTypes: true }); } catch (_) {}
      for (const e of names) {
        const p = path.join(spot.path, e.name);
        let m;
        if (e.isDirectory()) m = await measure(p, ctl);
        else { try { const st = fs.lstatSync(p); m = { bytes: st.blocks * 512, files: 1 }; } catch (_) { continue; } }
        if (clean.entryIsOld(p, cutoff)) { bytes += m.bytes; files += m.files; } else waiting += m.bytes;
      }
    }
    if (bytes > 0 || waiting > 50 * 1048576) items.push({ id: t.id, name: t.name, why: t.why, group: t.group, on: t.on, app: t.app, exe: t.exe, detail: t.detail ? t.detail() : '', bytes, files, waiting });
  }
  const spots = [];
  const rootFiles = new Map();
  for (const s of clean.SPOTS) {
    let bytes = 0;
    if (s.file) {
      const dir = path.dirname(s.path);
      if (!rootFiles.has(dir)) { const m = new Map(); getLister()(dir, (nm, a, sz, alloc) => m.set(nm.toLowerCase(), alloc)); rootFiles.set(dir, m); }
      bytes = rootFiles.get(dir).get(path.basename(s.path).toLowerCase()) || 0;
    } else if (fs.existsSync(s.path)) bytes = (await measure(s.path, ctl)).bytes;
    if (bytes >= 512 * 1048576) spots.push({ id: s.id, name: s.name, tip: s.tip, path: s.path, bytes, open: s.open || (s.file ? '' : 'folder') });
  }
  spots.sort((a, b) => b.bytes - a.bytes);
  items.sort((a, b) => b.bytes - a.bytes);
  return { items, spots, at: Date.now() };
}

// ---- duplicates --------------------------------------------------------------
// Same size, then same first and last 64 KB, then the same SHA-256 of the whole file. Only your own
// files are looked at, and never cloud-only ones (reading those would download them).
const DUP_SKIP = /\\(node_modules|\.git|\.gradle|\.svn|__pycache__|site-packages|\.venv|venv)(\\|$)/i;
async function duplicates(tree, { onProgress, ctl = {} } = {}) {
  const bySize = new Map();
  for (let j = 0; j < tree.fparent.length; j++) {
    if (tree.fileCls(j) !== 1 || tree.fattrs[j] & A_CLOUD || tree.gone(j)) continue;
    const s = tree.fsize[j];
    if (bySize.has(s)) bySize.get(s).push(j); else bySize.set(s, [j]);
  }
  let groups = [];
  for (const [size, js] of bySize) {
    if (js.length < 2) continue;
    const ok = js.map(j => ({ j, path: tree.filePath(j) })).filter(x => !DUP_SKIP.test(x.path) && !((tree.clean.guard(x.path, false) || {}).block));
    if (ok.length > 1) groups.push({ size, files: ok });
  }
  const split = async (groupList, hash, label, cost) => {
    const out = [];
    const total = groupList.reduce((s, g) => s + cost(g.size) * g.files.length, 0);
    let doneBytes = 0, last = 0;
    for (const g of groupList) {
      const by = new Map();
      for (const x of g.files) {
        if (ctl.cancelled) return null;
        let h = null;
        try { h = await hash(x.path, g.size, ctl); } catch (_) { /* busy or gone */ }
        if (h) { if (by.has(h)) by.get(h).push(x); else by.set(h, [x]); }
        doneBytes += cost(g.size);
        if (onProgress && Date.now() - last > 250) { last = Date.now(); onProgress({ label, frac: total ? doneBytes / total : 1, file: x.path }); }
      }
      for (const files of by.values()) if (files.length > 1) out.push({ size: g.size, files });
    }
    return out;
  };
  groups = await split(groups, edgeHash, 'Comparing files', () => 131072);
  if (!groups) return null;
  groups = await split(groups, fullHash, 'Checking they really match', s => s);
  if (!groups) return null;
  return groups.map(g => {
    const files = g.files.map(x => { const o = tree.fileNode(x.j, true, true); try { o.born = fs.statSync(x.path).birthtimeMs; } catch (_) { o.born = o.newest; } return o; })
      .sort((a, b) => a.born - b.born);
    return { size: g.size, waste: files.slice(1).reduce((s, f) => s + f.bytes, 0), files };
  }).sort((a, b) => b.waste - a.waste);
}
async function edgeHash(p, size) {
  const fh = await fs.promises.open(p, 'r');
  try {
    const n = Math.min(65536, size), b = Buffer.alloc(n * 2);
    await fh.read(b, 0, n, 0); await fh.read(b, n, n, Math.max(0, size - n));
    return crypto.createHash('sha256').update(b).digest('hex');
  } finally { await fh.close(); }
}
function fullHash(p, size, ctl) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(p, { highWaterMark: 1 << 20 });
    s.on('data', d => { if (ctl.cancelled) s.destroy(new Error('cancelled')); else h.update(d); });
    s.on('error', reject); s.on('end', () => resolve(h.digest('hex')));
  });
}

// ---- child process -----------------------------------------------------------
function childMain() {
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) {}
  const clean = require('./pc-clean');
  let tree = null;
  const running = new Map(); // kind → { cancel() }; a scan and a clean-up check may overlap
  const send = (m) => { if (process.connected) process.send(m); };
  const progress = (kind) => (p) => send({ event: 'progress', kind, ...p });
  const job = async (kind, fn) => {
    if (running.has(kind)) throw new Error('Already working on that.');
    const ctl = { cancelled: false, cancel() { ctl.cancelled = true; } };
    running.set(kind, ctl);
    try { return await fn(ctl); } finally { running.delete(kind); }
  };
  const need = () => { if (!tree) throw new Error('Scan the drive first.'); return tree; };

  // Remembered folder sizes: compared with the newest scan that is at least 20 hours old.
  function compare(file) {
    let snaps = [];
    try { snaps = JSON.parse(fs.readFileSync(file, 'utf8')).snaps || []; } catch (_) {}
    const old = [...snaps].reverse().find(s => tree.at - s.at > 20 * 3600000) || snaps[0];
    tree.since = old ? old.at : 0;
    tree.old = old ? old.map : null;
    const last = snaps[snaps.length - 1];
    if (last && snaps.length > 1 && tree.at - last.at < 20 * 3600000) snaps.pop();
    snaps.push({ at: tree.at, map: tree.snapshot() });
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify({ snaps: snaps.slice(-4) }));
      fs.renameSync(file + '.tmp', file);
    } catch (_) { /* only the "what grew" list depends on it */ }
  }
  const summary = () => ({ root: tree.root, at: tree.at, checked: tree.checked || tree.at, rev: tree.rev, ms: tree.ms, dirs: tree.n, files: tree.files[0], bytes: tree.total[0], hidden: tree.hidden, denied: tree.denied, since: tree.since || 0 });
  let checking = null; // one re-check at a time; a second window gets the same answer

  const ops = {
    scan: (a) => job('scan', async (ctl) => {
      const t = await scan(a.root, { ntfs: a.ntfs, used: a.used, onProgress: progress('scan'), handle: ctl });
      if (!t) return { cancelled: true }; // the last scan stays
      tree = t;
      if (a.snapFile) compare(a.snapFile);
      return summary();
    }),
    state: () => (tree ? summary() : null),
    view: (a) => need().view(a.id),
    refresh: (a) => {
      if (!tree) return null; // dropped from memory after a while: the screen scans again
      if (!checking) {
        const t = tree, drive = (a.drives || []).find(d => d.root === t.root);
        checking = refresh(t, { used: drive ? drive.used : 0, all: a.all }).then(r => ({ ...r, ...(t === tree ? summary() : {}) })).finally(() => { checking = null; });
      }
      return checking;
    },
    largest: (a) => {
      for (;;) { // the list only shows files that are there right now
        const r = need().largest(a), missing = r.rows.filter(f => !fs.existsSync(f.path));
        if (!missing.length) return r;
        for (const f of missing) tree.remove(f.id);
      }
    },
    alive: (a) => a.ids.filter(id => { const f = need().find(id); if (f && !fs.existsSync(f.path)) { tree.remove(id); return false; } return !!f; }),
    kinds: () => need().kinds(),
    grown: () => ({ since: need().since || 0, rows: tree.old ? tree.growth(tree.old) : [] }),
    find: (a) => a.ids.map(id => need().find(id)).filter(Boolean),
    removed: (a) => { for (const id of a.ids) need().remove(id); return summary(); },
    duplicates: () => job('dups', async (ctl) => (await duplicates(need(), { onProgress: progress('dups'), ctl })) || { cancelled: true }),
    cleanSizes: () => job('sizes', (ctl) => cleanSizes(ctl)),
    games: () => job('games', (ctl) => require('./pc-games').games(measure, ctl)),
    gamesKey: () => require('./pc-games').key(),
    clean: (a) => job('clean', async (ctl) => {
      const results = [];
      for (const id of a.ids) {
        if (ctl.cancelled) break;
        const t = clean.TARGETS.find(x => x.id === id);
        const before = results.reduce((s, r) => s + (r.freed || 0), 0);
        ctl.progress = (r) => send({ event: 'progress', kind: 'clean', label: t ? t.name : id, freed: before + r.freed, files: r.files });
        ctl.progress({ freed: 0, files: 0 });
        results.push(await clean.cleanTarget(id, ctl));
      }
      return results;
    }),
    cancel: (a) => { const r = running.get(a.kind); if (r) r.cancel(); return true; },
  };
  process.on('message', async ({ id, op, args }) => {
    try { if (!ops[op]) throw new Error('Unknown request ' + op); send({ id, result: await ops[op](args || {}) }); } catch (e) { send({ id, error: e.message || String(e) }); }
  });
  process.on('disconnect', () => process.exit(0)); // EngOrg went away
}

if (!isMainThread && workerData && workerData.ctl) workerMain();
else if (process.send && require.main === module) childMain();

module.exports = { scan, refresh, measure, cleanSizes, duplicates, kindOf, Tree, _test: { makeLister } };
