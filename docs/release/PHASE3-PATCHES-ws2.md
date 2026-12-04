# PHASE 3 — WS-2 (Classes) PATCH SPEC

Workstream: WS-2 Classes. New module: `src/progression/classes.js` (already
written). This spec patches the shared files — **the coordinator applies it;
WS-2 did not edit any shared file directly.**

Design contract: `docs/release/PHASE3-DESIGN.md` §1 (classes) and §2 (WS-2 row).
All code below was executed verbatim by `tests/harness/mc-phase3-ws2.cjs`
(it extracts the `@patch-block` fenced blocks and applies them to a booted
game), so the coordinator must apply the code **exactly as written** — any
drift re-opens the WS-2 tests.

## 0. Load order + script tag (coordinator only)

- `src/load-order.json`: insert `"src/progression/classes.js"` **after**
  `"src/core/rng.js"` and **before** `"src/core/state.js"` (position 3).
  Reason: `state.js` (`resetRun`) calls `getClass()` / `classStartingWeapon()`;
  `classes.js` itself only needs `WEAPONS` from `config.js` (loaded first)
  and only inside `classStartingWeapon()`, never at load time.
- `app/index.html`: insert
  `<script src="../src/progression/classes.js"></script>` after the `rng.js`
  tag (line 169) and before the `state.js` tag (line 170).

## 1. Design interpretation (one gap in the contract)

The design names a potion count for Knight (2), Acolyte (2) and Ranger (1)
but is **silent on Rogue potions**. WS-2 keeps the current baseline of **1**
for Rogue (`CLASSES` in `classes.js`). If the owner wants 0 or 2, it is a
one-number change in `classes.js` plus the matching test expectation.

Starting weapons: the Phase 2 `WEAPONS` table holds swords only, so every
class starts at `weaponIdx` 0 (Rusty Sword) today. Each class also names its
intended weapon (`weaponName`: "Worn Dagger", "Cracked Mace", "Short Bow");
`classStartingWeapon()` resolves that name against `WEAPONS` when WS-4's
24-weapon table lands, so the classes pick up their real starting weapons
with no further code change. WS-4: please add those three names (tier 1).

## 2. `src/core/state.js` — `resetRun` accepts a class

Anchor (exact lines, `resetRun` function head + player line):

```js
function resetRun(){
  floorNum = 1; kills = 0; gold = 0; turnCount = 0;
  // Fresh run seed, recorded for replay (G02): every run gets its own
  // seed; G.getRunSeed() reports it, G.RNG.setSeed() replays it.
  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
```

Replace the whole `resetRun` function with:

```js @patch-block resetRun
function resetRun(classId){
  // Phase 3 WS-2: the run's class (default Knight). An unknown id falls
  // back to Knight so a bad selection can never break a run.
  classId = getClass(classId) ? classId : "knight";
  floorNum = 1; kills = 0; gold = 0; turnCount = 0;
  // Fresh run seed, recorded for replay (G02): every run gets its own
  // seed; G.getRunSeed() reports it, G.RNG.setSeed() replays it.
  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
  var cls = getClass(classId);
  player = { x:1, y:1, hp:cls.hp, maxhp:cls.hp, weaponIdx:classStartingWeapon(classId),
             potions:cls.potions, flash:0, classId:cls.id };
  gameState = "playing";
  genFloor();
  messages = [];
  logMsg("You descend into the Mossy Crypt as a " + cls.name + ". Find the stairs down.");
  updateHUD();
}
```

Notes: `player.classId` is new (the run's class; the start-screen pick lives
on `selectedClassId` in `classes.js`). `hp`/`maxhp`/`potions`/`weaponIdx`
all come from the class — no other file sets them at run start. The
`Math.random()` run seed is unchanged Phase 2 behaviour.

## 3. `src/combat/combat.js` — crit, dodge, heal-on-kill, ranged attack

### 3a. `playerAttack` — Knight +2 atk, Rogue crit, Acolyte heal-on-kill

Anchor (exact lines):

```js
function playerAttack(e){
  var dmg = WEAPONS[player.weaponIdx].atk + rnd(0,2);
```

Replace the whole `playerAttack` function with:

```js @patch-block playerAttack
function playerAttack(e, dmgOverride){
  // Phase 3 WS-2: class damage. Knight +2 atk via classBonusAtk (WS-4's
  // getPlayerAtk() subsumes this at integration — coordinator: sum the
  // class bonus with relic bonuses there, do not double-count). Rogue
  // crit: 20% chance to double the damage. dmgOverride lets the Ranger's
  // 2-tile shot pass its -1 damage in; the crit roll still applies.
  var dmg = (typeof dmgOverride === "number")
    ? dmgOverride
    : WEAPONS[player.weaponIdx].atk + classBonusAtk(player.classId) + rnd(0,2);
  var critChance = classCritChance(player.classId);
  var crit = false;
  if(critChance > 0 && RNG.next() < critChance){ dmg *= 2; crit = true; }
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg, "#ffd166");
  sfx.hit();
  if(e.hp <= 0){
    var dropX = e.x, dropY = e.y;
    enemies.splice(enemies.indexOf(e),1);
    kills++;
    // Phase 3 WS-2: Acolyte heals 4 HP on every kill (capped at max HP).
    var heal = classHealOnKill(player.classId);
    if(heal > 0 && player.hp < player.maxhp){
      var healed = Math.min(player.maxhp - player.hp, heal);
      player.hp += healed;
      addFloat(player.x, player.y, "+"+healed, "#8be08b");
      logMsg("Your faith mends you for " + healed + " HP.");
    }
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
    logMsg((crit ? "Critical hit! " : "") + "You hit the " + e.name + " for " + dmg + ". (" + e.hp + "/" + e.maxhp + " HP left)");
  }
}
```

Notes: the crit roll is skipped entirely when the class crit chance is 0,
so non-Rogue runs consume the seeded RNG stream exactly as before. The
heal happens before the loot roll, so the RNG stream order for loot/drops
is unchanged for non-Acolytes (Acolyte heals consume no RNG).

### 3b. `enemyDamagePlayer` — Rogue dodge

Anchor (exact lines):

```js
function enemyDamagePlayer(e, dmg, label){
  player.hp -= dmg; player.flash = 1;
```

Replace the whole `enemyDamagePlayer` function with:

```js @patch-block enemyDamagePlayer
function enemyDamagePlayer(e, dmg, label){
  // Phase 3 WS-2: Rogue 10% dodge — the blow never lands, no damage, no
  // death check. The roll is skipped when the class dodge chance is 0,
  // so other classes consume the RNG stream exactly as before.
  if(classDodgeChance(player.classId) > 0 && RNG.next() < classDodgeChance(player.classId)){
    addFloat(player.x, player.y, "DODGED", "#b088d8");
    logMsg("You dodge the " + e.name + "'s attack!");
    return;
  }
  player.hp -= dmg; player.flash = 1;
  addFloat(player.x, player.y, "-"+dmg, "#ff6b4a");
  sfx.hurt();
  logMsg(label || (e.name + " hits you for " + dmg + "."));
  if(player.hp <= 0){ player.hp = 0; loseGame(); }
}
```

### 3c. `tryRangedAttack` — new function (Ranger 2-tile shot)

Insert after the end of `playerAttack` (after its closing `}` and before
`function enemyDamagePlayer`):

```js @patch-block tryRangedAttack
// Phase 3 WS-2: Ranger 2-tile shot. Called from tryMove (turn-engine.js,
// §4 below) when the bump target is empty: if an enemy stands exactly 2
// tiles away in the moved direction with a floor tile between, shoot it
// for base damage -1 (min 1) instead of stepping. Returns true when a
// shot was fired (the turn is spent, exactly like a bump attack).
function tryRangedAttack(dx, dy){
  if(classAttackRange(player.classId) < 2) return false;
  var mx = player.x + dx, my = player.y + dy;
  if(!isFloor(mx, my) || enemyAt(mx, my)) return false; // blocked, or an adjacent foe: normal bump
  var tx = player.x + dx*2, ty = player.y + dy*2;
  var e = enemyAt(tx, ty);
  if(!e) return false;
  var dmg = Math.max(1, WEAPONS[player.weaponIdx].atk + classBonusAtk(player.classId) + rnd(0,2) - classRangedPenalty(player.classId));
  playerAttack(e, dmg);
  return true;
}
```

## 4. `src/core/turn-engine.js` — the one-line ranged hook in `tryMove`

This is the only patch outside the files named in the WS-2 row, and it is
unavoidable: `tryMove` owns the bump-attack branch, and the Ranger's shot
must be offered there before the hero steps. It is a 3-line insertion, no
existing line changes.

Anchor (exact lines):

```js
  var e = enemyAt(nx, ny);
  if(e){ playerAttack(e); endTurn(); return; }
  if(!isFloor(nx, ny)){ sfx.bump(); return; } // bumping a wall costs no turn
```

Insert after the `if(e){...}` line (before the `if(!isFloor...)` line):

```js @patch-block tryMove-insert
  // Phase 3 WS-2: Ranger 2-tile shot (combat.js tryRangedAttack). A shot
  // spends the turn, exactly like a bump attack.
  if(tryRangedAttack(dx, dy)){ endTurn(); return; }
```

## 5. `src/platform/input.js` — keys 1–4 select class

### 5a. BINDINGS — add the four class keys

Anchor (exact line):

```js
  q: "drink", Enter: "start", " ": "start"
```

Replace with:

```js @patch-block bindings
  q: "drink", Enter: "start", " ": "start",
  "1": "select-knight", "2": "select-rogue", "3": "select-acolyte", "4": "select-ranger"
```

(Coordinator note: WS-1's difficulty key `D` and WS-5's merchant/consumable
keys share this table — merge, do not overwrite. The `select-*` action
names are WS-2's; no other workstream uses that prefix.)

### 5b. `dispatchAction` — the `select-*` branch (start screen only)

Anchor (exact lines):

```js
    startGame();
    return true;
  }
  if(gameState !== "playing") return false; // menus: only "start" gets through
```

Insert between the closing `}` of the `start` branch and the menus gate:

```js @patch-block dispatchAction-insert
  if(type.indexOf("select-") === 0){
    // Phase 3 WS-2: class selection, start screen only (keys 1-4).
    // Repeats are dropped like drink/start (edge-triggered).
    if(gameState !== "start") return false;
    if(payload.repeat) return false;
    return selectClass(type.slice("select-".length));
  }
```

### 5c. Keydown handler — route `select-*` through the dispatcher

Anchor (exact lines):

```js
  } else if(action === "drink"){
    dispatchAction("drink", { repeat: ev.repeat });
  } else {
```

Insert the new branch between the `drink` branch and the final `else`:

```js @patch-block keydown-insert
  } else if(action.indexOf("select-") === 0){
    // Phase 3 WS-2: keys 1-4 select a class on the start screen.
    dispatchAction(action, { repeat: ev.repeat });
  }
```

(so the handler reads `...drink... } else if(action.indexOf("select-") === 0){
... } else {` — the existing final `else` and its body are untouched).

### 5d. `startGame` — start the run with the selected class

Anchor (exact lines):

```js
function startGame(){
  audio();
  document.getElementById("startScreen").classList.add("hidden");
  document.getElementById("endScreen").classList.add("hidden");
  resetRun();
```

Replace the whole `startGame` function with:

```js @patch-block startGame
function startGame(){
  audio();
  document.getElementById("startScreen").classList.add("hidden");
  document.getElementById("endScreen").classList.add("hidden");
  resetRun(selectedClassId); // Phase 3 WS-2: the run uses the picked class (default Knight)
  focusEl(document.getElementById("game"));
}
```

## 6. `src/presentation/interface.js` — show the current class

Insert after the end of `updateHUD` (anchor, exact lines):

```js
  document.getElementById("potNum").textContent = player.potions;
}
```

Append:

```js @patch-block updateClassDisplay
/* Phase 3 WS-2: start-screen class list. Rebuilds the #classSelect rows
   (added to app/index.html, §8) and marks the selected class with a star;
   called at boot and on every 1-4 selection (selectClass calls it).
   Safe no-op if the element is absent (e.g. before the HTML patch lands). */
function updateClassDisplay(){
  var el = document.getElementById("classSelect");
  if(!el) return;
  el.innerHTML = CLASSES.map(function(c){
    var sel = (c.id === selectedClassId) ? " ★" : "";
    return "<div>" + c.key + " — <b>" + c.name + "</b>: " + c.desc + sel + "</div>";
  }).join("");
}
```

## 7. `src/core/boot.js` — boot player carries a class; show the list

### 7a. Boot player literal

Anchor (exact line):

```js
player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
```

Replace with:

```js
player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0, classId:"knight" };
```

(The 32 HP backdrop behind the start screen is unchanged; the class only
matters once `resetRun` builds the real player.)

### 7b. Show the class list at boot

Anchor (exact lines):

```js
genFloor();           // a backdrop dungeon behind the start screen
updateHUD();
```

Replace with:

```js
genFloor();           // a backdrop dungeon behind the start screen
updateHUD();
updateClassDisplay(); // Phase 3 WS-2: show the class list on the start screen
```

(Coordinator note: WS-1 also patches `boot.js` — its difficulty display call
goes next to this one; keep both.)

## 8. `app/index.html` — class list container on the start screen

Anchor (exact line, inside `#startScreen .card`):

```html
      <button class="bigbtn" id="startBtn">Enter the Crypt</button>
```

Insert immediately before it:

```html
      <div class="controls" id="classSelect"></div>
      <div class="controls"><div><b>Choose your class</b> — press 1 Knight, 2 Rogue, 3 Acolyte, 4 Ranger (default Knight)</div></div>
      <br>
```

Optional, same patch: the intro paragraph (line 120) still says "You are a
knight with a torch and a rusty sword." — the coordinator may reword it to
"Choose a class below, then descend…" once the class list exists. Not
required for function.

## 9. Coordinator / integration notes

- **Apply order:** WS-1 first, then WS-4, then WS-2 (§3 of the design).
  WS-4's `getPlayerAtk()` / `getCritChance()` / `getDodgeChance()` subsume
  the class helpers: at integration, combat should call the WS-4 helpers
  with the class values summed in (`getCritChance()` =
  `classCritChance(player.classId) + relicCrit`, etc.). Until WS-4 lands,
  this spec's direct `class*` calls are correct and complete on their own.
- **WS-1 overlap:** `boot.js`, `input.js`, `interface.js` are shared with
  WS-1 (difficulty `D` key). Anchors above are distinct lines; merge both
  specs, do not let one overwrite the other.
- **WS-4 overlap:** if `WEAPONS` moves to `src/progression/equipment.js`
  first, `classStartingWeapon()` needs no change (it reads the global).
  Add the three named tier-1 weapons ("Worn Dagger", "Cracked Mace",
  "Short Bow") so the classes resolve to them.
- **No other shared file is touched.** `renderer.js`, `generation.js`,
  `enemies.js`, `pathfinding.js`, `audio.js`, `config.js` are unchanged.
- **Tests:** `tests/harness/mc-phase3-ws2.cjs` — applies the `@patch-block`
  code above to a booted game and proves the class stats, crit/dodge
  rates, heal-on-kill, Ranger range, determinism and the 1–4 input path.
  Run: `node tests/harness/mc-phase3-ws2.cjs` (exit 0 = pass).

## 10. Checklist for the coordinator

- [ ] `classes.js` in `load-order.json` (after `rng.js`, before `state.js`)
- [ ] `<script src="../src/progression/classes.js"></script>` in `index.html`
- [ ] §2 `resetRun` replacement in `state.js`
- [ ] §3a/3b/3c `combat.js` replacements + insertion
- [ ] §4 `tryMove` 3-line insertion in `turn-engine.js`
- [ ] §5a–5d `input.js` (BINDINGS, dispatchAction, keydown, startGame)
- [ ] §6 `updateClassDisplay` in `interface.js`
- [ ] §7a/7b `boot.js`
- [ ] §8 `#classSelect` container in `index.html`
- [ ] Run `node tests/harness/mc-phase3-ws2.cjs` + the full suite green
