/* 패킷 가드 — 스프라이트 아틀라스. 번들(base64)이 있으면 그것, 없으면 임시 시트(PG.Art)를 한 장에 모은다. */
(function (PG) {
  'use strict';

  var MAX = 4096, PAD = 8; // PAD: 칸 둘레 투명 여백(mip 3단계까지 이웃 칸이 새지 않는다)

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

  // 선반 채우기. 들어가지 않으면 null
  function pack(cells, width, scale) {
    var x = 0, y = 0, rowH = 0, w = 0;
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      c.w = Math.max(1, Math.round(c.fw * scale)); c.h = Math.max(1, Math.round(c.fh * scale));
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
    var d = g.getImageData(c.x, c.y, c.w, c.h).data, x0 = c.w, y0 = c.h, x1 = -1, y1 = -1, x, y;
    for (y = 0; y < c.h; y++) for (x = 0; x < c.w; x++) if (d[(y * c.w + x) * 4 + 3] > 1) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - 4); y0 = Math.max(0, y0 - 4); x1 = Math.min(c.w, x1 + 5); y1 = Math.min(c.h, y1 + 5);
    return [(c.x + x0) / cv.width, (c.y + y0) / cv.height, (c.x + x1) / cv.width, (c.y + y1) / cv.height,
      (x0 + x1) / 2 / c.w - 0.5, (y0 + y1) / 2 / c.h - 0.5, (x1 - x0) / c.w, (y1 - y0) / c.h];
  }

  function Atlas(sheets) {
    this.sheets = {}; this._src = sheets; this._icons = {};
    var cells = [], id, i;
    for (id in sheets) {
      var m = sheets[id].meta, n = frameCount(m);
      for (i = 0; i < n; i++) {
        cells.push({ id: id, i: i, fw: m.frameWidth, fh: m.frameHeight,
          sx: (i % m.columns) * m.frameWidth, sy: Math.floor(i / m.columns) * m.frameHeight });
      }
      this.sheets[id] = { meta: m, frames: new Array(n), source: sheets[id].source };
    }
    cells.sort(function (a, b) { return b.fh - a.fh || (a.id < b.id ? -1 : a.id > b.id ? 1 : a.i - b.i); });
    var size = null, scale = 1;
    while (cells.length && !size) {
      size = pack(cells, 2048, scale) || pack(cells, MAX, scale);
      if (!size) scale *= 0.92;            // 너무 크면 전체를 조금씩 줄인다
      if (scale < 0.05) throw new Error('아틀라스에 넣을 수 없는 시트');
    }
    size = size || { w: 4, h: 4 };
    var cv = document.createElement('canvas');
    cv.width = Math.ceil(size.w / 8) * 8; cv.height = Math.ceil(size.h / 8) * 8;
    var g = cv.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    for (i = 0; i < cells.length; i++) {
      var c = cells[i];
      g.drawImage(sheets[c.id].image, c.sx, c.sy, c.fw, c.fh, c.x, c.y, c.w, c.h);
      this.sheets[c.id].frames[c.i] = { u0: c.x / cv.width, v0: c.y / cv.height, u1: (c.x + c.w) / cv.width, v1: (c.y + c.h) / cv.height, trim: trim(g, c, cv) };
    }
    this.canvas = cv; this.scale = scale;
  }

  Atlas.prototype.sheet = function (id) { return this.sheets[id]; };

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
    var cv = document.createElement('canvas'); cv.width = m.frameWidth; cv.height = m.frameHeight;
    cv.getContext('2d').drawImage(s.image, (i % m.columns) * m.frameWidth, Math.floor(i / m.columns) * m.frameHeight,
      m.frameWidth, m.frameHeight, 0, 0, m.frameWidth, m.frameHeight);
    return (this._icons[key] = cv.toDataURL('image/png'));
  };

  Atlas.load = function () {
    var out = {}, art = {}, jobs = [], b = PG.SPRITE_BUNDLE || {};
    Object.keys(b).forEach(function (id) {
      jobs.push(loadImage(b[id].src).then(function (im) {
        out[id] = { meta: b[id].meta, image: im, source: 'bundle' };
      }).catch(function () { console.warn('번들 그림이 깨져 임시 그림을 씀: ' + id); }));
    });
    // 묶음에서 읽지 못한 그림만 임시 그림으로 채운다
    return Promise.all(jobs).then(function () {
      try { art = PG.Art && PG.Art.sheets ? PG.Art.sheets(out) : {}; } catch (e) { console.warn('임시 그림을 만들지 못함: ' + e.message); }
      Object.keys(art).forEach(function (id) { if (!out[id]) out[id] = { meta: art[id].meta, image: art[id].canvas, source: 'art' }; });
      return new Atlas(out);
    });
  };

  PG.Atlas = Atlas;
})(globalThis.PG = globalThis.PG || {});
