/* 이펙트 엔진 — 모양 모음. 전기 아크, 냉각·서리, 화염·플라즈마, EMP, 총구, 자취, 충격파, 보스 경고·격파.
   자리와 색과 크기만 받는다. 무엇이 왜 터졌는지는 모른다(그것은 js/fx.js와 js/weapon-view.js가 안다). */
(function (PG) {
  'use strict';
  var Eng = PG.FxEngine, E = Eng.prototype, K = Eng.K, S = E.STROKE, TAU = Math.PI * 2, rnd = Math.random, rr = Eng.rr, clamp = Eng.clamp;

  // ───────── 작은 조각 ─────────
  E.lift = function (o, v) { o.vx += this.ux * v; o.vy += this.uy * v; return o; };       // 화면 위쪽으로(세로 화면은 전장을 돌려 그린다)
  E.mist = function (x, y, vx, vy, life, s0, s1, c, al) { var o = this.add(K.PUFF, x, y, vx, vy, life, s0, s1, c[0], c[1], c[2], al, 1.6); o.h = 0; return o; };
  E.snow = function (x, y, v, s, life) { var a = rnd() * TAU; this.add(K.FLAKE, x, y, Math.cos(a) * v, Math.sin(a) * v, life, s, s * 0.5, 1.0, 1.9, 2.6, 0.95, 2.6).w = rr(-3, 3); };
  // 테두리에서 가운데로 빨려 드는 조각 n개
  E.implode = function (x, y, n, r0, r1, c, life, k1, k2) {
    for (var i = 0; i < n; i++) { var a = rnd() * TAU, s = rr(r0, r1), l = rr(life * 0.75, life * 1.1); this.add(i % 2 ? k1 : k2, x + Math.cos(a) * s, y + Math.sin(a) * s, -Math.cos(a) * s / l * 0.92, -Math.sin(a) * s / l * 0.92, l, rr(4, 9), 2, c[0], c[1], c[2], 1, 0).l = 0.06; }
  };

  // ───────── 화염·플라즈마 폭발 ─────────
  // pow 0.6(조각)~6.5(보스), c 몸의 색, big이면 굴절 고리까지
  E.explode = function (x, y, pow, c, big) {
    var i, L = this.lite * (1 - 0.35 * this.busy), n = Math.round(10 + pow * 13 + this.heat * 8), r = 1.9 + c[0] * 0.4, g = 0.66 + c[1] * 0.55, b = 0.08 + c[2] * 0.25, o, a, s, z = this.dazzle(0.25 + pow * 0.25), hot = this._hot || (this._hot = [0, 0, 0]);
    hot[0] = r; hot[1] = g; hot[2] = b;
    this.flare(x, y, 58 + pow * 46, 0.09 + pow * 0.02, 1.1 + c[0] * 0.7, 0.7 + c[1] * 0.6, 0.4 + c[2] * 0.4, 0.2 + 0.42 * z, 0.7);
    this.fire(x, y, 2 + pow * 2.6, 24 + pow * 15, 70 + pow * 46, 0.34 + pow * 0.07, hot, 1);
    this.fire(x, y, 1 + pow * 1.5, 26 + pow * 15, 46 + pow * 26, 0.7 + pow * 0.12, hot, 0.5, 0.42);
    this.sparks(x, y, 0, Math.PI, n, 140, 460 + pow * 140, c[0] * 2.8 + 0.3, c[1] * 2.8 + 0.3, c[2] * 2.8 + 0.3, 0.42 + pow * 0.07);
    this.sparks(x, y, 0, Math.PI, Math.round(n * 0.45), 240, 700 + pow * 130, 3.0, 2.5, 1.8, 0.3);
    for (i = 0; i < (3 + pow * 4) * L; i++) { a = rnd() * TAU; s = rr(80, 280) * (0.7 + pow * 0.25); this.add(K.EMBER, x, y, Math.cos(a) * s, Math.sin(a) * s, rr(0.35, 0.9), rr(5, 9) * (0.8 + pow * 0.15), 1, r * 1.2, g * 1.1, b, 0.9, 2.6); }
    for (i = 0; i < (3 + pow * 3) * L; i++) { a = rnd() * TAU; s = rr(60, 280); this.add(K.PIXEL, x, y, Math.cos(a) * s, Math.sin(a) * s, rr(0.35, 0.8), rr(4, 8), 0, c[0] * 2, c[1] * 2, c[2] * 2, 1, 3); }
    if (!this.finale || this.finale.t > 2) { o = this.ring(x, y, 8, 46 + pow * 40, 0.20 + pow * 0.05, 9 + pow * 4, r * 0.75, g * 0.75, b * 0.75 + 0.1, 0.6); o.nz = 1 + rnd() * 7; } // 보스 격파 동안은 큰 고리만 남긴다
    if (pow > 1.5) this.shove(x, y, 90 + pow * 60, 150 + pow * 130);
    this.light(x, y, 190 + pow * 105, 0.32 + pow * 0.07, r * 0.8 * z, g * 0.8 * z, b * 0.8 * z);
    if (pow > 1.1 || rnd() < 0.5) this.decal(x, y, 30 + pow * 20, c);
    if (big) { o = this.ring(x, y, 20, 220 + pow * 75, 0.55, 20, 2.4, 1.9, 1.6, 0.9); o.sh = 1.2; o.nz = 3; this.bloomPulse(0.35); }
  };
  // 작은 고리 폭발. 한 화면에 수십 개가 이어질 수 있어 lv 0만 다 그리고 1은 덜, 2는 고리만 그린다. cold면 불 대신 냉기
  E.pocket = function (x, y, r, c, lv, cold) {
    var k = r / 90, z, o = this.ring(x, y, r * 0.25, r, 0.26, lv > 1 ? 5 * k : 11 * k, c[0], c[1], c[2], 0.8); if (lv > 1) return;
    z = this.dazzle(0.22); o.nz = 1 + rnd() * 6;
    this.fire(x, y, lv ? 1 : 2, r * 0.36, 90, 0.30, c, cold ? 0.2 : 1, 0.45 + 0.4 * z);
    this.flare(x, y, r * 0.7, 0.10, c[0], c[1], c[2], 0.18 + 0.32 * z, 0.5);
    this.sparks(x, y, 0, Math.PI, 6, 200, 520, c[0] + 0.2, c[1] + 0.3, c[2] + 0.1, 0.26);
    this.light(x, y, r * 1.8, 0.2, c[0] * 0.38 * z, c[1] * 0.38 * z, c[2] * 0.38 * z); this.shake(0.03 + 0.03 * k);
  };
  // 폭발에서 튀는 달군 쇳조각 몇 개. 바닥에 떨어져 식는다
  E.debrisRing = function (x, y, r) { for (var i = 0, n = Math.round(5 * this.lite), a, v; i < n; i++) { a = (i + rnd()) / n * TAU; v = rr(1.6, 2.8) * r; this.scrap(x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3, rr(6, 20), Math.cos(a) * v, Math.sin(a) * v, rr(240, 420), rr(5, 9), 0.7, i % 4, rr(1.6, 2.6)); } };
  // 플라즈마: 부풀었다 터지는 붉은 덩어리와 주황 덩어리
  var PL = [2.6, 0.95, 0.5], PH = [3.0, 1.5, 0.4];
  E.plasmaBurst = function (x, y, r) {
    var z = this.dazzle(0.2), o = this.ring(x, y, 10, r * 1.15, 0.3, 18, 2.2, 0.95, 0.4, 0.85); o.nz = 1 + rnd() * 6; o.sh = 0.4; // 무게는 밝기 대신 튀는 쇳조각과 밀리는 카메라로
    this.fire(x, y, 4, r * 0.42, 230, 0.36, PL, 1, 0.34 + 0.36 * z); this.fire(x, y, 2, r * 0.30, 120, 0.26, PH, 1, 0.3 + 0.35 * z); // 겹칠수록 옅게: 안에 든 적이 비쳐 보이게
    this.flare(x, y, r * 1.3, 0.13, 2.4, 1.4, 0.8, 0.2 + 0.35 * z, 0.7); this.sparks(x, y, 0, Math.PI, 16, 200, 620, 2.8, 1.4, 0.6, 0.32);
    this.shove(x, y, r * 1.6, 420); this.push(Math.atan2(y, x), 110); this.debrisRing(x, y, r); this.light(x, y, r * 2.8, 0.26, 1.1 * z, 0.55 * z, 0.25 * z); this.shake(0.14);
  };

  // ───────── 충격파 ─────────
  E.shockwave = function (x, y, r0, r1, dur, th, c, a, sh, nz) { var o = this.ring(x, y, r0, r1, dur, th, c[0], c[1], c[2], a); o.sh = sh || 0; o.nz = nz || 0; return o; };

  // ───────── 총구 ─────────
  // m { c 색, L 길이, W 폭, f 섬광 크기, hoop 고리와 옆 불꽃, gas 연기 }
  E.muzzle = function (x, y, a, m) {
    var c = m.c, o, i, ca = Math.cos(a), sa = Math.sin(a);
    this.jet(x, y, a, m.L, m.W, 0.085, c[0], c[1], c[2], 1); this.flare(x, y, m.f, 0.07, c[0], c[1], c[2], 0.95, 0.35, a);
    this.sparks(x, y, a, 0.30, 3, 200, 520, c[0] * 1.1, c[1] * 1.1, c[2] * 1.1, 0.15);
    this.light(x + ca * 30, y + sa * 30, 90 + m.f * 3.2, 0.10, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5);
    if (m.hoop) { this.hoop(x + ca * 14, y + sa * 14, 5, 34, 0.18, 3.5, c[0], c[1], c[2], 0.9); for (i = -1; i < 2; i += 2) this.jet(x, y, a + i * 1.9, 40, 8, 0.09, c[0], c[1], c[2], 0.8); }
    if (m.gas && rnd() < 0.5) { o = this.add(K.PUFF, x, y, ca * 60, sa * 60, 0.4, 8, 22, 0.4, 0.5, 0.6, 0.28, 2); o.h = 0; }
  };

  // ───────── 전기 아크 ─────────
  // 꺾이는 번개 한 줄. 매 프레임 다시 꺾인다. w 굵기, br 가지를 칠 확률
  E.arc = function (R, x, y, x2, y2, c, a, w, br) {
    var dx = x2 - x, dy = y2 - y, d = Math.sqrt(dx * dx + dy * dy) || 1, n = Math.max(2, Math.min(12, Math.round(d / 24))), px = x, py = y, i, q, o, nx, ny, bx, by;
    for (i = 1; i <= n; i++) {
      q = i / n; o = i === n ? 0 : (rnd() - 0.5) * Math.min(38, d * 0.24); nx = x + dx * q - dy / d * o; ny = y + dy * q + dx / d * o;
      R.line(2, px, py, nx, ny, w * 2.6, c[0] * 0.2, c[1] * 0.2, c[2] * 0.25, a * 0.5); R.line(2, px, py, nx, ny, w * 0.8, c[0], c[1], c[2], a); R.line(2, px, py, nx, ny, w * 0.3, 3, 3, 3.4, a);
      if (br && rnd() < br) { bx = nx + rr(-46, 46); by = ny + rr(-46, 46); R.line(2, nx, ny, bx, by, w * 0.35, c[0], c[1], c[2], a * 0.9); R.line(2, bx, by, bx + rr(-26, 26), by + rr(-26, 26), w * 0.25, c[0], c[1], c[2], a * 0.8, 0); }
      px = nx; py = ny;
    }
  };
  // 더 굵고 푸른 번개
  E.bolt = function (R, x1, y1, x2, y2, f) {
    var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy) || 1, n = Math.max(3, Math.min(14, (L / 26) | 0)), nx = -dy / L, ny = dx / L, px = x1, py = y1;
    for (var i = 1; i <= n; i++) {
      var t = i / n, off = i === n ? 0 : rr(-1, 1) * Math.min(20, L * 0.09), x = x1 + dx * t + nx * off, y = y1 + dy * t + ny * off;
      R.line(2, px, py, x, y, 20 * f + 2, 0.25, 0.65, 2.2, 0.42 * f); R.line(2, px, py, x, y, 2 + 4.6 * f, 1.9, 2.7, 3.8, Math.min(1, f * 1.4));
      if (rnd() < 0.30) { var bx = x + rr(-58, 58), by = y + rr(-58, 58); R.line(2, x, y, bx, by, 2.6, 0.9, 1.6, 3.2, f * 0.9); R.line(2, bx, by, bx + rr(-30, 30), by + rr(-30, 30), 1.8, 0.9, 1.6, 3.2, f * 0.8, 0); }
      px = x; py = y;
    }
  };
  // pts [x, y, ...]를 차례로 잇는 연쇄 번개. step: 한 칸 옮겨 가는 초, w 굵기
  E.chainArc = function (pts, c, w, step, d) { var o = this.stroke('arc', 0, 0, d, c); o.pts = pts; o.w = w; o.step = step; return o; };
  S.arc = function (R, o) { for (var j = 1, a, g, n = o.pts.length / 2; j < n; j++) { a = o.t - (j - 1) * o.step; if (a < 0) break; g = Math.max(0, 1 - a / (o.d - o.step * n)); if (g > 0) this.arc(R, o.pts[j * 2 - 2], o.pts[j * 2 - 1], o.pts[j * 2], o.pts[j * 2 + 1], o.c, Math.min(1, g * 1.5), o.w * (0.45 + 0.55 * g), o.step ? 0.3 : 0.12); } };
  S.bolt = function (R, o, f) { for (var j = 0; j + 3 < o.pts.length; j += 2) this.bolt(R, o.pts[j], o.pts[j + 1], o.pts[j + 2], o.pts[j + 3], f); };
  // 굵은 연쇄 방전: 지나간 자리마다 한동안 지직거린다
  E.lightning = function (pts) {
    var i, o, z = this.dazzle(0.12), a = 0.35 + 0.6 * z; o = this.stroke('bolt', 0, 0, 0.34, null); o.pts = pts;
    for (i = 0; i + 1 < pts.length; i += 2) {
      if (i) {
        this.sparks(pts[i], pts[i + 1], 0, Math.PI, 11, 140, 480, 1.5, 1.8, 2.5, 0.28); this.flare(pts[i], pts[i + 1], 92, 0.14, 1.2, 2.0, 3.6, a, 0.8);
        o = this.ring(pts[i], pts[i + 1], 6, 58, 0.26, 9, 0.9, 1.6, 3.2, 0.9); o.nz = 1 + rnd() * 5; this.zap(pts[i], pts[i + 1], 44, 0.5);
      } else this.flare(pts[0], pts[1], 80, 0.12, 1.0, 1.9, 3.4, a, 0.6);
      this.light(pts[i], pts[i + 1], 260, 0.3, 0.9 * z, 1.4 * z, 2.9 * z);
    }
    this.shake(0.09); this.aberrate(0.22);
  };

  // ───────── EMP 펄스 ─────────
  // 둘레를 따라 전기가 기어 다니는 고리
  E.empPulse = function (x, y, r0, r1, c) { var o = this.stroke('emp', x, y, 0.55, c); o.r = r0; o.r2 = r1; return o; };
  S.emp = function (R, o, f) { var s = o.r + (o.r2 - o.r) * Eng.outExpo(o.t / o.d), j, q, m; for (j = 0; j < 12; j++) { q = j / 12 * TAU + rr(-0.1, 0.1); m = q + rr(0.22, 0.5); this.bolt(R, o.x + Math.cos(q) * s, o.y + Math.sin(q) * s, o.x + Math.cos(m) * s * rr(0.9, 1.05), o.y + Math.sin(m) * s * rr(0.9, 1.05), f * 0.8); } };
  // 장판이 펴지는 순간: 굴절 고리와 네모 조각
  E.empField = function (x, y, r, c) {
    var z = this.dazzle(0.4), i, a, d; this.shockwave(x, y, 20, r * 1.15, 0.45, 22, c, 1, 1.3, 3); this.ring(x, y, r * 1.3, r * 0.2, 0.3, 5, c[0], c[1], c[2], 0.6);
    this.flare(x, y, r * 0.8, 0.16, c[0], c[1], c[2], 0.3 + 0.6 * z, 0.5); this.light(x, y, r * 2.2, 0.4, c[0] * 0.55 * z, c[1] * 0.55 * z, c[2] * 0.55 * z); this.shake(0.2); this.aberrate(0.35);
    for (i = 0; i < 26 * this.lite; i++) { a = rnd() * TAU; d = rr(20, r); this.lift(this.add(K.PIXEL, x + Math.cos(a) * d, y + Math.sin(a) * d, 0, 0, rr(0.35, 0.8), rr(4, 9), 1, c[0], c[1], c[2], 1, 1.4), rr(50, 170)).w = 0; }
  };

  // ───────── 냉각·서리 ─────────
  // 서리가 바깥으로 번진다. rx·ry 닿는 넓이
  E.frostWave = function (x, y, rx, ry) {
    var i, a, o, s, p; 
    for (i = 0; i < 46 * this.lite; i++) { a = rnd() * TAU; o = rr(0.12, 1); s = rr(30, 150); this.wait = o * rx / 2650; p = this.add(K.FLAKE, x + Math.cos(a) * o * rx, y + Math.sin(a) * o * ry, Math.cos(a) * s, Math.sin(a) * s, rr(0.8, 1.9), rr(12, 26), rr(8, 16), 0.9, 1.7, 2.4, 0.95, 1.2); p.w = rr(-1.6, 1.6); }
    this.wait = 0;
    for (i = 0; i < 12 * this.lite; i++) { a = i / 12 * TAU; this.add(K.PUFF, x + Math.cos(a) * 90, y + Math.sin(a) * 90, Math.cos(a) * rx * 0.82, Math.sin(a) * ry, 0.9, 60, 150, 0.5, 0.9, 1.3, 0.30, 1.6).h = 0; }
  };
  var ICE = [0.6, 1, 1.4];
  E.frostBurst = function (x, y, r) { var i, a; this.ring(x, y, 14, r, 0.4, 14, 0.9, 2.1, 3, 0.9).nz = 4; for (i = 0; i < 12; i++) { a = i / 12 * TAU; this.mist(x, y, Math.cos(a) * 230, Math.sin(a) * 230, 0.7, 20, 56, ICE, 0.34); if (i % 2) this.snow(x, y, 200, 15, 0.8); } };
  // 눈 결정이 찍히며 굳는다
  E.freeze = function (x, y, r) { this.add(K.FLAKE, x, y, 0, 0, 0.36, r * 1.5, r * 3, 1.2, 2.4, 3.2, 1, 0).w = 0.8; this.ring(x, y, r * 2.4, r * 1.1, 0.2, 5, 1.1, 2.3, 3.1, 0.9); this.sparks(x, y, 0, Math.PI, 5, 60, 220, 1.4, 2.4, 3.2, 0.3); };
  // 유리처럼 깨진다
  E.shatter = function (x, y, r) {
    var i, z = this.dazzle(0.18), o = this.stroke('crack', x, y, 0.3, null); o.r = r; o.s = rnd() * TAU; this.flare(x, y, r * 1.1, 0.13, 1.6, 2.6, 3.3, 0.3 + 0.6 * z, 1.1);
    for (i = 0; i < 7; i++) this.snow(x, y, rr(120, 420), rr(8, 17), rr(0.4, 0.9)); this.sparks(x, y, 0, Math.PI, 14, 260, 820, 1.6, 2.6, 3.3, 0.34);
    this.light(x, y, r * 2.4, 0.24, 0.5 * z, 1.0 * z, 1.4 * z); this.shake(0.06);
  };
  S.crack = function (R, o, q) { var a = o.r * (1 - q * q), j, g; R.poly(2, o.x, o.y, o.s, a, 6, 1.2, 2.4, 3.1, 0.8 * q, 0.9); for (j = 0; j < 9; j++) { g = o.s + j * 0.7 + (j % 2) * 0.2; R.line(2, o.x + Math.cos(g) * a * 0.45, o.y + Math.sin(g) * a * 0.45, o.x + Math.cos(g) * a, o.y + Math.sin(g) * a, 6 * q, 1.4, 2.6, 3.3, q, 0.1); } };
  // 바닥에서 솟는 얼음 가시
  E.spike = function (x, y, a, l, d) { var o = this.stroke('spike', x, y, d, null); o.q = a; o.r = l; return o; };
  S.spike = function (R, o, q) { var g = Math.min(1, o.t / 0.06), x = o.x + Math.cos(o.q) * o.r * g, y = o.y + Math.sin(o.q) * o.r * g; q = Math.min(1, q * 2); R.line(2, o.x, o.y, x, y, 9 * q, 0.7, 1.7, 2.4, 0.8 * q, 0.2); R.line(2, o.x, o.y, x, y, 2.4, 2.6, 3, 3.2, q, 0.4); };

  // ───────── 긴 줄기·물결·막 ─────────
  // 곧은 빛줄기가 가늘어지고 둘레의 두 가닥 나선이 벌어지며 사라진다
  E.lance = function (x, y, x2, y2, w, c) { var o = this.stroke('lance', x, y, 0.5, c); o.x2 = x2; o.y2 = y2; o.w = w; o.s = rnd() * 9; return o; };
  S.lance = function (R, o, q) {
    var g = Math.max(0, 1 - o.t / 0.2), dx = o.x2 - o.x, dy = o.y2 - o.y, d = Math.hypot(dx, dy) || 1, c = o.c, m, n, j, a, px, py, x, y, v; dx /= d; dy /= d;
    if (g > 0) { R.beam(2, o.x, o.y, o.x2, o.y2, (o.w * 0.7 + 7) * g, o.s + o.t * 5, c[0] * 0.28, c[1] * 0.28, c[2] * 0.28, 0.8 * g); R.line(2, o.x, o.y, o.x2, o.y2, (o.w * 0.4 + 3) * g, 1.3, 1.6, 2.1, 1); }
    R.line(2, o.x, o.y, o.x2, o.y2, 2, c[0], c[1], c[2], 0.7 * q); m = (o.w * 0.5 + 5) + (1 - q) * 30; n = Math.min(130, Math.round(d / 14 * this.lite));
    for (j = 0; j < 2; j++) { px = o.x; py = o.y; for (a = 1; a <= n; a++) { v = Math.sin(d * a / n * 0.045 + j * Math.PI + o.s) * m; x = o.x + dx * d * a / n - dy * v; y = o.y + dy * d * a / n + dx * v; R.line(2, px, py, x, y, 3, c[0], c[1], c[2], 0.95 * q); px = x; py = y; } }
  };
  // 부채꼴로 퍼지는 물결 셋. half 반각
  E.fan = function (x, y, a, half, r, c) { var o = this.stroke('fan', x, y, 0.3, c); o.q = a; o.w = half; o.r = r; o.s = 1 + rnd() * 6; return o; };
  S.fan = function (R, o, q) { var a = o.r * (0.2 + 0.8 * (1 - q * q)), c = o.c; for (var j = 0; j < 3; j++) R.ring(2, o.x, o.y, a * (1 - j * 0.16), (15 - j * 4) * q, c[0], c[1], c[2], (0.85 - j * 0.25) * q, o.q - o.w, o.q + o.w, o.s); };
  // 폭이 고른 넓은 물결: 반폭 w의 띠가 len까지 밀고 나간다. 두 가장자리 줄이 실제로 닿는 폭이다. 안쪽 빛은 번쩍임 설정(fl.big)을 따라 옅어진다
  E.band = function (x, y, a, len, w, c) { var o = this.stroke('band', x, y, 0.42, c); o.q = a; o.r = len; o.w = w; return o; };
  S.band = function (R, o, q) {
    var c = o.c, ca = Math.cos(o.q), sa = Math.sin(o.q), l = o.r * Eng.outExpo(Math.min(1, o.t / 0.3)), m = Math.max(0, l - o.w), j, s, x, y; // m: 둥근 앞머리가 시작하는 곳
    R.quad(2, o.x + ca * m / 2, o.y + sa * m / 2, o.q, m, o.w * 2, c[0], c[1], c[2], 0.13 * q * this.fl.big, 4);
    for (j = -1; j < 2; j += 2) { x = o.x - sa * o.w * j; y = o.y + ca * o.w * j; R.line(2, x, y, x + ca * m, y + sa * m, 4 * q, c[0], c[1], c[2], 0.25 * q, 0.8 * q); }
    for (j = 0; j < 4; j++) { s = l - o.w - j * 150; if (s > 0) R.ring(2, o.x + ca * s, o.y + sa * s, o.w, (9 - j * 2) * q, c[0], c[1], c[2], (0.85 - j * 0.2) * q, o.q - Math.PI / 2, o.q + Math.PI / 2); }
  };
  // 육각 막이 조각나 흩어진다
  E.shellBreak = function (x, y, r, full) { var o = this.stroke('hex', x, y, 0.35, null); o.r = r * 1.5; o.s = rnd() * TAU; if (full) { this.sparks(x, y, 0, Math.PI, 12, 200, 600, 0.8, 2.2, 3.1, 0.34); this.flare(x, y, 80, 0.12, 0.8, 2.2, 3.1, 0.6, 0.7); } };
  S.hex = function (R, o, q) { for (var j = 0; j < 6; j++) { var g = o.s + j * TAU / 6, a = o.r * (0.6 + 1.1 * (1 - q * q)); R.poly(2, o.x + Math.cos(g) * a, o.y + Math.sin(g) * a, g + o.t * 6, o.r * 0.42 * q, 6, 0.6, 2.0, 3.0, q, 0.7); } };

  // ───────── 보스 ─────────
  // 등장 경고: 화면이 깨지고 붉은 고리 둘. s 들어오는 쪽(1 오른쪽, -1 왼쪽), X 벽까지의 거리
  E.bossWarn = function (s, X) {
    var i, o; this.glitch = 1; this.shake(0.8); this.jolt(0, 0.9); this.screenFlash(1, 0.05, 0.10, 0.34); this.aberrate(1.6); this.zoomPunch(-0.6); this.slow(1.1, 0.5); this.hitstop(60, true);
    this.pulse = 1; this.pulseCol = [1.4, 0.06, 0.08]; this.light(s * X, 0, 1000, 2.6, 3.0, 0.25, 0.3);
    for (i = 0; i < 2; i++) { this.wait = 0.45 * i; o = this.ring(s * (X + 80), 0, 120, 1300, 1.0, i ? 7 : 22, 2.8, 0.4, 0.35, i ? 0.4 : 0.9); o.nz = 2 + i; o.sh = i ? 0.6 : 1.3; } this.wait = 0;
    for (i = 0; i < 26; i++) { o = this.add(K.PUFF, s * rr(X, X + 70), rr(-190, 190), -s * rr(120, 460), rr(-80, 80), rr(0.9, 1.9), rr(30, 56), rr(80, 140), 2.6, 0.5, 0.3, 0.75, 1.5); o.h = i % 3 ? 0.35 : 0.9; }
    this.sparks(s * (X + 40), 0, s > 0 ? Math.PI : 0, 1.1, 44, 300, 1100, 3, 0.9, 0.4, 0.7);
  };
  var RED = [2.8, 0.6, 0.35], RED2 = [3, 0.6, 0.6], MAROON = [1, 0.25, 0.2];
  // 큰 몸이 바닥을 딛는 순간
  E.bossStomp = function (x, y) { this.shake(0.7); this.push(Math.atan2(-y, -x), 400); this.shove(x, y, 620, 520); this.hitstop(60, true); this.shockwave(x, y, 90, 620, 0.7, 28, RED, 1, 1.4, 2); this.fire(x, y, 12, 60, 420, 0.8, RED, 0.6); this.light(x, y, 800, 0.6, 2.6, 0.4, 0.3); this.decal(x, y, 190, MAROON); this.sparks(x, y, 0, Math.PI, 36, 250, 900, 3, 1, 0.5, 0.5); };
  // 국면이 바뀌는 순간
  E.bossRage = function (x, y) {
    this.shockwave(x, y, 60, 720, 0.7, 34, RED2, 1, 1.8, 3); this.fire(x, y, 14, 70, 460, 0.7, RED2, 1); this.flare(x, y, 420, 0.24, 3, 0.8, 0.9, 1, 1); this.sparks(x, y, 0, Math.PI, 40, 300, 1100, 3, 0.8, 0.7, 0.6); this.light(x, y, 900, 0.7, 2.8, 0.4, 0.5);
    for (var i = 0; i < 6; i++) this.zap(x + rr(-120, 120), y + rr(-120, 120), 70, rr(0.4, 1.1), RED2);
  };
  // 격파: 멈칫 → 몸에 금이 가며 빛줄기가 새고 둘레가 빨려 든다 → 큰 폭발 → 잔불. onBlow는 큰 폭발의 순간에 한 번 부른다
  var WARM = [2.6, 0.9, 0.9], EMB = [1, 0.5, 0.3];
  E.bossKill = function (x, y, c, onBlow) {
    this.rank = 2; this.flare(x, y, 520, 0.22, 3, 2.2, 1.8, 1, 1); this.explode(x, y, 3, c, false);
    this.finale = { x: x, y: y, t: 0, at: 0.62, c: c, done: false, n: 0, q: rnd() * TAU, hook: onBlow || null };
    this.shockwave(x, y, 40, 520, 0.6, 16, WARM, 0.9, 1.4, 2); this.light(x, y, 900, 0.8, 2.2, 0.8, 0.6);
    this.shake(0.8); this.screenFlash(1, 0.94, 0.88, 0.55); this.aberrate(1.6); this.glitch = 0.8; this.zoomPunch(0.9); this.hitstop(60, true); this.slow(1.5, 0.34);
    this.implode(x, y, 60, 240, 460, [3, 1.2, 0.8], 0.5, K.SPARK, K.EMBER); this.rank = -1;
  };
  E.runFinale = function (dt) {
    var o = this.finale; o.t += dt; if (o.done) return; this.trauma = Math.max(this.trauma, 0.35 + 0.35 * o.t / o.at);
    if (o.t > (o.n + 1) * 0.19 && o.n < 2) { o.n++; this.explode(o.x + rr(-80, 80), o.y + rr(-80, 80), 1.3, EMB, false); }
    if (o.t >= o.at) { o.done = true; this.blowBoss(o); }
  };
  var FLAME = [3.2, 1.1, 0.35], DUSK = [1.5, 0.45, 0.15];
  E.blowBoss = function (F) {
    var i, a, s, o, x = F.x, y = F.y, f = this, big = this.fl.big;
    s = 0.35 + 0.65 * big; this.rank = 2; if (big === 1) this.glare = 0; // 번쩍임을 줄이거나 끄면 불길을 작고 어둡게
    this.explode(x, y, 6.5 * s, F.c, false); this.explode(x, y, 5 * s, [1, 0.6, 0.15], false); this.fire(x, y, 26 * s, 110, 560, 1.0, big < 0.2 ? DUSK : FLAME, big < 0.2 ? 0.55 : 1, s); this.fire(x, y, 16, 130, 330, 2.0, [2.4, 0.7, 0.3], 0.45, 0.7);
    if (F.hook) F.hook(x, y);
    this.flare(x, y, 900, 0.34, 3.4, 2.4, 1.8, 1, 1.2);
    for (i = 0; i < 2; i++) { this.wait = 0.14 * i; o = this.ring(x, y, 40, 1500, 1.25, i ? 9 : 30, 2.8, 1.6 - i * 0.4, 1.1, i ? 0.5 : 1); o.sh = i ? 0.8 : 2; o.nz = 2 + i; } this.wait = 0;
    this.sparks(x, y, 0, Math.PI, 120, 400, 1900, 3.2, 1.9, 0.9, 0.95);
    for (i = 0; i < 90 * this.lite; i++) { a = rnd() * TAU; s = rr(120, 900); this.add(K.EMBER, x, y, Math.cos(a) * s, Math.sin(a) * s, rr(1.2, 3.2), rr(5, 11), 1, 3, 1.2, 0.3, 1, 1.4); }
    this.decal(x, y, 230, [1, 0.45, 0.2]); this.light(x, y, 1700, 1.5, 3.4, 1.7, 1.0);
    s = Math.hypot(x, y) || 1; this.kick(-x / s * 900, -y / s * 900); this.shove(x, y, 900, 900); this.jolt(Math.atan2(y, x), 1);
    this.trauma = 1; this.screenFlash(1, 0.93, 0.84, 0.72); this.aberrate(2); this.glitch = 0.7; this.bloomPulse(1); this.zoomPunch(1.3); this.hitstop(60, true); this.slowmo = Math.max(this.slowmo, 0.5); this.rank = -1;
    for (i = 0; i < 4; i++) (function (q, ax, ay) { f.later(0.30 + q * 0.27, function () { f.explode(ax, ay, 1 + 1.2 * f.fl.big, [1, 0.45, 0.25], false); f.shake(0.24); }); })(i, x + rr(-230, 230), y + rr(-190, 190));
  };
  // 몸에서 새는 빛줄기
  E.drawFinale = function (R) {
    var o = this.finale, k, i, q, s, b; if (o.done) return; k = clamp(o.t / o.at, 0, 1); b = 0.4 + 0.6 * this.fl.big;
    for (i = 0; i < 9; i++) { if (i / 9 > k * 1.4) continue; q = o.q + i * 2.4 + o.t * (i % 2 ? 0.5 : -0.4); s = 160 + 520 * k * (0.6 + 0.4 * Math.sin(i * 7)); R.jet(2, o.x, o.y, q, s, 26 + 30 * k, i * 1.7 + o.t, 0.1, 3.2, 1.7, 1.2, (0.55 + 0.4 * k) * b); }
    R.flare(2, o.x, o.y, 150 + 330 * k * k, o.q, 0.3, 3.2, 1.8, 1.4, (0.5 + 0.5 * k) * b, 1);
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
