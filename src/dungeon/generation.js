/* src/dungeon/generation.js
 * Globals defined: GEN_MAX_ATTEMPTS, genFloor, validateFloor, genFloorAttempt
 * Globals used: ROWS, COLS, TILE_WALL, TILE_FLOOR, grid, player, enemies, items,
 *   floats, stairs, floorNum, LAST_FLOOR, lastGenAttempts, genPotionsBefore,
 *   genDrunkBefore, genPotionsPlaced, genWeaponDueIdx, totalPotionsDrunk, rnd,
 *   choice, dist, isFloor, enemyAt, itemAt, makeEnemy, WEAPONS, console,
 *   isBossFloor, getBiomeForFloor (dungeon/biomes.js), applyDifficultyToEnemy,
 *   goldMult, potionDropMult (core/difficulty.js), weaponIdxForFloor
 *   (progression/equipment.js), pickSpawnType, spawnGroupSize
 *   (combat/enemies.js), placeTraps, placeSecretRoom, placeElites,
 *   placeMerchant, spawnConsumableLoot, traps, secretRoom, merchant,
 *   merchantOpen (dungeon/features.js)
 * Extracted verbatim from app/index.html lines 291-506 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

/* ================= Floor generation ================= */
/* G04 — generation validation + bounded regeneration. genFloor() generates
   a floor, validates it with validateFloor(), and retries (at most
   GEN_MAX_ATTEMPTS attempts) when an invariant is violated; the last
   attempt is kept so generation can never loop forever or leave the game
   without a floor. genFloorAttempt() is the single generation pass.
   (genFloor is shared with WS-1's RNG-seeding work: the body below is
   unchanged apart from the essential-placement fallback; only the entry
   point gained the validate/retry wrapper.) */
var GEN_MAX_ATTEMPTS = 10;
function genFloor(){
  var v = null;
  // WS-4 (Phase 4): relief tracking is per-attempt — a discarded attempt
  // must not leave a phantom relief note behind (pacing.js noteReliefFloor
  // runs inside genFloorAttempt). Each attempt restarts from the relief
  // floor committed before genFloor() began; the kept attempt's note
  // stands. Guarded: pacing.js may be absent in a partial harness boot.
  var reliefBefore = (typeof lastReliefFloor !== "undefined") ? lastReliefFloor : 0;
  if(typeof lastGenFallback !== "undefined") lastGenFallback = false;
  for(var attempt = 1; attempt <= GEN_MAX_ATTEMPTS; attempt++){
    lastGenAttempts = attempt;
    if(typeof lastReliefFloor !== "undefined") lastReliefFloor = reliefBefore;
    genFloorAttempt();
    v = validateFloor();
    if(v === true || (v && v.ok)) return;
  }
  // MC-102: a failed generation must NEVER yield an invalid dungeon.
  // The old code kept the last (invalid) attempt with only a warning —
  // an unreachable-stairs floor is a softlock the player cannot escape.
  // Build the guaranteed-valid rescue floor instead; it is validated
  // before it is kept, and the fallback is flagged (lastGenFallback)
  // so a systematic generation failure stays observable instead of
  // being silently papered over. If even the rescue floor fails
  // validation, fail loudly — a corrupt floor must never be served.
  if(typeof console !== "undefined" && console.warn)
    console.warn("genFloor: floor failed validation after " + GEN_MAX_ATTEMPTS + " attempts (" + (v && v.reason) + "); building fallback floor.");
  genFallbackFloor();
  var fv = validateFloor();
  if(!(fv === true || (fv && fv.ok)))
    throw new Error("genFloor: fallback floor failed validation (" + (fv && fv.reason) + ")");
  if(typeof lastGenFallback !== "undefined") lastGenFallback = true;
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
  // The due weapon, when one is owed (same rule as genFloorAttempt:
  // the next-tier pick for this floor, strictly above the player's).
  if(!isBossFloor(floorNum) && player.weaponIdx < WEAPONS.length - 1
     && typeof weaponIdxForFloor === "function"){
    genWeaponDueIdx = weaponIdxForFloor(floorNum);
    if(genWeaponDueIdx <= player.weaponIdx) genWeaponDueIdx = player.weaponIdx + 1;
    items.push({ kind:"weapon", x:2, y:1, idx:genWeaponDueIdx });
  }
  items.push({ kind:"potion", x:1, y:2 });
  genPotionsPlaced = 1;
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
  if(!isBossFloor(floorNum) && player.weaponIdx < WEAPONS.length-1){
    // WS-4: the due weapon is the next-tier pick for this floor (seeded
    // rnd within the tier the floor band unlocks), clamped strictly above
    // the current weapon so progression is monotonic — a player who
    // skipped a pickup is never owed a downgrade. validateFloor()'s
    // weapon-due check (genWeaponDueIdx) is unchanged and still green.
    genWeaponDueIdx = weaponIdxForFloor(floorNum);
    if(genWeaponDueIdx <= player.weaponIdx) genWeaponDueIdx = player.weaponIdx + 1;
    // MC9 Step 1 (P3): on floors 1-2 the due weapon goes on the
    // stairs-route corridor out of the start room, so a beelining
    // player still finds it (60% of runs entered F3 on a tier-1
    // weapon because the old random scatter was easy to miss).
    // Falls back to the old random scatter when the corridor has no
    // free tile (or there is only one room); floors 3+ unchanged.
    var wp = null;
    var wpFromCorridor = false;
    if(floorNum <= 2 && rooms.length >= 2) wp = corridorSpot(rooms[0], rooms[1]);
    if(wp) wpFromCorridor = true;
    if(!wp) wp = placeEssential(2);
    if(wp) items.push({kind:"weapon", x:wp.x, y:wp.y, idx:genWeaponDueIdx});
    // Test snapshot (declared in state.js, same style as
    // genWeaponDueIdx / lastGenAttempts): the corridor tile the due
    // weapon was placed on, or null when it stayed at its scatter tile.
    // Harnesses read this; gameplay never does.
    genWeaponCorridorTile = wpFromCorridor ? {x:wp.x, y:wp.y} : null;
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
    if(floorNum >= 6 && floorNum <= 8 && rooms.length >= 2){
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
