# PHASE 3 — WS-1 PATCH SPEC (Biomes / Floors / Difficulty)

Owner: WS-1. New files (already written, do NOT re-create):
`src/dungeon/biomes.js`, `src/core/difficulty.js`.
Tests: `tests/harness/mc-phase3-ws1.cjs` — applies every patch below by
exact anchor string to a scratch copy and proves the patched game
generates + validates all 25 floors on all 3 difficulties. The harness
fails if any anchor below is missing or occurs more than once.

Applies to: branch `mc-phase3`, base `7c9d859` (+ design contract
`129ec20`). The coordinator applies these patches; WS-1 edits NO shared
file directly.

## 0. Load-order entries (coordinator registers these)

Insert after `"src/core/rng.js"` (new positions 3 and 4, before
`"src/core/state.js"`), and add matching `<script src>` tags to
`app/index.html` in the same order:

- `src/core/difficulty.js` — no load-time dependencies; must precede
  `state.js` (resetRun reads `startingPotions()`) and `generation.js`.
- `src/dungeon/biomes.js` — uses `rnd` from `rng.js` at call time; must
  precede `generation.js` (biome hook) and `turn-engine.js`
  (`isBossFloor` in `descend()`).

## (a) config.js — 25 floors

Anchor (exact line):
```
var COLS = 26, ROWS = 17, LAST_FLOOR = 5;
```
Replace with:
```
var COLS = 26, ROWS = 17, LAST_FLOOR = 25;
```

## (b) generation.js — biome hook, boss floors, difficulty scaling

### (b1) validateFloor: stairs-vs-boss test must follow boss floors, not LAST_FLOOR

Anchor (exact lines):
```
  // Reachable stairs (floors 1-4) / reachable boss (floor 5).
  if(floorNum < LAST_FLOOR){
```
Replace with:
```
  // Reachable stairs (non-boss floors) / reachable boss (boss floors 5/10/15/20/25).
  if(!isBossFloor(floorNum)){
```

Anchor (exact lines):
```
  } else {
    var king = null;
    for(var bi=0;bi<enemies.length;bi++) if(enemies[bi].boss){ king = enemies[bi]; break; }
    if(!king) return fail("no Bone King on floor " + LAST_FLOOR);
    if(!seen[key(king.x, king.y)]) return fail("Bone King unreachable");
  }
```
Replace with:
```
  } else {
    var king = null;
    for(var bi=0;bi<enemies.length;bi++) if(enemies[bi].boss){ king = enemies[bi]; break; }
    if(!king) return fail("no boss on floor " + floorNum);
    if(!seen[key(king.x, king.y)]) return fail("boss unreachable on floor " + floorNum);
  }
```

### (b2) Stairs: null on ALL boss floors

Anchor (exact line):
```
  stairs = (floorNum < LAST_FLOOR) ? {x:far.cx, y:far.cy} : null;
```
Replace with:
```
  stairs = (!isBossFloor(floorNum)) ? {x:far.cx, y:far.cy} : null;
```

### (b3) Boss spawn: every boss floor, via the WS-3 boss table when present

Anchor (exact lines):
```
  // Enemies — numbers and strength rise each floor
  if(floorNum === LAST_FLOOR){
```
Replace with:
```
  // Enemies — numbers and strength rise each floor
  if(isBossFloor(floorNum)){
```

Anchor (exact line):
```
    enemies.push(makeEnemy("king", bossPos.x, bossPos.y));
```
Replace with:
```
    // WS-3 provides makeBoss(floorNum, x, y) -> enemy object (boss:true),
    // one per boss floor (Bone King 5, Drowned Duchess 10, Ember
    // Matriarch 15, Spore Mother 20, Crypt Sovereign 25). Until it
    // exists, the Bone King stands in on every boss floor so
    // validateFloor() stays green.
    var bossEnemy = (typeof makeBoss === "function")
      ? makeBoss(floorNum, bossPos.x, bossPos.y)
      : makeEnemy("king", bossPos.x, bossPos.y);
    enemies.push(applyDifficultyToEnemy(bossEnemy));
```

Anchor (exact line):
```
    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(makeEnemy(choice(["skeleton","bat","slime"]), bp.x, bp.y)); }
```
Replace with:
```
    for(var b2=0;b2<nBoss;b2++){ var bp = scatter(3); if(bp) enemies.push(applyDifficultyToEnemy(makeEnemy(pickEnemyTypeForFloor(floorNum), bp.x, bp.y))); }
```

### (b4) Ordinary enemies: biome-weighted pick + difficulty scaling

Anchor (exact lines):
```
      var type = choice(["skeleton","skeleton","bat","slime"]);
      enemies.push(makeEnemy(type, p.x, p.y));
```
Replace with:
```
      var type = pickEnemyTypeForFloor(floorNum);
      enemies.push(applyDifficultyToEnemy(makeEnemy(type, p.x, p.y)));
```

### (b5) Gold piles: Nightmare +25%

Anchor (exact line):
```
  for(var gi=0; gi<g; gi++){ var gp = scatter(1); if(gp) items.push({kind:"gold", x:gp.x, y:gp.y, amt:rnd(5,20)+floorNum*3}); }
```
Replace with:
```
  for(var gi=0; gi<g; gi++){ var gp = scatter(1); if(gp) items.push({kind:"gold", x:gp.x, y:gp.y, amt:Math.round((rnd(5,20)+floorNum*3) * goldMult())}); }
```

### (b6) Potion placement: Nightmare 0.75x

Anchor (exact lines):
```
  var pn = rnd(1,2);
  for(var pi=0; pi<pn; pi++){ var pp = placeEssential(1); if(pp) items.push({kind:"potion", x:pp.x, y:pp.y}); }
```
Replace with:
```
  var pn = rnd(1,2);
  // Nightmare (0.75x potion drops): a chance to place one fewer potion.
  // No extra RNG draw when the multiplier is 1, so Delver/Wanderer
  // generation streams are unchanged.
  if(potionDropMult() < 1 && RNG.next() > potionDropMult()) pn = Math.max(1, pn-1);
  for(var pi=0; pi<pn; pi++){ var pp = placeEssential(1); if(pp) items.push({kind:"potion", x:pp.x, y:pp.y}); }
```

### (b7) Weapon upgrade due on every non-boss floor (was: every floor < 5)

Anchor (exact line):
```
  if(floorNum < LAST_FLOOR && player.weaponIdx < WEAPONS.length-1){
```
Replace with:
```
  if(!isBossFloor(floorNum) && player.weaponIdx < WEAPONS.length-1){
```

### (b8) Bonus potion on every boss floor (was: floor 5 only)

Anchor (exact lines):
```
  if(floorNum === LAST_FLOOR){
    var kp = placeEssential(1); if(kp) items.push({kind:"potion", x:kp.x, y:kp.y});
  }
```
Replace with:
```
  if(isBossFloor(floorNum)){
    var kp = placeEssential(1); if(kp) items.push({kind:"potion", x:kp.x, y:kp.y});
  }
```

## (c) turn-engine.js — boss-kill descend / win

### (c1) New function, inserted immediately BEFORE `function descend(){`

Anchor (exact line):
```
function descend(){
```
Replace with:
```
function onBossKilled(){
  if(floorNum >= LAST_FLOOR){ winGame(); return; }
  logMsg("The boss falls! A way down opens before you.");
  descend();
}

function descend(){
```

### (c2) combat.js call site (one line — the boss-kill branch lives here)

Anchor (exact line):
```
    if(e.boss){ winGame(); }
```
Replace with:
```
    if(e.boss){ onBossKilled(); }
```
Effect: boss kill on floors 5/10/15/20 descends to the next floor
(`descend()` regenerates; the following `endTurn()` then runs the new
floor's enemies, exactly as a stair descent does); on floor 25 it wins.

### (c3) descend(): boss-floor arrival message per biome

Anchor (exact lines):
```
  if(floorNum === LAST_FLOOR){
    sfx.boss();
    logMsg("👑 The Bone King awaits on this floor. Slay him to escape the crypt!");
  }
```
Replace with:
```
  if(floorNum === LAST_FLOOR){
    sfx.boss();
    logMsg("👑 The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!");
  } else if(isBossFloor(floorNum)){
    sfx.boss();
    logMsg("A boss of the " + getBiomeForFloor(floorNum).name + " awaits on this floor. Slay it to descend!");
  }
```
Note: the floor-25 `winGame()` message in `interface.js` still names the
Bone King; WS-3 may generalise it when the boss table lands.

## (d) input.js / interface.js / boot.js / app/index.html — D cycles difficulty

### (d1) input.js — new `difficulty` action in dispatchAction

Anchor (exact line):
```
  if(gameState !== "playing") return false; // menus: only "start" gets through
```
Replace with:
```
  if(type === "difficulty"){
    if(gameState === "playing") return false; // D cycles difficulty on the start screen only
    if(payload.repeat) return false; // held D cycles exactly once per press
    cycleDifficulty();
    updateDifficultyDisplay(true);
    return true;
  }
  if(gameState !== "playing") return false; // menus: only "start" gets through
```

### (d2) input.js — D key intercept at the top of the keydown handler

(`d` is also WASD-right; the intercept only fires while NOT playing, so
in-game D still moves right.)

Anchor (exact lines):
```
document.addEventListener("keydown", function(ev){
  var key = ev.key || "";
  var action = BINDINGS[key] || BINDINGS[key.toLowerCase()];
```
Replace with:
```
document.addEventListener("keydown", function(ev){
  var key = ev.key || "";
  // D cycles difficulty on the start screen (in-game D still moves right).
  if((key === "d" || key === "D") && gameState !== "playing"){
    if(!ev.repeat) dispatchAction("difficulty");
    return;
  }
  var action = BINDINGS[key] || BINDINGS[key.toLowerCase()];
```

### (d3) interface.js — difficulty display helper, before updateHUD

Anchor (exact line):
```
function updateHUD(){
```
Replace with:
```
function updateDifficultyDisplay(announce){
  var d = getDifficulty(difficultyId);
  var el = document.getElementById("diffName");
  if(el) el.textContent = d.name;
  if(announce) logMsg("Difficulty: " + d.name + " — " + d.desc);
}

function updateHUD(){
```
(The `getElementById` guard means no crash if the `#diffName` element
from (d5) is not present yet.)

### (d4) boot.js — show the default difficulty at boot

Anchor (exact lines):
```
genFloor();           // a backdrop dungeon behind the start screen
updateHUD();
```
Replace with:
```
genFloor();           // a backdrop dungeon behind the start screen
updateHUD();
updateDifficultyDisplay(false); // show the default difficulty on the start screen
```

### (d5) app/index.html — difficulty line on the start screen

Anchor (exact line, inside the `#startScreen` card):
```
      <button class="bigbtn" id="startBtn">Enter the Crypt</button>
```
Replace with:
```
      <div class="controls"><div><b>Difficulty</b> — <span id="diffName">Wanderer</span> (press D to change: Delver · Wanderer · Nightmare)</div></div>
      <br>
      <button class="bigbtn" id="startBtn">Enter the Crypt</button>
```
Also update the start-screen `<h2>` / intro copy ("five floors" → "twenty-five
floors", Bone King → five bosses) at integration — copy change only,
listed here so it is not forgotten; the harness does not test copy.

## (e) combat.js — difficulty scaling for kill loot / potion drops

Anchor (exact line):
```
    var loot = rnd(2,9);
```
Replace with:
```
    var loot = Math.round(rnd(2,9) * goldMult());
```

Anchor (exact line):
```
    if(!e.boss && RNG.next() < 0.35 && !itemAt(dropX, dropY)){
```
Replace with:
```
    if(!e.boss && RNG.next() < 0.35 * potionDropMult() && !itemAt(dropX, dropY)){
```

## (f) state.js — starting potions + run seed record

Anchor (exact lines):
```
  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
```
Replace with:
```
  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
  runDifficulty = difficultyId; // difficulty is part of the run seed record
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions: startingPotions(), flash:0 };
```

## Notes for the coordinator / other WS

- `renderer.js` still paints the hard-coded Mossy Crypt palette. A
  follow-up (not WS-1 scope) should read
  `getBiomeForFloor(floorNum).palette` in `draw()`; the palette shape is
  `{wall, wallAlt, floor, floorAlt, accent, torch}`.
- WS-3: `makeBoss(floorNum, x, y)` must return an enemy object with
  `boss:true` (same shape as `makeEnemy` returns). The (b3) hook calls
  it only when `typeof makeBoss === "function"`, so the game works
  before WS-3 lands (Bone King stands in on every boss floor).
- WS-4: `goldMult()` here is the difficulty gold multiplier (global
  function). The relic `player.goldMult` field is a different namespace
  (player field, not the function) — no collision; relic gold and
  difficulty gold multiply.
- WS-6: run stats should record `runDifficulty` (set in (f)) alongside
  the seed; `runSummary()` can read it directly.
- No existing test is weakened. The (b1) `validateFloor` change only
  re-expresses the stairs/boss test in terms of `isBossFloor`; on the
  old 5-floor game (`LAST_FLOOR = 5`) it is behaviour-identical.
