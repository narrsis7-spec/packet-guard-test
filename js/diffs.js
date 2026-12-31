/* 패킷 가드 — 본편 난이도 자료. wave는 0부터 시작한다. */
(function (PG) {
  'use strict';
  PG.DIFFS = {
    easy: { name: '초보', hp: 1, dmg: 1, clear: 1, lose: 1, bossVariant: false },
    normal: { name: '숙련', hp: 1.35, dmg: 1.2, clear: 1.4, lose: 1.2, bossVariant: true },
    hard: { name: '어려움', hp: 1.85, dmg: 1.45, clear: 1.9, lose: 1.4, bossVariant: false },
    extreme: { name: '매우 어려움', hp: 2.6, dmg: 1.75, clear: 2.5, lose: 1.6, bossVariant: true }
  };
  var bosses = { hard: ['ransom_boss', 'rootkit_boss', 'zero_day_boss'], extreme: ['wannacry_boss', 'codered_boss', 'zero_day_boss'] };
  PG.diffWave = function (id, wave) {
    var diff = PG.DIFFS[id], source = PG.WAVES[wave];
    if (!diff || wave < 0 || wave >= 15 || !source) return null;
    var w = Object.assign({}, source, { groups: source.groups.map(function (g) { return Object.assign({}, g); }) });
    if (w.boss) w.bossHp = (source.bossHp || PG.ENEMIES[source.boss].hp) * diff.hp;
    if (id === 'easy') return w;
    w.hp *= diff.hp; w.dmg *= diff.dmg;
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
      if (bosses[id]) { var boss = bosses[id][Math.floor(wave / 5)]; w.groups.forEach(function (g) { if (g.type === w.boss) g.type = boss; }); w.boss = boss; w.title = PG.ENEMIES[boss].name; }
      if (source.boss === 'stuxnet_boss' && w.boss !== source.boss) {
        w.bossHp = source.bossHp * 1.2 * diff.hp;
        w.bossDmg = 1;
      }
      w.bossVariant = diff.bossVariant;
    }
    return w;
  };
  // 선행 로딩은 해당 웨이브에 들어가기 전에 각 숫자(0부터 시작하는 웨이브)의 stage를 요청한다.
  PG.DIFF_PRELOAD = { normal: { 2: 5, 6: 10 }, hard: { 3: 6, 7: 12 }, extreme: { 2: 19, 7: 29 } };
  Object.keys(PG.DIFFS).forEach(function (id) { Object.defineProperty(PG.DIFFS[id], 'waves', { enumerable: true, get: function () { return Array.from({ length: 15 }, function (_, n) { return PG.diffWave(id, n); }); } }); });
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
