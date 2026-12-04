/* src/progression/recap.js — Phase 4 WS-1
 * Death recap + competence feedback (failure motivation + competence).
 *
 * Pure helpers that build the end-screen recap from run state. This
 * module owns NO gameplay logic and touches NO RNG: it only reads
 * runStats + live globals and formats truthful strings. Every number
 * shown comes from a tracked counter (see the PHASE4-PATCHES-ws1.md
 * tracking hooks); nothing is estimated or invented.
 *
 * Globals defined: DEATH_CAUSES, trapDisplayName, causeFromSource,
 *   buildBuildSummary, buildDeathRecap, deathRecapText,
 *   buildCompetenceLine, personalBestsLine
 * Globals used (all typeof-guarded): runStats, floorNum, turnCount,
 *   player, WEAPONS, getClass, getRelic, getBiomeForFloor, loadMeta
 *
 * Load order (coordinator registers): after src/core/serialization.js
 * (runStats lives there), before src/presentation/interface.js (showEnd
 * calls buildDeathRecap / buildCompetenceLine / personalBestsLine).
 * Function declarations hoist across the shared script scope, so the
 * tracking hooks in combat.js / features.js / turn-engine.js may call
 * trapDisplayName at runtime regardless of relative position.
 */
"use strict";

/* ---- Death causes: label + one cause-tied tip each ----
 * Tips explain, never blame; each invites another run. Wording is
 * checked against the real mechanics:
 * - combat: generic advice only, no false claims.
 * - trap: traps are invisible until they fire (features.js).
 * - exploder: a Volatile Wisp's death blast deals exactly 4 damage to
 *   anything adjacent (enemies.js onEnemyDeath).
 * - boss: bosses telegraph their big attacks (combat.js enemyTurn).
 * - shrine: shrine bargains are optional; walking away costs nothing
 *   (Phase 4 design §5). The shrine damage hook itself is WS-3's
 *   patch (see PHASE4-PATCHES-ws1.md §6 notes); this table only
 *   formats the cause once WS-3 records it in lastDamageSource. */
var DEATH_CAUSES = {
  combat: { label: "slain in combat",
    tip: "It caught you in the open. A stronger weapon, a potion kept ready, or letting it come to you can turn the next fight." },
  trap: { label: "slain by a trap",
    tip: "Traps stay hidden until they fire. Step carefully through new rooms — and keep a potion ready after a close call." },
  exploder: { label: "slain by an explosion",
    tip: "Volatile Wisps burst when they die, for 4 damage to anything close by. Make sure you can take the blast — or let it catch another enemy instead." },
  boss: { label: "slain by a boss",
    tip: "Bosses telegraph their big attacks — watch for the warning, then step out of reach before it lands." },
  shrine: { label: "claimed by a shrine bargain",
    tip: "The shrine's price was steep. Its bargains are always optional — walk away whenever the cost outweighs the gift." },
  unknown: { label: "lost in the crypt",
    tip: "The crypt is unforgiving, and every run teaches something. Carry it into the next one." }
};

function _recapNum(s, key){
  if(!s || typeof s !== "object") return 0;
  var v = s[key];
  return (typeof v === "number" && !isNaN(v)) ? v : 0;
}
function _recapPlural(n, word){
  return (n === 1) ? word : word + "s";
}

/* Display name for a trap kind, for the recap's killer line. */
function trapDisplayName(kind){
  if(kind === "spike") return "Spike Trap";
  if(kind === "poison") return "Poison Trap";
  if(kind === "dart") return "Dart Trap";
  return "Trap";
}

/* Map the recorded last damage source to a death cause. lastDamageSource
 * is set by the tracking hooks (enemyDamagePlayer, triggerTrap, and
 * WS-3's shrine payment) as {kind, name, type, boss} where kind is one
 * of "enemy" | "trap" | "blast" | "shrine". Anything missing or
 * unrecognised is "unknown" — the recap never guesses a killer. */
function causeFromSource(src){
  if(!src || typeof src !== "object") return "unknown";
  if(src.kind === "trap") return "trap";
  if(src.kind === "blast") return "exploder";
  if(src.kind === "shrine") return "shrine";
  if(src.kind === "enemy") return src.boss ? "boss" : "combat";
  return "unknown";
}

/* What the player was carrying: class, weapon and relic names. Names
 * resolve through the real tables (getClass / WEAPONS / getRelic); an
 * unresolvable id falls back to the id itself, never to a made-up name. */
function buildBuildSummary(p){
  var out = { classId: "knight", className: "Knight", weaponName: "Rusty Sword", relics: [] };
  if(!p || typeof p !== "object") return out;
  if(typeof p.classId === "string"){
    out.classId = p.classId;
    try{
      var c = (typeof getClass === "function") ? getClass(p.classId) : null;
      if(c && c.name) out.className = c.name;
    }catch(e){}
  }
  try{
    if(typeof p.weaponIdx === "number" && typeof WEAPONS !== "undefined" &&
       WEAPONS[p.weaponIdx] && WEAPONS[p.weaponIdx].name)
      out.weaponName = WEAPONS[p.weaponIdx].name;
  }catch(e){}
  try{
    if(p.relics && p.relics.length && typeof getRelic === "function"){
      for(var i = 0; i < p.relics.length; i++){
        var r = getRelic(p.relics[i]);
        out.relics.push((r && r.name) ? r.name : p.relics[i]);
      }
    }
  }catch(e){}
  return out;
}

/* Build the death recap from run state.
 * stats defaults to the live runStats; live defaults to the live
 * globals ({floorNum, turnCount, player}). Both may be passed
 * explicitly for testing. Fields:
 *   cause, killerName, killerType, floor, biome, turnsSurvived,
 *   damageDealt, damageTaken, dodges, overheal, buildSummary */
function buildDeathRecap(stats, live){
  var s = (stats && typeof stats === "object") ? stats
    : ((typeof runStats !== "undefined" && runStats) ? runStats : {});
  var L = (live && typeof live === "object") ? live : {};
  var fl = (typeof L.floorNum === "number") ? L.floorNum
    : ((typeof floorNum === "number") ? floorNum : 1);
  var turns = (typeof L.turnCount === "number") ? L.turnCount
    : ((typeof turnCount === "number") ? turnCount : _recapNum(s, "turns"));
  var src = (s && typeof s.lastDamageSource === "object") ? s.lastDamageSource : null;
  var biomeName = "Mossy Crypt";
  try{
    if(typeof getBiomeForFloor === "function"){
      var b = getBiomeForFloor(fl);
      if(b && b.name) biomeName = b.name;
    }
  }catch(e){}
  return {
    cause: causeFromSource(src),
    killerName: (src && src.name) ? src.name : "Unknown foe",
    killerType: (src && src.type) ? src.type : ((src && src.kind) ? src.kind : "unknown"),
    floor: fl,
    biome: biomeName,
    turnsSurvived: turns,
    damageDealt: _recapNum(s, "damageDealt"),
    damageTaken: _recapNum(s, "damageTaken"),
    dodges: _recapNum(s, "dodges"),
    overheal: _recapNum(s, "overheal"),
    buildSummary: buildBuildSummary((L && L.player) ||
      ((typeof player !== "undefined") ? player : null))
  };
}

/* One display string for the end screen: what killed you, where, and
 * the cause-tied tip. Pure function of the recap object. */
function deathRecapText(recap){
  if(!recap || typeof recap !== "object") return "";
  var c = DEATH_CAUSES[recap.cause] || DEATH_CAUSES.unknown;
  var what;
  if(recap.cause === "exploder") what = "Slain by the " + recap.killerName + "'s explosion";
  else if(recap.cause === "shrine") what = "The " + recap.killerName + "'s price claimed you";
  else if(recap.cause === "trap") what = "Slain by a " + recap.killerName;
  else what = "Slain by the " + recap.killerName;
  return what + " on floor " + recap.floor + " (" + recap.biome + "). " + c.tip;
}

/* Per-run skill read-out for the end screen: damage dealt, attacks
 * dodged, traps survived, and potion healing wasted to overheal.
 * Only true statements appear: a zero-count part is omitted, except
 * damage dealt (always shown) and potion waste (shown as "wasted no
 * potion healing" when potions were drunk with zero overheal).
 * stats defaults to the live runStats. */
function buildCompetenceLine(stats){
  var s = (stats && typeof stats === "object") ? stats
    : ((typeof runStats !== "undefined" && runStats) ? runStats : {});
  var parts = [];
  parts.push("You dealt " + _recapNum(s, "damageDealt") + " damage");
  var dodges = _recapNum(s, "dodges");
  if(dodges > 0) parts.push("dodged " + dodges + " " + _recapPlural(dodges, "attack"));
  var traps = _recapNum(s, "trapsSurvived");
  if(traps > 0) parts.push("survived " + traps + " " + _recapPlural(traps, "trap"));
  var drunk = _recapNum(s, "potionsDrunk");
  var oh = _recapNum(s, "overheal");
  if(drunk > 0){
    if(oh > 0) parts.push("wasted " + oh + " HP of potion healing to overheal");
    else parts.push("wasted no potion healing");
  }
  return parts.join(", ") + ".";
}

/* Personal bests from existing meta — no schema change. bestFloor comes
 * from meta.totals.bestFloor; most kills in one run is the max of
 * meta.runs[].kills (runs are recorded by endRun before showEnd, so
 * the just-finished run is already included). meta defaults to
 * loadMeta(). Returns "" when no meta is available. */
function personalBestsLine(meta){
  var m = (meta && typeof meta === "object") ? meta : null;
  if(!m){
    try{ if(typeof loadMeta === "function") m = loadMeta(); }catch(e){ m = null; }
  }
  if(!m || typeof m !== "object") return "";
  var bestFloor = 0, bestKills = 0;
  try{ if(m.totals && typeof m.totals.bestFloor === "number") bestFloor = m.totals.bestFloor; }catch(e){}
  try{
    if(m.runs && m.runs.length){
      for(var i = 0; i < m.runs.length; i++){
        var k = m.runs[i] && m.runs[i].kills;
        if(typeof k === "number" && k > bestKills) bestKills = k;
      }
    }
  }catch(e){}
  return "Personal bests: deepest floor " + bestFloor +
    " · most kills in one run " + bestKills + ".";
}
