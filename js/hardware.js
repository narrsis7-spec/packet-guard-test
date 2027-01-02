(function (PG) {
  'use strict';
  var prices = [10, 15, 19, 24, 45, 95, 140, 205, 300, 440];
  function item(id, tab, name, max, per, need, open, unit, ready) {
    return { id: id, tab: tab, name: name, max: max, per: per, need: need, open: open, unit: unit, ready: ready !== false };
  }
  PG.HW = [
    item('power','atk','기본 화력',Infinity,0.05,null,0,'%'),
    item('weapon','atk','무기 화력',10,0.05,'power',4,'%'),
    item('speed','atk','발사 속도',10,0.04,'power',0,'%'),
    item('crit','atk','치명 확률',10,0.01,'power',0,'%'),
    item('critDamage','atk','치명 피해',10,0.05,'crit',5,'%'),
    item('blast','atk','폭발 효율',5,0.03,'weapon',5,'%'),
    item('frost','atk','냉기 효율',5,0.03,'weapon',5,'%'),
    item('electric','atk','전기 효율',5,0.03,'weapon',5,'%'),
    item('pierce','atk','관통 효율',5,0.03,'weapon',5,'%'),
    item('swarm','atk','군체 효율',5,0.03,'weapon',5,'%'),
    item('startWeapon','atk','시작 무기',1,1,'power',5,'개'),
    item('weaponSlot','atk','무기 칸',2,1,'weapon',5,'칸'),
    item('health','def','최대 체력',Infinity,0.06,null,0,'%'),
    item('armor','def','장갑',10,0.03,'health',0,'%'),
    item('shield','def','보호막',10,0.05,'health',0,'%'),
    item('regen','def','재생',10,0.001,'health',5,'%'),
    item('cooler','def','방열판',10,0.0325,'health',0,'%'),
    item('backup','def','예비 전원',5,0.048,'armor',10,'%'),
    item('revive','def','부활',2,1,'regen',5,'회'),
    item('gold','util','골드',10,0.03,null,0,'%'),
    item('chip','util','칩',10,0.01,'gold',5,'%'),
    item('eliteChest','util','정예 상자 확률',10,0.01,'gold',5,'%'),
    item('miner','util','자동 채굴',10,0.4,'gold',0,'골드'),
    item('reroll','util','리롤',3,1,'gold',0,'회'),
    item('vaccine','util','긴급 백신',2,1,'gold',0,'회'),
    item('catalystSlot','util','촉매 칸',2,1,'eliteChest',5,'칸'),
    item('cooling','auto','냉각',2,1,null,0,'단'),
    item('rapid','auto','연사',2,1,null,0,'단'),
    item('firewall','auto','방화벽',2,1,null,0,'단'),
    item('repair','auto','수리',2,1,null,0,'단')
  ];
  function find(id) { return PG.HW.find(function (u) { return u.id === id; }); }
  function cost(id, lv) {
    var u = find(id), n = lv + 1, p = PG.Hardware && PG.Hardware.prices || prices;
    if (!u || lv < 0 || !Number.isInteger(lv) || lv >= u.max) return Infinity;
    if (n <= 10) return p[lv];
    if (n <= 30) return Math.ceil(p[9] * Math.pow(1.1, n - 10));
    return Math.ceil(p[9] * Math.pow(1.1, 20)) + 300 * (n - 30);
  }
  function effect(id, lv) {
    var u = find(id); if (!u) return 0;
    lv = Math.max(0, Math.min(u.max, Math.floor(lv || 0)));
    if (id === 'power') return (Math.min(lv, 3) * 8 + Math.min(Math.max(lv - 3, 0), 3) * 5 + Math.min(Math.max(lv - 6, 0), 4) * 2.75 + Math.max(lv - 10, 0) * 5) / 100;
    if (id === 'health') return (Math.min(lv, 3) * 10 + Math.min(Math.max(lv - 3, 0), 3) * 6 + Math.min(Math.max(lv - 6, 0), 4) * 3 + Math.max(lv - 10, 0) * 6) / 100;
    return Math.round(u.per * lv * 1e8) / 1e8;
  }
  function state(s, id) {
    var u = find(id); if (!u) return { open: false, why: '없는 항목', cost: Infinity, ok: false, max: true };
    var lv = s.hw[id] || 0, max = lv >= u.max, why = '';
    if (!u.ready) why = '준비 중';
    else if (u.need && !(s.hw[u.need] > 0)) why = find(u.need).name + ' 1단 필요';
    else if ((u.open && (u.open === 4 ? s.best < 4 : s.bossBest < u.open)) || (lv > 0 && (id === 'weaponSlot' || id === 'catalystSlot' || id === 'revive') && s.bossBest < 5 * (lv + 1)) || (lv > 0 && u.tab === 'auto' && s.bossBest < 5)) why = (lv > 0 ? (u.tab === 'auto' ? 5 : 5 * (lv + 1)) : u.open) + '웨이브 필요';
    return { open: !why, why: why, cost: cost(id, lv), ok: !why && !max && s.chips >= cost(id, lv), max: max };
  }
  function buy(s, id) {
    var next = Object.assign({}, s, { hw: Object.assign({}, s.hw), spent: Object.assign({}, s.spent), auto: Object.assign({}, s.auto) });
    PG.Save.accrue(next);
    var st = state(next, id); if (!st.ok) return false;
    next.chips = Math.round((next.chips - st.cost) * 1e6) / 1e6;
    next.hw[id] = (next.hw[id] || 0) + 1;
    if (find(id).tab === 'auto') next.auto[id] = true;
    next.spent[id] = (next.spent[id] || 0) + st.cost;
    if (!PG.Save.store(next)) return false;
    Object.assign(s, next); return true;
  }
  function refund(s) {
    var amount = PG.HW.reduce(function (a, u) { var n = s.spent[u.id]; return a + (typeof n === 'number' && isFinite(n) && n > 0 ? n : 0); }, 0);
    var hw = Object.assign({}, s.hw), spent = Object.assign({}, s.spent);
    PG.HW.forEach(function (u) { delete hw[u.id]; delete spent[u.id]; });
    var auto = Object.assign({}, s.auto, { cooling: false, rapid: false, firewall: false, repair: false });
    delete auto.chest;
    var next = Object.assign({}, s);
    PG.Save.accrue(next);
    next.chips = Math.round((next.chips + amount) * 1e6) / 1e6;
    next.hw = hw; next.spent = spent; next.auto = auto;
    if (!PG.Save.store(next)) return false;
    Object.assign(s, next); return true;
  }
  PG.Hardware = { prices: prices, cost: cost, effect: effect, state: state, buy: buy, refund: refund };
  if (typeof module !== 'undefined' && module.exports) module.exports = PG;
})(globalThis.PG = globalThis.PG || {});
