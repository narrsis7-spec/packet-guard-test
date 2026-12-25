/* 패킷 가드 — 무기 일곱과 진화 넷의 그림과 이펙트. 화면만 보고도 어느 무기인지 알 수 있게 모양·색·움직임을 모두 다르게 한다.
   레일건 곧은 줄과 나선 | 레이저 달아오르는 광선과 쇳물 | 산탄 분홍 덩어리와 부채꼴 | 체인 꺾이며 옮겨 가는 보라 번개 | 미사일 휘는 연기 꼬리와 불덩이 | 냉각포 눈보라와 얼음 껍질 | EMP 민트 육각 장판
   규칙(js/weapons.js)은 건드리지 않는다. 난수는 Math.random만 쓴다. */
(function (PG) {
  'use strict';

  var V = PG.View.prototype, F = PG.Fx.prototype, K = PG.Fx.K, TAU = Math.PI * 2, A = PG.ARM, rnd = Math.random;
  function lerp(a, b, k) { return a + (b - a) * k; }
  function rr(a, b) { return a + (b - a) * rnd(); }
  var COL = { weapon_railgun: [0.7, 1.5, 3], weapon_laser: [3, 0.42, 0.3], weapon_plasma_shotgun: [2.6, 0.6, 2.7], weapon_chain_lightning: [1.7, 1.1, 3.4], weapon_homing_missile: [3, 1.35, 0.25], weapon_cryo_cannon: [0.9, 2.1, 3], weapon_emp_cannon: [0.3, 2.7, 1.9],
    evo_shatter_rail: [1.3, 2.6, 3.2], evo_arc_storm: [2.0, 1.0, 3.4], evo_plasma_swarm: [3, 0.8, 1.7], evo_arc_laser: [3, 0.9, 2.2] };
  PG.ARM_COL = COL;
  // 피해 종류 → 색
  var BY = { railgun: COL.weapon_railgun, laser: COL.weapon_laser, plasma: COL.weapon_plasma_shotgun, zap: COL.weapon_chain_lightning, missile: COL.weapon_homing_missile, frost: COL.weapon_cryo_cannon, ice: COL.weapon_cryo_cannon, empfield: COL.weapon_emp_cannon, burn: [3, 0.8, 1.2] };
  var TICK = { laser: 1, frost: 1, burn: 1 }; // 잇달아 들어오는 피해

  function lift(f, o, v) { o.vx += f.ux * v; o.vy += f.uy * v; return o; } // 화면 위쪽으로(세로 화면은 전장을 돌려 그린다)
  function jet(f, x, y, a, len, wd, life, c, al, vx, vy) { var o = f.add(K.JET, x, y, vx || 0, vy || 0, life, len, wd, c[0], c[1], c[2], al, vx ? 2 : 0); o.q = a; o.w = 0; return o; }
  function mist(f, x, y, vx, vy, life, s0, s1, c, al) { var o = f.add(K.PUFF, x, y, vx, vy, life, s0, s1, c[0], c[1], c[2], al, 1.6); o.h = 0; return o; }
  function flake(f, x, y, v, s, life) { var a = rnd() * TAU; f.add(K.FLAKE, x, y, Math.cos(a) * v, Math.sin(a) * v, life, s, s * 0.5, 1.0, 1.9, 2.6, 0.95, 2.6).w = rr(-3, 3); }

  // ───────── 명중·처치: fx.js의 hit·kill·blast가 먼저 물어본다 ─────────
  // 맞은 자리. true를 돌려주면 보통 탄의 불꽃을 그리지 않는다
  F.armHit = function (ev, e) {
    var c = BY[ev.kind], a, i, n = this.armN = (this.armN || 0) + 1, few = n > 10; if (!c) return false;
    if (ev.kill) { this.kills.push({ x: ev.x, y: ev.y, type: ev.type, k: this.iced[ev.id] && ev.kind !== 'missile' ? 'ice' : ev.kind, a: Math.atan2(-ev.ny, -ev.nx) }); if (this.kills.length > 200) this.kills.shift(); }
    if (e) { a = this.vis(e); a.fl = Math.max(a.fl, TICK[ev.kind] ? 0.3 : 1); a.fc = 0; if (!TICK[ev.kind] && ev.type !== 'ransom_boss') this.squash(e, ev.type === 'ddos_tank' ? 0.14 : 0.26, Math.atan2(ev.ny, ev.nx)); }
    if (ev.kind === 'railgun') { // 꿰뚫고 나간 쪽으로 길게 튄다
      a = Math.atan2(-ev.ny, -ev.nx); jet(this, ev.x, ev.y, a, few ? 70 : 150, 13, 0.16, c, 0.95);
      if (!few) { this.sparks(ev.x, ev.y, a, 0.22, 9, 420, 1100, 1.6, 2.2, 3.4, 0.26); this.flare(ev.x, ev.y, 54, 0.1, 1.6, 2.2, 3.4, 0.9, 0.8, a); }
    } else if (ev.kind === 'plasma') { // 철퍽 달라붙는 덩어리
      if (!few) { this.fire(ev.x, ev.y, 2, 24, 60, 0.36, c, 0.75, 0.9); a = this.ring(ev.x, ev.y, 4, 34, 0.18, 8, c[0], c[1], c[2], 0.85); a.nz = 1 + rnd() * 6; }
      this.sparks(ev.x, ev.y, Math.atan2(-ev.ny, -ev.nx), 0.6, 3, 120, 380, c[0], c[1], c[2], 0.22);
    } else if (ev.kind === 'zap') { if (!few) this.sparks(ev.x, ev.y, 0, Math.PI, 4, 160, 460, 1.9, 1.5, 3.4, 0.2); }
    else if (ev.kind === 'missile') { if (!few) this.sparks(ev.x, ev.y, 0, Math.PI, 5, 180, 520, 3, 1.6, 0.4, 0.28); }
    else if (ev.kind === 'frost') { if (rnd() < 0.3 && !few) flake(this, ev.x, ev.y, 60, rr(7, 11), 0.5); }
    else if (ev.kind === 'burn') { if (rnd() < 0.6 && !few) lift(this, this.add(K.EMBER, ev.x, ev.y, rr(-30, 30), rr(-30, 30), 0.4, 7, 1, 3, 0.9, 0.9, 0.9, 2), 60); }
    else if (ev.kind === 'empfield') { this.zap(ev.x, ev.y, 26, 0.55, [0.5, 2.8, 2.0]); for (i = 0; i < 3 && !few; i++) this.add(K.PIXEL, ev.x + rr(-14, 14), ev.y + rr(-14, 14), rr(-60, 60), rr(-60, 60), rr(0.25, 0.5), rr(5, 9), 1, 0.4, 2.7, 1.9, 1, 3).w = 0; }
    if (ev.crit && !TICK[ev.kind]) { if (!few) this.flare(ev.x, ev.y, 78, 0.12, 3.0, 1.9, 0.6, 0.8 * this.dazzle(0.08), 1); this.hitstop(24); }
    this.number(ev, e, c);
    return true;
  };
  // 무엇에 죽었는지로 처치 그림과 처치 폭발의 색을 고른다. kill 사건에는 적 번호가 없어, 마지막으로 맞은 자리가 가장 가까운 것과 짝을 짓는다
  F.armKill = function (ev, pow) {
    var l = this.kills, m = -1, c, i, x = ev.x, y = ev.y, n, z = ev.r + 16; for (i = 0; i < l.length; i++) if (l[i].type === ev.type && (n = Math.hypot(l[i].x - x, l[i].y - y)) < z) { z = n; m = i; } if (m < 0) return false; m = l.splice(m, 1)[0];
    this.booms.push({ x: x, y: y, c: c = BY[m.k], k: m.k }); if (this.booms.length > 40) this.booms.shift();
    if (pow > 2 || m.k === 'missile' || m.k === 'burn') return false; // 큰 적과 폭발에 죽은 적은 원래의 불덩이로
    n = this.killN = (this.killN || 0) + 1; if (n > 12) { this.sparks(x, y, 0, Math.PI, 5, 160, 460, c[0], c[1], c[2], 0.3); return true; }
    z = this.dazzle(0.16); this.light(x, y, 170 + pow * 60, 0.26, c[0] * 0.5 * z, c[1] * 0.5 * z, c[2] * 0.5 * z);
    if (m.k === 'ice' || m.k === 'frost') { // 얼음 조각으로 흩어진다
      for (i = 0; i < 6; i++) flake(this, x, y, rr(80, 260), rr(9, 18), rr(0.4, 0.9));
      this.sparks(x, y, 0, Math.PI, 10, 180, 560, 1.4, 2.4, 3.2, 0.36); mist(this, x, y, 0, 0, 0.6, 18, 52, [0.6, 1.0, 1.4], 0.4); this.flare(x, y, 60, 0.12, 1.4, 2.5, 3.2, 0.3 + 0.6 * z, 1);
    } else if (m.k === 'zap') { // 새까맣게 타고 몇 번 더 지직거린다
      this.flare(x, y, 72, 0.12, 2.0, 1.5, 3.6, 0.3 + 0.6 * z, 0.9); this.zap(x, y, 40, 0.6, [2.0, 1.4, 3.4]); this.sparks(x, y, 0, Math.PI, 9, 200, 620, 2.0, 1.4, 3.4, 0.3); mist(this, x, y, 0, -20, 0.8, 14, 40, [0.25, 0.2, 0.35], 0.6);
    } else if (m.k === 'laser') { // 녹아 흘러내린다
      for (i = 0; i < 12; i++) this.add(K.EMBER, x, y, rr(-150, 150), rr(-150, 150), rr(0.5, 1.1), rr(6, 11), 1, 3, rr(0.6, 1.4), 0.15, 1, 3.2); this.fire(x, y, 2, 24, 30, 0.45, [3, 0.7, 0.15], 0.9, 0.8); this.decal(x, y, 30, [1, 0.4, 0.1]);
    } else if (m.k === 'plasma') { // 분홍 덩어리로 터져 밀려난다
      this.fire(x + Math.cos(m.a) * 10, y + Math.sin(m.a) * 10, 4, 34, 150, 0.45, c, 0.8); this.sparks(x, y, m.a, 0.7, 9, 220, 700, c[0], c[1], c[2], 0.32); i = this.ring(x, y, 8, 58, 0.24, 9, c[0], c[1], c[2], 0.8); i.nz = 2;
    } else if (m.k === 'empfield') { // 네모 조각으로 꺼진다
      for (i = 0; i < 14; i++) lift(this, this.add(K.PIXEL, x + rr(-16, 16), y + rr(-16, 16), rr(-40, 40), rr(-40, 40), rr(0.35, 0.8), rr(5, 10), 1, 0.4, 2.6, 1.8, 1, 1.5), rr(10, 120)).w = 0; this.ring(x, y, 30, 4, 0.22, 5, 0.4, 2.6, 1.8, 0.9);
    } else { jet(this, x, y, m.a, 170, 24, 0.2, c, 1); this.sparks(x, y, m.a, 0.34, 16, 380, 1250, 1.3, 2.0, 3.4, 0.36); this.flare(x, y, 80, 0.1, 1.5, 2.1, 3.4, 0.3 + 0.6 * z, 0.8, m.a); this.fire(x, y, 1, 26, 40, 0.3, [1.2, 1.6, 2.8], 0.8, 0.7); } // 레일건: 뚫린 쪽으로 쏟아진다
    return true;
  };
  // 처치 폭발(boom)에 무기 색을 입힌다
  F.boomCol = function (ev) { var l = this.booms, i; for (i = l.length - 1; i >= 0; i--) if (Math.abs(l[i].x - ev.x) < 3 && Math.abs(l[i].y - ev.y) < 3) { ev = l.splice(i, 1)[0]; return ev; } return null; };

  // ───────── 사건 → 잠깐 보이는 것 ─────────
  V.armOf = function (id) { var l = this.armSim && this.armSim.arms || [], i; for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return { x: 0, y: 0, a: 0 }; };
  V.armEvent = function (ev) {
    var L = this.armFx || (this.armFx = []), f = this.fx, c, i, n, a, x, y, z, o, dx, dy, d, ca, sa, evo, k;
    switch (ev.t) {
      case 'rail':
        evo = ev.evo; c = COL[evo ? 'evo_shatter_rail' : 'weapon_railgun']; dx = ev.x2 - ev.x; dy = ev.y2 - ev.y; d = Math.hypot(dx, dy) || 1; ca = dx / d; sa = dy / d; a = Math.atan2(dy, dx); z = f.dazzle(0.35);
        L.push({ k: 'rail', x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, w: ev.w, c: c, t: 0, d: 0.5, evo: evo, s: rnd() * 9 });
        for (i = 60; i < d; i += 120 / f.lite) f.hoop(ev.x + ca * i, ev.y + sa * i, 5, rr(26, 40), rr(0.28, 0.42), 3.4, c[0], c[1], c[2], 0.75);
        for (i = 90; i < d; i += 260) f.light(ev.x + ca * i, ev.y + sa * i, 250, 0.3, c[0] * 0.2 * z, c[1] * 0.2 * z, c[2] * 0.2 * z);
        if (Math.hypot(ev.x, ev.y) < 200) { // 포구: 뒤로 크게 밀리고 옆으로 가스가 샌다
          x = ev.x + ca * 34; y = ev.y + sa * 34; jet(f, x, y, a, 230, 30, 0.14, c, 1); f.flare(x, y, 150, 0.13, 1.6, 2.2, 3.4, 0.4 + 0.5 * z, 1, a); for (i = -1; i < 2; i += 2) jet(f, x, y, a + i * 1.9, 78, 15, 0.16, c, 0.9);
          for (i = 0; i < 4; i++) mist(f, x, y, -ca * rr(20, 90) + rr(-50, 50), -sa * rr(20, 90) + rr(-50, 50), 0.7, 12, 38, [0.5, 0.65, 0.85], 0.35);
          f.kick(-ca * 330, -sa * 330); f.shake(0.2); if (ev.n > 3) f.hitstop(36);
        }
        f.flare(ev.x2, ev.y2, 90, 0.16, 1.6, 2.2, 3.4, 0.3 + 0.6 * z, 0.7); f.sparks(ev.x2, ev.y2, a + Math.PI, 1.0, 18, 220, 800, 1.4, 2.2, 3.4, 0.4); f.decal(ev.x2, ev.y2, 46, [0.4, 0.7, 1]); // 벽에 박힌 자리
        if (evo) for (i = 50; i < d; i += 52 / f.lite) { k = rnd() < 0.5 ? 1 : -1; x = ev.x + ca * i; y = ev.y + sa * i; L.push({ k: 'spike', x: x, y: y, a: a + k * rr(0.7, 1.5), l: rr(26, 62), t: -i / 5200, d: rr(0.5, 0.9) }); if (rnd() < 0.5) flake(f, x, y, rr(20, 90), rr(9, 16), rr(0.6, 1.2)); if (rnd() < 0.3) mist(f, x, y, rr(-20, 20), rr(-20, 20), 0.9, 18, 52, [0.6, 1, 1.4], 0.3); }
        break;
      case 'laserOn': o = this.armOf(ev.id); c = COL[ev.id]; f.flare(ev.x + Math.cos(o.a) * 30, ev.y + Math.sin(o.a) * 30, 70, 0.14, c[0], c[1], c[2], 0.9, 0.6); break;
      case 'laserOff': o = this.armOf(ev.id); for (i = 0; i < 4; i++) mist(f, ev.x + Math.cos(o.a) * 30, ev.y + Math.sin(o.a) * 30, rr(-20, 20), rr(-50, -10), 0.7, 6, 22, [0.5, 0.4, 0.4], 0.35); break;
      case 'plasma':
        c = COL.weapon_plasma_shotgun; n = 7; z = f.dazzle(0.25); ca = Math.cos(ev.a); sa = Math.sin(ev.a);
        for (i = 0; i < n; i++) { a = ev.a + (i / (n - 1) - 0.5) * ev.arc; jet(f, ev.x, ev.y, a, rr(120, 190), 26, 0.16, c, 0.8); mist(f, ev.x, ev.y, Math.cos(a) * rr(260, 520), Math.sin(a) * rr(260, 520), 0.4, 12, 40, c, 0.7).h = 0.75; }
        L.push({ k: 'wave', x: ev.x, y: ev.y, a: ev.a, arc: ev.arc / 2, r: ev.range, c: c, t: 0, d: 0.3, s: 1 + rnd() * 6 });
        f.flare(ev.x, ev.y, 120, 0.1, c[0], c[1], c[2], 0.4 + 0.5 * z, 0.35, ev.a); f.light(ev.x + ca * 90, ev.y + sa * 90, 330, 0.24, c[0] * 0.6 * z, c[1] * 0.6 * z, c[2] * 0.6 * z);
        f.kick(-ca * 260, -sa * 260); f.shake(0.16); break;
      case 'zap':
        c = COL[ev.id] || COL.weapon_chain_lightning; evo = ev.id === 'evo_arc_laser'; n = ev.pts.length / 2; k = evo ? 0 : 0.03; z = f.dazzle(evo ? 0.05 : 0.25);
        L.push({ k: 'zap', pts: ev.pts, c: c, t: 0, step: k, d: k * n + (evo ? 0.14 : 0.24), w: evo ? 4 : 8 });
        if (evo) { for (i = 1; i < n; i++) f.zap(ev.pts[i * 2], ev.pts[i * 2 + 1], 22, 0.22, c); break; }
        f.flare(ev.pts[0], ev.pts[1], 70, 0.12, c[0], c[1], c[2], 0.9, 0.6);
        for (i = 1; i < n; i++) (function (x, y, i) { f.later(k * (i - 1), function () { // 옮겨 간 자리마다 차례로 번쩍인다
          f.flare(x, y, 74, 0.13, 2.0, 1.4, 3.6, 0.3 + 0.6 * z, 0.9); f.zap(x, y, 34, 0.45, [1.9, 1.4, 3.4]); if (i % 2) f.light(x, y, 230, 0.24, 0.9 * z, 0.6 * z, 1.9 * z); var g = f.ring(x, y, 4, 40, 0.2, 5, c[0], c[1], c[2], 0.8); g.nz = 1 + i; }); })(ev.pts[i * 2], ev.pts[i * 2 + 1], i);
        f.shake(0.05); break;
      case 'stormTick':
        c = COL.evo_arc_storm; z = f.dazzle(0.08);
        for (i = 0; i < ev.pts.length; i += 2) { a = rnd() * TAU; d = ev.r * rr(0.2, 0.75); L.push({ k: 'zap', pts: [ev.x + Math.cos(a) * d, ev.y + Math.sin(a) * d, ev.pts[i], ev.pts[i + 1]], c: c, t: -rr(0, 0.08), step: 0, d: 0.2, w: 9 }); f.zap(ev.pts[i], ev.pts[i + 1], 28, 0.3, c); if (i < 4) f.flare(ev.pts[i], ev.pts[i + 1], 58, 0.12, 2.2, 1.5, 3.6, 0.2 + 0.5 * z, 0.9); }
        break;
      case 'missile':
        evo = ev.mode === 'swarm'; c = COL[evo ? 'evo_plasma_swarm' : 'weapon_homing_missile']; a = ev.a + Math.PI; x = ev.x + Math.cos(ev.a) * 20; y = ev.y + Math.sin(ev.a) * 20; if (ev.kid) break;
        jet(f, x, y, a, 70, 18, 0.14, c, 0.9); f.flare(x, y, 40, 0.09, c[0], c[1], c[2], 0.8, 0.3); for (i = 0; i < 3; i++) mist(f, x, y, Math.cos(a) * rr(60, 200) + rr(-30, 30), Math.sin(a) * rr(60, 200) + rr(-30, 30), rr(0.5, 0.9), 9, 32, evo ? [0.8, 0.3, 0.7] : [0.55, 0.55, 0.6], 0.5);
        f.kick(-Math.cos(ev.a) * 40, -Math.sin(ev.a) * 40); break;
      case 'missileHit':
        n = this.armHits = (this.armHits || 0) + 1; evo = ev.mode === 'swarm'; c = COL[evo ? 'evo_plasma_swarm' : 'weapon_homing_missile']; k = ev.kid ? 0.6 : 1; x = ev.x; y = ev.y; z = f.dazzle(0.25 * k);
        o = f.ring(x, y, 8, ev.r * 1.1 * k, 0.24, 9 * k, c[0], c[1], c[2], 0.9); if (evo) o.nz = 2; if (n > 7) break;
        f.fire(x, y, evo ? 3 : 4, ev.r * 0.55 * k, 120, 0.42, evo ? [2.8, 0.7, 1.9] : [3, 1.2, 0.2], 1); f.flare(x, y, ev.r * 1.25 * k, 0.11, c[0], c[1], c[2], 0.3 + 0.6 * z, 0.6); f.sparks(x, y, 0, Math.PI, 10, 240, 700, c[0], c[1], c[2], 0.32);
        if (!evo) for (i = 0; i < 3; i++) mist(f, x, y, rr(-60, 60), rr(-60, 60), rr(0.7, 1.2), 20 * k, 58 * k, [0.4, 0.38, 0.38], 0.45); // 검은 연기가 남는다
        f.decal(x, y, 40 * k, c); f.light(x, y, ev.r * 3.4 * k, 0.26, c[0] * 0.55 * z, c[1] * 0.55 * z, c[2] * 0.55 * z); f.shake(0.07 * k); break;
      case 'missileEnd': f.fire(ev.x, ev.y, 1, 18, 30, 0.3, [2.4, 1, 0.2], 0.8, 0.6); break;
      case 'freeze': f.iced[ev.id] = 1; // 눈 결정이 찍히며 굳는다
        n = this.armHits = (this.armHits || 0) + 1; if (n > 14) break;
        o = f.add(K.FLAKE, ev.x, ev.y, 0, 0, 0.36, ev.r * 1.5, ev.r * 3, 1.2, 2.4, 3.2, 1, 0); o.w = 0.8; f.ring(ev.x, ev.y, ev.r * 2.4, ev.r * 1.1, 0.2, 5, 1.1, 2.3, 3.1, 0.9); f.sparks(ev.x, ev.y, 0, Math.PI, 5, 60, 220, 1.4, 2.4, 3.2, 0.3); break;
      case 'thaw': delete f.iced[ev.id]; for (i = 0; i < 3; i++) flake(f, ev.x, ev.y, 70, 8, 0.4); break;
      case 'shatter': // 유리처럼 깨진다
        n = this.armHits = (this.armHits || 0) + 1; if (n > 12) break; z = f.dazzle(0.18);
        L.push({ k: 'crack', x: ev.x, y: ev.y, r: ev.r, t: 0, d: 0.3, s: rnd() * TAU }); f.flare(ev.x, ev.y, ev.r * 1.1, 0.13, 1.6, 2.6, 3.3, 0.3 + 0.6 * z, 1.1);
        for (i = 0; i < 7; i++) flake(f, ev.x, ev.y, rr(120, 420), rr(8, 17), rr(0.4, 0.9)); f.sparks(ev.x, ev.y, 0, Math.PI, 14, 260, 820, 1.6, 2.6, 3.3, 0.34); if (this.armSim) f.debris(this.armSim.world, ev.x, ev.y, 0, 0, 5, 9, 1.4, [0.6, 0.95, 1]);
        f.light(ev.x, ev.y, ev.r * 2.4, 0.24, 0.5 * z, 1.0 * z, 1.4 * z); f.shake(0.06); f.hitstop(26); break;
      case 'frostBurst':
        o = f.ring(ev.x, ev.y, 14, ev.r, 0.4, 14, 0.9, 2.1, 3, 0.9); o.nz = 4; for (i = 0; i < 12; i++) { a = i / 12 * TAU; mist(f, ev.x, ev.y, Math.cos(a) * 230, Math.sin(a) * 230, 0.7, 20, 56, [0.6, 1, 1.4], 0.34); if (i % 2) flake(f, ev.x, ev.y, 200, 15, 0.8); } break;
      case 'empShell': c = COL[ev.evo ? 'evo_arc_storm' : 'weapon_emp_cannon']; o = f.ring(ev.x, ev.y, 10, 62, 0.24, 9, c[0], c[1], c[2], 0.9); o.nz = 2; f.flare(ev.x, ev.y, 60, 0.12, c[0], c[1], c[2], 0.9, 0.3); f.kick((ev.x - ev.x2) * 0.25, (ev.y - ev.y2) * 0.25); break;
      case 'field':
        if (ev.kind === 'burn') { f.decal(ev.x, ev.y, ev.r * 0.7, [1, 0.35, 0.5]); break; }
        evo = ev.kind === 'storm'; c = COL[evo ? 'evo_arc_storm' : 'weapon_emp_cannon']; z = f.dazzle(0.4);
        o = f.ring(ev.x, ev.y, 20, ev.r * 1.15, 0.45, 22, c[0], c[1], c[2], 1); o.sh = 1.3; o.nz = 3; f.ring(ev.x, ev.y, ev.r * 1.3, ev.r * 0.2, 0.3, 5, c[0], c[1], c[2], 0.6);
        f.flare(ev.x, ev.y, ev.r * 0.8, 0.16, c[0], c[1], c[2], 0.3 + 0.6 * z, 0.5); f.light(ev.x, ev.y, ev.r * 2.2, 0.4, c[0] * 0.55 * z, c[1] * 0.55 * z, c[2] * 0.55 * z); f.shake(0.2); f.aberr = Math.max(f.aberr, 0.35);
        for (i = 0; i < 26 * f.lite; i++) { a = rnd() * TAU; d = rr(20, ev.r); lift(f, f.add(K.PIXEL, ev.x + Math.cos(a) * d, ev.y + Math.sin(a) * d, 0, 0, rr(0.35, 0.8), rr(4, 9), 1, c[0], c[1], c[2], 1, 1.4), rr(50, 170)).w = 0; }
        break;
      case 'fieldEnd': if (ev.kind !== 'burn') { c = COL[ev.kind === 'storm' ? 'evo_arc_storm' : 'weapon_emp_cannon']; f.ring(ev.x, ev.y, ev.r, ev.r * 0.6, 0.3, 5, c[0], c[1], c[2], 0.6); } break;
      case 'shieldBreak': // 육각 막이 조각나 흩어진다
        n = this.armHits = (this.armHits || 0) + 1; L.push({ k: 'hex', x: ev.x, y: ev.y, r: ev.r * 1.5, t: 0, d: 0.35, s: rnd() * TAU }); if (n < 8) { f.sparks(ev.x, ev.y, 0, Math.PI, 12, 200, 600, 0.8, 2.2, 3.1, 0.34); f.flare(ev.x, ev.y, 80, 0.12, 0.8, 2.2, 3.1, 0.6, 0.7); } break;
      case 'armUp': case 'evolve': o = this; f.later(0.05, function () { // 새로 단 무기 자리에서 제 색으로 솟는다
          var t = o.armOf(ev.id), c = COL[ev.id] || [1, 2, 3], big = ev.t === 'evolve', i, g = f.ring(t.x, t.y, 12, big ? 420 : 120, big ? 0.7 : 0.4, big ? 24 : 10, c[0], c[1], c[2], 1); g.nz = 3; if (big) g.sh = 1.2;
          f.flare(t.x, t.y, big ? 260 : 100, big ? 0.3 : 0.18, c[0], c[1], c[2], 0.9, 1); f.sparks(t.x, t.y, 0, Math.PI, big ? 50 : 18, 160, big ? 900 : 480, c[0], c[1], c[2], big ? 0.7 : 0.4); f.light(t.x, t.y, big ? 700 : 260, 0.5, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6);
          if (big) { for (i = 0; i < 2; i++) (function (q, n) { f.later(0.12 + 0.1 * n, function () { f.ring(t.x, t.y, 260, 24, 0.35, 12, q[0], q[1], q[2], 0.9).nz = 2; }); })(COL[ev.from[i]] || c, i); f.zoomPunch(0.5); f.shake(0.35); f.screenFlash(c[0] / 3, c[1] / 3, c[2] / 3, 0.2); }
        }); break;
    }
    if (L.length > 120) L.splice(0, L.length - 120);
  };

  // 꺾이는 번개. w: 굵기, br: 가지를 칠 확률
  V.bolt = function (x, y, x2, y2, c, a, w, br) {
    var R = this.R, dx = x2 - x, dy = y2 - y, d = Math.sqrt(dx * dx + dy * dy) || 1, n = Math.max(2, Math.min(12, Math.round(d / 24))), px = x, py = y, i, q, o, nx, ny, bx, by; br = br || 0;
    for (i = 1; i <= n; i++) {
      q = i / n; o = i === n ? 0 : (rnd() - 0.5) * Math.min(38, d * 0.24); nx = x + dx * q - dy / d * o; ny = y + dy * q + dx / d * o;
      R.line(2, px, py, nx, ny, w * 2.6, c[0] * 0.2, c[1] * 0.2, c[2] * 0.25, a * 0.5); R.line(2, px, py, nx, ny, w * 0.8, c[0], c[1], c[2], a); R.line(2, px, py, nx, ny, w * 0.3, 3, 3, 3.4, a);
      if (rnd() < br) { bx = nx + rr(-46, 46); by = ny + rr(-46, 46); R.line(2, nx, ny, bx, by, w * 0.35, c[0], c[1], c[2], a * 0.9); R.line(2, bx, by, bx + rr(-26, 26), by + rr(-26, 26), w * 0.25, c[0], c[1], c[2], a * 0.8, 0); }
      px = nx; py = ny;
    }
  };

  // ───────── 장판: 적 아래에 깐다 ─────────
  V.armGround = function (sim, k, t) {
    var R = this.R, fx = this.fx, l = sim.fields || [], i, f, c, q, a, j, s, x, y, m, h, dt;
    this.armSim = sim; this.armDt = dt = Math.max(0, Math.min(0.05, t - (this.armT === undefined ? t : this.armT))); this.armT = t; this.armHits = 0; fx.armN = fx.killN = 0; fx.kills.length = 0;
    for (i = 0; i < l.length; i++) {
      f = l[i]; q = Math.max(0, Math.min(1, (f.dur - f.t) / 0.4, f.t / 0.1)); c = COL[f.kind === 'emp' ? 'weapon_emp_cannon' : f.kind === 'storm' ? 'evo_arc_storm' : 'evo_plasma_swarm'];
      if (f.kind === 'burn') { // 분홍 불길: 바닥이 달아오르고 불꽃이 핀다
        R.scorch(f.x, f.y, f.r * 1.25, (f.n * 0.37) % 1, 0.9 * q, 3, 0.9, 1.1, 0.8 * q); R.glow(0, f.x, f.y, f.r * 1.1, c[0] * 0.16, c[1] * 0.12, c[2] * 0.14, 0.7 * q); if (i < 8) R.light(f.x, f.y, f.r * 1.8, 0.6 * q, 0.2 * q, 0.3 * q);
        for (f._e = (f._e || 0) + dt * 26 * fx.lite / Math.max(1, l.length / 4); f._e > 1; f._e--) { a = rnd() * TAU; s = f.r * 0.85 * Math.sqrt(rnd()); lift(fx, fx.add(K.PUFF, f.x + Math.cos(a) * s, f.y + Math.sin(a) * s, rr(-10, 10), rr(-10, 10), rr(0.3, 0.55), rr(9, 15), rr(18, 26), 2.8, 0.75, 1.2, 0.7 * q, 1), 32); if (rnd() < 0.3) lift(fx, fx.add(K.EMBER, f.x + Math.cos(a) * s, f.y + Math.sin(a) * s, rr(-20, 20), rr(-20, 20), rr(0.4, 0.8), 6, 1, 3, 0.9, 1.2, 0.9, 1), 90); }
        continue;
      }
      R.disc(0, f.x, f.y, f.r, c[0] * 0.05, c[1] * 0.06, c[2] * 0.06, 0.5 * q); R.light(f.x, f.y, f.r * 1.7, c[0] * 0.22 * q, c[1] * 0.22 * q, c[2] * 0.22 * q);
      if (f.kind === 'emp') { // 육각 격자 위로 물결이 퍼지고, 끌어모을 때는 안으로 든다
        h = 36; m = Math.ceil(f.r / (h * 1.5)); for (j = -m; j <= m; j++) for (s = -m - 1; s <= m + 1; s++) { x = j * h * 1.5; y = (s + (j & 1) * 0.5) * h * 1.732; a = Math.hypot(x, y); if (a > f.r - h * 0.5) continue; a = 0.5 + 0.5 * Math.sin(a * 0.045 + t * (f.pull ? 9 : -9)); R.poly(0, f.x + x, f.y + y, 0, h * 0.94, 6, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5, (0.10 + 0.5 * a * a) * q, 0.93); }
        R.ring(2, f.x, f.y, f.r, f.t < A.emp.grow ? 10 : 4, c[0], c[1], c[2], 0.95 * q); R.ring(2, f.x, f.y, f.r * 0.94, 1.6, c[0], c[1], c[2], 0.5 * q);
        for (j = 0; j < 8; j++) { a = j * TAU / 8 + t * 0.5; R.quad(2, f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r, a, 16, 7, c[0], c[1], c[2], 0.9 * q); }
        for (j = 0; j < 3; j++) { a = rnd() * TAU; s = a + rr(0.25, 0.6); this.bolt(f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r, f.x + Math.cos(s) * f.r, f.y + Math.sin(s) * f.r, c, 0.32 * q, 3); }
        if (f.pull) for (j = 0; j < 10; j++) { a = j * 0.63 + f.n; s = 1 - (t * 1.3 + j * 0.37) % 1; x = Math.cos(a); y = Math.sin(a); R.line(2, f.x + x * f.r * s, f.y + y * f.r * s, f.x + x * f.r * (s + 0.16), f.y + y * f.r * (s + 0.16), 3, c[0], c[1], c[2], 0.7 * q * (1 - s), 0); }
      } else { // 번개 구름: 어두운 보라 구름이 돌고 속이 번쩍인다
        for (j = 0; j < 9; j++) { a = j * 2.4 + t * (0.7 + (j % 3) * 0.25); s = f.r * (0.2 + 0.62 * ((j * 0.37) % 1)); R.puff(1, f.x + Math.cos(a) * s, f.y + Math.sin(a) * s, f.r * 0.5, 0.35 + 0.1 * Math.sin(t * 2 + j), (j * 0.17) % 1, 0.7, 0.4, 1.2, 0.6 * q, 0.1, 0.16, 0.09, 0.30); }
        for (j = 0; j < 3; j++) { a = t * 2.6 + j * TAU / 3; for (s = 0; s < 5; s++) R.ring(2, f.x, f.y, f.r * (0.98 - s * 0.13), 4 - s * 0.5, c[0], c[1], c[2], (0.75 - s * 0.12) * q, a - s * 0.42, a - s * 0.42 + 0.7); }
        a = rnd() * TAU; s = rnd() * TAU; this.bolt(f.x + Math.cos(a) * f.r * 0.7, f.y + Math.sin(a) * f.r * 0.7, f.x + Math.cos(s) * f.r * 0.6, f.y + Math.sin(s) * f.r * 0.6, c, 0.26 * q, 3, 0.2);
      }
    }
  };

  // ───────── 무기 몸과 이어지는 광선·냉기 ─────────
  V.foeAt = function (sim, id, k) { for (var j = 0, e; j < sim.enemies.length; j++) if ((e = sim.enemies[j]).id === id) return { e: e, x: lerp(e.b.px, e.b.x, k), y: lerp(e.b.py, e.b.y, k) }; return null; };
  V.laser = function (x, y, p, o, t, dt) {
    var R = this.R, fx = this.fx, h = o.heat, evo = o.id === 'evo_arc_laser', c = evo ? [3, 0.7 + h * 0.7, 2.0] : [3, 0.35 + 1.3 * h, 0.22 + 0.5 * h * h], w = 5 + 10 * h, dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx), r = p.e.b.r, ex = p.x - dx / d * r * 0.5, ey = p.y - dy / d * r * 0.5, i, s, q, n;
    R.beam(2, x, y, ex, ey, w * 2.1, t * 3, c[0] * 0.55, c[1] * 0.55, c[2] * 0.55, 0.7); R.line(2, x, y, ex, ey, w, c[0], c[1], c[2], 0.95); R.line(2, x, y, ex, ey, w * 0.36, 3, 2.4 + h, 2.2 + h, 1);
    for (i = 0; i < 6; i++) { q = (i / 6 + t * 2.4) % 1; R.glow(2, x + (ex - x) * q, y + (ey - y) * q, w * 1.5, c[0], c[1], c[2], 0.35); } // 흘러가는 빛 알갱이
    if (evo) for (i = 0; i < 2; i++) { n = Math.max(3, Math.round(d / 34)); q = x; s = y; for (var j = 1; j <= n; j++) { var v = j === n ? 0 : Math.sin(j * 1.9 + t * 30 + i * Math.PI) * 17 + rr(-6, 6), nx = x + (ex - x) * j / n - dy / d * v, ny = y + (ey - y) * j / n + dx / d * v; R.line(2, q, s, nx, ny, 3, 2, 1.2, 3.4, 0.9); q = nx; s = ny; } }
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
    var R = this.R, fx = this.fx, dt = this.armDt || 0, l = sim.arms || [], i, o, id, sh, w, fire, rec, c, a, q, j, x, y, ca, sa, p, s, n, d, evo;
    for (i = 0; i < l.length; i++) {
      o = l[i]; id = o.def.sheet || o.id; sh = this.at.sheet(id); if (!sh) continue; c = COL[o.id]; ca = Math.cos(o.a); sa = Math.sin(o.a);
      w = 24 / sh.meta.radius; fire = o.fireT < this.at.animLen(id, 'fire'); rec = !o.on && o.fireT < 0.2 ? (1 - o.fireT / 0.2) * (/rail/.test(o.id) ? 18 : /plasma_sh/.test(o.id) ? 14 : 7) : 0;
      R.glow(0, o.x, o.y + 5, 34, 0, 0, 0, 0.5);
      if (o.def.kind === 'evo') for (j = 0; j < 3; j++) { a = t * 1.6 + j * TAU / 3; R.ring(2, o.x, o.y, 31, 2.6, c[0], c[1], c[2], 0.9, a, a + 1.2); }
      else for (j = 1; j < o.lv; j++) R.glow(2, o.x - ca * 18 + sa * (j * 12 - 18), o.y - sa * 18 - ca * (j * 12 - 18), 6, c[0], c[1], c[2], 0.9);
      R.sprite(1, this.at.frame(id, fire ? 'fire' : 'idle', fire ? o.fireT : t), o.x - ca * rec, o.y - sa * rec, o.a, w, w, 1.1, 1.1, 1.1, 1, 0, 1, 1, 1, 7);
      x = o.x + ca * 30; y = o.y + sa * 30;
      if (o.charge > 0) { // 레일건: 조준선이 가늘게 뜨고 빛이 포구로 모인다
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
    l = sim.missiles || []; sh = this.at.sheet('homing_missile_shot'); s = this.locks || (this.locks = {}); for (i in s) s[i] = 0;
    for (i = 0; i < l.length; i++) {
      o = l[i]; evo = o.mode === 'swarm' || o.id === 'evo_plasma_swarm'; x = lerp(o.px, o.x, k); y = lerp(o.py, o.y, k); c = COL[evo ? 'evo_plasma_swarm' : 'weapon_homing_missile']; w = (o.kid ? 9 : 15) / (sh ? sh.meta.radius : 0.28); ca = Math.cos(o.a); sa = Math.sin(o.a); if (!o.kid) s[o.tid] = evo ? 2 : 1;
      if (o._x === undefined) { o._x = x; o._y = y; o._s = rnd() * 9; }
      for (d = Math.hypot(x - o._x, y - o._y), n = 0; d > 17 && n < 5; d -= 17, n++) { // 지나온 길에 연기(군집은 분홍 방울)를 남긴다
        o._x += (x - o._x) * 17 / d; o._y += (y - o._y) * 17 / d; if (fx.lite < 0.6 && n % 2) continue;
        if (evo) { q = Math.sin(o._s + t * 22) * 9; fx.add(K.GLOW, o._x - sa * q, o._y + ca * q, 0, 0, 0.42, 9, 3, 2.8, 0.7, 2.0, 0.8, 0); }
        else mist(fx, o._x - ca * 14, o._y - sa * 14, rr(-10, 10), rr(-10, 10), o.kid ? 0.4 : 0.75, o.kid ? 4 : 6, o.kid ? 11 : 20, [0.62, 0.60, 0.62], 0.5);
      }
      R.jet(2, x - ca * 11, y - sa * 11, o.a + Math.PI, (o.kid ? 30 : 58) * rr(0.85, 1.15), o.kid ? 7 : 12, t * 4 + i, 0.15, c[0], c[1], c[2], 1); if (i < 16) R.light(x, y, 110, c[0] * 0.22, c[1] * 0.22, c[2] * 0.22);
      if (evo) R.glow(2, x, y, 17, 2.6, 0.7, 2.0, 0.5);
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
    this.armTrails(t, dt);
  };
  V.armTrails = function (t, dt) {
    var R = this.R, l = this.armFx || (this.armFx = []), i, j, o, c, q, a, g, dx, dy, d, n, x, y, px, py, qx, qy, m;
    for (i = 0; i < l.length; i++) {
      o = l[i]; o.t += dt; q = 1 - o.t / o.d; if (q <= 0 || o.t < 0) continue; c = o.c;
      if (o.k === 'rail') { // 곧은 빛줄기가 가늘어지고, 둘레의 두 가닥 나선이 벌어지며 사라진다
        g = Math.max(0, 1 - o.t / 0.2); dx = o.x2 - o.x; dy = o.y2 - o.y; d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
        if (g > 0) { R.beam(2, o.x, o.y, o.x2, o.y2, (o.w * 0.7 + 7) * g, o.s + o.t * 5, c[0] * 0.28, c[1] * 0.28, c[2] * 0.28, 0.8 * g); R.line(2, o.x, o.y, o.x2, o.y2, (o.w * 0.4 + 3) * g, 1.3, 1.6, 2.1, 1); }
        R.line(2, o.x, o.y, o.x2, o.y2, 2, c[0], c[1], c[2], 0.7 * q); m = (o.w * 0.5 + 5) + (1 - q) * 30; n = Math.min(130, Math.round(d / 14 * this.fx.lite));
        for (j = 0; j < 2; j++) { px = o.x; py = o.y; qx = 0; for (a = 1; a <= n; a++) { qy = Math.sin(d * a / n * 0.045 + j * Math.PI + o.s) * m; x = o.x + dx * d * a / n - dy * qy; y = o.y + dy * d * a / n + dx * qy; R.line(2, px, py, x, y, 3, c[0], c[1], c[2], 0.95 * q); px = x; py = y; } }
      } else if (o.k === 'spike') { g = Math.min(1, o.t / 0.06); x = o.x + Math.cos(o.a) * o.l * g; y = o.y + Math.sin(o.a) * o.l * g; R.line(2, o.x, o.y, x, y, 9 * Math.min(1, q * 2), 0.7, 1.7, 2.4, 0.8 * Math.min(1, q * 2), 0.2); R.line(2, o.x, o.y, x, y, 2.4, 2.6, 3, 3.2, Math.min(1, q * 2), 0.4); } // 줄을 따라 솟은 얼음 가시
      else if (o.k === 'zap') for (j = 1; j < o.pts.length / 2; j++) { a = o.t - (j - 1) * o.step; if (a < 0) break; g = Math.max(0, 1 - a / (o.d - o.step * o.pts.length / 2)); if (g > 0) this.bolt(o.pts[j * 2 - 2], o.pts[j * 2 - 1], o.pts[j * 2], o.pts[j * 2 + 1], c, Math.min(1, g * 1.5), o.w * (0.45 + 0.55 * g), o.step ? 0.3 : 0.12); }
      else if (o.k === 'wave') { a = o.r * (0.2 + 0.8 * (1 - q * q)); for (j = 0; j < 3; j++) R.ring(2, o.x, o.y, a * (1 - j * 0.16), (15 - j * 4) * q, c[0], c[1], c[2], (0.85 - j * 0.25) * q, o.a - o.arc, o.a + o.arc, o.s); }
      else if (o.k === 'crack') { a = o.r * (1 - q * q); R.poly(2, o.x, o.y, o.s, a, 6, 1.2, 2.4, 3.1, 0.8 * q, 0.9); for (j = 0; j < 9; j++) { g = o.s + j * 0.7 + (j % 2) * 0.2; R.line(2, o.x + Math.cos(g) * a * 0.45, o.y + Math.sin(g) * a * 0.45, o.x + Math.cos(g) * a, o.y + Math.sin(g) * a, 6 * q, 1.4, 2.6, 3.3, q, 0.1); } }
      else if (o.k === 'hex') for (j = 0; j < 6; j++) { g = o.s + j * TAU / 6; a = o.r * (0.6 + 1.1 * (1 - q * q)); R.poly(2, o.x + Math.cos(g) * a, o.y + Math.sin(g) * a, g + o.t * 6, o.r * 0.42 * q, 6, 0.6, 2.0, 3.0, q, 0.7); }
    }
    this.armFx = l.filter(function (o) { return o.t < o.d; });
  };

  // ───────── 적의 상태: 얼음 껍질, 서리, 육각 보호막, 교란 ─────────
  V.status = function (e, x, y, t) {
    var R = this.R, r = e.b.r, j, a, f, s;
    if (e.frozen > 0) {
      f = e.frozen < 0.3 ? 1 + 0.06 * Math.sin(t * 70) : 1; R.poly(1, x, y, e.seed, r * 1.3 * f, 6, 0.30, 0.62, 0.86, 0.34); R.poly(1, x, y, e.seed, r * 1.34 * f, 6, 0.62, 0.95, 1.1, 0.95, 0.86); // 빛나지 않는 얼음이라 떼로 얼어도 하얗게 뭉치지 않는다
      for (j = 0; j < 5; j++) { a = e.seed + j * TAU / 5; s = 1.45 + 0.3 * ((j * 0.37 + e.seed) % 1); R.line(1, x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, x + Math.cos(a) * r * s, y + Math.sin(a) * r * s, r * 0.24, 0.75, 1.0, 1.12, 1, 0.3); } R.flake(2, x, y, r * 0.6, e.seed, 0.7, 1.2, 1.5, 0.55);
    } else if (e.chill > 20) { f = Math.min(1, e.chill / 80); R.glow(2, x, y, r * 1.35, 0.12, 0.42, 0.7, 0.45 * f); R.ring(2, x, y, r * 1.2, 2, 0.8, 1.8, 2.5, 0.7 * f, e.seed, e.seed + TAU * f); }
    if (e.shield > 0) { f = Math.min(1, e.shield / (e.maxHp * PG.ELITE.shield.shield)); R.poly(2, x, y, t * 0.5, r * 1.6, 6, 0.05, 0.2, 0.32, 0.35); R.poly(2, x, y, t * 0.5, r * 1.6, 6, 0.5, 1.7, 2.8, 0.6, 0.92); R.ring(2, x, y, r * 1.7, 5, 0.9, 2.4, 3.2, 1, -Math.PI / 2, -Math.PI / 2 + TAU * f); }
    if (e.jam > 0) { a = Math.floor(t * 12) * 1.7 + e.seed; for (j = 0; j < 3; j++) { s = a + j * 2.1; R.quad(2, x + Math.cos(s) * r * 0.9, y + Math.sin(s) * r * 0.9, 0, r * 0.5, 3.2, 0.4, 2.6, 1.9, 0.85); } }
  };
})(globalThis.PG = globalThis.PG || {});
