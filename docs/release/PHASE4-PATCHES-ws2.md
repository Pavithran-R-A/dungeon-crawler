# PHASE 4 — WS-2 (Daily / seeded runs) PATCH SPEC

Workstream: WS-2 Daily/seeded runs. New module: `src/core/daily.js` (already
written). This spec patches the shared files — **the coordinator applies it;
WS-2 did not edit any shared file directly.**

Design contract: `docs/release/PHASE4-DESIGN.md` §1 row 3, §2 WS-2, §5
(daily-seed + seeded-run freezes).

All code below was executed verbatim by `tests/harness/mc-phase4-ws2.cjs`
(it extracts the `@patch-block` fenced blocks and applies them to a booted
game), so the coordinator must apply the code **exactly as written** — any
drift re-opens the WS-2 tests.

**Merge warning (coordinator):** WS-5 (unlocks) also patches `resetRun`
(starting-boon application in `resetRun`). WS-2's `resetRun` replacement
below and WS-5's must be merged into one function: keep WS-2's
`seedOverride` parameter + seed conditional AND WS-5's boon application.
Do not apply one over the other.

## 0. Load order + script tag (coordinator only)

- `src/load-order.json`: insert `"src/core/daily.js"` **after**
  `"src/platform/persistence.js"` and **before**
  `"src/presentation/audio.js"` (position 11). Reason: `daily.js` uses
  `loadMeta`/`saveMeta` (persistence.js) and `resetRun` (state.js) at
  runtime; it has no load-time dependencies, but the position keeps the
  dependency order honest. It must load before `boot.js` (last) so the
  start-screen wiring in §7 can call it.
- `app/index.html`: insert
  `<script src="../src/core/daily.js"></script>` after the `persistence.js`
  tag (line 205) and before the `audio.js` tag (line 206).

## 1. `src/core/state.js` — `resetRun` seed seam

Anchor (exact lines, `src/core/state.js:28` + `:41`):

```js
function resetRun(classId){
```

```js
  RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
```

Replace the whole `resetRun` function with (identical except the signature
and the seed conditional — no other line changes):

```js @patch-block resetRun
function resetRun(classId, seedOverride){
  // Phase 3 (WS-2): the run's class (default Knight). An unknown id falls
  // back to Knight so a bad selection can never break a run.
  classId = (typeof getClass === "function" && getClass(classId)) ? classId : "knight";
  floorNum = 1; kills = 0; gold = 0; turnCount = 0;
  // WS-5: feature state is floor-scoped — reset per run so a fresh run
  // never inherits a previous run's traps / merchant / secret room.
  // Guarded: features.js may be absent in a partial harness boot.
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // Phase 4 WS-2: seeded runs — the single seed seam. An explicit seed
  // (daily run or player-entered) replaces the Math.random() fresh seed,
  // so the same seed + same actions always reproduces the same run.
  // All seeded paths go through this one seam; nothing else sets the
  // run seed. An omitted / null / empty seed keeps the old random
  // behaviour exactly.
  if(typeof seedOverride !== "undefined" && seedOverride !== null && seedOverride !== ""){
    RNG.setSeed(seedOverride);
  } else {
    RNG.setSeed((Math.floor(Math.random()*4294967295) >>> 0) || 1);
  }
  runDifficulty = difficultyId; // WS-1: difficulty is part of the run seed record
  var cls = getClass(classId);
  // WS-4: relic/effect fields (relics.js ensureRelicFields() defaults them
  // on any player object, but resetRun owns the canonical fresh-run shape)
  // + consumables (WS-5: bomb/bandage/smoke counts, keys B/N/V). The
  // classAtkBonus / classCritBonus / classDodgeBonus fields bridge WS-2's
  // class helpers into WS-4's relic helpers (getPlayerAtk /
  // getCritChance / getDodgeChance read them). Delver starts with +1
  // potion over the class baseline (WS-1 startingPotions()).
  player = { x:1, y:1, hp:cls.hp, maxhp:cls.hp, weaponIdx:classStartingWeapon(classId),
             potions:Math.max(cls.potions, startingPotions()), flash:0, classId:cls.id,
             classAtkBonus:classBonusAtk(classId), classCritBonus:classCritChance(classId),
             classDodgeBonus:classDodgeChance(classId),
             relics:[], bonusMaxHp:0, bonusAtk:0, potionBonus:0, goldMult:1,
             critChance:0, dodgeChance:0, lifesteal:0, thorns:0,
             consumables:{bomb:1, bandage:1, smoke:0} };
  gameState = "playing";
  if(typeof resetRunStats === "function") resetRunStats();
  // WS-6 ordering: runStats.classId / difficultyId must be set AFTER
  // resetRunStats() (it zeroes them to knight / wanderer).
  // The difficultyId assignment is an integration fix: WS-1's patch set
  // only the runDifficulty global, so endRun() could never see a
  // Nightmare win (nightmareWins stayed 0). runStats.seed is NOT set
  // here on purpose: the run's effective seed can be re-set after
  // resetRun (harnesses do), so a resetRun-time capture goes stale
  // and breaks serialize determinism (WS-6 C6); runSummary() resolves
  // the true seed live from getRunSeed() instead.
  if(typeof runStats !== "undefined" && runStats){
    runStats.classId = classId;
    runStats.difficultyId = difficultyId;
  }
  genFloor();
  messages = [];
  logMsg("You descend into the Mossy Crypt as a " + cls.name + ". Find the stairs down.");
  updateHUD();
}
```

Notes: `RNG.setSeed` already normalises any seed (`(Math.floor(Number(seed)) >>> 0) || 1`),
so a string seed (`"20261204"`) and seed `0` (→ 1) both work through the seam.
`getRunSeed()` reports the seeded run's seed, so `runSummary()` and the end
screen show the true seed.

## 2. `src/core/serialization.js` — `endRun` records the daily best

Anchor (exact lines, `endRun`):

```js
  var summary = runSummary();
  try{
    if(typeof recordRun === "function") recordRun(summary);
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: recordRun failed: " + e.message);
  }
  return summary;
```

Replace the whole `endRun` function with (identical except the added
`recordDailyResult` call — `recordDailyResult` itself decides whether the
run was a daily run, by seed equality with today's daily seed):

```js @patch-block endRun
function endRun(won){
  if(!runStats) resetRunStats();
  if(won){
    runStats.wins = 1; runStats.deaths = 0;
    var cid = null;
    try{ cid = (player && player.classId) || runStats.classId; }catch(e){ cid = runStats.classId; }
    if(cid && runStats.classWins && typeof runStats.classWins[cid] === "number")
      runStats.classWins[cid] = 1;
    if(runStats.difficultyId === "nightmare") runStats.nightmareWins = 1;
  } else {
    runStats.wins = 0; runStats.deaths = 1;
  }
  var summary = runSummary();
  try{
    if(typeof recordRun === "function") recordRun(summary);
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: recordRun failed: " + e.message);
  }
  // Phase 4 WS-2: daily-best tracking. recordDailyResult() is a no-op
  // unless this run used today's daily seed, so random and custom-seeded
  // runs never touch the daily best. Guarded like recordRun: a storage
  // failure never breaks the end screen.
  try{
    if(typeof recordDailyResult === "function") recordDailyResult(summary);
  }catch(e){
    if(typeof console !== "undefined" && console.warn)
      console.warn("serialization: recordDailyResult failed: " + e.message);
  }
  return summary;
}
```

## 3. `src/platform/persistence.js` — `meta.dailyBest` field

### 3a. `defaultMeta()` — add the field

Anchor (exact lines):

```js
function defaultMeta(){
  return {
    version:1,
    settings:{ sound:true, difficultyId:"wanderer", classId:"knight" },
    unlocks:{},
    achievements:[],
    totals:newTotals(),
    runs:[]
  };
}
```

Replace with:

```js @patch-block defaultMeta
function defaultMeta(){
  return {
    version:1,
    settings:{ sound:true, difficultyId:"wanderer", classId:"knight" },
    unlocks:{},
    achievements:[],
    totals:newTotals(),
    // Phase 4 WS-2: best daily-run result per UTC date, keyed by
    // "YYYYMMDD" -> {date, floorsReached, kills, won}.
    dailyBest:{},
    runs:[]
  };
}
```

### 3b. `_sanitizeMeta()` — merge the field

Anchor (exact line):

```js
  if(Array.isArray(raw.runs)) meta.runs = raw.runs;
```

Replace the whole `_sanitizeMeta` function with (identical except the
added `dailyBest` merge — only well-formed entries survive):

```js @patch-block sanitizeMeta
function _sanitizeMeta(raw){
  // Merge a parsed object over defaults so missing / mistyped fields
  // can never produce undefined reads downstream. Unknown versions are
  // rejected by the caller before this runs.
  var meta = defaultMeta();
  if(!raw || typeof raw !== "object" || Array.isArray(raw)) return meta;
  if(raw.settings && typeof raw.settings === "object"){
    if(typeof raw.settings.sound === "boolean") meta.settings.sound = raw.settings.sound;
    if(typeof raw.settings.difficultyId === "string") meta.settings.difficultyId = raw.settings.difficultyId;
    if(typeof raw.settings.classId === "string") meta.settings.classId = raw.settings.classId;
  }
  if(raw.unlocks && typeof raw.unlocks === "object") meta.unlocks = raw.unlocks;
  if(Array.isArray(raw.achievements))
    meta.achievements = raw.achievements.filter(function(id){ return typeof id === "string"; });
  if(raw.totals && typeof raw.totals === "object"){
    var t = meta.totals, src = raw.totals;
    var keys = ["totalKills","totalBossesSlain","totalEliteKills","totalWins",
      "totalDeaths","totalGoldEarned","totalGoldSpent","totalPotionsDrunk",
      "totalRelicsFound","totalSecretsFound","totalMerchantBuys",
      "totalTrapsSurvived","totalRuns","bestFloor","nightmareWinsTotal"];
    for(var i=0;i<keys.length;i++){
      if(typeof src[keys[i]] === "number" && !isNaN(src[keys[i]])) t[keys[i]] = src[keys[i]];
    }
    if(src.classWinsTotal && typeof src.classWinsTotal === "object"){
      for(var c in t.classWinsTotal){
        if(typeof src.classWinsTotal[c] === "number") t.classWinsTotal[c] = src.classWinsTotal[c];
      }
    }
  }
  // Phase 4 WS-2: daily bests, keyed by "YYYYMMDD". Only well-formed
  // entries survive (numeric floors/kills, boolean won); a mistyped
  // entry is dropped, never trusted.
  if(raw.dailyBest && typeof raw.dailyBest === "object" && !Array.isArray(raw.dailyBest)){
    for(var dk in raw.dailyBest){
      var de = raw.dailyBest[dk];
      if(de && typeof de === "object"
         && typeof de.floorsReached === "number" && !isNaN(de.floorsReached)
         && typeof de.kills === "number" && !isNaN(de.kills)
         && typeof de.won === "boolean"){
        meta.dailyBest[dk] = { date:dk, floorsReached:de.floorsReached, kills:de.kills, won:de.won };
      }
    }
  }
  if(Array.isArray(raw.runs)) meta.runs = raw.runs;
  return meta;
}
```

## 4. `src/presentation/interface.js` — end-screen build summary + daily display

### 4a. `showEnd()` — build summary line

Anchor: the whole `showEnd` function (`src/presentation/interface.js:23-57`).
Replace it with (identical except the added build-summary block before the
`endScreen` unhide — it uses only `runSummary()` + live `player` state, so
it can never show a build the player did not have):

```js @patch-block showEnd
function showEnd(win, title, sub){
  gameState = win ? "won" : "dead";
  document.getElementById("endTitle").textContent = title;
  document.getElementById("endSub").textContent = sub;
  document.getElementById("sumFloor").textContent = floorNum;
  document.getElementById("sumKills").textContent = kills;
  document.getElementById("sumGold").textContent = gold;
  // WS-6: run summary (needs the §0c markup: #sumTurns, #runSummaryLine, #newAchievementsLine).
  var rs = (typeof runSummary === "function") ? runSummary() : null;
  var turnsEl = document.getElementById("sumTurns");
  if(turnsEl && rs) turnsEl.textContent = rs.turns;
  var rsLine = document.getElementById("runSummaryLine");
  if(rsLine && rs){
    rsLine.textContent = "Seed " + rs.seed + " · " + rs.classId + " · " + rs.difficultyId
      + " · Floor " + rs.floorsReached + " · " + rs.kills + " kills · " + rs.goldEarned
      + " gold earned · " + rs.potionsDrunk + " potions · " + rs.relicsFound
      + " relics · " + rs.bossesSlain + " bosses · " + rs.turns + " turns";
  }
  var naLine = document.getElementById("newAchievementsLine");
  if(naLine){
    var newly = (typeof lastNewAchievements !== "undefined" && lastNewAchievements) ? lastNewAchievements : [];
    if(newly.length && typeof ACHIEVEMENTS !== "undefined"){
      var names = newly.map(function(id){
        for(var i=0;i<ACHIEVEMENTS.length;i++) if(ACHIEVEMENTS[i].id === id) return ACHIEVEMENTS[i].name;
        return id;
      });
      naLine.textContent = "🏆 Unlocked: " + names.join(", ");
    } else {
      naLine.textContent = "";
    }
  }
  // Phase 4 WS-2: build summary (needs the §6 markup: #buildSummaryLine).
  // What this run was — class, weapon, relics carried, difficulty, seed —
  // from runSummary() + live player state only. Names resolve through
  // getClass / getRelic / getDifficulty when present, else fall back to
  // the raw ids, so the line can never throw or lie about the build.
  var bsLine = document.getElementById("buildSummaryLine");
  if(bsLine && rs){
    var wName = "";
    if(typeof WEAPONS !== "undefined" && player && WEAPONS[player.weaponIdx]) wName = WEAPONS[player.weaponIdx].name;
    var rNames = [];
    if(player && Array.isArray(player.relics)){
      for(var ri = 0; ri < player.relics.length; ri++){
        var r = (typeof getRelic === "function") ? getRelic(player.relics[ri]) : null;
        rNames.push(r ? r.name : player.relics[ri]);
      }
    }
    var cName = rs.classId;
    if(typeof getClass === "function"){ var cc = getClass(rs.classId); if(cc) cName = cc.name; }
    var dName = rs.difficultyId;
    if(typeof getDifficulty === "function"){ var dd = getDifficulty(rs.difficultyId); if(dd) dName = dd.name; }
    bsLine.textContent = "Build: " + cName + " · " + wName
      + (rNames.length ? " · Relics: " + rNames.join(", ") : " · No relics")
      + " · " + dName + " · Seed " + rs.seed;
  }
  document.getElementById("endScreen").classList.remove("hidden");
  focusEl(document.getElementById("againBtn"));
  updateHUD();
}
```

### 4b. `updateDailyDisplay()` — new function (append at the end of `interface.js`)

No anchor: append after `logMsg`. It renders the start-screen daily info
(`#dailyInfo`, §6 markup) from `daily.js` — today's seed (truthful, same
for every player) and today's recorded best, if any:

```js @patch-block updateDailyDisplay
function updateDailyDisplay(){
  var el = document.getElementById("dailyInfo");
  if(!el) return;
  var seed = (typeof dailySeedForDate === "function") ? dailySeedForDate(new Date()) : null;
  var best = (typeof getDailyBest === "function") ? getDailyBest() : null;
  var text = "";
  if(seed !== null) text = "Daily run — seed " + seed + ". The same dungeon for every player today.";
  if(best){
    text += " Today's best: Floor " + best.floorsReached + " · " + best.kills + " kills"
      + (best.won ? " · Won!" : "") + ".";
  } else if(seed !== null){
    text += " No daily run recorded yet today.";
  }
  el.textContent = text;
}
```

## 5. `src/platform/input.js` — daily action + `Y` key + pending seed

### 5a. `BINDINGS` — add `Y`

Anchor (exact line):

```js
  m: "merchant", b: "bomb", n: "bandage", v: "smoke"
```

Replace with:

```js @patch-block bindings
  m: "merchant", b: "bomb", n: "bandage", v: "smoke", y: "daily"
```

`y` is unconflicted: movement is `w`/`a`/`s`/`d` + arrows, `q` drinks,
`m`/`b`/`n`/`v` are merchant/consumables, `1`–`4` select a class,
`D` cycles difficulty, `Enter`/`Space` start. The lookup is
case-insensitive for letters, so `Y` works too.

### 5b. `dispatchAction()` — `"daily"` action

Anchor (exact line, in `dispatchAction`):

```js
  if(gameState !== "playing") return false; // menus: only "start" gets through
```

Insert this block immediately **before** that line:

```js @patch-block dispatchAction-insert
  // Phase 4 WS-2: daily run (start screen / end screens only; Y key or Daily button).
  if(type === "daily"){
    if(gameState === "playing") return false;
    if(payload.repeat) return false; // held Y starts exactly once
    return (typeof startDailyRun === "function") ? startDailyRun() : false;
  }
```

### 5c. Keydown handler — route `"daily"` (insert before the final `else`)

Anchor (exact lines, in the `keydown` handler):

```js
  } else {
    var d = DIRS[action];
```

Insert this block immediately **before** that anchor:

```js @patch-block keydown-insert
  } else if(action === "daily"){
    dispatchAction("daily", { repeat: ev.repeat });
```

### 5d. `startGame()` — consume a typed seed

Anchor: the whole `startGame` function (`src/platform/input.js:249-255`).
Replace it with (identical except the pending-seed consume — a typed seed
starts a seeded run; consuming clears it so a later restart is random
again):

```js @patch-block startGame
function startGame(){
  audio();
  document.getElementById("startScreen").classList.add("hidden");
  document.getElementById("endScreen").classList.add("hidden");
  // Phase 4 WS-2: a seed typed on the start screen starts a seeded run
  // through the resetRun seam; consumePendingSeed() clears it, so a
  // later restart is random again. No typed seed -> undefined -> random.
  var seed = (typeof consumePendingSeed === "function") ? consumePendingSeed() : undefined;
  resetRun(selectedClassId, seed); // Phase 3 WS-2: the run uses the picked class (default Knight)
  focusEl(document.getElementById("game"));
}
```

## 6. `app/index.html` — seed entry, daily button, info + build line

### 6a. Start screen — seed entry + daily button + info (line 133)

Anchor (exact line 133):

```html
      <div class="controls"><div><b>Difficulty</b> — <span id="diffName">Wanderer</span> (press D to change: Delver · Wanderer · Nightmare)</div></div>
```

Insert these three lines immediately **after** it:

```html
      <div class="controls"><div><b>Seed</b> — <input id="seedInput" type="text" inputmode="numeric" placeholder="Seed (optional)" autocomplete="off" style="font-family:inherit;font-size:14px;background:var(--panel2);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:4px 8px;width:150px" /> <button class="bigbtn ghostbtn" id="dailyBtn" type="button" style="min-height:38px;padding:6px 14px;font-size:15px;margin-top:0">Daily Run (Y)</button></div></div>
      <div class="controls" id="dailyInfo"></div>
      <div class="controls"><div><b>Seed / Daily</b> — type a seed to replay a dungeon, or press Y for today's daily run (same seed for everyone)</div></div>
```

### 6b. End screen — build summary line (line 149)

Anchor (exact line 149):

```html
      <div id="runSummaryLine"></div>
```

Insert this line immediately **after** it:

```html
      <div id="buildSummaryLine"></div>
```

## 7. `src/core/boot.js` — wire the seed entry + daily button

Anchor (exact line):

```js
updateClassDisplay(); // Phase 3 WS-2: show the class list on the start screen
```

Insert this block immediately **after** it (runs once at boot, after every
module is loaded; guarded so a missing element is a no-op):

```js @patch-block boot-insert
// Phase 4 WS-2: seed entry + daily run on the start screen. The seed box
// feeds the pending seed (parsed by parseSeedInput; invalid input clears
// it, so a typo can never start a mystery run); the Daily button starts
// today's daily run through the dispatcher, like every other input.
(function(){
  var seedInput = document.getElementById("seedInput");
  if(seedInput && seedInput.addEventListener){
    seedInput.addEventListener("input", function(ev){
      var v = (ev && ev.target && typeof ev.target.value !== "undefined") ? ev.target.value : "";
      if(typeof setPendingSeed === "function") setPendingSeed(parseSeedInput(v));
    });
  }
  var dailyBtn = document.getElementById("dailyBtn");
  if(dailyBtn && dailyBtn.addEventListener){
    dailyBtn.addEventListener("click", function(){ dispatchAction("daily"); });
  }
})();
if(typeof updateDailyDisplay === "function") updateDailyDisplay();
```

## 8. Verification (harness)

`tests/harness/mc-phase4-ws2.cjs` extracts every `@patch-block` above and
applies it to a booted game (full-function replacements are eval'd;
insertions are spliced into the live function via its source text), then
proves: same UTC date ⇒ same seed ⇒ identical dungeon snapshot; different
dates differ; a player-entered seed reproduces the same dungeon; daily-best
records, improves, and survives a meta round-trip; seeded determinism holds
(same seed + actions = same state); the `Y` key / Daily button / seed box
all route through the dispatcher; the end screen shows the true build.
