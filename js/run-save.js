/* 패킷 가드 — 진행 중 판. 영구 강화와 다른 칸에 둔다. */
(function (PG) {
  'use strict';

  var KEY = 'packet-guard.run.v1', VERSION = 1;
  var WORLD = ['time', 'stats', 'bodies', 'shots', 'joints', 'arcs', '_idB', '_idS', '_idJ', '_idA'];

  // 몸체와 적처럼 서로 가리키는 객체는 한 번만 쓰고, 같은 번호는 같은 객체로 되살린다.
  function encode(root) {
    var ids = new Map(), rows = [];
    function copy(v) {
      if (v === undefined) return ['u'];
      if (v === Infinity) return ['inf'];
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
    delete s.rand; delete s.rule; delete s.ocDef;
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
    if (!Number.isInteger(data.wave) || !PG.WAVES[data.wave] || !['fight', 'cards', 'choice', 'won', 'lost'].includes(data.state) ||
        data.core.b.ud !== data.core || !world.bodies.includes(data.core.b) ||
        (data.state === 'cards' && !data.offer.length) || (data.state === 'choice' && !data.choice)) throw Error('깨진 판');
    // 생성자가 이 sim을 바라보는 물리 콜백과 단별 중력, 정의, 작업 배열을 준비한다.
    var s = new PG.Sim({ wave: data.wave, plain: data.plain }), w = s.world;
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
    if (!Object.hasOwn(data, '_waveGradeTrack')) data._waveGradeTrack = { combo: data.combo || 0, repairs: 0 };
    if (!Object.hasOwn(data, 'biteImmune')) data.biteImmune = 0;
    if (!Object.hasOwn(data, '_bitePending')) data._bitePending = null;
    if (!Object.hasOwn(data, 'autoMain')) data.autoMain = { on: false, reserve: 0 };
    if (!Object.hasOwn(data, 'baseMaxHp')) data.baseMaxHp = data.core.maxHp;
    if (!Object.hasOwn(data, 'wardNext')) data.wardNext = false;
    if (!Object.hasOwn(data.bought, 'max_hp')) data.bought.max_hp = 0;
    if (!Object.hasOwn(data.bought, 'ward')) data.bought.ward = 0;
    Object.keys(s).forEach(function (k) {
      if (!['rand', 'rule', 'ocDef', '_gradeTrack', '_gradeReport', '_gradeHistory', '_gradePaid', '_firstS', '_earnedFirstS', 'vaccines', 'vaccineState', 'vaccinePatch', 'signatureDB', '_signatureEarned', 'signatureRun'].includes(k) && !Object.hasOwn(data, k)) throw Error('빠진 상태 ' + k);
    });
    delete data.world;
    Object.assign(s, data);
    if (!data.signatureRun) s.signatureRun = data.seed + ':legacy';
    if (!data._gradeTrack) {
      s._gradeTrack = { start: data.time - data.waveTime, combo: data.combo || 0, repairs: 0, legacy: true };
      if (!data._gradeReport && (data.outroT > 0 || data.state === 'choice')) {
        s._gradeReport = PG.legacyGrade(Math.min(4, Math.floor(s.wave / PG.STAGE_LEN) + 1));
        s._gradeReport.multiplier = 1; s._gradeReport.firstS = false;
        s._gradeReport.chips = { boss: null, clear: data.outroT > 0 ? s._rewardAmount(s.wave + 1, 'clear') : null, firstS: 0 };
      }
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
    s.enemies.forEach(function (e) { e.def = PG.ENEMIES[e.type]; if (!e.def || e.b.ud !== e) throw Error('적'); });
    s.arms.forEach(function (t) { t.def = PG.weapon(t.id); if (!t.def) throw Error('무기'); if (t.id === 'evo_aegis' && PG.ARM.aegis.absorbMax > 0 && t.absorb == null) t.absorb = PG.ARM.aegis.absorbMax; });
    s._refreshSynergy();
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
    try { raw = store().getItem(KEY); if (raw == null) return null; count = runs(); }
    catch (e) { return null; }
    try {
      var o = JSON.parse(raw);
      // 정산 직후 닫혔거나 진행 칸 지우기가 거부돼도 같은 판을 다시 주지 않는다.
      if (o.runs != null && count > o.runs) {
        if (store().getItem(KEY) === raw) clear();
        return null;
      }
      if (o.v !== VERSION || !Number.isFinite(o.at) || check(JSON.stringify(o.sim)) !== o.check) throw Error('손상');
      var s = PG.Sim.restore(o.sim);
      if (s.state === 'won' || s.state === 'lost') throw Error('끝난 판');
      return { sim: s, raw: raw, at: o.at };
    } catch (e) {
      try { if (raw != null && store().getItem(KEY) === raw) clear(); } catch (_) {}
      return null;
    }
  }
  function owns(s) {
    if (!owners.has(s) || owners.get(s) === false) return false;
    try {
      var raw = store().getItem(KEY);
      // 저장소 접근이 도중에 막히면 이 창에서 마지막으로 저장한 판만 메모리로 넘긴다.
      return owners.get(s) === raw || (raw === null && owners.get(s) === latest && PG.Save.temporary);
    } catch (e) { return owners.get(s) === null; }
  }
  function write(s, next) {
    if (s.state === 'won' || s.state === 'lost') return false;
    try {
      if (!owners.has(s)) owners.set(s, null);
      var json = JSON.stringify((next || s).snapshot());
      var raw = '{"v":' + VERSION + ',"runs":' + runs() + ',"at":' + Date.now() + ',"rev":' + Math.random() + ',"check":' + check(json) + ',"sim":' + json + '}';
      if (!owns(s)) return false;
      store().setItem(KEY, raw);
      owners.set(s, raw); latest = raw;
      return true;
    } catch (e) { return false; }
  }

  PG.RunSave = {
    key: KEY, clear: clear, save: write, owns: owns,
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
      return { wave: s.wave + 1, stage: PG.STAGES.indexOf(s.rule) + 1, gold: Math.floor(s.gold), chips: s.chips || 0, at: r.at };
    },
    load: function () {
      var r = read(); if (!r) return null;
      owners.set(r.sim, r.raw);
      return write(r.sim) ? r.sim : null;
    },
    finish: function (s, save) {
      if (!owns(s) || PG.Save.finish(save, s) === false) return false;
      if (owners.get(s) !== null) clear();
      owners.set(s, false); latest = null;
      return true;
    }
  };
})(globalThis.PG = globalThis.PG || {});
