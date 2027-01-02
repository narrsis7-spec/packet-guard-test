/* 패킷 가드 — 무기 일곱과 진화 넷. PG.Sim에 덧붙인다. DOM 없음, 난수는 sim.rand 하나.
   sim.arms: [{ id, def, lv, slot, x, y, a, fireT, cd, ... }], sim.missiles, sim.shells, sim.fields */
(function (PG) {
  'use strict';

  var P = PG.Sim.prototype, U = PG.Sim.util, C = PG.C, G = PG.G, DT = C.DT, TAU = Math.PI * 2, A = PG.ARM, FOES = G.ENEMY | G.BOSS | G.CIPHER;
  var clamp = U.clamp, wrap = U.wrap, hyp = U.hyp, turn = U.turn, STEP = {};
  function shown(e) { return !e.dead && !e.hidden && Math.abs(e.b.x) < C.WALL_X - 6 && Math.abs(e.b.y) < C.WALL_Y - 6; }
  function big(e) { return e.def.mass >= 40; }

  // ── 달기 ───────────────────────────────────────────────
  P.arm = function (id) { for (var i = 0; i < this.arms.length; i++) if (this.arms[i].id === id) return this.arms[i]; return null; };
  P._refreshSynergy = function () {
    var self = this;
    this._syCache = ['blast', 'cold', 'volt', 'pierce', 'swarm'].map(function (id) {
      var n = self.arms.filter(function (a) { return PG.weaponFam(a.def).indexOf(id) >= 0; }).length;
      n += self.cards.filter(function (c) { var d = PG.card(c); return d && d.fam && d.fam.indexOf(id) >= 0; }).length;
      return { id: id, n: n, level: n >= 4 ? 2 : n >= 2 ? 1 : 0 };
    });
  };
  P.synergy = function () { return this._syCache.map(function (s) { return { id: s.id, n: s.n, level: s.level }; }); };
  P._synergyChanged = function (before) {
    this._refreshSynergy(); var now = this._syCache, i;
    for (i = 0; i < now.length; i++) if (now[i].level > before[i].level) this._ev({ t: 'synergy', id: now[i].id, level: now[i].level });
  };
  P._syLevel = function (id) { for (var i = 0; i < this._syCache.length; i++) if (this._syCache[i].id === id) return this._syCache[i].level; return 0; };
  P._swarmTarget = function (x, y, mirrorWeight) {
    var c = this._swarmCache, best = null, dist = Infinity, i, e, d;
    if (!mirrorWeight && c && c.tick === this.tick && c.count === this.enemies.length && (!c.target || shown(c.target))) return c.target;
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (!shown(e)) continue; d = hyp(e.b.x, e.b.y); if (mirrorWeight) d += e.focus ? -6000 : this._mirrorAimPenalty(e, x, y, mirrorWeight); if (d < dist || d === dist && e.id < best.id) { best = e; dist = d; } }
    if (!mirrorWeight) this._swarmCache = { tick: this.tick, count: this.enemies.length, target: best }; return best;
  };
  P._dangerTarget = function (x, y, range, onlyMirror) {
    var best = null, rank = 3, dist = Infinity, i, e, r, d;
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (!shown(e)) continue; r = e.type === 'logic_bomb' && !onlyMirror ? 0 : e.type === 'mitm_phantom' && this._mirrorUp(e) ? 1 : 3; if (r === 3) continue; d = hyp(e.b.x - x, e.b.y - y) - e.b.r; if (d <= range && (r < rank || r === rank && (d < dist || d === dist && e.id < best.id))) { best = e; rank = r; dist = d; } }
    return best;
  };
  P._syQueue = function (item) { if (this.syPending.length < 16) { item.at = this.tick + 1; this.syPending.push(item); } };
  P._stepSynergy = function () {
    var pending = this.syPending, later = [], i, j, k, q, e, f, active, seen, group, near, next;
    this.syPending = later;
    for (i = 0; i < pending.length; i++) {
      q = pending[i]; if (q.at > this.tick || this.syUsed >= 16) { later.push(q); continue; } this.syUsed++;
      if (q.kind === 'blast') this._blasts.push({ x: q.x, y: q.y, r: 80, dmg: q.dmg, push: 80, kind: 'synergyBlast', src: 'syn_blast' });
      else if (q.kind === 'blastContact') { e = this._byId(q.id); if (e && !e.dead) this._hurt(e, q.dmg, { kind: 'synergyContact', src: 'syn_blast' }); }
      else if (q.kind === 'coldContact') { e = this._byId(q.id); if (e && !e.dead && e.frozen > 0) this._shatter(e, 'syn_cold'); }
      else if (q.kind === 'frost' && this.syFrost.length < 16) { this.syFrost.push({ x: q.x, y: q.y, life: 3, tick: 0 }); this._ev({ t: 'synergyFrost', x: q.x, y: q.y, r: 90 }); }
      else if (q.kind === 'link') { e = this._byId(q.to); if (e && !e.dead) this._hurt(e, this.damage() * 0.2, { kind: 'synergyVolt', src: 'syn_volt' }); this._ev({ t: 'synergyLink', x: q.x, y: q.y, x2: q.x2, y2: q.y2 }); }
      else if (q.kind === 'volt') { for (j = 0; j < q.ids.length; j++) { e = this._byId(q.ids[j]); if (e && !e.dead) this._hurt(e, this.damage(), { kind: 'synergyVolt', src: 'syn_volt' }); } this._ev({ t: 'synergyBolt', ids: q.ids }); }
    }
    for (i = 0; i < this.syFrost.length; i++) {
      f = this.syFrost[i]; f.life -= DT; f.tick -= DT;
      if (f.tick <= 0) { f.tick += 0.5; for (j = 0; j < this.enemies.length && this.syUsed < 16; j++) { e = this.enemies[j]; if (shown(e) && hyp(e.b.x - f.x, e.b.y - f.y) < 90 + e.b.r) { this.syUsed++; this._chill(e, 10); } } }
    }
    this.syFrost = this.syFrost.filter(function (v) { return v.life > 0; });
    if (this._syLevel('volt') < 1 || this.time < this.syVoltAt) return;
    this.syVoltAt = this.time + 0.5; active = this.enemies.filter(function (v) { return shown(v) && v.syVoltUntil > this.time; }, this); seen = {};
    for (i = 0; i < active.length && this.syUsed < 16; i++) {
      if (seen[active[i].id]) continue; group = [active[i]]; seen[active[i].id] = true;
      for (j = 0; j < group.length && group.length < 16 && this.syUsed < 16; j++) for (k = 0; k < active.length && group.length < 16 && this.syUsed < 16; k++) { next = active[k]; if (!seen[next.id] && hyp(next.b.x - group[j].b.x, next.b.y - group[j].b.y) < 160) { seen[next.id] = true; group.push(next); this.syUsed++; this._syQueue({ kind: 'link', to: next.id, x: group[j].b.x, y: group[j].b.y, x2: next.b.x, y2: next.b.y }); } }
      if (group.length >= 6 && this._syLevel('volt') >= 2) this._syQueue({ kind: 'volt', ids: group.slice(0, 6).map(function (v) { return v.id; }) });
    }
  };
  P._armSpots = function () { var i, n = this.arms.length, t; for (i = 0; i < n; i++) { t = this.arms[i]; t.m = Math.PI / 4 + i * TAU / Math.max(3, n); t.x = Math.cos(t.m) * A.r; t.y = Math.sin(t.m) * A.r; } };
  // 진화와 합체의 조건은 js/evolve.js. 바꾼 무기는 t.up이 0에서 2까지 오르고 저마다 움직임이 달라진다
  P.canArm = function (id) {
    var d = PG.weapon(id), own = this.arm(id);
    if (!d) return false;
    if (d.kind !== 'wpn') return own ? own.up < PG.Evolve.maxUp : PG.Evolve.options(this).some(function (o) { return o.id === id; });
    if (own) return own.lv < 3;
    return this.arms.length < (this.slots ? this.slots().arm.max : PG.ARM_SLOTS) && !PG.Evolve.used(this, id);
  };
  P._addArm = function (id) {
    var d = PG.weapon(id), t = this.arm(id), before;
    if (!this.canArm(id)) return false;
    if (t && d.kind !== 'wpn') { t.up++; t.fireT = 9; this._ev({ t: 'armUp', id: id, lv: t.up + 1 }); return true; }
    if (t) { t.lv++; t.fireT = 9; this._ev({ t: 'armUp', id: id, lv: t.lv }); return true; }
    if (d.kind !== 'wpn') return PG.Evolve.apply(this, { id: id });
    before = this.synergy(); this._ev({ t: 'armUp', id: id, lv: 1 });
    this.arms.push({ id: id, def: d, lv: 1, up: 0, x: 0, y: 0, m: 0, a: 0, fireT: 9, cd: 0.6, charge: 0, tid: 0, heat: 0, tick: 0, on: false, queue: [] });
    this._armSpots(); this._synergyChanged(before);
    return true;
  };
  P._armDmg = function (t, k) { return Math.min(A.most, this.damage() * k * (1 + this._eff('gpu_parallel')) * PG.Evolve.boost(t) * (t.def.kind === 'evo' ? A.evo[t.lv - 1] * A.evoUp[t.up] : t.def.kind === 'awk' ? PG.armMul(t.def.from[0], 3) * A.awk.mul[t.id] * A.awk.up[t.up] : PG.armMul(t.id, t.lv)) * (this.rule.arm && this.rule.arm[t.id] || 1)); }; // 끝없이 올라도 Infinity가 되지 않게 막는다

  // 카드 세 장: 첫 무기는 셋 다 무기에서, 그 뒤로는 진화(있으면)나 무기 한 장, 패치 한 장, 나머지는 반반
  P._offerArms = function () {
    var self = this, evo, pool, out = [], i, own = this.arms;
    evo = PG.WEAPONS.filter(function (w) { return w.kind === 'evo' && self.canArm(w.id); });
    pool = PG.WEAPONS.filter(function (w) { return w.kind === 'wpn' && self.canArm(w.id); });
    function mate(w) { return PG.WEAPONS.some(function (v) { return v.kind === 'evo' && v.from.indexOf(w.id) >= 0 && own.some(function (t) { return t.id !== w.id && v.from.indexOf(t.id) >= 0; }); }); }
    function take(l) { var w = l[Math.floor(self.rand() * l.length)]; out.push(w.id); pool = pool.filter(function (q) { return q !== w; }); }
    var n = own.length ? 1 + (this.rand() < 0.5 ? 1 : 0) : 3;
    if (evo.length) out.push(evo[Math.floor(this.rand() * evo.length)].id);
    for (i = out.length; i < n && pool.length; i++) { var m = pool.filter(mate); take(own.length && m.length && this.rand() < 0.5 ? m : pool); }
    return out;
  };

  // ── 냉기·빙결 ──────────────────────────────────────────
  P._chill = function (e, v) {
    if (e.dead) return;
    if (big(e)) { e.chill = Math.min(100, (e.chill || 0) + v * 0.4); return; }
    if (e.frozen > 0) return;
    e.chill = (e.chill || 0) + v / Math.sqrt(Math.max(1, e.def.mass * 0.6));
    if (e.chill >= 100) this._freeze(e, A.chill.freeze);
  };
  P._freeze = function (e, sec) {
    if (e.dead || big(e) || e.def.block || e.type === 'cipher') { if (big(e)) e.chill = 100; return; }
    e.frozen = Math.max(e.frozen || 0, sec); e.chill = 60;
    this._ev({ t: 'freeze', x: e.b.x, y: e.b.y, r: e.b.r, id: e.id, dur: sec });
  };
  // 언 적을 깨뜨린다: 큰 피해와 얼음 파편
  P._shatter = function (e, src) {
    e.frozen = 0; e.chill = 0;
    if (this.has.absolute_zero) for (var i = 0; i < this.enemies.length; i++) { var other = this.enemies[i]; if (other !== e && hyp(other.b.x - e.b.x, other.b.y - e.b.y) <= A.chill.blast) this._chill(other, 35); }
    this._blasts.push({ x: e.b.x, y: e.b.y, r: A.chill.blast, dmg: this.damage() * A.chill.shard, push: 160, kind: 'shard', skip: e, src: src });
    this._ev({ t: 'shatter', x: e.b.x, y: e.b.y, r: A.chill.blast, id: e.id });
    if (this._syLevel('cold') >= 2) this._syQueue({ kind: 'frost', x: e.b.x, y: e.b.y });
  };
  // 적마다 한 번: 냉기 때문에 느려지는 배수. 얼었으면 0
  P._coldSlow = function (e) {
    if (e.frozen > 0) { e.frozen -= DT; if (e.frozen <= 0) this._ev({ t: 'thaw', x: e.b.x, y: e.b.y, id: e.id }); return 0; }
    if (!(e.chill > 0)) return 1;
    var s = 1 - (big(e) ? A.chill.boss : A.chill.slow) * Math.min(1, e.chill / 70);
    e.chill = Math.max(0, e.chill - A.chill.fade * DT);
    return s;
  };

  // ── 찾기 ───────────────────────────────────────────────
  // 가장 빽빽한 자리. shield: 보호막 두른 적을 더 친다
  P._dense = function (x, y, range, r, off, mode) { // off: 이 자리에서 200 안쪽은 빼고 찾는다(장판 둘을 다른 곳에)
    var l = this.enemies.filter(function (e) { return shown(e) && hyp(e.b.x - x, e.b.y - y) < range && !(off && hyp(e.b.x - off.x, e.b.y - off.y) < 200); }), i, j, s, best = null, bs = mode === 'plasma' ? -Infinity : 0, e, q, phantom, bestPhantom = false;
    for (i = 0; i < l.length; i++) {
      e = l[i]; s = e.focus ? 6 : 0; phantom = false;
      for (j = 0; j < l.length; j++) { q = l[j]; if (hyp(q.b.x - e.b.x, q.b.y - e.b.y) < r) { s += (q.shield > 0 ? 4 : 1) * (q.stun > 0.3 || q.frozen > 0.3 ? 0.4 : 1); if (q.type === 'mitm_phantom') phantom = true; } }
      if (mode === 'plasma' && e.type === 'mitm_phantom') s += 10000;
      if (s > bs || mode === 'storm' && s === bs && phantom && !bestPhantom) { bs = s; best = e; bestPhantom = phantom; }
    }
    return best && { e: best, x: best.b.x, y: best.b.y, n: bs };
  };
  function wallHit(x, y, a) { // 광선이 벽에 닿는 곳
    var c = Math.cos(a), s = Math.sin(a), tx = c > 1e-9 ? (C.WALL_X - x) / c : c < -1e-9 ? (-C.WALL_X - x) / c : 1e9, ty = s > 1e-9 ? (C.WALL_Y - y) / s : s < -1e-9 ? (-C.WALL_Y - y) / s : 1e9, t = Math.min(tx, ty);
    return { x: x + c * t, y: y + s * t, len: t, a: tx < ty ? wrap(Math.PI - a) : -a };
  }
  P._onLine = function (x, y, a, len, w) {
    var c = Math.cos(a), s = Math.sin(a), out = [], i, e, dx, dy, k;
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i]; if (!shown(e)) continue;
      dx = e.b.x - x; dy = e.b.y - y; k = dx * c + dy * s;
      if (k > -e.b.r * 0.5 && k < len + e.b.r && Math.abs(dy * c - dx * s) < e.b.r + w) out.push({ e: e, k: k });
    }
    return out.sort(function (p, q) { return p.k - q.k || p.e.id - q.e.id; });
  };

  // ── 레일건·빙쇄 레일: 줄을 겨눠 모았다가 한 번에 꿰뚫는다 ──
  STEP.weapon_railgun = STEP.awk_railgun = STEP.evo_shatter_rail = function (t, dt, sim) {
    var evo = t.def.kind === 'evo', awk = t.def.kind === 'awk', K = evo ? A.shatter : A.railgun, w = K.w * (t.lv > 2 ? 2 : 1) * (awk && t.up > 1 ? A.awk.wide : 1), i, j, e, a, s, l, best, bs, p;
    if (t.charge > 0) { if ((t.charge -= DT) <= 0) sim._railFire(t, K, w, evo); return; }
    if ((t.cd -= dt) > 0) { t.a = turn(t.a, t.want || t.m, 6 * DT); return; }
    l = sim.enemies.filter(shown); best = null; bs = 0;
    for (i = 0; i < l.length; i += l.length > 60 ? 2 : 1) {
      e = l[i]; a = Math.atan2(e.b.y - t.y, e.b.x - t.x); p = sim._onLine(t.x, t.y, a, 2200, w); if (awk) p = p.concat(sim._onLine(t.x, t.y, a + Math.PI, 2200, w)); s = e.focus ? 4 : 0;
      for (j = 0; j < p.length; j++) s += Math.min(1, 0.35 + p[j].e.maxHp / (sim.damage() * 8)) * (p[j].e.frozen > 0 ? 2.5 : 1) * (p[j].e === sim.boss ? 5 : 1);
      if (s > bs) { bs = s; best = a; }
    }
    if (best === null) return;
    t.want = t.a = best; t.charge = A.railgun.charge; t.cd = K.every;
    sim._ev({ t: 'railCharge', x: t.x, y: t.y, a: best, dur: t.charge, id: t.id, w: w });
  };
  P._railFire = function (t, K, w, evo) {
    var x = t.x, y = t.y, a = t.a, awk = t.def.kind === 'awk', turned = false, leg, legs = awk ? (t.up > 0 ? 3 : 2) : (evo ? t.up > 0 : t.lv > 1) ? 2 : 1, hit, i, e, n = 0, dmg, r, cold;
    t.fireT = 0;
    while (legs-- > 0) {
      leg = wallHit(x, y, a); hit = this._onLine(x, y, a, leg.len, w);
      for (i = 0; i < hit.length; i++) {
        e = hit[i].e; if (e.dead) continue; n++; cold = e.frozen > 0 || evo && big(e) && e.chill >= 60; r = this._roll(this._armDmg(t, K.dmg)); dmg = r.dmg * (!cold ? 1 : big(e) ? K.big : A.chill.shatter);
        this.world.impulse(e.b, Math.cos(a) * A.railgun.knock, Math.sin(a) * A.railgun.knock);
        if (cold) this._shatter(e, t.id);
        e.crack = this.time + A.laser.crackSec;
        this._hurt(e, dmg, { crit: r.crit, kind: 'railgun', nx: -Math.cos(a), ny: -Math.sin(a), src: t.id });
        if (evo && !cold) this._freeze(e, K.freeze);
      }
      if (!evo) {
        r = this._onLine(x, y, a, leg.len, w + 60);
        for (i = 0; i < r.length; i++) {
          e = r[i].e; if (e.dead || hit.some(function (h) { return h.e === e; })) continue;
          dmg = this._roll(this._armDmg(t, K.dmg) * 0.35);
          this.world.impulse(e.b, Math.cos(a) * A.railgun.knock * 0.35, Math.sin(a) * A.railgun.knock * 0.35);
          this._hurt(e, dmg.dmg, { crit: dmg.crit, kind: 'railgun', nx: -Math.cos(a), ny: -Math.sin(a), src: t.id });
        }
      }
      if (evo) { r = this._onLine(x, y, a, leg.len, w + (t.up > 1 ? K.band2 : K.band)); for (i = 0; i < r.length; i++) if (!r[i].e.dead && !(r[i].e.frozen > 0) && !hit.some(function (h) { return h.e === r[i].e; })) this._freeze(r[i].e, K.freeze); } // 광선 둘레가 얼어붙어 다음 발에 깨질 거리가 남는다
      this._ev({ t: 'rail', x: x, y: y, x2: leg.x, y2: leg.y, a: a, w: w, n: hit.length, id: t.id, evo: evo, back: turned });
      x = leg.x; y = leg.y; if (awk && !turned) { turned = true; a = wrap(a + Math.PI); } else a = leg.a; // 진화: 첫 벽에서는 온 길을 되짚어 뒤쪽 벽까지 간다
    }
  };

  // ── 레이저·방전 레이저: 한 적을 계속 비춘다. 오래 비출수록 뜨겁다 ──
  STEP.weapon_laser = STEP.awk_laser = STEP.evo_arc_laser = function (t, dt, sim) {
    var L = A.laser, evo = t.def.kind === 'evo', awk = t.def.kind === 'awk', F = A.awk.fork, forks, e = sim._byId(t.tid), i, q, s, bs = -1e9, best = null, a, d, beams;
    if (evo) { // 방전 레이저는 오래 쏘면 달아올라 잠깐 꺼진다. 쉬는 동안에도 식는다
      if (t.vent > 0) { t.vent -= dt; t.load = Math.max(0, t.vent / A.prism.vent); t.a = turn(t.a, t.m, 2 * DT); return; }
      if (!t.on) t.load = Math.max(0, (t.load || 0) - dt / A.prism.fade);
      else if ((t.load = (t.load || 0) + dt / A.prism.run) >= 1) { t.load = 1; t.vent = A.prism.vent; t.on = false; t.tid = 0; t.heat *= 0.5; sim._ev({ t: 'laserOff', id: t.id, x: t.x, y: t.y }); sim._ev({ t: 'prismVent', id: t.id, x: t.x, y: t.y, sec: t.vent }); return; }
    }
    if (!e || !shown(e) || hyp(e.b.x - t.x, e.b.y - t.y) > L.range + 60 || (sim.focusId && e.id !== sim.focusId && sim._byId(sim.focusId) && t.on)) {
      if (t.on) sim._ev({ t: 'laserOff', id: t.id, x: t.x, y: t.y });
      t.heat *= e && !e.dead ? 0 : !evo && t.lv < 2 ? 0 : L.keep; t.on = false; t.tid = 0;
      for (i = 0; i < sim.enemies.length; i++) {
        q = sim.enemies[i]; d = hyp(q.b.x - t.x, q.b.y - t.y); if (!shown(q) || d > L.range) continue;
        s = Math.min(q.hp, 40 * sim.damage()) / sim.damage() * 30 + (q.shield > 0 ? 500 : 0) - d * 0.5 + (q.focus ? 9000 : 0) + (q.elite ? 200 : 0) + (evo && q.type === 'mitm_phantom' ? 10000 : 0);
        if (s > bs) { bs = s; best = q; }
      }
      if (!best) { t.a = turn(t.a, t.m, 2 * DT); return; }
      e = best; t.tid = e.id;
    }
    a = Math.atan2(e.b.y - t.y, e.b.x - t.x); t.a = turn(t.a, a, L.turn * DT);
    if (Math.abs(wrap(a - t.a)) > 0.12) return;
    if (!t.on) { t.on = true; sim._ev({ t: 'laserOn', id: t.id, x: t.x, y: t.y, tid: e.id }); }
    t.fireT = 0; t.heat = Math.min(1, t.heat + dt / L.heat);
    if ((t.tick -= dt) > 0) return;
    t.tick += L.tick; beams = [e];
    if (awk) {
      forks = sim.enemies.filter(function (v) { return v !== e && shown(v) && hyp(v.b.x - e.b.x, v.b.y - e.b.y) - v.b.r < F.r; });
      forks.forEach(function (v) { v._s = hyp(v.b.x - e.b.x, v.b.y - e.b.y); }); forks.sort(function (p, v) { return p._s - v._s || p.id - v.id; });
      beams = beams.concat(forks.slice(0, F.n + t.up));
    } else if (evo ? t.up > 1 : t.lv > 2) { for (i = 0, bs = -1, q = null; i < sim.enemies.length; i++) { s = sim.enemies[i]; if (s !== e && shown(s) && s.hp > bs && hyp(s.b.x - t.x, s.b.y - t.y) < L.range) { bs = s.hp; q = s; } } if (q) beams.push(q); }
    t.also = !awk && beams[1] ? beams[1].id : 0; t.forks = awk ? beams.slice(1).map(function (v) { return v.id; }) : undefined;
    for (i = 0; i < beams.length; i++) {
      q = beams[i]; s = sim._armDmg(t, evo ? A.prism.dmg : L.dmg) * (1 + L.ramp * t.heat) * (i ? awk ? F.dmg : L.second : 1) * (q.crack > sim.time ? L.crack : 1);
      sim._hurt(q, q.shield > 0 ? s * L.shield : s, { kind: 'laser', melt: true, nx: -Math.cos(a), ny: -Math.sin(a), src: t.id });
    }
    sim._ev({ t: 'laserTick', id: t.id, x: t.x, y: t.y, x2: e.b.x, y2: e.b.y, heat: t.heat, tid: e.id, also: t.also, forks: t.forks });
    if (!evo && t.lv > 1 && e.jam > 0 && (t.arcN = (t.arcN || 0) + 1) % 3 === 0) sim._zap(e.b.x, e.b.y, 3, A.prism.jump, sim._armDmg(t, L.leak * (sim.rule.leak || 1)) * (1 + t.heat), 0.95, t.id, e);
    if (evo && (t.arcN = (t.arcN || 0) + 1) % 3 === 0) { if (e.type === 'mitm_phantom') sim._mirrorHeat(e, A.prism.mirrorHeat); sim._zap(e.b.x, e.b.y, t.up > 0 ? A.prism.n2 : A.prism.n, A.prism.jump, sim._armDmg(t, A.prism.arc) * (1 + t.heat), 0.95, t.id, e); }
  };

  // ── 플라즈마 산탄: 가까운 떼에 부채꼴로 퍼붓고 민다 ──
  STEP.weapon_plasma_shotgun = STEP.awk_plasma_shotgun = function (t, dt, sim) {
    var K = A.plasma, awk = t.def.kind === 'awk', ember = awk ? { dmg: sim._armDmg(t, A.awk.ember.dmg), up: t.up } : undefined, d = sim._dense(t.x, t.y, K.range, 90, null, 'plasma'), n, i, a, v, r;
    t.cd = Math.max(-0.05, t.cd - dt);
    if (!d) { t.a = turn(t.a, t.m, 2 * DT); return; }
    a = Math.atan2(d.y - t.y, d.x - t.x); t.a = turn(t.a, a, 12 * DT);
    if (t.cd > 0 || Math.abs(wrap(a - t.a)) > 0.2) return;
    t.cd = K.every; t.fireT = 0; n = t.lv > 1 ? K.n2 : K.n;
    for (i = 0; i < n; i++) {
      v = t.a + (i / (n - 1) - 0.5) * K.arc + (sim.rand() - 0.5) * 0.06; r = sim._roll(sim._armDmg(t, K.dmg));
      sim.world.addShot({ x: t.x, y: t.y, vx: Math.cos(v) * K.speed * (0.9 + sim.rand() * 0.2), vy: Math.sin(v) * K.speed, r: K.r, mask: FOES, arcMask: 0, pierce: 1, bounces: 0, life: K.range * 1.15 / K.speed,
        ud: { side: 'ally', kind: 'plasma', dmg: r.dmg, crit: r.crit, tid: 0, knock: K.knock, src: t.id, ember: ember } });
    }
    sim._ev({ t: 'plasma', x: t.x + Math.cos(t.a) * 26, y: t.y + Math.sin(t.a) * 26, a: t.a, n: n, arc: K.arc, range: K.range, id: t.id });
    if (t.lv > 2 && !awk) sim._field('burn', t.x + Math.cos(t.a) * K.range * 0.55, t.y + Math.sin(t.a) * K.range * 0.55, K.burn, sim._armDmg(t, K.burn.dmg), false, false, t.id);
  };

  // 잔불 산탄: 맞은 자리마다 작은 불길. 겹치는 자리는 새로 놓지 않고 다시 살린다
  P._ember = function (u, x, y) {
    var K = A.awk.ember, l = this.fields, i, f, n = 0, near = null, d, best = K.merge;
    for (i = 0; i < l.length; i++) { f = l[i]; if (!f.mire) continue; n++; d = hyp(f.x - x, f.y - y); if (d < best) { best = d; near = f; } }
    if (near) { near.t = 0; near.dmg = Math.max(near.dmg, u.ember.dmg); return; }
    if (n >= K.max) return;
    this._field('burn', x, y, { r: u.ember.up > 0 ? K.r2 : K.r, dur: u.ember.up > 1 ? K.dur2 : K.dur }, u.ember.dmg, false, false, u.src);
    l[l.length - 1].mire = true;
  };

  // ── 체인 라이트닝: 가까운 적에서 옆으로 옮겨 간다 ──
  STEP.weapon_chain_lightning = STEP.awk_chain_lightning = function (t, dt, sim) {
    var K = A.zap, i, e, d, bd = K.range, best = null, last, phantom = false;
    t.cd = Math.max(-0.05, t.cd - dt);
    for (i = 0; i < sim.enemies.length; i++) { e = sim.enemies[i]; d = hyp(e.b.x - t.x, e.b.y - t.y) - e.b.r; if (e.type === 'mitm_phantom' && d >= K.range) continue; d -= e.focus ? 400 : 0; if (shown(e) && d < K.range && (e.type === 'mitm_phantom' && !phantom || (e.type === 'mitm_phantom') === phantom && d < bd)) { bd = d; best = e; phantom = e.type === 'mitm_phantom'; } }
    if (!best) { t.a = turn(t.a, t.m, 2 * DT); return; }
    t.a = turn(t.a, Math.atan2(best.b.y - t.y, best.b.x - t.x), 10 * DT);
    if (t.cd > 0) return;
    t.cd = K.every; t.fireT = 0;
    last = sim._zap(t.x, t.y, (t.lv > 1 ? K.n2 : K.n) + (t.def.kind === 'awk' && t.up > 0 ? A.awk.zap.more : 0), K.jump, sim._armDmg(t, K.dmg), K.decay, t.id, null, best);
    if (t.lv > 2 && last) sim._blasts.push({ x: last.b.x, y: last.b.y, r: K.burst, dmg: sim._armDmg(t, K.dmg), push: 60, kind: 'zap', src: t.id });
  };
  // 전기 내성: 정예·보스·무거운 적은 짧은 사이에 거듭 감전되면 덜 아프다. A.volt.sec 동안 감전되지 않으면 풀린다
  P._ground = function (e) {
    if (!(big(e) || e.elite || e.def.mass >= 8)) return 1;
    e.volt = this.time < e.voltT ? Math.min(A.volt.max, e.volt + 1) : 0; e.voltT = this.time + A.volt.sec;
    if (e.volt === A.volt.max && !e.earthed) { e.earthed = true; this._ev({ t: 'grounded', x: e.b.x, y: e.b.y, r: e.b.r, id: e.id }); } else if (!e.volt) e.earthed = false;
    return Math.pow(this.rule.volt || A.volt.keep, e.volt);
  };
  // from에서 시작해 가까운 적으로 n번까지. 차가운 적은 횟수를 쓰지 않고 더 아프다(한 적은 한 번만)
  P._zap = function (x, y, n, jump, dmg, decay, id, from, first) {
    var pts = [x, y], ids = [], seen = from ? [from] : [], i, e, d, bd, best, k = 1, cold, r, guard = 24, awk = id === 'awk_chain_lightning' && this.arm(id);
    while (n > 0 && guard-- > 0) {
      best = first || null; first = null; bd = jump;
      if (!best) for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (!shown(e) || seen.indexOf(e) >= 0) continue; d = hyp(e.b.x - x, e.b.y - y) - e.b.r; if (d < bd) { bd = d; best = e; } }
      if (!best) { // 옮겨 갈 적이 없으면 큰 적에게 되돌아간다
        e = seen[seen.length - 1]; if (e && !e.dead && e.def.mass >= 8 && n > 0) { this._hurt(e, dmg * k * A.zap.back * n * this._ground(e), { kind: 'zap', src: id }); pts.push(x + 26, y - 26, x, y); }
        break;
      }
      cold = best.chill > 25 || best.frozen > 0; seen.push(best); ids.push(best.id); x = best.b.x; y = best.b.y; pts.push(x, y);
      if ((id === 'weapon_chain_lightning' || awk) && best.type === 'mitm_phantom') this._mirrorHeat(best, A.zap.mirrorHeat);
      r = this._roll(dmg * k * (cold ? A.zap.cold : 1) * this._ground(best)); this._hurt(best, r.dmg, { crit: r.crit, kind: 'zap', src: id });
      if (awk && !big(best)) { best.stun = Math.max(best.stun, A.awk.zap.stun[awk.up] * (this.rule.stun || 1)); best.aimT = 0; }
      k *= decay; if (!cold) n--;
    }
    if (!ids.length) return null;
    this._ev({ t: 'zap', pts: pts, ids: ids, id: id, stun: !!awk });
    return best || seen[seen.length - 1];
  };

  // ── 유도 미사일·플라즈마 군집: 멀리 있는 적과 빠른 적을 쫓는다 ──
  STEP.weapon_homing_missile = STEP.awk_homing_missile = STEP.evo_plasma_swarm = function (t, dt, sim) {
    var evo = t.def.kind === 'evo', K = evo ? A.swarm : A.missile, l, i, n;
    t.cd = Math.max(-0.05, t.cd - dt);
    if (t.queue.length && (t.gap = (t.gap || 0) - dt) <= 0) { // 나가는 간격도 발사 주기와 같은 배수를 따른다
      t.gap = A.missile.gap; i = (t.spare || 0) / t.queue.length; if (i) t.spare -= i; // 대기열이 차서 못 넣은 발의 피해는 남은 발에 나눠 싣는다
      sim._launch(t, t.queue.shift(), sim._armDmg(t, K.dmg) * (1 + i), evo ? 'swarm' : t.lv > 2 ? 'split' : '');
    }
    if (t.cd > 0) return;
    l = sim._prey(t.x, t.y); if (!l.length) return;
    n = evo ? (t.up > 0 ? K.n2 : K.n) : (t.lv > 1 ? K.n2 : K.n) + (t.def.kind === 'awk' && t.up > 0 ? 2 : 0); t.cd = K.every;
    for (i = 0; i < n; i++) if (t.queue.length < A.missile.queue) t.queue.push(l[i % l.length].id); else t.spare = (t.spare || 0) + 1;
    t.a = Math.atan2(l[0].b.y - t.y, l[0].b.x - t.x);
  };
  // 멀거나 빠르거나 멀리서 쏘는 적부터. 이미 미사일이 충분히 간 적은 뒤로
  P._prey = function (x, y) {
    var self = this, w = {};
    this.missiles.forEach(function (m) { w[m.tid] = (w[m.tid] || 0) + m.dmg; });
    return this.enemies.filter(shown).map(function (e) {
      e._s = hyp(e.b.x - x, e.b.y - y) * 0.6 + hyp(e.b.vx, e.b.vy) * 0.9 + (e.def.range ? 260 : 0) + (e.elite ? 200 : 0) + (e.focus ? 5000 : 0) + (e === self.boss ? 150 : 0) - ((w[e.id] || 0) >= e.hp ? 1500 : 0);
      return e;
    }).sort(function (a, b) { return b._s - a._s || a.id - b.id; });
  };
  P._launch = function (t, tid, dmg, mode, x, y, a, src) {
    var kid = x !== undefined, s;
    if (!kid) { s = this.rand() < 0.5 ? -1 : 1; x = t.x; y = t.y; a = t.m + s * (0.25 + this.rand() * 0.5); t.fireT = 0; }
    src = t ? t.id : src || '';
    this.missiles.push({ x: x, y: y, px: x, py: y, a: a, v: A.missile.v0, tid: tid, dmg: dmg, life: A.missile.life, mode: mode, kid: kid, id: src, bounce: src === 'awk_homing_missile' });
    this._ev({ t: 'missile', x: x, y: y, a: a, tid: tid, mode: mode, kid: kid, arm: src });
  };
  P._stepMissiles = function () {
    var K = A.missile, i, j, m, e, q, a, d, l = this.missiles, hit;
    for (i = 0; i < l.length; i++) {
      m = l[i]; m.px = m.x; m.py = m.y; m.life -= DT; e = this._byId(m.tid);
      if (m.bounce && (!e || !shown(e))) { e = null; m.tid = 0; } // 표적을 잃은 반사 추적탄은 곧장 날아가 벽에서 돌아온다
      else if (!e || !shown(e)) { e = null; d = 1e9; for (j = 0; j < this.enemies.length; j++) { q = this.enemies[j]; a = hyp(q.b.x - m.x, q.b.y - m.y); if (shown(q) && a < d) { d = a; e = q; } } m.tid = e ? e.id : 0; }
      m.v = Math.min(K.v1, m.v + K.acc * DT);
      if (e) m.a = turn(m.a, Math.atan2(e.b.y - m.y, e.b.x - m.x), K.turn * (m.kid ? 1.6 : 1) * DT);
      m.x += Math.cos(m.a) * m.v * DT * (m.drift ? 0.65 : 1); m.y += Math.sin(m.a) * m.v * DT * (m.drift ? 0.65 : 1); hit = null;
      if (m.bounce && (Math.abs(m.x) >= C.WALL_X || Math.abs(m.y) >= C.WALL_Y)) this._rebound(m);
      for (j = 0; j < this.enemies.length && !hit; j++) { q = this.enemies[j]; if (!shown(q) || q.id !== m.tid && hyp(m.x, m.y) < 170) continue; if (hyp(q.b.x - m.x, q.b.y - m.y) < q.b.r + K.r) hit = q; }
      if (!hit && m.life > 0 && Math.abs(m.x) < C.WALL_X + 60 && Math.abs(m.y) < C.WALL_Y + 60) continue;
      m.life = 0; if (!hit) { this._ev({ t: 'missileEnd', x: m.x, y: m.y }); continue; }
      this._ev({ t: 'missileHit', x: m.x, y: m.y, r: K.blast, id: hit.id, mode: m.mode, kid: m.kid, arm: m.id });
      d = this._roll(m.dmg * (hit.chill > 25 || hit.frozen > 0 ? K.cold : 1)); this._hurt(hit, d.dmg, { x: m.x, y: m.y, crit: d.crit, kind: 'missile', src: m.id });
      this._blasts.push({ x: m.x, y: m.y, r: K.blast, dmg: m.dmg * K.splash, push: 110, kind: 'missile', skip: hit, src: m.id });
      if (m.mode === 'swarm') this._burn(m.x, m.y, (this.arm('evo_plasma_swarm') || { up: 0 }).up > 1 ? A.swarm.burn2 : A.swarm.burn, m.dmg / A.swarm.dmg * A.swarm.burn.dmg, m.id);
      else if (m.mode === 'split' && !m.kid) { q = this._prey(m.x, m.y); e = m.id === 'awk_homing_missile' && this.arm(m.id); d = K.kids + (e && e.up > 1 ? 1 : 0); for (j = 0; j < d && q.length; j++) this._launch(null, q[j % q.length].id, m.dmg * K.kid, '', m.x, m.y, m.a + (j === 2 ? Math.PI : (j ? 1 : -1) * 1.3), m.id); }
    }
    this.missiles = l.length ? this.missiles.filter(function (m) { return m.life > 0; }) : l;
  };

  P._rebound = function (m) {
    var side = Math.abs(m.x) >= C.WALL_X, nx = side ? -Math.sign(m.x) : 0, ny = side ? 0 : -Math.sign(m.y), i, e, d, best = 1e9;
    m.x = clamp(m.x, -C.WALL_X, C.WALL_X); m.y = clamp(m.y, -C.WALL_Y, C.WALL_Y); m.a = wrap(side ? Math.PI - m.a : -m.a);
    m.bounce = false; m.back = true; m.dmg *= A.awk.rebound.dmg; m.life = Math.max(m.life, A.awk.rebound.life); m.tid = 0;
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (!shown(e)) continue; d = hyp(e.b.x - m.x, e.b.y - m.y); if (d < best) { best = d; m.tid = e.id; } }
    this._ev({ t: 'bounce', x: m.x, y: m.y, nx: nx, ny: ny, arc: false, arm: m.id });
  };

  // ── 냉각포: 냉기를 부채꼴로 뿜는다 ──
  STEP.weapon_cryo_cannon = STEP.awk_cryo_cannon = function (t, dt, sim) {
    var K = A.cryo, R = t.lv > 1 ? K.range2 : K.range, d = sim._dense(t.x, t.y, R, 100), i, e, a, q;
    for (i = 0, q = sim.world.shots; i < q.length; i++) if (q[i].ud.side === 'foe' && !q[i].ud.cold && hyp(q[i].x - t.x, q[i].y - t.y) < R) { q[i].ud.cold = true; q[i].ud.dmg *= K.shot.dmg; q[i].vx *= K.shot.slow; q[i].vy *= K.shot.slow; }
    t.on = !!d; if (!d) { t.a = turn(t.a, t.m, 2 * DT); return; }
    t.a = turn(t.a, Math.atan2(d.y - t.y, d.x - t.x), K.turn * DT); t.fireT = 0;
    if ((t.tick -= dt) > 0) return;
    t.tick += K.tick; q = sim._armDmg(t, K.dmg);
    for (i = 0; i < sim.enemies.length; i++) {
      e = sim.enemies[i]; if (!shown(e)) continue;
      a = Math.atan2(e.b.y - t.y, e.b.x - t.x); d = hyp(e.b.x - t.x, e.b.y - t.y);
      if (d - e.b.r > R || Math.abs(wrap(a - t.a)) > K.arc + e.b.r / Math.max(40, d)) continue;
      sim._chill(e, K.chill * (1.25 - 0.5 * d / R)); if (t.lv > 2) e.frost = true; if (t.def.kind === 'awk') sim._rime(t, e, q); sim._hurt(e, q, { kind: 'frost', src: t.id });
    }
    sim._ev({ t: 'frost', x: t.x, y: t.y, a: t.a, arc: K.arc, r: R, id: t.id });
  };

  // 빙결 순환포: 거리나 무게와 상관없이 맞은 횟수로 얼고, 언 동안에도 쌓여 빙결이 이어진다. 얼 때마다 옆으로 번진다
  P._rime = function (t, e, dmg) {
    var K = A.awk.rime, i, q, r = K.r * (t.up > 1 ? 1.5 : 1);
    e.rime = e.rimeT > this.time ? (e.rime || 0) + 1 : 1; e.rimeT = this.time + K.sec;
    if (e.dead || e.rime < (t.up > 0 ? K.need2 : K.need)) return;
    e.rime = 0;
    if (big(e)) { e.chill = 100; this._hurt(e, dmg * K.burst, { kind: 'frost', src: t.id }); }
    else if (e.frozen > 0) e.frozen = Math.max(e.frozen, A.chill.freeze);
    else this._freeze(e, A.chill.freeze);
    for (i = 0; i < this.enemies.length; i++) { q = this.enemies[i]; if (q !== e && shown(q) && hyp(q.b.x - e.b.x, q.b.y - e.b.y) < r + q.b.r) this._chill(q, K.chill * (t.up > 1 ? 2 : 1)); }
  };

  // ── EMP 포·아크 폭풍: 떼 한가운데 장판을 깐다 ──
  STEP.weapon_emp_cannon = STEP.awk_emp_cannon = STEP.evo_arc_storm = function (t, dt, sim) {
    var evo = t.def.kind === 'evo', K = evo ? A.storm : A.emp, d, i, n = evo ? (t.up > 1 ? 2 : 1) : t.lv > 2 ? K.n3 + (t.def.kind === 'awk' && t.up > 1 ? 1 : 0) : 1, boss = !evo && sim.boss && !sim.boss.dead && shown(sim.boss) ? sim.boss : null;
    if ((t.cd -= dt) > 0) return;
    for (i = 0; i < n; i++) {
      // 보스가 있으면 장판 둘 가운데 하나(하나뿐이면 두 번에 한 번)는 보스에게 깐다
      d = boss && (n > 1 ? i === 1 : (t.turn = !t.turn)) ? { e: boss, x: boss.b.x, y: boss.b.y } : sim._dense(t.x, t.y, 900, 130, i ? t.last : null, evo ? 'storm' : null); if (!d) { if (i) break; t.cd = 0.1; return; }
      t.last = { x: d.x, y: d.y }; t.cd = !evo && t.lv > 2 ? K.every3 : K.every; t.fireT = 0; t.a = Math.atan2(d.y - t.y, d.x - t.x);
      sim.shells.push({ x0: t.x, y0: t.y, x: t.x, y: t.y, x2: clamp(d.x + d.e.b.vx * A.emp.fly * 0.8, -C.WALL_X, C.WALL_X), y2: clamp(d.y + d.e.b.vy * A.emp.fly * 0.8, -C.WALL_Y, C.WALL_Y), t: 0, kind: evo ? 'storm' : 'emp', dmg: sim._armDmg(t, K.dmg), wide: evo ? t.up > 0 : t.lv > 1, stun: t.def.kind === 'awk' ? A.awk.shove.stun : 1, soft: !!boss && d.e === boss && !!(sim.rule.emp && sim.rule.emp.soft), src: t.id, shove: t.def.kind === 'awk' ? (t.up > 0 ? A.awk.shove.v2 : A.awk.shove.v) : 0 });
      sim._ev({ t: 'empShell', x: t.x, y: t.y, x2: d.x, y2: d.y, dur: A.emp.fly, evo: evo, arm: t.id });
    }
  };
  P._stepShells = function () {
    var l = this.shells, i, s, k;
    for (i = 0; i < l.length; i++) {
      s = l[i]; s.t += DT; k = Math.min(1, s.t / A.emp.fly); s.x = s.x0 + (s.x2 - s.x0) * k; s.y = s.y0 + (s.y2 - s.y0) * k;
      if (k >= 1 && s.shove) this._shove(s.x, s.y, A.emp.r2 * A.awk.shove.r, s.shove, s.src);
      if (k >= 1) { this._field(s.kind, s.x, s.y, s.kind === 'storm' ? A.storm : A.emp, s.dmg, s.wide, s.soft, s.src); this.fields[this.fields.length - 1].hold = s.stun || 1; }
    }
    if (l.length) this.shells = l.filter(function (s) { return s.t < A.emp.fly; });
  };

  // 밀어내는 EMP: 장판이 터질 때 적을 코어에서 먼 쪽으로 밀고 그 안의 적 탄을 지운다. 무거운 적은 덜 밀린다
  P._shove = function (x, y, r, v, src) {
    var i, e, d, j, s = this.world.shots;
    for (i = 0; i < this.enemies.length; i++) {
      e = this.enemies[i]; if (!shown(e) || e.def.block || hyp(e.b.x - x, e.b.y - y) > r + e.b.r) continue;
      d = hyp(e.b.x, e.b.y) || 1; j = v * Math.sqrt(e.b.m) * (big(e) ? 0.3 : 1);
      this.world.impulse(e.b, e.b.x / d * j, e.b.y / d * j); if (e !== this.boss) e.recoil = Math.max(e.recoil, 0.7);
    }
    for (i = 0; i < s.length; i++) if (s[i].ud.side === 'foe' && s[i].life > 0 && hyp(s[i].x - x, s[i].y - y) < r) { s[i].life = 0; this._ev({ t: 'fizzle', x: s[i].x, y: s[i].y }); }
    this._ev({ t: 'pulse', x: x, y: y, r: r, kind: 'card', arm: src });
  };

  // ── 장판: burn(불길) emp(고리) storm(번개 구름) ──
  P._field = function (kind, x, y, K, dmg, wide, soft, src) { // soft: 보스 발밑에 깐 장판. 보스가 쏘는 탄을 나오자마자 지우지 않는다
    var R = wide ? K.r2 : K.r;
    this.fields.push({ kind: kind, x: x, y: y, r: kind === 'emp' ? K.r0 : R, R: R, t: 0, dur: K.dur, tick: 0, dmg: dmg, hit: {}, n: ++this._fid, soft: !!soft, src: src });
    this._ev({ t: 'field', kind: kind, x: x, y: y, r: R, dur: K.dur, n: this._fid, arm: src });
  };
  // 군집의 불길: 상한이면 가장 오래된 것을 거두고, 거기서 더 나올 피해를 새 불길에 싣는다
  P._burn = function (x, y, K, dmg, src) {
    var own = this.fields.filter(function (f) { return f.kind === 'burn' && f.src === src; }), old = own[0], every = A.plasma.burn.every;
    if (own.length >= A.swarm.fields) {
      if (old.dur - old.t > old.tick) dmg += old.dmg * (Math.floor((old.dur - old.t - Math.max(0, old.tick)) / every) + 1) / (Math.floor(K.dur / every) + 1);
      this.fields.splice(this.fields.indexOf(old), 1); this._ev({ t: 'fieldEnd', kind: old.kind, x: old.x, y: old.y, r: old.r, n: old.n });
    }
    this._field('burn', x, y, K, dmg, false, false, src);
  };
  P._stepFields = function () {
    var l = this.fields, i, j, f, e, d, s, q, K;
    for (i = 0; i < l.length; i++) {
      f = l[i]; f.t += DT; f.tick -= DT;
      if (f.kind === 'emp') {
        f.r = A.emp.r0 + (f.R - A.emp.r0) * Math.min(1, f.t / A.emp.grow);
        if (!f.soft) for (s = this.world.shots, j = 0; j < s.length; j++) if (s[j].ud.side === 'foe' && s[j].life > 0 && hyp(s[j].x - f.x, s[j].y - f.y) < f.r) { s[j].life = 0; this._ev({ t: 'fizzle', x: s[j].x, y: s[j].y }); }
      }
      for (j = 0; j < this.enemies.length; j++) {
        e = this.enemies[j]; if (!shown(e)) continue; d = hyp(e.b.x - f.x, e.b.y - f.y); if (d > f.r + e.b.r * 0.6) continue;
        if (f.mire) e.muck = 0.1;
        if (f.kind === 'emp') {
          e.muck = 0.1; // 장판 위에서는 느리다
          if (f.hit[e.id]) { if (e.def.boss && f.t >= f.hit[e.id]) { f.hit[e.id] = f.t + A.emp.pulse; this._hurt(e, f.dmg * A.emp.boss * (this.rule.emp ? this.rule.emp.boss : 1), { kind: 'empfield', src: f.src }); } continue; }
          f.hit[e.id] = f.t + A.emp.pulse;
          if (e.shield > 0) { e.shield = 0; this._ev({ t: 'shieldBreak', x: e.b.x, y: e.b.y, id: e.id, r: e.b.r }); }
          if (!big(e)) { e.stun = Math.max(e.stun, A.emp.stun * (f.hold || 1) * (this.rule.stun || 1)); e.aimT = 0; }
          e.jam = A.jam.sec; this._hurt(e, f.dmg, { kind: 'empfield', src: f.src });
        }
      }
      if (f.kind !== 'emp' && f.tick <= 0) {
        K = f.kind === 'storm' ? A.storm : A.plasma.burn; f.tick += K.tick || K.every;
        q = this.enemies.filter(function (e) { return shown(e) && hyp(e.b.x - f.x, e.b.y - f.y) < f.r + e.b.r * 0.6; });
        if (f.kind === 'storm') {
          q.sort(function (a, b) { return (f.hit[a.id] || 0) - (f.hit[b.id] || 0) || a.id - b.id; }); q.length = Math.min(q.length, K.n); s = [];
          for (j = 0; j < q.length; j++) { e = q[j]; f.hit[e.id] = (f.hit[e.id] || 0) + 1; s.push(e.b.x, e.b.y); if (e.shield > 0) { e.shield = 0; this._ev({ t: 'shieldBreak', x: e.b.x, y: e.b.y, id: e.id, r: e.b.r }); } if (!big(e)) e.stun = Math.max(e.stun, K.stun); e.jam = 0.5; this._hurt(e, f.dmg * (e.chill > 25 ? A.zap.cold : 1), { kind: 'zap', src: f.src }); }
          if (s.length) this._ev({ t: 'stormTick', x: f.x, y: f.y, r: f.r, pts: s, n: f.n });
        } else for (j = 0; j < q.length; j++) this._hurt(q[j], f.dmg, { kind: 'burn', src: f.src });
      }
    }
    if (l.length) this.fields = l.filter(function (f) { if (f.t < f.dur) return true; this._ev({ t: 'fieldEnd', kind: f.kind, x: f.x, y: f.y, r: f.r, n: f.n }); return false; }, this);
  };

  STEP.weapon_mine = STEP.awk_mine = STEP.evo_hunter_mine = function (t, dt, sim) {
    var hunter = t.id === 'evo_hunter_mine', target, n, i, a, r, x, y, list, chosen, old, cap = sim._syLevel('swarm') ? 32 : 24;
    if ((t.cd -= dt) > 0 || hunter && sim.mines.length >= cap && !t.over) return;
    target = sim._dangerTarget(0, 0, 500) || (sim._syLevel('swarm') >= 2 ? sim._swarmTarget() : sim._prey(t.x, t.y)[0]); if (!target) return;
    n = hunter ? 2 + (t.up > 0 ? 1 : 0) : t.lv > 1 ? A.mine.n2 : A.mine.n;
    t.cd = hunter ? 2.4 : A.mine.every; t.fireT = 0;
    if (t.over && sim.mines.length >= cap && PG.Evolve.spill(t, sim.mines, sim._armDmg(t, 2) * n)) return;
    list = hunter ? [] : [target].concat(sim._prey(t.x, t.y).filter(function (e) { return e !== target; })); chosen = [];
    for (i = 0; i < n && (hunter ? sim.mines.length < cap : true); i++) {
      if (!hunter) {
        target = list.find(function (e) {
          var px = e.b.x + e.b.vx * 0.8, py = e.b.y + e.b.vy * 0.8, pr = Math.min(500, Math.max(90, hyp(px, py))), pa = Math.atan2(py, px);
          return chosen.indexOf(e) < 0 && hyp(e.b.x, e.b.y) >= 90 && sim.mines.filter(function (m) { return hyp(m.x - Math.cos(pa) * pr, m.y - Math.sin(pa) * pr) < 90; }).length < 2;
        });
        if (!target) break;
        chosen.push(target);
      }
      x = target.b.x + target.b.vx * (hunter ? 0.5 : 0.8); y = target.b.y + target.b.vy * (hunter ? 0.5 : 0.8);
      a = Math.atan2(y, x) + (hunter ? (i - (n - 1) / 2) * 0.16 : 0); r = Math.min(500, Math.max(hunter ? 160 : 90, hyp(x, y)));
      if (!hunter && sim.mines.length >= cap) { old = sim.mines.shift(); sim._ev({ t: 'mineEnd', x: old.x, y: old.y, n: old.n }); }
      sim.mines.push({ n: ++sim._fid, x: Math.cos(a) * r, y: Math.sin(a) * r, px: Math.cos(a) * r, py: Math.sin(a) * r, life: 12, dmg: sim._armDmg(t, 2), hunter: hunter, reach: hunter && t.up > 1 ? 300 : 190, chain: hunter || t.lv > 2, src: t.id, shock: t.def.kind === 'awk' ? t.up + 1 : 0 });
      sim._ev({ t: 'minePlace', x: Math.cos(a) * r, y: Math.sin(a) * r, id: t.id, n: sim._fid });
    }
  };
  STEP.weapon_disc = STEP.awk_disc = function (t, dt, sim) {
    var awk = t.def.kind === 'awk', K = A.awk.disc, reach = awk ? K.reach : 650, i, j, k, n, a, e, d, half, angle, line, score, danger, best = -1, bestDanger = -1, width = t.lv > 2 ? 28 : 18;
    if ((t.cd -= dt) > 0 || sim.discs.length >= 12 && !t.over) return;
    if (sim.discs.length >= 12) { t.cd = 2; PG.Evolve.spill(t, sim.discs, sim._armDmg(t, 0.9) * (awk && t.up > 0 ? 3 : 2)); return; }
    for (i = 0; i < sim.enemies.length; i++) {
      e = sim.enemies[i]; if (!shown(e)) continue; d = hyp(e.b.x - t.x, e.b.y - t.y); if (d > reach + e.b.r + width) continue;
      angle = Math.atan2(e.b.y - t.y, e.b.x - t.x); half = Math.asin(Math.min(1, (e.b.r + width) / Math.max(d, 1))) * 0.99999;
      for (n = -1; n <= 1; n++) {
        j = awk ? n < 0 ? 0 : n ? 1 : -1 : n; // 회전날은 멀리 가므로 같은 수면 가운데를 겨눈다
        line = sim._onLine(t.x, t.y, angle + j * half, reach, width); score = line.length; danger = 0;
        for (k = 0; k < line.length; k++) if (line[k].e.type === 'logic_bomb' || line[k].e.type === 'mitm_phantom') danger++;
        if (score > best || score === best && danger > bestDanger) { best = score; bestDanger = danger; a = angle + j * half; }
      }
    }
    if (!(best > 0)) return;
    t.a = a; t.cd = 2; t.fireT = 0; n = awk && t.up > 0 ? 3 : t.lv > 1 ? 2 : 1;
    for (i = 0; i < n && sim.discs.length < 12; i++) {
      sim.discs.push({ n: ++sim._fid, x: t.x, y: t.y, px: t.x, py: t.y, ox: t.x, oy: t.y, a: a + (i > 1 ? 0.12 : i ? -0.12 : 0), age: 0, dmg: sim._armDmg(t, 0.9), r: awk ? t.up > 1 ? K.r2 : K.r : t.lv > 2 ? 36 : 28, bend: t.lv > 2 && i ? i > 1 ? -55 : 55 : 0, hits: [{}, {}], src: t.id, span: awk ? K.span : 0.7, ramp: awk ? K.ramp : 0, cut: 0 });
      sim._ev({ t: 'discLaunch', x: t.x, y: t.y, a: a + (i > 1 ? 0.12 : i ? -0.12 : 0), id: t.id, n: sim._fid });
    }
  };
  STEP.weapon_gatling = STEP.awk_gatling = function (t, dt, sim) {
    var awk = t.def.kind === 'awk', K = A.awk.twin, keep = awk && t.up > 1 ? 1 : t.lv > 2 ? 0.5 : 0, side, ox, oy, target = sim._byId(t.tid), priority = sim._dangerTarget(t.x, t.y, 1000), list, r, a, hits, i;
    if (priority && priority !== target) { target = priority; t.tid = target.id; t.heat *= keep; }
    if (!target || !shown(target) || hyp(target.b.x - t.x, target.b.y - t.y) - target.b.r > 1000) { list = sim._prey(t.x, t.y).filter(function (e) { return hyp(e.b.x - t.x, e.b.y - t.y) - e.b.r <= 1000; }); target = list[0]; if (!target) { t.heat = 0; t.tid = 0; return; } t.tid = target.id; t.heat *= keep; }
    t.heat = Math.min(t.lv > 2 ? 4 : 3, t.heat + dt); t.a = a = Math.atan2(target.b.y - t.y, target.b.x - t.x);
    if ((t.cd -= dt) > 0) return;
    t.cd = Math.max(A.gatling.fastest, A.gatling.start - t.heat * A.gatling.ramp); t.fireT = 0;
    for (side = awk ? -1 : 0; side < 2; side += 2) { ox = -Math.sin(a) * K.gap * side; oy = Math.cos(a) * K.gap * side;
    hits = sim._onLine(t.x + ox, t.y + oy, a, 1000, awk ? K.w : 3).slice(0, awk ? t.up > 0 ? K.pierce2 : K.pierce : t.lv > 2 ? 3 : t.lv > 1 ? 2 : 1);
    for (i = 0; i < hits.length; i++) { r = sim._roll(sim._armDmg(t, 0.23) * (hits[i].e.jam > 0 ? 1.3 : 1)); sim._hurt(hits[i].e, r.dmg, { crit: r.crit, kind: 'gatling', src: t.id }); }
    sim._ev({ t: 'gatlingShot', x: t.x + ox, y: t.y + oy, x2: target.b.x + ox, y2: target.b.y + oy, id: t.id }); }
  };
  STEP.evo_blade_storm = function (t, dt, sim) {
    var n = t.up > 0 ? 4 : 3, max = t.up > 1 ? 520 : 430, i, j, a, x, y, radius, e, r, blade;
    t.a += dt * 4; t.phase = (t.phase || 0) + dt * TAU / 2.5; t.blades = t.blades || [];
    for (i = 0; i < n; i++) {
      a = t.a + i * TAU / n; radius = 140 + (max - 140) * (0.5 - 0.5 * Math.cos(t.phase + i * TAU / n)); x = Math.cos(a) * radius; y = Math.sin(a) * radius;
      blade = t.blades[i]; if (!blade) blade = t.blades[i] = { x: x, y: y, px: x, py: y }; else { blade.px = blade.x; blade.py = blade.y; blade.x = x; blade.y = y; }
      blade.a = a; blade.r = radius;
    }
    for (i = 0; i < n; i++) { blade = t.blades[i]; x = blade.x; y = blade.y;
      for (j = 0; j < sim.enemies.length; j++) { e = sim.enemies[j]; if (!shown(e) || hyp(e.b.x - x, e.b.y - y) > e.b.r + 30) continue; e.bladeNext = e.bladeNext || []; if (e.bladeNext[i] > sim.time) continue; e.bladeNext[i] = sim.time + 0.25; r = sim._roll(sim._armDmg(t, 4.1)); sim._hurt(e, r.dmg, { crit: r.crit, kind: 'blade', src: t.id }); }
    }
    if ((t.cd -= dt) > 0) return; t.cd = 0.25;
    for (i = 0; i < n; i++) { blade = t.blades[i]; sim._ev({ t: 'bladeOrbit', x: blade.x, y: blade.y, a: blade.a, id: t.id, index: i }); }
  };
  STEP.weapon_nanite = STEP.awk_nanite = function (t, dt, sim) {
    var awk = t.def.kind === 'awk', others, list, priority, i, j, e, r, cap;
    if ((t.cd -= dt) > 0) return;
    list = sim._prey(t.x, t.y); priority = sim._dangerTarget(t.x, t.y, 1600); if (priority) list = [priority].concat(list.filter(function (e) { return e !== priority; })); others = list; list = list.slice(0, awk ? A.awk.nano.sick[t.up] : t.lv > 1 ? 2 : 1); if (!list.length) return;
    t.cd = 1.5; t.fireT = 0;
    for (i = 0; i < list.length; i++) { e = list[i]; e.nanoUntil = sim.time + 6; e.nanoDmg = sim._armDmg(t, 0.8); e.nanoCount = t.lv > 2 ? 2 : 1; e.nanoSrc = t.id; r = sim._roll(e.nanoDmg); sim._hurt(e, r.dmg, { crit: r.crit, kind: 'nanite', src: t.id }); sim._ev({ t: 'nanoInfect', x: e.b.x, y: e.b.y, id: e.id, arm: t.id });
      if (!awk && e.def.mass >= 8 && !e.dead) { cap = sim._syLevel('swarm') ? 28 : 20; for (j = 0; j < (t.lv > 1 ? 2 : 1); j++) { if (sim.nanobots.length >= cap) { PG.Evolve.spill(t, sim.nanobots, e.nanoDmg); continue; } sim.nanobots.push({ n: ++sim._fid, x: t.x, y: t.y, px: t.x, py: t.y, life: 5, dmg: e.nanoDmg, src: t.id, tid: e.id }); sim._ev({ t: 'nanoSpawn', n: sim._fid, x: t.x, y: t.y, arm: t.id }); } }
    }
    if (awk) sim._scatter(t, others);
  };
  // 분산 나노 편대: 감염시킨 적 다음 차례의 적부터 한 기씩 나눠 맡긴다
  P._scatter = function (t, targets) {
    var cap = this._syLevel('swarm') ? 28 : 20, n = A.awk.nano.bots[t.up], i, e, live = targets.filter(function (q) { return !q.dead; }), from = Math.min(A.awk.nano.sick[t.up], Math.max(0, live.length - n));
    for (i = 0; i < n && live.length; i++) {
      if (this.nanobots.length >= cap) { PG.Evolve.spill(t, this.nanobots, this._armDmg(t, 0.8)); continue; }
      e = live[(from + i) % live.length];
      this.nanobots.push({ n: ++this._fid, x: t.x, y: t.y, px: t.x, py: t.y, life: 5, dmg: this._armDmg(t, 0.8), src: t.id, tid: e.id, scatter: true }); this._ev({ t: 'nanoSpawn', n: this._fid, x: t.x, y: t.y, arm: t.id });
    }
  };
  STEP.evo_black_fog = function (t, dt, sim) {
    var target;
    if ((t.cd -= dt) > 0 || sim.fogs.length >= 6 && !t.over) return;
    if (sim.fogs.length >= 6) { t.cd = 3; PG.Evolve.spill(t, sim.fogs, sim._armDmg(t, 0.3)); return; }
    target = sim._dense(t.x, t.y, 900, 140); if (!target) return;
    t.cd = 3; t.fireT = 0;
    sim.fogs.push({ n: ++sim._fid, x: target.x, y: target.y, r: t.up > 0 ? 180 : 130, life: 6, tick: 0, dmg: sim._armDmg(t, 0.3), spread: t.up > 1, src: t.id });
    sim._ev({ t: 'fogPlace', n: sim._fid, x: target.x, y: target.y, r: t.up > 0 ? 180 : 130 });
  };
  STEP.weapon_bulwark = STEP.awk_bulwark = STEP.evo_aegis = function (t, dt, sim) {
    var evo = t.id === 'evo_aegis', awk = t.def.kind === 'awk', M = A.awk.mirror, range = evo ? A.aegis.absorbRange : awk ? t.up > 0 ? M.r2 : M.r : t.lv > 1 ? 220 : 170, limited = evo && A.aegis.absorbMax > 0, p, i, target, a, list, e, r, weak = false, power = 1, reserve = false, emergency = false, dist, falloff;
    t.charge = Math.min(4, t.charge + dt * (evo ? A.aegis.chargeRate : 0.8) / (evo ? A.aegis.chargeTime : 1));
    if (limited) { if (t.absorb == null) t.absorb = A.aegis.absorbMax; t.absorb = Math.min(A.aegis.absorbMax, t.absorb + dt * A.aegis.absorbRefill); }
    for (i = 0; i < sim.world.shots.length; i++) { p = sim.world.shots[i]; if (p.life > 0 && p.ud.side === 'foe' && hyp(p.x, p.y) <= range && (!limited || t.absorb >= 1)) { if (awk) sim._sendBack(t, p); else p.life = 0; if (limited) { t.absorb--; if (t.absorb < 1) sim._ev({ t: 'bulwarkEmpty', id: t.id }); } t.charge = Math.min(4, t.charge + 0.6 / (evo ? A.aegis.chargeTime : 1)); sim._ev({ t: 'bulwarkAbsorb', x: p.x, y: p.y, id: t.id }); } }
    if (awk && (t.shoveT = (t.shoveT || 0) - dt) <= 0 && sim.enemies.some(function (q) { return shown(q) && hyp(q.b.x, q.b.y) - q.b.r < M.near; })) {
      t.shoveT = t.up > 1 ? M.every2 : M.every; sim._push(M.wide, M.push, sim._armDmg(t, M.hit), t.id); sim._ev({ t: 'aegisPulse', x: 0, y: 0, r: M.wide, id: t.id, weak: true });
    }
    if (evo && t.charge >= 1 && t.charge < 4 - 1e-9) {
      range = t.up > 0 ? A.aegis.r2 : A.aegis.r;
      for (i = 0; i < sim.enemies.length; i++) { e = sim.enemies[i]; if (!shown(e) || e.type !== 'logic_bomb') continue; dist = hyp(e.b.x, e.b.y); if (dist < 500) reserve = true; if (dist < range && e.clock !== undefined && e.clock <= 2.5 && !(e.jam > 0)) emergency = true; }
      weak = emergency || !reserve && sim.enemies.filter(function (q) { return shown(q) && hyp(q.b.x, q.b.y) < 180; }).length >= 3;
    }
    if (t.charge < 4 - 1e-9 && !weak) return;
    e = !evo && sim._dangerTarget(t.x, t.y, 1100, true); target = e ? { e: e, x: e.b.x, y: e.b.y } : sim._dense(t.x, t.y, 1100, 150); if (!target) return;
    power = weak ? t.charge / 4 : 1; t.charge = 0; t.fireT = 0;
    if (evo) {
      range = t.up > 0 ? A.aegis.r2 : A.aegis.r; sim._push(range, 280 * power * A.aegis.pulseDefense, sim._armDmg(t, 3) * power, t.id);
      for (i = 0; i < sim.enemies.length; i++) { e = sim.enemies[i]; if (!shown(e) || (dist = hyp(e.b.x, e.b.y)) >= range) continue; if (emergency && e.type === 'logic_bomb' && e.clock !== undefined && e.clock <= 2.5 && !(e.jam > 0)) { falloff = Math.max(0.25, 1 - Math.max(0, dist - e.b.r) / range); if (dist > 1e-9) sim.world.impulse(e.b, e.b.x / dist * 280 * (1 - power) * falloff * A.aegis.pulseDefense, e.b.y / dist * 280 * (1 - power) * falloff * A.aegis.pulseDefense); e.jam = Math.max(e.jam || 0, (t.up > 1 ? 4 : 2) * A.aegis.pulseDefense); } else e.jam = Math.max(e.jam || 0, (t.up > 1 ? 4 : 2) * power * A.aegis.pulseDefense); }
      sim._ev({ t: 'aegisPulse', x: 0, y: 0, r: range, id: t.id, weak: weak });
    } else {
      a = Math.atan2(target.y - t.y, target.x - t.x); t.a = a; list = sim._onLine(t.x, t.y, a, 1100, t.lv > 2 ? 160 : 100);
      for (i = 0; i < list.length; i++) { e = list[i].e; r = sim._roll(sim._armDmg(t, 4)); sim._hurt(e, r.dmg, { crit: r.crit, kind: 'bulwark', src: t.id }); }
      sim._ev({ t: 'bulwarkFire', x: t.x, y: t.y, x2: target.x, y2: target.y, id: t.id });
    }
  };
  // 반사 축전막: 막은 탄을 없애지 않고 가장 가까운 적에게 돌려보낸다
  P._sendBack = function (t, p) {
    var M = A.awk.mirror, i, e, d, bd = 1e9, best = null, a = Math.atan2(p.y, p.x), v = Math.max(420, hyp(p.vx, p.vy) * M.speed);
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (!shown(e)) continue; d = hyp(e.b.x - p.x, e.b.y - p.y); if (d < bd) { bd = d; best = e; } }
    if (best) a = Math.atan2(best.b.y - p.y, best.b.x - p.x);
    p.ud = { side: 'ally', kind: p.ud.kind, dmg: this._armDmg(t, M.dmg), crit: false, tid: 0, back: true, src: t.id };
    p.mask = FOES; p.arcMask = 0; p.life = Math.max(p.life, 3); p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
  };
  P._newWeaponDeath = function (e) {
    var i, f, count;
    if (!(e.nanoUntil > this.time)) return;
    for (i = 0; i < this.fogs.length; i++) { f = this.fogs[i]; if (hyp(e.b.x - f.x, e.b.y - f.y) < f.r) f.r = Math.min(260, f.r + 12); }
    count = e.nanoCount || 1;
    for (i = 0; i < count; i++) { if (this.nanobots.length >= (this._syLevel('swarm') ? 28 : 20)) { PG.Evolve.spill(this.arm(e.nanoSrc), this.nanobots, e.nanoDmg || 0); continue; } this.nanobots.push({ n: ++this._fid, x: e.b.x, y: e.b.y, px: e.b.x, py: e.b.y, life: 5, dmg: e.nanoDmg || this.damage(), src: e.nanoSrc }); this._ev({ t: 'nanoSpawn', n: this._fid, x: e.b.x, y: e.b.y, arm: e.nanoSrc }); }
  };
  // 추적 지뢰망: 터진 둘레의 적을 잠깐 묶는다
  P._snare = function (m, r) {
    var i, e;
    if (!A.hunter.stun) return;
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (shown(e) && !big(e) && hyp(e.b.x - m.x, e.b.y - m.y) < r + e.b.r) { e.stun = Math.max(e.stun, A.hunter.stun); e.aimT = 0; } }
  };
  P._untaken = function (m) {
    var taken = {}, i, e, d, best = 0, bd = 1e9;
    for (i = 0; i < this.nanobots.length; i++) if (this.nanobots[i] !== m && this.nanobots[i].scatter && this.nanobots[i].life > 0) taken[this.nanobots[i].tid] = true;
    for (i = 0; i < this.enemies.length; i++) { e = this.enemies[i]; if (!shown(e) || taken[e.id]) continue; d = hyp(e.b.x - m.x, e.b.y - m.y); if (d < bd) { bd = d; best = e.id; } }
    return best;
  };
  P._mineShock = function (m) {
    if (!m.shock) return;
    var K = A.awk.shock, r = m.shock > 1 ? K.r2 : K.r;
    this._blasts.push({ x: m.x, y: m.y, r: r, dmg: m.dmg * K.dmg, push: K.push, kind: 'mine', src: m.src });
    this._ev({ t: 'shock', x: m.x, y: m.y, r: r, arm: m.src });
  };
  P._stepNewWeapons = function () {
    var i, j, k, q, m, e, f, best, danger, d, dist, leg, r, x, y, bend, assigned = [];
    for (i = 0; i < this.mines.length; i++) {
      m = this.mines[i]; if (m.life <= 0) continue; m.px = m.x; m.py = m.y; m.life -= DT; best = null; dist = m.reach;
      for (j = 0; j < this.enemies.length; j++) { e = this.enemies[j]; if (!shown(e)) continue; d = hyp(e.b.x - m.x, e.b.y - m.y); if (d < dist) { best = e; dist = d; } }
      if (m.hunter && this._syLevel('swarm') >= 2) { e = this._swarmTarget(); if (e && assigned.indexOf(e.id) < 0 && hyp(e.b.x - m.x, e.b.y - m.y) < m.reach) { best = e; dist = hyp(e.b.x - m.x, e.b.y - m.y); } }
      if (m.hunter && best && assigned.indexOf(best.id) >= 0) {
        q = null; d = m.reach;
        for (j = 0; j < this.enemies.length; j++) { e = this.enemies[j]; if (!shown(e) || assigned.indexOf(e.id) >= 0) continue; k = hyp(e.b.x - m.x, e.b.y - m.y); if (k < d) { q = e; d = k; } }
        if (q) { best = q; dist = d; }
      }
      if (m.hunter && best) assigned.push(best.id);
      if (m.hunter && best && dist > 1) { m.x += (best.b.x - m.x) / dist * 180 * DT; m.y += (best.b.y - m.y) / dist * 180 * DT; }
      if (best && dist < best.b.r + (m.hunter ? 24 : 40)) { m.life = 0; if (m.hunter && best.type === 'mitm_phantom') this._mirrorHeat(best, A.hunter.mirrorHeat); r = this._roll(m.dmg * (!m.hunter && best.def.boss ? A.mine.boss : 1) * (best.chill > 25 || best.frozen > 0 ? 1.4 : 1)); this._hurt(best, r.dmg, { crit: r.crit, kind: 'mine', src: m.src }); this._blasts.push({ x: m.x, y: m.y, r: m.hunter ? 320 : m.chain ? 130 : 90, dmg: m.dmg * 0.6, push: 100, kind: 'mine', skip: best, src: m.src }); this._ev({ t: 'mineHit', x: m.x, y: m.y, r: m.hunter ? 320 : m.chain ? 130 : 90, id: best.id, n: m.n, hunter: !!m.hunter, arm: m.src }); this._mineShock(m); if (m.hunter) this._snare(m, 320); }
      if (m.life === 0 && best && (m.chain || m.hunter)) for (k = 0; k < this.mines.length; k++) { q = this.mines[k]; if (q === m || q.life <= 0 || hyp(q.x - m.x, q.y - m.y) > (m.shock > 2 ? A.awk.shock.chain2 : A.awk.shock.chain)) continue; q.life = 0; this._blasts.push({ x: q.x, y: q.y, r: 90, dmg: q.dmg * 0.6, push: 100, kind: 'mine', src: q.src }); this._ev({ t: 'mineHit', x: q.x, y: q.y, r: 90, id: best.id, n: q.n, hunter: !!q.hunter, arm: q.src }); this._mineShock(q); }
      if (m.life < 0) this._ev({ t: 'mineEnd', x: m.x, y: m.y, n: m.n });
    }
    this.mines = this.mines.filter(function (q) { return q.life > 0; });
    for (i = 0; i < this.discs.length; i++) {
      m = this.discs[i]; m.px = m.x; m.py = m.y; m.age += DT; q = m.span || 0.7; leg = m.age < q ? 0 : 1; d = leg ? Math.max(0, q * 2 - m.age) : m.age; bend = m.bend * Math.sin(Math.PI * Math.min(1, m.age / (q * 2))); x = m.ox + Math.cos(m.a) * d * 930 - Math.sin(m.a) * bend; y = m.oy + Math.sin(m.a) * d * 930 + Math.cos(m.a) * bend; m.x = x; m.y = y;
      for (j = 0; j < this.enemies.length; j++) { e = this.enemies[j]; if (!shown(e) || m.hits[leg][e.id]) continue; q = (x - m.px) * (x - m.px) + (y - m.py) * (y - m.py); k = q ? clamp(((e.b.x - m.px) * (x - m.px) + (e.b.y - m.py) * (y - m.py)) / q, 0, 1) : 0; if (hyp(e.b.x - m.px - (x - m.px) * k, e.b.y - m.py - (y - m.py) * k) > e.b.r + m.r) continue; m.hits[leg][e.id] = true; if (e.type === 'mitm_phantom') this._mirrorHeat(e, A.disc.mirrorHeat); r = this._roll(m.dmg * (e.crack > this.time ? 1.3 : 1) * (1 + (m.ramp || 0) * Math.min(A.awk.disc.most, m.cut || 0))); m.cut = (m.cut || 0) + 1; this._hurt(e, r.dmg, { crit: r.crit, kind: 'disc', src: m.src }); this._ev({ t: 'discHit', x: x, y: y, id: e.id, leg: leg, n: m.n, arm: m.src }); }
      if (m.age >= (m.span || 0.7) * 2) this._ev({ t: 'discEnd', x: x, y: y, n: m.n });
    }
    this.discs = this.discs.filter(function (q) { return q.age < (q.span || 0.7) * 2; });
    danger = this.nanobots.length ? this._dangerTarget(0, 0, 1600) : null;
    for (i = 0; i < this.nanobots.length; i++) {
      m = this.nanobots[i]; m.px = m.x; m.py = m.y; m.life -= DT; best = null; dist = 1e9;
      if (m.attached) {
        e = this._byId(m.attached); if (!e || !shown(e)) m.life = 0;
        else { m.x = e.b.x; m.y = e.b.y; m.tick -= DT; if (m.tick <= 0) { m.tick += 0.5; this._hurt(e, m.dmg * 0.25, { kind: 'nanite', src: m.src }); } }
        if (m.life <= 0) this._ev({ t: 'nanoEnd', n: m.n, x: m.x, y: m.y }); continue;
      }
      for (j = 0; j < this.enemies.length; j++) { e = this.enemies[j]; if (!shown(e)) continue; d = hyp(e.b.x - m.x, e.b.y - m.y); if (d < dist) { best = e; dist = d; } }
      if (this._syLevel('swarm') >= 2) { e = this._swarmTarget(); if (e) { best = e; dist = hyp(e.b.x - m.x, e.b.y - m.y); } }
      if (m.scatter && !((e = this._byId(m.tid)) && shown(e))) m.tid = this._untaken(m);
      e = m.tid && this._byId(m.tid); if (e && shown(e)) { best = e; dist = hyp(e.b.x - m.x, e.b.y - m.y); }
      if (danger && !m.scatter && hyp(danger.b.x - m.x, danger.b.y - m.y) <= 600) { best = danger; dist = hyp(danger.b.x - m.x, danger.b.y - m.y); }
      if (best && dist > 1) { m.x += (best.b.x - m.x) / dist * 280 * DT; m.y += (best.b.y - m.y) / dist * 280 * DT; }
      if (best && dist < best.b.r + 10) { best.nanoUntil = this.time + 6; best.nanoDmg = m.dmg; best.nanoCount = 1; best.nanoSrc = m.src; r = this._roll(m.dmg); this._hurt(best, r.dmg, { crit: r.crit, kind: 'nanite', src: m.src }); this._ev({ t: 'nanoHit', n: m.n, x: m.x, y: m.y, id: best.id, arm: m.src }); if (best.def.mass >= 8 && !best.dead) { m.attached = best.id; m.life = 2; m.tick = 0; this._ev({ t: 'nanoAttach', n: m.n, id: best.id }); } else m.life = 0; }
      else if (m.life <= 0) this._ev({ t: 'nanoEnd', n: m.n, x: m.x, y: m.y });
    }
    this.nanobots = this.nanobots.filter(function (q) { return q.life > 0; });
    for (i = 0; i < this.fogs.length; i++) {
      f = this.fogs[i]; f.life -= DT; f.tick -= DT;
      if (f.tick <= 0) { f.tick += 0.5; for (j = 0; j < this.enemies.length; j++) { e = this.enemies[j]; if (!shown(e) || hyp(e.b.x - f.x, e.b.y - f.y) > f.r + e.b.r) continue; e.nanoFogUntil = this.time + 0.6; e.nanoUntil = this.time + 6; e.nanoDmg = f.dmg; e.nanoCount = f.spread ? 2 : 1; e.nanoSrc = f.src; this._hurt(e, f.dmg, { kind: 'nanite', src: f.src }); } }
      if (f.life <= 0) this._ev({ t: 'fogEnd', n: f.n, x: f.x, y: f.y, r: f.r });
    }
    this.fogs = this.fogs.filter(function (q) { return q.life > 0; });
  };
  P._stepArms = function () {
    var i, t, dt = DT * this._rateMul(), idle = this.outroT > 0 || this.clearT > 0;
    for (i = 0; i < this.arms.length; i++) {
      t = this.arms[i]; t.fireT += DT;
      var debuff = this.boss && this.boss.debuffs && this.boss.debuffs[0], affected = debuff && debuff.slot === i;
      if (idle || affected && debuff.kind === 'lock') { if (t.on) this._ev({ t: 'laserOff', id: t.id, x: t.x, y: t.y }); t.on = false; t.charge = 0; t.queue.length = 0; if (t.spare) t.spare = 0; continue; }
      var shots = this.world.shots.length, missiles = this.missiles.length;
      STEP[t.id](t, dt * (affected && debuff.kind === 'cooldown' ? 0.55 : 1), this);
      if (affected && debuff.kind === 'drift') {
        for (var j = shots; j < this.world.shots.length; j++) { this.world.shots[j].vx *= 0.65; this.world.shots[j].vy *= 0.65; }
        for (j = missiles; j < this.missiles.length; j++) this.missiles[j].drift = true;
      }
    }
    if (this.missiles.length) this._stepMissiles();
    if (this.shells.length) this._stepShells();
    if (this.fields.length) this._stepFields();
    if (this.mines.length || this.discs.length || this.nanobots.length || this.fogs.length) this._stepNewWeapons();
  };
  // 냉기와 교란이 키우는 피해. 어떤 무기로 때려도 커지므로 냉각포와 EMP는 다른 무기를 돕는다
  P._weakMul = function (e) {
    var t = e.chill > A.chill.at || e.frozen > 0 ? this.arm('weapon_cryo_cannon') || this.arm('awk_cryo_cannon') || this.arm('evo_shatter_rail') : null, k = t ? A.chill.hurt[t.def.kind === 'evo' ? t.up : t.lv - 1] : (e.chill > A.chill.at || e.frozen > 0) ? A.chill.hurt[0] : 1;
    t = e.jam > 0 ? this.arm('weapon_emp_cannon') || this.arm('awk_emp_cannon') || this.arm('evo_arc_storm') : null;
    return e.jam > 0 ? k * (1 + (A.jam.hurt[t ? (t.def.kind === 'evo' ? t.up : t.lv - 1) : 0] - 1) * (this.rule.jam || 1)) : k;
  };
  // 죽을 때: 냉각포 3단계는 언 적이 냉기를 퍼뜨린다
  P._coldDeath = function (e) {
    var ice = e.frozen > 0; if (ice && this.arm('evo_shatter_rail')) this._shatter(e, 'evo_shatter_rail'); // 빙쇄 레일을 달면 언 적은 무엇에 죽든 깨진다
    if (!e.frost || !ice) return;
    var i, q; for (i = 0; i < this.enemies.length; i++) { q = this.enemies[i]; if (!q.dead && hyp(q.b.x - e.b.x, q.b.y - e.b.y) < A.cryo.burst) this._chill(q, 45); }
    this._ev({ t: 'frostBurst', x: e.b.x, y: e.b.y, r: A.cryo.burst });
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
