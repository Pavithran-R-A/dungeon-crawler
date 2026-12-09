# PROGRESS — checkpoint (update after every milestone)

## Wave 10 — MC9 integrated (2026-12-08, branch `ws-mc9-integrated-wave10`, tip `d279b8f`)

Alt1 integrated + ws5 re-baseline merged (`1676597`, `--no-ff`, zero
conflicts). 8 files vs the Wave 9 tip; every blob verified; all six
combat parameters intact in the merged `combat.js`; `relics.js` zero
diff. Evidence: `MC9_WAVE10_INTEGRATED_EVIDENCE.md` +
`MC9_ALT1_EVIDENCE.md`.

- **§7 Alternate 1 (difficulty-scoped Arm B cap): PARTIAL — 2 of 3
  acceptance criteria met; NOT accepted as a complete fix; KEPT as a
  component (coordinator §13 decision).** Delver max-3 strikers F16–24;
  pooled n=192 Delver wins 61/192 = 31.77% → **39/192 = 20.31%**
  (point estimate in band; Wilson [15.2%, 26.6%] straddles the 25% top);
  Wanderer byte-identical 8/192 = 4.17% (0/288 paired divergences);
  F25 deaths 2 → 1. Criterion (i) FAILS: pooled Delver F16→F20 only
  0.902 → 0.794 (bar ≤0.70). Falsifier does NOT fire — the cap IS a
  binding constraint, just not a sufficient one pooled. No second
  mechanism, no escalation to max-4.
- **Fresh seeds 61–84 (first use of the reserved range, 288 runs): the
  batch alone PASSES bands (driver exit 0).** Delver **22/96 = 22.92%**,
  Wanderer 4/96 = 4.17%, Nightmare 0/96. Measurement only; no parameter
  changed based on it.
- **POOLED (all four seed sets, n=288/difficulty, 864 runs) — the
  CURRENT figures:** Delver **61/288 = 21.18%** (Wilson [16.9%, 26.3%]
  — point estimate in band, CI STILL STRADDLES the 25% top → "in band"
  is NOT confirmed); Wanderer **12/288 = 4.17%** [2.4%, 7.1%] (point
  estimate in band); Nightmare **1/288 = 0.35%** [0.1%, 1.9%] (in band
  CONFIRMED). Seeds 13–24 reproduction EXACT (144/144). The 0/400
  Wave 2 figure is SUPERSEDED as the current measurement. Promotion
  still FAILED in the strict sense (Delver not statistically confirmed;
  two-clean-cycles unmet). No further tuning in Wave 10.
- **INT-09-01 CLOSED:** ws5 re-baseline `b49dec5` re-derived the
  Sovereign DPS model with the cap; `mc-phase8-ws5` **98/98, exit 0**.
- Verification on the integrated tree: `run-suite.sh` **14 exit 0 /
  27 exit 1 / 3 exit 124 / 1 exit 2** (45 harnesses). Moves vs the Wave 9
  + ws5-rebase baseline (13/28/4/0), all explained and benign (ws5
  1 → 0; cap1200 124 → 2, completed with BANDS FAIL; ws4 1 → 0
  transient gone). **All 15 key harnesses at exact counts, all exit 0**
  (alt1 25/25, armb 25/25, arma 24/24, f6dose 22/22, f21mech 25/25,
  ws5 98/98, ladder 765/765, mc122-125 136/136, mc121 4671/4671,
  mc117-120 139/139, mc126-127 54/54, milestone 125/125, relic-choice
  93/93, mc102 56/56, mc111-113 61/61; ws2 10,000/10,000 ALL PASS).
  No new failure.
- Still open: MC-051/MC-084 (P0), MC-092, MC-118, MC-129–MC-141 (new
  Wave 10 audit findings, verified in source at `d279b8f` — see
  AUDIT-LEDGER.md), 27 of the 42 historical ledger IDs, INT-07-01
  closed (Wave 8), LADDER-STALL closed (Wave 8), Electron 45.6.1 bump
  (owner), store-assets replacement, MSIXVC open question.
  Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 9 — MC9 integrated (2026-12-08, branch `ws-mc9-integrated-wave9`, tip `b5c00ec`)

Single-line tip (F21 mechanism already contains Wave 8 + Arm A + Arm B
+ F21) plus the owed `mc9-armb.cjs` F21 re-baseline and two fresh paired
sweeps. Evidence: `MC9_WAVE9_INTEGRATED_EVIDENCE.md` +
`MC9_BALANCE_ANALYSIS_WAVE9.md`.

- **Arm A (F16–19 dose 28%) KEPT as a component** (`mc9-arma.cjs`
  24/24); **Arm B (max-2 adjacent strikers, F16+) KEPT as a component**
  (`mc9-armb.cjs` re-baselined for the F21 dose numbers, 12/13 →
  **25/25**); **F21 mechanism (F21–24 dose 28%) KEPT as a component**
  (`mc9-f21mech.cjs` 25/25).
- **Tuning seeds 13–24 (144 runs):** Delver **11/48 = 22.92% (in
  band)**, Wanderer 1/48 = 2.08% (below band), Nightmare 0/48;
  F20+→F25 Delver 0.611; F25 deaths 0. Reproduction EXACT (144/144
  cells identical to the F21 arm JSON).
- **Fresh seeds 25–36 (144 runs): the candidate does NOT reproduce its
  tuning-set band position off the tuning set.** Delver **21/48 =
  43.75% (ABOVE the 25% band top; Wilson [30.7%, 57.7%] entirely above
  it)**, Wanderer 3/48 = 6.25% (IN band — first Wanderer in-band result
  on any candidate), Nightmare 1/48 = 2.08% (in band; first Nightmare
  win on this line). The gap is deep-game conversion, not early game.
  No parameter change was made from the fresh measurement.
- **INT-09-01 (new): `mc-phase8-ws5` 89/9 — Sovereign DPS model stale
  under the Arm B cap** (3rd mite crowded out from turn 23; probe 28 =
  10 + 2×9). Harness-update debt, NOT a game regression, NOT fixed in
  Wave 9 (closed in Wave 10 by the ws5 re-baseline).
- Verification on the integrated tree: `run-suite.sh` **12 exit 0 /
  29 exit 1 / 4 exit 124 / 0 exit 2** (45 harnesses). Two moves, both
  dispositioned: `mc-phase8-ws4` 0 → 1 in the suite run only
  (individual re-run 22/0 — transient); `mc-phase8-ws5` 0 → 1 (GENUINE
  — INT-09-01). `mc-phase3-ws3` 72/4 → 71/5 (WS3-DETERM known flaky).
  Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 8 — MC9 integrated (2026-12-08, branch `ws-mc9-integrated-wave8`, tip `14e5875`)

Three Wave D round-2 components merged `--no-ff` (f6dose-confirm,
ladder, mc125-live) + the M2 sweep JSON. Evidence:
`MC9_WAVE8_INTEGRATED_EVIDENCE.md`, `MC9_M2_EVIDENCE.md`.

- **M2 combined arm (milestones + §4.4 + weapon accessibility + MC-121
  tier limits) — FAILS as a balance fix.** Delver **0/48**, Wanderer
  0/48, Nightmare 0/48 on `abb40c0` (paired seeds 13–24, 144 runs);
  Delver mean floors 12.94 (below M1 alone 13.02 — SUB-ADDITIVE: the
  clamp takes back more deep power than weapon accessibility added).
  φ = 0.00 (F10+→F25 0/29 Delver). Binding constraint is the deep game,
  not F6. Held-out seeds NOT run (gate not met). No retune attempted.
- **§4.6 experiment #2 — F6–F9 damage dose 10%: KEPT (confirmed).**
  Delver F6→F10 0.630 → **0.783**, Wanderer 0.500 → 0.639 (dose-only);
  F6–F9 deaths 42 → 31. Dose effect preserved exactly on the
  integrated tip. `mc9-f6dose.cjs` 22/22.
- **Utility-aware weapon ladder: FIXED (LADDER-STALL closed).**
  `weaponNextUpgradeIdx()` + `weaponCeilingMaxIdx()`; merchant stocks
  the next-utility-rung weapon. `mc9-ladder.cjs` **765/765**.
  INT-07-01 CLOSED: `mc9-mc122-125.cjs` 122/130 → **136/136**
  (restaged W2/W3 setups + MC-125 live scroll fix A11).
- **Wave 8 baseline sweep (seeds 13–24, 144 runs):** Delver **1/48 =
  2.08%**, Wanderer 0/48, Nightmare 0/48; mean floors 14.44 / 9.85 /
  5.63; tier-4 share at F9/F10 entry 0.000 on all difficulties (MC-121
  ceiling holds). Bands still FAIL — a baseline measurement, not a
  regression.
- Verification on the integrated tree: `run-suite.sh` **14 exit 0 /
  27 exit 1 / 4 exit 124 / 0 exit 2 — IDENTICAL to the Wave 6 and Wave 7
  baselines. Zero exit-code moves.** Full-summary diff vs Wave 7 is
  exactly 4 lines, all 600 s-cap timeout CELL snapshots (timing noise).
  INT-08-01: ws2 genAttempts 1:9959, 2:39, 3:2 (deterministic
  second-order generation noise from the ladder; harness still
  10,000/10,000 PASS; file restored). INT-08-02: sweep driver overwrote
  the tracked W-BISECT file; recovered byte-identical, no loss.
  Verdict remains **NOT RELEASE-QUALIFIED**.

## Checkpoint — 2026-12-05 ~16:xx IST (Phase 8 recovery, WS-SOT)

- **Queue position:** 5 of 5 (Mossy Crypt; running in parallel with the
  Tide Table final-closure coordinator by owner-approved parallel choice).
- **Current phase:** **Phase 8 INTEGRATED, BALANCE TARGETS NOT MET** —
  owner decision 2026-12-05 ~16:04 IST: **RETUNE AND CONTINUE**. Do NOT
  accept the failed balance bands; do NOT skip the problem. Investigate
  the root cause, improve actual gameplay, validate the measurement
  methodology, continue the complete mission (Phases 9–16). Full brief:
  `~/workspace/dungeon-crawler-release-mission/MOSSY_CRYPT_OWNER_DECISION_PHASE8_RECOVERY_CONTINUATION.md`
  (§1–2). Verdict remains **NOT RELEASE-QUALIFIED**.
- **Branch (local work):** `mc-phase8-ws6` @ `6799f06` ("Phase 8 WS-6
  verification: PASS WITH FINDINGS"). Remote `mc-phase8` @ `9b9158d`
  (owner-verified 2026-12-05). **The 25-file WS-6 verification payload
  (6799f06) is NOT yet on GitHub** — push manifest:
  `~/workspace/dungeon-crawler-release-mission/MC9_WS6_PUSH_MANIFEST.md`
  (Batch 1).
- **Ancestry (verified 2026-12-05, do not assume otherwise):** local and
  remote `mc-phase8` lines are DIVERGENT parallel histories sharing only
  `main` `00d94248` as common ancestor. Remote `9b9158d` descends from
  remote `53fd687` (73 commits past it); local `6799f06` descends from
  local `release/mossy-crypt-commercial-v1` `c01e2a1` (64 commits past
  it, 96 since `main`). Their TREES are content-identical except
  `run-suite.sh` mode bit (local 100755, remote 100644; same blob
  `710f19f`). Remote `9b9158d` is NOT an ancestor of `6799f06`. See
  manifest §"Ancestry reconciliation".
- **Integrated-branch proposal (WS-SOT):** create NEW branch
  `release/mossy-crypt-commercial-v2` on the website from the post-push
  remote `mc-phase8` tip (after Batch 1 + Batch 2). Do NOT fast-forward
  `release/mossy-crypt-commercial-v1` (remote tip `53fd687` is not an
  ancestor of the integrated line — would need a forbidden force-push)
  and do NOT touch `main`. `v2` is a dev branch, not a production /
  public-release branch. Full reasoning + exact steps in the manifest.
- **Phase 8 evidence (WS-6, `docs/release/PHASE8-WS6-VERIFICATION.md`):**
  integration harness 20/20; WS-2 generation 10,000/10,000 (re-run
  clean); WS-5 83/83; Phase 7 integration 96/96; baseline + Phase 1
  probes green; independent probe 23/23; live Electron (Linux only,
  NEVER Windows proof) 2 attempts, 0 console errors. Cap-1200 skilled
  sweep (504 runs, seeds 1–42): Delver **1/168 = 0.60%** vs band 10–25%
  **NOT MET**; Wanderer **0/168 = 0.00%** vs 3–10% **NOT MET**; Nightmare
  **0/168 = 0.00%** vs 0–5% MET. First skilled-bot win ever: seed 35,
  acolyte, Delver, floor 25, 1165 turns. Floor-3 death share **0.3383**
  (159/470) vs 0.3438 at cap 600 — spike UNCHANGED; Nightmare floor-3
  share 101/163 = 0.6196. The 1200 cap still binds (33/504 stalled at
  cap, incl. 2 on floor 25). Retune values verified live (thief/healer
  minFloor 4, Nightmare 1.2/1.3/0.85, kill potion-drop 0.40).
- **Open findings (new):** F-WS6-1 (bands not met), F-WS6-2 (floor-3
  spike), F-WS6-3 (cap truncates deep runs); MC-047–MC-053 persistence
  defects (difficulty-after-resume, save validation/transactional
  restore, false durability, consumed-save deletion, backup-only
  recovery) — see AUDIT-LEDGER.md. Test-suite rebuild required: 44
  harnesses, 15 pass / 27 fail / 2 timeouts (owner brief §6). MC-092
  (2026-12-06): that figure predates the mc9 harnesses — the runner
  excludes all 22 executable mc9 scripts, so the suite count itself
  is stale. W-BASELINE 2026-12-06 measured the runner on `a3d400e`:
  45 harnesses, 14 exit 0 / 27 exit 1 / 4 exit 124 (600 s timeout);
  the runner exits 0 despite 31 non-zero (does not propagate failures).
- **Next concrete action:** parent pushes Batch 1 (WS-6, 25 files) to
  remote `mc-phase8` via the website route, verifies per the manifest,
  then creates `release/mossy-crypt-commercial-v2` from the new tip and
  pushes Batch 2 (these doc updates, 4 files). Then: measurement audit
  (§4.1), Floor 3 spike (§4.3), controlled retune (§4.5), MC-047–053,
  test-suite rebuild (§6), Phase 9 security, Phases 10–16.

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

## Wave 1 — MC9 persistent mission (2026-12-06, branch `ws-mc9-integrated-wave1`, base `a3d400e`)

Integrated from `ws-mc9-persist-val` (MC-094–101) + `ws-mc9-mc84-93`
(MC-084–093), both merged `--no-ff`, no conflicts. D3 in
`tests/harness/mc9-persist.cjs` updated to the new MC-085 expectation
(blocked resume, `dead:false`, intact save, retry succeeds exactly once).

- MC-084 (P0): REVALIDATED-OPEN — abrupt-termination save loss confirmed;
  fix is MC-051 Option B, BLOCKED (design only).
- MC-085: FIXED — tombstone-before-restore; regression 22/22.
  MC-052 fixed via MC-085.
- MC-086: FIXED — exactly-once `resolveKill`; regression 14/14.
- MC-087: OPEN — CONFIRMED mismatch, 16/25 floors outside nominal ±10%;
  fix owned by W-MC102-110 (flag-blocked, B-7), NOT implemented.
- MC-088/089: FIXED — band-check tool hardened (provenance + coverage +
  execution validity); regression 33/33.
- MC-090: FIXED — privacy policy + docs + in-app copy now LOCAL-only accurate.
- MC-091: FIXED, verdict KEEP — boss differentiation (Matriarch double-step,
  Spore aura, Sovereign mite-on-arming, Duchess ebb, Bone King unchanged);
  behavior 16/16, boss-balance 8/8, arena EXPECTED/DODGE 1.000 all 5 bosses.
  Watch: real-floor DODGE (n=10) Duchess 7→5, Spore Mother 7→4 — re-measure
  at larger n, not a revert trigger.
- MC-092: OPEN — REVALIDATED — runner excludes all 22 executable mc9
  harnesses; Step 3 owns the rebuild (flag-blocked).
- MC-093: FIXED — this docs/release sync.
- MC-094–101: FIXED — persistence contract (cursed-relic validation, boss/
  occupancy/merchant/inventory/receipt checks, daily leak + layout
  categories); new harness `mc9-persist-94101.cjs` 191 pass / 0 fail /
  1 pending (N4 floor-pickup-at-cap guard, W-MC102-110, flag-blocked).
- W-LEDGER: 22 CONFIRMED-FIXED (G01–G15 + MC-047–050, 052, 053 — fix code
  verified at `a3d400e`, live re-run owed); 1 STILL-OPEN (MC-051 PARTIAL);
  42 UNVERIFIABLE (W01–W14, S01–S07, T01–T10, MC-054–MC-064 — no source
  definition exists; parent decision pending).
- W-BASELINE: runner on `a3d400e` — 45 harnesses, 14 exit 0 / 27 exit 1 /
  4 exit 124 (600 s timeout); runner exits 0 despite 31 non-zero.
- Still open: MC-051/MC-084 (P0), MC-087, MC-092, MC-098 N4, 42
  unverifiable IDs; sweep-driver `GAME_COMMIT` hardcodes (Wave 2
  measurement-infra item). Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 2 — MC9 persistent mission (2026-12-06, branch `ws-mc9-integrated-wave2`, base `3a88148`)

Six workstreams merged `--no-ff` in order (DPS, combat2, play,
secperf, balance, store); zero merge conflicts — both known shared
files (`app/index.html`, `main.js`) auto-merged with both sides
verified present. Evidence: `MC9_WAVE2_INTEGRATED_EVIDENCE.md` +
`MC9_WAVE2_INTEGRATED_PUSH_MANIFEST.md`.

- **W-DPS:** DPS model re-derived for the MC-091 bosses
  (`mc-phase8-ws5.cjs` 68/15 → **98/0**): Duchess ebb period 24/30/36,
  G09 −20.0/−21.1/−21.7%; Sovereign boss-only cycle 46/58/70, steady
  state atk+27/turn from turn 23, G09 −17.9/−18.3/−18.6%. DODGE
  re-measured at n=60 (Duchess 36/60, Spore 33/60) — the n=10 dip was
  small-n noise; MC-091 KEEP stands, watch item CLOSED. Boss-balance
  8/8, counterplay probe exit 0, errors 0.
- **W-COMBAT:** M2-25 lost-kill defect found + fixed at root cause
  (pierce-killed boss descended mid-swing; descend now deferred until
  the main target resolves). New 40-check combat/event integrity
  matrix 37/40 → **40/40**. M-13a/b merchant-shopping failure
  diagnosed (test-expectation + frozen v1.1 policy, not merchant
  code) and fixed in the harness: merchant tests 39/2 → **41/41**.
  Addendum harness 52/52, MC-086 14/14.
- **W-PLAY:** start screen fixed as loaded at 1280×800 (F1 overlay-card
  cap, F2 card-to-top, F3 Enter/Space explicit activation) — live
  Electron verification, all overlays open by mouse/Enter/Space, exact
  deterministic replay of the pre-fix run. New harness
  `mc9-play-start-screen.cjs` **14/14**. Audit gaps remain open:
  victory screen, Fungal Grotto, Bone Cathedral unobserved; Acolyte /
  Ranger / Nightmare unplayed; B/N/V keys, merchant re-roll, daily run
  untested.
- **W-SEC-PERF:** Electron security audit vs the official 20-item
  checklist — CSP, deny-all permission handler, webview denial,
  exact-URL navigation allowlist, `_escapeHtml()` for both
  `innerHTML` sites; new harness **46/46**. Electron 45.5.0 is one
  patch behind 45.6.1 (owner packaging decision); `file://` accepted
  as a tradeoff; fuses not flipped. Performance: enemy AI confirmed
  the bottleneck (full-floor BFS per alerted enemy, p95 ~110–125 ms
  on this VM); two behavior-identical pathfinding changes applied,
  **no win claimed** — the real fix (distance-field BFS) is a Wave 3
  follow-up.
- **W-BALANCE:** **PROMOTION FAILED** — Delver 0/400, Wanderer 0/400,
  Nightmare 0/400 on fresh seeds 101–200 (bot v1.2), Wilson CIs
  [0.00%, 0.95%]. The 23.81% / 22.92% figures were never measured on
  this code (53-commit lineage gap); they must no longer be presented
  as the current figure. F6 17.3% (not a new spike); the break is the
  F10–F14 stretch (conditional survival 57% → 7%). No retune applied
  — diagnosis next: D-1 re-measure on seeds 13–24, D-2 bisect the
  53-commit range, D-3 paired mechanism experiment. Measurement-infra
  fix: sweep drivers now resolve `GAME_COMMIT` at runtime (new
  `mc9-balance-sweep.cjs` driver + 3 legacy drivers).
- **W-STORE:** packaging + Steam/Store prep (Linux-side only, prep not
  a decision): exe renamed `TheMossyCrypt.exe`, window icon wired,
  `NOTICES.md`, Inno script written (uncompiled), `pack:linux`, Linux
  build smoke-tested (0 page errors); Windows build staged, never
  executed. Commercial recommendation: $6.99 premium + free demo, no
  IAP — owner decision owed. Store assets still depict the 5-floor
  prototype (replacement needs a worktree where `store-assets/` is
  checked out). MSIXVC open question (Electron + `runFullTrust` vs
  GDK flow, unverified).
- Still open: MC-051/MC-084 (P0), MC-087, MC-092, MC-098 N4,
  MC-102–110 (B-7), 42 unverifiable IDs, D-1/D-2/D-3 balance
  bisection (Wave 3), distance-field BFS (Wave 3), Electron 45.6.1
  bump (owner), store-assets replacement, MSIXVC open question.
  Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 3 — MC9 persistent mission (2026-12-07, branch `ws-mc9-integrated-wave3`, base `240943f`)

Three workstreams merged `--no-ff` in order (perfbfs, bisect, d3);
zero merge conflicts — disjoint files. Evidence:
`MC9_WAVE3_INTEGRATED_EVIDENCE.md` + `MC9_PERFBFS_EVIDENCE.md` +
`MC9_BISECT_EVIDENCE.md` + `MC9_D3_EVIDENCE.md`.

- **W-BISECT (D-1 + D-2):** **MC-074 CONFIRMED as the sole cause of
  the balance collapse.** D-1 paired re-measurement on the old
  held-out seeds 13–24 at the integrated candidate (144 runs, bot
  v1.2): 0/48 on all three difficulties — candidate-driven, not
  seed-driven. D-2 bisection of the 53-commit range (7 paired
  probes, same seeds/bot): Delver 12/48 → 13/48 → 10/48 through
  `1df2976` → `57182d4` → `409da73`, then **0/48 at `ffa6809`
  (MC-074)** and every commit after. F10+ reach intact across the
  boundary (24/48 → 24/48); conditional survival F10+→F15+
  71% → 0%. MC-069, MC-077, MC-078, MC-091, MC-094–101 excluded by
  the bisection. New sweep JSON committed:
  `verify/mc9-balance/sweep-validate-seeds13-24.json`.
- **W-D3 (D-3a + D-3b):** D-3a mechanism confirmation — restoring
  ONLY pre-MC-074 retirement persistence (one line, `/tmp` copy
  only, never committed) takes the candidate to Delver **9/48
  (18.75%, in band)**, Wanderer **2/48 (4.17%, in band)**, F10+→F15+
  **61%**; all 11 outcome flips dead→won, no cell diverges before
  F7. D-3b — the V12 `rangedShotTarget` port (7 lines, V12 only,
  V11 FROZEN untouched) is live: 42/144 cells diverge,
  Ranger-dominated, but wins stay **0/48 — floor effect**; the bot
  gap must be re-measured once the game is winnable again. **No
  retune applied in Wave 3.**
- **COORDINATOR DECISION (Wave 3): KEEP the honest MC-074 economy;
  retune the deep game (F10–14) to restore win rates into band —
  reverting MC-074 would reintroduce unbounded relic stacking, a
  bug, not a design.** W-RETUNE is the next authorized work (queued,
  bases on this integrated tip). Bands NOT lowered.
- **W-PERF-BFS:** single distance-field BFS per enemy turn
  (`src/dungeon/pathfinding.js` +138, `src/combat/combat.js` +6
  hook). Behavior-identity proven: **0 divergences in 80 runs /
  16,733 turns** (60 bot walks + 20 stationary sieges, SHA-256
  fingerprints identical). **No win claimed** — VM contention noise
  exceeds the effect size on every A/B leg. Pathfinding regression
  harness exit 0; secperf 46/46.
- Verification on the integrated tree: `run-suite.sh` 15/27/2/1
  (15 exit 0 / 27 exit 1 / 2 exit 124 / 1 exit 2 — corrected in Wave 4;
  the "13/28/4" figure previously written here was the Wave 2 tally, not
  the Wave 3 verification); mc9 harnesses all at expected
  counts (persist 245/245, persist-94101 191/0/1, combat-pipeline
  52/52, combat2-matrix 40/40, merchant 41/41, play-start-screen
  14/14, secperf 46/46, boss-balance 8/8, phase8-ws5 98/0,
  counterplay probe exit 0/errors 0, pathfinding-rng exit 0).
- Still open: MC-051/MC-084 (P0), MC-087, MC-092, MC-098 N4,
  MC-102–110 (B-7), 42 unverifiable IDs, D-3b bot-gap
  re-measurement (after retune), Electron 45.6.1 bump (owner),
  store-assets replacement, MSIXVC open question.
  Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 4 — MC9 balance-recovery mission, Wave A integration (2026-12-07, branch `ws-mc9-integrated-wave4`, base `4d41ce1`)

Two workstreams merged `--no-ff` in dependency order (instrument, then
mc102); zero merge conflicts — disjoint file sets. Evidence:
`MC9_WAVE4_INTEGRATED_EVIDENCE.md` + `MC9_POWER_INSTRUMENT_EVIDENCE.md`
+ `MC9_MC102_EVIDENCE.md` + `MC9_RETUNE_RECOVERY.md` +
`MC9_LEDGER42_RECONCILIATION.md`. **No retune was attempted in this
wave — instrumentation + fixes only.**

- **W-INSTRUMENT (§4.2/§4.3):** per-event power telemetry harness
  (`tests/harness/mc9-power-telemetry.cjs`) + 291 JSONs (288 per-run + 2
  summaries + 1 model table), +719,933 lines, 0 modified tracked files.
  The D-3a overlay replicates at `4d41ce1`: Delver **8/48 (in band)**,
  Wanderer **2/48 (in band)** (D-3a at `240943f` was 9/48 + 2/48 — one
  cell, inside noise). Missing capability measured: by F25 entry the
  overlay retains +12.25 atk / +40.75 max HP / +0.25 crit / +0.22 dodge
  / +0.34 lifesteal / +10.13 thorns / +19.5 potionBonus / +1.58 goldMult
  (Delver means). A grant with retirement is worth +0.07 atk vs +0.52
  without; FIFO retires oldest (lifesteal first). Baseline attack FALLS
  F11→F12 (20.63→19.33). Two cliffs: F10+→F15+ repaired (Delver
  10.5%→61.9%) but F6→F10 untouched (27.4% both models; Wanderer 19/48
  die on F6 alone). Bosses not the gate; deaths not potion/gold-starved.
  **Recommendation: §4.4 relic replacement first** (predicted ~half the
  F15 overlay gap, ~2–4 Delver wins), §4.5 front-loaded in parallel.
- **W-MC102 (§7):** MC-102–110 all FIXED at root cause (each reproduced
  before fixing; new harness `mc9-mc102.cjs` 56/56, red run 24/56 on
  base) + **MC-087 exact budget** (every floor 1.00×, 100 seeds × 25
  floors, `validateFloor` failures 0/2500; §4.6 prerequisite satisfied;
  no density calibration) + **MC-098 N4** (`tryMove` pickup gate;
  `mc9-persist-94101.cjs` now **192/0/0**) + `validateFloor`
  item-on-enemy fix. Known consequence: per-seed dungeon mapping
  changes (vault roll draws earlier) — determinism preserved,
  seed-anchored expectations may shift (see verification notes).
- **W-RECON5 (§4.1):** six failed retune candidates reconciled (864
  runs, 3 Delver wins, 0 Wanderer in all six); mission-dir docs only,
  zero repo files.
- **W-LEDGER42 (§8 / MC-114):** all 42 supplied definitions reconciled
  against `4d41ce1` — **13 CONFIRMED-FIXED / 29 STILL-OPEN / 0
  DISPROVED**; MC-114 RESOLVED as a definition problem. Mission-dir
  docs only, zero repo files.
- **Balance remains PROMOTION-FAILED (0/400 Delver, 0/400 Wanderer)** —
  instrumentation only, no retune. §4.4 experiment queued for Wave B.
- Verification on the integrated tree: `run-suite.sh` 14/27/3/1
  (14 exit 0 / 27 exit 1 / 3 exit 124 / 1 exit 2, 45 harnesses) vs Wave 3
  baseline 15/27/2/1. ONE deviation: `mc-phase8-integration` 0 → 124
  in the suite run only — individual re-run exit 0, ALL 20 CHECKS PASS,
  4m23s wall (transient capacity, not a regression). All other 44
  harnesses match Wave 3 exit codes exactly. Timeouts: `mc-phase4-balance`
  + `mc-phase8-ws3` (same long sweeps); `mc-phase8-ws6-cap1200` exit 2 =
  band FAIL as expected (504 runs, 0 exceptions). Every mc9 harness
  green: persist 245/245, persist-94101 192/0/0, combat-pipeline 52/52,
  combat2-matrix 40/40, merchant 41/41, secperf-tests 46/46, boss-balance
  8/8, phase8-ws5 98/0, mc102 56/56, play-start-screen 14/14,
  band-check-tests 33/33, measure-tests 25/25, power-telemetry self-test
  ALL PASS, pathfinding-rng exit 0, counterplay probe exit 0 / errors 0
  (arena 1200, real 150, blocked 100); guards mc85 22/22, mc86 14/14,
  mc91 16/16, mc87-gen-budget exit 0 (0/2500 validateFloor failures).
  MC-087 RNG-stream shift honestly recorded: `mc-phase8-ws2-results.json`
  re-measured on re-run (enemy counts now exactly nominal) and
  `mc9-boss-balance-results.json` re-measured duel values — both restored
  to HEAD per Wave 1–3 practice (diffs preserved in the mission dir);
  telemetry s13 JSONs overwritten by the self-test run likewise restored.
  No test was fixed or weakened.
- **Wave B integrated 2026-12-07 (`ws-mc9-integrated-wave5`, tip
  `60768e2`):** four branches, zero merge conflicts. **MC-111 +
  MC-113 FIXED** (`mc9-mc111-113.cjs` 61/61); **MC-112 (§4.5 Boss
  Milestone Boons) DESIGNED ONLY**; **§4.4 H1 REJECTED as stated
  (0/48 Delver) but mechanic KEPT for depth** (F10+→F15+ 8% → 34.6%,
  F15+ reach 2 → 9; `mc9-relic-choice.cjs` 91/91); **D-3b bot gap
  measured (+1 Delver win, inside noise; port's real effect is
  Wanderer progression; disengage diagnosis recorded)**; **F6–F10
  pressure characterized (39% survival; §4.6 quantified; experiment
  order)**. Balance remains PROMOTION-FAILED (0/400).
- Verification on the integrated tree: `run-suite.sh` 14/27/4/0
  (14 exit 0 / 27 exit 1 / 4 exit 124 / 0 exit 2, 45 harnesses) vs Wave 4
  baseline 14/27/3/1. Only exit-code move: `mc-phase8-ws6-cap1200`
  2 → 124 (600 s cap in the suite run; individual re-run exit 2, 504
  runs, 0 exceptions, BANDS FAIL — transient capacity). **New
  stale-anchor failure: `mc-phase8-integration` B6** (individual re-run
  19/20; pristine `94e394c` passes 20/20 — the §4.4 pending-offer path
  invalidates B6's synchronous-bump premise; harness update owed, not
  a regression). **MC-111 live-run guard shifts:** `mc-phase3-ws6`
  198/1 → 196/3 (C15/C16), `mc-phase7-ws2` E5/E9/F1 messages,
  `mc-phase7-ws5` 104/5 → 103/6 (D5) — harnesses predate the guard,
  updates owed. Pre-existing identical: `mc-phase3-ws4` 58/7. Every
  mc9 harness green (incl. mc111-113 61/61, relic-choice 91/91).
  Re-measurements restored to HEAD (diffs in the mission dir). No test
  was fixed or weakened.
- Still open: MC-051/MC-084 (P0), MC-092, 29 of the 42 ledger IDs,
  §4.5 staged experiment (M1 → M2 → Stage C), §4.6 experiment order
  (weapon lag first), B6 + C15/C16 + D5 harness updates for the new
  MC-111/§4.4 contracts, Electron 45.6.1 bump
  (owner), store-assets replacement, MSIXVC open question.
  Verdict remains **NOT RELEASE-QUALIFIED**.
- **Wave C integrated 2026-12-07 (`ws-mc9-integrated-wave6`, tip
  `b5a57ad` pre-ledger):** five branches, zero merge conflicts (the
  expected `src/core/state.js` overlap auto-merged with both sides
  intact). **§4.6 experiment #1 (weapon lag): HYPOTHESIS NOT ACCEPTED
  as stated, arm KEPT as a component** (F8 entry weaponAtk
  11.49→15.50 Delver; F6→F10 0.565→0.674 / 0.400→0.514; F7 tier-3
  share 0.769/0.759 vs ≥0.85; **tier-4 clamp overshoot disclosed:
  ~50–61% hold tier-4 by F9/F10 entry — clamp decision pending**;
  `mc9-weapon-lag.cjs` 833/0); **§4.5 M1 (Boss Milestone Boons)
  implemented: NOT ACCEPTED as a balance fix, mechanism VALIDATED and
  KEPT for M2** (Delver 0/48 wins; mean floors +2.35, F10+→F15+
  34.6%→62.1%, F15+→F20+ 0%→44.4%; `mc9-milestone.cjs` 125/125);
  **disengage bot policy KEPT as bot hygiene** (wins 0/144 both arms;
  deaths-with-potions 41.7%→25.0%; `mc9-disengage-tests.cjs` 21/21)
  — **secondary finding: the D-3a overlay is a no-op at `a9341eb`**
  (§4.4 rerouted at-cap grants through `offerRelic`); **F16–F19
  melee wall CHARACTERIZED** (all 9 deep Delver runs die to melee
  with potions/gold/full builds in hand; 146 telemetry JSONs);
  **harness anchors fixed** (B6→20/20, C15/C16→198/199,
  E5/E9/F1→41 pass/7 fail + same F3 crash, D5→104/109).
  Balance remains PROMOTION-FAILED (0/400).
- Verification on the integrated tree: `run-suite.sh` 14/27/4/0
  (14 exit 0 / 27 exit 1 / 4 exit 124 / 0 exit 2, 45 harnesses) —
  **IDENTICAL to the Wave 5 baseline; zero exit-code moves.** The
  only content deviations vs Wave 5 are the four harness-fix
  improvements (ws6 198/1, ws2 fail-list shrinks, ws5 104/5, B6 gone
  from the suite fail list — individual re-run 20/20). Every mc9
  harness at its expected count (incl. milestone 125/125,
  disengage-tests 21/21, weapon-lag 833/0, boss-balance 8/8).
  Re-measurements restored to HEAD (diffs in the mission dir):
  `mc-phase8-ws2-results.json` (max == min == nominal on every floor
  — MC-087 exact budget holds; presence shifts small, consistent with
  the weapon-lag second-order generation noise) and
  `mc9-boss-balance-results.json` (duel end-HP systematically higher
  on the new tip — re-baselining question for the coordinator).
  No test was fixed or weakened. Note: the brief's literal
  "`bun run test`" cannot run (`package.json` defines no `test`
  script, no `*.test.*` files exist) — `run-suite.sh` is the
  comparable full suite.
- Still open: MC-051/MC-084 (P0), MC-092, 29 of the 42 ledger IDs,
  §4.5 staged experiment (M2 → Stage C), §4.6 experiment order
  (damage dose ~10% next, after the tier-4 clamp decision), F16+
  melee-wall fix, C1 + ws2 A4/A5/E1–E4/F2/F3-crash + ws5
  A10/C2/C8/D6/K1 harness updates, Electron 45.6.1 bump
  (owner), store-assets replacement, MSIXVC open question.
  Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 7 — MC9 Wave D round-1 integration (2026-12-07, branch `ws-mc9-integrated-wave7`, base `411eaf5`, tip `939948c`)

Six branches merged `--no-ff` (baseline-d → mc126 → mc117 → f16telem → mc122 → mc121); three content conflicts resolved by hand with both sides kept (state.js resetRun tail, relics.js resolveRelicOffer, equipment.js header). Evidence: `MC9_WAVE7_INTEGRATED_EVIDENCE.md` (+ push manifest).

- **MC-117/119/120 FIXED** — transactional relic replacement, deferred tile-entry resume, relic-offer restoration (`mc9-mc117-120.cjs` 139/139). **MC-121 FIXED** — weapon tier-ceiling enforcement: a progression correction, NOT a balance fix (0/144 wins post-fix vs 2/144 frozen baseline, 0.000 overshoot at every floor; the tier-4 clamp overshoot disclosed in Wave 6 is CLOSED by construction). **MC-122/123/124/125 FIXED** on the branch (weapon utility, merchant escrow, hidden-relic handling, offer focus; `mc9-mc122-125.cjs` 130/130 on the branch) — **but 122/130 on the integrated tip (INT-07-01)**: the MC-121 ceiling sold-out slot replaces the `weaponIdx+1` stock the W2/W3 setups expect on floor 3 (ceiling idx 7); genuine interaction, not a merge error, resolution owed in round 2. **MC-126/127 FIXED** — generation-fallback recovery + milestone ledger consistency (`mc9-mc126-127.cjs` 54/54). **MC-118 still open** (design/contract only, MC-051 flag stands). **MC-128 policy delivered** (evidence policy; no historical evidence deleted).
- **Frozen `411eaf5` baseline (Baseline D): 2/144 wins, both Delver** (Delver 2/48 = 4.17%, below band; mean floors 9.88). **F16 telemetry re-derived:** 24 deep Delver runs reach F15+ (10 reach F20+); second wall at F22–24 (8/22 deaths); burst 18 / attrition 4; crit/dodge multiplier gap now the binding power gap; 0 fountains on F13/14/15/16 for all 24 deep runs.
- **LADDER-STALL follow-up (round-2 item, NOT fixed here):** utility-aware weapon ladder — the merchant `weaponIdx + 1` offer and due-pick clamp assume utility is monotonic in index; the MC-122 inversions stall a Hexed Halberd holder on F16–20 until F21.
- Verification on the integrated tree: `run-suite.sh` **14/27/4/0 — IDENTICAL to the Wave 6 baseline, zero exit-code moves.** Content moves vs Wave 6: ws1 35→37 (two stale anchors: MC-126 boot.js, MC-121 weapon-due line) and ws5 78/11→77/12 (H2 stale anchor on the resetRun tail) — zero behavior regressions; the other diffs are mid-run CELL snapshots at the 600 s cap. Every mc9 harness at its expected count except mc122-125 (INT-07-01, 122/130). `mc-phase8-ws2` 10,000-case validation re-run green on the merged tree (10,000/10,000, determinism clean; MC-087 exact budget holds). Re-measurements restored to HEAD (diffs in the mission dir). No test was fixed or weakened. No harness was edited.
- Still open: MC-051/MC-084 (P0), MC-092, MC-118, 29 of the 42 ledger IDs, INT-07-01 (mc122-125 122/130 on the integrated tip), LADDER-STALL follow-up, §4.5 staged experiment (M2 → Stage C), §4.6 experiment order (damage dose ~10% next), F16+/F22–24 wall fix, C1 + ws2 A4/A5/E1–E4/F2/F3-crash + ws5 A10/C2/C8/D6/K1 harness updates + ws1 boot.js/weapon-due anchors + ws5 H2 anchor, Electron 45.6.1 bump (owner), store-assets replacement, MSIXVC open question.
  Verdict remains **NOT RELEASE-QUALIFIED**.
