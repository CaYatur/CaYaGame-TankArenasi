'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTA, world, run } = require('./helpers');

const TA = loadTA();
const { D } = TA;

test('A* yolu doğuştan bölgeye gider, çelik ve sudan geçmez', () => {
  for (const id of D.MAP_IDS) {
    const w = world(TA, { map: id });
    const s = w.map.spawns[0][0];
    const path = TA.Bot.findPath(w, Math.floor(s.x / 40), Math.floor(s.y / 40), Math.floor(w.map.zone.x / 40), Math.floor(w.map.zone.y / 40));
    assert.ok(path && path.length > 5, id);
    path.forEach((i) => assert.ok(w.tiles[i] !== D.T.STEEL && w.tiles[i] !== D.T.WATER, id));
  }
});

test('sektirme izleyici: duvardan seken atışı bulur', () => {
  const w = world(TA);
  const shooter = w.addPlayer({ pid: 's', cls: 'ricochet' });
  const target = w.addPlayer({ pid: 't', cls: 'striker' });
  // (11-12, 6-7) çelik bloğun altında, aynı sırada iki tank; aralarında (13,9) sandık yok, düz atış da olur.
  shooter.x = 420; shooter.y = 380; target.x = 620; target.y = 300;
  let found = false;
  for (let k = 0; k < 360 && !found; k++) {
    const r = TA.Bot.traceShot(w, shooter.x, shooter.y, k * Math.PI / 180, 480, 3, target, shooter, 900);
    if (r === 'bank') found = true;
  }
  assert.ok(found);
});

for (const mode of ['ffa', 'team', 'zone']) {
  test('yalnız botlarla ' + mode + ' maçı sonuçlanır (her harita)', () => {
    for (const id of D.MAP_IDS) {
      const w = world(TA, { map: id, mode, seed: 5, diff: 'normal', countdown: 0 });
      for (let i = 0; i < 6; i++) w.addPlayer({ pid: 'b' + i, bot: true, cls: D.CLASS_IDS[i % 4] });
      let kills = 0;
      run(w, 600, (e) => { if (e.e === 'kill') kills++; });
      assert.ok(kills > 10, id + ' vuruş: ' + kills);
      assert.equal(w.phase, 'end', id + ' bitmeli');
    }
  });
}

test('zorluk seviyeleri fark yaratır: zor botlar kolayları yener', () => {
  let hardWins = 0, total = 0;
  for (const id of D.MAP_IDS) {
    for (let seed = 1; seed <= 2; seed++) {
      const w = world(TA, { map: id, mode: 'team', seed, limit: 15 });
      for (let i = 0; i < 3; i++) w.addPlayer({ pid: 'e' + i, bot: true, cls: D.CLASS_IDS[i], team: 0, diff: 'easy' });
      for (let i = 0; i < 3; i++) w.addPlayer({ pid: 'h' + i, bot: true, cls: D.CLASS_IDS[i], team: 1, diff: 'hard' });
      run(w, 600);
      total++; if (w.winner && w.winner.team === 1) hardWins++;
    }
  }
  assert.ok(hardWins >= total * 0.75, hardWins + '/' + total);
});
