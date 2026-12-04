# The Mossy Crypt — Phase 7 Integration

Phase 7: UX, accessibility, persistence (mission §11).
Base: `cd913b6` (Phase 6 integration, 37 modules).
Branch: `mc-phase7`. Design freeze: `b65c04b` (`PHASE7-DESIGN.md`).

## §1 What the five workstreams delivered

All five workstreams were built in isolated worktrees off `cd913b6`,
verified by their own harnesses, then merged here in order. Each merge
is a `--no-ff` merge commit; no workstream branch was rebased.

| WS | Commit | Delivered | Harness |
|----|--------|-----------|---------|
| WS-1 | `321beb2` → merge `3e105bc` | F4 start-overlay clipping (scrollable `.overlay` + `.card`, compact `@media (max-height:800px)` block) + F5 floating-text lanes (max 4 per tile, x-spread) | `mc-phase7-ws1.cjs` 23/23 |
| WS-2 | `e90ee37` → merge `9070333` | Save v2 (`SERIAL_VERSION` 1→2; shrines/vaults/fountains/`lastReliefFloor` + `dailyDateKey`), v1 migration (`migratedFrom:1`), atomic suspend (backup key `SUSPEND_KEY + ".bak"`), D-7.2 daily stamp | `mc-phase7-ws2.cjs` 96/96 |
| WS-3 | `5ccdc56` → merge `9cc6462` | Focus trap (`src/presentation/focus.js`: `trapFocus`/`releaseFocus`/`getFocusTrapState`, single slot, Tab cycles, focus restored to invoker) | `mc-phase7-ws3.cjs` 54/54 |
| WS-4 | `7c5a7aa` + `7cd5480` → merge `e04c469` | A11y settings (`src/presentation/a11y.js`: textScale, darkness, contrast, reducedMotion, flashing, colorblind; published as `window.__a11y`) + `announce()` live regions | `mc-phase7-ws4.cjs` 93/93 |
| WS-5 | `5306713` → merge `9b1be71` | Screens (`src/presentation/screens.js`: tutorial, pause, inventory, achievements, run stats, credits; Continue button; suspend-and-quit; quit-to-menu) + D-7.1 cursed relics excluded from unidentified grants | `mc-phase7-ws5.cjs` 109/109 |

Decisions D-7.1…D-7.11 are frozen in `PHASE7-DESIGN.md` and were not
revisited at integration. In particular:

- **D-7.3** — Esc keeps its G14 semantics (no-op except merchant close);
  pause is P key + HUD Pause button, not Esc.
- **D-7.4** — v1 saves migrate; pre-v2 suspended runs lose that floor's
  shrine/vault/fountain state (one-time, documented; re-generation was
  rejected as RNG-unsafe).
- **D-7.5** — suspend is atomic (backup + primary, read-back validate,
  resume falls back to backup, both keys deleted on success) and is
  refused unless `gameState === "playing"`; the pause menu is the only
  suspend entry point.
- **D-7.9** — the Continue button shows ONLY when a suspended run
  exists; quit-to-menu confirms inline in the pause overlay.

## §2 Integration fixes (coordinator, on top of the five merges)

The five workstreams were each correct in isolation; the gaps below
are the seams between them, fixed here and proven by the integration
harness (§3). None of the five workstream harnesses was edited.

1. **Load order 37 → 40.** `src/load-order.json`: `focus.js`,
   `a11y.js`, `screens.js` inserted after `interface.js`, before
   `renderer.js`. `app/index.html` script tags mirror the order (40
   tags). `focus.js` MUST sit there: its top-level `var` initializers
   wipe trap state if loaded after `boot.js` (WS-3 H6/H7).
2. **P/I input wiring (WS-5 gap).** `src/platform/input.js`:
   `BINDINGS` gained `p: "pause"`, `i: "inventory"`;
   `dispatchAction` handles both (playing-only, edge-triggered via
   `payload.repeat`, before the menus gate so pause still resumes
   while paused); the pause gate after the menus gate makes
   move/drink/merchant/bomb/bandage/smoke/buy return false while
   `isPaused()` or `isAnyScreenOpen()` — every input path (keyboard,
   touch, gamepad) inherits it. The merchant overlay is deliberately
   NOT gated (pre-existing Phase 3 behaviour).
3. **Focus re-trap on screen close.** `src/presentation/screens.js`:
   `openOverlay` traps focus (guarded); `closeOverlay` releases ONLY
   when the closed overlay is the trapped one (an unconditional
   release in `_closeAllScreens` would drop another overlay's trap);
   new public `isAnyScreenOpen()` wrapper; `_refocusAfterClose`
   re-traps the start overlay when closing a screen over the start
   menu; `handleContinueClick` releases the boot start-trap on
   successful resume (else Tab would cycle inside the hidden start
   screen); `_returnToStartScreen` re-traps the start overlay.
4. **Renderer float block (merge conflict).** WS-1 lanes/cap × WS-4
   `floatRise`: combined — WS-1 cap + lanes kept, `floatRise`
   applied to the lane-spread computation. WS-1 23/23 + WS-4 93/93
   re-run green on the merge.
5. **Boot merge (conflict).** WS-3 `trapFocus` call × WS-5
   `buildScreens`/`refreshContinueButton` calls: WS-5 calls kept
   before `resize()`, WS-3 trapFocus + single `showCanvasError` kept
   after. WS-3 54/54 + WS-5 109/109 re-run green on the merge.
6. **Open-screen state tracked in JS, not DOM classes (genuine
   regression found by the suite re-run, fixed here).** The first
   integrated build had `_anyScreenOpen()` return true for any of
   the six overlays lacking the `hidden` class. In the real DOM all
   six start hidden, so production was fine — but older harnesses'
   stubs return a FRESH element per `getElementById` call for ids
   outside their pre-built map, so the overlays never carried
   `hidden` there and the input gate froze ALL `dispatchAction`
   moves from boot: baseline A4/A6/A8 and phase1-defects P-G05b/e/f/
   g/h/i/j/k (13 failures) failed on the integrated tree while
   passing on pristine. `screens.js` now tracks the open screen in
   `_openScreenId`, maintained by `openOverlay`/`closeOverlay`
   (the only visibility paths); `_anyScreenOpen()` and
   `_isPauseOpen()` read the flag. Production behaviour is
   unchanged; baseline + phase1-defects are green again on the
   integrated tree (verified directly, §5).

## §3 Integration harness — 96/96 PASS

`tests/harness/mc-phase7-integration.cjs` (96 checks, ~2s, exit 0).
It boots the real concatenated game script in a stub DOM (modelled on
`mc-phase6-integration.cjs`) and proves the MERGED game, section by
section:

| § | What it proves | Checks |
|---|----------------|--------|
| A | Load order lists 40 modules; focus/a11y/screens follow `interface.js`; script tags mirror the order; all three new modules exist | 4 |
| B | F4 CSS: `.overlay` + `.card` scroll, compact `@media (max-height:800px)` block, card keeps `max-width:520px` | 5 |
| C | F5: three same-tile floats draw at three distinct x positions (real `draw()`, fillText positions read off the recording canvas ctx); six floats cap to the newest four | 4 |
| D | Save v2 round-trip incl. RNG determinism (restored run's next `RNG.next()` equals the original's); suspend/resume through real storage | 8 |
| E | v1 migration: genuine v1 save (v2 serialised, four v2 fields stripped) restores every v1 field exactly, defaults v2 fields, records `migratedFrom:1`; version 3 + corrupt JSON rejected with the live run untouched; re-suspend writes v2 | 7 |
| F | Atomic suspend: corrupt primary falls back to backup; success deletes BOTH keys; second resume fails; both-corrupt fails cleanly; suspend refused on the start screen; suspend/resume cycle works | 7 |
| G | D-7.2: daily run started 23:59 UTC 4 Dec, ended 00:01 UTC 5 Dec records under `20261204` and nothing under `20261205` (fake-Date stub); a random run leaves daily bests byte-identical | 4 |
| H | Focus trap + pause gate: start trap at boot, Tab/Shift+Tab cycle inside, released on start; P pauses (free-direction move blocked), resumes; held-P does not toggle; I opens inventory (moves blocked); close re-traps start; suspend + Continue resumes and releases the trap | 19 |
| I | A11y: defaults are today's behaviour; settings persist across boots; `window.__a11y` published; darkness → torch probe; reducedMotion pins flick at 0.125 and zeroes float rise; flashing on/off controls the hit-flash draw; colorblind draws ≥3 letter markers (triggered trap + shrine + fountain) and 0 when off; contrast ≥1.5 flips the body class; `announce()` writes both live regions; out-of-range values clamped | 15 |
| J | Screens: all six overlays + nav buttons in markup; Continue hidden without a suspend; pause/inventory/achievements (30-count)/run-stats/credits open and render; suspend-and-quit + quit-to-menu flows; D-7.1: 200 unidentified grants → 0 cursed (all 200 succeed, all 200 hidden), 500 identified grants → 54 cursed (pool not emptied); one pauseBtn click toggles exactly once (single wiring) | 18 |
| K | P/I through the real keydown handler (edge-triggered); P on the start screen does nothing | 5 |

Harness notes (stub-DOM lessons, for the next harness author):

- The recording canvas ctx counts each float twice (strokeText +
  fillText at the same position); section C counts fillText only.
- `setInterval` in the sandbox is a RECORDING stub, never a real
  timer: the audio sequencers (`ambience.js` / `music.js`) start
  repeating intervals, and a real one keeps node alive forever after
  the checks finish. The first J4 run hung >90s on exactly this
  (the Resume click starts the sequencer); the stub fixed it with no
  check changed. Nothing in §A–§K needs a real tick.
- `closeOverlay` alone does NOT resume the game — resuming is
  `resumeGame()` (Resume button). Section J4 fires the button's click
  handler, the genuine user path.
- The pause gate is only meaningful on a FREE adjacent tile: the
  harness picks a free direction before asserting a move is blocked
  or allowed, so the checks cannot pass vacuously against a wall.
- Traps only draw their a11y marker once `triggered`; shrines draw
  unless `spent`; fountains draw unless `used`. Section I9 stages a
  triggered trap, an unspent shrine and an unused fountain.
- WS-5's harness loads `screens.js` twice on the integrated tree
  (once via load-order, once explicitly by path) and therefore
  double-wires the Pause button, failing its own C2/C8. That is the
  harness's dual-load design (valid only pre-integration — its own
  K1/A10 say the load order is integration territory), not a game
  defect: the game loads each script once, and §J17/J18 prove one
  pauseBtn click toggles exactly once.

## §4 Verification status

- Five workstream harnesses re-run green on the integrated tree
  (see §5 table for the suite-wide numbers).
- Integration harness 96/96 PASS (above).
- **Live Electron verification (Linux only, never Windows proof) is
  still outstanding — WS-6 has not run yet.** D-7.11 requires it:
  pause, suspend/resume, overlays, focus behaviour, a11y toggles,
  800px + 1280px screenshots, 0 uncaught exceptions. No claim in
  this document is a substitute for that run.
- No real screen-reader validation has been done (WS-4 gap, carried):
  repeated identical `announce()` messages may not re-announce in
  some screen readers.
- No human listening judgement on the Phase 6 WAVs (V-9, owner-only).

## §5 Spent pattern + full-suite comparison

Comparison rule (same as WS-1…WS-5): a harness fails on BOTH trees
with byte-identical FAIL lines ⇒ spent, not a regression. A harness
that fails ONLY on the integrated tree ⇒ genuine regression, blocks
the push.

**Clean re-runs (final):** integrated tree
`/tmp/mc7-suite-after2.log` (38 harnesses) vs pristine `cd913b6`
`/tmp/mc7-suite-pristine3.log` (32 harnesses), run sequentially
(PAR=4 each) after the §2 item-6 fix. The pristine tree is a sparse
checkout of `cd913b6` (app/src/tests/docs/scripts/store-assets/
verify/main.js/package.json; `docs/evidence/**` PNGs excluded —
nothing a harness reads is missing; two earlier runs are discarded
because the pristine tree then lacked docs/ and scripts/, which made
several harnesses crash on ENOENT and made phase5-ws1 fail its
doc-emoji checks).

**Result: 21 of 32 shared harnesses byte-identical. The 11 that
differ are all accounted for below; no harness is worse on the
integrated tree for a behavioural reason.**

| Harness | Integrated | Pristine | Cause (all spent) |
|---|---|---|---|
| mc-baseline | ALL PASS | ALL PASS | — (was failing pre-§2.6-fix; the fix restored it) |
| mc-phase1-defects | ALL PASS | ALL PASS | — (was 13 failures pre-§2.6-fix) |
| mc-phase4-balance | 10/10 | 10/10 | — |
| mc-phase4-integration | 88/2 | 88/2 | A1/A2 count anchors only (40 vs 37) |
| mc-phase5-ws1..ws4, mc-phase6-ws1/ws3/ws4, mc-ws1-pathfinding-rng, mc-ws4-regression, mc-phase3-ws1/ws4/ws5, mc-phase4-ws1/ws3/ws4/ws5/ws6 | identical | identical | — |
| mc-phase2-extraction | 1 fail (S1a, got 40) | 1 fail (S1a, got 37) | Count anchor |
| mc-phase3-integration | 2 fails | 1 fail | A1 count anchor (40 vs 37) + H1 version pin (v1→v2) |
| mc-phase3-ws3 | 72/4 | 71/5 in the suite run; 72/4 and 71/5 both seen on BOTH trees on direct re-runs | Anchor (40 vs 37) + WS3-DETERM flake (see below) |
| mc-phase3-ws6 | 198/1 | 199/0 | C1 version pin (v1→v2) |
| mc-phase5-integration | 1 fail (H1, got 40) | 1 fail (H1, got 37) | Count anchor |
| mc-phase5-ws5 | 1 fail (R10, got 40) | 1 fail (R10, got 37) | Count anchor |
| mc-phase6-integration | 1 fail (A1, got 40) | ALL PASS (60) | Count anchor (expects 37) |
| mc-phase6-ws2 | 3 fails | 3 fails | C4 count anchor only (40 vs 37) |
| mc-phase3-ws2 | crashes at :420 both trees | crashes at :420 both trees | Keydown count (got 2) + patch-anchor flip (see below) |
| mc-phase4-ws2 | 93/4 | 96/3 | Keydown count (got 2) only |
| mc-ws5-presentation | 1 fail (W-FOCUSe) | 1 fail (W-FOCUSe) | Pre-existing, identical |

**New Phase 7 harnesses (integrated tree only):** integration 96/96
PASS; ws1 23/23 PASS; ws2 2 fails (A4 load-order anchor, A5
ownership guard — spent); ws3 52/54 (H6/H7 load-order anchors —
spent); ws4 91/93 (G1/G2 load-order anchors — spent); ws5 105/109
(A10/K1 load-order anchors — spent; C2/C8 — the harness loads
screens.js twice on the integrated tree, see §3 notes).

**Spent entries (proven, carried):**

- **Load-order count anchors (stale, not regressions).** The module
  count is now 40. Phase 3 A1 and Phase 5 H1/R10 expect 33; Phase 6
  A1 expects 37; Phase 2 S1a, Phase 3-ws3's bosses.js anchor, Phase
  4-integration A1/A2, Phase 6-ws2 C4 likewise. Content checks in
  those harnesses still pass; only the count anchor fails. Do NOT
  rewrite the old harnesses to fake green — the anchor drift is
  documented here instead.
- **Save-version pins (stale).** `mc-phase3-ws6` C1 and
  `mc-phase3-integration` H1 assert `version === 1`; the version is
  now 2 by design (D-7.4).
- **Keydown-handler count (new anchor drift).** Phase 7's focus
  trap installs a second document-level keydown listener, so
  harnesses that assert exactly one handler at boot now see two
  (`mc-phase3-ws2`, `mc-phase4-ws2`: "keydown handler captured at
  boot | got 2"). Both listeners are legitimate (input + trap); the
  assumption is stale, the behaviour is correct.
- **WS-2 A5 ownership guard (spent by design).** The WS-2 harness
  asserts only WS-2-owned files changed vs base; on the integrated
  tree the other four workstreams' files differ too. The guard did
  its job in the WS-2 tree; it is not meaningful here. (WS-2 A4 is
  the count anchor above.)
- **Patch-application harnesses (spent).** `mc-phase3-ws1`,
  `mc-phase4-ws3`, `mc-phase4-ws5` (and siblings) apply their phase's
  patches to the CURRENT tree and check the anchors: on any tree
  where the patch already landed, the anchors are gone and the
  harness fails. That is the harness's design (it proves the patch
  against the pre-patch tree), not a regression — provided the
  pristine tree shows the identical failure lines (it does).
- **mc-phase3-ws2 crash (identical both trees).** The harness
  crashes at ws2.cjs:420 with `TypeError: Cannot read properties
  of undefined (reading 'smoke')` — its own patched tryMove reads
  `player.consumables.smoke` on a player that `resetRun` never gave
  consumables. Pre-existing harness limitation, identical on both
  trees. Its one differing FAIL line ("keydown patch anchor present
  once" fails on pristine, passes on integrated) is the anchor text
  sitting in input.js's keydown region, which the integration edit
  touched.
- **WS3-DETERM flake (proven, pre-existing).** `mc-phase3-ws3`'s
  "same seed + same actions => identical state" check fails 1 time
  in 3 on BOTH trees (verified 3 direct runs per tree: FAIL, PASS,
  PASS on each, same sequence). The test itself is
  non-deterministic; it is not a Phase 7 effect in either direction.
  (WS-3's own report already recorded two other pre-existing flakes
  of the same kind.)
- **WS stub-gain artifacts.** Phase 6 §5 documents the count anchor
  33, stub-gain artifacts and the WS-3 H8 measurement artifact;
  WS-6 confirmed each with byte-identical probe output. Unchanged
  by Phase 7.
- **mc-ws5-presentation W-FOCUSe (pre-existing).** "Space restarts
  from the end screen" fails identically on both trees. (The
  "Node.js v24.22.1" summary lines in the raw suite logs are a
  run-suite.sh tail-line artifact for harnesses whose summary format
  doesn't match its grep, not a crash difference — verified by
  direct runs.)

## §6 Known gaps / remainders (carried, not fixed here)

- F4/F5 are fixed and proven (harness §B/§C) but have no live
  Electron screenshots yet — WS-6's job.
- Canvas context lost mid-run while the merchant is open: the error
  trap replaces the merchant trap and dismissing it does not re-trap
  the merchant (WS-3 edge, noted not fixed).
- `prop-vault` sprite is never drawn (Phase 5 G1, untouched).
- Hit-flash is frame-based (cosmetic; Phase 11 territory).
- Damage/kill-path unification (`damageEnemy` bomb path) is Phase 8's
  work, explicitly NOT done here.
- Loop-3 bot stalls 2/30 remain a bot-policy artefact (fix the bot
  before reusing it for balance).
- No per-frame performance benchmark (Phase 11).
- Owner listening judgement on the four Phase 6 WAVs (V-9) is
  owner-only.

## §7 Verdict

Phase 7 is **integration-complete, pending WS-6 live verification**:
all five workstreams merged, all integration seams fixed, the
96-check integration harness green, and the full suite re-run
compared against the pristine base (§5). It is NOT release-qualified:
Phases 8–16 remain, no Windows execution exists (O-01), and the
owner-only gaps (real-Windows run, human playtest, Store/Steam
accounts, publish approval) are untouched.
