'use strict';
// THE MOSSY CRYPT — MC9 Wave D: F6-F9 incoming-damage dose (W-F6DOSE-EXEC).
//
// Failing-first regression harness for the dose arm (MC9_F6DOSE_DESIGN.md
// §2.2, arm 2 of the §7.4 matrix): a 10% cut to incoming damage per turn
// on floors 6-9 ONLY, as ONE named constant + ONE call site
// (enemyDamagePlayer — the single funnel every enemy damage branch
// uses). Re-derived dose: 10% CONFIRMED on the MC-121 corrected
// baseline (see MC9_F6DOSE_EXEC_EVIDENCE.md §1).
//
// Why the aggregate form matters: plain per-hit Math.round(dmg*0.9)
// cannot deliver a 10% aggregate cut on small hits — a 4-5 damage hit
// rounds back to itself, so it realizes only ~5% on Delver and ~9% on
// Wanderer (count-weighted, measured in the evidence file). The dose is
// therefore applied with a deterministic residue carried across landed
// hits WITHIN one floor (reset on floor change), so the aggregate cut
// over a floor is exactly 10% (±1 HP residue) on every difficulty. The
// residue is INTEGER percent-points, never floats: (1 - 0.9) is
// 0.09999999999999998 in binary, and a float residue under-delivers by
// 1 HP per 10-hit run (caught by D3/D7 on the first implementation).
// No RNG is consumed. Traps are NOT scaled (separate path,
// environmental damage — triggerTrap in features.js).
//
// Usage: node tests/harness/mc9-f6dose.cjs
// Exits 0 only when every check passes.
//
// Checks:
//   D1  dose constant + floor bounds exist with the pre-registered values.
//   D2  outside the band (F1-5, F10, F15, F20, F25 — incl. every boss
//       floor) damage is EXACTLY unchanged, for every hit size 1-20.
//   D3  inside the band the AGGREGATE cut over a hit sequence is exactly
//       10% (±1 HP residue): 10x10 -> 90, 10x5 -> 45, 20x4 -> 72,
//       10x2 -> 18, 100x3 -> 270.
//   D4  single-hit exactness on a fresh floor: 10 -> 9, 20 -> 18, and a
//       lone 5 -> 5 (residue 0.5, cut lands on the next hit — the residue
//       rule, stated honestly, not hidden).
//   D5  per-hit bounds: no hit is ever increased, no hit is cut below 1,
//       no single hit is cut by more than ceil(10% of it).
//   D6  residue resets on floor change (no cross-floor carry) and never
//       leaks into a floor outside the band.
//   D7  determinism: the same hit sequence twice gives the same total.
//   D8  no RNG consumed by the dose (dodge skipped: knight, no relics).
//   D9  the enemy object is untouched by the dose (no hp change; thorns 0).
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
// next landed hit (the reset is lazy: it fires inside mc9F6DoseApply,
// and a mere assignment to floorNum registers nothing). A sequence that
// starts on the same floor as the previous one therefore inherits its
// residue — correct in real play, where the residue is floor-scoped and
// floors are never re-entered (and a save/load starts a fresh VM, so
// the residue starts at zero). freshFloor() forces the reset for tests
// that need a known-zero starting residue: it lands a 1-damage hit on a
// detour floor, which registers the floor change with the dose, then
// moves to the target floor.
function setFloor(n) {
  G.floorNum = n;
  G.player.hp = 1000;
}
function freshFloor(n) {
  setFloor(n === 6 ? 10 : 6);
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

// ---- D1: the dose constant + bounds exist with the pre-registered values ----
check('D1 cut percent is 10', G.MC9_F6DOSE_CUT_PERCENT === 10, 'got ' + G.MC9_F6DOSE_CUT_PERCENT);
check('D1 floor bounds are 6-9', G.MC9_F6DOSE_FLOOR_MIN === 6 && G.MC9_F6DOSE_FLOOR_MAX === 9,
  'got ' + G.MC9_F6DOSE_FLOOR_MIN + '-' + G.MC9_F6DOSE_FLOOR_MAX);
check('D1 helper exists', typeof G.mc9F6DoseApply === 'function');

// ---- D2: exactly zero outside the band, every hit size, incl. boss floors ----
const OUTSIDE = [1, 2, 3, 4, 5, 10, 15, 20, 25];
let d2ok = true, d2detail = '';
for (const f of OUTSIDE) {
  for (let dmg = 1; dmg <= 20; dmg++) {
    setFloor(f);
    const lost = hit(dmg);
    if (lost !== dmg) { d2ok = false; d2detail = 'F' + f + ' dmg ' + dmg + ' lost ' + lost; break; }
  }
  if (!d2ok) break;
}
check('D2 zero outside band F1-5/F10/F15/F20/F25 (hit sizes 1-20)', d2ok, d2detail);

// ---- D3: aggregate cut is exactly 10% (±1 HP residue) inside the band ----
const d3a = sequence(6, 10, 10);
check('D3 10x10 on F6 -> 90', d3a === 90, 'got ' + d3a);
check('D3 10x5 on F7 -> 45', sequence(7, 5, 10) === 45);
check('D3 20x4 on F8 -> 72', sequence(8, 4, 20) === 72);
check('D3 10x2 on F9 -> 18', sequence(9, 2, 10) === 18);
check('D3 100x3 on F6 -> 270', sequence(6, 3, 100) === 270);
const mixed = (() => {
  freshFloor(6);
  let lost = 0;
  const hits = [4, 5, 6, 7, 8, 9, 10];
  for (let r = 0; r < 10; r++) for (const d of hits) lost += hit(d);
  const total = 10 * (4 + 5 + 6 + 7 + 8 + 9 + 10);
  return { lost, total, expect: Math.round(total * 0.9) };
})();
check('D3 mixed 10x[4..10] on F6 -> 441 (±1)', Math.abs(mixed.lost - 441) <= 1,
  'lost ' + mixed.lost + ' of ' + mixed.total);

// ---- D4: single-hit exactness on a fresh floor ----
freshFloor(6); check('D4 fresh-floor 10 -> 9', hit(10) === 9);
freshFloor(7); check('D4 fresh-floor 20 -> 18', hit(20) === 18);
freshFloor(8); check('D4 lone 5 -> 5 (residue 0.5, cut lands next hit)', hit(5) === 5);
freshFloor(8); hit(5); check('D4 second 5 -> 4 (residue pays out)', hit(5) === 4);
freshFloor(9); check('D4 lone 1 -> 1 (never below 1)', hit(1) === 1);

// ---- D5: per-hit bounds ----
let d5ok = true, d5detail = '';
for (const f of [6, 7, 8, 9]) {
  setFloor(f);
  for (let dmg = 1; dmg <= 20; dmg++) {
    for (let i = 0; i < 3; i++) {
      const lost = hit(dmg);
      const cut = dmg - lost;
      if (lost < 1 || lost > dmg || cut > Math.ceil(dmg * 0.1)) {
        d5ok = false; d5detail = 'F' + f + ' dmg ' + dmg + ' lost ' + lost; break;
      }
    }
    if (!d5ok) break;
  }
  if (!d5ok) break;
}
check('D5 per-hit bounds (1<=lost<=dmg, cut<=ceil(10%))', d5ok, d5detail);

// ---- D6: residue resets on floor change, never leaks outside the band ----
setFloor(6); hit(5); // residue 0.5 on F6
setFloor(7); check('D6 fresh F7 after F6 residue: lone 5 -> 5', hit(5) === 5);
setFloor(6); hit(5); // residue 0.5 on F6 again
setFloor(10); check('D6 F10 after F6 residue: 5 -> 5 (no dose, no leak)', hit(5) === 5);
setFloor(6); check('D6 back on F6: lone 5 -> 5 (reset, not carried)', hit(5) === 5);

// ---- D7: determinism — same sequence twice from a zero residue, same total ----
const t1 = sequence(6, 7, 25);
const t2 = sequence(6, 7, 25); // sequence() resets via freshFloor each time
check('D7 deterministic (25x7 twice)', t1 === t2 && t1 === 158, 'got ' + t1 + ' / ' + t2);

// ---- D8: no RNG consumed by the dose ----
let rngCalls = 0;
const origNext = G.RNG.next;
G.RNG.next = function () { rngCalls++; return origNext.apply(this, arguments); };
try {
  sequence(6, 6, 10);
  sequence(9, 9, 10);
} finally { G.RNG.next = origNext; }
check('D8 dose consumes no RNG', rngCalls === 0, rngCalls + ' calls');

// ---- D9: the enemy object is untouched ----
setFloor(6);
FOE.hp = 100;
hit(10);
check('D9 enemy hp untouched by dose', FOE.hp === 100, 'hp ' + FOE.hp);

console.log('\nmc9-f6dose: ' + passes.length + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) { console.log('failures: ' + failures.join('; ')); process.exit(1); }
process.exit(0);
