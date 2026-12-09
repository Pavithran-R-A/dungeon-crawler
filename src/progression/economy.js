/* src/progression/economy.js — WS-5 (Phase 3)
 * Merchant stock + pricing, purchases, and gold sinks.
 *
 * Globals defined: MERCHANT_FLOORS, buildMerchantStock, merchantStock,
 *   buyItem, rerollMerchantStock, openMerchant, closeMerchant,
 *   toggleMerchant, renderMerchantOverlay, wireMerchantButtons,
 *   getRelicOfferSelection, setRelicOfferSelection, moveRelicOfferSelection,
 *   resetRelicOfferSelection, confirmRelicOfferSelection,
 *   getMerchantSelection, setMerchantSelection, moveMerchantSelection,
 *   resetMerchantSelection (MC-136 selection cursors)
 * Globals used: floorNum, player, gold, gameState, WEAPONS, merchant,
 *   merchantOpen, isMerchantAdjacent, logMsg, updateHUD, sfx,
 *   grantRelic (progression/relics.js, WS-4 — optional at call time),
 *   weaponCeilingMaxIdx, weaponNextUpgradeIdx (progression/
 *   equipment.js, MC-121 / MC-LADDER — optional at call time, fall
 *   back to the last weapon / idx+1),
 *   document
 *
 * Load order (coordinator registers): after src/combat/combat.js (uses
 * nothing from combat at load time, but the merchant overlay buttons are
 * wired at load, so this must load after the DOM exists — all scripts
 * sit at the end of <body>), before src/core/turn-engine.js is NOT
 * required. The INITIAL stock's prices are deterministic functions of
 * floorNum (no RNG), so the same floor always offers the same first
 * prices. Re-rolls (MC-073) deliberately draw VARIED offers from a
 * dedicated seeded draw — see buildRerollStock — so paying to re-roll
 * is never paying for the identical shelves again.
 */
"use strict";

/* ================= Merchant floors & stock ================= */
// Design §1: the merchant appears on floors 3, 8, 13, 18, 23.
var MERCHANT_FLOORS = [3, 8, 13, 18, 23];

// The merchant always carries exactly 3 offers (design §1): a potion, a
// weapon, and a relic. Prices scale with depth so gold stays meaningful
// late in the run. Weapon offer is the next weapon up the ladder UNDER
// THE SAME TIER CEILING as floor placement (MC-121:
// weaponCeilingMaxIdx) — and, since MC-LADDER, the next UTILITY rung
// (equipment.js weaponNextUpgradeIdx), not raw idx+1: the first weapon
// above the carried one whose weaponValue beats it, skipping the four
// utility inversions (Ember->Thornbrand, Doomhammer->Bloodmoon,
// Halberd->Soulrender, Bane->Edge) instead of offering a weapon the
// MC-105 utility refusal would never let the player buy. When no
// utility-superior weapon exists within the ceiling — holding the
// ceiling-top weapon, or holding Hexed Halberd, the band's utility-max
// — there is no next weapon to sell, so the slot is sold out instead
// of offering an out-of-tier or downgrade weapon. The slot keeps its
// shape (type "weapon", slot 1) and a floor-scaling price (the
// ceiling-top weapon's formula price) so the 3-offer shape and the
// depth price scaling still hold; buyItem() refuses sold slots before
// any gold check, so the price is never charged. The stock stays
// deterministic for a given floor + weapon (pure arithmetic, NO rnd
// draw, M-01b intact). The reroll stock is NOT the ladder (random
// tier-band draw, unchanged); MC-105 still refuses a lower-utility
// reroll draw.
function buildMerchantStock(floorNumArg){
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  var ceilingMax = (typeof weaponCeilingMaxIdx === "function")
    ? weaponCeilingMaxIdx(f) : WEAPONS.length - 1;
  var wIdx = (typeof weaponNextUpgradeIdx === "function")
    ? weaponNextUpgradeIdx(player.weaponIdx, player.weaponIdx, ceilingMax)
    : player.weaponIdx + 1;
  var weaponEntry;
  if(wIdx === null || wIdx > ceilingMax){
    weaponEntry = { slot: 1, type: "weapon", name: "No finer weapon",
      price: 25 + WEAPONS[ceilingMax].atk * 4 + f * 2,
      desc: "Nothing in this tier beats your " +
        (WEAPONS[player.weaponIdx] ? WEAPONS[player.weaponIdx].name : "weapon") +
        " — the merchant has no finer weapon to sell.",
      sold: true };
  } else {
    weaponEntry = { slot: 1, type: "weapon", idx: wIdx, name: WEAPONS[wIdx].name,
      price: 25 + WEAPONS[wIdx].atk * 4 + f * 2,
      desc: "Attack " + WEAPONS[wIdx].atk + ". Replaces your current weapon." };
  }
  return [
    { slot: 0, type: "potion", name: "Potion", price: 15 + f * 3,
      desc: "Restores 16 HP when drunk (Q)." },
    weaponEntry,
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
  // MC-104: a transaction validates itself — it never trusts the
  // caller to have checked. The run must be live, and the hero must be
  // standing next to the merchant: the overlay buttons call buyItem()
  // directly (bypassing dispatchAction's merchantOpen check), so
  // without this a purchase could be made from across the map, or
  // after the run had already ended.
  if(typeof gameState !== "undefined" && gameState !== "playing"){
    logMsg("The run is over — no more trading.");
    return false;
  }
  if(typeof isMerchantAdjacent !== "function" || !isMerchantAdjacent()){
    logMsg("Move next to the merchant to trade.");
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
  // §4.4: a purchase while an offer is pending is refused BEFORE
  // deducting gold — the pending decision comes first. This covers
  // every slot, not just relics: the dispatch gate blocks "buy" while
  // an offer is pending, but the overlay buttons call buyItem()
  // directly, so the seam itself must refuse (MC-123: without this,
  // a potion bought under a pending escrow offer could spend the
  // gold the escrowed relic is waiting for).
  if(p.pendingRelicOffer){
    logMsg("Decide on the relic you were just offered first — the merchant waits.");
    if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
    return false;
  }
  if(gold < entry.price){
    logMsg("Not enough gold — the " + entry.name + " costs " + entry.price + " gold, you have " + gold + ".");
    if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
    return false;
  }
  // MC-098: the potion pouch caps at POTION_MAX (config.js) — the same
  // cap the save validator enforces. Refuse BEFORE deducting gold, so
  // a full pouch never pays for potions it cannot carry (and a bundle
  // that would overflow is refused whole, not half-bought).
  if(entry.type === "potion"){
    var buyQty = (typeof entry.qty === "number" && entry.qty > 1) ? entry.qty : 1;
    var potionCap = (typeof POTION_MAX === "number") ? POTION_MAX : 99;
    if(((p.potions || 0) + buyQty) > potionCap){
      logMsg("Your potion pouch is full (" + potionCap + " max) — no room for " +
        (buyQty > 1 ? "a potion bundle" : "a potion") + ".");
      if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
      return false;
    }
  }
  // MC-105: a weapon offer no stronger than the equipped weapon is
  // refused BEFORE deducting gold. A rerolled offer can be weaker than
  // what the hero already carries, and buying it would silently
  // replace a better weapon with a worse one — an unintentional
  // downgrade the player cannot undo (there is no sell-back). The bot
  // already refuses such offers (shopNow value rule); the game itself
  // must refuse them too, since the overlay buttons buy directly.
  // MC-122: "stronger" is the shared weaponValue utility (reach /
  // lifesteal / thorns / crit / pierce), not raw attack alone — a
  // lower-attack weapon with a better special can be a real upgrade,
  // and a higher-attack weapon can be a downgrade (Hexed Halberd
  // 31.05 beats Soulrender 30.8 despite atk 27 < 28).
  if(entry.type === "weapon" && typeof entry.idx === "number"
     && WEAPONS[entry.idx] && WEAPONS[p.weaponIdx]){
    var _wvOffered = (typeof weaponValueOrAtk === "function") ? weaponValueOrAtk(entry.idx) : WEAPONS[entry.idx].atk;
    var _wvCurrent = (typeof weaponValueOrAtk === "function") ? weaponValueOrAtk(p.weaponIdx) : WEAPONS[p.weaponIdx].atk;
    if(_wvOffered <= _wvCurrent){
      logMsg("The " + entry.name + " (utility " + _wvOffered.toFixed(1) +
        ") is no upgrade over your " + WEAPONS[p.weaponIdx].name +
        " (utility " + _wvCurrent.toFixed(1) + ") — the merchant keeps it.");
      if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
      return false;
    }
  }
  gold -= entry.price;
  if(entry.type === "potion"){
    // MC-073: a rerolled stock may offer a bundle (qty 2); the base
    // stock has no qty field, which means 1 — never change that.
    var qty = (typeof entry.qty === "number" && entry.qty > 1) ? entry.qty : 1;
    p.potions += qty;
    logMsg("You buy " + (qty > 1 ? "a potion bundle (x" + qty + ")" : "a potion") +
      " for " + entry.price + " gold. (" + gold + " gold left)");
  } else if(entry.type === "weapon"){
    p.weaponIdx = entry.idx;
    if(typeof sfx !== "undefined" && sfx.weapon) sfx.weapon();
    logMsg("You buy the " + entry.name + " for " + entry.price + " gold! Attack is now " + WEAPONS[entry.idx].atk + ". (" + gold + " gold left)");
  } else if(entry.type === "relic"){
    // §4.4 + MC-123: the price rides into the offer (resolveRelicOffer
    // needs it for the log). At the cap the purchase is ESCROW, not
    // final: grantRelic opens a pending offer instead of silently
    // retiring the oldest carried relic, and the gold is NOT spent
    // yet — it is charged in resolveRelicOffer only when the player
    // actually takes the relic. A reject costs nothing (the offer is
    // simply gone); the slot is still marked sold below, so declining
    // forfeits this offer, not the gold, and cannot re-draw for free.
    // Below the cap the relic applies immediately and the purchase
    // completes here, exactly as before.
    var atCap = (typeof RELIC_MAX === "number")
      ? ((p.relics || []).length >= RELIC_MAX) : false;
    var relic = grantRelic("merchant", { price: entry.price, escrow: atCap });
    if(!relic){
      // Hook ran but granted nothing (e.g. relic cap / empty table):
      // refund in full rather than charging for air.
      gold += entry.price;
      // Phase 6 WS-2: coin on gold gain (refund back to the purse).
      if(typeof sfx !== "undefined" && typeof sfx.coin === "function") sfx.coin();
      logMsg("The merchant shakes his head — no relic changes hands. Your gold is refunded.");
      return false;
    }
    if(atCap && p.pendingRelicOffer && p.pendingRelicOffer.source === "merchant"
       && p.pendingRelicOffer.id === relic.id){
      // Escrow: undo the deduction above — the price settles at
      // accept time. No merchantBuys / goldSpent bump yet, no
      // purchase chime yet; those happen in resolveRelicOffer.
      gold += entry.price;
      logMsg("The merchant sets the " + relic.name + " aside — " + entry.price +
        " gold, paid only if you take it. Your satchel is full: choose a relic to give up, or keep your build and your gold.");
      merchant.stock[slot] = { slot: entry.slot, type: entry.type, name: entry.name,
                               price: entry.price, desc: entry.desc, sold: true };
      updateHUD();
      renderMerchantOverlay();
      return true;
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

/* ---- Reroll variety (MC-073) ----
 * The pre-fix reroll rebuilt the stock with buildMerchantStock(), a
 * pure function of floorNum + player.weaponIdx — so every reroll of an
 * untouched merchant regenerated the IDENTICAL offers (same items, same
 * order, same prices) and the gold sink bought nothing. buildRerollStock
 * draws a genuinely different stock instead, keeping the 3-slot shape
 * (potion / weapon / relic):
 *   slot 0 — potion, or a 2-potion bundle at ~1.8x the single price;
 *   slot 1 — a weapon drawn from the floor's unlocked tier band
 *     (tierForFloor, the same band floor loot draws from), never the
 *     weapon the player already carries; priced by the usual formula;
 *   slot 2 — Mystery Relic at a varied price (0.75x–1.25x the base).
 * Determinism: the draw uses a DEDICATED local mulberry32 seeded by a
 * hash of (run seed, floor, current-stock signature, salt) — it never
 * consumes the shared RNG stream, so rerolling cannot perturb the
 * dungeon that follows, and the same seed + same actions reproduce
 * the same reroll sequence. No extra state is stored: the chain is
 * derived from the stock itself, which MC-070 already persists, so a
 * save/load mid-chain resumes the same chain. A salt loop re-draws
 * until the new stock differs from the current one in at least one
 * slot, so a reroll is GUARANTEED to change the shelves (bounded at
 * 16 attempts; the draw space makes the first attempt differ in
 * practice). Falls back to buildMerchantStock() when the weapon-table
 * helpers are absent (partial harness boot). */
function _mc073Hash32(str){
  var h = 0x811c9dc5;
  for(var i = 0; i < str.length; i++){
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function _mc073Rng(seed){
  var a = seed >>> 0;
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), a | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function _mc073StockSig(stock){
  try{
    return JSON.stringify((stock || []).map(function(e){
      if(!e) return null;
      return [e.type, e.name, (typeof e.idx === "number") ? e.idx : null,
        e.price, (typeof e.qty === "number") ? e.qty : 1, !!e.sold];
    }));
  }catch(e){ return "unhashable"; }
}
function _mc073StocksDiffer(a, b){
  if(!a || !b || a.length !== b.length) return true;
  for(var i = 0; i < a.length; i++){
    if(!a[i] || !b[i]) return true;
    if(a[i].name !== b[i].name || a[i].price !== b[i].price ||
       ((a[i].qty || 1) !== (b[i].qty || 1)) ||
       ((typeof a[i].idx === "number" ? a[i].idx : null) !==
        (typeof b[i].idx === "number" ? b[i].idx : null))) return true;
  }
  return false;
}
function buildRerollStock(floorNumArg){
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  // Partial-boot fallback: no weapon table, no variety — the old stock.
  if(typeof WEAPONS === "undefined" || !WEAPONS || !WEAPONS.length ||
     typeof tierForFloor !== "function" || typeof tierStart !== "function" ||
     typeof player === "undefined" || !player){
    return buildMerchantStock(f);
  }
  var current = (typeof merchant !== "undefined" && merchant) ? merchant.stock : null;
  var runSeed = 1;
  try{ if(typeof getRunSeed === "function") runSeed = getRunSeed(); }catch(e){}
  var sig = _mc073StockSig(current);
  var singlePrice = 15 + f * 3;
  var relicBase = 40 + f * 10;
  var relicMults = [0.75, 0.9, 1.0, 1.15, 1.25];
  var drawn = null;
  for(var salt = 0; salt < 16; salt++){
    var rng = _mc073Rng(_mc073Hash32(runSeed + "|" + f + "|" + sig + "|" + salt));
    // Slot 0 — potion or 2-potion bundle (bundle ~1.8x a single: a
    // small bulk discount, so the bundle is a real choice, not a trap).
    var qty = (rng() < 0.5) ? 1 : 2;
    var potion = (qty === 1)
      ? { slot:0, type:"potion", name:"Potion", price:singlePrice,
          desc:"Restores 16 HP when drunk (Q)." }
      : { slot:0, type:"potion", name:"Potion Bundle (x2)", qty:2,
          price:Math.round(singlePrice * 1.8),
          desc:"Two potions for the price of ~1.8. Each restores 16 HP (Q)." };
    // Slot 1 — a weapon from the floor-unlocked tier band, never the
    // one the player carries (buying your own weapon back is not an
    // offer). Priced by the same formula as the base stock.
    var tier = tierForFloor(f);
    var start = tierStart(tier);
    var candidates = [];
    for(var k = 0; k < WEAPON_TIER_SIZE; k++){
      var idx = start + k;
      if(idx >= 0 && idx < WEAPONS.length && idx !== player.weaponIdx) candidates.push(idx);
    }
    if(!candidates.length) candidates = [Math.min(player.weaponIdx + 1, WEAPONS.length - 1)];
    var wIdx = candidates[Math.floor(rng() * candidates.length)];
    var weapon = { slot:1, type:"weapon", idx:wIdx, name:WEAPONS[wIdx].name,
      price:25 + WEAPONS[wIdx].atk * 4 + f * 2,
      desc:"Attack " + WEAPONS[wIdx].atk + ". Replaces your current weapon." };
    // Slot 2 — Mystery Relic at a varied price (the relic itself is
    // still drawn at purchase time, as before).
    var mult = relicMults[Math.floor(rng() * relicMults.length)];
    var relic = { slot:2, type:"relic", name:"Mystery Relic",
      price:Math.max(1, Math.round(relicBase * mult)),
      desc:"A relic from the merchant's hoard. (Relics: max 8 carried.)" };
    drawn = [potion, weapon, relic];
    if(!current || _mc073StocksDiffer(drawn, current)) break;
  }
  return drawn;
}

/* ================= Gold sink: re-roll the stock ================= */
// Pay to refresh the merchant's three offers. The cost itself is the
// sink; re-rolling never refunds and never changes the 3-slot shape.
// MC-073: the refresh draws VARIED offers (buildRerollStock) — a
// reroll is guaranteed to change the shelves — and the log + button
// say so plainly, so the player knows what the gold bought.
function rerollMerchantStock(){
  if(!merchant || !merchant.stock){
    logMsg("There is no merchant here to re-roll.");
    return false;
  }
  // MC-104: same independent validation as buyItem — a live run, and
  // the hero standing next to the merchant. The re-roll button calls
  // this directly, bypassing dispatchAction.
  if(typeof gameState !== "undefined" && gameState !== "playing"){
    logMsg("The run is over — no more trading.");
    return false;
  }
  if(typeof isMerchantAdjacent !== "function" || !isMerchantAdjacent()){
    logMsg("Move next to the merchant to trade.");
    return false;
  }
  // MC-123: a re-roll while an offer is pending would spend the gold
  // an escrowed offer is waiting for — decide first (same rule as
  // buyItem; the dispatch gate never reaches this direct call).
  try{
    if(typeof player !== "undefined" && player && player.pendingRelicOffer){
      logMsg("Decide on the relic you were just offered first — the merchant waits.");
      if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
      return false;
    }
  }catch(e){}
  var cost = 10 + floorNum * 2;
  if(gold < cost){
    logMsg("Re-rolling the stock costs " + cost + " gold — you have " + gold + ".");
    if(typeof sfx !== "undefined" && sfx.bump) sfx.bump();
    return false;
  }
  gold -= cost;
  if(typeof bumpStat === "function") bumpStat("goldSpent", cost); // WS-6: re-roll gold is spent gold
  merchant.stock = buildRerollStock(floorNum);
  logMsg("The merchant shuffles his wares for " + cost + " gold — fresh offers on the shelves. (" + gold + " gold left)");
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
  // MC-125: the merchant must not open OVER a pending relic offer —
  // its trap would replace the offer's trap and a keyboard player
  // could no longer reach the decision. Decide first.
  try{
    if(typeof player !== "undefined" && player && player.pendingRelicOffer){
      logMsg("Decide on the relic you were just offered first — the merchant waits.");
      return false;
    }
  }catch(e){}
  merchantOpen = true;
  // MC-136: opening the merchant resets the buy cursor to slot 0 —
  // a stale cursor from the last visit must never buy a ware the
  // player did not pick.
  resetMerchantSelection();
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
  // MC-125: release ONLY when the merchant owns the trap — closing
  // the merchant UNDER a pending relic offer must not drop the
  // offer's trap (a keyboard player would lose the decision). And
  // focus goes to the board only when no offer is pending; with an
  // offer open, focus returns inside the offer (Keep Build).
  var _offerPending = false;
  try{
    _offerPending = (typeof player !== "undefined" && player && !!player.pendingRelicOffer);
  }catch(e){}
  try{
    if(typeof getFocusTrapState === "function" && typeof releaseFocus === "function"){
      var _st = getFocusTrapState();
      if(_st && _st.active && _st.overlayId === "merchantOverlay") releaseFocus();
    }
  }catch(e){}
  try{
    if(typeof focusEl === "function"){
      if(_offerPending){
        var _kb = document.getElementById("relicOfferKeepBtn");
        if(_kb) focusEl(_kb);
      } else {
        focusEl(document.getElementById("game"));
      }
    }
  }catch(e){}
  return true;
}
function toggleMerchant(){
  return merchantOpen ? closeMerchant() : openMerchant();
}

/* MC-136 — controller/keyboard selection state for the relic offer.
 * The offer is a choice among N+1 options: Keep Build (index -1, the
 * safe default) or replace carried relic i (index i, inventory order).
 * Keyboard 1-8 / 0 address options directly; arrow keys and the
 * gamepad D-pad move this cursor (wrapping), and A / Enter confirms
 * it. The state lives here, next to the overlay that renders it, so
 * the render always shows the cursor the input layer moved. */
var __relicOfferSel = -1;
function getRelicOfferSelection(){ return __relicOfferSel; }
function resetRelicOfferSelection(){ __relicOfferSel = -1; }
function setRelicOfferSelection(i){
  var n = 0;
  try{ n = (typeof player !== "undefined" && player && player.relics) ? player.relics.length : 0; }catch(e){}
  if(typeof i !== "number" || isNaN(i)) i = -1;
  // Wrap across -1 (Keep) .. n-1 (last carried relic).
  var span = n + 1;
  var v = ((Math.floor(i) + 1) % span + span) % span - 1;
  __relicOfferSel = v;
  if(typeof renderRelicOfferOverlay === "function"){
    try{ renderRelicOfferOverlay(); }catch(e){}
  }
  return __relicOfferSel;
}
function moveRelicOfferSelection(dir){
  return setRelicOfferSelection(__relicOfferSel + (dir >= 0 ? 1 : -1));
}
/* Resolve the option the cursor sits on: Keep (-1) rejects, anything
 * else replaces that carried relic. Returns the resolveRelicOffer
 * result ({ok} shape), or {ok:false} when no offer is pending. */
function confirmRelicOfferSelection(){
  var sel = __relicOfferSel;
  if(typeof player === "undefined" || !player || !player.pendingRelicOffer)
    return {ok:false, reason:"no pending offer"};
  if(sel < 0){
    if(typeof dispatchAction === "function")
      return {ok: dispatchAction("relicOffer", {action:"reject"})};
    return {ok:false, reason:"no dispatcher"};
  }
  var carried = player.relics || [];
  if(sel >= carried.length) return {ok:false, reason:"selection out of range"};
  if(typeof dispatchAction === "function")
    return {ok: dispatchAction("relicOffer", {action:"replace", replaceId:carried[sel]})};
  return {ok:false, reason:"no dispatcher"};
}

/* MC-136 — controller/keyboard selection state for the merchant.
 * Cursor over the three buy slots (0..2), wrapping; A / Enter buys
 * the selected slot, X re-rolls, B leaves. Rendered as a "▶ " marker
 * on the selected stock line (renderMerchantOverlay below). */
var __merchantSel = 0;
function getMerchantSelection(){ return __merchantSel; }
function resetMerchantSelection(){ __merchantSel = 0; }
function setMerchantSelection(i){
  if(typeof i !== "number" || isNaN(i)) i = 0;
  __merchantSel = ((Math.floor(i) % 3) + 3) % 3;
  if(typeof renderMerchantOverlay === "function"){
    try{ renderMerchantOverlay(); }catch(e){}
  }
  return __merchantSel;
}
function moveMerchantSelection(dir){
  return setMerchantSelection(__merchantSel + (dir >= 0 ? 1 : -1));
}

/* ================= §4.4 relic-offer overlay ================= */
// A relic grant at the 8-relic cap opens a pending offer (relics.js
// offerRelic) instead of silently retiring the oldest relic. This
// overlay shows the choice: the incoming relic (name + desc + measured
// value; "Strange Relic" while unidentified) against every carried
// relic (name + desc + value), plus Keep Build. One button per carried
// relic replaces that relic; Keep Build rejects the offer. Buttons are
// real <button> elements (mouse/touch); keyboard 1-8 / 0 is routed in
// input.js; gamepad A keeps the build (input.js pollGamepad). The
// overlay is re-rendered on every offer create/resolve (relics.js
// calls this guarded, like logMsg) and hides itself when no offer is
// pending. Every DOM lookup is guarded so a missing element (partial
// harness boot) never throws; a list element without appendChild
// (stub DOM) falls back to plain text lines.
//
// MC-124: a carried UNIDENTIFIED relic renders as "Strange Relic
// (unidentified)" with no name, desc or value — the old code printed
// the full identity of every carried relic, leaking the mystery the
// game intends to conceal until the next descend.
// MC-125: the overlay is integrated with the focus system (focus.js):
// opening traps Tab inside it and focuses Keep Build (the safe,
// no-change default); closing releases the trap (focus returns to the
// invoking element) and re-traps the merchant overlay when it is
// still open underneath. The trap is engaged ONLY on the hidden ->
// visible transition, so a re-render never yanks focus away from a
// decision the player is already making, and released ONLY on the
// visible -> hidden transition. The offer is also announced
// assertively for screen readers (a11y.js announce()).
function renderRelicOfferOverlay(){
  var overlay = null;
  try{ overlay = document.getElementById("relicOfferOverlay"); }catch(e){ return; }
  if(!overlay) return;
  var offer = (typeof player !== "undefined" && player) ? player.pendingRelicOffer : null;
  var wasHidden = true;
  try{ if(overlay.classList && typeof overlay.classList.contains === "function") wasHidden = overlay.classList.contains("hidden"); }catch(e){}
  if(!offer){
    if(overlay.classList) overlay.classList.add("hidden");
    // MC-125: visible -> hidden transition only — release the offer's
    // trap (focus returns to the invoking element), then re-trap the
    // merchant overlay when it is still open underneath; otherwise
    // focus returns to the board.
    if(!wasHidden){
      try{
        if(typeof getFocusTrapState === "function" && typeof releaseFocus === "function"){
          var st = getFocusTrapState();
          if(st && st.active && st.overlayId === "relicOfferOverlay"){
            releaseFocus();
            var merchantStillOpen = false;
            try{ merchantStillOpen = (typeof merchantOpen !== "undefined" && !!merchantOpen); }catch(e){}
            if(merchantStillOpen){
              var mEl = null;
              try{ mEl = document.getElementById("merchantOverlay"); }catch(e){}
              if(mEl && typeof trapFocus === "function") trapFocus(mEl);
            } else if(typeof focusEl === "function"){
              var gameEl = null;
              try{ gameEl = document.getElementById("game"); }catch(e){}
              if(gameEl) focusEl(gameEl);
            }
          }
        }
      }catch(e){}
    }
    return;
  }
  if(overlay.classList) overlay.classList.remove("hidden");
  // MC-136: a fresh offer resets the selection cursor to Keep Build
  // (the safe default) BEFORE the list renders — a stale cursor from
  // the previous offer must never confirm a replacement the player
  // did not pick, not even for one paint.
  if(wasHidden) __relicOfferSel = -1;
  var incoming = (typeof getRelic === "function") ? getRelic(offer.id) : null;
  var incEl = null;
  try{ incEl = document.getElementById("relicOfferIncoming"); }catch(e){}
  if(incEl){
    var incVal = (typeof relicValue === "function") ? relicValue(offer.id) : 0;
    if(offer.unidentified){
      incEl.textContent = "A strange relic is offered — its true nature is hidden until you take it. (Value unknown)" +
        ((offer.source === "merchant" && offer.escrow) ? " " + offer.price + " gold held: paid only if you take it." : "");
    } else {
      incEl.textContent = "Offered: " + (incoming ? incoming.name : offer.id) + " — " + (incoming ? incoming.desc : "") + " (value " + incVal.toFixed(1) + ")" +
        ((offer.source === "merchant" && offer.escrow) ? " — " + offer.price + " gold held: paid only if you take it; decline and the offer is gone, your gold stays with you." :
         (offer.source === "merchant" ? " — you paid " + offer.price + " gold for it; the purchase is final." : ""));
    }
  }
  var listEl = null;
  try{ listEl = document.getElementById("relicOfferList"); }catch(e){}
  if(listEl){
    var carried = (player.relics || []).slice();
    // MC-124: unidentified carried relics stay hidden here, exactly as
    // in the inventory (screens.js showInventory) — name, desc and
    // measured value are all concealed, not just the name.
    var hiddenCarried = (player.unidentifiedRelics || []).slice();
    var lines = [];
    for(var i = 0; i < carried.length; i++){
      if(hiddenCarried.indexOf(carried[i]) !== -1){
        lines.push((i + 1) + ". Strange Relic (unidentified) — its nature is hidden. (value unknown)");
        continue;
      }
      var r = (typeof getRelic === "function") ? getRelic(carried[i]) : null;
      var v = (typeof relicValue === "function") ? relicValue(carried[i]) : 0;
      lines.push((i + 1) + ". " + (r ? r.name : carried[i]) + " — " + (r ? r.desc : "") + " (value " + v.toFixed(1) + ")");
    }
    // Clear the previous buttons (real DOM) or text (stub DOM).
    try{ listEl.innerHTML = ""; }catch(e){}
    if(typeof listEl.appendChild === "function" && typeof document.createElement === "function"){
      for(var j = 0; j < carried.length; j++){
        (function(idx, rid){
          var btn = document.createElement("button");
          // MC-136: the selection cursor — the option the arrow keys /
          // D-pad sit on, confirmed by Enter / A. Marked with a "▶ "
          // prefix and a "selected" class (same marker the merchant
          // uses), so a controller-only player can see which relic
          // they are about to give up.
          var _sel = (typeof __relicOfferSel === "number") ? __relicOfferSel : -1;
          btn.textContent = (idx === _sel ? "▶ " : "") + lines[idx] + " — replace";
          if(btn.classList && btn.classList.add){
            btn.classList.add("bigbtn");
            if(idx === _sel) btn.classList.add("selected");
          }
          btn.addEventListener("click", function(){
            if(typeof dispatchAction === "function")
              dispatchAction("relicOffer", { action:"replace", replaceId:rid });
          });
          listEl.appendChild(btn);
        })(j, carried[j]);
      }
    } else {
      listEl.textContent = lines.join("\n");
    }
  }
  // MC-136: the Keep Build button carries the cursor too (it is
  // option -1, the default). Its label always shows the marker when
  // selected, so the choice is visible without counting buttons.
  try{
    var _kb2 = document.getElementById("relicOfferKeepBtn");
    if(_kb2){
      var _sel2 = (typeof __relicOfferSel === "number") ? __relicOfferSel : -1;
      _kb2.textContent = (_sel2 === -1 ? "▶ " : "") + "Keep my build (0)";
      if(_kb2.classList && _kb2.classList.toggle) _kb2.classList.toggle("selected", _sel2 === -1);
    }
  }catch(e){}
  // MC-125: hidden -> visible transition only — trap Tab inside the
  // offer, focus Keep Build (the safe default), and announce the
  // decision assertively so a screen-reader user knows play is
  // waiting on this choice.
  if(wasHidden){
    try{ if(typeof trapFocus === "function") trapFocus(overlay); }catch(e){}
    try{
      var kb = document.getElementById("relicOfferKeepBtn");
      if(kb && typeof focusEl === "function") focusEl(kb);
    }catch(e){}
    // MC-125 live finding §6: focusing Keep Build scrolls the card to
    // its bottom in a real browser (content ~925px vs a ~560px cap),
    // hiding the title, the offered-relic line and the first replace
    // buttons from mouse users. Reset the card to the top AFTER
    // focusing — focus itself stays on Keep Build.
    try{
      var card = (overlay && typeof overlay.querySelector === "function")
        ? overlay.querySelector(".card") : null;
      if(card) card.scrollTop = 0;
    }catch(e){}
    try{
      if(typeof announce === "function"){
        var aName = (offer.unidentified || !incoming) ? "a strange relic" : "the " + incoming.name;
        announce("A relic is offered: " + aName + ". Your satchel is full — choose a relic to give up for it, or keep your build.", "assertive");
      }
    }catch(e){}
  }
}

// Wire the overlay's Keep Build button (the replace buttons are built
// per-offer by renderRelicOfferOverlay). Called once at load; guarded
// like wireMerchantButtons.
function wireRelicOfferButtons(){
  var el = null;
  try{ el = document.getElementById("relicOfferKeepBtn"); }catch(e){}
  if(el && el.addEventListener) el.addEventListener("click", function(){
    if(typeof dispatchAction === "function") dispatchAction("relicOffer", { action:"reject" });
  });
}
wireRelicOfferButtons();

function renderMerchantOverlay(){
  var goldEl = document.getElementById("merchantGold");
  if(goldEl) goldEl.textContent = gold;
  // MC-073: the re-roll button states its cost AND its effect up
  // front, so the player never pays for a mystery — "new offers" is
  // the promise, and buildRerollStock guarantees it.
  try{
    var rb = document.getElementById("merchantRerollBtn");
    if(rb && typeof floorNum === "number")
      rb.textContent = "Re-roll wares (" + (10 + floorNum * 2) + " gold — new offers)";
  }catch(e){}
  var stockEl = document.getElementById("merchantStock");
  if(!stockEl) return;
  if(!merchant || !merchant.stock){
    stockEl.textContent = "No wares on this floor.";
    return;
  }
  var lines = merchant.stock.map(function(entry, i){
    // MC-136: the selection cursor — the slot the arrow keys / D-pad
    // sit on, bought by Enter / A. Same "▶ " marker as the relic
    // offer, so the selected ware is visible in the text stock list.
    var _mark = (typeof __merchantSel === "number" && __merchantSel === i) ? "▶ " : "";
    if(!entry) return _mark + (i + 1) + ". — sold out —";
    if(entry.sold) return _mark + (i + 1) + ". " + entry.name + " — SOLD";
    var line = _mark + (i + 1) + ". " + entry.name + " — " + entry.price + " gold — " + entry.desc;
    // MC-122: a weapon offer shows the tactical comparison against
    // what the hero carries — names, specials and the shared utility
    // value on both sides — so the choice is intentional, not a raw
    // attack number alone.
    if(entry.type === "weapon" && typeof entry.idx === "number"
       && WEAPONS[entry.idx] && typeof player !== "undefined" && player
       && WEAPONS[player.weaponIdx]
       && typeof weaponValueOrAtk === "function"
       && typeof weaponSpecialText === "function"){
      var _cur = WEAPONS[player.weaponIdx], _off = WEAPONS[entry.idx];
      var _cv = weaponValueOrAtk(player.weaponIdx), _ov = weaponValueOrAtk(entry.idx);
      line += " Your " + _cur.name + " (Attack " + _cur.atk + ", " + weaponSpecialText(player.weaponIdx) +
        ") rates " + _cv.toFixed(1) + "; this one (Attack " + _off.atk + ", " + weaponSpecialText(entry.idx) +
        ") rates " + _ov.toFixed(1) + " — " + (_ov > _cv ? "an upgrade" : "no upgrade");
    }
    return line;
  });
  // MC-123: pre-purchase disclosure — while the satchel is full, the
  // Mystery Relic is an escrow purchase, stated before the player
  // commits any gold.
  try{
    if(merchant.stock[2] && !merchant.stock[2].sold
       && typeof player !== "undefined" && player
       && typeof RELIC_MAX === "number"
       && (player.relics || []).length >= RELIC_MAX){
      lines.push("Your satchel is full (8 of 8): the Mystery Relic is held, not sold outright — you pay its price only if you take it; declining forfeits this offer, not your gold.");
    }
  }catch(e){}
  stockEl.textContent = lines.join("\n");
  // MC-136: mirror the cursor onto the Buy buttons (the "selected"
  // class), so the focused ware is visible both in the list and on
  // the buttons a mouse/touch player reads.
  try{
    for(var _bi = 0; _bi < 3; _bi++){
      var _bb = document.getElementById("merchantBuy" + _bi);
      if(_bb && _bb.classList && _bb.classList.toggle)
        _bb.classList.toggle("selected", __merchantSel === _bi);
    }
  }catch(e){}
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
