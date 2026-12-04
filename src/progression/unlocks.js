/*
 * src/progression/unlocks.js — WS-5 (Phase 4)
 * Defines: BOONS, BOON_NONE, getBoon, getAchievement, isBoonUnlocked,
 *   getUnlockedBoons, checkUnlocks, getSelectedBoon, setSelectedBoon,
 *   cycleBoon, applyStartingBoon, updateBoonDisplay
 * Uses: ACHIEVEMENTS + achievements (core/achievements.js), loadMeta /
 *   saveMeta (platform/persistence.js), applyRelic / getRelic /
 *   ensureRelicFields (progression/relics.js), logMsg
 *   (presentation/interface.js — guarded), document (for #boonLine)
 *
 * Fair meta-unlocks (Phase 4 design §1 row 8, §5): achievement-gated
 * starting boons. Earned by play only — never purchased, never
 * paywalled, no money involved anywhere in this module. Each boon is a
 * small starting bonus using existing player fields only, gated on a
 * distinct EXISTING achievement, and selectable on the start screen
 * only (key U — see docs/release/PHASE4-PATCHES-ws5.md). Unlock flags
 * live in meta.unlocks and survive load/save round-trips (persistence.js
 * copies raw.unlocks wholesale in _sanitizeMeta; proven in
 * tests/harness/mc-phase4-ws5.cjs §D). The selected boon is session
 * state (like the class / difficulty selection, which are likewise not
 * persisted) and defaults to "none" every boot.
 *
 * checkUnlocks(stats) evaluates each boon's gating achievement two
 * ways, either of which unlocks it (both are truthful: the boon
 * requires the achievement, and either proof shows it was earned):
 *   (a) the achievement's own test passes against the merged stats
 *       passed in (the live path — unlocks the moment a run qualifies,
 *       even before the achievement event itself fires);
 *   (b) the achievement is already in the unlocked set (the
 *       cross-session path — run-scoped tests such as floorsReached
 *       read 1 on a zeroed run at boot, so a boon earned last session
 *       must come from the persisted unlocked set, not from stats).
 * Newly unlocked boons are announced in the log once, when earned.
 *
 * applyStartingBoon(player) applies the currently selected boon to a
 * fresh player object. It is called once per run from resetRun (see the
 * patch spec); a per-player boonApplied guard makes a second call on
 * the same player a safe no-op, so a boon can never double-apply to
 * one run. A locked or unknown selection is never applied.
 *
 * No RNG is consumed anywhere in this module: boon application is
 * fully deterministic, so seeded runs stay reproducible.
 */
"use strict";

var BOON_NONE = "none";

/* The frozen boon table (Phase 4 design §5: >= 3 boons, each gated on
 * a distinct existing achievement, each a small starting bonus).
 * apply(p) mutates only existing player fields. */
var BOONS = [
  { id:"trail-rations", name:"Trail Rations",
    desc:"+1 starting potion.",
    achievementId:"potion-chugger", // drink 5 potions in a single run
    apply:function(p){ p.potions = (p.potions | 0) + 1; } },
  { id:"iron-constitution", name:"Iron Constitution",
    desc:"+4 max HP at the start of a run.",
    achievementId:"delver", // descend to floor 5
    apply:function(p){
      if(typeof ensureRelicFields === "function") ensureRelicFields(p);
      p.bonusMaxHp = (p.bonusMaxHp || 0) + 4;
      p.maxhp = (p.maxhp || 0) + 4;
      p.hp = (p.hp || 0) + 4;
    } },
  { id:"lucky-start", name:"Lucky Start",
    desc:"Begin each run carrying the Lucky Coin relic (+5% crit chance).",
    achievementId:"relic-hunter", // find 3 relics in a single run
    apply:function(p){
      if(typeof applyRelic === "function") applyRelic(p, "lucky-coin");
    } },
  { id:"demolition-kit", name:"Demolition Kit",
    desc:"+1 starting bomb.",
    achievementId:"elite-hunter", // slay an elite enemy
    apply:function(p){
      if(!p.consumables) p.consumables = { bomb:0, bandage:0, smoke:0 };
      p.consumables.bomb = (p.consumables.bomb | 0) + 1;
    } },
  { id:"trailblazers-smoke", name:"Trailblazer's Smoke",
    desc:"+1 starting smoke bomb.",
    achievementId:"master-explorer", // find 10 secret rooms across all runs (lifetime)
    apply:function(p){
      if(!p.consumables) p.consumables = { bomb:0, bandage:0, smoke:0 };
      p.consumables.smoke = (p.consumables.smoke | 0) + 1;
    } }
];

function getBoon(id){
  if(typeof id !== "string") return null;
  for(var i = 0; i < BOONS.length; i++) if(BOONS[i].id === id) return BOONS[i];
  return null;
}

function getAchievement(id){
  if(typeof id !== "string") return null;
  if(typeof ACHIEVEMENTS === "undefined" || !ACHIEVEMENTS) return null;
  for(var i = 0; i < ACHIEVEMENTS.length; i++) if(ACHIEVEMENTS[i].id === id) return ACHIEVEMENTS[i];
  return null;
}

/* In-memory mirror of the unlock flags, used only when persistence.js
 * is absent (partial harness boot). In the full game loadMeta() is
 * always available and is the source of truth. */
var _unlockedBoonsMirror = {};

function _readUnlockFlags(){
  try{
    if(typeof loadMeta === "function"){
      var m = loadMeta();
      if(m && m.unlocks && typeof m.unlocks === "object") return m.unlocks;
    }
  }catch(e){ /* fall through to the mirror */ }
  return _unlockedBoonsMirror;
}

function _setUnlockFlag(id){
  _unlockedBoonsMirror[id] = true;
  try{
    if(typeof loadMeta === "function" && typeof saveMeta === "function"){
      var m = loadMeta();
      if(m && m.unlocks && typeof m.unlocks === "object"){
        m.unlocks[id] = true;
        saveMeta(m);
      }
    }
  }catch(e){ /* the mirror still records the unlock; never throw */ }
}

function isBoonUnlocked(id){
  if(typeof id !== "string" || !getBoon(id)) return false;
  return getUnlockedBoons().indexOf(id) !== -1;
}

/* Unlocked boon ids, in BOONS table order. Unknown keys in
 * meta.unlocks (e.g. from a future workstream or a corrupt write) are
 * ignored — only known boon ids with a true flag count. */
function getUnlockedBoons(){
  var flags = _readUnlockFlags();
  var out = [];
  for(var i = 0; i < BOONS.length; i++)
    if(flags[BOONS[i].id] === true) out.push(BOONS[i].id);
  return out;
}

/* Evaluate every boon's unlock condition against the merged stats
 * object (run + lifetime, as built by mergeStats). Returns the ids of
 * the boons newly unlocked by this call (already-unlocked boons are
 * never re-reported). New unlocks are persisted in meta.unlocks and
 * announced once in the log. Never throws. */
function checkUnlocks(stats){
  var newly = [];
  try{
    if(!stats || typeof stats !== "object") stats = {};
    var flags = _readUnlockFlags();
    for(var i = 0; i < BOONS.length; i++){
      var b = BOONS[i];
      if(flags[b.id] === true) continue;
      var ok = false;
      var ach = getAchievement(b.achievementId);
      if(ach && typeof ach.test === "function"){
        try{ ok = !!ach.test(stats); }catch(e){ ok = false; }
      }
      if(!ok){
        /* Cross-session path: the achievement was earned in an earlier
         * session, so its run-scoped test no longer passes on the
         * (zeroed-run) stats — the persisted unlocked set is the truth. */
        try{
          if(typeof achievements !== "undefined" && achievements &&
             typeof achievements.isUnlocked === "function" &&
             achievements.isUnlocked(b.achievementId)) ok = true;
        }catch(e){}
        if(!ok){
          try{
            var m = (typeof loadMeta === "function") ? loadMeta() : null;
            if(m && m.achievements && m.achievements.indexOf(b.achievementId) !== -1) ok = true;
          }catch(e){}
        }
      }
      if(ok){
        _setUnlockFlag(b.id);
        newly.push(b.id);
        if(typeof logMsg === "function"){
          try{ logMsg("🔓 Starting boon unlocked: " + b.name + " — " + b.desc); }catch(e){}
        }
      }
    }
  }catch(e){ /* unlock evaluation must never break the game loop */ }
  return newly;
}

/* ---- Selection (session state; start screen only) ---- */
var selectedBoonId = BOON_NONE;

function getSelectedBoon(){ return selectedBoonId; }

function setSelectedBoon(id){
  if(id === BOON_NONE){ selectedBoonId = BOON_NONE; updateBoonDisplay(); return true; }
  if(!getBoon(id)) return false;
  if(!isBoonUnlocked(id)) return false; // a locked boon can never be selected
  selectedBoonId = id;
  updateBoonDisplay();
  return true;
}

/* Cycle the selection through "none" + unlocked boons, in table order,
 * wrapping around. With nothing unlocked the selection stays "none".
 * Called by dispatchAction("cycle-boon") — start screen only (see the
 * patch spec). Returns the new selection. */
function cycleBoon(){
  var options = [BOON_NONE].concat(getUnlockedBoons());
  var idx = options.indexOf(selectedBoonId);
  var next = options[(idx + 1) % options.length];
  selectedBoonId = next;
  updateBoonDisplay();
  return next;
}

/* Apply the currently selected boon to a player object (called once
 * per run from resetRun — see the patch spec). Returns
 * {ok:true, boon:<id>} on success, {ok:false, reason} otherwise.
 * Never throws; never consumes RNG. */
function applyStartingBoon(p){
  try{
    if(!p || typeof p !== "object") return { ok:false, reason:"no player" };
    var sel = getSelectedBoon();
    if(!sel || sel === BOON_NONE) return { ok:false, reason:"no boon selected" };
    var boon = getBoon(sel);
    if(!boon) return { ok:false, reason:"unknown boon: " + sel };
    if(!isBoonUnlocked(sel)) return { ok:false, reason:"boon not unlocked: " + sel };
    if(p.boonApplied) return { ok:false, reason:"boon already applied this run" };
    if(typeof boon.apply !== "function") return { ok:false, reason:"boon has no apply" };
    boon.apply(p);
    p.boonApplied = true;
    if(typeof logMsg === "function"){
      try{ logMsg("Starting boon: " + boon.name + " — " + boon.desc); }catch(e){}
    }
    return { ok:true, boon:sel };
  }catch(e){
    return { ok:false, reason:"apply failed: " + e.message };
  }
}

/* ---- Start-screen display ---- */
/* Rebuilds the #boonLine element (added to app/index.html by the patch
 * spec): the selectable options with a star on the selected one, plus
 * the selected boon's effect so the choice is never blind. Safe no-op
 * when the element is absent (pre-integration) or document is missing
 * (partial harness boot). Called at boot and on every selection change. */
function updateBoonDisplay(){
  try{
    if(typeof document === "undefined" || !document ||
       typeof document.getElementById !== "function") return;
    var el = document.getElementById("boonLine");
    if(!el) return;
    var unlocked = getUnlockedBoons();
    if(!unlocked.length){
      el.textContent = "Starting boon: none unlocked yet — earn achievements to unlock boons.";
      return;
    }
    var sel = getSelectedBoon();
    var labels = ["None"];
    for(var i = 0; i < unlocked.length; i++){
      var b = getBoon(unlocked[i]);
      if(b) labels.push(b.name);
    }
    var selName = (sel === BOON_NONE) ? "None" : ((getBoon(sel) || {}).name || "None");
    var line = "Starting boon (press U to cycle): " + labels.map(function(n){
      return n === selName ? n + " ★" : n;
    }).join(" · ");
    var selBoon = getBoon(sel);
    if(selBoon) line += " — " + selBoon.desc;
    el.textContent = line;
  }catch(e){ /* display must never break the game */ }
}
