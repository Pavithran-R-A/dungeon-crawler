# Phase 4 Patch Spec — WS-5 (Fair Meta-Unlocks)

**Workstream:** WS-5 — long-term progression (Phase 4 design §1 row 8, §2 WS-5, §5 unlock freeze).
**New module (already written, do not re-create):** `src/progression/unlocks.js`
— 5 achievement-gated starting boons, `checkUnlocks(stats)`,
`applyStartingBoon(player)`, `getUnlockedBoons()` / `getSelectedBoon()`,
`setSelectedBoon()` / `cycleBoon()`, `updateBoonDisplay()`.
**Tests (already written):** `tests/harness/mc-phase4-ws5.cjs` — **89/89 PASS**
against the unpatched tree (module appended explicitly).
**Status:** patch spec only — no shared file has been edited. The coordinator
applies the patches below, in the order listed.

## §0. Frozen boon table (coordinator freezes at integration)

| Boon id | Name | Effect (existing player fields only) | Gating achievement (distinct, existing) |
|---|---|---|---|
| `trail-rations` | Trail Rations | +1 starting potion | `potion-chugger` — drink 5 potions in a single run |
| `iron-constitution` | Iron Constitution | +4 max HP at run start | `delver` — descend to floor 5 |
| `lucky-start` | Lucky Start | begin carrying the Lucky Coin relic (+5% crit) | `relic-hunter` — find 3 relics in a single run |
| `demolition-kit` | Demolition Kit | +1 starting bomb | `elite-hunter` — slay an elite enemy |
| `trailblazers-smoke` | Trailblazer's Smoke | +1 starting smoke bomb | `master-explorer` — find 10 secret rooms across all runs (lifetime) |

Notes: 5 boons (design requires ≥ 3). All gates are real ids from the
`ACHIEVEMENTS` table (`src/core/achievements.js:44-107`); 4 are run-scoped,
1 (`master-explorer`) is lifetime — the mix proves both `checkUnlocks`
paths. Relics have no tier field in Phase 3; Lucky Coin is the
smallest-effect beneficial relic (+5% crit), chosen as the "one specific
tier-1 relic". No boon touches money, purchases, or paywalls — earned by
play only. No RNG is consumed anywhere in `unlocks.js`.

**Cycle key (proposed, proven conflict-free in the harness §F): `U`.**
`u`/`U` has no `BINDINGS` entry and no other use in `input.js`; it does not
collide with 1–4 (class), D (difficulty), Enter/Space (start), Q (drink),
WASD/arrows (move), M/B/N/V (merchant/consumables), or Escape. Unlike D,
which also works on the end screens, `cycle-boon` is gated to
`gameState === "start"` only (start screen only, per the design freeze).
The selected boon is **session state** (like the class / difficulty
selection, which are likewise not persisted) and defaults to `"none"` on
every boot.

## §1. Load order — `src/load-order.json`

**Anchor** (line 12):
```json
    "src/platform/persistence.js",
```
**Insert after it:**
```json
    "src/progression/unlocks.js",
```
Rationale: after `relics.js` (uses `applyRelic` / `ensureRelicFields`),
`achievements.js` (uses `ACHIEVEMENTS` / `achievements`) and
`persistence.js` (uses `loadMeta` / `saveMeta`). All references inside the
module are inside functions called at run time, so the position is safe
either way; this slot keeps the dependencies loaded first.

## §2. Script tag + start-screen element — `app/index.html`

**Anchor 1** (line 205):
```html
<script src="../src/platform/persistence.js"></script>
```
**Insert after it:**
```html
<script src="../src/progression/unlocks.js"></script>
```

**Anchor 2** (line 133):
```html
      <div class="controls"><div><b>Difficulty</b> — <span id="diffName">Wanderer</span> (press D to change: Delver · Wanderer · Nightmare)</div></div>
```
**Insert after it:**
```html
      <div class="controls"><div id="boonLine">Starting boon: none unlocked yet — earn achievements to unlock boons.</div></div>
```
The static text is the no-unlocks state; `updateBoonDisplay()` (called at
boot and on every selection change) overwrites it with the live list.

## §3. Apply the boon at run start — `src/core/state.js` (`resetRun`)

**Anchor** (lines 73–74):
```js
  logMsg("You descend into the Mossy Crypt as a " + cls.name + ". Find the stairs down.");
  updateHUD();
```
**Insert between the two lines:**
```js
  // Phase 4 WS-5: apply the selected starting boon (if any) to the fresh
  // player. Must run AFTER messages are cleared + the intro line is
  // logged (above) so the boon line survives in the log, and BEFORE
  // updateHUD() so the HUD shows the boon-adjusted HP / potions.
  if(typeof applyStartingBoon === "function") applyStartingBoon(player);
```
Why here and not earlier: the player literal is built above, `genFloor()`
has run, and `messages = []` (line 71) would wipe a boon log line placed
any earlier. `applyStartingBoon` is a safe no-op for `"none"` / locked /
unknown selections, and its per-player `boonApplied` guard makes a
double call harmless.

## §4. Evaluate unlocks on every achievement event — `src/core/serialization.js` (`fireAchievementEvent`)

**Anchor** (inside `fireAchievementEvent`, after the achievement persist loop):
```js
    newly = achievements.check(event, stats) || [];
    lastNewAchievements = newly.slice();
    for(var i=0;i<newly.length;i++){
      try{ if(typeof unlockAchievement === "function") unlockAchievement(newly[i]); }catch(e){}
    }
```
**Insert after the `for` loop, still inside the `try`:**
```js
    // Phase 4 WS-5: re-evaluate starting-boon unlocks against the same
    // merged stats (live path) and the persisted unlocked set
    // (cross-session path). checkUnlocks() persists new flags in
    // meta.unlocks and announces them in the log; it never throws.
    try{ if(typeof checkUnlocks === "function") checkUnlocks(stats); }catch(e){}
```
This is the live unlock path: any achievement event (kill, descend, win,
…) re-checks boons with fresh merged stats, so a boon unlocks in the same
run its achievement does. Ordering matters — it runs after the achievement
persist loop, so the cross-session path inside `checkUnlocks` sees the
just-unlocked achievement.

## §5. Boot-time unlocks + display — `src/core/boot.js`

**Anchor 1** (lines 17–19):
```js
if(typeof loadMeta === "function" && typeof achievements !== "undefined" && achievements && typeof achievements.loadUnlocked === "function"){
  try{ achievements.loadUnlocked(loadMeta().achievements); }catch(e){}
}
```
**Insert after it:**
```js
// Phase 4 WS-5: unlock any starting boons whose achievements were earned
// in earlier sessions (stats = zeroed run + lifetime totals from meta;
// the cross-session path inside checkUnlocks reads the restored set).
if(typeof checkUnlocks === "function"){
  try{
    var _bootStats = (typeof mergeStats === "function" && typeof newRunStats === "function" && typeof loadMeta === "function")
      ? mergeStats(newRunStats(), loadMeta().totals) : null;
    if(_bootStats) checkUnlocks(_bootStats);
  }catch(e){}
}
```

**Anchor 2** (line 30):
```js
updateClassDisplay(); // Phase 3 WS-2: show the class list on the start screen
```
**Insert after it:**
```js
if(typeof updateBoonDisplay === "function") updateBoonDisplay(); // Phase 4 WS-5: show the boon list on the start screen
```

## §6. Cycle key — `src/platform/input.js`

**Anchor 1 — `BINDINGS`** (line 63):
```js
  m: "merchant", b: "bomb", n: "bandage", v: "smoke"
```
**Replace with:**
```js
  m: "merchant", b: "bomb", n: "bandage", v: "smoke",
  u: "cycle-boon"
```
(Lookup is case-insensitive for letters, so `U` maps to the same action.)

**Anchor 2 — `dispatchAction`, after the `"difficulty"` branch** (lines 79–86):
```js
  if(type === "difficulty"){
    if(gameState === "playing") return false; // D cycles difficulty on the start screen only
    if(payload.repeat) return false; // held D cycles exactly once per press
    cycleDifficulty();
    updateDifficultyDisplay(true);
    return true;
  }
```
**Insert after it:**
```js
  if(type === "cycle-boon"){
    // Phase 4 WS-5: cycle the selected starting boon — START SCREEN ONLY
    // (stricter than "difficulty", which also works on the end screens).
    // Edge-triggered; no turn is ever spent.
    if(gameState !== "start") return false;
    if(payload.repeat) return false;
    if(typeof cycleBoon === "function") cycleBoon();
    return true;
  }
```

**Anchor 3 — `keydown` handler action chain** (lines 171–175):
```js
  } else if(action.indexOf("select-") === 0){
    // Phase 3 WS-2: keys 1-4 select a class on the start screen.
    dispatchAction(action, { repeat: ev.repeat });
  } else if(action === "merchant" || action === "bomb" || action === "bandage" || action === "smoke"){
```
**Insert between the `select-` branch and the `merchant` branch:**
```js
  } else if(action === "cycle-boon"){
    // Phase 4 WS-5: U cycles the starting boon on the start screen only
    // (dispatchAction enforces the gameState gate).
    dispatchAction("cycle-boon", { repeat: ev.repeat });
```

No gamepad / touch wiring: gamepad buttons are all bound already and the
touch pad is movement-only; U is a keyboard-only start-screen control,
like D.

## §7. Persistence — `src/platform/persistence.js`

**No change required — verified, not assumed.** `_sanitizeMeta`
(`persistence.js:97-128`) copies `raw.unlocks` wholesale
(`if(raw.unlocks && typeof raw.unlocks === "object") meta.unlocks =
raw.unlocks;`), so boon flags written by `checkUnlocks` survive a
`loadMeta()` / `saveMeta()` round-trip with no edit. Proven in the harness
§D: flags present in the raw stored JSON, survive `saveMeta(loadMeta())`,
survive `_sanitizeMeta` over a crafted stored meta (including unknown
future keys, which `getUnlockedBoons()` ignores), and survive a full
re-boot against the same store. Do **not** add a `settings.selectedBoon`
field: selection is session state by design (§0).

## §8. Display — `src/presentation/interface.js`

**No change required — deliberate deviation from the brief, recorded
here for the coordinator.** The brief said "interface.js update", but
`updateBoonDisplay()` is defined in the new module `unlocks.js` instead,
so it is testable in the WS-5 harness (harness §I proves the `#boonLine`
text for the no-unlocks case, a selected boon, and cycling). The only
interface touchpoints are the `#boonLine` element (§2) and the boot call
(§5) — no function in `interface.js` needs editing. If the coordinator
prefers the function to live in `interface.js` (matching the
`updateClassDisplay` precedent), it can be moved verbatim; the call sites
in §5/§6 are unchanged either way.

## §9. Verification (coordinator)

1. Apply §§1–6 in order. 2. Run `node tests/harness/mc-phase4-ws5.cjs`
   (89 checks) — must stay green. 3. Run the full harness suite; the
   pre-existing failures recorded in the WS-5 report (Phase 3 WS-1/WS-2/
   WS-3/WS-4/WS-5 anchor checks, mc-ws5-presentation W-FOCUSe) are
   unchanged by this workstream. 4. Live check (human / Electron):
   earn `potion-chugger` in a run, see the "🔓 Starting boon unlocked"
   log line, return to the start screen, press U to select Trail Rations,
   start a run and confirm 3 potions.
