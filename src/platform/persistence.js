/*
 * src/platform/persistence.js — WS-6 (Phase 3)
 * Defines: META_KEY, SUSPEND_KEY, defaultMeta, newTotals, loadMeta,
 *   saveMeta, recordRun, unlockAchievement, syncAchievements, resetMeta,
 *   storageGet, storageSet, storageRemove
 * Uses: (none — JSON / localStorage only)
 *
 * localStorage-backed meta (key mossy-crypt-meta-v1): settings, unlocks,
 * achievements, run statistics. Never crashes when localStorage is
 * absent (vm harness, private mode, storage disabled): every access
 * goes through a guarded storage layer that falls back to an in-memory
 * store. Corrupted JSON parses to defaults (and logs a warning) instead
 * of throwing. Unknown meta versions also fall back to defaults.
 *
 * Meta shape (version 1):
 *   { version:1,
 *     settings:{ sound:true, difficultyId:"wanderer", classId:"knight" },
 *     unlocks:{},                 // future unlock flags, key -> true
 *     achievements:[ids],         // unlocked achievement ids
 *     totals:{ totalKills, totalBossesSlain, totalEliteKills, totalWins,
 *       totalDeaths, totalGoldEarned, totalGoldSpent, totalPotionsDrunk,
 *       totalRelicsFound, totalSecretsFound, totalMerchantBuys,
 *       totalTrapsSurvived, totalRuns, bestFloor, nightmareWinsTotal,
 *       classWinsTotal:{knight,rogue,acolyte,ranger} },
 *     runs:[ ...run summaries, most recent last, capped at 50 ] }
 */
"use strict";

var META_KEY = "mossy-crypt-meta-v1";
var SUSPEND_KEY = "mossy-crypt-suspend-v1";
var MAX_STORED_RUNS = 50;

function newTotals(){
  return {
    totalKills:0, totalBossesSlain:0, totalEliteKills:0, totalWins:0,
    totalDeaths:0, totalGoldEarned:0, totalGoldSpent:0,
    totalPotionsDrunk:0, totalRelicsFound:0, totalSecretsFound:0,
    totalMerchantBuys:0, totalTrapsSurvived:0, totalRuns:0, bestFloor:0,
    nightmareWinsTotal:0,
    classWinsTotal:{ knight:0, rogue:0, acolyte:0, ranger:0 }
  };
}

function defaultMeta(){
  return {
    version:1,
    settings:{ sound:true, difficultyId:"wanderer", classId:"knight" },
    unlocks:{},
    achievements:[],
    totals:newTotals(),
    // Phase 4 WS-2: best daily-run result per UTC date, keyed by
    // "YYYYMMDD" -> {date, floorsReached, kills, won}.
    dailyBest:{},
    runs:[]
  };
}

function _warn(msg){
  if(typeof console !== "undefined" && console && typeof console.warn === "function"){
    try{ console.warn("persistence: " + msg); }catch(e){}
  }
}

/* ---- Storage layer: localStorage when present, in-memory otherwise ----
 * Detected on every call (the harness boots once without localStorage
 * and once with a stub). Every operation is try/catch-guarded so a
 * throwing storage implementation can never break the game. */
var _memStore = {};
function _localStorage(){
  try{
    if(typeof localStorage !== "undefined" && localStorage &&
       typeof localStorage.getItem === "function" &&
       typeof localStorage.setItem === "function") return localStorage;
  }catch(e){ /* accessing localStorage itself threw — fall through */ }
  return null;
}
function storageGet(key){
  var ls = _localStorage();
  try{
    if(ls) return ls.getItem(key);
  }catch(e){ _warn("storage read failed for " + key + ": " + e.message); }
  return (typeof _memStore[key] === "string") ? _memStore[key] : null;
}
function storageSet(key, value){
  var ls = _localStorage();
  try{
    if(ls){ ls.setItem(key, value); return true; }
  }catch(e){ _warn("storage write failed for " + key + ": " + e.message); }
  try{ _memStore[key] = value; return true; }catch(e2){ return false; }
}
function storageRemove(key){
  var ls = _localStorage();
  try{
    if(ls){ ls.removeItem(key); return true; }
  }catch(e){ _warn("storage remove failed for " + key + ": " + e.message); }
  try{ delete _memStore[key]; return true; }catch(e2){ return false; }
}

/* ---- Meta ---- */
function _sanitizeMeta(raw){
  // Merge a parsed object over defaults so missing / mistyped fields
  // can never produce undefined reads downstream. Unknown versions are
  // rejected by the caller before this runs.
  var meta = defaultMeta();
  if(!raw || typeof raw !== "object" || Array.isArray(raw)) return meta;
  if(raw.settings && typeof raw.settings === "object"){
    if(typeof raw.settings.sound === "boolean") meta.settings.sound = raw.settings.sound;
    if(typeof raw.settings.difficultyId === "string") meta.settings.difficultyId = raw.settings.difficultyId;
    if(typeof raw.settings.classId === "string") meta.settings.classId = raw.settings.classId;
  }
  if(raw.unlocks && typeof raw.unlocks === "object") meta.unlocks = raw.unlocks;
  if(Array.isArray(raw.achievements))
    meta.achievements = raw.achievements.filter(function(id){ return typeof id === "string"; });
  if(raw.totals && typeof raw.totals === "object"){
    var t = meta.totals, src = raw.totals;
    var keys = ["totalKills","totalBossesSlain","totalEliteKills","totalWins",
      "totalDeaths","totalGoldEarned","totalGoldSpent","totalPotionsDrunk",
      "totalRelicsFound","totalSecretsFound","totalMerchantBuys",
      "totalTrapsSurvived","totalRuns","bestFloor","nightmareWinsTotal"];
    for(var i=0;i<keys.length;i++){
      if(typeof src[keys[i]] === "number" && !isNaN(src[keys[i]])) t[keys[i]] = src[keys[i]];
    }
    if(src.classWinsTotal && typeof src.classWinsTotal === "object"){
      for(var c in t.classWinsTotal){
        if(typeof src.classWinsTotal[c] === "number") t.classWinsTotal[c] = src.classWinsTotal[c];
      }
    }
  }
  // Phase 4 WS-2: daily bests, keyed by "YYYYMMDD". Only well-formed
  // entries survive (numeric floors/kills, boolean won); a mistyped
  // entry is dropped, never trusted.
  if(raw.dailyBest && typeof raw.dailyBest === "object" && !Array.isArray(raw.dailyBest)){
    for(var dk in raw.dailyBest){
      var de = raw.dailyBest[dk];
      if(de && typeof de === "object"
         && typeof de.floorsReached === "number" && !isNaN(de.floorsReached)
         && typeof de.kills === "number" && !isNaN(de.kills)
         && typeof de.won === "boolean"){
        meta.dailyBest[dk] = { date:dk, floorsReached:de.floorsReached, kills:de.kills, won:de.won };
      }
    }
  }
  if(Array.isArray(raw.runs)) meta.runs = raw.runs;
  return meta;
}

function loadMeta(){
  var raw = null;
  try{ raw = storageGet(META_KEY); }catch(e){ _warn("loadMeta read failed: " + e.message); }
  if(raw === null || raw === undefined) return defaultMeta();
  var parsed = null;
  try{ parsed = JSON.parse(raw); }catch(e){
    _warn("corrupted meta JSON, using defaults: " + e.message);
    return defaultMeta();
  }
  if(!parsed || typeof parsed !== "object" || parsed.version !== 1){
    _warn("unsupported meta version (" + (parsed && parsed.version) + "), using defaults");
    return defaultMeta();
  }
  return _sanitizeMeta(parsed);
}

function saveMeta(meta){
  if(!meta || typeof meta !== "object") return false;
  var json = null;
  try{ json = JSON.stringify(meta); }catch(e){ _warn("saveMeta stringify failed: " + e.message); return false; }
  return storageSet(META_KEY, json);
}

/* Record one finished run's summary in meta: append to the capped runs
 * list and fold its counters into lifetime totals. `summary` is the
 * object runSummary() returns (see src/core/serialization.js). Returns
 * the stored summary, or null if the summary is unusable. Never throws. */
function recordRun(summary){
  if(!summary || typeof summary !== "object") return null;
  var meta = loadMeta();
  var stored = {};
  var keys = ["seed","classId","difficultyId","floorNum","floorsReached",
    "kills","gold","goldEarned","goldSpent","potionsDrunk","relicsFound",
    "cursedRelicsFound","bossesSlain","eliteKills","secretsFound",
    "merchantBuys","trapsSurvived","turns","wins","deaths",
    "nightmareWins","endedAt"];
  for(var i=0;i<keys.length;i++){
    if(summary[keys[i]] !== undefined) stored[keys[i]] = summary[keys[i]];
  }
  if(summary.classWins && typeof summary.classWins === "object")
    stored.classWins = summary.classWins;
  var t = meta.totals;
  function add(field, v){ if(typeof v === "number" && !isNaN(v)) t[field] += v; }
  add("totalKills", summary.kills);
  add("totalBossesSlain", summary.bossesSlain);
  add("totalEliteKills", summary.eliteKills);
  add("totalWins", summary.wins);
  add("totalDeaths", summary.deaths);
  add("totalGoldEarned", summary.goldEarned);
  add("totalGoldSpent", summary.goldSpent);
  add("totalPotionsDrunk", summary.potionsDrunk);
  add("totalRelicsFound", summary.relicsFound);
  add("totalSecretsFound", summary.secretsFound);
  add("totalMerchantBuys", summary.merchantBuys);
  add("totalTrapsSurvived", summary.trapsSurvived);
  t.totalRuns += 1;
  if(typeof summary.floorsReached === "number" && summary.floorsReached > t.bestFloor)
    t.bestFloor = summary.floorsReached;
  if(summary.nightmareWins) t.nightmareWinsTotal += summary.nightmareWins;
  if(summary.classWins && typeof summary.classWins === "object"){
    for(var c in t.classWinsTotal){
      if(typeof summary.classWins[c] === "number") t.classWinsTotal[c] += summary.classWins[c];
    }
  }
  meta.runs.push(stored);
  while(meta.runs.length > MAX_STORED_RUNS) meta.runs.shift();
  saveMeta(meta);
  return stored;
}

/* Persist one unlocked achievement id. Returns true when newly added,
   false when already present (or the id is unusable). Never throws. */
function unlockAchievement(id){
  if(typeof id !== "string" || !id) return false;
  var meta = loadMeta();
  if(meta.achievements.indexOf(id) !== -1) return false;
  meta.achievements.push(id);
  saveMeta(meta);
  return true;
}

/* Bulk-persist an array of unlocked ids (e.g. achievements.getUnlocked()
   at run end). Returns the count newly added. Never throws. */
function syncAchievements(ids){
  if(!ids || typeof ids.length !== "number") return 0;
  var added = 0;
  for(var i=0;i<ids.length;i++) if(unlockAchievement(ids[i])) added++;
  return added;
}

/* Remove stored meta (tests / "erase progress"). Never throws. */
function resetMeta(){
  try{ storageRemove(META_KEY); }catch(e){}
  try{ storageRemove(SUSPEND_KEY); }catch(e){}
}
