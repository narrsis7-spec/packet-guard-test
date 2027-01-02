/* 패킷 가드 — 3단 궤도 서버실의 물리: 저중력과 태양풍. 값은 PG.STAGES[2]의 orbit·solar. PG.Sim에 덧붙인다. DOM 없음, 난수는 sim.rand 하나.
   rule.orbit이 없는 단에서는 아무것도 하지 않는다(1·2단 결과가 그대로다) */
(function (PG) {
  'use strict';

  var P = PG.Sim.prototype, U = PG.Sim.util, C = PG.C, DT = C.DT, TAU = Math.PI * 2, clamp = U.clamp, hyp = U.hyp;
  var DEBRIS = ['gravity', 'rest', 'fric', 'drag', 'wallRest'];
  function wrapOf(name, f) { var old = P[name]; P[name] = function () { return f.call(this, old, arguments); }; }
  // 저중력을 타는 적: 보스, 이음으로 매인 것, 포크 폭탄을 도는 조각은 빼고
  function free(e) { return !e.dead && !e.def.boss && !e.def.block && !e.own; }
  // 제 힘보다 빠르게 코어에서 멀어지는 중(밀렸다)
  function pushed(e) { var b = e.b; return b.vx * b.x + b.vy * b.y > 0 && hyp(b.vx, b.vy) > e.def.speed * 1.2; }

  // 웨이브마다 _setRule이 부른다. 파편의 물리와 태양풍의 때를 새로 건다
  var weakSolar = Object.assign({}, PG.STAGES[2].solar, { every: 22, body: 85, shot: 130, debris: 120, weak: 0.8 });
  P.solarRule = function () {
    if (this.rule.solar) return this.rule.solar;
    if (!this.plain && this.diff === 'extreme' && this.wave < 10)
      return weakSolar;
  };
  P._orbitRule = function () {
    var O = this.rule.orbit, S = this.solarRule(), D = this.world.debris, self = this;
    if (!this._debris0) { this._debris0 = {}; DEBRIS.forEach(function (k) { self._debris0[k] = D[k]; }); }
    DEBRIS.forEach(function (k) { D[k] = O && O.debris[k] !== undefined ? O.debris[k] : self._debris0[k]; });
    if (this.solar && this.solar.phase === 'blow') this._solarEnd();
    // phase: 'idle' | 'warn'(예고) | 'blow'(부는 중), t: 이 국면의 남은 초, a·x·y: 부는 방향, k: 지금 세기 0~1, power: 웨이브마다 커지는 배수
    this.solar = S ? { phase: 'idle', t: S.first, a: 0, x: 1, y: 0, k: 0, power: 1, weak: false, held: false } : null;
  };

  // ── 저중력 ─────────────────────────────────────────────
  // 발 디딜 곳이 없어 조종하는 힘이 약하다. 한번 밀리면 멀리 미끄러지고, 얼거나 기절해도 바로 서지 않는다
  wrapOf('_steer', function (old, a) {
    var O = this.rule.orbit, e = a[0];
    if (!O || !free(e)) return old.apply(this, a);
    if (!e.b.inside) { if (pushed(e)) { e.b.fx -= e.b.vx * 2 * e.b.m; e.b.fy -= e.b.vy * 2 * e.b.m; } return old.apply(this, a); } // 화면 밖으로 밀려난 적은 얼른 돌아온다
    return old.call(this, e, a[1], a[2], a[3] * (pushed(e) || !a[1] && !a[2] ? O.slip : O.grip));
  });
  wrapOf('_spawn', function (old, a) {
    var e = old.apply(this, a), O = this.rule.orbit;
    if (O && !e.def.boss && !e.def.block) e.b.damp = O.damp;
    return e;
  });
  // 벽이나 방화벽에 튕긴 탄만 휜다. 겨눠 쏜 탄은 튕기기 전까지 곧게 간다
  wrapOf('_onBounce', function (old, a) { old.apply(this, a); if (this.rule.orbit) a[0].orb = true; });

  // 빠르기는 그대로 두고 방향만 코어 쪽으로 돌린다. 곧장 멀어지는 것은 side 쪽으로 돈다
  function curl(o, turn, side) {
    var d = hyp(o.x, o.y), v = hyp(o.vx, o.vy), k, s, c, x;
    if (d < 1 || v < 1) return;
    k = (o.vy * o.x - o.vx * o.y) / (d * v); // >0이면 시계 방향으로 돌려야 코어를 본다
    s = Math.abs(k) < 0.12 && o.vx * o.x + o.vy * o.y > 0 ? side : k > 0 ? 1 : -1;
    k = turn * clamp(420 / d, 0.5, 1.5) * DT * s; c = Math.cos(k); s = Math.sin(k); x = o.vx;
    o.vx = x * c - o.vy * s; o.vy = x * s + o.vy * c;
  }

  P._stepOrbit = function () {
    var O = this.rule.orbit, i, e, b, p, l;
    this._stepSolar();
    if (!O) { if (this.solar.k > 0) this._blow(); return; }
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i]; b = e.b;
      if (!free(e) || !b.inside) continue;
      // 밀려서 코어에서 멀어지는 동안만 휜다. 스스로 다가오는 길은 건드리지 않으므로 영영 돌기만 하는 적은 없다
      if (pushed(e)) curl(b, O.turn, e.side);
    }
    for (l = this.world.shots, i = 0; i < l.length; i++) { p = l[i]; if (p.orb && p.alive) curl(p, O.shotTurn, p.id & 1 ? 1 : -1); }
    this._stepFloat(O);
    if (this.solar.k > 0) this._blow();
  };

  // 파편: 떠오르다 금방 느려져 낮은 높이에 머물고, 코어 둘레로 천천히 흘러간다. 장식이라 규칙에는 영향이 없다
  P._stepFloat = function (O) {
    var D = this.world.debris, it = D.items, F = O.debris, lift = 1 / (1 + F.lift * DT), keep = (1 - 1 / F.stay) * DT, q = F.turn * DT, i, d, k;
    if (!D.count) return;
    for (i = 0; i < it.length; i++) {
      d = it[i]; if (!d.alive) continue;
      d.life += keep; if (d.still) continue;
      d.vz *= lift;
      if (d.vx * d.vx + d.vy * d.vy > 400) { k = d.vy * d.x > d.vx * d.y ? q : -q; d.vx -= d.vy * k; d.vy += d.vx * k; } // curl과 같은 방향. 수가 많아 작은 각으로 어림한다
    }
  };

  // ── 태양풍 ─────────────────────────────────────────────
  // 보스가 곧 나오거나 막 들어오는 중이면 미룬다
  P._solarBusy = function (S) {
    var i, s, e = this.boss;
    if (e) return !e.b.inside || e.bossT < S.bossGap;
    for (i = 0; i < this._spawns.length; i++) { s = this._spawns[i]; if (s.left > 0 && PG.isBoss(s.g.type) && s.t - this.waveTime < S.warn + S.dur + S.bossGap) return true; }
    return false;
  };
  function info(t, w, left, S) { return { t: t, a: w.a, x: w.x, y: w.y, left: left, dur: S.dur, power: w.power }; }
  P._solarEnd = function () {
    var w = this.solar, S = this.solarRule() || PG.STAGES[2].solar;
    w.phase = 'idle'; w.t = S.every; w.k = 0; w.weak = false;
    this._ev(info('solarEnd', w, 0, S));
  };
  P._stepSolar = function () {
    var w = this.solar, S = this.solarRule(), i, e;
    if (this.outroT > 0 || this.clearT > 0) { if (w.phase !== 'idle') this._solarEnd(); return; } // 웨이브가 끝났으면 예고도 거둔다
    w.t -= DT;
    if (w.phase === 'idle') {
      if (w.t > 1e-9) return;
      if (this._solarBusy(S)) { w.t = 0; w.held = true; return; }
      w.phase = 'warn'; w.held = false; w.t = S.warn; w.a = U.wrap(this.rand() * TAU); w.x = Math.cos(w.a); w.y = Math.sin(w.a);
      w.power = Math.min(3, 1 + S.grow * Math.max(0, this.wave - 2 * PG.STAGE_LEN));
      this._ev(info('solarWarn', w, S.warn, S));
      return;
    }
    if (w.phase === 'warn') {
      if (w.t > 1e-9) return;
      w.phase = 'blow'; w.t = S.dur; w.weak = true; this._ev(info('solarStart', w, S.dur, S));
    }
    if (w.t <= 1e-9) { this._solarEnd(); return; }
    w.k = Math.min(1, (S.dur - w.t + DT) / S.ramp, w.t / S.ramp);
    w.weak = S.dur - w.t < S.weakFor;
    for (i = 0; i < this.enemies.length; i++) { // EMP: 보호막이 꺼지고 교란된다(시한 폭탄의 시계와 유령의 거울도 이때 멈춘다. js/foes3.js)
      e = this.enemies[i]; if (e.dead || e.hidden || !e.b.inside) continue;
      if (e.shield > 0) { e.shield = 0; this._ev({ t: 'shieldBreak', x: e.b.x, y: e.b.y, id: e.id, r: e.b.r }); }
      e.jam = Math.max(e.jam || 0, 0.1);
    }
  };
  // 한쪽으로 민다. 몸은 넓고 가벼울수록 잘 밀린다
  P._blow = function () {
    var w = this.solar, S = this.solarRule(), k = w.k * w.power, i, e, b, f, l, p, D = this.world.debris;
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i]; b = e.b; if (!free(e) || !b.inside) continue;
      f = S.body * k * Math.min(1, b.r * b.r / 400 / b.m) * b.m;
      b.fx += w.x * f; b.fy += w.y * f;
    }
    for (l = this.world.shots, f = S.shot * k * DT, i = 0; i < l.length; i++) { p = l[i]; p.vx += w.x * f; p.vy += w.y * f; }
    if (D.count) for (l = D.items, f = S.debris * k * DT, i = 0; i < l.length; i++) { p = l[i]; if (!p.alive) continue; p.vx += w.x * f; p.vy += w.y * f; p.still = false; }
  };
  // 포탑은 바람을 셈해 겨눈다: 날아가는 동안 밀릴 만큼 거슬러 쏘아, 탄이 휘어 들어가 맞는다
  wrapOf('_fire', function (old, a) {
    var w = this.solar, e = w && w.k > 0 ? this._byId(a[5]) : null, d, T;
    if (!e) return old.apply(this, a);
    d = Math.max(1, hyp(e.b.x - a[0], e.b.y - a[1])); T = d / PG.CORE.shotSpeed;
    d = (w.y * Math.cos(a[2]) - w.x * Math.sin(a[2])) * this.solarRule().shot * w.k * w.power * 0.5 * T * T / d;
    return old.call(this, a[0], a[1], a[2] - Math.asin(clamp(d, -0.5, 0.5)), a[3], a[4], a[5], a[6]);
  });
  // 바람이 부는 동안 트로이 목마는 보호막을 나눠 주지 못한다
  wrapOf('_trojan', function (old, a) {
    if (!this.solar || this.solar.phase !== 'blow' || !(a[0].aura <= 0.5)) return old.apply(this, a);
    a[0].cast = false; a[0].aura = 0.5 + a[8]; return old.apply(this, a);
  });
  // 우리 무기도 바람이 닿은 처음 잠깐은 느려진다(포탑·드론·무기 모두)
  wrapOf('_rateMul', function (old, a) { var r = old.apply(this, a); return this.solar && this.solar.weak ? r * this.solarRule().weak : r; });

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
