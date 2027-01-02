(function (PG) {
  'use strict';
  var P = PG.Sim.prototype, E = PG.ENEMIES, DT = PG.C.DT, TAU = Math.PI * 2;
  E.kraken_boss = Object.assign({}, E.zero_day_boss, { name: '\uD06C\uB77C\uCF04 \uBD07\uB137', sheet: 'kraken_boss' });
  E.kraken_arm = Object.assign({}, E.chernobyl_chip, { name: '\uD06C\uB77C\uCF04 \uD314', sheet: 'cipher', r: 28, mass: 8, ai: '_chipMove' });
  PG.HURT_SRC.kraken_shot = 'kraken_boss';
  var spawn = P._spawn, stepBoss = P._stepBoss, hurt = P._hurt, die = P._die, phase = P._stepPhase;
  P._spawn = function (type) {
    var e = spawn.apply(this, arguments);
    if (type === 'kraken_boss') {
      this.boss = e; e.bossT = 0; e.next = 3; e.wind = 0; e.attacks = 0; e.arms = []; e.cut = 0; e.reborn = false;
      e.variant = !!this.waveDef().bossVariant;
      this._ev({ t: 'bossSpawn', type: e.type, x: e.b.x, y: e.b.y });
    }
    return e;
  };
  P._krakenRise = function (e, count) {
    if (!count) return;
    e.risePending = (e.risePending || 0) + count; e.riseT = 1.5;
    this._ev({ t: 'krakenWarn', x: e.b.x, y: e.b.y, a: e.a, left: e.riseT, rise: true });
  };
  P._stepBoss = function (e, d, ux, uy, gap, dt) {
    if (e.type !== 'kraken_boss') return stepBoss.apply(this, arguments);
    e.bossT += DT; e.a = Math.atan2(uy, ux);
    this._steer(e, ux * (d > 700 ? e.def.speed : d < 560 ? -e.def.speed : 0), uy * (d > 700 ? e.def.speed : d < 560 ? -e.def.speed : 0), e.def.acc);
    // 보스가 바라보는 쪽에서 코어의 양옆으로 벌린다. 몸이 가까울 때는 팔 끝이 몸에 묻히지 않게 한다.
    var radius = Math.max(180, Math.min(d - 200, 430 - e.bossT * 4));
    var spread = 0.47 + 0.035 * Math.sin(e.bossT * 0.8);
    if (e.b.inside && !e.armsMade) {
      e.armsMade = true;
      for (var i = 0; i < 6; i++) {
        var a = e.a + Math.PI + (i - 2.5) * spread;
        var q = this._spawn('kraken_arm', Math.cos(a) * radius, Math.sin(a) * radius);
        q.owner = e.id; q.slot = i; q.hp = q.maxHp = e.maxHp * 0.08; q.b.inside = true; e.arms.push(q.id); this.waveTotal++;
      }
    }
    for (var j = 0; j < e.arms.length; j++) {
      var arm = this._byId(e.arms[j]); if (!arm || arm.dead) continue;
      var angle = e.a + Math.PI + (arm.slot - 2.5) * spread;
      this._steer(arm, (Math.cos(angle) * radius - arm.b.x) * 2, (Math.sin(angle) * radius - arm.b.y) * 2, 1000);
      arm.a = angle + Math.PI;
    }
    if (e.riseT > 0 && (e.riseT -= DT) <= 1e-9) {
      var countRise = e.risePending; e.risePending = 0;
      for (var n = 0; n < countRise && this.enemies.length < PG.LIMIT; n++) {
        var ra = n * TAU / countRise, bot = this._spawn('spam_bot', Math.cos(ra) * 400, Math.sin(ra) * 400);
        bot.b.inside = true; this.waveTotal++;
      }
    }
    if (e.inkT > 0) e.inkT -= DT;
    if (e.wind > 0) {
      e.wind -= DT;
      if (e.wind <= 1e-9) {
        e.wind = 0; e.attacks++; e.next = e.variant ? 2.8 : 3.8;
        var count = 3 + e.phase * 2 + (e.variant ? 2 : 0);
        for (var k = 0; k < count; k++) this._ping(e.b.x, e.b.y, e.a + (k - (count - 1) / 2) * 0.14, 300, e.dmg * 0.25, 'kraken_shot');
        if (e.phase >= 1) {
          e.inkT = 4;
          e.inkX = (e.b.x + this.core.b.x) / 2;
          e.inkY = (e.b.y + this.core.b.y) / 2;
          if (this.current && !this.current.phase) this.current.t = 0;
        }
        this._ev({ t: 'krakenAttack', x: e.b.x, y: e.b.y, phase: e.phase });
      }
    } else if ((e.next -= DT) <= 0) {
      e.wind = 1.5; this._ev({ t: 'krakenWarn', x: e.b.x, y: e.b.y, a: e.a, left: e.wind });
    }
  };
  P._stepPhase = function () {
    var e = this.boss;
    if (!e || e.type !== 'kraken_boss') return phase.apply(this, arguments);
    var next = e.hp <= e.maxHp / 3 ? 2 : e.hp <= e.maxHp * 2 / 3 ? 1 : 0;
    if (next > e.phase) {
      e.phase = next; this._ev({ t: 'bossPhase', phase: next, type: e.type, x: e.b.x, y: e.b.y });
      if (next === 2 && !e.reborn) {
        e.reborn = true;
        this._krakenRise(e, e.cut);
      }
    }
  };
  P._hurt = function (e, damage, opt) {
    if (e.type === 'kraken_boss' && e.armsMade) damage *= e.cut >= 6 ? 2 : 0.25;
    return hurt.call(this, e, damage, opt);
  };
  P._die = function (e) {
    if (e.type === 'kraken_arm' && this.boss && this.boss.id === e.owner && !this.boss.dead) {
      this.boss.cut++; this._ev({ t: 'krakenCut', x: e.b.x, y: e.b.y, id: e.id });
      if (this.boss.phase === 2 && this.enemies.length < PG.LIMIT) {
        this._krakenRise(this.boss, 1);
      }
    }
    if (e.type === 'kraken_boss') {
      for (var i = 0; i < this.enemies.length; i++) {
        var arm = this.enemies[i]; if (arm.type === 'kraken_arm' && arm.owner === e.id) { arm.dead = true; this.world.removeBody(arm.b); }
      }
    }
    return die.apply(this, arguments);
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
