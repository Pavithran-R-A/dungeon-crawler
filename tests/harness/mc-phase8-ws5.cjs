'use strict';
// THE MOSSY CRYPT — Phase 8 WS-5 (boss encounters + bomb/blast
// kill-path unification).
//
// Design freeze: docs/release/PHASE8-DESIGN.md (D-8.3, D-8.4, D-8.8,
// D-8.9, D-8.10). Base: 31286b3. Game version: the tree under test
// (40 modules, load-order.json).
//
// THREE parts, reported as THREE separate tables (never merged):
//   (A) Boss DPS re-measurement (D-8.4): damage per cycle vs a
//       stationary hero, for all 5 bosses x 3 difficulties, using the
//       real enemyTurn() code. The hero never moves, never attacks, and
//       cannot die (hp 100000); the arena starts with the boss alone,
//       so every point of damageTaken is boss damage — EXCEPT on floor
//       25, where the Sovereign's GRAVE CALL raises mites (MC-091),
//       which then deal their own damage (see the MC-091 model below).
//       Per-turn damage is sampled from runStats.damageTaken around
//       each endTurn(), and the boss's telegraph flag, boss-hero
//       distance and enemy count are recorded after each turn. The G09
//       telegraph effect is quantified against the CURRENT cycle: the
//       counterfactual is the same turn sequence with each telegraph
//       turn dealing the boss's normal atk instead of 0 (the
//       BALANCE-REPORT.md methodology: Bone King 22 vs 28). A second
//       counterfactual (every turn a normal hit) is reported alongside
//       for completeness. Sequences are asserted seed-independent and
//       turnCount-offset-independent.
//       MC-091 re-derived model (W-DPS, 2026-12-06; full derivation in
//       ~/workspace/dungeon-crawler-release-mission/MC9_DPS_EVIDENCE.md):
//       Duchess (ebb): every hit ebbs her to distance 3, so 2 closing
//       turns follow each hit; the special phase-locks to every OTHER
//       5-turn cycle, giving a 10-turn ebb period of 3*atk+bonus.
//       Sovereign (mite): GRAVE CALL raises 1 mite per telegraph
//       (turns 5/10/15/20); mites bite for 9 (floor-25 mite atk,
//       1+floor(25/3), NOT difficulty-scaled) from turns 9/14, and
//       from turn 23 three mites hold all 3 free escape tiles, so the
//       escape-aware guard blocks every later telegraph; the Arm B cap
//       (max 2 adjacent ordinary melee strikers, F16+) crowds out the
//       3rd mite, so the fight locks at atk+18/turn (boss bite + 2
//       mites). The boss's OWN cycle is unchanged
//       (telegraph 0 / strike atk+bonus / bite atk); the mites are
//       purely additive. Bone King / Matriarch / Spore Mother keep the
//       original model (their MC-091 behaviors cannot fire while the
//       hero stands adjacent: no distance to close, no distance-2 aura).
//   (B) Boss encounter tests (D-8.4, D-8.8, D-8.9): repeated
//       boss-specific encounters, Knight with starting gear only
//       (Rusty Sword, 40 HP, 2 potions — a controlled-encounter
//       simplification, stated here: a real run reaches a boss with
//       better gear), sane-targeting bot (attack the adjacent boss,
//       drink at hp <= 20, BFS step toward the boss if not adjacent),
//       turn cap 200 per attempt (justified: a single-room duel; the
//       longest observed fight is an order of magnitude shorter).
//       Per-attempt capture per D-8.10: seed, difficulty, class,
//       outcome, floors reached, death cause, damage dealt/received,
//       potions used, gold earned, turn count.
//   (C) Kill-path unification proofs (D-8.3): decision (a) — bomb kills
//       route through the same onEnemyDeath pipeline as bump/pierce
//       kills (see src/dungeon/features.js damageEnemy, Phase 8 WS-5
//       comment). Proofs: bomb-killed elites drop relics, bomb-killed
//       bosses descend (floors 5/10/15/20) or win (floor 25), a bomb
//       that also kills the hero ends the run with no descend/win.
//
// Usage: node tests/harness/mc-phase8-ws5.cjs
// Exits 0 only if every check passes; DPS/encounter numbers are
// reported, never asserted to a target (except the BALANCE-REPORT.md
// Bone King 22-vs-28 claim, re-verified here on the current code).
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
const script = gameScript();

// D-8.3 decision (a) markers: damageEnemy routes through onEnemyDeath
// with the post-pipeline floor/state guard, and useBomb stops the
// multi-target loop when the run ends mid-bomb.
check('WS-5 damageEnemy routes bomb kills through onEnemyDeath (D-8.3a)',
  script.indexOf('if(typeof onEnemyDeath === "function") onEnemyDeath(e, dropX, dropY);') !== -1
  && script.indexOf('Phase 8 WS-5 (D-8.3a)') !== -1);
check('WS-5 damageEnemy has the post-onEnemyDeath floor/state guard',
  script.indexOf('if(floorNum !== floorAtStart || gameState !== "playing") return true;') !== -1);
check('WS-5 useBomb stops the target loop when the run ends mid-bomb',
  script.indexOf('if(gameState !== "playing") return;\n    damageEnemy(e, 8,') !== -1);

// ---------- stub DOM (same shape as mc-phase4-balance.cjs) ----------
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

function boot() {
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
  vm.runInContext(script, sandbox, { filename: 'mc-phase8-ws5' });
  return sandbox;
}

// ---------- arena ----------
// Open all-floor room (COLS x ROWS), hero at (11,10), boss at (12,10)
// — orthogonally adjacent, d=1. No other enemies, no items, no stairs,
// no traps, so the boss is the only actor and the only damage source.
// The boss is built exactly as generation.js builds it (makeEnemy /
// makeBoss + applyDifficultyToEnemy) on its own floor.
const BOSS_FLOORS = [5, 10, 15, 20, 25];
const BOSS_NAMES = { 5: 'The Bone King', 10: 'The Drowned Duchess', 15: 'The Ember Matriarch', 20: 'The Spore Mother', 25: 'The Crypt Sovereign' };
const DIFFS = ['delver', 'wanderer', 'nightmare'];

function makeBossForFloor(G, floor) {
  let b;
  if (floor === 5) b = G.makeEnemy('king', 12, 10);
  else b = G.makeBoss(floor, 12, 10);
  return G.applyDifficultyToEnemy(b);
}

// Fresh Knight run, then the arena overwrite. `heroHp` null = the
// run's normal 40 HP; pass a number to override hp+maxhp (DPS probe).
function arena(G, diff, seed, floor, heroHp) {
  G.setDifficulty(diff);
  G.resetRun('knight');
  G.RNG.setSeed(seed);
  G.floorNum = floor;
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) {
    G.grid.push([]);
    for (let x = 0; x < G.COLS; x++) G.grid[y].push(G.TILE_FLOOR);
  }
  const boss = makeBossForFloor(G, floor);
  G.enemies = [boss];
  G.items = [];
  G.stairs = null;
  G.traps = [];
  G.player.x = 11; G.player.y = 10;
  if (typeof heroHp === 'number') { G.player.hp = heroHp; G.player.maxhp = heroHp; }
  G.gameState = 'playing';
  G.turnCount = 0;
  // Preconditions the measurements rely on: a fresh Knight has no
  // dodge / crit (no RNG in the boss's damage), no relics, no boon.
  if (G.getDodgeChance() !== 0 || G.getCritChance() !== 0) throw new Error('arena: hero has dodge/crit');
  if (G.player.relics.length !== 0) throw new Error('arena: hero carries relics');
  return boss;
}

function bossSpecial(G, boss) {
  // { cycle, range, bonus } — Bone King: fixed +4 on a 4-turn cycle.
  if (boss.type === 'king' || !boss.specialCycle) return { name: 'BONE SHATTER', cycle: 4, range: 1, bonus: 4 };
  return { name: boss.specialName, cycle: boss.specialCycle, range: boss.specialRange, bonus: boss.specialBonus };
}

// ============================================================
// (A) BOSS DPS vs a stationary hero (D-8.4)
// ============================================================
// 120 enemy turns per run (endTurn only — the hero never acts).
// Per-turn damage sampled from runStats.damageTaken. Seeds 1-5 at
// turnCount offset 0, plus offsets 1-3 on seed 1 (a real boss fight
// starts at an arbitrary turnCount, so the long-run average must not
// depend on the alignment).
const DPS_TURNS = 120;
const DPS_SEEDS = [1, 2, 3, 4, 5];

function dpsRun(diff, seed, floor, turnOffset) {
  const G = boot();
  const boss = arena(G, diff, seed, floor, 100000);
  const atk = boss.atk;
  const sp = bossSpecial(G, boss);
  G.turnCount = turnOffset;
  const seq = [];
  const tele = []; // boss.telegraph AFTER each endTurn: true exactly on telegraph turns
  const distAfter = []; // Manhattan boss-hero distance after each endTurn (ebb geometry)
  const foes = []; // enemies.length after each endTurn (mite-raise schedule)
  for (let t = 0; t < DPS_TURNS; t++) {
    const before = G.runStats.damageTaken;
    G.endTurn();
    if (G.gameState !== 'playing') throw new Error('DPS run: hero died (hp 100000?) at turn ' + t);
    seq.push(G.runStats.damageTaken - before);
    tele.push(!!boss.telegraph);
    distAfter.push(Math.abs(boss.x - G.player.x) + Math.abs(boss.y - G.player.y));
    foes.push(G.enemies.length);
  }
  return { G, boss, atk, sp, seq, tele, distAfter, foes };
}

// Split the per-turn sequence into aligned cycles: a cycle starts at
// a telegraph turn (0 damage) and runs to the turn before the next
// telegraph turn. Returns complete cycles only.
function alignedCycles(seq) {
  const teleIdx = [];
  for (let i = 0; i < seq.length; i++) if (seq[i] === 0) teleIdx.push(i);
  const cycles = [];
  for (let c = 0; c + 1 < teleIdx.length; c++) {
    cycles.push(seq.slice(teleIdx[c], teleIdx[c + 1]));
  }
  return cycles;
}

// ------------------------------------------------------------
// MC-091 re-derived DPS models (W-DPS). Each closed form below is
// derived from src/combat/combat.js + src/combat/bosses.js and was
// verified turn-by-turn against the live code (probe logs in the
// evidence log) — the numbers are NOT fitted to the harness output.
// Window turns are 1-based; at turnOffset 0 window turn t == turnCount.
//
// DUCHESS (floor 10, specialCycle 5, bonus 6). bossDisengage() steps
// her to the free adjacent tile farthest from the hero after EVERY
// hit (bite or strike); in the open arena that is a diagonal at
// distance 3, and stepToward() closes exactly 1/turn, so every hit
// is followed by exactly 2 zero-damage closing turns (3 -> 2 -> 1).
// The telegraph arms only when she is adjacent on a cycle turn
// (turnCount % 5 === 0 AND bossSpecialHits, i.e. d <= 1): with the
// 3-turn hit cadence she is adjacent on cycle turns only every
// OTHER cycle, so at offset 0 telegraphs land on turnCount % 10
// === 0 and strikes on % 10 === 1. One 10-turn ebb period holds
// exactly 1 telegraph (0), 1 strike (atk+bonus) and 2 bites (atk):
// 3*atk+bonus per period. The opening block (turns 1-10) is partial
// — 3 bites, no strike yet (18 delver) — so the 120-turn window
// total is 3*atk + 11*(3*atk+bonus) (282/354/426). At offsets 1-3
// the telegraph phase shifts (tc % 10 === 5 at offsets 1-2, === 0
// at offset 3) but the period total is phase-invariant, so the
// window totals differ only by boundary composition, exactly:
// off1 = total + bonus, off2 = total + atk, off3 = total + bonus.
// (Off2's window holds 26 bites + 11 strikes vs 25 + 11 at off0;
// off1/off3 hold 24 bites + 12 strikes — counted, not fitted.)
//
// SOVEREIGN (floor 25, specialCycle 5, bonus 6). bossRaiseMite()
// raises exactly 1 Slime Mite on each telegraph turn (turnCount 5,
// 10, 15, 20). A floor-25 mite has atk 1+floor(25/3) = 9 (enemies.js;
// makeEnemy uses floorNum, and raised mites are NOT difficulty
// scaled, so 9 on every difficulty). Mites spawn adjacent to the
// BOSS at (13,10); the direct route to the hero passes through the
// boss's own tile, so BFS detours: mite #1 bites from turn 9, #2
// from turn 14, #3 from turn 23 (7 steps, detouring around #1/#2).
// Only 3 tiles adjacent to the hero are free (the 4th is the boss),
// so at most 3 mites ever reach biting position; the 4th mite
// strands at (13,11). The Arm B cap (MC9_ARMB_MAX_ADJ_STRIKES = 2,
// F16+) then crowds out the 3rd mite: only 2 mites ever STRIKE, so
// the striking count caps at 2 from turn 23.
// From turn 23 the 3 mites occupy (11,9), (11,11), (10,10)
// — every free escape tile — so bossEscapeExists() is false and no
// telegraph ever arms again: the boss bites every turn and the
// fight locks at atk+18/turn (boss bite + 2 mites). Boss-only per-turn damage: 0 on
// turnCount 5/10/15/20, atk+bonus on 6/11/16/21, atk otherwise.
// 120-turn totals: 3155/3503/3851 (delver/wanderer/nightmare).
// Offset drift is exactly +18 per offset step: each step drops one
// leading atk-only turn and appends one trailing (atk+18) turn,
// the boss's own total being unchanged (112 bites + 4 strikes at
// every offset). The 24-enemy cap never binds (5 enemies max).
// ------------------------------------------------------------
const MITE_ATK_F25 = 9; // 1 + floor(25/3); raised mites are not difficulty-scaled
const SOVEREIGN_LOCK_TURN = 23; // first turn dealing exactly atk+18
function duchessExpected(atk, bonus, tc) { // tc = turnCount, 1-based
  if (tc > 1 && tc % 10 === 1) return atk + bonus; // strike (telegraph was the turn before)
  if (tc % 10 === 1 || tc % 10 === 4 || tc % 10 === 7) return atk; // bite
  return 0; // telegraph (tc % 10 === 0) or a closing turn
}
function duchessDistAfter(tc) { // Manhattan boss-hero distance after the turn
  if (tc % 10 === 1 || tc % 10 === 4 || tc % 10 === 7) return 3; // ebbed after a hit
  if (tc % 10 === 2 || tc % 10 === 5 || tc % 10 === 8) return 2; // first closing step
  return 1; // telegraph turn, or arrived adjacent after the second closing step
}
function sovereignBoss(atk, bonus, tc) { // the boss's OWN damage on turnCount tc
  if (tc === 5 || tc === 10 || tc === 15 || tc === 20) return 0; // telegraph
  if (tc === 6 || tc === 11 || tc === 16 || tc === 21) return atk + bonus; // strike
  return atk; // bite (after turn 20 the telegraph is escape-blocked, so bite every turn)
}
function sovereignBiting(t) { // mites STRIKING on window turn t (1-based) — the Arm B cap
  if (t <= 8) return 0;
  if (t <= 13) return 1; // mite #1 reaches the hero on turn 9
  if (t <= 22) return 2; // mite #2 reaches the hero on turn 14
  return 2; // mite #3 reaches the hero on turn 23 but the Arm B cap (max 2 adjacent
  // ordinary melee strikers) crowds it out — only 2 ever strike; the 4th never can
}
function sovereignExpected(atk, bonus, t) {
  return sovereignBoss(atk, bonus, t) + MITE_ATK_F25 * sovereignBiting(t);
}

const dpsRows = [];
const dpsDetail = {}; // floor/diff -> offset-0 seed-1 per-turn detail, for the MC-091 regression pins
let dpsSeqMismatches = 0;
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    const runs = [];
    for (const seed of DPS_SEEDS) runs.push(dpsRun(diff, seed, floor, 0));
    // Seed-independence: identical per-turn sequences across seeds.
    const baseSeq = JSON.stringify(runs[0].seq);
    for (let i = 1; i < runs.length; i++) {
      if (JSON.stringify(runs[i].seq) !== baseSeq) dpsSeqMismatches++;
    }
    // Offset-independence of the long-run average (seed 1, offsets 1-3).
    const baseTotal = runs[0].seq.reduce((a, b) => a + b, 0);
    const offsetTotals = [];
    for (let off = 1; off <= 3; off++) {
      offsetTotals.push(dpsRun(diff, 1, floor, off).seq.reduce((a, b) => a + b, 0));
    }
    const r0 = runs[0];
    const seq = r0.seq;
    const total = baseTotal;
    // Telegraph turns are read from the boss's own flag, NOT inferred
    // from 0-damage turns: the Duchess has 0-damage closing turns and
    // the Sovereign's telegraph turns deal mite damage once mites
    // exist, so a 0-turn is neither necessary nor sufficient for a
    // telegraph under MC-091. (For the three unchanged bosses the two
    // counts coincide, so their table values are unaffected.)
    const teleCount = r0.tele.filter(Boolean).length;
    const cfTeleFree = total + teleCount * r0.atk;
    const cfAllNormal = DPS_TURNS * r0.atk;
    const per4 = (total / DPS_TURNS) * 4;
    const per4cf = (cfTeleFree / DPS_TURNS) * 4;
    dpsDetail[floor + '/' + diff] = {
      seq, tele: r0.tele, distAfter: r0.distAfter, foes: r0.foes,
      atk: r0.atk, bonus: r0.sp.bonus, total,
    };
    let meanCycle; let cycleLen; let cycleCount; let cfCycle; let g09pct;
    if (floor === 10) {
      // ---- Duchess: the MC-091 ebb model (see the derivation above) ----
      const expectedSeq = [];
      for (let tc = 1; tc <= DPS_TURNS; tc++) expectedSeq.push(duchessExpected(r0.atk, r0.sp.bonus, tc));
      const seqOk = JSON.stringify(seq) === JSON.stringify(expectedSeq);
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': per-turn sequence is exactly the MC-091 ebb model (strike tc%10==1, bites tc%10 in {1,4,7}, 0 otherwise)',
        seqOk, 'atk=' + r0.atk + ' bonus=' + r0.sp.bonus + ' total=' + total + ' expectedTotal=' + expectedSeq.reduce((a, b) => a + b, 0));
      // Telegraphs phase-lock to every other cycle: exactly the
      // tc % 10 === 0 turns (12 in 120). Closing 0-turns are not telegraphs.
      const teleIdx = [];
      for (let i = 0; i < r0.tele.length; i++) if (r0.tele[i]) teleIdx.push(i + 1);
      const teleOk = teleCount === 12 && teleIdx.every((tc) => tc % 10 === 0);
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': telegraph arms exactly on tc%10==0 turns (12 in 120) — the ebb phase-locks the special to every other cycle',
        teleOk, 'teleTurns=' + teleIdx.join(','));
      // Telegraph-to-telegraph ebb periods: 11 complete, length 10, sum 3*atk+bonus.
      const periods = [];
      for (let c = 0; c + 1 < teleIdx.length; c++) {
        periods.push(seq.slice(teleIdx[c] - 1, teleIdx[c + 1] - 1));
      }
      const periodSums = periods.map((p) => p.reduce((a, b) => a + b, 0));
      const periodOk = periods.length === 11 && periods.every((p) => p.length === 10)
        && periodSums.every((s) => s === 3 * r0.atk + r0.sp.bonus);
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': 11 complete 10-turn ebb periods (telegraph-to-telegraph), all summing to 3*atk+bonus=' + (3 * r0.atk + r0.sp.bonus),
        periodOk, 'period sums ' + periodSums.slice(0, 4).join(',') + (periodSums.length > 4 ? ',…' : ''));
      // Ebb geometry: every hit leaves the boss at distance 3, and the
      // two closing turns step 3 -> 2 -> 1 (no damage on either).
      let geomOk = true;
      for (let tc = 1; tc <= DPS_TURNS; tc++) {
        if (r0.distAfter[tc - 1] !== duchessDistAfter(tc)) { geomOk = false; break; }
      }
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': ebb geometry — every hit leaves the boss at distance 3, closing turns step 3->2->1',
        geomOk, 'distAfter[0..9]=' + r0.distAfter.slice(0, 10).join(','));
      // Offset totals are exact under the phase analysis (see above):
      // off1/off3 shift the boundary by one strike-vs-bite (+bonus),
      // off2's window holds one more bite and one fewer strike (+atk).
      const offOk = offsetTotals[0] === total + r0.sp.bonus
        && offsetTotals[1] === total + r0.atk
        && offsetTotals[2] === total + r0.sp.bonus;
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': long-run totals at turnCount offsets 1-3 are exactly total+bonus / total+atk / total+bonus (phase-locked boundary composition)',
        offOk, 'totals off0=' + total + ' off1-3=' + offsetTotals.join(','));
      meanCycle = 3 * r0.atk + r0.sp.bonus; cycleLen = 10; cycleCount = periods.length;
    } else if (floor === 25) {
      // ---- Sovereign: the MC-091 mite model (see the derivation above) ----
      const expectedSeq = [];
      for (let t = 1; t <= DPS_TURNS; t++) expectedSeq.push(sovereignExpected(r0.atk, r0.sp.bonus, t));
      const seqOk = JSON.stringify(seq) === JSON.stringify(expectedSeq);
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': per-turn total is exactly boss(tc) + 9*biting(t) (boss tele tc 5/10/15/20, strike next turn, bite else; mites striking 0/1/2 from turns 9/14 — capped at 2 by the Arm B cap, the 3rd mite crowded out from turn 23)',
        seqOk, 'atk=' + r0.atk + ' bonus=' + r0.sp.bonus + ' total=' + total + ' expectedTotal=' + expectedSeq.reduce((a, b) => a + b, 0));
      // The telegraph arms exactly 4 times and then never again: from
      // turn 23 the mites hold all 3 free escape tiles, so the
      // escape-aware guard blocks it (bossEscapeExists() false).
      const teleIdx = [];
      for (let i = 0; i < r0.tele.length; i++) if (r0.tele[i]) teleIdx.push(i + 1);
      const teleOk = teleCount === 4 && JSON.stringify(teleIdx) === JSON.stringify([5, 10, 15, 20]);
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': telegraph arms exactly 4 times (turns 5,10,15,20) and never again — mites hold all 3 escape tiles from turn 23',
        teleOk, 'teleTurns=' + teleIdx.join(','));
      // Locked steady state: every turn from 23 on deals exactly atk+18.
      let lockOk = true;
      for (let t = SOVEREIGN_LOCK_TURN; t <= DPS_TURNS; t++) {
        if (seq[t - 1] !== r0.atk + 2 * MITE_ATK_F25) { lockOk = false; break; }
      }
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': locked steady state from turn 23 — every turn deals exactly atk+18=' + (r0.atk + 18) + ' (boss bite + 2 mites — the 3rd is crowded out by the Arm B cap)',
        lockOk, 'turns 23-30: ' + seq.slice(22, 30).join(','));
      // Offset drift is exactly +18 per step: each step drops one
      // leading atk-only turn and appends one trailing (atk+18) turn.
      const driftOk = offsetTotals[0] === total + 18
        && offsetTotals[1] === total + 36 && offsetTotals[2] === total + 54;
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': long-run total drifts exactly +18 per turnCount offset (one steady-state turn replaces one opening turn)',
        driftOk, 'totals off0=' + total + ' off1-3=' + offsetTotals.join(','));
      // Exactly one mite per telegraph: 2/3/4/5 enemies after turns
      // 5/10/15/20, and none raised after lock-in (the 24-cap never binds).
      let raiseOk = true;
      for (let t = 1; t <= DPS_TURNS; t++) {
        const telesSoFar = [5, 10, 15, 20].filter((x) => x <= t).length;
        if (r0.foes[t - 1] !== 1 + telesSoFar) { raiseOk = false; break; }
      }
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': exactly 1 mite raised per telegraph (2/3/4/5 enemies after turns 5/10/15/20, none after lock-in)',
        raiseOk, 'foes at t=5,10,15,20,120: ' + [5, 10, 15, 20, 120].map((t) => r0.foes[t - 1]).join(','));
      // Table columns are the BOSS-ONLY cycle (the old methodology):
      // 0 + (atk+bonus) + atk + atk + atk = 4*atk+bonus per 5 turns.
      // The measured per-4-turn column still includes the mites.
      meanCycle = 4 * r0.atk + r0.sp.bonus; cycleLen = 5; cycleCount = 3;
    } else {
      // ---- Unchanged bosses: the original model still holds. ----
      const cycles = alignedCycles(seq);
      const cycleSums = cycles.map((c) => c.reduce((a, b) => a + b, 0));
      meanCycle = cycleSums.reduce((a, b) => a + b, 0) / cycleSums.length;
      cycleLen = cycles.length ? cycles[0].length : 0;
      cycleCount = cycles.length;
      // Structural verification of every turn in the sequence:
      // telegraph turns deal 0, the turn after a telegraph deals
      // atk+bonus, every other turn deals exactly atk. No other values.
      let structOk = true;
      for (let i = 0; i < seq.length; i++) {
        const prevTele = i > 0 && seq[i - 1] === 0;
        const expect = seq[i] === 0 ? 0 : (prevTele ? r0.atk + r0.sp.bonus : r0.atk);
        if (seq[i] !== expect) { structOk = false; break; }
      }
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': per-turn sequence is exactly telegraph(0)/strike(atk+bonus)/normal(atk)',
        structOk, 'atk=' + r0.atk + ' bonus=' + r0.sp.bonus + ' cycle=' + r0.sp.cycle);
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': ' + cycles.length + ' complete aligned cycles, all length ' + r0.sp.cycle,
        cycles.length >= 10 && cycles.every((c) => c.length === r0.sp.cycle),
        'cycle sums ' + cycleSums.slice(0, 4).join(',') + (cycleSums.length > 4 ? ',…' : ''));
      check('DPS ' + BOSS_NAMES[floor] + ' / ' + diff + ': long-run total stable at turnCount offsets 0-3 (within one strike — window edge)',
        offsetTotals.every((t) => Math.abs(t - total) <= r0.atk + r0.sp.bonus),
        'totals off0=' + total + ' off1-3=' + offsetTotals.join(','));
    }
    // Counterfactual (i) — BALANCE-REPORT methodology, on the
    // re-derived cycle: each cycle holds exactly one telegraph turn,
    // so the counterfactual cycle is meanCycle + atk (the special
    // still fires). Counterfactual (ii): every turn a normal atk hit.
    // The long-run per-4-turn columns below are measured over the
    // 120-turn window and differ from the cycle numbers by a
    // window-edge effect; both are reported, the cycle is the headline.
    // Duchess: the window's OPENING period is partial (3 bites, no
    // strike yet), so per-4-turn (9.40 delver) sits just under the
    // steady 9.60. Sovereign: the window total is dominated by the
    // mite ramp (steady state only from turn 23); its cycle column is
    // BOSS-ONLY (4*atk+bonus) while per-4-turn includes the mites.
    cfCycle = meanCycle + r0.atk;
    g09pct = ((cfCycle - meanCycle) / cfCycle) * 100;
    dpsRows.push({ floor, name: BOSS_NAMES[floor], diff, hp: r0.boss.hp, atk: r0.atk,
      special: r0.sp.name, cycle: r0.sp.cycle, range: r0.sp.range, bonus: r0.sp.bonus,
      total, per4, meanCycle, cycleLen, cfCycle, cfTeleFree, per4cf, cfAllNormal, g09pct,
      teleCount, cycles: cycleCount });
  }
}
check('DPS sequences are seed-independent across seeds 1-5 (all 15 cells)', dpsSeqMismatches === 0, 'mismatches=' + dpsSeqMismatches);
// BALANCE-REPORT.md re-verification on the current code: Bone King /
// Wanderer deals 22 per 4-turn cycle instead of 28 (−21%).
const kingW = dpsRows.find((r) => r.floor === 5 && r.diff === 'wanderer');
check('DPS Bone King / Wanderer: 22 per 4-turn cycle (BALANCE-REPORT.md claim, re-verified)',
  kingW && Math.abs(kingW.meanCycle - 22) < 1e-9, 'meanCycle=' + (kingW && kingW.meanCycle));
check('DPS Bone King / Wanderer: counterfactual (telegraph turn = normal hit) is 28 per cycle',
  kingW && Math.abs((kingW.meanCycle + kingW.atk) - 28) < 1e-9,
  'cfPerCycle=' + (kingW && (kingW.meanCycle + kingW.atk)));

// ------------------------------------------------------------
// MC-091 regression pins (W-DPS) — delver, the reference
// difficulty. These pin the two new behaviors in plain language,
// on the offset-0 seed-1 runs already measured above:
//   (a) the Duchess's ebb: every hit is followed by exactly two
//       0-damage closing turns (3 -> 2 -> 1), never by another hit;
//   (b) the Sovereign's mite damage on telegraph turns: once mites
//       exist, a telegraph turn still deals damage (the mites'),
//       and exactly one mite is raised per telegraph.
// ------------------------------------------------------------
const duchD = dpsDetail['10/delver'];
const sovD = dpsDetail['25/delver'];
let ebbCloseOk = true; // every damaging turn is followed by exactly two 0-damage closing turns
for (let t = 1; t + 2 <= DPS_TURNS; t++) {
  if (duchD.seq[t - 1] > 0) {
    if (duchD.seq[t] !== 0 || duchD.seq[t + 1] !== 0
      || duchD.distAfter[t - 1] !== 3 || duchD.distAfter[t] !== 2 || duchD.distAfter[t + 1] !== 1) {
      ebbCloseOk = false; break;
    }
  }
}
check('MC-091 Duchess ebb (delver): every hit is followed by exactly two 0-damage closing turns stepping 3->2->1',
  ebbCloseOk, 'first hits at turns 1,4,7,11 (dmg 6,6,6,12), each followed by 0,0');
// Telegraph turns 10/15/20 still hurt once mites exist (9/18/18 —
// the mites biting); only the very first telegraph (turn 5, no
// mites yet) deals 0. The boss herself deals 0 on all four (tele).
const miteTeleOk = sovD.tele[4] && sovD.seq[4] === 0
  && sovD.tele[9] && sovD.seq[9] === 9
  && sovD.tele[14] && sovD.seq[14] === 18
  && sovD.tele[19] && sovD.seq[19] === 18;
check('MC-091 Sovereign mite telegraph-turn damage (delver): telegraph turns 10/15/20 still deal 9/18/18 (the mites); only the first telegraph (turn 5) deals 0',
  miteTeleOk, 'telegraph-turn totals t=5,10,15,20: ' + [5, 10, 15, 20].map((t) => sovD.seq[t - 1]).join(','));
check('MC-091 Sovereign mite raises (delver): exactly 1 mite per telegraph, 4 mites total, none after lock-in',
  sovD.foes[4] === 2 && sovD.foes[9] === 3 && sovD.foes[14] === 4 && sovD.foes[19] === 5 && sovD.foes[119] === 5,
  'enemies at t=5,10,15,20,120: ' + [5, 10, 15, 20, 120].map((t) => sovD.foes[t - 1]).join(','));

console.log('\n=== (A) BOSS DPS vs STATIONARY HERO — 120 enemy turns/run, seeds 1-5, Knight, no dodge/crit/relics ===');
console.log('Boss damage is fully deterministic given difficulty + turnCount alignment (no RNG in the boss branch while adjacent).');
console.log('per-4-turn = total damage over 120 enemy turns scaled to 4 turns. cycle = one aligned telegraph-to-telegraph cycle,');
console.log('EXCEPT Duchess: cycle dmg is per 10-turn EBB period (2 special cycles, 3*atk+bonus); Sovereign: cycle dmg is BOSS-ONLY');
console.log('per 5-turn cycle (4*atk+bonus) — its per-4-turn column includes the mites, steady state atk+18/turn from turn 23.');
console.log('Window-edge note: the 120-turn per-4-turn and the cycle damage differ slightly — Duchess: the OPENING period is');
console.log('partial (3 bites, no strike yet); Sovereign: the window total is dominated by the mite ramp (turns 1-22).');
console.log('The cycle is the exact per-cycle figure; G09 % is computed on it.');
console.log('cf(i) = same sequence with telegraph turns dealing normal atk (BALANCE-REPORT methodology). cf(ii) = every turn a normal hit.');
console.log('');
console.log('boss                  diff       hp  atk special       cyc rng bon | dmg/4turn  cf(i)/4  cf(ii)/4 | cycle dmg  cf(i) cyc | G09 effect');
for (const r of dpsRows) {
  console.log(
    r.name.padEnd(22) + r.diff.padEnd(11)
    + String(r.hp).padStart(3) + String(r.atk).padStart(5)
    + r.special.padStart(13) + String(r.cycle).padStart(5) + String(r.range).padStart(4) + String(r.bonus).padStart(4)
    + ' | ' + r.per4.toFixed(2).padStart(9) + r.per4cf.toFixed(2).padStart(9) + ((r.cfAllNormal / DPS_TURNS) * 4).toFixed(2).padStart(9)
    + ' | ' + r.meanCycle.toFixed(2).padStart(9) + r.cfCycle.toFixed(2).padStart(9)
    + ' | -' + r.g09pct.toFixed(1) + '%');
}

// ============================================================
// (B) BOSS ENCOUNTER TESTS (D-8.4, D-8.8, D-8.9, D-8.10)
// ============================================================
// Knight, starting gear only (Rusty Sword atk 4 + Knight +2 = 6 base,
// +rnd(0,2) per hit; 40 HP; 2 potions healing 16). Sane-targeting bot
// (D-8.8): drink at hp <= 20 with potions left; attack the adjacent
// boss; otherwise one BFS step toward the boss. Turn cap 200/attempt
// (D-8.9 justification: a single-room duel; the longest observed fight
// below is an order of magnitude shorter — a cap hit is a genuine
// stall, reported as STALLED, never as a win or a death).
// Outcome is 'bossSlain' when the boss leaves the enemy list (floor
// 25: gameState 'won'; floors 5-20: descend to the next floor), 'dead'
// when the hero dies to the boss, 'slainThenDied' when the boss was
// slain but the hero died on the next floor inside the same turn's
// endTurn (see encounter()), 'stalled' at the cap.
const ENC_TURNS = 200;
const ENC_SEEDS = [];
for (let s = 1; s <= 20; s++) ENC_SEEDS.push(s);

function bfsStep(G, tx, ty) {
  const sx = G.player.x, sy = G.player.y;
  if (sx === tx && sy === ty) return null;
  const startK = sx + ',' + sy;
  const parent = {};
  parent[startK] = null;
  const q = [[sx, sy]];
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let found = false;
  while (q.length && !found) {
    const cur = q.shift();
    for (let d = 0; d < 4; d++) {
      const nx = cur[0] + DIRS[d][0], ny = cur[1] + DIRS[d][1];
      const k = nx + ',' + ny;
      if (parent[k] !== undefined || !G.isFloor(nx, ny)) continue;
      parent[k] = cur[0] + ',' + cur[1];
      if (nx === tx && ny === ty) { found = true; break; }
      q.push([nx, ny]);
    }
  }
  const targetK = tx + ',' + ty;
  if (parent[targetK] === undefined) return null;
  let curK = targetK;
  while (parent[curK] !== startK) curK = parent[curK];
  const parts = curK.split(',');
  return [parseInt(parts[0], 10) - sx, parseInt(parts[1], 10) - sy];
}

function encounterDeathCause(G) {
  // logMsg keeps only the last 4 messages (messages[0] is loseGame's
  // death line, messages[1] the blow that killed the hero — the same
  // shape mc-phase4-balance.cjs relies on). Scan the whole window;
  // the death line itself matches none of these patterns. The ranged
  // and trap arms matter because a hero can die on the NEXT floor in
  // the same turn that slew the boss (see the slainThenDied outcome).
  const tail = (G.messages || []).join(' | ');
  if (/BONE SHATTER|TIDAL SURGE|EMBER NOVA|SPORE BURST|GRAVE CALL/.test(tail)) return 'boss special';
  if (/Spikes shoot up|poison dart hisses|dart trap fires/.test(tail)) return 'trap';
  if (/spits acid|shoots you|hurls a fireball|spores choke/.test(tail)) return 'ranged enemy';
  if (/hits you for|slams you for/.test(tail)) return 'boss melee';
  if (/explodes for 4/.test(tail)) return 'exploder blast';
  return 'other';
}

function encounter(diff, seed, floor) {
  const G = boot();
  const boss = arena(G, diff, seed, floor, null);
  const bossHp = boss.hp, bossAtk = boss.atk;
  const floorAtStart = G.floorNum;
  const gold0 = G.gold, drunk0 = G.totalPotionsDrunk;
  const dealt0 = G.runStats.damageDealt, taken0 = G.runStats.damageTaken;
  const slain0 = G.runStats.bossesSlain;
  let turns = 0;
  // Outcome has FOUR values. 'slainThenDied' is real and distinct:
  // one dispatchAction is atomic from the harness's side — the hero's
  // killing blow descends, and the endTurn inside that same action
  // lets the NEXT floor act. A hero can die there (Duchess/Delver
  // seed 20: slew the Duchess, descended to floor 11, shot dead by a
  // Crypt Archer in the same turn). That attempt slew the boss AND
  // died; counting it as plain 'dead' would understate boss-kill
  // performance, and counting it as 'bossSlain' would hide the death.
  // Its damageTaken therefore includes up to one enemyTurn on the next
  // floor — a documented measurement artifact, usually 0 (enemies
  // spawn away from the entry point).
  let bossSlainFlag = false;
  for (let t = 0; t < ENC_TURNS; t++) {
    if (G.gameState !== 'playing') break;
    if (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0) { bossSlainFlag = true; break; }
    turns++;
    if (G.player.hp <= 20 && G.player.potions > 0) { G.dispatchAction('drink'); continue; }
    const d = G.dist(boss.x, boss.y, G.player.x, G.player.y);
    if (d === 1) {
      G.dispatchAction('move', { dx: Math.sign(boss.x - G.player.x), dy: Math.sign(boss.y - G.player.y) });
    } else {
      const step = bfsStep(G, boss.x, boss.y);
      if (step) G.dispatchAction('move', { dx: step[0], dy: step[1] });
      else break; // no path to the boss: stall, reported as such
    }
    if (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0) { bossSlainFlag = true; break; }
  }
  if (!bossSlainFlag && (G.enemies.indexOf(boss) === -1 || G.floorNum !== floorAtStart || G.runStats.bossesSlain > slain0)) bossSlainFlag = true;
  let outcome;
  if (bossSlainFlag) outcome = (G.gameState === 'dead') ? 'slainThenDied' : 'bossSlain';
  else if (G.gameState === 'dead') outcome = 'dead';
  else if (G.gameState === 'won') outcome = 'bossSlain';
  else outcome = 'stalled';
  return {
    seed, diff, floor, outcome, turns,
    bossHp, bossAtk,
    heroHpEnd: G.player.hp,
    bossHpEnd: G.enemies.indexOf(boss) === -1 ? 0 : boss.hp,
    damageDealt: G.runStats.damageDealt - dealt0,
    damageTaken: G.runStats.damageTaken - taken0,
    potionsUsed: G.totalPotionsDrunk - drunk0,
    goldEarned: G.gold - gold0,
    cause: (outcome === 'dead' || outcome === 'slainThenDied') ? encounterDeathCause(G) : null,
    floorsReached: G.floorNum,
  };
}

const encRows = [];
let encErrors = 0, encInvalid = 0;
for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    const runs = [];
    for (const seed of ENC_SEEDS) {
      try {
        const r = encounter(diff, seed, floor);
        if (['bossSlain', 'slainThenDied', 'dead', 'stalled'].indexOf(r.outcome) === -1 || r.turns > ENC_TURNS
          || r.damageTaken < 0 || r.damageDealt < 0 || r.potionsUsed < 0 || r.potionsUsed > 2) encInvalid++;
        runs.push(r);
      } catch (e) {
        encErrors++;
        runs.push({ seed, diff, floor, outcome: 'ERROR', turns: 0, damageDealt: 0, damageTaken: 0, potionsUsed: 0, goldEarned: 0, cause: String(e && e.message ? e.message : e) });
      }
    }
    const slain = runs.filter((r) => r.outcome === 'bossSlain').length;
    const slainThenDied = runs.filter((r) => r.outcome === 'slainThenDied').length;
    const dead = runs.filter((r) => r.outcome === 'dead').length;
    const stalled = runs.filter((r) => r.outcome === 'stalled').length;
    const mean = (f) => runs.reduce((a, r) => a + (f(r) || 0), 0) / runs.length;
    const causes = {};
    runs.filter((r) => r.outcome === 'dead' || r.outcome === 'slainThenDied').forEach((r) => { causes[r.cause] = (causes[r.cause] || 0) + 1; });
    const meanTurnsSlain = slain ? runs.filter((r) => r.outcome === 'bossSlain').reduce((a, r) => a + r.turns, 0) / slain : 0;
    const meanTurnsDead = dead ? runs.filter((r) => r.outcome === 'dead').reduce((a, r) => a + r.turns, 0) / dead : 0;
    encRows.push({ floor, name: BOSS_NAMES[floor], diff, runs, slain, slainThenDied, dead, stalled,
      meanTurns: mean((r) => r.turns), meanTurnsSlain, meanTurnsDead,
      meanTaken: mean((r) => r.damageTaken), meanDealt: mean((r) => r.damageDealt),
      meanPotions: mean((r) => r.potionsUsed), meanGold: mean((r) => r.goldEarned), causes });
    console.log('CELL | ' + BOSS_NAMES[floor] + ' / ' + diff + ' | slain ' + slain + '/20, slainThenDied ' + slainThenDied + ', dead ' + dead + ', stalled ' + stalled
      + ' | outcomes: ' + runs.map((r) => (r.outcome === 'bossSlain' ? 'W' : r.outcome === 'slainThenDied' ? 'w' : r.outcome === 'dead' ? 'D' : r.outcome === 'stalled' ? 'S' : 'E')).join(''));
  }
}
check('ENC all 300 attempts executed (5 bosses x 3 difficulties x 20 seeds)', encRows.every((c) => c.runs.length === 20) && encRows.length === 15);
check('ENC no attempt threw an exception', encErrors === 0, 'errors=' + encErrors);
check('ENC every attempt ended in a valid state (outcome/turns/damage/potions in range)', encInvalid === 0, 'invalid=' + encInvalid);
check('ENC no attempt stalled at the 200-turn cap (a stall here would be a bot stall, D-8.8)',
  encRows.every((c) => c.stalled === 0), 'stalled=' + encRows.reduce((a, c) => a + c.stalled, 0));

console.log('\n=== (B) BOSS ENCOUNTERS — Knight, starting gear only, sane-targeting bot, 20 seeds/boss/difficulty, cap 200 turns ===');
console.log('bossSlain = boss killed and hero survived the turn (floor 25: run won; floors 5-20: descended). sD = slainThenDied:');
console.log('boss killed but the hero died on the next floor inside the same turn\'s endTurn (see encounter()). dmgTaken = damage taken');
console.log('per attempt (all attempts, incl. wins); sD attempts include up to one enemyTurn on the next floor.');
console.log('');
console.log('boss                  diff       slain   sD dead stall | meanTurns slain/dead | dmgTaken dmgDealt potions gold | death causes');
for (const c of encRows) {
  const causeStr = Object.keys(c.causes).sort().map((k) => k + ':' + c.causes[k]).join(', ') || '-';
  console.log(
    c.name.padEnd(22) + c.diff.padEnd(11)
    + String(c.slain).padStart(5) + String(c.slainThenDied).padStart(5) + String(c.dead).padStart(5) + String(c.stalled).padStart(6)
    + ' | ' + c.meanTurns.toFixed(1).padStart(9) + c.meanTurnsSlain.toFixed(1).padStart(6) + '/' + c.meanTurnsDead.toFixed(1).padStart(4)
    + ' | ' + c.meanTaken.toFixed(1).padStart(8) + c.meanDealt.toFixed(1).padStart(9) + c.meanPotions.toFixed(2).padStart(8) + c.meanGold.toFixed(1).padStart(5)
    + ' | ' + causeStr);
}
const totSlain = encRows.reduce((a, c) => a + c.slain, 0);
const totSD = encRows.reduce((a, c) => a + c.slainThenDied, 0);
const totDead = encRows.reduce((a, c) => a + c.dead, 0);
console.log('\nTOTAL (B) | 300 attempts: ' + totSlain + ' boss slain (hero survived), ' + totSD + ' slain-then-died, '
  + totDead + ' hero deaths to the boss, ' + encRows.reduce((a, c) => a + c.stalled, 0) + ' stalled.');

// ============================================================
// (C) KILL-PATH UNIFICATION PROOFS (D-8.3, decision (a))
// ============================================================
// Bomb arena: open room, hero at (10,10). Enemies are placed by hand
// at chosen tiles with chosen HP (bomb deals exactly 8). All runs use
// Wanderer / Knight / seed 7 unless stated. The base-commit (31286b3)
// behaviour was probed separately before the fix (see
// docs/release/PHASE8-WS5-RESULTS.md): bomb-killed wisps did NOT
// explode (hero 40 -> 40), bomb-killed splitters did NOT split
// (0 enemies left); bomb-killed elites DID drop relics and bomb-killed
// bosses DID descend — those two already worked.
function bombArena(G, floor, heroHp) {
  G.setDifficulty('wanderer');
  G.resetRun('knight');
  G.RNG.setSeed(7);
  G.floorNum = floor;
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) {
    G.grid.push([]);
    for (let x = 0; x < G.COLS; x++) G.grid[y].push(G.TILE_FLOOR);
  }
  G.enemies = []; G.items = []; G.stairs = null; G.traps = [];
  G.player.x = 10; G.player.y = 10;
  G.player.hp = heroHp; G.player.maxhp = heroHp;
  G.player.potions = 0;
  G.player.consumables = { bomb: 5, bandage: 0, smoke: 0 };
  G.player.relics = [];
  G.gameState = 'playing'; G.turnCount = 1;
  return G;
}
function placeEnemy(G, type, x, y, hp) {
  const e = G.makeEnemy(type, x, y);
  e.hp = hp; e.maxhp = Math.max(hp, e.maxhp);
  G.enemies.push(e);
  return e;
}
function placeElite(G, type, x, y, hp) {
  const e = G.makeEnemy(type, x, y);
  G.makeElite(e); // doubles maxhp and sets hp = maxhp — override after
  e.hp = hp;
  G.enemies.push(e);
  return e;
}
function placeBoss(G, floor, x, y, hp) {
  const b = floor === 5 ? G.makeEnemy('king', x, y) : G.makeBoss(floor, x, y);
  G.applyDifficultyToEnemy(b);
  b.hp = hp; b.maxhp = Math.max(hp, b.maxhp);
  G.enemies.push(b);
  return b;
}
function countMsg(G, re) { return G.messages.filter((m) => re.test(m)).length; }

// C1. A bomb-killed Volatile Wisp explodes onto the hero (4 damage,
// blast damage source) — the gap the unification closes.
{
  const G = bombArena(boot(), 1, 40);
  placeEnemy(G, 'wisp', 11, 10, 5);
  const gold0 = G.gold;
  G.useBomb();
  check('C1 bomb-killed wisp explodes: hero takes exactly the 4-damage blast',
    G.player.hp === 36 && G.runStats.damageTaken === 4, 'hp=' + G.player.hp + ' taken=' + G.runStats.damageTaken);
  check('C1 blast is recorded as its own damage source (kind blast, the wisp)',
    G.runStats.lastDamageSource && G.runStats.lastDamageSource.kind === 'blast'
    && G.runStats.lastDamageSource.name === 'Volatile Wisp',
    JSON.stringify(G.runStats.lastDamageSource));
  check('C1 blast log line present once', countMsg(G, /explodes for 4/) === 1);
  check('C1 bomb kill still pays loot', G.gold > gold0, 'gold ' + gold0 + ' -> ' + G.gold);
  check('C1 run continues (hero alive, still playing)', G.gameState === 'playing');
}

// C2. A bomb-killed Brood Slime splits into 2 Slime Mites.
{
  const G = bombArena(boot(), 1, 40);
  placeEnemy(G, 'broodslime', 11, 10, 5);
  G.useBomb();
  check('C2 bomb-killed splitter spawns 2 mites',
    G.enemies.length === 2 && G.enemies.every((e) => e.type === 'mite'),
    'enemies=' + G.enemies.map((e) => e.type + '@' + e.x + ',' + e.y).join(' '));
  check('C2 run continues after the split', G.gameState === 'playing');
}

// C3. The blast kills adjacent enemies (3 damage) but never chains:
// a second wisp caught in the blast is hurt, not detonated.
{
  const G = bombArena(boot(), 1, 40);
  placeEnemy(G, 'wisp', 11, 10, 5);          // bombed: explodes
  const skel = placeEnemy(G, 'skeleton', 11, 9, 3); // in blast radius: dies to 3
  const wisp2 = placeEnemy(G, 'wisp', 11, 11, 5);   // in blast radius: hurt, no chain
  const gold0 = G.gold;
  G.useBomb();
  check('C3 blast kills an adjacent enemy (skeleton, 3 hp vs 3 blast)',
    G.enemies.indexOf(skel) === -1, 'enemies=' + G.enemies.map((e) => e.type).join(','));
  check('C3 blast hurts but does NOT chain-detonate a second wisp (hp 5 -> 2, alive, no second blast)',
    G.enemies.indexOf(wisp2) !== -1 && wisp2.hp === 2 && countMsg(G, /explodes for 4/) === 1,
    'wisp2 hp=' + wisp2.hp + ' blasts=' + countMsg(G, /explodes for 4/));
  check('C3 hero takes exactly one 4-damage blast', G.player.hp === 36 && G.runStats.damageTaken === 4);
  check('C3 blast kill pays loot', G.gold > gold0);
}

// C4. A blast-killed elite drops a relic (the R-1 pipeline, reached
// through a bomb this time).
{
  const G = bombArena(boot(), 1, 40);
  placeEnemy(G, 'wisp', 11, 10, 5);
  placeElite(G, 'skeleton', 12, 10, 3);
  G.useBomb();
  check('C4 blast-killed elite drops a relic',
    G.player.relics.length === 1 && G.runStats.eliteKills === 1,
    'relics=' + JSON.stringify(G.player.relics) + ' eliteKills=' + G.runStats.eliteKills);
  check('C4 elite relic is logged', countMsg(G, /drops a relic:/) === 1);
}

// C5. A blast-killed boss descends (floor 5 -> 6), hero alive.
{
  const G = bombArena(boot(), 5, 40);
  placeEnemy(G, 'wisp', 11, 10, 5);
  placeBoss(G, 5, 12, 10, 3);
  G.useBomb();
  check('C5 blast-killed boss (floor 5) descends to floor 6',
    G.floorNum === 6 && G.gameState === 'playing', 'floor=' + G.floorNum + ' state=' + G.gameState);
}

// C6. A bomb-killed boss descends on floors 5/10/15/20.
for (const floor of [5, 10, 15, 20]) {
  const G = bombArena(boot(), floor, 40);
  placeBoss(G, floor, 11, 10, 5);
  G.useBomb();
  check('C6 bomb-killed boss descends (floor ' + floor + ' -> ' + (floor + 1) + ')',
    G.floorNum === floor + 1 && G.gameState === 'playing',
    'floor=' + G.floorNum + ' state=' + G.gameState);
}

// C7. A bomb-killed boss on floor 25 wins the run.
{
  const G = bombArena(boot(), 25, 40);
  placeBoss(G, 25, 11, 10, 5);
  G.useBomb();
  check('C7 bomb-killed boss (floor 25) wins the run',
    G.gameState === 'won' && G.floorNum === 25, 'floor=' + G.floorNum + ' state=' + G.gameState);
}

// C8a. A bomb that also kills the hero: wisp blast kills the hero AND
// the boss next to it — the run ends DEAD, no descend (floor 5).
// (The boss genuinely died to the blast, so bossesSlain counts it;
// only descend/win is suppressed.)
{
  const G = bombArena(boot(), 5, 3);
  placeEnemy(G, 'wisp', 11, 10, 5);
  const king = placeBoss(G, 5, 12, 10, 3);
  G.useBomb();
  check('C8a bomb kills hero + boss: run ends DEAD, no descend (floor stays 5)',
    G.gameState === 'dead' && G.floorNum === 5,
    'floor=' + G.floorNum + ' state=' + G.gameState);
  check('C8a the blast-killed boss is gone, and bossesSlain counts the genuine kill',
    G.enemies.indexOf(king) === -1 && G.runStats.bossesSlain === 1,
    'bossesSlain=' + G.runStats.bossesSlain);
  check('C8a death cause is the exploder blast',
    G.runStats.lastDamageSource && G.runStats.lastDamageSource.kind === 'blast',
    JSON.stringify(G.runStats.lastDamageSource));
}

// C8b. Same bomb, hero dies to the wisp blast before the bomb reaches
// the boss: the boss is never bombed (run already over), no descend.
{
  const G = bombArena(boot(), 5, 3);
  placeEnemy(G, 'wisp', 10, 11, 5); // enemies order: wisp first
  const king = placeBoss(G, 5, 11, 10, 5);
  G.useBomb();
  check('C8b hero dies to the blast first: run ends DEAD, boss never bombed (hp still 5), no descend',
    G.gameState === 'dead' && G.floorNum === 5 && G.enemies.indexOf(king) !== -1 && king.hp === 5,
    'floor=' + G.floorNum + ' state=' + G.gameState + ' king hp=' + king.hp);
}

// C8c. Order dependence, documented: boss first in the target order —
// the boss dies and the run descends before the wisp can explode, so
// the hero (who would have died to the blast) survives on the new floor.
{
  const G = bombArena(boot(), 5, 40);
  placeBoss(G, 5, 11, 10, 5);   // enemies order: boss first
  placeEnemy(G, 'wisp', 10, 11, 5);
  G.useBomb();
  check('C8c boss-first order: boss dies, run descends to floor 6, wisp never explodes (no blast line)',
    G.floorNum === 6 && G.gameState === 'playing' && countMsg(G, /explodes for 4/) === 0,
    'floor=' + G.floorNum + ' state=' + G.gameState + ' blasts=' + countMsg(G, /explodes for 4/));
}

// C9. Floor 25 variant of C8a: hero dies to the blast that also kills
// the Sovereign — DEAD, not won.
{
  const G = bombArena(boot(), 25, 3);
  placeEnemy(G, 'wisp', 11, 10, 5);
  placeBoss(G, 25, 12, 10, 3);
  G.useBomb();
  check('C9 bomb kills hero + Sovereign on floor 25: run ends DEAD, not won',
    G.gameState === 'dead' && G.floorNum === 25,
    'floor=' + G.floorNum + ' state=' + G.gameState);
}

// C10. Unchanged guards: no bombs / no targets spends nothing;
// damageEnemy on a non-listed enemy is a no-op.
{
  const G = bombArena(boot(), 1, 40);
  G.player.consumables.bomb = 0;
  placeEnemy(G, 'skeleton', 11, 10, 5);
  check('C10 useBomb with no bombs returns false and spends nothing',
    G.useBomb() === false && G.player.consumables.bomb === 0 && G.enemies.length === 1);
  const G2 = bombArena(boot(), 1, 40);
  check('C10 useBomb with no adjacent enemy returns false and keeps the bomb',
    G2.useBomb() === false && G2.player.consumables.bomb === 5);
  const ghost = G2.makeEnemy('skeleton', 11, 10);
  check('C10 damageEnemy on an enemy not in the list returns false',
    G2.damageEnemy(ghost, 8, 'test') === false);
}

console.log('\n=== (C) D-8.3 DECISION ===');
console.log('Decision (a): route bomb kills through the same onEnemyDeath pipeline as bump/pierce kills.');
console.log('Evidence: pre-fix probe on 31286b3 — bomb-killed wisp did not explode, bomb-killed splitter did not split,');
console.log('while bump-killed ones did (playerAttack calls onEnemyDeath; damageEnemy did not). Bomb-killed elites DID');
console.log('drop relics and bomb-killed bosses DID descend pre-fix, so only the death-effect half was missing.');
console.log('The fix is one call site + the same two guards playerAttack already has (floor/state after the pipeline,');
console.log('run-end stops the multi-target loop). Option (b) — keep separate — would have left a player-visible');
console.log('inconsistency (bombed wisps silently not exploding) with no compensating benefit. See');
console.log('docs/release/PHASE8-WS5-RESULTS.md for the full rationale, the order-dependence note (C8b/C8c), and');
console.log('the observed gaps left out of scope (no Acolyte heal-on-kill for bomb kills; blast-kill loot is still');
console.log('paid to a hero who died to the same blast — pre-existing R-1 behaviour).');

console.log('\nmc-phase8-ws5: ' + passes + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES:\n- ' + failures.join('\n- '));
  process.exit(1);
}
