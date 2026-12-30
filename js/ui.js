/* 패킷 가드 — 화면과 조작(DOM). 약속은 docs/architecture.md의 PG.UI.
   매 프레임 부르는 hud()는 바뀐 값만 DOM에 쓰고, 움직임은 transform·opacity만 쓴다. */
(function (PG) {
  'use strict';
  const D = document;

  /* ---------- 미리 만들어 두는 문자열(매 프레임 새 문자열을 만들지 않으려고) ---------- */
  const BAR_N = 600, SX = [], SEC = [];
  for (let i = 0; i <= BAR_N; i++) SX.push('scaleX(' + (i / BAR_N).toFixed(4) + ')');
  const sec = v => { const i = Math.max(0, Math.ceil(v * 10 - 0.001)); return SEC[i] || (SEC[i] = (i / 10).toFixed(1) + '초'); };
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const tail = (w, a, b) => w + ((w.charCodeAt(w.length - 1) - 0xAC00) % 28 > 0 ? a : b), eul = w => tail(w, '을', '를'), gwa = w => tail(w, '과', '와'); // 받침에 맞는 조사
  const ADVICE = { spam_bot: '떼가 붙기 전 방화벽으로 밀치기', bug_worm: '갈라진 조각은 연사로 정리', crawler: '원거리 크롤러부터 조준', ddos_tank: '접근 전 집중 사격', ransom_boss: '암호 블록 파괴 시 적 탄 감소',
    trojan: '트로이 처치 시 주변 보호막 해제', fork_bomb: '파편이 닿지 않게 멀리서 폭파', fork_shard: '흩어진 파편은 방화벽으로 밀치기', cryptojacker: '탄을 끌어당김 · 주변 적부터 처치', rootkit_boss: '초록 신호로 은신 해제 · 약화',
    logic_bomb: '적이 뭉쳤을 때 가운데서 폭파', mitm_phantom: '정면 탄 반사 · 레이저·번개·EMP 사용', worm_hive: '웜이 늘기 전 둥지부터 처치', zero_day_boss: '초록 틈에 연사 · 창은 방화벽으로 차단' };
  const num = n => String(Math.floor(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const mmss = t => { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  const el = html => { const t = D.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const byId = (list, id) => { for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; };

  const svg = (box, body, cls) => '<svg class="' + (cls || 'sv') + '" viewBox="0 0 ' + box + ' ' + box + '" aria-hidden="true">' + body + '</svg>';
  const I = {
    chip: svg(32, '<path stroke="#8be2e7" stroke-width="3" d="M10 1v30M16 1v30M22 1v30M1 10h30M1 16h30M1 22h30"/><rect x="5" y="5" width="22" height="22" rx="3" fill="#28636e" stroke="#9be8ea" stroke-width="2"/><path d="M11 11h10v10H11z" fill="#acf8ed"/>'),
    gold: svg(32, '<path d="M10 2h12l8 8v12l-8 8H10l-8-8V10z" fill="#7A4B05"/><path d="M11 4.5h10l6.500 6.500v10L21 27.500H11L4.500 21V11z" fill="#D9942B"/><path d="M11 4.500h10l6.500 6.500H4.500z" fill="#FFD27A"/><path d="M12 11h8v3h-5v4h5v3h-8z" fill="#5A3503"/>'),
    pause: svg(24, '<path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/>'),
    play: svg(24, '<path d="M6 3l14 9-14 9z" fill="currentColor"/>'),
    arrow: svg(24, '<path d="M3 12h15M12 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.600"/>'),
    cpu: svg(64, '<path d="M20 8v8M32 8v8M44 8v8M20 48v8M32 48v8M44 48v8M8 20h8M8 32h8M8 44h8M48 20h8M48 32h8M48 44h8" stroke="#6D6F6E" stroke-width="3"/><path d="M20 15h29v29l-5 5H15V20z" fill="#191B1C" stroke="currentColor" stroke-width="3"/><path d="M26 25h13v10l-4 4H25V26z" fill="currentColor"/>'),
    ram: svg(64, '<path d="M5 18h54v22H35v4h-6v-4H5z" fill="#191B1C" stroke="currentColor" stroke-width="3"/><path d="M12 24h9v10h-9zM27 24h9v10h-9zM43 24h9v10h-9z" fill="currentColor"/><path d="M10 45v6M17 45v6M24 45v6M40 45v6M47 45v6M54 45v6" stroke="#D9942B" stroke-width="3"/>'),
    sink: svg(64, '<path d="M8 46h48v8H8z" fill="currentColor"/><path d="M12 46V22M20 46V22M28 46V22M36 46V22M44 46V22M52 46V22" stroke="currentColor" stroke-width="4"/><path d="M18 16c-4-4 4-5 0-10M32 16c-4-4 4-5 0-10M46 16c-4-4 4-5 0-10" fill="none" stroke="#D9942B" stroke-width="2.600"/>'),
    miner: svg(64, '<path d="M8 10h48v16H8zM8 38h22v16H8z" fill="#191B1C" stroke="currentColor" stroke-width="3"/><path d="M14 18h20M14 46h9" stroke="currentColor" stroke-width="3"/><path d="M44 15h6v6h-6z" fill="#8FB56C"/><path d="M41 34h10l7 7v8l-7 7H41l-7-7v-8z" fill="#D9942B"/><path d="M43 41h7M43 41v8h7" fill="none" stroke="#5A3503" stroke-width="3"/>'),
    // 오버클럭 상징: 작은 고리 안에서도 윤곽만으로 구분되게(탄환 줄, 방패, 십자, 눈송이)
    rapid_fire: svg(48, '<path d="M21 6h12l9 4.500-9 4.500H21zM21 33h12l9 4.500-9 4.500H21zM17 19.500h14l10 4.500-10 4.500H17z" fill="currentColor"/><path d="M8 10.500h9M3 24h10M8 37.500h9" stroke="currentColor" stroke-width="4" opacity=".6"/>'),
    firewall: svg(48, '<path d="M24 4l17 6v13c0 11-7 17-17 21C14 40 7 34 7 23V10z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M24 11v26c-7-3-11-7-11-14v-8z" fill="currentColor"/>'),
    repair: svg(48, '<path d="M17 5h14v12h12v14H31v12H17V31H5V17h12z" fill="currentColor"/>'),
    cooling: svg(48, '<g fill="none" stroke="currentColor" stroke-width="3.800" stroke-linecap="round">' + [0, 60, 120, 180, 240, 300].map(a => '<path transform="rotate(' + a + ' 24 24)" d="M24 24V4M17.500 7.500L24 13.500l6.500-6"/>').join('') + '</g>'),
    blank: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M16 10h38v38l-6 6H10V16z" fill="none" stroke="#A8A49A" stroke-width="4"/><path d="M22 24h20M22 32h20M22 40h12" stroke="#A8A49A" stroke-width="4"/></svg>')
  };
  const LOGO = '<svg class="logo" viewBox="-8 -4 476 112" role="img" aria-label="패킷 가드"><g fill="none" stroke-width="13" stroke-linejoin="bevel">' +
    '<path class="lg-b" d="M2 20H54M16 20V76M40 20V76M0 80H56M70 8V94M92 2V102M70 50H92"/>' +
    '<path class="lg-b" transform="translate(112)" d="M6 12H56V54M8 33H56M88 2V60M50 62V72L16 98M50 72L90 98"/>' +
    '<path class="lg-a" transform="translate(250)" d="M6 16H54V56L28 92M78 2V102M78 48H102"/>' +
    '<path class="lg-a" transform="translate(364)" d="M88 12H16V54H90M0 86H102"/></g></svg>';
  const CHAIN = (() => { // 잠긴 버튼 위에 걸리는 사슬
    let a = '', b = '';
    for (let i = 0; i < 13; i++) {
      const x = -6 + i * 18, flat = i % 2;
      const link = flat ? '<path d="M-10 0H10" stroke-width="5"/>' : '<rect x="-11" y="-6.500" width="22" height="13" rx="6" stroke-width="4.500"/>';
      a += '<g transform="translate(' + x + ' ' + (10 + i * 5.6) + ') rotate(17)">' + link + '</g>';
      b += '<g transform="translate(' + x + ' ' + (78 - i * 5.6) + ') rotate(-17)">' + link + '</g>';
    }
    return '<span class="chain"><svg class="ch1" viewBox="0 0 208 88">' + '<g fill="none" stroke="#FF6B7A">' + a + '</g></svg>' +
      '<svg class="ch2" viewBox="0 0 208 88"><g fill="none" stroke="#C93A4E">' + b + '</g></svg></span>';
  })();
  const rays = () => { // 이겼을 때 코어에서 퍼지는 빛줄기. 작은 그림 한 장을 크게 늘려 돌리기만 한다
    const c = D.createElement('canvas'), g = c.getContext('2d'), R = 320; c.width = c.height = R * 2;
    const f = g.createRadialGradient(R, R, 0, R, R, R);
    f.addColorStop(0, 'rgba(165,243,252,0)'); f.addColorStop(.1, 'rgba(165,243,252,0)'); f.addColorStop(.2, 'rgba(103,232,249,.42)'); f.addColorStop(.55, 'rgba(34,211,238,.2)'); f.addColorStop(1, 'rgba(34,211,238,0)');
    g.fillStyle = f; g.filter = 'blur(3px)';
    for (let i = 0; i < 15; i++) { const a = i / 15 * 6.2832 + (i % 4) * .05, w = [.035, .1, .055, .15, .07][i % 5]; g.beginPath(); g.moveTo(R, R); g.arc(R, R, R, a - w, a + w); g.fill(); }
    return c;
  };
  // 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Ti (0x00002208) Direct3D11 vs_5_0 ps_5_0, D3D11)' → 'NVIDIA GeForce RTX 3080 Ti'
  const gpuName = raw => {
    const m = /^ANGLE \((.*)\)$/.exec(raw), part = m ? m[1].split(', ') : [raw];
    return (part[1] || part[0]).replace(/^ANGLE Metal Renderer: /, '').replace(/\s*\(0x[0-9a-f]+\)/i, '').replace(/\s+(Direct3D|OpenGL|Vulkan|vs_\d).*$/, '').trim() || raw;
  };
  const GLYPH = '█▓▒░#%&$@!?0123456789ABCDEF';
  const TIER = [5, 10, 20, 40, 80];
  const PHASE = { ransom_boss: ['핑 살포', '버튼 암호화', '돌진'], rootkit_boss: ['은신', '뿌리', '중력 우물'], zero_day_boss: ['결정 장갑', '능력 탈취', '태양풍'] };
  const MAIN_SFX = { pause: 1, resume: 1, speed: 1, upgrades: 1 }; // 딸깍 소리를 main이 내는 것(겹치지 않게)
  const TRAIT = { rapid: '연사', pierce: '관통', multishot: '탄 수', critical: '치명', blast: '폭발' };
  const dev = new URLSearchParams(location.search).get('debug') === '1';
  const rank = c => PG.CARD_TIER[c.tier].name;
  const badge = c => '<span class="grade" data-grade="' + c.tier + '">' + rank(c) + '</span>' + (c.kind === 'evo' && c.tier === 'legend' ? '<span class="evo-tag">진화</span>' : '');

  /* ---------- 움직임 틀 ---------- */
  const SPRING = 'cubic-bezier(.2,1.7,.4,1)';
  const K = {
    squish: [{ filter: 'brightness(.78)' }, { filter: 'brightness(1.12)', offset: .3 }, { filter: 'brightness(1)' }],
    deny: [{ transform: 'translateX(0)' }, { transform: 'translateX(-.11rem)' }, { transform: 'translateX(.1rem)' }, { transform: 'translateX(-.07rem)' }, { transform: 'translateX(.04rem)' }, { transform: 'none' }],
    jolt: [{ transform: 'translate(-.07rem,.03rem)' }, { transform: 'translate(.06rem,-.03rem)' }, { transform: 'translate(-.03rem,.02rem)' }, { transform: 'none' }],
    flash: [{ opacity: .95 }, { opacity: 0 }],
    pop: [{ transform: 'scale(1.32)' }, { transform: 'scale(.94)', offset: .55 }, { transform: 'none' }],
    grow: [{ transform: 'scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], // 다 자란 크기를 넘지 않는다: 위 막대의 도움말 판이 보스 체력 막대와 단추를 덮지 않게
    goldpop: [{ transform: 'scale(1.2)', color: '#fff' }, { transform: 'scale(.97)', offset: .5 }, { transform: 'none' }], // 위아래 글자를 덮지 않는 만큼만
    bigpop: [{ transform: 'scale(1.75) rotate(-5deg)' }, { transform: 'scale(.9) rotate(1deg)', offset: .5 }, { transform: 'scale(1.05)', offset: .75 }, { transform: 'none' }],
    gain: [{ transform: 'scale(1.14)' }, { transform: 'scale(.97)', offset: .55 }, { transform: 'none' }],
    float: [{ transform: 'translateY(.06rem) scale(.7)', opacity: 0 }, { transform: 'translateY(0) scale(1.15)', opacity: 1, offset: .2 }, { transform: 'translateY(.02rem) scale(1)', opacity: 1, offset: .6 }, { transform: 'translateY(-.14rem)', opacity: 0 }],
    beat: [{ transform: 'scale(1)', opacity: .9 }, { transform: 'scale(1.32)', opacity: 0 }],
    why: [{ transform: 'translate(-50%,.1rem) scale(.8)', opacity: 0 }, { transform: 'translate(-50%,0) scale(1.05)', opacity: 1, offset: .12 }, { transform: 'translate(-50%,0)', opacity: 1, offset: .85 }, { transform: 'translate(-50%,-.05rem)', opacity: 0 }],
    drop: [{ transform: 'translateY(-.5rem) scale(1.7)', opacity: 0 }, { transform: 'scale(.88)', opacity: 1, offset: .6 }, { transform: 'none' }]
  };
  const SHAKY = { deny: 1, jolt: 1 };

  PG.UI = class UI {
    constructor(rootEl, opts) {
      this.root = rootEl; this.o = opts || {}; this.name = ''; this.from = '';
      this.rm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
      this.vol = 0.7; this.muted = false; this.debug = false; this.speed = 1;
      this.save = null; this.sim = null; this._t = performance.now(); this._timers = new Set();
      rootEl.classList.add('pg-ui');
      this.keys = true; this._setKeys(!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches));
      this._build(); this._listen();
    }

    /* ---------- 배치: wide 넓은 화면, port 세로(전장을 돌려 크게), land 낮은 가로(단추를 양옆에) ----------
       전장을 놓을 자리(css px)를 돌려준다. wide면 rect가 null(화면 전체) */
    layout() {
      const W = Math.max(1, innerWidth), H = Math.max(1, innerHeight), lay = W / H < .9 ? 'port' : H < 560 || W < 900 ? 'land' : 'wide';
      D.documentElement.style.fontSize = lay === 'port' ? Math.min(W / 6, H / 12.9) + 'px' : lay === 'land' ? Math.min(H / 6.5, W / 13.4) + 'px' : '';
      this.lay = this.root.dataset.lay = lay; this._veil(); this._tip(null); this._bigText();
      if (lay === 'wide') return { lay, rect: null };
      const r = this.field.getBoundingClientRect();
      return { lay, rect: { x: r.left, y: r.top, w: Math.max(40, r.width), h: Math.max(40, r.height) } };
    }
    // 휴대폰의 큰 글자 설정은 칸은 두고 글자만 키운다. 100px로 적은 글이 실제로 몇 배로 그려지는지 재서, 칸이 정해진 글은 css가 그만큼 되돌린다(steel.css의 --tz)
    _bigText() {
      const n = this.probe, g = this._cv || (this._cv = D.createElement('canvas').getContext('2d')); g.font = '500 100px sans-serif';
      const k = n.getBoundingClientRect().width / (g.measureText(n.textContent).width || 1), z = k > 1.03 ? k : 1;
      this.root.classList.toggle('big-text', z > 1); this.root.style.setProperty('--tz', (1 / z).toFixed(4));
    }
    // 키보드가 있는지. 손가락으로 누르면 단축키 글자를 숨기고, 글쇠를 누르면 다시 보인다
    _setKeys(v) { if (v === this.keys && this.root.dataset.keys) return; this.keys = v; this.root.dataset.keys = v ? '1' : '0'; }

    /* ---------- 도우미 ---------- */
    _on(name, a) { const f = this.o.on && this.o.on[name]; return f ? f(a) : undefined; }
    _sfx(n) { this._on('sfx', n); }
    saveError(message) {
      const old = this.root.querySelector('.save-error');
      if (old) old.remove();
      const note = el('<p class="save-error" role="alert"></p>');
      note.textContent = message; this.root.appendChild(note);
      this._later(() => note.remove(), 3600);
    }
    _icon(sheet, name) { let u = null; try { u = this.o.icon && this.o.icon(sheet, name); } catch (e) { u = null; } return u || I.blank; }
    _pic(sheet, name) { return 'src="' + this._icon(sheet, name) + '" data-ic="' + sheet + '|' + name + '"'; }
    art(id) { this.root.querySelectorAll('img[data-ic^="' + id + '|"]').forEach(n => { n.src = this._icon(id, n.dataset.ic.split('|')[1]); }); }
    _an(node, key, frames, ms, easing, extra) {
      if (this.rm && SHAKY[key]) return null;
      const all = node._an || (node._an = {});
      if (all[key]) all[key].cancel();
      const a = node.animate(frames, Object.assign({ duration: ms, easing: easing || 'ease-out' }, extra));
      all[key] = a; return a;
    }
    _later(fn, ms) { const id = setTimeout(() => { this._timers.delete(id); fn(); }, ms); this._timers.add(id); return id; }
    _press(b) { if (b) this._an(b, 'press', K.squish, 420, 'linear'); }
    _seen(save) { // 저장에서 소리 설정을 기억
      if (!save) return;
      this.save = save;
      if (typeof save.vol === 'number') this.vol = clamp01(save.vol);
      if (typeof save.mute === 'boolean') this._setMuted(save.mute);
    }

    _build() {
      const waves = PG.STAGE_LEN;
      const oc = PG.OVERCLOCKS.filter(o => o.id !== 'cooling').map((o, i) =>
        '<div class="oc" data-st="ready" data-oc="' + o.id + '"><i class="beat"></i>' +
        '<button type="button" class="plate oc-b" data-act="oc" data-id="' + o.id + '" data-tip="oc:' + o.id + '">' +
        '<span class="sw"><span class="ic">' + (I[o.id] || '') + '</span></span>' +
        '<span class="tx"><strong>' + o.name + '</strong><small>준비됨</small></span><b class="nowt">지금!</b><kbd>' + (i + 1) + '</kbd>' + CHAIN + '<i class="gz"><i></i></i><i class="fx"></i></button>' +
        '<div class="why" role="status"></div></div>').join('');
      const shop = ['main_up'].map(id => '<button class="plate trade' + (id === 'main_up' ? ' main-trade' : '') + '" data-act="trade" data-id="' + id + '"><strong></strong>' + (id === 'main_up' ? '<span class="trade-detail" hidden></span><span class="trait-steps" hidden></span>' : '') + '<span class="trade-cost"></span></button>').join('');
      const ctl = (act, label, ic) => '<button type="button" class="plate ctl" data-act="' + act + '" aria-label="' + label + '"><span class="ci">' + ic + '</span></button>';
      this.root.innerHTML =
        '<div class="pg-field" aria-hidden="true"></div><div class="pg-layer"></div>' +
        '<div class="pg-hud" hidden>' +
          '<header class="pg-top"><div class="t-gold"><span class="gi">' + I.gold + '</span><b class="num g-n">0</b><span class="lab">골드</span><button type="button" class="gun-level" data-act="autoMain" aria-label="주포 자동 구매 설정"></button><div class="floats"><i></i></div></div>' +
          '<div class="t-wave"><div class="w-row"><span class="w-n">웨이브 <b class="num">1</b><span class="num sl">/' + waves + '</span></span><span class="w-t"></span><span class="w-p" role="img"></span><span class="w-r"><i>남은 적</i> <b class="num">0</b></span></div>' +
          '<div class="bar wbar"><i class="fl"></i></div>' +
          '<div class="bar bbar"><i class="gh"></i><i class="fl"></i>' + PG.BOSS.phases.slice(1).map(p => '<u style="left:' + p.at * 100 + '%"></u>').join('') + '<i class="fx"></i></div></div></header>' +
          '<div class="pg-combo" data-tier="0"><div class="cb-in"><b class="num">0</b><span>연속 처치</span><em></em></div><div class="cb-t"><i></i></div></div>' +
          '<div class="arms"></div><div class="run-shop">' + shop + '</div>' +
          '<div class="pg-strip" role="status"><b></b><span></span></div>' +
          '<div class="pg-hint" role="status"><span></span></div>' +
          '<footer class="pg-bot"><section class="b-hp"><div class="hp-row"><span class="lab">코어 체력</span><span class="hp-s">정상</span><span class="hp-v"><b class="num">0</b><span class="num sl">/ 0</span></span></div>' +
          '<div class="bar hbar"><i class="gh"></i><i class="fl"></i><i class="sh"></i><i class="fx"></i></div></section>' +
          '<section class="b-oc"><div class="heat"><span class="lab">발열</span><div class="bar tbar"><i class="fl"></i><i class="ho"></i></div><span class="num h-v">0%</span></div><div class="ocs">' + oc + '<div class="oc vaccine-panel"><button type="button" class="plate oc-b vaccine-use" data-act="vaccine"><span class="sw"><span class="ic">' + I.repair + '</span></span><span class="tx"><strong>백신</strong><small></small></span><kbd>4</kbd></button></div></div></section>' +
          '<section class="b-pt"><span class="lab">적용한 패치 <b class="num">0</b></span><div class="pts"></div><span class="pt-e">웨이브 후 선택</span></section></footer>' +
        '</div>' +
        '<nav class="pg-ctl">' + ctl('speed', '배속 바꾸기', '<b class="num">1×</b>') + ctl('pause', '일시정지', I.pause) + ctl('settings', '설정', '⚙') + '</nav>' +
        '<div class="pg-banner" aria-live="polite"><i class="bn-bg"></i><div class="sl s1"><b></b><span></span></div><div class="sl s2" aria-hidden="true"><b></b><span></span></div><div class="sl s3" aria-hidden="true"><b></b><span></span></div></div>' +
        '<aside class="pg-debug plate" hidden><dl><dt>초당 프레임</dt><dd class="num d-f">-</dd><dt>물리 오브젝트</dt><dd class="num d-o">-</dd><dt>해상도</dt><dd class="num d-r">-</dd><dt>그래픽 장치</dt><dd class="d-g">-</dd></dl></aside>' +
        '<div class="pg-load" role="status" hidden><span class="ld-t"></span><b class="num ld-n"></b><div class="bar ldbar"><i class="fl"></i></div></div>' +
        '<div class="pg-tip" role="tooltip"></div><span class="tz-probe" aria-hidden="true">가나다라마</span>';
      const q = s => this.root.querySelector(s);
      this.lay = 'wide'; this.loadEl = q('.pg-load'); this.probe = q('.tz-probe'); this.layer = q('.pg-layer'); this.field = q('.pg-field'); this.hudEl = q('.pg-hud'); this.ctl = q('.pg-ctl'); this.tip = q('.pg-tip'); this.dbg = q('.pg-debug'); this.strip = q('.pg-strip'); this.hintEl = q('.pg-hint'); this.foot = q('.pg-bot');
      this.e = {
        gold: q('.g-n'), goldI: q('.gi'), float: q('.floats i'),
        wn: q('.w-n b'), wnl: q('.w-n .sl'), wt: q('.w-t'), wp: q('.w-p'), wr: q('.w-r b'), wl: q('.w-r i'), wbar: q('.wbar .fl'), wave: q('.t-wave'),
        bfl: q('.bbar .fl'), bgh: q('.bbar .gh'), bfx: q('.bbar .fx'), bbar: q('.bbar'),
        combo: q('.pg-combo'), cbIn: q('.cb-in'), cbN: q('.cb-in b'), cbG: q('.cb-in em'), cbT: q('.cb-t i'),
        hp: q('.b-hp'), hpN: q('.hp-v b'), hpM: q('.hp-v .sl'), hpS: q('.hp-s'), hfl: q('.hbar .fl'), hgh: q('.hbar .gh'), hsh: q('.hbar .sh'), hfx: q('.hbar .fx'),
        heat: q('.heat'), heatF: q('.tbar .fl'), heatV: q('.h-v'), ocs: q('.ocs'),
        pts: q('.pts'), arms: q('.arms'), ptN: q('.b-pt .lab b'), ptE: q('.pt-e'),
        dF: q('.d-f'), dO: q('.d-o'), dR: q('.d-r'), dG: q('.d-g'),
        level: q('.gun-level'), bSpeed: q('.ctl[data-act=speed]'), bPause: q('.ctl[data-act=pause]'), shop: q('.run-shop'), vaccine: q('.vaccine-panel'),
        banner: q('.pg-banner'), bnBg: q('.bn-bg'), bnS: Array.from(this.root.querySelectorAll('.pg-banner .sl'))
      };
      this.oc = PG.OVERCLOCKS.filter(o => o.id !== 'cooling').map(o => {
        const w = q('.oc[data-oc=' + o.id + ']'), g = s => w.querySelector(s);
        return { id: o.id, name: o.name, w, b: g('.oc-b'), g: g('.gz i'), n: g('strong'), s: g('small'), fx: g('.fx'), beat: g('.beat'), why: g('.why'), chain: g('.chain'), st: 'ready', q: -1, txt: '', gl: 0, now: false, weak: false };
      });
      this._reset();
    }
    _reset() { // 새 판이면 지난 값을 비운다
      const c = this.c = { gold: -1, wave: -1, rem: -1, wb: -1, bmode: -1, dead: false, bp: -1, bphase: -1, bf: -1, bg: -1, combo: -1, cg: null, tier: -1, ct: -1, hp: -1, max: -1, hf: -1, hg: -1, hs: '', shield: null, heat: -1, heatTxt: '', hot: null, cards: -1, floatAt: -1e9, floatSum: 0 };
      c.g1 = { v: 0, hold: 0 }; c.g2 = { v: 0, hold: 0 };
      this.e.combo.classList.remove('show'); this.e.wave.classList.remove('boss', 'down');
      this.hudEl.classList.remove('hud-boss');
      this.e.pts.textContent = '';
      this.e.wp.textContent = '';
      for (const o of this.oc) { o.st = ''; o.q = -1; o.txt = ''; o.n.textContent = o.name; }
    }

    _listen() {
      const R = this.root;
      window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this._setKeys(false); }, true);
      // 손가락은 닿는 순간 오버클럭이 켜진다(두 손가락으로 함께 눌러도 된다). 뒤따르는 click은 버린다
      R.addEventListener('pointerdown', e => {
        const b = e.pointerType === 'touch' && e.target.closest('.oc-b[data-act=oc]'); if (!b) return;
        this._ocAt = performance.now(); this._act('oc', b.dataset.id, b);
      });
      R.addEventListener('pointerdown', e => {
        const card = e.pointerType === 'touch' && e.target.closest('.card[data-tip]');
        if (!card) return;
        this._cardTipShown = false;
        clearTimeout(this._cardTipTimer);
        this._cardTipTimer = setTimeout(() => { this._cardTipShown = true; this._tip(card); }, 550);
      });
      R.addEventListener('pointerdown', e => {
        const rates = e.target.closest('[data-tip="rates"]'); if (!rates) return;
        clearTimeout(this._rateTipTimer);
        this._rateTipTimer = setTimeout(() => { this._tip(rates); this._later(() => this._tip(null), 2600); }, 550);
      });
      R.addEventListener('pointerup', () => clearTimeout(this._rateTipTimer));
      R.addEventListener('pointercancel', () => clearTimeout(this._rateTipTimer));
      R.addEventListener('pointerup', () => clearTimeout(this._cardTipTimer));
      R.addEventListener('pointercancel', () => clearTimeout(this._cardTipTimer));
      R.addEventListener('click', e => {
        const b = e.target.closest('[data-act]');
        if (!b || !R.contains(b)) return;
        if (b.classList.contains('card') && this._cardTipShown) { this._cardTipShown = false; this._later(() => this._tip(null), 2600); return; }
        if (b.dataset.act === 'oc' && e.detail > 0 && performance.now() - (this._ocAt || -1e9) < 700) { b.blur(); return; }
        this._act(b.dataset.act, b.dataset.id, b);
        if (e.detail > 0 && b.closest('.pg-hud,.pg-ctl')) b.blur(); // 마우스로 누른 HUD 단추가 Space를 가로채지 않게
      });
      R.addEventListener('input', e => { if (e.target.dataset.act === 'volume') this._volume(+e.target.value / 100, e.target); });
      R.addEventListener('pointerover', e => {
        const t = e.target.closest('[data-tip]');
        if (e.pointerType === 'touch') { clearTimeout(this._tpT); const p = t && t.classList.contains('pt'); this._tip(p ? t : null); if (p) this._tpT = setTimeout(() => this._tip(null), 2600); return; } // 손가락: 가진 카드만 잠깐 보여 준다
        if (t && t.dataset.tip === 'rates') { this._tip(null); return; }
        if (t && t.dataset.tip !== 'rates' && !this._tipLock) this._tip(t);
        const h = e.target.closest('.btn,.card');
        if (h && h !== this._hov) { this._hov = h; if (h.classList.contains('card') && this._cardsReady()) this._sfx('cardHover'); }
        if (!h) this._hov = null;
      });
      R.addEventListener('pointerout', e => { if (e.pointerType === 'touch') return; const t = e.target.closest('[data-tip]'); if (t && !t.contains(e.relatedTarget)) this._tip(null); });
      R.addEventListener('focusin', e => { const t = e.target.closest('[data-tip]'); if (t && t.dataset.tip !== 'rates' && t.matches(':focus-visible')) this._tip(t); });
      R.addEventListener('focusout', () => this._tip(null));
      R.addEventListener('pointermove', e => { // 화면이 바뀐 뒤에는 마우스가 실제로 움직여야 풍선을 다시 띄운다
        if (!this._tipLock || !(e.movementX || e.movementY)) return;
        this._tipLock = false; const t = e.target.closest('[data-tip]'); if (t && t.dataset.tip !== 'rates') this._tip(t);
      });
      R.addEventListener('pointermove', e => { // 카드 기울기
        const c = e.target.closest('.card'); if (!c || this.rm || this._picked || e.pointerType === 'touch') return;
        const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        c.firstElementChild.style.transform = 'translateY(-.18rem) scale(1.04) rotateX(' + (-y * 14).toFixed(1) + 'deg) rotateY(' + (x * 18).toFixed(1) + 'deg)';
      });
      R.addEventListener('pointerout', e => { const c = e.target.closest('.card'); if (c && !c.contains(e.relatedTarget)) c.firstElementChild.style.transform = ''; });
      this._kd = e => this._key(e);
      window.addEventListener('keydown', this._kd);
    }
    _key(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const c = e.code, s = this.name, t = e.target;
      if (c) this._setKeys(true);
      const onBtn = !!(t && t.closest && t.closest('button'));
      if (e.repeat) { if (c === 'Space' || c === 'Enter' || c === 'F3') e.preventDefault(); return; }
      if (dev && c === 'F3') { e.preventDefault(); return this._act('debug'); }
      if (c === 'KeyM') return this._act('mute');
      if (this.dialog) return;
      const d = /^(Digit|Numpad)[1-9]$/.test(c) ? +c.slice(-1) : 0;
      if (s === 'fight') {
        if (c === 'Space' && onBtn) return;
        if (d >= 1 && d <= this.oc.length) { e.preventDefault(); return this._act('oc', this.oc[d - 1].id); }
        if (d === 4 && !this.e.vaccine.hidden) { e.preventDefault(); return this._act('vaccine'); }
        if (c === 'Space' || c === 'Escape' || c === 'KeyP') { e.preventDefault(); this._press(this.e.bPause); return this._act('pause'); }
        if (c === 'KeyF') { this._press(this.e.bSpeed); return this._act('speed'); }
      } else if (s === 'cards') {
        const cs = this.cur ? this.cur.querySelectorAll('.card') : [];
        if (d >= 1 && d <= cs.length) { e.preventDefault(); return this._act('pick', cs[d - 1].dataset.id, cs[d - 1]); }
        if (c === 'ArrowLeft' || c === 'ArrowRight') { // 좌우로 고르고 Enter
          e.preventDefault(); const i = Array.prototype.indexOf.call(cs, D.activeElement), n = cs.length;
          if (n) cs[i < 0 ? 0 : (i + (c === 'ArrowRight' ? 1 : n - 1)) % n].focus();
        }
      } else if (s === 'choice') {
        if (d === 1 || c === 'Enter') { e.preventDefault(); return this._act('advance'); }
      } else if (s === 'pause') {
        if (c === 'Space' && onBtn) return; // 초점이 있는 단추를 누르는 것
        if (c === 'Space' || c === 'Escape' || c === 'KeyP') { e.preventDefault(); return this._act('resume'); }
        if (c === 'KeyR') return this._act('restart');
      } else if (s === 'result') {
        if (c === 'KeyR') return this._act('restart');
      } else if (s === 'upgrades') {
        if (c === 'Escape') { e.preventDefault(); return this._act('home'); }
      } else if (s === 'title') {
        if ((c === 'Enter' || c === 'Space') && !onBtn) { e.preventDefault(); return this._act(this.cur.querySelector('[data-act=continueRun]') ? 'continueRun' : 'start'); }
      }
    }
    _act(act, id, b) {
      if (act === 'oc') { if (this.name !== 'fight') return; const o = byId(this.oc, id); this._press(o.b); this._on(id === 'repair' ? 'repair' : 'oc', id); return; }
      if (act === 'vaccine') { if (this.name === 'fight' && !this.e.vaccine.hidden && !this.e.vaccine.querySelector('.vaccine-use').disabled) { this._on('vaccine'); this._sfx('click'); } return; }
      if (act === 'pick') return this._pick(id, b);
      if (act === 'start' && PG.RunSave && PG.RunSave.peek()) {
        if (confirm('진행 중인 판을 끝내고 새 게임 시작?')) this._on('start', true);
        return;
      }
      if (act === 'trade') {
        const s = this.sim;
        if (['reroll', 'ward', 'max_hp'].includes(id) ? !this._cardsReady() : this.name !== 'fight') return;
        const ok = this._on('trade', id);
        if (ok === null) return this.saveError('저장 실패 · 구매 취소');
        if (ok !== true) return this._sfx('deny');
        this.root.querySelector('.save-error')?.remove();
        this._sfx('buy');
        if (['reroll', 'ward', 'max_hp'].includes(id)) this.screen('cards', { sim: s, offer: s.offer });
        else this._shop(s);
        return;
      }
      if (act === 'buy') return this._buy(id, b);
      if (b) this._press(b);
      if (act === 'mute') { const r = this._on('mute'); this._setMuted(typeof r === 'boolean' ? r : !this.muted); this._sfx('click'); return; }
      if (act === 'settings') return this._settings();
      if (act === 'autoMain') return this._autoMain();
      if (act === 'autoSet') { if (this._on('autoSet', id) === false) return this.saveError('저장 실패 · 다시 선택'); const a = this.sim.autoMain; this.dialog.querySelectorAll('[data-act=autoSet]').forEach(b => { const v = b.dataset.id; b.setAttribute('aria-pressed', String(v === 'on' ? a.on : v === 'off' ? !a.on : Number(v) === a.reserve)); }); return; }
      if (act === 'recipes') return this._recipes();
      if (act === 'close') return this.dialog.close();
      if (act === 'reset') {
        if (confirm('진행 중인 판과 기록, 데이터 칩, 영구 강화를 모두 지울까요?')) {
          this._on('reset'); this.dialog.close();
        }
        return;
      }
      if (act === 'debug' && !dev) return;
      if (act === 'debug') { const r = this._on('debug'); this._setDebug(typeof r === 'boolean' ? r : !this.debug); this._sfx('click'); return; }
      if (act === 'volume') return;
      if (act === 'flash') { const m = this._on('flash', id); this.dialog.querySelectorAll('[data-act=flash]').forEach(x => { const on = x.dataset.id === m; x.classList.toggle('pri', on); x.setAttribute('aria-pressed', on); }); this._sfx('click'); return; }
      if (!MAIN_SFX[act]) this._sfx('click');
      this._on(act);
    }
    _volume(v, inp) {
      this.vol = clamp01(v); inp.style.setProperty('--v', this.vol);
      const o = this.dialog && this.dialog.querySelector('.vol-n'); if (o) o.textContent = Math.round(this.vol * 100);
      this._on('volume', this.vol);
    }
    _setMuted(m) {
      if (m === this.muted) return;
      this.muted = m;
      const p = this.dialog && this.dialog.querySelector('.p-mute'); if (p) p.textContent = m ? '소리 켜기' : '소리 끄기';
    }
    _setDebug(v) { if (v === this.debug) return; this.debug = v; this._dAt = 0; this.dbg.hidden = !v; const b = this.dialog && this.dialog.querySelector('[data-act=debug]'); if (b) b.setAttribute('aria-pressed', v); }

    _tip(t) {
      this._tipFor = t;
      this.root.classList.toggle('tipping', !!t);
      if (!t) { this.tip.classList.remove('show'); return; }
      const [k, id] = t.dataset.tip.split(':');
      if (k === 'card') { const c = PG.card(id); if (!c) return; const f = this._face(id, t.classList.contains('card') ? this._cardSim : this.sim); const pairs = PG.WEAPONS.filter(w => w.kind === 'evo' && w.from.includes(id)).map(w => PG.weapon(w.from.find(v => v !== id)).name + ' → ' + w.name); this.tip.innerHTML = badge(c) + '<b>' + (c.main ? ' 주포 강화 · ' : ' ') + c.name + '</b><p>' + (f.detail || f.desc) + '</p><em>' + f.stat + (c.weak ? ' · 약점 ' + c.weak : '') + '</em>' + (pairs.length ? '<p>' + pairs.join(' · ') + '</p>' : ''); }
      else if (k === 'rates') this.tip.innerHTML = '<b>등급 확률</b><p>현재 선택지의 무작위 평균입니다. 확정 진화는 제외합니다.</p>';
      else {
        const o = byId(PG.OVERCLOCKS, id), s = this.sim && this.sim.oc && this.sim.oc[id];
        const cd = Math.round((id === 'firewall' && this.sim && this.sim._firewallRecharge ? this.sim._firewallRecharge() : s && s.cdMax || o.cd) * 10) / 10;
        const free = this.sim && this.sim.cards && this.sim.cards.indexOf('hotfix') >= 0;
        this.tip.innerHTML = '<b>' + o.name + '</b><p>' + (id === 'repair' ? '무료 25% · 골드 10%' : o.desc) + '</p><em>' + (id === 'firewall' ? '충전 ' : '재사용 ') + cd + '초 · ' + (o.heat && !free ? '기본 발열 ' + o.heat : '발열 없음') + '</em>';
      }
      const r = t.getBoundingClientRect(), w = this.tip.offsetWidth, hh = this.tip.offsetHeight, m = innerHeight * .012;
      // 아래 계기판의 풍선은 발열 막대와 과열 띠를 가리지 않게 그 위에 띄운다
      const top = this.lay === 'wide' && this.foot.contains(t) ? this.foot.getBoundingClientRect().top - (this.hudEl.classList.contains('lift') ? this.strip.offsetHeight : 0) : r.top;
      const x = Math.max(m, Math.min(innerWidth - w - m, r.left + r.width / 2 - w / 2)), y = k === 'rates' ? Math.max(m, Math.min(innerHeight - hh - m, r.bottom + m)) : Math.max(m, top - hh - m);
      this.tip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      this.tip.classList.add('show');
    }

    // 좁은 화면의 카드·갈림길·일시정지에서는 HUD가 칠한 채로 투명하다(css/compact.css). 화면 읽기 프로그램에도 숨기고, 그 안의 초점은 놓는다
    _veil() {
      const off = this.lay !== 'wide' && (this.name === 'cards' || this.name === 'choice' || this.name === 'pause'), a = D.activeElement;
      for (const n of [this.hudEl, this.ctl]) { if (off) n.setAttribute('aria-hidden', 'true'); else n.removeAttribute('aria-hidden'); if (off && a && n.contains(a)) a.blur(); }
    }
    screen(name, data) {
      data = data || {};
      this._seen(data.save);
      if (name === this.name && name === 'upgrades') { this._upFill(); return; }
      const old = this.cur, prev = this.name;
      if (name === 'upgrades') this.from = prev;
      this.name = name; this.root.dataset.screen = name; this._tip(null); this._tipLock = true; this._hov = null; this.hint(null); this._stripOff();
      if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
      if (old) { // 나가는 화면은 눌리지 않게 하고 짧게 사라진다
        old.inert = true; old.querySelectorAll('[data-act]').forEach(n => n.removeAttribute('data-act')); const picked = old.classList.contains('picked');
        old.classList.add('out'); this._later(() => old.remove(), picked ? 560 : 200);
      }
      this.cur = null; this.loadEl.hidden = true;
      const hud = name === 'fight' || name === 'cards' || name === 'choice' || name === 'pause';
      this.hudEl.hidden = !hud; this.e.ocs.inert = name !== 'fight'; this._veil();
      this.e.shop.hidden = name !== 'fight';
      if (name !== 'fight') this.e.vaccine.hidden = true;
      this.ctl.hidden = name !== 'title' && name !== 'fight';
      this.e.bSpeed.hidden = this.e.bPause.hidden = !hud; this.e.bSpeed.disabled = this.e.bPause.disabled = name !== 'fight';
      if (name !== 'fight') this._bannerOff();
      if (name === 'fight') { if (D.activeElement && D.activeElement !== D.body) D.activeElement.blur(); return; }
      const make = { title: this._title, cards: this._cards, pause: this._pause, choice: this._choice, result: this._result, upgrades: this._upgrades }[name];
      if (!make) return;
      this.cur = make.call(this, data); this.layer.appendChild(this.cur);
      if (name === 'upgrades') this._upFill(true);
      const f = this.cur.querySelector('[data-focus]'); if (f && D.hasFocus()) f.focus({ preventScroll: true }); // 다른 쪽에 끼워 넣은 창에서는 누르기 전에 초점을 뺏지 않는다
      if (name === 'result') { this._count(); if (data.won && data.gradeReport) this._gradeReport(data.gradeReport, data.saveFailed, data.wave); }
    }
    _btn(act, label, hint, cls, focus) {
      return '<button type="button" class="plate btn ' + (cls || '') + '" data-act="' + act + '"' + (focus ? ' data-focus' : '') + '><span class="bl">' + label + '</span>' + (hint ? '<span class="bh">' + hint + '</span>' : '') + '</button>';
    }
    _cost(id, lv) { if (PG.Save && PG.Save.cost) return PG.Save.cost(id, lv); const u = byId(PG.UPGRADES, id); return Math.round(u.base * Math.pow(u.grow, lv)); }
    _effect(id, lv) {
      if (PG.Save && PG.Save.effectText) return PG.Save.effectText(id, lv);
      const u = byId(PG.UPGRADES, id); const v = PG.Save.effect(id, lv); return u.unit.replace('{v}', Math.round(v * 100)).replace('{g}', v.toFixed(1));
    }
    _lv(id) { return (this.save && this.save.up && this.save.up[id]) || 0; }
    _open(u) { return !this.save || !PG.Save || !PG.Save.isOpen || PG.Save.isOpen(this.save, u.id); }
    _canBuy() { let n = 0; const g = this.save ? this.save.chips : 0; for (const u of PG.UPGRADES) { const lv = this._lv(u.id); if (lv < u.max && this._open(u) && this._cost(u.id, lv) <= g) n++; } return n; }
    _shopHint() { // 살 수 있으면 몇 종인지, 없으면 가장 싼 것까지 모자란 데이터 칩
      const n = this._canBuy(); if (n) return n + '종 강화 가능';
      let best = null, need = Infinity;
      for (const u of PG.UPGRADES) { const lv = this._lv(u.id); if (lv >= u.max || !this._open(u)) continue; const c = this._cost(u.id, lv) - (this.save ? this.save.chips : 0); if (c < need) { need = c; best = u; } }
      return best ? best.name + '까지 ' + num(Math.ceil(need)) + ' 데이터 칩' : '모두 최대 단계';
    }

    _title(d) {
      const run = PG.RunSave && PG.RunSave.peek();
      const s = this.save || {}, off = Math.floor(s.offlineChips || 0), best = typeof s.best === 'number' ? s.best : 0;
      return el('<div class="scr s-title"><div class="rack' + (run ? ' has-continue' : '') + '">' +
        '<div class="ru ru-logo">' + LOGO + '<p>코어를 지켜라</p><p class="how">자동 사격 · 적을 누르면 집중 사격</p><p class="how money">골드는 이번 판만 · 데이터 칩은 영구 강화</p></div>' +
        (run ? this._btn('continueRun', '이어하기', run.stage + '단 · 웨이브 ' + run.wave + ' · ' + num(run.gold) + ' 골드', 'big pri', true) : '') +
        this._btn('start', '새 게임', this._startHint = '5웨이브마다 보스', run ? '' : 'big pri', !run) +
        '<div class="ru ru-load is-hidden" aria-hidden="true" role="status"><span class="ld-t">전투 준비 중</span><b class="num ld-n">0%</b><div class="bar ldbar"><i class="fl"></i></div></div>' +
        '<div class="title-actions">' + this._btn('upgrades', '영구 강화', this._shopHint(), 'big') +
        this._btn('recipes', '무기 조합', '', 'sm') + '</div>' +
        '<div class="ru ru-gold"><span class="gi">' + I.chip + '</span><span class="lab">보유 데이터 칩</span><b class="num">' + num(s.chips) + '</b>' +
        (best > 0 ? '<span class="lab rec">최고 웨이브 <b class="num">' + best + '</b>' + (s.score > 0 ? ' · 점수 <b class="num">' + num(s.score) + '</b>' : '') + '</span>' : '') + '</div>' +
        this._record() +
        (off > 0 ? '<div class="ru ru-off"><i></i><span>오프라인 채굴 · 데이터 칩 + <b class="num">' + num(off) + '</b></span></div>' : '') +
        '</div></div>');
    }

    _record() {
      const s = this.save, title = s && PG.endlessTitle && PG.endlessTitle(s.best);
      return (title ? '<p class="record-title">' + title + '</p>' : '') +
        (PG.Save.temporary ? '<p class="save-warning" role="alert">임시 플레이 · 새로고침하거나 창을 닫으면 기록 삭제</p>' : '') +
        (s && s.backupFailed ? '<p class="save-warning" role="alert">기존 기록 백업 실패 · 저장 불가</p>' : '');
    }

    /* 그림 받는 진행률. 첫 화면: { ready, first, all, queued }, 전투 사이: { next }, null이면 지움. stat = { got, total, k, trouble } */
    load(o) {
      const mb = s => (s.got / 1048576).toFixed(1) + ' / ' + (s.total / 1048576).toFixed(1) + 'MB', pc = s => Math.floor(s.k * 100) + '%', cut = '재연결 중';
      if (!o || o.next) {
        this.loadEl.hidden = !o; if (!o) return; const s = o.next;
        this.loadEl.querySelector('.ld-t').textContent = s.trouble ? cut : '다음 웨이브 준비 중'; this.loadEl.querySelector('.ld-n').textContent = pc(s); this.loadEl.querySelector('.fl').style.transform = SX[Math.round(clamp01(s.k) * BAR_N)]; return;
      }
      const row = this.cur && this.cur.querySelector('.ru-load'), b = this.cur && this.cur.querySelector('[data-act=start]'); if (!row || !b) return;
      const s = o.ready ? o.all : o.first, done = o.ready && o.all.left === 0;
      row.classList.toggle('is-hidden', done); row.setAttribute('aria-hidden', String(done)); b.classList.toggle('wait', !o.ready);
      const h = b.querySelector('.bh'), t = o.ready ? this._startHint : o.queued ? '로딩 후 시작' : '그림 받는 중 ' + pc(o.first); if (h.textContent !== t) h.textContent = t;
      if (done) return;
      row.querySelector('.ld-t').textContent = s.trouble ? cut : o.ready ? '추가 로딩 중 · 시작 가능' : '전투 준비 중'; row.querySelector('.ld-n').textContent = o.ready ? pc(s) : mb(s);
      row.querySelector('.fl').style.transform = SX[Math.round(clamp01(s.k) * BAR_N)];
    }

    _pause(d) {
      return el('<div class="scr s-pause"><div class="rack slim"><h1>일시정지</h1>' +
        this._btn('resume', '계속하기', '', 'pri', true) + this._btn('restart', '재시작', '') +
        this._btn('quit', '그만두기', PG.Save.temporary ? '이 창에서만 사용' : '데이터 칩 전부 보관') +
        this._btn('settings', '설정') +
        this._btn('recipes', '무기 조합', '', 'sm') +
        '<ul class="oc-help">' + PG.OVERCLOCKS.filter(o => o.id !== 'cooling').map(o => '<li data-oc="' + o.id + '">' + I[o.id] + '<b>' + o.name + '</b><span>' + (o.id === 'repair' ? '무료 25% · 골드 10%' : o.desc) + '</span></li>').join('') + '<li><span></span><b>백신</b><span>보스 충전 · 추가 80골드</span></li><li data-oc="cooling">' + I.cooling + '<b>자동 냉각</b><span>발열 65 이상</span></li></ul></div></div>');
    }

    _settings() {
      const running = this.name === 'fight';
      if (running) { this._on('pause'); if (this.name !== 'pause') return; }
      const box = this.dialog = el('<dialog class="settings plate" aria-label="설정"><header><h1>설정</h1>' + this._btn('close', '닫기', '', 'sm') + '</header>' +
        '<div class="ru vol"><span>볼륨</span><input type="range" aria-label="볼륨" min="0" max="100" step="1" data-act="volume" value="' + Math.round(this.vol * 100) + '" style="--v:' + this.vol + '"><b class="num vol-n">' + Math.round(this.vol * 100) + '</b>' +
        '<button type="button" class="plate btn sm" data-act="mute"><span class="p-mute">' + (this.muted ? '소리 켜기' : '소리 끄기') + '</span></button></div>' +
        '<div class="ru vol" role="group" aria-label="번쩍임"><span style="margin-right:auto">번쩍임</span>' + [['full', '보통'], ['low', '줄임'], ['off', '끔']].map(f => { const on = this._on('flash') === f[0]; return '<button type="button" class="plate btn sm' + (on ? ' pri' : '') + '" style="min-width:52px;justify-content:center" data-act="flash" data-id="' + f[0] + '" aria-pressed="' + on + '"><span>' + f[1] + '</span></button>'; }).join('') + '</div>' +
        '<p>1 연사 · 2 방화벽 · 3 수리 · 4 백신<br>냉각 자동 · 1~3 카드 · 1 / Enter 다음<br>F 배속 · M 음소거<br>Space / P / Esc 일시정지 · R 재시작(일시정지·결과)</p>' +
        (dev ? '<button class="plate btn sm" data-act="debug" aria-pressed="' + this.debug + '"><span>디버그 F3</span></button>' : '') +
        '<footer><p>진행 중인 판 · 기록 · 데이터 칩 · 영구 강화 삭제</p>' + this._btn('reset', '기록 초기화', '', 'sm') + '</footer></dialog>');
      this.root.appendChild(box);
      box.onclose = () => {
        this.dialog = null; box.remove();
        if (running && this.name === 'pause') this._on('resume');
      };
      box.showModal();
    }

    _autoMain() {
      const a = this.sim && this.sim.autoMain || { on: true, reserve: 100 };
      const box = this.dialog = el('<dialog class="settings plate auto-main" aria-label="주포 자동 구매"><header><h1>주포 자동 구매</h1>' + this._btn('close', '닫기', '', 'sm') + '</header><p>자동 구매</p><div>' + [['on', '켜기'], ['off', '끄기']].map(([id, label]) => '<button class="plate btn sm" data-act="autoSet" data-id="' + id + '" aria-pressed="' + (a.on === (id === 'on')) + '">' + '<span>' + label + '</span></button>').join('') + '</div><p>남길 골드</p><div>' + [0, 100, 300, 500].map(n => '<button class="plate btn sm" data-act="autoSet" data-id="' + n + '" aria-pressed="' + (a.reserve === n) + '">' + '<span>' + n + '</span></button>').join('') + '</div></dialog>');
      this.root.appendChild(box); box.onclose = () => { this.dialog = null; box.remove(); }; box.showModal();
    }

    _recipes() {
      const sim = this.name === 'pause' ? this.sim : null;
      const rows = PG.WEAPONS.filter(w => w.kind === 'evo').map(w => {
        const parts = w.from.map(id => '<span class="recipe-part' + (sim && sim.arm(id) ? ' owned' : '') + '"><img alt="" ' + this._art(id) + '>' + PG.weapon(id).name + '</span>').join('<span aria-hidden="true">+</span>');
        return '<li><div>' + parts + '</div><b class="recipe-result">→ <img alt="" ' + this._art(w.id) + '>' + w.name + '</b></li>';
      }).join('');
      const sy = sim && typeof sim.synergy === 'function' ? sim.synergy() : [];
      const effects = [
        ['blast', '폭발', '폭발에 맞은 적이 충돌하면 추가 피해', '폭발 처치 시 추가 폭발'],
        ['cold', '냉기', '언 적이 부딪히면 얼음 파쇄', '파쇄한 자리에 냉기 지대'],
        ['volt', '전기', '표식이 이어지며 추가 피해', '표식 여섯이 모이면 번개'],
        ['pierce', '관통', '탄이 관통할수록 피해 증가', '세 번 관통하면 도탄'],
        ['swarm', '군체', '드론 추가 · 군체 한도 증가', '군체가 같은 적을 집중 공격']
      ];
      const families = effects.map(([id, name, two, four]) => {
        const n = (sy.find(s => s.id === id) || {}).n || 0, target = n < 2 ? 2 : 4;
        return '<span>' + name + ' ' + Math.min(n, target) + '/' + target + ' · ' + (n >= 4 ? '다 모음' : (target - n) + '개 더 모으면 ' + (target === 2 ? two : four)) + '</span>';
      }).join('');
      const box = this.dialog = el('<dialog class="settings recipes" aria-label="무기 조합"><header><h1>무기 조합</h1>' + this._btn('close', '닫기', '', 'sm') + '</header><section class="recipe-synergy"><b>같은 계열</b>' + families + '</section><ul class="recipe-list">' + rows + '</ul></dialog>');
      this.root.appendChild(box);
      box.onclose = () => { this.dialog = null; box.remove(); };
      box.showModal();
    }

    _end(wave) { return Math.min(PG.WAVES.length, (Math.floor(wave / PG.STAGE_LEN) + 1) * PG.STAGE_LEN); } // 이 웨이브가 든 스테이지의 마지막 웨이브
    _choice(d) {
      const c = d.sim.choice, skin = c.skin && PG.CORE_SKINS[c.skin.level];
      const r = typeof d.sim.gradeReport === 'function' ? d.sim.gradeReport() : null;
      const labels = { hp: '체력', time: '시간', combo: '연속 처치', repair: '수리' };
      const rows = Object.keys(labels).map(id => {
        const item = r && r.items && r.items[id];
        return '<li><span>' + labels[id] + '</span><b>' + (item && item.score != null ? Math.round(item.score * 10) / 10 + ' / ' + item.max : '기록 없음') + '</b></li>';
      }).join('');
      return el('<div class="scr s-choice"><div class="rack"><h1>' + (c.from - 1 > PG.MAIN_WAVES ? '웨이브 ' + (c.from - 1) : '스테이지 ' + (c.stage - 1)) + ' 돌파</h1>' +
        '<div class="choice-grade" data-grade="' + (r ? r.grade : '') + '"><b class="grade-stamp">' + (r ? r.grade : '—') + '</b></div><ul class="choice-scores">' + rows + '</ul>' +
        '<p class="ch-g">받은 칩 ' + num(c.chips) + (skin ? ' · <i class="skin-color" style="background:' + skin.color + '"></i> 새 코어 색' : '') + '</p>' +
        '<button type="button" class="plate ch-b go" data-act="advance" data-focus><kbd>1</kbd><strong>다음</strong></button></div></div>');
    }

    _cards(d) {
      this._cardAt = performance.now(); this._picked = false; this._cardSim = d.sim;
      const row = d.sim && d.sim.shop && d.sim.shop().find(r => r.id === 'reroll');
      const none = row && row.why === 'none';
      const extras = (d.sim && d.sim.shop ? d.sim.shop() : []).filter(r => ['ward', 'max_hp'].includes(r.id)).map(r => '<button class="plate trade" data-act="trade" data-id="' + r.id + '"' + (r.ok ? '' : ' disabled') + '><strong>' + (r.id === 'ward' ? '<span class="ward-when">다음 웨이브 </span>보호막 15%' : '최대 체력 +10%') + '<span class="extra-cost"><i> · </i>' + num(r.cost) + ' 골드</span></strong></button>').join('');
      const reroll = row ? '<div class="reroll"><span>' + num(d.sim.gold) + ' 골드</span><button class="plate trade" data-act="trade" data-id="reroll"' + (row.ok ? '' : ' disabled') + '><strong>' + (none ? '바꿀 카드 없음' : row.name + ' · ' + num(row.cost) + ' 골드') + '</strong></button>' + extras + '</div>' : '';
      const offer = d.offer || [], w = d.sim ? d.sim.wave : -1, next = PG.WAVES[w + 1];
      const picks = d.sim ? d.sim.picks : 0, extended = d.sim && typeof d.sim.dropRate === 'function';
      const level = extended ? picks : Math.min(picks, PG.POWER.length - 1), pn = extended ? level + 1 : Math.min(level + 1, PG.POWER.length - 1), pw = PG.POWER[pn];
      const pow = '<p class="pow"><b>화력 ' + level + (pn === level ? '단계 (최대)' : ' → ' + pn + '단계') + '</b>' + (pw ? ' 공격력 +' + Math.round((pw.dmg - 1) * 100) + '% · ' + pw.say : '') + '</p>';
      const rates = d.sim && typeof d.sim.dropRate === 'function' ? d.sim.dropRate() : null;
      const rateLine = rates ? '<div class="drop-rates" data-tip="rates" aria-label="무작위 평균 등급 확률 · 확정 진화 제외">' + [['common', '일반'], ['rare', '희귀'], ['epic', '영웅'], ['legend', '전설']].map(([id, name]) => '<span data-grade="' + id + '">' + name + ' ' + (Math.round(rates[id] * 10) / 10) + '%</span>').join('') + '</div>' : '';
      const sub = next ? '<p>웨이브 ' + (w + 1) + ' 돌파 · 다음 「' + next.title + '」</p>' : '';
      const html = offer.map((id, i) => {
        const c = this._face(id, d.sim), def = PG.card(id);
        const combos = PG.WEAPONS.filter(v => v.kind === 'evo' && v.from.includes(id)).map(v => {
          const other = v.from.find(w => w !== id), partner = PG.weapon(other), owned = d.sim && d.sim.arm && d.sim.arm(other);
          return '<span class="c-combo' + (owned ? ' ready' : '') + '"><img alt="" ' + this._art(other) + '><span><span class="c-partner-name">' + gwa(partner.name) + ' </span>→ ' + v.name + '</span></span>';
        }).join('');
        if (i) this._later(() => { if (this.name === 'cards') this._sfx('cardShow'); }, 60 + i * 90); // 첫 장 소리는 'cards' 사건 때 난다
        return '<button type="button" class="card k-' + c.kind + '" data-grade="' + def.tier + '" data-act="pick" data-id="' + id + '" data-tip="card:' + id + '" style="--i:' + i + '" aria-label="' + rank(def) + ' ' + c.top + ' ' + c.name + '. ' + c.detail + '. ' + c.stat + (def.weak ? '. 약점 ' + def.weak : '') + '"><span class="tilt"><span class="flip">' +
          '<span class="face front"><span class="pcb"><span class="c-top">' + badge(def) + '<span>' + c.top + '</span><kbd>' + (i + 1) + '</kbd></span>' +
          '<span class="c-ic"><img alt="" draggable="false" ' + this._art(id) + '></span>' +
          '<strong>' + c.name + '</strong><span class="c-d">' + c.desc + '</span><span class="c-combos">' + combos + '</span><span class="c-s">' + c.line + '</span></span><i class="pins"></i><i class="fx"></i></span>' +
          '<span class="face back"><span class="pcb"></span><i class="pins"></i></span></span></span></button>';
      }).join('');
      return el('<div class="scr s-cards"><div class="c-h"><h1>' + (offer.every(id => PG.weapon(id)) ? '무기 선택' : offer.some(id => PG.weapon(id)) ? '무기 · 패치 선택' : '패치 선택') + '</h1>' + sub + pow + rateLine + this._foes(w + 1) + '</div><div class="deck">' + html + '</div>' + reroll + '</div>');
    }
    _art(id) { const w = PG.weapon(id); return w ? this._pic('icons_weapons', id) : /^vac_|^vaccine_patch$/.test(id) ? this._pic('icons_vaccine', id) : this._pic(PG.card(id) && PG.card(id).from ? 'icons_cards2' : 'icons_cards', id); }
    _face(id, sim) {
      const c = PG.card(id) || { id, kind: 'eco', name: id, desc: '', stat: '' }, own = sim && sim.arm ? sim.arm(id) : null, nm = w => PG.weapon(w).name;
      const f = { kind: c.kind, name: c.name, desc: c.brief || c.desc, detail: c.desc, stat: c.stat, top: c.main ? '주포 강화' : PG.CARD_KIND[c.kind], line: c.briefStat || c.stat };
      if (id === 'hotfix') { f.desc = '발열 0 · 방화벽 충전 -3초'; f.detail = '즉시 냉각 · 이번 판 발열 없음 · 방화벽 충전 -3초'; f.line = f.stat = '공격 +20% · 다른 재사용 -30%'; }
      if (id === 'load_balancer') { f.desc = '과열 1회 방지 · 방화벽 충전 -2.5초'; f.detail = '웨이브당 과열 1회 방지 · 방화벽 충전 -2.5초'; f.line = f.stat = '발열 -60% · 다른 재사용 -25%'; }
      if (c.vaccine) {
        const v = PG.VACCINE, pct = n => Math.round(n * 100);
        const lines = { vac_capsule: v.capsuleEvery + '초마다 · 최대 ' + v.capsuleCount + '마리',
          vac_sentry: '표시 적 피해 +' + pct(v.sentryDamage - 1) + '%',
          vac_vcore: v.vcoreCooldown + '초마다 정화 · 회복 ' + pct(v.vcoreHeal) + '%',
          vac_redbear: '표식 피해 +' + pct(v.scanDamage - 1) + '%',
          vac_goldguard: '보호막 ' + pct(v.shield) + '% · 웨이브마다' };
        f.line = lines[id] || f.line;
      }
      if (c.kind === 'evo' && own) { f.top = (own.up + 2) + '단계'; f.detail = f.desc = c.up[own.up]; f.line = f.stat = '피해 +' + Math.round((PG.ARM.evoUp[own.up + 1] / PG.ARM.evoUp[own.up] - 1) * 100) + '%'; }
      else if (c.kind === 'evo') { f.top = '1단계'; f.stat = nm(c.from[0]) + ' + ' + eul(nm(c.from[1])) + ' 하나로. ' + c.stat;
        if (id === 'evo_aegis') { const a = PG.ARM.aegis; f.line = '최대 ' + a.absorbMax + '발 · 초당 +' + a.absorbRefill + ' · ' + Math.round(400 * a.chargeTime / a.chargeRate) / 100 + '초 충전'; }
      }
      else if (c.kind === 'wpn') {
        const evo = PG.WEAPONS.find(v => v.kind === 'evo' && v.from.includes(id) && sim && sim.arm && v.from.some(w => w !== id && sim.arm(w)));
        f.top = '무기 ' + (own ? own.lv + 1 : 1) + '단계';
        if (own) { f.detail = f.desc = c.up[own.lv - 1]; f.line = '피해 +' + PG.armGain(id, own.lv) + '%'; f.stat = f.line; }
        else if (evo) { f.stat = c.stat + '. ' + gwa(nm(evo.from.find(w => w !== id))) + ' 합치면 ' + evo.name; }
      }
      return f;
    }
    _foes(n) { // 다음 웨이브에 나올 적과, 그 뒤에 처음 나올 적(카드를 고를 근거)
      const W = PG.WAVES, first = {}, name = t => PG.ENEMIES[t].name;
      W.forEach((w, i) => w.groups.forEach(g => { if (first[g.type] === undefined) first[g.type] = i; }));
      if (!W[n]) return '';
      queueMicrotask(() => { const s = this.cur, e = s && s.querySelector('.c-next'); if (e) new ResizeObserver(() => { e.classList.remove('full'); e.classList.toggle('full', e.lastElementChild.getBoundingClientRect().right > s.getBoundingClientRect().right - 1); }).observe(s); }); // 한 줄에 다 들어가지 않으면 full(그리기 전에, 화면을 돌릴 때마다 다시 잰다)
      const now = Array.from(new Set(W[n].groups.map(g => g.type))).sort((a, b) => first[b] - first[a]), later = Object.keys(first).filter(t => first[t] > n && first[t] < this._end(n) && t !== 'root_node');
      return '<div class="c-next"><span class="lab">다음 적</span>' + now.map(t => '<span class="foe' + (first[t] === n ? ' new' : '') + '"><img alt="" draggable="false" ' + this._pic(PG.ENEMIES[t].sheet || t, 'move') + '>' + name(t) + (first[t] === n ? '<em>처음</em>' : '') + '</span>').join('') +
        (later.length ? '<span class="later">' + later.map(t => (first[t] + 1) + '웨이브 ' + name(t)).join(' · ') + '</span>' : '') + '</div>';
    }
    _cardsReady() { return this.name === 'cards' && !this._picked && performance.now() - this._cardAt >= 350; }
    _pick(id, b) {
      if (!this._cardsReady()) return;
      this._picked = true; const cur = this.cur;
      cur.classList.add('picked');
      cur.querySelectorAll('.card').forEach(c => { c.classList.add(c === b ? 'win' : 'lose'); c.firstElementChild.style.transform = ''; });
      if (b) this._an(b.querySelector('.fx'), 'flash', K.flash, 380);
      this._on('pick', id);
    }

    _result(d) {
      const w = Math.max(1, Math.min(PG.WAVES.length, d.wave || 1)), total = this._end(w - 1), stage = Math.floor((w - 1) / PG.STAGE_LEN) + 1, passed = !d.won && d.clears > 0; // passed: 앞 스테이지를 깨고 다음 스테이지에서 졌다
      const row = (k, v, f, after) => '<div class="rs"><dt>' + k + '</dt><i></i><dd><b class="num" data-to="' + v + '" data-f="' + (f || 'n') + '">0</b>' + (after ? '<span class="num sl">' + after + '</span>' : '') + '</dd></div>';
      const buy = this._canBuy() > 0, first = d.won && !d.saveFailed && this.save && this.save.wins === 1;
      const head = '<h1>' + (d.won ? '방어 성공' : '코어 정지') + '</h1>' + (first ? '<b class="first">첫 방어 성공</b>' : '') +
        '<p>' + (d.won ? PG.ENEMIES[PG.WAVES[w - 1].boss || 'ransom_boss'].name + ' 격파 · ' + PG.STAGES[Math.min(PG.STAGES.length, stage) - 1].name + ' 방어 성공' : '웨이브 ' + w + ' 「' + PG.WAVES[w - 1].title + '」에서 정지' + (passed ? '<br>스테이지 ' + Math.min(stage - 1, PG.MAIN_WAVES / PG.STAGE_LEN) + ' 돌파 · 승리로 기록' : '')) + '</p>' + (d.won ? '' : this._worst(d.hurtBy, d.lastHit, d.left));
      const grades = d.gradeHistory || [], mainGrades = grades.filter(r => r.stage <= 3).map(r => r.stage + '단 ' + r.grade), endlessGrades = grades.filter(r => r.stage > 3);
      const counts = ['S', 'A', 'B', 'C'].map(g => [g, endlessGrades.filter(r => r.grade === g).length]).filter(r => r[1]).map(r => r[0] + ' ' + r[1]);
      const history = grades.length ? '<p class="grade-history">' + mainGrades.concat(counts.length ? ['무한 ' + counts.join(' · ')] : []).join(' · ') + '</p>' : '';
      const shop = this._btn('upgrades', '영구 강화', this._shopHint(), buy ? 'big gold' : '', buy), again = this._btn('restart', '재시작', '', buy ? '' : 'big pri', !buy);
      const n = el('<div class="scr s-result ' + (d.won ? 'won' : 'lost') + '">' + (d.won ? '<div class="rays"></div><div class="r-h">' + head + history + '</div>' : '') + '<div class="res"><div class="r-l">' + (d.won ? '' : head + history) + '<dl>' +
        row(d.won ? '방어 웨이브' : '도달 웨이브', w, 'n', '/ ' + total) + row('처치', d.kills || 0) + row('최대 연속 처치', d.maxCombo || 0) + row('생존 시간', d.time || 0, 't') + row('점수', d.score || 0, 'n', d.newScore ? '최고 기록' : '최고 ' + num(d.bestScore || 0)) + '</dl>' + this._used(d.cards) + '</div>' +
        '<div class="r-r"><div class="ru r-gold"><span class="lab">' + (d.saveFailed ? '데이터 칩 정산 실패' : '획득 데이터 칩') + '</span><div><span class="gi">' + I.chip + '</span><b class="num" data-to="' + Math.floor(d.saveFailed ? 0 : d.chips || 0) + '" data-f="n" data-last>0</b></div>' +
        '<span class="lab">보유 데이터 칩 <b class="num">' + num(this.save ? this.save.chips : 0) + '</b></span></div>' +
        this._record() + (buy ? shop + again : again + shop) + this._btn('home', '처음으로', '', '') + '</div></div></div>');
      if (d.won) n.firstChild.append(rays(), rays());
      return n;
    }
    _gradeReport(report, saveFailed, wave) {
      const title = (wave > PG.MAIN_WAVES ? '웨이브 ' + wave : '스테이지 ' + report.stage) + ' 등급'; // 무한 구간은 등급표가 하나라 stage가 늘 4다. 갈림길 제목처럼 웨이브로 적는다
      const labels = { hp: '남은 체력', time: '시간', combo: '연속 처치', repair: '수리' };
      const value = (id, v) => v == null ? '기록 없음' : id === 'hp' ? Math.round(v * 100) + '%' : id === 'time' ? mmss(v) : num(v) + (id === 'repair' ? '회' : '');
      const rows = Object.keys(labels).map(id => {
        const r = report.items[id], missing = r.value == null || r.score == null;
        return '<li><div><b>' + labels[id] + '</b><span>' + (missing ? '기록 없음' : value(id, r.value) + ' · ' + (Math.round(r.score * 10) / 10) + ' / ' + r.max) + '</span></div>' + (missing ? '<div class="grade-missing" aria-hidden="true"></div>' : '<progress aria-label="' + labels[id] + '" max="' + r.max + '" value="' + r.score + '"></progress>') + '</li>';
      }).join('');
      const chips = report.chips, chip = v => v == null ? '기록 없음' : num(v);
      const box = this.dialog = el('<dialog class="settings grade-report" data-grade="' + report.grade + '" aria-label="' + title + '"><header><h1>' + title + '</h1>' + this._btn('close', '닫기', '', 'sm') + '</header>' +
        '<div class="grade-summary"><b class="grade-stamp">' + report.grade + '</b><span>점수 ' + (report.score == null ? '기록 없음' : Math.round(report.score * 10) / 10) + '<br>칩 배율 ×' + report.multiplier + '</span></div>' +
        (report.reason ? '<p class="grade-reason">' + report.reason + '</p>' : '') + '<ul>' + rows + '</ul><p>' + (saveFailed ? '정산 실패 · 계산된 보상 · ' : '') + '데이터 칩: 보스 ' + chip(chips.boss) + ' + 돌파 ' + chip(chips.clear) + '</p>' + (chips.firstS ? '<p class="first-s">첫 S 보너스 +' + num(chips.firstS) + '</p>' : '') + '</dialog>');
      this.root.appendChild(box);
      box.onclose = () => { this.dialog = null; box.remove(); };
      box.showModal();
    }
    _worst(by, last, left) { // 코어를 가장 많이 깎은 적과 마지막으로 때린 적, 쓸 수 있었는데 남긴 오버클럭
      let id = '', v = 0; last = PG.HURT_SRC[last] || last; // 핑·조각은 쏜 적으로
      for (const k in by || {}) if (PG.ENEMIES[k] && by[k] > v) { id = k; v = by[k]; }
      return Math.round(v) > 0 ? '<p class="worst">가장 큰 피해: ' + PG.ENEMIES[id].name + ' <b class="num">' + num(Math.round(v)) + '</b>' + (PG.ENEMIES[last] ? '<span class="last">마지막 공격: ' + PG.ENEMIES[last].name + '</span>' : '') + (left && left.length ? '<span class="last left">미사용 오버클럭 ' + left.length + '개<em>' + left.join(' · ') + '</em></span>' : '') + '<i>' + (ADVICE[id] || '') + '</i></p>' : '';
    }
    _used(cards) { // 이번 판에 쓴 무기와 패치
      if (!cards || !cards.length) return '';
      return '<div class="r-pt"><span class="lab">사용 장비<b class="num">' + cards.filter(id => PG.card(id)).length + '</b></span>' + cards.map(id => { const k = PG.card(id); return k ? '<span class="pt k-' + k.kind + '" data-grade="' + k.tier + '" data-tip="card:' + id + '" role="img" aria-label="' + rank(k) + ' ' + k.name + '"><img alt="" ' + this._art(id) + '></span>' : ''; }).join('') + '</div>';
    }
    _count() { // 통계 숫자가 차례로 차오른다
      const list = Array.from(this.cur.querySelectorAll('[data-to]')), t0 = performance.now() + 260;
      const put = (n, v) => { n.textContent = n.dataset.f === 't' ? mmss(v) : num(v); };
      if (this.rm) { list.forEach(n => put(n, +n.dataset.to)); return; }
      const step = () => {
        this._raf = 0; const now = performance.now(); let left = 0;
        list.forEach((n, i) => {
          if (n._done) return;
          const dur = n.hasAttribute('data-last') ? 700 : 420, k = clamp01((now - t0 - i * 170) / dur), to = +n.dataset.to;
          put(n, to * (1 - Math.pow(1 - k, 3)) + (k >= 1 ? .0001 : 0));
          if (k >= 1) { n._done = true; this._an(n, 'pop', n.hasAttribute('data-last') ? K.goldpop : K.pop, 380); if (n.hasAttribute('data-last') && to > 0) this._sfx('gold'); } else left++;
        });
        if (left) this._raf = requestAnimationFrame(step);
      };
      this._raf = requestAnimationFrame(step);
    }

    _upgrades() {
      const again = this.from === 'result', ladder = n => '<i></i>'.repeat(n);
      return el('<div class="scr s-up"><div class="up-h"><h1>영구 강화</h1><p>' + (PG.Save.temporary ? '이 창에서만 적용' : '새 게임에도 유지') + '</p><div class="up-g"><span class="lab">보유 데이터 칩</span><span class="gi">' + I.chip + '</span><b class="num">0</b></div></div><div class="blades">' +
        PG.UPGRADES.map((u, i) => '<div class="plate blade" data-up="' + u.id + '" style="--i:' + i + '"><span class="b-ic">' + (I[u.id] || '<img alt="" draggable="false" ' + this._pic('icons_hardware', u.id) + '>') + '</span><div class="b-nm"><strong>' + u.name + '</strong><span>' + u.desc + '</span></div>' +
          '<div class="b-lv"><div class="lad" role="img">' + ladder(u.max) + '</div><div class="b-ef"><span class="now"></span>' + I.arrow + '<span class="nxt"></span></div></div>' +
          '<button type="button" class="plate buy" data-act="buy" data-id="' + u.id + '"><span class="pr"></span><small></small></button><i class="fx"></i></div>').join('') +
        '</div><div class="up-f">' + this._btn('home', '처음으로', '', '') + (again ? this._btn('restart', '재시작', '', 'pri', true) : this._btn('start', '새 게임', '', 'pri', true)) + '</div></div>');
    }
    _upFill(first) {
      const g = this.save ? Math.floor(this.save.chips) : 0, gn = this.cur.querySelector('.up-g b');
      if (gn.textContent !== num(g)) { gn.textContent = num(g); if (!first) this._an(gn, 'pop', K.pop, 320); }
      for (const u of PG.UPGRADES) {
        const r = this.cur.querySelector('[data-up=' + u.id + ']'), lv = this._lv(u.id), max = lv >= u.max, cost = max ? 0 : this._cost(u.id, lv), b = r.querySelector('.buy');
        const seg = r.querySelectorAll('.lad i');
        seg.forEach((s, i) => { const on = i < lv; if (on && !s.classList.contains('on') && !first) this._an(s, 'pop', [{ transform: 'scaleY(2.2)' }, { transform: 'scaleY(.8)', offset: .5 }, { transform: 'none' }], 420); s.classList.toggle('on', on); s.classList.toggle('nx', i === lv); });
        r.querySelector('.lad').setAttribute('aria-label', u.max + '단계 중 ' + lv + '단계');
        r.querySelector('.now').textContent = this._effect(u.id, lv);
        r.querySelector('.nxt').textContent = max ? '' : this._effect(u.id, lv + 1);
        r.classList.toggle('max', max);
        const shut = !this._open(u), st = shut ? 'shut' : max ? 'max' : cost > g ? 'poor' : 'ok'; r.classList.toggle('shut', shut);
        b.dataset.st = st;
        b.querySelector('.pr').innerHTML = shut ? '웨이브 ' + u.open : max ? '최대 단계' : I.chip + '<b class="num">' + num(cost) + '</b>';
        b.querySelector('small').textContent = shut ? '도달 시 해금' : max ? '강화 완료' : st === 'poor' ? num(cost - g) + ' 부족' : '강화';
      }
    }
    _buy(id, b) {
      if (b.dataset.st !== 'ok') { this._an(b, 'deny', K.deny, 340, 'linear'); this._an(b.querySelector('small'), 'pop', K.pop, 340); this._sfx('deny'); return; }
      this._press(b);
      const ok = this._on('buy', id);
      if (this.name !== 'upgrades') return;
      if (ok === false) return this.saveError('저장 실패 · 강화 취소');
      this.root.querySelector('.save-error')?.remove();
      if (ok) this._an(this.cur.querySelector('[data-up=' + id + '] > .fx'), 'flash', K.flash, 420);
      this._upFill();
    }

    /* ---------- 전투 계기판(매 프레임) ---------- */
    hud(sim, info) {
      const now = performance.now(), dt = Math.min(.1, (now - this._t) / 1000); this._t = now;
      if (info) this._info(info, now);
      if (!sim || this.hudEl.hidden) return;
      if (sim !== this.sim) { this.sim = sim; this._reset(); }
      const c = this.c, e = this.e;
      const level = typeof sim.dropRate === 'function' ? sim.picks : Math.min(sim.picks, PG.POWER.length - 1);
      const bought = sim.bought ? sim.bought.main_up : 0;
      if (level !== c.level || bought !== c.mainUp) {
        c.level = level; c.mainUp = bought;
        e.level.textContent = '화력 ' + level + '단계 · 주포 Lv.' + (bought || 0);
      }
      const g = Math.floor(sim.gold), full = sim.core.hp >= sim.core.maxHp;
      if (sim.shop && (sim.wave !== c.shopWave || g !== c.gold || full !== c.full || c.closed !== !!sim.outroT || c.state !== sim.state)) {
        c.shopWave = sim.wave; c.full = full; c.closed = !!sim.outroT; c.state = sim.state; this._shop(sim);
      }
      this._vaccine(sim);
      this.e.shop.hidden = this.name !== 'fight' || !!(sim.autoMain && sim.autoMain.on);
      if (g !== c.gold) {
        if (c.gold >= 0 && g > c.gold) { this._gain(g - c.gold, now); this._an(e.gold, 'pop', K.gain, 240); }
        c.gold = g; e.gold.textContent = num(g);
      }
      if (sim.wave !== c.wave) { c.wave = sim.wave; c.bmode = -1; c.dead = false; const w = PG.WAVES[sim.wave]; e.wn.textContent = sim.wave + 1; e.wnl.textContent = '/' + this._end(sim.wave); e.wt.textContent = w ? w.title : ''; }
      if (sim.outroT > 0) c.dead = true;
      const boss = c.dead ? null : sim.boss, bm = c.dead ? 2 : boss ? 1 : 0; // 0 보통, 1 보스전, 2 보스를 부순 뒤
      if (bm !== c.bmode) {
        const was = c.bmode; c.bmode = bm; c.bphase = c.bp = c.rem = -1;
        e.wave.classList.toggle('boss', bm > 0); e.wave.classList.toggle('down', bm === 2); this.hudEl.classList.toggle('hud-boss', bm > 0);
        e.wl.textContent = bm ? '보스 체력' : '남은 적'; e.wp.textContent = '';
        const w = PG.WAVES[sim.wave];
        e.wt.textContent = bm === 2 ? (w && w.boss ? PG.ENEMIES[w.boss].name : '보스') + ' 제거' : bm ? (PG.ENEMIES[boss.type] || PG.ENEMIES.ransom_boss).name : w ? w.title : '';
        if (bm === 1) { c.g2.v = clamp01(boss.hp / boss.maxHp); this._an(e.bbar, 'in', [{ transform: 'scaleX(.02)' }, { transform: 'none' }], 520, 'cubic-bezier(.2,1,.3,1)'); }
        else if (bm === 2 && was === 1) { this._an(e.wt, 'pop', K.pop, 420); this._stripOff(); this.hint(null); }
      }
      if (bm) {
        const f = boss ? clamp01(boss.hp / boss.maxHp) : 0; c.bf = this._bar(e.bfl, f, c.bf); this._ghost(c.g2, f, dt); c.bg = this._bar(e.bgh, c.g2.v, c.bg);
        const pc = Math.ceil(f * 100); if (pc !== c.bp) { c.bp = pc; e.wr.textContent = pc + '%'; }
        const ph = boss ? boss.phase || 0 : -1; if (ph !== c.bphase) { c.bphase = ph; const text = '국면 ' + (ph + 1) + '/3 ' + (boss && (PHASE[boss.type] || [])[ph] || ''); e.wp.setAttribute('aria-label', text); e.wp.innerHTML = '<span class="phase-name">' + text + '</span><span class="phase-steps" aria-hidden="true">' + [0, 1, 2].map(i => '<i' + (i <= ph ? ' class="on"' : '') + '></i>').join('') + '</span>'; }
      } else {
        if (sim.remaining !== c.rem) { c.rem = sim.remaining; e.wr.textContent = sim.remaining; }
        c.wb = this._bar(e.wbar, sim.waveTotal ? 1 - sim.remaining / sim.waveTotal : 0, c.wb);
      }
      const cb = sim.combo | 0;
      if (cb !== c.combo) {
        const show = cb >= 2;
        if (show !== (c.combo >= 2)) e.combo.classList.toggle('show', show);
        if (show) { // 끊길 때는 마지막 숫자를 남긴 채 사라진다
          let t = 0; while (t < TIER.length && cb >= TIER[t]) t++;
          if (t !== c.tier) { c.tier = t; e.combo.dataset.tier = t; }
          const cg = sim.comboMul && sim.comboMul() > 1 ? '골드 +' + Math.round((sim.comboMul() - 1) * 100) + '%' : ''; if (cg !== c.cg) { c.cg = cg; e.cbG.textContent = cg; }
          e.cbN.textContent = cb; if (cb > c.combo) this._an(e.cbIn, 'pop', K.pop, 200);
        }
        c.combo = cb;
      }
      if (cb >= 2) c.ct = this._bar(e.cbT, clamp01(sim.comboT), c.ct);
      const core = sim.core, hp = Math.max(0, Math.ceil(core.hp - 1e-6)), max = Math.round(core.maxHp), hf = clamp01(core.hp / core.maxHp);
      if (hp !== c.hp) { c.hp = hp; e.hpN.textContent = hp; }
      if (max !== c.max) { c.max = max; e.hpM.textContent = '/ ' + max; e.hp.classList.toggle('big', max >= 1000); }
      if (c.hf < 0) c.g1.v = hf;
      c.hf = this._bar(e.hfl, hf, c.hf); this._ghost(c.g1, hf, dt); c.hg = this._bar(e.hgh, c.g1.v, c.hg);
      const sh = core.shield === true || core.shield > 0;
      if (sh !== c.shield) { c.shield = sh; e.hp.classList.toggle('shield', sh); }
      const lv = hf < .3 ? '위험' : hf < .6 ? '손상' : '정상', hs = sh ? lv + '·보호' : lv; // 방화벽이 켜진 동안은 「보호」. 막대 색은 그대로 체력을 따른다
      if (hs !== c.hs) { c.hs = hs; e.hpS.textContent = sh ? '보호' : lv; e.hp.classList.toggle('low', hf < .3); e.hp.classList.toggle('mid', hf >= .3 && hf < .6); }
      const hot = sim.overheat > 0, h = Math.round(sim.heat);
      this._heat(sim.heat / PG.HEAT.max, hot);
      const ht = hot ? sec(sim.overheat) : h;
      if (ht !== c.heatTxt) { c.heatTxt = ht; e.heatV.textContent = hot ? ht : h + '%'; }
      // 오버클럭. 지금 눌러야 할 것: 체력 50% 아래 수리, 30% 아래 방화벽도, 발열 75% 위나 과열이면 냉각
      const act = this.name === 'fight' && sim.state === 'fight' && !c.dead;
      c.uRep = act && hf < .5; c.uFire = act && hf < .3; c.uCool = act && (hot || sim.heat > PG.HEAT.max * .75);
      for (let i = 0; i < this.oc.length; i++) this._ocRow(this.oc[i], sim.oc[this.oc[i].id], sim, now);
      if (sim.repairInfo) { const r = sim.repairInfo(), o = byId(this.oc, 'repair'); o.n.textContent = '수리'; o.s.textContent = r.ok ? (r.mode === 'free' ? '무료' : num(r.cost) + ' 골드') : r.why === 'full' ? '체력 최대' : r.why === 'gold' ? num(r.cost) + ' 골드 부족' : '사용 불가'; o.w.dataset.st = r.ok ? 'ready' : 'cd'; o.b.disabled = !r.ok; }
      if (sim.oc.firewall && Number.isFinite(sim.oc.firewall.charges)) { const f = sim.oc.firewall, o = byId(this.oc, 'firewall'); o.s.textContent = '●'.repeat(f.charges) + '○'.repeat(Math.max(0, f.maxCharges - f.charges)); }
      if (sim.cards.length !== c.cards) this._patches(sim.cards);
      const ak = (sim.arms || []).map(t => t.id + t.lv).join(); if (ak !== c.arms) { c.arms = ak; this._arms(sim.arms || []); }
      this._armDebuffs(sim);
    }
    _vaccine(sim) {
      const panel = this.e.vaccine, button = panel.querySelector('.vaccine-use');
      panel.hidden = this.name !== 'fight';
      if (!sim.vaccineAction) { button.disabled = true; return; }
      const v = sim.vaccineAction(), boss = !!(sim.boss || PG.WAVES[sim.wave] && PG.WAVES[sim.wave].boss);
      button.querySelector('small').textContent = v.mode === 'use' ? '남은 ' + v.count : num(v.cost) + ' 골드';
      button.disabled = !v.ok; panel.classList.toggle('boss', boss); panel.classList.toggle('dim', !boss && !v.count);
    }
    _shop(sim) {
      const buttons = this.e.shop.children, rows = sim.shop();
      for (const b of buttons) {
        const r = rows.find(x => x.id === b.dataset.id);
        const rate = r.id === 'repair' ? PG.SHOP.heal : PG.SHOP.damage;
        const growth = r.id === 'main_up' && Number.isFinite(r.level) && Number.isFinite(r.value) && Number.isFinite(r.nextValue) && Number.isFinite(r.levelsToTrait) && Number.isFinite(r.nextTraitRank) && !!TRAIT[r.nextTrait];
        const label = growth ? (this.lay === 'land' ? '주포 ' + r.level : '주포 Lv.' + r.level) : r.name + ' +' + Math.round(rate * 100) + '%';
        const cost = r.why === 'wait' ? (sim.shopAt[r.id] + 1) + '웨이브부터' : num(r.cost) + ' 골드';
        if (b.firstChild.textContent !== label) b.firstChild.textContent = label;
        if (b.lastChild.textContent !== cost) b.lastChild.textContent = cost;
        if (r.id === 'main_up') {
          const detail = b.querySelector('.trade-detail'), steps = b.querySelector('.trait-steps');
          detail.hidden = steps.hidden = !growth;
          if (growth) {
            const next = Math.round(r.nextValue * 10) / 10;
            detail.textContent = (this.lay === 'land' ? '피해 → ' : '다음 피해 ') + next;
            detail.setAttribute('aria-label', '다음 피해 ' + next);
            steps.innerHTML = Array.from({ length: 5 }, (_, i) => '<i' + (i < 5 - r.levelsToTrait ? ' class="on"' : '') + '></i>').join('');
            steps.setAttribute('aria-label', TRAIT[r.nextTrait] + '까지 ' + r.levelsToTrait + '레벨');
          }
        }
        b.title = ({ full: '체력 최대', gold: '골드 부족', closed: '구매 불가', wait: cost })[r.why] || label;
        b.disabled = !r.ok;
      }
    }
    _gain(n, now) { // 0.3초 안에 얻은 골드는 떠 있는 「+N」 하나에 더한다
      const c = this.c, e = this.e, join = now - c.floatAt < 300, was = join ? c.floatSum : 0;
      c.floatSum = was + n; e.float.textContent = '+' + num(c.floatSum);
      if (!join) { c.floatAt = now; this._an(e.float, 'float', K.float, 900); }
      if (was < 10 && c.floatSum >= 10) this._an(e.goldI, 'pop', K.pop, 320);
    }
    _bar(node, v, was) { const q = v <= 0 ? 0 : Math.max(1, Math.round(clamp01(v) * BAR_N)); if (q !== was) node.style.transform = SX[q]; return q; }
    _ghost(g, v, dt) { // 흰 잔상: 잠깐 버티다 따라 줄어든다
      if (v >= g.v) { g.v = v; g.hold = .3; return; }
      if (g.hold > 0) { g.hold -= dt; return; }
      g.v = Math.max(v, g.v - (.08 + (g.v - v) * 3.4) * dt);
    }
    autoCooling() { this.e.heat.classList.add('auto-cooling'); this._later(() => this.e.heat.classList.remove('auto-cooling'), 1200); }
    _heat(f, hot) {
      const c = this.c, e = this.e; c.heat = this._bar(e.heatF, hot ? 0 : 1 - f, c.heat); // 열화상 띠는 그대로 두고 덮개를 걷는다
      if (hot !== c.hot) { if (c.hot) this._stripOff(); c.hot = hot; e.heat.classList.toggle('hot', hot); }
      const warm = !hot && f >= .7; if (warm !== c.warm) { c.warm = warm; e.heat.classList.toggle('warm', warm); }
    }
    _ocRow(o, s, sim, now) {
      if (!s) return;
      const free = this.c.dead, st = s.locked > 0 && !free ? 'lock' : s.on > 0 ? 'on' : (sim.overheat > 0 && o.id !== 'cooling') ? 'hot' : s.cd > 0 ? 'cd' : 'ready';
      if (st !== o.st) {
        const was = o.st; o.st = st; o.w.dataset.st = st;
        if (was === 'lock') { o.n.textContent = o.name; if (free) this._snap(o); }
        if (st === 'ready' && was) { // 준비 완료: 한 번 번쩍 + 맥박
          this._an(o.fx, 'flash', K.flash, 420); if (!this.rm) this._an(o.beat, 'beat', K.beat, 620, 'ease-out', { iterations: 3 });
          this._an(o.b, 'press', K.pop.map(k => k.transform === 'none' ? k : { transform: k.transform === 'scale(1.32)' ? 'scale(1.08)' : 'scale(.98)', offset: k.offset }), 320);
        }
      }
      const c = this.c, now1 = st === 'ready' && (o.id === 'repair' ? c.uRep : o.id === 'firewall' ? c.uFire : o.id === 'cooling' && c.uCool);
      if (now1 !== o.now) { o.now = now1; o.w.classList.toggle('now', now1); }
      const weak = st === 'on' && o.id === 'rapid_fire' && sim.overheat > 0;
      if (weak !== o.weak) { o.weak = weak; o.w.classList.toggle('weak', weak); }
      let p = 1, t = '준비됨';
      if (st === 'lock') { t = sec(s.locked); if (now - o.gl > 90) { o.gl = now; let x = ''; for (let i = 0; i < 3; i++) x += GLYPH[Math.random() * GLYPH.length | 0]; o.n.textContent = x; } }
      else if (st === 'on') { p = s.dur ? s.on / s.dur : 0; t = weak ? '과열로 약해짐' : sec(s.on); }
      else if (st === 'hot') { p = s.cd > 0 && s.cdMax ? 1 - s.cd / s.cdMax : 1; t = '과열'; }
      else if (st === 'cd') { p = s.cdMax ? 1 - s.cd / s.cdMax : 0; t = sec(s.cd); }
      if (t !== o.txt) { o.txt = t; o.s.textContent = t; }
      o.q = this._bar(o.g, p, o.q);
    }
    _snap(o) { // 보스가 부서지면 사슬이 가운데서 끊어져 떨어진다
      if (this.rm) return;
      const box = el('<div class="snap" aria-hidden="true"></div>'); o.w.appendChild(box); // 문서에 붙인 뒤에야 움직임이 돈다
      Array.from(o.chain.children).forEach((c, i) => [-1, 1].forEach(d => { // 두 줄을 저마다 왼쪽·오른쪽 토막으로
        const n = el('<span class="' + (d < 0 ? 'lf' : 'rt') + '"></span>'); n.appendChild(c.cloneNode(true)); box.appendChild(n);
        this._an(n, 'fall', [{ transform: 'none', opacity: 1 }, { transform: 'translate(' + d * .1 + 'rem,-.1rem) rotate(' + d * -5 + 'deg)', opacity: 1, offset: .22, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: 'translate(' + d * .36 + 'rem,1.3rem) rotate(' + d * (24 + i * 14) + 'deg)', opacity: .7 }], 640 + i * 110, 'ease-out', { fill: 'forwards' });
      }));
      this._an(o.fx, 'flash', K.flash, 420); this._later(() => box.remove(), 780);
    }
    _arms(l) { // 전장 오른쪽 위: 지금 무기와 역할 한 줄씩
      this.e.arms.textContent = '';
      l.forEach(t => this.e.arms.appendChild(el('<div class="arm k-' + t.def.kind + '" data-grade="' + t.def.tier + '">' + badge(t.def) + '<span class="arm-icon"><img alt="" ' + this._art(t.id) + '><i class="debuff-ring" role="img" hidden></i></span><b>' + t.def.name + (t.def.kind === 'wpn' && t.lv > 1 ? ' <i>' + t.lv + '</i>' : '') + '</b><span>' + t.def.role + '</span></div>')));
    }
    _armDebuffs(sim) {
      const labels = { lock: '잠금', heat: '발열', cooldown: '대기', drift: '조준 방해', swap: '교란' };
      const debuffs = sim.boss && sim.boss.debuffs || [];
      if (!debuffs.length && !this.c.debuffs) return;
      this.c.debuffs = !!debuffs.length;
      Array.from(this.e.arms.children).forEach((arm, i) => {
        const d = debuffs.find(x => x.slot === i && x.left > 0), ring = arm.querySelector('.debuff-ring');
        ring.hidden = !d;
        if (d) { ring.style.setProperty('--left', clamp01(d.left / d.max).toFixed(3)); arm.title = (labels[d.kind] || d.kind) + ' ' + sec(d.left); ring.setAttribute('aria-label', arm.title); }
        else arm.removeAttribute('title');
      });
    }
    _patches(cards) {
      const c = this.c, e = this.e, had = c.cards; c.cards = cards.length;
      e.ptN.textContent = cards.length; e.ptE.hidden = cards.length > 0; e.pts.classList.toggle('many', cards.length > 7);
      if (this._tipFor && e.pts.contains(this._tipFor)) this._tip(null); // 가리키던 그림이 새로 그려진다
      e.pts.textContent = '';
      cards.forEach((id, i) => {
        const k = byId(PG.CARDS, id) || { kind: 'eco', name: id };
        const n = el('<span class="pt k-' + k.kind + '" data-grade="' + k.tier + '" data-tip="card:' + id + '" data-id="' + id + '" tabindex="0" role="img" aria-label="' + rank(k) + ' ' + k.name + '"><img alt="" draggable="false" ' + this._art(id) + '></span>');
        if (id === 'backup_bot' && this.sim && this.sim.revived) n.classList.add('used');
        e.pts.appendChild(n); if (had >= 0 && i >= had) this._an(n, 'drop', K.drop, 420, 'ease-out', { delay: 180, fill: 'backwards' });
      });
    }
    _info(f, now) {
      if (f.muted !== undefined) this._setMuted(!!f.muted);
      if (dev && f.debug !== undefined) this._setDebug(!!f.debug);
      if (typeof f.vol === 'number') this.vol = f.vol;
      if (f.speed && f.speed !== this.speed) { this.speed = f.speed; this.e.bSpeed.querySelector('b').textContent = f.speed + '×'; this.e.bSpeed.classList.toggle('on', f.speed > 1); }
      if (this.debug && now - (this._dAt || 0) > 250) { // 디버그 숫자는 1초에 4번이면 읽기 좋다
        this._dAt = now; const e = this.e, put = (n, v) => { v = v === undefined || v === null ? '-' : String(v); if (n.textContent !== v) n.textContent = v; };
        put(e.dF, typeof f.fps === 'number' ? Math.round(f.fps) : f.fps); put(e.dO, f.objects); put(e.dR, f.res); if (f.gpu !== this._gpu) { this._gpu = f.gpu; put(e.dG, f.gpu ? gpuName(String(f.gpu)) : null); }
      }
    }

    /* ---------- 배너: 세 조각으로 어긋났다 맞춰지는 글리치 ---------- */
    banner(b) {
      if (b.kind === 'warn') return this._strip(b);
      const e = this.e, kind = b.kind || 'wave', ms = kind === 'boss' ? 1580 : kind === 'clear' ? 1000 : 1250;
      e.banner.dataset.kind = kind;
      for (const s of e.bnS) {
        s.firstChild.textContent = b.title || ''; s.lastChild.textContent = b.sub || '';
        if (b.card) s.lastChild.insertAdjacentHTML('afterbegin', badge(b.card) + ' ');
      }
      e.banner.classList.add('show');
      const a = 200 / ms, z = 1 - 190 / ms;
      this._an(e.bnBg, 'bn', [{ transform: 'scaleY(0)', opacity: 0 }, { transform: 'scaleY(1.12)', opacity: 1, offset: a * .7 }, { transform: 'none', opacity: 1, offset: a }, { transform: 'none', opacity: 1, offset: z }, { transform: 'scaleY(0)', opacity: 0 }], ms, 'linear');
      e.bnS.forEach((s, i) => {
        const d = this.rm ? 0 : [-.4, .5, -.25][i], T = x => 'translateX(' + x + 'rem)';
        this._an(s, 'bn', [{ transform: T(d * 2), opacity: 0 }, { transform: T(-d * .3), opacity: 1, offset: a * .45 }, { transform: T(d * .12), opacity: 1, offset: a * .75 }, { transform: T(0), opacity: 1, offset: a },
          { transform: T(0), opacity: 1, offset: .5 }, { transform: T(-d * .06), opacity: 1, offset: .515 }, { transform: T(0), opacity: 1, offset: .54 },
          { transform: T(0), opacity: 1, offset: z }, { transform: T(d * .25), opacity: 1, offset: z + (1 - z) * .4 }, { transform: T(-d * 2), opacity: 0 }], ms, 'linear');
      });
      clearTimeout(this._bnT); this._bnT = setTimeout(() => this._bannerOff(), ms - 10);
    }
    _bannerOff() { clearTimeout(this._bnT); this.e.banner.classList.remove('show'); for (const n of [this.e.bnBg, ...this.e.bnS]) if (n._an && n._an.bn) n._an.bn.cancel(); }

    /* 경고(과열)는 전장을 가리지 않게 발열 막대 바로 위 얇은 띠로 */
    _strip(b) {
      if (this.name !== 'fight') return;
      const s = this.strip; s.firstChild.textContent = b.title || ''; s.lastChild.textContent = b.sub || '';
      s.classList.add('show'); this.hudEl.classList.add('lift');
      this._an(s, 'in', [{ transform: 'scaleX(.1)', opacity: 0 }, { transform: 'scaleX(1.03)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }], 240);
      clearTimeout(this._stT); this._stT = setTimeout(() => this._stripOff(), 2600);
    }
    _stripOff() { clearTimeout(this._stT); this.strip.classList.remove('show'); this.hudEl.classList.remove('lift'); }

    /* ---------- 처음 하는 사람을 위한 안내. id가 있으면 그 버튼 위 말풍선, 없으면 전장 아래 한 줄 ---------- */
    hint(h) {
      const n = this.hintEl; clearTimeout(this._hT);
      if (this._hintO) { this._hintO.w.classList.remove('hinted'); this._hintO = null; }
      this.hudEl.classList.remove('hud-line-hint');
      n.classList.remove('show');
      if (!h || !h.text) return;
      const o = h.id ? byId(this.oc, h.id) : null;
      const over = o && this.lay === 'wide'; // 좁은 화면에서는 옆 단추를 가리지 않게 전장 아래에 띄우고, 누를 단추는 깜빡인다
      this.hudEl.classList.toggle('hud-line-hint', !over);
      n.firstChild.textContent = h.text; n.classList.toggle('line', !over);
      (over ? o.w : this.hudEl).appendChild(n);
      if (o) { this._hintO = o; o.w.classList.add('hinted'); }
      n.classList.add('show'); this._an(n.firstChild, 'pop', K.grow, over ? 360 : 200);
      this._hT = setTimeout(() => this.hint(null), (h.sec > 0 ? h.sec : 5) * 1000);
    }

    /* ---------- 규칙 사건에 대한 화면 반응 ---------- */
    event(ev) {
      const e = this.e, o = ev.id && byId(this.oc, ev.id);
      switch (ev.t) {
        case 'mainTrait': this.banner({ title: '주포 ' + TRAIT[ev.id], sub: '레벨 ' + ev.level, kind: 'clear' }); break;
        case 'oc': if (o) { if (this._hintO === o) this.hint(null); this._an(o.fx, 'flash', K.flash, 300); this._press(o.b); } break;
        case 'ocDeny': if (o) this._deny(o, ev.why); break;
        case 'bossDie': this.c.dead = true; break; // 나머지는 다음 hud()에서 바뀐다
        case 'lock': if (o && !this.c.dead) {
          this._an(o.b, 'deny', K.deny, 360, 'linear');
          const [x, y] = o.chain.children;
          this._an(x, 'in', [{ transform: 'translate(-1.2rem,-.4rem)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220, 'cubic-bezier(.3,0,.2,1.4)');
          this._an(y, 'in', [{ transform: 'translate(1.2rem,-.4rem)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300, 'cubic-bezier(.3,0,.2,1.4)');
        } break;
        case 'unlock': if (o) this._an(o.fx, 'flash', K.flash, 380); break;
        case 'coreHit':
          if (ev.blocked) this._an(e.hsh, 'flash', [{ opacity: 1 }, { opacity: .45 }], 200);
          else { this._an(e.hfl, 'flash', [{ backgroundColor: '#FF7A5C' }, {}], 180); /* 흰색은 잇달아 맞을 때 화면에서 가장 크게 번쩍인다 */ this._an(e.hp, 'jolt', K.jolt, ev.dmg >= 10 ? 300 : 180, 'linear'); }
          break;
        case 'heal': if (ev.amount >= 5) { this._an(e.hpN, 'pop', K.pop, 340); this._an(e.hfx, 'flash', K.flash, 420); } break;
        case 'revive': { this._an(e.hpN, 'pop', K.bigpop, 520); this._an(e.hfx, 'flash', K.flash, 700); const p = e.pts.querySelector('[data-id=backup_bot]'); if (p) { p.classList.add('used'); this._an(p, 'pop', K.bigpop, 520); } } break;
        case 'combo': this._an(e.cbIn, 'pop', K.bigpop, 460); break;
        case 'overheat': this._an(e.heat, 'jolt', K.jolt, 320, 'linear'); break;
        case 'overheatEnd': this._stripOff(); this._an(e.heatV, 'pop', K.pop, 300); break;
        case 'bossPhase': this._an(e.bfx, 'flash', K.flash, 450); this._an(e.wave, 'jolt', K.jolt, 340, 'linear'); this._an(e.wp, 'pop', K.pop, 420); break;
        case 'gold': if (ev.amount >= 50) this._an(e.goldI, 'pop', K.bigpop, 520); break;
        case 'waveGrade': if (PG.GradeStamp) PG.GradeStamp.show(this.root, ev, this._on('flash')); break;
      }
    }
    _deny(o, why) {
      const s = this.sim && this.sim.oc[o.id];
      this._an(o.b, 'deny', K.deny, 340, 'linear');
      if (this.c.dead) return; // 판이 끝난 뒤에는 이유를 달지 않는다
      this._tip(null); // 이유가 설명 풍선에 가리지 않게
      o.why.textContent = why === 'locked' ? '랜섬웨어 잠금' : why === 'heat' ? '과열 중' : why === 'full' ? '체력 최대' : s && s.on > 0 ? '사용 중' : s && s.cd > 0 ? sec(s.cd) + ' 뒤 사용 가능' : '대기 중';
      this._an(o.why, 'why', K.why, 1100);
    }

    destroy() { window.removeEventListener('keydown', this._kd); this._timers.forEach(clearTimeout); this._bannerOff(); this._stripOff(); clearTimeout(this._hT); if (this._raf) cancelAnimationFrame(this._raf); this.root.textContent = ''; }
  };
})(globalThis.PG = globalThis.PG || {});
