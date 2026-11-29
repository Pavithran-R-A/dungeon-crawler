# The Mossy Crypt — Code-Quality Hardening Review (Worker B)

- **Scope:** `demo-windows-20261127/dungeon-crawler/app/index.html` (698 → 700 lines),
  `main.js` (36 → 45 lines), `scripts/stage-win32.js` (65 lines, read-only audit).
- **Date:** 2026-11-29. **Original md5:** `2a93d3688eb0df37492588c4cfe48db5`
  (verified byte-identical to the live space copy before editing).
- **Fixed md5:** `e1df05e7b49766babbf2d1d5281bf4fd` (`app/index.html`).
- **Live space copy untouched:** `~/workspace/ts-spaces/dungeon-crawler-demo/index.html`
  still md5 `2a93d3688eb0df37492588c4cfe48db5` after all work.
- **Rules followed:** only genuine bugs fixed (each with a repro or code-level proof);
  no refactoring for style; no balance, difficulty, visual, or wording changes.
  No system execution-risk flag tripped at any point.

## Method

1. Read all three files end to end; grepped for storage, dead code, context/audio
   failure points, and state guards.
2. Built a headless harness (`/tmp/dungeon-harden/harness.js`, Node `vm` + stubbed
   DOM/canvas/audio) that boots the real game script and exercises: 200 generated
   floors with BFS reachability, potion/descend/win/lose paths, keydown input,
   plus three forced failure modes — constant `Math.random` (forces a single-room
   dungeon), `getContext("2d")` returning `null`, and `AudioContext.resume()`
   returning a rejected promise.
3. Ran the harness against the ORIGINAL first (repro), applied minimal fixes,
   re-ran against the FIXED file, and ran `node --check` on the extracted game
   JS, `main.js`, and `stage-win32.js`.

## Precise diff list

### `app/index.html` (all game fixes live here)

| # | Location (fixed file) | Change |
|---|---|---|
| F-01 | lines 471–480 removed | Deleted dead `stepAway()` (10 lines). |
| F-02 | line 278 (+ 5 comment lines) | Boss spawn: `if(bossPos.x === player.x && bossPos.y === player.y) bossPos.x += 1;` |
| F-03 | lines 518–521, 528, 537, 695 | Null-2D-context guards: comment; `if(ctx) ctx.setTransform(...)` in `resize()`; `if(!ctx \|\| !lctx) return;` at the top of `draw()`; boot `logMsg(...)` warning when no context. |
| F-04 | line 183 | `audio()`: `AC.resume()` promise now `.catch()`-guarded (plus `try/catch`). |

### `main.js` (Electron hardening only — no game code can live in `index.html` for this)

| # | Location | Change |
|---|---|---|
| F-05 | line 20 | `webPreferences`: added `devTools: false`. |
| F-05 | lines 23–30 | Added `setWindowOpenHandler(() => ({ action: 'deny' }))` and a `will-navigate` guard that blocks any navigation not starting with `file://`. |

### `scripts/stage-win32.js`

No changes. Audited only (see N-23).

## Findings — FIXED (with evidence)

### F-01 — Dead code: `stepAway()` never called
- **Proof:** `grep -n stepAway app/index.html` on the original returned exactly one
  hit — its own definition (line 471). No caller anywhere; `stepToward()` is the
  only movement helper used. The function also duplicated `stepToward()`'s
  structure with the sort reversed.
- **Fix:** deleted the 10-line function. **Evidence:** `grep -c stepAway` on the
  fixed file = 0; harness check `stepAway dead code removed` PASS.

### F-02 — Boss spawns on the player's tile in a single-room dungeon (soft-lock)
- **Proof / repro:** `genFloor()` places the Bone King at the farthest room's
  centre (`far.cx, far.cy`). If the dungeon has exactly one room, the farthest
  room IS the start room, so the boss spawns exactly on the player. A boss at
  distance 0 can never be hit (bumping requires moving onto an adjacent tile)
  and never attacks (all enemy branches require distance 1, or `stepToward`
  to a tile strictly closer than 0 — impossible). The run is unwinnable.
  The existing code already handles the identical case for stairs
  (`stairs.x += 1` when stairs land on the player) but had no equivalent for
  the boss. Repro on the ORIGINAL with constant `Math.random` (forces every
  room-placement try to the same overlapping spot → 1 room): harness reported
  `f5 king on player tile (13,9)` and `boss@(13,9) player@(13,9)`.
  With real RNG the probability is astronomically small (every one of 299
  follow-up placement tries would have to overlap the first room), but the
  code contained no guarantee, and the fix is one line mirroring an existing
  pattern. `centre+1` is always inside the room (room width ≥ 4).
- **Fix:** one-line offset at line 278, mirroring the stairs shift.
  **Evidence:** fixed file, same forced single-room run: `boss@(14,9)
  player@(13,9)`; `genFloor x200` check PASS (14/14 in `--const-random` mode).

### F-03 — `getContext("2d")` returning `null` crashes the game at boot
- **Proof / repro:** lines 519/521 called `getContext("2d")` with no null check,
  and `resize()` immediately dereferenced `ctx.setTransform(...)`. Repro on the
  ORIGINAL with `getContext` stubbed to return `null`: harness reported
  `FAIL boot without exception — TypeError: Cannot read properties of null
  (reading 'setTransform')`. The whole game died before the first frame.
- **Fix:** `resize()` guards the `setTransform` call; `draw()` returns early
  (keeping the rAF loop alive) when `ctx`/`lctx` is missing; boot logs a
  visible in-game message instead of a blank crash. HUD/log keep working.
  **Evidence:** fixed file, `--null-ctx` mode: 12/12 checks PASS, including
  boot, draw, full gameplay smoke (descend to floor 5, boss kill, death path).

### F-04 — `AudioContext.resume()` rejection is an unhandled promise rejection
- **Proof / repro:** `audio()` called bare `AC.resume()` (line 183). `resume()`
  returns a promise; if the browser rejects it, every call adds an unhandled
  rejection to the console (and `audio()` is called on every move, drink,
  and start). Repro on the ORIGINAL with `resume()` stubbed to reject:
  harness counted **116 unhandled rejections** in one run (an earlier run
  counted 2085 — the count scales with the number of actions taken).
  The constructor itself was already `try/catch`-guarded; only the resume
  promise was unguarded.
- **Fix:** `resume()` result is `.catch()`-swallowed inside `try/catch`
  (line 183). No behaviour change when resume succeeds.
  **Evidence:** fixed file, `--reject-resume` mode: `0 unhandled rejection(s)`,
  12/12 checks PASS.

### F-05 — Electron: no navigation / new-window guards, devtools not explicitly off
- **Proof:** `main.js` already had `contextIsolation: true`, `sandbox: true`,
  `nodeIntegration: false`, no preload, local `loadFile` only, menu removed,
  and never opened devtools — all correct. But there was no
  `setWindowOpenHandler`, no `will-navigate` guard, and no `devTools: false`,
  so a future link/content change could navigate or pop a window with nothing
  stopping it. This is defence-in-depth hardening, not a live exploit (the
  page has no links and calls no `window.open`).
- **Fix:** `devTools: false`; deny all new windows; block any navigation whose
  URL does not start with `file://` (the initial `loadFile` is a `file://`
  URL, so it is unaffected).
- **Evidence:** `node --check main.js` PASS. **Not live-verified in Electron**
  (no Electron binary is executed in this environment — see O-04).

## Findings — NOT A BUG (with reason)

| # | Area | Reason |
|---|---|---|
| N-01 | `rooms.length === 0` crash in `genFloor()` | Impossible: the first placement try always succeeds — with `rooms` empty the overlap test cannot trigger, so `rooms[0]` always exists. |
| N-02 | Enemy on stairs | Impossible by construction: `scatter()` rejects the stairs tile, and every enemy move (`stepToward`, bat wander, slime) goes through `freeTile()`, which excludes the stairs tile. Harness verified over 200 floors: zero enemies/items on stairs. |
| N-03 | Stairs on the player's start tile | Already handled: existing `stairs.x += 1` shift; centre+1 is always inside the room (width ≥ 4). Harness single-room run: stairs reachable, not on player. |
| N-04 | Potion at full HP | By design and correct: `drinkPotion()` returns before consuming the potion and before `endTurn()` (no potion lost, no turn spent). Harness-verified: potions unchanged, `turnCount` unchanged. |
| N-05 | Division by zero | No divisor can be 0: `player.maxhp` is the constant 32; enemy `maxhp` formulas are ≥ 6; `rnd(a,b)` is only called with `a ≤ b`; there is no other division. |
| N-06 | Floor-generation guarantees (stairs reachable, no unreachable tiles) | Corridors carve an L-path between consecutive room centres, so all rooms are one connected component; stairs sit in the farthest room's centre; player starts in the first room's centre; `scatter()` only places on room floor tiles. Harness BFS flood-check over 200 floors (floors 1–5 × 40): every floor tile reachable from the player, stairs reachable. Corroborates the prior 52-floor flood check. |
| N-07 | Key repeat (holding a movement key) | Discrete turns by design; `tryMove` is synchronous and re-entrancy-safe (JS single thread, no shared mutable iteration — `enemyTurn` iterates a copy). Holding a key to walk is standard roguelike behaviour. No state corruption possible; not changed. |
| N-08 | Simultaneous keys | Keydown events are processed strictly sequentially; each is one complete turn. No held-key state exists, so there is nothing to desync. |
| N-09 | Touch D-pad double-firing | Buttons use a single `click` listener; there is no `touchstart`/`pointerdown` handler to double-fire with. One tap = one `tryMove`. |
| N-10 | Input during start / game-over screens | Gated: keydown handler only accepts Enter/Space on `start`, Enter on won/dead; `tryMove`/`drinkPotion` both return unless `gameState === "playing"`; touch and Drink-button handlers go through those same functions, so the pad is inert behind the overlays. |
| N-11 | Window blur | No held-key state, no timers except `requestAnimationFrame` (which simply pauses when hidden). Nothing can get stuck. |
| N-12 | Resize edge cases | `resize()` reads `#stage`, which always exists; a 0-size stage would make `tile` 0, but a `"0px serif"` canvas font is silently ignored (no throw) and zero-size rects are harmless. `draw()` re-renders every frame after a resize. |
| N-13 | Unguarded `getElementById` calls | All referenced IDs (`hpnum`, `hpfill`, `floorNum`, `goldNum`, `killNum`, `weapName`, `atkNum`, `potNum`, `log`, `stage`, `startScreen`, `endScreen`, `endTitle`, `endSub`, `sumFloor`, `sumKills`, `sumGold`, `startBtn`, `againBtn`, `drinkBtn`, `game`) exist in the static shipped HTML; the DOM is never built dynamically. |
| N-14 | `logMsg` uses `innerHTML` | Only internal constant strings and numbers flow into it (enemy names are constants); no user input reaches it. `<` is escaped. No XSS vector as shipped. |
| N-15 | Double `startGame()` (Enter on end screen while New Run focused; Space/Enter on start screen) | Start screen already `preventDefault()`s, suppressing the button click. On the end screen a double call is possible but idempotent: `resetRun()` fully reinitialises state, the second `genFloor()` overwrites the first, and the log ends with a single line. No observable defect; not changed. |
| N-16 | Descend costs a turn (enemies act on the new floor) | Intended and documented in-code ("descending costs a turn: the dungeon acts while you climb down"). Not a defect. |
| N-17 | Win/lose mid-turn | Safe: `enemyTurn()` checks `gameState !== "playing"` at the top of every iteration, so no enemy acts after a boss kill or the player's death; `endTurn()` after `winGame()` only updates the HUD. Harness-verified (won and dead paths). |
| N-18 | RNG edge cases | `choice()` is never called with an empty array (`rooms` ≥ 1 guaranteed, direction list is a 4-constant, type lists are constants); `Math.random() < 0.35` drop roll and `rnd()` ranges are all valid. |
| N-19 | Slime spit cooldown / Bone King special | Logic verified by reading: `lastSpit` starts at −99, spit requires `turnCount − lastSpit ≥ 2` (exactly a 1-turn cooldown, and the slime moves on the off turn); boss BONE SHATTER fires on `turnCount % 4 === 0`. |
| N-20 | Weapon index validity | `genFloor()` only spawns a weapon when `player.weaponIdx < WEAPONS.length − 1`, and its `idx` is `player.weaponIdx + 1`; `WEAPONS[it.idx]` can never be out of range. |
| N-21 | Potion drop on stairs / on another item | The drop tile is the slain enemy's tile; enemies can never be on stairs (N-02), and the drop checks `!itemAt(dropX, dropY)`. |
| N-22 | `main.js` existing posture | `contextIsolation`/`sandbox`/`nodeIntegration` already correct; no preload; `loadFile` local only; menu removed; devtools never opened. (Remaining gap was F-05, fixed.) |
| N-23 | `stage-win32.js` | Audited, no findings: zip SHA-256 is verified *before* unzipping; `OUT` is a fixed path under the project; missing zip/electron.exe/unzip fail loudly via thrown errors. `console.log` calls there are build-script output, not game code. |
| N-24 | `hasLineOfSight()` loop termination | Only called when slime and player share a row or column; `dx`/`dy` step strictly toward the player, so the `while` loop always terminates. |

## Findings — OPEN

### O-01 — GAP: no save system (no save / continue)
- **Confirmed:** `grep -i 'localStorage|sessionStorage|indexedDB|document.cookie'`
  over all three files returns **zero** hits. There is no save, no continue,
  no persistence of any kind. Closing the window loses the run; death is
  permanent by design ("Death is permanent — there are no continues").
- **Action:** recorded as a gap per the task brief. **No save system was
  invented** — adding one would be a feature, not a bug fix.

### O-02 — Portrait orientation is fixed at boot (minor polish)
- `COLS`/`ROWS` switch to 15×24 once at boot if the window is portrait; rotating
  a phone mid-run keeps the 26×17 dungeon, so tiles shrink. The board still
  renders and plays. Fixing it properly would require regenerating the dungeon
  mid-run (a balance-affecting change), so it was left alone.

### O-03 — Start vs end screen key asymmetry (cosmetic)
- Start screen accepts Enter **or** Space; the end screen accepts only Enter
  to start a new run. Harmless inconsistency; changing it is a behaviour
  change without a defect behind it, so it was left alone.

### O-04 — Electron changes are syntax-checked, not runtime-verified
- `main.js` (F-05) passes `node --check`, but no Electron binary is executed
  in this environment and there is no Windows run, so `setWindowOpenHandler`,
  the `will-navigate` guard, and `devTools: false` have **not** been observed
  live. Same caveat as the rest of the project: no real-Windows execution.

### O-05 — Not verified here: sound by ear, real-device touch, real browser play
- Verification was headless (stubbed DOM/canvas/audio). Sound was verified
  only as "no exception / no unhandled rejection"; the actual audio, the
  on-screen D-pad on a real phone, and a real browser/Electron playthrough
  remain human-only checks.

## Verification evidence

Harness: `/tmp/dungeon-harden/harness.js` (Node `vm`, stubbed DOM/canvas/audio).
Original snapshot kept at `/tmp/dungeon-harden/index-ORIGINAL.html` for the
before/after comparison. `node --check` PASS on: extracted game JS, `main.js`,
`stage-win32.js`.

| Run | Original | Fixed |
|---|---|---|
| Baseline (random RNG) | 12/12 PASS | **12/12 PASS** |
| `--const-random` (forces single-room dungeon) | 12/14 — FAIL `king on player tile (13,9)`, FAIL `boss NOT on player tile` | **14/14 PASS** — boss at (14,9), player at (13,9) |
| `--null-ctx` (`getContext` → `null`) | Boot FAIL — `TypeError: Cannot read properties of null (reading 'setTransform')` | **12/12 PASS** |
| `--reject-resume` (`resume()` rejects) | 11/12 — **116 unhandled rejections** (2085 in an earlier run; scales with actions) | **12/12 PASS** — 0 unhandled rejections |

Fixed-file checks in every mode include: boot, one drawn frame, 200-floor BFS
reachability (all floor tiles + stairs reachable, nothing on stairs/player),
potion at full HP (no consume, no turn), 60 moves, descend floor 1→5,
Bone King kill → `won`, lethal enemy hit → `dead`, keydown arrows/WASD/Q/Enter,
and the `stepAway` removal check.

## Summary of changes by file

- **`app/index.html`** — 4 fixes: removed dead `stepAway()`; boss-spawn offset
  for the single-room edge; null-2D-context guards in `resize()`/`draw()`/boot;
  `AudioContext.resume()` rejection handling. Net +2 lines (698 → 700).
  No balance, difficulty, visual, or wording changes.
- **`main.js`** — 1 hardening fix: `devTools: false` + deny new windows +
  `file://`-only navigation guard. Net +9 lines (36 → 45).
- **`scripts/stage-win32.js`** — no changes; audited, no findings.
- **`~/workspace/ts-spaces/dungeon-crawler-demo/index.html`** — not edited;
  md5 unchanged (`2a93d3688eb0df37492588c4cfe48db5`).
