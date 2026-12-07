'use strict';
// THE MOSSY CRYPT — MC-102..MC-110 + MC-087 contract + validateFloor
// regression harness (W-MC102, Wave A).
//
// Every section FIRST reproduces its finding on the frozen baseline
// (4d41ce1) — each check is written to FAIL there — then passes after
// the root-cause fix. Nothing here weakens an existing expectation:
// the M-12c control in mc9-merchant-tests.cjs is updated separately
// (see MC9_MC102_EVIDENCE.md §MC-105) because the MC-105 fix changes
// what the game itself permits, not what the bot attempts.
//
//   MC-102  generator keeps the final invalid dungeon after retries
//   MC-103  gameplay actions stay live behind the merchant overlay
//   MC-104  merchant transactions need eligibility + proximity checks
//   MC-105  automatic weapon replacement can downgrade the player
//   MC-106  merchant buy keys (1-3) drop the key-repeat flag
//   MC-107  move/attack dispatch must enforce orthogonal unit steps
//   MC-108  terminal actions + endTurn need one lifecycle contract
//   MC-109  exactly-once run finalization (endRun / recordRun)
//   MC-110  reserved merchant tiles must not break reachability
//   MC-087  (measured by mc9-mc87-gen-budget.cjs; spot-checked here)
//   MC-098  N4 is covered by mc9-persist-94101.cjs (flipped to a
//           real check once the tryMove guard lands)
//   validateFloor item-on-enemy over-strictness (mid-run floors)
//
// Usage: node tests/harness/mc9-mc102.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { gameScript } = require('./load-game.cjs');
const { FakeAudioContext } = require('./fake-audio.cjs');
const script = gameScript();

// ---------- boot (adapted from mc9-persist-94101.cjs: localStorage stub,
// captured keydown handlers, all overlay ids) ----------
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
const BUTTON_IDS = new Set(['startBtn', 'againBtn', 'drinkBtn', 'muteBtn', 'dailyBtn',
  'continueBtn', 'tutorialBtn', 'tutorialCloseBtn', 'pauseBtn', 'resumeBtn',
  'suspendQuitBtn', 'quitMenuBtn', 'quitConfirmYes', 'quitConfirmNo',
  'inventoryCloseBtn', 'achievementsBtn', 'achievementsCloseBtn',
  'statsBtn', 'statsCloseBtn', 'creditsBtn', 'creditsCloseBtn',
  'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn',
  'merchantCloseBtn', 'canvasRetryBtn', 'canvasContinueBtn']);
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90, value: '', checked: false,
    _cls: new Set(), _handlers: {},
    _tag: BUTTON_IDS.has(id) ? 'button' : 'div',
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getClientRects: () => [{ width: 100, height: 40 }],
    getContext: () => ctxStub,
    setAttribute: (k, v) => { el['attr:' + k] = v; },
    getAttribute: (k) => el['attr:' + k],
    querySelector: () => null,
    querySelectorAll: () => el.children.filter((c) =>
      c._tag === 'button' || c._tag === 'input' || c._tag === 'select' || c._tag === 'textarea'),
    appendChild: (child) => { el.children.push(child); return child; },
    focus: () => {},
  };
  return el;
}
const ALL_IDS = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
  'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
  'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
  'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
  'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
  'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
  'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
  'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
  'seedInput', 'dailyBtn', 'dailyInfo', 'buildSummaryLine',
  'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
  'boonLine', 'pauseOverlay', 'pauseTitle', 'resumeBtn', 'suspendQuitBtn',
  'quitMenuBtn', 'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
  'tutorialOverlay', 'tutorialTitle', 'tutorialBtn', 'tutorialCloseBtn',
  'inventoryOverlay', 'inventoryTitle', 'inventoryCloseBtn',
  'achievementsOverlay', 'achievementsTitle', 'achievementsBtn',
  'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
  'statsOverlay', 'statsTitle', 'statsBtn', 'statsCloseBtn', 'statsBody', 'runsBody',
  'creditsOverlay', 'creditsTitle', 'creditsBtn', 'creditsCloseBtn',
  'continueBtn', 'srAnnouncer', 'srAnnouncerAssertive',
  'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx'];
function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  const elements = {};
  ALL_IDS.forEach((id) => { elements[id] = makeEl(id); });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'tutorialOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'continueBtn', 'quitConfirmRow'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  const store = (opts.store) || {};
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
  };
  let activeEl = null;
  Object.defineProperty(documentStub, 'activeElement', { get: () => activeEl });
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    localStorage: lsStub,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: FakeAudioContext,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    Date,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc9-mc102-boot' });
  return {
    G: sandbox, elements, store,
    fireKeydown: (ev) => {
      (docHandlers.keydown || []).forEach((fn) => { try { fn(ev); } catch (e) {} });
    },
  };
}

function startRun(G, diff, cls, seed) {
  G.setDifficulty(diff || 'wanderer');
  G.resetRun(cls || 'knight', seed === undefined ? 4242 : seed);
}
// Fresh game on a merchant floor (3) with the hero standing adjacent.
function freshMerchant(seed) {
  const b = boot({ store: {} });
  startRun(b.G, 'delver', 'knight', seed === undefined ? 1 : seed);
  b.G.floorNum = 3;
  b.G.genFloor();
  b.G.gold = 500;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let d = 0; d < 4; d++) {
    const x = b.G.merchant.x + dirs[d][0], y = b.G.merchant.y + dirs[d][1];
    if (b.G.isFloor(x, y) && !b.G.enemies.some((e) => e.x === x && e.y === y)) {
      b.G.player.x = x; b.G.player.y = y;
      return b;
    }
  }
  return b; // no free adjacent tile (should not happen on floor 3)
}
function freeStepFrom(G) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of dirs) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny)
        && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)
        && !(typeof G.merchantAt === 'function' && G.merchantAt(nx, ny)))
      return { dx, dy };
  }
  return null;
}
function floorOk(G) {
  const v = G.validateFloor();
  return v === true || (v && v.ok);
}

// ================= MC-102: invalid dungeon kept after retries =================
(function section102() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 11);
  b.G.floorNum = 3;
  // Sabotage every generation attempt so it genuinely fails validation:
  // wall off the stairs after each attempt. The real validator (not a
  // stub) judges the kept floor afterwards.
  const origAttempt = b.G.genFloorAttempt;
  b.G.genFloorAttempt = function () {
    origAttempt();
    if (b.G.stairs) b.G.grid[b.G.stairs.y][b.G.stairs.x] = b.G.TILE_WALL;
  };
  b.G.genFloor();
  b.G.genFloorAttempt = origAttempt;
  check('MC-102 genFloor exhausts all 10 attempts on a broken generator',
    b.G.lastGenAttempts === 10, 'attempts=' + b.G.lastGenAttempts);
  check('MC-102 the floor genFloor returns still validates (never an invalid dungeon)',
    floorOk(b.G), JSON.stringify(b.G.validateFloor()));
  check('MC-102 the fallback path was used (lastGenFallback)',
    b.G.lastGenFallback === true, 'lastGenFallback=' + b.G.lastGenFallback);
  check('MC-102 fallback floor has stairs on a floor tile',
    !!b.G.stairs && b.G.isFloor(b.G.stairs.x, b.G.stairs.y),
    'stairs=' + JSON.stringify(b.G.stairs));
})();

// Sanity: normal generation never needs the fallback (20 seeds x 25 floors).
(function section102sanity() {
  let fallbacks = 0, invalid = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', seed);
    for (let f = 1; f <= 25; f++) {
      b.G.floorNum = f;
      b.G.genFloor();
      if (b.G.lastGenFallback) fallbacks++;
      if (!floorOk(b.G)) invalid++;
    }
  }
  check('MC-102 sanity: fallback never triggers in normal generation (0/500 floors)',
    fallbacks === 0, 'fallbacks=' + fallbacks);
  check('MC-102 sanity: every normally generated floor validates (500/500)',
    invalid === 0, 'invalid=' + invalid);
})();

// ================= MC-103: actions behind the merchant overlay =================
(function section103() {
  const b = freshMerchant(1);
  const G = b.G;
  G.dispatchAction('merchant');
  check('MC-103 setup: overlay opens when adjacent', G.merchantOpen === true);
  const px = G.player.x, py = G.player.y, t0 = G.turnCount;
  const hp0 = G.player.hp, pot0 = G.player.potions;
  const moved = G.dispatchAction('move', { dx: 1, dy: 0 });
  check('MC-103 move behind the merchant overlay is refused',
    moved === false && G.player.x === px && G.player.y === py && G.turnCount === t0,
    'moved=' + moved + ' pos=(' + G.player.x + ',' + G.player.y + ') turns=' + G.turnCount);
  G.player.hp = Math.max(1, G.player.maxhp - 5);
  const drank = G.dispatchAction('drink');
  check('MC-103 drink behind the merchant overlay is refused (no potion, no turn)',
    drank === false && G.player.potions === pot0 && G.turnCount === t0 && G.player.hp === G.player.maxhp - 5,
    'drank=' + drank + ' potions=' + G.player.potions + ' hp=' + G.player.hp);
  const bombed = G.dispatchAction('bomb');
  check('MC-103 bomb behind the merchant overlay is refused',
    bombed === false && G.turnCount === t0, 'bombed=' + bombed);
  const attacked = G.dispatchAction('attack', { dx: 1, dy: 0 });
  check('MC-103 attack behind the merchant overlay is refused',
    attacked === false && G.turnCount === t0, 'attacked=' + attacked);
  // The overlay's own actions still work: buy, then close with M.
  // (Re-capture potions: on the unfixed tree the refused drink above
  // already consumed one, so pot0 is stale by now.)
  const potBeforeBuy = G.player.potions;
  const gold0 = G.gold;
  const bought = G.dispatchAction('buy', { slot: 0 });
  check('MC-103 buy still works while the overlay is open',
    bought === true && G.gold === gold0 - 24 && G.player.potions === potBeforeBuy + 1,
    'bought=' + bought + ' gold ' + gold0 + '->' + G.gold);
  const closed = G.dispatchAction('merchant');
  check('MC-103 M still closes the overlay', closed === true && G.merchantOpen === false);
  // And movement works again once closed (step onto a known-free tile).
  const t1 = G.turnCount;
  const step = freeStepFrom(G);
  if (step) {
    G.dispatchAction('move', { dx: step.dx, dy: step.dy });
    check('MC-103 movement works again after closing the overlay',
      G.player.x === px + step.dx && G.player.y === py + step.dy,
      'pos=(' + G.player.x + ',' + G.player.y + ') turns ' + t1 + '->' + G.turnCount);
  } else {
    check('MC-103 movement works again after closing the overlay', false, 'no free step');
  }
  void hp0;
})();

// ================= MC-104: merchant eligibility + proximity =================
(function section104() {
  const b = freshMerchant(2);
  const G = b.G;
  // Hero far from the merchant: direct buyItem (the overlay-button path)
  // must refuse — the old code charged gold from across the map.
  G.player.x = 1; G.player.y = 1;
  const d = G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y);
  const gold0 = G.gold, buys0 = G.runStats.merchantBuys || 0;
  const farBuy = G.buyItem(G.player, 0);
  check('MC-104 buyItem refuses when the hero is not adjacent (dist ' + d + ')',
    farBuy === false && G.gold === gold0 && (G.runStats.merchantBuys || 0) === buys0,
    'ok=' + farBuy + ' gold=' + G.gold);
  const farReroll = G.rerollMerchantStock();
  check('MC-104 reroll refuses when the hero is not adjacent',
    farReroll === false && G.gold === gold0, 'ok=' + farReroll + ' gold=' + G.gold);
  // A dead run cannot trade either.
  G.player.x = G.merchant.x + 1; G.player.y = G.merchant.y;
  if (!G.isFloor(G.player.x, G.player.y)) { G.player.x = G.merchant.x - 1; G.player.y = G.merchant.y; }
  G.gameState = 'dead';
  const deadBuy = G.buyItem(G.player, 0);
  check('MC-104 buyItem refuses when the run is over (gameState dead)',
    deadBuy === false && G.gold === gold0, 'ok=' + deadBuy);
  const deadReroll = G.rerollMerchantStock();
  check('MC-104 reroll refuses when the run is over',
    deadReroll === false && G.gold === gold0, 'ok=' + deadReroll);
  // Adjacent + playing still buys (no regression on the legitimate path).
  // (Re-read the live price: the rerolls above may have replaced the
  // stock with a bundle, so the original 24g figure is stale.)
  G.gameState = 'playing';
  const livePrice = G.merchantStock()[0].price;
  const goldBefore = G.gold;
  const okBuy = G.buyItem(G.player, 0);
  check('MC-104 adjacent + playing buy still succeeds',
    okBuy === true && G.gold === goldBefore - livePrice, 'ok=' + okBuy + ' gold=' + G.gold + ' price=' + livePrice);
})();

// ================= MC-105: weapon replacement must never downgrade =================
(function section105() {
  // (a) Floor pickup: stepping on a weaker weapon leaves it on the floor.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G;
  G.player.weaponIdx = 8; // Kingsbane, atk 13
  const step = freeStepFrom(G);
  check('MC-105 setup: free adjacent tile', !!step);
  if (step) {
    const tx = G.player.x + step.dx, ty = G.player.y + step.dy;
    G.items.push({ kind: 'weapon', idx: 0, x: tx, y: ty }); // Rusty Sword, atk 4
    const itemsBefore = G.items.length;
    G.tryMove(step.dx, step.dy);
    check('MC-105 floor pickup of a weaker weapon does NOT replace the equipped weapon',
      G.player.weaponIdx === 8, 'weaponIdx=' + G.player.weaponIdx);
    check('MC-105 the weaker floor weapon stays on the floor (not consumed)',
      G.items.length === itemsBefore
      && G.items.some((it) => it.kind === 'weapon' && it.idx === 0 && it.x === tx && it.y === ty),
      'items=' + G.items.length + ' (was ' + itemsBefore + ')');
    // (b) ...but a genuine upgrade is still picked up (stage it on a
    // tile holding no other item, so itemAt finds the staged weapon).
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let step2 = null;
    for (const [dx, dy] of dirs) {
      const nx = G.player.x + dx, ny = G.player.y + dy;
      if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !G.itemAt(nx, ny)
          && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)
          && !(typeof G.merchantAt === 'function' && G.merchantAt(nx, ny))) { step2 = { dx, dy }; break; }
    }
    if (step2) {
      const ux = G.player.x + step2.dx, uy = G.player.y + step2.dy;
      G.items.push({ kind: 'weapon', idx: 9, x: ux, y: uy }); // Ember Axe, atk 14
      G.tryMove(step2.dx, step2.dy);
      check('MC-105 floor pickup of a stronger weapon still equips it',
        G.player.weaponIdx === 9, 'weaponIdx=' + G.player.weaponIdx);
    } else {
      check('MC-105 floor pickup of a stronger weapon still equips it', false, 'no free step');
    }
  }
  // (c) Merchant purchase: a rerolled downgrade offer is refused before gold moves.
  const m = freshMerchant(3);
  const MG = m.G;
  MG.player.weaponIdx = 8; // Kingsbane, atk 13
  MG.merchant.stock[1] = { slot: 1, type: 'weapon', idx: 0, name: 'Rusty Sword',
    price: 10, desc: 'Attack 4. Replaces your current weapon.' };
  MG.dispatchAction('merchant');
  const gold0 = MG.gold;
  const refused = MG.buyItem(MG.player, 1);
  check('MC-105 merchant refuses a weapon offer weaker than the equipped weapon',
    refused === false && MG.gold === gold0 && MG.player.weaponIdx === 8,
    'ok=' + refused + ' gold=' + MG.gold + ' weaponIdx=' + MG.player.weaponIdx);
  MG.merchant.stock[1] = { slot: 1, type: 'weapon', idx: 9, name: 'Ember Axe',
    price: 10, desc: 'Attack 14. Replaces your current weapon.' };
  const goldBeforeUpgrade = MG.gold;
  const allowed = MG.buyItem(MG.player, 1);
  check('MC-105 merchant still sells a weapon offer stronger than the equipped weapon',
    allowed === true && MG.gold === goldBeforeUpgrade - 10 && MG.player.weaponIdx === 9,
    'ok=' + allowed + ' gold=' + MG.gold + ' weaponIdx=' + MG.player.weaponIdx);
})();

// ================= MC-106: merchant buy keys propagate repeat =================
(function section106() {
  const b = freshMerchant(4);
  const G = b.G;
  G.dispatchAction('merchant');
  check('MC-106 setup: overlay opens when adjacent', G.merchantOpen === true);
  // Count buyItem invocations through the real keydown path.
  const origBuy = G.buyItem;
  let buyCalls = 0;
  G.buyItem = function (p, slot) { buyCalls++; return origBuy(p, slot); };
  const ev = { key: '1', repeat: true, preventDefault: () => {} };
  b.fireKeydown(ev);
  b.fireKeydown(ev);
  check('MC-106 held buy key (repeat) dispatches NO buy (edge-triggered)',
    buyCalls === 0, 'buyItem calls=' + buyCalls);
  // A fresh press still buys exactly once.
  buyCalls = 0;
  const pot0 = G.player.potions;
  b.fireKeydown({ key: '1', repeat: false, preventDefault: () => {} });
  check('MC-106 fresh buy-key press buys exactly once',
    buyCalls === 1 && G.player.potions === pot0 + 1, 'buyItem calls=' + buyCalls + ' potions=' + G.player.potions);
  G.buyItem = origBuy;
})();

// ================= MC-107: orthogonal-only move/attack dispatch =================
(function section107() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G;
  const pos = () => [G.player.x, G.player.y];
  const turns = () => G.turnCount;
  let p0 = pos(), t = turns();
  const diagMove = G.dispatchAction('move', { dx: 1, dy: 1 });
  check('MC-107 diagonal move is refused by dispatch (no move, no turn)',
    diagMove === false && G.player.x === p0[0] && G.player.y === p0[1] && turns() === t,
    'ok=' + diagMove + ' pos=(' + G.player.x + ',' + G.player.y + ') turns=' + turns());
  p0 = pos(); t = turns();
  const diagAttack = G.dispatchAction('attack', { dx: -1, dy: 1 });
  check('MC-107 diagonal attack is refused by dispatch',
    diagAttack === false && turns() === t, 'ok=' + diagAttack);
  p0 = pos(); t = turns();
  const zeroMove = G.dispatchAction('move', { dx: 0, dy: 0 });
  check('MC-107 zero move is refused by dispatch',
    zeroMove === false && turns() === t, 'ok=' + zeroMove);
  // Direct tryMove/tryAttack are hardened too (no caller can teleport diagonally).
  p0 = pos(); t = turns();
  G.tryMove(1, 1);
  check('MC-107 direct tryMove(1,1) does not move diagonally',
    G.player.x === p0[0] && G.player.y === p0[1] && turns() === t,
    'pos=(' + G.player.x + ',' + G.player.y + ') turns=' + turns());
  t = turns();
  G.tryAttack(1, -1);
  check('MC-107 direct tryAttack(1,-1) spends no turn',
    turns() === t, 'turns=' + turns());
  // Orthogonal steps still work.
  p0 = pos();
  const step = freeStepFrom(G);
  if (step) {
    const okMove = G.dispatchAction('move', { dx: step.dx, dy: step.dy });
    check('MC-107 orthogonal move still works',
      okMove === true && G.player.x === p0[0] + step.dx && G.player.y === p0[1] + step.dy,
      'ok=' + okMove + ' pos=(' + G.player.x + ',' + G.player.y + ')');
  } else {
    check('MC-107 orthogonal move still works', false, 'no free step');
  }
})();

// ================= MC-108: terminal actions + endTurn lifecycle =================
(function section108() {
  // (a) endTurn is a no-op once the run is over (no phantom turn).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G;
  const t0 = G.turnCount;
  G.gameState = 'dead';
  G.endTurn();
  check('MC-108 endTurn on a dead run spends no turn',
    G.turnCount === t0, 'turns ' + t0 + '->' + G.turnCount);
  G.gameState = 'won';
  G.endTurn();
  check('MC-108 endTurn on a won run spends no turn',
    G.turnCount === t0, 'turns=' + G.turnCount);
  G.gameState = 'playing';
  const tLive = G.turnCount;
  G.endTurn();
  check('MC-108 endTurn on a live run still spends exactly one turn',
    G.turnCount === tLive + 1, 'turns ' + tLive + '->' + G.turnCount);
  // (b) A lethal trap ends the step immediately: no turn, no shrine
  // offer to a dead hero, no further world interaction that step.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const H = b2.G;
  const step = freeStepFrom(H);
  check('MC-108 setup: free adjacent tile for the trap step', !!step);
  if (step) {
    const tx = H.player.x + step.dx, ty = H.player.y + step.dy;
    H.traps.push({ x: tx, y: ty, kind: 'spike', armed: true, triggered: false });
    // An unspent shrine adjacent to the trap tile: the dead hero must
    // not be offered it.
    const sdir = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) =>
      H.isFloor(tx + dx, ty + dy) && !(tx + dx === H.player.x && ty + dy === H.player.y)
      && !H.enemyAt(tx + dx, ty + dy));
    let shrine = null;
    if (sdir) {
      shrine = { x: tx + sdir[0], y: ty + sdir[1], shrineId: 'ember-shrine', spent: false, offered: false };
      H.shrines.push(shrine);
    }
    H.player.hp = 1;
    const t1 = H.turnCount;
    H.tryMove(step.dx, step.dy);
    check('MC-108 lethal trap ends the run (gameState dead)',
      H.gameState === 'dead' && H.player.hp === 0, 'state=' + H.gameState + ' hp=' + H.player.hp);
    check('MC-108 lethal trap step spends no turn (endTurn did not run)',
      H.turnCount === t1, 'turns ' + t1 + '->' + H.turnCount);
    if (shrine) {
      check('MC-108 no shrine offer is made to a dead hero',
        shrine.offered === false, 'offered=' + shrine.offered);
    }
  }
})();

// ================= MC-109: exactly-once run finalization =================
(function section109() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G;
  const meta0 = G.loadMeta();
  const runs0 = meta0.totals.totalRuns, deaths0 = meta0.totals.totalDeaths;
  G.loseGame();
  const meta1 = G.loadMeta();
  check('MC-109 first loseGame records exactly one run',
    meta1.totals.totalRuns === runs0 + 1 && meta1.totals.totalDeaths === deaths0 + 1,
    'runs ' + runs0 + '->' + meta1.totals.totalRuns + ' deaths ' + deaths0 + '->' + meta1.totals.totalDeaths);
  check('MC-109 gameState is dead after loseGame', G.gameState === 'dead');
  G.loseGame();
  const meta2 = G.loadMeta();
  check('MC-109 second loseGame records nothing more (exactly-once)',
    meta2.totals.totalRuns === runs0 + 1 && meta2.totals.totalDeaths === deaths0 + 1,
    'runs=' + meta2.totals.totalRuns + ' deaths=' + meta2.totals.totalDeaths);
  const s1 = G.endRun(false);
  const meta3 = G.loadMeta();
  check('MC-109 direct endRun after finalization records nothing more',
    meta3.totals.totalRuns === runs0 + 1, 'runs=' + meta3.totals.totalRuns);
  check('MC-109 repeat endRun returns the cached first summary',
    s1 && s1.deaths === 1 && s1.wins === 0, JSON.stringify(s1 && { wins: s1.wins, deaths: s1.deaths }));
  // A win after a loss must not flip the recorded outcome either.
  G.winGame();
  const meta4 = G.loadMeta();
  check('MC-109 winGame after loseGame records nothing more',
    meta4.totals.totalRuns === runs0 + 1 && (meta4.totals.totalWins || 0) === (meta0.totals.totalWins || 0),
    'runs=' + meta4.totals.totalRuns + ' wins=' + (meta4.totals.totalWins || 0));
  check('MC-109 gameState stays dead after a stray winGame',
    G.gameState === 'dead', 'state=' + G.gameState);
  // A fresh run finalizes exactly once again (flag resets per run).
  G.resetRun('knight', 777);
  G.loseGame();
  const meta5 = G.loadMeta();
  check('MC-109 a new run finalizes exactly once again',
    meta5.totals.totalRuns === runs0 + 2, 'runs=' + meta5.totals.totalRuns);
})();

// ================= MC-110: merchant tile must not break reachability =================
(function section110() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G;
  // Hand-built 1-wide corridor: the ONLY path to the stairs runs
  // through the merchant tile. The merchant tile is non-traversable
  // (bumping it opens the shop; pathfinding + freeTile exclude it),
  // so the stairs are really unreachable — validateFloor must say so.
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) G.grid.push(new Array(G.COLS).fill(G.TILE_WALL));
  for (let x = 1; x <= 10; x++) G.grid[5][x] = G.TILE_FLOOR;
  G.player.x = 1; G.player.y = 5;
  G.stairs = { x: 10, y: 5 };
  G.enemies = []; G.items = [];
  G.traps = []; G.shrines = []; G.vaults = []; G.fountains = [];
  G.secretRoom = null;
  G.merchant = { x: 5, y: 5, stock: [] };
  G.floorNum = 3;
  G.genPotionsPlaced = 0; G.genPotionsBefore = G.player.potions;
  G.genDrunkBefore = G.totalPotionsDrunk; G.genWeaponDueIdx = null;
  const v = G.validateFloor();
  check('MC-110 validateFloor rejects a floor whose only route to the stairs crosses the merchant tile',
    !(v === true || (v && v.ok)), JSON.stringify(v));
  // Control: the same corridor WITHOUT a merchant validates fine.
  G.merchant = null;
  check('MC-110 control: the same corridor without a merchant validates',
    floorOk(G), JSON.stringify(G.validateFloor()));
  // Control 2: a merchant beside the corridor (not blocking it) validates.
  G.merchant = { x: 5, y: 5, stock: [] };
  G.grid[4][5] = G.TILE_FLOOR; // pocket above the corridor is NOT the route; merchant still blocks the corridor
  const v2 = G.validateFloor();
  check('MC-110 merchant still blocking the corridor still fails even with a side pocket',
    !(v2 === true || (v2 && v2.ok)), JSON.stringify(v2));
})();

// ================= validateFloor: item-on-enemy is legal mid-run =================
(function sectionValidateFloor() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G;
  check('MC-VF setup: generated floor validates', floorOk(G));
  const step = freeStepFrom(G);
  check('MC-VF setup: free adjacent tile', !!step);
  if (step) {
    const tx = G.player.x + step.dx, ty = G.player.y + step.dy;
    // An enemy wanders onto a potion mid-run: the item stays, the
    // enemy stands on it. That is legal play, not a broken floor.
    G.items.push({ kind: 'potion', x: tx, y: ty });
    G.enemies.push(G.makeEnemy('skeleton', tx, ty));
    const v = G.validateFloor();
    check('MC-VF validateFloor accepts an enemy standing on an item mid-run',
      v === true || (v && v.ok), JSON.stringify(v));
  }
})();

// ================= MC-087 spot check: exact per-floor counts =================
// (Full measurement: mc9-mc87-gen-budget.cjs, 100 seeds x 25 floors.)
(function section087() {
  const BOSS = [5, 10, 15, 20, 25];
  function nominal(f) {
    if (BOSS.indexOf(f) !== -1) return 4;
    if (f === 1) return 3;
    if (f === 2) return 5;
    if (f === 3) return 6;
    if (f === 4) return 8;
    return 2 * f;
  }
  let exact = 0, total = 0, worst = '';
  for (let seed = 1; seed <= 10; seed++) {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', seed);
    for (let f = 1; f <= 25; f++) {
      b.G.floorNum = f;
      b.G.genFloor();
      total++;
      if (b.G.enemies.length === nominal(f)) exact++;
      else if (!worst) worst = 'seed ' + seed + ' F' + f + ': ' + b.G.enemies.length + ' vs nominal ' + nominal(f);
    }
  }
  check('MC-087 spot check: generated populations equal the nominal budget exactly (250 floors)',
    exact === total, exact + '/' + total + ' exact' + (worst ? ' — first miss: ' + worst : ''));
})();

console.log(failures.length
  ? '\nMC9 MC-102 TESTS: ' + passes + ' passed, ' + failures.length + ' FAILED: ' + failures.join(', ')
  : '\nMC9 MC-102 TESTS: all ' + passes + ' checks passed');
process.exit(failures.length ? 1 : 0);
