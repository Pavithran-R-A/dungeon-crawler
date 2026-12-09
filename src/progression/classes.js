/*
 * src/progression/classes.js
 * Defines: CLASS_KEYS, CLASSES, getClass, classStartingWeapon, selectClass,
 *   cycleClass (MC-136), selectedClassId, classCritChance, classDodgeChance, classBonusAtk,
 *   classHealOnKill, classAttackRange, classRangedPenalty
 * Uses: WEAPONS (core/config.js) — only inside classStartingWeapon, so the
 *   module is safe to load before or after the weapon table exists.
 * Phase 3 WS-2 (classes). Design contract docs/release/PHASE3-DESIGN.md §1.
 *
 * The four classes (frozen design):
 *   Knight  — 40 hp, sword, +2 atk, 2 potions
 *   Rogue   — 28 hp, dagger, 20% crit x2, 10% dodge (potions: 1 — the
 *             design is silent on Rogue potions, so the current baseline
 *             of 1 is kept; see the patch spec)
 *   Acolyte — 30 hp, mace, heals 4 HP on every kill, 2 potions
 *   Ranger  — 30 hp, bow, attacks from 2 tiles with -1 dmg, 1 potion
 *
 * Starting weapons: resolved by name against WS-4's 24-weapon table
 * (equipment.js) by classStartingWeapon(). Integration fix: the
 * contract names ("Worn Dagger" / "Cracked Mace" / "Short Bow") do not
 * exist in that table, so every class fell back to Rusty Sword. The
 * names below are the real table entries: Chipped Dagger (tier 1,
 * crit — the Rogue's dagger), Oak Club (tier 1, thorns — the
 * Acolyte's mace), Hunter's Bow (tier 2, reach — the Ranger's bow).
 *
 * Passive effects are exposed as pure helpers of the class id
 * (classCritChance, classDodgeChance, classBonusAtk, classHealOnKill,
 * classAttackRange, classRangedPenalty) in the same relic-style shape as
 * WS-4's getCritChance() / getDodgeChance() / getPlayerAtk(): the
 * coordinator sums the class value with relic bonuses at integration.
 * All gameplay randomness still flows through the seeded RNG in combat.js;
 * nothing here rolls dice.
 */
"use strict";

/* Start-screen keys 1-4, in class order (design §1). */
var CLASS_KEYS = { "1": "knight", "2": "rogue", "3": "acolyte", "4": "ranger" };

var CLASSES = [
  { id: "knight", name: "Knight", key: "1",
    desc: "A stalwart sword-fighter. +2 attack, 40 HP, 2 potions.",
    hp: 40, weaponIdx: 0, weaponName: "Rusty Sword", weaponKind: "sword",
    potions: 2, critChance: 0, dodgeChance: 0, bonusAtk: 2, healOnKill: 0,
    attackRange: 1, rangedPenalty: 0,
    passive: "Stalwart: +2 attack." },
  { id: "rogue", name: "Rogue", key: "2",
    desc: "A quick dagger-fighter. 20% critical hits (x2 damage), 10% dodge.",
    hp: 28, weaponIdx: 0, weaponName: "Chipped Dagger", weaponKind: "dagger",
    potions: 1, critChance: 0.20, dodgeChance: 0.10, bonusAtk: 0, healOnKill: 0,
    attackRange: 1, rangedPenalty: 0,
    passive: "Deadly: 20% crit (x2 damage). Evasive: 10% dodge." },
  { id: "acolyte", name: "Acolyte", key: "3",
    desc: "A faithful mace-bearer. Heals 4 HP on every kill, 2 potions.",
    hp: 30, weaponIdx: 0, weaponName: "Oak Club", weaponKind: "mace",
    potions: 2, critChance: 0, dodgeChance: 0, bonusAtk: 0, healOnKill: 4,
    attackRange: 1, rangedPenalty: 0,
    passive: "Faith: heals 4 HP on every kill." },
  { id: "ranger", name: "Ranger", key: "4",
    desc: "A keen-eyed bow-fighter. Shoots from 2 tiles away, -1 damage (Shift + direction to shoot).",
    hp: 30, weaponIdx: 0, weaponName: "Hunter's Bow", weaponKind: "bow",
    potions: 1, critChance: 0, dodgeChance: 0, bonusAtk: 0, healOnKill: 0,
    attackRange: 2, rangedPenalty: 1,
    passive: "Longshot: shoot from 2 tiles away, -1 damage (Shift + direction)." }
];

/* The class currently picked on the start screen (default Knight). The
   run itself stores its class on player.classId, set by resetRun(). */
var selectedClassId = "knight";

function getClass(id){
  for(var i = 0; i < CLASSES.length; i++) if(CLASSES[i].id === id) return CLASSES[i];
  return null;
}

/* Index into WEAPONS for the class's starting weapon: the named weapon
   when the table has it (WS-4's 24-weapon table), else the class's
   weaponIdx fallback (0, Rusty Sword, in the Phase 2 table). */
function classStartingWeapon(id){
  var c = getClass(id) || getClass("knight");
  for(var i = 0; i < WEAPONS.length; i++) if(WEAPONS[i].name === c.weaponName) return i;
  return c.weaponIdx;
}

/* Pick a class on the start screen. Returns false (and changes nothing)
   for an unknown id. Refreshes the start-screen class list when the
   interface helper exists (it is defined in presentation/interface.js,
   which loads after this module — hence the typeof guard). */
function selectClass(id){
  if(!getClass(id)) return false;
  selectedClassId = id;
  if(typeof updateClassDisplay === "function") updateClassDisplay();
  return true;
}

/* MC-136: cycle the start-screen class pick one step (dir +1 forward,
 * -1 back), wrapping around the four classes. The keyboard (arrow keys)
 * and gamepad (D-pad left/right) share this one helper so the pick
 * moves identically on both. Returns the newly selected class id. */
function cycleClass(dir){
  var idx = 0;
  for(var i = 0; i < CLASSES.length; i++){
    if(CLASSES[i].id === selectedClassId){ idx = i; break; }
  }
  var next = (idx + (dir >= 0 ? 1 : -1) + CLASSES.length) % CLASSES.length;
  selectClass(CLASSES[next].id);
  return CLASSES[next].id;
}

/* ---- Passive-effect helpers (pure functions of the class id) ---- */
function classCritChance(id){ var c = getClass(id); return c ? c.critChance : 0; }
function classDodgeChance(id){ var c = getClass(id); return c ? c.dodgeChance : 0; }
function classBonusAtk(id){ var c = getClass(id); return c ? c.bonusAtk : 0; }
function classHealOnKill(id){ var c = getClass(id); return c ? c.healOnKill : 0; }
function classAttackRange(id){ var c = getClass(id); return c ? c.attackRange : 1; }
function classRangedPenalty(id){ var c = getClass(id); return c ? c.rangedPenalty : 0; }
