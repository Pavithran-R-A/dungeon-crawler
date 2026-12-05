/* src/combat/bosses.js
 * Globals defined: BOSS_FLOORS, BOSS_TABLE, makeBoss, bossSpecialRange,
 *   bossSpecialHits, bossDangerTiles
 * Globals used: dist (src/core/rng.js — called at runtime only, by the
 *   geometry helpers above; the table itself stays pure data).
 * Phase 3 (WS-3): the 4 new bosses. The Bone King (floor 5) stays in
 * src/combat/enemies.js via makeEnemy("king") — unchanged.
 *
 * Each boss has a NAMED telegraphed special on a fixed turn cycle,
 * distinct from the Bone King's BONE SHATTER (adjacent-only, +4):
 *   - telegraph turn: turnCount % specialCycle === 0 while the hero is
 *     within specialRange — the boss warns and deals NO damage.
 *   - strike turn: the FOLLOWING enemy turn, if the hero is still
 *     within specialRange, the special strikes for atk + specialBonus;
 *     if the hero left range, it fizzles (see the enemyTurn() boss
 *     branch in docs/release/PHASE3-PATCHES-ws3.md, which also fizzles
 *     on the d > 12 slumber rule like the king).
 * MC9 Step 1 (telegraph fix, option (a)): specialRange is 1 for ALL
 * bosses — the Bone King precedent. From melee (d=1) one orthogonal
 * step reaches d=2, outside range 1, so the taught counterplay
 * ("Get out of range!") is now true for every boss with the existing
 * one-move window. No other boss stat changes here.
 * MC9 Step 1 (iii) Sovereign/Nightmare: Sovereign base HP 200 -> 180
 * (Nightmare 260 -> 234). Model dose-response: 185 leaves the PESS
 * bound at 1/4 (non-Knight PESS hit is 39; 240 still needs 7 hits);
 * 180 is the minimum dose clearing PESS 4/4 (234 = 6 x 39). Range,
 * cycle, atk, bonus and all other bosses unchanged.
 * Fields the combat code needs: telegraph, lastSpecial, specialName,
 * specialCycle, specialRange, specialBonus.
 *
 * MC9 Addendum Group A (MC-065/MC-066): the special's damage geometry
 * lives here, once, as pure functions of the boss object — combat.js
 * (strike / telegraph trigger) and renderer.js (danger tiles) both call
 * these, so the rendered telegraph can never drift from the damage.
 * The Bone King has no specialRange field (built by makeEnemy("king")),
 * so the range defaults to 1 — the adjacency the King branch in
 * combat.js already used. dist() comes from src/core/rng.js, loaded
 * before this module (src/load-order.json); it is only called at
 * runtime, never at load time.
 */
"use strict";

/* Boss floors for the 25-floor run (WS-1 owns LAST_FLOOR=25 and the
 * boss-floor stairs=null rule; this table is the WS-3 boss roster). */
var BOSS_FLOORS = [5, 10, 15, 20, 25];

var BOSS_TABLE = {
  10: { type:"duchess", name:"The Drowned Duchess", glyph:"🌊", hp:90, atk:8, color:"#7fc8e8",
        specialName:"TIDAL SURGE", specialCycle:5, specialRange:1, specialBonus:6 },
  15: { type:"matriarch", name:"The Ember Matriarch", glyph:"🔥", hp:120, atk:10, color:"#e86a3c",
        specialName:"EMBER NOVA", specialCycle:4, specialRange:1, specialBonus:6 },
  20: { type:"sporemother", name:"The Spore Mother", glyph:"🍄", hp:150, atk:11, color:"#b48ce8",
        specialName:"SPORE BURST", specialCycle:6, specialRange:1, specialBonus:5 },
  25: { type:"sovereign", name:"The Crypt Sovereign", glyph:"☠️", hp:180, atk:13, color:"#f2e6c9",
        specialName:"GRAVE CALL", specialCycle:5, specialRange:1, specialBonus:6 }
};

/* MC9 Addendum Group A (MC-065/MC-066) — the special's damage
 * geometry, defined once and shared by combat.js and renderer.js.
 * bossSpecialRange: the strike radius (1 for every boss since the Step 1
 * telegraph fix; the Bone King defaults to 1 — he carries no field).
 * bossSpecialHits: the strike predicate — exactly what combat.js
 * checks when a telegraphed special resolves. A hero standing on a
 * tile where this is true takes the special; anywhere else, it fizzles.
 * bossDangerTiles: the hero-occupiable tiles the special would strike
 * (1 <= dist <= range; the boss's own tile is excluded — no hero can
 * stand there). The renderer draws exactly this set while a telegraph
 * is set, so rendered tiles == damage tiles by construction. */
function bossSpecialRange(boss){
  return (boss && typeof boss.specialRange === "number") ? boss.specialRange : 1;
}
function bossSpecialHits(boss, hx, hy){
  if(!boss) return false;
  return dist(hx, hy, boss.x, boss.y) <= bossSpecialRange(boss);
}
function bossDangerTiles(boss){
  var out = [];
  if(!boss) return out;
  var r = bossSpecialRange(boss);
  for(var dx = -r; dx <= r; dx++){
    for(var dy = -r; dy <= r; dy++){
      var d = Math.abs(dx) + Math.abs(dy);
      if(d === 0 || d > r) continue;
      out.push({ x: boss.x + dx, y: boss.y + dy });
    }
  }
  return out;
}

/* Returns the boss object for a boss floor, or null for a non-boss floor
 * (floor 5 returns null — the Bone King is built by makeEnemy("king")).
 * x/y default to 0,0; the generation.js patch passes the boss-room
 * coordinates. */
function makeBoss(floorNum, x, y){
  var def = BOSS_TABLE[floorNum];
  if(!def) return null;
  return { type:def.type, name:def.name, glyph:def.glyph,
           x:(x === undefined ? 0 : x), y:(y === undefined ? 0 : y),
           hp:def.hp, maxhp:def.hp, atk:def.atk, color:def.color, flash:0,
           boss:true, behavior:"boss",
           telegraph:false, lastSpit:-99, lastShot:-99, lastSpecial:-99,
           specialName:def.specialName, specialCycle:def.specialCycle,
           specialRange:def.specialRange, specialBonus:def.specialBonus,
           alerted:false };
}
