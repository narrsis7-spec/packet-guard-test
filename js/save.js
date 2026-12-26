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
    return { v: 1, gold: 0, up: up, best: 0, score: 0, runs: 0, wins: 0, mute: false, vol: 0.7, flash: '', lastSeen: 0, offlineGold: 0 };
  }

  // 무엇이 들어와도 쓸 수 있는 저장으로 고친다. 살릴 수 있는 칸은 살린다
  function clean(raw) {
    var s = blank();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
    s.gold = num(raw.gold, 0, MAX_GOLD, 0);
    var up = raw.up && typeof raw.up === 'object' ? raw.up : {};
    PG.UPGRADES.forEach(function (u) { s.up[u.id] = Math.floor(num(up[u.id], 0, u.max, 0)); });
    s.best = Math.floor(num(raw.best, 0, 9999, 0)); // 닿아 본 가장 높은 웨이브
    s.score = Math.floor(num(raw.score, 0, 1e12, 0));
    s.runs = Math.floor(num(raw.runs, 0, 1e9, 0));
    s.wins = Math.floor(num(raw.wins, 0, s.runs, 0));
    s.mute = raw.mute === true;
    s.vol = num(raw.vol, 0, 1, s.vol);
    s.flash = /^(full|low|off)$/.test(raw.flash) ? raw.flash : ''; // 번쩍임. 빈 값은 아직 고르지 않음(기기 설정을 따른다)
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
      s.offlineGold = Save.accrue(s, now);
      Save.store(s);
      return s;
    },

    // 저장. 성공하면 true
    store: function (s) {
      Save.accrue(s);
      try { storage().setItem(PG.C.SAVE_KEY, JSON.stringify(s)); return true; } catch (e) { return false; }
    },

    // 마지막으로 본 때부터 지금까지 캔 몫을 더하고 때를 옮긴다. 켜 둔 시간도 똑같이 센다. 더한 골드를 돌려준다
    accrue: function (s, now) {
      if (now == null) now = Save.now();
      var g = Save.offline(s, now);
      s.gold = round(Math.min(MAX_GOLD, s.gold + g)); s.lastSeen = now;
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
      Save.accrue(s); // 그동안의 몫은 사기 전 단계로 센다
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

    // 판이 끝나거나(이김·전멸·그만두기) 쪽을 떠날 때 부른다. 지난번에 더한 뒤로 늘어난 만큼만 더하므로 몇 번 불러도 되고,
    // 떠났다가 뒤로 와서 이어 한 판도 빠지지 않는다. sim.banked = 이미 더한 것
    finish: function (s, sim) {
      var b = sim.banked || (sim.banked = { gold: 0, run: false, won: false, best: 0 });
      var won = sim.clears > 0 || sim.state === 'won' || sim.state !== 'lost' && sim.outroT > 0; // 첫 스테이지를 막아 냈으면 그 뒤에 져도 이긴 판이다. 보스를 잡은 직후 여운 중에 나가도 이긴 것이다
      var pay = sim.payout(), add = pay - b.gold, best = sim.wave + 1; // payout은 줄지 않는다: 스테이지 도중에는 지킬 몫만, 막아 내면 전부
      var pts = sim.score ? sim.score() : 0;
      if (b.run && !(add > 0) && won === b.won && best === b.best && !(pts > s.score)) return 0;
      s.gold = round(Math.min(MAX_GOLD, s.gold + add));
      if (!b.run) s.runs += 1;
      if (won && !b.won) s.wins += 1;
      s.best = Math.max(s.best, best); s.score = Math.max(s.score, pts);
      b.gold = pay; b.run = true; b.won = won; b.best = best;
      Save.store(s);
      return add;
    }
  };
  PG.Save = Save;
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
