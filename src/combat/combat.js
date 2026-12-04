/* src/combat/combat.js
 * Globals defined: addFloat, playerAttack, enemyDamagePlayer, enemyTurn
 * Globals used: floats, WEAPONS, player, rnd, sfx, enemies, kills, gold, RNG,
 *   itemAt, items, logMsg, winGame, loseGame, gameState, dist, choice, freeTile,
 *   turnCount, hasLineOfSight, stepToward
 * Extracted verbatim from app/index.html lines 521-553 and 614-700 at c01e2a1
 * (Phase 2). No logic changes. The two ranges are joined with a single blank line;
 * lines 555-613 (tryMove, drinkPotion, descend, endTurn) belong to WS-1's
 * src/core/turn-engine.js.
 */
"use strict";

/* ================= Combat & turns ================= */
function addFloat(x,y,text,color){ floats.push({x:x,y:y,text:text,color:color,life:1}); }

function playerAttack(e){
  var dmg = WEAPONS[player.weaponIdx].atk + rnd(0,2);
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg, "#ffd166");
  sfx.hit();
  if(e.hp <= 0){
    var dropX = e.x, dropY = e.y;
    enemies.splice(enemies.indexOf(e),1);
    kills++;
    var loot = rnd(2,9);
    gold += loot;
    sfx.kill();
    logMsg("You slew the " + e.name + "! (+" + loot + " gold)");
    if(!e.boss && RNG.next() < 0.35 && !itemAt(dropX, dropY)){
      items.push({kind:"potion", x:dropX, y:dropY});
      logMsg("The " + e.name + " dropped a potion!");
    }
    if(e.boss){ winGame(); }
  } else {
    logMsg("You hit the " + e.name + " for " + dmg + ". (" + e.hp + "/" + e.maxhp + " HP left)");
  }
}

function enemyDamagePlayer(e, dmg, label){
  player.hp -= dmg; player.flash = 1;
  addFloat(player.x, player.y, "-"+dmg, "#ff6b4a");
  sfx.hurt();
  logMsg(label || (e.name + " hits you for " + dmg + "."));
  if(player.hp <= 0){ player.hp = 0; loseGame(); }
}

function enemyTurn(){
  // iterate over a copy — enemies may die only on the player's turn, but be safe
  var list = enemies.slice();
  for(var i=0;i<list.length;i++){
    if(gameState !== "playing") return;
    var e = list[i];
    if(enemies.indexOf(e) === -1) continue;
    var d = dist(e.x, e.y, player.x, player.y);
    // Slumber rule (kept, G01b): only the far side of the dungeon slumbers
    // until you draw near — but the gate is latched, not re-checked every
    // turn. A BFS detour around a wall is NOT monotonic in Manhattan
    // distance: the shortest route can legitimately carry an enemy from
    // d=10 out to d=13 before closing in again, and the old unlatched
    // `d > 12` check froze it mid-route forever (P-G01 failed at (15,2),
    // d=13, on a valid 17-step route). Once an enemy has been within 12
    // it is alerted and finishes its route; an enemy never approached
    // still slumbers.
    if(d <= 12) e.alerted = true;
    if(d > 12){
      // A telegraphed shatter fizzles if the hero slips far away before it lands.
      if(e.boss && e.telegraph){
        e.telegraph = false;
        logMsg("👑 The Bone King's BONE SHATTER fizzles as you slip away into the dark.");
      }
      if(!e.alerted) continue; // only the far side of the dungeon slumbers until you draw near
    }

    if(e.type === "bat"){
      // Wanders at random; bites if it lands next to the hero
      if(d === 1){ enemyDamagePlayer(e, e.atk); continue; }
      var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      var dir = choice(dirs);
      var nx = e.x + dir[0], ny = e.y + dir[1];
      if(freeTile(nx,ny)){ e.x = nx; e.y = ny; }
    }
    else if(e.type === "slime"){
      // Adjacent: bump-attacks in melee like any other enemy, every turn.
      // At range 2–3 with a clear line it spits acid for 2,
      // but spitting has a 1-turn cooldown — on the off turn it oozes closer,
      // so a slime acts every single turn and never just idles.
      if(d === 1){ enemyDamagePlayer(e, e.atk); }
      else if(d <= 3 && hasLineOfSight(e) && turnCount - e.lastSpit >= 2){
        var spit = 2;
        e.lastSpit = turnCount;
        enemyDamagePlayer(e, spit, e.name + " spits acid at you for " + spit + ".");
      }
      else { stepToward(e); }
    }
    else { // skeleton + Bone King chase
      if(d === 1){
        if(e.boss){
          // ---- Bone King attack cycle (G09) ----
          // Every 4th turn (turnCount % 4 === 0) with the hero adjacent,
          // the king TELEGRAPHS instead of attacking: he raises his blade,
          // the log warns, and he deals NO damage that turn — step away
          // and the shatter never lands. On the FOLLOWING turn the
          // telegraphed BONE SHATTER strikes for ATK+4 (10), but only if
          // the hero is still adjacent; if the hero moved away, the
          // shatter fizzles (see the d !== 1 branch below). On any other
          // adjacent turn the king lands his normal ATK 6 hit.
          // Balance: the +4 bonus is unchanged; the telegraph turn replaces
          // a normal 6-damage hit, so against a hero who never moves the
          // king deals 22 damage per 4-turn cycle instead of 28.
          if(e.telegraph){
            e.telegraph = false;
            enemyDamagePlayer(e, e.atk + 4, "👑 The Bone King unleashes BONE SHATTER for " + (e.atk+4) + "!");
          } else if(turnCount % 4 === 0){
            e.telegraph = true;
            logMsg("👑 The Bone King raises his shattered blade — BONE SHATTER is coming! Step away!");
          } else {
            enemyDamagePlayer(e, e.atk);
          }
        } else {
          enemyDamagePlayer(e, e.atk);
        }
      } else if(e.boss && e.telegraph){
        // The hero stepped out of reach after the telegraph: the shatter
        // fizzles, and the king closes in again instead of striking air.
        e.telegraph = false;
        logMsg("👑 The Bone King's BONE SHATTER fizzles — you stepped out of reach!");
        stepToward(e);
      } else {
        stepToward(e);
      }
    }
  }
}
