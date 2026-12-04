/*
 * src/dungeon/biomes.js
 * Defines: BIOMES, BOSS_FLOORS, getBiomeForFloor, isBossFloor,
 *   pickEnemyTypeForFloor
 * Uses: rnd (core/rng.js) — seeded gameplay RNG only.
 * Phase 3 (WS-1): 5 biomes, one per 5 floors, over 25 floors.
 * getBiomeForFloor(f) is the single source of truth for which biome a
 * floor belongs to. The renderer reads biome.palette; generation reads
 * biome.enemyWeights (via pickEnemyTypeForFloor) and biome.hazards.
 * WS-3 extends enemyWeights with the 16 new enemy types; the weights
 * below cover the 3 types that exist today (skeleton / bat / slime).
 * No logic changes to existing behavior: floor 1-5 (Mossy Crypt) keeps
 * the pre-Phase-3 spawn mix (skeleton 4, bat 2, slime 2).
 */
"use strict";

/* Boss floors: one boss at the end of each 5-floor biome. On a boss
   floor stairs is null; killing the boss descends (floors 5/10/15/20)
   or wins the run (floor 25). */
/* Short biome ids: WS-3's src/combat/enemies.js keys its per-biome
   spawn weights by these ("mossy", "flooded", ...). The long `id` is
   the display/stable id; `shortId` is the spawn-table key. Added at
   Phase 3 integration — without it pickSpawnType("mossy-crypt") found
   zero weights and every spawn fell back to skeleton. */
var BOSS_FLOORS = [5, 10, 15, 20, 25];

function isBossFloor(f){ return BOSS_FLOORS.indexOf(f) !== -1; }

var BIOMES = [
  {
    id: "mossy-crypt", shortId: "mossy", name: "Mossy Crypt", floors: [1, 5],
    palette: { wall: "#454c40", wallAlt: "#3d4438", floor: "#585d50",
               floorAlt: "#52584c", accent: "#5a7247", torch: "#e9c46a" },
    enemyWeights: { skeleton: 4, bat: 2, slime: 2 },
    hazards: ["spike"],
    ambient: "Dripping water echoes through mossy stone."
  },
  {
    id: "flooded-halls", shortId: "flooded", name: "Flooded Halls", floors: [6, 10],
    palette: { wall: "#2e3d46", wallAlt: "#28363f", floor: "#3a4d57",
               floorAlt: "#354750", accent: "#4a7a8c", torch: "#7fd4c0" },
    enemyWeights: { skeleton: 2, bat: 3, slime: 5 },
    hazards: ["dart"],
    ambient: "Knee-deep black water ripples around the pillars."
  },
  {
    id: "ember-deep", shortId: "ember", name: "Ember Deep", floors: [11, 15],
    palette: { wall: "#4a2c22", wallAlt: "#40261e", floor: "#5d3a2c",
               floorAlt: "#553527", accent: "#c65a2e", torch: "#ff9a3c" },
    enemyWeights: { skeleton: 5, bat: 4, slime: 1 },
    hazards: ["spike", "dart"],
    ambient: "Embers drift through the hot, ash-choked dark."
  },
  {
    id: "fungal-grotto", shortId: "fungal", name: "Fungal Grotto", floors: [16, 20],
    palette: { wall: "#3d3a4d", wallAlt: "#353244", floor: "#4d4862",
               floorAlt: "#47425a", accent: "#9a7fd4", torch: "#c9a7ff" },
    enemyWeights: { skeleton: 2, bat: 2, slime: 6 },
    hazards: ["poison"],
    ambient: "Spores drift like snow under a violet glow."
  },
  {
    id: "bone-cathedral", shortId: "bone", name: "Bone Cathedral", floors: [21, 25],
    palette: { wall: "#4a463c", wallAlt: "#413d34", floor: "#5e594a",
               floorAlt: "#565145", accent: "#d8cfae", torch: "#f2e6b8" },
    enemyWeights: { skeleton: 7, bat: 2, slime: 1 },
    hazards: ["spike", "poison", "dart"],
    ambient: "A choir of hollow bone hums beneath the vault."
  }
];

/* Single source of truth: which biome a floor belongs to. Floors are
   clamped into 1..25 so an out-of-range floor never yields undefined. */
function getBiomeForFloor(f){
  f = Math.floor(Number(f));
  if(!(f >= 1)) f = 1;
  if(f > 25) f = 25;
  return BIOMES[Math.floor((f - 1) / 5)];
}

/* Weighted enemy pick for a floor, from that floor's biome table.
   Uses the seeded RNG (rnd), so the pick is deterministic per seed.
   Types with no weight in the biome table are never picked. */
function pickEnemyTypeForFloor(f){
  var weights = getBiomeForFloor(f).enemyWeights;
  var total = 0, type;
  for(type in weights) total += weights[type];
  var roll = rnd(1, total);
  for(type in weights){
    roll -= weights[type];
    if(roll <= 0) return type;
  }
  return "skeleton"; // unreachable (roll <= total), kept as a guard
}
