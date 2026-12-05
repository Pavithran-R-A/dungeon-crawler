'use strict';
// MC9 Addendum Group C (MC-081) — merchant-encounter scenarios on the
// KEEP base ws-mc9-sovereign @ 1df2976, bot v1.1 (MC9-1.1).
//
// MC-081 claims "the committed bot trades only when already adjacent to
// the merchant". v1.1 added merchant-seeking (merchantSeekStep BFSes to
// a tile adjacent to the merchant before heading for the stairs). This
// driver measures ACTUAL purchase results on the current tree:
//
//   S1 — live F3 shopping, paired: drive F1-F2 with v1.1 (identical F3
//        entry for both arms), then play F3 with v1.1 vs v1.0; record
//        merchant adjacency, buys, gold spent, turns on F3.
//   S2 — seek-from-afar (synthetic setup on a real F3 floor): teleport
//        the player >=6 tiles from the merchant, clear nearby enemies,
//        gold 150, potions 1; v1.1 must path to the merchant and buy,
//        v1.0 (control) must not.
//   S3 — broke / no-need detour cost: same setup with gold 0, potions 3
//        (nothing worth buying); v1.1 still seeks (unconditional) —
//        measure the extra turns to the stairs vs the v1.0 control.
//
// Teleporting / enemy-clearing in S2/S3 is harness-side scenario setup
// on a real generated floor; no game file is touched. Headless only;
// nothing here is Windows or human evidence.
// Run: node tests/harness/mc9-f3verify-merchant.cjs
//   BOT_UNDER_TEST=v12 node tests/harness/mc9-f3verify-merchant.cjs
// The "test" arm is BOT_UNDER_TEST (v11 default, v12 after the Group C
// stairs-tile fix); the "control" arm is always v1.0 (stepSkilledV10).
// Output: verify/mc9-f3verify/merchant-scenarios-<test-policy>.json
// (v1.1 evidence stays in merchant-scenarios-v11.json; v1.2 evidence
// goes to merchant-scenarios-v12.json.)
const fs = require('fs');
const path = require('path');
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');

const ROOT = path.join(__dirname, '..', '..');
const GAME_COMMIT = '1df29760361adf09b6fb3c7e082760d4aed32a16';
const TEST_POLICY = process.env.BOT_UNDER_TEST || 'v11';
if (TEST_POLICY !== 'v11' && TEST_POLICY !== 'v12') { console.error('BOT_UNDER_TEST must be v11|v12'); process.exit(2); }
const stepTest = TEST_POLICY === 'v12' ? bot.stepSkilledV12 : bot.stepSkilledV11;
const TEST_VERSION = TEST_POLICY === 'v12' ? bot.BOT_VERSION_V12 : bot.BOT_VERSION;
const CLASSES = ['knight'];
const DIFFS = ['wanderer'];
const SEEDS_S1 = [1, 2, 3, 4, 5, 6, 7, 8];
const SEEDS_S2 = [1, 2, 3, 4, 5, 6, 7, 8];

function newCtx(seed) {
  return { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
}
function buys(G) { return (G.runStats && G.runStats.merchantBuys) || 0; }
function spent(G) { return (G.runStats && G.runStats.goldSpent) || 0; }

// Step the bot until the floor number changes or the game ends.
// Returns { turns, leftFloor, died }.
function driveUntilFloorChange(G, ctx, stepFn, maxTurns) {
  const startFloor = G.floorNum;
  let turns = 0;
  while (G.gameState === 'playing' && G.floorNum === startFloor && turns < maxTurns) {
    stepFn(G, ctx);
    turns++;
  }
  return { turns, leftFloor: G.floorNum !== startFloor, died: G.gameState === 'dead' };
}

// Drive from run start until reaching targetFloor (or death). Returns
// null if the run died / stalled before reaching it.
function driveToFloor(G, ctx, stepFn, targetFloor, maxTurns) {
  let turns = 0;
  while (G.gameState === 'playing' && G.floorNum < targetFloor && turns < maxTurns) {
    stepFn(G, ctx);
    turns++;
  }
  if (G.gameState !== 'playing' || G.floorNum !== targetFloor) return null;
  return { turns };
}

function freshRun(cls, diff, seed) {
  const G = boot(script);
  G.setDifficulty(diff);
  G.resetRun(cls);
  G.RNG.setSeed(seed);
  G.genFloor();
  return G;
}

function minMerchantDistOnFloor(G) {
  if (!G.merchant) return null;
  return G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y);
}

// ---------------- S1: live F3 shopping, paired v1.1 vs v1.0 ----------------
function scenarioS1() {
  const rows = [];
  for (const seed of SEEDS_S1) {
    // Paired by SEED, not by identical F3 entry: each arm replays the
    // whole run from the seed with its own policy (v1.0 vs v1.1 differ
    // on F1-F2 only via bounded retreat; no merchant exists there, so
    // entries are near-identical — recorded per arm below to prove it).
    const armRows = {};
    for (const [label, stepFn] of [['test', stepTest], ['control', bot.stepSkilledV10]]) {
      const G = freshRun('knight', 'wanderer', seed);
      const ctx = newCtx(seed);
      const ok = driveToFloor(G, ctx, stepFn, 3, 1200);
      if (!ok) { armRows[label] = { reachedF3: false }; continue; }
      const armEntry = {
        hp: G.player.hp, potions: G.player.potions, gold: G.gold,
        weaponIdx: G.player.weaponIdx, merchantBuys: buys(G), goldSpent: spent(G),
      };
      const b0 = buys(G), s0 = spent(G);
      const startTurns = G.turnCount;
      const r = driveUntilFloorChange(G, ctx, stepFn, 600);
      armRows[label] = {
        reachedF3: true,
        entry: armEntry,
        turnsOnF3: G.turnCount - startTurns,
        leftFloor: r.leftFloor, died: r.died,
        buysOnF3: buys(G) - b0, goldSpentOnF3: spent(G) - s0,
        floorAtEnd: G.floorNum,
      };
    }
    rows.push({ seed, reachedF3: true, test: armRows.test, control: armRows.control });
  }
  return rows;
}

// ---------------- S2/S3: synthetic seek setups on a real F3 floor ----------------
function setupSeekFloor(seed, gold, potions) {
  const G = freshRun('knight', 'wanderer', seed);
  const ctx = newCtx(seed);
  const reached = driveToFloor(G, ctx, bot.stepSkilledV11, 3, 1200);
  if (!reached || !G.merchant) return null;
  // Find a free floor tile >=6 tiles (Manhattan) from the merchant,
  // not the stairs, with no enemy/item on it.
  let spot = null;
  for (let y = 0; y < G.ROWS && !spot; y++) {
    for (let x = 0; x < G.COLS && !spot; x++) {
      if (!G.isFloor(x, y)) continue;
      if (G.dist(x, y, G.merchant.x, G.merchant.y) < 6) continue;
      if (G.stairs && G.dist(x, y, G.stairs.x, G.stairs.y) === 0) continue;
      if (G.enemies.some((e) => e.x === x && e.y === y)) continue;
      if (G.items.some((i) => i.x === x && i.y === y)) continue;
      spot = { x, y };
    }
  }
  if (!spot) return null;
  G.player.x = spot.x; G.player.y = spot.y;
  // Clear enemies within 3 tiles of the player so the bot's first
  // decisions are movement, not combat (policy unit-test setup).
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    if (G.dist(G.enemies[i].x, G.enemies[i].y, spot.x, spot.y) <= 3) G.enemies.splice(i, 1);
  }
  G.gold = gold;
  G.player.potions = potions;
  // Full HP so drink/retreat branches do not fire.
  G.player.hp = G.player.maxhp;
  return { G, spot, merchantDistAtSetup: G.dist(spot.x, spot.y, G.merchant.x, G.merchant.y) };
}

function runSeekTrial(seed, gold, potions, stepFn, maxSteps) {
  const setup = setupSeekFloor(seed, gold, potions);
  if (!setup) return { seed, setup: false };
  const { G } = setup;
  const ctx = newCtx(seed);
  ctx.tradedFloor = 0;
  const b0 = buys(G), s0 = spent(G);
  let minD = setup.merchantDistAtSetup;
  let steps = 0;
  let bought = false;
  while (G.gameState === 'playing' && steps < maxSteps) {
    // Direct merchantSeekStep probe on the first call for v1.1.
    stepFn(G, ctx);
    steps++;
    const d = minMerchantDistOnFloor(G);
    if (d !== null && d < minD) minD = d;
    if (buys(G) > b0) { bought = true; break; }
    if (G.floorNum !== 3) break; // left the floor without buying
  }
  return {
    seed, setup: true,
    merchantDistAtSetup: setup.merchantDistAtSetup,
    steps, minMerchantDist: minD,
    reachedMerchant: minD <= 1,
    bought, buys: buys(G) - b0, goldSpent: spent(G) - s0,
    floorAtEnd: G.floorNum, died: G.gameState === 'dead',
  };
}

function scenarioS2() {
  const rows = [];
  for (const seed of SEEDS_S2) {
    const test = runSeekTrial(seed, 150, 1, stepTest, 60);
    const control = runSeekTrial(seed, 150, 1, bot.stepSkilledV10, 60);
    // Direct probe: does the seek fn under test return a step that
    // shortens the BFS-path distance to a merchant-adjacent tile?
    // (Raw Manhattan distance can legitimately rise when the shortest
    // path routes around a wall, so it is the wrong metric.)
    const setup = setupSeekFloor(seed, 150, 1);
    let probe = null;
    if (setup) {
      const { G } = setup;
      const ctx = newCtx(seed);
      const seekFn = TEST_POLICY === 'v12' ? bot.merchantSeekStepV12 : bot.merchantSeekStep;
      const bfsDist = () => {
        const r = bot.bfsFirstStep(G, (x, y) => G.isFloor(x, y) && G.dist(x, y, G.merchant.x, G.merchant.y) === 1);
        return r ? r.dist : null;
      };
      const d0 = bfsDist();
      const step = seekFn(G, ctx);
      let d1 = null, steppedOnStairs = false;
      if (step) {
        const ox = G.player.x, oy = G.player.y;
        G.player.x += step[0]; G.player.y += step[1];
        steppedOnStairs = !!(G.stairs && G.player.x === G.stairs.x && G.player.y === G.stairs.y);
        d1 = bfsDist();
        G.player.x = ox; G.player.y = oy;
      }
      probe = { step, bfsDistBefore: d0, bfsDistAfterStep: d1, closesDistance: d1 !== null && d0 !== null && d1 < d0, steppedOnStairs };
    }
    rows.push({ seed, test, control, probe });
  }
  return rows;
}

function scenarioS3() {
  // Broke / no-need: gold 0, potions 3. v1.1 seeks anyway (unconditional);
  // measure turns to the stairs vs the v1.0 control.
  const rows = [];
  for (const seed of SEEDS_S2) {
    const out = {};
    for (const [label, stepFn] of [['test', stepTest], ['control', bot.stepSkilledV10]]) {
      const setup = setupSeekFloor(seed, 0, 3);
      if (!setup) { out[label] = { setup: false }; continue; }
      const { G } = setup;
      const ctx = newCtx(seed);
      ctx.tradedFloor = 0;
      const b0 = buys(G);
      let minD = setup.merchantDistAtSetup;
      let steps = 0;
      while (G.gameState === 'playing' && G.floorNum === 3 && steps < 200) {
        stepFn(G, ctx);
        steps++;
        const d = minMerchantDistOnFloor(G);
        if (d !== null && d < minD) minD = d;
      }
      out[label] = {
        setup: true, stepsToLeaveF3: steps,
        leftFloor: G.floorNum !== 3, died: G.gameState === 'dead',
        minMerchantDist: minD, visitedMerchant: minD <= 1,
        buys: buys(G) - b0,
      };
    }
    rows.push({ seed, test: out.test, control: out.control });
  }
  return rows;
}

const t0 = Date.now();
const s1 = scenarioS1();
const s2 = scenarioS2();
const s3 = scenarioS3();

function summarize() {
  const s1ok = s1.filter((r) => r.reachedF3);
  const testBuys = s1ok.filter((r) => r.test && r.test.buysOnF3 > 0).length;
  const controlBuys = s1ok.filter((r) => r.control && r.control.buysOnF3 > 0).length;
  const s2test = s2.filter((r) => r.test.setup);
  const s2testreach = s2test.filter((r) => r.test.reachedMerchant).length;
  const s2testbuy = s2test.filter((r) => r.test.bought).length;
  const s2control = s2.filter((r) => r.control.setup);
  const s2controlreach = s2control.filter((r) => r.control.reachedMerchant).length;
  const s2controlbuy = s2control.filter((r) => r.control.bought).length;
  const probes = s2.filter((r) => r.probe).map((r) => r.probe.closesDistance);
  const s3pairs = s3.filter((r) => r.test.setup && r.control.setup && r.test.leftFloor && r.control.leftFloor);
  const deltas = s3pairs.map((r) => r.test.stepsToLeaveF3 - r.control.stepsToLeaveF3).sort((a, b) => a - b);
  const median = deltas.length ? deltas[Math.floor(deltas.length / 2)] : null;
  return {
    gameCommit: GAME_COMMIT, botVersion: TEST_VERSION, testPolicy: TEST_POLICY,
    wallSec: +((Date.now() - t0) / 1000).toFixed(1),
    s1: {
      runsReachingF3: s1ok.length,
      testRunsBuyingOnF3: testBuys, controlRunsBuyingOnF3: controlBuys,
      testMeanBuysOnF3: s1ok.length ? +(s1ok.reduce((a, r) => a + ((r.test && r.test.buysOnF3) || 0), 0) / s1ok.length).toFixed(2) : null,
      controlMeanBuysOnF3: s1ok.length ? +(s1ok.reduce((a, r) => a + ((r.control && r.control.buysOnF3) || 0), 0) / s1ok.length).toFixed(2) : null,
      testMeanGoldSpentOnF3: s1ok.length ? +(s1ok.reduce((a, r) => a + ((r.test && r.test.goldSpentOnF3) || 0), 0) / s1ok.length).toFixed(1) : null,
      controlMeanGoldSpentOnF3: s1ok.length ? +(s1ok.reduce((a, r) => a + ((r.control && r.control.goldSpentOnF3) || 0), 0) / s1ok.length).toFixed(1) : null,
      testMeanTurnsOnF3: s1ok.length ? +(s1ok.reduce((a, r) => a + ((r.test && r.test.turnsOnF3) || 0), 0) / s1ok.length).toFixed(1) : null,
      controlMeanTurnsOnF3: s1ok.length ? +(s1ok.reduce((a, r) => a + ((r.control && r.control.turnsOnF3) || 0), 0) / s1ok.length).toFixed(1) : null,
    },
    s2: {
      trials: s2test.length,
      testReachedMerchant: s2testreach, testBought: s2testbuy,
      controlReachedMerchant: s2controlreach, controlBought: s2controlbuy,
      seekStepClosesBfsDistance: probes.filter(Boolean).length + '/' + probes.length,
    },
    s3: {
      pairedRunsLeavingF3: s3pairs.length,
      testVisitedMerchantBroke: s3pairs.filter((r) => r.test.visitedMerchant).length,
      controlVisitedMerchantBroke: s3pairs.filter((r) => r.control.visitedMerchant).length,
      extraTurnsToStairsTestMinusControl: { median, all: deltas },
    },
  };
}

const summary = summarize();
console.log(JSON.stringify(summary, null, 1));
const outDir = path.join(ROOT, 'verify', 'mc9-f3verify');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'merchant-scenarios-' + TEST_POLICY + '.json'),
  JSON.stringify({ driver: 'mc9-f3verify-merchant.cjs', summary, s1, s2, s3 }, null, 1));
console.log('-> verify/mc9-f3verify/merchant-scenarios-' + TEST_POLICY + '.json');
process.exit(0);
