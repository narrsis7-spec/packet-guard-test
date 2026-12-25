/* 패킷 가드 — 스테이지 2의 적·연쇄 폭발·루트킷 그리기와 그 사건의 이펙트. PG.View와 PG.Fx에 덧붙인다. 규칙(sim)은 읽기만 한다 */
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
    e = sim.boss; if (!e || e.type !== 'rootkit_boss' || e.dead) return;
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
    var R = this.R, r = e.b.r * this.B, f, j, a;
    if (e.fuse > 0) { f = 0.6 + 0.4 * Math.sin(t * 60 + e.seed); R.glow(2, x, y, r * 1.9, 3.0, 1.1, 0.25, 0.75 * f); R.ring(2, x, y, r * 1.35, 3, 3.2, 1.8, 0.5, 0.95 * f); }
    if (e.wind > 0) { // 달려들기 예고: 코어 쪽으로 길어지는 붉은 주황 줄. 무거운 적과 정예일수록 길고 굵다
      j = e.elite || e.def.mass >= 8 ? 1 : 0.45; f = 1 - e.wind / (e.elite === 'fast' && !e.leap ? PG.APPROACH.elite : PG.APPROACH.windup * (e.type === 'bug_worm' ? 1 : 1.5)); a = Math.atan2(-y, -x);
      R.line(2, x + Math.cos(a) * r, y + Math.sin(a) * r, x + Math.cos(a) * (r + 24 + 110 * j * f), y + Math.sin(a) * (r + 24 + 110 * j * f), 3 + 5 * j, 3.2, 0.9, 0.2, 0.35 + 0.55 * f);
    }
    if (e.type === 'cryptojacker') { f = e.pull > 0 ? 1 : 0.35; R.glow(2, x, y, r * (1.0 + 0.15 * Math.sin(t * 14)), 2.6, 1.6, 0.3, 0.45 * f); }
    if (e.type === 'fork_bomb') R.glow(2, x, y, r * 1.2, 2.4, 0.9, 0.2, 0.25 + 0.15 * Math.sin(t * 8 + e.seed));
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
      case 'advance': this.pulse = 1; this.pulseCol = [0.75, 0.5, 0.18]; this.shake(0.3); break;
    }
  };
})(globalThis.PG = globalThis.PG || {});
