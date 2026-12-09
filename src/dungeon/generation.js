/* src/dungeon/generation.js
 * Globals defined: GEN_MAX_ATTEMPTS, genFloor, validateFloor, genFloorAttempt,
 *   genStaticBossFloor
 * Globals used: ROWS, COLS, TILE_WALL, TILE_FLOOR, grid, player, enemies, items,
 *   floats, stairs, floorNum, LAST_FLOOR, lastGenAttempts, genPotionsBefore,
 *   genDrunkBefore, genPotionsPlaced, genWeaponDueIdx, totalPotionsDrunk, rnd,
 *   choice, dist, isFloor, enemyAt, itemAt, makeEnemy, WEAPONS, console,
 *   isBossFloor, getBiomeForFloor (dungeon/biomes.js), applyDifficultyToEnemy,
 *   goldMult, potionDropMult (core/difficulty.js), weaponDueIdxForFloor,
 *   weaponCeilingMaxIdx (progression/equipment.js — MC-121 contract),
 *   pickSpawnType, spawnGroupSize
 *   (combat/enemies.js), placeTraps, placeSecretRoom, placeElites,
 *   placeMerchant, spawnConsumableLoot, traps, secretRoom, merchant,
 *   merchantOpen (dungeon/features.js)
 * Extracted verbatim from app/index.html lines 291-506 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

/* ================= Floor generation ================= */
/* G04 — generation validation + bounded regeneration. genFloor() generates
   a floor, validates it with validateFloor(), and retries (at most
   GEN_MAX_ATTEMPTS attempts) when an invariant is violated. MC-102: a
   failed generation never yields the last (invalid) attempt — the
   guaranteed-valid rescue floor is built instead and validated before
   it is kept. MC-126: if even the rescue floor fails, genFloor() never
   throws — it restores the pre-generation floor, records the failure
   in lastGenFailure, and returns {ok:false, reason, recovered:true};
   on success it returns {ok:true, fallback, attempts}. Callers own
   the customer-facing recovery (descend rolls back, resetRun retries
   with fresh seeds or returns to the menu, the boot backdrop builds a
   minimal static grid).
   (genFloor is shared with WS-1's RNG-seeding work: the body below is
   unchanged apart from the essential-placement fallback; only the entry
   point gained the validate/retry wrapper.) */
var GEN_MAX_ATTEMPTS = 10;
/* MC-126 — generation-failure recovery. genFloor() used to THROW when
   even the fallback floor failed validation, and the throw left the
   game unusable: every caller (resetRun, descend, the boot backdrop)
   let it propagate, and the fallback had already destroyed the previous
   floor's grid/enemies/items before failing — so there was nothing left
   to recover. The contract is now:
     * genFloor() NEVER throws for a generation/validation failure. It
       returns {ok:true, fallback, attempts} on success and
       {ok:false, reason, recovered:true, fallback:false} on total
       failure, and records the failure in lastGenFailure (state.js).
     * Before the first attempt the whole live floor is snapshotted
       (grid, enemies, items, stairs, feature state, generation
       bookkeeping, player position). On total failure the snapshot is
       restored, so the caller keeps the last valid floor and can offer
       a retry — descend() rolls the floor number back, resetRun()
       retries with fresh seeds, the boot backdrop builds a minimal
       static grid. When no floor existed yet (boot) the partial floor
       is cleared instead of left half-built.
     * An exception inside one attempt counts as a failed attempt (the
       retry loop exists to survive bad draws); the reason is preserved
       in lastGenFailure and console output, so nothing is silently
       swallowed. The fallback's own exception is caught the same way.
   Snapshots are JSON deep copies: floor state is plain data (tile
   ints, enemy/item objects), so a clone cannot carry live references
   back into the failed generation. */
function _genClone(v){
  try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return null; }
}
function _genSnapshotFloor(){
  var snap = { playerX: null, playerY: null, grid: null, enemies: null,
    items: null, floats: null, stairs: null, traps: null, secretRoom: null,
    merchant: null, merchantOpen: false, shrines: null, vaults: null,
    fountains: null, genPotionsBefore: genPotionsBefore,
    genDrunkBefore: genDrunkBefore, genPotionsPlaced: genPotionsPlaced,
    genWeaponDueIdx: genWeaponDueIdx, genWeaponCorridorTile: null,
    genVaultPlanned: null, lastReliefFloor: null };
  try{ if(player){ snap.playerX = player.x; snap.playerY = player.y; } }catch(e){}
  snap.grid = _genClone(grid);
  snap.enemies = _genClone(enemies);
  snap.items = _genClone(items);
  snap.floats = _genClone(floats);
  snap.stairs = _genClone(stairs);
  try{ if(typeof traps !== "undefined") snap.traps = _genClone(traps); }catch(e){}
  try{ if(typeof secretRoom !== "undefined") snap.secretRoom = _genClone(secretRoom); }catch(e){}
  try{ if(typeof merchant !== "undefined") snap.merchant = _genClone(merchant); }catch(e){}
  try{ if(typeof merchantOpen !== "undefined") snap.merchantOpen = merchantOpen; }catch(e){}
  try{ if(typeof shrines !== "undefined") snap.shrines = _genClone(shrines); }catch(e){}
  try{ if(typeof vaults !== "undefined") snap.vaults = _genClone(vaults); }catch(e){}
  try{ if(typeof fountains !== "undefined") snap.fountains = _genClone(fountains); }catch(e){}
  try{ if(typeof genWeaponCorridorTile !== "undefined") snap.genWeaponCorridorTile = _genClone(genWeaponCorridorTile); }catch(e){}
  try{ if(typeof genVaultPlanned !== "undefined") snap.genVaultPlanned = genVaultPlanned; }catch(e){}
  try{ if(typeof lastReliefFloor !== "undefined") snap.lastReliefFloor = lastReliefFloor; }catch(e){}
  return snap;
}
function _genRestoreFloor(snap){
  if(!snap) return;
  try{ if(player && snap.playerX !== null && snap.playerX !== undefined){ player.x = snap.playerX; player.y = snap.playerY; } }catch(e){}
  if(snap.grid !== null && snap.grid !== undefined){ grid = snap.grid; }
  else { grid = []; enemies = []; items = []; floats = []; stairs = null; }
  if(snap.enemies !== null && snap.enemies !== undefined) enemies = snap.enemies;
  if(snap.items !== null && snap.items !== undefined) items = snap.items;
  if(snap.floats !== null && snap.floats !== undefined) floats = snap.floats;
  if(snap.stairs !== undefined) stairs = snap.stairs;
  try{ if(typeof traps !== "undefined" && snap.traps !== null && snap.traps !== undefined) traps = snap.traps; }catch(e){}
  try{ if(typeof secretRoom !== "undefined" && snap.secretRoom !== undefined) secretRoom = snap.secretRoom; }catch(e){}
  try{ if(typeof merchant !== "undefined" && snap.merchant !== undefined) merchant = snap.merchant; }catch(e){}
  try{ if(typeof merchantOpen !== "undefined") merchantOpen = snap.merchantOpen; }catch(e){}
  try{ if(typeof shrines !== "undefined" && snap.shrines !== null && snap.shrines !== undefined) shrines = snap.shrines; }catch(e){}
  try{ if(typeof vaults !== "undefined" && snap.vaults !== null && snap.vaults !== undefined) vaults = snap.vaults; }catch(e){}
  try{ if(typeof fountains !== "undefined" && snap.fountains !== null && snap.fountains !== undefined) fountains = snap.fountains; }catch(e){}
  try{ if(typeof genWeaponCorridorTile !== "undefined") genWeaponCorridorTile = snap.genWeaponCorridorTile; }catch(e){}
  try{ if(typeof genVaultPlanned !== "undefined") genVaultPlanned = snap.genVaultPlanned; }catch(e){}
  try{ if(typeof lastReliefFloor !== "undefined" && snap.lastReliefFloor !== null) lastReliefFloor = snap.lastReliefFloor; }catch(e){}
  genPotionsBefore = snap.genPotionsBefore;
  genDrunkBefore = snap.genDrunkBefore;
  genPotionsPlaced = snap.genPotionsPlaced;
  genWeaponDueIdx = snap.genWeaponDueIdx;
}
function genFloor(){
  var snap = _genSnapshotFloor();
  var v = null;
  var failReason = null;
  // WS-4 (Phase 4): relief tracking is per-attempt — a discarded attempt
  // must not leave a phantom relief note behind (pacing.js noteReliefFloor
  // runs inside genFloorAttempt). Each attempt restarts from the relief
  // floor committed before genFloor() began; the kept attempt's note
  // stands. Guarded: pacing.js may be absent in a partial harness boot.
  var reliefBefore = (typeof lastReliefFloor !== "undefined") ? lastReliefFloor : 0;
  if(typeof lastGenFallback !== "undefined") lastGenFallback = false;
  if(typeof lastGenStaticArena !== "undefined") lastGenStaticArena = false;
  if(typeof lastGenFailure !== "undefined") lastGenFailure = null;
  for(var attempt = 1; attempt <= GEN_MAX_ATTEMPTS; attempt++){
    lastGenAttempts = attempt;
    if(typeof lastReliefFloor !== "undefined") lastReliefFloor = reliefBefore;
    try{
      genFloorAttempt();
      v = validateFloor();
    }catch(e){
      v = { ok:false, reason:"attempt threw: " + (e && e.message ? e.message : String(e)) };
    }
    if(v === true || (v && v.ok))
      return { ok:true, fallback:false, attempts:attempt };
    failReason = (v && v.reason) ? v.reason : "validation failed";
  }
  // MC-102: a failed generation must NEVER yield an invalid dungeon.
  // The old code kept the last (invalid) attempt with only a warning —
  // an unreachable-stairs floor is a softlock the player cannot escape.
  // Build the guaranteed-valid rescue floor instead; it is validated
  // before it is kept, and the fallback is flagged (lastGenFallback)
  // so a systematic generation failure stays observable instead of
  // being silently papered over.
  if(typeof console !== "undefined" && console.warn)
    console.warn("genFloor: floor failed validation after " + GEN_MAX_ATTEMPTS + " attempts (" + failReason + "); building fallback floor.");
  try{
    genFallbackFloor();
    var fv = validateFloor();
    if(fv === true || (fv && fv.ok)){
      if(typeof lastGenFallback !== "undefined") lastGenFallback = true;
      if(typeof lastGenFailure !== "undefined") lastGenFailure = null;
      return { ok:true, fallback:true, attempts:GEN_MAX_ATTEMPTS };
    }
    failReason = "fallback floor failed validation (" + (fv && fv.reason) + ")";
  }catch(e){
    failReason = "fallback floor failed: " + (e && e.message ? e.message : String(e));
  }
  // MC-126: the fallback itself failed. The old code threw here, which
  // left the application unusable with the previous floor already
  // destroyed. Restore the last valid floor instead and report the
  // failure — the caller decides the customer-facing recovery
  // (descend rolls back, resetRun retries / returns to the menu, the
  // boot backdrop builds a minimal static grid). A corrupt floor must
  // still never be served.
  _genRestoreFloor(snap);
  if(typeof lastGenFallback !== "undefined") lastGenFallback = false;
  if(typeof lastGenFailure !== "undefined")
    lastGenFailure = { reason: failReason, floor: floorNum,
      attempts: GEN_MAX_ATTEMPTS,
      at: (typeof Date !== "undefined" && Date.now) ? Date.now() : 0 };
  if(typeof console !== "undefined" && console.error)
    console.error("genFloor: generation failed entirely (" + failReason + "); restored the previous floor.");
  return { ok:false, reason: failReason, recovered:true, fallback:false };
}

/* MC-102 — guaranteed-valid rescue floor, used only when every
   generation attempt fails validation (in practice: never — the
   MC-102 sanity sweep sees 0 fallbacks in 500 floors). One open
   room: every tile is floor, so connectivity is trivially satisfied.
   It still honours the generation contracts validateFloor() enforces:
   the player spawns on a floor tile, the stairs (or the boss, on a
   boss floor) sit on a reachable floor tile, the nominal enemy budget
   is met with ordinary enemies, the due weapon is present when one is
   owed, and one potion is placed. No traps, shrines, vaults,
   fountains, secret rooms or merchant — a bare but playable floor —
   and the relief floor is left exactly as it was before genFloor(). */
function genFallbackFloor(){
  grid = []; enemies = []; items = []; floats = [];
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  if(typeof shrines !== "undefined") shrines = [];
  if(typeof vaults !== "undefined") vaults = [];
  if(typeof fountains !== "undefined") fountains = [];
  genPotionsBefore = player.potions;
  genDrunkBefore = totalPotionsDrunk;
  genPotionsPlaced = 0;
  genWeaponDueIdx = null;
  genWeaponCacheTile = null;
  if(typeof genVaultPlanned !== "undefined") genVaultPlanned = null;
  for(var y=0;y<ROWS;y++){ grid.push(new Array(COLS).fill(TILE_FLOOR)); }
  player.x = 1; player.y = 1;
  var farX = COLS - 2, farY = ROWS - 2;
  function fallbackEnemy(type, x, y){
    var e = makeEnemy(type, x, y);
    if(typeof applyDifficultyToEnemy === "function") e = applyDifficultyToEnemy(e);
    enemies.push(e);
  }
  if(isBossFloor(floorNum)){
    stairs = null;
    var bossEnemy = (floorNum === 5)
      ? makeEnemy("king", farX, farY)
      : ((typeof makeBoss === "function") ? makeBoss(floorNum, farX, farY) : makeEnemy("king", farX, farY));
    enemies.push(applyDifficultyToEnemy(bossEnemy));
    // Boss-floor nominal budget is boss + 3 adds.
    fallbackEnemy("skeleton", farX - 1, farY);
    fallbackEnemy("skeleton", farX, farY - 1);
    fallbackEnemy("skeleton", farX - 2, farY);
  } else {
    stairs = { x: farX, y: farY };
    // Ordinary-floor nominal budget, met with ordinary enemies on
    // fixed tiles (never the player, stairs, weapon or potion tile).
    var n = (floorNum === 1) ? 3 : (floorNum === 2) ? 5
      : (floorNum === 3) ? 6 : (floorNum === 4) ? 8 : 2 * floorNum;
    var placed = 0;
    for(var yy = 2; yy < ROWS && placed < n; yy++){
      for(var xx = 1; xx < COLS && placed < n; xx++){
        if(xx === 1 && yy === 2) continue; // potion tile (below)
        if(xx === farX && yy === farY) continue; // stairs tile
        fallbackEnemy("skeleton", xx, yy);
        placed++;
      }
    }
  }
  // MC-121: the due weapon, when one is owed — the tier-ceiling
  // contract (equipment.js weaponDueIdxForFloor): null when the player
  // already holds the ceiling-top weapon for this floor. MC-LADDER:
  // also null when the player holds the band's utility-max (Hexed
  // Halberd on F16-20) — no utility-superior weapon exists in the
  // band. Then the weapon's tile holds a gold cache instead (same
  // amount formula as the floor's ordinary gold piles; the amount
  // draw occupies the stream position of the former due-pick draw).
  // validateFloor() requires the due weapon only when one is owed
  // (genWeaponDueIdx non-null), so a cache floor validates green.
  genWeaponCacheTile = null;
  if(!isBossFloor(floorNum) && typeof weaponDueIdxForFloor === "function"){
    genWeaponDueIdx = weaponDueIdxForFloor(floorNum, player.weaponIdx);
    if(genWeaponDueIdx !== null && genWeaponDueIdx !== undefined){
      items.push({ kind:"weapon", x:2, y:1, idx:genWeaponDueIdx });
    } else {
      var fbCacheAmt = Math.round((rnd(5,20)+floorNum*3) * goldMult());
      items.push({ kind:"gold", x:2, y:1, amt:fbCacheAmt });
      genWeaponCacheTile = { x:2, y:1, amt:fbCacheAmt };
    }
  }
  items.push({ kind:"potion", x:1, y:2 });
  genPotionsPlaced = 1;
}

/* MC-135 — the static boss-floor arena: the LAST resort when the
 * generator cannot build any floor at all (every attempt AND the
 * fallback failed, and the same-floor regeneration in descend() failed
 * too). A boss floor with no boss and no stairs is a permanent
 * softlock, so the recovery must not depend on the same broken
 * generator: this builder uses no generation, no validation and no
 * RNG — one open all-floor room, the floor's boss at the corner
 * farthest from the hero, three ordinary adds beside it, one potion,
 * no stairs, no features — so it succeeds exactly when the generator
 * has failed. It honours every contract validateFloor() enforces for
 * a boss floor (player on a floor tile, all tiles reachable, exactly
 * one boss of the floor's type with table-exact difficulty-scaled
 * stats, no overlaps, the potion accounting), so the recovered floor
 * validates and suspends like any other boss floor. The hero is NOT
 * moved (the snapshot restore already put them back where they killed
 * the boss); the boss corner is chosen farthest from them, and no add
 * or potion ever lands on their tile. Rewards attach to boss
 * INSTANCES, milestones to FLOORS: the arena boss is a distinct
 * encounter whose single kill pays once (resolveKill / MC-086), and
 * the milestone for this floor is granted by onBossKilled only once
 * the run actually leaves the floor — never while it is still
 * standing on it (a claim for the current floor fails _validateSave).
 * Returns {ok:true} on success, {ok:false, reason} otherwise. Never
 * throws: any failure is reported, and descend() then keeps the run
 * alive on the restored floor with the failure reported (the previous
 * terminal behaviour). Sets lastGenStaticArena so the recovery stays
 * observable; lastGenFailure (set by the failed genFloor) is left
 * standing — the failure did happen. */
function _staticBossObject(x, y){
  // The normal constructors first (difficulty-scaled, table-exact);
  // a literal table-data boss if they throw — a broken constructor
  // must not take the recovery down with it.
  try{
    var b = null;
    if(floorNum === 5) b = makeEnemy("king", x, y);
    else if(typeof makeBoss === "function") b = makeBoss(floorNum, x, y);
    if(!b) b = makeEnemy("king", x, y);
    if(typeof applyDifficultyToEnemy === "function") b = applyDifficultyToEnemy(b);
    if(b && b.boss === true) return b;
  }catch(e){}
  try{
    var def = (floorNum !== 5 && typeof BOSS_TABLE !== "undefined" && BOSS_TABLE[floorNum])
      ? BOSS_TABLE[floorNum] : null;
    var hp = def ? def.hp : 50, atk = def ? def.atk : 6;
    try{
      if(typeof effectiveDifficultyId === "function" && typeof getDifficulty === "function"){
        var dd = getDifficulty(effectiveDifficultyId());
        if(dd){
          if(typeof dd.enemyHpMult === "number") hp = Math.max(1, Math.round(hp * dd.enemyHpMult));
          if(typeof dd.enemyAtkMult === "number") atk = Math.max(1, Math.round(atk * dd.enemyAtkMult));
        }
      }
    }catch(e2){}
    var lit = { type:(def ? def.type : "king"), name:(def ? def.name : "The Bone King"),
      glyph:(def ? def.glyph : "👑"), x:x, y:y,
      hp:hp, maxhp:hp, atk:atk, color:(def ? def.color : "#e9c46a"), flash:0, boss:true,
      behavior:"boss", armor:0, splitsInto:null,
      telegraph:false, lastSpit:-99, lastShot:-99, lastSpecial:-99, alerted:false };
    if(def){
      lit.specialName = def.specialName; lit.specialCycle = def.specialCycle;
      lit.specialRange = def.specialRange; lit.specialBonus = def.specialBonus;
    }
    return lit;
  }catch(e3){ return null; }
}
function genStaticBossFloor(){
  try{
    if(typeof floorNum !== "number" || typeof isBossFloor !== "function" || !isBossFloor(floorNum))
      return { ok:false, reason:"not a boss floor" };
    if(!player || typeof ROWS !== "number" || typeof COLS !== "number" || COLS < 3 || ROWS < 3)
      return { ok:false, reason:"no live run" };
    grid = []; enemies = []; items = []; floats = [];
    if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
    if(typeof shrines !== "undefined") shrines = [];
    if(typeof vaults !== "undefined") vaults = [];
    if(typeof fountains !== "undefined") fountains = [];
    genPotionsBefore = player.potions;
    genDrunkBefore = totalPotionsDrunk;
    genPotionsPlaced = 0;
    genWeaponDueIdx = null;
    genWeaponCorridorTile = null;
    genWeaponCacheTile = null;
    if(typeof genVaultPlanned !== "undefined") genVaultPlanned = null;
    for(var y=0;y<ROWS;y++){ grid.push(new Array(COLS).fill(TILE_FLOOR)); }
    // Boss at the corner farthest from the hero (never the hero's tile).
    var corners = [[1,1],[COLS-2,1],[1,ROWS-2],[COLS-2,ROWS-2]];
    var bi = -1, bd = -1;
    for(var ci=0;ci<corners.length;ci++){
      if(corners[ci][0] === player.x && corners[ci][1] === player.y) continue;
      var cd = Math.abs(corners[ci][0]-player.x) + Math.abs(corners[ci][1]-player.y);
      if(cd > bd){ bd = cd; bi = ci; }
    }
    if(bi === -1) return { ok:false, reason:"no free corner for the boss" };
    var bx = corners[bi][0], by = corners[bi][1];
    var boss = _staticBossObject(bx, by);
    if(!boss) return { ok:false, reason:"could not build the boss" };
    enemies.push(boss);
    // Three ordinary adds on free tiles beside the boss (fewer if the
    // hero stands on one of them — the count is cosmetic, the boss is
    // the contract).
    var dirs = [[1,0],[0,1],[1,1],[-1,0],[0,-1],[-1,-1],[1,-1],[-1,1]];
    var placed = 0;
    for(var di=0;di<dirs.length && placed<3;di++){
      var ax = bx + dirs[di][0], ay = by + dirs[di][1];
      if(ax < 0 || ay < 0 || ax >= COLS || ay >= ROWS) continue;
      if(ax === player.x && ay === player.y) continue;
      var ae = null;
      try{ ae = makeEnemy("skeleton", ax, ay); }catch(e){ ae = null; }
      if(!ae) continue;
      try{ if(typeof applyDifficultyToEnemy === "function") ae = applyDifficultyToEnemy(ae); }catch(e){}
      enemies.push(ae);
      placed++;
    }
    // One potion on the first free tile (row-major), never the hero's,
    // the boss's or an add's tile — the accounting below matches
    // validateFloor's exactly (placed 1, before = potions carried).
    var potionPlaced = false;
    for(var py=0;py<ROWS && !potionPlaced;py++){
      for(var px=0;px<COLS && !potionPlaced;px++){
        if(px === player.x && py === player.y) continue;
        var occupied = false;
        for(var ei=0;ei<enemies.length;ei++) if(enemies[ei].x === px && enemies[ei].y === py){ occupied = true; break; }
        if(occupied) continue;
        items.push({ kind:"potion", x:px, y:py });
        potionPlaced = true;
      }
    }
    if(!potionPlaced) return { ok:false, reason:"no free tile for the arena potion" };
    stairs = null;
    genPotionsPlaced = 1;
    if(typeof lastGenStaticArena !== "undefined") lastGenStaticArena = true;
    return { ok:true };
  }catch(e){
    return { ok:false, reason:"static arena failed: " + (e && e.message ? e.message : String(e)) };
  }
}

/* G04 — validate the freshly generated floor against the progression
   invariants. Returns {ok:true} when valid, {ok:false, reason:"..."}
   naming the first violated invariant. Called by genFloor() (bounded
   retry on violation) and by the test harness. The potion/weapon checks
   are generation-time guarantees: they account for potions picked up or
   drunk and weapons picked up since generation, so the function stays
   meaningful if called mid-floor too. */
function validateFloor(){
  function fail(reason){ return {ok:false, reason:reason}; }
  function key(x,y){ return x + "," + y; }
  if(!grid || grid.length !== ROWS || !player || !enemies || !items) return fail("missing floor state");
  if(!isFloor(player.x, player.y)) return fail("player spawn is not a floor tile");
  // MC-110: the merchant tile is reserved and NON-traversable — the
  // hero can never step onto it (bumping it opens the shop), and the
  // game's own movement rules already exclude it (pathfinding.js BFS
  // + stepToward, state.js freeTile, MC-077). Reachability must be
  // judged over the tiles the hero can actually walk on, so the
  // merchant tile is excluded from both the BFS and the floor-tile
  // count. Before this fix a merchant sitting in a 1-wide corridor
  // "validated" while the stairs behind it were really unreachable.
  var merchantKey = (typeof merchant !== "undefined" && merchant)
    ? key(merchant.x, merchant.y) : null;
  // BFS reachability from the player tile over traversable floor tiles.
  var seen = {};
  var q = [[player.x, player.y]];
  seen[key(player.x, player.y)] = true;
  var floorTiles = 0;
  for(var y=0;y<ROWS;y++) for(var x=0;x<COLS;x++)
    if(grid[y][x] === TILE_FLOOR && key(x,y) !== merchantKey) floorTiles++;
  while(q.length){
    var cur = q.shift();
    var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    for(var i=0;i<dirs.length;i++){
      var nx = cur[0]+dirs[i][0], ny = cur[1]+dirs[i][1];
      if(key(nx,ny) === merchantKey) continue;
      if(!isFloor(nx,ny) || seen[key(nx,ny)]) continue;
      seen[key(nx,ny)] = true;
      q.push([nx,ny]);
    }
  }
  if(Object.keys(seen).length !== floorTiles) return fail("unreachable floor tiles: " + Object.keys(seen).length + "/" + floorTiles);
  // Reachable stairs (non-boss floors) / reachable boss (boss floors 5/10/15/20/25).
  if(!isBossFloor(floorNum)){
    if(!stairs) return fail("no stairs on floor " + floorNum);
    if(!isFloor(stairs.x, stairs.y)) return fail("stairs tile is not a floor tile");
    if(!seen[key(stairs.x, stairs.y)]) return fail("stairs unreachable");
  } else {
    var king = null;
    for(var bi=0;bi<enemies.length;bi++) if(enemies[bi].boss){ king = enemies[bi]; break; }
    if(!king) return fail("no boss on floor " + floorNum);
    if(!seen[key(king.x, king.y)]) return fail("boss unreachable on floor " + floorNum);
  }
  // No overlapping critical objects; every enemy/item on a floor tile.
  var occupied = {};
  for(var ei=0;ei<enemies.length;ei++){
    var e = enemies[ei];
    if(!isFloor(e.x, e.y)) return fail("enemy off floor at (" + e.x + "," + e.y + ")");
    if(e.x === player.x && e.y === player.y) return fail("enemy on player spawn");
    if(stairs && e.x === stairs.x && e.y === stairs.y) return fail("enemy on stairs");
    if(occupied["e" + key(e.x,e.y)]) return fail("two enemies on (" + e.x + "," + e.y + ")");
    occupied["e" + key(e.x,e.y)] = true;
  }
  for(var ii=0;ii<items.length;ii++){
    var it = items[ii];
    if(!isFloor(it.x, it.y)) return fail("item off floor at (" + it.x + "," + it.y + ")");
    if(it.x === player.x && it.y === player.y) return fail("item on player spawn");
    if(stairs && it.x === stairs.x && it.y === stairs.y) return fail("item on stairs");
    // MC-102/validateFloor: NO "item on enemy" check. At generation
    // time placement already excludes it (scatter/placeEssential check
    // enemyAt), so the check guards nothing there — and mid-run it is
    // over-strict: enemies legitimately wander onto items (MC-096
    // already rules enemy-on-item legal), so a valid mid-run floor
    // was rejected. The two-items check below is the real overlap
    // invariant for items.
    if(occupied["i" + key(it.x,it.y)]) return fail("two items on (" + it.x + "," + it.y + ")");
    occupied["i" + key(it.x,it.y)] = true;
  }
  // Essential equipment: the weapon upgrade due on this floor must be
  // present, unless the player already picked it up.
  if(genWeaponDueIdx !== null && genWeaponDueIdx !== undefined){
    if(player.weaponIdx < genWeaponDueIdx){
      var foundW = false;
      for(var wi=0;wi<items.length;wi++) if(items[wi].kind === "weapon" && items[wi].idx === genWeaponDueIdx){ foundW = true; break; }
      if(!foundW) return fail("weapon upgrade (idx " + genWeaponDueIdx + ") missing");
    }
  }
  // Adequate healing: every potion placed at generation must still be
  // accounted for — on the floor, picked up, or drunk since.
  var potionItems = 0;
  for(var pi2=0;pi2<items.length;pi2++) if(items[pi2].kind === "potion") potionItems++;
  var accounted = potionItems + Math.max(0, player.potions - genPotionsBefore) + (totalPotionsDrunk - genDrunkBefore);
  if(accounted < genPotionsPlaced) return fail("healing shortfall: " + accounted + "/" + genPotionsPlaced + " potions accounted for");
  return {ok:true};
}

function genFloorAttempt(){
  grid = []; enemies = []; items = []; floats = [];
  // WS-5: feature state is floor-scoped — reset every attempt so a
  // validateFloor() retry never carries stale traps/merchant state.
  // Guarded: features.js may be absent in a partial harness boot.
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // Phase 4 WS-3: shrine/vault state is floor-scoped like traps.
  if(typeof shrines !== "undefined") shrines = [];
  if(typeof vaults !== "undefined") vaults = [];
  // WS-4 (Phase 4): fountains are floor-scoped like traps — reset every
  // attempt so a validateFloor() retry never carries a stale fountain.
  if(typeof fountains !== "undefined") fountains = [];
  // G04 bookkeeping for validateFloor(): potion/weapon accounting.
  genPotionsBefore = player.potions;
  genDrunkBefore = totalPotionsDrunk;
  genPotionsPlaced = 0;
  genWeaponDueIdx = null;
  genWeaponCacheTile = null;
  for(var y=0;y<ROWS;y++){ grid.push(new Array(COLS).fill(TILE_WALL)); }

  // Rooms
  var rooms = [], tries = 0;
  var want = rnd(5,7);
  while(rooms.length < want && tries < 300){
    tries++;
    var w = rnd(4,7), h = rnd(3,5);
    var rx = rnd(1, COLS-w-1), ry = rnd(1, ROWS-h-1);
    var overlap = false;
    for(var i=0;i<rooms.length;i++){
      var r = rooms[i];
      if(rx-1 < r.x+r.w && rx+w+1 > r.x && ry-1 < r.y+r.h && ry+h+1 > r.y){ overlap = true; break; }
    }
    if(overlap) continue;
    rooms.push({x:rx,y:ry,w:w,h:h,cx:rx+Math.floor(w/2),cy:ry+Math.floor(h/2)});
  }
  rooms.forEach(function(r){
    for(var yy=r.y; yy<r.y+r.h; yy++) for(var xx=r.x; xx<r.x+r.w; xx++) grid[yy][xx] = TILE_FLOOR;
  });
  // Corridors between consecutive room centres (guarantees one connected dungeon)
  for(var c=1;c<rooms.length;c++){
    var a = rooms[c-1], b = rooms[c];
    var x = a.cx, yy2 = a.cy;
    while(x !== b.cx){ grid[yy2][x] = TILE_FLOOR; x += Math.sign(b.cx-x); }
    while(yy2 !== b.cy){ grid[yy2][x] = TILE_FLOOR; yy2 += Math.sign(b.cy-yy2); }
    grid[yy2][x] = TILE_FLOOR;
  }

  // Player starts in first room; stairs in the farthest room (always reachable)
  var start = rooms[0];
  player.x = start.cx; player.y = start.cy;
  var far = rooms[0], farD = -1;
  rooms.forEach(function(r){ var d = dist(start.cx,start.cy,r.cx,r.cy); if(d>farD){ farD=d; far=r; } });
  stairs = (!isBossFloor(floorNum)) ? {x:far.cx, y:far.cy} : null;
  if(stairs && stairs.x===player.x && stairs.y===player.y) stairs.x += 1;

  // Scatter helper: random floor tile in a room, away from the player
  function scatter(minD){
    for(var t=0;t<200;t++){
      var r = choice(rooms);
      var sx = rnd(r.x, r.x+r.w-1), sy = rnd(r.y, r.y+r.h-1);
      if(dist(sx,sy,player.x,player.y) < (minD||2)) continue;
      if(stairs && sx===stairs.x && sy===stairs.y) continue;
      if(enemyAt(sx,sy) || itemAt(sx,sy)) continue;
      // MC-121: the merchant tile is non-traversable (MC-110) and must
      // never hold an enemy (phase8-ws2 V5). Every scatter call except
      // the MC-087 vault top-up runs BEFORE the merchant is placed
      // (merchant is null then, so this is a no-op there); the top-up
      // scatters AFTER placeMerchant, and without this guard its
      // ordinary enemy could land on the merchant tile — 2/10000
      // phase8-ws2 cases on the fixed tree (F23, vault planned but
      // unplaced), where the pre-fix stream never hit it. This is a
      // placement-validity guard, not a balance change: it only rejects
      // a tile no enemy may ever occupy.
      if(typeof merchant !== "undefined" && merchant && sx === merchant.x && sy === merchant.y) continue;
      return {x:sx,y:sy};
    }
    return null;
  }

  // G04 — deterministic fallback for ESSENTIAL placements: if scatter()
  // exhausts its 200 random tries (near-full dungeon), take the first free
  // floor tile in row-major order instead of silently skipping the item.
  // Returns null only if no free tile exists at all (then validateFloor()
  // fails and genFloor() regenerates). Non-essential placements (gold,
  // ordinary enemies) keep using scatter() and may still be skipped.
  function placeEssential(minD){
    var p = scatter(minD);
    if(p) return p;
    for(var y=0;y<ROWS;y++) for(var x=0;x<COLS;x++){
      if(!isFloor(x,y)) continue;
      if(dist(x,y,player.x,player.y) < (minD||2)) continue;
      if(stairs && x===stairs.x && y===stairs.y) continue;
      if(enemyAt(x,y) || itemAt(x,y)) continue;
      return {x:x,y:y};
    }
    return null;
  }

  // MC9 Step 1 (P3): a free tile on the 1-wide L-shaped corridor
  // between two consecutive room centres — the corridor builder's
  // exact geometry (horizontal leg, then vertical leg) — nearest the
  // middle of the path. The rooms[0]->rooms[1] corridor is the only
  // exit from the start room, so every tile on it is stepped on by
  // any player heading for the stairs. Returns null when no tile on
  // the corridor is free (enemy/item on it, or too close to spawn).
  // MC9 Wave C adjustment (weapon lag, one permitted refinement):
  // with preferNarrow, prefer a tile with <= 2 floor neighbours — the
  // true 1-wide stretch. The L-path starts and ends at room centres,
  // so its middle tile can sit inside a room (3-4 neighbours) where a
  // beelining player can walk around it; the first sweep showed ~23%
  // of runs reaching F7 without the tier-3 weapon for exactly this
  // reason. A narrow tile is on the through-route and cannot be
  // bypassed. Falls back to any free corridor tile when no narrow
  // tile is free; the F1-F2 P3 call passes no flag and is unchanged.
  function corridorSpot(a, b, preferNarrow){
    var path = [];
    var x = a.cx, y = a.cy;
    while(x !== b.cx){ path.push({x:x, y:y}); x += Math.sign(b.cx - x); }
    while(y !== b.cy){ path.push({x:x, y:y}); y += Math.sign(b.cy - y); }
    path.push({x:x, y:y});
    var order = [];
    var mid = Math.floor(path.length / 2);
    for(var d = 0; d < path.length; d++){
      if(mid + d < path.length) order.push(path[mid + d]);
      if(d > 0 && mid - d >= 0) order.push(path[mid - d]);
    }
    function freeTile(t){
      if(!isFloor(t.x, t.y)) return false;
      if(dist(t.x, t.y, player.x, player.y) < 2) return false;
      if(stairs && t.x === stairs.x && t.y === stairs.y) return false;
      if(enemyAt(t.x, t.y) || itemAt(t.x, t.y)) return false;
      return true;
    }
    function narrowTile(t){
      var n = 0;
      if(isFloor(t.x+1, t.y)) n++;
      if(isFloor(t.x-1, t.y)) n++;
      if(isFloor(t.x, t.y+1)) n++;
      if(isFloor(t.x, t.y-1)) n++;
      return n <= 2;
    }
    if(preferNarrow){
      for(var j = 0; j < order.length; j++){
        if(freeTile(order[j]) && narrowTile(order[j])) return order[j];
      }
    }
    for(var i = 0; i < order.length; i++){
      if(freeTile(order[i])) return order[i];
    }
    return null;
  }

  // MC-087: decide the vault BEFORE enemy placement so its elite guard
  // can be charged against the population budget (see the enemy block
  // below). The decision mirrors placeVaults()' own preconditions plus
  // its 35% roll, drawn exactly once here; placeVaults() honours the
  // decision (genVaultPlanned) instead of re-rolling, so the reserve
  // and the vault can never disagree. In a partial boot without
  // mysteries.js there is no vault and no reserve.
  var vaultDue = false;
  if(typeof placeVaults === "function" && typeof vaults !== "undefined"
     && typeof RELICS !== "undefined" && RELICS.length
     && rooms.length >= 2 && typeof makeEnemy === "function"
     && RNG.next() < 0.35) vaultDue = true;
  if(typeof genVaultPlanned !== "undefined") genVaultPlanned = vaultDue;
  var vaultReserve = vaultDue ? 1 : 0;

  // Enemies — numbers and strength rise each floor
  // WS-3: biome id for spawn weights (WS-1 getBiomeForFloor). The short
  // id is the spawn-table key in enemies.js (weights are keyed
  // "mossy"/"flooded"/...); the long id would match zero weights and
  // every spawn would fall back to skeleton. "mossy" fallback keeps
  // this working on a pre-WS-1 base.
  var biomeId = (typeof getBiomeForFloor === "function") ? (getBiomeForFloor(floorNum).shortId || getBiomeForFloor(floorNum).id) : "mossy";
  if(isBossFloor(floorNum)){
    var bossPos = {x:far.cx, y:far.cy};
    // Single-room edge: the farthest room IS the start room, so the boss
    // would spawn on the player's tile — unhittable (bumping needs an
    // adjacent tile) and never attacking (its distance is 0, never 1).
    // Shift it one tile, mirroring the stairs shift above; centre+1 is
    // always inside the room (width >= 4).
    if(bossPos.x === player.x && bossPos.y === player.y) bossPos.x += 1;
    // WS-1 (b3) as corrected at integration: makeBoss(floorNum, x, y)
    // returns null for floor 5 (the Bone King is built by
    // makeEnemy("king")), so floor 5 keeps makeEnemy("king") and only
    // floors 10/15/20/25 use makeBoss. Every boss is difficulty-scaled.
    var bossEnemy = (floorNum === 5)
      ? makeEnemy("king", bossPos.x, bossPos.y)
      : ((typeof makeBoss === "function") ? makeBoss(floorNum, bossPos.x, bossPos.y) : makeEnemy("king", bossPos.x, bossPos.y));
    enemies.push(applyDifficultyToEnemy(bossEnemy));
    // MC-087: boss-floor nominal is boss + 3 adds = 4; a planned vault
    // guard reserves one add, so the floor total stays exactly 4.
    var nBoss = 3 - vaultReserve;
    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(applyDifficultyToEnemy(makeEnemy(pickSpawnType(biomeId, floorNum), bp.x, bp.y))); }
  } else {
    // MC9 Step 1 (P1): gentler early count curve — F1 3, F2 5, F3 6,
    // F4 8, then +2/floor from F6 (F6 12, F7 14, ...) — replacing the
    // old 2+2f line (F3 8, F4 10, F6 14). F3 AND F4 are trimmed
    // together: the count6 arm proved F3-only trimming displaces
    // deaths to F4. F5 is a boss floor (boss + 3 adds, above).
    // MC-087: the budget counts ACTUAL spawns, exactly. The old code
    // charged a swarmer group 2 points while spawning 3–5 enemies, so
    // measured populations ran 1.29–1.66x nominal on 16/25 floors; it
    // also charged budget for scatters that placed nothing, and never
    // charged the vault elite guard (+1 on ~35% of floors). Now a
    // group of size g costs g points, the final group is capped at the
    // remaining budget, only enemies actually placed are counted, and
    // a planned vault guard reserves one point — so the floor total is
    // exactly the nominal budget (barring a floor so full that no
    // scatter can place at all, which breaks the loop). No density
    // calibration is changed here: the counts are the same nominal
    // numbers, now honoured exactly.
    var n = (floorNum === 1) ? 3 : (floorNum === 2) ? 5
      : (floorNum === 3) ? 6 : (floorNum === 4) ? 8 : 2 * floorNum;
    var target = n - vaultReserve;
    var spawned = 0;
    while(spawned < target){
      // WS-3: biome-weighted pick (full 20-type table with minFloor);
      // swarmers arrive in groups (each group member gets its own
      // scatter so validateFloor's no-overlap invariant still holds).
      // WS-1: every spawn is difficulty-scaled.
      var type = pickSpawnType(biomeId, floorNum);
      var group = spawnGroupSize(type);
      var want = Math.min(group, target - spawned);
      var placed = 0;
      for(var g2=0; g2<want; g2++){
        var gp3 = scatter(3); if(!gp3) break;
        enemies.push(applyDifficultyToEnemy(makeEnemy(type, gp3.x, gp3.y)));
        placed++;
      }
      spawned += placed;
      if(placed === 0) break; // floor full: not even one more tile free
    }
  }

  // Loot: gold piles, potions, and one weapon upgrade (floors 1–4)
  var g = rnd(3,5);
  for(var gi=0; gi<g; gi++){ var gp = scatter(1); if(gp) items.push({kind:"gold", x:gp.x, y:gp.y, amt:Math.round((rnd(5,20)+floorNum*3) * goldMult())}); }
  var pn = rnd(1,2);
  // Nightmare (0.75x potion drops): a chance to place one fewer potion.
  // No extra RNG draw when the multiplier is 1, so Delver/Wanderer
  // generation streams are unchanged.
  if(potionDropMult() < 1 && RNG.next() > potionDropMult()) pn = Math.max(1, pn-1);
  for(var pi=0; pi<pn; pi++){ var pp = placeEssential(1); if(pp) items.push({kind:"potion", x:pp.x, y:pp.y}); }
  if(floorNum === 1 && !items.some(function(it){ return it.kind === "potion"; })){
    var gp2 = placeEssential(1); if(gp2) items.push({kind:"potion", x:gp2.x, y:gp2.y}); // floor 1 always has a potion
  }
  // MC-121: the due weapon under the tier-ceiling contract
  // (equipment.js weaponDueIdxForFloor) — guarded like the old
  // weaponIdxForFloor call site: a partial boot without equipment.js
  // owes no weapon and places no cache, instead of throwing.
  if(!isBossFloor(floorNum) && typeof weaponDueIdxForFloor === "function"){
    // the seeded within-tier pick, clamped up to current+1 but never
    // above the floor's ceiling — or null when the player already
    // holds the ceiling-top weapon, in which case NO out-of-tier
    // weapon is generated merely to satisfy the monotonic rule.
    // MC-LADDER: the pick is additionally advanced past any idx
    // whose utility does not beat the carried weapon, and null when
    // no utility-superior weapon exists in the band (Hexed Halberd
    // on F16-20). A player who skipped a pickup is still never owed
    // a downgrade (the due idx is strictly above the current weapon
    // AND a utility upgrade whenever one is owed). validateFloor()'s
    // weapon-due check (genWeaponDueIdx) is unchanged: it requires
    // the due weapon only when one is owed, so a cache floor stays
    // green.
    // The cache amount draw below occupies the stream position of the
    // former due-pick draw when no weapon is owed, so the scatter
    // draws for the weapon tile — and every downstream generation
    // draw — stay aligned with the pre-fix stream.
    genWeaponDueIdx = weaponDueIdxForFloor(floorNum, player.weaponIdx);
    var cacheAmt = null;
    if(genWeaponDueIdx === null || genWeaponDueIdx === undefined)
      cacheAmt = Math.round((rnd(5,20)+floorNum*3) * goldMult());
    // MC9 Step 1 (P3): on floors 1-2 the due weapon goes on the
    // stairs-route corridor out of the start room, so a beelining
    // player still finds it (60% of runs entered F3 on a tier-1
    // weapon because the old random scatter was easy to miss).
    // Falls back to the old random scatter when the corridor has no
    // free tile (or there is only one room); floors 3+ unchanged.
    // MC-121: the same tile is computed when no weapon is owed — the
    // gold cache goes exactly where the weapon would have gone.
    var wp = null;
    var wpFromCorridor = false;
    if(floorNum <= 2 && rooms.length >= 2) wp = corridorSpot(rooms[0], rooms[1]);
    if(wp) wpFromCorridor = true;
    if(!wp) wp = placeEssential(2);
    if(wp && genWeaponDueIdx !== null && genWeaponDueIdx !== undefined)
      items.push({kind:"weapon", x:wp.x, y:wp.y, idx:genWeaponDueIdx});
    // Test snapshot (declared in state.js, same style as
    // genWeaponDueIdx / lastGenAttempts): the corridor tile the due
    // weapon was placed on, or null when it stayed at its scatter tile
    // (or when no weapon was due). Harnesses read this; gameplay
    // never does.
    genWeaponCorridorTile = (wpFromCorridor && genWeaponDueIdx !== null && genWeaponDueIdx !== undefined) ? {x:wp.x, y:wp.y} : null;
    // MC9 Wave C (§4.6 experiment #1, weapon lag): on floors 6-8 the
    // due weapon is the tier-3 pick (atk 13-16), but the random scatter
    // above leaves it unfound — mean weaponAtk stays 11.6-12.0 through
    // F8 and only jumps at F9 via the F8 merchant (F6PRESSURE §3/§6).
    // Relocate the same weapon item onto the stairs-route corridor
    // (the proven P3 mechanism) so a beelining player finds it during
    // F6-F7. Scatter-then-relocate, not corridor-instead-of-scatter:
    // the scatter call above already consumed its seeded RNG draws, so
    // relocating preserves the RNG stream exactly and paired floors
    // stay identical to baseline except for the weapon tile. If no
    // free corridor tile exists the weapon stays at its scatter tile
    // (same fallback as P3). Floors 1-5, F9 and boss floors are
    // untouched; the weapon idx, count (one per floor) and pickup
    // rules are unchanged, so this creates no free weapon and no
    // repeat-acquisition path.
    if(floorNum >= 6 && floorNum <= 8 && rooms.length >= 2
       && genWeaponDueIdx !== null && genWeaponDueIdx !== undefined){
      var cs = corridorSpot(rooms[0], rooms[1], true);
      if(cs){
        for(var wi = 0; wi < items.length; wi++){
          if(items[wi].kind === "weapon" && items[wi].idx === genWeaponDueIdx){
            items[wi].x = cs.x; items[wi].y = cs.y;
            genWeaponCorridorTile = {x:cs.x, y:cs.y};
            break;
          }
        }
      }
    }
    // MC-121: no weapon owed — a gold cache (one ordinary gold pile,
    // same amount formula as the floor's other gold piles) at the tile
    // the weapon would have occupied, so the corridor route stays
    // worth walking and the floor keeps a normal exploration reward.
    // On floors 6-8 the narrow corridor tile is preferred, mirroring
    // the weapon relocate above; otherwise the scatter tile stands.
    // This is the explicit alternative to an out-of-tier weapon: gold
    // (not a potion — healing is load-bearing — and not a consumable).
    if(wp && (genWeaponDueIdx === null || genWeaponDueIdx === undefined)){
      var cacheTile = wp;
      if(floorNum >= 6 && floorNum <= 8 && rooms.length >= 2){
        var ccs = corridorSpot(rooms[0], rooms[1], true);
        if(ccs) cacheTile = ccs;
      }
      items.push({kind:"gold", x:cacheTile.x, y:cacheTile.y, amt:cacheAmt});
      genWeaponCacheTile = {x:cacheTile.x, y:cacheTile.y, amt:cacheAmt};
    }
  }
  if(isBossFloor(floorNum)){
    var kp = placeEssential(1); if(kp) items.push({kind:"potion", x:kp.x, y:kp.y});
  }
  // G04 — snapshot for validateFloor(): how many potions this attempt placed.
  genPotionsPlaced = items.filter(function(it){ return it.kind === "potion"; }).length;
  // WS-5: dungeon features — traps, secret room, elites, merchant, consumable loot.
  // Every placement helper only uses free floor tiles (never the player
  // spawn, stairs, an enemy, an item, or another trap/merchant), and
  // traps never block movement, so validateFloor() stays green.
  if(typeof placeTraps === "function") placeTraps(grid, rooms, floorNum);
  if(typeof placeSecretRoom === "function") placeSecretRoom(rooms, floorNum);
  if(typeof placeElites === "function") placeElites(floorNum);
  if(typeof placeMerchant === "function") placeMerchant(rooms, floorNum);
  // WS-4 (Phase 4): a merchant floor is a relief floor — record it
  // BEFORE the fountain check below, so a merchant floor never also
  // grows a redundant fountain. Guarded: pacing.js / features.js may be
  // absent in a partial harness boot.
  if(typeof merchant !== "undefined" && merchant && typeof noteReliefFloor === "function") noteReliefFloor(floorNum);
  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);
  // WS-4 (Phase 4): relief pacing — if the gap from the last relief
  // floor would otherwise exceed 3 floors, place a fountain (a relief)
  // on this floor and note it. placeFountain() returns null only when
  // the floor has no free tile at all; then no note is recorded and the
  // pacing audit reports the miss honestly.
  if(typeof reliefDue === "function" && reliefDue(floorNum) && typeof placeFountain === "function"){
    var placedFountain = placeFountain(grid, rooms, floorNum);
    if(placedFountain && typeof noteReliefFloor === "function") noteReliefFloor(floorNum);
  }
  // Phase 4 WS-3: shrines (0-1/floor, 50%) and vault rooms (0-1/floor,
  // ~35%). Both only use free floor tiles, so validateFloor() stays green.
  if(typeof placeShrines === "function") placeShrines(grid, rooms, floorNum);
  var vaultsBefore = (typeof vaults !== "undefined" && vaults) ? vaults.length : 0;
  if(typeof placeVaults === "function") placeVaults(grid, rooms, floorNum);
  // MC-087: one enemy-budget point was reserved for a planned vault
  // guard. If the vault could not be placed after all (no free tile
  // for its guard or its relic), top the floor back up with one
  // ordinary enemy so the measured population still equals the nominal
  // budget exactly. A placed vault needs no top-up.
  if(vaultDue && (typeof vaults === "undefined" || vaults.length === vaultsBefore)){
    var tp = scatter(3);
    if(tp) enemies.push(applyDifficultyToEnemy(makeEnemy(pickSpawnType(biomeId, floorNum), tp.x, tp.y)));
  }
}
