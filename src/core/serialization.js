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
 * {version:2, seed, rngState, floorNum, player, enemies, items, grid,
 * stairs, gold, kills, turnCount, relics, classId, difficultyId, traps,
 * shrines, vaults, fountains, lastReliefFloor, ...}; restoreRun(json)
 * validates everything BEFORE mutating any game state and returns
 * {ok:true} or {ok:false, reason} — corrupted JSON and unknown schema
 * versions fail cleanly and never throw. The RNG stream position
 * (RNG._state) is saved and restored, so the run continues
 * deterministically after a restore. UI wiring is Phase 7;
 * suspendRun() / resumeRun() are the proven primitives.
 *
 * Phase 7 WS-2 (save v2, D-7.4/D-7.5): SERIAL_VERSION 1 -> 2.
 * serializeRun() now includes shrines, vaults, fountains and
 * lastReliefFloor (guarded with typeof: mysteries.js / pacing.js may be
 * absent in a partial harness boot). restoreRun() accepts v1 saves via
 * migration: the missing v2 fields default to empty arrays / 0 and the
 * restored run records migratedFrom:1 on runStats. suspendRun() writes
 * the primary SUSPEND_KEY AND the backup SUSPEND_BACKUP_KEY, then reads
 * the primary back and validates it before returning ok; resumeRun()
 * falls back to the backup when the primary is corrupt/unreadable, and
 * deletes BOTH keys on a successful resume. suspendRun() refuses unless
 * gameState === "playing", so a suspend can never become a checkpoint
 * taken from the start / dead / won screens.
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
function resetRunStats(){
  if(typeof newRunStats === "function") runStats = newRunStats();
  else runStats = { kills:0, bossesSlain:0, eliteKills:0, floorsReached:1,
    wins:0, deaths:0, goldEarned:0, goldSpent:0, potionsDrunk:0,
    relicsFound:0, cursedRelicsFound:0, secretsFound:0, merchantBuys:0,
    trapsSurvived:0, loreFound:0, turns:0, classId:"knight", difficultyId:"wanderer",
    seed:0, nightmareWins:0,
    damageDealt:0, damageTaken:0, dodges:0, overheal:0,
    lastDamageSource:null,
    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 } };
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
   failure never breaks the end screen — recordRun is guarded. */
function endRun(won){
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
  // unless this run used today's daily seed, so random and custom-seeded
  // runs never touch the daily best. Guarded like recordRun: a storage
  // failure never breaks the end screen.
  try{
    if(typeof recordDailyResult === "function") recordDailyResult(summary);
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: recordDailyResult failed: " + e.message);
  }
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

/* ---- Save / load ---- */
function serializeRun(){
  var playerCopy = _deepCopy(player);
  var enemiesCopy = _deepCopy(enemies);
  var itemsCopy = _deepCopy(items);
  var gridCopy = _deepCopy(grid);
  var stairsCopy = (typeof stairs === "undefined" || stairs === null) ? null : _deepCopy(stairs);
  var trapsCopy = [];
  try{ if(typeof traps !== "undefined" && traps) trapsCopy = _deepCopy(traps) || []; }catch(e){}
  if(playerCopy === null || enemiesCopy === null || itemsCopy === null || gridCopy === null) return null;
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
  var save = {
    version:SERIAL_VERSION,
    seed:(typeof getRunSeed === "function") ? getRunSeed() : 0,
    rngState:(typeof RNG !== "undefined" && RNG) ? RNG._state : 0,
    floorNum:floorNum,
    player:playerCopy,
    enemies:enemiesCopy,
    items:itemsCopy,
    grid:gridCopy,
    stairs:stairsCopy,
    gold:gold,
    kills:kills,
    turnCount:turnCount,
    relics:(player && player.relics) ? _deepCopy(player.relics) || [] : [],
    classId:(player && player.classId) ? player.classId : (runStats ? runStats.classId : "knight"),
    difficultyId:runStats ? runStats.difficultyId : "wanderer",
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
    stats:_deepCopy(runStats) || null
  };
  try{ return JSON.stringify(save); }catch(e){ return null; }
}

function _isNum(v){ return typeof v === "number" && !isNaN(v); }

/* Validate a parsed save object without touching game state. Returns
   null when valid, else a human-readable reason. Accepts version 1
   (migration: the v2 fields are optional and default on restore) and
   version 2 (the v2 fields are required and must be well-typed);
   any other version fails. */
function _validateSave(save){
  if(!save || typeof save !== "object" || Array.isArray(save)) return "save is not an object";
  if(save.version !== 1 && save.version !== SERIAL_VERSION) return "unsupported version: " + save.version;
  if(!_isNum(save.seed)) return "missing/invalid seed";
  if(!_isNum(save.floorNum) || save.floorNum < 1 || save.floorNum > 25) return "invalid floorNum: " + save.floorNum;
  if(!save.player || typeof save.player !== "object") return "missing player";
  if(!_isNum(save.player.x) || !_isNum(save.player.y) ||
     !_isNum(save.player.hp) || !_isNum(save.player.maxhp)) return "invalid player fields";
  if(!Array.isArray(save.grid) || save.grid.length === 0) return "missing/invalid grid";
  for(var y=0;y<save.grid.length;y++) if(!Array.isArray(save.grid[y])) return "grid row " + y + " is not an array";
  if(!Array.isArray(save.enemies)) return "missing/invalid enemies";
  if(!Array.isArray(save.items)) return "missing/invalid items";
  if(!_isNum(save.gold) || !_isNum(save.kills) || !_isNum(save.turnCount)) return "invalid gold/kills/turnCount";
  // Phase 7 WS-2 (D-7.4): v2 feature state. A v2 save must carry all
  // four fields with the right types; a v1 save has none of them and
  // is migrated on restore. A v2 save with a mistyped field is
  // corrupt, not migratable — it fails here, before any mutation.
  if(save.version === SERIAL_VERSION){
    if(!Array.isArray(save.shrines)) return "missing/invalid shrines";
    if(!Array.isArray(save.vaults)) return "missing/invalid vaults";
    if(!Array.isArray(save.fountains)) return "missing/invalid fountains";
    if(!_isNum(save.lastReliefFloor)) return "missing/invalid lastReliefFloor";
  } else {
    if(save.shrines !== undefined && !Array.isArray(save.shrines)) return "invalid shrines";
    if(save.vaults !== undefined && !Array.isArray(save.vaults)) return "invalid vaults";
    if(save.fountains !== undefined && !Array.isArray(save.fountains)) return "invalid fountains";
    if(save.lastReliefFloor !== undefined && !_isNum(save.lastReliefFloor)) return "invalid lastReliefFloor";
  }
  if(save.gameState !== undefined && save.gameState !== "playing") return "cannot restore a finished run (gameState: " + save.gameState + ")";
  return null;
}

/* Restore a run from a JSON string (or an already-parsed object).
   Validates fully first, so a failed restore leaves the live run
   untouched. Returns {ok:true} or {ok:false, reason}. Never throws. */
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
  try{
    if(typeof RNG !== "undefined" && RNG && typeof RNG.setSeed === "function") RNG.setSeed(save.seed);
    if(_isNum(save.rngState) && typeof RNG !== "undefined" && RNG) RNG._state = save.rngState;
    floorNum = save.floorNum;
    player = _deepCopy(save.player);
    enemies = _deepCopy(save.enemies);
    items = _deepCopy(save.items);
    grid = _deepCopy(save.grid);
    stairs = (save.stairs === null || save.stairs === undefined) ? null : _deepCopy(save.stairs);
    gold = save.gold;
    kills = save.kills;
    turnCount = save.turnCount;
    gameState = "playing";
    if(Array.isArray(save.floats)) floats = _deepCopy(save.floats);
    if(Array.isArray(save.messages)) messages = _deepCopy(save.messages);
    if(_isNum(save.totalPotionsDrunk)) totalPotionsDrunk = save.totalPotionsDrunk;
    if(_isNum(save.genPotionsPlaced)) genPotionsPlaced = save.genPotionsPlaced;
    if(_isNum(save.genPotionsBefore)) genPotionsBefore = save.genPotionsBefore;
    if(_isNum(save.genDrunkBefore)) genDrunkBefore = save.genDrunkBefore;
    if(save.genWeaponDueIdx !== undefined) genWeaponDueIdx = save.genWeaponDueIdx;
    if(_isNum(save.lastGenAttempts)) lastGenAttempts = save.lastGenAttempts;
    if(Array.isArray(save.traps) && typeof traps !== "undefined") traps = _deepCopy(save.traps);
    // Phase 7 WS-2 (D-7.4): v2 feature state. A v1 save carries none
    // of these fields: they default to empty arrays / 0 — the
    // documented one-time migration cost (that floor's shrines /
    // vaults / fountains were generated live under v1 and never
    // serialised, so they are lost, not re-placed). A v2 save restores
    // them exactly (validated as arrays / number by _validateSave
    // before any mutation above). Guarded with typeof so a partial
    // harness boot without mysteries.js / pacing.js never throws.
    var migrated = (save.version === 1);
    if(Array.isArray(save.shrines) && typeof shrines !== "undefined") shrines = _deepCopy(save.shrines);
    else if(typeof shrines !== "undefined") shrines = [];
    if(Array.isArray(save.vaults) && typeof vaults !== "undefined") vaults = _deepCopy(save.vaults);
    else if(typeof vaults !== "undefined") vaults = [];
    if(Array.isArray(save.fountains) && typeof fountains !== "undefined") fountains = _deepCopy(save.fountains);
    else if(typeof fountains !== "undefined") fountains = [];
    if(_isNum(save.lastReliefFloor) && typeof lastReliefFloor !== "undefined") lastReliefFloor = save.lastReliefFloor;
    else if(typeof lastReliefFloor !== "undefined") lastReliefFloor = 0;
    if(save.stats && typeof save.stats === "object") runStats = _deepCopy(save.stats);
    if(migrated && runStats) runStats.migratedFrom = 1;
    if(save.classId && player) player.classId = save.classId;
    if(save.difficultyId && runStats) runStats.difficultyId = save.difficultyId;
    if(save.relics && player) player.relics = _deepCopy(save.relics);
  }catch(e){
    return { ok:false, reason:"restore failed: " + e.message };
  }
  try{ if(typeof updateHUD === "function") updateHUD(); }catch(e){}
  return migrated ? { ok:true, migratedFrom:1 } : { ok:true };
}

/* ---- Suspend / resume (Phase 7 UI calls these) ----
 * Phase 7 WS-2 (D-7.5): atomic suspend + no-checkpoint-exploit.
 *
 * suspendRun() refuses unless gameState === "playing" — no suspend
 * from the start / dead / won screens, so a suspend can never be a
 * checkpoint taken outside a live run. It then writes the backup key
 * FIRST and the primary second, and reads the primary back and
 * validates it (JSON.parse + _validateSave) before returning ok.
 * Backup-first ordering is deliberate: if the primary write throws,
 * the pre-existing primary is still intact, so the old suspend
 * survives; if the backup write throws, nothing was overwritten at
 * all. On any failure after writes began, the previously stored
 * primary + backup are restored best-effort, so a failed suspend
 * leaves any pre-existing suspend intact whenever the storage layer
 * allows it. A write failure returns {ok:false} and never reports ok
 * for a half-written primary.
 *
 * resumeRun() reads the primary; when it is corrupt or unreadable it
 * falls back to the backup. A successful resume deletes BOTH keys, so
 * the suspend is consumed — a second resume fails with
 * "no suspended run". A failed resume deletes nothing and leaves the
 * live run untouched (restoreRun validates before mutating). */
function suspendRun(){
  try{
    if(typeof gameState !== "undefined" && gameState !== "playing")
      return { ok:false, reason:"cannot suspend while gameState is '" + gameState + "'" };
  }catch(e){}
  var json = null;
  try{ json = serializeRun(); }catch(e){ return { ok:false, reason:"serialize failed: " + e.message }; }
  if(json === null) return { ok:false, reason:"serialize failed" };
  if(typeof storageSet !== "function" || typeof SUSPEND_KEY === "undefined")
    return { ok:false, reason:"no storage available" };
  // Capture the pre-existing suspend so a failed write can put it back.
  var oldPrimary = null, oldBackup = null;
  try{ if(typeof storageGet === "function") oldPrimary = storageGet(SUSPEND_KEY); }catch(e){}
  try{ if(typeof storageGet === "function" && SUSPEND_BACKUP_KEY) oldBackup = storageGet(SUSPEND_BACKUP_KEY); }catch(e){}
  function _restoreOld(){
    try{
      if(oldPrimary !== null && oldPrimary !== undefined) storageSet(SUSPEND_KEY, oldPrimary);
      else if(typeof storageRemove === "function") storageRemove(SUSPEND_KEY);
    }catch(e){}
    try{
      if(SUSPEND_BACKUP_KEY){
        if(oldBackup !== null && oldBackup !== undefined) storageSet(SUSPEND_BACKUP_KEY, oldBackup);
        else if(typeof storageRemove === "function") storageRemove(SUSPEND_BACKUP_KEY);
      }
    }catch(e){}
  }
  try{
    // Backup first, primary second (see header note above).
    if(SUSPEND_BACKUP_KEY && !storageSet(SUSPEND_BACKUP_KEY, json))
      return { ok:false, reason:"storage write failed (backup)" };
    if(!storageSet(SUSPEND_KEY, json)){
      _restoreOld();
      return { ok:false, reason:"storage write failed" };
    }
  }catch(e){
    _restoreOld();
    return { ok:false, reason:"suspend failed: " + e.message };
  }
  // Read the primary back and validate it before reporting ok — a
  // half-written or truncated primary must never pass as a suspend.
  var checkJson = null;
  try{
    if(typeof storageGet === "function") checkJson = storageGet(SUSPEND_KEY);
  }catch(e){ _restoreOld(); return { ok:false, reason:"suspend read-back failed: " + e.message }; }
  if(checkJson === null || checkJson === undefined){
    _restoreOld();
    return { ok:false, reason:"suspend read-back failed: primary missing after write" };
  }
  var parsed = null;
  try{ parsed = JSON.parse(checkJson); }catch(e){
    _restoreOld();
    return { ok:false, reason:"suspend read-back failed: primary is not valid JSON" };
  }
  var verr = null;
  try{ verr = _validateSave(parsed); }catch(e){ verr = "validation failed: " + e.message; }
  if(verr){
    _restoreOld();
    return { ok:false, reason:"suspend read-back failed: " + verr };
  }
  return { ok:true };
}

function resumeRun(){
  var json = null;
  var primaryReason = null;
  try{
    if(typeof storageGet === "function" && typeof SUSPEND_KEY !== "undefined")
      json = storageGet(SUSPEND_KEY);
  }catch(e){ primaryReason = "unreadable: " + e.message; }
  if(json !== null && json !== undefined){
    var result = restoreRun(json);
    if(result.ok){
      try{ if(typeof storageRemove === "function") storageRemove(SUSPEND_KEY); }catch(e){}
      try{ if(typeof storageRemove === "function" && SUSPEND_BACKUP_KEY) storageRemove(SUSPEND_BACKUP_KEY); }catch(e){}
      return result;
    }
    primaryReason = result.reason;
  }
  // Primary absent, unreadable, or corrupt: fall back to the backup.
  // (An absent primary with a live backup happens when a suspend was
  // interrupted between its backup write and its primary write.)
  if(SUSPEND_BACKUP_KEY){
    var backupJson = null;
    try{
      if(typeof storageGet === "function") backupJson = storageGet(SUSPEND_BACKUP_KEY);
    }catch(e){ backupJson = null; }
    if(backupJson !== null && backupJson !== undefined){
      var backupResult = restoreRun(backupJson);
      if(backupResult.ok){
        try{ if(typeof storageRemove === "function") storageRemove(SUSPEND_KEY); }catch(e){}
        try{ if(typeof storageRemove === "function") storageRemove(SUSPEND_BACKUP_KEY); }catch(e){}
        return backupResult;
      }
      return { ok:false, reason:"suspended run is corrupt (primary and backup): " + backupResult.reason };
    }
  }
  if(json === null || json === undefined)
    return { ok:false, reason:"no suspended run" };
  return { ok:false, reason:"suspended run is corrupt: " + (primaryReason || "unreadable") };
}

function hasSuspendedRun(){
  try{
    if(typeof storageGet === "function" && typeof SUSPEND_KEY !== "undefined")
      return storageGet(SUSPEND_KEY) !== null;
  }catch(e){}
  return false;
}
