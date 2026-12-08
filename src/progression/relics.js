/*
 * src/progression/relics.js  (Phase 3, WS-4)
 * Globals defined: RELIC_MAX, RELICS, getRelic, ensureRelicFields,
 *   applyRelic, offerRelic, resolveRelicOffer, relicValue, grantRelic,
 *   getPlayerAtk, getCritChance, getDodgeChance, getLifesteal, getThorns,
 *   getGoldMult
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
 * Carrying: player.relics = [] (max 8, RELIC_MAX). The low-level
 * applyRelic() still retires the OLDEST carried relic on overflow
 * (MC-074: retirement removes the retired relic's applied bonus, with
 * an apply-time receipt — see below). But in-run grants no longer
 * reach applyRelic at the cap: offerRelic() (§4.4) opens a pending
 * offer instead, and the player chooses which relic it replaces (or
 * rejects the incoming relic). resolveRelicOffer() applies that
 * decision exactly once. The old rule kept bonuses permanently, which
 * let a retired relic be re-granted (the grant pools exclude only
 * currently-carried relics) and stack without bound: acquire
 * Whetstone (+2 atk), retire it, re-grant it, +4 total from one relic
 * id, repeatable all run. And the player was never told: the "fades
 * away" log and the "Relics (N of 8)" inventory both imply the relic
 * is gone. Retirement now reverses exactly the recorded effect
 * (apply-time receipt in player.relicDeltas, with a table-derived
 * delta as fallback for pre-fix saves), so acquire -> retire ->
 * reacquire is exactly acquire-once. A relic already carried can never
 * be applied twice (applyRelic refuses duplicates — the backstop for
 * the same accumulation vector).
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
  // MC-074: apply-time effect receipts, {relicId: {field: delta}}.
  // Defaulted (never overwritten) so a restored pre-fix save, which
  // has no receipts, gains an empty map and retirement falls back to
  // the table-derived delta below.
  if(!p.relicDeltas) p.relicDeltas = {};
  // §4.5 M1 (MC-112): Boss Milestone Boons ledger — defaults (never
  // overwritten), so a pre-milestone save gains an empty ledger and
  // the first boss kill after loading grants normally.
  ensureMilestoneFields(p);
  // §4.4 (MC9 relic choice): a grant arriving at the 8-relic cap does
  // not retire the oldest relic — it opens a pending offer the player
  // resolves (keep the build, or choose which relic it replaces).
  // null when no offer is pending. Lives on the player so the save
  // carries it with no second save path (see serializeRun).
  if(p.pendingRelicOffer === undefined) p.pendingRelicOffer = null;
  // MC-119: the tile-entry step a pending offer interrupted
  // ({x, y, from:"shrine"|"trap"}), resumed exactly once when the
  // offer resolves (see turn-engine.js resumeDeferredTileEntry). Null
  // when no step is deferred. Lives on the player so the save carries
  // it with the offer (see serializeRun).
  if(p.deferredTileEntry === undefined) p.deferredTileEntry = null;
  return p;
}

/* Numeric player fields a relic apply() may change. The receipt and
 * the table-derived delta both speak in these fields. */
var RELIC_EFFECT_FIELDS = ["bonusMaxHp", "maxhp", "hp", "bonusAtk",
  "potionBonus", "goldMult", "critChance", "dodgeChance", "lifesteal", "thorns"];

/* _relicEffectDelta(id) — the relic's exact additive effect, derived
 * from its table entry (MC-074 fallback). Applies the relic to a
 * scratch player at full health with huge HP, so the _loseMaxHp clamp
 * (maxhp >= 1) never triggers and the measured diff is the relic's
 * true effect. Every apply() in the table is a plain += / -= on the
 * effect fields, so the diff is exact. Returns null for an unknown id.
 * Used when a retiring relic has no apply-time receipt (a pre-fix
 * save); live grants always record a receipt, which is exact even for
 * a cursed relic taken while hurt (its HP change then depends on the
 * hero's HP at grant time, which the table alone cannot know). */
function _relicEffectDelta(id){
  var relic = getRelic(id);
  if(!relic) return null;
  var scratch = {bonusMaxHp:0, maxhp:10000, hp:10000, bonusAtk:0, potionBonus:0,
    goldMult:1, critChance:0, dodgeChance:0, lifesteal:0, thorns:0};
  var before = {};
  for(var i=0;i<RELIC_EFFECT_FIELDS.length;i++) before[RELIC_EFFECT_FIELDS[i]] = scratch[RELIC_EFFECT_FIELDS[i]];
  relic.apply(scratch);
  var delta = {};
  for(var j=0;j<RELIC_EFFECT_FIELDS.length;j++){
    var f = RELIC_EFFECT_FIELDS[j];
    delta[f] = scratch[f] - before[f];
  }
  return delta;
}

/* _removeRelicEffect(p, id) — reverse exactly the bonus a relic
 * application added (MC-074), hardened (MC-099): the apply-time
 * receipt is NEVER trusted blindly. The table-derived delta is the
 * authority for every field — a receipt that disagrees with the table
 * is corruption, not data. The receipt is consulted ONLY for the HP
 * fields, where the _loseMaxHp clamp makes the true change depend on
 * the hero's HP at grant time, and even there the receipt value is
 * clamped into the legitimate interval ([tableDelta, 0] for a loss,
 * exactly tableDelta otherwise). A receipt naming fields outside
 * RELIC_EFFECT_FIELDS (gold, weaponIdx, ...) is ignored outright.
 * When no table delta exists (unknown id — defensive; a carried relic
 * is always known) the receipt is clamped to the per-field
 * single-relic envelope. Clamps keep the removal safe: max HP never
 * below 1, current HP clamped to [1, maxhp] so a retirement can never
 * kill the hero (a hero who took damage after gaining +8 max HP loses
 * that bonus HP, not their life). Returns true when an effect was
 * removed.
 *
 * MC-113 — health-adjustment semantics, stated exactly. The five
 * quantities are separate ledgers and retirement touches each one
 * only as its own ledger requires:
 *  - Persistent max-health modifiers (bonusMaxHp, maxhp): reversed
 *    exactly. bonusMaxHp is never clamped at grant time, so the table
 *    delta is exact; maxhp follows the receipt when one exists (the
 *    grant-time clamp is recorded there) and the table otherwise,
 *    bounded by the ceiling baseMaxHp + bonusMaxHp (see below).
 *  - Persistent combat modifiers (bonusAtk, potionBonus, goldMult,
 *    critChance, dodgeChance, lifesteal, thorns): reversed exactly
 *    from the table delta. These never depend on the hero's state at
 *    grant time, so no receipt is needed and none is used.
 *  - One-time healing (the +HP a max-HP relic grants when taken):
 *    reversed exactly when a receipt records it (the receipt IS the
 *    wound accounting: reversing it preserves the hero's wound, i.e.
 *    the retirement neither heals nor re-deals damage the hero has
 *    since taken or healed). For a gain-type relic the table delta
 *    is exact even without a receipt (_gainMaxHp always adds the
 *    full amount), so the table is used.
 *  - Cursed statistical disadvantages (a max-HP loss, a dodge loss):
 *    the disadvantage is removed (max HP restored, dodge restored)
 *    but the CURRENT-HP change it caused at grant time is reversed
 *    ONLY from a receipt. With no receipt — a pre-fix save — the
 *    grant-time HP is unknowable (the relic may have been taken
 *    while hurt, costing no current HP at all), so NO current-HP
 *    change is invented: the table's full-health HP loss is not
 *    blindly reversed as a free heal after unrelated combat and
 *    healing. Current HP is then only capped to the new max HP.
 *  - Actual current health (hp): never derived from history. After
 *    the max-HP adjustment it is capped to [1, maxhp] and otherwise
 *    left exactly where combat and healing put it.
 * The max-HP ceiling: a max-HP loss whose grant-time change was
 * shrunk by the maxhp >= 1 clamp (e.g. Blood Pact taken at 4 max
 * HP) must not be over-restored by the table delta at retirement.
 * maxhp can never legitimately exceed baseMaxHp + bonusMaxHp (every
 * max-HP writer moves both together; only the >= 1 clamp breaks the
 * equality, and only upward by the clamped amount), so a loss-type
 * retirement caps the restored maxhp at that ceiling. */
function _removeRelicEffect(p, id){
  if(!p || !id) return false;
  var table = _relicEffectDelta(id);
  var receipt = (p.relicDeltas && p.relicDeltas[id]) || null;
  if(!table && !receipt) return false;
  var FIELDS = ["bonusMaxHp", "bonusAtk", "potionBonus", "goldMult",
    "critChance", "dodgeChance", "lifesteal", "thorns"];
  // MC-099: per-field single-relic envelope, used only when the table
  // delta is unavailable. Bounds are the largest single application
  // of each field by any relic in the table.
  var ENVELOPE = { bonusMaxHp: [-10, 14], bonusAtk: [0, 5], potionBonus: [0, 10],
    goldMult: [0, 0.75], critChance: [0, 0.15], dodgeChance: [-0.15, 0.15],
    lifesteal: [0, 0.20], thorns: [0, 5], maxhp: [-10, 14], hp: [-10, 14] };
  function _sanitizedDelta(f){
    var tv = (table && typeof table[f] === "number") ? table[f] : null;
    var rv = (receipt && typeof receipt[f] === "number") ? receipt[f] : null;
    if(tv !== null){
      if(f === "hp" || f === "maxhp"){
        // HP fields: the receipt records the true (possibly clamped)
        // change; trust it only inside the legitimate interval.
        if(tv >= 0) return tv;
        // MC-113: no receipt for a max-HP LOSS. The table's HP loss
        // assumes the relic was taken at full health; taken while
        // hurt it may have cost no current HP at all. Inventing the
        // full-health loss as a heal at retirement would conjure HP
        // out of unrelated combat and healing since the grant, so
        // the hp reversal is 0 (current HP is only capped to the
        // new max HP below). maxhp keeps the table value — it is
        // bounded by the baseMaxHp + bonusMaxHp ceiling below.
        if(rv === null) return (f === "hp") ? 0 : tv;
        if(rv < tv) return tv;
        if(rv > 0) return 0;
        return rv;
      }
      return tv; // non-HP fields: the table is exact, the receipt is ignored
    }
    if(rv === null) return 0;
    var env = ENVELOPE[f];
    if(!env) return 0;
    if(rv < env[0]) return env[0];
    if(rv > env[1]) return env[1];
    return rv;
  }
  for(var i=0;i<FIELDS.length;i++){
    var f = FIELDS[i];
    if(typeof p[f] === "number") p[f] -= _sanitizedDelta(f);
  }
  if(typeof p.maxhp === "number"){
    p.maxhp = Math.max(1, p.maxhp - _sanitizedDelta("maxhp"));
    // MC-113: the max-HP ceiling (see the header comment). Only a
    // loss-type retirement WITHOUT a receipt can over-restore: the
    // table delta may exceed what the grant actually removed when
    // the maxhp >= 1 clamp fired at grant time, and without a
    // receipt the true amount is unknowable. The ceiling is the
    // hero's class base max HP plus the (already updated)
    // bonusMaxHp; every legitimate max-HP writer moves both
    // together, so a restored maxhp above it is clamp excess being
    // resurrected, not real power. With a receipt the reversal is
    // exact and no cap is applied. Gain-type retirements are exact
    // and are not capped. Guarded: without a known class base the
    // ceiling is unknown and the table value stands (previous
    // behaviour). Corner (documented in the evidence): with two
    // clamped losses carried at once the ceiling also removes the
    // still-carried relic's excess early; it is restored when that
    // relic itself retires, and the error is bounded by its excess.
    if(!receipt && table && typeof table.maxhp === "number" && table.maxhp < 0){
      var baseMaxHp = null;
      try{
        if(typeof getClass === "function" && p.classId){
          var _mc113cls = getClass(p.classId);
          if(_mc113cls && typeof _mc113cls.hp === "number") baseMaxHp = _mc113cls.hp;
        }
      }catch(e){}
      if(baseMaxHp !== null && typeof p.bonusMaxHp === "number"){
        var ceiling = baseMaxHp + p.bonusMaxHp;
        if(p.maxhp > ceiling) p.maxhp = Math.max(1, ceiling);
      }
    }
  }
  if(typeof p.hp === "number"){
    p.hp -= _sanitizedDelta("hp");
    if(p.hp > p.maxhp) p.hp = p.maxhp;
    if(p.hp < 1) p.hp = 1;
  }
  return true;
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
// MC-074: retirement REMOVES the retired relic's applied bonus (see
// _removeRelicEffect); a relic already carried is refused, so one id
// can never stack its bonus twice. Records an apply-time receipt in
// player.relicDeltas so the retirement reversal is exact.
// Returns {ok:true, removed:<id|null>} or {ok:false, reason}.
function applyRelic(p, id, opts){
  ensureRelicFields(p);
  var hideIdentity = !!(opts && opts.hideIdentity);
  var relic = getRelic(id);
  if(!relic) return {ok:false, reason:"unknown relic: " + id};
  // MC-074: one application per relic id per run. The grant pools
  // already exclude carried relics; this is the invariant's backstop
  // (a second application would stack the bonus with no way to tell
  // the two applications apart at retirement).
  if(p.relics.indexOf(id) !== -1) return {ok:false, reason:"already carried: " + id};
  // MC-074: snapshot the effect fields so retirement can remove
  // exactly what this application added. A cursed relic taken while
  // hurt records the true HP change, not the full-health one.
  var before = {};
  for(var i=0;i<RELIC_EFFECT_FIELDS.length;i++) before[RELIC_EFFECT_FIELDS[i]] = p[RELIC_EFFECT_FIELDS[i]];
  relic.apply(p);
  var delta = {};
  for(var j=0;j<RELIC_EFFECT_FIELDS.length;j++){
    var f = RELIC_EFFECT_FIELDS[j];
    delta[f] = (p[f] || 0) - (before[f] || 0);
  }
  if(!p.relicDeltas) p.relicDeltas = {};
  p.relicDeltas[id] = delta;
  p.relics.push(id);
  if(hideIdentity) p.unidentifiedRelics.push(id);
  var removed = null;
  if(p.relics.length > RELIC_MAX){
    removed = p.relics.shift();
    var retiredIdx = p.unidentifiedRelics.indexOf(removed);
    if(retiredIdx !== -1) p.unidentifiedRelics.splice(retiredIdx, 1);
    // MC-074: the retired relic's power fades with it — remove exactly
    // the bonus its application added, then consume the receipt.
    _removeRelicEffect(p, removed);
    if(p.relicDeltas) delete p.relicDeltas[removed];
    if(typeof logMsg === "function"){
      if(hideIdentity) logMsg("An old relic fades away, and its power fades with it, to make room for the strange relic.");
      else logMsg("Your " + (getRelic(removed) ? getRelic(removed).name : removed) + " fades away, and its power fades with it, to make room for the " + relic.name + ".");
    }
  }
  if(typeof logMsg === "function"){
    if(hideIdentity) logMsg("You gain a strange, unidentified relic. Its true nature is hidden until you descend.");
    else logMsg((relic.cursed ? "Cursed relic! " : "") + "You gain the " + relic.name + " — " + relic.desc);
  }
  return {ok:true, removed:removed};
}

/* ---- §4.4 deliberate relic replacement (MC9) ----
 * The FIFO retirement in applyRelic is kept as the low-level primitive
 * (its pins still pass unchanged), but in-run grants no longer reach it
 * at the cap. offerRelic() is the player-facing grant seam: below the
 * cap it applies immediately (identical behavior); at the cap it opens
 * a pending offer on the player instead of retiring the oldest relic.
 * resolveRelicOffer() applies the player's decision exactly once.
 * MC-074 is KEPT: 8-cap, duplicate refusal, receipts, exactly-once
 * retirement removal — the player only chooses WHICH bonus is removed
 * (or rejects the incoming relic outright). No unlimited accumulation.
 *
 * relicValue(id) — the shared ranking for the UI compare and the bot
 * policy. From the table-derived delta (_relicEffectDelta, the MC-099
 * authority — never the HP-clamped receipt). Max HP is counted ONCE
 * (the maxhp field; bonusMaxHp and hp move with it and are not
 * double-counted). Weights from the instrument per-grant means:
 * attack and max HP dominate the F15 gap; lifesteal is the sustain
 * that scales with kill count; potionBonus is potion power; thorns /
 * crit / dodge secondary; goldMult least. A fixed, deterministic,
 * documented heuristic — not a claim about true human value (it does
 * not price current-HP context or build synergies). */
var RELIC_VALUE_WEIGHTS = { bonusAtk: 3.0, maxhp: 0.5, potionBonus: 0.4,
  lifesteal: 25, thorns: 1.0, critChance: 12, dodgeChance: 12, goldMult: 3 };
function relicValue(id){
  var delta = _relicEffectDelta(id);
  if(!delta) return 0;
  var v = 0;
  for(var f in RELIC_VALUE_WEIGHTS){
    var d = delta[f];
    if(typeof d === "number") v += RELIC_VALUE_WEIGHTS[f] * d;
  }
  return v;
}

/* offerRelic(p, id, opts) — the §4.4 grant seam for in-run relic
 * grants. opts: {source:"field"|"elite"|"shrine"|"merchant",
 * price:<gold paid, merchant only>, unidentified:<bool>}.
 *   Below the cap: applies via applyRelic, returns {ok:true, applied:true}.
 *   At the cap: creates player.pendingRelicOffer (no stat change, no
 *     retirement, no RNG draw) and returns {ok:false, pending:true, offer}.
 *   Refusals (no offer created, nothing consumed): unknown id, already
 *     carried (MC-074 duplicate rule), or an offer already pending.
 * Callers: turn-engine floor pickup, grantRelic (elite/shrine/merchant).
 * The starting-boon grant (unlocks.js, fresh run, 0 relics) still uses
 * applyRelic directly — it can never be at the cap. */
function offerRelic(p, id, opts){
  ensureRelicFields(p);
  var relic = getRelic(id);
  if(!relic) return {ok:false, reason:"unknown relic: " + id};
  if(p.relics.indexOf(id) !== -1) return {ok:false, reason:"already carried: " + id};
  if(p.pendingRelicOffer) return {ok:false, reason:"offer already pending: " + p.pendingRelicOffer.id};
  if(p.relics.length < RELIC_MAX){
    var res = applyRelic(p, id, (opts && opts.unidentified) ? {hideIdentity:true} : undefined);
    if(!res || !res.ok) return {ok:false, reason:(res && res.reason) || "apply failed"};
    return {ok:true, applied:true};
  }
  var offer = { id:id,
    source:(opts && opts.source) || "field",
    price:(opts && typeof opts.price === "number") ? opts.price : 0,
    unidentified:!!(opts && opts.unidentified),
    // MC-123: escrow — a merchant relic bought at the cap is held,
    // not paid for, until the player takes it (resolveRelicOffer
    // settles the price on accept; a reject costs nothing).
    escrow:!!(opts && opts.escrow) };
  p.pendingRelicOffer = offer;
  if(typeof logMsg === "function"){
    if(offer.unidentified) logMsg("A strange relic is offered — its true nature is hidden. Your relic satchel is full (8 of 8): keep your build, or choose a relic to give up for it.");
    else logMsg("The " + relic.name + " is offered — " + relic.desc + " Your relic satchel is full (8 of 8): keep your build, or choose a relic to give up for it.");
  }
  if(typeof renderRelicOfferOverlay === "function"){
    try{ renderRelicOfferOverlay(); }catch(e){}
  }
  return {ok:false, pending:true, offer:offer};
}

/* _preflightRelicReplacement(p, offer, replaceId) — MC-117. Prove the
 * exchange computes before anything is mutated: the incoming relic's
 * application and the outgoing relic's retirement delta must both run
 * cleanly on scratch state. _relicEffectDelta applies the relic to a
 * scratch player, so a throwing / non-function apply, or a retirement
 * delta that cannot be computed, is caught here — with the offer still
 * pending and the build untouched. Returns {ok:true} or
 * {ok:false, reason}. Never throws. */
function _preflightRelicReplacement(p, offer, replaceId){
  try{
    var incoming = _relicEffectDelta(offer.id);
    if(!incoming) return {ok:false, reason:"incoming relic has no computable effect: " + offer.id};
    var outgoing = _relicEffectDelta(replaceId);
    if(!outgoing) return {ok:false, reason:"outgoing relic has no computable effect: " + replaceId};
    return {ok:true};
  }catch(e){
    return {ok:false, reason:"replacement preflight failed: " + e.message};
  }
}

/* _snapshotRelicState / _restoreRelicState — MC-117. The exact relic
 * state applyRelic / _removeRelicEffect can touch: the carried list,
 * the unidentified list, the apply-time receipts, every numeric effect
 * field, and the found counters the acceptance bump moves. A restore
 * puts the previous build back bit-for-bit (receipts included), so a
 * failed exchange leaves no trace — not even a half-applied bonus.
 * Never throws. */
function _snapshotRelicState(p){
  var snap = { relics: null, unidentified: null, deltas: null, fields: {}, stats: null };
  try{
    snap.relics = (p.relics || []).slice();
    snap.unidentified = (p.unidentifiedRelics || []).slice();
    try{ snap.deltas = JSON.parse(JSON.stringify(p.relicDeltas || {})); }catch(e){ snap.deltas = {}; }
    for(var i=0;i<RELIC_EFFECT_FIELDS.length;i++){
      var f = RELIC_EFFECT_FIELDS[i];
      snap.fields[f] = p[f];
    }
    if(typeof runStats !== "undefined" && runStats){
      snap.stats = { relicsFound: runStats.relicsFound, cursedRelicsFound: runStats.cursedRelicsFound };
    }
  }catch(e){}
  return snap;
}
function _restoreRelicState(p, snap){
  try{
    if(!snap) return;
    if(snap.relics) p.relics = snap.relics.slice();
    if(snap.unidentified) p.unidentifiedRelics = snap.unidentified.slice();
    if(snap.deltas) p.relicDeltas = JSON.parse(JSON.stringify(snap.deltas));
    for(var f in snap.fields) p[f] = snap.fields[f];
    if(snap.stats && typeof runStats !== "undefined" && runStats){
      runStats.relicsFound = snap.stats.relicsFound;
      runStats.cursedRelicsFound = snap.stats.cursedRelicsFound;
    }
  }catch(e){}
}

/* resolveRelicOffer(p, choice) — apply the player's decision exactly
 * once. choice: {action:"reject"} | {action:"replace", replaceId}.
 *   Exactly-once (MC-109/MC-085 pattern): the offer is cleared FIRST,
 *   then effects are applied. A second call finds no offer and returns
 *   {ok:false} with no state change — a double dispatch can never
 *   double-remove or double-apply.
 *   reject: build untouched; the relic is gone. Free grants cost
 *     nothing; a merchant offer's gold is settled by its escrow flag
 *     (MC-123): an escrowed offer was never paid for, so a reject
 *     costs nothing — the offer is simply gone. A non-escrow merchant
 *     offer (created directly, not through a purchase) keeps the old
 *     purchase-final wording: nothing is refunded because nothing was
 *     charged through this seam.
 *   replace: the chosen carried relic's bonus is removed exactly once
 *     (MC-113: _removeRelicEffect + receipt consumed, hp clamped to
 *     [1, maxhp] — a retirement can never kill the hero), then the
 *     incoming relic is applied via applyRelic (receipt recorded;
 *     length is 7 at that point, so no second retirement can fire).
 *     The relicFound / cursedRelicsFound bumps and the achievement
 *     event fire here, at acceptance — the relic only joins the build
 *     then. (Below-cap grants bump at their own call sites, as before.)
 *   MC-117 transactional replacement: the old code cleared the offer
 *   and removed the outgoing relic BEFORE applying the incoming one,
 *   so a failed incoming application destroyed the previous valid
 *   build. The exchange is now validated + preflighted before any
 *   mutation, snapshotted, and rolled back on ANY failure — the offer
 *   is restored with the build, so the player can retry or reject.
 *   A successful resolution resumes the tile step the offer
 *   interrupted (MC-119: resumeDeferredTileEntry); the resume sits
 *   outside the rollback, so it can never undo a good replacement.
 * Returns {ok:true, action, replaced:<id|null>} or {ok:false, reason}.
 * Never throws. */
function resolveRelicOffer(p, choice){
  try{
    ensureRelicFields(p);
    var offer = p.pendingRelicOffer;
    if(!offer) return {ok:false, reason:"no pending offer"};
    var relic = getRelic(offer.id);
    if(!relic) { p.pendingRelicOffer = null; return {ok:false, reason:"unknown offered relic: " + offer.id}; }
    var action = (choice && choice.action) || "reject";
    if(action !== "reject" && action !== "replace")
      return {ok:false, reason:"unknown offer action: " + action};
    var replaceId = null;
    if(action === "replace"){
      replaceId = (choice && choice.replaceId) || null;
      if(!replaceId || p.relics.indexOf(replaceId) === -1)
        return {ok:false, reason:"cannot replace a relic not carried: " + replaceId};
      if(replaceId === offer.id)
        return {ok:false, reason:"cannot replace the offered relic with itself"};
      // MC-117: the offered relic must not already be carried when the
      // decision is made — the seams refuse the duplicate, but a
      // forced duplicate must fail BEFORE any mutation, never
      // mid-exchange (a mid-exchange refusal used to retire the
      // outgoing relic and then report failure).
      if(p.relics.indexOf(offer.id) !== -1)
        return {ok:false, reason:"offered relic already carried: " + offer.id};
      // MC-117 preflight: prove the incoming application and the
      // outgoing retirement both compute, on scratch state, before
      // anything is mutated. A failure here returns with the offer
      // still pending and the build untouched.
      var pre = _preflightRelicReplacement(p, offer, replaceId);
      if(!pre.ok) return {ok:false, reason:pre.reason};
    }
    // MC-123: an escrowed merchant offer is paid for ONLY on accept —
    // so the purse must still hold the price at accept time. Check
    // BEFORE the exactly-once clear: a refused accept leaves the
    // offer pending and the build untouched (buys and re-rolls are
    // gated while an offer is pending, so in live play the gold
    // cannot have moved; this is the defensive backstop).
    if(action === "replace" && offer.escrow && offer.source === "merchant"
       && typeof offer.price === "number" && offer.price > 0){
      var _goldNow = (typeof gold === "number") ? gold : 0;
      if(_goldNow < offer.price)
        return {ok:false, reason:"not enough gold to pay for the relic (" + offer.price + " gold, you have " + _goldNow + ")"};
    }
    // MC-124: the outgoing relic's display name is captured BEFORE it
    // is removed — an unidentified outgoing relic must never be named
    // in the exchange log (its identity is still hidden).
    var _outgoingHidden = false;
    var _outgoingName = replaceId;
    if(action === "replace"){
      try{
        _outgoingHidden = (p.unidentifiedRelics || []).indexOf(replaceId) !== -1;
        var _og = getRelic(replaceId);
        _outgoingName = _og ? _og.name : replaceId;
      }catch(e){}
    }
    if(_outgoingHidden) _outgoingName = "a strange relic";
    // MC-117 snapshot: the exact relic state, so a failure anywhere
    // in the mutation below restores the previous build bit-for-bit.
    var snap = _snapshotRelicState(p);
    var savedOffer = offer;
    var result;
    try{
      // Clear first: exactly-once. Everything below runs at most once
      // per offer, however many times this is dispatched.
      p.pendingRelicOffer = null;
      if(action === "reject"){
        if(typeof logMsg === "function"){
          if(offer.source === "merchant" && offer.escrow) logMsg("You decline the " + relic.name + " — the offer is gone, and your " + offer.price + " gold stays in your purse.");
          else if(offer.source === "merchant") logMsg("You decline to attune the " + relic.name + " — the merchant keeps your " + offer.price + " gold.");
          else if(offer.unidentified) logMsg("You leave the strange relic behind — your build stays as it is.");
          else logMsg("You leave the " + relic.name + " behind — your build stays as it is.");
        }
        result = {ok:true, action:"reject", replaced:null};
      } else {
        // Replace: remove the chosen relic's bonus exactly once,
        // mirroring applyRelic's retirement block (MC-074/MC-099).
        // The display name is _outgoingName (captured before the
        // removal, MC-124).
        _removeRelicEffect(p, replaceId);
        if(p.relicDeltas) delete p.relicDeltas[replaceId];
        var ri = p.relics.indexOf(replaceId);
        if(ri !== -1) p.relics.splice(ri, 1);
        var ui = p.unidentifiedRelics.indexOf(replaceId);
        if(ui !== -1) p.unidentifiedRelics.splice(ui, 1);
        var applied = applyRelic(p, offer.id, offer.unidentified ? {hideIdentity:true} : undefined);
        if(!applied || !applied.ok)
          throw new Error("incoming apply failed: " + ((applied && applied.reason) || "unknown"));
        // MC-123: settle an escrowed merchant offer HERE, on accept —
        // the price is charged only once the relic actually joins the
        // build, never before, and never on a failed application (a
        // throw above rolls the exchange back with the gold untouched).
        // This is also where the purchase is counted (merchantBuys /
        // goldSpent) and chimed; the buy-time path deliberately does
        // none of it. The gold-sufficiency check above ran before the
        // clear, so this deduction cannot fail — but it is still
        // guarded against a missing gold global.
        if(offer.escrow && offer.source === "merchant" && typeof offer.price === "number" && offer.price > 0){
          try{
            if(typeof gold === "number") gold -= offer.price;
          }catch(e){}
          if(typeof bumpStat === "function"){ bumpStat("merchantBuys", 1); bumpStat("goldSpent", offer.price); }
          if(typeof fireAchievementEvent === "function") fireAchievementEvent("merchantBuy");
          if(typeof sfx !== "undefined" && typeof sfx.merchant === "function") sfx.merchant();
          if(typeof sfx !== "undefined" && typeof sfx.coin === "function") sfx.coin();
          if(typeof updateHUD === "function"){ try{ updateHUD(); }catch(e){} }
          if(typeof renderMerchantOverlay === "function"){ try{ renderMerchantOverlay(); }catch(e){} }
        }
        if(typeof bumpStat === "function"){
          bumpStat("relicsFound", 1);
          if(relic.cursed) bumpStat("cursedRelicsFound", 1);
        }
        if(typeof fireAchievementEvent === "function") fireAchievementEvent("relic");
        if(typeof logMsg === "function"){
          if(offer.unidentified) logMsg("The strange relic takes the place of " + _outgoingName + " — its power fades with it.");
          else if(offer.escrow && offer.source === "merchant") logMsg("You pay " + offer.price + " gold for the " + relic.name + " — it takes the place of " + _outgoingName + ".");
          else logMsg("The " + relic.name + " takes the place of " + _outgoingName + " — its power fades with it.");
        }
        result = {ok:true, action:"replace", replaced:replaceId};
      }
    }catch(e){
      // MC-117 rollback: restore the previous build exactly and put
      // the offer back, so the player can retry or reject. The
      // exchange is atomic — never a half-exchanged build.
      _restoreRelicState(p, snap);
      p.pendingRelicOffer = savedOffer;
      if(typeof logMsg === "function") logMsg("The " + relic.name + " slips away — the exchange fails, and your build is unchanged.");
      if(typeof renderRelicOfferOverlay === "function"){
        try{ renderRelicOfferOverlay(); }catch(e2){}
      }
      return {ok:false, reason:"resolve failed, previous build restored: " + e.message};
    }
    if(typeof renderRelicOfferOverlay === "function"){
      try{ renderRelicOfferOverlay(); }catch(e){}
    }
    // MC-119: a step interrupted by this offer resumes now — the tile
    // events deferred by the pending decision run exactly once. The
    // resume is outside the rollback above: a failure there can never
    // undo a replacement that already succeeded.
    if(typeof resumeDeferredTileEntry === "function"){
      try{ resumeDeferredTileEntry(); }catch(e){}
    }
    return result;
  }catch(e){ return {ok:false, reason:"resolve failed: " + e.message}; }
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
    // §4.4: while an offer is pending, no further grant is drawn or
    // consumed — the pending decision comes first (the draw would
    // otherwise spend RNG on a relic that can never be granted).
    if(player.pendingRelicOffer) return null;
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
    // §4.4: the grant goes through the offer seam — below the cap it
    // applies immediately (identical behavior); at the cap it opens a
    // pending offer and the relic is returned WITHOUT the found-bump
    // (the bump fires at acceptance in resolveRelicOffer).
    var result = offerRelic(player, relic.id, { source: source,
      price: (opts && typeof opts.price === "number") ? opts.price : 0,
      unidentified: unidentified,
      escrow: !!(opts && opts.escrow) });
    if(result && result.pending) return relic;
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
  return Math.max(1, base + (p.bonusAtk || 0) + (p.classAtkBonus || 0) +
    ((p.milestoneBonus && p.milestoneBonus.atk) || 0));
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
  l += (p.milestoneBonus && p.milestoneBonus.lifesteal) || 0;
  return Math.max(0, l);
}

function getThorns(p){
  p = _playerArg(p);
  if(!p) return 0;
  ensureRelicFields(p);
  var t = p.thorns || 0;
  if(WEAPONS[p.weaponIdx] && WEAPONS[p.weaponIdx].special === "thorns") t += 2;
  t += (p.milestoneBonus && p.milestoneBonus.thorns) || 0;
  return Math.max(0, t);
}

function getGoldMult(p){
  p = _playerArg(p);
  if(!p) return 1;
  ensureRelicFields(p);
  return Math.max(0, p.goldMult || 1);
}

/* ---- Boss Milestone Boons (§4.5 M1, MC-112) ----
 * Fixed, deterministic run-progression grants paid at boss victories:
 * defeating the boss of F5 / F10 / F15 / F20 grants a fixed boon (the
 * crypt yields power for the victory). No choice UI in v1, no RNG, no
 * gold cost, no merchant interaction. F25 (the Sovereign) grants
 * nothing — the run ends on victory.
 *
 * Delver base table (MC9_MC111_113_EVIDENCE.md §3.2, implemented
 * exactly as designed — do not redesign it here):
 *   F5:  +1 atk, +4 max HP
 *   F10: +1 atk, +4 max HP, +3 potionBonus
 *   F15: +1 atk, +4 max HP, +2 thorns
 *   F20: +1 atk, +4 max HP, +0.05 lifesteal
 * Totals by F14: +2 atk, +8 max HP, +3 potionBonus; by F25 (all
 * four): +4 atk, +16 max HP, +3 potionBonus, +2 thorns, +0.05 lifesteal.
 *
 * Difficulty scaling: the atk / max-HP / potionBonus grants are
 * multiplied by Delver x1.0 / Wanderer x1.25 / Nightmare x1.5 and
 * rounded half-up to integers; thorns / lifesteal are unscaled.
 * Enemy HP/atk already scale across the same difficulties, so a flat
 * grant would be relatively weakest exactly where the threat is
 * strongest. No class scaling in v1.
 *
 * The ledger is separate from the relic fields, like the echo design:
 * player.milestoneBoons (claimed boss floors, sorted ascending,
 * unique) and player.milestoneBonus (the summed grant). The derived
 * helpers above add the milestone ledger alongside the relic ledger,
 * so _removeRelicEffect — which subtracts only the retiring relic's
 * own delta — can never remove a boon. Max HP is a stored field, not
 * a derived one, so the grant applies it the way a max-HP relic
 * grant does (_gainMaxHp moves bonusMaxHp + maxhp + hp together);
 * the MC-113 ceiling (baseMaxHp + bonusMaxHp) therefore keeps
 * counting it as legitimate persistent max HP, and the save
 * validator widens the bonusMaxHp envelope by the largest possible
 * milestone total (+24, Nightmare). milestoneBonus.maxHp remains the
 * audit ledger for the grant. */
var MILESTONE_FLOORS = [5, 10, 15, 20];
var MILESTONE_BOONS = {
  5:  { atk: 1, maxHp: 4, potionBonus: 0, thorns: 0, lifesteal: 0 },
  10: { atk: 1, maxHp: 4, potionBonus: 3, thorns: 0, lifesteal: 0 },
  15: { atk: 1, maxHp: 4, potionBonus: 0, thorns: 2, lifesteal: 0 },
  20: { atk: 1, maxHp: 4, potionBonus: 0, thorns: 0, lifesteal: 0.05 }
};
var MILESTONE_DIFFICULTY_FACTOR = { delver: 1.0, wanderer: 1.25, nightmare: 1.5 };

function _milestoneScaleRound(x, f){ return Math.floor(x * f + 0.5); }

/* The scaled grant for one milestone floor at a difficulty, or null
 * for a non-milestone floor. Pure: no game state is read or written. */
function milestoneGrantFor(bossFloor, difficultyId){
  var base = MILESTONE_BOONS[bossFloor];
  if(!base) return null;
  var f = MILESTONE_DIFFICULTY_FACTOR[difficultyId];
  if(typeof f !== "number") f = 1.0;
  return { atk: _milestoneScaleRound(base.atk, f),
    maxHp: _milestoneScaleRound(base.maxHp, f),
    potionBonus: _milestoneScaleRound(base.potionBonus, f),
    thorns: base.thorns, lifesteal: base.lifesteal };
}

/* The exact summed ledger for a claimed-floor set at a difficulty.
 * Deterministic, so the save validator can enforce it exactly. */
function milestoneBonusFor(claimedFloors, difficultyId){
  var total = { atk: 0, maxHp: 0, potionBonus: 0, thorns: 0, lifesteal: 0 };
  if(!claimedFloors) return total;
  for(var i = 0; i < claimedFloors.length; i++){
    var g = milestoneGrantFor(claimedFloors[i], difficultyId);
    if(!g) continue;
    total.atk += g.atk; total.maxHp += g.maxHp;
    total.potionBonus += g.potionBonus; total.thorns += g.thorns;
    total.lifesteal += g.lifesteal;
  }
  total.lifesteal = Math.round(total.lifesteal * 100) / 100;
  return total;
}

function ensureMilestoneFields(p){
  if(!p) return p;
  if(!Array.isArray(p.milestoneBoons)) p.milestoneBoons = [];
  if(!p.milestoneBonus || typeof p.milestoneBonus !== "object" ||
     Array.isArray(p.milestoneBonus))
    p.milestoneBonus = { atk: 0, maxHp: 0, potionBonus: 0, thorns: 0, lifesteal: 0 };
  var b = p.milestoneBonus;
  if(typeof b.atk !== "number") b.atk = 0;
  if(typeof b.maxHp !== "number") b.maxHp = 0;
  if(typeof b.potionBonus !== "number") b.potionBonus = 0;
  if(typeof b.thorns !== "number") b.thorns = 0;
  if(typeof b.lifesteal !== "number") b.lifesteal = 0;
  return p;
}

/* Grant the milestone boon for a boss floor, exactly once per run.
 * Returns {granted:true, grant, message} on a fresh claim,
 * {granted:false, reason} when the floor is not a milestone floor or
 * is already claimed — a second defeat of the same boss, a
 * suspend/resume across the grant, or a re-entry to the boss floor
 * never re-grants. Called from onBossKilled (the single boss-kill
 * hook every kill path funnels through), before the descend, so
 * bossFloor is the boss floor just cleared. No RNG draws are added,
 * so paired trajectories are identical until the first milestone.
 * The announcement line is returned as `message` and logged here
 * unless opts.quiet: onBossKilled passes quiet and logs the message
 * AFTER the descend, because the log keeps only the last 4 lines and
 * the descend's own lines (stairs, fountain, shrine) would otherwise
 * bury the announcement in the same kill sequence. */
function grantMilestoneBoon(p, bossFloor, opts){
  p = p || _playerArg(null);
  if(!p) return { granted: false, reason: "no player" };
  ensureMilestoneFields(p);
  if(MILESTONE_FLOORS.indexOf(bossFloor) === -1)
    return { granted: false, reason: "not a milestone floor" };
  if(p.milestoneBoons.indexOf(bossFloor) !== -1)
    return { granted: false, reason: "already claimed" };
  var diff = "delver";
  try{
    if(typeof effectiveDifficultyId === "function") diff = effectiveDifficultyId();
  }catch(e){}
  var grant = milestoneGrantFor(bossFloor, diff);
  if(!grant) return { granted: false, reason: "no grant for floor" };
  p.milestoneBoons.push(bossFloor);
  p.milestoneBoons.sort(function(a, b){ return a - b; });
  var b = p.milestoneBonus;
  b.atk += grant.atk; b.maxHp += grant.maxHp;
  b.potionBonus += grant.potionBonus; b.thorns += grant.thorns;
  b.lifesteal = Math.round((b.lifesteal + grant.lifesteal) * 100) / 100;
  if(grant.maxHp > 0 && typeof _gainMaxHp === "function") _gainMaxHp(p, grant.maxHp);
  var parts = [];
  if(grant.atk) parts.push("+" + grant.atk + " Attack");
  if(grant.maxHp) parts.push("+" + grant.maxHp + " Max HP");
  if(grant.potionBonus) parts.push("+" + grant.potionBonus + " Potion Power");
  if(grant.thorns) parts.push("+" + grant.thorns + " Thorns");
  if(grant.lifesteal) parts.push("+" + grant.lifesteal + " Lifesteal");
  var message = "Boss Milestone — the crypt yields: " + parts.join(", ") + ".";
  if(!(opts && opts.quiet) && typeof logMsg === "function") logMsg(message);
  return { granted: true, grant: grant, message: message };
}
