/*
 * Tank Arenası: oyun simülasyonu.
 * Host (odayı yöneten oyuncu) dünyayı yetkili olarak çalıştırır: hasar, ölüm, skor, güçlendirici, bot.
 * Diğer oyuncular aynı World'ü yalnız anlık görüntülerden (snapshot) doldurur ve aradaki kareleri
 * stepVisual ile görsel olarak ilerletir. Host ayrılırsa yeni host son anlık görüntüden devam eder.
 */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});
  var U = TA.U, D = TA.D;
  var TILE = D.TILE, T = D.T;
  var NOINPUT = { mx: 0, my: 0, aim: null, fire: false, ab: false, seq: 0 };
  var RESPAWN = 3;
  var SPAWN_SHIELD = 1.5;
  var MAX_BULLET_AGE = 4;
  var MINE_RADIUS = 66, MINE_DAMAGE = 48, MINE_TRIGGER = 26;

  function World(opts) {
    opts = opts || {};
    this.mapId = D.MAP_SRC[opts.map] ? opts.map : 'foundry';
    this.map = D.buildMap(this.mapId);
    this.tiles = new Uint8Array(this.map.tiles);
    this.thp = new Int8Array(this.tiles.length);
    for (var i = 0; i < this.tiles.length; i++) this.thp[i] = D.TILE_HP[this.tiles[i]] || 0;
    this.mode = D.MODES[opts.mode] ? opts.mode : 'ffa';
    this.M = D.MODES[this.mode];
    this.limit = opts.limit != null ? opts.limit : this.M.defLimit;
    this.timeLimit = opts.timeLimit != null ? opts.timeLimit : this.M.time;
    this.diff = D.DIFFICULTY[opts.diff] ? opts.diff : 'normal';
    this.rand = U.rng(opts.seed || 1);
    this.t = 0;
    this.phase = 'countdown';
    this.phaseT = opts.countdown != null ? opts.countdown : 3;
    this.tanks = []; this.bullets = []; this.mines = []; this.powerups = [];
    this.nextId = 1;
    this.teamScore = [0, 0];
    this.zoneOwner = -1; this.zoneAcc = 0; this.zoneContested = false;
    this.wave = 0; this.waveT = 0; this.waveQueue = 0; this.waveSpawnT = 0;
    var rnd = this.rand;
    this.padT = this.map.pads.map(function () { return 3 + rnd() * 4; });
    this.winner = null;
    this.events = [];
    this.inputs = {};
    this.brains = {};
    this.dirtyTiles = [];
    this.tileVer = 0;
  }

  var P = World.prototype;

  // ------------------------------------------------------------------ karolar
  P.tileAt = function (x, y) {
    var tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) return T.STEEL;
    return this.tiles[ty * this.map.w + tx];
  };
  P.indexAt = function (x, y) {
    var tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) return -1;
    return ty * this.map.w + tx;
  };
  P.bulletSolid = function (x, y) { return D.BULLET_SOLID[this.tileAt(x, y)]; };
  P.tankSolid = function (x, y) { return D.TANK_SOLID[this.tileAt(x, y)]; };

  /** Bir karoya hasar verir; kırılırsa zemine döner. */
  P.damageTile = function (i, amount, by) {
    if (i < 0) return false;
    var t = this.tiles[i];
    if (t !== T.BRICK && t !== T.CRATE) return false;
    this.thp[i] = Math.max(0, this.thp[i] - amount);
    var x = (i % this.map.w + 0.5) * TILE, y = (Math.floor(i / this.map.w) + 0.5) * TILE;
    if (this.thp[i] <= 0) {
      this.tiles[i] = T.FLOOR;
      this.push({ e: 'break', i: i, x: x, y: y, k: t });
      var tank = this.tankById(by);
      if (tank) tank.walls = (tank.walls || 0) + 1;
      if (t === T.CRATE && this.rand() < 0.4) this.spawnPowerup(x, y, -1);
    } else {
      this.push({ e: 'chip', i: i, x: x, y: y, k: t });
    }
    this.dirtyTiles.push(i); this.tileVer++;
    return true;
  };

  // ------------------------------------------------------------------ olaylar
  P.push = function (ev) { if (this.events.length < 400) this.events.push(ev); };
  P.takeEvents = function () { var e = this.events; this.events = []; return e; };

  // ------------------------------------------------------------------ oyuncular
  P.tankById = function (id) { for (var i = 0; i < this.tanks.length; i++) if (this.tanks[i].id === id) return this.tanks[i]; return null; };
  P.tankByPid = function (pid) { for (var i = 0; i < this.tanks.length; i++) if (this.tanks[i].pid === pid) return this.tanks[i]; return null; };

  P.teamCounts = function () {
    var c = [0, 0];
    this.tanks.forEach(function (t) { if (t.team === 0 || t.team === 1) c[t.team]++; });
    return c;
  };

  /** Oyuncu ya da bot ekler. p = { pid, name, team, cls, bot, diff } */
  P.addPlayer = function (p) {
    var existing = this.tankByPid(p.pid);
    if (existing) return existing;
    var C = D.CLASSES[p.cls] || D.CLASSES.striker;
    var team = -1;
    if (this.M.coop) team = p.bot ? 1 : 0;
    else if (this.M.teams) {
      var c = this.teamCounts();
      team = (p.team === 0 || p.team === 1) ? p.team : (c[0] <= c[1] ? 0 : 1);
    }
    var used = {}; this.tanks.forEach(function (t) { used[t.color] = 1; });
    var color = 0; while (used[color] && color < 7) color++;
    var t = {
      id: this.nextId++, pid: String(p.pid), name: String(p.name || '').slice(0, 24), team: team, cls: C.id, bot: Boolean(p.bot),
      diff: p.diff || this.diff, color: color,
      x: 0, y: 0, a: 0, tur: 0, vx: 0, vy: 0, rev: false,
      hp: C.hp, maxHp: C.hp, alive: false, respawn: 0, fireCd: 0, abCd: 0, shield: 0, dash: 0, buffs: {},
      kills: 0, deaths: 0, score: 0, streak: 0, lastSeq: 0,
      walls: 0, ricKills: 0, multi: 0, killTimes: [], picks: 0, zoneTime: 0, dmgDealt: 0,
      dist: 0, recoil: 0, flash: 0, hitT: 0, lastHitBy: 0, inBush: false, hpMul: p.hpMul || 1,
      waiting: false,
    };
    if (t.hpMul !== 1) { t.maxHp = Math.round(C.hp * t.hpMul); t.hp = t.maxHp; }
    this.tanks.push(t);
    // Kip devam ederken katılan: dalga kipinde insanlar bir sonraki dalgayı bekler.
    if (this.M.coop && !t.bot && this.wave > 0 && this.phase === 'play') { t.waiting = true; t.respawn = -1; }
    else t.respawn = this.phase === 'play' ? 0.5 : 0;
    if (this.phase !== 'play' || t.respawn === 0) this.spawnTank(t);
    return t;
  };

  P.removePlayer = function (pid) {
    var t = this.tankByPid(pid);
    if (!t) return;
    this.tanks.splice(this.tanks.indexOf(t), 1);
    delete this.inputs[pid]; delete this.brains[pid];
    this.mines = this.mines.filter(function (m) { return m.owner !== t.id; });
    this.push({ e: 'leave', id: t.id, name: t.name });
  };

  P.setInput = function (pid, input) { this.inputs[pid] = input; };

  P.spawnPoints = function (t) {
    var sp = this.map.spawns;
    if (t.team === 0 || t.team === 1) return sp[t.team];
    return sp[0].concat(sp[1]);
  };

  /** Doğuş noktası: düşmanlara en uzak, üstünde kimse olmayan nokta. */
  P.spawnTank = function (t) {
    var pts = this.spawnPoints(t); var self = this;
    var best = null, bestScore = -1;
    pts.forEach(function (p) {
      var minD = 1e9, blocked = false;
      self.tanks.forEach(function (o) {
        if (o === t || !o.alive) return;
        var d = U.dist(p.x, p.y, o.x, o.y);
        if (d < 40) blocked = true;
        if (o.team !== t.team || t.team < 0) minD = Math.min(minD, d);
      });
      var score = (blocked ? 0 : 1e6) + minD + self.rand() * 60;
      if (score > bestScore) { bestScore = score; best = p; }
    });
    best = best || { x: this.map.width / 2, y: this.map.height / 2, a: 0 };
    if (t.nextCls && D.CLASSES[t.nextCls]) { t.cls = t.nextCls; t.nextCls = null; }
    var C = D.CLASSES[t.cls];
    t.x = best.x; t.y = best.y; t.a = best.a; t.tur = best.a; t.vx = 0; t.vy = 0;
    t.maxHp = Math.round(C.hp * (t.hpMul || 1)); t.hp = t.maxHp; t.alive = true; t.respawn = 0; t.waiting = false;
    t.fireCd = 0.4; t.abCd = Math.min(t.abCd, 1); t.shield = this.phase === 'play' ? SPAWN_SHIELD : 0; t.dash = 0; t.buffs = {};
    t.streak = 0;
    this.push({ e: 'spawn', id: t.id, x: t.x, y: t.y });
  };

  // ------------------------------------------------------------------ hareket
  /** Tankı girişe göre hareket ettirir. Host ve istemci tahmini aynı işlevi kullanır. */
  P.moveTank = function (t, input, dt, frozen) {
    var C = D.CLASSES[t.cls];
    var mx = input.mx || 0, my = input.my || 0;
    var m = U.len(mx, my);
    if (m > 1) { mx /= m; my /= m; m = 1; }
    var speed = C.speed * (t.buffs.speed > 0 ? D.POWERUPS.speed.mult : 1) * (t.dash > 0 ? 2.5 : 1);
    var tvx = 0, tvy = 0;
    if (!frozen && m > 0.12) {
      var target = Math.atan2(my, mx);
      var d = Math.abs(U.angDiff(t.a, target));
      // Geri vites: hedef arkadaysa gövde dönmeden geri gider (eşik histerezisli).
      if (!t.rev && d > 2.15) t.rev = true;
      else if (t.rev && d < 1.2) t.rev = false;
      var hull = t.rev ? U.wrap(target + Math.PI) : target;
      t.a = U.turnTo(t.a, hull, C.turn * dt * (t.dash > 0 ? 1.4 : 1));
      var align = Math.cos(U.angDiff(t.a, hull));
      var drive = speed * m * (align > 0 ? 0.25 + 0.75 * align * align : 0);
      var dir = t.rev ? -0.8 : 1;
      tvx = Math.cos(t.a) * drive * dir; tvy = Math.sin(t.a) * drive * dir;
    }
    var k = Math.min(1, dt * (m > 0.12 ? 9 : 12));
    t.vx += (tvx - t.vx) * k; t.vy += (tvy - t.vy) * k;
    if (Math.abs(t.vx) < 0.5 && Math.abs(t.vy) < 0.5 && m <= 0.12) { t.vx = 0; t.vy = 0; }
    var ox = t.x, oy = t.y;
    t.x += t.vx * dt; t.y += t.vy * dt;
    this.resolveTiles(t);
    var moved = U.len(t.x - ox, t.y - oy);
    t.dist += moved * (t.rev ? -1 : 1);
    if (input.aim !== null && input.aim !== undefined && isFinite(input.aim)) t.tur = U.turnTo(t.tur, input.aim, 16 * dt);
    else if (m > 0.12) t.tur = U.turnTo(t.tur, t.a + (t.rev ? Math.PI : 0), 6 * dt);
    return moved;
  };

  /** Daire ile karo çakışmalarını çözer: en yakın noktadan dışarı iter, köşelerde kayar. */
  P.resolveTiles = function (t) {
    var r = D.CLASSES[t.cls].radius;
    for (var it = 0; it < 3; it++) {
      var any = false;
      var x0 = Math.floor((t.x - r) / TILE), x1 = Math.floor((t.x + r) / TILE);
      var y0 = Math.floor((t.y - r) / TILE), y1 = Math.floor((t.y + r) / TILE);
      for (var ty = y0; ty <= y1; ty++) {
        for (var tx = x0; tx <= x1; tx++) {
          var solid = (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) ? true : D.TANK_SOLID[this.tiles[ty * this.map.w + tx]];
          if (!solid) continue;
          var rx = tx * TILE, ry = ty * TILE;
          var nx = U.clamp(t.x, rx, rx + TILE), ny = U.clamp(t.y, ry, ry + TILE);
          var dx = t.x - nx, dy = t.y - ny; var d2 = dx * dx + dy * dy;
          if (d2 >= r * r) continue;
          any = true;
          if (d2 > 1e-6) {
            var d = Math.sqrt(d2); var push = r - d + 0.01;
            t.x += dx / d * push; t.y += dy / d * push;
          } else {
            // Merkez karonun içinde: en kısa kenardan çık.
            var left = t.x - rx, right = rx + TILE - t.x, top = t.y - ry, bottom = ry + TILE - t.y;
            var mn = Math.min(left, right, top, bottom);
            if (mn === left) t.x = rx - r - 0.01; else if (mn === right) t.x = rx + TILE + r + 0.01;
            else if (mn === top) t.y = ry - r - 0.01; else t.y = ry + TILE + r + 0.01;
          }
        }
      }
      if (!any) break;
    }
  };

  P.separateTanks = function () {
    var ts = this.tanks;
    for (var i = 0; i < ts.length; i++) {
      var a = ts[i]; if (!a.alive) continue;
      for (var j = i + 1; j < ts.length; j++) {
        var b = ts[j]; if (!b.alive) continue;
        var ra = D.CLASSES[a.cls].radius, rb = D.CLASSES[b.cls].radius;
        var dx = b.x - a.x, dy = b.y - a.y; var d = U.len(dx, dy); var min = ra + rb;
        if (d >= min) continue;
        if (d < 0.001) { dx = 1; dy = 0; d = 1; }
        var push = (min - d) / 2;
        a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
        this.resolveTiles(a); this.resolveTiles(b);
      }
    }
  };

  // ------------------------------------------------------------------ ateş
  P.fire = function (t) {
    var C = D.CLASSES[t.cls];
    var angles = t.buffs.spread > 0 ? [-0.2, 0, 0.2] : [0];
    for (var i = 0; i < angles.length; i++) this.spawnBullet(t, t.tur + angles[i], 1);
    t.fireCd = C.fire * (t.buffs.rapid > 0 ? D.POWERUPS.rapid.mult : 1);
    t.recoil = C.recoil; t.flash = 0.09;
    var mz = C.radius + 12;
    this.push({ e: 'shot', id: t.id, x: t.x + Math.cos(t.tur) * mz, y: t.y + Math.sin(t.tur) * mz, a: t.tur, c: t.cls, h: t.buffs.heavy > 0 ? 1 : 0 });
  };

  P.spawnBullet = function (t, ang, dmgMul) {
    var C = D.CLASSES[t.cls];
    var heavy = t.buffs.heavy > 0;
    var b = {
      id: this.nextId++, owner: t.id, team: t.team, x: t.x, y: t.y,
      vx: Math.cos(ang) * C.bulletSpeed, vy: Math.sin(ang) * C.bulletSpeed,
      r: C.bulletR * (heavy ? 1.3 : 1), dmg: Math.round(C.damage * dmgMul * (heavy ? D.POWERUPS.heavy.mult : 1)),
      bounces: C.bounces + (t.buffs.bounce > 0 ? D.POWERUPS.bounce.add : 0), bounced: 0, age: 0,
      wd: C.wallDamage + (heavy ? 2 : 0), splash: (C.splash || 0) + (heavy ? 20 : 0), cls: t.cls, heavy: heavy ? 1 : 0, boost: C.bounceBoost || 0, dead: false,
    };
    this.bullets.push(b);
    // Namlu ucuna kadar ilerlet: duvara yaslanıp ateş eden tank duvarın arkasına mermi geçiremesin.
    this.advanceBullet(b, (C.radius + 8) / C.bulletSpeed, true);
    return b;
  };

  P.useAbility = function (t) {
    var C = D.CLASSES[t.cls];
    t.abCd = C.abilityCd;
    if (C.ability === 'dash') { t.dash = 0.38; }
    else if (C.ability === 'salvo') {
      for (var i = -2; i <= 2; i++) this.spawnBullet(t, t.tur + i * 0.17, 0.75);
      t.recoil = C.recoil * 2; t.flash = 0.12;
    } else if (C.ability === 'shield') { t.shield = Math.max(t.shield, 2.6); }
    else if (C.ability === 'mine') {
      var own = this.mines.filter(function (m) { return m.owner === t.id; });
      if (own.length >= C.maxMines) this.mines.splice(this.mines.indexOf(own[0]), 1);
      var back = C.radius + 10;
      var mx = t.x - Math.cos(t.a) * back, my = t.y - Math.sin(t.a) * back;
      if (this.tankSolid(mx, my)) { mx = t.x; my = t.y; }
      this.mines.push({ id: this.nextId++, owner: t.id, team: t.team, x: mx, y: my, arm: 0.8, life: 45 });
    }
    this.push({ e: 'ab', id: t.id, k: C.ability, x: t.x, y: t.y });
  };

  // ------------------------------------------------------------------ mermiler
  /**
   * Mermiyi dt kadar ilerletir. auth = host: duvar hasarı, tank isabeti, mermi çarpışması.
   * auth değilse (istemci) yalnız görsel: seker, duvara ya da tanka değince kaybolur.
   */
  P.advanceBullet = function (b, dt, auth) {
    var speed = U.len(b.vx, b.vy);
    var steps = Math.max(1, Math.ceil(speed * dt / 5));
    var h = dt / steps;
    for (var s = 0; s < steps && !b.dead; s++) {
      var nx = b.x + b.vx * h, ny = b.y + b.vy * h;
      if (this.bulletSolid(nx, ny)) {
        var ti = this.indexAt(nx, ny);
        var tt = ti < 0 ? T.STEEL : this.tiles[ti];
        if (tt === T.STEEL) {
          if (b.bounces > 0) {
            var sx = this.bulletSolid(nx, b.y), sy = this.bulletSolid(b.x, ny);
            if (sx) b.vx = -b.vx;
            if (sy) b.vy = -b.vy;
            if (!sx && !sy) { b.vx = -b.vx; b.vy = -b.vy; }
            b.bounces--; b.bounced++;
            if (b.boost) b.dmg = Math.round(b.dmg * (1 + b.boost));
            if (auth) this.push({ e: 'ric', x: b.x, y: b.y, id: b.id });
            continue;
          }
          this.explodeBullet(b, auth, -1);
        } else {
          if (auth) this.damageTile(ti, b.wd, b.owner);
          this.explodeBullet(b, auth, ti);
        }
        return;
      }
      b.x = nx; b.y = ny;
      // Tank isabeti
      for (var i = 0; i < this.tanks.length; i++) {
        var t = this.tanks[i];
        if (!t.alive) continue;
        if (t.id === b.owner && b.bounced === 0) continue;
        if (t.id !== b.owner && b.team >= 0 && t.team === b.team) continue;
        var rr = D.CLASSES[t.cls].radius + b.r;
        if (U.dist2(b.x, b.y, t.x, t.y) < rr * rr) {
          if (auth) this.damageTank(t, t.id === b.owner ? Math.round(b.dmg / 2) : b.dmg, b.owner, b);
          this.explodeBullet(b, auth, -1, t);
          return;
        }
      }
      // Mayınlar mermiyle patlar
      if (auth) {
        for (var m = 0; m < this.mines.length; m++) {
          var mine = this.mines[m];
          if (mine.arm <= 0 && U.dist2(b.x, b.y, mine.x, mine.y) < 196) { this.detonateMine(mine); b.dead = true; return; }
        }
      }
    }
    b.age += dt;
  };

  P.explodeBullet = function (b, auth, tileIndex, hitTank) {
    if (b.dead) return;
    b.dead = true;
    if (!auth) return;
    this.push({ e: 'boom', x: b.x, y: b.y, s: b.splash ? 2 : 1, t: hitTank ? 1 : 0 });
    if (b.splash) this.splash(b.x, b.y, b.splash, Math.round(b.dmg * 0.35), b.owner, b.wd > 2 ? 1 : 0, hitTank, tileIndex);
  };

  /** Alan hasarı: yakındaki tanklara azalan hasar, tuğlalara hasar. */
  P.splash = function (x, y, radius, dmg, owner, wallDmg, exceptTank, exceptTile) {
    var self = this;
    var ownerT = this.tankById(owner);
    this.tanks.forEach(function (t) {
      if (!t.alive || t === exceptTank || t.id === owner) return;
      if (ownerT && t.team >= 0 && t.team === ownerT.team) return;
      var d = U.dist(x, y, t.x, t.y) - D.CLASSES[t.cls].radius;
      if (d < radius) self.damageTank(t, Math.round(dmg * (1 - Math.max(0, d) / radius)), owner, null);
    });
    if (wallDmg > 0) {
      var r = Math.ceil(radius / TILE);
      var cx = Math.floor(x / TILE), cy = Math.floor(y / TILE);
      for (var ty = cy - r; ty <= cy + r; ty++) for (var tx = cx - r; tx <= cx + r; tx++) {
        if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) continue;
        var i = ty * this.map.w + tx;
        if (i === exceptTile) continue;
        if (U.circleRect(x, y, radius, tx * TILE, ty * TILE, TILE, TILE)) this.damageTile(i, wallDmg, owner);
      }
    }
  };

  P.clashBullets = function () {
    var bs = this.bullets;
    for (var i = 0; i < bs.length; i++) {
      var a = bs[i]; if (a.dead) continue;
      for (var j = i + 1; j < bs.length; j++) {
        var b = bs[j]; if (b.dead || b.owner === a.owner) continue;
        var rr = a.r + b.r + 2;
        if (U.dist2(a.x, a.y, b.x, b.y) < rr * rr) {
          a.dead = true; b.dead = true;
          this.push({ e: 'clash', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          break;
        }
      }
    }
  };

  // ------------------------------------------------------------------ hasar ve ölüm
  P.damageTank = function (t, dmg, by, bullet) {
    if (!t.alive || dmg <= 0) return;
    if (this.phase !== 'play') return;
    if (t.shield > 0 || t.buffs.shield > 0) { this.push({ e: 'block', id: t.id, x: t.x, y: t.y }); return; }
    t.hp -= dmg; t.hitT = 0.18; t.lastHitBy = by;
    var att = this.tankById(by);
    if (att && att !== t) att.dmgDealt += dmg;
    this.push({ e: 'hit', id: t.id, x: t.x, y: t.y, d: dmg, by: by });
    if (t.hp <= 0) this.killTank(t, by, bullet);
  };

  P.killTank = function (t, by, bullet) {
    t.hp = 0; t.alive = false; t.deaths++; t.streak = 0;
    t.vx = 0; t.vy = 0;
    var att = this.tankById(by);
    var ric = Boolean(bullet && bullet.bounced > 0);
    if (this.M.coop) {
      t.respawn = -1; t.waiting = !t.bot;
    } else t.respawn = RESPAWN;
    if (att && att !== t && (att.team < 0 || att.team !== t.team)) {
      att.kills++; att.streak++; att.score++;
      if (ric) att.ricKills++;
      att.killTimes.push(this.t);
      att.killTimes = att.killTimes.filter(function (x) { return this.t - x <= 4.5; }, this);
      att.multi = Math.max(att.multi, att.killTimes.length);
      if (this.mode === 'team' && att.team >= 0) this.teamScore[att.team]++;
      if (this.mode === 'waves' && att.team === 0) this.teamScore[0]++;
    } else if (att === t || !att) {
      if (this.mode === 'ffa') t.score = Math.max(0, t.score - 1);
    }
    this.push({ e: 'kill', k: att ? att.id : 0, v: t.id, r: ric ? 1 : 0, x: t.x, y: t.y, c: t.cls });
    this.mines = this.mines.filter(function (m) { return m.owner !== t.id || !t.bot; });
  };

  P.detonateMine = function (mine) {
    var i = this.mines.indexOf(mine);
    if (i >= 0) this.mines.splice(i, 1);
    this.push({ e: 'boom', x: mine.x, y: mine.y, s: 3, t: 0 });
    this.splash(mine.x, mine.y, MINE_RADIUS, MINE_DAMAGE, mine.owner, 2, null, -1);
  };

  // ------------------------------------------------------------------ güçlendiriciler
  P.spawnPowerup = function (x, y, pad, type) {
    type = type || this.pickPowerup();
    var p = { id: this.nextId++, type: type, x: x, y: y, pad: pad, life: pad >= 0 ? -1 : 16 };
    this.powerups.push(p);
    this.push({ e: 'pu', x: x, y: y, k: type });
    return p;
  };
  P.pickPowerup = function () {
    var w = this.mode === 'waves' ? { repair: 4, speed: 2, rapid: 3, spread: 3, bounce: 2, shield: 2, heavy: 2 }
      : { repair: 3, speed: 2, rapid: 2, spread: 2, bounce: 2, shield: 2, heavy: 2 };
    var total = 0; var k; for (k in w) total += w[k];
    var r = this.rand() * total;
    for (k in w) { r -= w[k]; if (r <= 0) return k; }
    return 'repair';
  };
  P.applyPowerup = function (t, p) {
    var def = D.POWERUPS[p.type];
    if (p.type === 'repair') t.hp = Math.min(t.maxHp, t.hp + def.heal);
    else if (p.type === 'shield') t.shield = Math.max(t.shield, def.time);
    else t.buffs[p.type] = def.time;
    t.picks |= 1 << D.POWERUP_IDS.indexOf(p.type);
    this.push({ e: 'pick', id: t.id, k: p.type, x: p.x, y: p.y });
  };

  // ------------------------------------------------------------------ adım
  P.step = function (dt) {
    if (this.phase === 'countdown') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) { this.phase = 'play'; this.phaseT = 0; this.push({ e: 'go' }); if (this.M.coop) this.startWave(1); }
    } else if (this.phase === 'play') this.t += dt;
    else this.phaseT += dt;

    if (TA.Bot && this.phase !== 'end') TA.Bot.thinkAll(this, dt);

    var play = this.phase === 'play';
    var i, t;
    for (i = 0; i < this.tanks.length; i++) {
      t = this.tanks[i];
      if (!t.alive) {
        if (play && t.respawn > 0) { t.respawn -= dt; if (t.respawn <= 0) { t.respawn = 0; this.spawnTank(t); } }
        continue;
      }
      var input = this.inputs[t.pid] || NOINPUT;
      t.fireCd -= dt; t.abCd -= dt; t.shield = Math.max(0, t.shield - dt); t.dash = Math.max(0, t.dash - dt);
      t.recoil *= Math.pow(0.002, dt); t.flash = Math.max(0, t.flash - dt); t.hitT = Math.max(0, t.hitT - dt);
      for (var k in t.buffs) { t.buffs[k] -= dt; if (t.buffs[k] <= 0) delete t.buffs[k]; }
      if (input.seq) t.lastSeq = input.seq;
      this.moveTank(t, input, dt, this.phase === 'countdown');
      if (play && input.fire && t.fireCd <= 0) this.fire(t);
      if (play && input.ab && t.abCd <= 0) this.useAbility(t);
      t.inBush = this.tileAt(t.x, t.y) === T.BUSH;
    }
    this.separateTanks();

    for (i = 0; i < this.bullets.length; i++) {
      var b = this.bullets[i];
      if (!b.dead) this.advanceBullet(b, dt, true);
      if (!b.dead && b.age > MAX_BULLET_AGE) { b.dead = true; this.push({ e: 'fizz', x: b.x, y: b.y }); }
    }
    this.clashBullets();
    this.bullets = this.bullets.filter(function (x) { return !x.dead; });

    // Mayınlar
    for (i = this.mines.length - 1; i >= 0; i--) {
      var m = this.mines[i];
      if (!m) continue;
      m.arm -= dt; m.life -= dt;
      if (m.life <= 0) { this.mines.splice(i, 1); continue; }
      if (m.arm > 0 || !play) continue;
      for (var j = 0; j < this.tanks.length; j++) {
        var o = this.tanks[j];
        if (!o.alive || o.id === m.owner || (m.team >= 0 && o.team === m.team)) continue;
        var tr = D.CLASSES[o.cls].radius + MINE_TRIGGER;
        if (U.dist2(o.x, o.y, m.x, m.y) < tr * tr) { this.detonateMine(m); break; }
      }
    }

    // Güçlendiriciler
    if (play) {
      for (i = 0; i < this.map.pads.length; i++) {
        var occupied = this.powerups.some(function (p) { return p.pad === i; });
        if (occupied) continue;
        this.padT[i] -= dt;
        if (this.padT[i] <= 0) { this.spawnPowerup(this.map.pads[i].x, this.map.pads[i].y, i); this.padT[i] = 10 + this.rand() * 6; }
      }
      for (i = this.powerups.length - 1; i >= 0; i--) {
        var p = this.powerups[i];
        if (p.life > 0) { p.life -= dt; if (p.life <= 0) { this.powerups.splice(i, 1); continue; } }
        for (j = 0; j < this.tanks.length; j++) {
          var tk = this.tanks[j];
          if (tk.alive && U.dist2(tk.x, tk.y, p.x, p.y) < 26 * 26) { this.applyPowerup(tk, p); this.powerups.splice(i, 1); break; }
        }
      }
    }

    if (play) this.updateMode(dt);
  };

  // ------------------------------------------------------------------ kipler
  P.updateMode = function (dt) {
    if (this.mode === 'zone') {
      var z = this.map.zone; var n = [0, 0];
      this.tanks.forEach(function (t) {
        if (t.alive && t.team >= 0 && U.dist2(t.x, t.y, z.x, z.y) < z.r * z.r) { n[t.team]++; t.zoneTime += dt; }
      });
      var owner = n[0] > 0 && n[1] === 0 ? 0 : n[1] > 0 && n[0] === 0 ? 1 : -1;
      this.zoneContested = n[0] > 0 && n[1] > 0;
      if (owner !== this.zoneOwner && owner >= 0) this.push({ e: 'zone', team: owner });
      if (owner >= 0) {
        this.zoneOwner = owner;
        this.zoneAcc += dt * (1 + 0.25 * (n[owner] - 1));
        while (this.zoneAcc >= 1) { this.zoneAcc -= 1; this.teamScore[owner]++; }
      } else if (!this.zoneContested) this.zoneAcc = Math.max(0, this.zoneAcc - dt);
    }
    if (this.mode === 'waves') this.updateWaves(dt);

    // Bitiş
    var win = null;
    if (this.mode === 'ffa') {
      var top = this.tanks.slice().sort(function (a, b) { return b.score - a.score; });
      if (top[0] && top[0].score >= this.limit) win = { tank: top[0].id };
      else if (this.timeLimit > 0 && this.t >= this.timeLimit) win = top[0] && (!top[1] || top[0].score > top[1].score) ? { tank: top[0].id } : { draw: true };
    } else if (this.mode === 'team' || this.mode === 'zone') {
      if (this.teamScore[0] >= this.limit || this.teamScore[1] >= this.limit) win = { team: this.teamScore[0] >= this.limit ? 0 : 1 };
      else if (this.timeLimit > 0 && this.t >= this.timeLimit) win = this.teamScore[0] === this.teamScore[1] ? { draw: true } : { team: this.teamScore[0] > this.teamScore[1] ? 0 : 1 };
    } else if (this.mode === 'waves') {
      var humans = this.tanks.filter(function (t) { return !t.bot; });
      if (humans.length && this.wave > 0 && humans.every(function (t) { return !t.alive; })) win = { wave: this.wave };
    }
    if (win) this.end(win);
  };

  P.end = function (win) {
    this.phase = 'end'; this.phaseT = 0; this.winner = win;
    this.push({ e: 'end', w: win });
  };

  /** Dalga kipinde her dalganın bot sayısı ve gücü. */
  P.waveSpec = function (n) {
    var count = Math.min(2 + n, 11);
    var diff = n <= 2 ? 'easy' : n <= 6 ? 'normal' : 'hard';
    var pool = n <= 1 ? ['scout', 'striker'] : n <= 3 ? ['scout', 'striker', 'ricochet'] : ['scout', 'striker', 'ricochet', 'bastion'];
    return { count: count, diff: diff, pool: pool, hpMul: 1 + Math.max(0, n - 4) * 0.06 };
  };

  P.startWave = function (n) {
    this.wave = n; this.waveT = 0;
    var spec = this.waveSpec(n);
    this.waveQueue = spec.count; this.waveSpawnT = 0.6;
    var self = this;
    // Bekleyen insanları dirilt, yaşayanları biraz onar.
    this.tanks.forEach(function (t) {
      if (t.bot) return;
      if (!t.alive) self.spawnTank(t);
      else t.hp = Math.min(t.maxHp, t.hp + 40);
    });
    this.push({ e: 'wave', n: n });
  };

  P.updateWaves = function (dt) {
    if (this.wave === 0) return;
    if (this.waveQueue > 0) {
      this.waveSpawnT -= dt;
      if (this.waveSpawnT <= 0) {
        var spec = this.waveSpec(this.wave);
        this.waveSpawnT = 0.9;
        this.waveQueue--;
        this.botSeq = (this.botSeq || 0) + 1;
        this.addPlayer({ pid: 'wave:' + this.wave + ':' + this.botSeq, name: '', bot: true, cls: this.rand.pick(spec.pool), diff: spec.diff, hpMul: spec.hpMul });
      }
      return;
    }
    // Ölü botları kaldır
    for (var i = this.tanks.length - 1; i >= 0; i--) {
      var t = this.tanks[i];
      if (t.bot && t.team === 1 && !t.alive) { this.tanks.splice(i, 1); delete this.brains[t.pid]; delete this.inputs[t.pid]; }
    }
    var botsAlive = this.tanks.some(function (x) { return x.bot && x.team === 1; });
    if (!botsAlive) {
      this.waveT += dt;
      if (this.waveT >= 4.5) this.startWave(this.wave + 1);
      else if (this.waveT - dt <= 0) this.push({ e: 'clear', n: this.wave });
    }
  };

  // ------------------------------------------------------------------ istemci görsel adımı
  /** İstemci tarafı: mermiler görsel olarak ilerler, zamanlayıcılar azalır. Hasar yok. */
  P.stepVisual = function (dt) {
    if (this.phase === 'play') this.t += dt;
    else if (this.phase === 'countdown') this.phaseT = Math.max(0, this.phaseT - dt);
    for (var i = 0; i < this.bullets.length; i++) { var b = this.bullets[i]; if (!b.dead) this.advanceBullet(b, dt, false); }
    this.bullets = this.bullets.filter(function (x) { return !x.dead; });
    this.tanks.forEach(function (t) {
      t.recoil *= Math.pow(0.002, dt); t.flash = Math.max(0, t.flash - dt); t.hitT = Math.max(0, t.hitT - dt);
      t.shield = Math.max(0, t.shield - dt); t.dash = Math.max(0, t.dash - dt);
      if (!t.alive && t.respawn > 0) t.respawn = Math.max(0, t.respawn - dt);
      t.fireCd -= dt; t.abCd -= dt;
    });
    this.mines.forEach(function (m) { m.arm -= dt; });
  };

  // ------------------------------------------------------------------ anlık görüntü
  var r1 = function (v) { return Math.round(v * 10) / 10; };
  var r2 = function (v) { return Math.round(v * 100) / 100; };

  /** Tüm dünya durumu, kısa JSON. Hem ağ hem host devri için yeterli. */
  P.snapshot = function () {
    var td = [];
    for (var i = 0; i < this.tiles.length; i++) {
      var orig = this.map.tiles[i];
      if (this.tiles[i] !== orig || this.thp[i] !== (D.TILE_HP[orig] || 0)) td.push(i, this.thp[i]);
    }
    var buffs = function (b) { var o = {}; for (var k in b) o[k] = r1(b[k]); return o; };
    return {
      v: 1, map: this.mapId, mode: this.mode, lim: this.limit, tl: this.timeLimit, df: this.diff,
      ph: this.phase, pt: r2(this.phaseT), t: r2(this.t), ts: this.teamScore.slice(), zo: this.zoneOwner, za: r2(this.zoneAcc), zc: this.zoneContested ? 1 : 0,
      wv: this.wave, wt: r2(this.waveT), wq: this.waveQueue, wst: r2(this.waveSpawnT), bs: this.botSeq || 0, nid: this.nextId, win: this.winner,
      rs: this.rand.state(), pd: this.padT.map(r1), td: td,
      tk: this.tanks.map(function (t) {
        return [t.id, t.pid, t.name, t.team, t.cls, t.bot ? 1 : 0, t.color, r1(t.x), r1(t.y), r2(t.a), r2(t.tur), r1(t.vx), r1(t.vy),
          t.hp, t.maxHp, t.alive ? 1 : 0, r1(t.respawn), r2(t.fireCd), r1(t.abCd), r1(t.shield), r2(t.dash), buffs(t.buffs),
          t.kills, t.deaths, t.score, t.streak, t.lastSeq, t.rev ? 1 : 0, t.diff, t.hpMul, t.waiting ? 1 : 0, r1(t.zoneTime), t.walls, t.picks, t.ricKills, t.multi, t.dmgDealt, t.nextCls || null];
      }),
      bl: this.bullets.map(function (b) { return [b.id, b.owner, b.team, r1(b.x), r1(b.y), r1(b.vx), r1(b.vy), b.r, b.dmg, b.bounces, b.bounced, r2(b.age), b.wd, b.splash, b.cls, b.heavy, b.boost]; }),
      mn: this.mines.map(function (m) { return [m.id, m.owner, m.team, r1(m.x), r1(m.y), r2(m.arm), r1(m.life)]; }),
      pu: this.powerups.map(function (p) { return [p.id, p.type, r1(p.x), r1(p.y), p.pad, r1(p.life)]; }),
    };
  };

  /** Anlık görüntüyü bu dünyaya uygular. Harita farklıysa karolar baştan kurulur. */
  P.applySnapshot = function (s) {
    if (!s || s.v !== 1) return false;
    if (s.map !== this.mapId) {
      var fresh = new World({ map: s.map, mode: s.mode });
      this.mapId = fresh.mapId; this.map = fresh.map; this.tiles = fresh.tiles; this.thp = fresh.thp;
      this.dirtyTiles.push(-1);
    }
    this.mode = s.mode; this.M = D.MODES[s.mode] || D.MODES.ffa; this.limit = s.lim; this.timeLimit = s.tl; this.diff = s.df;
    this.phase = s.ph; this.phaseT = s.pt; this.t = s.t; this.teamScore = s.ts.slice(); this.zoneOwner = s.zo; this.zoneAcc = s.za; this.zoneContested = Boolean(s.zc);
    this.wave = s.wv; this.waveT = s.wt; this.waveQueue = s.wq; this.waveSpawnT = s.wst; this.botSeq = s.bs; this.nextId = Math.max(this.nextId, s.nid); this.winner = s.win;
    this.rand.setState(s.rs); this.padT = s.pd.slice();
    // Karolar: önce özgün harita, sonra farklar.
    var changed = {};
    for (var j = 0; j < s.td.length; j += 2) changed[s.td[j]] = s.td[j + 1];
    for (var i = 0; i < this.tiles.length; i++) {
      var orig = this.map.tiles[i]; var hp = changed[i] !== undefined ? changed[i] : (D.TILE_HP[orig] || 0);
      var type = (orig === T.BRICK || orig === T.CRATE) && hp <= 0 ? T.FLOOR : orig;
      if (this.tiles[i] !== type || this.thp[i] !== hp) { this.tiles[i] = type; this.thp[i] = hp; this.dirtyTiles.push(i); this.tileVer++; }
    }
    var prev = {}; this.tanks.forEach(function (t) { prev[t.id] = t; });
    this.tanks = s.tk.map(function (a) {
      var t = prev[a[0]] || { dist: 0, recoil: 0, flash: 0, hitT: 0, killTimes: [], lastHitBy: 0, inBush: false };
      t.id = a[0]; t.pid = a[1]; t.name = a[2]; t.team = a[3]; t.cls = a[4]; t.bot = Boolean(a[5]); t.color = a[6];
      t.x = a[7]; t.y = a[8]; t.a = a[9]; t.tur = a[10]; t.vx = a[11]; t.vy = a[12];
      if (t.hp !== undefined && a[13] < t.hp) t.hitT = 0.18;
      t.hp = a[13]; t.maxHp = a[14]; t.alive = Boolean(a[15]); t.respawn = a[16]; t.fireCd = a[17]; t.abCd = a[18]; t.shield = a[19]; t.dash = a[20];
      t.buffs = Object.assign({}, a[21]); t.kills = a[22]; t.deaths = a[23]; t.score = a[24]; t.streak = a[25]; t.lastSeq = a[26]; t.rev = Boolean(a[27]);
      t.diff = a[28]; t.hpMul = a[29]; t.waiting = Boolean(a[30]); t.zoneTime = a[31]; t.walls = a[32]; t.picks = a[33]; t.ricKills = a[34]; t.multi = a[35]; t.dmgDealt = a[36]; t.nextCls = a[37] || null;
      return t;
    });
    var self = this;
    this.tanks.forEach(function (t) { t.inBush = self.tileAt(t.x, t.y) === T.BUSH; });
    this.bullets = s.bl.map(function (a) {
      return { id: a[0], owner: a[1], team: a[2], x: a[3], y: a[4], vx: a[5], vy: a[6], r: a[7], dmg: a[8], bounces: a[9], bounced: a[10], age: a[11], wd: a[12], splash: a[13], cls: a[14], heavy: a[15], boost: a[16] || 0, dead: false };
    });
    this.mines = s.mn.map(function (a) { return { id: a[0], owner: a[1], team: a[2], x: a[3], y: a[4], arm: a[5], life: a[6] }; });
    this.powerups = s.pu.map(function (a) { return { id: a[0], type: a[1], x: a[2], y: a[3], pad: a[4], life: a[5] }; });
    return true;
  };

  World.fromSnapshot = function (s, opts) {
    var w = new World(Object.assign({ map: s.map, mode: s.mode }, opts || {}));
    w.applySnapshot(s);
    w.dirtyTiles = [-1];
    return w;
  };

  /** Sıralama: kişisel skor ya da takım. */
  P.standings = function () {
    return this.tanks.slice().sort(function (a, b) { return b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.id - b.id; });
  };

  /** Görüş hattı: iki nokta arasında mermiyi durduran karo var mı? */
  P.lineOfSight = function (ax, ay, bx, by) {
    var d = U.dist(ax, ay, bx, by); var steps = Math.ceil(d / 10);
    for (var i = 1; i < steps; i++) {
      var k = i / steps;
      if (this.bulletSolid(ax + (bx - ax) * k, ay + (by - ay) * k)) return false;
    }
    return true;
  };

  World.NOINPUT = NOINPUT;
  TA.World = World;
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);
