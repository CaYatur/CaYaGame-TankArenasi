/* Tank Arenası: WebAudio ile üretilen ses efektleri (ses dosyası yok). */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});

  function Sound() {
    this.ctx = null; this.master = null; this.volume = 0.7; this.muted = false; this.noiseBuf = null;
    this.last = {}; this.engine = null;
  }
  var S = Sound.prototype;

  /** Tarayıcılar sesi ilk dokunuş/tuştan sonra açar. */
  S.unlock = function () {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { return; }
    this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.volume;
    var comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(this.ctx.destination);
    var len = this.ctx.sampleRate; var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate); var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  };
  S.setVolume = function (v) { this.volume = v; if (this.master) this.master.gain.value = this.muted ? 0 : v; };
  S.setMuted = function (m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : this.volume; };

  /** Aynı sesin çok sık çalmasını sınırlar (kalabalık çatışmada kulak yormasın). */
  S.gate = function (key, gap) {
    var now = this.ctx.currentTime;
    if (this.last[key] && now - this.last[key] < gap) return false;
    this.last[key] = now; return true;
  };

  S.noise = function (dur, filterType, freq, q, gain, when, pan) {
    var c = this.ctx; var t = c.currentTime + (when || 0);
    var src = c.createBufferSource(); src.buffer = this.noiseBuf;
    var f = c.createBiquadFilter(); f.type = filterType; f.frequency.setValueAtTime(freq, t); f.Q.value = q || 1;
    var g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    var out = g;
    if (pan !== undefined && c.createStereoPanner) { var p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    src.connect(f); f.connect(g); out.connect(this.master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
    return f;
  };
  S.tone = function (type, f0, f1, dur, gain, when, pan) {
    var c = this.ctx; var t = c.currentTime + (when || 0);
    var o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    var g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    var out = g;
    if (pan !== undefined && c.createStereoPanner) { var p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    o.connect(g); out.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  };

  /** Adlandırılmış efekt. vol: uzaklığa göre 0..1, pan: -1..1 */
  S.play = function (name, vol, pan) {
    if (!this.ctx || this.muted) return;
    vol = vol === undefined ? 1 : vol;
    if (vol < 0.03) return;
    switch (name) {
      case 'shot': if (!this.gate('shot', 0.03)) return; this.noise(0.12, 'bandpass', 1800, 0.8, 0.35 * vol, 0, pan); this.tone('square', 220, 80, 0.09, 0.08 * vol, 0, pan); break;
      case 'shot-heavy': this.noise(0.3, 'lowpass', 900, 0.7, 0.55 * vol, 0, pan); this.tone('sine', 110, 40, 0.25, 0.35 * vol, 0, pan); break;
      case 'shot-light': if (!this.gate('shotl', 0.03)) return; this.noise(0.07, 'highpass', 2600, 0.8, 0.22 * vol, 0, pan); this.tone('square', 520, 260, 0.05, 0.05 * vol, 0, pan); break;
      case 'shot-ric': if (!this.gate('shotr', 0.03)) return; this.noise(0.1, 'bandpass', 2400, 2, 0.3 * vol, 0, pan); this.tone('sawtooth', 900, 300, 0.1, 0.05 * vol, 0, pan); break;
      case 'ric': if (!this.gate('ric', 0.04)) return; this.tone('triangle', 2400 + Math.random() * 900, 900, 0.16, 0.16 * vol, 0, pan); break;
      case 'boom': if (!this.gate('boom', 0.05)) return; this.noise(0.45, 'lowpass', 600, 0.8, 0.6 * vol, 0, pan); this.tone('sine', 90, 35, 0.35, 0.4 * vol, 0, pan); break;
      case 'boom-big': this.noise(0.9, 'lowpass', 420, 0.8, 0.9 * vol, 0, pan); this.tone('sine', 70, 28, 0.7, 0.6 * vol, 0, pan); this.noise(0.25, 'bandpass', 2000, 1, 0.25 * vol, 0.02, pan); break;
      case 'break': this.noise(0.35, 'bandpass', 700, 0.6, 0.5 * vol, 0, pan); this.noise(0.18, 'highpass', 3000, 0.5, 0.15 * vol, 0.05, pan); break;
      case 'chip': if (!this.gate('chip', 0.04)) return; this.noise(0.08, 'bandpass', 1400, 1.5, 0.2 * vol, 0, pan); break;
      case 'hit': if (!this.gate('hit', 0.04)) return; this.tone('square', 260, 120, 0.08, 0.12 * vol, 0, pan); this.noise(0.1, 'bandpass', 3200, 3, 0.2 * vol, 0, pan); break;
      case 'hurt': this.tone('sawtooth', 180, 60, 0.18, 0.2, 0); this.noise(0.15, 'lowpass', 1200, 1, 0.3, 0); break;
      case 'block': this.tone('sine', 1200, 1800, 0.12, 0.15 * vol, 0, pan); break;
      case 'pick': this.tone('triangle', 660, 0, 0.09, 0.2); this.tone('triangle', 880, 0, 0.09, 0.2, 0.07); this.tone('triangle', 1320, 0, 0.14, 0.2, 0.14); break;
      case 'pu': this.tone('sine', 520, 780, 0.2, 0.08 * vol, 0, pan); break;
      case 'kill': this.tone('square', 660, 0, 0.08, 0.12); this.tone('square', 990, 0, 0.12, 0.12, 0.08); break;
      case 'death': this.tone('sawtooth', 300, 50, 0.7, 0.25); this.noise(0.8, 'lowpass', 500, 0.8, 0.5); break;
      case 'clash': this.tone('triangle', 1800, 2600, 0.08, 0.12 * vol, 0, pan); break;
      case 'dash': this.noise(0.3, 'bandpass', 900, 0.5, 0.3 * vol, 0, pan); this.tone('sine', 200, 600, 0.25, 0.08 * vol, 0, pan); break;
      case 'shield': this.tone('sine', 400, 1000, 0.3, 0.15 * vol, 0, pan); this.tone('sine', 600, 1500, 0.3, 0.08 * vol, 0.03, pan); break;
      case 'mine': this.tone('square', 1400, 0, 0.04, 0.08 * vol, 0, pan); this.tone('square', 1400, 0, 0.04, 0.08 * vol, 0.08, pan); break;
      case 'beep': this.tone('square', 660, 0, 0.1, 0.12); break;
      case 'go': this.tone('square', 990, 0, 0.25, 0.15); this.tone('square', 1320, 0, 0.25, 0.08, 0.02); break;
      case 'zone': this.tone('triangle', 520, 0, 0.12, 0.12); this.tone('triangle', 780, 0, 0.18, 0.12, 0.1); break;
      case 'wave': this.tone('sawtooth', 220, 0, 0.3, 0.1); this.tone('sawtooth', 330, 0, 0.3, 0.1, 0.15); this.tone('sawtooth', 440, 0, 0.5, 0.1, 0.3); break;
      case 'win': [523, 659, 784, 1047].forEach(function (f, i) { this.tone('triangle', f, 0, 0.3, 0.16, i * 0.12); }, this); break;
      case 'lose': [392, 330, 262].forEach(function (f, i) { this.tone('triangle', f, 0, 0.35, 0.14, i * 0.16); }, this); break;
      case 'click': this.tone('sine', 900, 0, 0.04, 0.06); break;
      case 'ach': [784, 988, 1175, 1568].forEach(function (f, i) { this.tone('sine', f, 0, 0.18, 0.12, i * 0.07); }, this); break;
    }
  };

  /** Motor uğultusu: hızla yükselen alçak ses. */
  S.engineSet = function (speed01, on) {
    if (!this.ctx || this.muted) { if (this.engine) { this.engine.g.gain.value = 0; } return; }
    if (!this.engine) {
      var o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 40;
      var f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
      var g = this.ctx.createGain(); g.gain.value = 0;
      o.connect(f); f.connect(g); g.connect(this.master); o.start();
      this.engine = { o: o, f: f, g: g };
    }
    var t = this.ctx.currentTime;
    this.engine.o.frequency.setTargetAtTime(38 + speed01 * 34, t, 0.1);
    this.engine.g.gain.setTargetAtTime(on ? 0.025 + speed01 * 0.045 : 0, t, 0.12);
  };

  TA.Sound = Sound;
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);
