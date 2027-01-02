/* 패킷 가드 — 보스 공통 상태 */
(function (PG) {
  'use strict';
  var P = PG.Sim.prototype, spawn = P._spawn, step = P.step, stepBoss = P._stepBoss,
    phase = P._stepPhase, die = P._die, bite = P._bite, hurt = P._hurt, C = PG.C;
  PG.ENEMIES.lovebug_boss = Object.assign({}, PG.ENEMIES.ransom_boss, { name: '러브버그', sheet: 'lovebug_boss', hp: PG.ENEMIES.ransom_boss.hp * 0.5 });
  PG.ENEMIES.love_real = Object.assign({}, PG.ENEMIES.spam_bot, { name: '진짜 봉투', sheet: 'love_real', hp: 40, speed: 80, r: 25, mass: 3, gold: 20, ai: '_loveMove' });
  PG.ENEMIES.love_fake = Object.assign({}, PG.ENEMIES.love_real, { name: '가짜 봉투', sheet: 'love_fake', gold: 0 });
  PG.ENEMIES.lovebug_mini = Object.assign({}, PG.ENEMIES.bug_mini, { ai: '_loveMove' });
  PG.ENEMIES.chernobyl_boss = Object.assign({}, PG.ENEMIES.rootkit_boss, { name: '체르노빌', sheet: 'chernobyl_boss', hp: PG.ENEMIES.rootkit_boss.hp * 0.35 });
  PG.ENEMIES.chernobyl_chip = Object.assign({}, PG.ENEMIES.spam_bot, { name: '약점 칩', sheet: 'cipher', hp: 80, speed: 0, r: 28, mass: 5, dmg: 0, gold: 0, ai: '_chipMove' });
  PG.ENEMIES.chernobyl_minion = Object.assign({}, PG.ENEMIES.spam_bot, { sheet: 'spam_bot', ai: '_loveMove', look: 1.2 });
  PG.ENEMIES.stuxnet_boss = Object.assign({}, PG.ENEMIES.zero_day_boss, { name: '스턱스넷', sheet: 'stuxnet_boss' });
  PG.ENEMIES.stux_control = Object.assign({}, PG.ENEMIES.chernobyl_chip, { name: '숨은 제어기' });
  PG.ENEMIES.wannacry_boss = Object.assign({}, PG.ENEMIES.ransom_boss, { name: '워너크라이', sheet: 'wannacry_boss' });
  PG.ENEMIES.wannacry_key = Object.assign({}, PG.ENEMIES.chernobyl_chip, { name: '열쇠 블록' });
  PG.ENEMIES.wannacry_block = Object.assign({}, PG.ENEMIES.spam_bot, { name: '암호 블록', sheet: 'cipher', hp: 80, speed: 55, r: 25, mass: 3, block: true, gold: 0, ai: '_wannacryBlock' });
  PG.ENEMIES.slammer_boss = Object.assign({}, PG.ENEMIES.ransom_boss, { name: '슬래머', sheet: 'slammer_boss' });
  PG.ENEMIES.slammer_mini = Object.assign({}, PG.ENEMIES.bug_mini, { name: '돌진체', r: 10, speed: 480, acc: 2600, gold: 0, ai: '_slammerMove' });
  PG.ENEMIES.codered_boss = Object.assign({}, PG.ENEMIES.ransom_boss, { name: '코드 레드', sheet: 'codered_boss' });
  PG.ENEMIES.conficker_boss = Object.assign({}, PG.ENEMIES.ransom_boss, { name: '콘피커', sheet: 'conficker_boss' });
  PG.ENEMIES.conficker_replicator = Object.assign({}, PG.ENEMIES.chernobyl_chip, { name: '복제기' });
  PG.ENEMIES.conficker_corpse = Object.assign({}, PG.ENEMIES.chernobyl_chip, { name: '잔해', r: 18 });
  PG.ENEMIES.conficker_minion = Object.assign({}, PG.ENEMIES.spam_bot, { name: '되살아난 졸병', sheet: 'spam_bot', gold: 0 });
  PG.ENEMIES.mirai_boss = Object.assign({}, PG.ENEMIES.ransom_boss, { name: '미라이', sheet: 'mirai_boss' });
  PG.ENEMIES.mirai_device = Object.assign({}, PG.ENEMIES.chernobyl_chip, { name: '장치' });
  PG.HURT_SRC.codered_shard = 'codered_boss';
  PG.HURT_SRC.conficker_shard = PG.HURT_SRC.conficker_minion = 'conficker_boss';
  PG.HURT_SRC.mirai_shard = PG.HURT_SRC.mirai_device_shot = 'mirai_boss';
  PG.HURT_SRC.love_fake = 'lovebug_boss';
  PG.HURT_SRC.lovebug_shard = 'lovebug_boss';
  PG.HURT_SRC.lovebug_mini = 'lovebug_boss';
  PG.HURT_SRC.chernobyl_blast = 'chernobyl_boss';
  PG.HURT_SRC.chernobyl_shard = 'chernobyl_boss';
  PG.HURT_SRC.chernobyl_minion = 'spam_bot';
  PG.HURT_SRC.stuxnet_spin = 'stuxnet_boss';
  PG.HURT_SRC.stuxnet_fragment = 'stuxnet_boss';
  PG.HURT_SRC.wannacry_shard = PG.HURT_SRC.wannacry_block = 'wannacry_boss';
  PG.HURT_SRC.slammer_shard = PG.HURT_SRC.slammer_mini = 'slammer_boss';
  var w = PG.WAVES[4];
  w.title = '러브버그'; w.boss = 'lovebug_boss';
  w.groups = w.groups.map(function (g) { return g.type === 'ransom_boss' ? Object.assign({}, g, { type: 'lovebug_boss' }) : g; });
  w = PG.WAVES[9]; w.title = '체르노빌'; w.boss = 'chernobyl_boss';
  w.groups = w.groups.map(function (g) { return g.type === 'rootkit_boss' ? Object.assign({}, g, { type: 'chernobyl_boss' }) : g; });
  w = PG.WAVES3[4]; w.title = '스턱스넷'; w.boss = 'stuxnet_boss';
  w.groups = w.groups.map(function (g) { return g.type === 'zero_day_boss' ? Object.assign({}, g, { type: 'stuxnet_boss' }) : g; });
  P._spawn = function () {
    var e = spawn.apply(this, arguments);
    if (e.def.boss) e.debuffs = [];
    if (e.type === 'lovebug_boss' || e.type === 'chernobyl_boss' || e.type === 'stuxnet_boss' || e.type === 'wannacry_boss' || e.type === 'slammer_boss' || e.type === 'codered_boss' || e.type === 'conficker_boss' || e.type === 'mirai_boss') {
      this.boss = e; e.next = 4; e.wind = 0; e.attacks = 0; e.bossT = 0;
      if (e.type === 'wannacry_boss' || e.type === 'slammer_boss' || e.type === 'codered_boss' || e.type === 'conficker_boss' || e.type === 'mirai_boss') e.variant = this.wave + 1 >= 55;
      if (this.wave < 15 && PG.DIFFS && PG.DIFFS[this.diff]) e.variant = !!this.waveDef().bossVariant;
      this._ev({ t: 'bossSpawn', type: e.type, x: e.b.x, y: e.b.y });
    }
    return e;
  };
  P._loveMove = function (e, d, ux, uy, tx, ty, sp, acc) { this._go(e, ux, uy, 0, sp, acc); };
  P._chipMove = function (e) { this._steer(e, 0, 0, 1000); };
  P._slammerMove = function (e) { this._steer(e, Math.cos(e.rushA) * e.def.speed * e.slow, Math.sin(e.rushA) * e.def.speed * e.slow, e.def.acc); };
  P._wannacryBlock = function (e, d, ux, uy) {
    var k = d > 310 ? 45 : d < 290 ? -45 : 0;
    this._steer(e, ux * k - uy * 55, uy * k + ux * 55, 600);
  };
  P._clearBossChips = function (e) {
    var sim = this;
    this.enemies = this.enemies.filter(function (q) {
      if (!['chernobyl_chip', 'stux_control', 'wannacry_key', 'wannacry_block', 'conficker_replicator', 'conficker_corpse', 'mirai_device'].includes(q.type) || q.owner !== e.id) return true;
      if (q.fuse > 0 && sim.chains && sim.chains[q.chainId]) sim.chains[q.chainId].live--;
      sim.world.removeBody(q.b); return false;
    });
  };
  P._bite = function (e, ux, uy) {
    if (e.type !== 'love_real' && e.type !== 'love_fake') return bite.apply(this, arguments);
    e.contact = true; e.hp = 0; e.dead = true; this._dead.push(e);
  };
  P._hurt = function (e, damage, opt) {
    if (e.type === 'conficker_corpse' && !['boom', 'burst', 'missile', 'mine', 'shard', 'mainBlast', 'synergyBlast', 'zap'].includes(opt.kind)) return 0;
    if (e.type === 'codered_boss' && !e.wind) e.overflow = Math.max(0, (e.overflow || 0) - 0.16);
    if (e.type === 'lovebug_boss' && e.stagger > 0) damage *= 1.5;
    return hurt.call(this, e, damage, opt);
  };
  P._die = function (e) {
    if (e.type === 'codered_boss') this._restoreCodered(e);
    if (e.type === 'chernobyl_boss' || e.type === 'stuxnet_boss' || e.type === 'wannacry_boss' || e.type === 'conficker_boss' || e.type === 'mirai_boss') this._clearBossChips(e);
    if (this.boss && this.boss.type === 'conficker_boss' && !this.boss.dead &&
        (e.type === 'spam_bot' || e.type === 'conficker_minion') && (e.rises || 0) < 2 &&
        this.enemies.filter(function (q) { return q.type === 'conficker_corpse' && !q.dead; }).length < 8 && this.enemies.length < PG.LIMIT) {
      var corpse = this._spawn('conficker_corpse', e.b.x, e.b.y); corpse.owner = this.boss.id; corpse.rises = e.rises || 0;
      corpse.b.inside = true; corpse.hp = corpse.maxHp = this.damage() * 3; this.waveTotal++;
    }
    if (e.type === 'wannacry_key' && this.boss && this.boss.id === e.owner) {
      this._clearBossChips(this.boss);
      this._ev({ t: 'wannacryUnlock', x: e.b.x, y: e.b.y, a: e.a, r: 310, left: 0, slot: -1, id: e.id });
    }
    if (e.type === 'stux_control' && this.boss && this.boss.id === e.owner) {
      this.boss.debuffs.length = 0;
      this._ev({ t: 'stuxnetControl', x: e.b.x, y: e.b.y, a: e.a, r: e.b.r, left: 0, slot: -1, id: e.id, broken: true });
    }
    if (e.type === 'love_fake' && this.boss && this.boss.type === 'lovebug_boss' && !this.boss.dead) {
      var b = e.b, near = Math.hypot(b.x, b.y) < this.core.r + 150, count = e.first ? 1 : 3;
      this._ev({ t: 'lovebugBurst', x: b.x, y: b.y, a: e.a, r: 150, left: 0, slot: -1, fake: true, near: near, id: e.id });
      if (near) this._coreHit(e.dmg * (e.first ? 0.3 : 1), b.x, b.y, 'love_fake');
      if (!near && this.boss.phase === 2 && (this.boss.farFakes = (this.boss.farFakes || 0) + 1) >= 3) {
        this.boss.farFakes = 0; this.boss.stagger = 3; this.boss.dash = 0;
        this._ev({ t: 'lovebugStagger', x: this.boss.b.x, y: this.boss.b.y, a: this.boss.a, r: this.boss.b.r, left: 3, slot: -1 });
      }
      for (var i = 0; i < count && this.enemies.length < PG.LIMIT; i++) {
        var a = e.seed + i * Math.PI * 2 / count;
        var toward = Math.atan2(-b.y, -b.x);
        var q = this._spawn('lovebug_mini', b.x + Math.cos(a) * 25, b.y + Math.sin(a) * 25, { vx: Math.cos(toward) * 180, vy: Math.sin(toward) * 180 });
        q.b.inside = b.inside; this.waveTotal++;
      }
    } else if (e.type === 'love_real') this._ev({ t: 'lovebugBurst', x: e.b.x, y: e.b.y, a: e.a, r: 0, left: 0, slot: -1, fake: false, id: e.id });
    var original = e.def;
    if (e.type === 'love_real' && e.contact) e.def = Object.assign({}, e.def, { gold: 0 });
    var result = die.apply(this, arguments); e.def = original; return result;
  };
  P._stepBoss = function (e, d, ux, uy, gap, dt) {
    if (e.type === 'chernobyl_boss') return this._stepChernobyl(e, d, ux, uy);
    if (e.type === 'stuxnet_boss') return this._stepStuxnet(e, d, ux, uy);
    if (e.type === 'wannacry_boss') return this._stepWannacry(e, d, ux, uy);
    if (e.type === 'slammer_boss') return this._stepSlammer(e, d, ux, uy);
    if (e.type === 'codered_boss') return this._stepCodered(e, d, ux, uy);
    if (e.type === 'conficker_boss') return this._stepConficker(e, d, ux, uy);
    if (e.type === 'mirai_boss') return this._stepMirai(e, d, ux, uy);
    if (e.type !== 'lovebug_boss') return stepBoss.apply(this, arguments);
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    if (e.stagger > 0) { e.stagger -= C.DT; if (e.stagger <= 1e-9) e.stagger = 0; this._steer(e, 0, 0, 2000); return; }
    if (e.dash > 0) {
      e.dash -= C.DT; this._steer(e, e.dashX * 430, e.dashY * 430, 2600);
      if (gap < 5 && !e.dashHit) { e.dashHit = true; this._coreHit(e.dmg, e.b.x, e.b.y, e.type); }
      return;
    }
    this._steer(e, ux * (d > 700 ? e.def.speed : d < 480 ? -e.def.speed : 0), uy * (d > 700 ? e.def.speed : d < 480 ? -e.def.speed : 0), e.def.acc);
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        e.wind = 0; e.atk = null; e.attacks++; e.next = 4;
        this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * (e.attacks === 1 ? 0.15 : 1), 'lovebug_shard');
        var count = 2 + e.phase * 2 + (e.variant ? 2 : 0), order = [];
        for (var i = 0; i < count; i++) order.push(i < count / 2);
        for (i = count - 1; i > 0; i--) { var j = Math.floor(this.rand() * (i + 1)), temp = order[i]; order[i] = order[j]; order[j] = temp; }
        for (i = 0; i < count; i++) {
          var a = Math.atan2(e.b.y, e.b.x) + Math.PI / count + i * Math.PI * 2 / count, fake = order[i], x = Math.cos(a) * 400, y = Math.sin(a) * 400;
          var q = this._spawn(fake ? 'love_fake' : 'love_real', x, y); q.first = e.attacks === 1; q.b.inside = true; this.waveTotal++;
          this._ev({ t: 'lovebugEnvelope', x: x, y: y, a: a + Math.PI, lane: a, r: q.b.r, left: 0, slot: -1, fake: fake, seal: fake ? 'cracked' : 'whole', shake: fake, sparkle: !fake, id: q.id });
        }
        for (i = 0; i < 12 + e.phase * 3 && this.enemies.length < PG.LIMIT; i++) { var la = a + i * Math.PI * 2 / (12 + e.phase * 3), lm = this._spawn('spam_bot', Math.cos(la) * 450, Math.sin(la) * 450); lm.b.inside = true; lm.look = 1.2; lm.hp *= 6; lm.maxHp *= 6; this.waveTotal++; }
        if (e.phase === 2 || e.variant && e.phase === 1) { e.dash = 1.8; e.dashX = ux; e.dashY = uy; e.dashHit = false; }
      }
    } else if ((e.next -= C.DT) <= 0) {
      e.atk = 'envelope'; e.wind = 1.5; e.atkT = 0;
      this._ev({ t: 'lovebugEnvelope', x: e.b.x, y: e.b.y, a: e.a, r: 150, left: e.wind, slot: -1, warning: true, dash: e.phase === 2 || !!e.variant && e.phase === 1 });
    }
  };
  P._stepChernobyl = function (e, d, ux, uy) {
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    e.pressure = (e.pressure === undefined ? 5 : e.pressure) - C.DT;
    e.pressureShot = (e.pressureShot === undefined ? 5 : e.pressureShot) - C.DT;
    if (e.pressureShot <= 0) { e.pressureShot = e.variant ? 2.2 : 2.8; this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * 0.2, 'chernobyl_shard'); }
    if (e.pressure <= 0) {
      e.pressure = 5;
      var pa = this.rand() * Math.PI * 2;
      for (var pi = 0; pi < 16 && this.enemies.length < PG.LIMIT; pi++) {
        var angle = pa + pi * Math.PI / 8, minion = this._spawn('chernobyl_minion', Math.cos(angle) * 450, Math.sin(angle) * 450);
        minion.b.inside = true; minion.hp *= 4; minion.maxHp *= 4; minion.dmg *= 2; this.waveTotal++;
      }
    }
    this._steer(e, ux * (d > 750 ? e.def.speed : d < 550 ? -e.def.speed : 0), uy * (d > 750 ? e.def.speed : d < 550 ? -e.def.speed : 0), e.def.acc);
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        var alive = e.chips.filter(function (id) { var q = this._byId(id); return q && !q.dead; }, this).length;
        var slot = alive && this.arms.length > 1 ? Math.floor(this.rand() * this.arms.length) : -1;
        var damage = e.dmg * alive * (e.attacks === 0 ? 0.2 : 0.7 + 0.2 * e.phase);
        if (damage) this._coreHit(damage, e.b.x, e.b.y, 'chernobyl_blast');
        this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * (e.attacks === 0 ? 0.04 : 0.15), 'chernobyl_shard');
        if (slot >= 0 && !this._bossDebuff('lock', slot, 6)) slot = -1;
        this._ev({ t: 'chernobylBlast', x: e.b.x, y: e.b.y, a: e.a, r: 500, left: 0, slot: slot, remaining: alive, damage: damage });
        this._clearBossChips(e); e.chips = []; e.wind = 0; e.atk = null; e.attacks++; e.next = Math.max(4, 8 - e.phase);
      }
    } else if ((e.next -= C.DT) <= 0) {
      e.atk = 'countdown'; e.wind = e.attacks ? Math.max(3, 5 - e.phase * 0.5) : 12; e.chips = [];
      var chips = [], start = this.rand() * Math.PI * 2;
      for (var i = 0; i < 3; i++) {
        var a = start + i * Math.PI * 2 / 3, x = Math.cos(a) * 400, y = Math.sin(a) * 400;
        var q = this._spawn('chernobyl_chip', x, y); q.owner = e.id; q.b.inside = true; q.hp = q.maxHp = this.damage() * 8; e.chips.push(q.id); this.waveTotal++;
        chips.push({ id: q.id, x: x, y: y });
      }
      this._ev({ t: 'chernobylCountdown', x: e.b.x, y: e.b.y, a: e.a, r: 400, left: e.wind, slot: -1, chips: chips });
    }
  };
  P._stepStuxnet = function (e, d, ux, uy) {
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    this._steer(e, ux * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), uy * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), e.def.acc);
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        var q = this._byId(e.controller), alive = q && !q.dead, kind = ['heat', 'cooldown', 'drift'][e.attacks % 3], slot = this.arms.length ? Math.floor(this.rand() * this.arms.length) : -1;
        if (alive && (e.phase > 0 || e.variant) && slot >= 0 && !this._bossDebuff(kind, slot, 6)) slot = -1;
        // 같은 공격의 파편과 회전탄은 코어 피해 한도를 함께 쓴다.
        e.strikeDamage = 0;
        var count = (e.phase === 0 ? 1 : e.phase === 1 ? 2 : 8) + (e.variant ? 1 : 0);
        for (var i = 0; i < count; i++) this._ping(e.b.x, e.b.y, e.a + (e.phase === 2 ? (e.variant ? i * Math.PI * 2 / count : i * Math.PI / 4) : (i - (count - 1) / 2) * 0.12), 250, e.dmg * 0.12, 'stuxnet_fragment');
        if (alive && e.phase === 2) for (i = 0; i < 8; i++) this._ping(e.b.x, e.b.y, e.a + i * Math.PI / 4, 250, e.dmg * 0.12, 'stuxnet_spin');
        this._ev({ t: 'stuxnetStrike', x: e.b.x, y: e.b.y, a: e.a, r: 600, left: 0, slot: slot, kind: alive && (e.phase > 0 || e.variant) ? kind : '', blocked: !alive, phase: e.phase, fragments: count });
        if (!alive || e.phase === 0 && !e.variant || slot < 0) this._clearBossChips(e);
        e.wind = 0; e.atk = null; e.attacks++; e.next = Math.max(5, 9 - e.phase);
      }
    } else if ((e.next -= C.DT) <= 0) {
      this._clearBossChips(e); e.atk = 'control'; e.wind = 2.5;
      var a = this.rand() * Math.PI * 2, x = Math.cos(a) * 380, y = Math.sin(a) * 380, control = this._spawn('stux_control', x, y);
      control.owner = e.id; control.b.inside = true; control.hp = control.maxHp = this.damage() * 8; e.controller = control.id; this.waveTotal++;
      this._ev({ t: 'stuxnetWarning', x: x, y: y, a: a, r: control.b.r, left: e.wind, slot: -1, id: control.id, phase: e.phase, shake: true, bossX: e.b.x, bossY: e.b.y, attackA: e.a, fragments: (e.phase === 0 ? 1 : e.phase === 1 ? 2 : 8) + (e.variant ? 1 : 0) });
    }
  };
  P._stepWannacry = function (e, d, ux, uy) {
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    this._steer(e, ux * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), uy * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), e.def.acc);
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        var key = this._byId(e.key), alive = key && !key.dead, blocks = this.enemies.filter(function (q) { return q.type === 'wannacry_block' && q.owner === e.id && !q.dead; }).length, block = null;
        if (alive && blocks < (e.variant ? 10 : 8) && this.enemies.length < PG.LIMIT) {
          var a = this.rand() * Math.PI * 2; block = this._spawn('wannacry_block', Math.cos(a) * 300, Math.sin(a) * 300);
          block.owner = e.id; block.b.inside = true; block.hp = block.maxHp = this.damage() * 8; this.waveTotal++;
        }
        this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * 0.15, 'wannacry_shard');
        this._ev({ t: 'wannacryLock', x: e.b.x, y: e.b.y, a: e.a, r: 310, left: 0, slot: -1, id: block ? block.id : 0, key: e.key, blocked: !alive, variant: e.variant });
        e.wind = 0; e.atk = null; e.attacks++; e.next = Math.max(3, (e.variant ? 5 : 7) - e.phase);
      }
    } else if ((e.next -= C.DT) <= 0) {
      var key = this._byId(e.key);
      if (!key || key.dead) {
        var a = this.rand() * Math.PI * 2; key = this._spawn('wannacry_key', Math.cos(a) * 400, Math.sin(a) * 400);
        key.owner = e.id; key.b.inside = true; key.hp = key.maxHp = this.damage() * 8; e.key = key.id; this.waveTotal++;
      }
      e.atk = 'cipher'; e.wind = 1.5;
      this._ev({ t: 'wannacryWarning', x: e.b.x, y: e.b.y, a: e.a, r: 310, left: e.wind, slot: -1, key: e.key, keyX: key.b.x, keyY: key.b.y, variant: e.variant });
    }
  };
  P._stepSlammer = function (e, d, ux, uy) {
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    this._steer(e, ux * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), uy * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), e.def.acc);
    if (e.rushLeft > 0 && (e.rushGap -= C.DT) <= 0) {
      e.rushGap = 0.18; e.rushLeft--;
      if (this.enemies.length < PG.LIMIT) {
        var a = e.rushA, x = Math.max(-C.WALL_X + 20, Math.min(C.WALL_X - 20, e.b.x + Math.cos(a) * 150)), y = Math.max(-C.WALL_Y + 20, Math.min(C.WALL_Y - 20, e.b.y + Math.sin(a) * 150));
        var q = this._spawn('slammer_mini', x, y, { vx: Math.cos(a) * 480, vy: Math.sin(a) * 480 }); q.rushA = a; q.b.inside = true; q.hp = q.maxHp = this.damage(); this.waveTotal++;
      }
    }
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        e.wind = 0; e.atk = null; e.attacks++; e.next = Math.max(4, 8 - e.phase);
        e.rushLeft = 4 + e.phase * 2 + (e.variant ? 2 : 0); e.rushGap = 0;
        this._ping(e.b.x, e.b.y, e.rushA, 260, e.dmg * 0.15, 'slammer_shard');
        this._ev({ t: 'slammerRush', x: e.b.x, y: e.b.y, a: e.rushA, r: 30, left: 0, slot: -1, count: e.rushLeft, variant: e.variant });
      }
    } else if (!(e.rushLeft > 0) && (e.next -= C.DT) <= 0) {
      e.atk = 'rush'; e.wind = 1.5; e.rushA = e.a;
      this._ev({ t: 'slammerWarning', x: e.b.x, y: e.b.y, a: e.rushA, r: 30, left: e.wind, slot: -1, variant: e.variant });
    }
  };
  P._stepCodered = function (e, d, ux, uy) {
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    this._steer(e, ux * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), uy * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), e.def.acc);
    if (e.baseWind > 0) {
      e.baseWind -= C.DT;
      if (e.baseWind <= 1e-9) { e.baseWind = 0; e.next = 7; this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * 0.22, 'codered_shard'); }
    } else if ((e.next -= C.DT) <= 0) {
      e.baseWind = 1.5;
      this._ev({ t: 'coderedShotWarning', x: e.b.x, y: e.b.y, a: e.a, r: e.b.r, left: e.baseWind, slot: -1 });
    }
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        e.wind = 0; e.atk = null; e.attacks++; e.overflow = 0;
        var slot = -1, other = -1;
        if (this.arms.length > 1 && this._bossDebuff('swap', 0, 6)) {
          slot = 0; other = 1; e.swapIds = [this.arms[slot].id, this.arms[other].id];
          var arm = this.arms[slot]; this.arms[slot] = this.arms[other]; this.arms[other] = arm; this._armSpots();
        }
        this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * 0.22, 'codered_shard');
        this._ev({ t: 'coderedSwap', x: e.b.x, y: e.b.y, a: e.a, r: e.b.r, left: slot < 0 ? 0 : 6, slot: slot, other: other, variant: e.variant });
      }
    } else {
      e.overflow = Math.min(1, (e.overflow || 0) + C.DT / (e.variant ? 5 : 7));
      if (e.overflow >= 1) {
        e.atk = 'overflow'; e.wind = 1.5;
        this._ev({ t: 'coderedWarning', x: e.b.x, y: e.b.y, a: e.a, r: e.b.r, left: e.wind, slot: this.arms.length > 1 ? 0 : -1, other: this.arms.length > 1 ? 1 : -1, variant: e.variant });
      }
    }
  };
  P._restoreCodered = function (e) {
    if (!e.swapIds) return;
    var a = this.arms.findIndex(function (q) { return q.id === e.swapIds[0]; }), b = this.arms.findIndex(function (q) { return q.id === e.swapIds[1]; });
    if (a >= 0 && b >= 0 && a !== b) { var arm = this.arms[a]; this.arms[a] = this.arms[b]; this.arms[b] = arm; this._armSpots(); }
    e.swapIds = null;
  };
  P._stepConficker = function (e, d, ux, uy) {
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    this._steer(e, ux * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), uy * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), e.def.acc);
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        var replica = this._byId(e.replicator), corpse = this._byId(e.corpse), alive = replica && !replica.dead && corpse && !corpse.dead, revived = 0;
        if (alive && this.enemies.length < PG.LIMIT) {
          var q = this._spawn('conficker_minion', corpse.b.x, corpse.b.y); q.b.inside = true; q.rises = corpse.rises + 1;
          q.hp = q.maxHp = this.damage() * (e.variant ? 5 : 3) * (1 + q.rises); this.waveTotal++; revived = q.id;
          this.world.removeBody(corpse.b); this.enemies = this.enemies.filter(function (m) { return m !== corpse; });
        }
        if (replica) { this.world.removeBody(replica.b); this.enemies = this.enemies.filter(function (m) { return m !== replica; }); }
        this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * 0.15, 'conficker_shard');
        this._ev({ t: 'confickerRevive', x: e.b.x, y: e.b.y, a: e.a, r: e.b.r, left: 0, slot: -1, corpse: e.corpse || 0, replicator: e.replicator || 0, revived: revived, variant: e.variant });
        e.wind = 0; e.atk = null; e.next = Math.max(4, 8 - e.phase);
      }
    } else if ((e.next -= C.DT) <= 0) {
      var corpse = this.enemies.find(function (q) { return q.type === 'conficker_corpse' && q.owner === e.id && !q.dead; }), replica = null;
      if (corpse && this.enemies.length < PG.LIMIT) {
        var a = this.rand() * Math.PI * 2; replica = this._spawn('conficker_replicator', Math.cos(a) * 400, Math.sin(a) * 400);
        replica.owner = e.id; replica.b.inside = true; replica.hp = replica.maxHp = this.damage() * 8; this.waveTotal++;
      }
      e.corpse = corpse ? corpse.id : 0; e.replicator = replica ? replica.id : 0; e.wind = 2; e.atk = 'revive';
      this._ev({ t: 'confickerWarning', x: e.b.x, y: e.b.y, a: e.a, r: e.b.r, left: e.wind, slot: -1, corpse: e.corpse, replicator: e.replicator, corpseX: corpse ? corpse.b.x : 0, corpseY: corpse ? corpse.b.y : 0, replicatorX: replica ? replica.b.x : 0, replicatorY: replica ? replica.b.y : 0, variant: e.variant });
    }
  };
  P._stepMirai = function (e, d, ux, uy) {
    e.bossT += C.DT; e.a = Math.atan2(uy, ux);
    this._steer(e, ux * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), uy * (d > 460 ? e.def.speed : d < 400 ? -e.def.speed : 0), e.def.acc);
    if (e.baseWind > 0) {
      e.baseWind -= C.DT;
      if (e.baseWind <= 1e-9) { e.baseWind = 0; e.baseNext = 7; this._ping(e.b.x, e.b.y, e.a, 260, e.dmg * 0.15, 'mirai_shard'); }
    } else if ((e.baseNext = (e.baseNext == null ? 4 : e.baseNext) - C.DT) <= 0) {
      e.baseWind = 1.5; this._ev({ t: 'miraiShotWarning', x: e.b.x, y: e.b.y, a: e.a, r: e.b.r, left: e.baseWind, slot: -1 });
    }
    if (e.wind > 0) {
      e.wind -= C.DT;
      if (e.wind <= 1e-9) {
        var q = this._byId(e.devices[e.deviceIndex]), alive = q && !q.dead;
        if (alive) this._ping(q.b.x, q.b.y, Math.atan2(-q.b.y, -q.b.x), 260, e.dmg * (e.variant ? 0.3 : 0.2), 'mirai_device_shot');
        this._ev({ t: 'miraiFire', x: e.deviceX, y: e.deviceY, a: e.deviceA, r: 28, left: 0, slot: -1, id: e.devices[e.deviceIndex], direction: e.deviceIndex, blocked: !alive, variant: e.variant });
        e.wind = 0; e.deviceIndex++; e.next = e.deviceIndex < 4 ? 0.5 : 5;
        if (e.deviceIndex >= 4) { this._clearBossChips(e); e.devices = null; }
      }
    } else if ((e.next -= C.DT) <= 0) {
      if (!e.devices) {
        e.devices = []; e.deviceIndex = 0;
        for (var i = 0; i < 4; i++) {
          if (this.enemies.length >= PG.LIMIT) { e.devices.push(0); continue; }
          var a = i * Math.PI / 2, x = Math.cos(a) * 400, y = Math.sin(a) * 400;
          var device = this._spawn('mirai_device', x, y); device.owner = e.id; device.b.inside = true; device.hp = device.maxHp = this.damage() * 8; this.waveTotal++; e.devices.push(device.id);
        }
      }
      var q = this._byId(e.devices[e.deviceIndex]);
      e.deviceX = Math.cos(e.deviceIndex * Math.PI / 2) * 400; e.deviceY = Math.sin(e.deviceIndex * Math.PI / 2) * 400;
      e.deviceA = Math.atan2(-e.deviceY, -e.deviceX); e.wind = 1.5;
      this._ev({ t: 'miraiWarning', x: e.deviceX, y: e.deviceY, a: e.deviceA, r: 28, left: e.wind, slot: -1, id: e.devices[e.deviceIndex], direction: e.deviceIndex, blocked: !q || q.dead, devices: e.devices.slice(), variant: e.variant });
    }
  };
  P._stepPhase = function () {
    var e = this.boss;
    if (e && (e.type === 'lovebug_boss' || e.type === 'chernobyl_boss' || e.type === 'stuxnet_boss' || e.type === 'wannacry_boss' || e.type === 'slammer_boss' || e.type === 'codered_boss' || e.type === 'conficker_boss' || e.type === 'mirai_boss')) {
      var n = e.hp <= e.maxHp / 3 ? 2 : e.hp <= e.maxHp * 2 / 3 ? 1 : 0;
      if (n > e.phase) { e.phase = n; if (e.type === 'lovebug_boss') e.farFakes = 0; this._ev({ t: 'bossPhase', phase: n, type: e.type, x: e.b.x, y: e.b.y }); }
      return;
    }
    return phase.apply(this, arguments);
  };
  P._bossDebuff = function (kind, slot, seconds) {
    var e = this.boss;
    if (!e || e.debuffs.length || seconds <= 0 || slot < 0 || slot >= this.arms.length ||
        (kind === 'lock' && this.arms.length < 2)) return false;
    var max = Math.min(seconds, 6);
    e.debuffs.push({ kind: kind, slot: slot, left: max, max: max });
    return true;
  };
  P.step = function () {
    if (this.state === 'fight' && this.boss) {
      var d = this.boss.debuffs;
      if (d && d.length && d[0].kind === 'heat' && !this.overheat) {
        this.heat = Math.min(PG.HEAT.max, this.heat + 8 * C.DT);
        if (this.heat >= PG.HEAT.max && !this._spill()) { this.overheat = PG.HEAT.overheatTime; this._ev({ t: 'overheat' }); }
      }
      if (d && d.length && (d[0].left -= PG.C.DT) <= 1e-9) d.splice(0, 1);
      if (this.boss.type === 'codered_boss' && (!d || !d.length || d[0].kind !== 'swap')) this._restoreCodered(this.boss);
    }
    return step.apply(this, arguments);
  };
})(globalThis.PG = globalThis.PG || {});
