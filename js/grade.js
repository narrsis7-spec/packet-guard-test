/* 패킷 가드 — 클리어 등급 경계 */
(function (PG) {
  'use strict';
  PG.gradeForScore = function (score) {
    return score >= 85 ? 'S' : score >= 70 ? 'A' : score >= 50 ? 'B' : 'C';
  };
  PG.GRADE = {
    hp: 40, time: 25, combo: 15, repair: 20, repairPenalty: 1,
    thresholds: [
      { time: [210, 330], combo: [100, 400] },
      { time: [205, 320], combo: [150, 480] },
      { time: [285, 350], combo: [150, 450] },
      { time: [285, 350], combo: [150, 450] }
    ],
    multiplier: { C: 0.8, B: 1, A: 1.3, S: 1.6 },
    rewards: [
      { wave5: 5, boss: 9, clear: 7 },
      { wave5: 7, boss: 11, clear: 9 },
      { wave5: 9, boss: 13, clear: 11 },
      { wave5: 3, boss: 4, clear: 4 }
    ]
  };
  PG.scoreGrade = function (stage, values) {
    var g = PG.GRADE, t = g.thresholds[Math.min(stage, 4) - 1];
    function cap(n) { return Math.max(0, Math.min(1, n)); }
    var items = {
      hp: { value: values.hp, score: g.hp * cap(values.hp), max: g.hp },
      time: { value: values.time, score: g.time * cap((t.time[1] - values.time) / (t.time[1] - t.time[0])), max: g.time },
      combo: { value: values.combo, score: g.combo * cap((values.combo - t.combo[0]) / (t.combo[1] - t.combo[0])), max: g.combo },
      repair: { value: values.repair, score: Math.max(0, g.repair - g.repairPenalty * Math.max(0, values.repair - 2)), max: g.repair }
    };
    var score = items.hp.score + items.time.score + items.combo.score + items.repair.score;
    return { stage: stage, grade: PG.gradeForScore(score), score: score, items: items };
  };
  // 마지막 스폰 시각부터 그 1.12배까지 시간 점수가 25→0.
  // 스폰 속도(적 수/초)로 0.9~1.4배 길이의 연속 처치 기준을 정한다.
  PG.scoreWaveGrade = function (sim) {
    var spawn = Math.max(1, sim._lastSpawn), total = Math.max(1, sim.waveTotal), track = sim._waveGradeTrack;
    function cap(n) { return Math.max(0, Math.min(1, n)); }
    var values = { hp: sim.core.hp / sim.core.maxHp, time: sim.waveTime, combo: track.combo, repair: track.repairs };
    var items = {
      hp: { value: values.hp, score: 40 * cap(values.hp), max: 40 },
      time: { value: values.time, score: 25 * cap((spawn * 1.12 - values.time) / (spawn * 0.12)), max: 25 },
      combo: { value: values.combo, score: 15 * cap((values.combo - total * 0.9) / (total * 0.5)), max: 15 },
      repair: { value: values.repair, score: Math.max(0, 20 - Math.max(0, values.repair - 2)), max: 20 }
    };
    var score = items.hp.score + items.time.score + items.combo.score + items.repair.score;
    return { t: 'waveGrade', wave: sim.wave + 1, grade: PG.gradeForScore(score), score: score, items: items };
  };
  PG.legacyGrade = function (stage) {
    var items = {};
    ['hp', 'time', 'combo', 'repair'].forEach(function (id) { items[id] = { value: null, score: null, max: PG.GRADE[id] }; });
    return { stage: stage, grade: 'B', score: null, items: items, reason: '이전 버전에서 이어한 판' };
  };
  if (PG.Sim) PG.Sim.prototype.rewardPreview = function (wave) {
    var self = this, bonusStage = Math.min(4, wave / PG.STAGE_LEN), reward = PG.GRADE.rewards[bonusStage - 1];
    var earned = wave <= (PG.MAIN_WAVES || 15) || wave > this.bossBest;
    var fixed = this._rewardAmount(wave, 'wave5');
    for (var n = this.wave + 2; n <= wave; n++) fixed += this._rewardAmount(n, 'record');
    var out = {};
    ['C', 'B', 'A', 'S'].forEach(function (grade) {
      var mul = PG.GRADE.multiplier[grade];
      out[grade] = fixed + (earned ? Math.round(reward.boss * mul) + Math.round(reward.clear * mul) : 0) +
        (grade === 'S' && !self._firstS[bonusStage] ? 10 : 0);
    });
    return out;
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
