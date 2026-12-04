'use strict';
// THE MOSSY CRYPT — WS-5 (Phase 3) harness: traps, secret rooms, elites,
// merchant/economy, consumables, determinism.
//
// Boots the REAL game script (src/ modules) in Node vm with a stubbed
// DOM/canvas layer (same pattern as mc-ws4-regression.cjs), then appends
// the two WS-5 modules explicitly (they are not in load-order.json yet —
// the coordinator registers them at integration, per the design doc).
// Usage: node tests/harness/mc-phase3-ws5.cjs
// Exits 0 only when every check passes.
//
// Honest scope note: the shared-file wiring (trap trigger inside
// tryMove, merchant keys, consumable pickup, elite drop inside
// playerAttack) lives in docs/release/PHASE3-PATCHES-ws5.md and is
// applied by the coordinator — it is NOT in the loaded game script yet.
// This harness therefore proves (a) every WS-5 function behaves as
// specified when called, (b) the real tryMove/damage flow composes with
// those functions in the exact order the patch specifies, and (c) the
// patch spec itself contains the exact anchor lines + code for that
// wiring. It does not claim the unapplied patch is already live.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');
const html = gameHtml();
const spec = fs.readFileSync(path.join(ROOT, 'docs', 'release', 'PHASE3-PATCHES-ws5.md'), 'utf8');
const featuresSrc = fs.readFileSync(path.join(ROOT, 'src', 'dungeon', 'features.js'), 'utf8');
const economySrc = fs.readFileSync(path.join(ROOT, 'src', 'progression', 'economy.js'), 'utf8');
const script = gameScript()
  + '\n// ---- src/dungeon/features.js (WS-5, appended by harness) ----\n' + featuresSrc
  + '\n// ---- src/progression/economy.js (WS-5, appended by harness) ----\n' + economySrc;

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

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

function boot() {
  function makeEl(id) {
    const el = {
      id, textContent: '', innerHTML: '', style: {}, children: [],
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
      getContext: () => ctxStub,
    };
    return el;
  }
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'merchantOverlay', 'merchantStock', 'merchantGold',
    'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'consBomb', 'consBandage', 'consSmoke'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  const documentStub = {
    getElementById: (id) => {
      if (!elements[id]) elements[id] = makeEl(id);
      return elements[id];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: () => makeEl('dyn'),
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
  vm.runInContext(script, sandbox, { filename: 'index.html-game+ws5' });
  return { G: sandbox, elements };
}

// A flat all-floor board for deterministic placement tests (rooms are
// fabricated rects; the placement helpers only use room bounds + the
// isFloor/enemyAt/itemAt guards, so this is faithful to the real call).
function flatFloor(G, seed) {
  G.startGame();
  // resetRun() re-seeds randomly (G02): re-seed AFTER start so the
  // placement calls below are actually deterministic for `seed`.
  G.RNG.setSeed(seed);
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  G.enemies = []; G.items = []; G.traps = []; G.secretRoom = null; G.merchant = null;
  // The synthetic floor replaces the real generated floor: clear the
  // G04 generation bookkeeping (due weapon / placed potions) so
  // validateFloor() judges the synthetic floor on its own contents.
  G.genWeaponDueIdx = null; G.genPotionsPlaced = 0;
  G.genPotionsBefore = G.player.potions; G.genDrunkBefore = G.totalPotionsDrunk;
  G.player.x = 5; G.player.y = 5; G.player.hp = 32; G.player.maxhp = 32;
  G.player.consumables = { bomb: 1, bandage: 1, smoke: 1 };
  G.stairs = { x: 20, y: 15 };
  return [
    { x: 1, y: 1, w: 8, h: 6, cx: 5, cy: 4 },
    { x: 11, y: 1, w: 8, h: 6, cx: 15, cy: 4 },
    { x: 1, y: 9, w: 8, h: 6, cx: 5, cy: 12 },
    { x: 11, y: 9, w: 8, h: 6, cx: 15, cy: 12 },
  ];
}

// ============ 1. Traps ============
{
  const { G } = boot();
  const rooms = flatFloor(G, 7);
  const n = G.placeTraps(G.grid, rooms, 1);
  const kinds = new Set(G.traps.map((t) => t.kind));
  const allArmed = G.traps.every((t) => t.armed && !t.triggered);
  const onFloor = G.traps.every((t) => G.isFloor(t.x, t.y));
  const notOnSpawn = G.traps.every((t) => !(t.x === G.player.x && t.y === G.player.y));
  const notOnStairs = G.traps.every((t) => !(t.x === G.stairs.x && t.y === G.stairs.y));
  const unique = new Set(G.traps.map((t) => t.x + ',' + t.y)).size === G.traps.length;
  check('WS5-T1 placeTraps: 2-6 traps placed, all armed+hidden, on floor tiles, never on spawn/stairs, no duplicates',
    n >= 2 && n <= 6 && G.traps.length === n && allArmed && onFloor && notOnSpawn && notOnStairs && unique,
    'n=' + n + ' kinds=' + [...kinds].join(','));
}
for (const kind of ['spike', 'poison', 'dart']) {
  const { G } = boot();
  flatFloor(G, 11);
  // Put the trap under the hero's next step and walk onto it with the
  // real tryMove, then fire triggerTrap in the exact order the patch
  // specifies (move -> pickup -> trap -> stairs). The 3-line insertion
  // itself is covered by the spec-text check WS5-P1 below.
  const tx = G.player.x + 1, ty = G.player.y;
  G.traps = [{ x: tx, y: ty, kind, armed: true, triggered: false }];
  const hpBefore = G.player.hp;
  G.messages = [];
  G.tryMove(1, 0);
  const t = G.traps[0];
  const stepped = G.player.x === tx && G.player.y === ty;
  G.triggerTrap(G.trapAt(tx, ty));
  check('WS5-T2 trap "' + kind + '" triggers on step: damage dealt, disarmed, glyph visible (triggered=true), logged',
    stepped && G.player.hp < hpBefore && t.armed === false && t.triggered === true
      && G.TRAP_GLYPH[kind] && G.messages.some((m) => /damage/.test(m)),
    'hp ' + hpBefore + '->' + G.player.hp + ' glyph=' + G.TRAP_GLYPH[kind]);
}
{
  const { G } = boot();
  flatFloor(G, 13);
  G.traps = [{ x: 6, y: 5, kind: 'spike', armed: false, triggered: true }];
  const hpBefore = G.player.hp;
  G.triggerTrap(G.traps[0]); // disarmed trap must not fire twice
  check('WS5-T3 disarmed trap never re-triggers (no damage on second step)',
    G.player.hp === hpBefore, 'hp=' + G.player.hp);
}
{
  const { G } = boot();
  flatFloor(G, 17);
  G.player.hp = 3;
  G.traps = [{ x: 6, y: 5, kind: 'spike', armed: true, triggered: false }];
  G.triggerTrap(G.traps[0]);
  check('WS5-T4 lethal trap kills the hero (hp 0, game over)',
    G.player.hp === 0 && G.gameState === 'dead', 'hp=' + G.player.hp + ' state=' + G.gameState);
}

// ============ 2. Secret rooms ============
{
  // Find a seed that yields a secret room (50% gate), then prove the
  // room, its loot, and the one-time entry log.
  let found = null;
  for (let seed = 1; seed <= 60 && !found; seed++) {
    const { G } = boot();
    const rooms = flatFloor(G, seed);
    const room = G.placeSecretRoom(rooms, 2);
    if (room) found = { G, room, seed };
  }
  check('WS5-S1 placeSecretRoom yields a room on some seed (50% gate is real, not always-on/off)',
    !!found, found ? 'seed=' + found.seed : 'none in 60 seeds');
  if (found) {
    const { G, room } = found;
    const lootInside = G.items.filter((it) =>
      it.x >= room.x && it.x < room.x + room.w && it.y >= room.y && it.y < room.y + room.h);
    const hasGold = lootInside.some((it) => it.kind === 'gold');
    check('WS5-S2 secret room carries bonus loot inside its bounds (gold + potion/consumable)',
      lootInside.length >= 1 && hasGold, 'loot=' + lootInside.map((i) => i.kind).join(','));
    G.player.x = room.cx; G.player.y = room.cy; G.messages = [];
    const entered = G.checkSecretRoomEntry();
    const logged = G.messages.some((m) => /hidden cache/i.test(m));
    const again = G.checkSecretRoomEntry();
    check('WS5-S3 first entry logs "hidden cache" once (found=true, second entry silent)',
      entered && room.found === true && logged && again === false,
      'entered=' + entered + ' logged=' + logged + ' again=' + again);
    const v = G.validateFloor();
    check('WS5-S4 secret-room loot keeps validateFloor() green',
      v === true || (v && v.ok), JSON.stringify(v));
  }
}
{
  const { G } = boot();
  const rooms = flatFloor(G, 19);
  const room = G.placeSecretRoom([{ x: 1, y: 1, w: 8, h: 6, cx: 5, cy: 4 }], 2); // <3 rooms
  check('WS5-S5 placeSecretRoom returns null when too few rooms exist (0-1 per floor, never forced)',
    room === null && G.secretRoom === null, 'rooms=1');
  void rooms;
}

// ============ 3. Elites ============
{
  const { G } = boot();
  flatFloor(G, 23);
  G.floorNum = 3;
  const base = G.makeEnemy('skeleton', 8, 8);
  const hp0 = base.hp, atk0 = base.atk;
  G.makeElite(base);
  check('WS5-E1 makeElite: 2x hp, +2 atk, "Elite" name, elite flag set',
    base.elite === true && base.maxhp === hp0 * 2 && base.hp === hp0 * 2 && base.atk === atk0 + 2
      && base.name === 'Elite Skeleton',
    'hp ' + hp0 + '->' + base.hp + ' atk ' + atk0 + '->' + base.atk);
  check('WS5-E2 markElite is the same helper (alias)',
    typeof G.markElite === 'function' && G.markElite(G.makeEnemy('bat', 9, 9)).elite === true);
}
{
  const { G } = boot();
  flatFloor(G, 29);
  G.floorNum = 3;
  G.enemies = [G.makeEnemy('skeleton', 8, 8), G.makeEnemy('bat', 9, 9),
    G.makeEnemy('slime', 10, 10), G.makeEnemy('king', 12, 12)];
  const n = G.placeElites(3);
  const elites = G.enemies.filter((e) => e.elite);
  const kingElite = G.enemies.find((e) => e.boss).elite;
  check('WS5-E3 placeElites (floor 3): 1-2 elites, never the boss',
    n >= 1 && n <= 2 && elites.length === n && !kingElite, 'n=' + n);
  const { G: G2 } = boot();
  flatFloor(G2, 31);
  G2.floorNum = 2;
  G2.enemies = [G2.makeEnemy('skeleton', 8, 8), G2.makeEnemy('bat', 9, 9)];
  check('WS5-E4 placeElites: no elites before floor 3',
    G2.placeElites(2) === 0 && G2.enemies.every((e) => !e.elite));
}
{
  const { G } = boot();
  flatFloor(G, 37);
  G.floorNum = 3;
  let relicCalls = [];
  G.grantRelic = (source) => { relicCalls.push(source); return { id: 'test-relic', name: 'Test Relic' }; };
  const elite = G.makeElite(G.makeEnemy('skeleton', 8, 8));
  G.enemies = [elite];
  const goldBefore = G.gold;
  const bonus = G.onEliteKilled(elite);
  check('WS5-E5 elite kill: bonus gold paid + relic granted via grantRelic("elite") hook + logged',
    bonus >= 10 + 3 * 5 && G.gold === goldBefore + bonus && relicCalls.length === 1
      && relicCalls[0] === 'elite'
      && G.messages.some((m) => /Test Relic/.test(m) && /gold/.test(m)),
    'bonus=' + bonus + ' gold ' + goldBefore + '->' + G.gold);
}
{
  const { G } = boot();
  flatFloor(G, 41);
  G.floorNum = 3;
  // No grantRelic wired (pre-integration): elite still drops gold and
  // says so honestly instead of throwing.
  let threw = null;
  try {
    const elite = G.makeElite(G.makeEnemy('skeleton', 8, 8));
    G.onEliteKilled(elite);
  } catch (e) { threw = e; }
  check('WS5-E6 elite kill without the relic hook wired: no throw, bonus gold still paid, honest log',
    threw === null && G.gold > 0 && G.messages.some((m) => /crumbles to dust/.test(m)),
    threw ? String(threw) : 'gold=' + G.gold);
}
{
  // Elite drop through the real playerAttack kill path (patch adds the
  // onEliteKilled call there; here the hook is invoked the way the patch
  // specifies, against the real combat function).
  const { G } = boot();
  flatFloor(G, 43);
  G.floorNum = 3;
  let relicCalls = 0;
  G.grantRelic = () => { relicCalls++; return { id: 'r', name: 'Hook Relic' }; };
  const elite = G.makeElite(G.makeEnemy('bat', 6, 5));
  elite.hp = 1; elite.maxhp = 2;
  G.enemies = [elite];
  G.player.x = 5; G.player.y = 5;
  const goldBefore = G.gold;
  G.playerAttack(elite);
  const killed = G.enemies.indexOf(elite) === -1;
  // The patch's one-line insertion is exactly this call:
  if (killed && elite.elite) G.onEliteKilled(elite);
  check('WS5-E7 elite slain by playerAttack: enemy removed, kills+1, elite hook fires (patch call order)',
    killed && G.kills === 1 && relicCalls === 1 && G.gold > goldBefore,
    'kills=' + G.kills + ' relicCalls=' + relicCalls + ' gold ' + goldBefore + '->' + G.gold);
}

// ============ 4. Merchant / economy ============
{
  const { G } = boot();
  const rooms = flatFloor(G, 47);
  G.floorNum = 2;
  check('WS5-M1 merchant does NOT spawn off-schedule (floor 2)',
    G.placeMerchant(rooms, 2) === null && G.merchant === null);
  G.floorNum = 3;
  const m = G.placeMerchant(rooms, 3);
  const stockOk = m && m.stock && m.stock.length === 3
    && m.stock[0].type === 'potion' && m.stock[1].type === 'weapon' && m.stock[2].type === 'relic'
    && m.stock.every((s) => s.price > 0 && s.name);
  check('WS5-M2 merchant spawns on floor 3 with priced 3-item stock (potion/weapon/relic)',
    !!m && stockOk && G.isFloor(m.x, m.y),
    m ? 'at (' + m.x + ',' + m.y + ') prices=' + m.stock.map((s) => s.price).join('/') : 'no merchant');
  if (m) {
    const p13 = G.buildMerchantStock(13);
    check('WS5-M3 prices scale with depth (floor 13 stock costs more than floor 3)',
      p13.every((s, i) => s.price > m.stock[i].price),
      'f3=' + m.stock.map((s) => s.price).join('/') + ' f13=' + p13.map((s) => s.price).join('/'));
    const v = G.validateFloor();
    check('WS5-M4 merchant placement keeps validateFloor() green',
      v === true || (v && v.ok), JSON.stringify(v));
  }
}
{
  const { G } = boot();
  flatFloor(G, 53);
  G.floorNum = 8;
  const m = G.placeMerchant([
    { x: 1, y: 1, w: 8, h: 6, cx: 5, cy: 4 },
    { x: 11, y: 1, w: 8, h: 6, cx: 15, cy: 4 },
  ], 8);
  check('WS5-M5 merchant spawns on floor 8 (schedule 3/8/13/18/23)',
    !!m && G.MERCHANT_FLOORS.join(',') === '3,8,13,18,23');
}
{
  const { G, elements } = boot();
  flatFloor(G, 59);
  G.floorNum = 3;
  G.merchant = { x: 6, y: 5, stock: G.buildMerchantStock(3) };
  G.player.x = 5; G.player.y = 5; // adjacent
  G.gold = 1000;
  const potionsBefore = G.player.potions;
  const price0 = G.merchant.stock[0].price;
  const bought = G.buyItem(G.player, 0);
  const goldAfterPotion = G.gold;
  const boughtAgain = G.buyItem(G.player, 0);
  check('WS5-M6 buy potion: gold deducted by exact price, potion +1, re-buy of sold slot fails cleanly',
    bought && goldAfterPotion === 1000 - price0 && G.player.potions === potionsBefore + 1
      && boughtAgain === false && G.gold === goldAfterPotion,
    'price=' + price0 + ' gold 1000->' + G.gold);
  const wIdxBefore = G.player.weaponIdx;
  const price1 = G.merchant.stock[1].price;
  const expIdx = G.merchant.stock[1].idx; // capture before buy: the sold placeholder drops idx
  const boughtW = G.buyItem(G.player, 1);
  check('WS5-M7 buy weapon: gold deducted, weaponIdx becomes the offered weapon',
    boughtW && G.player.weaponIdx === expIdx
      && G.player.weaponIdx !== wIdxBefore && G.gold === goldAfterPotion - price1,
    'weaponIdx ' + wIdxBefore + '->' + G.player.weaponIdx);
  check('WS5-M8 merchant overlay renders stock + gold into the DOM',
    /Potion/.test(elements.merchantStock.textContent) && /SOLD/.test(elements.merchantStock.textContent)
      && String(elements.merchantGold.textContent) === String(G.gold),
    'stock=' + JSON.stringify(elements.merchantStock.textContent));
}
{
  const { G } = boot();
  flatFloor(G, 61);
  G.floorNum = 3;
  G.merchant = { x: 6, y: 5, stock: G.buildMerchantStock(3) };
  G.player.x = 5; G.player.y = 5;
  G.gold = 5; // poorer than the cheapest offer
  const cheapest = Math.min(...G.merchant.stock.map((s) => s.price));
  const wIdx = G.player.weaponIdx, pots = G.player.potions;
  const bought = G.buyItem(G.player, 0);
  check('WS5-M9 broke purchase fails cleanly: no gold spent, no item, no throw',
    bought === false && G.gold === 5 && G.player.potions === pots && G.player.weaponIdx === wIdx,
    'gold=5 cheapest=' + cheapest);
  // Relic slot with no relic hook wired: must fail BEFORE charging.
  G.gold = 1000;
  const boughtRelic = G.buyItem(G.player, 2);
  check('WS5-M10 relic buy without grantRelic wired: fails cleanly, gold untouched',
    boughtRelic === false && G.gold === 1000, 'gold=' + G.gold);
  let calls = 0;
  G.grantRelic = () => { calls++; return { id: 'r', name: 'Bought Relic' }; };
  const price2 = G.merchant.stock[2].price;
  const boughtRelic2 = G.buyItem(G.player, 2);
  check('WS5-M11 relic buy with grantRelic wired: gold deducted, hook called with "merchant"',
    boughtRelic2 === true && calls === 1 && G.gold === 1000 - price2,
    'price=' + price2 + ' gold=' + G.gold);
}
{
  const { G, elements } = boot();
  flatFloor(G, 67);
  G.floorNum = 3;
  G.merchant = { x: 6, y: 5, stock: G.buildMerchantStock(3) };
  G.player.x = 5; G.player.y = 5;
  G.gold = 100;
  const opened = G.openMerchant();
  const openFlag = G.merchantOpen;
  const overlayShown = !elements.merchantOverlay._cls.has('hidden');
  const closed = G.closeMerchant();
  const overlayHidden = elements.merchantOverlay._cls.has('hidden');
  check('WS5-M12 openMerchant adjacent: overlay shown, merchantOpen=true; closeMerchant hides it',
    opened && openFlag === true && overlayShown && closed && G.merchantOpen === false && overlayHidden,
    'opened=' + opened + ' openFlag=' + openFlag + ' shown=' + overlayShown);
  G.player.x = 10; G.player.y = 10; // not adjacent
  const openedFar = G.openMerchant();
  check('WS5-M13 openMerchant refuses when not adjacent (no overlay, no state change)',
    openedFar === false && elements.merchantOverlay._cls.has('hidden'));
  G.gold = 100;
  const cost = 10 + 3 * 2;
  const rerolled = G.rerollMerchantStock();
  check('WS5-M14 re-roll gold sink: stock refreshed, exact cost deducted, sold flags cleared',
    rerolled && G.gold === 100 - cost && G.merchant.stock.every((s) => !s.sold),
    'cost=' + cost + ' gold=' + G.gold);
  G.gold = 1;
  check('WS5-M15 broke re-roll fails cleanly (gold untouched)',
    G.rerollMerchantStock() === false && G.gold === 1);
}

// ============ 5. Consumables ============
{
  const { G } = boot();
  flatFloor(G, 71);
  G.player.consumables = { bomb: 1, bandage: 0, smoke: 0 };
  const bat = G.makeEnemy('bat', 6, 5); // hp 6 at floor 1: bomb (8) kills it
  bat.alerted = true;
  G.enemies = [bat];
  G.player.x = 5; G.player.y = 5;
  const turnsBefore = G.turnCount;
  const used = G.useBomb();
  check('WS5-C1 Bomb (B): adjacent enemy takes 8 (bat slain), count spent, one turn passes',
    used && G.enemies.length === 0 && G.kills === 1 && G.player.consumables.bomb === 0
      && G.turnCount === turnsBefore + 1,
    'kills=' + G.kills + ' turns ' + turnsBefore + '->' + G.turnCount);
}
{
  const { G } = boot();
  flatFloor(G, 73);
  G.player.consumables = { bomb: 1, bandage: 0, smoke: 0 };
  G.enemies = [];
  const turnsBefore = G.turnCount;
  const used = G.useBomb();
  check('WS5-C2 Bomb with no adjacent enemy: not spent, no turn consumed',
    used === false && G.player.consumables.bomb === 1 && G.turnCount === turnsBefore);
  G.player.consumables = { bomb: 0, bandage: 0, smoke: 0 };
  check('WS5-C3 Bomb with none carried: fails cleanly, no turn consumed',
    G.useBomb() === false && G.turnCount === turnsBefore);
}
{
  const { G } = boot();
  flatFloor(G, 79);
  G.player.hp = 20; G.player.maxhp = 32;
  G.player.consumables = { bomb: 0, bandage: 1, smoke: 0 };
  const turnsBefore = G.turnCount;
  const used = G.useBandage();
  check('WS5-C4 Bandage (N): +8 HP exactly, count spent, one turn passes',
    used && G.player.hp === 28 && G.player.consumables.bandage === 0
      && G.turnCount === turnsBefore + 1,
    'hp=20->' + G.player.hp);
  G.player.hp = 32;
  G.player.consumables.bandage = 1;
  const usedFull = G.useBandage();
  check('WS5-C5 Bandage at full HP: not spent, no turn consumed',
    usedFull === false && G.player.consumables.bandage === 1 && G.turnCount === turnsBefore + 1);
}
{
  // C6a: isolate useSmoke()'s own effect from the enemy turn — stub
  // endTurn so the UNPATCHED enemyTurn (which re-alerts at d<=12) does
  // not run. The re-alert is exactly what patch §3b (smokeUntil skip
  // in enemyTurn) fixes at integration; the WS5-P8 check asserts the
  // patch text, and C6b below proves the turn/count effects live.
  const { G } = boot();
  flatFloor(G, 83);
  G.player.consumables = { bomb: 0, bandage: 0, smoke: 1 };
  const skel = G.makeEnemy('skeleton', 6, 5);
  skel.alerted = true;
  G.enemies = [skel];
  const turnsBefore = G.turnCount;
  const realEndTurn = G.endTurn;
  G.endTurn = function () {};
  const used = G.useSmoke();
  G.endTurn = realEndTurn;
  check('WS5-C6 Smoke (V): adjacent alerted enemy de-alerted + smokeUntil set, count spent, smoke logged',
    used && skel.alerted === false && skel.smokeUntil === turnsBefore + 1
      && G.player.consumables.smoke === 0
      && G.messages.some((m) => /lose track of you/.test(m)),
    'alerted=' + skel.alerted + ' smokeUntil=' + skel.smokeUntil);
}
{
  // C6b: with the real endTurn, smoke spends one turn and one smoke.
  const { G } = boot();
  flatFloor(G, 84);
  G.player.consumables = { bomb: 0, bandage: 0, smoke: 1 };
  const skel = G.makeEnemy('skeleton', 6, 5);
  skel.alerted = true;
  G.enemies = [skel];
  const turnsBefore = G.turnCount;
  const used = G.useSmoke();
  check('WS5-C6b Smoke (V) live: one turn passes, smoke spent, smokeUntil window set',
    used && G.turnCount === turnsBefore + 1 && G.player.consumables.smoke === 0
      && skel.smokeUntil === turnsBefore + 1,
    'turns ' + turnsBefore + '->' + G.turnCount + ' smokeUntil=' + skel.smokeUntil);
}
{
  // Fresh boot: the adjacent enemy was never alerted, so there is
  // nothing for the smoke to hide the hero from.
  const { G } = boot();
  flatFloor(G, 85);
  G.player.consumables = { bomb: 0, bandage: 0, smoke: 1 };
  const skel = G.makeEnemy('skeleton', 6, 5); // alerted defaults false
  G.enemies = [skel];
  const turnsBefore = G.turnCount;
  const usedAgain = G.useSmoke();
  check('WS5-C7 Smoke with no alerted adjacent enemy: not spent, no turn consumed',
    usedAgain === false && G.player.consumables.smoke === 1 && G.turnCount === turnsBefore);
}
{
  const { G } = boot();
  const rooms = flatFloor(G, 89);
  // Force the 60% loot gate open across seeds: at least one seed spawns.
  let spawned = null;
  for (let seed = 1; seed <= 40 && !spawned; seed++) {
    const { G: G2 } = boot();
    const rooms2 = flatFloor(G2, seed);
    const it = G2.spawnConsumableLoot(rooms2, 1);
    if (it) spawned = { G: G2, it };
  }
  check('WS5-C8 consumable loot spawns as an item (kind consumable, valid sub, on a floor tile)',
    !!spawned && spawned.it.kind === 'consumable'
      && ['bomb', 'bandage', 'smoke'].includes(spawned.it.sub)
      && spawned.G.isFloor(spawned.it.x, spawned.it.y),
    spawned ? 'sub=' + spawned.it.sub + ' at (' + spawned.it.x + ',' + spawned.it.y + ')' : 'none in 40 seeds');
  void rooms;
}

// ============ 6. Determinism ============
{
  function runPlacement(seed) {
    const { G } = boot();
    const rooms = flatFloor(G, seed);
    G.floorNum = 3;
    G.enemies = [G.makeEnemy('skeleton', 8, 8), G.makeEnemy('bat', 9, 9), G.makeEnemy('slime', 10, 10)];
    G.placeTraps(G.grid, rooms, 3);
    const secret = G.placeSecretRoom(rooms, 3);
    G.placeElites(3);
    const merch = G.placeMerchant(rooms, 3);
    G.spawnConsumableLoot(rooms, 3);
    return JSON.stringify({
      traps: G.traps, secret, elites: G.enemies.filter((e) => e.elite).map((e) => [e.type, e.hp, e.atk]),
      merchant: merch && { x: merch.x, y: merch.y, stock: merch.stock },
      items: G.items,
    });
  }
  const a = runPlacement(99);
  const b = runPlacement(99);
  const c = runPlacement(100);
  check('WS5-D1 determinism: same seed + same actions = identical traps/secret/elites/merchant/loot; different seed differs',
    a === b && a !== c, 'identical=' + (a === b) + ' differs=' + (a !== c));
}

// ============ 7. Patch-spec wiring assertions ============
// The coordinator applies these; the harness asserts the spec contains
// the exact anchors + code so a dropped wiring is caught here, not live.
check('WS5-P1 spec wires trap trigger + secret entry into tryMove (anchor: stairs check)',
  /triggerTrap\(/.test(spec) && /checkSecretRoomEntry\(\)/.test(spec)
    && /Stairs — descending costs a turn/.test(spec));
check('WS5-P2 spec wires merchant bump-open + consumable pickup into tryMove',
  /merchantAt\(nx, ny\)/.test(spec) && /kind === "consumable"/.test(spec)
    && /player\.consumables\[it\.sub\]/.test(spec));
check('WS5-P3 spec wires elite relic drop into playerAttack kill path',
  /onEliteKilled\(e\)/.test(spec) && /You slew the/.test(spec));
check('WS5-P4 spec wires M/B/N/V + 1-3 buy + Esc close into input.js (BINDINGS + dispatchAction)',
  /"merchant"/.test(spec) && /"bomb"/.test(spec) && /"bandage"/.test(spec) && /"smoke"/.test(spec)
    && /dispatchAction\("buy"/.test(spec) && /Escape/.test(spec));
check('WS5-P5 spec wires generation hooks into genFloorAttempt (traps/secret/elites/merchant/loot)',
  /placeTraps\(grid, rooms, floorNum\)/.test(spec) && /placeSecretRoom\(rooms, floorNum\)/.test(spec)
    && /placeElites\(floorNum\)/.test(spec) && /placeMerchant\(rooms, floorNum\)/.test(spec)
    && /spawnConsumableLoot\(rooms, floorNum\)/.test(spec));
check('WS5-P6 spec wires state.js init (player.consumables + traps/secretRoom/merchant globals)',
  /consumables/.test(spec) && /traps = \[\]/.test(spec) && /secretRoom = null/.test(spec)
    && /merchant = null/.test(spec));
check('WS5-P7 spec gives exact merchant overlay HTML + load-order entries',
  /merchantOverlay/.test(spec) && /merchantBuy0/.test(spec)
    && /src\/dungeon\/features\.js/.test(spec) && /src\/progression\/economy\.js/.test(spec));
check('WS5-P8 spec gives exact smoke skip in enemyTurn (smokeUntil)',
  /smokeUntil/.test(spec) && /enemyTurn/.test(spec));

// ============ 8. No-regression spot checks (existing behavior intact) ============
{
  const { G } = boot();
  G.startGame();
  const hp0 = G.player.hp;
  // A plain move on a fresh floor still costs exactly one turn.
  let moved = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (G.isFloor(G.player.x + dx, G.player.y + dy) && !G.enemyAt(G.player.x + dx, G.player.y + dy)) {
      const t = G.turnCount;
      G.tryMove(dx, dy);
      moved = G.turnCount === t + 1;
      break;
    }
  }
  check('WS5-R1 existing move still costs exactly one turn (no regression)',
    moved && G.gameState === 'playing', 'moved=' + moved);
  const v = G.validateFloor();
  check('WS5-R2 fresh generated floor still validates',
    v === true || (v && v.ok), JSON.stringify(v));
  void hp0;
}

console.log('\nWS-5 CHECKS: ' + passCount + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — ' + failures.join(', ') : ''));
process.exit(failures.length ? 1 : 0);
