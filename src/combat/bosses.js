/* src/combat/bosses.js
 * Globals defined: BOSS_FLOORS, BOSS_TABLE, makeBoss
 * Globals used: (none — pure data + construction; x/y are set by the
 *   caller, normally the generation.js boss-floor spawn)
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
 * Fields the combat code needs: telegraph, lastSpecial, specialName,
 * specialCycle, specialRange, specialBonus.
 */
"use strict";

/* Boss floors for the 25-floor run (WS-1 owns LAST_FLOOR=25 and the
 * boss-floor stairs=null rule; this table is the WS-3 boss roster). */
var BOSS_FLOORS = [5, 10, 15, 20, 25];

var BOSS_TABLE = {
  10: { type:"duchess", name:"The Drowned Duchess", glyph:"🌊", hp:90, atk:8, color:"#7fc8e8",
        specialName:"TIDAL SURGE", specialCycle:5, specialRange:3, specialBonus:6 },
  15: { type:"matriarch", name:"The Ember Matriarch", glyph:"🔥", hp:120, atk:10, color:"#e86a3c",
        specialName:"EMBER NOVA", specialCycle:4, specialRange:2, specialBonus:6 },
  20: { type:"sporemother", name:"The Spore Mother", glyph:"🍄", hp:150, atk:11, color:"#b48ce8",
        specialName:"SPORE BURST", specialCycle:6, specialRange:3, specialBonus:5 },
  25: { type:"sovereign", name:"The Crypt Sovereign", glyph:"☠️", hp:200, atk:13, color:"#f2e6c9",
        specialName:"GRAVE CALL", specialCycle:5, specialRange:4, specialBonus:6 }
};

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
