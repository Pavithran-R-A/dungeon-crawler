# Final Acceptance (mission §21 gates)

All gates OPEN as of Phase 0 (2026-12-04). Two consecutive clean
verification cycles against the exact final candidate are required before
any verdict above NOT RELEASE-QUALIFIED.

**Status update 2026-12-07 (Wave 3, `ws-mc9-integrated-wave3`):** three
workstreams integrated onto the Wave 2 tip with zero merge conflicts.
**MC-074 CONFIRMED as the sole cause of the balance collapse
(D-1/D-2/D-3a):** D-1 (seeds 13–24, bot v1.2, 144 runs) 0/48 on all
difficulties; D-2 bisection isolates `ffa6809` (Delver 10/48 at
`409da73` → 0/48 at `ffa6809`); D-3a overlay restoring ONLY pre-MC-074
retirement persistence restores Delver **9/48 (in band)**, Wanderer
**2/48 (in band)**, F10+→F15+ 0% → **61%**. **COORDINATOR DECISION:
KEEP the honest MC-074 economy; retune the deep game (F10–14) to
restore win rates into band — reverting MC-074 would reintroduce
unbounded relic stacking, a bug, not a design.** W-RETUNE queued; no
retune applied. D-3b V12 `rangedShotTarget` port live (7 lines, V12
only, V11 FROZEN untouched): 42/144 cells diverge but wins stay 0/48
— floor effect; bot-gap re-measurement deferred until the game is
winnable again. Distance-field BFS integrated: behavior-identical
(0 divergences in 80 runs / 16,733 turns), no win claimed. Suite
13/28/4, identical to the Wave 2 baseline. Verdict remains **NOT
RELEASE-QUALIFIED**.

**Status update 2026-12-06 (Wave 2, `ws-mc9-integrated-wave2`):** six
workstreams integrated onto the Wave 1 tip with zero merge conflicts.
**PROMOTION FAILED on the integrated candidate:** Delver 0/400,
Wanderer 0/400, Nightmare 0/400 (fresh seeds 101–200, bot v1.2) — the
23.81% / 22.92% figures were never measured on this code (53-commit
lineage gap) and must no longer be presented as the current figure;
D-1/D-2/D-3 diagnosis owed, no retune applied. M2-25 lost-kill fixed
(combat matrix 40/40); M-13a/b harness fixed (merchant 41/41);
start-screen F1/F2/F3 fixed (new harness 14/14); security audited +
hardened (46/46; Electron 45.6.1 bump still open); performance
measured (enemy AI bottleneck, no win claimed); packaging + Steam/
Store prep done as prep only ($6.99 recommendation is not a
decision); DPS model re-derived (98/98). MC-051/MC-084 remain the P0
blockers. Verdict remains **NOT RELEASE-QUALIFIED**.

**Status update 2026-12-06 (Wave 1, MC-084–101):** balance targets
MET on the Step 1 retune candidate 82c38984 (Delver 23.81%,
Wanderer 4.76%, Nightmare 0.00% — see BALANCE-REPORT.md), but the
two-clean-cycles requirement is still unmet and the MC-087 budget
mismatch puts the retune's calibration in question. MC-085/MC-086
fixed (pending integration); MC-084 remains OPEN (P0); MC-087 OPEN;
MC-088/089/090/091 fixed. MC-094–101 persistence-contract fixes
landed in Wave 1 (MC-098 floor-pickup-at-cap guard still pending,
flag-blocked W-MC102-110). MC-051/MC-084 remain the P0 blockers.
42 ledger IDs (W01–W14, S01–S07, T01–T10, MC-054–MC-064) are recorded
UNVERIFIABLE — no source definition exists; parent decision pending.
Runner baseline 2026-12-06 (W-BASELINE): 45 harnesses, 14 exit 0 /
27 exit 1 / 4 exit 124 (600 s timeout); the runner does not propagate
failures. Verdict remains **NOT RELEASE-QUALIFIED**.

**Status update 2026-12-05 (WS-SOT, Phase 8 recovery):** several gates now
have green evidence (generation, deterministic replay, bosses) but NO gate
is closed — the two-clean-cycles requirement is unmet, balance targets are
NOT met (Delver 0.60% vs 10–25%), MC-047–MC-053 persistence defects are
open, and the 44-harness suite is 15 pass / 27 fail / 2 timeouts. Verdict
remains **NOT RELEASE-QUALIFIED**. Owner decision 2026-12-05: RETUNE AND
CONTINUE. Integrated candidate for all future tests: the
`release/mossy-crypt-commercial-v2` tip once created per
`MC9_WS6_PUSH_MANIFEST.md` (until then, local `mc-phase8-ws6` `6799f06`).

| Gate | Required result | Status |
|---|---|---|
| P0 defects | Zero unresolved | OPEN (MC-047–MC-051, MC-084, MC-087 open; MC-052 fixed via MC-085; MC-085/MC-086 fixed pending integration; G01, G02, G03, G09 fixed + integrated 2026-12-04) |
| P1 defects | Zero unresolved | OPEN (MC-053 + F-WS6-1/F-WS6-2 balance open; G04, G05–G07, G08 fixed + integrated 2026-12-04; SUITE-01 rebuild required) |
| Regression tests | All mandatory tests passing | OPEN (Phase 8 integration harness 20/20 green, but full suite 15/27/2 — rebuild required; MC-092: the runner's mc-*.cjs glob excludes all 22 executable mc9 harnesses, so the "44-harness suite" figure does not cover the Wave 1 evidence; runner rebuild still required (Step 3 owns it). W-BASELINE 2026-12-06: 45 harnesses, 14 exit 0 / 27 exit 1 / 4 exit 124) |
| Dungeon generation | Validated across required seeded cases | OPEN — evidence green (10,000/10,000 WS-2, re-run clean by WS-6 2026-12-05) |
| Deterministic replay | Verified | OPEN — evidence green (seeded mulberry32 RNG; WS-2 determinism re-run clean) |
| Gameplay progression | Complete and functional | OPEN — evidence green (win/lose paths live; 100 input-driven attempts, 2,016 seeded sims) |
| Boss encounters | Reachable and winnable | OPEN — evidence green (telegraphed, live boss kills observed; boss DPS re-measured WS-5) |
| Difficulty | Supported by simulation + playtest evidence | OPEN — **PROMOTION FAILED on the integrated candidate** (Wave 2, 2026-12-06): Delver 0/400, Wanderer 0/400, Nightmare 0/400 (seeds 101–200, bot v1.2). The 23.81% retune-candidate figure is NOT the current figure. **Wave 3 (2026-12-07): MC-074 CONFIRMED as the sole cause (D-1/D-2/D-3a)** — overlay restores Delver 9/48, Wanderer 2/48, F10+→F15+ 61%. Coordinator decision: KEEP the honest MC-074 economy, retune the deep game (W-RETUNE queued, no retune applied yet). Gate stays OPEN. |
| Persistence | Verified, including failure recovery | OPEN (save system exists, MC-047–051 + MC-084 + MC-087 open, MC-052/085/086 fixed; MC-094–101 persistence-contract fixes landed Wave 1, MC-098 floor-pickup guard pending; no corrupted-save recovery verified) |
| Visual quality | Independent review passed | OPEN (58 original vector sprites integrated; no human artistic review yet) |
| Audio quality | Runtime + genuine listening checks passed | OPEN (engine + 24 SFX + music integrated; no human has heard it — V-9 owner listening owed) |
| Accessibility | Defined acceptance checks passed | OPEN (partial; Phase 7 integration 96/96; no human audit) |
| Security | No unresolved release-blocking findings | OPEN (audited + hardened Wave 2, 2026-12-06: CSP, permission/webview/navigation guards, `_escapeHtml()`, 46/46 — Electron 45.6.1 bump, fuses, and `npm audit` (no lockfile) still open) |
| Performance | Measured targets satisfied | OPEN (measured Wave 2: enemy AI bottleneck confirmed, p95 ~110–125 ms on this VM; no win claimed; **Wave 3: distance-field BFS integrated, behavior-identical — 0 divergences in 80 runs / 16,733 turns — no win claimed**; no Windows numbers) |
| Windows executable | Actually executed and tested | OPEN (never executed — O-01; Linux Electron is NEVER Windows proof) |
| Installer | Verified where applicable | OPEN (Inno Setup script written Wave 2, NOT compiled/tested; ZIP distribution untested on Windows) |
| Steam preparation | Applicable requirements satisfied | OPEN (prep done Wave 2: depot/launch checklist, current asset specs, description draft; existing assets obsolete — re-capture owed; no enrolment/fee/submission) |
| Microsoft Store preparation | Applicable requirements satisfied | OPEN (prep done Wave 2: GDK/MSIXVC route determined, MSIXVC open question unverified; store choice not made) |
| Marketing assets | Genuine and compliant | PARTIAL (genuine; all existing capsules/screenshots/trailer depict the 5-floor prototype and need rebuild) |
| Asset licensing | Fully documented | PARTIAL |
| Release artifacts | Reproducible and hash-verified | PARTIAL (ZIP verified; rebuild not re-run) |
| Documentation | Accurate and complete | IN PROGRESS (this ledger set updated 2026-12-07 by the Wave 3 integration) |

## Verdicts (use exactly one)

- **FULLY RELEASE-QUALIFIED** — all mandatory gates passed (distinguish
  from store approval).
- **ENGINEERING COMPLETE — OWNER ACTIONS REMAIN** — all independently
  actionable work passed; external/hardware/commercial/account items remain.
- **NOT RELEASE-QUALIFIED** — any mandatory gate unresolved. (Current.)
