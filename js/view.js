/* 패킷 가드 — 장면 그리기. sim 상태를 읽어 렌더러에 넘긴다. 규칙은 바꾸지 않는다. */
(function (PG) {
  'use strict';
  var NEAR = 330; // 코어에서 이 거리 안이면 '코어 근처'
  var TAU = Math.PI * 2, C = PG.COL;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function targetLabel(R, text, x, y) {
    var c = PG.C, corners = [[-c.WALL_X,-c.WALL_Y],[-c.WALL_X,c.WALL_Y],[c.WALL_X,-c.WALL_Y],[c.WALL_X,c.WALL_Y]].map(function (p) { return R.toScreen(p[0], p[1]); });
    var xs = corners.map(function (p) { return p.x; }), ys = corners.map(function (p) { return p.y; }), p = R.toScreen(x, y), scale = R.viewScale() * R._cam.zoom, half = R.textWidth(text, 52) * scale / 2 + 6;
    var left = Math.max(0, Math.min.apply(null, xs)) + half, right = Math.min(R._css.w, Math.max.apply(null, xs)) - half;
    var top = Math.max(0, Math.min.apply(null, ys)) + 16, bottom = Math.min(R._css.h, Math.max.apply(null, ys)) - 8;
    var pos = R.toWorld(clamp(p.x, left, Math.max(left, right)), clamp(p.y - Math.max(22, 100 * scale), top, Math.max(top, bottom)));
    R.text(3, text, pos.x, pos.y, 52, -R._cam.rot, 2, 3, 2, 1, 0.5, 1);
  }

  function View(R, atlas, fx) { this.R = R; this.B = 1; this.at = atlas; this.fx = fx; fx.R = R; this.crowd = 0; this.near = []; this.mark = 0; this.shieldA = 0; this.coolA = 0; this.slowA = 0; this.heatA = 0; this.t = 0; }

  View.prototype.size = function (sheet, r) { return r * 2 / (sheet.meta.radius * 2); };

  // k: 보간 비율(직전 step → 지금 step), gdt: 게임 시간, rdt: 실제 시간
  View.prototype.draw = function (sim, k, gdt, rdt) {
    var R = this.R, fx = this.fx, i;
    this.t += gdt; var t = this.t; this.ux = -Math.sin(R.rot); this.uy = -Math.cos(R.rot); // 화면 위쪽이 월드에서 어느 방향인지(세로 화면은 전장을 돌려 그린다)
    this.B = R.body || 1; this.bossSim = sim; // 휴대폰에서 그림만 키우고 맞는 판정은 그대로 둔다
    R.begin(fx.cam, t); R.keyLights(fx.flashes);
    var st = fx.stage; if (st && !this.look) this.look = {};
    if (st) st.look(this.look);
    if (PG.Ground) { if (!R.ground) R.ground = new PG.Ground(R); fx.ground = R.ground; R.ground.sync(this.look, sim); } // 바닥 흔적
    R.background({ danger: fx.danger, dangerPulse: fx.flashMode === 'off' ? 0 : fx.flashMode === 'low' ? .06 : .2, pulse: fx.pulse * fx.fl.big, pulseCol: fx.pulseCol, wave: sim.wave, cold: fx.cold, look: st ? this.look : null, soon: st ? st.soon(sim) : null });
    if (st) st.beacons(R, t, this.look.alert * (st.mode === 2 ? 1 - this.look.t : 1) * this.look.power, fx.calm);
    if (st) st.lamps(R, t, (1 - this.look.alert) * this.look.power, fx.calm);
    fx.drawFloor(R);
    this.zones(sim, t, rdt);
    this.bossGround(sim, k);
    // 붐빌수록 파편·입자·방패를 흐리게 해 적이 먼저 보이게 한다
    this.crowd += (clamp((sim.enemies.length - 18) / 22, 0, 1) - this.crowd) * Math.min(1, rdt * 4); fx.dim = 1 - 0.55 * this.crowd;
    this.debris(sim, k);
    this.joints(sim, k);
    for (i = 0; i < fx.corpses.length; i++) this.corpse(fx.corpses[i]);
    var l = sim.enemies, boss = null;
    this.keep(sim, k); fx.drawUnder(R); // 불길·연기·잔상은 적 아래에 깐다
    // 큰 적이 아래, 작은 적이 위
    for (i = 0; i < l.length; i++) { if (PG.isBoss(l[i].type)) { boss = l[i]; continue; } if (l[i].def.mass >= 8) this.enemy(l[i], k, t); }
    this.zero = !!(sim.has && sim.has.zero_day);
    if (this.armGround) this.armGround(sim, k, t);
    if (this.foeGround) this.foeGround(sim, k, t);
    if (boss && boss.atk === 'dash') this.lane(boss, k, t);
    if (boss) this.boss(boss, k, t);
    var near = this.near; near.length = 0; // 코어에 다가온 적은 맨 위에 밝은 테두리로 그린다
    for (i = 0; i < l.length; i++) if (!PG.isBoss(l[i].type) && l[i].def.mass < 8) { if (this.crowd > 0.05 && sim.state === 'fight' && l[i].b.x * l[i].b.x + l[i].b.y * l[i].b.y < NEAR * NEAR) near.push(l[i]); else this.enemy(l[i], k, t); }
    if (sim.state !== 'lost') this.core(sim, k, t, rdt);
    if (this.arms && sim.state !== 'lost') this.arms(sim, k, t, rdt); // js/weapon-view.js
    this.shots(sim, k);
    fx.draw(R); this.over(sim, k);
    for (i = 0; i < near.length; i++) this.enemy(near[i], k, t, this.crowd);
    if (sim.state !== 'lost') this.barriers(sim, t, rdt);
    if (sim.state === 'fight' && !(sim.outroT > 0) && !this.quiet) this.warnSide(sim, t, rdt);
    if (fx.warnT > 0 && sim.boss) this.alarm(sim.boss, k, t, fx.warnT);
    this.bars(sim, k);
    fx.drawTop(R);
    if (this.mark) this.pointer(sim, k, t);
    this.post(sim, t);
    R.end();
  };

  // 적·적의 탄·코어의 자리를 엔진에 알린다. 그 위에 겹치는 빛은 옅게 그려져 무엇이 있는지 바로 보인다
  View.prototype.keep = function (sim, k) {
    var fx = this.fx, l = sim.enemies, i, b, p; fx.clearGuard(); if (sim.state !== 'lost') fx.protect(0, 0, sim.core.r, 0.5);
    for (i = 0; i < l.length; i++) { b = l[i].b; if (!l[i].dead) fx.protect(b.x, b.y, b.r, 0.8); }
    l = sim.world.shots; for (i = 0; l && i < l.length; i++) { p = l[i]; if (p.alive && p.ud && p.ud.side === 'foe') fx.protect(p.x, p.y, p.r, 1); }
  };

  // 큰 빛에 묻힌 적과 적의 탄을 어두운 테와 함께 빛 위에 한 번 더 그린다. 묻힌 만큼만 진하게
  View.prototype.over = function (sim, k) {
    var R = this.R, fx = this.fx, l = sim.enemies, i, e, v, c, p, x, y; if (!fx.cn) return;
    for (i = 0; i < l.length; i++) {
      e = l[i]; v = e.dead || PG.isBoss(e.type) ? null : fx.vis(e); if (!v || !v.of) continue; c = (fx.cover(v.ox, v.oy) - 0.1) * 1.7; if (c <= 0) continue; if (c > 0.95) c = 0.95;
      R.glow(3, v.ox, v.oy, e.b.r * this.B * 1.9, 0.01, 0.014, 0.03, c * 0.8); R.sprite(3, v.of, v.ox, v.oy, v.oq, v.ow, v.oh, 1.1, 1.1, 1.15, c);
    }
    l = sim.world.shots;
    for (i = 0; l && i < l.length; i++) { p = l[i]; if (!p.alive || !p.ud || p.ud.side !== 'foe') continue; x = lerp(p.px, p.x, k); y = lerp(p.py, p.y, k); c = fx.cover(x, y) * 1.5; if (c < 0.15) continue; if (c > 1) c = 1; R.disc(3, x, y, p.r * this.B + 4, 0.02, 0.01, 0.03, c * 0.85); R.disc(3, x, y, p.r * this.B, 2.2, 0.35, 0.3, c); }
  };

  View.prototype.zones = function (sim, t, rdt) {
    var R = this.R, i, a, r;
    this.slowA += ((sim.slowR > 0 ? 1 : 0) - this.slowA) * Math.min(1, rdt * 3);
    if (this.slowA > 0.01) {
      r = sim.slowR || PG.CARD_NUM.slow.r; a = this.slowA;
      R.disc(0, 0, 0, r, 0.09, 0.12, 0.15, 0.30 * a);
      R.ring(0, 0, 0, r - 7, 14, 0.16, 0.19, 0.21, 0.75 * a);
      for (i = 0; i < 24; i++) { var q = i / 24 * TAU + t * 0.08; R.ring(0, 0, 0, r - 7, 8, 0.52, 0.60, 0.64, 0.8 * a, q, q + 0.13); }
      // 안쪽으로 천천히 잠기는 격리 물결
      for (i = 0; i < 3; i++) { var f = (t * 0.22 + i / 3) % 1; R.ring(0, 0, 0, r * (1 - f * 0.72), 22, 0.34, 0.42, 0.48, 0.13 * a * Math.sin(f * Math.PI)); }
      R.light(0, 0, r * 1.2, 0.05 * a, 0.08 * a, 0.12 * a);
    }
    var cool = sim.oc && sim.oc.cooling && sim.oc.cooling.on > 0 ? 1 : 0;
    this.coolA += (cool - this.coolA) * Math.min(1, rdt * 4);
    if (this.coolA > 0.02) R.light(0, 0, 1300 * PG.StageBg.K, 0.10 * this.coolA, 0.26 * this.coolA, 0.42 * this.coolA);
  };

  View.prototype.bossGround = function (sim, k) {
    var e = sim.boss, R = this.R, i, q, f, x, y;
    if (!e || e.dead || !(e.wind > 0)) return;
    if (e.type === 'stuxnet_boss') {
      q = sim._byId(e.controller); if (!q || q.dead) return;
      x = lerp(e.b.px, e.b.x, k); y = lerp(e.b.py, e.b.y, k);
      R.line(0, x, y, lerp(q.b.px, q.b.x, k), lerp(q.b.py, q.b.y, k), 6, 2.3, 0.8, 0.2, 0.8);
      R.ring(0, q.b.x, q.b.y, q.b.r * (1.6 + e.wind * 0.2), 5, 2.5, 0.9, 0.2, 0.85);
      return;
    }
    if (e.type !== 'chernobyl_boss') return;
    f = clamp(1 - e.wind / (e.attacks ? Math.max(3, 5 - e.phase * 0.5) : 12), 0, 1);
    R.disc(0, 0, 0, 500, 0.8, 0.18, 0.02, 0.08 + f * 0.14);
    R.ring(0, 0, 0, 500, 7, 2.5, 0.8, 0.12, 0.65);
    R.ring(0, 0, 0, 500 * f, 8, 2.5, 0.8, 0.12, 0.55);
    x = lerp(e.b.px, e.b.x, k); y = lerp(e.b.py, e.b.y, k);
    for (i = 0; i < (e.chips || []).length; i++) {
      q = sim._byId(e.chips[i]); if (!q || q.dead) continue;
      R.line(0, x, y, lerp(q.b.px, q.b.x, k), lerp(q.b.py, q.b.y, k), 5, 2.4, 1, 0.2, 0.7);
    }
  };

  View.prototype.debris = function (sim, k) {
    var d = sim.world.debris, R = this.R, ux = this.ux, uy = this.uy; if (!d || !d.items) return;
    for (var i = 0; i < d.items.length; i++) {
      var o = d.items[i]; if (!o.alive) continue;
      var x = lerp(o.px, o.x, k), y = lerp(o.py, o.y, k), z = lerp(o.pz, o.z, k), f = clamp(o.life / 0.8, 0, 1) * this.fx.dim, s = o.size * (1 + z * 0.0035), hot = o.r > 0.5 || o.b > 0.7;
      if (z > 2) R.glow(0, x + z * 0.12, y + z * 0.1, s * 0.9, 0, 0, 0, 0.35 * f);
      x += ux * z * 0.55; y += uy * z * 0.55;
      if (o.img) { // 그림 부품: 갓 떨어졌을 때 달아올라 있다가 식는다
        var age = (o.maxLife || 3) - o.life, he = clamp(1 - age / 0.7, 0, 1), sw = o.size * this.B * (1 + z * 0.0035);
        var cl = 0.5 + 0.6 * clamp(1.2 - age * 0.8, 0, 1); // 식은 부품은 어두워져 적과 헷갈리지 않는다
        var ir = 0.62 - 0.07 * he; R.sprite(1, o.img, x, y, o.a, sw, sw, cl, cl, cl, f, ir, 0.10 + 1.5 * he, 0.10 + 0.70 * he, 0.105 + 0.25 * he);
        if (he > 0) R.glow(2, x, y, o.size * o.rad * 1.5, o.col[0] * he, o.col[1] * he * 0.8, o.col[2] * he * 0.6, 0.32 * he);
        settle(this.fx.ground, o, x, y, z, sw); continue;
      }
      settle(this.fx.ground, o, x, y, z, s);
      if (hot) { var h = 0.35 + 1.5 * clamp(o.life / (o.maxLife || 3) - 0.35, 0, 1); R.quad(1, x, y, o.a, s * 1.25, s * 0.62, o.r * h, o.g * h, o.b * h, f, 0.1); }
      else if (o.kind === 0) R.poly(1, x, y, o.a, s * 0.72, 3, o.r, o.g, o.b, f);
      else { R.quad(1, x, y, o.a, s * 1.3, s * (o.kind === 1 ? 0.5 : 0.95), o.r, o.g, o.b, f, 0.12); R.quad(1, x + ux * s * 0.1, y + uy * s * 0.1, o.a, s * 0.8, s * 0.16, o.r + 0.18, o.g + 0.2, o.b + 0.24, f * 0.8); }
    }
  };

  // 멈춰 사라질 때가 된 잔해를 바닥에 굽는다(하나에 한 번). 같은 객체를 다시 쓰면 남은 수명이 늘어나므로 그것으로 새것인지 안다
  function settle(g, o, x, y, z, w) {
    if (o.life > 0.8) { o._bk = false; return; } if (!g || o._bk || z > 3) return; o._bk = true;
    if (o.img) g.scrap(o.img, x, y, o.a, w); else if (o.size > 5) g.bit(x, y, o.a, w * 1.1, w * (o.kind === 1 ? 0.45 : 0.75), 0.16 + 0.12 * ((o.a * 7.3) % 1 + 1) % 1);
  }

  View.prototype.joints = function (sim, k) {
    var js = sim.world.joints, R = this.R; if (!js) return;
    for (var i = 0; i < js.length; i++) {
      var j = js[i]; if (!j || !j.a || !j.b || j.dead) continue;
      var x1 = lerp(j.a.px, j.a.x, k), y1 = lerp(j.a.py, j.a.y, k), x2 = lerp(j.b.px, j.b.x, k), y2 = lerp(j.b.py, j.b.y, k), dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy) || 1, n = Math.max(2, Math.round(L / 17)), q = Math.atan2(dy, dx);
      R.line(2, x1, y1, x2, y2, 7, 0.9, 0.12, 0.5, 0.28);
      for (var m = 0; m < n; m++) { var f = (m + 0.5) / n; R.quad(1, x1 + dx * f, y1 + dy * f, q, 15, m % 2 ? 5 : 10, 0.42, 0.40, 0.50, 1, 0.45); if (!(m % 2)) R.quad(1, x1 + dx * f, y1 + dy * f, q, 8, 4, 0.08, 0.07, 0.12, 1, 0.45); }
    }
  };

  View.prototype.sheetOf = function (type) { var e = PG.ENEMIES[type], id = (e && e.sheet) || type; if (!this.at.sheet(id)) { if (type === 'love_real' || type === 'love_fake') return 'cipher'; if (/^(lovebug|chernobyl|stuxnet|wannacry|slammer|codered|conficker|mirai)_boss$/.test(type)) return 'ransom_boss'; } return id; };

  View.prototype.corpse = function (o) {
    var id = this.sheetOf(o.type), sh = this.at.sheet(id), f = o.t / o.d, split = !!this.fx.partSheet(o.type), w = this.B * o.r / sh.meta.radius * (1 + f * (split ? 0.12 : 0.35)), len = this.at.animLen(id, 'death');
    if (split) { // 부품 시트가 있으면 금 가는 앞 프레임만 보이고, 부품이 떨어지면 몸은 바로 사라진다
      if (o.done) return;
      f = o.t / o.at; var a = sh.meta.animations.death, n = a.frames.length, fr = sh.frames[a.frames[Math.min(n - 1, (f * n) | 0)]], jt = PG.isBoss(o.type) ? 5 : 1.5;
      this.R.sprite(1, fr, o.x + (Math.random() - 0.5) * jt, o.y + (Math.random() - 0.5) * jt, o.a, w, w, 1, 1, 1, 1, 0.3 + f * 0.7, 1.9, 1.5, 1.4); return;
    }
    this.R.sprite(1, this.at.frame(id, 'death', Math.min(len * 0.999, f * len)), o.x, o.y, o.a, w, w, 1, 1, 1, 1 - f * f, (1 - f) * 0.7, 1.5, 1.3, 1.3);
  };

  View.prototype.enemy = function (e, k, t, rim) {
    var R = this.R, b = e.b, br = b.r * this.B, id = this.sheetOf(e.type), sh = this.at.sheet(id), v = this.fx.vis(e);
    var x = lerp(b.px, b.x, k), y = lerp(b.py, b.y, k), w = br / sh.meta.radius, anim, at, rot = e.a || 0;
    w *= e.look || e.def.look || 1;
    if (e.type === 'love_real' || e.type === 'love_fake') w *= 1.4;
    if (e.type === 'love_fake' || e.type === 'stux_control') { x += Math.sin(t * 31 + e.seed) * 3; y += Math.cos(t * 27 + e.seed) * 3; }
    if (e.hitT < 0.12 && e.hitT >= 0) { anim = 'hit'; at = e.hitT; }
    else if ((e.type === 'crawler' || e.type === 'trojan' || e.type === 'cryptojacker' || e.type === 'logic_bomb' || e.type === 'mitm_phantom' || e.type === 'worm_hive') && e.atkT != null && e.atkT >= 0 && e.atkT < 0.5) { anim = 'attack'; at = e.atkT; }
    else if (e.type === 'cipher') { anim = e.hp < e.maxHp * 0.55 ? 'cracked' : 'idle'; at = t + v.seed; rot = lerp(b.pa, b.a, k); } // 절반쯤 깎이면 금 간 그림
    else { anim = 'move'; at = (t + v.seed) * (0.6 + 0.4 * (e.slow == null ? 1 : e.slow)); }
    if (!sh.meta.animations[anim]) anim = sh.meta.animations.idle ? 'idle' : Object.keys(sh.meta.animations)[0];
    // 기절하면 부딪힌 회전 그대로 돌고, 평소엔 뒤뚱거린다
    if (e.stun > 0) rot += Math.sin(t * 60 + v.seed) * 0.12; else if (e.type !== 'cipher') rot += Math.sin(t * 9 + v.seed * 7) * (e.type === 'ddos_tank' ? 0.015 : 0.07);
    // 맞은 방향으로 눌렸다가 되돌아온다. 분열 조각은 속도 방향으로 길쭉해진다
    var s = v.s, sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy), st = clamp((sp - 260) / 900, 0, 0.35), bornS = 0.55 + 0.45 * v.in, sx = (1 - s) * (1 + st) * bornS, sy = (1 + s) * (1 - st * 0.6) * bornS;
    var fl = v.fl * v.fl * this.fx.feel.hit, slow = 1 - (e.slow == null ? 1 : e.slow);
    var r = 1.25 - slow * 0.5, g = 1.25 - slow * 0.15, bl = 1.25 + slow * 0.35; // 바닥보다 밝게 띄운다
    var cr = e.type === 'spam_bot' && !(rim > 0) ? 1 - 0.3 * this.crowd : 1; r *= cr; g *= cr; bl *= cr; // 멀리서 떼로 올 때는 빛을 낮춰 탄과 경고를 살린다
    if (rim > 0) this.rim(this.at.frame(id, anim, at), x, y, rot, w * sx, w * sy, 2.6, 2.4, 0.75, 0.5, 0.95 * rim);
    if (e.elite === 'fast' && sp > 120 && !(t - v.im < 0.07)) { v.im = t; this.fx.image(this.at.frame(id, anim, at), x, y, rot, w * sx, w * sy, 0.26, 1.1, 0.32, 0.08, 0.38); }
    R.sprite(1, this.at.frame(id, anim, at), x, y, rot, w * sx, w * sy, r, g, bl, 1, fl * 0.85, v.fc ? 2.2 : 1.3, v.fc ? 1.7 : 1.9, v.fc ? 0.7 : 2.1, 4 + br * 0.42);
    v.of = this.at.frame(id, anim, at); v.ox = x; v.oy = y; v.oq = rot; v.ow = w * sx; v.oh = w * sy; // 빛에 묻히면 over가 다시 그린다
    var bx = x - Math.cos(rot) * br, by = y - Math.sin(rot) * br, fl2 = 0.7 + Math.random() * 0.5;
    if (e.type === 'spam_bot' && sp > 25) { var tl = Math.min(34, 8 + sp * 0.13) * fl2; R.line(2, bx, by, bx - Math.cos(rot) * tl, by - Math.sin(rot) * tl, 6, 2.4, 0.32, 0.12, 0.85 * cr * cr, 0); R.line(2, bx, by, bx - Math.cos(rot) * tl * 0.5, by - Math.sin(rot) * tl * 0.5, 2.6, 3.0, 1.7, 0.6, 0.9 * cr * cr, 0); } // 새 그림의 크림슨 불빛에 맞춘다. 밝기(휘도)는 앞의 분홍·초록·보라와 같다
    else if (e.type === 'ddos_tank') { for (var h = -1; h < 2; h += 2) R.glow(2, bx - Math.sin(rot) * h * br * 0.4, by + Math.cos(rot) * h * br * 0.4, 13 * fl2, 1.8, 0.6, 0.1, 0.5); }
    else if (e.type === 'bug_worm' || e.type === 'bug_mini' || e.type === 'lovebug_mini') R.glow(2, x, y, br * 1.15, 0.38, 0.50, 0.14, 0.22 + 0.12 * Math.sin(t * 9 + v.seed * 5));
    if (st > 0.05 && e.type !== 'cipher') R.line(2, x, y, x - b.vx * 0.07, y - b.vy * 0.07, br * 0.8, 0.45, 0.6, 0.35, 0.3 * st * 3, 0); // 튕겨 날아가는 자취
    if (e.type === 'ddos_tank') { R.light(x, y, 130, 0.35, 0.09, 0.03); if (this.zero) this.weak(x, y, br * 0.6, t); }
    if (e.type === 'crawler' && anim === 'attack') R.glow(2, x + Math.cos(rot) * br * 1.5, y + Math.sin(rot) * br * 1.5, 12 + e.atkT * 34, 0.75, 0.48, 0.82, 0.7);
    if (e.stun > 0) for (var i = 0; i < 2; i++) { var a = Math.random() * TAU, q = br * 1.1; R.line(2, x + Math.cos(a) * q, y + Math.sin(a) * q, x + Math.cos(a + 0.7) * q, y + Math.sin(a + 0.7) * q, 2.4, 0.9, 1.6, 3, 0.8); }
    if (slow > 0.4 && this.coolA > 0.1) { var fz = this.coolA; R.flake(2, x, y, br * 1.25, v.seed, 0.7, 1.5, 2.2, 0.55 * fz); R.glow(2, x, y, br * 1.5, 0.15, 0.45, 0.8, 0.35 * fz); } // 얼어붙은 적
    if (e.elite) this.elite(e, x, y, t);
    if (e.type === 'love_real' || e.type === 'love_fake') R.ring(2, x, y, br * 0.8, 6, e.type === 'love_fake' ? 3 : 0.3, e.type === 'love_fake' ? 0.3 : 2.5, 0.2, 1);
    if (e.type === 'love_fake') { R.line(3, x - br * 0.35, y - br * 0.45, x, y, 4, 3, 3, 3, 1); R.line(3, x, y, x - br * 0.2, y + br * 0.4, 4, 3, 3, 3, 1); }
    if (e.type === 'love_real') R.glow(2, x + br * 0.3, y - br * 0.3, 8 + 4 * Math.sin(t * 7), 2.5, 2.5, 1, 0.9);
    if (e.type === 'love_real' || e.type === 'love_fake') {
      var mx = x + (e.type === 'love_fake' ? -1 : 1) * br * 1.6, my = y - br * 1.8, mr = br * 0.62;
      R.disc(3, mx, my, mr, 0.02, 0.02, 0.03, 0.95);
      if (e.type === 'love_fake') {
        R.line(3, mx - mr * 0.55, my - mr * 0.55, mx + mr * 0.55, my + mr * 0.55, 5, 2.8, 2.8, 2.8, 1);
        R.line(3, mx + mr * 0.55, my - mr * 0.55, mx - mr * 0.55, my + mr * 0.55, 5, 2.8, 2.8, 2.8, 1);
      } else R.ring(3, mx, my, mr * 0.55, 5, 2.8, 2.8, 2.8, 1);
    }
    if (e.type === 'chernobyl_chip') R.ring(2, x, y, br * 1.2, 5, 3, 1.2, 0.1, 1);
    if (e.type === 'stux_control') R.ring(2, x, y, br * 1.2, 5, 0.5, 2, 3, 1);
    if (e.type === 'wannacry_key' || e.type === 'wannacry_block') {
      var upright = -R._cam.rot, uc = Math.cos(upright), us = Math.sin(upright), key = e.type === 'wannacry_key', size = br * (key ? 1.65 : 2.05);
      function markLine(ax, ay, bx, by, width) { R.line(3, x + (ax * uc - ay * us) * size, y + (ax * us + ay * uc) * size, x + (bx * uc - by * us) * size, y + (bx * us + by * uc) * size, width, 3, 3, 3, 1); }
      R.poly(3, x, y, upright + (key ? 0 : Math.PI / 4), size, key ? 6 : 4, 2.8, 2.8, 3, 1);
      R.poly(3, x, y, upright + (key ? 0 : Math.PI / 4), size * 0.82, key ? 6 : 4, 0.12, 0.10, 0.18, 1);
      if (key) { R.ring(3, x + us * size * 0.22, y - uc * size * 0.22, size * 0.22, 4, 3, 3, 3, 1); markLine(0, 0, 0, 0.5, 4); markLine(0, 0.32, 0.2, 0.32, 4); }
      else { markLine(-0.34, -0.05, 0.34, -0.05, 4); markLine(-0.34, -0.05, -0.34, 0.42, 4); markLine(0.34, -0.05, 0.34, 0.42, 4); markLine(-0.34, 0.42, 0.34, 0.42, 4); R.ring(3, x - us * size * 0.05, y + uc * size * 0.05, size * 0.25, 4, 3, 3, 3, 1, Math.PI + upright, TAU + upright); }
    }
    if (e.type === 'conficker_replicator' || e.type === 'conficker_corpse') R.ring(2, x, y, br * 1.3, 5, 1, 3, 1, 1);
    if (e.type === 'mirai_device') R.ring(2, x, y, br * 1.3, 5, 0.5, 2, 3, 1);
    if (this.foeOver) this.foeOver(e, x, y, t);
    if (this.status) this.status(e, x, y, t);
    if (e.focus) this.reticle(x, y, br * 1.55, t);
  };

  // 보스 경보: 네 모서리 꺾쇠가 보스로 조여들고, 들어오는 벽을 따라 붉은 살이 흐른다
  View.prototype.alarm = function (e, k, t, left) {
    var R = this.R, x = lerp(e.b.px, e.b.x, k), y = lerp(e.b.py, e.b.y, k), p = clamp((3.2 - left) / 0.8, 0, 1), a = clamp(left / 0.5, 0, 1), q = 1 - Math.pow(1 - p, 3), d = e.b.r * 1.35 + (1 - q) * 420, L = 46, i, j, bl = 0.65 + 0.35 * Math.sin(t * 12), s = this.fx.warnS || 1;
    for (i = 0; i < 4; i++) { var sx = i % 2 ? 1 : -1, sy = i < 2 ? -1 : 1, cx = x + sx * d, cy = y + sy * d; R.line(2, cx, cy, cx - sx * L, cy, 6, 3, 0.45, 0.35, a * bl); R.line(2, cx, cy, cx, cy - sy * L, 6, 3, 0.45, 0.35, a * bl); }
    for (j = -4; j <= 4; j++) { var yy = j * PG.C.WALL_Y * 0.21, sh = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 9 - Math.abs(j) * 0.9), 3), wx = s * (PG.C.WALL_X - 34); R.line(2, wx, yy, wx - s * 26, yy - 24, 9, 2.8, 0.4, 0.25, a * sh); R.line(2, wx, yy, wx - s * 26, yy + 24, 9, 2.8, 0.4, 0.25, a * sh); }
  };

  // 정예 변종: 붉은 이중 고리와 뒤로 끌리는 불길로 보통 적과 구별한다
  View.prototype.elite = function (e, x, y, t) {
    var R = this.R, b = e.b, br = b.r * this.B, i, a, sh = this.at.sheet('elite_ring'), w, dim = 1 - 0.5 * this.crowd; if (sh) { w = br * 1.45 / sh.meta.radius; i = e.elite === 'fast'; R.sprite(2, this.at.frame('elite_ring', 'idle', t), x, y, t * (i ? 1.6 : 0.5), w, w, i ? 1.5 : 0.5, i ? 0.55 : 1.0, i ? 0.35 : 1.6, 0.9 * dim); } if (e.elite !== 'fast') return; for (i = 0; i < 3; i++) { a = t * 2.4 + i * TAU / 3; R.ring(2, x, y, br * 1.22, 4, 3, 0.5, 0.15, 0.95 * dim, a, a + 1.3); } // 붐비면 고리를 낮춰 서로 겹친 빛이 적과 숫자를 가리지 않게 한다
    R.line(2, x, y, x - b.vx * 0.42, y - b.vy * 0.42, br * 0.9, 1.6, 0.4, 0.08, 0.55 * dim, 0); R.light(x, y, 190, 0.9 * dim, 0.2 * dim, 0.06);
  };
  // 그림 모양 그대로의 밝은 테두리: 한 가지 색으로 칠한 그림을 네 방향으로 조금씩 밀어 밑에 깐다
  View.prototype.rim = function (f, x, y, rot, w, h, d, r, g, b, a) {
    for (var i = 0; i < 4; i++) { var q = i * TAU / 4 + TAU / 8; this.R.sprite(1, f, x + Math.cos(q) * d, y + Math.sin(q) * d, rot, w, h, 1, 1, 1, a, 1, r, g, b); }
  };
  // 첫 안내: 눌러 볼 적을 가리키는 화살표와 고리
  View.prototype.pointer = function (sim, k, t) {
    var R = this.R, ux = this.ux, uy = this.uy, l = sim.enemies, e = null, i;
    for (i = 0; i < l.length; i++) if (l[i].id === this.mark) e = l[i];
    if (!e) return;
    var x = lerp(e.b.px, e.b.x, k), y = lerp(e.b.py, e.b.y, k), p = 0.5 + 0.5 * Math.sin(t * 7), r = e.b.r * 1.7 + p * 5, q = r + 12 + p * 9, z = this.fx.textK;
    R.ring(3, x, y, r, 4 * z, 1, 0.95, 0.55, 1); R.ring(2, x, y, r, 3 * z, 1.6, 1.3, 0.4, 0.8);
    for (i = -1; i < 2; i += 2) R.line(3, x + ux * q, y + uy * q, x + ux * (q + 20 * z) - uy * 17 * z * i, y + uy * (q + 20 * z) + ux * 17 * z * i, 7 * z, 1, 0.95, 0.55, 1);
  };

  View.prototype.reticle = function (x, y, r, t) {
    for (var i = 0; i < 4; i++) { var a = t * 1.6 + i * TAU / 4; this.R.ring(2, x, y, r + Math.sin(t * 7) * 2, 3, 2.0, 1.3, 0.2, 0.95, a, a + 0.75); }
  };

  View.prototype.boss = function (e, k, t) {
    if (e.type === 'rootkit_boss') return this.rootkit(e, k, t); // js/foe-view.js
    var R = this.R, b = e.b, br = b.r * this.B, id = /^(lovebug|chernobyl|stuxnet|wannacry|slammer|codered|conficker|mirai)_boss$/.test(e.type) && this.at.sheet(e.type) ? e.type : 'ransom_boss', sh = this.at.sheet(id), v = this.fx.vis(e), x = lerp(b.px, b.x, k), y = lerp(b.py, b.y, k), w = br / sh.meta.radius;
    var atk = e.atkT != null && e.atkT >= 0 && e.atkT < Math.max(0.6, this.at.animLen(id, 'attack')), anim = atk ? 'attack' : (e.hitT < 0.05 && v.fc ? 'hit' : 'move'), at = atk ? e.atkT : anim === 'hit' ? e.hitT : t;
    if (e.type === 'lovebug_boss' && e.wind > 0) { anim = 'attack'; at = (1 - e.wind / 1.5) * this.at.animLen(id, anim); }
    if (e.type === 'chernobyl_boss' && e.wind > 0) { anim = 'attack'; at = (1 - e.wind / (e.attacks ? Math.max(3, 5 - e.phase * 0.5) : 12)) * this.at.animLen(id, anim); }
    if ((e.type === 'lovebug_boss' || e.type === 'chernobyl_boss') && !(e.wind > 0) && e.hitT >= 0 && e.hitT < this.at.animLen(id, 'hit')) { anim = 'hit'; at = e.hitT; }
    if (v.bossPhase !== e.phase) { v.bossPhase = e.phase; v.bossPhaseAt = t; }
    if (e.phase > 0 && t - v.bossPhaseAt < this.at.animLen(id, 'rage')) { anim = 'rage'; at = t - v.bossPhaseAt; }
    if (e.type === 'lovebug_boss' && e.stagger > 0) { anim = 'attack'; at = this.at.animLen(id, anim) * 0.55; }
    if (e.type === 'stuxnet_boss') { var control = this.bossSim && this.bossSim._byId(e.controller), stopped = e.wind > 0 && (!control || control.dead); if (stopped) { anim = 'move'; at = 0; } else if (!(e.wind > 0) && e.hitT >= 0 && e.hitT < this.at.animLen(id, 'hit')) { anim = 'hit'; at = e.hitT; } else if (e.phase > 0 && t - v.bossPhaseAt < this.at.animLen(id, 'rage')) { anim = 'rage'; at = t - v.bossPhaseAt; } else { anim = 'move'; at = t * (1 + (e.phase || 0)); } }
    if (e.type === 'wannacry_boss') {
      if (e.phase > 0) { anim = 'rage'; at = this.at.animLen(id, anim) * (e.phase === 1 ? 0.4 : 0.95); }
      else if (e.hitT >= 0 && e.hitT < this.at.animLen(id, 'hit')) { anim = 'hit'; at = e.hitT; }
      else if (e.wind > 0) { anim = 'attack'; at = (1 - e.wind / 1.5) * this.at.animLen(id, anim); }
    }
    if (/^(slammer|codered|conficker|mirai)_boss$/.test(e.type) && (e.wind > 0 || e.baseWind > 0 || e.rushLeft > 0)) { anim = 'attack'; at = (1 - Math.max(e.wind || 0, e.baseWind || 0) / (e.type === 'conficker_boss' ? 2 : 1.5)) * this.at.animLen(id, anim); }
    var s = v.s, p = e.phase || 0, pulse = 0.5 + 0.5 * Math.sin(t * (3 + p * 2.5)), rage = p === 2 ? 1 : 0, jit = rage * 2.2;
    x += (Math.random() - 0.5) * jit; y += (Math.random() - 0.5) * jit;
    R.glow(0, x, y + 16, br * 1.7, 0, 0, 0, 0.6);
    if (e.type === 'ransom_boss') R.glow(2, x, y, br * (1.6 + 0.12 * pulse), 0.55 + 0.25 * rage, 0.06, 0.05, 0.16 + 0.10 * pulse);
    if (e.dash > 0 && !(t - v.im < 0.045)) { v.im = t; this.fx.image(this.at.frame(id, anim, at), x, y, e.a || 0, w, w, 0.34, 1.0, 0.10, 0.22, 0.5); } // 돌진 잔상
    if (id !== 'ransom_boss') this.rim(this.at.frame(id, anim, at), x, y, e.a || 0, w * (1 - s), w * (1 + s), 3, 1.8, 0.45, 0.16, 0.8);
    R.sprite(1, this.at.frame(id, anim, at), x, y, e.a || 0, w * (1 - s), w * (1 + s), id === 'ransom_boss' ? 1.45 + rage * 0.25 : 1, id === 'ransom_boss' ? 1.35 - rage * 0.1 : 1, id === 'ransom_boss' ? 1.4 - rage * 0.1 : 1, 1, v.fl * v.fl * this.fx.feel.hit * (e.atk === 'dash' ? 0 : v.fc ? 0.22 : 0.14), 1.1, 1, 1, 34);
    if (id === 'ransom_boss') R.light(x, y, 420, 0.80 + 0.25 * pulse, 0.20, 0.12);
    if (e.type === 'lovebug_boss' && e.wind > 0) R.ring(2, x, y, br * (1.4 + e.wind * 0.25), 8, 3, 0.4, 0.6, 0.9);
    if (e.type === 'lovebug_boss' && e.stagger > 0) { R.ring(2, x, y, br * 0.55, 7, 3, 2.4, 0.5, 0.95); this.weak(x, y, br * 0.55, t); }
    if (e.type === 'chernobyl_boss' && e.wind > 0) {
      var count = Math.ceil(12 * clamp(e.wind / (e.attacks ? Math.max(3, 5 - e.phase * 0.5) : 12), 0, 1));
      for (var tick = 0; tick < 12; tick++) { var angle = -Math.PI / 2 + tick * TAU / 12; R.ring(2, x, y, br * 1.22, 7, tick < count ? 2.8 : 0.2, tick < count ? 1.4 : 0.16, 0.08, 0.9, angle, angle + 0.3); }
      R.text(3, String(Math.ceil(e.wind)), x + this.ux * br * 2.1 + Math.cos(R.rot) * br * 0.9, y + this.uy * br * 2.1 - Math.sin(R.rot) * br * 0.9, 48 * this.fx.textK, -R._cam.rot, 3, 1.6, 0.3, 1, 0.5, 1);
    }
    if (e.type === 'stuxnet_boss' && e.wind > 0) { R.ring(2, x, y, br * (1.3 + e.wind * 0.15), 6, 2.5, 0.9, 0.2, 0.8); R.text(3, String(Math.ceil(e.wind)), x + this.ux * br * 1.7, y + this.uy * br * 1.7, 48, -R._cam.rot, 3, 1.5, 0.3, 1, 0.5, 1); }
    if (e.type === 'stuxnet_boss' && e.phase > 0) {
      var spin = stopped ? 0 : t * (e.phase === 2 ? 7 : 2.2), wobble = e.phase === 2 && !stopped ? Math.sin(t * 18) * br * 0.035 : 0;
      for (var blade = 0; blade < 6; blade++) {
        var ba = spin + blade * TAU / 6, bx = Math.cos(ba), by = Math.sin(ba);
        R.ring(2, x + wobble, y - wobble, br * 1.12, e.phase === 2 ? 8 : 5, e.phase === 2 ? 2.7 : 1.4, e.phase === 2 ? 0.65 : 0.75, e.phase === 2 ? 0.18 : 2.4, 0.9, ba, ba + 0.32);
        R.line(2, x + bx * br * 0.72, y + by * br * 0.72, x + bx * br * 1.12, y + by * br * 1.12, e.phase === 2 ? 8 : 5, e.phase === 2 ? 2.7 : 1.4, e.phase === 2 ? 0.65 : 0.75, e.phase === 2 ? 0.18 : 2.4, 0.8);
      }
    }
    if (e.type === 'wannacry_boss' && e.wind > 0) R.ring(2, 0, 0, 310, 6, 3, 1.1, 0.2, 0.8);
    if (e.type === 'wannacry_boss' && e.wind > 0) {
      var left = Math.ceil(12 * clamp(e.wind / 1.5, 0, 1));
      for (var tooth = 0; tooth < 12; tooth++) { var ga = tooth * TAU / 12; R.ring(3, 0, 0, 330, 16, tooth < left ? 3 : 0.2, tooth < left ? 2.7 : 0.2, tooth < left ? 1.2 : 0.2, 1, ga, ga + 0.36); }
    }
    if (e.type === 'codered_boss') {
      R.line(3, x - br, y - br * 1.5, x + br, y - br * 1.5, 13, 0.15, 0.15, 0.15, 1);
      R.line(3, x - br, y - br * 1.5, x + br * (2 * (e.overflow || 0) - 1), y - br * 1.5, 8, 3, 0.3, 0.2, 1);
      var swap = e.debuffs && e.debuffs.find(function (d) { return d.kind === 'swap'; }), arms = this.bossSim && this.bossSim.arms;
      if (arms && arms.length > 1 && (e.wind > 0 || swap)) {
        for (var slot = 0; slot < 2; slot++) R.ring(3, arms[slot].x, arms[slot].y, 70, 8, 3, 1, 0.2, 1);
        R.line(2, arms[0].x, arms[0].y, arms[1].x, arms[1].y, 6, 3, 1, 0.2, 0.8);
        R.text(3, swap ? '복구 ' + Math.ceil(swap.left) : '자리 교환', 0, -210, 54, -R._cam.rot, 3, 2, 1, 1, 0.5, 1);
      }
    }
    if (e.type === 'conficker_boss' && e.wind > 0) {
      var corpse = this.bossSim && this.bossSim._byId(e.corpse), replica = this.bossSim && this.bossSim._byId(e.replicator);
      if (corpse && !corpse.dead && replica && !replica.dead) {
        R.line(3, corpse.b.x, corpse.b.y, replica.b.x, replica.b.y, 8, 1, 3, 1, 0.9);
        targetLabel(R, '폭발로 제거', corpse.b.x, corpse.b.y);
        targetLabel(R, '복제기 파괴', replica.b.x, replica.b.y);
      }
    }
    if (e.type === 'mirai_boss' && e.baseWind > 0) R.ring(2, x, y, br * 1.5, 8, 0.5, 2, 3, 1);
    if (e.type === 'mirai_boss' && e.devices) for (var device = 0; device < e.devices.length; device++) {
      var da = device * TAU / 4, dx = Math.cos(da) * 400, dy = Math.sin(da) * 400, live = this.bossSim && this.bossSim._byId(e.devices[device]), active = device === e.deviceIndex && e.wind > 0;
      if (live && !live.dead) { R.ring(3, dx, dy, active ? 65 : 48, active ? 10 : 5, 0.8, 2.5, 3, 1); if (active) R.line(2, dx, dy, 0, 0, 12, 0.5, 2, 3, 0.85); }
      else { R.line(3, dx - 25, dy - 25, dx + 25, dy + 25, 8, 3, 3, 3, 1); R.line(3, dx - 25, dy + 25, dx + 25, dy - 25, 8, 3, 3, 3, 1); }
    }
    if (e.type === 'slammer_boss' && e.wind > 0) {
      var rx = Math.cos(e.rushA), ry = Math.sin(e.rushA), px = -ry * 30, py = rx * 30;
      R.line(0, x, y, x + rx * 1500, y + ry * 1500, 60, 1.4, 0.25, 0.12, 0.08);
      for (var side = -1; side <= 1; side += 2) R.line(0, x + side * px, y + side * py, x + rx * 1500 + side * px, y + ry * 1500 + side * py, 4, 2.4, 0.8, 0.25, 0.8);
      for (var dist = 100; dist < 1500; dist += 130) for (var wing = -1; wing <= 1; wing += 2) R.line(0, x + rx * (dist - 25) + wing * px * 0.7, y + ry * (dist - 25) + wing * py * 0.7, x + rx * dist, y + ry * dist, 4, 2.4, 0.8, 0.25, 0.8);
    }
    // 어두운 몸이 바닥에 묻히지 않게 중심 자물쇠와 뒤쪽 추진구를 밝힌다
    var ca = Math.cos(e.a || 0), sa = Math.sin(e.a || 0), hx = x - ca * br * 0.08, hy = y - sa * br * 0.08;
    if (id === 'ransom_boss') R.glow(2, hx, hy, br * (0.42 + 0.06 * pulse), 1.7, 0.40 + 0.5 * rage, 0.16, 0.34 + 0.2 * pulse);
    if (e.type === 'ransom_boss') for (var q = -2; q <= 2; q++) { var tx = x - ca * br * 0.98 - sa * q * br * 0.2, ty = y - sa * br * 0.98 + ca * q * br * 0.2, tl = br * (0.22 + Math.random() * 0.16) * (e.dash > 0 ? 3 : 1); R.line(2, tx, ty, tx - ca * tl, ty - sa * tl, 10, 2.3, 0.85, 0.22, 0.8, 0); }
    if (this.zero) this.weak(hx, hy, br * 0.62, t);
    if (this.status) this.status(e, x, y, t);
    if (e.focus) this.reticle(x, y, br * 1.4, t);
  };
  // 제로데이 패치: 약점을 겨눈 붉은 표시
  View.prototype.weak = function (x, y, r, t) {
    for (var i = 0; i < 4; i++) { var a = i * TAU / 4 + TAU / 8, c = Math.cos(a), s = Math.sin(a), q = r * (1 + 0.08 * Math.sin(t * 6)); this.R.ring(2, x, y, q, 2.6, 2.8, 0.35, 0.3, 0.9, a - 0.42, a + 0.42); this.R.line(2, x + c * q * 0.72, y + s * q * 0.72, x + c * q * 1.25, y + s * q * 1.25, 2.6, 2.8, 0.35, 0.3, 0.9); }
  };
  // 돌진 예고: 보스에서 코어까지 붉은 길을 바닥에 깐다
  View.prototype.lane = function (e, k, t) {
    var R = this.R, x = lerp(e.b.px, e.b.x, k), y = lerp(e.b.py, e.b.y, k), d = Math.sqrt(x * x + y * y) || 1, ux = -x / d, uy = -y / d, w = e.b.r * 0.8, p = clamp(1 - e.wind / PG.BOSS.dashWindup, 0, 1), L = d - PG.CORE.r, bl = 0.6 + 0.4 * Math.sin(t * 16), i, s, q, cx, cy, al;
    for (s = -1; s < 2; s += 2) R.line(2, x - uy * w * s, y + ux * w * s, x + ux * L - uy * w * s, y + uy * L + ux * w * s, 5, 2.8, 0.35, 0.3, 0.75 + 0.25 * bl);
    for (i = 0; i < 9; i++) { q = ((i / 9 + t * 1.3) % 1) * L; if (q < e.b.r * 0.9) continue; al = (q / L < p ? 1 : 0.3); cx = x + ux * q; cy = y + uy * q; for (s = -1; s < 2; s += 2) R.line(2, cx + ux * 26, cy + uy * 26, cx - uy * w * 0.8 * s, cy + ux * w * 0.8 * s, 11, 2.8, 0.4, 0.3, al * 0.85); }
    R.ring(2, 0, 0, PG.CORE.r + 26 + (1 - p) * 90, 6, 2.8, 0.4, 0.3, 0.5 + 0.5 * bl);
    R.light(x + ux * L / 2, y + uy * L / 2, 420, 1.3 * bl, 0.15, 0.12);
  };

  View.prototype.core = function (sim, k, t, rdt) {
    var R = this.R, fx = this.fx, c = sim.core, B = this.B, cR = c.r * B, sh = this.at.sheet('core'), hp = sim.state === 'won' || sim.outroT > 0 ? 1 : c.hp / c.maxHp, w = cR / sh.meta.radius, s = fx.coreSq, i, a;
    var anim = c.hitT < 0.12 ? 'hit' : hp < 0.35 ? 'critical' : 'idle', at = anim === 'hit' ? c.hitT : t, br = 0.5 + 0.5 * Math.sin(t * 2.2);
    var rapid = sim.oc && sim.ocRapid_fire && sim.ocRapid_fire.on > 0, hot = clamp(sim.heat / 100, 0, 1), over = sim.overheat > 0;
    this.heatA += ((over ? 1.2 : hot) - this.heatA) * Math.min(1, rdt * 5); hot = this.heatA;
    var cr = 0.22, cg = 0.66, cb = 0.95, color = this.coreColor;
    if (color) {
      cr = color[0]; cg = color[1]; cb = color[2];
      R.ring(2, 0, 0, cR + 2, 4 * B, cr, cg, cb, 0.95);
    }
    if (hp < 0.35) { br = 0.5 + 0.5 * Math.sin(t * 9); }
    R.glow(0, 0, 8, cR * 1.7, 0, 0, 0, 0.55);
    R.glow(2, 0, 0, cR * (2.0 + br * 0.22), cr * 0.5, cg * 0.5, cb * 0.5, 0.28);
    R.light(0, 0, 640, cr * (0.85 + 0.2 * br), cg * (0.85 + 0.2 * br), cb * (0.85 + 0.2 * br));
    // 발열을 보여 주는 둘레 눈금
    if (sim.heat > 70 || over) { var hb = 0.6 + 0.4 * Math.sin(t * 12), hr = PG.CORE.mount + 40; for (i = 0; i < 48; i++) { a = i / 48 * TAU - Math.PI / 2; if (i / 48 < sim.heat / 100 || over) R.ring(2, 0, 0, hr, 2.6, 2.4, over ? 0.35 : 0.8, 0.1, hb, a, a + 0.08); } }
    var tint = color && anim === 'idle';
    R.sprite(1, this.at.frame('core', anim, at), 0, 0, -R.rot, w * (1 + s), w * (1 + s), tint ? cr : 1, tint ? cg : 1, tint ? cb : 1, 1, fx.coreFlash * 0.32 * fx.feel.hit, 1.6, 0.7, 0.7, 20);
    // 맞은 방향만 붉게 달아오른다
    for (i = 0; i < fx.nicks.length; i++) { var nk = fx.nicks[i], nf = 1 - nk.t / nk.d; R.ring(2, 0, 0, cR + 6, 5 + nk.p * 9, 2.6, 0.45, 0.35, nf, nk.a - 0.28 - nk.p * 0.3, nk.a + 0.28 + nk.p * 0.3); }
    // 주포
    var level = Math.min(sim.picks, PG.POWER.length - 1);
    var ts = this.at.sheet('turret'), tw = B * (25 + level * 0.5) / ts.meta.radius, l = sim.turrets || [];
    for (i = 0; i < l.length; i++) {
      var o = l[i], fire = o.fireT < this.at.animLen('turret', 'fire'), rec = fx.recoil(o.fireT, 10, 0.042) * B;
      R.ring(2, o.x, o.y, (28 + level * 0.55) * B, 2.6, 0.25 + level * 0.08, 0.9, 1, 0.88, o.a + 0.8, o.a + TAU - 0.8);
      if (level) R.ring(2, o.x, o.y, (33 + level * 0.55) * B, 3, 1.5, 0.72, 0.18, 0.95, o.a + 0.8, o.a + 0.8 + 4.68 * level / (PG.POWER.length - 1));
      R.sprite(1, this.at.frame('turret', fire ? 'fire' : 'idle', fire ? o.fireT : t), o.x - Math.cos(o.a) * rec, o.y - Math.sin(o.a) * rec, o.a, tw, tw, 1, 1, 1, 1, 0, 1, 1, 1, 12);
      if (rapid) { var mx = o.x + Math.cos(o.a) * 40, my = o.y + Math.sin(o.a) * 40, mf = 0.6 + Math.random() * 0.6; R.glow(2, mx, my, 15 * mf, 2.4, 1.2, 0.2, 0.7); R.line(2, o.x + Math.cos(o.a) * 14, o.y + Math.sin(o.a) * 14, mx, my, 4, 2.2, 0.9, 0.1, 0.25, 0.8); if (gunSmoke()) fx.casing(o); }
    }
    // 드론
    var ds = this.at.sheet('proxy_drone'), dw = B * 19 / ds.meta.radius; l = sim.drones || [];
    for (i = 0; i < l.length; i++) { o = l[i]; fire = o.fireT < this.at.animLen('proxy_drone', 'fire'); var dx = lerp(o.px, o.x, k), dy = lerp(o.py, o.y, k) + Math.sin(t * 4 + i) * 2; R.sprite(1, this.at.frame('proxy_drone', fire ? 'fire' : 'idle', fire ? o.fireT : t), dx, dy, o.a, dw, dw, 1, 1, 1, 1, 0, 1, 1, 1, 16); R.light(dx, dy, 110, 0.06, 0.4, 0.45); }
    // 백업 봇: 코어로 회복 빛줄기
    var bs = this.at.sheet('backup_bot'), bw = B * 22 / bs.meta.radius; l = sim.bots || [];
    for (i = 0; i < l.length; i++) { o = l[i]; dx = lerp(o.px, o.x, k); dy = lerp(o.py, o.y, k); a = Math.atan2(-dy, -dx); if (!sim.revived) for (var bq = 0; bq < 3; bq++) R.ring(2, dx, dy, 29, 2.6, 0.4, 2.2, 1.1, 0.85, t * 1.4 + bq * TAU / 3, t * 1.4 + bq * TAU / 3 + 1.3); /* 백업본을 지니고 있다는 고리. 쓰고 나면 사라진다 */ if (hp < 1) R.line(2, dx, dy, Math.cos(a + Math.PI) * cR * 0.6, Math.sin(a + Math.PI) * cR * 0.6, 3, 0.3, 1.7, 0.8, 0.35 + 0.3 * Math.sin(t * 14), 0.1); fire = hp < 1 && bs.meta.animations.repair && sim.healAcc < this.at.animLen('backup_bot', 'repair'); /* 체력을 채우는 순간마다 집게를 움직인다 */ var bf = this.at.frame('backup_bot', fire ? 'repair' : 'idle', fire ? sim.healAcc : t); this.rim(bf, dx, dy, a, bw, bw, 1.8, 0.62, 1.0, 0.92, 0.9); R.sprite(1, bf, dx, dy, a, bw, bw, 1.3, 1.3, 1.3, 1, 0, 1, 1, 1, 13); R.light(dx, dy, 90, 0.08, 0.42, 0.2); }
  };

  View.prototype.barriers = function (sim, t, rdt) {
    var R = this.R, l = sim.arcs || [], i, j, a, o;
    for (i = 0; i < l.length; i++) {
      o = l[i]; if (o.oc) continue;
      R.ring(1, o.x, o.y, o.r, (o.thick || 10) * 1.7, 0.20, 0.22, 0.235, 1, o.a0, o.a1); R.ring(1, o.x, o.y, o.r - 3, (o.thick || 10) * 0.6, 0.36, 0.385, 0.40, 1, o.a0, o.a1);
      R.ring(2, o.x, o.y, o.r + (o.thick || 10) * 0.7, 3.4, 1.5, 1.7, 1.8, 0.9, o.a0, o.a1);
      var n = 7; for (j = 0; j <= n; j++) { a = lerp(o.a0, o.a1, j / n); R.line(1, o.x + Math.cos(a) * (o.r - 7), o.y + Math.sin(a) * (o.r - 7), o.x + Math.cos(a) * (o.r + 7), o.y + Math.sin(a) * (o.r + 7), 3, 0.07, 0.075, 0.08, 1); }
    }
    var fw = sim.oc && sim.oc.firewall && sim.oc.firewall.on > 0 ? 1 : 0;
    this.shieldA += (fw - this.shieldA) * Math.min(1, rdt * (fw ? 12 : 6));
    if (this.shieldA > 0.01) {
      var A = this.shieldA, r = PG.OVERCLOCKS[1].r * (0.8 + 0.2 * A), last = fw && sim.oc.firewall.on < 1 ? 0.6 + 0.4 * Math.sin(t * 16) : 1;
      A *= last;
      var C2 = 1 - 0.6 * this.crowd; // 붐비면 방패판을 비쳐 보이게 한다
      R.disc(2, 0, 0, r, 0.09, 0.13, 0.15, 0.20 * A * C2);
      // 바깥을 향한 방패판 18장. 맞은 쪽 판이 하얗게 번쩍인다
      var N = 18, step = TAU / N, spin = t * 0.22;
      for (i = 0; i < N; i++) {
        a = i * step + spin; var hitP = 0, m; for (j = 0; j < this.fx.shieldHits.length; j++) { m = this.fx.shieldHits[j]; var df = Math.abs(((a + step * 0.5 - m.a) % TAU + TAU + Math.PI) % TAU - Math.PI); hitP = Math.max(hitP, clamp(1.2 - df / 0.4, 0, 1) * (1 - m.t / m.d)); }
        var rr2 = r - 6 + hitP * -7, w0 = a + 0.025, w1 = a + step - 0.025, sh = 0.5 + 0.5 * Math.sin(a * 3 - t * 5);
        R.ring(1, 0, 0, rr2, 20, 0.19 + 0.05 * sh, 0.21 + 0.05 * sh, 0.225 + 0.05 * sh, 0.92 * A * C2, w0, w1); if (hitP > 0) R.ring(2, 0, 0, rr2, 19, 1.8 * hitP, 1.3 * hitP, 0.7 * hitP, 0.8 * A * C2, w0, w1);
        R.ring(2, 0, 0, rr2 + 9, 4, 1.5 + hitP, 1.75, 1.85, 0.9 * A, w0, w1);
        var am = a + step / 2; R.poly(2, Math.cos(am) * rr2, Math.sin(am) * rr2, am, 5, 6, 1.9 + hitP, 1.05, 0.25, (0.4 + 0.5 * sh) * A);
      }
      R.light(0, 0, r * 2.2, 0.42 * A, 0.55 * A, 0.62 * A);
    }
  };

  // 탄: 자취는 엔진의 궤적 리본이 그린다. 탄이 사라지면 리본이 스스로 흐려진다
  var SHOT = { // 색, 폭, 머리 길이, 자취를 떨구는 간격
    packet: { r: 1.7, g: 1.75, b: 1.7, w: 4.6, L: 18, gap: 30, h: 8 }, rail: { r: 1.45, g: 1.75, b: 2.2, w: 8, L: 40, gap: 46, h: 10 }, drone: { r: 1.2, g: 1.6, b: 1.55, w: 4, L: 10, gap: 60, h: 6 },
    plasma: { r: 2.5, g: 0.75, b: 1.5, w: 11, L: 12, gap: 34, h: 20 },
    crit: { r: 2.7, g: 1.35, b: 0.28, w: 8, L: 22, gap: 13, h: 13 }, foe: { r: 2.6, g: 0.45, b: 0.5, w: 8, L: 0, gap: 34, h: 0 },
    lovebug_shard: { r: 2.4, g: 0.35, b: 1.15, w: 8, L: 0, gap: 34, h: 0 }, chernobyl_shard: { r: 2.7, g: 1.1, b: 0.15, w: 8, L: 0, gap: 34, h: 0 },
    stuxnet_fragment: { r: 1.5, g: 0.55, b: 2.5, w: 8, L: 0, gap: 34, h: 0 }, stuxnet_spin: { r: 2.4, g: 0.9, b: 0.25, w: 8, L: 0, gap: 34, h: 0 }
  };
  View.prototype.shots = function (sim, k) {
    var R = this.R, fx = this.fx, B = this.B, l = sim.world.shots, nl = 0, i, j, p, u; if (!l) return;
    for (i = 0; i < l.length; i++) {
      p = l[i]; if (!p.alive) continue; u = p.ud || (p.ud = {});
      var x = lerp(p.px, p.x, k), y = lerp(p.py, p.y, k), rb = u._rb, foe = u.side === 'foe', kind = foe ? (SHOT[u.kind] ? u.kind : 'foe') : u.kind === 'plasma' ? 'plasma' : u.crit ? 'crit' : SHOT[u.kind] ? u.kind : 'packet', S = SHOT[kind], pr = p.r * B, a = Math.atan2(p.vy, p.vx), n;
      if (!rb || rb.id !== u._id) { rb = u._rb = fx.ribbon(S, foe ? 7 : u.kind === 'rail' ? 13 : 10, x, y); u._id = rb.id; u._d = 0; } rb.S = S;
      var st = fx.feed(rb, x, y);
      if (st) for (u._d += st, n = 0; u._d > S.gap && n < 4; u._d -= S.gap, n++) if (fx.lite > 0.6 || n === 0) fx.trail(kind === 'crit' && u.kind === 'rail' ? 'rail' : kind, x - Math.cos(a) * n * S.gap, y - Math.sin(a) * n * S.gap, a);
      if (foe) {
        R.glow(2, x, y, pr * 3, S.r * 0.7, S.g * 0.7, S.b * 0.7, 0.6);
        // 머리는 빛을 받지 않는 맨 위층에 어두운 테두리와 함께 그린다. 밝은 떼 위를 지나도 묻히지 않는다
        R.disc(3, x, y, pr * 1.6, 0.05, 0.02, 0.03, 0.95);
        if (kind === 'foe') { R.disc(3, x, y, pr * 1.08, 1, 0.2, 0.1, 1); R.disc(3, x, y, pr * 0.56, 1, 0.95, 0.72, 1); }
        else { var sides = kind === 'lovebug_shard' ? 4 : kind === 'chernobyl_shard' ? 3 : kind === 'stuxnet_fragment' ? 5 : 6; R.poly(3, x, y, kind === 'stuxnet_spin' ? this.t * 8 : a, pr * 1.35, sides, S.r, S.g, S.b, 1); R.poly(3, x, y, a, pr * 0.55, sides, 2.7, 2.7, 2.7, 1); if (kind === 'stuxnet_spin') R.ring(3, x, y, pr * 1.8, 3, S.r, S.g, S.b, 1); }
        if (u.kind === 'key') R.poly(2, x, y, this.t * 5, pr * 1.5, 4, 2.6, 0.5, 1.4, 0.9, 0.3);
      } else if (kind === 'plasma') { // 출렁이는 덩어리
        R.puff(2, x, y, 21 * B, 0.22 + 0.08 * Math.sin(this.t * 30 + i), (i * 0.37) % 1, 2.6, 0.85, 0.8, 0.95, 0.9); R.glow(2, x, y, 13 * B, 2.8, 1.8, 1.2, 0.8);
      } else {
        var cx = Math.cos(a), cy = Math.sin(a), L = S.L * B, w = S.w * B;
        R.line(2, x + cx * L * 0.7, y + cy * L * 0.7, x - cx * L * 1.7, y - cy * L * 1.7, w * 1.1, S.r * 0.8 + 0.1, S.g * 0.8 + 0.1, S.b * 0.8 + 0.1, 0.9, 0.08);
        R.line(2, x + cx * L * 0.65, y + cy * L * 0.65, x - cx * L * 0.6, y - cy * L * 0.6, w * 0.5, 2.6, 2.55, 2.4, 1, 0.6);
        if (kind !== 'drone') R.flare(2, x + cx * L * 0.4, y + cy * L * 0.4, S.h * 1.9 * B, a, (i * 0.13) % 1, S.r * 0.8, S.g * 0.8, S.b * 0.8, 0.75, 0.8); else R.glow(2, x, y, 9, S.r * 0.4, S.g * 0.4, S.b * 0.4, 0.5);
      }
      if (nl < 36) { nl++; R.light(x, y, foe ? 110 : 150, S.r * 0.20, S.g * 0.20, S.b * 0.20); }
    }
  };

  // 벽 밖에서 떼가 몰려오면 그쪽 끝에 먼저 경고 화살표를 띄운다
  View.prototype.warnSide = function (sim, t, rdt) {
    var S = this.sides || (this.sides = [0, 1, 2, 3].map(function () { return { n: 0, x: 0, y: 0, a: 0 }; })), l = sim.enemies, X = PG.C.WALL_X, Y = PG.C.WALL_Y, i, s, b;
    for (i = 0; i < 4; i++) S[i].n = S[i].x = S[i].y = 0;
    for (i = 0; i < l.length; i++) { b = l[i].b; if (Math.abs(b.x) < X && Math.abs(b.y) < Y) continue; s = S[Math.abs(b.x) - X > Math.abs(b.y) - Y ? (b.x > 0 ? 0 : 2) : (b.y > 0 ? 1 : 3)]; s.n += l[i].type === 'ransom_boss' ? 20 : l[i].type === 'ddos_tank' ? 3 : 1; s.x += b.x * (l[i].type === 'ransom_boss' ? 20 : l[i].type === 'ddos_tank' ? 3 : 1); s.y += b.y * (l[i].type === 'ransom_boss' ? 20 : l[i].type === 'ddos_tank' ? 3 : 1); }
    var ru = sim.rush && sim.rush(2.2, 8); if (ru) { s = S[ru.s]; s.n += 20; s.x += ru.x * 20; s.y += ru.y * 20; } // 떼가 나오기 전에 먼저 알린다
    for (i = 0; i < 4; i++) {
      s = S[i]; s.a += ((s.n >= 8 ? 1 : 0) - s.a) * Math.min(1, rdt * 7); if (s.n) { s.lx = s.x / s.n; s.ly = s.y / s.n; } if (s.a < 0.02 || s.lx == null) continue;
      var d = i * Math.PI / 2, blink = 0.45 + 0.55 * Math.max(0, Math.sin(t * 13)), x = clamp(s.lx, -X + 80, X - 80), y = clamp(s.ly, -Y + 80, Y - 80), dx = Math.cos(d), dy = Math.sin(d);
      if (i % 2 === 0) x = Math.round(dx) * (X - 46); else y = Math.round(dy) * (Y - 46);
      this.R.light(x, y, 260, 0.9 * s.a * blink, 0.12 * s.a, 0.1 * s.a);
      for (var j = 0; j < 3; j++) { var q = (j - 1) * 24 - 8 * Math.sin(t * 9), cx = x - dx * q, cy = y - dy * q, al = s.a * (j === (Math.floor(t * 9) % 3) ? 1 : 0.4); this.R.line(2, cx - dx * 13, cy - dy * 13, cx + dy * 24, cy + dx * 24, 6, 2.6, 0.55, 0.25, al); this.R.line(2, cx - dx * 13, cy - dy * 13, cx - dy * 24, cy - dx * 24, 6, 2.6, 0.55, 0.25, al); }
    }
  };

  // 다친 적의 체력 막대(작은 적은 생략해 화면을 비운다)
  View.prototype.bars = function (sim, k) {
    var l = sim.enemies, R = this.R, ux = this.ux, uy = this.uy, q = -R.rot;
    for (var i = 0; i < l.length; i++) {
      var e = l[i], t = e.type, strong = (e.look || e.def.look || 1) > 1; if (e.hp >= e.maxHp || PG.isBoss(t) || t === 'root_node' || !strong && (t === 'spam_bot' || t === 'bug_mini' || t === 'lovebug_mini' || t === 'fork_shard')) continue;
      var up = e.b.r + 13, x = lerp(e.b.px, e.b.x, k) + ux * up, y = lerp(e.b.py, e.b.y, k) + uy * up, w = e.b.r * 1.7, f = clamp(e.hp / e.maxHp, 0, 1), sl = w * (1 - f) / 2;
      if (strong) R.quad(3, x, y, q, w + 8, 12, 1.5, 0.85, 0.16, 1, 0.3);
      R.quad(3, x, y, q, w + 4, 8, 0.02, 0.03, 0.06, 0.85, 0.3); R.quad(3, x + uy * sl, y - ux * sl, q, w * f, 4, 1.0, lerp(0.2, 0.62, f), 0.2, 1, 0.2);
    }
  };

  View.prototype.post = function (sim, t) {
    var P = this.R.post, fx = this.fx; fx.post(P); // 블룸·색 번짐·깨짐·번쩍임은 엔진이 정한다
    var E = fx.edge; P.edge[2] = E[2]; P.edge[3] = fx.foot || 0; if (E[2] > 0) { var c0 = this.R.toScreen(0, 0), c1 = this.R.toScreen(E[0] * 100, E[1] * 100), ex = c1.x - c0.x, ey = c0.y - c1.y, el = Math.hypot(ex, ey) || 1; P.edge[0] = ex / el; P.edge[1] = ey / el; } // 세로 화면은 전장이 돌아가 있다
    P.bloom *= 0.54; var gr = this.look ? this.look.sat : 0.42; P.grade[0] = gr; P.grade[1] = 0.84; P.grade[2] = 0.22; P.grade[3] = 0.62; // 무광 톤(js/renderer.js의 GRADE)
    P.exposure = (this.quiet ? 1.35 : 1) + fx.pulse * 0.05 * fx.fl.big;
    P.vignette = 0.34 + fx.danger * (0.32 + (fx.flashMode === 'off' ? 0 : fx.flashMode === 'low' ? 0.03 : 0.08) * Math.sin(t * 6)) + fx.boss * 0.05;
    P.vigColor[0] = 0.85 * fx.danger; P.vigColor[1] = 0.01; P.vigColor[2] = 0.03 * (1 - fx.danger);
    P.desat = sim.state === 'lost' ? 0.55 : 0; P.scan = 0;
  };

  function gunSmoke() { return Math.random() < 0.22; }
  PG.View = View;
})(globalThis.PG = globalThis.PG || {});
