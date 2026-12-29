/* 패킷 가드 — 무기 일곱과 진화 넷의 그림과 이펙트. 화면만 보고도 어느 무기인지 알 수 있게 모양·색·움직임을 모두 다르게 한다.
   레일건 곧은 줄과 나선 | 레이저 달아오르는 광선과 쇳물 | 산탄 분홍 덩어리와 부채꼴 | 체인 꺾이며 옮겨 가는 보라 번개 | 미사일 휘는 연기 꼬리와 불덩이 | 냉각포 눈보라와 얼음 껍질 | EMP 민트 육각 장판
   규칙(js/weapons.js)은 건드리지 않는다. 난수는 Math.random만 쓴다. */
(function (PG) {
  'use strict';

  var V = PG.View.prototype, F = PG.Fx.prototype, K = PG.Fx.K, TAU = Math.PI * 2, A = PG.ARM, rnd = Math.random;
  var fxEvent = F.event;
  F.event = function (ev, sim) { this.armEventSim = sim; return fxEvent.call(this, ev, sim); };
  function lerp(a, b, k) { return a + (b - a) * k; }
  function rr(a, b) { return a + (b - a) * rnd(); }
  function discTrail(R, x, y, size, phase, c) { for (var j = 0; j < 3; j++) R.ring(2, x, y, size*.8, 2, c[0], c[1], c[2], .12 + j*.12, phase+j*1.3, phase+(j+1)*1.3); }
  var COL = { weapon_railgun: [1.3, 1.6, 2.1], weapon_laser: [3, 0.42, 0.3], weapon_plasma_shotgun: [2.6, 0.85, 0.8], weapon_chain_lightning: [1.6, 1.6, 2.4], weapon_homing_missile: [3, 1.35, 0.25], weapon_cryo_cannon: [0.9, 2.1, 3], weapon_emp_cannon: [1.1, 1.8, 1.7],
    evo_shatter_rail: [1.5, 2.0, 2.4], evo_arc_storm: [1.8, 1.5, 2.4], evo_plasma_swarm: [2.8, 0.9, 0.6], evo_arc_laser: [2.8, 1.0, 0.8],
    weapon_mine: [1.2, 2.2, 0.4], weapon_disc: [2.4, 1.4, 0.6], weapon_gatling: [2.5, 1.5, 0.3], weapon_nanite: [0.7, 2.1, 1.5], weapon_bulwark: [0.8, 1.8, 2.3],
    evo_blade_storm: [2.4, 1.4, 0.6], evo_hunter_mine: [1.2, 2.2, 0.4], evo_black_fog: [0.7, 2.1, 1.5], evo_aegis: [0.8, 1.8, 2.3],
    syn_blast: [2.4, 1.2, .4], syn_cold: [.6, 1.7, 2.1], syn_volt: [1.2, 1.4, 2.2] };
  PG.ARM_COL = COL;
  var ARC = [1.7, 1.7, 2.5], ICE = [0.6, 0.95, 1];
  // 피해 종류 → 색
  var BY = { railgun: COL.weapon_railgun, laser: COL.weapon_laser, plasma: COL.weapon_plasma_shotgun, zap: COL.weapon_chain_lightning, missile: COL.weapon_homing_missile, frost: COL.weapon_cryo_cannon, ice: COL.weapon_cryo_cannon, empfield: COL.weapon_emp_cannon, burn: [3, 0.8, 1.2] };
  var TICK = { laser: 1, frost: 1, burn: 1 }; // 잇달아 들어오는 피해

  function lift(f, o, v) { return f.lift(o, v); }
  function jet(f, x, y, a, len, wd, life, c, al) { return f.jet(x, y, a, len, wd, life, c[0], c[1], c[2], al); }
  function mist(f, x, y, vx, vy, life, s0, s1, c, al) { return f.mist(x, y, vx, vy, life, s0, s1, c, al); }
  function flake(f, x, y, v, s, life) { f.snow(x, y, v, s, life); }

  // ───────── 명중·처치: fx.js의 hit·kill·blast가 먼저 물어본다 ─────────
  // 맞은 자리. true를 돌려주면 보통 탄의 불꽃을 그리지 않는다
  F.armHit = function (ev, e) {
    var c = COL[ev.src] || BY[ev.kind], a, i, n = this.armN = (this.armN || 0) + 1, few = n > 10; if (!c) return false;
    if (ev.kill) { this.kills.push({ x: ev.x, y: ev.y, type: ev.type, k: this.iced[ev.id] && ev.kind !== 'missile' ? 'ice' : ev.kind, src: ev.src, a: Math.atan2(-ev.ny, -ev.nx) }); if (this.kills.length > 200) this.kills.shift(); }
    if (COL[ev.src] && !few) { a = this.dazzle(.025); this.ring(ev.x, ev.y, 3, 20, .16, 2, c[0]*a, c[1]*a, c[2]*a, .5); }
    if (e) { a = this.vis(e); a.fl = Math.max(a.fl, TICK[ev.kind] ? 0.3 : 1); a.fc = 0; if (!TICK[ev.kind] && ev.type !== 'ransom_boss') this.squash(e, ev.type === 'ddos_tank' ? 0.14 : 0.26, Math.atan2(ev.ny, ev.nx)); }
    if (ev.kind === 'railgun') { // 꿰뚫고 나간 쪽으로 길게 튄다
      a = Math.atan2(-ev.ny, -ev.nx); jet(this, ev.x, ev.y, a, few ? 70 : 150, 13, 0.16, c, 0.95);
      if (!few) { this.sparks(ev.x, ev.y, a, 0.22, 9, 420, 1100, 1.6, 1.9, 2.4, 0.26); this.flare(ev.x, ev.y, 54, 0.1, 1.6, 1.9, 2.4, 0.9, 0.8, a); }
    } else if (ev.kind === 'plasma') { // 철퍽 달라붙는 덩어리
      if (!few) { this.fire(ev.x, ev.y, 2, 24, 60, 0.36, c, 0.75, 0.9); a = this.ring(ev.x, ev.y, 4, 34, 0.18, 8, c[0], c[1], c[2], 0.85); a.nz = 1 + rnd() * 6; }
      this.sparks(ev.x, ev.y, Math.atan2(-ev.ny, -ev.nx), 0.6, 3, 120, 380, c[0], c[1], c[2], 0.22);
    } else if (ev.kind === 'zap') { if (!few) this.sparks(ev.x, ev.y, 0, Math.PI, 4, 160, 460, 1.7, 1.7, 2.5, 0.2); }
    else if (ev.kind === 'missile') { if (!few) this.sparks(ev.x, ev.y, 0, Math.PI, 5, 180, 520, 3, 1.6, 0.4, 0.28); }
    else if (ev.kind === 'frost') { if (rnd() < 0.3 && !few) flake(this, ev.x, ev.y, 60, rr(7, 11), 0.5); }
    else if (ev.kind === 'burn') { if (rnd() < 0.6 && !few) lift(this, this.add(K.EMBER, ev.x, ev.y, rr(-30, 30), rr(-30, 30), 0.4, 7, 1, 3, 0.9, 0.9, 0.9, 2), 60); }
    else if (ev.kind === 'empfield') { this.zap(ev.x, ev.y, 26, 0.55, [1.1, 1.8, 1.7]); for (i = 0; i < 3 && !few; i++) this.add(K.PIXEL, ev.x + rr(-14, 14), ev.y + rr(-14, 14), rr(-60, 60), rr(-60, 60), rr(0.25, 0.5), rr(5, 9), 1, 1.1, 1.8, 1.7, 1, 3).w = 0; }
    if (ev.crit && !TICK[ev.kind]) { if (!few) this.flare(ev.x, ev.y, 78, 0.12, 3.0, 1.9, 0.6, 0.8 * this.dazzle(0.08), 1); this.hitstop(24); }
    this.number(ev, e, c);
    return true;
  };
  // 무엇에 죽었는지로 처치 그림과 처치 폭발의 색을 고른다. kill 사건에는 적 번호가 없어, 마지막으로 맞은 자리가 가장 가까운 것과 짝을 짓는다
  F.armKill = function (ev, pow) {
    var l = this.kills, m = -1, c, i, x = ev.x, y = ev.y, n, z = ev.r + 16; for (i = 0; i < l.length; i++) if (l[i].type === ev.type && (n = Math.hypot(l[i].x - x, l[i].y - y)) < z) { z = n; m = i; } if (m < 0) return false; m = l.splice(m, 1)[0];
    this.booms.push({ x: x, y: y, c: c = COL[ev.src] || COL[m.src] || BY[m.k], k: m.k }); if (this.booms.length > 40) this.booms.shift();
    if (pow > 2 || m.k === 'missile' || m.k === 'burn') { if ((COL[ev.src] || COL[m.src]) && (this.killN = (this.killN || 0) + 1) <= 12) { z = this.dazzle(.08); this.ring(x, y, 4, 40, .22, 3, c[0]*z, c[1]*z, c[2]*z, .55); } return false; } // 큰 적과 폭발에 죽은 적은 원래의 불덩이로
    n = this.killN = (this.killN || 0) + 1; if (n > 12) { this.sparks(x, y, 0, Math.PI, 5, 160, 460, c[0], c[1], c[2], 0.3); return true; }
    z = this.dazzle(0.16); this.light(x, y, 170 + pow * 60, 0.26, c[0] * 0.5 * z, c[1] * 0.5 * z, c[2] * 0.5 * z);
    if (COL[ev.src] || COL[m.src]) { var source = ev.src || m.src; this.ring(x, y, 5, 35 + pow*8, .24, 3, c[0]*z, c[1]*z, c[2]*z, .6); if (/shatter|cryo/.test(source)) for (i = 0; i < 3; i++) flake(this, x, y, 90, 8, .4); else if (/storm|lightning|aegis|laser/.test(source)) this.zap(x, y, 25, .25, c); else this.sparks(x, y, 0, Math.PI, 5, 100, 300, c[0]*z, c[1]*z, c[2]*z, .2); }
    if (m.k === 'ice' || m.k === 'frost') { // 얼음 조각으로 흩어진다
      for (i = 0; i < 6; i++) flake(this, x, y, rr(80, 260), rr(9, 18), rr(0.4, 0.9));
      this.sparks(x, y, 0, Math.PI, 10, 180, 560, 1.4, 2.4, 3.2, 0.36); mist(this, x, y, 0, 0, 0.6, 18, 52, [0.6, 1.0, 1.4], 0.4); this.flare(x, y, 60, 0.12, 1.4, 2.5, 3.2, 0.3 + 0.6 * z, 1);
    } else if (m.k === 'zap') { // 새까맣게 타고 몇 번 더 지직거린다
      this.flare(x, y, 72, 0.12, 1.8, 1.8, 2.5, 0.3 + 0.6 * z, 0.9); this.zap(x, y, 40, 0.6, [1.7, 1.7, 2.5]); this.sparks(x, y, 0, Math.PI, 9, 200, 620, 1.7, 1.7, 2.5, 0.3); mist(this, x, y, 0, -20, 0.8, 14, 40, [0.25, 0.24, 0.28], 0.6);
    } else if (m.k === 'laser') { // 녹아 흘러내린다
      for (i = 0; i < 12; i++) this.add(K.EMBER, x, y, rr(-150, 150), rr(-150, 150), rr(0.5, 1.1), rr(6, 11), 1, 3, rr(0.6, 1.4), 0.15, 1, 3.2); this.fire(x, y, 2, 24, 30, 0.45, [3, 0.7, 0.15], 0.9, 0.8); this.decal(x, y, 30, [1, 0.4, 0.1]);
    } else if (m.k === 'plasma') { // 달아오른 덩어리로 터져 밀려난다
      this.fire(x + Math.cos(m.a) * 10, y + Math.sin(m.a) * 10, 4, 34, 150, 0.45, c, 0.8); this.sparks(x, y, m.a, 0.7, 9, 220, 700, c[0], c[1], c[2], 0.32); i = this.ring(x, y, 8, 58, 0.24, 9, c[0], c[1], c[2], 0.8); i.nz = 2;
    } else if (m.k === 'empfield') { // 네모 조각으로 꺼진다
      for (i = 0; i < 14; i++) lift(this, this.add(K.PIXEL, x + rr(-16, 16), y + rr(-16, 16), rr(-40, 40), rr(-40, 40), rr(0.35, 0.8), rr(5, 10), 1, 1.1, 1.8, 1.7, 1, 1.5), rr(10, 120)).w = 0; this.ring(x, y, 30, 4, 0.22, 5, 1.1, 1.8, 1.7, 0.9);
    } else { jet(this, x, y, m.a, 170, 24, 0.2, c, 1); this.sparks(x, y, m.a, 0.34, 16, 380, 1250, 1.5, 1.8, 2.3, 0.36); this.flare(x, y, 80, 0.1, 1.6, 1.9, 2.4, 0.3 + 0.6 * z, 0.8, m.a); this.fire(x, y, 1, 26, 40, 0.3, [1.5, 1.5, 1.7], 0.8, 0.7); } // 레일건: 뚫린 쪽으로 쏟아진다
    return true;
  };
  // 처치 폭발(boom)에 무기 색을 입힌다
  F.boomCol = function (ev) { var l = this.booms, i; for (i = l.length - 1; i >= 0; i--) if (Math.abs(l[i].x - ev.x) < 3 && Math.abs(l[i].y - ev.y) < 3) { ev = l.splice(i, 1)[0]; return ev; } return null; };

  // ───────── 사건 → 잠깐 보이는 것 ─────────
  V.armOf = function (id) { var l = this.armSim && this.armSim.arms || [], i; for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return { x: 0, y: 0, a: 0 }; };
  V.armEvent = function (ev) {
    var f = this.fx, c, i, n, a, x, y, z, o, dx, dy, d, ca, sa, evo, k;
    this.armSim = f.armEventSim || this.armSim;
    switch (ev.t) {
      case 'vaccineEquip': z = f.dazzle(.06); f.ring(0, 0, 15, 80, .3, 4, .8*z, 1.7*z, 1.7*z, .45); break;
      case 'vaccineCapture': if (!this.armSim) break; for (i = 0; i < Math.min(3, ev.targets.length); i++) { o = this.foeAt(this.armSim, ev.targets[i], 1); if (o) { z = f.dazzle(.025); f.ring(o.x, o.y, 5, o.e.b.r*1.6, .25, 4, .8*z, 1.8*z, 2.2*z, .6); } } break;
      case 'vaccineMark': if (!this.armSim || !(o = this.foeAt(this.armSim, ev.target, 1))) break; z = f.dazzle(.025); c = ev.id === 'vac_redbear' ? [2.2, .5, .4] : [.7, 1.6, 1.5]; f.ring(o.x, o.y, 5, o.e.b.r*1.6, .2, 3, c[0]*z, c[1]*z, c[2]*z, .55); if (ev.id === 'vac_redbear') { a = Math.atan2(o.y, o.x); jet(f, 0, 0, a, Math.hypot(o.x,o.y), 5, .2, c, .45*z); } break;
      case 'vaccineActivate': if (!this.armSim || !(o = this.foeAt(this.armSim, ev.target, 1))) break; z = f.dazzle(.06); f.ring(o.x, o.y, o.e.b.r*1.6, 5, .22, 4, 2*z, .5*z, .3*z, .6); f.sparks(o.x, o.y, 0, Math.PI, 6, 100, 300, 2*z, .5*z, .3*z, .2); break;
      case 'vaccineCleanse': z = f.dazzle(.1); f.ring(0, 0, 20, 180, .55, 14, .45*z, 2.1*z, 2*z, .8); f.sparks(0, 0, 0, Math.PI, 12, 120, 280, .6*z, 2*z, 1.9*z, .42); f.slabs(0, 0, 6, 4, 9, .3, .5, [.4, 1.7, 1.6]); break;
      case 'vaccineReflect': z = f.dazzle(.12); f.ring(0, 0, 40, 180, .3, 7, 2*z, 1.4*z, .4*z, .6); f.sparks(0, 0, 0, Math.PI, Math.min(8, ev.count || 1), 140, 400, 2*z, 1.4*z, .4*z, .2); break;
      case 'vaccinePatch': z = f.dazzle(.1); f.ring(0, 0, 20, 300, .45, 6, .6*z, 1.8*z, 2.2*z, .65); break;
      case 'synergyFrost': case 'cryoLine': n = this.armHits = (this.armHits || 0) + 1; if (n > 12) break; z = f.dazzle(.05); f.ring(ev.x, ev.y, 5, ev.r, .3, 4, .6*z, 1.7*z, 2.1*z, .5); for (i = 0; i < 3; i++) flake(f, ev.x, ev.y, 70, 7, .4); break;
      case 'synergyLink': n = this.armHits = (this.armHits || 0) + 1; if (n > 12) break; z = f.dazzle(.04); f.chainArc([ev.x, ev.y, ev.x2, ev.y2], [1.2*z, 1.4*z, 2.2*z], 3, 0, .18); break;
      case 'synergyBolt': n = this.armHits = (this.armHits || 0) + 1; if (n > 12 || !this.armSim) break; z = f.dazzle(.08); for (i = 0; i < Math.min(6, ev.ids.length); i++) { o = this.armSim.enemies.find(function (e) { return e.id === ev.ids[i]; }); if (o) f.zap(o.b.x, o.b.y, 35, .3, [1.2*z, 1.4*z, 2.2*z]); } break;
      case 'blast': if (ev.kind === 'synergyBlast') { n = this.armHits = (this.armHits || 0) + 1; if (n <= 12) { z = f.dazzle(.08); f.ring(ev.x, ev.y, 5, ev.r, .25, 5, 2.2*z, 1.2*z, .3*z, .6); } } break;
      case 'minePlace': f.ring(ev.x, ev.y, 4, 23, .22, 3, 1.2, 2.2, .4, .5); break;
      case 'mineHit': z = f.dazzle(.18); f.ring(ev.x, ev.y, 6, ev.r, .25, 6, 1.2, 2.2, .4, .65); f.sparks(ev.x, ev.y, 0, Math.PI, 8, 120, 360, 1.2*z, 2.2*z, .4*z, .25); break;
      case 'mineEnd': f.ring(ev.x, ev.y, 16, 3, .18, 2, 1.2, 2.2, .4, .35); break;
      case 'discLaunch': f.ring(ev.x, ev.y, 5, 24, .18, 3, 2.4, 1.4, .6, .6); break;
      case 'discHit': f.sparks(ev.x, ev.y, 0, Math.PI, 5, 90, 260, 2.4, 1.4, .6, .2); break;
      case 'discEnd': f.ring(ev.x, ev.y, 12, 3, .15, 2, 2.4, 1.4, .6, .5); break;
      case 'gatlingShot': z = f.dazzle(.05); a = Math.atan2(ev.y2-ev.y, ev.x2-ev.x); o = this.armOf(ev.id); k = Math.min(1, (o.heat || 0)/3); n = Math.min(1, Math.max(0, (o.heat || 0)-3)); jet(f, ev.x, ev.y, a, 45, 9, .1, COL.weapon_gatling, .6*z); f.flare(ev.x, ev.y, 70+12*k, .1, 2.2*z, (1.2+1.1*n)*z, (.2+1.8*n)*z, .55, .4, a); f.sparks(ev.x2, ev.y2, a, .3, 2, 80, 180, 2*z, 1.2*z, .3*z, .12); this.tracers = this.tracers || []; if (this.tracers.length < 16) this.tracers.push({ x:ev.x, y:ev.y, x2:ev.x2, y2:ev.y2, at:this.t, heat:k, hot:n, z:z }); this.gatN = (this.gatN || 0) + 1; if (this.gatN%3 === 0) f.shell(ev.x, ev.y, a, 5); break;
      case 'nanoInfect': o = this.armOf('weapon_nanite'); a = Math.atan2(ev.y-o.y, ev.x-o.x); d = Math.hypot(ev.x-o.x, ev.y-o.y); jet(f, o.x, o.y, a, d, 8, .22, COL.weapon_nanite, .55); f.ring(ev.x, ev.y, 5, 35, .28, 4, .7, 2.1, 1.5, .7); break;
      case 'nanoHit': f.ring(ev.x, ev.y, 4, 20, .2, 2, .7, 2.1, 1.5, .5); break;
      case 'nanoSpawn': f.sparks(ev.x, ev.y, 0, Math.PI, 4, 50, 140, .7, 2.1, 1.5, .2); break;
      case 'nanoEnd': f.ring(ev.x, ev.y, 12, 2, .18, 2, .7, 2.1, 1.5, .4); break;
      case 'fogPlace': f.ring(ev.x, ev.y, 5, ev.r, .3, 4, .7, 2.1, 1.5, .4); break;
      case 'fogEnd': f.ring(ev.x, ev.y, ev.r, 4, .3, 3, .7, 2.1, 1.5, .35); break;
      case 'bulwarkAbsorb': f.ring(ev.x, ev.y, 4, 20, .16, 3, .8, 1.8, 2.3, .5); break;
      case 'bulwarkFire': z = f.dazzle(.16); a = Math.atan2(ev.y2-ev.y, ev.x2-ev.x); f.fan(ev.x, ev.y, a, .5, 170, [.8*z, 1.8*z, 2.3*z]); f.band(ev.x, ev.y, a, 1100, this.armOf(ev.id).lv > 2 ? 160 : 100, [.8*z, 1.8*z, 2.3*z]); f.sparks(ev.x, ev.y, a, .42, 10, 200, 500, .8*z, 1.8*z, 2.3*z, .28); break;
      case 'aegisPulse': z = f.dazzle(.2); f.ring(ev.x, ev.y, 8, ev.r, .3, 8, .8*z, 1.8*z, 2.3*z, .7); break;
      case 'rail':
        evo = ev.evo; c = COL[evo ? 'evo_shatter_rail' : 'weapon_railgun']; dx = ev.x2 - ev.x; dy = ev.y2 - ev.y; d = Math.hypot(dx, dy) || 1; ca = dx / d; sa = dy / d; a = Math.atan2(dy, dx); z = f.dazzle(0.35);
        f.lance(ev.x, ev.y, ev.x2, ev.y2, ev.w, c);
        for (i = 60; i < d; i += 120 / f.lite) f.hoop(ev.x + ca * i, ev.y + sa * i, 5, rr(26, 40), rr(0.28, 0.42), 3.4, c[0], c[1], c[2], 0.75);
        for (i = 90; i < d; i += 260) f.light(ev.x + ca * i, ev.y + sa * i, 250, 0.3, c[0] * 0.2 * z, c[1] * 0.2 * z, c[2] * 0.2 * z);
        if (Math.hypot(ev.x, ev.y) < 200) { // 포구: 뒤로 크게 밀리고 옆으로 가스가 샌다
          x = ev.x + ca * 34; y = ev.y + sa * 34; jet(f, x, y, a, 230, 30, 0.14, c, 1); f.flare(x, y, 150, 0.13, 1.6, 1.9, 2.4, 0.4 + 0.5 * z, 1, a); for (i = -1; i < 2; i += 2) jet(f, x, y, a + i * 1.9, 78, 15, 0.16, c, 0.9);
          for (i = 0; i < 4; i++) mist(f, x, y, -ca * rr(20, 90) + rr(-50, 50), -sa * rr(20, 90) + rr(-50, 50), 0.7, 12, 38, [0.5, 0.65, 0.85], 0.35);
          f.kick(-ca * 520, -sa * 520); f.shake(0.24); f.jolt(a, 0.6); f.zoomPunch(0.14); f.shell(ev.x - ca * 14, ev.y - sa * 14, a, 15); if (ev.n > 3) f.hitstop(36);
        }
        f.flare(ev.x2, ev.y2, 90, 0.16, 1.6, 1.9, 2.4, 0.3 + 0.6 * z, 0.7); f.sparks(ev.x2, ev.y2, a + Math.PI, 1.0, 18, 220, 800, 1.6, 1.9, 2.4, 0.4); f.decal(ev.x2, ev.y2, 46, [0.7, 0.75, 0.85]); // 벽에 박힌 자리
        if (evo) for (i = 50; i < d; i += 52 / f.lite) { k = rnd() < 0.5 ? 1 : -1; x = ev.x + ca * i; y = ev.y + sa * i; f.wait = i / 5200; f.spike(x, y, a + k * rr(0.7, 1.5), rr(26, 62), rr(0.5, 0.9)); f.wait = 0; if (rnd() < 0.5) flake(f, x, y, rr(20, 90), rr(9, 16), rr(0.6, 1.2)); if (rnd() < 0.3) mist(f, x, y, rr(-20, 20), rr(-20, 20), 0.9, 18, 52, [0.6, 1, 1.4], 0.3); }
        break;
      case 'laserOn': o = this.armOf(ev.id); c = COL[ev.id]; f.flare(ev.x + Math.cos(o.a) * 30, ev.y + Math.sin(o.a) * 30, 70, 0.14, c[0], c[1], c[2], 0.9, 0.6); break;
      case 'laserOff': o = this.armOf(ev.id); for (i = 0; i < 4; i++) mist(f, ev.x + Math.cos(o.a) * 30, ev.y + Math.sin(o.a) * 30, rr(-20, 20), rr(-50, -10), 0.7, 6, 22, [0.5, 0.4, 0.4], 0.35); break;
      case 'plasma':
        c = COL.weapon_plasma_shotgun; n = 7; z = f.dazzle(0.25); ca = Math.cos(ev.a); sa = Math.sin(ev.a);
        for (i = 0; i < n; i++) { a = ev.a + (i / (n - 1) - 0.5) * ev.arc; jet(f, ev.x, ev.y, a, rr(120, 190), 26, 0.16, c, 0.8); mist(f, ev.x, ev.y, Math.cos(a) * rr(260, 520), Math.sin(a) * rr(260, 520), 0.4, 12, 40, c, 0.7).h = 0.75; }
        f.fan(ev.x, ev.y, ev.a, ev.arc / 2, ev.range, c);
        f.flare(ev.x, ev.y, 120, 0.1, c[0], c[1], c[2], 0.4 + 0.5 * z, 0.35, ev.a); f.light(ev.x + ca * 90, ev.y + sa * 90, 330, 0.24, c[0] * 0.6 * z, c[1] * 0.6 * z, c[2] * 0.6 * z);
        f.kick(-ca * 380, -sa * 380); f.shake(0.18); f.jolt(ev.a, 0.45); f.shell(ev.x - ca * 26, ev.y - sa * 26, ev.a, 11); break;
      case 'zap':
        c = COL[ev.id] || COL.weapon_chain_lightning; evo = ev.id === 'evo_arc_laser'; n = ev.pts.length / 2; k = evo ? 0 : 0.03; z = f.dazzle(evo ? 0.05 : 0.25);
        f.chainArc(ev.pts, c, evo ? 4 : 8, k, k * n + (evo ? 0.14 : 0.24));
        if (evo) { for (i = 1; i < n; i++) f.zap(ev.pts[i * 2], ev.pts[i * 2 + 1], 22, 0.22, c); break; }
        f.flare(ev.pts[0], ev.pts[1], 70, 0.12, c[0], c[1], c[2], 0.9, 0.6);
        for (i = 1; i < n; i++) { // 옮겨 간 자리마다 차례로 번쩍인다
          x = ev.pts[i * 2]; y = ev.pts[i * 2 + 1]; f.wait = k * (i - 1); f.flare(x, y, 74, 0.13, 1.8, 1.8, 2.5, 0.3 + 0.6 * z, 0.9); f.zap(x, y, 34, 0.45, ARC); if (i % 2) f.light(x, y, 230, 0.24, 0.9 * z, 0.9 * z, 1.35 * z); o = f.ring(x, y, 4, 40, 0.2, 5, c[0], c[1], c[2], 0.8); o.nz = 1 + i;
        } f.wait = 0;
        f.shake(0.05); break;
      case 'stormTick':
        c = COL.evo_arc_storm; z = f.dazzle(0.08);
        for (i = 0; i < ev.pts.length; i += 2) { a = rnd() * TAU; d = ev.r * rr(0.2, 0.75); f.wait = rr(0, 0.08); f.chainArc([ev.x + Math.cos(a) * d, ev.y + Math.sin(a) * d, ev.pts[i], ev.pts[i + 1]], c, 9, 0, 0.2); f.wait = 0; f.zap(ev.pts[i], ev.pts[i + 1], 28, 0.3, c); if (i < 4) f.flare(ev.pts[i], ev.pts[i + 1], 58, 0.12, 1.9, 1.8, 2.5, 0.2 + 0.5 * z, 0.9); }
        break;
      case 'missile':
        evo = ev.mode === 'swarm'; c = COL[evo ? 'evo_plasma_swarm' : 'weapon_homing_missile']; a = ev.a + Math.PI; x = ev.x + Math.cos(ev.a) * 20; y = ev.y + Math.sin(ev.a) * 20; if (ev.kid) break;
        jet(f, x, y, a, 70, 18, 0.14, c, 0.9); f.flare(x, y, 40, 0.09, c[0], c[1], c[2], 0.8, 0.3); for (i = 0; i < 3; i++) mist(f, x, y, Math.cos(a) * rr(60, 200) + rr(-30, 30), Math.sin(a) * rr(60, 200) + rr(-30, 30), rr(0.5, 0.9), 9, 32, evo ? [0.6, 0.42, 0.38] : [0.55, 0.55, 0.6], 0.5);
        f.kick(-Math.cos(ev.a) * 60, -Math.sin(ev.a) * 60); break;
      case 'missileHit':
        n = this.armHits = (this.armHits || 0) + 1; evo = ev.mode === 'swarm'; c = COL[evo ? 'evo_plasma_swarm' : 'weapon_homing_missile']; k = ev.kid ? 0.6 : 1; x = ev.x; y = ev.y; z = f.dazzle(0.25 * k);
        o = f.ring(x, y, 8, ev.r * 1.1 * k, 0.24, 9 * k, c[0], c[1], c[2], 0.9); if (evo) o.nz = 2; if (n > 7) break;
        f.fire(x, y, evo ? 3 : 4, ev.r * 0.55 * k, 120, 0.42, evo ? [2.8, 0.9, 0.5] : [3, 1.2, 0.2], 1); f.flare(x, y, ev.r * 1.25 * k, 0.11, c[0], c[1], c[2], 0.3 + 0.6 * z, 0.6); f.sparks(x, y, 0, Math.PI, 10, 240, 700, c[0], c[1], c[2], 0.32);
        if (!evo) for (i = 0; i < 3; i++) mist(f, x, y, rr(-60, 60), rr(-60, 60), rr(0.7, 1.2), 20 * k, 58 * k, [0.4, 0.38, 0.38], 0.45); // 검은 연기가 남는다
        f.decal(x, y, 40 * k, c); f.light(x, y, ev.r * 3.4 * k, 0.26, c[0] * 0.55 * z, c[1] * 0.55 * z, c[2] * 0.55 * z); f.shake(0.07 * k); f.push(Math.atan2(y, x), 60 * k); f.shove(x, y, ev.r * 1.5, 260 * k); break;
      case 'missileEnd': f.fire(ev.x, ev.y, 1, 18, 30, 0.3, [2.4, 1, 0.2], 0.8, 0.6); break;
      case 'freeze': f.iced[ev.id] = 1; // 눈 결정이 찍히며 굳는다
        n = this.armHits = (this.armHits || 0) + 1; if (n > 14) break;
        f.freeze(ev.x, ev.y, ev.r); break;
      case 'thaw': delete f.iced[ev.id]; for (i = 0; i < 3; i++) flake(f, ev.x, ev.y, 70, 8, 0.4); break;
      case 'shatter': // 유리처럼 깨진다
        n = this.armHits = (this.armHits || 0) + 1; if (n > 12) break; f.shatter(ev.x, ev.y, ev.r); if (this.armSim) f.debris(this.armSim.world, ev.x, ev.y, 0, 0, 5, 9, 1.4, ICE); f.hitstop(26); break;
      case 'frostBurst': f.frostBurst(ev.x, ev.y, ev.r); break;
      case 'empShell': c = COL[ev.evo ? 'evo_arc_storm' : 'weapon_emp_cannon']; o = f.ring(ev.x, ev.y, 10, 62, 0.24, 9, c[0], c[1], c[2], 0.9); o.nz = 2; f.flare(ev.x, ev.y, 60, 0.12, c[0], c[1], c[2], 0.9, 0.3); f.kick((ev.x - ev.x2) * 0.25, (ev.y - ev.y2) * 0.25); break;
      case 'field':
        if (ev.kind === 'burn') { f.decal(ev.x, ev.y, ev.r * 0.7, [1, 0.4, 0.2]); break; }
        f.empField(ev.x, ev.y, ev.r, COL[ev.kind === 'storm' ? 'evo_arc_storm' : 'weapon_emp_cannon']); break;
      case 'fieldEnd': if (ev.kind !== 'burn') { c = COL[ev.kind === 'storm' ? 'evo_arc_storm' : 'weapon_emp_cannon']; f.ring(ev.x, ev.y, ev.r, ev.r * 0.6, 0.3, 5, c[0], c[1], c[2], 0.6); } break;
      case 'shieldBreak': // 육각 막이 조각나 흩어진다
        n = this.armHits = (this.armHits || 0) + 1; f.shellBreak(ev.x, ev.y, ev.r, n < 8); break;
      case 'armUp': case 'evolve': o = this; f.later(0.05, function () { // 새로 단 무기 자리에서 제 색으로 솟는다
          var t = o.armOf(ev.id), c = COL[ev.id] || [1, 2, 3], big = ev.t === 'evolve', i, g = f.ring(t.x, t.y, 12, big ? 420 : 120, big ? 0.7 : 0.4, big ? 24 : 10, c[0], c[1], c[2], 1); g.nz = 3; if (big) g.sh = 1.2;
          f.flare(t.x, t.y, big ? 260 : 100, big ? 0.3 : 0.18, c[0], c[1], c[2], 0.9, 1); f.sparks(t.x, t.y, 0, Math.PI, big ? 50 : 18, 160, big ? 900 : 480, c[0], c[1], c[2], big ? 0.7 : 0.4); f.light(t.x, t.y, big ? 700 : 260, 0.5, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6);
          if (big) { for (i = 0; i < 2; i++) (function (q, n) { f.later(0.12 + 0.1 * n, function () { f.ring(t.x, t.y, 260, 24, 0.35, 12, q[0], q[1], q[2], 0.9).nz = 2; }); })(COL[ev.from[i]] || c, i); f.zoomPunch(0.5); f.shake(0.35); f.screenFlash(c[0] / 3, c[1] / 3, c[2] / 3, 0.2); }
        }); break;
    }
  };

  V.bolt = function (x, y, x2, y2, c, a, w, br) { this.fx.arc(this.R, x, y, x2, y2, c, a, w, br); };

  // ───────── 장판: 적 아래에 깐다 ─────────
  V.armGround = function (sim, k, t) {
    var R = this.R, fx = this.fx, l = sim.fields || [], i, f, c, q, a, j, s, x, y, m, h, dt;
    this.armSim = sim; this.armDt = dt = Math.max(0, Math.min(0.05, t - (this.armT === undefined ? t : this.armT))); this.armT = t; this.armHits = 0; fx.armN = fx.killN = 0; fx.kills.length = 0;
    (sim.fogs || []).forEach(function (fog) {
      for (var j = 0; j < 5; j++) { var a = j*TAU/5+t*.22, d = fog.r*(.15 + .3*(j%3)); R.puff(1, fog.x+Math.cos(a)*d, fog.y+Math.sin(a)*d, fog.r*.65, .35, (j*.19)%1, .45, .9, .24, .4, .2, .12, .3, .05); }
      R.ring(0, fog.x, fog.y, fog.r, 2, .4, .8, .2, .2);
      var shown = 0; (sim.enemies || []).forEach(function (e) { if (shown >= 8 || e.dead || Math.hypot(e.b.x-fog.x, e.b.y-fog.y) > fog.r) return; shown++; var a = t*2+e.id; R.glow(1, e.b.x+Math.cos(a)*e.b.r*.5, e.b.y+Math.sin(a)*e.b.r*.5, 4, .5, 1, .2, .45); });
    });
    (sim.syFrost || []).forEach(function (frost) { R.disc(0, frost.x, frost.y, 90, .18, .55, .7, .22); R.ring(0, frost.x, frost.y, 90, 2, .6, 1.4, 1.8, .35); });
    if ((sim.vaccines && sim.vaccines.length) || (sim.vaccinePatch && sim.vaccinePatch.captureLeft > 0)) {
      if (sim.has.vac_sentry) R.ring(0, 0, 0, 260, 2, .4, 1, .9, .22);
      var shownVac = 0; (sim.enemies || []).forEach(function (e) { if (e.dead || shownVac >= 32) return; var x = lerp(e.b.px, e.b.x, k), y = lerp(e.b.py, e.b.y, k), r = e.b.r, patch = sim.vaccinePatch && sim.vaccinePatch.captureLeft > 0 && e.frozen > 0 && !e.hidden && !e.own && !e.def.boss && !e.def.block && e.def.mass < 8 && Math.hypot(e.b.x,e.b.y) <= 300; if (e.vaccineCapture > sim.time || patch) { shownVac++; R.quad(1, x, y, 0, r*2.7, r*1.9, .35, 1.1, 1.3, .07, .45); R.ring(2, x, y, r*1.35, 2, .8, 1.8, 2.2, .4); } else if (e.vaccineSentry) { shownVac++; R.ring(2, x, y, r*1.3, 1.5, .5, 1.2, 1.1, .35); } });
      if (sim.vaccineState && sim.vaccineState.markLeft > 0) { var mark = this.foeAt(sim, sim.vaccineState.mark, k); if (mark) { var ma = sim.vaccineState.markAngle || 0, mr = mark.e.b.r, mx = mark.x + Math.cos(ma)*mr*.55, my = mark.y + Math.sin(ma)*mr*.55, radius = Math.max(35,mr*.7); R.ring(2, mx, my, radius+4, 6, 1.8, .18, .15, .8); R.ring(2, mx, my, radius, 4, 2, 2, 1.8, .95, t*2, t*2+4.7); R.line(2, mx-12, my, mx+12, my, 3, 2, 2, 1.8, .95, 0); R.line(2, mx, my-12, mx, my+12, 3, 2, 2, 1.8, .95, 0); for (var vi=0; vi<7; vi++) { var va=Math.atan2(my,mx)+(vi-3)*.065; R.line(2, 0, 0, Math.cos(va)*Math.hypot(mx,my), Math.sin(va)*Math.hypot(mx,my), 2, 1.6, 1.3, 1.2, .35, 0); } } }
      if (sim.vaccineState && sim.vaccineState.shield > 0) { var shield=sim.vaccineState.shield, plates=Math.ceil(Math.min(1,shield/(sim.core.maxHp*.5))*8), pr=sim.core.r*1.48; for (var pi=0; pi<plates; pi++) { var pa=pi*TAU/8; R.quad(2, Math.cos(pa)*pr, Math.sin(pa)*pr, pa, 19, 31, 1.8, 1.1, .25, .88, .25); R.quad(2, Math.cos(pa)*pr, Math.sin(pa)*pr, pa, 11, 22, 2.3, 1.6, .5, .85, .2); } if (this.vacShieldSim === sim && shield < this.vacShield) this.fx.ring(0, 0, sim.core.r, sim.core.r*2, .22, 8, 2.3, 1.7, .35, .75); this.vacShieldSim=sim; this.vacShield=shield; }
    }
    for (i = 0; i < l.length; i++) {
      f = l[i]; q = Math.max(0, Math.min(1, (f.dur - f.t) / 0.4, f.t / 0.1)); c = COL[f.kind === 'emp' ? 'weapon_emp_cannon' : f.kind === 'storm' ? 'evo_arc_storm' : 'evo_plasma_swarm'];
      if (f.kind === 'burn') { // 불길: 바닥이 달아오르고 불꽃이 핀다
        R.scorch(f.x, f.y, f.r * 1.25, (f.n * 0.37) % 1, 0.9 * q, 3, 0.9, 0.35, 0.8 * q); R.glow(0, f.x, f.y, f.r * 1.1, c[0] * 0.16, c[1] * 0.12, c[2] * 0.14, 0.7 * q); if (i < 8) R.light(f.x, f.y, f.r * 1.8, 0.6 * q, 0.24 * q, 0.1 * q);
        for (f._e = (f._e || 0) + dt * 26 * fx.lite / Math.max(1, l.length / 4); f._e > 1; f._e--) { a = rnd() * TAU; s = f.r * 0.85 * Math.sqrt(rnd()); lift(fx, fx.add(K.PUFF, f.x + Math.cos(a) * s, f.y + Math.sin(a) * s, rr(-10, 10), rr(-10, 10), rr(0.3, 0.55), rr(9, 15), rr(18, 26), 2.8, 0.9, 0.35, 0.7 * q, 1), 32); if (rnd() < 0.3) lift(fx, fx.add(K.EMBER, f.x + Math.cos(a) * s, f.y + Math.sin(a) * s, rr(-20, 20), rr(-20, 20), rr(0.4, 0.8), 6, 1, 3, 1.0, 0.3, 0.9, 1), 90); }
        continue;
      }
      R.disc(0, f.x, f.y, f.r, c[0] * 0.05, c[1] * 0.06, c[2] * 0.06, 0.5 * q); R.light(f.x, f.y, f.r * 1.7, c[0] * 0.22 * q, c[1] * 0.22 * q, c[2] * 0.22 * q);
      if (f.kind === 'emp') { // 육각 격자 위로 물결이 퍼지고, 끌어모을 때는 안으로 든다
        h = 36; m = Math.ceil(f.r / (h * 1.5)); for (j = -m; j <= m; j++) for (s = -m - 1; s <= m + 1; s++) { x = j * h * 1.5; y = (s + (j & 1) * 0.5) * h * 1.732; a = Math.hypot(x, y); if (a > f.r - h * 0.5) continue; a = 0.5 + 0.5 * Math.sin(a * 0.045 + t * (f.pull ? 9 : -9)); R.poly(0, f.x + x, f.y + y, 0, h * 0.94, 6, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5, (0.08 + 0.3 * a * a) * q, 0.93); }
        R.ring(2, f.x, f.y, f.r, f.t < A.emp.grow ? 10 : 5, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, 0.8 * q);
        for (j = 0; j < 8; j++) { a = j * TAU / 8 + t * 0.5; R.quad(2, f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r, a, 16, 7, c[0], c[1], c[2], 0.9 * q); }
        for (j = 0; j < 3; j++) { a = rnd() * TAU; s = a + rr(0.25, 0.6); this.bolt(f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r, f.x + Math.cos(s) * f.r, f.y + Math.sin(s) * f.r, c, 0.32 * q, 3); }
        if (f.pull) for (j = 0; j < 10; j++) { a = j * 0.63 + f.n; s = 1 - (t * 1.3 + j * 0.37) % 1; x = Math.cos(a); y = Math.sin(a); R.line(2, f.x + x * f.r * s, f.y + y * f.r * s, f.x + x * f.r * (s + 0.16), f.y + y * f.r * (s + 0.16), 3, c[0], c[1], c[2], 0.7 * q * (1 - s), 0); }
      } else { // 번개 구름: 어두운 먹구름이 돌고 속이 번쩍인다
        for (j = 0; j < 9; j++) { a = j * 2.4 + t * (0.7 + (j % 3) * 0.25); s = f.r * (0.2 + 0.62 * ((j * 0.37) % 1)); R.puff(1, f.x + Math.cos(a) * s, f.y + Math.sin(a) * s, f.r * 0.5, 0.35 + 0.1 * Math.sin(t * 2 + j), (j * 0.17) % 1, 0.6, 0.52, 0.85, 0.6 * q, 0.1, 0.14, 0.12, 0.20); }
        for (j = 0; j < 3; j++) { a = t * 2.6 + j * TAU / 3; for (s = 0; s < 5; s++) R.ring(2, f.x, f.y, f.r * (0.98 - s * 0.13), 4 - s * 0.5, c[0], c[1], c[2], (0.75 - s * 0.12) * q, a - s * 0.42, a - s * 0.42 + 0.7); }
        a = rnd() * TAU; s = rnd() * TAU; this.bolt(f.x + Math.cos(a) * f.r * 0.7, f.y + Math.sin(a) * f.r * 0.7, f.x + Math.cos(s) * f.r * 0.6, f.y + Math.sin(s) * f.r * 0.6, c, 0.26 * q, 3, 0.2);
      }
    }
  };

  // ───────── 무기 몸과 이어지는 광선·냉기 ─────────
  V.foeAt = function (sim, id, k) { for (var j = 0, e; j < sim.enemies.length; j++) if ((e = sim.enemies[j]).id === id) return { e: e, x: lerp(e.b.px, e.b.x, k), y: lerp(e.b.py, e.b.y, k) }; return null; };
  V.laser = function (x, y, p, o, t, dt) {
    var R = this.R, fx = this.fx, h = o.heat, evo = o.id === 'evo_arc_laser', c = evo ? [2.8, 0.8 + h * 0.6, 0.7] : [3, 0.35 + 1.3 * h, 0.22 + 0.5 * h * h], w = 5 + 10 * h, dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx), r = p.e.b.r, ex = p.x - dx / d * r * 0.5, ey = p.y - dy / d * r * 0.5, i, s, q, n;
    R.beam(2, x, y, ex, ey, w * 2.1, t * 3, c[0] * 0.55, c[1] * 0.55, c[2] * 0.55, 0.7); R.line(2, x, y, ex, ey, w, c[0], c[1], c[2], 0.95); R.line(2, x, y, ex, ey, w * 0.36, 3, 2.4 + h, 2.2 + h, 1);
    for (i = 0; i < 6; i++) { q = (i / 6 + t * 2.4) % 1; R.glow(2, x + (ex - x) * q, y + (ey - y) * q, w * 1.5, c[0], c[1], c[2], 0.35); } // 흘러가는 빛 알갱이
    if (evo) for (i = 0; i < 2; i++) { n = Math.max(3, Math.round(d / 34)); q = x; s = y; for (var j = 1; j <= n; j++) { var v = j === n ? 0 : Math.sin(j * 1.9 + t * 30 + i * Math.PI) * 17 + rr(-6, 6), nx = x + (ex - x) * j / n - dy / d * v, ny = y + (ey - y) * j / n + dx / d * v; R.line(2, q, s, nx, ny, 3, 1.8, 1.7, 2.5, 0.9); q = nx; s = ny; } }
    R.flare(2, ex, ey, 34 + 40 * h, t * 1.5, 0.3, c[0], c[1], c[2], 0.75, 0.5); R.glow(2, ex, ey, 14 + 12 * h, 3, 2.2, 1.6 + h, 0.8); R.light(ex, ey, 150 + 110 * h, c[0] * 0.3, c[1] * 0.3, c[2] * 0.3); R.light(x + dx * 0.4, y + dy * 0.4, 160, c[0] * 0.14, c[1] * 0.14, c[2] * 0.14);
    for (o._e = (o._e || 0) + dt * (24 + 60 * h) * fx.lite; o._e > 1; o._e--) { s = a + Math.PI + rr(-1.1, 1.1); q = rr(90, 420); if (rnd() < 0.6) fx.add(K.SPARK, ex, ey, Math.cos(s) * q, Math.sin(s) * q, rr(0.2, 0.45), rr(1.8, 3.2), 0, 3, 1.4 + h, 0.4, 1, 3); else fx.add(K.EMBER, ex, ey, Math.cos(s) * q * 0.4, Math.sin(s) * q * 0.4, rr(0.5, 1), rr(5, 9), 1, 3, 0.8 + 0.6 * h, 0.15, 1, 2.5); } // 쇳물
    if ((o._m = (o._m || 0) + dt) > 0.22) { o._m = 0; fx.decal(ex, ey, 20 + 14 * h, [1, 0.4, 0.1]); if (h > 0.4) mist(fx, ex, ey, rr(-20, 20), rr(-60, -20), 0.8, 8, 30, [0.4, 0.34, 0.34], 0.35); }
  };
  V.cryo = function (o, x, y, t, dt) {
    var R = this.R, fx = this.fx, L = o.lv > 1 ? A.cryo.range2 : A.cryo.range, h = A.cryo.arc, j, a, v;
    R.cone(o.x, o.y, L * 1.3, o.a, h * 1.2, 0.35, 0.85, 1.2);
    for (j = -1; j < 2; j += 2) R.line(2, x, y, o.x + Math.cos(o.a + j * h) * L, o.y + Math.sin(o.a + j * h) * L, 3, 0.7, 1.7, 2.4, 0.4, 0);
    for (j = 0; j < 12; j++) { v = (j / 12 + t * 1.9) % 1; a = o.a + Math.sin(j * 7.3 + t * 2.2) * h * 0.8; R.jet(2, x, y, a, L * (0.35 + 0.6 * v), 20 + 26 * v, j * 0.7 + t, v, 0.5, 1.2, 1.7, 0.55 * (1 - v)); } // 뿜는 줄기
    for (o._e = (o._e || 0) + dt * 110 * fx.lite; o._e > 1; o._e--) {
      a = o.a + rr(-h, h) * 0.9; v = L * rr(1.9, 2.9);
      if (rnd() < 0.5) mist(fx, x, y, Math.cos(a) * v, Math.sin(a) * v, rr(0.45, 0.75), 10, rr(34, 54), [0.6, 1.05, 1.5], 0.34);
      else { a = fx.add(K.FLAKE, x, y, Math.cos(a) * v, Math.sin(a) * v, rr(0.45, 0.85), rr(8, 17), rr(6, 11), 1.0, 1.9, 2.6, 0.95, 1.6); a.w = rr(-4, 4); }
    }
  };

  V.arms = function (sim, k, t, rdt) {
    var R = this.R, fx = this.fx, dt = this.armDt || 0, l = sim.arms || [], i, o, id, sh, w, fire, rec, big, c, a, q, j, x, y, ca, sa, p, s, n, d, evo;
    this.tracers = (this.tracers || []).filter(function (v) { return t-v.at < .2; });
    this.tracers.forEach(function (v) { var q = Math.max(0, (t-v.at)/.2); R.line(2, v.x, v.y, v.x2, v.y2, 1.5, 1.4*v.z, .65*v.z, .15*v.z, .12*(1-q), 0); for (var j = 0; j < 5; j++) { var u = Math.min(1, q*(j+1)/3), v0 = Math.max(0, u-.12); R.line(2, lerp(v.x,v.x2,v0), lerp(v.y,v.y2,v0), lerp(v.x,v.x2,u), lerp(v.y,v.y2,u), 4, 2.5*v.z, (1.3+1.1*v.hot)*v.z, (.25+1.9*v.hot)*v.z, .8, 0); } });
    for (i = 0; i < l.length; i++) {
      o = l[i]; id = o.def.sheet || o.id; sh = this.at.sheet(id); if (!sh) continue; c = COL[o.id]; ca = Math.cos(o.a); sa = Math.sin(o.a);
      w = this.B * 24 / sh.meta.radius; fire = o.fireT < this.at.animLen(id, 'fire'); big = /rail/.test(o.id), rec = o.on ? 0 : big ? fx.recoil(o.fireT, 27, 0.12) : /plasma_sh/.test(o.id) ? fx.recoil(o.fireT, 21, 0.1) : /emp/.test(o.id) ? fx.recoil(o.fireT, 17, 0.1) : fx.recoil(o.fireT, 9, 0.06); rec *= this.B; // 포신이 받침 위에서 통째로 밀린다
      R.poly(1, o.x, o.y, Math.PI / 6, 30 * this.B, 6, 0.53, 0.56, 0.6, 0.95, 0.82);
      R.glow(0, o.x, o.y + 5, 34, 0, 0, 0, 0.5); R.quad(1, o.x - ca * 5, o.y - sa * 5, o.a, 46 * this.B, 17 * this.B, 0.10, 0.105, 0.12, 1, 0.12); R.quad(1, o.x - ca * 5, o.y - sa * 5, o.a, 40 * this.B, 3 * this.B, 0.30, 0.30, 0.31, 0.9, 0.3); // 받침 레일: 포신이 물러나면 드러난다
      if (o.def.kind === 'evo') for (j = 0; j < 3; j++) { a = t * 1.6 + j * TAU / 3; R.ring(2, o.x, o.y, 31, 2.6, c[0], c[1], c[2], 0.9, a, a + 1.2); }
      else for (j = 1; j < o.lv; j++) R.glow(2, o.x - ca * 18 + sa * (j * 12 - 18), o.y - sa * 18 - ca * (j * 12 - 18), 6, c[0], c[1], c[2], 0.9);
      R.sprite(1, this.at.frame(id, o.id === 'evo_shatter_rail' && o.charge > 0 ? 'charge' : fire ? 'fire' : 'idle', fire && !(o.id === 'evo_shatter_rail' && o.charge > 0) ? o.fireT : t), o.x - ca * rec, o.y - sa * rec, o.a, w * (o.def.kind === 'evo' ? 1.2 : 1), w * (o.def.kind === 'evo' ? 1.2 : 1), 1.1, 1.1, 1.1, 1, 0, 1, 1, 1, 7);
      if (o.id === 'weapon_bulwark' || o.id === 'evo_aegis') for (j = 0; j < 4; j++) R.glow(2, o.x - ca*10 + sa*(j*7-10), o.y - sa*10 - ca*(j*7-10), 4, .5, o.charge > j ? 1.8 : .2, o.charge > j ? 2.3 : .2, .8);
      if (sim.boss && (sim.boss.debuffs || []).some(function (d) { return d.kind === 'lock' && d.slot === i && d.left > 0; })) {
        R.ring(2, o.x, o.y - 8, 12, 4, 2.5, 1.8, 0.4, 1, Math.PI, TAU);
        R.quad(2, o.x, o.y + 5, 0, 26, 20, 2.5, 1.8, 0.4, 0.95, 0.15);
        R.quad(2, o.x, o.y + 5, 0, 5, 9, 0.1, 0.08, 0.05, 1, 0);
      }
      if (big && !(o.charge > 0) && o.fireT < 0.9) { q = 1 - o.fireT / 0.9; for (j = 0; j < 3; j++) R.glow(2, o.x + ca * (14 + j * 8 - rec), o.y + sa * (14 + j * 8 - rec), 9, 2.4 * q * q, 0.8 * q * q, 0.2 * q * q, 0.6 * q); } // 달아오른 포신이 식는다
      x = o.x + ca * 30; y = o.y + sa * 30;
      if (/rail/.test(o.id) && o.charge > 0) { // 레일건: 조준선이 가늘게 뜨고 빛이 포구로 모인다
        q = 1 - o.charge / A.railgun.charge; R.line(2, x, y, x + ca * 1900, y + sa * 1900, 1.4 + q * 1.6, c[0], c[1], c[2], 0.15 + 0.4 * q, 0.05);
        for (j = 1; j < 4; j++) { s = 46 * j * (1.5 - q * 0.8); R.ring(2, x + ca * s, y + sa * s, 5 + (1 - q) * 20, 2, c[0], c[1], c[2], 0.8 * q); }
        R.flare(2, x, y, 22 + 60 * q * q, o.a, 0.2, c[0], c[1], c[2], 0.9, 0.7); R.light(x, y, 200 * q, c[0] * 0.4, c[1] * 0.4, c[2] * 0.4);
        for (o._e = (o._e || 0) + dt * 90; o._e > 1; o._e--) { a = rnd() * TAU; s = rr(50, 110); fx.add(K.SPARK, x + Math.cos(a) * s, y + Math.sin(a) * s, -Math.cos(a) * s * 5, -Math.sin(a) * s * 5, 0.19, 2.4, 1, c[0], c[1], c[2], 1, 0); }
      }
      if (o.on && o.tid && /laser/.test(o.id)) { if (p = this.foeAt(sim, o.tid, k)) this.laser(x, y, p, o, t, dt); if (o.also && (p = this.foeAt(sim, o.also, k))) this.laser(x, y, p, o, t, dt * 0.5); R.glow(2, x, y, 13 + 9 * o.heat, 3, 1 + o.heat, 0.8, 0.9); }
      if (o.on && o.id === 'weapon_cryo_cannon') this.cryo(o, x, y, t, dt);
      if (/chain|storm/.test(o.id) && !fire && rnd() < 0.3) this.bolt(x + sa * 9, y - ca * 9, x - sa * 9, y + ca * 9, c, 0.8, 2.2); // 두 극 사이가 늘 지직거린다
      if (/emp/.test(o.id)) R.ring(2, o.x + ca * 6, o.y + sa * 6, 9 + 3 * Math.sin(t * 5), 1.6, c[0], c[1], c[2], 0.7);
    }
    sh = this.at.sheet('mine_shot');
    if (sh) (sim.mines || []).forEach(function (m) { var x = lerp(m.px === undefined ? m.x : m.px, m.x, k), y = lerp(m.py === undefined ? m.y : m.py, m.y, k), moving = m.hunter && (m.px !== m.x || m.py !== m.y), pulse = .18 + .08*Math.sin(t*4 + m.n); R.ring(1, x, y, 24*this.B, 1.3, .5, 1, .3, .18); for (var j = 0; j < 3; j++) { var a = j*TAU/3 + (moving ? Math.sin(t*12+j)*.2 : 0); R.line(1, x+Math.cos(a)*13*this.B, y+Math.sin(a)*13*this.B, x+Math.cos(a)*48*this.B, y+Math.sin(a)*48*this.B, 4, .9, 1.05, 1.15, .95, 0); } R.sprite(1, this.at.frame('mine_shot', 'move', 0), x, y, 0, 84*this.B, 84*this.B, moving ? 1.25 : 1, 1, moving ? .6 : 1, .95, 0, 1, 1, 1, 7); R.glow(2, x, y, 5*this.B, moving ? 2 : .8, 1.5, .3, pulse); }, this);
    sh = this.at.sheet('disc_shot');
    if (sh) {
      (sim.discs || []).forEach(function (m) { var size = m.r*2.5*this.B, x = lerp(m.px === undefined ? m.x : m.px, m.x, k), y = lerp(m.py === undefined ? m.y : m.py, m.y, k); R.line(2, m.px === undefined ? x : m.px, m.py === undefined ? y : m.py, x, y, 4, 1.7, 1.2, .6, .45, 0); discTrail(R, x, y, size, m.age*12, [1.5, 1.2, .8]); R.sprite(1, this.at.frame('disc_shot', 'move', 0), x, y, m.age*12, size, size, 1, 1, 1, 1, 0, 1, 1, 1, 7); }, this);
      (sim.arms || []).forEach(function (m) { if (m.id !== 'evo_blade_storm') return; (m.blades || []).forEach(function (b) { var x = lerp(b.px, b.x, k), y = lerp(b.py, b.y, k), size = 65*this.B; R.line(2, b.px, b.py, x, y, 5, 2.2, 1.1, .3, .45, 0); discTrail(R, x, y, size, t*12, [2.2, 1.1, .3]); R.sprite(1, this.at.frame('disc_shot', 'move', 0), x, y, t*12, size, size, 1, 1, 1, 1, 0, 1, 1, 1, 7); }, this); }, this);
    }
    (sim.nanobots || []).forEach(function (m) { var x = lerp(m.px, m.x, k), y = lerp(m.py, m.y, k); R.poly(1, x, y, t*3, 10*this.B, 6, .35, .9, .65, .9, .7); }, this);
    l = sim.missiles || []; sh = this.at.sheet('homing_missile_shot'); s = this.locks || (this.locks = {}); for (i in s) s[i] = 0;
    for (i = 0; i < l.length; i++) {
      o = l[i]; evo = o.mode === 'swarm' || o.id === 'evo_plasma_swarm'; x = lerp(o.px, o.x, k); y = lerp(o.py, o.y, k); c = COL[evo ? 'evo_plasma_swarm' : 'weapon_homing_missile']; w = this.B * (o.kid ? 9 : 15) / (sh ? sh.meta.radius : 0.28); ca = Math.cos(o.a); sa = Math.sin(o.a); if (!o.kid) s[o.tid] = evo ? 2 : 1;
      if (o._x === undefined) { o._x = x; o._y = y; o._s = rnd() * 9; }
      for (d = Math.hypot(x - o._x, y - o._y), n = 0; d > 17 && n < 5; d -= 17, n++) { // 지나온 길에 연기(군집은 분홍 방울)를 남긴다
        o._x += (x - o._x) * 17 / d; o._y += (y - o._y) * 17 / d; if (fx.lite < 0.6 && n % 2) continue;
        if (evo) { q = Math.sin(o._s + t * 22) * 9; fx.add(K.GLOW, o._x - sa * q, o._y + ca * q, 0, 0, 0.42, 9, 3, 2.8, 0.9, 0.5, 0.8, 0); }
        else mist(fx, o._x - ca * 14, o._y - sa * 14, rr(-10, 10), rr(-10, 10), o.kid ? 0.4 : 0.75, o.kid ? 4 : 6, o.kid ? 11 : 20, [0.62, 0.60, 0.62], 0.5);
      }
      R.jet(2, x - ca * 11, y - sa * 11, o.a + Math.PI, (o.kid ? 30 : 58) * rr(0.85, 1.15), o.kid ? 7 : 12, t * 4 + i, 0.15, c[0], c[1], c[2], 1); if (i < 16) R.light(x, y, 110, c[0] * 0.22, c[1] * 0.22, c[2] * 0.22);
      if (evo) R.glow(2, x, y, 17, 2.6, 0.9, 0.5, 0.5);
      if (sh) R.sprite(1, this.at.frame('homing_missile_shot', 'move', t + i), x, y, o.a, w, w, 1.3, 1.3, 1.3, 1);
    }
    for (i in s) { if (!s[i] || !(p = this.foeAt(sim, +i, k))) { delete s[i]; continue; } c = COL[s[i] === 2 ? 'evo_plasma_swarm' : 'weapon_homing_missile']; d = p.e.b.r * 1.35 + 9; for (j = 0; j < 4; j++) { a = Math.PI / 4 + j * Math.PI / 2; R.ring(2, p.x, p.y, d, 2.4, c[0], c[1], c[2], 0.75, a - 0.26, a + 0.26); } } // 쫓는 적에 조준 표시
    l = sim.shells || [];
    for (i = 0; i < l.length; i++) { // EMP 탄: 떠올랐다 떨어지는 공과 자리를 조여 오는 표시
      o = l[i]; c = COL[o.kind === 'storm' ? 'evo_arc_storm' : 'weapon_emp_cannon']; q = o.t / A.emp.fly; p = Math.sin(q * Math.PI) * 70; x = o.x + this.ux * p; y = o.y + this.uy * p; d = o.kind === 'storm' ? A.storm.r : o.wide ? A.emp.r2 : A.emp.r;
      R.glow(0, o.x, o.y, 22, 0, 0, 0, 0.5); R.ring(2, x, y, 15, 3, c[0], c[1], c[2], 1); R.ring(2, x, y, 21, 2, c[0], c[1], c[2], 0.8, t * 14, t * 14 + 2.2); R.glow(2, x, y, 15, 2.4, 3, 3, 0.9); R.light(x, y, 180, c[0] * 0.3, c[1] * 0.3, c[2] * 0.3);
      R.poly(2, o.x2, o.y2, 0, d * (1.7 - 0.7 * q), 6, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, 0.5 * q, 0.975); for (j = 0; j < 6; j++) { a = j * TAU / 6 + 1.5 * (1 - q); R.ring(2, o.x2, o.y2, d, 3, c[0], c[1], c[2], 0.75 * q, a, a + 0.35); }
      if (dt && rnd() < 0.7) fx.add(K.PIXEL, x, y, rr(-30, 30), rr(-30, 30), 0.35, 7, 1, c[0], c[1], c[2], 1, 1).w = 0;
    }
  };

  // ───────── 적의 상태: 얼음 껍질, 서리, 육각 보호막, 교란 ─────────
  V.status = function (e, x, y, t) {
    var R = this.R, r = e.b.r, j, a, f, s;
    var vs = this.armSim, inCapsule = vs && (e.vaccineCapture > vs.time || (vs.vaccinePatch && vs.vaccinePatch.captureLeft > 0 && !e.hidden && !e.own && !e.def.boss && !e.def.block && e.def.mass < 8 && Math.hypot(e.b.x,e.b.y) <= 300));
    if (e.frozen > 0 && !inCapsule) {
      f = e.frozen < 0.3 ? 1 + 0.06 * Math.sin(t * 70) : 1; R.poly(1, x, y, e.seed, r * 1.3 * f, 6, 0.30, 0.62, 0.86, 0.34); R.poly(1, x, y, e.seed, r * 1.34 * f, 6, 0.62, 0.95, 1.1, 0.95, 0.86); // 빛나지 않는 얼음이라 떼로 얼어도 하얗게 뭉치지 않는다
      for (j = 0; j < 5; j++) { a = e.seed + j * TAU / 5; s = 1.45 + 0.3 * ((j * 0.37 + e.seed) % 1); R.line(1, x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, x + Math.cos(a) * r * s, y + Math.sin(a) * r * s, r * 0.24, 0.75, 1.0, 1.12, 1, 0.3); } R.flake(2, x, y, r * 0.6, e.seed, 0.7, 1.2, 1.5, 0.55);
    } else if (e.chill > 20) { f = Math.min(1, e.chill / 80); R.glow(2, x, y, r * 1.35, 0.12, 0.42, 0.7, 0.45 * f); R.ring(2, x, y, r * 1.2, 2, 0.8, 1.8, 2.5, 0.7 * f, e.seed, e.seed + TAU * f); }
    if (e.shield > 0) { f = Math.min(1, e.shield / (e.guard && e.shieldMax || e.maxHp * PG.ELITE.shield.shield)); R.poly(2, x, y, t * 0.5, r * 1.6, 6, 0.05, 0.2, 0.32, 0.35); R.poly(2, x, y, t * 0.5, r * 1.6, 6, 0.5, 1.7, 2.8, 0.6, 0.92); R.ring(2, x, y, r * 1.7, 5, 0.9, 2.4, 3.2, 1, -Math.PI / 2, -Math.PI / 2 + TAU * f); }
    if (e.jam > 0) { a = Math.floor(t * 12) * 1.7 + e.seed; for (j = 0; j < 3; j++) { s = a + j * 2.1; R.quad(2, x + Math.cos(s) * r * 0.9, y + Math.sin(s) * r * 0.9, 0, r * 0.5, 3.2, 1.1, 1.8, 1.7, 0.85); } }
  };
})(globalThis.PG = globalThis.PG || {});
