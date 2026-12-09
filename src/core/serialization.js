/*
 * src/core/serialization.js — WS-6 (Phase 3)
 * Defines: SERIAL_VERSION, runStats, resetRunStats, bumpStat,
 *   runSummary, endRun, fireAchievementEvent, lastNewAchievements,
 *   serializeRun, restoreRun, suspendRun, resumeRun, hasSuspendedRun
 * Uses: RNG, getRunSeed, floorNum, player, enemies, items, grid, stairs,
 *   gold, kills, turnCount, gameState, floats, messages,
 *   totalPotionsDrunk, genPotionsPlaced, genPotionsBefore,
 *   genDrunkBefore, genWeaponDueIdx, lastGenAttempts (state.js /
 *   generation.js), newRunStats (core/achievements.js), loadMeta,
 *   recordRun, storageGet, storageSet, storageRemove, SUSPEND_KEY,
 *   SUSPEND_BACKUP_KEY (defined here, Phase 7 WS-2)
 *   (platform/persistence.js), updateHUD (presentation/interface.js)
 *
 * Save/load round-trip for a run. serializeRun() returns a JSON string
 * {version:2, seed, rngState, floorNum, cols, rows, player, enemies,
 * items, grid, stairs, merchant, secretRoom, suspendId, gold, kills,
 * turnCount, relics, classId, difficultyId, traps, shrines, vaults,
 * fountains, lastReliefFloor, ...}; restoreRun(json) deep-validates
 * everything BEFORE mutating any game state (see _validateSave) and
 * restores transactionally from a temporary state object, returning
 * {ok:true} or {ok:false, reason} — corrupted JSON and unknown schema
 * versions fail cleanly and never throw. The RNG stream position
 * (RNG._state) is saved and restored, so the run continues
 * deterministically after a restore. UI wiring is Phase 7;
 * suspendRun() / resumeRun() are the proven primitives.
 * MC-047..053 + MC-070..072 (Wave 2, Step 2): serializeRun records
 * the run's difficulty (runDifficulty), the merchant, the secret
 * room, the dungeon dimensions and a per-suspend nonce; suspendRun
 * refuses non-durable writes; resumeRun consumes through a tombstone
 * protocol with verified deletion; hasSuspendedRun accepts a valid
 * backup. See the Save/load section below for the full notes.
 * MC-111 (2026-12-07): the suspend/resume contract is interruption-
 * consistent — suspendRun clears a same-fingerprint tombstone before
 * writing (a crash can no longer leave a fresh identical suspend
 * blocked by its own consumption marker), writes the PRIMARY first
 * and the backup second (the primary is the commit point, so a
 * newer backup can never shadow it), and never restores a
 * tombstoned save on a failed suspend; resumeRun refuses while a
 * run is live, records consumption in two phases (pending while the
 * restore runs, consumed once it has succeeded, so an interrupted
 * restore stays retryable), and keeps an in-process record of
 * consumed fingerprints so a duplicate resume is blocked even when
 * the keys could not be deleted.
 * MC-129/130 (2026-12-08): the dose residues (combat.js
 * mc9DoseSerialize / mc9DoseRestore / mc9DoseReset) ride in the save
 * as save.dose — validated by _validateSave (mc9DoseValidate),
 * restored transactionally by restoreRun, zeroed for dose-less
 * legacy saves, and reset by resetRun() for every new run.
 *
 * Phase 7 WS-2 (save v2, D-7.4/D-7.5): SERIAL_VERSION 1 -> 2.
 * serializeRun() now includes shrines, vaults, fountains and
 * lastReliefFloor (guarded with typeof: mysteries.js / pacing.js may be
 * absent in a partial harness boot). restoreRun() accepts v1 saves via
 * migration: the missing v2 fields default to empty arrays / 0 and the
 * restored run records migratedFrom:1 on runStats. suspendRun() writes
 * the primary SUSPEND_KEY first and the backup SUSPEND_BACKUP_KEY
 * second, then reads the primary back and validates it before
 * returning ok; resumeRun() falls back to the backup when the primary
 * is corrupt/unreadable, and deletes BOTH keys on a successful resume.
 * suspendRun() refuses unless gameState === "playing", so a suspend
 * can never become a checkpoint taken from the start / dead / won screens.
 */
"use strict";

var SERIAL_VERSION = 2;

/* Phase 7 WS-2 (D-7.5): backup key for the atomic suspend. Defined
 * here, not in persistence.js (WS-2 must not touch that file).
 * Guarded with typeof so a partial harness boot without persistence.js
 * never throws at load; in the full game SUSPEND_KEY is always defined
 * (persistence.js loads first) and this is SUSPEND_KEY + ".bak". */
var SUSPEND_BACKUP_KEY = (typeof SUSPEND_KEY !== "undefined" && typeof SUSPEND_KEY === "string" && SUSPEND_KEY)
  ? SUSPEND_KEY + ".bak" : null;

function _deepCopy(v){
  try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return null; }
}
function _now(){
  try{ if(typeof Date !== "undefined" && Date.now) return Date.now(); }catch(e){}
  return 0;
}

/* ---- Run statistics (per-run accumulator) ---- */
var runStats = null;
/* MC-109: exactly-once run finalization. endRun() records the run in
   meta (recordRun) and in the daily best; calling it twice — a second
   loseGame() from a chained death effect, a stray winGame() after a
   loss, a direct re-call — would double-count the run in lifetime
   totals. _runFinalized is set by the first endRun() and cleared by
   resetRunStats(), which resetRun() calls for every new run (and for a
   resumed run, which is a live run owed its own finalization). A repeat
   endRun() returns the cached first summary and records nothing. */
var _runFinalized = false;
var _runFinalSummary = null;
/* MC-111: interruption-consistency state for the suspend/resume
 * contract. _resumeInProgress is a re-entrancy guard (resumeRun is
 * synchronous, so this can only trip on a re-entrant call — e.g. a
 * callback fired from inside the restore — never on a normal click).
 * _consumedFingerprints records, for this process only, the save
 * fingerprints a successful resume has consumed: a duplicate resume
 * is blocked even when the suspend keys could not be deleted, and a
 * later suspend of the same state removes its fingerprint again (a
 * fresh suspend supersedes the consumption). A fresh process starts
 * with an empty record, so an interrupted restore stays retryable
 * after a relaunch — the stored tombstone phase decides there. */
var _resumeInProgress = false;
var _consumedFingerprints = {};
function resetRunStats(){
  _runFinalized = false;
  _runFinalSummary = null;
  if(typeof newRunStats === "function") runStats = newRunStats();
  else runStats = { kills:0, bossesSlain:0, eliteKills:0, floorsReached:1,
    wins:0, deaths:0, goldEarned:0, goldSpent:0, potionsDrunk:0,
    relicsFound:0, cursedRelicsFound:0, secretsFound:0, merchantBuys:0,
    trapsSurvived:0, loreFound:0, turns:0, classId:"knight", difficultyId:"wanderer",
    seed:0, nightmareWins:0,
    damageDealt:0, damageTaken:0, dodges:0, overheal:0,
    lastDamageSource:null,
    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 },
    // MC-075/076: same shape as newRunStats() (achievements.js) —
    // explicit daily identity + starting boon; see the note there.
    // dailyDateKey is NOT defaulted (stays undefined until stamped).
    // Fields sit AFTER classWins, mirroring newRunStats (the
    // mc-phase4-ws1 spec patch anchors on the lastDamageSource /
    // classWins adjacency).
    isDaily:false, startingBoonId:"none" };
}
resetRunStats();

/* Increment a numeric run-stats counter (no-op for unknown keys). */
function bumpStat(key, amount){
  if(!runStats || typeof runStats[key] !== "number") return;
  var n = (typeof amount === "number" && !isNaN(amount)) ? amount : 1;
  runStats[key] += n;
}

/* Snapshot of the current run: live globals (kills, gold, floor,
   turns, seed, class) merged over the event accumulator. Returns a
   plain object; safe to JSON-stringify and to hand to recordRun(). */
function runSummary(){
  var summary = _deepCopy(runStats) || {};
  try{ summary.seed = (typeof getRunSeed === "function") ? getRunSeed() : (summary.seed || 0); }catch(e){}
  try{ if(typeof floorNum === "number") summary.floorNum = floorNum; }catch(e){}
  try{
    if(typeof floorNum === "number" &&
       (typeof summary.floorsReached !== "number" || floorNum > summary.floorsReached))
      summary.floorsReached = floorNum;
  }catch(e){}
  try{ if(typeof kills === "number") summary.kills = kills; }catch(e){}
  try{ if(typeof gold === "number") summary.gold = gold; }catch(e){}
  try{ if(typeof turnCount === "number") summary.turns = turnCount; }catch(e){}
  try{ if(typeof totalPotionsDrunk === "number") summary.potionsDrunk = totalPotionsDrunk; }catch(e){}
  // MC-101: the dungeon layout (cols x rows) this run played on.
  // recordDailyResult() keys the daily best by date + layout, so a
  // portrait daily never competes with a landscape one.
  try{
    if(typeof COLS === "number" && typeof ROWS === "number")
      summary.layout = COLS + "x" + ROWS;
  }catch(e){}
  try{
    if(player && typeof player === "object"){
      if(typeof player.classId === "string") summary.classId = player.classId;
      if(player.relics && typeof player.relics.length === "number")
        summary.relicsFound = player.relics.length;
    }
  }catch(e){}
  summary.endedAt = _now();
  return summary;
}

/* Finish a run: mark win/loss in the accumulator, record the summary in
   meta (totals + capped runs list), and return the summary. A storage
   failure never breaks the end screen — recordRun is guarded.
   MC-109: exactly-once. A second call for the same run returns the
   cached first summary and records nothing (see _runFinalized above). */
function endRun(won){
  if(_runFinalized) return _runFinalSummary;
  if(!runStats) resetRunStats();
  if(won){
    runStats.wins = 1; runStats.deaths = 0;
    var cid = null;
    try{ cid = (player && player.classId) || runStats.classId; }catch(e){ cid = runStats.classId; }
    if(cid && runStats.classWins && typeof runStats.classWins[cid] === "number")
      runStats.classWins[cid] = 1;
    if(runStats.difficultyId === "nightmare") runStats.nightmareWins = 1;
  } else {
    runStats.wins = 0; runStats.deaths = 1;
  }
  var summary = runSummary();
  try{
    if(typeof recordRun === "function") recordRun(summary);
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: recordRun failed: " + e.message);
  }
  // Phase 4 WS-2: daily-best tracking. recordDailyResult() is a no-op
  // unless this run carries the explicit daily identity stamp
  // (MC-075: runStats.isDaily, set only by startDailyRun()) and
  // matches the fixed daily config (MC-076), so random and
  // custom-seeded runs never touch the daily best. Guarded like
  // recordRun: a storage failure never breaks the end screen.
  try{
    if(typeof recordDailyResult === "function") recordDailyResult(summary);
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: recordDailyResult failed: " + e.message);
  }
  // MC-076: a finished daily run restores the player's own
  // class/difficulty/boon selections (saved by startDailyRun). A
  // no-op for non-daily runs and when nothing was saved.
  try{
    if(typeof restoreDailySelections === "function") restoreDailySelections();
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: restoreDailySelections failed: " + e.message);
  }
  // MC-109: seal this run's finalization BEFORE returning, so any
  // re-entrant or later duplicate endRun() (a chained death effect, a
  // stray winGame() after a loss) hits the guard above and records
  // nothing. The summary is cached and returned verbatim on repeats.
  _runFinalized = true;
  _runFinalSummary = summary;
  return summary;
}

/* ---- Achievement event bridge ----
 * One call from each game hook: sync the run accumulator from the live
 * globals, build the merged (run + lifetime) stats, check the event,
 * persist any new unlocks, and remember them for the end screen.
 * Never throws; a failure here must never break the game loop. */
var lastNewAchievements = [];
function fireAchievementEvent(event){
  var newly = [];
  try{
    if(!runStats) resetRunStats();
    try{ if(typeof kills === "number") runStats.kills = kills; }catch(e){}
    try{ if(typeof turnCount === "number") runStats.turns = turnCount; }catch(e){}
    try{ if(typeof floorNum === "number" && floorNum > runStats.floorsReached) runStats.floorsReached = floorNum; }catch(e){}
    try{ if(typeof gold === "number") runStats.gold = gold; }catch(e){}
    try{ if(typeof totalPotionsDrunk === "number") runStats.potionsDrunk = totalPotionsDrunk; }catch(e){}
    if(typeof achievements === "undefined" || !achievements || typeof achievements.check !== "function") return newly;
    var totals = null;
    try{ if(typeof loadMeta === "function") totals = loadMeta().totals; }catch(e){}
    var stats = runStats;
    try{
      if(typeof mergeStats === "function") stats = mergeStats(runStats, totals);
    }catch(e){ stats = runStats; }
    newly = achievements.check(event, stats) || [];
    lastNewAchievements = newly.slice();
    for(var i=0;i<newly.length;i++){
      try{ if(typeof unlockAchievement === "function") unlockAchievement(newly[i]); }catch(e){}
    }
    // Phase 4 WS-5: re-evaluate starting-boon unlocks against the same
    // merged stats (live path) and the persisted unlocked set
    // (cross-session path). checkUnlocks() persists new flags in
    // meta.unlocks and announces them in the log; it never throws.
    try{ if(typeof checkUnlocks === "function") checkUnlocks(stats); }catch(e){}
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: fireAchievementEvent failed: " + e.message);
  }
  return newly;
}

/* ---- Save / load ----
 * MC-047..053 + MC-070..072 (Wave 2, Step 2): the save format is still
 * version 2 (no migration bump — v1 saves still migrate, v2 saves
 * still load); the changes are integrity, not shape:
 *  - MC-047/048: serializeRun records the RUN's difficulty
 *    (runDifficulty, not the start-screen selection) and restoreRun
 *    restores runDifficulty, so the multipliers follow the run.
 *  - MC-049/050: _validateSave is a deep structural + consistency
 *    validator (not object/array spot checks); restoreRun builds the
 *    whole next state in a temporary object and commits it only after
 *    every copy succeeds, so a failed restore leaves the live run
 *    byte-identical.
 *  - MC-051: suspendRun writes through storageSetDetailed and refuses
 *    a primary write that lands only in session memory.
 *  - MC-052: resume consumes the save through a tombstone protocol
 *    (SUSPEND_CONSUMED_KEY) + verified deletion; a deletion failure
 *    can no longer silently allow a duplicate resume.
 *  - MC-053: hasSuspendedRun accepts a valid, unconsumed backup.
 *  - MC-070: the merchant (identity, tile, stock incl. sold/rerolled
 *    state) is serialized and restored transactionally.
 *  - MC-071: the secret room (rect + found flag) is serialized and
 *    restored, so discovery fires exactly once per room.
 *  - MC-072: the dungeon dimensions (cols/rows) are stored explicitly
 *    and restored; legacy saves without them derive the dimensions
 *    from the saved grid. A portrait save resumes as 15x24 in a
 *    landscape window and vice versa — rotation never regenerates. */
function _isNum(v){ return typeof v === "number" && !isNaN(v); }
function _vInt(v, min, max){
  return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= min && v <= max;
}
function _vNum(v, min){ return typeof v === "number" && isFinite(v) && v >= min; }
/* Float-tolerant range check (MC-094): relic bonuses are decimal
 * sums (0.10 + 0.15 ...), so exact == comparisons would false-reject
 * legitimate values over float dust. */
var _EPS = 1e-9;
function _vRange(v, min, max){
  return typeof v === "number" && isFinite(v) && v >= min - _EPS && v <= max + _EPS;
}
function _vBool(v){ return typeof v === "boolean"; }

/* Per-suspend id (MC-052). CONTENT-DERIVED, not random: a djb2 hash
 * of the save JSON (without the id itself) plus its length, so two
 * serializations of the identical run state produce byte-identical
 * output — the determinism property WS-6 C6 / WS-2 B7 assert. A
 * random nonce broke that property (every serialize differed).
 * Content-derived is safe for the tombstone: the id identifies this
 * exact state, which is precisely what the tombstone must block; a
 * resume followed by an immediate re-suspend of the same state
 * reproduces the same id, but suspendRun clears the tombstone on
 * success, so the fresh save is never falsely blocked. Legacy saves
 * have no id; their fingerprint falls back to a hash of the exact
 * save bytes. No RNG is consumed here (Math.random is not used). */
function _contentSuspendId(save){
  var h = 5381;
  var s = "";
  try{ s = JSON.stringify(save); }catch(e){ s = ""; }
  for(var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return "c" + h.toString(36) + "-" + s.length.toString(36);
}
function _saveFingerprint(json, parsed){
  if(parsed && typeof parsed.suspendId === "string" && parsed.suspendId)
    return "id:" + parsed.suspendId;
  var h = 5381;
  for(var i = 0; i < json.length; i++) h = ((h << 5) + h + json.charCodeAt(i)) >>> 0;
  return "legacy:" + h + ":" + json.length;
}
/* The consumed-save tombstone (MC-052): { fingerprint, consumedAt }.
 * Written (durable when the storage layer allows) BEFORE the suspend
 * keys are deleted, so a crash or a deletion failure between the two
 * deletes can never resurrect the run. A later suspend clears it. */
var SUSPEND_CONSUMED_KEY = (typeof SUSPEND_KEY !== "undefined" && typeof SUSPEND_KEY === "string" && SUSPEND_KEY)
  ? SUSPEND_KEY + ".consumed" : null;
function _readTombstone(){
  try{
    var entry = _readTombstoneEntry();
    return entry ? entry.fingerprint : null;
  }catch(e){ return null; }
}
/* MC-111: read the tombstone as { fingerprint, phase }. Phase is
 * "pending" while a restore is running and "consumed" once it has
 * succeeded. A tombstone written before this change carries no phase
 * and is treated as "consumed" (the old behaviour is preserved for
 * it); only a "pending" tombstone — written by the current code and
 * left behind by a crash during the restore — is retryable. */
function _readTombstoneEntry(){
  try{
    if(typeof storageGet !== "function" || !SUSPEND_CONSUMED_KEY) return null;
    var raw = storageGet(SUSPEND_CONSUMED_KEY);
    if(raw === null || raw === undefined) return null;
    var t = JSON.parse(raw);
    if(t && typeof t.fingerprint === "string")
      return { fingerprint: t.fingerprint,
        phase: (typeof t.phase === "string") ? t.phase : "consumed" };
  }catch(e){}
  return null;
}
function _writeTombstone(fp, phase){
  try{
    if(!SUSPEND_CONSUMED_KEY) return false;
    var payload = JSON.stringify({ fingerprint: fp, consumedAt: _now(),
      phase: (typeof phase === "string") ? phase : "consumed" });
    if(typeof storageSetDetailed === "function"){
      // MC-051 applies here too: a tombstone that only reached
      // session memory is NOT a recorded consumption — a process
      // restart would resurrect the save. Only a durable write counts.
      var r = storageSetDetailed(SUSPEND_CONSUMED_KEY, payload);
      return !!(r && r.ok && r.durable);
    }
    if(typeof storageSet === "function") return !!storageSet(SUSPEND_CONSUMED_KEY, payload);
  }catch(e){}
  return false;
}
function _clearTombstone(){
  try{
    if(typeof storageRemove === "function" && SUSPEND_CONSUMED_KEY)
      storageRemove(SUSPEND_CONSUMED_KEY);
  }catch(e){}
}
/* Delete one suspend key and VERIFY it is gone by reading back
 * (MC-052). A removeItem that threw — or silently no-opped — leaves
 * the durable copy in place, and storageGet reports it, so this
 * returns false instead of the old blind true. */
function _deleteSuspendKeyVerified(key){
  if(!key) return true;
  try{ if(typeof storageRemove === "function") storageRemove(key); }catch(e){}
  try{
    if(typeof storageGet !== "function") return false;
    var left = storageGet(key);
    return left === null || left === undefined;
  }catch(e){ return false; }
}
/* MC-085: the old _consumeSave() helper (tombstone + deletes, called
 * AFTER restoreRun) is deleted. Its "failed" result was merely
 * reported while the resume still returned ok:true — the run was
 * live with the keys on disk and no tombstone, so the same save
 * could be resumed again. Consumption is now recorded in
 * _tryCandidate BEFORE restoreRun mutates anything (see there); the
 * deletion half lives there too, after the restore. */
/* Is this stored JSON a resumable, not-yet-consumed save? Used by
 * hasSuspendedRun (MC-053): a candidate must parse, validate, and
 * not match the consumed tombstone — a present-but-corrupt key alone
 * never offers Continue. `tomb` is a tombstone entry
 * { fingerprint, phase } (or a legacy bare fingerprint string, which
 * counts as "consumed"). A "pending" tombstone — an interrupted
 * restore — does NOT block its candidate: the save was never entered
 * and stays retryable. A fingerprint consumed in this process (see
 * _consumedFingerprints) is never resumable, even when its keys
 * could not be deleted. */
function _candidateResumable(json, tomb){
  var parsed = null;
  try{ parsed = JSON.parse(json); }catch(e){ return false; }
  var fp = null;
  try{ fp = _saveFingerprint(json, parsed); }catch(e){ return false; }
  if(fp && _consumedFingerprints[fp]) return false;
  if(tomb){
    var tombFp = (typeof tomb === "object") ? tomb.fingerprint : tomb;
    var tombPhase = (typeof tomb === "object")
      ? (tomb.phase || "consumed") : "consumed";
    if(tombFp && fp === tombFp && tombPhase !== "pending") return false;
  }
  try{ return _validateSave(parsed) === null; }catch(e){ return false; }
}

function serializeRun(){
  var playerCopy = _deepCopy(player);
  var enemiesCopy = _deepCopy(enemies);
  var itemsCopy = _deepCopy(items);
  var gridCopy = _deepCopy(grid);
  var stairsCopy = (typeof stairs === "undefined" || stairs === null) ? null : _deepCopy(stairs);
  var trapsCopy = [];
  try{ if(typeof traps !== "undefined" && traps) trapsCopy = _deepCopy(traps) || []; }catch(e){}
  if(playerCopy === null || enemiesCopy === null || itemsCopy === null || gridCopy === null) return null;
  // MC-070: the merchant is part of the run state, not scenery. A null
  // merchant (non-merchant floor) serialises as null; a live merchant
  // carries its tile + full stock (sold flags and rerolled offers are
  // IN the stock entries, so buying/rerolling survives a resume).
  // A copy failure fails the serialise rather than silently dropping
  // the merchant — a suspend must never claim a merchant floor while
  // saving a merchant-less run.
  var merchantCopy = null;
  try{
    if(typeof merchant !== "undefined" && merchant){
      merchantCopy = _deepCopy(merchant);
      if(merchantCopy === null) return null;
    }
  }catch(e){ return null; }
  // MC-071: the secret room (rect + found flag) is part of the run
  // state. Without it a discovered room re-fires its reward on resume
  // and an undiscovered room is lost entirely.
  var secretRoomCopy = null;
  try{
    if(typeof secretRoom !== "undefined" && secretRoom){
      secretRoomCopy = _deepCopy(secretRoom);
      if(secretRoomCopy === null) return null;
    }
  }catch(e){ return null; }
  // Phase 7 WS-2 (D-7.4): v2 feature state. Guarded with typeof:
  // mysteries.js / pacing.js may be absent in a partial harness boot,
  // in which case the fields default to empty / 0 (never undefined,
  // so a v2 save always carries all four fields).
  var shrinesCopy = [];
  try{ if(typeof shrines !== "undefined" && shrines) shrinesCopy = _deepCopy(shrines) || []; }catch(e){}
  var vaultsCopy = [];
  try{ if(typeof vaults !== "undefined" && vaults) vaultsCopy = _deepCopy(vaults) || []; }catch(e){}
  var fountainsCopy = [];
  try{ if(typeof fountains !== "undefined" && fountains) fountainsCopy = _deepCopy(fountains) || []; }catch(e){}
  var reliefFloor = 0;
  try{ if(typeof lastReliefFloor !== "undefined" && _isNum(lastReliefFloor)) reliefFloor = lastReliefFloor; }catch(e){}
  // MC-072: dungeon dimensions, explicitly. Legacy saves have neither
  // field; the restore derives them from the grid instead.
  var cols = 0, rows = 0;
  try{
    if(typeof COLS === "number" && COLS) cols = COLS;
    else if(gridCopy.length && gridCopy[0]) cols = gridCopy[0].length;
    if(typeof ROWS === "number" && ROWS) rows = ROWS;
    else rows = gridCopy.length;
  }catch(e){}
  var save = {
    version:SERIAL_VERSION,
    seed:(typeof getRunSeed === "function") ? getRunSeed() : 0,
    rngState:(typeof RNG !== "undefined" && RNG) ? RNG._state : 0,
    floorNum:floorNum,
    cols:cols,
    rows:rows,
    player:playerCopy,
    enemies:enemiesCopy,
    items:itemsCopy,
    grid:gridCopy,
    stairs:stairsCopy,
    merchant:merchantCopy,
    secretRoom:secretRoomCopy,
    gold:gold,
    kills:kills,
    turnCount:turnCount,
    relics:(player && player.relics) ? _deepCopy(player.relics) || [] : [],
    classId:(player && player.classId) ? player.classId : (runStats ? runStats.classId : "knight"),
    // MC-047/048: the RUN's difficulty is authoritative here, not the
    // start-screen selection. A Nightmare run suspended while Delver
    // is selected must still say "nightmare" in the save.
    difficultyId:(typeof runDifficulty === "string" && runDifficulty)
      ? runDifficulty : (runStats ? runStats.difficultyId : "wanderer"),
    traps:trapsCopy,
    shrines:shrinesCopy,
    vaults:vaultsCopy,
    fountains:fountainsCopy,
    lastReliefFloor:reliefFloor,
    gameState:gameState,
    floats:_deepCopy(floats) || [],
    messages:_deepCopy(messages) || [],
    totalPotionsDrunk:totalPotionsDrunk,
    genPotionsPlaced:genPotionsPlaced,
    genPotionsBefore:genPotionsBefore,
    genDrunkBefore:genDrunkBefore,
    genWeaponDueIdx:genWeaponDueIdx,
    lastGenAttempts:lastGenAttempts,
    // MC-129/130: the dose residues are run state (see combat.js
    // mc9DoseSerialize). Guarded: combat.js may be absent in a
    // partial harness boot, in which case the field is undefined
    // and JSON drops it — a dose-less save, which restores to zeros.
    dose:(typeof mc9DoseSerialize === "function") ? mc9DoseSerialize() : undefined,
    stats:_deepCopy(runStats) || null
  };
  // Content-derived suspend id (MC-052): computed from the finished
  // save object, so identical states serialize identically.
  save.suspendId = _contentSuspendId(save);
  try{ return JSON.stringify(save); }catch(e){ return null; }
}

/* MC-099 — validate the relic retirement receipts (player.relicDeltas)
 * against the carried relics and the relic table. A receipt is the
 * apply-time record of exactly what one relic application added, so a
 * legitimate receipt obeys three rules:
 *   1. Its key is a relic the player actually carries (a receipt for
 *      a relic that is not carried can only be corruption — or a
 *      stale entry for a retired relic, which applyRelic deletes).
 *   2. Its fields are relic effect fields only (RELIC_EFFECT_FIELDS).
 *      A receipt naming gold, weaponIdx or any other stat can never
 *      be legitimate — _removeRelicEffect ignores such fields, but
 *      the save is still corrupt and must fail here, not silently.
 *   3. Its deltas match the relic's table-derived effect. The
 *      non-HP fields always equal the table delta exactly (a relic
 *      apply() is plain += / -= on those fields). The HP fields may
 *      deviate ONLY by the _loseMaxHp clamp: a cursed relic taken
 *      while hurt loses less current HP than the full-health table
 *      delta (e.g. Blood Pact at 5 HP: hp delta 0, table -10), so a
 *      negative HP delta must lie in [tableDelta, 0] and a
 *      non-negative one must equal the table delta.
 * A missing receipts map is a pre-fix save (allowed; retirement falls
 * back to the table delta). When the table helpers are absent (partial
 * harness boot) the check degrades to rules 1+2 plus a per-relic
 * envelope on each delta (the largest single application of that
 * field by any relic) — never to a false rejection. Returns null when
 * valid, else a reason. */
var _RECEIPT_FIELD_ENVELOPE = {
  bonusMaxHp: [-10, 14], maxhp: [-10, 14], hp: [-10, 14],
  bonusAtk: [0, 5], potionBonus: [0, 10], goldMult: [0, 0.75],
  critChance: [0, 0.15], dodgeChance: [-0.15, 0.15],
  lifesteal: [0, 0.20], thorns: [0, 5]
};
function _validateRelicDeltas(p){
  var map = p.relicDeltas;
  if(!map || typeof map !== "object" || Array.isArray(map)) return "invalid player relicDeltas";
  var carried = Array.isArray(p.relics) ? p.relics : [];
  var effectFields = (typeof RELIC_EFFECT_FIELDS !== "undefined" && RELIC_EFFECT_FIELDS) ?
    RELIC_EFFECT_FIELDS :
    ["bonusMaxHp", "maxhp", "hp", "bonusAtk", "potionBonus", "goldMult",
     "critChance", "dodgeChance", "lifesteal", "thorns"];
  for(var id in map){
    if(carried.indexOf(id) === -1) return "relic receipt for a relic not carried: " + id;
    var receipt = map[id];
    if(!receipt || typeof receipt !== "object" || Array.isArray(receipt))
      return "invalid relic receipt for " + id;
    var table = null;
    try{
      if(typeof _relicEffectDelta === "function") table = _relicEffectDelta(id);
    }catch(e){ table = null; }
    for(var f in receipt){
      if(effectFields.indexOf(f) === -1)
        return "relic receipt for " + id + " modifies unrelated stat: " + f;
      var dv = receipt[f];
      if(typeof dv !== "number" || !isFinite(dv))
        return "invalid relic receipt delta for " + id + "." + f + ": " + dv;
      if(table){
        var tv = table[f];
        if(typeof tv !== "number") tv = 0;
        if(f === "hp" || f === "maxhp"){
          // HP fields: the clamp may shrink a loss, never grow it.
          if(tv >= 0){
            if(Math.abs(dv - tv) > _EPS)
              return "relic receipt for " + id + " has wrong " + f + " delta: " + dv + " (table: " + tv + ")";
          } else if(dv < tv - _EPS || dv > 0 + _EPS){
            return "relic receipt for " + id + " has impossible " + f + " delta: " + dv + " (table: " + tv + ")";
          }
        } else if(Math.abs(dv - tv) > _EPS){
          return "relic receipt for " + id + " has wrong " + f + " delta: " + dv + " (table: " + tv + ")";
        }
      } else {
        var env = _RECEIPT_FIELD_ENVELOPE[f];
        if(env && !_vRange(dv, env[0], env[1]))
          return "relic receipt for " + id + " has out-of-range " + f + " delta: " + dv;
      }
    }
  }
  return null;
}

/* _validateMilestoneBoons(p, save) — §4.5 M1 (MC-112) exact-ledger
 * check for the Boss Milestone Boons. A missing pair is a
 * pre-milestone save (the caller only invokes this when at least one
 * field is present); a present ledger must satisfy, all at once:
 *   1. Both fields present together, well-typed (integers except
 *      lifesteal, which is a 0.05-step float).
 *   2. Claimed floors ⊆ {5, 10, 15, 20}, sorted ascending, unique.
 *   3. Every claimed floor < the save's floorNum — the boss kill
 *      descends synchronously (onBossKilled), so no suspendable state
 *      can hold a claim for its own floor.
 *   4. milestoneBonus equals the deterministic table sum for the
 *      claimed floors at the save's difficulty (milestoneBonusFor) —
 *      exact, like the relic receipts. A tampered ledger can never
 *      validate, and a legitimate ledger can never fail it.
 *   5. (MC-127) Every claimed floor < save.stats.floorsReached when
 *      that history is present — the claim must agree with the
 *      recorded progression history, not just with floorNum (which a
 *      tampered save can inflate on its own). A boss kill descends
 *      immediately, so claiming F requires having reached F+1.
 *      Saves without stats degrade to rules 3+4, never to a false
 *      rejection. bossesSlain is DELIBERATELY not gated: the
 *      sanctioned killBossAt model drives onBossKilled without
 *      resolveKill, so a harness-legitimate save can hold claims
 *      with bossesSlain 0 (see tests/harness/mc9-mc126-127.cjs
 *      127-B) — gating on it would break the validator's own promise
 *      that a legitimate ledger can never fail it.
 *   6. (MC-127) The difficulty for rule 4 is save.difficultyId,
 *      falling back to save.stats.difficultyId (the same fallback
 *      the boss-stat check already uses) — a save whose top-level
 *      difficulty is missing must not degrade to the loose envelope
 *      check while its stats still name the difficulty.
 * Without the milestone table (partial harness boot) the check
 * degrades to the per-field envelope (the largest total any
 * difficulty can grant) — never to a false rejection.
 * Returns null when valid, else a reason. */
var _MILESTONE_BONUS_ENVELOPE = { atk: [0, 8], maxHp: [0, 24],
  potionBonus: [0, 5], thorns: [0, 2], lifesteal: [0, 0.05] };
function _validateMilestoneBoons(p, save){
  var claimed = p.milestoneBoons, bonus = p.milestoneBonus;
  if(claimed === undefined || bonus === undefined)
    return "milestone ledger incomplete: milestoneBoons and milestoneBonus must be present together";
  if(!Array.isArray(claimed)) return "invalid player milestoneBoons";
  if(!bonus || typeof bonus !== "object" || Array.isArray(bonus))
    return "invalid player milestoneBonus";
  var fields = ["atk", "maxHp", "potionBonus", "thorns", "lifesteal"];
  for(var fi = 0; fi < fields.length; fi++){
    var fv = bonus[fields[fi]];
    if(typeof fv !== "number" || !isFinite(fv))
      return "invalid player milestoneBonus." + fields[fi] + ": " + fv;
    if(fields[fi] !== "lifesteal" && Math.floor(fv) !== fv)
      return "invalid player milestoneBonus." + fields[fi] + " (not an integer): " + fv;
  }
  var seen = {};
  var prev = -1;
  for(var ci = 0; ci < claimed.length; ci++){
    var fl = claimed[ci];
    if(typeof fl !== "number" || [5, 10, 15, 20].indexOf(fl) === -1)
      return "invalid claimed milestone floor: " + fl;
    if(seen[fl]) return "duplicated milestone claim: " + fl;
    seen[fl] = true;
    if(fl <= prev) return "milestone claims not in ascending order";
    prev = fl;
    if(save && typeof save.floorNum === "number" && fl >= save.floorNum)
      return "milestone floor " + fl + " claimed before reaching it (floor " + save.floorNum + ")";
    // MC-127 rule 5: the claim must agree with the recorded
    // progression history, not just with floorNum.
    if(save && save.stats && typeof save.stats.floorsReached === "number" && fl >= save.stats.floorsReached)
      return "milestone floor " + fl + " claimed but progression history reaches only floor " + save.stats.floorsReached;
  }
  // MC-127 rule 6: the difficulty for the exact-sum check is the
  // save's difficulty, falling back to the stats difficulty.
  var _milestoneDiff = (save && typeof save.difficultyId === "string") ? save.difficultyId
    : (save && save.stats && typeof save.stats.difficultyId === "string") ? save.stats.difficultyId : null;
  if(typeof milestoneBonusFor === "function" && _milestoneDiff){
    var expected = null;
    try{ expected = milestoneBonusFor(claimed, _milestoneDiff); }catch(e){ expected = null; }
    if(expected){
      for(var ei = 0; ei < fields.length; ei++){
        var ef = fields[ei];
        if(Math.abs(bonus[ef] - expected[ef]) > _EPS)
          return "milestoneBonus." + ef + " mismatch: " + bonus[ef] +
            " (table sum for claimed floors: " + expected[ef] + ")";
      }
      return null;
    }
  }
  for(var vi = 0; vi < fields.length; vi++){
    var vf = fields[vi], env = _MILESTONE_BONUS_ENVELOPE[vf];
    if(env && !_vRange(bonus[vf], env[0], env[1]))
      return "milestoneBonus." + vf + " out of range: " + bonus[vf];
  }
  return null;
}

/* Validate a parsed save object without touching game state. Returns
   null when valid, else a human-readable reason. Accepts version 1
   (migration: the v2 fields are optional and default on restore) and
   version 2 (the v2 fields are required and must be well-typed);
   any other version fails.
   MC-049/050: this is a DEEP validator now. Every field the restore
   will trust is range/type/registry-checked against the save's OWN
   grid dimensions (never the current boot's COLS/ROWS — a portrait
   save validates in a landscape boot), and the dungeon's internal
   consistency is checked: player/stairs/merchant on floor tiles,
   stairs null exactly on boss floors, and every floor tile
   reachable from the player. Occupancy IS enforced (MC-096): every
   enemy and item on a floor tile, no overlap with the player / stairs
   / merchant / each other — except enemy-on-item, which stays legal
   because enemies move through freeTile(), which does not exclude
   items, so a mid-run save can legitimately hold an enemy standing
   on a potion or weapon. The potion/weapon accounting formulae are
   generation-time invariants that legitimate mid-run saves can
   violate (shrine potion payments bypass totalPotionsDrunk), so
   they stay enforced at generation only (see the note at the end
   of this function).
   Unknown registries (partial harness boot without enemies.js etc.)
   degrade to type-only checks — never to a false rejection.
   MC-094..097 (Dec 6 addendum): the bonus fields use domain-specific
   ranges (cursed relics may be negative); boss floors must hold
   exactly one boss of the floor's type with exactly the scaled table
   stats; enemy/item occupancy is enforced (floor tile, no overlap
   with the player / stairs / merchant / each other) EXCEPT enemy-on-
   item, which stays legal: enemies move through freeTile(), which
   does not exclude items, so a mid-run save can legitimately hold an
   enemy standing on a potion or weapon. Merchant stock is checked
   against the builders' exact contracts (slot types, bundle qty,
   price formulae, sold-entry shape). The potion-accounting and
   due-weapon checks from validateFloor() are still NOT repeated here:
   they are generation-time invariants, and legitimate mid-run saves
   can violate them (a shrine payment consumes a potion WITHOUT
   incrementing totalPotionsDrunk, so placed != on-floor +
   carried-delta + drunk-delta after any shrine purchase — and the
   Phase 7 regression fixtures stage saves with cleared items while
   genWeaponDueIdx persists). Re-checking those formulae at restore
   would reject real saves. Accounting stays enforced at generation
   by validateFloor(). */
function _validateSave(save){
  try{
    if(!save || typeof save !== "object" || Array.isArray(save)) return "save is not an object";
    if(save.version !== 1 && save.version !== SERIAL_VERSION) return "unsupported version: " + save.version;
    if(!_vInt(save.seed, 1, 4294967295)) return "missing/invalid seed";
    // rngState is NOT a uint32: RNG.next() adds 0x6D2B79F5 to _state
    // on every call without masking, so a live run's _state grows
    // past 2^32 within a few draws (a real run reads ~3e11 here).
    // It stays an exact integer only below 2^53, which is the bound.
    if(save.rngState !== undefined && !_vInt(save.rngState, 0, 9007199254740991)) return "invalid rngState: " + save.rngState;
    if(!_vInt(save.floorNum, 1, 25)) return "invalid floorNum: " + save.floorNum;
    if(save.difficultyId !== undefined){
      if(typeof save.difficultyId !== "string" || !getDifficulty || getDifficulty(save.difficultyId).id !== save.difficultyId)
        return "invalid difficultyId: " + save.difficultyId;
    }
    if(save.classId !== undefined){
      if(typeof save.classId !== "string" || (typeof getClass === "function" && !getClass(save.classId)))
        return "invalid classId: " + save.classId;
    }
    if(save.gameState !== undefined && save.gameState !== "playing") return "cannot restore a finished run (gameState: " + save.gameState + ")";
    // ---- grid: rectangular, known tile values, sane dimensions ----
    if(!Array.isArray(save.grid) || save.grid.length === 0) return "missing/invalid grid";
    var rows = save.grid.length;
    if(rows < 10 || rows > 40) return "invalid grid height: " + rows;
    if(!Array.isArray(save.grid[0]) || save.grid[0].length === 0) return "missing/invalid grid row 0";
    var cols = save.grid[0].length;
    if(cols < 10 || cols > 40) return "invalid grid width: " + cols;
    for(var y = 0; y < rows; y++){
      if(!Array.isArray(save.grid[y])) return "grid row " + y + " is not an array";
      if(save.grid[y].length !== cols) return "grid row " + y + " has wrong length (ragged grid)";
      for(var x = 0; x < cols; x++){
        var t = save.grid[y][x];
        if(t !== 0 && t !== 1) return "invalid tile value at " + x + "," + y + ": " + t;
      }
    }
    // MC-072: explicit dimensions, when present, must agree with the grid.
    if(save.cols !== undefined && (!_vInt(save.cols, 10, 40) || save.cols !== cols))
      return "cols mismatch grid: " + save.cols + " vs " + cols;
    if(save.rows !== undefined && (!_vInt(save.rows, 10, 40) || save.rows !== rows))
      return "rows mismatch grid: " + save.rows + " vs " + rows;
    function _inBounds(px, py){ return _vInt(px, 0, cols - 1) && _vInt(py, 0, rows - 1); }
    function _isFloorTile(px, py){
      return _inBounds(px, py) && (typeof TILE_FLOOR === "undefined" || save.grid[py][px] === TILE_FLOOR);
    }
    // ---- player ----
    if(!save.player || typeof save.player !== "object") return "missing player";
    var p = save.player;
    if(!_inBounds(p.x, p.y)) return "player out of bounds: " + p.x + "," + p.y;
    if(!_isFloorTile(p.x, p.y)) return "player is not on a floor tile";
    if(!_vInt(p.hp, 1, 500) || !_vInt(p.maxhp, 1, 500)) return "invalid player hp/maxhp: " + p.hp + "/" + p.maxhp;
    if(p.hp > p.maxhp) return "player hp exceeds maxhp: " + p.hp + "/" + p.maxhp;
    if(p.weaponIdx !== undefined){
      if(typeof WEAPONS !== "undefined" && WEAPONS && !_vInt(p.weaponIdx, 0, WEAPONS.length - 1))
        return "invalid player weaponIdx: " + p.weaponIdx;
      else if(!_vInt(p.weaponIdx, 0, 999)) return "invalid player weaponIdx: " + p.weaponIdx;
    }
    // MC-098: potions are capped by the single canonical POTION_MAX
    // (config.js) — the same cap every acquisition site enforces.
    var potionMax = (typeof POTION_MAX === "number") ? POTION_MAX : 99;
    if(p.potions !== undefined && !_vInt(p.potions, 0, potionMax)) return "invalid player potions: " + p.potions;
    if(p.classId !== undefined && typeof getClass === "function" && !getClass(p.classId))
      return "invalid player classId: " + p.classId;
    if(save.classId !== undefined && p.classId !== undefined && p.classId !== save.classId)
      return "player classId disagrees with save classId";
    if(p.relics !== undefined){
      if(!Array.isArray(p.relics)) return "invalid player relics";
      var maxRelics = (typeof RELIC_MAX === "number") ? RELIC_MAX : 8;
      if(p.relics.length > maxRelics) return "too many player relics: " + p.relics.length;
      var seenRelics = {};
      for(var ri = 0; ri < p.relics.length; ri++){
        var rid = p.relics[ri];
        if(typeof rid !== "string") return "invalid relic id: " + rid;
        if(typeof getRelic === "function" && !getRelic(rid)) return "unknown relic id: " + rid;
        if(seenRelics[rid]) return "duplicated relic id: " + rid;
        seenRelics[rid] = true;
      }
      if(p.unidentifiedRelics !== undefined){
        if(!Array.isArray(p.unidentifiedRelics)) return "invalid unidentifiedRelics";
        for(var ui = 0; ui < p.unidentifiedRelics.length; ui++){
          var uid = p.unidentifiedRelics[ui];
          if(typeof uid !== "string" || (typeof getRelic === "function" && !getRelic(uid)))
            return "unknown unidentified relic id: " + uid;
          if(seenRelics[uid] !== true) return "unidentified relic not carried: " + uid;
        }
      }
    }
    if(save.relics !== undefined){
      if(!Array.isArray(save.relics)) return "invalid save relics";
      if(p.relics !== undefined && JSON.stringify(save.relics) !== JSON.stringify(p.relics))
        return "save relics disagree with player relics";
    }
    if(p.consumables !== undefined){
      var cons = p.consumables;
      if(!cons || typeof cons !== "object") return "invalid player consumables";
      var ckeys = ["bomb", "bandage", "smoke"];
      // MC-098: the single canonical CONSUMABLE_MAX (config.js).
      var consumableMax = (typeof CONSUMABLE_MAX === "number") ? CONSUMABLE_MAX : 99;
      for(var ci = 0; ci < ckeys.length; ci++)
        if(!_vInt(cons[ckeys[ci]], 0, consumableMax)) return "invalid consumable " + ckeys[ci] + ": " + cons[ckeys[ci]];
    }
    if(p.flash !== undefined && !_vNum(p.flash, 0)) return "invalid player flash";
    /* MC-094 — DOMAIN-SPECIFIC bonus validation. The old universal
     * nonnegative rule rejected legitimate cursed relics (Blood Pact
     * -10 max HP, Idol of Greed -10% dodge, Brittle Charm -6 max HP,
     * Heavy Crown -15% dodge). Each field is now checked against the
     * exact envelope its own effect sources can produce:
     *   Relic-only extremes, summed over the 36-relic table
     *   (harness J6 recomputes them live from RELICS):
     *     bonusMaxHp [-16, 62]  bonusAtk [0, 18]  potionBonus [0, 34]
     *     goldMult [1, 3.4]     critChance [0, 0.55]
     *     dodgeChance [-0.25, 0.45]  lifesteal [0, 0.57]  thorns [0, 14]
     *   Non-relic modifiers (frozen design) widen three envelopes:
     *     Iron Constitution boon: +4 bonusMaxHp, once per run.
     *     Ember Shrine: +2 bonusAtk per use, at most one shrine per
     *       floor, so at most floorNum uses.
     *     Blood Shrine: -8 bonusMaxHp and +0.10 lifesteal per use,
     *       likewise at most floorNum uses.
     *     Boss Milestone Boons (§4.5 M1): +16 / +20 / +24 bonusMaxHp
     *       (Delver / Wanderer / Nightmare totals), applied via
     *       _gainMaxHp so they ride bonusMaxHp; the envelope covers
     *       the largest total (+24).
     *   No effect ever takes a field outside its envelope, so a value
     * outside it is corruption, not gameplay. Shrine-use history is
     * not recorded in the save, so the shrine allowance is per-floor
     * (the tightest bound the save can prove); the relic part stays
     * exact. Class fields are not relic fields at all: they must equal
     * the class's own values (resetRun is their only writer). */
    var shrineUses = save.floorNum; // at most one shrine per floor visited
    var bonusRanges = {
      bonusMaxHp: [-16 - 8 * shrineUses, 62 + 4 + 24],
      bonusAtk: [0, 18 + 2 * shrineUses],
      potionBonus: [0, 34],
      goldMult: [1, 3.4],
      critChance: [0, 0.55],
      dodgeChance: [-0.25, 0.45],
      lifesteal: [0, 0.57 + 0.10 * shrineUses],
      thorns: [0, 14]
    };
    for(var bk in bonusRanges){
      if(p[bk] !== undefined && !_vRange(p[bk], bonusRanges[bk][0], bonusRanges[bk][1]))
        return "invalid player " + bk + ": " + p[bk];
    }
    // Class bonuses must be exactly the class's values (their only
    // writer is resetRun). With no class table (partial boot) fall
    // back to the per-class ranges: atk [0,2], crit [0,0.20],
    // dodge [0,0.10].
    var classRanges = { classAtkBonus: [0, 2], classCritBonus: [0, 0.20], classDodgeBonus: [0, 0.10] };
    for(var ck in classRanges){
      if(p[ck] === undefined) continue;
      var classVal = null;
      try{
        if(typeof getClass === "function" && p.classId !== undefined && getClass(p.classId)){
          if(ck === "classAtkBonus" && typeof classBonusAtk === "function")
            classVal = classBonusAtk(p.classId);
          else if(ck === "classCritBonus" && typeof classCritChance === "function")
            classVal = classCritChance(p.classId);
          else if(ck === "classDodgeBonus" && typeof classDodgeChance === "function")
            classVal = classDodgeChance(p.classId);
        }
      }catch(e){ classVal = null; }
      if(classVal !== null){
        if(!_vRange(p[ck], classVal, classVal))
          return "invalid player " + ck + ": " + p[ck] + " (class " + p.classId + " grants " + classVal + ")";
      } else if(!_vRange(p[ck], classRanges[ck][0], classRanges[ck][1])){
        return "invalid player " + ck + ": " + p[ck];
      }
    }
    // MC-099: relic retirement receipts (player.relicDeltas) are
    // validated against the carried relics and the relic table — see
    // _validateRelicDeltas below. A missing map is a pre-fix save
    // (retirement falls back to the table delta); a present map must
    // be exact. */
    if(p.relicDeltas !== undefined){
      var rdErr = _validateRelicDeltas(p);
      if(rdErr) return rdErr;
    }
    // §4.4: a pending relic offer (player.pendingRelicOffer) rides in
    // the save on the player object — validate it like the receipts:
    // a known relic id, a legal source, a nonnegative price, a boolean
    // flag, and an offered id the player does not already carry (the
    // offer seam refuses duplicates, so a carried id here is corrupt).
    // null / missing is a run with no offer pending (pre-choice saves).
    if(p.pendingRelicOffer !== undefined && p.pendingRelicOffer !== null){
      var _po = p.pendingRelicOffer;
      if(!_po || typeof _po !== "object" || Array.isArray(_po))
        return "invalid player pendingRelicOffer";
      if(typeof _po.id !== "string" || (typeof getRelic === "function" && !getRelic(_po.id)))
        return "unknown pending relic offer id: " + _po.id;
      if(["field", "elite", "shrine", "merchant"].indexOf(_po.source) === -1)
        return "invalid pending relic offer source: " + _po.source;
      if(typeof _po.price !== "number" || !isFinite(_po.price) || _po.price < 0)
        return "invalid pending relic offer price: " + _po.price;
      if(typeof _po.unidentified !== "boolean")
        return "invalid pending relic offer unidentified flag";
      // MC-123: the escrow flag rides in the offer (a merchant relic
      // bought at the cap is paid for only on accept). Absent is a
      // pre-escrow offer (allowed); present must be a boolean.
      if(_po.escrow !== undefined && typeof _po.escrow !== "boolean")
        return "invalid pending relic offer escrow flag";
      if(Array.isArray(p.relics) && p.relics.indexOf(_po.id) !== -1)
        return "pending relic offer duplicates a carried relic: " + _po.id;
    }
    // MC-119: the deferred tile-entry step (player.deferredTileEntry)
    // rides in the save on the player object, with the offer it belongs
    // to — validate it like the offer: an in-bounds tile, a legal
    // resume stage, and the deferred tile is the tile the hero stands
    // on. A deferral without a pending offer is corrupt: every
    // deferral is created together with an offer and cleared with it
    // (resolution, run end, quit), so one without an offer can only be
    // a stale or hand-made record. null / missing is a run with no
    // step deferred (pre-fix saves).
    if(p.deferredTileEntry !== undefined && p.deferredTileEntry !== null){
      var _dt = p.deferredTileEntry;
      if(!_dt || typeof _dt !== "object" || Array.isArray(_dt))
        return "invalid player deferredTileEntry";
      if(!_inBounds(_dt.x, _dt.y))
        return "invalid deferred tile entry position: " + _dt.x + "," + _dt.y;
      if(_dt.from !== "shrine" && _dt.from !== "trap")
        return "invalid deferred tile entry stage: " + _dt.from;
      if(!p.pendingRelicOffer)
        return "deferred tile entry without a pending relic offer";
      if(_dt.x !== p.x || _dt.y !== p.y)
        return "deferred tile entry is not the hero's tile";
    }
    // §4.5 M1 (MC-112): Boss Milestone Boons ledger. Missing both
    // fields is a pre-milestone save (allowed); a present ledger must
    // be exact — see _validateMilestoneBoons below.
    if(p.milestoneBoons !== undefined || p.milestoneBonus !== undefined){
      var _mbErr = _validateMilestoneBoons(p, save);
      if(_mbErr) return _mbErr;
    }
    // ---- player: reserved tiles (MC-096) ----
    // The hero can never stand on the stairs (stepping there descends
    // synchronously) or on the merchant tile (bumping it opens the
    // shop instead of moving), so a save with the player on either is
    // corrupt, not mid-step.
    // MC-119 carve-out: a hero standing on the stairs WITH a pending
    // relic offer and a deferred tile entry for that exact tile is a
    // legitimate interrupted step (the relic pickup opened the offer
    // before the stairs branch ran) — the step completes when the
    // offer resolves. Anything else on the stairs is still corrupt.
    // (The deferred entry was already shape-validated above, so the
    // offer + matching-tile test here is exact.)
    if(save.stairs && p.x === save.stairs.x && p.y === save.stairs.y){
      var _onStairsOk = !!p.pendingRelicOffer && !!p.deferredTileEntry
        && p.deferredTileEntry.x === p.x && p.deferredTileEntry.y === p.y;
      if(!_onStairsOk) return "player is on the stairs tile";
    }
    if(save.merchant && p.x === save.merchant.x && p.y === save.merchant.y) return "player is on the merchant tile";
    var isBoss = false;
    try{
      if(typeof BOSS_FLOORS !== "undefined" && BOSS_FLOORS) isBoss = BOSS_FLOORS.indexOf(save.floorNum) !== -1;
      else if(typeof isBossFloor === "function") isBoss = isBossFloor(save.floorNum);
    }catch(e){}
    if(isBoss){
      if(save.stairs !== null && save.stairs !== undefined) return "stairs present on boss floor " + save.floorNum;
    } else {
      if(!save.stairs || typeof save.stairs !== "object") return "missing stairs on floor " + save.floorNum;
      if(!_isFloorTile(save.stairs.x, save.stairs.y)) return "stairs not on a floor tile";
    }
    // ---- enemies ----
    if(!Array.isArray(save.enemies)) return "missing/invalid enemies";
    var bossTypes = { king: true };
    try{
      if(typeof BOSS_TABLE !== "undefined" && BOSS_TABLE)
        for(var bk in BOSS_TABLE) if(BOSS_TABLE[bk] && BOSS_TABLE[bk].type) bossTypes[BOSS_TABLE[bk].type] = true;
    }catch(e){}
    // MC-096: enemy occupancy. Every enemy move in the game routes
    // through freeTile() / stepToward() / scatter(), which all exclude
    // walls, the player, the stairs, the merchant tile and other
    // enemies — so a mid-run save can never legitimately hold an
    // enemy on any of those. (Enemy-on-ITEM is the one deliberate
    // exception: freeTile does not exclude items, so an enemy can
    // wander onto a potion or weapon lying on the floor; that overlap
    // stays legal. See the note at the end of this function.)
    var enemyTiles = {};
    for(var ei = 0; ei < save.enemies.length; ei++){
      var e = save.enemies[ei];
      if(!e || typeof e !== "object") return "invalid enemy #" + ei;
      if(typeof e.type !== "string") return "enemy #" + ei + " has no type";
      var knownEnemy = (typeof ENEMY_TYPES !== "undefined" && ENEMY_TYPES && ENEMY_TYPES[e.type]) ? true : false;
      var isBossType = !!bossTypes[e.type];
      if(!knownEnemy && !isBossType) return "unknown enemy type: " + e.type;
      if(e.boss === true && !isBossType) return "enemy #" + ei + " (" + e.type + ") flagged boss but is not a boss type";
      if(isBossType && e.boss !== true) return "enemy #" + ei + " (" + e.type + ") is a boss type but not flagged boss";
      if(!_inBounds(e.x, e.y)) return "enemy #" + ei + " out of bounds: " + e.x + "," + e.y;
      if(!_isFloorTile(e.x, e.y)) return "enemy #" + ei + " not on a floor tile";
      if(e.x === p.x && e.y === p.y) return "enemy #" + ei + " on the player tile";
      if(save.stairs && e.x === save.stairs.x && e.y === save.stairs.y) return "enemy #" + ei + " on the stairs tile";
      if(save.merchant && e.x === save.merchant.x && e.y === save.merchant.y) return "enemy #" + ei + " on the merchant tile";
      var ekey = e.x + "," + e.y;
      if(enemyTiles[ekey]) return "two enemies on " + ekey;
      enemyTiles[ekey] = true;
      if(!_vInt(e.hp, 1, 5000) || !_vInt(e.maxhp, 1, 5000)) return "invalid enemy #" + ei + " hp/maxhp";
      if(e.hp > e.maxhp) return "enemy #" + ei + " hp exceeds maxhp";
      if(!_vInt(e.atk, 1, 999)) return "invalid enemy #" + ei + " atk: " + e.atk;
      if(e.armor !== undefined && !_vInt(e.armor, 0, 99)) return "invalid enemy #" + ei + " armor";
      if(e.elite !== undefined && !_vBool(e.elite)) return "invalid enemy #" + ei + " elite flag";
      if(e.telegraph !== undefined && !_vBool(e.telegraph)) return "invalid enemy #" + ei + " telegraph flag";
      if(e.alerted !== undefined && !_vBool(e.alerted)) return "invalid enemy #" + ei + " alerted flag";
    }
    // ---- MC-095: mandatory boss presence + identity ----
    // A boss floor is only ever left by killing its boss, and the kill
    // descends synchronously (onBossKilled) — so at every suspendable
    // moment a boss floor holds exactly one boss, of that floor's type,
    // and a non-boss floor holds none. A boss's maxhp/atk are set once
    // at spawn (table base x difficulty multipliers) and nothing ever
    // changes them mid-run, so they are checked exactly when the
    // difficulty and the tables are available.
    var bossCount = 0, bossEnemy = null;
    for(var bci = 0; bci < save.enemies.length; bci++){
      if(save.enemies[bci].boss === true){ bossCount++; bossEnemy = save.enemies[bci]; }
    }
    if(isBoss){
      if(bossCount !== 1) return "boss floor " + save.floorNum + " has " + bossCount + " bosses (exactly 1 required)";
      var expectedType = null, baseHp = null, baseAtk = null;
      if(save.floorNum === 5){
        expectedType = "king";
        try{
          if(typeof ENEMY_TYPES !== "undefined" && ENEMY_TYPES && ENEMY_TYPES.king){
            baseHp = ENEMY_TYPES.king.hp(save.floorNum);
            baseAtk = ENEMY_TYPES.king.atk(save.floorNum);
          }
        }catch(e){}
        if(baseHp === null || baseHp === undefined){ baseHp = 50; baseAtk = 6; }
      } else {
        try{
          if(typeof BOSS_TABLE !== "undefined" && BOSS_TABLE && BOSS_TABLE[save.floorNum]){
            expectedType = BOSS_TABLE[save.floorNum].type;
            baseHp = BOSS_TABLE[save.floorNum].hp;
            baseAtk = BOSS_TABLE[save.floorNum].atk;
          }
        }catch(e){}
      }
      if(expectedType !== null && bossEnemy.type !== expectedType)
        return "boss floor " + save.floorNum + " has the wrong boss: " + bossEnemy.type + " (expected " + expectedType + ")";
      if(bossEnemy.elite === true) return "boss on floor " + save.floorNum + " is flagged elite (bosses are never elites)";
      if(baseHp !== null && baseHp !== undefined && baseAtk !== null && baseAtk !== undefined){
        var bossDiff = save.difficultyId;
        if(bossDiff === undefined && save.stats && typeof save.stats.difficultyId === "string")
          bossDiff = save.stats.difficultyId;
        if(typeof bossDiff === "string" && typeof getDifficulty === "function"){
          var bd = getDifficulty(bossDiff);
          if(bd && typeof bd.enemyHpMult === "number" && typeof bd.enemyAtkMult === "number"){
            var expBossHp = Math.max(1, Math.round(baseHp * bd.enemyHpMult));
            var expBossAtk = Math.max(1, Math.round(baseAtk * bd.enemyAtkMult));
            if(bossEnemy.maxhp !== expBossHp)
              return "boss maxhp mismatch on floor " + save.floorNum + ": " + bossEnemy.maxhp + " (expected " + expBossHp + " for " + bossDiff + ")";
            if(bossEnemy.atk !== expBossAtk)
              return "boss atk mismatch on floor " + save.floorNum + ": " + bossEnemy.atk + " (expected " + expBossAtk + " for " + bossDiff + ")";
          }
        }
      }
    } else {
      if(bossCount !== 0) return "boss present on non-boss floor " + save.floorNum;
    }
    // ---- items ----
    if(!Array.isArray(save.items)) return "missing/invalid items";
    var itemKinds = { gold: true, potion: true, weapon: true, consumable: true, relic: true };
    // MC-096: item occupancy. Items are placed only on free tiles
    // (never the player, stairs, merchant, an enemy or another item),
    // kill drops land on the dead enemy's tile (never the player's),
    // and the player picks an item up the moment they step on it — so
    // a mid-run save can never legitimately hold an item on the
    // player, the stairs, the merchant, or another item.
    var itemTiles = {};
    for(var ii = 0; ii < save.items.length; ii++){
      var it = save.items[ii];
      if(!it || typeof it !== "object") return "invalid item #" + ii;
      if(typeof it.kind !== "string" || !itemKinds[it.kind]) return "unknown item kind: " + it.kind;
      if(!_isFloorTile(it.x, it.y)) return "item #" + ii + " not on a floor tile";
      if(it.x === p.x && it.y === p.y) return "item #" + ii + " on the player tile";
      if(save.stairs && it.x === save.stairs.x && it.y === save.stairs.y) return "item #" + ii + " on the stairs tile";
      if(save.merchant && it.x === save.merchant.x && it.y === save.merchant.y) return "item #" + ii + " on the merchant tile";
      var ikey = it.x + "," + it.y;
      if(itemTiles[ikey]) return "two items on " + ikey;
      itemTiles[ikey] = true;
      if(it.kind === "gold" && !_vInt(it.amt, 0, 99999)) return "invalid gold item amt: " + it.amt;
      if(it.kind === "weapon"){
        if(typeof WEAPONS !== "undefined" && WEAPONS && !_vInt(it.idx, 0, WEAPONS.length - 1))
          return "invalid weapon item idx: " + it.idx;
        else if(!_vInt(it.idx, 0, 999)) return "invalid weapon item idx: " + it.idx;
      }
      if(it.kind === "consumable" && ["bomb", "bandage", "smoke"].indexOf(it.sub) === -1)
        return "invalid consumable sub: " + it.sub;
      if(it.kind === "relic" && (typeof it.relicId !== "string" || (typeof getRelic === "function" && !getRelic(it.relicId))))
        return "invalid relic item relicId: " + it.relicId;
    }
    if(!_vInt(save.gold, 0, 999999) || !_vInt(save.kills, 0, 99999) || !_vInt(save.turnCount, 0, 999999))
      return "invalid gold/kills/turnCount";
    // ---- traps / shrines / vaults / fountains ----
    if(save.traps !== undefined){
      if(!Array.isArray(save.traps)) return "missing/invalid traps";
      for(var ti = 0; ti < save.traps.length; ti++){
        var tr = save.traps[ti];
        if(!tr || typeof tr !== "object") return "invalid trap #" + ti;
        if(!_inBounds(tr.x, tr.y)) return "trap #" + ti + " out of bounds";
        if(!_isFloorTile(tr.x, tr.y)) return "trap #" + ti + " not on a floor tile";
        if(typeof tr.kind !== "string") return "trap #" + ti + " has no kind";
        if(typeof TRAP_KINDS !== "undefined" && TRAP_KINDS && TRAP_KINDS.indexOf(tr.kind) === -1)
          return "unknown trap kind: " + tr.kind;
        if(tr.armed !== undefined && !_vBool(tr.armed)) return "invalid trap #" + ti + " armed flag";
        if(tr.triggered !== undefined && !_vBool(tr.triggered)) return "invalid trap #" + ti + " triggered flag";
      }
    }
    // Phase 7 WS-2 (D-7.4): v2 feature state. A v2 save must carry all
    // four fields with the right types; a v1 save has none of them and
    // is migrated on restore. A v2 save with a mistyped field is
    // corrupt, not migratable — it fails here, before any mutation.
    if(save.version === SERIAL_VERSION){
      if(!Array.isArray(save.shrines)) return "missing/invalid shrines";
      if(!Array.isArray(save.vaults)) return "missing/invalid vaults";
      if(!Array.isArray(save.fountains)) return "missing/invalid fountains";
      if(!_vInt(save.lastReliefFloor, 0, 25)) return "missing/invalid lastReliefFloor";
    } else {
      if(save.shrines !== undefined && !Array.isArray(save.shrines)) return "invalid shrines";
      if(save.vaults !== undefined && !Array.isArray(save.vaults)) return "invalid vaults";
      if(save.fountains !== undefined && !Array.isArray(save.fountains)) return "invalid fountains";
      if(save.lastReliefFloor !== undefined && !_vInt(save.lastReliefFloor, 0, 25)) return "invalid lastReliefFloor";
    }
    if(Array.isArray(save.shrines)){
      for(var si = 0; si < save.shrines.length; si++){
        var sh = save.shrines[si];
        if(!sh || typeof sh !== "object") return "invalid shrine #" + si;
        if(!_inBounds(sh.x, sh.y)) return "shrine #" + si + " out of bounds";
        if(!_isFloorTile(sh.x, sh.y)) return "shrine #" + si + " not on a floor tile";
        // Two shapes exist in the wild and both are legitimate: the
        // live game writes {x, y, shrineId, spent, offered}
        // (mysteries.js placeShrine) while the Phase 7 regression
        // fixtures stage {id, x, y, used}. The identifiers and flags
        // are therefore optional and type-checked only when present;
        // the position is what the restore trusts.
        if(sh.shrineId !== undefined && typeof sh.shrineId !== "string") return "invalid shrine #" + si + " shrineId";
        if(sh.id !== undefined && typeof sh.id !== "string") return "invalid shrine #" + si + " id";
        if(sh.spent !== undefined && !_vBool(sh.spent)) return "invalid shrine #" + si + " spent flag";
        if(sh.offered !== undefined && !_vBool(sh.offered)) return "invalid shrine #" + si + " offered flag";
        if(sh.used !== undefined && !_vBool(sh.used)) return "invalid shrine #" + si + " used flag";
      }
    }
    if(Array.isArray(save.vaults)){
      for(var vi = 0; vi < save.vaults.length; vi++){
        var va = save.vaults[vi];
        if(!va || typeof va !== "object") return "invalid vault #" + vi;
        // Same two-shape situation as shrines: the live game writes
        // {x, y, w, h, cx, cy, relicId, found} (mysteries.js) while
        // the Phase 7 regression fixtures stage {x, y, guardSlain,
        // looted}. Geometry and relic are validated only when present.
        if(!_vInt(va.x, 0, cols - 1) || !_vInt(va.y, 0, rows - 1))
          return "vault #" + vi + " out of bounds";
        // MC-096: a vault is a generated room — its origin and centre are floor tiles.
        if(!_isFloorTile(va.x, va.y)) return "vault #" + vi + " not on a floor tile";
        if(va.cx !== undefined && va.cy !== undefined && !_isFloorTile(va.cx, va.cy))
          return "vault #" + vi + " centre not on a floor tile";
        if(va.w !== undefined && (!_vInt(va.w, 1, cols) || va.x + va.w > cols))
          return "vault #" + vi + " w out of bounds";
        if(va.h !== undefined && (!_vInt(va.h, 1, rows) || va.y + va.h > rows))
          return "vault #" + vi + " h out of bounds";
        if(va.cx !== undefined && va.w !== undefined && !_vInt(va.cx, va.x, va.x + va.w - 1))
          return "vault #" + vi + " cx outside rect";
        if(va.cy !== undefined && va.h !== undefined && !_vInt(va.cy, va.y, va.y + va.h - 1))
          return "vault #" + vi + " cy outside rect";
        if(va.relicId !== undefined &&
           (typeof va.relicId !== "string" || (typeof getRelic === "function" && !getRelic(va.relicId))))
          return "invalid vault #" + vi + " relicId: " + va.relicId;
        if(va.found !== undefined && !_vBool(va.found)) return "invalid vault #" + vi + " found flag";
        if(va.looted !== undefined && !_vBool(va.looted)) return "invalid vault #" + vi + " looted flag";
        if(va.guardSlain !== undefined && !_vBool(va.guardSlain)) return "invalid vault #" + vi + " guardSlain flag";
      }
    }
    if(Array.isArray(save.fountains)){
      for(var fi = 0; fi < save.fountains.length; fi++){
        var fo = save.fountains[fi];
        if(!fo || typeof fo !== "object") return "invalid fountain #" + fi;
        if(!_inBounds(fo.x, fo.y)) return "fountain #" + fi + " out of bounds";
        if(!_isFloorTile(fo.x, fo.y)) return "fountain #" + fi + " not on a floor tile";
        if(fo.used !== undefined && !_vBool(fo.used)) return "invalid fountain #" + fi + " used flag";
      }
    }
    // ---- MC-070 + MC-097: merchant ----
    // MC-097: the stock is validated against the builders' exact
    // contracts (economy.js), not just shape. Both builders fix the
    // 3-slot shape (0 potion / 1 weapon / 2 relic); the only quantity
    // that exists is the rerolled 2-potion bundle (qty 2); prices are
    // deterministic functions of the floor (and, for weapons, the
    // weapon's atk) except the relic's 0.75x–1.25x reroll band; and a
    // sold entry is exactly what buyItem() writes (slot/type/name/
    // price/desc/sold — the idx and qty are dropped on sale). A price
    // or quantity outside those contracts is not a bargain — it is a
    // corrupted save that would let a purchase mint potions or buy a
    // weapon for 1 gold. The price-formula checks degrade to the loose
    // 0..99999 range when the weapon table is absent (partial boot).
    if(save.merchant !== undefined && save.merchant !== null){
      var mo = save.merchant;
      if(typeof mo !== "object" || Array.isArray(mo)) return "invalid merchant";
      if(!_isFloorTile(mo.x, mo.y)) return "merchant not on a floor tile";
      if(save.stairs && mo.x === save.stairs.x && mo.y === save.stairs.y) return "merchant on the stairs tile";
      if(typeof MERCHANT_FLOORS !== "undefined" && MERCHANT_FLOORS &&
         MERCHANT_FLOORS.indexOf(save.floorNum) === -1)
        return "merchant present on non-merchant floor " + save.floorNum;
      if(!Array.isArray(mo.stock) || mo.stock.length !== 3) return "invalid merchant stock";
      var mf = save.floorNum;
      var singlePotionPrice = 15 + mf * 3;
      var bundlePotionPrice = Math.round(singlePotionPrice * 1.8);
      var relicBase = 40 + mf * 10;
      var relicPrices = {};
      [0.75, 0.9, 1.0, 1.15, 1.25].forEach(function(mult){
        relicPrices[Math.round(relicBase * mult)] = true;
      });
      var slotTypes = ["potion", "weapon", "relic"];
      for(var mi = 0; mi < 3; mi++){
        var me = mo.stock[mi];
        if(!me || typeof me !== "object") return "invalid merchant stock entry #" + mi;
        if(me.slot !== mi) return "merchant stock entry #" + mi + " has wrong slot: " + me.slot;
        if(me.type !== slotTypes[mi]) return "merchant stock entry #" + mi + " has wrong type: " + me.type + " (slot " + mi + " is " + slotTypes[mi] + ")";
        if(typeof me.name !== "string" || !me.name) return "merchant stock entry #" + mi + " has no name";
        if(!_vInt(me.price, 0, 99999)) return "invalid merchant stock price: " + me.price;
        if(me.sold !== undefined && !_vBool(me.sold)) return "invalid merchant stock sold flag";
        if(typeof me.desc !== "string" || !me.desc) return "merchant stock entry #" + mi + " has no desc";
        var isSold = (me.sold === true);
        if(me.type === "potion"){
          if(me.idx !== undefined) return "merchant potion entry #" + mi + " carries a weapon idx";
          if(isSold && me.qty !== undefined) return "merchant sold potion entry #" + mi + " still carries a qty (buyItem drops it)";
          if(!isSold){
            if(me.qty === undefined){
              if(me.name !== "Potion") return "merchant potion entry #" + mi + " has wrong name: " + me.name;
              if(me.price !== singlePotionPrice) return "merchant potion price mismatch: " + me.price + " (expected " + singlePotionPrice + " on floor " + mf + ")";
            } else if(me.qty === 2){
              if(me.name !== "Potion Bundle (x2)") return "merchant potion bundle #" + mi + " has wrong name: " + me.name;
              if(me.price !== bundlePotionPrice) return "merchant potion bundle price mismatch: " + me.price + " (expected " + bundlePotionPrice + " on floor " + mf + ")";
            } else {
              return "invalid merchant potion qty: " + me.qty + " (only 1 — no qty field — or a 2-bundle exist)";
            }
          } else {
            if(me.name !== "Potion" && me.name !== "Potion Bundle (x2)")
              return "merchant sold potion entry #" + mi + " has wrong name: " + me.name;
            if(me.price !== singlePotionPrice && me.price !== bundlePotionPrice)
              return "merchant sold potion price mismatch: " + me.price;
          }
        } else if(me.type === "weapon"){
          if(me.qty !== undefined) return "merchant weapon entry #" + mi + " carries a qty";
          if(isSold){
            if(me.idx !== undefined) return "merchant sold weapon entry #" + mi + " still carries an idx (buyItem drops it)";
            // The idx is gone, but the price must still be one a real
            // weapon could have cost on this floor (25 + atk*4 + 2f).
            if(typeof WEAPONS !== "undefined" && WEAPONS){
              var legalSoldPrices = {};
              for(var wi = 0; wi < WEAPONS.length; wi++)
                legalSoldPrices[25 + WEAPONS[wi].atk * 4 + mf * 2] = true;
              if(!legalSoldPrices[me.price])
                return "merchant sold weapon price mismatch: " + me.price + " (no weapon costs that on floor " + mf + ")";
            }
          } else {
            if(typeof WEAPONS !== "undefined" && WEAPONS){
              if(!_vInt(me.idx, 0, WEAPONS.length - 1))
                return "invalid merchant weapon idx: " + me.idx;
              if(me.name !== WEAPONS[me.idx].name)
                return "merchant weapon name mismatch: " + me.name + " (idx " + me.idx + " is " + WEAPONS[me.idx].name + ")";
              var expWeaponPrice = 25 + WEAPONS[me.idx].atk * 4 + mf * 2;
              if(me.price !== expWeaponPrice)
                return "merchant weapon price mismatch: " + me.price + " (expected " + expWeaponPrice + " for idx " + me.idx + " on floor " + mf + ")";
            } else if(!_vInt(me.idx, 0, 999)){
              return "invalid merchant weapon idx: " + me.idx;
            }
          }
        } else if(me.type === "relic"){
          if(me.qty !== undefined) return "merchant relic entry #" + mi + " carries a qty";
          if(me.idx !== undefined) return "merchant relic entry #" + mi + " carries a weapon idx";
          if(me.name !== "Mystery Relic") return "merchant relic entry #" + mi + " has wrong name: " + me.name;
          if(!relicPrices[me.price]) return "merchant relic price mismatch: " + me.price + " (expected one of the 0.75x-1.25x band around " + relicBase + " on floor " + mf + ")";
        }
      }
    }
    // ---- MC-071: secret room ----
    if(save.secretRoom !== undefined && save.secretRoom !== null){
      var sr = save.secretRoom;
      if(typeof sr !== "object" || Array.isArray(sr)) return "invalid secretRoom";
      if(!_vInt(sr.x, 0, cols - 1) || !_vInt(sr.y, 0, rows - 1) ||
         !_vInt(sr.w, 1, cols) || !_vInt(sr.h, 1, rows) ||
         sr.x + sr.w > cols || sr.y + sr.h > rows)
        return "secretRoom rect out of bounds";
      if(!_vInt(sr.cx, sr.x, sr.x + sr.w - 1) || !_vInt(sr.cy, sr.y, sr.y + sr.h - 1))
        return "secretRoom centre outside rect";
      // MC-096: a secret room is a generated room — its centre is a floor tile.
      if(!_isFloorTile(sr.cx, sr.cy)) return "secretRoom centre not on a floor tile";
      if(typeof sr.found !== "boolean") return "secretRoom found flag missing/invalid";
    }
    // ---- run statistics / counters ----
    if(save.stats !== undefined && save.stats !== null){
      if(typeof save.stats !== "object" || Array.isArray(save.stats)) return "invalid stats";
      var statNums = ["kills", "bossesSlain", "eliteKills", "floorsReached", "wins", "deaths",
        "goldEarned", "goldSpent", "potionsDrunk", "relicsFound", "cursedRelicsFound",
        "secretsFound", "merchantBuys", "trapsSurvived", "loreFound", "turns",
        "damageDealt", "damageTaken", "dodges", "overheal", "nightmareWins", "seed", "floorNum"];
      for(var sni = 0; sni < statNums.length; sni++){
        var sv = save.stats[statNums[sni]];
        if(sv !== undefined && !_vNum(sv, 0)) return "invalid stat " + statNums[sni] + ": " + sv;
      }
      if(save.stats.classWins !== undefined){
        if(typeof save.stats.classWins !== "object" || Array.isArray(save.stats.classWins))
          return "invalid stats classWins";
        for(var cw in save.stats.classWins)
          if(!_vNum(save.stats.classWins[cw], 0)) return "invalid stats classWins." + cw;
      }
      if(save.stats.difficultyId !== undefined &&
         (typeof save.stats.difficultyId !== "string" || !getDifficulty ||
          getDifficulty(save.stats.difficultyId).id !== save.stats.difficultyId))
        return "invalid stats difficultyId: " + save.stats.difficultyId;
      if(save.stats.classId !== undefined && typeof getClass === "function" && !getClass(save.stats.classId))
        return "invalid stats classId: " + save.stats.classId;
    }
    if(save.floats !== undefined && !Array.isArray(save.floats)) return "invalid floats";
    if(save.messages !== undefined){
      if(!Array.isArray(save.messages)) return "invalid messages";
      for(var msi = 0; msi < save.messages.length; msi++)
        if(typeof save.messages[msi] !== "string") return "invalid message #" + msi;
    }
    if(save.totalPotionsDrunk !== undefined && !_vInt(save.totalPotionsDrunk, 0, 999999))
      return "invalid totalPotionsDrunk";
    if(save.genPotionsPlaced !== undefined && !_vInt(save.genPotionsPlaced, 0, 999))
      return "invalid genPotionsPlaced";
    if(save.genPotionsBefore !== undefined && !_vInt(save.genPotionsBefore, 0, 99))
      return "invalid genPotionsBefore";
    if(save.genDrunkBefore !== undefined && !_vInt(save.genDrunkBefore, 0, 999999))
      return "invalid genDrunkBefore";
    if(save.genWeaponDueIdx !== undefined && save.genWeaponDueIdx !== null &&
       (!_vInt(save.genWeaponDueIdx, 0, 999) ||
        (typeof WEAPONS !== "undefined" && WEAPONS && save.genWeaponDueIdx >= WEAPONS.length)))
      return "invalid genWeaponDueIdx: " + save.genWeaponDueIdx;
    if(save.lastGenAttempts !== undefined && !_vInt(save.lastGenAttempts, 0, 99999))
      return "invalid lastGenAttempts";
    // MC-129/130: the dose block. Absent = a pre-fix save (v1, or a
    // v2 save written before the fix) — migrates to zeros on
    // restore, never rejected. Present = validated exactly by
    // mc9DoseValidate (combat.js); when combat.js is absent
    // (partial harness boot) the block is accepted unvalidated —
    // the restore cannot apply what is not loaded, and a false
    // rejection here would be worse than a deferred one.
    if(save.dose !== undefined){
      if(typeof mc9DoseValidate === "function"){
        var doseErr = null;
        try{ doseErr = mc9DoseValidate(save.dose); }catch(e){ doseErr = "dose validation failed: " + e.message; }
        if(doseErr) return doseErr;
      } else if(!save.dose || typeof save.dose !== "object" || Array.isArray(save.dose)){
        return "invalid dose block";
      }
    }
    // ---- internal consistency of the saved dungeon ----
    // Every floor tile is reachable from the player (the grid never
    // changes mid-floor, so this is invariant from generation onward).
    // NOTE (deliberate omission): the potion-accounting and due-weapon
    // checks from validateFloor() are NOT repeated here. They are
    // generation-time invariants, and legitimate mid-run saves can
    // violate them: a shrine payment consumes a potion WITHOUT
    // incrementing totalPotionsDrunk (mysteries.js pay(): p.potions
    // -= 1), so placed != on-floor + carried-delta + drunk-delta
    // after any shrine purchase — and the Phase 7 regression fixtures
    // stage saves with cleared items while genWeaponDueIdx persists.
    // Re-checking those formulae at restore would reject real saves.
    // Accounting stays enforced at generation by validateFloor().
    var seen = {};
    var q = [[p.x, p.y]];
    seen[p.x + "," + p.y] = true;
    var floorTiles = 0;
    for(var yy = 0; yy < rows; yy++)
      for(var xx = 0; xx < cols; xx++) if(save.grid[yy][xx] === 1) floorTiles++;
    while(q.length){
      var cur = q.shift();
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for(var di = 0; di < dirs.length; di++){
        var nx = cur[0] + dirs[di][0], ny = cur[1] + dirs[di][1];
        if(nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if(save.grid[ny][nx] !== 1 || seen[nx + "," + ny]) continue;
        seen[nx + "," + ny] = true;
        q.push([nx, ny]);
      }
    }
    var reached = 0;
    for(var k in seen) reached++;
    if(reached !== floorTiles) return "dungeon not fully connected: " + reached + "/" + floorTiles + " floor tiles reachable";
    return null;
  }catch(e){
    return "validation failed: " + e.message;
  }
}

/* Restore a run from a JSON string (or an already-parsed object).
   MC-049/050: TRANSACTIONAL. Validation runs first; then the entire
   next state is built in a temporary object (every deep copy included)
   and committed only when all of it succeeded — a failed restore
   leaves the live run untouched, including a failure midway through
   the copy phase. Returns {ok:true} or {ok:false, reason}. Never throws. */
function restoreRun(json){
  var save = null;
  try{
    save = (typeof json === "string") ? JSON.parse(json) : json;
  }catch(e){
    return { ok:false, reason:"invalid JSON: " + e.message };
  }
  var err = null;
  try{ err = _validateSave(save); }catch(e){ err = "validation failed: " + e.message; }
  if(err) return { ok:false, reason:err };
  // Build the whole next state in a temp object first. Any failure
  // here returns BEFORE a single live global is touched.
  var next = null;
  try{
    next = {
      floorNum: save.floorNum,
      cols: save.grid[0].length,
      rows: save.grid.length,
      player: _deepCopy(save.player),
      enemies: _deepCopy(save.enemies),
      items: _deepCopy(save.items),
      grid: _deepCopy(save.grid),
      stairs: (save.stairs === null || save.stairs === undefined) ? null : _deepCopy(save.stairs),
      merchant: (save.merchant === null || save.merchant === undefined) ? null : _deepCopy(save.merchant),
      secretRoom: (save.secretRoom === null || save.secretRoom === undefined) ? null : _deepCopy(save.secretRoom),
      gold: save.gold,
      kills: save.kills,
      turnCount: save.turnCount,
      floats: Array.isArray(save.floats) ? _deepCopy(save.floats) : [],
      messages: Array.isArray(save.messages) ? _deepCopy(save.messages) : [],
      totalPotionsDrunk: _isNum(save.totalPotionsDrunk) ? save.totalPotionsDrunk : 0,
      genPotionsPlaced: _isNum(save.genPotionsPlaced) ? save.genPotionsPlaced : 0,
      genPotionsBefore: _isNum(save.genPotionsBefore) ? save.genPotionsBefore : 0,
      genDrunkBefore: _isNum(save.genDrunkBefore) ? save.genDrunkBefore : 0,
      genWeaponDueIdx: (save.genWeaponDueIdx === undefined) ? null : save.genWeaponDueIdx,
      lastGenAttempts: _isNum(save.lastGenAttempts) ? save.lastGenAttempts : 0,
      // MC-129/130: the dose block rides the temp state like every
      // other field — null when the save has none (a pre-fix save),
      // a deep copy when it has one. A copy failure fails the
      // restore before any live global is touched.
      dose: (save.dose === undefined || save.dose === null) ? null : _deepCopy(save.dose),
      traps: Array.isArray(save.traps) ? _deepCopy(save.traps) : [],
      shrines: Array.isArray(save.shrines) ? _deepCopy(save.shrines) : [],
      vaults: Array.isArray(save.vaults) ? _deepCopy(save.vaults) : [],
      fountains: Array.isArray(save.fountains) ? _deepCopy(save.fountains) : [],
      lastReliefFloor: _isNum(save.lastReliefFloor) ? save.lastReliefFloor : 0,
      stats: (save.stats && typeof save.stats === "object") ? _deepCopy(save.stats) : null,
      difficultyId: save.difficultyId,
      classId: save.classId,
      relics: Array.isArray(save.relics) ? _deepCopy(save.relics) : null,
      rngSeed: save.seed,
      rngState: _isNum(save.rngState) ? save.rngState : null,
      migrated: (save.version === 1)
    };
    if(next.player === null || next.enemies === null || next.items === null || next.grid === null ||
       next.floats === null || next.messages === null ||
       (next.dose === null && save.dose !== undefined && save.dose !== null) ||
       (next.stairs === null && save.stairs !== null && save.stairs !== undefined) ||
       (next.merchant === null && save.merchant !== null && save.merchant !== undefined) ||
       (next.secretRoom === null && save.secretRoom !== null && save.secretRoom !== undefined))
      return { ok:false, reason:"restore failed: could not copy save state" };
  }catch(e){
    return { ok:false, reason:"restore failed: " + e.message };
  }
  // Commit: plain assignments from the validated temp state. Nothing
  // here allocates or parses, so a mid-commit failure is not expected;
  // the assignments are still guarded as one block.
  try{
    if(typeof RNG !== "undefined" && RNG && typeof RNG.setSeed === "function") RNG.setSeed(next.rngSeed);
    if(next.rngState !== null && typeof RNG !== "undefined" && RNG) RNG._state = next.rngState;
    // MC-072: the saved dimensions become the live dimensions. The
    // canvas re-lays out via resize() below; rotation never
    // regenerates the dungeon.
    if(typeof COLS !== "undefined") COLS = next.cols;
    if(typeof ROWS !== "undefined") ROWS = next.rows;
    floorNum = next.floorNum;
    player = next.player;
    enemies = next.enemies;
    items = next.items;
    grid = next.grid;
    stairs = next.stairs;
    gold = next.gold;
    kills = next.kills;
    turnCount = next.turnCount;
    gameState = "playing";
    floats = next.floats;
    messages = next.messages;
    totalPotionsDrunk = next.totalPotionsDrunk;
    genPotionsPlaced = next.genPotionsPlaced;
    genPotionsBefore = next.genPotionsBefore;
    genDrunkBefore = next.genDrunkBefore;
    genWeaponDueIdx = next.genWeaponDueIdx;
    lastGenAttempts = next.lastGenAttempts;
    if(typeof traps !== "undefined") traps = next.traps;
    if(typeof shrines !== "undefined") shrines = next.shrines;
    if(typeof vaults !== "undefined") vaults = next.vaults;
    if(typeof fountains !== "undefined") fountains = next.fountains;
    if(typeof lastReliefFloor !== "undefined") lastReliefFloor = next.lastReliefFloor;
    // MC-129/130: restore the dose residues from the same temp state
    // as everything else. A dose-less save (pre-fix) zeroes them —
    // a restore must never inherit stale residues from whatever run
    // lived in this process before. mc9DoseRestore cannot fail here:
    // _validateSave already ran mc9DoseValidate on this exact block.
    if(next.dose){
      if(typeof mc9DoseRestore === "function") mc9DoseRestore(next.dose);
    } else if(typeof mc9DoseReset === "function") mc9DoseReset();
    // MC-070/071: merchant + secret room are committed from the same
    // temp state as everything else — never left as the boot backdrop.
    if(typeof merchant !== "undefined") merchant = next.merchant;
    if(typeof secretRoom !== "undefined") secretRoom = next.secretRoom;
    // The shop overlay is transient UI: a resumed run never reopens
    // with the merchant overlay up (it reopens by bumping the tile).
    if(typeof merchantOpen !== "undefined") merchantOpen = false;
    if(next.stats) runStats = next.stats;
    if(next.migrated && runStats) runStats.migratedFrom = 1;
    // MC-047/048: restore the RUN's difficulty as the authoritative
    // run difficulty (multipliers, HUD, achievements) — the
    // start-screen selection is left exactly as the player left it.
    if(next.difficultyId && typeof runDifficulty !== "undefined") runDifficulty = next.difficultyId;
    if(next.difficultyId && runStats) runStats.difficultyId = next.difficultyId;
    if(next.classId && player) player.classId = next.classId;
    if(next.relics && player) player.relics = next.relics;
    // MC-127: a pre-milestone save gains its empty ledger HERE, at
    // restore — not as an incidental side effect of the trailing
    // updateHUD() (which defaults it only via getPlayerAtk ->
    // ensureRelicFields). The ledger is defaulted, never overwritten:
    // a present ledger was already validated exact above, so
    // ensureMilestoneFields can only fill fields a legitimate
    // pre-milestone save lacks. Likewise the recorded history is
    // normalised: a restored run on floor N has by definition
    // reached N, so a stale floorsReached (pre-milestone saves can
    // carry one) is raised to floorNum — the next suspend then
    // records a history its own claims agree with. bossesSlain is
    // NOT raised: it counts kills, and the restore cannot know how
    // many bosses a pre-milestone run slew.
    if(player && typeof ensureMilestoneFields === "function") ensureMilestoneFields(player);
    if(runStats){
      if(typeof runStats.floorsReached === "number" && floorNum > runStats.floorsReached) runStats.floorsReached = floorNum;
      else if(typeof runStats.floorsReached !== "number") runStats.floorsReached = floorNum;
    }
  }catch(e){
    return { ok:false, reason:"restore failed: " + e.message };
  }
  try{ if(typeof resize === "function") resize(); }catch(e){}
  try{ if(typeof updateHUD === "function") updateHUD(); }catch(e){}
  // MC-120: a resumed pending offer must be VISIBLE and actionable —
  // the overlay is re-rendered from the restored state (offer text +
  // replace buttons for the restored build). With no offer pending it
  // renders itself hidden. Guarded: a partial harness boot may not
  // have the overlay module loaded.
  try{ if(typeof renderRelicOfferOverlay === "function") renderRelicOfferOverlay(); }catch(e){}
  return next.migrated ? { ok:true, migratedFrom:1 } : { ok:true };
}

/* ---- Suspend / resume (Phase 7 UI calls these) ----
 * Phase 7 WS-2 (D-7.5): atomic suspend + no-checkpoint-exploit.
 *
 * suspendRun() refuses unless gameState === "playing" — no suspend
 * from the start / dead / won screens, so a suspend can never be a
 * checkpoint taken outside a live run. It clears any same-fingerprint
 * tombstone BEFORE writing (MC-111), then writes the primary first
 * and the backup second, and reads the primary back and validates
 * it (JSON.parse + _validateSave) before returning ok. Primary-first
 * ordering is deliberate: the primary is the commit point, so an
 * interrupted suspend can never leave a newer backup shadowed by a
 * stale primary. On any failure after writes began, the previously
 * stored primary + backup are restored best-effort — except a save
 * the tombstone had already consumed, which is never restored
 * (MC-111). A write failure returns {ok:false} and never reports ok
 * for a half-written primary.
 *
 * resumeRun() reads the primary; when it is corrupt or unreadable it
 * falls back to the backup. It refuses while a DIFFERENT run is
 * already live (MC-111 — entering a run must never silently discard
 * the live one); resuming the live run itself (same fingerprint) is
 * allowed, since it restores exactly the state already in memory.
 * A re-entrant resume is refused the same way. A successful resume
 * CONSUMES the save through the tombstone protocol (MC-052): the
 * consumption is recorded in two phases (MC-111) — "pending" BEFORE
 * the restore mutates live state (MC-085 — a resume whose
 * consumption cannot be recorded durably is BLOCKED, never entered),
 * upgraded to "consumed" once the restore has succeeded and the keys
 * are deleted. A crash during the restore therefore leaves a
 * "pending" tombstone with the keys intact, and the next resume
 * retries the save instead of reporting it already consumed; a
 * fingerprint consumed in this process is additionally recorded in
 * memory, so a duplicate resume is blocked even when the keys could
 * not be deleted. The keys are deleted after the restore with
 * deletion verified by read-back, so a deletion failure can never
 * silently allow a duplicate resume — the result reports consumed
 * "deleted" / "tombstone". A failed resume deletes nothing and leaves
 * the live run untouched (restoreRun validates before mutating; a
 * consumption-blocked resume mutates nothing at all). A restore that
 * fails AFTER validation is a copy failure, not a dead save: it
 * reports dead:false so the intact save stays retryable, while a
 * validation failure reports dead:true. The result carries
 * unresumable:true when every stored candidate is dead (corrupt or
 * already consumed), so the UI may drop the stale keys; a transient
 * failure never sets it.
 *
 * suspendRun() (MC-051) writes through storageSetDetailed and
 * refuses a primary write that lands only in session memory: a
 * memory-only suspend is reported {ok:false, durability:"session-only"}
 * and never masquerades as a durable save. The result also reports
 * the backup's fate ("durable" / "session-only" / "failed" / "absent"). */
function suspendRun(){
  try{
    if(typeof gameState !== "undefined" && gameState !== "playing")
      return { ok:false, reason:"cannot suspend while gameState is '" + gameState + "'", durability:"failed" };
  }catch(e){}
  var json = null;
  try{ json = serializeRun(); }catch(e){ return { ok:false, reason:"serialize failed: " + e.message, durability:"failed" }; }
  if(json === null) return { ok:false, reason:"serialize failed", durability:"failed" };
  if(typeof storageSet !== "function" || typeof SUSPEND_KEY === "undefined")
    return { ok:false, reason:"no storage available", durability:"failed" };
  // Durable-aware write (MC-051). Falls back to the legacy boolean
  // when the detailed API is absent (partial boot), treated as durable.
  function _durableSet(key, value){
    try{
      if(typeof storageSetDetailed === "function") return storageSetDetailed(key, value);
    }catch(e){}
    try{ return { ok: !!storageSet(key, value), durable: true }; }catch(e){ return { ok:false, durable:false }; }
  }
  // MC-111: the fingerprint of the save about to be written, and the
  // tombstone (if any) it may supersede. The suspend id is
  // content-derived, so re-suspending an unchanged run reproduces the
  // fingerprint of the save a previous resume consumed.
  var fp = null;
  try{
    var _parsedFp = JSON.parse(json);
    fp = _saveFingerprint(json, _parsedFp);
  }catch(e){ fp = null; }
  var tombFp = null;
  try{ tombFp = _readTombstone(); }catch(e){ tombFp = null; }
  // MC-111: clear the tombstone BEFORE writing. The old order cleared
  // it only after a successful suspend, so a crash between the
  // primary write and the clear left a fresh, valid suspend blocked
  // by its own consumption marker (an unchanged re-suspend has the
  // same fingerprint as the consumed save). Clearing first is safe:
  // the save the tombstone protects is already deleted (or its keys
  // are guarded below), and the live run is still in memory, so a
  // failed suspend loses nothing — the player simply retries. When
  // the new save carries the SAME fingerprint as the tombstone, the
  // clear must be verified: an unverified clear would write a save
  // that can never be resumed, so the suspend fails instead, before
  // any key is written.
  var tombClearOk = true;
  try{ tombClearOk = _deleteSuspendKeyVerified(SUSPEND_CONSUMED_KEY); }catch(e){ tombClearOk = false; }
  if(tombFp && fp && tombFp === fp && !tombClearOk)
    return { ok:false,
      reason:"could not clear the consumed-save marker for an identical re-suspend — suspend blocked to keep the save resumable",
      durability:"failed", backup:"absent" };
  // Capture the pre-existing suspend so a failed write can put it back.
  var oldPrimary = null, oldBackup = null;
  try{ if(typeof storageGet === "function") oldPrimary = storageGet(SUSPEND_KEY); }catch(e){}
  try{ if(typeof storageGet === "function" && SUSPEND_BACKUP_KEY) oldBackup = storageGet(SUSPEND_BACKUP_KEY); }catch(e){}
  function _oldFingerprint(oldJson){
    if(oldJson === null || oldJson === undefined) return null;
    try{ return _saveFingerprint(oldJson, JSON.parse(oldJson)); }catch(e){
      try{ return _saveFingerprint(oldJson, null); }catch(e2){ return null; }
    }
  }
  var oldPrimaryFp = _oldFingerprint(oldPrimary);
  var oldBackupFp = _oldFingerprint(oldBackup);
  function _restoreOld(){
    // MC-111: never resurrect a save the tombstone had already
    // consumed. The tombstone was cleared above, so restoring its
    // keys would offer a consumed run for a second resume. A
    // tombstoned old key is left deleted; the live run is untouched
    // and the player can retry the suspend.
    try{
      if(oldPrimary !== null && oldPrimary !== undefined){
        if(tombFp && oldPrimaryFp && oldPrimaryFp === tombFp){
          if(typeof storageRemove === "function") storageRemove(SUSPEND_KEY);
        } else storageSet(SUSPEND_KEY, oldPrimary);
      }
      else if(typeof storageRemove === "function") storageRemove(SUSPEND_KEY);
    }catch(e){}
    try{
      if(SUSPEND_BACKUP_KEY){
        if(oldBackup !== null && oldBackup !== undefined){
          if(tombFp && oldBackupFp && oldBackupFp === tombFp){
            if(typeof storageRemove === "function") storageRemove(SUSPEND_BACKUP_KEY);
          } else storageSet(SUSPEND_BACKUP_KEY, oldBackup);
        }
        else if(typeof storageRemove === "function") storageRemove(SUSPEND_BACKUP_KEY);
      }
    }catch(e){}
  }
  var backupStatus = "absent";
  // MC-111: write the PRIMARY first, the backup second. The primary
  // is the commit point of a suspend: a suspend interrupted after
  // the primary write leaves the new state in the primary (the
  // backup may still hold the old state, and resuming the primary
  // is correct), while a suspend interrupted before it leaves the
  // old primary intact. The old backup-first order had the reverse
  // failure: a crash between the backup and primary writes left a
  // newer backup shadowed by a stale primary, and resumeRun — which
  // must try the primary first — silently entered the older run.
  // A backup write that lands only in session memory (or fails
  // outright) is recorded, not fatal: the PRIMARY is the suspend's
  // durability, and the read-back below validates it. Redundancy is
  // reduced for this one suspend, but the suspend itself stays
  // honest — and a backup failure must never roll back a primary
  // that already succeeded, so it is handled here, not by the
  // failure path below.
  var pw = null;
  try{ pw = _durableSet(SUSPEND_KEY, json); }catch(e){ pw = { ok:false, durable:false }; }
  if(!pw || !pw.ok || !pw.durable){
    _restoreOld();
    return { ok:false,
      reason: (!pw || !pw.ok) ? "storage write failed" : "storage unavailable: the suspend would live in memory only and would not survive closing the game",
      durability: (!pw || !pw.ok) ? "failed" : "session-only",
      backup: backupStatus };
  }
  if(SUSPEND_BACKUP_KEY){
    try{
      var bw = _durableSet(SUSPEND_BACKUP_KEY, json);
      backupStatus = (!bw || !bw.ok) ? "failed" : (bw.durable ? "durable" : "session-only");
      if(backupStatus === "durable"){
        // A backup that does not read back byte-identical is not
        // redundancy: report it, keep the (validated) primary.
        var checkB = null;
        try{ if(typeof storageGet === "function") checkB = storageGet(SUSPEND_BACKUP_KEY); }catch(e){}
        if(checkB !== json) backupStatus = "failed";
      }
    }catch(e){ backupStatus = "failed"; }
  }
  // Read the primary back and validate it before reporting ok — a
  // half-written or truncated primary must never pass as a suspend.
  var checkJson = null;
  try{
    if(typeof storageGet === "function") checkJson = storageGet(SUSPEND_KEY);
  }catch(e){ _restoreOld(); return { ok:false, reason:"suspend read-back failed: " + e.message, durability:"failed", backup: backupStatus }; }
  if(checkJson === null || checkJson === undefined){
    _restoreOld();
    return { ok:false, reason:"suspend read-back failed: primary missing after write", durability:"failed", backup: backupStatus };
  }
  var parsed = null;
  try{ parsed = JSON.parse(checkJson); }catch(e){
    _restoreOld();
    return { ok:false, reason:"suspend read-back failed: primary is not valid JSON", durability:"failed", backup: backupStatus };
  }
  var verr = null;
  try{ verr = _validateSave(parsed); }catch(e){ verr = "validation failed: " + e.message; }
  if(verr){
    _restoreOld();
    return { ok:false, reason:"suspend read-back failed: " + verr, durability:"failed", backup: backupStatus };
  }
  // Success: this suspend supersedes any consumed-save tombstone
  // (already cleared above; this is the idempotent second clear),
  // and a fingerprint this suspend re-uses stops being "consumed in
  // this process" — the fresh suspend is resumable again.
  _clearTombstone();
  try{ if(fp) delete _consumedFingerprints[fp]; }catch(e){}
  return { ok:true, durability:"durable", backup:backupStatus };
}

/* MC-111: resumeRun() is a guarded wrapper around _resumeRunOnce().
 * Entering a DIFFERENT run while one is already live would silently
 * discard the live run's unrecorded progress, so a resume is refused
 * while a run is in progress — unless the stored save IS the live
 * run (same content-derived fingerprint: the suspend was taken from
 * this run and nothing has changed since, so restoring it is a
 * no-op for the live state). That exception is the in-process
 * suspend/resume cycle the harnesses exercise (and the only resume
 * that can never discard progress). A re-entrant resume is refused
 * the same way. Neither guard touches storage, so a refused save
 * stays intact for a later, legitimate resume. */
function resumeRun(){
  try{
    if(_resumeInProgress)
      return { ok:false, reason:"a resume is already in progress", unresumable:false };
    if(typeof gameState !== "undefined" && gameState === "playing"){
      // Same-run exception (MC-111): compare fingerprints. Anything
      // else — a different run, an unreadable save, or an error while
      // comparing — refuses, so the live run is never discarded.
      var _liveFp = null, _candFp = null;
      try{
        var _lj = serializeRun();
        if(_lj) _liveFp = _saveFingerprint(_lj, JSON.parse(_lj));
      }catch(e){}
      try{
        var _cj = null;
        if(typeof storageGet === "function" && typeof SUSPEND_KEY !== "undefined")
          _cj = storageGet(SUSPEND_KEY);
        if((_cj === null || _cj === undefined) && SUSPEND_BACKUP_KEY)
          _cj = storageGet(SUSPEND_BACKUP_KEY);
        if(_cj) _candFp = _saveFingerprint(_cj, JSON.parse(_cj));
      }catch(e){}
      if(!_liveFp || !_candFp || _liveFp !== _candFp)
        return { ok:false, reason:"cannot resume while a run is in progress", unresumable:false };
    }
  }catch(e){}
  _resumeInProgress = true;
  try{ return _resumeRunOnce(); }
  finally{ _resumeInProgress = false; }
}
function _resumeRunOnce(){
  var tomb = null;
  try{ tomb = _readTombstoneEntry(); }catch(e){ tomb = null; }
  // Try one stored candidate: parse, check the tombstone, restore,
  // consume. Returns null when there is no candidate to try; a
  // non-null failure carries dead:true when the candidate is
  // unrecoverable (corrupt or already consumed).
  function _tryCandidate(json, source){
    if(json === null || json === undefined) return null;
    var parsed = null;
    try{ parsed = JSON.parse(json); }catch(e){
      return { ok:false, reason:"suspended run is corrupt (" + source + " is not valid JSON)", dead:true };
    }
    var fp = null;
    try{ fp = _saveFingerprint(json, parsed); }catch(e){ fp = null; }
    // MC-111: a fingerprint this process already consumed (a
    // successful resume whose keys could not be deleted) is blocked
    // even before the stored tombstone is consulted.
    if(fp && _consumedFingerprints[fp])
      return { ok:false, reason:"suspended run was already resumed", dead:true, consumed:true };
    // MC-111: a "pending" tombstone means a previous resume recorded
    // its consumption and then crashed before the restore completed
    // — the save was never entered, so the candidate stays retryable
    // and the tombstone does not block it. Any other tombstone
    // (phase "consumed", or a pre-phase tombstone, which counts as
    // "consumed") blocks the candidate exactly as before.
    if(tomb && tomb.fingerprint && fp && fp === tomb.fingerprint && tomb.phase !== "pending")
      return { ok:false, reason:"suspended run was already resumed", dead:true, consumed:true };
    // MC-085: record the consumption BEFORE restoreRun mutates live
    // state. The old order restored first and consumed after, so a
    // tombstone-write failure AND a delete failure left the resume
    // reporting ok:true with consumed:"failed" — the keys stayed on
    // disk with no tombstone and the same save could be resumed again
    // (duplicate run, double-counted totals). If the marker cannot
    // be recorded durably, the resume must NOT proceed: nothing has
    // been mutated yet, so the intact save stays available for a
    // retry. A missing fingerprint cannot happen for parsed JSON
    // (_saveFingerprint cannot throw on it), but it is blocked the
    // same way rather than trusted.
    // MC-111: the marker is recorded as "pending" while the restore
    // runs and upgraded to "consumed" only after the restore has
    // succeeded (see below) — a crash mid-restore leaves a retryable
    // save instead of a lost one.
    if(!fp)
      return { ok:false, reason:"could not identify the suspended run (" + source + "): no save fingerprint — resume blocked", dead:false };
    var tombOk = false;
    try{ tombOk = _writeTombstone(fp, "pending"); }catch(e){ tombOk = false; }
    if(!tombOk)
      return { ok:false, reason:"could not record save consumption (" + source + "): storage refused the consumed-save marker — resume blocked to prevent a duplicate run", dead:false };
    var result = restoreRun(parsed);
    if(!result.ok){
      // The save was marked consumed but never entered: release the
      // marker (best effort) so the intact save can be retried from
      // its backup. A restore failure after validation is a copy
      // failure and is not expected; leaving the marker in place
      // would destroy a recoverable run.
      try{ _clearTombstone(); }catch(e){}
      // MC-111: a validation failure means the save itself is dead
      // (corrupt — the UI may drop it); a copy failure after
      // validation ("restore failed: ...") is transient, so the save
      // reports retryable instead of dead.
      var copyFailure = (result.reason || "").indexOf("restore failed:") === 0;
      return { ok:false, reason:result.reason, dead:!copyFailure };
    }
    // The restore succeeded: record the consumption in this process
    // (a duplicate resume is blocked even if the deletes below
    // fail), delete the keys, and upgrade the tombstone from
    // "pending" to "consumed". Either protection alone suffices —
    // the keys are gone, or the tombstone blocks a re-resume — so
    // an upgrade failure after successful deletes is harmless.
    try{ _consumedFingerprints[fp] = true; }catch(e){}
    var delP = false, delB = false;
    try{ delP = _deleteSuspendKeyVerified(SUSPEND_KEY); }catch(e){ delP = false; }
    try{ delB = _deleteSuspendKeyVerified(SUSPEND_BACKUP_KEY); }catch(e){ delB = false; }
    try{ _writeTombstone(fp, "consumed"); }catch(e){}
    result.consumed = (delP && delB) ? "deleted" : "tombstone";
    return result;
  }
  var primaryJson = null, primaryReadFailed = false;
  try{
    if(typeof storageGet === "function" && typeof SUSPEND_KEY !== "undefined")
      primaryJson = storageGet(SUSPEND_KEY);
  }catch(e){ primaryReadFailed = true; }
  var primaryResult = null;
  if(primaryJson !== null && primaryJson !== undefined) primaryResult = _tryCandidate(primaryJson, "primary");
  if(primaryResult && primaryResult.ok) return primaryResult;
  // Primary absent, unreadable, corrupt, or already consumed: fall
  // back to the backup. (An absent primary with a live backup happens
  // when a suspend was interrupted between its backup write and its
  // primary write.)
  var backupJson = null, backupReadFailed = false;
  if(SUSPEND_BACKUP_KEY){
    try{
      if(typeof storageGet === "function") backupJson = storageGet(SUSPEND_BACKUP_KEY);
    }catch(e){ backupReadFailed = true; }
  }
  var backupResult = null;
  if(backupJson !== null && backupJson !== undefined) backupResult = _tryCandidate(backupJson, "backup");
  if(backupResult && backupResult.ok) return backupResult;
  // Neither candidate resumed. Say exactly what is left, so the UI
  // knows whether the stored suspends are dead (safe to drop) or the
  // failure was transient (keep them for a retry). The prefix is
  // neutral on purpose: the detail after it says WHY (corrupt,
  // already consumed, or — MC-085 — consumption blocked), and
  // calling a blocked-consumption failure "corrupt" would mislead
  // the player into dropping a recoverable run.
  var pDead = !!(primaryResult && primaryResult.dead);
  var bDead = !!(backupResult && backupResult.dead);
  var pConsumed = !!(primaryResult && primaryResult.consumed);
  var bConsumed = !!(backupResult && backupResult.consumed);
  if(primaryResult && backupResult)
    return { ok:false,
      reason:"suspended run could not be resumed (primary and backup): " + backupResult.reason,
      unresumable: pDead && bDead, consumed: pConsumed && bConsumed };
  if(primaryResult)
    return { ok:false, reason:"suspended run could not be resumed: " + primaryResult.reason,
      unresumable: pDead, consumed: pConsumed };
  if(backupResult)
    return { ok:false, reason:"suspended run could not be resumed (backup): " + backupResult.reason,
      unresumable: bDead, consumed: bConsumed };
  if(primaryReadFailed || backupReadFailed)
    return { ok:false, reason:"suspended run is unreadable: storage read failed", unresumable:false };
  return { ok:false, reason:"no suspended run", unresumable:false };
}

/* MC-053: Continue is offered when EITHER the primary or the backup
 * holds a resumable, not-yet-consumed save. A candidate must parse,
 * pass the deep validator, and not match the consumed tombstone — a
 * present-but-corrupt key alone never offers Continue. */
function hasSuspendedRun(){
  try{
    if(typeof storageGet !== "function" || typeof SUSPEND_KEY === "undefined") return false;
    var tomb = null;
    try{ tomb = _readTombstoneEntry(); }catch(e){ tomb = null; }
    var primary = null;
    try{ primary = storageGet(SUSPEND_KEY); }catch(e){ primary = null; }
    if(primary !== null && primary !== undefined && _candidateResumable(primary, tomb)) return true;
    if(SUSPEND_BACKUP_KEY){
      var backup = null;
      try{ backup = storageGet(SUSPEND_BACKUP_KEY); }catch(e){ backup = null; }
      if(backup !== null && backup !== undefined && _candidateResumable(backup, tomb)) return true;
    }
  }catch(e){}
  return false;
}
