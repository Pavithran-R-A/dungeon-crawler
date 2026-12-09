/* src/combat/combat.js
 * Globals defined: addFloat, KILL_POTION_DROP_CHANCE, resolveKill,
 *   playerAttack, enemyDamagePlayer, enemyTurn, _enemyTurnLoop,
 *   tryRangedAttack
 * Globals used: floats, WEAPONS, player, rnd, sfx, enemies, kills, gold, RNG,
 *   getPlayerAtk, getCritChance, getDodgeChance, getLifesteal, getThorns,
 *   getGoldMult, classHealOnKill, classAttackRange, classRangedPenalty
 *   (progression/relics.js + progression/classes.js),
 *   itemAt, items, logMsg, winGame, loseGame, gameState, dist, choice, freeTile,
 *   turnCount, hasLineOfSight, stepToward, onEnemyDeath, onEliteKilled,
 *   goldMult, potionDropMult, onBossKilled, bumpStat, fireAchievementEvent
 *   bossSpecialRange, bossSpecialHits (src/combat/bosses.js — the shared
 *   special geometry; bossEscapeExists is defined in this file)
 * Extracted verbatim from app/index.html lines 521-553 and 614-700 at c01e2a1
 * (Phase 2). No logic changes. The two ranges are joined with a single blank line;
 * lines 555-613 (tryMove, drinkPotion, descend, endTurn) belong to WS-1's
 * src/core/turn-engine.js.
 * Phase 3: playerAttack / enemyDamagePlayer are the MERGED versions of the
 * WS-1 / WS-2 / WS-3 / WS-4 / WS-5 / WS-6 patch specs (see
 * docs/release/PHASE3-INTEGRATION.md for the merge resolutions); enemyTurn
 * is WS-3's patch B plus the WS-5 smoke skip.
 */
"use strict";

/* ================= Combat & turns ================= */
function addFloat(x,y,text,color){ floats.push({x:x,y:y,text:text,color:color,life:1}); }

/* KILL_POTION_DROP_CHANCE — the single authoritative kill potion-drop
 * probability (MC-069). Phase 8 R-2 raised the primary path 35% ->
 * 40% and the bomb / blast paths were never retuned (they kept 35%);
 * pierce kills never rolled at all (0%). 40% is the reference value:
 * R-2 raised it deliberately because 0-potions deaths dominate, and
 * no evidence since says 40% is wrong — the alternate paths were
 * simply missed in that retune. Every kill path now routes through
 * resolveKill below, so all four pay exactly this chance (times
 * potionDropMult()). */
var KILL_POTION_DROP_CHANCE = 0.40;

/* resolveKill(e, dropX, dropY, opts) — the ONE authoritative
 * death-resolution pipeline (MC-069). Every kill path — primary bump
 * (playerAttack), pierce (playerAttack), bomb (damageEnemy, features.js),
 * explosion blast (onEnemyDeath, enemies.js) — routes through it, so
 * rewards, class effects, achievements and statistics are identical no
 * matter how the enemy died. Previously each path inlined its own copy
 * of the sequence and they had drifted apart: 40% vs 35% vs 0% potion
 * drops, pierce paid no Acolyte heal / eliteKills stat / kill cue,
 * blast and bomb paid no Acolyte heal.
 *
 * Order (the primary path's order, preserved exactly): splice + kills
 * -> death effects -> floor/run guard -> Acolyte heal -> scaled gold
 * loot -> kill achievement + cues -> elite hook + stat -> potion roll
 * -> boss stat/event. Returns {ended, bossKilled, duplicate}:
 * `ended` when a death effect descended / won the run or killed the
 * hero (caller must stop processing); `bossKilled` when the dead
 * enemy was a boss — the CALLER runs onBossKilled() (descend / win),
 * immediately for bump / pierce / bomb kills, deferred until after
 * its iteration for blast kills (the blast loop must never descend
 * mid-iteration); `duplicate:true` (MC-086) when the enemy was
 * already resolved — nothing is paid and no death is recorded, so
 * one death can never pay twice no matter how many nested paths
 * reach it.
 *
 * opts: { deathEffects: bool (default true), killText: string,
 *   payAfterDeath: bool (default false) }. A blast kill passes
 *   deathEffects:false: no chain reactions, no splitter children from
 *   blast kills (deliberate, pre-existing design — the pipeline
 *   unifies rewards, it does not change death-effect semantics).
 *   killText is the log prefix before "(+N gold)"; the default is the
 *   primary path's "You slew the X!". payAfterDeath is true only for
 *   blast kills: a blast that kills the hero AND a boss still records
 *   the boss kill (Phase 4 WS-6 R-1 frozen behavior — the boss did
 *   die, the run just does not descend). Bump / pierce / bomb kills
 *   stop payment when the run has ended (the floor is gone, or the
 *   hero is dead and must not be healed back up).
 *
 * The splice + kills++ always happen, even when the run has ended:
 * the enemy is dead regardless of what else the death caused. */
function resolveKill(e, dropX, dropY, opts){
  opts = opts || {};
  var runDeathEffects = opts.deathEffects !== false;
  var payAfterDeath = opts.payAfterDeath === true;
  var killText = opts.killText || ("You slew the " + e.name + "!");
  var floorAtStart = floorNum;
  // MC-086: EXACTLY-ONCE death resolution. The live `enemies` array
  // IS the set of unresolved enemies: an enemy that is no longer in
  // it has already been resolved (its rewards were paid by the
  // earlier resolution) or was never live. That happens in nested
  // scenarios — a pierce kill detonates a Volatile Wisp adjacent to
  // the original target, the blast kills the target (resolution #1,
  // inside onEnemyDeath), and playerAttack then reaches its own
  // `e.hp <= 0` check and would resolve the same corpse AGAIN
  // (resolution #2: +1 kill, double gold, a second potion roll, a
  // second Acolyte heal, a second elite/boss stat). The same
  // double-resolution hit a target the direct hit had already
  // killed, when the pierce blast re-damaged the corpse. Returning
  // the duplicate marker pays nothing and tells the caller no death
  // was resolved here (bossKilled:false, so no descend is ever
  // triggered by a duplicate). Every live kill path passes an array
  // member — bump/pierce (playerAttack), blast (onEnemyDeath's
  // backward loop), bomb (damageEnemy guards membership first) — so
  // no legitimate resolution is affected.
  var idx = enemies.indexOf(e);
  if(idx === -1) return {ended:false, bossKilled:false, duplicate:true};
  enemies.splice(idx, 1);
  kills++;
  // WS-3 splitter / exploder death effects (src/combat/enemies.js).
  // Called AFTER the splice so the dead enemy's tile is free for
  // splitter children.
  if(runDeathEffects && typeof onEnemyDeath === "function") onEnemyDeath(e, dropX, dropY);
  // Phase 4 coordinator (WS-6 §4 follow-on): a blast boss-kill may
  // have descended / won inside onEnemyDeath — the floor (and the
  // original coordinates) are gone, so nothing further is paid or
  // descended here. (Mirrors the old post-onEnemyDeath guard in
  // playerAttack.) Blast kills are the exception (payAfterDeath):
  // their rewards are recorded even when the same blast killed the
  // hero — the boss/elite did die — but the caller still must not
  // descend on a dead run (see the blastBoss guard in enemies.js).
  if(floorNum !== floorAtStart || (gameState !== "playing" && !payAfterDeath)) return {ended:true, bossKilled:false};
  // WS-2: Acolyte heals 4 HP on EVERY kill (class contract) — the
  // pierce / bomb / blast paths previously skipped it.
  var heal = (typeof classHealOnKill === "function") ? classHealOnKill(player.classId) : 0;
  if(heal > 0 && gameState === "playing" && player.hp < player.maxhp){
    var healed = Math.min(player.maxhp - player.hp, heal);
    player.hp += healed;
    addFloat(player.x, player.y, "+"+healed, "#8be08b");
    logMsg("Your faith mends you for " + healed + " HP.");
  }
  // Kill loot: the primary path's single-round scaled formula is the
  // reference (damageEnemy's double round could differ by 1 gold).
  var loot = rnd(2,9);
  if(typeof goldMult === "function") loot = loot * goldMult();
  if(typeof getGoldMult === "function") loot = loot * getGoldMult();
  loot = Math.round(loot);
  gold += loot;
  // Phase 6 WS-2: coin on every gold gain + kill cue on every kill.
  if(typeof sfx !== "undefined" && typeof sfx.coin === "function") sfx.coin();
  if(typeof bumpStat === "function") bumpStat("goldEarned", loot);
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("kill");
  if(typeof sfx !== "undefined" && typeof sfx.kill === "function") sfx.kill();
  logMsg(killText + " (+" + loot + " gold)");
  // WS-5: elites drop a relic + bonus gold (onEliteKilled, features.js).
  if(e.elite){
    if(typeof onEliteKilled === "function") onEliteKilled(e);
    if(typeof bumpStat === "function") bumpStat("eliteKills", 1);
    if(typeof fireAchievementEvent === "function") fireAchievementEvent("eliteKill");
  }
  var dropChance = KILL_POTION_DROP_CHANCE * ((typeof potionDropMult === "function") ? potionDropMult() : 1);
  if(!e.boss && RNG.next() < dropChance && !itemAt(dropX, dropY)){
    items.push({kind:"potion", x:dropX, y:dropY});
    logMsg("The " + e.name + " dropped a potion!");
  }
  if(e.boss){
    if(typeof bumpStat === "function") bumpStat("bossesSlain", 1);
    if(typeof fireAchievementEvent === "function") fireAchievementEvent("bossKill");
    return {ended:false, bossKilled:true};
  }
  return {ended:false, bossKilled:false};
}

function playerAttack(e, dmgOverride){
  // Phase 3 MERGED playerAttack (WS-1 difficulty gold + WS-2 class
  // crit/heal/ranged + WS-3 armor/death-effects + WS-4 relic helpers +
  // WS-5 elite hook + WS-6 achievement hooks). Damage path, in order:
  // base (weapon + class + relic via getPlayerAtk, or the Ranger's
  // dmgOverride) -> crit x2 -> armor soak (min 1). The crit roll is
  // skipped when the total crit chance is 0, so non-crit runs consume
  // the seeded RNG stream exactly as before (WS-2).
  var floorAtStart = floorNum;
  var critChance = getCritChance();
  var isCrit = critChance > 0 && RNG.next() < critChance;
  var dmg = (typeof dmgOverride === "number")
    ? dmgOverride
    : getPlayerAtk() + rnd(0,2);
  if(isCrit) dmg *= 2;
  // WS-3 shielder (Aegis Wight): flat armor soaks damage, minimum 1.
  dmg = Math.max(1, dmg - (e.armor || 0));
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg + (isCrit ? "!" : ""), "#ffd166");
  // Phase 4 WS-1: total damage dealt (matches the float shown). Counts
  // the post-armor, post-crit damage actually applied, including
  // overkill — the same number the player sees.
  if(typeof bumpStat === "function") bumpStat("damageDealt", dmg);
  sfx.hit();
  // Phase 6 WS-2: sword on every player attack. playerAttack is the
  // single funnel for bump, reach and ranged attacks (all three call
  // it), so this one site covers them all and tryMove carries no
  // second sword call — no double-play.
  if(typeof sfx !== "undefined" && typeof sfx.sword === "function") sfx.sword();
  // WS-4 lifesteal: heal a fraction of the damage dealt, capped at max HP.
  var ls = getLifesteal();
  if(ls > 0 && player.hp < player.maxhp){
    var healed = Math.min(player.maxhp - player.hp, Math.max(1, Math.floor(dmg * ls)));
    player.hp += healed;
    addFloat(player.x, player.y, "+"+healed, "#8be08b");
  }
  // WS-4 pierce: a second enemy adjacent to the target takes half damage.
  // MC9-COMBAT2 (M2-25): a pierce-killed boss must NOT descend mid-swing.
  // The old code called onBossKilled() inside this block, so the floor
  // regenerated before the main target's own death was resolved — the
  // main target's kill (splice + kills++ + loot + potion roll + Acolyte
  // heal) was silently LOST, violating resolveKill's invariant that a
  // death is always counted. The descend is therefore DEFERRED until
  // the main target has been resolved below (mirroring the blastBoss
  // deferral in onEnemyDeath, enemies.js); a dead run still never
  // descends. A pierce victim's wisp-blast may still descend inside
  // onEnemyDeath (that path resolves the main target itself, since the
  // blast covers it) — this deferral covers only the direct
  // pierce-victim boss kill.
  var pierceBossKilled = false;
  if(WEAPONS[player.weaponIdx].special === "pierce"){
    for(var pi=0; pi<enemies.length; pi++){
      var pe = enemies[pi];
      if(pe !== e && dist(pe.x, pe.y, e.x, e.y) === 1){
        var pdmg = Math.max(1, Math.floor(dmg/2));
        pe.hp -= pdmg; pe.flash = 1;
        // Phase 4 WS-1: pierce damage is damage dealt too.
        if(typeof bumpStat === "function") bumpStat("damageDealt", pdmg);
        addFloat(pe.x, pe.y, "-"+pdmg, "#ffd166");
        logMsg("Your blow pierces through to the " + pe.name + " for " + pdmg + ".");
        if(pe.hp <= 0){
          // MC-069: a pierce kill pays the full kill sequence through
          // the one pipeline — it previously paid gold only (no potion
          // roll, no Acolyte heal, no eliteKills stat, no kill cue).
          // A pierce boss kill is RECORDED here but its descend is
          // deferred (see above) so the main target is resolved first.
          var pk = resolveKill(pe, pe.x, pe.y, {});
          if(pk.bossKilled) pierceBossKilled = true;
        }
        break;
      }
    }
  }
  // A pierce victim's wisp-blast may have descended / won the run
  // inside onEnemyDeath (blast-killed boss): the floor (and the
  // original target) is gone — nothing left to process here. (The
  // same guard covers a pierce explosion killing the hero.) A direct
  // pierce-victim boss kill no longer descends here — its descend is
  // deferred to the main-target resolution below (M2-25).
  if(floorNum !== floorAtStart || gameState !== "playing") return;
  if(e.hp <= 0){
    // MC-069: the whole kill sequence lives in resolveKill (one
    // pipeline for every kill path); the boss descent stays here so
    // the call order matches the old code (rewards, then descend).
    // MC9-COMBAT2 (M2-25): a pierce-killed boss's deferred descend
    // runs here, AFTER the main target is resolved — never before.
    var kr = resolveKill(e, e.x, e.y, {});
    if(kr.ended) return;
    if(kr.bossKilled) onBossKilled();
    else if(pierceBossKilled && gameState === "playing") onBossKilled();
  } else {
    logMsg((isCrit ? "Critical hit! " : "") + "You hit the " + e.name + " for " + dmg + ". (" + e.hp + "/" + e.maxhp + " HP left)");
    // MC9-COMBAT2 (M2-25): the main target survived, but a pierce
    // victim may have been a boss — its deferred descend still runs.
    if(pierceBossKilled && gameState === "playing") onBossKilled();
  }
}

// Phase 3 WS-2: Ranger 2-tile shot. Called from tryAttack
// (turn-engine.js, the explicit attack input) when the attacked
// direction holds no adjacent enemy: if an enemy stands exactly 2
// tiles away in the attacked direction with a floor tile between,
// shoot it for base damage -1 (min 1) instead of stepping. Returns
// true when a shot was fired (the turn is spent, exactly like a bump
// attack). MC-078: it used to be called from tryMove, so a MOVE input
// fired the shot instead of stepping — the shot now needs the
// explicit attack input.
function tryRangedAttack(dx, dy){
  if(classAttackRange(player.classId) < 2) return false;
  var mx = player.x + dx, my = player.y + dy;
  if(!isFloor(mx, my) || enemyAt(mx, my)) return false; // blocked, or an adjacent foe: normal bump
  var tx = player.x + dx*2, ty = player.y + dy*2;
  var e = enemyAt(tx, ty);
  if(!e) return false;
  var dmg = Math.max(1, getPlayerAtk() + rnd(0,2) - classRangedPenalty(player.classId));
  playerAttack(e, dmg);
  return true;
}

// MC9 Wave D (W-F6DOSE-EXEC): F6-F9 incoming-damage dose — ONE parameter,
// ONE call site. A 10% cut to incoming damage on floors 6-9 only
// (MC9_F6DOSE_DESIGN.md §2.2; dose re-derived and FROZEN at 10% on the
// MC-121 corrected baseline in MC9_F6DOSE_EXEC_EVIDENCE.md §1). Every
// enemy damage branch funnels through enemyDamagePlayer, so the dose is
// applied here and nowhere else: no density change, no enemy-stat
// change, no boss change, no other balance change. Traps are NOT scaled
// (separate path — triggerTrap in features.js — environmental damage).
//   Why a residue, not per-hit rounding: plain Math.round(dmg*0.9)
//   cannot deliver a 10% aggregate cut on small hits — a 4-5 damage hit
//   rounds back to itself, so it realizes only ~5% on Delver and ~9% on
//   Wanderer (count-weighted on the corrected baseline; evidence §2.1).
//   The cut is therefore applied with a deterministic residue carried
//   across landed hits WITHIN one floor (reset on ANY floor change), so
//   the aggregate cut over a floor is exactly 10% (±1 HP residue) on
//   every difficulty. No RNG is consumed, so paired F1-F5 cells stay
//   identical; a dodged hit never reaches the residue. The residue is
//   kept in INTEGER percent-points (dmg * CUT_PERCENT per hit, cut =
//   floor(acc / 100)) — never in floats, because (1 - 0.9) is
//   0.09999999999999998 in binary and a float residue under-delivers by
//   1 HP per 10-hit run (caught by tests/harness/mc9-f6dose.cjs D3/D7
//   on the first implementation). A hit is never reduced below 1, and
//   the residue accounts only the cut actually applied. Revert: delete
//   the mc9F6DoseApply call below (or set MC9_F6DOSE_CUT_PERCENT to 0).
var MC9_F6DOSE_CUT_PERCENT = 10; // dose = 10% of incoming damage, F6-F9 only
var MC9_F6DOSE_FLOOR_MIN = 6;
var MC9_F6DOSE_FLOOR_MAX = 9;
var _mc9F6DoseAcc = 0; // integer percent-points of cut owed (0-99 + carry)
var _mc9F6DoseFloor = -1;
function mc9F6DoseApply(dmg){
  if(typeof floorNum !== "number") return dmg;
  if(_mc9F6DoseFloor !== floorNum){ _mc9F6DoseFloor = floorNum; _mc9F6DoseAcc = 0; }
  if(floorNum < MC9_F6DOSE_FLOOR_MIN || floorNum > MC9_F6DOSE_FLOOR_MAX) return dmg;
  if(!(dmg > 0)) return dmg;
  _mc9F6DoseAcc += dmg * MC9_F6DOSE_CUT_PERCENT;
  var cut = Math.floor(_mc9F6DoseAcc / 100);
  if(cut > dmg - 1) cut = dmg - 1; // never reduce a hit below 1
  _mc9F6DoseAcc -= cut * 100;
  return dmg - cut;
}

// MC9 §7.3 Arm A (W-ARMA): F16-F19 incoming-damage dose — ONE parameter,
// ONE call site. A 28% cut to incoming damage on floors 16-19 only
// (MC9_F6DOSE_DESIGN.md §3 arm A; dose sized in MC9_ARMA_EVIDENCE.md §2
// from the re-pinned Wave 8 tip: F16 damage/turn 6.05 -> target ~4.36,
// the design R2 target of -26-29%). Enemy identity is preserved
// exactly: types, counts, unlocks, composition unchanged — only the
// damage numbers passing through enemyDamagePlayer are cut. Same
// integer-residue aggregate form as the F6 dose (see above): the cut
// is deterministic, consumes no RNG, resets on floor change, never
// reduces a hit below 1, and accounts only the cut actually applied.
// Traps are NOT scaled (separate path — triggerTrap in features.js).
// The F6 dose and this dose never overlap (floors 6-9 vs 16-19), so no
// hit is ever double-cut (tests/harness/mc9-arma.cjs A10). Revert:
// delete the mc9ArmaApply call below (or set MC9_ARMA_CUT_PERCENT to 0).
var MC9_ARMA_CUT_PERCENT = 28; // dose = 28% of incoming damage, F16-F19 only
var MC9_ARMA_FLOOR_MIN = 16;
var MC9_ARMA_FLOOR_MAX = 19;
var _mc9ArmaAcc = 0; // integer percent-points of cut owed (0-99 + carry)
var _mc9ArmaFloor = -1;
function mc9ArmaApply(dmg){
  if(typeof floorNum !== "number") return dmg;
  if(_mc9ArmaFloor !== floorNum){ _mc9ArmaFloor = floorNum; _mc9ArmaAcc = 0; }
  if(floorNum < MC9_ARMA_FLOOR_MIN || floorNum > MC9_ARMA_FLOOR_MAX) return dmg;
  if(!(dmg > 0)) return dmg;
  _mc9ArmaAcc += dmg * MC9_ARMA_CUT_PERCENT;
  var cut = Math.floor(_mc9ArmaAcc / 100);
  if(cut > dmg - 1) cut = dmg - 1; // never reduce a hit below 1
  _mc9ArmaAcc -= cut * 100;
  return dmg - cut;
}

// MC9 §7.5 F21MECH (W-F21MECH): F21-F24 incoming-damage dose — ONE
// parameter, ONE call site. A 28% cut to incoming damage on floors
// 21-24 only (re-pin grounding in MC9_F21MECH_EVIDENCE.md §1, Arm B tip
// c3a12b6, seeds 13-24, bot v1.2): F21 is a step change, not a diluted
// F19 — Delver dmg/turn 3.72 -> 8.92, damage-to-clear 5.5 -> 11.3 per
// combat turn, enemy count 38 -> 42, atkSum 309 -> 391, biome fungal ->
// bone (aura 0.00 on F21-24); Wanderer F21 22.11 dmg/turn with mean
// 2.75 adjacent attackers and 0.19 kills/combat-turn. Dose-response
// (lethal turns, cap-adjusted dealt, both bounds agree): Delver F21-24
// flips plateau 7/13 at 15-30%; Wanderer F21 (pessimistic bound) flips
// 4/7 at 15%, 5/7 at 25-28%, 6/7 at 40% — 28% sits on the Delver
// plateau and near the top of the Wanderer curve. True potion heal is
// 16 + relic potionBonus + milestone potionBonus (mean ~28-30 HP at
// F21): Wanderer F21 mean healing margin +5.89 (thinnest in the band)
// -> +12.08 at 28%. 28% is the already-proven Arm A dose value — one
// dose for the whole deep game, no new value invented. Enemy identity
// is preserved exactly: types, counts, unlocks, composition unchanged
// — only the damage numbers passing through enemyDamagePlayer are cut.
// Same integer-residue aggregate form as the Arm A dose (see above):
// the cut is deterministic, consumes no RNG, resets on floor change,
// never reduces a hit below 1, and accounts only the cut actually
// applied. Traps are NOT scaled (separate path — triggerTrap in
// features.js). The Arm A dose and this dose never overlap (floors
// 16-19 vs 21-24), so no hit is ever double-cut
// (tests/harness/mc9-f21mech.cjs F10). Boss floors F20/F25 are outside
// the band by scope, so boss identity is untouched by construction.
// The Arm B cap still applies to the strikes that DO land
// (tests/harness/mc9-f21mech.cjs F12). Revert: delete the
// mc9F21Apply call below (or set MC9_F21MECH_CUT_PERCENT to 0).
var MC9_F21MECH_CUT_PERCENT = 28; // dose = 28% of incoming damage, F21-F24 only
var MC9_F21MECH_FLOOR_MIN = 21;
var MC9_F21MECH_FLOOR_MAX = 24;
var _mc9F21Acc = 0; // integer percent-points of cut owed (0-99 + carry)
var _mc9F21Floor = -1;
function mc9F21Apply(dmg){
  if(typeof floorNum !== "number") return dmg;
  if(_mc9F21Floor !== floorNum){ _mc9F21Floor = floorNum; _mc9F21Acc = 0; }
  if(floorNum < MC9_F21MECH_FLOOR_MIN || floorNum > MC9_F21MECH_FLOOR_MAX) return dmg;
  if(!(dmg > 0)) return dmg;
  _mc9F21Acc += dmg * MC9_F21MECH_CUT_PERCENT;
  var cut = Math.floor(_mc9F21Acc / 100);
  if(cut > dmg - 1) cut = dmg - 1; // never reduce a hit below 1
  _mc9F21Acc -= cut * 100;
  return dmg - cut;
}

// MC-129 + MC-130 (Wave 10 stabilization, W-STAB-A) — ONE authoritative
// run-state contract for the three dose residues above. The residues
// are gameplay-affecting run state, but serializeRun() never wrote
// them and restoreRun() never read them, so a suspend/restart/resume
// restarted every residue at zero mid-floor (the resumed run then
// dealt DIFFERENT damage from the uninterrupted run with the same
// seed and the same actions — tests/harness/mc9-mc129-130.cjs P3
// diverges on the very first post-resume step pre-fix), and a new
// run after death/victory/abandonment inherited the previous run's
// residues AND floor markers (the lazy floor-change reset keys on
// floorNum CHANGE as seen by the next hit, so a run that re-enters
// the stale floor without a landed hit on any other floor first —
// every swing dodged — inherits the residue outright).
//   The contract is: explicit initialization (mc9DoseReset), ONE
//   serialization shape (mc9DoseSerialize), ONE validator
//   (mc9DoseValidate), ONE restore (mc9DoseRestore). The shape rides
//   in the EXISTING save path only (save.dose in serialization.js) —
//   no new persistence backend (MC-051 Option B stays BLOCKED).
//   Shape: { f6Acc, f6Floor, armaAcc, armaFloor, f21Acc, f21Floor }.
//   Invariants (all three doses, enforced by mc9DoseValidate):
//     - every acc is an integer in [0, MC9_DOSE_ACC_MAX];
//     - every floor marker is an integer in [-1, 25] (-1 = never applied);
//     - acc > 0 implies its floor marker is inside that dose's band:
//       the dose only accumulates inside its band, and the
//       floor-change reset zeroes the acc on any other floor, so a
//       positive acc with an out-of-band (or -1) marker is corrupt,
//       not gameplay. (acc == 0 with any marker is legitimate.)
//   The bound is generous on purpose: a live residue sits in the low
//   hundreds at most (per-hit add is dmg * percent; the cut removes
//   100 per whole point, so the residue equilibrates), and only a
//   pathological run of clamped 1-damage hits — which add without
//   ever cutting — could push it higher; 999999 is far above any
//   real run and far below any overflow.
//   Legacy migration: a save with NO dose block (v1, or a v2 save
//   written before this fix) restores to ZEROS — the same state a
//   fresh process starts in — never to whatever residues happen to
//   be live in the restoring process (restoreRun calls mc9DoseReset
//   for a dose-less save). New-run reset is mc9DoseReset() from
//   resetRun(), the single new-run seam (startGame, startDailyRun,
//   every harness entry). The apply functions above are UNTOUCHED:
//   an uninterrupted run never calls any of this, so frozen balance
//   evidence is bit-identical (see MC9_MC129_130_EVIDENCE.md §5).
var MC9_DOSE_ACC_MAX = 999999;
function mc9DoseSerialize(){
  return { f6Acc:_mc9F6DoseAcc, f6Floor:_mc9F6DoseFloor,
    armaAcc:_mc9ArmaAcc, armaFloor:_mc9ArmaFloor,
    f21Acc:_mc9F21Acc, f21Floor:_mc9F21Floor };
}
function mc9DoseValidate(d){
  if(!d || typeof d !== "object" || Array.isArray(d)) return "dose block is not an object";
  var bands = [
    ["f6Acc", "f6Floor", MC9_F6DOSE_FLOOR_MIN, MC9_F6DOSE_FLOOR_MAX],
    ["armaAcc", "armaFloor", MC9_ARMA_FLOOR_MIN, MC9_ARMA_FLOOR_MAX],
    ["f21Acc", "f21Floor", MC9_F21MECH_FLOOR_MIN, MC9_F21MECH_FLOOR_MAX]
  ];
  for(var i = 0; i < bands.length; i++){
    var acc = d[bands[i][0]], fl = d[bands[i][1]];
    if(typeof acc !== "number" || !isFinite(acc) || Math.floor(acc) !== acc
       || acc < 0 || acc > MC9_DOSE_ACC_MAX)
      return "invalid dose " + bands[i][0] + ": " + acc;
    if(typeof fl !== "number" || !isFinite(fl) || Math.floor(fl) !== fl
       || fl < -1 || fl > 25)
      return "invalid dose " + bands[i][1] + ": " + fl;
    if(acc > 0 && (fl < bands[i][2] || fl > bands[i][3]))
      return "dose " + bands[i][0] + " is " + acc + " but its floor marker "
        + fl + " is outside the " + bands[i][2] + "-" + bands[i][3] + " band";
  }
  return null;
}
function mc9DoseRestore(d){
  var err = null;
  try{ err = mc9DoseValidate(d); }catch(e){ err = "dose validation failed: " + e.message; }
  if(err) return false;
  _mc9F6DoseAcc = d.f6Acc; _mc9F6DoseFloor = d.f6Floor;
  _mc9ArmaAcc = d.armaAcc; _mc9ArmaFloor = d.armaFloor;
  _mc9F21Acc = d.f21Acc; _mc9F21Floor = d.f21Floor;
  return true;
}
function mc9DoseReset(){
  _mc9F6DoseAcc = 0; _mc9F6DoseFloor = -1;
  _mc9ArmaAcc = 0; _mc9ArmaFloor = -1;
  _mc9F21Acc = 0; _mc9F21Floor = -1;
}


// MC9_ARMB_MAX_ADJ_STRIKES adjacent ordinary melee attackers may land a
// blow in one enemy phase on floors MC9_ARMB_FLOOR_MIN and up (16+).
// Re-pin grounding (MC9_ARMB_EVIDENCE.md §1, Arm A tip 11e0ee1, seeds
// 13-24, bot v1.2): lethal-phase predicted damage by adjacent count
// (all F16-19 combat phases, Delver deep runs, n=4,976, attempted
// scale) is adj 0 -> 1.89, adj 1 -> 2.99, adj 2 -> 10.51, adj 3 ->
// 16.79, adj 4 -> 31.45 — the 3rd/4th adjacent attacker is the lethal
// excess over the ~18-20 HP drink headroom, and only 7.8% of phases
// have >=3 adjacent, so capping at 2 removes exactly the lethal tail.
// Mean damage/phase under the cap is -12.0% on F16-19 (aM basis) — a
// surgical tail cut, NOT another damage dose (the rejected alternate,
// attack-every-other-turn, would cut -46.5%). Scope is floors 16+
// (not 16-19 only): the F21-24 second wall is the same burst shape
// with MORE adjacent attackers (lethal adjN 3.33 vs 2.13), so the cap
// addresses the burst mechanism wherever it binds instead of
// re-displacing the wall one band deeper. F1-F15 are bit-identical.
// The two strikers are the two ADJACENT ordinary enemies with the
// highest attack (ties keep list order — equal atk means equal damage,
// so the total is order-independent). Bosses are exempt (they always
// strike; the cap never consumes a boss's blow). Ranged attacks and
// auras are NOT melee strikes and are untouched. The Arm A dose still
// applies to the strikes that DO land (tests/harness/mc9-armb.cjs B4).
// No RNG is consumed: the snapshot is a pure function of phase-start
// positions/attacks, and the gate sits AFTER the dodge roll in
// enemyDamagePlayer so a suppressed strike still consumes its dodge
// roll exactly as the baseline would (B8). No enemy state is mutated.
// Revert: delete the mc9ArmbBeginPhase call in enemyTurn and the gate
// in enemyDamagePlayer (or set MC9_ARMB_MAX_ADJ_STRIKES to a large
// number — the cap then never binds).
// MC9 §7 Alternate 1 (W-ALT1): difficulty-scoped loosening of the Arm B
// cap. On Delver ONLY, floors F16-F24, the cap is 3 adjacent ordinary
// melee strikers per enemy phase (from 2); Wanderer and Nightmare stay
// at 2 on all floors, and F25 stays at 2 on ALL difficulties (so the
// Sovereign-mite interaction from INT-09-01 and the F25 result are
// untouched). Boss exemption, ranged/aura exemption, and both doses
// (F6 10%, F16-19 28%, F21-24 28%) are unchanged. The cap is read
// through mc9ArmbMaxStrikes(), which consults effectiveDifficultyId()
// — the run's difficulty while a run is in progress (runDifficulty),
// the selection otherwise — so the harness and the sweep both scope by
// the run difficulty, never by the start-screen selection. Deterministic,
// no RNG, no global retune. Revert: delete the Alt1 constants/helper
// (the cap then reads MC9_ARMB_MAX_ADJ_STRIKES = 2 everywhere, as Arm B).
var MC9_ARMB_MAX_ADJ_STRIKES = 2; // simultaneous adjacent melee blows per enemy phase, F16+
var MC9_ALT1_MAX_ADJ_STRIKES_DELVER = 3; // Alt1: Delver cap on F16-24 only
var MC9_ALT1_FLOOR_MAX = 24; // Alt1 scope ends at F24; F25 stays max-2 on all difficulties
var MC9_ARMB_FLOOR_MIN = 16;
// The cap in force this phase: 3 on Delver F16-24, 2 everywhere else
// the cap applies (Wanderer/Nightmare all floors; F25 all difficulties;
// F20 is inside F16-24, so Delver F20 ordinary adds also cap at 3).
function mc9ArmbMaxStrikes(){
  if(typeof floorNum !== "number" || floorNum < MC9_ARMB_FLOOR_MIN || floorNum > MC9_ALT1_FLOOR_MAX) return MC9_ARMB_MAX_ADJ_STRIKES;
  var d = null;
  if(typeof effectiveDifficultyId === "function"){ try{ d = effectiveDifficultyId(); }catch(e){ d = null; } }
  if(d === null && typeof runDifficulty === "string") d = runDifficulty;
  if(d === null && typeof difficultyId === "string") d = difficultyId;
  return d === "delver" ? MC9_ALT1_MAX_ADJ_STRIKES_DELVER : MC9_ARMB_MAX_ADJ_STRIKES;
}
var _mc9ArmbAllowed = []; // enemy refs allowed to land a melee blow this phase
var _mc9ArmbInPhase = false; // true only between mc9ArmbBeginPhase and enemyTurn end
// Snapshot, at phase start, the adjacent ordinary melee attackers that may
// strike this phase: the mc9ArmbMaxStrikes() highest-atk enemies at
// Manhattan distance exactly 1 from the hero. Phase-start positions are
// what the branches use (d is computed per enemy before its branch runs,
// and only that enemy's own step moves it), so the snapshot is exact.
// Smoked enemies are excluded (they do not act this phase — same rule as
// the loop below); bosses are excluded (exempt, they always strike).
function mc9ArmbBeginPhase(){
  _mc9ArmbAllowed = [];
  _mc9ArmbInPhase = true;
  if(typeof floorNum !== "number" || floorNum < MC9_ARMB_FLOOR_MIN) return;
  if(typeof enemies === "undefined" || !enemies) return;
  if(typeof player === "undefined" || !player) return;
  if(typeof dist !== "function") return;
  var cands = [];
  for(var i = 0; i < enemies.length; i++){
    var e = enemies[i];
    if(!e || e.boss) continue;
    if(e.smokeUntil !== undefined && typeof turnCount === "number" && turnCount <= e.smokeUntil) continue;
    if(dist(e.x, e.y, player.x, player.y) !== 1) continue;
    cands.push(e);
  }
  cands.sort(function(a, b){ return b.atk - a.atk; });
  _mc9ArmbAllowed = cands.slice(0, mc9ArmbMaxStrikes());
}
// True when this attempted strike must be crowded out: an adjacent melee
// blow (damage passed is the enemy's own melee damage — ogre slam:
// atk+2) by an ordinary enemy that is NOT among this phase's allowed
// strikers, during an enemy phase on F16+. Everything else passes:
// ranged shots land at d>=2 (excluded by the distance check); auras pass
// a fixed 2, which never equals an ordinary enemy's atk on F16+ (min
// melee atk there is 6: mite 1+floor(16/3)); boss bites/specials are
// exempt; death blasts run outside enemy phases (flag false).
function mc9ArmbStrikeSuppressed(e, dmg){
  if(!_mc9ArmbInPhase) return false;
  if(typeof floorNum !== "number" || floorNum < MC9_ARMB_FLOOR_MIN) return false;
  if(typeof gameState !== "undefined" && gameState !== "playing") return false;
  if(!e || e.boss) return false;
  if(typeof dist !== "function" || typeof player === "undefined" || !player) return false;
  if(dist(e.x, e.y, player.x, player.y) !== 1) return false;
  if(!(dmg === e.atk || dmg === e.atk + 2)) return false;
  return _mc9ArmbAllowed.indexOf(e) === -1;
}

// Phase 4 WS-1: optional 4th arg sourceKind — "enemy" (default) or
// "blast" (exploder death blast, passed by onEnemyDeath). It decides
// the death cause the recap reports; it never changes the damage.
// MC-131: the optional 3rd arg `label` is a STRING (used verbatim —
// only for labels that state no damage number) or a FUNCTION of the
// damage actually applied, returning the label. A label that states a
// damage number MUST be a function: the number is only known after
// the doses below have scaled the hit, so a string built at the call
// site from the unscaled damage would lie (e.g. "shoots you for 10"
// for a hit the F16 dose cut to 8). The function receives the scaled
// damage and is called here, after scaling, so the log line, the
// float, the damageTaken stat and the death attribution all agree —
// and the log line is the screen-reader announcement (#log is
// aria-live=polite), so it must state the damage actually dealt.
// A throwing label falls back to the default line: a label must never
// lose a hit that was already applied (thorns / the lethal check run
// below this line).
function enemyDamagePlayer(e, dmg, label, sourceKind){
  // Phase 6 WS-2: enemyAttack on every attempted enemy strike. It
  // sits BEFORE the dodge roll on purpose: a dodged swing still
  // makes a sound (the swing happened, it missed); armor below only
  // plays when the hit actually lands. One call per strike attempt —
  // every enemy branch in enemyTurn funnels through here.
  if(typeof sfx !== "undefined" && typeof sfx.enemyAttack === "function") sfx.enemyAttack();
  // Phase 3 MERGED (WS-2 Rogue dodge + WS-4 relic dodge/thorns): one
  // dodge roll against the total chance (class + relic). The roll is
  // skipped when the total chance is 0, so other runs consume the
  // seeded RNG stream exactly as before.
  var dodgeChance = getDodgeChance();
  if(dodgeChance > 0 && RNG.next() < dodgeChance){
    addFloat(player.x, player.y, "DODGED", "#b088d8");
    logMsg("You dodge the " + e.name + "'s attack!");
    // Phase 4 WS-1: a dodged attack deals no damage and is not
    // damage taken — it is a counted dodge.
    if(typeof bumpStat === "function") bumpStat("dodges", 1);
    return;
  }
  // MC9 §7.3 Arm B (W-ARMB): simultaneous-attack-pressure cap. The gate
  // sits AFTER the dodge roll on purpose: a suppressed strike still
  // consumes its dodge roll exactly as the baseline would, so the RNG
  // stream is preserved (tests/harness/mc9-armb.cjs B8). A crowded-out
  // blow deals no damage, triggers no thorns, sets no lastDamageSource,
  // and logs one line instead of a hit line (log volume unchanged).
  if(mc9ArmbStrikeSuppressed(e, dmg)){
    logMsg("The " + e.name + " is crowded out and cannot land a blow!");
    return;
  }
  // MC9 Wave D (F6DOSE): the dose lands here, after the dodge roll (a
  // dodged hit deals no damage) and before damageTaken is counted, so
  // the stats and the float/log all show the scaled damage.
  dmg = mc9F6DoseApply(dmg);
  // MC9 §7.3 Arm A (W-ARMA): the F16-F19 dose lands at the same funnel,
  // immediately after the F6 dose (floors never overlap, so no hit is
  // ever double-cut — tests/harness/mc9-arma.cjs A10).
  dmg = mc9ArmaApply(dmg);
  // MC9 §7.5 F21MECH (W-F21MECH): the F21-F24 dose lands at the same
  // funnel, immediately after the Arm A dose (floors 16-19 vs 21-24
  // never overlap, so no hit is ever double-cut — tests/harness/
  // mc9-f21mech.cjs F10). Boss floors F20/F25 are outside the band.
  dmg = mc9F21Apply(dmg);
  // Phase 4 WS-1: record who hit the player last, and how much damage
  // the player has taken. Set BEFORE the lethal check so a killing
  // blow is attributed to its source.
  if(typeof runStats !== "undefined" && runStats){
    runStats.lastDamageSource = { kind:(typeof sourceKind === "string" ? sourceKind : "enemy"),
      name:(e && e.name) || "Unknown foe", type:(e && e.type) || "",
      boss:!!(e && e.boss) };
  }
  if(typeof bumpStat === "function") bumpStat("damageTaken", dmg);
  player.hp -= dmg; player.flash = 1;
  addFloat(player.x, player.y, "-"+dmg, "#ff6b4a");
  sfx.hurt();
  // Phase 6 WS-2: armor when the player takes a hit (lands here only —
  // a dodged attack returns above, before any damage is dealt).
  if(typeof sfx !== "undefined" && typeof sfx.armor === "function") sfx.armor();
  // MC-131: resolve the label AFTER the doses, from the damage
  // actually applied (see the header note above).
  var _hitLabel = null;
  if(typeof label === "function"){
    try{ _hitLabel = label(dmg); }catch(err){ _hitLabel = null; }
  } else if(typeof label === "string" && label){
    _hitLabel = label;
  }
  logMsg(_hitLabel || (e.name + " hits you for " + dmg + "."));
  // WS-4 thorns: retaliation can never land the killing blow (attacker
  // is left at 1 HP); the playerAttack kill path owns kill rewards.
  var th = getThorns();
  if(e && th > 0 && e.hp > 1){
    var thDmg = Math.min(th, e.hp - 1);
    e.hp -= thDmg; e.flash = 1;
    addFloat(e.x, e.y, "-"+thDmg, "#c77dff");
    logMsg("Thorns strike the " + e.name + " for " + thDmg + ".");
  }
  if(player.hp <= 0){ player.hp = 0; loseGame(); }
}

/* MC9 Addendum Group A (MC-065 residual): the escape-aware telegraph
 * guard. A telegraphed special is only ever announced when the hero
 * HAS an escape — an orthogonal step onto a steppable tile (freeTile:
 * floor + unoccupied, the same rule a hero move obeys) outside the
 * special's range. Measured on real floors (mc9-counterplay-live-probe):
 * when a dodging hero was struck, it was always because no escape
 * tile existed — the fight had left the boss room into a 1-wide
 * corridor (walls both sides) with an add behind the hero — never
 * because the fuse was too short in the open. Without this guard the
 * special is unavoidable in that position; with it, the boss makes
 * its normal melee attack on that cycle turn instead, and telegraphs
 * normally on a later cycle once the hero can step away. The guard
 * is evaluated only on cycle turns in range (short-circuit), so the
 * open-room behaviour — and every measured arena number — is
 * untouched. The HUD countdown counts cycle turns, as before: a
 * guarded cycle turn passes without a telegraph exactly like a cycle
 * turn the hero spent out of range. The same check also guards the
 * STRIKE (see both boss branches): the trigger guard runs
 * mid-enemyTurn, before the adds move, so an add can still close the
 * last escape tile after the announcement — in that case the special
 * resolves as a normal melee hit instead of landing on a hero with
 * nowhere to run. Together the two guards make the invariant airtight:
 * a special never lands on a hero who had no escape. */
function bossEscapeExists(e){
  var DIRS = [[1,0],[-1,0],[0,1],[0,-1]];
  var range = bossSpecialRange(e);
  for(var i=0;i<DIRS.length;i++){
    var nx = player.x + DIRS[i][0], ny = player.y + DIRS[i][1];
    if(freeTile(nx, ny) && dist(nx, ny, e.x, e.y) > range) return true;
  }
  return false;
}

/* MC-091: per-boss movement/behavior helpers for the WS-3 boss
 * branch below. Each reuses an existing, already-fair enemy mechanic
 * (charger advance, sporefiend aura, cultist summon, imp disengage)
 * and none of them touches the telegraphed special's geometry or
 * the escape-aware guards — the special still arms only when the
 * hero has an escape and still strikes only inside specialRange.
 *   bossStepToward(e): the Matriarch's relentless advance — two BFS
 *     steps a turn (charger pattern) instead of one.
 *   bossDisengage(e): the Duchess's tidal ebb — after landing a hit
 *     she steps to the free adjacent tile farthest from the hero
 *     (imp pattern, 8 directions; stays put if cornered). She deals
 *     no extra damage; the player chases.
 *   bossRaiseMite(e): the Sovereign's GRAVE CALL — raises one Slime
 *     Mite on a free tile adjacent to the boss (cultist pattern,
 *     capped at 24 enemies). The mite spawns adjacent to the BOSS,
 *     so it can never occupy one of the hero's escape tiles (those
 *     sit outside the special's range). */
function bossStepToward(e){
  stepToward(e);
  if(e && e.type === "matriarch") stepToward(e);
}
function bossDisengage(e){
  if(!e || e.type !== "duchess") return;
  if(gameState !== "playing") return;
  if(typeof freeTile !== "function" || typeof dist !== "function") return;
  var idirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  var best = null, bestD = 1;
  for(var ii=0;ii<idirs.length;ii++){
    var ix = e.x + idirs[ii][0], iy = e.y + idirs[ii][1];
    if(freeTile(ix, iy) && dist(ix, iy, player.x, player.y) > bestD){
      bestD = dist(ix, iy, player.x, player.y); best = [ix, iy];
    }
  }
  if(best){ e.x = best[0]; e.y = best[1]; }
}
function bossRaiseMite(e){
  if(!e || e.type !== "sovereign") return;
  if(gameState !== "playing") return;
  if(typeof makeEnemy !== "function" || typeof freeTile !== "function") return;
  if(enemies.length >= 24) return;
  var sdirs = [[1,0],[-1,0],[0,1],[0,-1]];
  for(var si=0;si<4;si++){
    var sx = e.x + sdirs[si][0], sy = e.y + sdirs[si][1];
    if(freeTile(sx, sy)){
      enemies.push(makeEnemy("mite", sx, sy));
      logMsg("The Crypt Sovereign calls a Slime Mite from the dark!");
      return;
    }
  }
}

function enemyTurn(){
  // MC-134: the enemy-phase lifecycle. enemyTurn() is a thin
  // wrapper now: the loop lives in _enemyTurnLoop() below, and
  // the try/finally here guarantees the phase flag is cleared on
  // EVERY exit — normal completion, player death, victory, an
  // early return from a nested terminal event, AND an exception
  // thrown anywhere in the phase (an uncaught throw used to skip
  // the trailing clear and leave the flag set into the next run).
  // The flag is read only by mc9ArmbStrikeSuppressed, which also
  // requires gameState === "playing", so clearing it here changes
  // no observable behaviour in any reachable path — it only makes
  // the documented invariant true: the flag is set only between
  // mc9ArmbBeginPhase and the end of enemyTurn.
  // W-PERF-BFS-2: one distance-field BFS from the player for this whole
  // turn (pathfinding.js). The player never moves mid-enemyTurn and the
  // floor never regenerates mid-turn, so the field stays valid for every
  // stepToward() call below; a missing/stale field falls back to the
  // per-enemy BFS inside stepToward().
  if(typeof beginEnemyTurnPathfinding === "function") beginEnemyTurnPathfinding();
  try{
    // MC9 §7.3 Arm B (W-ARMB): snapshot this phase's allowed melee strikers
    // (top-2 adjacent ordinary attackers by atk) before any enemy acts.
    if(typeof mc9ArmbBeginPhase === "function") mc9ArmbBeginPhase();
    _enemyTurnLoop();
  } finally {
    // MC9 §7.3 Arm B (W-ARMB): the phase is over — the strike
    // budget does not carry into the next phase (or onto the
    // player's turn, where death blasts call enemyDamagePlayer
    // outside any enemy phase).
    _mc9ArmbInPhase = false;
  }
}

/* _enemyTurnLoop() — MC-134: the enemy-phase loop, extracted
 * verbatim from enemyTurn() so the wrapper above can guarantee
 * the phase flag is cleared on every exit. Every `return` in
 * here exits this function (the finally in enemyTurn still
 * runs); no return target, no branch and no damage number
 * changed in the move. */
function _enemyTurnLoop(){
  // iterate over a copy — enemies may die only on the player's turn, but be safe
  var list = enemies.slice();
  for(var i=0;i<list.length;i++){
    if(gameState !== "playing") return;
    var e = list[i];
    if(enemies.indexOf(e) === -1) continue;
    var d = dist(e.x, e.y, player.x, player.y);
    // WS-5: smoked enemies lose track of the hero for one turn. (Without
    // this, the d<=12 re-alert below would undo useSmoke() immediately.)
    if(e.smokeUntil !== undefined && turnCount <= e.smokeUntil){ e.alerted = false; continue; }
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
      // A telegraphed shatter / special fizzles if the hero slips far away before it lands.
      if(e.boss && e.telegraph){
        e.telegraph = false;
        if(e.specialName) logMsg(e.name + "'s " + e.specialName + " fizzles as you slip away into the dark.");
        else logMsg("The Bone King's BONE SHATTER fizzles as you slip away into the dark.");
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
        enemyDamagePlayer(e, spit, function(d){ return e.name + " spits acid at you for " + d + "."; });
      }
      else { stepToward(e); }
    }
    // ---- WS-3: new enemy behaviors (one branch per behavior) ----
    else if(e.type === "archer"){
      // Ranged: shoots an arrow for ATK from range 2–4 with a clear line,
      // 2-turn cooldown (lastShot); adjacent it bites; otherwise it
      // closes in. Never idles.
      if(d === 1){ enemyDamagePlayer(e, e.atk); }
      else if(d <= 4 && hasLineOfSight(e) && turnCount - e.lastShot >= 2){
        e.lastShot = turnCount;
        enemyDamagePlayer(e, e.atk, function(d){ return e.name + " shoots you for " + d + "."; });
      }
      else { stepToward(e); }
    }
    else if(e.type === "charger"){
      // Charger: covers 2 tiles a turn (two BFS steps); bites on arrival
      // next turn like any chaser. The second step is a no-op once adjacent.
      if(d === 1){ enemyDamagePlayer(e, e.atk); }
      else { stepToward(e); stepToward(e); }
    }
    else if(e.type === "broodslime" || e.type === "mite" || e.type === "rat" || e.type === "wisp" || e.type === "aegis"){
      // Splitter / swarmer / exploder / shielder: their special is in
      // death (onEnemyDeath) or in damage taken (armor); in life they
      // chase and bite like a skeleton.
      if(d === 1){ enemyDamagePlayer(e, e.atk); }
      else { stepToward(e); }
    }
    else if(e.type === "acolyte"){
      // Healer: mends the most-injured ally within 3 for 4 HP (capped at
      // maxhp); if nobody needs mending it fights / closes in like a chaser.
      var patient = nearestInjuredAlly(e, 3);
      if(patient){
        var healed = Math.min(4, patient.maxhp - patient.hp);
        patient.hp += healed;
        addFloat(patient.x, patient.y, "+"+healed, "#8be08b");
        logMsg("The " + e.name + " mends the " + patient.name + " for " + healed + ".");
      }
      else if(d === 1){ enemyDamagePlayer(e, e.atk); }
      else { stepToward(e); }
    }
    else if(e.type === "molefiend"){
      // Burrower: on 25% of turns it tunnels through walls to a random
      // floor tile within 3 (up to 8 tries); otherwise it chases.
      // Never idles.
      var burrowed = false;
      if(RNG.next() < 0.25){
        for(var bt=0;bt<8;bt++){
          var bx = e.x + rnd(-3,3), by = e.y + rnd(-3,3);
          if(freeTile(bx, by)){ e.x = bx; e.y = by; burrowed = true; break; }
        }
        if(burrowed) logMsg("The Molefiend burrows through the dark!");
      }
      if(!burrowed){
        if(d === 1){ enemyDamagePlayer(e, e.atk); }
        else { stepToward(e); }
      }
    }
    else if(e.type === "wraith"){
      // Blinker: at range 3–7 it has a 50% chance to blink to a free tile
      // adjacent to the hero; otherwise it chases / bites like a chaser.
      var blinked = false;
      if(d >= 3 && d <= 7 && RNG.next() < 0.5){
        var bdirs = [[1,0],[-1,0],[0,1],[0,-1]];
        for(var wi=0;wi<4;wi++){
          var wx = player.x + bdirs[wi][0], wy = player.y + bdirs[wi][1];
          if(freeTile(wx, wy)){ e.x = wx; e.y = wy; blinked = true; break; }
        }
        if(blinked) logMsg("The Hollow Wraith blinks through the dark!");
      }
      if(!blinked){
        if(d === 1){ enemyDamagePlayer(e, e.atk); }
        else { stepToward(e); }
      }
    }
    else if(e.type === "ogre"){
      // Bruiser: rears up on odd turns (a logged warning, no damage),
      // then crashes down on even turns: +2 damage adjacent, or a
      // 2-tile charge to close in. Acts every turn, never stalls.
      if(turnCount % 2 === 1){
        logMsg("The Crypt Ogre rears up — get clear!");
      } else if(d === 1){
        enemyDamagePlayer(e, e.atk + 2, function(d){ return "The Crypt Ogre slams you for " + d + "!"; });
      } else {
        stepToward(e); stepToward(e);
      }
    }
    else if(e.type === "thief"){
      // Thief: a bite also lifts 3–8 gold from the hero's purse.
      if(d === 1){
        enemyDamagePlayer(e, e.atk);
        if(gameState === "playing" && gold > 0){
          var stolen = Math.min(gold, rnd(3, 8));
          gold -= stolen;
          logMsg("The Crypt Thief snatches " + stolen + " gold!");
        }
      }
      else { stepToward(e); }
    }
    else if(e.type === "cultist"){
      // Summoner: every 4th turn it calls a Slime Mite to a free adjacent
      // tile (while the dungeon holds fewer than 24 enemies); otherwise it
      // hurls a fireball (3 dmg, range 2–3, line of sight, 2-turn
      // cooldown) or bites / closes in. Never idles.
      if(d === 1){ enemyDamagePlayer(e, e.atk); }
      else if(turnCount % 4 === 0 && enemies.length < 24){
        var summoned = false;
        var sdirs = [[1,0],[-1,0],[0,1],[0,-1]];
        for(var si=0;si<4;si++){
          var sx = e.x + sdirs[si][0], sy = e.y + sdirs[si][1];
          if(freeTile(sx, sy)){ enemies.push(makeEnemy("mite", sx, sy)); summoned = true; break; }
        }
        if(summoned) logMsg("The Ember Cultist summons a Slime Mite!");
        else stepToward(e);
      }
      else if(d <= 3 && hasLineOfSight(e) && turnCount - e.lastSpit >= 2){
        e.lastSpit = turnCount;
        enemyDamagePlayer(e, 3, function(d){ return e.name + " hurls a fireball at you for " + d + "."; });
      }
      else { stepToward(e); }
    }
    else if(e.type === "sporefiend"){
      // Aura: at range 1–2 its spores bite for 2 before it acts; adjacent
      // it also lands its melee hit; otherwise it closes in.
      if(d <= 2){
        enemyDamagePlayer(e, 2, function(d){ return "The Sporefiend's spores choke you for " + d + "."; });
        if(gameState !== "playing") return;
      }
      if(d === 1){ enemyDamagePlayer(e, e.atk); }
      else { stepToward(e); }
    }
    else if(e.type === "guardian"){
      // Patroller: guards its ground — it chases while the hero is within
      // 8, but beyond that it wanders at random instead of beelining
      // across the dungeon. Acts every turn.
      if(d <= 8){
        if(d === 1){ enemyDamagePlayer(e, e.atk); }
        else { stepToward(e); }
      } else {
        var gdirs = [[1,0],[-1,0],[0,1],[0,-1]];
        var gdir = choice(gdirs);
        var gx = e.x + gdir[0], gy = e.y + gdir[1];
        if(freeTile(gx, gy)){ e.x = gx; e.y = gy; }
      }
    }
    else if(e.type === "imp"){
      // Skirmisher: bites, then darts away to the free adjacent tile
      // farthest from the hero (stays put if cornered).
      if(d === 1){
        enemyDamagePlayer(e, e.atk);
        if(gameState === "playing"){
          var idirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
          var best = null, bestD = 1;
          for(var ii=0;ii<idirs.length;ii++){
            var ix = e.x + idirs[ii][0], iy = e.y + idirs[ii][1];
            if(freeTile(ix, iy) && dist(ix, iy, player.x, player.y) > bestD){
              bestD = dist(ix, iy, player.x, player.y); best = [ix, iy];
            }
          }
          if(best){ e.x = best[0]; e.y = best[1]; }
        }
      }
      else { stepToward(e); }
    }
    else if(e.boss && e.specialCycle){
      // ---- WS-3 new-boss telegraphed special cycle (Duchess / Matriarch /
      // Spore Mother / Sovereign) ----
      // On a cycle turn (turnCount % specialCycle === 0) with the hero
      // inside specialRange, the boss TELEGRAPHS instead of acting: the
      // log warns and it deals NO damage that turn. On the FOLLOWING turn
      // the telegraphed special strikes for ATK + specialBonus, but only
      // if the hero is still inside specialRange; if the hero slipped out
      // of range, it fizzles and the boss closes in instead. On any other
      // turn the boss bites adjacent or closes in. Distinct from the Bone
      // King's BONE SHATTER (adjacent-only, fixed +4, 4-turn cycle).
      // MC-091: the four WS-3 bosses now ALSO differ in behavior, each
      // reusing an existing fair mechanic (helpers above): the Matriarch
      // advances twice a turn (relentless — she cannot be kited); the
      // Spore Mother chokes the hero for 2 at distance exactly 2 (area
      // denial — range 3+ is safe, adjacent damage unchanged); the
      // Sovereign raises one mite when GRAVE CALL arms (adds pressure
      // to the final fight, mites are weak and never occupy an escape
      // tile); the Duchess ebbs away after landing a hit (she deals no
      // extra damage — the player chases). The Bone King stays the
      // baseline (no extra behavior — the tutorial boss). None of
      // these touches the special's geometry or the escape-aware
      // guards, so every special stays dodgeable by the same one move.
      // MC9 Addendum Group A: the range checks below are bossSpecialHits
      // (bosses.js — the one shared damage geometry; the renderer draws
      // exactly the same set), and the telegraph only arms when the hero
      // has an escape (bossEscapeExists — MC-065 residual: a hemmed-in
      // hero in a corridor must never eat an unavoidable special).
      // MC-091: the Spore Mother's spore aura — at distance exactly 2
      // her spores choke the hero for 2 before she acts (sporefiend
      // pattern). Adjacent damage is unchanged (her 11 melee), and
      // range 3+ is safe: the counterplay is positioning, and the
      // damage is small, logged, and never a burst. A hero killed by
      // the aura stops the turn here, like the sporefiend branch.
      if(e.type === "sporemother" && d === 2){
        enemyDamagePlayer(e, 2, function(d){ return "The Spore Mother's spores choke you for " + d + "."; });
        if(gameState !== "playing") return;
      }
      if(e.telegraph){
        if(bossSpecialHits(e, player.x, player.y)){
          if(bossEscapeExists(e)){
            e.telegraph = false;
            e.lastSpecial = turnCount;
            enemyDamagePlayer(e, e.atk + e.specialBonus, function(d){ return e.name + " unleashes " + e.specialName + " for " + d + "!"; });
            bossDisengage(e); // MC-091: the Duchess ebbs away after a strike
          } else {
            // MC-065 strike-time guard: the hero's escape closed AFTER
            // the telegraph was announced (an add stepped onto the last
            // escape tile later in the same enemy turn — the trigger
            // guard above runs mid-enemyTurn, before the adds move).
            // A special the hero cannot escape is never fair, so the
            // boss strikes normally instead; the telegraph is spent.
            // Live-probe evidence: 1 such strike in 150 real-floor
            // attempts post-trigger-guard (Matriarch / Wanderer /
            // seed 10, turn 25) — this closes it.
            e.telegraph = false;
            logMsg(e.name + "'s " + e.specialName + " falters — you have nowhere left to run!");
            enemyDamagePlayer(e, e.atk);
            bossDisengage(e); // MC-091: the Duchess ebbs away after a strike
          }
        } else {
          e.telegraph = false;
          logMsg(e.name + "'s " + e.specialName + " fizzles — you slipped out of range!");
          bossStepToward(e); // MC-091: the Matriarch closes twice as fast
        }
      } else if(bossSpecialHits(e, player.x, player.y) && turnCount % e.specialCycle === 0 && bossEscapeExists(e)){
        e.telegraph = true;
        logMsg(e.name + " gathers power — " + e.specialName + " is coming! Get out of range!");
        bossRaiseMite(e); // MC-091: GRAVE CALL raises a mite as the Sovereign gathers power
      } else if(d === 1){
        enemyDamagePlayer(e, e.atk);
        bossDisengage(e); // MC-091: the Duchess ebbs away after a bite
      } else {
        bossStepToward(e); // MC-091: the Matriarch closes twice as fast
      }
    }
    else { // skeleton + Bone King chase
      if(bossSpecialHits(e, player.x, player.y)){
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
          // MC9 Addendum Group A: the adjacency gate above is
          // bossSpecialHits (the King carries no specialRange field, so
          // it defaults to 1 — identical to the old d === 1), and the
          // telegraph only arms when the hero has an escape
          // (bossEscapeExists — MC-065 residual, as in the WS-3 branch).
          if(e.telegraph){
            e.telegraph = false;
            if(bossEscapeExists(e)){
              enemyDamagePlayer(e, e.atk + 4, function(d){ return "The Bone King unleashes BONE SHATTER for " + d + "!"; });
            } else {
              // MC-065 strike-time guard (as in the WS-3 branch above):
              // the hero's escape closed after the telegraph was
              // announced; the shatter never fairly lands, so the king
              // strikes normally instead.
              logMsg("The Bone King's BONE SHATTER falters — you have nowhere left to run!");
              enemyDamagePlayer(e, e.atk);
            }
          } else if(turnCount % 4 === 0 && bossEscapeExists(e)){
            e.telegraph = true;
            logMsg("The Bone King raises his shattered blade — BONE SHATTER is coming! Step away!");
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
        logMsg("The Bone King's BONE SHATTER fizzles — you stepped out of reach!");
        stepToward(e);
      } else {
        stepToward(e);
      }
    }
  }
}
