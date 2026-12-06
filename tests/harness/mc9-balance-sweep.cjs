'use strict';
// THE MOSSY CRYPT — MC9 Wave 2 balance promotion-validation sweep.
//
// Promotion validation of the Wave 1 integrated candidate on FRESH
// held-out seeds 101-200 (100 seeds x 4 classes x 3 difficulties =
// 1200 runs), bot v1.2 (stepSkilledV12, BOT_VERSION_V12 MC9-1.2) ONLY.
// v1.2 is v1.1 with exactly one change: the merchant-seek BFS excludes
// the stairs tile (Addendum Group C fix — v1.1 stepped onto the stairs
// and descended without shopping). NEVER compare v1.2 numbers against
// v1.1 numbers without a paired re-baseline. Cap: bounded-adaptive —
// base 1200, continue only while progressing (progress signature changed
// within the last 100 turns), +500-turn steps to a 3000 hard ceiling;
// terminate as `stalled` (bot-stalled, never dead, never discarded) after
// 300 consecutive turns with no progress-signature change. Stall detector
// fires every 100 idle turns (Group A = 0 firings = progressing;
// Group B = >=1 firing = looping).
//
// MODE=validate runs the promotion validation (default). MODE=baseline /
// MODE=retune are kept for paired re-baselines on this driver only.
// Same seeds, same policy, same cap — paired comparison only.
//
// Records economy fields in every run (goldEarned/Spent, merchantBuys,
// merchantAdjTurns, potionsUsed, kills, relics) + per-floor telemetry for
// floors 1-4 + floor-entry snapshots + the F6 death share (f6deaths /
// f6share, overall and per difficulty) for the F6-concentration check.
//
// GAME_COMMIT is resolved at runtime (git rev-parse HEAD, fallback
// --candidate=<40-hex-sha>); the driver refuses to run if neither
// yields a commit — a sweep JSON without true provenance is the MC-088
// defect. No hardcoded commit lives in this driver.
//
// Headless harness only; nothing here is Windows or human evidence.
// Usage:
//   MODE=validate node tests/harness/mc9-balance-sweep.cjs
//   SEEDS=101-104 MODE=validate node tests/harness/mc9-balance-sweep.cjs
// Output: verify/mc9-balance/sweep-<mode>[-seeds].json + summary on stdout.
// Exit codes (MC-083): 0 = execution valid AND all D-8.2 bands pass;
// 1 = execution problem (exception / invalid transition); 2 = execution
// valid but a D-8.2 band failed. The measurement JSON is written in all cases.
const fs = require('fs');
const path = require('path');
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs'); // MC-079/082/083: canonical entry + D-8.2 band gate

const ROOT = path.join(__dirname, '..', '..');
const MODE = process.env.MODE || 'validate';
if (MODE !== 'baseline' && MODE !== 'retune' && MODE !== 'validate') { console.error('MODE must be baseline|retune|validate'); process.exit(2); }
const SEED_SPEC = process.env.SEEDS || '101-200';
const [sLo, sHi] = SEED_SPEC.split('-').map(Number);
const SEEDS = [];
for (let s = sLo; s <= sHi; s++) SEEDS.push(s);
const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
const DIFFS = ['delver', 'wanderer', 'nightmare'];
const BASE_CAP = 1200;
const HARD_CEILING = 3000;
const NO_PROGRESS_CUT = 300; // terminate as bot-stalled after 300 idle turns
const STALL_WINDOW = 100;    // detector firing interval
const ITER_CAP = 10000;
// MC9-BALANCE (Wave 2): GAME_COMMIT is resolved at runtime, never
// hardcoded. Precedence: `git rev-parse HEAD` in the repo root, then an
// explicit --candidate=<40-hex-sha> flag. If neither yields a commit the
// driver refuses to run — a sweep JSON without true provenance is the
// MC-088 defect, and this driver exists to produce the promotion record.
function resolveGameCommit() {
  try {
    const out = require('child_process').execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^[0-9a-f]{40}$/.test(out)) return { commit: out, source: 'git' };
  } catch (e) { /* not a git checkout — fall through to --candidate */ }
  const flag = process.argv.find((a) => a.indexOf('--candidate=') === 0);
  if (flag) {
    const v = flag.slice('--candidate='.length);
    if (/^[0-9a-f]{40}$/.test(v)) return { commit: v, source: 'candidate-flag' };
    console.error('--candidate value is not a 40-hex commit SHA: ' + v);
  }
  console.error('FATAL: cannot determine the game commit (no git HEAD and no --candidate=<sha>). Refusing to run: a sweep without true provenance is the MC-088 defect.');
  process.exit(2);
}
const _gc = resolveGameCommit();
const GAME_COMMIT = _gc.commit;
const GAME_COMMIT_SOURCE = _gc.source;

function floorNeighbours(G, x, y) {
  let n = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (G.isFloor(x + dx, y + dy)) n++;
  return n;
}
function adjCount(G) {
  let n = 0;
  for (const e of G.enemies) if (G.dist(e.x, e.y, G.player.x, G.player.y) === 1) n++;
  return n;
}
function snapshot(G) {
  const types = {};
  let elites = 0;
  for (const e of G.enemies) { types[e.type] = (types[e.type] || 0) + 1; if (e.elite) elites++; }
  return {
    hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions,
    weaponIdx: G.player.weaponIdx, weaponAtk: (G.WEAPONS[G.player.weaponIdx] || {}).atk,
    gold: G.gold, enemies: G.enemies.length, types, elites,
    potionsOnFloor: G.items.filter((i) => i.kind === 'potion').length,
    merchant: !!G.merchant,
    merchantXY: G.merchant ? { x: G.merchant.x, y: G.merchant.y } : null,
    stairsXY: G.stairs ? { x: G.stairs.x, y: G.stairs.y } : null,
    damageTaken: (G.runStats && G.runStats.damageTaken) || 0,
    kills: G.kills,
  };
}

function runAttempt(cls, diff, seed) {
  const G = boot(script);
  // MC-082: canonical seeded-run entry point (the live game starts a
  // seeded run through resetRun(cls, seed)). Identical floor-1 state to
  // the legacy resetRun(cls) + RNG.setSeed(seed) + genFloor() pattern
  // when no boon is selected (proven in mc9-measure-tests.cjs T1), and
  // the only correct entry when one is (T2).
  measure.startSeededRun(G, cls, diff, seed);
  const ctx = { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
  const perFloor = {};
  const entries = {};
  function ensureFloor(f) {
    if (!perFloor[f]) perFloor[f] = {
      floor: f, turns: 0, combatTurns: 0, sumAdj: 0, turnsAdj2plus: 0,
      damage: 0, turnsWithDamage: 0, maxAdj: 0, minMerchantDist: null, entry: null,
    };
    return perFloor[f];
  }
  entries[1] = snapshot(G);
  ensureFloor(1).entry = entries[1];
  let lastSig = bot.progressSig(G);
  let lastSigChangeTurn = 0;
  let nextStallMark = STALL_WINDOW;
  let iters = 0, iterationBoundHit = false;
  let ceilingHit = false;
  let noProgressCut = false;
  const stalledStates = [];
  const invalidTransitions = [];
  let merchantAdjTurns = 0;
  let telegraphExposures = 0;
  let shrineUses = 0;
  const consUsed = { bomb: 0, bandage: 0, smoke: 0 };
  const consPicked = { bomb: 0, bandage: 0, smoke: 0 };
  let prevShrines = new Map();
  function shrineKey(s) { return s.x + ',' + s.y + ':' + s.shrineId; }
  function snapshotShrines() {
    const m = new Map();
    (G.shrines || []).forEach((s) => m.set(shrineKey(s), !!s.spent));
    return m;
  }
  prevShrines = snapshotShrines();
  function checkInvariants() {
    const problems = [];
    if (['playing', 'dead', 'won'].indexOf(G.gameState) === -1) problems.push('gameState=' + G.gameState);
    if (!(G.floorNum >= 1 && G.floorNum <= 25)) problems.push('floorNum=' + G.floorNum);
    if (G.turnCount > HARD_CEILING) problems.push('turnCount=' + G.turnCount);
    if (!(G.player.hp >= 0 && G.player.hp <= G.player.maxhp)) problems.push('hp=' + G.player.hp + '/' + G.player.maxhp);
    if (G.gold < 0) problems.push('gold=' + G.gold);
    if (!G.isFloor(G.player.x, G.player.y)) problems.push('player off-floor at ' + G.player.x + ',' + G.player.y);
    return problems;
  }
  while (G.gameState === 'playing' && G.turnCount < HARD_CEILING && iters < ITER_CAP) {
    iters++;
    const bad = checkInvariants();
    if (bad.length) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: bad.join('; ') });
    const fBefore = G.floorNum;
    const pf = ensureFloor(fBefore);
    const adjBefore = adjCount(G);
    const dmgBefore = (G.runStats && G.runStats.damageTaken) || 0;
    if (G.merchant) {
      const md = G.dist(G.player.x, G.player.y, G.merchant.x, G.merchant.y);
      if (md === 1) merchantAdjTurns++;
      if (pf.minMerchantDist === null || md < pf.minMerchantDist) pf.minMerchantDist = md;
    }
    if (bot.telegraphedBossInRange(G)) telegraphExposures++;
    const consBefore = { bomb: G.player.consumables.bomb | 0, bandage: G.player.consumables.bandage | 0, smoke: G.player.consumables.smoke | 0 };
    bot.stepSkilledV12(G, ctx);
    ['bomb', 'bandage', 'smoke'].forEach((k) => {
      const d = (G.player.consumables[k] | 0) - consBefore[k];
      if (d < 0) consUsed[k] += -d;
      if (d > 0) consPicked[k] += d;
    });
    const nowShrines = snapshotShrines();
    nowShrines.forEach((spent, k) => { if (spent && !prevShrines.get(k)) shrineUses++; });
    prevShrines = nowShrines;
    const dmgAfter = (G.runStats && G.runStats.damageTaken) || 0;
    const dDmg = dmgAfter - dmgBefore;
    pf.turns++;
    if (adjBefore > 0) {
      pf.combatTurns++;
      pf.sumAdj += adjBefore;
      if (adjBefore >= 2) pf.turnsAdj2plus++;
      if (adjBefore > pf.maxAdj) pf.maxAdj = adjBefore;
    }
    if (dDmg > 0) { pf.damage += dDmg; pf.turnsWithDamage++; }
    if (G.gameState !== 'playing') break;
    if (G.floorNum !== fBefore) {
      entries[G.floorNum] = snapshot(G);
      ensureFloor(G.floorNum).entry = entries[G.floorNum];
    }
    const sig = bot.progressSig(G);
    if (sig !== lastSig) {
      lastSig = sig;
      lastSigChangeTurn = G.turnCount;
      // RELATIVE mark: next firing is STALL_WINDOW idle turns from now.
      // (Bug in the first baseline run: this was set to the ABSOLUTE
      // turn lastSigChangeTurn+STALL_WINDOW and compared against the
      // relative idle count, so no event ever fired after the first
      // progress. Fixed here; baseline JSON patched, see report §1.)
      nextStallMark = STALL_WINDOW;
    } else {
      const idle = G.turnCount - lastSigChangeTurn;
      if (idle >= nextStallMark) {
        stalledStates.push({ turn: G.turnCount, floor: G.floorNum, x: G.player.x, y: G.player.y });
        nextStallMark += STALL_WINDOW;
      }
      if (idle >= NO_PROGRESS_CUT) { noProgressCut = true; break; }
    }
  }
  if (G.gameState === 'playing' && iters >= ITER_CAP) iterationBoundHit = true;
  if (G.gameState === 'playing' && G.turnCount >= HARD_CEILING) ceilingHit = true;
  const outcome = G.gameState === 'won' ? 'won' : (G.gameState === 'dead' ? 'dead' : 'stalled');
  const rs = G.runStats || {};
  if (outcome === 'won' && G.floorNum !== 25) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'won on floor ' + G.floorNum + ' (expected 25)' });
  if (outcome === 'dead' && G.player.hp !== 0) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'dead with hp=' + G.player.hp + ' (expected 0)' });
  if (outcome === 'stalled' && G.turnCount < BASE_CAP && !iterationBoundHit && !noProgressCut) invalidTransitions.push({ turn: G.turnCount, floor: G.floorNum, detail: 'stalled with turnCount ' + G.turnCount + ' < base cap ' + BASE_CAP });
  const weapon = (G.WEAPONS && G.WEAPONS[G.player.weaponIdx]) || {};
  const dc = outcome === 'dead' ? bot.deathCause(G) : { cause: null, blow: null };
  return {
    seed, difficulty: diff, class: cls, policy: 'v1.2',
    botVersion: bot.BOT_VERSION_V12, gameCommit: GAME_COMMIT, mode: MODE,
    baseCap: BASE_CAP, hardCeiling: HARD_CEILING, noProgressCutTurns: NO_PROGRESS_CUT,
    outcome, outcomeDetail: outcome === 'stalled' ? (noProgressCut ? 'bot-stalled' : (ceilingHit ? 'ceiling-censored' : 'iter-bound')) : outcome,
    floorsReached: (rs.floorsReached && rs.floorsReached >= G.floorNum) ? rs.floorsReached : G.floorNum,
    floorAtEnd: G.floorNum, turns: G.turnCount, iterations: iters, iterationBoundHit,
    ceilingHit, noProgressCut,
    deathCause: dc.cause, kills: G.kills, bossesSlain: rs.bossesSlain || 0,
    weaponFinal: weapon.name || null, weaponAtk: (typeof weapon.atk === 'number') ? weapon.atk : null,
    relicsFinal: (G.player.relics || []).length,
    consumablesFinal: G.player.consumables ? { bomb: G.player.consumables.bomb | 0, bandage: G.player.consumables.bandage | 0, smoke: G.player.consumables.smoke | 0 } : null,
    potionsLeft: G.player.potions, hpAtEnd: G.player.hp,
    goldEarned: rs.goldEarned || 0, goldSpent: rs.goldSpent || 0, goldFinal: G.gold,
    merchantBuys: rs.merchantBuys || 0, merchantAdjTurns,
    potionsUsed: rs.potionsDrunk || 0,
    consumablesUsed: consUsed, consumablesPicked: consPicked,
    shrineUses, telegraphExposures,
    damageDealt: rs.damageDealt || 0, damageTaken: rs.damageTaken || 0,
    stalledStates, invalidTransitions,
    perFloor, entries,
  };
}

function summarize(runs) {
  const n = runs.length || 1;
  const mean = (f) => runs.reduce((a, r) => a + (f(r) || 0), 0) / n;
  const wins = runs.filter((r) => r.outcome === 'won');
  const dead = runs.filter((r) => r.outcome === 'dead');
  const stalled = runs.filter((r) => r.outcome === 'stalled');
  const completed = wins.length + dead.length;
  const deathFloorDist = {};
  for (const d of dead) deathFloorDist[d.floorsReached] = (deathFloorDist[d.floorsReached] || 0) + 1;
  const causeDist = {};
  for (const d of dead) causeDist[d.deathCause] = (causeDist[d.deathCause] || 0) + 1;
  const f3 = dead.filter((d) => d.floorsReached === 3).length;
  const f4 = dead.filter((d) => d.floorsReached === 4).length;
  const f6 = dead.filter((d) => d.floorsReached === 6).length; // MC9-BALANCE: F6-concentration check
  const byDiff = {};
  for (const diff of DIFFS) {
    const sub = runs.filter((r) => r.difficulty === diff);
    const dw = sub.filter((r) => r.outcome === 'won').length;
    const dd = sub.filter((r) => r.outcome === 'dead');
    const ds = sub.filter((r) => r.outcome === 'stalled');
    byDiff[diff] = {
      runs: sub.length, wins: dw, deaths: dd.length, stalled: ds.length,
      allAttemptWinRate: +(dw / sub.length).toFixed(4),
      completedRunWinRate: (dw + dd.length) ? +(dw / (dw + dd.length)).toFixed(4) : null,
      meanFloors: +(sub.reduce((a, r) => a + r.floorsReached, 0) / sub.length).toFixed(2),
      f3deaths: dd.filter((d) => d.floorsReached === 3).length,
      f3share: dd.length ? +(dd.filter((d) => d.floorsReached === 3).length / dd.length).toFixed(4) : 0,
      f4deaths: dd.filter((d) => d.floorsReached === 4).length,
      f4share: dd.length ? +(dd.filter((d) => d.floorsReached === 4).length / dd.length).toFixed(4) : 0,
      f6deaths: dd.filter((d) => d.floorsReached === 6).length,
      f6share: dd.length ? +(dd.filter((d) => d.floorsReached === 6).length / dd.length).toFixed(4) : 0,
      stalledProgressing: ds.filter((r) => r.stalledStates.length === 0).length,
      stalledLooping: ds.filter((r) => r.stalledStates.length > 0).length,
      stallEvents: ds.reduce((a, r) => a + r.stalledStates.length, 0),
      meanGoldEarned: +(sub.reduce((a, r) => a + r.goldEarned, 0) / sub.length).toFixed(1),
      meanGoldSpent: +(sub.reduce((a, r) => a + r.goldSpent, 0) / sub.length).toFixed(1),
      zeroSpendRuns: sub.filter((r) => r.goldSpent === 0).length,
      meanMerchantBuys: +(sub.reduce((a, r) => a + r.merchantBuys, 0) / sub.length).toFixed(2),
      meanPotionsUsed: +(sub.reduce((a, r) => a + r.potionsUsed, 0) / sub.length).toFixed(2),
      meanKills: +(sub.reduce((a, r) => a + r.kills, 0) / sub.length).toFixed(1),
      meanRelics: +(sub.reduce((a, r) => a + r.relicsFinal, 0) / sub.length).toFixed(2),
    };
  }
  const byClass = {};
  for (const cls of CLASSES) {
    const sub = runs.filter((r) => r.class === cls);
    const dd = sub.filter((r) => r.outcome === 'dead');
    byClass[cls] = {
      runs: sub.length, wins: sub.filter((r) => r.outcome === 'won').length,
      deaths: dd.length, stalled: sub.filter((r) => r.outcome === 'stalled').length,
      meanFloors: +(sub.reduce((a, r) => a + r.floorsReached, 0) / sub.length).toFixed(2),
      f3deaths: dd.filter((d) => d.floorsReached === 3).length,
      f3share: dd.length ? +(dd.filter((d) => d.floorsReached === 3).length / dd.length).toFixed(4) : 0,
    };
  }
  // Floor telemetry (floors 1-4) + entry snapshots.
  const floorAgg = {};
  for (let f = 1; f <= 4; f++) {
    const rows = runs.map((r) => r.perFloor[f]).filter(Boolean);
    const nn = rows.length;
    const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
    floorAgg[f] = nn ? {
      runsReaching: nn,
      meanTurns: +(sum('turns') / nn).toFixed(1),
      meanCombatTurns: +(sum('combatTurns') / nn).toFixed(1),
      meanAdjInCombat: +(sum('sumAdj') / Math.max(1, sum('combatTurns'))).toFixed(2),
      shareCombatTurnsAdj2plus: +(sum('turnsAdj2plus') / Math.max(1, sum('combatTurns'))).toFixed(3),
      meanDamagePerCombatTurn: +(sum('damage') / Math.max(1, sum('combatTurns'))).toFixed(2),
      meanDamagePerTurn: +(sum('damage') / Math.max(1, sum('turns'))).toFixed(2),
      shareTurnsWithDamage: +(sum('turnsWithDamage') / Math.max(1, sum('turns'))).toFixed(3),
      maxAdjSeen: Math.max(...rows.map((r) => r.maxAdj || 0)),
    } : null;
  }
  const entryAgg = {};
  for (let f = 2; f <= 4; f++) {
    const rows = runs.map((r) => r.entries[f]).filter(Boolean);
    const nn = rows.length;
    if (!nn) { entryAgg[f] = null; continue; }
    const m = (k) => +(rows.reduce((a, r) => a + (r[k] || 0), 0) / nn).toFixed(2);
    entryAgg[f] = {
      n: nn, meanHp: m('hp'), meanPotions: m('potions'), meanGold: m('gold'),
      meanEnemies: m('enemies'), meanElites: m('elites'),
      shareHpBelowHalf: +(rows.filter((r) => r.hp < r.maxhp / 2).length / nn).toFixed(3),
      shareZeroPotions: +(rows.filter((r) => r.potions === 0).length / nn).toFixed(3),
      shareTier2plus: +(rows.filter((r) => r.weaponIdx >= 4).length / nn).toFixed(3),
      merchantPresent: rows.filter((r) => r.merchant).length,
    };
  }
  // P3 validation: F3 merchant adjacency (bot ever within 1 tile on F3)
  // and F3-entry tier-2 share; merchant-adjacent-to-stairs rate at gen.
  const f3rows = runs.map((r) => r.perFloor[3]).filter(Boolean);
  const f3adj = f3rows.filter((r) => r.minMerchantDist !== null && r.minMerchantDist <= 1).length;
  const f3entries = runs.map((r) => r.entries[3]).filter(Boolean);
  let merchantNearStairs = 0, merchantStairsTotal = 0;
  for (const e of f3entries) {
    if (e.merchant && e.merchantXY && e.stairsXY) {
      merchantStairsTotal++;
      const d = Math.abs(e.merchantXY.x - e.stairsXY.x) + Math.abs(e.merchantXY.y - e.stairsXY.y);
      if (d <= 2) merchantNearStairs++;
    }
  }
  return {
    mode: MODE, seeds: SEED_SPEC, runs: runs.length,
    wins: wins.length, deaths: dead.length, stalled: stalled.length,
    allAttemptWinRate: +(wins.length / runs.length).toFixed(4),
    completedRunWinRate: completed ? +(wins.length / completed).toFixed(4) : null,
    winTurns: wins.map((r) => r.turns),
    stalledProgressing: stalled.filter((r) => r.stalledStates.length === 0).length,
    stalledLooping: stalled.filter((r) => r.stalledStates.length > 0).length,
    stallEvents: runs.reduce((a, r) => a + r.stalledStates.length, 0),
    stalledCeilingHit: stalled.filter((r) => r.ceilingHit).length,
    stalledNoProgressCut: stalled.filter((r) => r.noProgressCut).length,
    meanFloors: +mean((r) => r.floorsReached).toFixed(2),
    meanTurns: +mean((r) => r.turns).toFixed(1),
    f3deaths: f3, f3share: dead.length ? +(f3 / dead.length).toFixed(4) : 0,
    f4deaths: f4, f4share: dead.length ? +(f4 / dead.length).toFixed(4) : 0,
    f6deaths: f6, f6share: dead.length ? +(f6 / dead.length).toFixed(4) : 0,
    deathFloorDist, causeDist,
    byDiff, byClass, floorAgg, entryAgg,
    merchantAdjacencyF3: f3rows.length ? { runsReachingF3: f3rows.length, adjacent: f3adj, rate: +(f3adj / f3rows.length).toFixed(3) } : null,
    merchantNearStairsF3: merchantStairsTotal ? { n: merchantStairsTotal, within2: merchantNearStairs, rate: +(merchantNearStairs / merchantStairsTotal).toFixed(3) } : null,
    f3EntryTier2Share: f3entries.length ? +(f3entries.filter((e) => e.weaponIdx >= 4).length / f3entries.length).toFixed(3) : null,
  };
}

const t0 = Date.now();
const results = [];
let exceptions = 0, invalidRuns = 0;
for (const cls of CLASSES) for (const diff of DIFFS) for (const seed of SEEDS) {
  try {
    const rec = runAttempt(cls, diff, seed);
    if (rec.invalidTransitions.length) invalidRuns++;
    results.push(rec);
    if ((results.length % 42) === 0) console.log('  ... ' + results.length + ' runs, ' + ((Date.now() - t0) / 1000).toFixed(0) + 's elapsed');
  } catch (e) {
    exceptions++; invalidRuns++;
    console.log('EXCEPTION ' + cls + '/' + diff + '/seed' + seed + ': ' + (e && e.message ? e.message : e));
    results.push({ seed, difficulty: diff, class: cls, policy: 'v1.2', botVersion: bot.BOT_VERSION_V12, gameCommit: GAME_COMMIT, mode: MODE, outcome: 'ERROR', outcomeDetail: 'exception', floorsReached: 0, floorAtEnd: 0, turns: 0, deathCause: null, invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }], stalledStates: [], perFloor: {}, entries: {} });
  }
}
const wall = ((Date.now() - t0) / 1000).toFixed(1);
const summary = summarize(results);
summary.wallSec = +wall;
summary.exceptions = exceptions;
summary.invalidRuns = invalidRuns;
summary.botVersion = bot.BOT_VERSION_V12;
summary.gameCommit = GAME_COMMIT;
summary.gameCommitSource = GAME_COMMIT_SOURCE; // MC9-BALANCE: 'git' | 'candidate-flag'
summary.capKind = 'adaptive-bounded'; // MC-079: validated bounded-adaptive cap
summary.baseCap = BASE_CAP;
summary.hardCeiling = HARD_CEILING;
summary.noProgressCutTurns = NO_PROGRESS_CUT;
summary.stallWindow = STALL_WINDOW;
summary.iterCap = ITER_CAP;
// MC-083: mandatory balance acceptance — execution validity and band
// acceptance are separate concerns with distinct exit codes: 0 = ran
// clean AND all D-8.2 bands pass; 1 = execution problem (exception /
// invalid transition); 2 = ran clean but a band failed. The full
// measurement JSON is still written in all three cases.
const bandCheck = measure.checkBands(results);
for (const line of measure.formatBandLines(bandCheck)) console.log(line);
summary.bandVerdict = { pass: bandCheck.pass, failures: bandCheck.failures };
console.log(JSON.stringify(summary, null, 1));
const outDir = path.join(ROOT, 'verify', 'mc9-balance');
fs.mkdirSync(outDir, { recursive: true });
const tag = SEED_SPEC === '101-200' ? MODE : MODE + '-seeds' + SEED_SPEC;
fs.writeFileSync(path.join(outDir, 'sweep-' + tag + '.json'), JSON.stringify({ driver: 'mc9-step1-sweep.cjs', summary, results }, null, 1));
console.log('wall ' + wall + 's | runs ' + results.length + ' exceptions ' + exceptions + ' invalidRuns ' + invalidRuns + ' -> verify/mc9-balance/sweep-' + tag + '.json');
process.exit(measure.bandExitCode({ executionOk: !(exceptions || invalidRuns), bandPass: bandCheck.pass }));
