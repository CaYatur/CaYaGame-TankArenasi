'use strict';
// Oyun kolu izin politikasıyla engellenirse (SecurityError) okuma çökmemeli ve bir daha denenmemeli.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('getGamepads SecurityError fırlatırsa oyun kolu okuması kapanır, hata fırlatılmaz', () => {
  require(path.join(__dirname, '..', 'js', 'input.js'));
  const inp = Object.create(globalThis.TA.Input.prototype);
  inp.pad = { index: -1, prev: [] };
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let calls = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads() { calls++; throw new DOMException('blocked', 'SecurityError'); } } });
  try {
    let r;
    assert.doesNotThrow(() => { r = inp.readPad(); });
    assert.equal(r, null);
    assert.equal(calls, 1);
    assert.doesNotThrow(() => inp.readPad());
    assert.equal(calls, 1, 'ilk hatadan sonra bir daha yoklanmamalı');
  } finally {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc);
  }
});

test('getGamepads çalışıyorsa oyun kolu okunur', () => {
  require(path.join(__dirname, '..', 'js', 'input.js'));
  const inp = Object.create(globalThis.TA.Input.prototype);
  inp.pad = { index: -1, prev: [] };
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const gp = { index: 0, connected: true, axes: [0, 0], buttons: [] };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads() { return [gp]; } } });
  try { assert.equal(inp.readPad(), gp); } finally { if (desc) Object.defineProperty(globalThis, 'navigator', desc); }
});
