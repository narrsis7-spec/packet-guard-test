(function (PG) {
  'use strict';

  var keys = { slot1: 'Digit1', slot2: 'Digit2', slot3: 'Digit3', cooling: 'Digit4', pause: 'KeyP', speed: 'KeyF', mute: 'KeyM', restart: 'KeyR', left: 'ArrowLeft', right: 'ArrowRight', select: 'Enter', back: 'Escape', space: 'Space', vaccine: 'KeyV' };
  var defaults = { music: 0.7, effects: 0.7, muted: false, flash: '', shake: 1, damage: true, autoPause: true, fullscreen: false, vaccineRescue: true };
  var current = null, save = null;
  var labels = { slot1: '연사 / 카드 1', slot2: '방화벽 / 카드 2', slot3: '수리 / 카드 3', cooling: '냉각', pause: '일시정지', speed: '배속', mute: '음소거', restart: '재시작', left: '이전 카드', right: '다음 카드', select: '선택 / 시작', back: '뒤로 / 일시정지', space: '일시정지 보조', vaccine: '백신' };

  keys.box = 'KeyB';
  labels.box = '상자 열기';

  function validKey(v) {
    return typeof v === 'string' && /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Arrow(Left|Right|Up|Down)|Enter|Space|Escape|F(?:[1-9]|1[0-2]))$/.test(v) && v !== 'F3';
  }

  function clean(raw, legacy) {
    var old = legacy && typeof legacy === 'object' ? legacy : {};
    var source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var out = Object.assign({}, defaults), assigned = {};
    if (source !== raw) {
      if (typeof old.vol === 'number' && isFinite(old.vol)) out.music = out.effects = Math.max(0, Math.min(1, old.vol));
      out.muted = old.mute === true;
      if (/^(full|low|off)$/.test(old.flash)) out.flash = old.flash;
    }
    ['music', 'effects'].forEach(function (k) { if (typeof source[k] === 'number' && isFinite(source[k])) out[k] = Math.max(0, Math.min(1, source[k])); });
    if (typeof source.shake === 'number' && isFinite(source.shake)) out.shake = Math.max(0, Math.min(1, source.shake));
    else if (typeof source.shake === 'boolean') out.shake = source.shake ? 1 : 0;
    ['muted', 'damage', 'autoPause', 'fullscreen', 'vaccineRescue'].forEach(function (k) { if (typeof source[k] === 'boolean') out[k] = source[k]; });
    if (/^(full|low|off)$/.test(source.flash)) out.flash = source.flash;
    out.keys = {};
    Object.keys(keys).forEach(function (k) {
      var v = source.keys && source.keys[k];
      if (validKey(v) && (v !== 'Escape' || k === 'back') && !assigned[v]) { out.keys[k] = v; assigned[v] = true; }
    });
    Object.keys(keys).forEach(function (k) {
      if (!out.keys[k]) {
        var v = keys[k];
        if (assigned[v]) v = Object.values(keys).find(function (x) { return !assigned[x]; });
        out.keys[k] = v; assigned[v] = true;
      }
    });
    return out;
  }

  PG.Settings = {
    clean: clean,
    init: function (s) { save = s; current = s.settings = clean(s.settings, s); return current; },
    get: function (k) { return current && current[k]; },
    key: function (action) { return current && current.keys[action]; },
    set: function (k, v) {
      if (!save || (!Object.prototype.hasOwnProperty.call(defaults, k) && k !== 'keys')) return false;
      var next = Object.assign({}, current); next[k] = v; next = clean(next);
      var previous = save.settings; save.settings = next;
      if (!PG.Save.store(save)) { save.settings = previous; return false; }
      current = next; return true;
    },
    labels: labels,
    defaults: keys,
    validKey: validKey,
    text: function (v) {
      return ({ ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Enter: 'Enter', Escape: 'Esc', Space: 'Space' })[v] ||
        v.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num');
    },
    matches: function (action, code) {
      var bound = current.keys[action];
      return bound === code || (code.startsWith('Numpad') && !Object.values(current.keys).includes(code) && bound === code.replace('Numpad', 'Digit'));
    },
    bind: function (action, code, swap) {
      if (!Object.hasOwn(keys, action) || !this.validKey(code) || code === 'Escape' && action !== 'back') return false;
      var next = Object.assign({}, current.keys), other = Object.keys(next).find(function (k) { return k !== action && next[k] === code; });
      if (other && next[action] === 'Escape') return false;
      if (other && !swap) return other;
      if (other) next[other] = next[action];
      next[action] = code;
      return this.set('keys', next);
    }
  };

  PG.Settings.open = function (ui) {
    ui = ui || PG.Settings.ui;
    if (!ui || ui.dialog) return;
    var box = document.createElement('dialog'), waiting = null, pending = null;
    box.className = 'settings plate pg-settings'; box.setAttribute('aria-label', '설정');
    function draw() {
      var s = current, top = box.scrollTop;
      box.innerHTML = '<header><h1>설정</h1><button data-close>닫기</button></header>' +
        [['music', '배경음'], ['effects', '효과음'], ['shake', '화면 흔들림']].map(function (item) { var k = item[0], pct = Math.round(s[k] * 100); return '<label class="setting-row"><span>' + item[1] + '</span><input type="range" min="0" max="100" value="' + pct + '" data-setting="' + k + '"><output>' + pct + (k === 'shake' ? '%' : '') + '</output></label>'; }).join('') +
        ['muted', 'damage', 'autoPause', 'fullscreen', 'vaccineRescue'].map(function (k, i) { return '<label class="setting-row"><span>' + ['음소거', '피해 숫자', '자동 일시정지', '전체화면', '백신 자동 구조'][i] + '</span><input type="checkbox" data-setting="' + k + '" ' + (s[k] ? 'checked' : '') + '></label>'; }).join('') +
        '<label class="setting-row"><span>번쩍임</span><select data-setting="flash">' + [['full', '보통'], ['low', '줄임'], ['off', '끔']].map(function (v) { return '<option value="' + v[0] + '" ' + ((s.flash || (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'low' : 'full')) === v[0] ? 'selected' : '') + '>' + v[1] + '</option>'; }).join('') + '</select></label>' +
        '<h2>단축키</h2>' + Object.keys(labels).map(function (k) { return '<div class="setting-row"><span>' + labels[k] + '</span><button data-key="' + k + '">' + (waiting === k ? '키 누르기' : PG.Settings.text(s.keys[k])) + '</button>' +
          (pending && pending.action === k ? '<div role="alert">' + labels[pending.other] + '와 겹침 <button data-swap>바꿔치기</button><button data-cancel>취소</button></div>' : '') + '</div>'; }).join('') +
        '<button data-default>기본값으로</button><footer><p>진행 중인 판 · 저장 칸 · 기록 · 데이터 칩 · 하드웨어 증설 삭제</p><button data-reset>기록 초기화</button></footer>';
      box.scrollTop = top;
      if (pending) box.querySelector('[data-swap]').focus();
      if (waiting) box.querySelector('[data-key=' + waiting + ']').focus();
    }
    function changed(k, v) {
      if (!PG.Settings.set(k, v)) { ui.saveError('설정 저장 실패 · 다시 시도'); return false; }
      ui._on('setting', k); return true;
    }
    box.addEventListener('input', function (e) {
      var t = e.target, k = t.dataset.setting;
      if (!k) return;
      var v = t.type === 'range' ? Number(t.value) / 100 : t.type === 'checkbox' ? t.checked : t.value;
      if (!changed(k, v)) { draw(); return; }
      if (t.type === 'range') t.nextElementSibling.textContent = t.value + (k === 'shake' ? '%' : '');
    });
    box.addEventListener('click', function (e) {
      e.stopPropagation();
      var b = e.target.closest('button'); if (!b) return;
      if (!b.hasAttribute('data-reset') && box.querySelector('[data-confirmed]')) {
        draw();
        if (b.hasAttribute('data-cancel')) return;
      }
      if (b.hasAttribute('data-close')) box.close();
      else if (b.dataset.key) { waiting = b.dataset.key; pending = null; draw(); }
      else if (b.hasAttribute('data-cancel')) { waiting = pending = null; draw(); }
      else if (b.hasAttribute('data-swap')) { if (!PG.Settings.bind(pending.action, pending.code, true)) ui.saveError('설정 저장 실패 · 다시 시도'); waiting = pending = null; draw(); ui._on('setting', 'keys'); }
      else if (b.hasAttribute('data-default')) { waiting = pending = null; changed('keys', keys); draw(); }
      else if (b.hasAttribute('data-reset')) {
        if (b.dataset.confirmed) {
          if (e.detail < 2) { ui._on('reset'); box.close(); }
        }
        else {
          b.dataset.confirmed = '1';
          b.textContent = '모두 지우기';
          b.insertAdjacentHTML('afterend', '<button data-cancel>취소</button>');
        }
      }
    });
    box.addEventListener('keydown', function (e) {
      if (!waiting) {
        if (e.repeat && e.target.hasAttribute('data-reset')) e.preventDefault();
        return;
      }
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      if (e.code === 'Escape' && waiting !== 'back') { waiting = null; draw(); return; }
      if (e.ctrlKey || e.altKey || e.metaKey || !PG.Settings.validKey(e.code)) return;
      var result = PG.Settings.bind(waiting, e.code, false);
      if (typeof result === 'string') pending = { action: waiting, code: e.code, other: result };
      else { if (!result) ui.saveError('설정 저장 실패 · 다시 시도'); ui._on('setting', 'keys'); }
      waiting = null; draw();
    });
    ui.dialog = box; ui.root.appendChild(box); draw();
    box.onclose = function () { ui.dialog = null; box.remove(); };
    box.showModal();
  };
})(globalThis.PG = globalThis.PG || {});
