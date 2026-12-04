/*
 * src/core/turn-engine.js
 * Defines: tryMove, drinkPotion, descend, endTurn
 * Uses: gameState, player, items, stairs, floorNum, gold, turnCount,
 *   totalPotionsDrunk, WEAPONS, LAST_FLOOR (config.js), audio, sfx
 *   (presentation/audio.js), enemyAt, itemAt, isFloor (state.js),
 *   playerAttack, enemyTurn (combat/combat.js), genFloor
 *   (dungeon/generation.js), logMsg, updateHUD, addFloat
 *   (presentation/interface.js / renderer.js), loseGame
 *   (presentation/interface.js)
 * Source: app/index.html lines 555-613 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 555-613 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";
function tryMove(dx, dy){
  if(gameState !== "playing") return;
  audio();
  var nx = player.x + dx, ny = player.y + dy;
  var e = enemyAt(nx, ny);
  if(e){ playerAttack(e); endTurn(); return; }
  if(!isFloor(nx, ny)){ sfx.bump(); return; } // bumping a wall costs no turn
  player.x = nx; player.y = ny;

  // Pick up loot underfoot
  var it = itemAt(nx, ny);
  if(it){
    items.splice(items.indexOf(it),1);
    if(it.kind === "gold"){ gold += it.amt; sfx.pickup(); logMsg("Picked up " + it.amt + " gold."); }
    if(it.kind === "potion"){ player.potions++; sfx.pickup(); logMsg("Picked up a potion. (Q to drink)"); }
    if(it.kind === "weapon"){ player.weaponIdx = it.idx; sfx.weapon(); logMsg("Found the " + WEAPONS[it.idx].name + "! Attack is now " + WEAPONS[it.idx].atk + "."); }
  }

  // Stairs — descending costs a turn: the dungeon acts while you climb down
  if(stairs && nx === stairs.x && ny === stairs.y){ descend(); endTurn(); return; }
  endTurn();
}

function drinkPotion(){
  if(gameState !== "playing") return;
  audio();
  if(player.potions <= 0){ logMsg("No potions left."); sfx.bump(); return; }
  if(player.hp >= player.maxhp){ logMsg("You are already at full health."); return; }
  player.potions--;
  totalPotionsDrunk++;
  var heal = 16;
  // G03 — report the ACTUAL HP restored, not the nominal 16: near full
  // health only part of the potion takes effect (e.g. 30/32 heals 2).
  var healed = Math.min(player.maxhp - player.hp, heal);
  player.hp += healed;
  addFloat(player.x, player.y, "+"+healed, "#8be08b");
  sfx.potion();
  logMsg("You drink a potion and recover " + healed + " HP.");
  endTurn();
}

function descend(){
  floorNum++;
  sfx.stairs();
  genFloor();
  logMsg("You descend to floor " + floorNum + ".");
  if(floorNum === LAST_FLOOR){
    sfx.boss();
    logMsg("👑 The Bone King awaits on this floor. Slay him to escape the crypt!");
  }
  updateHUD();
}

function endTurn(){
  turnCount++;
  enemyTurn();
  updateHUD();
}

