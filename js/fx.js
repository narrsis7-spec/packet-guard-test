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

  var SPARK = 0, GLOW = 1, SMOKE = 2, PIXEL = 3, EMBER = 4;
  var MAXP = 5200;

  function Fx() {
    this.p = new Array(MAXP);
    for (var i = 0; i < MAXP; i++) this.p[i] = { on: false, k: 0, x: 0, y: 0, vx: 0, vy: 0, dr: 0, t: 0, m: 1, s: 1, e: 0, r: 1, g: 1, b: 1, a: 1, q: 0, w: 0 };
    this.head = 0; this.alive = 0; this.camY = PG.C.CAM_Y; this.lite = 1; this.dim = 1; this.textK = 1; this.ux = 0; this.uy = -1; // textK: 숫자 크기, ux·uy: 화면 위쪽의 월드 방향
    // camY: 카메라 가운데 y(배치에 따라 다름), lite: 약한 기기에서 연출 입자를 줄이는 비율
    this.rings = []; this.pops = []; this.bolts = []; this.decals = []; this.corpses = []; this.flashes = [];
    this.reset();
  }

  Fx.prototype.reset = function () {
    for (var i = 0; i < MAXP; i++) this.p[i].on = false;
    this.rings.length = this.pops.length = this.bolts.length = this.decals.length = this.corpses.length = this.flashes.length = 0;
    this.after = null; this.nicks = []; this.shieldHits = []; this.side = 1; this.trauma = 0; this.kx = this.ky = this.kvx = this.kvy = 0; this.punch = 0; this.punchV = 0; this.time = 0;
    this.stop = 0; this.stopCool = 0; this.slowmo = 0; this.slowRate = 1; this.panHold = 0;
    this.flash = [1, 1, 1, 0]; this.aberr = 0; this.glitch = 0; this.pulse = 0; this.danger = 0; this.boss = 0;
    this.comboHeat = 0; this.coreSq = 0; this.coreSqV = 0; this.coreFlash = 0; this.shotLights = 0;
    this.cam = { x: 0, y: this.camY, zoom: 1, rot: 0 };
  };

  // ---------- 카메라·시간 ----------
  Fx.prototype.shake = function (v) { this.trauma = Math.min(1, this.trauma + v); };
  Fx.prototype.kick = function (dx, dy) { this.kvx += dx; this.kvy += dy; };
  Fx.prototype.zoomPunch = function (v) { this.punchV += v; };
  // 히트스탑은 20~60ms. 너무 자주 멈춰 답답해지지 않게 쉬는 시간을 둔다(큰 것은 바로 통과)
  Fx.prototype.hitstop = function (ms, force) {
    ms = clamp(ms, 20, 60) / 1000;
    if (this.stopCool > 0 && !force) return;
    if (ms > this.stop) this.stop = ms;
    this.stopCool = ms + 0.16;
  };
  Fx.prototype.slow = function (sec, rate) { this.slowmo = sec; this.slowRate = rate; };
  Fx.prototype.screenFlash = function (r, g, b, a) { if (a > this.flash[3]) { this.flash[0] = r; this.flash[1] = g; this.flash[2] = b; this.flash[3] = a; } };

  // ---------- 만들기 ----------
  Fx.prototype.add = function (k, x, y, vx, vy, life, size, end, r, g, b, a, drag) {
    var o = this.p[this.head]; this.head = (this.head + 1) % MAXP;
    o.on = true; o.k = k; o.x = x; o.y = y; o.vx = vx; o.vy = vy; o.t = 0; o.m = life; o.s = size; o.e = end;
    o.r = r; o.g = g; o.b = b; o.a = a; o.dr = drag; o.q = rnd() * TAU; o.w = rr(-7, 7);
    return o;
  };
  Fx.prototype.sparks = function (x, y, ang, spread, n, sp0, sp1, r, g, b, life) {
    for (var i = 0; i < n; i++) {
      var a = ang + rr(-spread, spread), s = rr(sp0, sp1), l = life * rr(0.5, 1.2);
      this.add(SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, l, rr(1.6, 3.2), 0, r, g, b, 1, 4.5);
    }
  };
  Fx.prototype.ring = function (x, y, r0, r1, dur, thick, r, g, b, a) {
    if (this.rings.length > 90) this.rings.shift();
    this.rings.push({ x: x, y: y, r0: r0, r1: r1, t: 0, d: dur, th: thick, r: r, g: g, b: b, a: a, sh: 0 });
    return this.rings[this.rings.length - 1];
  };
  Fx.prototype.light = function (x, y, rad, dur, r, g, b) {
    if (this.flashes.length > 40) this.flashes.shift();
    this.flashes.push({ x: x, y: y, rad: rad, t: 0, d: dur, r: r, g: g, b: b });
  };
  Fx.prototype.decal = function (x, y, r, col) {
    if (this.decals.length > 70) this.decals.shift();
    this.decals.push({ x: x, y: y, r: r, t: 0, d: 14, q: rnd() * TAU, c: col });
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
    var i, L = this.lite, n = Math.round((10 + pow * 12 + this.comboHeat * 10) * L);
    this.sparks(x, y, 0, Math.PI, n, 120, 420 + pow * 130, c[0] * 2.4, c[1] * 2.4, c[2] * 2.4, 0.42 + pow * 0.07);
    this.sparks(x, y, 0, Math.PI, Math.round(n * 0.4), 200, 620 + pow * 120, 2.6, 2.3, 1.8, 0.28);
    this.add(GLOW, x, y, 0, 0, 0.09 + pow * 0.02, 26 + pow * 20, 52 + pow * 26, 2.0, 1.6, 1.3, 0.8, 0);
    this.add(GLOW, x, y, 0, 0, 0.30 + pow * 0.05, 40 + pow * 26, 62 + pow * 40, c[0] * 0.8, c[1] * 0.6, c[2] * 0.6, 0.55, 0);
    // 불길 덩이가 사방으로 튀며 식는다
    for (i = 0; i < (4 + pow * 4) * L; i++) { var a0 = rnd() * TAU, s0 = rr(60, 230) * (0.7 + pow * 0.25); this.add(EMBER, x, y, Math.cos(a0) * s0, Math.sin(a0) * s0, rr(0.22, 0.5), rr(9, 16) * (0.7 + pow * 0.25), 2, 1.5 + c[0] * 0.8, 0.55 + c[1] * 0.8, 0.12 + c[2] * 0.7, 0.8, 4.5); }
    for (i = 0; i < (2 + pow * 3) * L; i++) {
      var a = rnd() * TAU, s = rr(10, 70) * (0.6 + pow * 0.3);
      this.add(SMOKE, x + Math.cos(a) * 8, y + Math.sin(a) * 8, Math.cos(a) * s, Math.sin(a) * s, rr(0.5, 1.1), 14 + pow * 8, 34 + pow * 20, 0.11, 0.13, 0.18, 0.4, 1.8);
    }
    for (i = 0; i < (3 + pow * 3) * L; i++) {
      var a2 = rnd() * TAU, s2 = rr(60, 260);
      this.add(PIXEL, x, y, Math.cos(a2) * s2, Math.sin(a2) * s2, rr(0.35, 0.8), rr(4, 8), 0, c[0] * 1.8, c[1] * 1.8, c[2] * 1.8, 1, 3);
    }
    this.ring(x, y, 6, 34 + pow * 30, 0.2 + pow * 0.05, 3.2 + pow * 1.6, c[0] * 1.5 + 0.3, c[1] * 1.5 + 0.25, c[2] * 1.5 + 0.25, 0.6);
    this.light(x, y, 140 + pow * 80, 0.28 + pow * 0.06, c[0] * 1.1, c[1] * 1.1, c[2] * 1.1);
    if (pow > 1.1 || rnd() < 0.4) this.decal(x, y, 22 + pow * 16, c);
    if (big) { var g = this.ring(x, y, 20, 200 + pow * 70, 0.55, 16, 2.2, 1.9, 1.8, 0.8); g.sh = 1; }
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
    var w = sim.world, C = PG.COL, a, i, e, c, pow, o;
    switch (ev.t) {
      case 'shot':
        this.add(GLOW, ev.x, ev.y, 0, 0, 0.07, ev.kind === 'drone' ? 13 : 20, 4, 1.0, 2.4, 2.8, 0.9, 0);
        this.sparks(ev.x, ev.y, ev.a, 0.35, 2, 120, 340, 0.7, 2.0, 2.4, 0.13);
        if (ev.kind !== 'drone') { this.coreSqV -= 0.35; this.kvx -= Math.cos(ev.a) * 7; this.kvy -= Math.sin(ev.a) * 7; }
        break;
      case 'hit': {
        a = Math.atan2(ev.ny, ev.nx);
        var ally = ev.crit ? C.amber : C.cyan;
        this.sparks(ev.x, ev.y, a, 0.9, ev.crit ? 11 : 4, 90, ev.crit ? 520 : 300, ally[0] * 2.6 + 0.3, ally[1] * 2.4 + 0.2, ally[2] * 2.4 + 0.2, ev.crit ? 0.34 : 0.22);
        this.add(GLOW, ev.x, ev.y, 0, 0, 0.09, ev.crit ? 34 : 16, 5, 2.2, 2.2, 2.2, 0.8, 0);
        e = this.find(sim, ev.id);
        if (e) {
          var v = this.vis(e); v.fl = 1; v.fc = ev.crit ? 1 : 0;
          this.squash(e, (ev.crit ? 0.42 : 0.2) * (e.type === 'ransom_boss' ? 0.22 : e.type === 'ddos_tank' ? 0.5 : 1), a);
        }
        if (ev.kind === 'arc') { // 방화벽에 덴 적: 닿은 자리가 달아오르고 불똥이 바깥으로 튄다
          this.sparks(ev.x, ev.y, a, 0.9, 9, 160, 480, 2.8, 1.3, 0.3, 0.32); this.ring(ev.x, ev.y, 4, 38, 0.2, 5, 2.6, 1.2, 0.3, 0.9); this.light(ev.x, ev.y, 120, 0.16, 1.5, 0.7, 0.15);
        }
        if (ev.armor && !ev.crit) this.sparks(ev.x, ev.y, a, 0.5, 3, 200, 480, 2.4, 1.9, 1.0, 0.2);
        if (ev.crit) {
          this.ring(ev.x, ev.y, 4, 46, 0.2, 6, 2.4, 1.6, 0.4, 0.9);
          this.light(ev.x, ev.y, 130, 0.16, 1.6, 1.0, 0.3);
          this.shake(0.07);
          this.hitstop(ev.type === 'ransom_boss' ? 32 : 22);
        } else if (ev.type === 'ransom_boss' && rnd() < 0.10) this.hitstop(20);
        this.number(ev, e);
        break;
      }
      case 'kill':
        c = GORE[ev.type] || GORE.spam_bot; pow = c.pow;
        if (ev.type !== 'ransom_boss') {
          this.explode(ev.x, ev.y, pow, c.c, pow > 2);
          this.debris(w, ev.x, ev.y, ev.vx || 0, ev.vy || 0, Math.round(c.n * (1 + this.comboHeat * 0.5) * (this.partSheet(ev.type) ? 0.5 : 1)), c.s, pow, c.c);
          this.corpse(ev);
          this.shake(pow > 2 ? 0.42 : 0.045 + pow * 0.03);
          if (pow > 2) { this.hitstop(50, true); this.aberr = Math.max(this.aberr, 0.6); this.zoomPunch(0.25); }
          else if (ev.crit) this.hitstop(26);
        }
        break;
      case 'split':
        this.ring(ev.x, ev.y, 6, 96, 0.34, 7, 1.0, 2.2, 0.4, 0.95);
        for (i = 0; i < 16; i++) { a = rnd() * TAU; o = rr(80, 300); this.add(EMBER, ev.x, ev.y, Math.cos(a) * o, Math.sin(a) * o, rr(0.3, 0.6), rr(5, 10), 0, 0.9, 2.1, 0.3, 0.9, 3.5); }
        this.shake(0.08);
        break;
      case 'bounce':
        a = Math.atan2(ev.ny, ev.nx);
        this.sparks(ev.x, ev.y, a, 1.0, ev.arc ? 14 : 7, 120, 460, 0.8, 2.4, 2.8, 0.26);
        this.ring(ev.x, ev.y, 3, ev.arc ? 52 : 30, 0.22, 5, 0.6, 2.0, 2.4, 0.9);
        this.light(ev.x, ev.y, 120, 0.15, 0.4, 1.3, 1.5);
        break;
      case 'chain':
        this.bolts.push({ pts: ev.pts, t: 0, d: 0.24, s: rnd() * 99 });
        for (i = 0; i + 1 < ev.pts.length; i += 2) {
          if (i) { this.sparks(ev.pts[i], ev.pts[i + 1], 0, Math.PI, 7, 100, 360, 1.2, 1.9, 3.0, 0.24); this.ring(ev.pts[i], ev.pts[i + 1], 6, 40, 0.22, 5, 0.9, 1.5, 2.8, 0.8); }
          this.light(ev.pts[i], ev.pts[i + 1], 170, 0.2, 0.7, 1.1, 2.0);
        }
        this.shake(0.05);
        break;
      case 'pulse':
        c = ev.kind === 'cool' ? C.ice : ev.kind === 'boss' ? C.red : ev.kind === 'backup' ? C.green : ev.kind === 'firewall' ? C.amber : C.cyan;
        o = this.ring(ev.x, ev.y, 40, ev.r, 0.5, 26, c[0] * 2 + 0.2, c[1] * 2 + 0.2, c[2] * 2 + 0.2, 0.95); o.sh = 1.2;
        this.ring(ev.x, ev.y, 20, ev.r * 0.82, 0.62, 9, 1.6, 1.8, 2.0, 0.6);
        for (i = 0; i < 46; i++) {
          a = i / 46 * TAU + rr(-0.05, 0.05); var s = ev.r * rr(1.5, 2.6);
          this.add(ev.kind === 'cool' ? EMBER : SPARK, ev.x + Math.cos(a) * 60, ev.y + Math.sin(a) * 60, Math.cos(a) * s, Math.sin(a) * s, rr(0.3, 0.55), ev.kind === 'cool' ? 6 : 2.6, 0, c[0] * 2.4, c[1] * 2.4, c[2] * 2.4, 0.9, 3.2);
        }
        this.light(ev.x, ev.y, ev.r * 1.25, 0.45, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5);
        this.shake(ev.kind === 'boss' ? 0.4 : 0.26); this.zoomPunch(ev.kind === 'boss' ? 0.4 : 0.28); this.coreSqV += 2.4;
        if (ev.kind === 'boss') this.hitstop(36, true);
        break;
      case 'fizzle': // 펄스에 지워진 핑
        this.ring(ev.x, ev.y, 4, 34, 0.24, 4, 0.6, 2.0, 2.4, 0.9); this.sparks(ev.x, ev.y, 0, Math.PI, 7, 80, 300, 1.6, 1.6, 2.4, 0.26);
        break;
      case 'blast':
        if (ev.kind === 'boom') { this.boom(ev); break; }
        this.ring(ev.x, ev.y, 10, ev.r, 0.26, 7, 2.2, 1.2, 0.3, 0.8);
        this.add(GLOW, ev.x, ev.y, 0, 0, 0.16, ev.r * 0.4, ev.r * 0.8, 1.3, 0.6, 0.15, 0.55, 0);
        this.sparks(ev.x, ev.y, 0, Math.PI, 12, 160, 480, 2.8, 1.7, 0.5, 0.3);
        this.light(ev.x, ev.y, ev.r * 2, 0.2, 0.9, 0.5, 0.15);
        this.shake(0.1);
        break;
      case 'ping':
        this.add(GLOW, ev.x, ev.y, 0, 0, 0.14, 26, 6, 2.8, 0.7, 0.5, 0.9, 0);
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
          this.sparks(ev.x, ev.y, a, 1.2, 10 + pow * 14, 120, 520, 2.8, 0.7, 0.4, 0.4);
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
        this.light(0, 0, 520, 0.4, c[0] * 1.6, c[1] * 1.6, c[2] * 1.6);
        break;
      case 'overheat':
        this.glitch = 0.7; this.screenFlash(1, 0.25, 0.05, 0.22); this.shake(0.4);
        for (i = 0; i < 30; i++) { a = rnd() * TAU; this.add(SMOKE, Math.cos(a) * 40, Math.sin(a) * 40, Math.cos(a) * 70, Math.sin(a) * 70, rr(0.8, 1.7), 20, 64, 0.3, 0.16, 0.12, 0.4, 1.4); }
        break;
      case 'bump':
        if (rnd() < 0.5) this.sparks(ev.x, ev.y, 0, Math.PI, 3, 60, 200, 2.0, 1.1, 0.6, 0.16);
        break;
      case 'wave':
        this.glitch = Math.max(this.glitch, ev.boss ? 1 : 0.42); this.screenFlash(ev.boss ? 1 : 0.2, ev.boss ? 0.1 : 0.8, ev.boss ? 0.15 : 0.9, ev.boss ? 0.3 : 0.12);
        this.pulse = 1;
        break;
      case 'waveClear':
        this.pulse = 1; o = this.ring(0, 0, 60, 1000, 1.0, 22, 0.5, 1.8, 2.0, 0.7); o.sh = 0.8; this.light(0, 0, 1200, 0.9, 0.3, 1.1, 1.3);
        break;
      case 'bossSpawn':
        this.glitch = 1; this.shake(0.7); this.screenFlash(1, 0.05, 0.12, 0.3); this.aberr = 1.4; this.zoomPunch(-0.5); this.panTo = ev.x > 0 ? 210 : -210; this.panHold = 2.2; this.slow(1.1, 0.5);
        this.light(ev.x > 0 ? PG.C.WALL_X : -PG.C.WALL_X, 0, 900, 2.4, 2.4, 0.15, 0.3);
        for (i = 0; i < 40; i++) this.add(SMOKE, (ev.x > 0 ? 1 : -1) * rr(800, 900), rr(-170, 170), (ev.x > 0 ? -1 : 1) * rr(60, 260), rr(-60, 60), rr(1, 2.2), 26, 90, 0.35, 0.05, 0.1, 0.4, 1.2);
        break;
      case 'bossPhase':
        this.glitch = 1; this.shake(0.75); this.hitstop(60, true); this.screenFlash(1, 0.1, 0.3, 0.32); this.aberr = 1.4;
        if (sim.boss) { o = this.ring(sim.boss.b.x, sim.boss.b.y, 60, 620, 0.7, 26, 2.6, 0.4, 0.9, 0.9); o.sh = 1.5; }
        break;
      case 'bossAttack':
        this.ring(ev.x, ev.y, 230, 90, 0.5, 8, 2.6, 0.5, 0.5, 0.9); this.light(ev.x, ev.y, 420, 0.5, 1.6, 0.2, 0.4);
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

  // 처치 폭발. 한 화면에 수십 개가 이어질 수 있어 먼저 온 몇 개만 다 그리고 나머지는 고리만 그린다
  Fx.prototype.boom = function (ev) {
    var n = this.boomN = (this.boomN || 0) + 1, k = ev.r / 90; if (n > 14) return;
    this.ring(ev.x, ev.y, ev.r * 0.25, ev.r, 0.24, 6 * k, 2.4, 1.2, 0.35, 0.75);
    if (n > 6) return;
    this.add(GLOW, ev.x, ev.y, 0, 0, 0.15, ev.r * 0.35, ev.r * 0.75, 1.5, 0.6, 0.15, 0.5, 0);
    this.sparks(ev.x, ev.y, 0, Math.PI, 6, 200, 520, 2.8, 1.5, 0.4, 0.26);
    this.light(ev.x, ev.y, ev.r * 1.8, 0.18, 0.9, 0.45, 0.12); this.shake(0.03 + 0.03 * k);
  };

  Fx.prototype.find = function (sim, id) {
    var l = sim.enemies; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null;
  };

  // 한 적에게 짧은 사이 들어간 피해는 숫자 하나로 모은다(화면이 숫자로 덮이지 않게)
  Fx.prototype.number = function (ev, e) {
    if (e && e.atk === 'dash') return; // 돌진 예고가 숫자에 묻히지 않게
   
    var v = e && this.vis(e), old = v && v.pop;
    if (old && old.t < (old.crit ? 0.2 : 0.16) && (old.crit || !ev.crit)) {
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
    if (v) v.pop = p;
  };

  Fx.prototype.corpse = function (ev) {
    if (this.corpses.length > 60) this.corpses.shift();
    this.corpses.push({ type: ev.type, x: ev.x, y: ev.y, vx: (ev.vx || 0) * 0.5, vy: (ev.vy || 0) * 0.5, a: ev.a == null ? Math.atan2(-ev.y, -ev.x) : ev.a, r: ev.r, t: 0, va: rr(-3, 3), d: 0.3, at: ev.type === 'ddos_tank' ? 0.17 : 0.095 });
  };

  Fx.prototype.bossDie = function (ev, w) {
    var self = this, c = GORE.ransom_boss.c;
    this.explode(ev.x, ev.y, 6, c, true); this.explode(ev.x, ev.y, 5, [1, 0.6, 0.15], true);
    this.debris(w, ev.x, ev.y, 0, 0, 130, 17, 5.5, c); this.debris(w, ev.x, ev.y, 0, 0, 60, 9, 6, [1, 0.7, 0.2]);
    this.corpses.push({ type: 'ransom_boss', x: ev.x, y: ev.y, vx: 0, vy: 0, a: ev.a == null ? Math.atan2(-ev.y, -ev.x) : ev.a, r: PG.ENEMIES.ransom_boss.r, t: 0, va: 0.3, d: 0.75, at: 0.3 });
    var g = this.ring(ev.x, ev.y, 40, 1300, 1.3, 20, 2.4, 1.5, 1.2, 0.9); g.sh = 1.8;
    this.ring(ev.x, ev.y, 20, 800, 1.0, 8, 2.6, 0.5, 0.9, 1);
    this.light(ev.x, ev.y, 1400, 1.2, 1.5, 0.8, 0.6);
    this.shake(1); this.screenFlash(1, 0.92, 0.85, 0.65); this.aberr = 1.6; this.glitch = 1; this.zoomPunch(1.1);
    this.hitstop(60, true); this.slow(1.7, 0.22);
    this.after = [];
    for (var i = 0; i < 9; i++) this.after.push({ t: 0.12 + i * 0.13, x: ev.x + rr(-120, 120), y: ev.y + rr(-120, 120) });
    void self;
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
    adv(this.rings, gdt); adv(this.bolts, gdt); adv(this.decals, gdt); adv(this.flashes, gdt); adv(this.nicks, gdt); adv(this.shieldHits, gdt);
    for (i = this.corpses.length - 1; i >= 0; i--) { o = this.corpses[i]; o.t += gdt; o.x += o.vx * gdt; o.y += o.vy * gdt; o.a += o.va * gdt;
      if (!o.done && o.t >= o.at && sim) { o.done = true; this.parts(sim.world, o); if (o.type === 'ransom_boss') { this.explode(o.x, o.y, 5, GORE.ransom_boss.c, true); this.shake(0.6); } }
      if (o.t >= o.d) this.corpses.splice(i, 1);
    }
    if (sim && gdt > 0) this.partSparks(sim.world);
    for (i = this.pops.length - 1; i >= 0; i--) {
      o = this.pops[i]; o.t += gdt; if (o.t >= o.d) { this.pops.splice(i, 1); continue; }
      o.vy += o.g * gdt; if (o.vy > 60) o.vy = 60; o.x += o.vx * gdt; o.y += o.vy * gdt; o.vx *= Math.exp(-2.5 * gdt); o.rot += o.vr * gdt;
    }
    if (this.after) for (i = this.after.length - 1; i >= 0; i--) {
      o = this.after[i]; o.t -= gdt; if (o.t <= 0) { this.explode(o.x, o.y, 2.6, [1, 0.45, 0.25], false); this.shake(0.25); this.after.splice(i, 1); }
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
    var T = this.trauma * this.trauma, t = this.time, calm = this.calm ? 0.3 : 1;
    if (this.panHold > 0 && (this.panHold -= rdt) <= 0) this.panTo = 0;
    this.panX = (this.panX || 0) + ((this.panTo || 0) - (this.panX || 0)) * Math.min(1, rdt * 2.6);
    this.cam.x = this.panX + calm * (T * 34 * (Math.sin(t * 71) + Math.sin(t * 113 + 1.7)) * 0.6 + this.kx);
    this.cam.y = this.camY + calm * (T * 34 * (Math.sin(t * 83 + 4) + Math.sin(t * 127 + 0.4)) * 0.6 + this.ky);
    this.cam.rot = calm * T * 0.022 * Math.sin(t * 61 + 2);
    this.cam.zoom = 1 + clamp(this.punch, -0.05, 0.05) + T * 0.012;
    this.flash[3] = Math.max(0, this.flash[3] - rdt * (this.flash[3] > 0.4 ? 2.2 : 1.1));
    this.aberr = Math.max(0, this.aberr - rdt * 3.4); this.glitch = Math.max(0, this.glitch - rdt * 2.4); this.pulse = Math.max(0, this.pulse - rdt * 1.4);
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
      var d = this.decals[i], k = d.t / d.d, a = (1 - k) * 0.6, hot = Math.max(0, 1 - d.t / 1.4);
      R.glow(0, d.x, d.y, d.r * 1.5, 0.004, 0.006, 0.012, a);
      if (hot > 0) R.glow(2, d.x, d.y, d.r * 0.9, d.c[0] * hot, d.c[1] * hot * 0.7, d.c[2] * hot * 0.6, hot * 0.5);
    }
  };

  Fx.prototype.draw = function (R) {
    var i, j, o, k, s, a, f, dim = this.dim; // dim: 붐빌 때 흐리게
    for (i = 0; i < this.flashes.length; i++) { o = this.flashes[i]; k = 1 - o.t / o.d; k *= k; R.light(o.x, o.y, o.rad, o.r * k, o.g * k, o.b * k); }
    for (i = 0; i < MAXP; i++) {
      o = this.p[i]; if (!o.on) continue;
      k = o.t / o.m; f = (1 - k) * dim; s = o.s + (o.e - o.s) * (o.k === SMOKE || o.k === GLOW ? outCubic(k) : k);
      if (o.k === SPARK) { a = 0.03 + 0.03 * f; R.line(2, o.x, o.y, o.x - o.vx * a, o.y - o.vy * a, s + 0.4, o.r, o.g, o.b, f, 0); }
      else if (o.k === GLOW) R.glow(2, o.x, o.y, s, o.r, o.g, o.b, o.a * f * f);
      else if (o.k === SMOKE) R.glow(1, o.x, o.y, s, o.r, o.g, o.b, o.a * f);
      else if (o.k === PIXEL) R.quad(2, o.x, o.y, o.q, s, s, o.r, o.g, o.b, f);
      else R.glow(2, o.x, o.y, s, o.r, o.g, o.b, o.a * f);
    }
    for (i = 0; i < this.rings.length; i++) {
      o = this.rings[i]; k = outExpo(o.t / o.d); f = 1 - o.t / o.d; s = o.r0 + (o.r1 - o.r0) * k;
      R.ring(2, o.x, o.y, s, Math.max(1, o.th * f * f), o.r, o.g, o.b, o.a * f);
      if (o.th > 9) R.ring(2, o.x, o.y, Math.max(1, s - Math.min(34, o.th * 1.6)), Math.min(64, o.th * 3.2) * f, o.r * 0.13, o.g * 0.13, o.b * 0.13, o.a * f * 0.7); // 안쪽 여운
      if (o.sh) R.shock(o.x, o.y, s, 60 + o.th * 2.5, o.sh * f);
    }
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
      R.line(2, px, py, x, y, 11 * f + 2, 0.35, 0.8, 2.2, 0.45 * f);
      R.line(2, px, py, x, y, 3.4, 1.6, 2.4, 3.4, f);
      if (rnd() < 0.16) R.line(2, x, y, x + rr(-34, 34), y + rr(-34, 34), 2, 0.9, 1.6, 3, f * 0.8, 0);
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

  PG.Fx = Fx; PG.GORE = GORE;
})(globalThis.PG = globalThis.PG || {});
