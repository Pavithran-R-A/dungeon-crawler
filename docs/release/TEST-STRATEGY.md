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
| `~/workspace/dungeon-crawler-verify/*.mjs` | Prior live CDP drivers (headless Chrome, real dispatched input) | Prior loops green |

## Rules

- Runtime exceptions fail the test. No silent `catch` in harnesses.
- Never alter an assertion to conceal a defect; never hardcode outcomes.
- Simulation, live CDP play, and human playtests are SEPARATE categories —
  never merge their win rates into one statistic (see BALANCE-REPORT.md).
- Every fix ships with its regression probe green.
- Full suite (`mc-baseline` + `mc-phase1-defects`) must be green before
  any workstream is called complete; the coordinator re-runs both after
  every integration.
- Live Electron verification (Linux build under Xvfb + CDP) is NOT Windows
  proof. Windows execution remains owner-only (O-01).
