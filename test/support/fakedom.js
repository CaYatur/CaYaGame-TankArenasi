'use strict';
/*
 * Testler için çok küçük bir sahte tarayıcı: index.html'i ayrıştırır, oyunun kullandığı DOM, canvas,
 * olay, zamanlayıcı ve depolama arayüzlerini taklit eder. Görüntü üretmez; amaç oyunun kodunun
 * gerçek sayfa akışında hatasız çalıştığını görmek.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const VOID = new Set(['meta', 'link', 'img', 'input', 'br', 'hr', 'source']);

function makeCtx2d() {
  const grad = { addColorStop() {} };
  const target = {
    canvas: null, globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1,
    font: '', textAlign: 'left', textBaseline: 'alphabetic', lineCap: 'butt', lineDashOffset: 0,
    createLinearGradient: () => grad, createRadialGradient: () => grad, createPattern: () => ({}),
    measureText: (t) => ({ width: String(t).length * 6 }), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    calls: 0,
  };
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      return function () { t.calls++; for (const a of arguments) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error('NaN/Infinity passed to ctx.' + String(k)); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

class ClassList {
  constructor(el) { this.el = el; }
  _get() { return (this.el.attrs.class || '').split(/\s+/).filter(Boolean); }
  _set(a) { this.el.attrs.class = a.join(' '); }
  add(...c) { const a = this._get(); c.forEach((x) => { if (!a.includes(x)) a.push(x); }); this._set(a); }
  remove(...c) { this._set(this._get().filter((x) => !c.includes(x))); }
  contains(c) { return this._get().includes(c); }
  toggle(c, on) { const has = this.contains(c); const want = on === undefined ? !has : Boolean(on); if (want) this.add(c); else this.remove(c); return want; }
}

class Node0 {
  constructor(doc) { this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
  insertBefore(c, ref) { if (!ref) return this.appendChild(c); if (c.parentNode) c.parentNode.removeChild(c); const i = this.childNodes.indexOf(ref); c.parentNode = this; this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, c); return c; }
}

class Text extends Node0 {
  constructor(doc, text) { super(doc); this.nodeType = 3; this.data = text; }
  get textContent() { return this.data; }
}

class Element extends Node0 {
  constructor(doc, tag) {
    super(doc); this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = {}; this.listeners = {};
    this.style = {}; this.classList = new ClassList(this); this.value = ''; this.checked = false; this.disabled = false;
    this.width = 300; this.height = 150; this._ctx = null;
  }
  get id() { return this.attrs.id || ''; }
  get className() { return this.attrs.class || ''; }
  set className(v) { this.attrs.class = v; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get hidden() { return 'hidden' in this.attrs; }
  set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get dataset() {
    const el = this;
    return new Proxy({}, {
      get: (t, k) => el.attrs['data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())],
      set: (t, k, v) => { el.attrs['data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())] = String(v); return true; },
    });
  }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; if (v !== '' && v != null) this.appendChild(new Text(this.ownerDocument, String(v))); }
  get clientWidth() { return this.tagName === 'CANVAS' ? 120 : 300; }
  get clientHeight() { return this.tagName === 'CANVAS' ? 90 : 200; }
  get offsetWidth() { return 300; }
  get offsetParent() { let n = this; while (n && n.nodeType === 1) { if (n.hidden) return null; n = n.parentNode; } return this.ownerDocument.body; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); if (k === 'disabled') this.disabled = true; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((f) => f !== fn); }
  dispatch(ev, props) {
    const e = Object.assign({ type: ev, target: this, preventDefault() {}, stopPropagation() { this._stop = true; }, button: 0, changedTouches: [] }, props || {});
    let n = this;
    while (n && !e._stop) { (n.listeners && n.listeners[ev] || []).slice().forEach((f) => f.call(n, e)); n = n.parentNode; }
    if (!e._stop) (this.ownerDocument.listeners[ev] || []).slice().forEach((f) => f(e));
    return e;
  }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() { this.ownerDocument.activeElement = this; }
  matches(sel) { return matchSimple(this, sel); }
  closest(sel) { let n = this; while (n && n.nodeType === 1) { if (matchSimple(n, sel)) return n; n = n.parentNode; } return null; }
  querySelectorAll(sel) { const out = []; const walk = (n) => n.children.forEach((c) => { if (sel.split(',').some((s) => matchSimple(c, s.trim()))) out.push(c); walk(c); }); walk(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 }; }
  getContext() { if (!this._ctx) { this._ctx = makeCtx2d(); this._ctx.canvas = this; } return this._ctx; }
  get offsetHeight() { return 100; }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
}

function matchSimple(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  const m = sel.match(/^([a-z0-9]*)((?:[.#][\w-]+)*)((?:\[[^\]]+\])*)$/i);
  if (!m) return false;
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  const parts = m[2].match(/[.#][\w-]+/g) || [];
  for (const p of parts) {
    if (p[0] === '#' && el.id !== p.slice(1)) return false;
    if (p[0] === '.' && !el.classList.contains(p.slice(1))) return false;
  }
  const attrs = m[3].match(/\[[^\]]+\]/g) || [];
  for (const a of attrs) {
    const am = a.slice(1, -1).match(/^([\w-]+)(?:="?([^"]*)"?)?$/);
    if (!am || !(am[1] in el.attrs)) return false;
    if (am[2] !== undefined && el.attrs[am[1]] !== am[2]) return false;
  }
  return true;
}

function parseHTML(doc, html) {
  const root = doc.documentElement;
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|([^<]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[1]) { const tag = m[1].toUpperCase(); for (let i = stack.length - 1; i > 0; i--) if (stack[i].tagName === tag) { stack.length = i; break; } }
    else if (m[2]) {
      const tag = m[2].toLowerCase();
      if (tag === 'html') { parseAttrs(root, m[3]); continue; }
      const el = tag === 'head' ? doc.head : tag === 'body' ? doc.body : doc.createElement(tag);
      parseAttrs(el, m[3]);
      if (tag !== 'head' && tag !== 'body') top.appendChild(el);
      if (tag === 'script' || tag === 'style') { const end = html.indexOf('</' + tag, re.lastIndex); re.lastIndex = html.indexOf('>', end) + 1; continue; }
      if (!VOID.has(tag)) stack.push(el);
    } else if (m[4] && m[4].trim()) top.appendChild(new Text(doc, m[4]));
  }
}
function parseAttrs(el, s) {
  const re = /([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g; let m;
  while ((m = re.exec(s || ''))) { const v = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : ''; el.setAttribute(m[1], v); if (m[1] === 'checked') el.checked = true; if (m[1] === 'disabled') el.disabled = true; }
  if (el.tagName === 'OPTION' && 'value' in el.attrs) el.value = el.attrs.value;
}

class Document {
  constructor() {
    this.listeners = {}; this.activeElement = null;
    this.documentElement = new Element(this, 'html');
    this.head = new Element(this, 'head'); this.body = new Element(this, 'body');
    this.documentElement.appendChild(this.head); this.documentElement.appendChild(this.body);
  }
  createElement(tag) {
    const el = new Element(this, tag);
    if (tag === 'select') {
      Object.defineProperty(el, 'value', {
        get() { if (el._v !== undefined && el.children.some((o) => o.value === el._v)) return el._v; const sel = el.children.find((o) => 'selected' in o.attrs) || el.children[0]; return sel ? sel.value : ''; },
        set(v) { el._v = String(v); },
      });
    }
    return el;
  }
  createTextNode(t) { return new Text(this, t); }
  getElementById(id) { return this.documentElement.querySelectorAll('#' + id)[0] || null; }
  querySelectorAll(s) { return this.documentElement.querySelectorAll(s); }
  querySelector(s) { return this.documentElement.querySelector(s); }
  addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
  removeEventListener() {}
  contains(n) { while (n) { if (n === this.documentElement) return true; n = n.parentNode; } return false; }
}

function makeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] || null, get length() { return m.size; } };
}

/**
 * Oyunu sahte bir pencerede yükler. opts.sdk: SDK dosyasının yolu (yoksa offline.js çalışır).
 * Dönen nesne: { window, document, frame(ms), errors, click(id), $ }
 */
function loadGame(rootDir, opts = {}) {
  const document = new Document();
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  parseHTML(document, html);
  // select öğeleri ayrıştırma sırasında createElement ile kuruldu; sahte value çalışır.
  const errors = [];
  const rafs = [];
  const channels = [];
  class TrackedChannel extends BroadcastChannel { constructor(n) { super(n); channels.push(this); } }
  const timers = new Set();
  const win = {
    document, navigator: { languages: [opts.lang || 'tr-TR'], language: opts.lang || 'tr-TR', clipboard: { writeText: () => Promise.resolve() }, getGamepads: () => [] },
    location: { search: opts.search || '', href: 'http://localhost/', origin: 'http://localhost' },
    localStorage: makeStorage(), sessionStorage: makeStorage(),
    devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720,
    performance: { now: () => clock },
    requestAnimationFrame: (fn) => { rafs.push(fn); return rafs.length; },
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: Boolean(opts.reducedMotion), addEventListener() {} }),
    addEventListener: (ev, fn) => { (win._l[ev] = win._l[ev] || []).push(fn); },
    removeEventListener: () => {},
    _l: {},
    setTimeout: (fn, ms) => { const h = setTimeout(() => { timers.delete(h); try { fn(); } catch (e) { errors.push(e); } }, ms); timers.add(h); return h; },
    clearTimeout: (h) => { clearTimeout(h); timers.delete(h); },
    setInterval: (fn, ms) => { const h = setInterval(() => { try { fn(); } catch (e) { errors.push(e); } }, ms); timers.add(h); return h; },
    clearInterval: (h) => { clearInterval(h); timers.delete(h); },
    console: opts.quiet ? { log() {}, info() {}, warn() {}, error: (...a) => errors.push(new Error(a.join(' '))) } : console,
    fetch: (u) => {
      const p = path.join(rootDir, String(u).replace(/^\.?\//, ''));
      if (!fs.existsSync(p)) return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
      return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(fs.readFileSync(p, 'utf8'))) });
    },
    URLSearchParams, Intl, Promise, Math, JSON, Date, Object, Array, Number, String, Boolean, Error, Map, Set, Symbol, Proxy, Reflect,
    Uint8Array, Int8Array, Int32Array, Float32Array, Uint8ClampedArray,
    BroadcastChannel: opts.broadcast === false ? undefined : TrackedChannel,
    AudioContext: undefined,
  };
  let clock = 1000;
  win.window = win; win.self = win; win.globalThis = win; win.parent = win; win.top = win;
  const ctx = vm.createContext(win);
  const scripts = [];
  document.documentElement.querySelectorAll('script').forEach((s) => scripts.push(s.getAttribute('src')));
  for (const src of scripts) {
    if (!src) continue;
    let file;
    if (src === '/sdk/v1/cayagame.js') { if (!opts.sdk) continue; file = opts.sdk; }
    else file = path.join(rootDir, src);
    try { vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file }); } catch (e) { errors.push(e); }
  }
  process.on('unhandledRejection', (e) => errors.push(e));
  return {
    window: win, document, errors,
    $: (id) => document.getElementById(id),
    click(id) { const el = document.getElementById(id); if (!el) throw new Error('no #' + id); el.click(); },
    /** n kare ilerletir (her biri ms milisaniye). */
    frame(n = 1, ms = 16.7) {
      for (let i = 0; i < n; i++) {
        clock += ms;
        const fns = rafs.splice(0, rafs.length);
        fns.forEach((f) => { try { f(clock); } catch (e) { errors.push(e); } });
      }
    },
    key(code, down = true) { const ls = document.listeners[down ? 'keydown' : 'keyup'] || []; ls.forEach((f) => f({ code, target: document.body, preventDefault() {} })); },
    mouse(type, x, y, button = 0) { document.getElementById('game').dispatch(type, { clientX: x, clientY: y, button }); if (type === 'mouseup') (win._l.mouseup || []).forEach((f) => f({ button })); },
    dispose() { timers.forEach((h) => { clearTimeout(h); clearInterval(h); }); timers.clear(); channels.forEach((c) => { try { c.close(); } catch (e) { /* */ } }); },
  };
}

module.exports = { loadGame, makeCtx2d };
