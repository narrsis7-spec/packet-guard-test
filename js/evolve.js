/* 패킷 가드 — 진화(무기+촉매)·합체(무기+무기)·한계 돌파의 조건과 바꾸기. 숫자는 PG.ARM, 움직임은 js/weapons.js */
(function (PG) {
  'use strict';

  var FULL = 3, MAX_UP = 2;

  function made(d) { return d.kind === 'awk' || d.kind === 'evo'; }
  function level(t) { return !t ? 0 : made(t.def) ? (t.up || 0) + 1 : t.lv; }
  function full(t) { return level(t) >= FULL; }
  function catLevel(sim, id) {
    var l = sim.cats || [], i;
    for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i].lv == null ? 1 : l[i].lv; // 단계 값이 없는 옛 저장은 1단계
    return 0;
  }
  // 무기를 버리거나 바꿔도 이 판에서 재료로 쓴 것은 남는다. 옛 판에는 usedArms가 없어 들고 있는 합체 무기에서도 찾는다
  function used(sim, id) {
    return (sim.usedArms || []).indexOf(id) >= 0 || sim.arms.some(function (t) { return made(t.def) && (t.id === id || t.def.from.indexOf(id) >= 0); });
  }
  function needs(sim, d) {
    var rows = d.from.map(function (id) { return { id: id, lv: FULL, have: level(sim.arm(id)) }; });
    if (d.cat) rows.push({ id: d.cat, lv: 1, have: catLevel(sim, d.cat) });
    return rows;
  }
  function ready(sim, d) {
    return !!d && made(d) && !used(sim, d.id) && needs(sim, d).every(function (n) { return n.have >= n.lv; });
  }
  function kindOf(d) { return d.kind === 'awk' ? 'evolve' : 'fuse'; }
  function results() { return PG.WEAPONS.filter(made); }

  function options(sim) {
    return results().filter(function (d) { return ready(sim, d); }).map(function (d) {
      return { kind: kindOf(d), id: d.id, from: d.from.slice(), cat: d.cat || null };
    });
  }
  function table(sim) {
    sim = sim || { arms: [], arm: function () { return null; } }; // 첫 화면에는 하던 판이 없다
    return results().map(function (d) {
      return { kind: kindOf(d), id: d.id, need: needs(sim, d), ready: ready(sim, d), own: !!sim.arm(d.id),
        lost: !sim.arm(d.id) && d.from.some(function (id) { return used(sim, id); }) };
    });
  }

  function fresh(d) {
    var t = { id: d.id, def: d, lv: FULL, up: 0, x: 0, y: 0, m: 0, a: 0, fireT: 9, cd: 0.6, charge: 0, tid: 0, heat: 0, tick: 0, on: false, queue: [] };
    if (d.id === 'evo_aegis' && PG.ARM.aegis.absorbMax > 0) t.absorb = PG.ARM.aegis.absorbMax;
    return t;
  }
  function apply(sim, opt) {
    var d = opt && PG.weapon(opt.id), before, old, debuffs, t, i;
    if (!ready(sim, d)) return false;
    before = sim.synergy(); old = sim.arms.slice(); t = fresh(d);
    old.forEach(function (q) { if (q.on && d.from.indexOf(q.id) >= 0) sim._ev({ t: 'laserOff', id: q.id, x: q.x, y: q.y }); });
    sim.arms = [];
    old.forEach(function (q) {
      if (d.from.indexOf(q.id) < 0) sim.arms.push(q);
      else if (sim.arms.indexOf(t) < 0) sim.arms.push(t);
    });
    debuffs = sim.boss && sim.boss.debuffs || [];
    debuffs.forEach(function (b) { // 보스가 막아 둔 칸은 무기를 따라간다
      var q = old[b.slot]; if (q) b.slot = sim.arms.indexOf(sim.arms.indexOf(q) >= 0 ? q : t);
    });
    if (sim.arms.length < 2) for (i = debuffs.length - 1; i >= 0; i--) if (debuffs[i].kind === 'lock') debuffs.splice(i, 1); // 하나뿐인 무기는 막지 않는다
    sim.usedArms = (sim.usedArms || []).concat(d.from, d.id);
    sim._ev({ t: 'evolve', id: d.id, from: d.from.slice(), kind: kindOf(d), cat: d.cat || null });
    sim._armSpots(); sim._synergyChanged(before); sim._sync();
    return true;
  }

  function canLimit(sim, id) { var t = sim.arm(id); return full(t) && (t.over || 0) < PG.ARM.over.cap; }
  function limit(sim, id) {
    var t = sim.arm(id);
    if (!canLimit(sim, id)) return false;
    t.over = (t.over || 0) + 1; t.fireT = 9;
    sim._ev({ t: 'armUp', id: id, lv: FULL, over: t.over });
    return true;
  }
  function boost(t) { return t.over ? Math.pow(PG.ARM.over.mul, Math.min(PG.ARM.over.cap, t.over)) : 1; }
  // 동시 개수가 상한일 때 더 나갈 탄의 피해를 이미 있는 탄에 나눠 싣는다. 한계 돌파한 무기만
  function spill(t, list, dmg) {
    var own, i;
    if (!t || !t.over) return false;
    own = list.filter(function (q) { return q.src === t.id && q.life !== 0; });
    for (i = 0; i < own.length; i++) own[i].dmg = Math.min(PG.ARM.most, own[i].dmg + dmg / own.length);
    return own.length > 0;
  }

  PG.Evolve = { options: options, apply: apply, table: table, limit: limit, canLimit: canLimit, level: level, used: used, boost: boost, spill: spill, maxUp: MAX_UP };

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
