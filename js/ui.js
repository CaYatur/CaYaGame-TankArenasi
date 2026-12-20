/* Tank Arenası: küçük DOM yardımcıları ve menü önizlemeleri. */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});
  var D = TA.D, T = TA.D.T;

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') e.textContent = v;
      else if (k === 'class') e.className = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }

  /** Harita küçük resmi: karolar renkli kareler. */
  function drawMapThumb(canvas, mapId) {
    var m = D.buildMap(mapId); var th = TA.Renderer.THEMES[m.theme];
    var dpr = Math.min(2, root.devicePixelRatio || 1);
    var w = canvas.clientWidth || 150, h = Math.round(w * m.h / m.w);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    var g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var s = w / m.w;
    g.fillStyle = th.floor; g.fillRect(0, 0, w, h);
    for (var y = 0; y < m.h; y++) for (var x = 0; x < m.w; x++) {
      var t = m.tiles[y * m.w + x]; var c = null;
      if (t === T.STEEL) c = th.steelTop; else if (t === T.BRICK) c = th.brickTop; else if (t === T.CRATE) c = '#8a5a2f';
      else if (t === T.WATER) c = '#0e4a63'; else if (t === T.BUSH) c = '#166534';
      if (c) { g.fillStyle = c; g.fillRect(x * s, y * s, s + 0.4, s + 0.4); }
    }
    m.spawns[0].forEach(function (p) { g.fillStyle = D.COLORS.team[0]; g.fillRect(p.x / 40 * s - s * 0.35, p.y / 40 * s - s * 0.35, s * 0.7, s * 0.7); });
    m.spawns[1].forEach(function (p) { g.fillStyle = D.COLORS.team[1]; g.fillRect(p.x / 40 * s - s * 0.35, p.y / 40 * s - s * 0.35, s * 0.7, s * 0.7); });
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
    g.beginPath(); g.arc(m.zone.x / 40 * s, m.zone.y / 40 * s, m.zone.r / 40 * s, 0, Math.PI * 2); g.stroke();
  }

  /** Sınıf değerleri 0..1 çubuklar için (en iyi sınıfa göre). */
  function classBars(id) {
    var C = D.CLASSES[id]; var all = D.CLASS_IDS.map(function (k) { return D.CLASSES[k]; });
    var max = function (f) { return Math.max.apply(null, all.map(f)); };
    var dps = function (c) { return c.damage / c.fire; };
    return {
      armor: C.hp / max(function (c) { return c.hp; }),
      speed: C.speed / max(function (c) { return c.speed; }),
      power: dps(C) / max(dps),
      bounce: (C.bounces + 1) / max(function (c) { return c.bounces + 1; }),
    };
  }

  TA.UI = { $: $, el: el, clear: clear, drawMapThumb: drawMapThumb, classBars: classBars };
})(typeof window !== 'undefined' ? window : globalThis);
