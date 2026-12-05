# Phase 8 WS-4 — Findings (live input-driven attempts)

Branch: `mc-phase8-ws4` (base `31286b3`, design freeze). Head at time of
writing: see `git log` (driver + harness commit `8325a48`, results commit
to follow). All numbers below are LIVE-INPUT measurements (real key
events into the real Electron game on Linux — never Windows proof) and
are NEVER merged with the seeded-sim numbers (WS-3) or the historical
statistics (D-8.1).

## What ran

- **100-attempt full run** — `verify/drive-phase8-100.cjs --mode full`,
  seeds 80001–80100, round-robin over 3 difficulties × 4 classes
  (Delver 36, Wanderer 32, Nightmare 32 — cells 0–3 get 9 attempts,
  cells 4–11 get 8). Turn cap 1200, time cap 300 s/attempt (D-8.9
  justification in the driver header: a 25-floor win needs far more
  than the 600-turn sim cap). Step delay 20 ms between real key events.
  Wall time 97 min (2026-12-04 23:00:55 → 2026-12-05 00:38:11 UTC).
  Results: `verify/phase8-ws4-run/phase8-ws4-attempts.json` (per-attempt
  D-8.10 records) + `phase8-ws4-results.md` (tables).
- **Targeted probes** — `--mode targeted` with plan
  `verify/phase8-ws4-targeted-plan.json`, raised caps (2500 turns,
  600 s): 3 victory probes + 3 death probes (+ 3 restart probes, one
  after each death). Results:
  `verify/phase8-ws4-targeted/phase8-ws4-attempts.json`.
- **Seed screener** — `verify/screen-ws4-seeds.cjs` (in-process, same
  policy, Delver/Knight, 300 seeds 81101–81400, turn cap 1200):
  0 wins, 95 stalled at turn cap, 202 dead, 3 bot-no-progress.
  Screening only SELECTED seeds; every live claim below was proven by
  real input in Electron. Log: `verify/phase8-ws4-screen.log`.

## Headline results (100-run)

| | attempts | wins | deaths | stalled | win rate | mean floors | mean turns |
|---|---:|---:|---:|---:|---:|---:|---:|
| Overall | 100 | 0 | 81 | 19 | 0.0% | 7.1 | 440.8 |
| Delver | 36 | 0 | 23 | 13 | 0.0% | 10.1 | 672.5 |
| Wanderer | 32 | 0 | 27 | 5 | 0.0% | 7.1 | 442.4 |
| Nightmare | 32 | 0 | 31 | 1 | 0.0% | 3.6 | 178.7 |

Death causes: combat 73, trap 8 (no boss / exploder / shrine deaths).
Deepest floor reached: 17. 20 attempts reached floor 14+.
Zero setup failures, zero page exceptions, zero invalid state
transitions across all 100 attempts. Every record validates against
the D-8.10 field list.

## Finding 1 — The 0% win rate is a CAP artifact, not the game's difficulty (READ THIS FIRST)

17 of the 19 stalls are cap-truncated DEEP runs: 16× turn-cap-1200 at
floors 13–17 and 1× time-cap-300 s at floor 16. The bot does not die
up there — it runs out of allowed turns while still alive and
progressing (e.g. attempt 1: floor 16, 1117 turns, 379 kills when the
300 s clock stopped it).

The targeted probes prove it: the three deepest Delver seeds from the
100-run (80013, 80051, 80063 — all stalled at floor 17 under the
1200-turn cap) were replayed live with raised caps (2500 turns,
600 s) and **ALL THREE WON** — floor 25, 2138/2260/2216 turns,
848/871/869 kills. The live win path works end to end via real input
(Bone King beaten on floor 25; winning weapons Eternal Kingsbane,
Storm Reaper, Soulrender; 8 relics each).

Consequences for integration (D-8.2/D-8.5):

- The 100-run's 0% win rate MUST NOT be used to confirm or revise the
  provisional bands (Delver 35–55%, Wanderer 15–30%, Nightmare
  5–15%). It measures the caps, not the game: a bot that needs
  ~2200 turns to win a 25-floor run cannot show a win inside 1200.
- The in-process screener agrees: Delver/Knight over 300 fresh seeds
  is 0 wins / 95 turn-cap stalls / 202 deaths under the same 1200
  cap — the cap truncates ~32% of Delver/Knight runs.
- Any retune or band decision that needs a win rate needs either
  uncapped (or ~2500-turn) runs, or a per-floor-progress metric
  instead of wins. WS-4's evidence for the retune is the floor/turn/
  damage tables, not the win column.

## Finding 2 — Deterministic replay confirmed live

The three death probes replayed Nightmare seeds from the 100-run
(80057, 80046, 80033) and died on the SAME turn counts (59, 47, 38),
same floor (2), same killer (Dusk Charger) as in the 100-run. Same
seed + same policy + real input = same run, twice. This corroborates
G02 (seeded RNG) from the live side.

## Finding 3 — Restart path proven live (3/3)

After each targeted death, Enter on the death screen started a fresh
run: `playing`, turn 0, floor 1, new random seed (1526762121,
859527280, 2571905540 — all different from the run just played).
3/3 restart probes passed.

## Finding 4 — Bot stalls are bot stalls (D-8.8)

2 of the 100 attempts ended `bot-no-progress` (150 actions without a
kill or floor change): attempt 6 (floor 10, 799 turns) and attempt 35
(floor 3, 336 turns). No oscillation stall fired. These are reported
as BOT stalls, never as game-difficulty evidence. The floor-3 case is
the more interesting one: the bot spent 150 actions on floor 3
without progress — a possible kiting/unreachable-enemy loop worth a
look if WS-3's sims show the same shape, but it is a policy limit,
not a game defect, on current evidence.

## Finding 5 — Game-side stat counters undercount (for the coordinator / WS-1)

Two `runStats` counters the driver reads do not match the live game
state, verified against the source:

- **`goldEarned` misses elite bonus purses.** `onEliteKilled`
  (`src/dungeon/features.js:195`) does `gold += bonus` with no
  `bumpStat("goldEarned", ...)`. Across the 100 attempts, live gold
  exceeds (goldEarned − goldSpent) in 79/100 attempts, by 35,968
  gold total (mean 455 per affected attempt). The `gold` field in
  every WS-4 record is the live total and is correct; `goldEarned`
  is the undercounted counter. This also affects the `gold`
  achievement (`goldEarned >= 500`).
- **`relicsFound` misses elite-granted relics.** Elite relics arrive
  via `grantRelic("elite")`, bypassing the pickup bump in
  `tryMove`. Across the 100 attempts, `player.relics.length` exceeds
  `runStats.relicsFound` in 82/100 attempts, by 416 relics total.
  `endRun`'s `runSummary()` corrects `relicsFound` from
  `player.relics.length` for the recorded summary, so recorded runs
  are right; the live counter is what undercounts. (The `relic`
  achievement reads the merged stats, so it is less affected.)
- `goldSpent` is 0 in all 100 attempts: the bot never shops (its
  policy avoids the merchant tile by design), so no merchant
  behaviour was measured live. That is a bot limit, not a game
  finding.

WS-4 did NOT fix these (measurement scope only; D-8.5 reserves
retuning to integration, and these are counter bugs, not tuning
numbers). Flagged here so integration / WS-1 can decide whether they
belong in the retune or a later fix.

## Finding 6 — Difficulty ordering is visible in the live data

Mean floors reached: Delver 10.1 > Wanderer 7.1 > Nightmare 3.6.
Mean turns: Delver 672 > Wanderer 442 > Nightmare 179. The
difficulty multipliers order the outcomes monotonically in every
aggregate (floors, turns, kills, damage dealt). Nightmare/Knight and
Nightmare/Rogue are the harshest cells (mean floors 2.4 / 2.5, mean
turns ~80). Acolyte goes deepest on average (mean floors 8.8,
Delver/Acolyte 12.4 — the heal-on-kill sustains it).

## Environment notes (for reproducibility)

- Full suite (`run-suite.sh`, output
  `verify/phase8-ws4-suite-out.txt`): 39 harnesses, 12 green
  (including `mc-phase7-integration`, `mc-phase4-balance`,
  `mc-baseline`, `mc-ws1-pathfinding-rng`, `mc-ws4-regression`, and
  `mc-phase8-ws4` at 22 PASS / 0 FAIL). The 27 red harnesses are
  all pre-existing at the design-freeze base: `git diff --stat` is
  empty — WS-4 changed no tracked file, only added `verify/` +
  `tests/harness/` files — so every failure is anchor staleness,
  not a regression. The pattern is uniform: old per-phase
  workstream harnesses asserting pre-integration patch anchors or
  old module counts (33/37 vs 40 now). One worth naming:
  `mc-ws5-presentation` W-FOCUSe asserts a restarted hero has
  32 HP — a pre-class-era literal (no class has 32 HP now: knight
  40, rogue 28, acolyte/ranger 30); the Space-restart itself is
  not what fails, the stale HP literal is. WS-4 did not touch old
  harnesses (D-8.6: no re-baselining).

- Electron 45.6.1 (durable binary at
  `penguin-peaks-audit/repo/node_modules/electron/dist/electron`).
  The project targets 45.5.0; the `/tmp` 45.5.0 extraction the earlier
  phases used was wiped by VM tmp-cleaning mid-task, and 45.6.1 is
  the closest durable binary on the box. Recorded in every results
  file's metadata.
- Linux only — none of this is Windows proof.
- Per-turn cost was ~250 ms early in the run (CDP round-trips under
  heavy CPU contention from other agents' jobs) falling to ~100 ms
  as contention eased. This is a measurement cost, not a game cost.
- Seed entry: Tab ×5 from the start button reaches the seed box
  (a mouse click cannot focus it — the `#hud` div overlays the box
  and intercepts clicks; verified live). All setup used real key
  events; the driver never calls game functions.

## Files

- `verify/phase8-bot-policy.cjs` — shared skilled-bot policy, stuck
  detector, aggregation, D-8.10 validation.
- `verify/drive-phase8-100.cjs` — live driver (full / smoke /
  targeted modes).
- `verify/screen-ws4-seeds.cjs` — in-process seed screener.
- `verify/phase8-ws4-targeted-plan.json` — targeted probe plan.
- `verify/phase8-ws4-run/` — 100-run outputs (attempts JSON, results
  MD, driver log, electron log, profile dir).
- `verify/phase8-ws4-targeted/` — targeted-probe outputs.
- `verify/phase8-ws4-screen.log` — screener log.
- `verify/phase8-ws4-run-console.log`,
  `verify/phase8-ws4-targeted-console.log` — driver stdout.
- `tests/harness/mc-phase8-ws4.cjs` — 16 policy unit checks + bounded
  live smoke (22 PASS, 0 FAIL at last run).
