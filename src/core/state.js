/*
 * src/core/state.js
 * Defines: grid, player, enemies, items, stairs, floorNum, kills, gold,
 *   gameState, floats, messages, turnCount, totalPotionsDrunk,
 *   genPotionsPlaced, genPotionsBefore, genDrunkBefore, genWeaponDueIdx,
 *   lastGenAttempts, resetRun, enemyAt, itemAt, isFloor, freeTile
 * Uses: RNG (rng.js), COLS, ROWS, TILE_FLOOR (config.js), genFloor
 *   (dungeon/generation.js), logMsg, updateHUD (presentation/interface.js)
 * Source: app/index.html lines 184-211 and 286-289 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 184-211 and 286-289 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";
/* ================= State ================= */
var grid, player, enemies, items, stairs, floorNum, kills, gold, gameState;
var floats = [];      // floating damage numbers
var messages = [];
var turnCount = 0;
/* G04 — generation-validation bookkeeping: what the last genFloor attempt
   placed / was owed, so validateFloor() can account for potions picked up
   or drunk and weapons picked up since generation. */
var totalPotionsDrunk = 0;
var genPotionsPlaced = 0;
var genPotionsBefore = 1;
var genDrunkBefore = 0;
var genWeaponDueIdx = null;
var lastGenAttempts = 0;
/* MC9 Wave C (§4.6 experiment #1, weapon lag): the corridor tile the
   last generated floor's due weapon was placed on ({x, y}), or null when
   it stayed at its scatter tile. Set by genFloorAttempt() (P3 corridor
   placement on floors 1-2, relocate on floors 6-8); read by harnesses
   only — gameplay never uses it. Null outside a generation attempt. */
var genWeaponCorridorTile = null;
/* MC-121: the tile ({x, y}) and amount of the gold cache placed when
   no weapon is due (the player already holds the ceiling-top weapon
   for this floor), or null when a weapon was due instead. Set by
   genFloorAttempt() / genFallbackFloor(); read by harnesses only —
   gameplay never uses it. Null outside a generation attempt. */
var genWeaponCacheTile = null;
/* MC-102: true when the last genFloor() fell back to the guaranteed-valid
   rescue floor because every attempt failed validation (see
   generation.js genFallbackFloor). Reset by every genFloor() call; a
   harness can assert it stays false across normal generation, so the
   fallback can never silently mask a systematic generation failure. */
var lastGenFallback = false;
/* MC-135: true when the last generation recovery built the static
   boss-floor arena (genStaticBossFloor, generation.js) because every
   generator attempt AND the same-floor regeneration had failed. Reset
   by every genFloor() call (like lastGenFallback); read by harnesses
   and by any UI that reports the recovery. False after any successful
   generation — the arena is a recovery marker, not a floor property. */
var lastGenStaticArena = false;
/* MC-126: the last total generation failure ({reason, floor, attempts,
   at}), or null when the last genFloor() succeeded. Set only when every
   attempt AND the fallback failed — the previous floor was restored
   (see generation.js) and the caller owns the customer-facing
   recovery. Never set by a successful generation (not even a fallback
   success). Read by harnesses and by any UI that reports the failure;
   gameplay never branches on it. */
var lastGenFailure = null;
/* MC-087: whether the current generation attempt plans a vault (and
   therefore reserves one enemy-budget point for its elite guard).
   Set by genFloorAttempt() before enemy placement; read by
   placeVaults() instead of re-rolling, so the reserve and the vault
   always agree. Null outside a generation attempt. */
var genVaultPlanned = null;

function resetRun(classId, seedOverride){
  // MC-134: enemy-phase state never survives into a fresh run. The
  // Arm B phase flag is cleared by enemyTurn's try/finally on every
  // exit, but a run that ended abnormally (or a harness that injected
  // a stale flag) must not carry it into the next run — clear it here,
  // before any turn can run. Guarded: combat.js may be absent in a
  // partial harness boot.
  try{ if(typeof _mc9ArmbInPhase !== "undefined") _mc9ArmbInPhase = false; }catch(e){}
  // Phase 3 (WS-2): the run's class (default Knight). An unknown id falls
  // back to Knight so a bad selection can never break a run.
  classId = (typeof getClass === "function" && getClass(classId)) ? classId : "knight";
  floorNum = 1; kills = 0; gold = 0; turnCount = 0;
  // MC-129/130: the dose residues are per-run state — a fresh run
  // never inherits the previous run's residues or floor markers.
  // resetRun is the single new-run seam (startGame, startDailyRun,
  // every harness entry), so this one call covers death, victory
  // and abandonment alike. Guarded: combat.js may be absent in a
  // partial harness boot.
  if(typeof mc9DoseReset === "function") mc9DoseReset();
  // WS-5: feature state is floor-scoped — reset per run so a fresh run
  // never inherits a previous run's traps / merchant / secret room.
  // Guarded: features.js may be absent in a partial harness boot.
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // WS-4 (Phase 4): relief pacing — a fresh run starts with no relief
  // yet (lastReliefFloor 0 = "before floor 1") and no fountains.
  // Guarded: pacing.js may be absent in a partial harness boot.
  if(typeof lastReliefFloor !== "undefined") lastReliefFloor = 0;
  if(typeof fountains !== "undefined") fountains = [];
  // Phase 4 WS-2: seeded runs — the single seed seam. An explicit seed
  // (daily run or player-entered) replaces the Math.random() fresh seed,
  // so the same seed + same actions always reproduces the same run.
  // All seeded paths go through this one seam; nothing else sets the
  // run seed. An omitted / null / empty seed keeps the old random
  // behaviour exactly.
  if(typeof seedOverride !== "undefined" && seedOverride !== null && seedOverride !== ""){
    RNG.setSeed(seedOverride);
  } else {
    RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
  }
  runDifficulty = difficultyId; // WS-1: difficulty is part of the run seed record
  var cls = getClass(classId);
  // WS-4: relic/effect fields (relics.js ensureRelicFields() defaults them
  // on any player object, but resetRun owns the canonical fresh-run shape)
  // + consumables (WS-5: bomb/bandage/smoke counts, keys B/N/V). The
  // classAtkBonus / classCritBonus / classDodgeBonus fields bridge WS-2's
  // class helpers into WS-4's relic helpers (getPlayerAtk /
  // getCritChance / getDodgeChance read them). Delver starts with +1
  // potion over the class baseline (WS-1 startingPotions()).
  player = { x:1, y:1, hp:cls.hp, maxhp:cls.hp, weaponIdx:classStartingWeapon(classId),
             potions:Math.max(cls.potions, startingPotions()), flash:0, classId:cls.id,
             classAtkBonus:classBonusAtk(classId), classCritBonus:classCritChance(classId),
             classDodgeBonus:classDodgeChance(classId),
             relics:[], bonusMaxHp:0, bonusAtk:0, potionBonus:0, goldMult:1,
             critChance:0, dodgeChance:0, lifesteal:0, thorns:0, relicDeltas:{},
             milestoneBoons:[], milestoneBonus:{atk:0, maxHp:0, potionBonus:0, thorns:0, lifesteal:0},
             pendingRelicOffer:null, deferredTileEntry:null,
             consumables:{bomb:1, bandage:1, smoke:0} };
  gameState = "playing";
  if(typeof resetRunStats === "function") resetRunStats();
  // WS-6 ordering: runStats.classId / difficultyId must be set AFTER
  // resetRunStats() (it zeroes them to knight / wanderer).
  // The difficultyId assignment is an integration fix: WS-1's patch set
  // only the runDifficulty global, so endRun() could never see a
  // Nightmare win (nightmareWins stayed 0). runStats.seed is NOT set
  // here on purpose: the run's effective seed can be re-set after
  // resetRun (harnesses do), so a resetRun-time capture goes stale
  // and breaks serialize determinism (WS-6 C6); runSummary() resolves
  // the true seed live from getRunSeed() instead.
  if(typeof runStats !== "undefined" && runStats){
    runStats.classId = classId;
    runStats.difficultyId = difficultyId;
  }
  // MC-126: generation can fail outright (every attempt + the fallback
  // fail). The old code let the throw escape resetRun, which left the
  // application unusable. genFloor() now restores the previous floor
  // and reports instead of throwing. A generation failure on an
  // UNSEEDED run is usually seed-specific, so retry twice with fresh
  // random seeds before giving up; a SEEDED run is never silently
  // re-seeded (the requested seed is part of the run's identity — a
  // daily seed must stay the daily layout — so a seeded failure is
  // reported, not papered over). On total failure the run never
  // starts: gameState returns to "start" (the start screen over the
  // restored backdrop) and the caller gets {ok:false, reason}.
  var _seeded = (typeof seedOverride !== "undefined" && seedOverride !== null && seedOverride !== "");
  var _gen = genFloor();
  for(var _gr = 0; _gr < 2 && !_seeded && !(_gen && _gen.ok); _gr++){
    try{ RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1); }catch(e){}
    _gen = genFloor();
  }
  if(!(_gen && _gen.ok)){
    gameState = "start";
    if(typeof logMsg === "function") logMsg("The crypt could not be opened (" + ((_gen && _gen.reason) || "generation failed") + "). Nothing was lost — try again.");
    if(typeof updateHUD === "function"){ try{ updateHUD(); }catch(e){} }
    return { ok:false, reason:(_gen && _gen.reason) || "generation failed" };
  }
  messages = [];
  logMsg("You descend into the Mossy Crypt as a " + cls.name + ". Find the stairs down.");
  // Phase 4 WS-5: apply the selected starting boon (if any) to the fresh
  // player. Must run AFTER messages are cleared + the intro line is
  // logged (above) so the boon line survives in the log, and BEFORE
  // updateHUD() so the HUD shows the boon-adjusted HP / potions.
  if(typeof applyStartingBoon === "function") applyStartingBoon(player);
  // MC-076: record which boon (if any) this run started with, so the
  // run summary carries it and recordDailyResult() can validate the
  // daily's fixed config (no starting boon). A run with no boon
  // records "none" — never undefined — so the check is strict.
  if(typeof runStats !== "undefined" && runStats){
    var boonId = "none";
    try{
      if(player && player.boonApplied && typeof getSelectedBoon === "function"){
        var sel = getSelectedBoon();
        if(typeof sel === "string" && sel) boonId = sel;
      }
    }catch(e){}
    runStats.startingBoonId = boonId;
  }
  updateHUD();
  // MC-120: a fresh run never inherits a stale relic-offer overlay —
  // the player is new (pendingRelicOffer null above), so the overlay
  // renders itself hidden. Guarded: a partial harness boot may not
  // have the overlay module loaded.
  try{ if(typeof renderRelicOfferOverlay === "function") renderRelicOfferOverlay(); }catch(e){}
  return { ok:true };
}


/* ---- app/index.html lines 286-289 (tile / entity lookup helpers) ---- */
function enemyAt(x,y){ for(var i=0;i<enemies.length;i++) if(enemies[i].x===x && enemies[i].y===y) return enemies[i]; return null; }
function itemAt(x,y){ for(var i=0;i<items.length;i++) if(items[i].x===x && items[i].y===y) return items[i]; return null; }
function isFloor(x,y){ return x>=0 && y>=0 && x<COLS && y<ROWS && grid[y][x]===TILE_FLOOR; }
/* MC-077: a free tile is also never the merchant's tile — the merchant
 * is a reserved NPC tile (the hero can never step onto it either:
 * bumping it opens the shop). Every enemy-movement helper routes
 * through freeTile (wander, burrow, blink, retreat, summon, splitter
 * children), so this one exclusion covers them all; stepToward's BFS
 * has its own inline checks and excludes it separately. Guarded: the
 * merchant lives in features.js, which loads after state.js, and a
 * partial harness boot may not have it at all. */
function freeTile(x,y){ return isFloor(x,y) && !enemyAt(x,y) && !(player.x===x && player.y===y) && !(stairs && stairs.x===x && stairs.y===y) && !(typeof merchantAt === "function" && merchantAt(x, y)); }
