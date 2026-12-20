/*
 * Tank Arenası: yapay zekâ botları. Yalnız host'ta çalışır ve her bot için World.inputs'a giriş yazar.
 * Yol bulma (A*), hedef seçimi, önden nişan, mermiden kaçma, kırılabilir duvarı delme,
 * zor seviyede duvardan sektirme atışı.
 */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});
  var U = TA.U, D = TA.D;
  var TILE = D.TILE, T = D.T;
  var RANGE = { scout: 4.5, striker: 5.5, bastion: 4.2, ricochet: 6.5 };

  // ------------------------------------------------------------------ yol bulma
  /** A*: kırılabilir duvarlar pahalı ama geçilebilir (bot onları vurup açar). */
  function findPath(world, sx, sy, gx, gy) {
    var w = world.map.w, h = world.map.h;
    var start = sy * w + sx, goal = gy * w + gx;
    if (sx < 0 || sy < 0 || gx < 0 || gy < 0 || sx >= w || gx >= w || sy >= h || gy >= h) return null;
    var cost = function (i) {
      var t = world.tiles[i];
      if (t === T.STEEL || t === T.WATER) return -1;
      if (t === T.BRICK) return 1 + world.thp[i] * 2.5;
      if (t === T.CRATE) return 3;
      return 1;
    };
    if (cost(goal) < 0) return null;
    var g = new Float32Array(w * h).fill(1e9); var from = new Int32Array(w * h).fill(-1);
    var open = [start]; var inOpen = new Uint8Array(w * h); inOpen[start] = 1; g[start] = 0;
    var hf = function (i) { return Math.abs(i % w - gx) + Math.abs(Math.floor(i / w) - gy); };
    var iter = 0;
    while (open.length && iter++ < 2000) {
      var bi = 0, bf = 1e9;
      for (var k = 0; k < open.length; k++) { var f = g[open[k]] + hf(open[k]); if (f < bf) { bf = f; bi = k; } }
      var cur = open[bi]; open.splice(bi, 1); inOpen[cur] = 0;
      if (cur === goal) break;
      var cx = cur % w, cy = Math.floor(cur / w);
      var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var n = 0; n < 4; n++) {
        var nx = cx + nb[n][0], ny = cy + nb[n][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        var ni = ny * w + nx; var c = cost(ni);
        if (c < 0) continue;
        var ng = g[cur] + c;
        if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; if (!inOpen[ni]) { open.push(ni); inOpen[ni] = 1; } }
      }
    }
    if (from[goal] < 0 && goal !== start) return null;
    var path = []; var p = goal;
    while (p !== start && p >= 0) { path.push(p); p = from[p]; }
    path.reverse();
    return path;
  }

  /** Tank bu doğrultuda engelsiz gidebilir mi (gövde genişliğiyle)? */
  function clearForTank(world, ax, ay, bx, by, r) {
    var d = U.dist(ax, ay, bx, by); var steps = Math.ceil(d / 8);
    var nx = -(by - ay) / (d || 1), ny = (bx - ax) / (d || 1);
    for (var i = 1; i <= steps; i++) {
      var k = i / steps; var x = ax + (bx - ax) * k, y = ay + (by - ay) * k;
      if (world.tankSolid(x, y) || world.tankSolid(x + nx * r, y + ny * r) || world.tankSolid(x - nx * r, y - ny * r)) return false;
    }
    return true;
  }

  /** Sektirme atışı: mermi yolunu duvarlardan yansıtarak izler, hedefe değiyorsa true. */
  function traceShot(world, x, y, ang, speed, bounces, target, selfT, maxDist) {
    var vx = Math.cos(ang), vy = Math.sin(ang); var step = 7; var bounced = 0;
    var tr = D.CLASSES[target.cls].radius + 3, sr = D.CLASSES[selfT.cls].radius + 4;
    for (var d = 0; d < maxDist; d += step) {
      var nx = x + vx * step, ny = y + vy * step;
      if (world.bulletSolid(nx, ny)) {
        if (world.tileAt(nx, ny) !== T.STEEL || bounced >= bounces) return false;
        var sx = world.bulletSolid(nx, y), sy = world.bulletSolid(x, ny);
        if (sx) vx = -vx; if (sy) vy = -vy; if (!sx && !sy) { vx = -vx; vy = -vy; }
        bounced++; continue;
      }
      x = nx; y = ny;
      if (U.dist2(x, y, target.x, target.y) < tr * tr) return bounced > 0 ? 'bank' : 'direct';
      if (bounced > 0 && U.dist2(x, y, selfT.x, selfT.y) < sr * sr) return 'self';
    }
    return false;
  }

  // ------------------------------------------------------------------ beyin
  function brainFor(world, t) {
    var b = world.brains[t.pid];
    if (!b) {
      b = world.brains[t.pid] = {
        react: 0, target: 0, seen: false, lastSeen: null, lastSeenT: -99, goal: null, path: null, pathT: 0, goalKey: '',
        strafe: world.rand() < 0.5 ? 1 : -1, strafeT: 0, aimErr: 0, fireWait: 0, bankAng: null, bankT: 0,
        stuckT: 0, lastX: t.x, lastY: t.y, unstickT: 0, unstickAng: 0, dodgeT: 0, dodgeDir: 0, wander: null, wanderT: 0,
      };
    }
    return b;
  }

  function enemiesOf(world, t) {
    return world.tanks.filter(function (o) { return o.alive && o !== t && (t.team < 0 || o.team !== t.team); });
  }

  function think(world, t, dt) {
    var Df = D.DIFFICULTY[t.diff] || D.DIFFICULTY.normal;
    var C = D.CLASSES[t.cls];
    var b = brainFor(world, t);
    var rnd = world.rand;
    var input = { mx: 0, my: 0, aim: t.tur, fire: false, ab: false, seq: 0 };
    var range = (RANGE[t.cls] || 5) * TILE;

    // --- Algı: belirli aralıklarla hedef ve amaç seçimi (tepki süresi zorluğa bağlı)
    b.react -= dt;
    var target = world.tankById(b.target);
    if (target && !target.alive) { target = null; b.target = 0; }
    if (b.react <= 0) {
      b.react = Df.react * (0.7 + rnd() * 0.6);
      var best = null, bestS = 1e9;
      enemiesOf(world, t).forEach(function (e) {
        var d = U.dist(t.x, t.y, e.x, e.y);
        if (d > Df.sight * TILE) return;
        if (e.inBush && d > 2.6 * TILE && e.flash <= 0) return;
        if (!world.lineOfSight(t.x, t.y, e.x, e.y)) return;
        var s = d + e.hp * 1.2 - (e.id === b.target ? 80 : 0);
        if (s < bestS) { bestS = s; best = e; }
      });
      if (best) { target = best; b.target = best.id; b.seen = true; b.lastSeen = { x: best.x, y: best.y }; b.lastSeenT = world.t; }
      else b.seen = false;
      b.aimErr = (rnd() - 0.5) * 2 * Df.aimErr;
      chooseGoal(world, t, b, target);
    }
    if (target && b.seen) { b.lastSeen = { x: target.x, y: target.y }; }

    // --- Hareket: yol izleme
    b.pathT -= dt;
    var goal = b.goal;
    if (goal) {
      var gx = Math.floor(goal.x / TILE), gy = Math.floor(goal.y / TILE);
      var key = gx + ',' + gy;
      if (b.pathT <= 0 || key !== b.goalKey || !b.path) {
        b.path = findPath(world, Math.floor(t.x / TILE), Math.floor(t.y / TILE), gx, gy);
        b.pathT = 0.7 + rnd() * 0.3; b.goalKey = key;
      }
    }
    var moveAng = null, blockTile = -1;
    if (b.path && b.path.length) {
      // Görünen en uzak yol noktasına git (yol düzleştirme).
      var w = world.map.w; var nextIdx = 0;
      for (var k = Math.min(b.path.length - 1, 5); k >= 0; k--) {
        var pi = b.path[k]; var px = (pi % w + 0.5) * TILE, py = (Math.floor(pi / w) + 0.5) * TILE;
        if (k === 0 || clearForTank(world, t.x, t.y, px, py, C.radius * 0.9)) { nextIdx = k; break; }
      }
      var wp = b.path[nextIdx];
      var wx = (wp % w + 0.5) * TILE, wy = (Math.floor(wp / w) + 0.5) * TILE;
      if (world.tiles[wp] === T.BRICK || world.tiles[wp] === T.CRATE) blockTile = wp;
      if (U.dist2(t.x, t.y, wx, wy) < 14 * 14) b.path.splice(0, nextIdx + 1);
      else moveAng = Math.atan2(wy - t.y, wx - t.x);
    }

    var dist = target ? U.dist(t.x, t.y, target.x, target.y) : 1e9;
    if (target && b.seen) {
      // Menzilde kalır, yan yan kayar; çok yakınsa geri çekilir.
      var toT = Math.atan2(target.y - t.y, target.x - t.x);
      b.strafeT -= dt;
      if (b.strafeT <= 0) { b.strafe = rnd() < 0.5 ? 1 : -1; b.strafeT = 0.8 + rnd() * 1.4; }
      if (dist < range * 0.65) moveAng = toT + Math.PI + b.strafe * 0.6;
      else if (dist < range * 1.1) moveAng = toT + b.strafe * Math.PI / 2;
    }

    // Mermiden kaçma
    b.dodgeT -= dt;
    if (b.dodgeT <= 0) {
      for (var i = 0; i < world.bullets.length; i++) {
        var bl = world.bullets[i];
        if (bl.owner === t.id || (t.team >= 0 && bl.team === t.team)) continue;
        var rx = t.x - bl.x, ry = t.y - bl.y; var sp2 = bl.vx * bl.vx + bl.vy * bl.vy;
        var tc = (rx * bl.vx + ry * bl.vy) / sp2;
        if (tc < 0 || tc > 0.7) continue;
        var cx = bl.x + bl.vx * tc - t.x, cy = bl.y + bl.vy * tc - t.y;
        if (cx * cx + cy * cy < Math.pow(C.radius + 16, 2)) {
          if (rnd() < Df.dodge) {
            var ba = Math.atan2(bl.vy, bl.vx);
            b.dodgeDir = ba + (cx * Math.sin(ba) - cy * Math.cos(ba) > 0 ? -1 : 1) * Math.PI / 2;
            b.dodgeT = 0.35;
            if (C.ability === 'dash' && t.abCd <= 0 && rnd() < Df.dodge * 0.6) input.ab = true;
            if (C.ability === 'shield' && t.abCd <= 0 && t.hp < t.maxHp * 0.6) input.ab = true;
          } else b.dodgeT = 0.4;
          break;
        }
      }
    } else if (b.dodgeDir) moveAng = b.dodgeDir;
    if (b.dodgeT <= 0) b.dodgeDir = 0;

    // Sıkışma
    var movedSq = U.dist2(t.x, t.y, b.lastX, b.lastY);
    b.stuckT += dt;
    if (b.stuckT > 0.9) {
      if (movedSq < 16 && moveAng !== null && blockTile < 0) { b.unstickT = 0.5; b.unstickAng = moveAng + Math.PI + (rnd() - 0.5) * 2; b.path = null; }
      b.stuckT = 0; b.lastX = t.x; b.lastY = t.y;
    }
    if (b.unstickT > 0) { b.unstickT -= dt; moveAng = b.unstickAng; }

    if (moveAng !== null) { input.mx = Math.cos(moveAng); input.my = Math.sin(moveAng); }

    // --- Nişan ve ateş
    b.fireWait -= dt;
    var aimAt = null;
    if (target && b.seen) {
      var tHit = dist / C.bulletSpeed;
      var ax = target.x + target.vx * tHit * Df.lead, ay = target.y + target.vy * tHit * Df.lead;
      aimAt = Math.atan2(ay - t.y, ax - t.x) + b.aimErr * Math.min(1.4, 0.5 + dist / 400);
    } else if (target && Df.bank && C.bounces + (t.buffs.bounce > 0 ? 2 : 0) > 0) {
      b.bankT -= dt;
      if (b.bankT <= 0) {
        b.bankT = 0.45; b.bankAng = null;
        if (U.dist(t.x, t.y, target.x, target.y) < 11 * TILE) {
          var bounces = C.bounces + (t.buffs.bounce > 0 ? 2 : 0);
          var start = rnd() * U.TAU;
          for (var s = 0; s < 40; s++) {
            var ang = start + s * U.TAU / 40;
            if (traceShot(world, t.x, t.y, ang, C.bulletSpeed, bounces, target, t, 900) === 'bank') { b.bankAng = ang; break; }
          }
        }
      }
      if (b.bankAng !== null) aimAt = b.bankAng;
    }
    if (aimAt === null && blockTile >= 0) {
      var bw = world.map.w;
      aimAt = Math.atan2((Math.floor(blockTile / bw) + 0.5) * TILE - t.y, (blockTile % bw + 0.5) * TILE - t.x);
      if (U.dist(t.x, t.y, (blockTile % bw + 0.5) * TILE, (Math.floor(blockTile / bw) + 0.5) * TILE) < 3 * TILE) b.wantBreak = true;
    } else b.wantBreak = false;
    if (aimAt === null) aimAt = moveAng !== null ? moveAng : t.tur;
    input.aim = aimAt;
    var aligned = Math.abs(U.angDiff(t.tur, aimAt)) < 0.14;
    if (aligned && t.fireCd <= 0 && b.fireWait <= 0 && world.phase === 'play') {
      var bnc = C.bounces + (t.buffs.bounce > 0 ? 2 : 0);
      // Seken mermi geri dönüp botun kendisine çarpacaksa ateş etme (kolay botlar bunu bilmez).
      var selfRisk = bnc > 0 && t.diff !== 'easy' && target && traceShot(world, t.x, t.y, t.tur, C.bulletSpeed, bnc, target, t, 700) === 'self';
      if (!selfRisk && ((target && b.seen && dist < Df.sight * TILE) || (b.bankAng !== null && target) || b.wantBreak)) {
        input.fire = true; b.fireWait = C.fire * (Df.fireRate - 1) + rnd() * 0.12;
        if (b.bankAng !== null) b.bankAng = null;
      }
    }

    // --- Yetenekler
    if (t.abCd <= 0 && world.phase === 'play') {
      if (C.ability === 'salvo' && target && b.seen && dist < 5 * TILE && aligned) input.ab = true;
      else if (C.ability === 'shield' && t.hp < t.maxHp * 0.45 && target && b.seen) input.ab = true;
      else if (C.ability === 'dash' && target && b.seen && t.hp < t.maxHp * 0.35) input.ab = true;
      else if (C.ability === 'mine' && target && b.seen && dist < 5 * TILE && rnd() < dt * 2) input.ab = true;
      else if (C.ability === 'mine' && !b.seen && moveAng !== null && rnd() < dt * 0.15) input.ab = true;
    }
    return input;
  }

  function chooseGoal(world, t, b, target) {
    var rnd = world.rand;
    // Can azsa onarım, yakındaysa herhangi bir güçlendirici.
    var pu = null, puD = 1e9;
    world.powerups.forEach(function (p) {
      var d = U.dist(t.x, t.y, p.x, p.y);
      var want = (p.type === 'repair' && t.hp < t.maxHp * 0.5 ? 14 : 5) * TILE;
      if (d < want && d < puD) { puD = d; pu = p; }
    });
    if (pu && (!target || !b.seen || t.hp < t.maxHp * 0.4)) { b.goal = { x: pu.x, y: pu.y }; return; }
    if (world.mode === 'zone' && t.team >= 0) {
      var z = world.map.zone;
      var inZone = U.dist(t.x, t.y, z.x, z.y) < z.r;
      if (!inZone && (!target || !b.seen || rnd() < 0.5)) { b.goal = { x: z.x + (rnd() - 0.5) * 50, y: z.y + (rnd() - 0.5) * 50 }; return; }
      if (inZone && !b.seen) { b.goal = null; return; }
    }
    if (target && b.seen) { b.goal = { x: target.x, y: target.y }; return; }
    if (b.lastSeen && world.t - b.lastSeenT < 4) { b.goal = b.lastSeen; return; }
    // Bilinen en yakın düşmana doğru avlan (görmeden), yoksa dolaş.
    var near = null, nd = 1e9;
    enemiesOf(world, t).forEach(function (e) { var d = U.dist(t.x, t.y, e.x, e.y); if (d < nd) { nd = d; near = e; } });
    if (near && rnd() < 0.75) { b.goal = { x: near.x, y: near.y }; return; }
    b.wanderT -= 1;
    if (!b.wander || b.wanderT <= 0 || U.dist(t.x, t.y, b.wander.x, b.wander.y) < TILE) {
      var pads = world.map.pads; var sp = world.map.spawns[0].concat(world.map.spawns[1]);
      var pts = pads.concat(sp);
      b.wander = pts.length ? rnd.pick(pts) : { x: world.map.width / 2, y: world.map.height / 2 };
      b.wanderT = 6;
    }
    b.goal = b.wander;
  }

  function thinkAll(world, dt) {
    for (var i = 0; i < world.tanks.length; i++) {
      var t = world.tanks[i];
      if (!t.bot || !t.alive) continue;
      world.inputs[t.pid] = think(world, t, dt);
    }
  }

  var BOT_NAMES = ['Demir', 'Kıvılcım', 'Tolga', 'Yaman', 'Çelik', 'Poyraz', 'Sarp', 'Kaya', 'Bora', 'Alaz', 'Toprak', 'Ateş'];

  TA.Bot = { thinkAll: thinkAll, think: think, findPath: findPath, traceShot: traceShot, clearForTank: clearForTank, NAMES: BOT_NAMES };
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);
