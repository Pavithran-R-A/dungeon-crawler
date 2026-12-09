# Final Acceptance (mission §21 gates)

All gates OPEN as of Phase 0 (2026-12-04). Two consecutive clean
verification cycles against the exact final candidate are required before
any verdict above NOT RELEASE-QUALIFIED.

**Status update 2026-12-08 (Wave 10, `ws-mc9-integrated-wave10`,
`d279b8f`):** Alt1 integrated + ws5 re-baseline merged (`1676597`,
`--no-ff`, zero conflicts; 8 files vs the Wave 9 tip, every blob
verified; all six combat parameters intact; `relics.js` zero diff).
**§7 Alternate 1 (difficulty-scoped Arm B cap): PARTIAL — 2 of 3
acceptance criteria met; NOT accepted as a complete fix; KEPT as a
component (coordinator §13 decision)** (pooled n=192 Delver wins
31.77% → 20.31%, point estimate in band; Wanderer byte-identical 4.17%;
F25 deaths 2 → 1; criterion (i) FAILS — pooled Delver F16→F20 only
0.902 → 0.794 vs bar ≤0.70; falsifier does NOT fire; no second
mechanism, no escalation to max-4) + **fresh seeds 61–84 (first use of
the reserved range, 288 runs): the batch alone PASSES bands (driver
exit 0; Delver 22/96 = 22.92%)** + **POOLED n=288/difficulty (864
runs) — the CURRENT figures: Delver 61/288 = 21.18% (Wilson [16.9%,
26.3%] — point estimate in band, CI STILL STRADDLES the 25% top → "in
band" is NOT confirmed), Wanderer 12/288 = 4.17% (point estimate in
band), Nightmare 1/288 = 0.35% (CI entirely inside 0–5%, in band
CONFIRMED)** + seeds 13–24 reproduction EXACT (144/144) + **INT-09-01
CLOSED** (ws5 re-baseline re-derived the Sovereign DPS model with the
cap; `mc-phase8-ws5` 98/98). The 0/400 Wave 2 figure is SUPERSEDED as
the current measurement. Promotion still FAILED in the strict sense
(Delver not statistically confirmed; two-clean-cycles unmet). No
further tuning in Wave 10. Suite **14 exit 0 / 27 exit 1 / 3 exit 124 /
1 exit 2** (45 harnesses); moves vs the Wave 9 + ws5-rebase baseline
(13/28/4/0) all explained and benign (ws5 1 → 0; cap1200 124 → 2,
completed with BANDS FAIL; ws4 1 → 0 transient gone). **All 15 key
harnesses at exact counts, all exit 0** (alt1 25/25, armb 25/25, arma
24/24, f6dose 22/22, f21mech 25/25, ws5 98/98, ladder 765/765,
mc122-125 136/136, mc121 4671/4671, mc117-120 139/139, mc126-127 54/54,
milestone 125/125, relic-choice 93/93, mc102 56/56, mc111-113 61/61;
ws2 10,000/10,000 ALL PASS). MC-051/MC-084 remain the P0 blockers.
Verdict remains **NOT RELEASE-QUALIFIED**.

**Status update 2026-12-08 (Wave 9, `ws-mc9-integrated-wave9`,
`b5c00ec`):** single-line tip (F21 mechanism already contains Wave 8 +
Arm A + Arm B + F21) plus the owed `mc9-armb.cjs` F21 re-baseline and
two fresh paired sweeps. **Arm A (F16–19 dose 28%) KEPT as a component**
(24/24) + **Arm B (max-2 adjacent strikers, F16+) KEPT as a component**
(armb re-baselined for the F21 dose numbers, 12/13 → 25/25) + **F21
mechanism (F21–24 dose 28%) KEPT as a component** (tuning seeds 13–24:
Delver **11/48 = 22.92% (in band)**, Wanderer 1/48, Nightmare 0/48;
reproduction EXACT, 144/144 cells identical) + **fresh seeds 25–36
(144 runs): the candidate does NOT reproduce its tuning-set band
position off the tuning set — Delver 21/48 = 43.75% (ABOVE the 25% band
top; Wilson [30.7%, 57.7%] entirely above it)**, Wanderer 3/48 = 6.25%
(IN band — first Wanderer in-band result on any candidate), Nightmare
1/48 = 2.08% (in band; first Nightmare win on this line). No parameter
change was made from the fresh measurement. **INT-09-01 (new):
`mc-phase8-ws5` 89/9 — Sovereign DPS model stale under the Arm B cap**
(3rd mite crowded out from turn 23; probe 28 = 10 + 2×9) —
harness-update debt, NOT a game regression, NOT fixed in Wave 9 (closed
in Wave 10). Suite **12 exit 0 / 29 exit 1 / 4 exit 124 / 0 exit 2**;
two moves, both dispositioned (`mc-phase8-ws4` suite-only transient;
`mc-phase8-ws5` genuine INT-09-01). MC-051/MC-084 remain the P0
blockers. Verdict remains **NOT RELEASE-QUALIFIED**.

**Status update 2026-12-08 (Wave 8, `ws-mc9-integrated-wave8`,
`14e5875`):** three Wave D round-2 components merged `--no-ff`
(f6dose-confirm, ladder, mc125-live) + the M2 sweep JSON. **M2 combined
arm (milestones + §4.4 + weapon accessibility + MC-121 tier limits) —
FAILS as a balance fix** (Delver 0/48, Wanderer 0/48, Nightmare 0/48 on
`abb40c0`; Delver mean floors 12.94, below M1 alone 13.02 —
SUB-ADDITIVE; φ = 0.00) + **§4.6 experiment #2 — F6–F9 damage dose
10%: KEPT (confirmed)** (Delver F6→F10 0.630 → 0.783; F6–F9 deaths
42 → 31) + **utility-aware weapon ladder: FIXED (LADDER-STALL closed)**
(`mc9-ladder.cjs` 765/765) + **INT-07-01 CLOSED** (`mc9-mc122-125.cjs`
122/130 → 136/136) + **MC-125 live scroll fix FIXED** (A11). Wave 8
baseline sweep (seeds 13–24, 144 runs): Delver **1/48 = 2.08%**,
Wanderer 0/48, Nightmare 0/48; tier-4 share at F9/F10 entry 0.000 on
all difficulties (MC-121 ceiling holds). Suite **14 exit 0 / 27 exit 1
/ 4 exit 124 / 0 exit 2 — IDENTICAL to the Wave 6 and Wave 7 baselines;
zero exit-code moves.** MC-051/MC-084 remain the P0 blockers. Verdict
remains **NOT RELEASE-QUALIFIED**.

**Status update 2026-12-07 (Wave 6, `ws-mc9-integrated-wave6`):** five
Wave C workstreams integrated onto the Wave 5 tip with zero merge
conflicts (`ccad855` harness-fix, `93aa415` weaponlag, `cf6da44`
milestone, `d695f3f` disengage, `b5a57ad` f16wall — the expected
`src/core/state.js` overlap auto-merged with both sides intact).
**§4.6 experiment #1 (weapon lag): HYPOTHESIS NOT ACCEPTED as stated,
arm KEPT as a component** (F8 entry weaponAtk 11.49→15.50 Delver;
F6→F10 0.565→0.674 / 0.400→0.514; but the F7 tier-3 endpoint fails
0.769/0.759 vs ≥0.85; **tier-4 clamp overshoot disclosed: ~50–61% of
runs hold a tier-4 weapon by F9/F10 entry — clamp decision
pending**) + **§4.5 M1 (Boss Milestone Boons) implemented: NOT ACCEPTED
as a balance fix, mechanism VALIDATED and KEPT for M2** (Delver 0/48
wins; mean floors +2.35, F10+→F15+ 34.6%→62.1%, F15+→F20+ 0%→44.4%)
+ **disengage bot policy KEPT as bot hygiene, NOT a balance claim**
(wins 0/144 both arms; deaths-with-potions 41.7%→25.0%) + **F16–F19
melee wall CHARACTERIZED** (all 9 deep Delver runs die to melee with
potions/gold/full builds in hand) + **harness anchors fixed**
(B6→20/20, C15/C16→198/199, E5/E9/F1→41 pass/7 fail, D5→104/109).
**Secondary finding: the D-3a overlay is a no-op at `a9341eb`** (§4.4
rerouted at-cap grants through `offerRelic`; a future winnable-economy
test needs a NEW overlay patching `resolveRelicOffer`'s replace path).
**Balance remains PROMOTION-FAILED (0/400 Delver, 0/400 Wanderer).**
Suite **14 exit 0 / 27 exit 1 / 4 exit 124 / 0 exit 2** (45 harnesses)
— **IDENTICAL to the Wave 5 baseline; zero exit-code moves.** The
only content deviations are the four harness-fix improvements. The
boss-balance duel baseline re-measured with systematically higher
end-HP on the new tip (verdict unchanged 8/8) — a re-baselining
question for the coordinator. MC-051/MC-084 remain the P0 blockers.
Verdict remains **NOT RELEASE-QUALIFIED**.

**Status update 2026-12-07 (Wave 5, `ws-mc9-integrated-wave5`):** four
Wave B workstreams integrated onto the Wave 4 tip with zero merge
conflicts (`be35ad0` mc111, `6782849` relic-choice, `fc7d26b` d3b,
`60768e2` f6pressure). **MC-111 + MC-113 FIXED** (new harness
`mc9-mc111-113.cjs` 61/61) + **MC-112 (§4.5 Boss Milestone Boons)
DESIGNED ONLY, not implemented** + **§4.4 relic replacement: H1
REJECTED as stated (0/48 Delver, 0 dead→won flips) but the mechanic is
KEPT for depth** (coordinator decision — F10+→F15+ 8% → 34.6%, F15+
reach 2 → 9, a gameplay feature, NOT a balance fix) + **D-3b bot gap
measured (+1 Delver win, inside noise; the port's real effect is
Wanderer progression)** + **F6–F10 pressure characterized (39%
survival; MC-087 fix banked a third of the gap; quantified §4.6
requirement; experiment order)**. **Balance remains
PROMOTION-FAILED (0/400 Delver, 0/400 Wanderer).** Suite **14 exit 0
/ 27 exit 1 / 4 exit 124 / 0 exit 2** (45 harnesses); the only
exit-code move vs Wave 4 is `mc-phase8-ws6-cap1200` 2 → 124 (600 s cap
in the suite run; individual re-run exit 2, 504 runs, 0 exceptions —
transient capacity, not a regression). **One new stale-anchor failure:
`mc-phase8-integration` B6 (19/20 individually; pristine `94e394c`
passes 20/20)** — the §4.4 pending-offer path invalidates B6's
synchronous-bump premise; harness update owed, not a game regression.
Three more stale-anchor shifts from the MC-111 live-run guard
(`mc-phase3-ws6` C15/C16, `mc-phase7-ws2` E5/E9/F1 messages,
`mc-phase7-ws5` D5) — harnesses predate the guard, updates owed.
MC-051/MC-084 remain the P0 blockers. Verdict remains **NOT
RELEASE-QUALIFIED**.

**Status update 2026-12-07 (Wave 4, `ws-mc9-integrated-wave4`):** two
workstreams integrated onto the Wave 3 tip with zero merge conflicts.
**MC-102–110 FIXED at root cause** (new harness `mc9-mc102.cjs` 56/56,
red run 24/56 on base) + **MC-087 FIXED with the exact budget** (every
floor 1.00× over 100 seeds × 25 floors, `validateFloor` failures 0/2500;
§4.6 prerequisite satisfied — no density calibration changed) +
**MC-098 N4 FIXED** (`mc9-persist-94101.cjs` now **192/0/0**) +
`validateFloor` item-on-enemy over-strictness fixed. **MC-114
RESOLVED:** the 42 historical IDs reconciled against the supplied
definitions — **13 CONFIRMED-FIXED / 29 STILL-OPEN / 0 disproved**.
**§4.1 recovery:** six failed retune candidates reconciled (864 runs,
3 Delver wins, 0 Wanderer in all six). **Power instrumentation:**
the D-3a overlay replicates at `4d41ce1` — Delver **8/48 (in band)**,
Wanderer **2/48 (in band)**; the missing capability is now measured
(F25: +12.25 atk / +40.75 max HP over baseline); a grant that triggers
a retirement is worth +0.07 atk vs +0.52 without one; two separate
cliffs (F6→F10 unrepaired at 27.4%, F10+→F15+ repaired 10.5%→61.9%
Delver). **Recommendation: §4.4 relic replacement first** (Wave B).
**Balance remains PROMOTION-FAILED (0/400 Delver, 0/400 Wanderer)** —
no retune was attempted in this wave, instrumentation only. Suite
**14 exit 0 / 27 exit 1 / 3 exit 124 / 1 exit 2** (45 harnesses); the
only move vs Wave 3 is `mc-phase8-integration` timing out in the suite
run only — individual re-run exit 0, 20/20 PASS (transient capacity,
not a regression). **Correction:** the Wave 3 note below said "Suite
13/28/4" — the Wave 3 integrated verification was actually **15 exit 0
/ 27 exit 1 / 2 exit 124 / 1 exit 2**; corrected in this wave.
MC-051/MC-084 remain the P0 blockers. Verdict remains **NOT
RELEASE-QUALIFIED**.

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
15 exit 0 / 27 exit 1 / 2 exit 124 / 1 exit 2 (corrected in Wave 4 —
the "13/28/4" figure previously written here was the Wave 2 tally, not
the Wave 3 verification). Verdict remains **NOT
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
| Difficulty | Supported by simulation + playtest evidence | OPEN — **Wave 10 (2026-12-08, candidate `d279b8f`): pooled n=288/difficulty (864 runs, bot v1.2) — Delver 61/288 = 21.18% (point estimate in band 10–25%, Wilson 95% CI [16.9%, 26.3%] still straddles the 25% top → NOT confirmed), Wanderer 12/288 = 4.17% (point estimate in band 3–10%), Nightmare 1/288 = 0.35% (CI entirely inside 0–5%, in band CONFIRMED).** Fresh seeds 61–84 alone pass bands (driver exit 0; Delver 22/96 = 22.92%). The 0/400 Wave 2 figure is SUPERSEDED as the current measurement (it was measured on the `4d41ce1` game code, before the F6 dose, Arm A/B, F21 dose and Alt1 cap). Promotion still FAILED in the strict sense (Delver not statistically confirmed; two-clean-cycles unmet). Gate stays OPEN. (Earlier history: **PROMOTION FAILED on the integrated candidate** (Wave 2, 2026-12-06): Delver 0/400, Wanderer 0/400, Nightmare 0/400 (seeds 101–200, bot v1.2). The 23.81% retune-candidate figure is NOT the current figure. **Wave 3 (2026-12-07): MC-074 CONFIRMED as the sole cause (D-1/D-2/D-3a)** — overlay restores Delver 9/48, Wanderer 2/48, F10+→F15+ 61%. Coordinator decision: KEEP the honest MC-074 economy, retune the deep game (W-RETUNE queued, no retune applied yet). Gate stays OPEN.) |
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
| Documentation | Accurate and complete | IN PROGRESS — **re-synced to Wave 10 (2026-12-08, MC-142, W-STAB-E, branch `ws-mc9-docs` from `d279b8f`)**: BALANCE-REPORT, PROGRESS, FINAL-ACCEPTANCE, RELEASE-MATRIX and AUDIT-LEDGER updated with the actual Wave 8–10 implementation and evidence; historical reports preserved as historical evidence. (Previously: this ledger set updated 2026-12-07 by the Wave 7 integration.) |

## Verdicts (use exactly one)

- **FULLY RELEASE-QUALIFIED** — all mandatory gates passed (distinguish
  from store approval).
- **ENGINEERING COMPLETE — OWNER ACTIONS REMAIN** — all independently
  actionable work passed; external/hardware/commercial/account items remain.
- **NOT RELEASE-QUALIFIED** — any mandatory gate unresolved. (Current.)
