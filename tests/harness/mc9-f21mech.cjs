'use strict';
// THE MOSSY CRYPT — MC9 §7.5 F21MECH: F21-24 incoming-damage dose (W-F21MECH).
//
// Failing-first regression harness for the F21+ mechanism
// (MC9_F6DOSE_DESIGN.md §7.5; re-pinned in MC9_F21MECH_EVIDENCE.md §1):
// a 28% cut to incoming ENEMY damage on floors 21-24 only — the same
// dose value Arm A proved on F16-19, extended to the second wall's band
// as a disjoint scope (never the same hit as the Arm A dose). The Arm B
// cap (max 2 adjacent melee strikers, F16+) is untouched and composes:
// the surviving strikes are dose-cut (F12 checks the interaction).
// Boss floors F20/F25 are OUTSIDE the band by scope, so boss identity
// (Spore Mother, Sovereign) is untouched by construction.
//
// Re-pin grounding (Arm B tip c3a12b6, seeds 13-24, bot v1.2):
//   - F21 is a step change, not a diluted F19: Delver dmg/turn 3.72 ->
//     8.92, damage-to-clear 5.5 -> 11.3/combat-turn, enemy count 38 ->
//     42, atkSum 309 -> 391, biome fungal -> bone (sporefiend/aura
//     weight 0; trace aura 0.00 on all F21-24 floors). F23 is the
//     hottest Delver floor (12.38). Wanderer F21: 22.11 dmg/turn,
//     meanAdj 2.75, share >=2 adjacent 0.881, 0.19 kills/combat-turn.
//   - Entry state does NOT explain F21 deaths: entry HP% 78.0/77.7,
//     entry potions 38.8/32.0; die-on-F21 vs survive-past-F21 Delver
//     entry HP% 74.9 vs 79.3, potions 36.6 vs 39.8 (rejected lever).
//   - Fountains: F21 0/24 runs (relief gap 3 from F18 merchant; due
//     at gap >3 -> F22 12/12). Sustain stock is not binding
//     (rejected lever). Merchant floors are [3,8,13,18,23] by design;
//     F23 already has one; deaths hold mean 4,019 gold (rejected).
//   - True potion heal is 16 + relic potionBonus + milestone
//     potionBonus (mean ~28-30 HP at F21, NOT 30% maxHP): Wanderer
//     F21 mean healing margin +5.89 (thinnest in the band; 1/7 runs
//     negative) -> +12.08 at a 28% dose. Delver F21 margin +19.89.
//   - Lethal-turn dose-response (cap-adjusted dealt, BOTH bounds
//     agree): Delver F21-24 flips plateau 7/13 at 15-30%; Wanderer
//     F21 (pessimistic bound) flips 4/7 at 15%, 5/7 at 25-28%, 6/7
//     at 40%. Median minCut: Delver 12%, Wanderer 14% (pessimistic).
//     28% sits on the Delver plateau and near the top of the
//     Wanderer curve; 40% buys nothing on Delver (flat 7/13) and is
//     outside the proven dose range (rejected as escalation); 15%
//     leaves Wanderer at 4/7 with margin +8.6 (rejected as weak on
//     the binding difficulty).
//   - F20 boss is NOT the wall: F20->F21 0.944 Delver (17/18), 1.000
//     Wanderer (7/7) — design §7.5 bar >=0.80, met. F25 is NOT a
//     wall for arrivals: 3/3 Delver reachers win, 0 F25 deaths,
//     dmg/turn 1.19.
//
// Implementation shape (mirrors the Arm A pattern exactly): ONE
// parameter (MC9_F21MECH_CUT_PERCENT = 28) + ONE floor band
// (MC9_F21MECH_FLOOR_MIN = 21, MC9_F21MECH_FLOOR_MAX = 24) + ONE call
// site (dmg = mc9F21Apply(dmg) in enemyDamagePlayer, immediately after
// the Arm A call; bands never overlap, so no hit is ever double-cut).
// Same integer-residue aggregate form as the Arm A dose: deterministic,
// no RNG, resets on floor change, never reduces a hit below 1, accounts
// only the cut actually applied. Traps are NOT scaled (separate path).
// Revert: delete the mc9F21Apply call below (or set the percent to 0).
//
// Usage: node tests/harness/mc9-f21mech.cjs
// Exits 0 only when every check passes.
//
// Checks:
//   F1  dose constant + floor bounds + helper exist (28, 21-24).
//   F2  helper identity outside the band: F20/F25 boss floors, F15,
//       F10, F19 — 10x10 -> 100 (no leak onto the boss floors or F19).
//   F3  aggregate cut exactly 28% on F21: 10 hits of 10 -> 72 total.
//   F4  single-hit exactness with residue (10 -> 8, then 10 -> 7,
//       then 10 -> 7, then 10 -> 7, then 10 -> 7, then 10 -> 8).
//   F5  per-hit bounds: lone 1 stays 1; a 2-hit never drops below 1.
//   F6  residue resets on floor change (F21 -> F22 restarts the
//       sequence at 8, not mid-cycle).
//   F7  determinism: the same hit sequence twice gives the same total.
//   F8  no RNG consumed by the dose (direct calls).
//   F9  enemy objects untouched by the dose.
//   F10 no double-cut with the Arm A dose: F16 10x10 -> 72 (Arm A
//       only), F21 10x10 -> 72 (F21 only), and an F16->F21 floor
//       change does not stack (each floor's residue is independent).
//   F11 end-to-end enemyTurn: F21 two adjacent skeletons 10/8 ->
//       dose-cut 8+5 = 13 lost; F20 boss floor 10/8 -> 18 lost (no
//       dose); F25 10/8 -> 18 lost (no dose); F19 10/8 -> 13 lost
//       (Arm A dose only — the F21 dose must not leak to F19).
//   F12 end-to-end composition: F21 four adjacent skeletons
//       10/8/6/4 -> cap keeps top-2 (10, 8), dose cuts them to
//       8+5 = 13 lost (suppressed 6/4 deal 0).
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
const ADJ = [[6, 5], [4, 5], [5, 6], [5, 4]];
function place(atks) {
  return atks.map((a, i) => skel(a, ADJ[i][0], ADJ[i][1]));
}
function setupPhase(floor, foes) {
  G.player = freshPlayer();
  G.enemies = foes;
  G.floorNum = floor;
  G.turnCount = 2; // even: no ogre parity, no Bone King telegraph cycle
  G.gameState = 'playing';
  G.floats = [];
}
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
// Force both dose residues to a known-zero state on `floor` (same
// pattern as the Arm A/Arm B harnesses: register a detour floor first;
// each dose helper tracks its own floor and resets on change).
function freshFloor(n) {
  G.floorNum = n === 21 ? 10 : 21;
  G.player = freshPlayer();
  G.enemies = [];
  G.turnCount = 2; G.gameState = 'playing'; G.floats = [];
  hit(skel(1, 6, 5), 1);
  G.floorNum = n;
  G.player.hp = 1000;
}
// Total HP lost over `hits` direct calls of `dmg` each on `floor`.
function directTotal(floor, dmg, hits) {
  freshFloor(floor);
  let lost = 0;
  for (let i = 0; i < hits; i++) lost += hit(skel(dmg, 6, 5), dmg);
  return lost;
}

// ---- F1: the dose constant + floor bounds + helper exist ----
check('F1 dose is 28%', G.MC9_F21MECH_CUT_PERCENT === 28, 'got ' + G.MC9_F21MECH_CUT_PERCENT);
check('F1 floor band is 21-24', G.MC9_F21MECH_FLOOR_MIN === 21 && G.MC9_F21MECH_FLOOR_MAX === 24,
  'got ' + G.MC9_F21MECH_FLOOR_MIN + '-' + G.MC9_F21MECH_FLOOR_MAX);
check('F1 helper exists', typeof G.mc9F21Apply === 'function');

// ---- F2: helper identity outside the band (no leak) ----
// F20/F25 boss floors, F15, F10: neither dose applies -> 100.
// F19: the Arm A dose applies (72) — the F21 dose must NOT stack on
// top of it (a double-cut would give ~52, not 72).
for (const fl of [20, 25, 15, 10]) {
  check('F2 F' + fl + ' identity: 10x10 -> 100', directTotal(fl, 10, 10) === 100,
    'got ' + directTotal(fl, 10, 10));
}
check('F2 F19 Arm A only: 10x10 -> 72 (no F21 stacking)', directTotal(19, 10, 10) === 72,
  'got ' + directTotal(19, 10, 10));

// ---- F3: aggregate cut exactly 28% on F21 ----
const f3 = directTotal(21, 10, 10);
check('F3 F21: 10 hits of 10 -> 72 total (28% cut)', f3 === 72, 'got ' + f3);

// ---- F4: single-hit exactness with residue ----
// 10*28=280 -> cut 2 (acc 80) -> 8; then 280+80=360 -> cut 3 (acc 60)
// -> 7; 340 -> cut 3 (acc 40) -> 7; 320 -> cut 3 (acc 20) -> 7;
// 300 -> cut 3 (acc 0) -> 7; 280 -> cut 2 (acc 80) -> 8.
freshFloor(21);
const seq = [];
for (let i = 0; i < 6; i++) seq.push(hit(skel(10, 6, 5), 10));
check('F4 F21 hit sequence 8,7,7,7,7,8', JSON.stringify(seq) === JSON.stringify([8, 7, 7, 7, 7, 8]),
  'got ' + JSON.stringify(seq));

// ---- F5: per-hit bounds ----
// A lone 1-hit never drops below 1, and a 1-hit never drops below 1
// even when the residue would cut it (10-hit leaves acc 80; a 1-hit
// then owes cut 1, capped to 0 by the never-below-1 rule).
freshFloor(21);
check('F5 lone 1 stays 1', hit(skel(1, 6, 5), 1) === 1);
freshFloor(21);
hit(skel(10, 6, 5), 10); // 8 dealt, acc 80
check('F5 a 1-hit with residue never drops below 1', hit(skel(1, 6, 5), 1) === 1);
freshFloor(21);
check('F5 a 3-hit is uncut at zero residue (3*28=84, cut 0)', hit(skel(3, 6, 5), 3) === 3);

// ---- F6: residue resets on floor change ----
freshFloor(21);
hit(skel(10, 6, 5), 10); // 8 (acc 80)
hit(skel(10, 6, 5), 10); // 7 (acc 60)
G.floorNum = 22;
G.player.hp = 1000;
check('F6 F21->F22 restarts the sequence at 8', hit(skel(10, 6, 5), 10) === 8);

// ---- F7: determinism ----
const d1 = directTotal(21, 10, 10);
const d2 = directTotal(21, 10, 10);
check('F7 deterministic (same sequence twice)', d1 === d2 && d1 === 72, 'got ' + d1 + ' / ' + d2);

// ---- F8: no RNG consumed by the dose ----
let rngCalls = 0;
const origNext = G.RNG.next;
G.RNG.next = function () { rngCalls++; return origNext.apply(this, arguments); };
try {
  directTotal(21, 10, 10);
  directTotal(23, 7, 5);
} finally { G.RNG.next = origNext; }
check('F8 dose consumes no RNG', rngCalls === 0, rngCalls + ' calls');

// ---- F9: enemy objects untouched by the dose ----
setupPhase(21, place([10, 8]));
const hpBefore = G.enemies.map((e) => e.hp);
turnLoss();
check('F9 enemy hp untouched by the dose', G.enemies.every((e, i) => e.hp === hpBefore[i]));

// ---- F10: no double-cut with the Arm A dose ----
// F16: Arm A only -> 72. F21: F21 dose only -> 72. A floor change
// F16 -> F21 restarts each residue independently (no stacking).
check('F10 F16 10x10 -> 72 (Arm A only)', directTotal(16, 10, 10) === 72);
check('F10 F21 10x10 -> 72 (F21 dose only)', directTotal(21, 10, 10) === 72);
freshFloor(16);
let f10 = 0;
for (let i = 0; i < 5; i++) f10 += hit(skel(10, 6, 5), 10); // 8+7+7+7+7 = 36
G.floorNum = 21;
G.player.hp = 1000;
for (let i = 0; i < 5; i++) f10 += hit(skel(10, 6, 5), 10); // fresh residue: 8+7+7+7+7 = 36
check('F10 F16->F21 five+five hits -> 72 (no stacking)', f10 === 72, 'got ' + f10);

// ---- F11: end-to-end enemyTurn — band scope ----
// F21: two adjacent skeletons 10/8, cap does not bind at 2 adjacent;
// dose cuts them 10->8, 8->5 (residue as in F4) = 13 lost.
setupPhase(21, place([10, 8]));
freshFloor(21);
G.player = freshPlayer();
G.enemies = place([10, 8]);
G.turnCount = 2; G.gameState = 'playing'; G.floats = [];
const f11a = turnLoss();
check('F11 F21: two adjacent skeletons dose-cut to 13 lost (8+5)', f11a === 13, 'got ' + f11a);
// F20 boss floor: no dose -> 18 lost.
setupPhase(20, place([10, 8]));
check('F11 F20 boss floor: no dose (18 lost)', turnLoss() === 18);
// F25 boss floor: no dose -> 18 lost.
setupPhase(25, place([10, 8]));
check('F11 F25 boss floor: no dose (18 lost)', turnLoss() === 18);
// F19: Arm A dose only -> 13 lost (the F21 dose must not leak to F19).
setupPhase(19, place([10, 8]));
freshFloor(19);
G.player = freshPlayer();
G.enemies = place([10, 8]);
G.turnCount = 2; G.gameState = 'playing'; G.floats = [];
check('F11 F19: Arm A dose only (13 lost)', turnLoss() === 13);

// ---- F12: end-to-end composition — cap + F21 dose on F21 ----
// Four adjacent skeletons 10/8/6/4: the cap keeps the top-2 (10, 8),
// the F21 dose cuts them to 8+5 = 13 lost; the suppressed 6/4 deal 0.
setupPhase(21, place([10, 8, 6, 4]));
freshFloor(21);
G.player = freshPlayer();
G.enemies = place([10, 8, 6, 4]);
G.turnCount = 2; G.gameState = 'playing'; G.floats = [];
const f12 = turnLoss();
check('F12 F21: capped strikes dose-cut to 13 lost (8+5, suppressed deal 0)', f12 === 13, 'got ' + f12);

console.log('\nmc9-f21mech: ' + passes.length + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) { console.log('failures: ' + failures.join('; ')); process.exit(1); }
process.exit(0);
