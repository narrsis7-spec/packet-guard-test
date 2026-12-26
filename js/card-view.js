/* 패킷 가드 — 스테이지 2부터 풀리는 패치의 그림과 이펙트(중력 함정, 미끼 서버, 충격파, 약점). foe-view 뒤에 덧붙인다. 규칙은 읽기만 한다 */
(function (PG) {
  'use strict';
  var V = PG.View.prototype, F = PG.Fx.prototype, TAU = Math.PI * 2, ground = V.foeGround, foeEvent = F.foeEvent;
  V.foeGround = function (sim, k, t) {
    var R = this.R, w, f, i, a;
    ground.call(this, sim, k, t);
    if (sim.core.ward > 0) { f = sim.core.ward / (sim.core.maxHp * PG.Save.effect('quantum_firewall', sim.up.quantum_firewall)); R.ring(2, 0, 0, sim.core.r + 16, 4, 1.6, 1.0, 3.4, 0.75, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, f)); } // 양자 방화벽의 남은 보호막
    if ((w = sim.pit)) { f = Math.min(1, w.t / 0.25); R.disc(0, w.x, w.y, w.r * 0.5 * f, 0.10, 0.04, 0.26, 0.55); this.well(w.x, w.y, w.r * f, t * 1.8, 1.3, [1.0, 0.8, 3.2]); R.glow(2, w.x, w.y, 60, 1.6, 1.2, 3.4, 0.7); R.light(w.x, w.y, w.r * 1.4, 0.5, 0.35, 1.5); }
    if ((w = sim.honey)) { // 서버 상자처럼 보이는 미끼: 네모 테두리 셋과 깜빡이는 불, 줄어드는 고리
      f = 1 - w.t / w.dur; a = f < 0.2 ? 0.5 + 0.5 * Math.sin(t * 40) : 1;
      R.ring(2, w.x, w.y, w.r, 2, 2.6, 1.9, 0.5, 0.28); R.glow(0, w.x, w.y + 10, 60, 0, 0, 0, 0.6);
      for (i = -1; i < 2; i++) { R.quad(1, w.x, w.y + i * 17, 0, 48, 14, 0.16, 0.13, 0.06, 1, 3); R.quad(2, w.x - 7, w.y + i * 17, 0, 26, 4, 2.6 * a, 1.8 * a, 0.4 * a, 0.9, 1); R.quad(2, w.x + 16, w.y + i * 17, 0, 5, 4, (Math.sin(t * 9 + i * 2) > 0 ? 3 : 0.5), 1.0, 0.3, 1, 1); }
      R.ring(2, w.x, w.y, 44, 4, 3.0, 2.1, 0.5, 0.95, -Math.PI / 2, -Math.PI / 2 + TAU * f); R.light(w.x, w.y, 260, 1.3, 0.9, 0.2);
    }
  };
  F.foeEvent = function (ev, sim) {
    var o;
    foeEvent.call(this, ev, sim);
    switch (ev.t) {
      case 'exploit': o = this.ring(ev.x, ev.y, ev.r * 2.2, ev.r * 0.6, 0.2, 6, 3.2, 0.5, 0.9, 1); o.nz = 1; this.flare(ev.x, ev.y, ev.r * 3, 0.12, 3.2, 0.9, 1.2, 1, 0.8); this.sparks(ev.x, ev.y, 0, Math.PI, 10, 240, 760, 3.2, 0.8, 1.0, 0.3); break;
      case 'shock': o = this.ring(ev.x, ev.y, 20, ev.r * 1.1, 0.36, 18, 1.0, 1.6, 1.7, 0.8); o.nz = 2; o.sh = 0.8; this.light(ev.x, ev.y, ev.r * 2, 0.3, 0.6, 0.95, 1.0); this.shake(0.16); break;
      case 'pit': o = this.ring(ev.x, ev.y, ev.r * 1.2, 30, 0.45, 12, 1.4, 1.0, 3.4, 0.9); o.nz = 2; break;
      case 'pitEnd': case 'honeyEnd': o = this.ring(ev.x, ev.y, 20, ev.r, 0.4, 20, ev.t === 'pitEnd' ? 1.6 : 3.0, 1.4, ev.t === 'pitEnd' ? 3.4 : 0.4, 1); o.nz = 2; o.sh = 0.9; this.shake(0.24); break;
      case 'spill': o = this.ring(0, 0, 60, 260, 0.5, 12, 0.6, 2.0, 3.0, 0.9); o.nz = 2; break;
      case 'wardBreak': o = this.ring(0, 0, 60, 150, 0.35, 10, 1.6, 1.0, 3.4, 0.9); o.nz = 2; this.sparks(0, 0, 0, Math.PI, 14, 260, 620, 1.6, 1.0, 3.4, 0.35); break;
      case 'sync': o = this.ring(0, 0, 50, 130, 0.3, 6, 2.6, 2.0, 0.6, 0.8); o.nz = 1; break;
    }
  };
})(globalThis.PG = globalThis.PG || {});
