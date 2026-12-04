# PHASE 3 — PATCH SPEC: WS-6 (Achievements / Persistence / Serialization / Run Stats)

Coordinator applies this spec at integration. **Do not edit the new WS-6
files to apply it** — the patches below touch shared files only. All
inserted code is guarded with `typeof ... === "function"` / `typeof ...
!== "undefined"` so the game still boots if a WS-6 module failed to load.

New files (already written, tested, uncommitted in the worktree):
- `src/core/achievements.js` — 30 achievements, `ACHIEVEMENTS`,
  `achievements.check/isUnlocked/reset/getUnlocked/loadUnlocked`,
  `newRunStats()`, `mergeStats()`.
- `src/platform/persistence.js` — `loadMeta/saveMeta/recordRun/
  unlockAchievement/syncAchievements/resetMeta`,
  `storageGet/storageSet/storageRemove`, `META_KEY`,
  `SUSPEND_KEY`, `newTotals()`, `defaultMeta()`.
- `src/core/serialization.js` — `runStats`, `resetRunStats`,
  `bumpStat`, `runSummary`, `endRun`, `fireAchievementEvent`,
  `lastNewAchievements`, `serializeRun`, `restoreRun`, `suspendRun`,
  `resumeRun`, `hasSuspendedRun`.
- Tests: `tests/harness/mc-phase3-ws6.cjs` (199 PASS, 0 FAIL).

## §0. Load order (coordinator registers — WS-6 does NOT edit these files)

### §0a. `src/load-order.json` — insert by relative position

| Module | Insert immediately AFTER |
|---|---|
| `src/core/achievements.js` | `src/core/state.js` |
| `src/platform/persistence.js` | `src/core/achievements.js` |
| `src/core/serialization.js` | `src/core/turn-engine.js` |

(Serialization loads after `turn-engine.js` so every game global it
reads is defined; it only references `updateHUD` inside a
`typeof`-guarded call, so its position relative to `interface.js` does
not matter. `achievements.js` and `persistence.js` depend on nothing.)

### §0b. `app/index.html` — matching `<script>` tags, same relative order

Anchor (lines 168–180, current file):
```html
<script src="../src/core/config.js"></script>
<script src="../src/core/rng.js"></script>
<script src="../src/core/state.js"></script>
<script src="../src/presentation/audio.js"></script>
```
Insert after the `state.js` tag:
```html
<script src="../src/core/achievements.js"></script>
<script src="../src/platform/persistence.js"></script>
```
Insert after the `turn-engine.js` tag (line 176):
```html
<script src="../src/core/serialization.js"></script>
```

### §0c. `app/index.html` — end-screen markup for the run summary (§4)

Anchor (lines 136–140, current file):
```html
      <div class="summary">
        <div><div class="n" id="sumFloor">1</div><div class="t">Floor reached</div></div>
        <div><div class="n" id="sumKills">0</div><div class="t">Kills</div></div>
        <div><div class="n" id="sumGold">0</div><div class="t">Gold</div></div>
      </div>
```
Replace with:
```html
      <div class="summary">
        <div><div class="n" id="sumFloor">1</div><div class="t">Floor reached</div></div>
        <div><div class="n" id="sumKills">0</div><div class="t">Kills</div></div>
        <div><div class="n" id="sumGold">0</div><div class="t">Gold</div></div>
        <div><div class="n" id="sumTurns">0</div><div class="t">Turns</div></div>
      </div>
      <div id="runSummaryLine"></div>
      <div id="newAchievementsLine"></div>
```

## §1. `src/core/boot.js` — restore persisted achievements at boot

Anchor (exact lines, current file):
```js
gameState = "start";
player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
```
Insert immediately AFTER those two lines:
```js
// WS-6: restore persisted meta (unlocked achievements) for this session.
if(typeof loadMeta === "function" && typeof achievements !== "undefined" && achievements && typeof achievements.loadUnlocked === "function"){
  try{ achievements.loadUnlocked(loadMeta().achievements); }catch(e){}
}
```

## §2. `src/core/state.js` — reset run stats on a new run

Anchor (exact line, inside `resetRun()`):
```js
  gameState = "playing";
```
Insert immediately AFTER it:
```js
  if(typeof resetRunStats === "function") resetRunStats();
```
Ordering note: WS-2's patch (sets `player.classId` / `runStats.classId`
from the selected class) and WS-1's patch (sets `runStats.difficultyId`)
must run AFTER this line — they assign into the fresh `runStats`
object. `resetRunStats()` defaults class to `"knight"` and difficulty
to `"wanderer"`.

## §3. `src/combat/combat.js` — kill / boss-kill hooks

### §3a. Kill + gold hook (inside `playerAttack`, kill branch)

Anchor (exact lines, current file):
```js
    kills++;
    var loot = rnd(2,9);
    gold += loot;
```
Insert immediately AFTER `gold += loot;`:
```js
    if(typeof bumpStat === "function") bumpStat("goldEarned", loot);
    if(typeof fireAchievementEvent === "function") fireAchievementEvent("kill");
```
(`runStats.kills` is synced from the global `kills` inside
`fireAchievementEvent`; only `goldEarned` needs an explicit bump —
there is no `goldEarned` global.)

### §3b. Boss-kill hook (same function, same branch)

Anchor (exact line, current file):
```js
    if(e.boss){ winGame(); }
```
Replace with:
```js
    if(e.boss){
      if(typeof bumpStat === "function") bumpStat("bossesSlain", 1);
      if(typeof fireAchievementEvent === "function") fireAchievementEvent("bossKill");
      winGame();
    }
```
The `bossKill` event MUST fire before `winGame()` (which fires `win` /
`classWin` — see §5). On boss floor 25 this is the win path; on floors
5/10/15/20 WS-1's boss-kill-descend patch replaces `winGame()` here
with its descend call — the two `bumpStat` / `fireAchievementEvent`
lines stay in place above it.

## §4. `src/core/turn-engine.js` — potion / gold-pickup / descend hooks

### §4a. Gold pickup (inside `tryMove`)

Anchor (exact line, current file):
```js
    if(it.kind === "gold"){ gold += it.amt; sfx.pickup(); logMsg("Picked up " + it.amt + " gold."); }
```
Insert immediately AFTER it:
```js
    if(it.kind === "gold"){ if(typeof bumpStat === "function") bumpStat("goldEarned", it.amt); if(typeof fireAchievementEvent === "function") fireAchievementEvent("gold"); }
```

### §4b. Potion drunk (inside `drinkPotion`)

Anchor (exact line, current file):
```js
  totalPotionsDrunk++;
```
Insert immediately AFTER it:
```js
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("potion");
```
(`runStats.potionsDrunk` is synced from the global `totalPotionsDrunk`
inside `fireAchievementEvent`; no `bumpStat` needed.)

### §4c. Descend (inside `descend`)

Anchor (exact line, current file):
```js
function descend(){
  floorNum++;
```
Insert immediately AFTER `floorNum++;`:
```js
  if(typeof fireAchievementEvent === "function"){ fireAchievementEvent("descend"); fireAchievementEvent("floorReach"); }
```
Both events fire on every descent: `descend` drives the floor-5
`delver` achievement, `floorReach` drives the floor-15 / floor-25 ones.
(`runStats.floorsReached` is synced from the global `floorNum` inside
`fireAchievementEvent`.)

## §5. `src/presentation/interface.js` — run end + run summary on the end screen

### §5a. `winGame` / `loseGame` — record the run, then fire end events

Anchor (exact lines, current file):
```js
function loseGame(){ sfx.death(); logMsg("You have fallen in the crypt…"); showEnd(false, "☠️ You Died", "The Bone King's crypt claims another knight."); }
function winGame(){ sfx.win(); logMsg("👑 The Bone King crumbles to dust. You win!"); showEnd(true, "👑 Victory!", "The Bone King is defeated and the crypt's gold is yours."); }
```
Replace with:
```js
function loseGame(){
  // WS-6: record the run in meta FIRST (totals now include this death),
  // then fire the death event, then render the end screen.
  if(typeof endRun === "function") endRun(false);
  if(typeof fireAchievementEvent === "function") fireAchievementEvent("death");
  sfx.death(); logMsg("You have fallen in the crypt…"); showEnd(false, "☠️ You Died", "The Bone King's crypt claims another knight.");
}
function winGame(){
  // WS-6: record the run in meta FIRST (totals now include this win, so
  // lifetime achievements such as repeat-offender / class wins see it),
  // then fire win + classWin, then render the end screen.
  if(typeof endRun === "function") endRun(true);
  if(typeof fireAchievementEvent === "function"){ fireAchievementEvent("win"); fireAchievementEvent("classWin"); }
  sfx.win(); logMsg("👑 The Bone King crumbles to dust. You win!"); showEnd(true, "👑 Victory!", "The Bone King is defeated and the crypt's gold is yours.");
}
```
Ordering is load-bearing: `endRun()` MUST precede the `win` /
`classWin` checks, because `repeat-offender` (totalWins ≥ 3) and the
four class-win achievements read lifetime totals that only include the
just-finished run after `recordRun` runs.

### §5b. `showEnd` — run summary on the end screen

Anchor (exact lines, inside `showEnd`, current file):
```js
  document.getElementById("sumFloor").textContent = floorNum;
  document.getElementById("sumKills").textContent = kills;
  document.getElementById("sumGold").textContent = gold;
```
Insert immediately AFTER them:
```js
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
```
Note: `lastNewAchievements` holds the unlocks from the LAST
`fireAchievementEvent` call, which on the win path is `classWin` (or
`win` if no class achievement fired) and on the death path is `death`.
Achievements unlocked mid-run (kill/gold/potion/…) are already
persisted in meta by `fireAchievementEvent` but are NOT re-listed here;
a mid-run unlock toast is Phase 7 UI work, not this spec.

## §6. Cross-WS hook lines (for the coordinator when applying WS-4 / WS-5 patches)

These one-liners belong in the WS-4 / WS-5 patch sites, not in WS-6's
own files. WS-6 provides the functions; the owning WS fires them.

| Event | Site (owning WS) | Exact lines to add (after the effect lands) |
|---|---|---|
| `relic` | WS-4 relic pickup (`turn-engine.js` relic branch) | `if(typeof bumpStat === "function"){ bumpStat("relicsFound", 1); if(relic.cursed) bumpStat("cursedRelicsFound", 1); } if(typeof fireAchievementEvent === "function") fireAchievementEvent("relic");` |
| `eliteKill` | WS-5/WS-3 elite death (combat kill branch, elite flag) | `if(typeof bumpStat === "function") bumpStat("eliteKills", 1); if(typeof fireAchievementEvent === "function") fireAchievementEvent("eliteKill");` |
| `secretFound` | WS-5 secret-room entry (`turn-engine.js`) | `if(typeof bumpStat === "function") bumpStat("secretsFound", 1); if(typeof fireAchievementEvent === "function") fireAchievementEvent("secretFound");` |
| `merchantBuy` | WS-5 merchant purchase (`turn-engine.js`) | `if(typeof bumpStat === "function"){ bumpStat("merchantBuys", 1); bumpStat("goldSpent", price); } if(typeof fireAchievementEvent === "function") fireAchievementEvent("merchantBuy");` |
| `trapSurvived` | WS-5 trap trigger, hero survives (`turn-engine.js`) | `if(typeof bumpStat === "function") bumpStat("trapsSurvived", 1); if(typeof fireAchievementEvent === "function") fireAchievementEvent("trapSurvived");` |

## §7. Verification after applying

1. `node tests/harness/mc-phase3-ws6.cjs` — 199 PASS, 0 FAIL (unchanged
   by patch application; the harness appends the WS-6 modules itself).
2. `node tests/harness/mc-baseline.cjs` and
   `node tests/harness/mc-phase1-defects.cjs` — still green.
3. Boot the game, kill one enemy → `first-blood` in meta
   (`mossy-crypt-meta-v1` in localStorage); die → `recordRun` appends
   one entry to `meta.runs` and `totals.totalDeaths` is 1; reload →
   the achievement stays unlocked (boot restore, §1).
4. Suspend/resume is wired in Phase 7; the primitives are proven by
   harness checks C14–C17 and must not be re-proven by hand.
