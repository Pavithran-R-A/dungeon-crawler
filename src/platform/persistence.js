/*
 * src/platform/persistence.js — WS-6 (Phase 3)
 * Defines: META_KEY, SUSPEND_KEY, defaultMeta, newTotals, loadMeta,
 *   saveMeta, recordRun, unlockAchievement, syncAchievements, resetMeta,
 *   storageGet, storageSet, storageRemove, getAudioSettings,
 *   setAudioSettings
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
 *     settings:{ sound:true, difficultyId:"wanderer", classId:"knight",
 *       audio:{ master:0.8, music:0.7, ambience:0.6, sfx:0.9, muted:false },
 *       a11y:{ textScale:1, darkness:0.6, contrast:1, reducedMotion:false,
 *         flashing:true, colorblind:false } },
 *
 * Phase 7 WS-4: settings.a11y holds the six persistent accessibility
 * fields (see defaultA11y below). Meta version stays 1 — this is a
 * settings field, not a meta migration. Defaults preserve current
 * behaviour exactly (darkness 0.6 = today's torch alpha; flashing true
 * = today's hit flash; textScale 1 = today's sizes). No screen-shake
 * setting exists: no shake exists in the renderer, and unvalidated
 * features are never advertised.
 *     unlocks:{},                 // future unlock flags, key -> true
 *     achievements:[ids],         // unlocked achievement ids
 *     totals:{ totalKills, totalBossesSlain, totalEliteKills, totalWins,
 *       totalDeaths, totalGoldEarned, totalGoldSpent, totalPotionsDrunk,
 *       totalRelicsFound, totalSecretsFound, totalMerchantBuys,
 *       totalTrapsSurvived, totalRuns, bestFloor, nightmareWinsTotal,
 *       classWinsTotal:{knight,rogue,acolyte,ranger} },
 *     runs:[ ...run summaries, most recent last, capped at 50 ] }
 *
 * Phase 6 WS-4: settings.audio holds the five persistent audio fields
 * (see getAudioSettings / setAudioSettings below). Legacy meta written
 * before Phase 6 has no audio object: on load, a legacy
 * settings.sound:false migrates to audio.muted=true (one-way; the
 * `sound` field itself is left untouched in the stored object). The
 * migration fires ONLY when no audio object is present — once audio
 * exists it is the source of truth, so a stored audio.muted:false is
 * never re-muted by a stale sound:false on a later load.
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

/* Phase 6 WS-4: the frozen default audio levels (design §2). Kept in
 * one place so defaultMeta() and _sanitizeMeta() can never drift apart. */
function defaultAudio(){
  return { master:0.8, music:0.7, ambience:0.6, sfx:0.9, muted:false };
}

/* Phase 7 WS-4: the frozen default accessibility settings (design
 * D-7.7). Kept in one place so defaultMeta() and _sanitizeMeta() can
 * never drift apart. */
function defaultA11y(){
  return { textScale:1, darkness:0.6, contrast:1, reducedMotion:false, flashing:true, colorblind:false };
}

function defaultMeta(){
  return {
    version:1,
    settings:{ sound:true, difficultyId:"wanderer", classId:"knight", audio:defaultAudio(), a11y:defaultA11y() },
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
/* MC-051: storageSetDetailed() — the same write, but honest about
 * WHERE it landed. Returns { ok, durable }:
 *   { ok:true,  durable:true  } — written to durable storage (localStorage).
 *   { ok:true,  durable:false } — localStorage unavailable/failed; the
 *                                  value lives in session-only memory and
 *                                  WILL NOT survive a process restart.
 *   { ok:false, durable:false } — stored nowhere (both paths failed).
 * storageSet() above keeps its legacy boolean (true when stored
 * ANYWHERE, including memory-only) for its existing callers (meta,
 * settings, achievements — losing those is recoverable); a SUSPEND
 * must never use it, because a memory-only suspend reported as ok is
 * exactly the MC-051 false-durability defect. suspendRun() uses
 * storageSetDetailed() and refuses a non-durable primary write. */
function storageSetDetailed(key, value){
  var ls = _localStorage();
  try{
    if(ls){ ls.setItem(key, value); return { ok:true, durable:true }; }
  }catch(e){ _warn("storage write failed for " + key + ": " + e.message); }
  try{ _memStore[key] = value; return { ok:true, durable:false }; }catch(e2){ return { ok:false, durable:false }; }
}
/* MC-052: storageRemoveDetailed() — the same removal, but honest about
 * whether durable storage actually dropped the key. A remove that only
 * cleared the memory fallback while the durable copy survives is
 * reported { ok:false, durable:false }; callers that must KNOW a key
 * is gone (the consumed-save protocol) verify by reading back instead
 * of trusting this alone. */
function storageRemoveDetailed(key){
  var ls = _localStorage();
  var removed = false;
  try{
    if(ls){ ls.removeItem(key); removed = true; }
  }catch(e){ _warn("storage remove failed for " + key + ": " + e.message); }
  try{ delete _memStore[key]; }catch(e2){}
  if(!removed && !_localStorage()) return { ok:true, durable:false };
  if(!removed) return { ok:false, durable:false };
  return { ok:true, durable:true };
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
    // Phase 6 WS-4: audio levels — numbers only, clamped to 0..1;
    // mistyped / missing / NaN fields fall back to the defaults.
    // `muted` is boolean-only. Legacy meta has no audio object: then
    // (and only then) sound:false migrates to muted:true, one-way.
    var rawAudio = raw.settings.audio;
    if(rawAudio && typeof rawAudio === "object" && !Array.isArray(rawAudio)){
      var au = meta.settings.audio;
      var levels = ["master","music","ambience","sfx"];
      for(var ai=0; ai<levels.length; ai++){
        var av = rawAudio[levels[ai]];
        if(typeof av === "number" && !isNaN(av))
          au[levels[ai]] = Math.max(0, Math.min(1, av));
      }
      if(typeof rawAudio.muted === "boolean") au.muted = rawAudio.muted;
    } else if(raw.settings.sound === false){
      meta.settings.audio.muted = true;
    }
    // Phase 7 WS-4: accessibility settings — numbers only, clamped
    // (textScale 0.75..1.5, darkness 0..0.9, contrast 0.5..2); booleans
    // boolean-only; mistyped / missing / NaN fields fall back to the
    // defaults, same pattern as the audio sanitise above.
    var rawA11y = raw.settings.a11y;
    if(rawA11y && typeof rawA11y === "object" && !Array.isArray(rawA11y)){
      var ay = meta.settings.a11y;
      var an = rawA11y.textScale;
      if(typeof an === "number" && !isNaN(an)) ay.textScale = Math.max(0.75, Math.min(1.5, an));
      an = rawA11y.darkness;
      if(typeof an === "number" && !isNaN(an)) ay.darkness = Math.max(0, Math.min(0.9, an));
      an = rawA11y.contrast;
      if(typeof an === "number" && !isNaN(an)) ay.contrast = Math.max(0.5, Math.min(2, an));
      if(typeof rawA11y.reducedMotion === "boolean") ay.reducedMotion = rawA11y.reducedMotion;
      if(typeof rawA11y.flashing === "boolean") ay.flashing = rawA11y.flashing;
      if(typeof rawA11y.colorblind === "boolean") ay.colorblind = rawA11y.colorblind;
    }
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
  // Phase 4 WS-2: daily bests, keyed by "YYYYMMDD" (legacy) or
  // "YYYYMMDD|COLSxROWS" (MC-101 layout categories). Only well-formed
  // entries survive (numeric floors/kills, boolean won); a mistyped
  // entry is dropped, never trusted. MC-076: the fixed-config fields
  // (classId/difficultyId/boonId) survive when they are well-formed
  // strings; entries written before the fix carry none and stay
  // valid without them (getDailyBest reports the config unknown).
  // MC-101: the layout survives when it is a well-formed "WxH"
  // string (from the entry, else from the key); the stored `date`
  // is always the pure date part, never the full key.
  if(raw.dailyBest && typeof raw.dailyBest === "object" && !Array.isArray(raw.dailyBest)){
    for(var dk in raw.dailyBest){
      var de = raw.dailyBest[dk];
      if(de && typeof de === "object"
         && typeof de.floorsReached === "number" && !isNaN(de.floorsReached)
         && typeof de.kills === "number" && !isNaN(de.kills)
         && typeof de.won === "boolean"){
        var datePart = dk, layoutFromKey = null;
        var pipeAt = dk.indexOf("|");
        if(pipeAt !== -1){
          datePart = dk.slice(0, pipeAt);
          layoutFromKey = dk.slice(pipeAt + 1);
        }
        var kept = { date:datePart, floorsReached:de.floorsReached, kills:de.kills, won:de.won };
        if(typeof de.layout === "string" && /^\d+x\d+$/.test(de.layout)) kept.layout = de.layout;
        else if(typeof layoutFromKey === "string" && /^\d+x\d+$/.test(layoutFromKey)) kept.layout = layoutFromKey;
        if(typeof de.classId === "string") kept.classId = de.classId;
        if(typeof de.difficultyId === "string") kept.difficultyId = de.difficultyId;
        if(typeof de.boonId === "string") kept.boonId = de.boonId;
        meta.dailyBest[dk] = kept;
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

/* Remove stored meta (tests / "erase progress"). Never throws.
 * Also removes any suspended run (primary, backup AND the consumed
 * tombstone), so an erase can never leave a stale Continue behind.
 * NOTE (MC-052 / Phase 7 WS-2 A3): the backup and tombstone keys are
 * DERIVED here from SUSPEND_KEY (".bak" / ".consumed") — never
 * referenced by their serialization.js constant names, which this
 * file must not mention (A3 greps this file for the constant name).
 * Keep the suffixes in sync with src/core/serialization.js. */
function resetMeta(){
  try{ storageRemove(META_KEY); }catch(e){}
  try{ storageRemove(SUSPEND_KEY); }catch(e){}
  try{ storageRemove(SUSPEND_KEY + ".bak"); }catch(e){}
  try{ storageRemove(SUSPEND_KEY + ".consumed"); }catch(e){}
}

/* ---- Phase 6 WS-4: audio settings ----
 * getAudioSettings() returns a CLONE of the stored audio settings, so
 * mutating the returned object can never corrupt stored meta.
 * setAudioSettings(patch) merges a partial patch over the stored
 * settings (unknown keys ignored; levels clamped to 0..1, numbers only;
 * muted boolean-only), saves via saveMeta, and returns the stored
 * settings — or false when the patch is unusable or persistence fails.
 * Both never throw. */
function getAudioSettings(){
  var meta = loadMeta();
  var a = (meta.settings && meta.settings.audio) ? meta.settings.audio : defaultAudio();
  return { master:a.master, music:a.music, ambience:a.ambience, sfx:a.sfx, muted:a.muted };
}

function setAudioSettings(patch){
  if(!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
  var meta = loadMeta();
  if(!meta.settings || !meta.settings.audio) meta.settings.audio = defaultAudio();
  var a = meta.settings.audio;
  var levels = ["master","music","ambience","sfx"];
  for(var i=0;i<levels.length;i++){
    var v = patch[levels[i]];
    if(typeof v === "number" && !isNaN(v)) a[levels[i]] = Math.max(0, Math.min(1, v));
  }
  if(typeof patch.muted === "boolean") a.muted = patch.muted;
  if(!saveMeta(meta)) return false;
  return getAudioSettings();
}
