# PROGRESS — checkpoint (update after every milestone)

- **Queue position:** 5 of 5 (started early by explicit owner order
  2026-12-04 21:39 IST — continuous overnight work).
- **Current phase:** **Phase 1 COMPLETE 2026-12-04 ~23:00 IST** — all 24
  defect probes green on the merged tree (see below). Next: Phase 2
  (modular extraction).
- **Branch:** `release/mossy-crypt-commercial-v1`
- **Latest verified commit:** `c45da88` (merge WS-2 potion + generation
  validation). All 5 workstreams integrated: WS-1 `6b06c25`, WS-2
  `c45da88`, WS-3 `1ad4e8a`, WS-4 `cfc3689`, WS-5 `62f6426`.
- **Completed findings:** F-01–F-05, H-01 (prior loops, re-verified by
  baseline harness 2026-12-04); G01, G01b, G02 (WS-1, `6b06c25`);
  G03, G04 (WS-2, `c45da88`); G05–G07 (WS-3, `1ad4e8a`); G08, G09
  (WS-4, `cfc3689`); G10–G15 (WS-5, `62f6426`).
- **Open findings:** none in Phase 1 scope (see AUDIT-LEDGER.md).
- **Current test results (all on `c45da88`):**
  - `tests/harness/mc-baseline.cjs`: 19/19 PASS, 5/5 consecutive runs
    (19 checks, not 20 as first reported — count corrected 2026-12-04;
    A8 now tracks the enemy OBJECT — WS-2's fix, adopted in place of the
    coordinator's kills-delta fix `42ded4a`; verified 200/200 pass +
    50/50 sabotage-fail by WS-2. P-G09b probe hardened by the coordinator
    — king isolated; 10/10 stable).
  - `tests/harness/mc-phase1-defects.cjs`: **ALL 24 PROBES PASS** (0 fail).
  - `tests/harness/loop2-gamepad-harness.cjs`: 30/30 PASS.
  - `tests/harness/mc-ws1-pathfinding-rng.cjs`: 11/11 PASS.
  - `tests/harness/mc-ws4-regression.cjs`: 12/12 PASS.
  - `tests/harness/mc-ws5-presentation.cjs`: 31/31 PASS.
  - Note: WS-1, WS-2, WS-4 and WS-5 all reported their baselines as
    "20/20" — the file contains 19 checks; the count error is theirs,
    not a code change. Coordinator re-ran every harness independently
    before merging.
- **Failed acceptance gates:** all §21 gates OPEN (see FINAL-ACCEPTANCE.md).
- **External blockers:** O-01 real-Windows execution (top); O-02 Wine
  decision; O-03/O-04 store accounts; O-05 signing; O-06 commercial
  decisions; O-08/O-09/O-10/O-11 human checks. Full list: OWNER-ACTIONS.md.
- **Artifact hashes:**
  - Starting ZIP: 157,913,581 B, SHA-256
    `08a548ed43f8490403ef43c57505d8ad8d597d3e8c4413fb7a141b59f0447eee`
    (verified 2026-12-04).
  - `app/index.html` baseline md5: `2ca0f60c368fd686684c251b7706a86f`
    (756 lines, Loop 2 file).
- **Next concrete action:** parent pushes branch
  `release/mossy-crypt-commercial-v1` to GitHub via the website route
  (push manifest in the coordinator's report); then Phase 2 (modular
  extraction) begins.

## Phase 2 — modular extraction (2026-12-04, branch `mc-phase2`, base `c01e2a1`)
- **Done:** the 1,259-line single-file game is split verbatim into 13
  classic-script modules under `src/{core,dungeon,combat,presentation,
  platform}` + `src/load-order.json` (split map:
  `docs/release/PHASE2-SPLIT-MAP.md`). `app/index.html` loads the 13
  `<script src="../src/...">` tags in load order; all 6 vm harnesses run
  the modules via `tests/harness/load-game.cjs`; `scripts/stage-win32.js`
  now stages `src/` into the packaged app.
- **Verification (2026-12-04, all exit 0):** mc-baseline 19/19,
  mc-phase1-defects 57/57 (was 53, +4 new), mc-ws1-pathfinding-rng 11/11,
  mc-ws4-regression 12/12, mc-ws5-presentation 33/33,
  loop2-gamepad-harness 30/30, mc-phase2-extraction 32/32 (incl. union
  check + 2 seeds × 300 driven steps old-vs-new equivalence). **Total
  194 checks, 0 failures.** Live Electron driver
  (`verify/drive-verify.cjs`, Linux Electron 45.5.0 under Xvfb): ALL
  CHECKS PASSED — launch, Enter start, arrow movement, bump-attack kill
  (kills 0→1, gold 0→4, hp 26). Screenshots visually confirmed (start
  overlay + live board with torch radius, damage numbers, combat log).
  `npm run pack` verified: `src/` lands in
  `dist/.../resources/app/src/` (exe SHA-256
  `20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd`,
  238.8 MB); `dist/` removed before commit.
- **Latent Phase 1 defect found + fixed in Phase 2 (keyboard start):**
  `src/platform/input.js` returned early when focus was on startBtn/
  againBtn, relying on the button's native click — but it had just
  `preventDefault()`ed the keydown, which cancels that click, so
  Enter/Space could NEVER start the game from the keyboard (mouse click
  worked; vm harnesses masked it — their fake events carry no
  `ev.target`). Fix: delete the early return, always
  `dispatchAction("start")` (menu gate ignores a second start). New
  probes P-G05m–P-G05m4 (verified to FAIL on the old handler, PASS on
  the fix); W-FOCUSh/i/j/k updated from the buggy contract to the
  corrected one. Full detail: PHASE2-SPLIT-MAP.md "Known intentional
  deviation".
- **Still open:** parent pushes branch `mc-phase2` to GitHub via the
  website route (push manifest in the coordinator's report); then
  Phase 3 (commercial roguelike expansion) begins. O-01 real-Windows
  execution still owner-only.

## Phase 5 — art: emoji renderer replaced (2026-12-04/05, coordinator integration)

- 58 original procedural vector sprites (4 classes, 20 enemies, 4 bosses,
  10 biome tiles, 8 props, 8 items, 3 traps, elite star); `sprites.js`
  engine (registry, drawSprite, deterministic hash, guarded atlas cache).
- Zero emoji in any rendered path (board, HUD, end screens, mute button,
  log strings, 622 fillText texts checked live). Retained as inert data
  only: `glyph:` fields, `TRAP_GLYPH`, ★ text star.
- New integration harness `mc-phase5-integration.cjs`: 33/33 PASS (real
  engine + real renderer). Full suite green: baseline, Phase 1 defects,
  Phase 2 extraction, Phase 3 integration 84/84, Phase 4 integration
  90/90, balance 10/10. Spent-section deltas documented in
  PHASE5-INTEGRATION.md §4 (mc-phase4-ws4 80/10 → 78/12 = §6 fountain
  anchor consumed by the renderer rewrite; mc-phase3-ws2 Node crash and
  mc-ws5-presentation W-FOCUSe pre-existing).
- Live Electron (Linux, Xvfb, cached 45.5.0) drive-verify: ALL CHECKS
  PASSED. Genuine screenshots:
  `docs/release/phase5-screenshots/screenshot-{start,after-kill}.png`.
- Known gaps: `prop-vault` never drawn (no vault board draw); no
  per-frame perf benchmark (Phase 11); no human artistic review yet.
- Still open: parent pushes branch `mc-phase5` to GitHub via the website
  route (push manifest in the coordinator's report); then Phase 6
  (professional audio) begins. O-01 real-Windows execution still
  owner-only.

## Phase 6 — audio: professional sound design (2026-12-05, coordinator integration)

- 4-bus WebAudio engine (`audio.js`): master/music/ambience/SFX gains,
  `tone()` choke point kept, mute blocks AC creation; `synth.js`
  primitives (seeded noise, pluck, pad, thump, shimmer — cosmetic RNG
  only, gameplay RNG untouched).
- 24 named SFX (11 legacy + footstep, sword, armor, enemyAttack, coin,
  merchant, trap, secret, relic, achievement, uiClick, heal, bossRoar)
  wired to real call sites, each firing exactly once per action.
- Ambience (drone, wind, drips, rumble; per-biome table, all 5 biomes)
  + procedural music (menu motif, boss intro/theme with per-boss roots,
  death sequence, victory arpeggio) via lookahead sequencer.
- Controls: 4 volume sliders + mute on the start screen, persisted in
  meta `settings.audio` (legacy `sound:false` migrates once), applied at
  boot without creating an AudioContext; blur/tab-hidden suspends,
  focus/visible resumes, never while muted.
- New integration harness `mc-phase6-integration.cjs`: 60/60 PASS (real
  engine + real persistence + shared fake AC). Full suite green except
  documented spent sections: older harnesses' hardcoded "33 modules"
  counts, WS stub anchors, WS-3 H8 measurement artifact (achievement
  fanfare precedes boss plucks — root proven present by probe),
  WS-4 recording-stub artifacts (behaviours re-proven by the
  integration harness). No test re-baselined. Balance 10/10 re-run by
  the coordinator on the integrated tree.
- Integration caught a real gap: index.html script tags lacked the 4
  new modules (load-order alone does not load them in the browser).
- Known gaps: no live Electron verification or human-listenable WAV
  render yet (WS-6); no human listening judgement yet; F4/F5 and
  Phase 4 remainders untouched.
- Still open: parent pushes branch `mc-phase6` to GitHub via the website
  route (push manifest in the coordinator's report); then Phase 7 (UX,
  accessibility, persistence) begins. O-01 real-Windows execution still
  owner-only.
