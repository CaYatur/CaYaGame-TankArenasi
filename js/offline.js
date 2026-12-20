/*
 * SDK bulunamazsa (dosya doğrudan açıldıysa ya da sdk/v1 klasörü yoksa) oyunun tek başına açılabilmesi için
 * küçük bir yedek. Yalnız tek oyunculu; kayıtlar tarayıcıda tutulur. game.cayadev.com'da hiç kullanılmaz.
 */
(function (root) {
  'use strict';
  if (root.CaYaGame) return;
  var listeners = {};
  var on = function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return function () { listeners[ev] = (listeners[ev] || []).filter(function (f) { return f !== fn; }); }; };
  var emit = function (ev, d) { (listeners[ev] || []).slice().forEach(function (f) { try { f(d); } catch (e) { console.error(e); } }); };
  var ls = { get: function (k) { try { return JSON.parse(root.localStorage.getItem('tank-arena:' + k)); } catch (e) { return null; } }, set: function (k, v) { try { root.localStorage.setItem('tank-arena:' + k, JSON.stringify(v)); } catch (e) { /* */ } } };
  var langs = { supported: ['en'], def: 'en' }; var lang = 'en'; var messages = {};
  var flatten = function (o, p, out) { out = out || {}; Object.keys(o || {}).forEach(function (k) { var key = p ? p + '.' + k : k; if (typeof o[k] === 'string') out[key] = o[k]; else if (o[k] && typeof o[k] === 'object') flatten(o[k], key, out); }); return out; };
  var format = function (msg, vars) {
    return String(msg).replace(/\{(\w+)(?:, plural, ([^{}]*(?:\{[^{}]*\}[^{}]*)*))?\}/g, function (m, name, plural) {
      var v = vars ? vars[name] : undefined;
      if (plural) {
        var opts = {}; plural.replace(/(=?\w+)\s*\{([^{}]*)\}/g, function (x, k, txt) { opts[k] = txt; });
        var pick = opts['=' + v] !== undefined ? opts['=' + v] : (v === 1 && opts.one !== undefined ? opts.one : opts.other);
        return String(pick || '').replace(/#/g, String(v));
      }
      return v === undefined ? m : String(v);
    });
  };
  var files = null;
  var load = function (l) { if (!files || messages[l]) return Promise.resolve(); return fetch(files.replace('{lang}', l)).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { messages[l] = flatten(j); }).catch(function () { messages[l] = {}; }); };
  var player = { id: 'offline', name: ls.get('name'), avatar: null, guest: true, signedIn: false };
  var api = {
    version: 'offline', env: 'offline', isReady: false,
    on: on, off: function () {},
    init: function (o) {
      var conf = (o && o.languages) || { default: 'en', supported: ['en'] };
      langs = { supported: conf.supported, def: conf.default }; files = conf.files || null;
      var want = [];
      try { var q = new URLSearchParams(location.search).get('lang'); if (q) want.push(q); } catch (e) { /* */ }
      want.push(ls.get('lang')); want = want.concat(navigator.languages || [navigator.language]);
      lang = null;
      want.forEach(function (w) { if (!lang && w) { var b = String(w).toLowerCase().split('-')[0]; if (langs.supported.indexOf(b) >= 0) lang = b; } });
      lang = lang || (langs.supported.indexOf('en') >= 0 ? 'en' : langs.def);
      return Promise.all([load(lang), load('en'), load(langs.def)]).then(function () { api.isReady = true; document.documentElement.lang = lang; api.i18n.apply(); return {}; });
    },
    ready: function () { return Promise.resolve(true); },
    t: function (k, v) { return api.i18n.t(k, v); },
    i18n: {
      get lang() { return lang; }, get languages() { return langs.supported.slice(); },
      name: function (l) { try { return new Intl.DisplayNames([l], { type: 'language' }).of(l); } catch (e) { return l; } },
      t: function (k, v) { var chain = [lang, 'en', langs.def]; for (var i = 0; i < chain.length; i++) { var m = messages[chain[i]]; if (m && typeof m[k] === 'string') return format(m[k], v); } return k; },
      number: function (n) { try { return new Intl.NumberFormat(lang).format(n); } catch (e) { return String(n); } },
      set: function (l) { lang = l; ls.set('lang', l); return load(l).then(function () { document.documentElement.lang = l; api.i18n.apply(); emit('lang', l); return l; }); },
      apply: function (rootEl) {
        var r = rootEl || document;
        Array.prototype.forEach.call(r.querySelectorAll('[data-i18n]'), function (el) { el.textContent = api.i18n.t(el.getAttribute('data-i18n')); });
        Array.prototype.forEach.call(r.querySelectorAll('[data-i18n-attr]'), function (el) { el.getAttribute('data-i18n-attr').split(';').forEach(function (p) { var x = p.split(':'); if (x.length === 2) el.setAttribute(x[0].trim(), api.i18n.t(x[1].trim())); }); });
      },
    },
    player: {
      get id() { return player.id; }, get name() { return player.name; }, get avatar() { return null; }, get guest() { return true; }, get signedIn() { return false; },
      avatarOr: function (f) { return f; },
      setName: function (n) { n = String(n || '').trim().slice(0, 24); if (n.length < 2) return Promise.reject(new Error('BAD_NAME')); player.name = n; ls.set('name', n); emit('player', player); return Promise.resolve(player); },
    },
    storage: { get: function (k, f) { var v = ls.get('s:' + k); return v === null ? f : v; }, set: function (k, v) { ls.set('s:' + k, v); return Promise.resolve(true); }, remove: function () { return Promise.resolve(true); }, keys: function () { return []; }, clear: function () { return Promise.resolve(true); } },
    save: { load: function (s) { return Promise.resolve({ data: ls.get('save:' + s), local: true }); }, store: function (s, d) { ls.set('save:' + s, d); return Promise.resolve({ ok: true }); }, list: function () { return Promise.resolve({ slots: [] }); }, remove: function () { return Promise.resolve({ ok: true }); } },
    scores: { submit: function (b, s) { var best = ls.get('score:' + b); var imp = best === null || s > best; if (imp) ls.set('score:' + b, s); return Promise.resolve({ improved: imp, best: imp ? s : best, rank: null, local: true }); }, top: function () { return Promise.resolve({ top: [], me: null, local: true }); } },
    achievements: { unlock: function (id) { var a = ls.get('ach') || {}; var isNew = !a[id]; a[id] = Date.now(); ls.set('ach', a); return Promise.resolve({ ok: true, new: isNew }); }, list: function () { var a = ls.get('ach') || {}; return Promise.resolve({ unlocked: Object.keys(a).map(function (k) { return { id: k, at: a[k] }; }) }); } },
    ui: { signIn: function () { return Promise.resolve(false); }, toast: function () { return Promise.resolve(true); }, fullscreen: function () { return Promise.resolve(true); }, lobby: function () { return Promise.reject(Object.assign(new Error('OFFLINE'), { code: 'OFFLINE' })); } },
    rooms: {
      inRoom: false, isHost: false, players: [], state: {}, me: 'offline',
      openLobby: function () { return Promise.reject(Object.assign(new Error('OFFLINE'), { code: 'OFFLINE' })); },
      quickJoin: function () { return Promise.reject(Object.assign(new Error('OFFLINE'), { code: 'OFFLINE' })); },
      leave: function () { return Promise.resolve(true); },
      report: function () { return Promise.reject(Object.assign(new Error('OFFLINE'), { code: 'OFFLINE' })); },
    },
  };
  root.CaYaGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
