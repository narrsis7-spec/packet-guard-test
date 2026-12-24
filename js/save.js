/* 패킷 가드 — 저장, 영구 강화 구매, 꺼 둔 동안의 채굴 */
(function (PG) {
  'use strict';

  var MAX_GOLD = 1e12;

  // 저장소가 막힌 환경(node, 사생활 보호 창)에서는 메모리에만 둔다
  var mem = {};
  var memStore = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; }
  };
  function storage() {
    if (Save.storage) return Save.storage;
    try { if (globalThis.window && globalThis.window.localStorage) return globalThis.window.localStorage; } catch (e) { /* 막힘 */ }
    return memStore;
  }

  function def(id) {
    for (var i = 0; i < PG.UPGRADES.length; i++) if (PG.UPGRADES[i].id === id) return PG.UPGRADES[i];
    return null;
  }
  function num(v, lo, hi, d) { return typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }
  function round(v) { return Math.round(v * 1e6) / 1e6; } // 소수 골드의 부동소수 찌꺼기 정리

  function blank() {
    var up = {};
    PG.UPGRADES.forEach(function (u) { up[u.id] = 0; });
    return { v: 1, gold: 0, up: up, best: 0, runs: 0, wins: 0, mute: false, vol: 0.7, lastSeen: 0, offlineGold: 0 };
  }

  // 무엇이 들어와도 쓸 수 있는 저장으로 고친다. 살릴 수 있는 칸은 살린다
  function clean(raw) {
    var s = blank();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
    s.gold = num(raw.gold, 0, MAX_GOLD, 0);
    var up = raw.up && typeof raw.up === 'object' ? raw.up : {};
    PG.UPGRADES.forEach(function (u) { s.up[u.id] = Math.floor(num(up[u.id], 0, u.max, 0)); });
    s.best = Math.floor(num(raw.best, 0, PG.WAVES.length, 0));
    s.runs = Math.floor(num(raw.runs, 0, 1e9, 0));
    s.wins = Math.floor(num(raw.wins, 0, s.runs, 0));
    s.mute = raw.mute === true;
    s.vol = num(raw.vol, 0, 1, s.vol);
    s.lastSeen = num(raw.lastSeen, 0, 1e15, 0);
    return s;
  }

  var Save = {
    storage: null,                               // 시험용으로 바꿔 끼울 수 있다
    now: function () { return Date.now(); },

    // 읽기 + 꺼 둔 동안 채굴한 골드를 바로 더한다. offlineGold는 이번에 더한 양(알림용)
    load: function () {
      var raw = null;
      try { raw = JSON.parse(storage().getItem(PG.C.SAVE_KEY)); } catch (e) { raw = null; }
      var s = clean(raw), now = Save.now();
      s.offlineGold = Save.offline(s, now);
      s.gold = round(Math.min(MAX_GOLD, s.gold + s.offlineGold));
      Save.store(s);
      return s;
    },

    // 저장. 성공하면 true
    store: function (s) {
      s.lastSeen = Save.now();
      try { storage().setItem(PG.C.SAVE_KEY, JSON.stringify(s)); return true; } catch (e) { return false; }
    },

    offline: function (s, now) {
      if (!s.lastSeen || !s.up.miner) return 0;
      var sec = Math.min(PG.OFFLINE.maxHours * 3600, Math.max(0, (now - s.lastSeen) / 1000));
      return round(sec * Save.effect('miner', s.up.miner) * PG.OFFLINE.rate);
    },

    // 강화 단계의 실제 효과값. sim도 이 숫자를 쓴다
    effect: function (id, lv) { var u = def(id); return u ? round(u.per * lv) : 0; },

    cost: function (id, lv) {
      var u = def(id);
      return !u || lv >= u.max ? Infinity : Math.round(u.base * Math.pow(u.grow, lv));
    },

    buy: function (s, id) {
      var u = def(id);
      if (!u) return false;
      var lv = s.up[id] || 0, c = Save.cost(id, lv);
      if (lv >= u.max || !(s.gold >= c)) return false;
      s.gold = round(s.gold - c);
      s.up[id] = lv + 1;
      Save.store(s);
      return true;
    },

    effectText: function (id, lv) {
      var u = def(id);
      if (!u) return '';
      var e = Save.effect(id, lv);
      return u.unit.replace('{v}', String(Math.round(e * 100))).replace('{g}', e.toFixed(1));
    },

    // 판이 끝났을 때(이김·전멸·그만두기) 한 번 부른다. 같은 판을 두 번 더하지 않는다
    finish: function (s, sim) {
      if (sim.banked) return 0;
      sim.banked = true;
      var won = sim.state === 'won' || sim.outroT > 0; // 보스를 잡은 직후 여운 중에 나가도 이긴 것이다
      s.gold = round(Math.min(MAX_GOLD, s.gold + sim.gold));
      s.runs += 1;
      if (won) s.wins += 1;
      s.best = Math.max(s.best, won ? PG.WAVES.length : sim.wave + 1);
      Save.store(s);
      return sim.gold;
    }
  };
  PG.Save = Save;
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
