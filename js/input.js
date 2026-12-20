/*
 * Tank Arenası: denetimler. Klavye + fare, oyun kolu, dokunmatik çift çubuk.
 * Hangisi en son kullanıldıysa nişan ondan alınır.
 */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});
  var U = TA.U;

  var KEYMAP = {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    fire: ['Space'], ab: ['ShiftLeft', 'ShiftRight', 'KeyF'], turL: ['KeyQ'], turR: ['KeyE'],
  };

  function Input(el, hooks) {
    this.el = el; this.hooks = hooks || {};
    this.keys = {}; this.mouse = { x: 0, y: 0, down: false, right: false, seen: false };
    this.aimMode = 'mouse'; this.keyAim = 0;
    this.touch = { move: null, aim: null, ab: false, active: false };
    this.pad = { index: -1, prev: [] };
    this.enabled = true;
    this.lastDevice = 'keyboard';
    this.bind();
  }
  var I = Input.prototype;

  I.bind = function () {
    var self = this; var el = this.el;
    var doc = el.ownerDocument || document; var win = doc.defaultView || root;
    var gameKey = function (code) { for (var k in KEYMAP) if (KEYMAP[k].indexOf(code) >= 0) return true; return code === 'Tab'; };
    doc.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (self.hooks.key && self.hooks.key(e.code, e) === false) { e.preventDefault(); return; }
      if (!self.enabled) return;
      self.keys[e.code] = true; self.lastDevice = 'keyboard';
      if (KEYMAP.turL.indexOf(e.code) >= 0 || KEYMAP.turR.indexOf(e.code) >= 0) self.aimMode = 'keys';
      if (gameKey(e.code)) e.preventDefault();
    });
    doc.addEventListener('keyup', function (e) { self.keys[e.code] = false; if (self.hooks.keyup) self.hooks.keyup(e.code); });
    win.addEventListener('blur', function () { self.keys = {}; self.mouse.down = false; self.mouse.right = false; });
    el.addEventListener('mousemove', function (e) {
      var r = el.getBoundingClientRect(); self.mouse.x = e.clientX - r.left; self.mouse.y = e.clientY - r.top;
      self.mouse.seen = true; self.aimMode = 'mouse'; self.lastDevice = 'keyboard';
    });
    el.addEventListener('mousedown', function (e) {
      if (self.hooks.unlock) self.hooks.unlock();
      if (e.button === 0) self.mouse.down = true; if (e.button === 2) self.mouse.right = true;
      self.aimMode = 'mouse'; e.preventDefault();
    });
    win.addEventListener('mouseup', function (e) { if (e.button === 0) self.mouse.down = false; if (e.button === 2) self.mouse.right = false; });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // Dokunmatik: sol yarı hareket, sağ yarı nişan + ateş
    var opts = { passive: false };
    el.addEventListener('touchstart', function (e) {
      if (self.hooks.unlock) self.hooks.unlock();
      self.touch.active = true; self.lastDevice = 'touch'; self.aimMode = 'touch';
      if (self.hooks.touchMode) self.hooks.touchMode(true);
      var r = el.getBoundingClientRect();
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i]; var x = t.clientX - r.left, y = t.clientY - r.top;
        var stick = { id: t.identifier, ox: x, oy: y, x: x, y: y };
        if (x < r.width / 2) { if (!self.touch.move) self.touch.move = stick; }
        else if (!self.touch.aim) self.touch.aim = stick;
      }
      e.preventDefault(); self.drawSticks();
    }, opts);
    el.addEventListener('touchmove', function (e) {
      var r = el.getBoundingClientRect();
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        ['move', 'aim'].forEach(function (k) { var s = self.touch[k]; if (s && s.id === t.identifier) { s.x = t.clientX - r.left; s.y = t.clientY - r.top; } });
      }
      e.preventDefault(); self.drawSticks();
    }, opts);
    var end = function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        ['move', 'aim'].forEach(function (k) { var s = self.touch[k]; if (s && s.id === t.identifier) self.touch[k] = null; });
      }
      self.drawSticks();
    };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);

    win.addEventListener('gamepadconnected', function (e) { self.pad.index = e.gamepad.index; if (self.hooks.pad) self.hooks.pad(true); });
    win.addEventListener('gamepaddisconnected', function (e) { if (self.pad.index === e.gamepad.index) self.pad.index = -1; if (self.hooks.pad) self.hooks.pad(false); });
  };

  /** Dokunmatik çubukların görünümü (DOM öğeleri hooks.sticks ile verilir). */
  I.drawSticks = function () {
    var s = this.hooks.sticks; if (!s) return;
    var place = function (base, knob, st) {
      if (!base) return;
      if (!st) { base.classList.remove('on'); return; }
      base.classList.add('on');
      base.style.transform = 'translate(' + (st.ox - 50) + 'px,' + (st.oy - 50) + 'px)';
      var dx = st.x - st.ox, dy = st.y - st.oy; var d = Math.sqrt(dx * dx + dy * dy); var m = Math.min(d, 42);
      var kx = d ? dx / d * m : 0, ky = d ? dy / d * m : 0;
      knob.style.transform = 'translate(' + kx + 'px,' + ky + 'px)';
    };
    place(s.moveBase, s.moveKnob, this.touch.move);
    place(s.aimBase, s.aimKnob, this.touch.aim);
  };

  I.down = function (name) { var ks = KEYMAP[name]; for (var i = 0; i < ks.length; i++) if (this.keys[ks[i]]) return true; return false; };

  I.readPad = function () {
    if (this.padBlocked || typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    var pads;
    // İzin politikası oyun kolunu engelliyorsa (SecurityError) bu oturumda bir daha yoklanmaz
    try { pads = navigator.getGamepads() || []; } catch (e) { this.padBlocked = true; return null; }
    var p = this.pad.index >= 0 ? pads[this.pad.index] : null;
    if (!p) { for (var i = 0; i < pads.length; i++) if (pads[i]) { p = pads[i]; this.pad.index = i; break; } }
    return p;
  };

  /** Bu karenin girişi. tank: kendi tankımız (nişan için), toWorld: ekran → dünya. */
  I.read = function (tank, toWorld, dt) {
    var out = { mx: 0, my: 0, aim: null, fire: false, ab: false, aimPoint: null, scoreboard: false };
    if (!this.enabled) return out;
    // Klavye
    var mx = (this.down('right') ? 1 : 0) - (this.down('left') ? 1 : 0);
    var my = (this.down('down') ? 1 : 0) - (this.down('up') ? 1 : 0);
    out.mx = mx; out.my = my;
    out.fire = this.down('fire') || this.mouse.down;
    out.ab = this.down('ab') || this.mouse.right;
    out.scoreboard = Boolean(this.keys.Tab);
    if (tank) {
      if (this.aimMode === 'keys') {
        if (this.down('turL')) this.keyAim -= 3.2 * dt;
        if (this.down('turR')) this.keyAim += 3.2 * dt;
        out.aim = this.keyAim;
      } else if (this.aimMode === 'mouse' && this.mouse.seen) {
        var p = toWorld(this.mouse.x, this.mouse.y);
        out.aim = Math.atan2(p.y - tank.ry, p.x - tank.rx); out.aimPoint = p;
        this.keyAim = out.aim;
      }
    }
    // Oyun kolu
    var pad = this.readPad();
    if (pad) {
      var ax = pad.axes || []; var b = pad.buttons || [];
      var pressed = function (i) { return b[i] && (b[i].pressed || b[i].value > 0.4); };
      var lx = ax[0] || 0, ly = ax[1] || 0, rx = ax[2] || 0, ry = ax[3] || 0;
      var lm = U.len(lx, ly), rm = U.len(rx, ry);
      if (lm > 0.2) { out.mx = lx; out.my = ly; this.lastDevice = 'pad'; }
      if (pressed(12)) out.my = -1; if (pressed(13)) out.my = 1; if (pressed(14)) out.mx = -1; if (pressed(15)) out.mx = 1;
      if (rm > 0.3) { this.aimMode = 'pad'; this.padAim = Math.atan2(ry, rx); this.lastDevice = 'pad'; }
      if (this.aimMode === 'pad' && this.padAim !== undefined) { out.aim = this.padAim; out.aimPoint = null; }
      if (pressed(7) || pressed(5) || rm > 0.92) { out.fire = true; this.lastDevice = 'pad'; }
      if (pressed(6) || pressed(4) || pressed(0)) { out.ab = true; this.lastDevice = 'pad'; }
      if (pressed(8)) out.scoreboard = true;
      var startNow = pressed(9);
      if (startNow && !this.pad.prevStart && this.hooks.pause) this.hooks.pause();
      this.pad.prevStart = startNow;
    }
    // Dokunmatik
    var tm = this.touch.move, ta = this.touch.aim;
    if (tm) {
      var dx = tm.x - tm.ox, dy = tm.y - tm.oy; var d = U.len(dx, dy);
      if (d > 6) { var k = Math.min(1, d / 42); out.mx = dx / d * k; out.my = dy / d * k; }
    }
    if (ta) {
      var ex = ta.x - ta.ox, ey = ta.y - ta.oy; var e = U.len(ex, ey);
      if (e > 10) { out.aim = Math.atan2(ey, ex); this.touchAim = out.aim; out.aimPoint = null; if (e > 26) out.fire = true; }
    } else if (this.aimMode === 'touch' && this.touchAim !== undefined) out.aim = this.touchAim;
    if (this.touch.ab) out.ab = true;
    return out;
  };

  I.reset = function () { this.keys = {}; this.mouse.down = false; this.mouse.right = false; this.touch.move = null; this.touch.aim = null; this.touch.ab = false; this.drawSticks(); };

  TA.Input = Input;
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);
