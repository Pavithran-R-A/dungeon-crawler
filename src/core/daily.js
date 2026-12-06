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
 * Phase 7 WS-2 (D-7.2): startDailyRun() stamps runStats.dailyDateKey
 * (the UTC start date, "YYYYMMDD") after resetRun(); recordDailyResult()
 * records under the stamped key when present, so a daily run ending
 * after UTC midnight still counts for its start date.
 *
 * MC-075: a run counts as daily ONLY when it carries the explicit run
 * identity stamped by startDailyRun() (runStats.isDaily === true).
 * The old seed-only check let any custom-seed run whose typed seed
 * equalled today's date enter the daily results; the seed check is
 * kept as a second factor, but the identity stamp is what admits a
 * run. Custom-seed, random and restored-pre-fix runs never carry it.
 *
 * MC-076: the daily is ONE fixed challenge — Knight, Wanderer, no
 * starting boon (the game's defaults) — enforced in startDailyRun()
 * and re-checked in recordDailyResult(). Two daily runs can therefore
 * never differ in class/difficulty/boon, so the single date-keyed
 * best is a fair comparison. The player's own selections are saved
 * when a daily starts and restored when it ends (restoreDailySelections,
 * called from endRun), so playing a daily never silently keeps the
 * player's class/difficulty/boon on the fixed config. The fixed
 * config is stated on the start screen (updateDailyDisplay) and in
 * the help text, and recorded on every stored daily entry.
 *
 * MC-100: the selections are ALSO restored when a daily is abandoned
 * or suspended (restoreDailySelections called from quitToMenu and from
 * the success path of suspendAndQuit in presentation/screens.js) —
 * endRun never fires on those paths, so they needed their own restore.
 * MC-101: the dungeon grid (COLS x ROWS) depends on the viewport
 * orientation, so the same daily seed makes a different dungeon per
 * layout. Dailies are therefore compared per layout category, not per
 * date alone: bests are keyed "YYYYMMDD|COLSxROWS" (recordDailyResult),
 * the run summary records its layout, and getDailyBest is layout-scoped
 * with a legacy plain-date fallback. The start screen says so.
 *
 * No deceptive patterns: the daily seed and the player's seed are shown
 * truthfully (start-screen #dailyInfo, end-screen run summary line, and
 * the log line a daily run writes). A daily run is the same dungeon for
 * every player on the same layout that day because the seed is a pure
 * function of the UTC date — nothing about it is faked, hidden, or
 * randomised per player. (MC-101: per layout, not per day — the grid
 * dimensions differ by orientation, so the layout is part of the
 * comparison category and is shown wherever the best is shown.)
 * All seeded paths go through the single seam resetRun(classId,
 * seedOverride); this module only supplies the seed.
 */
"use strict";

/* ---- The fixed daily challenge (MC-076) ----
 * One class, one difficulty, no starting boon — the game's defaults —
 * so every player plays the same challenge and the single date-keyed
 * best is a fair comparison. The alternative considered (separate
 * comparison categories keyed by class/difficulty/boon) would split
 * the one daily leaderboard into up to 4 x 3 x 6 mostly-empty buckets
 * and require category plumbing through the best display, the meta
 * schema and the sanitizer; the fixed config enforces fairness in
 * one place (startDailyRun) and validates it in one place
 * (recordDailyResult). */
var DAILY_FIXED_CONFIG = { classId:"knight", difficultyId:"wanderer", boonId:"none" };

/* The player's start-screen selections, saved when a daily starts so
 * endRun can restore them (restoreDailySelections). Null outside a
 * daily run. Session state only — never persisted. */
var _savedDailySelections = null;

/* MC-101 — the dungeon layout category for the live run ("26x17"
 * landscape, "15x24" portrait). The daily seed is a pure function of
 * the date, but the dungeon dimensions come from the viewport
 * (boot.js: portrait 15x24, landscape 26x17), so the same daily seed
 * generates a different dungeon on a different layout — the layout is
 * part of the daily config, and daily bests compare only within one
 * layout. */
function dailyLayoutForRun(){
  try{
    if(typeof COLS === "number" && typeof ROWS === "number" && COLS > 0 && ROWS > 0)
      return COLS + "x" + ROWS;
  }catch(e){}
  return "unknown";
}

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
 * already playing (the dispatcher also gates this). Never throws.
 * MC-076: the daily enforces the FIXED challenge config
 * (DAILY_FIXED_CONFIG: Knight / Wanderer / no starting boon),
 * whatever the player had selected — difficulty and boon are live
 * globals read throughout the run, so they are set (not just passed)
 * before resetRun(). The player's own selections are saved first and
 * restored by restoreDailySelections() when the run ends, so playing
 * a daily never silently keeps their class/difficulty/boon changed.
 * Phase 7 WS-2 (D-7.2): stamps runStats.dailyDateKey with the UTC
 * start date after resetRun(), so the run is recorded under its start
 * date even if it ends after UTC midnight. MC-075: also stamps
 * runStats.isDaily = true — the explicit run identity that admits
 * the run to the daily results; a non-daily run never gets it. */
function startDailyRun(){
  try{
    if(typeof gameState !== "undefined" && gameState === "playing") return false;
    var seed = dailySeedForDate(new Date());
    pendingSeed = null;
    // MC-076: save the player's selections, then enforce the fixed
    // daily config. The class is a resetRun argument (the global is
    // untouched); difficulty + boon are live globals, so they are set
    // here and restored when the run ends.
    // MC-100: save ONLY when nothing is already pending. A previous
    // daily may have been suspended and then abandoned in favour of
    // this one — its ORIGINAL selections are still pending, and
    // overwriting them with the fixed config the menu currently
    // shows would lose the player's own selections for good.
    try{
      if(!_savedDailySelections){
        _savedDailySelections = {
          classId:(typeof selectedClassId === "string") ? selectedClassId : "knight",
          difficultyId:(typeof difficultyId === "string") ? difficultyId : "wanderer",
          boonId:(typeof selectedBoonId === "string") ? selectedBoonId : "none"
        };
      }
    }catch(e){ _savedDailySelections = null; }
    try{
      if(typeof setDifficulty === "function") setDifficulty(DAILY_FIXED_CONFIG.difficultyId);
      else if(typeof difficultyId !== "undefined") difficultyId = DAILY_FIXED_CONFIG.difficultyId;
    }catch(e){}
    try{
      var noneBoon = (typeof BOON_NONE === "string") ? BOON_NONE : DAILY_FIXED_CONFIG.boonId;
      if(typeof setSelectedBoon === "function") setSelectedBoon(noneBoon);
      else if(typeof selectedBoonId !== "undefined") selectedBoonId = noneBoon;
    }catch(e){}
    if(typeof audio === "function"){ try{ audio(); }catch(e){} }
    if(typeof document !== "undefined" && document){
      var ss = document.getElementById("startScreen");
      if(ss && ss.classList) ss.classList.add("hidden");
      var es = document.getElementById("endScreen");
      if(es && es.classList) es.classList.add("hidden");
    }
    resetRun(DAILY_FIXED_CONFIG.classId, seed);
    // Phase 7 WS-2 (D-7.2): stamp the run-start UTC date on the run
    // stats AFTER resetRun() — resetRun calls resetRunStats(), which
    // would wipe a stamp made before it. recordDailyResult() uses this
    // key, so a daily run ending after UTC midnight is still recorded
    // under its start date. A non-daily run never gets a stamp.
    // MC-075: stamp the explicit daily identity in the same place.
    try{
      if(typeof runStats !== "undefined" && runStats){
        if(typeof dailyDateKey === "function")
          runStats.dailyDateKey = dailyDateKey(new Date());
        runStats.isDaily = true;
      }
    }catch(e){}
    if(typeof logMsg === "function")
      logMsg("Daily run — Knight, Wanderer, no starting boon — seed " + seed + ", layout " + dailyLayoutForRun() + ". The same dungeon for every player on this layout today.");
    // Phase 7 WS-3 (D-7.6): a daily run also leaves the start/end
    // overlay — release its focus trap (startGame does the same).
    if(typeof releaseFocus === "function"){ try{ releaseFocus(); }catch(e){} }
    if(typeof focusEl === "function" && typeof document !== "undefined" && document)
      focusEl(document.getElementById("game"));
    if(typeof updateDailyDisplay === "function"){ try{ updateDailyDisplay(); }catch(e){} }
    return true;
  }catch(e){ return false; }
}

/* Restore the start-screen selections saved by startDailyRun(), so a
 * finished daily run leaves the player's own class/difficulty/boon
 * exactly as they were. Called from endRun() (serialization.js) for
 * every run end, and from the abandonment paths — quitToMenu() and
 * suspendAndQuit() (screens.js) — so the menu shows the player's own
 * selections as soon as a daily is abandoned, not only when one ends.
 * A no-op when no daily selections were saved (a non-daily run, or a
 * daily whose save failed). Never throws. The one remaining edge is a
 * window closed mid-daily: the saved selections are session state and
 * die with the session (they are not persisted by design), so a fresh
 * boot shows the defaults — the same as any other session-only
 * selection. Restoring at abandonment is safe for a suspended daily:
 * the suspend carries everything the run needs (runDifficulty, class,
 * boon in the save), so the menu selections never affect a resume. */
function restoreDailySelections(){
  try{
    if(!_savedDailySelections) return false;
    var saved = _savedDailySelections;
    _savedDailySelections = null;
    // Direct assignment, not the selection setters: this is a state
    // restoration, not a new player choice, so it must restore
    // exactly what was saved even if the unlock state changed
    // mid-run (the setters refuse locked/unknown ids and would
    // silently drop the player's selection). Refresh the displays
    // afterwards so the start screen shows the restored selections.
    try{
      if(typeof selectedClassId !== "undefined") selectedClassId = saved.classId;
      if(typeof updateClassDisplay === "function") updateClassDisplay();
    }catch(e){}
    try{
      if(typeof difficultyId !== "undefined") difficultyId = saved.difficultyId;
      if(typeof updateDifficultyDisplay === "function") updateDifficultyDisplay(false);
    }catch(e){}
    try{
      if(typeof selectedBoonId !== "undefined") selectedBoonId = saved.boonId;
      if(typeof updateBoonDisplay === "function") updateBoonDisplay();
    }catch(e){}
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
 * run is a genuine daily run: it must carry the explicit identity
 * stamp (runStats.isDaily, set by startDailyRun — MC-075) AND match
 * the fixed daily config (MC-076). The seed/date check below is kept
 * as a second factor. Random runs, custom-seeded runs (even one whose
 * typed seed equals today's date), and runs restored from pre-fix
 * saves never carry the stamp, so they never touch the daily best.
 * Called from endRun() (Phase 4 WS-2 patch in serialization.js) so
 * every finished run flows through it exactly once. Returns true when
 * the stored best was written or improved, false otherwise (not a
 * daily run, or the existing best stands). Never throws.
 *
 * Phase 7 WS-2 (D-7.2): the run's start date comes from
 * summary.dailyDateKey (stamped by startDailyRun()) when present, and
 * falls back to today's key otherwise — so a daily run that ends after
 * UTC midnight is recorded under its start date. The daily seed for a
 * "YYYYMMDD" key is the key itself as a number (dailySeedForDate
 * returns y*10000+m*100+d), so the seed check compares against the
 * stamped date's seed, not the end-time date's. A summary with no
 * stamp behaves exactly as before (today's key, today's seed).
 *
 * MC-076: the stored entry records the fixed config it was earned
 * under, so a reader can always see what the best was achieved with.
 * Entries written before this fix carry no config fields; getDailyBest
 * reports those as unknown rather than mislabelling them. */
function recordDailyResult(summary){
  try{
    if(!summary || typeof summary !== "object") return false;
    if(typeof loadMeta !== "function" || typeof saveMeta !== "function") return false;
    // MC-075: explicit run identity — no stamp, no daily result.
    // This is what stops a custom-seed run whose seed happens to
    // equal today's date from entering the daily results.
    if(summary.isDaily !== true) return false;
    // MC-076: the run must match the fixed daily config. A genuine
    // daily always does (startDailyRun enforces it); this is the
    // defence-in-depth check against any other caller stamping a run.
    if(typeof DAILY_FIXED_CONFIG !== "undefined" && DAILY_FIXED_CONFIG){
      if(summary.classId !== DAILY_FIXED_CONFIG.classId) return false;
      if(summary.difficultyId !== DAILY_FIXED_CONFIG.difficultyId) return false;
      if(summary.startingBoonId !== DAILY_FIXED_CONFIG.boonId) return false;
    }
    var key = null;
    if(typeof summary.dailyDateKey === "string" && /^\d{8}$/.test(summary.dailyDateKey))
      key = summary.dailyDateKey;
    else
      key = dailyDateKey(new Date());
    var expectedSeed = parseInt(key, 10);
    if(summary.seed !== expectedSeed) return false;
    // MC-101: the dungeon layout this run played on (runSummary
    // records it; fall back to the live dimensions). The daily best is
    // stored under date + "|" + layout, so portrait and landscape
    // runs are separate comparison categories — the same seed makes a
    // different dungeon on each layout, and one shared best would
    // compare unlike runs.
    var layout = null;
    if(typeof summary.layout === "string" && /^\d+x\d+$/.test(summary.layout))
      layout = summary.layout;
    else
      layout = dailyLayoutForRun();
    var storeKey = key + "|" + layout;
    var floors = (typeof summary.floorsReached === "number") ? summary.floorsReached : 0;
    var kills = (typeof summary.kills === "number") ? summary.kills : 0;
    var entry = { date:key, layout:layout, floorsReached:floors, kills:kills, won:!!summary.wins,
      classId:DAILY_FIXED_CONFIG.classId,
      difficultyId:DAILY_FIXED_CONFIG.difficultyId,
      boonId:DAILY_FIXED_CONFIG.boonId };
    var meta = loadMeta();
    if(!meta || typeof meta !== "object") return false;
    if(!meta.dailyBest || typeof meta.dailyBest !== "object") meta.dailyBest = {};
    var prev = meta.dailyBest[storeKey];
    if(prev && !_dailyBestIsBetter(entry, prev)) return false;
    meta.dailyBest[storeKey] = entry;
    saveMeta(meta);
    return true;
  }catch(e){ return false; }
}

/* The stored best for a date: {date, layout, floorsReached, kills, won,
 * classId, difficultyId, boonId}, or null when none was recorded.
 * `date` may be a Date, a "YYYYMMDD" string, or a YYYYMMDD number;
 * omitted means today (UTC). `layout` may be a "COLSxROWS" category
 * ("26x17", "15x24"); omitted means the live layout. A pre-fix entry
 * stored under the plain date key (no layout) is the fallback when no
 * entry exists for the requested layout. Returns a copy, so callers
 * can never mutate the stored entry. Never throws. MC-076: the config
 * fields say what the best was achieved with; entries written before
 * the fix carry none, and are reported with nulls (unknown) rather
 * than mislabelled with the fixed config. MC-101: `layout` is null
 * for those legacy entries (unknown category). */
function getDailyBest(date, layout){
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
    // MC-101: layout-scoped lookup (see recordDailyResult).
    var lay = null;
    if(typeof layout === "string" && /^\d+x\d+$/.test(layout)) lay = layout;
    else lay = dailyLayoutForRun();
    var meta = loadMeta();
    if(!meta || !meta.dailyBest) return null;
    var e = meta.dailyBest[key + "|" + lay] || meta.dailyBest[key];
    if(!e || typeof e !== "object") return null;
    return { date:key,
      layout:(typeof e.layout === "string") ? e.layout : null,
      floorsReached:(typeof e.floorsReached === "number") ? e.floorsReached : 0,
      kills:(typeof e.kills === "number") ? e.kills : 0,
      won:!!e.won,
      classId:(typeof e.classId === "string") ? e.classId : null,
      difficultyId:(typeof e.difficultyId === "string") ? e.difficultyId : null,
      boonId:(typeof e.boonId === "string") ? e.boonId : null };
  }catch(err){ return null; }
}
