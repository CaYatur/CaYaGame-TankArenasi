/* Tank Arenası: oyunun akışı. Menüler, maç oturumları, gösterge, ses, başarımlar ve kayıt. */
(async function () {
  'use strict';
  var TA = window.TA, D = TA.D, U = TA.U, UI = TA.UI;
  var $ = UI.$, el = UI.el, clear = UI.clear;
  var G = window.CaYaGame;

  await G.init({ languages: { default: 'tr', supported: ['tr', 'en'], files: 'locales/{lang}.json' } });
  var t = function (k, v) { return G.t(k, v); };
  var DEFAULT_AVATAR = 'assets/img/avatar.png';
  var reduceMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  // ------------------------------------------------------------------ ayarlar ve kayıt
  var settings = Object.assign({
    vol: 70, engine: true, shake: 70, reduced: Boolean(reduceMQ && reduceMQ.matches), guide: true, names: true, quality: 'high',
    mode: 'ffa', map: 'foundry', cls: 'striker', bots: 5, diff: 'normal', limit: null,
  }, G.storage.get('settings', {}) || {});
  function saveSettings() { G.storage.set('settings', settings).catch(function () {}); }

  var stats = { matches: 0, wins: 0, kills: 0, deaths: 0, walls: 0, picks: 0, ricKills: 0, bestWave: 0, classWins: {}, onlineWins: 0 };
  try { var sv = await G.save.load('stats'); if (sv && sv.data) stats = Object.assign(stats, sv.data); } catch (e) { /* */ }
  var unlocked = {};
  try { var al = await G.achievements.list(); ((al && al.unlocked) || []).forEach(function (a) { unlocked[a.id] = true; }); } catch (e) { /* */ }
  function saveStats() { G.save.store('stats', stats).catch(function () {}); }

  // ------------------------------------------------------------------ çizim, ses, giriş
  var canvas = $('game');
  var renderer = new TA.Renderer(canvas, { shake: settings.shake / 100, reduced: settings.reduced, quality: settings.quality });
  var sound = new TA.Sound(); sound.setVolume(settings.vol / 100);
  function applySettings() {
    renderer.opts.shake = settings.shake / 100; renderer.opts.reduced = settings.reduced; renderer.opts.quality = settings.quality;
    sound.setVolume(settings.vol / 100);
    document.documentElement.classList.toggle('reduced', settings.reduced);
  }
  applySettings();

  var input = new TA.Input(canvas, {
    unlock: function () { sound.unlock(); },
    key: function (code) {
      sound.unlock();
      if (code === 'Escape' || code === 'KeyP') { if (session) { togglePause(); return false; } closeOverlays(); }
      return true;
    },
    pause: function () { if (session) togglePause(); },
    touchMode: function (on) { $('touch').hidden = !on || !session; document.documentElement.classList.toggle('touch', on); },
    sticks: { moveBase: $('stick-move'), moveKnob: $('stick-move').firstElementChild, aimBase: $('stick-aim'), aimKnob: $('stick-aim').firstElementChild },
    pad: function (on) { if (on) toast(t('toast.pad')); },
  });
  $('touch-ab').addEventListener('touchstart', function (e) { input.touch.ab = true; e.preventDefault(); e.stopPropagation(); }, { passive: false });
  $('touch-ab').addEventListener('touchend', function (e) { input.touch.ab = false; e.preventDefault(); e.stopPropagation(); });
  document.addEventListener('pointerdown', function () { sound.unlock(); }, { once: false });

  function resize() {
    var r = canvas.getBoundingClientRect();
    renderer.resize(r.width || window.innerWidth, r.height || window.innerHeight, window.devicePixelRatio || 1);
  }
  window.addEventListener('resize', resize); resize();

  // ------------------------------------------------------------------ ekranlar
  var screens = ['boot', 'menu', 'setup', 'room'];
  var overlays = ['board', 'pause', 'results', 'settings', 'help', 'progress'];
  function show(name) {
    screens.forEach(function (s) { $(s).hidden = s !== name; });
    $('hud').hidden = name !== 'game';
    document.documentElement.dataset.screen = name;
  }
  function openOverlay(name) { $(name).hidden = false; }
  function closeOverlay(name) { $(name).hidden = true; }
  function closeOverlays() { ['settings', 'help', 'progress'].forEach(closeOverlay); }
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) { b.addEventListener('click', function () { sound.play('click'); closeOverlay(b.closest('.overlay').id); }); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (b) { b.addEventListener('click', function () { sound.play('click'); show('menu'); }); });

  var toastTimer = 0;
  function toast(msg) {
    var tEl = $('toast'); tEl.textContent = msg; tEl.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { tEl.hidden = true; }, 2600);
  }

  // ------------------------------------------------------------------ dil
  var langSel = $('lang');
  G.i18n.languages.forEach(function (l) { langSel.appendChild(el('option', { value: l, text: G.i18n.name(l) })); });
  langSel.value = G.i18n.lang;
  langSel.addEventListener('change', function () { G.i18n.set(langSel.value); });
  G.on('lang', function () { langSel.value = G.i18n.lang; G.i18n.apply(); rebuildTexts(); });

  // ------------------------------------------------------------------ oyuncu kartı
  function displayName() { return G.player.name || t('you'); }
  function renderMe() {
    $('me-name').textContent = displayName();
    $('me-avatar').src = G.player.avatarOr(DEFAULT_AVATAR);
    $('me-stats').textContent = t('menu.stats', { wins: stats.wins, kills: stats.kills, matches: stats.matches });
    $('sign-in').hidden = G.player.signedIn || G.env !== 'hub';
    $('guest-name').hidden = G.player.signedIn;
    if (!G.player.signedIn && document.activeElement !== $('name-input')) $('name-input').value = G.player.name || '';
  }
  $('sign-in').addEventListener('click', function (e) { e.preventDefault(); G.ui.signIn(); });
  $('name-save').addEventListener('click', function () {
    G.player.setName($('name-input').value).then(function () { toast(t('toast.nameSaved')); renderMe(); }).catch(function () { toast(t('toast.nameBad')); });
  });
  G.on('player', renderMe);

  // ------------------------------------------------------------------ kurulum: kip, harita, sınıf
  function segment(container, items, current, onPick) {
    clear(container);
    items.forEach(function (it) {
      var b = el('button', { type: 'button', class: 'seg-btn' + (it.id === current ? ' on' : ''), 'aria-pressed': String(it.id === current), text: it.label, disabled: it.disabled });
      b.addEventListener('click', function () { sound.play('click'); onPick(it.id); });
      container.appendChild(b);
    });
  }
  function mapCards(container, current, onPick, small) {
    clear(container);
    D.MAP_IDS.forEach(function (id) {
      var cv = el('canvas', { class: 'map-thumb', 'aria-hidden': 'true' });
      var b = el('button', { type: 'button', class: 'map-card' + (id === current ? ' on' : ''), 'aria-pressed': String(id === current) }, [cv, el('span', { text: t('maps.' + id) })]);
      b.addEventListener('click', function () { sound.play('click'); onPick(id); });
      container.appendChild(b);
      requestAnimationFrame(function () { UI.drawMapThumb(cv, id); });
      void small;
    });
  }
  var previewCanvases = [];
  function classCards(container, info, current, onPick) {
    clear(container);
    previewCanvases = previewCanvases.filter(function (p) { return document.body.contains(p.cv); });
    D.CLASS_IDS.forEach(function (id) {
      var cv = el('canvas', { class: 'cls-prev', width: 120, height: 120, 'aria-hidden': 'true' });
      var body = [cv, el('b', { text: t('cls.' + id + '.name') })];
      var b = el('button', { type: 'button', class: 'cls-card' + (id === current ? ' on' : ''), 'aria-pressed': String(id === current) }, body);
      b.addEventListener('click', function () { sound.play('click'); onPick(id); });
      container.appendChild(b);
      previewCanvases.push({ cv: cv, cls: id });
    });
    // Seçili sınıfın açıklaması ve değerleri kartların altında, tek yerde
    var bars = UI.classBars(current);
    clear(info);
    info.appendChild(el('p', { text: t('cls.' + current + '.desc') }));
    info.appendChild(el('p', { text: t('ab.' + D.CLASSES[current].ability) }));
    info.appendChild(el('div', { class: 'bars' }, ['armor', 'speed', 'power', 'bounce'].map(function (k) {
      return el('div', { class: 'bar' }, [el('span', { text: t('stat.' + k) }), el('i', {}, [el('b', { style: { width: Math.round(bars[k] * 100) + '%' } })])]);
    })));
  }
  function fillSelect(sel, items, value) {
    clear(sel);
    items.forEach(function (it) { sel.appendChild(el('option', { value: String(it.v), text: it.label })); });
    sel.value = String(value);
  }
  function modeItems(online) {
    void online;
    return D.MODE_IDS.map(function (m) { return { id: m, label: t('mode.' + m) }; });
  }
  function limitItems(mode) {
    var M = D.MODES[mode];
    return M.limits.map(function (l) { return { v: l, label: mode === 'waves' ? t('limit.none') : t('limit.' + mode, { n: l }) }; });
  }

  function renderSetup() {
    var mode = settings.mode;
    segment($('mode-seg'), modeItems(false), mode, function (m) { settings.mode = m; settings.limit = null; saveSettings(); renderSetup(); });
    $('mode-desc').textContent = t('mode.' + mode + 'Desc');
    mapCards($('map-list'), settings.map, function (id) { settings.map = id; saveSettings(); renderSetup(); });
    classCards($('class-list'), $('class-info'), settings.cls, function (id) { settings.cls = id; saveSettings(); renderSetup(); });
    var maxBots = 7;
    fillSelect($('bots'), Array.from({ length: maxBots }, function (_, i) { return { v: i + 1, label: String(i + 1) }; }), Math.min(maxBots, Math.max(1, settings.bots)));
    $('bots').closest('.field').hidden = mode === 'waves';
    $('diff').value = settings.diff;
    $('diff').closest('.field').hidden = mode === 'waves';
    var M = D.MODES[mode];
    fillSelect($('limit'), limitItems(mode), settings.limit != null && M.limits.indexOf(settings.limit) >= 0 ? settings.limit : M.defLimit);
    $('limit-field').hidden = mode === 'waves';
    previewAttract(settings.map, settings.cls);
  }
  $('bots').addEventListener('change', function () { settings.bots = +$('bots').value; saveSettings(); });
  $('diff').addEventListener('change', function () { settings.diff = $('diff').value; saveSettings(); });
  $('limit').addEventListener('change', function () { settings.limit = +$('limit').value; saveSettings(); });
  $('start-single').addEventListener('click', function () { sound.unlock(); sound.play('click'); startLocal(); });

  // ------------------------------------------------------------------ menü düğmeleri
  Array.prototype.forEach.call(document.querySelectorAll('[data-go]'), function (b) {
    b.addEventListener('click', function () {
      sound.unlock(); sound.play('click');
      var go = b.getAttribute('data-go');
      if (go === 'single') { if (settings.mode === 'waves') settings.mode = 'ffa'; renderSetup(); show('setup'); }
      else if (go === 'waves') { settings.mode = 'waves'; renderSetup(); show('setup'); }
      else if (go === 'online') goOnline();
      else if (go === 'help') { renderHelp(); openOverlay('help'); }
      else if (go === 'progress') { renderProgress(); openOverlay('progress'); }
      else if (go === 'settings') { renderSettings(); openOverlay('settings'); }
    });
  });

  // ------------------------------------------------------------------ ayarlar ekranı
  function renderSettings() {
    $('set-vol').value = settings.vol; $('set-shake').value = settings.shake; $('set-reduced').checked = settings.reduced;
    $('set-guide').checked = settings.guide; $('set-names').checked = settings.names; $('set-quality').value = settings.quality; $('set-engine').checked = settings.engine;
    $('set-shake').disabled = settings.reduced;
  }
  [['set-vol', 'vol', 'num'], ['set-shake', 'shake', 'num'], ['set-reduced', 'reduced', 'bool'], ['set-guide', 'guide', 'bool'], ['set-names', 'names', 'bool'], ['set-quality', 'quality', 'str'], ['set-engine', 'engine', 'bool']].forEach(function (s) {
    $(s[0]).addEventListener(s[2] === 'num' ? 'input' : 'change', function (e) {
      settings[s[1]] = s[2] === 'num' ? +e.target.value : s[2] === 'bool' ? e.target.checked : e.target.value;
      applySettings(); saveSettings(); renderSettings();
      if (s[1] === 'vol') { sound.unlock(); sound.play('click'); }
    });
  });

  // ------------------------------------------------------------------ nasıl oynanır
  function renderHelp() {
    var b = clear($('help-body'));
    var sec = function (title, items) { b.appendChild(el('h3', { text: title })); b.appendChild(el('ul', {}, items.map(function (x) { return el('li', { text: x }); }))); };
    sec(t('help.controls'), [t('help.kbMove'), t('help.kbAim'), t('help.kbFire'), t('help.kbAbility'), t('help.kbBoard'), t('help.pad'), t('help.touch')]);
    sec(t('help.walls'), [t('help.steel'), t('help.brick'), t('help.crate'), t('help.water'), t('help.bush')]);
    sec(t('help.powerups'), D.POWERUP_IDS.map(function (p) { return t('pu.' + p) + ': ' + t('pu.' + p + 'Desc'); }));
    sec(t('help.classes'), D.CLASS_IDS.map(function (c) { return t('cls.' + c + '.name') + ': ' + t('cls.' + c + '.desc') + ' ' + t('ab.' + D.CLASSES[c].ability); }));
    sec(t('help.modes'), D.MODE_IDS.map(function (m) { return t('mode.' + m) + ': ' + t('mode.' + m + 'Desc'); }));
    sec(t('help.tips'), [t('help.tip1'), t('help.tip2'), t('help.tip3'), t('help.tip4')]);
  }

  // ------------------------------------------------------------------ başarımlar ve skor
  var BOARDS = ['kills', 'wins', 'waves'];
  var boardSel = 'kills';
  function renderProgress() {
    segment($('board-seg'), BOARDS.map(function (b) { return { id: b, label: t('lb.' + b) }; }), boardSel, function (b) { boardSel = b; renderProgress(); });
    var list = clear($('top-list'));
    list.appendChild(el('li', { class: 'muted', text: t('progress.loading') }));
    G.scores.top(boardSel, { limit: 10 }).then(function (r) {
      clear(list);
      var rows = (r && r.top) || [];
      if (!rows.length) {
        var mine = boardSel === 'kills' ? stats.kills : boardSel === 'wins' ? stats.wins : stats.bestWave;
        list.appendChild(el('li', { class: 'muted', text: r && r.local ? t('progress.localOnly', { n: mine }) : t('progress.empty') }));
      }
      rows.forEach(function (row) {
        list.appendChild(el('li', {}, [el('span', { class: 'rank', text: String(row.rank) }), el('img', { src: row.avatar || DEFAULT_AVATAR, alt: '', width: 24, height: 24 }), el('span', { class: 'nm', text: row.name || t('guest') }), el('b', { text: G.i18n.number(row.score) })]));
      });
      if (r && r.me && r.me.rank > 10) list.appendChild(el('li', { class: 'me' }, [el('span', { class: 'rank', text: String(r.me.rank) }), el('span', { class: 'nm', text: t('you') }), el('b', { text: G.i18n.number(r.me.score) })]));
    }).catch(function () { clear(list).appendChild(el('li', { class: 'muted', text: t('progress.empty') })); });
    var bl = clear($('badge-list'));
    D.ACHIEVEMENTS.forEach(function (id) {
      var on = Boolean(unlocked[id]);
      bl.appendChild(el('li', { class: on ? 'on' : '' }, [el('span', { class: 'badge-ico', 'aria-hidden': 'true', text: on ? '★' : '☆' }), el('div', {}, [el('b', { text: t('ach.' + id + '.name') }), el('small', { text: t('ach.' + id + '.desc') })])]));
    });
  }

  // ------------------------------------------------------------------ oturumlar
  var session = null;   // { kind: 'local'|'net', world, update(dt, inp) }
  var paused = false;
  var myPid = 'me';
  var matchInfo = null; // { online, cls, startedAt }

  function LocalSession(cfg) {
    var M = D.MODES[cfg.mode];
    this.kind = 'local';
    this.cfg = cfg;
    this.world = new TA.World({ map: cfg.map, mode: cfg.mode, limit: cfg.limit != null ? cfg.limit : M.defLimit, diff: cfg.diff, seed: (Date.now() & 0x7fffffff) || 1 });
    this.me = this.world.addPlayer({ pid: myPid, name: displayName(), cls: cfg.cls, team: M.teams && !M.coop ? 0 : undefined });
    if (cfg.mode !== 'waves') {
      var names = TA.Bot.NAMES.slice().sort(function () { return Math.random() - 0.5; });
      for (var i = 0; i < cfg.bots; i++) this.world.addPlayer({ pid: 'bot:' + i, name: names[i % names.length], bot: true, cls: D.CLASS_IDS[Math.floor(Math.random() * 4)], diff: cfg.diff });
    }
    this.acc = 0;
  }
  LocalSession.prototype.update = function (dt, inp) {
    var w = this.world; var events = [];
    if (paused) { w.tanks.forEach(function (tk) { tk.rx = tk.x; tk.ry = tk.y; tk.ra = tk.a; tk.rtur = tk.tur; }); return events; }
    w.setInput(myPid, inp);
    this.acc = Math.min(this.acc + dt, 6 / 60);
    while (this.acc >= 1 / 60) { this.acc -= 1 / 60; w.step(1 / 60); Array.prototype.push.apply(events, w.takeEvents()); }
    w.tanks.forEach(function (tk) { tk.rx = tk.x; tk.ry = tk.y; tk.ra = tk.a; tk.rtur = tk.tur; });
    return events;
  };
  LocalSession.prototype.myTank = function () { return this.world.tankByPid(myPid); };

  function NetSession(net) { this.kind = 'net'; this.net = net; }
  Object.defineProperty(NetSession.prototype, 'world', { get: function () { return this.net.world; } });
  NetSession.prototype.update = function (dt, inp) { return this.net.update(dt, inp); };
  NetSession.prototype.myTank = function () { return this.net.world ? this.net.world.tankByPid(G.rooms.me) : null; };

  function startLocal() {
    var cfg = { mode: settings.mode, map: settings.map, cls: settings.cls, bots: settings.bots, diff: settings.diff, limit: settings.limit != null && D.MODES[settings.mode].limits.indexOf(settings.limit) >= 0 ? settings.limit : null };
    myPid = 'me';
    session = new LocalSession(cfg);
    matchInfo = { online: false, cls: cfg.cls, mode: cfg.mode, done: false };
    beginMatchView(session.world);
  }

  function beginMatchView(world) {
    attract = null;
    renderer.setWorld(world);
    paused = false; closeOverlay('pause'); closeOverlay('results'); closeOverlays();
    show('game');
    $('touch').hidden = !document.documentElement.classList.contains('touch');
    clear($('hud-feed')); lastCountdown = -1; hudT = 0;
    input.reset();
    if (input.lastDevice !== 'touch') canvas.focus && canvas.focus();
  }

  function endSession(toMenu) {
    session = null; paused = false;
    closeOverlay('pause'); closeOverlay('results'); closeOverlay('board');
    sound.engineSet(0, false);
    if (toMenu) { renderMe(); show('menu'); startAttract(); }
  }

  function togglePause() {
    if (!session) return;
    if ($('results').hidden === false) return;
    paused = !paused;
    $('pause').hidden = !paused;
    $('pause-hint').textContent = session.kind === 'net' ? t('pause.online') : '';
    if (paused) input.reset();
  }
  $('pause-btn').addEventListener('click', function () { sound.play('click'); togglePause(); });
  $('pause-resume').addEventListener('click', function () { togglePause(); });
  $('pause-settings').addEventListener('click', function () { renderSettings(); openOverlay('settings'); });
  $('pause-help').addEventListener('click', function () { renderHelp(); openOverlay('help'); });
  $('pause-quit').addEventListener('click', function () {
    if (session && session.kind === 'net') { leaveRoom(); return; }
    endSession(true);
  });
  G.on('pause', function () { if (session && session.kind === 'local' && !paused) togglePause(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { input.reset(); }
    else if (net) { input.reset(); net.resync(); }
  });
  window.addEventListener('blur', function () { input.reset(); });
  function reportPlayer(pid) {
    if (!pid || pid === G.rooms.me || !G.rooms.report) return;
    G.rooms.report(pid).catch(function (err) { if (err && err.code !== 'CANCELLED') toast(t('toast.reportFail')); });
  }

  // ------------------------------------------------------------------ çevrimiçi
  var net = null;
  async function goOnline() {
    if (G.env === 'offline') { toast(t('toast.offline')); return; }
    if (!G.player.name && !G.player.signedIn) {
      var typed = ($('name-input').value || '').trim();
      if (typed.length >= 2) { try { await G.player.setName(typed); } catch (e) { /* */ } }
    }
    try {
      if (G.rooms.inRoom) enterRoom();
      else { await G.rooms.openLobby(); if (G.rooms.inRoom && !net) enterRoom(); }
    } catch (e) {
      if (e && e.code === 'NO_BROADCAST') toast(t('toast.noBroadcast'));
      else if (e && e.code !== 'CANCELLED') toast(t('toast.roomFail'));
    }
  }
  G.on('room', function () { if (!net) enterRoom(); });
  G.on('room-closed', function () { if (net) { toast(t('toast.roomClosed')); disposeNet(); endSession(true); } });
  G.on('kicked', function () { if (net) { toast(t('toast.kicked')); disposeNet(); endSession(true); } });

  function enterRoom() {
    if (net) net.dispose();
    net = new TA.Net(G, {
      lobby: function () { if (!session) renderRoom(); },
      phase: function (ph) { onNetPhase(ph); },
      world: function (w) { if (session && session.kind === 'net') renderer.setWorld(w); },
      events: function (evs) { pendingNetEvents.push.apply(pendingNetEvents, evs); },
      host: function (me) { if (me) toast(t('toast.nowHost')); renderRoom(); },
      disconnect: function (d) { if (d && d.player && d.player.id !== G.rooms.me) toast(t(d.off ? 'toast.disconnected' : 'toast.reconnected', { name: d.player.name || t('guest') })); },
      start: function () { if (net && net.isHost && !session) $('room-start').click(); },
      result: function () {},
    });
    net.enter();
    // Seçimlerimizi odaya bildir
    var ps = net.playerState(G.rooms.me);
    if (!ps.cls) net.setMy('cls', settings.cls);
    if (ps.ready === undefined) net.setMy('ready', false);
    show('room'); renderRoom();
    if (net.phase === 'playing' && !net.isHost) toast(t('toast.joining'));
  }
  var pendingNetEvents = [];

  function disposeNet() { if (net) { net.dispose(); net = null; } }
  function leaveRoom() {
    var n = net; net = null;
    if (n) n.leave();
    endSession(true);
  }
  $('room-leave').addEventListener('click', function () { sound.play('click'); leaveRoom(); });
  $('room-invite').addEventListener('click', function () {
    var code = G.rooms.code || '';
    var link = 'https://game.cayadev.com/' + G.i18n.lang + '/play/' + ((G.game && G.game.slug) || 'tank-arenasi') + '?room=' + code;
    var done = function () { toast(t('toast.copied')); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, function () { toast(link); });
    else toast(link);
  });

  function onNetPhase(ph) {
    if (ph === 'playing' || ph === 'joining') {
      if (net && net.world && (!session || session.kind !== 'net')) {
        session = new NetSession(net);
        var tk = net.world.tankByPid(G.rooms.me);
        matchInfo = { online: true, cls: tk ? tk.cls : settings.cls, mode: net.world.mode, done: false };
        beginMatchView(net.world);
      } else if (!net || !net.world) { waitingForWorld = true; }
    } else if (ph === 'lobby') {
      if (session && session.kind === 'net') { endSession(false); }
      closeOverlay('results');
      show('room'); renderRoom();
    }
  }
  var waitingForWorld = false;

  function renderRoom() {
    if (!net) return;
    $('room-code').textContent = G.rooms.code || '';
    var players = G.rooms.players; var host = G.rooms.hostId; var me = G.rooms.me;
    if (!session) previewAttract(net.cfg.map);
    var cfg = net.cfg; var isHost = net.isHost; var M = D.MODES[cfg.mode] || D.MODES.team;
    var ul = clear($('room-players'));
    players.forEach(function (p) {
      var ps = net.playerState(p.id);
      var teamLbl = M.teams && !M.coop ? (ps.team === 0 ? t('team.red') : ps.team === 1 ? t('team.blue') : t('team.auto')) : '';
      ul.appendChild(el('li', { class: (p.id === me ? 'me ' : '') + (p.connected === false ? 'off' : '') }, [
        el('img', { src: p.avatar || DEFAULT_AVATAR, alt: '', width: 32, height: 32 }),
        el('span', { class: 'nm', text: (p.name || t('guest')) + (p.id === me ? ' (' + t('you') + ')' : '') }),
        el('small', { text: t('cls.' + (ps.cls || 'striker') + '.name') + (teamLbl ? ' · ' + teamLbl : '') }),
        p.id === host ? el('span', { class: 'pill', text: t('room.host') }) : null,
        p.connected === false ? el('span', { class: 'pill off', text: t('room.disconnected') }) : null,
        el('span', { class: 'pill ' + (ps.ready ? 'ok' : ''), text: ps.ready ? t('room.isReady') : t('room.notReady') }),
        p.id !== me && G.rooms.report ? el('button', { class: 'btn-report', type: 'button', 'data-report': p.id, 'aria-label': t('room.reportPlayer', { name: p.name || t('guest') }), text: t('room.report'), on: { click: function () { reportPlayer(p.id); } } }) : null,
      ]));
    });
    var myState = net.playerState(me);
    $('team-pick').hidden = !(M.teams && !M.coop);
    segment($('team-seg'), [{ id: 'auto', label: t('team.auto') }, { id: 0, label: t('team.red') }, { id: 1, label: t('team.blue') }],
      myState.team === 0 || myState.team === 1 ? myState.team : 'auto',
      function (id) { net.setMy('team', id === 'auto' ? null : id); });
    classCards($('room-classes'), $('room-class-info'), myState.cls || settings.cls, function (id) { settings.cls = id; saveSettings(); net.setMy('cls', id); });
    $('room-host-hint').textContent = isHost ? t('room.hostHint') : t('room.guestHint');
    segment($('room-mode-seg'), D.MODE_IDS.map(function (m) { return { id: m, label: t('mode.' + m), disabled: !isHost }; }), cfg.mode, function (m) { net.setCfg({ mode: m, limit: null }); });
    mapCards($('room-maps'), cfg.map, function (id) { if (isHost) net.setCfg({ map: id }); }, true);
    Array.prototype.forEach.call($('room-maps').querySelectorAll('button'), function (b) { b.disabled = !isHost; });
    fillSelect($('room-bots'), Array.from({ length: 9 }, function (_, i) { return { v: i, label: i === 0 ? t('room.noBots') : t('room.fillTo', { n: i }) }; }), cfg.bots);
    $('room-bots').disabled = !isHost; $('room-bots').closest('.field').hidden = cfg.mode === 'waves';
    $('room-diff').value = cfg.diff; $('room-diff').disabled = !isHost;
    fillSelect($('room-limit'), limitItems(cfg.mode), cfg.limit != null ? cfg.limit : M.defLimit);
    $('room-limit').disabled = !isHost; $('room-limit').closest('.field').hidden = cfg.mode === 'waves';
    $('room-ready').textContent = myState.ready ? t('room.unready') : t('room.ready');
    $('room-ready').classList.toggle('primary', !isHost && !myState.ready); // misafirin ana eylemi
    $('room-start').hidden = !isHost;
    var allReady = net.allReady();
    $('room-start').textContent = t('room.start');
    $('room-start').disabled = !allReady;
    if (isHost && !allReady) $('room-host-hint').textContent = t('room.allReady');
    if (net.phase === 'playing' && !isHost) $('room-host-hint').textContent = t('room.inProgress');
  }
  $('room-bots').addEventListener('change', function () { if (net) net.setCfg({ bots: +$('room-bots').value }); });
  $('room-diff').addEventListener('change', function () { if (net) net.setCfg({ diff: $('room-diff').value }); });
  $('room-limit').addEventListener('change', function () { if (net) net.setCfg({ limit: +$('room-limit').value }); });
  $('room-ready').addEventListener('click', function () { if (!net) return; sound.play('click'); var r = !net.playerState(G.rooms.me).ready; net.setMy('ready', r); syncSiteReady(r); });
  // Hazır durumu sitenin sosyal menüsü / sunucu ile de eşitlensin
  function syncSiteReady(v) {
    var R = G.rooms; if (!R) return;
    try {
      var pr = typeof R.setReady === 'function' ? R.setReady(!!v) : typeof R.ready === 'function' ? R.ready(!!v) : null;
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) { /* */ }
  }
  $('room-start').addEventListener('click', function () {
    if (!net || !net.isHost) return;
    if (!net.allReady()) { renderRoom(); return; }
    sound.unlock(); sound.play('click');
    net.startMatch();
    session = new NetSession(net);
    var tk = net.world.tankByPid(G.rooms.me);
    matchInfo = { online: true, cls: tk ? tk.cls : settings.cls, mode: net.world.mode, done: false };
    beginMatchView(net.world);
  });

  // ------------------------------------------------------------------ olaylar → ses, akış, gösterge
  var lastCountdown = -1;
  function myTank() { return session ? session.myTank() : null; }

  function soundFor(e, me) {
    var w = session.world; var vol = 1, pan = 0;
    if (e.x !== undefined && me) {
      var d = U.dist(e.x, e.y, me.rx !== undefined ? me.rx : me.x, me.ry !== undefined ? me.ry : me.y);
      vol = U.clamp(1.15 - d / 900, 0.12, 1);
      pan = U.clamp((e.x - (me.rx || me.x)) / 600, -0.8, 0.8);
    }
    var myId = me ? me.id : -1;
    switch (e.e) {
      case 'shot': sound.play(e.c === 'bastion' || e.h ? 'shot-heavy' : e.c === 'scout' ? 'shot-light' : e.c === 'ricochet' ? 'shot-ric' : 'shot', e.id === myId ? 1 : vol * 0.8, pan); break;
      case 'ric': sound.play('ric', vol, pan); break;
      case 'boom': sound.play(e.s >= 2 ? 'boom-big' : 'boom', vol * (e.s >= 2 ? 1 : 0.7), pan); break;
      case 'break': sound.play('break', vol, pan); break;
      case 'chip': sound.play('chip', vol, pan); break;
      case 'hit': if (e.id === myId) sound.play('hurt'); else sound.play('hit', vol, pan); break;
      case 'block': sound.play('block', vol, pan); break;
      case 'pick': if (e.id === myId) sound.play('pick'); break;
      case 'pu': sound.play('pu', vol * 0.6, pan); break;
      case 'kill': if (e.v === myId) sound.play('death'); else if (e.k === myId) sound.play('kill'); else sound.play('boom-big', vol * 0.8, pan); break;
      case 'clash': sound.play('clash', vol, pan); break;
      case 'ab': sound.play(e.k === 'dash' ? 'dash' : e.k === 'shield' ? 'shield' : e.k === 'mine' ? 'mine' : 'shot-heavy', e.id === myId ? 1 : vol, pan); break;
      case 'go': sound.play('go'); break;
      case 'wave': sound.play('wave'); break;
      case 'zone': sound.play('zone'); break;
    }
    void w;
  }

  function nameOf(tk) {
    if (!tk) return t('hud.world');
    if (tk.name) return tk.name;
    return t('hud.bot');
  }

  function feed(html) {
    var ul = $('hud-feed');
    var li = el('li', {}, html);
    ul.insertBefore(li, ul.firstChild);
    while (ul.children.length > 5) ul.removeChild(ul.lastChild);
    setTimeout(function () { li.classList.add('fade'); setTimeout(function () { if (li.parentNode) li.parentNode.removeChild(li); }, 600); }, 5000);
  }

  function banner(text, sub, ms) {
    var b = $('hud-banner'); clear(b);
    b.appendChild(el('b', { text: text })); if (sub) b.appendChild(el('small', { text: sub }));
    b.hidden = false; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    clearTimeout(banner.tm); banner.tm = setTimeout(function () { b.hidden = true; }, ms || 1800);
  }

  function handleFlow(events, me) {
    var w = session.world;
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.e === 'kill') {
        var k = w.tankById(e.k), v = w.tankById(e.v);
        var color = function (tk) { return renderer.tankColor(tk); };
        var parts = [];
        if (k && k !== v) parts.push(el('b', { style: { color: color(k) }, text: nameOf(k) }), el('span', { class: 'kf-ico', text: e.r ? ' ⤳ ' : ' ▸ ' }));
        parts.push(el('b', { style: { color: color(v) }, text: nameOf(v) }));
        if (!k || k === v) parts.push(el('small', { text: ' ' + t('hud.selfDestruct') }));
        if (e.r) parts.push(el('small', { text: ' ' + t('hud.ricochet') }));
        feed(parts);
        if (me && e.k === me.id && e.v !== me.id) { banner(t('hud.youKilled', { name: nameOf(v) }), e.r ? t('hud.ricochet') : null, 1200); }
        if (me && k === me && k.multi >= 3 && k.killTimes && k.killTimes.length >= 3) banner(t('hud.triple'), null, 1400);
      } else if (e.e === 'go') banner(t('hud.go'), null, 900);
      else if (e.e === 'wave') banner(t('hud.wave', { n: e.n }), t('hud.waveSub'), 2200);
      else if (e.e === 'clear') banner(t('hud.waveClear', { n: e.n }), null, 2000);
      else if (e.e === 'zone') feed([el('b', { style: { color: D.COLORS.team[e.team] }, text: t(e.team === 0 ? 'team.red' : 'team.blue') }), el('span', { text: ' ' + t('hud.zoneTaken') })]);
      else if (e.e === 'leave') feed([el('span', { text: t('hud.left', { name: e.name || t('guest') }) })]);
      else if (e.e === 'pick' && me && e.id === me.id) feed([el('span', { style: { color: TA.Renderer.PU_COLORS[e.k] }, text: t('pu.' + e.k) })]);
      else if (e.e === 'end') onMatchEnd();
    }
  }

  // ------------------------------------------------------------------ gösterge (HUD)
  var hudT = 0;
  function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function updateHud(dt, me) {
    var w = session.world; if (!w) return;
    // Geri sayım
    if (w.phase === 'countdown') {
      var c = Math.ceil(w.phaseT);
      if (c !== lastCountdown && c > 0) { lastCountdown = c; banner(String(c), t('mode.' + w.mode), 800); sound.play('beep'); }
    }
    hudT -= dt; if (hudT > 0) return; hudT = 0.1;
    var score = clear($('hud-score'));
    if (w.M.teams && !w.M.coop) {
      score.appendChild(el('span', { class: 'ts red', text: String(w.teamScore[0]) }));
      score.appendChild(el('small', { text: w.mode === 'zone' ? t('hud.zoneTo', { n: w.limit }) : t('hud.killsTo', { n: w.limit }) }));
      score.appendChild(el('span', { class: 'ts blue', text: String(w.teamScore[1]) }));
    } else if (w.mode === 'waves') {
      var alive = w.tanks.filter(function (x) { return x.bot && x.alive; }).length + w.waveQueue;
      score.appendChild(el('span', { class: 'ts', text: t('hud.waveShort', { n: w.wave }) }));
      score.appendChild(el('small', { text: t('hud.enemiesLeft', { n: alive }) }));
    } else {
      var st = w.standings(); var top = st[0];
      var mine = me ? me.score : 0; var rank = me ? st.indexOf(me) + 1 : 0;
      score.appendChild(el('span', { class: 'ts', text: String(mine) }));
      score.appendChild(el('small', { text: t('hud.rank', { n: rank, total: st.length }) + ' · ' + t('hud.leader', { n: top ? top.score : 0, limit: w.limit }) }));
    }
    $('hud-timer').textContent = w.timeLimit > 0 ? fmtTime(w.timeLimit - w.t) : fmtTime(w.t);
    $('hud-timer').classList.toggle('low', w.timeLimit > 0 && w.timeLimit - w.t < 30);
    // Can, yetenek, güçlendiriciler
    if (me) {
      var k = U.clamp(me.hp / me.maxHp, 0, 1);
      $('hud-hp').style.width = (k * 100).toFixed(1) + '%';
      $('hud-hp').className = 'hp-fill ' + (k > 0.5 ? 'ok' : k > 0.25 ? 'warn' : 'bad');
      $('hud-hp-txt').textContent = Math.max(0, Math.ceil(me.hp)) + ' / ' + me.maxHp;
      var C = D.CLASSES[me.cls]; var cd = Math.max(0, me.abCd);
      $('hud-ab-ring').style.width = (100 * (1 - Math.min(1, cd / C.abilityCd))).toFixed(1) + '%';
      $('hud-ab').classList.toggle('ready', cd <= 0);
      $('hud-ab-txt').textContent = t('abShort.' + C.ability) + (cd > 0 ? ' ' + Math.ceil(cd) : '');
      var bl = clear($('hud-buffs'));
      Object.keys(me.buffs || {}).forEach(function (b) { bl.appendChild(el('li', { style: { borderColor: TA.Renderer.PU_COLORS[b] } }, [el('span', { text: t('pu.' + b) }), el('small', { text: Math.ceil(me.buffs[b]) + 's' })])); });
      if (me.shield > 0) bl.appendChild(el('li', { style: { borderColor: TA.Renderer.PU_COLORS.shield } }, [el('span', { text: t('pu.shield') }), el('small', { text: Math.ceil(me.shield) + 's' })]));
      var rs = $('hud-respawn');
      if (!me.alive && w.phase === 'play') {
        rs.hidden = false;
        rs.textContent = me.waiting || me.respawn < 0 ? t('hud.waitWave') : t('hud.respawn', { n: Math.max(1, Math.ceil(me.respawn)) });
      } else rs.hidden = true;
    } else { $('hud-respawn').hidden = w.phase !== 'play'; $('hud-respawn').textContent = t('hud.spectating'); }
    if (!$('board').hidden) renderBoard();
  }

  function renderBoard() {
    var w = session.world; if (!w) return;
    $('board-title').textContent = t('mode.' + w.mode) + ' · ' + t('maps.' + w.mapId);
    var tb = clear($('board-table'));
    tb.appendChild(el('tr', {}, ['', t('board.player'), t('board.kills'), t('board.deaths'), t('board.score')].map(function (h) { return el('th', { text: h }); })));
    var rows = w.standings();
    if (w.M.teams && !w.M.coop) rows.sort(function (a, b) { return a.team - b.team || b.score - a.score; });
    var me = myTank();
    rows.forEach(function (tk) {
      tb.appendChild(el('tr', { class: tk === me ? 'me' : '' }, [
        el('td', {}, [el('i', { class: 'dot', style: { background: renderer.tankColor(tk) } })]),
        el('td', { text: nameOf(tk) + (tk.bot ? ' · ' + t('hud.bot') : '') + ' · ' + t('cls.' + tk.cls + '.name') }),
        el('td', { text: String(tk.kills) }), el('td', { text: String(tk.deaths) }), el('td', { text: String(tk.score) }),
        matchInfo && matchInfo.online && !tk.bot && tk.pid !== G.rooms.me && G.rooms.report
          ? el('td', {}, [el('button', { class: 'btn-report', type: 'button', 'data-report': tk.pid, 'aria-label': t('room.reportPlayer', { name: nameOf(tk) }), text: t('room.report'), on: { click: function () { reportPlayer(tk.pid); } } })])
          : (matchInfo && matchInfo.online ? el('td', {}) : null),
      ]));
    });
  }

  // ------------------------------------------------------------------ maç sonu, başarımlar, skor
  function unlock(id, fresh) {
    if (unlocked[id]) return;
    unlocked[id] = true; fresh.push(id);
    G.achievements.unlock(id).catch(function () {});
  }

  function onMatchEnd() {
    if (!session || !matchInfo || matchInfo.done) return;
    matchInfo.done = true;
    var w = session.world; var me = myTank(); var win = w.winner || {};
    var won = false;
    if (me) {
      if (win.tank) won = win.tank === me.id;
      else if (win.team !== undefined) won = win.team === me.team;
    }
    var fresh = [];
    if (me) {
      stats.matches++; stats.kills += me.kills; stats.deaths += me.deaths; stats.walls += me.walls || 0; stats.picks |= me.picks || 0; stats.ricKills += me.ricKills || 0;
      if (won) { stats.wins++; stats.classWins[me.cls] = (stats.classWins[me.cls] || 0) + 1; if (matchInfo.online) stats.onlineWins++; }
      if (w.mode === 'waves') stats.bestWave = Math.max(stats.bestWave, w.wave);
      if (me.kills > 0) unlock('first-blood', fresh);
      if (won) unlock('first-win', fresh);
      if (me.ricKills > 0) unlock('ricochet-kill', fresh);
      if (stats.walls >= 50) unlock('wall-breaker', fresh);
      if (me.multi >= 3) unlock('triple', fresh);
      if (won && me.deaths === 0) unlock('untouchable', fresh);
      if (w.mode === 'waves' && w.wave >= 5) unlock('wave-5', fresh);
      if (w.mode === 'waves' && w.wave >= 10) unlock('wave-10', fresh);
      if (D.CLASS_IDS.every(function (c) { return stats.classWins[c] > 0; })) unlock('all-classes', fresh);
      if (won && matchInfo.online) unlock('online-win', fresh);
      if ((me.zoneTime || 0) >= 30) unlock('zone-hold', fresh);
      if (stats.picks === (1 << D.POWERUP_IDS.length) - 1) unlock('collector', fresh);
      saveStats();
      G.scores.submit('kills', stats.kills).catch(function () {});
      G.scores.submit('wins', stats.wins).catch(function () {});
      if (w.mode === 'waves') G.scores.submit('waves', w.wave).catch(function () {});
    }
    setTimeout(function () { showResults(won, fresh); }, 1400);
    if (w.mode === 'waves') sound.play(w.wave >= 5 ? 'win' : 'lose');
    else sound.play(won ? 'win' : 'lose');
  }

  function showResults(won, fresh) {
    if (!session) return;
    var w = session.world; var me = myTank(); var win = w.winner || {};
    var title, sub = '';
    if (w.mode === 'waves') { title = t('results.waveTitle', { n: w.wave }); sub = t('results.waveSub', { best: stats.bestWave }); }
    else if (win.draw) title = t('results.draw');
    else if (win.team !== undefined) { title = won ? t('results.teamWin') : t('results.teamLose'); sub = t(win.team === 0 ? 'team.red' : 'team.blue') + ' ' + w.teamScore[win.team] + ' – ' + w.teamScore[1 - win.team]; }
    else { var wt = w.tankById(win.tank); title = won ? t('results.win') : t('results.lose'); sub = t('results.winner', { name: nameOf(wt) }); }
    $('res-title').textContent = title; $('res-sub').textContent = sub;
    var tb = clear($('res-table'));
    tb.appendChild(el('tr', {}, ['', t('board.player'), t('board.kills'), t('board.deaths'), t('board.score'), t('board.damage')].map(function (h) { return el('th', { text: h }); })));
    w.standings().filter(function (tk) { return !(w.mode === 'waves' && tk.bot); }).forEach(function (tk) {
      tb.appendChild(el('tr', { class: tk === me ? 'me' : '' }, [
        el('td', {}, [el('i', { class: 'dot', style: { background: renderer.tankColor(tk) } })]),
        el('td', { text: nameOf(tk) + ' · ' + t('cls.' + tk.cls + '.name') }),
        el('td', { text: String(tk.kills) }), el('td', { text: String(tk.deaths) }), el('td', { text: String(tk.score) }), el('td', { text: String(tk.dmgDealt || 0) }),
      ]));
    });
    var ul = clear($('res-unlocks'));
    fresh.forEach(function (id) { ul.appendChild(el('li', {}, [el('b', { text: '★ ' + t('ach.' + id + '.name') }), el('small', { text: t('ach.' + id + '.desc') })])); });
    if (fresh.length) sound.play('ach');
    var online = session.kind === 'net';
    $('res-again').hidden = online && !(net && net.isHost);
    $('res-lobby').hidden = !online || !(net && net.isHost);
    $('res-menu').textContent = online ? t('room.leave') : t('results.menu');
    if (online && !(net && net.isHost)) { var wh = t('results.waitHost'); $('res-sub').textContent = sub ? sub + ' · ' + wh : wh.charAt(0).toLocaleUpperCase(G.i18n.lang) + wh.slice(1); }
    openOverlay('results');
  }
  $('res-again').addEventListener('click', function () {
    sound.play('click');
    if (session && session.kind === 'net') { if (net && net.isHost) { net.startMatch(); session = new NetSession(net); matchInfo = { online: true, cls: settings.cls, mode: net.world.mode, done: false }; beginMatchView(net.world); } return; }
    startLocal();
  });
  $('res-lobby').addEventListener('click', function () { sound.play('click'); if (net && net.isHost) net.endToLobby(); });
  $('res-menu').addEventListener('click', function () { sound.play('click'); if (session && session.kind === 'net') leaveRoom(); else endSession(true); });

  // ------------------------------------------------------------------ arka plan: menüde botlar oynar
  var attract = null;
  function startAttract(map, cls) {
    map = map || D.MAP_IDS[Math.floor(Math.random() * D.MAP_IDS.length)];
    var w = new TA.World({ map: map, mode: 'ffa', limit: 999, timeLimit: 0, countdown: 0, seed: Date.now() & 0xffff });
    for (var i = 0; i < 6; i++) w.addPlayer({ pid: 'a' + i, name: '', bot: true, cls: !i && cls ? cls : D.CLASS_IDS[i % 4], diff: 'normal' });
    attract = { world: w, acc: 0, map: map, cls: cls, star: 0 };
    renderer.setWorld(w);
  }
  /** Kurulumda ve odada sahne seçilen haritayı (ve sınıfı) gösterir. */
  function previewAttract(map, cls) {
    if (session || !attract && $('menu').hidden && $('setup').hidden && $('room').hidden) return;
    if (!attract || attract.map !== map || cls && attract.cls !== cls) startAttract(map, cls);
  }
  /** Menü yüzeyinin açıkta bıraktığı alan: geniş ekranda sağ taraf, telefonda üst taraf. */
  function sceneArea() {
    var w = renderer.w, h = renderer.h;
    var stacked = w <= 700 || (w <= 1000 && h > w);
    if (!$('room').hidden) return { x: 0, y: 0, w: w, h: h };
    if (stacked) return { x: 0, y: 0, w: w, h: h * 0.27 + w * 0.2493 };
    var wrap = $($('setup').hidden ? 'menu' : 'setup').querySelector('.side-wrap').getBoundingClientRect();
    var x = Math.max(0, Math.min(w * 0.7, wrap.right - h * 0.06));
    return { x: x, y: 0, w: w - x, h: h };
  }
  /** Menüde izlenen tank: vurulursa sıradaki canlı tanka geçilir. */
  function attractStar() {
    var ts = attract.world.tanks; var s = ts[attract.star];
    if (!s || !s.alive) { for (var i = 0; i < ts.length; i++) if (ts[i].alive) { attract.star = i; s = ts[i]; break; } }
    return s && s.alive ? s : null;
  }

  // ------------------------------------------------------------------ ana döngü
  var last = performance.now();
  var engineT = 0;
  function frame(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    var inGameUI = $('settings').hidden && $('help').hidden;
    if (session && session.world) {
      if (waitingForWorld && session.kind !== 'net') waitingForWorld = false;
      var me = myTank();
      var inp = inGameUI && !paused ? input.read(me, function (x, y) { return renderer.toWorld(x, y); }, dt) : { mx: 0, my: 0, aim: null, fire: false, ab: false };
      if (!settings.engine) sound.engineSet(0, false);
      var events = session.update(dt, inp) || [];
      if (pendingNetEvents.length) { events = events.concat(pendingNetEvents); pendingNetEvents = []; }
      if (renderer.world !== session.world) renderer.setWorld(session.world);
      me = myTank();
      renderer.handleEvents(events, me ? me.id : -1);
      for (var i = 0; i < events.length; i++) soundFor(events[i], me);
      handleFlow(events, me);
      $('board').hidden = !(inp.scoreboard && $('results').hidden);
      updateHud(dt, me);
      if (settings.engine && me && me.alive) {
        engineT -= dt;
        if (engineT <= 0) { engineT = 0.1; var C = D.CLASSES[me.cls]; sound.engineSet(U.clamp(U.len(me.vx, me.vy) / C.speed, 0, 1), true); }
      } else sound.engineSet(0, false);
      renderer.render(dt, {
        me: me ? me.id : -1, aim: inp.aimPoint, guide: settings.guide, names: settings.names, spectate: !me,
      });
    } else if (net && waitingForWorld && net.world) {
      waitingForWorld = false; onNetPhase('playing');
    } else if (attract) {
      attract.acc = Math.min(attract.acc + dt, 4 / 60);
      while (attract.acc >= 1 / 60) { attract.acc -= 1 / 60; attract.world.step(1 / 60); }
      var evs = attract.world.takeEvents();
      attract.world.tanks.forEach(function (tk) { tk.rx = tk.x; tk.ry = tk.y; tk.ra = tk.a; tk.rtur = tk.tur; });
      var keep = renderer.opts.shake; renderer.opts.shake = 0;
      renderer.handleEvents(evs, -1);
      renderer.opts.shake = keep;
      renderer.render(dt, { me: -1, names: false, spectate: true, area: sceneArea(), focus: attractStar() });
    } else {
      if (!$('room').hidden && net) previewAttract(net.cfg.map); // maçtan odaya dönünce sahne yeniden kurulur
      var g = canvas.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, canvas.width, canvas.height);
    }
    // Menüdeki tank önizlemeleri
    if (!session) previewCanvases.forEach(function (p) { if (p.cv.offsetParent) { if (p.cv.width !== p.cv.clientWidth * 2 && p.cv.clientWidth) { p.cv.width = p.cv.clientWidth * 2; p.cv.height = p.cv.clientHeight * 2; } TA.Renderer.drawPreview(p.cv, p.cls, renderer.tankColor({ team: 0 }), now / 1000); } });
    requestAnimationFrame(frame);
  }

  function rebuildTexts() {
    renderMe();
    if (!$('setup').hidden) renderSetup();
    if (!$('room').hidden) renderRoom();
    if (!$('help').hidden) renderHelp();
    if (!$('progress').hidden) renderProgress();
  }

  // ------------------------------------------------------------------ başlat
  renderMe(); renderSetup(); renderSettings();
  if (G.rooms.inRoom) enterRoom();
  else { show('menu'); startAttract(); }
  G.ready();
  requestAnimationFrame(frame);
})();
