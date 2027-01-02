/* 패킷 가드 — 스테이지 2부터 풀리는 패치(카드)의 규칙. PG.Sim에 덧붙인다. 값은 PG.CARD_NUM */
(function (PG) {
  'use strict';
  var C = PG.C, DT = C.DT, P = PG.Sim.prototype, N = PG.CARD_NUM, hyp = PG.Sim.util.hyp;
  function big(e) { return e.def.mass >= 8; }
  function still(e) { return big(e) || e.def.block || e.own || e.type === 'cipher' || e.type === 'root_node'; } // 끌거나 꾀지 못하는 적

  // 지금 나올 수 있는 카드인지: 스테이지(from)와 먼저 있어야 하는 것(need 가운데 하나)
  P.cardOpen = function (c) {
    var self = this;
    return !this.has[c.id] && (!c.vaccine || this.vaccines.length < 2) && (c.tier === 'rare' || c.tier === 'epic' || (c.from || 1) <= Math.floor((this.wave + 1) / PG.STAGE_LEN) + 1) &&
      (!c.need || c.need.some(function (id) { return self.has[id] || self.arm(id); }));
  };
  // 표시 등급과 독립된 기존 추첨 가중치. 2단 이후 패치는 두 배.
  P._cardWeight = function (c) { return (c.weight || 1) * (c.from > 1 ? 2 : 1); };
  P._drawCard = function (pool) {
    var i, sum = 0, r; for (i = 0; i < pool.length; i++) sum += this._cardWeight(pool[i]);
    r = this.rand() * sum; for (i = 0; i < pool.length - 1; i++) if ((r -= this._cardWeight(pool[i])) < 0) return i;
    return pool.length - 1;
  };

  var tiers = ['common', 'rare', 'epic', 'legend'];
  P._dropPool = function () {
    var self = this, arms = this.lab ? [] : PG.WEAPONS.filter(function (w) { return w.kind === 'wpn' && self.canArm(w.id); });
    return !this.lab && !this.arms.length ? arms : arms.concat(PG.CARDS.filter(function (c) { return self.cardOpen(c); }));
  };
  P._dropRates = function (pool) {
    var raw = PG.dropRate(this.wave + 1), out = { common: 0, rare: 0, epic: 0, legend: 0 };
    tiers.forEach(function (tier, i) {
      var j = i;
      while (j >= 0 && !pool.some(function (c) { return c.tier === tiers[j]; })) j--;
      if (j < 0) { j = i + 1; while (j < tiers.length && !pool.some(function (c) { return c.tier === tiers[j]; })) j++; }
      if (j < tiers.length) out[tiers[j]] += raw[tier];
    });
    return out;
  };
  P._mates = function (w) {
    var own = this.arms;
    return PG.WEAPONS.some(function (v) { return v.kind === 'evo' && v.from.indexOf(w.id) >= 0 && own.some(function (t) { return t.id !== w.id && v.from.indexOf(t.id) >= 0; }); });
  };
  P._dropPlans = function () {
    var self = this, pool = this._dropPool(), arms = pool.filter(function (c) { return c.kind === 'wpn'; }), cards = pool.filter(function (c) { return c.kind !== 'wpn'; });
    var evo = !this.lab && PG.WEAPONS.some(function (w) { return w.kind === 'evo' && self.canArm(w.id); });
    function plan(n) {
      var spaces = 3 - (evo ? 1 : 0), w = Math.min(arms.length, Math.max(0, n - (evo ? 1 : 0))), c = Math.min(cards.length, spaces - w);
      w = Math.min(arms.length, spaces - c);
      return { arms: arms, cards: cards, w: w, c: c, evo: evo };
    }
    if (!this.lab && !this.arms.length) return [plan(3)];
    if (this.lab) return [plan(0)];
    return [plan(1), plan(2)];
  };
  P._tierWeight = function (c, favor) { return this._cardWeight(c) * (favor && this._mates(c) ? PG.MATE_WEIGHT : 1); };
  // 상자에서 확정 카드(합체·진화, 짝 촉매 하나)를 빼고 무작위로 뽑는 칸의 평균 등급 확률. 그런 칸이 없으면 null. 난수를 쓰지 않는다
  P._chestRates = function () {
    var self = this, pool = this._chestPool(), left = 3 - Math.min(3, this._combinations().length), out = { common: 0, rare: 0, epic: 0, legend: 0 };
    var paired = left ? pool.filter(function (c) { return c.paired; }) : [], sum = 0, count = tiers.map(function (t) { return pool.filter(function (c) { return c.tier === t; }).length; });
    var limits = left ? this._sureLimits(pool) : [];
    if (limits.length) left--;
    if (!left) return null;
    if (paired.length) left--;
    left = Math.min(left, pool.length - (paired.length ? 1 : 0) - (limits.length ? 1 : 0));
    if (!left) return null;
    function visit(count, n, chance) { // 등급마다 남은 장수만 알면 된다
      if (!n) return;
      var rates = self._dropRates(tiers.filter(function (t, i) { return count[i] > 0; }).map(function (t) { return { tier: t }; }));
      tiers.forEach(function (t, i) { if (rates[t]) { out[t] += chance * rates[t] / left; visit(less(count, i), n - 1, chance * rates[t] / 100); } });
    }
    function less(count, i) { var c = count.slice(); c[i]--; return c; }
    paired.forEach(function (c) { sum += self._cardWeight(c); });
    (limits.length ? limits : [null]).forEach(function (l) {
      var start = l ? less(count, tiers.indexOf(l.tier)) : count, share = 1 / (limits.length || 1);
      if (!paired.length) visit(start, left, share);
      else paired.forEach(function (c) { visit(less(start, tiers.indexOf(c.tier)), left, share * self._cardWeight(c) / sum); });
    });
    return out;
  };
  P.dropRate = function () {
    if (this.state === 'chest') return this._chestRates(); // 상자는 카드와 뽑는 곳이 다르다
    var self = this, totals = { common: 0, rare: 0, epic: 0, legend: 0 }, plans = this._dropPlans();
    function visit(pool, left, chance, sum, favor) {
      if (!left || !pool.length) { for (var t in totals) totals[t] += chance * sum[t]; return; }
      var rates = self._dropRates(pool), sums = {};
      pool.forEach(function (c) { sums[c.tier] = (sums[c.tier] || 0) + self._tierWeight(c, favor); });
      pool.forEach(function (c, i) {
        var p = rates[c.tier] / 100 * self._tierWeight(c, favor) / sums[c.tier], next = Object.assign({}, sum);
        next[c.tier]++; visit(pool.slice(0, i).concat(pool.slice(i + 1)), left - 1, chance * p, next, favor);
      });
    }
    plans.forEach(function (p) {
      var denom = p.w + p.c, zero = { common: 0, rare: 0, epic: 0, legend: 0 }, armCounts = Object.assign({}, zero), cardCounts = Object.assign({}, zero);
      if (!denom) return;
      var saved = totals; totals = armCounts; visit(p.arms, p.w, 1, zero, true); totals = cardCounts; visit(p.cards, p.c, 1, zero, false); totals = saved;
      for (var t in totals) totals[t] += (armCounts[t] + cardCounts[t]) * 100 / denom / plans.length;
    });
    return totals;
  };
  P._drawTier = function (pool, favor) {
    var rates = this._dropRates(pool), roll = this.rand() * 100, tier = tiers[tiers.length - 1];
    for (var i = 0; i < tiers.length; i++) if ((roll -= rates[tiers[i]]) < 0) { tier = tiers[i]; break; }
    var self = this, eligible = pool.filter(function (c) { return c.tier === tier; }), sum = 0;
    eligible.forEach(function (c) { sum += self._tierWeight(c, favor); });
    roll = this.rand() * sum;
    for (i = 0; i < eligible.length - 1; i++) if ((roll -= this._tierWeight(eligible[i], favor)) < 0) break;
    return pool.indexOf(eligible[i]);
  };

  // 플라즈마 포탑의 불길: 상한이면 가장 오래된 것부터 끝낸다. 상한은 본편에서 겹치는 수보다 크다
  P._turretFire = function (x, y) {
    var K = N.plasmaTurret, own = this.fields.filter(function (f) { return f.src === 'plasma_turret'; }), old = own[0];
    if (own.length >= K.max) { this.fields.splice(this.fields.indexOf(old), 1); this._ev({ t: 'fieldEnd', kind: old.kind, x: old.x, y: old.y, r: old.r, n: old.n }); }
    this._field('burn', x, y, K, this.damage() * K.dmg * this._catMul('plasma_turret'), false, false, 'plasma_turret');
  };

  // ── 탄이 맞을 때 ──
  P._cardHit = function (p, e, x, y, crit) {
    var u = p.ud, h = this.has, i, a, sp, q;
    if (u.ember) this._ember(u, x, y);
    if (u.kind !== 'packet' && u.kind !== 'rail' && u.kind !== 'drone') return;
    if (h.cryo_loop && !e.dead) this._chill(e, N.cryoLoop.chill * this._catMul('cryo_loop'));
    if (u.kind === 'drone') return;
    if (h.cryo_line && crit) { for (i = 0; i < this.enemies.length; i++) { q = this.enemies[i]; if (!q.dead && !q.hidden && hyp(q.b.x - x, q.b.y - y) < 80 + q.b.r) this._chill(q, 35); } this._ev({ t: 'cryoLine', x: x, y: y, r: 80 }); }
    if (h.exploit_scan && !e.dead && (e.scan = (e.scan || 0) + 1) >= N.exploit.hits) {
      e.scan = 0; this._ev({ t: 'exploit', x: e.b.x, y: e.b.y, r: e.b.r, id: e.id });
      this._hurt(e, this.damage() * N.exploit.mul, { x: x, y: y, crit: true, kind: 'exploit', src: 'exploit_scan' });
    }
    if (h.plasma_turret && ++this.plasmaN >= N.plasmaTurret.every) { this.plasmaN = 0; this._turretFire(x, y); }
    if (h.packet_split && !u.split) {
      a = Math.atan2(p.vy, p.vx); sp = PG.CORE.shotSpeed;
      for (i = -1; i < 2; i += 2) {
        q = this.world.addShot({ x: x, y: y, vx: Math.cos(a + i * N.split.fan) * sp, vy: Math.sin(a + i * N.split.fan) * sp, r: 5, mask: p.mask, arcMask: 0, pierce: 0, bounces: h.ricochet ? 1 : 0, life: N.split.life,
          ud: { side: 'ally', kind: u.kind, dmg: u.dmg * N.split.dmg * this._catMul('packet_split'), crit: false, tid: 0, split: true, src: 'packet_split' } });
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
    if (!p.ud.ricochetBoosted) {
      p.ud.dmg *= this._catMul('ricochet');
      p.ud.ricochetBoosted = true;
    }
  };

  // ── 처치할 때 ──
  P._bountyMul = function (e) { return (this.has.bounty && (e.elite || big(e)) ? N.bounty.gold : 1) * (this.waveDef().killRate || 1); };
  P._cardKill = function (e, x, y) {
    var h = this.has;
    if (this.outroT > 0) return;
    if (h.shockwave && ++this.waveN >= N.shock.every) {
      this.waveN = 0; this._ev({ t: 'shock', x: x, y: y, r: N.shock.r });
      this._blasts.push({ x: x, y: y, r: N.shock.r, dmg: this.damage() * N.shock.dmg * this._catMul('shockwave'), push: N.shock.push, kind: 'shock', skip: e, src: 'shockwave' });
    }
    if (h.nano_repair && ++this.nanoN >= N.nano.every) { this.nanoN = 0; if (this.core.hp < this.core.maxHp) this._heal(this.core.maxHp * N.nano.heal, 'nano'); }
    if (h.arc_storm && e.killBy === 'zap' && this.time >= this.forkT) { this.forkT = this.time + N.arcStorm.gap; this._forks.push({ x: x, y: y }); }
    if (h.bounty && (e.elite || big(e))) this.rushT = N.bounty.sec;
  };

  // ── 오버클럭을 쓸 때 ──
  P._cardOc = function (id) {
    var k, o;
    if (!this.has.oc_sync) return;
    for (k in this.oc) {
      if (k === id) continue;
      o = this.oc[k];
      if (k === 'firewall') {
        o.recharge *= 1 - N.sync.cut;
        o.cd = o.charges ? 0 : o.recharge;
      } else if (o.cd > 0) o.cd *= 1 - N.sync.cut;
    }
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
      if (w.t >= w.dur) { this.pit = null; this._ev({ t: 'pitEnd', x: w.x, y: w.y, r: w.r }); this._blasts.push({ x: w.x, y: w.y, r: w.r * 0.7, dmg: this.damage() * N.pit.dmg, push: 60, kind: 'pit', src: 'gravity_well' }); }
    }
    if (h.honeypot && !idle && !this.honey && (this.honeyT -= DT) <= 0) {
      d = this._dense(0, 0, 900, 200);
      if (d) { k = Math.atan2(d.y, d.x) + 0.5; this.honey = { x: Math.cos(k) * N.honey.at, y: Math.sin(k) * N.honey.at, r: N.honey.r, t: 0, dur: N.honey.dur }; this.honeyT = N.honey.every; this._ev({ t: 'honey', x: this.honey.x, y: this.honey.y, r: N.honey.r, dur: N.honey.dur }); }
    }
    if ((w = this.honey) && (w.t += DT) >= w.dur) { this.honey = null; this._ev({ t: 'honeyEnd', x: w.x, y: w.y, r: N.honey.boom }); this._blasts.push({ x: w.x, y: w.y, r: N.honey.boom, dmg: this.damage() * N.honey.dmg, push: 260, kind: 'honey', src: 'honeypot' }); }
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
