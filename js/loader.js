/* 패킷 가드 — 그림 조각 받기. sprites/parts/list.js(PG.ART_LIST, tools/split-art.js가 만든다)의 차례대로 조각을 받는다.
   file://과 저장이 막힌 iframe에서도 되게 script로 받는다. 끊기거나 일부만 온 조각은 그 조각만 다시 받고, 끝까지 포기하지 않는다.
   PG.Loader.stat(g) → { got, total, k, left, trouble } g번 웨이브까지 필요한 양, ready(g), give(fn), pending('bg:s1'), quiet() 새 조각이 오지 않은 시간(초) */
(function (PG) {
  'use strict';
  var L = PG.ART_LIST || { parts: [], meta: {} }, BASE = 'sprites/parts/', parts = L.parts, map = {}, own = {}, src = {}, subs = [], LINES = 3;
  var gave = {}, dead = 0, busy = 0, rate = 0, last = now(), began = false, pumpT = 0, bossStage = -1;
  function allowed(p) {
    return !p.ids.some(function (id) {
      return /^(lovebug_boss(_debris)?|love_real|love_fake)$/.test(id) ? bossStage < 0 :
        /^chernobyl_boss(_debris)?$/.test(id) ? bossStage < 1 : /^stuxnet_boss(_debris)?$/.test(id) ? bossStage < 2 : /^wannacry_boss(_debris)?$/.test(id) ? bossStage < 3 : /^slammer_boss(_debris)?$/.test(id) ? bossStage < 4 : /^codered_boss(_debris)?$/.test(id) ? bossStage < 5 : /^conficker_boss(_debris)?$/.test(id) ? bossStage < 6 : /^mirai_boss(_debris)?$/.test(id) && bossStage < 7;
    });
  }
  function now() { return performance.now(); }
  parts.forEach(function (p) { p.done = false; p.on = 0; p.tries = 0; p.wait = 0; map[p.f] = p; p.ids.forEach(function (id) { own[id] = p; }); });

  // 조각 파일이 부르는 함수. 글자 수가 목록과 다르면 덜 온 것으로 보고 버린다
  PG.artPart = function (f, data) {
    var p = map[f], n = 0, i; if (!p || p.done) return;
    for (i = 0; i < p.ids.length; i++) { if (typeof data[p.ids[i]] !== 'string') return; n += data[p.ids[i]].length; }
    if (n !== p.c) return;
    p.done = true; last = now();
    if (p.t0) { var s = Math.max(0.02, (now() - p.t0) / 1000), r = p.n * Math.max(1, busy) / s; rate = rate ? rate * 0.6 + r * 0.4 : r; }
    p.ids.forEach(function (id) { src[id] = data[id]; if (id.slice(0, 3) === 'bg:') (PG.BG_BUNDLE = PG.BG_BUNDLE || {})[id.slice(3)] = data[id]; });
    subs.forEach(function (fn) { fn(p.ids); });
  };

  // 첫 조각이 오기 전에는 이미 받은 코드 파일로 빠르기를 어림한다
  function guess() {
    var l = performance.getEntriesByType ? performance.getEntriesByType('resource') : [], n = 0, a = Infinity, b = 0;
    l.forEach(function (e) { if (e.encodedBodySize > 0 && e.responseEnd > 0 && !/parts\/p\d/.test(e.name)) { n += e.encodedBodySize; a = Math.min(a, e.startTime); b = Math.max(b, e.responseEnd); } });
    return n > 100000 && b > a ? n / Math.max(0.05, (b - a) / 1000) : 0;
  }
  function limit(p) { var r = rate || guess(); return (4 + (r ? 3 * LINES * p.n / r : p.n / 15000)) * 1000 * Math.pow(1.6, p.tries); }
  function free(p) { if (p.on) { p.on = 0; busy--; } clearTimeout(p.timer); }
  function again(p) { // 다시 받기: 0.4초부터 두 배씩, 길어도 10초마다
    free(p); if (p.done) return pump();
    p.tries++; p.wait = now() + Math.min(10000, 400 * Math.pow(2, Math.min(6, p.tries - 1))); pump();
  }
  function ask(p) {
    var s = document.createElement('script'), local = location.protocol === 'file:'; busy++; p.on = 1; p.t0 = now();
    s.async = true; if (p.g > 0 && 'fetchPriority' in s) s.fetchPriority = 'low';
    s.src = BASE + p.f + '.js' + (local ? '' : '?v=' + p.h + (p.tries ? '.' + p.tries : '')); // 덜 온 파일이 브라우저에 남아 있어도 다시 받게 주소를 바꾼다
    var end = function () { if (s.dead) { s.dead = false; dead = Math.max(0, dead - 1); } s.onload = s.onerror = null; s.remove(); if (p.done) { free(p); pump(); } else if (p.s === s) again(p); };
    s.onload = s.onerror = end; p.s = s;
    // 멈춘 연결: 지금 빠르기로 걸릴 시간의 세 배가 지나도 오지 않으면 새로 받는다. 앞의 것이 뒤늦게 와도 쓴다
    if (local) { document.head.appendChild(s); return; } // 내 PC의 파일은 느려도 끊기지 않는다
    // 코드 파일이 아직 오는 중이면 빠르기를 모르므로 1초마다 다시 셈한다
    clearTimeout(p.timer); (function look() { p.timer = setTimeout(function () { if (p.done || p.s !== s) return; if (now() - p.t0 < limit(p)) return look(); p.s = null; s.dead = true; dead++; again(p); sweep(); }, 1000); })();
    document.head.appendChild(s);
  }
  // 멈춘 연결은 하나씩 끊을 수 없고, 여섯 개가 쌓이면 브라우저가 새 연결을 열지 않는다. 셋이 되면 모두 끊고 받던 것을 다시 부른다
  function sweep() {
    if (dead < 3 || document.readyState === 'loading') return;
    dead = 0; var l = parts.filter(function (p) { return p.on; }); l.forEach(function (p) { p.s = null; free(p); }); window.stop(); setTimeout(pump, 0);
  }
  // 앞 웨이브의 조각부터. 시작에 필요한 것이 남아 있으면 뒤의 것은 아직 부르지 않는다
  function pump() {
    clearTimeout(pumpT); if (!began) return;
    var t = now(), next = Infinity, first = !ready(0) && !stuck(0), lines = rate && rate < 350000 && !first ? 1 : LINES, i, p; // 느린 회선은 먼저 쓸 것부터 하나씩
    for (i = 0; i < parts.length && busy < lines; i++) { p = parts[i]; if (p.done || p.on || !allowed(p)) continue; if (first && p.g > 0) break; if (p.wait > t) { next = Math.min(next, p.wait - t); continue; } ask(p); }
    if (next < Infinity) pumpT = setTimeout(pump, next + 5);
  }
  function ready(g) { for (var i = 0; i < parts.length; i++) if (parts[i].g <= g && !parts[i].done) return false; return true; }
  function stuck(g) { var q = (now() - last) / 1000; return gave[g] || !ready(g) && (q > 40 || q > 12 && stat(g).trouble) && (gave[g] = true); } // 연결이 끊겨 더 기다릴 수 없는지. 한 번 포기한 웨이브는 다시 기다리지 않는다(받기는 계속한다)
  function stat(g) { // k: 0~1. 받는 중인 조각은 지금 빠르기로 어림해 조금씩 차게 보이고, 다 오기 전에는 그 조각의 85%를 넘지 않는다
    var o = { got: 0, total: 0, k: 1, left: 0, trouble: false }, t = now(), near = 0, i, p;
    for (i = 0; i < parts.length; i++) { p = parts[i]; if (p.g > g || !allowed(p)) continue; o.total += p.n; if (p.done) o.got += p.n; else { o.left++; if (p.on && rate) near += Math.min(0.85 * p.n, rate / Math.max(1, busy) * (t - p.t0) / 1000); if (p.tries > 1 || p.tries && !p.on) o.trouble = true; } }
    if (o.total) o.k = (o.got + near) / o.total; return o;
  }
  PG.Loader = {
    start: function () { if (!began) { began = true; last = now(); pump(); } },
    stage: function (wave, diff) {
      var next = Math.floor(wave / 5), preload = PG.DIFF_PRELOAD && PG.DIFF_PRELOAD[diff];
      if (preload) Object.keys(preload).forEach(function (at) {
        if (wave >= +at) next = Math.max(next, Math.floor(preload[at] / 5));
      });
      if (next > bossStage) { bossStage = next; last = now(); pump(); }
    },
    give: function (fn) { subs.push(fn); var l = Object.keys(src); if (l.length) fn(l); }, // 이미 온 것까지 넘긴다
    src: function (id) { return src[id]; }, meta: L.meta, has: function (id) { return !!own[id]; },
    drop: function (id) { delete src[id]; },                      // 다 푼 그림의 글자는 놓아준다
    stuck: stuck,
    pending: function (id) { return !!own[id] && !own[id].done; },
    need: function (g) { var l = []; parts.forEach(function (p) { if (p.g <= g) l = l.concat(p.ids); }); return l; }, ready: ready, stat: stat, quiet: function () { return (now() - last) / 1000; }, last: function () { return parts.reduce(function (m, p) { return Math.max(m, p.g); }, 0); }
  };
  addEventListener('online', function () { parts.forEach(function (p) { p.wait = 0; }); pump(); });
  PG.Loader.start();
})(globalThis.PG = globalThis.PG || {});
