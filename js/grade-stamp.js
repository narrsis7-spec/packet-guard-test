/* 패킷 가드 — 웨이브 종료 등급 도장.
   화면 위 가운데(웨이브 막대 바로 아래)에 약 1초 떴다가 사라진다.
   게임을 멈추지 않고 누르는 것을 막지 않는다(pointer-events: none). */
(function (PG) {
  'use strict';

  var SHOW_MS = 1050;
  var FADE_MS = 200;
  var GRADES = { S: 1, A: 1, B: 1, C: 1 };
  var stateMap = typeof WeakMap === 'function' ? new WeakMap() : null;

  function isReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function resolveFlash(data, opts) {
    var mode = typeof opts === 'string' ? opts : (opts && opts.flash);
    if (!mode && data && data.flash) mode = data.flash;
    if (!mode && PG.C && PG.C.SAVE_KEY && globalThis.localStorage) {
      try {
        var raw = JSON.parse(globalThis.localStorage.getItem(PG.C.SAVE_KEY) || 'null');
        if (raw && raw.flash) mode = raw.flash;
      } catch (e) {}
    }
    if (/^(full|low|off)$/.test(mode)) return mode;
    return isReducedMotion() ? 'low' : 'full';
  }

  function getState(root) {
    if (!root) return null;
    var st = stateMap ? stateMap.get(root) : root._pgGradeStamp;
    if (st) return st;

    var doc = root.ownerDocument || document;
    var el = doc.createElement('div');
    el.className = 'pg-grade-stamp';
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML =
      '<div class="wgs-card">' +
        '<i class="wgs-flash" aria-hidden="true"></i>' +
        '<i class="wgs-sheen" aria-hidden="true"></i>' +
        '<div class="wgs-seal">' +
          '<i class="wgs-ring" aria-hidden="true"></i>' +
          '<b class="wgs-grade num"></b>' +
        '</div>' +
        '<div class="wgs-meta">' +
          '<span class="wgs-wave"></span>' +
          '<span class="wgs-best"></span>' +
        '</div>' +
      '</div>';

    var live = doc.createElement('div');
    live.className = 'pg-grade-live';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');

    root.appendChild(el);
    root.appendChild(live);

    st = {
      el: el,
      live: live,
      gradeEl: el.querySelector('.wgs-grade'),
      waveEl: el.querySelector('.wgs-wave'),
      bestEl: el.querySelector('.wgs-best'),
      fadeTimer: 0,
      hideTimer: 0
    };
    if (stateMap) stateMap.set(root, st);
    else root._pgGradeStamp = st;
    return st;
  }

  function clearTimers(st) {
    if (!st) return;
    if (st.fadeTimer) { clearTimeout(st.fadeTimer); st.fadeTimer = 0; }
    if (st.hideTimer) { clearTimeout(st.hideTimer); st.hideTimer = 0; }
  }

  function hide(root) {
    var st = root && (stateMap ? stateMap.get(root) : root._pgGradeStamp);
    if (!st) return;
    clearTimers(st);
    st.el.classList.remove('is-show', 'is-out');
    st.el.hidden = true;
  }

  function show(root, data, opts) {
    if (!root || !data) return null;
    var st = getState(root);
    clearTimers(st);

    var rawGrade = String(data.grade || 'C').toUpperCase();
    var grade = GRADES[rawGrade] ? rawGrade : 'C';
    var wave = Math.max(1, Math.floor(Number(data.wave) || 1));
    var reason = PG.damageText(data) + (data.chips ? ' · 칩 +' + PG.num(data.chips) : '');
    var reduced = isReducedMotion();
    var flash = resolveFlash(data, opts);

    var el = st.el;
    el.classList.remove('is-show', 'is-out');
    el.dataset.grade = grade;
    el.dataset.flash = flash;
    el.dataset.reduced = reduced ? '1' : '0';

    st.gradeEl.textContent = grade;
    st.waveEl.textContent = data.place || '웨이브 ' + wave;
    st.bestEl.textContent = reason;
    st.bestEl.hidden = false;
    el.hidden = false;
    void el.offsetWidth;
    el.classList.add('is-show');

    // 화면 읽기 프로그램에는 한 번만 짧게 알린다
    var announce = st.waveEl.textContent + ' 등급 ' + grade + ' · ' + reason;
    st.live.textContent = '';
    void st.live.offsetWidth;
    st.live.textContent = announce;

    st.fadeTimer = setTimeout(function () {
      st.fadeTimer = 0;
      el.classList.add('is-out');
    }, Math.max(100, SHOW_MS - FADE_MS));

    st.hideTimer = setTimeout(function () {
      st.hideTimer = 0;
      hide(root);
    }, SHOW_MS);

    return el;
  }

  PG.GradeStamp = {
    show: show,
    hide: hide,
    SHOW_MS: SHOW_MS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
