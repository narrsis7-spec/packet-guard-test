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
  const num = PG.num;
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
    lock: svg(24, '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/>'),
    rapid_fire: svg(48, '<path d="M21 6h12l9 4.500-9 4.500H21zM21 33h12l9 4.500-9 4.500H21zM17 19.500h14l10 4.500-10 4.500H17z" fill="currentColor"/><path d="M8 10.500h9M3 24h10M8 37.500h9" stroke="currentColor" stroke-width="4" opacity=".6"/>'),
    firewall: svg(48, '<path d="M24 4l17 6v13c0 11-7 17-17 21C14 40 7 34 7 23V10z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M24 11v26c-7-3-11-7-11-14v-8z" fill="currentColor"/>'),
    repair: svg(48, '<path d="M17 5h14v12h12v14H31v12H17V31H5V17h12z" fill="currentColor"/>'),
    cooling: svg(48, '<g fill="none" stroke="currentColor" stroke-width="3.800" stroke-linecap="round">' + [0, 60, 120, 180, 240, 300].map(a => '<path transform="rotate(' + a + ' 24 24)" d="M24 24V4M17.500 7.500L24 13.500l6.500-6"/>').join('') + '</g>'),
    blank: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M16 10h38v38l-6 6H10V16z" fill="none" stroke="#A8A49A" stroke-width="4"/><path d="M22 24h20M22 32h20M22 40h12" stroke="#A8A49A" stroke-width="4"/></svg>')
  };
  const WHY = { supply: '보급 상자', elite: '정예 상자', kills: '처치 상자', boss: '보스 상자', pity: '확정 상자' };
  const KIND = {
    arm: ['무기', '<path d="M3 10h11V7h4v3h3v4h-3v3h-4v-3H9l-2 5H4l1-5H3z"/>'],
    cat: ['촉매', '<path d="M9 2h6v2h-1v5l6 11H4L10 9V4H9z"/>'],
    patch: ['패치', '<path d="M4 4h12l4 4v12H4zM9 8v3H6v3h3v3h3v-3h3v-3h-3V8z" fill-rule="evenodd"/>'],
    item: ['소모품', '<path d="M8 3h8v4h4v14H4V7h4zM11 10v3H8v3h3v3h3v-3h3v-3h-3v-3z" fill-rule="evenodd"/>'],
    evolve: ['진화', '<path d="M12 2l8 9h-5v4H9v-4H4zM9 17h6v2H9zM9 20.500h6V22H9z"/>'],
    fuse: ['합체', '<path d="M2 5h6l4 5 4-5h6l-7 9v7H9v-7z"/>'],
    limit: ['만렙 강화', '<path d="M12 2l3 7h7l-5.500 4.500L18.500 21 12 16.500 5.500 21l2-7.500L2 9h7z"/>']
  };
  const itemPic = (id, name) => '<span class="item-pic ' + id + '"' + (name ? ' role="img" aria-label="' + name + '"' : ' aria-hidden="true"') + '>' + (id === 'gold' || id === 'reserve' ? I.gold : '<svg viewBox="0 0 24 24" fill="currentColor">' + (id === 'shield' ? '<path d="M12 2l9 3v7c0 5-4 8.500-9 10-5-1.500-9-5-9-10V5z"/>' : KIND.item[1]) + '</svg>') + '</span>';
  const kindChip = k => '<span class="kind" data-kind="' + k + '"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + KIND[k][1] + '</svg>' + KIND[k][0] + '</span>';
  const HW_ICONS = {
    blast: svg(48, '<path fill="#ef6734" stroke="#ffad50" stroke-width="2" d="M24 3l5 11 12-7-4 12 9 5-11 4 6 13-12-6-6 10-5-11-13 6 7-12-10-5 11-4-6-11 12 6z"/><path fill="#ffed9e" d="M24 13l3 7 8 3-8 4-4 8-3-8-7-4 7-3z"/>'),
    frost: svg(48, '<g stroke="#8ce6ff" fill="none" stroke-width="4" stroke-linecap="round">' + [0,60,120].map(a => '<path transform="rotate(' + a + ' 24 24)" d="M24 3v42M17 7l7 6 7-6M17 41l7-6 7 6"/>').join('') + '</g>'),
    electric: svg(48, '<path fill="#ffc438" stroke="#fff4a4" stroke-width="2" d="M25 3H39L26 19h13L12 45l8-19H8z"/>'),
    pierce: svg(48, '<path stroke="#e3acc9" stroke-width="4" d="M17 5v13m0 12v13M28 5v13m0 12v13"/><path fill="#ff8aab" stroke="#ffdce9" stroke-width="2" d="M3 21h28l-4-9 18 12-18 12 4-9H3z"/>'),
    swarm: svg(48, [0,1,2,3,4,5,6].map(i => '<circle fill="#58cca3" stroke="#bcffdf" stroke-width="2" cx="' + (i ? 24 + 16*Math.cos(i*Math.PI/3) : 24) + '" cy="' + (i ? 24 + 16*Math.sin(i*Math.PI/3) : 24) + '" r="5"/>').join('')),

    power: I.cpu, health: I.ram, cooler: I.sink, miner: I.miner, gold: I.gold, chip: I.chip,
    cooling: I.cooling, rapid: I.rapid_fire, firewall: I.firewall, repair: I.repair,
    revive: svg(48, '<path d="M24 7a17 17 0 1 1-15 9M8 5v12h12M24 16v16M16 24h16" fill="none" stroke="currentColor" stroke-width="4"/>'),
    eliteChest: svg(48, '<path d="M5 19h38v22H5zM8 19l5-10h22l5 10M24 23v11M19 28h10" fill="none" stroke="currentColor" stroke-width="4"/>'),
    reroll: svg(48, '<path d="M38 18A15 15 0 0 0 11 13L6 19m4 11a15 15 0 0 0 27 5l5-6M6 9v10h10m26 20V29H32" fill="none" stroke="currentColor" stroke-width="4"/>'),
    catalystSlot: svg(48, '<path d="M18 5h12M20 5v14L9 38c-2 4 1 5 4 5h22c3 0 6-1 4-5L28 19V5M16 31h16" fill="none" stroke="currentColor" stroke-width="4"/>'),
    chest: svg(48, '<path d="M5 20h38v21H5zM8 20v-5a8 8 0 0 1 8-8h16a8 8 0 0 1 8 8v5M21 20h6v9h-6z" fill="none" stroke="currentColor" stroke-width="4"/>')
  };
  // 열은 항목별로 정하고, 깊이는 선행 항목에서 계산한다.
  const HW_COL = { weapon:1, speed:2, startWeapon:3, crit:4, critDamage:4, blast:1, frost:2, electric:3,
    pierce:1, swarm:2, weaponSlot:3, armor:1, shield:2, regen:3, cooler:4, backup:1, revive:3,
    chip:1, eliteChest:2, miner:3, reroll:4, vaccine:5, catalystSlot:2 };
  const HW_EXTRA = ['pierce','swarm','weaponSlot'];
  function layoutTree(nodes) {
    const tab = nodes.parentNode.dataset.branch, list = PG.HW.filter(u => u.tab === tab);
    const cols = tab === 'auto' ? 2 : tab === 'util' && nodes.clientWidth >= 250 ? 5 : 4;
    const cells = new Map(), used = new Set();
    const depth = u => u.need ? 1 + depth(byId(list, u.need)) : 1;
    const root = tab === 'auto' ? null : list.find(u => !u.need);
    let rows = 1;
    for (const u of list.slice().sort((a,b) => Number(!!HW_COL[b.id]) - Number(!!HW_COL[a.id]))) {
      let row = depth(u) + (HW_EXTRA.includes(u.id) ? 1 : 0), col = HW_COL[u.id] || 1;
      if (col > cols) { row++; col = cols; }
      if (u === root) col = 0;
      while (used.has(row + ':' + col)) {
        if (++col > cols) { row++; col = 1; }
      }
      used.add(row + ':' + col);
      const n = nodes.querySelector('.hw-node[data-id=' + u.id + ']');
      n.style.gridArea = row + ' / ' + (col || '1 / auto / -1');
      cells.set(u.id, n);
      rows = Math.max(rows, row);
    }
    nodes.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0,1fr))';
    nodes.style.gridTemplateRows = 'repeat(' + rows + ', minmax(0,1fr))';
    const lines = nodes.querySelector('svg');
    lines.setAttribute('viewBox', '0 0 ' + nodes.clientWidth + ' ' + nodes.clientHeight);
    const center = n => n.offsetLeft + n.offsetWidth / 2;
    lines.innerHTML = list.filter(u => u.need).map(u => {
      const a = cells.get(u.need), b = cells.get(u.id), x = center(a), y = a.offsetTop + a.offsetHeight;
      const bottom = b.offsetTop, gap = nodes.clientHeight / rows - b.offsetHeight;
      const mid = bottom - gap / 2;
      // 두 줄에 걸친 가지의 줄기는 바깥 여백을 따라 내려간다.
      const side = tab === 'util' ? nodes.clientWidth - 1 : 1;
      const route = bottom - y > nodes.clientHeight / rows
        ? 'V' + (y + gap/2) + 'H' + side + 'V' + mid : 'V' + mid;
      return '<path class="' + (b.dataset.bought === 'true' ? 'on' : '') + '" data-id="' + u.id + '" d="M' + x + ' ' + y + route + 'H' + center(b) + 'V' + bottom + '"/>';
    }).join('');
  }
  const HW_ART = { weapon:'weapon_laser', speed:'dual_laser', crit:'zero_day', critDamage:'overload_burst', startWeapon:'weapon_gatling', weaponSlot:'proxy_drone', armor:'slow_sandbox', shield:'reflect_firewall', regen:'backup_bot', backup:'knockback_pulse', vaccine:'vaccine_patch' };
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
  const MIX = { evo: '합체', awk: '진화' };
  const diffName = PG.diffName;
  const DIFF_UNLOCK = { normal: '초보 스테이지 3 돌파', hard: '숙련 스테이지 3 돌파', extreme: '어려움 스테이지 3 돌파', endless: '초보 스테이지 3 돌파' };
  const rank = c => c.tier === 'evo' && MIX[c.kind] || PG.CARD_TIER[c.tier].name;
  const badge = c => '<span class="grade" data-grade="' + c.tier + '">' + rank(c) + '</span>' + (MIX[c.kind] && c.tier === 'legend' ? '<span class="evo-tag">' + MIX[c.kind] + '</span>' : '');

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
      this.muted = false; this.debug = false; this.speed = 1;
      this.save = null; this.sim = null; this._t = performance.now(); this._timers = new Set();
      rootEl.classList.add('pg-ui');
      this.keys = true; this._setKeys(!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches));
      this._build(); this._listen();
      PG.Settings.ui = this;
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

    _on(name, a) { const f = this.o.on && this.o.on[name]; return f ? f(a) : undefined; }
    _sfx(n) { this._on('sfx', n); }
    saveError(message) {
      const old = this.root.querySelector('.save-error');
      if (old) old.remove();
      const note = el('<p class="save-error" role="alert"></p>');
      note.textContent = message;
      if (this.dialog?.open) this.dialog.querySelector('header').after(note);
      else this.root.appendChild(note);
      this._later(() => note.remove(), 3600);
    }
    _icon(sheet, name) { let u = null; try { u = this.o.icon && this.o.icon(sheet, name); } catch (e) { u = null; } return u || I.blank; }
    _pic(sheet, name) { return 'src="' + this._icon(sheet, name) + '" data-ic="' + sheet + '|' + name + '"'; }
    art(id) { this.root.querySelectorAll('img[data-ic^="' + id + '|"]').forEach(n => { n.src = this._icon(id, n.dataset.ic.split('|')[1]); }); }
    setShake(v) {
      const k = typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : (v ? 1 : 0);
      this.root.style.setProperty('--shake', String(k));
    }
    _an(node, key, frames, ms, easing, extra) {
      if (SHAKY[key]) {
        const raw = PG.Settings.get('shake'), shake = typeof raw === 'number' && isFinite(raw) ? raw : (raw ? 1 : 0);
        if (this.rm || !(shake > 0)) return null;
        if (shake < 1) {
          frames = frames.map(f => f.transform ? Object.assign({}, f, {
            transform: f.transform.replace(/-?(?:\d+\.?\d*|\.\d+)rem/g, m => (parseFloat(m) * shake).toFixed(4) + 'rem')
          }) : f);
        }
      }
      if (key === 'flash' && PG.Settings.get('flash') === 'off') return null;
      const all = node._an || (node._an = {});
      if (all[key]) all[key].cancel();
      const a = node.animate(frames, Object.assign({ duration: ms, easing: easing || 'ease-out' }, extra));
      all[key] = a; return a;
    }
    _later(fn, ms) { const id = setTimeout(() => { this._timers.delete(id); fn(); }, ms); this._timers.add(id); return id; }
    _press(b) { if (b) this._an(b, 'press', K.squish, 420, 'linear'); }
    _seen(save) {
      if (save) this.save = save;
      this._setMuted(PG.Settings.get('muted'));
    }

    _build() {
      const oc = PG.OVERCLOCKS.map((o, i) =>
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
          '<div class="t-wave"><div class="w-row"><span class="w-d"></span><span class="w-n"><b class="num">1</b><span class="num sl"></span></span><span class="w-t"></span><span class="w-p" role="img"></span><span class="w-r"><i>남은 적</i> <b class="num">0</b></span></div>' +
          '<div class="bar wbar"><i class="fl"></i></div>' +
          '<div class="bar bbar"><i class="gh"></i><i class="fl"></i><u style="left:33.333333%"></u><u style="left:66.666667%"></u><i class="fx"></i></div></div></header>' +
          '<div class="pg-combo" data-tier="0"><div class="cb-in"><b class="num">0</b><span>연속 처치</span><em></em></div><div class="cb-t"><i></i></div></div>' +
          '<div class="arms"></div><div class="run-shop">' + shop + '</div>' +
          '<div class="pg-strip" role="status"><b></b><span></span></div>' +
          '<footer class="pg-bot"><section class="b-hp"><div class="hp-row"><span class="lab">코어 체력</span><span class="hp-s">정상</span><span class="hp-v"><b class="num">0</b><span class="num sl">/ 0</span></span></div>' +
          '<div class="bar hbar"><i class="gh"></i><i class="fl"></i><i class="sh"></i><i class="fx"></i></div></section>' +
          '<section class="b-oc"><div class="heat"><span class="lab">발열</span><div class="bar tbar"><i class="fl"></i><i class="ho"></i></div><span class="num h-v">0%</span></div><div class="ocs">' + oc + '<div class="oc vaccine-panel"><button type="button" class="plate oc-b vaccine-use" data-act="vaccine" disabled><span class="sw"><span class="ic"><img alt="" draggable="false" ' + this._art('vaccine_patch') + '></span></span><span class="tx"><strong>백신</strong><small>0</small></span><kbd>V</kbd></button><span class="vaccine-message" role="status" hidden></span></div></div></section>' +
          '<section class="b-pt"><span class="lab">적용한 패치 <b class="num">0</b></span><div class="pts"></div></section></footer>' +
        '</div>' +
        '<div class="pg-loot" role="status"></div><nav class="pg-ctl">' + ctl('openBox', '상자 열기', '<b>상자 0</b>') + ctl('speed', '배속 바꾸기', '<b class="num">1×</b>') + ctl('pause', '일시정지', I.pause) + ctl('settings', '설정', '⚙') + '</nav>' +
        '<div class="pg-banner" aria-live="polite"><i class="bn-bg"></i><div class="sl s1"><b></b><span></span></div><div class="sl s2" aria-hidden="true"><b></b><span></span></div><div class="sl s3" aria-hidden="true"><b></b><span></span></div></div>' +
        '<aside class="pg-debug plate" hidden><dl><dt>초당 프레임</dt><dd class="num d-f">-</dd><dt>물리 오브젝트</dt><dd class="num d-o">-</dd><dt>해상도</dt><dd class="num d-r">-</dd><dt>그래픽 장치</dt><dd class="d-g">-</dd></dl></aside>' +
        '<div class="pg-load" role="status" hidden><span class="ld-t"></span><b class="num ld-n"></b><div class="bar ldbar"><i class="fl"></i></div></div>' +
        '<div class="pg-tip" role="tooltip"></div><span class="tz-probe" aria-hidden="true">가나다라마</span>';
      const q = s => this.root.querySelector(s);
      this.lay = 'wide'; this.loadEl = q('.pg-load'); this.probe = q('.tz-probe'); this.layer = q('.pg-layer'); this.field = q('.pg-field'); this.hudEl = q('.pg-hud'); this.ctl = q('.pg-ctl'); this.tip = q('.pg-tip'); this.dbg = q('.pg-debug'); this.strip = q('.pg-strip'); this.foot = q('.pg-bot');
      this.e = {
        gold: q('.g-n'), goldI: q('.gi'), float: q('.floats i'),
        wd: q('.w-d'), wn: q('.w-n b'), wnl: q('.w-n .sl'), wt: q('.w-t'), wp: q('.w-p'), wr: q('.w-r b'), wl: q('.w-r i'), wbar: q('.wbar .fl'), wave: q('.t-wave'),
        bfl: q('.bbar .fl'), bgh: q('.bbar .gh'), bfx: q('.bbar .fx'), bbar: q('.bbar'),
        combo: q('.pg-combo'), cbIn: q('.cb-in'), cbN: q('.cb-in b'), cbG: q('.cb-in em'), cbT: q('.cb-t i'),
        hp: q('.b-hp'), hpN: q('.hp-v b'), hpM: q('.hp-v .sl'), hpS: q('.hp-s'), hfl: q('.hbar .fl'), hgh: q('.hbar .gh'), hsh: q('.hbar .sh'), hfx: q('.hbar .fx'),
        heat: q('.heat'), heatF: q('.tbar .fl'), heatV: q('.h-v'), ocs: q('.ocs'),
        pts: q('.pts'), arms: q('.arms'), loot: q('.pg-loot'), ptN: q('.b-pt .lab b'),
        dF: q('.d-f'), dO: q('.d-o'), dR: q('.d-r'), dG: q('.d-g'),
        level: q('.gun-level'), box: q('.ctl[data-act=openBox]'), bSpeed: q('.ctl[data-act=speed]'), bPause: q('.ctl[data-act=pause]'), shop: q('.run-shop'), vaccine: q('.vaccine-panel'),
        banner: q('.pg-banner'), bnBg: q('.bn-bg'), bnS: Array.from(this.root.querySelectorAll('.pg-banner .sl'))
      };
      this.oc = PG.OVERCLOCKS.map(o => {
        const w = q('.oc[data-oc=' + o.id + ']'), g = s => w.querySelector(s);
        return { id: o.id, name: o.name, w, b: g('.oc-b'), g: g('.gz i'), n: g('strong'), s: g('small'), fx: g('.fx'), beat: g('.beat'), why: g('.why'), chain: g('.chain'), st: 'ready', q: -1, txt: '', gl: 0, now: false, weak: false };
      });
      this._reset();
      this._patchResize = new ResizeObserver(() => { if (this.sim && this.c.cards >= 0) this._patches(this.sim.cards); });
      this._patchResize.observe(this.e.pts);
    }
    _reset() { // 새 판이면 지난 값을 비운다
      const c = this.c = { diff: '', gold: -1, wave: -1, rem: -1, wb: -1, bmode: -1, dead: false, bp: -1, bphase: -1, bf: -1, bg: -1, combo: -1, cg: null, tier: -1, ct: -1, hp: -1, max: -1, hf: -1, hg: -1, hs: '', shield: null, heat: -1, heatTxt: '', hot: null, cards: -1, floatAt: -1e9, floatSum: 0 };
      c.g1 = { v: 0, hold: 0 }; c.g2 = { v: 0, hold: 0 };
      this.e.combo.classList.remove('show'); this.e.wave.classList.remove('boss', 'down');
      this.hudEl.classList.remove('hud-boss');
      this.e.pts.textContent = ''; this.e.loot.textContent = '';
      this.e.wp.textContent = '';
      for (const o of this.oc) { o.st = ''; o.q = -1; o.txt = ''; o.n.textContent = o.name; }
    }

    _listen() {
      const R = this.root;
      window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this._setKeys(false); }, true);
      // 손가락은 닿는 순간 오버클럭이 켜진다(두 손가락으로 함께 눌러도 된다). 뒤따르는 click은 버린다
      R.addEventListener('pointerdown', e => {
        const b = e.pointerType === 'touch' && e.target.closest('.oc-b[data-act=oc], .vaccine-use:not(:disabled)'); if (!b) return;
        this._ocAt = performance.now(); this._act(b.dataset.act, b.dataset.id, b);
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
        if (b.classList.contains('oc-b') && e.detail > 0 && performance.now() - (this._ocAt || -1e9) < 700) { b.blur(); return; }
        this._act(b.dataset.act, b.dataset.id, b);
        if (e.detail > 0 && b.closest('.pg-hud,.pg-ctl')) b.blur(); // 마우스로 누른 HUD 단추가 Space를 가로채지 않게
      });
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
      if (this.dialog || this._slotsOpen) return;
      if (e.repeat) { if (c === 'Space' || c === 'Enter' || c === 'F3') e.preventDefault(); return; }
      if (dev && c === 'F3') { e.preventDefault(); return this._act('debug'); }
      const key = action => PG.Settings.matches(action, c);
      const pause = key('pause') || key('back') || key('space');
      if ((s === 'fight' || (s === 'upgrades' && this.inRun)) && key('box')) { e.preventDefault(); return this._act('openBox'); }
      if (key('mute')) return this._act('mute');
      const d = [1, 2, 3].find(i => key('slot' + i)) || 0;
      if (s === 'fight') {
        if (c === 'Space' && onBtn && key('space')) return;
        if (key('vaccine')) { e.preventDefault(); return this._act('vaccine'); }
        const oi = key('cooling') ? 3 : d - 1;
        if (oi >= 0 && oi < this.oc.length && !this.oc[oi].w.hidden) { e.preventDefault(); return this._act('oc', this.oc[oi].id); }
        if (pause) { e.preventDefault(); this._press(this.e.bPause); return this._act('pause'); }
        if (key('speed')) { this._press(this.e.bSpeed); return this._act('speed'); }
      } else if (s === 'cards') {
        const cs = this.cur ? this.cur.querySelectorAll('.card') : [];
        if (d >= 1 && d <= cs.length) { e.preventDefault(); return this._act('pick', cs[d - 1].dataset.id, cs[d - 1]); }
        if (key('select') && cs.length) {
          e.preventDefault();
          const card = D.activeElement.closest('.card') || cs[0];
          return this._act('pick', card.dataset.id, card);
        }
        if (key('left') || key('right')) {
          e.preventDefault(); const i = Array.prototype.indexOf.call(cs, D.activeElement), n = cs.length;
          if (n) cs[i < 0 ? 0 : (i + (key('right') ? 1 : n - 1)) % n].focus();
        }
      } else if (s === 'chest') {
        const swap = !this.swapEl.hidden, opts = Array.from((swap ? this.swapEl : this.cur).querySelectorAll(swap ? 'button' : '.card, .reroll button')).filter(b => !b.disabled);
        const pick = swap ? opts : opts.filter(b => b.classList.contains('card'));
        const run = b => this._act(b.dataset.act, b.dataset.id, b);
        if (swap && key('back')) { e.preventDefault(); return this._act('swapCancel'); }
        if (d >= 1 && d <= pick.length) { e.preventDefault(); return run(pick[d - 1]); }
        if (key('select')) { e.preventDefault(); return run(opts.includes(D.activeElement) ? D.activeElement : opts[0]); }
        if (key('left') || key('right')) {
          e.preventDefault(); const i = opts.indexOf(D.activeElement), n = opts.length;
          opts[i < 0 ? 0 : (i + (key('right') ? 1 : n - 1)) % n].focus();
        }
      } else if (s === 'choice') {
        const bs = this.cur ? Array.from(this.cur.querySelectorAll('.ch-b')) : [];
        if (d === 1) { e.preventDefault(); return this._act('advance'); }
        if (d === 2 && this.cur && this.cur.querySelector('[data-act=retreat]')) { e.preventDefault(); return this._act('retreat'); }
        if ((key('left') || key('right')) && bs.length > 1) {
          e.preventDefault(); const i = bs.indexOf(D.activeElement);
          bs[i < 0 ? 0 : (i + (key('right') ? 1 : bs.length - 1)) % bs.length].focus();
        }
        if (key('select')) {
          e.preventDefault();
          const active = D.activeElement && D.activeElement.closest('.ch-b');
          return this._act(active ? active.dataset.act : 'advance');
        }
      } else if (s === 'pause') {
        if (c === 'Space' && onBtn && key('space')) return;
        if (pause) { e.preventDefault(); return this._act('resume'); }
        if (key('restart')) return this._act('restart');
      } else if (s === 'result') {
        if (key('restart')) return this._act('restart');
      } else if (s === 'upgrades') {
        if (t && t.matches('[data-act=hwSelect]') && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(c)) {
          e.preventDefault();
          const nodes = Array.from(this.cur.querySelectorAll('[data-act=hwSelect]')), r = t.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2, horizontal = c === 'ArrowLeft' || c === 'ArrowRight', sign = c === 'ArrowLeft' || c === 'ArrowUp' ? -1 : 1;
          const candidates = nodes.filter(n => n !== t).map(n => { const q = n.getBoundingClientRect(), dx = q.left + q.width / 2 - x, dy = q.top + q.height / 2 - y; return { n, primary: (horizontal ? dx : dy) * sign, cross: Math.abs(horizontal ? dy : dx) }; }).filter(v => v.primary > 1).sort((a,b) => (a.primary + a.cross * 2) - (b.primary + b.cross * 2));
          if (candidates.length) candidates[0].n.focus();
          return;
        }
        if (this.inRun && key('select') && !onBtn) { e.preventDefault(); return this._act('betweenSkip'); }
        if (key('back') && !this.inRun) { e.preventDefault(); return this._act('home'); }
      } else if (s === 'title') {
        if ((key('select') || key('space')) && !onBtn) { e.preventDefault(); return this._act(this.cur.querySelector('[data-act=continueRun]') ? 'continueRun' : 'start'); }
      }
    }
    _act(act, id, b) {
      if (act === 'vaccine') return this.name === 'fight' && this._on('vaccine');
      if (act === 'oc') { if (this.name !== 'fight') return; const o = byId(this.oc, id); this._press(o.b); const ok = this._on(id === 'repair' ? 'repair' : 'oc', id); if (ok === null) this.saveError('저장 실패 · 구매 취소'); else if (ok === true) this.root.querySelector('.save-error')?.remove(); return; }
      if (act === 'pick') return this._pick(id, b);
      if (act === 'chestPick') return this._chestPick(+id, b);
      if (act === 'swap') return this._chestPick(this._swapFor, null, id);
      if (act === 'swapCancel') { this._swapOpen(-1); return this._sfx('click'); }
      if (act === 'chestSkip') { if (!this._cardsReady()) return; this._picked = true; if (this._on('chestSkip') !== true) { this._picked = false; this._sfx('deny'); } return; }
      if (act === 'evolve') { const done = this._on('evolve', { kind: b.dataset.kind, id }); if (done !== true) return this._sfx('deny'); const old = this.dialog; this._recipes(); old.close(); return; }
      if (act === 'slots') return this._slotsScreen();
      if (act === 'startWeapons') { this._sfx('click'); return this._startWeapons(); }
      if (act === 'startWeapon') {
        if (this._on('startWeapon', id) !== true) return this.saveError('저장 실패 · 다시 선택');
        this._sfx('click'); this.dialog.close();
        const was = this.cur.querySelector('.start-weapon'), now = el(this._startButton()); was.replaceWith(now); now.focus({ preventScroll: true }); return;
      }
      if (act === 'start') { this._sfx('click'); return this._diffs(); }
      if (act === 'pickDiff') {
        if (this._on('diff', id) !== true) { this._sfx('deny'); return this.saveError('저장 실패 · 다시 선택'); }
        this._sfx('click');
        this.dialog.querySelectorAll('.diff-opt').forEach(n => n.setAttribute('aria-pressed', String(n.dataset.id === id)));
        return;
      }
      if (act === 'startSelected') { this.dialog.close(); return this._on('start'); }
      if (act === 'trade') {
        const s = this.sim;
        if (['reroll', 'ward', 'max_hp'].includes(id) ? !this._cardsReady() : this.name !== 'fight') return;
        const ok = this._on('trade', id);
        if (ok === null) return this.saveError('저장 실패 · 구매 취소');
        if (ok !== true) return this._sfx('deny');
        this.root.querySelector('.save-error')?.remove();
        this._sfx('buy');
        if (['reroll', 'ward', 'max_hp'].includes(id)) this.screen(this.name, { sim: s, offer: s.offer });
        else this._shop(s);
        return;
      }
      if (act === 'buy') return this._buy(id, b);
      if (act === 'hwSelect') { this._hwSelected = id; this._upFill(true); return; }
      if (act === 'betweenTrade') { const ok = this._on('betweenTrade', id); if (ok === null) return this.saveError('저장 실패 · 구매 취소'); this.root.querySelector('.save-error')?.remove(); if (ok) { this._sfx('buy'); this._upFill(); } else this._sfx('deny'); return; }
      if (act === 'hwTab') { this._hwTab = id; this._upFill(true); return; }
      if (act === 'hwAuto') { if (this._on('hardwareAuto', id) === false) return this.saveError('저장 실패'); this.root.querySelector('.save-error')?.remove(); this._upFill(true); return; }
      if (act === 'refund') { if (!this._refundArmed) { this._refundArmed = true; b.querySelector('.bl').textContent = '한 번 더 누르기'; return; } this._refundArmed = false; if (this._on('refund') === false) return this.saveError('환불 저장 실패'); this.root.querySelector('.save-error')?.remove(); b.querySelector('.bl').textContent = '무료 환불'; this._upFill(true); return; }
      if (b) this._press(b);
      if (act === 'mute') { const r = this._on('mute'); this._setMuted(typeof r === 'boolean' ? r : !this.muted); this._sfx('click'); return; }
      if (act === 'settings') return this._settings();
      if (act === 'autoMain') return this._autoMain();
      if (act === 'autoSet') { if (this._on('autoSet', id) === false) return this.saveError('저장 실패 · 다시 선택'); const a = this.sim.autoMain; this.dialog.querySelectorAll('[data-act=autoSet]').forEach(b => { const v = b.dataset.id; b.setAttribute('aria-pressed', String(v === 'on' ? a.on : v === 'off' ? !a.on : Number(v) === a.reserve)); }); return; }
      if (act === 'recipes') return this._recipes();
      if (act === 'close') return this.dialog.close();
      if (act === 'debug' && !dev) return;
      if (act === 'debug') { const r = this._on('debug'); this._setDebug(typeof r === 'boolean' ? r : !this.debug); this._sfx('click'); return; }
      if (!MAIN_SFX[act]) this._sfx('click');
      this._on(act);
    }
    _setMuted(m) {
      if (m === this.muted) return;
      this.muted = m;
    }
    _setDebug(v) { if (v === this.debug) return; this.debug = v; this._dAt = 0; this.dbg.hidden = !v; const b = this.dialog && this.dialog.querySelector('[data-act=debug]'); if (b) b.setAttribute('aria-pressed', v); }

    _tip(t) {
      this._tipFor = t;
      this.root.classList.toggle('tipping', !!t);
      this.tip.classList.remove('card-tip');
      this.tip.style.width = this.tip.style.height = '';
      if (!t) { this.tip.classList.remove('show'); return; }
      const [k, id] = t.dataset.tip.split(':');
      if (k === 'card') { const c = PG.card(id); if (!c) return; const f = this._face(id, t.classList.contains('card') ? this._cardSim : this.sim); const pairs = this._table(this.sim).filter(r => r.need.some(n => n.id === id)).map(r => PG.card(r.need.find(n => n.id !== id).id).name + ' → ' + PG.weapon(r.id).name); this.tip.innerHTML = badge(c) + '<b>' + (c.main ? ' 주포 강화 · ' : ' ') + c.name + '</b><p>' + (f.detail || f.desc) + '</p><em>' + f.stat + (c.weak ? ' · 약점 ' + c.weak : '') + '</em>' + (pairs.length ? '<p>' + pairs.join(' · ') + '</p>' : ''); }
      else if (k === 'rates') this.tip.innerHTML = '<b>무작위 카드의 등급 확률</b>';
      else {
        const o = byId(PG.OVERCLOCKS, id), s = this.sim && this.sim.oc && this.sim.oc[id];
        const cd = Math.round((id === 'firewall' && this.sim && this.sim._firewallRecharge ? this.sim._firewallRecharge() : s && s.cdMax || o.cd) * 10) / 10;
        const free = this.sim && this.sim.cards && this.sim.cards.indexOf('hotfix') >= 0;
        this.tip.innerHTML = '<b>' + o.name + '</b><p>' + (this.sim && this.sim.ocText ? this.sim.ocText(id) : o.desc) + '</p><em>' + (id === 'firewall' ? '충전 ' : '재사용 ') + cd + '초 · ' + (o.heat && !free ? '기본 발열 ' + o.heat : '발열 없음') + '</em>';
      }
      const r = t.getBoundingClientRect();
      if (this.lay === 'port' && t.classList.contains('card')) {
        this.tip.style.width = r.width + 'px';
        this.tip.style.height = r.height + 'px';
        this.tip.style.transform = 'translate(' + r.left + 'px,' + r.top + 'px)';
        this.tip.classList.add('show', 'card-tip');
        return;
      }
      const w = this.tip.offsetWidth, hh = this.tip.offsetHeight, m = innerHeight * .012;
      let x, y;
      if (this.lay !== 'wide' && t.classList.contains('pt') && this.hudEl.contains(t)) {
        // 휴대폰 패치 도움말은 전장 쪽에 띄워 전투·제어 단추를 가리지 않게 한다
        const f = this.field.getBoundingClientRect();
        if (this.lay === 'port') {
          x = Math.max(f.left + m, Math.min(f.right - w - m, r.left + r.width / 2 - w / 2));
          y = Math.max(f.top + m, f.bottom - (this.hudEl.classList.contains('lift') ? this.strip.offsetHeight : 0) - hh - m);
        } else {
          x = Math.max(f.left + m, f.right - w - m);
          y = Math.max(f.top + m, Math.min(f.bottom - hh - m, r.top));
        }
      } else {
        // 아래 계기판의 풍선은 발열 막대와 과열 띠를 가리지 않게 그 위에 띄운다
        const top = this.lay === 'wide' && this.foot.contains(t) ? this.foot.getBoundingClientRect().top - (this.hudEl.classList.contains('lift') ? this.strip.offsetHeight : 0) : r.top;
        x = Math.max(m, Math.min(innerWidth - w - m, r.left + r.width / 2 - w / 2));
        y = k === 'rates' ? Math.max(m, Math.min(innerHeight - hh - m, r.bottom + m)) : Math.max(m, top - hh - m);
      }
      this.tip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      this.tip.classList.add('show');
    }

    // 좁은 화면의 카드·갈림길·일시정지에서는 HUD가 칠한 채로 투명하다(css/compact.css). 화면 읽기 프로그램에도 숨기고, 그 안의 초점은 놓는다
    _veil() {
      const off = this.lay !== 'wide' && ['cards', 'chest', 'choice', 'pause'].includes(this.name), a = D.activeElement;
      for (const n of [this.hudEl, this.ctl]) { if (off) n.setAttribute('aria-hidden', 'true'); else n.removeAttribute('aria-hidden'); if (off && a && n.contains(a)) a.blur(); }
    }
    screen(name, data) {
      data = data || {};
      this._seen(data.save);
      if (data.sim) this.sim = data.sim;
      if (name === this.name && name === 'upgrades' && !!data.inRun === !!this.inRun) { this._upFill(); return; }
      const old = this.cur, prev = this.name;
      if (prev === 'upgrades' && this._treeObserver) this._treeObserver.disconnect();
      if (name === 'upgrades') { this.from = prev; this._refundArmed = false; this.inRun = !!data.inRun; } else this.inRun = false;
      this.name = name; this.root.dataset.screen = name; this._slotsOpen = false; this._tip(null); this._tipLock = true; this._hov = null; this.hint(null); this._stripOff();
      if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
      if (old) { // 나가는 화면은 눌리지 않게 하고 짧게 사라진다
        old.inert = true; old.querySelectorAll('[data-act]').forEach(n => n.removeAttribute('data-act')); const picked = old.classList.contains('picked');
        old.classList.add('out'); this._later(() => old.remove(), picked ? 560 : 200);
      }
      this.cur = null; this.loadEl.hidden = true;
      const hud = ['fight', 'cards', 'chest', 'choice', 'pause'].includes(name);
      this.hudEl.hidden = !hud; this.e.ocs.inert = name !== 'fight'; this._veil();
      this.e.shop.hidden = name !== 'fight';
      if (name !== 'fight') this.e.vaccine.hidden = true;
      this.ctl.hidden = name !== 'title' && name !== 'fight';
      this.e.box.hidden = name !== 'fight';
      this.e.bSpeed.hidden = this.e.bPause.hidden = !hud; this.e.bSpeed.disabled = this.e.bPause.disabled = name !== 'fight';
      if (name !== 'fight') this._bannerOff();
      if (name === 'fight') { this.refreshKeys(); if (D.activeElement && D.activeElement !== D.body) D.activeElement.blur(); return; }
      const make = { title: this._title, cards: this._cards, chest: this._chest, pause: this._pause, choice: this._choice, result: this._result, upgrades: this._upgrades }[name];
      if (!make) return;
      this.cur = make.call(this, data); this.layer.appendChild(this.cur); this.refreshKeys();
      if (name === 'upgrades') {
        this._upFill(true);
        this._treeObserver = new ResizeObserver(entries => entries.forEach(e => {
          if (e.target.isConnected && !e.target.closest('.out')) layoutTree(e.target);
        }));
        this.cur.querySelectorAll('.hw-nodes').forEach(n => this._treeObserver.observe(n));
      }
      const f = this.cur.querySelector('[data-focus]'); if (f && D.hasFocus()) f.focus({ preventScroll: true }); // 다른 쪽에 끼워 넣은 창에서는 누르기 전에 초점을 뺏지 않는다
      if (name === 'choice' && data.sim && typeof data.sim.gradeReport === 'function') this._seenGrade = data.sim.gradeReport();
      if (name === 'result') { this._count(); if (data.won && data.gradeReport && data.gradeReport !== this._seenGrade) this._gradeReport(data.gradeReport, data.saveFailed, data.wave, data.diff, data.mainWaves); }
    }
    _btn(act, label, hint, cls, focus) {
      return '<button type="button" class="plate btn ' + (cls || '') + '" data-act="' + act + '"' + (focus ? ' data-focus' : '') + '><span class="bl">' + label + '</span>' + (hint || act === 'start' && this.name === 'title' ? '<span class="bh">' + (hint || '') + '</span>' : '') + '</button>';
    }
    _cost(id, lv) { return PG.Hardware.cost(id, lv); }
    _effect(id, lv) {
      const u = byId(PG.HW, id), value = PG.Hardware.effect(id, lv);
      return u.unit === '%' ? (Math.round(value * 10000) / 100) + '%' : value + u.unit;
    }
    _lv(id) { return (this.save && this.save.hw && this.save.hw[id]) || 0; }
    _open(u) { return !this.save || PG.Hardware.state(this.save, u.id).open; }
    _canBuy() { return this.save ? PG.HW.filter(u => PG.Hardware.state(this.save, u.id).ok).length : 0; }
    _shopHint() { return ''; }

    _title(d) {
      const run = PG.RunSave && PG.RunSave.peek();
      const runPlace = run ? PG.place(run.wave - 1, run.diff, run.mainWaves).text : '';
      const runHead = run ? (runPlace.startsWith('무한') ? runPlace : diffName(run.diff, run.wave - 1, run.mainWaves) + ' · ' + runPlace) : '';
      const s = this.save || {}, off = Math.floor(s.offlineChips || 0), best = typeof s.best === 'number' ? s.best : 0;
      return el('<div class="scr s-title"><div class="rack' + (run ? ' has-continue' : '') + '">' +
        '<div class="ru ru-logo">' + LOGO + '</div>' +
        (run ? this._btn('continueRun', '이어하기', runHead + ' · ' + num(run.gold) + ' 골드', 'big pri', true) : '') +
        '<div class="start-row">' + this._btn('start', '새 게임', '', run ? '' : 'big pri', !run) + (s.hw && s.hw.startWeapon > 0 ? this._startButton() : '') + '</div>' +
        '<div class="ru ru-load is-hidden" aria-hidden="true" role="status"><span class="ld-t">전투 준비 중</span><b class="num ld-n">0%</b><div class="bar ldbar"><i class="fl"></i></div></div>' +
        '<div class="title-actions">' + this._btn('upgrades', '증설', this._shopHint(), this._canBuy() ? 'big gold' : 'big') +
        this._btn('recipes', '무기 조합', '', 'sm') + (PG.Slots ? this._btn('slots', '불러오기', '', 'sm') : '') + '</div>' +
        '<div class="ru ru-gold"><span class="gi">' + I.chip + '</span><span class="lab">보유 데이터 칩</span><b class="num">' + num(s.chips) + '</b>' +
        (best > 0 ? '<span class="lab rec">최고 ' + PG.place(best - 1, 'easy').text + (s.score > 0 ? ' · 점수 <b class="num">' + num(s.score) + '</b>' : '') + '</span>' : '') + '</div>' +
        this._record() +
        (off > 0 ? '<div class="ru ru-off"><i></i><span>오프라인 채굴 · 데이터 칩 + <b class="num">' + num(off) + '</b></span></div>' : '') +
        '</div></div>');
    }

    _record() {
      const s = this.save, title = s && PG.endlessTitle && PG.endlessTitle(s.endlessBest);
      return (title ? '<p class="record-title">' + title + '</p>' : '') +
        (PG.Save.temporary ? '<p class="save-warning" role="alert">임시 플레이 · 새로고침하거나 창을 닫으면 기록 삭제</p>' : '') +
        (s && s.backupFailed ? '<p class="save-warning" role="alert">기록 이전 또는 저장 실패 · 새로고침 후 다시 시도</p>' : '');
    }

    nextLoad(s) {
      this.loadEl.hidden = true;
      const b = this.cur && this.cur.querySelector('[data-act=betweenSkip]'); if (!b) return;
      b.disabled = !!s; b.classList.toggle('wait', !!s);
      b.querySelector('.bl').textContent = s ? '불러오는 중 ' + Math.floor(clamp01(s.k) * 100) + '%' : '다음';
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
      const h = b.querySelector('.bh'), t = o.ready ? '' : o.queued ? '로딩 후 시작' : '그림 받는 중 ' + pc(o.first); if (h.textContent !== t) h.textContent = t;
      if (done) return;
      row.querySelector('.ld-t').textContent = s.trouble ? cut : o.ready ? '추가 로딩 중 · 시작 가능' : '전투 준비 중'; row.querySelector('.ld-n').textContent = o.ready ? pc(s) : mb(s);
      row.querySelector('.fl').style.transform = SX[Math.round(clamp01(s.k) * BAR_N)];
    }

    _pause(d) {
      return el('<div class="scr s-pause"><div class="rack slim"><h1>일시정지</h1>' +
        this._btn('resume', '계속하기', '', 'pri', true) + this._btn('restart', '재시작', '') +
        this._btn('quit', '그만두기', PG.Save.temporary ? '이 창에서만 사용' : '') +
        this._btn('settings', '설정') +
        '<div class="pause-more">' + this._btn('recipes', '무기 조합') + (PG.Slots ? this._btn('slots', '저장') : '') + '</div>' +
        '<ul class="oc-help">' + PG.OVERCLOCKS.map(o => '<li data-oc="' + o.id + '">' + I[o.id] + '<b>' + (d.sim && d.sim.ocAuto && d.sim.ocAuto(o.id) ? '자동 ' : '') + o.name + '</b><span>' + (d.sim && d.sim.ocText ? d.sim.ocText(o.id) : o.desc) + '</span></li>').join('') + '<li data-oc="vaccine"><img alt="" ' + this._art('vaccine_patch') + '><b>백신</b></li></ul></div></div>');
    }

    _settings() {
      if (this.name === 'fight') { this._on('pause'); if (this.name !== 'pause') return; }
      PG.Settings.open();
    }
    _diffs() {
      const s = this.save || {}, open = (s.diff && Array.isArray(s.diff.open)) ? s.diff.open : ['easy'], cur = (s.diff && s.diff.last) || 'easy';
      const ids = (PG.DIFFS ? Object.keys(PG.DIFFS) : ['easy', 'normal', 'hard', 'extreme']).concat('endless');
      const eb = Number(s.endlessBest) || 0, ef = s.endlessFrom && PG.DIFFS && PG.DIFFS[s.endlessFrom] ? PG.DIFFS[s.endlessFrom].name : '';
      const record = eb && PG.place(eb - 1, s.endlessFrom || 'endless', ef && eb <= PG.MAIN_WAVES ? 15 : PG.MAIN_WAVES);
      const cards = ids.map((id, index) => {
        const locked = !open.includes(id), name = diffName(id), pressed = !locked && id === cur;
        const meta = locked ? '<span class="diff-lock">' + I.lock + '<span>' + (DIFF_UNLOCK[id] || '') + '</span></span>'
          : id === 'endless' && eb ? '<span class="diff-meta">최고 ' + record.text + (ef ? ' · ' + ef : '') + '</span>' : '';
        return '<button type="button" class="plate sw-b diff-opt' + (locked ? ' locked' : '') + '" data-act="pickDiff" data-id="' + id + '" aria-pressed="' + pressed + '"' + (locked ? ' disabled' : '') + '><span class="diff-rank" aria-hidden="true">' + (id === 'endless' ? '∞' : svg(32, '<path fill="currentColor" fill-rule="evenodd" d="M3 14a13 13 0 1 1 26 0v6l-5 3v6h-4v-4h-2v4h-4v-4h-2v4H8v-6l-5-3zm4 1a4 4 0 1 0 8 0 4 4 0 1 0-8 0m10 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0M16 19l-2 4h4z"/>').repeat(index + 1)) + '</span><strong>' + (id === 'endless' ? '도전 · ' : '') + name + '</strong>' + meta + '</button>';
      }).join('');
      const box = this.dialog = el('<dialog class="settings start-weapons diff-picker" aria-label="난이도"><header><h1>난이도</h1>' + this._btn('close', '닫기', '', 'sm') + '</header><div class="diff-grid">' + cards + '</div><footer>' + this._btn('startSelected', '시작', '', 'big pri') + '</footer></dialog>');
      const list = Array.from(box.querySelectorAll('.diff-opt:not(:disabled)'));
      box.addEventListener('keydown', e => {
        if (!list.length) return;
        const i = list.indexOf(D.activeElement);
        const step = PG.Settings.matches('right', e.code) || e.code === 'ArrowDown' ? 1 : PG.Settings.matches('left', e.code) || e.code === 'ArrowUp' ? -1 : 0;
        if (step) { e.preventDefault(); list[i < 0 ? 0 : (i + step + list.length) % list.length].focus(); }
        else if (PG.Settings.matches('select', e.code) && i >= 0 && !e.repeat) { e.preventDefault(); list[i].click(); }
      });
      this.root.appendChild(box); box.onclose = () => { if (this.dialog === box) this.dialog = null; box.remove(); }; box.showModal();
      (box.querySelector('.diff-opt[aria-pressed=true]:not(:disabled)') || list[0] || box.querySelector('[data-act=close]')).focus();
    }
    _startButton() {
      const w = PG.weapon(this.save.startWeapon);
      return '<button type="button" class="plate btn start-weapon" data-act="startWeapons" aria-label="시작 무기 ' + w.name + '"><img alt="" draggable="false" ' + this._art(w.id) + '><span>' + w.name + '</span></button>';
    }
    _startWeapons() {
      const box = this.dialog = el('<dialog class="settings start-weapons" aria-label="시작 무기"><header><h1>시작 무기</h1>' + this._btn('close', '닫기', '', 'sm') + '</header><div class="sw-grid">' +
        PG.WEAPONS.filter(w => w.kind === 'wpn').map(w => '<button type="button" class="plate sw-b" data-act="startWeapon" data-id="' + w.id + '" aria-pressed="' + (w.id === this.save.startWeapon) + '"><img alt="" draggable="false" ' + this._art(w.id) + '><span>' + w.name + '</span></button>').join('') + '</div></dialog>');
      const list = Array.from(box.querySelectorAll('.sw-b'));
      box.addEventListener('keydown', e => {
        const i = list.indexOf(D.activeElement), cols = list.filter(b => b.offsetTop === list[0].offsetTop).length;
        const step = PG.Settings.matches('right', e.code) ? 1 : PG.Settings.matches('left', e.code) ? -1 : e.code === 'ArrowDown' ? cols : e.code === 'ArrowUp' ? -cols : 0;
        if (step) { e.preventDefault(); list[i < 0 ? 0 : (i + step + list.length) % list.length].focus(); }
        else if (PG.Settings.matches('select', e.code) && i >= 0 && !e.repeat) { e.preventDefault(); list[i].click(); }
      });
      this.root.appendChild(box); box.onclose = () => { if (this.dialog === box) this.dialog = null; box.remove(); }; box.showModal();
      box.querySelector('[aria-pressed=true]').focus();
    }
    _slotsScreen() {
      const done = () => { this._slotsOpen = false; };
      this._slotsOpen = true;
      PG.Slots.open(this.root, { mode: this.name, save: this.save, sim: this.name === 'pause' ? this.sim : null, claim: o => this._on('claimRun', o), release: () => this._on('releaseRun'), onLoad: o => { done(); this._on('slotsLoaded', o); }, onClose: done });
    }
    refreshKeys() {
      this.root.querySelectorAll('.oc[data-oc] kbd').forEach((n, i) => { n.textContent = PG.Settings.text(PG.Settings.key(i === 3 ? 'cooling' : 'slot' + (i + 1))); });
      const label = action => PG.Settings.text(PG.Settings.key(action));
      this.e.vaccine.querySelector('kbd').textContent = label('vaccine');
      for (const action of ['speed', 'pause']) {
        const b = this.ctl.querySelector('[data-act=' + action + ']');
        let hint = b.querySelector('small');
        if (!hint) hint = b.appendChild(D.createElement('small'));
        hint.textContent = label(action);
      }
      if (this.cur) {
        for (const [act, action] of [['resume', 'pause'], ['restart', 'restart']]) {
          const b = this.cur.querySelector('[data-act=' + act + ']');
          if (!b) continue;
          let hint = b.querySelector('kbd');
          if (!hint) hint = b.appendChild(D.createElement('kbd'));
          hint.textContent = label(action);
        }
        this.cur.querySelectorAll('.card kbd').forEach((n, i) => { n.textContent = PG.Settings.text(PG.Settings.key('slot' + (i + 1))); });
        const nav = this.cur.querySelector('.card-keys');
        if (nav) nav.textContent = [label('left'), label('right'), label('select')].join(' · ');
        const next = this.cur.querySelector('.ch-b.go kbd'); if (next) next.textContent = PG.Settings.text(PG.Settings.key('slot1'));
        const stop = this.cur.querySelector('.ch-b.stop kbd'); if (stop) stop.textContent = PG.Settings.text(PG.Settings.key('slot2'));
      }
    }

    _autoMain() {
      const a = this.sim && this.sim.autoMain || { on: true, reserve: 0 };
      const box = this.dialog = el('<dialog class="settings plate auto-main" aria-label="주포 자동 구매"><header><h1>주포 자동 구매</h1>' + this._btn('close', '닫기', '', 'sm') + '</header><p>자동 구매</p><div>' + [['on', '켜기'], ['off', '끄기']].map(([id, label]) => '<button class="plate btn sm" data-act="autoSet" data-id="' + id + '" aria-pressed="' + (a.on === (id === 'on')) + '">' + '<span>' + label + '</span></button>').join('') + '</div><p>남길 골드</p><div>' + [0, 100, 300, 500].map(n => '<button class="plate btn sm" data-act="autoSet" data-id="' + n + '" aria-pressed="' + (a.reserve === n) + '">' + '<span>' + n + '</span></button>').join('') + '</div></dialog>');
      this.root.appendChild(box); box.onclose = () => { this.dialog = null; box.remove(); }; box.showModal();
    }

    _recipes() {
      const sim = this.name === 'pause' ? this.sim : null;
      const part = n => {
        const lv = sim ? this._ownLv(sim, n.id) : 0, name = PG.card(n.id).name, st = !sim ? '' : lv >= n.lv ? ' owned' : lv ? ' low' : ' miss';
        return '<span class="recipe-part' + st + '"><img alt="" ' + this._art(n.id) + '><span>' + name + '</span><b class="num">' + (sim ? lv + '/' + n.lv : n.lv) + '단</b></span>';
      };
      const mixes = this._table(sim).map(r => ({ r, done: !!(sim && sim.arm(r.id)), n: r.need.filter(n => sim && this._ownLv(sim, n.id) >= n.lv).length + r.need.filter(n => sim && this._ownLv(sim, n.id)).length / 10 }))
        .sort((x, y) => y.r.ready - x.r.ready || y.done - x.done || y.n - x.n);
      const rows = kind => mixes.filter(m => m.r.kind === kind).map(({ r, done }) =>
        '<li class="' + (r.ready ? 'ready' : done ? 'done' : '') + '"><div>' + r.need.map(part).join('<i class="plus" aria-hidden="true">+</i>') + '</div><div class="recipe-out"><b class="recipe-result"><i aria-hidden="true">→</i> <img alt="" ' + this._art(r.id) + '>' + PG.weapon(r.id).name + '</b>' +
        (r.ready ? '<button type="button" class="plate btn sm gold" data-act="evolve" data-kind="' + kind + '" data-id="' + r.id + '"' + (sim.state === 'chest' ? ' disabled' : '') + '><span class="bl">' + KIND[kind][0] + '</span></button>' : done ? '<em>보유</em>' : '') + '</div></li>').join('');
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
      const box = this.dialog = el('<dialog class="settings recipes" aria-label="무기 조합"><header><h1>무기 조합</h1>' + this._btn('close', '닫기', '', 'sm') + '</header>' + ['evolve', 'fuse'].map(k => '<section class="recipe-group"><h2>' + kindChip(k) + '</h2><ul class="recipe-list">' + rows(k) + '</ul></section>').join('') + '<section class="recipe-synergy"><b>같은 계열</b>' + families + '</section>' + '</dialog>');
      this.root.appendChild(box);
      box.onclose = () => { if (this.dialog === box) this.dialog = null; box.remove(); };
      box.showModal();
    }

    _end(wave) { return (Math.floor(wave / PG.STAGE_LEN) + 1) * PG.STAGE_LEN; }
    _gradeRows(report, diff, main) {
      const waves = report && report.waves || [];
      if (!waves.length) return '<li>기록 없음</li>';
      return waves.map(w => {
        const p = PG.place(w.wave - 1, diff, main);
        const name = p.name === '무한' ? p.text : '웨이브 ' + p.wave;
        return '<li><div><b>' + name + ' · ' + w.grade + '</b><span>' +
          PG.damageText(w, true) + (w.chips ? ' · 칩 +' + num(w.chips) : '') + '</span></div></li>';
      }).join('');
    }
    _chipSummary(sim) {
      const earned = Math.floor(sim ? sim.chips || 0 : 0);
      const held = Math.floor(this.save ? this.save.chips || 0 : 0);
      const hasTrack = !!(sim && typeof sim.runStartChips === 'number' && isFinite(sim.runStartChips) && typeof sim.runSpentChips === 'number' && isFinite(sim.runSpentChips));
      const start = hasTrack ? Math.floor(sim.runStartChips) : null;
      const spent = hasTrack ? Math.floor(sim.runSpentChips) : null;
      const credited = hasTrack && this.save && this.save.ledger && Object.hasOwn(this.save.ledger, sim.runId) ? Math.floor(this.save.ledger[sim.runId]) : earned;
      const delta = hasTrack ? held - (start + credited - spent) : 0;
      const item = (k, label, val) => '<span class="chip-stat" data-chip="' + k + '"><span class="lab">' + label + '</span><b class="num">' + val + '</b></span>';
      const parts = [];
      if (hasTrack) parts.push(item('start', '시작 칩', num(start)));
      parts.push(item('earned', '받은 칩', num(earned)));
      if (hasTrack) parts.push(item('spent', '쓴 칩', num(spent)));
      if (hasTrack && delta !== 0) parts.push(item('delta', '변동', (delta > 0 ? '+' : '−') + num(Math.abs(delta))));
      parts.push(item('held', '가진 칩', num(held)));
      return { start, earned, spent, delta, held, hasTrack, html: '<div class="chip-summary">' + I.chip + parts.join('') + '</div>' };
    }
    _choiceRows(sim, report) {
      const c = sim.choice, waves = report && report.waves || [];
      if (!waves.length) return '<li>기록 없음</li>';
      const rows = [];
      let sum = 0;
      const prev = typeof sim._stageStartChips === 'number' && sim._stageStartChips > 0 ? Math.floor(sim._stageStartChips) : 0;
      if (prev > 0) {
        sum += prev;
        rows.push('<li class="choice-bonus" data-row="prev"><div><b>앞 스테이지</b><span>칩 +' + num(prev) + '</span></div></li>');
      }
      for (const w of waves) {
        const p = PG.place(w.wave - 1, sim.diff, sim.mainWaves);
        const name = p.name === '무한' ? p.text : '웨이브 ' + p.wave;
        sum += w.chips || 0;
        rows.push('<li data-row="wave"><div><b>' + name + ' · ' + w.grade + '</b><span>' +
          PG.damageText(w, true) + (w.chips ? ' · 칩 +' + num(w.chips) : '') + '</span></div></li>');
      }
      const rec = typeof sim._stageRecordChips === 'number' && sim._stageRecordChips > 0 ? Math.floor(sim._stageRecordChips) : 0;
      if (rec > 0) {
        sum += rec;
        rows.push('<li class="choice-bonus" data-row="record"><div><b>무한 기록</b><span>칩 +' + num(rec) + '</span></div></li>');
      }
      const chips = report && report.chips;
      const endless = sim.diff === 'endless' || (c && c.from - 1 > sim.mainWaves);
      if (chips && chips.clear > 0) {
        sum += chips.clear;
        rows.push('<li class="choice-bonus" data-row="clear"><div><b>' + (endless ? '무한 첫 격파' : '돌파 보너스') + '</b><span>칩 +' + num(chips.clear) + '</span></div></li>');
      }
      if (chips && chips.firstClear > 0) {
        sum += chips.firstClear;
        rows.push('<li class="choice-bonus" data-row="firstClear"><div><b>첫 돌파</b><span>칩 +' + num(chips.firstClear) + '</span></div></li>');
      }
      if (chips && chips.firstS > 0) {
        sum += chips.firstS;
        rows.push('<li class="choice-bonus" data-row="firstS"><div><b>첫 S 보너스</b><span>칩 +' + num(chips.firstS) + '</span></div></li>');
      }
      const total = Math.floor(c ? c.chips : sim.chips);
      if (sim._stageStartChips == null && total > sum) {
        rows.push('<li class="choice-bonus" data-row="other"><div><b>앞 스테이지</b><span>칩 +' + num(total - sum) + '</span></div></li>');
      }
      return rows.join('');
    }
    _choice(d) {
      const c = d.sim.choice, skin = c.skin && PG.coreSkin(c.skin.level);
      const r = typeof d.sim.gradeReport === 'function' ? d.sim.gradeReport() : null;
      const rows = this._choiceRows(d.sim, r);
      const fork = c && c.from === d.sim.mainWaves + 1 && d.sim.diff !== 'endless';
      const actions = fork
        ? '<div class="ch-fork"><button type="button" class="plate ch-b go" data-act="advance" data-focus><kbd>1</kbd><strong>무한 이어 가기</strong></button>' +
          '<button type="button" class="plate ch-b stop" data-act="retreat"><kbd>2</kbd><strong>끝내기</strong></button></div>'
        : '<button type="button" class="plate ch-b go" data-act="advance" data-focus><kbd>1</kbd><strong>다음</strong></button>';
      return el('<div class="scr s-choice"><div class="rack"><h1>' + PG.place(c.from - 2, d.sim.diff, d.sim.mainWaves).text + ' 돌파</h1>' +
        '<div class="choice-grade" data-grade="' + (r ? r.grade : '') + '"><b class="grade-stamp">' + (r ? r.grade : '—') + '</b></div><ul class="choice-scores">' + rows + '</ul>' +
        '<div class="ch-g">' + this._chipSummary(d.sim).html + (skin ? '<span class="ch-skin"><i class="skin-color" style="background:' + skin.color + '"></i> 새 코어 색</span>' : '') + '</div>' +
        actions + '</div></div>');
    }

    _cards(d) {
      this._cardAt = performance.now(); this._guard = 350; this._picked = false; this._cardSim = d.sim;
      const row = d.sim && d.sim.shop && d.sim.shop().find(r => r.id === 'reroll');
      const none = row && row.why === 'none';
      const extras = (d.sim && d.sim.shop ? d.sim.shop() : []).filter(r => ['ward', 'max_hp'].includes(r.id) && r.why !== 'cards').map(r => '<button class="plate trade" data-act="trade" data-id="' + r.id + '"' + (r.ok ? '' : ' disabled') + '><strong>' + (r.id === 'ward' ? '<span class="ward-when">다음 웨이브 </span>보호막 15%' : '최대 체력 +10%') + '<span class="extra-cost"><i> · </i>' + num(r.cost) + ' 골드</span></strong></button>').join('');
      const reroll = row && (row.ok || none || row.why === 'gold') ? '<div class="reroll"><span>' + num(d.sim.gold) + ' 골드</span><button class="plate trade" data-act="trade" data-id="reroll"' + (row.ok ? '' : ' disabled') + '><strong>' + (none ? '바꿀 카드 없음' : row.name + ' · ' + num(row.cost) + ' 골드') + '</strong></button>' + extras + '</div>' : '';
      const offer = d.offer || [], w = d.sim ? d.sim.wave : -1;
      const picks = d.sim ? d.sim.picks : 0, extended = d.sim && typeof d.sim.dropRate === 'function';
      const level = extended ? picks : Math.min(picks, PG.POWER.length - 1), pn = extended ? level + 1 : Math.min(level + 1, PG.POWER.length - 1), pw = PG.POWER[pn];
      const pow = '<p class="pow"><b>화력 ' + level + (pn === level ? '단계 (최대)' : ' → ' + pn + '단계') + '</b>' + (pw ? ' 공격력 +' + Math.round((pw.dmg - 1) * 100) + '%' : '') + '</p>';
      const rates = d.sim && typeof d.sim.dropRate === 'function' ? d.sim.dropRate() : null;
      const rateLine = rates ? '<div class="drop-rates" data-tip="rates" aria-label="무작위 카드의 등급 확률">' + [['common', '일반'], ['rare', '희귀'], ['epic', '영웅'], ['legend', '전설']].map(([id, name]) => '<span data-grade="' + id + '">' + name + ' ' + (Math.round(rates[id] * 10) / 10) + '%</span>').join('') + '</div>' : '';
      const html = offer.map((id, i) => {
        const c = this._face(id, d.sim), def = PG.card(id);
        const combos = this._pairs(id, d.sim);
        if (i) this._later(() => { if (this.name === 'cards') this._sfx('cardShow'); }, 60 + i * 90); // 첫 장 소리는 'cards' 사건 때 난다
        return this._cardHtml({ act: 'pick', key: id, id, i, c, tier: def.tier, top: badge(def) + '<span>' + c.top + '</span>', combos, weak: def.weak });
      }).join('');
      return el('<div class="scr s-cards"><div class="c-h"><h1>' + (offer.every(id => PG.weapon(id)) ? '무기 선택' : offer.some(id => PG.weapon(id)) ? '무기 · 패치 선택' : '패치 선택') + '<kbd class="card-keys"></kbd></h1>' + pow + rateLine + this._foes(w + 1) + '</div><div class="deck">' + html + '</div>' + reroll + '</div>');
    }

    _cardHtml(o) {
      const c = o.c;
      return '<button type="button" class="card k-' + c.kind + (o.cls || '') + '" data-grade="' + o.tier + '" data-act="' + o.act + '" data-id="' + o.key + '"' + (PG.card(o.id) ? ' data-tip="card:' + o.id + '"' : '') + ' style="--i:' + o.i + '" aria-label="' + o.top.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').trim() + ' ' + c.name + '. ' + (c.detail || c.desc) + '. ' + c.stat + (o.weak ? '. 약점 ' + o.weak : '') + '"><span class="tilt"><span class="flip">' +
        '<span class="face front"><span class="pcb"><span class="c-top">' + o.top + '<kbd>' + (o.i + 1) + '</kbd></span>' +
        '<span class="c-ic">' + (o.pic || '<img alt="" draggable="false" ' + this._art(o.id) + '>') + '</span>' +
        '<strong>' + c.name + '</strong><span class="c-d">' + c.desc + '</span><span class="c-combos">' + o.combos + '</span><span class="c-s">' + c.line + '</span></span><i class="pins"></i><i class="fx"></i></span>' +
        '<span class="face back"><span class="pcb"></span><i class="pins"></i></span></span></span></button>';
    }
    _table(sim) { return PG.Evolve ? PG.Evolve.table(sim) : []; }
    _ownLv(sim, id) {
      const t = sim.arm(id); if (t) return this._armLv(t);
      const c = byId(sim.cats || [], id); return c ? c.lv : 0;
    }
    _armLv(t) { return t.def.kind === 'wpn' ? t.lv : (t.up || 0) + 1; }
    _pairs(id, sim) { // 이 무기나 촉매가 들어가는 조합. 짝을 가진 것부터
      return this._table(sim).filter(r => r.need.some(n => n.id === id)).map(r => { const other = r.need.find(n => n.id !== id).id; return { r, other, own: !!(sim && this._ownLv(sim, other)) }; })
        .sort((x, y) => y.own - x.own).slice(0, 3).map(({ r, other, own }) =>
          '<span class="c-combo' + (own ? ' ready' : '') + '"><img alt="" ' + this._art(other) + '><span><span class="c-partner-name">' + gwa(PG.card(other).name) + ' </span>→ ' + PG.weapon(r.id).name + '</span></span>').join('');
    }
    _cells(kind, sim) { // 무기나 촉매 칸 한 줄. 빈칸도 보인다
      const own = kind === 'arm' ? (sim.arms || []).map(t => ({ id: t.id, lv: this._armLv(t), def: t.def })) : (sim.cats || []).map(c => ({ id: c.id, lv: c.lv, def: PG.card(c.id) }));
      const max = Math.max(own.length, sim.slots ? sim.slots()[kind].max : 0);
      return own.map(o => '<span class="cell" data-grade="' + o.def.tier + '" data-id="' + o.id + '" data-tip="card:' + o.id + '" role="img" aria-label="' + o.def.name + ' ' + o.lv + '단계"><img alt="" draggable="false" ' + this._art(o.id) + '><b class="num">' + o.lv + '</b></span>').join('') +
        ('<span class="cell empty" role="img" aria-label="빈 ' + KIND[kind][0] + ' 칸"></span>').repeat(max - own.length);
    }
    _chest(d) {
      const sim = d.sim, offer = this._offer = sim.offer || [];
      this._cardAt = performance.now(); this._guard = 600; this._picked = false; this._cardSim = sim; this._swapFor = -1;
      const row = sim.shop().find(r => r.id === 'reroll'), rates = typeof sim.dropRate === 'function' ? sim.dropRate() : null;
      const cards = offer.map((o, i) => {
        if (i) this._later(() => { if (this.name === 'chest') this._sfx('cardShow'); }, 60 + i * 90);
        const mix = o.kind === 'evolve' || o.kind === 'fuse', def = PG.card(o.id), full = this._full(sim, o);
        const c = o.kind === 'item' ? this._itemFace(o.id) : this._face(o.id, sim);
        if (o.kind === 'arm') c.top = o.lv + '단계';
        else if (o.kind === 'cat') { c.top = o.lv + '단계'; c.kind = 'cat'; }
        else if (o.kind === 'limit') { c.top = ''; c.desc = c.detail = '무기 피해 증가'; c.line = c.stat = '피해 +8%'; }
        else if (mix) { c.top = ''; c.line = def.briefStat || def.stat; c.desc = def.brief || def.desc; }
        else c.top = '';
        const need = mix && this._table(sim).find(r => r.kind === o.kind && r.id === o.id);
        const combos = need ? '<span class="c-combo ready from">' + need.need.map(n => '<img alt="' + PG.card(n.id).name + '" ' + this._art(n.id) + '>').join('<i>+</i>') + '</span>' : o.kind === 'arm' || o.kind === 'cat' ? this._pairs(o.id, sim) : '';
        return this._cardHtml({ act: 'chestPick', key: i, id: o.id, i, c, cls: mix ? ' mix' : '', tier: def ? def.tier : 'common', pic: def ? '' : o.id === 'vaccine' ? '<img alt="" ' + this._art('vaccine_patch') + '>' : itemPic(o.id),
          top: kindChip(o.kind) + (def && !mix ? badge(def) : '') + '<span>' + c.top + '</span>' + (full ? '<span class="full">교체</span>' : ''), combos, weak: def && def.weak });
      }).join('');
      const total = sim.boxAt + sim.drops.left;
      const node = el('<div class="scr s-chest"><div class="c-h"><h1>상자 ' + sim.boxAt + '/' + total +
        '<span class="n" aria-hidden="true">' + '<i></i>'.repeat(sim.drops.left + 1) + '</span><kbd class="card-keys"></kbd></h1>' +
        (rates ? '<div class="drop-rates" data-tip="rates" aria-label="무작위 카드의 등급 확률">' + [['common', '일반'], ['rare', '희귀'], ['epic', '영웅'], ['legend', '전설']].map(([id, name]) => '<span data-grade="' + id + '">' + name + ' ' + (Math.round(rates[id] * 10) / 10) + '%</span>').join('') + '</div>' : '') +
        '<div class="own">' + ['arm', 'cat'].map(k => '<div class="cells" data-kind="' + k + '"><span class="lab">' + KIND[k][0] + '</span>' + this._cells(k, sim) + '</div>').join('') + '</div></div>' +
        '<div class="deck">' + cards + '</div><div class="swap" hidden></div>' +
        '<div class="reroll"><span>' + num(sim.gold) + ' 골드</span>' + (row ? '<button type="button" class="plate trade" data-act="trade" data-id="reroll"' + (row.ok ? '' : ' disabled') + '><strong>' + (row.why === 'none' ? '바꿀 후보 없음' : row.name + ' · ' + (row.cost ? num(row.cost) + ' 골드' : '무료')) + '</strong></button>' : '') +
        '<button type="button" class="plate trade skip" data-act="chestSkip"><strong>넘기기</strong></button></div></div>');
      this.swapEl = node.querySelector('.swap');
      return node;
    }
    _itemFace(id) { const d = PG.Drops && PG.Drops.ITEMS && PG.Drops.ITEMS[id] || { name: KIND.item[0], desc: '' }; return { kind: 'item', name: d.name, desc: d.desc, detail: d.desc, stat: '', line: id === 'vaccine' ? '보유 +1' : '바로 사용', top: '' }; }
    _full(sim, o) {
      if (o.kind !== 'arm' && o.kind !== 'cat') return false;
      const s = sim.slots()[o.kind]; return s.n >= s.max && !this._ownLv(sim, o.id);
    }
    _swapOpen(i) { // 칸이 찼을 때 버릴 것 고르기. -1이면 닫고 후보로 돌아간다
      const o = this._offer[i], box = this.swapEl, was = this._swapFor; this._swapFor = i;
      this.cur.classList.toggle('swapping', !!o); box.hidden = !o; this._tip(null);
      if (!o) { const c = this.cur.querySelectorAll('.card')[was]; if (c) c.focus({ preventScroll: true }); return; }
      const sim = this._cardSim, own = o.kind === 'arm' ? sim.arms.map(t => ({ id: t.id, lv: this._armLv(t) })) : sim.cats;
      box.innerHTML = '<h2>버릴 ' + KIND[o.kind][0] + '</h2><div class="swap-l">' + own.map((t, n) => { const def = PG.card(t.id); return '<button type="button" class="plate swap-b" data-act="swap" data-id="' + t.id + '" data-grade="' + def.tier + '">' + (n < 3 ? '<kbd>' + PG.Settings.text(PG.Settings.key('slot' + (n + 1))) + '</kbd>' : '') + '<img alt="" ' + this._art(t.id) + '><strong>' + def.name + '</strong><span>' + t.lv + '단계</span></button>'; }).join('') +
        '</div><button type="button" class="plate btn sm" data-act="swapCancel"><span class="bl">취소</span></button>';
      box.querySelector('button').focus({ preventScroll: true });
    }
    _chestPick(i, b, swap) {
      if (!this._cardsReady()) return;
      const o = this._offer[i]; if (!o) return;
      if (swap === undefined && this._full(this._cardSim, o)) { this._swapOpen(i); return this._sfx('click'); }
      const cur = this.cur, cards = cur.querySelectorAll('.card'); b = b || cards[i];
      this._picked = true; cur.classList.remove('swapping'); this.swapEl.hidden = true;
      cur.classList.add('picked'); cards.forEach(c => { c.classList.add(c === b ? 'win' : 'lose'); c.firstElementChild.style.transform = ''; });
      this._an(b.querySelector('.fx'), 'flash', K.flash, 380);
      if (this._on('chestTake', { i, swap }) === true) return;
      this._picked = false; this._swapFor = -1; cur.classList.remove('picked'); cards.forEach(c => c.classList.remove('win', 'lose'));
      this._an(b, 'deny', K.deny, 340, 'linear'); this._sfx('deny');
    }
    _loot(html, label) { // 전투를 멈추지 않는 작은 표시. 석 줄까지
      const box = this.e.loot, n = el('<div class="loot" aria-label="' + label + '">' + html + '</div>');
      box.appendChild(n); while (box.children.length > 3) box.firstChild.remove();
      this._an(n, 'in', K.drop, 260); this._later(() => n.classList.add('out'), 2000); this._later(() => n.remove(), 2300);
    }
    _lootIcon(o) {
      const def = PG.card(o.id), name = def ? def.name : this._itemFace(o.id).name;
      return '<span class="cell" data-grade="' + (def ? def.tier : 'common') + '" title="' + name + '">' + (def ? '<img alt="' + name + '" ' + this._art(o.id) + '>' : o.id === 'vaccine' ? '<img alt="백신" ' + this._art('vaccine_patch') + '>' : itemPic(o.id, name)) + (o.lv > 1 ? '<b class="num">' + o.lv + '</b>' : '') + '</span>';
    }

    _art(id) { const w = PG.weapon(id); return w ? this._pic('icons_weapons', w.kind === 'awk' ? 'weapon_' + id.slice(4) : id) : /^vac_|^vaccine_patch$/.test(id) ? this._pic('icons_vaccine', id) : this._pic(PG.card(id) && PG.card(id).from ? 'icons_cards2' : 'icons_cards', id); }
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
      if (own && c.kind !== 'wpn') { if (own.up < 2) { const up = c.kind === 'awk' ? PG.ARM.awk.up : PG.ARM.evoUp; f.top = (own.up + 2) + '단계'; f.detail = f.desc = c.up[own.up]; f.line = f.stat = '피해 +' + Math.round((up[own.up + 1] / up[own.up] - 1) * 100) + '%'; } }
      else if (c.kind === 'evo') { f.top = '1단계'; f.stat = nm(c.from[0]) + ' + ' + eul(nm(c.from[1])) + ' 하나로. ' + c.stat;
        if (id === 'evo_aegis') { const a = PG.ARM.aegis; f.line = '최대 ' + a.absorbMax + '발 · 초당 +' + a.absorbRefill + ' · ' + Math.round(400 * a.chargeTime / a.chargeRate) / 100 + '초 충전'; }
      }
      else if (c.kind === 'wpn') {
        const evo = PG.WEAPONS.find(v => v.kind === 'evo' && v.from.includes(id) && sim && sim.arm && v.from.some(w => w !== id && sim.arm(w)));
        f.top = '무기 ' + (own ? own.lv + 1 : 1) + '단계';
        if (own && own.lv > 2) f.top = '무기 3단계';
        else if (own) { f.detail = f.desc = c.up[own.lv - 1]; f.line = '피해 +' + PG.armGain(id, own.lv) + '%'; f.stat = f.line; }
        else if (evo) { f.stat = c.stat + '. ' + gwa(nm(evo.from.find(w => w !== id))) + ' 합치면 ' + evo.name; }
      }
      return f;
    }
    _foes(n) { // 다음 웨이브에 나올 적(카드를 고를 근거)
      const diff = this._cardSim && this._cardSim.diff, main = this._cardSim && this._cardSim.mainWaves, next = PG.waveDef(diff, n, main), first = {}, name = t => PG.ENEMIES[t].name;
      if (!next) return '';
      // 본편과 보스 순환 한 바퀴까지만 첫 등장을 확인한다.
      for (let i = 0; i <= Math.min(n, PG.MAIN_WAVES + 34); i++) {
        PG.waveDef(diff, i, main).groups.forEach(g => { if (first[g.type] === undefined) first[g.type] = i; });
      }
      queueMicrotask(() => { const s = this.cur, e = s && s.querySelector('.c-next'); if (e) new ResizeObserver(() => { e.classList.remove('full'); e.classList.toggle('full', e.lastElementChild.getBoundingClientRect().right > s.getBoundingClientRect().right - 1); }).observe(s); }); // 한 줄에 다 들어가지 않으면 full(그리기 전에, 화면을 돌릴 때마다 다시 잰다)
      const now = Array.from(new Set(next.groups.map(g => g.type))).sort((a, b) => first[b] - first[a]);
      return '<div class="c-next"><span class="lab">' + PG.place(n, diff, main).text + ' · 다음 적</span>' + now.map(t => '<span class="foe' + (first[t] === n ? ' new' : '') + '"><img alt="" draggable="false" ' + this._pic(PG.ENEMIES[t].sheet || t, 'move') + '>' + name(t) + (first[t] === n ? '<em>처음</em>' : '') + '</span>').join('') + '</div>';
    }
    _cardsReady() { return (this.name === 'cards' || this.name === 'chest') && !this._picked && performance.now() - this._cardAt >= (this._guard || 350); }
    _pick(id, b) {
      if (!this._cardsReady()) return;
      this._picked = true; const cur = this.cur;
      cur.classList.add('picked');
      cur.querySelectorAll('.card').forEach(c => { c.classList.add(c === b ? 'win' : 'lose'); c.firstElementChild.style.transform = ''; });
      if (b) this._an(b.querySelector('.fx'), 'flash', K.flash, 380);
      this._on('pick', id);
    }

    _result(d) {
      const w = Math.max(1, d.wave || 1), place = PG.place(w - 1, d.diff, d.mainWaves), passed = !d.won && d.clears > 0; // passed: 앞 스테이지를 깨고 다음 스테이지에서 졌다
      const row = (k, v, f, after) => '<div class="rs"><dt>' + k + '</dt><i></i><dd><b class="num" data-to="' + v + '" data-f="' + (f || 'n') + '">0</b>' + (after ? '<span class="num sl">' + after + '</span>' : '') + '</dd></div>';
      const buy = this._canBuy() > 0, first = d.won && !d.saveFailed && this.save && this.save.wins === 1;
      const unlocked = d.unlocked && d.unlocked.length ? '<p class="diff-unlocked">' + d.unlocked.map(id => diffName(id)).join(' · ') + ' 해금</p>' : '';
      const head = '<span class="res-diff">' + diffName(d.diff, w - 1, d.mainWaves) + '</span><h1>' + (d.won ? '방어 성공' : '코어 정지') + '</h1>' + (first ? '<b class="first">첫 방어 성공</b>' : '') + unlocked +
        (passed ? '<p>스테이지 ' + Math.min(place.stage - 1, (d.mainWaves || PG.MAIN_WAVES) / PG.STAGE_LEN) + ' 돌파 · 승리로 기록</p>' : '') + (d.won ? '' : this._worst(d.hurtBy, d.lastHit, d.left));
      const lastStage = (d.mainWaves || PG.MAIN_WAVES) / PG.STAGE_LEN;
      const grades = d.gradeHistory || [], mainGrades = grades.filter(r => r.stage <= lastStage).map(r => '스테이지 ' + r.stage + ' ' + r.grade), endlessGrades = grades.filter(r => r.stage > lastStage);
      const counts = ['S', 'A', 'B', 'C'].map(g => [g, endlessGrades.filter(r => r.grade === g).length]).filter(r => r[1]).map(r => r[0] + ' ' + r[1]);
      const history = grades.length ? '<p class="grade-history">' + mainGrades.concat(counts.length ? ['무한 ' + counts.join(' · ')] : []).join(' · ') + '</p>' : '';
      const shop = this._btn('upgrades', '증설', this._shopHint(), buy ? 'big gold' : '', buy), again = this._btn('restart', '재시작', '', buy ? '' : 'big pri', !buy);
      const n = el('<div class="scr s-result ' + (d.won ? 'won' : 'lost') + '">' + (d.won ? '<div class="rays"></div><div class="r-h">' + head + history + '</div>' : '') + '<div class="res"><div class="r-l">' + (d.won ? '' : head + history) + '<dl>' +
        '<div class="rs"><dt>도달</dt><dd>' + place.text + '</dd></div>' + row('처치', d.kills || 0) + row('최대 연속 처치', d.maxCombo || 0) + row('생존 시간', d.time || 0, 't') + row('점수', d.score || 0, 'n', d.newScore ? '최고 기록' : '최고 ' + num(d.bestScore || 0)) + '</dl>' + this._used(d.cards) + '</div>' +
        '<div class="r-r"><div class="ru r-gold"><span class="lab">' + (d.saveFailed ? '데이터 칩 정산 실패' : '획득 데이터 칩') + '</span><div><span class="gi">' + I.chip + '</span><b class="num" data-to="' + Math.floor(d.saveFailed ? 0 : d.chips || 0) + '" data-f="n" data-last>0</b></div>' +
        '<span class="lab">보유 데이터 칩 <b class="num">' + num(this.save ? this.save.chips : 0) + '</b></span></div>' +
        this._record() + (buy ? shop + again : again + shop) + this._btn('start', '새 게임', '', '') + this._btn('home', '처음으로', '', '') + '</div></div></div>');
      if (d.won) n.firstChild.append(rays(), rays());
      return n;
    }
    _gradeReport(report, saveFailed, wave, diff, mainWaves) {
      const title = PG.place(wave - 1, diff, mainWaves).text + ' 등급';
      const rows = this._gradeRows(report, diff, mainWaves);
      const chips = report.chips;
      const box = this.dialog = el('<dialog class="settings grade-report" data-grade="' + report.grade + '" aria-label="' + title + '"><header><h1>' + title + '</h1>' + this._btn('close', '닫기', '', 'sm') + '</header>' +
        '<div class="grade-summary"><b class="grade-stamp">' + report.grade + '</b></div>' +
        '<ul>' + rows + '</ul>' + (saveFailed ? '<p>정산 실패</p>' : '') + (chips.firstClear ? '<p>첫 돌파 +' + num(chips.firstClear) + '</p>' : '') + (chips.firstS ? '<p class="first-s">첫 S 보너스 +' + num(chips.firstS) + '</p>' : '') + '</dialog>');
      this.root.appendChild(box);
      box.onclose = () => { if (this.dialog === box) this.dialog = null; box.remove(); };
      box.showModal();
    }
    _worst(by, last, left) { // 코어를 가장 많이 깎은 적과 마지막으로 때린 적, 쓸 수 있었는데 남긴 오버클럭
      let id = '', v = 0; last = PG.HURT_SRC[last] || last; // 핑·조각은 쏜 적으로
      for (const k in by || {}) if (PG.ENEMIES[k] && by[k] > v) { id = k; v = by[k]; }
      return Math.round(v) > 0 ? '<p class="worst">가장 큰 피해: ' + PG.ENEMIES[id].name + ' <b class="num">' + num(Math.round(v)) + '</b>' + (PG.ENEMIES[last] ? '<span class="last">마지막 공격: ' + PG.ENEMIES[last].name + '</span>' : '') + (left && left.length ? '<span class="last left">미사용 오버클럭 ' + left.length + '개<em>' + left.join(' · ') + '</em></span>' : '') + '</p>' : '';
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

    _upgrades(d) {
      const again = this.from === 'result', inRun = !!(d && d.inRun), sim = inRun ? (d.sim || this.sim) : null;
      const tabs = [['atk','공격'],['def','방어'],['util','특수'],['auto','자동화']];
      this._hwSelected = PG.HW.some(u => u.id === this._hwSelected) ? this._hwSelected : PG.HW[0].id;
      let headerRight, waveGrade = '', footer;
      if (inRun && sim) {
        const grade = sim.lastWaveGrade, place = PG.place(sim.wave, sim.diff, sim.mainWaves);
        waveGrade = grade ? '<div class="up-wave-grade" data-grade="' + grade.grade + '"><b class="grade-stamp">' + grade.grade + '</b><span>' + place.text + (grade.chips ? ' · 칩 +' + num(grade.chips) : '') + '</span></div>'
          : '<span class="up-place">' + place.text + '</span>';
        headerRight = '<div class="up-chips">' + this._chipSummary(sim).html + '</div>';
        footer = '<span class="up-gold" aria-label="보유 골드">' + I.gold + '<b class="num">' + num(Math.floor(sim.gold)) + '</b></span>' +
          '<button type="button" class="plate btn up-trade" data-act="betweenTrade" data-id="ward">' + I.firewall + '<span class="bl">보호막</span><span class="between-value">' + I.gold + '<b class="num">0</b></span></button>' +
          '<button type="button" class="plate btn up-trade" data-act="betweenTrade" data-id="max_hp">' + I.repair + '<span class="bl">최대 체력</span><span class="between-value">' + I.gold + '<b class="num">0</b></span></button>' +
          '<button type="button" class="plate btn up-box" data-act="openBox"' + (sim.boxes ? '' : ' hidden') + '>' + HW_ICONS.chest + '<span class="bl">상자 ' + sim.boxes + '</span></button>' +
          '<span class="up-next-row">' + this._btn('refund', '무료 환불', '', 'up-refund') + this._btn('betweenSkip', '다음', '', 'pri gold', true) + '</span>';
      } else {
        headerRight = '<div class="up-g"><span class="lab">보유 데이터 칩</span><span class="gi">' + I.chip + '</span><b class="num">0</b></div>';
        footer = this._btn('refund', '무료 환불', '', '') + this._btn('home', '처음으로', '', '') + (again ? this._btn('restart', '재시작', '', 'pri', true) : this._btn('start', '새 게임', '', 'pri', true));
      }
      return el('<div class="scr s-up' + (inRun ? ' in-run' : '') + '"><div class="up-h"><h1>하드웨어 증설</h1>' + waveGrade + headerRight + '</div>' +
        '<div class="hw-tree">' + tabs.map(([id,name]) => '<section class="hw-branch" data-branch="' + id + '"><header><b>' + name + '</b> <small class="hw-spent">' + I.chip + '<span></span></small></header>' + (id === 'auto' ? '<small class="hw-manual">수동 +' + Math.round((PG.OC_MANUAL - 1) * 100) + '%</small>' : '<small class="hw-manual">&nbsp;</small>') + '<div class="hw-nodes"><svg class="hw-lines" aria-hidden="true"></svg>' + PG.HW.filter(u => u.tab === id).map(u => '<button type="button" class="plate hw-node" data-act="hwSelect" data-id="' + u.id + '" aria-label="' + u.name + '"><span class="hw-icon">' + (HW_ICONS[u.id] || (HW_ART[u.id] ? '<img alt="" draggable="false" ' + this._art(HW_ART[u.id]) + '>' : I.cpu)) + '</span><small></small><i class="hw-state"></i></button>').join('') + '</div></section>').join('') + '</div>' +
        '<div class="hw-detail"><span class="hw-icon"></span><div class="hw-copy"><strong></strong><span class="hw-effect"></span><span class="hw-condition"></span></div><button type="button" class="hw-auto" data-act="hwAuto"></button><button type="button" class="plate buy" data-act="buy"><span class="pr"></span><small></small></button><i class="fx"></i></div>' +
        '<div class="up-f">' + footer + '</div></div>');
    }
    _upFill(first) {
      const g = this.save ? Math.floor(this.save.chips) : 0;
      if (this.inRun && this.sim) {
        const chipsBox = this.cur.querySelector('.up-chips');
        if (chipsBox) {
          const prevHeld = chipsBox.querySelector('[data-chip=held] b')?.textContent;
          chipsBox.innerHTML = this._chipSummary(this.sim).html;
          const nextHeld = chipsBox.querySelector('[data-chip=held] b');
          if (!first && nextHeld && prevHeld !== nextHeld.textContent) this._an(nextHeld, 'pop', K.pop, 320);
        }
        const goldEl = this.cur.querySelector('.up-gold b');
        if (goldEl) goldEl.textContent = num(Math.floor(this.sim.gold));
        const rows = this.sim.shop ? this.sim.shop() : [];
        for (const id of ['ward', 'max_hp']) {
          const row = rows.find(r => r.id === id), btn = this.cur.querySelector('[data-act=betweenTrade][data-id=' + id + ']');
          if (!btn || !row) continue;
          btn.disabled = !row.ok;
          btn.querySelector('.between-value b').textContent = num(row.cost);
        }
        const boxBtn = this.cur.querySelector('[data-act=openBox]');
        if (boxBtn) { boxBtn.hidden = !this.sim.boxes; boxBtn.querySelector('.bl').textContent = '상자 ' + this.sim.boxes; }
      } else {
        const gn = this.cur.querySelector('.up-g b');
        if (gn && gn.textContent !== num(g)) { gn.textContent = num(g); if (!first) this._an(gn, 'pop', K.pop, 320); }
      }
      this.cur.querySelectorAll('.hw-branch').forEach(branch => { branch.querySelector('.hw-spent span').textContent = num(PG.HW.filter(u => u.tab === branch.dataset.branch).reduce((n,u) => n + (this.save.spent[u.id] || 0), 0)); });
      for (const u of PG.HW) {
        const r = this.cur.querySelector('[data-act=hwSelect][data-id=' + u.id + ']'), lv = this._lv(u.id), st = PG.Hardware.state(this.save, u.id);
        r.dataset.st = st.max ? 'max' : !st.open ? 'shut' : st.ok ? 'ok' : 'poor'; r.setAttribute('aria-pressed', String(u.id === this._hwSelected)); r.setAttribute('aria-label', u.name + ' ' + lv + '단'); r.querySelector('small').textContent = Number.isFinite(u.max) ? lv + '/' + u.max : lv + '단';
        const active = u.tab === 'auto' && this.save.auto[u.id];
        r.dataset.on = String(!!active);
        r.dataset.bought = String(lv > 0);
        const path = r.parentNode.querySelector('path[data-id=' + u.id + ']');
        if (path) {
          path.classList.toggle('on', lv > 0);
          if (lv) path.parentNode.appendChild(path);
        }
        r.querySelector('.hw-state').innerHTML = st.max ? '✓' : !st.open ? I.lock : st.ok ? '+' : '−';
        if (u.tab === 'auto') r.setAttribute('aria-label', u.name + ' ' + lv + '단 ' + (active ? '켜짐' : '꺼짐'));
      }
      const u = byId(PG.HW, this._hwSelected), lv = this._lv(u.id), st = PG.Hardware.state(this.save, u.id), detail = this.cur.querySelector('.hw-detail'), b = detail.querySelector('.buy'), toggle = detail.querySelector('.hw-auto');
      const effects = PG.autoCriteria(u.id);
      detail.querySelector('.hw-icon').innerHTML = this.cur.querySelector('.hw-node[data-id=' + u.id + '] .hw-icon').innerHTML;
      detail.querySelector('strong').textContent = u.name; detail.querySelector('.hw-effect').textContent = effects ? (lv ? effects[Math.min(lv, 2) - 1] : '꺼짐') + (st.max ? '' : ' → ' + effects[Math.min(lv, 1)]) : this._effect(u.id, lv) + (st.max ? '' : ' → ' + this._effect(u.id, lv + 1));
      const needed = !st.max && /^(\d+)웨이브 필요$/.exec(st.why);
      const place = needed && PG.place(+needed[1] - 1, 'easy');
      detail.querySelector('.hw-condition').textContent = place ? '스테이지 ' + place.stage + (place.wave === place.of ? ' 돌파' : ' 웨이브 ' + place.wave + ' 도달') : st.max ? '최대 단계' : st.why || (!st.ok ? '칩 부족' : '');
      b.dataset.id = u.id; b.dataset.st = st.max ? 'max' : !st.open ? 'shut' : st.ok ? 'ok' : 'poor'; b.querySelector('.pr').textContent = st.max ? '최대' : num(st.cost) + ' 칩'; b.querySelector('small').textContent = '구매';
      toggle.hidden = u.tab !== 'auto'; toggle.dataset.id = u.id; toggle.disabled = !lv; toggle.textContent = this.save.auto[u.id] ? '켜짐' : '꺼짐'; toggle.setAttribute('aria-pressed', String(!!this.save.auto[u.id]));
    }
    _buy(id, b) {
      if (b.dataset.st !== 'ok') { this._an(b, 'deny', K.deny, 340, 'linear'); this._an(b.querySelector('small'), 'pop', K.pop, 340); this._sfx('deny'); return; }
      this._press(b);
      const ok = this._on('buy', id);
      if (this.name !== 'upgrades') return;
      if (ok === false) return this.saveError('저장 실패 · 증설 취소');
      this.root.querySelector('.save-error')?.remove();
      if (ok) this._an(this.cur.querySelector('.hw-detail > .fx'), 'flash', K.flash, 270);
      this._upFill();
    }

    hud(sim, info) {
      const now = performance.now(), dt = Math.min(.1, (now - this._t) / 1000); this._t = now;
      if (info) this._info(info, now);
      if (!sim || this.hudEl.hidden) return;
      if (sim !== this.sim) { this.sim = sim; this._reset(); }
      const c = this.c, e = this.e;
      const level = typeof sim.dropRate === 'function' ? sim.picks : Math.min(sim.picks, PG.POWER.length - 1);
      const bought = sim.bought ? sim.bought.main_up : 0;
      if (level !== c.level || bought !== c.mainUp || c.autoMain !== !!(sim.autoMain && sim.autoMain.on)) {
        c.level = level; c.mainUp = bought; c.autoMain = !!(sim.autoMain && sim.autoMain.on);
        e.level.textContent = '주포 Lv.' + (bought || 0) + ' · 자동 ' + (sim.autoMain && sim.autoMain.on ? '켜짐' : '꺼짐');
      }
      const g = Math.floor(sim.gold), full = sim.core.hp >= sim.core.maxHp;
      if (sim.shop && (sim.wave !== c.shopWave || g !== c.gold || full !== c.full || c.closed !== !!sim.outroT || c.state !== sim.state)) {
        c.shopWave = sim.wave; c.full = full; c.closed = !!sim.outroT; c.state = sim.state; this._shop(sim);
      }
      if (c.boxes !== sim.boxes) {
        c.boxes = sim.boxes;
        e.box.disabled = !sim.boxes;
        e.box.querySelector('b').textContent = '상자 ' + sim.boxes;
      }
      this._vaccine(sim);
      this.e.shop.hidden = this.name !== 'fight' || !!(sim.autoMain && sim.autoMain.on);
      if (g !== c.gold) {
        if (c.gold >= 0 && g > c.gold) { this._gain(g - c.gold, now); this._an(e.gold, 'pop', K.gain, 240); }
        c.gold = g; e.gold.textContent = num(g);
      }
      const df = sim.diff || 'easy';
      if (sim.wave !== c.wave || df !== c.diff) {
        c.wave = sim.wave; c.diff = df; c.bmode = -1; c.dead = false;
        const w = sim.waveDef(), place = PG.place(sim.wave, df, sim.mainWaves);
        const beyond = place.name === '무한';
        e.wd.textContent = diffName(df, sim.wave, sim.mainWaves);
        e.wn.textContent = beyond ? place.text : '스테이지 ' + place.stage;
        e.wnl.textContent = beyond ? '' : ' · 웨이브 ' + place.wave + '/' + place.of;
        e.wn.dataset.place = beyond ? '' : ' ' + place.name;
        e.wt.textContent = w && w.title !== place.text ? w.title : '';
      }
      if (sim.outroT > 0) c.dead = true;
      const boss = c.dead ? null : sim.boss, bm = c.dead ? 2 : boss ? 1 : 0; // 0 보통, 1 보스전, 2 보스를 부순 뒤
      if (bm !== c.bmode) {
        const was = c.bmode; c.bmode = bm; c.bphase = c.bp = c.rem = -1;
        e.wave.classList.toggle('boss', bm > 0); e.wave.classList.toggle('down', bm === 2); this.hudEl.classList.toggle('hud-boss', bm > 0);
        e.wl.textContent = bm ? '보스 체력' : '남은 적'; e.wp.textContent = '';
        const w = sim.waveDef(), place = PG.place(sim.wave, df, sim.mainWaves);
        e.wt.textContent = bm === 2 ? (w && w.boss ? PG.ENEMIES[w.boss].name : '보스') + ' 제거' : bm ? (PG.ENEMIES[boss.type] || PG.ENEMIES.ransom_boss).name : w && w.title !== place.text ? w.title : '';
        if (bm === 1) { const thirds = /^(lovebug|chernobyl|stuxnet|wannacry|slammer|codered|conficker|mirai)_boss$/.test(boss.type); e.bbar.querySelectorAll('u').forEach((n, i) => { n.style.left = (thirds ? (i + 1) * 100 / 3 : PG.BOSS.phases[2 - i].at * 100) + '%'; }); c.g2.v = clamp01(boss.hp / boss.maxHp); this._an(e.bbar, 'in', [{ transform: 'scaleX(.02)' }, { transform: 'none' }], 520, 'cubic-bezier(.2,1,.3,1)'); }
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
      const act = this.name === 'fight' && sim.state === 'fight' && !c.dead;
      c.uRep = act && hf < .5; c.uFire = act && hf < .3; c.uCool = act && (hot || sim.heat > PG.HEAT.max * .75);
      for (let i = 0; i < this.oc.length; i++) { const o = this.oc[i], id = o.id === 'rapid_fire' ? 'rapid' : o.id; o.w.hidden = sim.legacyHardware ? id === 'cooling' : !!(sim.hw[id] && sim.auto[id]); this._ocRow(o, sim.oc[o.id], sim, now); }
      if (sim.repairInfo) { const r = sim.repairInfo(), o = byId(this.oc, 'repair'); o.n.textContent = '수리'; o.s.textContent = r.ok ? (r.mode === 'free' ? '무료' : num(r.cost) + ' 골드') : r.why === 'full' ? '체력 최대' : r.why === 'gold' ? num(r.cost) + ' 골드 부족' : '사용 불가'; o.w.dataset.st = r.ok ? 'ready' : 'cd'; o.b.disabled = !r.ok; }
      if (sim.oc.firewall && Number.isFinite(sim.oc.firewall.charges)) { const f = sim.oc.firewall, o = byId(this.oc, 'firewall'); o.s.textContent = '●'.repeat(f.charges) + '○'.repeat(Math.max(0, f.maxCharges - f.charges)); }
      if (sim.cards.length !== c.cards) this._patches(sim.cards);
      const sl = sim.slots && sim.slots(), ak = (sim.arms || []).map(t => t.id + this._armLv(t)).join() + '|' + (sim.cats || []).map(t => t.id + t.lv).join() + (sl ? '|' + sl.arm.max + sl.cat.max : ''); if (ak !== c.arms) { c.arms = ak; this._arms(sim); }
      this._armDebuffs(sim);
    }
    _vaccine(sim) {
      const panel = this.e.vaccine, indicator = panel.querySelector('.vaccine-use');
      const hidden = this.name !== 'fight';
      if (panel.hidden !== hidden) panel.hidden = hidden;
      const count = sim.vaccinePatch ? sim.vaccinePatch.count : 0;
      if (this.c.vaccineCount !== count) {
        this.c.vaccineCount = count;
        indicator.disabled = !count;
        indicator.querySelector('small').textContent = count;
        indicator.setAttribute('aria-label', '백신 ' + count);
        panel.classList.toggle('dim', !count);
      }
    }
    _shop(sim) {
      const buttons = this.e.shop.children, rows = sim.shop();
      for (const b of buttons) {
        const r = rows.find(x => x.id === b.dataset.id);
        const rate = r.id === 'repair' ? PG.SHOP.heal : PG.SHOP.damage;
        const growth = r.id === 'main_up' && Number.isFinite(r.level) && Number.isFinite(r.value) && Number.isFinite(r.nextValue) && Number.isFinite(r.levelsToTrait) && Number.isFinite(r.nextTraitRank) && !!TRAIT[r.nextTrait];
        const label = growth ? (this.lay === 'land' ? '주포 ' + r.level : '주포 Lv.' + r.level) : r.name + ' +' + Math.round(rate * 100) + '%';
        const cost = r.why === 'wait' ? PG.place(sim.shopAt[r.id], sim.diff, sim.mainWaves).text + '부터' : num(r.cost) + ' 골드';
        if (b.firstChild.textContent !== label) b.firstChild.textContent = label;
        if (b.lastChild.textContent !== cost) b.lastChild.textContent = cost;
        if (r.id === 'main_up') {
          const detail = b.querySelector('.trade-detail'), steps = b.querySelector('.trait-steps');
          detail.hidden = steps.hidden = !growth;
          if (growth) {
            const next = r.nextValue >= 1e4 ? num(r.nextValue) : Math.round(r.nextValue * 10) / 10;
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
        if (st === 'ready' && was) {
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
    _arms(sim) {
      const l = sim.arms || [], max = sim.slots ? sim.slots().arm.max : l.length;
      this.e.arms.innerHTML = '<div class="arm-rows">' + l.map(t => '<div class="arm k-' + t.def.kind + '" data-grade="' + t.def.tier + '">' + badge(t.def) + '<span class="arm-icon"><img alt="" ' + this._art(t.id) + '><i class="debuff-ring" role="img" hidden></i></span><b>' + t.def.name + ' <i>' + this._armLv(t) + '</i></b><span>' + t.def.role + '</span></div>').join('') +
        '<div class="arm-empty" role="img" aria-label="빈 무기 칸"><i></i></div>'.repeat(Math.max(0, max - l.length)) + '</div>' +
        (sim.slots ? '<div class="cells" data-kind="cat">' + this._cells('cat', sim) + '</div>' : '');
    }
    _armDebuffs(sim) {
      const labels = { lock: '잠금', heat: '발열', cooldown: '대기', drift: '조준 방해', swap: '교란' };
      const debuffs = sim.boss && sim.boss.debuffs || [];
      if (!debuffs.length && !this.c.debuffs) return;
      this.c.debuffs = !!debuffs.length;
      this.e.arms.querySelectorAll('.arm').forEach((arm, i) => {
        const d = debuffs.find(x => x.slot === i && x.left > 0), ring = arm.querySelector('.debuff-ring');
        ring.hidden = !d;
        if (d) { ring.style.setProperty('--left', clamp01(d.left / d.max).toFixed(3)); arm.title = (labels[d.kind] || d.kind) + ' ' + sec(d.left); ring.setAttribute('aria-label', arm.title); }
        else arm.removeAttribute('title');
      });
    }
    _patches(cards) {
      const c = this.c, e = this.e, had = c.cards; c.cards = cards.length;
      e.ptN.textContent = cards.length; e.pts.classList.toggle('many', cards.length > 7);
      if (this._tipFor && e.pts.contains(this._tipFor)) this._tip(null); // 가리키던 그림이 새로 그려진다
      e.pts.textContent = '';
      const style = getComputedStyle(e.pts), size = Math.max(parseFloat(getComputedStyle(D.documentElement).fontSize) * .57, 44), gap = parseFloat(style.columnGap) || 0;
      const columns = Math.max(1, Math.floor((e.pts.clientWidth + gap) / (size + gap)));
      const rows = this.lay === 'land' ? Math.max(1, Math.floor((e.pts.clientHeight + gap) / (size + gap))) : 1;
      const capacity = columns * rows, step = cards.length > capacity ? Math.max(1, capacity - 1) : cards.length;
      if (had !== cards.length || (c.ptFrom || 0) >= cards.length) c.ptFrom = 0;
      const from = step < cards.length ? c.ptFrom : 0, page = cards.slice(from, from + step), left = cards.length - page.length;
      page.forEach((id, i) => {
        const k = byId(PG.CARDS, id) || { kind: 'eco', name: id };
        const n = el('<span class="pt k-' + k.kind + '" data-grade="' + k.tier + '" data-tip="card:' + id + '" data-id="' + id + '" tabindex="0" role="img" aria-label="' + rank(k) + ' ' + k.name + '"><img alt="" draggable="false" ' + this._art(id) + '></span>');
        if (id === 'backup_bot' && this.sim && this.sim.revived) n.classList.add('used');
        e.pts.appendChild(n); if (had >= 0 && from + i >= had) this._an(n, 'drop', K.drop, 420, 'ease-out', { delay: 180, fill: 'backwards' });
      });
      if (!left) return;
      const more = el('<span class="pt pt-more" role="button" tabindex="0" aria-label="다른 패치 ' + left + '개">+' + left + '</span>');
      const next = () => { c.ptFrom = from + step; this._patches(cards); };
      more.addEventListener('click', next);
      more.addEventListener('keydown', ev => { if (ev.key !== 'Enter') return; ev.preventDefault(); ev.stopPropagation(); next(); e.pts.lastElementChild.focus(); });
      e.pts.appendChild(more);
    }
    _info(f, now) {
      if (f.muted !== undefined) this._setMuted(!!f.muted);
      if (dev && f.debug !== undefined) this._setDebug(!!f.debug);
      if (f.speed && f.speed !== this.speed) { this.speed = f.speed; this.e.bSpeed.querySelector('b').textContent = f.speed + '×'; this.e.bSpeed.classList.toggle('on', f.speed > 1); }
      if (this.debug && now - (this._dAt || 0) > 250) { // 디버그 숫자는 1초에 4번이면 읽기 좋다
        this._dAt = now; const e = this.e, put = (n, v) => { v = v === undefined || v === null ? '-' : String(v); if (n.textContent !== v) n.textContent = v; };
        put(e.dF, typeof f.fps === 'number' ? Math.round(f.fps) : f.fps); put(e.dO, f.objects); put(e.dR, f.res); if (f.gpu !== this._gpu) { this._gpu = f.gpu; put(e.dG, f.gpu ? gpuName(String(f.gpu)) : null); }
      }
    }

    stageIntro(place, background, done) {
      const title = '스테이지 ' + place.stage + ' ' + place.name;
      const n = el('<button type="button" class="stage-intro" aria-label="' + title + '"><img alt=""><strong><small></small><span></span></strong></button>');
      if (background) n.querySelector('img').src = background; else n.querySelector('img').remove();
      n.querySelector('small').textContent = '스테이지 ' + place.stage;
      n.querySelector('strong span').textContent = place.name;
      this.root.appendChild(n);
      let timer;
      const close = () => { clearTimeout(timer); n.remove(); done(); };
      n.addEventListener('click', close, { once: true });
      timer = setTimeout(close, 1600);
      return close;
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

    hint(h) {
      clearTimeout(this._hT);
      if (this._hintO) { this._hintO.w.classList.remove('hinted'); this._hintO = null; }
      if (!h || !h.id) return;
      const o = h.id ? byId(this.oc, h.id) : null;
      if (o) { this._hintO = o; o.w.classList.add('hinted'); }
      this._hT = setTimeout(() => this.hint(null), (h.sec > 0 ? h.sec : 5) * 1000);
    }

    event(ev, sim = this.sim) {
      const e = this.e, o = ev.id && byId(this.oc, ev.id);
      switch (ev.t) {
        case 'vaccineGain':
        case 'vaccinePatch': {
          const n = e.vaccine.querySelector('.vaccine-message');
          if (ev.t === 'vaccinePatch' || n.hidden || !n.classList.contains('detonation')) {
            n.classList.toggle('detonation', ev.t === 'vaccinePatch');
            n.classList.toggle('rescue', ev.reason === 'rescue');
            if (ev.reason === 'rescue') { n.style.left = '50%'; n.style.top = '50%'; }
            else if (ev.t === 'vaccinePatch') { const r = this.lay === 'wide' ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : this.field.getBoundingClientRect(); n.style.left = (r.left + r.width / 2) + 'px'; n.style.top = (r.top + r.height / 2 - (this.lay === 'wide' ? 170 : 110)) + 'px'; }
            else { n.style.left = ''; n.style.top = ''; }
            n.textContent = ev.t === 'vaccineGain' ? '백신 +1' : ev.reason === 'rescue' ? '백신 자동 구조' : '백신 · 적 ' + ev.enemies + ' · 탄 ' + ev.shots;
            n.hidden = false; clearTimeout(this._vaccineMessageTimer);
            this._vaccineMessageTimer = this._later(() => { n.hidden = true; }, 1500);
          }
          if (ev.t === 'vaccineGain') this._an(e.vaccine.querySelector('.vaccine-use'), 'flash', [{ filter: 'brightness(1)' }, { filter: 'brightness(1.8)', offset: .4 }, { filter: 'brightness(1)' }], 600);
          break;
        }
        case 'buy': if (ev.id === 'main_up') { this._an(e.level, 'pop', K.goldpop, 500); this.banner({ title: '주포 강화', sub: 'Lv.' + ev.n, kind: 'clear' }); } break;
        case 'mainTrait': this.banner({ title: '주포 ' + TRAIT[ev.id], sub: '레벨 ' + ev.level, kind: 'clear' }); break;
        case 'oc': if (o) { if (this._hintO === o) this.hint(null); this._an(o.fx, 'flash', K.flash, 300); this._press(o.b); } break;
        case 'ocDeny': if (o) this._deny(o, ev.why); break;
        case 'bossDie': this.c.dead = true; break;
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
        case 'chest': {
          const box = '<span class="box-art box-' + ev.n + '">' + HW_ICONS.chest + '</span>';
          this._loot(box + '<b class="num">' + ev.n + '</b>', (WHY[ev.why] || WHY.supply) + ' ' + ev.n);
          break;
        }
        case 'chestGot': if (ev.items.length) this._loot(ev.items.map(o => this._lootIcon(o)).join(''), '받음'); break;
        case 'combo': this._an(e.cbIn, 'pop', K.bigpop, 460); break;
        case 'overheat': this._an(e.heat, 'jolt', K.jolt, 320, 'linear'); break;
        case 'overheatEnd': this._stripOff(); this._an(e.heatV, 'pop', K.pop, 300); break;
        case 'bossPhase': this._an(e.bfx, 'flash', K.flash, 450); this._an(e.wave, 'jolt', K.jolt, 340, 'linear'); this._an(e.wp, 'pop', K.pop, 420); break;
        case 'gold': if (ev.amount >= 50) this._an(e.goldI, 'pop', K.bigpop, 520); break;
        case 'waveGrade': if (PG.GradeStamp) PG.GradeStamp.show(this.root, Object.assign({}, ev, { place: PG.place(ev.wave - 1, sim.diff, sim.mainWaves).text }), this._on('flash')); break;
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

    destroy() { if (PG.Settings.ui === this) PG.Settings.ui = null; window.removeEventListener('keydown', this._kd); this._timers.forEach(clearTimeout); this._bannerOff(); this._stripOff(); clearTimeout(this._hT); if (this._raf) cancelAnimationFrame(this._raf); this.root.textContent = ''; }
  };
})(globalThis.PG = globalThis.PG || {});
