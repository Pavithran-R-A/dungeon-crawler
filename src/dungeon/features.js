/* src/dungeon/features.js — WS-5 (Phase 3)
 * Dungeon features: traps, secret rooms, elites, merchant placement,
 * consumables (Bomb / Bandage / Smoke).
 *
 * Globals defined: traps, secretRoom, merchant, merchantOpen,
 *   TRAP_KINDS, TRAP_GLYPH, trapDamage, trapAt, triggerTrap, placeTraps,
 *   placeSecretRoom, checkSecretRoomEntry, makeElite, markElite,
 *   placeElites, onEliteKilled, damageEnemy, placeMerchant, merchantAt,
 *   isMerchantAdjacent, useBomb, useBandage, useSmoke,
 *   spawnConsumableLoot, CONSUMABLE_KEYS
 * Globals used: RNG, rnd, choice, dist, floorNum, grid, player, enemies,
 *   items, stairs, gameState, turnCount, gold, kills, isFloor, enemyAt,
 *   itemAt, logMsg, addFloat, updateHUD, sfx, loseGame, winGame,
 *   endTurn, buildMerchantStock (progression/economy.js),
 *   grantRelic (progression/relics.js, WS-4 — optional at call time),
 *   openMerchant / closeMerchant (progression/economy.js)
 *
 * Load order (coordinator registers): after src/dungeon/pathfinding.js,
 * before src/combat/enemies.js is NOT required — this module only uses
 * makeEnemy-shaped objects, never calls makeEnemy. It must load after
 * src/core/state.js (isFloor/enemyAt/itemAt) and src/core/rng.js.
 * All gameplay randomness flows through the seeded RNG (G02).
 */
"use strict";

/* ================= Feature state ================= */
// Reset per floor in genFloorAttempt (patch spec §1); reset per run in
// resetRun (patch spec §4). Merchant/secret/trap state is floor-scoped;
// player.consumables is run-scoped and lives on `player`.
var traps = [];          // {x, y, kind, armed, triggered}
var secretRoom = null;   // {x, y, w, h, cx, cy, found} | null
var merchant = null;     // {x, y, stock} | null (see economy.js)
var merchantOpen = false;

/* ================= Traps ================= */
// Three kinds (design §1). A trap is invisible until it fires: it deals
// its damage the first time the hero steps on it, is then disarmed, and
// its glyph is drawn from then on (renderer patch, spec §5).
var TRAP_KINDS = ["spike", "poison", "dart"];
var TRAP_GLYPH = { spike: "▲", poison: "☠", dart: "➶" };
// Phase 5 WS-4: sprite ids for the renderer (src/presentation/
// sprites-items.js). TRAP_GLYPH is retained as data only — deprecated,
// never rendered after the WS-5 renderer migration.
var TRAP_SPRITE = { spike: "trap-spike", poison: "trap-poison", dart: "trap-dart" };
// Base damage per kind; floorNum is added so traps stay threatening
// deeper down. A small seeded rnd() spread keeps runs from feeling flat.
function trapDamage(kind){
  var base = (kind === "spike") ? rnd(3, 5) : (kind === "poison") ? rnd(2, 4) : rnd(2, 4);
  return base + floorNum;
}
function trapAt(x, y){
  for(var i = 0; i < traps.length; i++)
    if(traps[i].x === x && traps[i].y === y) return traps[i];
  return null;
}
function triggerTrap(t){
  if(!t || !t.armed) return;
  t.armed = false;
  t.triggered = true;
  var dmg = trapDamage(t.kind);
  // Phase 4 WS-1: record the trap as the last damage source, and count
  // the damage taken. Set BEFORE the lethal check so a killing trap is
  // attributed to the trap, not to an earlier enemy hit.
  if(typeof runStats !== "undefined" && runStats){
    runStats.lastDamageSource = { kind:"trap",
      name:(typeof trapDisplayName === "function") ? trapDisplayName(t.kind) : "Trap",
      type:"trap", boss:false };
  }
  if(typeof bumpStat === "function") bumpStat("damageTaken", dmg);
  player.hp -= dmg;
  player.flash = 1;
  addFloat(player.x, player.y, "-" + dmg, "#ff6b4a");
  if(typeof sfx !== "undefined" && sfx.hurt) sfx.hurt();
  // Phase 6 WS-2: trap on trap trigger. triggerTrap runs once per
  // armed trap (armed guards re-trigger), so this fires exactly once.
  if(typeof sfx !== "undefined" && typeof sfx.trap === "function") sfx.trap();
  if(t.kind === "spike") logMsg("Spikes shoot up from the floor! You take " + dmg + " damage.");
  else if(t.kind === "poison") logMsg("A poison dart hisses out of the wall! You take " + dmg + " damage.");
  else logMsg("A dart trap fires! You take " + dmg + " damage.");
  if(player.hp <= 0){ player.hp = 0; loseGame(); }
  updateHUD();
}

// Place 2–6 traps (scaling with depth) on free floor tiles inside rooms.
// Never on the player spawn, the stairs, an enemy, an item, or another
// trap. Traps never block movement, so validateFloor() stays green.
function placeTraps(gridArg, rooms, floorNumArg){
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  var n = Math.min(6, 2 + Math.floor(f / 2));
  for(var placed = 0, tries = 0; placed < n && tries < 200; tries++){
    var r = choice(rooms);
    var x = rnd(r.x, r.x + r.w - 1), y = rnd(r.y, r.y + r.h - 1);
    if(!isFloor(x, y)) continue;
    if(dist(x, y, player.x, player.y) < 2) continue;
    if(stairs && x === stairs.x && y === stairs.y) continue;
    if(enemyAt(x, y) || itemAt(x, y) || trapAt(x, y)) continue;
    traps.push({ x: x, y: y, kind: choice(TRAP_KINDS), armed: true, triggered: false });
    placed++;
  }
  return traps.length;
}

/* ================= Secret rooms ================= */
// 0–1 per floor (design §1: "1 per floor max"). A secret room is an
// ordinary generated room (not the start room, not the stairs room)
// flagged as secret, with bonus loot stashed inside. The first time the
// hero steps inside, the "hidden cache" log fires once.
function placeSecretRoom(rooms, floorNumArg){
  secretRoom = null;
  if(!rooms || rooms.length < 3) return null;
  if(RNG.next() >= 0.5) return null; // 50% of floors have no secret room
  var start = rooms[0];
  var far = rooms[0], farD = -1;
  rooms.forEach(function(r){
    var d = dist(start.cx, start.cy, r.cx, r.cy);
    if(d > farD){ farD = d; far = r; }
  });
  var candidates = rooms.filter(function(r){ return r !== start && r !== far; });
  if(!candidates.length) return null;
  var room = choice(candidates);
  secretRoom = { x: room.x, y: room.y, w: room.w, h: room.h,
                 cx: room.cx, cy: room.cy, found: false };
  // Bonus loot inside the cache: gold + a potion or a consumable.
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  var lootPlaced = 0;
  for(var tries = 0; tries < 60 && lootPlaced < 2; tries++){
    var lx = rnd(room.x, room.x + room.w - 1), ly = rnd(room.y, room.y + room.h - 1);
    if(!isFloor(lx, ly)) continue;
    if(dist(lx, ly, player.x, player.y) < 1) continue;
    if(stairs && lx === stairs.x && ly === stairs.y) continue;
    if(enemyAt(lx, ly) || itemAt(lx, ly) || trapAt(lx, ly)) continue;
    if(lootPlaced === 0){
      items.push({ kind: "gold", x: lx, y: ly, amt: rnd(15, 30) + f * 5 });
    } else {
      if(RNG.next() < 0.5) items.push({ kind: "potion", x: lx, y: ly });
      else items.push({ kind: "consumable", sub: choice(["bomb", "bandage", "smoke"]), x: lx, y: ly });
    }
    lootPlaced++;
  }
  return secretRoom;
}
function checkSecretRoomEntry(){
  if(!secretRoom || secretRoom.found) return false;
  if(player.x >= secretRoom.x && player.x < secretRoom.x + secretRoom.w &&
     player.y >= secretRoom.y && player.y < secretRoom.y + secretRoom.h){
    secretRoom.found = true;
    // Phase 6 WS-2: secret on secret-room reveal. This is the single
    // reveal point (the found flag gates re-entry), so it fires
    // exactly once per room.
    if(typeof sfx !== "undefined" && typeof sfx.secret === "function") sfx.secret();
    logMsg("You found a hidden cache! Extra loot stashed in this room.");
    return true;
  }
  return false;
}

/* ================= Elites ================= */
// Elite flag (design §1): 2× hp, +2 atk, drops a relic + bonus gold.
// Relics come from WS-4 (src/progression/relics.js) through the
// grantRelic(source) hook: grantRelic("elite") must return the granted
// relic object (or null). This module never duplicates WS-4's relic
// table; when the hook is not yet wired (pre-integration), the elite
// still drops its bonus gold and the log says so honestly.
function makeElite(e){
  if(!e || e.elite) return e;
  e.elite = true;
  e.maxhp = e.maxhp * 2;
  e.hp = e.maxhp;
  e.atk = e.atk + 2;
  e.name = "Elite " + e.name;
  return e;
}
function markElite(e){ return makeElite(e); } // alias used by the patch spec

// 1–2 elites per floor from floor 3 (design §1). Bosses are never elites.
function placeElites(floorNumArg){
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  if(f < 3) return 0;
  var pool = enemies.filter(function(e){ return !e.boss; });
  if(!pool.length) return 0;
  var n = Math.min(pool.length, RNG.next() < 0.5 ? 1 : 2);
  var made = 0;
  while(made < n && pool.length){
    var idx = Math.floor(RNG.next() * pool.length);
    makeElite(pool.splice(idx, 1)[0]);
    made++;
  }
  return made;
}

// Elite kill hook — called from the playerAttack kill path (patch spec
// §2). Awards bonus gold and, when WS-4's hook exists, a relic.
function onEliteKilled(e){
  var bonus = rnd(10, 20) + floorNum * 5;
  gold += bonus;
  // Phase 8 F-1: the elite bonus purse is gold earned — the live gold
  // total already counted it but runStats.goldEarned did not (WS-4:
  // 35,968 gold undercounted in 79/100 live attempts; the 500-gold
  // achievement reads goldEarned). Mirror the gold-pickup path.
  if(typeof bumpStat === "function") bumpStat("goldEarned", bonus);
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("gold");
  // Phase 6 WS-2: coin on gold gain (elite bonus purse).
  if(typeof sfx !== "undefined" && typeof sfx.coin === "function") sfx.coin();
  var relic = null;
  if(typeof grantRelic === "function") relic = grantRelic("elite");
  if(relic){
    logMsg("The " + e.name + " drops a relic: " + relic.name + "! (+" + bonus + " gold)");
  } else {
    logMsg("The " + e.name + " drops bonus gold (+" + bonus + "). Its relic crumbles to dust.");
  }
  return bonus;
}

// Shared damage path for consumable (and future) sources: applies damage,
// floats, and the full kill sequence through resolveKill (combat.js) —
// the one authoritative death-resolution pipeline (MC-069). Previously
// this function inlined its own copy of the kill sequence (35% potion
// drops, no Acolyte heal); it now delegates, so bomb kills pay exactly
// what bump / pierce / blast kills pay.
// Phase 8 WS-5 (D-8.3a): a bomb kill runs through the SAME
// onEnemyDeath death-effect pipeline as a bump/pierce kill — the bomb
// path previously skipped it, so a bomb-killed Volatile Wisp never
// exploded and a bomb-killed Brood Slime never split, while bump-killed
// ones did (verified on the 31286b3 base: wisp-bomb left the hero at
// full HP, splitter-bomb left 0 enemies). The call sits inside
// resolveKill, right after the splice, exactly where playerAttack puts
// it, and the same two guards follow it: a blast inside onEnemyDeath
// may have descended/won the run (blast-killed boss) or killed the hero
// (blast vs a low-HP hero), so nothing further is paid or descended in
// that case.
function damageEnemy(e, dmg, label){
  if(!e || enemies.indexOf(e) === -1) return false;
  if(gameState !== "playing") return false;
  var floorAtStart = floorNum;
  e.hp -= dmg;
  e.flash = 1;
  addFloat(e.x, e.y, "-" + dmg, "#ffd166");
  if(e.hp > 0){
    logMsg(label + " (" + e.hp + "/" + e.maxhp + " HP left)");
    return false;
  }
  // MC-069: the whole kill sequence lives in resolveKill (combat.js)
  // — one pipeline for every kill path. The bomb path previously paid
  // 35% potion drops and no Acolyte heal; it now pays the unified 40%
  // + heal + kill cue. A bomb finishing a boss must descend (floors
  // 5/10/15/20) or win (floor 25) like a bump kill — winGame() here
  // would wrongly end the run on every boss floor.
  if(typeof resolveKill === "function"){
    var dk = resolveKill(e, e.x, e.y, {killText:label + " — the " + e.name + " is slain!"});
    if(dk.ended) return true;
    if(dk.bossKilled){
      if(typeof onBossKilled === "function") onBossKilled();
      else winGame();
    }
    return true;
  }
  // Partial harness boot without combat.js: the enemy is dead
  // regardless — remove it and count the kill, but no rewards can be
  // paid without the pipeline.
  var dropX = e.x, dropY = e.y;
  enemies.splice(enemies.indexOf(e), 1);
  kills++;
  if(typeof onEnemyDeath === "function") onEnemyDeath(e, dropX, dropY);
  if(floorNum !== floorAtStart || gameState !== "playing") return true;
  var dmgLoot = rnd(2, 9);
  if(typeof goldMult === "function") dmgLoot = Math.round(dmgLoot * goldMult());
  if(typeof getGoldMult === "function") dmgLoot = Math.round(dmgLoot * getGoldMult());
  var loot = dmgLoot;
  gold += loot;
  if(typeof bumpStat === "function") bumpStat("goldEarned", loot);
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("kill");
  if(typeof sfx !== "undefined" && sfx.kill) sfx.kill();
  logMsg(label + " — the " + e.name + " is slain! (+" + loot + " gold)");
  if(!e.boss && RNG.next() < 0.35 * (typeof potionDropMult === "function" ? potionDropMult() : 1) && !itemAt(dropX, dropY)){
    items.push({ kind: "potion", x: dropX, y: dropY });
    logMsg("The " + e.name + " dropped a potion!");
  }
  if(e.elite){
    onEliteKilled(e);
    if(typeof bumpStat === "function") bumpStat("eliteKills", 1);
    if(typeof fireAchievementEvent === "function") fireAchievementEvent("eliteKill");
  }
  if(e.boss){
    if(typeof bumpStat === "function") bumpStat("bossesSlain", 1);
    if(typeof fireAchievementEvent === "function") fireAchievementEvent("bossKill");
    if(typeof onBossKilled === "function") onBossKilled();
    else winGame();
  }
  return true;
}

/* ================= Merchant placement ================= */
// Merchant spawn floors (design §1). The stock itself is built by
// economy.js (buildMerchantStock); this module only places the NPC.
function placeMerchant(rooms, floorNumArg){
  merchant = null;
  var f = (typeof floorNumArg === "number") ? floorNumArg : floorNum;
  if(typeof MERCHANT_FLOORS !== "undefined" && MERCHANT_FLOORS.indexOf(f) === -1) return null;
  if(!rooms || rooms.length < 2) return null;
  var start = rooms[0];
  var candidates = rooms.filter(function(r){ return r !== start; });
  if(!candidates.length) return null;
  // WS-2 (Phase 8): a merchant tile must be a free floor tile — never
  // the player spawn, stairs, an enemy, an item, or a trap. Shared by
  // the room scan and the row-major fallback below.
  function merchantTileOk(x, y){
    if(!isFloor(x, y)) return false;
    if(x === player.x && y === player.y) return false;
    if(stairs && x === stairs.x && y === stairs.y) return false;
    if(enemyAt(x, y) || itemAt(x, y) || trapAt(x, y)) return false;
    return true;
  }
  function scanRoom(room){
    // Prefer the room centre; scan the room for a free tile if taken.
    var spots = [{ x: room.cx, y: room.cy }];
    for(var y = room.y; y < room.y + room.h; y++)
      for(var x = room.x; x < room.x + room.w; x++)
        spots.push({ x: x, y: y });
    for(var i = 0; i < spots.length; i++){
      if(merchantTileOk(spots[i].x, spots[i].y)) return spots[i];
    }
    return null;
  }
  // MC9 Step 1 (P3): prefer the stairs room — the bot (and a beelining
  // human) always ends the floor at the stairs, so a merchant there is
  // actually encountered (v1.0 reached it in only 27/136 F3 visits
  // when it sat in a random room). Prefer a tile adjacent to the
  // stairs itself, then any free tile in the stairs room; fall back
  // to the old random-room behaviour below.
  var placed = null;
  var stairsRoom = null;
  if(typeof stairs !== "undefined" && stairs){
    for(var ri = 0; ri < rooms.length; ri++){
      var rr = rooms[ri];
      if(stairs.x >= rr.x && stairs.x < rr.x + rr.w && stairs.y >= rr.y && stairs.y < rr.y + rr.h){ stairsRoom = rr; break; }
    }
  }
  if(stairsRoom){
    var adj = [{x:stairs.x+1,y:stairs.y},{x:stairs.x-1,y:stairs.y},{x:stairs.x,y:stairs.y+1},{x:stairs.x,y:stairs.y-1}];
    for(var ai = 0; ai < adj.length; ai++) if(merchantTileOk(adj[ai].x, adj[ai].y)){ placed = adj[ai]; break; }
    if(!placed) placed = scanRoom(stairsRoom);
  }
  // Try every candidate room (seeded order), not a single chosen room:
  // on crowded deep floors the one picked room can be full while free
  // tiles exist elsewhere — WS-2 found the merchant missing on 27/2000
  // merchant-floor cases despite 21+ free tiles on the floor.
  var remaining = candidates.slice();
  while(!placed && remaining.length){
    var ridx = Math.floor(RNG.next() * remaining.length);
    placed = scanRoom(remaining.splice(ridx, 1)[0]);
  }
  // Deterministic fallback: first free floor tile in row-major order,
  // so a merchant floor has a merchant whenever any free tile exists.
  if(!placed){
    for(var yy = 0; yy < ROWS && !placed; yy++)
      for(var xx = 0; xx < COLS; xx++)
        if(merchantTileOk(xx, yy)){ placed = { x: xx, y: yy }; break; }
  }
  if(!placed) return null;
  var stock = (typeof buildMerchantStock === "function") ? buildMerchantStock(f) : [];
  merchant = { x: placed.x, y: placed.y, stock: stock };
  logMsg("A wandering merchant has set up shop on this floor. (Walk up and press M)");
  return merchant;
}
function merchantAt(x, y){
  return (merchant && merchant.x === x && merchant.y === y) ? merchant : null;
}
function isMerchantAdjacent(){
  return !!merchant && dist(player.x, player.y, merchant.x, merchant.y) === 1;
}

/* ================= Consumables ================= */
// Counts live on player.consumables = {bomb, bandage, smoke} (state.js
// patch, spec §4). Keys: B bomb, N bandage, V smoke (input.js patch,
// spec §3). Each use costs one turn (endTurn), exactly like drinking a
// potion; a use with no valid target spends nothing.
var CONSUMABLE_KEYS = { bomb: "B", bandage: "N", smoke: "V" };
var CONSUMABLE_NAMES = { bomb: "Bomb", bandage: "Bandage", smoke: "Smoke Bomb" };

function useBomb(){
  if(gameState !== "playing") return false;
  if(!player.consumables || (player.consumables.bomb | 0) <= 0){
    logMsg("No bombs left."); return false;
  }
  var targets = enemies.filter(function(e){ return dist(e.x, e.y, player.x, player.y) === 1; });
  if(!targets.length){ logMsg("No enemy is close enough to bomb."); return false; }
  player.consumables.bomb--;
  if(typeof sfx !== "undefined" && sfx.hit) sfx.hit();
  logMsg("You hurl a bomb! It blasts every adjacent enemy for 8 damage.");
  // Phase 8 WS-5 (D-8.3a): stop at the first kill that ends the run — a
  // bomb-killed boss descends/wins inside damageEnemy, and a
  // bomb-triggered blast can kill the hero; the remaining targets are
  // stale (new floor) or must not be processed on a dead run.
  targets.slice().forEach(function(e){
    if(gameState !== "playing") return;
    damageEnemy(e, 8, "The bomb blasts the " + e.name);
  });
  updateHUD();
  endTurn();
  return true;
}

function useBandage(){
  if(gameState !== "playing") return false;
  if(!player.consumables || (player.consumables.bandage | 0) <= 0){
    logMsg("No bandages left."); return false;
  }
  if(player.hp >= player.maxhp){ logMsg("You are already at full health."); return false; }
  player.consumables.bandage--;
  var healed = Math.min(player.maxhp - player.hp, 8);
  player.hp += healed;
  addFloat(player.x, player.y, "+" + healed, "#8be08b");
  if(typeof sfx !== "undefined" && sfx.potion) sfx.potion();
  logMsg("You bind your wounds with a bandage and recover " + healed + " HP.");
  updateHUD();
  endTurn();
  return true;
}

function useSmoke(){
  if(gameState !== "playing") return false;
  if(!player.consumables || (player.consumables.smoke | 0) <= 0){
    logMsg("No smoke bombs left."); return false;
  }
  var targets = enemies.filter(function(e){
    return dist(e.x, e.y, player.x, player.y) === 1 && e.alerted;
  });
  if(!targets.length){ logMsg("No alerted enemy is close enough to lose in the smoke."); return false; }
  player.consumables.smoke--;
  // De-alert + lose track for one turn: enemyTurn (patch spec §2) skips
  // an enemy while turnCount <= e.smokeUntil, so the smoke actually buys
  // a turn instead of being undone by the d<=12 re-alert at once.
  targets.forEach(function(e){ e.alerted = false; e.smokeUntil = turnCount + 1; });
  logMsg("You vanish in a puff of smoke — nearby enemies lose track of you!");
  updateHUD();
  endTurn();
  return true;
}

// Consumable loot: ~60% of floors stash one consumable item (bomb /
// bandage / smoke) on a free room tile. Picked up by the tryMove patch
// (spec §2), which increments player.consumables[sub].
function spawnConsumableLoot(rooms, floorNumArg){
  if(RNG.next() >= 0.6) return null;
  if(!rooms || !rooms.length) return null;
  for(var tries = 0; tries < 60; tries++){
    var r = choice(rooms);
    var x = rnd(r.x, r.x + r.w - 1), y = rnd(r.y, r.y + r.h - 1);
    if(!isFloor(x, y)) continue;
    if(x === player.x && y === player.y) continue;
    if(stairs && x === stairs.x && y === stairs.y) continue;
    if(enemyAt(x, y) || itemAt(x, y) || trapAt(x, y)) continue;
    // WS-2 (Phase 8): spawnConsumableLoot runs AFTER placeMerchant, so
    // the merchant tile must be excluded here or the consumable lands
    // on the merchant — unpickable, since the player can never step
    // onto the merchant tile (bumping opens the shop instead).
    if(typeof merchantAt === "function" && merchantAt(x, y)) continue;
    var sub = choice(["bomb", "bandage", "smoke"]);
    var it = { kind: "consumable", sub: sub, x: x, y: y };
    items.push(it);
    return it;
  }
  return null;
}
