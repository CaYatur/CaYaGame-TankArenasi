'use strict';
// Oyun dosyalarını Node'da yükler (tarayıcıdaki sırayla). Her test dosyası taze bir TA alır.
const path = require('node:path');

function loadTA() {
  const files = ['util', 'data', 'sim', 'bot', 'net'];
  for (const f of files) delete require.cache[require.resolve(path.join(__dirname, '..', 'js', f + '.js'))];
  delete globalThis.TA;
  let TA;
  for (const f of files) TA = require(path.join(__dirname, '..', 'js', f + '.js'));
  return TA;
}

/** Botsuz, elle kurulan küçük dünya. */
function world(TA, opts = {}) {
  return new TA.World(Object.assign({ map: 'foundry', mode: 'ffa', seed: 42, countdown: 0 }, opts));
}

function run(w, seconds, onEvent) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    w.step(1 / 60);
    const ev = w.takeEvents();
    if (onEvent) ev.forEach(onEvent);
    if (w.phase === 'end') return i;
  }
  return steps;
}

/** Bir karonun merkezi. */
function center(TA, tx, ty) { return { x: (tx + 0.5) * TA.D.TILE, y: (ty + 0.5) * TA.D.TILE }; }

/** Haritada türü verilen ilk karoyu bulur. */
function findTile(w, type, pred) {
  for (let y = 0; y < w.map.h; y++) for (let x = 0; x < w.map.w; x++) if (w.tiles[y * w.map.w + x] === type && (!pred || pred(x, y))) return { x, y, i: y * w.map.w + x };
  return null;
}

module.exports = { loadTA, world, run, center, findTile };
