/* 패킷 가드 — 3단의 적(시한 폭탄·거울 유령·웜 둥지)과 제로데이 보스, 11~15웨이브의 구성. PG.Sim에 덧붙인다. DOM 없음, 난수는 sim.rand 하나.
   11~15웨이브는 PG.openOrbit()을 불러야 열린다. 행동과 사건은 docs/architecture.md 「스테이지 3」 */
(function (PG) {
  'use strict';

  var P = PG.Sim.prototype, U = PG.Sim.util, G = PG.G, DT = PG.C.DT, TAU = Math.PI * 2, clamp = U.clamp, hyp = U.hyp, turn = U.turn, wrap = U.wrap, E = PG.ENEMIES;

  // ai: 움직임을 맡는 함수(sim.js의 _stepEnemies가 부른다). 나머지 칸의 뜻은 config.js의 PG.ENEMIES와 같다
  // bomb. clock: 벽 안에 들어온 뒤 터지기까지(초), near·hold: 시계가 남았어도 코어에 이만큼 가까워지면 hold초 멈칫했다가 돌진, rush: 남은 시간이 이만큼이면 돌진, speed: 돌진 빠르기, r: 폭발 반경, push: 미는 힘, hurt: 둘레 적이 입는 피해(공격력 배수), early: 미리 부쉈을 때의 피해 배수
  E.logic_bomb = { name: '시한 폭탄', hp: 60, speed: 74, r: 28, mass: 2.6, dmg: 7, gold: 5, armor: 0, rest: 0.6, acc: 460, back: 240, rest2: 1, aim: -60, ai: '_logicBomb',
    bomb: { clock: 9, near: 170, hold: 0.8, rush: 1.3, speed: 560, r: 190, push: 460, hurt: 4, early: 2 } };
  // mirror. arc: 앞쪽 거울의 반각(라디안), hits: 이만큼 되쏘면 과열로 열림, open: 열려 있는 시간, dmg: 되쏜 탄의 피해, speed: 되쏜 탄의 빠르기, spread: 흩어짐, jam: 이보다 짧은 교란에는 꺼지지 않음(EMP의 4초 가운데 앞의 2초만 꺼지고, 번개 구름의 0.5초에는 버틴다), burst·window: window초 안에 한 마리가 되쏘는 최대 탄 수(넘은 탄은 되쏘지 않고 거울만 달군다). burst 0은 한도 없음이고, 어려움부터 PG.DIFFS[].foes가 켠다
  E.mitm_phantom = { name: '거울 유령', hp: 170, speed: 62, r: 36, mass: 5, dmg: 8, gold: 10, armor: 0, rest: 0.6, acc: 420, back: 220, rest2: 1.2, aim: 160, hold: 330, stay: 16, ai: '_mitm',
    mirror: { arc: 1.05, hits: 5, open: 3.2, dmg: 1.1, speed: 340, spread: 0.3, jam: 2, burst: 0, window: 1.5 } };
  // nest. pods: 품은 알의 수, every: 낳는 간격, max: 한 둥지에서 나와 살아 있는 수, windup: 예고, burst: 부서질 때 한꺼번에 나오는 최대 수
  E.worm_hive = { name: '웜 둥지', hp: 420, speed: 36, r: 48, mass: 14, dmg: 12, gold: 16, armor: 2, rest: 0.25, acc: 320, back: 140, rest2: 1.8, aim: 40, hold: 380, stay: 26, ai: '_hive',
    nest: { pods: 12, every: 2.4, max: 8, windup: 0.4, burst: 5 } };
  E.zero_day_boss = { name: '제로데이', hp: 1000000, speed: 46, r: 112, mass: 70, dmg: 9, gold: 420, armor: 2, rest: 0.2, acc: 460, aim: -60, boss: true };
  PG.HURT_SRC.bomb = 'logic_bomb'; PG.HURT_SRC.mirror = 'mitm_phantom'; PG.HURT_SRC.lance = PG.HURT_SRC.mirrorBoss = 'zero_day_boss';

  // 제로데이. 결정 장갑의 틈은 몸의 앞(e.a)과 뒤 둘이고 반각이 gap이다. 틈으로 들어간 피해만 온전하고, 장갑에 맞으면 plate배(레이저와 제로데이 패치는 melt배)
  // spin: 장갑이 도는 빠르기, face: 창과 거울을 쓸 때 앞을 코어로 돌리는 빠르기, follow: 창을 쏜 뒤 그대로 멈춰 있는 시간, bareMul: 핵이 통째로 드러났을 때 받는 피해 배수
  PG.ZERODAY = {
    first: 1.6, windup: 0.65, stealWindup: 1.1, rageAt: 80, rageRamp: 45, gap: 0.42, plate: 0.25, melt: 0.5, face: 6, follow: 0.6, bareMul: 1.5,
    phases: [
      { at: 1,    hold: 430, every: 3.0, spin: 0.55, attacks: ['lance'] },
      { at: 0.66, hold: 420, every: 2.6, spin: 0.6,  attacks: ['steal', 'lance'] },
      { at: 0.33, hold: 390, every: 2.3, spin: 0.8,  attacks: ['flare', 'lance'] }
    ],
    lance: { lines: 3, spread: 0.12, n: 3, gap: 30, speed: 430, dmg: 5 },       // 창 세 줄. 한 줄은 탄 n개
    steal: ['shield', 'mirror', 'bomb'],                                         // 훔쳐 쓰는 차례
    shield: { r: 460, max: 8, amount: 20, self: 0.03, dur: 7 },                  // self: 제 보호막(최대 체력 대비)
    mirror: { arc: 1.05, hits: 10, open: 3, dmg: 0.6, speed: 340, spread: 0.3, on: 6 },
    bomb: { n: 3, clock: 7, v: 300 },
    flareGap: 4                                                                  // 바람이 그친 뒤 다시 부르기까지
  };

  function wrapOf(name, f) { var old = P[name]; P[name] = function () { return f.call(this, old, arguments); }; }
  function waveDmg(s) { return s.waveDef().dmg || 1; }

  // ── 시한 폭탄: 다가오며 시계가 돈다. 다 되어 가면 돌진하고, 닿거나 시간이 다하면 터진다. 교란(EMP·태양풍)되면 시계가 멈춘다 ──
  P._logicBomb = function (e, d, ux, uy, tx, ty, sp, acc, dt) {
    var B = e.def.bomb, was;
    if (e.clock === undefined) e.clock = B.clock;
    if (d - this.core.r - e.b.r < B.near && e.clock > B.rush + B.hold) e.clock = B.rush + B.hold;
    if (e.b.inside && !(e.jam > 0)) {
      was = e.clock; e.clock -= dt;
      if (was > B.rush && e.clock <= B.rush) { e.atkT = 0; this._ev({ t: 'bombRush', x: e.b.x, y: e.b.y, a: Math.atan2(uy, ux), id: e.id, left: e.clock }); }
      else if (e.clock > 0 && Math.ceil(was) !== Math.ceil(e.clock) && e.clock < 4) this._ev({ t: 'bombTick', x: e.b.x, y: e.b.y, id: e.id, left: e.clock });
      if (e.clock <= 0) { this._detonate(e); return; }
    }
    if (e.clock <= B.rush && !(e.jam > 0)) { this._steer(e, ux * B.speed, uy * B.speed, 4200); e.a = turn(e.a, Math.atan2(uy, ux), 12 * DT); return; }
    if (e.clock <= B.rush + B.hold) sp *= -0.25; // 돌진 앞의 멈칫
    this._go(e, ux, uy, 0.3 * e.side, sp, acc);
  };
  // 스스로 터짐: 코어가 가까울수록 아프다. 막지 못한 것이므로 골드는 없다
  P._detonate = function (e) {
    var B = e.def.bomb, b = e.b, d = hyp(b.x, b.y) || 1, k = 1 - Math.max(0, d - this.core.r - b.r) / B.r;
    if (e.dead) return;
    e.spent = true; e.def = Object.assign({}, e.def, { gold: 0 });
    if (k > 0) this._coreHit(e.dmg * (0.4 + 0.6 * k), b.x / d * this.core.r, b.y / d * this.core.r, 'bomb');
    this._boom(e, 1);
    e.hp = 0; e.dead = true; e.crit = false; this._dead.push(e);
  };
  P._boom = function (e, mul) {
    var B = e.def.bomb;
    this._blasts.push({ x: e.b.x, y: e.b.y, r: B.r, dmg: this.damage() * B.hurt * mul, push: B.push, kind: 'bomb', skip: e });
    this._ev({ t: 'bombBoom', x: e.b.x, y: e.b.y, r: B.r, id: e.id, early: !e.spent });
  };
  wrapOf('_bite', function (old, a) { if (a[0].type === 'logic_bomb') return this._detonate(a[0]); return old.apply(this, a); });

  // ── 거울 유령: 앞쪽 거울로 우리 탄을 코어로 되쏜다. 여러 번 되쏘면 과열로 열린다. 옆과 뒤, 탄이 아닌 무기, 교란에는 약하다 ──
  P._mirrorUp = function (e) { return (e.type === 'mitm_phantom' || e.mirror > 0) && !(e.open > 0) && !(e.jam > (e.type === 'mitm_phantom' && !(this.solar && this.solar.phase === 'blow') ? e.def.mirror.jam : 0)) && !(e.stun > 0) && !(e.frozen > 0) && e.b.inside; };
  P._mirrorHeat = function (e, n) {
    if (e.type !== 'mitm_phantom' || !this._mirrorUp(e)) return;
    e.glare = (e.glare || 0) + n;
    if (e.glare >= e.def.mirror.hits) { e.open = e.def.mirror.open; this._ev({ t: 'mirrorOpen', x: e.b.x, y: e.b.y, id: e.id, dur: e.open }); }
  };
  P._mitm = function (e, d, ux, uy, tx, ty, sp, acc, dt) {
    this._linger(e, d, ux, uy, tx, ty, sp, acc, dt);
    if (e.open > 0 && (e.open -= dt) <= 0) { e.open = 0; e.glare = 0; if (e.mirrorAt) e.mirrorAt.length = 0; this._ev({ t: 'mirrorClose', x: e.b.x, y: e.b.y, id: e.id }); }
  };
  wrapOf('_onHit', function (old, a) {
    var p = a[0], e = a[1].ud, u = p.ud, M, k, at;
    if (u.side !== 'ally' || !e || e.type !== 'mitm_phantom' && !(e.mirror > 0) || e.dead || !this._mirrorUp(e)) return old.apply(this, a);
    M = e.mirror > 0 ? PG.ZERODAY.mirror : e.def.mirror; // 제로데이가 훔친 거울도 같은 규칙이다
    if (a[4] * Math.cos(e.a) + a[5] * Math.sin(e.a) < Math.cos(M.arc)) return old.apply(this, a); // 옆이나 뒤에서 맞았다
    if (e.type === 'mitm_phantom' && u.kind === 'plasma') { p.life = 0; p.pierce = 0; this._ev({ t: 'fizzle', x: a[2], y: a[3] }); this._mirrorHeat(e, 1); return true; }
    if (e.type === 'mitm_phantom' && M.burst > 0 && M.window > 0) {
      at = e.mirrorAt || (e.mirrorAt = []);
      while (at.length && this.time - at[0] >= M.window - 1e-9) at.shift();
      if (at.length >= M.burst) { p.life = 0; p.pierce = 0; this._ev({ t: 'mirrorSoak', x: a[2], y: a[3], id: e.id, n: (e.glare || 0) + 1, max: M.hits }); this._mirrorHeat(e, 1); return true; }
      at.push(this.time);
    }
    k = Math.atan2(-a[3], -a[2]) + (this.rand() - 0.5) * M.spread;
    p.ud = { side: 'foe', kind: e.mirror > 0 ? 'mirrorBoss' : 'mirror', dmg: Math.min(1e200, M.dmg * waveDmg(this)), crit: false };
    p.vx = Math.cos(k) * M.speed; p.vy = Math.sin(k) * M.speed; p.r = 9; p.mask = G.CORE; p.arcMask = G.BARRIER; p.pierce = 0; p.bounces = 0; p.life = 6; p.orb = false;
    if (!e.mirror) e.atkT = 0;
    e.glare = (e.glare || 0) + 1;
    this._ev({ t: 'mirror', x: a[2], y: a[3], a: k, id: e.id, n: e.glare, max: M.hits });
    if (e.glare >= M.hits) { if (e.mirror > 0) { e.mirror = 0; e.bare = M.open; } else e.open = M.open; this._ev({ t: 'mirrorOpen', x: e.b.x, y: e.b.y, id: e.id, dur: M.open }); }
    return false; // 이미 되돌아가는 중이니 맞은 것으로 치지 않는다
  });

  // ── 웜 둥지: 멀리 머물며 품은 알에서 작은 웜을 하나씩 낳는다. 알에는 끝이 있고, 부서지면 남은 알이 몇 개 한꺼번에 깨진다 ──
  P._hatch = function (e, a, v) {
    var b = e.b, q = this._spawn('bug_mini', b.x + Math.cos(a) * (b.r + 6), b.y + Math.sin(a) * (b.r + 6), { vx: b.vx + Math.cos(a) * v, vy: b.vy + Math.sin(a) * v });
    q.nest = e.id; q.recoil = 0.45; q.b.inside = Math.abs(q.b.x) < PG.C.WALL_X - q.b.r && Math.abs(q.b.y) < PG.C.WALL_Y - q.b.r; this.waveTotal++;
    return q;
  };
  P._hive = function (e, d, ux, uy, tx, ty, sp, acc, dt) {
    var N = e.def.nest, i, n = 0, a;
    this._linger(e, d, ux, uy, tx, ty, sp, acc, dt);
    if (e.pods === undefined) { e.pods = N.pods; e.lay = 1; }
    if (!e.b.inside || e.pods <= 0) return;
    if ((e.lay -= dt) > 0) return;
    if (!e.cast) {
      for (i = 0; i < this.enemies.length; i++) if (this.enemies[i].nest === e.id && !this.enemies[i].dead) n++;
      if (n >= N.max || this.enemies.length >= PG.LIMIT) { e.lay = 0.5; return; }
      e.cast = true; e.lay = N.windup; e.atkT = 0; return;
    }
    if (this.enemies.length >= PG.LIMIT) { e.lay = 0.5; return; }
    e.cast = false; e.lay = N.every - N.windup; e.pods--;
    a = wrap(e.a + (N.pods - e.pods) * TAU / 6); // 여섯 알집에서 차례로
    this._hatch(e, a, 260); this._ev({ t: 'hatch', x: e.b.x + Math.cos(a) * e.b.r, y: e.b.y + Math.sin(a) * e.b.r, a: a, id: e.id, left: e.pods });
  };

  wrapOf('_dieFoe', function (old, args) {
    var e = args[0], i, n, a; old.apply(this, args);
    if (this.outroT > 0) return;
    if (e.type === 'logic_bomb' && !e.spent) this._boom(e, e.def.bomb.early); // 미리 부수면 둘레 적이 더 크게 휘말린다
    else if (e.type === 'worm_hive') {
      n = Math.min(e.def.nest.burst, e.pods === undefined ? e.def.nest.pods : e.pods, PG.LIMIT - this.enemies.length);
      for (i = 0; i < n; i++) { a = e.seed + i * TAU / n; this._hatch(e, a, 340); }
      if (n > 0) this._ev({ t: 'hiveBurst', x: e.b.x, y: e.b.y, n: n });
    }
  });

  // ── 제로데이 ───────────────────────────────────────────
  // 국면 0: 도는 장갑의 틈과 창 세 줄. 국면 1: 앞서 나온 적의 능력을 하나씩 훔친다. 국면 2: 태양풍을 부르고, 부는 동안 핵이 통째로 드러난다
  // 상태: e.a 몸의 앞(틈의 방향), e.bare 핵이 통째로 드러난 남은 초, e.isOpen 지금 코어 쪽에서 쏘면 온전히 들어가는지, e.mirror 훔친 거울이 남은 초, e.ward 훔친 보호막이 남은 초, e.what 훔치는(훔친) 것
  var Z = PG.ZERODAY;
  function gapAt(e, a) { return Math.abs(Math.sin(a - e.a)) < Math.sin(Z.gap); } // 앞과 뒤, 두 틈
  P._zeroWind = function (e) { return e.phase === 2 && !!this.solar && this.solar.phase === 'blow'; };
  wrapOf('_spawn', function (old, a) {
    var e = old.apply(this, a), b = e.b, s;
    if (e.type !== 'zero_day_boss') return e;
    s = this.rand() < 0.5 ? -1 : 1; b.x = b.px = s * (PG.C.WALL_X + 230); b.y = b.py = (this.rand() - 0.5) * 300;
    this.boss = e; e.a = Math.atan2(-b.y, -b.x); e.atk = null; e.wind = 0; e.next = Z.first; e.step = 0; e.steals = 0; e.orbit = s; e.bossT = 0; e.rage = 1; e.hold = 0; e.flareT = 0;
    e.bare = 0; e.isOpen = e.isFull = false; e.mirror = 0; e.ward = 0; e.what = '';
    if (this.wave < 15 && PG.DIFFS && PG.DIFFS[this.diff]) e.variant = !!this.waveDef().bossVariant;
    this._ev({ t: 'bossSpawn', x: b.x, y: b.y, type: e.type });
    return e;
  });
  // 어느 쪽에서 맞았는지로 장갑인지 틈인지 가린다. 방향이 없는 피해(폭발, 장판)는 코어 쪽 틈이 열렸을 때만 온전하다
  wrapOf('_hurt', function (old, a) {
    var e = a[0], o = a[2], b, x, y, k = 1;
    if (e.type !== 'zero_day_boss' || e.dead) return old.apply(this, a);
    b = e.b; x = o.nx || 0; y = o.ny || 0;
    if (!x && !y && o.x != null) { x = o.x - b.x; y = o.y - b.y; }
    if (!x && !y) { x = -b.x; y = -b.y; }
    e.plated = false;
    if (e.bare > 0 || this._zeroWind(e)) k = Z.bareMul;
    else if (!gapAt(e, Math.atan2(y, x))) { e.plated = true; k = o.melt || this.has.zero_day ? Z.melt : Z.plate; }
    return old.call(this, e, a[1] * k, o);
  });
  wrapOf('_armor', function (old, a) { return a[0].type === 'zero_day_boss' && !a[0].plated ? 0 : old.apply(this, a); }); // 틈으로 들어가면 장갑이 없다

  wrapOf('_stepBoss', function (old, a) { return a[0].type === 'zero_day_boss' ? this._stepZero.apply(this, a) : old.apply(this, a); });
  P._stepZero = function (e, d, ux, uy, gap, dt) {
    var b = e.b, ph = Z.phases[e.phase], sp = e.def.speed * e.slow, foe = Math.atan2(uy, ux), wind = this._zeroWind(e), k, r, open, full;
    e.bossT += DT; e.rage = 1 + clamp((e.bossT - (e.variant ? 55 : Z.rageAt)) / Z.rageRamp, 0, 3);
    if (e.bite > 0) e.bite -= dt;
    if (gap < 5 && e.bite <= 0) { this._coreHit(e.dmg * e.rage, -ux * this.core.r, -uy * this.core.r, e.type); b.vx = -ux * 300; b.vy = -uy * 300; e.bite = 1.2; }
    // 움직임: 거리를 두고 돈다. 예고하는 동안과 핵이 드러난 동안은 선다
    if (e.atk || e.bare > 0) this._steer(e, 0, 0, 520);
    else {
      k = clamp((d - ph.hold) / 60, -1, 1);
      if (Math.abs(b.y) > 150 && b.y * ux * e.orbit > 0) e.orbit = -e.orbit;
      r = (1 - Math.abs(k)) * 1.3 * e.orbit + (Math.abs(b.y) > 210 ? 1.5 * e.orbit : 0); sp *= d > 700 ? 2.4 : 1.2;
      this._steer(e, (ux * k - uy * r) * sp, (uy * k + ux * r) * sp, 460);
    }
    // 장갑 돌리기. 창과 거울은 앞을 코어로 돌려야 쓸 수 있다
    if (e.hold > 0) e.hold -= dt;
    if (e.atk === 'lance' || e.mirror > 0 || e.hold > 0) e.a = turn(e.a, foe, Z.face * dt);
    else e.a = wrap(e.a + ph.spin * dt * (e.variant ? 1.5 : 1));
    // 훔친 것은 시간이 지나면 사라진다. 태양풍과 EMP는 보호막을 끄고 거울을 멈춘다(js/orbit.js, js/weapons.js)
    if (e.bare > 0 && (e.bare -= DT) <= 0) { e.bare = 0; this._ev({ t: 'mirrorClose', x: b.x, y: b.y, id: e.id }); }
    if (e.mirror > 0 && (e.mirror -= DT) <= 0) { e.mirror = 0; this._ev({ t: 'mirrorClose', x: b.x, y: b.y, id: e.id }); }
    if (e.ward > 0) { if ((e.ward -= DT) <= 0 || !(e.shield > 0)) this._wardOff(e); }
    if (e.flareT > 0 && !wind) e.flareT -= DT;
    // 코어 쪽으로 핵이 드러났는지
    full = e.bare > 0 || wind; open = b.inside && (full || gapAt(e, foe) && !this._mirrorUp(e));
    if (open !== e.isOpen || open && full && !e.isFull) { e.isOpen = open; // 틈만 열려 있다가 통째로 드러나면 다시 알린다
      this._ev(open ? { t: 'coreOpen', x: b.x, y: b.y, id: e.id, dur: this._openFor(e, foe), full: full } : { t: 'coreShut', x: b.x, y: b.y, id: e.id }); }
    e.isFull = open && full;
    if (e.bare > 0) return;
    // 공격: 예고(bossAttack) → 실제(bossStrike)
    if (e.atk) {
      if ((e.wind -= dt) <= 0) { k = e.atk; e.atk = null; e.next = ph.every / e.rage; this._ev({ t: 'bossStrike', kind: k, x: b.x, y: b.y, what: k === 'steal' ? e.what : undefined }); this._zeroStrike(e, k, foe); }
    } else if (b.inside && d < 820 && !(e.mirror > 0) && (e.next -= dt) <= 0) {
      k = ph.attacks[e.step++ % ph.attacks.length];
      if (k === 'flare' && (!this.solar || this.solar.phase !== 'idle' || e.flareT > 0)) k = 'lance';
      if (k === 'steal') e.what = Z.steal[e.steals++ % Z.steal.length];
      e.atk = k; e.wind = k === 'steal' ? Z.stealWindup : Z.windup; e.atkT = 0;
      this._ev({ t: 'bossAttack', kind: k, x: b.x, y: b.y, a: foe, dur: e.wind, what: k === 'steal' ? e.what : undefined });
    }
  };
  // 드러난 채로 남은 시간의 어림
  P._openFor = function (e, foe) {
    if (e.bare > 0) return e.bare;
    if (this._zeroWind(e)) return this.solar.t;
    if (e.atk === 'lance') return Math.max(0, e.wind) + Z.follow;
    var off = wrap(foe - e.a); if (Math.abs(off) > Math.PI / 2) off = wrap(off + Math.PI);
    return Math.max(0, off + Z.gap) / (Z.phases[e.phase].spin * (e.variant ? 1.5 : 1));
  };
  P._wardOff = function (e) {
    var off = [], i, q;
    for (i = 0; i < this.enemies.length; i++) if ((q = this.enemies[i]).guard === e.id) { if (q.shield > 0 && !q.dead) off.push(q.id); q.shield = 0; q.guard = 0; }
    e.ward = 0; this._ev({ t: 'shieldOff', x: e.b.x, y: e.b.y, r: Z.shield.r, ids: off });
  };

  P._zeroStrike = function (e, kind, foe) {
    var b = e.b, L = Z.lance, i, j, a, r, q, list, wv = this.waveDef();
    if (kind === 'lance') {
      if (this.wave === 14 && (this.diff === 'hard' || this.diff === 'extreme')) e.strikeDamage = 0;
      e.hold = Z.follow;
      for (i = 0; i < L.lines; i++) for (j = 0; j < L.n; j++) { // 태양풍이 불면 창도 바람에 휜다
        a = foe + (i - (L.lines - 1) / 2) * L.spread; r = b.r - j * L.gap;
        this._ping(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, a, L.speed, L.dmg * e.rage * this.bossShotScale(), 'lance');
      }
    } else if (kind === 'flare') { this.solar.t = 0; e.flareT = Z.flareGap; } // 다음 걸음에 js/orbit.js가 solarWarn부터 차례로 낸다
    else {
      this._ev({ t: 'steal', x: b.x, y: b.y, what: e.what, id: e.id, dur: e.what === 'shield' ? Z.shield.dur : e.what === 'mirror' ? Z.mirror.on : Z.bomb.clock });
      if (e.what === 'shield') {
        list = this.enemies.filter(function (q) { return !q.dead && !q.def.boss && !q.def.block && q.type !== 'trojan' && hyp(q.b.x - b.x, q.b.y - b.y) - q.b.r < Z.shield.r; });
        list.sort(function (p, q) { return q.maxHp - p.maxHp || p.id - q.id; }); list.length = Math.min(list.length, Z.shield.max);
        list.forEach(function (q) { q.shield = q.shieldMax = Math.max(q.shield, Math.min(1e200, Z.shield.amount * (wv.hp || 1))); q.guard = e.id; });
        e.shield = e.shieldMax = Math.min(1e200, e.maxHp * Z.shield.self); e.guard = e.id; e.ward = Z.shield.dur; list.push(e);
        this._ev({ t: 'shield', x: b.x, y: b.y, r: Z.shield.r, id: e.id, ids: list.map(function (q) { return q.id; }) });
      } else if (e.what === 'mirror') { e.mirror = Z.mirror.on; e.glare = 0; }
      else for (i = 0; i < Z.bomb.n && this.enemies.length < PG.LIMIT; i++) {
        a = foe + (i - (Z.bomb.n - 1) / 2) * 1.1;
        q = this._spawn('logic_bomb', b.x + Math.cos(a) * (b.r + 34), b.y + Math.sin(a) * (b.r + 34), { vx: Math.cos(a) * Z.bomb.v, vy: Math.sin(a) * Z.bomb.v });
        q.clock = Z.bomb.clock; q.recoil = 0.4; this.waveTotal++; q.b.inside = Math.abs(q.b.x) < PG.C.WALL_X - q.b.r && Math.abs(q.b.y) < PG.C.WALL_Y - q.b.r;
      }
    }
  };

  wrapOf('_stepPhase', function (old, a) {
    var e = this.boss;
    if (!e || e.dead || e.type !== 'zero_day_boss') return old.apply(this, a);
    while (e.phase < 2 && e.hp <= e.maxHp * Z.phases[e.phase + 1].at) {
      e.phase++; e.step = 0; e.atk = null; e.next = 0.9; e.mirror = 0; e.bare = 0; e.hold = 0;
      if (e.ward > 0) this._wardOff(e);
      this.world.blast(e.b.x, e.b.y, 300, 300, G.ENEMY);
      this._ev({ t: 'bossPhase', phase: e.phase, type: e.type, x: e.b.x, y: e.b.y });
    }
  });
  // 안내: 창이 날아올 때 방화벽, 핵이 드러났을 때 연사. 장갑에 막힐 때는 연사를 아끼게 한다
  wrapOf('_adviseRoot', function (old, a) {
    var e = this.boss, can = a[0];
    if (!e || e.type !== 'zero_day_boss') return old.apply(this, a);
    if (e.atk === 'lance' && this.core.hp < this.core.maxHp * 0.75 && can('firewall')) return { id: 'firewall', why: 'lance' };
    if (e.isOpen && (e.phase < 2 || this._zeroWind(e) && !this.solar.weak) && can('rapid_fire')) return { id: 'rapid_fire', why: 'exposed' };
    return null;
  });
  wrapOf('advise', function (old, a) { var r = old.apply(this, a), e = this.boss; return r && r.why === 'boss' && e.type === 'zero_day_boss' && !e.isOpen ? null : r; });

  // ── 11~15웨이브의 구성. hp·dmg는 아홉 조합을 100판씩 잰 표로 맞췄다(docs/changes/20261225-O457-stage3-balance.md) ──
  PG.WAVES3 = [
    { title: '궤도 진입',    hp: 140, dmg: 11, circle: 0.45, bonus: 140, groups: [
      { t: 0.1, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 130, every: 0.3, pattern: 'ring' }, { t: 5, type: 'bug_worm', n: 14, every: 0.1, pattern: 'cluster' }, { t: 12, type: 'ddos_tank', n: 6, every: 0.3, pattern: 'side', elite: 'shield' }, { t: 20, type: 'spam_bot', n: 60, every: 0.03, pattern: 'cluster' }, { t: 28, type: 'logic_bomb', n: 4, every: 0.8, pattern: 'ring' }, { t: 36, type: 'spam_bot', n: 70, every: 0.03, pattern: 'cluster' },
      { t: 44, type: 'bug_worm', n: 8, every: 0.4, pattern: 'side', elite: 'split' }, { t: 48, type: 'crawler', n: 14, every: 0.15, pattern: 'side' }, { t: 56, type: 'spam_bot', n: 70, every: 0.02, pattern: 'cluster' } ] },
    { title: '시한 폭탄',    hp: 166, dmg: 12, circle: 0.45, bonus: 160, groups: [
      { t: 0.1, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 130, every: 0.3, pattern: 'ring' }, { t: 4, type: 'logic_bomb', n: 6, every: 2.5, pattern: 'ring' }, { t: 14, type: 'crawler', n: 20, every: 0.12, pattern: 'side' }, { t: 22, type: 'logic_bomb', n: 6, every: 0.2, pattern: 'side' }, { t: 23, type: 'spam_bot', n: 60, every: 0.03, pattern: 'cluster' }, { t: 34, type: 'fork_bomb', n: 6, every: 0.3, pattern: 'side' }, { t: 38, type: 'logic_bomb', n: 6, every: 0.5, pattern: 'ring' },
      { t: 46, type: 'crawler', n: 8, every: 0.4, pattern: 'side', elite: 'revive' }, { t: 50, type: 'trojan', n: 2, every: 0.5, pattern: 'side' }, { t: 58, type: 'logic_bomb', n: 6, every: 0.5, pattern: 'ring' } ] },
    { title: '중간자 공격',  hp: 195, dmg: 13, circle: 0.45, bonus: 180, groups: [
      { t: 0.1, type: 'spam_bot', n: 55, every: 0.03, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 140, every: 0.28, pattern: 'ring' }, { t: 5, type: 'mitm_phantom', n: 2, every: 1, pattern: 'side' }, { t: 12, type: 'bug_worm', n: 20, every: 0.08, pattern: 'cluster' }, { t: 19, type: 'mitm_phantom', n: 2, every: 0.8, pattern: 'ring' }, { t: 22, type: 'trojan', n: 3, every: 0.5, pattern: 'side' }, { t: 30, type: 'spam_bot', n: 80, every: 0.02, pattern: 'cluster' }, { t: 36, type: 'mitm_phantom', n: 2, every: 3, pattern: 'side' },
      { t: 46, type: 'cryptojacker', n: 3, every: 0.5, pattern: 'side' }, { t: 50, type: 'bug_worm', n: 10, every: 0.2, pattern: 'cluster', elite: 'revive' }, { t: 56, type: 'mitm_phantom', n: 2, every: 3, pattern: 'ring' } ] },
    { title: '웜 둥지',      hp: 227, dmg: 16, circle: 0.4, bonus: 220, groups: [
      { t: 0.1, type: 'spam_bot', n: 60, every: 0.02, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 130, every: 0.3, pattern: 'ring' }, { t: 4, type: 'worm_hive', n: 2, every: 1, pattern: 'side' }, { t: 14, type: 'logic_bomb', n: 8, every: 0.3, pattern: 'ring' }, { t: 21, type: 'worm_hive', n: 2, every: 0.6, pattern: 'ring' }, { t: 24, type: 'mitm_phantom', n: 3, every: 0.5, pattern: 'side' }, { t: 42, type: 'mitm_phantom', n: 3, every: 0.5, pattern: 'ring' }, { t: 32, type: 'ddos_tank', n: 8, every: 0.3, pattern: 'side', elite: 'fast' }, { t: 40, type: 'spam_bot', n: 90, every: 0.02, pattern: 'cluster' },
      { t: 48, type: 'worm_hive', n: 2, every: 0.6, pattern: 'side' }, { t: 52, type: 'fork_bomb', n: 7, every: 0.3, pattern: 'side' }, { t: 60, type: 'crawler', n: 8, every: 0.3, pattern: 'side', elite: 'split' } ] },
    { title: '제로데이', hp: 260, dmg: 21, bossHp: 7500000, bossDmg: 4, bonus: 0, boss: 'zero_day_boss', groups: [
      { t: 0.5, type: 'spam_bot', n: 45, every: 0.04, pattern: 'cluster' }, { t: 12, type: 'zero_day_boss', n: 1, every: 0, pattern: 'side' }, { t: 14, type: 'spam_bot', n: 220, every: 0.4, pattern: 'ring', cap: 40 }, { t: 24, type: 'logic_bomb', n: 6, every: 7, pattern: 'ring', cap: 46 }, { t: 30, type: 'mitm_phantom', n: 5, every: 9, pattern: 'side', cap: 46 }, { t: 30, type: 'spam_bot', n: 45, every: 0.03, pattern: 'cluster' }, { t: 52, type: 'spam_bot', n: 45, every: 0.03, pattern: 'cluster' },
      { t: 44, type: 'crawler', n: 4, every: 6, pattern: 'side', cap: 46, elite: 'revive' }, { t: 74, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' } ] }
  ];
  // 11~15웨이브를 연다. 부르지 않으면 10웨이브의 루트킷을 잡을 때 판이 끝난다
  PG.openOrbit = function () { if (PG.WAVES.length === 2 * PG.STAGE_LEN) PG.WAVES = PG.WAVES.concat(PG.WAVES3); return PG; };
  if (typeof location !== 'undefined' && /[?&]orbit\b/.test(location.search)) PG.openOrbit(); // 확인용: index.html?orbit

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
