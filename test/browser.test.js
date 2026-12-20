'use strict';
/*
 * Sayfa akışı: index.html sahte bir tarayıcıda yüklenir, menüden maç başlatılır, kareler çizilir.
 * sdk/v1/cayagame.js varsa (README: yerelde geliştirme) gerçek SDK ile iki sekmelik çevrimiçi oyun da denenir.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadGame } = require('./support/fakedom');

const ROOT = path.join(__dirname, '..');
const SDK = process.env.CAYAGAME_SDK || path.join(ROOT, 'sdk/v1/cayagame.js');
const hasSdk = fs.existsSync(SDK);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errText = (g) => g.errors.map((e) => (e && e.stack) || String(e)).join('\n');

async function boot(opts) {
  const g = loadGame(ROOT, Object.assign({ quiet: true }, opts));
  await sleep(250); g.frame(3);
  return g;
}

test('menü açılır, tek oyunculu maç oynanır, gösterge dolar (SDK olmadan da)', async () => {
  const g = await boot({ sdk: null, lang: 'en-US' });
  try {
    assert.equal(g.$('menu').hidden, false, errText(g));
    assert.equal(g.$('me-name').textContent, 'You');
    g.document.querySelector('[data-go="single"]').click();
    assert.equal(g.$('setup').hidden, false);
    assert.equal(g.$('class-list').children.length, 4);
    assert.equal(g.$('map-list').children.length, 4);
    g.$('mode-seg').children[1].click();           // Takım
    g.click('start-single');
    g.frame(60 * 4);
    g.mouse('mousemove', 900, 300); g.mouse('mousedown', 900, 300); g.key('KeyW');
    g.frame(60 * 6);
    g.key('KeyW', false); g.mouse('mouseup', 900, 300);
    assert.equal(g.$('hud').hidden, false);
    assert.match(g.$('hud-hp-txt').textContent, /\d+ \/ 100/);
    assert.ok(g.$('hud-score').textContent.length > 0);
    // Duraklat ve çık
    g.key('Escape');
    assert.equal(g.$('pause').hidden, false);
    g.click('pause-quit');
    assert.equal(g.$('menu').hidden, false);
    assert.equal(errText(g), '');
  } finally { g.dispose(); }
});

test('dalga kipi ve hareketi azalt ayarı hatasız çalışır', async () => {
  const g = await boot({ sdk: null, reducedMotion: true });
  try {
    g.document.querySelector('[data-go="waves"]').click();
    g.click('start-single');
    g.frame(60 * 8);
    assert.match(g.$('hud-score').textContent, /Dalga 1/);
    assert.equal(g.window.document.documentElement.classList.contains('reduced'), true);
    assert.equal(errText(g), '');
  } finally { g.dispose(); }
});

test('maç sonucu ekranı açılır, istatistik kaydedilir', async () => {
  const g = await boot({ sdk: null });
  try {
    g.document.querySelector('[data-go="waves"]').click();
    g.click('start-single');
    // Oyuncu hiç kıpırdamaz; dalga botları onu yener.
    for (let i = 0; i < 400 && g.$('results').hidden; i++) { g.frame(30); await sleep(1); }
    await sleep(1500); g.frame(2);
    assert.equal(g.$('results').hidden, false, 'sonuç ekranı açılmalı');
    assert.match(g.$('res-title').textContent, /dalga/i);
    const saved = JSON.parse(g.window.localStorage.getItem('tank-arena:save:stats'));
    assert.equal(saved.matches, 1);
    g.click('res-menu');
    assert.equal(g.$('menu').hidden, false);
    assert.match(g.$('me-stats').textContent, /1 maç/);
    assert.equal(errText(g), '');
  } finally { g.dispose(); }
});

test('gerçek SDK ile iki sekme: oda, maç, host devri', { skip: !hasSdk && 'sdk/v1/cayagame.js yok' }, async () => {
  const A = await boot({ sdk: SDK, lang: 'tr' });
  const B = await boot({ sdk: SDK, lang: 'en-US' });
  try {
    A.$('name-input').value = 'Ayşe'; A.click('name-save');
    B.$('name-input').value = 'Bora'; B.click('name-save');
    await sleep(30);
    A.document.querySelector('[data-go="online"]').click(); await sleep(400);
    B.document.querySelector('[data-go="online"]').click(); await sleep(2300);
    A.frame(3); B.frame(3);
    assert.equal(A.$('room').hidden, false, errText(A));
    assert.equal(B.$('room').hidden, false, errText(B));
    assert.equal(A.$('room-players').children.length, 2);
    assert.equal(A.$('room-start').hidden, false);
    assert.equal(B.$('room-start').hidden, true);
    // Misafir hazır olmadan oda sahibi başlatamaz
    assert.equal(A.$('room-start').disabled, true, 'misafir hazır değilken Başlat kapalı olmalı');
    A.click('room-start'); await sleep(50); A.frame(2); B.frame(2);
    assert.equal(A.$('hud').hidden, true, 'hazır olmayan misafir varken maç başlamamalı');
    B.click('room-ready'); await sleep(50); A.frame(2);
    assert.equal(A.$('room-start').disabled, false);
    A.click('room-start');
    for (let i = 0; i < 30; i++) { A.frame(2); B.frame(2); await sleep(15); }
    assert.equal(B.$('hud').hidden, false, 'B maça girmeli');
    for (let i = 0; i < 160; i++) { A.frame(1); B.frame(1); await sleep(5); }
    B.key('KeyD');
    for (let i = 0; i < 60; i++) { A.frame(1); B.frame(1); await sleep(8); }
    B.key('KeyD', false);
    A.click('pause-btn'); A.click('pause-quit');
    for (let i = 0; i < 60; i++) { B.frame(2); await sleep(25); }
    assert.equal(B.$('hud').hidden, false);
    assert.match(B.$('toast').textContent + B.$('hud-feed').textContent, /host|left/i);
    const t1 = B.$('hud-timer').textContent;
    await sleep(1100); for (let i = 0; i < 30; i++) { B.frame(2); await sleep(5); }
    assert.notEqual(B.$('hud-timer').textContent, t1, 'yeni host saati ilerletmeli');
    assert.equal(errText(A), ''); assert.equal(errText(B), '');
  } finally { A.dispose(); B.dispose(); }
});
