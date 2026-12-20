'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTA } = require('./helpers');

const TA = loadTA();
const { D } = TA;

test('her harita 30×20, kenarları çelik ve sol-sağ simetrik', () => {
  for (const id of D.MAP_IDS) {
    const m = D.buildMap(id);
    assert.equal(m.w, 30, id); assert.equal(m.h, 20, id);
    m.rows.forEach((r) => assert.equal(r.length, 30, id));
    for (let x = 0; x < m.w; x++) { assert.equal(m.tiles[x], D.T.STEEL, id + ' üst'); assert.equal(m.tiles[(m.h - 1) * m.w + x], D.T.STEEL, id + ' alt'); }
    for (let y = 0; y < m.h; y++) { assert.equal(m.tiles[y * m.w], D.T.STEEL, id + ' sol'); assert.equal(m.tiles[y * m.w + m.w - 1], D.T.STEEL, id + ' sağ'); }
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) assert.equal(m.tiles[y * m.w + x], m.tiles[y * m.w + (m.w - 1 - x)], id + ' simetri ' + x + ',' + y);
  }
});

test('her takımın 4 doğuş noktası, en az 2 güçlendirici noktası ve bir bölgesi var', () => {
  for (const id of D.MAP_IDS) {
    const m = D.buildMap(id);
    assert.equal(m.spawns[0].length, 4, id); assert.equal(m.spawns[1].length, 4, id);
    assert.ok(m.pads.length >= 2, id);
    assert.ok(m.zone.x > 500 && m.zone.x < 700, id);
  }
});

test('duvar kırmadan her doğuş noktasından diğerlerine, güçlendiricilere ve bölgeye gidilebilir', () => {
  for (const id of D.MAP_IDS) {
    const m = D.buildMap(id);
    const passable = (i) => !D.TANK_SOLID[m.tiles[i]];
    const start = m.spawns[0][0];
    const idx = (p) => Math.floor(p.y / 40) * m.w + Math.floor(p.x / 40);
    const seen = new Uint8Array(m.w * m.h); const q = [idx(start)]; seen[q[0]] = 1;
    while (q.length) {
      const c = q.shift(); const cx = c % m.w, cy = Math.floor(c / m.w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = (cy + dy) * m.w + cx + dx;
        if (!seen[n] && passable(n)) { seen[n] = 1; q.push(n); }
      }
    }
    for (const p of m.spawns[0].concat(m.spawns[1], m.pads)) assert.ok(seen[idx(p)], id + ' ulaşılamayan nokta ' + JSON.stringify(p));
    assert.ok(seen[idx(m.zone)], id + ' bölgeye ulaşılamıyor');
  }
});

test('doğuş noktaları duvar ya da suyun içinde değil', () => {
  for (const id of D.MAP_IDS) {
    const m = D.buildMap(id);
    for (const p of m.spawns[0].concat(m.spawns[1], m.pads)) {
      const t = m.tiles[Math.floor(p.y / 40) * m.w + Math.floor(p.x / 40)];
      assert.equal(t, D.T.FLOOR, id);
    }
  }
});
