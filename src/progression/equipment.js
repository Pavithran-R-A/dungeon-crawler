/*
 * src/progression/equipment.js  (Phase 3, WS-4)
 * Globals defined: WEAPONS, WEAPON_TIER_SIZE, WEAPON_MAX_TIER,
 *   tierOf, tierStart, tierForFloor, weaponIdxForFloor, weaponValue,
 *   weaponSpecialText, weaponValueOrAtk (MC-122),
 *   weaponCeilingMaxIdx, weaponDueIdxForFloor (MC-121)
 * Globals used: rnd (core/rng.js — seeded gameplay RNG)
 *
 * Owns the weapon table. Replaces the 5-sword table formerly in
 * src/core/config.js (removed by the WS-4 patch spec; config.js must
 * not define WEAPONS once this module is registered in load-order).
 *
 * 24 weapons in 6 tiers, 4 per tier. Tier unlocks by floor band
 * (PHASE3-DESIGN.md §1):
 *   tiers 1-2: floors 1-5, tier 3: floors 6-10, tier 4: floors 11-15,
 *   tier 5: floors 16-20, tier 6: floors 21-25.
 * Tier 1 is the starting tier (the run begins on WEAPONS[0]); the tier
 * a floor band UNLOCKS is the next tier up, so tierForFloor() maps
 * floors 1-5 -> tier 2, 6-10 -> tier 3, ..., 21-25 -> tier 6.
 * weaponIdxForFloor(f) picks (seeded rnd) one weapon inside that
 * unlocked tier — the "next tier weapon (chosen by rnd within the
 * tier)" of the design doc.
 * MC-121 (brief §6.2, owner Decision B): the old generation rule
 * clamped that pick strictly above the player's current weaponIdx
 * (pick <= current -> current+1), which manufactured an out-of-tier
 * weapon whenever the player already held the top of the permitted
 * tier — a tier-3 weapon on floors 1-5, tier 4 on 6-10, and so on,
 * ratcheting one tier per floor (measured: ~50-61% of runs held tier
 * 4 by F9/F10 entry). The ceiling contract below replaces it:
 * weaponCeilingMaxIdx(f) is the highest idx permitted on floor f, and
 * weaponDueIdxForFloor(f, current) returns null when the player
 * already holds it — no out-of-tier weapon is ever generated merely
 * to satisfy the monotonic rule. Tier-1 weapons 1-3 (indices 1, 2, 3)
 * are therefore not placed by genFloorAttempt(); they are the class
 * starting-weapon pool (WS-2) and merchant stock (WS-5).
 *
 * Attack scaling (checked against makeEnemy: skeleton/slime hp 6+3f /
 * 8+3f, bat 4+2f): tier-1 atk 4-7 kills a floor-1 skeleton (9 hp) in
 * 2 hits; tier-6 atk 30-36 kills a floor-25 skeleton (81 hp) in
 * 3 hits (avg dmg = atk + 1 from rnd(0,2)). Every tier kills its
 * band's skeleton/slime in 1-3 hits at average damage — see the
 * WS-4 harness time-to-kill checks (a floor-1 tier-2 weapon can
 * one-shot a 9 HP skeleton; that is the intended early upgrade
 * payoff, not a balance break).
 *
 * special is one of: none | crit | lifesteal | reach | pierce | thorns
 *   crit      +0.10 crit chance (x2 damage on crit) — getCritChance()
 *   lifesteal +0.15 lifesteal (heal that fraction of damage dealt)
 *   reach     attacks from 2 tiles (explicit attack input, tryAttack —
 *             MC-078; it used to fire implicitly from a move input)
 *   pierce    hit also strikes a second enemy adjacent to the target
 *             for half damage (combat.js patch, playerAttack)
 *   thorns    +2 damage returned to an attacker (combat.js patch,
 *             enemyDamagePlayer; never lands a killing blow)
 * The numeric parts of crit / lifesteal / thorns live in relics.js
 * helpers (getCritChance / getLifesteal / getThorns); reach and
 * pierce are implemented by the combat / turn-engine patches.
 */
"use strict";

var WEAPON_TIER_SIZE = 4;
var WEAPON_MAX_TIER = 6;

var WEAPONS = [
  // Tier 1 — floors 1-5 (starting tier)
  {name:"Rusty Sword",    atk:4,  tier:1, kind:"sword",  special:"none"},
  {name:"Chipped Dagger", atk:5,  tier:1, kind:"dagger", special:"crit"},
  {name:"Oak Club",       atk:6,  tier:1, kind:"mace",   special:"thorns"},
  {name:"Iron Sword",     atk:7,  tier:1, kind:"sword",  special:"none"},
  // Tier 2 — floors 1-5 (first unlocked tier)
  {name:"Knight's Blade", atk:8,  tier:2, kind:"sword",  special:"none"},
  {name:"Hunter's Bow",   atk:9,  tier:2, kind:"bow",    special:"reach"},
  {name:"Vampire Fang",   atk:10, tier:2, kind:"dagger", special:"lifesteal"},
  {name:"Rune Sword",     atk:11, tier:2, kind:"sword",  special:"crit"},
  // Tier 3 — floors 6-10
  {name:"Kingsbane",      atk:13, tier:3, kind:"sword",  special:"none"},
  {name:"Ember Axe",      atk:14, tier:3, kind:"axe",    special:"pierce"},
  {name:"Thornbrand",     atk:15, tier:3, kind:"sword",  special:"thorns"},
  {name:"Grave Mace",     atk:16, tier:3, kind:"mace",   special:"lifesteal"},
  // Tier 4 — floors 11-15
  {name:"Floodcaller Spear", atk:18, tier:4, kind:"spear", special:"reach"},
  {name:"Doomhammer",     atk:19, tier:4, kind:"hammer", special:"pierce"},
  {name:"Bloodmoon Blade", atk:20, tier:4, kind:"sword",  special:"lifesteal"},
  {name:"Storm Reaper",   atk:22, tier:4, kind:"axe",    special:"crit"},
  // Tier 5 — floors 16-20
  {name:"Fungal Flail",   atk:24, tier:5, kind:"flail",  special:"thorns"},
  {name:"Sporebow",       atk:25, tier:5, kind:"bow",    special:"reach"},
  {name:"Hexed Halberd",  atk:27, tier:5, kind:"spear",  special:"pierce"},
  {name:"Soulrender",     atk:28, tier:5, kind:"sword",  special:"crit"},
  // Tier 6 — floors 21-25
  {name:"Bone King's Bane", atk:30, tier:6, kind:"sword", special:"pierce"},
  {name:"Crypt Sovereign's Edge", atk:32, tier:6, kind:"sword", special:"lifesteal"},
  {name:"Dawnbringer",    atk:34, tier:6, kind:"hammer", special:"thorns"},
  {name:"Eternal Kingsbane", atk:36, tier:6, kind:"sword", special:"crit"}
];

function tierOf(idx){
  idx = Math.max(0, Math.min(WEAPONS.length - 1, Math.floor(idx)));
  return WEAPONS[idx].tier;
}

/* MC-122 — weaponValue(idx): the shared tactical utility of a weapon,
 * in attack-equivalent units, so every weapon-acquisition path (floor
 * pickup, merchant MC-105 refusal, merchant UI comparison, bot
 * shopNow) ranks weapons by the same rule instead of by raw attack
 * alone. A documented heuristic, not a claim about true human value:
 *   base      the weapon's attack (expected damage is atk + 1 from
 *             rnd(0,2), the same +1 for every weapon, so it cancels
 *             in a comparison and is left out)
 *   crit      +10% of atk: +0.10 crit chance at x2 damage is exactly
 *             +10% expected damage (getCritChance / combat.js)
 *   pierce    +15% of atk: the second hit is half damage, and a
 *             second enemy stands adjacent to the target on roughly
 *             30% of swings (0.5 x 0.30) — the only estimated rate
 *   lifesteal +7.5% of atk: the weapon heals 15% of damage dealt;
 *             one HP of sustain is worth roughly half a point of
 *             damage (potions exist, overheal wastes)
 *   thorns    +2/3: the +2 returned damage is worth what relicValue
 *             prices it at (2.0 value units = 2/3 of an attack point)
 *   reach     +1.5 flat: first-strike / kiting value — attacking
 *             from 2 tiles without taking a hit in return
 *   none      +0
 * Two real inversions against raw attack exist in the table and are
 * pinned by tests/harness/mc9-mc122-125.cjs (W1): Hexed Halberd
 * (atk 27) 31.05 beats Soulrender (atk 28) 30.8, and Bone King's Bane
 * (atk 30) 34.5 beats Crypt Sovereign's Edge (atk 32) 34.4. Values are
 * rounded to 2 decimals so the UI, the bot and the tests all see the
 * same stable number. Unknown index -> 0 (never throws). */
function weaponValue(idx){
  if(typeof idx !== "number" || isNaN(idx)) return 0;
  if(idx < 0 || idx >= WEAPONS.length) return 0;
  var w = WEAPONS[Math.floor(idx)];
  if(!w) return 0;
  var v = w.atk;
  if(w.special === "crit") v += 0.10 * w.atk;
  else if(w.special === "pierce") v += 0.15 * w.atk;
  else if(w.special === "lifesteal") v += 0.075 * w.atk;
  else if(w.special === "thorns") v += 2 / 3;
  else if(w.special === "reach") v += 1.5;
  return Math.round(v * 100) / 100;
}

/* MC-122 — weaponSpecialText(idx): the player-facing description of
 * a weapon's special, for the merchant comparison line and the
 * inventory weapon line. "no special" for a plain weapon. Never
 * throws; unknown index -> "no special". */
function weaponSpecialText(idx){
  if(typeof idx !== "number" || isNaN(idx)) return "no special";
  if(idx < 0 || idx >= WEAPONS.length) return "no special";
  var w = WEAPONS[Math.floor(idx)];
  if(!w) return "no special";
  if(w.special === "crit") return "crit (+10% crit chance, x2 damage)";
  if(w.special === "pierce") return "pierce (half damage to a second adjacent enemy)";
  if(w.special === "lifesteal") return "lifesteal (heals 15% of damage dealt)";
  if(w.special === "thorns") return "thorns (+2 damage back to attackers)";
  if(w.special === "reach") return "reach (attacks from 2 tiles)";
  return "no special";
}

/* weaponValueOrAtk(idx) — weaponValue when this module is loaded
 * (it always is, in load order), else the raw attack. The acquisition
 * paths (turn-engine.js floor pickup, economy.js MC-105) call this
 * one helper so the utility rule — never raw attack alone — is the
 * same everywhere, including any partial boot. Never throws. */
function weaponValueOrAtk(idx){
  if(typeof weaponValue === "function") return weaponValue(idx);
  var w = (typeof WEAPONS !== "undefined" && WEAPONS) ? WEAPONS[idx] : null;
  return w ? w.atk : 0;
}

function tierStart(tier){
  tier = Math.max(1, Math.min(WEAPON_MAX_TIER, Math.floor(tier)));
  return (tier - 1) * WEAPON_TIER_SIZE;
}

// Highest tier UNLOCKED on floor f (tier 1 is the starting tier).
function tierForFloor(f){
  f = Math.max(1, Math.min(25, Math.floor(f)));
  if(f <= 5) return 2;
  if(f <= 10) return 3;
  if(f <= 15) return 4;
  if(f <= 20) return 5;
  return 6;
}

// Next-tier weapon index due on floor f: a seeded-rnd pick inside the
// tier that floor band unlocks. Deterministic for a given RNG state.
function weaponIdxForFloor(f){
  var tier = tierForFloor(f);
  return tierStart(tier) + rnd(0, WEAPON_TIER_SIZE - 1);
}

// MC-121 — the weapon tier ceiling contract (brief §6.2, one mechanism
// for floor placement, fallback floors and the merchant; see
// MC9_MC121_EVIDENCE.md §3 for the full statement and the reproduction
// numbers). The ceiling is the tier the floor band unlocks:
//   weaponCeilingMaxIdx(f) — highest weapon idx permitted on floor f
//     (F1-5: 7, F6-10: 11, F11-15: 15, F16-20: 19, F21-25: 23).
//   weaponDueIdxForFloor(f, currentIdx) — the due weapon index, or
//     null when nothing is owed: when the player already holds the
//     ceiling-top weapon for this floor, NO out-of-tier weapon is
//     generated merely to satisfy the monotonic index rule (the caller
//     places the explicit alternative instead — a gold cache on the
//     floor, a sold-out weapon slot at the merchant). Otherwise the
//     seeded within-tier pick, clamped up to currentIdx+1 when the
//     pick is not already above the player's weapon — so the due
//     weapon is always strictly above the current weapon AND never
//     above the ceiling. Existing equipment is never touched: the
//     contract only governs what is newly generated or offered.
function weaponCeilingMaxIdx(f){
  return tierStart(tierForFloor(f)) + WEAPON_TIER_SIZE - 1;
}

function weaponDueIdxForFloor(f, currentIdx){
  var cur = Math.max(0, Math.min(WEAPONS.length - 1, Math.floor(currentIdx)));
  var ceiling = weaponCeilingMaxIdx(f);
  if(cur >= ceiling) return null;
  var pick = weaponIdxForFloor(f);
  if(pick <= cur) pick = cur + 1;
  return pick;
}
