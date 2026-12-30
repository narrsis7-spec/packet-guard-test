/* 패킷 가드 — 백신 장착과 전투 효과 */
(function (PG) {
  'use strict';
  var P = PG.Sim.prototype, DT = PG.C.DT, G = PG.G;
  var addCard = P._addCard, startWave = P._startWave, step = P.step;
  var hurt = P._hurt, contact = P._onContact, coreHit = P._coreHit, onHit = P._onHit, debuff = P._bossDebuff, die = P._die;
  var shop = P.shop, buy = P.buy;
  var V = PG.VACCINE = { capsuleEvery: 10, capsuleCount: 3, capsuleTime: 2.5, capsuleRange: 450,
    sentryRange: 260, sentryDamage: 1.1, immunity: 6, vcoreCooldown: 20, vcoreHeal: 0.04,
    scanEvery: 12, scanDuration: 4, scanDamage: 1.5, shield: 0.5, reflectLimit: 8, patchCost: 80, patchRange: 300, patchTime: 3 };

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
    if (PG.WAVES[n].boss && this.vaccinePatch.grantWave !== n) {
      this.vaccinePatch.count = Math.min(2, this.vaccinePatch.count + 1);
      this.vaccinePatch.bought = false;
      this.vaccinePatch.grantWave = n;
    }
    if (this.has.vac_goldguard) {
      this.vaccineState.shield = this.core.maxHp * V.shield;
      this.vaccineState.shots = [];
      this.vaccineState.blocked = 0;
    }
    return result;
  };

  P.vaccineInfo = function () {
    var p = this.vaccinePatch, active = this.state === 'fight' && !this.outroT && !this.clearT;
    var bossWave = !!PG.WAVES[this.wave].boss, cost = V.patchCost;
    var why = !active ? 'closed' : !bossWave ? 'wave' : p.bought ? 'bought' : p.count >= 2 ? 'full' :
      !Number.isFinite(this.gold) || this.gold > Number.MAX_SAFE_INTEGER || this.gold + 1e-8 < cost ? 'gold' : '';
    return { count: p.count, cost: cost, canBuy: !why, canUse: active && p.count > 0, why: why };
  };

  P.vaccineAction = function () {
    var info = this.vaccineInfo(), use = info.count > 0;
    return { mode: use ? 'use' : 'buy', count: info.count, cost: use ? 0 : info.cost, ok: use ? info.canUse : info.canBuy, why: use && !info.canUse ? 'closed' : use ? '' : info.why };
  };
  P.vaccineNow = function () { var action = this.vaccineAction(); return action.ok && (action.mode === 'use' ? this.useVaccine() : this.buy('vaccine')); };

  P.shop = function () {
    var rows = shop.apply(this, arguments), info = this.vaccineInfo();
    rows.push({ id: 'vaccine', name: '긴급 백신 패치', cost: info.cost, ok: info.canBuy, why: info.why, n: +this.vaccinePatch.bought });
    return rows;
  };

  P.buy = function (id) {
    if (id !== 'vaccine') return buy.apply(this, arguments);
    var info = this.vaccineInfo();
    if (!info.canBuy) return false;
    this.gold = Math.max(0, this.gold - info.cost);
    this.vaccinePatch.count++; this.vaccinePatch.bought = true;
    this._ev({ t: 'buy', id: id, cost: info.cost, n: 1 });
    return true;
  };

  function capturePatch(sim) {
    var left = sim.vaccinePatch.captureLeft, ids = [];
    if (!(left > 0)) return ids;
    sim.enemies.forEach(function (e) {
      if (e.dead || e.hidden || e.def.boss || e.def.block || e.own || e.def.mass >= 8 ||
          Math.hypot(e.b.x, e.b.y) > V.patchRange) return;
      if (!(e.frozen > 0)) { sim._freeze(e, left); ids.push(e.id); }
      else e.frozen = Math.max(e.frozen, left);
    });
    return ids;
  }

  P.useVaccine = function () {
    if (!this.vaccineInfo().canUse) return false;
    var p = this.vaccinePatch, debuffs = this.boss && this.boss.debuffs || [];
    if (this.has.vac_sentry) for (var i = 0; i < debuffs.length; i++) this.vaccineState.immune[debuffs[i].kind] = this.time + V.immunity;
    debuffs.length = 0;
    p.count--; p.captureLeft = V.patchTime;
    this._ev({ t: 'vaccinePatch', count: p.count, targets: capturePatch(this) });
    return true;
  };

  P._die = function (e) {
    if (e === this.boss && e.def.boss && !e.signatureRecorded) {
      e.signatureRecorded = true;
      this._signatureEarned[e.type] = (this._signatureEarned[e.type] || 0) + 1;
      this.signatureDB[e.type] = Math.min(5, (this.signatureDB[e.type] || 0) + 1);
    }
    return die.apply(this, arguments);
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
    if (this.vaccinePatch.captureLeft > 0) {
      capturePatch(this);
      this.vaccinePatch.captureLeft = Math.max(0, this.vaccinePatch.captureLeft - DT);
    }
    var old = this.boss && this.boss.debuffs ? this.boss.debuffs.map(function (d) { return d.kind; }) : [];
    if (this.vaccines.length) vaccineStep(this);
    var result = step.apply(this, arguments), now = this.boss && this.boss.debuffs || [];
    if (this.has.vac_sentry) for (var i = 0; i < old.length; i++)
      if (!now.some(function (d) { return d.kind === old[i]; })) this.vaccineState.immune[old[i]] = this.time + V.immunity;
    return result;
  };
})(globalThis.PG = globalThis.PG || {});
