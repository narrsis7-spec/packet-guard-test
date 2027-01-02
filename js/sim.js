/* 패킷 가드 — 게임 규칙. DOM 없음, 난수는 sim.rand 하나뿐이라 같은 씨앗·입력이면 결과가 같다 */
(function (PG) {
  'use strict';

  var C = PG.C, G = PG.G, DT = C.DT, TAU = Math.PI * 2;
  var FOES = G.ENEMY | G.BOSS | G.CIPHER;
  var N = PG.CARD_NUM, AP = PG.APPROACH;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function wrap(a) { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; }
  function hyp(x, y) { return Math.sqrt(x * x + y * y); }
  function turn(from, to, max) { return wrap(from + clamp(wrap(to - from), -max, max)); }

  if (typeof module !== 'undefined' && !PG.Drops) require('./drops.js');

  function Sim(opt) {
    opt = opt || {};
    var self = this, up = opt.up || {};
    this.seed = (opt.seed >>> 0) || 1;
    this.runId = (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
    this.diff = opt.diff || 'easy';
    this.mainWaves = opt.mainWaves == null ? PG.MAIN_WAVES : opt.mainWaves;
    this.mainCleared = this.diff !== 'endless' && opt.wave >= this.mainWaves;
    this.hw = Object.assign({}, opt.hw);
    this.auto = Object.assign({ cooling: false, rapid: false, firewall: false, repair: false }, opt.auto);
    delete this.auto.chest;
    this.legacyHardware = !!opt.legacyHardware || !opt.hw;
    this.rand = PG.rng(this.seed);
    this.events = [];
    this.up = {};
    PG.UPGRADES.forEach(function (u) { self.up[u.id] = clamp(Math.floor(up[u.id] || 0), 0, u.max); });

    this.plain = !!opt.plain; this.rule = PG.STAGES[0]; // rule: 지금 단의 물리 규칙
    this.state = 'fight';
    this.offer = null;
    this.boxAt = 0; this.boxReturn = null;
    this.declined = []; this.usedArms = []; this.chestWard = 0;
    this.tick = 0; this.time = 0;
    this.wave = 0; this.waveTime = 0; this.waveTotal = 0; this.remaining = 0;
    this.gold = 0; this.kills = 0; this.combo = 0; this.comboT = 0; this.maxCombo = 0;
    this.chips = 0; this.bought = { reroll: 0, repair: 0, main_up: 0, max_hp: 0, ward: 0 };
    this._stageStartChips = 0; this._stageRecordChips = 0;
    this.runStartChips = typeof opt.startChips === 'number' && isFinite(opt.startChips) ? opt.startChips : null;
    this.runSpentChips = this.runStartChips == null ? null : 0;
    this.autoMain = { on: false, reserve: 0 }; this.wardNext = false; this.biteImmune = 0; this._bitePending = null;
    this.shopAt = { repair: 0, main_up: 0 }; // 다시 살 수 있는 웨이브(0부터)
    this.bossBest = opt.bossBest == null ? Math.floor((opt.best || 0) / PG.STAGE_LEN) * PG.STAGE_LEN : opt.bossBest;
    this.clearBonus = false; this.coreSkin = opt.coreSkin || 0;
    this._gradeTrack = { waves: [] }; this._waveGradeTrack = { taken: 0 };
    this.lastWaveGrade = null; this.waveCredit = { wave: 0, total: 0 };
    this._gradeReport = null; this._gradeHistory = []; this._gradePaid = false; this._firstS = Object.assign({}, opt.firstS); this._earnedFirstS = {};
    this._firstClear = Object.assign({}, opt.firstClear); this._earnedFirstClear = {}; this.bonuses = []; // 정산 전에 받은 한 번뿐인 칩
    this._firstRun = typeof opt.runSerial === 'number' && opt.runSerial === 0; this._stageKills = 0;
    this.record = Math.max(this.diff === 'endless' ? 0 : this.mainWaves || 15, opt.endlessBest == null ? opt.best || 0 : opt.endlessBest);
    this.endlessBossBest = opt.endlessBossBest == null ? (this.diff === 'endless' ? 0 : this.bossBest) : opt.endlessBossBest;
    this.cards = []; this.has = {}; this.cats = []; this.syPending = []; this.syFrost = []; this.syVoltAt = 0; this.syUsed = 0;
    this.vaccines = []; this.vaccineState = { capsule: 0, vcore: 0, redbear: 0, mark: 0, markLeft: 0, markAngle: 0, shield: 0, shots: [], blocked: 0, immune: {} };
    this.vaccinePatch = { count: 0, lastGainWave: -1, rollIndex: 0, cooldownUntil: 0, gained: 0, used: 0, reasons: {}, pending: 0, stage: 0, stageGained: 0 };
    if (!this.legacyHardware && PG.Hardware) this.vaccinePatch.count = Math.floor(PG.Hardware.effect('vaccine', this.hw.vaccine));
    this.vaccinePatch.gained = this.vaccinePatch.count;
    this._hardwareRevivesUsed = 0;
    this._freeRerolls = this.legacyHardware ? 0 : Math.floor(this.hw.reroll || 0); this._freeRerollsUsed = 0; this._freeRerollsGranted = this._freeRerolls;
    this._vaccineGranted = this.vaccinePatch.count;
    this.signatureDB = Object.assign({}, opt.signatureDB); this._signatureEarned = {};
    this.signatureRun = this.seed + ':' + Math.max(0, Math.floor(opt.runSerial || 0));
    this.heat = 0; this.overheat = 0;
    this.oc = {}; this.ocDef = {};
    PG.OVERCLOCKS.forEach(function (o) {
      self.ocDef[o.id] = o;
      self.oc[o.id] = { cd: 0, cdMax: self._cdMax(o.id), on: 0, dur: o.dur, locked: 0 };
    });

    Object.assign(this.oc.firewall, { charges: 2, maxCharges: 2, recharge: 0 });

    var w = this.world = new PG.Physics.World({ wallX: C.WALL_X, wallY: C.WALL_Y, cell: 64, maxDebris: 900 });
    w.onHit = function (p, b, x, y, nx, ny) { return self._onHit(p, b, x, y, nx, ny); };
    w.onBounce = function (p, x, y, nx, ny, arc) { self._onBounce(p, x, y, nx, ny, arc); };
    w.onIntercept = function (p, x, y) { self._ev({ t: 'shotBlock', x: x, y: y, a: Math.atan2(p.vy, p.vx) }); }; // 보이기만 한다
    w.onContact = function (a, b, x, y, nx, ny, j, arc) { if (arc) self._onArc(a, x, y, nx, ny, arc); self._onContact(a, b, x, y, j); };

    var hp = PG.CORE.hp * (1 + this._eff('ram'));
    this.baseMaxHp = hp;
    this.core = { x: 0, y: 0, r: PG.CORE.r, hp: hp, maxHp: hp, hitT: 99, shield: 0, ward: 0 };
    this.core.b = w.addBody({ x: 0, y: 0, r: PG.CORE.r, mass: 1e6, fixed: true, rest: 0.6, fric: 0.2, group: G.CORE, mask: FOES, walls: false, ud: this.core });

    this.turrets = []; this.drones = []; this.bots = []; this.arcs = [];
    this.enemies = []; this.boss = null; this.links = [];
    this.slowR = 0;
    this.fireCd = 0.4; this.fireWait = 0;
    this.empT = N.emp.every; this.pulseT = N.pulse.every; this.healAcc = 0; this.mineAcc = 0; this.mineT = 0;
    this.focusId = 0; this.wells = []; // wells: 이번 step에 탄·파편을 끌어당기는 곳 { x, y, r, acc, kind }
    this.chains = {}; this._chain = 0; this.chainMax = 0; // 2단의 연쇄 폭발(js/rules.js)
    this.clears = 0; this.choice = null; // 막아 낸 스테이지 수, 보스 뒤의 갈림길
    this.hurt = {}; this.lastHit = ''; // 코어가 실제로 잃은 체력(적 종류별)과 마지막으로 때린 것
    this.revived = false; this.stood = false; this._stand = false; this.graceT = 0; this._back = false; // 백업 봇의 부활: 썼는지, 남은 무적 시간, 이번 step에 되살아났는지
    this.clearT = 0; this.outroT = 0; this.bumps = 0; this.rescues = 0;
    this._id = 0; this._spawns = []; this._dead = []; this._blasts = [];
    this.arms = []; this.missiles = []; this.shells = []; this.fields = []; this.mines = []; this.discs = []; this.nanobots = []; this.fogs = []; this._fid = 0; this.picks = 0; this.lab = !!opt.lab; // 무기(js/weapons.js). lab: 무기 카드를 내지 않는다(패치만 보는 시험)
    Object.defineProperty(this, '_syCache', { value: null, writable: true });
    Object.defineProperty(this, '_swarmCache', { value: null, writable: true });
    Object.defineProperty(this, '_bossTick', { value: -1, writable: true }); // 보스가 죽은 step. 같은 step의 다른 처치도 상자를 준다
    this._refreshSynergy();

    this._cardState();
    (opt.cards || []).forEach(function (id) { self._addCard(id); });
    if (this.hwEffect('startWeapon') && this._canEquip(opt.startWeapon)) this._addArm(opt.startWeapon);
    (opt.arms || []).forEach(function (id) { if (self._addArm(id)) self.picks++; });
    this._sync();
    var wave = Number.isSafeInteger(opt.wave) && opt.wave >= 0 ? opt.wave : 0;
    if (!PG.endlessWave) wave = Math.min(wave, PG.WAVES.length - 1);
    this.clears = Math.floor(wave / PG.STAGE_LEN);
    this._startWave(wave);
  }
  var P = Sim.prototype;

  P.slots = function () {
    return { arm: { n: this.arms.length, max: 3 + Math.min(2, this.hwEffect('weaponSlot')) },
      cat: { n: this.cats.length, max: 3 + Math.min(2, this.hwEffect('catalystSlot')) } };
  };

  P.next = function () {
    if (this.state !== 'between') return false;
    this.state = 'fight';
    this.picks++;
    this._startWave(this.wave + 1);
    return true;
  };

  P._catMul = function (id) {
    var cat = this.cats.find(function (c) { return c.id === id; });
    return cat ? PG.CAT_MULTIPLIER[cat.lv - 1] : 1;
  };

  P._canEquip = function (id) {
    var w = PG.weapon(id);
    if (!w || w.kind !== 'wpn' || this.arm(id)) return false;
    if (PG.Evolve && PG.Evolve.used(this, id) || this.usedArms.indexOf(id) >= 0) return false;
    return !this.arms.some(function (a) { return a.def.from && a.def.from.indexOf(id) >= 0; });
  };

  P._chestPool = function () {
    var self = this, pool = [];
    if (!this.lab) PG.WEAPONS.forEach(function (w) {
      var arm = self.arm(w.id);
      if (arm) {
        if (self.canArm(w.id) || PG.Evolve && PG.Evolve.canLimit(self, w.id)) {
          var limit = PG.Evolve && PG.Evolve.canLimit(self, w.id);
          if (!limit || (arm.over || 0) < PG.ARM.over.cap) {
            pool.push({ id: w.id, tier: w.tier, weight: limit ? 2 : 5, limit: !!limit });
          }
        }
      } else if (self._canEquip(w.id)) {
        pool.push({ id: w.id, tier: w.tier, weight: self._mates(w) ? 4 : 2 });
      }
    });
    PG.CARDS.forEach(function (c) {
      var cat = self.cats.find(function (v) { return v.id === c.id; });
      var paired = self.arm(PG.Drops.CATS[c.id]);
      if (c.id === 'swarm_drone' && !paired && !self.has.proxy_drone) return;
      if (cat ? cat.lv < 3 : !self.has[c.id] && (paired || self.cardOpen(c))) {
        pool.push({ id: c.id, tier: c.tier, weight: paired ? 4 : 2, paired: !!paired });
      }
    });
    if (PG.VACCINE && this._vaccineAvailable()) pool.push({ id: 'vaccine', tier: 'common', weight: this._vaccineLimits().chestWeight });
    return pool;
  };

  P._combinations = function () {
    var self = this;
    if (!PG.Evolve || this.lab) return [];
    return PG.Evolve.options(this).filter(function (o) { return self.declined.indexOf(o.id) < 0; });
  };

  // 본편 뒤 무한 웨이브에서 돌파할 무기가 셋 이상이면 웨이브마다 처음 PG.ENDLESS.sure번의 상자는 한 칸을 한계 돌파로 채운다
  P._limitPool = function (pool) {
    var l = this.wave >= this.mainWaves ? pool.filter(function (c) { return c.limit; }) : [];
    return l.length > 2 ? l : [];
  };
  P._sureLimits = function (pool) { return this.sureBox ? this._limitPool(pool) : []; };
  // 새 상자의 후보. 확정할 상자인지는 여기서 한 번만 정한다. 다시 뽑기는 그 상자의 것을 따르고 횟수를 쓰지 않는다
  P._boxOffer = function () {
    this.sureBox = this.sureCount < PG.ENDLESS.sure && this._combinations().length < 3 && this._limitPool(this._chestPool()).length > 0;
    if (this.sureBox) this.sureCount++;
    this.offer = this._chestOffer();
  };

  P._chestOffer = function (previous) {
    var pool = this._chestPool(), options = [], combos = this._combinations();
    while (combos.length && options.length < 3) {
      var combo = combos.splice(Math.floor(this.rand() * combos.length), 1)[0];
      options.push(Object.assign({}, combo, { lv: 1 }));
    }
    var limits = this._sureLimits(pool);
    if (limits.length && options.length < 3) {
      var sure = limits[Math.floor(this.rand() * limits.length)];
      options.push(this._candidate(sure.id));
      pool.splice(pool.indexOf(sure), 1);
    }
    var paired = pool.filter(function (c) { return c.paired; });
    if (paired.length && options.length < 3) {
      var mate = paired[this._drawCard(paired)];
      options.push(this._candidate(mate.id));
      pool.splice(pool.indexOf(mate), 1);
    }
    while (options.length < 3 && pool.length) {
      var chosen = pool.splice(this._drawTier(pool, false), 1)[0];
      options.push(this._candidate(chosen.id));
    }
    ['heal', 'gold', 'shield'].forEach(function (id) { // 모자란 칸도 직접 고른다
      if (options.length < 3 && !options.some(function (o) { return o.id === id; })) options.push(this._candidate(id));
    }, this);
    if (previous && options.every(function (o) { return previous.some(function (p) { return p.id === o.id; }); })) {
      var fresh = this._alternatives();
      if (fresh.length && options[2] && options[2].kind !== 'fuse' && options[2].kind !== 'evolve' && options[2].kind !== 'limit') options[2] = this._candidate(fresh[this._drawTier(fresh, false)].id);
    }
    return options;
  };

  P._candidate = function (id) {
    if (id === 'vaccine') return { kind: 'item', id: id };
    if (PG.Drops.ITEMS[id]) return { kind: 'item', id: id, lv: 1, from: null };
    var arm = this.arm(id), cat = this.cats.find(function (c) { return c.id === id; });
    var level = 0;
    if (arm) level = PG.Evolve ? PG.Evolve.level(arm) : arm.def.kind === 'evo' ? arm.up + 1 : arm.lv;
    if (level === 3) return { kind: 'limit', id: id, lv: level + (arm.over || 0) + 1, from: null };
    return { kind: PG.weapon(id) ? 'arm' : PG.Drops.CATS[id] ? 'cat' : 'patch',
      id: id, lv: level + 1 + (cat ? cat.lv : 0), from: null };
  };

  // 지금 고를 수 있는 후보인지. 칸이 차서 바꿔야 하는 것도 고를 수 있다
  P._usable = function (o) {
    if (!o || typeof o !== 'object') return false;
    var id = o.id, card = PG.card(id), cat = this.cats.find(function (c) { return c.id === id; });
    if (o.kind === 'item') return Object.hasOwn(PG.Drops.ITEMS, id) && (id !== 'vaccine' || PG.VACCINE && this._vaccineAvailable());
    if (o.kind === 'evolve' || o.kind === 'fuse') return PG.Evolve.options(this).some(function (q) { return q.kind === o.kind && q.id === id; });
    if (o.kind === 'limit') return PG.Evolve.canLimit(this, id);
    if (o.kind === 'arm') return this.arm(id) ? this.canArm(id) : this._canEquip(id);
    if (o.kind === 'cat') return cat ? cat.lv < 3 : !!PG.Drops.CATS[id] && !this.has[id];
    return o.kind === 'patch' && !!card && !PG.weapon(id) && !PG.Drops.CATS[id] && !this.has[id] && !(card.vaccine && this.vaccines.length >= 2);
  };
  // 저장에서 온 후보: 쓸 수 없는 것만 새로 뽑고 멀쩡한 것은 그대로 둔다
  P._mendOffer = function () {
    if (!Array.isArray(this.offer) || !this.offer.length) { this.offer = this._chestOffer(); return; }
    if (this.offer.every(this._usable, this)) return;
    var kept = this.offer.filter(this._usable, this), out = [];
    this.offer.forEach(function (o) {
      if (kept.indexOf(o) >= 0) { out.push(o); return; }
      var pool = this._chestPool().filter(function (c) { return !kept.concat(out).some(function (q) { return q.id === c.id; }); });
      if (pool.length) out.push(this._candidate(pool[this._drawTier(pool, false)].id));
    }, this);
    this.offer = out.length ? out : this._chestOffer();
  };

  Object.defineProperty(P, 'boxes', { get: function () { return this.drops.queue.length; } });

  P.openBox = function () {
    if (!this.boxes || (this.state !== 'fight' && this.state !== 'between')) return false;
    this._openChest(this.drops.queue.shift());
    this.drops.queued = Math.max(0, this.drops.queued - 1);
    return true;
  };

  P._openChest = function (box) {
    this.boxReturn = this.state;
    this.boxAt = 1;
    this.drops.left = box.n - 1;
    this.state = 'chest';
    this._boxOffer();
    this._ev({ t: 'chestOffer' });
  };

  P._removeCat = function (id) {
    var i = this.cats.findIndex(function (c) { return c.id === id; });
    if (i < 0) return false;
    this.cats.splice(i, 1);
    this.cards.splice(this.cards.indexOf(id), 1);
    delete this.has[id];
    if (id === 'dual_laser') this.turrets.length = 1;
    if (id === 'reflect_firewall') {
      this.arcs.forEach(function (arc) { this.world.removeArc(arc); }, this);
      this.arcs.length = 0;
    }
    if (id === 'swarm_drone') this.drones = this.drones.filter(function (d, j) { return j === 0 || d.syExtra; });
    this._refreshSynergy();
    return true;
  };

  P._grant = function (opt, swapId) {
    var id = opt.id;
    if (opt.kind === 'arm') {
      if (!this.arm(id) && this.arms.length >= this.slots().arm.max) {
        var old = this.arm(swapId);
        if (!old || !this._canEquip(id)) return false;
        if (old.def.from) this.usedArms = Array.from(new Set(this.usedArms.concat(old.def.from, old.id)));
        var before = this.arms.slice(), index = before.indexOf(old);
        this.arms.splice(index, 1);
        if (!this._addArm(id)) {
          this.arms.splice(index, 0, old);
          return false;
        }
        if (old.on) this._ev({ t: 'laserOff', id: old.id, x: old.x, y: old.y });
        (this.boss && this.boss.debuffs || []).forEach(function (b) { // 보스가 막아 둔 칸은 무기를 따라간다
          var q = before[b.slot]; if (q) b.slot = this.arms.indexOf(q === old ? this.arm(id) : q);
        }, this);
      } else if (!this._addArm(id)) return false;
    } else if (opt.kind === 'cat') {
      var cat = this.cats.find(function (c) { return c.id === id; });
      if (cat) {
        if (cat.lv >= 3) return false;
        cat.lv++;
      } else {
        if (!PG.Drops.CATS[id] || this.has[id]) return false;
        if (this.cats.length >= this.slots().cat.max && !this._removeCat(swapId)) return false;
        if (!this._addCard(id)) return false;
      }
    } else if (opt.kind === 'patch') {
      if (!this._addCard(id)) return false;
    } else if (opt.kind === 'item') {
      if (id === 'vaccine') return this._vaccineGain('chest');
      if (id === 'heal') this._heal(this.core.maxHp * 0.2, 'chest');
      else if (id === 'gold') this.gold += 200;
      else if (id === 'shield') this.chestWard += 0.1;
      else if (id === 'reserve') this.gold += 100;
      else return false;
    } else if (opt.kind === 'limit') {
      if (!PG.Evolve || !PG.Evolve.limit(this, id)) return false;
    } else if (opt.kind === 'evolve' || opt.kind === 'fuse') {
      if (!PG.Evolve || !PG.Evolve.apply(this, opt)) return false;
    } else return false;
    this._sync();
    return true;
  };

  P._queueChests = function () {
    var d = this.drops;
    // 이월분은 앞에 두고 이번 웨이브 첫 상자만 바로 연다.
    var first = d.queued;
    while (d.queued < d.queue.length) {
      var box = d.queue[d.queued++];
      this._ev({ t: 'chest', why: box.why, n: box.n });
    }
    if (!d.opened && first < d.queued) {
      d.opened = true;
      this._openChest(d.queue.splice(first, 1)[0]);
      d.queued--;
    }
  };

  P._showGrade = function () {
    if (this.drops.grade) {
      this._ev(this.drops.grade);
      delete this.drops.grade;
    }
  };

  P._finishChest = function (items) {
    this._ev({ t: 'chestGot', items: items });
    if (this.drops.left > 0) {
      this.drops.left--;
      this.boxAt++;
      this._boxOffer();
      this._ev({ t: 'chestOffer' });
      return;
    }
    this.offer = null;
    this.state = this.boxReturn;
    this.boxReturn = null;
    this.boxAt = 0;
    this.sureBox = false;
    this._showGrade();
    if (this.state === 'fight' && !this.outroT && !this.remaining && !this.boss) this._progress();
  };

  P.take = function (i, swapId) {
    if (this.state !== 'chest' || !Number.isInteger(i) || !this.offer[i]) return false;
    var opt = this.offer[i];
    if (!this._grant(opt, swapId)) return false;
    this._finishChest([opt]);
    return true;
  };

  P.skip = function () {
    if (this.state !== 'chest') return false;
    var self = this;
    this.offer.forEach(function (opt) {
      if ((opt.kind === 'evolve' || opt.kind === 'fuse') && self.declined.indexOf(opt.id) < 0) self.declined.push(opt.id);
    });
    this._finishChest([]);
    return true;
  };

  P.applyHardware = function (levels) {
    if (this.legacyHardware) return;
    var oldMax = this.core.maxHp, ratio = oldMax ? this.core.hp / oldMax : 1;
    this.hw = Object.assign({}, levels);
    var rerolls = this.hwEffect('reroll'), vaccine = this.hwEffect('vaccine');
    this._freeRerolls += Math.max(0, rerolls - this._freeRerollsGranted);
    this._freeRerolls = Math.min(this._freeRerolls, Math.max(0, rerolls - this._freeRerollsUsed));
    this._freeRerollsGranted = Math.max(this._freeRerollsGranted, rerolls);
    for (var v = this._vaccineGranted; v < vaccine; v++) this._vaccineGain('hardware');
    this._vaccineGranted = Math.max(this._vaccineGranted, vaccine);
    this.baseMaxHp = PG.CORE.hp * (1 + this._eff('ram'));
    this.core.maxHp = this.baseMaxHp * (1 + this.bought.max_hp * 0.1);
    this.core.hp = this.core.maxHp * ratio;
  };

  P._eff = function (id) {
    if (this.legacyHardware || !PG.Hardware) return PG.Save.effect(id, this.up[id]);
    var names = { cpu: 'power', ram: 'health', sink: 'cooler', miner: 'miner', gpu_parallel: 'weapon', ecc_memory: 'armor', fiber_link: 'speed', quantum_firewall: 'shield', backup_power: 'backup' };
    return PG.Hardware.effect(names[id], this.hw[names[id]]);
  };
  P._cdMax = function (id) { if (id === 'firewall') return this.ocDef[id].cd * (this.legacyHardware ? 1 : 1 - this._eff('sink')); return this.ocDef[id].cd * (1 - this._eff('sink')) * (this.has.hotfix ? N.hotfix.cd : 1) * (this.has.load_balancer ? N.balancer.cd : 1) * this.rule.cd; };
  // 영구 강화가 쌓인 만큼 적이 강해지는 배수(STAGES의 threat)
  P.threat = function () {
    return { hp: 1, dmg: 1 };
  };
  P._ev = function (e) { this.events.push(e); };

  P._chip = function (amount, why) {
    amount = Math.round(amount * (1 + this.hwEffect('chip')));
    this.chips += amount;
    if (why === 'record') this._stageRecordChips = (this._stageRecordChips || 0) + amount;
    this._ev({ t: 'chip', amount: amount, why: why });
  };

  P._alternatives = function () {
    var self = this;
    if (this.offer.every(function (o) { return o.kind === 'evolve' || o.kind === 'fuse'; })) return [];
    return this._chestPool().filter(function (c) { return !self.offer.some(function (o) { return o.id === c.id; }); });
  };

  P.shop = function () {
    var self = this, open = (this.state === 'fight' && !this.outroT || this.state === 'cards' || this.state === 'choice' || this.state === 'chest' || this.state === 'between');
    function item(id, name, why) {
      var n = self.bought[id], cost = id === 'repair' ? PG.SHOP.repair + 50 * n : id === 'max_hp' ? 150 + 100 * n : id === 'ward' ? 120 : id === 'reroll' ? self._freeRerolls > 0 ? 0 : PG.SHOP.reroll * (n - self._freeRerollsUsed + 1) : PG.SHOP[id] * (n + 1);
      why = !open ? 'closed' : why || (!Number.isFinite(self.gold) || self.gold > Number.MAX_SAFE_INTEGER || self.gold + 1e-8 < cost ? 'gold' : '');
      var row = { id: id, name: name, cost: cost, ok: !why, why: why, n: n };
      if (id === 'main_up') { row.level = n; row.value = self.mainDamage(); row.nextValue = self.mainDamage(n + 1); row.nextTrait = ['rapid', 'pierce', 'multishot', 'critical', 'blast'][Math.floor(n / 5) % 5]; row.nextTraitRank = Math.floor(n / 25) + 1; row.levelsToTrait = 5 - n % 5; }
      return row;
    }
    return [item('reroll', '다시 뽑기', this.state !== 'chest' ? 'cards' : !this._alternatives().length && 'none'),
      item('repair', '긴급 수리', this.core.hp >= this.core.maxHp && 'full'),
      item('main_up', '주포 강화'),
      item('max_hp', '최대 체력', this.state !== 'between' ? 'cards' : this.bought.max_hp >= 3 ? 'max' : ''),
      item('ward', '보호막', this.state !== 'between' ? 'cards' : this.wardNext || this._wardFull() ? 'max' : '')];
  };

  P.buy = function (id) {
    var row = this.shop().find(function (r) { return r.id === id; });
    if (!row || !row.ok) return false;
    this.gold = Math.max(0, this.gold - row.cost);
    this.bought[id]++;
    if (id === 'reroll' && this._freeRerolls > 0) { this._freeRerolls--; this._freeRerollsUsed++; }
    if (id === 'max_hp') { var gain = this.baseMaxHp * 0.1; this.core.maxHp += gain; this.core.hp += gain; }
    if (id === 'ward') this.wardNext = true;
    if (id === 'main_up' && this.bought.main_up % 5 === 0) this._ev({ t: 'mainTrait', id: row.nextTrait, level: this.bought.main_up });
    if (id === 'repair') this._heal(this.core.maxHp * PG.SHOP.heal, 'repair');
    if (id === 'reroll') this.offer = this._chestOffer(this.offer);
    if (this.choice) this.choice.gold = Math.floor(this.gold);
    this._ev({ t: 'buy', id: id, cost: row.cost, n: this.bought[id] });
    return true;
  };

  // ── 능력치 ─────────────────────────────────────────────
  P.repairInfo = function () {
    var o = this.oc.repair, free = this.state === 'fight' && !this.outroT && !this.clearT && !o.locked && !o.cd && !this.overheat && this.core.hp < this.core.maxHp - 0.5;
    var row = this.shop().find(function (r) { return r.id === 'repair'; });
    return { mode: free ? 'free' : 'buy', cost: free ? 0 : row.cost, ok: free || row.ok, why: free ? '' : row.why, cd: o.cd };
  };
  P.repairNow = function () { var info = this.repairInfo(); return info.ok && (info.mode === 'free' ? this.overclock('repair') : this.buy('repair')); };
  P.setAutoMain = function (on, reserve) { this.autoMain = { on: !!on, reserve: Math.max(0, Number(reserve) || 0) }; };

  P.power = function () { var last = PG.POWER[PG.POWER.length - 1]; return this.picks < PG.POWER.length ? PG.POWER[this.picks] : { dmg: Math.min(1e200, last.dmg * Math.pow(1.08, this.picks - PG.POWER.length + 1)), pierce: last.pierce, boom: last.boom, say: last.say }; };
  P.damage = function () { return Math.min(1e200, PG.CORE.damage * (1 + this._eff('cpu')) * this.power().dmg * (this.has.hotfix ? N.hotfix.dmg : 1) * (this.arms.length ? 1 : this.rule.solo || 1)); };
  P._trait = function (index) { return Math.max(0, Math.floor((Math.floor(this.bought.main_up / 5) + 4 - index) / 5)); };
  P._mainMul = function (level) { var steps = Math.floor(level / 5), multi = Math.max(0, Math.floor((steps + 2) / 5) - 3), blast = Math.max(0, Math.floor(steps / 5) - 3), rapid = Math.max(0, 1 + Math.floor((steps + 4) / 5) * 0.18 - 2); return (1 + level * PG.SHOP.damage) * (1 + 0.2 * (multi + blast) + rapid); };
  P.mainDamage = function (level) { return Math.min(1e200, this.damage() * this._mainMul(level === undefined ? this.bought.main_up : level) * (this.arms.length && this.arms.every(function (t) { return t.def.support; }) ? this.rule.solo || 1 : 1)); };
  // 주포와 드론에 함께 걸리는 발사 속도 배수
  P._rateMul = function () {
    return (1 + this._eff('fiber_link')) * (this.has.gpu_mining ? N.mining.fire : 1) * (this.rushT > 0 ? N.bounty.fire : 1) *
      (this.oc.rapid_fire.on > 0 ? this.ocDef.rapid_fire.mul : 1) * (this.overheat > 0 ? PG.HEAT.overheatFire : 1);
  };
  P.fireRate = function () { return PG.CORE.fireRate * this._rateMul() * Math.min(2, 1 + this._trait(0) * 0.18); };
  P.hwEffect = function (id) { return this.legacyHardware || !PG.Hardware ? 0 : PG.Hardware.effect(id, this.hw[id]); };
  P.critChance = function () { return PG.CORE.crit + this.hwEffect('crit') + (this.has.overload_burst ? N.burst.crit : 0); };
  P._roll = function (base, main) {
    var chance = this.critChance() + (main ? this._trait(3) * 0.1 : 0), crit = this.rand() < Math.min(1, chance);
    return { dmg: Math.min(1e200, base * (crit ? PG.CORE.critMul + this.hwEffect('critDamage') + (this.has.overload_burst ? N.burst.critMul : 0) + Math.max(0, chance - 1) : 1)), crit: crit };
  };

  // ── 카드 ───────────────────────────────────────────────
  P._addCard = function (id) {
    if (this.has[id] || !PG.CARDS.some(function (c) { return c.id === id; })) return false;
    var before = this.synergy();
    this.has[id] = true; this.cards.push(id);
    if (!this.drops || this.state === 'cards') this.picks++;
    if (PG.Drops.CATS[id] && this.cats.length < this.slots().cat.max) this.cats.push({ id: id, lv: 1 });
    if (id === 'hotfix') { this.heat = 0; if (this.overheat > 0) { this.overheat = 0; this._ev({ t: 'overheatEnd' }); } }
    this._synergyChanged(before); return true;
  };

  P._sync = function () {
    var i;
    for (i in this.oc) { this.oc[i].cdMax = this._cdMax(i); this.oc[i].cd = Math.min(this.oc[i].cd, this.oc[i].cdMax); }
    while (this.turrets.length < (this.has.dual_laser ? 2 : 1)) {
      i = this.turrets.length;
      this.turrets.push({ x: 0, y: 0, a: i ? Math.PI / 2 : -Math.PI / 2, m: i ? Math.PI / 2 : -Math.PI / 2, fireT: 9, tid: 0, ok: false });
      this._mount(this.turrets[i], 0);
    }
    if (this.has.proxy_drone && !this.drones.length) this.drones.push({ x: N.drone.orbit, y: 0, px: N.drone.orbit, py: 0, a: 0, fireT: 9, o: 0, cd: 0.3, tid: 0 });
    if (this.has.proxy_drone && this.has.swarm_drone) for (i = this.drones.filter(function (d) { return !d.syExtra; }).length; i < N.swarm.n; i++) this.drones.push({ x: N.drone.orbit, y: 0, px: N.drone.orbit, py: 0, a: 0, fireT: 9, o: (this.drones.length ? this.drones[0].o : 0) + i * TAU / N.swarm.n, cd: 0.3 + i * 0.1, tid: 0 });
    if (this.has.proxy_drone && this._syLevel('swarm') >= 1 && !this.drones.some(function (d) { return d.syExtra; })) this.drones.push({ x: N.drone.orbit, y: 0, px: N.drone.orbit, py: 0, a: 0, fireT: 9, o: Math.PI, cd: 0.3, tid: 0, syExtra: true });
    if (this._syLevel('swarm') < 1) this.drones = this.drones.filter(function (d) { return !d.syExtra; });
    if (this.has.backup_bot && !this.bots.length) this.bots.push({ x: 0, y: -105, px: 0, py: -105, o: -Math.PI / 2 });
    this.slowR = this.has.slow_sandbox ? N.slow.r : 0;
    if (this.has.reflect_firewall && !this.arcs.length) {
      for (i = 0; i < N.reflect.arcs; i++) {
        var a = i * TAU / N.reflect.arcs;
        this.arcs.push(this.world.addArc({ x: 0, y: 0, r: N.reflect.r, a0: a, a1: a + N.reflect.arcLen, thick: 10, group: G.BARRIER, rest: 1, ud: { kind: 'reflect' } }));
      }
    }
  };

  P.pick = function (id) {
    if (this.state !== 'cards' || this.offer.indexOf(id) < 0) return false;
    if (PG.weapon(id)) { if (this._addArm(id)) this.picks++; } else this._addCard(id);
    this._sync();
    this.offer = null; this.state = 'fight';
    this._ev({ t: 'pick', id: id });
    this._startWave(this.wave + 1);
    return true;
  };

  // 갈림길에서 돌아가도 칩은 모두 지킨다.
  P._makeChoice = function () {
    var n = this.wave + 1, st = PG.stage(n, this.mainWaves), more = PG.stageGold(n / PG.STAGE_LEN, this.diff, this.mainWaves);
    var level = (n - this.mainWaves) / PG.STAGE_LEN;
    var skin = level > this.coreSkin ? PG.coreSkin(level) : null;
    var to = n + PG.STAGE_LEN;
    var moreChips = this.rewardPreview(to).B;
    return { skin: skin, stage: n / PG.STAGE_LEN + 1, from: n + 1, to: to, endless: n >= this.mainWaves, gold: Math.floor(this.gold), more: more, chips: this.chips, moreChips: moreChips, mul: st.gold, heal: st.heal };
  };
  P.advance = function () {
    if (this.state !== 'choice') return false;
    this._ev({ t: 'advance', stage: this.choice.stage });
    this._heal(this.core.maxHp * this.choice.heal, 'stage');
    this.choice = null; this.state = 'between';
    return true;
  };
  P.retreat = function () {
    if (this.state !== 'choice') return false;
    this.state = 'won'; this._ev({ t: 'retreat', chips: this.chips }); this._ev({ t: 'won' });
    return true;
  };
  P.payout = function () {
    var amount = this.chips;
    if (this.outroT > 0 && this.state !== 'lost') {
      amount += this._clearChips().paid;
    } else if (this.state === 'lost' || this.state === 'fight' && !this.clearT) {
      // 끝낸 웨이브는 이미 받았다. 지금 싸우는 웨이브의 처치만 센다.
      var progress = Math.floor(Math.max(0, this.kills - this.drops.killsAt) / 300);
      amount += Math.round(Math.round(Math.min(3, progress) * this._diffFactor('lose')) * (1 + this.hwEffect('chip')));
    }
    if (this._firstRun && this.state === 'lost') amount = Math.max(10, amount);
    else if (this.state === 'lost' && amount === 0) amount = 1;
    return amount;
  };

  // 보스 탄은 단별 고정 피해가 기준이다. 무한에서는 본편 마지막 웨이브 이후의 증가분만 적용한다.
  P.bossShotScale = function () {
    return this.wave < this.mainWaves ? this._diffFactor('dmg') : this.waveDef().dmg / PG.waveDef('easy', this.mainWaves - 1).dmg;
  };
  P._diffFactor = function (key) { var d = this.wave < this.mainWaves && PG.DIFFS && PG.DIFFS[this.diff || 'easy']; return d && typeof d[key] === 'number' ? d[key] : 1; };

  P.waveChips = function (n, grade) {
    var boss = n % PG.STAGE_LEN === 0;
    var stage = Math.max(0, Math.floor((Math.min(n, this.mainWaves) - 1) / PG.STAGE_LEN));
    var scale = 1 + (PG.GRADE.stageStep || 0) * stage;
    var amount = PG.GRADE.chips[grade] * scale * (boss ? (PG.GRADE.bossMultiplier || 4) : 1);
    if (boss && (this.diff === 'endless' || n > this.mainWaves)) amount = Math.round(12.5 * PG.GRADE.multiplier[grade] * scale);
    return Math.round(amount * this._diffFactor('clear') * (1 + this.hwEffect('chip')));
  };
  P._finishWaveGrade = function () {
    if (this.lastWaveGrade) return;
    var ev = PG.scoreWaveGrade(this);
    if (ev.wave > this.waveCredit.wave && !(this._gradeTrack.legacy && this.waveDef().boss)) {
      ev.chips = this.waveChips(ev.wave, ev.grade);
      this.chips += ev.chips;
      this.waveCredit = { wave: ev.wave, total: this.waveCredit.total + ev.chips };
    }
    this.lastWaveGrade = ev;
    this._gradeTrack.waves.push(ev);
    this._ev(ev);
  };
  P.gradeReport = function () { return this._gradeReport; };

  // 진입 기록과 격파 기록은 따로 센다. 현재 보스의 격파 기록은 연출 전에 이미 올라갔다.
  P._rewardAmount = function (n, why) {
    var endless = this.diff === 'endless' || n > this.mainWaves;
    if (!endless) return why === 'clear' && (n !== this.wave + 1 || this.clearBonus) ? Math.round((20 + n * 2) * (n === this.wave + 1 && this._gradeReport ? this._gradeReport.multiplier : 1) * this._diffFactor('clear')) : 0;
    if (why === 'record') return n > this.record || this._ownRecord('wave', n) ? 2 : 0;
    if (why !== 'clear' || (n === this.wave + 1 && !this.clearBonus)) return 0;
    var multiplier = n === this.wave + 1 && this._gradeReport ? this._gradeReport.multiplier : 1;
    return this.endlessClear(n, multiplier);
  };
  // 칸에서 이어 한 판이 전에 스스로 올린 기록이면 다시 세어도 원장과 같다
  P._ownRecord = function (kind, n) { return !!this.ownRecords && this.ownRecords[kind].some(function (r) { return n >= r[0] && n <= r[1]; }); };
  P.endlessClear = function (n, multiplier) {
    return Math.round(25 * (n > this.endlessBossBest || this._ownRecord('boss', n) ? 1 : 0.5) * multiplier);
  };
  P.firstSKey = function (n) {
    return this.diff === 'endless' || n > this.mainWaves ? 'endless:' + n : this.diff + ':' + n / PG.STAGE_LEN;
  };
  // 지금 보스를 깨면 받는 칩. first는 저장 하나에서 한 번뿐인 몫 [이름, 칩]이다
  P._clearChips = function () {
    var n = this.wave + 1, report = this._gradeReport, first = [], factor = this._diffFactor('clear');
    var base = this.lastWaveGrade && !this._gradeTrack.legacy ? 0 : this._rewardAmount(n, 'clear');
    if (this.diff === 'endless' || n > this.mainWaves) {
      if (this.lastWaveGrade && !this._gradeTrack.legacy && (n > this.endlessBossBest || this._ownRecord('boss', n))) {
        var mul = PG.GRADE.multiplier[this.lastWaveGrade.grade];
        first.push(['boss:' + n, Math.round(25 * mul) - Math.round(12.5 * mul)]);
      }
      var again = base ? Math.round(25 * 0.5 * (report ? report.multiplier : 1)) : 0;
      if (base > again) { first.push(['boss:' + n, base - again]); base = again; }
    } else if (!this._firstClear[(this.diff || 'easy') + ':' + n / 5]) first.push(['firstClear:' + (this.diff || 'easy') + ':' + n / 5, Math.round(20 * factor)]);
    if (report && report.firstS && !this._gradePaid) first.push(['firstS:' + this.firstSKey(n), Math.round(10 * factor)]);
    return this._sumChips({ base: base, first: first, bonus: 1 + this.hwEffect('chip') });
  };
  P._sumChips = function (r) { r.paid = Math.round(r.first.reduce(function (sum, f) { return sum + f[1]; }, r.base) * r.bonus); return r; };
  // 등급 화면에 적는 칩. 줄을 더하면 실제로 받는 칩과 같다
  P._showChips = function (r) {
    function part(name) { return r.first.reduce(function (sum, f) { return f[0].indexOf(name + ':') === 0 ? Math.round(f[1] * r.bonus) : sum; }, 0); }
    var s = part('firstS'), clear = part('firstClear');
    var hasBoss = r.first.some(function (f) { return f[0].indexOf('boss:') === 0; });
    if (!r.base && !hasBoss) {
      if (clear > 0 && s > 0) clear = r.paid - s;
      else if (clear > 0) clear = r.paid;
      else if (s > 0) s = r.paid;
    }
    return { boss: this.lastWaveGrade ? this.lastWaveGrade.chips : 0, clear: r.paid - s - clear, firstS: s, firstClear: clear };
  };
  // 다른 판이 이미 받은 몫을 판의 칩에서 뺀다. taken(이름)이 참이면 다른 판이 받은 것이다
  P.dropFirsts = function (taken) {
    var self = this, cut = 0, stageStart = Math.floor(this.wave / PG.STAGE_LEN) * PG.STAGE_LEN;
    this.bonuses.forEach(function (r) {
      var kept = r.first.filter(function (f) { return !taken(f[0]); }), was = r.paid;
      if (kept.length === r.first.length) return;
      r.first.forEach(function (f) { if (kept.indexOf(f) < 0) { delete self._earnedFirstClear[f[0].replace('firstClear:', '')]; delete self._earnedFirstS[f[0].replace('firstS:', '')]; } });
      r.first = kept; self._sumChips(r); cut += was - r.paid;
      if (r.why === 'record' && r.wave >= stageStart && self._stageRecordChips > 0) self._stageRecordChips = Math.max(0, self._stageRecordChips - (was - r.paid));
      if (self.state === 'choice' && r.why === 'clear' && r.wave === self.wave && self._gradeReport) { self._gradeReport.chips = self._showChips(r); self._gradeReport.firstS = kept.some(function (f) { return f[0].indexOf('firstS:') === 0; }); }
    });
    this.chips -= cut;
    if (cut && this.choice) this.choice.chips = this.chips;
  };
  P._reward = function (why) {
    var n = this.wave + 1, amount = this._rewardAmount(n, why), row = why === 'clear' ? this._clearChips() : why === 'record' && amount ? this._sumChips({ base: 0, first: [['wave:' + n, amount]], bonus: 1 + this.hwEffect('chip') }) : null;
    if (why === 'clear' && !this.clearBonus) return;
    if (why === 'clear' && this._gradeReport && this._gradeReport.firstS) this._gradePaid = true;
    if (why === 'boss') {
      this.bossBest = Math.max(this.bossBest, n);
      this.clearBonus = true;
    }
    if (why === 'clear') {
      this.clearBonus = false;
      if (this.diff === 'endless' || n > this.mainWaves) this.endlessBossBest = Math.max(this.endlessBossBest, n);
      if (n === this.mainWaves && this.diff !== 'endless') this.mainCleared = true;
      var key = (this.diff || 'easy') + ':' + (n / 5);
      if (n <= this.mainWaves && this.diff !== 'endless' && !this._firstClear[key]) this._firstClear[key] = this._earnedFirstClear[key] = true;
    }
    if (row) {
      amount = row.first.reduce(function (sum, f) { return sum + f[1]; }, row.base);
      if (row.first.length) { row.why = why; row.wave = this.wave; this.bonuses.push(row); }
    }
    if (amount) this._chip(amount, why);
  };

  P._makeOffer = function () {
    var self = this, plans = this._dropPlans(), plan = plans.length === 1 ? plans[0] : plans[this.rand() < 0.5 ? 0 : 1], arms = plan.arms.slice(), cards = plan.cards.slice(), out = [], evo = this.lab ? [] : PG.WEAPONS.filter(function (w) { return w.kind === 'evo' && self.canArm(w.id); });
    if (evo.length) out.push(evo[Math.floor(this.rand() * evo.length)].id);
    while (plan.w-- > 0) out.push(arms.splice(this._drawTier(arms, true), 1)[0].id);
    while (plan.c-- > 0) out.push(cards.splice(this._drawTier(cards, false), 1)[0].id);
    return out;
  };

  // ── 오버클럭 ───────────────────────────────────────────
  // 충전 시작 때 카드의 절약 시간을 한 번만 뺀다. 단과 방열판은 영향을 주지 않는다.
  P._firewallRecharge = function () {
    var seconds = this.oc.firewall.cdMax;
    if (this.has.hotfix) seconds -= 3;
    if (this.has.load_balancer) seconds -= 2.5;
    return seconds;
  };

  P._nearCore = function () {
    var r = PG.OC_NEAR.r, near = 0, i, e;
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (hyp(e.b.x, e.b.y) - e.b.r < r) near++; }
    return near;
  };

  var autoAt = { repair: [.6, .7], firewall: [.4, .6], cooling: [65, 55], rapid: 8 };
  PG.autoCriteria = function (id) {
    if (id === 'repair') return autoAt.repair.map(function (v) { return '체력 ' + Math.round(v * 100) + '%'; });
    if (id === 'firewall') return ['충돌 ' + autoAt.firewall[0] + '초 전', '충돌 ' + autoAt.firewall[1] + '초 전 · 보스 돌진'];
    if (id === 'cooling') return ['발열 ' + autoAt.cooling[0], '발열 ' + autoAt.cooling[1] + ' · 과열 · 근접 ' + PG.OC_NEAR.n];
    if (id === 'rapid') return ['보스 · 정예', '보스 · 정예 · 적 ' + autoAt.rapid + ' 이상'];
  };
  P._autoHardware = function () {
    var self = this, a = this.auto, hp = this.core.hp / this.core.maxHp, level = this.hw.firewall || 0;
    function use(id) { var o = self.oc[id], d = self.ocDef[id]; if (!o || o.locked > 0 || (id === 'firewall' ? o.charges <= 0 : o.cd > 0) || self.overheat > 0 && id !== 'cooling' || id !== 'cooling' && self.heat + (d.heat || 0) >= PG.HEAT.max) return; self.overclock(id, true); }
    if (a.firewall && level && this.enemies.some(function (e) {
      var t = autoAt.firewall[level > 1 ? 1 : 0], b = e.b, v2 = b.vx * b.vx + b.vy * b.vy;
      var closest = v2 ? clamp(-(b.x * b.vx + b.y * b.vy) / v2, 0, t) : 0;
      return Math.hypot(b.x + b.vx * closest, b.y + b.vy * closest) <= self.core.r + b.r + 20 || level > 1 && e === self.boss && e.atk === 'dash';
    })) use('firewall');
    level = this.hw.repair || 0;
    if (a.repair && level && hp <= autoAt.repair[level > 1 ? 1 : 0]) use('repair');
    level = this.hw.cooling || 0;
    if (a.cooling && level && (this.heat >= this.coolAt() || level > 1 && (this.overheat > 0 || this._nearCore() >= PG.OC_NEAR.n))) use('cooling');
    level = this.hw.rapid || 0;
    if (a.rapid && level && this.heat < 55 && (this.boss || this.enemies.some(function (e) { return !!e.elite; }) || level > 1 && this.enemies.length >= autoAt.rapid)) use('rapid_fire');
  };

  P.coolAt = function () { return autoAt.cooling[!this.legacyHardware && this.hw.cooling > 1 ? 1 : 0]; };
  P.ocBonus = function (automatic) { return automatic || this.legacyHardware ? 1 : PG.OC_MANUAL; };
  P.ocAuto = function (id) { var hw = id === 'rapid_fire' ? 'rapid' : id; return this.legacyHardware ? id === 'cooling' : !!(this.hw[hw] && this.auto[hw]); };
  // 화면에 적는 전투 단추의 효과. 자동으로 켜 둔 것은 단추가 없으므로 자동일 때의 값이다
  P.ocText = function (id) {
    var d = this.ocDef[id], auto = this.ocAuto(id), bonus = this.ocBonus(auto), sec = Math.round(d.dur * bonus * 100) / 100;
    if (id === 'rapid_fire') return sec + '초 동안 발사 속도 ' + d.mul + '배';
    if (id === 'firewall') return sec + '초 무적 · 적 밀치기 · ' + this.oc[id].maxCharges + '회 충전';
    if (id === 'repair') return '무료 ' + Math.round(d.heal * bonus * 100) + '% · 골드 ' + Math.round(PG.SHOP.heal * 100) + '%';
    if (!auto) return '발열 0 · ' + sec + '초 동안 적 속도 -' + Math.round((1 - d.slow) * 100) + '%';
    return '발열 ' + this.coolAt() + ' 이상' + (!this.legacyHardware && this.hw.cooling > 1 ? ' · 과열 · 근접 ' + PG.OC_NEAR.n + '마리' : '');
  };

  P.overclock = function (id, automatic) {
    var o = this.oc[id], d = this.ocDef[id];
    if (!o || this.state !== 'fight') return false;
    var why = o.locked > 0 ? 'locked' : this.overheat > 0 && id !== 'cooling' ? 'heat' : (id === 'firewall' ? o.charges <= 0 : o.cd > 0) ? 'cd' : id === 'repair' && this.core.hp >= this.core.maxHp - 0.5 ? 'full' : null;
    if (why === 'cd' && id !== 'firewall' && o.cd <= PG.OC_BUFFER) { o.queued = true; o.queuedAuto = !!automatic; return true; } // 조금 일찍 누른 것은 기억했다가 준비되자마자 쓴다
    o.queued = false;
    if (why) { this._ev({ t: 'ocDeny', id: id, why: why }); return false; }
    if (id === 'firewall') {
      o.charges--;
      if (!o.recharge) o.recharge = this._firewallRecharge();
      o.cd = o.charges ? 0 : o.recharge;
    } else o.cd = o.cdMax;
    var manualBonus = this.ocBonus(automatic);
    o.on = d.dur * manualBonus;
    this._ev({ t: 'oc', id: id, auto: !!automatic }); this._cardOc(id);
    if (id === 'firewall') {
      this.core.shield = o.on;
      this._push(d.r + 60, d.blast);
      this._ev({ t: 'pulse', x: 0, y: 0, r: d.r + 60, kind: 'firewall' });
    } else if (id === 'repair') {
      this._heal(this.core.maxHp * d.heal * manualBonus, 'repair');
    } else if (id === 'cooling') {
      this.heat = 0;
      if (this.overheat > 0) { this.overheat = 0; this._ev({ t: 'overheatEnd' }); }
      this._ev({ t: 'pulse', x: 0, y: 0, r: 900, kind: 'cool' });
    }
    if (d.heat && !this.has.hotfix) {
      this.heat = Math.min(PG.HEAT.max, this.heat + d.heat * (1 - this._eff('sink')) * (this.has.load_balancer ? N.balancer.heat : 1));
      if (this.heat >= PG.HEAT.max && !this._spill()) { this.overheat = PG.HEAT.overheatTime; this._ev({ t: 'overheat' }); }
    }
    return true;
  };

  P._stepOc = function () {
    var i, o, id;
    for (i = 0; i < PG.OVERCLOCKS.length; i++) {
      id = PG.OVERCLOCKS[i].id; o = this.oc[id];
      if (o.on > 0 && (o.on -= DT) <= 1e-9) { o.on = 0; this._ev({ t: 'ocEnd', id: id }); }
      if (o.locked > 0 && (o.locked -= DT) <= 1e-9) { o.locked = 0; this._ev({ t: 'unlock', id: id }); if (!(o.cd > 0)) this._ev({ t: 'ocReady', id: id }); }
      if (id === 'firewall') {
        if (o.charges < o.maxCharges && (o.recharge -= DT) <= 1e-9) {
          o.charges++;
          o.recharge = o.charges < o.maxCharges ? this._firewallRecharge() : 0;
          if (!o.locked) this._ev({ t: 'ocReady', id: id });
        }
        o.cd = o.charges ? 0 : o.recharge; continue;
      }
      if (o.cd > 0 && (o.cd -= DT) <= 1e-9) { o.cd = 0; if (!(o.locked > 0)) { this._ev({ t: 'ocReady', id: id }); if (o.queued) this.overclock(id, o.queuedAuto); } o.queued = false; }
    }
    this.core.shield = this.oc.firewall.on;
    if (this.overheat > 0) {
      if ((this.overheat -= DT) <= 1e-9) { this.overheat = 0; this.heat = PG.HEAT.after; this._ev({ t: 'overheatEnd' }); }
    } else this.heat = Math.max(0, this.heat - PG.HEAT.decay * this.rule.cool * DT);
  };

  // 클릭한 적을 먼저 쏜다. 빈 곳이면 해제. pad: 몸 바깥으로 봐주는 거리(손가락은 넓게)
  P.focus = function (x, y, pad) {
    if (!(pad > 0)) pad = 34;
    var best = null, bd = 1e9, i, e, d, traced = this._trace(x, y, pad);
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i]; e.focus = false; if (e.hidden) continue;
      d = hyp(e.b.x - x, e.b.y - y) - e.b.r;
      if (d < pad && d < bd) { bd = d; best = e; }
    }
    this.focusId = best ? best.id : 0;
    if (best) best.focus = true;
    return !!best || traced;
  };

  // ── 웨이브 ─────────────────────────────────────────────
  function weight(type, born) { var d = PG.ENEMIES[type]; return 1 + (d.split || 0) + (born ? 0 : d.shards || 0); } // 웜은 갈라질 조각까지, 포크 폭탄은 나올 때 데려올 조각까지 센다

  P._wardFull = function () { return this._nextWard() >= 0.5 - 1e-9; };
  P._nextWard = function () {
    return Math.min(0.5, this._eff('quantum_firewall') + (this.wardNext ? 0.15 : 0) + this.chestWard);
  };

  P.waveDef = function (n) {
    if (n == null) n = this.wave;
    if (!this._waveCache || this._waveCache.n !== n || this._waveCache.id !== this.diff)
      this._waveCache = { n: n, id: this.diff, def: PG.waveDef(this.diff, n, this.mainWaves) };
    return this._waveCache.def;
  };
  P._startWave = function (n) {
    var def = this.waveDef(n), self = this, total = 0;
    if (n % PG.STAGE_LEN === 0) { this._gradeTrack = { waves: [] }; this._gradeReport = null; this._stageKills = this.kills; this._stageStartChips = this.chips; this._stageRecordChips = 0; }
    this._waveGradeTrack = { taken: 0 }; this.lastWaveGrade = null;
    this.swirl = this.rand() < 0.5 ? -1 : 1; // 이번 웨이브의 떼가 도는 방향
    this.drops = PG.Drops.start(this.time, this.kills, this.drops);
    this.wave = n; this.waveTime = 0; this.clearT = 0; this.chains = {}; this._setRule(); this.core.ward = this.core.maxHp * this._nextWard();
    this.wardNext = false; this.chestWard = 0; this.sureCount = 0; this.sureBox = false;
    this._spawns = def.groups.map(function (g) {
      total += g.n * weight(g.type);
      return { g: g, left: g.n, t: g.t, spot: self._edge() };
    });
    this.waveTotal = this.remaining = total;
    this._lastSpawn = Math.max.apply(null, def.groups.map(function (g) { return g.t + g.n * g.every; }));
    this._ev({ t: 'wave', n: n, title: def.title, boss: !!def.boss });
    this._reward('record');
    if ((n + 1) % PG.STAGE_LEN === 0) this._reward('wave5');
  };

  // sec초 안에 한 점에서 몰려나올 떼(min마리 이상). 경고 화살표와 안내가 쓴다. 규칙은 바꾸지 않는다
  P.rush = function (sec, min) {
    for (var i = 0, s; i < this._spawns.length; i++) {
      s = this._spawns[i];
      if (s.g.pattern === 'cluster' && s.left === s.g.n && s.left >= (min || 8) && s.t - this.waveTime <= sec) return { n: s.left, t: s.g.t, s: s.spot.s, x: s.spot.x, y: s.spot.y };
    }
    return null;
  };

  // 지금 눌러야 할 오버클럭과 까닭. 안내 글과 시험 손이 쓴다. 규칙은 바꾸지 않는다 → { id, why } 또는 null
  P.advise = function () {
    if (this.state !== 'fight' || this.outroT > 0 || this.clearT > 0) return null;
    var self = this, hp = this.core.hp / this.core.maxHp, near = this._nearCore(), n = this.enemies.length;
    function can(id) { // 눌러도 과열되지 않을 때만 권한다
      var o = self.oc[id], heat = self.has.hotfix ? 0 : self.ocDef[id].heat * (1 - self._eff('sink'));
      return !(o.cd > 0) && !(o.locked > 0) && !(self.overheat > 0 && id !== 'cooling') && self.heat + heat < PG.HEAT.max;
    }
    if (this.boss && this.boss.atk === 'dash' && can('firewall')) return { id: 'firewall', why: 'dash' };
    var rk = this._adviseRoot(can); if (rk) return rk;
    if (hp < 0.6 && can('repair')) return { id: 'repair', why: 'hp' };
    if (hp < 0.8 && near >= PG.OC_NEAR.n && can('firewall') || hp < 0.6 && near >= 5 && can('firewall')) return { id: 'firewall', why: 'near' };
    if (this.rush(0.4, 9) && can('rapid_fire')) return { id: 'rapid_fire', why: 'rush' };
    if ((this.overheat > 0 || this.heat > 62 || hp < 0.6 && this.heat > 40) && can('cooling')) return { id: 'cooling', why: 'heat' };
    if ((n >= 24 || this.boss) && !(this.boss && (this.boss.hidden || this.boss.pull > 0)) && can('rapid_fire')) return { id: 'rapid_fire', why: this.boss ? 'boss' : 'many' };
    return null;
  };

  // 화면 바깥 둘레의 한 점. side 0 오른쪽 1 아래 2 왼쪽 3 위
  P._edge = function (side) {
    var X = C.WALL_X + 100, Y = C.WALL_Y + 180, s = side == null ? Math.floor(this.rand() * 4) : side, u = this.rand() * 2 - 1;
    return { s: s, x: s === 0 ? X : s === 2 ? -X : u * (C.WALL_X - 40), y: s === 1 ? Y : s === 3 ? -Y : u * (C.WALL_Y - 40) };
  };

  P._stepSpawns = function () {
    var i, s, g, p, type, x, y, e;
    for (i = 0; i < this._spawns.length; i++) {
      s = this._spawns[i]; g = s.g;
      while (s.left > 0 && this.waveTime >= s.t && this.enemies.length < PG.LIMIT) {
        if (g.cap && this.enemies.length >= g.cap || this.enemies.length + 1 + (PG.ENEMIES[g.type].shards || 0) > PG.LIMIT) { s.t = this.waveTime + 0.5; break; } // 이미 붐비면 뜸을 들인다
        s.left--; s.t += g.every;
        type = g.type;
        if (type === 'ransom_boss') { this._spawnBoss(); continue; }
        if (type === 'rootkit_boss') { this._spawnRootkit(); continue; }
        if (g.pattern === 'cluster') { x = s.spot.x + (this.rand() - 0.5) * 200; y = s.spot.y + (this.rand() - 0.5) * 200; }
        else { p = this._edge(g.pattern === 'side' ? s.spot.s : null); x = p.x; y = p.y; }
        e = this._spawn(type, x, y, g.elite ? { elite: g.elite } : null);
        if (e.def.shards) this._shards(e, e.def.shards);
      }
    }
  };

  // 시험용 손잡이. 그 자리에 적 하나를 놓는다
  P.spawn = function (type, x, y) { var e = this._spawn(type, x, y); if (e.def.shards) this._shards(e, e.def.shards); return e; };

  // 이 난이도의 적 값. PG.DIFFS[].foes에 적은 칸만 덮어쓴 새 객체를 주고 PG.ENEMIES는 그대로 둔다. 본편 뒤의 무한 웨이브에서는 덮지 않는다
  // 합친 값은 난이도·종류마다 하나만 만들어 같은 적끼리 같이 쓴다(저장 글이 적마다 늘지 않게). 그래서 e.def를 직접 고치면 안 된다
  var foeDefs = {};
  P._foeDef = function (type) {
    var d = PG.ENEMIES[type], o = this.wave < this.mainWaves && PG.DIFFS && PG.DIFFS[this.diff], f = o && o.foes && o.foes[type], key = this.diff + ':' + type, c = foeDefs[key], r, k;
    if (!d || !f) return d;
    if (c && c.base === d && c.over === f) return c.def;
    r = Object.assign({}, d);
    for (k in f) r[k] = f[k] && typeof f[k] === 'object' ? Object.assign({}, d[k], f[k]) : f[k];
    foeDefs[key] = { base: d, over: f, def: r };
    return r;
  };

  P._spawn = function (type, x, y, o) {
    o = o || {};
    var d = this._foeDef(type), wv = this.waveDef(), hp = d.boss && wv.boss === type && wv.bossHp || d.hp * (d.boss ? 1 : (wv.hp || 1) * (1 + (this.rand() - 0.5) * PG.HP_SPREAD));
    var el = o.elite ? PG.ELITE[o.elite] : null; if (el) hp *= el.hp; hp = Math.min(1e200, hp * this.threat().hp);
    var boss = !!d.boss, cipher = !!d.block;
    var bossDmg = type === wv.boss && (this.diff === 'easy' || type === 'stuxnet_boss') ? wv.bossDmg || 1 : 1;
    var group = boss ? G.BOSS : cipher ? G.CIPHER : G.ENEMY;
    var e = {
      id: ++this._id, type: type, def: d, b: null, hp: hp, maxHp: hp, hitT: 99, stun: 0, slow: 1, atkT: 99,
      shield: el ? Math.min(1e200, hp * el.shield) : 0, chill: 0, frozen: 0, elite: o.elite || null, haste: el ? el.speed : 1, a: Math.atan2(-y, -x), born: this.time, phase: 0, focus: false,
      dead: false, dmg: Math.min(1e200, d.dmg * (wv.dmg || 1) * bossDmg), bite: 0, recoil: 0, out: 0, pend: 0,
      side: (this.rand() < 0.88 ? 1 : -1) * this.swirl, seed: this.rand() * TAU,
      guard: 0, lunge: 0, wind: 0, ring: 150 + this.rand() * 130, ping: d.pingEvery ? d.pingEvery * (0.5 + this.rand() * 0.6) : 0
    };
    e.b = this.world.addBody({
      x: x, y: y, vx: o.vx || 0, vy: o.vy || 0, r: d.r, mass: d.mass, rest: d.rest, fric: 0.25, damp: 0.25, adamp: 2,
      group: group, mask: boss ? G.ENEMY | G.CORE : G.ENEMY | G.CORE | G.CIPHER | (cipher ? 0 : G.BOSS | G.BARRIER),
      walls: true, fixed: false, ud: e
    });
    if (e.elite) PG.Drops.designate(this.drops, e.id);
    this.enemies.push(e);
    return e;
  };

  P._armor = function (e) { return this.has.zero_day || e.nanoFogUntil > this.time ? 0 : e.def.armor; }; // 제로데이와 부식 안개는 장갑을 뚫는다

  // ── 피해·처치 ──────────────────────────────────────────
  P._hurt = function (e, dmg, o) {
    if (e.dead || e.hidden) return 0;
    if (!this.legacyHardware && o.src && (this.hw.blast || this.hw.frost || this.hw.electric || this.hw.pierce || this.hw.swarm)) {
      var weapon = PG.weapon(o.src), families = weapon ? PG.weaponFam(weapon) : [];
      var effectNames = { blast: 'blast', cold: 'frost', volt: 'electric', pierce: 'pierce', swarm: 'swarm' }, bonus = 0, self = this;
      families.forEach(function (family) { bonus += self.hwEffect(effectNames[family]); });
      dmg *= 1 + bonus;
    }
    var armor = o.melt ? 0 : this._armor(e), real = armor ? Math.max(dmg / 4, dmg - armor) : dmg;
    if (e.def.boss) real *= 1 + Math.min(5, this.signatureDB[e.type] || 0) * 0.02;
    if (this.has.zero_day && (e === this.boss || e.def.mass >= 8)) real *= N.zeroDay.boss;
    if (e.exposed > 0) real *= PG.ROOTKIT.expMul; // 추적당했거나 탄을 뱉어 낸 루트킷
    if (this.slowR && hyp(e.b.x, e.b.y) - e.b.r < this.slowR) real *= N.slow.hurt; // 격리된 적은 더 아프다
    if (this.arms.length) real *= this._weakMul(e);
    real = Math.min(1e200, real);
    var soak = Math.min(e.shield, real * PG.SHIELD_LEAK); // 보호막은 반만 깎이고, 남아 있는 동안 몸은 다치지 않는다
    if (e.shield > 0) { e.shield -= soak; real = 0; if (e.shield <= 1e-9) { e.shield = 0; this._ev({ t: 'shieldBreak', x: e.b.x, y: e.b.y, id: e.id, r: e.b.r }); } }
    return this._damageHp(e, real, o, armor, soak, dmg);
  };

  // 백신은 방어·피해 배율을 거치지 않고 체력에서 바로 빼되, 일반 피격과 같은 처치 대기열을 쓴다.
  P._damageHp = function (e, real, o, armor = 0, soak = 0, dmg = real) {
    e.hp -= real; e.hitT = 0;
    if (o.kind === 'zap') e.syVoltUntil = this.time + 2;
    var kill = e.hp <= 1e-9, b = e.b;
    var x = o.x == null ? b.x : o.x, y = o.y == null ? b.y : o.y;
    var hitEvent = { t: 'hit', x: x, y: y, nx: o.nx || 0, ny: o.ny || 0, dmg: real || soak, crit: !!o.crit, type: e.type, id: e.id, kill: kill, kind: o.kind, armor: armor > 0, soak: soak };
    if (o.src) hitEvent.src = o.src; this._ev(hitEvent);
    if (o.crit && this.has.overload_burst) this._blasts.push({ x: x, y: y, dmg: dmg * N.burst.blastMul, skip: e, src: 'overload_burst' });
    if (kill) { e.hp = 0; e.dead = true; e.killBy = o.kind; if (o.src) e.killSrc = o.src; e.crit = !!o.crit; this._dead.push(e); }
    return real;
  };

  // 폭발·처치는 물리 계산이 끝난 뒤 한꺼번에 처리한다
  P._flush = function () {
    var i, k, list, f, e;
    for (i = 0; i < this._blasts.length; i++) {
      f = this._blasts[i];
      this._ev({ t: 'blast', x: f.x, y: f.y, r: f.r || N.burst.blastR, kind: f.kind || 'burst' });
      list = this.world.blast(f.x, f.y, f.r || N.burst.blastR, f.push || 130, FOES);
      for (k = 0; k < list.length; k++) {
        e = list[k].b.ud;
        if (e === f.skip || e.dead || e.hidden) continue;
        this._hurt(e, f.dmg, { kind: f.kind || 'burst', src: f.src });
        if (this._syLevel('blast') >= 1 && f.kind !== 'synergyBlast' && !f.noSynergy) e.syBlastUntil = this.time + 1;
        if (e.dead && (f.kind === 'synergyBlast' || f.noSynergy)) e.syNoChain = true;
        if (e.dead && this._syLevel('blast') >= 2 && f.kind !== 'synergyBlast' && !f.noSynergy) e.syBlastKill = true;
        if (e.dead && f.kind === 'mainBlast') e.syNoChain = true;
        if (!e.dead) continue;
        var fromId = f.fromId || (f.skip && f.skip.id);
        if (fromId && fromId !== e.id) this._ev({ t: 'blastLink', fromId: fromId, eid: e.id, x: f.x, y: f.y, x2: e.b.x, y2: e.b.y, kind: f.kind || 'burst' });
        if (f.id && !e.chainId) { e.chainId = f.id; e.fuseN = f.n; }
      }
    }
    this._blasts.length = 0;
    if (!this._dead.length) return;
    var dead = this._dead; this._dead = [];
    for (i = 0; i < dead.length; i++) this._die(dead[i]);
    this.enemies = this.enemies.filter(function (q) { return !q.dead; });
  };

  P._die = function (e) {
    var b = e.b, d = e.def, x = b.x, y = b.y, vx = b.vx, vy = b.vy, i, a, sp;
    for (i = this.links.length - 1; i >= 0; i--) {
      if (this.links[i].a === e || this.links[i].b === e) { this.world.removeJoint(this.links[i].j); this.links.splice(i, 1); }
    }
    this.world.removeBody(b); this._coldDeath(e); this._newWeaponDeath(e); this._cardKill(e, x, y);
    if (e.syBlastKill) this._syQueue({ kind: 'blast', x: x, y: y, dmg: this.damage() });
    if (e.focus) this.focusId = 0;
    this.kills++;
    if ((!this.outroT || this._bossTick === this.tick) && !this.clearT && this.state === 'fight') {
      PG.Drops.death(this.drops, { id: e.id, boss: e === this.boss }, this.kills,
        this.drops.clock, this.rand, 0.4 + this.hwEffect('eliteChest'));
    }
    this.combo++; this.comboT = 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    if (this.combo === 5 || this.combo % 10 === 0) this._ev({ t: 'combo', n: this.combo });
    var gold = d.gold * (e.elite ? PG.ELITE[e.elite].gold : 1) * (this.has.gpu_mining ? N.mining.gold : 1) * this._bountyMul(e) * this.comboMul() * PG.stage(this.wave, this.mainWaves).gold * (1 + this.hwEffect('gold'));
    this.gold += gold;
    var killEvent = { t: 'kill', id: e.id, kind: e.killBy, x: x, y: y, vx: vx, vy: vy, type: e.type, r: b.r, combo: this.combo, gold: gold, crit: e.crit, a: e.a, elite: e.elite };
    if (e.killSrc) killEvent.src = e.killSrc; this._ev(killEvent);
    var bm = this.power().boom; // 화력 단계: 처치한 자리가 터지고, 거기 휘말려 죽은 적도 다음 순간 터진다
    // 한 시체는 한 번만 터진다: 심지가 붙은 채 죽으면 연쇄 폭발만 한다
    if (bm && !this.outroT && e !== this.boss && !(e.fuse > 0)) this._blasts.push({ x: x, y: y, r: bm.r * (e.elite ? PG.ELITE[e.elite].boom : 1), dmg: this.damage() * bm.mul, push: bm.push, kind: 'boom', skip: e, id: e.chainId, n: e.fuseN, noSynergy: !!e.syNoChain });
    if (e.fuse > 0) this._burst(e); // 심지가 다 타기 전에 죽으면 그 자리에서 터진다
    if (e.chainId || this.rule.chain) this._ignite(e);
    if (d.split && !this.outroT) {
      var spawned = 0;
      this._ev({ t: 'split', x: x, y: y, n: d.split });
      for (i = 0; i < d.split && this.enemies.filter(function (q) { return !q.dead; }).length < PG.LIMIT; i++) {
        a = e.seed + (i + this.rand() * 0.5) * TAU / d.split; sp = 260 + this.rand() * 120;
        var m = this._spawn('bug_mini', x + Math.cos(a) * 14, y + Math.sin(a) * 14, { vx: vx * 0.4 + Math.cos(a) * sp, vy: vy * 0.4 + Math.sin(a) * sp });
        m.recoil = 0.6; m.b.inside = b.inside; spawned++;
      }
      if (spawned < d.split) this.waveTotal = Math.max(0, this.waveTotal - (d.split - spawned));
    }
    this._dieFoe(e);
    if (e === this.boss) {
      var stage = Math.min(4, Math.floor(this.wave / PG.STAGE_LEN) + 1);
      this._finishWaveGrade();
      var waves = this._gradeTrack.waves;
      var report = PG.scoreGrade(stage, waves);
      var complete = waves.length === PG.STAGE_LEN;
      report.multiplier = complete ? PG.GRADE.multiplier[report.grade] : 1;
      var firstSKey = this.firstSKey(this.wave + 1);
      report.firstS = complete && report.grade === 'S' && !(this.wave < this.mainWaves && this.diff === 'easy' && this._firstS[stage]) && !this._firstS[firstSKey];
      if (report.firstS) { this._firstS[firstSKey] = true; this._earnedFirstS[firstSKey] = true; }
      this._gradeReport = report; this._gradeHistory.push({ stage: Math.floor(this.wave / PG.STAGE_LEN) + 1, grade: report.grade }); this._gradePaid = false;
      this.drops.grade = { t: 'grade', grade: report.grade, stage: stage };
      this._reward('boss');
      report.chips = this._showChips(this._clearChips());
      this._ev({ t: 'bossDie', x: x, y: y, type: e.type, a: e.a });
      this.boss = null; this._spawns = []; this.outroT = PG.BOSS.outro; this._bossTick = this.tick;
      this._wipeShots('foe');
    }
  };

  P.comboMul = function () { return 1 + Math.min(PG.COMBO.goldMax, Math.floor(this.combo / 10) * PG.COMBO.goldPer10); };

  P._heal = function (v, kind) {
    var c = this.core, a = Math.min(v, c.maxHp - c.hp);
    c.hp += a;
    this._ev({ t: 'heal', amount: a, kind: kind });
  };

  P._coreHit = function (dmg, x, y, src) {
    if (this.state !== 'fight' || this.outroT > 0 || this.clearT > 0) return;
    dmg = Math.min(1e200, dmg);
    var c = this.core, blocked = c.shield > 0 || this.graceT > 0, soak;
    if (this.boss && (PG.HURT_SRC[src] || src) === this.boss.type) dmg *= 1 + PG.BOSS_PRESSURE * Math.max(0, (this.boss.bossT || 0) - 180) / 60;
    dmg *= (1 - this._eff('ecc_memory')) * this.threat().dmg;
    if (!blocked && this.boss && (this.boss.type === 'stuxnet_boss' && (src === 'stuxnet_fragment' || src === 'stuxnet_spin') || this.boss.type === 'zero_day_boss' && this.wave === 14 && (this.diff === 'hard' || this.diff === 'extreme') && src === 'lance')) {
      var used = this.boss.strikeDamage || 0;
      dmg = Math.min(dmg, Math.max(0, c.maxHp * 0.6 - used));
      if (dmg <= 0) return;
      this.boss.strikeDamage = used + dmg;
    }
    if (!blocked && this.boss && this.boss.type === 'zero_day_boss' && this.wave === 14 && (this.diff === 'hard' || this.diff === 'extreme') && (src === 'zero_day_boss' || src === 'mirrorBoss')) dmg = Math.min(dmg, c.maxHp * 0.6);
    if (src === 'chernobyl_blast' && this.boss && this.boss.type === 'chernobyl_boss' && this.boss.bossT <= 180) {
      var left = this.boss.chips ? this.boss.chips.filter(function (id) { var q = this._byId(id); return q && !q.dead; }, this).length : 3;
      dmg = Math.min(dmg, c.maxHp * 0.55 * left / 3);
    }
    if (!blocked && c.ward > 0) { soak = Math.min(c.ward, dmg); c.ward -= soak; dmg -= soak; if (c.ward <= 1e-9) { c.ward = 0; this._ev({ t: 'wardBreak' }); } if (dmg <= 1e-9) { this._ev({ t: 'coreHit', x: x, y: y, dmg: 0, lost: 0, hp: c.hp, blocked: true, src: src }); return; } } // 양자 방화벽
    if (!blocked && this.stood && dmg >= c.hp && this._useVaccine && (!PG.Settings || PG.Settings.get('vaccineRescue') !== false)) {
      blocked = this._useVaccine('rescue');
    }
    var lost = blocked ? 0 : Math.min(c.hp, dmg), who = PG.HURT_SRC[src] || src;
    if (!blocked) { c.hp -= lost; c.hitT = 0; this._waveGradeTrack.taken += lost / c.maxHp; }
    if (lost > 0 && who) { this.hurt[who] = (this.hurt[who] || 0) + lost; this.lastHit = src; }
    this._ev({ t: 'coreHit', x: x, y: y, dmg: blocked ? 0 : dmg, lost: lost, hp: c.hp, blocked: blocked, src: src });
    if (!this.stood && lost > 0 && c.hp < c.maxHp * PG.LAST_STAND.at) { // 비상 차단. 한 방에 0이 되는 것도 한 번은 버틴다. 밀어내기는 물리 계산이 끝난 뒤에 한다
      this.stood = this._stand = true; this.graceT = Math.max(this.graceT, PG.LAST_STAND.grace); c.hp = Math.min(c.maxHp, Math.max(c.hp, c.maxHp * 0.1) + c.maxHp * this._eff('backup_power'));
      this._ev({ t: 'lastStand', hp: c.hp, src: src });
      return;
    }
    if (c.hp > 0) return;
    if (this._hardwareRevivesUsed < this.hwEffect('revive')) {
      this._hardwareRevivesUsed++; this.graceT = N.backup.grace; c.hp = c.maxHp * 0.3;
      this._ev({ t: 'revive', hp: c.hp, src: src }); return;
    }
    if (this.has.backup_bot && !this.revived) { // 백업에서 한 번 되살린다. 밀어내기는 물리 계산이 끝난 뒤에 한다
      this.revived = this._back = true; this.graceT = N.backup.grace; c.hp = c.maxHp * N.backup.revive;
      this._ev({ t: 'revive', hp: c.hp, src: src });
      return;
    }
    this.state = 'lost'; this._ev({ t: 'lost' });
  };

  P._lastStand = function () {
    var L = PG.LAST_STAND, i, o;
    this._stand = false; this._wipeShots('foe'); this._push(L.r, L.push);
    this.heat = 0; if (this.overheat > 0) { this.overheat = 0; this._ev({ t: 'overheatEnd' }); }
    for (i in this.oc) { o = this.oc[i]; o.locked = 0; if (o.cd > 0) { o.cd = 0; this._ev({ t: 'ocReady', id: i }); } }
    this.oc.firewall.charges = this.oc.firewall.maxCharges; this.oc.firewall.recharge = 0; this.oc.firewall.cd = 0;
    this._ev({ t: 'pulse', x: 0, y: 0, r: L.r, kind: 'firewall' });
  };

  P._revive = function () {
    this._back = false; this._wipeShots('foe');
    this._push(N.backup.r, N.backup.blast);
    this._ev({ t: 'pulse', x: 0, y: 0, r: N.backup.r, kind: 'backup' });
  };

  P._wipeShots = function (side) {
    var s = this.world.shots, i;
    for (i = 0; i < s.length; i++) if (s[i].ud.side === side) s[i].life = 0;
  };

  // 넉백 펄스: 둘레로 들어온 적 탄을 지운다
  P._sweepShots = function (r) {
    var s = this.world.shots, i, p;
    for (i = 0; i < s.length; i++) {
      p = s[i];
      if (p.ud.side === 'foe' && p.life > 0 && hyp(p.x, p.y) < r) { p.life = 0; this._ev({ t: 'fizzle', x: p.x, y: p.y }); }
    }
  };

  // 코어를 중심으로 밀어내기. 맞은 적은 잠깐 조종을 잃는다
  P._push = function (r, strength, dmg, src) {
    var list = this.world.blast(0, 0, r, strength, FOES), i, e;
    for (i = 0; i < list.length; i++) {
      e = list[i].b.ud;
      if (e !== this.boss) e.recoil = Math.max(e.recoil, 0.7);
      if (dmg) this._hurt(e, dmg, { kind: 'pulse', src: src });
    }
  };

  // ── 물리에서 오는 알림 ─────────────────────────────────
  P._onHit = function (p, b, x, y, nx, ny) {
    var u = p.ud, e = b.ud;
    if (u.side === 'foe') { if (b !== this.core.b) return false; this._coreHit(u.dmg, x, y, u.kind); return true; }
    if (b === this.core.b || !e || e.dead || e.hidden) return false;
    var crit = u.crit, dmg = u.dmg;
    if (this._syLevel('pierce') >= 1) {
      dmg *= 1 + 0.15 * (u.syHits || 0);
      if (p.pierce > 0) { u.syHits = (u.syHits || 0) + 1; if (u.syHits >= 3 && this._syLevel('pierce') >= 2 && !u.syBounce) { p.bounces++; u.syBounce = true; } }
    }
    if (this.has.zero_day && !e.opened && e.def.hp >= N.zeroDay.firstHp) { // 제로데이: 큰 적이 처음 맞는 탄은 반드시 치명타
      e.opened = true;
      if (!crit && e.type !== 'cipher') { crit = true; dmg *= PG.CORE.critMul + (this.has.overload_burst ? N.burst.critMul : 0); }
    }
    var sp = hyp(p.vx, p.vy) || 1, k = (u.knock || PG.CORE.knock * (u.kind === 'drone' ? 0.5 : 1)) * (crit ? 1.8 : 1);
    this.world.impulse(b, p.vx / sp * k, p.vy / sp * k, x, y);
    this._hurt(e, dmg, { x: x, y: y, nx: nx, ny: ny, crit: crit, kind: u.kind, src: u.src || (u.kind === 'packet' || u.kind === 'rail' ? 'main' : u.kind === 'drone' ? 'proxy_drone' : undefined) });
    if (u.kind === 'packet' || u.kind === 'rail') {
      if (this._trait(4) || this.has.legend_blast) this._blasts.push({ x: x, y: y, r: 45 + 10 * Math.min(3, this._trait(4)), dmg: u.dmg * (0.25 * Math.min(3, this._trait(4)) + (this.has.legend_blast ? 0.4 : 0)), push: 80, kind: 'mainBlast', skip: e, src: 'main' });
    }
    this._cardHit(p, e, x, y, crit);
    return true;
  };

  P._onBounce = function (p, x, y, nx, ny, arc) {
    this._ev({ t: 'bounce', x: x, y: y, nx: nx, ny: ny, arc: !!arc });
    if (!arc && this.has.ricochet && p.ud.side === 'ally') this._ricochet(p);
    if (!arc || p.ud.side !== 'foe') return;
    // 되돌린 핑은 아군 탄이 된다
    p.ud = { side: 'ally', kind: p.ud.kind, dmg: p.ud.dmg * N.reflect.dmgMul * this._catMul('reflect_firewall'), crit: false, tid: 0, back: true, src: 'reflect_firewall' };
    p.mask = FOES; p.arcMask = 0; p.life = Math.max(p.life, 3);
    p.vx *= N.reflect.speed; p.vy *= N.reflect.speed;
  };

  // 회전 방화벽에 부딪힌 적은 데인다(튕기는 것은 물리가 한다). 법선은 적에서 벽 쪽
  P._onArc = function (b, x, y, nx, ny, arc) {
    var e = b.ud, k = N.reflect;
    if (!e || e.dead || !e.def || arc.ud.kind !== 'reflect' || this.time < (e.arcT || 0)) return;
    e.arcT = this.time + k.every;
    this._hurt(e, this.damage() * k.touch, { x: x, y: y, nx: -nx, ny: -ny, kind: 'arc', src: 'reflect_firewall' });
  };

  P._onContact = function (a, b, x, y, j) {
    var ea = a && a.ud, eb = b && b.ud, source, other;
    if (ea && eb && ea.def && eb.def && !ea.dead && !eb.dead) {
      if (this._syLevel('cold') >= 1 && this.syUsed < 16) { source = ea.frozen > 0 ? ea : eb.frozen > 0 ? eb : null; if (source && source.syColdQueued !== this.tick + 1) { source.syColdQueued = this.tick + 1; this.syUsed++; this._syQueue({ kind: 'coldContact', id: source.id }); } }
      if (this._syLevel('blast') >= 1 && this.syUsed < 16) { source = ea.syBlastUntil > this.time ? ea : eb.syBlastUntil > this.time ? eb : null; other = source === ea ? eb : ea; if (source) { source.syBlastUntil = 0; this.syUsed++; this._syQueue({ kind: 'blastContact', id: other.id, dmg: this.damage() * 0.5 }); } }
    }
    if (this.bumps >= 3) return;
    var m = b && !b.fixed ? Math.min(a.m, b.m) : a.fixed ? b.m : a.m, power = j / m;
    if (power < 170) return;
    this.bumps++;
    this._ev({ t: 'bump', x: x, y: y, power: Math.min(1, power / 600) * Math.min(1, 0.4 + m / 6) });
  };

  // ── 조준·사격 ──────────────────────────────────────────
  // 움직이는 적을 맞힐 앞 지점
  function lead(o, sx, sy, sp) {
    var b = o.b, dx = b.x - sx, dy = b.y - sy, vx = b.vx, vy = b.vy;
    var a = vx * vx + vy * vy - sp * sp, h = dx * vx + dy * vy, c = dx * dx + dy * dy;
    var q = h * h - a * c, t = q > 0 && a < 0 ? (-h - Math.sqrt(q)) / a : 0;
    t = clamp(t, 0, 1);
    return { x: clamp(dx + sx + vx * t, -C.WALL_X, C.WALL_X), y: clamp(dy + sy + vy * t, -C.WALL_Y, C.WALL_Y) };
  }

  function shootable(e) { return !e.dead && !e.hidden && Math.abs(e.b.x) < C.WALL_X - 6 && Math.abs(e.b.y) < C.WALL_Y - 6; }

  // 가깝고 위협적인 적부터. 이미 날아가는 탄으로 죽을 적은 넘긴다
  P._mirrorAimPenalty = function (e, x, y, weight) {
    if (!weight || e.type !== 'mitm_phantom' || !this._mirrorUp(e)) return 0;
    var dx = x - e.b.x, dy = y - e.b.y, d = hyp(dx, dy);
    return d && dx * Math.cos(e.a) + dy * Math.sin(e.a) >= d * Math.cos(e.def.mirror.arc) ? weight : 0;
  };
  P._target = function (x, y, a, curId, notId, ang, mirrorWeight) {
    var best = null, bs = 1e9, i, e, s, d;
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i];
      if (!shootable(e)) continue;
      d = hyp(e.b.x - x, e.b.y - y);
      s = d - e.b.r + e.def.aim + (ang ? Math.abs(wrap(Math.atan2(e.b.y - y, e.b.x - x) - a)) * 45 : 0);
      if (mirrorWeight && !e.focus) s += this._mirrorAimPenalty(e, x, y, mirrorWeight);
      if (e.id === curId) s -= 60;
      if (e.id === notId) s += 700;
      if (e.pend >= e.hp + e.shield) s += 1500;
      if (e === this.boss) s -= clamp((e.bossT - 60) * 4, 0, 320); // 오래 끌면 보스를 먼저 노린다
      if (e.focus) s -= 6000;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  };

  P._byId = function (id) {
    if (id) for (var i = 0; i < this.enemies.length; i++) if (this.enemies[i].id === id) return this.enemies[i];
    return null;
  };

  // 포탑은 코어 테두리 레일을 타고 돈다
  P._mount = function (t, want) {
    if (want != null) t.m = turn(t.m, want, 9 * DT);
    t.x = Math.cos(t.m) * PG.CORE.mount; t.y = Math.sin(t.m) * PG.CORE.mount;
  };

  P._fire = function (x, y, a, kind, base, tid, muzzle) {
    if (kind !== 'drone' && this.has.legend_pierce) base *= this._catMul('legend_pierce');
    var r = this._roll(base, kind !== 'drone'), sp = PG.CORE.shotSpeed, rail = kind === 'rail';
    this.world.addShot({
      x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: kind === 'drone' ? 5 : PG.CORE.shotR, mask: FOES, arcMask: 0,
      pierce: (rail ? N.rail.pierce : 0) + this.power().pierce + (kind !== 'drone' ? this._trait(1) + (this.has.legend_pierce ? 2 : 0) : 0), bounces: (rail ? N.rail.wallBounces : 0) + (this.has.ricochet && kind !== 'drone' ? N.ricochet.bounces : 0), life: PG.CORE.range / sp * (rail ? 1.8 : 1) * (this.has.ricochet ? 1.5 : 1),
      ud: { side: 'ally', kind: kind, dmg: r.dmg, crit: r.crit, tid: tid }
    });
    this._ev({ t: 'shot', x: x + Math.cos(a) * muzzle, y: y + Math.sin(a) * muzzle, a: a, kind: kind });
  };

  P._stepGuns = function () {
    var shots = this.world.shots, i, e, u, t, p, d, a, dead = this.outroT > 0;
    for (i = 0; i < this.enemies.length; i++) this.enemies[i].pend = 0;
    for (i = 0; i < shots.length; i++) {
      u = shots[i].ud;
      if (u.side !== 'ally' || !u.tid || !(e = this._byId(u.tid))) continue;
      e.pend += Math.max(u.dmg / 4, u.dmg - this._armor(e));
    }
    var rate = this.fireRate(), spin = (this.oc.rapid_fire.on > 0 ? 20 : 13) * DT, any = false, ready = true;
    this.fireCd = Math.max(-1, this.fireCd - rate * DT);
    for (i = 0; i < this.turrets.length; i++) {
      t = this.turrets[i]; t.fireT += DT; t.ok = false;
      e = dead ? null : this._target(t.x, t.y, t.a, t.tid, i ? this.turrets[0].tid : 0, true, PG.CORE.mirrorMainAim);
      t.tid = e ? e.id : 0;
      if (!e) { this._mount(t, i ? wrap(this.turrets[0].m + Math.PI) : t.m); t.a = turn(t.a, t.m, 2 * DT); continue; }
      p = lead(e, t.x, t.y, PG.CORE.shotSpeed);
      a = Math.atan2(p.y, p.x);
      if (i && Math.abs(wrap(a - this.turrets[0].m)) < 0.62) a = this.turrets[0].m + (wrap(a - this.turrets[0].m) < 0 ? -0.62 : 0.62);
      this._mount(t, a);
      d = hyp(p.x - t.x, p.y - t.y);
      a = Math.atan2(p.y - t.y, p.x - t.x);
      t.a = turn(t.a, a, spin);
      t.ok = Math.abs(wrap(a - t.a)) < Math.max(0.015, Math.asin(Math.min(1, e.b.r * 0.6 / Math.max(1, d))));
      any = true; if (!t.ok) ready = false;
    }
    if (this.fireCd <= 0 && any) {
      // 두 포탑이 함께 쏘도록 잠깐 맞춰 준다
      this.fireWait += DT;
      if (ready || this.fireWait > 0.12) {
        var shot = false, base = this.mainDamage() * (this.has.dual_laser ? N.dual.shotMul * this._catMul('dual_laser') : 1) * (this.has.rail_packet ? N.rail.shotMul * this._catMul('rail_packet') : 1) * (this.has.ricochet ? N.ricochet.shot : 1);
        for (i = 0; i < this.turrets.length; i++) {
          t = this.turrets[i];
          if (!t.ok) continue;
          this._fire(t.x, t.y, t.a, this.has.rail_packet ? 'rail' : 'packet', base, t.tid, 26);
          for (var extra = 0, count = Math.min(3, this._trait(2)); extra < count; extra++) this._fire(t.x, t.y, t.a + (extra % 2 ? -1 : 1) * 0.12 * (1 + Math.floor(extra / 2)), this.has.rail_packet ? 'rail' : 'packet', base, t.tid, 26);
          t.fireT = 0; shot = true;
        }
        if (shot) { this.fireCd += 1; this.fireWait = 0; }
      }
    }
    for (i = 0; i < this.drones.length; i++) {
      t = this.drones[i]; t.fireT += DT; t.px = t.x; t.py = t.y;
      t.o = wrap(t.o + N.drone.speed * DT);
      t.x = Math.cos(t.o) * N.drone.orbit; t.y = Math.sin(t.o) * N.drone.orbit;
      t.cd = Math.max(0, t.cd - DT * N.drone.fireRate * this._rateMul());
      e = dead ? null : this._syLevel('swarm') >= 2 ? this._swarmTarget(t.x, t.y, PG.CORE.mirrorDroneAim) : this._target(t.x, t.y, t.a, t.tid, this.turrets[0].tid, true, PG.CORE.mirrorDroneAim);
      t.tid = e ? e.id : 0;
      if (!e) { t.a = turn(t.a, t.o, 3 * DT); continue; }
      p = lead(e, t.x, t.y, PG.CORE.shotSpeed); a = Math.atan2(p.y - t.y, p.x - t.x);
      t.a = turn(t.a, a, 11 * DT);
      if (t.cd <= 0 && Math.abs(wrap(a - t.a)) < 0.06) { this._fire(t.x, t.y, t.a, 'drone', this.damage() * N.drone.dmgMul * (this.has.swarm_drone ? N.swarm.dmg * this._catMul('swarm_drone') : 1), t.tid, 16); t.cd = 1; t.fireT = 0; }
    }
  };

  // 코어에서 시작해 적에게 닿고, 거기서 3번 더 튄다
  P._emp = function () {
    var x = 0, y = 0, pts = [0, 0], hit = [], k, i, e, d, best, bd;
    for (k = 0; k <= N.emp.bounces; k++) {
      best = null; bd = k ? N.emp.jump : N.emp.range;
      for (i = 0; i < this.enemies.length; i++) {
        e = this.enemies[i];
        if (!shootable(e) || hit.indexOf(e) >= 0) continue;
        d = hyp(e.b.x - x, e.b.y - y) - e.b.r;
        if (d < bd) { bd = d; best = e; }
      }
      if (!best) break;
      hit.push(best); x = best.b.x; y = best.b.y; pts.push(x, y);
    }
    if (!hit.length) return false;
    this._ev({ t: 'chain', pts: pts });
    for (i = 0; i < hit.length; i++) {
      var r = this._roll(this.damage() * N.emp.dmgMul * this._catMul('chain_emp'));
      if (hit[i] !== this.boss) hit[i].stun = Math.max(hit[i].stun, N.emp.stun);
      this._hurt(hit[i], r.dmg, { crit: r.crit, kind: 'emp', src: 'chain_emp' });
    }
    return true;
  };

  P._stepCards = function () {
    var i, b, c = this.core;
    if (c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * this.hwEffect('regen') * DT);
    this._stepMoreCards();
    if (this.has.chain_emp) {
      this.empT -= DT;
      if (this.empT <= 0) this.empT = this._emp() ? this.empT + N.emp.every : 0;
    }
    if (this.has.knockback_pulse && (this.pulseT -= DT) <= 1e-9) {
      this.pulseT += N.pulse.every;
      this._ev({ t: 'pulse', x: 0, y: 0, r: N.pulse.r, kind: 'card' });
      this._sweepShots(N.pulse.r);
      this._push(N.pulse.r, N.pulse.strength, this.damage() * N.pulse.dmgMul * this._catMul('knockback_pulse'), 'knockback_pulse');
    }
    for (i = 0; i < this.bots.length; i++) {
      b = this.bots[i]; b.px = b.x; b.py = b.y; b.o = wrap(b.o - 1.1 * DT);
      b.x = Math.cos(b.o) * 105; b.y = Math.sin(b.o) * 105;
    }
    if (this.has.backup_bot) {
      this.healAcc += DT;
      if (this.healAcc >= 1 - 1e-9) { this.healAcc -= 1; if (c.hp < c.maxHp) this._heal(N.backup.regen, 'bot'); }
    }
    for (i = 0; i < this.arcs.length; i++) { this.arcs[i].a0 += N.reflect.spin * DT; this.arcs[i].a1 += N.reflect.spin * DT; }
    var rate = this._eff('miner');
    if (rate > 0) {
      this.gold += rate * DT;
      if (Math.abs(this.gold - Math.round(this.gold)) < 1e-8) this.gold = Math.round(this.gold);
      this.mineAcc += rate * DT; this.mineT += DT;
      if (this.mineT >= 5) { this._ev({ t: 'gold', amount: this.mineAcc, x: 0, y: -PG.CORE.r, kind: 'mine' }); this.mineT = 0; this.mineAcc = 0; }
    }
  };

  // ── 적 ─────────────────────────────────────────────────
  // 원하는 속도로 힘을 준다. 힘에 한도가 있어서 밀리면 한동안 날아간다
  P._steer = function (e, vx, vy, acc) {
    var b = e.b, dx = vx - b.vx, dy = vy - b.vy, l = hyp(dx, dy);
    if (l < 1e-6) return;
    var a = Math.min(l * 9, acc) * b.m / l;
    b.fx += dx * a; b.fy += dy * a;
  };

  P._stepEnemies = function () {
    var cool = this.oc.cooling.on > 0 ? this.ocDef.cooling.slow : 1, wall = this.oc.firewall.on > 0, R = this.core.r;
    // 첫 네 웨이브에만 접근을 늦추고 보스부터 원래 압박으로 돌아간다.
    var early = Math.max(0, 1 - this.wave / 4), far = AP.full - (AP.full - AP.far) * early;
    var late = clamp((this.waveTime - this._lastSpawn - 20) / 30, 0, 1); // 오래 끌면 남은 적이 사나워진다
    var i, e, b, d, ux, uy, sp, acc, gap, dt, tx, ty, w, r, fw = this.ocDef.firewall;
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i]; if (e.dead) continue; b = e.b;
      e.hitT += DT; e.atkT += DT; if (e.jam > 0) e.jam -= DT;
      if (!(Math.abs(b.x) < C.WALL_X + 500 && Math.abs(b.y) < C.WALL_Y + 560)) this._rescue(e);
      if (b.inside === false || Math.abs(b.x) > C.WALL_X || Math.abs(b.y) > C.WALL_Y) { if ((e.out += DT) > 14) this._rescue(e); } else e.out = 0;
      d = hyp(b.x, b.y) || 1; ux = -b.x / d; uy = -b.y / d; gap = d - R - b.r;
      // 회전 방화벽은 밖에서 오는 적만 막는다(안에 갇혀 코어를 계속 치지 않게)
      if (this.arcs.length && e !== this.boss && !e.def.block) b.mask = d > N.reflect.r + 4 ? b.mask | G.BARRIER : b.mask & ~G.BARRIER;
      e.slow = cool * (this.slowR && d - b.r < this.slowR ? N.slow.mul : 1); w = this._coldSlow(e);
      if (w === 0) { this._steer(e, 0, 0, 1400); continue; } // 얼어붙음
      e.slow *= w; if (e.muck > 0) { e.muck -= DT; e.slow *= this.rule.mire || PG.ARM.emp.slow; }
      dt = DT * e.slow;
      if (e.type === 'cipher' || e.type === 'root_node') continue; // 보스가 직접 움직인다
      if (wall && d - b.r < fw.r) { // 방화벽: 안쪽 적을 계속 밀어낸다
        w = (1 - (d - b.r) / fw.r) * 1500 + 500;
        b.fx -= ux * w * b.m; b.fy -= uy * w * b.m;
      }
      if (e === this.boss) { if (e.type === 'rootkit_boss') this._stepRootkit(e, d, ux, uy, gap, dt); else this._stepBoss(e, d, ux, uy, gap, dt); continue; }
      if (e.own && this._orbit(e, dt)) continue; // 포크 폭탄을 도는 조각
      if (e.bite > 0) e.bite -= dt;
      if (e.stun > 0) { e.stun -= DT; this._steer(e, 0, 0, 500); continue; }

      sp = e.def.speed * e.slow * (1 + late * 0.6) * e.haste; acc = e.def.acc * e.haste;
      tx = -uy * e.side; ty = ux * e.side; // 코어를 도는 방향
      if (gap < 4 && e.bite <= 0) { this._bite(e, ux, uy); continue; }
      if (e.recoil > 0) {
        e.recoil -= dt;
        this._steer(e, (tx * 0.8 - ux * 0.5) * sp, (ty * 0.8 - uy * 0.5) * sp, acc * 0.22);
        e.a = turn(e.a, Math.atan2(uy, ux), 5 * dt);
        continue;
      }
      if (this.honey && this._lured(e, sp, acc)) continue;
      if (e.def.ai) { if (gap > AP.near) sp *= 1 + (far - 1) * clamp((gap - AP.near) / 120, 0, 1); this[e.def.ai](e, d, ux, uy, tx, ty, sp, acc, dt); continue; } // 3단의 적: js/foes3.js
      if (e.wind > 0 || e.lunge <= 0) {
        if (this._approach(e, ux, uy, gap, dt)) continue;
        if (gap > AP.near) sp *= e.type === 'fork_bomb' && e.b.inside ? AP.bomb : 1 + (far - 1) * clamp((gap - AP.near) / 120, 0, 1);
        else sp *= 1 - (1 - AP.slow) * (e.def.circle ? early : 1) * clamp((AP.near - gap) / 90, 0, 1);
      }
      switch (e.type) {
        case 'crawler': this._crawl(e, d, ux, uy, tx, ty, sp, acc, dt, late); continue;
        case 'bug_worm': // 꿈틀꿈틀 휘며 온다
          w = Math.sin(this.time * 4.2 * e.slow + e.seed) * clamp(gap / 160, 0.15, 1) * 1.05;
          sp *= 1 + 0.35 * Math.sin(this.time * 8.4 + e.seed);
          if (e.lunge > 0) { e.lunge -= dt; this._go(e, ux, uy, 0, e.def.speed * e.slow * AP.dash, acc * 1.6); break; }
          this._go(e, ux, uy, w + this._veer(e, gap), sp, acc); break;
        case 'ddos_tank': if (e.lunge > 0) { e.lunge -= dt; this._go(e, ux, uy, 0, e.def.speed * e.slow * AP.dash, acc * 2); break; }
          this._go(e, ux, uy, 0.12 * e.side + this._veer(e, gap), sp, acc); break;
        case 'trojan': this._trojan(e, d, ux, uy, tx, ty, sp, acc, dt); break;
        case 'fork_bomb': this._forkBomb(e, ux, uy, sp, acc, dt); break;
        case 'cryptojacker': this._jacker(e, d, ux, uy, tx, ty, sp, acc, dt); break;
        default: // 스팸·조각: 떼로 맴돌다가 하나씩 달려든다
          if (e.lunge > 0) { e.lunge -= dt; this._go(e, ux, uy, 0, sp * 1.9, acc * 1.6); break; }
          r = e.ring * (1 + this.enemies.length / 150); // 붐비면 넓게 돈다
          if (d > r + 40) { this._go(e, ux, uy, 0.28 * e.side + 0.2 * Math.sin(this.time * 1.7 + e.seed), sp, acc); break; }
          e.wait = (e.wait || 0) + dt;
          if (e.wait > e.def.circle * (this.waveDef().circle || 1) * (0.4 + e.seed / TAU) * (1 - late * 0.6)) { e.wait = 0; this._windup(e, ux, uy, AP.windup, 2.2); break; }
          w = clamp((d - r) / 60, -1, 1);
          this._steer(e, (tx + ux * w) * sp, (ty + uy * w) * sp, acc);
          e.a = turn(e.a, Math.atan2(ty + uy * 0.7, tx + ux * 0.7), 9 * dt);
      }
    }
  };

  // 달려들기 전에 움츠린다(예고). 끝나면 lunge초 동안 달려든다
  P._windup = function (e, ux, uy, sec, lunge) {
    e.wind = sec; e.leap = lunge; this._ev({ t: 'lungeWarn', x: e.b.x, y: e.b.y, a: Math.atan2(uy, ux), id: e.id, sec: sec, r: e.b.r, type: e.type, elite: e.elite });
  };
  P._veer = function (e, gap) { return AP.bend * e.side * clamp((AP.near - gap) / 120, 0, 1); }; // 코어 둘레에서 비껴 도는 각도
  // 코어 앞에서 한 번 움츠리는 적(버그 웜, 탱커)과 벽을 넘자마자 멈칫하는 돌격 정예. true면 이번 step은 여기서 움직였다
  P._approach = function (e, ux, uy, gap, dt) {
    if (e.wind > 0) {
      this._steer(e, -ux * e.def.speed * AP.back, -uy * e.def.speed * AP.back, e.def.acc * 1.5); e.a = turn(e.a, Math.atan2(uy, ux), 9 * dt);
      if ((e.wind -= dt) <= 0) { e.wind = 0; e.lunge = e.leap; } return true;
    }
    if (e.elite === 'fast' && e.b.inside && !e.told) { e.told = true; this._windup(e, ux, uy, AP.elite, 0); return true; }
    if ((e.type === 'bug_worm' || e.type === 'ddos_tank' || e.type === 'fork_bomb') && gap < (e.type === 'fork_bomb' ? AP.fork : AP.gap) && gap >= 4 && e.b.inside) { this._windup(e, ux, uy, AP.windup * (e.type === 'bug_worm' ? 1 : 1.5), e.type === 'fork_bomb' ? 2.4 : 1.6); return true; }
    return false;
  };

  P._go = function (e, ux, uy, bend, sp, acc) {
    var c = Math.cos(bend), s = Math.sin(bend), x = ux * c - uy * s, y = ux * s + uy * c;
    this._steer(e, x * sp, y * sp, acc);
    e.a = turn(e.a, Math.atan2(y, x), 9 * DT);
  };

  // 코어를 들이받고 튕겨 나간다
  P._bite = function (e, ux, uy) {
    var b = e.b, out = e.def.back * (0.85 + this.rand() * 0.4), side = (this.rand() - 0.5) * 0.9;
    if (this.biteImmune <= 0 && (!this._bitePending || e.dmg > this._bitePending.dmg)) this._bitePending = { dmg: e.dmg, x: -ux * this.core.r, y: -uy * this.core.r, src: e.type };
    b.vx = (-ux - uy * side) * out; b.vy = (-uy + ux * side) * out;
    e.bite = 0.5; e.recoil = e.def.rest2 * (0.8 + this.rand() * 0.5); e.lunge = 0; e.wind = 0; e.wait = 0; e.atkT = 0;
  };

  // 사거리에서 멈춰 옆으로 돌며 핑을 쏜다
  P._crawl = function (e, d, ux, uy, tx, ty, sp, acc, dt, late) {
    var def = e.def, r = (def.range + (e.ring - 215) * 0.5) * (1 - late * 0.5), w = clamp((d - r) / 50, -1, 1);
    var far = d > r + 60 || !e.b.inside, k = e.aimT > 0 ? 0.15 : 1;
    if (far) this._go(e, ux, uy, 0.15 * e.side, sp, acc);
    else {
      this._steer(e, (tx * 0.75 + ux * w) * sp * k, (ty * 0.75 + uy * w) * sp * k, acc);
      e.a = turn(e.a, Math.atan2(uy, ux), 7 * dt);
    }
    if (e.aimT > 0) {
      if ((e.aimT -= dt) <= 0) {
        var a = Math.atan2(uy, ux) + (this.rand() - 0.5) * 0.08;
        this._ping(e.b.x + Math.cos(a) * e.b.r, e.b.y + Math.sin(a) * e.b.r, a, def.pingSpeed, def.pingDmg * (this.waveDef().dmg || 1), 'ping');
        this.world.impulse(e.b, -Math.cos(a) * 60, -Math.sin(a) * 60);
      }
    } else if (!far && shootable(e) && (e.ping -= dt) <= 0) {
      e.ping = def.pingEvery * (0.85 + this.rand() * 0.3); e.aimT = def.windup; e.atkT = 0;
    }
  };

  P._ping = function (x, y, a, sp, dmg, kind) {
    this.world.addShot({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 9, mask: G.CORE, arcMask: G.BARRIER, pierce: 0, bounces: 0, life: 6,
      ud: { side: 'foe', kind: kind, dmg: Math.min(1e200, dmg), crit: false } });
    this._ev({ t: 'ping', x: x, y: y, a: a });
  };

  // 있을 수 없는 자리(먼 바깥, 숫자 깨짐)의 적을 안으로 되돌려 웨이브가 멈추지 않게 한다
  P._rescue = function (e) {
    var b = e.b, x = clamp(b.x || 0, -C.WALL_X + b.r + 4, C.WALL_X - b.r - 4), y = clamp(b.y || 0, -C.WALL_Y + b.r + 4, C.WALL_Y - b.r - 4);
    if (hyp(x, y) < 200) x = 600;
    b.x = b.px = x; b.y = b.py = y; b.vx = b.vy = 0; b.va = 0; b.a = b.a || 0; e.out = 0; this.rescues++;
  };

  // ── 보스 ───────────────────────────────────────────────
  P._spawnBoss = function () {
    var s = this.rand() < 0.5 ? -1 : 1, B = PG.BOSS;
    var e = this.boss = this._spawn('ransom_boss', s * (C.WALL_X + 230), (this.rand() - 0.5) * 300);
    e.atk = null; e.wind = 0; e.next = B.first; e.step = 0; e.dash = 0; e.spin = s; e.orbit = s; e.bossT = 0;
    this._ciphers(e);
    this._ev({ t: 'bossSpawn', x: e.b.x, y: e.b.y });
  };

  // 암호 블록 6개를 사슬로 잇는다. 부서진 자리는 국면이 바뀔 때 다시 채운다
  P._ciphers = function (e) {
    var B = PG.BOSS, i, a, slot = [], c, n = B.blocks, self = this, base = 0;
    this.enemies.forEach(function (q) { if (q.type === 'cipher' && !q.dead) { slot[q.slot] = q; base = Math.atan2(q.b.y - e.b.y, q.b.x - e.b.x) - q.slot * TAU / n; } });
    this.links.forEach(function (l) { self.world.removeJoint(l.j); });
    this.links = [];
    for (i = 0; i < n; i++) {
      if (slot[i]) continue;
      a = base + i * TAU / n;
      var cx = e.b.x + Math.cos(a) * B.ring, cy = e.b.y + Math.sin(a) * B.ring, cr = PG.ENEMIES.cipher.r + 2;
      if (e.b.inside) { cx = clamp(cx, -PG.C.WALL_X + cr, PG.C.WALL_X - cr); cy = clamp(cy, -PG.C.WALL_Y + cr, PG.C.WALL_Y - cr); } // 벽 밖에 생겨 끌려 들어오지 않게
      c = slot[i] = this._spawn('cipher', cx, cy, { vx: e.b.vx, vy: e.b.vy });
      if (this.has.zero_day) c.hp = c.maxHp = c.hp * N.zeroDay.cipher;
      c.slot = i; c.owner = e.id; c.b.inside = e.b.inside;
    }
    var len = 2 * B.ring * Math.sin(Math.PI / n);
    for (i = 0; i < n; i++) {
      this._link(e, slot[i], B.ring, 900, 30);
      this._link(slot[i], slot[(i + 1) % n], len, 260, 10);
    }
  };
  P._link = function (a, b, len, k, c) {
    this.links.push({ a: a, b: b, j: this.world.joint({ a: a.b, b: b.b, len: len, k: k, c: c, max: len * 1.3 }) });
  };

  P._stepBoss = function (e, d, ux, uy, gap, dt) {
    var B = PG.BOSS, b = e.b, ph = B.phases[e.phase], sp = e.def.speed * e.slow, i, c, x, y, r, k;
    e.bossT += DT;
    var rage = e.rage = 1 + clamp((e.bossT - (this.diff === 'extreme' && this.wave < 15 ? 55 : B.rageAt)) / B.rageRamp, 0, 3); // 오래 끌면 공격이 점점 잦고 아파진다
    for (i = 0; i < this.enemies.length; i++) {
      c = this.enemies[i];
      if (c.type !== 'cipher' || c.dead) continue;
      x = c.b.x - b.x; y = c.b.y - b.y; r = hyp(x, y) || 1; k = B.spin * (1 + e.phase * 0.35) * e.spin * c.slow;
      this._steer(c, b.vx - y / r * k, b.vy + x / r * k, 700);
      c.a = Math.atan2(y, x);
      if (c.bite > 0) c.bite -= dt;
      else if (hyp(c.b.x, c.b.y) < this.core.r + c.b.r + 4) { this._coreHit(c.dmg, c.b.x, c.b.y, 'cipher'); c.bite = 1; }
    }
    if (e.bite > 0) e.bite -= dt;
    if (gap < 5 && e.bite <= 0) {
      this._coreHit(e.dmg * rage, -ux * this.core.r, -uy * this.core.r, e.type);
      b.vx = -ux * 300; b.vy = -uy * 300; e.bite = 1.2; e.dash = 0; e.recoil = 0.9;
    }
    if (e.dash > 0) { e.dash -= dt; this._steer(e, ux * B.dashSpeed * e.slow, uy * B.dashSpeed * e.slow, 2600); }
    else if (e.recoil > 0) { e.recoil -= dt; this._steer(e, 0, 0, 260); }
    else if (e.atk) { k = e.atk === 'dash' ? -70 : 0; this._steer(e, ux * k, uy * k, 500); }
    else {
      k = clamp((d - ph.hold) / 60, -1, 1);
      // 위아래 벽에 끼지 않게 옆쪽에서 오르내린다
      if (Math.abs(b.y) > B.sway && b.y * ux * e.orbit > 0) e.orbit = -e.orbit;
      r = (1 - Math.abs(k)) * 1.3 * e.orbit + (Math.abs(b.y) > B.sway + 60 ? 1.5 * e.orbit : 0); sp *= d > 700 ? 2.4 : 1.2;
      this._steer(e, (ux * k - uy * r) * sp, (uy * k + ux * r) * sp, 420);
    }
    e.a = turn(e.a, Math.atan2(uy, ux), 2.5 * dt);
    // 공격: 예고(bossAttack) → 0.65초 뒤 실제(bossStrike)
    if (e.atk) {
      if ((e.wind -= dt) <= 0) { k = e.atk; e.atk = null; e.next = ph.every / rage; this._ev({ t: 'bossStrike', kind: k, x: b.x, y: b.y }); this._strike(e, k, ux, uy); }
    } else if (!(e.dash > 0) && d < 820 && (e.next -= dt) <= 0) {
      k = ph.attacks[e.step++ % ph.attacks.length];
      if (k === 'lock' && !this._lockable().length) k = 'ring';
      e.atk = k; e.wind = k === 'dash' ? B.dashWindup : B.windup; e.atkT = 0;
      this._ev({ t: 'bossAttack', kind: k, x: b.x, y: b.y });
    }
  };

  P._lockable = function () {
    var self = this;
    return PG.OVERCLOCKS.filter(function (o) { return !(self.oc[o.id].locked > 0); });
  };

  P._strike = function (e, kind, ux, uy) {
    var B = PG.BOSS, b = e.b, i, a, n, list, id, m, foe = Math.atan2(uy, ux), key = B.keyDmg * e.rage * this.bossShotScale();
    if (kind === 'ring') {
      // 코어를 향한 부채꼴은 촘촘히, 나머지는 성기게
      // 핑은 암호 블록이 만든다. 블록을 부술수록 코어로 오는 핑이 줄어든다
      n = Math.max(1, Math.ceil(B.phases[e.phase].keys * this.enemies.filter(function (q) { return q.type === 'cipher' && !q.dead; }).length / B.blocks));
      for (i = 0; i < n; i++) { a = foe + (i - (n - 1) / 2) * 0.13; this._ping(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, a, B.keySpeed, key, 'key'); }
      for (i = 1; i < 12; i++) { a = foe + i * TAU / 12; this._ping(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, a, B.keySpeed * 0.8, key, 'key'); }
    } else if (kind === 'lock') {
      list = this._lockable();
      id = list[Math.floor(this.rand() * list.length)].id;
      this.oc[id].locked = B.lockTime;
      this._ev({ t: 'lock', id: id, dur: B.lockTime });
    } else if (kind === 'summon') {
      for (i = 0; i < B.summon; i++) {
        if (this.enemies.length >= PG.LIMIT) break;
        a = foe + Math.PI + (i - (B.summon - 1) / 2) * 0.32;
        m = this._spawn('spam_bot', b.x + Math.cos(a) * (b.r + 24), b.y + Math.sin(a) * (b.r + 24), { vx: Math.cos(a) * 340, vy: Math.sin(a) * 340 });
        m.recoil = 0.5; this.waveTotal++; m.b.inside = Math.abs(m.b.x) < C.WALL_X - m.b.r && Math.abs(m.b.y) < C.WALL_Y - m.b.r;
      }
    } else if (kind === 'dash') {
      e.dash = 1.5; this.world.impulse(b, ux * b.m * 260, uy * b.m * 260);
    } else if (kind === 'shock') {
      this._ev({ t: 'pulse', x: b.x, y: b.y, r: B.shockR, kind: 'boss' });
      this.world.blast(b.x, b.y, B.shockR, 420, G.ENEMY);
      list = this.world.shots;
      for (i = 0; i < list.length; i++) if (list[i].ud.side === 'ally' && hyp(list[i].x - b.x, list[i].y - b.y) < B.shockR) list[i].life = 0;
      if (hyp(b.x, b.y) < B.shockR + this.core.r) this._coreHit(B.shockDmg * e.rage * this.bossShotScale(), -ux * this.core.r, -uy * this.core.r, 'shock');
    }
  };

  P._stepPhase = function () {
    var e = this.boss, B = PG.BOSS;
    if (!e || e.dead) return;
    if (e.type === 'rootkit_boss') return this._rootPhase(e);
    while (e.phase < 2 && e.hp <= e.maxHp * B.phases[e.phase + 1].at) {
      e.phase++; e.step = 0; e.atk = null; e.dash = 0; e.next = 0.9; e.spin = -e.spin;
      this._ciphers(e);
      this.world.blast(e.b.x, e.b.y, 300, 300, G.ENEMY);
      this._ev({ t: 'bossPhase', phase: e.phase });
    }
  };

  // ── 한 걸음 ────────────────────────────────────────────
  P.step = function () {
    if (this.state !== 'fight') return;
    this.tick++; this.time = this.tick * DT;
    if (!this.outroT && !this.clearT) this.drops.clock = (Math.round(this.drops.clock / DT) + 1) * DT;
    this.waveTime += DT; this.syUsed = 0; this._stepSynergy();
    this.biteImmune = this.biteImmune <= DT + 1e-9 ? 0 : this.biteImmune - DT;
    this.core.hitT += DT; this.bumps = 0; if (this.graceT > 0) this.graceT -= DT;
    if (this.combo && (this.comboT -= DT / PG.COMBO.window) <= 0) { this.combo = 0; this.comboT = 0; }
    var needsCooling = this.heat >= this.coolAt();
    this._stepOc();
    if (!this.outroT && !this.clearT && this.autoMain.on) {
      var main = this.shop().find(function (r) { return r.id === 'main_up'; });
      if (main.ok && this.gold - main.cost >= this.autoMain.reserve) this.buy('main_up');
    }
    if (!this.outroT && !this.clearT && !this.legacyHardware) this._autoHardware();
    if (!this.outroT && !this.clearT && this.legacyHardware && needsCooling && !this.oc.cooling.cd && !this.oc.cooling.locked) {
      var before = this.events.length;
      if (this.overclock('cooling', true)) this.events[before].auto = true;
    }
    this._stepSpawns();
    this._stepCards();
    this._stepGuns();
    this._stepArms();
    this._stepChain();
    this._flush();
    this.wells.length = 0;
    this._stepEnemies();
    if (this.state !== 'fight') return;
    if (this.oc.firewall.on > 0) this._shieldShots();
    this._bend();
    this.world.step(DT);
    if (this._bitePending) {
      var bite = this._bitePending;
      this._bitePending = null;
      var wasHp = this.core.hp, wasWard = this.core.ward;
      this._coreHit(bite.dmg, bite.x, bite.y, bite.src);
      if (this.core.hp < wasHp || this.core.ward < wasWard) this.biteImmune = 0.3;
    }
    if (this._stand) this._lastStand();
    if (this._back) this._revive();
    this._flush();
    this._stepPhase();
    this._count();
    if (this.state === 'fight') this._progress();
  };

  // 방화벽 막에 닿은 적 탄은 사라진다
  P._shieldShots = function () {
    var s = this.world.shots, i, p, r = this.ocDef.firewall.r;
    for (i = 0; i < s.length; i++) {
      p = s[i];
      if (p.ud.side === 'foe' && p.life > 0 && hyp(p.x, p.y) < r) { p.life = 0; this._coreHit(p.ud.dmg, p.x, p.y, p.ud.kind); }
    }
  };

  P._count = function () {
    var n = 0, i;
    for (i = 0; i < this._spawns.length; i++) n += this._spawns[i].left * weight(this._spawns[i].g.type);
    for (i = 0; i < this.enemies.length; i++) if (!this.enemies[i].def.block) n += weight(this.enemies[i].type, true);
    this.remaining = n;
  };

  P._progress = function () {
    if (this.state !== 'fight') return;
    var i, e;
    if (!this.clearT && (!this.outroT || this.drops.queued < this.boxes)) {
      PG.Drops.update(this.drops, this.waveTime, this.drops.clock, this.rand, !!this.outroT || this.remaining === 0 && !this.boss);
      this._queueChests();
      if (this.state === 'chest') return;
    }
    this._showGrade();
    if (this.outroT > 0) { // 보스가 무너지면 남은 적이 줄줄이 터진다
      this.outroT -= DT;
      if (this.tick % 3 === 0) for (i = 0; i < 2; i++) if ((e = this.enemies[i]) && !e.dead) { e.dead = true; e.crit = false; this._dead.push(e); }
      if (this.outroT <= 0) {
        for (i = 0; i < this.enemies.length; i++) if (!this.enemies[i].dead) { this.enemies[i].dead = true; this._dead.push(this.enemies[i]); }
        this._flush(); this._count();
        this.core.ward = 0;
        this.outroT = 0; this.clears++; this._reward('clear');
        this._ev({ t: 'waveClear', n: this.wave }); this._ev({ t: 'stageClear', stage: this.clears });
        if (this.waveDef(this.wave + 1)) { this.choice = this._makeChoice(); this.state = 'choice'; this._ev({ t: 'choice', stage: this.choice.stage }); }
        else { this.state = 'won'; this._ev({ t: 'won' }); }
      }
      return;
    }
    if (this.clearT > 0) {
      if ((this.clearT -= DT) <= 0) {
        this.clearT = 0; this.state = 'between';
      }
      return;
    }
    if (this.remaining === 0 && !this.boss) {
      this._finishWaveGrade();
      this.core.ward = 0;
      this.clearT = PG.CLEAR_TIME; this._wipeShots('foe');
      if (this.wave === 1 && this._vaccineGain && !this.vaccinePatch.gained) this._vaccineGain('supply');
      this._ev({ t: 'waveClear', n: this.wave });
      this._heal(this.core.maxHp * PG.WAVE_HEAL, 'wave');
      var g = (this.waveDef().bonus || 0) * PG.stage(this.wave, this.mainWaves).gold;
      if (g) { this.gold += g; this._ev({ t: 'gold', amount: g, x: 0, y: -PG.CORE.r, kind: 'wave' }); }
    }
  };

  // 상태 요약(FNV-1a). 실수의 비트를 그대로 섞는다
  var f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
  P.hash = function () {
    var h = 2166136261, i, e, s;
    function mix(v) { f64[0] = +v || 0; h = Math.imul(h ^ u32[0], 16777619); h = Math.imul(h ^ u32[1], 16777619); h ^= h >>> 15; }
    mix(this.bossBest); mix(this.clearBonus); mix(this.chips); mix(this.record); mix(this.bought.reroll); mix(this.bought.repair); mix(this.bought.main_up); mix(this.shopAt.repair); mix(this.shopAt.main_up);
    mix(this.tick); mix(this.wave); mix(this.state.length); mix(this.core.hp); mix(this.gold); mix(this.kills); mix(this.combo); mix(this.heat);
    for (i = 0; i < PG.OVERCLOCKS.length; i++) { e = this.oc[PG.OVERCLOCKS[i].id]; mix(e.cd); mix(e.on); mix(e.locked); }
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; mix(e.id); mix(e.hp); mix(e.b.x); mix(e.b.y); mix(e.b.vx); mix(e.b.vy); mix(e.fuse); }
    s = this.world.shots;
    for (i = 0; i < s.length; i++) { mix(s[i].x); mix(s[i].y); mix(s[i].vx); mix(s[i].vy); }
    for (i = 0; i < this.turrets.length; i++) mix(this.turrets[i].a);
    for (i = 0; i < this.arms.length; i++) { mix(this.arms[i].a); mix(this.arms[i].cd); }
    for (i = 0; i < this.missiles.length; i++) { mix(this.missiles[i].x); mix(this.missiles[i].y); }
    if (this.sureCount) mix(this.sureCount); if (this.sureBox) mix(-1); // 본편에서는 늘 0이라 섞지 않는다
    return h >>> 0;
  };

  PG.Sim = Sim;
  Sim.util = { clamp: clamp, wrap: wrap, hyp: hyp, turn: turn }; // 뒤에 붙는 파일들이 쓴다
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
