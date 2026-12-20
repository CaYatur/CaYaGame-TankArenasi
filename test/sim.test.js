'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTA, world, run, center } = require('./helpers');

const TA = loadTA();
const { D } = TA;
const T = D.T;

function place(t, tx, ty) { const c = center(TA, tx, ty); t.x = c.x; t.y = c.y; t.vx = 0; t.vy = 0; t.shield = 0; }
function input(o) { return Object.assign({ mx: 0, my: 0, aim: null, fire: false, ab: false, seq: 0 }, o); }

test('tank çelik duvardan geçemez, kayarak durur', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'striker' });
  place(t, 12, 8); t.a = -Math.PI / 2;   // (12,7) çelik
  w.setInput('a', input({ my: -1 }));
  run(w, 2);
  assert.ok(t.y >= 320 + 15 - 0.6, 'duvarın altında kalmalı: ' + t.y);
  assert.ok(Math.abs(t.x - 500) < 3);
});

test('tank suya giremez ama mermi suyun üstünden geçer', () => {
  const w = world(TA, { map: 'canyon' });
  const t = w.addPlayer({ pid: 'a', cls: 'scout' });
  place(t, 4, 7);                         // (6,7) su
  w.setInput('a', input({ mx: 1 }));
  run(w, 2);
  assert.ok(t.x <= 240 - 14 + 0.6, 'suyun önünde durmalı: ' + t.x);
  const b = w.spawnBullet(t, 0, 1);
  for (let i = 0; i < 30; i++) w.advanceBullet(b, 1 / 60, true);
  assert.ok(b.x > 330 && !b.dead, 'mermi suyu geçmeli: ' + b.x);
});

test('çalıdaki tank gizli sayılır', () => {
  const w = world(TA, { map: 'canyon' });
  const t = w.addPlayer({ pid: 'a', cls: 'scout' });
  place(t, 4, 1);
  run(w, 0.1);
  assert.equal(t.inBush, true);
});

test('mermi çelikten seker; sekip dönen mermi sahibine yarı hasar verir', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'striker' });
  place(t, 11, 10);
  t.tur = -Math.PI / 2; t.a = -Math.PI / 2;
  w.fire(t);
  const ev = [];
  run(w, 2, (e) => ev.push(e));
  assert.ok(ev.some((e) => e.e === 'ric'), 'sekme olayı');
  const hit = ev.find((e) => e.e === 'hit' && e.id === t.id);
  assert.ok(hit, 'kendi mermisi geri dönüp çarpmalı');
  assert.equal(hit.d, Math.round(D.CLASSES.striker.damage / 2));
});

test('sekmeci mermisi her sekmede güçlenir', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'ricochet' });
  place(t, 11, 10);
  const b = w.spawnBullet(t, -Math.PI / 2, 1);
  const before = b.dmg;
  for (let i = 0; i < 40 && b.bounced === 0; i++) w.advanceBullet(b, 1 / 60, true);
  assert.equal(b.bounced, 1);
  assert.ok(b.dmg > before);
});

test('tuğla dört vuruşta kırılır ve zemine döner; sandık tek vuruşta', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'striker' });
  place(t, 7, 9);                          // solda (5,9) tuğla
  const brick = 9 * w.map.w + 5;
  assert.equal(w.tiles[brick], T.BRICK);
  for (let k = 0; k < 4; k++) { const b = w.spawnBullet(t, Math.PI, 1); for (let i = 0; i < 60 && !b.dead; i++) w.advanceBullet(b, 1 / 60, true); }
  assert.equal(w.tiles[brick], T.FLOOR);
  assert.ok(w.takeEvents().some((e) => e.e === 'break'));
  const crate = 9 * w.map.w + 12;
  assert.equal(w.tiles[crate], T.CRATE);
  place(t, 13, 8);
  const b2 = w.spawnBullet(t, Math.atan2(380 - 340, 500 - 540), 1);
  for (let i = 0; i < 60 && !b2.dead; i++) w.advanceBullet(b2, 1 / 60, true);
  assert.equal(w.tiles[crate], T.FLOOR);
});

test('Kale mermisi alan hasarıyla birden fazla tuğlayı kırar', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'bastion' });
  place(t, 7, 9);
  const before = [8, 9, 10, 11].map((y) => w.thp[y * w.map.w + 5]);
  const b = w.spawnBullet(t, Math.PI, 1);
  for (let i = 0; i < 60 && !b.dead; i++) w.advanceBullet(b, 1 / 60, true);
  const after = [8, 9, 10, 11].map((y) => w.thp[y * w.map.w + 5]);
  const damaged = after.filter((v, i) => v < before[i]).length;
  assert.ok(damaged >= 2, 'en az iki tuğla hasar almalı: ' + damaged);
});

test('takım kipinde dost ateşi yok, düşmana hasar var', () => {
  const w = world(TA, { mode: 'team' });
  const a = w.addPlayer({ pid: 'a', cls: 'striker', team: 0 });
  const f = w.addPlayer({ pid: 'f', cls: 'striker', team: 0 });
  const e = w.addPlayer({ pid: 'e', cls: 'striker', team: 1 });
  place(a, 7, 8); place(f, 10, 8); place(e, 7, 10);
  run(w, 0.05);
  a.shield = f.shield = e.shield = 0;
  const b1 = w.spawnBullet(a, 0, 1); for (let i = 0; i < 30 && !b1.dead; i++) w.advanceBullet(b1, 1 / 60, true);
  assert.equal(f.hp, f.maxHp, 'takım arkadaşı hasar almaz');
  a.shield = 0; e.shield = 0;
  const b2 = w.spawnBullet(a, Math.PI / 2, 1); for (let i = 0; i < 30 && !b2.dead; i++) w.advanceBullet(b2, 1 / 60, true);
  assert.equal(e.hp, e.maxHp - D.CLASSES.striker.damage);
});

test('kalkan hasarı engeller; güçlendiriciler alınır ve süresi biter', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'striker' });
  const o = w.addPlayer({ pid: 'o', cls: 'striker' });
  place(t, 7, 8); place(o, 11, 8);
  run(w, 0.05);
  t.shield = 0; o.shield = 3;
  const b = w.spawnBullet(t, 0, 1); for (let i = 0; i < 30 && !b.dead; i++) w.advanceBullet(b, 1 / 60, true);
  assert.equal(o.hp, o.maxHp);
  w.spawnPowerup(t.x, t.y, -1, 'rapid');
  run(w, 0.05);
  assert.ok(t.buffs.rapid > 0);
  run(w, 8.5);
  assert.equal(t.buffs.rapid, undefined);
  t.hp = 20;
  w.spawnPowerup(t.x, t.y, -1, 'repair'); run(w, 0.05);
  assert.equal(t.hp, 20 + D.POWERUPS.repair.heal);
});

test('üçlü atış güçlendiricisi üç mermi çıkarır', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'striker' });
  place(t, 14, 8);
  t.buffs.spread = 5;
  w.fire(t);
  assert.equal(w.bullets.length, 3);
});

test('mayın kurulduktan sonra düşman yaklaşınca patlar', () => {
  const w = world(TA);
  const m = w.addPlayer({ pid: 'm', cls: 'ricochet' });
  const e = w.addPlayer({ pid: 'e', cls: 'striker' });
  place(m, 14, 8); m.a = 0; place(e, 22, 11);
  run(w, 0.05);
  w.useAbility(m);
  assert.equal(w.mines.length, 1);
  const mine = w.mines[0];
  m.x = 100; m.y = 100;               // sahibi uzaklaşsın
  run(w, 1);
  e.shield = 0; e.x = mine.x + 30; e.y = mine.y;
  run(w, 0.1);
  assert.equal(w.mines.length, 0, 'mayın patlamalı');
  assert.ok(e.hp < e.maxHp);
});

test('karşılaşan iki mermi birbirini yok eder', () => {
  const w = world(TA);
  const a = w.addPlayer({ pid: 'a', cls: 'striker' });
  const b = w.addPlayer({ pid: 'b', cls: 'striker' });
  place(a, 7, 8); place(b, 22, 8);
  run(w, 0.05);
  w.spawnBullet(a, 0, 1); w.spawnBullet(b, Math.PI, 1);
  const ev = []; run(w, 3, (e) => ev.push(e));
  assert.ok(ev.some((e) => e.e === 'clash'));
  assert.equal(a.hp, a.maxHp); assert.equal(b.hp, b.maxHp);
});

test('herkes-tek kipi hedef vuruşta biter, kazanan doğru', () => {
  const w = world(TA, { limit: 1 });
  const a = w.addPlayer({ pid: 'a', cls: 'striker' });
  const b = w.addPlayer({ pid: 'b', cls: 'striker' });
  place(a, 7, 8); place(b, 11, 8);
  run(w, 0.05);
  a.shield = b.shield = 0; b.hp = 5;
  const bl = w.spawnBullet(a, 0, 1); for (let i = 0; i < 30 && !bl.dead; i++) w.advanceBullet(bl, 1 / 60, true);
  assert.equal(b.alive, false);
  run(w, 0.05);
  assert.equal(w.phase, 'end');
  assert.deepEqual(w.winner, { tank: a.id });
  assert.equal(a.kills, 1); assert.equal(b.deaths, 1);
});

test('ölen tank 3 saniye sonra kendi takımının doğuş noktasında doğar', () => {
  const w = world(TA, { mode: 'team' });
  const a = w.addPlayer({ pid: 'a', cls: 'striker', team: 1 });
  run(w, 0.1);
  w.killTank(a, 0, null);
  run(w, 2.5); assert.equal(a.alive, false);
  run(w, 1); assert.equal(a.alive, true);
  assert.ok(w.map.spawns[1].some((p) => Math.abs(p.x - a.x) < 1 && Math.abs(p.y - a.y) < 1));
  assert.ok(a.shield > 0, 'doğuş kalkanı');
});

test('bölge kipi: yalnız bir takım bölgedeyken puan toplar, ikisi birden varken durur', () => {
  const w = world(TA, { mode: 'zone' });
  const a = w.addPlayer({ pid: 'a', cls: 'striker', team: 0 });
  const b = w.addPlayer({ pid: 'b', cls: 'striker', team: 1 });
  const z = w.map.zone;
  a.x = z.x - 20; a.y = z.y; b.x = 60; b.y = 60;
  run(w, 3.05);
  assert.ok(w.teamScore[0] >= 3, 'puan: ' + w.teamScore[0]);
  const s = w.teamScore[0];
  b.x = z.x + 25; b.y = z.y;
  run(w, 2);
  assert.equal(w.teamScore[0], s); assert.equal(w.zoneContested, true);
});

test('dalga kipi: dalga başlar, botlar gelir, insanlar ölünce maç biter', () => {
  const w = world(TA, { mode: 'waves' });
  const h = w.addPlayer({ pid: 'h', cls: 'bastion' });
  run(w, 0.1);
  assert.equal(w.wave, 1);
  run(w, 4);
  assert.ok(w.tanks.filter((t) => t.bot).length >= 2, 'botlar doğmalı');
  assert.ok(w.tanks.filter((t) => t.bot).every((t) => t.team === 1));
  w.killTank(h, 0, null);
  run(w, 0.1);
  assert.equal(w.phase, 'end');
  assert.deepEqual(w.winner, { wave: 1 });
});

test('dalga temizlenince sonraki dalga gelir ve ölü oyuncu geri döner', () => {
  const w = world(TA, { mode: 'waves' });
  const h = w.addPlayer({ pid: 'h', cls: 'striker' });
  const h2 = w.addPlayer({ pid: 'h2', cls: 'striker' });
  run(w, 4);
  w.killTank(h2, 0, null);
  assert.equal(h2.waiting, true);
  w.tanks.filter((t) => t.bot).forEach((t) => w.killTank(t, h.id, null));
  run(w, 6);
  assert.equal(w.wave, 2);
  assert.equal(h2.alive, true);
  assert.ok(w.waveSpec(10).count > w.waveSpec(1).count);
});

test('anlık görüntü: tam durum geri yüklenir ve kendine eşittir', () => {
  const w = world(TA, { mode: 'team', seed: 9 });
  for (let i = 0; i < 6; i++) w.addPlayer({ pid: 'b' + i, bot: true, cls: D.CLASS_IDS[i % 4] });
  run(w, 20);
  const s1 = w.snapshot();
  const w2 = TA.World.fromSnapshot(JSON.parse(JSON.stringify(s1)));
  assert.deepEqual(w2.snapshot(), s1);
  assert.deepEqual(Array.from(w2.tiles), Array.from(w.tiles));
  // Devralan dünya çalışmaya devam eder
  run(w2, 5);
  assert.ok(w2.t > w.t);
});

test('anlık görüntü 16 KB mesaj sınırının çok altında kalır', () => {
  const w = world(TA, { mode: 'ffa', seed: 3, diff: 'hard' });
  for (let i = 0; i < 8; i++) w.addPlayer({ pid: 'b' + i, name: 'Oyuncu adı uzun ' + i, bot: true, cls: D.CLASS_IDS[i % 4] });
  let max = 0;
  for (let k = 0; k < 60 * 60; k++) {
    w.step(1 / 60);
    if (k % 4 === 0) { const size = JSON.stringify({ k: 's', s: w.snapshot(), e: w.takeEvents().slice(-90) }).length; max = Math.max(max, size); }
    if (w.phase === 'end') break;
  }
  assert.ok(max < 12000, 'en büyük anlık görüntü: ' + max);
});

test('tank geri vitese geçer: arkaya basınca gövde dönmeden geri gider', () => {
  const w = world(TA);
  const t = w.addPlayer({ pid: 'a', cls: 'striker' });
  place(t, 14, 8); t.a = 0;
  w.setInput('a', input({ mx: -1 }));
  run(w, 0.5);
  assert.ok(t.x < 580 - 10, 'geri gitmeli');
  assert.ok(Math.abs(TA.U.angDiff(t.a, 0)) < 0.2, 'gövde dönmemeli');
});
