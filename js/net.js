/*
 * Tank Arenası: çok oyunculu katman (CaYaGame odaları üzerinde).
 *
 * Sunucu yalnız mesaj taşır. Odadaki host World'ü yetkili çalıştırır (60 Hz), oyuncuların girişlerini
 * alır ve saniyede 15 kez tam anlık görüntü yollar. İstemciler:
 *  - kendi tanklarını hemen hareket ettirir (tahmin) ve host'un gördüğü konuma yumuşakça düzeltir,
 *  - diğer tankları iki anlık görüntü arasında aradeğerler (yaklaşık 110 ms geriden, titremesiz),
 *  - mermileri aradaki karelerde kendileri ilerletir.
 * Host ayrılırsa site host'luğu sıradakine verir; o oyuncu elindeki son anlık görüntüden simülasyonu sürdürür.
 *
 * Oda durumu anahtarları: cfg (host: kip/harita/sınır/bot), phase (lobby|playing|ended), result,
 * players.<kimlik>.cls / .team / .ready (her oyuncu kendisininkini yazar).
 */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});
  var U = TA.U, D = TA.D;

  var STEP = 1 / 60;
  var SNAP_RATE = 15;
  var INPUT_MIN = 0.05, INPUT_HEARTBEAT = 0.2;
  var INTERP_DELAY = 0.11;
  var DEFAULT_CFG = { mode: 'team', map: 'foundry', limit: null, bots: 4, diff: 'normal' };

  function isBotPid(pid) { return /^(bot|wave):/.test(String(pid)); }

  function Net(G, hooks) {
    this.G = G; this.R = G.rooms; this.hooks = hooks || {};
    this.world = null; this.isHost = false; this.active = false;
    this.cfg = Object.assign({}, DEFAULT_CFG);
    this.phase = 'lobby';
    this.acc = 0; this.snapAcc = 0; this.outEvents = [];
    this.seq = 0; this.sendT = 0; this.lastSent = null; this.fireLatch = false; this.abLatch = false;
    this.interp = {}; this.shadow = null; this.hist = []; this.clock = 0; this.lastSnapAt = 0;
    this.myTankId = 0; this.predictedShotT = 0;
    this.botSeq = 0;
    this.disconnected = {};
    this.offs = [];
    var self = this;
    var on = function (ev, fn) { self.offs.push(G.on(ev, fn)); };
    on('message', function (m) { self.onMessage(m.from, m.data); });
    on('state', function (s) { self.onState(s.key, s.value); });
    on('host', function () { self.onHostChange(); });
    on('player-join', function (p) { self.onJoin(p); });
    on('player-update', function (p) { self.onPlayerConn(p, p && p.connected === false); });
    on('player-disconnect', function (p) { self.onPlayerConn(p, true); });
    on('player-reconnect', function (p) { self.onPlayerConn(p, false); });
    on('player-leave', function (p) { self.onLeave(p); });
    on('start', function () { if (self.isHost && self.phase === 'lobby') self.emit('start'); });
    on('room-sync', function () { self.resync(); });
    on('resume', function () { self.resync(); });
    on('visibility', function (d) { if (d && !d.hidden) self.resync(); });
    on('net', function (d) { if (!d || d.online !== false || d.rejoined) self.resync(); });
  }

  var P = Net.prototype;

  P.dispose = function () { this.offs.forEach(function (f) { if (typeof f === 'function') f(); }); this.offs = []; this.active = false; };
  P.me = function () { return this.R.me; };
  P.emit = function (name, a) { if (this.hooks[name]) this.hooks[name](a); };

  // ------------------------------------------------------------------ oda / lobi
  /** Odaya girince çağrılır: mevcut ortak durumu okur. */
  P.enter = function () {
    this.active = true;
    var st = this.R.state;
    if (st.cfg) this.cfg = Object.assign({}, DEFAULT_CFG, st.cfg);
    this.phase = st.phase || 'lobby';
    this.isHost = this.R.isHost;
    // Oda sitenin lobisinde bir kiple kurulduysa onunla başla.
    var info = this.R.info;
    if (!st.cfg && info && D.MODES[info.mode]) this.cfg.mode = info.mode;
    if (this.isHost && !st.cfg) this.R.setState('cfg', this.cfg).catch(function () {});
    if (this.isHost && !st.phase) this.R.setState('phase', 'lobby').catch(function () {});
    this.emit('lobby');
    if (this.phase === 'playing' && !this.isHost) this.emit('phase', 'joining');
  };

  P.playerState = function (pid) {
    var st = this.R.state; var pre = 'players.' + pid + '.';
    var out = {};
    Object.keys(st).forEach(function (k) { if (k.indexOf(pre) === 0) out[k.slice(pre.length)] = st[k]; });
    return out;
  };
  P.setMy = function (key, value) {
    var self = this;
    if (key === 'cls' && this.world && this.phase === 'playing') {
      if (this.isHost) { var t = this.world.tankByPid(this.me()); if (t) t.nextCls = value; }
      else this.R.send({ k: 'cls', c: value }, { to: 'host' }).catch(function () {});
    }
    return this.R.setMyState(key, value).then(function () { self.emit('lobby'); }).catch(function () {});
  };
  P.setCfg = function (patch) {
    if (!this.isHost) return Promise.resolve(false);
    this.cfg = Object.assign({}, this.cfg, patch);
    var self = this;
    return this.R.setState('cfg', this.cfg).then(function () { self.emit('lobby'); return true; });
  };

  P.onState = function (key, value) {
    if (key === 'cfg' && value) { this.cfg = Object.assign({}, DEFAULT_CFG, value); this.emit('lobby'); }
    else if (key === 'phase') {
      var prev = this.phase; this.phase = value || 'lobby';
      if (this.phase !== prev) {
        if (this.phase === 'lobby') { this.world = null; this.shadow = null; this.interp = {}; }
        this.emit('phase', this.phase);
      }
    } else if (key === 'result') this.emit('result', value);
    else if (key.indexOf('players.') === 0) this.emit('lobby');
  };

  // ------------------------------------------------------------------ maç başlatma (host)
  /** Oda sahibi dışındaki bağlı oyuncuların hepsi hazır mı? Kimse yoksa (tek başına / botlarla) true. */
  P.allReady = function () {
    var host = this.R.hostId; var self = this;
    return (this.R.players || []).filter(function (p) {
      return !p.spectator && p.id !== host && p.connected !== false;
    }).every(function (p) { return !!self.playerState(p.id).ready; });
  };

  /** Maç başlatır; oda sahibi dışındaki bağlı oyunculardan biri hazır değilse başlatmaz. */
  P.startMatch = function (seed) {
    if (!this.isHost) return false;
    if (!this.allReady()) return false;
    var c = this.cfg; var self = this;
    var M = D.MODES[c.mode] || D.MODES.team;
    var w = new TA.World({ map: c.map, mode: c.mode, limit: c.limit != null ? c.limit : M.defLimit, diff: c.diff, seed: seed || (Date.now() & 0x7fffffff) });
    this.world = w;
    this.R.players.forEach(function (p) { self.addHuman(p); });
    this.fillBots();
    this.acc = 0; this.snapAcc = 1;
    this.R.setState('result', null).catch(function () {});
    this.R.setState('phase', 'playing').catch(function () {});
    this.R.setProps({ started: true }).catch(function () {});
    this.phase = 'playing';
    this.emit('phase', 'playing');
    this.broadcastSnapshot();
    return true;
  };

  P.addHuman = function (p) {
    if (!this.world || isBotPid(p.id)) return null;
    var ps = this.playerState(p.id);
    var team = this.cfg.mode === 'waves' ? 0 : (ps.team === 0 || ps.team === 1 ? ps.team : undefined);
    return this.world.addPlayer({ pid: p.id, name: p.name || '', cls: ps.cls || 'striker', team: team });
  };

  /** Botlar: toplam tank sayısını cfg.bots kadar doldurur (dalga kipinde bot yok, dalgalar gelir). */
  P.fillBots = function () {
    var w = this.world; if (!w || w.mode === 'waves') return;
    var want = Math.max(0, Math.min(8, this.cfg.bots | 0));
    var humans = w.tanks.filter(function (t) { return !t.bot; }).length;
    var bots = w.tanks.filter(function (t) { return t.bot; });
    var target = Math.max(0, want - humans);
    while (bots.length > target) {
      var c = w.teamCounts();
      var drop = bots.filter(function (b) { return !w.M.teams || b.team === (c[0] >= c[1] ? 0 : 1); })[0] || bots[0];
      w.removePlayer(drop.pid); bots.splice(bots.indexOf(drop), 1);
    }
    var names = TA.Bot ? TA.Bot.NAMES : ['Bot'];
    while (bots.length < target) {
      this.botSeq++;
      var used = {}; w.tanks.forEach(function (t) { used[t.name] = 1; });
      var name = names.filter(function (n) { return !used[n]; })[0] || ('Bot ' + this.botSeq);
      bots.push(w.addPlayer({ pid: 'bot:' + this.botSeq + ':' + (Date.now() % 1e5), name: name, bot: true, cls: w.rand.pick(D.CLASS_IDS), diff: this.cfg.diff }));
    }
  };

  P.endToLobby = function () {
    if (!this.isHost) return;
    this.world = null; this.phase = 'lobby';
    this.R.setState('phase', 'lobby').catch(function () {});
    this.R.setProps({ started: false }).catch(function () {});
    this.emit('phase', 'lobby');
  };

  // ------------------------------------------------------------------ katılma / ayrılma / host devri
  P.onJoin = function (p) {
    var wasOff = p && p.id && this.disconnected[p.id];
    if (p && p.id) delete this.disconnected[p.id];
    if (this.isHost && this.world && this.phase === 'playing') {
      if (!this.world.tankByPid(p.id)) { this.addHuman(p); this.fillBots(); }
      this.broadcastSnapshot();
    }
    if (wasOff) this.emit('disconnect', { player: p, off: false });
    this.emit('lobby');
  };
  P.onPlayerConn = function (p, isOff) {
    if (!p || !p.id) return;
    if (isOff) {
      if (!this.disconnected[p.id]) {
        this.disconnected[p.id] = true;
        if (this.isHost && this.world) this.world.setInput(p.id, { mx: 0, my: 0, aim: null, fire: false, ab: false, seq: 0 });
        this.emit('disconnect', { player: p, off: true });
      }
    } else if (this.disconnected[p.id]) {
      delete this.disconnected[p.id];
      if (this.isHost && this.world && this.phase === 'playing') {
        if (!this.world.tankByPid(p.id)) this.addHuman(p);
        this.broadcastSnapshot();
      }
      this.emit('disconnect', { player: p, off: false });
    }
    this.emit('lobby');
  };
  P.onLeave = function (p) {
    if (p && p.id) delete this.disconnected[p.id];
    if (this.isHost && this.world) { this.world.removePlayer(p.id); this.fillBots(); }
    this.emit('lobby');
  };
  P.resync = function () {
    if (!this.R.inRoom) return;
    this.isHost = this.R.isHost;
    if (this.isHost) {
      this.acc = 0;
      if (this.world && this.phase === 'playing') {
        var self = this;
        this.R.players.forEach(function (p) { if (!self.world.tankByPid(p.id)) self.addHuman(p); });
        this.broadcastSnapshot();
      }
    } else {
      this.shadow = null; this.hist = []; this.interp = {};
      this.lastSent = null; this.fireLatch = false; this.abLatch = false;
      this.R.send({ k: 'sync' }, { to: 'host' }).catch(function () {});
    }
    this.emit('lobby');
  };

  P.onHostChange = function () {
    var was = this.isHost;
    this.isHost = this.R.isHost;
    if (this.isHost && !was) {
      // Host bize geçti: elimizdeki son anlık görüntüden devam.
      if (this.world && this.phase === 'playing') {
        var w = this.world; var ids = {};
        this.R.players.forEach(function (p) { ids[p.id] = p; });
        w.tanks.slice().forEach(function (t) { if (!t.bot && !ids[t.pid]) w.removePlayer(t.pid); });
        var self = this;
        this.R.players.forEach(function (p) { if (!w.tankByPid(p.id)) self.addHuman(p); });
        w.inputs = {}; w.brains = {};
        // Tahmin edilen kendi konumumuz en güncel bilgi.
        var mine = w.tankByPid(this.me());
        if (mine && this.shadow && mine.alive) { mine.x = this.shadow.x; mine.y = this.shadow.y; mine.a = this.shadow.a; mine.tur = this.shadow.tur; }
        this.shadow = null; this.interp = {};
        this.acc = 0; this.snapAcc = 1;
        this.broadcastSnapshot();
      } else if (!this.R.state.cfg) this.R.setState('cfg', this.cfg).catch(function () {});
      this.emit('host', true);
    } else if (!this.isHost && was) this.emit('host', false);
    this.emit('lobby');
  };

  // ------------------------------------------------------------------ mesajlar
  P.onMessage = function (from, d) {
    if (!d || typeof d !== 'object') return;
    if (d.k === 'i' && this.isHost && this.world) {
      var t = this.world.tankByPid(from);
      if (!t) return;
      this.world.setInput(from, {
        mx: U.clamp(+d.mx || 0, -1, 1), my: U.clamp(+d.my || 0, -1, 1), aim: isFinite(d.a) ? +d.a : null,
        fire: Boolean(d.f), ab: Boolean(d.b), seq: d.s | 0,
      });
    } else if (d.k === 'cls' && this.isHost && this.world) {
      var tk = this.world.tankByPid(from);
      if (tk && D.CLASSES[d.c]) tk.nextCls = d.c;
    } else if (d.k === 'sync' && this.isHost) {
      if (this.world && this.phase === 'playing') {
        var p = this.R.players.filter(function (x) { return x.id === from; })[0];
        if (p && !this.world.tankByPid(from)) this.addHuman(p);
        this.broadcastSnapshot();
      }
    } else if (d.k === 's' && !this.isHost) {
      this.receiveSnapshot(d);
    }
  };

  P.broadcastSnapshot = function () {
    if (!this.world) return;
    var ev = this.outEvents.splice(0, this.outEvents.length).slice(-90);
    var msg = { k: 's', s: this.world.snapshot(), e: ev };
    this.R.send(msg, { to: 'others' }).catch(function () {});
  };

  P.receiveSnapshot = function (d) {
    var s = d.s; if (!s) return;
    if (!this.world || this.world.mapId !== s.map) {
      this.world = TA.World.fromSnapshot(s);
      this.emit('world', this.world);
    } else this.world.applySnapshot(s);
    if (this.phase !== 'playing' && s.ph !== 'end') { this.phase = 'playing'; this.emit('phase', 'playing'); }
    var now = this.clock; var self = this;
    this.lastSnapAt = now;
    var me = this.me();
    this.world.tanks.forEach(function (t) {
      var buf = self.interp[t.id] || (self.interp[t.id] = []);
      buf.push({ t: now, x: t.x, y: t.y, a: t.a, tur: t.tur, alive: t.alive });
      if (buf.length > 6) buf.shift();
      if (t.pid === me) self.myTankId = t.id;
    });
    Object.keys(this.interp).forEach(function (id) { if (!self.world.tankById(+id)) delete self.interp[id]; });
    this.reconcile();
    var mine = this.myTankId;
    var evs = (d.e || []).filter(function (e) {
      if (e.e === 'shot' && e.id === mine && self.predictedShotT > 0) return false;
      return true;
    });
    if (evs.length) this.emit('events', evs);
  };

  // ------------------------------------------------------------------ tahmin
  P.reconcile = function () {
    var w = this.world; var t = w && w.tankByPid(this.me());
    if (!t) { this.shadow = null; return; }
    if (!t.alive) { this.shadow = null; this.hist = []; return; }
    if (!this.shadow) { this.shadow = { cls: t.cls, x: t.x, y: t.y, a: t.a, tur: t.tur, vx: t.vx, vy: t.vy, rev: t.rev, dist: t.dist || 0, buffs: t.buffs, dash: t.dash }; return; }
    var sh = this.shadow;
    sh.cls = t.cls; sh.buffs = t.buffs; sh.dash = Math.max(sh.dash, t.dash);
    // Host'un işlediği son girişte biz neredeydik?
    var h = null;
    for (var i = this.hist.length - 1; i >= 0; i--) if (this.hist[i].seq === t.lastSeq) { h = this.hist[i]; break; }
    var ex, ey;
    if (h) { ex = t.x - h.x; ey = t.y - h.y; this.hist = this.hist.filter(function (e) { return e.seq >= t.lastSeq; }); }
    else { ex = t.x - sh.x; ey = t.y - sh.y; }
    var err = U.len(ex, ey);
    if (err > 90) { sh.x = t.x; sh.y = t.y; sh.vx = t.vx; sh.vy = t.vy; this.hist = []; }
    else if (err > 0.5) { sh.x += ex * 0.45; sh.y += ey * 0.45; this.hist.forEach(function (e) { e.x += ex * 0.45; e.y += ey * 0.45; }); }
  };

  // ------------------------------------------------------------------ kare
  /**
   * Her karede çağrılır. input: { mx, my, aim, fire, ab } (yerel denetimlerden).
   * Host: simülasyonu adımlar. İstemci: girişi yollar, kendi tankını tahmin eder, aradeğerler.
   */
  P.update = function (dt, input) {
    this.clock += dt;
    var w = this.world;
    if (!w) return [];
    if (this.isHost) return this.updateHost(dt, input);
    return this.updateClient(dt, input);
  };

  P.updateHost = function (dt, input) {
    var w = this.world;
    var me = this.me();
    w.setInput(me, Object.assign({ seq: 0 }, input));
    this.acc = Math.min(this.acc + dt, STEP * 6);
    var events = [];
    while (this.acc >= STEP) {
      this.acc -= STEP;
      w.step(STEP);
      var ev = w.takeEvents();
      for (var i = 0; i < ev.length; i++) { events.push(ev[i]); this.outEvents.push(ev[i]); }
    }
    if (this.outEvents.length > 300) this.outEvents.splice(0, this.outEvents.length - 300);
    this.snapAcc += dt;
    if (this.snapAcc >= 1 / SNAP_RATE) { this.snapAcc = 0; this.broadcastSnapshot(); }
    w.tanks.forEach(function (t) { t.rx = t.x; t.ry = t.y; t.ra = t.a; t.rtur = t.tur; });
    if (w.phase === 'end' && !this.resultSent) {
      this.resultSent = true;
      this.R.setState('result', { win: w.winner, at: Date.now() }).catch(function () {});
      this.R.setState('phase', 'ended').catch(function () {});
      this.phase = 'ended';
      this.emit('phase', 'ended');
    }
    if (w.phase !== 'end') this.resultSent = false;
    return events;
  };

  P.updateClient = function (dt, input) {
    var w = this.world; var self = this;
    w.stepVisual(dt);
    this.predictedShotT = Math.max(0, this.predictedShotT - dt);
    var t = w.tankByPid(this.me());
    // Ateş ve yetenek tuşu iki gönderim arasında basılıp bırakılırsa kaybolmasın.
    if (input.fire) this.fireLatch = true;
    if (input.ab) this.abLatch = true;
    var events = [];
    // Kendi tankı: yerel tahmin
    if (t && t.alive && this.shadow) {
      var sh = this.shadow;
      w.moveTank(sh, input, dt, w.phase === 'countdown');
      if (w.phase === 'play' && input.fire && t.fireCd <= 0 && this.predictedShotT <= 0) {
        // Anında ses ve namlu ışığı; mermi host'tan gelir.
        var C = D.CLASSES[t.cls];
        this.predictedShotT = 0.25;
        t.fireCd = C.fire * (t.buffs.rapid > 0 ? D.POWERUPS.rapid.mult : 1);
        t.flash = 0.09; t.recoil = C.recoil;
        events.push({ e: 'shot', id: t.id, x: sh.x + Math.cos(sh.tur) * (C.radius + 12), y: sh.y + Math.sin(sh.tur) * (C.radius + 12), a: sh.tur, c: t.cls, h: t.buffs.heavy > 0 ? 1 : 0, local: 1 });
      }
      t.rx = sh.x; t.ry = sh.y; t.ra = sh.a; t.rtur = sh.tur; t.dist = sh.dist;
      t.inBush = w.tileAt(sh.x, sh.y) === D.T.BUSH;
    }
    // Girişi host'a yolla
    this.sendT += dt;
    var cur = { mx: U.round(input.mx || 0, 2), my: U.round(input.my || 0, 2), a: input.aim == null ? null : U.round(input.aim, 3), f: this.fireLatch || input.fire ? 1 : 0, b: this.abLatch || input.ab ? 1 : 0 };
    var changed = !this.lastSent || cur.mx !== this.lastSent.mx || cur.my !== this.lastSent.my || cur.f !== this.lastSent.f || cur.b !== this.lastSent.b || Math.abs((cur.a || 0) - (this.lastSent.a || 0)) > 0.03;
    if ((changed && this.sendT >= INPUT_MIN) || this.sendT >= INPUT_HEARTBEAT) {
      this.seq++; cur.k = 'i'; cur.s = this.seq;
      this.R.send(cur, { to: 'host' }).catch(function () {});
      this.lastSent = cur; this.sendT = 0; this.fireLatch = false; this.abLatch = false;
    }
    if (this.shadow) { this.hist.push({ seq: this.seq, x: this.shadow.x, y: this.shadow.y }); if (this.hist.length > 120) this.hist.shift(); }
    // Diğer tanklar: aradeğerleme
    var rt = this.clock - INTERP_DELAY;
    w.tanks.forEach(function (tk) {
      if (tk.pid === self.me() && tk.alive && self.shadow) return;
      var buf = self.interp[tk.id];
      if (!buf || !buf.length) { tk.rx = tk.x; tk.ry = tk.y; tk.ra = tk.a; tk.rtur = tk.tur; return; }
      var a = buf[0], b = buf[buf.length - 1];
      for (var i = 0; i < buf.length - 1; i++) if (buf[i].t <= rt && buf[i + 1].t >= rt) { a = buf[i]; b = buf[i + 1]; break; }
      if (rt >= b.t || !a.alive || !b.alive || U.dist2(a.x, a.y, b.x, b.y) > 120 * 120) { tk.rx = b.x; tk.ry = b.y; tk.ra = b.a; tk.rtur = b.tur; }
      else {
        var k = b.t > a.t ? U.clamp((rt - a.t) / (b.t - a.t), 0, 1) : 1;
        tk.rx = U.lerp(a.x, b.x, k); tk.ry = U.lerp(a.y, b.y, k); tk.ra = U.lerpAng(a.a, b.a, k); tk.rtur = U.lerpAng(a.tur, b.tur, k);
      }
      tk.dist = (tk.dist || 0) + U.len(tk.rx - (tk.prx || tk.rx), tk.ry - (tk.pry || tk.ry));
      tk.prx = tk.rx; tk.pry = tk.ry;
    });
    return events;
  };

  P.leave = function () {
    var self = this;
    this.dispose();
    this.world = null;
    return this.R.leave().catch(function () {}).then(function () { self.phase = 'lobby'; });
  };

  Net.DEFAULT_CFG = DEFAULT_CFG;
  Net.isBotPid = isBotPid;
  TA.Net = Net;
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);
