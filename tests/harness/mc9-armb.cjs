'use strict';
// THE MOSSY CRYPT — MC9 §7.3 Arm B: simultaneous-attack-pressure cap (W-ARMB).
//
// Failing-first regression harness for the Arm B counterplay mechanism
// (MC9_F6DOSE_DESIGN.md §3 arm B; MC9_ARMA_EVIDENCE.md §5.3; re-pinned in
// MC9_ARMB_EVIDENCE.md §1): on floors 16+ at most TWO adjacent ordinary
// melee attackers may land a blow in one enemy phase — the two with the
// highest attack. The 3rd+ adjacent striker is crowded out: its melee blow
// is suppressed (no damage, no thorns, no lastDamageSource). Bosses are
// exempt (they always strike); ranged attacks and auras are NOT melee
// strikes and are untouched; the Arm A F16-F19 dose still applies to the
// strikes that DO land (B4 checks the interaction).
//
// Re-pin grounding (Arm A tip 11e0ee1, seeds 13-24, bot v1.2):
//   - Lethal-phase predicted damage by adjacent count (all F16-19 combat
//     phases, Delver deep runs, n=4,976): adj 0 -> 1.89, adj 1 -> 2.99,
//     adj 2 -> 10.51, adj 3 -> 16.79, adj 4 -> 31.45 (attempted scale).
//     The 3rd/4th adjacent attacker is the lethal excess: the drink
//     headroom is ~18-20 HP, so adj<=2 phases are survivable and adj>=3
//     phases are not. Cap = 2 because it removes exactly the lethal
//     excess and nothing else (only 7.8% of phases have >=3 adjacent).
//   - Lethal-turn flips under the cap (dealt scale, two independent
//     computations bracket it): Delver F16-19 4/8, Delver F21-24 7-8/9,
//     Wanderer F16-19 5-7/7.
//   - Mean damage/phase under the cap: -12.0% on F16-19 (aM basis) —
//     a surgical tail cut, NOT another damage dose (the alternate
//     candidate, attack-every-other-turn, would cut -46.5% and was
//     rejected as a disguised dose).
// Scope: floors 16+ (NOT 16-19 only). The F21-24 second wall is the same
// burst shape with MORE adjacent attackers (lethal adjN 3.33 vs 2.13 on
// F16-19); scoping to F16+ addresses the burst mechanism wherever it
// binds instead of re-displacing the wall one band deeper. F1-F15 are
// bit-identical (the cap never engages below F16).
//
// Implementation shape (mirrors the Arm A pattern): ONE parameter
// (MC9_ARMB_MAX_ADJ_STRIKES = 2) + ONE pre-pass (mc9ArmbBeginPhase,
// called at the top of enemyTurn: snapshot the phase-start adjacent
// ordinary attackers, keep the two highest-atk) + ONE gate inside
// enemyDamagePlayer (the single funnel every damage branch uses).
// The gate sits AFTER the dodge roll so the RNG stream is preserved
// exactly (a suppressed strike still consumes its dodge roll, exactly
// as the baseline would — B8), and before the damage doses. No RNG is
// consumed by the mechanism itself. No enemy state is mutated.
//
// RE-BASELINE 2026-12-08 (W-INTEGRATE-9, Wave 9): the F21MECH 28% F21-F24
// dose (MC9_F21MECH_CUT_PERCENT = 28, one call site in enemyDamagePlayer
// AFTER the Arm A dose) now cuts every F21 damage number in this harness.
// The cap itself is intact: every B3/B5/B6/B7/B10 check below still
// asserts the same cap selection (top-2 strike, 3rd+ suppressed, boss
// exempt, ranged/aura not suppressed) — ONLY the expected damage totals
// changed, to the exact dose-cut values measured on the F21 tip
// (integer-residue dose, accumulator carried across the sequential F21
// checks in this file: 18->13, 23->17, 20->14, 10->8, 24->18, 10->7,
// 8->6, 9->6). No assertion weakened; no non-F21 expectation changed.
// Precedent: the V11 pin-update rule (expectations to intended
// behaviour, never loosened). F25/F15 checks (B11) are outside the
// F21-F24 band and unchanged.
//
// Usage: node tests/harness/mc9-armb.cjs
// Exits 0 only when every check passes.
//
// Checks:
//   B1  cap constant + floor bound + helper exist with pre-registered values.
//   B2  F1-F15 identity (enemyTurn end-to-end): F10, 4 adjacent skeletons
//       atk 10/8/6/4 -> all strike, 28 HP lost.
//   B3  F21 enemyTurn: 4 adjacent skeletons -> only the top-2 strike,
//       13 lost (18 pre-dose, F21 dose-cut); list-order independent
//       (reversed order -> still 13); selection is by atk
//       (12/3/11/4 -> 17 dose-cut, not 11 for a list-order pick).
//   B4  F16 enemyTurn: cap + Arm A dose interact correctly — the two
//       surviving strikes (10, 8) are dose-cut to 8 + 5 = 13 lost, and
//       the two suppressed strikes deal 0.
//   B5  boss exempt (enemyTurn): Bone King atk 6 adjacent + 3 skeletons
//       10/8/6 -> 6 + 10 + 8 = 24 pre-dose, 18 lost after the F21 dose
//       (6->5, 10->7, 8->6; boss does not consume a slot).
//   B6  ranged + aura not suppressed by the cap (direct
//       enemyDamagePlayer calls after the strike budget is exhausted):
//       a 3rd skeleton's melee -> 0, a distant archer's shot (dmg 9,
//       d=3) -> 6 (F21 dose-cut, cap does not suppress ranged), a
//       sporefiend aura (dmg 2, d=1) -> 2 (dose cut rounds to 0).
//   B7  the strike budget resets each phase (a second pre-pass lets the
//       same two strike again).
//   B8  the mechanism consumes no RNG (gated enemyTurn, knight, no relics).
//   B9  enemy objects untouched by suppression (hp unchanged; thorns 0).
//   B10 determinism: the same enemyTurn setup twice gives the same loss.
//   B11 scope: F25 capped (18 lost); F15 not capped (28 lost).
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
// Set up one enemy phase on `floor` with `foes` adjacent to the hero.
function setupPhase(floor, foes) {
  G.player = freshPlayer();
  G.enemies = foes;
  G.floorNum = floor;
  G.turnCount = 2; // even: no ogre parity, no Bone King telegraph cycle
  G.gameState = 'playing';
  G.floats = [];
}
// HP lost over one enemyTurn from the current setup.
function turnLoss() {
  const before = G.player.hp;
  G.enemyTurn();
  return before - G.player.hp;
}
// One landed hit of `dmg` by `foe` on the current floor; returns HP lost.
function hit(foe, dmg) {
  const before = G.player.hp;
  G.enemyDamagePlayer(foe, dmg);
  return before - G.player.hp;
}
// Force the Arm A dose residue to a known-zero state on `floor`
// (same pattern as the Arm A harness: register a detour floor first).
function freshFloor(n) {
  G.floorNum = n === 16 ? 10 : 16;
  hit(skel(1, 6, 5), 1);
  G.floorNum = n;
  G.player.hp = 1000;
}

// ---- B1: the cap constant + floor bound + helper exist ----
check('B1 cap is 2 strikes', G.MC9_ARMB_MAX_ADJ_STRIKES === 2, 'got ' + G.MC9_ARMB_MAX_ADJ_STRIKES);
check('B1 floor bound is 16+', G.MC9_ARMB_FLOOR_MIN === 16, 'got ' + G.MC9_ARMB_FLOOR_MIN);
check('B1 helper exists', typeof G.mc9ArmbBeginPhase === 'function');

// ---- B2: F1-F15 identity (enemyTurn end-to-end) ----
setupPhase(10, place([10, 8, 6, 4]));
const b2 = turnLoss();
check('B2 F10: 4 adjacent skeletons all strike (28 lost)', b2 === 28, 'got ' + b2);

// ---- B3: the cap on F21 (enemyTurn end-to-end) ----
setupPhase(21, place([10, 8, 6, 4]));
const b3a = turnLoss();
check('B3 F21: 4 adjacent skeletons -> only top-2 strike (13 lost, F21 dose-cut from 18)', b3a === 13, 'got ' + b3a);
setupPhase(21, place([4, 6, 8, 10]));
check('B3 F21 reversed list order -> still 13', turnLoss() === 13);
setupPhase(21, place([12, 3, 11, 4]));
check('B3 F21 selection is by atk (12/3/11/4 -> 17 dose-cut, not 11)', turnLoss() === 17);
setupPhase(21, place([10, 10, 10, 10]));
check('B3 F21 four equal-atk skeletons -> 14 lost (dose-cut from 20)', turnLoss() === 14);
setupPhase(21, place([10, 8]));
check('B3 F21 two adjacent skeletons unaffected by cap (13 lost, dose-cut from 18)', turnLoss() === 13);
setupPhase(21, place([10]));
check('B3 F21 one adjacent skeleton unaffected by cap (8 lost, dose-cut from 10)', turnLoss() === 8);

// ---- B4: F16 — cap + Arm A dose interact (survivors are dose-cut) ----
G.player = freshPlayer();
G.enemies = place([10, 8, 6, 4]);
G.turnCount = 2; G.gameState = 'playing'; G.floats = [];
freshFloor(16);
G.enemies = place([10, 8, 6, 4]);
const b4 = turnLoss();
// 10 -> 8 and 8 -> 5 under the 28% residue dose (10*28=280 cut 2 acc 80;
// 8*28=224+80=304 cut 3 acc 4); the suppressed 6 and 4 deal 0.
check('B4 F16: capped strikes dose-cut to 13 lost (8+5, suppressed deal 0)', b4 === 13, 'got ' + b4);

// ---- B5: boss exempt (enemyTurn end-to-end) ----
setupPhase(21, [king(6, 6, 5), skel(10, 4, 5), skel(8, 5, 6), skel(6, 5, 4)]);
check('B5 F21: boss (6) + top-2 skeletons (10+8) = 18 lost (dose-cut from 24)', turnLoss() === 18);

// ---- B6: ranged + aura untouched; 3rd melee suppressed (direct calls) ----
// Guarded: on the pristine tip the helper does not exist, so these checks
// fail (as they must) instead of crashing the red run.
const hasHelper = typeof G.mc9ArmbBeginPhase === 'function';
if (!hasHelper) {
  check('B6 1st allowed strike lands (10)', false, 'mc9ArmbBeginPhase missing');
  check('B6 2nd allowed strike lands (8)', false, 'mc9ArmbBeginPhase missing');
  check('B6 3rd adjacent melee suppressed (0)', false, 'mc9ArmbBeginPhase missing');
  check('B6 distant archer shot untouched with budget exhausted (9)', false, 'mc9ArmbBeginPhase missing');
  check('B6 sporefiend aura untouched with budget exhausted (2)', false, 'mc9ArmbBeginPhase missing');
  check('B7 new phase: 1st strike lands again (10)', false, 'mc9ArmbBeginPhase missing');
  check('B7 new phase: 2nd strike lands again (8)', false, 'mc9ArmbBeginPhase missing');
  check('B7 new phase: 3rd melee suppressed again (0)', false, 'mc9ArmbBeginPhase missing');
} else {
G.player = freshPlayer();
G.floorNum = 21; G.turnCount = 2; G.gameState = 'playing'; G.floats = [];
const s10 = skel(10, 6, 5), s8 = skel(8, 4, 5), s6 = skel(6, 5, 6);
G.enemies = [s10, s8, s6];
G.mc9ArmbBeginPhase();
check('B6 1st allowed strike lands (7, dose-cut from 10)', hit(s10, 10) === 7);
check('B6 2nd allowed strike lands (6, dose-cut from 8)', hit(s8, 8) === 6);
check('B6 3rd adjacent melee suppressed (0)', hit(s6, 6) === 0);
const archer = { name: 'Crypt Archer', type: 'archer', hp: 100, maxhp: 100, atk: 9, boss: false, x: 8, y: 5 };
check('B6 distant archer shot not suppressed by cap, dose-cut (6 from 9)', hit(archer, 9) === 6);
const spore = { name: 'Sporefiend', type: 'sporefiend', hp: 100, maxhp: 100, atk: 10, boss: false, x: 5, y: 4 };
check('B6 sporefiend aura untouched with budget exhausted (2)', hit(spore, 2) === 2);

// ---- B7: the strike budget resets each phase ----
G.mc9ArmbBeginPhase();
check('B7 new phase: 1st strike lands again (7, dose-cut from 10)', hit(s10, 10) === 7);
check('B7 new phase: 2nd strike lands again (6, dose-cut from 8)', hit(s8, 8) === 6);
check('B7 new phase: 3rd melee suppressed again (0)', hit(s6, 6) === 0);
} // end else (helper present)

// ---- B8: the mechanism consumes no RNG ----
let rngCalls = 0;
const origNext = G.RNG.next;
G.RNG.next = function () { rngCalls++; return origNext.apply(this, arguments); };
try {
  setupPhase(21, place([10, 8, 6, 4]));
  turnLoss();
  setupPhase(22, place([12, 11, 9, 7]));
  turnLoss();
} finally { G.RNG.next = origNext; }
check('B8 gated enemyTurn consumes no RNG', rngCalls === 0, rngCalls + ' calls');

// ---- B9: enemy objects untouched by suppression ----
setupPhase(21, place([10, 8, 6, 4]));
const hpBefore = G.enemies.map((e) => e.hp);
turnLoss();
check('B9 enemy hp untouched by suppression', G.enemies.every((e, i) => e.hp === hpBefore[i]));

// ---- B10: determinism ----
setupPhase(21, place([10, 8, 6, 4]));
const t1 = turnLoss();
setupPhase(21, place([10, 8, 6, 4]));
const t2 = turnLoss();
check('B10 deterministic (same setup twice)', t1 === t2 && t1 === 13, 'got ' + t1 + ' / ' + t2);

// ---- B11: scope — F25 capped, F15 not capped ----
setupPhase(25, place([10, 8, 6, 4]));
check('B11 F25 capped (18 lost)', turnLoss() === 18);
setupPhase(15, place([10, 8, 6, 4]));
check('B11 F15 not capped (28 lost)', turnLoss() === 28);

console.log('\nmc9-armb: ' + passes.length + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) { console.log('failures: ' + failures.join('; ')); process.exit(1); }
process.exit(0);
