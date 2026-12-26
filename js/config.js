/* 패킷 가드 — 공용 상수, 글, 숫자. 밸런스 숫자는 전부 여기에 둔다. */
(function (PG) {
  'use strict';

  PG.C = {
    // 월드는 하나다: 벽·스폰·사거리·속도는 화면 크기와 상관없이 같다. 다른 파일은 숫자를 다시 적지 않고 이 값에서 잰다
    WALL_X: 1215, WALL_Y: 594,       // 전장 벽 안쪽 면 (±)
    // PC 카메라(배율은 PG.viewScale). 1920x1080까지는 방이 다 보이게 맞추고, 창이 더 크면 확대하지 않고 더 넓게 보여 준다
    VIEW_W: 2880, VIEW_H: 1620,      // 어떤 PC 창에서도 보이는 영역(월드 단위). 방과 그 둘레의 랙, HUD 자리
    VIEW_PX: 1,                      // 월드 1단위가 이 CSS 픽셀을 넘게 확대하지 않는다
    VIEW_MAX_W: 3200,                // 보이는 너비가 여기에 닿으면 그때부터만 창을 따라 확대한다
    CAM_Y: 40,                       // 카메라 중심 y (아래 HUD 자리 때문에 살짝 내린다)
    PHONE_BODY: 1.3,                 // 휴대폰에서 본체·적·탄의 그림만 키우는 배수(맞는 판정은 그대로). 지금 값은 R.body
    DT: 1 / 60, SUBSTEPS: 2,         // 고정 시간 간격
    SAVE_KEY: 'packet-guard.save.v1'
  };

  // PC 창 w x h(css px)에서 월드 1단위가 몇 픽셀인지
  PG.viewScale = function (w, h) {
    var C = PG.C, fit = Math.min(w / C.VIEW_W, h / C.VIEW_H);
    return Math.min(fit, Math.max(Math.min(C.VIEW_PX, 1920 / C.VIEW_W), w / C.VIEW_MAX_W));
  };

  // 충돌 그룹 비트
  PG.G = { ENEMY: 1, CORE: 2, BARRIER: 4, BOSS: 8, CIPHER: 16 };

  PG.CORE = {
    hp: 100, r: 62,
    damage: 10, fireRate: 3.2, shotSpeed: 1150, shotR: 7,
    crit: 0.08, critMul: 2.0, range: 1485,                      // 방 구석까지 닿는다
    knock: 70,                       // 한 발이 주는 충격량
    mount: 80                        // 포탑이 도는 레일 반지름
  };

  // acc: 조종 힘 한도(작을수록 오래 밀려남), back/rest2: 들이받은 뒤 튕기는 속도와 쉬는 시간, circle: 맴도는 시간, aim: 조준 우선순위(작을수록 먼저)
  PG.ENEMIES = {
    spam_bot:   { name: '스팸 봇',     hp: 8,  speed: 135, r: 20, mass: 1,   dmg: 1.5,  gold: 0.5, armor: 0, rest: 0.75, acc: 620, back: 330, rest2: 0.9, circle: 4.5, aim: 0 },
    bug_worm:   { name: '버그 웜',     hp: 30,  speed: 95,  r: 26, mass: 1.7, dmg: 4,  gold: 2,  armor: 0, rest: 0.85, acc: 480, back: 380, rest2: 1.2, split: 3, aim: 0 },
    bug_mini:   { name: '버그 조각',   hp: 6,   speed: 150, r: 14, mass: 0.6, dmg: 1.5,  gold: 0.5, armor: 0, rest: 0.95, acc: 700, back: 380, rest2: 0.8, circle: 3.5, aim: 20, sheet: 'bug_worm' },
    crawler:    { name: '크롤러',      hp: 34,  speed: 80,  r: 26, mass: 1.6, dmg: 4,  gold: 3,  armor: 0, rest: 0.5,  acc: 420, back: 260, rest2: 1.0, aim: -170, range: 380, pingEvery: 2.4, pingSpeed: 330, pingDmg: 3, windup: 0.42 },
    ddos_tank:  { name: 'DDoS 탱커',   hp: 170, speed: 44,  r: 46, mass: 9,   dmg: 12, gold: 10, armor: 3, rest: 0.25, acc: 260, back: 150, rest2: 1.6, aim: 30 },
    cipher:     { name: '암호 블록',   hp: 45,  speed: 0,   r: 24, mass: 2.5, dmg: 1.8,  gold: 2,  armor: 2, rest: 0.6,  acc: 700, aim: 900, block: true },
    ransom_boss:{ name: '랜섬웨어',    hp: 30000,speed: 34,  r: 110,mass: 60,  dmg: 5, gold: 120,armor: 2, rest: 0.2,  acc: 420, aim: -60, boss: true },
    // 스테이지 2. hold: 코어와 두는 거리, stay: 거기 머무는 시간(초), aura: 보호막 나눠 주기, shards: 둘레를 도는 조각, pull: 탄을 끌어당기는 힘
    trojan:     { name: '트로이 목마', hp: 150, speed: 58,  r: 40, mass: 8,   dmg: 9,  gold: 8,  armor: 1, rest: 0.3,  acc: 320, back: 170, rest2: 1.5, aim: 60, hold: 330, stay: 16, aura: { r: 270, every: 3.4, windup: 0.5, amount: 20, max: 7 } },
    fork_bomb:  { name: '포크 폭탄',   hp: 75,  speed: 66,  r: 30, mass: 3.2, dmg: 9,  gold: 5,  armor: 0, rest: 0.5,  acc: 420, back: 240, rest2: 1.2, aim: 10, shards: 6, orbit: 66, spin: 2.6, fork: 3.2 },
    fork_shard: { name: '포크 조각',   hp: 7,   speed: 165, r: 13, mass: 0.5, dmg: 1.6, gold: 1, armor: 0, rest: 0.95, acc: 760, back: 380, rest2: 0.8, circle: 2.6, aim: 25 },
    cryptojacker:{ name: '크립토재커', hp: 230, speed: 46,  r: 42, mass: 12,  dmg: 11, gold: 12, armor: 2, rest: 0.25, acc: 300, back: 150, rest2: 1.6, aim: 20, hold: 300, stay: 18, pull: { r: 300, acc: 5200, every: 5, on: 2.2, boost: 2.2 } },
    root_node:  { name: '뿌리',        hp: 34,  speed: 0,   r: 18, mass: 1.6, dmg: 2,  gold: 1,  armor: 0, rest: 0.4,  acc: 900, aim: 900, block: true, sheet: 'fork_shard' },
    rootkit_boss:{ name: '루트킷',     hp: 360000,speed: 46,  r: 110,mass: 60,  dmg: 9, gold: 260,armor: 2, rest: 0.2,  acc: 460, aim: -60, boss: true }
  };
  PG.isBoss = function (type) { return /_boss$/.test(type); };
  PG.HURT_SRC = { ping: 'crawler', key: 'ransom_boss', shock: 'ransom_boss', cipher: 'ransom_boss', bug_mini: 'bug_worm', fork_shard: 'fork_bomb', root: 'rootkit_boss', root_node: 'rootkit_boss' }; // 코어를 때린 것 → 피해를 모을 적
  PG.HP_SPREAD = 0.4;                // 같은 적도 체력이 ±20% 다르다(공격력 한 칸 차이로 한 방·두 방이 확 갈리지 않게)
  PG.NO_CARD = { heal: 0.15, gold: 200 }; // 낼 카드가 없을 때 카드 대신 받는 것: 최대 체력의 몫과 골드
  PG.LIMIT = 130;                    // 동시에 있을 수 있는 적

  // 랜섬웨어. at: 이 체력 비율 아래로 내려가면 시작, hold: 코어와 두는 거리, every: 공격 간격(초), keys: 코어를 겨눈 핑 수
  PG.BOSS = {
    first: 1.5, windup: 0.65, dashWindup: 1.05, outro: 1.8, rageAt: 68, rageRamp: 45,
    ring: 178, blocks: 6, spin: 120, sway: 150,
    phases: [
      { at: 1,    hold: 430, every: 2.9, keys: 4, attacks: ['ring', 'summon', 'ring'] },
      { at: 0.66, hold: 390, every: 2.4, keys: 5, attacks: ['lock', 'summon', 'ring', 'ring'] },
      { at: 0.33, hold: 360, every: 2.0, keys: 6, attacks: ['dash', 'shock', 'ring', 'lock', 'dash', 'summon'] }
    ],
    keySpeed: 300, keyDmg: 10.5, lockTime: 9, summon: 8, dashSpeed: 620, shockR: 330, shockDmg: 8
  };

  // 루트킷. 국면마다 show초 동안 나와 싸우고 hide초 동안 숨는다(hide 0이면 숨지 않음). 숨은 동안은 조준도 피해도 안 되고 체력을 되찾는다.
  // 바닥 신호를 눌러 추적하면 그 자리에서 끌려 나와 exposed초 동안 피해를 expMul배로 받는다
  PG.ROOTKIT = {
    first: 1.4, windup: 0.65, outro: 1.8, rageAt: 80, rageRamp: 45, expMul: 1.6, exposed: 3, traceAfter: 0.5, signal: 0.9, emerge: 0.7, regen: 0.006, hideSpeed: 260,
    phases: [
      { at: 1,    hold: 420, show: 8,  hide: 6, every: 2.5, keys: 5, attacks: ['fan', 'spiral'] },
      { at: 0.66, hold: 430, show: 12, hide: 5, every: 2.3, keys: 6, attacks: ['root', 'fan', 'spiral', 'fan'] },
      { at: 0.33, hold: 390, show: 1e9, hide: 0, every: 2.2, keys: 6, attacks: ['pull', 'fan', 'root', 'spiral'] }
    ],
    keySpeed: 300, keyDmg: 36, ambush: 6,
    root: { chains: 3, nodes: 4, gap: 42, spread: 0.62, grow: 0.12, sway: 0.16 },           // 뿌리: 마디를 부수면 그 바깥이 끊어진다
    pull: { on: 3, r: 560, acc: 5200, catchR: 60, max: 16, dmg: 4, exposed: 2.6, drag: 420 }   // 끌어당겨 삼킨 탄을 핑으로 되쏘고, 그 뒤 잠깐 약해진다
  };

  // 카드 12장 (순서 = icons_cards 순서)
  PG.CARDS = [
    { id: 'dual_laser',       kind: 'atk', name: '듀얼 레이저',     desc: '포탑이 하나 더 붙어 두 줄기를 동시에 쏩니다', stat: '탄 2발 · 발당 75%' },
    { id: 'chain_emp',        kind: 'atk', name: '연쇄 EMP',        desc: '번개가 적에게서 적으로 튀며 잠깐 멈추게 합니다', stat: '3회 튕김' },
    { id: 'rail_packet',      kind: 'atk', name: '레일 패킷',       desc: '탄이 적을 뚫고 지나가고 벽에서 한 번 튕깁니다', stat: '관통 3 더하기 · 발당 125%' },
    { id: 'overload_burst',   kind: 'atk', name: '과부하 버스트',   desc: '치명타가 자주 나고, 치명타가 작은 폭발을 일으킵니다', stat: '치명타 확률 +20%p · 치명타 피해 +20%p' },
    { id: 'slow_sandbox',     kind: 'def', name: '슬로우 샌드박스', desc: '코어 둘레에 들어온 적을 격리해 느리고 약하게 만듭니다', stat: '이동 속도 -40% · 받는 피해 +15%' },
    { id: 'reflect_firewall', kind: 'def', name: '리플렉트 방화벽', desc: '회전하는 방화벽이 적의 핑을 되돌려 쏘고, 부딪힌 적을 튕겨 내며 태웁니다', stat: '반사 피해 5배 · 닿은 적 피해 40%' },
    { id: 'backup_bot',       kind: 'def', name: '자동 백업 봇',    desc: '백업 봇이 코어를 쉬지 않고 복구하고, 코어가 멈추면 한 번 백업에서 되살립니다', stat: '초당 체력 +3 · 체력 30%로 부활 1회' },
    { id: 'knockback_pulse',  kind: 'def', name: '넉백 펄스',       desc: '코어가 충격파를 내보내 날아오는 핑을 지우고 둘레의 적을 멀리 날립니다', stat: '4초마다 발동 · 피해 180%' },
    { id: 'gpu_mining',       kind: 'eco', name: 'GPU 마이닝',      desc: '처치 골드가 늘고, 남는 연산으로 더 빨리 쏩니다', stat: '골드 +25% · 발사 속도 +40%' },
    { id: 'proxy_drone',      kind: 'eco', name: '프록시 드론',     desc: '드론이 코어를 돌며 따로 사격합니다', stat: '보조 포탑 +1' },
    { id: 'hotfix',           kind: 'eco', name: '핫픽스',          desc: '즉시 식히고, 이번 판 동안 오버클럭을 써도 발열이 없습니다. 냉각은 적을 늦추는 데 쓰세요', stat: '발열 0 · 공격력 +20% · 재사용 -30%' },
    { id: 'zero_day',         kind: 'eco', name: '제로데이 패치',   desc: '장갑과 암호를 뚫고, 큰 적에게 처음 맞힌 탄은 반드시 치명타가 됩니다', stat: '보스·무거운 적 피해 +40% · 장갑 무시 · 블록 체력 절반' },
    // 스테이지 2부터(from) 나오는 것. need: 이 가운데 하나를 가져야 나온다, tier: 희귀도, pair: 함께면 좋은 것
    { id: 'swarm_drone',   kind: 'eco', from: 2, tier: 'rare', need: ['proxy_drone'], name: '드론 편대', desc: '드론이 셋으로 늘어 서로 다른 적을 맡습니다', stat: '드론 3대 · 발당 +30%' },
    { id: 'plasma_turret', kind: 'atk', from: 2, tier: 'rare', need: ['weapon_plasma_shotgun', 'evo_plasma_swarm'], name: '플라즈마 포탑', desc: '주포 탄이 맞은 자리에 불길을 남겨 뒤따르는 떼를 태웁니다', stat: '네 발마다 불길 2초' },
    { id: 'cryo_loop',     kind: 'def', from: 2, tier: 'rare', need: ['weapon_cryo_cannon', 'evo_shatter_rail'], name: '냉각 순환', desc: '주포와 드론의 탄에도 냉기가 실려 맞은 적이 얼어붙습니다', stat: '몇 발 맞으면 빙결' },
    { id: 'arc_storm',     kind: 'atk', from: 2, tier: 'rare', need: ['weapon_chain_lightning', 'evo_arc_storm', 'evo_arc_laser'], name: '번개 폭주', desc: '번개에 죽은 적이 새 번개를 내뿜습니다', stat: '넷에게 다시 튐' },
    { id: 'shockwave',     kind: 'def', from: 2, tier: 'common', name: '충격파',     desc: '처치가 쌓이면 마지막 자리에서 큰 충격파가 터져 떼를 날립니다', stat: '8번 처치마다' },
    { id: 'packet_split',  kind: 'atk', from: 2, tier: 'rare', name: '패킷 분할',  desc: '주포 탄이 적에게 맞으면 두 갈래로 갈라져 뒤의 적을 칩니다', stat: '갈래마다 피해 60%' },
    { id: 'ricochet',      kind: 'atk', from: 2, tier: 'common', name: '유도 도탄',  desc: '주포 탄이 벽에 두 번 튕기고, 튕길 때마다 가까운 적 쪽으로 꺾입니다', stat: '주포 피해 +12% · 튕기면 2배' },
    { id: 'load_balancer', kind: 'def', from: 2, tier: 'common', name: '부하 분산',  desc: '발열이 덜 쌓이고, 과열될 때 웨이브마다 한 번 대신 덜어 냅니다', stat: '발열 -60% · 재사용 -25%' },
    { id: 'oc_sync',       kind: 'eco', from: 2, tier: 'common', name: '오버클럭 동기화', desc: '오버클럭을 쓰면 다른 오버클럭의 남은 대기 시간이 줄어듭니다', stat: '남은 재사용 -40%' },
    { id: 'nano_repair',   kind: 'def', from: 2, tier: 'common', name: '나노 복구',  desc: '적을 처치할 때마다 부품을 모아 코어를 고칩니다', stat: '6번 처치마다 체력 2.5%' },
    { id: 'bounty',        kind: 'eco', from: 2, tier: 'common', name: '현상금',     desc: '정예와 큰 적의 골드가 늘고, 잡으면 잠깐 더 빨리 쏩니다', stat: '골드 3배 · 6초 동안 발사 +60%' },
    { id: 'exploit_scan',  kind: 'atk', from: 3, tier: 'epic', name: '약점 스캔',   desc: '같은 적을 거듭 맞히면 약점이 드러나 큰 피해가 한 번 들어갑니다', stat: '5번째마다 피해 12배' },
    { id: 'gravity_well',  kind: 'def', from: 3, tier: 'epic', name: '중력 함정',   desc: '떼가 뭉친 곳에 함정이 열려 적을 한 점으로 모은 뒤 터집니다', stat: '9초마다 · 2초 동안' },
    { id: 'honeypot',      kind: 'def', from: 3, tier: 'epic', name: '미끼 서버',   desc: '미끼가 적을 꾀어 코어에서 떼어 놓고, 끝나면 폭발합니다', stat: '16초마다 · 5초 동안' }
  ];
  // 무기. 카드로 골라 코어 둘레 자리(PG.ARM_SLOTS)에 단다. 같은 무기를 또 고르면 3단계까지 오르고, 짝이 되는 둘(from)을 모으면 하나로 진화하며 자리가 빈다
  // role: 화면에 보이는 역할 한 줄, up: 2·3단계에서 달라지는 것, sheet: 그림
  PG.ARM_SLOTS = 3;
  PG.WEAPONS = [
    { id: 'weapon_railgun',         kind: 'wpn', name: '레일건',        role: '한 줄 관통',      desc: '적이 가장 많이 겹친 줄을 겨눠 끝까지 꿰뚫습니다. 언 적은 깨뜨립니다', stat: '2.8초마다 · 줄 전체 관통', weak: '흩어진 떼',      up: ['벽에서 한 번 꺾임', '줄 폭 두 배'] },
    { id: 'weapon_laser',           kind: 'wpn', name: '레이저',        role: '단일 지속',       desc: '한 적을 계속 비춥니다. 오래 비출수록 뜨겁고 장갑과 보호막을 녹입니다. 레일건에 뚫린 적은 더 잘 녹습니다', stat: '2초 비추면 피해 4배', weak: '작은 떼',        up: ['적이 죽어도 열기가 남음, 교란된 적에서 옆으로 튐', '둘을 동시에 비춤'] },
    { id: 'weapon_plasma_shotgun',  kind: 'wpn', name: '플라즈마 산탄', role: '근접 광역·밀침',  desc: '코앞까지 온 떼에 산탄을 퍼부어 뒤로 밀어냅니다', stat: '산탄 9발 · 사거리 짧음', weak: '멀리서 쏘는 적', up: ['산탄 13발', '바닥에 불길을 남김'] },
    { id: 'weapon_chain_lightning', kind: 'wpn', name: '체인 라이트닝', role: '떼 연쇄',         desc: '가까운 적에서 옆의 적으로 전기가 옮겨 갑니다. 차가운 적은 더 잘 통합니다', stat: '7번 옮겨 감', weak: '홀로 선 큰 적', up: ['11번 옮겨 감', '마지막 적에서 방전'] },
    { id: 'weapon_homing_missile',  kind: 'wpn', name: '유도 미사일',   role: '원거리·고속 추적', desc: '멀리 있는 적과 빠른 적을 끝까지 따라갑니다. 차가운 적에게는 더 세게 터집니다', stat: '미사일 4발 · 추적', weak: '코앞의 떼',      up: ['미사일 6발', '맞으면 작은 미사일로 갈라짐'] },
    { id: 'weapon_cryo_cannon',     kind: 'wpn', name: '냉각포',        role: '둔화·빙결',       desc: '냉기로 적과 적 탄을 느리게 하고, 오래 쐬면 얼려 세웁니다', stat: '1.5초 빙결', weak: '멀리 있는 적',     up: ['사거리 증가', '언 적이 죽으면 냉기가 번짐'] },
    { id: 'weapon_emp_cannon',      kind: 'wpn', name: 'EMP 포',        role: '장판 기절·보호막 끔', desc: '떼 한가운데 고리 장판을 깔아 기절시키고 보호막과 적의 핑을 끕니다', stat: '장판 2.4초 · 짧게 기절', weak: '장판 사이의 빈틈', up: ['장판이 넓어짐', '장판을 둘씩 깖'] },
    { id: 'evo_shatter_rail',  kind: 'evo', from: ['weapon_railgun', 'weapon_cryo_cannon'],         sheet: 'weapon_railgun',         name: '빙쇄 레일',     role: '얼리고 깨뜨림',   desc: '꿰뚫은 줄 둘레를 모두 얼리고, 언 적은 산산이 깨집니다', stat: '2.3초마다 · 빙결과 파쇄', up: ['벽에서 한 번 꺾임', '얼어붙는 폭이 넓어짐'] },
    { id: 'evo_arc_storm',     kind: 'evo', from: ['weapon_chain_lightning', 'weapon_emp_cannon'],  sheet: 'weapon_chain_lightning', name: '아크 폭풍',     role: '번개 장판',       desc: '떼 위에 번개 구름을 띄워 안에 든 적을 계속 지지고 잠깐씩 멈춰 세웁니다', stat: '구름 4초 · 보호막 끔', up: ['번개 구름이 커짐', '구름을 둘씩 띄움'] },
    { id: 'evo_plasma_swarm',  kind: 'evo', from: ['weapon_plasma_shotgun', 'weapon_homing_missile'], sheet: 'weapon_homing_missile', name: '플라즈마 군집', role: '추적 폭격',       desc: '플라즈마 미사일 떼가 저마다 적을 쫓아가 불길을 남깁니다', stat: '미사일 7발 · 불길', up: ['미사일 11발', '불길이 넓고 오래 탐'] },
    { id: 'evo_arc_laser',     kind: 'evo', from: ['weapon_laser', 'weapon_chain_lightning'],       sheet: 'weapon_laser',           name: '방전 레이저',   role: '지속·떼 감전',    desc: '비추는 적에게서 둘레의 적으로 전기가 계속 튑니다', stat: '비추는 동안 넷에게 방전', up: ['일곱에게 방전', '둘을 동시에 비춤'] }
  ];
  // 카드에 적는 「피해 +n%」. 레이저 3단계는 광선이 둘이라 둘을 더한 값이다
  PG.armGain = function (id, lv) { return Math.round((PG.armMul(id, lv + 1) * (id === 'weapon_laser' && lv === 2 ? 1 + PG.ARM.laser.second : 1) / PG.armMul(id, lv) - 1) * 100); };
  PG.armMul = function (id, lv) { return lv > 2 && PG.ARM.top[id] || PG.ARM.lv[lv - 1]; }; // 단계의 피해 배수
  PG.weapon = function (id) { for (var i = 0; i < PG.WEAPONS.length; i++) if (PG.WEAPONS[i].id === id) return PG.WEAPONS[i]; return null; };
  PG.card = function (id) { for (var i = 0; i < PG.CARDS.length; i++) if (PG.CARDS[i].id === id) return PG.CARDS[i]; return PG.weapon(id); };
  // 무기 숫자(js/weapons.js). dmg는 공격력 배수, lv: 단계마다 피해 배수
  PG.ARM = {
    r: 98, lv: [1, 2.6, 3], top: { weapon_railgun: 6.9, weapon_laser: 2.45, weapon_plasma_shotgun: 7.0, weapon_chain_lightning: 4.3, weapon_homing_missile: 2.7, weapon_cryo_cannon: 4.2, weapon_emp_cannon: 4.5 }, evo: [2.3, 3.4, 3.6], evoUp: [1, 1.6, 2.4], /* evoUp: 진화한 뒤 더 고른 횟수마다 */ /* top: 무기마다 다른 3단계 배수 */ chill: { slow: 0.55, fade: 16, freeze: 1.5, boss: 0.25, shatter: 2.5, blast: 90, shard: 0.7, hurt: [1.25, 1.4, 1.55], at: 30 }, // hurt: 차가운 적이 받는 피해(냉각포 단계마다)
    jam: { hurt: [1.05, 1.37, 1.4], sec: 4 }, // EMP에 교란된 적이 받는 피해
    railgun: { every: 2.4, charge: 0.35, dmg: 5.5, w: 13, knock: 240 },
    laser: { range: 640, tick: 0.1, dmg: 0.0603, heat: 2, ramp: 3, shield: 4, keep: 0.6, turn: 7, second: 0.3, crack: 1.7, crackSec: 3, leak: 0.3 /* 2단계부터 교란된 적을 비추면 옆의 셋에게 튄다 */ /* 레일건이 꿰뚫은 적은 3초 동안 레이저에 더 녹는다 */ },
    plasma: { every: 1.25, range: 340, n: 9, n2: 13, arc: 0.95, dmg: 0.86, speed: 820, r: 8, knock: 170, burn: { r: 95, dur: 2.2, every: 0.4, dmg: 0.4 } },
    zap: { every: 1.5, range: 430, jump: 175, n: 7, n2: 11, dmg: 1.82, decay: 0.93, cold: 1.5, burst: 85, back: 0.12 } /* back: 옮겨 갈 곳이 없으면 큰 적에게 되돌아가 주는 피해 */,
    missile: { every: 2.5, n: 4, n2: 6, dmg: 0.596, r: 9, blast: 62, splash: 0.7, v0: 240, v1: 640, acc: 700, turn: 5.5, life: 4, gap: 0.09, kids: 2, kid: 0.3, cold: 1.5 /* 차가운 적에게 더 세게 터진다 */ },
    cryo: { range: 310, range2: 420, arc: 0.42, tick: 0.2, dmg: 0.712, chill: 17, turn: 4.5, burst: 120, shot: { slow: 0.6, dmg: 0.55 } }, // shot: 냉기 안에 들어온 적 탄이 얼어 느려지고 약해진다
    emp: { n3: 2, every: 4.4, every3: 5.3, fly: 0.45, r0: 40, r: 185, grow: 0.35, dur: 2.4, stun: 1.2, slow: 0.6, dmg: 1.9, r2: 230, pulse: 0.4, boss: 0.7 }, // pulse·boss: 보스는 묶이지 않는 대신 장판 위에서 pulse초마다 피해의 boss배로 감전된다
    shatter: { every: 1.9, dmg: 11.5, w: 16, freeze: 2.6, band: 70, band2: 130, big: 1.6 } /* freeze는 every보다 길어야 다음 발에 깨진다. band: 광선 둘레에서 함께 어는 폭 */,
    storm: { every: 4.6, r: 180, r2: 240, dur: 4, tick: 0.25, n: 5, dmg: 2.55, stun: 0.12 },
    swarm: { every: 2.6, n: 7, n2: 11, dmg: 0.114, burn: { r: 70, dur: 1.8, every: 0.4, dmg: 0.4 }, burn2: { r: 110, dur: 2.6, every: 0.4, dmg: 0.4 } },
    prism: { dmg: 0.0924, n: 4, n2: 7, jump: 190, arc: 0.416, run: 6, vent: 1.1, fade: 3 }, // run: 이만큼 이어 쏘면 vent초 꺼져 식는다
    volt: { sec: 2.2, keep: 0.96, max: 5 } // 전기 내성(정예·보스·무거운 적): 거듭 감전될 때마다 피해 ×keep, max번까지. 2단부터는 STAGES의 volt
  };

  // 화력 단계: 고른 패치와 무기 수만큼 오른다. dmg: 공격력 배수, pierce: 모든 탄의 관통, boom: 처치한 자리의 폭발(반경, 공격력 대비 피해, 미는 힘). 폭발로 죽은 적도 터진다
  PG.POWER = [
    { dmg: 1,    pierce: 0, boom: null, say: '' },
    { dmg: 1.25, pierce: 0, boom: { r: 58, mul: 0.3, push: 80 },    say: '처치한 적이 터집니다' },
    { dmg: 1.45, pierce: 1, boom: { r: 76, mul: 0.55, push: 120 },  say: '탄이 적을 하나 뚫습니다' },
    { dmg: 2.2,  pierce: 1, boom: { r: 98, mul: 0.85, push: 170 },  say: '폭발이 줄줄이 번집니다' },
    { dmg: 2.9,  pierce: 2, boom: { r: 112, mul: 1, push: 210 },    say: '1단 최대 화력' },
    { dmg: 3.5,  pierce: 2, boom: { r: 112, mul: 1, push: 210 },    say: '공격력이 더 오릅니다' },
    { dmg: 4.4,  pierce: 3, boom: { r: 118, mul: 1, push: 210 },    say: '탄이 적을 셋 뚫습니다' },
    { dmg: 5.6,  pierce: 3, boom: { r: 124, mul: 1, push: 220 },    say: '폭발이 더 넓어집니다' },
    { dmg: 7,    pierce: 4, boom: { r: 130, mul: 1, push: 220 },    say: '탄이 적을 넷 뚫습니다' },
    { dmg: 8.6,  pierce: 4, boom: { r: 136, mul: 1, push: 230 },    say: '최대 화력' }
  ];
  PG.WAVE_HEAL = 0.25;               // 웨이브를 막아 내면 되찾는 체력(최대 체력 대비)
  PG.ELITE = { // 정예 변종. boom: 잡았을 때 폭발 반경 배수, shield: 최대 체력 대비 보호막(보호막은 leak만큼만 깎이고, 레이저가 녹이고 EMP가 끈다)
    fast:   { name: '돌격 정예', speed: 2.4, hp: 1.3, gold: 3, boom: 1.7, shield: 0 },
    shield: { name: '방패 정예', speed: 1.1, hp: 1.1, gold: 3, boom: 1.4, shield: 0.8 }
  };
  PG.SHIELD_LEAK = 0.5;
  PG.LAST_STAND = { at: 0.25, grace: 2, r: 460, push: 560 }; // 비상 차단: 한 판에 한 번, 체력이 25% 아래로 떨어지면 2초 무적, 떼를 밀어내고 오버클럭과 발열을 비운다
  // 접근: 먼 곳에서는 far배로 빨리 몰려오고, 코어 둘레 near 안에서는 slow배로 느려져 bend만큼 비껴 돌다가, gap까지 오면 windup초 움츠렸다(예고) 달려든다
  // 맴도는 적(circle: 스팸·조각)은 이미 둘레를 돌므로 느려지지 않고 예고만 한다
  // 포크 폭탄은 큰 적답게 먼 곳에서도 bomb배로 묵직하게 오고, 조각을 두르고 있어 더 멀리(fork) 멈췄다가 조각을 풀고 밀고 들어온다
  // elite: 돌격 정예는 벽을 넘자마자 이만큼 멈춰 달려들 것을 알린다
  PG.APPROACH = { far: 1.6, near: 300, slow: 0.75, bend: 0.6, gap: 95, windup: 0.5, dash: 2.1, back: 0.25, elite: 0.7, fork: 130, bomb: 0.7 };
  // 영구 강화: soft단계를 넘으면 한 단계의 효과가 tail배로 줄어든다(높은 강화로 앞 웨이브가 저절로 끝나지 않게)
  PG.UP_SOFT = { soft: 3, tail: 0.5 };
  PG.CARD_KIND = { atk: '공격', def: '방어·제어', eco: '경제·특수', wpn: '무기', evo: '무기 진화' };

  PG.CARD_TIER = { common: { name: '일반', weight: 1 }, rare: { name: '희귀', weight: 0.7 }, epic: { name: '영웅', weight: 0.45 } };

  PG.CARD_NUM = {
    swarm: { n: 3, dmg: 1.3 }, plasmaTurret: { every: 4, r: 80, dur: 2, dmg: 0.8 }, cryoLoop: { chill: 24 }, arcStorm: { n: 4, jump: 260, dmg: 1.2, gap: 0.08 },
    shock: { every: 8, r: 240, dmg: 4, push: 720 }, split: { fan: 0.42, dmg: 0.6, life: 0.4 }, ricochet: { bounces: 2, seek: 700, dmg: 2, shot: 1.12 }, balancer: { heat: 0.4, cd: 0.75, to: 30 },
    sync: { cut: 0.4 }, nano: { every: 6, heal: 0.025 }, bounty: { gold: 3, sec: 6, fire: 1.6 }, exploit: { hits: 5, mul: 12 },
    pit: { every: 7, dur: 2, r: 280, range: 900, speed: 230, pull: 2600, dmg: 16 }, honey: { every: 11, dur: 5, at: 330, r: 420, boom: 240, dmg: 18 },
    dual: { shotMul: 0.75 },
    emp: { every: 1.8, range: 620, dmgMul: 2, bounces: 3, jump: 260, stun: 0.35 },
    rail: { pierce: 3, shotMul: 1.25, wallBounces: 1 },
    burst: { crit: 0.20, critMul: 0.2, blastR: 95, blastMul: 0.45 },
    slow: { r: 390, mul: 0.6, hurt: 1.15 },
    reflect: { r: 150, arcs: 3, arcLen: 1.25, spin: 0.9, dmgMul: 5, speed: 1.8, touch: 0.4, every: 0.5 },
    backup: { regen: 3, revive: 0.3, grace: 1.5, r: 420, blast: 520 },
    pulse: { every: 4, r: 420, strength: 380, dmgMul: 1.8 },
    mining: { gold: 1.25, fire: 1.4 },
    drone: { fireRate: 2.6, dmgMul: 0.65, orbit: 135, speed: 0.9 },
    hotfix: { dmg: 1.2, cd: 0.7 },
    zeroDay: { boss: 1.4, cipher: 0.5, firstHp: 20 }
  };

  // 오버클럭 4개 (순서 = icons_overclock 순서). heat: 쓸 때 오르는 발열(0~100)
  PG.OVERCLOCKS = [
    { id: 'rapid_fire', key: '1', name: '연사',   desc: '5초 동안 발사 속도 2.2배',              cd: 14, dur: 5, heat: 42, mul: 2.2 },
    { id: 'firewall',   key: '2', name: '방화벽', desc: '4초 동안 모든 피해를 막고 적을 밀어냄', cd: 20, dur: 4, heat: 34, r: 185, blast: 420 },
    { id: 'repair',     key: '3', name: '수리',   desc: '코어 체력 25% 회복',                    cd: 22, dur: 0, heat: 28, heal: 0.25 },
    { id: 'cooling',    key: '4', name: '냉각',   desc: '발열을 비우고 3초 동안 적의 속도 -55%', cd: 18, dur: 3, heat: 0,  slow: 0.45 }
  ];
  PG.OC_BUFFER = 0.3;               // 준비되기 0.3초 전부터 누른 것을 받아 둔다
  PG.HEAT = { max: 100, decay: 2.8, overheatTime: 5, overheatFire: 0.6, after: 45 }; // 100이면 과열: 발사 60%, 냉각 빼고 버튼 잠김

  // 영구 하드웨어 증설. cost(lv)=base*grow^lv
  PG.UPGRADES = [
    { id: 'cpu',    name: 'CPU 클럭',  desc: '공격력',               max: 10, base: 2100, grow: 1.45, per: 0.10, unit: '공격력 +{v}%' },
    { id: 'ram',    name: 'RAM',       desc: '코어 최대 체력',       max: 10, base: 2000, grow: 1.45, per: 0.12, unit: '최대 체력 +{v}%' },
    { id: 'sink',   name: '방열판',    desc: '발열과 재사용 시간 감소', max: 10, base: 1850, grow: 1.45, per: 0.05, unit: '발열·재사용 -{v}%' },
    { id: 'miner',  name: '자동 채굴', desc: '꺼 두어도 최대 8시간, 2% 속도로 채굴', max: 10, base: 1750, grow: 1.45, per: 0.4, unit: '초당 골드 +{g}' },
    // open: 이 웨이브에 닿아 본 적이 있으면 열린다. 단계마다 값은 base × grow^단계, 효과는 per × 단계
    { id: 'gpu_parallel',     name: 'GPU 병렬 연산', desc: '코어에 단 무기의 피해',        max: 10, base: 2600,  grow: 1.45, per: 0.08, unit: '무기 피해 +{v}%', open: 4 },
    { id: 'ecc_memory',       name: 'ECC 메모리',    desc: '코어가 받는 피해 감소',        max: 8,  base: 2900,  grow: 1.45,  per: 0.04, unit: '받는 피해 -{v}%', open: 5 },
    { id: 'fiber_link',       name: '광케이블',      desc: '주포와 무기의 발사 속도',      max: 8,  base: 3200,  grow: 1.45,  per: 0.03, unit: '발사 속도 +{v}%', open: 6 },
    { id: 'quantum_firewall', name: '양자 방화벽',   desc: '웨이브마다 코어를 감싸는 보호막', max: 6,  base: 4000, grow: 1.5, per: 0.05, unit: '체력의 {v}% 보호막', open: 8 },
    { id: 'backup_power',     name: '예비 전원',     desc: '비상 차단이 걸릴 때 체력 회복', max: 5,  base: 4800, grow: 1.5,  per: 0.06, unit: '회복 +{v}%', open: 10 }
  ];
  PG.OFFLINE = { rate: 0.02, maxHours: 8 }; // 꺼 둔 동안은 초당 채굴량의 2%, 최대 8시간

  // 웨이브: 시간표. t=시작 시각(초), type, n=마릿수, every=간격, pattern: ring(사방)|side(한쪽 면)|cluster(한 점에서 떼로)
  // hp·dmg: 그 웨이브 적의 체력·피해 배수, bonus: 막아 내면 받는 골드, cap: 적이 이만큼 있으면 잠시 안 나옴, elite: 정예 변종(PG.ELITE), circle: 떼가 맴도는 시간 배수(작을수록 곧장 달려든다)
  PG.WAVES = [
    { title: '스팸 폭주',      hp: 1,    dmg: 2.8, circle: 0.25, bonus: 20, groups: [
      { t: 0.1, type: 'spam_bot', n: 14, every: 0.05, pattern: 'cluster' }, { t: 1, type: 'spam_bot', n: 52, every: 0.46, pattern: 'ring' }, { t: 5, type: 'spam_bot', n: 18, every: 0.05, pattern: 'cluster' },
      { t: 12, type: 'spam_bot', n: 22, every: 0.05, pattern: 'cluster' }, { t: 21, type: 'spam_bot', n: 30, every: 0.05, pattern: 'cluster' } ] },
    { title: '웜 감염',        hp: 1.15, dmg: 2.5, circle: 0.35, bonus: 35, groups: [
      { t: 0.1, type: 'spam_bot', n: 24, every: 0.05, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 66, every: 0.5, pattern: 'ring' }, { t: 3, type: 'bug_worm', n: 9, every: 3, pattern: 'side' }, { t: 9, type: 'bug_worm', n: 6, every: 0.2, pattern: 'cluster' },
      { t: 18, type: 'spam_bot', n: 28, every: 0.05, pattern: 'cluster' }, { t: 28, type: 'bug_worm', n: 6, every: 0.15, pattern: 'cluster' }, { t: 32, type: 'spam_bot', n: 34, every: 0.05, pattern: 'cluster' } ] },
    { title: '무단 크롤링',    hp: 1.25, dmg: 2.6, circle: 0.5, bonus: 50, groups: [
      { t: 0.2, type: 'spam_bot', n: 40, every: 0.04, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 120, every: 0.3, pattern: 'ring' }, { t: 9, type: 'spam_bot', n: 45, every: 0.04, pattern: 'cluster' }, { t: 15, type: 'crawler', n: 18, every: 0.2, pattern: 'ring' }, { t: 24, type: 'bug_worm', n: 5, every: 0.3, pattern: 'side', elite: 'shield' }, { t: 21, type: 'bug_worm', n: 16, every: 0.12, pattern: 'cluster' },
      { t: 28, type: 'crawler', n: 20, every: 0.15, pattern: 'side' }, { t: 36, type: 'spam_bot', n: 65, every: 0.03, pattern: 'cluster' } ] },
    { title: 'DDoS 공격',      hp: 1.4,  dmg: 2.8, circle: 0.4, bonus: 70, groups: [
      { t: 0.2, type: 'spam_bot', n: 55, every: 0.03, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 170, every: 0.25, pattern: 'ring' }, { t: 8, type: 'spam_bot', n: 55, every: 0.03, pattern: 'cluster' }, { t: 14, type: 'ddos_tank', n: 8, every: 0.4, pattern: 'side' }, { t: 24, type: 'bug_worm', n: 16, every: 0.1, pattern: 'cluster' },
      { t: 29, type: 'crawler', n: 24, every: 0.15, pattern: 'ring' }, { t: 34, type: 'ddos_tank', n: 7, every: 0.35, pattern: 'side', elite: 'fast' }, { t: 19, type: 'crawler', n: 6, every: 0.3, pattern: 'side', elite: 'shield' }, { t: 43, type: 'spam_bot', n: 80, every: 0.03, pattern: 'cluster' } ] },
    { title: '랜섬웨어 침투',  hp: 1.4,  dmg: 2.8, bonus: 0, boss: 'ransom_boss', groups: [
      { t: 0.5, type: 'spam_bot', n: 40, every: 0.05, pattern: 'cluster' }, { t: 4, type: 'ransom_boss', n: 1, every: 0, pattern: 'side' }, { t: 9, type: 'spam_bot', n: 260, every: 0.36, pattern: 'ring', cap: 42 }, { t: 18, type: 'spam_bot', n: 30, every: 0.05, pattern: 'cluster' }, { t: 24, type: 'bug_worm', n: 12, every: 5, pattern: 'side' }, { t: 34, type: 'crawler', n: 8, every: 7, pattern: 'ring' }, { t: 40, type: 'spam_bot', n: 35, every: 0.05, pattern: 'cluster' }, { t: 62, type: 'spam_bot', n: 35, every: 0.05, pattern: 'cluster' } ] },
    // 스테이지 2
    { title: '트로이 잠입',    hp: 30,  dmg: 3.84, circle: 0.4, bonus: 60, groups: [
      { t: 0.1, type: 'spam_bot', n: 40, every: 0.03, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 120, every: 0.3, pattern: 'ring' }, { t: 5, type: 'trojan', n: 2, every: 0.6, pattern: 'side' }, { t: 7, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }, { t: 15, type: 'bug_worm', n: 16, every: 0.1, pattern: 'cluster' }, { t: 22, type: 'trojan', n: 3, every: 0.5, pattern: 'side' }, { t: 24, type: 'spam_bot', n: 60, every: 0.03, pattern: 'cluster' }, { t: 34, type: 'spam_bot', n: 75, every: 0.03, pattern: 'cluster' } ] },
    { title: '포크 폭탄',      hp: 36.5,  dmg: 4.8, circle: 0.45, bonus: 75, groups: [
      { t: 0.1, type: 'spam_bot', n: 45, every: 0.03, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 120, every: 0.32, pattern: 'ring' }, { t: 4, type: 'fork_bomb', n: 6, every: 3, pattern: 'ring' }, { t: 12, type: 'spam_bot', n: 55, every: 0.03, pattern: 'cluster' }, { t: 20, type: 'fork_bomb', n: 6, every: 0.25, pattern: 'side' }, { t: 28, type: 'crawler', n: 24, every: 0.12, pattern: 'side' }, { t: 36, type: 'fork_bomb', n: 5, every: 0.2, pattern: 'cluster' }, { t: 38, type: 'spam_bot', n: 70, every: 0.03, pattern: 'cluster' } ] },
    { title: '크립토재킹',     hp: 39.2,  dmg: 5.76, circle: 0.45, bonus: 90, groups: [
      { t: 0.1, type: 'spam_bot', n: 50, every: 0.03, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 140, every: 0.28, pattern: 'ring' }, { t: 5, type: 'cryptojacker', n: 2, every: 2, pattern: 'side' }, { t: 11, type: 'bug_worm', n: 20, every: 0.08, pattern: 'cluster' }, { t: 19, type: 'cryptojacker', n: 3, every: 1, pattern: 'side' }, { t: 21, type: 'spam_bot', n: 65, every: 0.03, pattern: 'cluster' }, { t: 30, type: 'crawler', n: 26, every: 0.1, pattern: 'ring' }, { t: 38, type: 'spam_bot', n: 90, every: 0.02, pattern: 'cluster' } ] },
    { title: '복합 침투',      hp: 44.3,    dmg: 6.24, circle: 0.4, bonus: 120, groups: [
      { t: 0.1, type: 'spam_bot', n: 60, every: 0.02, pattern: 'cluster' }, { t: 0.5, type: 'spam_bot', n: 160, every: 0.27, pattern: 'ring' }, { t: 5, type: 'trojan', n: 3, every: 0.5, pattern: 'side' }, { t: 8, type: 'spam_bot', n: 60, every: 0.02, pattern: 'cluster' }, { t: 14, type: 'fork_bomb', n: 6, every: 0.3, pattern: 'side' }, { t: 21, type: 'cryptojacker', n: 3, every: 0.6, pattern: 'side' }, { t: 23, type: 'bug_worm', n: 22, every: 0.06, pattern: 'cluster' }, { t: 32, type: 'ddos_tank', n: 9, every: 0.3, pattern: 'side', elite: 'fast' }, { t: 42, type: 'spam_bot', n: 100, every: 0.02, pattern: 'cluster' } ] },
    { title: '루트킷 각성',    hp: 53.4,    dmg: 6.6, bonus: 0, boss: 'rootkit_boss', groups: [
      { t: 0.5, type: 'spam_bot', n: 45, every: 0.04, pattern: 'cluster' }, { t: 18, type: 'spam_bot', n: 45, every: 0.03, pattern: 'cluster' }, { t: 40, type: 'spam_bot', n: 45, every: 0.03, pattern: 'cluster' }, { t: 62, type: 'spam_bot', n: 45, every: 0.03, pattern: 'cluster' }, { t: 4, type: 'rootkit_boss', n: 1, every: 0, pattern: 'side' }, { t: 9, type: 'spam_bot', n: 260, every: 0.4, pattern: 'ring', cap: 40 }, { t: 20, type: 'fork_bomb', n: 8, every: 9, pattern: 'ring', cap: 46 }, { t: 32, type: 'trojan', n: 5, every: 16, pattern: 'side', cap: 50 } ] }
  ];
  // 단마다 다른 물리 규칙(js/rules.js). arm: 무기마다의 피해 보정(적의 수와 체력이 달라져 벌어진 차이를 메운다. balance --builds --from 6으로 맞춘다), cool: 발열이 식는 빠르기 배수, cd: 오버클럭 재사용 배수,
  // chain: 연쇄 폭발. crowd: 둘레에 이만큼 뭉쳐 있어야 시작, spread: 하나가 옮기는 수, r: 옮겨붙는 거리, delay: 심지(초), blast: 폭발 반경, mul: 공격력 배수, decay: 단계마다 남는 피해, max: 최대 단계, cap: 한 연쇄에서 불붙는 수
  // 다섯 웨이브가 한 스테이지. gold: 처치·방어 골드 배수, keep: 이 스테이지에서 지거나 그만둬도 지키는 몫, heal: 들어올 때 채워 주는 체력
  PG.STAGE_LEN = 5;
  // threat: 영구 강화가 쌓인 만큼 적도 강해지는 몫. 강화로 오른 공격(방어)의 몇 제곱만큼 적의 체력(피해)이 오른다.
  // 1보다 작아 강화는 늘 이득이고, 앞 단일수록 커서 강화가 쌓인 사람에게도 1단이 싱겁지 않다
  // emp: 보스에게 깐 EMP 장판. boss: 감전 피해의 배수(없으면 1), soft: 보스가 쏘는 탄을 나오자마자 지우지는 않음
  // solo: 무기를 하나도 달지 않은 코어의 주포 피해 배수. arm: 단마다 무기 피해 보정(test/gate.js의 표로 맞춤)
  PG.STAGES = [
    { name: '사무실 서버실', say: '오버클럭은 발열을 올립니다', gold: 1, keep: 1, heal: 0, cool: 1, cd: 1, threat: { hp: 0.8, dmg: 0.7 }, emp: { boss: 0.2, soft: true },
      arm: { weapon_railgun: 0.52, weapon_laser: 1.05, weapon_plasma_shotgun: 1.48, weapon_chain_lightning: 1.12, weapon_homing_missile: 0.95, weapon_cryo_cannon: 0.93, weapon_emp_cannon: 0.42, evo_shatter_rail: 0.5, evo_arc_storm: 0.72, evo_plasma_swarm: 0.68, evo_arc_laser: 1.22 }, chain: null },
    { name: '수랭 데이터센터', say: '냉각이 빨라지고, 뭉친 적은 연쇄로 터집니다', gold: 1.6, keep: 0.5, heal: 0.5, cool: 2.4, cd: 0.7, threat: { hp: 0.55, dmg: 0.55 }, solo: 1.7,
      arm: { weapon_railgun: 3.12, weapon_laser: 4.52, weapon_plasma_shotgun: 2.78, weapon_chain_lightning: 2.62, weapon_homing_missile: 4.3, weapon_cryo_cannon: 1.37, weapon_emp_cannon: 1.41, evo_shatter_rail: 1.55, evo_arc_storm: 0.58, evo_plasma_swarm: 0.76, evo_arc_laser: 1.65 },
      jam: 0.05, stun: 0.33, leak: 0.3, mire: 0.9, volt: 0.87, // 교란된 적이 더 아픈 몫, EMP 장판의 기절 시간, 레이저가 교란된 적에서 튀는 피해, 장판 위의 빠르기. EMP의 묶는 힘을 줄인다(떼가 촘촘해 늘 걸려 있으므로)
      chain: { crowd: 3, spread: 3, r: 130, delay: 0.1, blast: 100, mul: 1.6, decay: 0.8, max: 6, cap: 32, push: 150 } },
    // 3단의 물리(js/orbit.js). orbit.grip: 적이 스스로 움직이는 힘의 배수(작을수록 굼뜸), slip: 밀리거나 기절한 동안의 배수(작을수록 멀리 미끄러짐), damp: 몸의 감쇠, turn·shotTurn: 밀린 몸과 튕긴 탄이 코어 쪽으로 도는 빠르기(라디안/초), debris: 파편(lift 떠오름이 줄어드는 빠르기, stay 머무는 시간 배수)
    // solar: 태양풍. first·every: 웨이브의 첫 예고까지와 그 뒤의 간격(초), warn: 예고, dur: 부는 시간, ramp: 세지고 약해지는 시간, body·shot·debris: 미는 가속도, weak·weakFor: 처음 몇 초 동안의 발사 속도 배수, grow: 웨이브마다 더해지는 세기, bossGap: 보스 등장과 두는 사이
    { name: '궤도 서버실', say: '밀린 적은 멀리 미끄러지고, 태양풍이 불면 적의 보호막이 꺼집니다', gold: 2.4, keep: 0.5, heal: 0.5, cool: 1, cd: 1, chain: null, threat: { hp: 0.4, dmg: 0.4 }, solo: 2.1, volt: 0.66,
      arm: { weapon_railgun: 3.8, weapon_laser: 5.9, weapon_plasma_shotgun: 5.5, weapon_chain_lightning: 3.52, weapon_homing_missile: 4.6, weapon_cryo_cannon: 1.42, weapon_emp_cannon: 2.0, evo_shatter_rail: 2.5, evo_arc_storm: 0.58, evo_plasma_swarm: 0.82, evo_arc_laser: 2.75 },
      jam: 0.05, stun: 0.33, leak: 0.3, mire: 0.9, // 2단과 같은 뜻
      orbit: { grip: 0.35, slip: 0.15, damp: 0.05, turn: 0.9, shotTurn: 0.8, debris: { gravity: 30, rest: 0.75, fric: 0.12, drag: 0.8, wallRest: 0.8, lift: 3, stay: 2.2, turn: 0.35 } },
      solar: { first: 9, every: 15, warn: 3, dur: 4.5, ramp: 0.4, body: 170, shot: 260, debris: 240, weak: 0.6, weakFor: 1.8, grow: 0.08, bossGap: 4 } }
  ];
  PG.stage = function (wave) { return PG.STAGES[Math.min(PG.STAGES.length - 1, Math.floor(wave / PG.STAGE_LEN))]; };
  // 스테이지 n(0부터)에서 벌 수 있는 골드 어림(콤보·카드 빼고). 계속할지 고르는 화면이 쓴다
  PG.stageGold = function (n) {
    var g = 0, k, i, q, d, mul = PG.stage(n * PG.STAGE_LEN).gold;
    for (k = 0; k < PG.STAGE_LEN; k++) {
      var w = PG.WAVES[n * PG.STAGE_LEN + k]; if (!w) break;
      g += w.bonus;
      for (i = 0; i < w.groups.length; i++) {
        q = w.groups[i]; d = PG.ENEMIES[q.type];
        g += q.n * (q.cap ? 0.4 : 1) * (d.gold + (d.split || 0) * PG.ENEMIES.bug_mini.gold + (d.shards || 0) * PG.ENEMIES.fork_shard.gold);
      }
    }
    return Math.round(g * mul / 10) * 10;
  };
  PG.COMBO = { window: 1.2, goldPer10: 0.1, goldMax: 0.5 }; // 콤보 10마다 처치 골드 +10%, 최대 +50%
  PG.CLEAR_TIME = 1.1;               // 웨이브를 막은 뒤 카드가 뜨기까지

  // 씨앗 난수 (mulberry32)
  PG.rng = function (seed) {
    var a = seed >>> 0;
    var f = function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = function (lo, hi) { return lo + (hi - lo) * f(); };
    return f;
  };

  // 색 (0~1). 렌더러에는 곱해서 1을 넘기면 블룸이 생긴다
  PG.COL = {
    cyan: [0.13, 0.83, 0.93], amber: [0.96, 0.62, 0.04], red: [1.0, 0.23, 0.30], magenta: [0.95, 0.20, 0.75],
    green: [0.25, 0.95, 0.55], violet: [0.60, 0.40, 1.0], white: [1, 1, 1], ice: [0.55, 0.85, 1.0], slate: [0.12, 0.16, 0.24]
  };
})(globalThis.PG = globalThis.PG || {});
