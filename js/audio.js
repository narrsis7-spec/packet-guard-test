/* 패킷 가드 — 소리. 외부 음원 없이 전부 Web Audio로 합성한다.
   효과음은 처음에 OfflineAudioContext로 여러 변형을 구워 두고, BGM은 조금 앞서 예약하며 연주한다. */
(function (PG) {
  'use strict';

  var G = globalThis;
  var AC = G.AudioContext || G.webkitAudioContext, OAC = G.OfflineAudioContext || G.webkitOfflineAudioContext;
  var SR = 48000;
  var clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; };
  var hz = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };
  var db = function (d) { return Math.pow(10, d / 20); };
  var smooth = function (x, a, b) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  function rng(a) { // mulberry32
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function calm(f) { try { f.frequency.automationRate = f.Q.automationRate = f.detune.automationRate = f.gain.automationRate = 'k-rate'; } catch (e) {} } // 필터 계산을 표본마다 하지 않게(CPU 절약)
  function setNow(p, v, t, tau) { // 지금 값에서 부드럽게 v로
    if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else p.cancelScheduledValues(t);
    p.setTargetAtTime(v, t, tau);
  }

  // ───────── 공용 재료 ─────────
  var NOISE = null, CURVES = {};
  function noiseBuf(c) {
    if (NOISE) return NOISE;
    var n = SR * 2, r = rng(77), b = c.createBuffer(1, n, SR), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = r() * 2 - 1;
    return (NOISE = b);
  }
  function drive(k) {
    if (CURVES[k]) return CURVES[k];
    var n = 1025, a = new Float32Array(n), m = Math.tanh(k);
    for (var i = 0; i < n; i++) a[i] = Math.tanh((i / 512 - 1) * k) / m;
    return (CURVES[k] = a);
  }

  // ───────── 효과음 재료(굽는 데 씀) ─────────
  function Kit(c, r) { this.c = c; this.r = r; }
  Kit.prototype = {
    rr: function (a, b) { return a + (b - a) * this.r(); },
    // src → 필터 → 찌그러뜨림 → 음량 곡선 → 좌우
    v: function (src, t, o) {
      var c = this.c, n = src, a = o.a || 0.001, h = o.h || 0, d = o.d, g = o.g == null ? 1 : o.g, self = this;
      ['hp', 'bp', 'lp'].forEach(function (ty) {
        var q = o[ty]; if (!q) return;
        if (!q.length) q = [q];
        var f = c.createBiquadFilter();
        f.type = ty === 'hp' ? 'highpass' : ty === 'bp' ? 'bandpass' : 'lowpass';
        f.Q.value = q[3] == null ? (ty === 'bp' ? 1 : 0.7) : q[3];
        f.frequency.setValueAtTime(q[0], t);
        if (q[1]) f.frequency.exponentialRampToValueAtTime(q[1], t + (q[2] || d));
        n.connect(f); n = f;
      });
      if (o.dr) { var s = c.createWaveShaper(); s.curve = drive(o.dr); n.connect(s); n = s; }
      var e = c.createGain(), p = e.gain;
      p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + a);
      if (h) p.setValueAtTime(g, t + a + h);
      p.exponentialRampToValueAtTime(g * 0.001, t + a + h + d);
      p.linearRampToValueAtTime(0, t + a + h + d + 0.004);
      n.connect(e); n = e;
      if (o.p) { var pn = c.createStereoPanner(); pn.pan.value = clamp(o.p, -1, 1); n.connect(pn); n = pn; }
      n.connect(c.destination);
      src.start(t, src.buffer ? self.r() * 1.5 : undefined); src.stop(t + a + h + d + 0.01);
    },
    osc: function (t, o) {
      var s = this.c.createOscillator(); s.type = o.w || 'sine';
      s.frequency.setValueAtTime(o.f, t);
      if (o.f2) s.frequency.exponentialRampToValueAtTime(o.f2, t + (o.ft || o.d));
      if (o.det) s.detune.value = o.det;
      return s;
    },
    tone: function (t, o) { this.v(this.osc(t, o), t, o); },
    noise: function (t, o) {
      var s = this.c.createBufferSource(); s.buffer = noiseBuf(this.c); s.loop = true; this.v(s, t, o);
    },
    fm: function (t, o) { // m 배율, i 변조 깊이, id 깊이가 줄어드는 시간
      var c = this.c, s = this.osc(t, o), m = c.createOscillator(), g = c.createGain();
      m.frequency.value = o.f * o.m; g.gain.setValueAtTime(o.i * o.f * o.m, t);
      g.gain.exponentialRampToValueAtTime(0.01, t + (o.id || o.d));
      m.connect(g); g.connect(s.frequency); m.start(t); m.stop(t + (o.a || 0) + (o.h || 0) + o.d + 0.01);
      this.v(s, t, o);
    },
    // 부스러기: 짧은 조각 여러 개를 흩뿌린다
    bits: function (t, n, span, f0, f1, g, d) {
      for (var i = 0; i < n; i++) {
        var u = this.r(), f = this.rr(f0, f1);
        this.tone(t + span * u, { w: this.r() < 0.5 ? 'triangle' : 'sine', f: f, f2: f * this.rr(0.5, 0.8), d: (d || 0.035) * this.rr(0.6, 1.4), g: g * (1 - u * 0.7), p: this.rr(-0.7, 0.7) });
      }
    },
    bell: function (t, m, d, g, p) { // 맑은 종소리
      this.fm(t, { f: hz(m), m: 2, i: 0.5, id: d * 0.35, d: d, g: g, p: p });
      this.tone(t, { f: hz(m) * 3.01, d: d * 0.3, g: g * 0.14, p: p });
    },
    boom: function (t, f, f2, d, g) { this.tone(t, { f: f, f2: f2, ft: d * 0.45, d: d, g: g }); },
    wide: function (t, o) { // 좌우가 서로 다른 잡음
      var a = Object.assign({}, o, { p: -0.75 }), b = Object.assign({}, o, { p: 0.75 }); this.noise(t, a); this.noise(t, b);
    },
    braam: function (t, m, d, g, a) { // 낮고 큰 금관
      var self = this;
      [[0, -9, -0.6], [0, 8, 0.6], [12, 4, 0], [-12, 0, 0]].forEach(function (q) {
        self.tone(t, { w: 'sawtooth', f: hz(m + q[0]), det: q[1], a: a || 0.02, h: d * 0.25, d: d, lp: [2400, 240, d * 1.1, 1.2], dr: 2.2, g: g * (q[0] ? 0.55 : 0.8), p: q[2] });
      });
    }
  };

  // ───────── 효과음 표 ─────────
  // n 변형 수, d 길이(초), lv 들리는 크기(dB), dr 전체 찌그러뜨림, rv 잔향(0 없음 1 조금 2 많이)
  // gap 최소 간격, late 몰렸을 때 뒤로 미룰 수 있는 최대 시간, max 동시 발음, pri 우선순위, var 음높이 흔들림(반음)
  var D = {
    shot: { n: 6, d: 0.2, lv: -25, dr: 1.4, rv: 0, gap: 0.035, late: 0, max: 5, pri: 2, vr: 0.7, soft: 1, f: function (k, t) {
      var q = k.rr(0.92, 1.08);
      k.noise(t, { hp: 3000 * q, d: 0.016, g: 0.5 });
      k.tone(t, { w: 'sawtooth', f: 1250 * q, f2: 210, ft: 0.07, d: 0.1, lp: [4600 * q, 800, 0.08, 1.5], g: 0.7 });
      k.tone(t, { f: 270 * q, f2: 85, ft: 0.05, d: 0.11, g: 0.7 });
      k.noise(t + 0.004, { bp: [2600 * q, 800, 0.12, 0.9], d: 0.15, g: 0.4 });
    } },
    shotDrone: { n: 5, d: 0.12, lv: -30, rv: 0, gap: 0.04, late: 0, max: 3, pri: 1, vr: 0.8, soft: 1, f: function (k, t) {
      var q = k.rr(0.93, 1.07);
      k.noise(t, { hp: 3500, d: 0.008, g: 0.2 });
      k.tone(t, { w: 'triangle', f: 1500 * q, f2: 480, ft: 0.05, d: 0.07, g: 0.6 });
      k.tone(t, { f: 380 * q, f2: 170, d: 0.06, g: 0.45 });
    } },
    shotRail: { n: 5, d: 0.36, lv: -23, dr: 1.8, rv: 1, gap: 0.05, late: 0, max: 4, pri: 3, vr: 0.5, soft: 1, f: function (k, t) {
      var q = k.rr(0.94, 1.06);
      k.noise(t, { hp: 2500, d: 0.018, g: 0.5 });
      k.tone(t, { w: 'sawtooth', f: 2100 * q, f2: 110, ft: 0.08, d: 0.16, lp: [5200, 600, 0.12, 2], dr: 2, g: 0.5 });
      k.tone(t, { f: 210 * q, f2: 46, ft: 0.08, d: 0.2, g: 0.95 });
      k.noise(t + 0.01, { bp: [4200 * q, 1100, 0.25, 1.4], d: 0.28, g: 0.22 });
      k.fm(t, { f: 660 * q, m: 1.41, i: 1.4, d: 0.18, g: 0.13 });
    } },
    hit: { n: 5, d: 0.11, lv: -27, dr: 1.3, rv: 0, gap: 0.03, late: 0.03, max: 4, pri: 1, vr: 0.3, pent: 1, f: function (k, t) {
      var q = k.rr(0.96, 1.04);
      k.noise(t, { bp: [3000 * q, 1500, 0.03, 0.8], d: 0.04, g: 1.1 });
      k.tone(t, { w: 'triangle', f: 440, f2: 225, ft: 0.04, d: 0.07, g: 0.75 });
      k.fm(t, { f: 880, m: 1.5, i: 0.8, d: 0.07, g: 0.34 });
    } },
    crit: { n: 4, d: 0.42, lv: -19.5, dr: 1.8, rv: 1, gap: 0.05, late: 0.05, max: 3, pri: 4, vr: 0.3, pent: 1, top: 7, f: function (k, t) {
      k.noise(t, { hp: 2000, d: 0.02, g: 0.7 });
      k.noise(t, { bp: [1700, 420, 0.1, 0.8], d: 0.12, dr: 3, g: 0.6 });
      k.tone(t, { f: 230, f2: 58, ft: 0.08, d: 0.18, g: 1 });
      k.fm(t, { f: 1318.5, m: 1.5, i: 1.2, id: 0.1, d: 0.32, g: 0.34, p: -0.3 });
      k.fm(t + 0.018, { f: 1760, m: 2.01, i: 0.8, id: 0.1, d: 0.38, g: 0.28, p: 0.3 });
    } },
    armor: { n: 4, d: 0.26, lv: -25, rv: 1, gap: 0.05, late: 0.03, max: 3, pri: 2, vr: 0.8, f: function (k, t) {
      var q = k.rr(0.92, 1.08);
      k.noise(t, { hp: 3000, d: 0.01, g: 0.5 });
      k.fm(t, { f: 540 * q, m: 1.47, i: 2.2, id: 0.08, d: 0.18, g: 0.5 });
      k.fm(t, { f: 1130 * q, m: 2.76, i: 1.1, id: 0.05, d: 0.1, g: 0.22 });
      k.tone(t, { f: 190, f2: 95, d: 0.09, g: 0.7 });
    } },
    kill: { n: 6, d: 0.32, lv: -20.5, dr: 2, rv: 1, gap: 0.038, late: 0.16, max: 6, pri: 3, vr: 0.9, tone: '_kill', f: function (k, t) {
      var q = k.rr(0.88, 1.12);
      k.noise(t, { hp: 2600, d: 0.014, g: 0.55 });
      k.noise(t, { bp: [2300 * q, 420, 0.12, 0.7], d: 0.16, dr: 2.5, g: 0.95 });
      k.tone(t, { f: 225 * q, f2: 50, ft: 0.09, d: 0.2, g: 1 });
      k.tone(t, { w: 'square', f: 340 * q, f2: 90, ft: 0.06, d: 0.07, lp: 1500, g: 0.25 });
      k.bits(t + 0.015, 9, 0.2, 800, 3200, 0.34, 0.045);
    } },
    _kill: { n: 3, d: 0.36, lv: -25, rv: 1, gap: 0.038, late: 0.16, max: 5, pri: 2, vr: 0, pent: 1, f: function (k, t) {
      k.tone(t, { w: 'triangle', f: 440, d: 0.2, a: 0.002, g: 0.6 });
      k.fm(t, { f: 880, m: 2, i: 0.7, id: 0.07, d: 0.3, g: 0.34, p: k.rr(-0.4, 0.4) });
      k.tone(t + 0.012, { f: 1320, d: 0.16, g: 0.12, p: k.rr(-0.6, 0.6) });
    } },
    // ── 무기: 음색과 리듬을 저마다 다르게 해 눈을 감아도 어느 무기인지 안다 ──
    wCharge: { n: 1, d: 0.42, lv: -27, rv: 1, gap: 0.1, late: 0, max: 2, pri: 3, vr: 0, f: function (k, t) { // 레일건: 모이는 소리
      k.noise(t, { hp: 2600, d: 0.012, g: 0.35 }); k.tone(t, { w: 'sawtooth', f: 180, f2: 2300, ft: 0.34, a: 0.05, h: 0.27, d: 0.04, lp: [900, 6000, 0.33, 4], g: 0.4 }); k.tone(t, { f: 360, f2: 4600, ft: 0.34, a: 0.12, h: 0.2, d: 0.04, g: 0.25 });
    } },
    wRail: { n: 2, d: 1.0, lv: -14, dr: 2.4, rv: 2, gap: 0.07, late: 0, max: 2, pri: 6, vr: 0.3, duck: [0.25, 0.25], f: function (k, t) { // 찢는 파열과 쇠 울림
      k.noise(t, { hp: 2600, d: 0.035, g: 1.1 }); k.tone(t, { w: 'sawtooth', f: 5200, f2: 90, ft: 0.07, d: 0.2, lp: [9000, 700, 0.15, 2], dr: 3, g: 0.7 }); k.boom(t, 150, 32, 0.5, 1.1);
      k.fm(t + 0.01, { f: 415, m: 2.76, i: 2.4, id: 0.3, d: 0.8, g: 0.24, p: -0.4 }); k.fm(t + 0.02, { f: 622, m: 3.51, i: 1.6, id: 0.25, d: 0.9, g: 0.16, p: 0.4 }); k.wide(t + 0.02, { bp: [5200, 900, 0.5, 1.2], d: 0.55, g: 0.2 });
    } },
    wLaser: { n: 2, d: 0.52, lv: -30, dr: 1.2, rv: 0, gap: 0.17, late: 0.02, max: 4, pri: 2, vr: 0, f: function (k, t) { // 끊기지 않게 겹쳐 잇는 웅웅거림
      [-7, 7].forEach(function (q) { k.tone(t, { w: 'sawtooth', f: 146.8, det: q, a: 0.045, h: 0.19, d: 0.24, bp: [900, 0, 0, 2.2], g: 0.5, p: q * 0.05 }); }); k.tone(t, { w: 'square', f: 73.4, a: 0.045, h: 0.19, d: 0.24, lp: 500, g: 0.3 }); k.noise(t, { a: 0.03, h: 0.2, bp: [5200, 0, 0, 6], d: 0.22, g: 0.3 });
    } },
    wPlasma: { n: 3, d: 0.6, lv: -17, dr: 2, rv: 1, gap: 0.08, late: 0, max: 2, pri: 5, vr: 0.5, f: function (k, t) { // 물컹하게 터지고 방울이 튄다
      k.tone(t, { f: 520, f2: 52, ft: 0.13, d: 0.34, g: 1.1 }); k.fm(t, { f: 130, m: 0.5, i: 5, id: 0.2, d: 0.28, g: 0.6 }); k.noise(t, { lp: [2600, 160, 0.2, 5], d: 0.26, dr: 2, g: 0.7 });
      for (var i = 0; i < 7; i++) { var f = k.rr(240, 620); k.tone(t + 0.06 + i * 0.035, { f: f, f2: f * 2.4, ft: 0.05, a: 0.004, d: 0.05, g: 0.35 * (1 - i * 0.1), p: k.rr(-0.7, 0.7) }); }
    } },
    wZap: { n: 4, d: 0.5, lv: -18, dr: 2.2, rv: 1, gap: 0.09, late: 0.02, max: 2, pri: 4, vr: 0.6, f: function (k, t) { // 다다다닥 옮겨 가는 딱딱거림
      for (var i = 0; i < 9; i++) { var u = i * 0.03 + k.rr(0, 0.008); k.noise(t + u, { hp: 2400, d: 0.014, g: 1 - i * 0.07, p: (i % 2 ? 1 : -1) * 0.2 * i / 2 }); k.tone(t + u, { w: 'square', f: 1900 - i * 120, f2: 300, ft: 0.02, d: 0.024, g: 0.3 }); }
      k.tone(t, { w: 'sawtooth', f: 120, a: 0.004, h: 0.2, d: 0.14, bp: [1400, 500, 0.3, 1.5], dr: 4, g: 0.45 });
    } },
    wMissile: { n: 3, d: 0.6, lv: -25, dr: 1.3, rv: 1, gap: 0.06, late: 0.03, max: 4, pri: 3, vr: 1.4, f: function (k, t) { // 툭 밀려나와 쉭 날아간다
      k.tone(t, { f: 170, f2: 62, d: 0.09, g: 0.9 }); k.noise(t + 0.02, { a: 0.05, bp: [500, 3000, 0.3, 1.3], d: 0.42, g: 0.8 }); k.noise(t + 0.02, { a: 0.03, lp: 420, d: 0.36, g: 0.7 });
    } },
    wBurst: { n: 3, d: 0.6, lv: -19, dr: 2.4, rv: 1, gap: 0.05, late: 0.08, max: 3, pri: 4, vr: 1.2, f: function (k, t) { // 미사일 폭발: 짧고 마른 쿵
      k.noise(t, { hp: 1400, d: 0.02, g: 0.8 }); k.noise(t, { lp: [3600, 240, 0.18, 0.9], d: 0.3, dr: 2, g: 0.9 }); k.boom(t, 190, 46, 0.3, 1.1); k.bits(t + 0.05, 5, 0.3, 500, 1700, 0.16, 0.04);
    } },
    wCryo: { n: 3, d: 0.7, lv: -30, rv: 1, gap: 0.24, late: 0.04, max: 3, pri: 2, vr: 0.4, f: function (k, t) { // 찬 바람과 잔 얼음 소리
      k.noise(t, { hp: 3000, d: 0.03, g: 0.22 }); k.wide(t, { a: 0.08, h: 0.2, hp: 2600, lp: [9500, 6000, 0.5, 0.8], d: 0.36, g: 0.5 }); k.noise(t, { a: 0.12, h: 0.12, bp: [900, 600, 0.5, 2], d: 0.36, g: 0.35 });
      for (var i = 0; i < 4; i++) k.tone(t + 0.08 + k.r() * 0.4, { f: k.rr(3200, 6400), d: 0.05, g: 0.09, p: k.rr(-0.8, 0.8) });
    } },
    wFreeze: { n: 3, d: 0.4, lv: -25, rv: 2, gap: 0.08, late: 0.06, max: 3, pri: 3, vr: 0.6, f: function (k, t) { // 쩡
      k.noise(t, { hp: 4500, d: 0.02, g: 0.5 }); k.fm(t, { f: 2093, m: 1.41, i: 1.3, id: 0.05, d: 0.3, g: 0.4 }); k.fm(t + 0.02, { f: 3136, m: 1.73, i: 0.7, id: 0.05, d: 0.24, g: 0.22, p: 0.4 }); k.tone(t, { w: 'triangle', f: 900, f2: 1500, ft: 0.06, d: 0.08, g: 0.3 });
    } },
    wShatter: { n: 3, d: 0.75, lv: -19, dr: 1.4, rv: 2, gap: 0.06, late: 0.08, max: 3, pri: 5, vr: 0.8, f: function (k, t) { // 유리가 와장창
      k.noise(t, { hp: 3200, d: 0.05, g: 1 }); k.tone(t, { f: 260, f2: 90, d: 0.1, g: 0.6 }); for (var i = 0; i < 15; i++) k.fm(t + Math.pow(k.r(), 1.6) * 0.42, { f: k.rr(1900, 6200), m: 1.41, i: 0.8, id: 0.03, d: k.rr(0.05, 0.22), g: k.rr(0.1, 0.3), p: k.rr(-0.9, 0.9) });
    } },
    wEmpShell: { n: 2, d: 0.4, lv: -23, dr: 1.3, rv: 1, gap: 0.1, late: 0, max: 2, pri: 3, vr: 0.4, f: function (k, t) { // 퐁
      k.tone(t, { f: 95, f2: 320, ft: 0.07, d: 0.2, g: 1 }); k.noise(t, { lp: [1500, 300, 0.1, 1], d: 0.12, g: 0.5 }); k.tone(t + 0.05, { w: 'triangle', f: 480, f2: 1300, ft: 0.28, a: 0.02, d: 0.26, g: 0.2 });
    } },
    wEmp: { n: 2, d: 1.1, lv: -16, dr: 1.8, rv: 2, gap: 0.12, late: 0, max: 2, pri: 6, vr: 0.2, duck: [0.25, 0.3], f: function (k, t) { // 전원이 뚝 떨어진다
      [-8, 8].forEach(function (q) { k.tone(t, { w: 'sawtooth', f: 1400, f2: 38, ft: 0.62, det: q, d: 0.7, lp: [5200, 180, 0.6, 5], g: 0.45, p: q * 0.06 }); }); k.boom(t, 120, 30, 0.8, 1.1);
      for (var i = 0; i < 10; i++) k.tone(t + i * 0.055, { w: 'square', f: 1760 * Math.pow(0.8, i), h: 0.014, d: 0.012, lp: 5000, g: 0.26 * (1 - i * 0.07), p: i % 2 ? 0.6 : -0.6 });
    } },
    wStorm: { n: 1, d: 1.7, lv: -15.5, dr: 2.4, rv: 2, gap: 0.3, late: 0, max: 1, pri: 6, vr: 0.3, duck: [0.25, 0.4], f: function (k, t) { // 천둥
      k.noise(t, { hp: 1800, d: 0.06, g: 1 }); for (var i = 0; i < 7; i++) k.noise(t + 0.03 + i * 0.035 * k.rr(0.7, 1.3), { bp: [k.rr(900, 3600), 0, 0, 1.5], d: 0.04, g: 0.7 }); k.wide(t + 0.08, { a: 0.06, lp: [900, 90, 1.2, 1], d: 1.4, dr: 2, g: 0.9 }); k.boom(t + 0.05, 80, 28, 1.1, 0.9);
    } },
    wTick: { n: 4, d: 0.2, lv: -26, dr: 2, rv: 1, gap: 0.07, late: 0.03, max: 3, pri: 2, vr: 1.5, f: function (k, t) { // 짧은 방전
      for (var i = 0; i < 4; i++) k.noise(t + k.r() * 0.09, { bp: [k.rr(2200, 6500), 0, 0, 2], d: k.rr(0.008, 0.025), g: k.rr(0.5, 1), p: k.rr(-0.6, 0.6) }); k.tone(t, { w: 'sawtooth', f: 220, d: 0.09, bp: 1800, dr: 4, g: 0.4 });
    } },
    wShield: { n: 2, d: 0.6, lv: -21, dr: 1.3, rv: 2, gap: 0.08, late: 0.06, max: 2, pri: 5, vr: 0.5, f: function (k, t) { // 보호막이 깨짐
      k.tone(t, { w: 'triangle', f: 1480, f2: 370, ft: 0.16, d: 0.24, g: 0.7 }); k.noise(t, { bp: [4200, 1200, 0.2, 1.5], d: 0.2, g: 0.7 }); k.fm(t, { f: 740, m: 2.41, i: 2, id: 0.1, d: 0.4, g: 0.35 }); k.bits(t + 0.04, 8, 0.3, 1200, 3800, 0.2, 0.05);
    } },
    wEvolve: { n: 1, d: 2.0, lv: -15, dr: 1.6, rv: 2, gap: 0.4, late: 0, max: 1, pri: 8, vr: 0, duck: [0.4, 0.7], f: function (k, t) { // 둘이 하나로
      k.noise(t, { hp: 1600, d: 0.02, g: 0.4 }); k.boom(t, 200, 70, 0.16, 0.6); k.tone(t, { w: 'sawtooth', f: 110, f2: 880, ft: 0.42, a: 0.05, h: 0.34, d: 0.06, lp: [500, 6000, 0.42, 3], g: 0.4, p: -0.5 }); k.tone(t, { w: 'sawtooth', f: 1760, f2: 880, ft: 0.42, a: 0.05, h: 0.34, d: 0.06, lp: [500, 6000, 0.42, 3], g: 0.25, p: 0.5 });
      k.noise(t + 0.45, { hp: 1400, d: 0.05, g: 0.8 }); k.boom(t + 0.45, 180, 34, 0.8, 1.2); [57, 64, 69, 76, 81].forEach(function (m, i) { k.tone(t + 0.45, { w: 'sawtooth', f: hz(m), det: i * 4 - 8, a: 0.01, h: 0.2, d: 0.9, lp: [5200, 700, 0.9, 1.2], g: 0.24, p: (i - 2) * 0.35 }); k.bell(t + 0.5 + i * 0.06, m + 12, 0.7, 0.12, (2 - i) * 0.3); });
    } },
    split: { n: 4, d: 0.28, lv: -23, dr: 1.5, rv: 1, gap: 0.06, late: 0.08, max: 3, pri: 3, vr: 1, f: function (k, t) {
      k.noise(t, { bp: [900, 2600, 0.08, 2.5], d: 0.09, g: 0.7 });
      for (var i = 0; i < 3; i++) { var f = k.rr(210, 330); k.tone(t + i * 0.035, { f: f, f2: f * 2.3, ft: 0.06, d: 0.1, a: 0.003, g: 0.6, p: (i - 1) * 0.6 }); }
      k.tone(t, { f: 170, f2: 60, d: 0.14, g: 0.8 });
    } },
    bounce: { n: 4, d: 0.17, lv: -27, rv: 1, gap: 0.045, late: 0.03, max: 3, pri: 1, vr: 1.2, f: function (k, t) {
      k.noise(t, { bp: 3200, d: 0.012, g: 0.4 });
      k.tone(t, { w: 'triangle', f: 520, f2: 860, ft: 0.05, d: 0.11, g: 0.6 });
      k.fm(t, { f: 1040, m: 1.34, i: 0.9, id: 0.04, d: 0.12, g: 0.22 });
      k.tone(t, { f: 210, f2: 120, d: 0.05, g: 0.4 });
    } },
    emp: { n: 4, d: 0.5, lv: -20, dr: 1.8, rv: 1, gap: 0.09, late: 0.04, max: 2, pri: 4, vr: 0.8, f: function (k, t) {
      k.noise(t, { hp: 2200, d: 0.02, g: 0.7 });
      k.tone(t, { w: 'sawtooth', f: 2400, f2: 260, ft: 0.14, d: 0.2, bp: [2600, 500, 0.16, 1.5], g: 0.5 });
      for (var i = 0; i < 16; i++) { var u = Math.pow(k.r(), 1.4); k.noise(t + u * 0.34, { bp: [k.rr(1300, 5200), 0, 0, 2.5], d: k.rr(0.008, 0.035), g: k.rr(0.4, 1.1) * (1 - u * 0.8), p: k.rr(-0.9, 0.9) }); }
      k.tone(t, { w: 'sawtooth', f: 98, f2: 55, d: 0.32, lp: 900, dr: 3, g: 0.2 });
      k.tone(t, { f: 160, f2: 48, ft: 0.1, d: 0.2, g: 0.5 });
    } },
    pulse: { n: 3, d: 0.75, lv: -17, dr: 1.4, rv: 2, gap: 0.12, late: 0, max: 2, pri: 5, vr: 0.4, duck: [0.2, 0.2], f: function (k, t) {
      k.noise(t, { hp: 1800, d: 0.012, g: 0.3 });
      k.boom(t, 150, 36, 0.6, 1);
      k.wide(t, { a: 0.03, lp: [4200, 200, 0.5, 1.2], d: 0.55, g: 0.6 });
      k.tone(t, { w: 'triangle', f: 330, f2: 82, ft: 0.3, d: 0.4, g: 0.35 });
    } },
    blast: { n: 4, d: 1.0, lv: -14.5, dr: 2.6, rv: 2, gap: 0.06, late: 0.08, max: 3, pri: 6, vr: 1, duck: [0.35, 0.25], f: function (k, t) {
      k.noise(t, { hp: 1500, d: 0.025, g: 0.9 });
      k.wide(t, { lp: [7500, 200, 0.45, 0.8], d: 0.65, g: 0.75 });
      k.noise(t, { bp: [620, 180, 0.2, 0.8], d: 0.25, dr: 3, g: 0.6 });
      k.boom(t, 170, 33, 0.65, 1.1);
      for (var i = 0; i < 9; i++) k.noise(t + 0.08 + k.r() * 0.5, { bp: [k.rr(600, 2800), 0, 0, 3], d: k.rr(0.015, 0.05), g: k.rr(0.12, 0.4), p: k.rr(-0.9, 0.9) });
    } },
    ping: { n: 3, d: 0.26, lv: -27, rv: 1, gap: 0.07, late: 0.05, max: 3, pri: 2, vr: 0.5, f: function (k, t) {
      k.tone(t, { f: 740, f2: 590, d: 0.17, a: 0.003, g: 0.7 });
      k.tone(t, { w: 'square', f: 370, f2: 290, d: 0.08, lp: 1100, g: 0.3 });
      k.tone(t + 0.07, { f: 740, f2: 560, d: 0.13, g: 0.2 });
      k.noise(t, { bp: 1800, d: 0.012, g: 0.4 });
    } },
    coreHit: { n: 4, d: 0.7, lv: -14, dr: 2.4, rv: 1, gap: 0.09, late: 0, max: 2, pri: 8, vr: 0.4, duck: [0.3, 0.22], f: function (k, t) {
      k.noise(t, { hp: 1600, d: 0.02, g: 0.6 });
      k.noise(t, { lp: [4200, 300, 0.2, 1], d: 0.28, dr: 2.5, g: 0.75 });
      k.boom(t, 150, 36, 0.45, 1.1);
      k.tone(t, { w: 'sawtooth', f: 220, f2: 104, ft: 0.25, d: 0.3, lp: [1700, 300, 0.25, 2], g: 0.45, p: -0.4 });
      k.tone(t, { w: 'sawtooth', f: 233, f2: 110, ft: 0.25, d: 0.3, lp: [1700, 300, 0.25, 2], g: 0.45, p: 0.4 });
      k.fm(t, { f: 410, m: 1.83, i: 1.6, d: 0.22, g: 0.22 });
    } },
    block: { n: 3, d: 0.45, lv: -21, rv: 2, gap: 0.07, late: 0.04, max: 3, pri: 4, vr: 0.5, f: function (k, t) {
      k.noise(t, { bp: [1900, 900, 0.08, 1], d: 0.09, g: 0.5 });
      k.fm(t, { f: 440, m: 2.01, i: 1.6, id: 0.15, d: 0.34, g: 0.45, p: -0.4 });
      k.fm(t, { f: 443, m: 3.02, i: 0.8, id: 0.12, d: 0.34, g: 0.3, p: 0.4 });
      k.tone(t, { f: 180, f2: 90, d: 0.14, g: 0.7 });
    } },
    heal: { n: 1, d: 0.75, lv: -23, rv: 2, gap: 0.2, late: 0, max: 2, pri: 4, vr: 0, f: function (k, t) {
      [69, 72, 76, 81].forEach(function (m, i) { k.tone(t + i * 0.06, { w: 'triangle', f: hz(m), a: 0.008, d: 0.36, g: 0.5, p: (i - 1.5) * 0.3 }); k.tone(t + i * 0.06, { f: hz(m + 12), a: 0.01, d: 0.3, g: 0.12 }); });
      k.wide(t, { a: 0.12, bp: [2400, 5000, 0.4, 0.8], d: 0.4, g: 0.05 });
    } },
    ocRapid: { n: 1, d: 0.85, lv: -16.5, dr: 1.8, rv: 1, gap: 0.2, max: 1, pri: 7, vr: 0, duck: [0.2, 0.25], f: function (k, t) {
      [-10, 10].forEach(function (d) { k.tone(t, { w: 'sawtooth', f: 110, f2: 440, ft: 0.28, det: d, a: 0.005, h: 0.26, d: 0.25, lp: [700, 5200, 0.3, 3], g: 0.42, p: d * 0.05 }); });
      for (var i = 0, u = 0; i < 9; i++) { k.noise(t + u, { bp: 2600, d: 0.018, g: 0.5 }); u += 0.055 * Math.pow(0.84, i); }
      k.noise(t + 0.3, { hp: 1800, d: 0.05, g: 0.6 });
      k.boom(t + 0.3, 210, 44, 0.32, 1.1); k.boom(t, 140, 55, 0.16, 0.7);
      k.bell(t + 0.3, 81, 0.35, 0.22, 0);
    } },
    ocFirewall: { n: 1, d: 1.35, lv: -15.5, dr: 1.8, rv: 2, gap: 0.2, max: 1, pri: 7, vr: 0, duck: [0.3, 0.4], f: function (k, t) {
      k.noise(t, { hp: 1500, d: 0.02, g: 0.5 });
      k.boom(t, 170, 40, 0.7, 1.1);
      [45, 52, 57, 64].forEach(function (m, i) { k.tone(t, { w: 'sawtooth', f: hz(m), det: i * 5 - 8, a: 0.05, h: 0.15, d: 0.9, lp: [500, 3200, 0.22, 1.5], g: 0.26, p: (i - 1.5) * 0.45 }); });
      k.wide(t, { a: 0.1, bp: [500, 3800, 0.35, 1.2], d: 0.5, g: 0.35 });
      k.fm(t + 0.12, { f: 880, m: 2.01, i: 1.1, id: 0.5, a: 0.03, d: 0.9, g: 0.16 });
    } },
    ocRepair: { n: 1, d: 1.2, lv: -18, dr: 1.2, rv: 2, gap: 0.2, max: 1, pri: 7, vr: 0, duck: [0.2, 0.3], f: function (k, t) {
      for (var i = 0; i < 4; i++) { k.noise(t + i * 0.05, { bp: 2200 + i * 300, d: 0.02, g: 0.5 }); k.tone(t + i * 0.05, { f: 260 + i * 40, f2: 180, d: 0.04, g: 0.5 }); }
      [57, 64, 69, 72, 76, 81].forEach(function (m, i) { k.tone(t + 0.16 + i * 0.05, { w: 'triangle', f: hz(m), a: 0.006, d: 0.65, g: 0.4, p: (i - 2.5) * 0.25 }); });
      k.bell(t + 0.46, 88, 0.6, 0.12, 0.3);
      k.boom(t + 0.16, 130, 55, 0.35, 0.7);
      k.wide(t + 0.1, { a: 0.2, bp: [1500, 4800, 0.5, 0.8], d: 0.5, g: 0.07 });
    } },
    ocCooling: { n: 1, d: 1.35, lv: -17.5, dr: 1.2, rv: 2, gap: 0.2, max: 1, pri: 7, vr: 0, duck: [0.2, 0.35], f: function (k, t) {
      k.wide(t, { a: 0.015, hp: 900, lp: [9000, 900, 0.8, 0.7], d: 0.9, g: 0.42 });
      k.boom(t, 190, 42, 0.45, 1);
      k.tone(t, { w: 'triangle', f: 880, f2: 220, ft: 0.4, d: 0.45, g: 0.22 });
      for (var i = 0; i < 11; i++) k.bell(t + 0.05 + k.r() * 0.5, [81, 84, 88, 91, 93, 96][(k.r() * 6) | 0], k.rr(0.2, 0.5), 0.08, k.rr(-0.8, 0.8));
    } },
    ocReady: { n: 1, d: 0.5, lv: -24, rv: 1, gap: 0.12, late: 0.1, max: 2, pri: 4, vr: 0, f: function (k, t) {
      k.bell(t, 76, 0.22, 0.5, -0.15); k.bell(t + 0.08, 81, 0.36, 0.55, 0.15); k.tone(t, { f: 330, d: 0.06, g: 0.3 });
    } },
    deny: { n: 1, d: 0.3, lv: -21, dr: 1.6, rv: 0, gap: 0.12, late: 0, max: 1, pri: 6, vr: 0, f: function (k, t) {
      [0, 0.1].forEach(function (u) {
        k.tone(t + u, { w: 'sawtooth', f: 147, f2: 131, a: 0.002, h: 0.03, d: 0.07, lp: [1300, 600, 0.09, 1], g: 0.6 });
        k.tone(t + u, { w: 'square', f: 104, a: 0.002, h: 0.03, d: 0.07, lp: 800, g: 0.4 });
        k.noise(t + u, { bp: 1500, d: 0.01, g: 0.3 });
      });
    } },
    overheat: { n: 1, d: 1.5, lv: -16, dr: 1.8, rv: 1, gap: 0.5, late: 0, max: 1, pri: 8, vr: 0, duck: [0.35, 0.6], f: function (k, t) {
      [-9, 9].forEach(function (d) { k.tone(t, { w: 'sawtooth', f: 440, f2: 70, ft: 0.8, det: d, a: 0.004, h: 0.2, d: 0.75, lp: [2600, 260, 0.85, 2.5], g: 0.4, p: d * 0.06 }); });
      k.wide(t + 0.05, { a: 0.03, hp: 1200, lp: [7500, 1800, 1, 0.7], h: 0.15, d: 1.0, g: 0.24 });
      [0, 0.17, 0.34].forEach(function (u) { k.tone(t + u, { w: 'square', f: 466, a: 0.003, h: 0.05, d: 0.05, lp: 1800, g: 0.28 }); });
      k.boom(t, 160, 38, 0.5, 1);
      k.bits(t + 0.3, 8, 0.6, 400, 1500, 0.12);
    } },
    wave: { n: 1, d: 1.7, lv: -16, dr: 1.8, rv: 2, gap: 0.5, late: 0, max: 1, pri: 7, vr: 0, duck: [0.3, 0.7], f: function (k, t) {
      k.noise(t, { hp: 1500, d: 0.02, g: 0.4 });
      k.boom(t, 150, 38, 0.8, 1);
      k.braam(t, 45, 0.9, 0.42, 0.04);
      k.tone(t + 0.02, { w: 'sawtooth', f: hz(52), a: 0.06, h: 0.25, d: 0.9, lp: [500, 1800, 0.3, 1.5], g: 0.28 });
      k.wide(t, { a: 0.3, bp: [500, 3000, 0.6, 1], d: 0.6, g: 0.16 });
      k.bell(t + 0.3, 76, 0.5, 0.14, -0.3); k.bell(t + 0.42, 81, 0.8, 0.14, 0.3);
    } },
    bossWarn: { n: 1, d: 2.6, lv: -13.5, dr: 2.2, rv: 2, gap: 1, late: 0, max: 1, pri: 10, vr: 0, duck: [0.55, 1.9], f: function (k, t) {
      [0, 1.0].forEach(function (u, i) {
        k.noise(t + u, { hp: 1200, d: 0.03, g: 0.5 });
        k.boom(t + u, 140, 32, 0.8, 1.1);
        k.braam(t + u, i ? 34 : 33, i ? 1.2 : 0.8, 0.6, 0.02);
        [-7, 7].forEach(function (d) { k.tone(t + u, { w: 'sawtooth', f: 330, f2: 466, ft: 0.4, det: d, a: 0.12, h: 0.25, d: 0.5, bp: [700, 1300, 0.45, 1.2], g: 0.34, p: d * 0.09 }); });
      });
    } },
    bossPhase: { n: 1, d: 1.7, lv: -13.5, dr: 2.6, rv: 2, gap: 0.5, late: 0, max: 1, pri: 10, vr: 0, duck: [0.5, 1], f: function (k, t) {
      for (var i = 0; i < 9; i++) k.tone(t + i * 0.028, { w: 'square', f: k.rr(200, 1500), d: 0.03, h: 0.012, lp: 3200, g: 0.4, p: k.rr(-0.8, 0.8) });
      k.noise(t + 0.24, { hp: 1000, d: 0.04, g: 0.8 });
      k.boom(t + 0.24, 180, 30, 0.9, 1.2);
      k.braam(t + 0.24, 34, 1.0, 0.65, 0.01);
      k.wide(t + 0.24, { lp: [4200, 200, 0.7, 0.9], d: 0.8, g: 0.4 });
      k.tone(t + 0.24, { w: 'sawtooth', f: 155, f2: 62, ft: 0.6, d: 0.8, bp: [900, 350, 0.6, 2.5], dr: 4, g: 0.6 });
    } },
    bossDie: { n: 1, d: 4.0, lv: -11.5, dr: 2.4, rv: 2, gap: 1, late: 0, max: 1, pri: 11, vr: 0, duck: [0.75, 2.4], f: function (k, t) {
      [[0, 0.7], [0.16, 0.6], [0.3, 0.7], [0.55, 1.25]].forEach(function (q, i) { // 연쇄 폭발 끝에 큰 것
        var big = i === 3;
        k.noise(t + q[0], { hp: 1200, d: big ? 0.06 : 0.025, g: q[1] });
        k.wide(t + q[0], { lp: [big ? 7000 : 4200, big ? 90 : 250, big ? 1.8 : 0.3, 0.8], d: big ? 2.5 : 0.35, g: 0.5 * q[1] });
        k.boom(t + q[0], k.rr(150, 200), big ? 26 : 45, big ? 2.2 : 0.35, q[1]);
      });
      k.tone(t, { w: 'sawtooth', f: 300, f2: 38, ft: 0.75, d: 1.1, h: 0.3, bp: [1100, 260, 0.9, 2], dr: 4, g: 0.5 });
      for (var i = 0; i < 26; i++) k.fm(t + 0.56 + Math.pow(k.r(), 1.7) * 1.5, { f: k.rr(1100, 3600), m: 1.41, i: 0.7, d: k.rr(0.08, 0.35), g: k.rr(0.03, 0.1), p: k.rr(-0.9, 0.9) }); // 유리 조각
      [57, 64, 69, 73, 76].forEach(function (m, j) { k.tone(t + 1.0, { w: 'triangle', f: hz(m), a: 0.5, h: 0.4, d: 1.9, g: 0.16, p: (j - 2) * 0.35 }); }); // 밝게 풀리는 화음
    } },
    lock: { n: 1, d: 0.65, lv: -18, dr: 1.8, rv: 1, gap: 0.2, late: 0, max: 1, pri: 7, vr: 0, duck: [0.2, 0.3], f: function (k, t) {
      [0, 0.1].forEach(function (u, i) {
        k.noise(t + u, { hp: 1800, d: 0.018, g: 0.7 });
        k.fm(t + u, { f: i ? 330 : 420, m: 1.73, i: 2, id: 0.07, d: 0.2, g: 0.5, p: i ? 0.3 : -0.3 });
        k.boom(t + u, 190, 60, 0.2, 0.9);
      });
      for (var i = 0; i < 6; i++) k.tone(t + 0.2 + i * 0.04, { w: 'square', f: 880 * Math.pow(0.84, i), h: 0.012, d: 0.025, lp: 2400, g: 0.26 });
    } },
    unlock: { n: 1, d: 0.7, lv: -21, dr: 1.3, rv: 2, gap: 0.2, late: 0, max: 1, pri: 5, vr: 0, f: function (k, t) {
      for (var i = 0; i < 5; i++) k.tone(t + i * 0.03, { w: 'square', f: 440 * Math.pow(1.19, i), h: 0.01, d: 0.02, lp: 2400, g: 0.26 });
      k.noise(t + 0.15, { hp: 1800, d: 0.015, g: 0.5 }); k.boom(t + 0.15, 200, 80, 0.14, 0.7);
      k.bell(t + 0.16, 76, 0.35, 0.35, -0.2); k.bell(t + 0.22, 81, 0.45, 0.35, 0.2);
    } },
    combo: { n: 1, d: 0.75, lv: -20, dr: 1.2, rv: 2, gap: 0.1, late: 0, max: 2, pri: 6, vr: 0, pent: 1, f: function (k, t) {
      [57, 64, 69, 76].forEach(function (m, i) {
        k.tone(t + i * 0.045, { w: 'triangle', f: hz(m), d: 0.3, g: 0.5, p: (i - 1.5) * 0.3 });
        k.fm(t + i * 0.045, { f: hz(m + 12), m: 2, i: 0.8, id: 0.1, d: 0.32, g: 0.16, p: (i - 1.5) * 0.3 });
      });
      k.boom(t, 190, 70, 0.16, 0.6); k.noise(t, { hp: 2500, d: 0.012, g: 0.3 });
      k.wide(t + 0.05, { a: 0.1, bp: [2000, 5000, 0.2, 1], d: 0.25, g: 0.06 });
    } },
    gold: { n: 3, d: 0.3, lv: -29, br: 0, rv: 1, gap: 0.05, late: 0.12, max: 3, pri: 1, vr: 0.15, f: function (k, t) {
      k.fm(t, { f: 1318.5, m: 2.76, i: 0.35, id: 0.04, d: 0.08, g: 0.45, p: -0.2 });
      k.fm(t + 0.045, { f: 1760, m: 2.76, i: 0.35, id: 0.05, d: 0.2, g: 0.5, p: 0.2 });
      k.tone(t, { w: 'triangle', f: 659, d: 0.06, g: 0.3 });
      k.noise(t, { bp: 4500, d: 0.008, g: 0.25 });
    } },
    cardShow: { n: 1, d: 1.2, lv: -20, dr: 1.2, rv: 2, gap: 0.3, late: 0, max: 1, pri: 6, vr: 0, duck: [0.15, 0.3], f: function (k, t) {
      k.noise(t, { bp: 2400, d: 0.012, g: 0.4 }); k.wide(t, { a: 0.06, bp: [600, 4200, 0.2, 1], d: 0.25, g: 0.4 });
      [57, 64, 69, 71, 72, 76].forEach(function (m, i) { k.tone(t + 0.05 + i * 0.035, { w: 'triangle', f: hz(m), a: 0.003, d: 0.75, g: 0.36, p: (i - 2.5) * 0.3 }); k.tone(t + 0.05 + i * 0.035, { f: hz(m + 12), d: 0.4, g: 0.1 }); });
      k.boom(t + 0.05, 130, 50, 0.4, 0.7);
    } },
    cardHover: { n: 3, d: 0.08, lv: -31, rv: 0, gap: 0.04, late: 0, max: 2, pri: 2, vr: 0.3, f: function (k, t) {
      k.tone(t, { w: 'triangle', f: 880, f2: 700, d: 0.045, g: 0.6 }); k.noise(t, { bp: 2800, d: 0.008, g: 0.4 }); k.tone(t, { f: 300, d: 0.03, g: 0.4 });
    } },
    cardPick: { n: 1, d: 1.3, lv: -16.5, dr: 1.6, rv: 2, gap: 0.2, late: 0, max: 1, pri: 7, vr: 0, duck: [0.25, 0.4], f: function (k, t) {
      k.noise(t, { hp: 2000, d: 0.02, g: 0.5 });
      k.boom(t, 200, 42, 0.5, 1.1);
      k.wide(t, { lp: [3800, 300, 0.3, 1], d: 0.35, g: 0.25 });
      [57, 64, 69, 76, 81, 83].forEach(function (m, i) { k.tone(t + i * 0.03, { w: i < 3 ? 'sawtooth' : 'triangle', f: hz(m), lp: [3600, 700, 0.6, 1], d: 0.8, g: 0.28, p: (i - 2.5) * 0.3 }); });
      k.bell(t + 0.18, 88, 0.7, 0.12, 0.2);
    } },
    click: { n: 3, d: 0.08, lv: -25, rv: 0, gap: 0.03, late: 0, max: 2, pri: 5, vr: 0.3, f: function (k, t) {
      k.noise(t, { bp: 2600, d: 0.01, g: 0.6 }); k.tone(t, { w: 'triangle', f: 700, f2: 380, d: 0.045, g: 0.6 }); k.tone(t, { f: 210, f2: 120, d: 0.05, g: 0.8 });
    } },
    buy: { n: 1, d: 0.8, lv: -19, dr: 1.4, rv: 1, gap: 0.08, late: 0, max: 2, pri: 6, vr: 0, f: function (k, t) {
      k.noise(t, { bp: 1800, d: 0.02, g: 0.6 }); k.boom(t, 200, 65, 0.2, 1);
      k.fm(t + 0.05, { f: 1318.5, m: 2.76, i: 0.4, id: 0.05, d: 0.12, g: 0.25, p: -0.2 }); k.fm(t + 0.1, { f: 1760, m: 2.76, i: 0.4, id: 0.08, d: 0.35, g: 0.28, p: 0.2 });
      [69, 76, 81].forEach(function (m, i) { k.tone(t + 0.05 + i * 0.05, { w: 'triangle', f: hz(m), d: 0.4, g: 0.35 }); });
      k.fm(t + 0.02, { f: 390, m: 1.47, i: 1.2, d: 0.1, g: 0.3 });
    } },
    win: { n: 1, d: 4.0, lv: -15.5, dr: 1.5, rv: 2, gap: 1, late: 0, max: 1, pri: 10, vr: 0, duck: [0.6, 3], f: function (k, t) {
      var S = 0.13;
      [[0, 69], [1, 72], [2, 76], [3, 81], [5, 79], [6, 81], [8, 85]].forEach(function (q) { // 단조로 시작해 장3화음으로
        [-6, 6].forEach(function (d) { k.tone(t + q[0] * S, { w: 'sawtooth', f: hz(q[1]), det: d, a: 0.005, h: 0.05, d: q[0] === 8 ? 1.9 : 0.3, lp: [4200, 900, q[0] === 8 ? 1.6 : 0.3, 1], g: 0.24, p: d * 0.06 }); });
        k.bell(t + q[0] * S, q[1] + 12, q[0] === 8 ? 1.4 : 0.4, 0.08, 0.2);
      });
      [[0, [45, 57, 60, 64]], [4, [43, 55, 59, 62]], [8, [45, 57, 61, 64, 69]]].forEach(function (q, i) {
        k.noise(t + q[0] * S, { hp: 1500, d: 0.03, g: 0.3 }); k.boom(t + q[0] * S, 160, 42, i === 2 ? 0.9 : 0.35, 0.9);
        q[1].forEach(function (m, j) { k.tone(t + q[0] * S, { w: 'sawtooth', f: hz(m), det: j * 4 - 7, a: 0.01, h: i === 2 ? 0.6 : 0.3, d: i === 2 ? 1.9 : 0.25, lp: [2600, 600, i === 2 ? 2 : 0.5, 1], g: 0.15, p: (j - 1.5) * 0.45 }); });
      });
      k.wide(t + 8 * S, { hp: 3000, d: 1.6, g: 0.1 });
      [88, 93, 97, 100].forEach(function (m, i) { k.bell(t + 8 * S + 0.12 + i * 0.09, m, 0.9, 0.05, (i - 1.5) * 0.5); });
    } },
    lose: { n: 1, d: 3.2, lv: -15.5, dr: 1.8, rv: 2, gap: 1, late: 0, max: 1, pri: 10, vr: 0, duck: [0.7, 2.4], f: function (k, t) {
      k.noise(t, { hp: 1200, d: 0.04, g: 0.6 });
      k.boom(t, 170, 30, 1.0, 1.1);
      [57, 60, 64].forEach(function (m, i) { k.tone(t, { w: 'sawtooth', f: hz(m), f2: hz(m - 26), ft: 1.9, det: i * 7 - 7, a: 0.005, h: 0.9, d: 1.3, lp: [3200, 180, 1.9, 1.5], g: 0.3, p: (i - 1) * 0.6 }); }); // 전원이 꺼지듯 늘어짐
      for (var i = 0; i < 10; i++) k.tone(t + 0.1 + i * 0.09, { w: 'square', f: k.rr(180, 900), h: 0.015, d: 0.03, lp: 1800, g: 0.16, p: k.rr(-0.8, 0.8) });
      k.wide(t, { lp: [2600, 110, 1.4, 0.8], d: 1.6, g: 0.3 });
      k.boom(t + 1.75, 90, 28, 1.1, 1);
      k.bell(t + 1.75, 57, 1.1, 0.12, 0);
    } },
    // BGM용 북
    _kick: { n: 1, d: 0.34, lv: 0, dr: 1.8, f: function (k, t) {
      k.noise(t, { hp: 2000, d: 0.008, g: 0.25 }); k.tone(t, { f: 190, f2: 47, ft: 0.07, d: 0.3, h: 0.02, g: 1 }); k.tone(t, { w: 'triangle', f: 420, f2: 90, ft: 0.03, d: 0.04, g: 0.3 });
    } },
    _snare: { n: 2, d: 0.42, lv: 0, dr: 1.8, f: function (k, t) { // 80년대식으로 툭 끊기는 울림
      k.noise(t, { bp: [2100, 1500, 0.1, 0.6], d: 0.14, g: 0.8 }); k.tone(t, { w: 'triangle', f: 235, f2: 165, ft: 0.05, d: 0.13, g: 0.8 });
      k.wide(t + 0.012, { bp: [1500, 900, 0.25, 0.5], a: 0.004, h: 0.13, d: 0.12, g: 0.22 });
    } },
    _hat: { n: 4, d: 0.08, lv: 0, f: function (k, t) {
      k.noise(t, { hp: 6500, d: 0.045, g: 0.7 }); k.fm(t, { f: 5200, m: 1.41, i: 0.8, d: 0.03, hp: 5500, g: 0.2 });
    } },
    _ohat: { n: 2, d: 0.3, lv: 0, f: function (k, t) { k.wide(t, { hp: 6000, d: 0.24, h: 0.02, g: 0.6 }); } },
    _tom: { n: 1, d: 0.36, lv: 0, dr: 1.5, f: function (k, t) {
      k.tone(t, { f: 190, f2: 92, ft: 0.12, d: 0.3, g: 1 }); k.noise(t, { bp: 1100, d: 0.05, g: 0.35 });
    } },
    _crash: { n: 1, d: 2.2, lv: 0, f: function (k, t) { k.wide(t, { hp: 3200, lp: [12000, 3800, 1.6, 0.7], d: 2.0, g: 0.6 }); k.noise(t, { bp: 5000, d: 0.08, g: 0.4 }); } }
  };

  // ───────── 굽기 ─────────
  var BANK = {}, BAKING = null, BAKE_MS = 0;
  // 다듬기: 아주 낮은 떨림 제거 → 높은 쪽을 밝게(br) → 찌그러뜨림 → 최대 0.9 → 끝 자르기. 들리는 크기(50ms 최대)도 잰다
  function finish(src, from, len, dr, br) {
    var ch = [new Float32Array(len), new Float32Array(len)], pk = 1e-6, c, i, x, y, px;
    for (c = 0; c < 2; c++) {
      var s = src.getChannelData(c), o = ch[c], lp = 0; y = px = 0;
      for (i = 0; i < len; i++) { x = s[from + i]; y = 0.997 * (y + x - px); px = x; lp += 0.28 * (y - lp); x = y + br * (y - lp); o[i] = x; if (x > pk) pk = x; else if (-x > pk) pk = -x; }
    }
    var top = Math.tanh(dr || 0), end = 0, w = 2400, best = 0, sum = 0, lo = [0, 0];
    for (i = 0; i < len; i++) {
      for (c = 0; c < 2; c++) {
        x = ch[c][i] / pk; x = 0.9 * (dr ? Math.tanh(x * dr) / top : x); ch[c][i] = x;
        if (x > 0.0006 || x < -0.0006) end = i;
        lo[c] += 0.026 * (x - lo[c]); x -= 0.85 * lo[c]; sum += x * x; // 귀가 둔한 저음은 덜 친다(약 200Hz)
      }
      if (i % w === w - 1 || i === len - 1) { if (sum > best) best = sum; sum = 0; }
    }
    end = Math.min(len, end + 64);
    var f = Math.min(240, end);
    for (c = 0; c < 2; c++) { ch[c] = ch[c].subarray(0, end); for (i = 0; i < f; i++) ch[c][end - 1 - i] *= i / f; }
    return { ch: ch, len: end, loud: Math.sqrt(best / w / 2) };
  }
  function bakeOne(name) {
    var d = D[name], len = Math.ceil(d.d * SR), c = new OAC(2, len * d.n, SR), k = new Kit(c, rng(name.length * 7919 + name.charCodeAt(1) * 131 + name.charCodeAt(0)));
    for (var i = 0; i < d.n; i++) d.f(k, i * d.d, i);
    return c.startRendering().then(function (buf) {
      var v = [], loud = 0;
      for (var i = 0; i < d.n; i++) {
        var o = finish(buf, i * len, len, d.dr, d.lv ? (d.br == null ? 1.1 : d.br) : 0), b = c.createBuffer(2, o.len, SR);
        b.getChannelData(0).set(o.ch[0]); b.getChannelData(1).set(o.ch[1]);
        v.push(b); loud += o.loud / d.n;
      }
      BANK[name] = { v: v, g: d.lv ? Math.min(1.3, db(d.lv) / loud) : 1, loud: loud };
    });
  }
  function bake() { // 네 줄로 나눠 굽는다. 그리는 일은 브라우저의 다른 스레드가 한다
    if (BAKING) return BAKING;
    if (!OAC) return (BAKING = Promise.resolve(false));
    var names = Object.keys(D), t0 = Date.now();
    var lane = function () {
      var n = names.shift(); if (!n) return Promise.resolve();
      var p; try { p = bakeOne(n); } catch (e) { p = Promise.reject(e); }
      return p.catch(function (e) { if (G.console) console.warn('소리 굽기 실패: ' + n, e); }).then(function () { return new Promise(function (r) { setTimeout(r, 0); }); }).then(lane);
    };
    return (BAKING = Promise.all([lane(), lane(), lane(), lane()]).then(function () { BAKE_MS = Date.now() - t0; return true; }));
  }

  // ───────── 섞는 판: 효과음·BGM → 리미터 → 안전 곡선 → 볼륨 ─────────
  function impulse(c) { // 합성 잔향(금속 벽으로 된 서버실)
    var n = Math.floor(SR * 1.9), b = c.createBuffer(2, n, SR), r = rng(5);
    for (var ch = 0; ch < 2; ch++) {
      var d = b.getChannelData(ch), y = 0, e = 0, i;
      for (i = 0; i < n; i++) {
        var t = i / SR, k = 0.55 * Math.exp(-t * 2.2) + 0.06; // 뒤로 갈수록 어두워진다
        y += k * ((r() * 2 - 1) - y);
        d[i] = t < 0.012 ? 0 : y * Math.exp(-t * 3.4) * Math.min(1, (t - 0.012) / 0.01);
      }
      [0.013, 0.021, 0.034, 0.047, 0.061].forEach(function (u, j) { d[Math.floor((u + ch * 0.0037 * (j % 2 ? 1 : -1)) * SR)] += (j % 2 ? -0.5 : 0.6) * Math.pow(0.8, j); });
      for (i = 0; i < n; i++) e += d[i] * d[i];
      e = 1 / Math.sqrt(e); for (i = 0; i < n; i++) d[i] *= e;
    }
    return b;
  }
  function clipCurve() { // ±4까지 받아 0.98을 절대 넘지 않는다. 0.6까지는 손대지 않음
    var n = 8193, a = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = (i / 4096 - 1) * 4, m = Math.abs(x); if (m > 0.6) m = 0.6 + 0.38 * Math.tanh((m - 0.6) / 0.38); a[i] = x < 0 ? -m : m; }
    return a;
  }
  function Mixer(c) {
    var g = function (v, to) { var n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    this.vol = g(1, c.destination); this.gate = g(1, this.vol); // gate: 음소거·탭 가림
    var clip = c.createWaveShaper(); clip.curve = clipCurve(); clip.connect(this.gate);
    var pre = g(0.25 * db(-2.6), clip); // 크롬 컴프레서가 저절로 키우는 만큼 되돌린다
    var lim = this.lim = c.createDynamicsCompressor();
    lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.14; lim.connect(pre);
    this.sum = g(1, lim);
    var rev = c.createConvolver(); rev.normalize = false; rev.buffer = impulse(c); rev.connect(this.sum);
    this.rev = rev;
    this.bus = [g(1.35, this.sum), g(1.35, this.sum), g(1.35, this.sum)]; // 효과음은 BGM보다 앞에
    this.bus[1].connect(g(0.12, rev)); this.bus[2].connect(g(0.3, rev));
    this.duck = g(1, this.sum);
    this.music = g(0.44, this.duck); this.musicRev = g(0.44); this.musicRev.connect(rev);
  }

  // ───────── BGM ─────────
  // 가단조. 효과음의 콤보 음계(라 단조 5음)와 늘 어울린다. 화음 = [베이스, [패드 음]]
  var CH = {
    Am: [33, [57, 60, 64, 71]], F: [29, [53, 57, 60, 64]], Dm: [38, [53, 57, 62, 64]], Em: [28, [52, 55, 59, 62]],
    G: [31, [55, 59, 62, 64]], C: [36, [52, 55, 60, 67]], CE: [28, [52, 55, 60, 67]], Bb: [34, [53, 57, 58, 62]], E: [28, [52, 57, 59, 64]],
    FA: [33, [53, 57, 60, 65]], GA: [33, [55, 59, 62, 67]], A5: [33, [57, 64, 69]], Bb5: [34, [58, 65, 70]], C5: [36, [55, 60, 67]], G5: [31, [55, 62, 67]],
    Eb: [39, [57, 60, 63]], Ds: [38, [57, 62, 65]], E7: [28, [56, 59, 62]], Fs: [29, [53, 60, 65]]
  };
  // 가락: [16분 위치, 음, 길이] — 화음 하나(두 마디 = 32칸)마다. 첫 줄 라·도·미 하행이 게임 전체의 동기
  var MEL = {
    A: [[[0, 76, 6], [6, 74, 2], [8, 72, 6], [14, 71, 2], [16, 69, 8], [24, 72, 4], [28, 74, 4]],
      [[0, 72, 6], [6, 69, 2], [8, 72, 6], [14, 74, 2], [16, 76, 14]],
      [[0, 77, 6], [6, 76, 2], [8, 74, 6], [14, 72, 2], [16, 69, 8], [24, 74, 4], [28, 76, 4]],
      [[0, 76, 10], [10, 74, 2], [12, 71, 4], [16, 67, 8], [24, 69, 4], [28, 71, 4]]],
    B: [[[0, 69, 8], [8, 72, 8], [16, 77, 12], [28, 76, 4]], [[0, 74, 8], [8, 71, 4], [12, 74, 4], [16, 79, 12], [28, 77, 4]],
      [[0, 76, 12], [12, 72, 4], [16, 81, 8], [24, 79, 8]], [[0, 76, 8], [8, 79, 8], [16, 76, 8], [24, 74, 8]]],
    C: [[[0, 74, 12], [12, 77, 4], [16, 76, 8], [24, 74, 8]], [[0, 72, 12], [12, 76, 4], [16, 74, 8], [24, 72, 8]],
      [[0, 74, 6], [6, 72, 2], [8, 70, 8], [16, 77, 12], [28, 74, 4]], [[0, 71, 8], [8, 74, 8], [16, 76, 16]]],
    X: [[[0, 76, 3], [3, 77, 3], [6, 76, 2], [8, 72, 4], [12, 69, 4], [16, 76, 3], [19, 77, 3], [22, 81, 2], [24, 80, 8]],
      [[0, 76, 3], [3, 74, 3], [6, 72, 2], [8, 71, 4], [12, 69, 4], [16, 68, 8], [24, 71, 8]]]
  };
  var FORM = { // 구간 하나 = 여덟 마디, 화음 넷
    fight: [
      { ch: ['Am', 'F', 'Dm', 'Em'], mel: 'A', bass: 0, arp: 0 }, { ch: ['F', 'G', 'Am', 'CE'], mel: 'B', bass: 1, arp: 1 },
      { ch: ['Am', 'F', 'Dm', 'Em'], mel: 'A', bass: 2, arp: 2, oct: 1 }, { ch: ['Dm', 'Am', 'Bb', 'E'], mel: 'C', bass: 1, arp: 3 },
      { ch: ['Am', 'FA', 'GA', 'Am'], mel: null, bass: 3, arp: 1, thin: 1 }, { ch: ['F', 'G', 'Am', 'CE'], mel: 'B', bass: 2, arp: 0 },
      { ch: ['Am', 'C', 'F', 'Em'], mel: null, bass: 0, arp: 3 }, { ch: ['Dm', 'Am', 'Bb', 'E'], mel: 'C', bass: 2, arp: 2, oct: 1 }],
    boss: [
      { ch: ['A5', 'A5', 'C5', 'Bb5'], mel: null, bass: 0 }, { ch: ['A5', 'Eb', 'Ds', 'E7'], mel: 'X', bass: 1 },
      { ch: ['Fs', 'G5', 'A5', 'A5'], mel: 'X', bass: 0 }, { ch: ['Ds', 'Bb5', 'A5', 'E7'], mel: null, bass: 1, thin: 1 }],
    title: [{ ch: ['Am', 'F', 'Dm', 'Em'], mel: 'A' }, { ch: ['C', 'G', 'F', 'E'], mel: null, arp: 1 }, { ch: ['F', 'G', 'Am', 'CE'], mel: 'B', arp: 1 }, { ch: ['Dm', 'Am', 'Bb', 'E'], mel: 'C' }],
    over: [{ ch: ['F', 'G', 'Am', 'Am'], mel: 'B' }, { ch: ['Dm', 'F', 'C', 'E'], mel: null }]
  };
  var _ = null;
  var BASS = [ // 밑음에서 몇 반음(_ = 쉼)
    [0, _, 0, 0, _, 0, 12, _, 0, _, 0, 0, _, 0, 10, 12], [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 0, 12, 10, 7],
    [0, _, 12, 0, 7, _, 12, 0, 0, _, 12, 0, 15, _, 12, 7], [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, _, 12, _]];
  var BBASS = [[0, 0, _, 0, 3, _, 0, 0, 1, _, 0, 0, -2, _, 6, _], [0, 0, 0, _, 0, 0, 12, _, 0, 0, 1, _, 0, 0, 13, 12]];
  var ARP = [[0, 1, 2, 3, 2, 1, 2, 3], [0, 2, 1, 3, 0, 2, 3, 1], [3, 2, 1, 0, 1, 2, 3, 2], [0, 3, 1, 3, 2, 3, 1, 3]];
  var BPM = { title: 70, fight: 116, cards: 116, boss: 140, over: 70 };
  var SONG = { title: 'title', fight: 'fight', cards: 'fight', boss: 'boss', over: 'over' };

  function Music(c, mx, seed) {
    var self = this, g = function (v, to) { var n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    this.c = c; this.r = rng(seed); this.cur = 'off'; this.want = 'off'; this.I = this.wantI = 0.4;
    this.step = 0; this.next = 0; this.pads = []; this.prev = 0; this.bin = [];
    this.gate = g(0, mx.music);
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 6000; this.lp.Q.value = 0.8; calm(this.lp); this.lp.connect(this.gate);
    this.wet = g(1, mx.musicRev); // 잔향도 같이 줄어야 한다
    this.pump = g(1, this.lp); // 킥에 맞춰 눌렸다 올라옴
    this.L = { pad: g(0, this.pump), bass: g(0, this.pump), arp: g(0, this.pump), lead: g(0, this.lp), bell: g(0, this.lp), drum: g(0, this.gate), air: g(0, this.lp) };
    var rv = function (n, v) { self.L[n].connect(g(v, self.wet)); };
    rv('pad', 0.3); rv('lead', 0.3); rv('bell', 0.5); rv('arp', 0.14); rv('drum', 0.05);
    // 좌우로 오가는 메아리
    var a = this.dA = c.createDelay(1.5), b = this.dB = c.createDelay(1.5), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 2600;
    this.dIn = g(1, f); f.connect(a);
    var fb = g(0.42, f), pa = c.createStereoPanner(), pb = c.createStereoPanner(); pa.pan.value = -0.7; pb.pan.value = 0.7;
    a.connect(b); b.connect(fb); this.dOut = g(0.5, this.lp); a.connect(pa); b.connect(pb); pa.connect(this.dOut); pb.connect(this.dOut);
    this.L.arp.connect(g(0.35, this.dIn)); this.L.lead.connect(g(0.4, this.dIn)); this.L.bell.connect(g(0.5, this.dIn));
  }
  Music.prototype = {
    // 상태별·긴장도별 층 음량
    mix: function () {
      var I = this.I, s = this.cur;
      if (s === 'title') return { pad: 1.25, bass: 0.6, arp: 0.42, lead: 0, bell: 1.2, drum: 0, air: 1.3, lp: 4800 };
      if (s === 'cards') return { pad: 1.2, bass: 0.45, arp: 0.42, lead: 0, bell: 1, drum: 0, air: 0.9, lp: 1000 };
      if (s === 'over') return { pad: 1.25, bass: 0.55, arp: 0, lead: 0, bell: 1.1, drum: 0, air: 1, lp: 3000 };
      if (s === 'boss') return { pad: 0.8, bass: 1.2, arp: 0.8 + 0.35 * I, lead: 0.6 + 0.35 * I, bell: 0, drum: 1.12, air: 0.4, lp: 7000 + 9000 * I };
      return { pad: 0.85 - 0.25 * I, bass: 0.7 + 0.3 * smooth(I, 0, 0.4), arp: 0.12 + 0.75 * smooth(I, 0.1, 0.6), lead: 0.66 * smooth(I, 0.45, 0.8), bell: 0.75 - 0.6 * smooth(I, 0.4, 0.8), drum: 0.72 + 0.28 * I, air: 0.35, lp: 4500 + 12000 * I };
    },
    apply: function (t, tau) {
      var m = this.mix();
      for (var k in this.L) this.L[k].gain.setTargetAtTime(m[k], t, tau);
      this.lp.frequency.setTargetAtTime(m.lp, t, tau);
    },
    request: function (s) {
      var c = this.c, now = c.currentTime;
      if (s === this.want) return;
      this.want = s;
      if (s === 'off') { // 바로 줄이고 끝
        setNow(this.gate.gain, 0, now, 0.18); setNow(this.wet.gain, 0, now, 0.18);
        this.drop(now, 0.2); this.cur = 'off'; return;
      }
      if (this.cur === 'off') {
        setNow(this.gate.gain, 1, now, 0.12); setNow(this.wet.gain, 1, now, 0.12);
        if (!this.airOn) this.air();
        this.next = now + 0.08; this.enter(s, this.next); return;
      }
      var q = this.quant(), left = (q - this.step % q) % q, t1 = this.next + left * this.dur; // 바뀌는 순간
      if ((s === 'boss' || (s === 'fight' && this.cur !== 'boss')) && t1 - now > 0.35) this.riser(now + 0.03, t1 - now - 0.03, s === 'boss' ? 0.2 : 0.1);
    },
    quant: function () { var s = this.cur, w = this.want; return s === 'title' || s === 'over' || w === 'over' || w === 'title' ? 4 : 16; },
    enter: function (s, t) {
      var same = SONG[this.cur] === SONG[s], old = this.cur;
      this.cur = s; this.dur = 60 / BPM[s] / 4;
      if (!same) {
        this.drop(t, 0.35); this.step = 0; this.prev = 0;
        this.dOut.gain.setTargetAtTime(0, Math.max(this.c.currentTime, t - 0.05), 0.012);
        [this.dA, this.dB].forEach(function (d) { d.delayTime.setValueAtTime(this.dur * 3, t + 0.02); }, this);
        this.dOut.gain.setTargetAtTime(0.5, t + 0.05, 0.1);
      }
      if (s === 'fight' || s === 'boss') { this.I = this.wantI; if (old !== 'off') { this.drum(t, '_crash', s === 'boss' ? 0.3 : 0.2); this.drum(t, '_tom', 0.5, 0, 0.6); } }
      this.apply(t, s === 'cards' ? 0.25 : old === 'cards' ? 0.06 : 0.2);
    },
    drop: function (t, tau) { // 길게 끄는 소리 정리
      this.pads.forEach(function (p) { if (p.end > t) { setNow(p.g.gain, 0, t, tau); p.o.forEach(function (o) { try { o.stop(t + tau * 7); } catch (e) {} }); } });
      this.pads = [];
    },
    tick: function (ahead) {
      var now = this.c.currentTime; this.sweep(now);
      if (this.cur === 'off') return;
      while (this.next < now) { this.step++; this.next += this.dur; } // 늦었으면 지나간 음은 버린다
      while (this.next < now + ahead) {
        if (this.want !== this.cur && this.step % this.quant() === 0) this.enter(this.want, this.next);
        this.play(this.next); this.step++; this.next += this.dur;
      }
    },
    play: function (t) {
      var s = this.cur, st = this.step, F = FORM[SONG[s]], sec = F[(st >> 7) % F.length], cyc = Math.floor((st >> 7) / F.length);
      var i = st & 15, bar = (st >> 4) & 7, c32 = st & 31, ci = bar >> 1, ch = CH[sec.ch[ci]], r = this.r, D16 = this.dur, I = this.I;
      if (i % 4 === 0) { this.I += (this.wantI - this.I) * 0.4; this.apply(t, 0.35); }
      if ((st & 127) === 0) { this.pick = [r(), r(), r()]; } // 구간마다 새로 고르는 변주
      var pk = this.pick || (this.pick = [r(), r(), r()]);
      if (c32 === 0 || !this.pads.length) this.pad(t, ch[1], (32 - c32) * D16, s);
      var mel = sec.mel && MEL[sec.mel], line = mel && mel[s === 'boss' ? (ci + (sec.ch[0] === 'Fs' ? 1 : 0)) % 2 : ci], k, m;

      if (s === 'title' || s === 'over') {
        if (c32 === 0) this.bass(t, ch[0] + 12, 26 * D16, 0.5, 260, 0.4);
        if (line) for (k = 0; k < line.length; k++) if (line[k][0] === c32 && (line[k][2] > 2 || r() < 0.7)) this.bell(t, line[k][1] + (cyc % 2 && r() < 0.4 ? 12 : 0), 2.6, 0.13, (r() - 0.5) * 0.8);
        if (!line && (i === 0 || i === 6 || i === 10) && r() < 0.6) this.bell(t, ch[1][(r() * ch[1].length) | 0] + 12, 2.6, 0.1, (r() - 0.5));
        if (sec.arp && i % 2 === 0) this.arp(t, ch[1][ARP[1][(st >> 1) & 7] % ch[1].length] + 12, 0.3, 0.1 + 0.04 * Math.sin(st * 0.05), 1300, ((st >> 1) & 1 ? 0.4 : -0.4));
        if (r() < 0.035) this.blip(t);
        return;
      }
      if (s === 'cards') {
        if (c32 === 0 || c32 === 20) this.bass(t, ch[0] + 12, 10 * D16, 0.55, 300, 0.05);
        if (i % 4 === 2 && r() < 0.75) this.bell(t, ch[1][(r() * ch[1].length) | 0] + 12, 1.6, 0.1, (r() - 0.5) * 1.2);
        if (i % 4 === 0) this.arp(t, ch[1][(st >> 2) % ch[1].length] + 12, 0.25, 0.12, 1500, i & 4 ? 0.4 : -0.4);
        return;
      }
      if (s === 'boss') {
        var bp = BBASS[pk[0] < 0.3 ? 1 - sec.bass : sec.bass][i];
        if (bp != null) this.bass(t, ch[0] + bp + (ch[0] < 31 ? 12 : 0), D16 * 0.85, i % 4 === 0 ? 0.62 : 0.5, 1500 + 1700 * I, 0.003, 1);
        if (sec.thin && bar < 4 ? i === 0 || i === 7 : i === 0 || i === 6 || i === 11) this.stab(t, ch[1], D16 * (i === 0 ? 2.5 : 1.4), 0.2);
        if (i % 4 === 0 && !(sec.thin && bar < 2 && i % 8)) this.kick(t, 0.95);
        if (i === 14 && I > 0.4 && bar % 2) this.kick(t, 0.7);
        if (i === 4 || i === 12) this.drum(t, '_snare', 0.42);
        this.drum(t, '_hat', 2.1 * (i % 4 === 2 ? 0.2 : i % 2 ? 0.07 : 0.12) * (0.8 + 0.4 * r()), i % 2 ? 0.3 : -0.2, 0.95 + r() * 0.1);
        if (bar === 7 && i > 7) this.drum(t, '_tom', 0.5, (i - 11) * 0.15, 1.5 - (i - 8) * 0.1);
        if ((st & 127) === 0 && st) this.drum(t, '_crash', 0.25);
        if (!line && I > 0.5 && i % 2 === 0) this.arp(t, ch[1][ARP[3][(st >> 1) & 7] % ch[1].length] + 24, D16 * 1.5, 0.05 + 0.05 * I, 2600, i & 2 ? 0.5 : -0.5);
        if (line) for (k = 0; k < line.length; k++) if (line[k][0] === c32) this.lead(t, line[k][1] + (pk[1] < 0.35 ? -12 : 0), line[k][2] * D16 * 0.92, 0.13, 2600);
        return;
      }
      // fight
      var thin = sec.thin && cyc % 2 === 0;
      var bn = BASS[pk[0] < 0.25 ? (sec.bass + 1) % 4 : sec.bass][i];
      if (bn != null) this.bass(t, ch[0] + bn, D16 * (sec.bass === 3 ? 1.6 : 0.9), (i % 4 === 0 ? 0.6 : 0.46) + r() * 0.05, 500 + 1500 * I + 250 * Math.sin(st * 0.049), 0.004);
      if (I > 0.08) {
        var ap = ARP[pk[1] < 0.25 ? (sec.arp + 1) % 4 : sec.arp], up = (st >> 3) & 1 && pk[2] < 0.6 ? 12 : 0;
        if (I > 0.4 || i % 2 === 0) this.arp(t, ch[1][ap[st & 7] % ch[1].length] + 12 + up, D16 * 1.3, (i % 4 === 0 ? 0.17 : 0.12), 900 + 2800 * I + 700 * Math.sin(st * 0.0245), i & 1 ? 0.45 : -0.45);
      }
      if (line) for (k = 0; k < line.length; k++) if (line[k][0] === c32) {
        m = line[k][1];
        if (I > 0.45) {
          this.lead(t, m, line[k][2] * D16 * 0.94, 0.12, 2300 + 1400 * I);
          if (sec.oct && I > 0.8) this.lead(t, m + 12, line[k][2] * D16 * 0.9, 0.035, 4200, 1);
          if (cyc && line[k][2] >= 8 && r() < 0.4) this.bell(t + D16 * 4, m + 12, 0.9, 0.1, 0.4); // 두 바퀴째부터 꾸밈음
        }
        if (I < 0.8) this.bell(t, m, 1.7, 0.12, (r() - 0.5) * 0.7);
      }
      if (!line && i % 8 === 6 && r() < 0.5) this.bell(t, ch[1][(r() * ch[1].length) | 0] + 24, 1.5, 0.07, r() - 0.5);
      // 북: 긴장도에 따라 늘어난다
      if (i === 0 || i === 8 || (I > 0.2 && !thin && i % 4 === 0)) this.kick(t, 0.85);
      if (i === 14 && I > 0.7 && bar % 2) this.kick(t, 0.6);
      if (I > 0.3 && (i === 4 || i === 12)) this.drum(t, '_snare', thin && bar < 4 ? 0.2 : 0.36);
      if (I > 0.12 && (i % 4 === 2 || (I > 0.45 && !thin))) this.drum(t, '_hat', 2.1 * (i % 4 === 2 ? 0.17 : i % 2 ? 0.06 : 0.1) * (0.8 + 0.4 * r()), i % 2 ? 0.3 : -0.2, 0.95 + r() * 0.1);
      if (I > 0.75 && i % 8 === 6) this.drum(t, '_ohat', 0.1, 0.25);
      if (I > 0.35 && bar === 7 && i > 9) this.drum(t, '_tom', 0.42, (i - 12) * 0.2, 1.45 - (i - 10) * 0.1);
      if (I > 0.35 && (st & 127) === 0 && st) this.drum(t, '_crash', 0.17);
    },
    // ── 악기 ──
    toss: function (n, end) { this.bin.push([end, n]); }, // 다 울린 음은 떼어 낸다(오래 켜 두어도 무거워지지 않게)
    sweep: function (now) {
      var b = this.bin, k = 0, i;
      for (i = 0; i < b.length; i++) if (b[i][0] < now) b[i][1].disconnect(); else b[k++] = b[i];
      b.length = k;
    },
    o: function (t, w, f, end, det) { var o = this.c.createOscillator(); o.type = w; o.frequency.setValueAtTime(f, t); if (det) o.detune.value = det; o.start(t); o.stop(end); return o; },
    amp: function (t, a, len, rel, g, to, pan) {
      var e = this.c.createGain(), p = e.gain;
      p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + a); p.setTargetAtTime(0, t + Math.max(a, len), rel / 4);
      if (pan) { var n = this.c.createStereoPanner(); n.pan.value = clamp(pan, -1, 1); e.connect(n); n.connect(to); this.toss(n, t + Math.max(a, len) + rel * 1.6 + 0.3); } else { e.connect(to); this.toss(e, t + Math.max(a, len) + rel * 1.6 + 0.3); }
      return e;
    },
    filt: function (t, f, f2, ft, q) {
      var n = this.c.createBiquadFilter(); n.type = 'lowpass'; n.Q.value = q || 1; calm(n); n.frequency.setValueAtTime(f, t);
      if (f2) n.frequency.exponentialRampToValueAtTime(f2, t + ft); return n;
    },
    bass: function (t, m, len, v, cut, a, dirty) {
      var rel = len > 1 ? 1.4 : 0.08, end = t + len + rel * 1.5, e = this.amp(t, a || 0.004, len * 0.7, rel, v * 0.27, this.L.bass), f = this.filt(t, cut, Math.max(120, cut * 0.22), len, dirty ? 3 : 2), n = f, sub = this.c.createGain();
      if (dirty) { n = this.c.createWaveShaper(); n.curve = drive(3); f.connect(n); }
      n.connect(e);
      this.o(t, 'sawtooth', hz(m), end, -5).connect(f); this.o(t, dirty ? 'sawtooth' : 'square', hz(m), end, 6).connect(f);
      sub.gain.value = 0.6; sub.connect(e); this.o(t, 'sine', hz(m), end).connect(sub);
    },
    arp: function (t, m, len, v, cut, pan) {
      var end = t + len + 0.2, e = this.amp(t, 0.003, len * 0.3, 0.2, v * 1.5, this.L.arp, pan), f = this.filt(t, cut, Math.max(200, cut * 0.3), len + 0.05, 3);
      f.connect(e); this.o(t, 'sawtooth', hz(m), end, 4).connect(f); this.o(t, 'square', hz(m), end, -6).connect(f);
    },
    stab: function (t, ns, len, v) {
      var end = t + len + 0.25, e = this.amp(t, 0.004, len * 0.6, 0.2, v, this.L.arp), f = this.filt(t, 3200, 500, len + 0.1, 2), s = this.c.createWaveShaper(), g = this.c.createGain();
      s.curve = drive(2); g.gain.value = 0.35; f.connect(g); g.connect(s); s.connect(e);
      for (var i = 0; i < ns.length; i++) { this.o(t, 'sawtooth', hz(ns[i]), end, -8).connect(f); this.o(t, 'sawtooth', hz(ns[i]), end, 9).connect(f); }
    },
    lead: function (t, m, len, v, cut, plain) {
      var end = t + len + 0.35, e = this.amp(t, 0.018, len, 0.3, v * 1.05, this.L.lead), f = this.filt(t, cut * 0.6, cut, 0.09, 1.2), self = this, from = !plain && this.prev && Math.abs(this.prev - m) < 8 ? this.prev : m;
      f.connect(e);
      var vib = this.o(t, 'sine', 5.2, end), vg = this.c.createGain(); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(9, t + Math.min(0.5, len)); vib.connect(vg);
      [-8, 8].forEach(function (d) { var o = self.o(t, 'sawtooth', hz(from), end, d); o.frequency.exponentialRampToValueAtTime(hz(m), t + 0.045); vg.connect(o.detune); o.connect(f); });
      this.o(t, 'triangle', hz(m - 12), end).connect(f);
      if (!plain) this.prev = m;
    },
    bell: function (t, m, d, v, pan) {
      var c = this.c, end = t + d, e = this.amp(t, 0.004, 0.02, d * 0.85, v, this.L.bell, pan), o = this.o(t, 'sine', hz(m), end), x = this.o(t, 'sine', hz(m) * 3, end), g = c.createGain();
      g.gain.setValueAtTime(hz(m) * 1.6, t); g.gain.exponentialRampToValueAtTime(hz(m) * 0.05, t + d * 0.5); x.connect(g); g.connect(o.frequency); o.connect(e);
      this.o(t, 'triangle', hz(m), end, 5).connect(e);
    },
    blip: function (t) { // 멀리서 깜빡이는 서버 신호음
      var p = (this.r() - 0.5) * 1.6, m = [93, 96, 98, 100][(this.r() * 4) | 0], n = 2 + ((this.r() * 3) | 0);
      for (var i = 0; i < n; i++) this.o(t + i * 0.07, 'sine', hz(m), t + i * 0.07 + 0.1).connect(this.amp(t + i * 0.07, 0.004, 0.02, 0.05, 0.02, this.L.bell, p));
    },
    pad: function (t, ns, len, s) {
      var c = this.c, a = s === 'boss' ? 0.15 : s === 'fight' ? 0.35 : 0.9, rel = s === 'title' || s === 'over' ? 3 : 1.4, end = t + len + rel * 1.3, e = c.createGain(), f = c.createBiquadFilter(), v = 0.062, os = [], self = this;
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v, t + a); e.gain.setTargetAtTime(0, t + len, rel / 4);
      f.type = 'lowpass'; f.Q.value = 1; calm(f); var b = s === 'boss' ? 1100 : s === 'fight' ? 1300 : 850;
      f.frequency.setValueAtTime(b * 0.6, t); f.frequency.linearRampToValueAtTime(b * 1.5, t + len * 0.55); f.frequency.linearRampToValueAtTime(b * 0.7, t + len + rel);
      f.connect(e); e.connect(this.L.pad); this.toss(e, end + 0.1);
      [-1, 1].forEach(function (side) {
        var p = c.createStereoPanner(); p.pan.value = side * 0.7; p.connect(f);
        ns.forEach(function (m, i) { var o = self.o(t, 'sawtooth', hz(m), end, side * (6 + i * 1.5)); o.connect(p); os.push(o); });
      });
      this.pads = this.pads.filter(function (p) { return p.end > t; }); this.pads.push({ g: e, o: os, end: end });
    },
    drum: function (t, n, v, pan, rate) {
      var b = BANK[n]; if (!b) return;
      var s = this.c.createBufferSource(), g = this.c.createGain(); s.buffer = b.v[(this.r() * b.v.length) | 0]; s.playbackRate.value = rate || 1; g.gain.value = v; s.connect(g);
      if (pan) { var p = this.c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.L.drum); this.toss(p, t + 0.1 + s.buffer.duration / (rate || 1)); } else { g.connect(this.L.drum); this.toss(g, t + 0.1 + s.buffer.duration / (rate || 1)); }
      s.start(t);
    },
    kick: function (t, v) {
      this.drum(t, '_kick', v * 0.5);
      this.pump.gain.setTargetAtTime(0.42, t, 0.008); this.pump.gain.setTargetAtTime(1, t + 0.06, 0.1);
    },
    riser: function (t, len, v) { // 넘어가기 직전 차오르는 소리
      var c = this.c, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = noiseBuf(c); s.loop = true;
      f.type = 'bandpass'; f.Q.value = 1.4; f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(4500, t + len);
      g.gain.setValueAtTime(0.0005, t); g.gain.exponentialRampToValueAtTime(v, t + len); g.gain.setTargetAtTime(0, t + len, 0.012);
      s.connect(f); f.connect(g); g.connect(this.gate); s.start(t); s.stop(t + len + 0.1);
    },
    air: function () { // 서버실 바람과 낮은 전기 울림
      var c = this.c, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain(), h = c.createOscillator(), hg = c.createGain();
      s.buffer = noiseBuf(c); s.loop = true; f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6; g.gain.value = 0.07;
      l.frequency.value = 0.07; lg.gain.value = 180; l.connect(lg); lg.connect(f.frequency); s.connect(f); f.connect(g); g.connect(this.L.air);
      h.frequency.value = 110; hg.gain.value = 0.012; h.connect(hg); hg.connect(this.L.air);
      s.start(t); l.start(t); h.start(t); this.airOn = true;
    }
  };

  // ───────── 바깥에 보이는 것 ─────────
  var PENT = [0, 3, 5, 7, 10];
  function pent(p) { // 가장 가까운 단조 5음으로
    var o = Math.floor(p / 12) * 12, r = p - o, b = 0, bd = 99;
    [0, 3, 5, 7, 10, 12].forEach(function (x) { var d = Math.abs(x - r); if (d < bd) { bd = d; b = x; } });
    return o + b;
  }
  var AHEAD = 0.4, VOICES = 36;

  function Audio(o) {
    o = o || {};
    this.muted = false; this.volume = 0.8; this.ctx = null;
    this.stats = { played: 0, dropped: 0, stolen: 0 };
    this._v = []; this._last = {}; this._next = {}; this._rate = {}; this._var = {};
    this._st = 'off'; this._I = 0.4; this._duckA = 0; this._duckT = 0; this._files = []; this._bad = {}; this._fv = 0;
    this.ready = bake(); // Promise. 다 구워지면 풀린다
    if (o.ctx) { this._off = true; this._build(o.ctx); } // 시험용: OfflineAudioContext에 그대로 그린다
  }
  Audio.prototype = {
    _build: function (c) {
      this.ctx = c; this.mx = new Mixer(c); this.mus = new Music(c, this.mx, this._off ? 1 : (Math.random() * 1e9) | 0);
      this.mx.vol.gain.value = this._gain(); this.mx.gate.gain.value = this.muted ? 0 : 1; this.mus.wantI = this._I;
    },
    _gain: function () { return Math.pow(this.volume, 1.5); }, // 귀에 고르게 느껴지는 곡선
    unlock: function () { // 여러 번 불러도 된다
      if (this._off) return;
      var self = this;
      if (!this._unlocked) {
        this._unlocked = true;
        if (AC) try { this._build(new AC({ latencyHint: 'interactive', sampleRate: SR })); } catch (e) { this.ctx = null; }
        this._timer = setInterval(function () { self._tick(); }, 40);
        if (G.document) document.addEventListener('visibilitychange', function () { self._hide(document.hidden); });
        this._unT = Date.now(); this.music(this._st, true);
      }
      if (this.ctx && this.ctx.state !== 'running' && !this._hidden) { this._unT = Date.now(); this._resume(); }
      this._files.forEach(function (f) { if (f.to && f.el.paused && !self._hidden) self._start(f); });
    },
    _resume: function () { try { var p = this.ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
    // 탭이 가려지면 소리 시계를 세운다 → 돌아와도 밀린 소리가 없다
    _hide: function (h) {
      var self = this; this._hidden = h; clearTimeout(this._hideT);
      this._files.forEach(function (f) { if (h) f.el.pause(); else if (f.to) self._start(f); });
      if (!this.ctx) return;
      if (h) { setNow(this.mx.gate.gain, 0, this.ctx.currentTime, 0.03); this._hideT = setTimeout(function () { try { self.ctx.suspend(); } catch (e) {} }, 160); }
      else { this._unT = Date.now(); this._resume(); setNow(this.mx.gate.gain, this.muted ? 0 : 1, this.ctx.currentTime, 0.08); }
    },
    _tick: function () {
      if (this.ctx && !this._hidden) this.mus.tick(AHEAD);
      if (this._files.length) this._fade();
    },

    play: function (name, o) {
      var d = D[name], b = BANK[name], c = this.ctx, st = this.stats;
      if (!c || !d || !b || !d.lv || this._hidden || this.muted) return false;
      if (!this._off && c.state !== 'running' && Date.now() - this._unT > 800) return false;
      o = o || {};
      var now = c.currentTime, t = Math.max(now, this._next[name] || 0), v = this._v, i, same = 0, oldest = null, weak = null;
      if (t - now > (d.late || 0)) { st.dropped++; return false; } // 너무 몰림
      for (i = v.length - 1; i >= 0; i--) {
        if (v[i].end <= now) { v.splice(i, 1); continue; }
        if (v[i].n === name) { same++; if (!oldest || v[i].t < oldest.t) oldest = v[i]; }
        if (!weak || v[i].p < weak.p || (v[i].p === weak.p && v[i].t < weak.t)) weak = v[i];
      }
      if (same >= d.max) { if (now - oldest.t < 0.05) { st.dropped++; return false; } this._cut(oldest, now); }
      else if (v.length >= VOICES) { if (weak.p > d.pri) { st.dropped++; return false; } this._cut(weak, now); }

      var g = b.g * (o.gain == null ? 1 : clamp(o.gain, 0, 2)) / Math.sqrt(1 + 0.3 * same), pitch = clamp(+o.pitch || 0, -24, 24);
      var tone = d.tone; // kill: 몸통은 그대로 두고 음정 있는 층만 콤보를 따라 올린다
      // 높아질수록 조금 작게 해서 콤보가 길어도 귀가 아프지 않게
      if (d.pent) { pitch = pent(Math.min(pitch, d.top || 24)); if (pitch > 0) g *= Math.pow(2, -pitch / 32); } else if (tone) pitch = 0;
      pitch += (Math.random() * 2 - 1) * (d.vr || 0);
      var k = this._var[name]; k = this._var[name] = b.v.length > 1 ? ((k == null ? 0 : k) + 1 + ((Math.random() * (b.v.length - 1)) | 0)) % b.v.length : 0; // 같은 변형이 잇달아 나오지 않게
      var s = c.createBufferSource(), e = c.createGain(), n = e, rate = Math.pow(2, pitch / 12);
      s.buffer = b.v[k]; s.playbackRate.value = rate;
      if (d.soft) { // 연사일수록 작고 부드럽게
        var dt = Math.min(0.5, t - (this._last[name] == null ? -9 : this._last[name])), a = this._rate[name] == null ? 0.33 : this._rate[name];
        a = this._rate[name] = a + (dt - a) * 0.3;
        var q = smooth(a, 0.06, 0.3); g *= 0.62 + 0.38 * q;
        var f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.5; f.frequency.value = (3800 + 4200 * q) * (0.8 + 0.4 * Math.random()); s.connect(f); f.connect(e);
      } else s.connect(e);
      e.gain.value = g;
      if (o.x) { n = c.createStereoPanner(); n.pan.value = clamp(o.x, -1, 1) * 0.75; e.connect(n); }
      n.connect(this.mx.bus[d.rv || 0]);
      s.onended = function () { n.disconnect(); };
      s.start(t);
      v.push({ n: name, p: d.pri, s: s, g: e.gain, t: t, end: t + s.buffer.duration / rate });
      this._last[name] = t; this._next[name] = t + d.gap; st.played++;
      if (d.duck) this.duck(d.duck[0], d.duck[1]);
      if (tone) this.play(tone, o);
      return true;
    },
    _cut: function (x, now) {
      x.g.cancelScheduledValues(now); x.g.setTargetAtTime(0, now, 0.008); try { x.s.stop(now + 0.05); } catch (e) {}
      this._v.splice(this._v.indexOf(x), 1); this.stats.stolen++;
    },

    music: function (state, force) {
      if (!SONG[state]) state = 'off';
      if (state === this._st && !force) return;
      this._st = state;
      if (!this._unlocked && !this._off) return; // 첫 클릭 뒤에 시작
      var src = !this._off && PG.MUSIC_FILES && PG.MUSIC_FILES[state];
      if (src && this._bad[src]) src = null;
      this._file(src || null, state);
      if (this.mus) this.mus.request(src ? 'off' : state);
    },
    intensity: function (x) { this._I = clamp(+x || 0, 0, 1); if (this.mus) this.mus.wantI = this._I; },
    duck: function (amount, sec) { // 겹치면 더 깊은 쪽, 더 긴 쪽을 따른다
      if (!this.ctx) return;
      var now = this.ctx.currentTime, a = clamp(+amount || 0, 0, 1), end = now + Math.max(0.02, +sec || 0.2), live = this._duckT > now;
      if (live && a <= this._duckA && end < this._duckT + 0.05) return;
      if (live) { a = Math.max(a, this._duckA); end = Math.max(end, this._duckT); }
      this._duckA = a; this._duckT = end;
      setNow(this.mx.duck.gain, 1 - a, now, 0.025); this.mx.duck.gain.setTargetAtTime(1, end, 0.22);
    },
    setMute: function (m) { this.muted = !!m; if (this.ctx && !this._hidden) setNow(this.mx.gate.gain, m ? 0 : 1, this.ctx.currentTime, 0.03); },
    setVolume: function (v) { this.volume = clamp(+v || 0, 0, 1); if (this.ctx) setNow(this.mx.vol.gain, this._gain(), this.ctx.currentTime, 0.04); },

    // 음원 파일 BGM. file://에서는 Web Audio로 넘기면 무음이 되므로 <audio>의 음량만 움직인다
    _file: function (src, state) {
      var self = this, hit = null, lv = PG.MUSIC_FILE_VOLUME == null ? 0.5 : PG.MUSIC_FILE_VOLUME;
      this._files.forEach(function (f) { if (f.src === src) hit = f; else f.to = 0; });
      if (!src) return;
      if (!hit) {
        var el; try { el = new G.Audio(); } catch (e) { this._bad[src] = 1; return; }
        hit = { src: src, el: el, v: 0, to: 0 }; el.loop = true; el.preload = 'auto'; el.volume = 0; this._files.push(hit);
        el.addEventListener('error', function () {
          if (G.console) console.warn('음악 파일을 열지 못해 원래 음악을 씁니다: ' + src);
          self._bad[src] = 1; self._files = self._files.filter(function (f) { return f !== hit; }); self.music(self._st, true);
        });
        el.src = src;
      }
      hit.to = clamp(lv, 0, 1) * (state === 'cards' ? 0.45 : 1);
      if (!this._hidden) this._start(hit);
    },
    _start: function (f) { try { var p = f.el.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
    _fade: function () {
      var self = this, dk = this.mx ? this.mx.duck.gain.value : 1;
      this._fv += ((this.muted ? 0 : this._gain()) - this._fv) * 0.4;
      this._files.forEach(function (f) {
        f.v += (f.to - f.v) * 0.09; if (!f.to && f.v < 0.004) { f.v = 0; if (!f.el.paused) f.el.pause(); }
        f.el.volume = clamp(f.v * self._fv * dk, 0, 1);
      });
    }
  };
  // 콤보 수 → kill·hit·combo에 넣을 반음. 단조 5음을 타고 두 옥타브까지 오른 뒤 위에서 맴돈다
  Audio.comboPitch = function (n) {
    var i = Math.max(0, (n | 0) - 1); if (i > 10) i = 7 + ((i - 11) % 4);
    return PENT[i % 5] + 12 * Math.floor(i / 5);
  };
  // 무기 사건 → 소리. 다뤘으면 true (main.js의 sfx가 먼저 물어본다)
  Audio.arm = function (A, ev, x) {
    var evo = String(ev.id).indexOf('evo_') === 0, q;
    switch (ev.t) {
      case 'railCharge': A.play('wCharge', { x: x, pitch: evo ? 4 : 0 }); return true;
      case 'rail': if (Math.abs(ev.x) > 200 || Math.abs(ev.y) > 200) { A.play('wRail', { x: x, gain: 0.45, pitch: 5 }); return true; } A.play('wRail', { x: x * 0.5, pitch: evo ? 3 : 0 }); if (evo) A.play('wShatter', { x: x, gain: 0.8, pitch: 3 }); return true;
      case 'laserOn': A.play('wTick', { x: x, gain: 0.8, pitch: 7 }); return true;
      case 'laserTick': q = ev.id === 'evo_arc_laser'; A.play('wLaser', { x: x * 0.5, gain: 0.7 + 0.5 * ev.heat, pitch: ev.heat * 12 + (q ? 5 : 0) }); return true; // 달아오를수록 높아진다
      case 'laserOff': return true;
      case 'plasma': A.play('wPlasma', { x: x }); return true;
      case 'zap': if (ev.id === 'evo_arc_laser') A.play('wTick', { x: x }); else A.play('wZap', { x: x }); return true;
      case 'missile': A.play('wMissile', { x: x, gain: ev.kid ? 0.5 : 1, pitch: ev.mode === 'swarm' ? 6 : ev.kid ? 8 : 0 }); return true;
      case 'missileHit': A.play('wBurst', { x: x, gain: ev.kid ? 0.5 : 0.9, pitch: ev.kid ? 5 : 0 }); if (ev.mode === 'swarm') A.play('wPlasma', { x: x, gain: 0.4, pitch: 7 }); return true;
      case 'missileEnd': case 'fieldEnd': case 'thaw': return true;
      case 'frost': A.play('wCryo', { x: x }); return true;
      case 'freeze': A.play('wFreeze', { x: x }); return true;
      case 'shatter': case 'frostBurst': A.play('wShatter', { x: x, gain: ev.t === 'shatter' ? 1 : 0.6 }); return true;
      case 'empShell': A.play('wEmpShell', { x: x, pitch: ev.evo ? -4 : 0 }); return true;
      case 'field': if (ev.kind !== 'burn') A.play(ev.kind === 'storm' ? 'wStorm' : 'wEmp', { x: x }); return true;
      case 'stormTick': A.play('wTick', { x: x, pitch: -3 }); return true;
      case 'shieldBreak': A.play('wShield', { x: x }); return true;
      case 'evolve': A.play('wEvolve'); return true;
      case 'armUp': A.play('ocReady', { pitch: (ev.lv - 1) * 4 }); return true;
      case 'blast': if (ev.kind === 'shard' || ev.kind === 'missile') return true; if (ev.kind === 'zap') { A.play('wTick', { x: x, gain: 1.6, pitch: -5 }); return true; } return false;
      case 'hit': return !ev.crit && /^(laser|frost|burn|zap|empfield)$/.test(ev.kind || ''); // 잇달아 들어오는 피해는 무기 소리로 충분하다
    }
    return false;
  };
  Audio.names = Object.keys(D).filter(function (n) { return n[0] !== '_'; });
  Audio._t = { D: D, BANK: BANK, bake: bake, ms: function () { return BAKE_MS; }, Mixer: Mixer, Music: Music, AHEAD: AHEAD }; // 시험용

  PG.Audio = Audio;
})(globalThis.PG = globalThis.PG || {});
