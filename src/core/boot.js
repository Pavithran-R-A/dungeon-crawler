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
// Phase 5 WS-6 F7: the boot placeholder HP used to be a hardcoded 32/32,
// which matches no class (knight 40, rogue 28, acolyte 30, ranger 30),
// so the start screen showed a wrong HP. Initialise it from the default
// class instead; resetRun() still owns the real per-class values on Enter.
var _bootCls = (typeof getClass === "function") ? getClass((typeof selectedClassId === "string") ? selectedClassId : "knight") : null;
var _bootHp = (_bootCls && typeof _bootCls.hp === "number") ? _bootCls.hp : 32;
player = { x:1, y:1, hp:_bootHp, maxhp:_bootHp, weaponIdx:0, potions:1, flash:0, classId:"knight",
           consumables:{ bomb:1, bandage:1, smoke:0 } };
// WS-6: restore persisted meta (unlocked achievements) for this session.
if(typeof loadMeta === "function" && typeof achievements !== "undefined" && achievements && typeof achievements.loadUnlocked === "function"){
  try{ achievements.loadUnlocked(loadMeta().achievements); }catch(e){}
}
// Phase 6 WS-4: apply the stored audio settings at boot (levels + mute)
// BEFORE the first user gesture. Every engine call is guarded —
// pre-integration (WS-1 not yet merged) the setters are absent and this
// is a no-op — and applying levels never creates an AudioContext:
// no audio() / tone() call happens here, so creation still waits for a
// user gesture (autoplay policy). setMuted() also refreshes the HUD
// mute button label to match the stored state.
if(typeof getAudioSettings === "function"){
  try{
    var _bootAudio = getAudioSettings();
    if(_bootAudio){
      if(typeof setMasterVolume === "function") setMasterVolume(_bootAudio.master);
      if(typeof setMusicVolume === "function") setMusicVolume(_bootAudio.music);
      if(typeof setAmbienceVolume === "function") setAmbienceVolume(_bootAudio.ambience);
      if(typeof setSfxVolume === "function") setSfxVolume(_bootAudio.sfx);
      if(typeof setMuted === "function") setMuted(!!_bootAudio.muted);
    }
  }catch(e){}
}
// Phase 6 WS-4: wire the start-screen audio sliders (guarded no-op
// when the markup is absent).
if(typeof buildAudioSettings === "function"){ try{ buildAudioSettings(); }catch(e){} }
// Phase 4 WS-5: unlock any starting boons whose achievements were earned
// in earlier sessions (stats = zeroed run + lifetime totals from meta;
// the cross-session path inside checkUnlocks reads the restored set).
if(typeof checkUnlocks === "function"){
  try{
    var _bootStats = (typeof mergeStats === "function" && typeof newRunStats === "function" && typeof loadMeta === "function")
      ? mergeStats(newRunStats(), loadMeta().totals) : null;
    if(_bootStats) checkUnlocks(_bootStats);
  }catch(e){}
}
floorNum = 1; kills = 0; gold = 0;
// Portrait screens (phones): run the dungeon taller than wide, so tiles stay
// large and the board fills the screen instead of shrinking into a thin strip
// with dead black bands above and below. COLS/ROWS are chosen once here and
// fixed for the run; a later rotation only re-lays-out (see resize), it
// never regenerates the dungeon (G13).
if(window.innerHeight > window.innerWidth){ COLS = 15; ROWS = 24; }
// MC-126: the backdrop generation can fail outright (every attempt +
// the fallback fail). The old bare genFloor() call let the throw escape
// boot, so a broken generator left the application unusable before the
// start screen ever appeared. genFloor() now reports instead of
// throwing; on failure build a minimal static backdrop (an all-floor
// room with the hero at the spawn and stairs at the far corner —
// plain data, no generator or validator involved) so boot always
// completes and the start screen stays usable. A failed backdrop is
// recorded in lastGenFailure; a new run re-runs generation normally.
var _bootGen = null;
try{ _bootGen = genFloor(); }catch(e){ _bootGen = { ok:false, reason:"generation threw: " + (e && e.message ? e.message : String(e)) }; }
if(!(_bootGen && _bootGen.ok)){
  try{
    grid = []; enemies = []; items = []; floats = [];
    for(var _by = 0; _by < ROWS; _by++){
      var _brow = [];
      for(var _bx = 0; _bx < COLS; _bx++) _brow.push(TILE_FLOOR);
      grid.push(_brow);
    }
    if(player){ player.x = 1; player.y = 1; }
    stairs = { x: COLS - 2, y: ROWS - 2 };
    if(typeof console !== "undefined" && console.warn)
      console.warn("boot: backdrop dungeon could not be generated (" + ((_bootGen && _bootGen.reason) || "unknown") + "); using a minimal static backdrop.");
  }catch(e){}
}
updateHUD();
updateDifficultyDisplay(false); // show the default difficulty on the start screen
updateClassDisplay(); // Phase 3 WS-2: show the class list on the start screen
if(typeof updateBoonDisplay === "function") updateBoonDisplay(); // Phase 4 WS-5: show the boon list on the start screen
// Phase 4 WS-2: seed entry + daily run on the start screen. The seed box
// feeds the pending seed (parsed by parseSeedInput; invalid input clears
// it, so a typo can never start a mystery run); the Daily button starts
// today's daily run through the dispatcher, like every other input.
(function(){
  var seedInput = document.getElementById("seedInput");
  if(seedInput && seedInput.addEventListener){
    seedInput.addEventListener("input", function(ev){
      var v = (ev && ev.target && typeof ev.target.value !== "undefined") ? ev.target.value : "";
      if(typeof setPendingSeed === "function") setPendingSeed(parseSeedInput(v));
    });
  }
  var dailyBtn = document.getElementById("dailyBtn");
  if(dailyBtn && dailyBtn.addEventListener){
    dailyBtn.addEventListener("click", function(){ dispatchAction("daily"); });
  }
})();
if(typeof updateDailyDisplay === "function") updateDailyDisplay();
// Phase 7 WS-5: wire the screens module (Continue button + overlay
// buttons) and show Continue only when a suspended run exists. Both
// calls are guarded: pre-integration (screens.js not yet loaded) they
// are no-ops, and screens.js self-inits on load as well, so either
// load order ends wired. buildScreens() is idempotent.
if(typeof buildScreens === "function"){ try{ buildScreens(); }catch(e){} }
if(typeof refreshContinueButton === "function"){ try{ refreshContinueButton(); }catch(e){} }
resize();
focusEl(document.getElementById("startBtn")); // G14: start screen owns focus at boot
// Phase 7 WS-3 (D-7.6): trap Tab inside the start overlay while it is
// visible; startGame()/startDailyRun() release it on game start. The
// trap is installed BEFORE showCanvasError below, so when the board
// cannot be drawn the (topmost) error overlay's trap replaces it, and
// dismissing the error re-traps the start screen (renderer.js).
try{ if(typeof trapFocus === "function") trapFocus(document.getElementById("startScreen")); }catch(e){}
// W-PLAY (MC9 play audit, 2026-12-06): the boot focus on startBtn above
// scrolls the tall start card to its bottom, hiding the title and class
// picker at 800px-high windows. Show the card's top instead; focus stays
// on startBtn. Guarded like the other boot calls (screens.js may load
// after boot.js, and the helper is a no-op without a real DOM).
if(typeof _scrollStartCardToTop === "function"){ try{ _scrollStartCardToTop(); }catch(e){} }
if(!ctx || !lctx) showCanvasError(!ctx ? "game board" : "lighting");
requestAnimationFrame(function(){ resize(); requestAnimationFrame(draw); });
