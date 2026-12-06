/*
 * src/core/config.js
 * Defines: COLS, ROWS, LAST_FLOOR, MIN_TILE, TILE_WALL, TILE_FLOOR
 * (WEAPONS moved to src/progression/equipment.js in Phase 3, WS-4.)
 * Uses: (none)
 * Source: app/index.html lines 170-183 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 170-183 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";
/* ================= Config ================= */
var COLS = 26, ROWS = 17, LAST_FLOOR = 25;
// G10: tiles never shrink below this, even on a tiny stage (240x320).
var MIN_TILE = 10;
var TILE_WALL = 0, TILE_FLOOR = 1;

/* MC-098 — the ONE canonical inventory caps, shared by every system
 * that touches them: floor pickup (turn-engine.js), merchant purchase
 * (economy.js), shrine refund (mysteries.js), combat-reward drops
 * (floor items, capped at pickup), serialization and restoration
 * (serialization.js validates against these same constants). A cap
 * enforced at every acquisition site can never produce a save the
 * validator rejects — no legitimate gameplay state is unsavable.
 * 99 is the de-facto cap the validator already enforced; it is far
 * above any realistic hoard (a full run places ~50 floor potions and
 * ~15 consumables), so the caps bind only on pathological hoarding,
 * where the pickup is refused and the item stays on the floor. */
var POTION_MAX = 99;
var CONSUMABLE_MAX = 99;

