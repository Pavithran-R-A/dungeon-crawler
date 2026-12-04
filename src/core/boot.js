/*
 * src/core/boot.js
 * Defines: (none — top-level boot statements only)
 * Uses: gameState, player, floorNum, kills, gold, COLS, ROWS (config.js /
 *   state.js), genFloor (dungeon/generation.js), updateHUD
 *   (presentation/interface.js), ctx, lctx, showCanvasError, resize, draw
 *   (presentation/renderer.js), focusEl (platform/input.js)
 * Source: app/index.html lines 1241-1256 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 1241-1256 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";
/* ================= Boot ================= */
gameState = "start";
player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0, classId:"knight",
           consumables:{ bomb:1, bandage:1, smoke:0 } };
// WS-6: restore persisted meta (unlocked achievements) for this session.
if(typeof loadMeta === "function" && typeof achievements !== "undefined" && achievements && typeof achievements.loadUnlocked === "function"){
  try{ achievements.loadUnlocked(loadMeta().achievements); }catch(e){}
}
floorNum = 1; kills = 0; gold = 0;
// Portrait screens (phones): run the dungeon taller than wide, so tiles stay
// large and the board fills the screen instead of shrinking into a thin strip
// with dead black bands above and below. COLS/ROWS are chosen once here and
// fixed for the run; a later rotation only re-lays-out (see resize), it
// never regenerates the dungeon (G13).
if(window.innerHeight > window.innerWidth){ COLS = 15; ROWS = 24; }
genFloor();           // a backdrop dungeon behind the start screen
updateHUD();
updateDifficultyDisplay(false); // show the default difficulty on the start screen
updateClassDisplay(); // Phase 3 WS-2: show the class list on the start screen
if(!ctx || !lctx) showCanvasError(!ctx ? "game board" : "lighting");
resize();
focusEl(document.getElementById("startBtn")); // G14: start screen owns focus at boot
requestAnimationFrame(function(){ resize(); requestAnimationFrame(draw); });
