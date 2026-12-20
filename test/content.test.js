'use strict';
// Çeviriler, cayagame.json ve dosyalar birbiriyle tutarlı mı?
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTA } = require('./helpers');

const TA = loadTA();
const { D } = TA;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const flat = (o, p = '', out = {}) => { for (const [k, v] of Object.entries(o)) { const key = p ? p + '.' + k : k; if (typeof v === 'string') out[key] = v; else flat(v, key, out); } return out; };
const tr = flat(JSON.parse(read('locales/tr.json')));
const en = flat(JSON.parse(read('locales/en.json')));
const manifest = JSON.parse(read('cayagame.json'));

test('Türkçe ve İngilizce aynı anahtarlara sahip, boş metin yok', () => {
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  for (const [k, v] of Object.entries(tr)) assert.ok(v.trim(), 'tr boş: ' + k);
  for (const [k, v] of Object.entries(en)) assert.ok(v.trim(), 'en boş: ' + k);
});

test('koddaki ve sayfadaki her çeviri anahtarı dosyada var', () => {
  const keys = new Set();
  const js = read('js/main.js');
  for (const m of js.matchAll(/\bt\('([a-zA-Z0-9.-]+)'/g)) if (!m[1].endsWith('.')) keys.add(m[1]);
  const html = read('index.html');
  for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) keys.add(m[1]);
  for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) m[1].split(';').forEach((p) => keys.add(p.split(':')[1]));
  const dyn = [];
  D.CLASS_IDS.forEach((c) => dyn.push('cls.' + c + '.name', 'cls.' + c + '.desc', 'ab.' + D.CLASSES[c].ability, 'abShort.' + D.CLASSES[c].ability));
  D.MODE_IDS.forEach((m) => dyn.push('mode.' + m, 'mode.' + m + 'Desc'));
  ['ffa', 'team', 'zone', 'none'].forEach((m) => dyn.push('limit.' + m));
  D.MAP_IDS.forEach((m) => dyn.push('maps.' + m));
  D.POWERUP_IDS.forEach((p) => dyn.push('pu.' + p, 'pu.' + p + 'Desc'));
  D.ACHIEVEMENTS.forEach((a) => dyn.push('ach.' + a + '.name', 'ach.' + a + '.desc'));
  ['kills', 'wins', 'waves'].forEach((b) => dyn.push('lb.' + b));
  ['armor', 'speed', 'power', 'bounce'].forEach((s) => dyn.push('stat.' + s));
  dyn.forEach((k) => keys.add(k));
  const missing = [...keys].filter((k) => !(k in tr));
  assert.deepEqual(missing, []);
});

test('cayagame.json: kimlik, diller, dosyalar ve kod ile uyumlu', () => {
  assert.equal(manifest.id, 'tank-arenasi');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(manifest.languages.supported, ['tr', 'en']);
  for (const f of [manifest.entry, manifest.media.icon, manifest.media.cover, manifest.identity.defaultAvatar, 'locales/tr.json', 'locales/en.json', manifest.descriptionFiles.tr, manifest.descriptionFiles.en]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), 'dosya yok: ' + f);
  }
  assert.deepEqual(manifest.achievements.map((a) => a.id), D.ACHIEVEMENTS);
  const js = read('js/main.js');
  for (const id of D.ACHIEVEMENTS) assert.ok(js.includes("'" + id + "'"), 'başarım kodda açılmıyor: ' + id);
  for (const b of manifest.leaderboards) assert.ok(js.includes("submit('" + b.id + "'"), 'skor tablosuna yazılmıyor: ' + b.id);
  assert.deepEqual(manifest.multiplayer.modes.map((m) => m.id), D.MODE_IDS);
  assert.ok(manifest.multiplayer.maxPlayers >= 8);
  assert.ok(manifest.permissions.includes('gamepad'), 'oyun kolu izni gerekli');
  assert.ok(manifest.summary.tr.length <= 200 && manifest.summary.en.length <= 200);
  assert.ok(manifest.tags.length <= 8);
});

test('sitenin denetleyicisiyle (varsa) hatasız ve uyarısız', { skip: !process.env.GAMECAYADEV_PATH && 'GAMECAYADEV_PATH verilmedi' }, () => {
  const { validate } = require(path.join(process.env.GAMECAYADEV_PATH, 'src/games/manifest.js'));
  const files = new Set();
  (function walk(d) { for (const f of fs.readdirSync(d)) { if (f === '.git' || f === 'node_modules') continue; const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.add(path.relative(ROOT, p).split(path.sep).join('/')); } })(ROOT);
  const r = validate(manifest, { hasFile: (p) => files.has(p) });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('dış kaynak yok: kod dışarıdan dosya ya da betik çekmiyor', () => {
  for (const f of ['index.html', 'css/style.css', ...fs.readdirSync(path.join(ROOT, 'js')).map((x) => 'js/' + x)]) {
    const s = read(f);
    assert.ok(!/https?:\/\/(?!game\.cayadev\.com\/)[a-z0-9.-]+\.[a-z]{2,}\/[^\s'"]*\.(js|css|png|woff2?|mp3|ogg)/i.test(s), 'dış kaynak: ' + f);
  }
});
