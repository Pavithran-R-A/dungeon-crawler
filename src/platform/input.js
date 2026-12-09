/* src/platform/input.js
 *
 * Globals defined: DIRS, BINDINGS, INPUT_REPEAT_MS, windowFocused, __inputLastMoveAt,
 *   setWindowFocused, dispatchAction, __attackModeArmed, updateAttackModeBtn,
 *   __padPrev, __padLastMove, __padLastDir,
 *   __PAD_MENU_BUTTONS, __PAD_MENU_CLOSE, __padOpenScreenButtons,
 *   __padMenuMove, __padMenuActivate, __padMenuClose,
 *   __padAdjustFocusedSlider,
 *   pollGamepad, startGame
 * Globals used: gameState, tryMove, tryAttack, drinkPotion, resetRun, focusEl, toggleMute, draw,
 *   logMsg, document, window, navigator
 * Source: app/index.html lines 1054-1239
 * Extracted verbatim from app/index.html lines 1054-1239 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

/* ================= Input ================= */
// Unified input architecture (G05–G07). Every input path — keyboard,
// on-screen touch pad, the Drink button, and the gamepad poll — routes
// through dispatchAction(); no input path calls tryMove / drinkPotion /
// startGame directly. Turn consumption, menu gating, focus gating and
// repeat control therefore live in exactly one place.
//
// Contract:
//   dispatchAction("move",  {dx, dy})  — step / bump-attack / descend
//   dispatchAction("attack",{dx, dy})  — explicit attack in a direction:
//     adjacent bump-attack, Ranger 2-tile shot, or reach-weapon 2-tile
//     strike (MC-078: a move input never attacks at range, so the
//     Ranger / reach shot needs this input — Shift+direction on
//     keyboard, Y+direction on gamepad, ATK toggle + D-pad on touch)
//   dispatchAction("drink")            — drink a potion
//   dispatchAction("start")            — start / restart a run
// Unknown types are ignored (no throw, no turn). dispatchAction returns
// true when the action was accepted and executed, false when ignored.
// One dispatched action spends at most one turn, exactly as before:
// a move / bump / drink / descend costs one turn, bumping a wall costs
// none, and a potion at full HP costs neither a turn nor a potion
// (those rules stay inside tryMove / drinkPotion, untouched). A move
// step is clamped to one tile, so no caller can teleport the hero.
//
// Key repeat: a held movement key fires repeated keydown events with
// ev.repeat === true. Repeats are throttled to one accepted move per
// 120 ms, measured from the last accepted move using the event's
// timeStamp (the gamepad's own ~170 ms held-direction repeat is the
// reference cadence). Fresh presses are never throttled, so rapid
// tapping still moves on every tap. Drink and start are edge-triggered:
// repeat events for them are dropped, so holding Q drinks exactly once
// and holding Enter / Space can never restart the run twice.
//
// Focus: dispatchAction is inert while the window is unfocused
// (setWindowFocused(false)); blur / focus listeners keep the flag in
// sync. Keyboard input routes through the dispatcher, so it inherits
// the gate; the gamepad poll does too.
//
// Menus: on the start / death / win screens only "start" is accepted —
// gameplay actions are inert there. While playing, "start" is ignored,
// so Enter mid-run can never restart the run.
//
// Pause (Phase 7): P toggles the pause menu, I toggles the inventory
// (both playing-only, edge-triggered). While paused, or while any
// Phase 7 screen overlay is open, move / drink / merchant / consumable
// / buy actions are inert — see the gate inside dispatchAction below.
//
// Escape is intentionally unhandled (G14): it does nothing in every game
// state — it never dismisses an overlay, restarts, or spends a turn.
var DIRS = { up:[0,-1], down:[0,1], left:[-1,0], right:[1,0] };

// Configurable bindings: key name -> action. Change a value here to
// rebind a key; the handler logic below never needs editing. Lookup is
// case-insensitive for letter keys, so Q and q both drink, W and w both
// move up. Defaults preserve the original keys exactly.
var BINDINGS = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  w: "up", s: "down", a: "left", d: "right",
  q: "drink", Enter: "start", " ": "start",
  "1": "select-knight", "2": "select-rogue", "3": "select-acolyte", "4": "select-ranger",
  m: "merchant", b: "bomb", n: "bandage", v: "smoke", y: "daily", u: "cycle-boon",
  p: "pause", i: "inventory"
};
var INPUT_REPEAT_MS = 120;
var windowFocused = true; // assumed focused until a blur event says otherwise
var __inputLastMoveAt = -Infinity; // timeStamp of the last accepted keyboard move

function setWindowFocused(focused){ windowFocused = !!focused; }

function dispatchAction(type, payload){
  if(!windowFocused) return false;
  payload = payload || {};
  if(type === "start"){
    if(gameState === "playing") return false;
    if(payload.repeat) return false; // held Enter / Space / A: edge-triggered only
    startGame();
    // Phase 6 WS-2: uiClick on menu button activation. The single
    // dispatchAction funnel covers the start/again buttons, Enter /
    // Space and gamepad A/Start — one site, not per-button.
    if(typeof sfx !== "undefined" && typeof sfx.uiClick === "function") sfx.uiClick();
    return true;
  }
  if(type === "difficulty"){
    if(gameState === "playing") return false; // D cycles difficulty on the start screen only
    if(payload.repeat) return false; // held D cycles exactly once per press
    cycleDifficulty();
    updateDifficultyDisplay(true);
    return true;
  }
  if(type === "cycle-boon"){
    // Phase 4 WS-5: cycle the selected starting boon — START SCREEN ONLY
    // (stricter than "difficulty", which also works on the end screens).
    // Edge-triggered; no turn is ever spent.
    if(gameState !== "start") return false;
    if(payload.repeat) return false;
    if(typeof cycleBoon === "function") cycleBoon();
    return true;
  }
  if(type.indexOf("select-") === 0){
    // Phase 3 WS-2: class selection, start screen only (keys 1-4).
    // Repeats are dropped like drink/start (edge-triggered).
    if(gameState !== "start") return false;
    if(payload.repeat) return false;
    var classPicked = selectClass(type.slice("select-".length));
    // Phase 6 WS-2: uiClick on class select (same dispatchAction
    // funnel as "start" — a successful selection clicks once).
    if(classPicked && typeof sfx !== "undefined" && typeof sfx.uiClick === "function") sfx.uiClick();
    return classPicked;
  }
  // Phase 4 WS-2: daily run (start screen / end screens only; Y key or Daily button).
  if(type === "daily"){
    if(gameState === "playing") return false;
    if(payload.repeat) return false; // held Y starts exactly once
    var dailyStarted = (typeof startDailyRun === "function") ? startDailyRun() : false;
    // Phase 6 WS-2: uiClick on daily-run start (same funnel).
    if(dailyStarted && typeof sfx !== "undefined" && typeof sfx.uiClick === "function") sfx.uiClick();
    return dailyStarted;
  }
  // Phase 7 integration (WS-5 gap): P pauses, I opens the inventory.
  // Edge-triggered; playing only (showPause / showInventory enforce
  // their own guards: no pause while the merchant or another screen is
  // open, no inventory while paused). No turn is ever spent. Placed
  // before the menus gate below: while paused, "pause" must still get
  // through to resume (the pause gate further down only blocks
  // gameplay actions).
  if(type === "pause"){
    if(gameState !== "playing") return false;
    if(payload.repeat) return false;
    if(typeof togglePause === "function") togglePause();
    return true;
  }
  if(type === "inventory"){
    if(gameState !== "playing") return false;
    if(payload.repeat) return false;
    if(typeof toggleInventory === "function") toggleInventory();
    return true;
  }
  if(gameState !== "playing") return false; // menus: only "start" gets through
  // Phase 7 integration (WS-5 gap): while paused, or while any Phase 7
  // screen overlay is open (pause / inventory / tutorial / achievements
  // / stats / credits), gameplay actions are inert — the game is frozen
  // or the board is covered, so a move key must never step the hero
  // blind. The gate lives here so every input path (keyboard, touch,
  // gamepad) inherits it. "pause" / "inventory" themselves are handled
  // above and never reach this gate. The merchant overlay has its own
  // gate just below (MC-103): gameplay actions are inert while it is
  // open, but its own actions (buy / close) still pass through.
  if((typeof isPaused === "function" && isPaused()) ||
     (typeof isAnyScreenOpen === "function" && isAnyScreenOpen())){
    if(type === "move" || type === "attack" || type === "drink" || type === "merchant" ||
       type === "bomb" || type === "bandage" || type === "smoke" || type === "buy") return false;
  }
  // MC-103: while the merchant overlay is open, the game board is
  // covered and the run is live behind it — but only the overlay's own
  // actions may run. A move / attack / drink / consumable key must not
  // step the hero blind, spend a turn, or let enemies act while the
  // player cannot see the board (the old code deliberately left this
  // ungated: "buying costs no turn and the game stays live behind
  // it" — true of buying, false of gameplay actions). "merchant"
  // (M to close) and "buy" (the overlay's purpose) still pass through;
  // pause / inventory are handled above and refuse while the merchant
  // is open inside showPause / showInventory.
  if(typeof merchantOpen !== "undefined" && merchantOpen){
    if(type === "move" || type === "attack" || type === "drink" ||
       type === "bomb" || type === "bandage" || type === "smoke") return false;
  }
  // §4.4 relic choice: while a relic offer is pending, the hero must
  // decide before acting — board actions are inert until the offer is
  // resolved via "relicOffer" (which passes this gate: it is not a
  // board action). "merchant" is NOT blocked: closing the merchant
  // overlay is UI, and buying is refused inside buyItem while an
  // offer is pending. Pause / inventory are UI paths, not dispatch
  // actions — but showPause / showInventory themselves refuse while
  // an offer is pending (MC-125: the decision comes first, then the
  // pause menu; suspend stays reachable the moment the offer is
  // resolved). Resolving costs no turn.
  if(typeof player !== "undefined" && player && player.pendingRelicOffer){
    if(type === "move" || type === "attack" || type === "drink" ||
       type === "bomb" || type === "bandage" || type === "smoke" ||
       type === "buy") return false;
  }
  if(type === "relicOffer"){
    if(payload.repeat) return false;
    if(typeof resolveRelicOffer !== "function") return false;
    var _res = resolveRelicOffer(player, payload);
    if(_res && _res.ok && typeof updateHUD === "function") updateHUD();
    return !!(_res && _res.ok);
  }
  if(type === "move"){
    var dx = Math.sign(payload.dx || 0), dy = Math.sign(payload.dy || 0);
    // MC-107: only legal orthogonal unit steps. A diagonal step, a
    // zero step, or a non-numeric direction is refused — no caller
    // (keyboard, touch, gamepad, bot) can move the hero diagonally.
    if(Math.abs(dx) + Math.abs(dy) !== 1) return false;
    if(payload.repeat){
      // Held-key auto-repeat: throttle to one move per INPUT_REPEAT_MS.
      var t = (typeof payload.timeStamp === "number") ? payload.timeStamp : NaN;
      if(isNaN(t)) return false; // cannot verify the cadence: drop the repeat
      if(t - __inputLastMoveAt < INPUT_REPEAT_MS) return false;
    }
    if(typeof payload.timeStamp === "number") __inputLastMoveAt = payload.timeStamp;
    tryMove(dx, dy);
    return true;
  }
  // MC-078: explicit attack (Shift+direction / Y+direction / ATK+D-pad).
  // Repeat-throttled exactly like a move (same cadence, same timestamp
  // gate), so holding Shift+direction attacks steadily without flooding
  // turns; a fresh press is never throttled.
  if(type === "attack"){
    var adx = Math.sign(payload.dx || 0), ady = Math.sign(payload.dy || 0);
    // MC-107: only legal orthogonal unit steps (see "move" above).
    if(Math.abs(adx) + Math.abs(ady) !== 1) return false;
    if(payload.repeat){
      var at = (typeof payload.timeStamp === "number") ? payload.timeStamp : NaN;
      if(isNaN(at)) return false;
      if(at - __inputLastMoveAt < INPUT_REPEAT_MS) return false;
    }
    if(typeof payload.timeStamp === "number") __inputLastMoveAt = payload.timeStamp;
    tryAttack(adx, ady);
    return true;
  }
  if(type === "drink"){
    if(payload.repeat) return false; // held Q / held X: one drink per press
    drinkPotion();
    return true;
  }
  // WS-5: merchant toggle + consumables. All edge-triggered (a held key
  // fires once). Toggling/buying spends no turn; the consumable
  // functions spend the turn themselves, exactly like drinkPotion.
  if(type === "merchant"){
    if(payload.repeat) return false;
    toggleMerchant();
    return true;
  }
  if(type === "bomb"){ if(payload.repeat) return false; useBomb(); return true; }
  if(type === "bandage"){ if(payload.repeat) return false; useBandage(); return true; }
  if(type === "smoke"){ if(payload.repeat) return false; useSmoke(); return true; }
  if(type === "buy"){
    if(payload.repeat) return false;
    if(merchantOpen) buyItem(player, payload.slot);
    return true;
  }
  return false; // unknown action: ignored, no throw, no turn
}
window.addEventListener("blur", function(){ setWindowFocused(false); });
window.addEventListener("focus", function(){ setWindowFocused(true); });

document.addEventListener("keydown", function(ev){
  var key = ev.key || "";
  // Phase 6 WS-3: menu music cannot start before the first user
  // gesture (autoplay policy), so the first keydown on the start
  // screen starts it; startMenuMusic() itself no-ops while the motif
  // is already playing, so this is once per start-screen visit.
  // startGame() stops it again. Mouse-only visitors hear no menu
  // music until they press a key — see PHASE6-PATCHES-ws3.md.
  if(gameState === "start") maybeStartMenuMusic();
  // D cycles difficulty on the start screen (in-game D still moves right).
  if((key === "d" || key === "D") && gameState !== "playing"){
    if(!ev.repeat) dispatchAction("difficulty");
    return;
  }
  // WS-5: Esc closes the merchant overlay when it is open. Narrow
  // carve-out from G14 (Escape is otherwise a no-op everywhere): Esc
  // still does nothing when the merchant overlay is closed.
  if(key === "Escape" && typeof merchantOpen !== "undefined" && merchantOpen){
    closeMerchant();
    return;
  }
  // §4.4 relic choice: while an offer is pending, keys 1-8 replace
  // that carried relic (inventory order) and 0 keeps the build.
  // This precedes the merchant 1-3 buy branch below: a merchant
  // purchase that opened an offer must resolve as a choice, not a new
  // buy. Esc deliberately does NOT reject (a stray key must never
  // discard a relic decision); 0 is the reject key.
  if((key >= "1" && key <= "8") && gameState === "playing" && typeof player !== "undefined" && player && player.pendingRelicOffer){
    var _carried = player.relics || [];
    var _idx = Number(key) - 1;
    if(_idx < _carried.length)
      dispatchAction("relicOffer", { action:"replace", replaceId:_carried[_idx] });
    return;
  }
  if(key === "0" && gameState === "playing" && typeof player !== "undefined" && player && player.pendingRelicOffer){
    dispatchAction("relicOffer", { action:"reject" });
    return;
  }
  // MC-136: while an offer is pending, the arrow keys move the
  // selection cursor (Left/Up back, Right/Down forward, wrapping)
  // and Enter confirms it — the keyboard twin of the gamepad
  // D-pad + A path in pollGamepad. 1-8 / 0 above still address
  // options directly.
  if(gameState === "playing" && typeof player !== "undefined" && player && player.pendingRelicOffer){
    if(key === "ArrowLeft" || key === "ArrowUp"){
      if(typeof moveRelicOfferSelection === "function") moveRelicOfferSelection(-1);
      ev.preventDefault(); return;
    }
    if(key === "ArrowRight" || key === "ArrowDown"){
      if(typeof moveRelicOfferSelection === "function") moveRelicOfferSelection(1);
      ev.preventDefault(); return;
    }
    if(key === "Enter" && !ev.repeat){
      if(typeof confirmRelicOfferSelection === "function") confirmRelicOfferSelection();
      ev.preventDefault(); return;
    }
  }
  // MC-136: merchant open (no offer — the offer branch above owns
  // that state): arrows move the buy cursor, Enter buys the selected
  // slot. 1-3 above still buy directly.
  if(gameState === "playing" && typeof merchantOpen !== "undefined" && merchantOpen &&
     !(typeof player !== "undefined" && player && player.pendingRelicOffer)){
    if(key === "ArrowLeft" || key === "ArrowUp"){
      if(typeof moveMerchantSelection === "function") moveMerchantSelection(-1);
      ev.preventDefault(); return;
    }
    if(key === "ArrowRight" || key === "ArrowDown"){
      if(typeof moveMerchantSelection === "function") moveMerchantSelection(1);
      ev.preventDefault(); return;
    }
    if(key === "Enter" && !ev.repeat){
      if(typeof dispatchAction === "function" && typeof getMerchantSelection === "function")
        dispatchAction("buy", { slot: getMerchantSelection() });
      ev.preventDefault(); return;
    }
  }
  // MC-136: start-screen arrows — Left/Right cycle the class pick,
  // Up/Down cycle difficulty (the keyboard twin of the gamepad
  // start-screen path). Skipped while typing in a field, so the seed
  // box keeps its arrows.
  if(gameState === "start"){
    var _ae0 = null;
    try{ _ae0 = document.activeElement; }catch(e){}
    var _typing = !!(_ae0 && _ae0.tagName &&
      (_ae0.tagName === "INPUT" || _ae0.tagName === "TEXTAREA" || _ae0.tagName === "SELECT"));
    if(!_typing){
      if(key === "ArrowLeft"){
        if(typeof cycleClass === "function") cycleClass(-1);
        ev.preventDefault(); return;
      }
      if(key === "ArrowRight"){
        if(typeof cycleClass === "function") cycleClass(1);
        ev.preventDefault(); return;
      }
      if(key === "ArrowUp" || key === "ArrowDown"){
        if(!ev.repeat) dispatchAction("difficulty");
        ev.preventDefault(); return;
      }
    }
  }
  // WS-5: keys 1-3 buy merchant slots 0-2 while the overlay is open.
  // (On the start screen 1-4 select a class — WS-2 — so this is gated
  // on playing + overlay open.)
  // MC-106: propagate the key-repeat flag, like every other key path
  // in this handler. dispatchAction("buy") is edge-triggered and drops
  // repeats — but this branch never passed repeat, so a held 1/2/3 key
  // dispatched a buy on every auto-repeat event.
  if((key === "1" || key === "2" || key === "3") && gameState === "playing" && typeof merchantOpen !== "undefined" && merchantOpen){
    dispatchAction("buy", { slot: Number(key) - 1, repeat: ev.repeat });
    return;
  }
  var action = BINDINGS[key] || BINDINGS[key.toLowerCase()];
  if(!action) return;
  if(action === "start"){
    // W-PLAY (MC9 play audit, 2026-12-06, revised after a live probe):
    // Enter / Space while focus sits on an informational start-screen
    // button (How to Play / Achievements / Run Statistics / Credits)
    // must activate THAT button. The old dispatch below starts the run
    // instead — a keyboard-only player could never open the tutorial
    // (verified live: focus on tutorialBtn + Enter started a run).
    // Activate the button EXPLICITLY with el.click(), not via its
    // native Enter/Space activation: the live probe showed the native
    // click does NOT fire for a dispatched Enter keydown even with no
    // preventDefault (Space's keyup activation does fire), and the
    // Phase 2 fix already established that native activation cannot be
    // relied on here. preventDefault cancels the native attempt so the
    // button activates exactly once; held keys are edge-triggered like
    // the rest of this handler. startBtn / dailyBtn / continueBtn keep
    // the dispatch path: their clicks also start/resume, and the
    // type-a-seed, Tab, Enter flow depends on Enter dispatching start
    // while dailyBtn is focused.
    if(gameState === "start" && typeof document !== "undefined" && !ev.repeat){
      var _ae = document.activeElement;
      if(_ae && _ae.tagName === "BUTTON" &&
         (_ae.id === "tutorialBtn" || _ae.id === "achievementsBtn" ||
          _ae.id === "statsBtn" || _ae.id === "creditsBtn")){
        if(ev.preventDefault) ev.preventDefault();
        if(typeof _ae.click === "function") _ae.click();
        return;
      }
    }
    // As before: Enter / Space preventDefault on the start screen only;
    // Enter on the death / win screens starts without preventing.
    if(gameState === "start") ev.preventDefault();
    // G14 (Phase 2 fix): NO early return when focus is on the start/again
    // button. The old code returned here relying on the button's native
    // click — but it had just called preventDefault(), which cancels that
    // click, so Enter/Space could never start the game from the keyboard
    // (found by the Phase 2 live Electron boot test; the vm harnesses had
    // masked it because their fake events carry no ev.target). Dispatching
    // here is safe: if the native click also fires, the dispatcher's menu
    // gate ignores the second start once playing.
    dispatchAction("start", { repeat: ev.repeat });
  } else if(action === "drink"){
    dispatchAction("drink", { repeat: ev.repeat });
  } else if(action.indexOf("select-") === 0){
    // Phase 3 WS-2: keys 1-4 select a class on the start screen.
    dispatchAction(action, { repeat: ev.repeat });
  } else if(action === "cycle-boon"){
    // Phase 4 WS-5: U cycles the starting boon on the start screen only
    // (dispatchAction enforces the gameState gate).
    dispatchAction("cycle-boon", { repeat: ev.repeat });
  } else if(action === "merchant" || action === "bomb" || action === "bandage" || action === "smoke"){
    dispatchAction(action, { repeat: ev.repeat });
  } else if(action === "pause" || action === "inventory"){
    // Phase 7 integration: P pauses, I opens the inventory (playing
    // only; dispatchAction enforces the gate + edge-triggering).
    dispatchAction(action, { repeat: ev.repeat });
  } else if(action === "daily"){
    dispatchAction("daily", { repeat: ev.repeat });
  } else {
    var d = DIRS[action];
    if(d){
      ev.preventDefault();
      // MC-078: Shift+direction is the explicit ATTACK input (Ranger
      // 2-tile shot / reach-weapon 2-tile strike); a plain direction
      // is a move and never attacks at range. Works for arrows and
      // WASD alike (ev.key "D" with shift is still "D" here).
      if(ev.shiftKey) dispatchAction("attack", { dx: d[0], dy: d[1], repeat: ev.repeat, timeStamp: ev.timeStamp });
      else dispatchAction("move", { dx: d[0], dy: d[1], repeat: ev.repeat, timeStamp: ev.timeStamp });
    }
  }
});
document.querySelectorAll("#touch button").forEach(function(btn){
  btn.addEventListener("click", function(){
    var d = DIRS[btn.getAttribute("data-dir")];
    if(!d) return;
    // MC-078: the ATK toggle (button#attackModeBtn) arms the NEXT
    // D-pad press as the explicit ATTACK input, then disarms — the
    // touch equivalent of Shift+direction. A plain D-pad press is a
    // move and never attacks at range.
    if(__attackModeArmed){
      __attackModeArmed = false;
      updateAttackModeBtn();
      dispatchAction("attack", { dx: d[0], dy: d[1] });
    } else {
      dispatchAction("move", { dx: d[0], dy: d[1] });
    }
  });
});
// MC-078: touch attack-mode toggle. Guarded: a harness stub (or an old
// page) without the button must never break input wiring at load.
var __attackModeArmed = false;
function updateAttackModeBtn(){
  var b = null;
  try{ b = document.getElementById("attackModeBtn"); }catch(e){ b = null; }
  if(!b) return;
  if(b.classList && b.classList.toggle) b.classList.toggle("armed", __attackModeArmed);
  b.textContent = __attackModeArmed ? "ATK ●" : "ATK";
}
(function(){
  var atkBtn = null;
  try{ atkBtn = document.getElementById("attackModeBtn"); }catch(e){ atkBtn = null; }
  if(atkBtn) atkBtn.addEventListener("click", function(){
    __attackModeArmed = !__attackModeArmed;
    updateAttackModeBtn();
  });
})();
document.getElementById("drinkBtn").addEventListener("click", function(){ dispatchAction("drink"); });
document.getElementById("muteBtn").addEventListener("click", toggleMute);

/* MC-136 — gamepad navigation of the Phase 7 menu screens.
 * The overlay buttons are real <button> elements; the pad moves DOM
 * focus between them (Up/Down, wrapping), A activates the focused
 * button, B closes the screen (Resume on pause, Cancel on the quit
 * confirmation). The registry below is the single list of navigable
 * buttons per overlay — the same ids buildScreens() wires — so the
 * pad can never focus a button that does nothing. Single-button
 * screens (tutorial / achievements / stats / credits / inventory)
 * need no movement: A or B both close them. */
var __PAD_MENU_BUTTONS = {
  pauseOverlay: ["resumeBtn", "suspendQuitBtn", "quitMenuBtn"],
  tutorialOverlay: ["tutorialCloseBtn"],
  inventoryOverlay: ["inventoryCloseBtn"],
  achievementsOverlay: ["achievementsCloseBtn"],
  statsOverlay: ["statsCloseBtn"],
  creditsOverlay: ["creditsCloseBtn"]
};
var __PAD_MENU_CLOSE = {
  pauseOverlay: "resumeBtn",
  tutorialOverlay: "tutorialCloseBtn",
  inventoryOverlay: "inventoryCloseBtn",
  achievementsOverlay: "achievementsCloseBtn",
  statsOverlay: "statsCloseBtn",
  creditsOverlay: "creditsCloseBtn"
};
/* The buttons of the currently open Phase 7 screen, or null. The
 * pause menu grows the quit-confirmation buttons while its inline
 * confirm row is visible. Never throws. */
function __padOpenScreenButtons(){
  var id = null;
  try{ if(typeof getOpenScreenId === "function") id = getOpenScreenId(); }catch(e){}
  if(!id || !__PAD_MENU_BUTTONS[id]) return null;
  var list = __PAD_MENU_BUTTONS[id].slice();
  if(id === "pauseOverlay"){
    try{
      var row = document.getElementById("quitConfirmRow");
      if(row && row.classList && typeof row.classList.contains === "function" &&
         !row.classList.contains("hidden"))
        list.push("quitConfirmYes", "quitConfirmNo");
    }catch(e){}
  }
  return { id: id, buttons: list };
}
function __padMenuMove(dy){
  var m = __padOpenScreenButtons();
  if(!m || !m.buttons.length) return false;
  var cur = -1;
  try{
    var ae = document.activeElement;
    if(ae && ae.id){
      for(var i = 0; i < m.buttons.length; i++) if(m.buttons[i] === ae.id){ cur = i; break; }
    }
  }catch(e){}
  var next = (cur + (dy >= 0 ? 1 : -1) + m.buttons.length) % m.buttons.length;
  var el = null;
  try{ el = document.getElementById(m.buttons[next]); }catch(e){}
  if(el && typeof focusEl === "function") focusEl(el);
  return true;
}
/* A on a menu: activate the focused button; when focus sits nowhere
 * navigable, focus the screen's first button instead (never a dead
 * press — the next A then activates it). */
function __padMenuActivate(){
  try{
    var ae = document.activeElement;
    if(ae && ae.tagName === "BUTTON" && typeof ae.click === "function"){ ae.click(); return true; }
  }catch(e){}
  var m = __padOpenScreenButtons();
  if(!m || !m.buttons.length) return false;
  var el = null;
  try{ el = document.getElementById(m.buttons[0]); }catch(e){}
  if(el && typeof focusEl === "function") focusEl(el);
  return true;
}
/* B on a menu: close the screen (Resume on pause). While the pause
 * quit-confirmation row is visible, B cancels it instead — the run
 * is never quit by a cancel button. */
function __padMenuClose(){
  var m = __padOpenScreenButtons();
  if(!m) return false;
  if(m.id === "pauseOverlay"){
    try{
      var row = document.getElementById("quitConfirmRow");
      if(row && row.classList && typeof row.classList.contains === "function" &&
         !row.classList.contains("hidden")){
        var no = null;
        try{ no = document.getElementById("quitConfirmNo"); }catch(e){}
        if(no && typeof no.click === "function"){ no.click(); return true; }
      }
    }catch(e){}
  }
  var el = null;
  try{ el = document.getElementById(__PAD_MENU_CLOSE[m.id]); }catch(e){}
  if(el && typeof el.click === "function"){ el.click(); return true; }
  return false;
}
/* MC-136: on the start screen, a focused volume / accessibility
 * slider is adjusted by D-pad left/right instead of cycling the
 * class — the pad's only way to reach the settings. Steps by the
 * slider's own step, clamps to min/max, and fires the "input" event
 * the settings listeners read, so the change applies and persists
 * exactly like dragging. Returns false when no range input is
 * focused. Never throws. */
function __padAdjustFocusedSlider(dx){
  try{
    var ae = document.activeElement;
    if(!ae || ae.tagName !== "INPUT" || ae.type !== "range") return false;
    var step = parseFloat(ae.step);
    if(!(step > 0)) step = 1;
    var min = parseFloat(ae.min); if(isNaN(min)) min = 0;
    var max = parseFloat(ae.max); if(isNaN(max)) max = 100;
    var v = parseFloat(ae.value); if(isNaN(v)) v = min;
    v = Math.max(min, Math.min(max, v + dx * step));
    ae.value = String(v);
    if(typeof ae.setAttribute === "function") ae.setAttribute("aria-valuetext", v + "%");
    if(typeof ae.dispatchEvent === "function"){
      try{
        var Ctor = (typeof window !== "undefined" && window.Event) ? window.Event : null;
        if(Ctor) ae.dispatchEvent(new Ctor("input", { bubbles: true }));
      }catch(e){}
    }
    return true;
  }catch(e){ return false; }
}

/* ================= Gamepad ================= */
// Standard-mapping pad, polled once per animation frame from draw().
// D-pad (12/13/14/15) or left stick moves — the same dispatchAction()
// path as the arrow keys. A (0) / Start (9) starts or restarts — the same
// dispatchAction("start") path as Enter. X (2) / B (1) drinks a potion —
// the same dispatchAction("drink") path as Q. Y (3) held with a direction
// attacks instead of moving (MC-078: the explicit attack input, the
// gamepad equivalent of Shift+direction). Buttons are edge-triggered
// (one action per press); a held direction repeats every ~170 ms so a
// held stick walks steadily. At most one action is dispatched per poll,
// so a simultaneous button press + held direction can never spend two
// turns in a single frame.
// A missing or broken gamepad API must never break the game: every access
// is guarded and the whole poll is try/catch-wrapped.
//
// MC-136: the pad is context-routed, in priority order — a relic offer
// first (it is modal: nothing else may run until it resolves), then the
// merchant, then any Phase 7 screen, then the start screen, then play:
//   offer    D-pad left/right moves the relic cursor (Keep <-> carried),
//            A confirms the cursor, B / Start rejects (keeps the build)
//   merchant D-pad left/right moves the buy cursor, A buys, X re-rolls,
//            B / Start leaves
//   screens  D-pad up/down moves focus between the screen's buttons,
//            A activates the focused button, B closes the screen
//            (Resume on pause, Cancel on the quit confirmation)
//   start    D-pad left/right cycles the class (or adjusts a focused
//            volume / accessibility slider), up/down cycles difficulty,
//            Y cycles the starting boon, A / Start enters the crypt
//   playing  Start pauses, Back (8) opens the inventory, X / B drinks;
//            movement, Y+direction attack and the ~170 ms held repeat
//            are unchanged from before
// The direction (D-pad or stick) is computed once per poll with the
// same ~170 ms held repeat in every context, so a held direction
// walks a cursor steadily and never steps the hero the moment an
// overlay closes under a still-held stick.
var __padPrev = { buttons: [] };
var __padLastMove = 0, __padLastDir = "";
function pollGamepad(now){
  try{
    if(!navigator.getGamepads) return;
    var pads = navigator.getGamepads();
    var gp = null;
    for(var i=0;i<pads.length;i++){ if(pads[i] && pads[i].connected){ gp = pads[i]; break; } }
    if(!gp){ __padPrev = { buttons: [] }; __padLastDir = ""; return; }
    var b = gp.buttons || [];
    function pressed(idx){ return !!(b[idx] && b[idx].pressed); }
    function edge(idx){ return pressed(idx) && !__padPrev.buttons[idx]; }
    function savePrev(){ __padPrev = { buttons: b.map(function(x){ return !!x.pressed; }) }; }
    // Shared direction: D-pad first, else the left stick past its
    // 0.5 deadzone. dirFresh is the edge-or-repeat gate — true on a
    // fresh direction and on each ~170 ms held repeat, false between.
    var dx = 0, dy = 0;
    if(pressed(14)) dx = -1; else if(pressed(15)) dx = 1;
    else if(pressed(12)) dy = -1; else if(pressed(13)) dy = 1;
    else {
      var ax = (gp.axes && gp.axes[0]) || 0, ay = (gp.axes && gp.axes[1]) || 0;
      if(Math.abs(ax) > 0.5 || Math.abs(ay) > 0.5){
        if(Math.abs(ax) > Math.abs(ay)) dx = ax > 0 ? 1 : -1; else dy = ay > 0 ? 1 : -1;
      }
    }
    var dirKey = dx + "," + dy;
    var dirFresh = false;
    if(dx || dy){
      var t = (typeof now === "number") ? now : 0;
      if(dirKey !== __padLastDir || t - __padLastMove >= 170){
        dirFresh = true; __padLastDir = dirKey; __padLastMove = t;
      }
    } else { __padLastDir = ""; }
    // 1. Relic offer — modal: a controller-only player must be able
    // to CHOOSE which relic to replace, not only reject. A confirms
    // the cursor (Keep by default, so A alone still keeps the build);
    // B / Start rejects outright.
    if(typeof player !== "undefined" && player && player.pendingRelicOffer){
      if(dirFresh && dx !== 0 && typeof moveRelicOfferSelection === "function")
        moveRelicOfferSelection(dx);
      if(edge(0) && typeof confirmRelicOfferSelection === "function")
        confirmRelicOfferSelection();
      else if(edge(1) || edge(9))
        dispatchAction("relicOffer", { action:"reject" });
      savePrev();
      return;
    }
    // 2. Merchant — the cursor buys, X re-rolls, B / Start leaves.
    if(typeof merchantOpen !== "undefined" && merchantOpen){
      if(dirFresh && dx !== 0 && typeof moveMerchantSelection === "function")
        moveMerchantSelection(dx);
      if(edge(0) && typeof getMerchantSelection === "function")
        dispatchAction("buy", { slot: getMerchantSelection() });
      else if(edge(1) || edge(9)){
        if(typeof closeMerchant === "function") closeMerchant();
      }
      else if(edge(2)){
        if(typeof rerollMerchantStock === "function") rerollMerchantStock();
      }
      savePrev();
      return;
    }
    // 3. Phase 7 screen — focus-cycling menu navigation.
    if(typeof isAnyScreenOpen === "function" && isAnyScreenOpen()){
      if(dirFresh && dy !== 0) __padMenuMove(dy);
      if(edge(0)) __padMenuActivate();
      else if(edge(1)) __padMenuClose();
      savePrev();
      return;
    }
    // 4. Start screen — class / difficulty / boon selection, plus
    // slider adjustment when a settings slider has focus.
    if(gameState === "start"){
      if(dirFresh){
        if(dx !== 0){
          if(!__padAdjustFocusedSlider(dx) && typeof cycleClass === "function")
            cycleClass(dx);
        } else if(dy !== 0){
          dispatchAction("difficulty");
        }
      }
      if(edge(3)) dispatchAction("cycle-boon");
      if(edge(0) || edge(9)) dispatchAction("start");
      savePrev();
      return;
    }
    // 5. Playing (and the end screens, where only "start" applies):
    // Start pauses, Back opens the inventory, X / B drinks — all
    // through dispatchAction(), which enforces menu gating, the focus
    // gate and edge-triggering. At most ONE action per poll: a button
    // press plus a held direction in the same frame spends one turn,
    // never two.
    var acted = false;
    if(edge(9)){
      // MC-136: Start is the pause button mid-run (the standard
      // mapping); on the end screens it still restarts, as before.
      // A (0) is NOT a pause button: while playing it does nothing,
      // exactly as before — it only confirms / starts.
      acted = (gameState === "playing") ? dispatchAction("pause") : dispatchAction("start");
    }
    else if(edge(0)){ acted = dispatchAction("start"); }
    else if(edge(8)){ acted = dispatchAction("inventory"); }
    else if(edge(2) || edge(1)){ acted = dispatchAction("drink"); }
    // Movement
    if(gameState === "playing" && !acted){
      if(dx || dy){
        if(dirFresh){
          // MC-078: holding Y (button 3) turns the direction into the
          // explicit ATTACK input (Ranger / reach 2-tile shot);
          // direction alone is a move and never attacks at range.
          if(pressed(3)) dispatchAction("attack", { dx: dx, dy: dy });
          else dispatchAction("move", { dx: dx, dy: dy });
        }
      }
    }
    savePrev();
  }catch(e){ /* a broken gamepad must never break the game */ }
}
window.addEventListener("gamepadconnected", function(ev){
  try{ logMsg("Gamepad connected — D-pad / stick moves, A starts, X drinks a potion, Y + direction attacks at range. Start pauses, Back opens the inventory; on a relic offer D-pad chooses the relic and A confirms, B keeps your build; at the merchant D-pad chooses the ware, A buys, X re-rolls, B leaves."); }catch(e){}
});

/* Phase 6 WS-3: start the menu motif after the first gesture on the
   start screen (autoplay policy forbids starting it on page load).
   Guarded: audio is cosmetic and must never break input handling. */
function maybeStartMenuMusic(){
  if(gameState !== "start") return;
  try{ if(typeof startMenuMusic === "function") startMenuMusic(); }catch(e){}
}

function startGame(){
  audio();
  // Phase 7 WS-3 (D-7.6): leaving the start/end overlay releases its
  // focus trap (focus returns to the invoking element); the canvas
  // takes focus below, so gameplay keys keep working.
  try{ if(typeof releaseFocus === "function") releaseFocus(); }catch(e){}
  document.getElementById("startScreen").classList.add("hidden");
  document.getElementById("endScreen").classList.add("hidden");
  // Phase 4 WS-2: a seed typed on the start screen starts a seeded run
  // through the resetRun seam; consumePendingSeed() clears it, so a
  // later restart is random again. No typed seed -> undefined -> random.
  var seed = (typeof consumePendingSeed === "function") ? consumePendingSeed() : undefined;
  resetRun(selectedClassId, seed); // Phase 3 WS-2: the run uses the picked class (default Knight)
  // Phase 6 WS-3: the run's soundscape starts with the run — menu
  // music stops, ambience starts on the floor-1 biome. Guarded: audio
  // is cosmetic and must never break starting a run.
  try{ if(typeof stopMusic === "function") stopMusic(); }catch(e){}
  try{
    if(typeof startAmbience === "function"){
      var _biomeId = "mossy-crypt";
      if(typeof getBiomeForFloor === "function" && typeof floorNum === "number") _biomeId = getBiomeForFloor(floorNum).id;
      startAmbience(_biomeId);
    }
  }catch(e){}
  focusEl(document.getElementById("game"));
}
document.getElementById("startBtn").addEventListener("click", function(){ dispatchAction("start"); });
document.getElementById("againBtn").addEventListener("click", function(){ dispatchAction("start"); });
