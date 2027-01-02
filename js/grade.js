/* 패킷 가드 — 클리어 등급 경계 */
(function (PG) {
  'use strict';
  PG.GRADE = {
    multiplier: { C: 0.8, B: 1, A: 1.3, S: 1.6 },
    chips: { C: 8, B: 10, A: 12, S: 15 },
    stageStep: 0.25,
    bossMultiplier: 2.5
  };
  PG.scoreWaveGrade = function (sim) {
    var taken = sim._waveGradeTrack.taken;
    var grade = taken === 0 ? 'S' : taken <= 0.1 + 1e-12 ? 'A' : taken <= 0.3 + 1e-12 ? 'B' : 'C';
    var next = grade === 'S' || grade === 'A' ? { grade: 'S', at: 0 } :
      grade === 'B' ? { grade: 'A', at: 0.1 } : { grade: 'B', at: 0.3 };
    return { t: 'waveGrade', wave: sim.wave + 1, grade: grade, taken: taken, next: next, chips: 0 };
  };
  PG.scoreGrade = function (stage, waves) {
    if (!waves.length) return PG.legacyGrade(stage);
    var order = 'CBAS';
    var sum = waves.reduce(function (n, w) { return n + order.indexOf(w.grade) + 1; }, 0);
    return { stage: stage, grade: order[Math.round(sum / waves.length) - 1], waves: waves };
  };
  PG.legacyGrade = function (stage) {
    return { stage: stage, grade: 'B', score: null, waves: [], reason: '이전 버전에서 이어한 판' };
  };
  PG.damageText = function (w, short) {
    var text = '받은 피해 ' + (w.taken ? Number((w.taken * 100).toPrecision(4)) + '%' : '0');
    return text + (short || w.grade === 'S' ? '' : ' · ' + w.next.grade + '는 ' + (w.next.at ? w.next.at * 100 + '%' : '0') + '까지');
  };
  if (PG.Sim) PG.Sim.prototype.rewardPreview = function (wave) {
    var self = this, out = {}, bonus = 1 + this.hwEffect('chip'), factor = this._diffFactor('clear');
    var endless = this.diff === 'endless' || wave > self.mainWaves;
    var key = this.firstSKey(wave);
    ['C', 'B', 'A', 'S'].forEach(function (grade) {
      var amount = 0;
      for (var n = Math.max(wave - 4, self.wave + 1); n <= wave; n++) {
        amount += self.waveChips(n, grade);
        if (n > self.wave + 1) amount += Math.round(self._rewardAmount(n, 'record') * bonus);
      }
      var first = !endless && !self._firstClear[key] ? Math.round(20 * factor) : 0;
      if (endless && (wave > self.endlessBossBest || self._ownRecord('boss', wave)))
        first += Math.round(25 * PG.GRADE.multiplier[grade]) - Math.round(12.5 * PG.GRADE.multiplier[grade]);
      if (grade === 'S' && !self._firstS[key] && !(self.diff === 'easy' && self._firstS[wave / 5])) first += Math.round(10 * factor);
      out[grade] = amount + Math.round(first * bonus);
    });
    return out;
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
