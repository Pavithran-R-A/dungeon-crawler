/*
 * src/progression/relics.js  (Phase 3, WS-4)
 * Globals defined: RELIC_MAX, RELICS, getRelic, ensureRelicFields,
 *   applyRelic, grantRelic, getPlayerAtk, getCritChance, getDodgeChance,
 *   getLifesteal, getThorns, getGoldMult
 * Globals used: WEAPONS, tierOf (progression/equipment.js),
 *   logMsg (presentation/interface.js — guarded, harness-safe),
 *   player (core/state.js — helpers accept an explicit player arg)
 *
 * 36 relics: 32 beneficial + 4 cursed (cursed:true, name carries
 * "(Cursed)", desc starts "CURSED:"). Every relic's apply() changes
 * at least one measurable numeric player field, so every effect is
 * testable (see tests/harness/mc-phase3-ws4.cjs).
 *
 * Effect fields (all on player; missing fields are defaulted by
 * ensureRelicFields, so relics also work on plain / restored
 * player objects):
 *   bonusMaxHp  — also kept in sync with player.maxhp / player.hp
 *                 by applyRelic (maxhp += delta, hp += delta on a
 *                 gain, hp clamped to maxhp on a loss)
 *   bonusAtk    — added to weapon atk by getPlayerAtk()
 *   potionBonus — added to the 16 HP potion heal (turn-engine patch)
 *   goldMult    — multiplies gold gains (combat / turn-engine patches)
 *   critChance  — base crit chance; weapon "crit" special adds 0.10
 *   dodgeChance — chance to dodge an enemy hit entirely (combat patch)
 *   lifesteal   — fraction of damage dealt healed; weapon
 *                 "lifesteal" special adds 0.15
 *   thorns      — flat damage returned to an attacker; weapon
 *                 "thorns" special adds 2 (never a killing blow)
 *
 * Class hooks (WS-2-owned values, read — never set — here): a class
 * may set player.classAtkBonus / classCritBonus / classDodgeBonus in
 * resetRun; the helpers add them when present, and are exactly the
 * weapon+relic values when absent.
 *
 * Carrying: player.relics = [] (max 8, RELIC_MAX). Picking up a 9th
 * relic retires the OLDEST carried relic from the list (logged) and
 * takes its slot. Retiring a relic removes it from the carried list
 * only — bonuses already applied are permanent for the run (they were
 * consumed on pickup); this is the documented rule, not an oversight.
 * Relic sources (elites, bosses, secret rooms, merchant) are WS-5;
 * this module only defines the table + pickup mechanics.
 */
"use strict";

var RELIC_MAX = 8;

function ensureRelicFields(p){
  if(p.bonusMaxHp === undefined) p.bonusMaxHp = 0;
  if(p.bonusAtk === undefined) p.bonusAtk = 0;
  if(p.potionBonus === undefined) p.potionBonus = 0;
  if(p.goldMult === undefined) p.goldMult = 1;
  if(p.critChance === undefined) p.critChance = 0;
  if(p.dodgeChance === undefined) p.dodgeChance = 0;
  if(p.lifesteal === undefined) p.lifesteal = 0;
  if(p.thorns === undefined) p.thorns = 0;
  if(!p.relics) p.relics = [];
  if(!p.unidentifiedRelics) p.unidentifiedRelics = [];
  return p;
}

function _gainMaxHp(p, n){
  p.bonusMaxHp += n;
  p.maxhp += n;
  p.hp += n;
}

function _loseMaxHp(p, n){
  p.bonusMaxHp -= n;
  p.maxhp = Math.max(1, p.maxhp - n);
  if(p.hp > p.maxhp) p.hp = p.maxhp;
}

var RELICS = [
  // ---- 32 beneficial ----
  {id:"heart-vessel", name:"Heart Vessel", desc:"+8 max HP.", cursed:false,
   apply:function(p){ _gainMaxHp(p, 8); }},
  {id:"whetstone", name:"Whetstone", desc:"+2 attack.", cursed:false,
   apply:function(p){ p.bonusAtk += 2; }},
  {id:"vampiric-fang", name:"Vampiric Fang", desc:"Heal 10% of damage dealt.", cursed:false,
   apply:function(p){ p.lifesteal += 0.10; }},
  {id:"lucky-coin", name:"Lucky Coin", desc:"+5% crit chance.", cursed:false,
   apply:function(p){ p.critChance += 0.05; }},
  {id:"swift-boots", name:"Swift Boots", desc:"+10% dodge chance.", cursed:false,
   apply:function(p){ p.dodgeChance += 0.10; }},
  {id:"thornmail", name:"Thornmail", desc:"Attackers take 2 damage back.", cursed:false,
   apply:function(p){ p.thorns += 2; }},
  {id:"golden-chalice", name:"Golden Chalice", desc:"+25% gold from all sources.", cursed:false,
   apply:function(p){ p.goldMult += 0.25; }},
  {id:"alchemists-flask", name:"Alchemist's Flask", desc:"Potions heal +6 HP.", cursed:false,
   apply:function(p){ p.potionBonus += 6; }},
  {id:"bears-endurance", name:"Bear's Endurance", desc:"+12 max HP.", cursed:false,
   apply:function(p){ _gainMaxHp(p, 12); }},
  {id:"sharp-edge", name:"Sharpened Edge", desc:"+3 attack.", cursed:false,
   apply:function(p){ p.bonusAtk += 3; }},
  {id:"assassins-hood", name:"Assassin's Hood", desc:"+10% crit chance.", cursed:false,
   apply:function(p){ p.critChance += 0.10; }},
  {id:"phantom-cloak", name:"Phantom Cloak", desc:"+15% dodge chance.", cursed:false,
   apply:function(p){ p.dodgeChance += 0.15; }},
  {id:"leech-charm", name:"Leech Charm", desc:"Heal 15% of damage dealt.", cursed:false,
   apply:function(p){ p.lifesteal += 0.15; }},
  {id:"spiked-buckler", name:"Spiked Buckler", desc:"Attackers take 3 damage back.", cursed:false,
   apply:function(p){ p.thorns += 3; }},
  {id:"misers-purse", name:"Miser's Purse", desc:"+50% gold from all sources.", cursed:false,
   apply:function(p){ p.goldMult += 0.50; }},
  {id:"herbalists-kit", name:"Herbalist's Kit", desc:"Potions heal +8 HP.", cursed:false,
   apply:function(p){ p.potionBonus += 8; }},
  {id:"giants-belt", name:"Giant's Belt", desc:"+4 attack.", cursed:false,
   apply:function(p){ p.bonusAtk += 4; }},
  {id:"keen-eye", name:"Keen Eye", desc:"+8% crit chance.", cursed:false,
   apply:function(p){ p.critChance += 0.08; }},
  {id:"windstep", name:"Windstep Charm", desc:"+8% dodge chance.", cursed:false,
   apply:function(p){ p.dodgeChance += 0.08; }},
  {id:"mossy-heart", name:"Mossy Heart", desc:"+10 max HP, potions heal +4 HP.", cursed:false,
   apply:function(p){ _gainMaxHp(p, 10); p.potionBonus += 4; }},
  {id:"soul-siphon", name:"Soul Siphon", desc:"Heal 12% of damage dealt.", cursed:false,
   apply:function(p){ p.lifesteal += 0.12; }},
  {id:"bramble-vest", name:"Bramble Vest", desc:"Attackers take 4 damage back.", cursed:false,
   apply:function(p){ p.thorns += 4; }},
  {id:"dragons-hoard", name:"Dragon's Hoard", desc:"+40% gold from all sources.", cursed:false,
   apply:function(p){ p.goldMult += 0.40; }},
  {id:"moonwater", name:"Moonwater Vial", desc:"Potions heal +10 HP.", cursed:false,
   apply:function(p){ p.potionBonus += 10; }},
  {id:"titan-grip", name:"Titan's Grip", desc:"+5 attack.", cursed:false,
   apply:function(p){ p.bonusAtk += 5; }},
  {id:"executioners-mask", name:"Executioner's Mask", desc:"+12% crit chance.", cursed:false,
   apply:function(p){ p.critChance += 0.12; }},
  {id:"shadow-veil", name:"Shadow Veil", desc:"+12% dodge chance.", cursed:false,
   apply:function(p){ p.dodgeChance += 0.12; }},
  {id:"ember-heart", name:"Ember Heart", desc:"+14 max HP.", cursed:false,
   apply:function(p){ _gainMaxHp(p, 14); }},
  {id:"crimson-thirst", name:"Crimson Thirst", desc:"Heal 20% of damage dealt.", cursed:false,
   apply:function(p){ p.lifesteal += 0.20; }},
  {id:"iron-spikes", name:"Iron Spikes", desc:"Attackers take 5 damage back.", cursed:false,
   apply:function(p){ p.thorns += 5; }},
  {id:"fortunes-favor", name:"Fortune's Favor", desc:"+75% gold, +5% crit chance.", cursed:false,
   apply:function(p){ p.goldMult += 0.75; p.critChance += 0.05; }},
  {id:"saints-bandage", name:"Saint's Bandage", desc:"+6 max HP, potions heal +6 HP.", cursed:false,
   apply:function(p){ _gainMaxHp(p, 6); p.potionBonus += 6; }},
  // ---- 4 cursed (upside + a real downside) ----
  {id:"blood-pact", name:"Blood Pact (Cursed)", desc:"CURSED: +4 attack, but -10 max HP.", cursed:true,
   apply:function(p){ p.bonusAtk += 4; _loseMaxHp(p, 10); }},
  {id:"greed-idol", name:"Idol of Greed (Cursed)", desc:"CURSED: +50% gold, but -10% dodge chance.", cursed:true,
   apply:function(p){ p.goldMult += 0.50; p.dodgeChance -= 0.10; }},
  {id:"brittle-charm", name:"Brittle Charm (Cursed)", desc:"CURSED: +15% crit chance, but -6 max HP.", cursed:true,
   apply:function(p){ p.critChance += 0.15; _loseMaxHp(p, 6); }},
  {id:"heavy-crown", name:"Heavy Crown (Cursed)", desc:"CURSED: +12 max HP, but -15% dodge chance.", cursed:true,
   apply:function(p){ _gainMaxHp(p, 12); p.dodgeChance -= 0.15; }}
];

function getRelic(id){
  for(var i = 0; i < RELICS.length; i++) if(RELICS[i].id === id) return RELICS[i];
  return null;
}

// Applies a relic to a player: runs its effect, records it in
// player.relics (max RELIC_MAX), retiring the oldest on overflow.
// Returns {ok:true, removed:<id|null>} or {ok:false, reason}.
function applyRelic(p, id, opts){
  ensureRelicFields(p);
  var hideIdentity = !!(opts && opts.hideIdentity);
  var relic = getRelic(id);
  if(!relic) return {ok:false, reason:"unknown relic: " + id};
  relic.apply(p);
  p.relics.push(id);
  if(hideIdentity) p.unidentifiedRelics.push(id);
  var removed = null;
  if(p.relics.length > RELIC_MAX){
    removed = p.relics.shift();
    var retiredIdx = p.unidentifiedRelics.indexOf(removed);
    if(retiredIdx !== -1) p.unidentifiedRelics.splice(retiredIdx, 1);
    if(typeof logMsg === "function"){
      if(hideIdentity) logMsg("An old relic fades away to make room for the strange relic.");
      else logMsg("Your " + (getRelic(removed) ? getRelic(removed).name : removed) + " fades away to make room for the " + relic.name + ".");
    }
  }
  if(typeof logMsg === "function"){
    if(hideIdentity) logMsg("You gain a strange, unidentified relic. Its true nature is hidden until you descend.");
    else logMsg((relic.cursed ? "Cursed relic! " : "") + "You gain the " + relic.name + " — " + relic.desc);
  }
  return {ok:true, removed:removed};
}

/* Grant one random unowned relic to the player (WS-5 hook contract,
 * docs/release/PHASE3-PATCHES-ws5.md §0). Added at Phase 3 integration:
 * WS-4's module defined applyRelic but never this hook, so elites and
 * the merchant degraded to gold-only. Picks from the relics the player
 * does not already carry (seeded `choice`, so the grant is
 * deterministic per run); applies it via applyRelic (max-8 cap +
 * oldest-swap + logging live there) and RETURNS the granted relic
 * object, or null when nothing could be granted (no player, every
 * relic owned, apply failed). Never throws.
 *
 * Phase 7 D-7.1: an UNIDENTIFIED grant ({unidentified:true}) draws
 * ONLY from non-cursed relics. A cursed relic's downside would apply
 * at grant while hidden — a hidden downside the player cannot see,
 * avoid, or learn from before it hits. Identified grants are
 * unchanged: cursed relics are still in that pool, still visible,
 * still grantable. */
function grantRelic(source, opts){
  try{
    if(typeof player === "undefined" || !player) return null;
    ensureRelicFields(player);
    var owned = player.relics || [];
    var unidentified = !!(opts && opts.unidentified);
    var pool = [];
    for(var i = 0; i < RELICS.length; i++){
      if(owned.indexOf(RELICS[i].id) !== -1) continue;
      // D-7.1: cursed relics never enter the unidentified pool.
      if(unidentified && RELICS[i].cursed) continue;
      pool.push(RELICS[i]);
    }
    if(!pool.length) return null;
    var relic = (typeof choice === "function") ? choice(pool) : pool[0];
    var result = applyRelic(player, relic.id, (opts && opts.unidentified) ? {hideIdentity:true} : undefined);
    if(!result || !result.ok) return null;
    // Phase 8 F-2: a granted relic IS a found relic. Elite/shrine grants
    // bypass the pickup path in turn-engine.js, so runStats.relicsFound
    // undercounted them (WS-4: 416 relics in 82/100 live attempts).
    // Mirror the pickup bump here, once, at the single grant seam.
    if(typeof bumpStat === "function"){
      bumpStat("relicsFound", 1);
      if(relic.cursed) bumpStat("cursedRelicsFound", 1);
    }
    if(typeof fireAchievementEvent === "function") fireAchievementEvent("relic");
    return relic;
  }catch(e){ return null; }
}

// Reveal every carried unidentified relic at once: logs each true
// name/desc and clears the tracking list. Called from descend()
// (turn-engine.js patch §3d). Returns how many were identified.
// Never throws.
function identifyRelics(){
  try{
    if(typeof player === "undefined" || !player) return 0;
    ensureRelicFields(player);
    var ids = (player.unidentifiedRelics || []).slice();
    if(!ids.length) return 0;
    player.unidentifiedRelics = [];
    ids.forEach(function(id){
      var relic = getRelic(id);
      if(typeof logMsg === "function"){
        if(relic) logMsg("The strange relic reveals itself: " + relic.name + " — " + relic.desc);
        else logMsg("A strange relic crumbles to dust before it can be identified.");
      }
    });
    return ids.length;
  }catch(e){ return 0; }
}

// ---- Derived-stat helpers (single source of truth for combat) ----
function _playerArg(p){
  if(p) return p;
  if(typeof player !== "undefined" && player) return player;
  return null;
}

function getPlayerAtk(p){
  p = _playerArg(p);
  if(!p) return 0;
  ensureRelicFields(p);
  var base = WEAPONS[p.weaponIdx] ? WEAPONS[p.weaponIdx].atk : 0;
  return Math.max(1, base + (p.bonusAtk || 0) + (p.classAtkBonus || 0));
}

function getCritChance(p){
  p = _playerArg(p);
  if(!p) return 0;
  ensureRelicFields(p);
  var c = (p.critChance || 0) + (p.classCritBonus || 0);
  if(WEAPONS[p.weaponIdx] && WEAPONS[p.weaponIdx].special === "crit") c += 0.10;
  return Math.max(0, Math.min(0.90, c));
}

function getDodgeChance(p){
  p = _playerArg(p);
  if(!p) return 0;
  ensureRelicFields(p);
  var d = (p.dodgeChance || 0) + (p.classDodgeBonus || 0);
  return Math.max(0, Math.min(0.60, d));
}

function getLifesteal(p){
  p = _playerArg(p);
  if(!p) return 0;
  ensureRelicFields(p);
  var l = p.lifesteal || 0;
  if(WEAPONS[p.weaponIdx] && WEAPONS[p.weaponIdx].special === "lifesteal") l += 0.15;
  return Math.max(0, l);
}

function getThorns(p){
  p = _playerArg(p);
  if(!p) return 0;
  ensureRelicFields(p);
  var t = p.thorns || 0;
  if(WEAPONS[p.weaponIdx] && WEAPONS[p.weaponIdx].special === "thorns") t += 2;
  return Math.max(0, t);
}

function getGoldMult(p){
  p = _playerArg(p);
  if(!p) return 1;
  ensureRelicFields(p);
  return Math.max(0, p.goldMult || 1);
}
