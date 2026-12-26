/* 패킷 가드 — 태양풍과 무한의 정예 둘 그리기, 그 사건의 이펙트. PG.View와 PG.Fx에 덧붙인다. 3단의 적과 제로데이는 js/foe-view.js. 규칙은 읽기만 한다 */
(function (PG) {
  'use strict';
  var V = PG.View.prototype, F = PG.Fx.prototype, TAU = Math.PI * 2, rnd = Math.random, W = PG.C.WALL_X, H = PG.C.WALL_Y;
  var ground = V.foeGround, over = V.foeOver, foeEvent = F.foeEvent;

  // 태양풍: 예고 동안은 불어올 쪽에서 화살표가 흐르고, 부는 동안은 빛줄기가 전장을 가로지른다
  V.foeGround = function (sim, k, t) {
    var R = this.R, w = sim.solar, i, j, c, s, q, x, y, a, o;
    ground.call(this, sim, k, t);
    if (!w || w.phase === 'idle') return;
    c = Math.cos(w.a); s = Math.sin(w.a);
    if (w.phase === 'warn') {
      a = 0.45 + 0.4 * Math.sin(t * 8);
      for (i = -2; i <= 2; i++) for (j = 0; j < 3; j++) { q = ((t * 0.55 + j / 3) % 1) * 460 - 230; x = c * (q - 260) - s * i * 190; y = s * (q - 260) + c * i * 190; o = a * Math.sin(((q + 230) / 460) * Math.PI);
        R.line(2, x, y, x - (c * 34 - s * 24), y - (s * 34 + c * 24), 7, 3.0, 1.7, 0.4, o); R.line(2, x, y, x - (c * 34 + s * 24), y - (s * 34 - c * 24), 7, 3.0, 1.7, 0.4, o); }
      return;
    }
    a = w.k;
    for (i = 0; i < 60; i++) { q = (i * 0.618 + t * (0.7 + (i % 5) * 0.16)) % 1; o = (i * 0.377) % 1; x = c * (q * 2 - 1) * W * 1.3 - s * (o * 2 - 1) * W; y = s * (q * 2 - 1) * W * 1.3 + c * (o * 2 - 1) * W; if (Math.abs(x) > W || Math.abs(y) > H) continue;
      R.line(2, x, y, x - c * (110 + (i % 4) * 50), y - s * (110 + (i % 4) * 50), 3 + i % 3, 2.8, 1.5, 0.35, 0.34 * a, 0); }
    R.light(-c * W * 0.78, -s * W * 0.78, W, 1.1 * a, 0.55 * a, 0.12 * a);
  };

  V.foeOver = function (e, x, y, t) {
    var R = this.R, r = e.b.r * this.B, dim = 1 - 0.5 * this.crowd, j, f;
    over.call(this, e, x, y, t);
    if (e.elite === 'revive') { f = 0.5 + 0.5 * Math.sin(t * 4); R.ring(2, x, y, r * 1.35 + 5 * f, 3, 0.7, 2.8, 1.2, 0.9 * dim); R.line(2, x - 7, y - r - 14, x + 7, y - r - 14, 5, 0.8, 3.0, 1.3, 1); R.line(2, x, y - r - 21, x, y - r - 7, 5, 0.8, 3.0, 1.3, 1); } // 초록 고리와 십자
    else if (e.elite === 'split') for (j = -1; j < 2; j += 2) R.ring(2, x + j * r * 0.45, y, r * 1.05, 3, 3.0, 2.2, 0.5, 0.85 * dim); // 겹친 노란 고리 둘
  };

  F.foeEvent = function (ev, sim) {
    var i, a;
    foeEvent.call(this, ev, sim);
    switch (ev.t) {
      case 'solarWarn': this.light(-ev.x * W * 0.88, -ev.y * W * 0.88, W, 0.8, 1.6, 0.9, 0.2); break;
      case 'solarStart': this.screenFlash(1, 0.65, 0.2, 0.12); this.shake(0.35); this.aberr = Math.max(this.aberr, 0.5); break;
      case 'rise': for (i = 0; i < 14; i++) { a = rnd() * TAU; this.add(3, ev.x + Math.cos(a) * ev.r * 2.2, ev.y + Math.sin(a) * ev.r * 2.2, -Math.cos(a) * 90, -Math.sin(a) * 90, ev.sec * 0.6, 7, 2, 0.7, 2.8, 1.2, 1, 0); } this.ring(ev.x, ev.y, ev.r * 2.4, ev.r, ev.sec, 5, 0.7, 2.8, 1.2, 0.9); break;
    }
  };
})(globalThis.PG = globalThis.PG || {});
