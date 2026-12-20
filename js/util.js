/* Tank Arenası: ortak yardımcılar (tarayıcıda ve Node testlerinde aynı dosya). */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});

  var TAU = Math.PI * 2;

  /** Tohumlu rastgele sayı üreteci (mulberry32). Simülasyon testlerde tekrarlanabilir olsun diye. */
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    var f = function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = function (a, b) { return a + (b - a) * f(); };
    f.int = function (a, b) { return a + Math.floor(f() * (b - a + 1)); };
    f.pick = function (arr) { return arr[Math.floor(f() * arr.length)]; };
    f.state = function () { return s; };
    f.setState = function (v) { s = v >>> 0; };
    return f;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  /** Açıyı -PI..PI aralığına getirir. */
  function wrap(a) { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; }
  function angDiff(a, b) { return wrap(b - a); }
  function lerpAng(a, b, t) { return a + angDiff(a, b) * t; }
  /** a açısını b'ye en çok `max` kadar döndürür. */
  function turnTo(a, b, max) { var d = angDiff(a, b); if (Math.abs(d) <= max) return b; return wrap(a + (d > 0 ? max : -max)); }
  function dist2(ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; }
  function dist(ax, ay, bx, by) { return Math.sqrt(dist2(ax, ay, bx, by)); }
  function round(v, p) { var m = Math.pow(10, p || 0); return Math.round(v * m) / m; }
  function len(x, y) { return Math.sqrt(x * x + y * y); }

  /** Daire ile eksene hizalı kutu çakışıyor mu? */
  function circleRect(cx, cy, r, rx, ry, rw, rh) {
    var nx = clamp(cx, rx, rx + rw), ny = clamp(cy, ry, ry + rh);
    return dist2(cx, cy, nx, ny) < r * r;
  }

  TA.U = {
    TAU: TAU, rng: rng, clamp: clamp, lerp: lerp, wrap: wrap, angDiff: angDiff, lerpAng: lerpAng, turnTo: turnTo,
    dist: dist, dist2: dist2, round: round, len: len, circleRect: circleRect,
  };
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);
