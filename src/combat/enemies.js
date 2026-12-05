/* src/combat/enemies.js
 * Globals defined: ENEMY_TYPES, BIOME_IDS, BOSS_FLOORS_NOTE (see below),
 *   makeEnemy, pickSpawnType, spawnGroupSize, onEnemyDeath,
 *   nearestInjuredAlly
 * Globals used: floorNum, RNG, rnd, choice, enemies, player, dist,
 *   freeTile, enemyDamagePlayer, logMsg, addFloat, gold, kills, items,
 *   gameState, goldMult, getGoldMult, potionDropMult, itemAt, bumpStat,
 *   fireAchievementEvent, onEliteKilled, onBossKilled
 * Phase 3 (WS-3): expanded from the 4 Phase 2 types (skeleton, bat,
 * slime, king — stat lines UNCHANGED) to 20 enemy types. Each new type
 * has a floor-scaled stat line, a distinct behavior tag consumed by the
 * enemyTurn() branches in the WS-3 patch spec
 * (docs/release/PHASE3-PATCHES-ws3.md), and a per-biome spawn weight.
 * Behavior tags: chase, wander, spit (existing) + ranged, charger,
 * splitter, swarmer, healer, burrower, exploder, shielder, blinker,
 * bruiser, thief, summoner, aura, patroller, skirmisher.
 */
"use strict";

/* Biome ids — must match WS-1's src/dungeon/biomes.js ids. */
var BIOME_IDS = ["mossy", "flooded", "ember", "fungal", "bone"];

/* Enemy registry. hp/atk are functions of floor f so every type scales.
 * weights: per-biome spawn weight (0 = never spawns there).
 * minFloor: earliest floor the type may spawn on (ordinary floors).
 * behavior: tag consumed by enemyTurn() branches (patch spec).
 * armor: flat damage reduction applied in playerAttack() (patch spec).
 * splitsInto: type spawned x2 on death (splitter, handled by
 *   onEnemyDeath()).
 * group: swarmer types spawn in groups of spawnGroupSize() (patch spec
 *   generation.js calls it).
 */
var ENEMY_TYPES = {
  /* ---- Phase 2 types (stat lines verbatim, unchanged) ---- */
  skeleton: { name:"Skeleton", glyph:"💀", hp:function(f){ return 6 + f*3; }, atk:function(f){ return 3 + Math.floor((f-1)/2); }, color:"#e8e4cf",
    behavior:"chase", minFloor:1, weights:{mossy:3, flooded:2, ember:2, fungal:2, bone:3} },
  bat:      { name:"Bat", glyph:"🦇", hp:function(f){ return 4 + f*2; }, atk:function(f){ return 2 + Math.floor((f-1)/2); }, color:"#b088d8",
    behavior:"wander", minFloor:1, weights:{mossy:2, flooded:2, ember:1, fungal:2, bone:1} },
  slime:    { name:"Slime", glyph:"🟢", hp:function(f){ return 8 + f*3; }, atk:function(f){ return 3 + Math.floor((f-1)/2); }, color:"#7fb069",
    behavior:"spit", minFloor:1, weights:{mossy:3, flooded:3, ember:1, fungal:3, bone:1} },
  king:     { name:"The Bone King", glyph:"👑", hp:function(f){ return 50; }, atk:function(f){ return 6; }, color:"#e9c46a",
    behavior:"chase", boss:true, minFloor:5, weights:{mossy:0, flooded:0, ember:0, fungal:0, bone:0} },

  /* ---- Phase 3: 16 new types ---- */
  archer:   { name:"Crypt Archer", glyph:"🏹", hp:function(f){ return 5 + f*2; }, atk:function(f){ return 2 + Math.floor(f/2); }, color:"#c9a86a",
    behavior:"ranged", minFloor:3, weights:{mossy:2, flooded:2, ember:2, fungal:1, bone:3} },
  charger:  { name:"Dusk Charger", glyph:"🐗", hp:function(f){ return 9 + f*3; }, atk:function(f){ return 4 + Math.floor(f/2); }, color:"#a8763e",
    behavior:"charger", minFloor:2, weights:{mossy:2, flooded:1, ember:2, fungal:2, bone:2} },
  broodslime:{ name:"Brood Slime", glyph:"🟣", hp:function(f){ return 10 + f*3; }, atk:function(f){ return 3 + Math.floor(f/2); }, color:"#9b7ede",
    behavior:"splitter", splitsInto:"mite", minFloor:4, weights:{mossy:2, flooded:3, ember:0, fungal:3, bone:0} },
  mite:     { name:"Slime Mite", glyph:"🔹", hp:function(f){ return 2 + f; }, atk:function(f){ return 1 + Math.floor(f/3); }, color:"#b388eb",
    behavior:"swarmer", group:true, minFloor:4, weights:{mossy:1, flooded:2, ember:0, fungal:3, bone:1} },
  acolyte:  { name:"Moss Acolyte", glyph:"🌿", hp:function(f){ return 6 + f*2; }, atk:function(f){ return 2 + Math.floor(f/2); }, color:"#8fce6e",
    behavior:"healer", minFloor:4, weights:{mossy:3, flooded:1, ember:0, fungal:2, bone:1} }, // Phase 8 R-1: healer unlock staggered off floor 3 (was 3; floor-3 death spike, WS-3 §5)
  molefiend:{ name:"Molefiend", glyph:"🦡", hp:function(f){ return 7 + f*3; }, atk:function(f){ return 3 + Math.floor(f/2); }, color:"#8a7a5c",
    behavior:"burrower", minFloor:5, weights:{mossy:2, flooded:1, ember:1, fungal:2, bone:2} },
  wisp:     { name:"Volatile Wisp", glyph:"💥", hp:function(f){ return 4 + f*2; }, atk:function(f){ return 2 + Math.floor(f/2); }, color:"#ff9f43",
    behavior:"exploder", minFloor:6, weights:{mossy:1, flooded:1, ember:3, fungal:1, bone:1} },
  aegis:    { name:"Aegis Wight", glyph:"🛡️", hp:function(f){ return 12 + f*4; }, atk:function(f){ return 3 + Math.floor(f/2); }, color:"#9db8c9",
    behavior:"shielder", armor:2, minFloor:6, weights:{mossy:1, flooded:2, ember:1, fungal:1, bone:3} },
  rat:      { name:"Crypt Rat", glyph:"🐀", hp:function(f){ return 3 + f; }, atk:function(f){ return 2 + Math.floor(f/3); }, color:"#9c8e82",
    behavior:"swarmer", group:true, minFloor:1, weights:{mossy:3, flooded:2, ember:1, fungal:2, bone:2} },
  wraith:   { name:"Hollow Wraith", glyph:"👻", hp:function(f){ return 6 + f*2; }, atk:function(f){ return 3 + Math.floor(f/2); }, color:"#cfd8dc",
    behavior:"blinker", minFloor:7, weights:{mossy:1, flooded:2, ember:1, fungal:1, bone:3} },
  ogre:     { name:"Crypt Ogre", glyph:"👹", hp:function(f){ return 16 + f*5; }, atk:function(f){ return 5 + Math.floor(f/2); }, color:"#7d8c5c",
    behavior:"bruiser", minFloor:8, weights:{mossy:1, flooded:1, ember:2, fungal:1, bone:2} },
  thief:    { name:"Crypt Thief", glyph:"🥷", hp:function(f){ return 5 + f*2; }, atk:function(f){ return 2 + Math.floor(f/2); }, color:"#5c6b7a",
    behavior:"thief", minFloor:4, weights:{mossy:2, flooded:1, ember:1, fungal:1, bone:2} }, // Phase 8 R-1: thief unlock staggered off floor 3 (was 3; floor-3 death spike, WS-3 §5)
  cultist:  { name:"Ember Cultist", glyph:"🧙", hp:function(f){ return 6 + f*2; }, atk:function(f){ return 2 + Math.floor(f/2); }, color:"#e05d44",
    behavior:"summoner", minFloor:11, weights:{mossy:0, flooded:1, ember:3, fungal:1, bone:2} },
  sporefiend:{ name:"Sporefiend", glyph:"🦠", hp:function(f){ return 8 + f*3; }, atk:function(f){ return 2 + Math.floor(f/2); }, color:"#a3c14a",
    behavior:"aura", minFloor:16, weights:{mossy:1, flooded:1, ember:0, fungal:3, bone:0} },
  guardian: { name:"Bone Guardian", glyph:"🦴", hp:function(f){ return 14 + f*4; }, atk:function(f){ return 4 + Math.floor(f/2); }, color:"#d8d2c0",
    behavior:"patroller", minFloor:9, weights:{mossy:1, flooded:1, ember:1, fungal:1, bone:3} },
  imp:      { name:"Ember Imp", glyph:"😈", hp:function(f){ return 4 + f*2; }, atk:function(f){ return 2 + Math.floor(f/2); }, color:"#d94f30",
    behavior:"skirmisher", minFloor:11, weights:{mossy:1, flooded:1, ember:3, fungal:1, bone:1} }
};

function makeEnemy(type, x, y){
  var f = floorNum;
  var def = ENEMY_TYPES[type];
  if(!def) throw new Error("makeEnemy: unknown enemy type '" + type + "'");
  var hp = def.hp(f), atk = def.atk(f);
  return { type:type, name:def.name, glyph:def.glyph, x:x, y:y,
           hp:hp, maxhp:hp, atk:atk, color:def.color, flash:0, boss:!!def.boss,
           behavior:def.behavior, armor:(def.armor || 0),
           splitsInto:(def.splitsInto || null),
           telegraph:false, lastSpit:-99, lastShot:-99, lastSpecial:-99, alerted:false };
}

/* Weighted spawn pick for an ordinary (non-boss) floor: biome-weighted,
 * honouring each type's minFloor; bosses are never picked here (boss
 * floors spawn via makeBoss in the generation.js patch). Falls back to
 * skeleton if a biome/floor combination has no eligible type (cannot
 * happen with the tables above, but never return undefined).
 * Uses the seeded RNG only. */
function pickSpawnType(biomeId, floorNum){
  var pool = [], total = 0, t, def, w;
  for(t in ENEMY_TYPES){
    def = ENEMY_TYPES[t];
    if(def.boss) continue;
    if(floorNum < (def.minFloor || 1)) continue;
    w = (def.weights && def.weights[biomeId]) || 0;
    if(w > 0){ pool.push([t, w]); total += w; }
  }
  if(!pool.length) return "skeleton";
  var r = RNG.next() * total;
  for(var i=0;i<pool.length;i++){
    r -= pool[i][1];
    if(r <= 0) return pool[i][0];
  }
  return pool[pool.length-1][0];
}

/* How many of this type spawn at one scatter point: swarmers arrive in
 * groups of 3–5, everything else spawns singly. Uses the seeded RNG. */
function spawnGroupSize(type){
  var def = ENEMY_TYPES[type];
  if(def && def.group) return rnd(3, 5);
  return 1;
}

/* Most-injured ally of e within `range` tiles (excluding e itself), or
 * null. Used by the healer (acolyte) branch in enemyTurn(). */
function nearestInjuredAlly(e, range){
  var best = null, bestFrac = 1;
  for(var i=0;i<enemies.length;i++){
    var a = enemies[i];
    if(a === e) continue;
    if(dist(a.x, a.y, e.x, e.y) > range) continue;
    var frac = a.hp / a.maxhp;
    if(frac < 1 && frac < bestFrac){ best = a; bestFrac = frac; }
  }
  return best;
}

/* Death effects for splitter / exploder types. Called by the patched
 * playerAttack() AFTER the dead enemy has been spliced out of `enemies`
 * (so its tile is free for splitter children) and BEFORE loot is rolled.
 * `dropX/dropY` is the tile the enemy died on.
 * - splitter: spawns 2 `splitsInto` children on free adjacent tiles
 *   (fewer if no room — never overlapping, never on walls/player/stairs).
 * - exploder: deals 4 damage to the hero if adjacent, and 3 damage to
 *   each other adjacent enemy (no chain reactions: explosion-killed
 *   enemies are removed silently, without triggering their own
 *   onEnemyDeath).
 * Returns the number of children spawned (0 for non-splitters). */
function onEnemyDeath(e, dropX, dropY){
  var spawned = 0;
  if(e.splitsInto){
    var dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
    for(var i=0;i<dirs.length && spawned < 2;i++){
      var nx = dropX + dirs[i][0], ny = dropY + dirs[i][1];
      if(freeTile(nx, ny)){
        enemies.push(makeEnemy(e.splitsInto, nx, ny));
        spawned++;
      }
    }
    if(spawned > 0) logMsg("The " + e.name + " splits into " + spawned + " " + ENEMY_TYPES[e.splitsInto].name + (spawned > 1 ? "s!" : "!"));
  }
  if(e.behavior === "exploder"){
    if(dist(dropX, dropY, player.x, player.y) === 1){
      // Phase 4 WS-1: the blast is its own damage source — the recap
      // must say "explosion", not "combat".
      enemyDamagePlayer(e, 4, "The " + e.name + " explodes for 4!", "blast");
    }
    var blastBoss = null;
    for(var j=enemies.length-1;j>=0;j--){
      var other = enemies[j];
      if(dist(dropX, dropY, other.x, other.y) === 1){
        other.hp -= 3;
        addFloat(other.x, other.y, "-3", "#ff9f43");
        if(other.hp <= 0){
          enemies.splice(j, 1);
          kills++;
          // Phase 4 WS-6 (R-1): a blast kill runs the FULL kill sequence
          // inline — the same rewards the pierce kill pays
          // (combat.js:57-82) — but NEVER recurses into onEnemyDeath:
          // no chain reactions, no splitter children from blast kills.
          var bLoot = Math.round(rnd(2,9) * goldMult() * getGoldMult());
          gold += bLoot;
          // WS-5 integration: blast-kill loot pays the coin cue like
          // every other gold gain (it had none — WS-2 §6 gap 3).
          if(typeof sfx !== "undefined" && sfx && typeof sfx.coin === "function") sfx.coin();
          if(typeof bumpStat === "function") bumpStat("goldEarned", bLoot);
          if(typeof fireAchievementEvent === "function") fireAchievementEvent("kill");
          logMsg("The blast finishes the " + other.name + "! (+" + bLoot + " gold)");
          if(other.elite){
            if(typeof onEliteKilled === "function") onEliteKilled(other);
            if(typeof bumpStat === "function") bumpStat("eliteKills", 1);
            if(typeof fireAchievementEvent === "function") fireAchievementEvent("eliteKill");
          }
          if(!other.boss && RNG.next() < 0.35 * potionDropMult() && !itemAt(other.x, other.y)){
            items.push({kind:"potion", x:other.x, y:other.y});
            logMsg("The " + other.name + " dropped a potion!");
          }
          if(other.boss){
            if(typeof bumpStat === "function") bumpStat("bossesSlain", 1);
            if(typeof fireAchievementEvent === "function") fireAchievementEvent("bossKill");
            blastBoss = other;
          }
        }
      }
    }
    // A blast-killed boss is recorded during the loop and handled ONCE,
    // AFTER it: onBossKilled() -> descend() regenerates the floor, so it
    // must never run inside the iteration. Only while still playing, so
    // a hero killed by the same blast does not also descend / win.
    if(blastBoss && gameState === "playing" && typeof onBossKilled === "function") onBossKilled();
  }
  return spawned;
}
