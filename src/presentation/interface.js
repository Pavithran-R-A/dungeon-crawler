/* src/presentation/interface.js
 *
 * Globals defined: focusEl, showEnd, loseGame, winGame, updateHUD, logMsg,
 *   announce, updateDifficultyDisplay, updateClassDisplay, buildAudioSettings,
 *   syncAudioSettingsUI, bossTelegraphText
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
// Phase 7 WS-3 (D-7.6): focus is moved AND trapped — trapFocus() in
// src/presentation/focus.js cycles Tab inside the topmost overlay;
// startGame()/startDailyRun() release the trap on game start.
// Escape is intentionally a no-op everywhere: it never closes an overlay,
// restarts, or spends a turn (see the keydown handler).
function focusEl(el){ if(el && typeof el.focus === "function"){ try{ el.focus(); }catch(e){} } }
function showEnd(win, title, sub){
  gameState = win ? "won" : "dead";
  // MC-120: the run is over, so a pending relic offer (and any step it
  // interrupted) ends with it — clear both and hide the overlay, so no
  // stale offer survives on the end screen or into the next run. The
  // build summary below reads the carried relics, which are untouched.
  try{
    if(typeof player !== "undefined" && player){
      player.pendingRelicOffer = null;
      player.deferredTileEntry = null;
    }
  }catch(e){}
  try{ if(typeof renderRelicOfferOverlay === "function") renderRelicOfferOverlay(); }catch(e){}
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
      naLine.textContent = "Unlocked: " + names.join(", ");
      // Phase 7 WS-4: achievement unlocks are announced (polite) —
      // fireAchievementEvent lives in serialization.js, so the
      // announcement happens here where the unlocks are rendered.
      announce("Achievement unlocked: " + names.join(", "));
    } else {
      naLine.textContent = "";
    }
  }
  // Phase 4 WS-2: build summary (needs the §6 markup: #buildSummaryLine).
  // What this run was — class, weapon, relics carried, difficulty, seed —
  // from runSummary() + live player state only. Names resolve through
  // getClass / getRelic / getDifficulty when present, else fall back to
  // the raw ids, so the line can never throw or lie about the build.
  var bsLine = document.getElementById("buildSummaryLine");
  if(bsLine && rs){
    var wName = "";
    if(typeof WEAPONS !== "undefined" && player && WEAPONS[player.weaponIdx]) wName = WEAPONS[player.weaponIdx].name;
    var rNames = [];
    if(player && Array.isArray(player.relics)){
      for(var ri = 0; ri < player.relics.length; ri++){
        var r = (typeof getRelic === "function") ? getRelic(player.relics[ri]) : null;
        rNames.push(r ? r.name : player.relics[ri]);
      }
    }
    var cName = rs.classId;
    if(typeof getClass === "function"){ var cc = getClass(rs.classId); if(cc) cName = cc.name; }
    var dName = rs.difficultyId;
    if(typeof getDifficulty === "function"){ var dd = getDifficulty(rs.difficultyId); if(dd) dName = dd.name; }
    bsLine.textContent = "Build: " + cName + " · " + wName
      + (rNames.length ? " · Relics: " + rNames.join(", ") : " · No relics")
      + " · " + dName + " · Seed " + rs.seed;
  }
  // Phase 4 WS-1: death recap + competence line + personal bests.
  // Every line is guarded: pre-integration (no markup yet) each
  // getElementById returns a stub/no-op, and a missing recap module
  // never breaks the end screen. The recap line shows only on death;
  // the competence and personal-bests lines show on death and on win.
  var recapLine = document.getElementById("deathRecapLine");
  if(recapLine){
    if(!win && typeof buildDeathRecap === "function" && typeof deathRecapText === "function"){
      recapLine.textContent = deathRecapText(buildDeathRecap());
    } else {
      recapLine.textContent = "";
    }
  }
  var compLine = document.getElementById("competenceLine");
  if(compLine && typeof buildCompetenceLine === "function"){
    compLine.textContent = buildCompetenceLine();
  }
  var pbLine = document.getElementById("personalBestsLine");
  if(pbLine && typeof personalBestsLine === "function"){
    pbLine.textContent = personalBestsLine();
  }
  document.getElementById("endScreen").classList.remove("hidden");
  // Phase 7 WS-4: death / win is announced (assertive) — the event
  // the log line alone cannot push with priority.
  announce(title + ((/[.!?]$/.test(title)) ? " " : ". ") + sub, "assertive");
  focusEl(document.getElementById("againBtn"));
  // Phase 7 WS-3 (D-7.6): trap Tab inside the end overlay; startGame()
  // releases the trap (restoring focus to the invoker) on game start.
  try{ if(typeof trapFocus === "function") trapFocus(document.getElementById("endScreen")); }catch(e){}
  updateHUD();
}
function loseGame(){
  // MC-108/MC-109: a terminal state is terminal. A run that already
  // ended (dead or won) cannot die again — a second loseGame() from a
  // chained death effect must not re-render the end screen or
  // re-finalize the run (endRun() is itself exactly-once, but the
  // screen, sounds and achievement events must not replay either).
  if(gameState === "dead" || gameState === "won") return;
  // WS-6: record the run in meta FIRST (totals now include this death),
  // then fire the death event, then render the end screen.
  if(typeof endRun === "function") endRun(false);
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("death");
  sfx.death(); logMsg("You have fallen in the crypt…"); showEnd(false, "You Died", "The Bone King's crypt claims another knight.");
  // Phase 6 WS-3: death sequence, then silence the boss/menu theme.
  // (The one-shot notes are already scheduled, so the stop after them
  // cannot cancel the sequence.) Guarded: audio is cosmetic only.
  // NOTE: WS-4 also edits interface.js (settings UI functions) — this
  // hook stays in loseGame/winGame only.
  try{ if(typeof playDeathSequence === "function") playDeathSequence(); }catch(e){}
  try{ if(typeof stopMusic === "function") stopMusic(); }catch(e){}
  // WS-5 integration: the crypt goes quiet on the end screen too
  // (design §2 — ambience persists across floors within a run only).
  try{ if(typeof stopAmbience === "function") stopAmbience(); }catch(e){}
}
function winGame(){
  // MC-108/MC-109: a terminal state is terminal (see loseGame above).
  // A stray winGame() after the run already ended — e.g. a boss kill
  // resolving after a lethal blast — must not flip a recorded loss
  // into a win or replay the victory screen.
  if(gameState === "dead" || gameState === "won") return;
  // WS-6: record the run in meta FIRST (totals now include this win, so
  // lifetime achievements such as repeat-offender / class wins see it),
  // then fire win + classWin, then render the end screen.
  if(typeof endRun === "function") endRun(true);
  if(typeof fireAchievementEvent === "function"){ fireAchievementEvent("win"); fireAchievementEvent("classWin"); }
  sfx.win(); logMsg("The Crypt Sovereign crumbles to dust. You win!"); showEnd(true, "Victory!", "The Crypt Sovereign is defeated and the crypt's gold is yours.");
  // Phase 6 WS-3: victory music, then silence the boss theme.
  // Guarded: audio is cosmetic only.
  try{ if(typeof playVictoryMusic === "function") playVictoryMusic(); }catch(e){}
  try{ if(typeof stopMusic === "function") stopMusic(); }catch(e){}
  // WS-5 integration: the crypt goes quiet on the end screen too
  // (design §2 — ambience persists across floors within a run only).
  try{ if(typeof stopAmbience === "function") stopAmbience(); }catch(e){}
}

/* ================= HUD & log ================= */
function updateDifficultyDisplay(announce){
  // MC-047/048: show the RUN's difficulty while a run is in progress,
  // the start-screen selection otherwise (effectiveDifficultyId).
  var d = getDifficulty((typeof effectiveDifficultyId === "function") ? effectiveDifficultyId() : difficultyId);
  var el = document.getElementById("diffName");
  if(el) el.textContent = d.name;
  if(announce) logMsg("Difficulty: " + d.name + " — " + d.desc);
}

function updateHUD(){
  // MC-047/048: the HUD difficulty label follows the run in progress
  // (updateDifficultyDisplay reads the effective difficulty); without
  // this a resumed run would keep showing the start-screen selection.
  try{ if(typeof updateDifficultyDisplay === "function") updateDifficultyDisplay(false); }catch(e){}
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
  // WS-4 (Phase 4): HUD objective line — the current floor goal, always
  // truthful (pacing.js objectiveText(): boss floor → "Slay the <boss
  // name> to descend", otherwise "Find the stairs down — floor N of
  // 25"). Guarded: the #objectiveLine element lands with the
  // app/index.html patch (§5); pre-integration this is a no-op.
  var objEl = document.getElementById("objectiveLine");
  if(objEl && typeof objectiveText === "function") objEl.textContent = objectiveText();
  // MC9 Step 1 (telegraph fix, option (c)): boss special countdown —
  // the turn counter the end screens already show (sumTurns /
  // runSummaryLine) surfaced during play, so every boss's cycle is
  // visible before the telegraph and the Matriarch KITE rhythm is
  // discoverable. Guarded: the #bossTelegraphStat / #bossTelegraphLine
  // markup lands with the app/index.html patch; pre-integration this
  // is a no-op, and bossTelegraphText() never throws.
  var btStat = document.getElementById("bossTelegraphStat");
  var btEl = document.getElementById("bossTelegraphLine");
  if(btStat && btEl && typeof bossTelegraphText === "function"){
    var bt = bossTelegraphText();
    btEl.textContent = bt.text;
    if(btStat.style) btStat.style.display = bt.text ? "" : "none";
    if(btEl.style) btEl.style.color = bt.live ? "#e05d44" : "";
  }
  // Phase 7 WS-4: boss-floor entry is announced (assertive) once per
  // entry, using the objective line's own boss wording.
  if(typeof floorNum === "number" && floorNum !== _a11yLastFloor){
    _a11yLastFloor = floorNum;
    if(typeof isBossFloor === "function" && isBossFloor(floorNum)
       && typeof objectiveText === "function"){
      announce("Boss floor. " + objectiveText() + ".", "assertive");
    }
  }
}

/* MC9 Step 1 (telegraph fix, option (c)): boss special countdown text.
 * Returns { text, live }: "" when no alerted boss is on the floor
 * (non-boss floors, boss slain, boss not yet alerted); otherwise the
 * turns until the boss's next special cycle, counted from the same
 * turnCount the end screens show (sumTurns / runSummaryLine), or the
 * live warning while a telegraph is set. endTurn() runs turnCount++
 * then enemyTurn() then updateHUD(), so at HUD time turnCount is the
 * count after the latest enemy turn and the next cycle turn is
 * cycle - (turnCount % cycle) hero actions away (cycle, when the
 * remainder is 0 — the cycle turn just passed without telegraphing,
 * i.e. the hero was out of range). The Bone King has no specialCycle /
 * specialName fields (built by makeEnemy("king")), so it defaults to
 * cycle 4 / "BONE SHATTER". Never throws; the HUD must keep working
 * when the boss state is absent (headless harnesses, pre-integration). */
function bossTelegraphText(){
  try{
    if(typeof enemies === "undefined" || !enemies) return { text:"", live:false };
    if(typeof turnCount !== "number") return { text:"", live:false };
    var boss = null;
    for(var i=0;i<enemies.length;i++){
      if(enemies[i] && enemies[i].boss){ boss = enemies[i]; break; }
    }
    if(!boss || !boss.alerted) return { text:"", live:false };
    var cycle = (typeof boss.specialCycle === "number" && boss.specialCycle > 0) ? boss.specialCycle : 4;
    var sName = boss.specialName || "BONE SHATTER";
    if(boss.telegraph) return { text:"! " + sName + " is coming — step away!", live:true };
    var rem = turnCount % cycle;
    var n = (rem === 0) ? cycle : cycle - rem;
    return { text:sName + " in " + n + (n === 1 ? " turn" : " turns"), live:false };
  }catch(e){ return { text:"", live:false }; }
}

/* W-SEC-PERF (§19): escape text interpolated into innerHTML. Both
   innerHTML sites in this module build markup from strings; the values
   are static game data today, but escaping at the seam means a future
   dynamic value (or a hostile string reaching a log line from a loaded
   save) can never break out into markup. Escapes & first, so an input
   like "&lt;script&gt;" renders as text, not a tag. */
function _escapeHtml(s){
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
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
    return "<div>" + _escapeHtml(c.key) + " — <b>" + _escapeHtml(c.name) + "</b>: " + _escapeHtml(c.desc) + sel + "</div>";
  }).join("");
}
/* Phase 7 WS-4: accessible status announcements (D-7.7).
 * announce(msg, priority) writes msg into a visually-hidden aria-live
 * region in app/index.html: #srAnnouncer (polite, the default) or
 * #srAnnouncerAssertive (assertive). It is for events the #log does
 * not cover or that need assertive priority — death, win, achievement
 * unlocks, boss-floor entry — NOT a second copy of every log line
 * (the #log itself is already aria-live=polite). Returns true when
 * the message was written, false when the message is unusable or the
 * region is absent. Never throws. */
function announce(msg, priority){
  try{
    if(typeof msg !== "string" || !msg) return false;
    var id = (priority === "assertive") ? "srAnnouncerAssertive" : "srAnnouncer";
    var el = document.getElementById(id);
    if(!el) return false;
    el.textContent = msg;
    return true;
  }catch(e){ return false; }
}
/* Phase 7 WS-4: floor last seen by updateHUD, so a boss-floor entry
 * is announced exactly once (updateHUD runs every turn). Initialised
 * to the floor live at module load. */
var _a11yLastFloor = (typeof floorNum === "number") ? floorNum : 1;

function logMsg(msg){
  messages.unshift(msg);
  if(messages.length > 4) messages.pop();
  var logEl = document.getElementById("log");
  logEl.innerHTML = messages.map(function(m){
    return "<div>" + _escapeHtml(m) + "</div>";
  }).join("");
  logEl.scrollTop = 0; // newest message sits at the top — keep it in view
}

function updateDailyDisplay(){
  var el = document.getElementById("dailyInfo");
  if(!el) return;
  var seed = (typeof dailySeedForDate === "function") ? dailySeedForDate(new Date()) : null;
  var best = (typeof getDailyBest === "function") ? getDailyBest() : null;
  var text = "";
  // MC-076: the daily is one fixed challenge (Knight / Wanderer /
  // no starting boon) — stated here so the player knows the terms
  // before pressing Y. The class/difficulty/boon names are the
  // fixed-config values, not the player's current selections.
  // MC-101: the daily is one dungeon per layout, not one dungeon for
  // every player — the shown best is named with its layout category.
  if(seed !== null) text = "Daily run — Knight, Wanderer, no starting boon — seed " + seed + ". The same dungeon for every player on this layout today.";
  if(best){
    text += " Today's best" + (best.layout ? " (" + best.layout + " layout)" : "") + ": Floor " + best.floorsReached + " · " + best.kills + " kills"
      + (best.won ? " · Won!" : "") + ".";
  } else if(seed !== null){
    text += " No daily run recorded yet today.";
  }
  el.textContent = text;
}

/* ================= Phase 6 WS-4: audio settings UI =================
 * buildAudioSettings() wires the four volume sliders in #audioSettings
 * (app/index.html); syncAudioSettingsUI() reflects the stored settings
 * in the sliders. Both are guarded no-ops when the markup (or the
 * persistence helpers) is absent, as with every other Phase 3–5 UI
 * addition. Sliders apply live on `input` (engine volume setters +
 * setAudioSettings) and persist again on `change`. The mute button
 * keeps the setMuted() behaviour from audio.js — it is NOT rewired;
 * a second click listener only re-syncs the sliders and persists the
 * new mute state, so the settings UI and the mute button never drift
 * apart. No innerHTML anywhere in this block. Never throws. */
var _AUDIO_SLIDERS = [
  { id:"volMaster", outId:"volMasterOut", key:"master", setter:"setMasterVolume" },
  { id:"volMusic", outId:"volMusicOut", key:"music", setter:"setMusicVolume" },
  { id:"volAmbience", outId:"volAmbienceOut", key:"ambience", setter:"setAmbienceVolume" },
  { id:"volSfx", outId:"volSfxOut", key:"sfx", setter:"setSfxVolume" }
];
var _audioSettingsBuilt = false;

function _audioStored(){
  try{
    if(typeof getAudioSettings === "function") return getAudioSettings();
  }catch(e){}
  return null;
}
function _audioIsMuted(){
  try{
    if(typeof isMuted === "function") return !!isMuted();
    if(typeof muted !== "undefined") return !!muted;
    var s = _audioStored();
    if(s) return !!s.muted;
  }catch(e){}
  return false;
}
function _audioShowSlider(def, slider, pct){
  try{
    if(slider){
      slider.value = String(pct);
      if(typeof slider.setAttribute === "function") slider.setAttribute("aria-valuetext", pct + "%");
    }
    var out = document.getElementById(def.outId);
    if(out) out.textContent = pct + "%";
  }catch(e){}
}
function _audioApplySlider(def, slider){
  var pct = 0;
  try{
    pct = parseInt(slider.value, 10);
    if(isNaN(pct)) return;
    pct = Math.max(0, Math.min(100, pct));
    var v = pct / 100;
    // Engine setter (WS-1): guarded — absent pre-integration, no-op.
    // The setters are globals on window in the browser and on the
    // sandbox global in the vm harness, so window[...] reaches both.
    if(typeof window !== "undefined" && window && typeof window[def.setter] === "function"){
      try{ window[def.setter](v); }catch(e){}
    }
    _audioShowSlider(def, slider, pct);
    if(typeof setAudioSettings === "function"){
      var patch = {};
      patch[def.key] = v;
      try{ setAudioSettings(patch); }catch(e){}
    }
    // WS-5 integration: dragging a slider is a user gesture on the
    // start screen, so it may start the menu motif for mouse-only
    // visitors (keydown already does — input.js). Guarded: the motif
    // only ever starts while gameState is "start".
    try{ if(typeof maybeStartMenuMusic === "function") maybeStartMenuMusic(); }catch(e){}
  }catch(e){}
}

function syncAudioSettingsUI(){
  try{
    var stored = _audioStored();
    if(!stored) return;
    for(var i=0;i<_AUDIO_SLIDERS.length;i++){
      var def = _AUDIO_SLIDERS[i];
      var slider = document.getElementById(def.id);
      if(!slider) continue;
      var v = stored[def.key];
      if(typeof v !== "number" || isNaN(v)) continue;
      _audioShowSlider(def, slider, Math.round(Math.max(0, Math.min(1, v)) * 100));
    }
  }catch(e){}
}

function buildAudioSettings(){
  try{
    var block = document.getElementById("audioSettings");
    if(!block) return;
    if(_audioSettingsBuilt){ syncAudioSettingsUI(); return; }
    for(var i=0;i<_AUDIO_SLIDERS.length;i++){
      (function(def){
        var slider = document.getElementById(def.id);
        if(!slider || typeof slider.addEventListener !== "function") return;
        slider.addEventListener("input", function(){ _audioApplySlider(def, slider); });
        slider.addEventListener("change", function(){
          if(typeof setAudioSettings === "function"){
            var pct = parseInt(slider.value, 10);
            if(!isNaN(pct)){
              var patch = {};
              patch[def.key] = Math.max(0, Math.min(100, pct)) / 100;
              try{ setAudioSettings(patch); }catch(e){}
            }
          }
        });
      })(_AUDIO_SLIDERS[i]);
    }
    // Keep the settings UI in sync when the HUD mute button is used:
    // input.js already owns the toggleMute click (registered at script
    // load); this listener is added later, so it runs after the toggle,
    // then persists the new mute state and re-syncs the sliders.
    var mb = document.getElementById("muteBtn");
    if(mb && typeof mb.addEventListener === "function"){
      mb.addEventListener("click", function(){
        if(typeof setAudioSettings === "function"){
          try{ setAudioSettings({ muted:_audioIsMuted() }); }catch(e){}
        }
        syncAudioSettingsUI();
      });
    }
    _audioSettingsBuilt = true;
    syncAudioSettingsUI();
  }catch(e){}
}

/* Phase 6 WS-4: focus behaviour — losing the window (blur) or hiding
 * the tab (visibilitychange -> hidden) suspends audio (ambience and
 * music pause with the AudioContext; SFX simply cannot fire while it
 * is suspended). Regaining focus or visibility resumes it, but NEVER
 * while muted. Every engine call is guarded (the WS-1 suspend/resume
 * functions are absent pre-integration) and the whole block never
 * throws. */
(function(){
  function _suspend(){
    try{ if(typeof suspendAudio === "function") suspendAudio(); }catch(e){}
  }
  function _resumeIfUnmuted(){
    try{ if(!_audioIsMuted() && typeof resumeAudio === "function") resumeAudio(); }catch(e){}
  }
  try{
    if(typeof window !== "undefined" && window && typeof window.addEventListener === "function"){
      window.addEventListener("blur", _suspend);
      window.addEventListener("focus", _resumeIfUnmuted);
    }
    if(typeof document !== "undefined" && document && typeof document.addEventListener === "function"){
      document.addEventListener("visibilitychange", function(){
        var hidden = false;
        try{ hidden = (document.visibilityState === "hidden"); }catch(e){}
        if(hidden) _suspend(); else _resumeIfUnmuted();
      });
    }
  }catch(e){}
})();
