# PHASE 3 — WS-3 (Enemies & Bosses) PATCH SPEC

Owner: WS-3. Files owned: `src/combat/enemies.js` (expanded in place),
`src/combat/bosses.js` (new). This spec is the ONLY way the shared files
below change. The coordinator applies the patches in dependency order
(WS-1 → WS-4 → WS-2/WS-3 → WS-5 → WS-6); WS-1's patches land first,
so `LAST_FLOOR = 25`, `getBiomeForFloor(f)` and `BOSS_FLOORS`-aware
stairs/`validateFloor` handling are assumed present when these patches
apply. Where a WS-1 symbol is referenced, a safe fallback is included
so the patch also applies cleanly on the pre-WS-1 base.

**Test note:** `tests/harness/mc-phase3-ws3.cjs` extracts the two fenced
`PATCH-CODE` blocks below verbatim from this file and evaluates them in
the vm sandbox, so the behavior tests prove THIS exact code. If you edit
a block, the harness tests the edited version — keep spec and tests in
sync by editing here only.

## 0. Load-order entry (coordinator only — do NOT edit by hand here)

Add ONE entry to `src/load-order.json` AND the matching `<script>` tag
in `app/index.html`, in this exact position:

- `"src/combat/bosses.js"` — immediately AFTER `"src/combat/enemies.js"`
  and BEFORE `"src/combat/combat.js"` (bosses.js defines only `makeBoss`
  + tables; it needs no other module, but combat.js's patched boss branch
  reads the fields it sets, so it must load before combat.js).

`src/combat/enemies.js` is already in load-order.json — no change needed.

## 1. `src/combat/combat.js` — patch A: `playerAttack()` (full replacement)

Anchor (exact current text, lines ~15–35 of combat.js): the whole
`playerAttack(e){...}` function, from `function playerAttack(e){` through
its closing `}` just before `function enemyDamagePlayer`.

Replace with:

<!-- PATCH-CODE: combat.js:playerAttack -->
```js
function playerAttack(e){
  var raw = WEAPONS[player.weaponIdx].atk + rnd(0,2);
  // WS-3 shielder (Aegis Wight): flat armor soaks damage, minimum 1.
  var dmg = Math.max(1, raw - (e.armor || 0));
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg, "#ffd166");
  sfx.hit();
  if(e.hp <= 0){
    var dropX = e.x, dropY = e.y;
    enemies.splice(enemies.indexOf(e),1);
    kills++;
    // WS-3 splitter / exploder death effects (src/combat/enemies.js).
    // Called AFTER the splice so the dead enemy's tile is free for
    // splitter children.
    onEnemyDeath(e, dropX, dropY);
    var loot = rnd(2,9);
    gold += loot;
    sfx.kill();
    logMsg("You slew the " + e.name + "! (+" + loot + " gold)");
    if(!e.boss && RNG.next() < 0.35 && !itemAt(dropX, dropY)){
      items.push({kind:"potion", x:dropX, y:dropY});
      logMsg("The " + e.name + " dropped a potion!");
    }
    if(e.boss){ winGame(); }
  } else {
    logMsg("You hit the " + e.name + " for " + dmg + ". (" + e.hp + "/" + e.maxhp + " HP left)");
  }
}
```
<!-- /PATCH-CODE -->

Notes:
- Damage formula is unchanged for every existing enemy (`armor` is 0
  unless the type sets it; only `aegis` sets `armor: 2`).
- `onEnemyDeath` is defined in `src/combat/enemies.js` (already loaded
  before combat.js). It handles splitter spawns and exploder blasts and
  is a no-op for all other types.
- **WS-1 interaction:** the `if(e.boss){ winGame(); }` line stays as-is
  in this patch. WS-1's boss-kill-descend patch replaces it (descend on
  floors 5/10/15/20, win on 25). Coordinator: apply WS-1's replacement
  to this line AFTER applying this patch; the two patches do not
  otherwise overlap.

## 2. `src/combat/combat.js` — patch B: `enemyTurn()` (full replacement)

Anchor (exact current text): the whole `function enemyTurn(){...}`
function, from `function enemyTurn(){` to the end of the file. The bat,
slime, skeleton and Bone King branches below are VERBATIM from the
current file — only these parts change:

1. Slumber-rule fizzle message: generalized so a telegraphed NEW boss
   special fizzles with its own name instead of the king's message.
2. New `else if` branches, inserted AFTER the slime branch and BEFORE
   the final `else` (skeleton + Bone King chase):
   `archer`, `charger`, `broodslime|mite|rat|wisp|aegis` (chase group),
   `acolyte`, `molefiend`, `wraith`, `ogre`, `thief`, `cultist`,
   `sporefiend`, `guardian`, `imp`, and `e.boss && e.specialCycle`
   (the 4 new bosses).
3. No other line changes. Every alerted enemy acts or moves every turn:
   each branch either attacks, heals/summons/teleports, or steps — there
   is no idle branch. (The ogre's odd-turn "rear up" is a visible logged
   action; the guardian's wander is a move.)

Replace with:

<!-- PATCH-CODE: combat.js:enemyTurn -->
```js
function enemyTurn(){
  // iterate over a copy — enemies may die only on the player's turn, but be safe
  var list = enemies.slice();
  for(var i=0;i<list.length;i++){
    if(gameState !== "playing") return;
    var e = list[i];
    if(enemies.indexOf(e) === -1) continue;
    var d = dist(e.x, e.y, player.x, player.y);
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
        else logMsg("👑 The Bone King's BONE SHATTER fizzles as you slip away into the dark.");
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
        enemyDamagePlayer(e, spit, e.name + " spits acid at you for " + spit + ".");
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
        enemyDamagePlayer(e, e.atk, e.name + " shoots you for " + e.atk + ".");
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
        logMsg("🌿 The " + e.name + " mends the " + patient.name + " for " + healed + ".");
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
        if(burrowed) logMsg("🦡 The Molefiend burrows through the dark!");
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
        if(blinked) logMsg("👻 The Hollow Wraith blinks through the dark!");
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
        logMsg("👹 The Crypt Ogre rears up — get clear!");
      } else if(d === 1){
        enemyDamagePlayer(e, e.atk + 2, "👹 The Crypt Ogre slams you for " + (e.atk+2) + "!");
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
          logMsg("🥷 The Crypt Thief snatches " + stolen + " gold!");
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
        if(summoned) logMsg("🧙 The Ember Cultist summons a Slime Mite!");
        else stepToward(e);
      }
      else if(d <= 3 && hasLineOfSight(e) && turnCount - e.lastSpit >= 2){
        e.lastSpit = turnCount;
        enemyDamagePlayer(e, 3, e.name + " hurls a fireball at you for 3.");
      }
      else { stepToward(e); }
    }
    else if(e.type === "sporefiend"){
      // Aura: at range 1–2 its spores bite for 2 before it acts; adjacent
      // it also lands its melee hit; otherwise it closes in.
      if(d <= 2){
        enemyDamagePlayer(e, 2, "🦠 The Sporefiend's spores choke you for 2.");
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
      if(e.telegraph){
        if(d <= e.specialRange){
          e.telegraph = false;
          e.lastSpecial = turnCount;
          enemyDamagePlayer(e, e.atk + e.specialBonus, e.name + " unleashes " + e.specialName + " for " + (e.atk + e.specialBonus) + "!");
        } else {
          e.telegraph = false;
          logMsg(e.name + "'s " + e.specialName + " fizzles — you slipped out of range!");
          stepToward(e);
        }
      } else if(d <= e.specialRange && turnCount % e.specialCycle === 0){
        e.telegraph = true;
        logMsg(e.name + " gathers power — " + e.specialName + " is coming! Get out of range!");
      } else if(d === 1){
        enemyDamagePlayer(e, e.atk);
      } else {
        stepToward(e);
      }
    }
    else { // skeleton + Bone King chase
      if(d === 1){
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
          if(e.telegraph){
            e.telegraph = false;
            enemyDamagePlayer(e, e.atk + 4, "👑 The Bone King unleashes BONE SHATTER for " + (e.atk+4) + "!");
          } else if(turnCount % 4 === 0){
            e.telegraph = true;
            logMsg("👑 The Bone King raises his shattered blade — BONE SHATTER is coming! Step away!");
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
        logMsg("👑 The Bone King's BONE SHATTER fizzles — you stepped out of reach!");
        stepToward(e);
      } else {
        stepToward(e);
      }
    }
  }
}
```
<!-- /PATCH-CODE -->

## 3. `src/dungeon/generation.js` — patch C: boss-floor spawn

Anchor (exact current text in `genFloorAttempt()`):

```js
  // Enemies — numbers and strength rise each floor
  if(floorNum === LAST_FLOOR){
    var bossPos = {x:far.cx, y:far.cy};
    // Single-room edge: the farthest room IS the start room, so the boss
    // would spawn on the player's tile — unhittable (bumping needs an
    // adjacent tile) and never attacking (its distance is 0, never 1).
    // Shift it one tile, mirroring the stairs shift above; centre+1 is
    // always inside the room (width >= 4).
    if(bossPos.x === player.x && bossPos.y === player.y) bossPos.x += 1;
    enemies.push(makeEnemy("king", bossPos.x, bossPos.y));
    var nBoss = 3;
    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(makeEnemy(choice(["skeleton","bat","slime"]), bp.x, bp.y)); }
  } else {
```

Replace with (only the boss selection and the minion pick change; the
single-room shift and the `} else {` line are unchanged):

```js
  // Enemies — numbers and strength rise each floor
  // WS-3: biome id for spawn weights (WS-1 getBiomeForFloor; "mossy"
  // fallback so this patch also applies on the pre-WS-1 base).
  var biomeId = (typeof getBiomeForFloor === "function") ? getBiomeForFloor(floorNum).id : "mossy";
  if(BOSS_FLOORS.indexOf(floorNum) !== -1){
    var bossPos = {x:far.cx, y:far.cy};
    // Single-room edge: the farthest room IS the start room, so the boss
    // would spawn on the player's tile — unhittable (bumping needs an
    // adjacent tile) and never attacking (its distance is 0, never 1).
    // Shift it one tile, mirroring the stairs shift above; centre+1 is
    // always inside the room (width >= 4).
    if(bossPos.x === player.x && bossPos.y === player.y) bossPos.x += 1;
    if(floorNum === 5){
      enemies.push(makeEnemy("king", bossPos.x, bossPos.y));
    } else {
      enemies.push(makeBoss(floorNum, bossPos.x, bossPos.y));
    }
    var nBoss = 3;
    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(makeEnemy(pickSpawnType(biomeId, floorNum), bp.x, bp.y)); }
  } else {
```

Notes:
- `BOSS_FLOORS` is defined in `src/combat/bosses.js` (load-order entry
  in §0). Floor 5 keeps the Bone King via `makeEnemy("king")`.
- Boss-floor minions are biome-weighted ordinary spawns (3, as before).
- **WS-1 interaction:** the `stairs = ...` line above this block and
  `validateFloor()`'s stairs/boss checks are WS-1's — this patch does
  not touch them. Coordinator: WS-1 must make `validateFloor()` accept
  boss floors 10/15/20 (stairs null, boss present) or generation will
  fail validation on those floors. `validateFloor()`'s existing boss
  check (`enemies[bi].boss`) is already generic — only its message says
  "Bone King".

## 4. `src/dungeon/generation.js` — patch D: ordinary-floor spawns

Anchor (exact current text in `genFloorAttempt()`, inside the `else`
branch of patch C):

```js
    var base = 2 + floorNum*2; // 4,6,8,10 at full strength
    var n = floorNum <= 2 ? Math.max(2, Math.round(base*0.75)) : base; // gentler floors 1–2: 3,5,8,10
    for(var e=0;e<n;e++){
      var p = scatter(3); if(!p) continue;
      var type = choice(["skeleton","skeleton","bat","slime"]);
      enemies.push(makeEnemy(type, p.x, p.y));
    }
```

Replace with:

```js
    var base = 2 + floorNum*2; // 4,6,8,10 at full strength
    var n = floorNum <= 2 ? Math.max(2, Math.round(base*0.75)) : base; // gentler floors 1–2: 3,5,8,10
    for(var e=0;e<n;e++){
      var p = scatter(3); if(!p) continue;
      // WS-3: biome-weighted pick; swarmers arrive in groups of 3–5
      // (each group member gets its own scatter so validateFloor's
      // no-overlap invariant still holds).
      var type = pickSpawnType(biomeId, floorNum);
      var group = spawnGroupSize(type);
      enemies.push(makeEnemy(type, p.x, p.y));
      for(var g2=1;g2<group;g2++){
        var gp3 = scatter(3); if(!gp3) break;
        enemies.push(makeEnemy(type, gp3.x, gp3.y));
      }
    }
```

Notes:
- Enemy counts per floor are unchanged in expectation (`n` scatter
  points); swarmer points expand to 3–5 enemies, so late floors are
  denser when swarmers roll — intended (swarmers are individually weak).
- `biomeId` is the `var` declared in patch C (function-scoped, so it is
  visible here). Both patches C and D must be applied together.
- `choice` is still used elsewhere in generation.js; this patch only
  stops using it for the enemy-type pick.

## 5. Enemy roster (for the coordinator's records)

20 types total (3 existing + Bone King + 16 new). Per-biome weights
live in `ENEMY_TYPES[type].weights` in `src/combat/enemies.js`.

| type | behavior | min floor | mossy | flooded | ember | fungal | bone |
|---|---|---|---|---|---|---|---|
| skeleton | chase | 1 | 3 | 2 | 2 | 2 | 3 |
| bat | wander | 1 | 2 | 2 | 1 | 2 | 1 |
| slime | spit | 1 | 3 | 3 | 1 | 3 | 1 |
| king | chase (boss) | 5 | — | — | — | — | — |
| archer | ranged | 3 | 2 | 2 | 2 | 1 | 3 |
| charger | charger | 2 | 2 | 1 | 2 | 2 | 2 |
| broodslime | splitter→mite | 4 | 2 | 3 | 0 | 3 | 0 |
| mite | swarmer | 4 | 1 | 2 | 0 | 3 | 1 |
| acolyte | healer | 3 | 3 | 1 | 0 | 2 | 1 |
| molefiend | burrower | 5 | 2 | 1 | 1 | 2 | 2 |
| wisp | exploder | 6 | 1 | 1 | 3 | 1 | 1 |
| aegis | shielder (armor 2) | 6 | 1 | 2 | 1 | 1 | 3 |
| rat | swarmer | 1 | 3 | 2 | 1 | 2 | 2 |
| wraith | blinker | 7 | 1 | 2 | 1 | 1 | 3 |
| ogre | bruiser | 8 | 1 | 1 | 2 | 1 | 2 |
| thief | thief | 3 | 2 | 1 | 1 | 1 | 2 |
| cultist | summoner | 11 | 0 | 1 | 3 | 1 | 2 |
| sporefiend | aura | 16 | 1 | 1 | 0 | 3 | 0 |
| guardian | patroller | 9 | 1 | 1 | 1 | 1 | 3 |
| imp | skirmisher | 11 | 1 | 1 | 3 | 1 | 1 |

## 6. Boss roster

| floor | boss | special | cycle | range | bonus |
|---|---|---|---|---|---|
| 5 | The Bone King (existing) | BONE SHATTER | 4 | 1 (adjacent) | +4 |
| 10 | The Drowned Duchess 🌊 | TIDAL SURGE | 5 | 3 | +6 |
| 15 | The Ember Matriarch 🔥 | EMBER NOVA | 4 | 2 | +6 |
| 20 | The Spore Mother 🍄 | SPORE BURST | 6 | 3 | +5 |
| 25 | The Crypt Sovereign ☠️ | GRAVE CALL | 5 | 4 | +6 |

## 7. What this spec does NOT do (explicitly out of WS-3 scope)

- No changes to `LAST_FLOOR`, stairs on boss floors, `validateFloor()`,
  or boss-kill descend/win — all WS-1.
- No class/relic/weapon hooks in combat — WS-2/WS-4.
- No trap/secret/elite/merchant placement — WS-5.
- No load-order.json / app/index.html edits — coordinator only (§0).
- No commit/push — coordinator commits per workstream.
