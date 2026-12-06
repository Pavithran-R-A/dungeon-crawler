# PHASE 2 — MODULAR EXTRACTION: SPLIT MAP

Source of truth for the Phase 2 extraction. Base commit: `c01e2a1`
(Phase 1 COMPLETE, all 24 probes green). Source file: `app/index.html`,
inline `<script>` lines 168–1257. Worktree:
`~/workspace/dungeon-crawler-worktrees/mc-phase2` (detached HEAD c01e2a1).

## Extraction contract (applies to every module)

- Each module is a **classic script** (NOT an ES module): top-level `var` /
  `function` declarations share the global scope exactly as they do today
  inside the single inline script. This is deliberate — it makes the
  extraction behavior-preserving by construction.
- Copy the assigned lines **verbatim** — same code, same comments, same
  blank lines. No logic changes, no renames, no "improvements".
- Prepend a header comment (module path, globals it defines, globals it
  uses, source line ranges, "Extracted verbatim from app/index.html lines
  X–Y at c01e2a1 (Phase 2). No logic changes."), then `"use strict";`
  as the first statement (comments before it are fine — it stays a
  directive).
- Verify each file with `node --check <file>`.
- Do NOT touch `app/index.html`, `tests/`, `scripts/`, or another
  workstream's files. Do NOT commit — the coordinator commits after
  integration + verification.
- If a range boundary is off by a line or two (blank lines / comment
  placement), adjust minimally so the module starts at its section banner
  and ends at the last line of its last function, and REPORT the exact
  lines copied.

## Load order (single source of truth: `src/load-order.json`)

The order matters only for top-level executable statements: config first,
canvas acquisition before boot, boot last. All cross-module calls happen
at runtime (after every module has loaded).

| # | Module | Source lines in app/index.html |
|---|--------|-------------------------------|
| 1 | `src/core/config.js` | 170–183 (Config banner → end of WEAPONS) |
| 2 | `src/core/rng.js` | 257–285 (Helpers banner → `dist`) |
| 3 | `src/core/state.js` | 184–211 (State banner → `resetRun`) + 286–289 (`enemyAt`, `itemAt`, `isFloor`, `freeTile`) |
| 4 | `src/presentation/audio.js` | 212–256 (Audio banner → end of `sfx`) |
| 5 | `src/dungeon/generation.js` | 291–507 (Floor-gen banner → end of `genFloorAttempt`) |
| 6 | `src/dungeon/pathfinding.js` | 702–755 (`hasLineOfSight` + `stepToward`) |
| 7 | `src/combat/enemies.js` | 508–520 (`makeEnemy`) |
| 8 | `src/combat/combat.js` | 521–554 (Combat banner → `enemyDamagePlayer`) + 614–701 (`enemyTurn`) |
| 9 | `src/core/turn-engine.js` | 555–613 (`tryMove`, `drinkPotion`, `descend`, `endTurn`) |
| 10 | `src/presentation/interface.js` | 756–802 (Win/lose banner → `logMsg`) |
| 11 | `src/presentation/renderer.js` | 803–1053 (Rendering banner → end of `draw`) |
| 12 | `src/platform/input.js` | 1054–1239 (Input banner → `againBtn` wiring; includes `startGame`) |
| 13 | `src/core/boot.js` | 1241–1256 (Boot banner → `requestAnimationFrame(...)`; line 1257 is the closing `</script>` tag, not JS — corrected from 1257 by WS-1) |

## Workstream ownership

- **WS-1 core**: config.js, rng.js, state.js, turn-engine.js, boot.js
  + `src/load-order.json` (the 13 paths above, in this order, repo-root
  relative).
- **WS-2 dungeon + combat**: generation.js, pathfinding.js, enemies.js,
  combat.js.
- **WS-3 presentation + platform**: audio.js, interface.js, renderer.js,
  input.js.

## Deliberately NOT created (no code exists for them yet)

- `src/core/serialization.js`, `src/platform/persistence.js` — CREATED
  in Phase 7 (save system shipped; see MC-090 correction 2026-12-06).
- `src/dungeon/biomes.js`, `src/progression/{classes,equipment,relics,
  economy,unlocks}.js`, `src/combat/{bosses,status-effects}.js`,
  `src/presentation/{animation,particles}.js`,
  `src/platform/{desktop,store-integrations}.js` — single biome/class,
  boss cycle lives inside `enemyTurn` (combat.js), floats live in the
  renderer, `main.js` at repo root IS the desktop entry. Create these
  only when Phase 3+ adds real code for them; do not create empty
  placeholders.

## What changes outside `src/` (coordinator / WS-4, after extraction)

- `app/index.html`: inline `<script>` replaced by 13
  `<script src="../src/..."></script>` tags in load order. No other
  markup/CSS change.
- `tests/harness/load-game.cjs` (new shared loader): reads
  `src/load-order.json`, concatenates the modules for the vm harnesses.
  All 6 harnesses switch their `script` sourcing to it; `html` keeps
  being read from `app/index.html` for markup checks. `mc-ws4` lines
  ~198–199 (JS strings checked against `html`) must test `script`
  instead.
- `scripts/stage-win32.js`: must also copy `src/` into
  `resources/app/src/` (today it stages only package.json, main.js,
  app/index.html — a packaged build would otherwise ship an index.html
  that references missing files).
- `tests/harness/mc-phase2-extraction.cjs` (new): structural checks
  (load order = script tags in index.html, no inline game script
  remains, stage script copies src/) + behavioral equivalence
  (old inline script vs new modules, same seed + same actions →
  identical state snapshot) + full harness suite green.

## Known intentional deviation (found during Phase 2 verification)

**Keyboard start was broken in Phase 1 — fixed in Phase 2, not verbatim.**
`src/platform/input.js` differs from the verbatim extraction by one
change in the keydown handler. The old code did, for Enter/Space:

```js
if(gameState === "start") ev.preventDefault();
if(ev.target && (ev.target.id === "startBtn" || ev.target.id === "againBtn")) return;
```

`preventDefault()` cancels the button's native click activation, and the
early return then skipped `dispatchAction("start")` — so Enter/Space
could NEVER start the game from the keyboard when focus was on the
start/again button (which boot focuses by default). A mouse click worked,
which is why it went unnoticed. The vm harnesses had masked it: their
fake key events carry no `ev.target`, so the early return never fired
there. Found by the Phase 2 live Electron boot test (drive-verify.cjs:
Enter left the game on the start screen; a CDP probe showed the keydown
reaching the page with `defaultPrevented: true` and no click firing,
while a JS click and post-start arrow keys worked fine).

Fix (Fix B): delete the early return; always `dispatchAction("start")`.
Safe because the dispatcher's menu gate already ignores a second start
once playing (the old comment said so itself). Regression probes
P-G05m–P-G05m4 in `tests/harness/mc-phase1-defects.cjs` cover it
(keydown with `ev.target` = startBtn/againBtn must start/restart; a
following click must not restart). The extraction harness S3 union
check excludes exactly these 5 removed lines (and the 8 replacement
comment lines) and asserts the fix is present — see the `DEVIATION`
constants in `tests/harness/mc-phase2-extraction.cjs`.

**Probe updates that follow from the fix (same change, not a weakening):**
`tests/harness/mc-ws5-presentation.cjs` W-FOCUSh/i/j/k previously
asserted the buggy behavior — that Enter on a focused againBtn/startBtn
"does not double-start via keydown" (game stays dead/start until the
click). Those assertions encoded the defect itself (and contradicted
W-FOCUSe, where Space-without-target restarted fine). They now assert
the corrected contract: Enter on the focused button starts via keydown,
and the following click is a no-op (turnCount stays 0).

## Acceptance (Phase 2 complete only when ALL hold)

1. All 6 existing harnesses green on the extracted tree.
2. New `mc-phase2-extraction.cjs` green (structure + equivalence).
3. `node --check` clean on every `src/` file.
4. Live Electron boot via `verify/drive-verify.cjs` green (cached Linux
   Electron zip in `~/.cache/electron/`; this is a Linux smoke test only
   — never Windows proof).
5. `npm run pack` staging includes `src/` (verify staged file list).
