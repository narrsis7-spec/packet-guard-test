/* 패킷 가드 — 저장 세 칸, 파일 내보내기·가져오기, 원장 보호 */
(function (PG) {
  'use strict';

  var SLOT_KEYS = ['packet-guard.slot.v3.1', 'packet-guard.slot.v3.2', 'packet-guard.slot.v3.3'];
  var FILE_FORMAT = 'packet-guard-backup';
  var FILE_VERSION = 1;
  var MAX_FILE_BYTES = 5 * 1024 * 1024;

  // 파일 version 1의 영구 저장에 늘 있는 칸. 나중에 생긴 칸은 옛 파일에 없으므로 여기 더하지 않는다
  var SAVE_FIELDS = ['chips', 'up', 'hw', 'spent', 'auto', 'firstClear', 'diff', 'startWeapon', 'endlessBest', 'endlessBossBest', 'endlessFrom', 'ledger', 'closedRuns', 'wonRuns', 'settings', 'best', 'bossBest', 'coreSkin', 'score', 'runs', 'wins', 'mute', 'vol', 'flash', 'autoMain', 'lastSeen', 'firstS', 'signatureDB', 'signatureProgress'];

  function db() { return PG.Save.database; }

  // 파일에 있는 값이 게임이 읽은 뒤에도 그대로인지. 게임이 새로 채운 칸은 보지 않는다
  function kept(raw, read) {
    if (!raw || typeof raw !== 'object') return raw === read;
    if (!read || typeof read !== 'object' || Array.isArray(raw) !== Array.isArray(read)) return false;
    return Object.keys(raw).every(function (k) { return Object.hasOwn(read, k) && kept(raw[k], read[k]); });
  }
  function validSave(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 3) return false;
    if (!SAVE_FIELDS.every(function (k) { return Object.hasOwn(raw, k); })) return false;
    try {
      var expected = raw;
      if (raw.hw && raw.hw.cooling === 1 && !(raw.spent && raw.spent.cooling > 0)) {
        expected = Object.assign({}, raw, {
          hw: Object.assign({}, raw.hw, { cooling: 0 }),
          auto: raw.auto && typeof raw.auto === 'object' ? Object.assign({}, raw.auto, { cooling: false }) : raw.auto
        });
      }
      if (raw.spent && Object.hasOwn(raw.spent, 'chest') || raw.hw && Object.hasOwn(raw.hw, 'chest')) {
        var spent = raw.spent && raw.spent.chest || 0;
        if (!Number.isFinite(spent) || spent < 0) return false;
        expected = Object.assign({}, expected, {
          chips: Math.round((raw.chips + spent) * 1e6) / 1e6,
          hw: Object.assign({}, expected.hw), spent: Object.assign({}, expected.spent),
          auto: Object.assign({}, expected.auto)
        });
        delete expected.hw.chest; delete expected.spent.chest;
      }
      if (expected.auto && Object.hasOwn(expected.auto, 'chest')) {
        expected = Object.assign({}, expected, { auto: Object.assign({}, expected.auto) });
        delete expected.auto.chest;
      }
      if (raw.autoMain && raw.autoMain.reserve === 100 && raw.autoMainVersion !== 1)
        expected = Object.assign({}, expected, { autoMain: Object.assign({}, raw.autoMain, { reserve: 0 }) });
      var read = PG.Save.clean(raw);
      if (raw.endlessBy && Array.isArray(raw.endlessBy.boss)) // 잘못 적힌 보스 구간은 읽으면서 줄어든다
        expected = Object.assign({}, expected, { endlessBy: Object.assign({}, raw.endlessBy, { boss: PG.Save.clipRanges(raw.endlessBy.boss, read.endlessBossBest) }) });
      return kept(expected, read);
    } catch (e) { return false; }
  }

  function checksum(text) {
    var h = 0;
    for (var i = 0; i < text.length; i++) h = Math.imul(31, h) + text.charCodeAt(i) | 0;
    return h;
  }

  function byteLength(text) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
    if (typeof Buffer !== 'undefined') return Buffer.byteLength(text, 'utf8');
    return text.length * 3;
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function formatDate(ts) {
    var d = new Date(ts);
    if (!Number.isFinite(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fileName(now) {
    var d = new Date(now != null ? now : Date.now());
    return 'packet-guard-' + d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + '.json';
  }

  function slotKey(index) {
    if (!Number.isInteger(index) || index < 1 || index > SLOT_KEYS.length) return null;
    return SLOT_KEYS[index - 1];
  }

  function inspectRunRaw(raw, full) {
    if (typeof raw !== 'string') return null;
    try {
      var o = JSON.parse(raw);
      if (!o || o.v !== 1 || !Number.isFinite(o.at) || !o.sim || typeof o.sim !== 'object') return null;
      if (!Array.isArray(o.sim.rows) || !o.sim.rows[0] || typeof o.sim.rows[0] !== 'object') return null;
      if (checksum(JSON.stringify(o.sim)) !== o.check) return null;
      var root = o.sim.rows[0];
      if (!Number.isInteger(root.wave) || root.wave < 0) return null;
      if (full) {
        var sim = PG.Sim.restore(o.sim);
        if (sim.state === 'won' || sim.state === 'lost') return null;
      }
      return {
        raw: raw,
        at: o.at,
        wave: root.wave,
        mainWaves: root.mainWaves == null && (root.diff === 'endless' || root.wave >= 15 || root.wave === 14 && root.state === 'choice') ? 15 : root.mainWaves,
        diff: typeof root.diff === 'string' ? root.diff : 'easy',
        runId: typeof root.runId === 'string' ? root.runId : null
      };
    } catch (e) {
      return null;
    }
  }

  // 진행 판이 닫힌 판이면 칸 불러오기처럼 닫힘만 푼다. 칩과 원장은 그대로라 받은 칩을 다시 주지 않는다
  function reopen(save, runRaw) {
    if (runRaw == null) return save;
    try { delete save.closedRuns[PG.Sim.restore(JSON.parse(runRaw).sim).runId]; } catch (e) {}
    return save;
  }

  function readKey(key) {
    try { return db().getItem(key); } catch (e) { return null; }
  }

  var Slots = {
    keys: SLOT_KEYS.slice(),
    maxBytes: MAX_FILE_BYTES,
    format: FILE_FORMAT,
    version: FILE_VERSION,
    slotKey: slotKey,
    formatDate: formatDate,

    list: function () {
      var out = [];
      for (var i = 0; i < SLOT_KEYS.length; i++) {
        var raw = readKey(SLOT_KEYS[i]);
        var meta = raw ? inspectRunRaw(raw, false) : null;
        if (!meta) {
          out.push(raw ? { slot: i + 1, empty: false, broken: true } : { slot: i + 1, empty: true });
        } else {
          out.push({
            slot: i + 1,
            empty: false,
            diff: meta.diff,
            diffName: PG.diffName(meta.diff, meta.wave, meta.mainWaves),
            wave: meta.wave + 1,
            mainWaves: meta.mainWaves,
            at: meta.at,
            dateText: formatDate(meta.at),
            runId: meta.runId
          });
        }
      }
      return out;
    },

    saveSlot: function (index, sim) {
      var key = slotKey(index);
      if (!key || !PG.RunSave || typeof PG.RunSave.exportRun !== 'function') return false;
      var raw = PG.RunSave.exportRun(sim);
      if (!raw) return false;
      try {
        db().setItem(key, raw);
        return true;
      } catch (e) {
        return false;
      }
    },

    loadSlot: function (index, save) {
      var key = slotKey(index);
      if (!key || !PG.RunSave || typeof PG.RunSave.importRun !== 'function') return null;
      var raw = readKey(key);
      if (!raw) return null;
      return PG.RunSave.importRun(raw, save);
    },

    clearSlot: function (index) {
      var key = slotKey(index);
      if (!key) return false;
      try {
        db().removeItem(key);
        return true;
      } catch (e) {
        return false;
      }
    },

    // 세 칸을 비우고 되돌리는 함수를 준다. 하나라도 못 비우면 모두 되돌리고 null
    clearAll: function () {
      var store = db(), kept = [];
      function undo() { kept.forEach(function (r) { if (r[1] != null) try { store.setItem(r[0], r[1]); } catch (e) {} }); }
      try {
        SLOT_KEYS.forEach(function (k) { kept.push([k, store.getItem(k)]); store.removeItem(k); });
        return undo;
      } catch (e) { undo(); return null; }
    },

    protectedRunIds: function () {
      var ids = new Set();
      var keys = SLOT_KEYS.concat([PG.C.RUN_KEY]);
      for (var i = 0; i < keys.length; i++) {
        var raw = readKey(keys[i]);
        if (!raw) continue;
        var meta = inspectRunRaw(raw, false);
        if (meta && meta.runId) ids.add(meta.runId);
      }
      return Array.from(ids);
    },

    exportFile: function (now) {
      try {
        var store = db();
        var saveText = store.getItem(PG.C.SAVE_KEY);
        var saveObj = JSON.parse(saveText);
        if (!saveObj || saveObj.v !== 3) return null;
        saveObj = PG.Save.clean(saveObj); // 다음에 열 때 읽힐 값으로 내보낸다. 그래야 다시 가져올 수 있다
        var dropped = 0;
        function readable(k) { // 못 읽는 판 하나 때문에 파일 전체를 못 가져오지 않게 뺀다
          var v = store.getItem(k);
          if (v != null && !inspectRunRaw(v, true)) { dropped++; return null; }
          return v;
        }
        var runRaw = readable(PG.C.RUN_KEY);
        reopen(saveObj, runRaw);
        var slots = SLOT_KEYS.map(readable);
        var payload = { save: saveObj, run: runRaw != null ? runRaw : null, slots: slots };
        var ts = now != null ? now : Date.now();
        var envelope = {
          format: FILE_FORMAT,
          version: FILE_VERSION,
          exportedAt: ts,
          check: checksum(JSON.stringify(payload)),
          data: payload
        };
        return { filename: fileName(ts), text: JSON.stringify(envelope), dropped: dropped };
      } catch (e) {
        return null;
      }
    },

    inspectImport: function (text) {
      if (typeof text !== 'string') return { ok: false, reason: '잘못된 파일' };
      if (byteLength(text) > MAX_FILE_BYTES) return { ok: false, reason: '5MB 초과' };
      var obj;
      try { obj = JSON.parse(text); } catch (e) { return { ok: false, reason: '깨진 파일' }; }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, reason: '깨진 파일' };
      if (obj.format !== FILE_FORMAT) return { ok: false, reason: '다른 형식' };
      if (typeof obj.version !== 'number' || !Number.isInteger(obj.version) || obj.version < 1) return { ok: false, reason: '잘못된 버전' };
      if (obj.version > FILE_VERSION) return { ok: false, reason: '지원하지 않는 새 버전' };
      var data = obj.data;
      if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.slots) || data.slots.length !== SLOT_KEYS.length) {
        return { ok: false, reason: '깨진 파일' };
      }
      if (checksum(JSON.stringify(data)) !== obj.check) return { ok: false, reason: '검사값 불일치' };
      if (!validSave(data.save)) return { ok: false, reason: '깨진 영구 저장' };
      if (data.run !== null && !inspectRunRaw(data.run, true)) {
        return { ok: false, reason: '깨진 진행 판' };
      }
      for (var i = 0; i < data.slots.length; i++) {
        if (data.slots[i] !== null && !inspectRunRaw(data.slots[i], true)) {
          return { ok: false, reason: '깨진 저장 칸' };
        }
      }
      var curSave = { chips: 0, best: 0 };
      try {
        var curText = db().getItem(PG.C.SAVE_KEY);
        if (curText) {
          var parsed = JSON.parse(curText);
          if (parsed && typeof parsed === 'object') curSave = parsed;
        }
      } catch (e) {}
      return {
        ok: true,
        current: { chips: Math.floor(Number(curSave.chips) || 0), best: Math.floor(Number(curSave.best) || 0) },
        incoming: { chips: Math.floor(PG.Save.clean(data.save).chips), best: data.save.best },
        payload: data
      };
    },

    applyImport: function (inspected) {
      if (!inspected || !inspected.ok || !inspected.payload) return { ok: false, reason: '검사되지 않은 파일' };
      var p = inspected.payload, rows = {};
      rows[PG.C.SAVE_KEY] = JSON.stringify(reopen(PG.Save.clean(p.save), p.run));
      rows[PG.C.RUN_KEY] = p.run;
      SLOT_KEYS.forEach(function (k, i) { rows[k] = p.slots[i]; });
      var done = PG.Save.replace(rows);
      if (done !== 'ok') return { ok: false, reason: done === 'stuck' ? '가져오기 실패 · 다시 열면 원래 기록으로 돌아갑니다' : '저장 실패' };
      var nextSave = JSON.parse(rows[PG.C.SAVE_KEY]);
      if (PG.Settings && typeof PG.Settings.init === 'function') PG.Settings.init(nextSave);
      return { ok: true, save: nextSave };
    },

    open: function (root, opts) {
      opts = opts || {};
      var host = root && root.root ? root.root : root;
      if (!host || typeof document === 'undefined') return null;
      var existing = host.querySelector('dialog.pg-slots');
      if (existing) return existing;

      var mode = opts.mode === 'pause' ? 'pause' : 'title';
      var sim = opts.sim || null;
      var box = document.createElement('dialog');
      box.className = 'slots plate pg-slots';
      box.setAttribute('aria-label', opts.mode === 'title' ? '불러오기' : '저장');

      var pending = null;
      var msg = '';
      var msgKind = '';
      var fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = '.json,application/json';
      fileInput.hidden = true;
      fileInput.setAttribute('data-file', '');

      function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
      }

      function numText(n) {
        return PG.num(n);
      }

      function hasActiveRun() {
        return mode === 'pause' || !!(PG.RunSave && PG.RunSave.peek && (PG.RunSave.peek() || PG.RunSave.broken()));
      }

      function draw(focusSelector) {
        var top = box.scrollTop;
        var items = Slots.list();
        var cards = items.map(function (it) {
          var placeText = it.empty || it.broken ? '' : PG.place(it.wave - 1, it.diff, it.mainWaves).text;
          var diffHtml = !it.empty && !it.broken && placeText.indexOf('무한') !== 0 ? '<span class="slot-diff">' + escapeHtml(it.diffName) + '</span>' : '';
          var info = it.broken ? '<span class="slot-empty">읽을 수 없음</span>' : it.empty
            ? '<span class="slot-empty">비어 있음</span>'
            : '<span class="slot-meta">' + diffHtml + '<span class="slot-wave">' + escapeHtml(placeText) + '</span><time class="slot-date">' + escapeHtml(it.dateText) + '</time></span>';
          var isPending = pending && pending.slot === it.slot;
          var actions = '';
          if (isPending) {
            var confirmLabel = pending.kind === 'overwrite' ? '덮어쓰기 확인' : pending.kind === 'clear' ? '지우기 확인' : '불러오기 확인';
            var cls = pending.kind === 'load' ? 'accent' : 'danger';
            actions = '<button type="button" data-act="confirm" data-slot="' + it.slot + '" class="' + cls + '">' + confirmLabel + '</button>' +
              '<button type="button" data-act="cancel">취소</button>';
          } else {
            if (mode === 'pause') {
              actions += '<button type="button" data-act="save" data-slot="' + it.slot + '">저장</button>';
            }
            actions += '<button type="button" data-act="load" data-slot="' + it.slot + '"' + (it.empty || it.broken ? ' disabled' : '') + '>불러오기</button>';
            actions += '<button type="button" data-act="clear" data-slot="' + it.slot + '"' + (it.empty ? ' disabled' : '') + '>지우기</button>';
          }
          return '<div class="slot-card" data-slot="' + it.slot + '">' +
            '<div class="slot-info"><strong>' + it.slot + '번 칸</strong>' + info + '</div>' +
            '<div class="slot-actions">' + actions + '</div>' +
          '</div>';
        }).join('');

        var fileSection = '';
        if (mode === 'title') {
          var preview = '';
          if (pending && pending.kind === 'import' && pending.inspected) {
            var cur = pending.inspected.current, inc = pending.inspected.incoming;
            preview = '<div class="import-preview" role="status">' +
              '<div class="preview-row"><span>데이터 칩</span><strong>' + numText(cur.chips) + ' → ' + numText(inc.chips) + '</strong></div>' +
              '<div class="preview-row"><span>최고 기록</span><strong>' + (cur.best ? PG.place(cur.best - 1, 'easy').text : '없음') + ' → ' + (inc.best ? PG.place(inc.best - 1, 'easy').text : '없음') + '</strong></div>' +
              '<div class="preview-actions">' +
                '<button type="button" data-act="confirm-import" class="accent">가져오기 확인</button>' +
                '<button type="button" data-act="cancel">취소</button>' +
              '</div>' +
            '</div>';
          }
          fileSection = '<section class="slot-file">' +
            '<h2>파일</h2>' +
            '<div class="file-actions">' +
              '<button type="button" data-act="export">내보내기</button>' +
              '<button type="button" data-act="import">가져오기</button>' +
            '</div>' +
            preview +
          '</section>';
        }

        var alertHtml = msg ? '<p class="slot-msg ' + escapeHtml(msgKind) + '" role="alert">' + escapeHtml(msg) + '</p>' : '';
        box.innerHTML = '<header><h1>' + (opts.mode === 'title' ? '불러오기' : '저장') + '</h1><button type="button" data-close>닫기</button>' + alertHtml + '</header>' + // 알림은 스크롤해도 보이는 머리글에 둔다
          '<section class="slot-list">' + cards + '</section>' +
          fileSection;
        box.appendChild(fileInput);
        box.scrollTop = top;
        if (focusSelector) {
          var target = box.querySelector(focusSelector);
          if (target && !target.disabled) target.focus();
        }
      }

      function readFileText(file, done) {
        if (typeof file.text === 'function') {
          file.text().then(function (t) { done(null, t); }, function (e) { done(e || new Error('읽기 실패')); });
          return;
        }
        var reader = new FileReader();
        reader.onload = function () { done(null, String(reader.result || '')); };
        reader.onerror = function () { done(new Error('읽기 실패')); };
        reader.readAsText(file);
      }

      fileInput.addEventListener('change', function () {
        var file = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) {
          pending = null; msg = '5MB 초과'; msgKind = 'error';
          draw('[data-act="import"]');
          return;
        }
        readFileText(file, function (err, text) {
          if (err) {
            pending = null; msg = '파일 읽기 실패'; msgKind = 'error';
            draw('[data-act="import"]');
            return;
          }
          var inspected = Slots.inspectImport(text);
          if (!inspected.ok) {
            pending = null; msg = inspected.reason || '가져오기 실패'; msgKind = 'error';
            draw('[data-act="import"]');
            return;
          }
          msg = ''; msgKind = '';
          pending = { kind: 'import', inspected: inspected };
          draw('[data-act="confirm-import"]');
        });
      });

      // 다른 창이 진행 중이면 하던 판을 덮지 않고 알린다
      function alone(focus, fn) {
        if (!opts.claim) return fn();
        opts.claim({ run: function () { if (box.open) fn(); else if (opts.release) opts.release(); }, busy: function () {
          if (!box.open) return;
          pending = null; msg = '다른 창에서 진행 중 · 그 창을 최소화한 뒤 다시 시도'; msgKind = 'error'; draw(focus);
        } });
      }

      function doLoad(slotNum) { alone('[data-act="load"][data-slot="' + slotNum + '"]', function () { loadNow(slotNum); }); }
      function loadNow(slotNum) {
        var loaded = Slots.loadSlot(slotNum, opts.save);
        if (!loaded) {
          if (opts.release) opts.release();
          pending = null; msg = '불러오기 실패'; msgKind = 'error';
          draw('[data-act="load"][data-slot="' + slotNum + '"]');
          return;
        }
        box.close();
        if (typeof opts.onLoad === 'function') opts.onLoad({ type: 'slot', slot: slotNum, sim: loaded });
      }

      box.addEventListener('click', function (e) {
        e.stopPropagation();
        var btn = e.target.closest('button');
        if (!btn || btn.disabled) return;
        if (btn.hasAttribute('data-close')) { box.close(); return; }
        var act = btn.dataset.act;
        if ((act === 'confirm' || act === 'confirm-import') && e.detail > 1) return; // 두 번 누르기로 확인까지 넘어가지 않게
        var slotNum = btn.dataset.slot ? Number(btn.dataset.slot) : 0;

        if (act === 'cancel') {
          var prevSlot = pending && pending.slot;
          pending = null; msg = ''; msgKind = '';
          draw(prevSlot ? '.slot-card[data-slot="' + prevSlot + '"] button:not(:disabled)' : '[data-act="import"]');
          return;
        }
        if (act === 'save' && mode === 'pause') {
          var item = Slots.list()[slotNum - 1];
          if (item && !item.empty) {
            pending = { kind: 'overwrite', slot: slotNum }; msg = ''; msgKind = '';
            draw('[data-act="confirm"][data-slot="' + slotNum + '"]');
            return;
          }
          if (!Slots.saveSlot(slotNum, sim)) {
            msg = '저장 실패'; msgKind = 'error';
          } else {
            msg = slotNum + '번 칸 저장됨'; msgKind = 'ok';
          }
          pending = null;
          draw('[data-act="save"][data-slot="' + slotNum + '"]');
          return;
        }
        if (act === 'load') {
          if (hasActiveRun()) {
            pending = { kind: 'load', slot: slotNum }; msg = ''; msgKind = '';
            draw('[data-act="confirm"][data-slot="' + slotNum + '"]');
            return;
          }
          doLoad(slotNum);
          return;
        }
        if (act === 'clear') {
          pending = { kind: 'clear', slot: slotNum }; msg = ''; msgKind = '';
          draw('[data-act="confirm"][data-slot="' + slotNum + '"]');
          return;
        }
        if (act === 'confirm' && pending && pending.slot === slotNum) {
          var kind = pending.kind;
          pending = null;
          if (kind === 'overwrite') {
            if (!Slots.saveSlot(slotNum, sim)) { msg = '저장 실패'; msgKind = 'error'; }
            else { msg = slotNum + '번 칸 저장됨'; msgKind = 'ok'; }
            draw('[data-act="save"][data-slot="' + slotNum + '"]');
          } else if (kind === 'clear') {
            if (!Slots.clearSlot(slotNum)) { msg = '지우기 실패'; msgKind = 'error'; }
            else { msg = slotNum + '번 칸 비움'; msgKind = 'ok'; }
            draw(mode === 'pause' ? '[data-act="save"][data-slot="' + slotNum + '"]' : '[data-close]');
          } else if (kind === 'load') {
            doLoad(slotNum);
          }
          return;
        }
        if (act === 'export' && mode === 'title') {
          pending = null;
          var exp = Slots.exportFile();
          if (!exp) { msg = '내보내기 실패'; msgKind = 'error'; draw('[data-act="export"]'); return; }
          try {
            var blob = new Blob([exp.text], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var link = document.createElement('a');
            link.href = url;
            link.download = exp.filename;
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            msg = exp.dropped ? '내려받기 시작 · 읽을 수 없는 판 ' + exp.dropped + '개 빠짐' : '내려받기 시작'; msgKind = 'ok';
          } catch (err) {
            msg = '내보내기 실패'; msgKind = 'error';
          }
          draw('[data-act="export"]');
          return;
        }
        if (act === 'import' && mode === 'title') {
          pending = null; msg = ''; msgKind = '';
          fileInput.click();
          return;
        }
        if (act === 'confirm-import' && pending && pending.kind === 'import') {
          var inspected = pending.inspected;
          alone('[data-act="import"]', function () {
            var res = Slots.applyImport(inspected);
            pending = null;
            if (!res.ok) {
              if (opts.release) opts.release();
              msg = res.reason || '가져오기 실패'; msgKind = 'error';
              draw('[data-act="import"]');
              return;
            }
            box.close();
            if (typeof opts.onLoad === 'function') opts.onLoad({ type: 'file', save: res.save });
          });
        }
      });

      box.addEventListener('keydown', function (e) {
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return; }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          box.close();
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          var buttons = Array.prototype.slice.call(box.querySelectorAll('button:not(:disabled)'));
          if (!buttons.length) return;
          e.preventDefault();
          e.stopPropagation();
          var idx = buttons.indexOf(document.activeElement);
          var next = e.key === 'ArrowDown'
            ? (idx < 0 ? 0 : (idx + 1) % buttons.length)
            : (idx <= 0 ? buttons.length - 1 : idx - 1);
          buttons[next].focus();
        }
      });

      box.onclose = function () {
        box.remove();
        if (typeof opts.onClose === 'function') opts.onClose();
      };

      host.appendChild(box);
      draw('button:not(:disabled)');
      box.showModal();
      return box;
    }
  };

  PG.Slots = Slots;
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
