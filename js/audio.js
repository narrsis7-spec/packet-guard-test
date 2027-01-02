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
  function setNow(p, v, t, tau) {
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
  var PLATE = [1, 1.58, 2.24, 2.92, 3.46, 4.51, 5.4, 6.7]; // 판의 배음 비율(정수배가 아니라 음정이 또렷하지 않다)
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
    // 쇳덩이 울림: 두꺼운 판의 어긋난 배음들이 저마다 다르게 잦아든다. f 가장 낮은 울림, d 그 길이, n 배음 수. 높은 배음일수록 짧아 맑은 종이 아니라 둔한 쇠가 된다
    metal: function (t, f, d, g, n, p) {
      for (var i = 0; i < (n || 6); i++) this.tone(t, { f: f * PLATE[i] * this.rr(0.985, 1.015), a: 0.0008, d: d * Math.pow(0.7, i), g: g * Math.pow(0.8, i) * (i % 2 ? 0.8 : 1), p: (p || 0) + this.rr(-0.25, 0.25) });
      this.noise(t, { bp: [f * 5, f * 3, 0.03, 1.2], d: 0.022, g: g * 1.1 });
    },
    // 쇠가 찢기고 우그러짐: 거친 알갱이가 이어지는 잡음을 낮은 울림통에 넣는다
    crunch: function (t, d, f, g) {
      var n = Math.max(4, Math.round(d / 0.016)), i, u; for (i = 0; i < n; i++) { u = i / n; this.noise(t + d * u + this.rr(0, 0.008), { bp: [f * this.rr(0.6, 1.9) * (1 - u * 0.45), 0, 0, this.rr(1.5, 4)], d: this.rr(0.012, 0.04), dr: 3, g: g * this.rr(0.35, 1) * (1 - u * 0.75), p: this.rr(-0.5, 0.5) }); }
      this.tone(t, { w: 'sawtooth', f: f * 0.24, f2: f * 0.13, d: d, bp: [f * 0.8, f * 0.35, d, 2.5], dr: 5, g: g * 0.5 });
    },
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
  // br 높은 쪽을 밝게 하는 정도(기본 1.1, 무거운 소리는 낮게), low 함께 울리는 저음 [이름, 크기] — 저음은 따로 한 줄로만 낸다(아래 _sub)
  // gap 최소 간격, late 몰렸을 때 뒤로 미룰 수 있는 최대 시간, max 동시 발음, pri 우선순위, var 음높이 흔들림(반음)
  var D = {
    shot: { n: 6, d: 0.24, lv: -25, dr: 1.8, br: 0.9, rv: 0, gap: 0.035, late: 0, max: 5, pri: 2, vr: 0.7, soft: 1, low: ['_thump', 0.55], f: function (k, t) { // 기관포: 약실이 때리고 노리쇠가 물린다
      var q = k.rr(0.92, 1.08);
      k.noise(t, { hp: 1900 * q, d: 0.012, g: 1 });
      k.noise(t, { lp: [4200 * q, 380, 0.06, 0.9], d: 0.09, dr: 2.5, g: 0.95 });
      k.tone(t, { f: 210 * q, f2: 62, ft: 0.04, d: 0.11, dr: 1.6, g: 0.75 });
      k.metal(t + 0.034, 620 * q, 0.08, 0.3, 5);
    } },
    shotDrone: { n: 5, d: 0.12, lv: -31, br: 0.4, rv: 0, gap: 0.04, late: 0, max: 3, pri: 1, vr: 0.8, soft: 1, f: function (k, t) {
      var q = k.rr(0.93, 1.07);
      k.noise(t, { bp: [1700 * q, 700, 0.03, 1], d: 0.035, g: 0.7 });
      k.tone(t, { f: 310 * q, f2: 130, ft: 0.03, d: 0.06, g: 0.8 });
      k.metal(t + 0.018, 620 * q, 0.035, 0.12, 3);
    } },
    shotRail: { n: 5, d: 0.42, lv: -22, dr: 2, br: 0.9, rv: 1, gap: 0.05, late: 0, max: 4, pri: 3, vr: 0.5, soft: 1, low: ['_thump', 0.8], f: function (k, t) {
      var q = k.rr(0.94, 1.06);
      k.noise(t, { hp: 2100, d: 0.018, g: 1 });
      k.noise(t, { lp: [3600 * q, 200, 0.1, 1], d: 0.17, dr: 3, g: 0.8 });
      k.tone(t, { f: 190 * q, f2: 44, ft: 0.07, d: 0.2, g: 0.8 });
      k.metal(t + 0.012, 390 * q, 0.26, 0.34, 7);
    } },
    hit: { n: 5, d: 0.12, lv: -27.5, dr: 1.4, br: 0.9, rv: 0, gap: 0.03, late: 0.03, max: 4, pri: 1, vr: 1.4, f: function (k, t) { // 쇠에 박히는 둔한 소리
      var q = k.rr(0.86, 1.14);
      k.noise(t, { bp: [2600 * q, 1200, 0.03, 0.7], d: 0.035, g: 1.5 });
      k.tone(t, { f: 240 * q, f2: 115, ft: 0.03, d: 0.05, g: 0.5 });
      k.metal(t, 710 * q, 0.06, 0.45, 5);
    } },
    crit: { n: 4, d: 0.5, lv: -19.5, dr: 2, br: 0.8, rv: 1, gap: 0.05, late: 0.05, max: 3, pri: 4, vr: 0.7, low: ['_thump', 0.9], f: function (k, t) { // 장갑이 뚫린다
      var q = k.rr(0.93, 1.07);
      k.noise(t, { hp: 1700, d: 0.02, g: 1 });
      k.crunch(t, 0.09, 2100 * q, 1.3);
      k.tone(t, { f: 200, f2: 52, ft: 0.07, d: 0.17, g: 0.75 });
      k.metal(t + 0.004, 352 * q, 0.36, 0.42, 8);
    } },
    armor: { n: 4, d: 0.3, lv: -25, dr: 1.3, br: 0.9, rv: 1, gap: 0.05, late: 0.03, max: 3, pri: 2, vr: 1.2, f: function (k, t) { // 두꺼운 판에 튕김
      var q = k.rr(0.9, 1.1);
      k.noise(t, { hp: 2400, d: 0.012, g: 0.8 });
      k.metal(t, 455 * q, 0.22, 0.5, 7);
      k.tone(t, { f: 165, f2: 82, d: 0.08, g: 0.5 });
    } },
    kill: { n: 6, d: 0.42, lv: -20.5, dr: 2.2, br: 0.8, rv: 1, gap: 0.038, late: 0.16, max: 6, pri: 3, vr: 1.2, tone: '_kill', low: ['_thump', 1], f: function (k, t) { // 껍데기가 우그러지며 터지고 조각이 떨어진다
      var q = k.rr(0.88, 1.12);
      k.noise(t, { hp: 2200, d: 0.016, g: 0.9 });
      k.crunch(t, 0.15, 1900 * q, 1.5);
      k.noise(t, { lp: [2600 * q, 220, 0.12, 0.8], d: 0.17, dr: 2.5, g: 0.75 });
      k.tone(t, { f: 185 * q, f2: 46, ft: 0.08, d: 0.18, g: 0.8 });
      for (var i = 0; i < 4; i++) k.metal(t + 0.07 + k.r() * 0.2, k.rr(620, 1500), 0.07, 0.24, 4, k.rr(-0.6, 0.6));
    } },
    _kill: { n: 3, d: 0.4, lv: -31, br: 0.2, rv: 1, gap: 0.038, late: 0.16, max: 4, pri: 2, vr: 0, pent: 1, f: function (k, t) { // 연속 처치를 따라 오르는 음. 종 대신 짧게 두드린 쇠막대로 한 옥타브 낮게
      k.tone(t, { w: 'triangle', f: 220, d: 0.24, a: 0.002, g: 0.8 });
      k.tone(t, { f: 440, d: 0.2, g: 0.45, p: k.rr(-0.4, 0.4) });
      k.tone(t, { f: 220 * 2.76, d: 0.09, g: 0.3 }); k.tone(t, { f: 220 * 5.4, d: 0.04, g: 0.16 });
    } },
    // ── 저음: 귀보다 몸으로 느끼는 40~90Hz. 몇 개가 겹쳐도 한 번에 하나만 울려, 화면이 붐벼도 저음이 쌓여 찌그러지지 않는다 ──
    _thump: { n: 2, d: 0.26, amp: 0.34, br: 0, sub: 1, vr: 0.8, f: function (k, t) { k.tone(t, { f: 118, f2: 47, ft: 0.05, a: 0.002, d: 0.24, g: 1 }); k.tone(t, { w: 'triangle', f: 236, f2: 96, ft: 0.05, a: 0.002, d: 0.09, g: 0.25 }); } },
    _sub: { n: 1, d: 0.95, amp: 0.62, dr: 1.6, br: 0, sub: 2, vr: 0.5, f: function (k, t) { k.tone(t, { f: 125, f2: 38, ft: 0.13, a: 0.002, h: 0.05, d: 0.85, g: 1 }); k.tone(t, { w: 'triangle', f: 250, f2: 76, ft: 0.13, a: 0.002, d: 0.3, g: 0.3 }); } }, // 배음을 조금 섞어 작은 스피커에서도 들리게
    _quake: { n: 1, d: 2.2, amp: 0.72, dr: 1.8, br: 0, sub: 3, vr: 0, f: function (k, t) { k.tone(t, { f: 110, f2: 31, ft: 0.4, a: 0.003, h: 0.25, d: 1.9, g: 1 }); k.tone(t, { w: 'triangle', f: 220, f2: 62, ft: 0.4, a: 0.003, h: 0.1, d: 0.9, g: 0.3 }); k.noise(t, { a: 0.05, lp: [140, 50, 1.6, 1], d: 1.9, g: 0.9 }); } },
    // ── 무거운 것이 부서지고 구르는 소리 ──
    wreck: { n: 3, d: 1.3, lv: -17, dr: 2.2, br: 0.7, rv: 2, gap: 0.12, late: 0.05, max: 2, pri: 6, vr: 1, low: ['_sub', 0.8], f: function (k, t) { // 큰 몸이 찢겨 주저앉는다
      k.noise(t, { hp: 1500, d: 0.02, g: 0.7 }); k.crunch(t, 0.42, 1300, 1.2); k.crunch(t + 0.1, 0.5, 620, 0.9); k.noise(t, { lp: [2400, 130, 0.3, 0.9], d: 0.4, dr: 2.5, g: 0.8 });
      k.metal(t + 0.03, 128, 0.75, 0.42, 8); k.metal(t + 0.26, 176, 0.5, 0.26, 6, 0.4); k.metal(t + 0.47, 214, 0.36, 0.2, 5, -0.4);
    } },
    clank: { n: 5, d: 0.42, lv: -27, dr: 1.3, br: 0.7, rv: 1, gap: 0.07, late: 0, max: 3, pri: 1, vr: 2, f: function (k, t, i) { // 파편이 바닥을 때림
      var f = [230, 290, 365, 450, 560][i] * k.rr(0.95, 1.05); k.tone(t, { f: 130, f2: 62, ft: 0.03, d: 0.08, g: 0.6 }); k.noise(t, { lp: [1700, 300, 0.05, 0.8], d: 0.06, g: 0.9 }); k.metal(t, f, 0.28, 0.5, 8); k.metal(t + k.rr(0.06, 0.1), f * 1.12, 0.12, 0.14, 4);
    } },
    casing: { n: 4, d: 0.34, lv: -31, br: 0.3, rv: 1, gap: 0.09, late: 0, max: 2, pri: 1, vr: 1.5, f: function (k, t) { // 큰 탄피가 튀며 구른다
      for (var i = 0, u = 0; i < 4; i++) { k.metal(t + u, k.rr(560, 690), 0.09, 0.4 * Math.pow(0.62, i), 4); u += 0.085 * Math.pow(0.72, i); }
    } },
    // ── 무기: 음색과 리듬을 저마다 다르게 해 눈을 감아도 어느 무기인지 안다 ──
    wCharge: { n: 1, d: 0.42, lv: -27, rv: 1, gap: 0.1, late: 0, max: 2, pri: 3, vr: 0, f: function (k, t) { // 레일건: 모이는 소리
      k.noise(t, { hp: 2600, d: 0.012, g: 0.35 }); k.tone(t, { w: 'sawtooth', f: 180, f2: 2300, ft: 0.34, a: 0.05, h: 0.27, d: 0.04, lp: [900, 6000, 0.33, 4], g: 0.4 }); k.tone(t, { f: 360, f2: 4600, ft: 0.34, a: 0.12, h: 0.2, d: 0.04, g: 0.25 });
    } },
    wRail: { n: 2, d: 1.1, lv: -14, dr: 2.6, br: 0.4, rv: 2, gap: 0.07, late: 0, max: 2, pri: 6, vr: 0.3, duck: [0.25, 0.25], low: ['_sub', 1], f: function (k, t) { // 포신이 통째로 울리는 한 방
      k.noise(t, { hp: 2000, d: 0.03, g: 1 }); k.noise(t, { lp: [6000, 160, 0.2, 0.9], d: 0.34, dr: 3.5, g: 1 }); k.tone(t, { w: 'sawtooth', f: 2400, f2: 70, ft: 0.06, d: 0.16, lp: [5200, 500, 0.12, 1.2], dr: 3, g: 0.45 }); k.boom(t, 150, 34, 0.5, 1.1);
      k.metal(t + 0.01, 156, 0.85, 0.34, 8); k.crunch(t + 0.02, 0.16, 1100, 0.45); k.metal(t + 0.42, 298, 0.16, 0.2, 5, 0.3);
    } },
    wLaser: { n: 2, d: 0.52, lv: -30, dr: 1.2, rv: 0, gap: 0.17, late: 0.02, max: 4, pri: 2, vr: 0, f: function (k, t) { // 끊기지 않게 겹쳐 잇는 웅웅거림
      [-7, 7].forEach(function (q) { k.tone(t, { w: 'sawtooth', f: 146.8, det: q, a: 0.045, h: 0.19, d: 0.24, bp: [900, 0, 0, 2.2], g: 0.5, p: q * 0.05 }); }); k.tone(t, { w: 'square', f: 73.4, a: 0.045, h: 0.19, d: 0.24, lp: 500, g: 0.3 }); k.noise(t, { a: 0.03, h: 0.2, bp: [5200, 0, 0, 6], d: 0.22, g: 0.3 });
    } },
    wPlasma: { n: 3, d: 0.6, lv: -17, dr: 2, rv: 1, gap: 0.08, late: 0, max: 2, pri: 5, vr: 0.5, low: ['_thump', 1.2], f: function (k, t) { // 물컹하게 터지고 방울이 튄다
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
    wBurst: { n: 3, d: 0.7, lv: -19, dr: 2.6, br: 0.7, rv: 1, gap: 0.05, late: 0.08, max: 3, pri: 4, vr: 1.2, low: ['_thump', 1.3], f: function (k, t) { // 미사일 폭발: 짧고 마른 쿵
      k.noise(t, { hp: 1300, d: 0.018, g: 0.7 }); k.noise(t, { lp: [2900, 170, 0.18, 0.9], d: 0.32, dr: 2.4, g: 1 }); k.boom(t, 170, 42, 0.32, 1.1); k.crunch(t + 0.03, 0.2, 1200, 0.9);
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
    wEmp: { n: 2, d: 1.1, lv: -16, dr: 1.8, rv: 2, gap: 0.12, late: 0, max: 2, pri: 6, vr: 0.2, duck: [0.25, 0.3], low: ['_sub', 0.8], f: function (k, t) { // 전원이 뚝 떨어진다
      [-8, 8].forEach(function (q) { k.tone(t, { w: 'sawtooth', f: 1400, f2: 38, ft: 0.62, det: q, d: 0.7, lp: [5200, 180, 0.6, 5], g: 0.45, p: q * 0.06 }); }); k.boom(t, 120, 30, 0.8, 1.1);
      for (var i = 0; i < 10; i++) k.tone(t + i * 0.055, { w: 'square', f: 1760 * Math.pow(0.8, i), h: 0.014, d: 0.012, lp: 5000, g: 0.26 * (1 - i * 0.07), p: i % 2 ? 0.6 : -0.6 });
    } },
    wStorm: { n: 1, d: 1.7, lv: -15.5, dr: 2.4, rv: 2, gap: 0.3, late: 0, max: 1, pri: 6, vr: 0.3, duck: [0.25, 0.4], low: ['_quake', 0.8], f: function (k, t) { // 천둥
      k.noise(t, { hp: 1800, d: 0.06, g: 1 }); for (var i = 0; i < 7; i++) k.noise(t + 0.03 + i * 0.035 * k.rr(0.7, 1.3), { bp: [k.rr(900, 3600), 0, 0, 1.5], d: 0.04, g: 0.7 }); k.wide(t + 0.08, { a: 0.06, lp: [900, 90, 1.2, 1], d: 1.4, dr: 2, g: 0.9 }); k.boom(t + 0.05, 80, 28, 1.1, 0.9);
    } },
    wTick: { n: 4, d: 0.2, lv: -26, dr: 2, rv: 1, gap: 0.07, late: 0.03, max: 3, pri: 2, vr: 1.5, f: function (k, t) { // 짧은 방전
      for (var i = 0; i < 4; i++) k.noise(t + k.r() * 0.09, { bp: [k.rr(2200, 6500), 0, 0, 2], d: k.rr(0.008, 0.025), g: k.rr(0.5, 1), p: k.rr(-0.6, 0.6) }); k.tone(t, { w: 'sawtooth', f: 220, d: 0.09, bp: 1800, dr: 4, g: 0.4 });
    } },
    wFrostRail: { n: 2, d: .55, lv: -22, dr: 1.5, rv: 1, gap: .1, late: 0, max: 2, pri: 4, vr: .4, f: function (k, t) { k.boom(t, 140, 45, .3, .6); k.noise(t, { hp: 3600, d: .08, g: .6 }); k.fm(t+.04, { f: 2400, m: 1.4, i: 1, id: .05, d: .3, g: .3 }); } },
    wArcLaser: { n: 2, d: .3, lv: -27, dr: 1.4, rv: 1, gap: .12, late: 0, max: 2, pri: 3, vr: .4, f: function (k, t) { k.tone(t, { w: 'sawtooth', f: 440, f2: 1300, ft: .12, d: .16, g: .4 }); k.noise(t+.03, { bp: [4200, 0, 0, 3], d: .05, g: .35 }); } },
    wSwarm: { n: 2, d: .4, lv: -27, dr: 1.5, rv: 1, gap: .1, late: 0, max: 2, pri: 3, vr: .5, f: function (k, t) { k.noise(t, { bp: [800, 2400, .2, 2], d: .24, g: .5 }); k.tone(t, { f: 480, f2: 960, ft: .12, d: .18, g: .35 }); } },
    wMine: { n: 2, d: 0.35, lv: -24, dr: 1.4, rv: 1, gap: 0.08, late: 0, max: 2, pri: 3, vr: 0.4, f: function (k, t) { k.tone(t, { w: 'triangle', f: 640, f2: 280, ft: .08, d: .16, g: .6 }); k.metal(t, 260, .3, .18, 4); } },
    wDisc: { n: 2, d: 0.3, lv: -24, dr: 1.2, rv: 1, gap: 0.08, late: 0, max: 2, pri: 3, vr: 0.4, f: function (k, t) { k.noise(t, { hp: 2400, d: .08, g: .45 }); k.metal(t, 780, .4, .22, 5); } },
    wGatling: { n: 3, d: 0.18, lv: -27, dr: 1.2, rv: 0, gap: 0.06, late: 0, max: 2, pri: 2, vr: 0.4, f: function (k, t) { k.noise(t, { hp: 1100, d: .025, g: .5 }); k.tone(t, { f: 180, f2: 70, d: .07, g: .45 }); } },
    wShield: { n: 2, d: 0.6, lv: -21, dr: 1.3, rv: 2, gap: 0.08, late: 0.06, max: 2, pri: 5, vr: 0.5, f: function (k, t) { // 보호막이 깨짐
      k.tone(t, { w: 'triangle', f: 1480, f2: 370, ft: 0.16, d: 0.24, g: 0.7 }); k.noise(t, { bp: [4200, 1200, 0.2, 1.5], d: 0.2, g: 0.7 }); k.fm(t, { f: 740, m: 2.41, i: 2, id: 0.1, d: 0.4, g: 0.35 }); k.bits(t + 0.04, 8, 0.3, 1200, 3800, 0.2, 0.05);
    } },
    wEvolve: { n: 1, d: 2.0, lv: -15, dr: 1.6, rv: 2, gap: 0.4, late: 0, max: 1, pri: 8, vr: 0, duck: [0.4, 0.7], f: function (k, t) { // 둘이 하나로
      k.noise(t, { hp: 1600, d: 0.02, g: 0.4 }); k.boom(t, 200, 70, 0.16, 0.6); k.tone(t, { w: 'sawtooth', f: 110, f2: 880, ft: 0.42, a: 0.05, h: 0.34, d: 0.06, lp: [500, 6000, 0.42, 3], g: 0.4, p: -0.5 }); k.tone(t, { w: 'sawtooth', f: 1760, f2: 880, ft: 0.42, a: 0.05, h: 0.34, d: 0.06, lp: [500, 6000, 0.42, 3], g: 0.25, p: 0.5 });
      k.noise(t + 0.45, { hp: 1400, d: 0.05, g: 0.8 }); k.boom(t + 0.45, 180, 34, 0.8, 1.2); [57, 64, 69, 76, 81].forEach(function (m, i) { k.tone(t + 0.45, { w: 'sawtooth', f: hz(m), det: i * 4 - 8, a: 0.01, h: 0.2, d: 0.9, lp: [5200, 700, 0.9, 1.2], g: 0.24, p: (i - 2) * 0.35 }); k.bell(t + 0.5 + i * 0.06, m + 12, 0.7, 0.12, (2 - i) * 0.3); });
    } },
    split: { n: 4, d: 0.3, lv: -23.5, dr: 1.7, br: 0.9, rv: 1, gap: 0.06, late: 0.08, max: 3, pri: 3, vr: 1, f: function (k, t) { // 껍데기가 쪼개진다
      k.crunch(t, 0.14, 2000, 1.2); k.tone(t, { f: 170, f2: 60, d: 0.14, g: 0.9 });
      for (var i = 0; i < 3; i++) k.metal(t + 0.03 + i * 0.045, k.rr(430, 700), 0.06, 0.2, 4, (i - 1) * 0.6);
    } },
    bounce: { n: 4, d: 0.22, lv: -28, br: 0.4, rv: 1, gap: 0.045, late: 0.03, max: 3, pri: 1, vr: 1.8, f: function (k, t) { // 도탄
      k.noise(t, { bp: 2300, d: 0.01, g: 0.5 }); k.metal(t, k.rr(480, 620), 0.13, 0.45, 5);
      k.noise(t + 0.008, { bp: [2600, 1100, 0.14, 7], a: 0.004, d: 0.13, g: 0.5 });
      k.tone(t, { f: 190, f2: 105, d: 0.05, g: 0.5 });
    } },
    emp: { n: 4, d: 0.5, lv: -20, dr: 1.8, rv: 1, gap: 0.09, late: 0.04, max: 2, pri: 4, vr: 0.8, f: function (k, t) {
      k.noise(t, { hp: 2200, d: 0.02, g: 0.7 });
      k.tone(t, { w: 'sawtooth', f: 2400, f2: 260, ft: 0.14, d: 0.2, bp: [2600, 500, 0.16, 1.5], g: 0.5 });
      for (var i = 0; i < 16; i++) { var u = Math.pow(k.r(), 1.4); k.noise(t + u * 0.34, { bp: [k.rr(1300, 5200), 0, 0, 2.5], d: k.rr(0.008, 0.035), g: k.rr(0.4, 1.1) * (1 - u * 0.8), p: k.rr(-0.9, 0.9) }); }
      k.tone(t, { w: 'sawtooth', f: 98, f2: 55, d: 0.32, lp: 900, dr: 3, g: 0.2 });
      k.tone(t, { f: 160, f2: 48, ft: 0.1, d: 0.2, g: 0.5 });
    } },
    pulse: { n: 3, d: 0.85, lv: -17, dr: 1.6, br: 0.3, rv: 2, gap: 0.12, late: 0, max: 2, pri: 5, vr: 0.4, duck: [0.2, 0.2], low: ['_sub', 0.8], f: function (k, t) { // 유압 해머가 공기를 민다
      k.noise(t, { hp: 1500, d: 0.012, g: 0.35 });
      k.boom(t, 140, 36, 0.6, 1);
      k.wide(t, { a: 0.02, lp: [2600, 130, 0.5, 1], d: 0.6, g: 0.75 });
      k.metal(t, 118, 0.5, 0.26, 6);
    } },
    blast: { n: 4, d: 1.2, lv: -14.5, dr: 2.8, br: 0.7, rv: 2, gap: 0.06, late: 0.08, max: 3, pri: 6, vr: 1, duck: [0.35, 0.25], low: ['_sub', 1], f: function (k, t) {
      k.noise(t, { hp: 1300, d: 0.02, g: 0.8 });
      k.wide(t, { lp: [5200, 130, 0.4, 0.8], d: 0.75, g: 0.85 });
      k.noise(t, { bp: [480, 130, 0.22, 0.8], d: 0.3, dr: 3, g: 0.7 });
      k.boom(t, 155, 34, 0.65, 1.1); k.crunch(t + 0.05, 0.36, 1100, 0.9);
      for (var i = 0; i < 5; i++) k.metal(t + 0.16 + k.r() * 0.5, k.rr(240, 620), 0.1, 0.1, 4, k.rr(-0.8, 0.8));
    } },
    ping: { n: 3, d: 0.26, lv: -27, rv: 1, gap: 0.07, late: 0.05, max: 3, pri: 2, vr: 0.5, f: function (k, t) {
      k.tone(t, { f: 740, f2: 590, d: 0.17, a: 0.003, g: 0.7 });
      k.tone(t, { w: 'square', f: 370, f2: 290, d: 0.08, lp: 1100, g: 0.3 });
      k.tone(t + 0.07, { f: 740, f2: 560, d: 0.13, g: 0.2 });
      k.noise(t, { bp: 1800, d: 0.012, g: 0.4 });
    } },
    coreHit: { n: 4, d: 0.9, lv: -14, dr: 2.6, br: 0.7, rv: 1, gap: 0.09, late: 0, max: 2, pri: 8, vr: 0.4, duck: [0.3, 0.22], low: ['_sub', 1], f: function (k, t) { // 선체를 들이받는 충격과 뒤틀리는 골조
      k.noise(t, { hp: 1400, d: 0.016, g: 0.6 });
      k.noise(t, { lp: [3000, 190, 0.18, 1], d: 0.28, dr: 3, g: 0.9 });
      k.boom(t, 140, 35, 0.45, 1.1); k.metal(t, 131, 0.6, 0.5, 8); k.crunch(t + 0.03, 0.24, 1000, 1.1);
      k.tone(t + 0.1, { w: 'sawtooth', f: 92, f2: 71, a: 0.05, h: 0.08, d: 0.45, bp: [420, 260, 0.5, 5], dr: 4, g: 0.35 });
    } },
    block: { n: 3, d: 0.55, lv: -21, dr: 1.4, br: 0.7, rv: 2, gap: 0.07, late: 0.04, max: 3, pri: 4, vr: 0.8, low: ['_thump', 0.8], f: function (k, t) { // 방화벽 철판이 받아 낸다
      k.noise(t, { lp: [2200, 400, 0.08, 1], d: 0.09, g: 0.7 });
      k.metal(t, 262, 0.42, 0.55, 8);
      k.tone(t, { f: 150, f2: 68, d: 0.16, g: 0.9 });
    } },
    heal: { n: 1, d: 0.75, lv: -23, rv: 2, gap: 0.2, late: 0, max: 2, pri: 4, vr: 0, f: function (k, t) {
      [69, 72, 76, 81].forEach(function (m, i) { k.tone(t + i * 0.06, { w: 'triangle', f: hz(m), a: 0.008, d: 0.36, g: 0.5, p: (i - 1.5) * 0.3 }); k.tone(t + i * 0.06, { f: hz(m + 12), a: 0.01, d: 0.3, g: 0.12 }); });
      k.wide(t, { a: 0.12, bp: [2400, 5000, 0.4, 0.8], d: 0.4, g: 0.05 });
    } },
    ocRapid: { n: 1, d: 0.85, lv: -16.5, dr: 1.8, rv: 1, gap: 0.2, max: 1, pri: 7, vr: 0, duck: [0.2, 0.25], low: ['_thump', 1], f: function (k, t) {
      [-10, 10].forEach(function (d) { k.tone(t, { w: 'sawtooth', f: 110, f2: 440, ft: 0.28, det: d, a: 0.005, h: 0.26, d: 0.25, lp: [700, 5200, 0.3, 3], g: 0.42, p: d * 0.05 }); });
      for (var i = 0, u = 0; i < 9; i++) { k.noise(t + u, { bp: 2600, d: 0.018, g: 0.5 }); u += 0.055 * Math.pow(0.84, i); }
      k.noise(t + 0.3, { hp: 1800, d: 0.05, g: 0.6 });
      k.boom(t + 0.3, 210, 44, 0.32, 1.1); k.boom(t, 140, 55, 0.16, 0.7);
      k.bell(t + 0.3, 81, 0.35, 0.22, 0);
    } },
    ocFirewall: { n: 1, d: 1.35, lv: -15.5, dr: 1.8, rv: 2, gap: 0.2, max: 1, pri: 7, vr: 0, duck: [0.3, 0.4], low: ['_sub', 0.7], f: function (k, t) {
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
    ocReady: { n: 1, d: 0.5, lv: -24, br: 0.3, rv: 1, gap: 0.12, late: 0.1, max: 2, pri: 4, vr: 0, f: function (k, t) { // 계전기가 물리고 낮은 두 음
      k.noise(t, { bp: 1500, d: 0.012, g: 0.7 }); k.metal(t, 340, 0.06, 0.35, 4); k.tone(t, { f: 160, f2: 90, d: 0.06, g: 0.7 });
      k.tone(t + 0.07, { w: 'triangle', f: hz(57), d: 0.14, g: 0.45 }); k.tone(t + 0.15, { w: 'triangle', f: hz(64), d: 0.3, g: 0.5 });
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
    wave: { n: 1, d: 1.7, lv: -16, dr: 1.8, rv: 2, gap: 0.5, late: 0, max: 1, pri: 7, vr: 0, duck: [0.3, 0.7], low: ['_sub', 0.7], f: function (k, t) {
      k.noise(t, { hp: 1500, d: 0.02, g: 0.4 });
      k.boom(t, 150, 38, 0.8, 1);
      k.braam(t, 45, 0.9, 0.42, 0.04);
      k.tone(t + 0.02, { w: 'sawtooth', f: hz(52), a: 0.06, h: 0.25, d: 0.9, lp: [500, 1800, 0.3, 1.5], g: 0.28 });
      k.wide(t, { a: 0.3, bp: [500, 3000, 0.6, 1], d: 0.6, g: 0.16 });
      k.bell(t + 0.3, 76, 0.5, 0.14, -0.3); k.bell(t + 0.42, 81, 0.8, 0.14, 0.3);
    } },
    bossWarn: { n: 1, d: 2.6, lv: -13.5, dr: 2.2, rv: 2, gap: 1, late: 0, max: 1, pri: 10, vr: 0, duck: [0.55, 1.9], low: ['_quake', 0.7], f: function (k, t) {
      [0, 1.0].forEach(function (u, i) {
        k.noise(t + u, { hp: 1200, d: 0.03, g: 0.5 });
        k.boom(t + u, 140, 32, 0.8, 1.1);
        k.braam(t + u, i ? 34 : 33, i ? 1.2 : 0.8, 0.6, 0.02);
        [-7, 7].forEach(function (d) { k.tone(t + u, { w: 'sawtooth', f: 330, f2: 466, ft: 0.4, det: d, a: 0.12, h: 0.25, d: 0.5, bp: [700, 1300, 0.45, 1.2], g: 0.34, p: d * 0.09 }); });
      });
    } },
    bossPhase: { n: 1, d: 1.7, lv: -13.5, dr: 2.6, rv: 2, gap: 0.5, late: 0, max: 1, pri: 10, vr: 0, duck: [0.5, 1], low: ['_quake', 0.8], f: function (k, t) {
      for (var i = 0; i < 9; i++) k.tone(t + i * 0.028, { w: 'square', f: k.rr(200, 1500), d: 0.03, h: 0.012, lp: 3200, g: 0.4, p: k.rr(-0.8, 0.8) });
      k.noise(t + 0.24, { hp: 1000, d: 0.04, g: 0.8 });
      k.boom(t + 0.24, 180, 30, 0.9, 1.2);
      k.braam(t + 0.24, 34, 1.0, 0.65, 0.01);
      k.wide(t + 0.24, { lp: [4200, 200, 0.7, 0.9], d: 0.8, g: 0.4 });
      k.tone(t + 0.24, { w: 'sawtooth', f: 155, f2: 62, ft: 0.6, d: 0.8, bp: [900, 350, 0.6, 2.5], dr: 4, g: 0.6 });
    } },
    bossDie: { n: 1, d: 4.0, lv: -11.5, dr: 2.4, rv: 2, gap: 1, late: 0, max: 1, pri: 11, vr: 0, duck: [0.75, 2.4], low: ['_quake', 1], f: function (k, t) {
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
    combo: { n: 1, d: 0.8, lv: -21, dr: 1.6, br: 0.8, rv: 2, gap: 0.1, late: 0, max: 2, pri: 6, vr: 0, pent: 1, low: ['_thump', 1.2], f: function (k, t) { // 묵직한 쇠망치와 낮은 두 겹 음
      k.metal(t, 330, 0.4, 0.4, 8); k.boom(t, 170, 55, 0.2, 0.8); k.noise(t, { lp: [2600, 300, 0.1, 0.9], d: 0.1, dr: 2, g: 0.5 });
      [45, 52, 57].forEach(function (m, i) { k.tone(t, { w: 'sawtooth', f: hz(m), det: i * 6 - 6, a: 0.004, h: 0.05, d: 0.5, lp: [1900, 300, 0.45, 1.2], g: 0.3, p: (i - 1) * 0.4 }); });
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
    cardHover: { n: 3, d: 0.08, lv: -31, br: 0.3, rv: 0, gap: 0.04, late: 0, max: 2, pri: 2, vr: 0.5, f: function (k, t) {
      k.noise(t, { bp: 1700, d: 0.01, g: 0.6 }); k.tone(t, { f: 240, f2: 170, d: 0.035, g: 0.6 }); k.metal(t, 700, 0.02, 0.15, 3);
    } },
    cardPick: { n: 1, d: 1.3, lv: -16.5, dr: 1.6, rv: 2, gap: 0.2, late: 0, max: 1, pri: 7, vr: 0, duck: [0.25, 0.4], f: function (k, t) {
      k.noise(t, { hp: 2000, d: 0.02, g: 0.5 });
      k.boom(t, 200, 42, 0.5, 1.1);
      k.wide(t, { lp: [3800, 300, 0.3, 1], d: 0.35, g: 0.25 });
      [57, 64, 69, 76, 81, 83].forEach(function (m, i) { k.tone(t + i * 0.03, { w: i < 3 ? 'sawtooth' : 'triangle', f: hz(m), lp: [3600, 700, 0.6, 1], d: 0.8, g: 0.28, p: (i - 2.5) * 0.3 }); });
      k.bell(t + 0.18, 88, 0.7, 0.12, 0.2);
    } },
    click: { n: 3, d: 0.12, lv: -25, br: 0.3, rv: 0, gap: 0.03, late: 0, max: 2, pri: 5, vr: 0.4, f: function (k, t) { // 토글 스위치: 딸, 깍
      k.noise(t, { bp: 2000, d: 0.008, g: 0.6 }); k.tone(t, { f: 190, f2: 95, d: 0.05, g: 0.9 });
      k.noise(t + 0.028, { bp: 1300, d: 0.012, g: 0.8 }); k.metal(t + 0.028, 460, 0.035, 0.3, 4);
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
    _anvil: { n: 3, d: 0.6, lv: 0, dr: 1.5, f: function (k, t) { k.metal(t, 196 * k.rr(0.97, 1.03), 0.42, 0.5, 7); k.noise(t, { lp: [2400, 400, 0.05, 0.8], d: 0.05, g: 0.5 }); k.tone(t, { f: 140, f2: 70, d: 0.08, g: 0.5 }); } },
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
        var o = finish(buf, i * len, len, d.dr, d.lv || d.amp ? (d.br == null ? 1.1 : d.br) : 0), b = c.createBuffer(2, o.len, SR);
        b.getChannelData(0).set(o.ch[0]); b.getChannelData(1).set(o.ch[1]);
        v.push(b); loud += o.loud / d.n;
      }
      BANK[name] = { v: v, g: d.amp || (d.lv ? Math.min(1.3, db(d.lv) / loud) : 1), loud: loud };
    });
  }
  // 서버실 바탕 소리 둘: 돌아가는 팬과 전원 험(60Hz와 그 배음). 4초를 구워 끝없이 잇는다. 모든 재료가 4초에 딱 떨어져 이음매가 없다
  var ROOM = null, LOOP = 4;
  function bakeRoom() {
    var make = function (f) {
      var c = new OAC(2, (LOOP + 1) * SR, SR), out = function (g, p) { var n = c.createGain(), q = c.createStereoPanner(); n.gain.value = g; q.pan.value = p || 0; n.connect(q); q.connect(c.destination); return n; };
      f({ hiss: function (at, chain, g, p) { var s = c.createBufferSource(), n = s; s.buffer = noiseBuf(c); s.loop = true; s.playbackRate.value = 0.5; chain.forEach(function (q) { var b = c.createBiquadFilter(); b.type = q[0]; b.frequency.value = q[1]; b.Q.value = q[2]; n.connect(b); n = b; }); n.connect(out(g, p)); s.start(0, at); },
        hum: function (w, hz, g, p, lp) { var o = c.createOscillator(), n = o; o.type = w; o.frequency.value = hz; if (lp) { n = c.createBiquadFilter(); n.type = 'lowpass'; n.frequency.value = lp; o.connect(n); } n.connect(out(g, p)); o.start(0); } });
      return c.startRendering().then(function (b) { var o = c.createBuffer(2, LOOP * SR, SR), i; for (i = 0; i < 2; i++) o.getChannelData(i).set(b.getChannelData(i).subarray(SR, (LOOP + 1) * SR)); return o; }); // 필터가 자리 잡은 뒤부터 한 바퀴
    };
    return Promise.all([make(function (k) { // 팬: 바람, 통 울림, 날개가 스치는 음 둘이 천천히 어긋난다
      [-0.8, 0.8].forEach(function (p, i) { k.hiss(i, [['highpass', 140, 0.5], ['lowpass', 1150, 0.5]], 0.16, p); k.hiss(i + 0.5, [['bandpass', 285, 3]], 0.22, p); k.hum('sawtooth', 148 + i * 0.5, 0.022, p, 520); }); k.hum('triangle', 24.75, 0.05, 0);
    }), make(function (k) { // 전원: 변압기는 60Hz보다 그 두 배가 크게 운다
      [[60, 0.075], [120, 0.1], [180, 0.022], [240, 0.034], [360, 0.014], [480, 0.008]].forEach(function (q, i) { k.hum('sine', q[0], q[1], i % 2 ? 0.25 : -0.25); }); k.hum('sine', 120.25, 0.03, 0.4); k.hiss(0.3, [['lowpass', 85, 0.7]], 0.3, 0);
    })]).then(function (b) { ROOM = { fan: b[0], hum: b[1] }; });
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
    return (BAKING = Promise.all([lane(), lane(), lane(), lane(), bakeRoom().catch(function (e) { if (G.console) console.warn('서버실 소리 굽기 실패', e); })]).then(function () { BAKE_MS = Date.now() - t0; return true; }));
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
    var sc = c.createDynamicsCompressor(); sc.threshold.value = -15; sc.knee.value = 8; sc.ratio.value = 8; sc.attack.value = 0.004; sc.release.value = 0.16; sc.connect(g(0.55, this.sum)); // 저음만 따로 누른다. 아래 리미터가 저음에 밀려 다른 소리까지 숨 쉬듯 출렁이지 않는다(0.55: 컴프레서가 저절로 키우는 만큼 되돌림)
    this.low = g(1, sc);
    this.duck = g(1, this.sum); this.hold = g(1, this.duck); this.holdRev = g(1, rev); this.room = g(0, this.hold); // hold: 일시정지. 음악과 서버실 소리만 지나가고 효과음은 거치지 않는다
    this.music = g(0.44, this.hold); this.musicRev = g(0.44, this.holdRev);
  }

  // ───────── BGM ─────────
  // 단마다 으뜸음이 다르지만(1단 라 단조, 2단 라에서 빌린 레 도리아, 3단 파 리디아) 모두 같은 흰건반 음이라 구워 둔 효과음과 늘 어울린다. 화음 = [베이스, [패드 음]]
  var CH = {
    Am: [33, [57, 60, 64, 71]], F: [29, [53, 57, 60, 64]], Dm: [38, [53, 57, 62, 64]], Em: [28, [52, 55, 59, 62]],
    G: [31, [55, 59, 62, 64]], C: [36, [52, 55, 60, 67]], CE: [28, [52, 55, 60, 67]], Bb: [34, [53, 57, 58, 62]], E: [28, [52, 57, 59, 64]],
    FA: [33, [53, 57, 60, 65]], GA: [33, [55, 59, 62, 67]], A5: [33, [57, 64, 69]], Bb5: [34, [58, 65, 70]], C5: [36, [55, 60, 67]], G5: [31, [55, 62, 67]],
    Eb: [39, [57, 60, 63]], Ds: [38, [57, 62, 65]], E7: [28, [56, 59, 62]], Fs: [29, [53, 60, 65]],
    DD: [38, [50, 57, 62, 65]], FC: [29, [53, 60, 65, 69]], CG: [36, [55, 60, 64, 67]], GD: [31, [55, 62, 67, 71]], // 2단: 넓게 벌린 화음
    FL: [29, [53, 60, 64, 71]], GF: [29, [55, 59, 62, 69]], EF: [28, [55, 59, 62, 69]], // 3단: 떠 있는 화음
    AM: [33, [57, 61, 64, 69]], DA: [33, [57, 62, 66, 69]], Q1: [33, [57, 59, 64, 69]], Q2: [29, [57, 60, 64, 67]] // 격파(장3화음), 갈림길(물음)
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
      [[0, 76, 3], [3, 74, 3], [6, 72, 2], [8, 71, 4], [12, 69, 4], [16, 68, 8], [24, 71, 8]]],
    D: [[[0, 69, 6], [6, 67, 2], [8, 65, 6], [14, 64, 2], [16, 62, 8], [24, 65, 4], [28, 67, 4]], // 같은 동기를 레에서
      [[0, 69, 6], [6, 72, 2], [8, 72, 8], [16, 69, 12], [28, 67, 4]],
      [[0, 67, 6], [6, 69, 2], [8, 67, 6], [14, 64, 2], [16, 60, 8], [24, 64, 4], [28, 67, 4]], [[0, 71, 12], [12, 69, 4], [16, 67, 8], [24, 69, 8]]],
    H: [[[0, 72, 8], [8, 69, 8], [16, 77, 12], [28, 76, 4]], [[0, 74, 8], [8, 71, 8], [16, 74, 12], [28, 72, 4]],
      [[0, 72, 6], [6, 71, 2], [8, 69, 8], [16, 76, 16]], [[0, 74, 16], [16, 69, 8], [24, 72, 8]]],
    Y: [[[0, 69, 3], [3, 70, 3], [6, 69, 2], [8, 65, 4], [12, 62, 4], [16, 69, 3], [19, 70, 3], [22, 74, 2], [24, 72, 8]],
      [[0, 74, 3], [3, 72, 3], [6, 70, 2], [8, 69, 4], [12, 65, 4], [16, 64, 8], [24, 68, 8]]],
    S: [[[0, 76, 12], [16, 83, 12]], [[0, 81, 20]], [[0, 76, 10], [12, 74, 4], [16, 72, 12]], [[0, 71, 8], [8, 76, 20]]],
    W: [[[0, 76, 8], [8, 79, 8], [16, 72, 14]], [[0, 74, 8], [8, 71, 8], [16, 67, 14]], [[0, 69, 8], [8, 72, 8], [16, 77, 8], [24, 76, 8]], [[0, 76, 8], [8, 74, 8], [16, 72, 16]]] // 귀환: 동기를 장조로
  };
  var FORM = { // 구간 하나 = 여덟 마디, 화음 넷. 숫자는 단(0부터)
    fight0: [
      { ch: ['Am', 'F', 'Dm', 'Em'], mel: 'A', bass: 0, arp: 0 }, { ch: ['F', 'G', 'Am', 'CE'], mel: 'B', bass: 1, arp: 1 },
      { ch: ['Am', 'F', 'Dm', 'Em'], mel: 'A', bass: 2, arp: 2, oct: 1 }, { ch: ['Dm', 'Am', 'Bb', 'E'], mel: 'C', bass: 1, arp: 3 },
      { ch: ['Am', 'FA', 'GA', 'Am'], mel: null, bass: 3, arp: 1, thin: 1 }, { ch: ['F', 'G', 'Am', 'CE'], mel: 'B', bass: 2, arp: 0 },
      { ch: ['Am', 'C', 'F', 'Em'], mel: null, bass: 0, arp: 3 }, { ch: ['Dm', 'Am', 'Bb', 'E'], mel: 'C', bass: 2, arp: 2, oct: 1 }],
    fight1: [
      { ch: ['DD', 'FC', 'CG', 'GD'], mel: 'D', bass: 4, arp: 4 }, { ch: ['FC', 'GD', 'Am', 'DD'], mel: 'H', bass: 5, arp: 1 },
      { ch: ['DD', 'CG', 'FC', 'GD'], mel: null, bass: 4, arp: 4, thin: 1 }, { ch: ['DD', 'FC', 'CG', 'GD'], mel: 'D', bass: 5, arp: 2, oct: 1 }],
    fight2: [
      { ch: ['FL', 'GF', 'FL', 'Am'], mel: 'S', bass: 6, arp: 5 }, { ch: ['FL', 'EF', 'GF', 'FL'], mel: null, bass: 6, arp: 1, thin: 1 },
      { ch: ['Am', 'GF', 'FL', 'EF'], mel: 'S', bass: 3, arp: 5 }],
    boss0: [
      { ch: ['A5', 'A5', 'C5', 'Bb5'], mel: null, bass: 0 }, { ch: ['A5', 'Eb', 'Ds', 'E7'], mel: 'X', bass: 1 },
      { ch: ['Fs', 'G5', 'A5', 'A5'], mel: 'X', bass: 0, x: 1 }, { ch: ['Ds', 'Bb5', 'A5', 'E7'], mel: null, bass: 1, thin: 1 }],
    boss1: [
      { ch: ['Ds', 'Ds', 'Eb', 'Ds'], mel: null, bass: 0 }, { ch: ['Ds', 'Bb5', 'Ds', 'E7'], mel: 'Y', bass: 1 },
      { ch: ['Bb5', 'C5', 'Ds', 'Ds'], mel: null, bass: 0 }, { ch: ['Ds', 'Bb5', 'Eb', 'E7'], mel: 'Y', bass: 1, thin: 1 }],
    boss2: [
      { ch: ['Fs', 'Eb', 'Fs', 'E7'], mel: null, bass: 1 }, { ch: ['A5', 'E7', 'A5', 'E7'], mel: 'X', bass: 0 }, { ch: ['Fs', 'G5', 'A5', 'E7'], mel: null, bass: 1, thin: 1 }],
    title: [{ ch: ['Am', 'F', 'Dm', 'Em'], mel: 'A' }, { ch: ['C', 'G', 'F', 'E'], mel: null, arp: 1 }, { ch: ['F', 'G', 'Am', 'CE'], mel: 'B', arp: 1 }, { ch: ['Dm', 'Am', 'Bb', 'E'], mel: 'C' }],
    over: [{ ch: ['F', 'G', 'Am', 'Am'], mel: 'B' }, { ch: ['Dm', 'F', 'C', 'E'], mel: null }],
    clear: [{ ch: ['AM', 'DA', 'AM', 'DA'], mel: null, arp: 1 }],
    choice: [{ ch: ['Q1', 'Q2', 'Q1', 'GF'], mel: null }],
    safe: [{ ch: ['C', 'G', 'F', 'C'], mel: 'W', arp: 1 }, { ch: ['F', 'CE', 'Dm', 'G'], mel: null, arp: 1 }]
  };
  var _ = null;
  var BASS = [ // 밑음에서 몇 반음(_ = 쉼). 4·5는 2단, 6은 3단
    [0, _, 0, 0, _, 0, 12, _, 0, _, 0, 0, _, 0, 10, 12], [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 0, 12, 10, 7],
    [0, _, 12, 0, 7, _, 12, 0, 0, _, 12, 0, 15, _, 12, 7], [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, _, 12, _],
    [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, _, 7, _], [0, _, 0, _, 0, _, 7, _, 0, _, 0, _, 12, _, 7, _], [0, _, _, _, _, _, _, _, _, _, 0, _, _, _, _, _]];
  var BBASS = [[0, 0, _, 0, 3, _, 0, 0, 1, _, 0, 0, -2, _, 6, _], [0, 0, 0, _, 0, 0, 12, _, 0, 0, 1, _, 0, 0, 13, 12]];
  var ARP = [[0, 1, 2, 3, 2, 1, 2, 3], [0, 2, 1, 3, 0, 2, 3, 1], [3, 2, 1, 0, 1, 2, 3, 2], [0, 3, 1, 3, 2, 3, 1, 3], [0, 1, 2, 3, 0, 1, 2, 3], [3, 1, 2, 0, 3, 2, 1, 0]];
  // 단의 분위기. boss: 국면마다의 빠르기, wet: 북이 울리는 정도, echo: 메아리, pad: 화음의 밝기, set: 처치음이 타는 음계(라에서 몇 반음)
  var STAGE = [
    { fight: 116, boss: [140, 144, 148], wet: 0.05, echo: 0.5, pad: 1300, set: [0, 3, 5, 7, 10, 12] },   // 사무실 서버실: 바싹 마른 북, 촘촘한 베이스
    { fight: 104, boss: [128, 132, 138], wet: 0.24, echo: 0.42, pad: 1700, set: [0, 3, 5, 8, 10, 12] },  // 수랭 데이터센터: 큰 북과 금관, 반으로 느린 박
    { fight: 92, boss: [120, 126, 134], wet: 0.34, echo: 0.8, pad: 950, set: [0, 3, 5, 7, 10, 12] }, // 궤도 서버실
    { fight: 96, boss: [118, 126, 136], wet: 0.42, echo: 0.7, pad: 750, set: [0, 2, 5, 7, 10, 12], pattern: 1 }]; // 심해는 수랭실 악보와 박자를 쓰고 속도·음색은 4단 설정을 쓴다
  var ODD = { E7: [0, 2, 5, 7, 11, 12], Eb: [0, 3, 5, 6, 10, 12] }; // 이 화음 위에서는 처치음도 화음을 따라간다
  var BPM = { title: 70, over: 70, clear: 76, choice: 80, safe: 74 };
  var SONG = { title: 'title', fight: 'fight', cards: 'fight', boss: 'boss', over: 'over', clear: 'clear', choice: 'choice', safe: 'safe' }; // clear 보스 격파, choice 갈림길, safe 안전 귀환
  var SOFT = { title: 1, over: 1, clear: 1, safe: 1 }; // 마디를 기다리지 않고 다음 박에 들어간다
  var STEP = [0.16, 0.32, 0.5, 0.72]; // 긴장도가 여기를 넘으면 북 → 베이스 → 아르페지오 → 가락이 한 마디에 하나씩 들어온다

  function Music(c, mx, seed) {
    var self = this, g = function (v, to) { var n = c.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    this.c = c; this.r = rng(seed); this.cur = 'off'; this.want = 'off'; this.I = this.wantI = 0.4;
    this.th = this.wantTh = 0; this.lv = this.was = 0; this.tail = 0; this.quiet = 0; // 단, 들어온 층 수, 빠지는 중인 층
    this.ph = this.wantPh = null; this.hid = false; this.tones = []; // 보스 국면(-1 경고, 0~2, null이면 긴장도를 따른다), 숨음, 처치음 음계
    this.hurt = this.wantHurt = 0; // 코어가 위험한 정도 0~1
    this.step = 0; this.next = 0; this.pads = []; this.prev = 0; this.bin = [];
    this.mx = mx; this.log = []; this.held = false; this.wake = false; this.fresh = false; this.heldAt = 0; this.back = false; // 일시정지
    this.gate = g(0, mx.music);
    this.veil = c.createBiquadFilter(); this.veil.type = 'lowpass'; this.veil.frequency.value = 20000; this.veil.Q.value = 0.5; calm(this.veil); this.veil.connect(this.gate); // 보스가 숨으면 닫힌다
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 6000; this.lp.Q.value = 0.8; calm(this.lp); this.lp.connect(this.veil);
    this.wet = g(1, mx.musicRev); // 잔향도 같이 줄어야 한다
    this.pump = g(1, this.lp); // 킥에 맞춰 눌렸다 올라옴
    this.L = { pad: g(0, this.pump), bass: g(0, this.pump), arp: g(0, this.pump), lead: g(0, this.lp), bell: g(0, this.lp), drum: g(0, this.veil), tick: g(0, this.gate), heart: g(0, this.gate) };
    var rv = function (n, v) { var x = g(v, self.wet); self.L[n].connect(x); return x; };
    rv('pad', 0.3); rv('lead', 0.3); rv('bell', 0.5); rv('arp', 0.14); rv('tick', 0.5); this.dWet = rv('drum', 0.05);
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
    mix: function () { // 싸움에서 코어가 위험하면 가락과 반짝이는 층이 물러나고 전체가 어두워지며 심장 소리가 드러난다
      var m = this.part(), h = this.cur === 'fight' || this.cur === 'boss' ? this.hurt : 0; m.heart = h; if (!h) return m;
      m.lp *= Math.pow(0.3, h); m.arp *= 1 - 0.6 * h; m.bell *= 1 - 0.7 * h; m.lead *= 1 - 0.45 * h; m.pad *= 1 - 0.25 * h; m.drum *= 1 - 0.3 * h; return m;
    },
    part: function () {
      var I = this.I, s = this.cur, v = this.lv, T;
      if (s === 'title') return { pad: 1.25, bass: 0.6, arp: 0.42, lead: 0, bell: 1.2, drum: 0, tick: 0, lp: 4800 };
      if (s === 'cards') return { pad: 1.2, bass: 0.45, arp: 0.42, lead: 0, bell: 1, drum: 0, tick: 0, lp: 1000 };
      if (s === 'over') return { pad: 1.25, bass: 0.55, arp: 0, lead: 0, bell: 1.1, drum: 0, tick: 0, lp: 3000 };
      if (s === 'clear') return { pad: 1.1, bass: 0.52, arp: 0.34, lead: 0, bell: 1.05, drum: 0, tick: 0, lp: 6500 };
      if (s === 'choice') return { pad: 1.1, bass: 0.6, arp: 0, lead: 0, bell: 1.1, drum: 0, tick: 0.5, lp: 3200 };
      if (s === 'safe') return { pad: 1.2, bass: 0.6, arp: 0.45, lead: 0, bell: 1.25, drum: 0, tick: 0, lp: 5600 };
      if (s === 'boss') {
        if (this.ph === -1) return { pad: 1.1, bass: 0.9, arp: 0.5, lead: 0, bell: 0, drum: 0.8, tick: 0.8, lp: 2400 };
        T = this.tense(); return { pad: 0.75, bass: 1.15 - 0.15 * T, arp: (0.52 + 0.12 * T) * (this.th === 2 ? 0.85 : 1), lead: 0.6 + 0.2 * T, bell: 0, drum: 0.98 - 0.08 * T, /* 음이 촘촘해지는 만큼 낮춰 효과음 자리를 남긴다 */ tick: this.hid ? 1 : 0, lp: 6000 + 10000 * T };
      }
      return { pad: 1 - 0.1 * v, bass: v < 2 ? 0.65 : 0.92 + 0.16 * I, arp: v < 3 ? 0 : (0.42 + 0.26 * I) * (this.th === 1 ? 0.72 : 1), lead: v < 4 ? 0 : 0.66, bell: v < 4 ? 0.62 - 0.07 * v : 0.12, drum: v ? (0.7 + 0.3 * I) * (this.th === 1 ? 0.85 : 1) : 0, tick: 0, lp: 4500 + 12000 * I };
    },
    tense: function () { return this.ph == null ? this.I : clamp([0.3, 0.62, 0.95][Math.max(0, this.ph)] + 0.1 * (this.I - 0.5), 0, 1); }, // 보스전의 긴장은 국면이 정하고 적의 수가 조금 거든다
    apply: function (t, tau) {
      var m = this.mix();
      for (var k in this.L) this.L[k].gain.setTargetAtTime(m[k], t, tau);
      this.lp.frequency.setTargetAtTime(m.lp, t, tau);
    },
    song: function (s, th) { return SONG[s] === 'fight' || SONG[s] === 'boss' ? SONG[s] + th : SONG[s]; },
    bpm: function (s) { var q = STAGE[this.th]; return SONG[s] === 'fight' ? q.fight : s === 'boss' ? q.boss[Math.max(0, this.ph || 0)] : BPM[s]; },
    request: function (s) {
      var c = this.c, now = c.currentTime;
      if (s === this.want) return;
      this.want = s;
      if (s === 'off') {
        setNow(this.gate.gain, 0, now, 0.18); setNow(this.wet.gain, 0, now, 0.18);
        this.drop(now, 0.2); this.cur = 'off'; return;
      }
      if (this.held) return; // 깨어날 때 들어간다
      if (this.cur === 'off') {
        setNow(this.gate.gain, 1, now, 0.12); setNow(this.wet.gain, 1, now, 0.12);
        this.next = now + 0.08; this.headIn = true; this.enter(s, this.next); return;
      }
      var q = this.quant(), left = (q - this.step % q) % q, t1 = this.next + left * this.dur;
      if ((s === 'boss' || (s === 'fight' && this.cur !== 'boss')) && t1 - now > 0.35) this.riser(now + 0.03, t1 - now - 0.03, s === 'boss' ? 0.2 : 0.1);
    },
    quant: function () { return SOFT[this.cur] || SOFT[this.want] ? 4 : this.cur === 'choice' || this.want === 'choice' ? 8 : 16; },
    moved: function () { return this.want !== this.cur || this.song(this.cur, this.wantTh) !== this.song(this.cur, this.th); }, // 상태나 단이 바뀌었나
    enter: function (s, t) {
      var old = this.cur, was = this.song(old, this.th), same;
      this.th = this.wantTh; this.ph = this.wantPh; same = old !== 'off' && was === this.song(s, this.th);
      this.cur = s; this.dur = 60 / this.bpm(s) / 4;
      if (!same) {
        this.drop(t, s === 'clear' ? 0.12 : 0.35); this.step = 0; this.prev = 0; this.tail = 0; this.quiet = 0; this.pick = null;
        this.echo(t); this.dWet.gain.setTargetAtTime(STAGE[this.th].wet, t, 0.1);
      }
      if (s !== 'boss') this.hush(false, t);
      if (s === 'fight' || s === 'boss') { this.I = this.wantI; this.lv = this.was = this.rank(this.I); if (old !== 'off' && this.ph !== -1) { this.drum(t, '_crash', s === 'boss' ? 0.3 : 0.2); this.drum(t, '_tom', 0.5, 0, 0.6); } }
      this.apply(t, s === 'cards' ? 0.25 : old === 'cards' ? 0.06 : 0.2);
    },
    echo: function (t) { // 메아리 간격을 새 빠르기에 맞춘다. 맞추는 동안은 메아리를 닫아 음이 휘지 않게
      var v = SONG[this.cur] === 'fight' || this.cur === 'boss' ? STAGE[this.th].echo : 0.5;
      this.dOut.gain.setTargetAtTime(0, Math.max(this.c.currentTime, t - 0.05), 0.012);
      [this.dA, this.dB].forEach(function (d) { d.delayTime.setValueAtTime(this.dur * 3, t + 0.02); }, this);
      this.dOut.gain.setTargetAtTime(v, t + 0.05, 0.1);
    },
    hush: function (on, t) { // 보스가 바닥에 숨음: 음악 전체가 벽 너머 소리처럼 눌리고 초침만 또렷하다
      if (on === this.hid) return;
      this.hid = on; setNow(this.veil.detune, on ? -6860 : 0, t, 0.07); // 20000Hz ↔ 380Hz. 주파수를 바로 옮기면 열릴 때 딱 소리가 나서 음높이 단위로 움직인다
      this.L.tick.gain.setTargetAtTime(on ? 1 : 0, t, on ? 0.05 : 0.12);
    },
    rank: function (I) { var n = 0; while (n < 4 && I > STEP[n]) n++; return n; },
    climb: function (t) { // 마디 첫 박: 층을 하나씩 더하거나(바로) 뺀다(두 마디 내리 잠잠하면)
      var v = this.lv;
      if (v < 4 && this.I > STEP[v]) { this.was = this.lv = v + 1; this.quiet = 0; this.apply(t, 0.08); if (this.lv > 2) this.drum(t, '_crash', 0.1 + 0.03 * this.lv); }
      else if (v > 0 && this.I < STEP[v - 1] - 0.05) { if (++this.quiet >= 2) { this.quiet = 0; this.was = v; this.lv = v - 1; this.tail = this.step + 16; this.apply(t, 0.4); } }
      else this.quiet = 0;
    },
    on: function (n) { return this.lv >= n || (this.step < this.tail && this.was >= n); }, // 빠지는 층은 한 마디 동안 줄어들며 마저 연주한다
    scale: function (now) { // 지금 울리는 화음에 맞는 처치음 음계
      var q = this.tones, s = this.cur === 'fight' || this.cur === 'boss' ? STAGE[this.th].set : STAGE[0].set;
      while (q.length > 1 && q[1][0] <= now) q.shift();
      return q.length && q[0][0] <= now && this.cur === 'boss' && q[0][1] || s;
    },
    drop: function (t, tau) {
      this.pads.forEach(function (p) { if (p.end > t) { setNow(p.g.gain, 0, t, tau); p.o.forEach(function (o) { try { o.stop(t + tau * 7); } catch (e) {} }); } });
      this.pads = [];
    },
    // 일시정지: 0.15초쯤에 걸쳐 줄이고 시계를 세운다. 앞서 예약해 둔 음(0.4초 어치)은 아직 들리지 않았으므로 들린 자리로 되돌려 놓는다
    hold: function (on, fresh) {
      var now = this.c.currentTime, mx = this.mx, k, e; if (fresh) this.fresh = true;
      if (!on) { if (this.held) { this.wake = true; this.rouse(now); } return; }
      this.wake = false; if (this.held) return;
      this.held = true; this.fresh = false; this.heldAt = now;
      [mx.hold.gain, mx.holdRev.gain].forEach(function (p) { setNow(p, 0, now, 0.04); p.setValueAtTime(0, now + 0.3); });
      if (this.cur === 'off') return;
      for (k = 0; k < this.log.length; k++) if (this.log[k].t >= now) { e = this.log[k].s; for (k in e) this[k] = e[k]; this.tones = this.tones.filter(function (q) { return q[0] < now; }); break; }
      this.log = [];
    },
    // 이어하기: 다 줄어든 뒤에(빠르게 여러 번 눌러도 딱 소리가 나지 않게) 남은 음을 떼어 내고 멈춘 자리부터 다시 예약한다. fresh면 새 노래로 처음부터
    rouse: function (now) {
      var mx = this.mx, s = this.want; if (now < this.heldAt + 0.24) return;
      this.held = this.wake = false; this.bin.forEach(function (b) { b[1].disconnect(); }); this.bin = []; this.pads = [];
      setNow(mx.hold.gain, 1, now, 0.06); setNow(mx.holdRev.gain, 1, now, 0.06);
      if (this.fresh) { this.fresh = false; this.cur = this.want = 'off'; if (s !== 'off') this.request(s); } else if (this.cur !== 'off') { this.next = now + 0.05; this.headIn = this.back = true; }
    },
    note: function () { // 지금 칸을 예약하기 바로 앞의 모습
      var s = {}; ['step', 'cur', 'th', 'ph', 'lv', 'was', 'tail', 'quiet', 'I', 'hurt', 'dur', 'pick', 'prev'].forEach(function (k) { s[k] = this[k]; }, this);
      this.log.push({ t: this.next, s: s }); if (this.log.length > 24) this.log.shift();
    },
    tick: function (ahead) {
      var now = this.c.currentTime; this.sweep(now); if (this.held) { if (this.wake) this.rouse(now); if (this.held) return; }
      if (this.cur === 'off') return;
      if (this.headIn) { this.headIn = false; if (this.next < now + 0.01) this.next = now + 0.05; } // 막 시작하거나 이어 한 첫 칸은 화면이 멈춰 늦었어도 버리지 않고 뒤로 민다(다시 시작하면 꼭 첫 칸부터)
      while (this.next < now) { this.step++; this.next += this.dur; } // 늦었으면 지나간 음은 버린다
      while (this.next < now + ahead) {
        this.note();
        if (this.moved() && this.step % this.quant() === 0) this.enter(this.want, this.next);
        this.play(this.next); this.step++; this.next += this.dur;
      }
    },
    play: function (t) {
      var s = this.cur, st = this.step, F = FORM[this.song(s, STAGE[this.th].pattern || this.th)], sec = F[(st >> 7) % F.length], cyc = Math.floor((st >> 7) / F.length), r = this.r;
      var i = st & 15, bar = (st >> 4) & 7, c32 = st & 31, ci = bar >> 1, ch = CH[sec.ch[ci]], D16 = this.dur, soft = !SONG[s].indexOf('fight') || s === 'boss' ? 0 : 1;
      if (i % 4 === 0) { this.hurt += (this.wantHurt - this.hurt) * (this.wantHurt > this.hurt ? 0.5 : 0.25); if (this.hurt < 0.01) this.hurt = 0; this.I += (this.wantI - this.I) * (this.wantI > this.I ? 0.4 : 0.15); this.apply(t, 0.35); } // 오를 때는 빠르게, 내릴 때는 천천히
      if (i === 0 && s === 'fight') this.climb(t);
      if (s === 'boss' && i % 8 === 0 && this.ph !== this.wantPh) this.turn(t);
      if ((st & 127) === 0) { this.pick = [r(), r(), r()]; } // 구간마다 새로 고르는 변주
      if (c32 === 0) { this.tones.push([t, ODD[sec.ch[ci]]]); if (this.tones.length > 6) this.tones.shift(); }
      var pk = this.pick || (this.pick = [r(), r(), r()]);
      if (c32 === 0 || !this.pads.length) this.pad(t, ch[1], (32 - c32) * this.dur, s);
      var mel = sec.mel && MEL[sec.mel], x = { t: t, i: i, st: st, c: c32, bar: bar, ch: ch, sec: sec, cyc: cyc, pk: pk, line: mel && mel[(ci + (sec.x || 0)) % mel.length], back: this.back }; this.back = false; // back: 일시정지에서 막 돌아온 칸. 길게 깔리던 음을 남은 길이만큼 다시 낸다
      if (this.hurt > 0.05 && !soft && s !== 'cards') this.dread(x);
      if (soft) this.calm(x, s); else if (s === 'cards') this.rest(x); else if (s === 'boss') this.boss(x); else this.fight(x);
    },
    each: function (x, f) { if (x.line) for (var k = 0; k < x.line.length; k++) if (x.line[k][0] === x.c) f.call(this, x.line[k][1], x.line[k][2]); },
    any: function (ch) { return ch[1][(this.r() * ch[1].length) | 0]; },
    calm: function (x, s) { // 첫 화면, 결과, 격파, 갈림길, 귀환
      var t = x.t, i = x.i, ch = x.ch, r = this.r, D16 = this.dur, st = x.st;
      if (s === 'choice') { // 심장 소리와 초침, 끝을 올려 묻는 두 음
        if (i === 0 || i === 3) this.bass(t, ch[0] + 12, D16 * 2, i ? 0.4 : 0.6, 240, 0.01);
        if (i % 4 === 0) this.clock(t, i % 8 ? 0.5 : 0.8);
        if (x.c === 6 || x.c === 10) this.bell(t, x.c === 6 ? 76 : x.bar & 2 ? 79 : 74, 2.4, 0.12, x.bar & 2 ? 0.4 : -0.4);
        return;
      }
      if (x.c === 0) this.bass(t, ch[0] + 12, 26 * D16, 0.5, 260, s === 'clear' ? 0.08 : 0.4);
      if (s === 'clear' && st < 16 && i % 2 === 0) { this.bell(t, ch[1][(i >> 1) % 4] + 12 * (1 + (i >> 3)), 2.2, 0.1, i / 8 - 0.9); return; } // 긴장이 풀리며 올라가는 종소리
      this.each(x, function (m, n) { if (n > 2 || r() < 0.7) this.bell(t, m + (x.cyc % 2 && r() < 0.4 ? 12 : 0), 2.6, 0.13, (r() - 0.5) * 0.8); });
      if (!x.line && (i === 0 || i === 6 || i === 10) && r() < 0.6) this.bell(t, this.any(ch) + 12, 2.6, 0.1, (r() - 0.5));
      if (x.sec.arp && i % 2 === 0) this.arp(t, ch[1][ARP[1][(st >> 1) & 7] % ch[1].length] + 12, 0.3, 0.1 + 0.04 * Math.sin(st * 0.05), 1300, ((st >> 1) & 1 ? 0.4 : -0.4));
      if ((s === 'title' || s === 'over') && r() < 0.035) this.blip(t);
    },
    rest: function (x) { // 카드 고르기: 싸움 음악이 벽 너머로 물러난다
      var t = x.t, i = x.i, ch = x.ch;
      if (x.c === 0 || x.c === 20) this.bass(t, ch[0] + 12, 10 * this.dur, 0.55, 300, 0.05);
      if (i % 4 === 2 && this.r() < 0.75) this.bell(t, this.any(ch) + 12, 1.6, 0.1, (this.r() - 0.5) * 1.2);
      if (i % 4 === 0) this.arp(t, ch[1][(x.st >> 2) % ch[1].length] + 12, 0.25, 0.12, 1500, i & 4 ? 0.4 : -0.4);
    },
    dread: function (x) { // 코어가 위험하다: 두근거리는 저음과, 반음 어긋나 비비는 낮은 쇠 울림
      var t = x.t, i = x.i, e, f, end, self = this; if (i === 0 || i === 3 || (this.hurt > 0.7 && (i === 8 || i === 11))) { e = this.amp(t, 0.004, 0.05, 0.2, i % 8 ? 0.2 : 0.3, this.L.heart); f = this.o(t, 'sine', 84, t + 0.4); f.frequency.exponentialRampToValueAtTime(43, t + 0.09); f.connect(e); }
      if (x.c === 0 || x.back && x.c < 24) { end = t + (30 - x.c) * this.dur; e = this.amp(t, 0.5, Math.max(1, 22 - x.c) * this.dur, 1.2, 0.05, this.L.heart); f = this.filt(t, 260, 520, 16 * this.dur, 3); f.connect(e); [0, 1.04].forEach(function (d) { self.o(t, 'sawtooth', hz(x.ch[0] + 12 + d), end + 0.6).connect(f); }); }
    },
    turn: function (t) { // 보스 국면이 바뀜: 빨라지고 층이 늘어난다
      var warn = this.ph === -1; this.ph = this.wantPh; this.dur = 60 / this.bpm('boss') / 4;
      this.echo(t); this.apply(t, 0.1); this.drum(t, '_crash', 0.3); this.drum(t, '_tom', 0.55, 0, 0.55);
      if (warn && this.step % 16 === 0) { this.step = 0; this.drop(t, 0.2); }
    },
    boss: function (x) {
      var t = x.t, i = x.i, st = x.st, ch = x.ch, sec = x.sec, bar = x.bar, D16 = this.dur, r = this.r, T = this.tense(), low = ch[0] < 31 ? 12 : 0, th = this.th;
      if (this.ph === -1) { // 경고: 심장 소리와 초침, 반음 위에서 짓누르는 저음
        if (i === 0 || i === 3) this.kick(t, i ? 0.5 : 0.8);
        if (i % 2 === 0) this.clock(t, i % 4 ? 0.4 : 0.8);
        if (i === 0) this.bass(t, ch[0] + low + (bar & 1), D16 * 14, 0.6, 420, 0.12, 1);
        if (i === 8) this.stab(t, [ch[1][0], ch[1][0] + 6], D16 * 6, 0.12);
        return;
      }
      if (this.hid) { // 숨음: 북과 베이스가 멎고 심장 소리와 초침만 남는다
        if (i === 0 || i === 3 || i === 8 || i === 11) this.kick(t, i % 8 ? 0.4 : 0.65);
        if (i % 2 === 0) this.clock(t, i % 4 ? 0.45 : 0.9);
        if (i === 0) this.bass(t, ch[0] + low, D16 * 14, 0.4, 500, 0.05, 1);
        return;
      }
      var bp = BBASS[x.pk[0] < 0.3 ? 1 - sec.bass : sec.bass][i];
      if (bp != null) this.bass(t, ch[0] + bp + low, D16 * 0.85, i % 4 === 0 ? 0.62 : 0.5, 1300 + 1900 * T, 0.003, 1);
      if (sec.thin && bar < 4 ? i === 0 || i === 7 : i === 0 || i === 6 || i === 11) this.stab(t, ch[1], D16 * (i === 0 ? 2.5 : 1.4), 0.2);
      if (i % 4 === 0 && !(sec.thin && bar < 2 && i % 8)) this.kick(t, 0.95);
      if (i === 14 && T > 0.4 && bar % 2 || i === 7 && T > 0.8) this.kick(t, 0.7);
      if (i === 4 || i === 12) this.drum(t, '_snare', 0.42);
      if (T > 0.4 && (i === 12 || (T > 0.8 && i === 6))) this.drum(t, '_anvil', 0.2, i === 12 ? 0.25 : -0.3, th === 1 ? 0.8 : 1);
      if (T > 0.8 && (i === 10 || i === 15)) this.drum(t, '_snare', 0.13, 0.2);
      if (T > 0.45 || i % 2 === 0) this.drum(t, '_hat', 2.1 * (i % 4 === 2 ? 0.2 : i % 2 ? 0.07 : 0.12) * (0.8 + 0.4 * r()), i % 2 ? 0.3 : -0.2, 0.95 + r() * 0.1);
      if (th && (i === 3 || i === 6 || i === 11)) this.drum(t, '_tom', th === 1 ? 0.3 : 0.18, i / 8 - 0.8, 0.7 + (i === 6 ? 0.15 : 0));
      if (bar === 7 && i > 7) this.drum(t, '_tom', 0.5, (i - 11) * 0.15, 1.5 - (i - 8) * 0.1);
      if ((st & 127) === 0 && st) this.drum(t, '_crash', 0.25);
      if (T > 0.5 && i % 2 === 0 && (!x.line || T > 0.8)) this.arp(t, ch[1][ARP[3][(st >> 1) & 7] % ch[1].length] + 24, D16 * 1.5, 0.05 + 0.05 * T, 2600, i & 2 ? 0.5 : -0.5);
      if (T > 0.45) this.each(x, function (m, n) { this.lead(t, m + (x.pk[1] < 0.35 && T < 0.8 ? -12 : 0), n * D16 * 0.92, 0.13, 2600); if (T > 0.8) this.lead(t, m + 12, n * D16 * 0.9, 0.035, 4200, 1); });
    },
    fight: function (x) {
      var t = x.t, i = x.i, st = x.st, ch = x.ch, sec = x.sec, bar = x.bar, pk = x.pk, D16 = this.dur, r = this.r, I = this.I, th = this.th, m;
      var thin = sec.thin && x.cyc % 2 === 0, beat = this.on(1), full = this.on(3), top = this.on(4);
      // 베이스: 층이 들어오기 전에는 길게 깔리기만 한다
      if (this.on(2)) {
        var bi = pk[0] < 0.25 && th === 0 ? (sec.bass + 1) % 4 : sec.bass, bn = BASS[bi][i];
        if (bn != null) this.bass(t, ch[0] + bn + (th === 2 && ch[0] < 31 ? 12 : 0), D16 * (bi === 6 ? 5 : bi > 2 ? 1.8 : 0.9), (i % 4 === 0 ? 0.6 : 0.46) + r() * 0.05, (th === 2 ? 350 : 500) + 1500 * I * (th === 2 ? 0.5 : 1) + 250 * Math.sin(st * 0.049), 0.004);
      } else if (x.c === 0 || x.back && x.c < 24) this.bass(t, ch[0] + 12, (26 - x.c) * D16, 0.5, 320, 0.08);
      // 아르페지오. 3단은 세 칸마다 하나씩 던져 박과 엇갈리며 떠다닌다
      if (full) {
        var ap = ARP[pk[1] < 0.25 && th === 0 ? (sec.arp + 1) % 4 : sec.arp], up = (st >> 3) & 1 && pk[2] < 0.6 ? 12 : 0, n = ch[1].length;
        if (th === 2) { if (st % 3 === 0) this.arp(t, ch[1][ap[(st / 3) & 7] % n] + 24, D16 * 2.5, 0.12, 1100 + 1500 * I, (st / 3) & 1 ? 0.7 : -0.7); }
        else if (th === 1) { if (i % 2 === 0) this.arp(t, ch[1][ap[(st >> 1) & 7] % n] + 12 + (st & 8 ? 12 : 0), D16 * 2, i % 4 === 0 ? 0.2 : 0.14, 1000 + 2400 * I, i & 2 ? 0.45 : -0.45); }
        else this.arp(t, ch[1][ap[st & 7] % n] + 12 + up, D16 * 1.3, (i % 4 === 0 ? 0.17 : 0.12), 900 + 2800 * I + 700 * Math.sin(st * 0.0245), i & 1 ? 0.45 : -0.45);
      }
      if (th === 1 && full && x.c === 0) this.stab(t, [ch[1][0] - 12, ch[1][1], ch[1][2]], D16 * 7, 0.1); // 2단: 두 마디마다 금관
      this.each(x, function (m, n) {
        if (top) {
          this.lead(t, m, n * D16 * 0.94, th === 2 ? 0.08 : 0.12, (th ? 1700 : 2300) + 1400 * I);
          if (sec.oct && I > 0.8) this.lead(t, m + 12, n * D16 * 0.9, 0.035, 4200, 1);
          if (x.cyc && n >= 8 && r() < 0.4) this.bell(t + D16 * 4, m + 12, 0.9, 0.1, 0.4); // 두 바퀴째부터 꾸밈음
        }
        if (this.lv < 4 || th === 2) this.bell(t, m + (th === 1 ? 12 : 0), th === 2 ? 2.8 : 1.7, 0.12, (r() - 0.5) * 0.7);
      });
      if (!x.line && i % 8 === 6 && r() < 0.5) this.bell(t, this.any(ch) + 24, 1.5, 0.07, r() - 0.5);
      if (th === 2 && r() < 0.02) this.blip(t);
      if (beat) this['beat' + (STAGE[th].pattern || th)](x, thin, top);
      if (this.lv < 4 && I > STEP[this.lv] && i > 11 && this.lv) this.drum(t, '_tom', 0.24 + (i - 12) * 0.05, (i - 13.5) * 0.25, 1.3 - (i - 12) * 0.12); // 다음 마디에 층이 하나 더 들어온다는 신호
      if (this.lv > 1 && (st & 127) === 0 && st) this.drum(t, '_crash', 0.17);
    },
    beat0: function (x, thin, top) {
      var t = x.t, i = x.i, r = this.r, two = this.on(2), full = this.on(3);
      if (i === 0 || i === 8 || (two && !thin && i % 4 === 0)) this.kick(t, 0.85);
      if (i === 14 && top && x.bar % 2) this.kick(t, 0.6);
      if (two && (i === 4 || i === 12)) this.drum(t, '_snare', thin && x.bar < 4 ? 0.2 : 0.36);
      if (i % 4 === 2 || (full && !thin)) this.drum(t, '_hat', 2.1 * (i % 4 === 2 ? 0.17 : i % 2 ? 0.06 : 0.1) * (0.8 + 0.4 * r()), i % 2 ? 0.3 : -0.2, 0.95 + r() * 0.1);
      if (full && i === 12) this.drum(t, '_anvil', top ? 0.2 : 0.14, 0.3);
      if (two && x.bar === 7 && i > 9) this.drum(t, '_tom', 0.42, (i - 12) * 0.2, 1.45 - (i - 10) * 0.1);
    },
    beat1: function (x, thin, top) { // 큰 북이 앞장서고 스네어는 셋째 박에만
      var t = x.t, i = x.i, r = this.r, two = this.on(2), full = this.on(3), hit = [0.5, 0, 0, 0.3, 0, 0, 0.36, 0, 0.42, 0, 0, 0.3, 0, 0, 0.36, 0.2][i];
      if (i === 0 || (two && i === 10) || (top && i === 7)) this.kick(t, i ? 0.7 : 0.95);
      if (hit && (two || i % 8 === 0) && !(thin && i % 8)) this.drum(t, '_tom', hit * (full ? 1 : 0.75), (i % 5 - 2) * 0.22, 0.62 + (i % 3) * 0.09);
      if (two && i === 8) this.drum(t, '_snare', full ? 0.4 : 0.3, 0, 0.88);
      if (full && (i === 8 || (top && i === 14))) this.drum(t, '_anvil', i === 8 ? 0.22 : 0.12, i === 8 ? -0.2 : 0.35, 0.75);
      if (full && i % 2 === 0 || top) this.drum(t, '_hat', 2.1 * (i % 4 === 0 ? 0.12 : i % 2 ? 0.05 : 0.09) * (0.8 + 0.4 * r()), i % 4 ? 0.3 : -0.3, 0.9 + r() * 0.1);
      if (full && x.bar % 4 === 3 && i > 11) this.drum(t, '_tom', 0.45, (i - 13.5) * 0.3, 1.1 - (i - 12) * 0.13);
    },
    beat2: function (x, thin, top) { // 드문드문. 빈자리를 잔향이 채운다
      var t = x.t, i = x.i, r = this.r, two = this.on(2), full = this.on(3);
      if (i === 0 || (two && i === 7 && x.bar % 2) || (top && i === 10)) this.kick(t, i ? 0.6 : 0.85);
      if (i === 4 || (two && i === 11) || (full && i === 14)) this.drum(t, '_hat', 0.26, i % 8 < 5 ? -0.6 : 0.6, 0.7 + r() * 0.1);
      if (two && i === 8 && !thin) this.drum(t, '_snare', top ? 0.3 : 0.17, 0, 0.75);
      if (two && i === 8 && x.bar % 4 === 2) this.drum(t, '_anvil', 0.2, -0.4, 0.62);
      if (full && i === 13 && x.bar % 2) this.drum(t, '_tom', 0.26, 0.5, 0.8);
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
    clock: function (t, v) { // 초침. 보스가 숨어 음악이 눌려도 이것만은 또렷하다
      this.o(t, 'triangle', 2350, t + 0.06).connect(this.amp(t, 0.001, 0.004, 0.05, v * 0.045, this.L.tick, 0.25)); this.o(t, 'sine', 780, t + 0.08).connect(this.amp(t, 0.001, 0.006, 0.07, v * 0.06, this.L.tick, -0.2));
    },
    blip: function (t) { // 멀리서 깜빡이는 서버 신호음
      var p = (this.r() - 0.5) * 1.6, m = [93, 96, 98, 100][(this.r() * 4) | 0], n = 2 + ((this.r() * 3) | 0);
      for (var i = 0; i < n; i++) this.o(t + i * 0.07, 'sine', hz(m), t + i * 0.07 + 0.1).connect(this.amp(t + i * 0.07, 0.004, 0.02, 0.05, 0.02, this.L.bell, p));
    },
    pad: function (t, ns, len, s) {
      var c = this.c, a = s === 'boss' ? 0.15 : s === 'fight' ? 0.35 : s === 'clear' ? 0.2 : 0.9, rel = SOFT[s] ? 3 : 1.4, end = t + len + rel * 1.3, e = c.createGain(), f = c.createBiquadFilter(), v = 0.062, os = [], self = this;
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v, t + a); e.gain.setTargetAtTime(0, t + len, rel / 4);
      f.type = 'lowpass'; f.Q.value = 1; calm(f); var b = s === 'boss' ? 1100 : s === 'fight' ? STAGE[this.th].pad : s === 'clear' ? 1500 : 850;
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
      s.connect(f); f.connect(g); g.connect(this.gate); s.start(t); s.stop(t + len + 0.1); this.toss(g, t + len + 0.2);
    }
  };

  // ───────── 바깥에 보이는 것 ─────────
  var PENT = [0, 3, 5, 7, 10];
  function pent(p, set) { // 가장 가까운 음계의 음으로(지금 음악의 조)
    var o = Math.floor(p / 12) * 12, r = p - o, b = 0, bd = 99;
    set.forEach(function (x) { var d = Math.abs(x - r); if (d < bd) { bd = d; b = x; } });
    return o + b;
  }
  var AHEAD = 0.4, VOICES = 36, ROOM_LV = 0.16;
  var ALT = { clear: 'boss', choice: 'cards', safe: 'title' }; // 음악 파일을 따로 적지 않은 장면은 이 장면의 파일을 잇는다

  function Audio(o) {
    o = o || {};
    this.muted = false; this.volume = 0.8; this.musicVolume = 0.8; this.ctx = null;
    this.stats = { played: 0, dropped: 0, stolen: 0 };
    this._v = []; this._last = {}; this._next = {}; this._rate = {}; this._var = {};
    this._st = 'off'; this._I = 0.4; this._see = { stage: 0, phase: null, hidden: false, hp: 1, heat: 0 }; this._duckA = 0; this._duckT = 0; this._files = []; this._bad = {}; this._fv = 0;
    this._held = false; this._fh = 1; // 일시정지, 음원 파일이 줄어든 정도
    this.ready = bake(); // Promise. 다 구워지면 풀린다
    if (o.ctx) { this._off = true; this._build(o.ctx); } // 시험용: OfflineAudioContext에 그대로 그린다
  }
  Audio.prototype = {
    _build: function (c) {
      this.ctx = c; this.mx = new Mixer(c); this.mus = new Music(c, this.mx, this._off ? 1 : (Math.random() * 1e9) | 0);
      this.mx.vol.gain.value = 1; this._levels(); this.mx.gate.gain.value = this.muted ? 0 : 1; this.mus.wantI = this._I; this._show(); if (this._held) this.mus.hold(true);
      var self = this, go = function () { if (ROOM && self.ctx === c && !self.room) { self._lay(c); self._show(); } }; if (ROOM) go(); else this.ready.then(go);
    },
    _lay: function (c) { // 서버실 바탕 소리를 깐다. 음악과 따로라 음악 파일을 쓸 때도 남는다
      var mx = this.mx, R = this.room = {}; ['fan', 'hum'].forEach(function (n) { var s = R[n] = c.createBufferSource(), g = R[n + 'G'] = c.createGain(); s.buffer = ROOM[n]; s.loop = true; g.gain.value = 1; s.connect(g); g.connect(mx.room); s.start(); });
    },
    // 팬은 발열을 따라 빨라지고, 코어가 위험하면 전원이 처지며 크게 운다. 단마다 팬의 크기가 다르다
    _hum: function () {
      var R = this.room, s = this._see, t, h = s.heat, d = this._hurt(), a, set = function (p, v, tau) { p.setTargetAtTime(v, t, tau); }; if (!R) return;
      a = ({ off: 0, title: 0.8, over: 0.7, cards: 0.6 }[this._st]); if (a == null) a = 1; var key = [this._st, s.stage, Math.round(h * 20), Math.round(d * 20), this.musicVolume].join(); if (key === R.key) return; R.key = key; t = this.ctx.currentTime;
      set(this.mx.room.gain, a * ROOM_LV * Math.pow(this.musicVolume, 1.5), a && this.musicVolume ? 0.4 : 0.04); set(R.fan.playbackRate, [1, 0.8, 0.9, 0.62][s.stage] * (1 + 0.32 * h), 0.7); set(R.fanG.gain, [0.9, 1.1, 0.6, 0.4][s.stage] * (0.8 + 0.6 * h), 0.5); set(R.hum.playbackRate, 1 - 0.07 * d, 0.5); set(R.humG.gain, [0.9, 1.1, 1.2, 1.5][s.stage] * (1 + 0.9 * d), 0.4);
    },
    _hurt: function () { return clamp((0.45 - this._see.hp) / 0.3, 0, 1); }, // 체력 45%부터 오르기 시작해 15%에서 가득

    prepare: function () {
      var self = this, ua = (G.navigator && G.navigator.userAgent) || '';
      if (!AC || !/Chrome\//.test(ua) || /iPhone|iPad|iPod/.test(ua)) return;
      setTimeout(function () {
        if (self._unlocked || self._preCtx || (G.document && document.hidden)) return;
        try { self._preCtx = new AC({ latencyHint: 'interactive', sampleRate: SR }); } catch (e) {}
      }, 1000);
    },
    unlock: function () { // 여러 번 불러도 된다
      if (this._off) return;
      var self = this;
      if (!this._unlocked) {
        this._unlocked = true;
        if (AC) try { var c = this._preCtx; this._preCtx = null; this._build(c && c.state !== 'closed' ? c : new AC({ latencyHint: 'interactive', sampleRate: SR })); } catch (e) { this.ctx = null; }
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
      if (t - now > (d.late || 0)) { st.dropped++; return false; }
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
      if (d.pent) { pitch = pent(Math.min(pitch, d.top || 24), this.mus.scale(now)); if (pitch > 0) g *= Math.pow(2, -pitch / 32); } else if (tone) pitch = 0;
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
      if (d.low) this._low(d.low[0], d.low[1] * (o.gain == null ? 1 : clamp(o.gain, 0, 1.3)), t);
      return true;
    },
    // 저음은 한 번에 하나만. 더 센 것이 오면 앞의 것을 짧게 줄이고 자리를 넘기고, 약한 것은 센 것이 울리는 동안 넘어간다
    _low: function (name, g, t) {
      var d = D[name], b = BANK[name], c = this.ctx, L = this._sub, s, e; if (!b) return;
      if (L && t < L.end && (d.sub < L.p && t < L.t + L.hold || d.sub === L.p && t < L.t + 0.09)) return;
      if (L && t < L.end) { L.g.cancelScheduledValues(t); L.g.setTargetAtTime(0, t, 0.012); try { L.s.stop(t + 0.08); } catch (e) {} }
      s = c.createBufferSource(); e = c.createGain(); s.buffer = b.v[(Math.random() * b.v.length) | 0]; s.playbackRate.value = Math.pow(2, (Math.random() * 2 - 1) * (d.vr || 0) / 12); e.gain.value = b.g * g; s.connect(e); e.connect(this.mx.low); s.onended = function () { e.disconnect(); }; s.start(t);
      this._sub = { p: d.sub, s: s, g: e.gain, t: t, hold: s.buffer.duration * 0.45, end: t + s.buffer.duration };
    },
    _cut: function (x, now) {
      x.g.cancelScheduledValues(now); x.g.setTargetAtTime(0, now, 0.008); try { x.s.stop(now + 0.05); } catch (e) {}
      this._v.splice(this._v.indexOf(x), 1); this.stats.stolen++;
    },

    music: function (state, force) {
      if (!SONG[state]) state = 'off';
      var out = this._held; this._held = false; if (out) force = true; // 일시정지에서 다른 곳으로 나갔다(첫 화면, 다시 하기): 새 노래를 처음부터
      if (state === this._st && !force) return;
      this._st = state;
      if (!this._unlocked && !this._off) return; // 첫 클릭 뒤에 시작
      var M = !this._off && PG.MUSIC_FILES, src = M && (M[state] || M[ALT[state]]);
      if (src && this._bad[src]) src = null;
      this._file(src || null, state);
      if (this.mus) { this.mus.request(src ? 'off' : state); if (out) this.mus.hold(false, true); }
      this._hum();
    },
    _show: function () { var m = this.mus, s = this._see; if (m) { m.wantTh = s.stage; m.wantPh = s.phase; m.wantHurt = this._hurt(); if (m.cur === 'boss') m.hush(s.hidden, m.c.currentTime); this._hum(); } },
    // 일시정지: 음악과 서버실 소리만 멈추고 이어 하면 그 자리부터. 단추 소리는 그대로 난다. 다른 장면의 music()이 오면 저절로 풀린다
    hold: function (on) {
      on = !!on; if (on === this._held) return; this._held = on;
      if (this.mus) this.mus.hold(on);
      if (!on && !this._hidden) this._files.forEach(function (f) { if (f.to) this._start(f); }, this);
    },
    // 지금 장면을 음악에 알린다. stage 단(0부터, 음악이 없는 단은 마지막 것), phase 보스 국면(-1 경고, 0~2, null 모름), hidden 보스가 숨음, hp 코어 체력 0~1, heat 발열 0~1
    scene: function (o) {
      var s = this._see;
      if (o.stage != null) s.stage = clamp(o.stage | 0, 0, STAGE.length - 1);
      if (o.phase !== undefined) s.phase = o.phase;
      if (o.hidden !== undefined) s.hidden = !!o.hidden;
      if (o.hp != null) s.hp = clamp(+o.hp || 0, 0, 1); if (o.heat != null) s.heat = clamp(+o.heat || 0, 0, 1);
      this._show();
    },
    follow: function (s) {
      var L = PG.STAGE_LEN || 5, w = s.wave + (s.state === 'cards' || s.state === 'between' ? 1 : 0), th = w >= (s.mainWaves || PG.MAIN_WAVES) ? 2 : Math.floor(w / L), b = s.boss; // 웨이브 사이에는 다음 웨이브의 단
      this.scene({ stage: th, phase: b ? b.phase : -1, hidden: !!(b && b.hidden), hp: s.state === 'lost' ? 1 : s.core.hp / s.core.maxHp, heat: s.overheat > 0 ? 1 : s.heat / 130 });
      this.intensity(0.08 + 0.05 * (w % L) + 0.38 * Math.min(1, s.enemies.length / (th ? 70 : 45)) + 0.32 * (1 - Math.exp(-s.combo / 45)));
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
    _levels: function () {
      if (!this.ctx) return;
      var t = this.ctx.currentTime, effects = Math.pow(this.volume, 1.5), music = Math.pow(this.musicVolume, 1.5);
      function level(node, value) {
        setNow(node.gain, value, t, 0.04);
        if (!value) node.gain.setValueAtTime(0, t + 0.25);
      }
      this.mx.bus.forEach(function (b) { level(b, 1.35 * effects); });
      level(this.mx.low, effects);
      level(this.mx.music, 0.44 * music);
      level(this.mx.musicRev, 0.44 * music);
    },
    setVolumes: function (music, effects) { this.musicVolume = clamp(+music || 0, 0, 1); this.volume = clamp(+effects || 0, 0, 1); this._levels(); this._hum(); },
    setVolume: function (v) { this.setVolumes(v, v); },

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
    _start: function (f) { if (this._held) return; try { var p = f.el.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} },
    _fade: function () {
      var self = this, dk = this.mx ? this.mx.duck.gain.value : 1;
      this._fv += ((this.muted ? 0 : Math.pow(this.musicVolume, 1.5)) - this._fv) * 0.4; this._fh += ((this._held ? 0 : 1) - this._fh) * 0.5;
      this._files.forEach(function (f) {
        f.v += (f.to - f.v) * 0.09; if (!f.to && f.v < 0.004) { f.v = 0; if (!f.el.paused) f.el.pause(); } else if (self._held && self._fh < 0.02 && !f.el.paused) f.el.pause();
        f.el.volume = clamp(f.v * self._fv * self._fh * dk, 0, 1);
      });
    }
  };
  // 콤보 수 → kill·hit·combo에 넣을 반음. 단조 5음을 타고 두 옥타브까지 오른 뒤 위에서 맴돈다
  Audio.comboPitch = function (n) {
    var i = Math.max(0, (n | 0) - 1); if (i > 10) i = 7 + ((i - 11) % 4);
    return PENT[i % 5] + 12 * Math.floor(i / 5);
  };
  var O488_EVENTS = {
    lovebugEnvelope: 'lovebugWarn', lovebugBurst: 'lovebugAttack', chernobylCountdown: 'chernobylWarn', chernobylBlast: 'chernobylAttack',
    stuxnetWarning: 'stuxnetWarn', stuxnetStrike: 'stuxnetAttack', wannacryWarning: 'wannacryWarn', wannacryLock: 'wannacryAttack',
    slammerWarning: 'slammerWarn', slammerRush: 'slammerAttack', coderedWarning: 'coderedWarn', coderedSwap: 'coderedAttack',
    confickerWarning: 'confickerWarn', confickerRevive: 'confickerAttack', miraiWarning: 'miraiWarn', miraiFire: 'miraiAttack',
    krakenWarn: 'krakenWarn', krakenAttack: 'krakenAttack', krakenCut: 'krakenCut',
    vaccinePatch: 'vacPatch', mirrorOpen: 'mirrorHeat', bladeOrbit: 'bladeOrbit', synergy: 'synergy', synergyBolt: 'synergyBolt', synergyFrost: 'synergyFrost', synergyLink: 'synergyLink', mainTrait: 'mainTrait', lovebugStagger: 'lovebugStagger', stuxnetControl: 'stuxnetControl', wannacryUnlock: 'wannacryUnlock', coderedShotWarning: 'coderedShotWarning', miraiShotWarning: 'miraiShotWarning', cryoLine: 'cryoLine'
  };
  function o488(name, duration, level, gap, priority, fn, reverb) {
    D[name] = { n: 1, d: duration, lv: level, rv: reverb || 0, gap: gap, late: 0, max: /Warn$/.test(name) ? 1 : 2, pri: priority, vr: 0, f: fn };
  }
  o488('krakenWarn', .9, -20, .7, 8, function(k,t) { k.tone(t,{f:260,f2:520,ft:.7,d:.8,g:.4}); });
  o488('krakenAttack', .6, -21, .3, 7, function(k,t) { k.noise(t,{bp:[900,350,.3,2],d:.4,g:.7}); k.boom(t,100,45,.35,.7); });
  o488('krakenCut', .5, -22, .15, 7, function(k,t) { k.metal(t,440,.3,.6,5); k.noise(t,{hp:1500,d:.12,g:.5}); });
  o488('lovebugWarn', .72, -20, .7, 8, function(k,t) { k.bell(t, 81, .28, .6); k.bell(t+.18, 85, .28, .5); k.tone(t+.37,{f:1120,f2:1020,d:.18,g:.26}); });
  o488('lovebugAttack', .65, -21, .3, 6, function(k,t) { k.noise(t,{hp:1800,d:.055,g:.8}); k.noise(t,{bp:[1600,600,.12,1],d:.15,g:.55}); k.bits(t+.04,12,.3,1300,4000,.25,.025); });
  o488('chernobylWarn', .9, -19, .7, 8, function(k,t) { [0,.22,.38,.49,.57,.63].forEach(function(u){k.noise(t+u,{hp:3000,d:.014,g:.6});}); k.tone(t,{w:'square',f:115,a:.02,h:.45,d:.3,lp:500,g:.4}); });
  o488('chernobylAttack', 1.5, -19, .4, 6, function(k,t) { k.noise(t,{lp:[3400,110,.38,1],d:.8,dr:3,g:.9}); k.boom(t,130,32,1.25,1); k.wide(t+.06,{a:.05,lp:[800,90,1,1],d:1.15,g:.55}); }, 2);
  o488('stuxnetWarn', .9, -20, .7, 8, function(k,t) { k.tone(t,{w:'sawtooth',f:165,f2:145,ft:.65,a:.01,h:.45,d:.35,lp:1000,g:.55}); k.tone(t+.42,{w:'triangle',f:330,f2:242,ft:.3,d:.3,g:.3}); });
  o488('stuxnetAttack', .8, -21, .3, 6, function(k,t) { k.crunch(t,.44,1100,.8); [0,.09,.18,.27,.36].forEach(function(u,i){k.metal(t+u,300+i*70,.17,.22,4,i%2?.5:-.5);}); });
  o488('wannacryWarn', .7, -21, .7, 8, function(k,t) { [0,.18,.36].forEach(function(u,i){k.metal(t+u,700-i*85,.1,.4,4);}); });
  o488('wannacryAttack', .7, -20, .3, 6, function(k,t) { k.noise(t,{lp:[2100,400,.07,1],d:.12,g:.75}); k.metal(t,155,.55,.6,7); k.boom(t,105,55,.3,.7); }, 1);
  o488('slammerWarn', .3, -21, .7, 8, function(k,t) { k.tone(t,{w:'triangle',f:320,f2:2800,ft:.09,d:.14,g:.7}); });
  o488('slammerAttack', .5, -22, .3, 6, function(k,t) { k.noise(t,{bp:[600,4800,.12,1],d:.19,g:.7,p:-.7}); [0,.06,.12,.18].forEach(function(u){k.noise(t+u,{hp:2400,d:.018,g:.55});}); });
  o488('coderedWarn', .8, -20, .7, 8, function(k,t) { k.tone(t,{w:'square',f:220,f2:700,ft:.55,a:.008,h:.42,d:.2,lp:[600,2400,.55,1],g:.55}); });
  o488('coderedAttack', .6, -21, .3, 6, function(k,t) { k.tone(t,{w:'sawtooth',f:300,f2:1100,ft:.3,d:.38,g:.4,p:-.65}); k.tone(t,{w:'triangle',f:1200,f2:260,ft:.3,d:.38,g:.5,p:.65}); });
  o488('confickerWarn', .65, -26, .7, 8, function(k,t) { [0,.055,.13,.21,.3,.42].forEach(function(u,i){k.noise(t+u,{bp:[3200+i*200,1800,.025,3],d:.035,g:.45,p:i%2?.5:-.5});}); });
  o488('confickerAttack', .8, -21, .3, 6, function(k,t) { k.noise(t,{hp:2200,d:.018,g:.3}); k.noise(t,{a:.25,bp:[300,3500,.35,1],h:.08,d:.13,g:.65}); k.tone(t,{f:170,f2:1200,ft:.42,a:.13,d:.42,g:.5}); k.noise(t+.4,{hp:2500,d:.07,g:.5}); });
  o488('miraiWarn', .7, -21, .7, 8, function(k,t) { [0,.12,.24,.36].forEach(function(u,i){k.tone(t+u,{w:'square',f:660+i*120,h:.025,d:.04,g:.45});}); });
  o488('miraiAttack', .6, -21, .3, 6, function(k,t) { [0,.045,.09,.14,.2].forEach(function(u,i){k.noise(t+u,{hp:1800+i*250,d:.025,g:.65}); k.tone(t+u,{w:'square',f:1600-i*180,f2:250,d:.045,g:.35});}); });
  o488('wBulwarkAbsorb', .35, -27, .1, 3, function(k,t) { k.tone(t,{f:900,f2:460,d:.16,g:.55}); k.noise(t,{bp:[1600,800,.1,3],d:.1,g:.32}); });
  o488('wBulwarkFire', .5, -24, .1, 4, function(k,t) { k.tone(t,{f:900,f2:460,d:.16,g:.45}); k.noise(t+.03,{bp:[1400,400,.18,2],d:.22,g:.6}); k.boom(t+.03,160,60,.28,.5); });
  o488('wAegis', .9, -20, .1, 5, function(k,t) { D.wBulwarkFire.f(k,t); k.tone(t+.05,{w:'sawtooth',f:700,f2:55,ft:.5,d:.65,lp:1200,g:.45}); k.boom(t,100,35,.65,.8); }, 2);
  o488('wNano', .4, -29, .12, 2, function(k,t) { [0,.04,.09].forEach(function(u,i){k.tone(t+u,{f:1400+i*320,f2:2000+i*260,d:.055,g:.4});}); });
  o488('wMineHit', .5, -24, .1, 4, function(k,t) { k.noise(t,{lp:[2000,220,.12,1],d:.2,g:.8}); k.boom(t,170,58,.3,.8); });
  o488('wHunterMine', .9, -20, .1, 5, function(k,t) { D.wMineHit.f(k,t); k.noise(t+.06,{a:.03,bp:[500,2600,.25,1],d:.3,g:.45}); k.boom(t,110,36,.7,.7); }, 2);
  o488('wFog', .9, -24, .15, 5, function(k,t) { D.wNano.f(k,t); k.wide(t,{a:.08,lp:[2600,300,.6,1],d:.7,g:.45}); k.tone(t,{f:180,f2:70,d:.65,g:.35}); }, 1);
  o488('vacCapsule', .45, -26, .1, 3, function(k,t) { k.noise(t,{bp:[2200,1000,.04,2],d:.04,g:.4}); k.tone(t,{f:800,f2:1250,ft:.1,d:.16,g:.5}); });
  o488('vacSentry', .5, -25, .1, 3, function(k,t) { k.tone(t,{w:'square',f:780,d:.07,g:.4}); k.tone(t+.11,{w:'square',f:1170,d:.11,g:.4}); });
  o488('vacVcore', .55, -25, .1, 3, function(k,t) { k.tone(t,{f:1200,f2:450,ft:.2,d:.3,g:.5}); k.noise(t,{bp:[1400,400,.22,2],d:.25,g:.3}); });
  o488('vacRedbear', .55, -24, .1, 3, function(k,t) { k.boom(t,180,90,.25,.55); k.metal(t+.07,360,.3,.3,4); });
  o488('vacGoldguard', .55, -25, .1, 3, function(k,t) { k.metal(t,900,.38,.38,5); k.tone(t+.12,{f:1100,f2:1500,d:.15,g:.22}); }, 1);
  o488('vacPatch', .8, -20, .1, 4, function(k,t) { k.boom(t,150,42,.58,.8); k.noise(t,{hp:2500,d:.025,g:.35}); k.tone(t,{f:450,f2:1300,ft:.16,d:.25,g:.5}); k.tone(t+.16,{f:1500,d:.15,g:.25}); });
  o488('mirrorHeat', .6, -24, .1, 4, function(k,t) { k.noise(t,{hp:3500,d:.04,g:.6}); k.metal(t,1100,.4,.3,6); k.bits(t+.02,6,.2,2200,5200,.15,.03); }, 1);
  o488('bladeOrbit', .24, -34, .22, 2, function(k,t) { k.noise(t,{bp:[1200,3200,.08,1],d:.12,g:.5}); k.metal(t,900,.08,.15,3); });
  o488('synergy', .6, -24, .25, 4, function(k,t) { k.bell(t,76,.24,.4); k.bell(t+.14,83,.3,.4); });
  o488('synergyBolt', .2, -35, .18, 2, function(k,t) { k.noise(t,{hp:2400,d:.04,g:.5}); k.tone(t,{w:'square',f:1700,f2:500,d:.07,g:.25}); });
  o488('synergyFrost', .25, -35, .2, 2, function(k,t) { k.noise(t,{hp:4000,d:.07,g:.4}); k.fm(t,{f:2400,m:1.4,i:.5,d:.12,g:.2}); });
  o488('synergyLink', .24, -34, .18, 2, function(k,t) { k.tone(t,{f:750,f2:1400,d:.12,g:.4}); k.noise(t,{hp:3000,d:.045,g:.3}); });
  o488('mainTrait', .6, -23, .25, 4, function(k,t) { k.metal(t,440,.22,.35,4); k.tone(t+.1,{f:600,f2:1100,d:.3,g:.35}); });
  o488('grade', .7, -23, .5, 5, function(k,t) { k.bell(t,76,.25,.45); k.bell(t+.16,81,.32,.4); });
  o488('gradeS', 1, -21, .5, 6, function(k,t) { D.grade.f(k,t); k.bell(t+.32,88,.5,.4); k.bits(t+.25,8,.22,2400,4400,.13,.04); }, 1);
  o488('lovebugStagger', .45, -25, .2, 4, function(k,t) { k.bell(t,81,.15,.4); k.tone(t+.08,{f:950,f2:400,d:.2,g:.35}); });
  o488('stuxnetControl', .5, -25, .2, 4, function(k,t) { k.tone(t,{w:'sawtooth',f:220,f2:90,d:.3,lp:800,g:.45}); k.metal(t+.1,350,.2,.25,4); });
  o488('wannacryUnlock', .45, -25, .2, 4, function(k,t) { k.metal(t,620,.12,.35,4); k.metal(t+.1,930,.2,.3,4); });
  o488('coderedShotWarning', .45, -23, .3, 6, function(k,t) { k.tone(t,{w:'square',f:480,f2:850,ft:.25,d:.3,g:.4}); });
  o488('miraiShotWarning', .45, -23, .3, 6, function(k,t) { [0,.1,.2].forEach(function(u){k.tone(t+u,{w:'square',f:1250,h:.015,d:.035,g:.4});}); });
  o488('cryoLine', .3, -34, .22, 2, function(k,t) { k.noise(t,{hp:3600,d:.1,g:.4}); k.tone(t,{f:2100,f2:1300,d:.12,g:.22}); });
  var O488_VACCINES = { vac_capsule: 'vacCapsule', vac_sentry: 'vacSentry', vac_vcore: 'vacVcore', vac_redbear: 'vacRedbear', vac_goldguard: 'vacGoldguard' };
  var ARM_KILL = { evo_shatter_rail: 'wFrostRail', evo_arc_storm: 'wStorm', evo_plasma_swarm: 'wSwarm', evo_arc_laser: 'wArcLaser', weapon_mine: 'wMine', weapon_disc: 'wDisc', weapon_gatling: 'wGatling', weapon_nanite: 'wNano', weapon_bulwark: 'wBulwarkFire', evo_blade_storm: 'bladeOrbit', evo_hunter_mine: 'wHunterMine', evo_black_fog: 'wFog', evo_aegis: 'wAegis',
    awk_railgun: 'wFrostRail', awk_laser: 'wArcLaser', awk_plasma_shotgun: 'wPlasma', awk_chain_lightning: 'wZap', awk_homing_missile: 'wMissile', awk_cryo_cannon: 'wFreeze', awk_emp_cannon: 'wEmp', awk_mine: 'wMineHit', awk_disc: 'wDisc', awk_gatling: 'wGatling', awk_nanite: 'wNano', awk_bulwark: 'wAegis' };
  Audio.arm = function (A, ev, x) {
    var aid = String((ev && (ev.arm || ev.id || ev.src)) || ''), evo = aid.indexOf('evo_') === 0, awk = aid.indexOf('awk_') === 0, q;
    if (ev.t === 'lovebugEnvelope' && !ev.warning) return true;
    if (O488_EVENTS[ev.t]) { A.play(O488_EVENTS[ev.t], { x: x }); return true; }
    if (/^vaccine(Activate|Cleanse|Capture|Mark|Equip|Reflect)$/.test(ev.t)) { q = ev.t === 'vaccineReflect' ? 'vacGoldguard' : O488_VACCINES[ev.id]; if (q) A.play(q, { x: x }); return true; }
    switch (ev.t) {
      case 'grade': A.play(ev.grade === 'S' ? 'gradeS' : 'grade', { x: x }); return true;
      case 'kill': q = PG.ENEMIES && PG.ENEMIES[ev.type]; if (q && q.mass >= 8 && !q.boss) A.play('wreck', { x: x }); q = ARM_KILL[ev.arm || ev.src]; if (q) A.play(q, { x: x, gain: .3, pitch: String(ev.arm || ev.src || '').indexOf('awk_') === 0 ? 4 : 0 }); return false;
      case 'shotBlock': // 여럿을 한꺼번에 막아도 0.09초에 한 번만 작게
        q = A.ctx ? A.ctx.currentTime : 0; if (!(Math.abs(q - A._blockT) < 0.09)) { A._blockT = q; A.play('bounce', { x: x, gain: 0.25, pitch: 9 }); }
        return true;
      case 'mirrorSoak': // 거울이 삼킨 탄. 연사 때도 0.12초에 한 번, 과열에 가까울수록 높게
        q = A.ctx ? A.ctx.currentTime : 0; if (!(Math.abs(q - A._soakT) < 0.12)) { A._soakT = q; A.play('bounce', { x: x, gain: 0.3, pitch: -7 + 5 * Math.min(1, ev.n / ev.max) }); }
        return true;
      case 'minePlace': A.play('wMine', { x: x, pitch: awk ? 5 : evo ? -5 : 0, gain: evo || awk ? 1.15 : 1 }); return true;
      case 'mineHit': A.play(ev.hunter ? 'wHunterMine' : 'wMineHit', { x: x, pitch: awk ? 4 : 0 }); if (awk) A.play('wBurst', { x: x, gain: .35, pitch: 6 }); return true;
      case 'mineEnd': return true;
      case 'discLaunch': case 'discHit': A.play('wDisc', { x: x, gain: ev.t === 'discHit' ? .5 : .8, pitch: awk ? 5 : 0 }); if (awk) A.play('wTick', { x: x, gain: .35, pitch: 4 }); return true;
      case 'discEnd': return true;
      case 'gatlingShot': A.play('wGatling', { x: x, pitch: awk ? 4 : 0 }); if (awk) A.play('wTick', { x: x, gain: .25, pitch: 6 }); return true;
      case 'nanoInfect': case 'nanoSpawn': case 'nanoHit': A.play('wNano', { x: x, pitch: awk ? 5 : 0 }); if (awk) A.play('wTick', { x: x, gain: .25, pitch: 7 }); return true;
      case 'nanoEnd': case 'fogEnd': return true;
      case 'fogPlace': A.play('wFog', { x: x, gain: 1.15, pitch: -2 }); return true;
      case 'bulwarkAbsorb': A.play('wBulwarkAbsorb', { x: x, pitch: awk ? 5 : aid === 'evo_aegis' ? -4 : 0 }); if (aid === 'evo_aegis') A.play('wAegis', { x: x, gain: .25, pitch: 5 }); else if (awk) A.play('wTick', { x: x, gain: .3, pitch: 5 }); return true;
      case 'bulwarkFire': if (awk) { A.play('wAegis', { x: x, pitch: 5 }); A.play('wBulwarkFire', { x: x, gain: .4, pitch: 6 }); } else A.play('wBulwarkFire', { x: x }); return true;
      case 'aegisPulse': A.play('wAegis', { x: x, pitch: awk ? 5 : 0 }); if (awk) A.play('wBulwarkFire', { x: x, gain: .4, pitch: 6 }); return true;
      case 'railCharge': A.play('wCharge', { x: x, pitch: awk ? 6 : evo ? 4 : 0 }); return true;
      case 'rail': q = evo || !!ev.evo; if (Math.abs(ev.x) > 200 || Math.abs(ev.y) > 200) { A.play('wRail', { x: x, gain: 0.45, pitch: awk ? 8 : q ? 7 : 5 }); if (q || awk) A.play('wFrostRail', { x: x, gain: awk ? 0.45 : 0.7, pitch: awk ? 6 : 4 }); return true; } A.play('wRail', { x: x * 0.5, pitch: awk ? 5 : q ? 3 : 0 }); if (q) { A.play('wFrostRail', { x: x }); A.play('wFreeze', { x: x, gain: 0.45, pitch: 2 }); } else if (awk) A.play('wFrostRail', { x: x, gain: 0.45, pitch: 5 }); return true;
      case 'laserOn': if (awk) { A.play('wTick', { x: x, gain: 0.85, pitch: 10 }); A.play('wArcLaser', { x: x, gain: 0.4, pitch: 6 }); } else A.play(aid === 'evo_arc_laser' ? 'wArcLaser' : 'wTick', { x: x, gain: 0.8, pitch: 7 }); return true;
      case 'laserTick': q = aid === 'evo_arc_laser'; A.play('wLaser', { x: x * 0.5, gain: 0.7 + 0.5 * ev.heat, pitch: ev.heat * 12 + (awk ? 7 : q ? 5 : 0) }); if (q) A.play('wArcLaser', { x: x, gain: 0.42, pitch: 2 + ev.heat * 5 }); else if (awk) A.play('wTick', { x: x, gain: 0.35, pitch: 6 }); return true;
      case 'laserOff': return true;
      case 'plasma': A.play('wPlasma', { x: x, pitch: awk ? 4 : 0 }); if (awk) A.play('wBurst', { x: x, gain: 0.35, pitch: 6 }); return true;
      case 'zap': if (aid === 'evo_arc_laser') { A.play('wTick', { x: x, pitch: 4 }); A.play('wArcLaser', { x: x, gain: 0.35, pitch: 5 }); } else { A.play('wZap', { x: x, pitch: awk ? 4 : 0 }); if (awk) A.play('wEmp', { x: x, gain: 0.28, pitch: 8 }); } return true;
      case 'missile': A.play(ev.mode === 'swarm' ? 'wSwarm' : 'wMissile', { x: x, gain: ev.kid ? 0.5 : 1, pitch: ev.mode === 'swarm' ? 6 : awk ? 5 : ev.kid ? 8 : 0 }); if (awk) A.play('wTick', { x: x, gain: 0.3, pitch: 5 }); return true;
      case 'missileHit': A.play('wBurst', { x: x, gain: ev.kid ? 0.5 : ev.mode === 'swarm' ? 0.65 : 0.9, pitch: awk ? 5 : ev.mode === 'swarm' ? 4 : ev.kid ? 5 : 0 }); if (ev.mode === 'swarm') A.play('wPlasma', { x: x, gain: 0.55, pitch: 7 }); else if (awk) A.play('wRail', { x: x, gain: 0.22, pitch: 8 }); return true;
      case 'missileEnd': case 'fieldEnd': case 'thaw': return true;
      case 'frost': A.play('wCryo', { x: x, pitch: awk ? 4 : 0 }); if (awk) A.play('wFreeze', { x: x, gain: 0.4, pitch: 3 }); return true;
      case 'freeze': A.play('wFreeze', { x: x, pitch: awk ? 3 : 0 }); return true;
      case 'shatter': case 'frostBurst': A.play('wShatter', { x: x, gain: ev.t === 'shatter' ? 1 : 0.6, pitch: awk ? 3 : 0 }); return true;
      case 'empShell': A.play('wEmpShell', { x: x, pitch: awk ? 5 : ev.evo ? -4 : 0 }); if (ev.evo) A.play('wTick', { x: x, gain: 0.45, pitch: -2 }); return true;
      case 'field': if (ev.kind !== 'burn') { A.play(ev.kind === 'storm' ? 'wStorm' : 'wEmp', { x: x, pitch: awk ? 4 : 0 }); if (awk) A.play('wAegis', { x: x, gain: 0.3, pitch: 4 }); } return true;
      case 'stormTick': A.play('wTick', { x: x, pitch: -3 }); A.play('wZap', { x: x, gain: 0.25, pitch: -5 }); return true;
      case 'shieldBreak': A.play('wShield', { x: x }); return true;
      case 'evolve': A.play('wEvolve'); return true;
      case 'armUp': A.play('ocReady', { pitch: (ev.lv - 1) * 4 }); return true;
      case 'blast': if (ev.kind === 'shard' || ev.kind === 'missile') return true; if (ev.kind === 'zap') { A.play('wTick', { x: x, gain: 1.6, pitch: -5 }); return true; } return false;
      case 'hit':
        if (ev.kind === 'blade' || aid === 'evo_blade_storm') { A.play('bladeOrbit', { x: x, gain: 0.75, pitch: 4 }); A.play('wDisc', { x: x, gain: 0.45, pitch: -4 }); return true; }
        if (aid === 'evo_black_fog') { A.play('wFog', { x: x, gain: 0.45, pitch: -3 }); return true; }
        return !ev.crit && /^(laser|frost|burn|zap|empfield)$/.test(ev.kind || '');
    }
    return false;
  };
  Audio.names = Object.keys(D).filter(function (n) { return n[0] !== '_'; });
  Audio._t = { D: D, BANK: BANK, bake: bake, ms: function () { return BAKE_MS; }, Mixer: Mixer, Music: Music, AHEAD: AHEAD, room: function () { return ROOM; } }; // 시험용

  PG.Audio = Audio;
})(globalThis.PG = globalThis.PG || {});
