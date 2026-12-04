/* src/progression/economy.js — WS-5 (Phase 3)
 * Merchant stock + pricing, purchases, and gold sinks.
 *
 * Globals defined: MERCHANT_FLOORS, buildMerchantStock, merchantStock,
 *   buyItem, rerollMerchantStock, openMerchant, closeMerchant,
 *   toggleMerchant, renderMerchantOverlay, wireMerchantButtons
 * Globals used: floorNum, player, gold, gameState, WEAPONS, merchant,
 *   merchantOpen, isMerchantAdjacent, logMsg, updateHUD, sfx,
 *   grantRelic (progression/relics.js, WS-4 — optional at call time),
 *   document
 *
 * Load order (coordinator registers): after src/combat/combat.js (uses
 * nothing from combat at load time, but the merchant overlay buttons are
 * wired at load, so this must load after the DOM exists — all scripts
 * sit at the end of <body>), before src/core/turn-engine.js is NOT
 * required. All prices are deterministic functions of floorNum (no RNG),
 * so the same floor always offers the same prices.
 */
"use strict";

/* ================= Merchant floors & stock ================= */
// Design §1: the merchant appears on floors 3, 8, 13, 18, 23.
var MERCHANT_FLOORS = [3, 8, 13, 18, 23];

// The merchant always carries exactly 3 offers (design §1): a potion, a
// weapon, and a relic. Prices scale with depth so gold stays meaningful
// late in the run. Weapon offer is the next weapon up the ladder
// (player.weaponIdx + 1, clamped to the last weapon).
function buildMerchantStock(floorNumArg){
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  var wIdx = Math.min(player.weaponIdx + 1, WEAPONS.length - 1);
  return [
    { slot: 0, type: "potion", name: "Potion", price: 15 + f * 3,
      desc: "Restores 16 HP when drunk (Q)." },
    { slot: 1, type: "weapon", idx: wIdx, name: WEAPONS[wIdx].name,
      price: 25 + WEAPONS[wIdx].atk * 4 + f * 2,
      desc: "Attack " + WEAPONS[wIdx].atk + ". Replaces your current weapon." },
    { slot: 2, type: "relic", name: "Mystery Relic", price: 40 + f * 10,
      desc: "A relic from the merchant's hoard. (Relics: max 8 carried.)" }
  ];
}

// Read-only view of the current stock (null when no merchant this floor).
function merchantStock(){
  return merchant ? merchant.stock : null;
}

/* ================= Buying ================= */
// Buy stock[slot] for the player. Returns true on a completed purchase,
// false on any clean failure (no merchant, bad slot, already sold, broke,
// relic hook not wired) — gold is never deducted on a failed buy.
function buyItem(playerArg, slot){
  var p = playerArg || player;
  if(!merchant || !merchant.stock){
    logMsg("There is no merchant here to buy from.");
    return false;
  }
  var entry = merchant.stock[slot];
  if(!entry || entry.sold){
    logMsg("That shelf is empty.");
    if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
    return false;
  }
  // Relic offers need WS-4's grantRelic hook: fail BEFORE deducting gold
  // when it is not wired, so the player is never charged for nothing.
  if(entry.type === "relic" && typeof grantRelic !== "function"){
    logMsg("The merchant's relic shelf is bare for now — no relics to sell yet.");
    if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
    return false;
  }
  if(gold < entry.price){
    logMsg("Not enough gold — the " + entry.name + " costs " + entry.price + " gold, you have " + gold + ".");
    if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
    return false;
  }
  gold -= entry.price;
  if(entry.type === "potion"){
    p.potions++;
    logMsg("You buy a potion for " + entry.price + " gold. (" + gold + " gold left)");
  } else if(entry.type === "weapon"){
    p.weaponIdx = entry.idx;
    if(typeof sfx !== "undefined" && sfx.weapon) sfx.weapon();
    logMsg("You buy the " + entry.name + " for " + entry.price + " gold! Attack is now " + WEAPONS[entry.idx].atk + ". (" + gold + " gold left)");
  } else if(entry.type === "relic"){
    var relic = grantRelic("merchant");
    if(!relic){
      // Hook ran but granted nothing (e.g. relic cap / empty table):
      // refund in full rather than charging for air.
      gold += entry.price;
      // Phase 6 WS-2: coin on gold gain (refund back to the purse).
      if(typeof sfx !== "undefined" && typeof sfx.coin === "function") sfx.coin();
      logMsg("The merchant shakes his head — no relic changes hands. Your gold is refunded.");
      return false;
    }
    logMsg("You buy a relic for " + entry.price + " gold: " + relic.name + "! (" + gold + " gold left)");
  }
  merchant.stock[slot] = { slot: entry.slot, type: entry.type, name: entry.name,
                           price: entry.price, desc: entry.desc, sold: true };
  // WS-6: a completed purchase is a merchant buy (and gold spent). This
  // is the single purchase path — overlay buttons call buyItem too.
  if(typeof bumpStat === "function"){ bumpStat("merchantBuys", 1); bumpStat("goldSpent", entry.price); }
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("merchantBuy");
  // Phase 6 WS-2: a completed purchase plays merchant (the
  // transaction chime) + coin (gold changing hands), exactly once
  // each. The legacy pickup cue is retired at THIS site only — floor
  // pickups (gold/potion/consumable) keep pickup. Failed buys keep
  // bump (above); weapon buys keep their sfx.weapon() as well.
  if(typeof sfx !== "undefined" && typeof sfx.merchant === "function") sfx.merchant();
  if(typeof sfx !== "undefined" && typeof sfx.coin === "function") sfx.coin();
  updateHUD();
  renderMerchantOverlay();
  return true;
}

/* ================= Gold sink: re-roll the stock ================= */
// Pay to refresh the merchant's three offers. The cost itself is the
// sink; re-rolling never refunds and never changes the 3-slot shape.
function rerollMerchantStock(){
  if(!merchant || !merchant.stock){
    logMsg("There is no merchant here to re-roll.");
    return false;
  }
  var cost = 10 + floorNum * 2;
  if(gold < cost){
    logMsg("Re-rolling the stock costs " + cost + " gold — you have " + gold + ".");
    if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
    return false;
  }
  gold -= cost;
  if(typeof bumpStat === "function") bumpStat("goldSpent", cost); // WS-6: re-roll gold is spent gold
  merchant.stock = buildMerchantStock(floorNum);
  logMsg("The merchant shuffles his wares for " + cost + " gold. (" + gold + " gold left)");
  updateHUD();
  renderMerchantOverlay();
  return true;
}

/* ================= Merchant overlay ================= */
// M toggles the overlay while adjacent to the merchant (input.js patch,
// spec §3); 1–3 buy slots 0–2; M / Esc / the Close button closes it.
// Opening/closing never costs a turn; buying never costs a turn either
// (the turn cost is the gold).
function openMerchant(){
  if(!merchant){
    logMsg("No merchant on this floor.");
    return false;
  }
  if(!isMerchantAdjacent()){
    logMsg("Move next to the merchant to trade.");
    return false;
  }
  merchantOpen = true;
  renderMerchantOverlay();
  var el = document.getElementById("merchantOverlay");
  if(el && el.classList) el.classList.remove("hidden");
  // Phase 7 WS-3 (D-7.6): trap Tab inside the merchant overlay.
  try{ if(typeof trapFocus === "function") trapFocus(el); }catch(e){}
  logMsg("The merchant spreads his wares. (1–3 to buy, M or Esc to leave)");
  return true;
}
function closeMerchant(){
  merchantOpen = false;
  var el = document.getElementById("merchantOverlay");
  if(el && el.classList) el.classList.add("hidden");
  // Phase 7 WS-3 (D-7.6): release the trap and return focus to the
  // canvas, so gameplay keys keep working after leaving the merchant.
  try{ if(typeof releaseFocus === "function") releaseFocus(); }catch(e){}
  try{ if(typeof focusEl === "function") focusEl(document.getElementById("game")); }catch(e){}
  return true;
}
function toggleMerchant(){
  return merchantOpen ? closeMerchant() : openMerchant();
}

function renderMerchantOverlay(){
  var goldEl = document.getElementById("merchantGold");
  if(goldEl) goldEl.textContent = gold;
  var stockEl = document.getElementById("merchantStock");
  if(!stockEl) return;
  if(!merchant || !merchant.stock){
    stockEl.textContent = "No wares on this floor.";
    return;
  }
  var lines = merchant.stock.map(function(entry, i){
    if(!entry) return (i + 1) + ". — sold out —";
    if(entry.sold) return (i + 1) + ". " + entry.name + " — SOLD";
    return (i + 1) + ". " + entry.name + " — " + entry.price + " gold — " + entry.desc;
  });
  stockEl.textContent = lines.join("\n");
}

// Wire the overlay's buttons (Buy 1–3, Re-roll, Close). Called once at
// load; every lookup is guarded so a missing element never throws.
function wireMerchantButtons(){
  function on(id, fn){
    var el = document.getElementById(id);
    if(el && el.addEventListener) el.addEventListener("click", fn);
  }
  on("merchantBuy0", function(){ buyItem(player, 0); });
  on("merchantBuy1", function(){ buyItem(player, 1); });
  on("merchantBuy2", function(){ buyItem(player, 2); });
  on("merchantRerollBtn", function(){ rerollMerchantStock(); });
  on("merchantCloseBtn", function(){ closeMerchant(); });
}
wireMerchantButtons();
