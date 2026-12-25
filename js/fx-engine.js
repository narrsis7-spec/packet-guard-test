/* 이펙트 엔진 — 본체. 게임 규칙도 적도 모른다. 「여기에 이런 것을 그려라」만 받아서, 풀에서 꺼내 움직이고 렌더러에 넘긴다.
   쓰는 법은 docs/changes/20261225-O457-engine.md. 모양 모음(폭발·번개·서리·EMP·보스)은 js/fx-presets.js.
   화면 밖에서도(node) 돈다. 난수는 Math.random만 쓰므로 규칙의 난수와 섞이지 않는다. */
(function (PG) {
  'use strict';
  var TAU = Math.PI * 2, rnd = Math.random;
  function rr(a, b) { return a + (b - a) * Math.random(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function outCubic(t) { t = 1 - t; return 1 - t * t * t; }
  function outExpo(t) { return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t); }

  var SPARK = 0, GLOW = 1, SMOKE = 2, PIXEL = 3, EMBER = 4, PUFF = 5, FLARE = 6, FLAKE = 7, HOOP = 8, JET = 9;
  // 종류마다의 중요도: 0 분위기(연기·부스러기), 1 보통, 2 꼭 보여야 하는 것(섬광·총구). 상한에 닿으면 0부터 버린다
  var STOP_BANK = 0.24, STOP_RATE = 0.2; // 히트스탑으로 멈출 수 있는 초: 모아 둘 수 있는 양과 1초마다 차는 양
  var RANK = [0, 0, 0, 0, 0, 1, 2, 1, 1, 2];
  // 넓게 덮는 종류가 상한 가운데 차지할 수 있는 몫. 더 겹쳐도 보이는 것은 같고 GPU만 쓴다. 넘으면 그 종류의 오래된 것부터 치운다
  var SHARE = []; SHARE[PUFF] = 0.2; SHARE[FLARE] = 0.08;
  // 지킬 자리(적·탄·코어) 위에서 얼마나 옅어지는지(종류마다)
  var HUSH = [0.35, 0.6, 0, 0.3, 0.5, 0, 0.55, 0.3, 0.3, 0.2];
  // 번쩍임 설정. screen: 화면을 덮는 색, big: 화면 크기의 빛·섬광, ring: 화면을 가로지르는 고리, gl: 화면 깨짐·색 번짐, ramp: 큰 빛이 차오르는 시간(초), daz: 겹친 빛을 누르는 세기
  var FLASH = {
    full: { screen: 1, big: 1, ring: 1, gl: 1, ramp: 0, daz: 1.5 },
    low: { screen: 0.3, big: 0.4, ring: 0.7, gl: 0.4, ramp: 0.08, daz: 3 },
    off: { screen: 0, big: 0.10, ring: 0.4, gl: 0, ramp: 0.25, daz: 6 }
  };
  var FLASH_GAP = 0.36; // 화면 전체 번쩍임은 이 간격보다 자주 나오지 않는다(초당 세 번 아래)
  var BIG = 420, BIG_FLARE = 180; // 이보다 큰 빛·섬광은 화면 번쩍임으로 본다
  var CELL = 40, GW = 56, GH = 36; // 지킬 자리 격자

  /* opt.max 파티클 상한(미리 만들어 두는 수), opt.bound { x, y } 불꽃이 튕기는 벽 */
  function Engine(opt) {
    opt = opt || {}; var i, o;
    this.max = opt.max || 5200; this.bound = opt.bound || null;
    this.made = 0;                       // 지금까지 만든 객체 수. 처음에 만든 뒤로는 늘지 않아야 한다
    this.pool = new Array(this.max);
    for (i = 0; i < this.max; i++) this.pool[i] = this._blank();
    this.sink = this._blank();           // 자리가 없어 버린 것. 받는 쪽이 값을 더 적어도 탈이 없다
    this.first = [null, null, null]; this.last = [null, null, null]; this.count = [0, 0, 0]; this.free = null;
    // 잠깐 보이는 것들. 배열은 그대로 두고 안의 객체를 돌려 쓴다
    this.rings = this._bag(90, function () { return { x: 0, y: 0, r0: 0, r1: 0, t: 0, d: 1, th: 1, r: 1, g: 1, b: 1, a: 1, sh: 0, nz: 0, k: 0 }; });
    this.flashes = this._bag(40, function () { return { x: 0, y: 0, rad: 0, t: 0, d: 1, r: 0, g: 0, b: 0, up: 0 }; });
    this.decals = this._bag(70, function () { return { x: 0, y: 0, r: 0, t: 0, d: 14, q: 0, c: null }; });
    this.zaps = this._bag(26, function () { return { x: 0, y: 0, r: 0, t: 0, d: 1, c: null }; });
    this.images = this._bag(24, function () { return { f: null, x: 0, y: 0, q: 0, w: 0, h: 0, t: 0, d: 1, r: 1, g: 1, b: 1, a: 1 }; });
    this.strokes = this._bag(140, function () { return { k: '', x: 0, y: 0, x2: 0, y2: 0, r: 0, r2: 0, w: 0, q: 0, s: 0, step: 0, evo: false, pts: null, c: null, t: 0, d: 1 }; });
    this.ribbons = this._bag(140, function () { return { p: new Float32Array(28), n: 0, i: 0, len: 10, x: 0, y: 0, S: null, live: false, t: 0, d: 0.16, id: 0 }; });
    this.late = this._bag(80, function () { return { t: 0, f: null }; });
    this.guard = new Float32Array(GW * GH); this.cov = new Float32Array(96 * 4); this.cn = 0; this.lum = this.lumT = 0; this.ease = 1;
    this.lite = 1; this.dim = 1; this.hold = false; this.ux = 0; this.uy = -1; // lite: 약한 기기에서 줄이는 비율, dim: 붐빌 때 흐리게, hold: 상한을 줄이지 않음(부하 시험), ux·uy: 화면 위쪽의 월드 방향
    this.calm = false; this.setFlash('full'); // calm: 움직임 줄이기
    this.feel = { shake: 1, stop: 1, hit: 1, aberr: 1, bloom: 1, glitch: 1 }; // 타격감 세기(0이면 끔). hit는 맞은 몸의 번쩍임
    this.camX = 0; this.camY = 0; this.zoom0 = 1;
    this.resetFx();
  }
  var E = Engine.prototype;

  E._blank = function () { this.made++; return { on: false, k: 0, x: 0, y: 0, vx: 0, vy: 0, dr: 0, t: 0, m: 1, s: 1, e: 0, r: 1, g: 1, b: 1, a: 1, q: 0, w: 0, h: 1, l: 0, p: 0, prev: null, next: null }; }; // h: 불의 뜨거움·줄기 세기, l: 잔상 길이, p: 중요도
  // 객체를 돌려 쓰는 배열. cap개를 미리 만들어 둔다
  E._bag = function (cap, make) { var l = [], i; l.cap = cap; l.spare = []; for (i = 0; i <= cap; i++) { l.spare.push(make()); this.made++; } return l; };
  // 하나 꺼낸다. 다 쓰고 있으면 가장 오래된 것을 다시 쓴다
  E._new = function (l) {
    var o, i; if (l.length >= l.cap || !l.spare.length) { o = l[0]; for (i = 1; i < l.length; i++) l[i - 1] = l[i]; l.length--; } else o = l.spare.pop();
    l.push(o); o.t = -this.wait; return o;
  };
  function adv(l, dt) { // 시간이 다 된 것은 되돌리고 차례는 그대로 둔다
    for (var i = 0, n = 0, o; i < l.length; i++) { o = l[i]; o.t += dt; if (o.t >= o.d) l.spare.push(o); else l[n++] = o; }
    l.length = n;
  }
  function drain(l) { while (l.length) l.spare.push(l.pop()); }
  Engine.adv = adv;

  Object.defineProperty(E, 'busy', { get: function () { return clamp((1 - this.dim) / 0.55, 0, 1); } }); // 붐빔 0~1

  E.resetFx = function () {
    var i, o; this.free = null;
    for (i = this.max - 1; i >= 0; i--) { o = this.pool[i]; o.on = false; o.prev = null; o.next = this.free; this.free = o; }
    for (i = 0; i < 3; i++) { this.first[i] = this.last[i] = null; this.count[i] = 0; } this.kinds = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    this.alive = 0; this.dropped = 0; this.wait = 0; this.rank = -1; // wait: 지금 만드는 것이 나타날 때까지 초, rank: 지금 만드는 것의 중요도(-1이면 종류대로)
    [this.rings, this.flashes, this.decals, this.zaps, this.images, this.strokes, this.ribbons, this.late].forEach(drain);
    this.guard.fill(0);
    this.time = 0; this.lastFlash = -9; this.glare = 0; this.heat = 0; this.finale = null; // heat: 연속 처치로 달아오른 정도 0~1
    this.trauma = 0; this.kx = this.ky = this.kvx = this.kvy = 0; this.jx = this.jy = this.jt = 0; this.punch = this.punchV = 0; this.panTo = this.panX = 0; this.panHold = 0;
    this.stop = 0; this.stopCool = 0; this.stopBank = STOP_BANK; this.slowmo = 0; this.slowRate = 1;
    this.flash = [1, 1, 1, 0]; this.aberr = 0; this.glitch = 0; this.pulse = 0; this.pulseCol = null; this.bloomP = 0;
    this.cam = { x: 0, y: this.camY, zoom: this.zoom0, rot: 0 };
  };

  // ───────── 번쩍임 설정 ─────────
  Engine.FLASH = FLASH;
  E.setFlash = function (mode) { this.flashMode = FLASH[mode] ? mode : 'full'; this.fl = FLASH[this.flashMode]; if (this.flash && !this.fl.screen) this.flash[3] = 0; return this.flashMode; };
  E.screenFlash = function (r, g, b, a) {
    a *= this.fl.screen; if (!(a > 0)) return;
    if (a > 0.05) { if (this.time - this.lastFlash < FLASH_GAP) return; this.lastFlash = this.time; }
    if (a > this.flash[3]) { this.flash[0] = r; this.flash[1] = g; this.flash[2] = b; this.flash[3] = a; }
  };
  // 빛 예산: 짧은 사이에 터짐이 겹칠수록 새 빛을 약하게 해, 같은 자리가 자꾸 번쩍이지 않게 한다. 돌려주는 값을 빛 세기에 곱한다
  E.dazzle = function (w) { var k = 1 / (1 + this.glare * this.fl.daz); this.glare = Math.min(4, this.glare + w); return k; };

  // ───────── 타격감: 히트스탑·흔들림·밀림·확대·색 번짐·블룸 ─────────
  // 히트스탑은 20~60ms. 너무 자주 멈춰 답답해지지 않게 쉬는 시간을 둔다(큰 것은 바로 통과). 엔진은 stop에 남은 초만 적고, step을 미루는 것은 부르는 쪽이 한다. 그래서 규칙 결과는 바뀌지 않는다
  E.hitstop = function (ms, force) {
    if (!(this.feel.stop > 0)) return; ms = clamp(ms, 20, 60) / 1000 * Math.min(2, this.feel.stop);
    if (this.stopCool > 0 && !force) return;
    // 큰 것이 잇달아 와도 1초에 0.2초쯤만 멈춘다. 상한이 없으면 게임 시간이 거의 흐르지 않고, 그동안 늙지 않는 이펙트가 쌓여 화면이 느려진다
    var more = Math.min(ms - this.stop, this.stopBank); if (more < (this.stop > 0 ? 0.001 : 0.02)) return; // 20ms보다 짧은 멈춤은 느껴지지 않고 끊겨만 보인다
    this.stop += more; this.stopBank -= more;
    this.stopCool = ms + 0.16;
  };
  E.slow = function (sec, rate) { this.slowmo = sec; this.slowRate = rate; };
  E.shake = function (v) { this.trauma = Math.min(1, this.trauma + v); };              // 사방으로 떨림
  E.jolt = function (a, v) { // a 방향으로만 떨림. 어디서 맞았는지 손에 전한다
    v = Math.min(1, v); if (v < this.jt * 0.6) return; this.jx = Math.cos(a); this.jy = Math.sin(a); this.jt = Math.max(this.jt, v);
  };
  E.kick = function (dx, dy) { this.kvx += dx; this.kvy += dy; };                        // 한 번 밀렸다 돌아옴
  E.zoomPunch = function (v) { this.punchV += v; };
  E.aberrate = function (v) { if (v > this.aberr) this.aberr = v; };
  E.bloomPulse = function (v) { if (v > this.bloomP) this.bloomP = v; };
  // 렌더러의 후처리 값에 옮겨 적는다
  E.post = function (P) {
    var c = this.calm ? 0.35 : 1, f = this.feel, F = this.fl;
    P.bloom = 1 + (this.heat * 0.35 + (this.pulse * 0.15 + this.bloomP * 0.6) * F.big) * f.bloom; P.bloom *= Math.max(0.3, this.ease);
    P.aberr = (this.aberr + Math.max(0, this.heat - 0.4) * 0.3) * c * f.aberr * F.gl; P.glitch = this.glitch * c * f.glitch * F.gl;
    P.flash[0] = this.flash[0]; P.flash[1] = this.flash[1]; P.flash[2] = this.flash[2]; P.flash[3] = this.flash[3];
  };

  // ───────── 파티클 ─────────
  E._unlink = function (o) {
    var p = o.p; if (o.prev) o.prev.next = o.next; else this.first[p] = o.next; if (o.next) o.next.prev = o.prev; else this.last[p] = o.prev;
    o.on = false; o.prev = null; o.next = this.free; this.free = o; this.count[p]--; this.kinds[o.k]--; this.alive--;
  };
  // 지금 쓸 수 있는 수. 약한 기기와 붐비는 화면에서는 줄인다
  E.limit = function () { return this.hold ? this.max : Math.round(this.max * (0.45 + 0.55 * this.lite) * (1 - 0.2 * this.busy)); };
  E.add = function (k, x, y, vx, vy, life, size, end, r, g, b, a, drag) {
    var p = this.rank < 0 ? RANK[k] : this.rank, cap = this.cap || (this.cap = this.limit()), o, q, n = this.alive;
    // 거의 찼으면 분위기용부터 성기게 뿌려 갑자기 끊겨 보이지 않게 한다
    if (p === 0 && !this.hold && n > cap * 0.8 && rnd() < (n / cap - 0.8) * 3.5) { this.dropped++; return this.sink; }
    if (SHARE[k] && this.rank < 0 && !this.hold && this.kinds[k] >= cap * SHARE[k]) {
      for (o = this.first[p], q = 0; o && o.k !== k && q < 40; q++) o = o.next;
      if (o && o.k === k) { this._unlink(o); this.dropped++; n--; } else { this.dropped++; return this.sink; }
    }
    if (n >= cap || !this.free) { // 다 찼으면 저보다 덜 중요하거나 같은 것 가운데 가장 오래된 것을 치운다
      for (q = 0; q <= p && !this.first[q]; q++); if (q > p) { this.dropped++; return this.sink; }
      this._unlink(this.first[q]); this.dropped++;
    }
    o = this.free; this.free = o.next; o.next = null; o.prev = this.last[p]; if (o.prev) o.prev.next = o; else this.first[p] = o; this.last[p] = o; this.count[p]++; this.kinds[k]++; this.alive++;
    o.on = true; o.p = p; o.k = k; o.x = x; o.y = y; o.vx = vx; o.vy = vy; o.t = -this.wait; o.m = life; o.s = size; o.e = end;
    o.r = r; o.g = g; o.b = b; o.a = k === FLARE && size > BIG_FLARE ? a * this.fl.big : a; o.dr = drag; o.q = rnd() * TAU; o.w = rr(-7, 7); o.h = 1; o.l = 0;
    return o;
  };
  // 불꽃. 넷 중 하나는 길게 끌리는 큰 줄기다
  E.sparks = function (x, y, ang, spread, n, sp0, sp1, r, g, b, life) {
    n = Math.ceil(n * this.lite * (1 - 0.45 * this.busy));
    for (var i = 0; i < n; i++) {
      var a = ang + rr(-spread, spread), s = rr(sp0, sp1), l = life * rr(0.5, 1.2), big = i % 4 === 0;
      this.add(SPARK, x, y, Math.cos(a) * s * (big ? 1.35 : 1), Math.sin(a) * s * (big ? 1.35 : 1), big ? l * 1.25 : l, big ? rr(3, 4.4) : rr(1.6, 3), 0, r, g, b, 1, 4.5).l = big ? 0.035 : 0;
    }
  };
  // 불길 덩이 n개: 하얗게 타올라 연기로 식는다. c는 불 색, heat 0이면 연기만
  E.fire = function (x, y, n, rad, sp, life, c, heat, a) {
    n = Math.max(1, Math.round(n * this.lite * (1 - 0.4 * this.busy)));
    for (var i = 0; i < n; i++) {
      var q = rnd() * TAU, s = sp * Math.sqrt(rnd()), k = rr(0.7, 1.25);
      this.add(PUFF, x + Math.cos(q) * rad * 0.35 * (i ? 1 : 0), y + Math.sin(q) * rad * 0.35 * (i ? 1 : 0), Math.cos(q) * s, Math.sin(q) * s, life * rr(0.75, 1.25), rad * k * 0.62, rad * k * 1.35, c[0], c[1], c[2], a == null ? 1 : a, 3).h = heat == null ? 1 : heat;
    }
  };
  E.flare = function (x, y, rad, life, r, g, b, a, cross, rot) { var o = this.add(FLARE, x, y, 0, 0, life, rad, rad * 0.55, r, g, b, a, 0); o.h = cross == null ? 0.5 : cross; o.w = 0; if (rot != null) o.q = rot; return o; };
  E.jet = function (x, y, a, len, wd, life, r, g, b, al) { var o = this.add(JET, x, y, 0, 0, life, len, wd, r, g, b, al, 0); o.q = a; o.w = 0; return o; };
  // 고리 하나를 툭 떨군다(레일·미사일 자취)
  E.hoop = function (x, y, r0, r1, life, th, r, g, b, a) { this.add(HOOP, x, y, 0, 0, life, r0, r1, r, g, b, a, 0).l = th; };
  // t초 뒤에 할 일(게임 시간). 자주 부르는 것은 함수를 만들지 말고 wait를 쓴다
  E.later = function (t, f) { var o = this._new(this.late); o.t = t; o.f = f; };

  // ───────── 고리·빛·자국·방전·잔상·자취 ─────────
  // 충격파 고리. sh를 적으면 화면이 굴절되고 nz를 적으면 거친 에너지 고리가 된다
  E.ring = function (x, y, r0, r1, dur, thick, r, g, b, a) {
    var o = this._new(this.rings); o.x = x; o.y = y; o.r0 = r0; o.r1 = r1; o.d = dur; o.th = thick; o.r = r; o.g = g; o.b = b; o.a = Math.max(r0, r1) > 700 ? a * this.fl.ring : a; o.sh = 0; o.nz = 0; return o;
  };
  E.light = function (x, y, rad, dur, r, g, b) {
    var o = this._new(this.flashes), k = rad > BIG ? this.fl.big : 1; o.x = x; o.y = y; o.rad = rad; o.d = dur; o.r = r * k; o.g = g * k; o.b = b * k; o.up = rad > BIG ? this.fl.ramp : 0; return o;
  };
  E.decal = function (x, y, r, col) { var o = this._new(this.decals); o.x = x; o.y = y; o.r = r; o.d = 14; o.q = rnd(); o.c = col; return o; };
  var BLUE = [0.8, 1.6, 3.2];
  E.zap = function (x, y, r, d, c) { var o = this._new(this.zaps); o.x = x; o.y = y; o.r = r; o.d = d; o.c = c || BLUE; return o; }; // 지직거리는 남은 방전
  // 그림 잔상: 지나간 자리에 한 가지 색으로 남아 사라진다(적 아래층)
  E.image = function (f, x, y, q, w, h, dur, r, g, b, a) { var o = this._new(this.images); o.f = f; o.x = x; o.y = y; o.q = q; o.w = w; o.h = h; o.d = dur; o.r = r; o.g = g; o.b = b; o.a = a; return o; };
  E.stroke = function (k, x, y, d, c) { var o = this._new(this.strokes); o.k = k; o.x = x; o.y = y; o.d = d; o.c = c; o.x2 = o.y2 = o.r = o.r2 = o.w = o.q = o.s = o.step = 0; o.evo = false; o.pts = null; return o; };
  // 궤적 리본. S { r, g, b, w }, len 기억할 점 수(14까지). 날아가는 것마다 하나 받아 매 프레임 feed로 자리를 알리고, 사라지면 cut을 부르거나 부르지 않아도 스스로 사라진다
  E.ribbon = function (S, len, x, y) { var o = this._new(this.ribbons); o.S = S; o.len = Math.min(14, len); o.n = 0; o.i = 0; o.x = x; o.y = y; o.live = true; o.t = 0; o.d = 0.16; o.id = this.ribbonId = (this.ribbonId || 0) + 1; this._point(o, x, y); return o; };
  E._point = function (o, x, y) { o.i = (o.i + 13) % 14; o.p[o.i * 2] = x; o.p[o.i * 2 + 1] = y; if (o.n < o.len) o.n++; };
  E.feed = function (o, x, y) { // 지난 점에서 간 거리를 돌려준다(5보다 덜 갔으면 0)
    var st = Math.abs(o.p[o.i * 2] - x) + Math.abs(o.p[o.i * 2 + 1] - y); o.x = x; o.y = y; o.live = true; o.t = 0; if (st <= 5) return 0; this._point(o, x, y); return st;
  };
  E.cut = function (o) { o.live = false; };

  // ───────── 가독성: 지킬 자리 ─────────
  // 적·적의 탄·코어의 자리를 알려 주면 그 위에 겹치는 빛을 옅게 그린다. 매 프레임 clearGuard 뒤에 다시 적는다
  E.clearGuard = function () { this.guard.fill(0); };
  E.protect = function (x, y, r, w) {
    var x0 = Math.max(0, Math.floor((x - r) / CELL + GW / 2)), x1 = Math.min(GW - 1, Math.floor((x + r) / CELL + GW / 2)), y0 = Math.max(0, Math.floor((y - r) / CELL + GH / 2)), y1 = Math.min(GH - 1, Math.floor((y + r) / CELL + GH / 2)), i, j;
    for (j = y0; j <= y1; j++) for (i = x0; i <= x1; i++) if (this.guard[j * GW + i] < w) this.guard[j * GW + i] = w;
  };
  E.shade = function (x, y) { var i = Math.floor(x / CELL + GW / 2), j = Math.floor(y / CELL + GH / 2); return i < 0 || j < 0 || i >= GW || j >= GH ? 0 : this.guard[j * GW + i]; };

  // 큰 빛이 어디를 얼마나 덮는지 적어 둔다(한 프레임 96개까지). draw 뒤에 cover(x, y)로 물어 많이 덮인 것은 부르는 쪽이 빛 위에 다시 그린다
  // 덮은 넓이와 세기의 합(lumT)이 크면 노출을 낮춘다(ease): 큰 폭발이 겹칠 때 블룸 안개가 적을 가리지 않게
  E._cov = function (x, y, r, v) { if (r < 26 || v < 0.12) return; this.lumT += r * r * v; if (this.cn >= 96) return; var i = this.cn++ * 4, c = this.cov; c[i] = x; c[i + 1] = y; c[i + 2] = r; c[i + 3] = v; };
  E.cover = function (x, y) {
    for (var i = 0, n = this.cn * 4, c = this.cov, v = 0, dx, dy, k; i < n; i += 4) { dx = x - c[i]; dy = y - c[i + 1]; k = 1 - Math.sqrt(dx * dx + dy * dy) / c[i + 2]; if (k > 0) v += c[i + 3] * k; }
    return v > 1 ? 1 : v;
  };

  // ───────── 갱신. gdt=게임 시간, rdt=실제 시간 ─────────
  E.step = function (gdt, rdt) {
    var i, o, k, p, nx, B = this.bound;
    this.time += rdt; this.cap = this.limit(); if (this.stopCool > 0) this.stopCool -= rdt; this.stopBank = Math.min(STOP_BANK, this.stopBank + rdt * STOP_RATE);
    for (i = this.late.length - 1; i >= 0; i--) { o = this.late[i]; if ((o.t -= gdt) <= 0) { k = o.f; o.f = null; this.late.splice(i, 1); this.late.spare.push(o); k(); } }
    for (p = 0; p < 3; p++) for (o = this.first[p]; o; o = nx) {
      nx = o.next; o.t += gdt; if (o.t < 0) continue; if (o.t >= o.m) { this._unlink(o); continue; }
      if (o.dr) { k = Math.exp(-o.dr * gdt); o.vx *= k; o.vy *= k; }
      o.x += o.vx * gdt; o.y += o.vy * gdt; o.q += o.w * gdt;
      if (B && o.k === SPARK) { // 불꽃은 벽에서 튕긴다
        if (o.x > B.x && o.vx > 0 || o.x < -B.x && o.vx < 0) o.vx *= -0.6;
        if (o.y > B.y && o.vy > 0 || o.y < -B.y && o.vy < 0) o.vy *= -0.6;
      }
    }
    for (p = 0; p < 3 && this.alive > this.cap; p++) for (i = 0; i < 200 && this.alive > this.cap && this.first[p]; i++) this._unlink(this.first[p]); // 상한이 낮아졌으면 조금씩 치운다
    adv(this.rings, gdt); adv(this.decals, gdt); adv(this.flashes, gdt); adv(this.zaps, gdt); adv(this.images, gdt); adv(this.strokes, gdt);
    for (i = 0, k = 0; i < this.ribbons.length; i++) { o = this.ribbons[i]; if (!o.live) o.t += gdt; if (o.t >= o.d) { o.id = 0; this.ribbons.spare.push(o); } else { this.ribbons[k++] = o; o.live = false; } } this.ribbons.length = k; // feed가 끊긴 자취는 흐려져 사라진다
    this.glare *= Math.exp(-rdt * 1.6);
    if (this.finale) this.runFinale(gdt);
    this._camera(rdt);
    this.flash[3] = Math.max(0, this.flash[3] - rdt * (this.flash[3] > 0.4 ? 2.2 : 1.1));
    this.aberr = Math.max(0, this.aberr - rdt * 3.4); this.glitch = Math.max(0, this.glitch - rdt * 2.4); this.pulse = Math.max(0, this.pulse - rdt * 1.4); this.bloomP = Math.max(0, this.bloomP - rdt * 2.6);
  };
  // 카메라: trauma²에 비례하는 흔들림 + 방향 떨림 + 밀림 스프링 + 확대 튕김(실제 시간으로 줄어든다)
  E._camera = function (rdt) {
    var h = Math.min(rdt, 1 / 30), t = this.time, m = (this.calm ? 0.25 : 1) * this.feel.shake, T, A, J;
    this.trauma = Math.max(0, this.trauma - rdt * 1.5); this.jt = Math.max(0, this.jt - rdt * 3);
    this.kvx += (-420 * this.kx - 26 * this.kvx) * h; this.kvy += (-420 * this.ky - 26 * this.kvy) * h; this.kx += this.kvx * h; this.ky += this.kvy * h;
    this.punchV += (-300 * this.punch - 20 * this.punchV) * h; this.punch += this.punchV * h;
    T = this.trauma * this.trauma; A = 36 / (1 + this.glare * 0.5) * (this.finale && this.finale.t < 2.4 ? 0.3 : 1); // 밝은 화면을 잘게 떨면 번쩍임이 된다. 빛이 셀 때는 떨림을 줄이고 한 번 크게 밀린다(kvx)
    J = this.jt * this.jt * 22 * Math.sin(t * 96);
    if (this.panHold > 0 && (this.panHold -= rdt) <= 0) this.panTo = 0;
    this.panX += (this.panTo - this.panX) * Math.min(1, rdt * 2.6);
    this.cam.x = this.camX + this.panX + m * (T * A * (Math.sin(t * 71) + Math.sin(t * 113 + 1.7)) * 0.6 + this.kx + J * this.jx);
    this.cam.y = this.camY + m * (T * A * (Math.sin(t * 83 + 4) + Math.sin(t * 127 + 0.4)) * 0.6 + this.ky + J * this.jy);
    this.cam.rot = m * T * 0.022 * Math.sin(t * 61 + 2);
    this.cam.zoom = this.zoom0 * (1 + m * (clamp(this.punch, -0.06, 0.06) + T * 0.014));
  };

  // ───────── 그리기. 아래에서 위로: drawFloor(자국) → drawUnder(연기·불길·잔상, 적 아래) → 적 → draw(빛) → 숫자 ─────────
  E.drawFloor = function (R) {
    for (var i = 0; i < this.decals.length; i++) {
      var d = this.decals[i], k = d.t / d.d, hot = Math.max(0, 1 - d.t / 2.6); if (k < 0) continue;
      R.scorch(d.x, d.y, d.r * 1.5, d.q, hot * hot * 1.6, d.c[0] + 0.5, d.c[1] * 0.8 + 0.2, d.c[2] * 0.7 + 0.05, (1 - k) * 0.85);
    }
  };
  E.drawUnder = function (R) {
    var i, o, k, f, p, dim = this.dim, pd = 0.45 + 0.55 * dim; this.cn = 0; this.lum += (this.lumT / 2e5 - this.lum) * 0.35; this.lumT = 0; this.ease = 1 / (1 + 2.2 * Math.max(0, this.lum - 0.08)); // 2e5: 보통 폭발 하나쯤
    var ez = 0.25 + 0.75 * this.ease; // 불길이 겹칠수록 빛을 낮춰 색이 남게 한다
    for (i = 0; i < this.images.length; i++) { o = this.images[i]; if (o.t < 0) continue; f = 1 - o.t / o.d; R.sprite(1, o.f, o.x, o.y, o.q, o.w, o.h, 1, 1, 1, o.a * f, 1, o.r, o.g, o.b); }
    for (p = 0; p < 3; p++) for (o = this.first[p]; o; o = o.next) {
      if (o.t < 0) continue;
      if (o.k === PUFF) { k = o.t / o.m; R.puff(1, o.x, o.y, o.s + (o.e - o.s) * outCubic(k), k, (o.q * 0.159) % 1, o.r * ez, o.g * ez, o.b * ez, o.a * pd * (o.h < 0.5 ? Math.min(1, k * 6) * (1 - k) : 1 - k * k * k), o.h, 0.030, 0.034, 0.045); if (o.h > 0.3) this._cov(o.x, o.y, (o.s + (o.e - o.s) * k) * 1.5, o.a * pd * (1 - k) * 0.35); }
      else if (o.k === SMOKE) { k = o.t / o.m; R.glow(1, o.x, o.y, o.s + (o.e - o.s) * outCubic(k), o.r, o.g, o.b, o.a * (1 - k) * dim); }
    }
  };
  E.draw = function (R) {
    var i, j, o, k, s, a, f, p, q, m, n, dim = this.dim, K, ez = 0.5 + 0.5 * this.ease;
    for (i = 0; i < this.flashes.length; i++) { o = this.flashes[i]; if (o.t < 0) continue; k = 1 - o.t / o.d; k *= k; if (o.up && o.t < o.up) k *= o.t / o.up; k *= ez; R.light(o.x, o.y, o.rad, o.r * k, o.g * k, o.b * k); this._cov(o.x, o.y, o.rad * 0.7, k * Math.max(o.r, o.g, o.b) * 0.22); }
    for (p = 0; p < 3; p++) for (o = this.first[p]; o; o = o.next) {
      K = o.k; if (o.t < 0 || K === PUFF || K === SMOKE) continue;
      k = o.t / o.m; f = (1 - k) * dim; s = o.s + (o.e - o.s) * k; a = this.shade(o.x, o.y); if (a) f *= 1 - a * HUSH[K];
      if (K === SPARK) { a = 0.03 + 0.03 * f + o.l; R.line(2, o.x, o.y, o.x - o.vx * a, o.y - o.vy * a, s + 0.4, o.r, o.g, o.b, f * o.a, 0); }
      else if (K === PIXEL) R.quad(2, o.x, o.y, o.q, s, s, o.r, o.g, o.b, f * o.a);
      else if (K === EMBER) R.glow(2, o.x, o.y, s, o.r, o.g, o.b, o.a * f);
      else if (K === FLARE) f *= s > 40 ? ez / (1 + 2 * this.cover(o.x, o.y)) : 1, R.flare(2, o.x, o.y, s, o.q, (o.q * 0.159) % 1, o.r, o.g, o.b, o.a * f, o.h), this._cov(o.x, o.y, s, o.a * f * Math.max(o.r, o.g, o.b) * 0.6);
      else if (K === JET) R.jet(2, o.x, o.y, o.q, o.s * (0.75 + 0.25 * f), o.e, o.x * 0.013 + o.t * 3, k, o.r, o.g, o.b, o.a * f);
      else if (K === FLAKE) R.flake(2, o.x, o.y, s, o.q, o.r, o.g, o.b, o.a * Math.min(1, f * 1.8));
      else if (K === HOOP) R.ring(2, o.x, o.y, o.s + (o.e - o.s) * outCubic(k), Math.max(0.8, o.l * f), o.r, o.g, o.b, o.a * f);
      else { s = o.s + (o.e - o.s) * outCubic(k); f *= (1 - k) * (s > 40 ? ez / (1 + 2 * this.cover(o.x, o.y)) : 1); R.glow(2, o.x, o.y, s, o.r, o.g, o.b, o.a * f); this._cov(o.x, o.y, s, o.a * f * Math.max(o.r, o.g, o.b) * 0.5); }
    }
    // 고리. 굴절은 한 번에 여덟까지라 센 것부터 준다
    for (i = 0, n = 0; i < this.rings.length; i++) {
      o = this.rings[i]; o.k = 0; if (o.t < 0) continue; k = outExpo(o.t / o.d); f = 1 - o.t / o.d; s = o.r0 + (o.r1 - o.r0) * k; a = o.a * ez;
      R.ring(2, o.x, o.y, s, Math.max(1, o.th * (o.nz ? f * (0.4 + 0.6 * f) * 1.5 : f * f)), o.r, o.g, o.b, a * f, undefined, undefined, o.nz);
      if (o.th > 9) R.ring(2, o.x, o.y, Math.max(1, s - Math.min(34, o.th * 1.6)), Math.min(64, o.th * 3.2) * f, o.r * 0.13, o.g * 0.13, o.b * 0.13, a * f * 0.7); // 안쪽 여운
      if (o.sh) { o.k = o.sh * f; n++; }
    }
    for (j = 0; j < 8 && n > 0; j++, n--) { m = null; for (i = 0; i < this.rings.length; i++) if (this.rings[i].k > (m ? m.k : 0)) m = this.rings[i]; if (!m) break; R.shock(m.x, m.y, m.r0 + (m.r1 - m.r0) * outExpo(m.t / m.d), 60 + m.th * 2.5, m.k); m.k = 0; }
    for (i = 0; i < this.zaps.length; i++) { o = this.zaps[i]; f = 1 - o.t / o.d; if (o.t < 0 || rnd() > 0.45 + 0.5 * f) continue; for (j = 0; j < 2; j++) { q = rnd() * TAU; m = q + rr(0.7, 1.9); s = o.r * rr(0.5, 1); a = (Math.cos(q) + Math.cos(m)) * s * 0.65 + o.x; k = (Math.sin(q) + Math.sin(m)) * s * 0.65 + o.y; R.line(2, o.x + Math.cos(q) * s, o.y + Math.sin(q) * s, a, k, 2.6, o.c[0], o.c[1], o.c[2], f); R.line(2, a, k, o.x + Math.cos(m) * s, o.y + Math.sin(m) * s, 2.2, o.c[0], o.c[1], o.c[2], f, 0); } }
    for (i = 0; i < this.ribbons.length; i++) this._tail(R, this.ribbons[i]);
    for (i = 0; i < this.strokes.length; i++) { o = this.strokes[i]; if (o.t >= 0 && this.STROKE[o.k]) this.STROKE[o.k].call(this, R, o, 1 - o.t / o.d); }
    if (this.finale) this.drawFinale(R);
  };
  E._tail = function (R, o) {
    var f = (1 - o.t / o.d) * (1 - 0.3 * this.busy), n = o.n, S = o.S, px = o.x, py = o.y, j, q, x, y, f0, f1;
    for (j = 0; j < n; j++) { q = (o.i + j) % 14 * 2; x = o.p[q]; y = o.p[q + 1]; f0 = (1 - j / n) * f; f1 = (1 - (j + 1) / n) * f; R.line(2, px, py, x, y, S.w * (0.25 + 0.75 * f0), S.r * 0.8, S.g * 0.8, S.b * 0.8, 0.75 * f0 * f0, 0.75 * f1 * f1); if (j < 6) R.line(2, px, py, x, y, S.w * 2.4 * f0, S.r * 0.3, S.g * 0.3, S.b * 0.3, 0.35 * f0, 0.35 * f1); px = x; py = y; }
  };
  E.STROKE = {}; // 모양 이름 → 그리는 함수(js/fx-presets.js)
  E.runFinale = E.drawFinale = function () {};

  Engine.K = { SPARK: SPARK, GLOW: GLOW, SMOKE: SMOKE, PIXEL: PIXEL, EMBER: EMBER, PUFF: PUFF, FLARE: FLARE, FLAKE: FLAKE, HOOP: HOOP, JET: JET };
  Engine.rr = rr; Engine.clamp = clamp; Engine.outExpo = outExpo;
  PG.FxEngine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
