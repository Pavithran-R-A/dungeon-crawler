'use strict';
// THE MOSSY CRYPT — MC9 §7.3 Arm A: F16-F19 incoming-damage dose (W-ARMA).
//
// Failing-first regression harness for the Arm A dose
// (MC9_F6DOSE_DESIGN.md §3 arm A; MC9_ARMA_EVIDENCE.md §2): a 28% cut to
// incoming damage per turn on floors 16-19 ONLY, as ONE named constant +
// ONE call site (enemyDamagePlayer — the single funnel every enemy
// damage branch uses, the same funnel the F6 dose uses).
//
// Dose derivation (evidence §2): the design's R2 target is F16
// damage/turn -26-29% (F16WALL §6 R2: 5.62 -> ~4.0). Re-pinned on the
// Wave 8 tip (14e5875, seeds 13-24, bot v1.2): F16 damage/turn
// 6.05 (mean of per-run damage/turns, Delver runs entering F16, n=23 —
// the F6DOSE_EXEC §2.1 convention). Absolute target: 6.05 x (1-0.28)
// = 4.36, range 4.30-4.48 for -26-29%. The dose percent is the R2
// target's integer midpoint (27.5 -> 28); it is a RELATIVE cut, so it
// does not depend on the absolute re-pinned level. Enemy identity is
// preserved exactly: types, counts, unlocks, composition unchanged —
// only the damage numbers passing through enemyDamagePlayer are cut.
// Traps are NOT scaled (separate path — triggerTrap in features.js).
// No F1-F15 change: the F6-F9 dose is a separate mechanism and must
// NOT be double-applied (A10 checks the interaction).
//
// Aggregate form (as the F6 dose): plain per-hit Math.round(dmg*0.72)
// cannot deliver a 28% aggregate cut on small hits — a 4-5 damage hit
// rounds back to itself. The cut is therefore applied with a
// deterministic INTEGER percent-point residue carried across landed
// hits WITHIN one floor (reset on floor change), so the aggregate cut
// over a floor is exactly 28% (+-1 HP residue) on every difficulty.
// No RNG is consumed. A hit is never reduced below 1.
//
// Usage: node tests/harness/mc9-arma.cjs
// Exits 0 only when every check passes.
//
// Checks:
//   A1  dose constant + floor bounds exist with the pre-registered values.
//   A2  outside the band (F1-15, F20, F25 — incl. every boss floor and
//       the F6-F9 dose band) the ARMA helper returns damage EXACTLY
//       unchanged, for every hit size 1-20.
//   A3  inside the band the AGGREGATE cut over a hit sequence is exactly
//       28% (+-1 HP residue): 10x10 -> 72, 10x5 -> 36, 20x4 -> 58 (+-1),
//       10x2 -> 14 (+-1), 100x3 -> 216.
//   A4  single-hit exactness on a fresh floor: 10 -> 8, 20 -> 15, and a
//       lone 5 -> 4 (residue rule, stated honestly, not hidden).
//   A5  per-hit bounds: no hit is ever increased, no hit is cut below 1,
//       no single hit is cut by more than ceil(28% of it).
//   A6  residue resets on floor change (no cross-floor carry) and never
//       leaks into a floor outside the band.
//   A7  determinism: the same hit sequence twice gives the same total.
//   A8  no RNG consumed by the dose (dodge skipped: knight, no relics).
//   A9  the enemy object is untouched by the dose (no hp change; thorns 0).
//   A10 no double-cut with the F6 dose: on F7 a 10x10 sequence loses 90
//       (F6 dose only); on F16 it loses 72 (Arm A only).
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
    x: 1, y: 1, hp: 1000, maxhp: 1000, weaponIdx: 0, potions: 2, flash: 0,
    classId: 'knight', classAtkBonus: 0, classCritBonus: 0, classDodgeBonus: 0,
    relics: [], bonusMaxHp: 0, bonusAtk: 0, potionBonus: 0, goldMult: 1,
    critChance: 0, dodgeChance: 0, lifesteal: 0, thorns: 0,
    consumables: { bomb: 0, bandage: 0, smoke: 0 },
  };
}
G.player = freshPlayer();
G.gameState = 'playing';
G.floats = [];

const FOE = { name: 'Skeleton', type: 'skeleton', hp: 100, maxhp: 100, atk: 5, boss: false, x: 0, y: 0 };

// Set the floor. NOTE: this alone does NOT reset the residue — the
// implementation keys the reset on floorNum CHANGE as observed by the
// next landed hit (the reset is lazy: it fires inside mc9ArmaApply,
// and a mere assignment to floorNum registers nothing). freshFloor()
// forces the reset for tests that need a known-zero starting residue:
// it lands a 1-damage hit on a detour floor, which registers the floor
// change with the dose, then moves to the target floor.
function setFloor(n) {
  G.floorNum = n;
  G.player.hp = 1000;
}
function freshFloor(n) {
  setFloor(n === 16 ? 10 : 16);
  hit(1); // registers the detour floor with the dose (no dose outside the band)
  setFloor(n);
}
// One landed hit of `dmg` on the current floor; returns HP lost.
function hit(dmg) {
  const before = G.player.hp;
  G.enemyDamagePlayer(FOE, dmg);
  return before - G.player.hp;
}
// Total HP lost over a sequence of identical hits on one floor,
// starting from a zero residue.
function sequence(floor, dmg, n) {
  freshFloor(floor);
  let lost = 0;
  for (let i = 0; i < n; i++) lost += hit(dmg);
  return lost;
}

// ---- A1: the dose constant + bounds exist with the pre-registered values ----
check('A1 cut percent is 28', G.MC9_ARMA_CUT_PERCENT === 28, 'got ' + G.MC9_ARMA_CUT_PERCENT);
check('A1 floor bounds are 16-19', G.MC9_ARMA_FLOOR_MIN === 16 && G.MC9_ARMA_FLOOR_MAX === 19,
  'got ' + G.MC9_ARMA_FLOOR_MIN + '-' + G.MC9_ARMA_FLOOR_MAX);
check('A1 helper exists', typeof G.mc9ArmaApply === 'function');

// ---- A2: exactly zero outside the band, every hit size, incl. boss floors ----
// The helper itself must be the identity outside 16-19 (incl. the F6-F9 band).
const OUTSIDE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25];
let a2ok = true, a2detail = '';
if (typeof G.mc9ArmaApply !== 'function') { a2ok = false; a2detail = 'mc9ArmaApply missing (see A1)'; }
for (const f of OUTSIDE) {
  if (!a2ok && a2detail === 'mc9ArmaApply missing (see A1)') break;
  for (let dmg = 1; dmg <= 20; dmg++) {
    G.floorNum = f;
    const got = G.mc9ArmaApply(dmg);
    if (got !== dmg) { a2ok = false; a2detail = 'F' + f + ' dmg ' + dmg + ' -> ' + got; break; }
  }
  if (!a2ok) break;
}
check('A2 helper identity outside band F1-15/F20/F25 (hit sizes 1-20)', a2ok, a2detail);

// ---- A3: aggregate cut is exactly 28% (+-1 HP residue) inside the band ----
const a3a = sequence(16, 10, 10);
check('A3 10x10 on F16 -> 72', a3a === 72, 'got ' + a3a);
check('A3 10x5 on F17 -> 36', sequence(17, 5, 10) === 36);
const a3c = sequence(18, 4, 20);
check('A3 20x4 on F18 -> 58 (+-1)', Math.abs(a3c - 58) <= 1, 'got ' + a3c);
const a3d = sequence(19, 2, 10);
check('A3 10x2 on F19 -> 14 (+-1)', Math.abs(a3d - 14) <= 1, 'got ' + a3d);
check('A3 100x3 on F16 -> 216', sequence(16, 3, 100) === 216);
const mixed = (() => {
  freshFloor(16);
  let lost = 0;
  const hits = [4, 5, 6, 7, 8, 9, 10];
  for (let r = 0; r < 10; r++) for (const d of hits) lost += hit(d);
  const total = 10 * (4 + 5 + 6 + 7 + 8 + 9 + 10);
  return { lost, total, expect: Math.round(total * 0.72) };
})();
check('A3 mixed 10x[4..10] on F16 -> 353 (+-1)', Math.abs(mixed.lost - 353) <= 1,
  'lost ' + mixed.lost + ' of ' + mixed.total);

// ---- A4: single-hit exactness on a fresh floor ----
// 10 -> 8 (cut 2, residue 80); 20 -> 15 (cut 5, residue 60);
// lone 5 -> 4 (5*28=140, cut 1 at once); second 5 -> 4 (residue pays out).
freshFloor(16); check('A4 fresh-floor 10 -> 8', hit(10) === 8);
freshFloor(17); check('A4 fresh-floor 20 -> 15', hit(20) === 15);
freshFloor(18); check('A4 lone 5 -> 4', hit(5) === 4);
freshFloor(18); hit(5); check('A4 second 5 -> 4', hit(5) === 4);
freshFloor(19); check('A4 lone 1 -> 1 (never below 1)', hit(1) === 1);

// ---- A5: per-hit bounds ----
let a5ok = true, a5detail = '';
for (const f of [16, 17, 18, 19]) {
  setFloor(f);
  for (let dmg = 1; dmg <= 20; dmg++) {
    for (let i = 0; i < 3; i++) {
      const lost = hit(dmg);
      const cut = dmg - lost;
      if (lost < 1 || lost > dmg || cut > Math.ceil(dmg * 0.28)) {
        a5ok = false; a5detail = 'F' + f + ' dmg ' + dmg + ' lost ' + lost; break;
      }
    }
    if (!a5ok) break;
  }
  if (!a5ok) break;
}
check('A5 per-hit bounds (1<=lost<=dmg, cut<=ceil(28%))', a5ok, a5detail);

// ---- A6: residue resets on floor change, never leaks outside the band ----
setFloor(16); hit(5); // residue 40 on F16 (5*28=140, cut 1, acc 40)
setFloor(17); check('A6 fresh F17 after F16 residue: lone 5 -> 4', hit(5) === 4);
setFloor(16); hit(5); // residue 40 on F16 again
setFloor(20); check('A6 F20 after F16 residue: 5 -> 5 (no dose, no leak)', hit(5) === 5);
setFloor(16); check('A6 back on F16: lone 5 -> 4 (reset, not carried)', hit(5) === 4);

// ---- A7: determinism — same sequence twice from a zero residue, same total ----
const t1 = sequence(16, 7, 25);
const t2 = sequence(16, 7, 25); // sequence() resets via freshFloor each time
check('A7 deterministic (25x7 twice)', t1 === t2 && t1 === 126, 'got ' + t1 + ' / ' + t2);

// ---- A8: no RNG consumed by the dose ----
let rngCalls = 0;
const origNext = G.RNG.next;
G.RNG.next = function () { rngCalls++; return origNext.apply(this, arguments); };
try {
  sequence(16, 6, 10);
  sequence(19, 9, 10);
} finally { G.RNG.next = origNext; }
check('A8 dose consumes no RNG', rngCalls === 0, rngCalls + ' calls');

// ---- A9: the enemy object is untouched ----
setFloor(16);
FOE.hp = 100;
hit(10);
check('A9 enemy hp untouched by dose', FOE.hp === 100, 'hp ' + FOE.hp);

// ---- A10: no double-cut with the F6 dose (enemyDamagePlayer end-to-end) ----
check('A10 F7 10x10 -> 90 (F6 dose only, no Arm A cut)', sequence(7, 10, 10) === 90,
  'got ' + sequence(7, 10, 10));
check('A10 F16 10x10 -> 72 (Arm A only, no F6 dose cut)', sequence(16, 10, 10) === 72);

console.log('\nmc9-arma: ' + passes.length + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) { console.log('failures: ' + failures.join('; ')); process.exit(1); }
process.exit(0);
