# PROGRESS — checkpoint (update after every milestone)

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
- Verification on the integrated tree: `run-suite.sh` 13/28/4
  (identical to the Wave 2 baseline); mc9 harnesses all at expected
  counts (persist 245/245, persist-94101 191/0/1, combat-pipeline
  52/52, combat2-matrix 40/40, merchant 41/41, play-start-screen
  14/14, secperf 46/46, boss-balance 8/8, phase8-ws5 98/0,
  counterplay probe exit 0/errors 0, pathfinding-rng exit 0).
- Still open: MC-051/MC-084 (P0), MC-087, MC-092, MC-098 N4,
  MC-102–110 (B-7), 42 unverifiable IDs, D-3b bot-gap
  re-measurement (after retune), Electron 45.6.1 bump (owner),
  store-assets replacement, MSIXVC open question.
  Verdict remains **NOT RELEASE-QUALIFIED**.
