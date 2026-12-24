/* 패킷 가드 — 코드로 그린 임시 시트. 최종 그림(sprites.bundle.js)이 없을 때 쓴다.
   PG.Art.sheets() → { id: { canvas, meta } }. 부를 때마다 새로 그리므로 한 번만 부르고 들고 있는다.
   그림 좌표: 칸 가운데가 (0,0), 1 = 칸의 1px, 오른쪽(+x)이 앞. 빛은 화면 왼쪽 위에서 온다. */
(function (PG) {
  'use strict';

  var TAU = Math.PI * 2, PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs, max = Math.max, min = Math.min;
  var INK = '#060912';
  var LX = -0.6, LY = -0.8;                       // 빛이 오는 쪽(화면 기준)
  var P = {                                       // 재질과 빛 색
    steel: [92, 107, 134], dark: [44, 54, 76], deep: [26, 33, 50], pale: [203, 213, 225], ice: [186, 224, 236],
    cyan: [34, 211, 238], amber: [245, 158, 11], gold: [232, 170, 48], red: [255, 59, 77], orange: [255, 122, 40],
    magenta: [255, 58, 190], violet: [150, 104, 255], green: [74, 240, 160], white: [255, 255, 255],
    crimson: [176, 34, 58], plum: [160, 32, 118], indigo: [92, 66, 178], rust: [190, 84, 30], wine: [88, 26, 56]
  };

  function css(c, a) { return a === undefined ? 'rgb(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ')' : 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a < 0.001 ? 0 : a.toFixed(3)) + ')'; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function shade(c, k) { return k >= 0 ? mix(c, [235, 243, 255], k) : mix(c, [4, 6, 16], -k); }
  function rng(a) { return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ── 모양 ──────────────────────────────────────────────
  function path(c, p, open) { c.beginPath(); c.moveTo(p[0], p[1]); for (var i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); if (!open) c.closePath(); }
  function sym(h) { var p = h.slice(); for (var i = h.length - 2; i >= 0; i -= 2) if (h[i + 1] !== 0) p.push(h[i], -h[i + 1]); return p; } // 위쪽 절반 → 위아래 대칭
  function ngon(r, n, rot, ry, x, y) { var p = []; for (var i = 0; i < n; i++) { var a = (rot || 0) + i / n * TAU; p.push((x || 0) + cos(a) * r, (y || 0) + sin(a) * (ry || r)); } return p; }
  function rect(x, y, w, h, ch) { ch = ch || 0; return ch ? [x + ch, y, x + w - ch, y, x + w, y + ch, x + w, y + h - ch, x + w - ch, y + h, x + ch, y + h, x, y + h - ch, x, y + ch] : [x, y, x + w, y, x + w, y + h, x, y + h]; }
  function sector(r0, r1, a0, a1, n) { var p = [], i; n = n || max(2, Math.ceil((a1 - a0) / 0.16)); for (i = 0; i <= n; i++) p.push(cos(a0 + (a1 - a0) * i / n) * r1, sin(a0 + (a1 - a0) * i / n) * r1); for (i = n; i >= 0; i--) p.push(cos(a0 + (a1 - a0) * i / n) * r0, sin(a0 + (a1 - a0) * i / n) * r0); return p; }
  function area(p) { var s = 0, n = p.length; for (var i = 0; i < n; i += 2) { var j = (i + 2) % n; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } return s; }
  function inset(p, d) {
    var n = p.length / 2, s = area(p) > 0 ? 1 : -1, N = [], q = [], i;
    for (i = 0; i < n; i++) { var j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dy = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dy) || 1; N.push(-dy / l * s, dx / l * s); }
    for (i = 0; i < n; i++) { var k = (i + n - 1) % n, k2 = max(0.4, 1 + N[k * 2] * N[i * 2] + N[k * 2 + 1] * N[i * 2 + 1]); q.push(p[i * 2] + d * (N[k * 2] + N[i * 2]) / k2, p[i * 2 + 1] + d * (N[k * 2 + 1] + N[i * 2 + 1]) / k2); }
    return q;
  }
  // 지금 회전·뒤집기에서 본 빛 방향(몸 조각을 돌려 그려도 빛은 늘 왼쪽 위)
  function light(c) { var m = c.getTransform(), x = m.a * LX + m.b * LY, y = m.c * LX + m.d * LY, l = Math.hypot(x, y) || 1; return [x / l, y / l]; }

  // ── 재질 ──────────────────────────────────────────────
  // 비스듬히 깎은 금속판. d = 모서리 폭. o.sh = 아래로 지는 그늘 거리, o.ol = 검은 테 굵기
  function plate(c, p, d, col, o) {
    o = o || {};
    var L = light(c), n = p.length, s = area(p) > 0 ? 1 : -1, q = inset(p, d), i, sh = o.sh === undefined ? 3 : o.sh;
    if (sh) { c.globalCompositeOperation = 'source-atop'; c.translate(-L[0] * sh, -L[1] * sh); path(c, p); c.fillStyle = 'rgba(2,3,9,0.55)'; c.fill(); c.translate(L[0] * sh, L[1] * sh); c.globalCompositeOperation = 'source-over'; }
    path(c, p); c.lineJoin = 'round'; c.lineWidth = o.ol || 2.4; c.strokeStyle = INK; c.stroke(); c.fillStyle = css(col); c.fill();
    for (i = 0; i < n; i += 2) {
      var j = (i + 2) % n, ex = p[j] - p[i], ey = p[j + 1] - p[i + 1], l = Math.hypot(ex, ey) || 1, k = (ey * L[0] - ex * L[1]) / l * s;
      c.fillStyle = css(shade(col, k > 0 ? 0.10 + k * 0.5 : k * 0.62)); c.beginPath(); c.moveTo(p[i], p[i + 1]); c.lineTo(p[j], p[j + 1]); c.lineTo(q[j], q[j + 1]); c.lineTo(q[i], q[i + 1]); c.closePath(); c.fill();
    }
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (i = 0; i < n; i += 2) { x0 = min(x0, p[i]); x1 = max(x1, p[i]); y0 = min(y0, p[i + 1]); y1 = max(y1, p[i + 1]); }
    var mx = (x0 + x1) / 2, my = (y0 + y1) / 2, r = max(x1 - x0, y1 - y0) / 2, g = c.createLinearGradient(mx + L[0] * r, my + L[1] * r, mx - L[0] * r, my - L[1] * r);
    g.addColorStop(0, css(shade(col, 0.20))); g.addColorStop(0.45, css(col)); g.addColorStop(1, css(shade(col, -0.34)));
    path(c, q); c.fillStyle = g; c.fill(); c.lineWidth = 0.8; c.strokeStyle = 'rgba(235,243,255,0.20)'; c.stroke();
  }
  function groove(c, p, w, open) { // 패널 선: 어두운 홈 + 아래쪽 밝은 턱
    var L = light(c); path(c, p, open !== false); c.lineCap = 'round'; c.lineJoin = 'round';
    c.translate(-L[0] * 0.9, -L[1] * 0.9); c.lineWidth = w || 1.3; c.strokeStyle = 'rgba(225,235,255,0.22)'; c.stroke(); c.translate(L[0] * 0.9, L[1] * 0.9);
    path(c, p, open !== false); c.strokeStyle = 'rgba(3,5,12,0.78)'; c.stroke();
  }
  function screw(c, x, y, r) {
    c.beginPath(); c.arc(x, y, r + 0.8, 0, TAU); c.fillStyle = 'rgba(3,5,12,0.75)'; c.fill();
    var L = light(c), g = c.createLinearGradient(x + L[0] * r, y + L[1] * r, x - L[0] * r, y - L[1] * r); g.addColorStop(0, '#c4cfe0'); g.addColorStop(1, '#3a465e');
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = g; c.fill(); c.lineWidth = r * 0.45; c.strokeStyle = 'rgba(8,11,22,0.8)'; c.beginPath(); c.moveTo(x - r * 0.6, y - r * 0.5); c.lineTo(x + r * 0.6, y + r * 0.5); c.stroke();
  }
  function vent(c, x, y, w, h, n, col, a) { // 통풍구: 홈 n줄, col을 주면 안쪽이 달아오른다
    path(c, rect(x, y, w, h, 1.5)); c.fillStyle = 'rgba(3,5,12,0.85)'; c.fill();
    var i, st = h / n;
    if (col) { c.fillStyle = css(col, a === undefined ? 0.8 : a); c.fillRect(x + 1.5, y + 1, w - 3, h - 2); }
    for (i = 0; i < n; i++) { c.fillStyle = '#4a5872'; c.fillRect(x + 1, y + i * st + st * 0.42, w - 2, st * 0.5); c.fillStyle = 'rgba(220,232,255,0.5)'; c.fillRect(x + 1, y + i * st + st * 0.42, w - 2, max(0.6, st * 0.13)); }
  }
  function glowLine(c, p, w, col, a, close) {
    a = a === undefined ? 1 : a; path(c, p, !close); c.lineCap = 'round'; c.lineJoin = 'round';
    c.globalCompositeOperation = c.body ? 'source-atop' : 'lighter'; c.lineWidth = w * 3.2; c.strokeStyle = css(col, 0.16 * a); c.stroke(); c.lineWidth = w * 1.9; c.strokeStyle = css(col, 0.28 * a); c.stroke(); c.globalCompositeOperation = 'source-over';
    c.lineWidth = w; c.strokeStyle = css(col, a); c.stroke(); c.lineWidth = w * 0.42; c.strokeStyle = css(mix(col, P.white, 0.72), a); c.stroke();
  }
  function arcPts(r, a0, a1, x, y) { var p = [], n = max(3, Math.ceil(abs(a1 - a0) / 0.14)); for (var i = 0; i <= n; i++) p.push((x || 0) + cos(a0 + (a1 - a0) * i / n) * r, (y || 0) + sin(a0 + (a1 - a0) * i / n) * r); return p; }
  function slot(c, p, col, a) { // 판에 파인 발광 창
    a = a === undefined ? 1 : a; path(c, p); c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = 'rgba(3,4,10,0.9)'; c.stroke();
    c.fillStyle = css(shade(col, -0.75)); c.fill(); c.fillStyle = css(col, 0.25 + 0.75 * a); c.fill();
    path(c, inset(p, 1.4)); c.fillStyle = css(mix(col, P.white, 0.6), a * 0.9); c.fill();
    c.globalCompositeOperation = c.body ? 'source-atop' : 'lighter'; path(c, p); c.lineWidth = 6; c.strokeStyle = css(col, 0.17 * a); c.stroke(); c.globalCompositeOperation = 'source-over';
  }
  function orb(c, x, y, r, col, a, add) {
    if (r <= 0) return; var g = c.createRadialGradient(x, y, 0, x, y, r); a = a === undefined ? 1 : a;
    g.addColorStop(0, css(mix(col, P.white, 0.85 * a), a)); g.addColorStop(0.32, css(mix(col, P.white, 0.25 * a), a * 0.85)); g.addColorStop(0.62, css(col, a * 0.35)); g.addColorStop(1, css(col, 0));
    c.globalCompositeOperation = c.body ? 'source-atop' : add ? 'lighter' : 'source-over'; c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over';
  }
  function lens(c, x, y, r, col, a) { // 발광 눈: 금속 테 → 어두운 우물 → 빛 → 반사점
    a = a === undefined ? 1 : a; var L = light(c), g;
    c.beginPath(); c.arc(x, y, r * 1.42, 0, TAU); g = c.createLinearGradient(x + L[0] * r, y + L[1] * r, x - L[0] * r, y - L[1] * r); g.addColorStop(0, '#aab7cc'); g.addColorStop(1, '#1d2538'); c.fillStyle = g; c.fill(); c.lineWidth = 1.4; c.strokeStyle = INK; c.stroke();
    c.beginPath(); c.arc(x, y, r * 1.12, 0, TAU); c.fillStyle = '#05070e'; c.fill();
    g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, css(mix(col, P.white, 0.55 + 0.4 * a))); g.addColorStop(0.42, css(mix(shade(col, -0.35), col, a))); g.addColorStop(1, css(shade(col, -0.62)));
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = g; c.fill();
    c.beginPath(); c.ellipse(x + L[0] * r * 0.5, y + L[1] * r * 0.5, r * 0.26, r * 0.17, -0.6, 0, TAU); c.fillStyle = 'rgba(255,255,255,0.85)'; c.fill();
  }
  function tube(c, p, w, col, o) { // 둥근 관·봉
    o = o || {}; var L = light(c), k = w * 0.17; c.lineCap = o.cap || 'butt'; c.lineJoin = 'round'; path(c, p, true);
    c.lineWidth = w + 2.6; c.strokeStyle = INK; c.stroke(); c.lineWidth = w; c.strokeStyle = css(shade(col, -0.5)); c.stroke();
    c.translate(L[0] * k, L[1] * k); c.lineWidth = w * 0.62; c.strokeStyle = css(col); c.stroke(); c.translate(L[0] * k * 0.6, L[1] * k * 0.6); c.lineWidth = w * 0.22; c.strokeStyle = css(shade(col, 0.55)); c.stroke(); c.translate(-L[0] * k * 1.6, -L[1] * k * 1.6);
  }
  function chain(c, x0, y0, x1, y1, w, col, ph) { // 고리와 옆으로 선 고리가 번갈아 나오는 사슬
    var len = Math.hypot(x1 - x0, y1 - y0), pitch = w * 1.32, n = Math.floor(len / pitch), i, x;
    c.save(); c.translate(x0, y0); c.rotate(Math.atan2(y1 - y0, x1 - x0)); var L = light(c);
    for (var pass = 0; pass < 2; pass++) for (i = -1; i <= n; i++) {
      if ((i & 1) !== pass) continue; x = (i + 0.5 + (ph || 0) * 2) * pitch; if (x < -w * 0.4 || x > len + w * 0.4) continue;
      c.beginPath(); if (pass) { c.moveTo(x - w * 0.62, 0); c.lineTo(x + w * 0.62, 0); } else c.ellipse(x, 0, w * 0.98, w * 0.6, 0, 0, TAU);
      c.lineCap = 'round'; c.lineWidth = w * 0.66; c.strokeStyle = INK; c.stroke(); c.lineWidth = w * 0.42; c.strokeStyle = css(shade(col, -0.2)); c.stroke();
      c.translate(L[0] * w * 0.08, L[1] * w * 0.08); c.lineWidth = w * 0.16; c.strokeStyle = css(shade(col, 0.6)); c.stroke(); c.translate(-L[0] * w * 0.08, -L[1] * w * 0.08);
    }
    c.restore();
  }
  function keyhole(c, x, y, s, col, a) {
    c.beginPath(); c.arc(x, y - s * 0.3, s * 0.48, 0, TAU); c.moveTo(x - s * 0.22, y); c.lineTo(x + s * 0.22, y); c.lineTo(x + s * 0.42, y + s); c.lineTo(x - s * 0.42, y + s); c.closePath();
    c.lineWidth = s * 0.34; c.lineJoin = 'round'; c.strokeStyle = 'rgba(4,4,10,0.92)'; c.stroke(); c.fillStyle = css(mix(col, P.white, 0.35 + 0.45 * a)); c.fill();
    c.globalCompositeOperation = c.body ? 'source-atop' : 'lighter'; c.lineWidth = s * 0.5; c.strokeStyle = css(col, 0.3 * a); c.stroke(); c.globalCompositeOperation = 'source-over';
  }
  function crack(c, x, y, a, len, r, col, w) { // 갈라진 금: 어두운 틈 속 빛
    var p = [x, y], n = 5, i, b = a; for (i = 0; i < n; i++) { b = a + (r() - 0.5) * 1.5; x += cos(b) * len / n; y += sin(b) * len / n; p.push(x, y); }
    path(c, p, true); c.lineJoin = 'miter'; c.lineCap = 'butt'; c.globalCompositeOperation = 'source-atop'; c.lineWidth = w * 2.4; c.strokeStyle = 'rgba(3,3,8,0.92)'; c.stroke(); c.lineWidth = w * 0.9; c.strokeStyle = css(col); c.stroke(); c.lineWidth = w * 0.35; c.strokeStyle = css(mix(col, P.white, 0.7)); c.stroke(); c.globalCompositeOperation = 'source-over';
    if (len > 26) crack(c, p[4], p[5], a + (r() < 0.5 ? 0.9 : -0.9), len * 0.45, r, col, w * 0.7);
  }
  function both(c, f) { f(c, 1); c.save(); c.scale(1, -1); f(c, -1); c.restore(); } // 위·아래 대칭 부품
  function at(c, x, y, a, f) { c.save(); c.translate(x, y); if (a) c.rotate(a); f(c); c.restore(); }

  // ── 시트 짜기 ─────────────────────────────────────────
  function mk(w, h) { var k = document.createElement('canvas'); k.width = w; k.height = h; return k; }
  var pool = {}, grain = null;
  function scratch(n, s) { var k = pool[n + s]; if (!k) { k = mk(s, s); k.c = k.getContext('2d', { willReadFrequently: true }); pool[n + s] = k; } k.c.setTransform(1, 0, 0, 1, 0, 0); k.c.globalAlpha = 1; k.c.globalCompositeOperation = 'source-over'; k.c.clearRect(0, 0, s, s); return k; }
  function makeGrain() { // 금속 긁힘·얼룩
    var k = mk(384, 384), c = k.getContext('2d', { willReadFrequently: true }), r = rng(77), i;
    for (i = 0; i < 900; i++) { c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.16)'; c.fillRect(r() * 384, r() * 384, 1 + r() * 2, 1 + r()); }
    for (i = 0; i < 90; i++) { var x = r() * 384, y = r() * 384, a = r() * 0.7 - 0.9, l = 4 + r() * 12; c.strokeStyle = r() < 0.6 ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.25)'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(x, y); c.lineTo(x + cos(a) * l, y + sin(a) * l); c.stroke(); }
    return k;
  }
  function layer(b, key, f) { // 프레임마다 같은 층은 한 번만 그려 돌려쓴다
    var k = pool['l' + key], c; if (!k) { k = pool['l' + key] = mk(b.canvas.width, b.canvas.height); c = k.getContext('2d', { willReadFrequently: true }); c.body = true; c.setTransform(b.getTransform()); f(c); }
    b.save(); b.setTransform(1, 0, 0, 1, 0, 0); b.drawImage(k, 0, 0); b.restore();
  }
  function finish(s) {
    var k = pool['f' + s]; if (k) return k; k = pool['f' + s] = mk(s, s); var c = k.getContext('2d', { willReadFrequently: true }), g = c.createLinearGradient(s * 0.2, s * 0.12, s * 0.8, s * 0.88);
    g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,8,0.24)'); c.fillStyle = g; c.fillRect(0, 0, s, s); c.drawImage(grain, 0, 0); return k;
  }
  /* draw(b, f): b=몸 붓(테두리가 붙는다), f.under=몸 아래 빛 붓, f.over()=몸 위 빛 붓 */
  function Sheet(id, size, radius, rim, rimW, z) {
    this.id = id; this.s = size; this.radius = radius; this.rim = rim; this.rimW = rimW || 2; this.z = z || 1; this.rows = [];
  }
  Sheet.prototype.anim = function (name, n, fps, loop, draw, rim) { this.rows.push({ name: name, n: n, fps: fps, loop: loop, draw: draw, rim: rim }); return this; };
  Sheet.prototype.compose = function (out, ox, oy, draw, i, n, rim) {
    rim = rim || this.rim;
    var s = this.s, B = scratch('b', s), T = scratch('t', s), O = null, b = B.c, t = T.c, w = this.rimW, k;
    out.save(); out.beginPath(); out.rect(ox + 4, oy + 4, s - 8, s - 8); out.clip(); out.translate(ox + s / 2, oy + s / 2);
    var z = this.z; b.body = true; b.translate(s / 2, s / 2); b.scale(z, z); b.save(); out.save(); out.scale(z, z);
    draw(b, { under: out, over: function () { if (!O) { O = scratch('o', s); O.c.translate(s / 2, s / 2); O.c.scale(z, z); } return O.c; } }, i, n);
    out.restore(); b.restore(); b.setTransform(1, 0, 0, 1, 0, 0);
    // 전체 큰 그늘과 긁힘
    b.globalCompositeOperation = 'source-atop'; b.drawImage(finish(s), 0, 0);
    // 밝은 테두리: 몸 모양을 한 색으로 채워 여섯 쪽으로 밀어 깐다
    t.drawImage(B, 0, 0); t.globalCompositeOperation = 'source-in'; var g = t.createLinearGradient(s * 0.15, s * 0.1, s * 0.85, s * 0.9); g.addColorStop(0, css(shade(rim, 0.25))); g.addColorStop(0.5, css(rim)); g.addColorStop(1, css(shade(rim, -0.42))); t.fillStyle = g; t.fillRect(0, 0, s, s);
    for (k = 0; k < 6; k++) out.drawImage(T, -s / 2 + cos(k * PI / 3 + 0.26) * w, -s / 2 + sin(k * PI / 3 + 0.26) * w);
    out.drawImage(B, -s / 2, -s / 2); if (O) out.drawImage(O, -s / 2, -s / 2);
    out.restore();
  };
  Sheet.prototype.base = function (draw, i, n) { var k = mk(this.s, this.s); this.compose(k.getContext('2d', { willReadFrequently: true }), 0, 0, draw, i || 0, n || 4); return k; };
  Sheet.prototype.done = function (icons) {
    var cols = 0, self = this, s = this.s, an = {}; this.rows.forEach(function (r) { cols = max(cols, r.n); });
    var K = mk(cols * s, this.rows.length * s), c = K.getContext('2d', { willReadFrequently: true });
    this.rows.forEach(function (r, y) {
      var fr = []; for (var i = 0; i < r.n; i++) { fr.push(y * cols + i); if (r.raw) { c.save(); c.beginPath(); c.rect(i * s + 4, y * s + 4, s - 8, s - 8); c.clip(); c.translate(i * s + s / 2, y * s + s / 2); r.raw(c, i, r.n); c.restore(); } else self.compose(c, i * s, y * s, r.draw, i, r.n, r.rim); }
      an[r.name] = { frames: fr, fps: r.fps, loop: r.loop };
    });
    var m = { id: this.id, image: this.id + '.png', frameWidth: s, frameHeight: s, columns: cols, rows: this.rows.length, anchor: [0.5, 0.5], radius: this.radius };
    if (icons) m.icons = icons; else m.animations = an;
    return { canvas: K, meta: m };
  };
  // 맞음: 띠마다 어긋나고 하얗게 번쩍. 2칸
  Sheet.prototype.hit = function (src, col) {
    var s = this.s; this.rows.push({ name: 'hit', n: 2, fps: 16, loop: false, raw: function (c, i) {
      var T = scratch('t', s), t = T.c, r = rng(31 + i * 7), y = 0, amp = s * (i ? 0.02 : 0.045), sx = i ? 0.96 : 0.88, sy = i ? 0.94 : 0.98;
      t.translate(s / 2, s / 2); t.transform(sx, 0, i ? -0.02 : 0.05, sy, 0, 0); t.translate(-s / 2, -s / 2);
      while (y < s) { var h = Math.round(s * (0.04 + r() * 0.1)); h = min(h, s - y); t.drawImage(src, 0, y, s, h, (r() - 0.5) * 2 * amp, y, s, h); y += h; }
      t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'source-atop'; t.fillStyle = i ? css(mix(col, P.white, 0.35), 0.42) : 'rgba(255,255,255,0.74)'; t.fillRect(0, 0, s, s);
      c.drawImage(T, -s / 2, -s / 2);
    } }); return this;
  };
  // 부서짐: 몸을 깨진 조각(보로노이)으로 나눠 날린다
  Sheet.prototype.death = function (src, col, pieces, n) {
    var s = this.s, r = rng(pieces * 131 + s), H = s / 2, R = s * this.radius, lim = H - 6, seeds = [], sh = [], sparks = [], i, j;
    for (i = 0; i < pieces; i++) { var a = i * 2.39996 + r() * 0.5, d = R * 1.15 * Math.sqrt((i + 0.4) / pieces); seeds.push([cos(a) * d, sin(a) * d]); }
    for (i = 0; i < pieces; i++) {
      var p = ngon(lim * 1.04, 16), sd = seeds[i], ext = 0;
      for (j = 0; j < pieces && p.length; j++) if (j !== i) p = cut(p, sd, seeds[j]);
      if (p.length < 6) continue;
      for (j = 0; j < p.length; j += 2) ext = max(ext, Math.hypot(p[j] - sd[0], p[j + 1] - sd[1]));
      var ang = Math.atan2(sd[1], sd[0]) + (r() - 0.5) * 0.8; sh.push({ p: p, x: sd[0], y: sd[1], dx: cos(ang), dy: sin(ang), v: 0.08 + r() * 1.25, w: (r() - 0.5) * 3.2, e: ext });
    }
    for (i = 0; i < pieces * 1.5; i++) sparks.push([r() * TAU, 0.5 + r() * 0.8, r()]);
    this.rows.push({ name: 'death', n: n, fps: 16, loop: false, raw: function (c, k) {
      var t = k / (n - 1), e = 1 - (1 - t) * (1 - t), T = scratch('t', s), x = T.c, hot = max(0, 1 - t * 1.9);
      if (hot) orb(c, 0, 0, min(lim, R * (0.95 + e * 0.6)), col, hot, true);
      // 깨진 틈을 몸 위에 먼저 긋고, 그 그림을 조각으로 잘라 쓴다(선이 몸 밖으로 나가지 않는다)
      x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = k === 0 ? css(mix(col, P.white, 0.75), 0.62) : css([10, 7, 16], 0.12 + t * 0.45); x.fillRect(0, 0, s, s);
      x.translate(H, H); x.lineWidth = s * (0.022 - 0.008 * t); x.strokeStyle = css(k < 2 ? mix(col, P.white, 0.6) : mix(col, P.amber, 0.4), 1 - t * 0.85); sh.forEach(function (q) { path(x, q.p); x.stroke(); });
      sh.forEach(function (q) {
        var z = 1 - 0.55 * t, go = 0.05 + e * q.v * 0.62, X = q.x + q.dx * R * go, Y = q.y + q.dy * R * go, m = Math.hypot(X, Y), M = max(lim - q.e * z, Math.hypot(q.x, q.y) * z); if (m > M) { X *= M / m; Y *= M / m; }
        c.save(); c.globalAlpha = clamp((1.12 - t) * 1.7, 0, 1); c.translate(X, Y); c.rotate(q.w * e); c.scale(z, z); c.translate(-q.x, -q.y); path(c, q.p); c.clip(); c.drawImage(T, -H, -H); c.restore();
      });
      if (hot) orb(c, 0, 0, R * (0.35 + e * 0.5), mix(col, P.amber, 0.5), hot, true);
      if (t < 1) sparks.forEach(function (q) { var d0 = min(lim - 5, R * (0.4 + e * 1.0 * q[1])), l = R * 0.24 * (1 - t), u = cos(q[0]), v = sin(q[0]); glowLine(c, [u * (d0 - l), v * (d0 - l), u * d0, v * d0], s * 0.009 * (1.3 - t), q[2] < 0.5 ? P.amber : col, (1 - t)); });
    } }); return this;
  };
  function cut(p, a, b) { // 반평면 자르기: a에 더 가까운 쪽만 남긴다
    var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = b[0] - a[0], ny = b[1] - a[1], q = [], n = p.length, i;
    for (i = 0; i < n; i += 2) { var j = (i + 2) % n, d0 = (p[i] - mx) * nx + (p[i + 1] - my) * ny, d1 = (p[j] - mx) * nx + (p[j + 1] - my) * ny; if (d0 <= 0) q.push(p[i], p[i + 1]); if (d0 * d1 < 0) { var t = d0 / (d0 - d1); q.push(p[i] + (p[j] - p[i]) * t, p[i + 1] + (p[j + 1] - p[i + 1]) * t); } }
    return q;
  }
  function wave(i, n, k) { return 0.5 + 0.5 * sin(i / n * TAU + (k || 0)); }

  // ── 적 ────────────────────────────────────────────────
  // 스팸 봇: 빨간 틀에 물린 봉투가 통째로 돌진한다. 멀리서도 흰 봉투와 접힌 V가 보인다
  function spamBot() {
    var S = new Sheet('spam_bot', 128, 0.31, [255, 150, 160], 1.8, 0.88);
    function draw(b, f, i, n) {
      var k = i / n * TAU, fl = [1, 0.55, 0.85, 0.45, 0.95, 0.65][i % 6], w = sin(k) * 0.11;
      both(f.under, function (u) { u.beginPath(); u.moveTo(-34, 9); u.quadraticCurveTo(-50, 8, -44 - 15 * fl, 16); u.quadraticCurveTo(-50, 24, -34, 23); u.closePath(); u.fillStyle = css(P.red, 0.75); u.fill(); orb(u, -40, 16, 13, P.orange, 0.9, true); });
      both(b, function (c) {
        at(c, -20, 26, w, function (c) { plate(c, [22, -4, 8, 14, -26, 32, -34, 28, -20, -4], 4, P.dark); slot(c, [-4, 11, -23, 22, -20, 14, -8, 6], P.red, 0.85); });
        plate(c, rect(-44, 9, 16, 14, 3), 3, P.steel);
      });
      plate(b, sym([-36, -33, 10, -38, 30, -27, 55, 0]), 6, P.crimson);
      // 봉투 몸
      plate(b, sym([-29, -26, 13, -29]), 3, [214, 205, 214], { sh: 1.5 });
      groove(b, [13, -29, -4, -4], 1.6); groove(b, [13, 29, -4, 4], 1.6);
      plate(b, [-29, -26, 5, 0, -29, 26], 1.8, [246, 240, 244], { sh: 4, ol: 2 });
      // 앞머리 부딪는 뿔과 성난 눈
      plate(b, sym([19, -29, 32, -23, 57, 0, 24, 0]), 5, [120, 22, 42]);
      both(b, function (c) { slot(c, [27, -16, 41, -7, 40, -3, 27, -8], P.amber, 0.7 + 0.3 * wave(i, n)); });
      lens(b, 2, 0, 8.5, P.red, 0.65 + 0.35 * wave(i, n));
      screw(b, -32, -29, 1.8); screw(b, -32, 29, 1.8);
    }
    var base = S.base(draw, 0, 6);
    return S.anim('move', 6, 14, true, draw).hit(base, P.red).death(base, P.red, 11, 6).done();
  }

  // 버그 웜: 마젠타 마디 다섯. 몸이 물결치며 간다
  function bugWorm() {
    var S = new Sheet('bug_worm', 128, 0.29, [255, 142, 222], 1.7, 0.85), X = [-45, -30, -11, 10, 33], RR = [9, 14, 18, 20, 17];
    function draw(b, f, i, n) {
      var k = i / n * TAU, Y = X.map(function (x, j) { return sin(k - j * 1.15) * (7.5 - j * 0.9); }), XX = X.map(function (x, j) { return x + cos(k - j * 1.15) * 1.6; });
      for (var j = 0; j < 5; j++) {
        var a = j < 4 ? Math.atan2(Y[j + 1] - Y[j], XX[j + 1] - XX[j]) : Math.atan2(Y[4] - Y[3], XX[4] - XX[3]) * 0.6, r = RR[j];
        if (j < 4) tube(b, [XX[j], Y[j], XX[j + 1], Y[j + 1]], r * 1.15, P.deep);
        at(b, XX[j], Y[j], a, function (c) {
          if (j > 0 && j < 4) both(c, function (c, s) { at(c, 0, r * 0.75, sin(k * 1 - j * 1.4) * 0.42 * s, function (c) { tube(c, [0, 0, -2, r * 0.55 + 2, -8, r * 0.72 + 8], 4.6, P.steel, { cap: 'round' }); }); });
          if (j === 0) { plate(c, [8, -8, 8, 8, -4, 6, -14, 0, -4, -6], 2.5, P.plum); return; }
          if (j < 4) {
            plate(c, sym([-r * 0.72, -r * 0.62, -r * 0.2, -r * 1.12, r * 0.42, -r * 1.02, r * 0.74, -r * 0.45]), r * 0.24, P.plum);
            plate(c, sym([-r * 0.42, -r * 0.4, 0, -r * 0.6, r * 0.4, -r * 0.34]), r * 0.15, mix(P.plum, P.magenta, 0.45), { sh: 2 });
            slot(c, rect(-r * 0.22, -r * 0.13, r * 0.44, r * 0.26, 1), P.magenta, 0.35 + 0.65 * max(0, sin(k - j * 1.3)));
            return;
          }
          var o = sin(k * 2) * 0.13;
          both(c, function (c, s) { at(c, 9, 9, 0.12 + o, function (c) { plate(c, [-3, -4, 10, -4, 20, -9, 14, 5, 4, 8, -4, 6], 2.6, P.pale); }); });
          plate(c, sym([-14, -10, -7, -18, 8, -17, 16, -7]), 4.2, [116, 24, 92]);
          groove(c, [-13, 0, 2, 0], 1.6);
          both(c, function (c) { lens(c, 6, 9, 4.8, P.magenta, 1); });
          screw(c, -7, 0, 1.7);
        });
      }
    }
    var base = S.base(draw, 1, 8);
    return S.anim('move', 8, 14, true, draw).hit(base, P.magenta).death(base, P.magenta, 12, 6).done();
  }

  // 크롤러: 보라 접시 몸에 긴 다리 여섯, 앞에 갈래 안테나
  function crawler() {
    var S = new Sheet('crawler', 128, 0.31, [190, 168, 255], 1.7, 0.9);
    var LEG = [[0.92, 0, -0.95, 1], [1.62, 1, -0.30, 0.74], [2.24, 0, 0.92, 0.98]];   // 붙는 각, 걸음 짝, 무릎 꺾임, 길이
    function body(b, f, k, ch, rec, scan) {
      both(b, function (c, s) {
        LEG.forEach(function (q, j) {
          var ph = k + (q[1] ? PI : 0) + (s < 0 ? PI : 0), a = q[0] + sin(ph) * 0.15, l = q[3], up = max(0, cos(ph));
          at(c, cos(q[0]) * 13, sin(q[0]) * 13, a, function (c) {
            plate(c, [0, -3.6, 26 * l, -3.2, 30 * l, 0, 26 * l, 3.2, 0, 3.6], 1.7, P.steel, { sh: 1 });
            at(c, 27 * l, 0, q[2] - up * 0.16, function (c) { var t = 33 * l - up * 4; plate(c, [-4, -3.8, t * 0.45, -4.2, t, -0.6, t, 0.9, t * 0.45, 2.2, -4, 3.8], 1.6, [146, 108, 244], { sh: 1 }); });
            screw(c, 27 * l, 0, 2.8);
          });
        });
      });
      at(b, -rec, 0, 0, function (c) {
        // 갈래 안테나
        both(c, function (c) { at(c, 20, 6, ch * 0.24, function (c) { plate(c, [-4, -4, 12, -3, 30, -1, 30, 3, 10, 5, -4, 5], 2, P.dark); if (ch > 0.02) glowLine(c, [6, 1, 27, 1], 1.8, P.magenta, ch); slot(c, rect(22, -2, 7, 4, 1), P.magenta, 0.35 + ch * 0.65); }); });
        plate(c, sym([-27, -9, -17, -21, 6, -23, 20, -15, 25, 0]), 5, P.indigo);
        vent(c, -24, -6, 7, 12, 3, P.violet, 0.8);
        // 돌아가는 훑기 접시
        c.beginPath(); c.arc(3, 0, 15, 0, TAU); c.fillStyle = '#0a0c18'; c.fill();
        c.beginPath(); c.moveTo(3, 0); c.arc(3, 0, 14, scan - 1.5, scan); c.closePath(); c.fillStyle = css(P.violet, 0.55); c.fill();
        glowLine(c, [3, 0, 3 + cos(scan) * 13, sin(scan) * 13], 1.6, P.violet, 1);
        c.lineWidth = 2.4; c.strokeStyle = '#8f9fc0'; c.beginPath(); c.arc(3, 0, 15, 0, TAU); c.stroke();
        lens(c, 3, 0, 7.6, P.magenta, 0.7 + ch * 0.3);
      });
    }
    function move(b, f, i, n) { body(b, f, i / n * TAU, 0, 0, i / n * TAU); }
    function attack(b, f, i, n) {
      var ch = [0.25, 0.55, 0.85, 1, 0.5, 0.1][i], rec = [0, 1, 3, 4, 8, 3][i]; body(b, f, 0, ch, rec, i * 1.1);
      var o = f.over(); if (i < 4) { orb(o, 48 - rec, 0, 4 + ch * 8, P.magenta, 1); if (i > 0) { o.lineWidth = 1.6; o.strokeStyle = css(P.white, 0.35 + ch * 0.4); o.beginPath(); o.arc(48 - rec, 0, 17 - i * 3, 0, TAU); o.stroke(); } }
      else if (i === 4) { orb(o, 45, 0, 15, P.magenta, 1); glowLine(o, arcPts(12, -0.9, 0.9, 44, 0), 3, P.magenta, 1); } else glowLine(o, arcPts(20, -0.8, 0.8, 38, 0), 1.6, P.magenta, 0.45);
    }
    var base = S.base(move, 0, 8);
    return S.anim('move', 8, 12, true, move).anim('attack', 6, 14, false, attack).hit(base, P.violet).death(base, P.violet, 12, 6).done();
  }

  // DDoS 탱커: 넓은 무한궤도와 겹겹 장갑, 앞에 쏟아붓는 관 셋
  function ddosTank() {
    var S = new Sheet('ddos_tank', 192, 0.40, [255, 182, 118], 2.2, 0.97);
    function draw(b, f, i, n) {
      var q = i / n, k = q * TAU;
      both(b, function (c, s) {
        // 궤도: 마디가 뒤로 흐른다
        plate(c, rect(-80, 45, 154, 37, 11), 4, [40, 44, 56]); c.save(); path(c, rect(-77, 48, 148, 31, 9)); c.clip(); c.fillStyle = '#0b0e17'; c.fillRect(-80, 45, 156, 38);
        for (var x = -96; x < 84; x += 14) { var X = x + (1 - q) * 14; path(c, rect(X, 48, 10.5, 31, 2)); c.fillStyle = '#4b5468'; c.fill(); c.fillStyle = 'rgba(230,238,255,0.38)'; c.fillRect(X + 1, s > 0 ? 49 : 77, 8, 1.4); c.fillRect(X + 1, 49, 1.3, 29); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(X + 3, 60, 5, 7); }
        c.restore();
        // 궤도 덮개
        plate(c, [-70, 38, -20, 38, -14, 44, -14, 68, -22, 74, -64, 74, -72, 66], 5, P.rust); plate(c, [-8, 38, 44, 38, 60, 48, 60, 62, 48, 74, 0, 74, -8, 66], 5, P.rust);
        groove(c, [-62, 56, -24, 56]); groove(c, [2, 56, 48, 56]); screw(c, -62, 66, 2.4); screw(c, -24, 66, 2.4); screw(c, 4, 66, 2.4); screw(c, 46, 65, 2.4);
        slot(c, rect(-54, 45, 20, 5, 1.5), P.orange, 0.8); slot(c, rect(14, 45, 20, 5, 1.5), P.orange, 0.8);
      });
      plate(b, sym([-76, -26, -64, -44, 38, -47, 66, -30, 74, 0]), 7, [70, 62, 72]);
      vent(b, -71, -20, 14, 40, 6, P.orange, 0.55 + 0.4 * wave(i, n));
      // 앞 쐐기
      plate(b, sym([44, -45, 62, -40, 85, -14, 85, 0]).concat([52, 24, 52, -24]), 6, P.rust);
      [-19, 0, 19].forEach(function (y) { tube(b, [36, y, 74, y], 12, P.steel); plate(b, rect(66, y - 8, 13, 16, 3), 3, P.dark); slot(b, rect(75, y - 4, 5, 8, 1), P.red, 0.5 + 0.5 * wave(i, n, y)); });
      // 겹장갑과 가운데 경보등
      plate(b, sym([-52, -30, -38, -40, 22, -40, 42, -26, 46, 0]), 7, P.rust);
      plate(b, sym([-38, -20, -28, -28, 14, -28, 28, -16, 30, 0]), 6, [226, 112, 44]);
      groove(b, [-46, 0, -34, 0], 2); both(b, function (c) { groove(c, [-10, -39, -10, -29], 1.8); screw(c, -42, -28, 2.6); screw(c, 32, -26, 2.6); screw(c, -26, -20, 2.2); path(c, [-22, -22, -14, -22, -20, -15, -28, -15]); c.fillStyle = 'rgba(18,14,20,0.85)'; c.fill(); path(c, [-8, -22, 0, -22, -6, -15, -14, -15]); c.fill(); path(c, [6, -22, 14, -22, 8, -15, 0, -15]); c.fill(); });
      plate(b, ngon(15, 8, PI / 8, 0, -4, 0), 4, P.dark); lens(b, -4, 0, 8, P.red, 0.55 + 0.45 * wave(i, n));
    }
    var base = S.base(draw, 0, 6);
    return S.anim('move', 6, 12, true, draw).hit(base, P.orange).death(base, P.orange, 16, 6).done();
  }

  // 랜섬웨어 보스: 거대한 자물쇠. 뒤에 걸쇠, 어깨에 깨진 화면, 사슬이 가운데 잠금판으로 모인다
  function brokenScreen(c, x, y, w, h, ph, r) {
    path(c, rect(x, y, w, h, 4)); c.fillStyle = '#05040b'; c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke(); c.save(); c.clip();
    var g = c.createLinearGradient(x, y, x + w, y + h), i, cx = x + w * 0.62, cy = y + h * 0.42; g.addColorStop(0, css(P.magenta, 0.85)); g.addColorStop(0.55, css([150, 16, 90])); g.addColorStop(1, css([46, 8, 44])); c.fillStyle = g; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(0,0,0,0.34)'; for (i = 0; i < h; i += 4) c.fillRect(x, y + i, w, 1.6);
    for (i = 0; i < 6; i++) { c.fillStyle = i % 3 ? css([255, 190, 235], 0.75) : css(P.amber, 0.9); c.fillRect(x + ((i * 0.37 + ph) % 1) * w * 0.8, y + 5 + i * h / 6.4, w * (0.12 + 0.2 * ((i * 0.61 + ph) % 1)), 3.4); }
    path(c, [cx, cy, x + w, y + h * 0.2, x + w, y + h * 0.75]); c.fillStyle = 'rgba(4,3,9,0.94)'; c.fill(); path(c, [cx, cy, x + w * 0.4, y + h, x + w * 0.66, y + h]); c.fill();
    c.lineWidth = 1.4; c.strokeStyle = 'rgba(255,235,250,0.9)'; for (i = 0; i < 8; i++) { var a = i * 0.8 + 0.3, l = w * (0.35 + 0.4 * r()); c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + cos(a) * l * 0.5, cy + sin(a) * l * 0.5 + 2); c.lineTo(cx + cos(a + 0.2) * l, cy + sin(a + 0.2) * l); c.stroke(); }
    c.fillStyle = 'rgba(255,255,255,0.13)'; path(c, [x, y, x + w * 0.45, y, x + w * 0.1, y + h, x, y + h]); c.fill(); c.restore();
  }
  function ransomBoss() {
    var S = new Sheet('ransom_boss', 384, 0.35, [255, 128, 196], 2.4, 0.94), HULL = [62, 40, 66], ARM = [142, 26, 72];
    function body(b, f, i, n, op, claw) {
      var k = i / n * TAU, pu = wave(i, n);
      both(f.under, function (u) { orb(u, -122, 118, 30 + 7 * sin(k * 2), P.magenta, 0.7, true); });
      // 걸쇠(뒤)
      var U = [-50, -76, -92, -76].concat(arcPts(76, -PI / 2, -PI * 1.5, -92, 0)).concat([-50, 76]); tube(b, U, 27, [128, 140, 166]);
      both(b, function (c) { at(c, -92 + cos(2.25) * 76, sin(2.25) * 76, 2.25, function (c) { plate(c, rect(-18, -9, 36, 18, 4), 4, P.gold); slot(c, rect(-9, -3, 18, 6, 1), P.magenta, 0.4 + 0.6 * pu); }); });
      // 집게(앞)
      both(b, function (c) {
        at(c, 48, 104, claw, function (c) {
          plate(c, [-20, -20, 30, -28, 62, -20, 70, 2, 48, 18, -14, 24], 8, P.dark); groove(c, [6, -18, 14, 14], 2); screw(c, 26, -4, 4);
          plate(c, [44, -28, 84, -34, 116, -58, 126, -86, 133, -52, 112, -12, 76, 14, 50, 12], 8, ARM); slot(c, [80, -16, 104, -32, 118, -54, 112, -30, 86, -8], P.magenta, 0.65 + 0.35 * pu);
          plate(c, [56, -30, 74, -34, 78, -50, 64, -44], 4, P.pale);
        });
      });
      // 어깨·몸통·머리의 판
      layer(b, 'boss', function (b) {
        both(b, function (c) {
          plate(c, rect(-138, 100, 28, 34, 6), 5, P.steel); plate(c, [-96, 148, -84, 176, -72, 150], 4, P.pale); plate(c, [-54, 154, -40, 183, -26, 154], 4, P.pale); plate(c, [-10, 150, 6, 175, 18, 146], 4, P.pale);
          plate(c, [-118, 84, -98, 66, 30, 66, 64, 86, 58, 126, 26, 156, -98, 156, -122, 136], 10, HULL);
          plate(c, rect(-96, 82, 116, 62, 8), 6, ARM); screw(c, -108, 96, 3.4); screw(c, -108, 128, 3.4); screw(c, 27, 142, 3.4); slot(c, [34, 92, 48, 96, 44, 120, 32, 128], P.amber, 0.8);
        });
        plate(b, sym([-112, -44, -90, -80, -20, -92, 60, -84, 104, -48, 118, 0]), 11, HULL);
        both(b, function (c) { groove(c, [-66, 84, -52, 62], 2.4); groove(c, [40, 82, 54, 58], 2.4); screw(c, -74, 70, 3.6); screw(c, 66, 66, 3.6); });
        plate(b, sym([84, -46, 112, -44, 150, -20, 164, 0]), 8, ARM); plate(b, sym([96, -20, 122, -22, 156, 0]), 5, HULL);
      });
      // 깨진 화면, 통풍구, 눈
      both(b, function (c, s) {
        brokenScreen(c, -86, 97, 96, 39, (i / n + (s < 0 ? 0.4 : 0)) % 1, rng(s < 0 ? 5 : 12)); vent(c, -98, 22, 24, 36, 5, P.magenta, 0.4 + 0.5 * pu);
        slot(c, [104, 33, 136, 16, 141, 20, 116, 37], P.amber, 0.85 + 0.15 * pu); slot(c, [112, 13, 137, 5, 137, 8, 114, 18], P.magenta, 0.9);
      });
      // 가운데: 열리는 잠금판
      b.beginPath(); b.arc(0, 0, 72, 0, TAU); b.fillStyle = '#07040c'; b.fill(); b.lineWidth = 3; b.strokeStyle = INK; b.stroke();
      if (op > 0.01) { orb(b, 0, 0, 70, P.magenta, op, true); orb(b, 0, 0, 52, [255, 120, 160], op, true); for (var j = 0; j < 10; j++) { var a = j / 10 * TAU + i * 0.25; glowLine(b, [cos(a) * 20, sin(a) * 20, cos(a) * 62, sin(a) * 62], 2.4, P.magenta, op * 0.7); } orb(b, 0, 0, 26, P.white, op); }
      var d = op * 33;
      both(b, function (c, s) {
        c.save(); c.translate(0, d);
        chain(c, -30, 40, -84, 96 - d, 15, P.pale, s * (i / n)); chain(c, 32, 40, 52, 84 - d, 15, P.pale, s * (i / n));
        plate(c, arcPts(66, 0.02, PI - 0.02).concat(arcPts(42, PI - 0.02, 0.02)), 7, P.gold);
        for (var j = 0; j < 5; j++) { var a = 0.32 + j * 0.625; screw(c, cos(a) * 54, sin(a) * 54, 3.6); }
        plate(c, arcPts(40, 0.02, PI - 0.02), 6, ARM); glowLine(c, arcPts(31, 0.35, PI - 0.35), 2.2, P.magenta, 0.5 + 0.5 * pu);
        c.restore();
      });
      if (op < 0.05) keyhole(b, 0, 0, 19, P.amber, 0.6 + 0.4 * pu);
      else both(b, function (c) { c.save(); c.translate(0, d); path(c, [-8, 0, -9, 7, 0, 12, 9, 7, 8, 0]); c.fillStyle = css(P.amber); c.fill(); c.restore(); });
    }
    function move(b, f, i, n) { body(b, f, i, n, 0, sin(i / n * TAU) * 0.045); }
    function attack(b, f, i, n) {
      var op = [0.2, 0.6, 1, 1, 0.65, 0.2][i]; body(b, f, i, n, op, [-0.05, -0.12, -0.18, 0.1, 0.06, 0][i]);
      if (i === 2 || i === 3) { var o = f.over(); orb(o, 0, 0, i === 3 ? 92 : 74, P.magenta, 0.5, true); glowLine(o, arcPts(i === 3 ? 96 : 70, 0, TAU), 3, P.magenta, i === 3 ? 0.6 : 0.9); }
    }
    var base = S.base(move, 0, 6);
    return S.anim('move', 6, 8, true, move).anim('attack', 6, 12, false, attack).hit(base, P.magenta).death(base, P.magenta, 26, 8).done();
  }

  // 암호 블록: 사슬 고리에 물린 자물쇠
  function cipher() {
    var S = new Sheet('cipher', 96, 0.28, [255, 184, 110], 1.5, 0.8);
    function draw(b, f, i, n) {
      var pu = wave(i, n); chain(b, -42, 0, -24, 0, 9, P.pale, 0); chain(b, 24, 0, 42, 0, 9, P.pale, 0);
      tube(b, [-13, -8, -13, -18].concat(arcPts(13, -PI, 0, 0, -20)).concat([13, -8]), 8, [150, 162, 188]);
      plate(b, rect(-30, -14, 60, 45, 8), 5, P.wine); plate(b, rect(-22, -8, 44, 33, 5), 4, P.gold);
      [-26, 26].forEach(function (x, j) { slot(b, rect(x - 1.6, -4, 3.2, 8, 0.5), P.magenta, (i + j) % 2 ? 1 : 0.3); slot(b, rect(x - 1.6, 12, 3.2, 8, 0.5), P.magenta, (i + j) % 2 ? 0.3 : 1); });
      keyhole(b, 0, 6, 9, P.magenta, 0.4 + 0.6 * pu);
    }
    var base = S.base(draw, 0, 4); return S.anim('idle', 4, 6, true, draw).hit(base, P.magenta).done();
  }

  // ── 아군 ──────────────────────────────────────────────
  // 코어: 고정 외곽 장갑 → 도는 톱니 고리 → 거꾸로 도는 빛 고리 → 시안 결정
  function core() {
    var S = new Sheet('core', 256, 0.37, [128, 214, 236], 2, 0.94);
    function body(b, f, i, n, crit) {
      var q = i / n, pu = wave(i, n), A = crit ? mix(P.red, P.orange, pu * 0.6) : P.cyan, B = crit ? P.red : P.amber, j, r = rng(9);
      layer(b, 'core', function (b) {
        for (var j = 0; j < 8; j++) at(b, 0, 0, j * PI / 4, function (c) {
          if (j & 1) plate(c, [78, -21, 98, -24, 108, -12, 108, 12, 98, 24, 78, 21], 5, P.steel);
          else { plate(c, [76, -25, 100, -29, 119, -17, 119, 17, 100, 29, 76, 25], 6, P.steel); plate(c, [88, -13, 113, -10, 113, 10, 88, 13], 4, P.dark); screw(c, 92, -20, 2.4); screw(c, 92, 20, 2.4); }
        });
        plate(b, ngon(93, 32), 7, P.dark); b.beginPath(); b.arc(0, 0, 80, 0, TAU); b.fillStyle = '#070b16'; b.fill();
      });
      for (j = 0; j < 8; j++) at(b, 0, 0, j * PI / 4, function (c) {
        if (j & 1) slot(c, rect(97, -9, 5, 18, 1.5), A, crit ? 0.25 + 0.75 * ((i + j) & 1) : 0.9);
        else slot(c, rect(98, -6, 11, 12, 2), B, crit ? 0.3 + 0.7 * ((i + j / 2) & 1) : 0.75 + 0.25 * pu);
      });
      for (j = 0; j < 12; j++) { if (crit && (j === 4 || j === 9)) continue; at(b, 0, 0, crit ? j * PI / 6 + sin(i * 2.6) * 0.03 : (j + q * 2) * PI / 6, function (c) { plate(c, sector(61, 78, -0.215, 0.215, 4), 3.6, j % 2 ? P.steel : mix(P.steel, P.pale, 0.3), { sh: 2 }); if (j % 2 === 0) slot(c, rect(66, -5, 5, 10, 1), A, 0.9); else groove(c, [66, -6, 66, 6], 1.5); }); }
      glowLine(b, arcPts(56, 0, TAU), 2.6, A, crit ? 0.4 + 0.5 * pu : 0.9);
      for (j = 0; j < 6; j++) at(b, 0, 0, (j - q * (crit ? 2 : 1)) * PI / 3, function (c) { plate(c, sector(38, 51, -0.36, 0.36, 5), 3, P.dark, { sh: 2 }); glowLine(c, arcPts(44.5, -0.2, 0.2), 2.2, crit && j % 2 ? P.amber : A, 0.95); });
      b.beginPath(); b.arc(0, 0, 36, 0, TAU); var g = b.createRadialGradient(0, 0, 4, 0, 0, 36); g.addColorStop(0, css(shade(A, 0.2))); g.addColorStop(1, css(shade(A, -0.86))); b.fillStyle = g; b.fill(); b.lineWidth = 2; b.strokeStyle = '#8ea1c2'; b.stroke();
      // 결정: 면마다 밝기가 다르다
      var R = 25 + pu * 1.6, H = ngon(R, 6, PI / 6), h = ngon(R * 0.5, 6, PI / 6), tone = [-0.28, -0.42, -0.18, 0.28, 0.5, 0.12];
      for (j = 0; j < 6; j++) { var u = j * 2, v = (u + 2) % 12; path(b, [H[u], H[u + 1], H[v], H[v + 1], h[v], h[v + 1], h[u], h[u + 1]]); b.fillStyle = css(shade(A, tone[j])); b.fill(); b.lineWidth = 0.9; b.strokeStyle = css(mix(A, P.white, 0.6), 0.8); b.stroke(); }
      path(b, h); b.fillStyle = css(mix(A, P.white, 0.55 + 0.3 * pu)); b.fill(); orb(b, 0, 0, 34, A, 0.35 + 0.3 * pu, true);
      if (crit) { crack(b, 20, -30, -0.9, 74, r, P.red, 2.6); crack(b, -26, 18, 2.6, 78, r, P.orange, 2.6); crack(b, 10, 34, 1.2, 62, r, P.red, 2.2); crack(b, -18, -20, -2.2, 50, r, P.orange, 2); }
    }
    function idle(b, f, i, n) { body(b, f, i, n, false); }
    function crit(b, f, i, n) { body(b, f, i, n, true); if (i % 3 === 1) { var o = f.over(), r = rng(i * 5 + 2); for (var j = 0; j < 4; j++) { var a = r() * TAU, d = 58 + r() * 34, x = cos(a) * d, y = sin(a) * d; glowLine(o, [x, y, x + r() * 12 - 6, y + r() * 12 - 6, x + r() * 22 - 11, y + r() * 22 - 11], 1.7, P.amber, 1); } } }
    var base = S.base(idle, 0, 8);
    return S.anim('idle', 8, 10, true, idle).hit(base, P.red).anim('critical', 8, 12, true, crit, [255, 128, 112]).done();
  }

  function turret() {
    var S = new Sheet('turret', 128, 0.25, [138, 216, 236], 1.6, 0.96);
    function body(b, f, i, n, rec, hot) {
      plate(b, ngon(29, 8, PI / 8, 0, -10, 0), 5, P.dark); for (var j = 0; j < 4; j++) { var a = PI / 4 + j * PI / 2; at(b, -10, 0, a, function (c) { plate(c, [18, -7, 30, -7, 34, 0, 30, 7, 18, 7], 3, P.steel, { sh: 1 }); screw(c, 27, 0, 2.1); }); }
      glowLine(b, arcPts(23, 0, TAU, -10, 0), 1.8, P.cyan, 0.6 + 0.4 * wave(i, n));
      at(b, -rec, 0, 0, function (c) {
        tube(c, [0, 0, 48, 0], 12, P.steel); plate(c, rect(10, -8.5, 11, 17, 3), 3, P.dark); plate(c, rect(43, -8.5, 13, 17, 2.5), 3, [138, 154, 182]); c.fillStyle = '#080c16'; c.fillRect(47, -7, 1.8, 14); c.fillRect(51, -7, 1.8, 14);
        for (var j = 0; j < 3; j++) slot(c, rect(24 + j * 6, -2.5, 3.4, 5, 0.4), hot ? P.amber : P.cyan, hot || (i % 4 === j ? 1 : 0.35));
      });
      plate(b, sym([-36, -12, -29, -19, -6, -19, 9, -11, 11, 0]), 5, P.steel); plate(b, sym([-28, -7, -22, -11.5, -8, -11, 0, 0]), 3.4, P.dark);
      both(b, function (c) { slot(c, [-23, -16.5, -7, -16.5, -1, -13.5, -23, -13.5], P.amber, 0.85); }); vent(b, -34, -6, 6, 12, 3, P.cyan, 0.4); lens(b, -12, 0, 5.6, P.cyan, 0.75 + 0.25 * wave(i, n));
    }
    function idle(b, f, i, n) { body(b, f, i, n, 0, 0); }
    function fire(b, f, i, n) { body(b, f, 0, 4, [10, 8, 4, 1.5, 0][i], [1, 0.8, 0.5, 0.2, 0.01][i]); if (i < 2) { var o = f.over(); path(o, i ? [47, -4, 56, 0, 47, 4] : [44, -9, 50, -4, 59, 0, 50, 4, 44, 9]); o.fillStyle = css(mix(P.cyan, P.white, 0.7), i ? 0.6 : 0.95); o.fill(); orb(o, 48, 0, i ? 7 : 11, P.cyan, i ? 0.6 : 1, true); } }
    return S.anim('idle', 4, 6, true, idle).anim('fire', 5, 24, false, fire).done();
  }

  function rotor(c, x, y, r, a, col) {
    at(c, x, y, 0, function (c) {
      c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = 'rgba(10,16,30,0.82)'; c.fill();
      for (var j = 0; j < 3; j++) { var q = a + j * TAU / 3; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r - 1.5, q - 0.75, q); c.closePath(); c.fillStyle = css(mix(col, P.white, 0.3), 0.26); c.fill(); c.lineWidth = 3; c.lineCap = 'round'; c.strokeStyle = '#c9d6e8'; c.beginPath(); c.moveTo(cos(q) * 3, sin(q) * 3); c.lineTo(cos(q) * (r - 3), sin(q) * (r - 3)); c.stroke(); }
    });
    tube(c, arcPts(r, 0, TAU, x, y), 3.6, P.steel); screw(c, x, y, 3);
  }
  function proxyDrone() {
    var S = new Sheet('proxy_drone', 128, 0.36, [138, 216, 236], 1.6);
    function body(b, f, i, n, rec, hot, spin) {
      both(b, function (c, s) { tube(c, [-4, 4, -27, 29], 7, P.steel); tube(c, [6, 4, 23, 29], 7, P.steel); rotor(c, -28, 32, 19, spin * s, P.cyan); rotor(c, 22, 32, 19, -spin * s + 0.6, P.cyan); });
      at(b, -rec, 0, 0, function (c) { tube(c, [14, 0, 46, 0], 8, P.steel); plate(c, rect(40, -6.5, 13, 13, 2.5), 2.6, [138, 154, 182]); c.fillStyle = '#080c16'; c.fillRect(44, -5, 1.6, 10); c.fillRect(48, -5, 1.6, 10); slot(c, rect(26, -2, 10, 4, 1), hot ? P.amber : P.cyan, 0.5 + hot * 0.5); });
      plate(b, sym([-34, -8, -26, -15, 12, -16, 26, -7]), 4.6, P.steel); plate(b, sym([-24, -6, -18, -10, 2, -10, 10, 0]), 3, [22, 116, 140]); both(b, function (c) { slot(c, rect(-28, -11.5, 10, 3, 0.8), P.amber, 0.5 + 0.5 * wave(i, n)); }); lens(b, 13, 0, 5.4, P.cyan, 1);
    }
    function idle(b, f, i, n) { body(b, f, i, n, 0, 0, i / n * TAU / 3); }
    function fire(b, f, i, n) { body(b, f, 0, 4, [8, 6, 3, 1, 0][i], [1, 0.8, 0.4, 0.2, 0][i], i / n * TAU / 3); if (i < 2) orb(f.over(), 48, 0, i ? 7 : 11, P.cyan, i ? 0.6 : 1, true); }
    return S.anim('idle', 4, 16, true, idle).anim('fire', 5, 24, false, fire).done();
  }
  function backupBot() {
    var S = new Sheet('backup_bot', 96, 0.30, [140, 244, 206], 1.6, 0.9);
    function draw(b, f, i, n) {
      var k = i / n * TAU, pu = wave(i, n);
      both(b, function (c, s) {
        at(c, 10, 14, sin(k) * 0.14 * s - 0.1, function (c) { tube(c, [0, 0, 14, 5, 26, -3], 5, P.steel, { cap: 'round' }); plate(c, [23, -8, 31, -7, 27, -2, 31, 1, 24, 3, 20, -2], 1.8, P.pale, { sh: 1 }); });
        plate(c, [-22, 12, 2, 16, 0, 30, -16, 32, -26, 24], 4, P.dark); slot(c, rect(-18, 21, 13, 4, 1), P.green, 0.5 + 0.5 * pu);
      });
      plate(b, rect(-36, -9, 12, 18, 3), 3, P.steel); plate(b, ngon(24, 12, PI / 12), 5, P.ice);
      path(b, [-4, -13, 4, -13, 4, -4, 13, -4, 13, 4, 4, 4, 4, 13, -4, 13, -4, 4, -13, 4, -13, -4, -4, -4].map(function (v) { return v * 1.06; })); b.lineWidth = 3; b.lineJoin = 'round'; b.strokeStyle = 'rgba(4,20,22,0.9)'; b.stroke(); b.fillStyle = css(mix([12, 160, 110], P.green, 0.5 + 0.5 * pu)); b.fill();
      lens(b, 22, 0, 3.6, P.cyan, 1);
    }
    return S.anim('idle', 4, 8, true, draw).done();
  }

  // ── 아이콘 ────────────────────────────────────────────
  var RD = [236, 56, 66], OR = [250, 126, 36], CY = [28, 176, 208], AM = [240, 164, 32], VI = [138, 92, 240], IC = [120, 200, 244], GR = [40, 196, 130];
  function star(n, r0, r1, rot) { var p = []; for (var i = 0; i < n * 2; i++) { var a = (rot || 0) + i * PI / n, r = i & 1 ? r0 : (r1.length ? r1[(i >> 1) % r1.length] : r1); p.push(cos(a) * r, sin(a) * r); } return p; }
  function arrow(x0, x1, w, hw, hl) { return [x0, -w, x1 - hl, -w, x1 - hl, -hw, x1, 0, x1 - hl, hw, x1 - hl, w, x0, w]; }
  var ICON = {
    dual_laser: function (b) { at(b, 0, 0, -PI / 4, function (c) { [-17, 17].forEach(function (y) { glowLine(c, [-6, y, 58, y], 9, RD); plate(c, rect(-56, y - 13, 46, 26, 5), 5, P.steel); plate(c, rect(-18, y - 10, 13, 20, 3), 3.4, RD); slot(c, rect(-48, y - 3.5, 20, 7, 1.5), P.orange, 1); }); plate(c, rect(-58, -10, 16, 20, 4), 4, P.dark); }); },
    chain_emp: function (b) { // 번개 두 줄기가 마디 셋을 잇는다
      var N = [[-42, 26], [-2, -34], [42, 30]];
      [[0, 1], [1, 2]].forEach(function (e) { var p = N[e[0]], q = N[e[1]], l = Math.hypot(q[0] - p[0], q[1] - p[1]); at(b, p[0], p[1], Math.atan2(q[1] - p[1], q[0] - p[0]), function (c) { plate(c, [4, -5, l * 0.56, -16, l * 0.52, -3, l - 4, -4, l - 4, 5, l * 0.42, 17, l * 0.46, 4, 4, 5], 3.2, [255, 214, 70]); }); });
      N.forEach(function (p) { plate(b, ngon(17, 8, PI / 8, 0, p[0], p[1]), 4.4, OR); lens(b, p[0], p[1], 6.8, P.amber, 1); });
    },
    rail_packet: function (b) { [-30, -4, 22].forEach(function (x) { plate(b, [x, -46, x + 13, -40, x + 13, -13, x, -13], 3.4, P.steel); plate(b, [x, 13, x + 13, 13, x + 13, 40, x, 46], 3.4, P.steel); }); glowLine(b, [-56, 0, 24, 0], 9, RD); plate(b, sym([14, -14, 34, -14, 58, 0]), 5, RD); both(b, function (c) { path(c, [-54, 12, -34, 9, -34, 6.5, -54, 8]); c.fillStyle = css(P.orange); c.fill(); }); },
    overload_burst: function (b) { plate(b, star(10, 28, [58, 42], -PI / 2), 5, RD); plate(b, star(8, 17, [38, 28], -PI / 2 + 0.2), 4.5, OR); plate(b, star(6, 10, 20, 0), 3, [255, 226, 130]); orb(b, 0, 0, 18, P.amber, 0.9, true); },
    slow_sandbox: function (b) { for (var i = 0; i < 4; i++) at(b, 0, 0, i * PI / 2, function (c) { plate(c, [-56, -56, -26, -56, -26, -45, -45, -45, -45, -26, -56, -26], 3.6, CY); }); plate(b, rect(-27, -40, 54, 12, 3), 4, P.pale); plate(b, rect(-27, 28, 54, 12, 3), 4, P.pale); plate(b, [-21, -27, 21, -27, 21, -18, 5, 0, 21, 18, 21, 27, -21, 27, -21, 18, -5, 0, -21, -18], 3.5, [18, 58, 84]); path(b, [-13, -16, 13, -16, 0, -2]); b.fillStyle = css(P.cyan); b.fill(); path(b, [-17, 24, 17, 24, 0, 9]); b.fill(); b.fillRect(-1.4, -4, 2.8, 16); },
    reflect_firewall: function (b) { at(b, 26, 0, 0, function (c) { plate(c, rect(-9, -56, 24, 112, 6), 5, CY); for (var y = -36; y < 50; y += 18) groove(c, [-7, y, 13, y], 2.4); }); glowLine(b, [-50, -44, 6, 0], 7, P.red); at(b, 8, 0, PI - 0.67, function (c) { plate(c, arrow(2, 66, 7, 18, 24), 4.4, [130, 236, 250]); }); orb(b, 12, 0, 17, P.white, 0.95); },
    backup_bot: function (b) { [-1, 1].forEach(function (s) { plate(b, [s * 30, -6, s * 48, -12, s * 57, 8, s * 50, 32, s * 40, 32, s * 44, 10, s * 30, 12], 4, P.steel); }); tube(b, [0, -36, 0, -50], 5, P.steel); lens(b, 0, -50, 5.5, P.cyan, 1); plate(b, rect(-36, -36, 72, 74, 15), 7, CY); slot(b, rect(-23, -23, 46, 14, 5), P.cyan, 0.95); plate(b, [-6, -2, 6, -2, 6, 8, 16, 8, 16, 20, 6, 20, 6, 30, -6, 30, -6, 20, -16, 20, -16, 8, -6, 8], 2.8, [240, 250, 255], { sh: 2 }); plate(b, rect(-24, 40, 16, 12, 3), 3, P.dark); plate(b, rect(8, 40, 16, 12, 3), 3, P.dark); },
    knockback_pulse: function (b) { for (var i = 0; i < 4; i++) at(b, 0, 0, i * PI / 2, function (c) { plate(c, [28, -9, 40, -9, 40, -19, 58, 0, 40, 19, 40, 9, 28, 9], 4, CY); }); for (i = 0; i < 4; i++) glowLine(b, arcPts(45, PI / 4 + i * PI / 2 - 0.32, PI / 4 + i * PI / 2 + 0.32), 6, P.cyan); glowLine(b, arcPts(27, 0, TAU), 4, P.cyan); plate(b, ngon(18, 8, PI / 8), 5, P.pale); lens(b, 0, 0, 7.5, P.cyan, 1); },
    gpu_mining: function (b) { plate(b, rect(-56, -34, 94, 56, 6), 5, P.dark); plate(b, rect(-50, 24, 58, 9, 2), 2.5, AM); at(b, -24, -6, 0, function (c) { plate(c, ngon(22, 16), 4, P.steel); c.beginPath(); c.arc(0, 0, 17, 0, TAU); c.fillStyle = '#0a0e1a'; c.fill(); for (var i = 0; i < 6; i++) at(c, 0, 0, i * PI / 3, function (c) { path(c, [4, -2, 15, -8, 16, 1, 5, 3]); c.fillStyle = css(P.pale); c.fill(); }); screw(c, 0, 0, 4.5); }); vent(b, 6, -26, 24, 28, 5, P.amber, 0.9); at(b, 28, 24, 0, function (c) { plate(c, ngon(30, 20), 6, AM); plate(c, ngon(20, 20), 3, [255, 206, 84], { sh: 0 }); plate(c, [0, -13, 11, 0, 0, 13, -11, 0], 4, [200, 112, 12], { sh: 0 }); }); },
    proxy_drone: function (b) { [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s, i) { tube(b, [s[0] * 8, s[1] * 8, s[0] * 36, s[1] * 35], 10, P.steel); rotor(b, s[0] * 36, s[1] * 35, 19, i * 0.8, P.violet); }); plate(b, ngon(23, 8, PI / 8), 6, VI); lens(b, 0, 0, 10, P.amber, 1); },
    hotfix: function (b) { var g = []; for (var i = 0; i < 9; i++) { var a = i * TAU / 9; [[-0.2, 36], [-0.14, 47], [0.14, 47], [0.2, 36]].forEach(function (q) { g.push(cos(a + q[0]) * q[1] - 8, sin(a + q[0]) * q[1] + 8); }); } plate(b, g, 5, AM); b.beginPath(); b.arc(-8, 8, 20, 0, TAU); b.fillStyle = '#080c16'; b.fill(); at(b, 4, -4, -PI / 4, function (c) { plate(c, [-52, -8, 16, -8, 22, -19, 38, -24, 50, -20, 38, -9, 38, 9, 50, 20, 38, 24, 22, 19, 16, 8, -52, 8, -58, 0], 4.6, P.pale); slot(c, rect(-40, -3, 40, 6, 2), P.violet, 1); }); },
    zero_day: function (b) { plate(b, sym([-22, -14, -11, -26, 11, -26, 22, -14]), 5, P.dark); plate(b, ngon(26, 6, PI / 6), 5, [92, 50, 170]); crack(b, 2, -4, -1.0, 26, rng(4), P.amber, 2.6); crack(b, 0, 0, 2.2, 26, rng(8), P.amber, 2.6); crack(b, 0, 0, 0.6, 20, rng(3), P.amber, 2.2); for (var i = 0; i < 4; i++) at(b, 0, 0, i * PI / 2, function (c) { plate(c, sector(38, 48, 0.2, PI / 2 - 0.2), 3.4, VI); plate(c, [32, -5, 58, -5, 58, 5, 32, 5, 28, 0], 3, [206, 180, 255]); }); },
    rapid_fire: function (b) { [-44, -12, 20].forEach(function (x, i) { plate(b, [x, -40, x + 16, -40, x + 38, 0, x + 16, 40, x, 40, x + 20, 0], 5.5, mix(RD, OR, i * 0.5)); }); },
    firewall: function (b) { plate(b, [0, -58, 48, -42, 48, 6, 34, 36, 0, 58, -34, 36, -48, 6, -48, -42], 6, P.dark); b.save(); path(b, [0, -48, 39, -35, 39, 4, 28, 30, 0, 48, -28, 30, -39, 4, -39, -35]); b.clip(); b.fillStyle = '#06131f'; b.fillRect(-60, -60, 120, 120); for (var r = 0; r < 6; r++) for (var q = -2; q < 3; q++) plate(b, rect(q * 34 + (r & 1 ? -17 : 0), -50 + r * 17, 31, 14, 2), 3, r === 2 || (r === 3 && q === 0) ? [120, 236, 252] : CY, { sh: 0 }); b.restore(); },
    repair: function (b) { plate(b, [-17, -54, 17, -54, 17, -17, 54, -17, 54, 17, 17, 17, 17, 54, -17, 54, -17, 17, -54, 17, -54, -17, -17, -17], 8, GR); at(b, 0, 0, -PI / 4, function (c) { plate(c, [-22, -5, 6, -5, 10, -12, 20, -15, 28, -12, 20, -5, 20, 5, 28, 12, 20, 15, 10, 12, 6, 5, -22, 5, -26, 0], 3, [240, 250, 255]); }); },
    cooling: function (b) { for (var i = 0; i < 6; i++) at(b, 0, 0, i * PI / 3 + PI / 6, function (c) { plate(c, [8, -5, 50, -5, 57, 0, 50, 5, 8, 5], 3, IC, { sh: 2 }); both(c, function (c) { plate(c, [28, 2, 35, 2, 46, 17, 38, 18], 2.4, IC, { sh: 1 }); }); }); plate(b, ngon(17, 6, 0), 5, [224, 246, 255]); orb(b, 0, 0, 12, P.cyan, 0.8, true); }
  };
  var CARDS = ['dual_laser', 'chain_emp', 'rail_packet', 'overload_burst', 'slow_sandbox', 'reflect_firewall', 'backup_bot', 'knockback_pulse', 'gpu_mining', 'proxy_drone', 'hotfix', 'zero_day'];
  var OCS = ['rapid_fire', 'firewall', 'repair', 'cooling'];
  function icons(id, list, rim) {
    var S = new Sheet(id, 128, 0.42, rim, 1.3, 0.93);
    for (var y = 0; y < list.length; y += 4) (function (y) { S.anim('r' + y, min(4, list.length - y), 1, false, function (b, f, i) { ICON[list[y + i]](b); }); })(y);
    return S.done(list.slice());
  }

  PG.Art = {
    // skip: 이미 그림이 있어 그리지 않아도 되는 id 모음({ id: ... })
    sheets: function (skip) {
      grain = makeGrain();
      var o = {}, make = {
        core: core, spam_bot: spamBot, bug_worm: bugWorm, crawler: crawler, ddos_tank: ddosTank, ransom_boss: ransomBoss, turret: turret, proxy_drone: proxyDrone,
        icons_cards: function () { return icons('icons_cards', CARDS, [176, 192, 216]); }, icons_overclock: function () { return icons('icons_overclock', OCS, [176, 192, 216]); },
        cipher: cipher, backup_bot: backupBot
      };
      for (var id in make) if (!skip || !skip[id]) o[id] = make[id]();
      pool = {}; grain = null;
      return o;
    }
  };
})(globalThis.PG = globalThis.PG || {});
