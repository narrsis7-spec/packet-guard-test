/* 패킷 가드 — 스프라이트 아틀라스. 번들(base64)이 있으면 그것, 없으면 임시 시트(PG.Art)를 한 장에 모은다. */
(function (PG) {
  'use strict';

  var MAX = 4096, PAD = 8; // PAD: 칸 둘레 투명 여백(mip 3단계까지 이웃 칸이 새지 않는다)

  // 3단의 그림은 조금 줄여 넣는다. 그대로 넣으면 한 장(4096)이 넘쳐 모든 그림이 함께 작아진다(0.92 → 0.78)
  var FIT = { kraken_boss: 0.76, kraken_boss_debris: 0.76, kraken_arm: 0.76, zero_day_boss: 0.9, zero_day_boss_debris: 0.76, logic_bomb: 0.76, logic_bomb_debris: 0.76, mitm_phantom: 0.76, mitm_phantom_debris: 0.76, worm_hive: 0.76, worm_hive_debris: 0.76 };

  function loadImage(src) {
    return new Promise(function (ok, no) {
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = function () { no(new Error('그림을 읽지 못함')); };
      im.src = src;
    });
  }

  function frameCount(meta) {
    var n = 0, k;
    if (meta.icons) n = meta.icons.length;
    if (meta.animations) for (k in meta.animations) meta.animations[k].frames.forEach(function (f) { n = Math.max(n, f + 1); });
    return Math.min(n || meta.columns * meta.rows, meta.columns * meta.rows);
  }

  // 실제로 그리는 칸만. 아이콘은 버튼이 원본에서 바로 읽으므로(icon) 넣지 않고, 어느 동작도 쓰지 않는 빈칸도 뺀다
  function used(meta, n) {
    var on = [], k, i;
    if (meta.icons) return on;
    if (meta.animations) { for (k in meta.animations) meta.animations[k].frames.forEach(function (f) { if (f < n) on[f] = true; }); return on; }
    for (i = 0; i < n; i++) on[i] = true;
    return on;
  }

  // 선반 채우기. 들어가지 않으면 null
  function pack(cells, width, scale) {
    var x = 0, y = 0, rowH = 0, w = 0;
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      c.w = Math.max(1, Math.round(c.fw * scale * c.fit)); c.h = Math.max(1, Math.round(c.fh * scale * c.fit));
      var tw = c.w + PAD * 2, th = c.h + PAD * 2;
      if (tw > width) return null;
      if (x + tw > width) { x = 0; y += rowH; rowH = 0; }
      c.x = x + PAD; c.y = y + PAD;
      x += tw; rowH = Math.max(rowH, th); w = Math.max(w, x);
      if (y + rowH > MAX) return null;
    }
    return { w: w, h: y + rowH };
  }

  // 그림이 실제로 있는 네모 [u0,v0,u1,v1, 가운데 치우침 x,y, 크기 비율 x,y]. 투명한 둘레를 칠하지 않으려고 쓴다
  function trim(g, c, cv) {
    var d = (c.px = g.getImageData(c.x, c.y, c.w, c.h)).data, x0 = c.w, y0 = c.h, x1 = -1, y1 = -1, x, y;
    for (y = 0; y < c.h; y++) for (x = 0; x < c.w; x++) if (d[(y * c.w + x) * 4 + 3] > 1) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - 4); y0 = Math.max(0, y0 - 4); x1 = Math.min(c.w, x1 + 5); y1 = Math.min(c.h, y1 + 5);
    return [(c.x + x0) / cv.width, (c.y + y0) / cv.height, (c.x + x1) / cv.width, (c.y + y1) / cv.height,
      (x0 + x1) / 2 / c.w - 0.5, (y0 + y1) / 2 / c.h - 0.5, (x1 - x0) / c.w, (y1 - y0) / c.h];
  }

  /* metas: { id: meta }. 자리는 처음에 모두 정해 두고, 그림은 오는 대로 put()으로 채운다. 그래서 그림이 늦게 와도 좌표가 바뀌지 않는다 */
  function Atlas(metas) {
    this.sheets = {}; this._src = {}; this._icons = {}; this._cuts = {}; this._cells = {}; this._dirty = [];
    var cells = [], id, i;
    for (id in metas) {
      var m = metas[id], n = frameCount(m), on = used(m, n), l = this._cells[id] = [];
      for (i = 0; i < n; i++) {
        if (!on[i]) continue;
        l.push({ id: id, i: i, fit: FIT[id] || 1, fw: m.frameWidth, fh: m.frameHeight,
          sx: (i % m.columns) * m.frameWidth, sy: Math.floor(i / m.columns) * m.frameHeight });
        cells.push(l[l.length - 1]);
      }
      this.sheets[id] = { meta: m, frames: new Array(n), source: '' };
    }
    cells.sort(function (a, b) { return b.fh * b.fit - a.fh * a.fit || (a.id < b.id ? -1 : a.id > b.id ? 1 : a.i - b.i); });
    var size = null, scale = 1;
    while (cells.length && !size) {
      size = pack(cells, 2048, scale) || pack(cells, MAX, scale);
      if (!size) scale *= 0.92;            // 너무 크면 전체를 조금씩 줄인다
      if (scale < 0.05) throw new Error('아틀라스에 넣을 수 없는 시트');
    }
    size = size || { w: 4, h: 4 };
    var cv = document.createElement('canvas');
    cv.width = Math.ceil(size.w / 8) * 8; cv.height = Math.ceil(size.h / 8) * 8;
    this._g = cv.getContext('2d', { willReadFrequently: true });
    this._g.imageSmoothingQuality = 'high';
    this.canvas = cv; this.scale = scale;
    for (i = 0; i < cells.length; i++) { var c = cells[i]; this.sheets[c.id].frames[c.i] = { u0: c.x / cv.width, v0: c.y / cv.height, u1: (c.x + c.w) / cv.width, v1: (c.y + c.h) / cv.height, trim: null }; }
  }

  // 시트 하나를 채운다. art면 임시 그림이라 칸 차례가 다를 수 있어 동작 이름으로 맞춘다
  Atlas.prototype.put = function (id, image, source, artMeta) {
    var s = this.sheets[id], g = this._g, l = this._cells[id], from = artMeta && artFrames(s.meta, artMeta), i, c, k, m = artMeta || s.meta;
    if (!s) return;
    for (i = 0; i < l.length; i++) {
      c = l[i]; g.clearRect(c.x - 1, c.y - 1, c.w + 2, c.h + 2); k = from ? from[c.i] : c.i; if (!(k >= 0)) continue;
      g.drawImage(image, (k % m.columns) * m.frameWidth, Math.floor(k / m.columns) * m.frameHeight, m.frameWidth, m.frameHeight, c.x, c.y, c.w, c.h);
      s.frames[c.i].trim = trim(g, c, this.canvas);
    }
    s.source = source; this._src[id] = { meta: m, image: image }; this._dirty = this._dirty.concat(l);
    for (k in this._icons) if (k.indexOf(id + '/') === 0) delete this._icons[k];
    // 버튼과 카드에 쓸 칸은 시트가 풀려 있는 지금 오려 둔다. 나중에 오리면 버려진 시트를 통째로 다시 푸느라 카드 화면이 0.3초 멈췄다(보스 시트 하나에 0.16초)
    var cuts = this._cuts[id] = {}, a = this._anim(id, 'move');
    if (m.icons) m.icons.forEach(function (n, i) { cuts[i] = cut(m, image, i); }); else if (a) cuts[a.frames[0]] = cut(m, image, a.frames[0]);
  };
  // 시트의 i번 칸을 원래 크기로 오린다. 메모리에 두는 캔버스라야(willReadFrequently) PNG로 바꿀 때 그래픽에서 되읽지 않는다
  function cut(m, image, i) {
    var cv = document.createElement('canvas'), w = m.frameWidth, h = m.frameHeight; cv.width = w; cv.height = h;
    cv.getContext('2d', { willReadFrequently: true }).drawImage(image, (i % m.columns) * w, Math.floor(i / m.columns) * h, w, h, 0, 0, w, h);
    return cv;
  }
  function artFrames(meta, art) { // 우리 칸 번호 → 임시 그림의 칸 번호
    var out = [], n = frameCount(meta), a, b, k; for (k = 0; k < n; k++) out[k] = meta.icons ? (art.icons ? art.icons.indexOf(meta.icons[k]) : -1) : meta.animations ? 0 : k < frameCount(art) ? k : -1;
    for (k in meta.animations || {}) { a = meta.animations[k]; b = art.animations && (art.animations[k] || art.animations.move || art.animations.idle); if (b) a.frames.forEach(function (f, i) { out[f] = b.frames[Math.min(b.frames.length - 1, Math.floor(i * b.frames.length / a.frames.length))]; }); }
    return out;
  }
  // 새로 채운 칸만 그래픽에 올린다(전체를 다시 올리면 화면이 멈칫한다)
  Atlas.prototype.upload = function (R) {
    var l = this._dirty, gl = R.gl, i, c; if (!l.length || gl.isContextLost()) return; this._dirty = [];
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R._atlasTex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (i = 0; i < l.length; i++) { c = l[i]; gl.texSubImage2D(gl.TEXTURE_2D, 0, c.x, c.y, gl.RGBA, gl.UNSIGNED_BYTE, c.px || this._g.getImageData(c.x, c.y, c.w, c.h)); c.px = null; }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
  };
  Atlas.prototype.ready = function (id) { var s = this.sheets[id]; return !!s && !!s.source; };

  // 부품 시트는 다 온 뒤에만 준다(그 전에는 코드로 그린 파편이 대신한다). 나머지는 그림이 오기 전에도 크기를 알 수 있다
  Atlas.prototype.sheet = function (id) { var s = this.sheets[id]; return s && s.meta.parts && !s.source ? undefined : s; };

  // 없는 애니메이션 이름이면 기본 동작으로 대신한다
  Atlas.prototype._anim = function (id, name) {
    var s = this.sheets[id]; if (!s) return null;
    var a = s.meta.animations; if (!a) return null;
    return a[name] || a.move || a.idle || a[Object.keys(a)[0]] || null;
  };

  Atlas.prototype.frame = function (id, anim, t) {
    var s = this.sheets[id]; if (!s) return null;
    var a = this._anim(id, anim); if (!a || !a.frames.length) return s.frames[0];
    var n = a.frames.length, k = Math.floor(Math.max(0, t || 0) * a.fps);
    k = a.loop ? k % n : Math.min(k, n - 1);
    return s.frames[a.frames[k]] || s.frames[0];
  };

  Atlas.prototype.animLen = function (id, anim) {
    var a = this._anim(id, anim);
    return a ? a.frames.length / a.fps : 0;
  };

  // DOM에서 쓸 그림 주소. name은 icons 이름, 아니면 애니메이션 이름의 첫 칸
  Atlas.prototype.icon = function (sheetId, name) {
    var key = sheetId + '/' + name;
    if (this._icons[key]) return this._icons[key];
    var s = this._src[sheetId]; if (!s) return '';
    var m = s.meta, i = m.icons ? m.icons.indexOf(name) : -1;
    if (i < 0) { var a = this._anim(sheetId, name); i = a ? a.frames[0] : 0; }
    var c = this._cuts[sheetId], cv = c[i] || cut(m, s.image, i); delete c[i]; // 주소를 만들면 오린 것은 놓아준다
    return (this._icons[key] = cv.toDataURL('image/png'));
  };

  var BASIC = { core: 1, spam_bot: 1, bug_worm: 1, crawler: 1, ddos_tank: 1, ransom_boss: 1, turret: 1, proxy_drone: 1, icons_cards: 1, icons_overclock: 1, cipher: 1, backup_bot: 1 }; // js/art.js가 그리는 것
  // 빠진 시트를 코드로 그린 임시 그림으로 채운다. 진짜 그림이 나중에 오면 그때 바뀐다
  Atlas.prototype.fill = function (ids) {
    var self = this, want = {}, skip = {}, art = {}, any = false;
    ids.forEach(function (id) { // 임시 그림이 없는 새 적·무기는 크기가 비슷한 것으로 대신한다. 안 보이는 적은 없어야 한다
      var s = self.sheets[id]; if (!s || self.ready(id) || s.meta.parts || id === 'elite_ring') return; any = true;
      want[id] = BASIC[id] ? id : s.meta.icons ? '' : /^weapon_/.test(id) ? 'turret' : s.meta.frameWidth >= 384 ? 'ransom_boss' : s.meta.frameWidth >= 192 ? 'ddos_tank' : 'spam_bot';
    });
    if (!any) return; for (var k in BASIC) skip[k] = 1; for (k in want) delete skip[want[k]];
    try { art = PG.Art && PG.Art.sheets ? PG.Art.sheets(skip) : {}; } catch (e) { console.warn('임시 그림을 만들지 못함: ' + e.message); }
    Object.keys(want).forEach(function (id) { var o = art[want[id]]; if (o) self.put(id, o.canvas, 'art', o.meta); });
  };

  /* 조각이 오는 대로 채우는 아틀라스. on(ids): 그림이 채워질 때마다. 시트 하나씩 풀어 한 화면에 하나만 채운다 */
  Atlas.open = function (on) {
    var L = PG.Loader, metas = {}, id, art, a, q = [], run = false, failed = {};
    for (id in L.meta) metas[id] = L.meta[id];
    try { art = PG.Art && PG.Art.sheets ? PG.Art.sheets(metas) : {}; } catch (e) { art = {}; } // 묶음에 아예 없는 시트만 임시 그림으로
    for (id in art) if (!metas[id]) metas[id] = art[id].meta;
    a = new Atlas(metas); for (id in art) if (!L.meta[id]) a.put(id, art[id].canvas, 'art');
    function next() {
      if (!q.length) { run = false; return; } run = true; var id = q.shift(), t = null;
      function go() { if (!t) return; clearTimeout(t); t = null; next(); }
      loadImage(L.src(id)).then(function (im) { a.put(id, im, 'bundle'); L.drop(id); }, function () { console.warn('그림이 깨져 임시 그림을 씀: ' + id); a.fill([id]); failed[id] = true; L.drop(id); }).then(function () { if (on) on(id); t = setTimeout(go, 60); requestAnimationFrame(go); });
    }
    L.give(function (ids) { ids.forEach(function (id) { if (a.sheets[id]) q.push(id); }); if (!run) next(); });
    // g번 웨이브까지 쓰는 시트가 다 채워졌는지, 아직 빠진 시트
    a.missing = function (g) { return L.need(g).filter(function (id) { return a.sheets[id] && !a.ready(id) && !failed[id]; }); };
    return a;
  };

  // 모두 채워진 뒤에 주는 옛 방식(시험 화면). SPRITE_BUNDLE을 직접 준 시험은 그것을 쓴다
  Atlas.load = function () {
    var b = PG.SPRITE_BUNDLE;
    if (!b && PG.Loader) return new Promise(function (ok) { var a = Atlas.open(see), n = PG.Loader.last(), t = setInterval(see, 500); function see() { if (!a) return; if (!a.missing(n).length || PG.Loader.quiet() > 12) { clearInterval(t); a.fill(a.missing(n)); ok(a); } } });
    b = b || {}; var out = {}, art = {}, jobs = Object.keys(b).map(function (id) { return loadImage(b[id].src).then(function (im) { out[id] = { meta: b[id].meta, image: im, source: 'bundle' }; }, function () { console.warn('번들 그림이 깨져 임시 그림을 씀: ' + id); }); });
    return Promise.all(jobs).then(function () {
      try { art = PG.Art && PG.Art.sheets ? PG.Art.sheets(out) : {}; } catch (e) { console.warn('임시 그림을 만들지 못함: ' + e.message); }
      Object.keys(art).forEach(function (id) { if (!out[id]) out[id] = { meta: art[id].meta, image: art[id].canvas, source: 'art' }; });
      var m = {}, id, a; for (id in out) m[id] = out[id].meta; a = new Atlas(m); for (id in out) a.put(id, out[id].image, out[id].source); return a;
    });
  };

  PG.Atlas = Atlas;
})(globalThis.PG = globalThis.PG || {});
