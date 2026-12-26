/* 패킷 가드 — 스테이지 2의 적·연쇄 폭발·루트킷과 스테이지 3의 적·제로데이 그리기와 그 사건의 이펙트. PG.View와 PG.Fx에 덧붙인다. 규칙(sim)은 읽기만 한다 */
(function (PG) {
  'use strict';
  var V = PG.View.prototype, F = PG.Fx.prototype, TAU = Math.PI * 2, rnd = Math.random;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, k) { return a + (b - a) * k; }

  // ───────── 바닥에 까는 것: 보호막을 나눠 주는 범위, 끌어당기는 소용돌이, 숨은 루트킷의 신호 ─────────
  V.foeGround = function (sim, k, t) {
    var R = this.R, l = sim.enemies, i, j, e, x, y, r, a, f, q, d;
    for (i = 0; i < l.length; i++) {
      e = l[i]; d = e.def; if (e.dead || !d.aura && !d.pull) continue;
      x = lerp(e.b.px, e.b.x, k); y = lerp(e.b.py, e.b.y, k);
      if (d.aura && e.cast) { f = 1 - clamp(e.aura / d.aura.windup, 0, 1); R.ring(2, x, y, d.aura.r * (0.35 + 0.65 * f), 4, 0.4, 1.5, 2.6, 0.35 + 0.5 * f); R.disc(0, x, y, d.aura.r * f, 0.05, 0.2, 0.34, 0.35); }
      if (d.pull) this.well(x, y, d.pull.r * (e.pull > 0 ? 1.25 : 1), t, e.pull > 0 ? 1 : 0.35, [2.6, 1.7, 0.4]);
    }
    this.sim3 = sim; // 제로데이가 태양풍을 읽는다
    e = sim.boss; if (e && e.type === 'zero_day_boss' && !e.dead) this.zeroGround(e, k, t);
    if (!e || e.type !== 'rootkit_boss' || e.dead) return;
    if (e.pull > 0) this.well(e.b.x, e.b.y, PG.ROOTKIT.pull.r, t, 1.2, [2.4, 0.5, 2.8]);
    if (e.hidden) { // 숨어 있는 동안 바닥에 찍히는 신호. 누르면 끌려 나온다
      f = 1 - clamp(e.sigT / PG.ROOTKIT.signal, 0, 1); x = e.sigX; y = e.sigY; r = e.b.r; a = e.hideT < PG.ROOTKIT.traceAfter ? 0.35 : 1;
      R.disc(0, x, y, r * 1.2, 0.16, 0.03, 0.20, 0.5 * a);
      for (j = 0; j < 3; j++) { q = (f + j / 3) % 1; R.ring(2, x, y, r * (0.35 + 0.95 * q), 4, 1.0, 2.8, 1.2, a * (1 - q)); }
      this.reticle(x, y, r * 1.25, t);
      R.light(x, y, 300, 0.25 * a, 0.9 * a, 0.35 * a);
    }
  };
  // 소용돌이: 안으로 감기는 팔 셋과 가장자리
  V.well = function (x, y, r, t, p, c) {
    var R = this.R, i, j, a, q;
    R.ring(2, x, y, r, 2, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, 0.35 * p);
    for (i = 0; i < 3; i++) for (j = 0; j < 7; j++) { q = ((j / 7 - t * (0.35 + 0.3 * p)) % 1 + 1) % 1; a = i * TAU / 3 + q * 2.6 - t * 0.7; R.ring(2, x, y, r * q, 3, c[0], c[1], c[2], 0.5 * p * Math.sin(q * Math.PI), a, a + 0.42); }
  };

  // ───────── 적 위에 얹는 것: 불붙은 심지, 크립토재커의 달아오름, 포크 조각의 고리 ─────────
  V.foeOver = function (e, x, y, t) {
    var R = this.R, r = e.b.r * this.B, f, j, a, n;
    if (e.fuse > 0) { f = 0.6 + 0.4 * Math.sin(t * 60 + e.seed); R.glow(2, x, y, r * 1.9, 3.0, 1.1, 0.25, 0.75 * f); R.ring(2, x, y, r * 1.35, 3, 3.2, 1.8, 0.5, 0.95 * f); }
    if (e.wind > 0) { // 달려들기 예고: 코어 쪽으로 길어지는 붉은 주황 줄. 무거운 적과 정예일수록 길고 굵다
      j = e.elite || e.def.mass >= 8 ? 1 : 0.45; f = 1 - e.wind / (e.elite === 'fast' && !e.leap ? PG.APPROACH.elite : PG.APPROACH.windup * (e.type === 'bug_worm' ? 1 : 1.5)); a = Math.atan2(-y, -x);
      R.line(2, x + Math.cos(a) * r, y + Math.sin(a) * r, x + Math.cos(a) * (r + 24 + 110 * j * f), y + Math.sin(a) * (r + 24 + 110 * j * f), 3 + 5 * j, 3.2, 0.9, 0.2, 0.35 + 0.55 * f);
    }
    if (e.type === 'cryptojacker') { f = e.pull > 0 ? 1 : 0.35; R.glow(2, x, y, r * (1.0 + 0.15 * Math.sin(t * 14)), 2.6, 1.6, 0.3, 0.45 * f); }
    if (e.type === 'fork_bomb') R.glow(2, x, y, r * 1.2, 2.4, 0.9, 0.2, 0.25 + 0.15 * Math.sin(t * 8 + e.seed));
    if (e.type === 'logic_bomb') { // 남은 시간이 줄어드는 고리. 돌진하면 붉게 깜박인다
      f = clamp((e.clock === undefined ? e.def.bomb.clock : e.clock) / e.def.bomb.clock, 0, 1); a = e.clock < e.def.bomb.rush ? 0.5 + 0.5 * Math.sin(t * 40) : 0.75;
      R.ring(2, x, y, r * 1.45, 4, 3, 0.5 + 1.2 * f, 0.25, a, -Math.PI / 2, -Math.PI / 2 + TAU * f); if (e.clock < 3) R.glow(2, x, y, r * 1.6, 2.6, 0.5, 0.15, 0.5 * a);
    }
    if (e.type === 'mitm_phantom') this.mirrorArc(x, y, r * 1.35, e, e.def.mirror, t);
    if (e.type === 'worm_hive') { n = e.pods === undefined ? e.def.nest.pods : e.pods; for (j = 0; j < n; j++) { a = -Math.PI / 2 + j * TAU / e.def.nest.pods; R.ring(2, x, y, r * 1.28, 5, 0.8, 2.4, 0.4, 0.85, a, a + 0.34); } } // 남은 알
    if (e.type === 'trojan' && e.cast) for (j = 0; j < 4; j++) { a = t * 5 + j * TAU / 4; R.ring(2, x, y, r * 1.3, 4, 0.6, 1.9, 3.0, 0.9, a, a + 0.7); }
  };

  // ───────── 루트킷 ─────────
  V.rootkit = function (e, k, t) {
    var R = this.R, b = e.b, BR = b.r * this.B, id = 'rootkit_boss', sh = this.at.sheet(id), v = this.fx.vis(e), x = lerp(b.px, b.x, k), y = lerp(b.py, b.y, k), w = BR / sh.meta.radius, p = e.phase || 0, anim, at, s = v.s, pulse = 0.5 + 0.5 * Math.sin(t * (3 + p * 2)), i, a, em = this.at.animLen(id, 'emerge');
    if (e.hidden) { // 바닥 아래로 가라앉은 그림자만 보인다
      R.sprite(0, this.at.frame(id, 'hidden', t), x, y, e.a || 0, w, w, 0.55, 0.75, 0.6, 0.42); return;
    }
    if (e.emergeT < em) { anim = 'emerge'; at = e.emergeT; } else if (e.atkT >= 0 && e.atkT < Math.max(0.6, this.at.animLen(id, 'attack'))) { anim = 'attack'; at = e.atkT; } else if (e.hitT < 0.05 && v.fc) { anim = 'hit'; at = e.hitT; } else { anim = 'move'; at = t; }
    R.glow(0, x, y + 16, BR * 1.7, 0, 0, 0, 0.6);
    R.glow(2, x, y, BR * (1.8 + 0.2 * pulse), 0.35, 0.06, 0.55, 0.30 + 0.14 * pulse);
    R.sprite(1, this.at.frame(id, anim, at), x, y, e.a || 0, w * (1 - s), w * (1 + s), 1.4, 1.35, 1.45, 1, v.fl * v.fl * (v.fc ? 0.22 : 0.14), 1.0, 1.1, 0.9, 34);
    R.light(x, y, 420, 0.5 + 0.2 * pulse, 0.22, 0.85);
    for (i = 0; i < 3 + p; i++) { a = t * (0.4 + p * 0.3) * (i % 2 ? -1 : 1) + i * 1.9; R.ring(2, x, y, BR * 1.16 + i * 7, 2.6, 1.2, 0.35, 2.4, 0.55, a, a + 0.9); }
    if (e.exposed > 0) { // 드러난 동안은 더 아프다: 초록 과녁과 줄어드는 고리
      R.glow(2, x, y, BR * 0.9, 0.5, 2.6, 0.9, 0.4 + 0.2 * Math.sin(t * 12)); this.weak(x, y, BR * 0.8, t);
      R.ring(2, x, y, BR * 1.5, 7, 0.7, 3.0, 1.2, 0.95, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(e.exposed / PG.ROOTKIT.exposed, 0, 1));
    }
    if (this.zero) this.weak(x, y, BR * 0.62, t);
    if (this.status) this.status(e, x, y, t);
    if (e.focus) this.reticle(x, y, BR * 1.4, t);
  };

  // 앞쪽 거울. 멈춰 있으면(과열·교란) 흐린 점선만 남는다
  V.mirrorArc = function (x, y, r, e, M, t) {
    var R = this.R, on = this.sim3 && this.sim3._mirrorUp(e), a = e.a || 0, i, f = 1 - (e.glare || 0) / M.hits;
    if (on) { R.ring(2, x, y, r, 6, 1.6, 2.4, 3.0, 0.95, a - M.arc, a + M.arc); R.ring(2, x, y, r + 9, 3, 2.8, 1.2 + f, 0.6 + 2 * f, 0.8, a - M.arc * f, a + M.arc * f); } // 바깥 줄은 과열까지 남은 횟수
    else for (i = -2; i < 3; i++) R.ring(2, x, y, r, 3, 0.7, 2.6, 1.1, 0.45 + 0.3 * Math.sin(t * 14), a + i * M.arc * 0.4 - 0.1, a + i * M.arc * 0.4 + 0.1);
  };

  // ───────── 제로데이 ─────────
  // 바닥: 창이 날아올 세 줄(예고 동안 차오른다)
  V.zeroGround = function (e, k, t) {
    if (e.atk !== 'lance') return;
    var R = this.R, L = PG.ZERODAY.lance, x = lerp(e.b.px, e.b.x, k), y = lerp(e.b.py, e.b.y, k), f = 1 - clamp(e.wind / PG.ZERODAY.windup, 0, 1), foe = Math.atan2(-y, -x), d = Math.sqrt(x * x + y * y), i, a, c, s;
    for (i = 0; i < L.lines; i++) {
      a = foe + (i - (L.lines - 1) / 2) * L.spread; c = Math.cos(a); s = Math.sin(a);
      R.line(2, x + c * e.b.r * this.B, y + s * e.b.r * this.B, x + c * d, y + s * d, 3, 2.8, 0.9, 0.25, 0.4);
      R.line(2, x + c * e.b.r * this.B, y + s * e.b.r * this.B, x + c * (e.b.r * this.B + (d - e.b.r * this.B) * f), y + s * (e.b.r * this.B + (d - e.b.r * this.B) * f), 9, 3, 1.2, 0.3, 0.85);
    }
  };
  V.zeroday = function (e, k, t) {
    var R = this.R, Z = PG.ZERODAY, sim = this.sim3, b = e.b, BR = b.r * this.B, id = 'zero_day_boss', sh = this.at.sheet(id), v = this.fx.vis(e), x = lerp(b.px, b.x, k), y = lerp(b.py, b.y, k), w = BR / sh.meta.radius, p = e.phase || 0, a = e.a || 0, s = v.s, pulse = 0.5 + 0.5 * Math.sin(t * (3 + p * 2)), wind = !!sim && sim._zeroWind(e), naked = wind || e.bare > 0, anim, at, i, q, f;
    // 바람이 부는 동안은 펼친 그림(rage)에 머물고, 그치면 거꾸로 접힌다
    this.petal = clamp((this.petal || 0) + (naked ? 1 : -1) * 0.05, 0, 1);
    if (this.petal > 0) { anim = 'rage'; at = this.petal * this.at.animLen(id, 'rage') * 0.999; } else if (e.atkT >= 0 && e.atkT < Math.max(0.6, this.at.animLen(id, 'attack'))) { anim = 'attack'; at = e.atkT * 0.45; } else if (e.hitT < 0.05 && v.fc) { anim = 'hit'; at = e.hitT; } else { anim = 'move'; at = t; }
    R.glow(0, x, y + 16, BR * 1.7, 0, 0, 0, 0.6);
    R.glow(0, x, y, BR * (1.9 + 0.2 * pulse), 0.5, 0.26, 0.05, 0.5); // 빛은 몸 아래에만. 위에 얹으면 검은 결정이 씻긴다
    R.sprite(1, this.at.frame(id, anim, at), x, y, a, w * (1 - s), w * (1 + s), 1.4, 1.35, 1.35, 1, v.fl * v.fl * (v.fc ? 0.22 : 0.12), 1.2, 1.1, 0.8, 26);
    R.light(x, y, 420, 0.42 + 0.12 * pulse, 0.34, 0.26);
    // 장갑이 막는 쪽은 어두운 주황 호, 틈은 밝은 호. 틈이 코어를 보면 초록이 된다
    for (i = 0; i < 2 && !naked; i++) {
      q = a + i * Math.PI; f = e.isOpen && Math.cos(q - Math.atan2(-y, -x)) > 0;
      R.ring(2, x, y, BR * 1.22, 5, 1.5, 0.55, 0.12, 0.55, q + Z.gap + 0.06, q + Math.PI - Z.gap - 0.06);
      R.ring(2, x, y, BR * 1.22, f ? 9 : 4, f ? 0.7 : 2.4, f ? 3.0 : 2.2, f ? 1.2 : 1.8, f ? 1 : 0.7, q - Z.gap, q + Z.gap);
    }
    if (e.isOpen) { R.glow(2, x, y, BR * (naked ? 0.6 : 0.4), 0.5, 2.6, 0.9, 0.25 + 0.15 * Math.sin(t * 12)); this.weak(x, y, BR * (naked ? 0.8 : 0.5), t); }
    if (naked) { f = wind ? sim.solar.t / PG.STAGES[2].solar.dur : e.bare / Z.mirror.open; R.ring(2, x, y, BR * 1.5, 7, 0.7, 3.0, 1.2, 0.95, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(f, 0, 1)); }
    if (e.mirror > 0) this.mirrorArc(x, y, BR * 1.4, e, Z.mirror, t);
    // 훔치는 중: 그 적의 그림이 핵으로 빨려 든다
    if (e.atk === 'steal') {
      f = clamp(e.wind / Z.stealWindup, 0, 1); q = { shield: 'trojan', mirror: 'mitm_phantom', bomb: 'logic_bomb' }[e.what]; i = 46 / this.at.sheet(q).meta.radius;
      for (var j = 0; j < 3; j++) { at = t * 2 + j * TAU / 3; R.sprite(1, this.at.frame(q, 'move', t), x + Math.cos(at) * BR * 2.1 * f, y + Math.sin(at) * BR * 2.1 * f, at + Math.PI, i * (0.5 + 0.5 * f), i * (0.5 + 0.5 * f), 1.5, 1.4, 1.2, 0.9); }
      R.ring(2, x, y, BR * (1 + 1.1 * f), 6, 2.8, 1.4, 0.3, 0.9);
    }
    if (this.status) this.status(e, x, y, t);
    if (e.focus) this.reticle(x, y, BR * 1.4, t);
  };
  var bossOf = V.boss;
  V.boss = function (e, k, t) { return e.type === 'zero_day_boss' ? this.zeroday(e, k, t) : bossOf.call(this, e, k, t); };

  // ───────── 사건 → 이펙트. main이 사건마다 부른다 ─────────
  F.foeEvent = function (ev, sim) {
    var i, a, o, n, f = this;
    switch (ev.t) {
      case 'chainLink': // 불이 옮겨붙는 줄
        if (this.nicks.length < 60) { a = Math.atan2(ev.y2 - ev.y, ev.x2 - ev.x); this.sparks(ev.x, ev.y, a, 0.12, 5, 500, 1100, 3.2, 1.5, 0.35, 0.16); }
        this.flare(ev.x2, ev.y2, 70, 0.1, 3.2, 1.6, 0.4, 0.8, 0.4); break;
      case 'chainBoom': // 단계가 깊을수록 붉은 주황에서 노란빛으로 뜨거워진다
        n = Math.min(1, (ev.n - 1) / 5);
        o = this.ring(ev.x, ev.y, 14, ev.r * 1.15, 0.30, 15, 2.6, 0.8 + n * 0.8, 0.2 + n * 0.6, 0.75); o.nz = 2; if (this.booms.length < 6) o.sh = 0.35;
        this.fire(ev.x, ev.y, 3, ev.r * 0.38, 240, 0.34, [2.5, 0.95 + n * 0.5, 0.22 + n * 0.35], 1, 0.3 + 0.35 * this.dazzle(0.25)); // 이어 터질수록 옅게
        this.sparks(ev.x, ev.y, 0, Math.PI, 9, 220, 700, 3.0, 1.4 + n * 0.8, 0.5 + n, 0.3);
        this.light(ev.x, ev.y, ev.r * 3, 0.28, 1.2, 0.5 + n * 0.3, 0.16 + n * 0.3); this.shake(0.05 + 0.03 * n);
        break;
      case 'grounded': o = this.ring(ev.x, ev.y, ev.r * 0.8, ev.r * 1.35, 0.3, 6, 1.4, 1.5, 1.7, 0.8); o.nz = 2; break; // 전기 내성이 다 찼음
      case 'prismVent': this.flare(ev.x, ev.y, 60, 0.3, 2.6, 0.9, 0.4, 0.7, 0.3); this.sparks(ev.x, ev.y, -Math.PI / 2, 0.7, 8, 60, 220, 2.6, 1.2, 0.5, 0.5); break; // 방전 레이저가 식으려고 꺼짐
      case 'chainEnd':
        if (ev.n < 10) break;
        this.pops.push({ x: ev.x, y: ev.y - 30, vx: 0, vy: -46, t: 0, str: '연쇄 ' + ev.n, val: ev.n, size: Math.min(64, 30 + ev.n * 0.5), rot: 0, vr: 0, r: 1.6, gg: 0.9, b: 0.25, d: 1.1, crit: true });
        break;
      case 'shield':
        o = this.ring(ev.x, ev.y, 30, ev.r, 0.45, 9, 0.6, 1.9, 3.2, 0.9); o.nz = 1; this.light(ev.x, ev.y, ev.r * 1.6, 0.4, 0.3, 0.9, 1.8);
        for (i = 0; i < sim.enemies.length; i++) if (ev.ids.indexOf(sim.enemies[i].id) >= 0) this.flare(sim.enemies[i].b.x, sim.enemies[i].b.y, 60, 0.18, 0.7, 2.0, 3.2, 0.9, 0.3);
        break;
      case 'shieldOff':
        o = this.ring(ev.x, ev.y, ev.r, 40, 0.4, 8, 0.6, 1.9, 3.2, 0.8); o.nz = 3;
        for (i = 0; i < sim.enemies.length; i++) if (ev.ids.indexOf(sim.enemies[i].id) >= 0) this.sparks(sim.enemies[i].b.x, sim.enemies[i].b.y, 0, Math.PI, 8, 160, 480, 0.7, 2.0, 3.2, 0.35);
        break;
      case 'fork': o = this.ring(ev.x, ev.y, 20, 150, 0.35, 12, 3.0, 1.2, 0.3, 0.9); o.nz = 2; this.sparks(ev.x, ev.y, 0, Math.PI, 24, 260, 820, 3.0, 1.3, 0.4, 0.4); this.shake(0.16); break;
      case 'forkOne': this.flare(ev.x, ev.y, 46, 0.14, 3, 1.3, 0.4, 0.8, 0.3); break;
      case 'pull': o = this.ring(ev.x, ev.y, ev.r, 60, 0.6, 10, ev.boss ? 2.4 : 2.6, ev.boss ? 0.5 : 1.6, ev.boss ? 2.8 : 0.3, 0.8); o.nz = 2; if (ev.boss) { o.sh = 1.2; this.shake(0.3); } break;
      case 'swallow': this.flare(ev.x, ev.y, 40, 0.12, 2.2, 0.5, 2.8, 0.7, 0.2); break;
      case 'bossStrike': if (ev.kind === 'release') { o = this.ring(ev.x, ev.y, 60, 620, 0.5, 24, 2.6, 0.6, 2.6, 0.95); o.sh = 1.2; this.flare(ev.x, ev.y, 360, 0.2, 2.8, 0.9, 2.8, 1, 1); this.shake(0.4); } break;
      case 'bossHide':
        o = this.ring(ev.x, ev.y, 260, 20, 0.5, 18, 0.8, 0.3, 1.8, 0.9); o.nz = 3; this.glitch = Math.max(this.glitch, 0.7); this.aberr = Math.max(this.aberr, 0.8);
        for (i = 0; i < 26; i++) { a = rnd() * TAU; this.add(3, ev.x + Math.cos(a) * 110, ev.y + Math.sin(a) * 110, -Math.cos(a) * 180, -Math.sin(a) * 180, 0.4 + rnd() * 0.3, 9, 2, 0.9, 0.4, 2.2, 1, 0); }
        break;
      case 'signal': this.light(ev.x, ev.y, 320, 0.35, 0.3, 1.4, 0.5); break;
      case 'trace': o = this.ring(ev.x, ev.y, 300, 60, 0.35, 10, 0.9, 3.0, 1.2, 1); this.flare(ev.x, ev.y, 220, 0.14, 0.6, 1.8, 0.8, 0.8, 1); this.screenFlash(0.3, 1, 0.5, 0.16); this.hitstop(50, true); break;
      case 'bossEmerge':
        o = this.ring(ev.x, ev.y, 40, 640, 0.65, 26, ev.traced ? 0.9 : 2.6, ev.traced ? 2.8 : 0.5, ev.traced ? 1.2 : 2.0, 1); o.sh = 1.5; o.nz = 3;
        this.fire(ev.x, ev.y, ev.traced ? 4 : 12, ev.traced ? 40 : 80, 420, ev.traced ? 0.35 : 0.7, ev.traced ? [0.4, 1.3, 0.5] : [2.4, 0.5, 2.2], 1); this.shake(ev.traced ? 0.4 : 0.75); this.glitch = 0.7; if (!ev.traced) this.hitstop(50, true);
        this.sparks(ev.x, ev.y, 0, Math.PI, 40, 260, 1000, ev.traced ? 1 : 2.6, ev.traced ? 2.8 : 0.7, ev.traced ? 1.2 : 2.4, 0.6);
        break;
      // 스테이지 3. 알아볼 만큼만 그린다
      case 'mirror': this.flare(ev.x, ev.y, 60, 0.12, 1.8, 2.4, 3, 0.8, 0.5); break;
      case 'mirrorOpen': o = this.ring(ev.x, ev.y, 30, 170, 0.35, 10, 0.8, 2.8, 1.2, 0.9); o.nz = 2; break;
      case 'bombRush': this.flare(ev.x, ev.y, 110, 0.16, 3, 0.8, 0.3, 0.9, 0.8); break;
      case 'bombBoom': o = this.ring(ev.x, ev.y, 20, ev.r, 0.35, 16, 3, 1.0, 0.3, 0.95); o.nz = 2; this.shake(0.2); break;
      case 'hatch': this.flare(ev.x, ev.y, 44, 0.12, 0.8, 2.4, 0.4, 0.7, 0.3); break;
      case 'hiveBurst': o = this.ring(ev.x, ev.y, 20, 140, 0.35, 12, 0.8, 2.6, 0.4, 0.9); o.nz = 2; break;
      case 'coreOpen': if (ev.full) { o = this.ring(ev.x, ev.y, 60, 320, 0.45, 14, 0.8, 2.9, 1.2, 0.95); o.nz = 2; } break;
      case 'steal': o = this.ring(ev.x, ev.y, 260, 40, 0.4, 14, 2.8, 1.5, 0.4, 0.95); o.nz = 2; break;
      case 'advance': this.pulse = 1; this.pulseCol = [0.75, 0.5, 0.18]; this.shake(0.3); break;
    }
  };
})(globalThis.PG = globalThis.PG || {});
