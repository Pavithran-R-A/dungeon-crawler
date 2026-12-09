/*
 * src/core/turn-engine.js
 * Defines: tryMove, tryAttack, drinkPotion, descend, endTurn
 * Uses: gameState, player, items, stairs, floorNum, gold, turnCount,
 *   totalPotionsDrunk, WEAPONS, LAST_FLOOR (config.js), audio, sfx
 *   (presentation/audio.js), enemyAt, itemAt, isFloor (state.js),
 *   playerAttack, enemyTurn (combat/combat.js), genFloor
 *   (dungeon/generation.js), logMsg, updateHUD, addFloat
 *   (presentation/interface.js / renderer.js), loseGame
 *   (presentation/interface.js), getPlayerAtk, getGoldMult, applyRelic,
 *   getRelic (progression/relics.js), tryRangedAttack (combat.js),
 *   merchantAt, trapAt, triggerTrap, checkSecretRoomEntry,
 *   CONSUMABLE_NAMES, CONSUMABLE_KEYS, openMerchant (dungeon/features.js),
 *   isBossFloor, getBiomeForFloor (dungeon/biomes.js), onBossKilled
 *   (below), bumpStat, fireAchievementEvent (core/serialization.js)
 * Source: app/index.html lines 555-613 at c01e2a1 (Phase 2).
 * Extracted verbatim from app/index.html lines 555-613 at c01e2a1 (Phase 2). No logic changes.
 *
 * MC-078 (input contract): a MOVE input steps, bumps an adjacent enemy,
 * opens the merchant, or descends — it NEVER attacks at range. The
 * Ranger's 2-tile shot and reach-weapon 2-tile strike used to fire
 * implicitly from tryMove, so a hero trying to step forward past a foe
 * 2 tiles away attacked instead of repositioning, with no input that
 * could just move. Ranged / reach attacks now require the explicit
 * ATTACK input (tryAttack): Shift+direction on keyboard, Y+direction
 * on gamepad, the ATK toggle + D-pad on touch. The adjacent
 * bump-to-attack convention is deliberate and unchanged: bumping an
 * adjacent enemy (by move OR by attack) hits it.
 */
"use strict";
function tryMove(dx, dy){
  if(gameState !== "playing") return;
  // MC-107: only legal orthogonal unit steps may reach the board.
  // Dispatch clamps magnitude, but a diagonal (or zero) step is not a
  // move in this game — it must be refused here as well as in
  // dispatchAction, so no caller can move the hero diagonally.
  if(Math.abs(dx) + Math.abs(dy) !== 1) return;
  audio();
  var nx = player.x + dx, ny = player.y + dy;
  var e = enemyAt(nx, ny);
  // Adjacent bump-to-attack: the deliberate convention (unchanged).
  if(e){ playerAttack(e); endTurn(); return; }
  // MC-078: NO implicit ranged / reach attack here any more. A move
  // input steps; the 2-tile shot / strike lives in tryAttack (explicit
  // attack input) so the hero can always reposition past a foe 2 tiles
  // away. (The old tryRangedAttack / reach blocks sat here.)
  // WS-5: bumping the merchant opens the shop (no turn, no move).
  var merch = (typeof merchantAt === "function") ? merchantAt(nx, ny) : null;
  if(merch){ if(typeof openMerchant === "function") openMerchant(); return; }
  if(!isFloor(nx, ny)){ sfx.bump(); return; } // bumping a wall costs no turn
  player.x = nx; player.y = ny;
  // Phase 6 WS-2: footstep on every accepted move. Wall bumps return
  // above (they already play bump); bump-attacks return earlier (they
  // play sword via playerAttack) — this line is reached only by a
  // genuine step, exactly once per move.
  if(typeof sfx !== "undefined" && typeof sfx.footstep === "function") sfx.footstep();

  // Pick up loot underfoot
  var it = itemAt(nx, ny);
  if(it){
    // MC-098 (N4): a full pouch cannot take another potion, and a full
    // consumable stack cannot take another consumable — the item stays
    // on the floor, unpicked-up, so the run can never reach an
    // unsavable count above the cap the save validator enforces.
    // MC-105: a floor weapon no stronger than the equipped weapon is
    // never auto-equipped — stepping on it leaves it where it lies,
    // instead of silently downgrading the player's equipment.
    // MC-122: "stronger" is the shared weaponValue utility (reach /
    // lifesteal / thorns / crit / pierce), not raw attack alone.
    var potionCap = (typeof POTION_MAX === "number") ? POTION_MAX : 99;
    var consumableCap = (typeof CONSUMABLE_MAX === "number") ? CONSUMABLE_MAX : 99;
    var takeIt = true;
    if(it.kind === "potion" && (player.potions || 0) >= potionCap){
      takeIt = false;
      logMsg("Your potion pouch is full (" + potionCap + " max) — you leave the potion.");
    } else if(it.kind === "consumable" && (player.consumables[it.sub] || 0) >= consumableCap){
      takeIt = false;
      logMsg("You carry as many " + CONSUMABLE_NAMES[it.sub] + "s as you can hold — you leave it.");
    } else if(it.kind === "weapon" && WEAPONS[it.idx] && WEAPONS[player.weaponIdx]
        && (typeof weaponValueOrAtk === "function" ? weaponValueOrAtk(it.idx) : WEAPONS[it.idx].atk)
        <= (typeof weaponValueOrAtk === "function" ? weaponValueOrAtk(player.weaponIdx) : WEAPONS[player.weaponIdx].atk)){
      takeIt = false;
      logMsg("The " + WEAPONS[it.idx].name + " is no upgrade over your " + WEAPONS[player.weaponIdx].name + " — you leave it.");
    }
    if(takeIt){
    items.splice(items.indexOf(it),1);
    // WS-4: gold piles pay out multiplied (relic gold); WS-6: the amount
    // actually received is the gold earned for achievements.
    if(it.kind === "gold"){ var gAmt = Math.round(it.amt * getGoldMult()); gold += gAmt; sfx.pickup(); logMsg("Picked up " + gAmt + " gold."); if(typeof bumpStat === "function") bumpStat("goldEarned", gAmt); if(typeof fireAchievementEvent === "function") fireAchievementEvent("gold"); }
    if(it.kind === "potion"){ player.potions++; sfx.pickup(); logMsg("Picked up a potion. (Q to drink)"); }
    if(it.kind === "weapon"){ player.weaponIdx = it.idx; sfx.weapon(); logMsg("Found the " + WEAPONS[it.idx].name + "! Attack is now " + getPlayerAtk() + "."); }
    // WS-4 relic pickup + WS-6 relic hook. `relic` is resolved first:
    // WS-6's line reads relic.cursed, so it must exist in this scope
    // (the spec's bare `relic` would throw ReferenceError).
    // §4.4: the pickup goes through the offer seam — below the cap it
    // applies immediately (identical behavior); at the cap it opens a
    // pending offer (no retirement, no stat change) and the found-bump
    // fires only at acceptance in resolveRelicOffer.
    if(it.kind === "relic"){ var relic = (typeof getRelic === "function") ? getRelic(it.relicId) : null; var relicResult = (typeof offerRelic === "function") ? offerRelic(player, it.relicId, {source:"field", unidentified:(it.unidentified === true)}) : applyRelic(player, it.relicId, (it.unidentified === true) ? {hideIdentity:true} : undefined); if(relicResult.ok){ if(typeof sfx !== "undefined" && typeof sfx.relic === "function") sfx.relic(); if(typeof bumpStat === "function"){ bumpStat("relicsFound", 1); if(relic && relic.cursed) bumpStat("cursedRelicsFound", 1); } if(typeof fireAchievementEvent === "function") fireAchievementEvent("relic"); } }
    if(it.kind === "consumable"){ player.consumables[it.sub] = (player.consumables[it.sub]||0)+1; sfx.pickup(); logMsg("Picked up a " + CONSUMABLE_NAMES[it.sub] + ". (" + CONSUMABLE_KEYS[it.sub] + " to use)"); }
    }
  }

  // §4.4 relic choice (MC-119): a grant at the 8-relic cap opens a
  // pending offer instead of retiring the oldest relic — the hero stops
  // to decide. The rest of the step's tile-entry events are DEFERRED,
  // not dropped: the step is recorded (resume from the shrine) and
  // completed exactly once when the offer resolves
  // (resumeDeferredTileEntry, called from resolveRelicOffer), so the
  // hero can never descend with an offer pending, and a trap / shrine /
  // fountain / secret room / stairs underfoot can never be silently
  // skipped. The turn is spent here, as before; the resume spends none.
  if(player.pendingRelicOffer){
    player.deferredTileEntry = { x: nx, y: ny, from: "shrine" };
    endTurn(); return;
  }
  var _tileEntry = completeTileEntry(nx, ny, "shrine", true);
  if(_tileEntry === "deferred"){
    // A shrine grant at the cap opened an offer mid-step (the shrine
    // itself is spent and paid — resume after it, at the trap).
    player.deferredTileEntry = { x: nx, y: ny, from: "trap" };
    endTurn(); return;
  }
  // "done" (turn spent inside) or "terminal" (run ended mid-step):
  // nothing more to do.
}

/* completeTileEntry(nx, ny, from, spendTurn) — MC-119. The post-pickup
 * tile-entry sequence of one step, in the frozen order: shrine, trap,
 * fountain, secret-room discovery, adjacent-shrine offers, stairs.
 * Extracted verbatim from tryMove so the same sequence runs for a fresh
 * step and for a step resumed after a relic decision — one ordering,
 * one implementation, no drift between the two paths.
 *   from: "shrine" — run the shrine step first; "trap" — the shrine
 *     step already ran (the offer opened after it), resume at the trap.
 *   spendTurn: true when this call owns the step's turn (a fresh
 *     tryMove step — the stairs branch and the fall-through end the
 *     turn, exactly as before); false when the turn was already spent
 *     by the interrupted step (a resume after offer resolution) — the
 *     resumed events must not spend a second turn.
 * Returns "done" | "deferred" | "terminal":
 *   "done" — every event ran; the turn was ended inside iff spendTurn.
 *   "deferred" — a relic offer opened mid-sequence (a shrine grant at
 *     the cap); the caller records the deferral (resuming at the trap)
 *     and spends the turn. The shrine itself is spent and paid — the
 *     resume never re-runs it.
 *   "terminal" — gameState left "playing" mid-sequence (a lethal
 *     shrine payment or trap); no turn is spent, no later event runs.
 * The trap / fountain overlap the old comment claimed impossible
 * (placeFountain excludes trap tiles) CAN be built by later systems
 * (a kill drop, a harness, a future placer): both branches run in
 * order here, each exactly once, so no ordering assumption is
 * load-bearing any more. */
function completeTileEntry(nx, ny, from, spendTurn){
  if(from === "shrine"){
    // Phase 4 WS-3: stepping onto a shrine pays its stated cost and grants
    // its stated effect (once, then spent); an unaffordable shrine costs
    // nothing and stays unspent.
    if(typeof stepOnShrine === "function") stepOnShrine(nx, ny);
    // MC-108: a shrine payment can (defensively) end the run — stop this
    // step here instead of processing traps, fountains and stairs for a
    // dead hero.
    if(gameState !== "playing") return "terminal";
    // §4.4: a shrine grant at the cap opens a pending offer — stop the
    // step here too (same shape as the pickup guard above).
    if(player.pendingRelicOffer) return "deferred";
  }
  // WS-5: traps trigger on step (after pickup, before stairs); a lethal
  // trap ends the run here, so the stairs check is gameState-guarded.
  var steppedTrap = (typeof trapAt === "function") ? trapAt(nx, ny) : null;
  if(steppedTrap && steppedTrap.armed){
    triggerTrap(steppedTrap);
    // WS-6: survived the trap (still playing after it fired).
    if(gameState === "playing"){ if(typeof bumpStat === "function") bumpStat("trapsSurvived", 1); if(typeof fireAchievementEvent === "function") fireAchievementEvent("trapSurvived"); }
    // MC-108: a lethal trap ends the step here — no fountain, secret
    // room, shrine-offer or stairs processing for a dead hero.
    if(gameState !== "playing") return "terminal";
  }
  // WS-4 (Phase 4): fountains heal once per floor, then run dry — same
  // step-on shape as the trap branch above (after pickup, before
  // stairs). drinkFromFountain() only consumes the fountain when it
  // actually heals, so stepping on one at full health wastes nothing.
  var steppedFountain = (typeof fountainAt === "function") ? fountainAt(nx, ny) : null;
  if(steppedFountain && !steppedFountain.used && typeof drinkFromFountain === "function"){
    drinkFromFountain(steppedFountain);
  }
  // WS-5: secret-room entry check (logs "hidden cache" once) + WS-6 hook.
  if(typeof checkSecretRoomEntry === "function"){
    if(checkSecretRoomEntry()){
      if(typeof bumpStat === "function") bumpStat("secretsFound", 1);
      // Phase 4 WS-3: first entry logs one seeded-choice lore line
      // and bumps runStats.loreFound (mysteries.js).
      if(typeof onSecretRoomFound === "function") onSecretRoomFound();
      if(typeof fireAchievementEvent === "function") fireAchievementEvent("secretFound");
    }
  }

  // Phase 4 WS-3: a shrine next to the hero states its cost and effect
  // once in the log; walking away costs nothing.
  if(typeof checkShrineOffers === "function") checkShrineOffers();
  // Stairs — descending costs a turn: the dungeon acts while you climb down
  if(stairs && nx === stairs.x && ny === stairs.y && gameState === "playing"){
    descend();
    if(spendTurn) endTurn();
    return "done";
  }
  if(spendTurn) endTurn();
  return "done";
}

/* resumeDeferredTileEntry() — MC-119. Called from resolveRelicOffer
 * after a pending relic decision resolves (either action): completes
 * the step the offer interrupted, exactly once. The deferral is
 * cleared FIRST (a second resolution finds nothing to resume), and
 * the hero must still be standing on the deferred tile in a live run
 * — board input is inert while an offer is pending, so that is the
 * normal case; a deferral whose hero has somehow left the tile is
 * discarded, never run for a tile the hero is not on. If the resume
 * itself opens a fresh offer (a shrine grant at the cap while resuming
 * from the shrine stage), the step is interrupted again and re-recorded
 * resuming after the shrine. Returns true when a deferral was
 * completed (or re-recorded), false when there was nothing to resume.
 * Never throws. */
function resumeDeferredTileEntry(){
  try{
    if(typeof player === "undefined" || !player) return false;
    var d = player.deferredTileEntry;
    if(!d) return false;
    if(gameState !== "playing") return false;
    if(player.pendingRelicOffer) return false;
    if(player.x !== d.x || player.y !== d.y){ player.deferredTileEntry = null; return false; }
    var from = (d.from === "shrine" || d.from === "trap") ? d.from : "trap";
    player.deferredTileEntry = null;
    var r = (typeof completeTileEntry === "function")
      ? completeTileEntry(d.x, d.y, from, false) : "done";
    if(r === "deferred"){
      player.deferredTileEntry = { x: d.x, y: d.y, from: "trap" };
    }
    return true;
  }catch(e){ return false; }
}

// MC-078: the EXPLICIT attack input (dispatchAction "attack";
// Shift+direction on keyboard, Y+direction on gamepad, ATK toggle +
// D-pad on touch). Attacks in the given direction and NOTHING else:
//   - an adjacent enemy is bump-attacked (the same deliberate
//     convention as a move bump, same damage, same turn cost);
//   - otherwise a Ranger shoots an enemy exactly 2 tiles away
//     (tryRangedAttack: -1 damage, floor tile between), or a reach
//     weapon strikes an enemy exactly 2 tiles away;
//   - otherwise nothing happens and NO turn is spent (like bumping a
//     wall). A move input can therefore never attack by accident, and
//     an attack input can never move the hero by accident.
function tryAttack(dx, dy){
  if(gameState !== "playing") return;
  // MC-107: only legal orthogonal unit steps (see tryMove).
  if(Math.abs(dx) + Math.abs(dy) !== 1) return;
  audio();
  var nx = player.x + dx, ny = player.y + dy;
  var e = enemyAt(nx, ny);
  if(e){ playerAttack(e); endTurn(); return; }
  // Phase 3 WS-2: Ranger 2-tile shot (combat.js tryRangedAttack). A shot
  // spends the turn, exactly like a bump attack.
  if(tryRangedAttack(dx, dy)){ endTurn(); return; }
  // WS-4 reach: a reach weapon strikes an enemy two tiles away in the
  // attacked direction (through a floor tile).
  if(WEAPONS[player.weaponIdx].special === "reach" && isFloor(nx, ny)){
    var re = enemyAt(nx + dx, ny + dy);
    if(re){ playerAttack(re); endTurn(); return; }
  }
  logMsg("Nothing to attack there.");
}

function drinkPotion(){
  if(gameState !== "playing") return;
  audio();
  if(player.potions <= 0){ logMsg("No potions left."); sfx.bump(); return; }
  if(player.hp >= player.maxhp){ logMsg("You are already at full health."); return; }
  player.potions--;
  totalPotionsDrunk++;
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("potion");
  // §4.5 M1 (MC-112): the milestone potionBonus rides the same heal
  // (the relic potionBonus field is untouched by milestones — the
  // ledger is added here, alongside it).
  var heal = 16 + (player.potionBonus || 0) +
    ((player.milestoneBonus && player.milestoneBonus.potionBonus) || 0);
  // G03 — report the ACTUAL HP restored, not the nominal 16: near full
  // health only part of the potion takes effect (e.g. 30/32 heals 2).
  var healed = Math.min(player.maxhp - player.hp, heal);
  // Phase 4 WS-1: potion healing wasted to overheal (nominal heal minus
  // HP actually restored). 0 when the full potion took effect.
  if(typeof bumpStat === "function") bumpStat("overheal", heal - healed);
  player.hp += healed;
  addFloat(player.x, player.y, "+"+healed, "#8be08b");
  // Phase 6 WS-2: the drink-potion site plays heal (a distinct
  // brighter figure), NOT potion — no double-play. sfx.potion stays
  // for its other sites: bandage (features.js) and fountain
  // (pacing.js), which are not potion drinks.
  if(typeof sfx !== "undefined" && typeof sfx.heal === "function") sfx.heal();
  logMsg("You drink a potion and recover " + healed + " HP.");
  endTurn();
}

function onBossKilled(){
  if(floorNum >= LAST_FLOOR){ winGame(); return; }
  // §4.5 M1 (MC-112): Boss Milestone Boon — granted ONLY once the run
  // has actually LEFT the boss floor (descend() below reports true).
  // Exactly once per floor (grantMilestoneBoon checks the claimed
  // set); F25 pays nothing (the run ends on victory above). The
  // announcement is logged AFTER the descend: the log keeps only
  // the last 4 lines and the descend's own lines would bury it.
  // MC-135: the grant used to run BEFORE the descend, so a failed
  // descend left the run standing on the boss floor WITH the claim
  // already recorded — and a claim for the floor the run is still on
  // fails _validateSave (rules 3+5: a claimed floor must be below the
  // save's floor and below floorsReached), so the recovered run could
  // never be suspended until the re-kill. Granting after a successful
  // descend keeps the recovered state a valid save; the re-kill on a
  // regenerated floor grants it then, exactly once via the claimed
  // set. On a successful descend the grant is synchronous inside this
  // call, before any player action — uninterrupted runs see the same
  // boon at the same moment as before.
  var _bossFloor = floorNum;
  logMsg("The boss falls! A way down opens before you.");
  var _descended = descend();
  if(_descended){
    var _mb = null;
    if(typeof grantMilestoneBoon === "function")
      _mb = grantMilestoneBoon(player, _bossFloor, { quiet: true });
    if(_mb && _mb.granted && _mb.message && typeof logMsg === "function") logMsg(_mb.message);
  }
}

function descend(){
  // MC-134: a floor transition never carries enemy-phase state with
  // it. Phases end before any descend is called, so this is normally
  // a no-op — it only fires for a stale flag left by a fault. Guarded:
  // combat.js may be absent in a partial harness boot.
  try{ if(typeof _mc9ArmbInPhase !== "undefined") _mc9ArmbInPhase = false; }catch(e){}
  // MC-135: descend() reports whether the run actually DESCENDED
  // (true) or is still standing on the floor it started from (false:
  // generation failed and a recovery ran, or the failure was terminal).
  // onBossKilled() uses this to decide whether the boss-floor
  // milestone may be granted yet. completeTileEntry() ignores it.
  floorNum++;
  // MC-126: generate BEFORE any progression is recorded. The old order
  // incremented the floor, synced floorsReached and fired the descend /
  // floorReach achievements, and only then called genFloor() — so a
  // generation failure (which used to throw) left the run on a floor
  // that was never entered, with achievements already paid for it.
  // genFloor() now never throws and restores the previous floor on
  // total failure; a failure here rolls the descend back entirely:
  // floorNum, stats and achievements are untouched, and the player
  // keeps the floor they were on. The player stepped onto the stairs
  // tile to trigger this descend, so on an ordinary floor they are
  // left standing on it — nudge them to a neighbouring free tile,
  // because a save with the player on the stairs is invalid and a
  // suspend from there would fail. Stepping on the stairs again
  // retries the descend (each attempt draws fresh RNG).
  var _gen = null;
  try{ _gen = genFloor(); }catch(e){ _gen = { ok:false, reason:"generation threw: " + (e && e.message ? e.message : String(e)) }; }
  if(!(_gen && _gen.ok)){
    floorNum--;
    // A boss floor has no stairs: the boss is dead, so the restored
    // floor is boss-less and the player has no way down. Regenerate
    // the same boss floor once, in place, so a live boss returns and
    // the player can re-kill it and retry the descend (the milestone
    // is NOT claimed yet — onBossKilled grants it only after a
    // successful descend — so the re-kill grants it then, exactly once
    // via the claimed set). If that regeneration fails too, build the
    // static arena (MC-135, genStaticBossFloor): a bare-but-valid boss
    // floor that needs no generator, so the run always has a boss to
    // kill and a way down. Only if even the arena fails does the run
    // stay on the restored floor with the failure reported (the
    // previous terminal behaviour); a new run can still be started.
    if(typeof isBossFloor === "function" && isBossFloor(floorNum)){
      var _hasBoss = false;
      try{ for(var _bi = 0; _bi < enemies.length; _bi++) if(enemies[_bi].boss){ _hasBoss = true; break; } }catch(e){}
      if(!_hasBoss){
        var _regen = null;
        try{ _regen = genFloor(); }catch(e){ _regen = { ok:false, reason:"generation threw: " + (e && e.message ? e.message : String(e)) }; }
        if(_regen && _regen.ok){
          if(typeof logMsg === "function") logMsg("The way down crumbles — the crypt reshapes itself and the boss stirs again. Slay it to try the descent once more.");
          if(typeof updateHUD === "function"){ try{ updateHUD(); }catch(e){} }
          return false;
        }
        var _arena = null;
        try{ _arena = (typeof genStaticBossFloor === "function") ? genStaticBossFloor() : { ok:false, reason:"no static arena builder" }; }catch(e){ _arena = { ok:false, reason:"static arena threw: " + (e && e.message ? e.message : String(e)) }; }
        if(_arena && _arena.ok){
          if(typeof logMsg === "function") logMsg("The way down crumbles and the crypt cannot rebuild itself — a bare arena forms around you, and the boss stirs again. Slay it to try the descent once more.");
          if(typeof updateHUD === "function"){ try{ updateHUD(); }catch(e){} }
          return false;
        }
      }
    } else if(stairs && player && player.x === stairs.x && player.y === stairs.y){
      var _dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      for(var _di = 0; _di < _dirs.length; _di++){
        var _nx = player.x + _dirs[_di][0], _ny = player.y + _dirs[_di][1];
        try{
          if(typeof freeTile === "function" ? freeTile(_nx, _ny) : (typeof isFloor === "function" && isFloor(_nx, _ny))){
            player.x = _nx; player.y = _ny; break;
          }
        }catch(e){}
      }
    }
    if(typeof logMsg === "function") logMsg("The way down crumbles before you — you stay on floor " + floorNum + ". (generation failed: " + ((_gen && _gen.reason) || "unknown") + ")");
    if(typeof updateHUD === "function"){ try{ updateHUD(); }catch(e){} }
    return false;
  }
  // Live-sync floorsReached: achievements (delver / deep-delver /
  // floor-25) test runStats.floorsReached on the descend/floorReach
  // events fired below. runSummary() also syncs it, but only at run end,
  // so without this the floor achievements could never fire during play.
  try{ if(typeof runStats !== "undefined" && runStats && floorNum > runStats.floorsReached) runStats.floorsReached = floorNum; }catch(e){}
  if(typeof fireAchievementEvent === "function"){ fireAchievementEvent("descend"); fireAchievementEvent("floorReach"); }
  sfx.stairs();
  // Phase 4 WS-3: descending identifies every carried unidentified
  // relic at once, and announces any shrine beside the new spawn.
  if(typeof identifyRelics === "function") identifyRelics();
  if(typeof checkShrineOffers === "function") checkShrineOffers();
  logMsg("You descend to floor " + floorNum + ".");
  if(floorNum === LAST_FLOOR){
    sfx.boss();
    logMsg("The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!");
  } else if(isBossFloor(floorNum)){
    sfx.boss();
    logMsg("A boss of the " + getBiomeForFloor(floorNum).name + " awaits on this floor. Slay it to descend!");
  }
  // Phase 6 WS-3: ambience follows the new floor's biome. Boss floors
  // get the intro cue + boss theme; any other floor stops boss music
  // (the boss floor behind is done). Guarded: audio is cosmetic only.
  // NOTE: WS-2 also edits turn-engine.js (tryMove call sites) — this
  // hook stays in descend()/boss-entry lines only.
  try{ if(typeof setAmbienceBiome === "function") setAmbienceBiome(getBiomeForFloor(floorNum).id); }catch(e){}
  try{
    if(isBossFloor(floorNum)){
      var _bossId = "king"; // floor 5: the Bone King
      if(floorNum !== 5 && typeof BOSS_TABLE !== "undefined" && BOSS_TABLE[floorNum]) _bossId = BOSS_TABLE[floorNum].type;
      if(typeof bossIntro === "function") bossIntro(_bossId);
      if(typeof startBossMusic === "function") startBossMusic(_bossId);
      // WS-5 integration: the SFX-layer roar alongside the music intro.
      if(typeof sfx !== "undefined" && sfx && typeof sfx.bossRoar === "function") sfx.bossRoar();
    } else if(typeof stopMusic === "function"){
      stopMusic();
    }
  }catch(e){}
  updateHUD();
  return true;
}

function endTurn(){
  // MC-108: the turn lifecycle ends with the run. A terminal action
  // (a killing blow, a lethal trap or blast, a boss kill that wins the
  // run) has already closed the run by the time control reaches here;
  // spending another turn — incrementing turnCount and letting the
  // board act — on a finished run corrupts the recorded summary and
  // breaks the one-lifecycle contract. Live turns are unaffected:
  // every call site runs while gameState is "playing" unless its own
  // action just terminalized the run.
  if(gameState !== "playing") return;
  turnCount++;
  enemyTurn();
  updateHUD();
}

