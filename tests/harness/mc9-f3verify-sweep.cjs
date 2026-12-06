'use strict';
// THE MOSSY CRYPT — MC9 Addendum Group C sweep (MC-068 / MC-081).
//
// Paired diagnostic sweeps on the KEEP base ws-mc9-sovereign @ 1df2976
// (P1+P2+P3 retune + telegraph fix + Sovereign HP 180). Bot v1.1
// (stepSkilledV11, BOT_VERSION MC9-1.1) ONLY, bounded-adaptive cap:
// base 1200, continue only while progressing, +500-turn steps to a 3000
// hard ceiling; terminate as `stalled` (bot-stalled, never dead, never
// discarded) after 300 consecutive turns with no progress-signature
// change. Stall detector fires every 100 idle turns.
//
// ARM=base runs the game as-is (revalidation baseline).
// ARM=noelite de-elites every elite on floors 3 AND 4 at floor entry
// (harness-side sandbox mutation after genFloor, same transform as the
// Stage 1 noelite arm: elite=false, maxhp halved, hp capped, atk -2,
// name de-prefixed; consumes no RNG). Same seeds, same policy, same cap
// — paired comparison only. NEVER compare against v1.0 numbers.
//
// Records economy fields in every run + per-floor telemetry for floors
// 1-6 + floor-entry snapshots (HP, potions, weaponIdx, gold, enemies,
// elites incl. per-elite HP/atk, merchant present) + merchant buys by
// floor + elites adjacent at death.
//
// Headless harness only; nothing here is Windows or human evidence.
// Usage:
//   ARM=base SEEDS=13-24 node tests/harness/mc9-f3verify-sweep.cjs
//   ARM=noelite SEEDS=13-24 node tests/harness/mc9-f3verify-sweep.cjs
// Output: verify/mc9-f3verify/sweep-<arm>-seeds<spec>.json + summary.
const fs = require('fs');
const path = require('path');
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');

const ROOT = path.join(__dirname, '..', '..');
const ARM = process.env.ARM || 'base';
if (ARM !== 'base' && ARM !== 'noelite') { console.error('ARM must be base|noelite'); process.exit(2); }
const SEED_SPEC = process.env.SEEDS || '13-24';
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
// MC9-BALANCE (Wave 2): GAME_COMMIT is resolved at runtime, never taken
// from the hardcoded value alone. Precedence: `git rev-parse HEAD` in the
// repo root, then an explicit --candidate=<40-hex-sha> flag, then the
// GAME_COMMIT env var, then the hardcoded fallback below (kept only so
// archive copies without git still run — it warns loudly, and the summary
// records gameCommitSource so a stale stamp is visible, not silent).
function resolveGameCommit(fallback) {
  try {
    const out = require('child_process').execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^[0-9a-f]{40}$/.test(out)) return { commit: out, source: 'git' };
  } catch (e) { /* not a git checkout — fall through */ }
  const flag = process.argv.find((a) => a.indexOf('--candidate=') === 0);
  if (flag) {
    const v = flag.slice('--candidate='.length);
    if (/^[0-9a-f]{40}$/.test(v)) return { commit: v, source: 'candidate-flag' };
    console.error('WARNING: --candidate value is not a 40-hex commit SHA: ' + v);
  }
  if (process.env.GAME_COMMIT && /^[0-9a-f]{40}$/.test(process.env.GAME_COMMIT)) return { commit: process.env.GAME_COMMIT, source: 'env' };
  console.error('WARNING: no git HEAD, no --candidate flag, no GAME_COMMIT env — falling back to hardcoded commit ' + fallback + ', which may be STALE. Verify provenance before citing this sweep.');
  return { commit: fallback, source: 'hardcoded-fallback' };
}
const _gc = resolveGameCommit('1df29760361adf09b6fb3c7e082760d4aed32a16');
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
  const eliteStats = [];
  for (const e of G.enemies) {
    types[e.type] = (types[e.type] || 0) + 1;
    if (e.elite) { elites++; eliteStats.push({ type: e.type, hp: e.hp, maxhp: e.maxhp, atk: e.atk }); }
  }
  return {
    hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions,
    weaponIdx: G.player.weaponIdx, weaponAtk: (G.WEAPONS[G.player.weaponIdx] || {}).atk,
    gold: G.gold, enemies: G.enemies.length, types, elites, eliteStats,
    merchantBuys: (G.runStats && G.runStats.merchantBuys) || 0,
    potionsOnFloor: G.items.filter((i) => i.kind === 'potion').length,
    merchant: !!G.merchant,
    merchantXY: G.merchant ? { x: G.merchant.x, y: G.merchant.y } : null,
    stairsXY: G.stairs ? { x: G.stairs.x, y: G.stairs.y } : null,
    damageTaken: (G.runStats && G.runStats.damageTaken) || 0,
    kills: G.kills,
  };
}

// ---- Harness-side intervention (MC-068 elite-strength arm) ----
// Mutates sandbox state AFTER genFloor; never touches game files.
// Same transform as the Stage 1 noelite arm (mc9-f3-runs.cjs), extended
// to floors 3 AND 4 (the retune treats F3/F4 as one wall). Consumes no
// RNG, so paired trajectories stay aligned until combat diverges.
function intervene(G, floor) {
  if (ARM === 'base') return null;
  if (ARM === 'noelite' && (floor === 3 || floor === 4)) {
    let n = 0;
    for (const e of G.enemies) if (e.elite) {
      e.elite = false; e.maxhp = Math.max(1, Math.round(e.maxhp / 2)); e.hp = Math.min(e.hp, e.maxhp);
      e.atk = Math.max(1, e.atk - 2); e.name = e.name.replace(/^Elite /, ''); n++;
    }
    return { arm: ARM, floor, deElited: n };
  }
  return null;
}

function runAttempt(cls, diff, seed) {
  const G = boot(script);
  G.setDifficulty(diff);
  G.resetRun(cls);
  G.RNG.setSeed(seed);
  G.genFloor();
  const ctx = { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
  const perFloor = {};
  const entries = {};
  const interventions = [];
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
    bot.stepSkilledV11(G, ctx);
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
      // Entered a new floor: snapshot BEFORE intervention, then intervene.
      entries[G.floorNum] = snapshot(G);
      ensureFloor(G.floorNum).entry = entries[G.floorNum];
      const iv = intervene(G, G.floorNum);
      if (iv) interventions.push(iv);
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
  // Elites on the floor / adjacent at death (MC-068 elite-strength readout).
  const elitesAtEnd = G.enemies.filter((e) => e.elite);
  const elitesAdjAtDeath = outcome === 'dead'
    ? elitesAtEnd.filter((e) => G.dist(e.x, e.y, G.player.x, G.player.y) === 1).map((e) => ({ type: e.type, hp: e.hp, maxhp: e.maxhp, atk: e.atk }))
    : [];
  // Merchant buys per floor, from the entry-snapshot merchantBuys series.
  const finalBuys = rs.merchantBuys || 0;
  const buysByFloor = {};
  const entryFloors = Object.keys(entries).map(Number).sort((a, b) => a - b);
  for (let i = 0; i < entryFloors.length; i++) {
    const f = entryFloors[i];
    const next = (i + 1 < entryFloors.length) ? entries[entryFloors[i + 1]].merchantBuys : finalBuys;
    buysByFloor[f] = next - (entries[f].merchantBuys || 0);
  }
  return {
    seed, difficulty: diff, class: cls, policy: 'v1.1',
    botVersion: bot.BOT_VERSION, gameCommit: GAME_COMMIT, arm: ARM,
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
    stalledStates, invalidTransitions, interventions,
    elitesAtEnd: elitesAtEnd.length,
    elitesAdjAtDeath, buysByFloor,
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
  const f5 = dead.filter((d) => d.floorsReached === 5).length;
  const f6 = dead.filter((d) => d.floorsReached === 6).length;
  const f3f4 = dead.filter((d) => d.floorsReached === 3 || d.floorsReached === 4).length;
  const share = (k) => dead.length ? +(dead.filter((d) => d.floorsReached === k).length / dead.length).toFixed(4) : 0;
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
      f5deaths: dd.filter((d) => d.floorsReached === 5).length,
      f5share: dd.length ? +(dd.filter((d) => d.floorsReached === 5).length / dd.length).toFixed(4) : 0,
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
  // Floor telemetry (floors 1-6) + entry snapshots.
  const floorAgg = {};
  for (let f = 1; f <= 6; f++) {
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
  for (let f = 2; f <= 6; f++) {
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
  // Elite-entry stats (MC-068): mean elite HP/atk actually faced on
  // F3/F4 entry, from the pre-intervention entry snapshots, + elite
  // types. In the noelite arm these describe the game as generated
  // (before the harness de-elites), so arms stay comparable.
  const eliteEntryAgg = {};
  for (const f of [3, 4]) {
    const ents = runs.map((r) => r.entries[f]).filter(Boolean);
    const allElites = ents.flatMap((e) => e.eliteStats || []);
    const et = {};
    for (const e of allElites) et[e.type] = (et[e.type] || 0) + 1;
    eliteEntryAgg[f] = ents.length ? {
      n: ents.length, meanElites: +(allElites.length / ents.length).toFixed(2),
      meanEliteHp: allElites.length ? +(allElites.reduce((a, e) => a + e.hp, 0) / allElites.length).toFixed(1) : null,
      meanEliteAtk: allElites.length ? +(allElites.reduce((a, e) => a + e.atk, 0) / allElites.length).toFixed(2) : null,
      eliteTypes: et,
    } : null;
  }
  // F3/F4 deaths with an elite adjacent at death (MC-068).
  const f3Deaths = dead.filter((d) => d.floorsReached === 3);
  const f4Deaths = dead.filter((d) => d.floorsReached === 4);
  const eliteAdjDeaths = {
    f3: { deaths: f3Deaths.length, withEliteAdjacent: f3Deaths.filter((d) => (d.elitesAdjAtDeath || []).length > 0).length, elitesOnFloorMean: +(f3Deaths.reduce((a, d) => a + (d.elitesAtEnd || 0), 0) / Math.max(1, f3Deaths.length)).toFixed(2) },
    f4: { deaths: f4Deaths.length, withEliteAdjacent: f4Deaths.filter((d) => (d.elitesAdjAtDeath || []).length > 0).length, elitesOnFloorMean: +(f4Deaths.reduce((a, d) => a + (d.elitesAtEnd || 0), 0) / Math.max(1, f4Deaths.length)).toFixed(2) },
  };
  // Merchant buys by floor (MC-081): per merchant floor, runs reaching
  // it, runs that got adjacent, runs that bought, mean buys.
  const merchantByFloor = {};
  for (const mf of [3, 8, 13, 18, 23]) {
    const reaching = runs.filter((r) => r.perFloor[mf]);
    const adjacent = reaching.filter((r) => r.perFloor[mf].minMerchantDist !== null && r.perFloor[mf].minMerchantDist <= 1);
    const bought = reaching.filter((r) => (r.buysByFloor[mf] || 0) > 0);
    merchantByFloor[mf] = reaching.length ? {
      runsReaching: reaching.length,
      adjacent: adjacent.length,
      adjacencyRate: +(adjacent.length / reaching.length).toFixed(3),
      runsBuying: bought.length,
      buyRate: +(bought.length / reaching.length).toFixed(3),
      meanBuys: +(reaching.reduce((a, r) => a + (r.buysByFloor[mf] || 0), 0) / reaching.length).toFixed(2),
    } : { runsReaching: 0 };
  }
  return {
    arm: ARM, seeds: SEED_SPEC, runs: runs.length,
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
    f5deaths: f5, f5share: share(5),
    f6deaths: f6, f6share: share(6),
    f3f4deaths: f3f4, f3f4share: dead.length ? +(f3f4 / dead.length).toFixed(4) : 0,
    deathFloorDist, causeDist,
    byDiff, byClass, floorAgg, entryAgg,
    eliteEntryAgg, eliteAdjDeaths, merchantByFloor,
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
    results.push({ seed, difficulty: diff, class: cls, policy: 'v1.1', botVersion: bot.BOT_VERSION, gameCommit: GAME_COMMIT, arm: ARM, outcome: 'ERROR', outcomeDetail: 'exception', floorsReached: 0, floorAtEnd: 0, turns: 0, deathCause: null, invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }], stalledStates: [], perFloor: {}, entries: {} });
  }
}
const wall = ((Date.now() - t0) / 1000).toFixed(1);
const summary = summarize(results);
summary.wallSec = +wall;
summary.exceptions = exceptions;
summary.invalidRuns = invalidRuns;
summary.botVersion = bot.BOT_VERSION;
summary.gameCommit = GAME_COMMIT;
summary.gameCommitSource = GAME_COMMIT_SOURCE; // MC9-BALANCE: 'git' | 'candidate-flag' | 'env' | 'hardcoded-fallback'
summary.baseCap = BASE_CAP;
summary.hardCeiling = HARD_CEILING;
summary.noProgressCutTurns = NO_PROGRESS_CUT;
summary.stallWindow = STALL_WINDOW;
summary.iterCap = ITER_CAP;
console.log(JSON.stringify(summary, null, 1));
const outDir = path.join(ROOT, 'verify', 'mc9-f3verify');
fs.mkdirSync(outDir, { recursive: true });
const tag = ARM + '-seeds' + SEED_SPEC;
fs.writeFileSync(path.join(outDir, 'sweep-' + tag + '.json'), JSON.stringify({ driver: 'mc9-f3verify-sweep.cjs', summary, results }, null, 1));
console.log('wall ' + wall + 's | runs ' + results.length + ' exceptions ' + exceptions + ' invalidRuns ' + invalidRuns + ' -> verify/mc9-f3verify/sweep-' + tag + '.json');
process.exit((exceptions || invalidRuns) ? 1 : 0);
