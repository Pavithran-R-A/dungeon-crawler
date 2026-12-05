/*
 * src/core/difficulty.js
 * Defines: DIFFICULTIES, difficultyId, runDifficulty, getDifficulty,
 *   setDifficulty, cycleDifficulty, difficultyLabel, enemyHpMult,
 *   enemyAtkMult, potionDropMult, goldMult, startingPotions,
 *   applyDifficultyToEnemy
 * Uses: (none at load time; helpers read effectiveDifficultyId())
 * Phase 3 (WS-1): 3 difficulties, selected on the start screen with D
 * (default Wanderer). Difficulty is part of the run seed record:
 * resetRun copies difficultyId into runDifficulty.
 *
 *   Delver    — 0.8x enemy hp/atk, +1 starting potion (2 total).
 *   Wanderer  — 1.0x everywhere, 1 starting potion. The crypt as intended.
 *   Nightmare — 1.3x enemy hp, 1.2x enemy atk (Phase 8 R-3, was 1.3x atk),
 *     0.85x potion drops (was 0.75x), +25% gold.
 *
 * Multipliers are consulted where the numbers are produced, not baked
 * into makeEnemy: generation.js scales spawned enemies (via
 * applyDifficultyToEnemy), scales gold-pile amounts (goldMult) and
 * thins potion placement (potionDropMult); combat.js scales kill loot
 * (goldMult) and the kill potion-drop chance (potionDropMult); state.js
 * resetRun uses startingPotions(). See docs/release/PHASE3-PATCHES-ws1.md.
 */
"use strict";

var DIFFICULTIES = [
  { id: "delver", name: "Delver",
    desc: "Gentler foes, an extra potion. Learn the crypt.",
    enemyHpMult: 0.8, enemyAtkMult: 0.8,
    potionDropMult: 1, goldMult: 1, startingPotions: 2 },
  { id: "wanderer", name: "Wanderer",
    desc: "The crypt as intended.",
    enemyHpMult: 1, enemyAtkMult: 1,
    potionDropMult: 1, goldMult: 1, startingPotions: 1 },
  { id: "nightmare", name: "Nightmare",
    desc: "Deadlier foes, scarcer potions, richer gold.",
    enemyHpMult: 1.3, enemyAtkMult: 1.2, // Phase 8 R-3: was 1.3 (Nightmare mean floors 2.3-3.8, 40-42/42 dead per cell, WS-3 §4)
    potionDropMult: 0.85, goldMult: 1.25, startingPotions: 1 } // Phase 8 R-3: was 0.75
];

/* Current selection (start screen). Default Wanderer. */
var difficultyId = "wanderer";
/* Difficulty of the run in progress, recorded at resetRun time so the
   run seed record (seed + difficulty) fully describes the run. */
var runDifficulty = "wanderer";

function getDifficulty(id){
  for(var i = 0; i < DIFFICULTIES.length; i++)
    if(DIFFICULTIES[i].id === id) return DIFFICULTIES[i];
  return DIFFICULTIES[1]; // unknown id falls back to Wanderer
}

/* Returns true when the id is a known difficulty, false otherwise
   (selection unchanged). */
function setDifficulty(id){
  for(var i = 0; i < DIFFICULTIES.length; i++){
    if(DIFFICULTIES[i].id === id){ difficultyId = id; return true; }
  }
  return false;
}

/* Cycles Wanderer -> Nightmare -> Delver -> Wanderer ... Returns the
   newly selected difficulty object. */
function cycleDifficulty(){
  var idx = 0;
  for(var i = 0; i < DIFFICULTIES.length; i++)
    if(DIFFICULTIES[i].id === difficultyId){ idx = i; break; }
  difficultyId = DIFFICULTIES[(idx + 1) % DIFFICULTIES.length].id;
  return getDifficulty(difficultyId);
}

/* The ONE authoritative run-difficulty contract (MC-047/048).
 *
 * Two different difficulties exist and they must never be confused:
 *   difficultyId  — the START-SCREEN SELECTION (what the next new run
 *                   will use; changed by D / cycleDifficulty).
 *   runDifficulty — the difficulty of the RUN IN PROGRESS (set by
 *                   resetRun from the selection, and by restoreRun from
 *                   the save). This is the only difficulty that may
 *                   scale a live run.
 *
 * Every multiplier / label helper below reads the EFFECTIVE difficulty:
 * the run's difficulty while a run is in progress, the selection when
 * no run is in progress (start / end screens). Before this fix the
 * helpers read difficultyId unconditionally, so a resumed Nightmare
 * run played under Wanderer scaling whenever another difficulty was
 * selected on the start screen — wrong enemy HP/ATK, potion drops,
 * gold, starting potions and displayed difficulty.
 *
 * gameState is guarded with typeof: in a partial harness boot without
 * state.js it may be undefined, and the helpers must still work
 * (they fall back to the selection, which is the pre-fix behaviour). */
function effectiveDifficultyId(){
  try{
    if(typeof gameState !== "undefined" && gameState === "playing" &&
       typeof runDifficulty === "string" && runDifficulty) return runDifficulty;
  }catch(e){}
  return difficultyId;
}

function difficultyLabel(){ return getDifficulty(effectiveDifficultyId()).name; }
function enemyHpMult(){ return getDifficulty(effectiveDifficultyId()).enemyHpMult; }
function enemyAtkMult(){ return getDifficulty(effectiveDifficultyId()).enemyAtkMult; }
function potionDropMult(){ return getDifficulty(effectiveDifficultyId()).potionDropMult; }
function goldMult(){ return getDifficulty(effectiveDifficultyId()).goldMult; }
function startingPotions(){ return getDifficulty(effectiveDifficultyId()).startingPotions; }

/* Scales a freshly made enemy to the current difficulty. Bosses scale
   too (a Nightmare Bone King has 1.3x hp/atk). Returns the same object
   so it composes with enemies.push(makeEnemy(...)). Minimum 1 hp / 1 atk. */
function applyDifficultyToEnemy(e){
  e.hp = Math.max(1, Math.round(e.hp * enemyHpMult()));
  e.maxhp = Math.max(1, Math.round(e.maxhp * enemyHpMult()));
  e.atk = Math.max(1, Math.round(e.atk * enemyAtkMult()));
  return e;
}
