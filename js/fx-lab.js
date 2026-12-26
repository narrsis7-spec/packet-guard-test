/* 이펙트 엔진 시험 화면(fx-lab.html). 진짜 규칙과 그림을 그대로 쓰고, 단추로 스킬·폭발·보스·부하를 일으켜 FPS와 프레임 시간을 보여 준다.
   코어는 지지 않고 골드·기록은 저장하지 않는다. 번쩍임 설정만 게임과 함께 쓴다. */
(function (PG) {
  'use strict';
  var C = PG.C, DT = C.DT, K = PG.FxEngine.K, TAU = Math.PI * 2, $ = function (id) { return document.getElementById(id); };
  var canvas = $('gl'), save = PG.Save.load(), R, atlas, fx, view, sim, last = 0, acc = 0, n = 0, load = 0, combo = false, sum = 0, tab = 'fx', bossAt = 0;
  var ring = new Float32Array(600), rn = 0, ri = 0, shown = 0, sorted = new Float32Array(600);
  var SKILL = [['railgun', '레일건'], ['laser', '레이저'], ['plasma_shotgun', '플라즈마'], ['chain_lightning', '체인 번개'], ['homing_missile', '미사일'], ['cryo_cannon', '냉각포'], ['emp_cannon', 'EMP 포']];
  var arms = ['weapon_railgun'];

  function fresh(wave) { sim = new PG.Sim({ seed: 7, lab: true, up: save.up, cards: ['dual_laser'], arms: arms, wave: wave || 1 }); fx.reset(); view.shieldA = 0; acc = 0; bossAt = 0; }
  function clearFoes() { sim.enemies.forEach(function (e) { sim.world.removeBody(e.b); }); sim.enemies.length = 0; }
  function meter() { rn = ri = 0; }

  // ───────── 단추 ─────────
  var P = [['card', '충격파'], ['blast', '플라즈마 폭발'], ['kill', '큰 폭발'], ['chain', '전기 연쇄'], ['cool', '냉각 서리'], ['warn', '보스 경고'], ['boss', '보스 격파'], ['core', '코어 피격']];
  function at(i) { var a = i * 2.399963; return { x: Math.cos(a) * C.WALL_X * 0.48, y: Math.sin(a) * C.WALL_Y * 0.53 }; }
  function fire(id) {
    var p = at(n++), i, a, q, pts;
    if (id === 'card') fx.event({ t: 'pulse', x: 0, y: 0, r: 420, kind: 'card' }, sim);
    else if (id === 'blast') fx.event({ t: 'blast', x: p.x, y: p.y, r: 120, kind: 'burst' }, sim);
    else if (id === 'kill') fx.event({ t: 'kill', type: 'ddos_tank', x: p.x, y: p.y, vx: 0, vy: 0, r: 46, combo: 1, gold: 0 }, sim);
    else if (id === 'chain') { pts = [0, 0]; for (i = 1; i < 6; i++) { a = n + i * 0.55; q = 120 + i * 90; pts.push(Math.cos(a) * q, Math.sin(a) * q * 0.55); } fx.event({ t: 'chain', pts: pts }, sim); }
    else if (id === 'cool') fx.event({ t: 'pulse', x: 0, y: 0, r: 700, kind: 'cool' }, sim);
    else if (id === 'warn') fx.event({ t: 'bossSpawn', x: n % 2 ? C.WALL_X : -C.WALL_X, y: 0 }, sim);
    else if (id === 'core') fx.event({ t: 'coreHit', x: 50, y: p.y / 6, dmg: 14, lost: 14, hp: 50, src: 'spam_bot' }, sim);
    else if (id === 'boss') fx.event({ t: 'bossDie', type: 'ransom_boss', x: p.x * 0.7, y: p.y * 0.6 }, sim);
  }
  function setLoad(v) { load = load === v ? 0 : v; combo = false; sum = 0; fx.hold = load > 0; fresh(1); if (load) clearFoes(); meter(); paint(); }
  function setCombo() { combo = !combo; load = 0; fx.hold = false; arms = combo ? ['weapon_plasma_shotgun', 'weapon_homing_missile', 'weapon_chain_lightning'] : ['weapon_railgun']; fresh(combo ? 3 : 1); meter(); paint(); }
  function skill(id) { arms = ['weapon_' + id, 'weapon_' + id]; combo = false; load = 0; fx.hold = false; fresh(1); meter(); paint(); }
  var FEEL = { flash: ['번쩍임', [['full', '보통'], ['low', '줄임'], ['off', '끔']]], shake: ['흔들림', [['0', '끔'], ['1', '보통'], ['1.8', '세게']]], stop: ['히트스탑', [['0', '끔'], ['1', '보통'], ['1.8', '세게']]], glow: ['색 번짐·블룸', [['0', '끔'], ['1', '보통'], ['1.8', '세게']]] };
  function feelOf(k) { return k === 'flash' ? fx.flashMode : String(k === 'glow' ? fx.feel.bloom : fx.feel[k]); }
  function feel(k, v) {
    if (k === 'flash') { save.flash = fx.setFlash(v); PG.Save.store(save); }
    else if (k === 'glow') fx.feel.bloom = fx.feel.aberr = fx.feel.glitch = +v; else fx.feel[k] = +v;
    paint();
  }
  function b(act, id, text, on) { return '<button type="button" data-act="' + act + '" data-id="' + id + '"' + (on === undefined ? '' : ' aria-pressed="' + !!on + '"') + '>' + text + '</button>'; }
  function paint() {
    var h = '<div id="tabs" role="tablist">' + [['fx', '스킬·폭발'], ['load', '부하'], ['feel', '세기']].map(function (t) { return '<button type="button" role="tab" data-act="tab" data-id="' + t[0] + '" aria-selected="' + (tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div><div>';
    if (tab === 'fx') h += SKILL.map(function (s) { return b('skill', s[0], s[1], !combo && !load && arms[0] === 'weapon_' + s[0]); }).join('') + P.map(function (p) { return b('fire', p[0], p[1]); }).join('');
    else if (tab === 'load') h += [500, 2000, 5000].map(function (v) { return b('load', v, v.toLocaleString('ko-KR') + '개', load === v); }).join('') + b('combo', '1', '복합 연사', combo) + b('fire', 'kill', '큰 폭발') + b('fire', 'boss', '보스 격파') + b('stop', '1', '모두 멈춤');
    else h += Object.keys(FEEL).map(function (k) { return '<div class="set" role="group" aria-label="' + FEEL[k][0] + '"><span>' + FEEL[k][0] + '</span>' + FEEL[k][1].map(function (o) { return b('feel', k + ':' + o[0], o[1], feelOf(k) === o[0]); }).join('') + '</div>'; }).join('');
    $('pad').innerHTML = h + '</div>'; resize();
  }
  $('pad').addEventListener('click', function (e) {
    var t = e.target.closest('button'), id; if (!t || !fx) return; id = t.dataset.id;
    if (t.dataset.act === 'tab') { tab = id; paint(); } else if (t.dataset.act === 'skill') skill(id); else if (t.dataset.act === 'fire') { fire(id); } else if (t.dataset.act === 'load') setLoad(+id); else if (t.dataset.act === 'combo') setCombo();
    else if (t.dataset.act === 'stop') { load = 0; combo = false; fx.hold = false; arms = ['weapon_railgun']; fresh(1); meter(); paint(); } else if (t.dataset.act === 'feel') { id = id.split(':'); feel(id[0], id[1]); }
  });

  // ───────── 부하: 파티클 수를 정한 만큼 늘 채운다(불꽃·불씨·조각·불길·눈을 섞는다) ─────────
  var MIX = [K.SPARK, K.EMBER, K.SPARK, K.PIXEL, K.SPARK, K.GLOW, K.EMBER, K.PUFF, K.PIXEL, K.SPARK, K.FLAKE, K.EMBER, K.PIXEL, K.SPARK, K.FLARE, K.SPARK];
  function feed() {
    for (var i = fx.alive; i < load; i++) {
      var k = MIX[n++ & 15], src = (n >> 6) % 7, p = at(src), a = Math.random() * TAU, v = 60 + Math.random() * 520, big = k === K.PUFF ? 26 : k === K.FLARE ? 24 : k === K.FLAKE ? 12 : k === K.SPARK ? 3 : 7, c = src % 3;
      fx.add(k, p.x, p.y, Math.cos(a) * v, Math.sin(a) * v, 0.5 + Math.random() * 1.3, big, big * 0.3, c === 0 ? 2.8 : 0.8, c === 1 ? 2.4 : 1.2, c === 2 ? 3 : 0.5, 0.8, 1.6);
    }
  }
  function keep() { // 과녁이 될 적을 채우고 코어가 버티게 한다
    var want = load ? 0 : combo ? 40 : 14, a; sim.core.hp = sim.core.maxHp; if (sim.heat > 60) sim.heat = 0;
    if (combo && sim.oc.rapid_fire && !(sim.oc.rapid_fire.on > 0)) { sim.oc.rapid_fire.cd = 0; sim.overclock('rapid_fire'); }
    if (sim.tick % 6 === 0) while (sim.enemies.length < want) { a = n++ * 2.399963; sim.spawn(['spam_bot', 'spam_bot', 'bug_worm', 'crawler'][n % 4], Math.cos(a) * 760, Math.sin(a) * 370); }
    if (load && sim.enemies.length) clearFoes();
    if (combo) { bossAt += DT; if (bossAt > 1.5) { bossAt = 0; fire('kill'); } }
  }

  // ───────── 루프. main.js와 같은 방식: 히트스탑·슬로모션은 step을 미루기만 한다 ─────────
  function frame(now) {
    requestAnimationFrame(frame); var raw = now - last, rdt = Math.min(0.1, Math.max(0, raw / 1000)), use = rdt, rate = 1, g, k = 0, h, i; last = now;
    if (raw > 0 && raw < 1000) { sum += raw - ring[ri] * (rn === 600 ? 1 : 0); ring[ri] = raw; ri = (ri + 1) % 600; if (rn < 600) rn++; R.frameTime(raw); fx.lite += ((!fx.hold && R.strained() ? 0.4 : 1) - fx.lite) * 0.02; }
    if (fx.stop > 0) { h = Math.min(fx.stop, use); fx.stop -= h; use -= h; } if (fx.slowmo > 0) { fx.slowmo -= rdt; rate = fx.slowRate; }
    g = use * rate; acc += g;
    while (acc >= DT && k < 6 && use > 0) { keep(); sim.step(); acc -= DT; k++; for (i = 0; i < sim.events.length; i++) { h = sim.events[i]; if (h.t === 'wave' || h.t === 'waveClear') continue; fx.event(h, sim); fx.foeEvent(h, sim); view.armEvent(h); } sim.events.length = 0; if (sim.state !== 'fight') fresh(combo ? 3 : 1); if (fx.stop > 0) break; }
    if (k >= 6) acc = Math.min(acc, DT);
    if (load) feed();
    g = fx.stop > 0 ? Math.max(g, rdt * 0.06) : g; fx.update(g, rdt, sim); view.draw(sim, Math.min(1, acc / DT), g, rdt);
    if (now - shown > 250 && rn > 5) { shown = now; stats(); }
  }
  function stats() {
    var i, t = 0, m, w = 0, a; for (i = 0; i < rn; i++) { sorted[i] = ring[i]; t += ring[i]; } a = sorted.subarray(0, rn); a.sort(); m = Math.max(1, Math.round(rn / 100)); for (i = rn - m; i < rn; i++) w += a[i];
    $('v-fps').textContent = (1000 * rn / t).toFixed(0); $('v-ms').textContent = (t / rn).toFixed(1); $('v-low').textContent = (1000 * m / w).toFixed(0); $('v-n').textContent = fx.alive.toLocaleString('ko-KR');
    var mem = performance.memory ? ' · 메모리 ' + (performance.memory.usedJSHeapSize / 1048576).toFixed(0) + 'MB' : '', gpu = (/(NVIDIA|AMD|Intel|Adreno|Mali|Apple|Radeon|SwiftShader)[^,(]*/i.exec(R.info.gpu.replace(/^ANGLE \([^,]*, ?/, '')) || [R.info.gpu])[0].trim();
    $('info').textContent = R.info.w + '×' + R.info.h + mem + ' · ' + gpu;
  }
  // 위아래 판 사이에 전장을 놓는다. 세로로 긴 화면은 게임처럼 90도 돌린다
  function resize() {
    if (!R) return; var t = $('top').offsetHeight, h = innerHeight - t - $('pad').offsetHeight, w = innerWidth, port = h > w * 0.9, B = 60;
    R.setView({ x: 0, y: t, w: w, h: Math.max(60, h), rot: port ? Math.PI / 2 : 0, boxW: 2 * (port ? C.WALL_Y : C.WALL_X) + B, boxH: 2 * (port ? C.WALL_X : C.WALL_Y) + B });
    fx.camY = 0; fx.zoom0 = 1; fx.ux = port ? -1 : 0; fx.uy = port ? 0 : -1; fx.textK = w < 700 ? 2.3 : 1.35;
    R.body = w < 700 ? C.PHONE_BODY : 1;
    R.resize(innerWidth, innerHeight, Math.min(window.devicePixelRatio || 1, R.weak ? 2 : 9, 3840 / Math.max(1, innerWidth)));
  }
  function fail(e) { $('boot').textContent = '화면을 띄우지 못했습니다. 크롬이나 엣지 최신 버전에서 열어 주세요. (' + (e && e.message || e) + ')'; $('boot').hidden = false; console.error(e); }
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', function () { last = performance.now(); meter(); });
  try {
    R = new PG.Renderer(canvas); R.weak = matchMedia('(hover: none) and (pointer: coarse)').matches; fx = new PG.Fx(); fx.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; fx.setFlash(save.flash || (fx.calm ? 'low' : 'full'));
    PG.Atlas.load().then(function (a) { atlas = a; R.setAtlas(a); a._dirty = []; fx.at = a; view = new PG.View(R, a, fx); view.quiet = false; fresh(1); paint(); $('boot').hidden = true; last = performance.now(); requestAnimationFrame(frame); }).catch(fail);
  } catch (e) { fail(e); }
  PG.lab = { get fx() { return fx; }, get R() { return R; }, get sim() { return sim; }, fire: fire, load: setLoad, combo: setCombo };
})(globalThis.PG = globalThis.PG || {});
