'use strict';
// Sahte CaYaGame oda sunucusu: mesajları JSON olarak taşır, host'u ve ortak durumu yönetir.
const assert = require('node:assert/strict');

function makeHub() {
  const hub = { players: [], hostId: null, state: {}, clients: {}, bytes: {}, count: {}, maxMsg: 0, queue: [] };
  hub.deliver = function () {
    // Mesajlar bir "ağ turu" gecikmeyle teslim edilir.
    const q = hub.queue.splice(0, hub.queue.length);
    q.forEach((fn) => fn());
  };
  hub.broadcast = function (ev, data, except) {
    Object.keys(hub.clients).forEach((id) => { if (id !== except) hub.clients[id].emit(ev, data); });
  };
  hub.join = function (id, name) {
    const listeners = {};
    const me = { id, name, connected: true };
    const G = {
      on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = listeners[ev].filter((f) => f !== fn); }; },
      emit(ev, d) { (listeners[ev] || []).slice().forEach((f) => f(d)); },
      rooms: {
        get me() { return id; }, get isHost() { return hub.hostId === id; }, get hostId() { return hub.hostId; },
        get players() { return hub.players.slice(); }, get state() { return Object.assign({}, hub.state); }, get info() { return { mode: 'team' }; },
        send(data, opts) {
          const raw = JSON.stringify(data);
          hub.maxMsg = Math.max(hub.maxMsg, raw.length);
          hub.count[id] = (hub.count[id] || 0) + 1;
          assert.ok(raw.length <= 16 * 1024, 'mesaj 16 KB sınırını aşıyor: ' + raw.length);
          const to = (opts && opts.to) || 'others';
          hub.queue.push(() => {
            Object.keys(hub.clients).forEach((cid) => {
              const ok = to === 'all' || (to === 'others' && cid !== id) || (to === 'host' && cid === hub.hostId) || to === cid;
              if (ok) hub.clients[cid].emit('message', { from: id, data: JSON.parse(raw) });
            });
          });
          return Promise.resolve({});
        },
        setState(key, value) {
          const own = String(key).indexOf('players.' + id + '.') === 0;
          if (!own && hub.hostId !== id) return Promise.reject(new Error('NOT_HOST'));
          const v = value === undefined ? null : JSON.parse(JSON.stringify(value));
          if (v === null) delete hub.state[key]; else hub.state[key] = v;
          assert.ok(JSON.stringify(hub.state).length < 64 * 1024, 'oda durumu 64 KB sınırını aşıyor');
          hub.queue.push(() => hub.broadcast('state', { key, value: v, by: id }));
          return Promise.resolve({ ok: true });
        },
        setMyState(key, value) { return this.setState('players.' + id + '.' + key, value); },
        setProps() { return Promise.resolve({ ok: true }); },
        leave() { hub.leave(id); return Promise.resolve(true); },
      },
    };
    hub.clients[id] = G;
    hub.players.push(me);
    if (!hub.hostId) hub.hostId = id;
    hub.broadcast('player-join', me, id);
    return G;
  };
  hub.leave = function (id) {
    hub.players = hub.players.filter((p) => p.id !== id);
    delete hub.clients[id];
    hub.broadcast('player-leave', { id });
    if (hub.hostId === id) { hub.hostId = hub.players.length ? hub.players[0].id : null; hub.broadcast('host', hub.hostId); }
  };
  return hub;
}

function tick(nets, inputs, frames, hub) {
  for (let f = 0; f < frames; f++) {
    nets.forEach((n, i) => { if (n.active !== false) n.update(1 / 60, inputs[i] || { mx: 0, my: 0, aim: null, fire: false, ab: false }); });
    hub.deliver();
  }
}

module.exports = { makeHub, tick };
