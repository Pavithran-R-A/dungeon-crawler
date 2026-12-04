/* src/combat/enemies.js
 * Globals defined: makeEnemy
 * Globals used: floorNum
 * Extracted verbatim from app/index.html lines 508-519 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

function makeEnemy(type, x, y){
  var f = floorNum;
  var base = {
    skeleton:{ name:"Skeleton", glyph:"💀", hp:6 + f*3,  atk:3 + Math.floor((f-1)/2), color:"#e8e4cf" },
    bat:     { name:"Bat",      glyph:"🦇", hp:4 + f*2,  atk:2 + Math.floor((f-1)/2), color:"#b088d8" },
    slime:   { name:"Slime",    glyph:"🟢", hp:8 + f*3,  atk:3 + Math.floor((f-1)/2), color:"#7fb069" },
    king:    { name:"The Bone King", glyph:"👑", hp:50, atk:6, color:"#e9c46a" }
  }[type];
  return { type:type, name:base.name, glyph:base.glyph, x:x, y:y,
           hp:base.hp, maxhp:base.hp, atk:base.atk, color:base.color, flash:0, boss:(type==="king"),
           telegraph:false, lastSpit:-99, alerted:false };
}
