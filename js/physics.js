/* 패킷 가드 — 2D 물리엔진. 원 강체, 탄(CCD), 회전하는 호 벽, 이음, 파편. DOM·라이브러리 없음.
 *
 * step(dt)는 dt가 1/120초보다 길면 안에서 나눠 돈다(1/60이면 두 번). px·py·pa는 step을 부르기 전 위치, fx·fy는 step 끝까지 유지된 뒤 0.
 * 반 step의 순서: 힘·감쇠 → 충돌 찾기 → 속도 풀기 → 위치 적분·보정 → onContact → 탄(시간 순서) → 파편 → 죽은 것 정리.
 * 콜백 안에서 넣고 빼도 된다. 뺀 것은 바로 무시되고, 넣은 것은 다음 반 step부터 움직인다.
 *
 * 법선 방향: onHit·onBounce는 맞은 면에서 바깥(탄 쪽), onContact는 a에서 b(또는 벽·호) 쪽.
 */
(function (PG) {
  'use strict';

  var TAU = Math.PI * 2;
  var SUB_HZ = 120;                  // 안쪽 반 step의 잣대
  var VEL_ITER = 8, POS_ITER = 3;
  var MARGIN = 1;                    // 이만큼 가까우면 미리 접촉으로 본다
  var SLOP = 0.25;                   // 남겨 두는 겹침(접촉이 깜빡이지 않게)
  var POS_BETA = 0.25, POS_MAX = 2;  // 한 번에 겹침을 푸는 비율, 한도(px)
  var REST_LO = 30, REST_HI = 90;    // 다가오는 속도가 LO 아래면 반발 0, HI 위면 전부
  var MAX_SPEED = 6000, MAX_SPIN = 40;
  var MAX_EVENTS = 24;               // 탄 하나가 한 step에 겪는 사건 한도
  var ARC_WALL = -2, ARC_NONE = -1;
  var EV_NONE = 0, EV_BODY = 1, EV_WALLX = 2, EV_WALLY = 3, EV_OUT = 4, EV_IN = 5, EV_CAP0 = 6, EV_CAP1 = 7, EV_LIFE = 8, EV_INTERCEPT = 9;

  function num(v, d) { return (typeof v === 'number' && v - v === 0) ? v : d; }
  function mod2pi(a) { a = a % TAU; return a < 0 ? a + TAU : a; }
  function wrapPi(a) { a = mod2pi(a); return a > Math.PI ? a - TAU : a; }

  // 중심이 겹쳤을 때 쓰는 방향. 번호로 정하므로 항상 같다
  var DIRX = new Float64Array(64), DIRY = new Float64Array(64);
  for (var di = 0; di < 64; di++) { DIRX[di] = Math.cos(di * 2.399963229728653); DIRY[di] = Math.sin(di * 2.399963229728653); }
  function dirOf(i, j) { return (i * 7 + j * 13) & 63; }

  function World(o) {
    o = o || {};
    this.wallX = o.wallX > 0 ? o.wallX : Infinity;
    this.wallY = o.wallY > 0 ? o.wallY : Infinity;
    this.cell = o.cell > 0 ? o.cell : 64;
    this.bodies = []; this.shots = []; this.joints = []; this.arcs = [];
    this.onHit = null; this.onBounce = null; this.onShotEnd = null; this.onContact = null; this.onIntercept = null;
    this.time = 0;
    this.stats = { bodies: 0, shots: 0, debris: 0, joints: 0, contacts: 0, pairs: 0 };
    this._lock = false; this._dirty = false; this._first = true; this._narc = 0; this._nbody = 0; this._ncon = 0;
    this._q = new Float64Array(9); this._e = new Float64Array(6); // 함수끼리 숫자를 주고받는 칸
    this._idB = 1; this._idS = 1; this._idJ = 1; this._idA = 1; this._stamp = 0;

    // 격자: 전장보다 조금 넓게. 밖의 것은 가장자리 칸에 넣으므로 어디에 있어도 맞다
    this._gx = Math.min(this.wallX + 256, 4096); this._gy = Math.min(this.wallY + 256, 4096);
    this._gw = Math.max(1, Math.ceil(2 * this._gx / this.cell)); this._gh = Math.max(1, Math.ceil(2 * this._gy / this.cell));
    this._cs = new Int32Array(this._gw * this._gh + 1);
    this._ent = new Int32Array(1024);

    this._hs = 2048; this._hcount = 0; // 지난 접촉 충격량 표(열린 주소)
    this._ha = new Int32Array(2048); this._hb = new Int32Array(2048); this._hn = new Float64Array(2048); this._ht = new Float64Array(2048);
    this._nb = 0; this._growBodies(256);
    this._nc = 0; this._cc = 0; this._growContacts(1024);
    this._ns = 0; this._growShots(128);
    this._initDebris(o.maxDebris == null ? 900 : Math.max(1, o.maxDebris | 0));
  }
  var W = World.prototype;

  // ───────── 작업 배열(모자랄 때만 두 배로)
  W._growBodies = function (n) {
    if (n <= this._nb) return;
    var c = Math.max(256, this._nb); while (c < n) c *= 2;
    this._nb = c;
    this._X = new Float64Array(c); this._Y = new Float64Array(c);
    this._X0 = new Float64Array(c); this._Y0 = new Float64Array(c);
    this._VX = new Float64Array(c); this._VY = new Float64Array(c); this._VA = new Float64Array(c);
    this._IM = new Float64Array(c); this._II = new Float64Array(c); this._R = new Float64Array(c);
    this._ax0 = new Int32Array(c); this._ax1 = new Int32Array(c); this._ay0 = new Int32Array(c); this._ay1 = new Int32Array(c);
  };
  var CF = ['_nx', '_ny', '_sep', '_mn', '_mt', '_tg', '_mu', '_jn', '_jt', '_ra', '_rb', '_at'];
  W._growContacts = function (n) {
    if (n <= this._cc) return;
    var c = Math.max(1024, this._cc); while (c < n) c *= 2;
    var i, old, a;
    for (i = 0; i < CF.length; i++) { old = this[CF[i]]; a = new Float64Array(c); if (old) a.set(old); this[CF[i]] = a; }
    old = this._ca; a = new Int32Array(c); if (old) a.set(old); this._ca = a;
    old = this._cb; a = new Int32Array(c); if (old) a.set(old); this._cb = a;
    old = this._cw; a = new Int32Array(c); if (old) a.set(old); this._cw = a;
    this._cc = c;
  };
  W._growShots = function (n) {
    if (n <= this._ns) return;
    var c = Math.max(128, this._ns); while (c < n) c *= 2;
    this._ns = c;
    this._shotX = new Float64Array(c); this._shotY = new Float64Array(c); this._shotLife = new Float64Array(c);
    this._evT = new Float64Array(c); this._evVx = new Float64Array(c); this._evVy = new Float64Array(c);
    this._evK = new Int32Array(c); this._evI = new Int32Array(c); this._evN = new Int32Array(c); this._act = new Int32Array(c);
  };

  // ───────── 몸
  W.addBody = function (o) {
    var x = num(o.x, 0), y = num(o.y, 0), r = num(o.r, 10), m = num(o.mass, num(o.m, 1)), a = num(o.a, 0);
    if (!(r > 0)) r = 0.01;
    if (!(m > 0)) m = 1;
    var b = {
      id: this._idB++, x: x, y: y, px: x, py: y, a: a, pa: a,
      vx: num(o.vx, 0), vy: num(o.vy, 0), va: num(o.va, 0),
      r: r, m: m, im: o.fixed ? 0 : 1 / m,
      rest: num(o.rest, 0.5), fric: num(o.fric, 0.3), damp: num(o.damp, 0), adamp: num(o.adamp, 1),
      group: o.group == null ? 1 : o.group, mask: o.mask == null ? -1 : o.mask,
      ud: o.ud == null ? null : o.ud, walls: o.walls !== false, fixed: !!o.fixed,
      alive: true, inside: false, fx: 0, fy: 0,
      _sx: x, _sy: y, _stamp: 0
    };
    b.inside = Math.abs(x) <= this.wallX - r && Math.abs(y) <= this.wallY - r;
    this.bodies.push(b);
    return b;
  };
  W.removeBody = function (b) {
    if (!b || !b.alive) return;
    b.alive = false;
    this._dirty = true;
    if (!this._lock) this._compact();
  };

  W.impulse = function (b, ix, iy, atX, atY) {
    if (!b || !b.alive || b.fixed) return;
    if ((ix + iy) - (ix + iy) !== 0) return; // NaN·무한대는 버린다
    b.vx += ix * b.im; b.vy += iy * b.im;
    if (atX != null && atY != null) {
      var dx = atX - b.x, dy = atY - b.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > b.r) { dx *= b.r / d; dy *= b.r / d; }   // 지점이 몸 밖이면 표면으로 당긴다
      var t = (dx * iy - dy * ix) * 2 * b.im / (b.r * b.r);
      if (t - t === 0) { b.va += t; b.va = b.va > MAX_SPIN ? MAX_SPIN : b.va < -MAX_SPIN ? -MAX_SPIN : b.va; }
    }
  };

  // d = 중심 거리. k는 표면까지 거리로 셈하고, 닿은 몸은 적어도 minFalloff
  W.blast = function (x, y, radius, strength, mask, minFalloff) {
    var out = [], list = this.bodies, n = list.length;
    if (mask == null) mask = -1;
    if (minFalloff == null) minFalloff = 0.25;
    for (var i = 0; i < n; i++) {
      var b = list[i];
      if (!b.alive || !(b.group & mask)) continue;
      var dx = b.x - x, dy = b.y - y, d = Math.sqrt(dx * dx + dy * dy), e = d - b.r;
      if (e > radius) continue;
      var k = radius > 0 ? 1 - (e > 0 ? e : 0) / radius : 1;
      if (k < minFalloff) k = minFalloff;
      if (d > 1e-9) { dx /= d; dy /= d; } else { dx = DIRX[b.id & 63]; dy = DIRY[b.id & 63]; }
      this.impulse(b, dx * strength * k, dy * strength * k);
      out.push({ b: b, d: d, k: k });
    }
    this._blastDebris(x, y, radius, strength);
    return out;
  };

  W.query = function (x, y, r, mask, out) {
    out = out || [];
    if (mask == null) mask = -1;
    var list = this.bodies, n = list.length;
    for (var i = 0; i < n; i++) {
      var b = list[i];
      if (!b.alive || !(b.group & mask)) continue;
      var dx = b.x - x, dy = b.y - y, R = r + b.r;
      if (dx * dx + dy * dy <= R * R) out.push(b);
    }
    return out;
  };

  // ───────── 이음. k: 스프링 세기(안 주면 단단하게, 0이면 없음), c: 감쇠, max: 이 길이보다 늘어나지 않음(사슬)
  W.joint = function (o) {
    var j = {
      id: this._idJ++, a: o.a, b: o.b, len: 0, k: 0, c: 0,
      max: o.max == null ? Infinity : o.max, alive: true,
      _nx: 1, _ny: 0, _g: 0, _bias: 0, _m: 0, _j: 0, _lm: 0, _lt: 0, _lj: 0, _ia: 0, _ib: 0
    };
    var dx = o.b.x - o.a.x, dy = o.b.y - o.a.y, im = o.a.im + o.b.im, mr = im > 0 ? 1 / im : 1;
    j.len = num(o.len, Math.sqrt(dx * dx + dy * dy));
    j.k = num(o.k, mr * 2500);
    j.c = num(o.c, 1.4 * Math.sqrt(j.k * mr));
    this.joints.push(j);
    return j;
  };
  W.removeJoint = function (j) {
    if (!j || !j.alive) return;
    j.alive = false; this._dirty = true;
    if (!this._lock) this._compact();
  };

  // ───────── 호 벽. a0에서 a1까지 시계 방향(+). spin(rad/s)을 주면 엔진이 돌린다
  W.addArc = function (o) {
    var s = {
      id: this._idA++, x: num(o.x, 0), y: num(o.y, 0), r: num(o.r, 100), a0: num(o.a0, 0), a1: num(o.a1, TAU),
      thick: num(o.thick, 8), group: o.group == null ? 1 : o.group, rest: num(o.rest, 0.5), fric: num(o.fric, 0.4),
      spin: num(o.spin, 0), ud: o.ud == null ? null : o.ud, alive: true, w: 0,
      _x: 0, _y: 0, _r: 0, _a: 0, _x2: 0, _y2: 0, _r2: 0, _a2: 0, _tx: 0, _ty: 0, _tr: 0, _mx: 0, _my: 0, _mr: 0, _da: 0, _len: 0, _full: false,
      _t: 0, _iv: 0, _ex0: 0, _ey0: 0, _ex1: 0, _ey1: 0, _dx0: 0, _dy0: 0, _dx1: 0, _dy1: 0
    };
    s._x2 = s.x; s._y2 = s.y; s._r2 = s.r; s._a2 = s.a0;
    this.arcs.push(s);
    return s;
  };
  W.removeArc = function (s) {
    if (!s || !s.alive) return;
    s.alive = false; this._dirty = true;
    if (!this._lock) this._compact();
  };

  // step 시작: 지난 자세(_a 등)에서 밖이 정한 자세까지의 움직임을 n으로 나눈다. w(표면 회전 속도)도 여기서 잰다
  W._aimArcs = function (dt, n) {
    for (var i = 0; i < this.arcs.length; i++) {
      var s = this.arcs[i], len = s.a1 - s.a0;
      if (s.spin) { s.a0 += s.spin * dt; s.a1 += s.spin * dt; }
      s._full = len >= TAU - 1e-9;
      s._len = s._full ? TAU : mod2pi(len);
      var da = wrapPi(s.a0 - s._a2);
      if (da > 0.5 || da < -0.5) { s._a2 = s.a0; da = 0; }       // 순간 이동
      if (Math.abs(s.x - s._x2) + Math.abs(s.y - s._y2) > 100) { s._x2 = s.x; s._y2 = s.y; }
      if (Math.abs(s.r - s._r2) > 100) s._r2 = s.r;
      // 부르는 쪽이 몇 step에 한 번만 돌려도 w는 고르게
      s._t += dt;
      if (s.spin) s.w = s.spin;
      else if (da > 1e-9 || da < -1e-9) { s._iv = Math.min(s._t, 0.05); s.w = da / s._iv; s._t = 0; }
      else if (s._t > s._iv * 1.5) s.w = 0;
      s._tx = s.x; s._ty = s.y; s._tr = s.r;
      s._da = da / n; s._mx = (s.x - s._x2) / n; s._my = (s.y - s._y2) / n; s._mr = (s.r - s._r2) / n;
    }
  };
  // 반 step의 시작 자세(_x _y _r _a)와 끝 자세(_x2 _y2 _r2 _a2), 양 끝의 위치와 이동량
  W._poseArcs = function (last) {
    for (var i = 0; i < this._narc; i++) {
      var s = this.arcs[i], h, x0, y0;
      s._x = s._x2; s._y = s._y2; s._r = s._r2; s._a = s._a2;
      if (last) { s._x2 = s._tx; s._y2 = s._ty; s._r2 = s._tr; s._a2 = s._a + s._da; }
      else { s._x2 += s._mx; s._y2 += s._my; s._r2 += s._mr; s._a2 += s._da; }
      x0 = s._x + Math.cos(s._a) * s._r; y0 = s._y + Math.sin(s._a) * s._r;
      s._ex0 = x0; s._ey0 = y0;
      s._dx0 = s._x2 + Math.cos(s._a2) * s._r2 - x0; s._dy0 = s._y2 + Math.sin(s._a2) * s._r2 - y0;
      h = s._a + s._len; x0 = s._x + Math.cos(h) * s._r; y0 = s._y + Math.sin(h) * s._r;
      s._ex1 = x0; s._ey1 = y0;
      h = s._a2 + s._len;
      s._dx1 = s._x2 + Math.cos(h) * s._r2 - x0; s._dy1 = s._y2 + Math.sin(h) * s._r2 - y0;
    }
  };

  // ───────── 탄
  W.addShot = function (o) {
    var x = num(o.x, 0), y = num(o.y, 0);
    var p = {
      id: this._idS++, x: x, y: y, px: x, py: y, vx: num(o.vx, 0), vy: num(o.vy, 0), r: Math.max(0, num(o.r, 4)),
      mask: o.mask == null ? -1 : o.mask, arcMask: o.arcMask == null ? 0 : o.arcMask,
      pierce: o.pierce == null ? 0 : o.pierce, bounces: o.bounces == null ? 0 : o.bounces,
      life: o.life == null ? Infinity : o.life, alive: true, ud: o.ud == null ? null : o.ud, hitIds: [], _t: 0
    };
    this.shots.push(p);
    return p;
  };
  // 조용히 뺀다(onShotEnd를 부르지 않음)
  W.removeShot = function (p) {
    if (!p || !p.alive) return;
    p.alive = false; this._dirty = true;
    if (!this._lock) this._compact();
  };

  function sweep(list) {
    var n = 0, len = list.length;
    for (var i = 0; i < len; i++) { var o = list[i]; if (o.alive) { if (n !== i) list[n] = o; n++; } }
    if (n !== len) list.length = n;
  }
  W._compact = function () {
    var js = this.joints;
    for (var i = 0; i < js.length; i++) if (!js[i].a.alive || !js[i].b.alive) js[i].alive = false;
    sweep(this.bodies); sweep(js); sweep(this.shots);
    if (!this._lock) sweep(this.arcs);                        // 반 step 사이에는 번호를 지킨다
    this._dirty = false;
  };

  // ───────── 격자(세기 정렬). ax0..ay1에 칸 범위가 들어 있어야 한다
  W._fillGrid = function (n) {
    var cs = this._cs, gw = this._gw, nc = gw * this._gh, x0 = this._ax0, x1 = this._ax1, y0 = this._ay0, y1 = this._ay1;
    var i, x, y, c, total = 0, t;
    cs.fill(0);
    for (i = 0; i < n; i++) {
      for (y = y0[i]; y <= y1[i]; y++) for (x = x0[i], c = y * gw; x <= x1[i]; x++) { cs[c + x]++; total++; }
    }
    if (this._ent.length < total) this._ent = new Int32Array(total * 2);
    // 끝 위치로 바꾼 뒤 뒤에서부터 채우면 칸 안이 번호 순서가 되고 cs는 시작 위치가 된다
    for (i = 0, t = 0; i < nc; i++) { t += cs[i]; cs[i] = t; }
    cs[nc] = t;
    var ent = this._ent;
    for (i = n - 1; i >= 0; i--) {
      for (y = y0[i]; y <= y1[i]; y++) for (x = x0[i], c = y * gw; x <= x1[i]; x++) ent[--cs[c + x]] = i;
    }
  };
  W._cellX = function (x) { var c = Math.floor((x + this._gx) / this.cell); return c < 0 ? 0 : c >= this._gw ? this._gw - 1 : c; };
  W._cellY = function (y) { var c = Math.floor((y + this._gy) / this.cell); return c < 0 ? 0 : c >= this._gh ? this._gh - 1 : c; };

  // 접촉 하나 추가. 숫자는 _q에 [nx, ny(a→b), 틈(음수면 겹침), ra, rb, 반발, 마찰, 닿는 시각(초), dt]로 넘긴다(인자로 주면 매번 메모리를 새로 쓴다)
  W._contact = function (a, b, wall, hits) {
    var k = this._ncon++, q = this._q;
    if (k >= this._cc) this._growContacts(k + 1);
    var IM = this._IM, II = this._II, im = IM[a] + IM[b], nx = q[0], ny = q[1], sep = q[2], ra = q[3], rb = q[4];
    var vn = (this._VX[b] - this._VX[a]) * nx + (this._VY[b] - this._VY[a]) * ny;
    this._ca[k] = a; this._cb[k] = b; this._cw[k] = wall;
    this._nx[k] = nx; this._ny[k] = ny; this._sep[k] = sep;
    this._mn[k] = 1 / im;
    this._mt[k] = 1 / (im + ra * ra * II[a] + rb * rb * II[b]);
    var tg = sep > 0 ? -sep / q[8] : 0, at = 0;
    if (hits && -vn > REST_LO) {
      var w = (-vn - REST_LO) / (REST_HI - REST_LO);
      tg = -vn * q[5] * (w < 1 ? w : 1);
      if (q[7] > 0) at = q[7];
    }
    this._tg[k] = tg; this._at[k] = at; this._mu[k] = q[6]; this._jn[k] = 0; this._jt[k] = 0; this._ra[k] = ra; this._rb[k] = rb;
  };

  // ───────── 몸 풀기
  W._solveBodies = function (dt, last) {
    var list = this.bodies, n = list.length, arcs = this.arcs, i, j, b;
    this._growBodies(n + 1 + n * this._narc);
    this._ncon = 0;
    var q = this._q; q[8] = dt;
    var X = this._X, Y = this._Y, X0 = this._X0, Y0 = this._Y0, VX = this._VX, VY = this._VY, VA = this._VA;
    var IM = this._IM, II = this._II, R = this._R, wx = this.wallX, wy = this.wallY, first = this._first;

    for (i = 0; i < n; i++) {
      b = list[i];
      var chk = b.x + b.y + b.vx + b.vy + b.va + b.a + b.fx + b.fy;
      if (chk - chk !== 0) { // 바깥에서 NaN이 들어왔으면 직전 위치로 되돌리고 멈춘다
        b.x = num(b.x, num(b._sx, 0)); b.y = num(b.y, num(b._sy, 0)); b.a = num(b.a, 0);
        b.vx = b.vy = b.va = b.fx = b.fy = 0;
      }
      if (!(b.r > 0)) b.r = 0.01;
      if (!(b.m > 0)) b.m = 1;
      var im = b.fixed ? 0 : 1 / b.m, r = b.r, vx = b.vx, vy = b.vy, va = b.va;
      b.im = im;
      if (first) { b.px = b.x; b.py = b.y; b.pa = b.a; }
      b._sx = b.x; b._sy = b.y;
      if (im > 0) {
        var dv = 1 / (1 + b.damp * dt);
        vx = (vx + b.fx * im * dt) * dv; vy = (vy + b.fy * im * dt) * dv; va /= 1 + b.adamp * dt;
        var v2 = vx * vx + vy * vy;
        if (v2 > MAX_SPEED * MAX_SPEED) { v2 = MAX_SPEED / Math.sqrt(v2); vx *= v2; vy *= v2; }
        va = va > MAX_SPIN ? MAX_SPIN : va < -MAX_SPIN ? -MAX_SPIN : va;
      }
      X[i] = X0[i] = b.x; Y[i] = Y0[i] = b.y; VX[i] = vx; VY[i] = vy; VA[i] = va;
      IM[i] = im; II[i] = 2 * im / (r * r); R[i] = r;
      var ex = r + MARGIN + Math.abs(vx) * dt, ey = r + MARGIN + Math.abs(vy) * dt;
      this._ax0[i] = this._cellX(b.x - ex); this._ax1[i] = this._cellX(b.x + ex);
      this._ay0[i] = this._cellY(b.y - ey); this._ay1[i] = this._cellY(b.y + ey);
    }
    // n번은 벽(움직이지 않음), 그 뒤는 호와의 접촉마다 하나씩
    X[n] = Y[n] = X0[n] = Y0[n] = VX[n] = VY[n] = VA[n] = IM[n] = II[n] = R[n] = 0;
    var virt = n + 1;

    this._pairs(n, dt);

    // 벽
    for (i = 0; i < n; i++) {
      b = list[i];
      if (!b.walls || IM[i] === 0) continue;
      var lx = wx - R[i], ly = wy - R[i];
      if (!b.inside) {
        if (Math.abs(X[i]) <= lx && Math.abs(Y[i]) <= ly) b.inside = true; else continue;
      }
      var sg = X[i] < 0 ? -1 : 1, sp = lx - X[i] * sg, cl = VX[i] * sg * dt;
      if (sp < MARGIN || sp < cl) { q[0] = sg; q[1] = 0; q[2] = sp; q[3] = R[i]; q[4] = 0; q[5] = b.rest; q[6] = b.fric; q[7] = sp / cl * dt; this._contact(i, n, ARC_WALL, sp <= cl); }
      sg = Y[i] < 0 ? -1 : 1; sp = ly - Y[i] * sg; cl = VY[i] * sg * dt;
      if (sp < MARGIN || sp < cl) { q[0] = 0; q[1] = sg; q[2] = sp; q[3] = R[i]; q[4] = 0; q[5] = b.rest; q[6] = b.fric; q[7] = sp / cl * dt; this._contact(i, n, ARC_WALL, sp <= cl); }
    }

    // 호
    for (j = 0; j < this._narc; j++) {
      var s = arcs[j], hh = s.thick * 0.5, rad = s._r2 > 1e-9 ? s._r2 : 1e-9;
      if (!s.alive) continue;
      var cvx = (s._x2 - s._x) / dt, cvy = (s._y2 - s._y) / dt, crv = (s._r2 - s._r) / dt;
      for (i = 0; i < n; i++) {
        b = list[i];
        if (IM[i] === 0 || !(b.mask & s.group)) continue;
        var qx = X[i] - s._x2, qy = Y[i] - s._y2, qd = Math.sqrt(qx * qx + qy * qy);
        var reach = hh + R[i] + MARGIN + (Math.abs(VX[i]) + Math.abs(VY[i])) * dt;
        if (qd > s._r2 + reach || qd < s._r2 - reach) continue;
        // 호의 가운데 선에서 가장 가까운 점
        var mx, my, rel = 0;
        if (!s._full) rel = mod2pi(Math.atan2(qy, qx) - s._a2);
        if (s._full || rel <= s._len) {
          if (qd > 1e-9) { mx = qx / qd * s._r2; my = qy / qd * s._r2; } else { mx = DIRX[b.id & 63] * s._r2; my = DIRY[b.id & 63] * s._r2; }
        } else {
          var ea = rel - s._len < TAU - rel ? s._a2 + s._len : s._a2;
          mx = Math.cos(ea) * s._r2; my = Math.sin(ea) * s._r2;
        }
        var nx = mx - qx, ny = my - qy, nd = Math.sqrt(nx * nx + ny * ny), sep = nd - hh - R[i];
        if (sep > reach) continue;
        if (nd > 1e-9) { nx /= nd; ny /= nd; } else { nx = qd > 1e-9 ? -qx / qd : 1; ny = qd > 1e-9 ? -qy / qd : 0; }
        // 표면 속도 = 중심 이동 + 회전 + 반지름 변화
        var tx = mx - nx * hh, ty = my - ny * hh;
        VX[virt] = cvx - s.w * ty + crv * mx / rad; VY[virt] = cvy + s.w * tx + crv * my / rad;
        VA[virt] = IM[virt] = II[virt] = R[virt] = 0; X[virt] = Y[virt] = X0[virt] = Y0[virt] = 0;
        cl = ((VX[i] - VX[virt]) * nx + (VY[i] - VY[virt]) * ny) * dt;
        if (sep < MARGIN || sep < cl) {
          q[0] = nx; q[1] = ny; q[2] = sep; q[3] = R[i]; q[4] = 0; q[5] = (b.rest + s.rest) * 0.5; q[6] = Math.sqrt(b.fric * s.fric); q[7] = sep / cl * dt;
          this._contact(i, virt, j, sep <= cl);
          virt++;
        }
      }
    }

    var nj = this._prepJoints(dt);
    this._warmStart();
    this._iterate(nj, dt);
    this._saveImpulses();

    for (i = 0; i < n; i++) { X[i] += VX[i] * dt; Y[i] += VY[i] * dt; }
    // step 중간에 닿아 튕긴 몸: 닿기 전까지는 옛 속도로 갔어야 한다
    for (i = 0; i < this._ncon; i++) {
      var at = this._at[i];
      if (at === 0) continue;
      var ca = this._ca[i], cb = this._cb[i], ix = (this._jn[i] * this._nx[i] - this._jt[i] * this._ny[i]) * at, iy = (this._jn[i] * this._ny[i] + this._jt[i] * this._nx[i]) * at;
      X[ca] += ix * IM[ca]; Y[ca] += iy * IM[ca]; X[cb] -= ix * IM[cb]; Y[cb] -= iy * IM[cb];
    }
    this._fixPositions(nj);

    for (i = 0; i < n; i++) {
      b = list[i];
      b.x = X[i]; b.y = Y[i]; b.vx = VX[i]; b.vy = VY[i]; b.va = VA[i]; b.a += VA[i] * dt;
      if (last) { b.fx = 0; b.fy = 0; }
    }
  };

  W._pairs = function (n, dt) {
    var list = this.bodies, X = this._X, Y = this._Y, VX = this._VX, VY = this._VY, IM = this._IM, R = this._R;
    var ax0 = this._ax0, ay0 = this._ay0, q = this._q, cs, ent, gw = this._gw, nc = gw * this._gh, pairs = 0;
    this._fillGrid(n);
    cs = this._cs; ent = this._ent;
    for (var c = 0; c < nc; c++) {
      var s = cs[c], e = cs[c + 1];
      for (var i = s; i < e - 1; i++) {
        var a = ent[i], xa = X[a], ya = Y[a], ra = R[a];
        for (var j = i + 1; j < e; j++) {
          var b = ent[j];
          // 두 몸이 여러 칸을 같이 써도 한 칸에서만 셈한다
          var hx = ax0[a] > ax0[b] ? ax0[a] : ax0[b], hy = ay0[a] > ay0[b] ? ay0[a] : ay0[b];
          if (hy * gw + hx !== c) continue;
          pairs++;
          var dx = X[b] - xa, dy = Y[b] - ya, rr = ra + R[b], d2 = dx * dx + dy * dy;
          var wx = (VX[b] - VX[a]) * dt, wy = (VY[b] - VY[a]) * dt, near = rr + MARGIN, dw = dx * wx + dy * wy;
          var close = d2 < near * near;
          if (!close && dw >= 0) continue;
          if (IM[a] + IM[b] === 0) continue;
          var A = list[a], B = list[b];
          if (!(A.mask & B.group) || !(B.mask & A.group)) continue;
          var d, nx, ny, sep, hits = false, at = 2;
          if (d2 > rr * rr && dw < 0) { // 이번 step 안에 닿는가
            var cc = d2 - rr * rr, disc = dw * dw - (wx * wx + wy * wy) * cc;
            if (disc >= 0) at = cc / (-dw + Math.sqrt(disc));
          }
          if (at <= 1) { // 닿는 순간의 법선을 쓴다
            nx = (dx + wx * at) / rr; ny = (dy + wy * at) / rr;
            sep = -(wx * nx + wy * ny) * at; if (sep < 0) sep = 0;
            hits = true; q[7] = at * dt;
          } else if (close) {
            d = Math.sqrt(d2);
            if (d > 1e-9) { nx = dx / d; ny = dy / d; } else { d = dirOf(A.id, B.id); nx = DIRX[d]; ny = DIRY[d]; d = 0; }
            sep = d - rr; hits = sep <= 0; q[7] = 0;
          } else continue;
          q[0] = nx; q[1] = ny; q[2] = sep; q[3] = ra; q[4] = R[b]; q[5] = (A.rest + B.rest) * 0.5; q[6] = Math.sqrt(A.fric * B.fric);
          this._contact(a, b, ARC_NONE, hits);
        }
      }
    }
    this.stats.pairs = pairs;
  };

  W._prepJoints = function (dt) {
    var js = this.joints, list = this.bodies, n = js.length, i;
    if (!n) return 0;
    for (i = 0; i < list.length; i++) list[i]._stamp = i; // 여기서만 배열 번호로 쓴다
    for (i = 0; i < n; i++) {
      var j = js[i], a = j.a._stamp, b = j.b._stamp;
      j._ia = a; j._ib = b; j._j = 0; j._lj = 0; j._m = 0; j._lm = 0;
      var im = this._IM[a] + this._IM[b];
      if (im === 0 || a === b) continue;
      var dx = this._X[b] - this._X[a], dy = this._Y[b] - this._Y[a], d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1e-9) { j._nx = dx / d; j._ny = dy / d; } else { var q = dirOf(j.a.id, j.b.id); j._nx = DIRX[q]; j._ny = DIRY[q]; }
      // 암시적 스프링: 세기가 아무리 커도 터지지 않는다
      var k = j.k > 0 ? j.k : 0, c = j.c > 0 ? j.c : 0, g = dt * (c + dt * k);
      if (g > 0) {
        var C = d - j.len, lim = Math.max(100, j.len); C = C > lim ? lim : C < -lim ? -lim : C;
        j._g = 1 / g; j._bias = C * dt * k * j._g; j._m = 1 / (im + j._g);
      }
      if (j.max < Infinity) { j._lm = 1 / im; j._lt = d < j.max ? (j.max - d) / dt : 0; }
    }
    return n;
  };

  // 이어지는 접촉은 지난 반 step의 충격량에서 시작한다. 밀집한 무리가 눌리거나 떨리지 않는다
  function keyB(w, list, b, nx, arcs) { return w === ARC_NONE ? list[b].id : w === ARC_WALL ? (nx !== 0 ? -1 : -2) : -2 - arcs[w].id; }
  W._warmStart = function () {
    var n = this._ncon, list = this.bodies, mask = this._hs - 1, HA = this._ha, HB = this._hb, HN = this._hn, HT = this._ht;
    var VX = this._VX, VY = this._VY, VA = this._VA, IM = this._IM, II = this._II;
    if (!this._hcount) return;
    for (var i = 0; i < n; i++) {
      if (this._tg[i] > 0) continue;
      var a = this._ca[i], b = this._cb[i], nx = this._nx[i], ny = this._ny[i];
      var ka = list[a].id, kb = keyB(this._cw[i], list, b, nx, this.arcs), h = (Math.imul(ka, 73856093) ^ Math.imul(kb, 19349663)) & mask;
      while (HA[h] !== 0 && (HA[h] !== ka || HB[h] !== kb)) h = (h + 1) & mask;
      if (HA[h] === 0) continue;
      var jn = HN[h], jt = HT[h], px = jn * nx - jt * ny, py = jn * ny + jt * nx;
      this._jn[i] = jn; this._jt[i] = jt;
      VX[a] -= px * IM[a]; VY[a] -= py * IM[a]; VX[b] += px * IM[b]; VY[b] += py * IM[b];
      VA[a] -= jt * this._ra[i] * II[a]; VA[b] -= jt * this._rb[i] * II[b];
    }
  };
  W._saveImpulses = function () {
    var n = this._ncon, list = this.bodies, s = this._hs, cnt = 0;
    if (s < n * 3) {
      while (s < n * 3) s *= 2;
      this._hs = s; this._ha = new Int32Array(s); this._hb = new Int32Array(s); this._hn = new Float64Array(s); this._ht = new Float64Array(s);
    } else if (this._hcount) this._ha.fill(0);
    var mask = s - 1, HA = this._ha, HB = this._hb;
    for (var i = 0; i < n; i++) {
      if (!(this._jn[i] > 0) || this._tg[i] > 0) continue;
      var ka = list[this._ca[i]].id, kb = keyB(this._cw[i], list, this._cb[i], this._nx[i], this.arcs), h = (Math.imul(ka, 73856093) ^ Math.imul(kb, 19349663)) & mask;
      while (HA[h] !== 0) h = (h + 1) & mask;
      HA[h] = ka; HB[h] = kb; this._hn[h] = this._jn[i]; this._ht[h] = this._jt[i]; cnt++;
    }
    this._hcount = cnt;
  };

  W._iterate = function (nj, dt) {
    var VX = this._VX, VY = this._VY, VA = this._VA, IM = this._IM, II = this._II;
    var ca = this._ca, cb = this._cb, NX = this._nx, NY = this._ny, MN = this._mn, MT = this._mt, TG = this._tg, MU = this._mu;
    var JN = this._jn, JT = this._jt, RA = this._ra, RB = this._rb, n = this._ncon, js = this.joints;
    if (!n && !nj) return;
    for (var it = 0; it < VEL_ITER; it++) {
      for (var q = 0; q < nj; q++) {
        var j = js[q], ja = j._ia, jb = j._ib, jx = j._nx, jy = j._ny, l, vn, o;
        if (j._m > 0) {
          vn = (VX[jb] - VX[ja]) * jx + (VY[jb] - VY[ja]) * jy;
          l = -j._m * (vn + j._bias + j._g * j._j); j._j += l;
          VX[ja] -= l * jx * IM[ja]; VY[ja] -= l * jy * IM[ja]; VX[jb] += l * jx * IM[jb]; VY[jb] += l * jy * IM[jb];
        }
        if (j._lm > 0) {
          vn = (VX[jb] - VX[ja]) * jx + (VY[jb] - VY[ja]) * jy;
          o = j._lj; l = o - j._lm * (vn - j._lt); if (l > 0) l = 0; j._lj = l; l -= o;
          VX[ja] -= l * jx * IM[ja]; VY[ja] -= l * jy * IM[ja]; VX[jb] += l * jx * IM[jb]; VY[jb] += l * jy * IM[jb];
        }
      }
      // 앞뒤로 번갈아 돌아 순서 때문에 한쪽으로 쏠리지 않게 한다
      for (var z = 0; z < n; z++) {
        var i = (it & 1) ? n - 1 - z : z;
        var a = ca[i], b = cb[i], nx = NX[i], ny = NY[i], ima = IM[a], imb = IM[b];
        var rx = VX[b] - VX[a], ry = VY[b] - VY[a];
        var old = JN[i], jn = old + MN[i] * (TG[i] - (rx * nx + ry * ny));
        if (jn < 0) jn = 0;
        JN[i] = jn; jn -= old;
        var mu = MU[i], px = jn * nx, py = jn * ny;
        if (mu > 0) {
          // 접선 방향 t = (-ny, nx)
          var vt = -rx * ny + ry * nx - VA[b] * RB[i] - VA[a] * RA[i];
          var lim = mu * JN[i], ot = JT[i], jt = ot - MT[i] * vt;
          jt = jt > lim ? lim : jt < -lim ? -lim : jt;
          JT[i] = jt; jt -= ot;
          px -= jt * ny; py += jt * nx;
          VA[a] -= jt * RA[i] * II[a]; VA[b] -= jt * RB[i] * II[b];
        }
        VX[a] -= px * ima; VY[a] -= py * ima; VX[b] += px * imb; VY[b] += py * imb;
      }
    }
  };

  // 겹침은 위치만 옮겨 푼다(속도를 만들지 않아 튀지 않는다)
  W._fixPositions = function (nj) {
    var X = this._X, Y = this._Y, X0 = this._X0, Y0 = this._Y0, IM = this._IM, ca = this._ca, cb = this._cb;
    var NX = this._nx, NY = this._ny, SEP = this._sep, MN = this._mn, n = this._ncon, js = this.joints;
    for (var it = 0; it < POS_ITER; it++) {
      for (var q = 0; q < nj; q++) {
        var j = js[q];
        if (!(j._lm > 0)) continue;
        var ja = j._ia, jb = j._ib, dx = X[jb] - X[ja], dy = Y[jb] - Y[ja], d = Math.sqrt(dx * dx + dy * dy), C = d - j.max;
        if (C <= SLOP || d < 1e-9) continue;
        C = Math.min((C - SLOP) * 0.5, POS_MAX * 2) * j._lm / d;
        X[ja] += dx * C * IM[ja]; Y[ja] += dy * C * IM[ja]; X[jb] -= dx * C * IM[jb]; Y[jb] -= dy * C * IM[jb];
      }
      for (var z = 0; z < n; z++) {
        var i = (it & 1) ? n - 1 - z : z, a = ca[i], b = cb[i], nx = NX[i], ny = NY[i];
        var s = SEP[i] + ((X[b] - X0[b]) - (X[a] - X0[a])) * nx + ((Y[b] - Y0[b]) - (Y[a] - Y0[a])) * ny + SLOP;
        if (s >= 0) continue;
        s = -s * POS_BETA; if (s > POS_MAX) s = POS_MAX;
        s *= MN[i];
        X[a] -= nx * s * IM[a]; Y[a] -= ny * s * IM[a]; X[b] += nx * s * IM[b]; Y[b] += ny * s * IM[b];
      }
    }
  };

  W._reportContacts = function () {
    var f = this.onContact, list = this.bodies, n = this._ncon, cnt = 0;
    for (var i = 0; i < n; i++) {
      var jn = this._jn[i];
      if (jn <= 0 && this._sep[i] > 0) continue;
      cnt++;
      if (!f) continue;
      var a = list[this._ca[i]], w = this._cw[i], b = w === ARC_NONE ? list[this._cb[i]] : null;
      if (!a.alive || (b && !b.alive)) continue;
      var nx = this._nx[i], ny = this._ny[i];
      this.onContact(a, b, a.x + nx * a.r, a.y + ny * a.r, nx, ny, jn, w >= 0 ? this.arcs[w] : null);
    }
    this.stats.contacts = cnt;
  };

  // ───────── 탄: 가장 이른 사건부터 하나씩. 시각은 이번 step을 0~1로 본 값
  W._moveShots = function (dt) {
    var shots = this.shots, n = shots.length, list = this.bodies, nb = this._nbody, i, p, b;
    if (!n) return;
    this._growShots(n);
    this._growBodies(nb + n);
    // 몸이 이번 step에 쓸고 간 자리로 격자를 다시 만든다
    for (i = 0; i < nb; i++) {
      b = list[i];
      b._stamp = 0;
      var x0 = b._sx < b.x ? b._sx : b.x, x1 = b._sx < b.x ? b.x : b._sx, y0 = b._sy < b.y ? b._sy : b.y, y1 = b._sy < b.y ? b.y : b._sy;
      this._ax0[i] = this._cellX(x0 - b.r); this._ax1[i] = this._cellX(x1 + b.r);
      this._ay0[i] = this._cellY(y0 - b.r); this._ay1[i] = this._cellY(y1 + b.r);
    }
    this._stamp = 0;
    // 작은 원거리 탄도 같은 격자에 넣는다. 몸 뒤의 번호는 탄 배열의 위치다.
    for (i = 0; i < n; i++) {
      p = shots[i];
      var j = nb + i;
      if (!p.alive || !p.ud || p.ud.side !== 'foe' || p.ud.kind !== 'ping' || p.r > 9) {
        this._ax0[j] = 1; this._ax1[j] = 0;
        continue;
      }
      this._shotX[i] = p.x; this._shotY[i] = p.y; this._shotLife[i] = p.life;
      var dx = p.vx * dt, dy = p.vy * dt;
      this._ax0[j] = this._cellX(p.x + Math.min(0, dx) - p.r);
      this._ax1[j] = this._cellX(p.x + Math.max(0, dx) + p.r);
      this._ay0[j] = this._cellY(p.y + Math.min(0, dy) - p.r);
      this._ay1[j] = this._cellY(p.y + Math.max(0, dy) + p.r);
      p._stamp = 0;
    }
    this._fillGrid(nb + n);

    var act = this._act, na = 0, evT = this._evT, evK = this._evK;
    for (i = 0; i < n; i++) {
      p = shots[i];
      if (!p.alive) { this._dirty = true; continue; }
      var chk = p.x + p.y + p.vx + p.vy + p.r;
      if (chk - chk !== 0) { this._endShot(p, 'life'); p.x = num(p.x, 0); p.y = num(p.y, 0); p.vx = p.vy = 0; continue; }
      if (this._first) { p.px = p.x; p.py = p.y; }
      p._t = 0; this._evN[i] = 0;
      this._nextEvent(i, p, dt);
      act[na++] = i;
    }
    // 사건 없는 탄은 끝까지 옮기고 뺀다
    var m = 0;
    for (i = 0; i < na; i++) {
      p = shots[act[i]];
      if (evK[act[i]] === EV_NONE) this._finishShot(p, dt); else act[m++] = act[i];
    }
    while (m > 0) {
      var best = 0;
      for (i = 1; i < m; i++) if (evT[act[i]] < evT[act[best]]) best = i;
      var k = act[best], more = false;
      p = shots[k];
      if (p.alive) {
        if (p.vx !== this._evVx[k] || p.vy !== this._evVy[k]) more = true;   // 다른 콜백이 속도를 바꿨다
        else more = this._runEvent(k, p, dt);
        if (more && p.alive) {
          if (++this._evN[k] > MAX_EVENTS) more = false;                     // 틈에 낀 탄은 이번 step에는 멈춰 둔다
          else { this._nextEvent(k, p, dt); if (evK[k] === EV_NONE) { this._finishShot(p, dt); more = false; } }
          if (!more && this._evN[k] > MAX_EVENTS) p.life -= dt;
        } else more = false;
      }
      if (!more) { for (i = best + 1; i < m; i++) act[i - 1] = act[i]; m--; }
    }
  };

  W._finishShot = function (p, dt) {
    var t = (1 - p._t) * dt;
    p.x += p.vx * t; p.y += p.vy * t; p._t = 1; p.life -= dt;
  };
  W._endShot = function (p, why) {
    p.alive = false; this._dirty = true;
    if (this.onShotEnd) this.onShotEnd(p, why);
  };

  // 이 탄의 다음 사건을 찾아 _ev*에 적는다
  W._nextEvent = function (k, p, dt) {
    var t0 = p._t, T = 1 - t0, best = T, kind = EV_NONE, idx = -1, r = p.r, x = p.x, y = p.y, vx = p.vx * dt, vy = p.vy * dt, t, i;
    this._evVx[k] = p.vx; this._evVy[k] = p.vy;
    if (p.life <= dt) { t = p.life / dt - t0; best = t > 0 ? t : 0; kind = EV_LIFE; }

    // 벽
    var lim = this.wallX - r;
    if (vx !== 0) { t = ((vx > 0 ? lim : -lim) - x) / vx; if (t < 0) t = 0; if (t < best || (t === best && kind === EV_NONE)) { best = t; kind = EV_WALLX; } }
    lim = this.wallY - r;
    if (vy !== 0) { t = ((vy > 0 ? lim : -lim) - y) / vy; if (t < 0) t = 0; if (t < best || (t === best && kind === EV_NONE)) { best = t; kind = EV_WALLY; } }

    // 호
    if (p.arcMask) {
      var E = this._e; E[0] = x; E[1] = y; E[2] = vx; E[3] = vy; E[4] = t0;
      for (i = 0; i < this._narc; i++) {
        var s = this.arcs[i];
        if (!s.alive || !(s.group & p.arcMask)) continue;
        E[5] = best;
        var ak = this._arcEvent(s, r);
        if (ak !== EV_NONE) { best = E[5]; kind = ak; idx = i; }
      }
    }

    // 몸
    if (p.mask) {
      var x1 = x + vx * best, y1 = y + vy * best, list = this.bodies, cs = this._cs, ent = this._ent, gw = this._gw;
      var cx0 = this._cellX((x < x1 ? x : x1) - r), cx1 = this._cellX((x < x1 ? x1 : x) + r);
      var cy0 = this._cellY((y < y1 ? y : y1) - r), cy1 = this._cellY((y < y1 ? y1 : y) + r), st = ++this._stamp;
      for (var cy = cy0; cy <= cy1; cy++) {
        for (var q = cs[cy * gw + cx0], qe = cs[cy * gw + cx1 + 1]; q < qe; q++) {
          var bi = ent[q], shot = bi >= this._nbody;
          if (shot && (!p.ud || p.ud.side !== 'ally' || (p.ud.kind !== 'packet' && p.ud.kind !== 'rail'))) continue;
          var b = shot ? this.shots[bi - this._nbody] : list[bi];
          if (b._stamp === st) continue;
          b._stamp = st;
          if (!b.alive || (shot ? b.ud.side !== 'foe' : !(b.group & p.mask))) continue;
          var si = bi - this._nbody;
          var mx = shot ? b.vx * dt : b.x - b._sx, my = shot ? b.vy * dt : b.y - b._sy;
          var dx = x - (shot ? this._shotX[si] : b._sx) - mx * t0;
          var dy = y - (shot ? this._shotY[si] : b._sy) - my * t0, R = b.r + r;
          var c = dx * dx + dy * dy - R * R;
          if (c > 0) {
            var wx = vx - mx, wy = vy - my, bb = dx * wx + dy * wy;
            if (bb >= 0) continue;
            var disc = bb * bb - (wx * wx + wy * wy) * c;
            if (disc < 0) continue;
            t = c / (-bb + Math.sqrt(disc));
          } else t = 0;
          // 같은 시각이면 몸이 벽·호보다 먼저, 몸끼리는 앞 번호가 먼저
          if (t > best || (t === best && kind === EV_BODY && bi > idx)) continue;
          if (shot) {
            if ((kind === EV_BODY && t === best) || this._shotLife[si] <= dt * (t0 + t)) continue;
            best = t; kind = EV_INTERCEPT; idx = si;
            continue;
          }
          if (p.hitIds.length && p.hitIds.indexOf(b.id) >= 0) continue;
          best = t; kind = EV_BODY; idx = bi;
        }
      }
    }
    this._evK[k] = kind; this._evI[k] = idx; this._evT[k] = t0 + best;
  };

  // 호와 닿는 가장 이른 시각. _e = [x, y, vx, vy, t0, 지금까지 가장 이른 시각]. 더 이르면 _e[5]를 바꾸고 종류를 돌려준다
  W._arcEvent = function (s, r) {
    var E = this._e, x = E[0], y = E[1], vx = E[2], vy = E[3], t0 = E[4], best = E[5], kind = EV_NONE;
    var H = s.thick * 0.5 + r, cvx = s._x2 - s._x, cvy = s._y2 - s._y, rd = s._r2 - s._r;
    var qx = x - s._x - cvx * t0, qy = y - s._y - cvy * t0, wx = vx - cvx, wy = vy - cvy, rr = s._r + rd * t0;
    var d2 = qx * qx + qy * qy, dw = qx * wx + qy * wy, w2 = wx * wx + wy * wy, a = w2 - rd * rd, t, b, c, disc, Ro = rr + H, Ri = rr - H;
    // 멀면 바로 끝
    var far = Ro + Math.sqrt(w2) + Math.abs(rd) + H + s._r2 * Math.abs(s._da);
    if (d2 > far * far) return kind;

    // 이미 겹쳐 있고 더 파고드는 중이면 지금 튕긴다
    if (d2 < Ro * Ro && (Ri <= 0 || d2 > Ri * Ri) && inArc(s, qx, qy, t0)) {
      var d = Math.sqrt(d2), vr = d > 1e-9 ? dw / d - rd : 0;
      if (d >= rr ? vr < 0 : vr > 0) { E[5] = 0; return d >= rr ? EV_OUT : EV_IN; }
    }
    // 바깥 면: 밖에서 들어온다
    c = d2 - Ro * Ro; b = dw - Ro * rd;
    if (c >= 0 && (b < 0 || a < 0)) {
      disc = b * b - a * c;
      if (disc >= 0) {
        t = -b + Math.sqrt(disc);
        t = t > 0 ? c / t : Infinity;
        if (t < best && inArc(s, qx + wx * t, qy + wy * t, t0 + t)) { best = t; kind = EV_OUT; }
      }
    }
    // 안쪽 면: 안에서 나간다(틈으로 들어와 같은 step에 닿는 것까지)
    if (Ri > 0 && a > 0) {
      c = d2 - Ri * Ri; b = dw - Ri * rd; disc = b * b - a * c;
      if (disc > 0) {
        t = (-b + Math.sqrt(disc)) / a;
        if (t > -1e-9 && (c <= 1e-9 * Ri * Ri || b < 0)) {
          if (t < 0) t = 0;
          if (t < best && inArc(s, qx + wx * t, qy + wy * t, t0 + t)) { best = t; kind = EV_IN; }
        }
      }
    }
    // 둥근 양 끝
    if (!s._full) for (var i = 0; i < 2; i++) {
      var mx = i ? s._dx1 : s._dx0, my = i ? s._dy1 : s._dy0, dx = x - (i ? s._ex1 : s._ex0) - mx * t0, dy = y - (i ? s._ey1 : s._ey0) - my * t0;
      mx = vx - mx; my = vy - my; b = dx * mx + dy * my;
      if (b >= 0) continue;
      c = dx * dx + dy * dy - H * H; t = 0;
      if (c > 0) {
        disc = b * b - (mx * mx + my * my) * c;
        if (disc < 0) continue;
        t = c / (-b + Math.sqrt(disc));
      }
      if (t < best) { best = t; kind = i ? EV_CAP1 : EV_CAP0; }
    }
    E[5] = best;
    return kind;
  };
  function inArc(s, qx, qy, t) {
    return s._full || mod2pi(Math.atan2(qy, qx) - s._a - s._da * t) <= s._len;
  }

  // 사건 하나 처리. 탄이 계속 가면 true
  W._runEvent = function (k, p, dt) {
    var kind = this._evK[k], t = this._evT[k], b = null, s = null, nx, ny, d;
    if (kind === EV_INTERCEPT) {
      var target = this.shots[this._evI[k]];
      if (!target.alive || target.ud.side !== 'foe') return true;
      this.removeShot(target);
    }
    if (kind === EV_BODY) {
      b = this.bodies[this._evI[k]];
      if (!b.alive || !(b.group & p.mask)) return true;       // 그새 사라졌다. 다시 찾는다
    } else if (kind >= EV_OUT && kind <= EV_CAP1) {
      s = this.arcs[this._evI[k]];
      if (!s.alive || !(s.group & p.arcMask)) return true;
    }
    d = (t - p._t) * dt;
    p.x += p.vx * d; p.y += p.vy * d; p._t = t;

    if (kind === EV_INTERCEPT) {
      if (this.onIntercept) this.onIntercept(p, p.x, p.y);
      if (p.pierce > 0) { p.pierce--; return true; }
      this._endShot(p, 'hit');
      return false;
    }
    if (kind === EV_LIFE) { p.life = 0; this._endShot(p, 'life'); return false; }

    if (b) {
      var bx = b._sx + (b.x - b._sx) * t, by = b._sy + (b.y - b._sy) * t;
      nx = p.x - bx; ny = p.y - by; d = Math.sqrt(nx * nx + ny * ny);
      if (d < 1e-9) { nx = -p.vx; ny = -p.vy; d = Math.sqrt(nx * nx + ny * ny); }
      if (d < 1e-9) { nx = 1; ny = 0; d = 1; }
      nx /= d; ny /= d;
      var ret = this.onHit ? this.onHit(p, b, bx + nx * b.r, by + ny * b.r, nx, ny) : undefined;
      p.hitIds.push(b.id);
      if (!p.alive) { this._dirty = true; return false; }
      if (ret === false) return true;
      if (p.pierce > 0) { p.pierce--; return true; }
      this._endShot(p, 'hit');
      return false;
    }

    if (kind === EV_WALLX || kind === EV_WALLY) {
      nx = kind === EV_WALLX ? (p.vx > 0 ? -1 : 1) : 0; ny = kind === EV_WALLY ? (p.vy > 0 ? -1 : 1) : 0;
      if (!(p.bounces > 0)) { this._endShot(p, 'wall'); return false; }
      p.bounces--;
      if (nx) { p.vx = -p.vx; p.x = -nx * (this.wallX - p.r); } else { p.vy = -p.vy; p.y = -ny * (this.wallY - p.r); }
      if (this.onBounce) this.onBounce(p, p.x - nx * p.r, p.y - ny * p.r, nx, ny, null);
      return true;
    }

    // 호: 표면에 대한 상대 속도를 거울처럼 뒤집는다. 도는 면은 법선 방향으로 움직이지 않아 각도가 그대로다
    var un, raw;
    if (kind === EV_OUT || kind === EV_IN) {
      nx = p.x - s._x - (s._x2 - s._x) * t; ny = p.y - s._y - (s._y2 - s._y) * t; d = Math.sqrt(nx * nx + ny * ny);
      if (d < 1e-9) { nx = 1; ny = 0; d = 1; }
      nx /= d; ny /= d;
      un = (s._x2 - s._x) * nx + (s._y2 - s._y) * ny + (s._r2 - s._r);
      if (kind === EV_IN) { nx = -nx; ny = -ny; un = -un; }
      un = raw = un / dt;
    } else {
      var c0 = kind === EV_CAP0, ex = c0 ? s._dx0 : s._dx1, ey = c0 ? s._dy0 : s._dy1;
      nx = p.x - (c0 ? s._ex0 : s._ex1) - ex * t; ny = p.y - (c0 ? s._ey0 : s._ey1) - ey * t; d = Math.sqrt(nx * nx + ny * ny);
      if (d < 1e-9) { nx = -p.vx; ny = -p.vy; d = Math.sqrt(nx * nx + ny * ny) || 1; }
      nx /= d; ny /= d;
      raw = (ex * nx + ey * ny) / dt;
      // 각을 두 step에 한 번만 바꾸면 raw가 두 배로 보인다. 미는 세기는 고른 w로 셈한다
      var ea = c0 ? s._a2 : s._a2 + s._len;
      un = s._da !== 0 ? ((s._x2 - s._x) * nx + (s._y2 - s._y) * ny) / dt + s.w * s._r2 * (-Math.sin(ea) * nx + Math.cos(ea) * ny) : raw;
    }
    var vn = p.vx * nx + p.vy * ny, out = 2 * un - vn;
    if (out < raw + 1e-3) out = raw + 1e-3;                   // 면이 쫓아와도 다시 파묻히지 않게
    p.vx += (out - vn) * nx; p.vy += (out - vn) * ny;
    if (this.onBounce) this.onBounce(p, p.x - nx * p.r, p.y - ny * p.r, nx, ny, s);
    return true;
  };

  // ───────── 파편: 규칙과 무관한 장식. 처음에 만들어 둔 자리를 돌려쓴다
  W._initDebris = function (max) {
    var items = [];
    for (var i = 0; i < max; i++) {
      items.push({
        alive: false, x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, a: 0, pa: 0, va: 0,
        size: 4, kind: 0, r: 1, g: 1, b: 1, life: 0, maxLife: 1, still: false, _i: i
      });
    }
    this.debris = { items: items, max: max, count: 0, gravity: 1500, rest: 0.45, fric: 0.55, wallRest: 0.6, drag: 0.35, blast: 0.7 };
    // 나온 순서 고리(머리가 가장 오래됨)와 빈자리 더미
    this._dn = new Int32Array(max).fill(-1); this._dp = new Int32Array(max).fill(-1);
    this._dh = -1; this._dt = -1;
    this._df = new Int32Array(max); this._dfn = max;
    for (i = 0; i < max; i++) this._df[i] = max - 1 - i;
  };
  W._freeDebris = function (i) {
    var p = this._dp[i], n = this._dn[i];
    if (p >= 0) this._dn[p] = n; else this._dh = n;
    if (n >= 0) this._dp[n] = p; else this._dt = p;
    this._df[this._dfn++] = i;
    this.debris.items[i].alive = false; this.debris.count--;
  };
  W.spawnDebris = function (o) {
    if (!this._dfn) this._freeDebris(this._dh);
    var i = this._df[--this._dfn], d = this.debris.items[i];
    d.alive = true; d.still = false;
    d.x = d.px = num(o.x, 0); d.y = d.py = num(o.y, 0); d.z = d.pz = Math.max(0, num(o.z, 0));
    d.vx = num(o.vx, 0); d.vy = num(o.vy, 0); d.vz = num(o.vz, 0);
    d.a = d.pa = num(o.a, 0); d.va = num(o.va, 0);
    d.size = num(o.size, 4); d.kind = o.kind == null ? 0 : o.kind;
    d.r = num(o.r, 1); d.g = num(o.g, 1); d.b = num(o.b, 1);
    d.life = d.maxLife = num(o.life, 2);
    this._dp[i] = this._dt; this._dn[i] = -1;
    if (this._dt >= 0) this._dn[this._dt] = i; else this._dh = i;
    this._dt = i;
    this.debris.count++;
    return d;
  };
  W._blastDebris = function (x, y, radius, strength) {
    var D = this.debris, it = D.items;
    if (!D.count || !(radius > 0) || !D.blast) return;
    for (var i = this._dh; i >= 0; i = this._dn[i]) {
      var d = it[i], dx = d.x - x, dy = d.y - y, q = Math.sqrt(dx * dx + dy * dy);
      if (q >= radius || q < 1e-9) continue;
      var k = (1 - q / radius) * strength * D.blast;
      d.vx += dx / q * k; d.vy += dy / q * k; d.vz += Math.abs(k) * 0.5; d.va += (i & 1 ? 1 : -1) * k * 0.02;
      d.still = false;
    }
  };
  W._stepDebris = function (dt) {
    var D = this.debris, it = D.items, g = D.gravity, wx = this.wallX, wy = this.wallY, first = this._first;
    var drag = 1 / (1 + D.drag * dt), hit = 1 - D.fric * 0.5, slow = D.fric * g * dt, spin = 1 / (1 + 8 * dt), next;
    for (var i = this._dh; i >= 0; i = next) {
      var d = it[i];
      next = this._dn[i];
      d.life -= dt;
      if (!(d.life > 0)) { this._freeDebris(i); continue; }
      if (first) { d.px = d.x; d.py = d.y; d.pz = d.z; d.pa = d.a; }
      if (d.still) continue;
      var x = d.x, y = d.y, z = d.z, vx = d.vx * drag, vy = d.vy * drag, vz = d.vz, nx, ny;
      if (z > 0 || vz > 0) {
        z += vz * dt - 0.5 * g * dt * dt; vz -= g * dt;
        if (z <= 0) { // 바닥에서 튕기며 미끄러짐과 회전을 잃는다
          vz = -vz * D.rest; vx *= hit; vy *= hit; d.va *= hit;
          if (vz < 40) { vz = 0; z = 0; } else z = -z * D.rest;
        }
      } else { // 바닥에서 미끄러진다: 마찰로 일정하게 느려진다
        z = 0; vz = 0;
        var v = Math.sqrt(vx * vx + vy * vy);
        d.va *= spin;
        if (v <= slow) { vx = vy = 0; if (d.va < 0.05 && d.va > -0.05) { d.va = 0; d.still = true; } }
        else { v = 1 - slow / v; vx *= v; vy *= v; }
      }
      nx = x + vx * dt; ny = y + vy * dt;
      // 안에 있던 것만 벽에서 튕긴다(벽 밖에서 부서진 적의 조각은 그대로 둔다)
      if (nx > wx && x <= wx) { nx = 2 * wx - nx; if (nx < -wx) nx = -wx; vx = -vx * D.wallRest; }
      else if (nx < -wx && x >= -wx) { nx = -2 * wx - nx; if (nx > wx) nx = wx; vx = -vx * D.wallRest; }
      if (ny > wy && y <= wy) { ny = 2 * wy - ny; if (ny < -wy) ny = -wy; vy = -vy * D.wallRest; }
      else if (ny < -wy && y >= -wy) { ny = -2 * wy - ny; if (ny > wy) ny = wy; vy = -vy * D.wallRest; }
      d.x = nx; d.y = ny; d.z = z; d.vx = vx; d.vy = vy; d.vz = vz; d.a += d.va * dt;
    }
  };

  // ───────── 한 step
  W.step = function (dt) {
    if (this._lock || !(dt > 0) || dt === Infinity) return;   // 콜백 안에서 다시 부르면 무시
    var n = Math.max(1, Math.ceil(dt * SUB_HZ - 1e-6)), h = dt / n, st = this.stats;
    this._lock = true;
    try {
      this._aimArcs(dt, n);
      for (var i = 0; i < n; i++) {
        this._first = i === 0;
        if (i && this._dirty) this._compact();
        this._nbody = this.bodies.length;
        if (!i) this._narc = this.arcs.length;
        this._poseArcs(i === n - 1);
        this._solveBodies(h, i === n - 1);
        this._reportContacts();
        this._moveShots(h);
        this._stepDebris(h);
      }
      this.time += dt;
    } finally {
      this._lock = false;
      this._compact();
    }
    st.bodies = this.bodies.length; st.shots = this.shots.length; st.joints = this.joints.length; st.debris = this.debris.count;
  };

  PG.Physics = { World: World };
})(globalThis.PG = globalThis.PG || {});
