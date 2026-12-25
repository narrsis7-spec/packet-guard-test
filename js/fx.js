/* 패킷 가드 — 연출: 파티클, 고리, 숫자 팝, 번개, 잔상, 카메라 흔들림, 히트스탑.
   규칙(sim)에는 손대지 않는다. 사건을 받아 화면 쪽 반응만 만든다. */
(function (PG) {
  'use strict';
  var TAU = Math.PI * 2, rnd = Math.random;
  function rr(a, b) { return a + (b - a) * rnd(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function outCubic(t) { t = 1 - t; return 1 - t * t * t; }
  function outExpo(t) { return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t); }

  // 적 종류별 파편 색과 양
  var GORE = {
    spam_bot:    { c: [1.0, 0.24, 0.55], n: 7,  s: 6,  pow: 1 },
    bug_worm:    { c: [0.45, 1.0, 0.18], n: 9, s: 7,  pow: 1.2 },
    bug_mini:    { c: [0.50, 1.0, 0.25], n: 4, s: 5,  pow: 0.7 },
    crawler:     { c: [0.78, 0.30, 1.0], n: 10, s: 7,  pow: 1.2 },
    ddos_tank:   { c: [1.0, 0.36, 0.12], n: 26, s: 11, pow: 2.4 },
    cipher:      { c: [0.85, 0.30, 1.0], n: 14, s: 9,  pow: 1.6 },
    ransom_boss: { c: [1.0, 0.18, 0.40], n: 90, s: 15, pow: 5 }
  };

  var SPARK = 0, GLOW = 1, SMOKE = 2, PIXEL = 3, EMBER = 4, PUFF = 5, FLARE = 6, FLAKE = 7, HOOP = 8, JET = 9;
  var FLASH_GAP = 0.36; // 화면 전체 번쩍임은 이 간격보다 자주 나오지 않는다(초당 세 번 아래)
  var MAXP = 5200;

  function Fx() {
    this.p = new Array(MAXP);
    for (var i = 0; i < MAXP; i++) this.p[i] = { on: false, k: 0, x: 0, y: 0, vx: 0, vy: 0, dr: 0, t: 0, m: 1, s: 1, e: 0, r: 1, g: 1, b: 1, a: 1, q: 0, w: 0, h: 1, l: 0 }; // h: 불의 뜨거움·줄기 세기, l: 잔상 길이
    this.head = 0; this.alive = 0; this.camY = PG.C.CAM_Y; this.lite = 1; this.dim = 1; this.textK = 1; this.ux = 0; this.uy = -1; // textK: 숫자 크기, ux·uy: 화면 위쪽의 월드 방향
    // camY: 카메라 가운데 y(배치에 따라 다름), lite: 약한 기기에서 연출 입자를 줄이는 비율
    this.rings = []; this.pops = []; this.bolts = []; this.decals = []; this.corpses = []; this.flashes = []; this.ghosts = []; this.emps = []; this.zaps = []; this.beams = []; this.late = [];
    this.zoom0 = 1; this.stage = PG.StageBg ? new PG.StageBg() : null; // zoom0: 배치마다의 기본 확대
    this.reset();
  }

  Object.defineProperty(Fx.prototype, 'busy', { get: function () { return clamp((1 - this.dim) / 0.55, 0, 1); } }); // 붐빔 0~1(view가 dim을 정한다)

  Fx.prototype.reset = function () {
    for (var i = 0; i < MAXP; i++) this.p[i].on = false;
    this.rings.length = this.pops.length = this.bolts.length = this.decals.length = this.corpses.length = this.flashes.length = this.ghosts.length = this.emps.length = this.zaps.length = this.beams.length = this.late.length = 0;
    this.finale = null; this.glare = 0; this.coldT = 0; this.warnT = 0; this.lastFlash = -9; this.pulseCol = null; if (this.stage) this.stage.reset(); this.nicks = []; this.shieldHits = []; this.kills = []; this.booms = []; this.iced = {}; // 무기에 죽은 적의 자리, 그 처치 폭발, 얼어 있는 적 this.side = 1; this.trauma = 0; this.kx = this.ky = this.kvx = this.kvy = 0; this.punch = 0; this.punchV = 0; this.time = 0;
    this.stop = 0; this.stopCool = 0; this.slowmo = 0; this.slowRate = 1; this.panHold = 0;
    this.flash = [1, 1, 1, 0]; this.aberr = 0; this.glitch = 0; this.pulse = 0; this.danger = 0; this.boss = 0;
    this.comboHeat = 0; this.coreSq = 0; this.coreSqV = 0; this.coreFlash = 0; this.shotLights = 0;
    this.cam = { x: 0, y: this.camY, zoom: this.zoom0, rot: 0 };
  };

  // ---------- 카메라·시간 ----------
  Fx.prototype.shake = function (v) { this.trauma = Math.min(1, this.trauma + v); };
  Fx.prototype.kick = function (dx, dy) { this.kvx += dx; this.kvy += dy; };
  Fx.prototype.zoomPunch = function (v) { this.punchV += v; };
  // 히트스탑은 20~60ms. 너무 자주 멈춰 답답해지지 않게 쉬는 시간을 둔다(큰 것은 바로 통과). 더 긴 멈칫함은 slow로 낸다
  Fx.prototype.hitstop = function (ms, force) {
    ms = clamp(ms, 20, 60) / 1000;
    if (this.stopCool > 0 && !force) return;
    if (ms > this.stop) this.stop = ms;
    this.stopCool = ms + 0.16;
  };
  Fx.prototype.slow = function (sec, rate) { this.slowmo = sec; this.slowRate = rate; };
  Fx.prototype.screenFlash = function (r, g, b, a) { if (a > 0.05) { if (this.time - this.lastFlash < FLASH_GAP) return; this.lastFlash = this.time; } if (a > this.flash[3]) { this.flash[0] = r; this.flash[1] = g; this.flash[2] = b; this.flash[3] = a; } };

  // ---------- 만들기 ----------
  Fx.prototype.add = function (k, x, y, vx, vy, life, size, end, r, g, b, a, drag) {
    var o = this.p[this.head]; this.head = (this.head + 1) % MAXP;
    o.on = true; o.k = k; o.x = x; o.y = y; o.vx = vx; o.vy = vy; o.t = 0; o.m = life; o.s = size; o.e = end;
    o.r = r; o.g = g; o.b = b; o.a = a; o.dr = drag; o.q = rnd() * TAU; o.w = rr(-7, 7); o.h = 1; o.l = 0;
    return o;
  };
  // 불꽃. 넷 중 하나는 길게 끌리는 큰 줄기다
  Fx.prototype.sparks = function (x, y, ang, spread, n, sp0, sp1, r, g, b, life) {
    n = Math.ceil(n * this.lite * (1 - 0.45 * this.busy));
    for (var i = 0; i < n; i++) {
      var a = ang + rr(-spread, spread), s = rr(sp0, sp1), l = life * rr(0.5, 1.2), big = i % 4 === 0;
      this.add(SPARK, x, y, Math.cos(a) * s * (big ? 1.35 : 1), Math.sin(a) * s * (big ? 1.35 : 1), big ? l * 1.25 : l, big ? rr(3, 4.4) : rr(1.6, 3), 0, r, g, b, 1, 4.5).l = big ? 0.035 : 0;
    }
  };
  // 불길 덩이 n개: 하얗게 타올라 연기로 식는다. c는 불 색, heat 0이면 연기만
  Fx.prototype.fire = function (x, y, n, rad, sp, life, c, heat, a) {
    n = Math.max(1, Math.round(n * this.lite * (1 - 0.4 * this.busy)));
    for (var i = 0; i < n; i++) {
      var q = rnd() * TAU, s = sp * Math.sqrt(rnd()), k = rr(0.7, 1.25);
      this.add(PUFF, x + Math.cos(q) * rad * 0.35 * (i ? 1 : 0), y + Math.sin(q) * rad * 0.35 * (i ? 1 : 0), Math.cos(q) * s, Math.sin(q) * s, life * rr(0.75, 1.25), rad * k * 0.62, rad * k * 1.35, c[0], c[1], c[2], a == null ? 1 : a, 3).h = heat == null ? 1 : heat;
    }
  };
  Fx.prototype.flare = function (x, y, rad, life, r, g, b, a, cross, rot) { var o = this.add(FLARE, x, y, 0, 0, life, rad, rad * 0.55, r, g, b, a, 0); o.h = cross == null ? 0.5 : cross; o.w = 0; if (rot != null) o.q = rot; return o; };
  // 고리 하나를 툭 떨군다(레일·미사일 자취)
  Fx.prototype.hoop = function (x, y, r0, r1, life, th, r, g, b, a) { this.add(HOOP, x, y, 0, 0, life, r0, r1, r, g, b, a, 0).l = th; };
  // t초 뒤에 할 일(게임 시간)
  Fx.prototype.later = function (t, f) { this.late.push({ t: t, f: f }); };
  Fx.prototype.zap = function (x, y, r, d, c) { if (this.zaps.length > 26) this.zaps.shift(); this.zaps.push({ x: x, y: y, r: r, t: 0, d: d, c: c || [0.8, 1.6, 3.2] }); };
  Fx.prototype.ring = function (x, y, r0, r1, dur, thick, r, g, b, a) {
    if (this.rings.length > 90) this.rings.shift();
    this.rings.push({ x: x, y: y, r0: r0, r1: r1, t: 0, d: dur, th: thick, r: r, g: g, b: b, a: a, sh: 0, nz: 0 });
    return this.rings[this.rings.length - 1];
  };
  Fx.prototype.light = function (x, y, rad, dur, r, g, b) {
    if (this.flashes.length > 40) this.flashes.shift();
    this.flashes.push({ x: x, y: y, rad: rad, t: 0, d: dur, r: r, g: g, b: b });
  };
  Fx.prototype.decal = function (x, y, r, col) {
    if (this.decals.length > 70) this.decals.shift();
    this.decals.push({ x: x, y: y, r: r, t: 0, d: 14, q: rnd(), c: col });
  };
  Fx.prototype.pop = function (o) {
    if (this.pops.length > 70) this.pops.shift();
    if (o.up) { o.x += this.ux * o.up; o.y += this.uy * o.up; }
    o.t = 0; o.x0 = o.x; o.y0 = o.y; this.pops.push(o); return o;
  };
  // 물리 파편: 바닥·벽에 실제로 튕긴다
  Fx.prototype.debris = function (w, x, y, vx, vy, n, size, pow, c) {
    if (!w || !w.spawnDebris) return;
    n = Math.round(n * this.lite);
    for (var i = 0; i < n; i++) {
      var a = rnd() * TAU, s = rr(60, 330) * (0.6 + pow * 0.35), hot = rnd() < 0.35;
      var d = w.spawnDebris({
        x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, z: rr(4, 22),
        vx: Math.cos(a) * s + vx * 0.45, vy: Math.sin(a) * s + vy * 0.45, vz: rr(120, 420) * (0.8 + pow * 0.12),
        a: rnd() * TAU, va: rr(-16, 16), size: size * rr(0.45, 1.25), kind: (rnd() * 4) | 0,
        r: hot ? c[0] : 0.24 + c[0] * 0.12, g: hot ? c[1] : 0.30 + c[1] * 0.08, b: hot ? c[2] : 0.40 + c[2] * 0.08, life: rr(2.2, 4.6)
      });
      if (d) d.img = null;
    }
  };
  // 그림 부품: 몸에 붙어 있던 자리에서 떨어져 나와 회전하며 튕긴다(<적 id>_debris 시트가 있을 때)
  Fx.prototype.partSheet = function (type) { var d = PG.ENEMIES[type]; return this.at && this.at.sheet(((d && d.sheet) || type) + '_debris'); };
  Fx.prototype.parts = function (w, o) {
    var sh = this.partSheet(o.type); if (!sh || !sh.meta.parts || !w.spawnDebris) return;
    var d0 = PG.ENEMIES[o.type], body = this.at.sheet((d0 && d0.sheet) || o.type), cw = o.r / body.meta.radius, k = cw / body.meta.frameWidth, ca = Math.cos(o.a), sa = Math.sin(o.a);
    var boss = o.type === 'ransom_boss', mini = o.type === 'bug_mini', l = sh.meta.parts, pow = (GORE[o.type] || GORE.spam_bot).pow;
    for (var i = 0; i < l.length; i++) {
      if (mini && i % 3) continue;
      var p = l[i], f = sh.frames[p.frame], ox = p.offset[0] * cw, oy = p.offset[1] * cw, m = Math.sqrt(p.mass || 1);
      if (!f) continue;
      var x = ox * ca - oy * sa, y = ox * sa + oy * ca, a = Math.atan2(y, x) + rr(-0.5, 0.5), s = rr(150, 340) * (0.8 + pow * 0.16) / m;
      var d = w.spawnDebris({
        x: o.x + x, y: o.y + y, z: rr(2, 12), vx: Math.cos(a) * s + o.vx * 1.1, vy: Math.sin(a) * s + o.vy * 1.1, vz: rr(230, 480) * (0.9 + pow * 0.09) / Math.sqrt(m),
        a: o.a, va: rr(5, 15) * (rnd() < 0.5 ? -1 : 1) / m, size: sh.meta.frameWidth * k, kind: 9, r: 1, g: 1, b: 1, life: boss ? rr(6, 9) : rr(3.2, 5.5)
      });
      if (!d) continue;
      d.img = f; d.rad = p.radius || 0.3; d.lz = 1; d.col = (GORE[o.type] || GORE.spam_bot).c;
    }
  };
  // 부품이 바닥이나 벽에 세게 닿으면 불꽃이 튄다
  Fx.prototype.partSparks = function (w) {
    var l = w.debris.items, n = 0;
    for (var i = 0; i < l.length; i++) {
      var d = l[i]; if (!d.alive || !d.img) continue;
      if ((d.lz < -170 && d.vz > 0 || d.lx * d.vx < -4000 || d.ly * d.vy < -4000) && n < 5) { n++; this.sparks(d.x, d.y, 0, Math.PI, 4, 60, 240, 2.4, 1.5, 0.6, 0.2); }
      d.lz = d.vz; d.lx = d.vx; d.ly = d.vy;
    }
  };

  Fx.prototype.explode = function (x, y, pow, c, big) {
    var i, L = this.lite * (1 - 0.35 * this.busy), n = Math.round(10 + pow * 13 + this.comboHeat * 8), hot = [2.1 + c[0] * 0.5, 0.80 + c[1] * 0.75, 0.10 + c[2] * 0.42], g, z = this.dazzle(0.25 + pow * 0.25);
    this.flare(x, y, 58 + pow * 46, 0.09 + pow * 0.02, 0.9 + c[0] * 0.8, 0.8 + c[1] * 0.8, 0.7 + c[2] * 0.8, 0.25 + 0.65 * z, 0.7);
    this.fire(x, y, 2 + pow * 2.6, 24 + pow * 15, 70 + pow * 46, 0.34 + pow * 0.07, hot, 1);
    this.fire(x, y, 1 + pow * 1.5, 26 + pow * 15, 46 + pow * 26, 0.7 + pow * 0.12, hot, 0.5, 0.42);
    this.sparks(x, y, 0, Math.PI, n, 140, 460 + pow * 140, c[0] * 2.8 + 0.3, c[1] * 2.8 + 0.3, c[2] * 2.8 + 0.3, 0.42 + pow * 0.07);
    this.sparks(x, y, 0, Math.PI, Math.round(n * 0.45), 240, 700 + pow * 130, 3.0, 2.5, 1.8, 0.3);
    for (i = 0; i < (3 + pow * 4) * L; i++) { var a0 = rnd() * TAU, s0 = rr(80, 280) * (0.7 + pow * 0.25); this.add(EMBER, x, y, Math.cos(a0) * s0, Math.sin(a0) * s0, rr(0.35, 0.9), rr(5, 9) * (0.8 + pow * 0.15), 1, hot[0] * 1.2, hot[1] * 1.1, hot[2], 0.9, 2.6); }
    for (i = 0; i < (3 + pow * 3) * L; i++) { var a2 = rnd() * TAU, s2 = rr(60, 280); this.add(PIXEL, x, y, Math.cos(a2) * s2, Math.sin(a2) * s2, rr(0.35, 0.8), rr(4, 8), 0, c[0] * 2, c[1] * 2, c[2] * 2, 1, 3); }
    if (!this.finale || this.finale.t > 2) { g = this.ring(x, y, 8, 46 + pow * 40, 0.24 + pow * 0.05, 6 + pow * 3, c[0] * 1.7 + 0.5, c[1] * 1.7 + 0.45, c[2] * 1.7 + 0.45, 0.85); g.nz = 1 + rnd() * 7; } // 보스 격파 동안은 큰 고리만 남긴다
    this.light(x, y, 190 + pow * 105, 0.32 + pow * 0.07, hot[0] * 0.8 * z, hot[1] * 0.8 * z, hot[2] * 0.8 * z);
    if (pow > 1.1 || rnd() < 0.5) this.decal(x, y, 30 + pow * 20, c);
    if (big) { g = this.ring(x, y, 20, 220 + pow * 75, 0.55, 20, 2.4, 1.9, 1.6, 0.9); g.sh = 1.2; g.nz = 3; }
  };

  // 빛 예산: 짧은 사이에 터짐이 겹칠수록 새 빛을 약하게 해, 같은 자리가 자꾸 번쩍이지 않게 한다. 돌려주는 값을 빛 세기에 곱한다
  Fx.prototype.dazzle = function (w) { var k = 1 / (1 + this.glare * (this.calm ? 3 : 1.5)); this.glare = Math.min(4, this.glare + w); return k; };

  // 총구: 무기마다 다른 불꽃. kind는 sim의 shot 사건과 같다
  var MUZ = {
    packet: { c: [0.5, 1.9, 2.8], L: 58, W: 15, f: 34 }, rail: { c: [1.1, 1.4, 3.4], L: 104, W: 17, f: 56 }, drone: { c: [0.5, 2.2, 2.2], L: 30, W: 9, f: 19 }, rapid: { c: [3.0, 1.4, 0.3], L: 70, W: 17, f: 40 }
  };
  Fx.prototype.muzzle = function (x, y, a, kind, m) {
    m = m || MUZ[kind] || MUZ.packet; var c = m.c, o = this.add(JET, x, y, 0, 0, 0.085, m.L, m.W, c[0], c[1], c[2], 1, 0), i; o.q = a; o.w = 0;
    this.flare(x, y, m.f, 0.07, c[0], c[1], c[2], 0.95, 0.35, a);
    this.sparks(x, y, a, 0.30, 3, 200, 520, c[0] * 1.1, c[1] * 1.1, c[2] * 1.1, 0.15);
    this.light(x + Math.cos(a) * 30, y + Math.sin(a) * 30, 90 + m.f * 3.2, 0.10, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5);
    if (kind === 'rail') { this.hoop(x + Math.cos(a) * 14, y + Math.sin(a) * 14, 5, 34, 0.18, 3.5, c[0], c[1], c[2], 0.9); for (i = -1; i < 2; i += 2) { o = this.add(JET, x, y, 0, 0, 0.09, 40, 8, c[0], c[1], c[2], 0.8, 0); o.q = a + i * 1.9; o.w = 0; } }
    if (kind !== 'drone' && rnd() < 0.5) this.add(PUFF, x, y, Math.cos(a) * 60, Math.sin(a) * 60, 0.4, 8, 22, 0.4, 0.5, 0.6, 0.28, 2).h = 0;
  };
  // 날아가는 탄이 떨구는 자취. d만큼 갈 때마다 view가 부른다
  Fx.prototype.trail = function (kind, x, y, a) {
    var s, q;
    if (kind === 'rail') { q = a + (rnd() < 0.5 ? 1 : -1) * rr(1.2, 1.9); this.add(SPARK, x, y, Math.cos(q) * 90, Math.sin(q) * 90, 0.22, 2, 0, 0.9, 1.4, 3.4, 0.8, 3); }
    else if (kind === 'crit') { q = a + Math.PI + rr(-0.5, 0.5); s = rr(20, 90); this.add(EMBER, x, y, Math.cos(q) * s, Math.sin(q) * s, rr(0.22, 0.42), rr(5, 9), 1, 2.8, 1.2, 0.2, 0.9, 2); }
    else if (kind === 'plasma') { this.add(PUFF, x, y, rr(-14, 14), rr(-14, 14), rr(0.2, 0.34), 8, 3, 2.6, 0.6, 2.7, 0.7, 1).h = 0.7; }
    else if (kind === 'foe') this.add(EMBER, x, y, rr(-12, 12), rr(-12, 12), 0.26, 6, 1, 2.2, 0.3, 0.25, 0.6, 2);
    else { q = a + Math.PI + rr(-0.35, 0.35); s = rr(20, 70); this.add(PIXEL, x + rr(-3, 3), y + rr(-3, 3), Math.cos(q) * s, Math.sin(q) * s, rr(0.18, 0.34), rr(2.4, 4.4), 0, 0.4, 1.9, 2.6, 1, 2); }
  };

  // 연사 중에 튀는 탄피
  Fx.prototype.casing = function (o) { var a = o.a + Math.PI / 2 * (rnd() < 0.5 ? 1 : -1) + rr(-0.3, 0.3), s = rr(80, 170); this.add(PIXEL, o.x, o.y, Math.cos(a) * s, Math.sin(a) * s, rr(0.35, 0.6), 5, 2, 1.8, 1.0, 0.25, 1, 3); };

  // ---------- 적 하나의 화면 상태(찌그러짐 스프링) ----------
  Fx.prototype.vis = function (e) {
    return e._v || (e._v = { s: 0, v: 0, ax: 0, fl: 0, fc: 0, pop: null, seed: rnd() * 10, in: 0 });
  };
  Fx.prototype.squash = function (e, amt, ang) { var v = this.vis(e); v.v += amt * 26; v.ax = ang; };

  // ---------- 사건 처리 ----------
  Fx.prototype.event = function (ev, sim) {
    var w = sim.world, C = PG.COL, a, i, e, c, pow, o, s; if (this.stage) this.stage.event(ev, sim);
    switch (ev.t) {
      case 'shot':
        this.muzzle(ev.x, ev.y, ev.a, ev.kind === 'packet' && sim.oc.rapid_fire && sim.oc.rapid_fire.on > 0 ? 'rapid' : ev.kind);
        if (ev.kind !== 'drone') { this.coreSqV -= 0.45; o = ev.kind === 'rail' ? 15 : 9; this.kvx -= Math.cos(ev.a) * o; this.kvy -= Math.sin(ev.a) * o; }
        break;
      case 'hit': {
        a = Math.atan2(ev.ny, ev.nx);
        if (this.armHit && this.armHit(ev, this.find(sim, ev.id))) break; // 무기는 저마다의 명중(js/weapon-view.js)
        if (ev.crit) {
          this.flare(ev.x, ev.y, 104, 0.13, 3.0, 1.9, 0.6, 1, 1.0, a + 0.4); this.fire(ev.x, ev.y, 3, 24, 90, 0.26, [3.0, 1.3, 0.3], 1);
          this.sparks(ev.x, ev.y, a, 0.8, 13, 180, 760, 3.0, 1.9, 0.5, 0.36); this.sparks(ev.x, ev.y, a, Math.PI, 6, 90, 300, 3.0, 2.4, 1.4, 0.24);
        } else {
          this.flare(ev.x, ev.y, 34, 0.08, 1.2, 2.3, 2.8, 0.95, 0.25); this.sparks(ev.x, ev.y, a, 0.75, 6, 130, 430, 0.8, 2.2, 2.8, 0.24);
          o = this.ring(ev.x, ev.y, 3, 24, 0.14, 3, 0.7, 1.9, 2.4, 0.7);
          for (i = 0; i < 2; i++) { o = a + rr(-1, 1); s = rr(60, 190); this.add(PIXEL, ev.x, ev.y, Math.cos(o) * s, Math.sin(o) * s, rr(0.2, 0.4), rr(3, 5), 0, 0.6, 2.0, 2.5, 1, 3); }
        }
        e = this.find(sim, ev.id);
        if (e) {
          var v = this.vis(e); v.fl = 1; v.fc = ev.crit ? 1 : 0;
          this.squash(e, (ev.crit ? 0.42 : 0.2) * (e.type === 'ransom_boss' ? 0.22 : e.type === 'ddos_tank' ? 0.5 : 1), a);
        }
        if (ev.kind === 'arc') { // 방화벽에 덴 적: 닿은 자리가 달아오르고 불똥이 바깥으로 튄다
          this.fire(ev.x, ev.y, 3, 20, 80, 0.36, [3.0, 1.1, 0.2], 1); this.sparks(ev.x, ev.y, a, 0.9, 9, 160, 480, 2.8, 1.3, 0.3, 0.32); this.ring(ev.x, ev.y, 4, 38, 0.2, 5, 2.6, 1.2, 0.3, 0.9); this.light(ev.x, ev.y, 120, 0.16, 1.5, 0.7, 0.15);
        }
        if (ev.armor && !ev.crit) this.sparks(ev.x, ev.y, a, 0.5, 3, 200, 480, 2.4, 1.9, 1.0, 0.2);
        if (ev.crit) {
          o = this.ring(ev.x, ev.y, 6, 74, 0.24, 10, 2.8, 1.6, 0.4, 0.95); o.nz = 1 + rnd() * 5; o.sh = 0.35;
          this.light(ev.x, ev.y, 230, 0.2, 2.0, 1.1, 0.3);
          this.shake(0.10);
          this.hitstop(ev.type === 'ransom_boss' ? 40 : 28);
        } else if (ev.type === 'ransom_boss' && rnd() < 0.10) this.hitstop(20);
        this.number(ev, e);
        break;
      }
      case 'kill':
        c = GORE[ev.type] || GORE.spam_bot; pow = c.pow;
        if (ev.type !== 'ransom_boss') {
          if (!this.armKill || !this.armKill(ev, pow)) this.explode(ev.x, ev.y, pow, c.c, pow > 2);
          this.debris(w, ev.x, ev.y, ev.vx || 0, ev.vy || 0, Math.round(c.n * (1 + this.comboHeat * 0.5) * (this.partSheet(ev.type) ? 0.5 : 1)), c.s, pow, c.c);
          this.corpse(ev);
          this.shake(pow > 2 ? 0.55 : 0.06 + pow * 0.045);
          if (pow > 2) { // 탱커: 속에 든 것이 잇달아 터진다
            this.hitstop(60, true); this.aberr = Math.max(this.aberr, 0.8); this.zoomPunch(0.35);
            for (i = 1; i < 4; i++) (function (f, x, y, q) { f.later(0.09 * q, function () { f.explode(x, y, 1.1, [1, 0.5, 0.15], false); f.shake(0.14); }); })(this, ev.x + rr(-46, 46), ev.y + rr(-46, 46), i);
          }
          else if (ev.crit) this.hitstop(26);
        }
        break;
      case 'split':
        o = this.ring(ev.x, ev.y, 6, 104, 0.36, 14, 1.0, 2.4, 0.4, 0.95); o.nz = 2; this.fire(ev.x, ev.y, 4, 26, 130, 0.45, [0.8, 2.2, 0.3], 0.8);
        for (i = 0; i < 16; i++) { a = rnd() * TAU; o = rr(80, 300); this.add(EMBER, ev.x, ev.y, Math.cos(a) * o, Math.sin(a) * o, rr(0.3, 0.6), rr(5, 10), 0, 0.9, 2.1, 0.3, 0.9, 3.5); }
        this.shake(0.08);
        break;
      case 'bounce':
        a = Math.atan2(ev.ny, ev.nx);
        this.sparks(ev.x, ev.y, a, 1.0, ev.arc ? 14 : 7, 120, 460, 0.8, 2.4, 2.8, 0.26);
        this.ring(ev.x, ev.y, 3, ev.arc ? 52 : 30, 0.22, 5, 0.6, 2.0, 2.4, 0.9);
        this.light(ev.x, ev.y, 120, 0.15, 0.4, 1.3, 1.5);
        break;
      case 'chain': // 전기 연쇄: 굵은 번개가 튀고, 지나간 자리마다 한동안 지직거린다
        this.bolts.push({ pts: ev.pts, t: 0, d: 0.34, s: rnd() * 99 });
        for (i = 0; i + 1 < ev.pts.length; i += 2) {
          if (i) {
            this.sparks(ev.pts[i], ev.pts[i + 1], 0, Math.PI, 11, 140, 480, 1.2, 2.0, 3.4, 0.28); this.flare(ev.pts[i], ev.pts[i + 1], 92, 0.14, 1.2, 2.0, 3.6, 1, 0.8);
            o = this.ring(ev.pts[i], ev.pts[i + 1], 6, 58, 0.26, 9, 0.9, 1.6, 3.2, 0.9); o.nz = 1 + rnd() * 5; this.zap(ev.pts[i], ev.pts[i + 1], 44, 0.5);
          } else this.flare(ev.pts[0], ev.pts[1], 80, 0.12, 1.0, 1.9, 3.4, 0.9, 0.6);
          this.light(ev.pts[i], ev.pts[i + 1], 260, 0.3, 0.9, 1.4, 2.9);
        }
        this.shake(0.09); this.aberr = Math.max(this.aberr, 0.22);
        break;
      case 'pulse':
        c = ev.kind === 'cool' ? C.ice : ev.kind === 'boss' ? C.red : ev.kind === 'backup' ? C.green : ev.kind === 'firewall' ? C.amber : C.cyan;
        o = this.ring(ev.x, ev.y, 40, ev.r, 0.55, 30, c[0] * 2.2 + 0.2, c[1] * 2.2 + 0.2, c[2] * 2.2 + 0.2, 1); o.sh = 1.5; o.nz = 4;
        this.ring(ev.x, ev.y, 20, ev.r * 0.86, 0.66, 7, 1.7, 1.9, 2.1, 0.7);
        this.flare(ev.x, ev.y, Math.min(300, ev.r * 0.7), 0.16, c[0] * 2 + 0.5, c[1] * 2 + 0.5, c[2] * 2 + 0.5, 0.9, 0.9);
        if (ev.kind === 'card' || ev.kind === 'backup') this.emps.push({ x: ev.x, y: ev.y, r0: 40, r1: ev.r, t: 0, d: 0.55, c: c }); // EMP 고리: 둘레를 따라 전기가 기어 다닌다
        if (ev.kind === 'firewall') { this.fire(ev.x, ev.y, 1, 60, 0, 0.3, [2.6, 1.3, 0.3], 0.9, 0.5); for (i = 0; i < 18; i++) { a = i / 18 * TAU; this.add(JET, ev.x + Math.cos(a) * 120, ev.y + Math.sin(a) * 120, Math.cos(a) * 340, Math.sin(a) * 340, 0.34, 90, 20, 2.8, 1.2, 0.25, 0.9, 2).q = a; this.p[(this.head + MAXP - 1) % MAXP].w = 0; } }
        if (ev.kind === 'boss') { this.fire(ev.x, ev.y, 12, 60, 420, 0.6, [3, 0.5, 0.4], 1); this.decal(ev.x, ev.y, 150, [1, 0.2, 0.2]); }
        if (ev.kind === 'cool') { // 냉각: 서리가 바닥을 덮고 결정이 흩날린다
          this.coldT = 3.2;
          for (i = 0; i < 46 * this.lite; i++) { a = rnd() * TAU; o = rr(90, 760); s = rr(30, 150); this.later(o / 2300, (function (f, x, y, q, v) { return function () { f.add(FLAKE, x, y, Math.cos(q) * v, Math.sin(q) * v, rr(0.8, 1.9), rr(12, 26), rr(8, 16), 0.9, 1.7, 2.4, 0.95, 1.2).w = rr(-1.6, 1.6); }; })(this, Math.cos(a) * o * 1.15, Math.sin(a) * o * 0.56, a, s)); }
          for (i = 0; i < 12 * this.lite; i++) { a = i / 12 * TAU; o = this.add(PUFF, ev.x + Math.cos(a) * 90, ev.y + Math.sin(a) * 90, Math.cos(a) * 720, Math.sin(a) * 430, 0.9, 60, 150, 0.5, 0.9, 1.3, 0.30, 1.6); o.h = 0.0; }
          this.screenFlash(0.55, 0.85, 1, 0.14);
        } else for (i = 0; i < 46; i++) {
          a = i / 46 * TAU + rr(-0.05, 0.05); s = ev.r * rr(1.6, 2.9);
          this.add(SPARK, ev.x + Math.cos(a) * 60, ev.y + Math.sin(a) * 60, Math.cos(a) * s, Math.sin(a) * s, rr(0.3, 0.55), 3.4, 0, c[0] * 2.6, c[1] * 2.6, c[2] * 2.6, 0.9, 3.2).l = 0.03;
        }
        this.light(ev.x, ev.y, ev.r * 1.35, 0.5, c[0] * 2.0, c[1] * 2.0, c[2] * 2.0);
        this.shake(ev.kind === 'boss' ? 0.55 : 0.34); this.zoomPunch(ev.kind === 'boss' ? 0.5 : 0.36); this.coreSqV += 2.8;
        if (ev.kind === 'boss') this.hitstop(36, true);
        break;
      case 'fizzle': // 펄스에 지워진 핑
        this.ring(ev.x, ev.y, 4, 34, 0.24, 4, 0.6, 2.0, 2.4, 0.9); this.sparks(ev.x, ev.y, 0, Math.PI, 7, 80, 300, 1.6, 1.6, 2.4, 0.26);
        break;
      case 'blast':
        if (ev.kind === 'boom') { this.boom(ev); break; } if (ev.kind === 'shard' || ev.kind === 'missile') break; // 깨짐·미사일은 제 사건에서 그린다
        if (ev.kind === 'zap') { o = this.ring(ev.x, ev.y, 10, ev.r * 1.15, 0.3, 14, 1.8, 1.2, 3.4, 0.95); o.nz = 2; this.zap(ev.x, ev.y, ev.r * 0.8, 0.5, [1.9, 1.3, 3.4]); this.flare(ev.x, ev.y, ev.r, 0.13, 1.9, 1.3, 3.4, 0.8, 0.9); this.sparks(ev.x, ev.y, 0, Math.PI, 16, 220, 680, 1.9, 1.3, 3.4, 0.32); break; }
        // 과부하 버스트: 플라스마가 부풀었다 터진다
        o = this.ring(ev.x, ev.y, 10, ev.r * 1.15, 0.3, 16, 2.4, 0.9, 2.2, 0.95); o.nz = 1 + rnd() * 6; o.sh = 0.4;
        this.fire(ev.x, ev.y, 5, ev.r * 0.42, 190, 0.40, [2.6, 0.8, 2.6], 1); this.fire(ev.x, ev.y, 3, ev.r * 0.34, 120, 0.34, [3.0, 1.5, 0.4], 1);
        this.flare(ev.x, ev.y, ev.r * 1.3, 0.13, 2.8, 1.5, 2.6, 0.9, 0.7);
        this.sparks(ev.x, ev.y, 0, Math.PI, 16, 200, 620, 2.8, 1.3, 2.2, 0.32);
        this.light(ev.x, ev.y, ev.r * 2.8, 0.26, 1.7, 0.8, 1.6);
        this.shake(0.14);
        break;
      case 'ping':
        this.flare(ev.x, ev.y, 46, 0.14, 3, 0.7, 0.5, 0.95, 0.5); o = this.add(JET, ev.x, ev.y, 0, 0, 0.12, 48, 13, 3, 0.6, 0.4, 0.95, 0); o.q = ev.a; o.w = 0;
        this.sparks(ev.x, ev.y, ev.a, 0.5, 5, 80, 260, 2.6, 0.7, 0.5, 0.2);
        break;
      case 'coreHit':
        a = Math.atan2(ev.y, ev.x);
        if (ev.blocked) {
          this.sparks(ev.x, ev.y, a, 1.1, this.shieldHits.length < 3 ? 12 : 4, 120, 440, 2.4, 1.6, 0.4, 0.3);
          if (this.shieldHits.length < 3) this.ring(ev.x, ev.y, 6, 60, 0.26, 6, 1.4, 1.0, 0.25, 0.7); this.shieldHits.push({ a: a, t: 0, d: 0.4 });
        } else {
          pow = clamp(ev.dmg / 14, 0.15, 1.4);
          var big = ev.dmg >= 8 || sim.core.hp < sim.core.maxHp * 0.3;
          this.coreFlash = Math.max(this.coreFlash, big ? 1 : 0.45); this.coreSqV += 1.5 + pow * 5;
          this.nicks.push({ a: a, t: 0, d: 0.45, p: pow });
          this.sparks(ev.x, ev.y, a, 1.2, 10 + pow * 14, 120, 560, 2.8, 0.7, 0.4, 0.4); this.fire(ev.x, ev.y, 1 + pow * 2, 13 + pow * 8, 90, 0.28, [2.8, 0.9, 0.2], 1); this.flare(ev.x, ev.y, 40 + pow * 36, 0.10, 2.6, 0.8, 0.5, 0.9, 0.6);
          if (big) { this.ring(0, 0, PG.CORE.r, PG.CORE.r + 90 + pow * 70, 0.36, 10, 2.4, 0.5, 0.4, 0.8); this.light(0, 0, 420, 0.3, 1.6, 0.25, 0.2); }
          this.shake(big ? 0.16 + pow * 0.36 : 0.05 + pow * 0.2); this.kick(-Math.cos(a) * 260 * pow, -Math.sin(a) * 260 * pow);
          if (big) { this.aberr = Math.max(this.aberr, 0.35 + pow * 0.6); this.screenFlash(0.9, 0.08, 0.1, 0.10 + pow * 0.14); }
          if (pow > 0.8) { this.hitstop(44, true); this.glitch = Math.max(this.glitch, 0.45); }
        }
        break;
      case 'heal':
        if (ev.kind === 'repair' || ev.amount > 8) {
          this.ring(0, 0, 30, 170, 0.55, 14, 0.5, 2.2, 1.2, 0.9);
          for (i = 0; i < 26; i++) { a = rnd() * TAU; o = rr(70, 150); this.add(EMBER, Math.cos(a) * o, Math.sin(a) * o, -Math.cos(a) * o * 1.6, -Math.sin(a) * o * 1.6, rr(0.4, 0.7), rr(5, 9), 1, 0.5, 2.2, 1.1, 0.9, 0.6); }
          this.light(0, 0, 420, 0.5, 0.3, 1.5, 0.8);
          this.pop({ x: 0, y: 0, up: 84, vx: 0, vy: -150, g: 190, str: '+' + Math.round(ev.amount), size: 40, rot: 0, vr: 0, r: 0.4, gg: 1.7, b: 0.9, d: 1.0, crit: true });
        } else if (ev.amount >= 1) this.pop({ x: rr(-10, 10), y: rr(-10, 10), up: 74, vx: 0, vy: -90, g: 90, str: '+' + Math.round(ev.amount), size: 22, rot: 0, vr: 0, r: 0.4, gg: 1.5, b: 0.8, d: 0.8 });
        break;
      case 'revive': // 백업에서 되살아남: 화면이 깨졌다가 흩어진 조각이 코어로 되감긴다
        this.glitch = 1; this.aberr = 1.6; this.screenFlash(0.25, 1, 0.55, 0.5); this.shake(0.7); this.hitstop(60, true); this.slow(1.1, 0.3); this.zoomPunch(0.8);
        for (i = 0; i < 70; i++) { a = rnd() * TAU; o = rr(160, 420); this.add(i % 2 ? PIXEL : EMBER, Math.cos(a) * o, Math.sin(a) * o, -Math.cos(a) * o * 2.1, -Math.sin(a) * o * 2.1, rr(0.35, 0.6), rr(6, 11), 2, 0.5, 2.4, 1.2, 1, 0.4); }
        this.light(0, 0, 900, 0.9, 0.4, 2.2, 1.1);
        this.pop({ x: 0, y: 0, up: 96, vx: 0, vy: -120, g: 130, str: '+' + Math.round(ev.hp), size: 54, rot: 0, vr: 0, r: 0.4, gg: 1.8, b: 0.9, d: 1.4, crit: true });
        break;
      case 'lastStand': // 비상 차단: 아슬아슬한 순간을 늘려 보여 준다
        this.screenFlash(1, 0.62, 0.15, 0.45); this.shake(0.7); this.hitstop(60, true); this.slow(0.9, 0.35); this.zoomPunch(0.7); this.aberr = 1.2;
        this.light(0, 0, 900, 0.7, 2.2, 1.3, 0.35); break;
      case 'oc':
        c = { rapid_fire: C.amber, firewall: C.cyan, repair: C.green, cooling: C.ice }[ev.id] || C.cyan;
        this.zoomPunch(0.35); this.coreSqV += 4; this.shake(0.14);
        this.screenFlash(c[0], c[1], c[2], 0.16);
        o = this.ring(0, 0, 50, 260, 0.4, 14, c[0] * 2, c[1] * 2, c[2] * 2, 0.9); o.sh = 0.7;
        o.nz = 5; this.flare(0, 0, 230, 0.2, c[0] * 2.4 + 0.3, c[1] * 2.4 + 0.3, c[2] * 2.4 + 0.3, 0.9, 1);
        if (ev.id === 'rapid_fire') this.fire(0, 0, 9, 34, 260, 0.45, [3, 1.2, 0.25], 1);
        this.light(0, 0, 620, 0.5, c[0] * 2.2, c[1] * 2.2, c[2] * 2.2);
        break;
      case 'overheat':
        this.glitch = 0.7; this.screenFlash(1, 0.25, 0.05, 0.22); this.shake(0.4);
        for (i = 0; i < 30; i++) { a = rnd() * TAU; this.add(SMOKE, Math.cos(a) * 40, Math.sin(a) * 40, Math.cos(a) * 70, Math.sin(a) * 70, rr(0.8, 1.7), 20, 64, 0.3, 0.16, 0.12, 0.4, 1.4); }
        break;
      case 'bump':
        if (rnd() < 0.5) this.sparks(ev.x, ev.y, 0, Math.PI, 3, 60, 200, 2.0, 1.1, 0.6, 0.16);
        break;
      case 'wave': // 랙에 불이 바깥부터 차례로 들어오고 바닥으로 빛 고리가 지나간다
        this.glitch = Math.max(this.glitch, ev.boss ? 0.8 : 0.3); this.pulse = 1; this.pulseCol = ev.boss ? [1.2, 0.08, 0.10] : [0.08, 0.95, 1.3];
        c = ev.boss ? [2.6, 0.4, 0.4] : [0.5, 1.9, 2.4];
        for (i = 0; i < 3; i++) (function (f, q) { f.later(0.10 * q, function () { var g = f.ring(0, 0, 90, 1150, 0.9, 10 - q * 2, c[0], c[1], c[2], 0.75 - q * 0.18); g.nz = 2 + q; if (!q) g.sh = 0.7; }); })(this, i);
        for (i = 0; i < 30; i++) { a = rnd() * TAU; o = rr(150, 360); this.add(SPARK, Math.cos(a) * 90, Math.sin(a) * 90, Math.cos(a) * o * 3, Math.sin(a) * o * 3, rr(0.4, 0.8), 3, 0, c[0], c[1], c[2], 0.9, 2.4).l = 0.05; }
        this.light(0, 0, 1000, 0.8, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5); this.zoomPunch(0.4); this.shake(0.16);
        break;
      case 'waveClear': // 방어 성공: 초록빛 정화 물결, 흩어진 조각이 코어로 빨려 든다
        this.pulse = 1; this.pulseCol = [0.10, 1.25, 0.55];
        o = this.ring(0, 0, 60, 1150, 1.1, 34, 0.5, 2.3, 1.3, 0.95); o.sh = 1.2; o.nz = 3; if (!this.finale) this.ring(0, 0, 40, 900, 1.25, 8, 1.4, 2.4, 2.0, 0.8);
        this.flare(0, 0, 330, 0.3, 0.9, 2.6, 1.7, 1, 1.0); this.light(0, 0, 1500, 1.1, 0.4, 1.8, 1.1);
        for (i = 0; i < 80 * this.lite; i++) { a = rnd() * TAU; o = rr(260, 760); s = rr(0.55, 1.0); this.add(i % 3 ? PIXEL : SPARK, Math.cos(a) * o, Math.sin(a) * o * 0.6, -Math.cos(a) * o / s * 0.95, -Math.sin(a) * o * 0.6 / s * 0.95, s, rr(4, 8), 2, 0.5, 2.3, 1.4, 1, 0).l = 0.06; }
        this.zoomPunch(0.5); this.shake(0.2);
        break;
      case 'bossSpawn': // 보스 등장: 불이 꺼지고 붉은 경보. 들어오는 쪽 벽이 터져 나온다
        s = ev.x > 0 ? 1 : -1; this.warnT = 3.2; this.warnS = s; this.stomped = false;
        this.glitch = 1; this.shake(0.8); this.screenFlash(1, 0.05, 0.10, 0.34); this.aberr = 1.6; this.zoomPunch(-0.6); this.panTo = s * 210; this.panHold = 2.2; this.slow(1.1, 0.5); this.hitstop(60, true);
        this.pulse = 1; this.pulseCol = [1.4, 0.06, 0.08];
        this.light(s * PG.C.WALL_X, 0, 1000, 2.6, 3.0, 0.25, 0.3);
        for (i = 0; i < 2; i++) (function (f, q) { f.later(0.45 * q, function () { var g = f.ring(s * 940, 0, 120, 1300, 1.0, q ? 7 : 22, 2.8, 0.4, 0.35, q ? 0.4 : 0.9); g.nz = 2 + q; g.sh = q ? 0.6 : 1.3; f.shake(0.35); }); })(this, i);
        for (i = 0; i < 26; i++) { o = this.add(PUFF, s * rr(860, 930), rr(-190, 190), -s * rr(120, 460), rr(-80, 80), rr(0.9, 1.9), rr(30, 56), rr(80, 140), 2.6, 0.5, 0.3, 0.75, 1.5); o.h = i % 3 ? 0.35 : 0.9; }
        this.sparks(s * 900, 0, s > 0 ? Math.PI : 0, 1.1, 44, 300, 1100, 3, 0.9, 0.4, 0.7);
        this.debris(w, s * 870, 0, -s * 420, 0, 40, 13, 3, [1, 0.3, 0.25]);
        break;
      case 'bossPhase':
        this.glitch = 1; this.shake(0.9); this.hitstop(60, true); this.screenFlash(1, 0.1, 0.3, 0.32); this.aberr = 1.4;
        if (sim.boss) { e = sim.boss.b; o = this.ring(e.x, e.y, 60, 720, 0.7, 34, 2.8, 0.4, 0.7, 1); o.sh = 1.8; o.nz = 3; this.fire(e.x, e.y, 14, 70, 460, 0.7, [3, 0.6, 0.6], 1); this.flare(e.x, e.y, 420, 0.24, 3, 0.8, 0.9, 1, 1); this.sparks(e.x, e.y, 0, Math.PI, 40, 300, 1100, 3, 0.8, 0.7, 0.6); this.light(e.x, e.y, 900, 0.7, 2.8, 0.4, 0.5); for (i = 0; i < 6; i++) this.zap(e.x + rr(-120, 120), e.y + rr(-120, 120), 70, rr(0.4, 1.1), [3, 0.6, 1.2]); }
        break;
      case 'bossAttack':
        this.ring(ev.x, ev.y, 250, 90, 0.5, 14, 2.8, 0.5, 0.5, 0.95).nz = 2; this.light(ev.x, ev.y, 420, 0.5, 1.6, 0.2, 0.4);
        break;
      case 'lock': this.glitch = Math.max(this.glitch, 0.85); this.screenFlash(0.8, 0.1, 0.9, 0.18); break;
      case 'unlock': this.pulse = 1; break;
      case 'bossDie': this.bossDie(ev, w); break;
      case 'gold': // 채굴한 골드가 코어에서 튀어나온다
        if (ev.kind === 'mine') for (i = 0; i < 7; i++) { a = -Math.PI / 2 + rr(-0.9, 0.9); o = rr(120, 230); this.add(PIXEL, 0, -30, Math.cos(a) * o, Math.sin(a) * o, rr(0.5, 0.8), 8, 3, 2.2, 1.4, 0.3, 1, 2); }
        break;
      case 'combo':
        this.zoomPunch(0.16 + Math.min(0.3, ev.n * 0.004)); this.pulse = 1;
        if (ev.n >= 20) this.screenFlash(1, 0.6, 0.1, 0.07);
        break;
      case 'lost':
        this.explode(0, 0, 6, [0.4, 0.9, 1.0], true); this.debris(w, 0, 0, 0, 0, 90, 14, 5, [0.2, 0.9, 1.0]);
        this.shake(1); this.glitch = 1; this.aberr = 2; this.screenFlash(1, 0.9, 0.9, 0.8); this.slow(1.6, 0.25); this.hitstop(60, true);
        break;
    }
  };

  // 처치 폭발. 한 화면에 수십 개가 이어질 수 있어 먼저 온 몇 개만 다 그리고 나머지는 고리만 그린다. 빛은 dazzle로 나눠 써 번쩍임이 겹치지 않는다
  Fx.prototype.boom = function (ev) {
    var n = this.boomN = (this.boomN || 0) + 1, k = ev.r / 90, z, o, m = this.boomCol && this.boomCol(ev), c = m ? m.c : [2.6, 1.15, 0.3]; if (n > 14) return; // 무기로 잡았으면 그 무기 색으로 터진다
    o = this.ring(ev.x, ev.y, ev.r * 0.25, ev.r, 0.26, n > 6 ? 5 * k : 11 * k, c[0], c[1], c[2], 0.8); if (n > 6) return;
    z = this.dazzle(0.22); o.nz = 1 + rnd() * 6;
    this.fire(ev.x, ev.y, n > 3 ? 1 : 2, ev.r * 0.36, 90, 0.34, m ? c : [2.7, 1.0, 0.18], m && (m.k === 'ice' || m.k === 'frost') ? 0.2 : 1);
    this.flare(ev.x, ev.y, ev.r * 0.8, 0.10, c[0], c[1], c[2], 0.3 + 0.5 * z, 0.5);
    this.sparks(ev.x, ev.y, 0, Math.PI, 6, 200, 520, c[0] + 0.2, c[1] + 0.3, c[2] + 0.1, 0.26);
    this.light(ev.x, ev.y, ev.r * 1.8, 0.2, c[0] * 0.38 * z, c[1] * 0.38 * z, c[2] * 0.38 * z); this.shake(0.03 + 0.03 * k);
  };

  Fx.prototype.find = function (sim, id) {
    var l = sim.enemies; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null;
  };

  // 한 적에게 짧은 사이 들어간 피해는 숫자 하나로 모은다(화면이 숫자로 덮이지 않게)
  Fx.prototype.number = function (ev, e, tint) { // tint: 무기 색
    if (e && e.atk === 'dash') return; // 돌진 예고가 숫자에 묻히지 않게
   
    var v = e && this.vis(e), old = v && v.pop;
    if (old && old.t < (tint && /laser|frost|burn/.test(ev.kind) ? 0.3 : old.crit ? 0.2 : 0.16) && (old.crit || !ev.crit)) {
      old.val += ev.dmg; old.str = Math.round(old.val) + (old.crit ? '!' : ''); old.t = Math.min(old.t, 0.03); old.size = Math.min(old.crit ? 66 : 32, old.size + (ev.crit ? 4 : 1.2)); return;
    }
    if (old && old.t < 0.16) old.d = 0; // 치명타가 이어 나오면 작은 숫자는 물러난다
    var small = !ev.crit && ev.type && (ev.type === 'spam_bot' || ev.type === 'bug_mini'); this.side = -this.side;
    var c = ev.crit, big = clamp(ev.dmg / 40, 0, 1);
    var p = this.pop({
      x: ev.x + rr(-8, 8), y: this.ux ? ev.y : (e ? Math.min(ev.y, e.b.y) - Math.min(e.b.r, 60) * 0.7 : ev.y) - (c ? 26 : 10), up: this.ux ? (e ? Math.min(e.b.r, 60) * 0.9 : 0) + (c ? 26 : 10) : 0, vx: (ev.nx || 0) * 30 + this.side * rr(c ? 50 : 20, c ? 120 : 70), vy: c ? -300 : -220, g: c ? 720 : 600,
      str: Math.round(ev.dmg) + (c ? '!' : ''), val: ev.dmg, size: c ? 40 + big * 16 : (small ? 17 : 21) + big * 8, rot: c ? rr(-0.26, 0.26) : rr(-0.06, 0.06), vr: c ? rr(-0.5, 0.5) : 0,
      r: c ? 1.5 : 0.95, gg: c ? 1.05 : 1.05, b: c ? 0.16 : 1.15, d: c ? 0.85 : small ? 0.42 : 0.6, crit: c
    });
    if (tint && !c) { p.r = 0.45 + tint[0] * 0.28; p.gg = 0.45 + tint[1] * 0.28; p.b = 0.45 + tint[2] * 0.28; }
    if (v) v.pop = p;
  };

  Fx.prototype.corpse = function (ev) {
    if (this.corpses.length > 60) this.corpses.shift();
    this.corpses.push({ type: ev.type, x: ev.x, y: ev.y, vx: (ev.vx || 0) * 0.5, vy: (ev.vy || 0) * 0.5, a: ev.a == null ? Math.atan2(-ev.y, -ev.x) : ev.a, r: ev.r, t: 0, va: rr(-3, 3), d: 0.3, at: ev.type === 'ddos_tank' ? 0.17 : 0.095 });
  };

  // 보스 격파: 멈칫 → 몸에 금이 가며 빛줄기가 새고 둘레가 빨려 든다 → 큰 폭발
  Fx.prototype.bossDie = function (ev, w) {
    var i, a, s, type = ev.type || 'ransom_boss', c = (GORE[type] || GORE.ransom_boss).c, r = (PG.ENEMIES[type] || PG.ENEMIES.ransom_boss).r;
    this.flare(ev.x, ev.y, 520, 0.22, 3, 2.2, 1.8, 1, 1); this.explode(ev.x, ev.y, 3, c, false); this.debris(w, ev.x, ev.y, 0, 0, 40, 12, 4, c);
    this.corpses.push({ type: type, x: ev.x, y: ev.y, vx: 0, vy: 0, a: ev.a == null ? Math.atan2(-ev.y, -ev.x) : ev.a, r: r, t: 0, va: 0.25, d: 1.0, at: 0.62 });
    this.finale = { x: ev.x, y: ev.y, t: 0, at: 0.62, c: c, w: w, done: false, n: 0, q: rnd() * TAU };
    a = this.ring(ev.x, ev.y, 40, 520, 0.6, 16, 2.6, 0.9, 0.9, 0.9); a.sh = 1.4; a.nz = 2;
    this.light(ev.x, ev.y, 900, 0.8, 2.2, 0.8, 0.6);
    this.shake(0.8); this.screenFlash(1, 0.94, 0.88, 0.55); this.aberr = 1.6; this.glitch = 0.8; this.zoomPunch(0.9);
    this.hitstop(60, true); this.slow(1.5, 0.34);
    for (i = 0; i < 60; i++) { a = rnd() * TAU; s = rr(240, 460); this.add(i % 2 ? SPARK : EMBER, ev.x + Math.cos(a) * s, ev.y + Math.sin(a) * s, -Math.cos(a) * s * 1.75, -Math.sin(a) * s * 1.75, rr(0.4, 0.58), rr(4, 8), 2, 3, 1.2, 0.8, 1, 0).l = 0.08; }
  };
  Fx.prototype.blowBoss = function (F) {
    var i, a, s, o, x = F.x, y = F.y, f = this, c = F.c;
    this.glare = 0; this.explode(x, y, 6.5, c, false); this.explode(x, y, 5, [1, 0.6, 0.15], false); this.fire(x, y, 26, 110, 560, 1.0, [3.2, 1.1, 0.35], 1); this.fire(x, y, 16, 130, 330, 2.0, [2.4, 0.7, 0.3], 0.45, 0.7);
    this.debris(F.w, x, y, 0, 0, 150, 17, 6, c); this.debris(F.w, x, y, 0, 0, 70, 9, 6.5, [1, 0.7, 0.2]);
    this.flare(x, y, 900, 0.34, 3.4, 2.4, 1.8, 1, 1.2);
    for (i = 0; i < 2; i++) (function (q) { f.later(0.14 * q, function () { var g = f.ring(x, y, 40, 1500, 1.25, q ? 9 : 30, 2.8, 1.6 - q * 0.4, 1.1, q ? 0.5 : 1); g.sh = q ? 0.8 : 2; g.nz = 2 + q; }); })(i);
    this.sparks(x, y, 0, Math.PI, 120, 400, 1900, 3.2, 1.9, 0.9, 0.95);
    for (i = 0; i < 90 * this.lite; i++) { a = rnd() * TAU; s = rr(120, 900); o = this.add(EMBER, x, y, Math.cos(a) * s, Math.sin(a) * s, rr(1.2, 3.2), rr(5, 11), 1, 3, 1.2, 0.3, 1, 1.4); }
    this.decal(x, y, 230, [1, 0.45, 0.2]); this.light(x, y, 1700, 1.5, 3.4, 1.7, 1.0);
    s = Math.hypot(x, y) || 1; this.kvx -= x / s * 900; this.kvy -= y / s * 900;
    this.trauma = 1; this.screenFlash(1, 0.93, 0.84, 0.72); this.aberr = 2; this.glitch = 0.7; this.zoomPunch(1.3); this.hitstop(60, true); this.slowmo = Math.max(this.slowmo, 0.5);
    for (i = 0; i < 4; i++) (function (q, ax, ay) { f.later(0.30 + q * 0.27, function () { f.explode(ax, ay, 2.2, [1, 0.45, 0.25], false); f.shake(0.24); }); })(i, x + rr(-230, 230), y + rr(-190, 190));
  };

  // ---------- 갱신. gdt=게임 시간, rdt=실제 시간 ----------
  Fx.prototype.update = function (gdt, rdt, sim) {
    var i, o, k, n = 0;
    this.time += rdt; this.boomN = 0;
    if (this.stopCool > 0) this.stopCool -= rdt;
    for (i = 0; i < MAXP; i++) {
      o = this.p[i]; if (!o.on) continue;
      o.t += gdt; if (o.t >= o.m) { o.on = false; continue; }
      n++;
      if (o.dr) { k = Math.exp(-o.dr * gdt); o.vx *= k; o.vy *= k; }
      o.x += o.vx * gdt; o.y += o.vy * gdt; o.q += o.w * gdt;
      // 불꽃은 전장 벽에서 튕긴다
      if (o.k === SPARK) {
        if (o.x > PG.C.WALL_X && o.vx > 0 || o.x < -PG.C.WALL_X && o.vx < 0) o.vx *= -0.6;
        if (o.y > PG.C.WALL_Y && o.vy > 0 || o.y < -PG.C.WALL_Y && o.vy < 0) o.vy *= -0.6;
      }
    }
    this.alive = n;
    adv(this.rings, gdt); adv(this.bolts, gdt); adv(this.decals, gdt); adv(this.flashes, gdt); adv(this.nicks, gdt); adv(this.shieldHits, gdt); adv(this.ghosts, gdt); adv(this.emps, gdt); adv(this.zaps, gdt); adv(this.beams, gdt);
    for (i = this.late.length - 1; i >= 0; i--) if ((this.late[i].t -= gdt) <= 0) { o = this.late.splice(i, 1)[0]; o.f(); }
    this.glare *= Math.exp(-rdt * 1.6); if (this.coldT > 0) this.coldT -= gdt; if (this.warnT > 0) this.warnT -= rdt;
    this.cold = (this.cold || 0) + ((this.coldT > 0 ? Math.min(1, this.coldT) : 0) - (this.cold || 0)) * Math.min(1, gdt * 5);
    if (this.finale && this.finale.done) this.finale.t += gdt;
    if (this.finale && !this.finale.done) { o = this.finale; o.t += gdt; this.trauma = Math.max(this.trauma, 0.35 + 0.35 * o.t / o.at); if (o.t > (o.n + 1) * 0.19 && o.n < 2) { o.n++; this.explode(o.x + rr(-80, 80), o.y + rr(-80, 80), 1.3, [1, 0.5, 0.3], false); } if (o.t >= o.at) { o.done = true; this.blowBoss(o); } }
    if (sim && sim.boss && this.warnT > 0 && !this.stomped && Math.abs(sim.boss.b.x) < PG.C.WALL_X - 60) { // 보스가 벽을 넘어 들어선 순간
      this.stomped = true; o = sim.boss.b; this.shake(0.7); this.hitstop(60, true); k = this.ring(o.x, o.y, 90, 620, 0.7, 28, 2.8, 0.5, 0.4, 1); k.sh = 1.4; k.nz = 2; this.fire(o.x, o.y, 12, 60, 420, 0.8, [2.8, 0.6, 0.35], 0.6); this.light(o.x, o.y, 800, 0.6, 2.6, 0.4, 0.3); this.decal(o.x, o.y, 190, [1, 0.25, 0.2]); this.sparks(o.x, o.y, 0, Math.PI, 36, 250, 900, 3, 1, 0.5, 0.5);
    }
    for (i = this.corpses.length - 1; i >= 0; i--) { o = this.corpses[i]; o.t += gdt; o.x += o.vx * gdt; o.y += o.vy * gdt; o.a += o.va * gdt;
      if (!o.done && o.t >= o.at && sim) { o.done = true; this.parts(sim.world, o); }
      if (o.t >= o.d) this.corpses.splice(i, 1);
    }
    if (sim && gdt > 0) this.partSparks(sim.world);
    for (i = this.pops.length - 1; i >= 0; i--) {
      o = this.pops[i]; o.t += gdt; if (o.t >= o.d) { this.pops.splice(i, 1); continue; }
      o.vy += o.g * gdt; if (o.vy > 60) o.vy = 60; o.x += o.vx * gdt; o.y += o.vy * gdt; o.vx *= Math.exp(-2.5 * gdt); o.rot += o.vr * gdt;
    }
    // 찌그러짐 스프링
    var l = sim ? sim.enemies : [], v, h = Math.min(gdt, 1 / 30);
    for (i = 0; i < l.length; i++) {
      v = this.vis(l[i]); v.v += (-520 * v.s - 17 * v.v) * h; v.s = clamp(v.s + v.v * h, -0.42, 0.42);
      v.fl = Math.max(0, v.fl - gdt * 11); v.in = Math.min(1, v.in + gdt * 3.5);
    }
    h = Math.min(rdt, 1 / 30);
    this.coreSqV += (-340 * this.coreSq - 15 * this.coreSqV) * h; this.coreSq = clamp(this.coreSq + this.coreSqV * h, -0.25, 0.25);
    this.coreFlash = Math.max(0, this.coreFlash - rdt * 6);
    // 카메라: trauma²에 비례하는 흔들림 + 밀림 스프링 + 확대 튕김 (실제 시간으로 줄어든다)
    this.trauma = Math.max(0, this.trauma - rdt * 1.5);
    this.kvx += (-420 * this.kx - 26 * this.kvx) * h; this.kvy += (-420 * this.ky - 26 * this.kvy) * h; this.kx += this.kvx * h; this.ky += this.kvy * h;
    this.punchV += (-300 * this.punch - 20 * this.punchV) * h; this.punch += this.punchV * h;
    var T = this.trauma * this.trauma, t = this.time, calm = this.calm ? 0.25 : 1, A = 36 / (1 + this.glare * 0.5) * (this.finale && this.finale.t < 2.4 ? 0.3 : 1); // 밝은 화면을 잘게 떨면 번쩍임이 된다. 빛이 셀 때는 떨림을 줄이고 한 번 크게 밀린다(kvx)
    if (this.panHold > 0 && (this.panHold -= rdt) <= 0) this.panTo = 0;
    this.panX = (this.panX || 0) + ((this.panTo || 0) - (this.panX || 0)) * Math.min(1, rdt * 2.6);
    this.cam.x = this.panX + calm * (T * A * (Math.sin(t * 71) + Math.sin(t * 113 + 1.7)) * 0.6 + this.kx);
    this.cam.y = this.camY + calm * (T * A * (Math.sin(t * 83 + 4) + Math.sin(t * 127 + 0.4)) * 0.6 + this.ky);
    this.cam.rot = calm * T * 0.022 * Math.sin(t * 61 + 2);
    this.cam.zoom = this.zoom0 * (1 + calm * (clamp(this.punch, -0.06, 0.06) + T * 0.014));
    this.flash[3] = Math.max(0, this.flash[3] - rdt * (this.flash[3] > 0.4 ? 2.2 : 1.1));
    this.aberr = Math.max(0, this.aberr - rdt * 3.4); this.glitch = Math.max(0, this.glitch - rdt * 2.4); this.pulse = Math.max(0, this.pulse - rdt * 1.4);
    if (sim && this.stage && this.R) { // 방 바꾸기: 다음 방에 내려앉는 순간 먼지와 흔들림
      this.stage.calm = this.calm; o = this.R; if (this.stage.update(rdt, sim, function (q) { return o.roomReady(q); })) { this.shake(0.5); this.pulse = 1; this.pulseCol = null; k = this.ring(0, 0, 80, 900, 0.8, 20, 1.6, 1.8, 2.0, 0.7); k.nz = 3; k.sh = 0.9; for (i = 0; i < 22; i++) { v = rnd() * TAU; this.add(PUFF, Math.cos(v) * 110, Math.sin(v) * 110, Math.cos(v) * rr(200, 640), Math.sin(v) * rr(140, 420), rr(0.7, 1.4), 40, 110, 0.5, 0.6, 0.8, 0.35, 1.8).h = 0; } }
    }
    if (sim) {
      var hp = sim.core.hp / sim.core.maxHp, dz = sim.state === 'lost' ? 1 : sim.state === 'won' || sim.outroT > 0 ? 0 : clamp((0.42 - hp) / 0.42, 0, 1);
      this.danger += (dz - this.danger) * Math.min(1, rdt * 4);
      this.boss += ((sim.boss ? 1 : 0) - this.boss) * Math.min(1, rdt * 1.6);
      this.comboHeat += (clamp(sim.combo / 60, 0, 1) - this.comboHeat) * Math.min(1, rdt * 5);
    }
  };
  function adv(l, dt) { for (var i = l.length - 1; i >= 0; i--) { l[i].t += dt; if (l[i].t >= l[i].d) l.splice(i, 1); } }

  // ---------- 그리기 ----------
  Fx.prototype.drawFloor = function (R) {
    for (var i = 0; i < this.decals.length; i++) {
      var d = this.decals[i], k = d.t / d.d, hot = Math.max(0, 1 - d.t / 2.6);
      R.scorch(d.x, d.y, d.r * 1.5, d.q, hot * hot * 1.6, d.c[0] + 0.5, d.c[1] * 0.8 + 0.2, d.c[2] * 0.7 + 0.05, (1 - k) * 0.85);
    }
  };

  Fx.prototype.draw = function (R) {
    var i, j, o, k, s, a, f, q, m, dim = this.dim; // dim: 붐빌 때 흐리게
    for (i = 0; i < this.flashes.length; i++) { o = this.flashes[i]; k = 1 - o.t / o.d; k *= k; R.light(o.x, o.y, o.rad, o.r * k, o.g * k, o.b * k); }
    for (i = 0; i < MAXP; i++) {
      o = this.p[i]; if (!o.on) continue;
      k = o.t / o.m; f = (1 - k) * dim; s = o.s + (o.e - o.s) * (o.k === SMOKE || o.k === GLOW ? outCubic(k) : k);
      if (o.k === SPARK) { a = 0.03 + 0.03 * f + o.l; R.line(2, o.x, o.y, o.x - o.vx * a, o.y - o.vy * a, s + 0.4, o.r, o.g, o.b, f, 0); }
      else if (o.k === GLOW) R.glow(2, o.x, o.y, s, o.r, o.g, o.b, o.a * f * f);
      else if (o.k === PUFF) R.puff(1, o.x, o.y, s = o.s + (o.e - o.s) * outCubic(k), k, (o.q * 0.159) % 1, o.r, o.g, o.b, o.a * (0.45 + 0.55 * dim) * (o.h < 0.5 ? Math.min(1, k * 6) * (1 - k) : 1 - k * k * k), o.h, 0.030, 0.034, 0.045);
      else if (o.k === FLARE) R.flare(2, o.x, o.y, s, o.q, (o.q * 0.159) % 1, o.r, o.g, o.b, o.a * f, o.h);
      else if (o.k === JET) R.jet(2, o.x, o.y, o.q, o.s * (0.75 + 0.25 * f), o.e, o.x * 0.013 + o.t * 3, k, o.r, o.g, o.b, o.a * f);
      else if (o.k === FLAKE) R.flake(2, o.x, o.y, s, o.q, o.r, o.g, o.b, o.a * Math.min(1, f * 1.8));
      else if (o.k === HOOP) R.ring(2, o.x, o.y, o.s + (o.e - o.s) * outCubic(k), Math.max(0.8, o.l * f), o.r, o.g, o.b, o.a * f);
      else if (o.k === SMOKE) R.glow(1, o.x, o.y, s, o.r, o.g, o.b, o.a * f);
      else if (o.k === PIXEL) R.quad(2, o.x, o.y, o.q, s, s, o.r, o.g, o.b, f);
      else R.glow(2, o.x, o.y, s, o.r, o.g, o.b, o.a * f);
    }
    for (i = 0; i < this.rings.length; i++) {
      o = this.rings[i]; k = outExpo(o.t / o.d); f = 1 - o.t / o.d; s = o.r0 + (o.r1 - o.r0) * k;
      R.ring(2, o.x, o.y, s, Math.max(1, o.th * (o.nz ? f * (0.4 + 0.6 * f) * 1.5 : f * f)), o.r, o.g, o.b, o.a * f, undefined, undefined, o.nz);
      if (o.th > 9) R.ring(2, o.x, o.y, Math.max(1, s - Math.min(34, o.th * 1.6)), Math.min(64, o.th * 3.2) * f, o.r * 0.13, o.g * 0.13, o.b * 0.13, o.a * f * 0.7); // 안쪽 여운
      if (o.sh) R.shock(o.x, o.y, s, 60 + o.th * 2.5, o.sh * f);
    }
    for (i = 0; i < this.beams.length; i++) { o = this.beams[i]; f = 1 - o.t / o.d; R.beam(2, o.x1, o.y1, o.x2, o.y2, o.w * (0.25 + 0.75 * f), o.s + o.t * 2, o.r, o.g, o.b, o.a * f); }
    // 보스 몸에서 새는 빛줄기
    if (this.finale && !this.finale.done) { o = this.finale; k = clamp(o.t / o.at, 0, 1); for (i = 0; i < 9; i++) { if (i / 9 > k * 1.4) continue; q = o.q + i * 2.4 + o.t * (i % 2 ? 0.5 : -0.4); s = 160 + 520 * k * (0.6 + 0.4 * Math.sin(i * 7)); R.jet(2, o.x, o.y, q, s, 26 + 30 * k, i * 1.7 + o.t, 0.1, 3.2, 1.7, 1.2, 0.55 + 0.4 * k); } R.flare(2, o.x, o.y, 150 + 330 * k * k, o.q, 0.3, 3.2, 1.8, 1.4, 0.5 + 0.5 * k, 1); }
    // 전자기 고리와 남은 방전
    for (i = 0; i < this.emps.length; i++) { o = this.emps[i]; f = 1 - o.t / o.d; s = o.r0 + (o.r1 - o.r0) * outExpo(o.t / o.d); for (j = 0; j < 12; j++) { q = j / 12 * TAU + rr(-0.1, 0.1); m = q + rr(0.22, 0.5); this.bolt(R, o.x + Math.cos(q) * s, o.y + Math.sin(q) * s, o.x + Math.cos(m) * s * rr(0.9, 1.05), o.y + Math.sin(m) * s * rr(0.9, 1.05), f * 0.8); } }
    for (i = 0; i < this.zaps.length; i++) { o = this.zaps[i]; f = 1 - o.t / o.d; if (rnd() > 0.45 + 0.5 * f) continue; for (j = 0; j < 2; j++) { q = rnd() * TAU; m = q + rr(0.7, 1.9); s = o.r * rr(0.5, 1); a = (Math.cos(q) + Math.cos(m)) * s * 0.65 + o.x; k = (Math.sin(q) + Math.sin(m)) * s * 0.65 + o.y; R.line(2, o.x + Math.cos(q) * s, o.y + Math.sin(q) * s, a, k, 2.6, o.c[0], o.c[1], o.c[2], f); R.line(2, a, k, o.x + Math.cos(m) * s, o.y + Math.sin(m) * s, 2.2, o.c[0], o.c[1], o.c[2], f, 0); } }
    // 번개: 매 프레임 다시 꺾인다
    for (i = 0; i < this.bolts.length; i++) {
      o = this.bolts[i]; f = 1 - o.t / o.d;
      for (j = 0; j + 3 < o.pts.length; j += 2) this.bolt(R, o.pts[j], o.pts[j + 1], o.pts[j + 2], o.pts[j + 3], f);
    }
  };
  Fx.prototype.bolt = function (R, x1, y1, x2, y2, f) {
    var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy) || 1, n = Math.max(3, Math.min(14, (L / 26) | 0)), nx = -dy / L, ny = dx / L, px = x1, py = y1;
    for (var i = 1; i <= n; i++) {
      var t = i / n, off = i === n ? 0 : rr(-1, 1) * Math.min(20, L * 0.09), x = x1 + dx * t + nx * off, y = y1 + dy * t + ny * off;
      R.line(2, px, py, x, y, 20 * f + 2, 0.25, 0.65, 2.2, 0.42 * f);
      R.line(2, px, py, x, y, 2 + 4.6 * f, 1.9, 2.7, 3.8, Math.min(1, f * 1.4));
      if (rnd() < 0.30) { var bx = x + rr(-58, 58), by = y + rr(-58, 58); R.line(2, x, y, bx, by, 2.6, 0.9, 1.6, 3.2, f * 0.9); R.line(2, bx, by, bx + rr(-30, 30), by + rr(-30, 30), 1.8, 0.9, 1.6, 3.2, f * 0.8, 0); }
      px = x; py = y;
    }
  };
  Fx.prototype.drawTop = function (R) {
    var co = Math.cos(R.rot), si = Math.sin(R.rot); // 세로 화면에서도 숫자는 바로 서서 위로 튄다
    for (var i = 0; i < this.pops.length; i++) {
      var o = this.pops[i], k = o.t / o.d, inn = o.t < 0.09 ? 0.5 + 0.9 * (o.t / 0.09) : 1 + 0.4 * Math.exp(-(o.t - 0.09) * 16), a = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
      var dx = o.x - o.x0, dy = o.y - o.y0;
      R.text(3, o.str, o.x0 + dx * co + dy * si, o.y0 - dx * si + dy * co, o.size * inn * this.textK, o.rot - R.rot, o.r, o.gg, o.b, a, 0.5, o.crit ? 1.7 : 1.3);
    }
  };

  Fx.K = { SPARK: SPARK, GLOW: GLOW, SMOKE: SMOKE, PIXEL: PIXEL, EMBER: EMBER, PUFF: PUFF, FLARE: FLARE, FLAKE: FLAKE, HOOP: HOOP, JET: JET };
  PG.Fx = Fx; PG.GORE = GORE;
})(globalThis.PG = globalThis.PG || {});
