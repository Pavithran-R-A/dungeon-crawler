/* src/dungeon/mysteries.js — Phase 4 WS-3: curiosity + risk/reward.
 * Shrines (exactly 3 types, each with a stated cost and a stated
 * effect), vault rooms (one elite guard + one ground relic), and lore
 * fragments in secret rooms.
 *
 * Globals defined: SHRINES, LORE, shrines, vaults, shrineDef,
 *   shrineAt, shrineOfferText, placeShrines, checkShrineOffers,
 *   stepOnShrine, useShrine, placeVaults, onSecretRoomFound
 * Globals used: RNG, rnd, choice, dist, floorNum, grid, player,
 *   enemies, items, stairs, isFloor, enemyAt, itemAt, trapAt,
 *   merchantAt (dungeon/features.js — guarded), logMsg, updateHUD
 *   (presentation/interface.js — guarded), getBiomeForFloor
 *   (dungeon/biomes.js), pickSpawnType, makeEnemy (combat/enemies.js
 *   — guarded), applyDifficultyToEnemy (core/difficulty.js — guarded),
 *   makeElite (dungeon/features.js — guarded), RELICS, grantRelic
 *   (progression/relics.js), bumpStat (core/serialization.js — guarded)
 *
 * Load order (coordinator registers): after src/dungeon/features.js,
 * before src/combat/enemies.js. Every function is only *called* after
 * the full script has loaded, so later modules are safe to reference
 * through typeof guards.
 *
 * Rules (PHASE4-DESIGN.md §5, frozen): shrine effects use EXISTING
 * player fields only (bonusAtk, bonusMaxHp, potions, gold, lifesteal)
 * — no new effect mechanics. Every cost and effect is stated plainly
 * in the log before the player commits; walking away costs nothing;
 * an unaffordable shrine costs nothing and stays unspent. No hidden
 * odds: a vault's relic is a visible ground item, its elite guard is
 * a visible enemy. Unidentified relics (shrine/vault grants only)
 * hide name/desc until the next descend(); see the relics.js patch
 * (docs/release/PHASE4-PATCHES-ws3.md §2).
 * All gameplay randomness flows through the seeded RNG (G02).
 */
"use strict";

/* ================= Shrine table (exactly 3) ================= */
// cost.kind: "gold" | "maxhp" | "potion". effectText is the exact
// benefit string shown to the player in the offer log.
var SHRINES = [
  { id:"ember-shrine", name:"Ember Shrine",
    cost:{ kind:"gold", amount:10 }, costText:"10 gold",
    effectText:"+2 attack",
    canPay:function(p){ return gold >= 10; },
    pay:function(p){ gold -= 10; },
    grant:function(p){ p.bonusAtk += 2; return true; } },
  { id:"blood-shrine", name:"Blood Shrine",
    cost:{ kind:"maxhp", amount:8 }, costText:"8 max HP",
    effectText:"+10% lifesteal",
    // Never let the cost drop max HP below 1.
    canPay:function(p){ return p.maxhp > 8; },
    pay:function(p){ p.bonusMaxHp -= 8; p.maxhp -= 8; if(p.hp > p.maxhp) p.hp = p.maxhp; },
    grant:function(p){ p.lifesteal += 0.10; return true; } },
  { id:"nameless-shrine", name:"Shrine of the Nameless",
    cost:{ kind:"potion", amount:1 }, costText:"1 potion",
    effectText:"a strange, unidentified relic",
    canPay:function(p){ return (p.potions || 0) >= 1; },
    pay:function(p){ p.potions -= 1; },
    // MC-098: the refund restores a potion the shrine already took, so
    // it can never exceed the pre-payment count — but clamp to
    // POTION_MAX anyway, so a refund can never manufacture an
    // unsavable state.
    refund:function(p){
      var cap = (typeof POTION_MAX === "number") ? POTION_MAX : 99;
      p.potions = Math.min(cap, (p.potions || 0) + 1);
    },
    // Nothing left to grant once the player carries every relic.
    available:function(p){
      return (typeof RELICS !== "undefined") && ((p.relics || []).length < RELICS.length);
    },
    grant:function(p){
      if(typeof grantRelic !== "function") return null;
      return grantRelic("shrine", { unidentified:true });
    } }
];

/* ================= Lore fragments ================= */
// One seeded-choice line is logged on first entry to a secret room.
var LORE = [
  "Scratched into the stone: 'The Bone King was once a gardener, and the moss remembers him kindly.'",
  "A faded mural shows knights kneeling before a moss-covered throne.",
  "Someone has written in charcoal: 'The stairs down are never as far as they feel.'",
  "A cracked tablet reads: 'He who hoards gold shall be buried in it.'",
  "Dust-covered bones clutch a rusted locket. Inside: a pressed flower, still green.",
  "The wall bears a tally of names, each crossed out — except the last, which is yours. It is not crossed out. Yet."
];

/* ================= Floor-scoped state ================= */
// Reset every floor in genFloorAttempt (patch spec §1); reset per run
// in resetRun via the genFloor() call there. Shrine shape:
// {x, y, shrineId, spent, offered}. Vault shape:
// {x, y, w, h, cx, cy, relicId, found}.
var shrines = [];
var vaults = [];

function shrineDef(shrine){
  var id = (typeof shrine === "string") ? shrine : (shrine && shrine.shrineId);
  for(var i = 0; i < SHRINES.length; i++) if(SHRINES[i].id === id) return SHRINES[i];
  return null;
}

function shrineAt(x, y){
  for(var i = 0; i < shrines.length; i++)
    if(shrines[i].x === x && shrines[i].y === y) return shrines[i];
  return null;
}

function shrineOfferText(placed){
  var def = shrineDef(placed);
  if(!def) return "";
  return "The " + def.name + " hums before you. Offer " + def.costText +
    " to gain " + def.effectText + ". Step onto it to accept — or walk away, free.";
}

// Place 0–1 shrine on a floor (50% of floors). The shrine sits on a
// free room tile — never the player spawn, stairs, an enemy, an item,
// a trap, the merchant, or another shrine.
function placeShrines(gridArg, rooms, floorNumArg){
  // Guarded: during the boot backdrop genFloor() the module's table
  // may not be initialised yet (hoisted function, unassigned var);
  // a null here just means "no shrine on the backdrop floor".
  if(typeof SHRINES === "undefined" || typeof shrines === "undefined" || !SHRINES.length) return null;
  if(!rooms || rooms.length < 1) return null;
  if(RNG.next() >= 0.5) return null;
  var def = choice(SHRINES);
  for(var tries = 0; tries < 60; tries++){
    var r = choice(rooms);
    var x = rnd(r.x, r.x + r.w - 1), y = rnd(r.y, r.y + r.h - 1);
    if(!isFloor(x, y)) continue;
    if(dist(x, y, player.x, player.y) < 2) continue;
    if(stairs && x === stairs.x && y === stairs.y) continue;
    if(enemyAt(x, y) || itemAt(x, y)) continue;
    if(typeof trapAt === "function" && trapAt(x, y)) continue;
    if(typeof merchantAt === "function" && merchantAt(x, y)) continue;
    if(shrineAt(x, y)) continue;
    var shrine = { x:x, y:y, shrineId:def.id, spent:false, offered:false };
    shrines.push(shrine);
    return shrine;
  }
  return null;
}

// Announce each unspent shrine adjacent to the hero, once per shrine.
// Returns how many offers were logged.
function checkShrineOffers(){
  if(typeof player === "undefined" || !player) return 0;
  var n = 0;
  for(var i = 0; i < shrines.length; i++){
    var s = shrines[i];
    if(s.spent || s.offered) continue;
    if(dist(player.x, player.y, s.x, s.y) !== 1) continue;
    s.offered = true;
    n++;
    if(typeof logMsg === "function") logMsg(shrineOfferText(s));
  }
  return n;
}

// Step onto a shrine tile: pay its stated cost and grant its stated
// effect, once. Returns false (and charges nothing) when there is no
// shrine here, it is already spent, it has nothing left to grant, or
// the hero cannot pay.
function useShrine(placed){
  if(!placed || placed.spent) return false;
  var def = shrineDef(placed);
  if(!def) return false;
  if(typeof player === "undefined" || !player) return false;
  if(def.available && !def.available(player)){
    if(typeof logMsg === "function") logMsg("The " + def.name + " is silent — you already carry every relic the crypt can offer.");
    return false;
  }
  if(def.canPay && !def.canPay(player)){
    if(typeof logMsg === "function") logMsg("The " + def.name + " demands " + def.costText + ", but you cannot pay it. Step away — it costs nothing to refuse.");
    return false;
  }
  // Phase 4 WS-1 contract (PHASE4-PATCHES-ws1.md §6): an HP-costing
  // shrine payment is damage — record it as the last damage source
  // and count it BEFORE the payment is applied, so a lethal payment
  // attributes to the shrine, not to an earlier enemy hit. Gold and
  // potion costs are not damage and record nothing.
  if(def.cost && def.cost.kind === "maxhp"){
    if(typeof runStats !== "undefined" && runStats){
      runStats.lastDamageSource = { kind:"shrine", name:def.name, type:"shrine", boss:false };
    }
    if(typeof bumpStat === "function") bumpStat("damageTaken", def.cost.amount);
  }
  if(def.pay) def.pay(player);
  // Defensive lethal check: the frozen table's canPay guard keeps a
  // max-HP payment from ever killing a living hero, but if a payment
  // ever does drop HP to 0 (a future HP-costing shrine, or a hero
  // already at 0 HP), the run ends here — attributed above, before
  // the payment — instead of limping on with 0 HP.
  if(player.hp <= 0){
    player.hp = 0;
    if(typeof loseGame === "function") loseGame();
    return false;
  }
  var granted = def.grant ? def.grant(player) : true;
  if(granted === null){
    // The bargain failed after payment (no relic left to grant):
    // refund the cost rather than take payment for nothing.
    if(def.refund) def.refund(player);
    if(typeof logMsg === "function") logMsg("The " + def.name + " takes nothing — its gift is spent. Your offering is returned.");
    return false;
  }
  placed.spent = true;
  if(typeof logMsg === "function"){
    if(def.id === "nameless-shrine")
      logMsg("You offer " + def.costText + " to the " + def.name + ". You gain a strange, unidentified relic. Its true nature is hidden until you descend.");
    else
      logMsg("You offer " + def.costText + " to the " + def.name + ". " + def.effectText + "!");
  }
  if(typeof updateHUD === "function") updateHUD();
  return true;
}

function stepOnShrine(x, y){
  var s = shrineAt(x, y);
  if(!s) return false;
  return useShrine(s);
}

/* ================= Vault rooms ================= */
// Place 0–1 vault on a floor (~35% of floors): a non-start room holds
// one elite guard and one ground relic item ({kind:"relic",
// relicId, unidentified:true}) — the first thing that ever makes the
// tryMove relic-pickup branch reachable. The elite is the price, the
// relic is the reward; both are visible on the floor. Returns the
// vault or null.
function placeVaults(gridArg, rooms, floorNumArg){
  // Guarded: same boot-backdrop case as placeShrines (see above).
  if(typeof vaults === "undefined" || typeof RELICS === "undefined" || !RELICS.length) return null;
  if(!rooms || rooms.length < 2) return null;
  // MC-087: genFloorAttempt() decides the vault BEFORE enemy placement
  // (genVaultPlanned) so the guard's budget point can be reserved up
  // front. When the decision exists, honour it — do NOT roll again, or
  // the reserve and the vault would disagree and the population budget
  // would drift. Direct callers (harnesses) with no decision set keep
  // the original 35% roll.
  if(typeof genVaultPlanned !== "undefined" && genVaultPlanned !== null){
    if(!genVaultPlanned) return null;
  } else if(RNG.next() >= 0.35){
    return null; // ~35% of floors hold a vault
  }
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  var start = rooms[0];
  var candidates = rooms.filter(function(r){ return r !== start; });
  if(!candidates.length) return null;
  var room = choice(candidates);
  if(typeof makeEnemy !== "function") return null;
  var biomeId = "mossy";
  if(typeof getBiomeForFloor === "function"){
    var b = getBiomeForFloor(f);
    biomeId = (b && (b.shortId || b.id)) || "mossy";
  }
  var type = (typeof pickSpawnType === "function") ? pickSpawnType(biomeId, f) : "skeleton";
  function freeVaultTile(){
    for(var t = 0; t < 60; t++){
      var x = rnd(room.x, room.x + room.w - 1), y = rnd(room.y, room.y + room.h - 1);
      if(!isFloor(x, y)) continue;
      if(x === player.x && y === player.y) continue;
      if(stairs && x === stairs.x && y === stairs.y) continue;
      if(enemyAt(x, y) || itemAt(x, y)) continue;
      if(typeof trapAt === "function" && trapAt(x, y)) continue;
      // WS-2 (Phase 8): the vault guard and relic are placed AFTER the
      // merchant, so the merchant tile must be excluded here or the
      // guard / relic lands on the merchant — the relic would be
      // unpickable, since the player can never step onto the merchant
      // tile (bumping opens the shop instead).
      if(typeof merchantAt === "function" && merchantAt(x, y)) continue;
      if(shrineAt(x, y)) continue;
      return { x:x, y:y };
    }
    return null;
  }
  var guardPos = freeVaultTile();
  if(!guardPos) return null;
  var guard = makeEnemy(type, guardPos.x, guardPos.y);
  if(!guard) return null;
  if(typeof applyDifficultyToEnemy === "function") guard = applyDifficultyToEnemy(guard);
  if(typeof makeElite === "function") guard = makeElite(guard);
  enemies.push(guard);
  var relicId = null;
  if(typeof RELICS !== "undefined" && RELICS.length){
    var owned = (player && player.relics) || [];
    var pool = RELICS.filter(function(r){ return owned.indexOf(r.id) === -1; });
    if(!pool.length) pool = RELICS.slice();
    relicId = choice(pool).id;
  }
  if(!relicId){ enemies.splice(enemies.indexOf(guard), 1); return null; }
  var relicPos = freeVaultTile();
  if(!relicPos){ enemies.splice(enemies.indexOf(guard), 1); return null; }
  items.push({ kind:"relic", relicId:relicId, unidentified:true, x:relicPos.x, y:relicPos.y });
  var vault = { x:room.x, y:room.y, w:room.w, h:room.h, cx:room.cx, cy:room.cy, relicId:relicId, found:false };
  vaults.push(vault);
  return vault;
}

/* ================= Lore ================= */
// Called once, on first entry to a secret room (tryMove patch, spec
// §4): logs one seeded-choice lore line and bumps the run counter.
function onSecretRoomFound(){
  var line = (typeof choice === "function" && LORE.length) ? choice(LORE) : LORE[0];
  if(typeof logMsg === "function") logMsg("Lore — " + line);
  if(typeof bumpStat === "function") bumpStat("loreFound", 1);
  return line;
}
