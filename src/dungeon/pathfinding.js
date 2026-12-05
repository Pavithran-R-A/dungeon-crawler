/* src/dungeon/pathfinding.js
 * Globals defined: hasLineOfSight, stepToward
 * Globals used: player, isFloor, stairs, enemyAt, dist
 * Extracted verbatim from app/index.html lines 702-754 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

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
  var goal = null;
  while(q.length){
    var cur = q.shift();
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
      if(enemyAt(nx, ny)) continue;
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
