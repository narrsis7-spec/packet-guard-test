(function (PG) {
  'use strict';

  function start(time, kills, previous) {
    return { clock: previous ? previous.clock : time, opened: false, left: 0, queued: previous ? previous.queue.length : 0, supply: false, elite: null, eliteDone: false, killsAt: kills, milestone: false,
      boss: false, last: previous ? previous.last : time, queue: previous ? previous.queue : [] };
  }
  function count(rand, boss) {
    var n = rand();
    return n < (boss ? 0.55 : 0.82) ? 1 : n < (boss ? 0.90 : 0.97) ? 3 : 5;
  }
  function give(s, why, time, rand) {
    var n = why === 'pity' ? 1 : count(rand, why === 'boss');
    s.queue.push({ why: why, n: n }); s.last = time;
  }
  function designate(s, id) { if (s.elite === null && !s.eliteDone) s.elite = id; }
  function death(s, enemy, kills, time, rand, chance) {
    if (!s.eliteDone && s.elite !== null && enemy.id === s.elite) {
      s.eliteDone = true;
      if (rand() < chance) give(s, 'elite', time, rand);
    }
    if (!s.milestone && kills - s.killsAt >= Math.ceil(150 / (s.killRate || 1) - 1e-9)) {
      s.milestone = true; give(s, 'kills', time, rand);
    }
    if (enemy.boss && !s.boss) { s.boss = true; give(s, 'boss', time, rand); }
  }
  function update(s, waveTime, time, rand, finished) {
    if (!s.supply && (waveTime >= 30 - 1e-9 || finished)) {
      s.supply = true; give(s, 'supply', time, rand);
    }
    if (time - s.last >= 45 - 1e-9) give(s, 'pity', time, rand);
  }
  var CATS = {
    rail_packet: 'weapon_railgun', packet_split: 'weapon_laser', plasma_turret: 'weapon_plasma_shotgun',
    chain_emp: 'weapon_chain_lightning', ricochet: 'weapon_homing_missile', cryo_loop: 'weapon_cryo_cannon',
    knockback_pulse: 'weapon_emp_cannon', shockwave: 'weapon_mine', legend_pierce: 'weapon_disc',
    dual_laser: 'weapon_gatling', swarm_drone: 'weapon_nanite', reflect_firewall: 'weapon_bulwark'
  };
  var ITEMS = {
    vaccine: { name: '백신', desc: '백신 +1' },
    heal: { name: '회복', desc: '체력 20% 회복' },
    gold: { name: '골드', desc: '골드 200 획득' },
    reserve: { name: '비상금', desc: '골드 100 획득' },
    shield: { name: '보호막', desc: '다음 웨이브 보호막 10%' }
  };
  PG.Drops = { CATS: CATS, ITEMS: ITEMS, start: start, designate: designate, death: death, update: update };
})(globalThis.PG = globalThis.PG || {});
