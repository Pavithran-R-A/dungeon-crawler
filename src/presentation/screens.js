/*
 * src/presentation/screens.js — WS-5 (Phase 7)
 * Defines: openOverlay, closeOverlay, showTutorial, showPause,
 *   togglePause, isPaused, resumeGame, showInventory, toggleInventory,
 *   showAchievements, showRunStats, showCredits, refreshContinueButton,
 *   buildScreens, suspendAndQuit, quitToMenu, showQuitConfirm,
 *   hideQuitConfirm, getOpenScreenId (MC-136)
 * Uses: gameState, player, gold, WEAPONS, getPlayerAtk, getRelic,
 *   ACHIEVEMENTS, achievements, loadMeta, newTotals, hasSuspendedRun,
 *   resumeRun, suspendRun, storageRemove, SUSPEND_KEY, updateHUD,
 *   logMsg, focusEl (guarded everywhere — this module never assumes
 *   another module is present)
 *
 * Screens + run flow (D-7.9). Overlays live in app/index.html; this
 * module only opens/closes them and renders their (read-only) content.
 * Load order (integration): after interface.js, before renderer.js.
 *
 * Pause model — read before changing it:
 * - Pause is a MENU state, not a gameState. gameState stays
 *   "playing" while paused, tracked separately by _paused. This is
 *   deliberate, not an oversight: suspendRun() serialises gameState
 *   and restoreRun() REJECTS any save whose gameState is not
 *   "playing", so a "paused" gameState would make Suspend & Quit
 *   write a suspend that resumeRun() can never restore. Keeping
 *   "playing" is what makes pause -> suspend -> resume work on the
 *   v1 suspend primitives in this tree. (WS-2's v2 suspend may revisit
 *   this at integration; until then, do not introduce a "paused"
 *   gameState.)
 * - The game is turn-based: nothing moves while no input arrives, so
 *   the pause menu itself is the freeze. What this module does NOT
 *   do: block keyboard/gamepad gameplay input while the pause overlay
 *   is open — dispatchAction() (input.js, WS-3's file) has no
 *   isPaused() gate yet. KNOWN GAP for integration: the coordinator /
 *   WS-3 must gate gameplay actions on isPaused() (exposed here for
 *   exactly that), or a move key pressed over the pause menu will
 *   still step the hero. The P key itself is wired by the coordinator
 *   in input.js (this module must not touch input.js); the HUD Pause
 *   button is wired here, in buildScreens().
 * - Pause refuses while the merchant overlay is open (merchantOpen)
 *   and while any other Phase 7 screen is open — one overlay at a
 *   time. Escape stays a no-op (D-7.3 / G14): overlays close via
 *   their buttons only, never via Esc.
 *
 * Pause menu contents (frozen by the WS-5 task): Resume, Suspend &
 * Quit, Quit to Menu (with an inline confirmation row). There is NO
 * Settings button in pause: the settings blocks live on the start
 * screen, and returning to the start screen mid-run to reach them
 * would discard the run. Settings stay on the start screen.
 *
 * Continue: the start-screen button is shown ONLY when
 * hasSuspendedRun() is true, re-checked on every return to the start
 * screen (refreshContinueButton is called by buildScreens and by
 * every path that shows the start screen). A failed resume logs the
 * reason, drops the unresumable (stale) suspend key so Continue is
 * never offered for a run that can never load, and hides the button.
 *
 * Quit to Menu discards the live run (gameState back to "start",
 * start screen shown). It does NOT delete a stored suspend: a suspend
 * left by an earlier run stays resumable. Suspend & Quit is the safe
 * path; Quit is the honest discard. Never auto-suspend on quit.
 *
 * Inventory is read-only: equipping is automatic in this game, so
 * there is no equip/use system to wire — do not invent one.
 *
 * All content rendered here uses textContent / createElement only
 * (no innerHTML anywhere in this module).
 */
"use strict";

var _screensBuilt = false;
var _paused = false;

var _SCREEN_IDS = ["tutorialOverlay", "pauseOverlay", "inventoryOverlay",
  "achievementsOverlay", "statsOverlay", "creditsOverlay"];
/* Integration (coordinator): open-screen state is tracked in JS, not
   read off DOM classes. _anyScreenOpen() used to return true for any
   overlay without the "hidden" class — but older test stubs'
   getElementById returns a FRESH element per call for ids outside
   their pre-built map, so the six Phase 7 overlays never carried
   "hidden" there and the input gate froze ALL dispatchAction moves
   from boot (baseline A4/A6/A8, phase1-defects P-G05* all failed on
   the integrated tree while passing on pristine). The real markup
   ships all six hidden, so production behaviour is unchanged; the
   flag is the single source of truth and every visibility change
   funnels through openOverlay/closeOverlay below. */
var _openScreenId = null;

/* ---- Small DOM helpers (all guarded, never throw) ---- */
function _el(id){
  try{
    if(typeof document === "undefined" || !document ||
       typeof document.getElementById !== "function") return null;
    return document.getElementById(id);
  }catch(e){ return null; }
}
function _focus(el){
  try{ if(el && typeof focusEl === "function") focusEl(el); }catch(e){}
}
function _focusCanvas(){ _focus(_el("game")); }
function _focusStartBtn(){ _focus(_el("startBtn")); }
/* W-PLAY (MC9 play audit, 2026-12-06): focusing startBtn scrolls the
   tall start card to its bottom (the button sits near the card's end),
   so at 800px-high windows the title and class picker are above the
   viewport at load (measured: card scrollTop 603 = max, h1 577px above
   the viewport). The card is scrollable; show its top. Focus stays on
   startBtn — Tab still works from there. Called at boot and whenever
   the start screen regains focus after an overlay closes. */
function _scrollStartCardToTop(){
  try{
    var c = document.querySelector("#startScreen .card");
    if(c) c.scrollTop = 0;
  }catch(e){}
}
/* Clear a container's rendered rows (textContent="" drops children in
 * a real DOM; the vm stub mirrors that). */
function _clearEl(el){
  if(!el) return;
  try{ el.textContent = ""; }catch(e){}
}
function _addRow(parent, text){
  if(!parent) return null;
  try{
    var row = document.createElement("div");
    row.textContent = text;
    parent.appendChild(row);
    return row;
  }catch(e){ return null; }
}
function _anyScreenOpen(){
  return _openScreenId !== null;
}
/* After closing a screen, focus goes back to the board mid-run and to
 * the start button on the start screen. Phase 7 integration: closing a
 * screen over the start menu must RE-TRAP the start overlay —
 * trapFocus() holds a single slot, so the screen's trap replaced the
 * boot trap when it opened; without this, Tab would escape the start
 * menu after the first tutorial/achievements visit. */
function _refocusAfterClose(){
  try{
    if(typeof gameState !== "undefined" && gameState === "playing") _focusCanvas();
    else {
      _focusStartBtn();
      _scrollStartCardToTop();
      try{
        var s = _el("startScreen");
        if(s && typeof trapFocus === "function") trapFocus(s);
      }catch(e){}
    }
  }catch(e){ _focusStartBtn(); }
}

/* ---- Generic open / close ----
 * Phase 7 integration (WS-3 API): opening a screen traps Tab inside
 * it; closing releases the trap (focus returns to the invoking
 * element, then the caller's _refocusAfterClose moves it to the board
 * or the start button). Guarded: screens.js works without focus.js. */
function openOverlay(id){
  var el = _el(id);
  if(!el || !el.classList || typeof el.classList.remove !== "function") return false;
  try{ el.classList.remove("hidden"); }catch(e){ return false; }
  try{ if(typeof trapFocus === "function") trapFocus(el); }catch(e){}
  _openScreenId = id;
  return true;
}
function closeOverlay(id){
  var el = _el(id);
  if(!el || !el.classList || typeof el.classList.add !== "function") return false;
  try{ el.classList.add("hidden"); }catch(e){ return false; }
  if(_openScreenId === id) _openScreenId = null;
  // Release the trap ONLY when this overlay is the trapped one.
  // _closeAllScreens() closes all six overlays; an unconditional
  // release there would drop the trap of a DIFFERENT overlay that
  // happens to be open (e.g. closing the hidden tutorial overlay
  // must not release the start screen's trap).
  try{
    if(typeof getFocusTrapState === "function" && typeof releaseFocus === "function"){
      var st = getFocusTrapState();
      if(st && st.active && st.overlayId === id) releaseFocus();
    }
  }catch(e){}
  return true;
}
/* Public wrapper for the input gate (input.js): true while any Phase 7
 * screen overlay is visible. The merchant overlay is NOT in this list
 * (pre-existing Phase 3 behaviour — the game stays live behind it). */
function isAnyScreenOpen(){ return _anyScreenOpen(); }
/* MC-136: which Phase 7 screen is open (one of _SCREEN_IDS), or null.
 * The gamepad menu navigation in input.js needs the id to know whose
 * buttons to cycle; the gate above only says that one is open. */
function getOpenScreenId(){ return _openScreenId; }
/* Close every Phase 7 overlay. Used when opening one screen so two
 * overlays never stack. Returns how many were open. */
function _closeAllScreens(){
  var n = 0;
  for(var i = 0; i < _SCREEN_IDS.length; i++){
    var el = _el(_SCREEN_IDS[i]);
    if(el && el.classList && typeof el.classList.contains === "function" &&
       !el.classList.contains("hidden")) n++;
    closeOverlay(_SCREEN_IDS[i]);
  }
  return n;
}
/* Close one screen and return focus to where play (or the menu) lives. */
function _closeScreen(id){
  closeOverlay(id);
  _refocusAfterClose();
  return true;
}

/* ---- Tutorial ("How to Play") ----
 * Static markup in app/index.html; every claim below is an existing
 * mechanic only (boss floors 5/10/15/20, Sovereign on 25, potion
 * 16 HP, bomb 8 damage, bandage 8 HP, smoke de-alert, merchant
 * floors 3/8/13/18/23, shrine costs/effects, relic cap 8, daily
 * seed). No invented mechanics. */
function showTutorial(){
  _closeAllScreens();
  if(!openOverlay("tutorialOverlay")) return false;
  _focus(_el("tutorialCloseBtn"));
  return true;
}

/* ---- Pause ---- */
function isPaused(){ return _paused; }

function showPause(){
  if(typeof gameState === "undefined" || gameState !== "playing") return false;
  try{
    if(typeof merchantOpen !== "undefined" && merchantOpen) return false;
  }catch(e){}
  // MC-125: no pause while a relic offer is pending — the decision
  // comes first (one keypress), then the pause menu is available.
  // The offer is modal ("you must decide before moving on"); letting
  // the pause trap replace the offer trap would strand a keyboard
  // player with no way back to the decision.
  try{
    if(typeof player !== "undefined" && player && player.pendingRelicOffer) return false;
  }catch(e){}
  if(_anyScreenOpen() && !_isPauseOpen()) return false;
  hideQuitConfirm();
  _closeAllScreens();
  if(!openOverlay("pauseOverlay")) return false;
  _paused = true;
  _focus(_el("resumeBtn"));
  return true;
}
function _isPauseOpen(){
  return _openScreenId === "pauseOverlay";
}
/* Resume: close the pause menu, clear the paused flag, back to the board. */
function resumeGame(){
  closeOverlay("pauseOverlay");
  hideQuitConfirm();
  _paused = false;
  _focusCanvas();
  return true;
}
/* Toggle for the P key / HUD Pause button (wired by the coordinator in
 * input.js and by buildScreens() below respectively). Returns true
 * when the pause state actually changed. */
function togglePause(){
  if(_paused) return resumeGame();
  return showPause();
}

/* ---- Quit confirmation (inline row inside the pause menu, not a
 * separate overlay — D-7.9: fewer traps to manage) ---- */
function showQuitConfirm(){
  var row = _el("quitConfirmRow");
  if(!row || !row.classList) return false;
  try{ row.classList.remove("hidden"); }catch(e){ return false; }
  _focus(_el("quitConfirmYes"));
  return true;
}
function hideQuitConfirm(){
  var row = _el("quitConfirmRow");
  if(!row || !row.classList) return false;
  try{ row.classList.add("hidden"); }catch(e){ return false; }
  return true;
}

/* ---- Return to the start screen (shared tail of both quit paths) ---- */
function _returnToStartScreen(){
  _paused = false;
  try{ if(typeof gameState !== "undefined") gameState = "start"; }catch(e){}
  // MC-120: a pending relic offer (and any step it interrupted) ends
  // with the run — clear both and hide the overlay, so no stale offer
  // survives over the start screen. A SUSPENDED run is unaffected:
  // the offer lives in the saved suspend, and restoreRun re-renders
  // the overlay from it on resume.
  try{
    if(typeof player !== "undefined" && player){
      player.pendingRelicOffer = null;
      player.deferredTileEntry = null;
    }
  }catch(e){}
  try{ if(typeof renderRelicOfferOverlay === "function") renderRelicOfferOverlay(); }catch(e){}
  closeOverlay("pauseOverlay");
  hideQuitConfirm();
  var end = _el("endScreen");
  if(end && end.classList) { try{ end.classList.add("hidden"); }catch(e){} }
  var start = _el("startScreen");
  if(start && start.classList) { try{ start.classList.remove("hidden"); }catch(e){} }
  // Phase 7 integration: the run is over, so the start overlay owns
  // focus again — re-trap Tab inside it (the boot trap was released
  // when the run started). Guarded: works without focus.js.
  try{ if(typeof trapFocus === "function") trapFocus(start); }catch(e){}
  try{ if(typeof updateHUD === "function") updateHUD(); }catch(e){}
  refreshContinueButton();
  _focusStartBtn();
  return true;
}

/* ---- Suspend & Quit: the safe path out of a run ---- */
function suspendAndQuit(){
  if(typeof suspendRun !== "function") return { ok:false, reason:"suspend unavailable" };
  var result = null;
  try{ result = suspendRun(); }catch(e){ result = { ok:false, reason:"suspend failed: " + e.message }; }
  if(!result || !result.ok){
    var reason = (result && result.reason) ? result.reason : "unknown";
    try{ if(typeof logMsg === "function") logMsg("Could not suspend the run: " + reason); }catch(e){}
    // MC-051: pass the durability through so callers (and tests) can
    // tell a session-only fallback from a storage failure.
    return { ok:false, reason:reason,
      durability: (result && result.durability) ? result.durability : "failed" };
  }
  _returnToStartScreen();
  // MC-100: abandoning the run restores the player's own menu
  // selections at once. A suspended daily's run state lives in the
  // suspend (runDifficulty, class, boon), so the menu selections
  // never affect a later resume — the menu simply stops showing the
  // daily's fixed config as if it were the player's own.
  try{ if(typeof restoreDailySelections === "function") restoreDailySelections(); }catch(e){}
  return { ok:true, durability: result.durability || "durable", backup: result.backup || "unknown" };
}

/* ---- Quit to Menu: discards the live run. No auto-suspend, and any
 * suspend stored by an EARLIER run is left alone (still resumable).
 * MC-100: quitting also restores the player's own menu selections
 * when the abandoned run was a daily (see suspendAndQuit). ---- */
function quitToMenu(){
  try{ if(typeof logMsg === "function") logMsg("Run abandoned. The crypt keeps what it was given."); }catch(e){}
  _returnToStartScreen();
  try{ if(typeof restoreDailySelections === "function") restoreDailySelections(); }catch(e){}
  return true;
}

/* ---- Inventory (I key; read-only) ---- */
function showInventory(){
  if(typeof gameState === "undefined" || gameState !== "playing") return false;
  if(_paused) return false;
  // MC-125: no inventory while a relic offer is pending — same modal
  // decision-first rule as showPause above.
  try{
    if(typeof player !== "undefined" && player && player.pendingRelicOffer) return false;
  }catch(e){}
  try{
    if(typeof merchantOpen !== "undefined" && merchantOpen) return false;
  }catch(e){}
  var body = _el("inventoryBody");
  _clearEl(body);
  var p = null;
  try{ if(typeof player !== "undefined") p = player; }catch(e){}
  if(!p){
    _addRow(body, "No run in progress.");
  } else {
    var wName = "";
    var atk = 0;
    try{
      if(typeof WEAPONS !== "undefined" && WEAPONS && WEAPONS[p.weaponIdx]) wName = WEAPONS[p.weaponIdx].name;
    }catch(e){}
    try{ if(typeof getPlayerAtk === "function") atk = getPlayerAtk(p); }catch(e){}
    // MC-122: the weapon line carries the same comparison data as the
    // merchant offer — special and shared utility value — so the
    // player can judge the weapon they carry, not just its attack.
    var wExtra = "";
    try{
      if(typeof weaponSpecialText === "function" && typeof weaponValueOrAtk === "function")
        wExtra = " (" + weaponSpecialText(p.weaponIdx) + ", utility " + weaponValueOrAtk(p.weaponIdx).toFixed(1) + ")";
    }catch(e){}
    _addRow(body, "Weapon: " + (wName || "Unknown") + " — ATK " + atk + wExtra);
    var relics = (p.relics && typeof p.relics.length === "number") ? p.relics : [];
    var unidentified = (p.unidentifiedRelics && typeof p.unidentifiedRelics.length === "number") ? p.unidentifiedRelics : [];
    if(!relics.length){
      _addRow(body, "Relics: none yet — elites, bosses, the merchant, shrines and secret rooms offer them.");
    } else {
      _addRow(body, "Relics (" + relics.length + " of 8):");
      for(var i = 0; i < relics.length; i++){
        if(unidentified.indexOf(relics[i]) !== -1){
          _addRow(body, "  Strange Relic (unidentified)");
        } else {
          var r = null;
          try{ if(typeof getRelic === "function") r = getRelic(relics[i]); }catch(e){}
          _addRow(body, "  " + (r ? (r.name + " — " + r.desc) : relics[i]));
        }
      }
    }
    // §4.5 M1 (MC-112): persistent line listing the claimed Boss
    // Milestone Boons, so the player can see the run's earned power.
    var mbs = (p.milestoneBoons && typeof p.milestoneBoons.length === "number") ? p.milestoneBoons : [];
    if(mbs.length){
      var mb = p.milestoneBonus || {};
      var mparts = [];
      if(mb.atk) mparts.push("+" + mb.atk + " ATK");
      if(mb.maxHp) mparts.push("+" + mb.maxHp + " Max HP");
      if(mb.potionBonus) mparts.push("+" + mb.potionBonus + " Potion Power");
      if(mb.thorns) mparts.push("+" + mb.thorns + " Thorns");
      if(mb.lifesteal) mparts.push("+" + mb.lifesteal + " Lifesteal");
      _addRow(body, "Boss Milestones (F" + mbs.join(", F") + "): " + mparts.join(", ") + ".");
    }
    var cons = p.consumables || {};
    var potions = (typeof p.potions === "number") ? p.potions : 0;
    var g = 0;
    try{ if(typeof gold === "number") g = gold; }catch(e){}
    _addRow(body, "Potions: " + potions + "  ·  Bombs: " + (cons.bomb | 0) +
      "  ·  Bandages: " + (cons.bandage | 0) + "  ·  Smoke Bombs: " + (cons.smoke | 0));
    _addRow(body, "Gold: " + g);
  }
  _closeAllScreens();
  if(!openOverlay("inventoryOverlay")) return false;
  _focus(_el("inventoryCloseBtn"));
  return true;
}
function toggleInventory(){
  var el = _el("inventoryOverlay");
  if(el && el.classList && typeof el.classList.contains === "function" &&
     !el.classList.contains("hidden")) return _closeScreen("inventoryOverlay");
  return showInventory();
}

/* ---- Achievements ---- */
function showAchievements(){
  var countEl = _el("achievementsCount");
  var body = _el("achievementsBody");
  _clearEl(body);
  var table = [];
  try{ if(typeof ACHIEVEMENTS !== "undefined" && ACHIEVEMENTS) table = ACHIEVEMENTS; }catch(e){}
  var unlockedCount = 0;
  for(var i = 0; i < table.length; i++){
    var a = table[i];
    var unlocked = false;
    try{
      if(typeof achievements !== "undefined" && achievements &&
         typeof achievements.isUnlocked === "function") unlocked = !!achievements.isUnlocked(a.id);
    }catch(e){}
    if(unlocked) unlockedCount++;
    /* The ACHIEVEMENTS table defines no per-achievement progress
     * counts (its tests are pass/fail predicates), so none are shown
     * here — the run-statistics screen carries the lifetime numbers
     * those tests read. The header count below is the progress.
     * No glyph prefixes: Phase 5 G1 forbids stray glyphs (✓/★) in
     * source outside the retained lines — unlocked vs locked is
     * carried by the "(locked)" suffix alone. */
    _addRow(body, a.name + " — " + a.desc +
      (unlocked ? "" : " (locked)"));
  }
  if(!table.length) _addRow(body, "No achievements defined.");
  if(countEl){
    try{ countEl.textContent = unlockedCount + " of " + table.length + " unlocked"; }catch(e){}
  }
  _closeAllScreens();
  if(!openOverlay("achievementsOverlay")) return false;
  _focus(_el("achievementsCloseBtn"));
  return true;
}

/* ---- Run statistics ---- */
function showRunStats(){
  var body = _el("statsBody");
  var runsEl = _el("runsBody");
  _clearEl(body);
  _clearEl(runsEl);
  var meta = null;
  try{ if(typeof loadMeta === "function") meta = loadMeta(); }catch(e){}
  var totals = (meta && meta.totals) ? meta.totals : null;
  if(!totals){
    try{ if(typeof newTotals === "function") totals = newTotals(); }catch(e){}
  }
  if(!totals) totals = {};
  function num(key){
    var v = totals[key];
    return (typeof v === "number" && !isNaN(v)) ? v : 0;
  }
  _addRow(body, "Runs: " + num("totalRuns") + "  ·  Wins: " + num("totalWins") +
    "  ·  Deaths: " + num("totalDeaths") + "  ·  Best floor: " + num("bestFloor"));
  _addRow(body, "Kills: " + num("totalKills") + "  ·  Bosses slain: " + num("totalBossesSlain") +
    "  ·  Elites slain: " + num("totalEliteKills"));
  _addRow(body, "Gold earned: " + num("totalGoldEarned") + "  ·  Gold spent: " + num("totalGoldSpent") +
    "  ·  Potions drunk: " + num("totalPotionsDrunk"));
  _addRow(body, "Relics found: " + num("totalRelicsFound") + "  ·  Secrets found: " + num("totalSecretsFound") +
    "  ·  Merchant buys: " + num("totalMerchantBuys") + "  ·  Traps survived: " + num("totalTrapsSurvived"));
  var runs = (meta && Array.isArray(meta.runs)) ? meta.runs : [];
  if(!runs.length){
    _addRow(runsEl, "No finished runs yet — your completed runs will be listed here.");
  } else {
    /* Most recent first, display capped at 10 (meta itself caps at 50). */
    var shown = runs.slice(-10).reverse();
    for(var i = 0; i < shown.length; i++){
      var r = shown[i] || {};
      var outcome = (r.wins) ? "Won" : (r.deaths ? "Died" : "Ended");
      var floor = (typeof r.floorsReached === "number") ? r.floorsReached :
        (typeof r.floorNum === "number" ? r.floorNum : "?");
      _addRow(runsEl, outcome + " — Floor " + floor + " · " +
        (typeof r.kills === "number" ? r.kills : 0) + " kills · " +
        (typeof r.gold === "number" ? r.gold : 0) + " gold" +
        (typeof r.classId === "string" ? " · " + r.classId : "") +
        (typeof r.difficultyId === "string" ? " · " + r.difficultyId : ""));
    }
  }
  _closeAllScreens();
  if(!openOverlay("statsOverlay")) return false;
  _focus(_el("statsCloseBtn"));
  return true;
}

/* ---- Credits ---- */
function showCredits(){
  _closeAllScreens();
  if(!openOverlay("creditsOverlay")) return false;
  _focus(_el("creditsCloseBtn"));
  return true;
}

/* ---- Continue button ---- */
function refreshContinueButton(){
  var btn = _el("continueBtn");
  if(!btn || !btn.classList) return false;
  var has = false;
  try{ has = (typeof hasSuspendedRun === "function") ? !!hasSuspendedRun() : false; }catch(e){ has = false; }
  try{
    if(has) btn.classList.remove("hidden");
    else btn.classList.add("hidden");
  }catch(e){ return false; }
  return has;
}
/* Continue click: resume the suspended run. On success the start
 * screen hides and the board takes focus (restoreRun already set
 * gameState to "playing" and refreshed the HUD). When the resume
 * consumed the save only via the tombstone, the run is live but the
 * old suspend may still be on disk: say so in the log so the player
 * re-suspends instead of trusting a stale Continue. (MC-085: a
 * resume whose consumption could not be recorded at all no longer
 * enters the run — resumeRun blocks it before mutating anything —
 * so that case cannot reach the success branch.) On failure the
 * reason is logged; the stored suspends are dropped ONLY when
 * resumeRun reports them unresumable (both candidates dead — corrupt
 * or already consumed), so a transient failure never destroys a
 * recoverable run. Returns true only on a successful resume. */
function handleContinueClick(){
  if(typeof resumeRun !== "function") return false;
  var result = null;
  try{ result = resumeRun(); }catch(e){ result = { ok:false, reason:"resume failed: " + e.message }; }
  if(result && result.ok){
    var start = _el("startScreen");
    if(start && start.classList) { try{ start.classList.add("hidden"); }catch(e){} }
    // Phase 7 integration: the boot start-trap is still active on the
    // (now hidden) start screen — release it, or Tab would cycle
    // inside a hidden overlay. startGame() does the same on Enter.
    try{ if(typeof releaseFocus === "function") releaseFocus(); }catch(e){}
    try{ if(typeof updateHUD === "function") updateHUD(); }catch(e){}
    if(result.consumed && result.consumed !== "deleted"){
      try{ if(typeof logMsg === "function") logMsg("Note: the old suspend could not be deleted (" + result.consumed + ") — suspend again from the pause menu to be safe."); }catch(e){}
    }
    refreshContinueButton(); // suspend key is gone: hide Continue again
    _focusCanvas();
    return true;
  }
  var reason = (result && result.reason) ? result.reason : "unknown";
  try{ if(typeof logMsg === "function") logMsg("Could not resume the suspended run: " + reason); }catch(e){}
  // MC-052: drop stale suspends only when resumeRun says they are
  // unresumable. A corrupt primary + valid backup (MC-053) must NOT
  // lose the backup here — resumeRun already fell back to it, and a
  // failed resume deletes nothing.
  if(result && result.unresumable){
    try{
      if(typeof storageRemove === "function" && typeof SUSPEND_KEY !== "undefined") storageRemove(SUSPEND_KEY);
    }catch(e){}
    try{
      if(typeof storageRemove === "function" && typeof SUSPEND_BACKUP_KEY !== "undefined") storageRemove(SUSPEND_BACKUP_KEY);
    }catch(e){}
  }
  refreshContinueButton();
  return false;
}

/* ---- Wiring (idempotent; safe to call twice) ---- */
function buildScreens(){
  if(_screensBuilt) return true;
  _screensBuilt = true;
  function on(id, event, fn){
    var el = _el(id);
    if(el && el.addEventListener){
      try{ el.addEventListener(event, fn); }catch(e){}
    }
  }
  on("pauseBtn", "click", function(){ togglePause(); });
  on("resumeBtn", "click", function(){ resumeGame(); });
  on("suspendQuitBtn", "click", function(){ suspendAndQuit(); });
  on("quitMenuBtn", "click", function(){ showQuitConfirm(); });
  on("quitConfirmYes", "click", function(){ quitToMenu(); });
  on("quitConfirmNo", "click", function(){ hideQuitConfirm(); });
  on("continueBtn", "click", function(){ handleContinueClick(); });
  on("tutorialBtn", "click", function(){ showTutorial(); });
  on("tutorialCloseBtn", "click", function(){ _closeScreen("tutorialOverlay"); });
  on("inventoryCloseBtn", "click", function(){ _closeScreen("inventoryOverlay"); });
  on("achievementsBtn", "click", function(){ showAchievements(); });
  on("achievementsCloseBtn", "click", function(){ _closeScreen("achievementsOverlay"); });
  on("statsBtn", "click", function(){ showRunStats(); });
  on("statsCloseBtn", "click", function(){ _closeScreen("statsOverlay"); });
  on("creditsBtn", "click", function(){ showCredits(); });
  on("creditsCloseBtn", "click", function(){ _closeScreen("creditsOverlay"); });
  refreshContinueButton();
  return true;
}

/* Self-init, same pattern as interface.js's blur/focus IIFE: wire the
 * buttons as soon as this module loads (the DOM is parsed by then —
 * scripts sit at the end of <body>). boot.js also calls buildScreens()
 * (guarded), so the wiring survives either load order. */
(function(){
  try{ buildScreens(); }catch(e){}
})();
