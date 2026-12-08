/* src/progression/pacing.js — WS-4 (Phase 4)
 * Near-term goals + reward pacing (design §1 rows 6–7, §5 freezes).
 *
 * - HUD objective line: objectiveText() states the current floor goal.
 * - Relief pacing: a relief room (merchant or fountain) at least every
 *   4 floors. pacing.js tracks lastReliefFloor across floors within a
 *   run (reset in resetRun, patch spec §2); generation calls reliefDue()
 *   + placeFountain() + noteReliefFloor() in the feature-hook phase
 *   (patch spec §1), and notes merchant floors as relief floors too.
 * - Fountains: one per relief floor, on a free room tile (never the
 *   spawn, stairs, an enemy, an item, a trap, the merchant, or another
 *   fountain). Stepping on a fountain heals 10 HP once per floor, then
 *   it runs dry (feature state fountains=[] with a used flag, following
 *   the traps pattern in dungeon/features.js).
 * - pacingAudit(): generates full 25-floor campaigns across seeds and
 *   difficulties and asserts the relief gap (≤ 4 floors) and the
 *   relic-source gap (≤ 3 floors for floors ≥ 3). Elites already spawn
 *   1–2/floor from floor 3, so the relic audit measures the bound
 *   rather than changing generation.
 *
 * Globals defined: lastReliefFloor, fountains, FOUNTAIN_HEAL,
 *   FOUNTAIN_SPRITE, reliefDue, noteReliefFloor, fountainAt,
 *   placeFountain, drinkFromFountain, objectiveText, pacingAudit
 * Globals used: RNG, rnd, choice, dist (core/rng.js), COLS, ROWS,
 *   LAST_FLOOR (core/config.js), floorNum, player, enemies, items,
 *   stairs, gameState, isFloor, enemyAt, itemAt (core/state.js),
 *   isBossFloor (dungeon/biomes.js), trapAt (dungeon/features.js),
 *   merchant (dungeon/features.js), BOSS_TABLE (combat/bosses.js,
 *   fallback only), genFloor, resetRun, setDifficulty, difficultyId
 *   (core/*, dungeon/generation.js), logMsg, addFloat, updateHUD
 *   (presentation/*), sfx (presentation/audio.js)
 *
 * Load order (coordinator registers): after src/dungeon/features.js
 * (trapAt + the feature-state pattern), before src/combat/enemies.js.
 * Every cross-module reference is call-time, never load-time, so the
 * module also boots safely in a partial harness that appends it after
 * the full game script (see tests/harness/mc-phase4-ws4.cjs).
 * All gameplay randomness flows through the seeded RNG (G02).
 */
"use strict";

/* ================= Relief tracking ================= */
// Floor of the most recent relief room (merchant or fountain) in this
// run. 0 means "before floor 1" — the run starts fresh, fed and watered,
// so the first relief is due by floor 4 at the latest. Reset in
// resetRun (patch spec §2); noted by generation (patch spec §1).
var lastReliefFloor = 0;

// True when the gap from the last relief floor would otherwise exceed
// 3 floors — i.e. this floor needs a fountain (or is a merchant floor,
// which the generation patch notes before asking).
function reliefDue(floorNumArg){
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  return (f - lastReliefFloor) > 3;
}

// Record that floor f holds a relief room (merchant placed, or fountain
// placed). Never moves backwards: a stale or duplicate note cannot
// shrink the tracked gap.
function noteReliefFloor(f){
  if(typeof f !== "number") return;
  if(f > lastReliefFloor) lastReliefFloor = f;
}

/* ================= Fountains ================= */
// Floor-scoped, like traps: reset every genFloorAttempt (patch spec §1)
// and every resetRun (patch spec §2).
var fountains = [];          // {x, y, used} — used = run dry
var FOUNTAIN_HEAL = 10;      // HP restored by one drink (design §5)
var FOUNTAIN_SPRITE = "prop-fountain";  // Phase 5 WS-4: sprite id for the
  // renderer (src/presentation/sprites-items.js). Replaces the old
  // fountain-emoji display constant, which no logic ever read.

function fountainAt(x, y){
  for(var i = 0; i < fountains.length; i++)
    if(fountains[i].x === x && fountains[i].y === y) return fountains[i];
  return null;
}

// Is (x,y) a legal fountain tile? Free room tile, never the player spawn,
// the stairs, an enemy, an item, a trap, the merchant, or another
// fountain — the same exclusion set placeTraps uses, plus fountains.
function _fountainTileOk(x, y){
  if(!isFloor(x, y)) return false;
  if(dist(x, y, player.x, player.y) < 2) return false;
  if(stairs && x === stairs.x && y === stairs.y) return false;
  if(enemyAt(x, y) || itemAt(x, y)) return false;
  if(typeof trapAt === "function" && trapAt(x, y)) return false;
  if(fountainAt(x, y)) return false;
  if(typeof merchant !== "undefined" && merchant && merchant.x === x && merchant.y === y) return false;
  return true;
}

// Place one fountain on a free room tile. Seeded random tries first
// (like placeTraps), then a deterministic row-major sweep so a fountain
// is placed whenever any free tile exists at all. Returns the fountain
// object, or null when the floor has no free tile. Does NOT call
// noteReliefFloor — the generation patch notes the floor only when this
// returns non-null (patch spec §1).
function placeFountain(gridArg, rooms, floorNumArg){
  if(!rooms || !rooms.length) return null;
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  var tries = 0;
  while(tries < 200){
    tries++;
    var r = choice(rooms);
    var x = rnd(r.x, r.x + r.w - 1), y = rnd(r.y, r.y + r.h - 1);
    if(_fountainTileOk(x, y)){
      var fn = { x: x, y: y, used: false };
      fountains.push(fn);
      logMsg("A fountain bubbles on this floor — its waters restore " + FOUNTAIN_HEAL + " HP.");
      return fn;
    }
  }
  for(var yy = 0; yy < ROWS; yy++) for(var xx = 0; xx < COLS; xx++){
    if(_fountainTileOk(xx, yy)){
      var fn2 = { x: xx, y: yy, used: false };
      fountains.push(fn2);
      logMsg("A fountain bubbles on this floor — its waters restore " + FOUNTAIN_HEAL + " HP.");
      return fn2;
    }
  }
  return null;
}

// Drink from a fountain: heals FOUNTAIN_HEAL HP (clamped to the missing
// HP, like drinkPotion's G03 reporting), then the fountain runs dry.
// Called from the tryMove step-on branch (patch spec §3). A fountain is
// only consumed when it actually heals — stepping on one at full health
// wastes nothing, and the log says so honestly. Returns the HP restored.
function drinkFromFountain(fnt){
  if(!fnt || fnt.used) return 0;
  var healed = Math.min(player.maxhp - player.hp, FOUNTAIN_HEAL);
  if(healed <= 0){
    logMsg("You are already at full health — the fountain waits.");
    return 0;
  }
  fnt.used = true;
  player.hp += healed;
  addFloat(player.x, player.y, "+" + healed, "#8be08b");
  if(typeof sfx !== "undefined" && sfx.potion) sfx.potion();
  logMsg("You drink from the fountain and recover " + healed + " HP. It runs dry.");
  updateHUD();
  return healed;
}

/* ================= HUD objective line ================= */
// The current floor goal, always truthful, always current (called from
// updateHUD, patch spec §4). Boss floors name the live boss — "Slay the
// Bone King to descend" — with the BOSS_TABLE as fallback when the boss
// object is not on the board yet. Boss names all start with "The ", so
// the prefix is stripped once to avoid "Slay the The Bone King".
function objectiveText(){
  if(typeof isBossFloor === "function" && isBossFloor(floorNum)){
    var bossName = null;
    if(typeof enemies !== "undefined" && enemies){
      for(var i = 0; i < enemies.length; i++)
        if(enemies[i].boss){ bossName = enemies[i].name; break; }
    }
    if(!bossName && typeof BOSS_TABLE !== "undefined" && BOSS_TABLE[floorNum]) bossName = BOSS_TABLE[floorNum].name;
    if(!bossName) bossName = (floorNum === 5) ? "The Bone King" : "the boss";
    if(bossName.substring(0, 4) === "The ") bossName = bossName.substring(4);
    return "Slay the " + bossName + " to descend";
  }
  var last = (typeof LAST_FLOOR !== "undefined") ? LAST_FLOOR : 25;
  return "Find the stairs down — floor " + floorNum + " of " + last;
}

/* ================= Pacing audit ================= */
// Largest gap between consecutive points in a sorted floor list, with
// lo and hi as anchors (so the leading and trailing stretches count).
// E.g. relief floors [3,7,8] over [0..25] give gaps 3, 4, 1, 17 — the
// trailing 17 is the floors-after-the-last-relief stretch.
function _maxGap(points, lo, hi){
  var seq = [lo].concat(points, [hi]);
  var max = 0;
  for(var i = 1; i < seq.length; i++){
    var g = seq[i] - seq[i - 1];
    if(g > max) max = g;
  }
  return max;
}

// One 25-floor campaign: drive generation floor by floor from a fixed
// seed and record which floors hold a relief (merchant or fountain) and
// which floors ≥ 3 hold a relic source (≥ 1 elite, or a merchant
// offering a relic). Returns the two floor lists plus their gaps.
// NOTE: this is a diagnostic — it leaves the run on floor 25 of the
// last campaign and consumes the RNG stream. Callers re-boot or
// resetRun afterwards.
function _pacingCampaign(seed, diffId){
  if(typeof setDifficulty === "function") setDifficulty(diffId);
  var _reset = resetRun("knight");
  if(!(_reset && _reset.ok)){
    // MC-126: the diagnostic used to throw out of resetRun when
    // generation failed; report the failure instead of dying, with
    // the partial floor lists recorded so far (none — the run never
    // started). Callers re-boot or resetRun afterwards, as before.
    return { seed: seed, difficulty: diffId, reliefFloors: [],
      relicFloors: [], maxReliefGap: null, maxRelicGap: null,
      genFailed: true, genFailure: (_reset && _reset.reason) || "resetRun failed" };
  }
  RNG.setSeed(seed);
  var reliefFloors = [], relicFloors = [];
  for(var f = 1; f <= LAST_FLOOR; f++){
    floorNum = f;
    var _gen = null;
    try{ _gen = genFloor(); }catch(e){ _gen = { ok:false, reason:"generation threw: " + (e && e.message ? e.message : String(e)) }; }
    if(!(_gen && _gen.ok)){
      return { seed: seed, difficulty: diffId,
        reliefFloors: reliefFloors, relicFloors: relicFloors,
        maxReliefGap: _maxGap(reliefFloors, 0, LAST_FLOOR),
        maxRelicGap: _maxGap(relicFloors, 3, LAST_FLOOR),
        genFailed: true, genFailure: (_gen && _gen.reason) || "generation failed",
        failedFloor: f };
    }
    var hasRelief = false;
    if(typeof merchant !== "undefined" && merchant) hasRelief = true;
    if(fountains.length) hasRelief = true;
    if(hasRelief) reliefFloors.push(f);
    if(f >= 3){
      var hasRelic = false;
      for(var i = 0; i < enemies.length; i++) if(enemies[i].elite){ hasRelic = true; break; }
      if(!hasRelic && typeof merchant !== "undefined" && merchant && merchant.stock){
        for(var s = 0; s < merchant.stock.length; s++)
          if(merchant.stock[s].type === "relic"){ hasRelic = true; break; }
      }
      if(hasRelic) relicFloors.push(f);
    }
  }
  return {
    seed: seed, difficulty: diffId,
    reliefFloors: reliefFloors, relicFloors: relicFloors,
    maxReliefGap: _maxGap(reliefFloors, 0, LAST_FLOOR),
    maxRelicGap: _maxGap(relicFloors, 3, LAST_FLOOR),
    genFailed: false
  };
}

// Generate full 25-floor campaigns across seeds × difficulties and
// assert the frozen pacing bounds (design §5): relief gap ≤ 4 floors,
// relic-source gap ≤ 3 floors for floors ≥ 3. Returns a report object;
// ok is false (never a throw) when the game is unavailable or any
// campaign breaks a bound — the caller reports the failures.
function pacingAudit(seedList, difficultyList){
  if(typeof genFloor !== "function" || typeof resetRun !== "function" || typeof RNG === "undefined")
    return { ok: false, reason: "pacingAudit needs the full game (genFloor/resetRun/RNG)", campaigns: 0, maxReliefGap: null, maxRelicGap: null, failures: [], perCampaign: [] };
  var seeds = (seedList && seedList.length) ? seedList : [101, 202, 303, 404, 505];
  var diffs = (difficultyList && difficultyList.length) ? difficultyList : ["delver", "wanderer", "nightmare"];
  var savedDiff = (typeof difficultyId !== "undefined") ? difficultyId : "wanderer";
  var failures = [], perCampaign = [];
  var maxReliefGap = 0, maxRelicGap = 0;
  for(var d = 0; d < diffs.length; d++){
    for(var s = 0; s < seeds.length; s++){
      var c = _pacingCampaign(seeds[s], diffs[d]);
      perCampaign.push(c);
      if(c.maxReliefGap > maxReliefGap) maxReliefGap = c.maxReliefGap;
      if(c.maxRelicGap > maxRelicGap) maxRelicGap = c.maxRelicGap;
      if(c.maxReliefGap > 4)
        failures.push({ kind: "relief", seed: c.seed, difficulty: c.difficulty, gap: c.maxReliefGap, reliefFloors: c.reliefFloors });
      if(c.maxRelicGap > 3)
        failures.push({ kind: "relic", seed: c.seed, difficulty: c.difficulty, gap: c.maxRelicGap, relicFloors: c.relicFloors });
    }
  }
  if(typeof setDifficulty === "function") setDifficulty(savedDiff);
  return {
    ok: failures.length === 0,
    campaigns: perCampaign.length,
    maxReliefGap: maxReliefGap, maxRelicGap: maxRelicGap,
    failures: failures, perCampaign: perCampaign
  };
}
