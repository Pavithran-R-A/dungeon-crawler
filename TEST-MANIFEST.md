# TEST-MANIFEST — The Mossy Crypt (DRAFT)

- **Status:** DRAFT — authoritative manifest pending the Step 3 runner rebuild, which is EXECUTION-FLAGGED/BLOCKED. This file specifies what the rebuilt runner must run; it does not itself run anything, and `run-suite.sh` does not read it.
- **Candidate:** `d279b8f` (`ws-mc9-integrated-wave10`).
- **Source inventory:** `~/workspace/dungeon-crawler-release-mission/MC9_TEST_INFRASTRUCTURE_INVENTORY.md` (W-STAB-F, 2026-12-08).
- **Node:** v24.22.1. No `node_modules`, no `test` npm script, no CI — harnesses run on bare Node.
- **Balance bands (FROZEN, D-8.2):** Delver 10–25%, Wanderer 3–10%, Nightmare 0–5%. Never lowered here or anywhere else.

## Exit-code contract (all harnesses)

| Exit | Meaning |
|---|---|
| 0 | Pass. (For diagnostic census/probe drivers, 0 means "ran and wrote output" — NOT a verdict.) |
| 1 | Test failure, execution invalid (exception / invalid transition / harness failure), or uncaught exception (Node default). |
| 2 | Ambiguous — disambiguate by family: (a) usage/config error (bad env var) for all harnesses except the sweep drivers below; (b) `bandExitCode` band failure (execution valid, ≥1 D-8.2 band failed) for `mc9-balance-sweep.cjs` and `mc9-step1-sweep.cjs`. Both fail the gate; the label differs for triage. |
| 124 | Killed by the runner's `timeout` (per-harness timeout in the tables below). |

## Runner requirements (Step 3 — BLOCKED, design in the inventory §6–§7)

1. Manifest-driven, not glob-driven. A harness file on disk but absent from this manifest is reported UNLISTED; a manifest entry with no file is MISSING. Strict mode (default) fails the run on either.
2. Per-harness logs retained under `<out-dir>/logs/<harness>.log`; never deleted. One-line summary per harness in the OUT file plus a final tally line and a machine-readable `results.json`.
3. The runner exits 0 only when every Tier 1 and Tier 2 harness exits 0. Exit 1 = ≥1 gated harness failed/timed out; exit 2 = runner/manifest/config error.
4. Summary extraction must handle all observed formats (`: N PASS, M FAIL`; `N passed, M failed`; `ALL … PASS(ED)`; `FAILING: N — …`); on crash record the last 3 stderr lines, not the bare `Node.js …` banner.
5. Sweep/diagnostic drivers write results to a runner-supplied out directory (`MC9_OUT_DIR`), never into `tests/harness/` or `verify/`. The runner verifies `git status --porcelain` is clean after the run.
6. Tier 2 runs at PAR=2 or serially on this class of machine (1.5 shared CPUs); PAR=4 caused load-induced 600 s timeouts in harnesses that complete solo.

## Tier 1 — Mandatory, fast gate (timeout 600 s each)

All 40 current-mandatory harnesses (9 `mc-*` + 31 `mc9-*`). Known state on the latest documented suite (W-BASELINE, `a3d400e`, 45-harness run): the `mc-*` members below marked ✗ are red on stale anchors (see inventory §5) — they are mandatory in intent, and their red state is a Step 3 re-derivation task, not a pass.

| Harness | Timeout (s) | Known state |
|---|---|---|
| `tests/harness/mc-baseline.cjs` | 600 | ✓ exit 0 |
| `tests/harness/mc-phase1-defects.cjs` | 600 | ✓ exit 0 |
| `tests/harness/mc-phase3-integration.cjs` | 600 | ✗ exit 1 — stale A1/H1/H4 anchors |
| `tests/harness/mc-phase4-integration.cjs` | 600 | ✗ exit 1 — stale A1/A2 anchors |
| `tests/harness/mc-phase5-integration.cjs` | 600 | ✗ exit 1 — stale H1 anchor |
| `tests/harness/mc-phase6-integration.cjs` | 600 | ✗ exit 1 — stale A1 anchor |
| `tests/harness/mc-phase7-integration.cjs` | 600 | ✓ exit 0 |
| `tests/harness/mc-phase8-integration.cjs` | 1800 | ✗ exit 124 in suite (embedded sweep cells; solo exit 0, 20/20) — see Tier 2 note |
| `tests/harness/mc-phase8-ws5.cjs` | 600 | ✓ exit 0 (83/83) |
| `tests/harness/mc9-addendum-combat-pipeline.cjs` | 600 | ✓ 52/52 (Wave 1) |
| `tests/harness/mc9-alt1.cjs` | 600 | ✓ (Wave 9/10 evidence) |
| `tests/harness/mc9-arma.cjs` | 600 | ✓ (Wave 9/10 evidence) |
| `tests/harness/mc9-armb.cjs` | 600 | ✓ 25/25 (Wave 10) |
| `tests/harness/mc9-band-check-tests.cjs` | 600 | ✓ 33/33, exit 0 — verified on `d279b8f` in W-STAB-F |
| `tests/harness/mc9-combat2-matrix.cjs` | 600 | ✓ 40/40 (Wave 2) |
| `tests/harness/mc9-counterplay-render.cjs` | 600 | ✓ (Wave 1) |
| `tests/harness/mc9-disengage-tests.cjs` | 600 | ✓ (Wave 6) |
| `tests/harness/mc9-f21mech.cjs` | 600 | ✓ (Wave 9/10 evidence) |
| `tests/harness/mc9-f6dose.cjs` | 600 | ✓ (Wave D evidence) |
| `tests/harness/mc9-f3verify-merchant.cjs` | 600 | ⚠ ANOMALY — exits 0 unconditionally; cannot fail as written (inventory §5 S-09) |
| `tests/harness/mc9-ladder.cjs` | 600 | ✓ (Wave D evidence) |
| `tests/harness/mc9-mc102.cjs` | 600 | ✓ 56/56 (Wave 4) |
| `tests/harness/mc9-mc111-113.cjs` | 600 | ✓ 61/61 (Wave 5) |
| `tests/harness/mc9-mc117-120.cjs` | 600 | ✓ (Wave D evidence) |
| `tests/harness/mc9-mc121.cjs` | 600 | ✓ (Wave D evidence) |
| `tests/harness/mc9-mc122-125.cjs` | 600 | ✓ (Wave D evidence) |
| `tests/harness/mc9-mc126-127.cjs` | 600 | ✓ (Wave D evidence) |
| `tests/harness/mc9-mc85-consume.cjs` | 600 | ✓ (Wave 1) |
| `tests/harness/mc9-mc86-double-kill.cjs` | 600 | ✓ (Wave 1) |
| `tests/harness/mc9-mc87-gen-budget.cjs` | 600 | ✓ (Wave 4) |
| `tests/harness/mc9-mc91-boss-behavior.cjs` | 600 | ✓ (Wave 1) |
| `tests/harness/mc9-measure-tests.cjs` | 600 | ✓ 25/0, exit 0 — verified on `d279b8f` in W-STAB-F |
| `tests/harness/mc9-merchant-tests.cjs` | 600 | ✓ 41/41 (Wave 2) |
| `tests/harness/mc9-milestone.cjs` | 600 | ✓ (Wave 6 evidence) |
| `tests/harness/mc9-persist-94101.cjs` | 600 | ✓ 192/0/0 (Wave 4) |
| `tests/harness/mc9-persist.cjs` | 600 | ✓ 240/0 (Wave 1) |
| `tests/harness/mc9-play-start-screen.cjs` | 600 | ✓ 14/14 (Wave 2) |
| `tests/harness/mc9-relic-choice.cjs` | 600 | ✓ (Wave B evidence) |
| `tests/harness/mc9-secperf-tests.cjs` | 600 | ✓ 46/46 (Wave 2) |
| `tests/harness/mc9-weapon-lag.cjs` | 600 | ✓ (Wave 6 evidence) |

Note: `mc-phase8-integration.cjs` is listed in Tier 1 but needs an 1800 s timeout (its embedded sweep cells exceed 600 s) OR its sweep cells split into Tier 2 — Step 3 decides; until then its suite timeout is a capacity finding, not a verdict.

## Tier 2 — Mandatory measurement / slow sweeps (timeout 1800 s provisional)

Step 3 must measure solo runtimes and set the ceiling from the slowest + margin. These gate a "fully green" claim but their timeouts are capacity signals, not automatic game failures.

| Harness | Timeout (s) | Env / notes |
|---|---|---|
| `tests/harness/mc-phase4-balance.cjs` | 1800 | 300 runs/policy; solo 828.7 s (W-BASELINE) |
| `tests/harness/mc-phase8-ws2.cjs` | 1800 | 10,000 generation cases; solo 349.9 s |
| `tests/harness/mc-phase8-ws3.cjs` | 1800 | 2,016 seeded sims; timed out at 600 s in suite |
| `tests/harness/mc-phase8-ws6-cap1200.cjs` | 1800 | 504-run skilled sweep; timed out at 600 s in suite |
| `tests/harness/mc9-balance-sweep.cjs` | 1800 | `MODE=validate` (default), `SEEDS=101-200`; 1,200 runs; exit via `bandExitCode` (0/1/2) |
| `tests/harness/mc9-step1-sweep.cjs` | 1800 | `MODE=retune`\|`baseline`; 504 cells; exit via `bandExitCode` (0/1/2) |
| `tests/harness/mc9-f3verify-sweep.cjs` | 1800 | `ARM=base`\|`noelite`; exit 1 only on exceptions/invalid runs (diagnostic verdict) |

## Tier 3 — Diagnostic, informational (never gates)

Run on demand; exit 0 is "ran and wrote output", not a pass. The runner records their exit codes but they do not affect the gate.

| Harness | Notes |
|---|---|
| `tests/harness/mc-phase8-ws4.cjs` | Live input-driven attempts (22 PASS, 0 FAIL at W-BASELINE) |
| `tests/harness/mc9-band-check.cjs` | CLI adjudicator on sweep JSON (not a test); `require.main` guard |
| `tests/harness/mc9-boss-balance.cjs` | Diagnosis only |
| `tests/harness/mc9-counterplay-live-probe.cjs` | Live probe, 3 policies |
| `tests/harness/mc9-f16telem.cjs` | Telemetry; `SELFTEST=1` for a 1-seed smoke run; writes to `MC9_OUT_DIR` / `MC9_TRACE_DIR` |
| `tests/harness/mc9-f3-gen.cjs` | Generation census, seeds 1–100, floors 1–4 |
| `tests/harness/mc9-f3-runs.cjs` | Skilled-bot runs + paired interventions |
| `tests/harness/mc9-f3verify-gen.cjs` | Generation census, floors 1–6 |
| `tests/harness/mc9-f6diag-gen.cjs` | Generation census, floors 1–25 |
| `tests/harness/mc9-f6diag-sweep.cjs` | Paired-seed sweep, seeds 13–24; exit 1 only on exceptions/invalid runs |
| `tests/harness/mc9-power-telemetry.cjs` | Telemetry; `SELFTEST=1` for a 1-seed smoke run; `MC9_GAME_ROOT` / `MC9_OUT_DIR` supported |
| `tests/harness/mc9-relic-choice-offer-probe.cjs` | Offer-count probe, no verdict |
| `tests/harness/mc9-relic-choice-policy-debug.cjs` | Single-decision debug print, not a harness |
| `tests/harness/mc9-secperf-perf.cjs` | Performance measurement; Linux-VM numbers only, never Windows; writes to `MC9_SECPERF_OUT` |

## Tier 4 — Live Electron (separate invocation, Linux-only, never in `run-suite.sh`)

| Driver | Notes |
|---|---|
| `verify/drive-verify.cjs` | CDP live verification |
| `verify/drive-phase8-100.cjs` | Live Electron driver, WS-4 |
| `verify/mc-phase8-ws6-live.cjs` | Live spot-check |
| `verify/mc9-persist-live.cjs` | Live cross-process persistence verification |
| `verify/mc9-economy-daily-verify.cjs` | Group D verification (28/0) — vm harness in `verify/`, mandatory in intent; Step 3 decides whether it moves to Tier 1 |
| `verify/mc-phase8-ws6-probe.cjs` | Live probe (diagnostic) |
| `verify/mc9-economy-daily-repro.cjs` | Reproduction harness (diagnostic) |
| `verify/screen-ws4-seeds.cjs` | Seed screener (diagnostic) |

## Excluded — never run by the gate

| File | Reason |
|---|---|
| `tests/harness/mc9-measure.cjs` | Support library (`module.exports` only) |
| `tests/harness/fake-audio.cjs` | Support stub |
| `tests/harness/load-game.cjs` | Support loader |
| `tests/harness/skilled-bot.cjs` | Support bot policy module |
| `tests/harness/vm-boot.cjs` | Support vm boot module |
| `verify/mc9-flush-probe.cjs` | **FORBIDDEN — NEVER RUN** (SIGKILL/relaunch localStorage flush probe) |
| `verify/phase8-bot-policy.cjs` | Support module |
| All 30 `mc-*` historical-phase harnesses (§2a of the inventory) + `loop2-gamepad-harness.cjs` | Archival — pre-integration anchors; kept for history, not run in the gate. Their embedded live checks are listed for re-derivation in inventory §5 (S-01..S-08). |
| `tests/harness/mc-phase8-ws1.cjs` | Obsolete-anchor (D-8.1 frozen, descriptive only) |
| Committed result data (`tests/harness/*.json`, `*.log`, `results-v1/`) | Evidence artifacts, not tests; the runner must not execute, delete, or overwrite them |

## Ordering

1. Tier 1, in manifest order (fast failures first; integration harnesses after their constituent checks is not required — they are independent processes).
2. Tier 2 after Tier 1 completes (PAR=2 or serial).
3. Tier 3 on demand only.
4. Tier 4 only by explicit invocation with a display/Electron available.

## Failure-propagation requirement (normative)

- The runner MUST exit non-zero when any Tier 1 or Tier 2 harness exits non-zero (1, 2, 124, or any other non-zero code).
- The runner MUST NOT exit 0 while any gated harness failed, timed out, crashed, or was missing/unlisted.
- A timeout (124) in Tier 2 blocks a "fully green" claim and must be reported as TIMEOUT with the harness's log path, not silently retried.
- The final tally line format: `SUMMARY tier1=pass/N fail/M timeout/T usage/U tier2=pass/N fail/M timeout/T usage/U`.
