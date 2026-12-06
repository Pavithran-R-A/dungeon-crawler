'use strict';
// THE MOSSY CRYPT — MC9 F6 / deep-approach diagnosis sweep (Wave 2).
//
// Paired-seed experiments on held-out seeds 13-24 (144 runs/arm), bot v1.1
// (stepSkilledV11, BOT_VERSION MC9-1.1) ONLY, bounded-adaptive cap:
// base 1200, continue only while progressing, +500-turn steps to a 3000
// hard ceiling; terminate as `stalled` (bot-stalled, never dead, never
// discarded) after 300 consecutive turns with no progress-signature
// change. Stall detector fires every 100 idle turns (Group A = 0 firings
// = progressing; Group B = >=1 firing = looping).
//
// ARM=base runs the unchanged game (1df2976). Other arms apply ONE
// harness-side sandbox mutation at floor entry (state mutated after
// genFloor(); no game file touched; consumes no RNG), exactly like the
// Stage-1 E2 arms:
//   f6count   — F6 enemies trimmed to 8 (farthest removed): density lever.
//   f6potion  — +2 potions on F6 entry: post-boss potion-stock lever.
//   f6heal    — HP restored to max on F6 entry: post-boss HP-tax lever.
//   f6nowsa   — F6 wisps + aegis replaced 1:1 with skeletons (in place,
//               same stats as a floor-6 skeleton, difficulty-scaled):
//               F6 encounter-combination lever (new F6 unlocks).
//   deepcount — non-boss floors >= 7 trimmed to 12 enemies (farthest
//               removed): deep-density lever for the tar pit.
// Entry snapshots are taken BEFORE the intervention (identical by
// construction across arms, as in the f3verify noelite arm).
//
// Records per-floor telemetry for ALL floors 1-25 + floor-entry snapshots
// (HP, potions, weapon, gold, relics, enemies, elites) + economy fields.
// Headless harness only; nothing here is Windows or human evidence.
// Usage:
//   ARM=base SEEDS=13-24 node tests/harness/mc9-f6diag-sweep.cjs
// Output: verify/mc9-f6diag/sweep-<arm>-seeds13-24.json + summary on stdout.
const fs = require('fs');
const path = require('path');
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');

const ROOT = path.join(__dirname, '..', '..');
const ARM = process.env.ARM || 'base';
const ARMS = ['base', 'f6count', 'f6potion', 'f6heal', 'f6nowsa', 'deepcount'];
if (ARMS.indexOf(ARM) === -1) { console.error('ARM must be one of ' + ARMS.join('|')); process.exit(2); }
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
// GAME_COMMIT env var (the previous primary mechanism, kept for the
// documented `GAME_COMMIT=<sha>` usage), then the hardcoded fallback
// below (kept only so archive copies without git still run — it warns
// loudly, and the summary records gameCommitSource so a stale stamp is
// visible, not silent).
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
const _gc = resolveGameCommit('82c38984a669281b1a740e99cd32fe7da8bef0b2');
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
    relics: (G.player.relics || []).length,
  };
}

// Harness-side sandbox interventions (diagnostic probes, NOT game
// changes). Applied at floor entry AFTER the entry snapshot is taken, so
// snapshots are identical by construction across arms. Consume no RNG:
// trimming splices the enemies array; potion/heal mutate player fields;
// wisp/aegis replacement builds the skeleton from deterministic
// makeEnemy/applyDifficultyToEnemy (hp/atk are pure functions of floor).
// Returns a short record of what was done (or null).
function applyIntervention(G, floor) {
  if (ARM === 'f6count' && floor === 6) {
    const before = G.enemies.length;
    while (G.enemies.length > 8) {
      let worst = -1, worstD = -1;
      G.enemies.forEach((e, i) => { const d = G.dist(e.x, e.y, G.player.x, G.player.y); if (d > worstD) { worstD = d; worst = i; } });
      G.enemies.splice(worst, 1);
    }
    return { arm: ARM, floor, removed: before - G.enemies.length, left: G.enemies.length };
  }
  if (ARM === 'f6potion' && floor === 6) {
    G.player.potions += 2;
    return { arm: ARM, floor, potionsAdded: 2, potionsNow: G.player.potions };
  }
  if (ARM === 'f6heal' && floor === 6) {
    const before = G.player.hp;
    G.player.hp = G.player.maxhp;
    return { arm: ARM, floor, hpBefore: before, hpNow: G.player.hp };
  }
  if (ARM === 'f6nowsa' && floor === 6) {
    let replaced = 0;
    const replacedTypes = {};
    for (const e of G.enemies) {
      if (e.type === 'wisp' || e.type === 'aegis') {
        replacedTypes[e.type] = (replacedTypes[e.type] || 0) + 1;
        const sk = G.applyDifficultyToEnemy(G.makeEnemy('skeleton', e.x, e.y));
        for (const k of Object.keys(sk)) e[k] = sk[k];
        replaced++;
      }
    }
    return { arm: ARM, floor, replaced, replacedTypes };
  }
  if (ARM === 'deepcount' && floor >= 7 && !G.isBossFloor(floor)) {
    const before = G.enemies.length;
    while (G.enemies.length > 12) {
      let worst = -1, worstD = -1;
      G.enemies.forEach((e, i) => { const d = G.dist(e.x, e.y, G.player.x, G.player.y); if (d > worstD) { worstD = d; worst = i; } });
      G.enemies.splice(worst, 1);
    }
    return { arm: ARM, floor, removed: before - G.enemies.length, left: G.enemies.length };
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
  const interventions = [];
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
      entries[G.floorNum] = snapshot(G);
      ensureFloor(G.floorNum).entry = entries[G.floorNum];
      // Intervention AFTER the entry snapshot (snapshots identical
      // across arms by construction). Applied once per floor entry.
      const iv = applyIntervention(G, G.floorNum);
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
  // Floor telemetry (ALL floors 1-25) + entry snapshots (key floors).
  const floorAgg = {};
  for (let f = 1; f <= 25; f++) {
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
  for (const f of [3, 5, 6, 7, 8, 10, 13, 15, 20, 25]) {
    const rows = runs.map((r) => r.entries[f]).filter(Boolean);
    const nn = rows.length;
    if (!nn) { entryAgg[f] = null; continue; }
    const m = (k) => +(rows.reduce((a, r) => a + (r[k] || 0), 0) / nn).toFixed(2);
    entryAgg[f] = {
      n: nn, meanHp: m('hp'), meanPotions: m('potions'), meanGold: m('gold'),
      meanEnemies: m('enemies'), meanElites: m('elites'),
      meanRelics: m('relics'), meanWeaponAtk: m('weaponAtk'),
      shareHpBelowHalf: +(rows.filter((r) => r.hp < r.maxhp / 2).length / nn).toFixed(3),
      shareZeroPotions: +(rows.filter((r) => r.potions === 0).length / nn).toFixed(3),
      shareTier2plus: +(rows.filter((r) => r.weaponIdx >= 4).length / nn).toFixed(3),
      shareTier3plus: +(rows.filter((r) => r.weaponIdx >= 8).length / nn).toFixed(3),
      merchantPresent: rows.filter((r) => r.merchant).length,
    };
  }
  // Boss tax: F5-entry -> F6-entry deltas for runs reaching F6 (survivor
  // tax only — runs dying on F5 never reach F6). Negative hp delta =
  // HP lost on the boss floor net of healing done there.
  const taxRows = runs.map((r) => ({ e5: r.entries[5], e6: r.entries[6], diff: r.difficulty }))
    .filter((x) => x.e5 && x.e6);
  const bossTax = {};
  for (const diff of DIFFS) {
    const sub = taxRows.filter((x) => x.diff === diff);
    if (!sub.length) { bossTax[diff] = null; continue; }
    const m = (k) => +(sub.reduce((a, x) => a + (k(x) || 0), 0) / sub.length).toFixed(2);
    bossTax[diff] = {
      n: sub.length,
      meanHpDelta: m((x) => x.e6.hp - x.e5.hp),
      meanPotionDelta: m((x) => x.e6.potions - x.e5.potions),
      meanGoldDelta: m((x) => x.e6.gold - x.e5.gold),
      meanRelicDelta: m((x) => x.e6.relics - x.e5.relics),
      shareHpBelowHalfAtF6: +(sub.filter((x) => x.e6.hp < x.e6.maxhp / 2).length / sub.length).toFixed(3),
      shareZeroPotionsAtF6: +(sub.filter((x) => x.e6.potions === 0).length / sub.length).toFixed(3),
    };
  }
  bossTax.overall = taxRows.length ? {
    n: taxRows.length,
    meanHpDelta: +(taxRows.reduce((a, x) => a + (x.e6.hp - x.e5.hp), 0) / taxRows.length).toFixed(2),
    meanPotionDelta: +(taxRows.reduce((a, x) => a + (x.e6.potions - x.e5.potions), 0) / taxRows.length).toFixed(2),
    meanGoldDelta: +(taxRows.reduce((a, x) => a + (x.e6.gold - x.e5.gold), 0) / taxRows.length).toFixed(2),
    meanRelicDelta: +(taxRows.reduce((a, x) => a + (x.e6.relics - x.e5.relics), 0) / taxRows.length).toFixed(2),
  } : null;
  // F6 deaths vs F6 survivors: what separates death from survival on F6
  // (entry state — identical by construction across arms).
  function entryMean(rows, k) { return rows.length ? +(rows.reduce((a, r) => a + (r[k] || 0), 0) / rows.length).toFixed(2) : null; }
  const f6dead = dead.filter((d) => d.floorsReached === 6).map((d) => d.entries[6]).filter(Boolean);
  const f6surv = runs.filter((r) => r.floorsReached > 6).map((r) => r.entries[6]).filter(Boolean);
  const f6Contrast = {
    deaths: { n: f6dead.length, meanHp: entryMean(f6dead, 'hp'), meanPotions: entryMean(f6dead, 'potions'), meanGold: entryMean(f6dead, 'gold'), meanRelics: entryMean(f6dead, 'relics'), meanEnemies: entryMean(f6dead, 'enemies'), meanElites: entryMean(f6dead, 'elites'), meanWeaponAtk: entryMean(f6dead, 'weaponAtk'), shareTier3plus: f6dead.length ? +(f6dead.filter((e) => e.weaponIdx >= 8).length / f6dead.length).toFixed(3) : null, shareZeroPotions: f6dead.length ? +(f6dead.filter((e) => e.potions === 0).length / f6dead.length).toFixed(3) : null, shareHpBelowHalf: f6dead.length ? +(f6dead.filter((e) => e.hp < e.maxhp / 2).length / f6dead.length).toFixed(3) : null },
    survivors: { n: f6surv.length, meanHp: entryMean(f6surv, 'hp'), meanPotions: entryMean(f6surv, 'potions'), meanGold: entryMean(f6surv, 'gold'), meanRelics: entryMean(f6surv, 'relics'), meanEnemies: entryMean(f6surv, 'enemies'), meanElites: entryMean(f6surv, 'elites'), meanWeaponAtk: entryMean(f6surv, 'weaponAtk'), shareTier3plus: f6surv.length ? +(f6surv.filter((e) => e.weaponIdx >= 8).length / f6surv.length).toFixed(3) : null, shareZeroPotions: f6surv.length ? +(f6surv.filter((e) => e.potions === 0).length / f6surv.length).toFixed(3) : null, shareHpBelowHalf: f6surv.length ? +(f6surv.filter((e) => e.hp < e.maxhp / 2).length / f6surv.length).toFixed(3) : null },
  };
  // F3 deaths vs survivors, same contrast (fairness reference).
  const f3dead = dead.filter((d) => d.floorsReached === 3).map((d) => d.entries[3]).filter(Boolean);
  const f3surv = runs.filter((r) => r.floorsReached > 3).map((r) => r.entries[3]).filter(Boolean);
  const f3Contrast = {
    deaths: { n: f3dead.length, meanHp: entryMean(f3dead, 'hp'), meanPotions: entryMean(f3dead, 'potions'), meanRelics: entryMean(f3dead, 'relics'), meanEnemies: entryMean(f3dead, 'enemies'), meanElites: entryMean(f3dead, 'elites') },
    survivors: { n: f3surv.length, meanHp: entryMean(f3surv, 'hp'), meanPotions: entryMean(f3surv, 'potions'), meanRelics: entryMean(f3surv, 'relics'), meanEnemies: entryMean(f3surv, 'enemies'), meanElites: entryMean(f3surv, 'elites') },
  };
  // Deep arrivals: runs reaching floor >= F, overall + by class x difficulty.
  const arrivals = {};
  for (const F of [10, 15, 20, 25]) {
    arrivals['F' + F] = {
      n: runs.filter((r) => r.floorsReached >= F).length,
      byClassDiff: {},
    };
    for (const cls of CLASSES) for (const diff of DIFFS) {
      const sub = runs.filter((r) => r.class === cls && r.difficulty === diff);
      arrivals['F' + F].byClassDiff[cls + '/' + diff] = sub.filter((r) => r.floorsReached >= F).length + '/' + sub.length;
    }
  }
  // Deaths by floor band + causes within bands.
  const bandOf = (f) => (f <= 5 ? 'F1-5' : f <= 9 ? 'F6-9' : f <= 14 ? 'F10-14' : f <= 19 ? 'F15-19' : 'F20-25');
  const deepDeathBands = {};
  for (const b of ['F1-5', 'F6-9', 'F10-14', 'F15-19', 'F20-25']) {
    const sub = dead.filter((d) => bandOf(d.floorsReached) === b);
    const causes = {};
    for (const d of sub) causes[d.deathCause] = (causes[d.deathCause] || 0) + 1;
    deepDeathBands[b] = { deaths: sub.length, share: dead.length ? +(sub.length / dead.length).toFixed(3) : 0, causes };
  }
  // Merchant adjacency per merchant floor (bot ever within 1 tile).
  const merchantAdjByFloor = {};
  for (const f of [3, 8, 13, 18, 23]) {
    const rows = runs.map((r) => r.perFloor[f]).filter(Boolean);
    const adj = rows.filter((r) => r.minMerchantDist !== null && r.minMerchantDist <= 1).length;
    merchantAdjByFloor['F' + f] = rows.length ? { runsReaching: rows.length, adjacent: adj, rate: +(adj / rows.length).toFixed(3) } : null;
  }
  // F6/F7/F8/F9 death shares.
  const fShare = (fl) => dead.length ? +(dead.filter((d) => d.floorsReached === fl).length / dead.length).toFixed(4) : 0;
  const interventionSummary = {};
  for (const r of runs) for (const iv of (r.interventions || [])) {
    const k = iv.arm + '@F' + iv.floor;
    interventionSummary[k] = (interventionSummary[k] || 0) + 1;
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
    f6deaths: dead.filter((d) => d.floorsReached === 6).length,
    f6share: fShare(6),
    f7share: fShare(7), f8share: fShare(8), f9share: fShare(9),
    deathFloorDist, causeDist,
    byDiff, byClass, floorAgg, entryAgg,
    bossTax, f6Contrast, f3Contrast, arrivals, deepDeathBands,
    merchantAdjByFloor, interventionSummary,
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
    results.push({ seed, difficulty: diff, class: cls, policy: 'v1.1', botVersion: bot.BOT_VERSION, gameCommit: GAME_COMMIT, arm: ARM, outcome: 'ERROR', outcomeDetail: 'exception', floorsReached: 0, floorAtEnd: 0, turns: 0, deathCause: null, invalidTransitions: [{ detail: 'exception: ' + String(e && e.message ? e.message : e) }], stalledStates: [], interventions: [], perFloor: {}, entries: {} });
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
const outDir = path.join(ROOT, 'verify', 'mc9-f6diag');
fs.mkdirSync(outDir, { recursive: true });
const tag = (process.env.OUT_TAG || ARM) + '-seeds' + SEED_SPEC;
fs.writeFileSync(path.join(outDir, 'sweep-' + tag + '.json'), JSON.stringify({ driver: 'mc9-f6diag-sweep.cjs', summary, results }, null, 1));
console.log('wall ' + wall + 's | runs ' + results.length + ' exceptions ' + exceptions + ' invalidRuns ' + invalidRuns + ' -> verify/mc9-f6diag/sweep-' + tag + '.json');
process.exit((exceptions || invalidRuns) ? 1 : 0);
