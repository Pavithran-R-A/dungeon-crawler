'use strict';
// THE MOSSY CRYPT — MC9 merchant interaction tests + skilled-bot
// shopping-policy tests.
//
// Covers the complete merchant surface a player can reach:
//   * stock shape + deterministic pricing (M-01)
//   * merchant floors 3/8/13/18/23 (M-02)
//   * buy potion / weapon / relic (M-03..M-05)
//   * affordability — broke buys fail with gold untouched (M-06)
//   * no merchant on the floor (M-07)
//   * adjacency gate — opening and the dispatch buy path (M-08)
//   * re-roll cost + refresh (M-09)
//   * buying costs no turn (M-10)
//   * NO SELL exists in the game (M-11) — asserted honestly, not assumed
//   * v1.1 shopNow value rule: no buy at the top of the weapon ladder (M-12)
//   * v1.1 merchant-seeking in a real game: walks to the merchant and
//     buys, where v1.0 walks past it (M-13)
//   * v1.1 bounded retreat, decision-level on a fake game (M-14)
//   * v1.1 boss-telegraph dodge, decision-level on a fake game (M-15)
//
// Game code is untouched by these tests. Bot policy under test is
// tests/harness/skilled-bot.cjs (BOT_VERSION MC9-1.1, v1.0 kept as
// stepSkilledV10 for the M-13 control). Exits 0 only if every check
// passes; each failure prints its name. Run:
//   node tests/harness/mc9-merchant-tests.cjs
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

// Fresh game on a given floor (merchant placement is floor-driven).
function fresh(seed, floor, cls, diff) {
  const G = boot(script);
  G.setDifficulty(diff || 'delver');
  G.resetRun(cls || 'knight');
  G.RNG.setSeed(seed);
  G.floorNum = floor;
  G.genFloor();
  return G;
}
// Free floor tile orthogonally adjacent to the merchant (for setup).
function adjacentTile(G) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let d = 0; d < 4; d++) {
    const x = G.merchant.x + dirs[d][0], y = G.merchant.y + dirs[d][1];
    if (G.isFloor(x, y) && !G.enemies.some((e) => e.x === x && e.y === y)) return [x, y];
  }
  return null;
}
function placeHeroAdjacent(G) {
  const t = adjacentTile(G);
  if (!t) return false;
  G.player.x = t[0]; G.player.y = t[1];
  return true;
}

// ---------- M-01: stock shape + deterministic pricing ----------
{
  const G = fresh(1, 3);
  const s1 = G.buildMerchantStock(3);
  const s2 = G.buildMerchantStock(3);
  check('M-01a stock is exactly 3 offers (potion/weapon/relic)',
    s1.length === 3 && s1[0].type === 'potion' && s1[1].type === 'weapon' && s1[2].type === 'relic',
    JSON.stringify(s1.map((e) => e.type)));
  check('M-01b prices deterministic for the same floor',
    JSON.stringify(s1) === JSON.stringify(s2));
  check('M-01c potion price is 15 + 3*floor (floor 3 -> 24)',
    s1[0].price === 24, 'price=' + s1[0].price);
  check('M-01d relic price is 40 + 10*floor (floor 3 -> 70)',
    s1[2].price === 70, 'price=' + s1[2].price);
  const s8 = G.buildMerchantStock(8);
  check('M-01e weapon offer is weaponIdx+1 with price 25 + atk*4 + 2*floor',
    s8[1].idx === G.player.weaponIdx + 1
    && s8[1].price === 25 + G.WEAPONS[s8[1].idx].atk * 4 + 8 * 2,
    'idx=' + s8[1].idx + ' price=' + s8[1].price);
  check('M-01f slot numbers are 0/1/2 in order',
    s1[0].slot === 0 && s1[1].slot === 1 && s1[2].slot === 2);
}

// ---------- M-02: merchant floors ----------
{
  const G = fresh(1, 3);
  check('M-02a MERCHANT_FLOORS is [3,8,13,18,23]',
    JSON.stringify(G.MERCHANT_FLOORS) === JSON.stringify([3, 8, 13, 18, 23]));
  let placed = 0, absent = 0;
  for (let seed = 1; seed <= 10; seed++) {
    if (fresh(seed, 3).merchant) placed++;
    if (!fresh(seed, 4).merchant) absent++;
  }
  check('M-02b merchant placed on floor 3 (10/10 seeds)', placed === 10, placed + '/10');
  check('M-02c no merchant on floor 4 (10/10 seeds)', absent === 10, absent + '/10');
}

// ---------- M-03..M-05: buys ----------
{
  const G = fresh(1, 3);
  G.gold = 500;
  placeHeroAdjacent(G);
  const gold0 = G.gold, pot0 = G.player.potions, buys0 = (G.runStats.merchantBuys || 0);
  G.dispatchAction('merchant');
  check('M-03a overlay opens when adjacent', G.merchantOpen === true);
  const stock = G.merchantStock();
  check('M-03b stock readable after open (3 offers)', stock && stock.length === 3);
  G.dispatchAction('buy', { slot: 0 });
  check('M-03c buy potion: potions +1, gold -price, merchantBuys +1, goldSpent +price',
    G.player.potions === pot0 + 1 && G.gold === gold0 - 24
    && (G.runStats.merchantBuys || 0) === buys0 + 1
    && (G.runStats.goldSpent || 0) === 24,
    'gold ' + gold0 + '->' + G.gold + ' potions ' + pot0 + '->' + G.player.potions);
  check('M-03d bought slot marked sold; re-buy fails with gold untouched',
    G.merchantStock()[0].sold === true
    && (G.dispatchAction('buy', { slot: 0 }), G.gold === gold0 - 24));
  const wIdx0 = G.player.weaponIdx;
  G.dispatchAction('buy', { slot: 1 });
  check('M-04 buy weapon: weaponIdx becomes offered idx (atk up)',
    G.player.weaponIdx === 1 && G.player.weaponIdx !== wIdx0
    && G.WEAPONS[G.player.weaponIdx].atk > G.WEAPONS[wIdx0].atk,
    'weaponIdx ' + wIdx0 + '->' + G.player.weaponIdx);
  const relics0 = G.player.relics.length;
  G.dispatchAction('buy', { slot: 2 });
  check('M-05 buy relic: relics +1, gold down by 70',
    G.player.relics.length === relics0 + 1 && G.gold === gold0 - 24 - 51 - 70,
    'gold=' + G.gold + ' relics ' + relics0 + '->' + G.player.relics.length);
  G.dispatchAction('merchant');
  check('M-03e overlay closes', G.merchantOpen === false);
}

// ---------- M-06: affordability ----------
{
  const G = fresh(2, 3);
  G.gold = 23; // 1 short of the 24g potion
  placeHeroAdjacent(G);
  G.dispatchAction('merchant');
  const buys0 = G.runStats.merchantBuys || 0;
  G.dispatchAction('buy', { slot: 0 });
  check('M-06 broke buy fails: gold untouched, no merchantBuys, no potion',
    G.gold === 23 && (G.runStats.merchantBuys || 0) === buys0 && G.player.potions === 2,
    'gold=' + G.gold);
  check('M-06b direct buyItem also refuses when broke',
    G.buyItem(G.player, 0) === false && G.gold === 23);
}

// ---------- M-07: no merchant ----------
{
  const G = fresh(3, 4);
  check('M-07a floor 4 has no merchant', G.merchant === null);
  check('M-07b openMerchant false with no merchant', G.openMerchant() === false);
  check('M-07c buyItem false with no merchant', G.buyItem(G.player, 0) === false);
  check('M-07d merchantStock null with no merchant', G.merchantStock() === null);
}

// ---------- M-08: adjacency gate ----------
{
  const G = fresh(4, 3);
  G.gold = 500;
  // Hero spawns far from the merchant on this seed; force far explicitly.
  G.player.x = 1; G.player.y = 1;
  const d = G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y);
  check('M-08a setup: hero far from merchant', d > 1, 'dist=' + d);
  check('M-08b openMerchant refuses when not adjacent',
    G.openMerchant() === false && G.merchantOpen === false);
  const gold0 = G.gold, buys0 = G.runStats.merchantBuys || 0;
  G.dispatchAction('buy', { slot: 0 });
  check('M-08c dispatch buy with closed overlay is a no-op (gold/buys untouched)',
    G.gold === gold0 && (G.runStats.merchantBuys || 0) === buys0);
}

// ---------- M-09: re-roll ----------
{
  const G = fresh(5, 3);
  G.gold = 500;
  placeHeroAdjacent(G);
  G.dispatchAction('merchant');
  G.dispatchAction('buy', { slot: 0 }); // mark slot 0 sold
  check('M-09a setup: slot 0 sold', G.merchantStock()[0].sold === true);
  const gold0 = G.gold;
  const ok = G.rerollMerchantStock();
  check('M-09b re-roll succeeds, costs 10 + 2*floor = 16g, refreshes sold flags',
    ok === true && G.gold === gold0 - 16 && G.merchantStock()[0].sold !== true,
    'gold ' + gold0 + '->' + G.gold);
  G.gold = 5;
  check('M-09c broke re-roll fails with gold untouched',
    G.rerollMerchantStock() === false && G.gold === 5);
}

// ---------- M-10: buying costs no turn ----------
{
  const G = fresh(6, 3);
  G.gold = 500;
  placeHeroAdjacent(G);
  const t0 = G.turnCount;
  G.dispatchAction('merchant');
  G.dispatchAction('buy', { slot: 0 });
  G.dispatchAction('buy', { slot: 1 });
  G.dispatchAction('buy', { slot: 2 });
  G.dispatchAction('merchant');
  check('M-10 open + 3 buys + close costs no turn',
    G.turnCount === t0, 'turns ' + t0 + '->' + G.turnCount);
}

// ---------- M-11: no sell ----------
{
  const G = fresh(7, 3);
  check('M-11a no sellItem function exists in the game', typeof G.sellItem === 'undefined');
  const gold0 = G.gold;
  check('M-11b dispatchAction("sell") is ignored (false, gold untouched)',
    G.dispatchAction('sell') === false && G.gold === gold0);
  check('M-11c dispatchAction("sell", {slot:0}) is ignored too',
    G.dispatchAction('sell', { slot: 0 }) === false && G.gold === gold0);
}

// ---------- M-12: v1.1 value rule — no buy at the top of the ladder ----------
{
  const G = fresh(8, 3);
  G.gold = 500; G.player.potions = 0;
  G.player.weaponIdx = G.WEAPONS.length - 1; // Eternal Kingsbane, atk 36
  placeHeroAdjacent(G);
  const ctx = { tradedFloor: 0 };
  bot.shopNow(G, ctx);
  check('M-12a v1.1 skips the weapon offer when it IS the current weapon (top of ladder)',
    G.player.weaponIdx === G.WEAPONS.length - 1
    && (G.runStats.merchantBuys || 0) === 2 // potion + relic only
    && G.gold === 500 - 24 - 70,
    'buys=' + (G.runStats.merchantBuys || 0) + ' gold=' + G.gold);
  check('M-12b shop marks the floor traded', ctx.tradedFloor === 3);
  // Control: v1.0 attempts the identical weapon (no value rule).
  // MC-105 (W-MC102): the GAME now refuses a weapon sale that is no
  // upgrade over the equipped weapon, so v1.0's unconditional attempt
  // is refused at buyItem — the waste is blocked at the game layer,
  // not spent. The control therefore asserts the attempt no longer
  // costs gold: potion + relic only (2 buys), weaponIdx unchanged.
  // The bot-level difference stands: v1.1 skips the attempt outright
  // (M-12a), v1.0 attempts it and is refused (this check).
  const H = fresh(8, 3);
  H.gold = 500; H.player.potions = 0;
  H.player.weaponIdx = H.WEAPONS.length - 1;
  placeHeroAdjacent(H);
  const ctx0 = { tradedFloor: 0 };
  bot.tradeAtMerchant(H, ctx0, { potionMax: 3, weapon: true, relic: true, relicReserve: 30 });
  check('M-12c control: v1.0 attempts the identical top-ladder weapon but the game refuses the non-upgrade sale (no gold wasted)',
    (H.runStats.merchantBuys || 0) === 2 && H.gold === 500 - 24 - 70
    && H.player.weaponIdx === H.WEAPONS.length - 1,
    'buys=' + (H.runStats.merchantBuys || 0) + ' gold=' + H.gold);
}

// ---------- M-13: v1.2 seeks the merchant in a real game; v1.0 walks past ----------
// HISTORY (W-COMBAT, 2026-12-06): the old M-13a/b failed 3/5 on pristine
// a3d400e and on the integrated tree — pre-existing, NOT a Wave 1/2
// regression. Root causes, diagnosed per seed (see
// MC9_COMBAT2_EVIDENCE.md §M-13): (1) M-13a exercised stepSkilledV11,
// which is FROZEN with the known MC-081 defect (its seek BFS routes
// onto the stairs tile and descends without shopping — seed 3);
// stepSkilledV12 fixes MC-081 and is the current policy, so M-13a now
// exercises v1.2. (2) The old setup let the hero pick up floor weapons
// en route, so the weapon offer was a legitimate downgrade the value
// rule correctly refused (seed 1: Rune Sword atk 11 vs offer atk 5) —
// the "buys all 3" expectation was wrong for that setup, so the setup
// now clears floor items (deterministic Rusty Sword + 500 gold).
// (3) M-13b's "v1.0 buys nothing" premise is false: P3b places the
// merchant adjacent to the stairs, so v1.0's stair route passes within
// 1 tile on seeds 2 and 5 and tradeAtMerchant fires incidentally. The
// control is therefore restated as what v1.0 actually guarantees: it
// never SEEKS — its BFS distance to the stairs decreases by exactly 1
// on every move. No game merchant code was touched: buyItem /
// openMerchant / shopNow all behave correctly (M-01..M-12 pass unchanged).
{
  function setup13(seed) {
    const G = fresh(seed, 3);
    G.enemies = []; // no combat: isolate the shopping decision
    G.items = []; // no floor pickups: deterministic weapon (Rusty Sword) + gold
    G.gold = 500; G.player.potions = 0;
    return G;
  }
  let v12ok = 0, v10noDetour = 0;
  const v10buys = {};
  for (let seed = 1; seed <= 5; seed++) {
    const G = setup13(seed);
    const ctx = { rng: bot.mulberry32(1), tradedFloor: 0 };
    let steps = 0;
    while (G.gameState === 'playing' && G.turnCount < 150 && steps < 200 && G.floorNum === 3) {
      steps++;
      bot.stepSkilledV12(G, ctx);
      if ((G.runStats.merchantBuys || 0) >= 1) break;
    }
    if ((G.runStats.merchantBuys || 0) === 3 && (G.runStats.goldSpent || 0) === 145) v12ok++;
    const H = setup13(seed);
    const ctx0 = { rng: bot.mulberry32(1), tradedFloor: 0 };
    let steps0 = 0, detour = false;
    while (H.gameState === 'playing' && H.turnCount < 150 && steps0 < 200 && H.floorNum === 3) {
      steps0++;
      const d0 = bot.bfsFirstStep(H, (x, y) => H.stairs && x === H.stairs.x && y === H.stairs.y);
      const px = H.player.x, py = H.player.y;
      bot.stepSkilledV10(H, ctx0);
      if (H.floorNum !== 3) break;
      if (H.player.x !== px || H.player.y !== py) {
        const d1 = bot.bfsFirstStep(H, (x, y) => H.stairs && x === H.stairs.x && y === H.stairs.y);
        if (!d1 || !d0 || d1.dist !== d0.dist - 1) detour = true;
      }
    }
    if (!detour) v10noDetour++;
    v10buys[seed] = H.runStats.merchantBuys || 0;
  }
  check('M-13a v1.2 walks to the merchant and buys all 3 offers (5/5 seeds)',
    v12ok === 5, v12ok + '/5');
  check('M-13b v1.0 never detours toward the merchant (stairs BFS dist -1 every move, 5/5 seeds)',
    v10noDetour === 5, v10noDetour + '/5');
  // Informational: v1.0 buys only incidentally, when its stair route
  // passes adjacent to the merchant (P3b placement) — seeds 2 and 5.
  console.log('INFO | M-13b v1.0 incidental buys per seed: ' + JSON.stringify(v10buys)
    + ' (0 on 1/3/4, 3 on 2/5 — stair route passes adjacent, not seeking)');
}

// ---------- Fake-game harness for decision-level policy tests ----------
// The policy reads only G fields; a minimal fake isolates the DECISION
// (retreat vs attack, dodge vs approach) from game RNG and enemy turns.
function fakeGame(opts) {
  const o = opts || {};
  const enemy = o.enemy || null;
  const actions = [];
  const G = {
    player: { x: 5, y: 5, hp: (o.hp === undefined ? 40 : o.hp), maxhp: 40,
      potions: 0, weaponIdx: 0, consumables: { bomb: 0, bandage: 0, smoke: 0 }, relics: [] },
    enemies: enemy ? [enemy] : [],
    gold: 0, merchant: null, merchantOpen: false,
    stairs: (o.stairs === undefined ? { x: 9, y: 9 } : o.stairs),
    floorNum: 1, turnCount: 0, kills: 0, items: [], runStats: {},
    WEAPONS: [{ name: 'Rusty Sword', atk: 4 }, { name: 'Chipped Dagger', atk: 5 }],
    dist: (x1, y1, x2, y2) => Math.abs(x1 - x2) + Math.abs(y1 - y2),
    isFloor: (x, y) => x >= 0 && y >= 0 && x < 10 && y < 10,
    merchantStock: () => null,
    dispatchAction(type, payload) {
      if (type === 'move') {
        const nx = G.player.x + Math.sign((payload && payload.dx) || 0);
        const ny = G.player.y + Math.sign((payload && payload.dy) || 0);
        const e = G.enemies.find((en) => en.x === nx && en.y === ny);
        if (e) { actions.push('attack'); e.hp -= 5; }
        else { actions.push('move'); G.player.x = nx; G.player.y = ny; }
      } else { actions.push(type); }
      return true;
    },
  };
  G.actions = actions;
  return G;
}

// ---------- M-14: bounded retreat ----------
{
  // Shadow the hero like the seed-5 elite acolyte: after every bot
  // decision, move the enemy to a tile adjacent to the hero.
  function shadow(G) {
    const e = G.enemies[0];
    e.x = G.player.x; e.y = G.player.y + 1 <= 9 ? G.player.y + 1 : G.player.y - 1;
  }
  const G = fakeGame({ hp: 8, enemy: { x: 5, y: 6, hp: 30, maxhp: 30, type: 'skeleton', boss: false, elite: false, alerted: true, atk: 3 } });
  const ctx = { tradedFloor: 0 };
  for (let i = 0; i < 8; i++) { bot.stepSkilledV11(G, ctx); shadow(G); }
  const retreats = G.actions.filter((a) => a === 'move').length;
  const attacks = G.actions.filter((a) => a === 'attack').length;
  check('M-14a v1.1 retreats at most 6 times, then re-engages and attacks',
    retreats === 6 && attacks === 2 && G.enemies[0].hp === 20,
    'actions=' + G.actions.join(',') + ' enemyHp=' + G.enemies[0].hp);
  // Control: v1.0 flees forever in the same setup (the cap-1200 stall).
  const H = fakeGame({ hp: 8, enemy: { x: 5, y: 6, hp: 30, maxhp: 30, type: 'skeleton', boss: false, elite: false, alerted: true, atk: 3 } });
  const ctx0 = { tradedFloor: 0 };
  for (let i = 0; i < 12; i++) { bot.stepSkilledV10(H, ctx0); shadow(H); }
  check('M-14b control: v1.0 never attacks in 12 shadowed decisions (flee-forever)',
    H.actions.every((a) => a === 'move') && H.enemies[0].hp === 30,
    'actions=' + H.actions.join(','));
}

// ---------- M-15: boss-telegraph dodge ----------
{
  const boss = { x: 5, y: 7, hp: 40, maxhp: 40, type: 'king', boss: true, elite: false,
    alerted: true, atk: 6, telegraph: true, specialRange: 3, specialCycle: 4 };
  const G = fakeGame({ hp: 40, enemy: boss, stairs: null });
  const d0 = G.dist(G.player.x, G.player.y, boss.x, boss.y);
  bot.stepSkilledV11(G, { tradedFloor: 0 });
  const d1 = G.dist(G.player.x, G.player.y, boss.x, boss.y);
  check('M-15a v1.1 steps OUT of a telegraphed special range (dist 2 -> 3)',
    d0 === 2 && d1 === 3 && G.actions[0] === 'move',
    'dist ' + d0 + '->' + d1 + ' actions=' + G.actions.join(','));
  const boss2 = { x: 5, y: 7, hp: 40, maxhp: 40, type: 'king', boss: true, elite: false,
    alerted: true, atk: 6, telegraph: false, specialRange: 3, specialCycle: 4 };
  const H = fakeGame({ hp: 40, enemy: boss2, stairs: null });
  const e0 = H.dist(H.player.x, H.player.y, boss2.x, boss2.y);
  bot.stepSkilledV11(H, { tradedFloor: 0 });
  const e1 = H.dist(H.player.x, H.player.y, boss2.x, boss2.y);
  check('M-15b control: no telegraph -> bot closes in on the boss (dist 2 -> 1)',
    e0 === 2 && e1 === 1, 'dist ' + e0 + '->' + e1 + ' actions=' + H.actions.join(','));
}

console.log(failures.length
  ? '\nMC9 MERCHANT TESTS: ' + passes + ' passed, ' + failures.length + ' FAILED: ' + failures.join(', ')
  : '\nMC9 MERCHANT TESTS: all ' + passes + ' checks passed');
process.exit(failures.length ? 1 : 0);
