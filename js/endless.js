/* 패킷 가드 — 무한 오버드라이브(16웨이브부터), 11~15웨이브의 화력 단계, 정예 둘, 점수. js/foes3.js 뒤에 읽는다. DOM 없음 */
(function (PG) {
  'use strict';
  PG.openOrbit(); // js/foes3.js의 11~15웨이브를 연다
  // 11~15웨이브의 화력 단계. 한 단 안에서는 공격력이 적 체력보다 빨리 커진다
  PG.POWER[9].say = '폭발 피해 증가';
  PG.POWER.push(
    { dmg: 10.712, pierce: 4, boom: { r: 140, mul: 1.1, push: 230 }, say: '공격력 증가' },
    { dmg: 13.144, pierce: 5, boom: { r: 144, mul: 1.1, push: 230 }, say: '관통 5명' },
    { dmg: 15.914, pierce: 5, boom: { r: 148, mul: 1.1, push: 230 }, say: '폭발 범위 증가' },
    { dmg: 19.264, pierce: 6, boom: { r: 152, mul: 1.2, push: 230 }, say: '관통 6명' },
    { dmg: 23,     pierce: 6, boom: { r: 156, mul: 1.2, push: 230 }, say: '최대 화력' });
  PG.STAGES.push(Object.assign({}, PG.STAGES[2], { name: '오버드라이브', say: '5웨이브마다 보스', endless: true }));

  // 무한 오버드라이브(16웨이브부터): 같은 번호는 늘 같은 웨이브. 다섯마다 보스가 온다
  PG.MAIN_WAVES = PG.WAVES.length;
  // 한 웨이브마다 체력·피해에 곱하는 폭이 from에서 시작해 웨이브마다 step씩 커지고 cap에서 멈춘다: 처음은 완만하고 뒤로 갈수록 빨라진다
  // more: 웨이브마다 늘어나는 적의 비율(moreMax까지), elite: 정예의 수와 웨이브마다 늘어나는 수(eliteMax까지), pair: 이 웨이브째부터 다른 정예 한 무리가 더 온다
  PG.ENDLESS = { last: 300, hp: { from: 1.09, step: 0.035, cap: 1.35 }, dmg: { from: 1.12, step: 0.042, cap: 1.42 }, bossStart: 4, bossHp: 1.8, more: 0.04, moreMax: 0.5, elite: 6, eliteUp: 0.6, eliteMax: 14, pair: 4, mirror: 2, mirrorUp: 0.34, mirrorMax: 5 };
  PG.layEndless = function (E) {
    var KIT = [['logic_bomb', 9, 2.8, 'ring'], ['worm_hive', 3, 8, 'side'], ['trojan', 3, 3, 'side'], ['fork_bomb', 7, 2.8, 'ring'], ['cryptojacker', 3, 6, 'side'], ['ddos_tank', 4, 4, 'side'], ['crawler', 12, 1.6, 'ring'], ['bug_worm', 14, 1.6, 'side']];
    var EL = ['fast', 'shield', 'revive', 'split'], BOSS = ['wannacry_boss', 'slammer_boss', 'codered_boss', 'conficker_boss', 'mirai_boss', 'rootkit_boss', 'zero_day_boss'], TOP = PG.WAVES[PG.MAIN_WAVES - 1], hp = TOP.hp, dmg = TOP.dmg, n, k, i, r, l, q, g, boss, over, el;
    function grow(c, k) { return Math.min(c.cap, c.from + c.step * (k - 1)); }
    PG.WAVES.length = PG.MAIN_WAVES;
    for (n = PG.MAIN_WAVES; n < E.last; n++) {
      r = PG.rng(n * 7919 + 13); k = n - PG.MAIN_WAVES + 1; boss = (n + 1) % 5 === 0; over = 1 + Math.min(E.moreMax, k * E.more); hp *= grow(E.hp, k); dmg *= grow(E.dmg, k);
      g = [{ t: 0.1, type: 'spam_bot', n: Math.round(55 * over), every: 0.03, pattern: 'cluster' }];
      if (boss) { q = BOSS[((n + 1 - 20) / 5) % BOSS.length]; g.push({ t: 3, type: q, n: 1, every: 0, pattern: 'side' }, { t: 9, type: 'spam_bot', n: 900, every: 0.5, pattern: 'ring', cap: 34 }, { t: 20, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }, { t: 42, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }); }
      else {
        g.push({ t: 0.5, type: 'spam_bot', n: Math.round(140 * over), every: 0.3 / over, pattern: 'ring' }, { t: 24, type: 'spam_bot', n: Math.round(60 * over), every: 0.03, pattern: 'cluster' });
        g.push({ t: 7, type: 'mitm_phantom', n: Math.min(E.mirrorMax, Math.floor(E.mirror + (k - 1) * E.mirrorUp)), every: 6, pattern: 'side' }); // 거울 유령은 웨이브마다 조금씩: 어떤 웨이브에만 몰리면 거기가 벽이 된다
        for (l = KIT.slice(), i = 0; i < 3; i++) { q = l.splice(Math.floor(r() * l.length), 1)[0]; g.push({ t: 4 + i * 5, type: q[0], n: Math.round(q[1] * over), every: q[2], pattern: q[3] }); }
        el = Math.floor(r() * 4); i = Math.min(E.eliteMax, Math.round(E.elite + (k - 1) * E.eliteUp));
        g.push({ t: 12, type: r() < 0.5 ? 'spam_bot' : 'bug_worm', n: i, every: 7.2 / i, pattern: 'side', elite: EL[el] });
        if (k >= E.pair) g.push({ t: 26, type: r() < 0.5 ? 'crawler' : 'bug_worm', n: Math.ceil(i / 2), every: 1.2, pattern: 'ring', elite: EL[(el + 1 + Math.floor(r() * 3)) % 4] });
      }
      PG.WAVES.push({ title: boss ? PG.ENEMIES[q].name + ' 재침투' : '무한 ' + k, hp: hp, dmg: dmg, circle: 0.4, bonus: boss ? 0 : 230, boss: boss ? q : undefined, bossHp: boss ? PG.ENEMIES.zero_day_boss.hp * E.bossStart * Math.pow(E.bossHp, k / 5 - 1) : undefined, groups: g });
    }
  };
  PG.layEndless(PG.ENDLESS);

  // 20웨이브부터 귀환 가능한 보스마다 한 색. 0은 기본 코어다.
  PG.CORE_SKINS = [null];
  for (var wave = PG.MAIN_WAVES + PG.STAGE_LEN; wave < PG.ENDLESS.last; wave += PG.STAGE_LEN) {
    var level = PG.CORE_SKINS.length, color = '#';
    // 이웃 단계는 서로 다른 색상으로, 긴 기록에서도 같은 색을 반복하지 않는다.
    for (var j = 0; j < 3; j++) {
      var channel = Math.round(160 + 95 * Math.cos(level * 2.4 - j * Math.PI * 2 / 3));
      color += channel.toString(16);
    }
    PG.CORE_SKINS.push({ level: level, wave: wave, color: color });
  }

  // 최고 기록에서 바로 정하는 칭호. 강화나 전투 수치에는 영향이 없다.
  PG.endlessTitle = function (best) {
    if (best < PG.MAIN_WAVES + 1) return '';
    if (best < 20) return '궤도 개척자';
    if (best < 25) return '심층 수호자';
    return '무한 파수꾼 ' + (1 + Math.floor((best - 25) / 5));
  };

  // ── 정예 둘: 되살아남(back만큼의 체력으로 한 번 일어남), 분열(part만큼의 체력을 지닌 둘) ──
  PG.ELITE.revive = { name: '되살아나는 정예', speed: 1.1, hp: 1, gold: 2, boom: 1.2, shield: 0, back: 0.5, down: 1.1 };
  PG.ELITE.split = { name: '분열 정예', speed: 1, hp: 1.4, gold: 2, boom: 1.2, shield: 0, part: 0.4 };
  var P = PG.Sim.prototype, TAU = Math.PI * 2, dieFoe = P._dieFoe;
  P._dieFoe = function (e) {
    dieFoe.call(this, e);
    var b = e.b, i, a, m, el = e.elite;
    if (this.outroT > 0) return;
    if (el === 'revive') { // 잠깐 쓰러졌다가 반쪽 체력으로 한 번 일어난다
      m = this._spawn(e.type, b.x, b.y, { vx: b.vx * 0.3, vy: b.vy * 0.3 }); m.b.inside = b.inside; m.hp = m.maxHp = e.maxHp * PG.ELITE.revive.back; m.stun = PG.ELITE.revive.down; m.risen = true; this.waveTotal++;
      this._ev({ t: 'rise', x: b.x, y: b.y, r: b.r, id: m.id, sec: PG.ELITE.revive.down });
    } else if (el === 'split') { // 같은 종류의 작은 몸 둘로 갈라진다
      for (i = 0; i < 2 && this.enemies.length < PG.LIMIT; i++) {
        a = e.seed + i * Math.PI; m = this._spawn(e.type, b.x + Math.cos(a) * b.r * 0.6, b.y + Math.sin(a) * b.r * 0.6, { vx: Math.cos(a) * 320, vy: Math.sin(a) * 320 });
        m.b.inside = b.inside; m.hp = m.maxHp = e.maxHp * PG.ELITE.split.part; m.recoil = 0.5; m.half = true; this.waveTotal++;
      }
      this._ev({ t: 'split', x: b.x, y: b.y, n: 2 });
    }
  };

  // ── 점수: 막아 낸 웨이브가 가장 크고, 처치와 연속 처치가 더해진다 ──
  P.score = function () { return (this.wave + (this.state === 'won' || this.state === 'choice' ? 1 : 0)) * 1000 + this.kills * 10 + this.maxCombo * 20; };


  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
