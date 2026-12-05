'use strict';
// THE MOSSY CRYPT — Phase 8 WS-3: seeded gameplay simulations.
//
// 2,016 complete seeded gameplay simulations (2,000 required; 42 seeds
// per cell for a balanced design): 4 bot policies x 4 classes x 3
// difficulties x 42 seeds (seeds 1-42, the SAME set in every cell) =
// 2,016 runs, turn cap 600 per run (D-8.9), against the Phase 8 design
// freeze (commit 31286b3, branch mc-phase8, 40 modules).
//
// FOUR policies, reported as FOUR separate tables (never merged across
// policies, classes, or difficulties — D-8.1/D-8.2). All four share the
// D-8.8 sane-targeting core (attack an adjacent enemy, boss included;
// BFS stair-seeking) — the G01b lesson — and differ only in risk
// appetite, potion discipline, consumable use, and merchant behaviour:
//
//   novice     — drink only at hp <= 10; attack adjacent (boss first,
//                else first found); otherwise 50% BFS step toward the
//                stairs (boss on boss floors) / 50% random open step
//                (local deterministic PRNG, never the game RNG); never
//                uses consumables, never trades. The "new player".
//   cautious   — drink at hp < 50% maxhp; bandage when out of potions
//                and hp < 50%; RETREAT from an adjacent enemy at
//                hp < 30% (safest open step); attack adjacent only at
//                hp >= 30% (lowest-hp first); smoke when >= 2 alerted
//                adjacent enemies and hp < 40%; BFS to stairs / boss;
//                trades: potion if potions < 2, weapon if affordable
//                keeping a 20-gold reserve.
//   aggressive — drink only at hp <= 10; bandage at hp <= 15 when out
//                of potions; bomb when >= 3 adjacent enemies; attack
//                adjacent (boss first, else HIGHEST-hp); otherwise hunt
//                the nearest enemy (BFS toward an enemy-adjacent tile)
//                while one is within 6 steps, else BFS to stairs /
//                boss; trades: weapon if affordable, else potion when
//                hp < 50%. Never retreats.
//   skilled    — drink at hp <= 30% maxhp; bandage when out of potions
//                and hp <= 30%; bomb when >= 2 adjacent enemies AND
//                (an adjacent elite/boss OR hp < 50%); smoke when >= 2
//                alerted adjacent enemies and hp <= 30%; attack
//                adjacent (boss first, else lowest-hp — finish kills);
//                retreat only at hp <= 20% with an adjacent enemy and
//                no potion and no bandage; BFS to stairs / boss;
//                trades: potion if potions < 3, weapon if affordable,
//                relic if gold >= price + 30.
//
// The Phase 4 drive policy (oscillates, never leaves floor 1) is NOT
// re-run here: D-8.8 keeps it only as a documented negative control,
// never as a difficulty measurement (Phase 4 already measured it:
// 0/300 wins). The Phase 4 BFS policy is the direct ancestor of the
// skilled policy above (same BFS core + lowest-hp targeting); its
// numbers are NOT reused as verdicts.
//
// Per-attempt capture (D-8.10): seed, difficulty, class, policy,
// outcome (won/dead/stalled), floors reached, death cause, equipment
// acquired (final weapon + relics + consumables), damage dealt /
// received, potions used, gold earned / spent, turn count, per-floor
// turn breakdown, distinct tiles visited, stalled states (100 turns
// with no progress event: floor up, kill, gold change, item pickup,
// relic/weapon change, merchant buy), invalid state transitions.
// A run ending at the 600-turn cap is STALLED, never a win or a death
// (D-8.9). Stalls are BOT stalls unless a defect is shown — recorded
// with the stalled-state trail, never presented as difficulty evidence.
//
// Measurement, NOT a verdict: the skilled-policy win-rate bands are
// compared against the provisional D-8.2 targets (Delver 35-55%,
// Wanderer 15-30%, Nightmare 5-15%) as a printed comparison only.
// No retuning follows from these numbers; the coordinator retunes at
// integration from these tables (D-8.5). No test type is merged with
// any other: these are seeded-bot measurements only.
//
// TRUNCATED-CAP-FLOOR-METRIC (MC-079, Addendum Group E): this driver is
// FROZEN at the fixed 600-turn cap on purpose and is NOT converted to
// the adaptive cap. Its cap is a controlled constant for a PAIRED
// four-policy comparison on identical seeds — the comparison metric is
// mean floors / relative policy ordering, not a win rate. The win%
// columns are truncated-cap FLOOR METRICS: a 600-turn cap cannot contain
// a 25-floor win (a win needs ~875-2260 turns), so every win% here
// understates the game and must NEVER be read as a D-8.2 band claim.
// Current D-8.2 bands (Delver 10-25%, Wanderer 3-10%, Nightmare 0-5%)
// are adjudicated ONLY by adaptive-cap sweeps (mc9-step1-sweep.cjs,
// mc-phase8-ws6-cap1200.cjs). The provisional targets above are
// superseded. The committed 2,016-run JSONs are the frozen historical
// record of this measurement; re-running this driver reproduces them
// (same seeds, same policies, same cap) and writes the same shape.
// MC-082: runAttempt/debugAttempt enter through the canonical seeded-run
// entry point resetRun(cls, seed) (mc9-measure.cjs).
//
// Usage: node tests/harness/mc-phase8-ws3.cjs [policy]
//   policy: novice | cautious | aggressive | skilled | all (default)
//   Exits 0 only if every requested run ends in a valid state and all
//   results are recorded. Per-policy JSON is written after each policy
//   completes (tests/harness/mc-phase8-ws3-results-<policy>.json); the
//   combined file (mc-phase8-ws3-results.json) is written when all
//   four policies run in one invocation.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const RESULTS_DIR = __dirname;

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { gameScript } = require('./load-game.cjs');
const measure = require('./mc9-measure.cjs'); // MC-082: canonical seeded-run entry point
const script = gameScript();

// The design-freeze tree carries the R-1 fix + the coordinator
// follow-on guard; assert both markers are present (same anchors as
// the Phase 4 balance harness — continuity, not re-verification).
check('WS-3 integrated game carries the R-1 blast-kill fix (blastBoss marker)',
  script.indexOf('var blastBoss = null;') !== -1);
check('WS-3 integrated game carries the coordinator follow-on guard (combat.js)',
  script.indexOf('blast boss-kill may') !== -1);

const GAME_VERSION = '1.0.0'; // package.json
const BASE_COMMIT = '31286b3'; // Phase 8 design freeze (branch mc-phase8)
const MODULE_COUNT = 40;
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const SEEDS = [];
for (let s = 1; s <= 42; s++) SEEDS.push(s);
const TURN_CAP = 600;      // D-8.9
const ITER_CAP = 5000;     // safety bound on dispatched actions (no-turn loops)
const STALL_WINDOW = 100;  // turns with no progress event = one stalled state

// ---------- stub DOM (same shape as mc-phase3-integration.cjs §9.2,
// plus querySelectorAll/focus so trapFocus() has a real DOM shape) ----------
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
  vm.runInContext(sc, sandbox, { filename: 'mc-phase8-ws3' });
  return sandbox;
}

// ---------- deterministic local PRNG (mulberry32) ----------
// The novice policy needs randomness; it must NEVER consume the game's
// seeded RNG stream (that would change generation per policy). This
// per-run PRNG is seeded from (seed, policy index) only, so a run is
// reproducible from its seed + policy.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- shared bot helpers (D-8.8 sane-targeting core) ----------
const DIRS4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

function adjacentEnemies(G) {
  const out = [];
  for (let i = 0; i < G.enemies.length; i++) {
    const e = G.enemies[i];
    if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1) out.push(e);
  }
  return out;
}
function adjacentBoss(G) {
  const list = adjacentEnemies(G);
  for (let i = 0; i < list.length; i++) if (list[i].boss) return list[i];
  return null;
}
function lowestHpAdjacent(G) {
  const list = adjacentEnemies(G);
  if (!list.length) return null;
  let best = list[0];
  for (let i = 1; i < list.length; i++) if (list[i].hp < best.hp) best = list[i];
  return best;
}
function highestHpAdjacent(G) {
  const list = adjacentEnemies(G);
  if (!list.length) return null;
  let best = list[0];
  for (let i = 1; i < list.length; i++) if (list[i].hp > best.hp) best = list[i];
  return best;
}
function attack(G, e) {
  G.dispatchAction('move', { dx: Math.sign(e.x - G.player.x), dy: Math.sign(e.y - G.player.y) });
}
// A tile is walkable for pathing when it is floor and holds no enemy
// and is not the merchant's tile (bumping the merchant opens the shop
// instead of moving, and enemies must be attacked, not stepped on).
function walkable(G, x, y) {
  if (!G.isFloor(x, y)) return false;
  for (let i = 0; i < G.enemies.length; i++) if (G.enemies[i].x === x && G.enemies[i].y === y) return false;
  if (G.merchant && G.merchant.x === x && G.merchant.y === y) return false;
  return true;
}
// Generic BFS first step from the player toward the first tile
// satisfying isGoal (the goal tile itself need not be walkable, e.g.
// the stairs tile is the goal; an enemy-adjacent tile is the goal when
// hunting). Returns [dx, dy] plus path length, or null.
//
// Pathing runs over FLOOR tiles only — enemy-occupied tiles do NOT
// block the path (Phase 4 precedent): stepping onto an enemy tile via
// dispatchAction attacks it, which is the desired behaviour on the
// way. Excluding enemies from pathing instead makes the shortest path
// flip every time an enemy shuffles in a corridor, and the bot
// oscillates instead of descending (found by the WS-3 debug trace on
// skilled/knight/delver/seed 1: 600 turns stuck on floor 1). Only the
// merchant's tile blocks: bumping the merchant opens the shop instead
// of moving, so no path may route through it.
function bfsFirstStep(G, isGoal) {
  const sx = G.player.x, sy = G.player.y;
  if (isGoal(sx, sy)) return { step: null, dist: 0 };
  const startK = sx + ',' + sy;
  const parent = {};
  const distMap = {};
  parent[startK] = null; distMap[startK] = 0;
  const q = [[sx, sy]];
  let goalK = null;
  while (q.length) {
    const cur = q.shift();
    for (let d = 0; d < 4; d++) {
      const nx = cur[0] + DIRS4[d][0], ny = cur[1] + DIRS4[d][1];
      const k = nx + ',' + ny;
      if (parent[k] !== undefined) continue;
      if (G.merchant && G.merchant.x === nx && G.merchant.y === ny) continue;
      if (!G.isFloor(nx, ny) && !isGoal(nx, ny)) continue;
      parent[k] = cur[0] + ',' + cur[1];
      distMap[k] = distMap[cur[0] + ',' + cur[1]] + 1;
      if (isGoal(nx, ny)) { goalK = k; q.length = 0; break; }
      q.push([nx, ny]);
    }
  }
  if (goalK === null) return null;
  let curK = goalK;
  while (parent[curK] !== startK) curK = parent[curK];
  const parts = curK.split(',');
  return { step: [parseInt(parts[0], 10) - sx, parseInt(parts[1], 10) - sy], dist: distMap[goalK] };
}
function stepTowardStairsOrBoss(G) {
  if (G.stairs) {
    const r = bfsFirstStep(G, (x, y) => G.stairs && x === G.stairs.x && y === G.stairs.y);
    if (r && r.step) return r.step;
    return null;
  }
  // Boss floor: stairs is null — close on a FLOOR tile adjacent to the boss.
  for (let i = 0; i < G.enemies.length; i++) {
    if (G.enemies[i].boss) {
      const b = G.enemies[i];
      const r = bfsFirstStep(G, (x, y) => G.isFloor(x, y) && G.dist(x, y, b.x, b.y) === 1);
      if (r && r.step) return r.step;
      return null;
    }
  }
  return null;
}
function stepTowardNearestEnemy(G) {
  const r = bfsFirstStep(G, (x, y) => {
    if (!G.isFloor(x, y)) return false;
    for (let i = 0; i < G.enemies.length; i++) {
      if (G.dist(x, y, G.enemies[i].x, G.enemies[i].y) === 1) return true;
    }
    return false;
  });
  return r; // {step, dist} or null
}
function firstOpenStep(G) {
  for (let d = 0; d < 4; d++) {
    const nx = G.player.x + DIRS4[d][0], ny = G.player.y + DIRS4[d][1];
    if (walkable(G, nx, ny)) return DIRS4[d];
  }
  return null;
}
function randomOpenStep(G, rng) {
  const open = [];
  for (let d = 0; d < 4; d++) {
    const nx = G.player.x + DIRS4[d][0], ny = G.player.y + DIRS4[d][1];
    if (walkable(G, nx, ny)) open.push(DIRS4[d]);
  }
  if (!open.length) return null;
  return open[Math.floor(rng() * open.length)];
}
// Retreat: the open step whose tile is farthest from the nearest
// enemy (ties broken by fixed direction order — deterministic).
function safestStep(G) {
  let best = null, bestScore = -1;
  for (let d = 0; d < 4; d++) {
    const nx = G.player.x + DIRS4[d][0], ny = G.player.y + DIRS4[d][1];
    if (!walkable(G, nx, ny)) continue;
    let minD = Infinity;
    for (let i = 0; i < G.enemies.length; i++) {
      minD = Math.min(minD, G.dist(nx, ny, G.enemies[i].x, G.enemies[i].y));
    }
    if (minD > bestScore) { bestScore = minD; best = DIRS4[d]; }
  }
  return best;
}
function moveStep(G, step) {
  if (!step) return false;
  G.dispatchAction('move', { dx: step[0], dy: step[1] });
  return true;
}

// ---------- merchant trading ----------
// want: { potionMax (buy a potion while potions < potionMax),
//         weapon (buy the weapon offer), relic (buy the relic offer),
//         reserve (gold to keep in hand after each purchase) }.
// Trades at most once per floor per run (ctx.tradedFloor). Opening,
// buying, and closing cost no turns. Buying is via the same
// dispatchAction('buy') path the overlay buttons use.
function tradeAtMerchant(G, ctx, want) {
  if (!G.merchant || ctx.tradedFloor === G.floorNum) return;
  if (G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y) !== 1) return;
  ctx.tradedFloor = G.floorNum;
  G.dispatchAction('merchant'); // open (bump would open it too)
  try {
    if (!G.merchantOpen) return;
    const stock = (typeof G.merchantStock === 'function') ? G.merchantStock() : null;
    if (!stock) return;
    const slots = [];
    if (want.potionMax !== undefined) slots.push({ slot: 0, reserve: 0 });
    if (want.weapon) slots.push({ slot: 1, reserve: want.reserve || 0 });
    if (want.relic) slots.push({ slot: 2, reserve: want.relicReserve || 0 });
    for (let i = 0; i < slots.length; i++) {
      const entry = stock[slots[i].slot];
      if (!entry || entry.sold) continue;
      if (slots[i].slot === 0 && G.player.potions >= want.potionMax) continue;
      if (G.gold < entry.price + slots[i].reserve) continue;
      G.dispatchAction('buy', { slot: slots[i].slot });
    }
  } finally {
    if (G.merchantOpen) G.dispatchAction('merchant'); // close
  }
}

// ---------- the four policies (frozen definitions — see header) ----------
// Each step function dispatches exactly one action (a move, an attack
// bump, a drink, a consumable, or a merchant interaction that costs no
// turn followed by a move — the merchant pass itself never spends the
// turn; the step after it does). ctx = { rng, tradedFloor }.
function stepNovice(G, ctx) {
  if (G.player.hp <= 10 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  const boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  const adj = adjacentEnemies(G);
  if (adj.length) { attack(G, adj[0]); return; }
  // Novice never trades and never uses consumables.
  if (ctx.rng() < 0.5) {
    const s = stepTowardStairsOrBoss(G);
    if (moveStep(G, s)) return;
  } else {
    const s = randomOpenStep(G, ctx.rng);
    if (moveStep(G, s)) return;
  }
  const s = firstOpenStep(G);
  if (moveStep(G, s)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 }); // nowhere to go: bump a wall, no turn spent
}

function stepCautious(G, ctx) {
  const hpFrac = G.player.hp / G.player.maxhp;
  if (hpFrac < 0.5 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  if (hpFrac < 0.5 && G.player.potions <= 0 && (G.player.consumables.bandage | 0) > 0) {
    G.dispatchAction('bandage'); return;
  }
  const adj = adjacentEnemies(G);
  const alertedAdj = adj.filter((e) => e.alerted);
  if (alertedAdj.length >= 2 && hpFrac < 0.4 && (G.player.consumables.smoke | 0) > 0) {
    G.dispatchAction('smoke'); return;
  }
  if (hpFrac < 0.3 && adj.length) {
    const s = safestStep(G);
    if (s) { moveStep(G, s); return; }
  }
  const boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  if (adj.length && hpFrac >= 0.3) { attack(G, lowestHpAdjacent(G)); return; }
  tradeAtMerchant(G, ctx, { potionMax: 2, weapon: true, reserve: 20 });
  const s = stepTowardStairsOrBoss(G);
  if (moveStep(G, s)) return;
  const f = firstOpenStep(G);
  if (moveStep(G, f)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 });
}

function stepAggressive(G, ctx) {
  if (G.player.hp <= 10 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  if (G.player.hp <= 15 && G.player.potions <= 0 && (G.player.consumables.bandage | 0) > 0) {
    G.dispatchAction('bandage'); return;
  }
  const adj = adjacentEnemies(G);
  if (adj.length >= 3 && (G.player.consumables.bomb | 0) > 0) {
    G.dispatchAction('bomb'); return;
  }
  const boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  if (adj.length) { attack(G, highestHpAdjacent(G)); return; }
  tradeAtMerchant(G, ctx, { weapon: true, potionMax: G.player.hp < G.player.maxhp * 0.5 ? 99 : 0 });
  const hunt = stepTowardNearestEnemy(G);
  if (hunt && hunt.step && hunt.dist <= 6) { moveStep(G, hunt.step); return; }
  const s = stepTowardStairsOrBoss(G);
  if (moveStep(G, s)) return;
  const f = firstOpenStep(G);
  if (moveStep(G, f)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 });
}

function stepSkilled(G, ctx) {
  const hpFrac = G.player.hp / G.player.maxhp;
  if (hpFrac <= 0.3 && G.player.potions > 0) { G.dispatchAction('drink'); return; }
  if (hpFrac <= 0.3 && G.player.potions <= 0 && (G.player.consumables.bandage | 0) > 0) {
    G.dispatchAction('bandage'); return;
  }
  const adj = adjacentEnemies(G);
  const hasEliteOrBoss = adj.some((e) => e.boss || e.elite);
  if (adj.length >= 2 && (G.player.consumables.bomb | 0) > 0 && (hasEliteOrBoss || hpFrac < 0.5)) {
    G.dispatchAction('bomb'); return;
  }
  const alertedAdj = adj.filter((e) => e.alerted);
  if (alertedAdj.length >= 2 && hpFrac <= 0.3 && (G.player.consumables.smoke | 0) > 0) {
    G.dispatchAction('smoke'); return;
  }
  if (hpFrac <= 0.2 && adj.length && G.player.potions <= 0 && (G.player.consumables.bandage | 0) <= 0) {
    const s = safestStep(G);
    if (s) { moveStep(G, s); return; }
  }
  const boss = adjacentBoss(G);
  if (boss) { attack(G, boss); return; }
  if (adj.length) { attack(G, lowestHpAdjacent(G)); return; }
  tradeAtMerchant(G, ctx, { potionMax: 3, weapon: true, relic: true, relicReserve: 30 });
  const s = stepTowardStairsOrBoss(G);
  if (moveStep(G, s)) return;
  const f = firstOpenStep(G);
  if (moveStep(G, f)) return;
  G.dispatchAction('move', { dx: 1, dy: 0 });
}

const POLICIES = {
  novice: { idx: 0, label: 'novice-like: drink hp<=10; attack adjacent; 50% BFS stairs / 50% random step; no consumables, no trade.', step: stepNovice },
  cautious: { idx: 1, label: 'cautious: drink hp<50%; bandage if dry; retreat hp<30% adjacent; lowest-hp targeting; smoke on 2+ alerted; trades potion<2 + weapon (20g reserve).', step: stepCautious },
  aggressive: { idx: 2, label: 'aggressive: drink hp<=10; bomb on 3+ adjacent; highest-hp targeting; hunts nearest enemy within 6 steps; trades weapon first.', step: stepAggressive },
  skilled: { idx: 3, label: 'skilled: drink hp<=30%; bandage if dry; bomb on 2+ adjacent with elite/boss or hp<50%; lowest-hp targeting; BFS stairs/boss; trades potion<3 + weapon + relic (30g reserve).', step: stepSkilled },
};

// Death cause from the killing log line. loseGame() logs the death
// line first (messages[0]), so the killing blow is the newest
// damage line before it — BUT a thorns retaliation ("Thorns strike
// the X for N.") is logged between the killing hit and the death
// line, so messages[1] is sometimes the thorns line and the killing
// blow is messages[2]. Scan messages[1..4] newest-first, skip thorns
// lines, and classify the first damage line found. (Found by the
// WS-3 'other'-death investigation: 525/1,835 deaths were
// thorns-masked melee kills, not a distinct cause.)
// Returns { cause, blow } — blow is the matched log line (evidence).
function deathCause(G) {
  const msgs = G.messages || [];
  for (let i = 1; i <= 4 && i < msgs.length; i++) {
    const m = msgs[i] || '';
    if (/^Thorns strike/.test(m)) continue; // retaliation, not the killing blow
    if (/Spikes shoot up|poison dart hisses|dart trap fires/.test(m)) return { cause: 'trap', blow: m };
    if (/explodes for 4/.test(m)) return { cause: 'exploder blast', blow: m };
    if (/unleashes (BONE SHATTER|TIDAL SURGE|EMBER NOVA|SPORE BURST|GRAVE CALL)/.test(m)) return { cause: 'boss special', blow: m };
    if (/spits acid|shoots you|hurls a fireball|spores choke/.test(m)) return { cause: 'ranged enemy', blow: m };
    if (/Bone King|Drowned Duchess|Ember Matriarch|Spore Mother|Crypt Sovereign/.test(m)
      && /hits you for|slams you for/.test(m)) return { cause: 'boss melee', blow: m };
    if (/hits you for|slams you for/.test(m)) return { cause: 'melee enemy', blow: m };
  }
  return { cause: 'other', blow: (msgs[1] || null) };
}

// ---------- one seeded attempt ----------
// Progress signature: changes when the run genuinely advances (floor
// up, kill, gold change, item pickup, relic/weapon change, merchant
// buy). STALL_WINDOW turns with no change = one stalled state (a BOT
// stall unless a defect is shown — recorded with its trail).
function progressSig(G) {
  const rs = G.runStats || {};
  return G.floorNum + '|' + G.kills + '|' + G.gold + '|' + G.items.length
    + '|' + (G.player.relics ? G.player.relics.length : 0)
    + '|' + G.player.weaponIdx + '|' + (rs.merchantBuys || 0);
}

function runAttempt(policyName, cls, diff, seed) {
  const policy = POLICIES[policyName];
  const G = boot(script);
  measure.startSeededRun(G, cls, diff, seed); // MC-082: canonical entry point
  const ctx = { rng: mulberry32((seed * 2654435761) ^ (policy.idx + 1) * 40503), tradedFloor: 0 };
  const tiles = new Set();
  const floorTurns = {};
  const stalledStates = [];
  const invalidTransitions = [];
  let lastSig = progressSig(G);
  let lastProgressTurn = 0;
  let iters = 0;
  let iterationBoundHit = false;

  function checkInvariants() {
    const problems = [];
    if (['playing', 'dead', 'won'].indexOf(G.gameState) === -1) problems.push('gameState=' + G.gameState);
    if (!(G.floorNum >= 1 && G.floorNum <= 25)) problems.push('floorNum=' + G.floorNum);
    if (G.turnCount > TURN_CAP) problems.push('turnCount=' + G.turnCount);
    if (!(G.player.hp >= 0 && G.player.hp <= G.player.maxhp)) problems.push('hp=' + G.player.hp + '/' + G.player.maxhp);
    if (G.gold < 0) problems.push('gold=' + G.gold);
    if (!G.isFloor(G.player.x, G.player.y)) problems.push('player off-floor at ' + G.player.x + ',' + G.player.y);
    return problems;
  }

  while (G.gameState === 'playing' && G.turnCount < TURN_CAP && iters < ITER_CAP) {
    iters++;
    const bad = checkInvariants();
    if (bad.length) {
      invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: bad.join('; ') });
    }
    tiles.add(G.player.x + ',' + G.player.y);
    const floorBefore = G.floorNum;
    const turnsBefore = G.turnCount;
    policy.step(G, ctx);
    const spent = G.turnCount - turnsBefore;
    if (spent > 0) floorTurns[floorBefore] = (floorTurns[floorBefore] || 0) + spent;
    if (G.gameState !== 'playing') break;
    const sig = progressSig(G);
    if (sig !== lastSig) { lastSig = sig; lastProgressTurn = G.turnCount; }
    else if (G.turnCount - lastProgressTurn >= STALL_WINDOW) {
      stalledStates.push({ turn: G.turnCount, floor: G.floorNum, x: G.player.x, y: G.player.y });
      lastProgressTurn = G.turnCount; // reset so a further stretch counts again
    }
  }
  if (G.gameState === 'playing' && iters >= ITER_CAP) iterationBoundHit = true;

  const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
  const rs = G.runStats || {};
  const finalBad = checkInvariants();
  finalBad.forEach((d) => invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'end-state: ' + d }));
  if (outcome === 'won' && G.floorNum !== 25) {
    invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'won on floor ' + G.floorNum + ' (expected 25)' });
  }
  if (outcome === 'dead' && G.player.hp !== 0) {
    invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'dead with hp=' + G.player.hp + ' (expected 0)' });
  }
  if (outcome === 'stalled' && G.turnCount < TURN_CAP && !iterationBoundHit) {
    invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'stalled with turnCount ' + G.turnCount + ' < cap ' + TURN_CAP });
  }

  const weapon = (G.WEAPONS && G.WEAPONS[G.player.weaponIdx]) || {};
  const dc = outcome === 'dead' ? deathCause(G) : { cause: null, blow: null };
  return {
    seed, difficulty: diff, class: cls, policy: policyName,
    outcome,
    floorsReached: (rs.floorsReached && rs.floorsReached >= G.floorNum) ? rs.floorsReached : G.floorNum,
    floorAtEnd: G.floorNum,
    turns: G.turnCount,
    iterations: iters,
    iterationBoundHit,
    deathCause: dc.cause,
    deathBlow: dc.blow,
    lastDamageSource: (rs.lastDamageSource && rs.lastDamageSource.name) || null,
    lastDamageKind: (rs.lastDamageSource && rs.lastDamageSource.kind) || null,
    weaponFinal: weapon.name || null,
    weaponAtk: (typeof weapon.atk === 'number') ? weapon.atk : null,
    relicsFinal: (G.player.relics || []).slice(),
    consumablesFinal: G.player.consumables ? {
      bomb: G.player.consumables.bomb | 0,
      bandage: G.player.consumables.bandage | 0,
      smoke: G.player.consumables.smoke | 0,
    } : null,
    potionsLeft: G.player.potions,
    hpAtEnd: G.player.hp,
    maxhpAtEnd: G.player.maxhp,
    kills: G.kills,
    bossesSlain: rs.bossesSlain || 0,
    eliteKills: rs.eliteKills || 0,
    secretsFound: rs.secretsFound || 0,
    trapsSurvived: rs.trapsSurvived || 0,
    loreFound: rs.loreFound || 0,
    merchantBuys: rs.merchantBuys || 0,
    damageDealt: rs.damageDealt || 0,
    damageTaken: rs.damageTaken || 0,
    potionsUsed: rs.potionsDrunk || 0,
    overheal: rs.overheal || 0,
    dodges: rs.dodges || 0,
    goldEarned: rs.goldEarned || 0,
    goldSpent: rs.goldSpent || 0,
    goldFinal: G.gold,
    floorTurns,
    tilesVisited: tiles.size,
    stalledStates,
    invalidTransitions,
  };
}

// ---------- one policy sweep: 4 classes x 3 difficulties x 42 seeds ----------
function runPolicy(policyName) {
  const policy = POLICIES[policyName];
  const cells = [];
  let runsExecuted = 0;
  let invalidRuns = 0;
  let exceptions = 0;
  const attempts = [];
  const t0 = Date.now();
  for (const cls of CLASSES) {
    for (const diff of DIFFS) {
      const runs = [];
      for (const seed of SEEDS) {
        try {
          const rec = runAttempt(policyName, cls, diff, seed);
          if (rec.invalidTransitions.length || rec.outcome === 'ERROR') invalidRuns++;
          runs.push(rec);
          attempts.push(rec);
          runsExecuted++;
        } catch (e) {
          exceptions++;
          const rec = { seed, difficulty: diff, class: cls, policy: policyName, outcome: 'ERROR',
            floorsReached: 0, turns: 0, invalidTransitions: [{ turn: 0, floor: 0, detail: 'exception: ' + String(e && e.message ? e.message : e) }],
            stalledStates: [], floorTurns: {}, tilesVisited: 0 };
          runs.push(rec);
          attempts.push(rec);
          runsExecuted++;
          invalidRuns++;
        }
      }
      const wins = runs.filter((r) => r.outcome === 'won').length;
      const dead = runs.filter((r) => r.outcome === 'dead');
      const stalled = runs.filter((r) => r.outcome === 'stalled').length;
      const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
      const causes = {};
      dead.forEach((r) => { causes[r.deathCause || 'other'] = (causes[r.deathCause || 'other'] || 0) + 1; });
      const stallEvents = runs.reduce((a, r) => a + r.stalledStates.length, 0);
      cells.push({ cls, diff, runs, wins, dead: dead.length, stalled,
        meanFloors: mean((r) => r.floorsReached), meanTurns: mean((r) => r.turns),
        meanTiles: mean((r) => r.tilesVisited),
        meanDamageDealt: mean((r) => r.damageDealt || 0),
        meanDamageTaken: mean((r) => r.damageTaken || 0),
        meanPotionsUsed: mean((r) => r.potionsUsed || 0),
        meanGoldEarned: mean((r) => r.goldEarned || 0),
        meanGoldSpent: mean((r) => r.goldSpent || 0),
        meanKills: mean((r) => r.kills || 0),
        meanBossesSlain: mean((r) => r.bossesSlain || 0),
        stallEvents, causes });
      console.log('CELL | ' + policyName + ' | ' + cls + ' / ' + diff + ' | wins ' + wins + '/42 (' + (wins / 42 * 100).toFixed(1) + '%), dead ' + dead.length + ', stalled ' + stalled
        + ' | mean floors ' + mean((r) => r.floorsReached).toFixed(2) + ' | stall events ' + stallEvents
        + ' | outcomes(seeds 1-42): '
        + runs.map((r) => (r.outcome === 'won' ? 'W' : r.outcome === 'dead' ? 'D' : r.outcome === 'stalled' ? 'S' : 'E')).join(''));
    }
  }
  console.log('\n=== WS-3 SWEEP [' + policyName.toUpperCase() + '] — SEEDED-BOT MEASUREMENTS ONLY ===');
  console.log('Policy: ' + policy.label);
  console.log('Seeds: 1-42 (same set in every cell). Turn cap: ' + TURN_CAP + '/run. Game: Phase 8 design freeze ' + BASE_COMMIT + ' (' + MODULE_COUNT + ' modules), v' + GAME_VERSION + '.');
  console.log('TRUNCATED CAP 600 (MC-079): win% below is a floor metric, NOT a D-8.2 band claim — a 600-turn cap cannot contain a 25-floor win. Band claims come from adaptive-cap sweeps only.');
  console.log('These numbers must NEVER be merged with the live CDP play (2/25), the pre-mission sim (21/30), or any other policy\'s table in BALANCE-REPORT.md.');
  console.log('');
  console.log('class     difficulty  att  wins  win%   meanFloor  meanTurns  meanTiles  dead  stalled  stallEv  death causes');
  for (const c of cells) {
    const causeStr = Object.keys(c.causes).sort().map((k) => k + ':' + c.causes[k]).join(', ') || '-';
    console.log(
      c.cls.padEnd(10) + c.diff.padEnd(12)
      + String(42).padStart(4) + String(c.wins).padStart(6) + (c.wins / 42 * 100).toFixed(1).padStart(7)
      + c.meanFloors.toFixed(2).padStart(11)
      + c.meanTurns.toFixed(0).padStart(11)
      + c.meanTiles.toFixed(1).padStart(11)
      + String(c.dead).padStart(6) + String(c.stalled).padStart(9) + String(c.stallEvents).padStart(8)
      + '  ' + causeStr);
  }
  const totalWins = cells.reduce((a, c) => a + c.wins, 0);
  const totalDead = cells.reduce((a, c) => a + c.dead, 0);
  const totalStalled = cells.reduce((a, c) => a + c.stalled, 0);
  const totalStallEvents = cells.reduce((a, c) => a + c.stallEvents, 0);
  const overallMeanFloors = cells.reduce((a, c) => a + c.meanFloors, 0) / cells.length;
  console.log('');
  console.log('TOTAL [' + policyName + '] | 504 runs: ' + totalWins + ' wins (' + (totalWins / 504 * 100).toFixed(1) + '%), ' + totalDead + ' dead, ' + totalStalled + ' stalled'
    + ' | mean floors reached ' + overallMeanFloors.toFixed(2) + ' | stall events ' + totalStallEvents);
  console.log('Sweep wall time: ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  check('SWEEP [' + policyName + '] executed all 504 runs (4 classes x 3 difficulties x 42 seeds)', runsExecuted === 504, 'executed=' + runsExecuted);
  check('SWEEP [' + policyName + '] every run ended in a valid state (floor 1-25, won/dead/stalled, turns <= cap, no invalid transitions)', invalidRuns === 0, 'invalid=' + invalidRuns);
  check('SWEEP [' + policyName + '] no run threw an exception', exceptions === 0, 'exceptions=' + exceptions);
  check('SWEEP [' + policyName + '] every cell has 42 recorded runs', cells.every((c) => c.runs.length === 42));
  const outPath = path.join(RESULTS_DIR, 'mc-phase8-ws3-results-' + policyName + '.json');
  const payload = {
    meta: { workstream: 'WS-3', gameVersion: GAME_VERSION, baseCommit: BASE_COMMIT, branch: 'mc-phase8',
      modules: MODULE_COUNT, policy: policyName, policyLabel: policy.label,
      classes: CLASSES, difficulties: DIFFS, seeds: SEEDS, turnCap: TURN_CAP,
      stallWindowTurns: STALL_WINDOW, driver: 'vm harness (load-game.cjs + stub DOM)',
      generatedAt: new Date().toISOString(),
      note: 'Seeded-bot measurements only. Never merge across policies, classes, or difficulties. TRUNCATED CAP 600 (MC-079): winRate is a floor metric, not a D-8.2 band claim.' },
    cells: cells.map((c) => ({
      class: c.cls, difficulty: c.diff, attempts: 42, wins: c.wins,
      winRate: c.wins / 42, dead: c.dead, stalled: c.stalled,
      meanFloors: c.meanFloors, meanTurns: c.meanTurns, meanTiles: c.meanTiles,
      meanDamageDealt: c.meanDamageDealt, meanDamageTaken: c.meanDamageTaken,
      meanPotionsUsed: c.meanPotionsUsed, meanGoldEarned: c.meanGoldEarned,
      meanGoldSpent: c.meanGoldSpent, meanKills: c.meanKills,
      meanBossesSlain: c.meanBossesSlain, stallEvents: c.stallEvents, deathCauses: c.causes,
    })),
    totals: { runs: 504, wins: totalWins, dead: totalDead, stalled: totalStalled,
      winRate: totalWins / 504, meanFloors: overallMeanFloors, stallEvents: totalStallEvents },
    attempts,
  };
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 1));
  console.log('Wrote ' + outPath + ' (' + attempts.length + ' per-attempt records)');
  return { policy: policyName, cells, totals: payload.totals, attempts };
}

// ---------- debug: trace one run turn-by-turn ----------
// WS3_DEBUG_RUN=1 [WS3_DEBUG_POLICY=.. WS3_DEBUG_CLASS=.. WS3_DEBUG_DIFF=.. WS3_DEBUG_SEED=.. WS3_DEBUG_TURNS=..]
//   node tests/harness/mc-phase8-ws3.cjs
// Traces one seeded run (defaults: skilled/knight/delver/seed 1, 80
// turns) and prints the death messages when the run ends dead.
// Diagnostic aid only — not part of the 2,016 counted runs.
function debugAttempt() {
  const policyName = process.env.WS3_DEBUG_POLICY || 'skilled';
  const cls = process.env.WS3_DEBUG_CLASS || 'knight';
  const diff = process.env.WS3_DEBUG_DIFF || 'delver';
  const seed = parseInt(process.env.WS3_DEBUG_SEED || '1', 10);
  const maxTurns = parseInt(process.env.WS3_DEBUG_TURNS || '80', 10);
  const G = boot(script);
  measure.startSeededRun(G, cls, diff, seed); // MC-082: canonical entry point
  const ctx = { rng: mulberry32((seed * 2654435761) ^ (POLICIES[policyName].idx + 1) * 40503), tradedFloor: 0 };
  console.log('DEBUG start: ' + policyName + '/' + cls + '/' + diff + '/seed ' + seed
    + ' floor=' + G.floorNum + ' player=' + G.player.x + ',' + G.player.y
    + ' hp=' + G.player.hp + '/' + G.player.maxhp + ' stairs=' + JSON.stringify(G.stairs)
    + ' enemies=' + G.enemies.length + ' weapon=' + G.WEAPONS[G.player.weaponIdx].name);
  for (let t = 0; t < maxTurns && G.gameState === 'playing'; t++) {
    const before = G.player.x + ',' + G.player.y + ' hp=' + G.player.hp + ' floor=' + G.floorNum + ' turns=' + G.turnCount;
    const adj = adjacentEnemies(G).map((e) => e.name + '@' + e.x + ',' + e.y + '(hp' + e.hp + ')').join(';');
    POLICIES[policyName].step(G, ctx);
    console.log('turn ' + t + ' | before [' + before + '] stairs=' + JSON.stringify(G.stairs)
      + ' adj=[' + adj + '] -> after ' + G.player.x + ',' + G.player.y + ' hp=' + G.player.hp
      + ' floor=' + G.floorNum + ' turns=' + G.turnCount + ' state=' + G.gameState
      + ' kills=' + G.kills);
  }
  console.log('DEBUG end: state=' + G.gameState + ' floor=' + G.floorNum + ' turns=' + G.turnCount
    + ' kills=' + G.kills + ' dmgDealt=' + (G.runStats && G.runStats.damageDealt)
    + ' deathCause=' + (G.gameState === 'dead' ? deathCause(G).cause : 'n/a'));
  if (G.gameState === 'dead') {
    console.log('DEBUG death messages[0..4]: ' + JSON.stringify((G.messages || []).slice(0, 5)));
    console.log('DEBUG lastDamageSource: ' + JSON.stringify(G.runStats && G.runStats.lastDamageSource));
  }
}

// ---------- determinism spot-check ----------
// The same seed + policy + class + difficulty must reproduce the same
// run exactly (same outcome, floors, turns, kills, damage). This is a
// harness-integrity check, NOT part of the 2,016 counted runs.
function determinismCheck() {
  const a = runAttempt('skilled', 'knight', 'delver', 1);
  const b = runAttempt('skilled', 'knight', 'delver', 1);
  const sig = (r) => [r.outcome, r.floorsReached, r.turns, r.kills, r.damageDealt, r.damageTaken, r.goldEarned].join('|');
  const same = sig(a) === sig(b);
  check('WS-3 determinism spot-check: skilled/knight/delver/seed 1 reproduces exactly',
    same, 'run1=' + sig(a) + ' run2=' + sig(b));
}

// ---------- main ----------
function main() {
  if (process.env.WS3_DEBUG_RUN) { debugAttempt(); return; }
  const arg = (process.argv[2] || 'all').toLowerCase();
  const wanted = arg === 'all' ? ['novice', 'cautious', 'aggressive', 'skilled']
    : (POLICIES[arg] ? [arg] : null);
  if (!wanted) {
    console.log('Usage: node tests/harness/mc-phase8-ws3.cjs [novice|cautious|aggressive|skilled|all]');
    process.exit(2);
  }
  determinismCheck();
  const results = [];
  for (const p of wanted) results.push(runPolicy(p));

  if (wanted.length === 4) {
    // D-8.2 provisional targets vs the SKILLED policy only, per
    // difficulty, aggregated across classes for the band comparison
    // (the per-class tables above stay separate). MEASUREMENT, not a
    // verdict: no retune follows; the coordinator decides at
    // integration.
    const skilled = results.find((r) => r.policy === 'skilled');
    const TARGETS = { delver: [35, 55], wanderer: [15, 30], nightmare: [5, 15] };
    console.log('\n=== D-8.2 PROVISIONAL TARGETS vs SKILLED POLICY (MEASUREMENT ONLY) ===');
    console.log('TRUNCATED CAP 600 (MC-079): this comparison rests on a truncating cap and SUPERSEDED provisional targets (35-55/15-30/5-15) — it is a frozen historical measurement, NOT a current D-8.2 band claim. Current bands (10-25/3-10/0-5%) are adjudicated by adaptive-cap sweeps only.');
    console.log('Bands are per difficulty, skilled policy, all 4 classes pooled (4 x 42 = 168 runs per band).');
    console.log('Per-class tables above stay separate; this pooling exists ONLY for the D-8.2 band comparison.');
    for (const diff of DIFFS) {
      const cells = skilled.cells.filter((c) => c.diff === diff);
      const wins = cells.reduce((a, c) => a + c.wins, 0);
      const n = cells.reduce((a, c) => a + c.runs.length, 0);
      const pct = wins / n * 100;
      const band = TARGETS[diff];
      const where = pct < band[0] ? 'BELOW band' : pct > band[1] ? 'ABOVE band' : 'WITHIN band';
      console.log(diff.padEnd(10) + ' skilled ' + wins + '/' + n + ' = ' + pct.toFixed(1) + '%  | target ' + band[0] + '-' + band[1] + '%  | ' + where + ' (measurement only — no verdict, no retune)');
    }
    // Combined results file (all four policies, per-attempt records).
    const combined = {
      meta: { workstream: 'WS-3', gameVersion: GAME_VERSION, baseCommit: BASE_COMMIT, branch: 'mc-phase8',
        modules: MODULE_COUNT, policies: ['novice', 'cautious', 'aggressive', 'skilled'],
        classes: CLASSES, difficulties: DIFFS, seeds: SEEDS, turnCap: TURN_CAP,
        stallWindowTurns: STALL_WINDOW, driver: 'vm harness (load-game.cjs + stub DOM)',
        generatedAt: new Date().toISOString(),
        note: 'Seeded-bot measurements only. 2,016 runs. Never merge across policies, classes, or difficulties. TRUNCATED CAP 600 (MC-079): winRate is a floor metric, not a D-8.2 band claim.' },
      policies: {},
      totals: {},
    };
    for (const r of results) {
      combined.policies[r.policy] = {
        cells: r.cells.map((c) => ({
          class: c.cls, difficulty: c.diff, attempts: 42, wins: c.wins,
          winRate: c.wins / 42, dead: c.dead, stalled: c.stalled,
          meanFloors: c.meanFloors, meanTurns: c.meanTurns, meanTiles: c.meanTiles,
          meanDamageDealt: c.meanDamageDealt, meanDamageTaken: c.meanDamageTaken,
          meanPotionsUsed: c.meanPotionsUsed, meanGoldEarned: c.meanGoldEarned,
          meanGoldSpent: c.meanGoldSpent, meanKills: c.meanKills,
          meanBossesSlain: c.meanBossesSlain, stallEvents: c.stallEvents, deathCauses: c.causes,
        })),
        totals: r.totals,
      };
      combined.totals[r.policy] = r.totals;
    }
    combined.attempts = results.reduce((a, r) => a.concat(r.attempts), []);
    const combinedPath = path.join(RESULTS_DIR, 'mc-phase8-ws3-results.json');
    fs.writeFileSync(combinedPath, JSON.stringify(combined, null, 1));
    console.log('Wrote ' + combinedPath + ' (' + combined.attempts.length + ' per-attempt records)');
    console.log('\n=== WS-3 SUMMARY (all policies, seeded-bot measurements only) ===');
    for (const r of results) {
      console.log(r.policy.padEnd(11) + ' ' + r.totals.wins + ' wins, ' + r.totals.dead + ' dead, ' + r.totals.stalled + ' stalled / 504'
        + ' | mean floors ' + r.totals.meanFloors.toFixed(2) + ' | stall events ' + r.totals.stallEvents);
    }
    console.log('Total runs: ' + combined.attempts.length + ' (2,016 required: 2,000 + 16 for the balanced 42-seed design).');
    console.log('No retuning follows from these tables. No test types merged.');
  }

  console.log('\nmc-phase8-ws3: ' + passes + ' PASS, ' + failures.length + ' FAIL');
  if (failures.length) {
    console.log('FAILURES:\n- ' + failures.join('\n- '));
    process.exit(1);
  }
}

if (require.main === module) main();
if (typeof module !== 'undefined' && module.exports) {
  // Reuse seam for verification workstreams (WS-6): replay a single
  // seeded attempt without running the sweep. main() still runs when
  // the file is executed directly (above).
  module.exports = { runAttempt, runPolicy, POLICIES, CLASSES, DIFFS, SEEDS, TURN_CAP };
}
