/*
 * src/core/state.js
 * Defines: grid, player, enemies, items, stairs, floorNum, kills, gold,
 *   gameState, floats, messages, turnCount, totalPotionsDrunk,
 *   genPotionsPlaced, genPotionsBefore, genDrunkBefore, genWeaponDueIdx,
 *   lastGenAttempts, resetRun, enemyAt, itemAt, isFloor, freeTile
 * Uses: RNG (rng.js), COLS, ROWS, TILE_FLOOR (config.js), genFloor
 *   (dungeon/generation.js), logMsg, updateHUD (presentation/interface.js)
 * Source: app/index.html lines 184-211 and 286-289 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 184-211 and 286-289 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";
/* ================= State ================= */
var grid, player, enemies, items, stairs, floorNum, kills, gold, gameState;
var floats = [];      // floating damage numbers
var messages = [];
var turnCount = 0;
/* G04 — generation-validation bookkeeping: what the last genFloor attempt
   placed / was owed, so validateFloor() can account for potions picked up
   or drunk and weapons picked up since generation. */
var totalPotionsDrunk = 0;
var genPotionsPlaced = 0;
var genPotionsBefore = 1;
var genDrunkBefore = 0;
var genWeaponDueIdx = null;
var lastGenAttempts = 0;

function resetRun(){
  floorNum = 1; kills = 0; gold = 0; turnCount = 0;
  // Fresh run seed, recorded for replay (G02): every run gets its own
  // seed; G.getRunSeed() reports it, G.RNG.setSeed() replays it.
  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
  gameState = "playing";
  genFloor();
  messages = [];
  logMsg("You descend into the Mossy Crypt. Find the stairs down.");
  updateHUD();
}


/* ---- app/index.html lines 286-289 (tile / entity lookup helpers) ---- */
function enemyAt(x,y){ for(var i=0;i<enemies.length;i++) if(enemies[i].x===x && enemies[i].y===y) return enemies[i]; return null; }
function itemAt(x,y){ for(var i=0;i<items.length;i++) if(items[i].x===x && items[i].y===y) return items[i]; return null; }
function isFloor(x,y){ return x>=0 && y>=0 && x<COLS && y<ROWS && grid[y][x]===TILE_FLOOR; }
function freeTile(x,y){ return isFloor(x,y) && !enemyAt(x,y) && !(player.x===x && player.y===y) && !(stairs && stairs.x===x && stairs.y===y); }
