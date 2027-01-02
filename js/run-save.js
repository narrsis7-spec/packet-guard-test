/* 패킷 가드 — 진행 중 판. 영구 강화와 다른 칸에 둔다. */
(function (PG) {
  'use strict';

  var KEY = PG.C.RUN_KEY, VERSION = 1;
  var WORLD = ['time', 'stats', 'bodies', 'shots', 'joints', 'arcs', '_idB', '_idS', '_idJ', '_idA'];

  // 몸체와 적처럼 서로 가리키는 객체는 한 번만 쓰고, 같은 번호는 같은 객체로 되살린다.
  function encode(root) {
    var ids = new Map(), rows = [];
    function copy(v) {
      if (v === undefined) return ['u'];
      if (v === Infinity) return ['inf'];
      if (v === -Infinity) return ['-inf'];
      if (Object.is(v, -0)) return ['-0'];
      if (!v || typeof v !== 'object') return v;
      if (ids.has(v)) return [ids.get(v)];
      var id = rows.length, row = Array.isArray(v) ? [] : {};
      ids.set(v, id); rows.push(row);
      for (var k in v) if (Object.hasOwn(v, k)) row[k] = copy(v[k]);
      return [id];
    }
    copy(root);
    return rows;
  }
  function decode(rows) {
    var items = rows.map(function (r) { return Array.isArray(r) ? [] : {}; });
    function value(v) {
      if (!Array.isArray(v)) return v;
      if (v[0] === 'u') return undefined;
      if (v[0] === 'inf') return Infinity;
      if (v[0] === '-inf') return -Infinity;
      if (v[0] === '-0') return -0;
      if (!Number.isInteger(v[0]) || !items[v[0]]) throw Error('없는 참조');
      return items[v[0]];
    }
    rows.forEach(function (r, i) {
      for (var k in r) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw Error('잘못된 속성');
        items[i][k] = value(r[k]);
      }
    });
    return items[0];
  }

  PG.Sim.prototype.snapshot = function () {
    var s = Object.assign({}, this), w = this.world, world = s.world = {}, contacts = [], debris = [], i;
    delete s._waveCache; delete s.rand; delete s.rule; delete s.ocDef;
    WORLD.forEach(function (k) { world[k] = w[k]; });
    // 지난 충격량은 다음 접촉 계산의 초깃값이다. 빈 칸과 한 step 안에서만 쓰는 작업 배열은 뺀다.
    for (i = 0; i < w._hs; i++) if (w._ha[i]) contacts.push(i, w._ha[i], w._hb[i], w._hn[i], w._ht[i]);
    for (i = w._dh; i >= 0; i = w._dn[i]) debris.push(Object.assign({}, w.debris.items[i]));
    return { v: VERSION, rng: this.rand.state(), rows: encode(s), size: w._hs, contacts: contacts,
      debris: debris, free: Array.from(w._df.subarray(0, w._dfn)) };
  };

  PG.Sim.restore = function (o) {
    if (!o || o.v !== VERSION || !Number.isInteger(o.rng)) throw Error('판 저장 형식');
    var data = decode(o.rows), world = data.world, c = o.contacts;
    if (!Object.hasOwn(data, 'mainWaves')) data.mainWaves = data.diff === 'endless' || data.wave >= 15 || data.wave === 14 && data.state === 'choice' ? 15 : PG.MAIN_WAVES;
    if (!Number.isInteger(data.wave) || !PG.waveDef(data.diff, data.wave, data.mainWaves) || !['fight', 'cards', 'choice', 'chest', 'between', 'won', 'lost'].includes(data.state) ||
        data.core.b.ud !== data.core || !world.bodies.includes(data.core.b) ||
        (data.state === 'cards' && !data.offer.length) || (data.state === 'choice' && !data.choice)) throw Error('깨진 판');
    // 생성자가 이 sim을 바라보는 물리 콜백과 단별 중력, 정의, 작업 배열을 준비한다.
    var s = new PG.Sim({ wave: data.wave, diff: data.diff, plain: data.plain, mainWaves: data.mainWaves }), w = s.world;
    if (!Object.hasOwn(data, 'runId')) { data.runId = 'legacy:' + (data.signatureRun || (data.seed + ':legacy')); data.legacyHardware = true; data.hw = {}; data.diff = 'easy'; }
    data.mainCleared = data.diff !== 'endless' && (data.wave >= data.mainWaves || data.clears * PG.STAGE_LEN >= data.mainWaves);
    if (!Object.hasOwn(data, 'endlessBossBest')) data.endlessBossBest = data.bossBest;
    if (!Object.hasOwn(data, 'auto')) data.auto = { cooling: true, rapid: false, firewall: false, repair: false };
    delete data.auto.chest;
    if (!Object.hasOwn(data, '_hardwareRevivesUsed')) data._hardwareRevivesUsed = 0;
    if (!Object.hasOwn(data, '_freeRerolls')) { data._freeRerolls = 0; data._freeRerollsUsed = 0; }
    if (!Object.hasOwn(data, '_freeRerollsGranted')) data._freeRerollsGranted = data._freeRerolls + data._freeRerollsUsed;
    if (!Object.hasOwn(data, '_vaccineGranted')) data._vaccineGranted = data.legacyHardware ? 0 : Math.floor(PG.Hardware.effect('vaccine', data.hw.vaccine));
    if (!data.vaccinePatch) data.vaccinePatch = { count: 0 };
    var patch = data.vaccinePatch;
    if (patch.count == null) patch.count = 0;
    if (patch.lastGainWave == null) patch.lastGainWave = data.wave - 1;
    if (patch.rollIndex == null) patch.rollIndex = 0;
    if (patch.cooldownUntil == null) patch.cooldownUntil = 0;
    if (patch.gained == null) patch.gained = 0;
    if (patch.used == null) patch.used = 0;
    if (patch.reasons == null) patch.reasons = {};
    if (patch.pending == null) {
      patch.pending = 0;
      patch.cooldownUntil = Math.min(patch.cooldownUntil, data.time + 1);
      patch.gained = Math.max(patch.gained, patch.count + patch.used);
    }
    delete patch.supplyWave;
    delete patch.bought; delete patch.grantWave; delete patch.captureLeft;
    if (!Object.hasOwn(data, '_firstClear')) { data._firstClear = {}; data._earnedFirstClear = {}; data._firstRun = false; data._stageKills = data.kills || 0; }
    if (!Object.hasOwn(data, 'current')) data.current = s.current;
    if (!Object.hasOwn(data, 'bonuses')) data.bonuses = [];
    if (!Object.hasOwn(data, 'declined')) data.declined = [];
    if (!Object.hasOwn(data, 'drops')) data.drops = PG.Drops.start(data.time, data.kills);
    if (!data.drops.queue) data.drops.queue = [];
    if (data.drops.queued == null) data.drops.queued = data.drops.queue.length;
    if (data.boxAt == null) data.boxAt = data.state === 'chest' ? 1 : 0;
    if (data.boxReturn == null) data.boxReturn = data.state === 'chest' ? 'fight' : null;
    if (data.drops.clock == null) data.drops.clock = data.time;
    if (data.drops.opened == null) data.drops.opened = data.state === 'chest';
    if (data.drops.left == null) data.drops.left = 0;
    if (!Object.hasOwn(data, 'usedArms')) data.usedArms = [];
    if (!Object.hasOwn(data, 'sureCount')) data.sureCount = 0;
    if (!Object.hasOwn(data, 'sureBox')) data.sureBox = data.state === 'chest'; // 횟수를 적기 전의 상자는 모두 확정이었다
    if (!Object.hasOwn(data, 'cats')) {
      var maxCats = 3 + (data.legacyHardware ? 0 : PG.Hardware.effect('catalystSlot', data.hw.catalystSlot));
      data.cats = data.cards.filter(function (id) { return PG.Drops.CATS[id]; }).slice(0, maxCats)
        .map(function (id) { return { id: id, lv: 1 }; });
    }
    if (!Object.hasOwn(data, 'mines')) data.mines = [];
    if (!Object.hasOwn(data, 'discs')) data.discs = [];
    if (!Object.hasOwn(data, 'nanobots')) data.nanobots = [];
    if (!Object.hasOwn(data, 'fogs')) data.fogs = [];
    if (!Object.hasOwn(data, 'syPending')) data.syPending = [];
    if (!Object.hasOwn(data, 'syFrost')) data.syFrost = [];
    if (!Object.hasOwn(data, 'syVoltAt')) data.syVoltAt = 0;
    if (!Object.hasOwn(data, 'syUsed')) data.syUsed = 0;
    var firewall = data.oc.firewall;
    if (!Object.hasOwn(firewall, 'charges')) {
      firewall.cdMax = s.oc.firewall.cdMax;
      firewall.dur = s.oc.firewall.dur;
      firewall.maxCharges = 2;
      firewall.charges = firewall.cd > 0 ? 1 : 2;
      firewall.recharge = Math.min(firewall.cdMax, Math.max(0, firewall.cd));
      firewall.cd = 0;
    }
    if (!data._waveGradeTrack || !Number.isFinite(data._waveGradeTrack.taken)) data._waveGradeTrack = { taken: 0 };
    if (!data.waveCredit) data.waveCredit = { wave: 0, total: 0 };
    if (!data.lastWaveGrade) data.lastWaveGrade = null;
    if (!Object.hasOwn(data, 'biteImmune')) data.biteImmune = 0;
    if (!Object.hasOwn(data, '_bitePending')) data._bitePending = null;
    if (data.autoMain && data.autoMain.reserve === 100 && !Object.hasOwn(o.rows[0], 'waveCredit')) data.autoMain.reserve = 0;
    if (!Object.hasOwn(data, 'autoMain')) data.autoMain = { on: false, reserve: 0 };
    if (!Object.hasOwn(data, 'baseMaxHp')) data.baseMaxHp = data.core.maxHp;
    if (!Object.hasOwn(data, 'chestWard')) data.chestWard = 0;
    if (!Object.hasOwn(data, 'wardNext')) data.wardNext = false;
    if (!Object.hasOwn(data, '_stageStartChips')) data._stageStartChips = null;
    if (!Object.hasOwn(data, '_stageRecordChips')) data._stageRecordChips = 0;
    if (!Object.hasOwn(data, 'runStartChips')) data.runStartChips = null;
    if (!Object.hasOwn(data, 'runSpentChips')) data.runSpentChips = null;
    if (!Object.hasOwn(data.bought, 'max_hp')) data.bought.max_hp = 0;
    if (!Object.hasOwn(data.bought, 'ward')) data.bought.ward = 0;
    Object.keys(s).forEach(function (k) {
      if (!['_waveCache', 'rand', 'rule', 'ocDef', '_gradeTrack', '_gradeReport', '_gradeHistory', '_gradePaid', '_firstS', '_earnedFirstS', 'vaccines', 'vaccineState', 'vaccinePatch', 'signatureDB', '_signatureEarned', 'signatureRun'].includes(k) && !Object.hasOwn(data, k)) throw Error('빠진 상태 ' + k);
    });
    delete data.world;
    Object.assign(s, data);
    if (!data.signatureRun) s.signatureRun = data.seed + ':legacy';
    if (!data._gradeTrack || !Array.isArray(data._gradeTrack.waves)) {
      s._gradeTrack = { waves: [], legacy: true };
      if (!data._gradeReport && (data.outroT > 0 || data.state === 'choice')) {
        s._gradeReport = PG.legacyGrade(Math.min(4, Math.floor(s.wave / PG.STAGE_LEN) + 1));
        s._gradeReport.multiplier = 1; s._gradeReport.firstS = false;
        s._gradeReport.chips = { boss: null, clear: data.outroT > 0 ? s._rewardAmount(s.wave + 1, 'clear') : null, firstS: 0 };
      }
    }
    if (s._gradeReport && s._gradeReport.waves && s._gradeReport.waves.length && s._gradeReport.waves.length < PG.STAGE_LEN) {
      s._gradeReport.grade = PG.scoreGrade(s._gradeReport.stage, s._gradeReport.waves).grade;
      if (s._gradeHistory && s._gradeHistory.length) s._gradeHistory[s._gradeHistory.length - 1].grade = s._gradeReport.grade;
      if (s.drops.grade) s.drops.grade.grade = s._gradeReport.grade;
    }
    if (!s._gradeReport && data.state === 'choice') {
      s._gradeReport = PG.legacyGrade(Math.min(4, Math.floor(s.wave / PG.STAGE_LEN) + 1));
      s._gradeReport.multiplier = 1; s._gradeReport.firstS = false;
      s._gradeReport.chips = { boss: null, clear: null, firstS: 0 };
    }
    if (!Object.hasOwn(data, '_gradeHistory')) s._gradeHistory = s._gradeReport ? [{ stage: Math.floor(s.wave / PG.STAGE_LEN) + 1, grade: s._gradeReport.grade }] : [];
    if (s.choice && s.choice.moreChips == null) s.choice.moreChips = s._makeChoice().moreChips;
    if (s.boss && !s.boss.debuffs) s.boss.debuffs = [];
    s.rand = PG.rng(o.rng);
    s.enemies.forEach(function (e) { e.def = s._foeDef(e.type); if (!e.def || e.b.ud !== e) throw Error('적'); });
    s.arms.forEach(function (t) { t.def = PG.weapon(t.id); if (!t.def) throw Error('무기'); if (t.id === 'evo_aegis' && PG.ARM.aegis.absorbMax > 0 && t.absorb == null) t.absorb = PG.ARM.aegis.absorbMax; });
    s._refreshSynergy();
    if (s.state === 'cards') { // 옛 규칙으로 나온 합체 카드는 지금 조건이 안 되면 뺀다
      s.offer = s.offer.filter(function (id) { return !PG.weapon(id) || s.canArm(id); });
      if (!s.offer.length) { s.offer = null; s.state = 'between'; }
    }
    WORLD.forEach(function (k) { w[k] = world[k]; });
    if (o.size !== w._hs) {
      w._hs = o.size;
      w._ha = new Int32Array(o.size); w._hb = new Int32Array(o.size);
      w._hn = new Float64Array(o.size); w._ht = new Float64Array(o.size);
    }
    w._hcount = c.length / 5;
    for (var i = 0; i < c.length; i += 5) {
      var j = c[i]; w._ha[j] = c[i + 1]; w._hb[j] = c[i + 2]; w._hn[j] = c[i + 3]; w._ht[j] = c[i + 4];
    }
    w._dfn = o.free.length; w._df.set(o.free);
    o.debris.forEach(function (d) {
      var n = d._i;
      w.debris.items[n] = Object.assign({}, d); w.debris.count++;
      w._dp[n] = w._dt;
      if (w._dt < 0) w._dh = n; else w._dn[w._dt] = n;
      w._dt = n;
    });
    if (s.state === 'chest') s._mendOffer();
    return s;
  };

  // 저장 뒤 일부만 바뀌거나 잘린 값은 사용하지 않는다.
  function check(text) {
    var h = 0;
    for (var i = 0; i < text.length; i++) h = Math.imul(31, h) + text.charCodeAt(i) | 0;
    return h;
  }
  function store() { return PG.Save.database; }
  function runs() {
    var data = JSON.parse(store().getItem(PG.C.SAVE_KEY) || 'null');
    return data && data.runs || 0;
  }
  var owners = new WeakMap(), latest = null;
  function clear() {
    try { store().removeItem(KEY); return true; } catch (e) { return false; }
  }
  function read() {
    var raw, count;
    try { if (store().getItem(PG.C.SAVE_KEY) == null) return null; raw = store().getItem(KEY); if (raw == null) return null; count = runs(); }
    catch (e) { return null; }
    try {
      var o = JSON.parse(raw);
      // 정산 직후 닫혔거나 진행 칸 지우기가 거부돼도 같은 판을 다시 주지 않는다.
      if (o.v !== VERSION || !Number.isFinite(o.at) || check(JSON.stringify(o.sim)) !== o.check) throw Error('손상');
      var s = PG.Sim.restore(o.sim);
      var permanent = JSON.parse(store().getItem(PG.C.SAVE_KEY) || 'null') || {};
      if ((permanent.closedRuns && permanent.closedRuns[s.runId]) || (o.runs != null && count > o.runs && !(permanent.ledger && Object.hasOwn(permanent.ledger, s.runId)))) {
        if (store().getItem(KEY) === raw) clear();
        return null;
      }
      if (s.state === 'won' || s.state === 'lost') throw Error('끝난 판');
      return { sim: s, raw: raw, at: o.at };
    } catch (e) { return null; } // 못 읽는 판은 지우지 않는다. 옛 창이 새 version의 판을 지울 수 있다
  }
  function broken() {
    try { return store().getItem(PG.C.SAVE_KEY) != null && store().getItem(KEY) != null && !read() && store().getItem(KEY) != null; } catch (e) { return false; }
  }
  function owns(s) {
    if (!owners.has(s) || owners.get(s) === false) return false;
    try {
      var raw = store().getItem(KEY);
      // 저장소 접근이 도중에 막히면 이 창에서 마지막으로 저장한 판만 메모리로 넘긴다.
      return owners.get(s) === raw || (raw === null && owners.get(s) === latest && PG.Save.temporary);
    } catch (e) { return owners.get(s) === null; }
  }
  function pack(s) {
    var json = JSON.stringify(s.snapshot());
    var count = 0;
    try { count = runs(); } catch (e) {}
    return '{"v":' + VERSION + ',"runs":' + count + ',"at":' + Date.now() + ',"rev":' + Math.random() + ',"check":' + check(json) + ',"sim":' + json + '}';
  }
  function write(s, next) {
    if (s.state === 'won' || s.state === 'lost') return false;
    try {
      if (!owners.has(s)) owners.set(s, null);
      if (store().getItem(PG.C.SAVE_KEY) == null) return false;
      var raw = pack(next || s);
      if (!owns(s)) return false;
      store().setItem(KEY, raw);
      owners.set(s, raw); latest = raw;
      return true;
    } catch (e) { return false; }
  }

  PG.RunSave = {
    key: KEY, clear: clear, save: write, owns: owns, broken: broken,
    exportRun: function (s) {
      if (!s || s.state === 'won' || s.state === 'lost' || typeof s.snapshot !== 'function') return null;
      try { return pack(s); } catch (e) { return null; }
    },
    // save: 화면이 들고 있는 영구 저장. 저장소에서 닫힘을 풀면 함께 푼다
    importRun: function (raw, save) {
      if (typeof raw !== 'string') return null;
      var o, s;
      try {
        o = JSON.parse(raw);
        if (!o || o.v !== VERSION || !Number.isFinite(o.at) || !o.sim || typeof o.sim !== 'object' || check(JSON.stringify(o.sim)) !== o.check) return null;
        s = PG.Sim.restore(o.sim);
        if (s.state === 'won' || s.state === 'lost') return null;
      } catch (e) { return null; }
      var db = store(), prevSaveText, permanent, changedSave = false;
      try {
        prevSaveText = db.getItem(PG.C.SAVE_KEY);
        if (prevSaveText == null) return null;
        permanent = JSON.parse(prevSaveText);
        if (!permanent || typeof permanent !== 'object' || Array.isArray(permanent)) return null;
        if (s.runId && permanent.closedRuns && Object.hasOwn(permanent.closedRuns, s.runId)) {
          delete permanent.closedRuns[s.runId];
          db.setItem(PG.C.SAVE_KEY, JSON.stringify(permanent));
          changedSave = true;
        }
        var nextRaw = pack(s);
        db.setItem(KEY, nextRaw);
        owners.set(s, nextRaw); latest = nextRaw;
        if (save && save.closedRuns) delete save.closedRuns[s.runId];
        return s;
      } catch (e) {
        if (changedSave) { try { db.setItem(PG.C.SAVE_KEY, prevSaveText); } catch (_) {} }
        return null;
      }
    },
    join: function (s, save) { PG.Save.join(save, s); },
    bank: function (s, save) {
      if (!owns(s) || PG.Save.finish(save, s, false) === false) return false;
      return write(s);
    },
    buy: function (s, id) {
      // 복사본에서 먼저 결제한다. 저장 실패 시 실제 제안·난수·잔고는 그대로다.
      var next = PG.Sim.restore(s.snapshot());
      if (!next.buy(id)) return false;
      if (!write(s, next)) return null;
      return s.buy(id);
    },
    peek: function () {
      var r = read(); if (!r) return null;
      var s = r.sim;
      var info = { wave: s.wave + 1, diff: s.diff, stage: PG.STAGES.indexOf(s.rule) + 1, gold: Math.floor(s.gold), chips: s.chips || 0, at: r.at };
      if (s.mainWaves != null) info.mainWaves = s.mainWaves;
      return info;
    },
    load: function () {
      var r = read(); if (!r) return null;
      owners.set(r.sim, r.raw);
      return write(r.sim) ? r.sim : null;
    },
    finish: function (s, save) {
      if (!owns(s) || PG.Save.finish(save, s, true) === false) return false;
      if (owners.get(s) !== null) clear();
      owners.set(s, false); latest = null;
      return true;
    }
  };
})(globalThis.PG = globalThis.PG || {});
