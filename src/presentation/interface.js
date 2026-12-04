/* src/presentation/interface.js
 *
 * Globals defined: focusEl, showEnd, loseGame, winGame, updateHUD, logMsg
 * Globals used: gameState, floorNum, kills, gold, player, WEAPONS, messages, sfx, updateHUD, logMsg, document
 * Source: app/index.html lines 756-801
 * Extracted verbatim from app/index.html lines 756-801 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

/* ================= Win / lose ================= */
// G14: focus management for overlays. focusEl is guarded: in constrained
// environments (no focus method) it silently does nothing.
// - start screen visible at boot -> focus startBtn
// - end screen shown -> focus againBtn
// - game (re)started -> focus the board canvas (tabindex="-1") so focus
//   never stays on a now-hidden button
// Focus is moved, not trapped: Tab still cycles normally (no focus trap
// in this workstream — full modal trapping is Phase 7 a11y work).
// Escape is intentionally a no-op everywhere: it never closes an overlay,
// restarts, or spends a turn (see the keydown handler).
function focusEl(el){ if(el && typeof el.focus === "function"){ try{ el.focus(); }catch(e){} } }
function showEnd(win, title, sub){
  gameState = win ? "won" : "dead";
  document.getElementById("endTitle").textContent = title;
  document.getElementById("endSub").textContent = sub;
  document.getElementById("sumFloor").textContent = floorNum;
  document.getElementById("sumKills").textContent = kills;
  document.getElementById("sumGold").textContent = gold;
  document.getElementById("endScreen").classList.remove("hidden");
  focusEl(document.getElementById("againBtn"));
  updateHUD();
}
function loseGame(){ sfx.death(); logMsg("You have fallen in the crypt…"); showEnd(false, "☠️ You Died", "The Bone King's crypt claims another knight."); }
function winGame(){ sfx.win(); logMsg("👑 The Bone King crumbles to dust. You win!"); showEnd(true, "👑 Victory!", "The Bone King is defeated and the crypt's gold is yours."); }

/* ================= HUD & log ================= */
function updateHUD(){
  document.getElementById("hpnum").textContent = player.hp + "/" + player.maxhp;
  document.getElementById("hpfill").style.width = Math.max(0, (player.hp/player.maxhp)*100) + "%";
  document.getElementById("floorNum").textContent = floorNum;
  document.getElementById("goldNum").textContent = gold;
  document.getElementById("killNum").textContent = kills;
  document.getElementById("weapName").textContent = WEAPONS[player.weaponIdx].name;
  document.getElementById("atkNum").textContent = WEAPONS[player.weaponIdx].atk;
  document.getElementById("potNum").textContent = player.potions;
}
function logMsg(msg){
  messages.unshift(msg);
  if(messages.length > 4) messages.pop();
  var logEl = document.getElementById("log");
  logEl.innerHTML = messages.map(function(m){
    return "<div>" + m.replace(/</g,"&lt;") + "</div>";
  }).join("");
  logEl.scrollTop = 0; // newest message sits at the top — keep it in view
}
