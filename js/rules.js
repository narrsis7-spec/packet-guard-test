/* 패킷 가드 — 단(스테이지)마다 다른 물리 규칙. 값은 PG.STAGES, 여기는 움직임만. PG.Sim에 덧붙인다. DOM 없음 */
(function (PG) {
  'use strict';

  var P = PG.Sim.prototype, DT = PG.C.DT, hyp = PG.Sim.util.hyp;

  // 이 웨이브가 속한 단의 규칙을 건다. opt.plain이면 1단 규칙으로 고정한다(규칙을 끄고 비교할 때)
  P._setRule = function () {
    var st = this.plain ? PG.STAGES[0] : PG.stage(this.wave, this.mainWaves), was = this.rule;
    this.rule = st; if (this._orbitRule) this._orbitRule();
    this.current = st === PG.STAGES[3] && !this.plain ? { t: 9, phase: '', dir: (this.wave - 15) % 4 * Math.PI / 2 } : null; // 3단: js/orbit.js
    if (was === st) return;
    for (var id in this.oc) { var o = this.oc[id]; o.cdMax = this._cdMax(id); o.cd = Math.min(o.cd, o.cdMax); }
    if (st !== PG.STAGES[0]) this._ev({ t: 'stage', n: PG.STAGES.indexOf(st) + 1, name: st.name, say: st.say });
  };

  // ── 2단: 연쇄 폭발 ─────────────────────────────────────
  // 뭉친 떼 가운데서 적이 죽으면 둘레 몇에 불이 옮겨붙고, 심지가 타면 그 자리가 터진다. 거기서 죽은 적이 다시 옮긴다.
  // 단계마다 피해가 줄고(decay), 깊이(max)와 한 연쇄에서 불붙는 수(cap)에 끝이 있다. 폭발로 죽은 적은 그 연쇄를 물려받으므로 새 연쇄로 되살아나지 않는다
  P._ignite = function (e) {
    var R = this.rule.chain, n = e.fuseN || 0, near, i, q, c, x = e.b.x, y = e.b.y;
    c = e.chainId && this.chains[e.chainId];
    if (c) { c.kills++; c.t = 0; c.x = x; c.y = y; }
    if (!R || this.outroT > 0 || n >= R.max || e.def.boss || e.def.block) return;
    near = this.enemies.filter(function (q) {
      if (q.dead || q.hidden || q.fuse > 0 || q.def.boss || q.def.block || !q.b.inside) return false;
      q._d = hyp(q.b.x - x, q.b.y - y) - q.b.r; return q._d < R.r;
    });
    if (!c && near.length < R.crowd || !near.length) return;
    if (!c) { i = ++this._chain; c = this.chains[i] = { id: i, lit: 0, live: 0, kills: 1, t: 0, x: x, y: y }; }
    near.sort(function (a, b) { return a._d - b._d || a.id - b.id; });
    for (i = 0; i < near.length && i < R.spread && c.lit < R.cap; i++) {
      q = near[i]; q.fuse = R.delay * (1 + 0.35 * i); q.fuseN = n + 1; q.chainId = c.id; c.lit++; c.live++; c.t = 0;
      this._ev({ t: 'chainLink', fromId: e.id, x: x, y: y, x2: q.b.x, y2: q.b.y, n: n + 1, id: c.id, eid: q.id });
    }
  };

  P._burst = function (e) {
    var R = this.rule.chain, c = this.chains[e.chainId], n = e.fuseN;
    e.fuse = 0; if (c) { c.live--; c.t = 0; }
    if (!R) return;
    this._blasts.push({ x: e.b.x, y: e.b.y, r: R.blast, dmg: this.damage() * R.mul * Math.pow(R.decay, n - 1), push: R.push, kind: 'chain', fromId: e.id, n: n, id: e.chainId });
    this._ev({ t: 'chainBoom', eid: e.id, x: e.b.x, y: e.b.y, r: R.blast, n: n, id: e.chainId, total: c ? c.kills : 0 });
  };

  P._stepChain = function () {
    var i, e, k, c;
    if (this.solar && this._stepOrbit) this._stepOrbit();
    if (this.current) this._stepCurrent();
    if (!this._chain) return;
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i];
      if (e.fuse > 0) { if (!e.dead && (e.fuse -= DT) <= 1e-9) { this._burst(e); e.cool = 0.1; } }
      else if (e.chainId && (e.cool -= DT) <= 0) { e.chainId = 0; e.fuseN = 0; } // 터지고도 버틴 적은 다음에 다시 불붙을 수 있다
    }
    for (k in this.chains) {
      c = this.chains[k];
      if (c.live <= 0 && (c.t += DT) > 0.25) {
        delete this.chains[k]; this.chainMax = Math.max(this.chainMax, c.kills);
        if (c.kills >= 4) this._ev({ t: 'chainEnd', n: c.kills, x: c.x, y: c.y });
      }
    }
  };

  P._stepCurrent = function () {
    var c = this.current, i, e, b, x = Math.cos(c.dir), y = Math.sin(c.dir), p, list;
    if (this.outroT > 0 || this.clearT > 0) { c.phase = ''; return; }
    c.t -= DT;
    if (c.t <= 1e-9) {
      if (!c.phase) { c.phase = 'warn'; c.t = 3; }
      else if (c.phase === 'warn') { c.phase = 'on'; c.t = 4.5; }
      else { c.phase = ''; c.t = 10; c.dir = (c.dir + Math.PI / 2) % (2 * Math.PI); }
      this._ev({ t: 'current', phase: c.phase, dir: c.dir, left: c.t });
    }
    if (c.phase !== 'on') return;
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i]; b = e.b;
      if (e.dead || e.def.boss || e.def.block || e.own || !b.inside) continue;
      b.fx += x * 170 * b.m; b.fy += y * 170 * b.m;
    }
    list = this.world.shots;
    for (i = 0; i < list.length; i++) { p = list[i]; if (!p.alive) continue; p.vx += x * 260 * DT; p.vy += y * 260 * DT; }
    list = this.world.debris.items;
    for (i = 0; i < list.length; i++) { p = list[i]; if (!p.alive) continue; p.vx += x * 240 * DT; p.vy += y * 240 * DT; p.still = false; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
