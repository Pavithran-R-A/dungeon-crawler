'use strict';
// WS-6 INDEPENDENT PROBE — anchor checks 4a/4b + retune values from live game state.
// Written fresh for WS-6 (boot stub copied from the integration harness so the
// game boots identically; every CHECK below is my own, with different seeds
// and a different elite type than the phase-4 harness uses).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};
const { gameScript } = require('../tests/harness/load-game.cjs');
const script = gameScript();

// ---------- stub DOM (WS-3 shape: all Phase 4-7 UI ids present) ----------
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
    querySelector: () => null,
    querySelectorAll: () => [],
    focus: () => {},
  };
  return el;
}
const gradStub = { addColorStop: () => {} };
const ctxStub = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return (...a) => undefined;
    return undefined;
  },
  set: () => true,
});

function boot(sc) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'buildSummaryLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
    'boonLine', 'dailyInfo', 'seedInput', 'dailyBtn', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id, {}); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', {}),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(sc, sandbox, { filename: 'mc-phase8-integration' });
  return sandbox;
}


// ---- P1. Retune values live from game state ----
{
  const G = boot(script);
  const types = G.ENEMY_TYPES || {};
  check('P1 thief minFloor 4', types.thief && types.thief.minFloor === 4, 'got ' + (types.thief && types.thief.minFloor));
  check('P2 acolyte minFloor 4', types.acolyte && types.acolyte.minFloor === 4, 'got ' + (types.acolyte && types.acolyte.minFloor));
  check('P3 archer minFloor still 3', types.archer && types.archer.minFloor === 3, 'got ' + (types.archer && types.archer.minFloor));
  const nm = G.getDifficulty('nightmare');
  check('P4 Nightmare atkMult 1.2', nm && nm.enemyAtkMult === 1.2, 'got ' + (nm && nm.enemyAtkMult));
  check('P5 Nightmare hpMult 1.3', nm && nm.enemyHpMult === 1.3, 'got ' + (nm && nm.enemyHpMult));
  check('P6 Nightmare potionDropMult 0.85', nm && nm.potionDropMult === 0.85, 'got ' + (nm && nm.potionDropMult));
  const del = G.getDifficulty('delver');
  check('P7 Delver 0.8/0.8/2 potions', del && del.enemyHpMult === 0.8 && del.enemyAtkMult === 0.8 && del.startingPotions === 2);
  const wan = G.getDifficulty('wanderer');
  check('P8 Wanderer 1/1/1 potion', wan && wan.enemyHpMult === 1 && wan.enemyAtkMult === 1 && wan.startingPotions === 1);
  const combatSrc = fs.readFileSync(path.join(ROOT, 'src', 'combat', 'combat.js'), 'utf8');
  check('P9 kill potion-drop literal 0.40 in combat.js', /0\.40 \* potionDropMult\(\)/.test(combatSrc));
}

// ---- P2. Anchor 4a: boss atk = round(base x atkMult), live spawned bosses ----
function bossAtkCheck(diffId, floor, seeds) {
  const baseAtk = floor === 5 ? 6 : 13; // king def.atk(5)=6; BOSS_TABLE[25].atk=13 — read live below
  for (const seed of seeds) {
    const G = boot(script);
    G.setDifficulty(diffId);
    G.resetRun('knight', seed);
    G.floorNum = floor;
    G.genFloor();
    const bosses = G.enemies.filter((e) => e.boss);
    const mult = G.getDifficulty(diffId).enemyAtkMult;
    const hpMult = G.getDifficulty(diffId).enemyHpMult;
    // Live base values: king from ENEMY_TYPES, sovereign from BOSS_TABLE.
    const liveBaseAtk = floor === 5 ? G.ENEMY_TYPES.king.atk(5) : G.BOSS_TABLE[25].atk;
    const liveBaseHp = floor === 5 ? G.ENEMY_TYPES.king.hp(5) : G.BOSS_TABLE[25].hp;
    const expAtk = Math.max(1, Math.round(liveBaseAtk * mult));
    const expHp = Math.max(1, Math.round(liveBaseHp * hpMult));
    const b = bosses[0];
    check('P10 4a ' + diffId + ' floor ' + floor + ' seed ' + seed + ': 1 boss, atk ' + expAtk + ' (round(' + liveBaseAtk + 'x' + mult + ')), maxhp ' + expHp,
      bosses.length === 1 && b && b.atk === expAtk && b.maxhp === expHp,
      'bosses=' + bosses.length + ' atk=' + (b && b.atk) + ' maxhp=' + (b && b.maxhp) + ' name=' + (b && b.name));
  }
}
bossAtkCheck('nightmare', 5, [11, 22, 33]);
bossAtkCheck('nightmare', 25, [11, 22, 33]);
bossAtkCheck('delver', 5, [11]); // control: 0.8x mult must also hold (atk 5, hp 40)

// ---- P3. Anchor 4b: E3 elite grant genuinely bumps relicsFound (F-2 fix) ----
// Different seed (5150) and elite type ('bat') than the phase-4 harness (2001/skeleton).
function adjacentFreeTile(G) {
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const x = G.player.x + dx, y = G.player.y + dy;
    if (G.isFloor(x, y) && !G.enemyAt(x, y) && !(G.stairs && G.stairs.x === x && G.stairs.y === y)) return { x, y, dx, dy };
  }
  return null;
}
{
  const G = boot(script);
  G.setDifficulty('wanderer');
  G.resetRun('knight', 5150);
  G.enemies = []; G.items = []; G.traps = []; G.shrines = []; G.vaults = []; G.fountains = [];
  G.merchant = null; G.merchantOpen = false; G.secretRoom = null;
  const t = adjacentFreeTile(G);
  const elite = G.makeElite(G.makeEnemy('bat', t.x, t.y));
  elite.hp = 2; elite.maxhp = 2;
  G.enemies = [elite];
  const relicsBefore = G.player.relics.length;
  const foundBefore = G.runStats.relicsFound || 0;
  const cursedBefore = G.runStats.cursedRelicsFound || 0;
  G.playerAttack(elite);
  check('P11 4b elite kill grants a relic', G.player.relics.length === relicsBefore + 1, 'relics ' + relicsBefore + ' -> ' + G.player.relics.length);
  check('P12 4b elite kill bumps relicsFound by exactly 1', (G.runStats.relicsFound || 0) - foundBefore === 1, 'relicsFound ' + foundBefore + ' -> ' + G.runStats.relicsFound);
  check('P13 4b elite kill records eliteKills=1', G.runStats.eliteKills === 1, 'eliteKills=' + G.runStats.eliteKills);
  // Ground pickup adds exactly one more (the E4 shape).
  const t2 = adjacentFreeTile(G);
  G.items = [{ kind: 'relic', relicId: 'lucky-coin', x: t2.x, y: t2.y, unidentified: true }];
  const foundBeforeE4 = G.runStats.relicsFound;
  G.dispatchAction('move', { dx: t2.dx, dy: t2.dy });
  check('P14 4b ground pickup adds exactly 1 more to relicsFound', G.runStats.relicsFound === foundBeforeE4 + 1,
    'relicsFound ' + foundBeforeE4 + ' -> ' + G.runStats.relicsFound);
  check('P15 4b cursedRelicsFound never decreases', (G.runStats.cursedRelicsFound || 0) >= cursedBefore);
}
// ---- P4. F-2 cursed branch by volume, independent seed ----
{
  const G = boot(script);
  G.setDifficulty('wanderer');
  G.resetRun('knight', 999);
  G.genFloor();
  const foundBefore = G.runStats.relicsFound || 0;
  const cursedBefore = G.runStats.cursedRelicsFound || 0;
  let granted = 0, cursedGranted = 0;
  for (let i = 0; i < 10; i++) {
    const r = G.grantRelic('shrine');
    if (!r) break;
    granted++;
    if (r.cursed) cursedGranted++;
  }
  check('P16 10-grant loop: relicsFound delta == grants made', (G.runStats.relicsFound || 0) - foundBefore === granted,
    'granted=' + granted + ' delta=' + ((G.runStats.relicsFound || 0) - foundBefore));
  check('P17 10-grant loop: cursedRelicsFound delta == cursed grants', (G.runStats.cursedRelicsFound || 0) - cursedBefore === cursedGranted,
    'cursedGranted=' + cursedGranted + ' delta=' + ((G.runStats.cursedRelicsFound || 0) - cursedBefore));
}
console.log(failures.length
  ? '\nWS-6 PROBE FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nWS-6 PROBE ALL PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);
