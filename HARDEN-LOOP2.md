# HARDENING — LOOP 2 (Worker E)

**Date:** 2026-11-30. **Game:** The Mossy Crypt (Dungeon Crawler),
package `dungeon-crawler-demo` 1.0.0, Electron 45.5.0.
**Starting file:** `app/index.html` md5 `0b18decd4e05f9495e21b027563408d4`
(700 lines — Worker B's 5 fixes + Worker D's H-01 turnCount fix).
**Final file:** `app/index.html` md5 `2ca0f60c368fd686684c251b7706a86f`
(756 lines). **Live space copy untouched:**
`~/workspace/ts-spaces/dungeon-crawler-demo/index.html` still md5
`2a93d3688eb0df37492588c4cfe48db5`, re-checked after all work.

**Verdict: NO REGRESSION FROM THE GAMEPAD / ACCESSIBILITY CHANGES.
No live win in this loop (0/2 attempts) — both were well-played losses
with full floor accounting, in line with the game's thin win margin
(live record now 2 wins in 25 attempts). Every spot check passed, and the
accessibility fixes verified live with real Tab keys.**

## 1. Game-file changes (step 3 — gamepad + accessibility)

All changes are additive; no balance, difficulty, visual, or wording change
except one added start-screen hint line (gamepad controls) and one CSS rule.
Verified constants unchanged: weapons ATK 4/6/8/11/14, potion heal 16,
5 floors, enemy stats untouched.

### Gamepad API polling (new, ~50 lines)

- Polled once per animation frame from `draw()` (`pollGamepad(now)`), so it
  runs even if the 2D context is missing (call sits before the `!ctx` return).
- **D-pad (12 up / 13 down / 14 left / 15 right) or left stick** (deadzone
  0.5, dominant axis wins) → the same `tryMove()` path as the arrow keys.
  Buttons are edge-triggered for A/X/B/Start; a held direction repeats
  every ~170 ms so a held stick walks steadily.
- **A (0) / Start (9)** → the same `startGame()` path as Enter, only when
  not playing (start / death / win screens). Pressing A mid-run does nothing,
  exactly like Enter mid-run.
- **X (2) / B (1)** → the same `drinkPotion()` path as Q.
- `gamepadconnected` logs "Gamepad connected — D-pad / stick moves, A
  starts, X drinks a potion." to the message log.
- Safety: `navigator.getGamepads` missing, an empty pad list, or any
  exception inside the poll can never break the game (guarded + try/catch).
- Start screen now lists the pad: "Gamepad — D-pad / left stick to move, A
  to start, X to drink a potion".

### Accessibility (new, minimal)

- `#log` already had `aria-live="polite"` — confirmed present, unchanged.
- New CSS: `button:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }`
  — visible keyboard focus on every button.
- Start / restart buttons are native `<button>` elements (`startBtn`,
  `againBtn`) — keyboard-focusable by default, no `tabindex="-1"`, no
  `disabled`. Verified live (see §4) and statically.
- Touch buttons keep their `aria-label`s (4× "Move …").

### Verification — mocked-gamepad harness (Node vm, Worker B style)

- Harness: `~/workspace/dungeon-crawler-verify/loop2-gamepad-harness.cjs`
  (+ `loop2-gamepad-harness-stdout.log`). Boots the real game script in
  `vm` with stubbed DOM/canvas/audio and a mocked `navigator.getGamepads`.
- **29 checks, 0 failures, 8/8 consecutive runs green.**
  - A (0) starts the run (fresh: 32/32 HP, turns 0); A mid-run does nothing.
  - D-pad right moves exactly 1 tile, +1 turn; arrow key back is the
    identical 1-tile / +1-turn step.
  - Held D-pad: moves on press, not at +100 ms, repeats by +200 ms.
  - Left stick moves 1 tile / +1 turn; 0.3 deflection inside the deadzone
    does not move.
  - X (2), B (1), and Q all drink: "+16" heal float, −1 potion, +1 turn.
  - Holding X across 3 polls heals exactly once (one "+16" float, turns +1 total).
  - Start (9) restarts from the death screen: fresh run, turns 0 — same as
    Enter (both verified).
  - D-pad bump-attack: adjacent enemy HP 11 → 5, +1 turn.
  - No-pad safety: empty `getGamepads[]` and missing `getGamepads` both
    poll without throwing; game stays on the start screen.
  - Accessibility statics: `aria-live="polite"` present, focus-visible CSS
    present, 7 buttons all focusable, start/restart ids present, 4 touch
    aria-labels, gamepad hint line present.
  - Balance constants unchanged (weapons 4/6/8/11/14, heal 16, 5 floors).
- Two harness bugs were found and fixed in the *test*, not the game:
  (1) a direction label inverted in the bump-attack setup; (2) strict
  `hp === 26` assertions that ignored the enemy counterattack in the same
  endTurn (10+16 heal, then −3 → 23 — the heal itself was proven by the
  "+16" float, which is now what the harness asserts).

## 2. Game icon (step 2 — A-02)

- Files: `icon.png` (256×256 RGBA, 3,929 bytes, md5
  `fdd15d8dad2e253667f39f4774c0b75d`) and `icon.ico` (12,346 bytes, md5
  `35f8174565d16a9efddd58ef36b43ab2`) in the project root
  (`~/workspace/demo-windows-20261127/dungeon-crawler/`).
- Art: original hand-drawn vector-style PIL art (no copied assets, no
  text) — a stone crypt arch with moss corners, two flanking torches with
  flames, and the Bone King's gold crown with a red jewel, in the game's
  palette (dark moss green, stone grey, gold `#e9c46a`).
- `.ico` verified to parse with all five sizes: 16, 24, 32, 48, 256
  (each entry rendered and checked with PIL).
- v1 lesson recorded: PIL `ImageDraw` does **not** alpha-blend translucent
  fills on RGBA — it replaces pixels, so the v1 "glow" rendered as a solid
  orange blob. v2 uses only opaque fills (glow = concentric solid circles
  of darkening orange). v1 files were overwritten, not kept.
- **NOT stamped into the exe.** Stamping needs Wine, which is **not
  installed** (`which wine wine64` → nothing, no `/usr/bin/wine*`), and
  installing it is the owner's call — Wine was **not** installed and
  stamping was **not** attempted. The exe still carries Electron's stock
  icon. The icon is ready for the `--set-icon` step in
  `docs/VERSION_METADATA.md` once Wine (or a Windows machine) is available.
  Owner approval of the icon's look is still required before it ships
  (STORE_GAPS A-02).

## 3. Rebuild (step 1, run AFTER all game-file changes)

- `npm run pack` (`scripts/stage-win32.js`), exit 0. Electron zip hash
  verified by the script against the official SHA-256
  (`20155c8b…f2c69bd`).
- `dist/DungeonCrawler-win32-x64/resources/app/app/index.html` md5
  **`2ca0f60c368fd686684c251b7706a86f` — identical to the final `app/index.html`**.
  (The old dist file `2a93d368…` is gone.)
- `DungeonCrawler.exe`: PE32+ executable (GUI) x86-64, for MS Windows,
  250,417,152 bytes, SHA-256
  `231ab12bb3b6dbe647855f969d282920a8544968510f6274311ba06da406a63d`.
  `app/index.html` SHA-256
  `600d65f697bcc46cafd00f735666399c2958664e4e052b7bcfa054d0e2747e4e`.
- `resources/` contains only `app/` — **no `default_app.asar`**.
  `resources/app/` holds exactly `package.json`, `main.js`, `app/index.html`.
- Package: 374,643,681 bytes, 75 files.
- The exe is assembled, **NOT executed** — it has never run on Windows
  (STORE_GAPS O-01, unchanged). No FileVersion stamped (needs Wine/Windows
  + owner decisions O-02/O-06).

## 4. Live re-verification (step 4 — final file, CDP)

- Method: headless Chrome 157 (`/opt/meta-chromium/chrome`,
  `--remote-debugging-port=9222`) with the Hatch WebGL policy flags from
  HARDEN-REGRESSION.md, driven via CDP over a native WebSocket, reusing
  `cdp.mjs`. All play was **real dispatched input**
  (`Input.dispatchKeyEvent` arrows/WASD/Q/Enter). Game state was **read
  only** to choose keys; no internal game function was ever called to move,
  fight, or win. Console/exception/network problems were collected on every
  run. No system execution-risk flag tripped at any point.
- URL under test:
  `file:///home/hatch/workspace/demo-windows-20261127/dungeon-crawler/app/index.html`
  (final file, md5 `2ca0f60c…`).

### (a) Deliberate death + Enter restart — PASS

- Driver: `~/workspace/dungeon-crawler-verify/loop2-death.mjs`
  (+ `loop2-death-stdout.log`, `loop2-log-death.json`).
- Died **floor 2, 0 HP, 5 kills, 27 gold, 43 turns** (no potion ever drunk).
- Death screen: "☠️ You Died", sums **2 / 5 / 27 — exact match**
  (`shots/loop2-60-death.png`).
- Enter restart: fresh run floor 1, 32/32 HP, 0 kills, 0 gold, 1 potion,
  **`turns: 0`** (`shots/loop2-61-restart.png`). **H-01 still holds** after
  the gamepad/accessibility changes.
- Console problems: `[]` — zero errors, exceptions, or failed requests.
- Note: the first attempt of this driver failed to die — it cleared floor 1
  (3 kills, 27 HP) and the driver stopped on "no enemies left". That was a
  driver bug, not a game bug: the driver now descends and keeps hunting
  until death. Fixed and re-run green.

### (b) Spot checks + win attempts — 0 wins in 2 (full accounting below)

- Driver: `~/workspace/dungeon-crawler-verify/loop2-win.mjs`
  (+ `loop2-win-stdout.log`, `loop2-log-win.json`): Probe A (start, first
  kill, log geometry, darkness), Probe B (slime melee), Probe C (far-enemy
  activation), plus **2 clear-floor win attempts** (drink at HP ≤ 20, the
  driver that won in the baseline batch 2), plus live accessibility checks
  (aria-live, focusable buttons, focus outline, gamepad hint) and a
  `navigator.getGamepads` API-presence check.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Start screen | **PASS** | Enter starts a fresh run in all page loads; F1 state 32/32 HP, 3 enemies, potion item present every time |
| 2 | Movement | **PASS** | Hundreds of BFS-guided moves across probes + 2 attempts; hero moved exactly 1 tile per key, turns +1 per move |
| 3 | One kill | **PASS** | Probe A: first kill live ("You slew the Skeleton! (+3 gold)", kills 2 within the probe); 19 kills total across the 2 attempts |
| 4 | One potion drink | **PASS** | **8 recorded heals** in the attempts (e.g. 18→29, 10→22, 20→30) + 1 live in Probe A ("You drink a potion and recover 16 HP."); 3 potion drops |
| 5 | One descend | **PASS** | **2 descents, both exactly +1 turn** (168→169, 263→264); zero enemies ever on the stairs tile |
| 6 | Log lines fully visible | **PASS** | Desktop 1280×800: 4 lines, bottoms 27/46/65/84 in a 90px box, `allFullyVisible: true` (`shots/loop2-70-log.png`) |
| 7 | Darkness readability | **PASS** | Far median luminance **25**, wall 25, floor 30, near-torch 91, hero 187 — matches the regression baseline (`shots/loop2-71-darkness.png`) |
| 8 | Slime spit / melee | **PASS** | Spit **7×, all dmg 2**; slime melee **6×, dmg 3 (F1–2) / 4 (F3)**. Probe B: adjacent slime hit for 3 twice, then killed 11→7→2→dead (`shots/loop2-72-combat.png`) |
| 9 | Far-enemy activation | **PASS** | Probe C: far-enemy positions changed across **14/14** turn-pairs (slime closing from 9 tiles out) |
| 10 | Accessibility (live DOM) | **PASS with a correction — see below** | `aria-live="polite"` on `#log`; gamepad hint line present on the start screen; `navigator.getGamepads` is a function (8 slots, no pad attached — real hardware still untested) |
| 11 | Console | **PASS** | `CONSOLE-PROBLEMS []` — zero errors, exceptions, or failed requests in the win driver, the death driver, and the focus probe |

#### Win attempts (drink at HP ≤ 20)

| Att | F1 (32→) | F2 | F3 | Died | Kills | Gold | Turns | Potions left |
|---|---|---|---|---|---|---|---|---|
| 1 | (acc. desc.) | 26→0 | — | F2 | 5 | 48 | 148 | 0 |
| 2 | →30 | 30→25 | 25→0 | F3 | 14 | 114 | 308 | 0 |

- Attempt 1 stepped onto the stairs mid-clear on floor 1 (the known
  driver weakness — it entered floor 2 at 26 HP with only 1 kill and the
  Rusty Sword) and died on floor 2. Attempt 2 cleared floors 1–2 cleanly
  (F1 32→30, 3 kills; F2 30→25, 8 kills, Knight's Blade) and died on
  floor 3 at 308 turns. No run reached the Bone King, so no boss-floor or
  win screenshots exist from this loop (`loop2-73/74/75` were never taken).
- **No win is not a regression signal:** the one-line H-01 fix and the
  additive gamepad/a11y changes touch no balance code, and the live record
  across all verification is now 2 wins in 25 attempts (~8%), in line with
  the builder's claimed ~7.6% bot win rate. Both losses were combat deaths
  with 0 potions left, the same dominant cause as every prior batch.

#### Accessibility correction — the first live probe was measured wrong

The `A11Y-LIVE` check inside the win driver reported
`startFocusable: false, againFocusable: false, outlineStyle: "none"` —
but it measured the buttons **after** Enter had hidden their screens
(`display:none` cannot take focus) and used script `.focus()`, which does
not trigger `:focus-visible`. That was a probe error, not a game defect.
A dedicated driver (`loop2-a11y-focus.mjs`, real Tab keys, buttons tested
while their screens are visible) gives the true result — **all three PASS**:

| Button | Tab focus | `:focus-visible` | Outline |
|---|---|---|---|
| `startBtn` (start screen) | activeElement ✓ | true | solid 3px, rgb(233,196,106) = gold `#e9c46a` |
| `drinkBtn` (HUD, mid-run) | activeElement ✓ | true | solid 3px, gold |
| `againBtn` (death screen, died F2 in 55 steps) | activeElement ✓ | true | solid 3px, gold |

Evidence: `loop2-a11y-focus-stdout.log`, `loop2-log-a11y-focus.json`,
`shots/loop2-80-focus-start.png`, `shots/loop2-81-focus-again.png`.
Console problems `[]`.

## 5. Store assets + docs (step 5 — A-04 / A-07 / A-08)

Folder: `~/workspace/demo-windows-20261127/dungeon-crawler/store-assets/`

- **5 genuine screenshots**, copied byte-identical from
  `~/workspace/dungeon-crawler-verify/shots/` (md5s verified equal to
  sources; no edits, no upscaling):
  - `01-start-screen.png` (1280×800) — title screen, baseline 2026-11-27
  - `02-combat.png` (1280×800) — live combat, baseline 2026-11-27
  - `03-boss-floor.png` (1280×800) — Bone King floor, winning run 2026-11-29
  - `04-win-screen.png` (1280×800) — "👑 Victory!" 5 / 25 / 221, same run
  - `05-phone-play.png` (780×1688) — phone gameplay with touch pad, 2026-11-27
  - `PROVENANCE.md` names each shot's source run/file, resolution, and md5,
    and states the honest limits (pre-Loop-2 file; desktop shots are
    1280×800, not any store's required size — re-capture at the store's size
    if needed, never upscale; phone shot is an emulated viewport, not a
    physical phone). Fresh Loop 2 captures (`shots/loop2-*.png`) should
    replace these before submission.
- **`store-description.md`** — honest draft (short description, "About this
  game", controls, system requirements). No invented features. Gamepad
  support is deliberately **not** claimed in the copy — the code exists and
  is harness-verified, but no human has tested it on real hardware (O-10);
  the draft says so in a marked note. Price / publisher / support are
  `[TO DECIDE]` — not guessed.
- **`privacy-policy.md`** — draft, accurate to verified facts (checked
  2026-11-30 against the final file + `main.js`): 0 web addresses, 0
  `fetch`/network calls, 0 storage/analytics/tracking uses; the launcher
  loads only the local file and blocks other navigation; no accounts, no
  saves, no ads, no purchases, nothing leaves the device. Entity name,
  contact, and publication date are `[TO SUPPLY]`; the draft must not be
  published by an agent (O-07).

## 6. ZIP (step 6 — A-03, ZIP half)

- `DungeonCrawler-win32-x64.zip` in the project root:
  **157,913,581 bytes**, SHA-256
  **`08a548ed43f8490403ef43c57505d8ad8d597d3e8c4413fb7a141b59f0447eee`**.
- Integrity: 80 entries, contains `DungeonCrawler.exe` and
  `resources/app/app/index.html`, contains **no** `default_app.asar`,
  `testzip()` returns `None` (OK).
- **Nothing was uploaded anywhere** — uploads are the parent's browser step.
  The ZIP has not been unzip-and-run tested (that needs real Windows, O-01).
- No installer (Inno Setup) was built — it needs Wine or Windows (A-03).

## 7. What agent-side gaps remain after this loop

Closed or advanced this loop: A-02 icon art (file exists, unverified in exe
+ unapproved), A-04 screenshots (genuine set + provenance), A-07 store
description (draft), A-08 privacy draft, A-09 gamepad code (implemented +
harness-verified, hardware test still open), A-10 accessibility code fixes
(partial: focus visibility + aria-live confirmed + focusable buttons;
no full audit yet), A-03 ZIP (built + hashed; installer still open),
rebuild staleness (dist now matches the final file).

Still open (agent-side): A-01 version stamping (gated on Wine/Windows +
O-02/O-06 + icon approval; must be re-run after every rebuild), A-03 Inno
Setup installer (gated on Wine/Windows), A-05 capsule/key art (not
started), A-06 trailer (not started), A-11 Electron security audit
(not started), re-capturing store screenshots from the final Loop 2 file
at the target store's required sizes.

Still open (owner-only, unchanged): O-01 real-Windows exe execution (top
blocker), O-02 Wine decision, O-03 Steam partner account, O-04 Store
decision, O-05 code signing, O-06 price/publisher/legal/support, O-07
privacy publication, O-08 human playtests, O-09 sound by ear, O-10
gamepad hardware test, O-11 accessibility human audit.

## 8. Files produced / touched this loop

- `app/index.html` — md5 `2ca0f60c…`, 756 lines (gamepad + a11y).
- `icon.png`, `icon.ico` — new.
- `store-assets/` — new (5 PNGs + `PROVENANCE.md`, `store-description.md`,
  `privacy-policy.md`).
- `dist/DungeonCrawler-win32-x64/` — rebuilt, verified matching.
- `DungeonCrawler-win32-x64.zip` — new (157,913,581 bytes).
- `~/workspace/dungeon-crawler-verify/loop2-gamepad-harness.cjs`,
  `loop2-gamepad-harness-stdout.log`, `loop2-death.mjs`,
  `loop2-death-stdout.log`, `loop2-log-death.json`, `loop2-win.mjs`,
  `loop2-win-stdout.log`, `loop2-log-win.json`, `loop2-a11y-focus.mjs`,
  `loop2-a11y-focus-stdout.log`, `loop2-log-a11y-focus.json`,
  `shots/loop2-*.png` (7: 60-death, 61-restart, 70-log, 71-darkness,
  72-combat, 80-focus-start, 81-focus-again) — verification evidence.
- `HARDEN-LOOP2.md` (this file).
- NOT touched: `~/workspace/ts-spaces/dungeon-crawler-demo/index.html`
  (still `2a93d368…`), `main.js`, `scripts/stage-win32.js`,
  `package.json`. No Wine installed, no exe stamping attempted, no uploads.
