/* src/presentation/interface.js
 *
 * Globals defined: focusEl, showEnd, loseGame, winGame, updateHUD, logMsg,
 *   updateDifficultyDisplay, updateClassDisplay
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
  // WS-6: run summary (needs the §0c markup: #sumTurns, #runSummaryLine, #newAchievementsLine).
  var rs = (typeof runSummary === "function") ? runSummary() : null;
  var turnsEl = document.getElementById("sumTurns");
  if(turnsEl && rs) turnsEl.textContent = rs.turns;
  var rsLine = document.getElementById("runSummaryLine");
  if(rsLine && rs){
    rsLine.textContent = "Seed " + rs.seed + " · " + rs.classId + " · " + rs.difficultyId
      + " · Floor " + rs.floorsReached + " · " + rs.kills + " kills · " + rs.goldEarned
      + " gold earned · " + rs.potionsDrunk + " potions · " + rs.relicsFound
      + " relics · " + rs.bossesSlain + " bosses · " + rs.turns + " turns";
  }
  var naLine = document.getElementById("newAchievementsLine");
  if(naLine){
    var newly = (typeof lastNewAchievements !== "undefined" && lastNewAchievements) ? lastNewAchievements : [];
    if(newly.length && typeof ACHIEVEMENTS !== "undefined"){
      var names = newly.map(function(id){
        for(var i=0;i<ACHIEVEMENTS.length;i++) if(ACHIEVEMENTS[i].id === id) return ACHIEVEMENTS[i].name;
        return id;
      });
      naLine.textContent = "🏆 Unlocked: " + names.join(", ");
    } else {
      naLine.textContent = "";
    }
  }
  document.getElementById("endScreen").classList.remove("hidden");
  focusEl(document.getElementById("againBtn"));
  updateHUD();
}
function loseGame(){
  // WS-6: record the run in meta FIRST (totals now include this death),
  // then fire the death event, then render the end screen.
  if(typeof endRun === "function") endRun(false);
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("death");
  sfx.death(); logMsg("You have fallen in the crypt…"); showEnd(false, "☠️ You Died", "The Bone King's crypt claims another knight.");
}
function winGame(){
  // WS-6: record the run in meta FIRST (totals now include this win, so
  // lifetime achievements such as repeat-offender / class wins see it),
  // then fire win + classWin, then render the end screen.
  if(typeof endRun === "function") endRun(true);
  if(typeof fireAchievementEvent === "function"){ fireAchievementEvent("win"); fireAchievementEvent("classWin"); }
  sfx.win(); logMsg("👑 The Crypt Sovereign crumbles to dust. You win!"); showEnd(true, "👑 Victory!", "The Crypt Sovereign is defeated and the crypt's gold is yours.");
}

/* ================= HUD & log ================= */
function updateDifficultyDisplay(announce){
  var d = getDifficulty(difficultyId);
  var el = document.getElementById("diffName");
  if(el) el.textContent = d.name;
  if(announce) logMsg("Difficulty: " + d.name + " — " + d.desc);
}

function updateHUD(){
  document.getElementById("hpnum").textContent = player.hp + "/" + player.maxhp;
  document.getElementById("hpfill").style.width = Math.max(0, (player.hp/player.maxhp)*100) + "%";
  document.getElementById("floorNum").textContent = floorNum;
  document.getElementById("goldNum").textContent = gold;
  document.getElementById("killNum").textContent = kills;
  document.getElementById("weapName").textContent = WEAPONS[player.weaponIdx].name;
  document.getElementById("atkNum").textContent = getPlayerAtk();
  document.getElementById("potNum").textContent = player.potions;
  // WS-5: consumable counts (guarded: the HUD spans are added with the
  // merchant overlay in app/index.html §8; pre-integration this is a no-op).
  if(player.consumables){
    var cb = document.getElementById("consBomb"); if(cb) cb.textContent = player.consumables.bomb | 0;
    var cd = document.getElementById("consBandage"); if(cd) cd.textContent = player.consumables.bandage | 0;
    var cs = document.getElementById("consSmoke"); if(cs) cs.textContent = player.consumables.smoke | 0;
  }
}

/* Phase 3 WS-2: start-screen class list. Rebuilds the #classSelect rows
   (added to app/index.html, §8) and marks the selected class with a star;
   called at boot and on every 1-4 selection (selectClass calls it).
   Safe no-op if the element is absent (e.g. before the HTML patch lands). */
function updateClassDisplay(){
  var el = document.getElementById("classSelect");
  if(!el) return;
  el.innerHTML = CLASSES.map(function(c){
    var sel = (c.id === selectedClassId) ? " ★" : "";
    return "<div>" + c.key + " — <b>" + c.name + "</b>: " + c.desc + sel + "</div>";
  }).join("");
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
