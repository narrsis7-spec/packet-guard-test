/* 패킷 가드 — 시작과 게임 루프. 모듈을 잇고 시간을 다룬다. */
(function (PG) {
  'use strict';
  var C = PG.C, DT = C.DT, $ = function (id) { return document.getElementById(id); };
  var canvas = $('gl'), save = PG.Save.load(), R, atlas, fx, view, audio, ui, sim, demo;
  var mode = 'boot';            // boot | title | fight | cards | choice | pause | result | upgrades
  var speed = 1, fast = 1, debug = false, acc = 0, last = 0, wait = 0, back = 'title', rookie = false, comboBase = 0; // rookie: 처음 두 판(안내를 띄운다)
  var fps = 60, frameMs = 16.7, simMs = 0, drawMs = 0, noStop = false, hudState = {}, raf = 0;

  var compact = false; // 좁은 화면 배치인지
  function seed() { return (Math.random() * 4294967296) >>> 0; }

  function boot() {
    try { R = new PG.Renderer(canvas); } catch (e) { return fail(e); }
    R.weak = !!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches); // 휴대폰은 약한 그래픽으로 보고 시작한다
    fx = new PG.Fx(); audio = new PG.Audio(); fx.hear = function (n, o) { if (sim) audio.play(n, o); }; // 구르는 파편의 쇳소리
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) fx.calm = true;
    fx.setFlash(save.flash || (fx.calm ? 'low' : 'full'));
    try {
      if (!PG.ART_LIST) throw new Error('그림 목록이 오지 않음');
      var a = atlas = PG.Atlas.open(function (id) { a.upload(R); ui.art(id); }); // 그림은 오는 대로 채운다. 화면은 기다리지 않고 먼저 띄운다
      R.setAtlas(a); a._dirty = []; fx.at = a; view = new PG.View(R, a, fx);
      ui = new PG.UI($('ui'), { icon: function (s, n) { return a.icon(s, n); }, on: handlers });
      audio.setMute(!!save.mute); audio.setVolume(save.vol == null ? 0.8 : save.vol);
      resize(); home(); if (window.PGboot) PGboot.up = true; $('boot').className = 'off';
      audio.prepare(); last = performance.now(); raf = requestAnimationFrame(frame);
    } catch (e) { fail(e); }
  }
  // ---------- 그림 기다리기 ----------
  // g번 웨이브(0부터)까지 쓰는 그림이 다 있는지. 연결이 끊겨 더 기다릴 수 없으면 임시 그림으로 채우고 이어 간다(진짜 그림은 계속 받아 오는 대로 바꾼다)
  var loadAt = 0, queued = false;
  function artReady(g) { var l = atlas.missing(g); if (!l.length) return true; if (!PG.Loader.stuck(g)) return false; atlas.fill(l); atlas.upload(R); l.forEach(function (id) { ui.art(id); }); return !atlas.missing(g).some(function (id) { return atlas.sheets[id].meta.radius && id !== 'elite_ring'; }); }
  function loading(now) { // 첫 화면의 진행률. 1초에 다섯 번이면 넉넉하다
    if (now - loadAt < 200) return; loadAt = now;
    if (mode !== 'title') return; var ok = artReady(0), L = PG.Loader;
    if (ok && queued) { queued = false; return start(); } if (ok && !demo) newDemo();
    ui.load({ ready: ok, first: L.stat(0), all: L.stat(L.last()), queued: queued });
  }
  function fail(e) {
    var t = '화면을 띄우지 못했습니다. 크롬이나 엣지 최신 버전에서 열어 주세요. (' + (e && e.message || e) + ')'; if (window.PGboot) PGboot.fail(t); else $('boot').textContent = t;
    console.error(e);
  }
  // 내장 그래픽은 4K 캔버스를 화면에 올리는 값만으로도 버거워서 캔버스를 2560 폭까지만 쓴다
  function resize() {
    var f = ui.layout(), r = f.rect, port = f.lay === 'port', B = 60; // B: 벽 밖으로 더 보이는 폭(몰려오는 적이 보이게)
    R.setView(r ? { x: r.x, y: r.y, w: r.w, h: r.h, rot: port ? Math.PI / 2 : 0, boxW: 2 * (port ? C.WALL_Y : C.WALL_X) + B, boxH: 2 * (port ? C.WALL_X : C.WALL_Y) + B } : null);
    R.body = r ? C.PHONE_BODY : 1; // 그림만 키우는 배수
    fx.camY = r ? 0 : C.CAM_Y; fx.textK = port ? 2.3 : r ? 1.9 : Math.max(1, Math.min(1.35, 0.9 / PG.viewScale(innerWidth, innerHeight))); fx.zoom0 = 1; fx.foot = r ? 0 : 1.3 * parseFloat(getComputedStyle(document.documentElement).fontSize) / Math.max(1, innerHeight); /* 넓은 화면의 아래 막대(css/ui.css의 .pg-bot)가 덮는 몫 */ fx.dark = r ? 0.7 : 1; fx.many = r ? 0.8 : 0; fx.ux = port ? -1 : 0; fx.uy = port ? 0 : -1; compact = !!r;
    if (mode === 'title') fx.panTo = fx.panX = titlePan();
    var d = Math.min(window.devicePixelRatio || 1, R.weak ? 2 : 9), weak = /Intel|UHD|Iris|Radeon\(TM\) Graphics|Vega \d|Mali|Adreno|SwiftShader|Basic Render/i.test(R.info.gpu) && !/Arc\(TM\) [AB]\d/i.test(R.info.gpu), cap = PG.CANVAS_CAP || (weak ? 2560 : 3840);
    R.resize(innerWidth, innerHeight, Math.min(d, cap / Math.max(1, innerWidth)));
  }

  function titlePan() { return compact ? 0 : -0.1875 * innerWidth / PG.viewScale(innerWidth, innerHeight); } // 첫 화면: 코어를 제목 판의 오른쪽으로

  // ---------- 화면 이동 ----------
  function newDemo() { // 첫 화면 뒤에서 혼자 도는 시범 전투
    demo = new PG.Sim({ seed: seed(), up: { cpu: 1, ram: 10, sink: 0, miner: 0 }, cards: ['dual_laser', 'chain_emp', 'knockback_pulse'], wave: artReady(2) ? 2 : 0 });
    for (var i = 0; i < 720 && demo.state === 'fight'; i++) { feedDemo(); demo.step(); demo.events.length = 0; }
  }
  // 시범 전투가 비어 보이지 않게 늘 열 마리쯤 둔다(코어는 지지 않는다)
  function feedDemo() {
    demo.core.hp = Math.max(demo.core.hp, demo.core.maxHp * 0.6);
    if (demo.enemies.length < 18 && demo.tick % 10 === 0) { var a = (Math.random() - 0.5) * 3.4; // 제목 판에 가리지 않는 오른쪽에서 온다
      var type = ['spam_bot', 'spam_bot', 'bug_worm', 'crawler', 'spam_bot', 'ddos_tank'][(Math.random() * 6) | 0]; demo.spawn(atlas.ready(type) ? type : 'spam_bot', Math.cos(a) * (C.WALL_X + 150), Math.sin(a) * (C.WALL_Y + 200)); }
  }
  function home() { bank(); PG.Save.store(save); sim = null; queued = false; if (artReady(0)) newDemo(); else demo = null; fx.reset(); mode = 'title'; view.quiet = true; fx.panTo = fx.panX = titlePan(); ui.screen('title', { save: save }); loadAt = -1e9; loading(performance.now()); audio.music('title'); }
  function start() {
    bank(); topScore = save.score; save.offlineGold = 0; fx.reset(); view.shieldA = 0; sim = new PG.Sim({ seed: seed(), up: save.up }); demo = null; say.left = 0; told = {}; mark = 0; tapped = false; view.quiet = false; rookie = save.runs <= 1; acc = 0; wait = 0; comboBase = 0;
    mode = 'fight'; fx.panTo = 0; ui.screen('fight', {}); audio.follow(sim); audio.music('fight');
  }
  var topScore = 0; // 이번 판을 시작할 때의 최고 점수
  // 이번 판 골드를 저장에 더한다(여러 번 불러도 늘어난 만큼만)
  function bank() { if (sim) PG.Save.finish(save, sim); }
  function result() {
    bank(); mode = 'result';
    ui.screen('result', { won: sim.state === 'won', clears: sim.clears, lostGold: Math.floor(sim.gold - sim.payout()), wave: sim.wave + 1, kills: sim.kills, maxCombo: sim.maxCombo, gold: Math.floor(sim.payout()), time: sim.time, score: sim.score(), bestScore: save.score, newScore: sim.score() > topScore, cards: sim.arms.map(function (t) { return t.id; }).concat(sim.cards), hurtBy: sim.hurt, lastHit: sim.lastHit, save: save,
      left: sim.state === 'lost' ? PG.OVERCLOCKS.filter(function (o) { return usable(o.id); }).map(function (o) { return o.name; }) : null });
    audio.music(sim.state === 'won' ? 'safe' : 'over'); if (sim.state !== 'won' || !sim.choice) audio.play(sim.state === 'won' ? 'win' : 'lose'); // 갈림길에서 돌아왔으면 팡파르는 이미 났다
  }

  var handlers = {
    start: function () { audio.unlock(); if (artReady(0)) start(); else { queued = true; loadAt = 0; if (mode !== 'title') home(), queued = true; } }, // 그림이 덜 왔으면 오는 대로 시작한다
    pick: function (id) {
      if (mode !== 'cards' || !sim.pick(id)) return;
      say.left = 0; audio.play('cardPick'); mode = 'fight'; ui.screen('fight', {}); audio.music(PG.WAVES[sim.wave].boss ? 'boss' : 'fight');
    },
    oc: function (id) { audio.unlock(); if (mode === 'fight' && sim.state === 'fight') sim.overclock(id); },
    speed: function () { if (mode === 'fight' || mode === 'cards') { speed = speed === 1 ? 2 : 1; audio.play('click'); } },
    advance: function () { if (mode !== 'choice' || !sim.advance()) return; mode = 'fight'; wait = -1.5; ui.screen('fight', {}); }, // 카드 화면은 내려가는 장면을 보여 준 뒤에 띄운다
    retreat: function () { if (mode !== 'choice' || !sim.retreat()) return; mode = 'fight'; ui.screen('fight', {}); },
    pause: function () { if (mode === 'fight' && sim.state === 'fight') { mode = 'pause'; ui.screen('pause', { save: save, sim: sim }); audio.play('click'); audio.hold(true); } },
    resume: function () { if (mode === 'pause') { mode = 'fight'; ui.screen('fight', {}); say.on = false; if (say.left > 0 && !say.mark) show(); audio.play('click'); audio.hold(false); last = performance.now(); } },
    restart: function () { audio.unlock(); start(); },
    quit: function () { home(); },
    home: function () { if (mode === 'upgrades' && back === 'result') { back = 'title'; } home(); },
    upgrades: function () { back = mode; bank(); PG.Save.store(save); save.offlineGold = 0; mode = 'upgrades'; ui.screen('upgrades', { save: save }); audio.play('click'); },
    buy: function (id) { var ok = PG.Save.buy(save, id); audio.play(ok ? 'buy' : 'deny'); if (ok) ui.screen('upgrades', { save: save, bought: id }); return ok; },
    mute: function () { save.mute = !save.mute; audio.setMute(save.mute); PG.Save.store(save); },
    volume: function (v) { save.vol = v; audio.setVolume(v); PG.Save.store(save); },
    flash: function (v) { if (v) { save.flash = fx.setFlash(v); PG.Save.store(save); } return fx.flashMode; }, // 번쩍임 보통·줄임·끔. 값 없이 부르면 지금 값
    debug: function () { debug = !debug; },
    sfx: function (n) { audio.play(n); }
  };

  // ---------- 사건 → 소리 ----------
  // 콤보가 오르면 단조 5음을 따라 두 옥타브까지 오르고, 내려가는 일은 없다
  var PENT = [0, 3, 5, 7, 10];
  function comboPitch(n) { var i = Math.min(10, Math.floor(2.6 * Math.log2(1 + Math.max(0, n - 1) / 3))); return PENT[i % 5] + 12 * Math.floor(i / 5); }
  function sfx(ev) {
    var x = ev.x ? Math.max(-1, Math.min(1, ev.x / (C.WALL_X + 60))) : 0, A = audio; if (PG.Audio.arm(A, ev, x)) return; // 무기 소리는 js/audio.js에
    switch (ev.t) {
      case 'shot': A.play(ev.kind === 'drone' ? 'shotDrone' : ev.kind === 'rail' ? 'shotRail' : 'shot', { x: x * 0.5 }); break;
      case 'hit': if (ev.kind === 'arc') { A.play('bounce', { x: x, gain: 0.7, pitch: -3 }); break; } A.play(ev.crit ? 'crit' : ev.armor ? 'armor' : 'hit', { x: x, pitch: ev.crit ? comboPitch(sim.combo) * 0.5 : 0 }); break;
      case 'kill': if (!PG.isBoss(ev.type)) { A.play('kill', { x: x, pitch: comboPitch(ev.combo), gain: ev.type === 'ddos_tank' ? 1.2 : 0.9 }); if (ev.type === 'ddos_tank') { A.play('blast', { x: x }); A.duck(0.4, 0.5); } } break;
      case 'split': A.play('split', { x: x }); break;
      case 'bounce': A.play('bounce', { x: x, gain: ev.arc ? 1 : 0.6 }); break;
      case 'chain': A.play('emp', { x: x }); break;
      case 'pulse': A.play('pulse', { x: x }); break;
      case 'chainBoom': A.play('blast', { x: x, gain: 0.3 + 0.05 * ev.n, pitch: 6 - ev.n * 2 }); break; // 연쇄가 깊어질수록 낮고 크게
      case 'chainEnd': if (ev.n >= 10) A.play('combo', { pitch: Math.min(12, ev.n / 4) }); break;
      case 'shield': A.play('ocFirewall', { x: x, gain: 0.35, pitch: 7 }); break;
      case 'solarWarn': A.play('bossWarn', { gain: 0.45, pitch: 5 }); break;
      case 'solarStart': A.play('pulse', { pitch: -10 }); A.duck(0.4, 1.2); break;
      case 'bombRush': A.play('lock', { x: x, gain: 0.6, pitch: 4 }); break;
      case 'bombBoom': A.play('blast', { x: x, pitch: -3 }); break;
      case 'mirror': A.play('bounce', { x: x, gain: 0.4, pitch: 6 }); break;
      case 'mirrorOpen': A.play('unlock', { x: x, gain: 0.6 }); break;
      case 'hatch': case 'hiveBurst': A.play('split', { x: x, gain: 0.5, pitch: -5 }); break;
      case 'rise': A.play('unlock', { x: x, gain: 0.5, pitch: -5 }); break;
      case 'coreOpen': if (ev.full) A.play('unlock', { x: x }); break;
      case 'shieldOff': A.play('split', { x: x, pitch: 5 }); break;
      case 'fork': A.play('split', { x: x, pitch: -3 }); break;
      case 'pull': A.play('pulse', { x: x, pitch: ev.boss ? -9 : -5, gain: ev.boss ? 1 : 0.5 }); break;
      case 'swallow': A.play('bounce', { x: x, gain: 0.3, pitch: -8 }); break;
      case 'bossHide': A.play('lock', { x: x, pitch: -7 }); break;
      case 'signal': A.play('ping', { x: x, pitch: 9, gain: 0.7 }); break;
      case 'trace': A.play('unlock', { x: x }); A.duck(0.5, 0.5); break;
      case 'bossEmerge': A.play('bossPhase', { x: x, gain: ev.traced ? 0.5 : 0.9 }); break;
      case 'advance': A.play('wave', { pitch: -5 }); A.music('fight'); break;
      case 'blast': if (ev.kind === 'chain') break; A.play('blast', ev.kind === 'boom' ? { x: x, gain: 0.32, pitch: 5 } : { x: x, gain: 0.6 }); break;
      case 'lastStand': A.play('ocFirewall'); A.play('unlock'); A.duck(0.6, 0.7); break;
      case 'ping': A.play('ping', { x: x }); break;
      case 'coreHit': A.play(ev.blocked ? 'block' : 'coreHit', { x: x, gain: ev.blocked ? 0.8 : Math.min(1.2, 0.6 + ev.dmg / 20) }); if (!ev.blocked && ev.dmg > 10) A.duck(0.35, 0.35); break;
      case 'heal': if (ev.kind === 'repair') A.play('heal'); break;
      case 'revive': A.play('ocRepair'); A.play('unlock'); A.duck(0.7, 0.9); break;
      case 'oc': A.play({ rapid_fire: 'ocRapid', firewall: 'ocFirewall', repair: 'ocRepair', cooling: 'ocCooling' }[ev.id]); break;
      case 'ocDeny': A.play('deny'); break;
      case 'overheat': A.play('overheat'); break;
      case 'wave': A.play('wave'); if (ev.boss) A.music('boss'); break;
      case 'waveClear': if (!PG.WAVES[ev.n].boss) A.play('win', { gain: 0.5 }); break; // 마지막은 결과 화면에서 한 번만
      case 'cards': A.music('cards'); A.play('cardShow'); break;
      case 'bossSpawn': A.play('bossWarn'); A.duck(0.7, 1.2); break;
      case 'bossPhase': A.play('bossPhase'); A.duck(0.6, 0.8); break;
      case 'bossAttack': A.play('lock', { x: x, gain: 0.5, pitch: -5 }); break;
      case 'lock': A.play('lock'); break;
      case 'unlock': A.play('unlock'); break;
      case 'ocReady': A.play('ocReady'); break;
      case 'gold': A.play('gold', { gain: 0.5 }); break;
      case 'bossStrike': if (ev.kind === 'dash' || ev.kind === 'summon' || ev.kind === 'release') A.play('pulse', { x: x, pitch: -4 }); break;
      case 'bossDie': A.play('bossDie', { x: x }); A.duck(0.9, 2); A.music('clear'); break;
      case 'combo': A.play('combo', { pitch: Math.min(12, Math.log2(ev.n / 5 + 1) * 3) }); break;
      case 'lost': A.play('bossDie', { gain: 0.8 }); A.duck(1, 2); break;
    }
  }
  function banner(ev) {
    var root = sim.boss && sim.boss.type === 'rootkit_boss', zero = sim.boss && sim.boss.type === 'zero_day_boss';
    if (ev.t === 'wave' && ev.n > PG.MAIN_WAVES && ev.n % PG.STAGE_LEN === 0) ui.banner({ title: '무한 ' + (ev.n - PG.MAIN_WAVES + 1), sub: '적이 더 단단하고 사나워졌습니다', kind: 'wave' });
    else if (ev.t === 'wave' && ev.n && ev.n % PG.STAGE_LEN === 0) ui.banner({ title: PG.stage(ev.n).endless ? '무한 ' + PG.stage(ev.n).name : '스테이지 ' + (ev.n / PG.STAGE_LEN + 1) + ' · ' + PG.stage(ev.n).name, sub: PG.stage(ev.n).say, kind: 'wave' });
    else if (ev.t === 'wave') ui.banner({ title: '웨이브 ' + (ev.n + 1), sub: sim.power().say ? '화력 ' + PG.POWER.indexOf(sim.power()) + '단계 · ' + sim.power().say : PG.WAVES[ev.n].title, kind: 'wave' });
    else if (ev.t === 'bossSpawn' && root) ui.banner({ title: '경고 · 루트킷', sub: '바닥으로 숨으면 초록 신호를 누르세요', kind: 'boss' });
    else if (ev.t === 'bossHide' && (told.hide = (told.hide || 0) + 1) < 3) ui.banner({ title: '은신', sub: '바닥의 초록 신호를 누르면 끌려 나와 약해집니다', kind: 'boss' });
    else if (ev.t === 'trace') ui.banner({ title: '추적 성공', sub: '드러난 동안 피해를 더 받습니다', kind: 'clear' });
    else if (ev.t === 'bossPhase' && root) ui.banner(ev.phase === 1 ? { title: '뿌리 내리기', sub: '마디를 부수면 그 바깥이 끊어집니다', kind: 'boss' } : { title: '중력 우물', sub: '탄을 삼켰다가 되쏩니다. 되쏠 때 방화벽을 켜세요', kind: 'boss' });
    else if (ev.t === 'bossSpawn' && zero) ui.banner({ title: '경고 · 제로데이', sub: '장갑의 틈이 초록일 때 쏘면 온전히 들어갑니다', kind: 'boss' });
    else if (ev.t === 'bossPhase' && zero) ui.banner(ev.phase === 1 ? { title: '능력 탈취', sub: '앞서 나온 적의 능력을 훔쳐 씁니다', kind: 'boss' } : { title: '태양풍 호출', sub: '바람이 부는 동안 핵이 드러납니다. 그때 연사하세요', kind: 'boss' });
    else if (ev.t === 'bossAttack' && ev.kind === 'steal') ui.banner({ shield: { title: '훔침 · 보호막', sub: 'EMP와 레이저, 태양풍이 보호막을 끕니다', kind: 'boss' }, mirror: { title: '훔침 · 거울', sub: '탄이 되돌아옵니다. 탄이 아닌 무기로 때리세요', kind: 'boss' }, bomb: { title: '훔침 · 시한 폭탄', sub: '코어에 오기 전에 부수세요', kind: 'boss' } }[ev.what]);
    else if (ev.t === 'bossSpawn') ui.banner({ title: '경고 · 랜섬웨어', sub: '암호 블록이 탄을 막습니다', kind: 'boss' });
    else if (ev.t === 'bossPhase') ui.banner(ev.phase === 1 ? { title: '버튼 암호화', sub: '잠긴 오버클럭은 잠시 쓸 수 없습니다', kind: 'boss' } : { title: '돌진', sub: '붉은 길이 보이면 방화벽을 켜세요', kind: 'boss' });
    else if (ev.t === 'waveClear' && !PG.WAVES[ev.n].boss) ui.banner({ title: '방어 성공', sub: '무기나 패치를 고르세요', kind: 'clear' });
    else if (ev.t === 'lastStand') ui.banner({ title: '비상 차단', sub: '떼를 밀어내고 오버클럭을 모두 채웠습니다', kind: 'clear' });
    else if (ev.t === 'revive') ui.banner({ title: '백업 복구', sub: '코어를 되살렸습니다. 이번 판에 한 번뿐입니다', kind: 'clear' });
    else if (ev.t === 'solarWarn') ui.banner({ title: '태양풍 ' + '→↘↓↙←↖↑↗'.charAt(Math.round(Math.atan2(-ev.x * view.ux - ev.y * view.uy, ev.y * view.ux - ev.x * view.uy) / Math.PI * 4 + 8) % 8), sub: ev.left + '초 뒤 적의 보호막이 꺼집니다', kind: 'warn' }); // 확인용 한 줄. 이펙트는 따로 붙는다
    else if (ev.t === 'overheat') ui.banner({ title: '과열', sub: '발사가 느려집니다. 냉각을 누르세요', kind: 'warn' });
  }
  // 처음 두 판 동안의 짧은 안내. 한 번에 하나만 띄우고, 더 급한 것(p가 큰 것)만 앞의 글을 밀어낸다
  var say = { id: '', p: 0, left: 0, on: false, mark: false }, told = {}, mark = 0, tapped = false;
  function show() { say.on = true; ui.hint({ id: say.id, text: say.text, sec: say.left }); }
  function tell(h, p) { if (say.left > 0 && p <= say.p) return false; say.id = h.id || ''; say.text = h.text; say.mark = !!h.mark; say.p = p; say.left = h.sec; show(); return true; }
  function hush() { if (say.left > 0) { say.left = 0; say.on = false; ui.hint(null); } }
  function watch(ev) {
    if (ev.t === 'bossAttack' && ev.kind === 'dash' && usable('firewall')) tell({ id: 'firewall', text: '돌진! ' + ui.key(2) + '방화벽', sec: 1.6 }, 4);
    if (ev.t === 'oc' && ev.id === say.id) hush();
    if (rookie && ev.t === 'bossSpawn') tell({ id: 'firewall', text: '붉은 탄(핑)이 쏟아지면 ' + ui.key(2) + '방화벽을 켜세요', sec: 4 }, 3);
  }
  // 까닭마다의 안내 글. 무엇을 언제 권할지는 규칙 쪽의 sim.advise()가 정한다
  function advice(a) {
    var k = { rapid_fire: 1, firewall: 2, repair: 3, cooling: 4 }[a.id];
    return { lance: '창이 날아옵니다! ' + ui.key(k) + '방화벽', release: '되쏩니다! ' + ui.key(k) + '방화벽', exposed: '지금 약합니다! ' + ui.key(k) + '연사', hp: ui.key(k) + '수리로 체력을 되돌리세요', near: ui.key(k) + '방화벽으로 밀어내세요', rush: '몰려옵니다! ' + ui.key(k) + '연사', many: '적이 많습니다! ' + ui.key(k) + '연사', boss: '보스를 깎으세요! ' + ui.key(k) + '연사', heat: ui.key(k) + '냉각으로 발열을 비우세요' }[a.why];
  }
  // 사건이 아니라 때를 보고 띄우는 안내: 적 누르기(1웨이브), 지금 눌러야 할 오버클럭(처음 두 판의 모든 웨이브)
  function guide(s, rdt) {
    say.left -= rdt; if (!(say.left > 0)) say.on = false;
    if (!rookie) { mark = 0; return; }
    if (!told.focus && s.wave === 0) {
      if (tapped) { told.focus = true; mark = 0; hush(); tell({ text: '좋아요. 포탑이 그 적부터 쏩니다', sec: 2.2 }, 1); }
      else if (s.waveTime > 12.5) { told.focus = true; mark = 0; if (say.mark) hush(); }
      else if (s.waveTime > 1.8) {
        var l = s.enemies, m = null, d, bd = 0, i;
        for (i = 0; i < l.length; i++) { if (l[i].dead || Math.abs(l[i].b.x) > C.WALL_X || Math.abs(l[i].b.y) > C.WALL_Y) continue; if (l[i].id === mark) { m = l[i]; break; } d = Math.hypot(l[i].b.x, l[i].b.y); if (d > bd) { bd = d; m = l[i]; } }
        mark = m ? m.id : 0; // 표시한 적이 죽으면 가장 먼 적으로 옮긴다
        if (m && !told.mark) told.mark = tell({ mark: true, text: '표시된 적을 ' + (ui.keys ? '클릭하세요' : '누르세요'), sec: 8 }, 1);
        // 가리킬 적이 없는 동안에는 글도 감춘다
        if (say.mark && say.left > 0 && !!m !== say.on) { if (m) show(); else { say.on = false; ui.hint(null); } }
      }
      return;
    }
    mark = 0;
    var a = s.advise(); // 같은 단추는 9초에 한 번만 권한다
    if (a && a.why !== 'dash' && a.id !== 'trace' && !(s.time - told[a.id] < 9) && tell({ id: a.id, text: advice(a), sec: 4 }, a.id === 'repair' || a.id === 'firewall' ? 3 : 2)) told[a.id] = s.time;
  }
  function usable(id) { var o = sim.oc[id]; return !(o.cd > 0) && !(o.locked > 0) && !(sim.overheat > 0 && id !== 'cooling'); }
  function drain(s, loud) {
    var l = s.events;
    for (var i = 0; i < l.length; i++) { fx.event(l[i], s); fx.foeEvent(l[i], s); view.armEvent(l[i]); if (loud) { watch(l[i]); sfx(l[i]); ui.event(l[i]); banner(l[i]); } }
    l.length = 0;
  }

  // ---------- 루프 ----------
  // 배속 = 한 화면에서 도는 step 수. 히트스탑 = 실제 시간만큼 step을 미루는 것. 둘 다 step 결과는 바꾸지 않는다.
  function advance(s, rdt, rate, loud) {
    var use = rdt, n = 0, max = Math.ceil(6 * Math.max(1, rate)), t0 = performance.now();
    if (fx.stop > 0 && !noStop) { var h = Math.min(fx.stop, use); fx.stop -= h; use -= h; }
    if (fx.slowmo > 0) { fx.slowmo -= rdt; rate = Math.min(rate, 1) * (noStop ? 1 : fx.slowRate); }
    var g = use * rate; acc += g;
    while (acc >= DT && n < max && (use > 0 || noStop)) {
      s.step(); acc -= DT; n++; drain(s, loud);
      if (fx.stop > 0 && !noStop) break; // 남은 몫은 멈춤이 풀린 뒤에 돈다
      if (s.state !== 'fight') break;
    }
    if (n >= max) acc = Math.min(acc, DT);
    simMs += (performance.now() - t0 - simMs) * 0.1;
    return n ? Math.min(g, n * DT + DT) : g;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    var raw = now - last, rdt = Math.min(0.1, Math.max(0, raw / 1000)); last = now;
    if (raw > 0 && raw < 1000) { frameMs += (raw - frameMs) * 0.06; fps = 1000 / frameMs; R.frameTime(raw); fx.lite += ((R.strained() ? 0.4 : 1) - fx.lite) * 0.02; }
    loading(now); var s = sim || demo, gdt = 0;
    if (s) {
      if (mode === 'fight' && s.state === 'fight') gdt = advance(s, rdt, speed * fast, true);
      else if (mode === 'fight') { // 이기거나 진 뒤의 여운: 규칙은 멈추고 파편과 연출만 흐른다
        if (fx.stop > 0) { fx.stop -= rdt; gdt = 0; } else { gdt = rdt * (fx.slowmo > 0 ? fx.slowRate : 1); fx.slowmo -= rdt; }
        acc = DT; settle(s, gdt); drain(s, true);
      }
      else if (mode === 'title' || mode === 'upgrades' && !sim) { feedDemo(); gdt = advance(s, rdt, 1, false); if (s.state !== 'fight') { if (s.state === 'cards') s.pick(s.offer[0]); else if (s.state === 'choice') s.advance(); else newDemo(); } }
      else if (mode === 'cards' || mode === 'choice' || mode === 'result' || mode === 'upgrades') { gdt = rdt * (mode === 'cards' ? 0.5 : 0.6); settle(s, gdt); drain(s, mode === 'cards' || mode === 'choice'); }
      if (mode === 'fight') flow(s, rdt);
      var t1 = performance.now();
      var fgdt = fx.stop > 0 && !noStop ? Math.max(gdt, rdt * 0.06) : gdt; // 멈춤이 막 걸린 화면에서도 이미 돈 규칙만큼은 이펙트가 늙는다
      fx.update(mode === 'pause' ? 0 : fgdt, mode === 'pause' ? 0 : rdt, s);
      view.mark = sim && (mode === 'fight' || mode === 'pause') ? mark : 0;
      view.draw(s, mode === 'fight' || mode === 'title' || mode === 'upgrades' && !sim || mode === 'pause' ? Math.min(1, acc / DT) : 1, mode === 'pause' ? 0 : fgdt, rdt);
      drawMs += (performance.now() - t1 - drawMs) * 0.1;
      if (sim) audio.follow(sim); // 음악이 단·웨이브·적·연속 처치·보스를 따라간다
    }
    hudState.speed = speed; hudState.muted = !!save.mute; hudState.debug = debug; hudState.fps = fps; hudState.objects = objects(s); hudState.gpu = R.info.gpu; hudState.res = R.info.w + '×' + R.info.h; hudState.particles = fx.alive;
    ui.hud(s, hudState);
  }
  // 카드·결과 화면 뒤에서도 파편은 마저 떨어진다
  function settle(s, dt) { var w = s.world; if (w._stepDebris) { w._first = true; w._stepDebris(Math.min(dt, 1 / 60)); } }
  function objects(s) { if (!s) return 0; var a = s.world.stats; return (a.bodies || 0) + (a.shots || 0) + (a.debris || 0); }

  // 판의 상태 변화: 카드·결과 화면은 여운을 둔 뒤 띄운다
  function flow(s, rdt) {
    if (s.state === 'fight') { wait = 0; if (ui.hint) guide(s, rdt); return; }
    wait += rdt * (noStop ? 6 : 1);
    if (s.state === 'cards' && wait > 0.12) { if (!artReady(s.wave + 1)) { if (wait > 0.5) ui.load({ next: PG.Loader.stat(s.wave + 1) }); return; } ui.load(null); mode = 'cards'; wait = 0; ui.screen('cards', { offer: s.offer, sim: s }); }
    else if (s.state === 'choice' && wait > 0.9) { mode = 'choice'; wait = 0; bank(); ui.screen('choice', { sim: s, save: save }); audio.music('choice'); audio.play('win'); }
    else if (s.state === 'won' && wait > 1.1 || s.state === 'lost' && wait > 1.9) { wait = 0; result(); }
  }

  // ---------- 입력·창 ----------
  addEventListener('resize', function () { if (ui) resize(); });
  addEventListener('orientationchange', function () { setTimeout(function () { if (ui) resize(); }, 250); }); // 돌린 직후에는 크기가 덜 바뀌어 있을 때가 있다
  // 휴대폰: 두 번 눌러 확대, 두 손가락 확대, 당겨서 새로 고침, 길게 누르기 메뉴를 막는다
  ['contextmenu', 'dblclick', 'gesturestart', 'selectstart', 'dragstart'].forEach(function (n) { addEventListener(n, function (e) { e.preventDefault(); }); });
  addEventListener('touchmove', function (e) { if (e.cancelable && !(e.target && e.target.type === 'range')) e.preventDefault(); }, { passive: false });
  // 그래픽이 끊기면 멈추고, 돌아오면 이어 한다
  canvas.addEventListener('webglcontextlost', function () { if (!ui) return; handlers.pause(); $('boot').querySelector('b').textContent = '화면을 다시 켜는 중'; $('boot').className = 'plain'; });
  canvas.addEventListener('webglcontextrestored', function () { if (!ui) return; $('boot').className = 'off'; resize(); last = performance.now(); });
  // 다른 탭에서 저장이 바뀌면 다시 읽어 서로 덮어쓰지 않는다
  addEventListener('storage', function (e) {
    if (e.key !== C.SAVE_KEY || !e.newValue) return;
    var n; try { n = JSON.parse(e.newValue); } catch (x) { return; }
    if (!n || !n.up || typeof n.gold !== 'number') return;
    // 여기서 다시 저장하면 두 탭이 서로를 끝없이 깨우므로 값만 옮긴다
    ['gold', 'best', 'score', 'runs', 'wins', 'mute', 'vol', 'flash', 'lastSeen'].forEach(function (k) { if (n[k] !== undefined) save[k] = n[k]; });
    PG.UPGRADES.forEach(function (u) { save.up[u.id] = n.up[u.id] || 0; });
    if (audio) { audio.setMute(!!save.mute); audio.setVolume(save.vol); } if (save.flash) fx.setFlash(save.flash);
    if (ui && (mode === 'title' || mode === 'upgrades')) ui.screen(mode, { save: save });
  });
  canvas.addEventListener('pointerdown', function (e) {
    audio.unlock(); if (mode !== 'fight' || !sim) return;
    var p = R.toWorld(e.clientX, e.clientY);
    if (compact && (Math.abs(p.x) > C.WALL_X + 90 || Math.abs(p.y) > C.WALL_Y + 90)) return; // 전장 밖(계기판)을 눌러 표적이 풀리지 않게
    if (sim.focus(p.x, p.y, Math.max(34, (e.pointerType === 'touch' ? 24 : 20) / R.viewScale()))) tapped = true; // 손가락은 지름 48px 안의 적을 잡는다
  });
  addEventListener('pointerdown', function () { audio && audio.unlock(); }, { capture: true });
  addEventListener('keydown', function () { audio && audio.unlock(); }, { capture: true });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) handlers.pause(); else if (ui && (mode === 'title' || mode === 'upgrades')) { PG.Save.store(save); ui.screen(mode, { save: save }); } // 돌아오면 그동안 캔 골드를 보여 준다
    last = performance.now();
  });
  function leave() { if (sim) bank(); else PG.Save.store(save); }
  addEventListener('beforeunload', leave);
  addEventListener('pagehide', function (e) { if (!e.persisted) leave(); }); // 휴대폰은 beforeunload가 오지 않을 때가 있다

  boot();
})(globalThis.PG = globalThis.PG || {});
