/*
 * src/core/config.js
 * Defines: COLS, ROWS, LAST_FLOOR, MIN_TILE, TILE_WALL, TILE_FLOOR, WEAPONS
 * Uses: (none)
 * Source: app/index.html lines 170-183 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 170-183 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";
/* ================= Config ================= */
var COLS = 26, ROWS = 17, LAST_FLOOR = 5;
// G10: tiles never shrink below this, even on a tiny stage (240x320).
var MIN_TILE = 10;
var TILE_WALL = 0, TILE_FLOOR = 1;

var WEAPONS = [
  {name:"Rusty Sword", atk:4},
  {name:"Iron Sword", atk:6},
  {name:"Knight's Blade", atk:8},
  {name:"Rune Sword", atk:11},
  {name:"Kingsbane", atk:14}
];

