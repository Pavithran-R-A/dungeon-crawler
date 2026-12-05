/*
 * src/core/achievements.js — WS-6 (Phase 3)
 * Defines: ACHIEVEMENTS, ACHIEVEMENT_EVENTS, achievements, newRunStats,
 *   mergeStats
 * Uses: (none — pure; callers pass a stats object in)
 *
 * 30 achievements, event-driven via achievements.check(event, stats).
 * Each achievement is {id, name, desc, event, test} where test is a pure
 * function of the stats object passed in. check() only evaluates
 * achievements whose event matches the fired event, records newly
 * unlocked ids in memory, and returns them. Persistence of the unlocked
 * set lives in src/platform/persistence.js (meta.achievements); the
 * integration hooks (see docs/release/PHASE3-PATCHES-ws6.md) call
 * unlockAchievement(id) for each newly unlocked id.
 *
 * Stats shape (see newRunStats() + mergeStats()): run-scoped fields
 * (kills, bossesSlain, eliteKills, floorsReached, wins, deaths,
 * goldEarned, goldSpent, potionsDrunk, relicsFound, cursedRelicsFound,
 * secretsFound, merchantBuys, trapsSurvived, turns, classId,
 * difficultyId, seed, nightmareWins, classWins {knight,rogue,acolyte,
 * ranger}) plus lifetime fields from meta.totals (totalKills,
 * totalBossesSlain, totalEliteKills, totalWins, totalDeaths,
 * totalGoldEarned, totalPotionsDrunk, totalRelicsFound,
 * totalSecretsFound, totalMerchantBuys, totalTrapsSurvived, totalRuns,
 * bestFloor, nightmareWinsTotal, classWinsTotal {...}). Callers pass
 * mergeStats(runStats, meta.totals) so every test sees both scopes.
 */
"use strict";

var ACHIEVEMENT_EVENTS = ["kill", "bossKill", "descend", "win", "death",
  "gold", "potion", "relic", "eliteKill", "secretFound", "merchantBuy",
  "classWin", "floorReach", "trapSurvived"];

function _num(stats, key){
  if(!stats || typeof stats[key] !== "number" || isNaN(stats[key])) return 0;
  return stats[key];
}
function _classWin(stats, field, classId){
  if(!stats || !stats[field] || typeof stats[field] !== "object") return 0;
  var v = stats[field][classId];
  return (typeof v === "number" && !isNaN(v)) ? v : 0;
}

var ACHIEVEMENTS = [
  { id:"first-blood", name:"First Blood", desc:"Slay your first enemy.",
    event:"kill", test:function(s){ return _num(s,"kills") >= 1; } },
  { id:"grave-digger", name:"Grave Digger", desc:"Slay 25 enemies in a single run.",
    event:"kill", test:function(s){ return _num(s,"kills") >= 25; } },
  { id:"crypt-purge", name:"Crypt Purge", desc:"Slay 100 enemies across all runs.",
    event:"kill", test:function(s){ return _num(s,"totalKills") >= 100; } },
  { id:"death-incarnate", name:"Death Incarnate", desc:"Slay 500 enemies across all runs.",
    event:"kill", test:function(s){ return _num(s,"totalKills") >= 500; } },
  { id:"bone-breaker", name:"Bone Breaker", desc:"Slay a boss.",
    event:"bossKill", test:function(s){ return _num(s,"bossesSlain") >= 1; } },
  { id:"boss-hunter", name:"Boss Hunter", desc:"Slay 3 bosses across all runs.",
    event:"bossKill", test:function(s){ return _num(s,"totalBossesSlain") >= 3; } },
  { id:"sovereign-slayer", name:"Sovereign Slayer", desc:"Slay all 5 bosses across all runs.",
    event:"bossKill", test:function(s){ return _num(s,"totalBossesSlain") >= 5; } },
  { id:"elite-hunter", name:"Elite Hunter", desc:"Slay an elite enemy.",
    event:"eliteKill", test:function(s){ return _num(s,"eliteKills") >= 1; } },
  { id:"elite-bane", name:"Elite Bane", desc:"Slay 10 elites across all runs.",
    event:"eliteKill", test:function(s){ return _num(s,"totalEliteKills") >= 10; } },
  { id:"delver", name:"Delver", desc:"Descend to floor 5.",
    event:"descend", test:function(s){ return _num(s,"floorsReached") >= 5; } },
  { id:"deep-delver", name:"Deep Delver", desc:"Reach floor 15.",
    event:"floorReach", test:function(s){ return _num(s,"floorsReached") >= 15; } },
  { id:"crypt-bottom", name:"Crypt Bottom", desc:"Reach floor 25, the Bone Cathedral's end.",
    event:"floorReach", test:function(s){ return _num(s,"floorsReached") >= 25; } },
  { id:"escape-artist", name:"Escape Artist", desc:"Win a run — escape the crypt alive.",
    event:"win", test:function(s){ return _num(s,"wins") >= 1; } },
  { id:"repeat-offender", name:"Repeat Offender", desc:"Win 3 runs across all attempts.",
    event:"win", test:function(s){ return _num(s,"totalWins") >= 3; } },
  { id:"nightmare-conqueror", name:"Nightmare Conqueror", desc:"Win a run on Nightmare difficulty.",
    event:"win", test:function(s){ return _num(s,"nightmareWinsTotal") >= 1; } },
  { id:"knights-oath", name:"Knight's Oath", desc:"Win a run as the Knight.",
    event:"classWin", test:function(s){ return _classWin(s,"classWinsTotal","knight") >= 1; } },
  { id:"shadows-grace", name:"Shadow's Grace", desc:"Win a run as the Rogue.",
    event:"classWin", test:function(s){ return _classWin(s,"classWinsTotal","rogue") >= 1; } },
  { id:"holy-light", name:"Holy Light", desc:"Win a run as the Acolyte.",
    event:"classWin", test:function(s){ return _classWin(s,"classWinsTotal","acolyte") >= 1; } },
  { id:"deadeye", name:"Deadeye", desc:"Win a run as the Ranger.",
    event:"classWin", test:function(s){ return _classWin(s,"classWinsTotal","ranger") >= 1; } },
  { id:"gold-hoarder", name:"Gold Hoarder", desc:"Earn 500 gold in a single run.",
    event:"gold", test:function(s){ return _num(s,"goldEarned") >= 500; } },
  { id:"treasure-magnate", name:"Treasure Magnate", desc:"Earn 5,000 gold across all runs.",
    event:"gold", test:function(s){ return _num(s,"totalGoldEarned") >= 5000; } },
  { id:"potion-chugger", name:"Potion Chugger", desc:"Drink 5 potions in a single run.",
    event:"potion", test:function(s){ return _num(s,"potionsDrunk") >= 5; } },
  { id:"alchemist", name:"Alchemist", desc:"Drink 50 potions across all runs.",
    event:"potion", test:function(s){ return _num(s,"totalPotionsDrunk") >= 50; } },
  { id:"relic-hunter", name:"Relic Hunter", desc:"Find 3 relics in a single run.",
    event:"relic", test:function(s){ return _num(s,"relicsFound") >= 3; } },
  { id:"relic-master", name:"Relic Master", desc:"Find 25 relics across all runs.",
    event:"relic", test:function(s){ return _num(s,"totalRelicsFound") >= 25; } },
  { id:"secret-seeker", name:"Secret Seeker", desc:"Find a secret room.",
    event:"secretFound", test:function(s){ return _num(s,"secretsFound") >= 1; } },
  { id:"master-explorer", name:"Master Explorer", desc:"Find 10 secret rooms across all runs.",
    event:"secretFound", test:function(s){ return _num(s,"totalSecretsFound") >= 10; } },
  { id:"merchant-friend", name:"Merchant's Friend", desc:"Buy something from the merchant.",
    event:"merchantBuy", test:function(s){ return _num(s,"merchantBuys") >= 1; } },
  { id:"back-from-the-dead", name:"Back From the Dead", desc:"Die 10 times and keep coming back.",
    event:"death", test:function(s){ return _num(s,"totalDeaths") >= 10; } },
  { id:"that-tickled", name:"That Tickled", desc:"Survive a trap and keep walking.",
    event:"trapSurvived", test:function(s){ return _num(s,"trapsSurvived") >= 1; } }
];

/* Zeroed per-run stats object. Integration hooks update its fields as
   the run progresses (see docs/release/PHASE3-PATCHES-ws6.md). */
function newRunStats(){
  return {
    kills:0, bossesSlain:0, eliteKills:0, floorsReached:1, wins:0, deaths:0,
    goldEarned:0, goldSpent:0, potionsDrunk:0, relicsFound:0,
    cursedRelicsFound:0, secretsFound:0, merchantBuys:0, trapsSurvived:0,
    loreFound:0, turns:0, classId:"knight", difficultyId:"wanderer", seed:0,
    nightmareWins:0,
    damageDealt:0, damageTaken:0, dodges:0, overheal:0,
    lastDamageSource:null,
    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 },
    // MC-075/076: explicit daily-run identity + the run's starting
    // boon. isDaily is stamped true only by startDailyRun(); every
    // other run leaves it false. startingBoonId is set by resetRun()
    // ("none" when no boon was applied). dailyDateKey is deliberately
    // NOT defaulted here: it stays undefined until startDailyRun()
    // stamps it (D-7.2) — mc-phase7-ws2 I8 asserts a non-daily
    // runStats carries no dailyDateKey stamp (=== undefined), and a
    // null default would fail it. runSummary() carries all three into
    // the end-of-run summary for recordDailyResult(). These fields sit
    // AFTER classWins on purpose: the mc-phase4-ws1 harness applies a
    // spec patch anchored on "lastDamageSource:null,\n    classWins"
    // and that adjacency must stay intact.
    isDaily:false, startingBoonId:"none"
  };
}

/* Merge run-scoped stats with lifetime totals into the single object the
   achievement tests read. Missing totals default to zero; run fields win
   on name collisions (there are none by construction). */
function mergeStats(run, totals){
  var out = newRunStats();
  var i, k;
  var runKeys = ["kills","bossesSlain","eliteKills","floorsReached","wins",
    "deaths","goldEarned","goldSpent","potionsDrunk","relicsFound",
    "cursedRelicsFound","secretsFound","merchantBuys","trapsSurvived",
    "loreFound",
    "turns","classId","difficultyId","seed","nightmareWins"];
  if(run && typeof run === "object"){
    for(i=0;i<runKeys.length;i++){
      k = runKeys[i];
      if(typeof run[k] === "number" || typeof run[k] === "string") out[k] = run[k];
    }
    if(run.classWins && typeof run.classWins === "object"){
      for(var c in out.classWins){
        if(typeof run.classWins[c] === "number") out.classWins[c] = run.classWins[c];
      }
    }
  }
  var totalKeys = ["totalKills","totalBossesSlain","totalEliteKills",
    "totalWins","totalDeaths","totalGoldEarned","totalGoldSpent",
    "totalPotionsDrunk","totalRelicsFound","totalSecretsFound",
    "totalMerchantBuys","totalTrapsSurvived","totalRuns","bestFloor",
    "nightmareWinsTotal"];
  if(totals && typeof totals === "object"){
    for(i=0;i<totalKeys.length;i++){
      k = totalKeys[i];
      if(typeof totals[k] === "number") out[k] = totals[k];
    }
    out.classWinsTotal = { knight:0, rogue:0, acolyte:0, ranger:0 };
    if(totals.classWinsTotal && typeof totals.classWinsTotal === "object"){
      for(var c2 in out.classWinsTotal){
        if(typeof totals.classWinsTotal[c2] === "number") out.classWinsTotal[c2] = totals.classWinsTotal[c2];
      }
    }
  } else {
    out.classWinsTotal = { knight:0, rogue:0, acolyte:0, ranger:0 };
  }
  return out;
}

var achievements = (function(){
  var unlocked = {}; // id -> true (in-memory; persisted via persistence.js)

  function check(event, stats){
    var newly = [];
    if(typeof event !== "string") return newly;
    if(!stats || typeof stats !== "object") stats = {};
    for(var i=0;i<ACHIEVEMENTS.length;i++){
      var a = ACHIEVEMENTS[i];
      if(a.event !== event) continue;
      if(unlocked[a.id]) continue;
      var ok = false;
      try{ ok = !!a.test(stats); }catch(e){
        if(typeof console !== "undefined" && console.warn)
          console.warn("achievements: test threw for " + a.id + ": " + e.message);
        ok = false;
      }
      if(ok){ unlocked[a.id] = true; newly.push(a.id); }
    }
    // Phase 6 WS-2: achievement on unlock. check() is the single fire
    // path — fireAchievementEvent (serialization.js) calls it once per
    // event — and newly is non-empty only when something actually
    // unlocked, so this fires exactly once per unlock. There is no
    // toast UI in the game (unlockAchievement only persists the id),
    // so the cue lives here, at the decision point. Guarded: a
    // harness that loads this module without audio.js stays silent.
    if(newly.length && typeof sfx !== "undefined" && typeof sfx.achievement === "function") sfx.achievement();
    return newly;
  }
  function isUnlocked(id){ return !!unlocked[id]; }
  function getUnlocked(){
    var ids = [];
    for(var i=0;i<ACHIEVEMENTS.length;i++) if(unlocked[ACHIEVEMENTS[i].id]) ids.push(ACHIEVEMENTS[i].id);
    return ids;
  }
  function reset(){ unlocked = {}; }
  // Restore an already-persisted unlocked set (called at boot from meta).
  function loadUnlocked(ids){
    reset();
    if(!ids || typeof ids.length !== "number") return;
    for(var i=0;i<ids.length;i++) if(typeof ids[i] === "string") unlocked[ids[i]] = true;
  }
  return { check:check, isUnlocked:isUnlocked, getUnlocked:getUnlocked,
           reset:reset, loadUnlocked:loadUnlocked };
})();
