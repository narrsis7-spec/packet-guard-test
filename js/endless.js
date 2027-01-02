/* 패킷 가드 — 무한 오버드라이브(16웨이브부터), 11~15웨이브의 화력 단계, 정예 둘, 점수. js/foes3.js 뒤에 읽는다. DOM 없음 */
(function (PG) {
  'use strict';
  PG.openOrbit();
  PG.WAVES = PG.WAVES.concat(PG.WAVES.slice(10, 15).map(function (w, i) {
    var copy = Object.assign({}, w, { title: ['심해 진입', '거센 해류', '심해 포위', '심연의 위협', '크라켄 봇넷'][i], hp: [290, 330, 370, 410, 450][i], dmg: [22, 23, 24, 25, 26][i] });
    var swaps = [ { logic_bomb: 'trojan' }, { logic_bomb: 'fork_bomb' }, { mitm_phantom: 'cryptojacker' }, { worm_hive: 'ddos_tank' }, {} ][i];
    copy.groups = w.groups.map(function (g) { return Object.assign({}, g, { type: swaps[g.type] || g.type }); });
    if (i === 4) { copy.title = '크라켄 봇넷'; copy.boss = 'kraken_boss'; copy.groups.forEach(function (g) { if (g.type === w.boss) g.type = 'kraken_boss'; }); }
    return copy;
  }));
  PG.STAGES.push(Object.assign({}, PG.STAGES[1], { name: '심해 데이터센터', say: '해류', chain: null, arm: Object.assign({}, PG.STAGES[2].arm) }));
  PG.MAIN_WAVES = 20;
  PG.place = function (wave, diff, main) {
    main = main == null ? PG.MAIN_WAVES : main;
    var beyond = wave >= main, endless = diff === 'endless' || beyond;
    var stage = Math.floor(wave / PG.STAGE_LEN) + 1;
    var number = beyond ? wave - main + 1 : wave % PG.STAGE_LEN + 1;
    var name = beyond ? '무한' : PG.STAGES[stage - 1].name;
    var text = beyond ? '무한 ' + number : (endless ? '무한 · ' : '') + '스테이지 ' + stage + ' ' + name + ' · 웨이브 ' + number + '/' + PG.STAGE_LEN;
    return { stage: stage, name: name, wave: number, of: PG.STAGE_LEN, endless: endless, text: text };
  };
  // 11~15웨이브의 화력 단계. 한 단 안에서는 공격력이 적 체력보다 빨리 커진다
  PG.POWER[9].say = '폭발 피해 증가';
  PG.POWER.push(
    { dmg: 9.1, pierce: 4, boom: { r: 140, mul: 1.1, push: 230 }, say: '공격력 증가' },
    { dmg: 11.17, pierce: 5, boom: { r: 144, mul: 1.1, push: 230 }, say: '관통 5명' },
    { dmg: 13.5, pierce: 5, boom: { r: 148, mul: 1.1, push: 230 }, say: '폭발 범위 증가' },
    { dmg: 16.4, pierce: 6, boom: { r: 152, mul: 1.2, push: 230 }, say: '관통 6명' },
    { dmg: 19.55,     pierce: 6, boom: { r: 156, mul: 1.2, push: 230 }, say: '최대 화력' });
  PG.POWER.push(
    { dmg: 22.95, pierce: 6, boom: { r: 160, mul: 1.2, push: 230 }, say: '공격력 증가' },
    { dmg: 26.35, pierce: 7, boom: { r: 164, mul: 1.2, push: 230 }, say: '관통 7명' },
    { dmg: 29.75, pierce: 7, boom: { r: 168, mul: 1.3, push: 230 }, say: '폭발 범위 증가' },
    { dmg: 34, pierce: 8, boom: { r: 172, mul: 1.3, push: 230 }, say: '관통 8명' },
    { dmg: 39.1, pierce: 8, boom: { r: 176, mul: 1.4, push: 230 }, say: '최대 화력' });
  PG.STAGES.push(Object.assign({}, PG.STAGES[2], { name: '오버드라이브', say: '', endless: true }));

  // 무한 오버드라이브(16웨이브부터): 같은 번호는 늘 같은 웨이브
  PG.MAIN_WAVES = 20;
  PG.ENDLESS = { hp: 1.27, dmg: 1.04, bossStart: 4, bossHp: 1.8, bossFloor: 60, sure: 4, more: 0.04, moreMax: 0.5, elite: 6, eliteUp: 0.6, eliteMax: 14, pair: 4, mirror: 2, mirrorUp: 0.34, mirrorMax: 5 };
  PG.endlessWave = function (n, main) {
    main = main == null ? PG.MAIN_WAVES : main;
    var E = PG.ENDLESS;
    var KIT = [['logic_bomb', 9, 2.8, 'ring'], ['worm_hive', 3, 8, 'side'], ['trojan', 3, 3, 'side'], ['fork_bomb', 7, 2.8, 'ring'], ['cryptojacker', 3, 6, 'side'], ['ddos_tank', 4, 4, 'side'], ['crawler', 12, 1.6, 'ring'], ['bug_worm', 14, 1.6, 'side']];
    var EL = ['fast', 'shield', 'revive', 'split'], BOSS = ['wannacry_boss', 'slammer_boss', 'codered_boss', 'conficker_boss', 'mirai_boss', 'rootkit_boss', 'zero_day_boss'], TOP = PG.WAVES[main - 1], hp, dmg, k, i, r, l, q, g, boss, over, el;
    r = PG.rng(n * 7919 + 13); k = n - main + 1; boss = (n + 1) % 5 === 0; over = 1 + Math.min(E.moreMax, k * E.more); hp = Math.min(1e200, TOP.hp * Math.pow(E.hp, k)); dmg = Math.min(1e200, TOP.dmg * Math.pow(E.dmg, k));
    g = [{ t: 0.1, type: 'spam_bot', n: Math.round(55 * over), every: 0.03, pattern: 'cluster' }];
    if (boss) { q = BOSS[((n + 1 - (main + 5)) / 5) % BOSS.length]; g.push({ t: 3, type: q, n: 1, every: 0, pattern: 'side' }, { t: 9, type: 'spam_bot', n: 900, every: 0.5, pattern: 'ring', cap: 34 }, { t: 20, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }, { t: 42, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }); }
    else {
      g.push({ t: 0.5, type: 'spam_bot', n: Math.round(140 * over), every: 0.3 / over, pattern: 'ring' }, { t: 24, type: 'spam_bot', n: Math.round(60 * over), every: 0.03, pattern: 'cluster' });
      g.push({ t: 7, type: 'mitm_phantom', n: Math.min(E.mirrorMax, Math.floor(E.mirror + (k - 1) * E.mirrorUp)), every: 6, pattern: 'side' }); // 거울 유령은 웨이브마다 조금씩: 어떤 웨이브에만 몰리면 거기가 벽이 된다
      for (l = KIT.slice(), i = 0; i < 3; i++) { q = l.splice(Math.floor(r() * l.length), 1)[0]; g.push({ t: 4 + i * 5, type: q[0], n: Math.round(q[1] * over), every: q[2], pattern: q[3] }); }
      el = Math.floor(r() * 4); i = Math.min(E.eliteMax, Math.round(E.elite + (k - 1) * E.eliteUp));
      g.push({ t: 12, type: r() < 0.5 ? 'spam_bot' : 'bug_worm', n: i, every: 7.2 / i, pattern: 'side', elite: EL[el] });
      if (k >= E.pair) g.push({ t: 26, type: r() < 0.5 ? 'crawler' : 'bug_worm', n: Math.ceil(i / 2), every: 1.2, pattern: 'ring', elite: EL[(el + 1 + Math.floor(r() * 3)) % 4] });
    }
    return { title: boss ? PG.ENEMIES[q].name + ' 재침투' : '무한 ' + k, hp: hp, dmg: dmg, circle: 0.4, bonus: boss ? 0 : 230, boss: boss ? q : undefined, bossHp: boss ? Math.min(1e200, Math.max(PG.ENEMIES.zero_day_boss.hp * E.bossStart * Math.pow(E.bossHp, k / 5 - 1), PG.ENEMIES.spam_bot.hp * hp * E.bossFloor)) : undefined, groups: g };
  };

  // 본편·무한 모두 원본 편성에서 한 번만 늘린다. 보스 본체와 출현 시간은 그대로다.
  var waveDef = PG.waveDef;
  PG.waveDef = function (id, n, main) {
    var w = waveDef(id, n, main);
    if (!w) return w;
    var endless = n >= (main || PG.MAIN_WAVES);
    var stage = Math.floor(Math.min(n, PG.MAIN_WAVES - 1) / PG.STAGE_LEN);
    var factor = (1 + stage * 0.2) * (!endless && PG.DIFFS && PG.DIFFS[id] ? PG.DIFFS[id].count : 1);
    if (factor === 1) return w;
    var groups = w.groups.map(function (g) {
      if (g.type === w.boss || endless && (g.elite || g.type === 'mitm_phantom')) return g;
      var count = Math.round(g.n * factor);
      var copy = Object.assign({}, g, { n: count, every: g.every * g.n / count });
      if (g.cap) copy.cap = Math.min(PG.LIMIT, Math.round(g.cap * factor));
      return copy;
    });
    return Object.assign({}, w, { groups: groups, killRate: Math.min(1, 1.2 / factor) });
  };

  PG.CORE_SKINS = [null];
  PG.coreSkin = function (level) {
    if (!Number.isSafeInteger(level) || level <= 0) return null;
    if (PG.CORE_SKINS[level]) return PG.CORE_SKINS[level];
    var wave = 15 + level * PG.STAGE_LEN, color = '#';
    for (var j = 0; j < 3; j++) {
      var channel = Math.round(160 + 95 * Math.cos(level * 2.4 - j * Math.PI * 2 / 3));
      color += channel.toString(16);
    }
    return PG.CORE_SKINS[level] = { level: level, wave: wave, color: color };
  };

  // 최고 기록에서 바로 정하는 칭호. 강화나 전투 수치에는 영향이 없다.
  PG.endlessTitle = function (best) {
    if (best < 16) return '';
    if (best < 20) return '궤도 개척자';
    if (best < 25) return '심층 수호자';
    return '무한 파수꾼 ' + (1 + Math.floor((best - 25) / 5));
  };

  PG.ELITE.revive = { name: '되살아나는 정예', speed: 1.1, hp: 1, gold: 2, boom: 1.2, shield: 0, back: 0.5, down: 1.1 };
  PG.ELITE.split = { name: '분열 정예', speed: 1, hp: 1.4, gold: 2, boom: 1.2, shield: 0, part: 0.4 };
  var P = PG.Sim.prototype, TAU = Math.PI * 2, dieFoe = P._dieFoe;
  var startWave = P._startWave;
  P._startWave = function (n) {
    startWave.call(this, n);
    this.drops.killRate = this.waveDef().killRate || 1;
  };
  P._dieFoe = function (e) {
    dieFoe.call(this, e);
    var b = e.b, i, a, m, el = e.elite, w = 1 + (e.def.split || 0), made = 0;
    if (this.outroT > 0) return;
    if (el === 'revive' && this.enemies.filter(function (q) { return !q.dead; }).length < PG.LIMIT) {
      m = this._spawn(e.type, b.x, b.y, { vx: b.vx * 0.3, vy: b.vy * 0.3 }); m.b.inside = b.inside; m.hp = m.maxHp = e.maxHp * PG.ELITE.revive.back; m.stun = PG.ELITE.revive.down; m.risen = true; this.waveTotal += w;
      this._ev({ t: 'rise', x: b.x, y: b.y, r: b.r, id: m.id, sec: PG.ELITE.revive.down });
    } else if (el === 'split') {
      for (i = 0; i < 2 && (this.wave >= this.mainWaves ? this.enemies.filter(function (q) { return !q.dead; }).length : this.enemies.length) < PG.LIMIT; i++) {
        a = e.seed + i * Math.PI; m = this._spawn(e.type, b.x + Math.cos(a) * b.r * 0.6, b.y + Math.sin(a) * b.r * 0.6, { vx: Math.cos(a) * 320, vy: Math.sin(a) * 320 });
        m.b.inside = b.inside; m.hp = m.maxHp = e.maxHp * PG.ELITE.split.part; m.recoil = 0.5; m.half = true; this.waveTotal += w; made++;
      }
      if (made > 0 || this.wave < this.mainWaves) this._ev({ t: 'split', x: b.x, y: b.y, n: this.wave >= this.mainWaves ? made : 2 });
    }
  };

  P.score = function () { return (this.wave + (this.state === 'won' || this.state === 'choice' ? 1 : 0)) * 1000 + this.kills * 10 + this.maxCombo * 20; };


  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
