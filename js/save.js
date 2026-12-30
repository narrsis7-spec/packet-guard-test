/* 패킷 가드 — 저장, 영구 강화 구매, 꺼 둔 동안의 채굴 */
(function (PG) {
  'use strict';

  var MAX_CHIPS = 1e12;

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

  function def(id) {
    for (var i = 0; i < PG.UPGRADES.length; i++) if (PG.UPGRADES[i].id === id) return PG.UPGRADES[i];
    return null;
  }
  function num(v, lo, hi, d) { return typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }
  function round(v) { return Math.round(v * 1e6) / 1e6; } // 소수 칩의 부동소수 찌꺼기 정리

  function blank() {
    var up = {};
    PG.UPGRADES.forEach(function (u) { up[u.id] = 0; });
    return { v: 2, chips: 0, up: up, best: 0, bossBest: 0, coreSkin: 0, score: 0, runs: 0, wins: 0, mute: false, vol: 0.7, flash: '', autoMain: { on: true, reserve: 100 }, lastSeen: 0, offlineChips: 0, firstS: {}, signatureDB: {}, signatureProgress: null };
  }

  // 무엇이 들어와도 쓸 수 있는 저장으로 고친다. 살릴 수 있는 칸은 살린다
  function clean(raw) {
    var s = blank();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
    s.chips = raw.v === 2 ? num(raw.chips, 0, MAX_CHIPS, 0) : round(num(raw.gold, 0, MAX_CHIPS, 0) / 100);
    var up = raw.up && typeof raw.up === 'object' ? raw.up : {};
    PG.UPGRADES.forEach(function (u) { s.up[u.id] = Math.floor(num(up[u.id], 0, u.max, 0)); });
    s.best = Math.floor(num(raw.best, 0, 9999, 0)); // 닿아 본 가장 높은 웨이브
    // 격파 기록이 없던 저장은 도달한 마지막 보스까지 받은 것으로 본다.
    s.bossBest = Math.floor(num(raw.bossBest, 0, s.best, s.best) / PG.STAGE_LEN) * PG.STAGE_LEN;
    s.coreSkin = Math.floor(num(raw.coreSkin, 0, PG.CORE_SKINS ? PG.CORE_SKINS.length - 1 : 0, 0));
    s.score = Math.floor(num(raw.score, 0, 1e12, 0));
    s.runs = Math.floor(num(raw.runs, 0, 1e9, 0));
    s.wins = Math.floor(num(raw.wins, 0, s.runs, 0));
    for (var i = 1; i <= 4; i++) if (raw.firstS && raw.firstS[i] === true) s.firstS[i] = true;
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
    if (raw.autoMain && typeof raw.autoMain === 'object') s.autoMain = { on: raw.autoMain.on !== false, reserve: [0, 100, 300, 500].includes(raw.autoMain.reserve) ? raw.autoMain.reserve : 100 };
    s.mute = raw.mute === true;
    s.vol = num(raw.vol, 0, 1, s.vol);
    s.flash = /^(full|low|off)$/.test(raw.flash) ? raw.flash : ''; // 번쩍임. 빈 값은 아직 고르지 않음(기기 설정을 따른다)
    s.lastSeen = num(raw.lastSeen, 0, 1e15, 0);
    if (raw.resetAt) s.resetAt = num(raw.resetAt, 0, 1e15, 0);
    return s;
  }

  var pendingSkin = new WeakSet();
  var Save = {
    reset: function (s) { return Object.assign(blank(), { mute: s.mute, vol: s.vol, flash: s.flash, resetAt: Math.max(Save.now(), (s.resetAt || 0) + 1) }); }, // resetAt: 다른 창이 초기화를 알아본다
    storage: null,                               // 시험용으로 바꿔 끼울 수 있다
    get temporary() { return storage() === memStore; },
    get database() { return storage(); },
    now: function () { return Date.now(); },

    // 읽기 + 꺼 둔 동안 채굴한 칩을 바로 더한다. offlineChips는 이번에 더한 양(알림용)
    load: function () {
      var raw = null, db = storage(), key = PG.C.SAVE_KEY, text;
      try { text = db.getItem(key); } catch (e) { return Object.assign(blank(), { backupFailed: true }); }
      try { raw = JSON.parse(text); } catch (e) { raw = null; }
      var s = clean(raw), now = Save.now();
      if (text != null && (!raw || raw.v !== 2)) {
        // 원본을 남길 수 없으면 이후 자동 저장도 원본을 덮지 않는다.
        try {
          if (db.getItem(key + '.bak') == null) db.setItem(key + '.bak', text);
        } catch (e) { s.backupFailed = true; }
      }
      s.offlineChips = Save.accrue(s, now);
      Save.store(s);
      return s;
    },

    // 저장. 성공하면 true
    store: function (s) {
      Save.accrue(s);
      if (s.backupFailed) return false;
      try { storage().setItem(PG.C.SAVE_KEY, JSON.stringify(s)); pendingSkin.delete(s); return true; } catch (e) { return false; }
    },

    // 마지막으로 본 때부터 지금까지 캔 몫을 더하고 때를 옮긴다. 켜 둔 시간도 똑같이 센다. 더한 칩을 돌려준다
    accrue: function (s, now) {
      if (now == null) now = Save.now();
      var g = Save.offline(s, now);
      s.chips = round(Math.min(MAX_CHIPS, s.chips + g)); s.lastSeen = Math.max(s.lastSeen, now);
      return g;
    },

    offline: function (s, now) {
      if (!s.lastSeen || !s.up.miner) return 0;
      var sec = Math.min(PG.OFFLINE.maxHours * 3600, Math.max(0, (now - s.lastSeen) / 1000));
      return round(sec * Save.effect('miner', s.up.miner) * PG.OFFLINE.rate);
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

    // 중간 정산 뒤 같은 판을 이어도 칩과 전적은 증가분만 더한다.
    finish: function (s, sim) {
      var b = sim.banked || { chips: 0, run: false, won: false, best: 0 };
      var won = sim.clears > 0 || sim.state === 'won' || sim.state !== 'lost' && sim.outroT > 0; // 첫 스테이지를 막아 냈으면 그 뒤에 져도 이긴 판이다. 보스를 잡은 직후 여운 중에 나가도 이긴 것이다
      var pay = sim.payout(), add = pay - b.chips, best = sim.wave + 1;
      var pts = sim.score ? sim.score() : 0;
      var skin = sim.choice && sim.choice.skin;
      var earned = sim._signatureEarned || {}, credited = Object.assign({}, b.signature);
      if (s.signatureProgress && s.signatureProgress.run === sim.signatureRun) Object.keys(s.signatureProgress.counts).forEach(function (id) {
        credited[id] = Math.max(credited[id] || 0, s.signatureProgress.counts[id]);
      });
      var signatureChanged = Object.keys(earned).some(function (id) { return earned[id] > (credited[id] || 0); });
      if ((!skin || skin.level <= s.coreSkin) && b.run && !(add > 0) && won === b.won && best === b.best && !(pts > s.score) && !signatureChanged && !pendingSkin.has(s)) return 0;
      var next = Object.assign({}, s);
      next.firstS = Object.assign({}, s.firstS, sim._earnedFirstS);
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
      if (!b.run) next.runs += 1;
      if (won && !b.won) next.wins += 1;
      next.best = Math.max(s.best, best); next.score = Math.max(s.score, pts);
      if (skin) next.coreSkin = Math.max(s.coreSkin, skin.level);
      next.bossBest = Math.max(s.bossBest, sim.bossBest);
      if (!Save.store(next)) return false;
      Object.assign(s, next);
      pendingSkin.delete(s);
      sim.banked = { chips: pay, run: true, won: won, best: best, signature: Object.assign({}, earned) };
      return add;
    }
  };
  PG.Save = Save;
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
