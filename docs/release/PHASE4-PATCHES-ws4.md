# Phase 4 Patch Spec — WS-4 Goals / Pacing

**Workstream:** WS-4 (near-term goals + reward pacing). **New module:**
`src/progression/pacing.js` (written; load-order entry in §7).
**Applies to:** branch `mc-phase4-ws4`, off `af94160`.
**Coordinator applies** — WS-4 never edits a shared file directly.
**Harness:** `tests/harness/mc-phase4-ws4.cjs` applies these exact patches
to an in-memory copy of the game script (anchors verified verbatim
against the source files and against this spec) and proves the wired
behaviour; the spec stays the single source of truth for the coordinator.

**Design source:** `docs/release/PHASE4-DESIGN.md` §1 rows 6–7, §2 WS-4,
§5 relief-gap + relic-gap freezes. **Map source:**
`PHASE4-MAP.md` §6 generation, §6.4 loot placement, §6.5 feature hooks,
§7.1 `updateHUD`.

**Frozen values used here:** relief-room maximum gap N = 4 floors
(merchant on floors 3/8/13/18/23, else a fountain when the gap from the
last relief floor would otherwise exceed 3); fountain heals 10 HP once
per floor, then runs dry; relic-source gap ≤ 3 floors for floors ≥ 3
(audit only — elites already spawn 1–2/floor from floor 3).

**Decisions recorded (WS-4's call, per the brief):**
- A fountain is consumed only when it actually heals. Stepping on one
  at full health wastes nothing (log: "You are already at full health —
  the fountain waits.") and leaves it usable later. "Once per floor"
  means one healing drink per fountain per floor.
- The objective line strips a leading "The " from the boss name once,
  so the frozen text "Slay the \<boss name> to descend" reads "Slay the
  Bone King to descend" (all five boss names start with "The ").
- §6 (renderer fountain glyph) is an additional patch beyond the brief's
  list: without it the fountain is invisible on the board and the player
  cannot find the relief the HUD never names. It follows the WS-5
  triggered-trap draw pattern exactly.

---

## §1. `src/dungeon/generation.js` — relief pacing in the feature-hook phase

### §1a. Reset fountain state per attempt (floor-scoped, like traps)

**Anchor** (in `genFloorAttempt()`, verbatim — the two-line sequence is
unique to this file; `state.js` has different following lines):

```js
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // G04 bookkeeping for validateFloor(): potion/weapon accounting.
```

**Replace with** (anchor line + one added line):

```js
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // WS-4 (Phase 4): fountains are floor-scoped like traps — reset every
  // attempt so a validateFloor() retry never carries a stale fountain.
  if(typeof fountains !== "undefined") fountains = [];
  // G04 bookkeeping for validateFloor(): potion/weapon accounting.
```

### §1b. Retry safety: a discarded attempt leaves no phantom relief note

**Anchor** (in `genFloor()`, verbatim):

```js
function genFloor(){
  var v = null;
  for(var attempt = 1; attempt <= GEN_MAX_ATTEMPTS; attempt++){
    lastGenAttempts = attempt;
    genFloorAttempt();
    v = validateFloor();
    if(v === true || (v && v.ok)) return;
  }
```

**Replace with:**

```js
function genFloor(){
  var v = null;
  // WS-4 (Phase 4): relief tracking is per-attempt — a discarded attempt
  // must not leave a phantom relief note behind (pacing.js noteReliefFloor
  // runs inside genFloorAttempt). Each attempt restarts from the relief
  // floor committed before genFloor() began; the kept attempt's note
  // stands. Guarded: pacing.js may be absent in a partial harness boot.
  var reliefBefore = (typeof lastReliefFloor !== "undefined") ? lastReliefFloor : 0;
  for(var attempt = 1; attempt <= GEN_MAX_ATTEMPTS; attempt++){
    lastGenAttempts = attempt;
    if(typeof lastReliefFloor !== "undefined") lastReliefFloor = reliefBefore;
    genFloorAttempt();
    v = validateFloor();
    if(v === true || (v && v.ok)) return;
  }
```

Why: `noteReliefFloor` runs inside `genFloorAttempt`. If an attempt
placed a merchant/fountain and then failed `validateFloor()`, the note
would survive into the retry and suppress a fountain the kept floor
actually needs. Validation failure is near-impossible today (corridors
guarantee reachability; the potion/weapon checks are accounting), but
the pacing guarantee must hold under retries, not just on the happy
path — the audit in `pacing.js` measures real generated floors.

### §1c. Merchant note + fountain placement (feature-hook phase)

**Anchor** (end of `genFloorAttempt()`, verbatim):

```js
  if(typeof placeTraps === "function") placeTraps(grid, rooms, floorNum);
  if(typeof placeSecretRoom === "function") placeSecretRoom(rooms, floorNum);
  if(typeof placeElites === "function") placeElites(floorNum);
  if(typeof placeMerchant === "function") placeMerchant(rooms, floorNum);
  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);
```

**Replace with:**

```js
  if(typeof placeTraps === "function") placeTraps(grid, rooms, floorNum);
  if(typeof placeSecretRoom === "function") placeSecretRoom(rooms, floorNum);
  if(typeof placeElites === "function") placeElites(floorNum);
  if(typeof placeMerchant === "function") placeMerchant(rooms, floorNum);
  // WS-4 (Phase 4): a merchant floor is a relief floor — record it
  // BEFORE the fountain check below, so a merchant floor never also
  // grows a redundant fountain. Guarded: pacing.js / features.js may be
  // absent in a partial harness boot.
  if(typeof merchant !== "undefined" && merchant && typeof noteReliefFloor === "function") noteReliefFloor(floorNum);
  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);
  // WS-4 (Phase 4): relief pacing — if the gap from the last relief
  // floor would otherwise exceed 3 floors, place a fountain (a relief)
  // on this floor and note it. placeFountain() returns null only when
  // the floor has no free tile at all; then no note is recorded and the
  // pacing audit reports the miss honestly.
  if(typeof reliefDue === "function" && reliefDue(floorNum) && typeof placeFountain === "function"){
    var placedFountain = placeFountain(grid, rooms, floorNum);
    if(placedFountain && typeof noteReliefFloor === "function") noteReliefFloor(floorNum);
  }
```

Order matters: the merchant note must precede the `reliefDue` check
(merchant floors are 5 apart; without the note, floor 8 would read a
gap of 5 from floor 3 and also place a fountain). With the note, the
canonical relief floors are 3, 7, 8, 12, 13, 17, 18, 22, 23 — max
consecutive gap 4. `validateFloor()` is unaffected: fountains sit on
free floor tiles and never block movement.

---

## §2. `src/core/state.js` — reset relief tracking in `resetRun`

**Anchor** (in `resetRun()`, verbatim — the two-line sequence is unique
to this file; `generation.js` has different following lines):

```js
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // Fresh run seed, recorded for replay (G02): every run gets its own
```

**Replace with** (anchor line + added block; the reset sits before the
`genFloor()` call at the end of `resetRun`, so floor 1 generates from a
clean slate):

```js
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // WS-4 (Phase 4): relief pacing — a fresh run starts with no relief
  // yet (lastReliefFloor 0 = "before floor 1") and no fountains.
  // Guarded: pacing.js may be absent in a partial harness boot.
  if(typeof lastReliefFloor !== "undefined") lastReliefFloor = 0;
  if(typeof fountains !== "undefined") fountains = [];
  // Fresh run seed, recorded for replay (G02): every run gets its own
```

---

## §3. `src/core/turn-engine.js` — fountain step-on branch in `tryMove`

**Anchor** (in `tryMove()`, after pickup, verbatim — the trap branch):

```js
  var steppedTrap = (typeof trapAt === "function") ? trapAt(nx, ny) : null;
  if(steppedTrap && steppedTrap.armed){
    triggerTrap(steppedTrap);
    // WS-6: survived the trap (still playing after it fired).
    if(gameState === "playing"){ if(typeof bumpStat === "function") bumpStat("trapsSurvived", 1); if(typeof fireAchievementEvent === "function") fireAchievementEvent("trapSurvived"); }
  }
```

**Insert after it:**

```js
  // WS-4 (Phase 4): fountains heal once per floor, then run dry — same
  // step-on shape as the trap branch above (after pickup, before
  // stairs). drinkFromFountain() only consumes the fountain when it
  // actually heals, so stepping on one at full health wastes nothing.
  // A fountain tile can never also hold a trap (placeFountain excludes
  // trap tiles), so the two branches never fire on the same step.
  var steppedFountain = (typeof fountainAt === "function") ? fountainAt(nx, ny) : null;
  if(steppedFountain && !steppedFountain.used && typeof drinkFromFountain === "function"){
    drinkFromFountain(steppedFountain);
  }
```

No turn is spent beyond the move itself (the step already costs the
turn via `endTurn()` below, exactly like a trap step). No achievement
hook: drinking from a fountain is relief, not a feat.

---

## §4. `src/presentation/interface.js` — HUD objective line in `updateHUD`

**Anchor** (end of `updateHUD()`, verbatim):

```js
    var cs = document.getElementById("consSmoke"); if(cs) cs.textContent = player.consumables.smoke | 0;
  }
}
```

**Replace with:**

```js
    var cs = document.getElementById("consSmoke"); if(cs) cs.textContent = player.consumables.smoke | 0;
  }
  // WS-4 (Phase 4): HUD objective line — the current floor goal, always
  // truthful (pacing.js objectiveText(): boss floor → "Slay the <boss
  // name> to descend", otherwise "Find the stairs down — floor N of
  // 25"). Guarded: the #objectiveLine element lands with the
  // app/index.html patch (§5); pre-integration this is a no-op.
  var objEl = document.getElementById("objectiveLine");
  if(objEl && typeof objectiveText === "function") objEl.textContent = objectiveText();
}
```

`updateHUD()` is called after every turn (`endTurn`), after `resetRun`,
`descend`, trap triggers, consumable use, merchant buys and `showEnd`,
so the line is always current — including immediately after a boss
kill descends the player to a non-boss floor.

---

## §5. `app/index.html` — `#objectiveLine` element + pacing script tag

### §5a. Objective line in the HUD

**Anchor** (HUD block, verbatim):

```html
  <button id="muteBtn" title="Mute sound" aria-pressed="false">🔊 Sound</button>
</div>
```

**Replace with:**

```html
  <button id="muteBtn" title="Mute sound" aria-pressed="false">🔊 Sound</button>
  <span class="stat" style="flex-basis:100%"><span class="lbl">Goal</span><b id="objectiveLine">Find the stairs down — floor 1 of 25</b></span>
</div>
```

The `flex-basis:100%` puts the goal on its own row inside the wrapping
HUD bar (the `#hud` rule already uses `flex-wrap:wrap`). Default text
is the floor-1 goal, so the line is truthful before the first
`updateHUD()` runs.

### §5b. Script tag (WS-4 does not edit this file — coordinator adds it)

Insert after the features.js tag, matching the load-order entry in §7:

```html
<script src="../src/dungeon/features.js"></script>
<script src="../src/progression/pacing.js"></script>
```

---

## §6. `src/presentation/renderer.js` — draw live fountains (additional)

Without this patch the fountain is invisible on the board: the player
could step on the relief by luck only. Follows the WS-5 triggered-trap
draw pattern (same block, same font sizing).

**Anchor** (in `draw()`, verbatim — merchant draw block):

```js
  if(typeof merchant !== "undefined" && merchant){
    var mx = offX + merchant.x*tile, my = offY + merchant.y*tile;
    ctx.font = Math.floor(tile*0.95) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("🧑‍🌾", mx+tile/2, my+tile/2);
  }
```

**Insert after it:**

```js
  // WS-4 (Phase 4): fountains — a live fountain draws ⛲ so the player
  // can see the relief; a dry one draws nothing (it is spent).
  if(typeof fountains !== "undefined") fountains.forEach(function(fn){
    if(fn.used) return;
    var fx = offX + fn.x*tile, fy = offY + fn.y*tile;
    ctx.font = Math.floor(tile*0.85) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("⛲", fx+tile/2, fy+tile/2);
  });
```

---

## §7. Load order (coordinator registers — WS-4 does not edit these)

- `src/load-order.json`: insert `"src/progression/pacing.js"` **after**
  `"src/dungeon/features.js"` (position 14 of 25), before
  `"src/combat/enemies.js"`. It needs `features.js` (`trapAt`) loaded
  and must exist before `interface.js` calls `objectiveText()` at
  runtime; every cross-module reference is call-time.
- `app/index.html` script tags: as §5b (mirrors the load-order entry).

---

## §8. Verification (harness)

`node tests/harness/mc-phase4-ws4.cjs` (from the repo root). It:
- checks this spec contains each patch block verbatim and each anchor
  exists verbatim in its source file, then applies the patches to an
  in-memory copy of the game script + the new module appended;
- proves relief tracking (`reliefDue`/`noteReliefFloor`, reset in
  `resetRun`), fountain placement exclusions + fallback, fountain heals
  exactly 10 HP once per floor through the real patched `tryMove`
  (and heals only the missing HP when hurt by less, and is not consumed
  at full health);
- proves the HUD objective line on boss floors 5/10/15/20/25 (live
  boss names) and non-boss floors, via the real patched `updateHUD`;
- proves `pacingAudit()` over 25 floors × 5 seeds × 3 difficulties
  (15 campaigns): relief gap ≤ 4, relic-source gap ≤ 3 for floors ≥ 3;
- proves seeded determinism (same seed + actions = same state,
  including fountains + `lastReliefFloor`; different seed differs).

Exits non-zero on any failure and prints counts.

**Known limitations / remaining gaps (for the coordinator, not hidden):**
- `serializeRun()` / `restoreRun()` do not persist `fountains` or
  `lastReliefFloor` (fixed `SERIAL_VERSION = 1` field list). A
  suspended run restored mid-floor loses its fountain state and the
  run's relief position; generation on the next floor re-derives from
  the restored `lastReliefFloor` default. Phase 7 owns save-shape
  changes; WS-4 does not widen the version-1 save.
- `pacingAudit()` is a diagnostic: it leaves the run on floor 25 of
  its last campaign and consumes the RNG stream. It is only ever called
  from the harness, never during play.
- The audit measures relic *sources* (elite present / merchant offers a
  relic), not successful grants: `grantRelic()` returns null once all
  36 relics are owned, so a late-campaign elite may grant nothing.
  That is a relic-pool exhaustion property, not a pacing failure.
