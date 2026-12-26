/* 패킷 가드 — 스테이지 2부터 풀리는 패치(카드)의 규칙. PG.Sim에 덧붙인다. 값은 PG.CARD_NUM */
(function (PG) {
  'use strict';
  var C = PG.C, DT = C.DT, P = PG.Sim.prototype, N = PG.CARD_NUM, hyp = PG.Sim.util.hyp;
  function big(e) { return e.def.mass >= 8; }
  function still(e) { return big(e) || e.def.block || e.own || e.type === 'cipher' || e.type === 'root_node'; } // 끌거나 꾀지 못하는 적

  // 지금 나올 수 있는 카드인지: 스테이지(from)와 먼저 있어야 하는 것(need 가운데 하나)
  P.cardOpen = function (c) {
    var self = this;
    return !this.has[c.id] && (c.from || 1) <= Math.floor((this.wave + 1) / PG.STAGE_LEN) + 1 &&
      (!c.need || c.need.some(function (id) { return self.has[id] || self.arm(id); }));
  };
  // 희귀할수록 드물고, 이 스테이지에서 새로 풀린 것은 더 자주 나온다
  P._cardWeight = function (c) { return PG.CARD_TIER[c.tier || 'common'].weight * (c.from > 1 ? 2 : 1); };
  P._drawCard = function (pool) {
    var i, sum = 0, r; for (i = 0; i < pool.length; i++) sum += this._cardWeight(pool[i]);
    r = this.rand() * sum; for (i = 0; i < pool.length - 1; i++) if ((r -= this._cardWeight(pool[i])) < 0) return i;
    return pool.length - 1;
  };

  // ── 탄이 맞을 때 ──
  P._cardHit = function (p, e, x, y) {
    var u = p.ud, h = this.has, i, a, sp, q;
    if (u.kind !== 'packet' && u.kind !== 'rail' && u.kind !== 'drone') return;
    if (h.cryo_loop && !e.dead) this._chill(e, N.cryoLoop.chill);
    if (u.kind === 'drone') return;
    if (h.exploit_scan && !e.dead && (e.scan = (e.scan || 0) + 1) >= N.exploit.hits) {
      e.scan = 0; this._ev({ t: 'exploit', x: e.b.x, y: e.b.y, r: e.b.r, id: e.id });
      this._hurt(e, this.damage() * N.exploit.mul, { x: x, y: y, crit: true, kind: 'exploit' });
    }
    if (h.plasma_turret && ++this.plasmaN >= N.plasmaTurret.every) { this.plasmaN = 0; this._field('burn', x, y, N.plasmaTurret, this.damage() * N.plasmaTurret.dmg); }
    if (h.packet_split && !u.split) {
      a = Math.atan2(p.vy, p.vx); sp = PG.CORE.shotSpeed;
      for (i = -1; i < 2; i += 2) {
        q = this.world.addShot({ x: x, y: y, vx: Math.cos(a + i * N.split.fan) * sp, vy: Math.sin(a + i * N.split.fan) * sp, r: 5, mask: p.mask, arcMask: 0, pierce: 0, bounces: h.ricochet ? 1 : 0, life: N.split.life,
          ud: { side: 'ally', kind: u.kind, dmg: u.dmg * N.split.dmg, crit: false, tid: 0, split: true } });
        q.hitIds.push(e.b.id);
      }
    }
  };
  // 벽에 맞은 탄이 가까운 적 쪽으로 꺾인다
  P._ricochet = function (p) {
    var i, e, d, best = null, bd = N.ricochet.seek, sp = hyp(p.vx, p.vy);
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (e.dead || e.hidden || p.hitIds.indexOf(e.b.id) >= 0) continue; d = hyp(e.b.x - p.x, e.b.y - p.y); if (d < bd) { bd = d; best = e; } }
    if (!best || !bd) return;
    p.vx = (best.b.x - p.x) / bd * sp; p.vy = (best.b.y - p.y) / bd * sp; p.ud.dmg *= N.ricochet.dmg;
  };

  // ── 처치할 때 ──
  P._bountyMul = function (e) { return this.has.bounty && (e.elite || big(e)) ? N.bounty.gold : 1; };
  P._cardKill = function (e, x, y) {
    var h = this.has;
    if (this.outroT > 0) return;
    if (h.shockwave && ++this.waveN >= N.shock.every) {
      this.waveN = 0; this._ev({ t: 'shock', x: x, y: y, r: N.shock.r });
      this._blasts.push({ x: x, y: y, r: N.shock.r, dmg: this.damage() * N.shock.dmg, push: N.shock.push, kind: 'shock', skip: e });
    }
    if (h.nano_repair && ++this.nanoN >= N.nano.every) { this.nanoN = 0; if (this.core.hp < this.core.maxHp) this._heal(this.core.maxHp * N.nano.heal, 'nano'); }
    if (h.arc_storm && e.killBy === 'zap' && this.time >= this.forkT) { this.forkT = this.time + N.arcStorm.gap; this._forks.push({ x: x, y: y }); }
    if (h.bounty && (e.elite || big(e))) this.rushT = N.bounty.sec;
  };

  // ── 오버클럭을 쓸 때 ──
  P._cardOc = function (id) {
    var k, o;
    if (!this.has.oc_sync) return;
    for (k in this.oc) { o = this.oc[k]; if (k !== id && o.cd > 0) o.cd *= 1 - N.sync.cut; }
    this._ev({ t: 'sync', id: id });
  };
  // 발열이 끝까지 찼을 때 한 웨이브에 한 번 대신 덜어 낸다
  P._spill = function () {
    if (!this.has.load_balancer || this.spillW === this.wave) return false;
    this.spillW = this.wave; this.heat = N.balancer.to; this._ev({ t: 'spill' }); return true;
  };

  // ── 늘 도는 것: 중력 함정과 미끼 서버 ──
  P._stepMoreCards = function () {
    var h = this.has, i, e, d, k, f, w, s, idle = this.outroT > 0 || this.clearT > 0;
    if (this.rushT > 0) this.rushT -= DT;
    if (this._forks.length) { s = this._forks; this._forks = []; for (i = 0; i < s.length; i++) this._zap(s[i].x, s[i].y, N.arcStorm.n, N.arcStorm.jump, this.damage() * N.arcStorm.dmg, 0.9, 'arc_storm'); }
    if (h.gravity_well && !idle && !this.pit && (this.pitT -= DT) <= 0) {
      d = this._dense(0, 0, N.pit.range, N.pit.r * 0.7);
      if (d && d.n >= 3) { this.pit = { x: d.x, y: d.y, r: N.pit.r, t: 0, dur: N.pit.dur }; this.pitT = N.pit.every; this._ev({ t: 'pit', x: d.x, y: d.y, r: N.pit.r, dur: N.pit.dur }); }
    }
    if ((w = this.pit)) {
      w.t += DT;
      for (i = 0; i < this.enemies.length; i++) {
        e = this.enemies[i]; if (e.dead || e.hidden || still(e)) continue;
        d = hyp(w.x - e.b.x, w.y - e.b.y); if (d > w.r || d < 1) continue;
        f = N.pit.speed * Math.min(1, d / 70); this._steer(e, (w.x - e.b.x) / d * f, (w.y - e.b.y) / d * f, N.pit.pull);
      }
      if (w.t >= w.dur) { this.pit = null; this._ev({ t: 'pitEnd', x: w.x, y: w.y, r: w.r }); this._blasts.push({ x: w.x, y: w.y, r: w.r * 0.7, dmg: this.damage() * N.pit.dmg, push: 60, kind: 'pit' }); }
    }
    if (h.honeypot && !idle && !this.honey && (this.honeyT -= DT) <= 0) {
      d = this._dense(0, 0, 900, 200);
      if (d) { k = Math.atan2(d.y, d.x) + 0.5; this.honey = { x: Math.cos(k) * N.honey.at, y: Math.sin(k) * N.honey.at, r: N.honey.r, t: 0, dur: N.honey.dur }; this.honeyT = N.honey.every; this._ev({ t: 'honey', x: this.honey.x, y: this.honey.y, r: N.honey.r, dur: N.honey.dur }); }
    }
    if ((w = this.honey) && (w.t += DT) >= w.dur) { this.honey = null; this._ev({ t: 'honeyEnd', x: w.x, y: w.y, r: N.honey.boom }); this._blasts.push({ x: w.x, y: w.y, r: N.honey.boom, dmg: this.damage() * N.honey.dmg, push: 260, kind: 'honey' }); }
  };
  // 미끼 서버에 홀린 적은 코어 대신 미끼 둘레로 몰린다. 몰고 갔으면 true
  P._lured = function (e, sp, acc) {
    var w = this.honey, dx, dy, d; if (!w || still(e) || e.type === 'crawler') return false;
    dx = w.x - e.b.x; dy = w.y - e.b.y; d = hyp(dx, dy) || 1; if (d > w.r) return false;
    if (d < 46) this._steer(e, -dy / d * sp * 0.6, dx / d * sp * 0.6, acc); else this._steer(e, dx / d * sp, dy / d * sp, acc);
    e.a = Math.atan2(dy, dx); return true;
  };
  P._cardState = function () { this.plasmaN = this.waveN = this.nanoN = 0; this.forkT = 0; this._forks = []; this.rushT = 0; this.spillW = -1; this.pit = null; this.pitT = 2; this.honey = null; this.honeyT = 3; };

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
