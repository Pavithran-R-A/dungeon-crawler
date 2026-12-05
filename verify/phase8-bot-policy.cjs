'use strict';
// Phase 8 WS-4 — shared "skilled bot" policy for input-driven attempts.
// Pure functions over plain state snapshots (no DOM, no game globals),
// so the SAME decision code runs in the live CDP driver
// (verify/drive-phase8-100.cjs), the in-process seed screener
// (verify/screen-ws4-seeds.cjs) and the vm harness
// (tests/harness/mc-phase8-ws4.cjs).
//
// Policy (D-8.8, the G01b lesson): BFS stair-seeking + sane targeting —
// attack an adjacent enemy, BOSS INCLUDED, before anything else; drink
// at low HP; descend when the floor is clear. Bot-policy stalls are
// reported as BOT stalls, never as game-difficulty evidence.
//
// Snapshot shape (live CDP reads and vm globals both build it):
//   { x, y, hp, maxhp, potions, enemies: [{x,y,hp,boss,elite}],
//     stairs: {x,y}|null, grid, floor, bossFloor, merchant: {x,y}|null,
//     merchantOpen, kills, turns }
// Decision shape:
//   {kind:'drink'} | {kind:'close-merchant'} |
//   {kind:'attack', dx, dy} | {kind:'move', dx, dy} | {kind:'stuck'}
// A move/attack decision is always a single orthogonal step; the caller
// turns it into ONE real key event.

var DIRS = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};
var DIR_ORDER = ['right', 'down', 'left', 'up']; // deterministic fallback order

// Drink when HP is at or below this fraction of max HP and a potion
// remains. 0.35 keeps the bot alive through ordinary melee without
// chugging at every scratch; a potion at full HP is never spent (the
// game itself refuses that drink, and the threshold never fires there).
var DRINK_FRACTION_NUM = 35;
var DRINK_FRACTION_DEN = 100;

function key(x, y) { return x + ',' + y; }
function isFloorTile(grid, x, y) {
  return y >= 0 && y < grid.length && x >= 0 && x < grid[0].length && grid[y][x] === 1;
}

// BFS from (sx,sy) to the nearest tile in `targets` (a Set of "x,y"),
// over floor tiles, treating `blocked` tiles as walls. Returns the first
// step {dx,dy} toward the nearest target, 'arrived' when already on a
// target tile, or null when no target is reachable.
function bfsFirstStep(grid, sx, sy, targets, blocked) {
  if (targets.has(key(sx, sy))) return 'arrived';
  var R = grid.length, C = grid[0].length;
  var prev = new Map([[key(sx, sy), null]]);
  var q = [[sx, sy]];
  var qi = 0;
  while (qi < q.length) {
    var cur = q[qi++];
    for (var d = 0; d < 4; d++) {
      var dd = [DIRS.up, DIRS.down, DIRS.left, DIRS.right][d];
      var nx = cur[0] + dd[0], ny = cur[1] + dd[1];
      var k = key(nx, ny);
      if (nx < 0 || ny < 0 || nx >= C || ny >= R) continue;
      if (grid[ny][nx] !== 1) continue;
      if (blocked && blocked.has(k)) continue;
      if (prev.has(k)) continue;
      prev.set(k, [cur[0], cur[1], dd]);
      if (targets.has(k)) {
        var step = dd, node = [nx, ny];
        var p = prev.get(key(node[0], node[1]));
        while (p) { step = p[2]; node = [p[0], p[1]]; p = prev.get(key(node[0], node[1])); }
        return { dx: step[0], dy: step[1] };
      }
      q.push([nx, ny]);
    }
  }
  return null;
}

// Tiles that are never stepped on while pathing: enemy-occupied tiles
// (bump-attack handles those), the merchant's tile (bumping it opens
// the shop; the bot never shops), and — while hunting — the stairs
// tile (stepping on it would descend mid-hunt).
function blockedSet(state, includeStairs) {
  var b = new Set();
  for (var i = 0; i < state.enemies.length; i++) b.add(key(state.enemies[i].x, state.enemies[i].y));
  if (state.merchant) b.add(key(state.merchant.x, state.merchant.y));
  if (includeStairs && state.stairs) b.add(key(state.stairs.x, state.stairs.y));
  return b;
}

// Free floor tiles orthogonally adjacent to any enemy in `list`.
function adjacentTargets(state, list) {
  var t = new Set();
  var blocked = blockedSet(state, true);
  for (var i = 0; i < list.length; i++) {
    var e = list[i];
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (var d = 0; d < 4; d++) {
      var x = e.x + dirs[d][0], y = e.y + dirs[d][1];
      if (isFloorTile(state.grid, x, y) && !blocked.has(key(x, y))) t.add(key(x, y));
    }
  }
  return t;
}

function adjacentEnemy(state) {
  var best = null;
  for (var i = 0; i < state.enemies.length; i++) {
    var e = state.enemies[i];
    if (Math.abs(e.x - state.x) + Math.abs(e.y - state.y) !== 1) continue;
    // Boss first (G01b lesson: never ignore an adjacent boss), then
    // lowest HP (finish kills), then first seen.
    if (!best) { best = e; continue; }
    if (e.boss && !best.boss) { best = e; continue; }
    if (!e.boss && best.boss) continue;
    if (e.hp < best.hp) best = e;
  }
  return best;
}

function decide(state) {
  if (state.merchantOpen) return { kind: 'close-merchant' };
  if (state.potions > 0 && state.hp * DRINK_FRACTION_DEN <= DRINK_FRACTION_NUM * state.maxhp)
    return { kind: 'drink' };
  var adj = adjacentEnemy(state);
  if (adj) {
    return { kind: 'attack', dx: Math.sign(adj.x - state.x), dy: Math.sign(adj.y - state.y) };
  }
  var blocked = blockedSet(state, true);
  // Movement targets: on a boss floor the boss is the objective (the
  // stairs do not exist until it dies); elsewhere any enemy.
  var hunt = state.enemies;
  if (state.bossFloor) {
    var bosses = state.enemies.filter(function (e) { return e.boss; });
    if (bosses.length) hunt = bosses;
  }
  if (hunt.length) {
    var step = bfsFirstStep(state.grid, state.x, state.y, adjacentTargets(state, hunt), blocked);
    if (step && step !== 'arrived') return { kind: 'move', dx: step.dx, dy: step.dy };
    if (step === 'arrived') return { kind: 'stuck' }; // adjacent-target tile but no adjacent enemy: inconsistent board
  }
  // No reachable enemy: head for the stairs (non-boss floors only;
  // on a boss floor stairs is null until the boss dies).
  if (state.stairs) {
    var toStairs = bfsFirstStep(state.grid, state.x, state.y,
      new Set([key(state.stairs.x, state.stairs.y)]), blockedSet(state, false));
    if (toStairs && toStairs !== 'arrived') return { kind: 'move', dx: toStairs.dx, dy: toStairs.dy };
    if (toStairs === 'arrived') return { kind: 'stuck' }; // standing on the stairs without descending: inconsistent board
  }
  // Fallback: first open floor direction that is not the tile we just
  // came from (anti-bounce), else any open direction, else stuck.
  for (var i = 0; i < DIR_ORDER.length; i++) {
    var d = DIRS[DIR_ORDER[i]];
    var nx = state.x + d[0], ny = state.y + d[1];
    if (!isFloorTile(state.grid, nx, ny)) continue;
    if (blocked.has(key(nx, ny))) continue;
    if (state.prevX !== undefined && nx === state.prevX && ny === state.prevY) continue;
    return { kind: 'move', dx: d[0], dy: d[1] };
  }
  for (var j = 0; j < DIR_ORDER.length; j++) {
    var d2 = DIRS[DIR_ORDER[j]];
    var nx2 = state.x + d2[0], ny2 = state.y + d2[1];
    if (isFloorTile(state.grid, nx2, ny2) && !blocked.has(key(nx2, ny2)))
      return { kind: 'move', dx: d2[0], dy: d2[1] };
  }
  return { kind: 'stuck' };
}

// Stuck-iteration detector (D-8.8). observe() is called once per
// decided action with the pre-action snapshot. It reports:
//   'oscillation' — the last OSC_WINDOW observations span at most 2
//     distinct tiles with no kill and no floor change (bot bouncing);
//   'no-progress' — NO_PROGRESS actions with no kill and no floor
//     change (bot walking without achieving anything).
// A kill or a floor change resets both counters. Normal play never
// trips either: floor 1 clears in well under 150 actions and a boss
// fight in well under 40.
var OSC_WINDOW = 40;
var NO_PROGRESS_LIMIT = 150;
function StuckDetector() {
  this.window = []; // recent {x, y, floor}
  this.sinceProgress = 0;
  this.lastKills = null;
  this.lastFloor = null;
}
StuckDetector.prototype.observe = function (snap) {
  if (this.lastKills === null) {
    this.lastKills = snap.kills; this.lastFloor = snap.floor;
    this.window.push({ x: snap.x, y: snap.y, floor: snap.floor });
    return null;
  }
  if (snap.kills !== this.lastKills || snap.floor !== this.lastFloor) {
    this.lastKills = snap.kills; this.lastFloor = snap.floor;
    this.sinceProgress = 0; this.window = [];
  }
  this.sinceProgress++;
  this.window.push({ x: snap.x, y: snap.y, floor: snap.floor });
  if (this.window.length > OSC_WINDOW) this.window.shift();
  if (this.sinceProgress >= NO_PROGRESS_LIMIT) return 'no-progress';
  if (this.window.length >= OSC_WINDOW) {
    var distinct = new Set(this.window.map(function (p) { return p.floor + ':' + p.x + ',' + p.y; }));
    if (distinct.size <= 2) return 'oscillation';
  }
  return null;
};

// ---- Result aggregation (never merge across test types: these tables
// are LIVE-INPUT only; seeded-sim tables live with WS-3) ----
function emptyCell() {
  return { attempts: 0, wins: 0, deaths: 0, stalled: 0, setupFailed: 0,
    floors: 0, turns: 0, damageDealt: 0, damageTaken: 0, kills: 0,
    deathCauses: {} };
}
function accumulate(cell, a) {
  cell.attempts++;
  if (a.outcome === 'won') cell.wins++;
  else if (a.outcome === 'dead') cell.deaths++;
  else if (a.outcome === 'stalled') cell.stalled++;
  else cell.setupFailed++;
  cell.floors += a.floorsReached || 0;
  cell.turns += a.turns || 0;
  cell.damageDealt += a.damageDealt || 0;
  cell.damageTaken += a.damageTaken || 0;
  cell.kills += a.kills || 0;
  if (a.outcome === 'dead' && a.deathCause) {
    cell.deathCauses[a.deathCause] = (cell.deathCauses[a.deathCause] || 0) + 1;
  }
}
function finalize(cell) {
  var n = cell.attempts || 1;
  return { attempts: cell.attempts, wins: cell.wins, deaths: cell.deaths,
    stalled: cell.stalled, setupFailed: cell.setupFailed,
    winRate: cell.wins / cell.attempts,
    meanFloors: cell.floors / n, meanTurns: cell.turns / n,
    meanDamageDealt: cell.damageDealt / n, meanDamageTaken: cell.damageTaken / n,
    meanKills: cell.kills / n, deathCauses: cell.deathCauses };
}
function aggregate(attempts) {
  var byDifficulty = {}, byClass = {}, byCell = {}, overall = emptyCell();
  attempts.forEach(function (a) {
    var d = byDifficulty[a.difficulty] || (byDifficulty[a.difficulty] = emptyCell());
    var c = byClass[a.class] || (byClass[a.class] = emptyCell());
    var cellKey = a.difficulty + ' / ' + a.class;
    var cell = byCell[cellKey] || (byCell[cellKey] = emptyCell());
    accumulate(d, a); accumulate(c, a); accumulate(cell, a); accumulate(overall, a);
  });
  function fin(map) {
    var out = {};
    Object.keys(map).sort().forEach(function (k) { out[k] = finalize(map[k]); });
    return out;
  }
  return { byDifficulty: fin(byDifficulty), byClass: fin(byClass),
    byCell: fin(byCell), overall: finalize(overall) };
}

// D-8.10 per-attempt record shape. Returns a list of missing fields
// (empty = valid). `outcome` must be one of won/dead/stalled/
// setup-failed/timeout.
var ATTEMPT_FIELDS = ['attempt', 'seed', 'difficulty', 'class', 'outcome',
  'floorsReached', 'deathCause', 'killerName', 'equipment', 'damageDealt',
  'damageTaken', 'potionsUsed', 'goldEarned', 'goldSpent', 'gold', 'turns',
  'kills', 'bossesSlain', 'durationMs', 'stalledStates', 'invalidTransitions'];
function validateAttempt(a) {
  var missing = [];
  ATTEMPT_FIELDS.forEach(function (f) {
    // deathCause / killerName are legitimately null for won, stalled and
    // setup-failed attempts (nothing killed the hero); they are required
    // non-null only for deaths. Every other field must be non-null.
    if (f === 'deathCause' || f === 'killerName') {
      if (a[f] === undefined) missing.push(f);
      else if (a.outcome === 'dead' && (a[f] === null || a[f] === '')) missing.push(f);
      return;
    }
    if (a[f] === undefined || a[f] === null) missing.push(f);
  });
  if (['won', 'dead', 'stalled', 'setup-failed', 'timeout'].indexOf(a.outcome) === -1)
    missing.push('outcome:' + a.outcome);
  if (a.equipment && (a.equipment.weapon === undefined || a.equipment.relics === undefined))
    missing.push('equipment.weapon/relics');
  return missing;
}

module.exports = { DIRS, DIR_ORDER, DRINK_FRACTION_NUM, DRINK_FRACTION_DEN,
  bfsFirstStep, decide, StuckDetector, OSC_WINDOW, NO_PROGRESS_LIMIT,
  aggregate, validateAttempt, ATTEMPT_FIELDS };
