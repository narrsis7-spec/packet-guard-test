/* 패킷 가드 — 바닥 흔적. 처치·폭발 자리의 그을음, 탄흔, 긁힌 자국, 멈춘 잔해를 화면 밖 버퍼 한 장에 구워 한 판 동안 쌓는다.
   굽는 것은 생긴 순간 한 번뿐이고 바닥 셰이더는 그 한 장만 읽으므로, 자국이 몇 개든 매 프레임의 값은 같다.
   상한: 한 프레임에 굽는 수(PER), 기다리는 수(QUEUE), 자리마다 쌓이는 짙기(FULL), 방마다 남는 잔해(SCRAP). 새 방이나 새 판이면 지운다.
   화면 전용이다. 규칙(sim)은 읽기만 하고, 난수도 따로 써서 다른 연출의 차례를 바꾸지 않는다. */
(function (PG) {
  'use strict';
  var PER = 48, QUEUE = 192, FULL = 3.2, SCRAP = 420, CELL = 70, EDGE = 24; // EDGE: 벽 밖으로 더 담는 폭
  var TAU = Math.PI * 2, KIND = { scrap: 0, chip: 3, streak: 5, bit: 6, scorch: 13 }, FL = 20;
  var seed = 1; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  function rr(a, b) { return a + (b - a) * rnd(); }

  // 색은 바닥 재질과 같은 감마 공간의 값(미리 곱한 알파). 바닥이 이것을 섞은 뒤에 빛을 받으므로 자국도 조명을 받는다
  var FS = [
    'uniform sampler2D u_atlas,u_noise;uniform float u_px;',
    'in vec2 v_loc;in vec2 v_uv;in vec2 v_nrm;flat in vec4 v_col;flat in vec4 v_ext;flat in vec4 v_ex2;flat in vec2 v_prm;flat in vec2 v_half;flat in int v_kind;flat in int v_layer;out vec4 o;',
    'void main(){vec3 c=vec3(0.);float a=v_col.a;',
    ' if(v_kind==0){vec4 t=texture(u_atlas,v_uv,-.4);if(t.a<.02)discard;vec3 s=t.rgb/t.a;c=mix(vec3(lum(s)),s,.30)*.40+.012;a*=t.a;}',   // 잔해: 식은 고철
    ' else if(v_kind==13){vec2 p=v_loc/v_ext.x;float r=length(p);if(r>=1.)discard;float sd=v_ext.y,an=atan(p.y,p.x);',                   // 그을음: 가운데가 짙고 바깥으로 줄기가 뻗는다
    '  float n=texture(u_noise,p*.21+sd).r,n2=texture(u_noise,p*.55-sd*3.).g,ray=textureLod(u_noise,vec2(an*.159155*2.,sd),0.).g;',
    '  float b=(1.-r)*1.30+(n-.5)*1.25+(n2-.5)*.45+(ray-.5)*.75*smoothstep(.15,.7,r)-.20;float d=smoothstep(0.,.75,b);',
    '  c=mix(vec3(.115,.105,.095),vec3(.030,.028,.027),smoothstep(.35,.95,d))+.05*smoothstep(.62,.85,n2)*smoothstep(.5,.2,r);a*=d*.90*smoothstep(1.,.82,r);}',
    ' else if(v_kind==3){vec2 p=v_loc/v_ext.x;float n=texture(u_noise,p*.13+v_ext.y).r;float r=length(p)+(n-.5)*.55;',                    // 탄흔: 파인 속과 깨진 밝은 테
    '  float in_=smoothstep(.52,.36,r),rim=smoothstep(.95,.70,r);if(rim<.01)discard;float lit=.5+.5*dot(p/max(length(p),.01),vec2(.55,.83));c=mix(mix(vec3(.12),vec3(.46,.45,.43),lit),vec3(.030),in_);a*=max(rim*.62,in_);}',
    ' else if(v_kind==5){float hl=v_ext.x,t=v_loc.x/hl;if(abs(t)>1.)discard;float n=texture(u_noise,vec2(v_loc.x*.0042+v_ext.z,v_ext.z)).g;', // 긁힌 자국
    '  float w=v_ext.y*(.35+.9*n)*(1.-t*t),d=abs(v_loc.y+(n-.5)*v_ext.y*.8);float k=smoothstep(w+u_px*.6,w-u_px*.6,d);float e=smoothstep(w*2.4+u_px,w,d);if(e<.01)discard;c=mix(vec3(.10,.095,.09),vec3(.032),k);c+=.22*smoothstep(.55,.8,n)*(1.-k)*step(0.,v_loc.y);a*=max(k,e*.45);}',
    ' else{vec2 q=abs(v_loc)-v_ext.xy;float d=max(q.x,q.y);a*=clamp(.5-d/u_px,0.,1.);c=v_col.rgb;}',                                      // 부스러기
    ' if(a<.004)discard;a=min(a,1.);o=vec4(clamp(c,0.,1.)*a,a);}'
  ].join('\n');

  function Ground(R) {
    this.R = R; this.gl = null; this.den = 0; this.q = new Float32Array(QUEUE * FL); this.n = 0; this.dirty = false; this.wipe = true; this.used = false; this.scraps = 0; this.dropped = 0; this.baked = 0;
    this.hx = PG.C.WALL_X + EDGE; this.hy = PG.C.WALL_Y + EDGE;
    this.gw = Math.ceil(this.hx * 2 / CELL); this.gh = Math.ceil(this.hy * 2 / CELL); this.ink = new Float32Array(this.gw * this.gh);
  }
  var P = Ground.prototype;

  // 다 지운다(새 방, 새 판)
  P.clear = function () { this.n = 0; this.wipe = true; this.used = false; this.scraps = 0; this.ink.fill(0); };
  // 그 자리에 더 쌓을 수 있는 몫 0~1. 짙어질수록 옅게 굽고, 가득 차면 굽지 않는다
  P._room = function (x, y, add) {
    var i = Math.floor((x + this.hx) / CELL), j = Math.floor((y + this.hy) / CELL), k, v; if (i < 0 || j < 0 || i >= this.gw || j >= this.gh) return 0;
    k = j * this.gw + i; v = 1 - this.ink[k] / FULL; if (v <= 0.04) return 0; this.ink[k] += add * v; return v;
  };
  P._put = function (kind, x, y, rot, hw, hh, p0, p1, e0, e1, e2, e3, r, g, b, a) {
    if (this.n >= QUEUE) { this.dropped++; return; }
    var d = this.q, i = this.n++ * FL; d[i] = x; d[i + 1] = y; d[i + 2] = hw; d[i + 3] = hh; d[i + 4] = rot; d[i + 5] = kind; d[i + 6] = p0; d[i + 7] = p1; d[i + 8] = e0; d[i + 9] = e1; d[i + 10] = e2; d[i + 11] = e3; d[i + 12] = r; d[i + 13] = g; d[i + 14] = b; d[i + 15] = a; d[i + 16] = d[i + 17] = d[i + 18] = d[i + 19] = 0; this.used = true;
  };
  P.scorch = function (x, y, r, a) { var v = this._room(x, y, Math.min(2.4, r * r / 2600) * a); if (v > 0) this._put(KIND.scorch, x, y, rnd() * TAU, r, r, 0, 0, r, rnd(), 0, 0, 0, 0, 0, a * (0.35 + 0.65 * v)); };
  P.chip = function (x, y, r) { var v = this._room(x, y, 0.05); if (v > 0) this._put(KIND.chip, x, y, 0, r, r, 0, 0, r, rnd(), 0, 0, 0, 0, 0, 0.55 + 0.4 * v); };
  P.streak = function (x1, y1, x2, y2, w, a) { var dx = x2 - x1, dy = y2 - y1, h = Math.sqrt(dx * dx + dy * dy) / 2; if (h < 4) return; var v = this._room((x1 + x2) / 2, (y1 + y2) / 2, 0.3 * a); if (v > 0) this._put(KIND.streak, (x1 + x2) / 2, (y1 + y2) / 2, Math.atan2(dy, dx), h, w * 3 + 2, 0, 0, h, w, rnd(), 0, 0, 0, 0, a * v); };
  // 멈춘 부품: 살아 있던 그림 그대로 바닥에 눌러앉는다. f 아틀라스의 칸, w 그린 크기
  P.scrap = function (f, x, y, rot, w) {
    if (this.scraps >= SCRAP || !(this._room(x, y, 0.16) > 0.2)) return; this.scraps++;
    var t = f.trim, u0 = f.u0, v0 = f.v0, u1 = f.u1, v1 = f.v1, hw = w / 2, hh = w / 2, ox = 0, oy = 0; if (t) { u0 = t[0]; v0 = t[1]; u1 = t[2]; v1 = t[3]; ox = t[4] * w; oy = t[5] * w; hw *= t[6]; hh *= t[7]; }
    var c = Math.cos(rot), s = Math.sin(rot), r = Math.max(hw, hh) * 1.5, cx = x + ox * c - oy * s, cy = y + ox * s + oy * c;
    this._put(KIND.scorch, cx + 2, cy + 3, 0, r, r, 0, 0, r, 0.31, 0, 0, 0, 0, 0, 0.6); // 닿은 자리의 그늘
    this._put(KIND.scrap, x, y, rot, hw, hh, ox, oy, u0, v0, u1, v1, 0, 0, 0, 0.94);
  };
  P.bit = function (x, y, rot, w, h, k) { if (this.scraps >= SCRAP || !(this._room(x, y, 0.05) > 0.2)) return; this.scraps++; this._put(KIND.bit, x, y, rot, w / 2, h / 2, 0, 0, w / 2, h / 2, 0, 0, k, k * 0.98, k * 0.95, 0.9); };

  // ───────── 그래픽 ─────────
  P._init = function (den) {
    var R = this.R, gl = R.gl, i, self = this; if (this.tex && this.gl === R._noiseTex) { gl.deleteTexture(this.tex); gl.deleteFramebuffer(this.fbo); }
    this.den = den; this.w = Math.round(this.hx * 2 * den); this.h = Math.round(this.hy * 2 * den);
    this.tex = R._tex(this.w, this.h, [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], gl.LINEAR); this.fbo = R._fbo(this.tex); this.wipe = true;
    if (this.gl !== R._noiseTex) { // 처음이거나 그래픽 문맥이 되살아났다
      this.gl = R._noiseTex; this.pr = R._prog(PG.Renderer.VS_INST, FS); this.vbo = gl.createBuffer(); this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, PER * FL * 4, gl.DYNAMIC_DRAW);
      for (i = 0; i < 5; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FL * 4, i * 16); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null);
    }
  };
  // 렌더러가 프레임마다 바닥을 그리기 전에 부른다. 쌓인 것을 PER개까지만 굽는다. 돌려주는 값: 바닥이 이 버퍼를 읽어야 하는지
  P.flush = function () {
    var R = this.R, gl = R.gl, need = R.viewScale() * R.info.w / R._css.w, den = this.den, want = Math.max(0.6, Math.min(1.2, Math.ceil(need * 5) / 5)), n, u;
    if (this.gl !== R._noiseTex) { this._init(want); } else if (want > den + 0.25 && !this.used) this._init(want); // 화면이 커졌으면 비어 있을 때만 더 촘촘하게 다시 만든다
    if (this.wipe) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.w, this.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.wipe = false; }
    if (this.n && R._done(this.pr)) {
      R._fin(this.pr); n = Math.min(PER, this.n); u = this.pr.u;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.w, this.h); gl.useProgram(this.pr.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      R._bind(0, R._atlasTex); R._bind(1, R._noiseTex); gl.uniform1i(u.u_atlas, 0); gl.uniform1i(u.u_noise, 1); gl.uniform1f(u.u_px, 1 / this.den); gl.uniform4f(u.u_view, 1 / this.hx, 0, 0, 1 / this.hy); gl.uniform2f(u.u_viewT, 0, 0);
      gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.q, 0, n * FL); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.bindVertexArray(null); gl.disable(gl.BLEND);
      if (this.n > n) this.q.copyWithin(0, n * FL, this.n * FL); this.n -= n; this.baked += n;
    }
    return this.used;
  };
  // 방이 바뀌었거나 새 판이면 지운다. 같은 방의 보스 경보에서는 남긴다
  P.sync = function (look, sim) {
    var room = String(look ? look.a : 's1').slice(0, 2); if (this.sim !== sim || this.at !== room) { this.sim = sim; this.at = room; this.clear(); }
  };
  P.near = function (x, y) { return Math.abs(x) < this.hx - EDGE - 6 && Math.abs(y) < this.hy - EDGE - 6; };
  PG.Ground = Ground;

  // ───────── 사건 → 흔적. 이펙트 쪽 코드는 건드리지 않고 지나가는 사건만 본다 ─────────
  var F = PG.Fx.prototype, V = PG.View.prototype, decal = F.decal, event = F.event, arm = V.armEvent;
  F.decal = function (x, y, r, col) { var g = this.ground; if (g) g.scorch(x, y, r * 1.25, 0.72); return decal.call(this, x, y, r, col); }; // 달아오른 자국은 원래대로 식고, 그 아래에 그을음이 남는다
  F.event = function (ev, sim) {
    var g = this.ground, a, i, d, r; if (g) switch (ev.t) {
      case 'kill': if (PG.isBoss(ev.type)) break; r = ev.r || 14; g.scorch(ev.x + rr(-6, 6), ev.y + rr(-6, 6), r * rr(1.3, 2.0), 0.42); if (rnd() < 0.4) { a = Math.atan2(ev.vy || 0, ev.vx || 0) + rr(-0.5, 0.5); g.streak(ev.x, ev.y, ev.x + Math.cos(a) * r * rr(2, 4), ev.y + Math.sin(a) * r * rr(2, 4), rr(1.4, 2.8), 0.5); } break;
      case 'hit': if (ev.kind === 'laser' || ev.kind === 'frost' || ev.kind === 'burn' || ev.kind === 'empfield' || rnd() > (ev.crit ? 0.6 : 0.2)) break; a = Math.atan2(-ev.ny, -ev.nx) + rr(-0.35, 0.35); d = rr(22, 90); if (g.near(ev.x + Math.cos(a) * d, ev.y + Math.sin(a) * d)) g.chip(ev.x + Math.cos(a) * d, ev.y + Math.sin(a) * d, ev.crit ? rr(6, 10) : rr(3.5, 6)); break;
      case 'bounce': if (g.near(ev.x, ev.y)) g.chip(ev.x, ev.y, rr(3, 5)); break;
      case 'blast': case 'chainBoom': g.scorch(ev.x, ev.y, Math.min(130, ev.r * 0.6), 0.6); break;
      case 'bossPhase': if (sim.boss) g.scorch(sim.boss.b.x, sim.boss.b.y, 190, 0.7); break;
      case 'bossDie': g.scorch(ev.x, ev.y, 300, 0.95); for (i = 0; i < 16; i++) { a = i / 16 * TAU + rr(-0.15, 0.15); d = rr(90, 150); g.streak(ev.x + Math.cos(a) * d, ev.y + Math.sin(a) * d, ev.x + Math.cos(a) * d * rr(1.8, 3), ev.y + Math.sin(a) * d * rr(1.8, 3), rr(3, 7), 0.8); } break;
    }
    return event.call(this, ev, sim);
  };
  if (arm) V.armEvent = function (ev) {
    var g = this.fx.ground, dx, dy, d, i; if (g && ev.t === 'rail') { // 레일건이 지나간 줄
      dx = ev.x2 - ev.x; dy = ev.y2 - ev.y; d = Math.sqrt(dx * dx + dy * dy) || 1; g.streak(ev.x + dx / d * 90, ev.y + dy / d * 90, ev.x2, ev.y2, 3.2, 0.62); for (i = 0; i < 3; i++) g.chip(ev.x2 - dx / d * rr(6, 40) + rr(-14, 14), ev.y2 - dy / d * rr(6, 40) + rr(-14, 14), rr(5, 9));
    }
    return arm.call(this, ev);
  };
})(globalThis.PG = globalThis.PG || {});
