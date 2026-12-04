/* src/dungeon/generation.js
 * Globals defined: GEN_MAX_ATTEMPTS, genFloor, validateFloor, genFloorAttempt
 * Globals used: ROWS, COLS, TILE_WALL, TILE_FLOOR, grid, player, enemies, items,
 *   floats, stairs, floorNum, LAST_FLOOR, lastGenAttempts, genPotionsBefore,
 *   genDrunkBefore, genPotionsPlaced, genWeaponDueIdx, totalPotionsDrunk, rnd,
 *   choice, dist, isFloor, enemyAt, itemAt, makeEnemy, WEAPONS, console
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
  for(var attempt = 1; attempt <= GEN_MAX_ATTEMPTS; attempt++){
    lastGenAttempts = attempt;
    genFloorAttempt();
    v = validateFloor();
    if(v === true || (v && v.ok)) return;
  }
  if(typeof console !== "undefined" && console.warn)
    console.warn("genFloor: floor failed validation after " + GEN_MAX_ATTEMPTS + " attempts (" + (v && v.reason) + "); keeping last attempt.");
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
  // BFS reachability from the player tile over floor tiles.
  var seen = {};
  var q = [[player.x, player.y]];
  seen[key(player.x, player.y)] = true;
  var floorTiles = 0;
  for(var y=0;y<ROWS;y++) for(var x=0;x<COLS;x++) if(grid[y][x] === TILE_FLOOR) floorTiles++;
  while(q.length){
    var cur = q.shift();
    var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    for(var i=0;i<dirs.length;i++){
      var nx = cur[0]+dirs[i][0], ny = cur[1]+dirs[i][1];
      if(!isFloor(nx,ny) || seen[key(nx,ny)]) continue;
      seen[key(nx,ny)] = true;
      q.push([nx,ny]);
    }
  }
  if(Object.keys(seen).length !== floorTiles) return fail("unreachable floor tiles: " + Object.keys(seen).length + "/" + floorTiles);
  // Reachable stairs (floors 1-4) / reachable boss (floor 5).
  if(floorNum < LAST_FLOOR){
    if(!stairs) return fail("no stairs on floor " + floorNum);
    if(!isFloor(stairs.x, stairs.y)) return fail("stairs tile is not a floor tile");
    if(!seen[key(stairs.x, stairs.y)]) return fail("stairs unreachable");
  } else {
    var king = null;
    for(var bi=0;bi<enemies.length;bi++) if(enemies[bi].boss){ king = enemies[bi]; break; }
    if(!king) return fail("no Bone King on floor " + LAST_FLOOR);
    if(!seen[key(king.x, king.y)]) return fail("Bone King unreachable");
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
    if(occupied["e" + key(it.x,it.y)]) return fail("item on enemy at (" + it.x + "," + it.y + ")");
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
  stairs = (floorNum < LAST_FLOOR) ? {x:far.cx, y:far.cy} : null;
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

  // Enemies — numbers and strength rise each floor
  if(floorNum === LAST_FLOOR){
    var bossPos = {x:far.cx, y:far.cy};
    // Single-room edge: the farthest room IS the start room, so the boss
    // would spawn on the player's tile — unhittable (bumping needs an
    // adjacent tile) and never attacking (its distance is 0, never 1).
    // Shift it one tile, mirroring the stairs shift above; centre+1 is
    // always inside the room (width >= 4).
    if(bossPos.x === player.x && bossPos.y === player.y) bossPos.x += 1;
    enemies.push(makeEnemy("king", bossPos.x, bossPos.y));
    var nBoss = 3;
    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(makeEnemy(choice(["skeleton","bat","slime"]), bp.x, bp.y)); }
  } else {
    var base = 2 + floorNum*2; // 4,6,8,10 at full strength
    var n = floorNum <= 2 ? Math.max(2, Math.round(base*0.75)) : base; // gentler floors 1–2: 3,5,8,10
    for(var e=0;e<n;e++){
      var p = scatter(3); if(!p) continue;
      var type = choice(["skeleton","skeleton","bat","slime"]);
      enemies.push(makeEnemy(type, p.x, p.y));
    }
  }

  // Loot: gold piles, potions, and one weapon upgrade (floors 1–4)
  var g = rnd(3,5);
  for(var gi=0; gi<g; gi++){ var gp = scatter(1); if(gp) items.push({kind:"gold", x:gp.x, y:gp.y, amt:rnd(5,20)+floorNum*3}); }
  var pn = rnd(1,2);
  for(var pi=0; pi<pn; pi++){ var pp = placeEssential(1); if(pp) items.push({kind:"potion", x:pp.x, y:pp.y}); }
  if(floorNum === 1 && !items.some(function(it){ return it.kind === "potion"; })){
    var gp2 = placeEssential(1); if(gp2) items.push({kind:"potion", x:gp2.x, y:gp2.y}); // floor 1 always has a potion
  }
  if(floorNum < LAST_FLOOR && player.weaponIdx < WEAPONS.length-1){
    genWeaponDueIdx = player.weaponIdx+1;
    var wp = placeEssential(2);
    if(wp) items.push({kind:"weapon", x:wp.x, y:wp.y, idx:player.weaponIdx+1});
  }
  if(floorNum === LAST_FLOOR){
    var kp = placeEssential(1); if(kp) items.push({kind:"potion", x:kp.x, y:kp.y});
  }
  // G04 — snapshot for validateFloor(): how many potions this attempt placed.
  genPotionsPlaced = items.filter(function(it){ return it.kind === "potion"; }).length;
}
