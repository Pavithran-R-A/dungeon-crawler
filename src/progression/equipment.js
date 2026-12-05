/*
 * src/progression/equipment.js  (Phase 3, WS-4)
 * Globals defined: WEAPONS, WEAPON_TIER_SIZE, WEAPON_MAX_TIER,
 *   tierOf, tierStart, tierForFloor, weaponIdxForFloor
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
 * tier)" of the design doc. The generation patch clamps the pick to
 * be strictly above the player's current weaponIdx so progression is
 * monotonic and validateFloor()'s weapon-due invariant stays green.
 * Tier-1 weapons 1-3 (indices 1, 2, 3) are therefore not placed by
 * genFloorAttempt(); they are the class starting-weapon pool (WS-2)
 * and merchant stock (WS-5).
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
