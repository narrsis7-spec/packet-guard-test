/* 패킷 가드 — 본편 난이도 자료. wave는 0부터 시작한다.
   foes: 이 난이도에서만 덮어쓸 PG.ENEMIES의 값(적이 나올 때와 이어할 때 sim._foeDef가 읽는다). 나올 때 세는 split·shards는 덮지 않는다.
   폭탄은 살아서 코어에 닿게 하되 한 발을 작게 했다. 매우 어려움의 폭탄 체력은 웜 둥지(420)를 넘기지 않는다 */
(function (PG) {
  'use strict';
  PG.DIFFS = {
    easy: { vaccine: { eliteChance: .16, stageCap: 4, chestWeight: .8, cap: 3 }, foes: {}, name: '초보', hp: 1, count: 1, dmg: 1, clear: 1, lose: 1, bossVariant: false },
    normal: { vaccine: { eliteChance: .12, stageCap: 3, chestWeight: .6, cap: 3 }, foes: {}, growth: .15, step: .4, mirrors: [7, 7, 7], mirrorPattern: 'side', late: {}, guards: {}, guardAt: 14, name: '숙련', hp: 1.15, count: 1.25, dmg: 1.2, clear: 1.4, lose: 1.2, bossVariant: true },
    hard: { vaccine: { eliteChance: .08, stageCap: 2, chestWeight: .4, cap: 2 }, foes: { mitm_phantom: { mirror: { burst: 2, window: 1.5 } }, logic_bomb: { hp: 360, dmg: 2.2, aim: 160, bomb: { clock: 4.5, rush: 1.8 } } }, growth: .2, step: .3, mirrors: [7, 7, 7], mirrorPattern: 'ring', late: { logic_bomb: 9, ddos_tank: 7, crawler: 6 }, guards: { mitm_phantom: 1, logic_bomb: 4, ddos_tank: 4 }, guardAt: 14, name: '어려움', hp: 1.75, count: 1.5, dmg: 1.45, clear: 1.9, lose: 1.4, bossVariant: false },
    extreme: { vaccine: { eliteChance: .04, stageCap: 1, chestWeight: .2, cap: 2 }, foes: { mitm_phantom: { mirror: { burst: 2, window: 1.5, dmg: 1.6 } }, logic_bomb: { hp: 420, dmg: 1.75, aim: 160, bomb: { clock: 4.5, rush: 1.8 } }, trojan: { hp: 350, dmg: 1.75 } }, growth: .3, step: .2, mirrors: [9, 8, 8], mirrorPattern: 'ring', late: { worm_hive: 10, logic_bomb: 10, trojan: 14, ddos_tank: 6, crawler: 6 }, guards: { mitm_phantom: 3, trojan: 9, logic_bomb: 8, ddos_tank: 6 }, guardAt: 32, name: '매우 어려움', hp: 2.3, count: 1.8, dmg: 1.75, clear: 2.5, lose: 1.6, bossVariant: true }
  };
  var bosses = { hard: ['ransom_boss', 'rootkit_boss', 'zero_day_boss'], extreme: ['wannacry_boss', 'codered_boss', 'zero_day_boss'] };
  PG.diffWave = function (id, wave) {
    var diff = PG.DIFFS[id], source = PG.WAVES[wave];
    if (!diff || wave < 0 || wave >= PG.MAIN_WAVES || !source) return null;
    var w = Object.assign({}, source, { groups: source.groups.map(function (g) { return Object.assign({}, g); }) });
    if (w.boss) w.bossHp = (source.bossHp || PG.ENEMIES[source.boss].hp) * diff.hp;
    if (id === 'easy') return w;
    // 웨이브마다 산 증설만큼 뒤 스테이지의 적도 단단하고 아파진다
    var step = 1 + diff.step * Math.floor(wave / 5);
    if (w.boss) w.bossHp *= step;
    w.hp *= diff.hp * step; w.dmg *= diff.dmg * step;
    if (id === 'normal') w.circle = (w.circle || 1) * 0.85;
    function add(type, n, t, elite) { var g = { t: t, type: type, n: n, every: 1.2, pattern: 'side' }; if (elite) g.elite = elite; w.groups.push(g); }
    var n = wave + 1, elite = ['fast', 'shield', 'revive', 'split'];
    if (id === 'normal' && n >= 2) { add('spam_bot', 3, 16, n >= 6 && n % 3 === 0 ? 'split' : elite[n % 2]); }
    if (id === 'hard' && n >= 3) { add('bug_worm', 4, 16, elite[n % 4]); if (n >= 6) add('crawler', 2, 26, elite[(n + 1) % 4]); }
    if (id === 'extreme') {
      add('spam_bot', 8, 16, w.boss ? 'revive' : elite[n % 4]);
      add('bug_worm', 4, 26, w.boss ? 'split' : elite[(n + 1) % 4]);
    }
    if (id === 'normal' && n >= 3 && n <= 4) add('trojan', n - 2, 20);
    if (id === 'normal' && n >= 7 && n <= 9) add('logic_bomb', n - 5, 22);
    if (id === 'hard' && n === 4) add('fork_bomb', 2, 20);
    if (id === 'hard' && n >= 8 && n <= 9) add('mitm_phantom', 2, 22);
    if (id === 'hard' && n >= 11 && n <= 14) { add('worm_hive', 2, 22); add('cryptojacker', 2, 30); }
    if (id === 'extreme' && n >= 6) { add('mitm_phantom', 2, 18); add('logic_bomb', 3, 22); add('trojan', 2, 30); }
    if (w.boss) {
      if (bosses[id] && wave < 15) { var boss = bosses[id][Math.floor(wave / 5)]; w.groups.forEach(function (g) { if (g.type === w.boss) g.type = boss; }); w.boss = boss; w.title = PG.ENEMIES[boss].name; }
      if (source.boss === 'stuxnet_boss' && w.boss !== source.boss) {
        w.bossHp = source.bossHp * 1.2 * diff.hp * step;
        w.bossDmg = 1;
      }
      w.bossVariant = diff.bossVariant || source.boss === 'kraken_boss' && id === 'hard';
    }
    var stage = Math.floor(wave / 5), growth = diff.growth;
    if (stage > 0 && !w.boss) {
      // 거울 유령은 우리가 쏠수록 아프다. 한 웨이브에 몰리지 않게 정한 수까지만 채우고 아래 증가율에서도 뺀다.
      var mirrors = w.groups.reduce(function (sum, g) { return sum + (g.type === 'mitm_phantom' ? g.n : 0); }, 0);
      if (mirrors < diff.mirrors[stage - 1]) w.groups.push({ t: 18, type: 'mitm_phantom', n: diff.mirrors[stage - 1] - mirrors, every: 1.2, pattern: diff.mirrorPattern });
      Object.keys(diff.late).forEach(function (type) { if (diff.late[type]) add(type, diff.late[type], 24); });
    }
    if (stage > 0 && w.boss) Object.keys(diff.guards).forEach(function (type) { if (diff.guards[type]) add(type, diff.guards[type], diff.guardAt); });
    if (wave === 0) {
      w.dmg = source.dmg * (id === 'normal' ? 0.75 : 0.65);
      w.groups.forEach(function (g, i) {
        var before = g.n; g.n = Math.max(1, Math.round(before * (i < source.groups.length ? (id === 'normal' ? 0.85 : 0.75) : 0.5))); g.every *= 1.4 * before / g.n;
      });
    } else if (stage > 0) {
      var boss = w.boss && w.groups.find(function (g) { return g.type === w.boss; });
      w.groups.forEach(function (g) {
        if (g.type === w.boss || boss && g.t <= boss.t || g.type === 'mitm_phantom' || g.type === 'bug_worm' || g.type === 'fork_bomb' || g.elite === 'split' || g.elite === 'revive') return;
        var before = g.n; g.n = Math.ceil(before * (1 + stage * growth)); g.every *= before / g.n;
      });
    }
    if (n >= 2 && n <= 5) {
      var firstDmg = id === 'normal' ? 0.75 : 0.65;
      w.dmg = source.dmg * (firstDmg + (diff.dmg - firstDmg) * (n - 1) / 4);
    }
    return w;
  };
  // 선행 로딩은 해당 웨이브에 들어가기 전에 각 숫자(0부터 시작하는 웨이브)의 stage를 요청한다.
  PG.DIFF_PRELOAD = { normal: { 2: 5, 6: 10 }, hard: { 3: 6, 7: 12 }, extreme: { 2: 19, 7: 29 } };
  Object.keys(PG.DIFFS).forEach(function (id) { Object.defineProperty(PG.DIFFS[id], 'waves', { enumerable: true, get: function () { return Array.from({ length: PG.MAIN_WAVES }, function (_, n) { return PG.diffWave(id, n); }); } }); });
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
