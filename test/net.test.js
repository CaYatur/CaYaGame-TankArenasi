'use strict';
/*
 * Çok oyunculu katman: CaYaGame odalarını taklit eden bir sahte sunucu üzerinde.
 * Sunucu gibi: mesajları JSON olarak taşır, host'u yönetir, ortak durumu tutar; oyun kodunu çalıştırmaz.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTA } = require('./helpers');

const TA = loadTA();

const { makeHub, tick } = require('./support/fakehub');

/** Oda sahibi dışındakiler hazır olmadan maç başlamaz: misafirleri hazır yapar. */
function readyGuests(hub) {
  hub.players.forEach((p) => { if (p.id !== hub.hostId) hub.state['players.' + p.id + '.ready'] = true; });
}

test('host maçı başlatır; istemci anlık görüntüleri alır, girişleri host’ta tankını sürer', async () => {
  const hub = makeHub();
  const GA = hub.join('A', 'Ayşe'); const GB = hub.join('B', 'Bora');
  const A = new TA.Net(GA); const B = new TA.Net(GB);
  A.enter(); B.enter(); hub.deliver();
  await B.setMy('cls', 'scout'); await B.setMy('team', 1); hub.deliver();
  await A.setCfg({ mode: 'team', map: 'harbor', bots: 4 }); hub.deliver();
  assert.equal(B.cfg.map, 'harbor');
  readyGuests(hub);  A.startMatch(11); hub.deliver();
  assert.equal(A.world.tanks.length, 4, '2 insan + 2 bot');
  tick([A, B], [], 30, hub);
  assert.ok(B.world, 'istemcinin dünyası olmalı');
  assert.equal(B.world.mapId, 'harbor');
  const bt = A.world.tankByPid('B');
  assert.equal(bt.cls, 'scout'); assert.equal(bt.team, 1);
  tick([A, B], [], 200, hub);                  // geri sayım biter
  const x0 = bt.x, y0 = bt.y;
  tick([A, B], [null, { mx: -0.7, my: -0.7, aim: 0, fire: false, ab: false }], 40, hub);
  assert.ok(Math.abs(bt.y - y0) + Math.abs(bt.x - x0) > 20, 'host B tankını hareket ettirmeli');
  // İstemci kendi tankını tahminle hemen hareket ettirir ve host’tan çok uzaklaşmaz
  const mine = B.world.tankByPid('B');
  assert.ok(mine.rx !== undefined);
  assert.ok(TA.U.dist(mine.rx, mine.ry, bt.x, bt.y) < 60, 'tahmin ile host konumu yakın olmalı');
  // Mesaj hızı: oyuncu başına saniyede 30'un altında
  const seconds = (30 + 200 + 40) / 60;
  assert.ok(hub.count.A / seconds < 30, 'host mesaj hızı ' + (hub.count.A / seconds));
  assert.ok(hub.count.B / seconds < 30, 'istemci mesaj hızı ' + (hub.count.B / seconds));
});

test('istemci ateş eder; mermi host’ta doğar ve istemcide görünür', () => {
  const hub = makeHub();
  const A = new TA.Net(hub.join('A', 'A')); const B = new TA.Net(hub.join('B', 'B'));
  A.enter(); B.enter(); hub.deliver();
  A.setCfg({ mode: 'ffa', bots: 0 }); hub.deliver();
  readyGuests(hub);  A.startMatch(3); tick([A, B], [], 220, hub);
  let sawShot = false;
  B.hooks.events = (ev) => { if (ev.some((e) => e.e === 'shot')) sawShot = true; };
  tick([A, B], [null, { mx: 0, my: 0, aim: 0, fire: true, ab: false }], 6, hub);
  tick([A, B], [], 6, hub);
  assert.ok(A.world.bullets.length + (sawShot ? 1 : 0) > 0 || A.world.tankByPid('B').fireCd > 0, 'host mermiyi doğurmalı');
});

test('host ayrılınca sıradaki oyuncu host olur ve maç kaldığı yerden sürer', () => {
  const hub = makeHub();
  const A = new TA.Net(hub.join('A', 'A')); const B = new TA.Net(hub.join('B', 'B')); const C = new TA.Net(hub.join('C', 'C'));
  [A, B, C].forEach((n) => n.enter()); hub.deliver();
  A.setCfg({ mode: 'team', bots: 6, map: 'mirror' }); hub.deliver();
  readyGuests(hub);  A.startMatch(5);
  tick([A, B, C], [], 60 * 8, hub);
  const tBefore = B.world.t; const scoreBefore = B.world.teamScore.slice();
  const tanksBefore = B.world.tanks.length;
  A.active = false; hub.leave('A'); hub.deliver();
  assert.equal(B.isHost, true);
  assert.equal(B.world.tankByPid('A'), null, 'ayrılanın tankı kalkar');
  assert.equal(B.world.tanks.length, tanksBefore - 1);
  tick([B, C], [], 60 * 3, hub);
  assert.ok(B.world.t > tBefore + 2.5, 'yeni host simülasyonu sürdürmeli');
  assert.ok(B.world.teamScore[0] >= scoreBefore[0] && B.world.teamScore[1] >= scoreBefore[1]);
  assert.ok(C.world.t > tBefore + 2, 'diğer istemci yeni host’tan anlık görüntü almalı');
  // Bot doldurma yeniden dengelenebilir
  B.fillBots();
  assert.ok(B.world.tanks.length <= 6);
});

test('maç sürerken katılan oyuncu bir sonraki anlık görüntüde oyuna girer', () => {
  const hub = makeHub();
  const A = new TA.Net(hub.join('A', 'A'));
  A.enter(); hub.deliver();
  A.setCfg({ mode: 'ffa', bots: 3 }); hub.deliver();
  readyGuests(hub);  A.startMatch(2); tick([A], [], 120, hub);
  const D2 = new TA.Net(hub.join('D', 'Deniz'));
  D2.enter(); hub.deliver();
  tick([A, D2], [], 30, hub);
  assert.ok(A.world.tankByPid('D'), 'host yeni oyuncuyu eklemeli');
  assert.ok(D2.world && D2.world.tankByPid('D'), 'yeni oyuncu kendi tankını görmeli');
  assert.equal(A.world.tanks.length, 3, 'botlar toplamı 3 tutacak şekilde azalır');
});

test('maç bitince host sonucu yazar, lobiye dönüş herkesi lobiye alır', () => {
  const hub = makeHub();
  const A = new TA.Net(hub.join('A', 'A')); const B = new TA.Net(hub.join('B', 'B'));
  A.enter(); B.enter(); hub.deliver();
  A.setCfg({ mode: 'ffa', bots: 0, limit: 10 }); hub.deliver();
  readyGuests(hub);  A.startMatch(1); tick([A, B], [], 30, hub);
  A.world.end({ draw: true });
  tick([A, B], [], 5, hub);
  assert.equal(hub.state.phase, 'ended');
  assert.deepEqual(hub.state.result.win, { draw: true });
  A.endToLobby(); hub.deliver();
  assert.equal(B.phase, 'lobby'); assert.equal(B.world, null);
});

test('sekme dönüşünde istemci resync ister, kopan oyuncunun girişi sıfırlanır', () => {
  const hub = makeHub();
  const gA = hub.join('p1', 'Ayşe');
  const gB = hub.join('p2', 'Mehmet');
  const na = new TA.Net(gA); const nb = new TA.Net(gB);
  na.enter(); nb.enter(); hub.deliver();
  na.setCfg({ mode: 'ffa', map: 'foundry', bots: 0 }); hub.deliver();
  readyGuests(hub);  na.startMatch(7); tick([na, nb], [], 10, hub);
  assert.ok(nb.world, 'istemci dünyayı aldı');

  // İstemci hareket girişi yollar
  nb.update(0.06, { mx: 1, my: 0, aim: 0, fire: true, ab: false });
  hub.deliver();
  assert.equal(na.world.inputs.p2.mx, 1);

  // Oyuncu kopar -> host girişini sıfırlar
  na.onPlayerConn({ id: 'p2', name: 'Mehmet', connected: false }, true);
  assert.equal(na.world.inputs.p2.mx, 0);
  assert.equal(na.world.inputs.p2.fire, false);

  // Oyuncu geri döner ve sekme dönüşü resync tetikler -> yeni görüntü alır ve kontrol eder
  nb.resync();
  hub.deliver();
  assert.ok(nb.world.tankByPid('p2'), 'istemci kendi tankını korur');
  nb.update(0.06, { mx: 0, my: 1, aim: 0.5, fire: false, ab: false });
  hub.deliver();
  assert.equal(na.world.inputs.p2.my, 1);
  na.dispose(); nb.dispose();
});

test('SDK 1.0.3 kopyası güncel ve rooms.report destekliyor', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'vendor', 'cayagame.js'), 'utf8');
  const sandbox = {
    module: { exports: {} }, console, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Intl, URLSearchParams,
    BroadcastChannel, fetch: async () => ({ ok: false }), navigator: { languages: ['tr'], language: 'tr' }, Date, Math, JSON, Object, Array, String, Number, Error,
  };
  vm.runInNewContext(code, sandbox, { filename: 'cayagame.js' });
  const sdk = sandbox.module.exports;
  assert.equal(sdk.version, '1.0.3');
  await sdk.init({ languages: { default: 'tr', supported: ['tr'] }, manifest: false });
  const res = await sdk.rooms.report('p2');
  assert.equal(res.ok, true);
});

test('hazır olmayan bağlı misafir varken maç başlamaz; kopuk misafir engellemez; tek başına başlatılabilir', () => {
  const hub = makeHub();
  const A = new TA.Net(hub.join('A', 'A')); const B = new TA.Net(hub.join('B', 'B'));
  A.enter(); B.enter(); hub.deliver();
  assert.equal(A.allReady(), false);
  assert.equal(A.startMatch(1), false, 'hazır olmayan misafir varken başlamamalı');
  assert.equal(A.world, null);
  const pb = hub.players.find((p) => p.id === 'B');
  pb.connected = false;
  assert.equal(A.allReady(), true, 'kopuk misafir engellemez');
  pb.connected = true;
  B.setMy('ready', true); hub.deliver();
  assert.equal(A.allReady(), true);
  assert.equal(A.startMatch(1), true);
  assert.ok(A.world);
  A.endToLobby(); hub.deliver();
  hub.leave('B'); hub.deliver();
  assert.equal(A.allReady(), true, 'tek başına / botlarla başlatılabilir');
  assert.equal(A.startMatch(2), true);
});
