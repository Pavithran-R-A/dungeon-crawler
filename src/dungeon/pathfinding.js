/* src/dungeon/pathfinding.js
 * Globals defined: hasLineOfSight, stepToward, beginEnemyTurnPathfinding
 * Globals used: player, isFloor, stairs, enemyAt, dist
 * Extracted verbatim from app/index.html lines 702-754 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

/* W-PERF-BFS-2 (§20 follow-up): ONE distance-field BFS per enemy turn.
 * enemyTurn() calls beginEnemyTurnPathfinding() once; the field holds the
 * shortest-path distance from the player to every tile (static geometry
 * only: floor tiles, excluding the stairs and merchant tiles exactly as
 * stepToward's BFS does). Each enemy then steps from the field instead of
 * running its own full-floor BFS — O(tiles) per turn instead of
 * O(tiles x enemies), plus a short decreasing-path walk per enemy.
 *
 * Behavior-identity (why the field step equals the per-enemy BFS step):
 * let D be the field and k = D[e]. The per-enemy BFS's goal is a free
 * tile at Manhattan distance 1 from the player, i.e. a free tile with
 * D == 1, and any path from e to a goal has length >= k-1, with equality
 * iff it decreases D by exactly 1 at every step. So the BFS finds a goal
 * at depth k-1 iff an unblocked decreasing-D path exists from e, and
 * then its first step is the earliest (up, left, right, down) free
 * neighbour with D == k-1 that lies on such a path — BFS explores level
 * 1 in that order and a depth-(k-1) goal can only descend from a
 * D == k-1 neighbour. mc9FieldStep() takes that earliest free D == k-1
 * neighbour and greedily walks a decreasing-D path to D == 1, checking
 * every tile against LIVE occupancy (enemies that already moved this
 * turn block their new tiles; vacated tiles are free). If the walk
 * succeeds, the step is provably the BFS step; if it fails — no
 * decreasing path, or every D == k-1 neighbour occupied — stepToward
 * falls through to the ORIGINAL per-enemy BFS below, unchanged. A
 * missing/stale field (direct stepToward call outside enemyTurn, new
 * floor, player moved) also falls through. The fallback is the safety
 * net: the field path can only ever return a step the BFS would return.
 */
var _mc9DistField = null; // {dist:Int32Array, grid, px, py, floor, turn} or null

function beginEnemyTurnPathfinding(){
  _mc9DistField = null;
  if(typeof player === "undefined" || !player) return;
  if(typeof COLS !== "number" || typeof ROWS !== "number" || !grid) return;
  var W = COLS, H = ROWS;
  var distF = new Int32Array(W * H);
  for(var i = 0; i < distF.length; i++) distF[i] = -1;
  var q = new Int32Array(W * H);
  var qh = 0, qt = 0;
  var sIdx = player.y * W + player.x;
  if(sIdx < 0 || sIdx >= distF.length) return;
  distF[sIdx] = 0;
  q[qt++] = sIdx;
  var hasMerchant = (typeof merchantAt === "function");
  var dirs = [[0,-1],[-1,0],[1,0],[0,1]];
  while(qh < qt){
    var cur = q[qh++];
    var cx = cur % W, cy = (cur / W) | 0;
    var cd = distF[cur];
    for(var d = 0; d < 4; d++){
      var nx = cx + dirs[d][0], ny = cy + dirs[d][1];
      if(nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      var nIdx = ny * W + nx;
      if(distF[nIdx] !== -1) continue;
      if(!isFloor(nx, ny)) continue;
      if(stairs && nx === stairs.x && ny === stairs.y) continue;
      if(hasMerchant && merchantAt(nx, ny)) continue;
      distF[nIdx] = cd + 1;
      q[qt++] = nIdx;
    }
  }
  _mc9DistField = {
    dist: distF, grid: grid, px: player.x, py: player.y,
    floor: (typeof floorNum !== "undefined" ? floorNum : -1),
    turn: (typeof turnCount !== "undefined" ? turnCount : -1)
  };
}

// Field-guided step for one enemy. Returns [nx, ny] iff it is provably
// the step the per-enemy BFS would take; null otherwise (caller falls
// back to the original BFS). `occupied` is the live per-call snapshot
// (same contents stepToward's BFS used to test enemyAt()).
function mc9FieldStep(f, e, occupied){
  var W = COLS;
  var dirs = [[0,-1],[-1,0],[1,0],[0,1]];
  function fieldFree(nx, ny){
    if(!isFloor(nx, ny)) return false;
    if(stairs && nx === stairs.x && ny === stairs.y) return false;
    if(typeof merchantAt === "function" && merchantAt(nx, ny)) return false;
    if(nx === player.x && ny === player.y) return false;
    if(occupied[nx + "," + ny]) return false;
    return true;
  }
  var k = f.dist[e.y * W + e.x];
  var step = null;
  for(var i = 0; i < 4; i++){
    var nx = e.x + dirs[i][0], ny = e.y + dirs[i][1];
    if(f.dist[ny * W + nx] === k - 1 && fieldFree(nx, ny)){ step = [nx, ny]; break; }
  }
  if(!step) return null;
  // Greedy decreasing-D walk from step to a goal tile (D == 1), every
  // tile checked live-free. Success proves a shortest (length k-1)
  // route exists through step, so the BFS step is step (see header).
  var cx = step[0], cy = step[1], cd = k - 1;
  while(cd > 1){
    var nxt = null;
    for(var j = 0; j < 4; j++){
      var mx = cx + dirs[j][0], my = cy + dirs[j][1];
      if(f.dist[my * W + mx] === cd - 1 && fieldFree(mx, my)){ nxt = [mx, my]; break; }
    }
    if(!nxt) return null; // decreasing path blocked: let the BFS detour
    cx = nxt[0]; cy = nxt[1]; cd--;
  }
  return step;
}

function hasLineOfSight(e){
  // Acid spit travels in a straight line: same row or column, no wall between
  if(e.x !== player.x && e.y !== player.y) return false;
  var dx = Math.sign(player.x - e.x), dy = Math.sign(player.y - e.y);
  var x = e.x + dx, y = e.y + dy;
  while(x !== player.x || y !== player.y){
    if(!isFloor(x,y)) return false;
    x += dx; y += dy;
  }
  return true;
}
function stepToward(e){
  // BFS pathfinding (G01): one step along the shortest route to the
  // nearest tile adjacent to the player. Deterministic neighbour order
  // (up, left, right, down) so equal-length routes always resolve the
  // same way. Blocked: walls, the stairs tile, the merchant tile
  // (MC-077: reserved NPC tile — an enemy must never path onto it),
  // the player's tile, and tiles occupied by other enemies (dynamic
  // occupancy — positions are read live, so an enemy that already moved
  // this turn blocks its new tile and a vacated tile is free again).
  // If no route exists the enemy waits in place instead of stalling
  // against a wall forever.
  // Replaces the old greedy Manhattan step, which stalled at U-walls and
  // could mirror a sidestepping hero forever (equal-distance tie-breaks
  // preferred horizontal moves, so a chaser never closed the gap — the
  // Loop 3 250-turn boss stall, see G01b).
  var dirs = [[0,-1],[-1,0],[1,0],[0,1]];
  var startKey = e.x + "," + e.y;
  var prev = {}; prev[startKey] = null;
  var q = [[e.x, e.y]];
  // W-SEC-PERF (§20): snapshot of occupied tiles, built once per call.
  // enemyAt() is a linear scan over all enemies, and the BFS below
  // calls it for every visited tile — O(tiles x enemies) per enemy,
  // O(tiles x enemies^2) per turn (~1.4M comparisons/turn at 49
  // enemies; measured enemyTurn() mean 23–55 ms, p95 111–124 ms).
  // The snapshot is exactly equivalent: no enemy moves during the
  // BFS (positions are written only after the route is found), and
  // the BFS tests enemyAt() only for truthiness, which the set
  // answers identically — including this enemy's own start tile,
  // which the prev[] check already excludes before this test.
  var occupied = {};
  for(var oi = 0; oi < enemies.length; oi++){ occupied[enemies[oi].x + "," + enemies[oi].y] = true; }
  // W-PERF-BFS-2: try the per-turn distance field first (see header).
  // The field is valid only for the floor / player position / turn it
  // was computed for; anything else falls through to the BFS below.
  var f = _mc9DistField;
  if(f && f.grid === grid && f.px === player.x && f.py === player.y
      && f.floor === floorNum && f.turn === turnCount){
    var fk = f.dist[e.y * COLS + e.x];
    if(fk === 1) return; // adjacent: the BFS below would return the start tile as goal — no move
    if(fk > 1){
      // No free goal tile => the BFS below would explore the whole floor
      // and find nothing, so the enemy waits. A goal tile is a free tile
      // with D == 1 (floor, not stairs/merchant, Manhattan-adjacent to
      // the player); the only way such a tile is not a BFS goal is live
      // occupancy, checked here. This short-circuits the most expensive
      // case — a full ring of enemies around the player (the siege
      // scenario in the perf harness), where every enemy would otherwise
      // pay a full-floor BFS plus a failed decreasing-path walk.
      var goalFree = false;
      for(var gi = 0; gi < 4; gi++){
        var gx = player.x + dirs[gi][0], gy = player.y + dirs[gi][1];
        if(gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) continue;
        if(f.dist[gy * COLS + gx] === 1 && !occupied[gx + "," + gy]){ goalFree = true; break; }
      }
      if(!goalFree) return;
      var fstep = mc9FieldStep(f, e, occupied);
      if(fstep){ e.x = fstep[0]; e.y = fstep[1]; return; }
      // No unblocked decreasing path: fall through to the BFS detour.
    }
    // fk < 0 (unreachable from the player): fall through to the BFS.
  }
  // W-SEC-PERF (§20): index cursor instead of q.shift() — identical
  // FIFO dequeue order, O(1) per dequeue instead of O(n) array shift.
  // stepToward runs a full-floor BFS per enemy per turn; the shift
  // made every dequeue copy the queue (measured on this VM:
  // enemyTurn() mean 23–55 ms, p95 111–124 ms, max 204 ms).
  // Traversal order — and therefore every route — is unchanged.
  var qi = 0;
  var goal = null;
  while(qi < q.length){
    var cur = q[qi++];
    if(dist(cur[0], cur[1], player.x, player.y) === 1){ goal = cur; break; }
    for(var i=0;i<dirs.length;i++){
      var nx = cur[0]+dirs[i][0], ny = cur[1]+dirs[i][1];
      var key = nx + "," + ny;
      if(prev.hasOwnProperty(key)) continue;
      if(!isFloor(nx, ny)) continue;
      if(stairs && nx === stairs.x && ny === stairs.y) continue;
      // MC-077: the merchant tile is reserved — an enemy must never
      // path onto it (the hero can never step there either: bumping it
      // opens the shop). Guarded like freeTile: features.js may be
      // absent in a partial harness boot.
      if(typeof merchantAt === "function" && merchantAt(nx, ny)) continue;
      if(nx === player.x && ny === player.y) continue;
      if(occupied[key]) continue;
      prev[key] = cur;
      q.push([nx, ny]);
    }
  }
  if(!goal) return; // no route: wait in place (defined behaviour)
  var step = goal;
  var p = prev[step[0] + "," + step[1]];
  while(p && (p[0] !== e.x || p[1] !== e.y)){
    step = p;
    p = prev[step[0] + "," + step[1]];
  }
  e.x = step[0]; e.y = step[1];
}
