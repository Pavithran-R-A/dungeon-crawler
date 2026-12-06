# Test Strategy

## Harness pattern (proven, Worker B / E)

Node `vm` boots the REAL `app/index.html` script with a stubbed DOM /
canvas / audio layer. Game state is read to choose inputs; gameplay is
driven through the same paths a player uses (keydown events,
`dispatchAction`, gamepad poll). Internal functions are called only for
test setup (placing the hero, forcing a floor), never to move, fight, or
win on the game's behalf — except where the check itself is a unit test
of that function (e.g. `playerAttack` kill → won).

## Harnesses

| File | Purpose | Baseline (00d9424) |
|---|---|---|
| `tests/harness/mc-baseline.cjs` | Boot, input, combat, potions, descend, win/lose, 200-floor reachability, F-02/F-03/F-04 regressions | 20/20 PASS |
| `tests/harness/mc-phase1-defects.cjs` | Failing regression probes for G01–G15 (contracts in file header) | 20 fail / 4 pass (expected red) |
| `tests/harness/mc-ws4-regression.cjs` | WS-4 (G08/G09) deeper checks: retry/continue behaviour, mid-run context loss, strike landing/missing, telegraph visual cue, slime-spit preservation | 12/12 PASS (2026-12-04) |
| `tests/harness/mc-ws1-pathfinding-rng.cjs` | WS-1 (G01/G02) deeper checks: A*/BFS parity, seeded RNG reproducibility | 11/11 PASS (2026-12-04) |
| `tests/harness/mc-ws5-presentation.cjs` | WS-5 (G10–G15) deeper checks: focus flow, mute, touch, gamepad, canvas failure | 33/33 PASS (2026-12-04) |
| `tests/harness/loop2-gamepad-harness.cjs` | Loop 2 gamepad contract: one action per poll, dead-zone, start/drink | 30/30 PASS (2026-12-04) |
| `tests/harness/mc-phase2-extraction.cjs` | Phase 2 extraction: module files exist, load order, union check vs c01e2a1 script (documented fix lines excepted), old-vs-new behavioural equivalence (2 seeds × 300 driven steps) | 32/32 PASS (2026-12-04) |
| `tests/harness/load-game.cjs` | Loader: concatenates `src/` modules in `src/load-order.json` order for the vm harnesses (not a harness itself) | — |
| `~/workspace/dungeon-crawler-verify/*.mjs` | Prior live CDP drivers (headless Chrome, real dispatched input) | Prior loops green |

> Update 2026-12-06 (MC-092): the table above lists only the
> pre-MC9 harnesses. The runner (run-suite.sh) globs
> tests/harness/mc-*.cjs and therefore excludes all 22 executable
> mc9-* harnesses (mc9-persist, mc9-boss-balance,
> mc9-counterplay-live-probe, mc9-band-check, mc9-mc85-consume,
> mc9-mc86-double-kill, mc9-mc87-gen-budget,
> mc9-mc91-boss-behavior, and the sweep/measure/merchant test
> scripts). Any "full suite green" claim that cites only the runner
> does not cover them. The authoritative runner rebuild (Step 3)
> must include the mc9-* harnesses and propagate failures.

## Rules

- Runtime exceptions fail the test. No silent `catch` in harnesses.
- Never alter an assertion to conceal a defect; never hardcode outcomes.
- Simulation, live CDP play, and human playtests are SEPARATE categories —
  never merge their win rates into one statistic (see BALANCE-REPORT.md).
- Every fix ships with its regression probe green.
- Full suite (all 7 harnesses) must be green before
  any workstream is called complete (the "7 harnesses" count is stale — see the MC-092 note
  above); the coordinator re-runs all after
  every integration. The live Electron driver
  (`verify/drive-verify.cjs`) must also pass end-to-end after any
  input/handler change.
- Live Electron verification (Linux build under Xvfb + CDP) is NOT Windows
  proof. Windows execution remains owner-only (O-01).
- Phase 2 union check (`mc-phase2-extraction.cjs` S3): module bodies must
  contain exactly the original inline script's lines, except the
  documented keyboard-start fix lines (see PHASE2-SPLIT-MAP.md). A probe
  that encodes a defect must be updated to the corrected contract, never
  deleted — see W-FOCUSh/i/j/k (Phase 2 fix).
