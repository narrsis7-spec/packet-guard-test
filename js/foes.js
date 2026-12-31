/* 패킷 가드 — 스테이지 2의 적(트로이 목마·포크 폭탄·크립토재커)과 루트킷. PG.Sim에 덧붙인다. DOM 없음, 난수는 sim.rand 하나 */
(function (PG) {
  'use strict';

  var P = PG.Sim.prototype, U = PG.Sim.util, C = PG.C, G = PG.G, DT = C.DT, TAU = Math.PI * 2;
  var clamp = U.clamp, wrap = U.wrap, hyp = U.hyp, turn = U.turn;

  // 자리(hold)까지 다가와 돌다가, 머무는 시간이 다하면 코어로 들어온다
  P._linger = function (e, d, ux, uy, tx, ty, sp, acc, dt) {
    var def = e.def, w;
    if (d > def.hold + 50 || !e.b.inside || (e.stay = (e.stay || 0) + dt) > def.stay) { this._go(e, ux, uy, 0.14 * e.side, sp, acc); return; }
    w = clamp((d - def.hold) / 60, -1, 1);
    this._steer(e, (tx * 0.7 + ux * w) * sp, (ty * 0.7 + uy * w) * sp, acc);
    e.a = turn(e.a, Math.atan2(uy, ux), 3 * dt);
  };

  // ── 트로이 목마: 둘레 적에게 보호막을 나눠 준다. 부수면 그 보호막이 모두 꺼진다 ──
  P._trojan = function (e, d, ux, uy, tx, ty, sp, acc, dt) {
    var A = e.def.aura, self = this, list, i, q;
    this._linger(e, d, ux, uy, tx, ty, sp, acc, dt);
    if (e.aura === undefined) e.aura = 1;
    if (!e.b.inside || (e.aura -= dt) > 0) return;
    if (!e.cast) { e.cast = true; e.aura = A.windup; e.atkT = 0; return; }
    e.cast = false; e.aura = A.every - A.windup;
    list = this.enemies.filter(function (q) { return q !== e && !q.dead && !q.def.boss && !q.def.block && q.type !== 'trojan' && hyp(q.b.x - e.b.x, q.b.y - e.b.y) - q.b.r < A.r; });
    list.sort(function (a, b) { return b.maxHp - a.maxHp || a.id - b.id; }); // 덩치 큰 적부터
    for (i = 0; i < list.length && i < A.max; i++) { q = list[i]; q.shield = q.shieldMax = Math.max(q.shield, Math.min(1e200, A.amount * (self.waveDef().hp || 1))); q.guard = e.id; }
    this._ev({ t: 'shield', x: e.b.x, y: e.b.y, r: A.r, id: e.id, ids: list.slice(0, A.max).map(function (q) { return q.id; }) });
  };

  // ── 포크 폭탄: 조각이 둘레를 돌며 탄을 대신 맞는다. 부서지면 남은 조각이 흩어졌다가 달려든다 ──
  P._shards = function (e, n) {
    var i, a, s, d = e.def;
    for (i = 0; i < n && this.enemies.length < PG.LIMIT; i++) {
      a = e.seed + i * TAU / d.shards;
      s = this._spawn('fork_shard', e.b.x + Math.cos(a) * d.orbit, e.b.y + Math.sin(a) * d.orbit, { vx: e.b.vx, vy: e.b.vy });
      s.own = e.id; s.slot = i; s.b.inside = e.b.inside;
    }
  };
  P._forkBomb = function (e, ux, uy, sp, acc, dt) {
    var i, n = 0, used = [], q;
    if (e.lunge > 0) { // 두르고 있던 조각을 풀어 흩고 본체가 밀고 들어온다. 조각이 길을 막지 않는다
      if (!e.freed) { e.freed = true; for (i = 0; i < this.enemies.length; i++) if ((q = this.enemies[i]).own === e.id) { q.own = 0; q.b.vx += (q.b.x - e.b.x) * 4; q.b.vy += (q.b.y - e.b.y) * 4; } }
      e.forkT = e.def.fork; e.lunge -= dt; this._go(e, ux, uy, 0, e.def.speed * e.slow * PG.APPROACH.dash * 1.3, acc * 2.4);
    } else { e.freed = false; this._go(e, ux, uy, 0.2 * e.side, sp, acc); }
    e.orb = wrap((e.orb || 0) + e.def.spin * e.side * dt);
    if (!e.b.inside) return;
    e.forkT = (e.forkT === undefined ? e.def.fork : e.forkT) - dt;
    if (e.forkT > 0) return;
    e.forkT = e.def.fork; // 스스로 갈라져 빠진 조각을 하나씩 채운다
    for (i = 0; i < this.enemies.length; i++) if ((q = this.enemies[i]).own === e.id && !q.dead) { used[q.slot] = true; n++; }
    if (n >= e.def.shards || this.enemies.length >= PG.LIMIT) return;
    for (i = 0; used[i]; i++);
    var a = e.seed + e.orb + i * TAU / e.def.shards;
    q = this._spawn('fork_shard', e.b.x + Math.cos(a) * 34, e.b.y + Math.sin(a) * 34, { vx: e.b.vx, vy: e.b.vy });
    q.own = e.id; q.slot = i; q.b.inside = true; this.waveTotal++;
    this._ev({ t: 'forkOne', x: q.b.x, y: q.b.y });
  };
  P._orbit = function (e, dt) {
    var m = this._byId(e.own), a, x, y;
    if (!m || m.dead) { e.own = 0; return false; }
    a = m.seed + (m.orb || 0) + e.slot * TAU / m.def.shards;
    x = m.b.x + Math.cos(a) * m.def.orbit - e.b.x; y = m.b.y + Math.sin(a) * m.def.orbit - e.b.y;
    this._steer(e, m.b.vx + x * 9, m.b.vy + y * 9, 3200);
    e.a = Math.atan2(Math.cos(a) * m.side, -Math.sin(a) * m.side);
    if (e.bite <= 0 && hyp(e.b.x, e.b.y) < this.core.r + e.b.r + 4) this._bite(e, -e.b.x / hyp(e.b.x, e.b.y), -e.b.y / hyp(e.b.x, e.b.y));
    return true;
  };

  // ── 크립토재커: 둘레를 지나는 아군 탄을 끌어당겨 휘게 한다. 때때로 더 넓고 세게 당긴다 ──
  P._jacker = function (e, d, ux, uy, tx, ty, sp, acc, dt) {
    var L = e.def.pull, k;
    this._linger(e, d, ux, uy, tx, ty, sp, acc, dt);
    if (!e.b.inside) return;
    if (e.pull > 0) { e.pull -= dt; if (e.pull <= 0) e.next = L.every; }
    else { e.next = (e.next === undefined ? 2 : e.next) - dt; if (e.next <= 0) { e.pull = L.on; e.atkT = 0; this._ev({ t: 'pull', x: e.b.x, y: e.b.y, r: L.r * 1.25, id: e.id, dur: L.on }); } }
    k = e.pull > 0 ? 1 : 0;
    this.wells.push({ x: e.b.x, y: e.b.y, r: L.r * (1 + 0.25 * k), acc: L.acc * (k ? L.boost : 1), id: e.id, kind: 'jacker', on: k > 0 });
  };

  // 끌어당기는 곳마다 아군 탄의 방향을 휜다(빠르기는 그대로). 가까울수록 세다
  P._bend = function () {
    var w = this.wells, s = this.world.shots, i, j, p, q, x, y, d, sp, k;
    if (!w.length) return;
    for (i = 0; i < s.length; i++) {
      p = s[i]; if (p.ud.side !== 'ally' || !(p.life > 0)) continue;
      sp = hyp(p.vx, p.vy); if (sp < 1) continue;
      for (j = 0; j < w.length; j++) {
        q = w[j]; if (q.kind === 'trap') continue;
        x = q.x - p.x; y = q.y - p.y; d = hyp(x, y);
        if (d >= q.r || d < 1) continue;
        if (q.eat && d < q.eat) { p.life = 0; q.boss.held++; this._ev({ t: 'swallow', x: p.x, y: p.y, n: q.boss.held }); break; }
        k = q.acc * (0.25 + 0.75 * (1 - d / q.r)) * DT / d;
        p.vx += x * k; p.vy += y * k;
      }
      k = sp / (hyp(p.vx, p.vy) || 1); p.vx *= k; p.vy *= k;
    }
  };

  // 새 적이 부서질 때 딸린 것들
  P._dieFoe = function (e) {
    var i, q, n = 0, a, b = e.b, off = [];
    if (e.type === 'trojan') {
      for (i = 0; i < this.enemies.length; i++) if ((q = this.enemies[i]).guard === e.id) { if (q.shield > 0 && !q.dead) off.push(q.id); q.shield = 0; q.guard = 0; }
      this._ev({ t: 'shieldOff', x: b.x, y: b.y, r: e.def.aura.r, ids: off });
    } else if (e.type === 'fork_bomb') {
      for (i = 0; i < this.enemies.length; i++) {
        q = this.enemies[i]; if (q.own !== e.id || q.dead) continue;
        a = Math.atan2(q.b.y - b.y, q.b.x - b.x); n++;
        q.own = 0; q.b.vx = b.vx * 0.3 + Math.cos(a) * 520; q.b.vy = b.vy * 0.3 + Math.sin(a) * 520;
        q.recoil = 0.55 + this.rand() * 0.35; q.lunge = 2.4;
      }
      if (n) this._ev({ t: 'fork', x: b.x, y: b.y, n: n });
    } else if (e.type === 'root_node') { // 마디가 부서지면 그 바깥쪽 뿌리가 끊어진다
      for (i = 0; i < this.enemies.length; i++) { q = this.enemies[i]; if (q.type === 'root_node' && q.chain === e.chain && q.slot > e.slot && !q.dead) { q.dead = true; q.crit = false; this._dead.push(q); } }
      if (this.boss) this.boss.grow = (this.boss.grow || []).filter(function (g) { return g.chain !== e.chain; });
    }
  };

  // ── 루트킷 ─────────────────────────────────────────────
  P._spawnRootkit = function () {
    var s = this.rand() < 0.5 ? -1 : 1, B = PG.ROOTKIT, e = this.boss = this._spawn('rootkit_boss', s * (C.WALL_X + 230), (this.rand() - 0.5) * 300);
    e.atk = null; e.wind = 0; e.next = B.first; e.step = 0; e.orbit = s; e.bossT = 0; e.showT = B.phases[0].show + 2;
    e.hidden = false; e.hideT = 0; e.sigT = 0; e.sigX = e.b.x; e.sigY = e.b.y; e.exposed = 0; e.pull = 0; e.held = 0; e.grow = []; e.emergeT = 99;
    this._ev({ t: 'bossSpawn', x: e.b.x, y: e.b.y, type: e.type });
  };

  P._hide = function (e) {
    var a = this.rand() * TAU, b = e.b, h = PG.ROOTKIT.phases[e.phase].hold, i, q;
    e.hidden = true; e.hideT = 0; e.sigT = 0.35; e.atk = null; e.exposed = 0;
    e.hideX = clamp(Math.cos(a) * h * 1.35, -C.WALL_X + b.r + 20, C.WALL_X - b.r - 20); e.hideY = clamp(Math.sin(a) * h, -C.WALL_Y + b.r + 10, C.WALL_Y - b.r - 10);
    b.group = 0; b.mask = 0; // 탄도 적도 지나간다
    for (i = 0; i < this.enemies.length; i++) { q = this.enemies[i]; if (q.type === 'root_node' && !q.dead) { q.dead = true; q.crit = false; this._dead.push(q); } }
    e.grow = [];
    if (e.focus) { e.focus = false; this.focusId = 0; }
    this._ev({ t: 'bossHide', x: b.x, y: b.y });
  };

  // traced: 바닥 신호를 눌러 찾아냈다. 끌려 나와 한동안 약하다. 못 찾으면 기습한다
  P._emerge = function (e, traced) {
    var B = PG.ROOTKIT, b = e.b, i, a, m, d = hyp(b.x, b.y) || 1, foe;
    if (d < 260) { b.x *= 260 / d; b.y *= 260 / d; b.px = b.x; b.py = b.y; } // 코어 위에서 솟지 않게
    e.hidden = false; e.emergeT = 0; b.group = G.BOSS; b.mask = G.ENEMY | G.CORE; b.vx = b.vy = 0;
    e.showT = B.phases[e.phase].show; e.next = traced ? B.exposed + 0.4 : B.emerge; e.exposed = traced ? B.exposed : 0;
    this.world.blast(b.x, b.y, 260, 300, G.ENEMY);
    this._ev({ t: 'bossEmerge', x: b.x, y: b.y, traced: !!traced });
    if (traced) return;
    foe = Math.atan2(-b.y, -b.x);
    for (i = 0; i < 14; i++) { a = foe + i * TAU / 14; this._ping(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, a, B.keySpeed * 0.9, B.keyDmg * e.rage * this.bossShotScale(), 'root'); }
    for (i = -1; i < 2; i++) this._ping(b.x + Math.cos(foe) * b.r, b.y + Math.sin(foe) * b.r, foe + i * 0.14, B.keySpeed * 1.15, B.keyDmg * e.rage * this.bossShotScale(), 'root');
    for (i = 0; i < B.ambush && this.enemies.length < PG.LIMIT; i++) {
      a = foe + Math.PI + (i - (B.ambush - 1) / 2) * 0.4;
      m = this._spawn('fork_shard', b.x + Math.cos(a) * (b.r + 20), b.y + Math.sin(a) * (b.r + 20), { vx: Math.cos(a) * 340, vy: Math.sin(a) * 340 });
      m.recoil = 0.5; m.lunge = 2.4; this.waveTotal++; m.b.inside = Math.abs(m.b.x) < C.WALL_X - m.b.r && Math.abs(m.b.y) < C.WALL_Y - m.b.r;
    }
  };

  // 누른 자리가 숨은 루트킷의 신호(또는 지금 있는 곳)면 추적한다
  P._trace = function (x, y, pad) {
    var e = this.boss;
    if (!e || !e.hidden || e.hideT < PG.ROOTKIT.traceAfter) return false;
    if (Math.min(hyp(e.sigX - x, e.sigY - y), hyp(e.b.x - x, e.b.y - y)) > e.b.r + pad) return false;
    this._ev({ t: 'trace', x: e.b.x, y: e.b.y });
    this._emerge(e, true);
    return true;
  };

  P._stepRootkit = function (e, d, ux, uy, gap, dt) {
    var B = PG.ROOTKIT, b = e.b, ph = B.phases[e.phase], sp = e.def.speed * e.slow, k, r, x, y;
    e.bossT += DT; e.emergeT += DT;
    e.rage = 1 + clamp((e.bossT - (this.diff === 'extreme' && this.wave < 15 ? 55 : B.rageAt)) / B.rageRamp, 0, 3);
    if (e.exposed > 0) e.exposed -= DT;
    if (e.bite > 0) e.bite -= dt;
    if (e.hidden) { // 숨어서 자리를 옮기며 체력을 되찾는다. 이 국면이 시작된 체력보다 많아지지는 않는다
      e.hideT += DT;
      e.hp = Math.max(e.hp, Math.min(e.maxHp * ph.at, e.hp + e.maxHp * B.regen * DT));
      x = e.hideX - b.x; y = e.hideY - b.y; r = hyp(x, y) || 1; k = Math.min(B.hideSpeed, r * 1.6) * e.slow;
      b.vx = x / r * k; b.vy = y / r * k;
      if ((e.sigT -= DT) <= 0) { e.sigT = B.signal; e.sigX = b.x; e.sigY = b.y; this._ev({ t: 'signal', x: b.x, y: b.y, r: b.r }); }
      if (e.hideT >= ph.hide) this._emerge(e, false);
      return;
    }
    if (gap < 5 && e.bite <= 0) {
      this._coreHit(e.dmg * e.rage, -ux * this.core.r, -uy * this.core.r, e.type);
      b.vx = -ux * 300; b.vy = -uy * 300; e.bite = 1.2;
    }
    this._roots(e, dt);
    // 움직임: 거리를 두고 돈다. 끌어당기는 동안과 약해진 동안은 선다
    if (e.pull > 0 || e.exposed > 0 || e.atk) this._steer(e, 0, 0, 520);
    else {
      k = clamp((d - ph.hold) / 60, -1, 1);
      if (Math.abs(b.y) > 150 && b.y * ux * e.orbit > 0) e.orbit = -e.orbit;
      r = (1 - Math.abs(k)) * 1.3 * e.orbit + (Math.abs(b.y) > 210 ? 1.5 * e.orbit : 0); sp *= d > 700 ? 2.4 : 1.2;
      this._steer(e, (ux * k - uy * r) * sp, (uy * k + ux * r) * sp, 460);
    }
    e.a = turn(e.a, Math.atan2(uy, ux), 2.5 * dt);
    if (e.pull > 0) { this._stepPull(e, ux, uy); return; }
    if (e.exposed > 0) return;
    if (b.inside) e.showT -= dt;
    if (e.atk) {
      if ((e.wind -= dt) <= 0) { k = e.atk; e.atk = null; e.next = ph.every / e.rage; this._ev({ t: 'bossStrike', kind: k, x: b.x, y: b.y }); this._rootStrike(e, k, ux, uy); }
    } else if (ph.hide && e.showT <= 0) this._hide(e);
    else if (d < 820 && (e.next -= dt) <= 0) {
      k = ph.attacks[e.step++ % ph.attacks.length];
      e.atk = k; e.wind = B.windup; e.atkT = 0;
      this._ev({ t: 'bossAttack', kind: k, x: b.x, y: b.y });
    }
  };

  P._rootStrike = function (e, kind, ux, uy) {
    var B = PG.ROOTKIT, b = e.b, foe = Math.atan2(uy, ux), ph = B.phases[e.phase], i, a, n, dmg = B.keyDmg * e.rage * this.bossShotScale();
    if (kind === 'fan') {
      n = ph.keys;
      for (i = 0; i < n; i++) { a = foe + (i - (n - 1) / 2) * 0.16; this._ping(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, a, B.keySpeed, dmg, 'root'); }
    } else if (kind === 'spiral') { // 빠르기가 조금씩 다른 나선. 코어로 오는 것은 몇 개뿐이지만 시차를 두고 온다
      for (i = 0; i < 15; i++) { a = foe - 0.3 + i * 0.15 * e.orbit; this._ping(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, a, B.keySpeed * (0.7 + i * 0.03), dmg, 'root'); }
    } else if (kind === 'root') {
      var have = {}, R = B.root;
      this.enemies.forEach(function (q) { if (q.type === 'root_node' && !q.dead) have[q.chain] = Math.max(have[q.chain] || 0, q.slot + 1); });
      e.grow = [];
      for (i = 0; i < R.chains; i++) for (n = have[i] || 0; n < R.nodes; n++) e.grow.push({ chain: i, slot: n, t: (n - (have[i] || 0) + 1) * R.grow });
    } else if (kind === 'pull') {
      e.pull = B.pull.on; e.held = 0; this._ev({ t: 'pull', x: b.x, y: b.y, r: B.pull.r, id: e.id, dur: B.pull.on, boss: true });
    }
  };

  // 뿌리: 보스에서 코어 쪽으로 뻗은 마디 사슬. 물리 몸이라 탄을 실제로 막는다
  P._roots = function (e, dt) {
    var R = PG.ROOTKIT.root, b = e.b, i, g, q, a, r, x, y, foe = Math.atan2(-b.y, -b.x), self = this;
    function spot(chain, slot) { var a = foe + (chain - (R.chains - 1) / 2) * R.spread + Math.sin(self.time * 1.6 + chain * 2 + slot * 0.7) * R.sway * (0.4 + slot * 0.35), r = b.r + 26 + slot * R.gap; return { x: b.x + Math.cos(a) * r, y: b.y + Math.sin(a) * r, a: a }; }
    for (i = 0; i < e.grow.length; i++) {
      g = e.grow[i]; if ((g.t -= dt) > 0 || g.done) continue;
      g.done = true; if (this.enemies.length >= PG.LIMIT) continue;
      a = spot(g.chain, g.slot); q = this._spawn('root_node', a.x, a.y, { vx: b.vx, vy: b.vy });
      q.chain = g.chain; q.slot = g.slot; q.b.inside = b.inside; q.a = a.a;
      for (r = null, x = 0; x < this.enemies.length; x++) if (this.enemies[x].type === 'root_node' && !this.enemies[x].dead && this.enemies[x].chain === g.chain && this.enemies[x].slot === g.slot - 1) r = this.enemies[x];
      if (g.slot && !r) { q.dead = true; q.crit = false; this._dead.push(q); continue; } // 안쪽 마디가 없으면 자라지 못한다
      this._link(r || e, q, r ? R.gap : b.r + 26, 260, 10); this.links[this.links.length - 1].j.kind = 'root';
    }
    e.grow = e.grow.filter(function (g) { return !g.done; });
    for (i = 0; i < this.enemies.length; i++) {
      q = this.enemies[i]; if (q.type !== 'root_node' || q.dead) continue;
      a = spot(q.chain, q.slot); x = a.x - q.b.x; y = a.y - q.b.y;
      this._steer(q, b.vx + x * 6, b.vy + y * 6, 1500); q.a = a.a;
      if (q.bite > 0) q.bite -= dt;
      else if (hyp(q.b.x, q.b.y) < this.core.r + q.b.r + 4) { this._coreHit(q.dmg, q.b.x, q.b.y, 'root_node'); q.bite = 1; }
    }
  };

  // 중력: 둘레의 아군 탄을 휘어 삼켰다가, 끝나면 삼킨 만큼 코어로 되쏜다. 되쏜 뒤 잠깐 약해진다
  P._stepPull = function (e, ux, uy) {
    var L = PG.ROOTKIT.pull, b = e.b, i, q, x, y, d, a, n, foe = Math.atan2(uy, ux);
    e.pull -= DT; e.atkT = Math.min(e.atkT, 0.3);
    if (e.pull > 0) {
      this.wells.push({ x: b.x, y: b.y, r: L.r, acc: L.acc, eat: b.r + L.catchR, boss: e, id: e.id, kind: 'boss', on: true });
      for (i = 0; i < this.enemies.length; i++) { // 가벼운 적도 끌려와 보스를 감싼다
        q = this.enemies[i]; if (q === e || q.def.block || q.def.mass >= 8) continue;
        x = b.x - q.b.x; y = b.y - q.b.y; d = hyp(x, y);
        if (d < L.r && d > b.r + 60) { q.b.fx += x / d * L.drag * q.b.m; q.b.fy += y / d * L.drag * q.b.m; }
      }
      return;
    }
    e.pull = 0; n = Math.min(L.max, 3 + Math.floor(e.held / 2)); e.exposed = L.exposed; e.next = L.exposed + 0.6;
    this._ev({ t: 'bossStrike', kind: 'release', x: b.x, y: b.y, n: n });
    for (i = 0; i < n; i++) { a = foe + (i - (n - 1) / 2) * 0.07; this._ping(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, a, PG.ROOTKIT.keySpeed * (1.1 + (i % 3) * 0.12), L.dmg * e.rage * this.bossShotScale(), 'root'); }
    e.held = 0;
  };

  P._rootPhase = function (e) {
    var B = PG.ROOTKIT;
    while (e.phase < 2 && e.hp <= e.maxHp * B.phases[e.phase + 1].at) {
      e.phase++; e.step = 0; e.atk = null; e.next = 0.9; e.pull = 0; e.showT = B.phases[e.phase].show; e.exposed = 0;
      this.world.blast(e.b.x, e.b.y, 300, 300, G.ENEMY);
      this._ev({ t: 'bossPhase', phase: e.phase, type: e.type });
    }
  };

  // 루트킷에게 지금 할 일. advise가 쓴다. id 'trace'는 오버클럭이 아니라 바닥 신호를 누르라는 뜻이다
  P._adviseRoot = function (can) {
    var e = this.boss;
    if (!e || e.type !== 'rootkit_boss') return null;
    if (e.hidden) return e.hideT > PG.ROOTKIT.traceAfter + 0.3 ? { id: 'trace', why: 'trace', x: e.sigX, y: e.sigY } : null;
    if (e.pull > 0 && e.pull < 0.5 && e.held > 3 && can('firewall')) return { id: 'firewall', why: 'release' };
    if (e.exposed > 1 && can('rapid_fire')) return { id: 'rapid_fire', why: 'exposed' };
    return null;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
