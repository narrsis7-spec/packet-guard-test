/* 패킷 가드 — 백신 장착과 전투 효과 */
(function (PG) {
  'use strict';
  var P = PG.Sim.prototype, DT = PG.C.DT, G = PG.G;
  var addCard = P._addCard, startWave = P._startWave, step = P.step;
  var hurt = P._hurt, contact = P._onContact, coreHit = P._coreHit, onHit = P._onHit, debuff = P._bossDebuff, die = P._die;
  var V = PG.VACCINE = { capsuleEvery: 10, capsuleCount: 3, capsuleTime: 2.5, capsuleRange: 450,
    sentryRange: 260, sentryDamage: 1.1, immunity: 6, vcoreCooldown: 20, vcoreHeal: 0.04,
    scanEvery: 12, scanDuration: 4, scanDamage: 1.5, shield: 0.5, reflectLimit: 8, eliteChance: 0.25, cap: 3, cooldown: 1, bossDamage: 0.08, damage: 0.3, freeze: 3, heal: 0.2, invulnerable: 1.5 };

  P._addCard = function (id) {
    var card = PG.card(id);
    if (card && card.vaccine && this.vaccines.length >= 2) return false;
    if (!addCard.call(this, id)) return false;
    if (card && card.vaccine) {
      this.vaccines.push(id);
      if (id === 'vac_goldguard') this.vaccineState.shield = this.core.maxHp * V.shield;
      this._ev({ t: 'vaccineEquip', id: id });
    }
    return true;
  };

  P._startWave = function (n) {
    var result = startWave.call(this, n);
    if (this.has.vac_goldguard) {
      this.vaccineState.shield = this.core.maxHp * V.shield;
      this.vaccineState.shots = [];
      this.vaccineState.blocked = 0;
    }
    return result;
  };

  P._vaccineLimits = function () {
    // 본편을 넘어 이어 하는 무한은 무한 모드와 같은 규칙이다.
    return this.wave < this.mainWaves && PG.DIFFS && PG.DIFFS[this.diff] ? PG.DIFFS[this.diff].vaccine : { eliteChance: V.eliteChance, stageCap: Infinity, chestWeight: 1, cap: V.cap };
  };

  P._vaccineAvailable = function () {
    var p = this.vaccinePatch, stage = Math.floor(this.wave / PG.STAGE_LEN), limits = this._vaccineLimits();
    if (p.stage !== stage) { p.stage = stage; p.stageGained = 0; } // stage가 없는 옛 저장도 여기서 0부터 센다
    return p.count < limits.cap && p.stageGained < limits.stageCap;
  };

  P._vaccineGain = function (reason) {
    var p = this.vaccinePatch, limits = this._vaccineLimits();
    if (reason !== 'hardware') {
      this._vaccineAvailable();
      if (p.stageGained >= limits.stageCap) return false;
      if (p.count >= limits.cap) {
        if (reason === 'boss' || reason === 'supply') { p.pending++; p.stageGained++; }
        return false;
      }
      p.stageGained++;
    }
    p.count++; p.gained++; p.lastGainWave = this.wave;
    this._ev({ t: 'vaccineGain', reason: reason, count: p.count });
    return true;
  };

  P._vaccineRoll = function (e) {
    var p = this.vaccinePatch, limits = this._vaccineLimits();
    if (e.def.boss) return this._vaccineGain('boss');
    if (!this._vaccineAvailable() || !e.elite) return false;
    var seed = (this.seed ^ Math.imul(this.wave + 1, 0x9e3779b9) ^ Math.imul(++p.rollIndex, 0x85ebca6b)) >>> 0;
    return PG.rng(seed)() < limits.eliteChance && this._vaccineGain('elite');
  };

  P.useVaccine = function () {
    if (!this._useVaccine('use')) return false;
    this._flush();
    this._stepPhase();
    this._count();
    return true;
  };

  P._useVaccine = function (reason) {
    var p = this.vaccinePatch, c = this.core, self = this;
    if (!p.count || this.state !== 'fight' || this.outroT > 0 || this.clearT > 0 || this.time + 1e-9 < p.cooldownUntil) return false;
    var debuffs = this.boss && this.boss.debuffs || [], shots = 0, enemies = 0;
    if (this.has.vac_sentry) debuffs.forEach(function (d) { self.vaccineState.immune[d.kind] = self.time + V.immunity; });
    debuffs.length = 0;
    if (this.boss && this.boss.type === 'codered_boss') this._restoreCodered(this.boss);
    this.world.shots.forEach(function (shot) { if (shot.ud.side === 'foe' && shot.life > 0) { shot.life = 0; shots++; } });
    this.enemies.slice().forEach(function (e) {
      if (e.dead || e.def.block || e.own) return;
      if (e.def.boss) {
        self._damageHp(e, e.maxHp * V.bossDamage, { kind: 'vaccine' });
        return;
      }
      if (e.hidden) return;
      enemies++;
      if (!e.elite && e.def.mass < 8) { e.hp = 0; e.dead = true; e.killBy = 'vaccine'; e.crit = false; self._dead.push(e); }
      else {
        e.hp -= e.maxHp * V.damage;
        if (e.hp <= 1e-9) { e.hp = 0; e.dead = true; e.killBy = 'vaccine'; e.crit = false; self._dead.push(e); }
        else { e.frozen = Math.max(e.frozen || 0, V.freeze); self._ev({ t: 'freeze', x: e.b.x, y: e.b.y, r: e.b.r, id: e.id, dur: V.freeze }); }
      }
    });
    p.count--; p.used++; p.reasons[reason] = (p.reasons[reason] || 0) + 1; p.cooldownUntil = this.time + V.cooldown;
    if (p.pending > 0 && p.count < this._vaccineLimits().cap) { p.pending--; p.count++; p.gained++; p.lastGainWave = this.wave; this._ev({ t: 'vaccineGain', reason: 'boss', count: p.count }); }
    this._heal(c.maxHp * V.heal, 'vaccine'); this.graceT = Math.max(this.graceT, V.invulnerable);
    this._ev({ t: 'vaccinePatch', reason: reason, count: p.count, enemies: enemies, shots: shots });
    return true;
  };

  P._die = function (e) {
    if (e === this.boss && e.def.boss && !e.signatureRecorded) {
      e.signatureRecorded = true;
      this._signatureEarned[e.type] = (this._signatureEarned[e.type] || 0) + 1;
      this.signatureDB[e.type] = Math.min(5, (this.signatureDB[e.type] || 0) + 1);
    }
    var before = this.enemies.length;
    if ((!this.outroT || this._bossTick === this.tick) && !this.clearT && this.state === 'fight') this._vaccineRoll(e);
    var result = die.apply(this, arguments);
    if (e.killBy === 'vaccine') for (var i = before; i < this.enemies.length; i++) this._freeze(this.enemies[i], V.freeze);
    return result;
  };

  P._bossDebuff = function (kind, slot, seconds) {
    if (this.has.vac_sentry && this.vaccineState.immune[kind] > this.time) return false;
    return debuff.call(this, kind, slot, seconds);
  };

  P._hurt = function (e, amount, options) {
    if (!e.dead && !e.hidden && amount > 0) {
      if (this.has.vac_sentry && e.vaccineSentry) amount *= V.sentryDamage;
      if (this.has.vac_redbear && this.vaccineState.mark === e.id && this.vaccineState.markLeft > 0) {
        this.vaccineState.mark = 0; this.vaccineState.markLeft = 0;
        amount *= V.scanDamage;
        this._ev({ t: 'vaccineActivate', id: 'vac_redbear', target: e.id });
      }
    }
    return hurt.call(this, e, amount, options);
  };

  P._onContact = function (a, b, x, y, impulse) {
    var one = a && a.ud, two = b && b.ud;
    if (one && two && one.vaccineCapture > this.time && two.vaccineCapture > this.time && !one.dead && !two.dead) {
      one.vaccineCapture = two.vaccineCapture = 0;
      this._shatter(one); this._shatter(two);
      this._hurt(one, this.damage() * 0.4, { kind: 'vaccine' });
      this._hurt(two, this.damage() * 0.4, { kind: 'vaccine' });
    }
    return contact.call(this, a, b, x, y, impulse);
  };

  P._onHit = function (p, b, x, y, nx, ny) {
    if (p.ud.side !== 'foe' || b !== this.core.b) return onHit.apply(this, arguments);
    this._vaccineShot = p;
    try { return onHit.apply(this, arguments); } finally { delete this._vaccineShot; }
  };

  P._coreHit = function (damage, x, y, source) {
    var state = this.vaccineState, shot = this._vaccineShot;
    if (this.has.vac_goldguard && state.shield > 0 && damage > 0 && this.state === 'fight' &&
        !this.outroT && !this.clearT && !(this.core.shield > 0 || this.graceT > 0)) {
      var absorbed = Math.min(state.shield, damage);
      state.shield -= absorbed; damage -= absorbed;
      if (shot) {
        state.blocked++;
        if (state.shots.length < V.reflectLimit) state.shots.push({ vx: -shot.vx, vy: -shot.vy, dmg: absorbed });
        else state.shots[state.shots.length - 1].dmg += absorbed;
      }
      if (state.shield <= 1e-9) {
        state.shield = 0; state.pending = state.shots; state.shots = [];
        this._ev({ t: 'vaccineReflect', count: state.blocked });
      }
      if (damage <= 0) return;
    }
    return coreHit.call(this, damage, x, y, source);
  };

  function vaccineStep(sim) {
    var s = sim.vaccineState, i, e, d, list, ids, target;
    if (s.pending && s.pending.length) {
      for (i = 0; i < s.pending.length; i++) {
        e = s.pending[i];
        sim.world.addShot({ x: 0, y: 0, vx: e.vx, vy: e.vy, r: 6, mask: G.ENEMY | G.BOSS | G.CIPHER,
          arcMask: 0, life: 3, ud: { side: 'ally', kind: 'vaccine', dmg: e.dmg, crit: false, tid: 0 } });
      }
      s.pending = [];
    }
    if (s.vcore > 0) s.vcore = Math.max(0, s.vcore - DT);
    if (s.markLeft > 0 && (s.markLeft -= DT) <= 0) { s.markLeft = 0; s.mark = 0; }
    if (sim.has.vac_sentry) {
      for (i = 0; i < sim.enemies.length; i++) {
        e = sim.enemies[i]; d = Math.hypot(e.b.x, e.b.y);
        var marked = !e.dead && !e.hidden && d <= V.sentryRange;
        if (marked && !e.vaccineSentry) sim._ev({ t: 'vaccineMark', id: 'vac_sentry', target: e.id });
        e.vaccineSentry = marked;
      }
    }
    if (sim.has.vac_vcore && !s.vcore && sim.boss && sim.boss.debuffs && sim.boss.debuffs.length) {
      var count = sim.boss.debuffs.length;
      sim.boss.debuffs.length = 0; s.vcore = V.vcoreCooldown;
      sim._heal(sim.core.maxHp * V.vcoreHeal, 'vaccine');
      sim._ev({ t: 'vaccineCleanse', id: 'vac_vcore', count: count });
    }
    if (sim.has.vac_capsule && (s.capsule -= DT) <= 0) {
      list = sim.enemies.filter(function (q) {
        return !q.dead && !q.hidden && !q.def.boss && !q.def.block && !q.own &&
          q.def.mass < 8 && Math.hypot(q.b.x, q.b.y) <= V.capsuleRange;
      }).sort(function (a, b) { return Math.hypot(a.b.x, a.b.y) - Math.hypot(b.b.x, b.b.y) || a.id - b.id; }).slice(0, V.capsuleCount);
      if (list.length) {
        ids = [];
        for (i = 0; i < list.length; i++) { e = list[i]; sim._freeze(e, V.capsuleTime); e.vaccineCapture = sim.time + V.capsuleTime; ids.push(e.id); }
        sim._ev({ t: 'vaccineCapture', id: 'vac_capsule', targets: ids });
        s.capsule = V.capsuleEvery;
      } else s.capsule = 0;
    }
    if (sim.has.vac_redbear && (s.redbear -= DT) <= 0) {
      target = sim.boss && !sim.boss.dead && !sim.boss.hidden ? sim.boss : null;
      if (!target) for (i = 0; i < sim.enemies.length; i++) {
        e = sim.enemies[i]; if (e.dead || e.hidden || e.def.block) continue;
        if (!target || e.def.mass > target.def.mass) target = e;
      }
      if (target) {
        s.mark = target.id; s.markLeft = V.scanDuration; s.redbear = V.scanEvery;
        s.markAngle = (s.markAngle + Math.PI / 2) % (Math.PI * 2);
        sim._ev({ t: 'vaccineMark', id: 'vac_redbear', target: target.id, angle: s.markAngle });
      } else s.redbear = 0;
    }
  }

  P.step = function () {
    if (this.state !== 'fight') return step.apply(this, arguments);
    var old = this.boss && this.boss.debuffs ? this.boss.debuffs.map(function (d) { return d.kind; }) : [];
    if (this.vaccines.length) vaccineStep(this);
    var result = step.apply(this, arguments), now = this.boss && this.boss.debuffs || [];
    if (this.has.vac_sentry) for (var i = 0; i < old.length; i++)
      if (!now.some(function (d) { return d.kind === old[i]; })) this.vaccineState.immune[old[i]] = this.time + V.immunity;
    return result;
  };
})(globalThis.PG = globalThis.PG || {});
