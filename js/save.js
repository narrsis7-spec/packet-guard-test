/* 패킷 가드 — 저장, 영구 강화 구매, 꺼 둔 동안의 채굴 */
(function (PG) {
  'use strict';

  var MAX_CHIPS = 9e15;

  // 저장소가 막힌 환경(node, 사생활 보호 창)에서는 메모리에만 둔다
  var mem = {}, temporary = false;
  var memStore = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; }
  };
  function storage() {
    if (Save.storage) return Save.storage;
    // 이 창에서만 번 칩이 접근 복구 뒤 원래 저장을 덮지 않게 한다.
    if (!temporary && globalThis.window) {
      try { return globalThis.window.localStorage || memStore; } catch (e) { temporary = true; }
    }
    return memStore;
  }

  // 파일을 가져오다 만 되돌릴 기록 {저장소 칸 이름: 원래 글 또는 null}. 없으면 null
  function undo(db) {
    var text = db.getItem(PG.C.IMPORT_KEY), rows = null;
    try { rows = JSON.parse(text); } catch (e) {}
    return rows && typeof rows === 'object' ? rows : null;
  }
  // 되돌릴 기록이 남아 있으면 그 안의 원래 기록만 읽히고 쓰기는 모두 거절된다. 다른 창에서도 같다
  function guarded() {
    var db = storage(), rows = null;
    try { rows = undo(db); } catch (e) {}
    if (!rows) return db;
    function refuse() { throw Error('되돌리기 전'); }
    return { getItem: function (k) { return Object.hasOwn(rows, k) ? rows[k] : db.getItem(k); }, setItem: refuse, removeItem: refuse };
  }
  // 줄어드는 칸부터 쓴다. 도중에 옛 글과 새 글이 함께 자리를 차지해 용량을 넘기지 않게
  function put(db, rows, keys) {
    keys.map(function (k) { return { k: k, grow: (rows[k] || '').length - (db.getItem(k) || '').length }; })
      .sort(function (a, b) { return a.grow - b.grow; })
      .forEach(function (o) { if (rows[o.k] == null) db.removeItem(o.k); else db.setItem(o.k, rows[o.k]); });
  }
  function restore(db, rows) {
    put(db, rows, Object.keys(rows).filter(function (k) { return db.getItem(k) !== rows[k]; }));
    db.removeItem(PG.C.IMPORT_KEY);
  }

  function def(id) {
    for (var i = 0; i < PG.UPGRADES.length; i++) if (PG.UPGRADES[i].id === id) return PG.UPGRADES[i];
    return null;
  }
  function num(v, lo, hi, d) { return typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }
  function round(v) { return Math.round(v * 1e6) / 1e6; } // 소수 칩의 부동소수 찌꺼기 정리
  function safeObject(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (k) {
      if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') out[k] = safeValue(raw[k]);
    });
    return out;
  }
  function safeValue(v) { return Array.isArray(v) ? v.map(safeValue) : v && typeof v === 'object' ? safeObject(v) : v; }

  function blank() {
    var up = {};
    PG.UPGRADES.forEach(function (u) { up[u.id] = 0; });
    return { v: 3, recordMainWaves: 20, chips: 0, up: up, hw: {}, spent: {}, auto: { cooling: false, rapid: false, firewall: false, repair: false }, firstClear: {}, firstBy: {}, endlessBy: { wave: [], boss: [] }, diff: { last: 'easy', open: ['easy'] }, startWeapon: 'weapon_railgun', endlessBest: 0, endlessBossBest: 0, endlessFrom: null, ledger: {}, waveCredits: {}, closedRuns: {}, wonRuns: {}, settings: {}, best: 0, bossBest: 0, coreSkin: 0, score: 0, runs: 0, wins: 0, mute: false, vol: 0.7, flash: '', autoMain: { on: true, reserve: 0 }, autoMainVersion: 1, lastSeen: 0, offlineChips: 0, firstS: {}, signatureDB: {}, signatureProgress: null };
  }

  // 무엇이 들어와도 쓸 수 있는 저장으로 고친다. 살릴 수 있는 칸은 살린다
  function unlockDiff(diff, firstClear) {
    var open = diff.open.slice(), order = ['easy', 'normal', 'hard', 'extreme'];
    order.forEach(function (id, i) {
      if (!firstClear[id + ':3']) return;
      if (order[i + 1] && !open.includes(order[i + 1])) open.push(order[i + 1]);
      if (!open.includes('endless')) open.push('endless');
    });
    return Object.assign({}, diff, { open: open });
  }
  // 예전에는 무한을 시작만 해도 안 깬 보스가 깬 구간으로 적혔다. 실제로 간 웨이브를 넘는 몫은 버린다
  function clipRanges(list, top) {
    return list.filter(function (r) { return r[1] <= top; }).map(function (r) { return [r[0], r[1], Math.min(r[2], top)]; });
  }
  function clean(raw) {
    var s = blank();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
    Object.assign(s, safeObject(raw));
    s.up = blank().up;
    s.firstS = {}; s.firstBy = {}; // firstBy: 첫 보상을 받은 판. 없으면 옛 기록이다
    if (raw.firstBy && typeof raw.firstBy === 'object') Object.keys(raw.firstBy).forEach(function (k) { if (/^(firstClear|firstS):[a-z]+:\d+$/.test(k) && typeof raw.firstBy[k] === 'string') s.firstBy[k] = raw.firstBy[k]; });
    s.endlessBy = { wave: [], boss: [] }; // [판, 처음, 끝]: 그 판이 처음 올린 웨이브 구간
    if (raw.endlessBy && typeof raw.endlessBy === 'object') ['wave', 'boss'].forEach(function (k) { if (Array.isArray(raw.endlessBy[k])) s.endlessBy[k] = raw.endlessBy[k].filter(function (r) { return Array.isArray(r) && r.length === 3 && typeof r[0] === 'string' && Number.isInteger(r[1]) && Number.isInteger(r[2]) && r[1] <= r[2]; }); });
    s.settings = safeObject(PG.Settings ? PG.Settings.clean(raw.settings, raw) : raw.settings);
    s.chips = raw.v >= 2 ? num(raw.chips, 0, MAX_CHIPS, 0) : round(num(raw.gold, 0, MAX_CHIPS, 0) / 100);
    var up = raw.up && typeof raw.up === 'object' ? raw.up : {};
    PG.UPGRADES.forEach(function (u) { s.up[u.id] = Math.floor(num(up[u.id], 0, u.max, 0)); });
    s.best = Math.floor(num(raw.best, 0, Number.MAX_SAFE_INTEGER, 0)); // 닿아 본 가장 높은 웨이브
    // 격파 기록이 없던 저장은 도달한 마지막 보스까지 받은 것으로 본다.
    s.bossBest = Math.floor(num(raw.bossBest, 0, s.best, s.best) / PG.STAGE_LEN) * PG.STAGE_LEN;
    s.coreSkin = Math.floor(num(raw.coreSkin, 0, PG.coreSkin ? Math.floor(Number.MAX_SAFE_INTEGER / PG.STAGE_LEN) : 0, 0));
    s.score = Math.floor(num(raw.score, 0, 1e12, 0));
    s.runs = Math.floor(num(raw.runs, 0, 1e9, 0));
    s.wins = Math.floor(num(raw.wins, 0, s.runs, 0));
    if (raw.firstS && typeof raw.firstS === 'object') Object.keys(raw.firstS).forEach(function (k) { if (raw.firstS[k] === true) s.firstS[k.indexOf(':') < 0 ? 'easy:' + k : k] = true; });
    var picked = raw.v >= 3 && raw.diff && ['easy', 'normal', 'hard', 'extreme', 'endless'].includes(raw.diff.last);
    if (raw.v >= 3) {
      s.hw = safeObject(raw.hw); s.spent = safeObject(raw.spent);
      (PG.HW || []).forEach(function (u) {
        s.hw[u.id] = Math.floor(num(s.hw[u.id], 0, u.max, 0));
        s.spent[u.id] = num(s.spent[u.id], 0, MAX_CHIPS, 0);
      });
      // 실제 지출을 돌려주고 기록을 지워 다시 더하지 않는다.
      s.chips = round(s.chips + num(s.spent.chest, 0, MAX_CHIPS, 0));
      if (s.chips > MAX_CHIPS) s.backupFailed = true;
      delete s.hw.chest; delete s.spent.chest;
      var freeCooling = !(s.spent.cooling > 0);
      if (freeCooling) s.hw.cooling = 0;
      s.auto = blank().auto;
      var auto = safeObject(raw.auto);
      Object.keys(s.auto).forEach(function (k) { if (typeof auto[k] === 'boolean') s.auto[k] = auto[k]; });
      Object.keys(auto).forEach(function (k) { if (!Object.hasOwn(s.auto, k)) s.auto[k] = auto[k]; });
      if (freeCooling) s.auto.cooling = false;
      delete s.auto.chest;
      s.firstClear = safeObject(raw.firstClear);
      Object.keys(s.firstClear).forEach(function (k) { if (/^(easy|normal|hard|extreme):\d+$/.test(k)) s.firstClear[k] = s.firstClear[k] === true; });
      var diff = safeObject(raw.diff), choices = ['easy', 'normal', 'hard', 'extreme', 'endless'];
      s.diff = Object.assign(diff, { last: choices.includes(diff.last) ? diff.last : 'easy', open: Array.isArray(diff.open) ? diff.open.filter(function (id) { return choices.includes(id); }) : ['easy'] });
      if (!s.diff.open.includes('easy')) s.diff.open.unshift('easy');
      s.ledger = safeObject(raw.ledger);
      Object.keys(s.ledger).forEach(function (id) {
        var credit = raw.waveCredits && raw.waveCredits[id];
        if (credit && Number.isSafeInteger(credit.wave) && credit.wave > 0 && Number.isSafeInteger(credit.total) && credit.total >= 0)
          s.waveCredits[id] = { wave: credit.wave, total: credit.total };
      });
      Object.keys(s.ledger).forEach(function (k) { s.ledger[k] = num(s.ledger[k], 0, MAX_CHIPS, 0); });
      s.closedRuns = safeObject(raw.closedRuns); s.wonRuns = safeObject(raw.wonRuns);
    } else {
      s.hw = {}; s.spent = {}; s.auto = blank().auto; s.firstClear = {}; s.ledger = {};
      s.diff = { last: 'easy', open: (s.bossBest >= 15 || s.best > 15) ? ['easy', 'normal', 'endless'] : ['easy'] }; s.endlessBest = 0;
      s.lastSeen = num(raw.lastSeen, 0, 1e15, 0);
      var accrued = Save.offline(s, Save.now());
      s.lastSeen = Math.max(s.lastSeen, Save.now());
      s.legacyRefund = legacyRefund(s.up);
      s.chips = round(s.chips + accrued + s.legacyRefund.total);
      if (s.chips > MAX_CHIPS) s.backupFailed = true;
      PG.UPGRADES.forEach(function (u) { s.up[u.id] = 0; });
    }
    var oldRecords = raw.recordMainWaves !== 20;
    s.recordMainWaves = 20;
    s.endlessBest = Math.max(oldRecords && s.best > 15 ? s.best : 0, Math.floor(num(raw.endlessBest, 0, Number.MAX_SAFE_INTEGER, 0)));
    s.endlessBossBest = Math.max(oldRecords && s.bossBest > 15 ? s.bossBest : 0, Math.floor(num(raw.endlessBossBest, 0, s.endlessBest, 0)));
    s.endlessBy.boss = clipRanges(s.endlessBy.boss, s.endlessBossBest);
    if (s.endlessBest) s.endlessFrom = ['easy', 'normal', 'hard', 'extreme', 'endless'].includes(raw.endlessFrom) ? raw.endlessFrom : 'easy';
    if (s.bossBest >= 15 || s.best > 15) {
      if (!s.diff.open.includes('normal')) s.diff.open.push('normal');
      if (!s.diff.open.includes('endless')) s.diff.open.push('endless');
    }
    s.diff = unlockDiff(s.diff, s.firstClear);
    // 옛 기록으로 숙련이 열렸고 아직 고른 난이도가 없으면 숙련에서 시작한다
    if (!picked && s.diff.open.includes('normal')) s.diff.last = 'normal';
    if (!s.diff.open.includes(s.diff.last)) s.diff.last = 'easy';
    s.startWeapon = PG.WEAPONS.some(function (w) { return w.kind === 'wpn' && w.id === raw.startWeapon; }) ? raw.startWeapon : blank().startWeapon;
    s.v = 3;
    if (raw.signatureDB && typeof raw.signatureDB === 'object') Object.keys(raw.signatureDB).forEach(function (id) {
      if (Object.hasOwn(PG.ENEMIES, id) && PG.ENEMIES[id].boss) s.signatureDB[id] = Math.floor(num(raw.signatureDB[id], 0, 5, 0));
    });
    if (raw.signatureProgress && typeof raw.signatureProgress.run === 'string' && raw.signatureProgress.run.length <= 64) {
      var counts = {}, source = raw.signatureProgress.counts || {};
      Object.keys(source).forEach(function (id) {
        if (Object.hasOwn(PG.ENEMIES, id) && PG.ENEMIES[id].boss) counts[id] = Math.floor(num(source[id], 0, 1e6, 0));
      });
      s.signatureProgress = { run: raw.signatureProgress.run, counts: counts };
    }
    if (raw.autoMain && typeof raw.autoMain === 'object') {
      var reserve = raw.autoMain.reserve;
      if (reserve === 100 && raw.autoMainVersion !== 1) reserve = 0;
      s.autoMain = { on: raw.autoMain.on !== false, reserve: [0, 100, 300, 500].includes(reserve) ? reserve : 0 };
    }
    s.autoMainVersion = 1;
    s.mute = raw.mute === true;
    s.vol = num(raw.vol, 0, 1, s.vol);
    s.flash = /^(full|low|off)$/.test(raw.flash) ? raw.flash : ''; // 번쩍임. 빈 값은 아직 고르지 않음(기기 설정을 따른다)
    if (raw.v >= 3) s.lastSeen = num(raw.lastSeen, 0, 1e15, 0);
    if (raw.resetAt) s.resetAt = num(raw.resetAt, 0, 1e15, 0);
    return s;
  }

  function legacyRefund(up) {
    var older = [[500,1.35],[480,1.35],[420,1.35],[560,1.4],[700,1.35],[800,1.4],[900,1.4],[1200,1.45],[1500,1.5]];
    var later = [2100,2000,1850,1750,2600,2900,3200,4000,4800];
    var initial = [[40,1.45],[35,1.45],[30,1.42],[45,1.5]];
    var rows = {}, total = 0;
    PG.UPGRADES.forEach(function (u, i) {
      var list = [];
      for (var lv = 0; lv < up[u.id]; lv++) {
        var amount = Math.max(Math.round(u.base * Math.pow(u.grow, lv)), Math.round(older[i][0] * Math.pow(older[i][1], lv)) / 100, Math.round(later[i] * Math.pow(i < 7 ? 1.45 : 1.5, lv)) / 100);
        if (initial[i]) amount = Math.max(amount, Math.round(initial[i][0] * Math.pow(initial[i][1], lv)) / 100);
        list.push(amount); total += amount;
      }
      rows[u.id] = list;
    });
    return { rows: rows, total: round(total) };
  }

  var pendingSkin = new WeakSet();
  var Save = {
    reset: function (s) { Save.recover(); return Object.assign(blank(), { mute: s.mute, vol: s.vol, flash: s.flash, settings: s.settings, resetAt: Math.max(Save.now(), (s.resetAt || 0) + 1) }); }, // resetAt: 다른 창이 초기화를 알아본다
    pruneLedger: function (s, protectedIds) {
      var ledger = safeObject(s.ledger), keys = Object.keys(ledger), keep = new Set(protectedIds || []);
      keys.slice(-50).forEach(function (id) { keep.add(id); });
      keys.forEach(function (id) { if (!keep.has(id)) delete ledger[id]; });
      s.ledger = ledger;
      ['closedRuns', 'wonRuns', 'waveCredits'].forEach(function (field) { var map = safeObject(s[field]); Object.keys(map).forEach(function (id) { if (!Object.hasOwn(ledger, id)) delete map[id]; }); s[field] = map; });
      // 원장에서 빠진 판의 구간은 이름을 지우고 이어 붙여 짧게 둔다
      var by = s.endlessBy || {};
      function short(list) {
        return (list || []).reduce(function (out, r) {
          var id = Object.hasOwn(ledger, r[0]) ? r[0] : '', last = out[out.length - 1];
          if (last && last[0] === id && last[2] + 1 === r[1]) out[out.length - 1] = [id, last[1], r[2]]; else out.push([id, r[1], r[2]]);
          return out;
        }, []);
      }
      s.endlessBy = { wave: short(by.wave), boss: short(by.boss) };
    },
    clipRanges: clipRanges,
    storage: null,                               // 시험용으로 바꿔 끼울 수 있다
    get temporary() { return storage() === memStore; },
    get database() { return guarded(); },
    clean: clean,
    now: function () { return Date.now(); },

    // 가져오다 만 것이 있으면 원래 기록으로 되돌린다. 되돌리지 못하면 false이고 되돌릴 기록은 남는다
    recover: function () {
      var db = storage();
      try {
        if (db.getItem(PG.C.IMPORT_KEY) == null) return true;
        var rows = undo(db);
        if (rows) restore(db, rows); else db.removeItem(PG.C.IMPORT_KEY);
        return true;
      } catch (e) { return false; }
    },

    // 여러 칸을 통째로 바꾼다. 'ok', 'failed'(원래 그대로), 'stuck'(다음에 열 때 되돌린다)
    replace: function (rows) {
      if (!Save.recover()) return 'stuck';
      var db = storage(), keys = Object.keys(rows), old = {}, text;
      try {
        keys.forEach(function (k) { old[k] = db.getItem(k); });
        text = JSON.stringify(old);
        db.setItem(PG.C.IMPORT_KEY, text);
      } catch (e) { return 'failed'; }
      try {
        put(db, rows, keys);
        // 그사이 다른 창이 열려 되돌렸으면 섞였을 수 있다
        if (db.getItem(PG.C.IMPORT_KEY) !== text || keys.some(function (k) { return db.getItem(k) !== (rows[k] == null ? null : rows[k]); })) throw Error('섞임');
        db.removeItem(PG.C.IMPORT_KEY); // 여기까지 와야 바뀐 것이다
        return 'ok';
      } catch (e) {
        try { if (db.getItem(PG.C.IMPORT_KEY) !== text) db.setItem(PG.C.IMPORT_KEY, text); } catch (x) {}
        try { restore(db, old); return 'failed'; } catch (x) { return 'stuck'; }
      }
    },

    // 읽기 + 꺼 둔 동안 채굴한 칩을 바로 더한다. offlineChips는 이번에 더한 양(알림용)
    load: function () {
      Save.recover(); // 무엇보다 먼저
      var raw = null, db = Save.database, key = PG.C.SAVE_KEY, text, migrating;
      try { text = db.getItem(key); migrating = text == null; if (migrating) text = db.getItem(PG.C.LEGACY_SAVE_KEY); }
      catch (e) { return Object.assign(blank(), { backupFailed: true }); }
      try { raw = JSON.parse(text); } catch (e) { raw = null; }
      var s = clean(raw), now = Save.now();
      if (text != null && (!raw || typeof raw !== 'object' || Array.isArray(raw))) s.backupFailed = true;
      if (!migrating && raw && raw.v !== 3) s.backupFailed = true;
      if (migrating && !s.backupFailed) {
        try {
          var oldRun = db.getItem(PG.C.LEGACY_RUN_KEY);
          if (oldRun != null) db.setItem(PG.C.RUN_KEY, oldRun);
          else if (db.getItem(PG.C.RUN_KEY) != null) db.removeItem(PG.C.RUN_KEY);
        } catch (e) { s.backupFailed = true; }
      }
      s.offlineChips = Save.accrue(s, now);
      if (!Save.store(s)) s.backupFailed = true;
      return s;
    },

    // 저장. 성공하면 true
    store: function (s) {
      Save.accrue(s);
      if (s.backupFailed) return false;
      try { Save.database.setItem(PG.C.SAVE_KEY, JSON.stringify(s)); pendingSkin.delete(s); return true; } catch (e) { return false; }
    },

    // 마지막으로 본 때부터 지금까지 캔 몫을 더하고 때를 옮긴다. 켜 둔 시간도 똑같이 센다. 더한 칩을 돌려준다
    accrue: function (s, now) {
      if (now == null) now = Save.now();
      var g = Save.offline(s, now);
      s.chips = round(Math.min(MAX_CHIPS, s.chips + g)); s.lastSeen = Math.max(s.lastSeen, now);
      return g;
    },

    offline: function (s, now) {
      var miner = s.v >= 3 ? (s.hw && s.hw.miner || 0) : (s.up && s.up.miner || 0);
      if (!s.lastSeen || !miner) return 0;
      var sec = Math.min(PG.OFFLINE.maxHours * 3600, Math.max(0, (now - s.lastSeen) / 1000));
      return round(sec * (s.v >= 3 && PG.Hardware ? PG.Hardware.effect('miner', miner) : Save.effect('miner', miner)) * PG.OFFLINE.rate);
    },

    // 강화 단계의 실제 효과값. sim도 이 숫자를 쓴다
    effect: function (id, lv) { var u = def(id); lv = lv || 0; return u ? round(u.per * (id === 'miner' ? lv : Math.min(lv, PG.UP_SOFT.soft) + Math.max(0, lv - PG.UP_SOFT.soft) * PG.UP_SOFT.tail)) : 0; },

    cost: function (id, lv) {
      var u = def(id);
      return !u || lv >= u.max ? Infinity : Math.round(u.base * Math.pow(u.grow, lv));
    },

    // 닿아 본 웨이브로 열린다. 이미 산 것은 늘 열려 있다
    isOpen: function (s, id) { var u = def(id); return !!u && ((u.open || 0) <= s.best || s.up[id] > 0); },

    buy: function (s, id) {
      var u = def(id);
      if (!u || !Save.isOpen(s, id)) return false;
      var next = Object.assign({}, s, { up: Object.assign({}, s.up) });
      Save.accrue(next); // 그동안의 몫은 사기 전 단계로 센다
      var lv = next.up[id] || 0, c = Save.cost(id, lv);
      if (lv >= u.max || !(next.chips >= c)) return false;
      next.chips = round(next.chips - c);
      next.up[id] = lv + 1;
      if (!Save.store(next)) return false;
      Object.assign(s, next);
      return true;
    },

    effectText: function (id, lv) {
      var u = def(id);
      if (!u) return '';
      var e = Save.effect(id, lv);
      return u.unit.replace('{v}', String(Math.round(e * 100))).replace('{g}', e.toFixed(1));
    },

    // 아직 저장하지 못한 색. 다른 창의 값을 옮겨 올 때 덮이지 않게 본다
    // 다른 창에서 기록을 초기화했으면(n.resetAt이 다름) 그 색도 버린다
    heldSkin: function (s, n) {
      if ((n.resetAt || 0) !== (s.resetAt || 0)) { pendingSkin.delete(s); s.resetAt = n.resetAt || 0; }
      return pendingSkin.has(s) ? s.coreSkin : 0;
    },

    // 돌파 시 색만 저장하고 칩과 전적은 정산 때 처리한다.
    unlockCoreSkin: function (s, sim) {
      var skin = sim.choice && sim.choice.skin;
      if (!skin) return true;
      if (skin.level > s.coreSkin) { s.coreSkin = skin.level; pendingSkin.add(s); }
      return !pendingSkin.has(s) || Save.store(s);
    },

    // 판에 영구 기록을 알린다. 첫 돌파·첫 S·무한 기록의 칩은 저장 하나에서 한 번뿐이라 다른 판이 받은 몫은 빼고 다시 주지 않는다.
    // 이 판이 받은 것은 원장에 이미 들어 있어 그대로 두고, 받은 판을 모르는 옛 기록은 받은 것으로 본다. 이어 할 때와 정산할 때 부르며 되풀이해도 같다.
    join: function (s, sim) {
      var known = Object.hasOwn(s.ledger || {}, sim.runId), by = s.firstBy || {}, ends = s.endlessBy || {}, report = sim._gradeReport;
      function mine(kind) { return known ? (ends[kind] || []).filter(function (r) { return r[0] === sim.runId; }).map(function (r) { return [r[1], r[2]]; }) : []; }
      function owner(name) {
        var at = name.split(':'), r = ends[at[0]] && ends[at[0]].find(function (r) { return +at[1] >= r[1] && +at[1] <= r[2]; });
        return r ? r[0] : by[name];
      }
      // 저장 칸이 더 이른 판이면 먼저 받은 웨이브를 건너뛴다. 누계는 원장과 맞춘다.
      var paid = s.waveCredits && s.waveCredits[sim.runId];
      if (paid && sim.waveCredit && paid.wave >= sim.waveCredit.wave) {
        if (sim.waveCredit.wave === paid.wave && paid.total !== sim.waveCredit.total && sim.lastWaveGrade)
          sim.lastWaveGrade.chips = 0;
        sim.chips += paid.total - sim.waveCredit.total;
        sim.waveCredit = paid;
        if (sim.choice) sim.choice.chips = sim.chips;
      }
      sim.dropFirsts(function (name) { var id = owner(name); return id !== undefined && !(known && id === sim.runId); });
      sim.ownRecords = { wave: mine('wave'), boss: mine('boss') };
      sim.record = Math.max(sim.record, s.endlessBest);
      sim.endlessBossBest = Math.max(sim.endlessBossBest, s.endlessBossBest);
      ['firstClear', 'firstS'].forEach(function (field) {
        var out = {};
        Object.keys(s[field] || {}).forEach(function (k) { if (s[field][k] && !(known && by[field + ':' + k] === sim.runId)) out[k] = true; });
        if (field === 'firstS' && sim.outroT > 0 && report && report.firstS && !sim._gradePaid && out[sim.firstSKey(sim.wave + 1)]) { report.firstS = false; delete sim._earnedFirstS[sim.firstSKey(sim.wave + 1)]; }
        sim['_' + field] = Object.assign(out, sim['_' + field]);
      });
      if (sim.outroT > 0 && report && report.chips && report.chips.boss != null) report.chips = sim._showChips(sim._clearChips());
      if (sim.choice) sim.choice.moreChips = sim._makeChoice().moreChips;
    },

    // 중간 정산 뒤 같은 판을 이어도 칩과 전적은 증가분만 더한다.
    finish: function (s, sim, final) {
      if (sim.runId && sim.waveCredit) {
        // 다른 탭이 먼저 정산했으면 그 탭의 잔액과 원장을 기준으로 한다.
        try {
          var raw = JSON.parse(Save.database.getItem(PG.C.SAVE_KEY) || 'null');
          if (raw && raw.waveCredits && raw.waveCredits[sim.runId] &&
              (!s.waveCredits[sim.runId] || raw.waveCredits[sim.runId].wave > s.waveCredits[sim.runId].wave))
            Object.assign(s, clean(raw));
        } catch (e) { return false; }
      }
      if (sim.bonuses) Save.join(s, sim);
      var b = sim.banked || { chips: 0, run: false, won: false, best: 0 };
      var won = sim.clears > 0 || sim.state === 'won' || sim.state !== 'lost' && sim.outroT > 0; // 첫 스테이지를 막아 냈으면 그 뒤에 져도 이긴 판이다. 보스를 잡은 직후 여운 중에 나가도 이긴 것이다
      var pay = sim.payout(), creditedChips = Math.max(b.chips || 0, (s.ledger && s.ledger[sim.runId]) || 0), add = Math.max(0, pay - creditedChips), best = sim.wave + 1;
      var pts = sim.score ? sim.score() : 0;
      var skin = sim.choice && sim.choice.skin;
      var earned = sim._signatureEarned || {}, credited = Object.assign({}, b.signature);
      if (s.signatureProgress && s.signatureProgress.run === sim.signatureRun) Object.keys(s.signatureProgress.counts).forEach(function (id) {
        credited[id] = Math.max(credited[id] || 0, s.signatureProgress.counts[id]);
      });
      var signatureChanged = Object.keys(earned).some(function (id) { return earned[id] > (credited[id] || 0); });
      if (!final && (!skin || skin.level <= s.coreSkin) && b.run && !(add > 0) && won === b.won && best === b.best && !(pts > s.score) && !signatureChanged && !pendingSkin.has(s)) return 0;
      var next = Object.assign({}, s);
      next.firstS = Object.assign({}, s.firstS, sim._earnedFirstS);
      next.firstClear = Object.assign({}, s.firstClear, sim._earnedFirstClear);
      if (sim.outroT > 0 && sim.state !== 'lost' && sim.wave + 1 <= sim.mainWaves && sim.diff !== 'endless') next.firstClear[(sim.diff || 'easy') + ':' + ((sim.wave + 1) / 5)] = true;
      next.firstBy = Object.assign({}, s.firstBy);
      ['firstClear', 'firstS'].forEach(function (field) { Object.keys(next[field]).forEach(function (k) { if (sim.runId && next[field][k] && !(s[field] && s[field][k])) next.firstBy[field + ':' + k] = sim.runId; }); });
      next.diff = unlockDiff(s.diff, next.firstClear);
      next.ledger = Object.assign({}, s.ledger);
      next.waveCredits = Object.assign({}, s.waveCredits);
      if (sim.runId && sim.waveCredit && sim.waveCredit.wave) next.waveCredits[sim.runId] = sim.waveCredit;
      if (sim.runId) { delete next.ledger[sim.runId]; next.ledger[sim.runId] = Math.max(creditedChips, pay); }
      next.closedRuns = Object.assign({}, s.closedRuns); next.wonRuns = Object.assign({}, s.wonRuns);
      if (sim.runId) { if (final) next.closedRuns[sim.runId] = true; else delete next.closedRuns[sim.runId]; } // 중간 정산하는 판은 열려 있다
      var beaten = Math.min(sim.bossBest, (sim.clears + (sim.outroT > 0 && sim.state !== 'lost' ? 1 : 0)) * PG.STAGE_LEN);
      next.endlessBy = Object.assign({ wave: [], boss: [] }, s.endlessBy);
      if (sim.runId && (sim.diff === 'endless' || best > sim.mainWaves)) [['wave', s.endlessBest, best], ['boss', s.endlessBossBest, beaten]].forEach(function (r) {
        if (!(r[2] > r[1])) return;
        var list = next.endlessBy[r[0]].slice(), last = list[list.length - 1];
        if (last && last[0] === sim.runId && last[2] === r[1]) list[list.length - 1] = [sim.runId, last[1], r[2]]; else list.push([sim.runId, r[1] + 1, r[2]]);
        next.endlessBy[r[0]] = list;
      });
      if (!PG.Slots || typeof PG.Slots.protectedRunIds === 'function') {
        var protectedIds = PG.Slots ? PG.Slots.protectedRunIds() : [];
        Save.pruneLedger(next, protectedIds.concat(sim.runId ? [sim.runId] : []));
      }
      next.signatureDB = Object.assign({}, s.signatureDB);
      Object.keys(earned).forEach(function (id) {
        next.signatureDB[id] = Math.min(5, (next.signatureDB[id] || 0) + Math.max(0, earned[id] - (credited[id] || 0)));
      });
      if (Object.keys(earned).length) {
        var signatureCounts = Object.assign({}, credited);
        Object.keys(earned).forEach(function (id) { signatureCounts[id] = Math.max(signatureCounts[id] || 0, earned[id]); });
        next.signatureProgress = { run: sim.signatureRun, counts: signatureCounts };
      }
      next.chips = round(Math.min(MAX_CHIPS, s.chips + add));
      if (!b.run && !(sim.runId && Object.hasOwn(s.ledger || {}, sim.runId))) next.runs += 1;
      if (won && !b.won && !(sim.runId && next.wonRuns[sim.runId])) { next.wins += 1; if (sim.runId) next.wonRuns[sim.runId] = true; }
      next.best = Math.max(s.best, best); next.score = Math.max(s.score, pts);
      if (skin) next.coreSkin = Math.max(s.coreSkin, skin.level);
      next.bossBest = Math.max(s.bossBest, sim.bossBest);
      if (sim.diff === 'endless' || best > sim.mainWaves) {
        if (best > s.endlessBest) { next.endlessBest = best; next.endlessFrom = sim.diff; }
        next.endlessBossBest = Math.max(s.endlessBossBest, beaten);
      }
      if (!Save.store(next)) return false;
      Object.assign(s, next);
      pendingSkin.delete(s);
      sim.bonuses = []; // 이제 이 판이 받은 것으로 적혔다
      sim.banked = { chips: pay, run: true, won: won, best: best, signature: Object.assign({}, earned) };
      return add;
    }
  };
  PG.Save = Save;
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
