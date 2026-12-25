/* 패킷 가드 — 공용 상수, 글, 숫자. 밸런스 숫자는 전부 여기에 둔다. */
(function (PG) {
  'use strict';

  PG.C = {
    VIEW_W: 1920, VIEW_H: 1080,      // 확대 1일 때 항상 보이는 영역(월드 단위)
    CAM_Y: 30,                       // 카메라 중심 y (아래 HUD 자리 때문에 살짝 내린다)
    WALL_X: 900, WALL_Y: 440,        // 전장 벽 안쪽 면 (±)
    DT: 1 / 60, SUBSTEPS: 2,         // 고정 시간 간격
    SAVE_KEY: 'packet-guard.save.v1'
  };

  // 충돌 그룹 비트
  PG.G = { ENEMY: 1, CORE: 2, BARRIER: 4, BOSS: 8, CIPHER: 16 };

  PG.CORE = {
    hp: 100, r: 62,
    damage: 10, fireRate: 3.2, shotSpeed: 1150, shotR: 7,
    crit: 0.08, critMul: 2.0, range: 1100,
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
    cipher:     { name: '암호 블록',   hp: 45,  speed: 0,   r: 24, mass: 2.5, dmg: 1.8,  gold: 2,  armor: 2, rest: 0.6,  acc: 700, aim: 900 },
    ransom_boss:{ name: '랜섬웨어',    hp: 30000,speed: 34,  r: 110,mass: 60,  dmg: 5, gold: 120,armor: 2, rest: 0.2,  acc: 420, aim: -60 }
  };
  PG.HURT_SRC = { ping: 'crawler', key: 'ransom_boss', shock: 'ransom_boss', cipher: 'ransom_boss', bug_mini: 'bug_worm' }; // 코어를 때린 것 → 피해를 모을 적
  PG.HP_SPREAD = 0.4;                // 같은 적도 체력이 ±20% 다르다(공격력 한 칸 차이로 한 방·두 방이 확 갈리지 않게)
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
    { id: 'zero_day',         kind: 'eco', name: '제로데이 패치',   desc: '장갑과 암호를 뚫고, 큰 적에게 처음 맞힌 탄은 반드시 치명타가 됩니다', stat: '보스·탱커 피해 +30% · 장갑 무시 · 블록 체력 절반' }
  ];
  // 무기. 카드로 골라 코어 둘레 자리(PG.ARM_SLOTS)에 단다. 같은 무기를 또 고르면 3단계까지 오르고, 짝이 되는 둘(from)을 모으면 하나로 진화하며 자리가 빈다
  // role: 화면에 보이는 역할 한 줄, up: 2·3단계에서 달라지는 것, sheet: 그림
  PG.ARM_SLOTS = 3;
  PG.WEAPONS = [
    { id: 'weapon_railgun',         kind: 'wpn', name: '레일건',        role: '한 줄 관통',      desc: '적이 가장 많이 겹친 줄을 겨눠 끝까지 꿰뚫습니다. 언 적은 깨뜨립니다', stat: '2.4초마다 · 줄 전체 관통', weak: '흩어진 떼',      up: ['벽에서 한 번 꺾임', '줄 폭 두 배'] },
    { id: 'weapon_laser',           kind: 'wpn', name: '레이저',        role: '단일 지속',       desc: '한 적을 계속 비춥니다. 오래 비출수록 뜨겁고 장갑과 보호막을 녹입니다. 레일건에 뚫린 적은 더 잘 녹습니다', stat: '2초 비추면 피해 4배', weak: '작은 떼',        up: ['적이 죽어도 열기 유지, 교란된 적에서 옆으로 튐', '둘을 동시에 비춤'] },
    { id: 'weapon_plasma_shotgun',  kind: 'wpn', name: '플라즈마 산탄', role: '근접 광역·밀침',  desc: '코앞까지 온 떼에 산탄을 퍼부어 뒤로 밀어냅니다', stat: '산탄 9발 · 사거리 짧음', weak: '멀리서 쏘는 적', up: ['산탄 13발', '바닥에 불길을 남김'] },
    { id: 'weapon_chain_lightning', kind: 'wpn', name: '체인 라이트닝', role: '떼 연쇄',         desc: '가까운 적에서 옆의 적으로 전기가 옮겨 갑니다. 차가운 적은 더 잘 통합니다', stat: '7번 옮겨 감', weak: '홀로 선 큰 적', up: ['11번 옮겨 감', '마지막 적에서 방전'] },
    { id: 'weapon_homing_missile',  kind: 'wpn', name: '유도 미사일',   role: '원거리·고속 추적', desc: '멀리 있는 적과 빠른 적을 끝까지 따라갑니다. 차가운 적에게는 더 세게 터집니다', stat: '미사일 4발 · 추적', weak: '코앞의 떼',      up: ['미사일 6발', '맞으면 작은 미사일로 갈라짐'] },
    { id: 'weapon_cryo_cannon',     kind: 'wpn', name: '냉각포',        role: '둔화·빙결',       desc: '냉기를 뿜어 느리게 하고, 오래 쐬면 얼려 세웁니다', stat: '1.5초 빙결', weak: '피해는 약함',     up: ['사거리 증가', '언 적이 죽으면 냉기가 번짐'] },
    { id: 'weapon_emp_cannon',      kind: 'wpn', name: 'EMP 포',        role: '장판 기절·보호막 끔', desc: '떼 한가운데 고리 장판을 깔아 기절시키고 보호막과 적의 핑을 끕니다', stat: '5초마다 · 1.2초 기절', weak: '장판 사이의 빈틈', up: ['장판이 넓어짐', '장판 둘, 더 자주'] },
    { id: 'evo_shatter_rail',  kind: 'evo', from: ['weapon_railgun', 'weapon_cryo_cannon'],         sheet: 'weapon_railgun',         name: '빙쇄 레일',     role: '얼리고 깨뜨림',   desc: '꿰뚫은 줄 둘레를 모두 얼리고, 언 적은 산산이 깨집니다', stat: '1.9초마다 · 빙결과 파쇄' },
    { id: 'evo_arc_storm',     kind: 'evo', from: ['weapon_chain_lightning', 'weapon_emp_cannon'],  sheet: 'weapon_chain_lightning', name: '아크 폭풍',     role: '번개 장판',       desc: '떼 위에 번개 구름을 띄워 안에 든 적을 계속 지지고 묶어 둡니다', stat: '구름 4초 · 보호막 끔' },
    { id: 'evo_plasma_swarm',  kind: 'evo', from: ['weapon_plasma_shotgun', 'weapon_homing_missile'], sheet: 'weapon_homing_missile', name: '플라즈마 군집', role: '추적 폭격',       desc: '플라즈마 미사일 떼가 저마다 적을 쫓아가 불길을 남깁니다', stat: '미사일 7발 · 불길' },
    { id: 'evo_arc_laser',     kind: 'evo', from: ['weapon_laser', 'weapon_chain_lightning'],       sheet: 'weapon_laser',           name: '방전 레이저',   role: '지속·떼 감전',    desc: '비추는 적에게서 둘레의 적으로 전기가 계속 튑니다', stat: '비추는 동안 넷에게 방전' }
  ];
  PG.armMul = function (id, lv) { return lv > 2 && PG.ARM.top[id] || PG.ARM.lv[lv - 1]; }; // 단계의 피해 배수
  PG.weapon = function (id) { for (var i = 0; i < PG.WEAPONS.length; i++) if (PG.WEAPONS[i].id === id) return PG.WEAPONS[i]; return null; };
  PG.card = function (id) { for (var i = 0; i < PG.CARDS.length; i++) if (PG.CARDS[i].id === id) return PG.CARDS[i]; return PG.weapon(id); };
  // 무기 숫자(js/weapons.js). dmg는 공격력 배수, lv: 단계마다 피해 배수
  PG.ARM = {
    r: 98, lv: [1, 2.6, 3], top: { weapon_railgun: 6.9, weapon_laser: 2.7, weapon_plasma_shotgun: 7.0, weapon_chain_lightning: 4.3, weapon_homing_missile: 2.7, weapon_cryo_cannon: 4.2, weapon_emp_cannon: 7.0 }, evo: 1.6, /* top: 무기마다 다른 3단계 배수 */ chill: { slow: 0.55, fade: 16, freeze: 1.5, boss: 0.25, shatter: 2.5, blast: 90, shard: 0.7, hurt: [1.25, 1.4, 1.55], at: 30 }, // hurt: 차가운 적이 받는 피해(냉각포 단계마다)
    jam: { hurt: [1.05, 1.37, 1.8], sec: 4 }, // EMP에 교란된 적이 받는 피해
    railgun: { every: 2.4, charge: 0.35, dmg: 5.5, w: 13, knock: 240 },
    laser: { range: 640, tick: 0.1, dmg: 0.0603, heat: 2, ramp: 3, shield: 4, keep: 0.6, turn: 7, second: 0.3, crack: 1.7, crackSec: 3, leak: 0.3 /* 2단계부터 교란된 적을 비추면 옆의 셋에게 튄다 */ /* 레일건이 꿰뚫은 적은 3초 동안 레이저에 더 녹는다 */ },
    plasma: { every: 1.25, range: 340, n: 9, n2: 13, arc: 0.95, dmg: 0.86, speed: 820, r: 8, knock: 170, burn: { r: 95, dur: 2.2, every: 0.4, dmg: 0.4 } },
    zap: { every: 1.5, range: 430, jump: 175, n: 7, n2: 11, dmg: 1.82, decay: 0.93, cold: 1.5, burst: 85, back: 0.12 } /* back: 옮겨 갈 곳이 없으면 큰 적에게 되돌아가 주는 피해 */,
    missile: { every: 2.5, n: 4, n2: 6, dmg: 0.596, r: 9, blast: 62, splash: 0.7, v0: 240, v1: 640, acc: 700, turn: 5.5, life: 4, gap: 0.09, kids: 2, kid: 0.3, cold: 1.5 /* 차가운 적에게 더 세게 터진다 */ },
    cryo: { range: 270, range2: 350, arc: 0.42, tick: 0.2, dmg: 0.712, chill: 17, turn: 4.5, burst: 120 },
    emp: { every: 4.4, every3: 3.9, fly: 0.45, r0: 40, r: 185, grow: 0.35, dur: 2.4, stun: 1.2, slow: 0.6, dmg: 1.9, r2: 230 },
    shatter: { every: 1.9, dmg: 11.5, w: 16, freeze: 2.6, band: 70, big: 1.6 } /* freeze는 every보다 길어야 다음 발에 깨진다. band: 광선 둘레에서 함께 어는 폭 */,
    storm: { every: 4.6, r: 180, dur: 4, tick: 0.25, n: 5, dmg: 2.55, stun: 0.12 },
    swarm: { every: 2.6, n: 7, dmg: 0.114, burn: { r: 70, dur: 1.8, every: 0.4, dmg: 0.4 } },
    prism: { dmg: 0.0924, n: 4, jump: 190, arc: 0.416 }
  };

  // 화력 단계: 고른 패치와 무기 수만큼 오른다. dmg: 공격력 배수, pierce: 모든 탄의 관통, boom: 처치한 자리의 폭발(반경, 공격력 대비 피해, 미는 힘). 폭발로 죽은 적도 터진다
  PG.POWER = [
    { dmg: 1,    pierce: 0, boom: null, say: '' },
    { dmg: 1.25, pierce: 0, boom: { r: 58, mul: 0.3, push: 80 },    say: '처치한 적이 터집니다' },
    { dmg: 1.45, pierce: 1, boom: { r: 76, mul: 0.55, push: 120 },  say: '탄이 적을 하나 뚫습니다' },
    { dmg: 2.2,  pierce: 1, boom: { r: 98, mul: 0.85, push: 170 },  say: '폭발이 줄줄이 번집니다' },
    { dmg: 2.9,  pierce: 2, boom: { r: 112, mul: 1, push: 210 },    say: '최대 화력' }
  ];
  PG.WAVE_HEAL = 0.25;               // 웨이브를 막아 내면 되찾는 체력(최대 체력 대비)
  PG.ELITE = { // 정예 변종. boom: 잡았을 때 폭발 반경 배수, shield: 최대 체력 대비 보호막(보호막은 leak만큼만 깎이고, 레이저가 녹이고 EMP가 끈다)
    fast:   { name: '돌격 정예', speed: 2.4, hp: 1.3, gold: 3, boom: 1.7, shield: 0 },
    shield: { name: '방패 정예', speed: 1.1, hp: 1.1, gold: 3, boom: 1.4, shield: 0.8 }
  };
  PG.SHIELD_LEAK = 0.5;
  PG.LAST_STAND = { at: 0.25, grace: 2, r: 460, push: 560 }; // 비상 차단: 한 판에 한 번, 체력이 25% 아래로 떨어지면 2초 무적, 떼를 밀어내고 오버클럭과 발열을 비운다
  PG.CARD_KIND = { atk: '공격', def: '방어·제어', eco: '경제·특수', wpn: '무기', evo: '무기 진화' };

  PG.CARD_NUM = {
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
    zeroDay: { boss: 1.3, cipher: 0.5, firstHp: 20 }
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
    { id: 'cpu',    name: 'CPU 클럭',  desc: '공격력',               max: 10, base: 500, grow: 1.35, per: 0.10, unit: '공격력 +{v}%' },
    { id: 'ram',    name: 'RAM',       desc: '코어 최대 체력',       max: 10, base: 480, grow: 1.35, per: 0.12, unit: '최대 체력 +{v}%' },
    { id: 'sink',   name: '방열판',    desc: '발열과 재사용 시간 감소', max: 10, base: 420, grow: 1.35, per: 0.05, unit: '발열·재사용 -{v}%' },
    { id: 'miner',  name: '자동 채굴', desc: '꺼 두어도 최대 8시간, 2% 속도로 채굴', max: 10, base: 560, grow: 1.4, per: 0.4, unit: '초당 골드 +{g}' }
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
      { t: 0.5, type: 'spam_bot', n: 40, every: 0.05, pattern: 'cluster' }, { t: 4, type: 'ransom_boss', n: 1, every: 0, pattern: 'side' }, { t: 9, type: 'spam_bot', n: 260, every: 0.36, pattern: 'ring', cap: 42 }, { t: 18, type: 'spam_bot', n: 30, every: 0.05, pattern: 'cluster' }, { t: 24, type: 'bug_worm', n: 12, every: 5, pattern: 'side' }, { t: 34, type: 'crawler', n: 8, every: 7, pattern: 'ring' }, { t: 40, type: 'spam_bot', n: 35, every: 0.05, pattern: 'cluster' }, { t: 62, type: 'spam_bot', n: 35, every: 0.05, pattern: 'cluster' } ] }
  ];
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
