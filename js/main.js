/* 패킷 가드 — 시작과 게임 루프. 모듈을 잇고 시간을 다룬다. */
(function (PG) {
  'use strict';
  var C = PG.C, DT = C.DT, $ = function (id) { return document.getElementById(id); };
  var canvas = $('gl'), save = PG.Save.load(), R, atlas, fx, view, audio, ui, sim, demo;
  PG.Settings.init(save);
  var run = PG.RunSave, nextSave = 0, ended = false;
  var mode = 'boot';            // boot | title | fight | chest | cards(옛 판) | choice | pause | result | upgrades
  var speed = 1, fast = 1, debug = false, acc = 0, last = 0, wait = 0, back = 'title', rookie = false, comboBase = 0; // rookie: 처음 두 판(안내를 띄운다)
  var fps = 60, frameMs = 16.7, simMs = 0, drawMs = 0, noStop = false, hudState = {}, raf = 0;

  var compact = false; // 좁은 화면 배치인지
  function seed() { return (Math.random() * 4294967296) >>> 0; }

  function syncSoftGpu() {
    var gpu = R && R.info && R.info.gpu ? String(R.info.gpu) : '';
    if (/swiftshader|basic render|llvmpipe/i.test(gpu)) document.documentElement.dataset.softGpu = '1';
    else delete document.documentElement.dataset.softGpu;
  }

  function boot() {
    try { R = new PG.Renderer(canvas); } catch (e) { return fail(e); }
    syncSoftGpu(); canvas.addEventListener('webglcontextrestored', syncSoftGpu); // 렌더러가 새 그래픽 이름을 읽은 뒤에 불리도록 여기서 건다
    R.weak = !!(window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches); // 휴대폰은 약한 그래픽으로 보고 시작한다
    fx = new PG.Fx(); audio = new PG.Audio(); fx.hear = function (n, o) { if (sim) audio.play(n, o); }; // 구르는 파편의 쇳소리
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) fx.calm = true;
    fx.setFlash(PG.Settings.get('flash') || (fx.calm ? 'low' : 'full'));
    fx.feel.shake = PG.Settings.get('shake');
    var number = fx.number; fx.number = function () { if (PG.Settings.get('damage')) return number.apply(this, arguments); };
    try {
      if (!PG.ART_LIST) throw new Error('그림 목록이 오지 않음');
      var a = atlas = PG.Atlas.open(function (id) { a.upload(R); ui.art(id); }); // 그림은 오는 대로 채운다. 화면은 기다리지 않고 먼저 띄운다
      R.setAtlas(a); a._dirty = []; fx.at = a; view = new PG.View(R, a, fx);
      ui = new PG.UI($('ui'), { icon: function (s, n) { return a.icon(s, n); }, on: handlers });
      ui.setShake(PG.Settings.get('shake'));
      audio.setMute(PG.Settings.get('muted')); audio.setVolumes(PG.Settings.get('music'), PG.Settings.get('effects'));
      resize(); home(); if (window.PGboot) PGboot.up = true; $('boot').className = 'off';
      audio.prepare(); last = performance.now(); raf = requestAnimationFrame(frame);
    } catch (e) { fail(e); }
  }
  // g번 웨이브(0부터)까지 쓰는 그림이 다 있는지. 연결이 끊겨 더 기다릴 수 없으면 임시 그림으로 채우고 이어 간다(진짜 그림은 계속 받아 오는 대로 바꾼다)
  var loadAt = 0, queued = false;
  function artReady(g) { var l = atlas.missing(g); if (!l.length) return true; if (!PG.Loader.stuck(g)) return false; atlas.fill(l); atlas.upload(R); l.forEach(function (id) { ui.art(id); }); return !atlas.missing(g).some(function (id) { return atlas.sheets[id].meta.radius && id !== 'elite_ring'; }); }
  function loading(now) { // 첫 화면의 진행률. 1초에 다섯 번이면 넉넉하다
    if (now - loadAt < 200) return; loadAt = now;
    if (mode !== 'title') return; var g = queued ? queued.wave : 0, ok = artReady(g), L = PG.Loader;
    if (ok && queued && !ui.dialog) { var q = queued; queued = false; return openRun(q.resume, q.confirmed, q.diff); }
    if (ok && !demo) newDemo();
    ui.load({ ready: ok, first: L.stat(g), all: L.stat(L.last()), queued: !!queued });
  }
  function fail(e) {
    var t = '시작 실패 · 최신 크롬 또는 엣지 필요 (' + (e && e.message || e) + ')'; if (window.PGboot) PGboot.fail(t); else $('boot').textContent = t;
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
  function home() { releaseRun(); sim = null; queued = false; if (artReady(0)) newDemo(); else demo = null; fx.reset(); mode = 'title'; view.quiet = true; fx.panTo = fx.panX = titlePan(); ui.screen('title', { save: save }); loadAt = -1e9; loading(performance.now()); audio.music('title'); }
  // 보이는 창 하나만 진행한다. 숨길 때 동기 저장을 마친 뒤 다른 창에 넘긴다.
  var release = null, acquiring = false;
  function releaseRun() { if (release) release(); release = null; }
  // busy를 주면 다른 창이 진행 중일 때 첫 화면으로 보내지 않고 그것만 부른다
  async function claim(fn, busy) {
    if (acquiring) return;
    var locks;
    try { locks = navigator.locks; } catch (e) {}
    if (!locks || release) return fn();
    acquiring = true;
    await Promise.resolve(); // 같은 창에서 그만두자마자 시작하면 먼저 이전 잠금이 풀려야 한다
    locks.request(run.key, { ifAvailable: true }, function (lock) {
      acquiring = false;
      if (document.hidden) return;
      if (!lock && busy) return busy();
      if (!lock) { home(); window.alert('다른 창에서 진행 중 · 그 창을 최소화한 뒤 다시 시도'); return; }
      var held = new Promise(function (resolve) { release = resolve; });
      fn();
      return held;
    }).catch(function (e) {
      if (!acquiring) throw e;
      acquiring = false; fn(); // 저장소가 막힌 iframe
    });
  }
  function openRun(resume, confirmed, diff) {
    audio.unlock();
    var info = run.peek();
    if (resume && !info) { home(); return ui.saveError('이어하기 실패 · 저장소 확인 후 다시 시도'); }
    if (!resume && !confirmed && (info || mode === 'pause') && !window.confirm('진행 중인 판을 끝내고 새 게임 시작?')) return;
    var unread = !resume && !info && run.broken();
    if (unread && !confirmed && !window.confirm('읽을 수 없는 판이 남아 있음 · 지우고 새 게임 시작?')) return;
    if (!resume && diff && !save.diff.open.includes(diff)) return;
    var wave = resume ? info.wave - 1 : 0;
    PG.Loader.stage(wave, resume ? info.diff : diff || save.diff.last);
    if (!artReady(wave)) {
      if (mode !== 'title') home(); else releaseRun(); // 그림을 기다리는 동안 다른 창을 막지 않는다
      queued = { wave: wave, resume: resume, confirmed: !!info || unread, diff: diff }; loadAt = 0; return;
    }
    claim(function () {
      if (resume) {
        var old = run.load();
        if (!old) { home(); return ui.saveError('이어하기 실패 · 저장 공간과 권한 확인'); }
        start(old, true);
      } else {
        if (sim && !ended) {
          if (bank() === false) return ui.saveError('데이터 칩 정산 실패');
        } else if (run.peek()) {
          if (!info) return home();
          var previous = run.load();
          if (!previous || run.finish(previous, save) === false) { ui.saveError('데이터 칩 정산 실패'); return home(); }
        }
        if (run.broken()) run.clear();
        start(null, false, diff);
      }
    });
  }
  var topScore = 0, openBefore = [], keepCooling = false; // 이번 판을 시작할 때의 최고 점수와 열린 난이도. keepCooling: 무료 냉각 때 저장된 v3 판을 끝까지 유지
  function start(saved, resume, diff) {
    if (saved) {
      run.join(saved, save);
      Object.keys(save.signatureDB).forEach(function (id) { saved.signatureDB[id] = Math.max(saved.signatureDB[id] || 0, save.signatureDB[id]); });
    }
    keepCooling = !!(saved && !saved.legacyHardware && saved.hw && saved.hw.cooling > 0 && !(save.hw && save.hw.cooling > 0) && saved._keepFreeCooling !== false);
    openBefore = save.diff.open.slice();
    if (!saved) PG.Save.accrue(save);
    topScore = save.score; save.offlineChips = 0; fx.reset(); view.shieldA = 0; sim = saved || new PG.Sim({ seed: seed(), up: save.up, hw: save.hw, auto: save.auto, diff: diff || save.diff.last, endlessBest: save.endlessBest, endlessBossBest: save.endlessBossBest, startWeapon: save.startWeapon, best: save.best, bossBest: save.bossBest, coreSkin: save.coreSkin, firstS: save.firstS, firstClear: save.firstClear, signatureDB: save.signatureDB, runSerial: save.runs, startChips: save.chips }); PG.Loader.stage(sim.wave, sim.diff); demo = null; say.left = 0; told = {}; mark = 0; tapped = false; view.quiet = false; rookie = save.runs <= 1; acc = 0; wait = 0; comboBase = 0;
    if (saved && !sim.legacyHardware && saved._keepFreeCooling === false) { sim.hw.cooling = save.hw.cooling || 0; sim.auto.cooling = !!save.auto.cooling; }
    if (!saved) sim._keepFreeCooling = false;
    else if (!Object.hasOwn(sim, '_keepFreeCooling')) sim._keepFreeCooling = keepCooling ? true : 'old';
    if (sim.setAutoMain) sim.setAutoMain(save.autoMain ? save.autoMain.on : true, save.autoMain ? save.autoMain.reserve : 0);
    ended = false; nextSave = performance.now() + 4000;
    mode = resume ? 'pause' : 'fight'; fx.panTo = fx.panX = 0;
    ui.screen(mode, { save: save, sim: sim }); audio.follow(sim); audio.music(sim.waveDef().boss ? 'boss' : 'fight');
    if (resume) { audio.hold(true); if (sim.choice && sim.choice.skin && PG.Save.unlockCoreSkin(save, sim) === false) ui.saveError('코어 색 저장 실패 · 저장 공간 확인'); } else saveRun();
  }
  function bank() {
    if (!sim || ended) return ended;
    ended = run.finish(sim, save) !== false;
    return ended;
  }
  function saveRun() {
    if (!sim || ended) return;
    if (sim.state === 'won' || sim.state === 'lost') return bank();
    nextSave = performance.now() + 4000;
    return run.save(sim);
  }
  function result() {
    bank(); releaseRun(); mode = 'result';
    var unlocked = (save.diff && Array.isArray(save.diff.open) ? save.diff.open : []).filter(function (id) { return openBefore.indexOf(id) < 0; });
    ui.screen('result', { saveFailed: !ended, won: sim.state === 'won', diff: sim.diff, mainWaves: sim.mainWaves, unlocked: unlocked, clears: sim.clears, chips: sim.payout(), wave: sim.wave + 1, kills: sim.kills, maxCombo: sim.maxCombo, gold: Math.floor(sim.gold), time: sim.time, score: sim.score(), bestScore: save.score, newScore: sim.score() > topScore, cards: sim.arms.map(function (t) { return t.id; }).concat(sim.cats.map(function (c) { return c.id; }).filter(function (id) { return sim.cards.indexOf(id) < 0; }), sim.cards), hurtBy: sim.hurt, lastHit: sim.lastHit, save: save, gradeHistory: sim._gradeHistory, gradeReport: typeof sim.gradeReport === 'function' ? sim.gradeReport() : null,
      left: sim.state === 'lost' ? PG.OVERCLOCKS.filter(function (o) { return !sim.ocAuto(o.id) && usable(o.id); }).map(function (o) { return o.name; }) : null });
    audio.music(sim.state === 'won' ? 'safe' : 'over'); if (sim.state !== 'won' || !sim.choice) audio.play(sim.state === 'won' ? 'win' : 'lose'); // 갈림길에서 돌아왔으면 팡파르는 이미 났다
  }

  function applySettings() {
    if (audio) {
      audio.setMute(PG.Settings.get('muted'));
      audio.setVolumes(PG.Settings.get('music'), PG.Settings.get('effects'));
    }
    fx.setFlash(PG.Settings.get('flash') || (fx.calm ? 'low' : 'full'));
    fx.feel.shake = PG.Settings.get('shake');
    if (!PG.Settings.get('damage')) fx.pops.length = 0;
    if (ui) { ui.setShake(PG.Settings.get('shake')); ui.refreshKeys(); }
  }
  function hardware() {
    var prevCool = keepCooling && !(save.hw && save.hw.cooling > 0) ? { lv: sim.hw.cooling, auto: sim.auto.cooling } : null;
    sim.applyHardware(save.hw);
    if (!sim.legacyHardware) sim.auto = Object.assign({}, save.auto);
    if (prevCool) { sim.hw.cooling = prevCool.lv; sim.auto.cooling = prevCool.auto; }
    else if (save.hw && save.hw.cooling > 0) keepCooling = sim._keepFreeCooling = false;
  }
  function changedCooling() {
    if (!sim || ended || sim.legacyHardware) return;
    keepCooling = sim._keepFreeCooling = false;
    if (saveRun() === false) setTimeout(function () { ui.saveError('진행 판 저장 실패 · 다시 일시정지해 저장'); }, 0);
  }
  function backToFight() { saveRun(); say.left = 0; mode = 'fight'; wait = 0; ui.screen('fight', {}); last = performance.now(); }
  function showBoxState() {
    last = performance.now();
    if (sim.state === 'between') return showBetween(true);
    mode = sim.state; wait = 0;
    ui.screen(mode, { sim: sim });
    if (saveRun() === false) ui.saveError('저장 실패 · 공간과 권한 확인 후 다시 저장');
  }
  var waitingForArt = false;
  function nextArtReady() {
    var wave = sim.wave + 1;
    waitingForArt = !artReady(wave);
    ui.nextLoad(waitingForArt ? PG.Loader.stat(wave) : null);
    return !waitingForArt;
  }
  function showBetween(shouldBank) {
    var failed = shouldBank && run.bank(sim, save) === false;
    PG.Save.store(save);
    save.offlineChips = 0;
    back = 'between';
    mode = 'upgrades'; wait = 0;
    ui.screen('upgrades', { save: save, sim: sim, inRun: true });
    PG.Loader.stage(sim.wave + 1, sim.diff);
    nextArtReady();
    if (failed) ui.saveError('데이터 칩 정산 실패 · 저장 공간 확인');
  }
  function nextWave() {
    if (!nextArtReady()) return;
    hardware(); sim.next();
    backToFight(); audio.music(sim.waveDef().boss ? 'boss' : 'fight');
  }

  var handlers = {
    start: function (confirmed) { openRun(false, confirmed === true); },
    endless: function (confirmed) { openRun(false, confirmed === true, 'endless'); },
    continueRun: function () { openRun(true); },
    saveRun: saveRun,
    // 저장 칸과 파일은 다른 창이 진행 중이 아닐 때만 하던 판을 덮는다
    claimRun: function (o) { claim(o.run, o.busy); },
    releaseRun: function () { if (mode === 'title') releaseRun(); },
    slotsLoaded: function (o) { // 칸은 하던 판만, 파일은 저장 전체가 바뀐다
      if (!o || o.type !== 'file') return openRun(true);
      save = PG.Save.load(); PG.Settings.init(save); applySettings(); audio.hold(false); home();
    },
    trade: function (id) { return run.buy(sim, id); },
    betweenTrade: function (id) { if (mode !== 'upgrades' || !sim || sim.state !== 'between' || !['ward', 'max_hp'].includes(id)) return false; return run.buy(sim, id); },
    betweenSkip: function () { if (mode === 'upgrades' && sim && sim.state === 'between') nextWave(); },
    openBox: function () {
      if ((mode !== 'fight' && !(mode === 'upgrades' && sim && sim.state === 'between')) || !sim.openBox()) return false;
      showBoxState(); return true;
    },
    chestTake: function (o) {
      if (mode !== 'chest' || !sim.take(o.i, o.swap)) return false;
      audio.play('cardPick'); showBoxState(); return true;
    },
    chestSkip: function () { if (mode !== 'chest' || sim.skip() === false) return false; audio.play('click'); showBoxState(); return true; },
    evolve: function (o) {
      if (mode !== 'pause' || sim.state === 'chest') return false; // 상자를 고르는 중에 재료가 바뀌면 후보가 낡는다
      var opt = PG.Evolve.options(sim).find(function (x) { return x.kind === o.kind && x.id === o.id; });
      if (!opt || !PG.Evolve.apply(sim, opt)) return false;
      if (!saveRun()) ui.saveError('저장 실패 · 공간과 권한 확인 후 다시 일시정지');
      return true;
    },
    pick: function (id) {
      if (mode !== 'cards') return;
      hardware();
      if (!sim.pick(id)) return;
      saveRun(); say.left = 0; audio.play('cardPick'); mode = 'fight'; ui.screen('fight', {}); audio.music(sim.waveDef().boss ? 'boss' : 'fight');
    },
    vaccine: function () { return mode === 'fight' && sim.useVaccine(); },
    oc: function (id) { audio.unlock(); if (mode === 'fight' && sim.state === 'fight') sim.overclock(id); },
    repair: function () { audio.unlock(); if (mode !== 'fight' || !sim.repairInfo) return false; var info = sim.repairInfo(); return info.ok ? (info.mode === 'buy' ? run.buy(sim, 'repair') : sim.repairNow()) : false; },
    autoSet: function (id) { var a = sim.autoMain; if (!a || !sim.setAutoMain) return; var on = id === 'on' ? true : id === 'off' ? false : a.on, reserve = id === 'on' || id === 'off' ? a.reserve : Number(id); var previous = save.autoMain; save.autoMain = { on: on, reserve: reserve }; if (!PG.Save.store(save)) { save.autoMain = previous; return false; } sim.setAutoMain(on, reserve); saveRun(); return true; },
    speed: function () { if (mode === 'fight' || mode === 'cards') { speed = speed === 1 ? 2 : 1; audio.play('click'); } },
    advance: function () {
      if (mode !== 'choice') return;
      if (sim.choice && sim.choice.skin && PG.Save.unlockCoreSkin(save, sim) === false) return ui.saveError('코어 색 저장 실패 · 저장 공간 확인');
      if (!sim.advance()) return;
      saveRun();
      showBetween(true);
    },
    continueUpgrade: function () {
      if (mode === 'upgrades' && sim && sim.state === 'between') nextWave();
    },
    retreat: function () { if (mode !== 'choice' || !sim.retreat()) return; bank(); mode = 'fight'; ui.screen('fight', {}); },
    pause: function () { if ((mode === 'fight' || mode === 'stageIntro') && sim.state === 'fight') { if (mode === 'stageIntro') closeIntro(); mode = 'pause'; var saved = saveRun(); ui.screen('pause', { save: save, sim: sim }); if (!saved) ui.saveError('저장 실패 · 공간과 권한 확인 후 다시 일시정지'); audio.play('click'); audio.hold(true); } },
    resume: function () {
      if (mode !== 'pause') return;
      if (sim.state === 'between') showBetween(true);
      else { mode = sim.state; ui.screen(mode, { sim: sim, offer: sim.offer, save: save }); }
      say.on = false; if (say.left > 0 && !say.mark) show();
      audio.play('click'); audio.hold(false); last = performance.now();
    },
    restart: function () { openRun(false, false, sim && sim.diff); },
    quit: function () { if (!window.confirm('진행 중인 판을 끝내고 그만두기?')) return; if (bank() === false) return ui.saveError('데이터 칩 정산 실패'); home(); },
    home: function () { if (sim && !ended) saveRun(); if (mode === 'upgrades' && back === 'result') { back = 'title'; } home(); },
    upgrades: function () { back = mode; PG.Save.store(save); save.offlineChips = 0; mode = 'upgrades'; ui.screen('upgrades', { save: save, inRun: false }); audio.play('click'); },
    buy: function (id) {
      var cost = PG.Hardware.cost(id, (save.hw && save.hw[id]) || 0);
      var ok = PG.Hardware.buy(save, id);
      audio.play(ok ? 'buy' : 'deny');
      if (ok) {
        if (sim && !ended && sim.state === 'between' && sim.runSpentChips != null) { sim.runSpentChips += cost; saveRun(); }
        if (id === 'cooling') changedCooling();
        ui.screen('upgrades', { save: save, sim: sim, inRun: !!(sim && sim.state === 'between'), bought: id });
      }
      return ok;
    },
    startWeapon: function (id) {
      var old = save.startWeapon; save.startWeapon = id;
      if (PG.Save.store(save)) return true;
      save.startWeapon = old; return false;
    },
    diff: function (id) {
      var open = save.diff && Array.isArray(save.diff.open) ? save.diff.open : ['easy'];
      if (!open.includes(id)) return false;
      var old = save.diff;
      save.diff = Object.assign({}, old || { open: ['easy'] }, { last: id });
      if (PG.Save.store(save)) return true;
      save.diff = old; return false;
    },
    refund: function () {
      var ok = PG.Hardware.refund(save);
      if (ok) {
        if (sim && !ended && sim.state === 'between') {
          hardware();
          if (sim.runSpentChips != null) sim.runSpentChips = 0;
          saveRun();
        }
        changedCooling();
      }
      return ok;
    },
    hardwareAuto: function (id) { if (!Object.hasOwn(save.auto, id) || !save.hw[id]) return false; var old = save.auto; save.auto = Object.assign({}, old); save.auto[id] = !save.auto[id]; if (!PG.Save.store(save)) { save.auto = old; return false; } return true; },
    debug: function () { if (new URLSearchParams(location.search).get('debug') === '1') debug = !debug; },
    mute: function () { var m = !PG.Settings.get('muted'); if (PG.Settings.set('muted', m)) audio.setMute(m); return PG.Settings.get('muted'); },
    setting: function (k) {
      if (k === 'muted') audio.setMute(PG.Settings.get('muted'));
      if (k === 'music' || k === 'effects') audio.setVolumes(PG.Settings.get('music'), PG.Settings.get('effects'));
      if (k === 'damage' && !PG.Settings.get('damage')) fx.pops.length = 0;
      if (k === 'shake') { fx.feel.shake = PG.Settings.get('shake'); if (ui) ui.setShake(PG.Settings.get('shake')); }
      if (k === 'flash') fx.setFlash(PG.Settings.get('flash'));
      if (k === 'keys') ui.refreshKeys();
      if (k === 'fullscreen') {
        var on = PG.Settings.get('fullscreen');
        function failed() { PG.Settings.set('fullscreen', !!document.fullscreenElement); var input = ui.dialog && ui.dialog.querySelector('[data-setting=fullscreen]'); if (input) input.checked = !!document.fullscreenElement; ui.saveError('전체화면 변경 실패 · 다시 시도'); }
        if (on && !document.documentElement.requestFullscreen) { failed(); return; }
        var p = on ? document.documentElement.requestFullscreen() : document.fullscreenElement ? document.exitFullscreen() : null;
        if (p) p.catch(failed);
      }
    },
    flash: function (v) {
      if (v && PG.Settings.set('flash', v)) handlers.setting('flash');
      return fx.flashMode;
    },
    reset: function () {
      claim(function () {
        var fresh = PG.Save.reset(save), undo = save.backupFailed ? null : PG.Slots.clearAll();
        if (!undo || !PG.Save.store(fresh) || !run.clear()) {
          if (undo) undo();
          if (!sim) releaseRun();
          alert('기록 초기화 실패 · 저장 공간 확인 필요'); return;
        }
        save = fresh; PG.Settings.init(save); sim = null; audio.hold(false); home();
      });
    },
    sfx: function (n) { audio.play(n); }
  };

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
      case 'oc': A.play({ rapid_fire: 'ocRapid', firewall: 'ocFirewall', repair: 'ocRepair', cooling: 'ocCooling' }[ev.id]); if (ev.id === 'cooling' && ev.auto) ui.autoCooling(); break;
      case 'ocDeny': A.play('deny'); break;
      case 'overheat': A.play('overheat'); break;
      case 'wave': A.play('wave'); if (ev.boss) A.music('boss'); break;
      case 'waveClear': if (!sim.waveDef(ev.n).boss) A.play('win', { gain: 0.5 }); break; // 마지막은 결과 화면에서 한 번만
      case 'cards': A.music('cards'); A.play('cardShow'); break;
      case 'chest': A.play('unlock', { gain: 0.6, pitch: ev.n }); break;
      case 'chestGot': if (ev.items.length) A.play('gold', { gain: 0.6, pitch: 4 }); break;
      case 'chestOffer': A.play('cardShow'); A.duck(0.4, 0.6); break;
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
  var picked = null, closeIntro = null;
  function stageIntro(wave) {
    if (mode !== 'fight' || !wave || wave % PG.STAGE_LEN || wave >= (sim.mainWaves || PG.MAIN_WAVES)) return;
    mode = 'stageIntro'; acc = 0;
    if (ui.rm && fx.stage) { fx.stage.a = fx.stage.want(sim); fx.stage.b = null; fx.stage.mode = 0; fx.stage.t = 0; }
    closeIntro = ui.stageIntro(PG.place(wave, sim.diff, sim.mainWaves), PG.BG_BUNDLE && PG.BG_BUNDLE['s' + (Math.floor(wave / PG.STAGE_LEN) + 1)], function () { if (mode === 'stageIntro') { mode = 'fight'; last = performance.now(); } });
  }
  function banner(ev) {
    var powerLevel = typeof sim.dropRate === 'function' ? sim.picks : Math.min(sim.picks, PG.POWER.length - 1);
    if (ev.t === 'wave') stageIntro(ev.n);
    if (ev.t === 'pick') picked = PG.card(ev.id);
    if (ev.t === 'wave' && picked) {
      ui.banner({ title: PG.place(ev.n, sim.diff, sim.mainWaves).text + ' · 화력 ' + powerLevel + '단계', kind: 'wave' });
      picked = null;
      return;
    }
    var root = sim.boss && sim.boss.type === 'rootkit_boss', zero = sim.boss && sim.boss.type === 'zero_day_boss';
    if (ev.t === 'wave') ui.banner({ title: PG.place(ev.n, sim.diff, sim.mainWaves).text, kind: 'wave' });
    else if (ev.t === 'bossSpawn' && root) ui.banner({ title: '경고 · 루트킷', kind: 'boss' });
    else if (ev.t === 'bossHide' && (told.hide = (told.hide || 0) + 1) < 3) ui.banner({ title: '은신', kind: 'boss' });
    else if (ev.t === 'trace') ui.banner({ title: '추적 성공', kind: 'clear' });
    else if (ev.t === 'bossPhase' && root) ui.banner(ev.phase === 1 ? { title: '뿌리 내리기', kind: 'boss' } : { title: '중력 우물', kind: 'boss' });
    else if (ev.t === 'bossSpawn' && zero) ui.banner({ title: '경고 · 제로데이', kind: 'boss' });
    else if (ev.t === 'bossPhase' && zero) ui.banner(ev.phase === 1 ? { title: '능력 탈취', kind: 'boss' } : { title: '태양풍 호출', kind: 'boss' });
    else if (ev.t === 'bossAttack' && ev.kind === 'steal') ui.banner({ shield: { title: '훔침 · 보호막', kind: 'boss' }, mirror: { title: '훔침 · 거울', kind: 'boss' }, bomb: { title: '훔침 · 시한 폭탄', kind: 'boss' } }[ev.what]);
    else if (ev.t === 'bossSpawn' && sim.boss && sim.boss.type === 'lovebug_boss') ui.banner({ title: '경고 · 러브버그', kind: 'boss' });
    else if (ev.t === 'bossPhase' && sim.boss && sim.boss.type === 'lovebug_boss') ui.banner({ title: '러브버그', kind: 'boss' });
    else if (ev.t === 'bossSpawn' && sim.boss && sim.boss.type === 'chernobyl_boss') ui.banner({ title: '경고 · 체르노빌', kind: 'boss' });
    else if (ev.t === 'bossPhase' && sim.boss && sim.boss.type === 'chernobyl_boss') ui.banner({ title: '체르노빌', kind: 'boss' });
    else if (ev.t === 'bossSpawn' && sim.boss && sim.boss.type === 'stuxnet_boss') ui.banner({ title: '경고 · 스턱스넷', kind: 'boss' });
    else if (ev.t === 'bossPhase' && sim.boss && sim.boss.type === 'stuxnet_boss') ui.banner({ title: '스턱스넷', kind: 'boss' });
    else if (ev.t === 'bossSpawn' && sim.boss && sim.boss.type === 'wannacry_boss') ui.banner({ title: '경고 · 워너크라이', kind: 'boss' });
    else if (ev.t === 'bossPhase' && sim.boss && sim.boss.type === 'wannacry_boss') ui.banner({ title: '워너크라이', kind: 'boss' });
    else if (ev.t === 'bossSpawn' && sim.boss && sim.boss.type === 'slammer_boss') ui.banner({ title: '경고 · 슬래머', kind: 'boss' });
    else if (ev.t === 'bossPhase' && sim.boss && sim.boss.type === 'slammer_boss') ui.banner({ title: '슬래머', kind: 'boss' });
    else if ((ev.t === 'bossSpawn' || ev.t === 'bossPhase') && sim.boss && /^(codered|conficker|mirai)_boss$/.test(sim.boss.type)) {
      var def = PG.ENEMIES[sim.boss.type];
      ui.banner({ title: (ev.t === 'bossSpawn' ? '경고 · ' : '') + def.name, kind: 'boss' });
    }
    else if (ev.t === 'bossSpawn' && sim.boss && sim.boss.type === 'ransom_boss') ui.banner({ title: '경고 · 랜섬웨어', kind: 'boss' });
    else if (ev.t === 'bossPhase' && sim.boss && sim.boss.type === 'ransom_boss') ui.banner(ev.phase === 1 ? { title: '버튼 암호화', kind: 'boss' } : { title: '돌진', kind: 'boss' });
    else if (ev.t === 'bossSpawn' || ev.t === 'bossPhase') { var id = (sim.boss && sim.boss.type) || ev.type, name = PG.ENEMIES[id] && PG.ENEMIES[id].name || id || '보스'; ui.banner({ title: (ev.t === 'bossSpawn' ? '경고 · ' : '') + name, kind: 'boss' }); }
    else if (ev.t === 'waveClear' && !sim.waveDef(ev.n).boss) ui.banner({ title: '방어 성공', kind: 'clear' });
    else if (ev.t === 'lastStand') ui.banner({ title: '비상 차단', kind: 'clear' });
    else if (ev.t === 'revive') ui.banner({ title: '백업 복구', kind: 'clear' });
    else if (ev.t === 'solarWarn') ui.banner({ title: '태양풍 ' + '→↘↓↙←↖↑↗'.charAt(Math.round(Math.atan2(-ev.x * view.ux - ev.y * view.uy, ev.y * view.ux - ev.x * view.uy) / Math.PI * 4 + 8) % 8), sub: ev.left + '초', kind: 'warn' });
    else if (ev.t === 'overheat') ui.banner({ title: '과열', kind: 'warn' });
  }
  // 처음 두 판 동안의 짧은 안내. 한 번에 하나만 띄우고, 더 급한 것(p가 큰 것)만 앞의 글을 밀어낸다
  var say = { id: '', p: 0, left: 0, on: false, mark: false }, told = {}, mark = 0, tapped = false;
  function show() { say.on = true; ui.hint(say.id ? { id: say.id, sec: say.left } : null); }
  function tell(h, p) { if (say.left > 0 && p <= say.p) return false; say.id = h.id || ''; say.mark = !!h.mark; say.p = p; say.left = h.sec; show(); return true; }
  // 그 적이 있는 자리를 누르면 전장이 눌리는지(단추에 가린 적은 눌러도 잡히지 않는다)
  function reachable(e) { var p = R.toScreen(e.b.x, e.b.y); return document.elementFromPoint(p.x, p.y) === canvas; }
  function hush() { if (say.left > 0) { say.left = 0; say.on = false; ui.hint(null); } }
  function watch(ev) {
    if (ev.t === 'bossAttack' && ev.kind === 'dash' && usable('firewall')) tell({ id: 'firewall', sec: 1.6 }, 4);
    if (ev.t === 'oc' && ev.id === say.id) hush();
    if (rookie && ev.t === 'bossSpawn') tell({ id: 'firewall', sec: 4 }, 3);
  }
  // 사건이 아니라 때를 보고 띄우는 안내: 적 누르기(1웨이브), 지금 눌러야 할 오버클럭(처음 두 판의 모든 웨이브)
  function guide(s, rdt) {
    say.left -= rdt; if (!(say.left > 0)) say.on = false;
    if (!rookie) { mark = 0; return; }
    if (!told.focus && s.wave === 0) {
      if (tapped) { told.focus = true; mark = 0; hush(); tell({ sec: 2.2 }, 1); }
      else if (told.mark && s.waveTime > told.mark + 10.7) { told.focus = true; mark = 0; if (say.mark) hush(); }
      else if (s.waveTime > 1.8) {
        var l = s.enemies, m = null, d, bd = 0, i;
        for (i = 0; i < l.length; i++) { if (l[i].dead || Math.abs(l[i].b.x) > C.WALL_X || Math.abs(l[i].b.y) > C.WALL_Y) continue; d = l[i].id === mark ? Infinity : Math.hypot(l[i].b.x, l[i].b.y); if (d > bd && reachable(l[i])) { bd = d; m = l[i]; } }
        mark = m ? m.id : 0; // 표시한 적이 죽거나 단추에 가리면 누를 수 있는 가장 먼 적으로 옮긴다
        if (m && !told.mark && tell({ mark: true, sec: 8 }, 1)) told.mark = s.waveTime; // 누를 수 있는 적이 나올 때까지 기다린다
        // 가리킬 적이 없는 동안에는 글도 감춘다
        if (say.mark && say.left > 0 && !!m !== say.on) { if (m) show(); else { say.on = false; ui.hint(null); } }
      }
      return;
    }
    mark = 0;
    var a = s.advise(); // 같은 단추는 9초에 한 번만 권한다
    if (a && a.why !== 'dash' && a.id !== 'trace' && !s.ocAuto(a.id) && !(s.time - told[a.id] < 9) && tell({ id: a.id, sec: 4 }, a.id === 'repair' || a.id === 'firewall' ? 3 : 2)) told[a.id] = s.time;
  }
  function usable(id) { var o = sim.oc[id]; return !(o.cd > 0) && !(o.locked > 0) && !(sim.overheat > 0 && id !== 'cooling'); }
  function drain(s, loud) {
    var l = s.events;
    for (var i = 0; i < l.length; i++) { if (loud && s === sim && l[i].t === 'stageClear') { if (PG.Save.unlockCoreSkin(save, sim) === false || (sim.state === 'won' ? bank() : run.bank(sim, save)) === false) ui.saveError('데이터 칩 정산 실패 · 저장 공간 확인'); } fx.event(l[i], s); fx.foeEvent(l[i], s); view.armEvent(l[i]); if (loud) { watch(l[i]); sfx(l[i]); ui.event(l[i], s); banner(l[i]); } }
    l.length = 0;
  }

  // 배속 = 한 화면에서 도는 step 수. 히트스탑 = 실제 시간만큼 step을 미루는 것. 둘 다 step 결과는 바꾸지 않는다.
  function advance(s, rdt, rate, loud) {
    var use = rdt, n = 0, max = Math.ceil(6 * Math.max(1, rate)), t0 = performance.now();
    if (fx.stop > 0 && !noStop) { var h = Math.min(fx.stop, use); fx.stop -= h; use -= h; }
    if (fx.slowmo > 0) { fx.slowmo -= rdt; rate = Math.min(rate, 1) * (noStop ? 1 : fx.slowRate); }
    var g = use * rate; acc += g;
    while (acc >= DT && n < max && (use > 0 || noStop)) {
      var wave = s.wave;
      s.step(); acc -= DT; n++; drain(s, loud);
      if (loud && (s.state !== 'fight' || wave !== s.wave)) saveRun();
      if (mode === 'stageIntro' || fx.stop > 0 && !noStop) break; // 남은 몫은 멈춤이 풀린 뒤에 돈다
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
      else if (mode === 'title' || mode === 'upgrades' && !sim) { feedDemo(); gdt = advance(s, rdt, 1, false); if (s.state !== 'fight') { if (s.state === 'cards') s.pick(s.offer[0]); else if (s.state === 'chest') s.skip(); else if (s.state === 'between') s.next(); else if (s.state === 'choice') s.advance(); else newDemo(); } }
      else if (['cards', 'chest', 'choice', 'result', 'upgrades'].indexOf(mode) >= 0) { gdt = rdt * (mode === 'chest' ? 0 : mode === 'cards' ? 0.5 : 0.6); if (gdt) settle(s, gdt); drain(s, mode !== 'result' && mode !== 'upgrades'); }
      if (mode === 'fight') {
        if (s.state === 'fight' && now >= nextSave) saveRun();
        flow(s, rdt);
      }
      if (mode === 'upgrades' && sim && sim.state === 'between' && waitingForArt) nextArtReady();
      var t1 = performance.now();
      var fgdt = fx.stop > 0 && !noStop ? Math.max(gdt, rdt * 0.06) : gdt; // 멈춤이 막 걸린 화면에서도 이미 돈 규칙만큼은 이펙트가 늙는다
      fx.update(mode === 'pause' ? 0 : fgdt, mode === 'pause' || mode === 'stageIntro' && ui.rm ? 0 : rdt, s);
      view.mark = sim && (mode === 'fight' || mode === 'pause') ? mark : 0;
      if (view.coreSkin !== save.coreSkin) {
        var skin = PG.coreSkin(save.coreSkin), rgb = skin && parseInt(skin.color.slice(1), 16);
        view.coreSkin = save.coreSkin;
        view.coreColor = skin && [(rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255];
      }
      view.draw(s, mode === 'fight' || mode === 'title' || mode === 'upgrades' && !sim || mode === 'pause' ? Math.min(1, acc / DT) : 1, mode === 'pause' ? 0 : fgdt, mode === 'stageIntro' && ui.rm ? 0 : rdt);
      drawMs += (performance.now() - t1 - drawMs) * 0.1;
      if (sim) audio.follow(sim); // 음악이 단·웨이브·적·연속 처치·보스를 따라간다
    }
    hudState.speed = speed; hudState.muted = PG.Settings.get('muted'); hudState.debug = debug; hudState.fps = fps; hudState.objects = objects(s); hudState.gpu = R.info.gpu; hudState.res = R.info.w + '×' + R.info.h; hudState.particles = fx.alive;
    ui.hud(s, hudState);
  }
  // 카드·결과 화면 뒤에서도 파편은 마저 떨어진다
  function settle(s, dt) { var w = s.world; if (w._stepDebris) { w._first = true; w._stepDebris(Math.min(dt, 1 / 60)); } }
  function objects(s) { if (!s) return 0; var a = s.world.stats; return (a.bodies || 0) + (a.shots || 0) + (a.debris || 0); }

  // 판의 상태 변화: 카드·결과 화면은 여운을 둔 뒤 띄운다
  function flow(s, rdt) {
    if (s.state === 'fight') { wait = 0; if (ui.hint) guide(s, rdt); return; }
    wait += rdt * (noStop ? 6 : 1);
    if (s.state === 'chest' && wait > 0.12) { wait = 0; mode = 'chest'; ui.screen('chest', { sim: s }); }
    else if ((s.state === 'between' || s.state === 'cards') && wait > 0.12) {
      PG.Loader.stage(s.wave + 1, s.diff); if (s.state === 'cards' && !artReady(s.wave + 1)) { if (wait > 0.5) ui.load({ next: PG.Loader.stat(s.wave + 1) }); return; }
      ui.load(null);
      if (s.state === 'between') showBetween(true);
      else { wait = 0; mode = s.state; ui.screen(mode, { offer: s.offer, sim: s }); }
    }
    else if (s.state === 'choice' && wait > 0.9) { mode = 'choice'; wait = 0; ui.screen('choice', { sim: s, save: save }); audio.music('choice'); audio.play('win'); }
    else if (s.state === 'won' && wait > 1.1 || s.state === 'lost' && wait > 1.9) { wait = 0; result(); }
  }

  addEventListener('resize', function () { if (ui) resize(); });
  addEventListener('orientationchange', function () { setTimeout(function () { if (ui) resize(); }, 250); }); // 돌린 직후에는 크기가 덜 바뀌어 있을 때가 있다
  // 휴대폰: 두 번 눌러 확대, 두 손가락 확대, 당겨서 새로 고침, 길게 누르기 메뉴를 막는다
  ['contextmenu', 'dblclick', 'gesturestart', 'selectstart', 'dragstart'].forEach(function (n) { addEventListener(n, function (e) { e.preventDefault(); }); });
  addEventListener('touchmove', function (e) { if (e.cancelable && !e.target.closest('input, .pts, .r-pt, .blades, .settings')) e.preventDefault(); }, { passive: false });
  // 그래픽이 끊기면 멈추고, 돌아오면 이어 한다
  canvas.addEventListener('webglcontextlost', function () { if (!ui) return; handlers.pause(); $('boot').querySelector('b').textContent = '화면 복구 중'; $('boot').className = 'plain'; });
  canvas.addEventListener('webglcontextrestored', function () { if (!ui) return; $('boot').className = 'off'; resize(); last = performance.now(); });
  // 다른 탭에서 저장이 바뀌면 다시 읽어 서로 덮어쓰지 않는다
  addEventListener('storage', function (e) {
    if (PG.Save.temporary) return;
    if (e.key === run.key) {
      if (sim && !ended && !run.owns(sim)) home();
      else if (mode === 'title' && !queued) ui.screen('title', { save: save });
      return;
    }
    if (e.key !== C.SAVE_KEY || !e.newValue) return;
    var n; try { n = JSON.parse(e.newValue); } catch (x) { return; }
    adopt(n);
    if (ui && (mode === 'title' || mode === 'upgrades')) ui.screen(mode, { save: save, sim: sim, inRun: !!(sim && sim.state === 'between') });
  });
  // 저장소의 값을 이 창으로 옮긴다
  function adopt(n) {
    if (!n || !n.up || typeof n.chips !== 'number') return;
    // 여기서 다시 저장하면 두 탭이 서로를 끝없이 깨우므로 값만 옮긴다
    var held = PG.Save.heldSkin(save, n);
    ['chips', 'best', 'bossBest', 'coreSkin', 'score', 'runs', 'wins', 'mute', 'vol', 'flash', 'lastSeen', 'autoMain', 'hw', 'spent', 'auto', 'firstS', 'firstClear', 'firstBy', 'diff', 'endlessBest', 'endlessBossBest', 'endlessFrom', 'endlessBy', 'ledger', 'waveCredits', 'closedRuns', 'wonRuns', 'startWeapon', 'settings', 'signatureDB', 'signatureProgress'].forEach(function (k) { if (n[k] !== undefined) save[k] = n[k]; });
    PG.Settings.init(save);
    save.coreSkin = Math.max(save.coreSkin, held);
    PG.UPGRADES.forEach(function (u) { save.up[u.id] = n.up[u.id] || 0; });
    if (sim && sim.setAutoMain && n.autoMain) sim.setAutoMain(save.autoMain.on, save.autoMain.reserve);
    applySettings();
  }
  // 잠든 창과 뒤로 가기로 돌아온 창은 storage 사건을 못 받는다. 쓰기 전에 다시 읽는다
  function reread() {
    if (PG.Save.temporary || save.backupFailed) return;
    try { adopt(JSON.parse(PG.Save.database.getItem(C.SAVE_KEY))); } catch (e) {}
  }
  addEventListener('pageshow', function (e) { if (e.persisted) comeBack(); });
  canvas.addEventListener('pointerdown', function (e) {
    audio.unlock(); if (mode !== 'fight' || !sim) return;
    var p = R.toWorld(e.clientX, e.clientY);
    if (compact && (Math.abs(p.x) > C.WALL_X + 90 || Math.abs(p.y) > C.WALL_Y + 90)) return; // 전장 밖(계기판)을 눌러 표적이 풀리지 않게
    if (sim.focus(p.x, p.y, Math.max(34, (e.pointerType === 'touch' ? 24 : 20) / R.viewScale()))) tapped = true; // 손가락은 지름 48px 안의 적을 잡는다
  });
  var restoreFullscreen = PG.Settings.get('fullscreen');
  addEventListener('pointerdown', function () {
    audio && audio.unlock();
    restoreScreen();
  }, { capture: true });
  function restoreScreen() {
    if (!restoreFullscreen) return;
    restoreFullscreen = false;
    if (PG.Settings.get('fullscreen') && !document.fullscreenElement) handlers.setting('fullscreen');
  }
  addEventListener('keydown', function () { audio && audio.unlock(); restoreScreen(); }, { capture: true });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (PG.Settings.get('autoPause')) leave(); else saveRun(); last = performance.now(); return; }
    comeBack();
  });
  // 돌아온 창: 저장소를 다시 읽고, 그 사이 다른 창이 가져간 판이면 첫 화면으로 간다
  function comeBack() {
    reread();
    if (sim && !ended) claim(function () { if (!run.owns(sim)) home(); else if (ui && mode === 'upgrades') ui.screen('upgrades', { save: save, sim: sim, inRun: sim.state === 'between' }); });
    else if (ui && (mode === 'title' || mode === 'upgrades')) { PG.Save.store(save); ui.screen(mode, { save: save, sim: sim, inRun: !!(sim && sim.state === 'between') }); }
    last = performance.now();
  }
  function leave() {
    if ((mode === 'fight' || mode === 'stageIntro') && sim.state === 'fight' && PG.Settings.get('autoPause')) handlers.pause();
    else saveRun();
    releaseRun();
  }
  addEventListener('beforeunload', saveRun);
  addEventListener('pagehide', leave);

  boot();
})(globalThis.PG = globalThis.PG || {});
