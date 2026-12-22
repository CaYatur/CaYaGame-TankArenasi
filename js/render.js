/*
 * Tank Arenası: canvas çizimi. Her şey kodla çizilir (dış görsel yok).
 * Katmanlar: harita (önceden çizilmiş, kırılan karo yeniden çizilir) → iz ve yanık lekeleri →
 * su, bölge, güçlendirici, mayın → tanklar → mermiler (ışıma) → çalılar → parçacıklar → etiketler.
 */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});
  var U = TA.U, D = TA.D;
  var TILE = D.TILE, T = D.T;

  var THEMES = {
    foundry: { floor: '#121826', floor2: '#151c2c', seam: '#1b2335', steel: '#2a3550', steelTop: '#3a4868', steelEdge: '#4b5b80', brick: '#8f3a2c', brickTop: '#b04a36', mortar: '#3b1d18', accent: '#dc2626' },
    canyon: { floor: '#1b1512', floor2: '#201916', seam: '#2a201b', steel: '#4a3328', steelTop: '#5e4233', steelEdge: '#7a5642', brick: '#9a4a2a', brickTop: '#ba5f38', mortar: '#3e2216', accent: '#f97316' },
    harbor: { floor: '#0f1a1f', floor2: '#122028', seam: '#18303a', steel: '#26404c', steelTop: '#335463', steelEdge: '#45707f', brick: '#7c3b33', brickTop: '#9c4b40', mortar: '#2f1915', accent: '#22d3ee' },
    mirror: { floor: '#101322', floor2: '#13172a', seam: '#1c2140', steel: '#2b2f55', steelTop: '#3b4175', steelEdge: '#5a62a8', brick: '#6b3a6e', brickTop: '#8a4a8e', mortar: '#2a172c', accent: '#a78bfa' },
  };

  var PU_COLORS = { repair: '#34d399', speed: '#fbbf24', rapid: '#f97316', spread: '#c084fc', bounce: '#22d3ee', shield: '#60a5fa', heavy: '#ef4444' };

  function makeCanvas(w, h) {
    if (typeof document !== 'undefined') { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return TA.makeCanvas ? TA.makeCanvas(w, h) : null;
  }

  // Işıma sprite'ı (renk başına bir kez çizilir)
  var glowCache = {};
  function glow(color) {
    if (glowCache[color]) return glowCache[color];
    var c = makeCanvas(64, 64); var g = c.getContext('2d');
    var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, color); gr.addColorStop(0.35, color + '88'); gr.addColorStop(1, color + '00');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    glowCache[color] = c; return c;
  }

  function hexToRgb(h) { var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function shade(h, k) {
    var c = hexToRgb(h);
    var f = function (v) { return Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k); };
    return 'rgb(' + f(c[0]) + ',' + f(c[1]) + ',' + f(c[2]) + ')';
  }
  /** Karo konumundan sabit rastgele sayı (desenler her çizimde aynı olsun). */
  function hash(x, y, s) { var h = (x * 374761393 + y * 668265263 + (s || 0) * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

  function Renderer(canvas, opts) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.opts = Object.assign({ shake: 0.7, reduced: false, aimGuide: true, quality: 'high' }, opts || {});
    this.w = 0; this.h = 0; this.dpr = 1;
    this.world = null; this.mapLayer = null; this.decal = null;
    this.particles = []; this.texts = [];
    this.trauma = 0; this.flash = 0; this.hurt = 0; this.time = 0;
    this.cam = { x: 0, y: 0, s: 1, ox: 0, oy: 0 };
    this.decalFade = 0;
  }
  var R = Renderer.prototype;

  R.resize = function (w, h, dpr) {
    this.dpr = Math.min(dpr || 1, 2); this.w = w; this.h = h;
    this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
  };

  R.setWorld = function (world) {
    this.world = world;
    this.theme = THEMES[world.map.theme] || THEMES.foundry;
    this.mapLayer = makeCanvas(world.map.width, world.map.height);
    this.decal = makeCanvas(world.map.width, world.map.height);
    this.particles = []; this.texts = [];
    this.drawMap();
    world.dirtyTiles = [];
  };

  // ------------------------------------------------------------------ harita katmanı
  R.drawMap = function () {
    var w = this.world, g = this.mapLayer.getContext('2d');
    g.clearRect(0, 0, w.map.width, w.map.height);
    for (var y = 0; y < w.map.h; y++) for (var x = 0; x < w.map.w; x++) this.drawFloor(g, x, y);
    for (y = 0; y < w.map.h; y++) for (x = 0; x < w.map.w; x++) this.drawTile(g, x, y);
  };

  /** Kırılan karonun çevresini yeniden çizer (komşu gölgeler de güncellensin). */
  R.redrawAround = function (i) {
    var w = this.world, g = this.mapLayer.getContext('2d');
    var cx = i % w.map.w, cy = Math.floor(i / w.map.w);
    g.save();
    g.beginPath(); g.rect((cx - 1) * TILE, (cy - 1) * TILE, TILE * 3, TILE * 3); g.clip();
    g.clearRect((cx - 1) * TILE, (cy - 1) * TILE, TILE * 3, TILE * 3);
    for (var y = cy - 2; y <= cy + 2; y++) for (var x = cx - 2; x <= cx + 2; x++) if (x >= 0 && y >= 0 && x < w.map.w && y < w.map.h) this.drawFloor(g, x, y);
    for (y = cy - 2; y <= cy + 2; y++) for (x = cx - 2; x <= cx + 2; x++) if (x >= 0 && y >= 0 && x < w.map.w && y < w.map.h) this.drawTile(g, x, y);
    g.restore();
  };

  R.tileType = function (x, y) {
    var w = this.world;
    if (x < 0 || y < 0 || x >= w.map.w || y >= w.map.h) return T.STEEL;
    return w.tiles[y * w.map.w + x];
  };

  R.drawFloor = function (g, x, y) {
    var th = this.theme; var px = x * TILE, py = y * TILE;
    g.fillStyle = (x + y) % 2 ? th.floor : th.floor2;
    g.fillRect(px, py, TILE, TILE);
    // Zemin plakası: ince ek yerleri ve perçinler
    g.strokeStyle = th.seam; g.lineWidth = 1;
    g.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
    var r = hash(x, y, 1);
    if (r < 0.18) { g.fillStyle = th.seam; g.fillRect(px + 6, py + 6, 2, 2); g.fillRect(px + TILE - 8, py + TILE - 8, 2, 2); }
    if (r > 0.86) { g.strokeStyle = 'rgba(255,255,255,0.035)'; g.beginPath(); g.moveTo(px + 8, py + 30); g.lineTo(px + 30, py + 10); g.stroke(); }
    var orig = this.world.map.tiles[y * this.world.map.w + x];
    if ((orig === T.BRICK || orig === T.CRATE) && this.tileType(x, y) === T.FLOOR) {
      // Kırılmış duvarın izi: moloz
      for (var k = 0; k < 6; k++) {
        var hx = hash(x, y, 10 + k), hy = hash(x, y, 20 + k);
        g.fillStyle = orig === T.CRATE ? 'rgba(120,80,40,0.45)' : 'rgba(150,70,50,0.4)';
        g.fillRect(px + 4 + hx * 30, py + 4 + hy * 30, 3 + hash(x, y, 30 + k) * 4, 2 + hash(x, y, 40 + k) * 3);
      }
    }
    // Duvar dibindeki yumuşak gölge
    var up = this.tileType(x, y - 1), left = this.tileType(x - 1, y);
    if (up === T.STEEL || up === T.BRICK || up === T.CRATE) { var gr = g.createLinearGradient(0, py, 0, py + 12); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py, TILE, 12); }
    if (left === T.STEEL || left === T.BRICK || left === T.CRATE) { var gl = g.createLinearGradient(px, 0, px + 8, 0); gl.addColorStop(0, 'rgba(0,0,0,0.3)'); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.fillRect(px, py, 8, TILE); }
  };

  R.drawTile = function (g, x, y) {
    var t = this.tileType(x, y), th = this.theme; var px = x * TILE, py = y * TILE;
    var hp = this.world.thp[y * this.world.map.w + x];
    if (t === T.STEEL) {
      // Çelik blok: yan yüz + üst yüz + kenar ışığı + perçin
      g.fillStyle = shade(th.steel, -0.35); g.fillRect(px, py + 4, TILE, TILE - 4);
      g.fillStyle = th.steel; g.fillRect(px + 1, py, TILE - 2, TILE - 7);
      var gr = g.createLinearGradient(px, py, px + TILE, py + TILE);
      gr.addColorStop(0, th.steelTop); gr.addColorStop(1, th.steel);
      g.fillStyle = gr; g.fillRect(px + 3, py + 2, TILE - 6, TILE - 11);
      g.strokeStyle = th.steelEdge; g.lineWidth = 1;
      g.beginPath(); g.moveTo(px + 3.5, py + TILE - 9.5); g.lineTo(px + 3.5, py + 2.5); g.lineTo(px + TILE - 3.5, py + 2.5); g.stroke();
      g.fillStyle = shade(th.steelEdge, 0.2);
      g.fillRect(px + 7, py + 6, 2, 2); g.fillRect(px + TILE - 9, py + 6, 2, 2); g.fillRect(px + 7, py + TILE - 15, 2, 2); g.fillRect(px + TILE - 9, py + TILE - 15, 2, 2);
      // Kırmızı ince şerit: sekme yapan duvar
      if (hash(x, y, 5) < 0.3) { g.fillStyle = th.accent + '55'; g.fillRect(px + 3, py + TILE - 10, TILE - 6, 1.5); }
    } else if (t === T.BRICK) {
      g.fillStyle = th.mortar; g.fillRect(px, py + 3, TILE, TILE - 3);
      var rows = 4, bh = (TILE - 8) / rows;
      for (var r = 0; r < rows; r++) {
        var off = r % 2 ? 0 : -10;
        for (var c = off; c < TILE; c += 20) {
          var bx = Math.max(px + 1, px + c + 1), bw = Math.min(px + c + 19, px + TILE - 1) - bx;
          if (bw <= 2) continue;
          var v = hash(x * 7 + c, y * 5 + r, 3);
          g.fillStyle = v < 0.5 ? th.brick : th.brickTop;
          g.fillRect(bx, py + 1 + r * bh, bw, bh - 1.5);
          g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(bx, py + 1 + r * bh, bw, 1.2);
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px, py + TILE - 7, TILE, 7);
      // Hasar çatlakları
      var max = D.TILE_HP[T.BRICK];
      if (hp < max) {
        g.strokeStyle = 'rgba(20,8,6,0.85)'; g.lineWidth = 1.6;
        var cracks = (max - hp) * 2;
        for (var k = 0; k < cracks; k++) {
          var sx = px + 6 + hash(x, y, 50 + k) * 28, sy = py + 4 + hash(x, y, 60 + k) * 24;
          g.beginPath(); g.moveTo(sx, sy);
          g.lineTo(sx + (hash(x, y, 70 + k) - 0.5) * 16, sy + 6 + hash(x, y, 80 + k) * 6);
          g.lineTo(sx + (hash(x, y, 90 + k) - 0.5) * 20, sy + 12 + hash(x, y, 95 + k) * 6);
          g.stroke();
        }
      }
    } else if (t === T.CRATE) {
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px + 5, py + 8, TILE - 6, TILE - 8);
      g.fillStyle = '#6b4423'; g.fillRect(px + 4, py + 4, TILE - 8, TILE - 10);
      g.fillStyle = '#8a5a2f'; g.fillRect(px + 6, py + 6, TILE - 12, TILE - 14);
      g.strokeStyle = '#4a2e16'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(px + 7, py + 7); g.lineTo(px + TILE - 7, py + TILE - 9); g.moveTo(px + TILE - 7, py + 7); g.lineTo(px + 7, py + TILE - 9); g.stroke();
      g.strokeStyle = '#a8743f'; g.lineWidth = 1.5; g.strokeRect(px + 5.5, py + 5.5, TILE - 11, TILE - 13);
    } else if (t === T.WATER) {
      g.fillStyle = '#08202e'; g.fillRect(px, py, TILE, TILE);
      var edge = function (tt) { return tt !== T.WATER; };
      g.fillStyle = 'rgba(120,200,230,0.14)';
      if (edge(this.tileType(x, y - 1))) g.fillRect(px, py, TILE, 3);
      if (edge(this.tileType(x, y + 1))) g.fillRect(px, py + TILE - 3, TILE, 3);
      if (edge(this.tileType(x - 1, y))) g.fillRect(px, py, 3, TILE);
      if (edge(this.tileType(x + 1, y))) g.fillRect(px + TILE - 3, py, 3, TILE);
    } else if (t === T.BUSH) {
      g.fillStyle = 'rgba(10,30,18,0.55)'; g.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    }
  };

  // ------------------------------------------------------------------ olaylar → efektler
  R.addShake = function (amount) { if (this.opts.reduced) return; this.trauma = Math.min(1, this.trauma + amount * this.opts.shake); };

  R.spawn = function (p) {
    var cap = this.opts.reduced ? 140 : this.opts.quality === 'low' ? 350 : 900;
    if (this.particles.length >= cap) this.particles.shift();
    p.age = 0; this.particles.push(p);
  };

  R.burst = function (x, y, n, o) {
    var rm = this.opts.reduced ? 0.35 : 1;
    n = Math.max(1, Math.round(n * rm));
    for (var i = 0; i < n; i++) {
      var a = (o.a !== undefined ? o.a + (Math.random() - 0.5) * (o.spread || U.TAU) : Math.random() * U.TAU);
      var sp = (o.speed || 120) * (0.35 + Math.random() * 0.9);
      this.spawn({ k: o.k || 'spark', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: (o.life || 0.4) * (0.6 + Math.random() * 0.7), size: (o.size || 2) * (0.6 + Math.random() * 0.8), color: o.color || '#fde68a', drag: o.drag || 4, rot: Math.random() * U.TAU, vr: (Math.random() - 0.5) * 12 });
    }
  };

  R.tankColor = function (t) {
    if (!t) return '#e8ecf3';
    if (t.team === 0 || t.team === 1) return D.COLORS.team[t.team];
    return D.COLORS.ffa[t.color % 8];
  };

  R.handleEvents = function (events, myId) {
    var w = this.world; if (!w) return;
    for (var i = 0; i < events.length; i++) {
      var e = events[i]; var t;
      switch (e.e) {
        case 'shot': {
          t = w.tankById(e.id);
          var heavy = e.c === 'bastion' || e.h;
          this.spawn({ k: 'muzzle', x: e.x, y: e.y, a: e.a, life: 0.08, size: heavy ? 22 : 14, color: '#fde68a' });
          this.burst(e.x, e.y, heavy ? 8 : 4, { a: e.a, spread: 0.7, speed: 160, life: 0.25, color: '#fcd34d', size: 1.6 });
          this.spawn({ k: 'smoke', x: e.x, y: e.y, vx: Math.cos(e.a) * 30, vy: Math.sin(e.a) * 30, life: 0.7, size: heavy ? 12 : 7, color: 'rgba(160,170,190,', drag: 2 });
          if (e.id === myId) this.addShake(heavy ? 0.16 : 0.06);
          void t;
          break;
        }
        case 'ric':
          this.burst(e.x, e.y, 7, { speed: 180, life: 0.22, color: '#e0f2fe', size: 1.4 });
          this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.18, size: 12, color: '#bae6fd' });
          break;
        case 'boom': {
          var s = e.s || 1;
          this.spawn({ k: 'flash', x: e.x, y: e.y, life: 0.12 + s * 0.04, size: 26 * s, color: '#fdba74' });
          this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.3 + s * 0.08, size: 26 * s, color: s >= 2 ? '#fb923c' : '#fde68a' });
          this.burst(e.x, e.y, 6 + s * 6, { speed: 140 + s * 60, life: 0.35, color: '#fbbf24', size: 1.8 });
          for (var k = 0; k < 2 + s * 2; k++) this.spawn({ k: 'smoke', x: e.x + (Math.random() - 0.5) * 10 * s, y: e.y + (Math.random() - 0.5) * 10 * s, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40, life: 0.9 + Math.random() * 0.6, size: 8 + s * 5, color: 'rgba(90,95,110,', drag: 1.5 });
          if (s >= 2) { this.scorch(e.x, e.y, 14 * s); this.addShake(0.12 * s); }
          break;
        }
        case 'break': {
          var col = e.k === T.CRATE ? '#a8743f' : this.theme.brickTop;
          this.burst(e.x, e.y, 16, { k: 'debris', speed: 190, life: 0.9, color: col, size: 4, drag: 3 });
          for (var j = 0; j < 4; j++) this.spawn({ k: 'smoke', x: e.x + (Math.random() - 0.5) * 30, y: e.y + (Math.random() - 0.5) * 30, vx: 0, vy: 0, life: 1.2, size: 14, color: 'rgba(110,100,95,', drag: 1 });
          this.addShake(0.08);
          break;
        }
        case 'chip':
          this.burst(e.x, e.y, 5, { k: 'debris', speed: 110, life: 0.5, color: e.k === T.CRATE ? '#a8743f' : this.theme.brickTop, size: 2.5 });
          break;
        case 'hit':
          t = w.tankById(e.id);
          this.burst(e.x, e.y, 6, { speed: 160, life: 0.25, color: '#fca5a5', size: 1.8 });
          this.texts.push({ x: e.x + (Math.random() - 0.5) * 14, y: e.y - 18, txt: '-' + e.d, life: 0.9, age: 0, color: e.id === myId ? '#fca5a5' : '#fde68a' });
          if (e.id === myId) { this.addShake(0.22); this.hurt = Math.min(1, this.hurt + 0.5); }
          break;
        case 'block':
          this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.25, size: 26, color: '#93c5fd' });
          break;
        case 'kill': {
          t = w.tankById(e.v);
          var tc = this.tankColor(t);
          this.spawn({ k: 'flash', x: e.x, y: e.y, life: 0.22, size: 70, color: '#fdba74' });
          this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.45, size: 60, color: '#fb923c' });
          this.burst(e.x, e.y, 26, { speed: 260, life: 0.6, color: '#fbbf24', size: 2.2 });
          this.burst(e.x, e.y, 12, { k: 'debris', speed: 220, life: 1.2, color: tc, size: 5, drag: 2.5 });
          for (var q = 0; q < 6; q++) this.spawn({ k: 'smoke', x: e.x + (Math.random() - 0.5) * 24, y: e.y + (Math.random() - 0.5) * 24, vx: (Math.random() - 0.5) * 50, vy: (Math.random() - 0.5) * 50, life: 1.4 + Math.random(), size: 16, color: 'rgba(60,62,72,', drag: 1.2 });
          this.scorch(e.x, e.y, 30);
          this.addShake(e.v === myId ? 0.6 : e.k === myId ? 0.3 : 0.18);
          if (e.v === myId) this.hurt = 1;
          break;
        }
        case 'pick':
          this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.4, size: 34, color: PU_COLORS[e.k] || '#fff' });
          this.burst(e.x, e.y, 14, { speed: 120, life: 0.5, color: PU_COLORS[e.k] || '#fff', size: 2 });
          break;
        case 'pu':
          this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.5, size: 24, color: PU_COLORS[e.k] || '#fff' });
          break;
        case 'clash':
          this.spawn({ k: 'flash', x: e.x, y: e.y, life: 0.1, size: 20, color: '#e0f2fe' });
          this.burst(e.x, e.y, 10, { speed: 200, life: 0.25, color: '#e0f2fe', size: 1.5 });
          break;
        case 'fizz':
          this.spawn({ k: 'smoke', x: e.x, y: e.y, vx: 0, vy: 0, life: 0.5, size: 6, color: 'rgba(150,150,160,', drag: 1 });
          break;
        case 'spawn':
          this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.6, size: 40, color: '#e8ecf3' });
          break;
        case 'ab':
          if (e.k === 'dash') this.burst(e.x, e.y, 10, { speed: 90, life: 0.4, color: '#e8ecf3', size: 2 });
          if (e.k === 'shield') this.spawn({ k: 'ring', x: e.x, y: e.y, life: 0.35, size: 34, color: '#93c5fd' });
          break;
      }
    }
  };

  R.scorch = function (x, y, r) {
    if (!this.decal) return;
    var g = this.decal.getContext('2d');
    var gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(0.6, 'rgba(10,8,8,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, U.TAU); g.fill();
  };

  R.treadMark = function (t, C) {
    if (!this.decal || this.opts.quality === 'low') return;
    var g = this.decal.getContext('2d');
    var off = C.radius * 0.7; var ca = Math.cos(t.ra), sa = Math.sin(t.ra);
    g.fillStyle = 'rgba(0,0,0,0.09)';
    for (var s = -1; s <= 1; s += 2) {
      var x = t.rx - sa * off * s, y = t.ry + ca * off * s;
      g.save(); g.translate(x, y); g.rotate(t.ra); g.fillRect(-2, -3, 4, 6); g.restore();
    }
  };

  // ------------------------------------------------------------------ kare
  R.camera = function (focus, area) {
    var w = this.world; var vw = this.w, vh = this.h;
    this.cam.ox = vw / 2; this.cam.oy = vh / 2;
    if (area) return this.areaCamera(focus, area);
    var fit = Math.min(vw / w.map.width, vh / w.map.height);
    var minS = Math.min(0.62, Math.max(0.42, Math.min(vw, vh) / 600));
    var s, cx, cy;
    if (fit >= minS) { s = fit; cx = w.map.width / 2; cy = w.map.height / 2; }
    else {
      s = minS;
      var fx = focus ? focus.x : w.map.width / 2, fy = focus ? focus.y : w.map.height / 2;
      var hw = vw / 2 / s, hh = vh / 2 / s;
      cx = U.clamp(fx, Math.min(hw, w.map.width / 2), Math.max(w.map.width - hw, w.map.width / 2));
      cy = U.clamp(fy, Math.min(hh, w.map.height / 2), Math.max(w.map.height - hh, w.map.height / 2));
      // Yumuşak takip
      if (this.cam.s === s) { cx = U.lerp(this.cam.x, cx, 0.15); cy = U.lerp(this.cam.y, cy, 0.15); }
    }
    this.cam.x = cx; this.cam.y = cy; this.cam.s = s;
    return this.cam;
  };

  /** Menü sahnesi: haritanın bir parçası verilen alanı boşluksuz doldurur ve izlenen tankı yavaşça takip eder. */
  R.areaCamera = function (focus, a) {
    var m = this.world.map, c = this.cam;
    var s = Math.max(a.w / (m.width * 0.72), a.h / (m.height * 0.72), 0.62);
    var hw = a.w / 2 / s, hh = a.h / 2 / s;
    var fx = U.clamp(focus ? focus.rx : m.width / 2, hw, m.width - hw), fy = U.clamp(focus ? focus.ry : m.height / 2, hh, m.height - hh);
    var k = this.areaWorld === this.world && Math.abs(c.s - s) < 1e-6 && !this.opts.reduced ? 0.02 : 1;
    if (this.opts.reduced) { fx = m.width / 2; fy = m.height / 2; }
    this.areaWorld = this.world;
    c.x = U.lerp(c.x, fx, k); c.y = U.lerp(c.y, fy, k); c.s = s; c.ox = a.x + a.w / 2; c.oy = a.y + a.h / 2;
    return c;
  };

  /** Ekran noktasını dünya noktasına çevirir (fare nişanı için). */
  R.toWorld = function (sx, sy) {
    var c = this.cam;
    return { x: (sx - c.ox) / c.s + c.x, y: (sy - c.oy) / c.s + c.y };
  };
  R.toScreen = function (x, y) {
    var c = this.cam;
    return { x: (x - c.x) * c.s + c.ox, y: (y - c.y) * c.s + c.oy };
  };

  /**
   * view: { me (tank id), aim (dünya noktası ya da null), guide (sekme çizgisi), names }
   */
  R.render = function (dt, view) {
    var w = this.world; if (!w) return;
    var g = this.ctx; var self = this;
    this.time += dt;
    view = view || {};
    var me = w.tankById(view.me);
    if (w.dirtyTiles.length) {
      if (w.dirtyTiles.indexOf(-1) >= 0) { this.setWorld(w); }
      else { var seen = {}; w.dirtyTiles.forEach(function (i) { if (!seen[i]) { seen[i] = 1; self.redrawAround(i); } }); }
      w.dirtyTiles = [];
    }
    var cam = this.camera(me && me.alive ? { x: me.rx, y: me.ry } : view.focus || null, view.area);
    // Ekran sarsıntısı
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    var sh = this.trauma * this.trauma * 14;
    var sx = sh ? (Math.random() - 0.5) * 2 * sh : 0, sy = sh ? (Math.random() - 0.5) * 2 * sh : 0;

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, this.w, this.h);
    g.save();
    g.translate(cam.ox + sx, cam.oy + sy); g.scale(cam.s, cam.s); g.translate(-cam.x, -cam.y);

    g.drawImage(this.mapLayer, 0, 0);
    // Lekeler zamanla solar
    this.decalFade += dt;
    if (this.decalFade > 2) {
      this.decalFade = 0; var dg = this.decal.getContext('2d');
      dg.save(); dg.globalCompositeOperation = 'destination-out'; dg.fillStyle = 'rgba(0,0,0,0.05)'; dg.fillRect(0, 0, w.map.width, w.map.height); dg.restore();
    }
    g.drawImage(this.decal, 0, 0);
    this.drawWater(g);
    if (w.mode === 'zone') this.drawZone(g);
    this.drawPads(g);
    this.drawPowerups(g);
    this.drawMines(g, me);

    // Tanklar
    var visible = [];
    w.tanks.forEach(function (t) {
      if (!t.alive || t.rx === undefined) return;
      var C = D.CLASSES[t.cls];
      if (Math.abs(t.vx) + Math.abs(t.vy) > 20 && Math.random() < 0.5) self.treadMark(t, C);
      var hidden = t.inBush && me && t !== me && !(t.team >= 0 && t.team === me.team) && t.flash <= 0 && U.dist2(t.rx, t.ry, me.rx, me.ry) > Math.pow(2.6 * TILE, 2);
      if (hidden && !view.spectate) return;
      visible.push(t);
    });
    visible.forEach(function (t) { self.drawTankShadow(g, t); });
    visible.forEach(function (t) { self.drawTank(g, t, t === me); });

    if (me && me.alive && view.guide) this.drawGuide(g, me);
    this.drawBullets(g);
    this.drawBushes(g, me);
    this.drawParticles(g, dt);
    visible.forEach(function (t) { self.drawLabel(g, t, t === me, view); });
    this.drawTexts(g, dt);
    if (me && me.alive && view.aim) this.drawReticle(g, view.aim, me);
    g.restore();

    // Hasar parıltısı
    this.hurt = Math.max(0, this.hurt - dt * 1.8);
    if (this.hurt > 0 && !this.opts.reduced) {
      var vg = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
      vg.addColorStop(0, 'rgba(220,38,38,0)'); vg.addColorStop(1, 'rgba(220,38,38,' + (0.38 * this.hurt).toFixed(3) + ')');
      g.fillStyle = vg; g.fillRect(0, 0, this.w, this.h);
    }
  };

  R.drawWater = function (g) {
    var w = this.world; var t = this.opts.reduced ? 0 : this.time;
    g.save();
    for (var y = 0; y < w.map.h; y++) for (var x = 0; x < w.map.w; x++) {
      if (w.tiles[y * w.map.w + x] !== T.WATER) continue;
      var px = x * TILE, py = y * TILE;
      g.strokeStyle = 'rgba(103,232,249,0.16)'; g.lineWidth = 1.2;
      for (var k = 0; k < 3; k++) {
        var yy = py + 8 + k * 12 + Math.sin(t * 1.6 + x * 0.9 + k) * 2;
        g.beginPath(); g.moveTo(px + 4, yy);
        g.quadraticCurveTo(px + TILE / 2, yy + Math.sin(t * 2.2 + y + k) * 3, px + TILE - 4, yy); g.stroke();
      }
    }
    g.restore();
  };

  R.drawZone = function (g) {
    var w = this.world, z = w.map.zone; var col = w.zoneOwner >= 0 ? D.COLORS.team[w.zoneOwner] : '#e8ecf3';
    var pulse = this.opts.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 3);
    g.save();
    g.globalAlpha = 0.14 + pulse * 0.06; g.fillStyle = col;
    g.beginPath(); g.arc(z.x, z.y, z.r, 0, U.TAU); g.fill();
    g.globalAlpha = 0.9; g.strokeStyle = w.zoneContested ? '#fbbf24' : col; g.lineWidth = 3;
    g.setLineDash([10, 8]); g.lineDashOffset = -this.time * 20;
    g.beginPath(); g.arc(z.x, z.y, z.r, 0, U.TAU); g.stroke(); g.setLineDash([]);
    // Bayrak direği
    g.fillStyle = '#e8ecf3'; g.fillRect(z.x - 1.5, z.y - 22, 3, 26);
    g.fillStyle = col; g.beginPath(); g.moveTo(z.x + 1.5, z.y - 22); g.lineTo(z.x + 18, z.y - 16 + Math.sin(this.time * 4) * 2); g.lineTo(z.x + 1.5, z.y - 10); g.closePath(); g.fill();
    g.restore();
  };

  R.drawPads = function (g) {
    var w = this.world;
    g.save();
    w.map.pads.forEach(function (p) {
      g.strokeStyle = 'rgba(232,236,243,0.12)'; g.lineWidth = 2;
      g.beginPath(); g.arc(p.x, p.y, 15, 0, U.TAU); g.stroke();
      g.fillStyle = 'rgba(232,236,243,0.06)'; g.beginPath(); g.arc(p.x, p.y, 15, 0, U.TAU); g.fill();
    });
    g.restore();
  };

  R.drawPowerups = function (g) {
    var self = this; var w = this.world;
    w.powerups.forEach(function (p) {
      var col = PU_COLORS[p.type] || '#fff';
      var bob = self.opts.reduced ? 0 : Math.sin(self.time * 3 + p.id) * 2.5;
      var blink = p.life > 0 && p.life < 3 && Math.floor(self.time * 8) % 2 === 0;
      if (blink) return;
      g.save(); g.translate(p.x, p.y + bob);
      g.globalCompositeOperation = 'lighter';
      g.drawImage(glow(col), -26, -26, 52, 52);
      g.globalCompositeOperation = 'source-over';
      g.rotate(self.opts.reduced ? 0 : self.time * 1.2);
      g.strokeStyle = col; g.lineWidth = 2;
      g.beginPath(); for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; g.lineTo(Math.cos(a) * 13, Math.sin(a) * 13); } g.closePath(); g.stroke();
      g.rotate(self.opts.reduced ? 0 : -self.time * 1.2);
      g.fillStyle = 'rgba(10,13,20,0.85)'; g.beginPath(); g.arc(0, 0, 10, 0, U.TAU); g.fill();
      self.drawPuIcon(g, p.type, col);
      g.restore();
    });
  };

  /** Güçlendirici simgeleri (yazı yerine şekil: her dilde aynı). */
  R.drawPuIcon = function (g, type, col) {
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 2; g.lineCap = 'round';
    g.beginPath();
    switch (type) {
      case 'repair': g.fillRect(-1.8, -6, 3.6, 12); g.fillRect(-6, -1.8, 12, 3.6); break;
      case 'speed': g.moveTo(-5, -5); g.lineTo(0, 0); g.lineTo(-5, 5); g.moveTo(0, -5); g.lineTo(5, 0); g.lineTo(0, 5); g.stroke(); break;
      case 'rapid': g.moveTo(-6, -3); g.lineTo(4, -3); g.moveTo(-6, 0.5); g.lineTo(6, 0.5); g.moveTo(-6, 4); g.lineTo(4, 4); g.stroke(); break;
      case 'spread': g.moveTo(-5, 0); g.lineTo(6, 0); g.moveTo(-5, 0); g.lineTo(5, -5); g.moveTo(-5, 0); g.lineTo(5, 5); g.stroke(); break;
      case 'bounce': g.moveTo(-6, -5); g.lineTo(0, 5); g.lineTo(6, -5); g.stroke(); break;
      case 'shield': g.moveTo(0, -6); g.lineTo(5.5, -3.5); g.lineTo(4.5, 2.5); g.lineTo(0, 6.5); g.lineTo(-4.5, 2.5); g.lineTo(-5.5, -3.5); g.closePath(); g.stroke(); break;
      case 'heavy': g.arc(0, 0, 4.8, 0, U.TAU); g.fill(); break;
    }
    g.lineCap = 'butt';
  };

  R.drawMines = function (g, me) {
    var self = this; var w = this.world;
    w.mines.forEach(function (m) {
      var friendly = me && (m.owner === me.id || (m.team >= 0 && m.team === me.team));
      var armed = m.arm <= 0;
      // Düşman mayını zor görünür: yakındaysa belirir.
      var alpha = friendly ? 1 : me ? U.clamp(1.4 - U.dist(m.x, m.y, me.rx, me.ry) / 160, 0.18, 1) : 0.7;
      g.save(); g.globalAlpha = alpha; g.translate(m.x, m.y);
      g.fillStyle = '#1f2937'; g.beginPath(); g.arc(0, 0, 8, 0, U.TAU); g.fill();
      g.strokeStyle = '#4b5563'; g.lineWidth = 2; g.stroke();
      for (var i = 0; i < 4; i++) { var a = i * Math.PI / 2 + Math.PI / 4; g.fillStyle = '#374151'; g.fillRect(Math.cos(a) * 8 - 1.5, Math.sin(a) * 8 - 1.5, 3, 3); }
      var on = armed && Math.floor(self.time * 4 + m.id) % 2 === 0;
      var col = friendly ? '#34d399' : '#ef4444';
      g.fillStyle = on ? col : '#111827'; g.beginPath(); g.arc(0, 0, 2.6, 0, U.TAU); g.fill();
      if (on) { g.globalCompositeOperation = 'lighter'; g.drawImage(glow(col), -10, -10, 20, 20); }
      g.restore();
    });
  };

  R.drawTankShadow = function (g, t) {
    var C = D.CLASSES[t.cls];
    g.save(); g.translate(t.rx + 3, t.ry + 5); g.rotate(t.ra);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    var L = C.radius * 2.15, W = C.radius * 1.8;
    roundRect(g, -L / 2, -W / 2, L, W, 6); g.fill();
    g.restore();
  };

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }

  /** Tank: paletler, gövde, kule ve namlu. Sınıf başına ayrı biçim. */
  R.drawTank = function (g, t, mine) {
    var C = D.CLASSES[t.cls];
    var base = this.tankColor(t);
    var r = C.radius;
    var L = r * 2.15, W = r * 1.8, trW = r * 0.42;
    var alpha = t.inBush ? 0.55 : 1;
    g.save(); g.globalAlpha = alpha;
    // Hız patlaması izi
    if (t.dash > 0 && !this.opts.reduced) {
      g.save(); g.globalAlpha = 0.25; g.translate(t.rx - Math.cos(t.ra) * 14, t.ry - Math.sin(t.ra) * 14); g.rotate(t.ra);
      g.fillStyle = base; roundRect(g, -L / 2, -W / 2, L, W, 5); g.fill(); g.restore();
    }
    g.translate(t.rx, t.ry);
    g.save(); g.rotate(t.ra);
    // Paletler (izler gidilen yolla kayar)
    var trackOff = ((t.dist || 0) % 6 + 6) % 6;
    for (var s = -1; s <= 1; s += 2) {
      var ty = s * (W / 2 - trW / 2);
      g.fillStyle = '#0b0f17'; roundRect(g, -L / 2 - 1, ty - trW / 2, L + 2, trW, 3); g.fill();
      g.strokeStyle = '#2b3446'; g.lineWidth = 1.4;
      g.beginPath();
      for (var x = -L / 2 + trackOff; x < L / 2; x += 6) { g.moveTo(x, ty - trW / 2 + 1); g.lineTo(x, ty + trW / 2 - 1); }
      g.stroke();
    }
    // Gövde
    var bw = W - trW * 1.2, bl = L * 0.92;
    var gr = g.createLinearGradient(0, -bw / 2, 0, bw / 2);
    gr.addColorStop(0, shade(base, 0.18)); gr.addColorStop(0.55, base); gr.addColorStop(1, shade(base, -0.45));
    g.fillStyle = gr;
    if (t.cls === 'ricochet') {
      g.beginPath();
      g.moveTo(-bl / 2, -bw / 2 + 4); g.lineTo(-bl / 2 + 6, -bw / 2); g.lineTo(bl / 2 - 6, -bw / 2); g.lineTo(bl / 2, 0);
      g.lineTo(bl / 2 - 6, bw / 2); g.lineTo(-bl / 2 + 6, bw / 2); g.lineTo(-bl / 2, bw / 2 - 4); g.closePath(); g.fill();
    } else if (t.cls === 'scout') {
      g.beginPath(); g.moveTo(-bl / 2, -bw / 2); g.lineTo(bl / 2 - 2, -bw / 2 + 3); g.lineTo(bl / 2 + 2, 0); g.lineTo(bl / 2 - 2, bw / 2 - 3); g.lineTo(-bl / 2, bw / 2); g.closePath(); g.fill();
    } else {
      roundRect(g, -bl / 2, -bw / 2, bl, bw, t.cls === 'bastion' ? 3 : 5); g.fill();
    }
    // Gövde ayrıntıları
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-bl / 2 + 4, -bw / 2 + 3); g.lineTo(-bl / 2 + 4, bw / 2 - 3); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(-bl / 2 + 3, -bw / 2 + 1, bl - 8, 1.5);
    if (t.cls === 'bastion') {
      g.fillStyle = shade(base, -0.3);
      g.fillRect(-bl / 2 + 3, -bw / 2 - 2, bl - 6, 3); g.fillRect(-bl / 2 + 3, bw / 2 - 1, bl - 6, 3);
      g.fillStyle = 'rgba(0,0,0,0.3)'; for (var k = -1; k <= 1; k++) g.fillRect(k * 9 - 1, -bw / 2 + 4, 2, bw - 8);
    }
    // Arka egzoz ışığı (hareket ederken)
    if (Math.abs(t.vx) + Math.abs(t.vy) > 10) { g.fillStyle = 'rgba(251,146,60,0.55)'; g.fillRect(-bl / 2 - 1, -3, 2, 6); }
    g.restore();

    // Kule
    g.save(); g.rotate(t.rtur);
    var rec = -Math.min(6, t.recoil || 0);
    var tr = r * (t.cls === 'bastion' ? 0.62 : 0.55);
    g.fillStyle = shade(base, -0.55);
    if (t.cls === 'scout') {
      g.fillRect(rec + 2, -4.5, r * 1.15, 3); g.fillRect(rec + 2, 1.5, r * 1.15, 3);
    } else if (t.cls === 'bastion') {
      g.fillRect(rec + 2, -4.5, r * 1.2, 9); g.fillStyle = shade(base, -0.7); g.fillRect(rec + r * 1.1, -5.5, 5, 11);
    } else if (t.cls === 'ricochet') {
      g.fillRect(rec + 2, -2.5, r * 1.35, 5);
      g.strokeStyle = shade(base, 0.3); g.lineWidth = 2; g.beginPath(); g.arc(rec + r * 1.35 + 1, 0, 3.5, 0, U.TAU); g.stroke();
    } else {
      g.fillRect(rec + 2, -3, r * 1.3, 6); g.fillStyle = shade(base, -0.7); g.fillRect(rec + r * 1.25, -4.5, 4, 9);
    }
    var tg = g.createRadialGradient(-tr * 0.3, -tr * 0.3, 1, 0, 0, tr);
    tg.addColorStop(0, shade(base, 0.35)); tg.addColorStop(1, shade(base, -0.3));
    g.fillStyle = tg;
    if (t.cls === 'bastion') { roundRect(g, -tr, -tr, tr * 2, tr * 2, 4); g.fill(); }
    else if (t.cls === 'ricochet') { g.beginPath(); for (var h = 0; h < 6; h++) { var a = h * Math.PI / 3; g.lineTo(Math.cos(a) * tr, Math.sin(a) * tr); } g.closePath(); g.fill(); }
    else { g.beginPath(); g.arc(0, 0, tr, 0, U.TAU); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(0, 0, tr * 0.32, 0, U.TAU); g.fill();
    if (mine) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, 2, 0, U.TAU); g.fill(); }
    g.restore();

    // Vuruş parlaması
    if (t.hitT > 0) {
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, t.hitT * 5) * 0.7 * alpha;
      g.drawImage(glow('#ffffff'), -r * 1.6, -r * 1.6, r * 3.2, r * 3.2);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = alpha;
    }
    // Kalkan
    var sh = Math.max(t.shield || 0, (t.buffs && t.buffs.shield) || 0);
    if (sh > 0) {
      var blink = sh < 0.8 && Math.floor(this.time * 10) % 2 === 0;
      if (!blink) {
        g.strokeStyle = 'rgba(147,197,253,0.85)'; g.lineWidth = 2;
        g.fillStyle = 'rgba(96,165,250,0.12)';
        g.beginPath();
        for (var i = 0; i < 6; i++) { var aa = i * Math.PI / 3 + (this.opts.reduced ? 0 : this.time * 0.8); g.lineTo(Math.cos(aa) * (r + 9), Math.sin(aa) * (r + 9)); }
        g.closePath(); g.fill(); g.stroke();
      }
    }
    // Etkin güçlendiriciler: tankın çevresinde dönen noktalar
    if (t.buffs) {
      var ks = Object.keys(t.buffs).filter(function (k) { return k !== 'shield'; });
      for (var b = 0; b < ks.length; b++) {
        var ba = (this.opts.reduced ? 0 : this.time * 2.4) + b * U.TAU / ks.length;
        g.fillStyle = PU_COLORS[ks[b]] || '#fff';
        g.beginPath(); g.arc(Math.cos(ba) * (r + 6), Math.sin(ba) * (r + 6), 2.4, 0, U.TAU); g.fill();
      }
    }
    // Namlu ışığı
    if (t.flash > 0) {
      var mz = r + 13;
      g.globalCompositeOperation = 'lighter';
      g.drawImage(glow('#fde68a'), Math.cos(t.rtur) * mz - 14, Math.sin(t.rtur) * mz - 14, 28, 28);
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();
  };

  R.drawLabel = function (g, t, mine, view) {
    if (view.names === false && !mine) return;
    var C = D.CLASSES[t.cls];
    var y = t.ry - C.radius - 16;
    var wbar = 34;
    g.save();
    g.fillStyle = 'rgba(11,11,13,0.8)'; g.fillRect(t.rx - wbar / 2 - 1, y - 1, wbar + 2, 5);
    var k = U.clamp(t.hp / t.maxHp, 0, 1);
    g.fillStyle = k > 0.5 ? '#34d399' : k > 0.25 ? '#fbbf24' : '#ef4444';
    g.fillRect(t.rx - wbar / 2, y, wbar * k, 3);
    if (!mine) {
      // Düz ad etiketi: koyu zemin, solda tankın rengi
      g.font = '600 12px Geist, system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      var name = t.name || view.botName || 'Bot'; var tw = g.measureText(name).width || 30; var lx = t.rx - (tw + 13) / 2;
      g.fillStyle = 'rgba(11,11,13,0.8)'; g.fillRect(lx, y - 20, tw + 13, 17);
      g.fillStyle = this.tankColor(t); g.fillRect(lx, y - 20, 3, 17);
      g.fillStyle = '#ffffff'; g.fillText(name, lx + 8, y - 11);
    }
    g.restore();
  };

  R.drawBullets = function (g) {
    var self = this; var w = this.world;
    g.save();
    w.bullets.forEach(function (b) {
      var owner = w.tankById(b.owner);
      var col = b.heavy ? '#f97316' : owner ? self.tankColor(owner) : '#fde68a';
      var a = Math.atan2(b.vy, b.vx); var len = b.r * 3.2;
      // İz
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = col + '66'; g.lineWidth = b.r * 1.4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(b.x - Math.cos(a) * len * 2.2, b.y - Math.sin(a) * len * 2.2); g.lineTo(b.x, b.y); g.stroke();
      g.drawImage(glow(col), b.x - b.r * 4, b.y - b.r * 4, b.r * 8, b.r * 8);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#fff7ed';
      g.beginPath(); g.ellipse(b.x, b.y, b.r * 1.25, b.r * 0.85, a, 0, U.TAU); g.fill();
      // Kalan sekme sayısı: küçük halkalar
      if (b.bounces > 0 && b.r > 3) { g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.arc(b.x, b.y, b.r + 2.5, 0, U.TAU); g.stroke(); }
      if (b.splash && Math.random() < 0.4 && !self.opts.reduced) self.spawn({ k: 'smoke', x: b.x, y: b.y, vx: 0, vy: 0, life: 0.4, size: 4, color: 'rgba(150,150,160,', drag: 1 });
    });
    g.lineCap = 'butt';
    g.restore();
  };

  R.drawBushes = function (g, me) {
    var w = this.world; var t = this.opts.reduced ? 0 : this.time;
    for (var y = 0; y < w.map.h; y++) for (var x = 0; x < w.map.w; x++) {
      if (w.tiles[y * w.map.w + x] !== T.BUSH) continue;
      var px = x * TILE + TILE / 2, py = y * TILE + TILE / 2;
      var near = me && me.alive && Math.abs(me.rx - px) < TILE * 0.9 && Math.abs(me.ry - py) < TILE * 0.9;
      g.save(); g.globalAlpha = near ? 0.45 : 0.96;
      for (var k = 0; k < 7; k++) {
        var hx = hash(x, y, 100 + k) - 0.5, hy = hash(x, y, 200 + k) - 0.5;
        var sway = Math.sin(t * 1.3 + x + k) * 1.2;
        var rr = 8 + hash(x, y, 300 + k) * 7;
        g.fillStyle = k % 3 === 0 ? '#14532d' : k % 3 === 1 ? '#166534' : '#15803d';
        g.beginPath(); g.arc(px + hx * 26 + sway, py + hy * 26, rr, 0, U.TAU); g.fill();
      }
      g.fillStyle = 'rgba(134,239,172,0.18)';
      g.beginPath(); g.arc(px - 6, py - 7, 5, 0, U.TAU); g.fill();
      g.restore();
    }
  };

  R.drawParticles = function (g, dt) {
    var ps = this.particles; var keep = [];
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i]; p.age += dt;
      if (p.age >= p.life) continue;
      keep.push(p);
      var k = p.age / p.life;
      if (p.vx !== undefined) { var dr = Math.exp(-(p.drag || 3) * dt); p.vx *= dr; p.vy *= dr; p.x += p.vx * dt; p.y += p.vy * dt; }
      switch (p.k) {
        case 'spark':
          g.globalCompositeOperation = 'lighter';
          g.strokeStyle = p.color; g.globalAlpha = 1 - k; g.lineWidth = p.size;
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); g.stroke();
          break;
        case 'debris':
          g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, (1 - k) * 2);
          p.rot += p.vr * dt;
          g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.color; g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7); g.restore();
          break;
        case 'smoke':
          g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
          g.fillStyle = p.color + (0.35 * (1 - k)).toFixed(3) + ')';
          g.beginPath(); g.arc(p.x, p.y, p.size * (0.6 + k * 1.2), 0, U.TAU); g.fill();
          break;
        case 'flash':
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = (1 - k) * (this.opts.reduced ? 0.4 : 1);
          g.drawImage(glow(p.color), p.x - p.size * 1.5, p.y - p.size * 1.5, p.size * 3, p.size * 3);
          break;
        case 'ring':
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - k;
          g.strokeStyle = p.color; g.lineWidth = 2.5 * (1 - k) + 0.5;
          g.beginPath(); g.arc(p.x, p.y, p.size * (0.3 + k), 0, U.TAU); g.stroke();
          break;
        case 'muzzle':
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - k;
          g.save(); g.translate(p.x, p.y); g.rotate(p.a);
          g.fillStyle = p.color;
          g.beginPath(); g.moveTo(0, -p.size * 0.3); g.lineTo(p.size, 0); g.lineTo(0, p.size * 0.3); g.closePath(); g.fill();
          g.drawImage(glow('#fbbf24'), -p.size, -p.size, p.size * 2, p.size * 2);
          g.restore();
          break;
      }
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    this.particles = keep;
  };

  R.drawTexts = function (g, dt) {
    var keep = [];
    g.save(); g.font = '700 12px Geist, system-ui, sans-serif'; g.textAlign = 'center';
    for (var i = 0; i < this.texts.length; i++) {
      var tx = this.texts[i]; tx.age += dt; if (tx.age >= tx.life) continue; keep.push(tx);
      var k = tx.age / tx.life;
      g.globalAlpha = 1 - k * k;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(tx.txt, tx.x + 1, tx.y - k * 18 + 1);
      g.fillStyle = tx.color; g.fillText(tx.txt, tx.x, tx.y - k * 18);
    }
    g.restore();
    this.texts = keep;
  };

  /** Nişan kılavuzu: merminin ilk sekmesine kadar noktalı çizgi. */
  R.drawGuide = function (g, me) {
    var w = this.world; var C = D.CLASSES[me.cls];
    var bounces = Math.min(1, C.bounces + (me.buffs && me.buffs.bounce > 0 ? 2 : 0));
    var x = me.rx + Math.cos(me.rtur) * (C.radius + 10), y = me.ry + Math.sin(me.rtur) * (C.radius + 10);
    var vx = Math.cos(me.rtur), vy = Math.sin(me.rtur);
    var pts = [[x, y]]; var used = 0; var maxD = 340; var step = 6;
    for (var d = 0; d < maxD; d += step) {
      var nx = x + vx * step, ny = y + vy * step;
      if (w.bulletSolid(nx, ny)) {
        if (w.tileAt(nx, ny) !== T.STEEL || used >= bounces) { pts.push([x, y]); break; }
        var sx = w.bulletSolid(nx, y), sy = w.bulletSolid(x, ny);
        if (sx) vx = -vx; if (sy) vy = -vy; if (!sx && !sy) { vx = -vx; vy = -vy; }
        used++; pts.push([x, y]); maxD = Math.min(maxD, d + 140); continue;
      }
      x = nx; y = ny;
    }
    pts.push([x, y]);
    g.save(); g.strokeStyle = 'rgba(232,236,243,0.22)'; g.lineWidth = 1.5; g.setLineDash([3, 7]);
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke();
    g.restore();
  };

  R.drawReticle = function (g, p, me) {
    var col = me.fireCd > 0 ? 'rgba(232,236,243,0.5)' : '#e8ecf3';
    g.save(); g.translate(p.x, p.y); g.strokeStyle = col; g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, 9, 0, U.TAU); g.stroke();
    for (var i = 0; i < 4; i++) { var a = i * Math.PI / 2; g.beginPath(); g.moveTo(Math.cos(a) * 5, Math.sin(a) * 5); g.lineTo(Math.cos(a) * 13, Math.sin(a) * 13); g.stroke(); }
    if (me.fireCd > 0) {
      var C = D.CLASSES[me.cls]; var k = 1 - U.clamp(me.fireCd / C.fire, 0, 1);
      g.strokeStyle = '#dc2626'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 9, -Math.PI / 2, -Math.PI / 2 + k * U.TAU); g.stroke();
    }
    g.restore();
  };

  // ------------------------------------------------------------------ sınıf önizlemesi (menü)
  /** Menüdeki sınıf kartları için tek tank çizer. */
  Renderer.drawPreview = function (canvas, cls, color, time) {
    var g = canvas.getContext('2d');
    var dpr = canvas.width / (canvas.clientWidth || canvas.width);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var w = canvas.width / dpr, h = canvas.height / dpr;
    var fake = { cls: cls, team: -1, color: 0, rx: 0, ry: 0, ra: -Math.PI / 2 + Math.sin(time * 0.6) * 0.3, rtur: -Math.PI / 2 + Math.sin(time * 1.1) * 0.6, vx: 0, vy: 0, dist: time * 30, recoil: 0, flash: 0, hitT: 0, shield: 0, buffs: {}, inBush: false };
    var r = new Renderer({ getContext: function () { return g; } });
    r.time = time; r.opts.reduced = true;
    r.tankColor = function () { return color; };
    g.save(); g.translate(w / 2, h / 2); g.scale(h / 50, h / 50); // namlu ucu da sığar
    r.drawTankShadow(g, fake); r.drawTank(g, fake, false);
    g.restore();
  };

  Renderer.PU_COLORS = PU_COLORS;
  Renderer.THEMES = THEMES;
  Renderer.glow = glow;
  TA.Renderer = Renderer;
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);
