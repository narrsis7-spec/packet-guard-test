/* 패킷 가드 — 연출: 게임 사건을 이펙트 엔진(js/fx-engine.js, js/fx-presets.js)에 잇는다. 파티클·고리·카메라·번쩍임은 엔진이 하고,
   여기에는 이 게임만의 것(적마다의 파편 색, 피해 숫자, 부서진 부품, 찌그러짐, 어떤 사건에 무엇을 터뜨릴지)만 있다.
   규칙(sim)에는 손대지 않는다. 사건을 받아 화면 쪽 반응만 만든다. */
(function (PG) {
  'use strict';
  var Eng = PG.FxEngine, TAU = Math.PI * 2, rnd = Math.random, rr = Eng.rr, clamp = Eng.clamp, adv = Eng.adv, K = Eng.K;
  var SPARK = K.SPARK, SMOKE = K.SMOKE, PIXEL = K.PIXEL, EMBER = K.EMBER, PUFF = K.PUFF, JET = K.JET;

  // 적 종류별 파편 색과 양
  var GORE = {
    spam_bot:    { c: [1.0, 0.24, 0.55], n: 7,  s: 6,  pow: 1 },
    bug_worm:    { c: [0.45, 1.0, 0.18], n: 9, s: 7,  pow: 1.2 },
    bug_mini:    { c: [0.50, 1.0, 0.25], n: 4, s: 5,  pow: 0.7 },
    crawler:     { c: [0.78, 0.30, 1.0], n: 10, s: 7,  pow: 1.2 },
    ddos_tank:   { c: [1.0, 0.36, 0.12], n: 26, s: 11, pow: 2.4 },
    cipher:      { c: [0.85, 0.30, 1.0], n: 14, s: 9,  pow: 1.6 },
    ransom_boss: { c: [1.0, 0.18, 0.40], n: 90, s: 15, pow: 5 },
    trojan:      { c: [0.35, 0.75, 1.0], n: 22, s: 10, pow: 2.2 },
    fork_bomb:   { c: [1.0, 0.55, 0.12], n: 14, s: 8,  pow: 1.6 },
    fork_shard:  { c: [1.0, 0.55, 0.12], n: 3, s: 5,   pow: 0.6 },
    cryptojacker:{ c: [1.0, 0.75, 0.18], n: 24, s: 11, pow: 2.3 },
    root_node:   { c: [0.55, 0.25, 1.0], n: 5, s: 6,   pow: 0.9 },
    rootkit_boss:{ c: [0.60, 0.22, 1.0], n: 90, s: 15, pow: 5 },
    logic_bomb:  { c: [1.0, 0.30, 0.14], n: 16, s: 8,  pow: 1.8 },
    mitm_phantom:{ c: [0.55, 0.85, 1.0], n: 20, s: 9,  pow: 2 },
    worm_hive:   { c: [0.50, 1.0, 0.22], n: 28, s: 11, pow: 2.5 },
    zero_day_boss:{ c: [1.0, 0.62, 0.12], n: 90, s: 15, pow: 5 }
  };

  // 몸 색은 남기되 불똥과 쇠의 색으로 누른다(원색 조각이 튀면 장난감처럼 보인다)
  Object.keys(GORE).forEach(function (k) { var c = GORE[k].c; c[0] = c[0] * 0.55 + 0.45; c[1] = c[1] * 0.55 + 0.20; c[2] = c[2] * 0.5 + 0.05; });
  GORE.spam_bot.c = [0.9, 0.30, 0.22];
  GORE.bug_worm.c = GORE.bug_mini.c = [0.58, 0.68, 0.30];
  GORE.lovebug_mini = GORE.bug_mini;
  GORE.crawler.c = [0.66, 0.44, 0.69];
  var STEEL = [1, 0.5, 0.16], COOL = [0.5, 0.74, 0.76]; // COOL: EMP 고리의 눌러 둔 청록

  function Fx() {
    this.nicks = this._bag(24, function () { return { a: 0, t: 0, d: 0.45, p: 0 }; });       // 코어가 맞은 방향
    this.shieldHits = this._bag(24, function () { return { a: 0, t: 0, d: 0.4 }; });          // 방화벽이 맞은 방향
    this.corpses = this._bag(60, function () { return { type: '', x: 0, y: 0, vx: 0, vy: 0, a: 0, r: 0, t: 0, va: 0, d: 1, at: 0, done: false }; });
    this.pops = []; this.stage = PG.StageBg ? new PG.StageBg() : null; this.textK = 1; // textK: 숫자 크기
    Eng.call(this, { max: 5200, bound: { x: PG.C.WALL_X, y: PG.C.WALL_Y } });
    this.pillar = PG.CORE.r; this.hear = null; // hear(이름, { x, gain, pitch }): 파편이 바닥을 때리는 소리. main이 소리에 잇는다
    this.camY = PG.C.CAM_Y; this.reset(); // camY: 카메라 가운데 y(배치에 따라 다름)
  }
  Fx.prototype = Object.create(Eng.prototype); Fx.prototype.constructor = Fx;

  Fx.prototype.reset = function () {
    this.resetFx(); [this.nicks, this.shieldHits, this.corpses].forEach(function (l) { while (l.length) l.spare.push(l.pop()); }); this.pops.length = 0;
    this.kills = []; this.booms = []; this.iced = {}; // 무기에 죽은 적의 자리, 그 처치 폭발, 얼어 있는 적
    this.coldT = 0; this.cold = 0; this.warnT = 0; if (this.stage) this.stage.reset(); this.side = 1; this.danger = 0; this.boss = 0;
    this.comboHeat = 0; this.coreSq = 0; this.coreSqV = 0; this.coreFlash = 0;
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
      var a = rnd() * TAU, s = rr(60, 330) * (0.6 + pow * 0.35), hot = rnd() < 0.15;
      var d = w.spawnDebris({
        x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, z: rr(4, 22),
        vx: Math.cos(a) * s + vx * 0.45, vy: Math.sin(a) * s + vy * 0.45, vz: rr(120, 420) * (0.8 + pow * 0.12),
        a: rnd() * TAU, va: rr(-16, 16), size: size * rr(0.45, 1.25), kind: (rnd() * 4) | 0,
        r: hot ? 0.8 : 0.20 + c[0] * 0.10, g: hot ? 0.24 + c[1] * 0.2 : 0.22 + c[1] * 0.07, b: hot ? 0.06 + c[2] * 0.1 : 0.24 + c[2] * 0.07, life: rr(2.2, 4.6)
      });
      if (d) d.img = null;
    }
  };
  // 두꺼운 철판과 골조 n개. a0 쏠리는 방향(없으면 사방)
  Fx.prototype.slabs = function (x, y, n, s0, s1, m, pow, c, a0) {
    n = Math.round(n * (0.5 + 0.5 * this.lite)); for (var i = 0, a, v, k, o; i < n; i++) { a = a0 == null ? rnd() * TAU : a0 + rr(-0.9, 0.9); k = rr(0.6, 1.4); v = rr(130, 330) * (0.8 + pow * 0.16) / Math.sqrt(k); o = this.scrap(x + Math.cos(a) * 14, y + Math.sin(a) * 14, rr(4, 26), Math.cos(a) * v, Math.sin(a) * v, rr(260, 560) * (0.85 + pow * 0.06), rr(s0, s1) * Math.sqrt(k), m * k, i % 5 === 4 ? 2 : i % 2, rr(5, 8) + m * 0.4); o.c = c; }
  };
  // 튕겨 나온 큰 탄피. a 포가 보는 쪽
  Fx.prototype.shell = function (x, y, a, s) { var q = a + Math.PI / 2 * (rnd() < 0.5 ? 1 : -1) + rr(-0.35, 0.35), v = rr(150, 240), o = this.scrap(x, y, 16, Math.cos(q) * v, Math.sin(q) * v, rr(300, 420), s, 1.2, 3, rr(3.5, 5)); o.he = 0.6; o.c = STEEL; };
  // 엔진이 알려 주는 부딪힘 → 소리. 떼로 떨어질 때는 큰 것만 들린다
  Fx.prototype.hearThud = function (o, v) { var h = this.hear; if (!h) return; if (o.k === 3) { if (o.t < 0.5) h('casing', { x: o.x / 960, gain: 0.9 }); } else if (v > 0.26) h('clank', { x: o.x / 960, gain: Math.min(1.3, 0.25 + v * 1.1), pitch: 5 - Math.min(11, o.m * 1.6) }); };
  Fx.prototype._thud = function (o, v) { this.hearThud(o, v); Eng.prototype._thud.call(this, o, v); };
  // 그림 부품: 몸에 붙어 있던 자리에서 떨어져 나와 회전하며 튕긴다(<적 id>_debris 시트가 있을 때)
  Fx.prototype.partSheet = function (type) { var d = PG.ENEMIES[type]; return this.at && this.at.sheet(((d && d.sheet) || type) + '_debris'); };
  Fx.prototype.parts = function (w, o) {
    var sh = this.partSheet(o.type); if (!sh || !sh.meta.parts) return;
    var d0 = PG.ENEMIES[o.type], body = this.at.sheet((d0 && d0.sheet) || o.type), cw = o.r / body.meta.radius, k = cw / body.meta.frameWidth, ca = Math.cos(o.a), sa = Math.sin(o.a);
    var boss = PG.isBoss(o.type), mini = o.type === 'bug_mini' || o.type === 'lovebug_mini' || o.type === 'fork_shard', l = sh.meta.parts, pow = (GORE[o.type] || GORE.spam_bot).pow, full = this.scraps.length > 170; // 많이 깔려 있으면 절반만
    for (var i = 0; i < l.length; i++) {
      if (mini && i % 3 || full && !boss && i % 2) continue;
      var p = l[i], f = sh.frames[p.frame], ox = p.offset[0] * cw, oy = p.offset[1] * cw, m = Math.sqrt(p.mass || 1);
      if (!f) continue;
      var x = ox * ca - oy * sa, y = ox * sa + oy * ca, a = Math.atan2(y, x) + rr(-0.5, 0.5), s = rr(150, 340) * (0.8 + pow * 0.16) / m;
      var d = this.scrap(o.x + x, o.y + y, rr(2, 12), Math.cos(a) * s + o.vx * 1.1, Math.sin(a) * s + o.vy * 1.1, rr(290, 560) * (0.9 + pow * 0.09) / Math.sqrt(m), sh.meta.frameWidth * k, Math.max(0.8, m * m * o.r / 34), 0, boss ? rr(8, 12) : rr(3.6, 6));
      d.a = o.a; d.fl = 0; d.f = f; d.rad = p.radius || 0.3; d.c = (GORE[o.type] || GORE.spam_bot).c;
    }
  };
  // 총구: 무기마다 다른 불꽃. 이름은 sim의 shot 사건과 같다
  var MUZ = {
    packet: { c: [1.6, 1.6, 1.5], L: 62, W: 17, f: 36, gas: true }, rail: { c: [1.4, 1.65, 2.1], L: 104, W: 17, f: 56, gas: true }, drone: { c: [1.2, 1.5, 1.45], L: 30, W: 9, f: 19 }, rapid: { c: [3.0, 1.4, 0.3], L: 70, W: 17, f: 40, gas: true }
  };
  // 날아가는 탄이 떨구는 자취. d만큼 갈 때마다 view가 부른다
  Fx.prototype.trail = function (kind, x, y, a) {
    var s, q;
    if (kind === 'rail') { q = a + (rnd() < 0.5 ? 1 : -1) * rr(1.2, 1.9); this.add(SPARK, x, y, Math.cos(q) * 90, Math.sin(q) * 90, 0.22, 2, 0, 1.3, 1.6, 2.1, 0.8, 3); }
    else if (kind === 'crit') { q = a + Math.PI + rr(-0.5, 0.5); s = rr(20, 90); this.add(EMBER, x, y, Math.cos(q) * s, Math.sin(q) * s, rr(0.22, 0.42), rr(5, 9), 1, 2.8, 1.2, 0.2, 0.9, 2); }
    else if (kind === 'plasma') { this.add(PUFF, x, y, rr(-14, 14), rr(-14, 14), rr(0.2, 0.34), 8, 3, 2.6, 0.85, 0.8, 0.7, 1).h = 0.7; }
    else if (kind === 'foe') this.add(EMBER, x, y, rr(-12, 12), rr(-12, 12), 0.26, 6, 1, 2.2, 0.3, 0.25, 0.6, 2);
    else { q = a + Math.PI + rr(-0.35, 0.35); s = rr(20, 70); this.add(PIXEL, x + rr(-3, 3), y + rr(-3, 3), Math.cos(q) * s, Math.sin(q) * s, rr(0.18, 0.34), rr(2.4, 4.4), 0, 1.2, 1.35, 1.4, 0.9, 2); }
  };

  // 연사 중에 튀는 탄피
  Fx.prototype.casing = function (o) { var a = o.a + Math.PI / 2 * (rnd() < 0.5 ? 1 : -1) + rr(-0.3, 0.3), s = rr(80, 170); this.add(PIXEL, o.x, o.y, Math.cos(a) * s, Math.sin(a) * s, rr(0.35, 0.6), 5, 2, 1.8, 1.0, 0.25, 1, 3); };

  // ---------- 적 하나의 화면 상태(찌그러짐 스프링) ----------
  Fx.prototype.vis = function (e) {
    return e._v || (e._v = { s: 0, v: 0, ax: 0, fl: 0, fc: 0, pop: null, seed: rnd() * 10, in: 0 });
  };
  Fx.prototype.squash = function (e, amt, ang) { var v = this.vis(e); v.v += amt * 26; v.ax = ang; };

  // ---------- 사건 처리 ----------
  // 같은 폭발에서 나온 선을 짧게 뻗어, 뒤따르는 폭발과 순서를 구분한다.
  Fx.prototype.STROKE.blastLink = function (R, o, fade) {
    var p = Math.min(1, o.t / 0.09), x = o.x + (o.x2 - o.x) * p, y = o.y + (o.y2 - o.y) * p;
    // 폭발광 위에 어두운 외곽과 차가운 색을 겹친다. 번쩍임 설정에 따라 밝기만 낮춘다.
    var alpha = fade * this.fl.ring;
    R.line(3, o.x, o.y, x, y, 9, 0.02, 0.06, 0.08, fade);
    R.line(3, o.x, o.y, x, y, 4, 0.28, 1, 0.94, alpha);
    R.disc(3, x, y, 6 * fade, 0.78, 1, 0.98, alpha);
  };

  Fx.prototype.event = function (ev, sim) {
    var w = sim.world, C = PG.COL, a, i, e, c, pow, o, s; if (this.stage) this.stage.event(ev, sim);
    switch (ev.t) {
      case 'shot':
        this.muzzle(ev.x, ev.y, ev.a, MUZ[ev.kind === 'packet' && sim.oc.rapid_fire && sim.oc.rapid_fire.on > 0 ? 'rapid' : ev.kind] || MUZ.packet);
        if (ev.kind !== 'drone') { this.coreSqV -= 0.45; o = ev.kind === 'rail' ? 46 : 26; this.kick(-Math.cos(ev.a) * o, -Math.sin(ev.a) * o); }
        break;
      case 'hit': {
        a = Math.atan2(ev.ny, ev.nx);
        if (this.armHit && this.armHit(ev, this.find(sim, ev.id))) break; // 무기는 저마다의 명중(js/weapon-view.js)
        if (ev.crit) {
          this.flare(ev.x, ev.y, 104, 0.13, 3.0, 1.9, 0.6, 1, 1.0, a + 0.4); this.fire(ev.x, ev.y, 3, 24, 90, 0.26, [3.0, 1.3, 0.3], 1);
          this.sparks(ev.x, ev.y, a, 0.8, 13, 180, 760, 3.0, 1.9, 0.5, 0.36); this.sparks(ev.x, ev.y, a, Math.PI, 6, 90, 300, 3.0, 2.4, 1.4, 0.24);
        } else {
          this.flare(ev.x, ev.y, 34, 0.08, 2.5, 1.9, 1.2, 0.95, 0.25); this.sparks(ev.x, ev.y, a, 0.6, 7, 150, 520, 2.7, 1.6, 0.6, 0.24);
          for (i = 0; i < 2; i++) { o = a + rr(-1, 1); s = rr(60, 190); this.add(PIXEL, ev.x, ev.y, Math.cos(o) * s, Math.sin(o) * s, rr(0.2, 0.4), rr(3, 5), 0, 0.75, 0.7, 0.68, 1, 3); }
        }
        e = this.find(sim, ev.id);
        if (e) {
          var v = this.vis(e); v.fl = 1; v.fc = ev.crit ? 1 : 0;
          this.squash(e, (ev.crit ? 0.42 : 0.2) * (PG.isBoss(e.type) ? 0.22 : e.type === 'ddos_tank' ? 0.5 : 1), a);
        }
        if (ev.kind === 'arc') { // 방화벽에 덴 적: 닿은 자리가 달아오르고 불똥이 바깥으로 튄다
          this.fire(ev.x, ev.y, 3, 20, 80, 0.36, [3.0, 1.1, 0.2], 1); this.sparks(ev.x, ev.y, a, 0.9, 9, 160, 480, 2.8, 1.3, 0.3, 0.32); this.ring(ev.x, ev.y, 4, 38, 0.2, 5, 2.6, 1.2, 0.3, 0.9); this.light(ev.x, ev.y, 120, 0.16, 1.5, 0.7, 0.15);
        }
        if (ev.armor && !ev.crit) this.sparks(ev.x, ev.y, a, 0.5, 3, 200, 480, 2.4, 1.9, 1.0, 0.2);
        if (ev.crit) {
          o = this.ring(ev.x, ev.y, 6, 74, 0.24, 10, 2.8, 1.6, 0.4, 0.95); o.nz = 1 + rnd() * 5; o.sh = 0.35;
          this.light(ev.x, ev.y, 230, 0.2, 2.0, 1.1, 0.3);
          this.shake(0.10); this.push(a + Math.PI, 70);
          this.hitstop(PG.isBoss(ev.type) ? 40 : 28);
        } else if (PG.isBoss(ev.type) && rnd() < 0.10) this.hitstop(20);
        this.number(ev, e);
        break;
      }
      case 'kill':
        c = GORE[ev.type] || GORE.spam_bot; pow = c.pow;
        if (!PG.isBoss(ev.type)) {
          if (!this.armKill || !this.armKill(ev, pow)) this.explode(ev.x, ev.y, pow, c.c, pow > 2);
          this.debris(w, ev.x, ev.y, ev.vx || 0, ev.vy || 0, Math.round(c.n * (1 + this.comboHeat * 0.5) * (this.partSheet(ev.type) ? 0.5 : 1)), c.s, pow, c.c);
          this.corpse(ev);
          this.shake(pow > 2 ? 0.55 : 0.06 + pow * 0.045); a = Math.atan2(ev.y, ev.x); this.push(a, pow > 2 ? 300 : 18 + pow * 26); // 쏜 쪽(코어)에서 바깥으로 밀린다
          if (pow > 1.5) this.slabs(ev.x, ev.y, pow > 2 ? 8 : 3, pow > 2 ? 13 : 10, pow > 2 ? 24 : 15, pow > 2 ? 3.4 : 1.8, pow, c.c, null);
          if (pow > 1.5 && pow <= 2) { this.hitstop(32); this.zoomPunch(0.12); }
          if (pow > 2) { // 탱커: 속에 든 것이 잇달아 터진다
            this.hitstop(60, true); this.aberrate(0.8); this.zoomPunch(0.35); this.jolt(Math.atan2(ev.y, ev.x), 0.7);
            for (i = 1; i < 4; i++) (function (f, x, y, q) { f.later(0.09 * q, function () { f.explode(x, y, 1.1, [1, 0.5, 0.15], false); f.shake(0.14); }); })(this, ev.x + rr(-46, 46), ev.y + rr(-46, 46), i);
          }
          else if (ev.crit) this.hitstop(26);
        }
        break;
      case 'confickerRevive':
        e = ev.revived && this.find(sim, ev.revived);
        if (e) {
          this.ring(e.b.x, e.b.y, 12, 110, 0.48, 12, 0.6, 3, 1, 0.95);
          this.flare(e.b.x, e.b.y, 95, 0.18, 0.5, 2.8, 0.9, 0.9, 0.65);
          this.sparks(e.b.x, e.b.y, 0, Math.PI, 12, 90, 280, 0.6, 3, 1, 0.35);
        }
        break;
      case 'split':
        o = this.ring(ev.x, ev.y, 6, 104, 0.36, 14, 1.0, 2.4, 0.4, 0.95); o.nz = 2; this.fire(ev.x, ev.y, 4, 26, 130, 0.45, [0.8, 2.2, 0.3], 0.8);
        for (i = 0; i < 16; i++) { a = rnd() * TAU; o = rr(80, 300); this.add(EMBER, ev.x, ev.y, Math.cos(a) * o, Math.sin(a) * o, rr(0.3, 0.6), rr(5, 10), 0, 0.9, 2.1, 0.3, 0.9, 3.5); }
        this.shake(0.08);
        break;
      case 'bounce':
        a = Math.atan2(ev.ny, ev.nx);
        this.sparks(ev.x, ev.y, a, 0.8, ev.arc ? 14 : 8, 160, 560, 2.7, 1.7, 0.7, 0.26);
        if (ev.arc) this.ring(ev.x, ev.y, 3, 52, 0.22, 6, 0.6, 2.0, 2.4, 0.8);
        this.light(ev.x, ev.y, 120, 0.15, 1.3, 0.8, 0.35);
        break;
      case 'shotBlock': // 주포가 작은 탄을 막음: 0.1초에 네 개까지만
        if (!(Math.abs(this.time - this.blockT) < 0.1)) { this.blockT = this.time; this.blockN = 0; }
        if (++this.blockN > 4) break;
        this.sparks(ev.x, ev.y, ev.a, 1.1, 5, 90, 300, 2.2, 1.7, 0.8, 0.18);
        this.ring(ev.x, ev.y, 2, 18, 0.14, 3, 1.5, 1.5, 1.3, 0.7 * this.fl.ring);
        break;
      case 'chain': // 전기 연쇄: 굵은 번개가 튀고, 지나간 자리마다 한동안 지직거린다
        this.lightning(ev.pts);
        break;
      case 'pulse':
        c = ev.kind === 'cool' ? C.ice : ev.kind === 'boss' ? C.red : ev.kind === 'backup' ? C.green : ev.kind === 'firewall' ? C.amber : COOL;
        o = this.ring(ev.x, ev.y, 40, ev.r, 0.55, 30, c[0] * 2.2 + 0.2, c[1] * 2.2 + 0.2, c[2] * 2.2 + 0.2, 1); o.sh = 1.5; o.nz = 4;
        this.ring(ev.x, ev.y, 20, ev.r * 0.86, 0.66, 7, 1.7, 1.9, 2.1, 0.7);
        this.flare(ev.x, ev.y, Math.min(300, ev.r * 0.7), 0.16, c[0] * 2 + 0.5, c[1] * 2 + 0.5, c[2] * 2 + 0.5, 0.9, 0.9);
        if (ev.kind === 'card' || ev.kind === 'backup') this.empPulse(ev.x, ev.y, 40, ev.r, c); // EMP 고리: 둘레를 따라 전기가 기어 다닌다
        if (ev.kind === 'firewall') { this.fire(ev.x, ev.y, 1, 60, 0, 0.3, [2.6, 1.3, 0.3], 0.9, 0.5); for (i = 0; i < 18; i++) { a = i / 18 * TAU; o = this.add(JET, ev.x + Math.cos(a) * 120, ev.y + Math.sin(a) * 120, Math.cos(a) * 340, Math.sin(a) * 340, 0.34, 90, 20, 2.8, 1.2, 0.25, 0.9, 2); o.q = a; o.w = 0; } }
        if (ev.kind === 'boss') { this.fire(ev.x, ev.y, 12, 60, 420, 0.6, [3, 0.5, 0.4], 1); this.decal(ev.x, ev.y, 150, [1, 0.2, 0.2]); }
        if (ev.kind === 'cool') { // 냉각: 서리가 바닥을 덮고 결정이 흩날린다
          this.coldT = 3.2;
          this.frostWave(ev.x, ev.y, 874, 430);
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
      case 'chainLink':
      case 'blastLink':
        if (this.strokes.length < 48) {
          o = this.stroke('blastLink', ev.x, ev.y, 0.24);
          o.x2 = ev.x2; o.y2 = ev.y2; o.eid = ev.eid;
          // 연달아 죽은 적은 앞 선이 닿을 때부터 표시한다. 판의 진행은 그대로 둔다.
          for (i = this.strokes.length - 2; ev.fromId && i >= 0; i--) {
            var prev = this.strokes[i];
            if (prev.k === 'blastLink' && prev.eid === ev.fromId) { o.t = clamp(prev.t - 0.065, -0.2, 0); break; }
          }
        }
        break;
      case 'blast':
        if (ev.kind === 'boom') { this.boom(ev); break; } if (ev.kind === 'shard' || ev.kind === 'missile' || ev.kind === 'chain') break; // 깨짐·미사일은 제 사건에서 그린다
        if (ev.kind === 'zap') { o = this.ring(ev.x, ev.y, 10, ev.r * 1.15, 0.3, 14, 1.6, 1.6, 2.4, 0.85); o.nz = 2; this.zap(ev.x, ev.y, ev.r * 0.8, 0.5, [1.7, 1.7, 2.5]); this.flare(ev.x, ev.y, ev.r, 0.13, 1.7, 1.7, 2.4, 0.6, 0.9); this.sparks(ev.x, ev.y, 0, Math.PI, 16, 220, 680, 1.7, 1.7, 2.5, 0.32); break; }
        this.plasmaBurst(ev.x, ev.y, ev.r); // 과부하 버스트
        break;
      case 'ping':
        this.flare(ev.x, ev.y, 46, 0.14, 3, 0.7, 0.5, 0.95, 0.5); o = this.add(JET, ev.x, ev.y, 0, 0, 0.12, 48, 13, 3, 0.6, 0.4, 0.95, 0); o.q = ev.a; o.w = 0;
        this.sparks(ev.x, ev.y, ev.a, 0.5, 5, 80, 260, 2.6, 0.7, 0.5, 0.2);
        break;
      case 'coreHit':
        a = Math.atan2(ev.y, ev.x);
        if (ev.blocked) {
          this.sparks(ev.x, ev.y, a, 1.1, this.shieldHits.length < 3 ? 12 : 4, 120, 440, 2.4, 1.6, 0.4, 0.3);
          if (this.shieldHits.length < 3) this.ring(ev.x, ev.y, 6, 60, 0.26, 6, 1.4, 1.0, 0.25, 0.7); o = this._new(this.shieldHits); o.a = a; o.t = 0;
        } else {
          pow = clamp(ev.dmg / 14, 0.15, 1.4);
          var big = ev.dmg >= 8 || sim.core.hp < sim.core.maxHp * 0.3;
          this.coreFlash = Math.max(this.coreFlash, big ? 1 : 0.45); this.coreSqV += 1.5 + pow * 5;
          o = this._new(this.nicks); o.a = a; o.p = pow; o.t = 0;
          this.sparks(ev.x, ev.y, a, 1.2, 10 + pow * 14, 120, 560, 2.8, 0.7, 0.4, 0.4); this.fire(ev.x, ev.y, 1 + pow * 2, 13 + pow * 8, 90, 0.28, [2.8, 0.9, 0.2], 1); this.flare(ev.x, ev.y, 40 + pow * 36, 0.10, 2.6, 0.8, 0.5, 0.9, 0.6);
          if (big) { this.ring(0, 0, PG.CORE.r, PG.CORE.r + 90 + pow * 70, 0.36, 10, 2.4, 0.5, 0.4, 0.8); this.light(0, 0, 260, 0.3, 1.6, 0.25, 0.2); }
          this.shake(big ? 0.16 + pow * 0.36 : 0.05 + pow * 0.2); this.kick(-Math.cos(a) * 260 * pow, -Math.sin(a) * 260 * pow); this.jolt(a, 0.25 + pow * 0.5);
          // 화면 전체를 덮는 색은 쓰지 않는다. 잇달아 맞아도 가장자리와 화면 깨짐은 1초에 한 번이다
          if (big && this.edgeHit(a, 0.42 + pow * 0.27)) { this.aberr = Math.max(this.aberr, 0.35 + pow * 0.6); if (pow > 0.8) this.glitch = Math.max(this.glitch, 0.45); }
          if (pow > 0.8) this.hitstop(44, true);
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
        this.screenFlash(1, 0.62, 0.15, 0.45); this.shake(0.7); this.hitstop(60, true); this.slow(0.9, 0.35); this.zoomPunch(0.7); this.aberr = 1.2; this.bloomPulse(0.5);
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
        this.iced = {};
        this.glitch = Math.max(this.glitch, ev.boss ? 0.8 : 0.3); this.pulse = 1; this.pulseCol = ev.boss ? [1.2, 0.08, 0.10] : [0.7, 0.45, 0.15];
        c = ev.boss ? [2.4, 0.45, 0.35] : [1.2, 1.35, 1.4];
        o = this.ring(0, 0, 90, 1350, 0.9, 12, c[0], c[1], c[2], 0.6); o.nz = 2; o.sh = 0.7;
        for (i = 0; i < 30; i++) { a = rnd() * TAU; o = rr(150, 360); this.add(SPARK, Math.cos(a) * 90, Math.sin(a) * 90, Math.cos(a) * o * 3, Math.sin(a) * o * 3, rr(0.4, 0.8), 3, 0, c[0], c[1], c[2], 0.9, 2.4).l = 0.05; }
        this.light(0, 0, 1000, 0.8, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5); this.zoomPunch(0.4); this.shake(0.16);
        break;
      case 'waveClear': // 방어 성공: 따뜻한 불빛이 돌아오는 물결, 흩어진 조각이 코어로 빨려 든다
        this.pulse = 1; this.pulseCol = [0.8, 0.55, 0.2];
        o = this.ring(0, 0, 60, 1150, 1.1, 34, 1.7, 1.35, 0.75, 0.8); o.sh = 1.2; o.nz = 3;
        this.flare(0, 0, 330, 0.3, 1.9, 1.5, 0.9, 0.8, 1.0); this.light(0, 0, 1500, 1.1, 1.2, 0.95, 0.5);
        for (i = 0; i < 80 * this.lite; i++) { a = rnd() * TAU; o = rr(260, 760); s = rr(0.55, 1.0); this.add(i % 3 ? PIXEL : SPARK, Math.cos(a) * o, Math.sin(a) * o * 0.6, -Math.cos(a) * o / s * 0.95, -Math.sin(a) * o * 0.6 / s * 0.95, s, rr(4, 8), 2, 1.7, 1.35, 0.75, 1, 0).l = 0.06; }
        this.zoomPunch(0.5); this.shake(0.2);
        break;
      case 'bossSpawn': // 보스 등장: 불이 꺼지고 붉은 경보. 들어오는 쪽 벽이 터져 나온다
        s = ev.x > 0 ? 1 : -1; this.warnT = 3.2; this.warnS = s; this.stomped = false;
        this.bossWarn(s, PG.C.WALL_X); this.panTo = s * 210; this.panHold = 2.2;
        this.debris(w, s * 870, 0, -s * 420, 0, 40, 13, 3, [1, 0.3, 0.25]);
        break;
      case 'bossPhase':
        this.glitch = 1; this.shake(0.9); this.hitstop(60, true); this.screenFlash(1, 0.1, 0.3, 0.32); this.aberr = 1.4;
        if (sim.boss) this.bossRage(sim.boss.b.x, sim.boss.b.y);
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

  // 처치 폭발. 한 화면에 수십 개가 이어질 수 있어 먼저 온 몇 개만 다 그리고 나머지는 고리만 그린다
  var BOOM = [2.6, 1.15, 0.3];
  Fx.prototype.boom = function (ev) {
    var n = this.boomN = (this.boomN || 0) + 1, m = this.boomCol && this.boomCol(ev); if (n > 14) return; // 무기로 잡았으면 그 무기 색으로 터진다
    this.pocket(ev.x, ev.y, ev.r, m ? m.c : BOOM, n > 6 ? 2 : n > 3 ? 1 : 0, m && (m.k === 'ice' || m.k === 'frost'));
  };

  Fx.prototype.find = function (sim, id) {
    var l = sim.enemies; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null;
  };

  // 뭉친 떼가 함께 맞으면 숫자가 겹겹이 쌓여 적을 가린다. 갓 뜬 숫자 가까이에는 더 센 것 하나만 남긴다(own: 같은 적의 숫자)
  Fx.prototype.crowded = function (ev, own) {
    var l = this.pops, i, n, o, dx, dy, r, k = this.textK; if (ev.type && PG.isBoss(ev.type)) return false; // 보스는 숫자가 곧 타격감이다
    for (n = 0; n < 2; n++) for (i = l.length - 1; i >= 0; i--) { // 먼저 더 센 것이 있는지 보고, 없으면 약한 것을 물린다
      o = l[i]; if (o === own || o.t > 0.38 || o.d <= 0 || !(o.val > 0)) continue; r = (o.crit ? 105 : ev.crit ? 70 : 46) * k; dx = o.x0 - ev.x; dy = o.y0 - ev.y; if (dx * dx + dy * dy > r * r) continue;
      if (n) o.d = o.t < 0.12 ? 0 : Math.min(o.d, o.t + 0.08); else if (o.crit && !ev.crit || !!o.crit === !!ev.crit && o.val >= ev.dmg) return true;
    }
    return false;
  };

  // 한 적에게 짧은 사이 들어간 피해는 숫자 하나로 모은다(화면이 숫자로 덮이지 않게)
  Fx.prototype.number = function (ev, e, tint) { // tint: 무기 색
    if (e && e.atk === 'dash') return; // 돌진 예고가 숫자에 묻히지 않게
   
    var v = e && this.vis(e), old = v && v.pop;
    if (old && old.t < (tint && /laser|frost|burn/.test(ev.kind) ? 0.3 : old.crit ? 0.2 : 0.16) && (old.crit || !ev.crit)) {
      old.val += ev.dmg; old.str = PG.num(Math.round(old.val)) + (old.crit ? '!' : ''); old.t = Math.min(old.t, 0.03); old.size = Math.min(old.crit ? 54 / Math.sqrt(this.textK) : 28, old.size + (ev.crit ? 3 : 1)); return;
    }
    if (!ev.crit && this.pops.length > 14) return; // 떼가 한꺼번에 맞을 때 작은 숫자가 적을 덮지 않게
    if (this.crowded(ev, old)) return;
    if (old && old.t < 0.16) old.d = 0; // 치명타가 이어 나오면 작은 숫자는 물러난다
    var small = !ev.crit && ev.type && (ev.type === 'spam_bot' || ev.type === 'bug_mini' || ev.type === 'lovebug_mini'); this.side = -this.side;
    var c = ev.crit, big = clamp(ev.dmg / 40, 0, 1);
    var p = this.pop({
      x: ev.x + rr(-8, 8), y: this.ux ? ev.y : (e ? Math.min(ev.y, e.b.y) - Math.min(e.b.r, 60) * 0.7 : ev.y) - (c ? 26 : 10), up: this.ux ? (e ? Math.min(e.b.r, 60) * 0.9 : 0) + (c ? 26 : 10) : 0, vx: (ev.nx || 0) * 30 + this.side * rr(c ? 50 : 20, c ? 120 : 70), vy: c ? -300 : -220, g: c ? 720 : 600,
      str: PG.num(Math.round(ev.dmg)) + (c ? '!' : ''), val: ev.dmg, size: c ? (34 + big * 12) / Math.sqrt(this.textK) : (small ? 16 : 20) + big * 6, rot: c ? rr(-0.26, 0.26) : rr(-0.06, 0.06), vr: c ? rr(-0.5, 0.5) : 0,
      r: c ? 1.5 : 0.95, gg: c ? 1.05 : 1.05, b: c ? 0.16 : 1.15, d: c ? 0.85 : small ? 0.42 : 0.6, crit: c
    });
    if (tint && !c) { p.r = 0.45 + tint[0] * 0.28; p.gg = 0.45 + tint[1] * 0.28; p.b = 0.45 + tint[2] * 0.28; }
    if (v) v.pop = p;
  };

  Fx.prototype.corpse = function (ev) {
    var o = this._new(this.corpses); o.type = ev.type; o.x = ev.x; o.y = ev.y; o.vx = (ev.vx || 0) * 0.5; o.vy = (ev.vy || 0) * 0.5; o.a = ev.a == null ? Math.atan2(-ev.y, -ev.x) : ev.a; o.r = ev.r; o.t = 0; o.va = rr(-3, 3); o.d = 0.3; o.at = ev.type === 'ddos_tank' ? 0.17 : 0.095; o.done = false; return o;
  };

  // 보스 격파. 큰 폭발의 순간에 물리 파편을 쏟는다
  Fx.prototype.bossDie = function (ev, w) {
    var type = ev.type || 'ransom_boss', c = (GORE[type] || GORE.ransom_boss).c, r = (PG.ENEMIES[type] || PG.ENEMIES.ransom_boss).r, f = this, o;
    this.debris(w, ev.x, ev.y, 0, 0, 40, 12, 4, c); this.slabs(ev.x, ev.y, 8, 14, 28, 3, 3, c, null);
    o = this.corpse(ev); o.type = type; o.vx = o.vy = 0; o.r = r; o.va = 0.25; o.d = 1.0; o.at = 0.62;
    this.bossKill(ev.x, ev.y, c, function (x, y) { f.debris(w, x, y, 0, 0, 150, 17, 6, c); f.debris(w, x, y, 0, 0, 70, 9, 6.5, [1, 0.7, 0.2]); f.slabs(x, y, 34, 13, 32, 6, 6, STEEL, null); });
  };

  // ---------- 갱신. gdt=게임 시간, rdt=실제 시간 ----------
  Fx.prototype.update = function (gdt, rdt, sim) {
    var i, o, k, v, h, l = sim ? sim.enemies : [];
    this.boomN = 0; this.heat = this.comboHeat; this.step(gdt, rdt); adv(this.nicks, gdt); adv(this.shieldHits, gdt);
    if (this.coldT > 0) this.coldT -= gdt; if (this.warnT > 0) this.warnT -= rdt;
    this.cold += ((this.coldT > 0 ? Math.min(1, this.coldT) : 0) - this.cold) * Math.min(1, gdt * 5);
    if (sim && sim.boss && this.warnT > 0 && !this.stomped && Math.abs(sim.boss.b.x) < PG.C.WALL_X - 60) { this.stomped = true; this.bossStomp(sim.boss.b.x, sim.boss.b.y); this.slabs(sim.boss.b.x, sim.boss.b.y, 7, 14, 30, 3, 3, STEEL, Math.atan2(-sim.boss.b.y, -sim.boss.b.x)); if (this.hear) this.hear('wreck', { x: sim.boss.b.x / 960, gain: 1.2, pitch: -5 }); } // 보스가 벽을 넘어 들어선 순간
    for (i = 0; i < this.corpses.length; i++) { o = this.corpses[i]; o.x += o.vx * gdt; o.y += o.vy * gdt; o.a += o.va * gdt; if (!o.done && o.t + gdt >= o.at && sim) { o.done = true; this.parts(sim.world, o); } }
    adv(this.corpses, gdt);
    for (i = this.pops.length - 1; i >= 0; i--) {
      o = this.pops[i]; o.t += gdt; if (o.t >= o.d) { this.pops.splice(i, 1); continue; }
      o.vy += o.g * gdt; if (o.vy > 60) o.vy = 60; o.x += o.vx * gdt; o.y += o.vy * gdt; o.vx *= Math.exp(-2.5 * gdt); o.rot += o.vr * gdt;
    }
    // 찌그러짐 스프링
    h = Math.min(gdt, 1 / 30);
    for (i = 0; i < l.length; i++) {
      v = this.vis(l[i]); v.v += (-520 * v.s - 17 * v.v) * h; v.s = clamp(v.s + v.v * h, -0.42, 0.42);
      v.fl = Math.max(0, v.fl - gdt * 11); v.in = Math.min(1, v.in + gdt * 3.5);
    }
    h = Math.min(rdt, 1 / 30);
    this.coreSqV += (-340 * this.coreSq - 15 * this.coreSqV) * h; this.coreSq = clamp(this.coreSq + this.coreSqV * h, -0.25, 0.25);
    this.coreFlash = Math.max(0, this.coreFlash - rdt * 6);
    if (sim && this.stage && this.R) { // 방 바꾸기: 다음 방에 내려앉는 순간 먼지와 흔들림
      this.stage.calm = this.calm; o = this.R; if (this.stage.update(rdt, sim, this._ready || (this._ready = function (q) { return o.roomReady(q); }))) { this.shake(0.5); this.pulse = 1; this.pulseCol = null; k = this.ring(0, 0, 80, 900, 0.8, 20, 1.6, 1.8, 2.0, 0.7); k.nz = 3; k.sh = 0.9; for (i = 0; i < 22; i++) { v = rnd() * TAU; this.add(PUFF, Math.cos(v) * 110, Math.sin(v) * 110, Math.cos(v) * rr(200, 640), Math.sin(v) * rr(140, 420), rr(0.7, 1.4), 40, 110, 0.5, 0.6, 0.8, 0.35, 1.8).h = 0; } }
    }
    if (sim) {
      var hp = sim.core.hp / sim.core.maxHp, dz = sim.state === 'lost' ? 1 : sim.state === 'won' || sim.outroT > 0 ? 0 : clamp((0.42 - hp) / 0.42, 0, 1);
      this.danger += (dz - this.danger) * Math.min(1, rdt * 4);
      this.boss += ((sim.boss ? 1 : 0) - this.boss) * Math.min(1, rdt * 1.6);
      this.comboHeat += (clamp(sim.combo / 60, 0, 1) - this.comboHeat) * Math.min(1, rdt * 5);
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

  Fx.K = K;
  PG.Fx = Fx; PG.GORE = GORE;
})(globalThis.PG = globalThis.PG || {});
