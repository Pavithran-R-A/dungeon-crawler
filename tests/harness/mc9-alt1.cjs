'use strict';
// THE MOSSY CRYPT — MC9 §7 Alternate 1: difficulty-scoped Arm B cap (W-ALT1).
//
// Failing-first regression harness for the Alternate 1 mechanism
// (MC9_BALANCE_ANALYSIS_WAVE9.md §7 Alternate 1; MC9_VALIDATE_37_60_EVIDENCE.md
// §5.1): on Delver ONLY, floors F16-F24, at most THREE adjacent ordinary
// melee attackers may land a blow in one enemy phase — the three with the
// highest attack. The 4th+ adjacent striker is crowded out. Wanderer and
// Nightmare stay at max-2 on all floors; F25 stays at max-2 on ALL
// difficulties (so the Sovereign-mite interaction from INT-09-01 and the
// F25 result are untouched). Boss exemption, ranged/aura exemption, and
// both doses (F16-F19 28%, F21-F24 28%) are unchanged.
//
// Grounding (pooled seeds 13-24 + 25-36 + 37-60, n=192/difficulty, Wave 9
// integrated tip b5c00ec, bot v1.2): Delver 61/192 = 31.77% Wilson
// [25.6%, 38.7%] — entirely above the 10-25% band, over-band CONFIRMED;
// Delver F16->F20 pooled 0.902 (92/102). Doses are plateaued, so a
// Delver-only dose cut is predicted to move little — hence this cap
// mechanism, not a dose cut. Arm B moved Delver F16->F20 0.565 -> 0.783;
// loosening it to max-3 restores only the 3rd striker (only 7.8% of
// F16-19 phases have >=3 adjacent, per the Arm B re-pin), so expect a
// partial reversal: F16->F20 ~= 0.65-0.70, Delver wins ~= 6-8/48 tuning
// and ~= 11-14/48 fresh.
//
// Implementation shape (mirrors the Arm B pattern): two constants
// (MC9_ALT1_MAX_ADJ_STRIKES_DELVER = 3, MC9_ALT1_FLOOR_MAX = 24) + ONE
// helper (mc9ArmbMaxStrikes, consulted by the existing pre-pass
// mc9ArmbBeginPhase: 3 on Delver F16-24, 2 everywhere else the cap
// applies) + the existing gate inside enemyDamagePlayer, unchanged.
// The difficulty is read through effectiveDifficultyId() — the run's
// difficulty while a run is in progress (runDifficulty), the selection
// otherwise — so the harness and the sweep both scope by the run
// difficulty, never by the start-screen selection. No RNG is consumed
// by the mechanism itself; no enemy state is mutated.
//
// Dose arithmetic in the expectations below (28% integer-residue dose,
// accumulator reset on floor change — the freshFloor detour zeroes it
// before each check, same pattern as tests/harness/mc9-armb.cjs):
//   top-3 [10,8,6] dose-cut: 10->8, 8->5, 6->5 = 18 lost.
//   top-2 [10,8] dose-cut: 10->8, 8->5 = 13 lost.
//   F20/F25/F15 carry no dose: top-3 = 24, top-2 = 18, uncapped = 28.
//   Selection by atk [12,3,11,4] top-3 dose-cut: 12->9, 11->8, 4->3 = 20.
//   Boss exempt, Delver F21 [king 6, skel 10, 8, 6], list order:
//   6->5, 10->7, 8->6, 6->4 = 22 lost.
//
// Usage: node tests/harness/mc9-alt1.cjs
// Exits 0 only when every check passes.
//
// Checks:
//   A1  cap constants + floor bounds + helper exist with pre-registered values.
//   A2  Delver F16: 4 adjacent skeletons -> only top-3 strike (18 lost, dose-cut).
//   A3  Delver F21: top-3 strike (18 lost); reversed list order -> still 18;
//       selection is by atk (12/3/11/4 -> 20, not 15 for a list-order pick);
//       four equal-atk skeletons -> 22 lost (dose-cut from 30: 10->8, 10->7, 10->7).
//   A4  Delver F24: top-3 strike (18 lost, F21-F24 dose band).
//   A5  Delver F20: top-3 strike, no dose on the boss floor (24 lost).
//   A6  Delver F25: still capped at 2 (18 lost, no dose).
//   A7  Wanderer F16/F21: still capped at 2 (13 lost each, dose-cut).
//   A8  Nightmare F16/F21: still capped at 2 (13 lost each, dose-cut).
//   A9  Boss exempt on Delver F21: king (6) + top-3 skeletons = 22 lost.
//   A10 Delver F15: not capped (28 lost).
//   A11 The mechanism consumes no RNG (gated Delver enemyTurn).
//   A12 Determinism: same Delver F21 setup twice gives the same loss.
//   A13 Live difficulty scoping: the same F21 setup loses 13 as Wanderer
//       and 18 as Delver — the cap follows runDifficulty, it is not baked in.
const { boot, script } = require('./vm-boot.cjs');

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

const G = boot(script);

function freshPlayer() {
  return {
    x: 5, y: 5, hp: 1000, maxhp: 1000, weaponIdx: 0, potions: 2, flash: 0,
    classId: 'knight', classAtkBonus: 0, classCritBonus: 0, classDodgeBonus: 0,
    relics: [], bonusMaxHp: 0, bonusAtk: 0, potionBonus: 0, goldMult: 1,
    critChance: 0, dodgeChance: 0, lifesteal: 0, thorns: 0,
    consumables: { bomb: 0, bandage: 0, smoke: 0 },
  };
}
function skel(atk, x, y) {
  return { name: 'Skeleton', type: 'skeleton', hp: 100, maxhp: 100, atk, boss: false, x, y };
}
function king(atk, x, y) {
  return { name: 'The Bone King', type: 'king', hp: 100, maxhp: 100, atk, boss: true, x, y };
}
// The four orthogonal tiles adjacent to the hero at (5,5).
const ADJ = [[6, 5], [4, 5], [5, 6], [5, 4]];
function place(atks, mk) {
  return atks.map((a, i) => (mk || skel)(a, ADJ[i][0], ADJ[i][1]));
}
// Set the run difficulty for the phase (both the run record and the
// selection, so effectiveDifficultyId() reads it either way).
function setDiff(d) {
  G.runDifficulty = d;
  G.difficultyId = d;
}
// HP lost over one enemyTurn from the current setup.
function turnLoss() {
  const before = G.player.hp;
  G.enemyTurn();
  return before - G.player.hp;
}
// Force the dose residue to a known-zero state on `floor`
// (same pattern as the Arm B harness: register a detour floor first).
function freshFloor(n) {
  G.floorNum = n === 16 ? 10 : 16;
  const before = G.player.hp;
  G.enemyDamagePlayer(skel(1, 6, 5), 1);
  void before;
  G.floorNum = n;
  G.player.hp = 1000;
}
// Set up one enemy phase on `floor` with `foes` adjacent to the hero,
// running as difficulty `diff`.
function setupPhase(floor, foes, diff) {
  setDiff(diff || 'wanderer');
  G.player = freshPlayer();
  G.enemies = foes;
  G.floorNum = floor;
  G.turnCount = 2; // even: no ogre parity, no Bone King telegraph cycle
  G.gameState = 'playing';
  G.floats = [];
  freshFloor(floor);
}

// ---- A1: the cap constants + floor bounds + helper exist ----
check('A1 base cap is 2 strikes', G.MC9_ARMB_MAX_ADJ_STRIKES === 2, 'got ' + G.MC9_ARMB_MAX_ADJ_STRIKES);
check('A1 Delver cap is 3 strikes', G.MC9_ALT1_MAX_ADJ_STRIKES_DELVER === 3, 'got ' + G.MC9_ALT1_MAX_ADJ_STRIKES_DELVER);
check('A1 floor bound is 16+', G.MC9_ARMB_FLOOR_MIN === 16, 'got ' + G.MC9_ARMB_FLOOR_MIN);
check('A1 Alt1 scope ends at F24', G.MC9_ALT1_FLOOR_MAX === 24, 'got ' + G.MC9_ALT1_FLOOR_MAX);
check('A1 helper exists', typeof G.mc9ArmbMaxStrikes === 'function');

// ---- A2: Delver F16 — top-3 strike (dose-cut) ----
setupPhase(16, place([10, 8, 6, 4]), 'delver');
check('A2 Delver F16: 4 adjacent skeletons -> only top-3 strike (18 lost, dose-cut from 24)', turnLoss() === 18, 'got ' + (1000 - G.player.hp));
setupPhase(16, place([4, 6, 8, 10]), 'delver');
check('A2 Delver F16 reversed list order -> still 18', turnLoss() === 18);
setupPhase(16, place([10, 8]), 'delver');
check('A2 Delver F16 two adjacent skeletons unaffected by cap (13 lost, dose-cut from 18)', turnLoss() === 13);

// ---- A3: Delver F21 — top-3 strike (dose-cut), selection by atk ----
setupPhase(21, place([10, 8, 6, 4]), 'delver');
check('A3 Delver F21: 4 adjacent skeletons -> only top-3 strike (18 lost, dose-cut from 24)', turnLoss() === 18);
setupPhase(21, place([4, 6, 8, 10]), 'delver');
check('A3 Delver F21 reversed list order -> still 18', turnLoss() === 18);
setupPhase(21, place([12, 3, 11, 4]), 'delver');
check('A3 Delver F21 selection is by atk (12/3/11/4 -> 20 dose-cut, not 15)', turnLoss() === 20);
setupPhase(21, place([10, 10, 10, 10]), 'delver');
check('A3 Delver F21 four equal-atk skeletons -> 22 lost (dose-cut from 30)', turnLoss() === 22);
setupPhase(21, place([10, 8]), 'delver');
check('A3 Delver F21 two adjacent skeletons unaffected by cap (13 lost, dose-cut from 18)', turnLoss() === 13);

// ---- A4: Delver F24 — top-3 strike (F21-F24 dose band) ----
setupPhase(24, place([10, 8, 6, 4]), 'delver');
check('A4 Delver F24: 4 adjacent skeletons -> only top-3 strike (18 lost, dose-cut from 24)', turnLoss() === 18);

// ---- A5: Delver F20 — top-3 strike, no dose on the boss floor ----
setupPhase(20, place([10, 8, 6, 4]), 'delver');
check('A5 Delver F20: 4 adjacent skeletons -> only top-3 strike (24 lost, no dose)', turnLoss() === 24);

// ---- A6: Delver F25 — still capped at 2 ----
setupPhase(25, place([10, 8, 6, 4]), 'delver');
check('A6 Delver F25: still capped at 2 (18 lost, no dose)', turnLoss() === 18);

// ---- A7: Wanderer F16/F21 — still capped at 2 ----
setupPhase(16, place([10, 8, 6, 4]), 'wanderer');
check('A7 Wanderer F16: still capped at 2 (13 lost, dose-cut from 18)', turnLoss() === 13);
setupPhase(21, place([10, 8, 6, 4]), 'wanderer');
check('A7 Wanderer F21: still capped at 2 (13 lost, dose-cut from 18)', turnLoss() === 13);

// ---- A8: Nightmare F16/F21 — still capped at 2 ----
setupPhase(16, place([10, 8, 6, 4]), 'nightmare');
check('A8 Nightmare F16: still capped at 2 (13 lost, dose-cut from 18)', turnLoss() === 13);
setupPhase(21, place([10, 8, 6, 4]), 'nightmare');
check('A8 Nightmare F21: still capped at 2 (13 lost, dose-cut from 18)', turnLoss() === 13);

// ---- A9: boss exempt on Delver F21 ----
setupPhase(21, [king(6, 6, 5), skel(10, 4, 5), skel(8, 5, 6), skel(6, 5, 4)], 'delver');
check('A9 Delver F21: boss (6) + top-3 skeletons (10+8+6) = 22 lost (dose-cut from 30)', turnLoss() === 22);

// ---- A10: Delver F15 — not capped ----
setupPhase(15, place([10, 8, 6, 4]), 'delver');
check('A10 Delver F15: not capped (28 lost)', turnLoss() === 28);

// ---- A11: the mechanism consumes no RNG ----
let rngCalls = 0;
const origNext = G.RNG.next;
G.RNG.next = function () { rngCalls++; return origNext.apply(this, arguments); };
try {
  setupPhase(21, place([10, 8, 6, 4]), 'delver');
  turnLoss();
  setupPhase(22, place([12, 11, 9, 7]), 'delver');
  turnLoss();
} finally { G.RNG.next = origNext; }
check('A11 gated Delver enemyTurn consumes no RNG', rngCalls === 0, rngCalls + ' calls');

// ---- A12: determinism ----
setupPhase(21, place([10, 8, 6, 4]), 'delver');
const t1 = turnLoss();
setupPhase(21, place([10, 8, 6, 4]), 'delver');
const t2 = turnLoss();
check('A12 deterministic (same Delver F21 setup twice)', t1 === t2 && t1 === 18, 'got ' + t1 + ' / ' + t2);

// ---- A13: live difficulty scoping ----
setupPhase(21, place([10, 8, 6, 4]), 'wanderer');
const wLoss = turnLoss();
setupPhase(21, place([10, 8, 6, 4]), 'delver');
const dLoss = turnLoss();
check('A13 same F21 setup: Wanderer 13, Delver 18 (cap follows runDifficulty)', wLoss === 13 && dLoss === 18, 'got ' + wLoss + ' / ' + dLoss);

console.log('\nmc9-alt1: ' + passes.length + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) { console.log('failures: ' + failures.join('; ')); process.exit(1); }
process.exit(0);
