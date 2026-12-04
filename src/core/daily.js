/*
 * src/core/daily.js — Phase 4 WS-2 (Daily + seeded runs)
 * Defines: dailySeedForDate, dailyDateKey, parseSeedInput,
 *   setPendingSeed, getPendingSeed, consumePendingSeed, startDailyRun,
 *   recordDailyResult, getDailyBest
 * Uses: RNG (core/rng.js), resetRun (core/state.js), loadMeta, saveMeta
 *   (platform/persistence.js), logMsg, focusEl (presentation/interface.js /
 *   platform/input.js), audio (presentation/audio.js), selectedClassId
 *   (progression/classes.js), updateDailyDisplay
 *   (presentation/interface.js, Phase 4 WS-2 patch — guarded)
 * Design contract: docs/release/PHASE4-DESIGN.md §1 row 3, §2 WS-2, §5
 * (daily-seed + seeded-run freezes).
 *
 * No deceptive patterns: the daily seed and the player's seed are shown
 * truthfully (start-screen #dailyInfo, end-screen run summary line, and
 * the log line a daily run writes). A daily run is the same dungeon for
 * every player that day because the seed is a pure function of the UTC
 * date — nothing about it is faked, hidden, or randomised per player.
 * All seeded paths go through the single seam resetRun(classId,
 * seedOverride); this module only supplies the seed.
 */
"use strict";

/* ---- Daily seed: UTC date as a YYYYMMDD integer ----
 * Pure function of the date: the same UTC date gives the same seed for
 * every player, so the daily dungeon is identical for everyone that
 * day. UTC (not local time) so the day boundary is the same worldwide.
 * Example: 2026-12-04 UTC -> 20261204. Accepts a Date, or anything the
 * Date constructor accepts; an unparseable value returns NaN, never a
 * made-up seed. */
function dailySeedForDate(d){
  var dt = (d instanceof Date) ? d : new Date(d);
  var y = dt.getUTCFullYear();
  var m = dt.getUTCMonth() + 1;
  var day = dt.getUTCDate();
  return y * 10000 + m * 100 + day;
}

/* Meta key for a date: the zero-padded "YYYYMMDD" string, so
 * meta.dailyBest keys sort and read as dates. */
function dailyDateKey(d){
  var dt = (d instanceof Date) ? d : new Date(d);
  function p(n){ return (n < 10 ? "0" : "") + n; }
  return "" + dt.getUTCFullYear() + p(dt.getUTCMonth() + 1) + p(dt.getUTCDate());
}

/* ---- Player-entered seed ----
 * Parses the start-screen seed box. Returns the effective seed (the
 * integer RNG.setSeed will actually use: 32-bit, 0 normalised to 1) or
 * null for empty / non-numeric input. Only plain decimal digits are
 * accepted, so what the player typed is what the run uses — a typed
 * "-5" or "12x" is rejected rather than silently wrapped. */
function parseSeedInput(value){
  if(value === undefined || value === null) return null;
  var s = String(value).trim();
  if(!s) return null;
  if(!/^\d+$/.test(s)) return null;
  var n = Math.floor(Number(s));
  if(!isFinite(n)) return null;
  return (n >>> 0) || 1;
}

/* The seed typed on the start screen, waiting for the next start.
 * setPendingSeed stores an integer seed (or clears with null);
 * consumePendingSeed returns it once and clears it, so a later restart
 * is random again instead of silently reusing the typed seed. */
var pendingSeed = null;
function setPendingSeed(seed){
  pendingSeed = (typeof seed === "number" && isFinite(seed)) ? seed : null;
  return pendingSeed;
}
function getPendingSeed(){ return pendingSeed; }
function consumePendingSeed(){
  var s = pendingSeed;
  pendingSeed = null;
  return (typeof s === "number") ? s : undefined;
}

/* ---- Daily run ----
 * Starts a run with today's daily seed (UTC), mirroring startGame():
 * hides the overlays, resets the run through the single seed seam, and
 * logs the seed truthfully. A typed seed is discarded — the player
 * chose the daily run, not the typed one. Returns false while a run is
 * already playing (the dispatcher also gates this). Never throws. */
function startDailyRun(){
  try{
    if(typeof gameState !== "undefined" && gameState === "playing") return false;
    var seed = dailySeedForDate(new Date());
    pendingSeed = null;
    if(typeof audio === "function"){ try{ audio(); }catch(e){} }
    if(typeof document !== "undefined" && document){
      var ss = document.getElementById("startScreen");
      if(ss && ss.classList) ss.classList.add("hidden");
      var es = document.getElementById("endScreen");
      if(es && es.classList) es.classList.add("hidden");
    }
    resetRun((typeof selectedClassId !== "undefined") ? selectedClassId : "knight", seed);
    if(typeof logMsg === "function")
      logMsg("Daily run — seed " + seed + ". The same dungeon for every player today.");
    if(typeof focusEl === "function" && typeof document !== "undefined" && document)
      focusEl(document.getElementById("game"));
    if(typeof updateDailyDisplay === "function"){ try{ updateDailyDisplay(); }catch(e){} }
    return true;
  }catch(e){ return false; }
}

/* ---- Daily best ----
 * "Better" for a daily result: a win beats any loss; then the deeper
 * floor; then more kills. Ties keep the earlier entry (first best
 * stands), so a later equal run never overwrites the record. */
function _dailyBestIsBetter(a, b){
  if(a.won !== b.won) return !!a.won;
  if(a.floorsReached !== b.floorsReached) return a.floorsReached > b.floorsReached;
  return a.kills > b.kills;
}

/* Record a finished run's result as the day's best, but ONLY when the
 * run used today's daily seed (summary.seed === dailySeedForDate(today)):
 * random and custom-seeded runs never touch the daily best. Called from
 * endRun() (Phase 4 WS-2 patch in serialization.js) so every finished
 * run flows through it exactly once. Returns true when the stored best
 * was written or improved, false otherwise (not a daily run, or the
 * existing best stands). Never throws. */
function recordDailyResult(summary){
  try{
    if(!summary || typeof summary !== "object") return false;
    if(typeof loadMeta !== "function" || typeof saveMeta !== "function") return false;
    if(summary.seed !== dailySeedForDate(new Date())) return false;
    var key = dailyDateKey(new Date());
    var floors = (typeof summary.floorsReached === "number") ? summary.floorsReached : 0;
    var kills = (typeof summary.kills === "number") ? summary.kills : 0;
    var entry = { date:key, floorsReached:floors, kills:kills, won:!!summary.wins };
    var meta = loadMeta();
    if(!meta || typeof meta !== "object") return false;
    if(!meta.dailyBest || typeof meta.dailyBest !== "object") meta.dailyBest = {};
    var prev = meta.dailyBest[key];
    if(prev && !_dailyBestIsBetter(entry, prev)) return false;
    meta.dailyBest[key] = entry;
    saveMeta(meta);
    return true;
  }catch(e){ return false; }
}

/* The stored best for a date: {date, floorsReached, kills, won}, or
 * null when none was recorded. `date` may be a Date, a "YYYYMMDD"
 * string, or a YYYYMMDD number; omitted means today (UTC). Returns a
 * copy, so callers can never mutate the stored entry. Never throws. */
function getDailyBest(date){
  try{
    var key = null;
    if(date === undefined || date === null){
      key = dailyDateKey(new Date());
    } else if(typeof date === "number"){
      key = String(Math.floor(date));
    } else if(typeof date === "string" && /^\d{8}$/.test(date)){
      key = date;
    } else {
      key = dailyDateKey(date);
    }
    if(!key || typeof loadMeta !== "function") return null;
    var meta = loadMeta();
    if(!meta || !meta.dailyBest) return null;
    var e = meta.dailyBest[key];
    if(!e || typeof e !== "object") return null;
    return { date:key,
      floorsReached:(typeof e.floorsReached === "number") ? e.floorsReached : 0,
      kills:(typeof e.kills === "number") ? e.kills : 0,
      won:!!e.won };
  }catch(err){ return null; }
}
