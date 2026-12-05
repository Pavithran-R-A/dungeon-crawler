# Phase 8 WS-3 Results — Seeded Gameplay Simulations

**Workstream:** WS-3 (Phase 8 design freeze, `PHASE8-DESIGN.md` D-8.1–D-8.10).
**Harness:** `tests/harness/mc-phase8-ws3.cjs` — **19 PASS, 0 FAIL** (exit 0).
**Game:** The Mossy Crypt v1.0.0, base commit `31286b3` (Phase 8 design
freeze, branch `mc-phase8`, 40 modules), worktree branch `mc-phase8-ws3`.
**Driver:** vm harness (`load-game.cjs` + stub DOM), same pattern as
`mc-phase4-balance.cjs`. No live browser, no human play.
**Runs:** **2,016** (2,000 required; 42 seeds per cell for a balanced
design) — 4 policies × 4 classes × 3 difficulties × 42 seeds (seeds
1–42, the SAME set in every cell). Turn cap 600/run (D-8.9).
**Results files:** `tests/harness/mc-phase8-ws3-results.json` (combined,
2,016 per-attempt records) and `mc-phase8-ws3-results-<policy>.json`
per policy. Every attempt records seed, difficulty, class, policy,
outcome, floors reached, death cause + killing log line, equipment
(final weapon, relics, consumables), damage dealt/received, potions
used, gold earned/spent, turn count, per-floor turn breakdown,
distinct tiles visited, stalled states, and invalid transitions
(D-8.10).

**Status: MEASUREMENT, not a verdict.** No retuning follows from these
tables (D-8.5); the coordinator retunes at integration from this
evidence. Nothing here is merged across policies, classes, or
difficulties, and nothing is merged with the live CDP play (2/25) or
the pre-mission competent-bot sim (21/30) — different test types,
drivers, seeds, and revisions (D-8.1).

## §0 Headline

**0 wins out of 2,016 runs, under all four policies, including
skilled.** Skilled-policy win rate is 0.0% on every difficulty —
below the provisional D-8.2 bands on all three (see §2). This is
consistent with the Phase 4 BFS measurement on the integrated tree
(0 wins, 14 dead, 286 stalled / 300 — `PHASE4-INTEGRATION.md`); it is
NOT a harness failure: every run ended in a valid state, no run
threw, no invalid transition was recorded, and the full 2,016-run
sweep reproduced exactly across two independent runs (see §6).

Two separate effects produce the 0 (measurement, §5):

1. **Early deaths dominate:** 1,835/2,016 runs (91.0%) end in death,
   most on floors 2–8, overwhelmingly to ordinary melee (see §3).
   Even uncapped, the win rate would be very low — only 11–54 runs
   per policy reach floor 10+.
2. **The 600-turn cap binds the tail:** the deepest runs (floor 16)
   consume all 600 turns at ~35–38 turns/floor. At that pace a
   25-floor win needs ~875–950 turns, so no run can win inside the
   cap even in principle. The cap is the D-8.9 Phase 4 precedent;
   whether it (or the bots' turn economy) should change is a
   coordinator decision at integration, not a WS-3 retune.

## §1 The four policies (frozen definitions)

All four share the D-8.8 sane-targeting core: attack an adjacent
enemy, boss included; BFS stair-seeking (boss on boss floors); drink
/ consumable / merchant rules per policy. The Phase 4 drive policy
(oscillates, never leaves floor 1) is NOT re-run: D-8.8 keeps it only
as a documented negative control. The Phase 4 BFS policy is the
direct ancestor of **skilled** (same BFS core + lowest-HP targeting);
its numbers are not reused as verdicts.

| Policy | Potion rule | Consumables | Targeting | Movement | Merchant |
|---|---|---|---|---|---|
| **novice** | drink at hp ≤ 10 | never | adjacent, boss first, else first found | 50% BFS to stairs / 50% random open step (local deterministic PRNG, never the game RNG) | never |
| **cautious** | drink at hp < 50% maxhp; bandage if dry and hp < 50% | smoke when ≥ 2 alerted adjacent and hp < 40% | adjacent, lowest-HP first; RETREAT from adjacent enemy at hp < 30% | BFS to stairs / boss | potion if potions < 2; weapon if affordable keeping 20g reserve |
| **aggressive** | drink at hp ≤ 10; bandage at hp ≤ 15 if dry | bomb when ≥ 3 adjacent | adjacent, boss first, else HIGHEST-HP | hunt nearest enemy while within 6 steps, else BFS to stairs / boss; never retreats | weapon if affordable, else potion when hp < 50% |
| **skilled** | drink at hp ≤ 30% maxhp; bandage if dry and hp ≤ 30% | bomb when ≥ 2 adjacent AND (adjacent elite/boss OR hp < 50%); smoke when ≥ 2 alerted adjacent and hp ≤ 30% | adjacent, boss first, else lowest-HP (finish kills); retreat only at hp ≤ 20% with adjacent enemy and no potion and no bandage | BFS to stairs / boss | potion if potions < 3; weapon if affordable; relic if gold ≥ price + 30 |

## §2 Skilled policy vs the D-8.2 provisional targets (measurement only)

Pooled across classes for the band comparison ONLY (4 × 42 = 168
runs per band); the per-class tables in §4 stay separate.

| Difficulty | Skilled wins | Target band | Position |
|---|---|---|---|
| Delver | 0/168 = 0.0% | 35–55% | BELOW band |
| Wanderer | 0/168 = 0.0% | 15–30% | BELOW band |
| Nightmare | 0/168 = 0.0% | 5–15% | BELOW band |

No band is met. No verdict and no retune follow from WS-3 alone;
the coordinator confirms or revises the bands at integration with a
written rationale (D-8.2), on WS-2/WS-3/WS-4 evidence.

## §3 Death causes (all 1,835 deaths classified; 0 "other")

Death cause is read from the killing log line. The first sweep run
(v1) left 525 deaths (28.6%) as "other"; investigation showed those
were thorns-masked kills — a thorns retaliation line
("Thorns strike the X for N.") is logged between the killing hit and
the death line, so the old single-line classifier read the thorns
line instead of the blow. The classifier now scans the newest four
log lines, skips thorns lines, and records the matched killing line
(`deathBlow`) on every attempt. The full sweep was re-run with the
fixed classifier; the v1→v2 diff (see §6) proves the re-run
reproduced every run exactly and only the cause labels changed.
Result: **0 unclassified deaths** in v2.

Per-policy death-cause totals (deaths only):

| Policy | Deaths | Melee | Ranged | Trap | Boss melee | Boss special | Exploder blast |
|---|---|---|---|---|---|---|---|
| novice | 448 | 406 | 25 | 12 | 1 | 2 | 2 |
| cautious | 461 | 361 | 69 | 26 | 4 | 1 | 0 |
| aggressive | 456 | 430 | 19 | 1 | 1 | 5 | 0 |
| skilled | 470 | 366 | 62 | 35 | 4 | 2 | 1 |
| **Total** | **1,835** | **1,563 (85.2%)** | **175 (9.5%)** | **74 (4.0%)** | **10 (0.5%)** | **10 (0.5%)** | **3 (0.2%)** |

Ordinary melee kills 85% of all dead bots. Bosses almost never land
the killing blow (20/1,835) — bots die to regular enemies long
before boss DPS matters, which bounds what WS-5's boss re-measurement
can explain about overall win rate. The cautious policy dies most to
ranged enemies and traps (69 + 26) — consistent with its retreats
leaving it exposed at range and its longer survival (more floors =
more trap exposure). The skilled policy's 35 trap deaths are the
highest absolute count for the same reason (deepest mean survival on
Delver).

## §4 Per-policy tables (per class × difficulty, never merged)

Columns: wins/42, mean floors reached, mean turns, mean distinct
tiles visited, dead, stalled (turn-cap), stall events (100-turn
stretches with no progress event — see §5), death causes.
All win rates are 0.0%.

### Novice — 0 wins, 448 dead, 56 stalled / 504; mean floors 4.79; stall events 0

| Class | Difficulty | Wins | Mean floor | Mean turns | Mean tiles | Dead | Stalled | Stall ev. | Death causes |
|---|---|---|---|---|---|---|---|---|---|
| knight | delver | 0 | 5.86 | 336 | 105.3 | 33 | 9 | 0 | boss melee:1, melee:29, ranged:2, trap:1 |
| knight | wanderer | 0 | 4.05 | 215 | 77.1 | 40 | 2 | 0 | melee:38, trap:2 |
| knight | nightmare | 0 | 2.79 | 128 | 53.8 | 42 | 0 | 0 | melee:40, ranged:2 |
| rogue | delver | 0 | 5.52 | 311 | 99.0 | 35 | 7 | 0 | exploder:1, melee:28, ranged:3, trap:3 |
| rogue | wanderer | 0 | 4.29 | 230 | 81.7 | 39 | 3 | 0 | boss special:1, melee:34, ranged:3, trap:1 |
| rogue | nightmare | 0 | 2.38 | 104 | 45.9 | 42 | 0 | 0 | melee:36, ranged:5, trap:1 |
| acolyte | delver | 0 | 7.79 | 455 | 131.2 | 28 | 14 | 0 | melee:26, trap:2 |
| acolyte | wanderer | 0 | 5.69 | 324 | 103.3 | 37 | 5 | 0 | melee:36, ranged:1 |
| acolyte | nightmare | 0 | 3.76 | 203 | 76.5 | 41 | 1 | 0 | melee:38, ranged:3 |
| ranger | delver | 0 | 7.02 | 411 | 119.0 | 29 | 13 | 0 | exploder:1, melee:26, ranged:2 |
| ranger | wanderer | 0 | 4.98 | 263 | 89.7 | 40 | 2 | 0 | melee:37, ranged:2, trap:1 |
| ranger | nightmare | 0 | 3.31 | 176 | 70.2 | 42 | 0 | 0 | boss special:1, melee:38, ranged:2, trap:1 |

### Cautious — 0 wins, 461 dead, 43 stalled / 504; mean floors 4.76; stall events 100

| Class | Difficulty | Wins | Mean floor | Mean turns | Mean tiles | Dead | Stalled | Stall ev. | Death causes |
|---|---|---|---|---|---|---|---|---|---|
| knight | delver | 0 | 5.55 | 206 | 81.6 | 39 | 3 | 8 | boss melee:1, melee:30, ranged:3, trap:5 |
| knight | wanderer | 0 | 4.29 | 146 | 64.1 | 41 | 1 | 4 | melee:31, ranged:8, trap:2 |
| knight | nightmare | 0 | 2.64 | 100 | 44.7 | 40 | 2 | 9 | melee:28, ranged:12 |
| rogue | delver | 0 | 5.88 | 210 | 84.0 | 36 | 6 | 5 | boss melee:1, melee:26, ranged:7, trap:2 |
| rogue | wanderer | 0 | 3.55 | 130 | 55.4 | 40 | 2 | 10 | boss melee:1, melee:32, ranged:6, trap:1 |
| rogue | nightmare | 0 | 2.31 | 124 | 37.9 | 39 | 3 | 22 | melee:36, ranged:3 |
| acolyte | delver | 0 | 8.60 | 315 | 108.1 | 35 | 7 | 0 | melee:30, ranged:3, trap:2 |
| acolyte | wanderer | 0 | 5.48 | 196 | 85.2 | 41 | 1 | 4 | boss special:1, melee:36, ranged:3, trap:1 |
| acolyte | nightmare | 0 | 3.33 | 114 | 54.5 | 41 | 1 | 5 | melee:34, ranged:5, trap:2 |
| ranger | delver | 0 | 7.33 | 303 | 99.6 | 31 | 11 | 14 | melee:24, ranged:3, trap:4 |
| ranger | wanderer | 0 | 4.88 | 193 | 74.7 | 38 | 4 | 11 | boss melee:1, melee:25, ranged:8, trap:4 |
| ranger | nightmare | 0 | 3.29 | 122 | 54.0 | 40 | 2 | 8 | melee:29, ranged:8, trap:3 |

### Aggressive — 0 wins, 456 dead, 48 stalled / 504; mean floors 5.16; stall events 4

| Class | Difficulty | Wins | Mean floor | Mean turns | Mean tiles | Dead | Stalled | Stall ev. | Death causes |
|---|---|---|---|---|---|---|---|---|---|
| knight | delver | 0 | 6.62 | 284 | 104.1 | 33 | 9 | 0 | boss melee:1, boss special:1, melee:30, ranged:1 |
| knight | wanderer | 0 | 4.55 | 175 | 76.7 | 40 | 2 | 0 | melee:36, ranged:4 |
| knight | nightmare | 0 | 2.95 | 95 | 49.4 | 42 | 0 | 0 | melee:40, ranged:2 |
| rogue | delver | 0 | 6.33 | 288 | 105.0 | 32 | 10 | 4 | boss special:1, melee:30, ranged:1 |
| rogue | wanderer | 0 | 4.07 | 153 | 71.0 | 41 | 1 | 0 | boss special:1, melee:38, ranged:2 |
| rogue | nightmare | 0 | 2.57 | 81 | 46.0 | 42 | 0 | 0 | boss special:1, melee:37, ranged:4 |
| acolyte | delver | 0 | 8.14 | 367 | 126.6 | 31 | 11 | 0 | melee:29, ranged:2 |
| acolyte | wanderer | 0 | 5.64 | 225 | 94.8 | 41 | 1 | 0 | boss special:1, melee:40 |
| acolyte | nightmare | 0 | 3.14 | 105 | 54.5 | 41 | 1 | 0 | melee:40, ranged:1 |
| ranger | delver | 0 | 8.14 | 352 | 120.1 | 34 | 8 | 0 | melee:33, trap:1 |
| ranger | wanderer | 0 | 6.26 | 261 | 98.0 | 37 | 5 | 0 | melee:37 |
| ranger | nightmare | 0 | 3.50 | 116 | 56.3 | 42 | 0 | 0 | melee:40, ranged:2 |

### Skilled — 0 wins, 470 dead, 34 stalled / 504; mean floors 5.13; stall events 35

| Class | Difficulty | Wins | Mean floor | Mean turns | Mean tiles | Dead | Stalled | Stall ev. | Death causes |
|---|---|---|---|---|---|---|---|---|---|
| knight | delver | 0 | 6.76 | 237 | 93.2 | 38 | 4 | 0 | melee:31, ranged:4, trap:3 |
| knight | wanderer | 0 | 3.90 | 127 | 61.3 | 40 | 2 | 4 | melee:32, ranged:5, trap:3 |
| knight | nightmare | 0 | 2.83 | 95 | 46.9 | 41 | 1 | 5 | melee:32, ranged:5, trap:4 |
| rogue | delver | 0 | 6.02 | 213 | 85.1 | 38 | 4 | 4 | melee:23, ranged:9, trap:6 |
| rogue | wanderer | 0 | 4.02 | 142 | 62.5 | 40 | 2 | 9 | boss special:1, melee:32, ranged:7 |
| rogue | nightmare | 0 | 2.43 | 61 | 37.5 | 42 | 0 | 0 | melee:33, ranged:8, trap:1 |
| acolyte | delver | 0 | 8.57 | 312 | 109.2 | 37 | 5 | 0 | boss special:1, exploder:1, melee:32, ranged:2, trap:1 |
| acolyte | wanderer | 0 | 6.90 | 253 | 96.7 | 36 | 6 | 0 | boss melee:1, melee:30, ranged:4, trap:1 |
| acolyte | nightmare | 0 | 3.57 | 103 | 55.6 | 42 | 0 | 0 | melee:34, ranged:7, trap:1 |
| ranger | delver | 0 | 7.88 | 294 | 106.5 | 36 | 6 | 4 | boss melee:1, melee:26, ranged:3, trap:6 |
| ranger | wanderer | 0 | 5.17 | 181 | 76.3 | 39 | 3 | 4 | melee:30, ranged:4, trap:5 |
| ranger | nightmare | 0 | 3.43 | 112 | 55.6 | 41 | 1 | 5 | boss melee:2, melee:31, ranged:4, trap:4 |

Reading the tables: difficulty orders the outcome far more than
class or policy. On Nightmare every policy in every class dies on
mean floor 2.3–3.8 with 40–42/42 dead. On Delver the Acolyte and
Ranger go deepest (mean floor 7–8.6) in all policies — the two
ranged/sustain classes survive longest against ordinary melee, while
Knight stalls lowest on Delver (5.5–6.8). No policy dominates: the
best mean floor per policy is 4.76–5.16, within noise of each other,
and the deepest single run per policy is floor 11 (novice), 16
(cautious), 12 (aggressive), 16 (skilled).

## §5 Depth, bosses, stalls, and the turn-cap binding

Per-policy depth (out of 504 runs each):

| Policy | Max floor | Runs ≥ floor 10 | Runs ≥ floor 5 | Runs killing ≥ 1 boss | Runs killing ≥ 2 bosses |
|---|---|---|---|---|---|
| novice | 11 | 11 | 203 | 182 | 7 |
| cautious | 16 | 39 | 181 | 147 | 39 |
| aggressive | 16 | 54 | 218 | 197 | 53 |
| skilled | 16 | 49 | 202 | 176 | 49 |

No run reached floor 20, let alone 25. The deepest runs overall
(floor 16, 3 bosses slain, 8 relics, 600 turns — e.g.
cautious/acolyte/delver/seed 6 and skilled/knight/delver/seed 29)
all end STALLED at the cap, still progressing when the budget ran
out. At the observed pace of ~35–38 turns/floor, a 25-floor win
needs ~875–950 turns — the 600-turn cap (D-8.9) makes winning
impossible for any policy at this pace, independent of difficulty.
That is a measurement about the cap and the bots' turn economy, not
a difficulty verdict: the bots also die on floors 2–8 in 91% of runs.

Stall outcomes cluster one floor before (or just after) boss floors,
where the turn budget expires: novice stalls on floor 9 (35 of its
56 stalls — the floor before boss floor 10); aggressive on floors
11–12 (44 of 48 — after boss 10, before boss 15); cautious and
skilled on floors 13–14 (16–21 of their stalls — before boss 15).
These are cap-exhaustion stalls, recorded as STALLED per D-8.9,
never as wins or deaths. Stalled runs use a mean of 593 of the 600
turns — the budget, not a freeze, ends them.

Deaths by floor (all policies, 1,835 deaths): floor 1: 16, 2: 204,
3: 605, 4: 365, 5: 93, 6: 250, 7: 117, 8: 89, 9: 45, 10: 2, 11: 28,
12: 14, 13: 2, 14: 5. 93.9% of deaths happen on floors 2–8. Floor 3
alone accounts for 605 deaths (33.0%) — the single deadliest floor
in the dataset, for all four policies. WS-3 records the distribution
as measured; why floor 3 is so lethal (difficulty step, layout,
merchant-floor interaction, or something else) is a question for
WS-2's generation evidence and the integration retune, not a WS-3
finding.

Stall EVENTS (100 consecutive turns with no progress event — no
floor up, kill, gold change, item pickup, relic/weapon change, or
merchant buy) are a different, narrower signal, and they are BOT
stalls per D-8.8 unless a defect is shown:

| Policy | Stall events | Where |
|---|---|---|
| novice | 0 | — (it keeps killing while wandering, so no 100-turn dry stretch) |
| cautious | 100 | floors 2–5 (95 of 100) — retreat kiting: at hp < 30% it steps away from adjacent enemies instead of killing them, and the enemies chase it around the same rooms |
| aggressive | 4 | floor 3 |
| skilled | 35 | floors 2–5 (all 35) — early-floor dry stretches while fighting without a kill; the run then recovers and progresses |

No stall event was traced to a pathfinding failure, a frozen
encounter, or an impossible seed. The cautious policy's 100 events
are its retreat rule doing exactly what it says — a policy
artefact, not game difficulty evidence.

Per-policy economy / combat aggregates (means over 504 runs):

| Policy | Mean dmg dealt | Mean dmg taken | Mean potions used | Mean gold earned | Mean gold spent | Mean kills | Mean merchant buys | Mean relics held |
|---|---|---|---|---|---|---|---|---|
| novice | 835 | 263 | 6.9 | 374 | 0.0 | 43.5 | 0.0 | 3.2 |
| cautious | 821 | 283 | 7.3 | 339 | 9.5 | 39.1 | 0.2 | 2.5 |
| aggressive | 1,140 | 297 | 6.4 | 461 | 12.5 | 52.6 | 0.2 | 3.4 |
| skilled | 946 | 309 | 6.7 | 372 | 16.5 | 44.5 | 0.3 | 2.9 |

Aggressive deals the most damage and earns the most gold (it hunts
and kills the most: 52.6 kills/run) but takes the most damage per
kill and still wins nothing. Merchant use is negligible in all
policies (0.0–0.3 buys/run): bots rarely stand adjacent to the
merchant with gold to spare, and the cautious/skilled reserve rules
bind. Gold spent is correspondingly tiny (0–16.5/run against
339–461 earned) — the merchant is not functioning as a gold sink
for bots at this pace. That is a measurement for the economy retune
(D-8.5), not a claim about human play.

## §6 Integrity: determinism, the classifier fix, and the BFS fix

- **Determinism spot-check** (in-harness, every run): skilled /
  knight / delver / seed 1 reproduces exactly across two runs in
  the same process.
- **Full-sweep reproduction:** the sweep was run twice end to end
  (v1, then v2 after the classifier fix below). The v1→v2 diff over
  all 2,016 per-attempt records shows **zero differences in any
  field except `deathCause` and the new `deathBlow`** — every
  outcome, floor, turn count, kill, damage, gold, potion, and
  equipment value reproduced exactly. The game + harness are fully
  deterministic for a given seed + policy + class + difficulty.
- **Classifier fix (v1 → v2):** 531 of 1,835 death causes changed
  (479 other→melee, 44 other→ranged, 2 other→trap, 6 boss
  melee→boss special — thorns-masked boss specials); "other" went
  from 525 to **0**. The v1 files are kept under
  `tests/harness/results-v1/` (with the v1 run log) so the
  coordinator can audit the change; they are not part of the v2
  dataset.
- **BFS pathing fix (before any counted run):** the first draft
  treated enemy-occupied tiles as blocked for BFS. The debug trace
  on skilled/knight/delver/seed 1 showed the bot oscillating for
  600 turns on floor 1 (path flipping as enemies shuffled in a
  corridor). BFS now routes over floor tiles only (Phase 4
  precedent — stepping onto an enemy tile attacks it, which is the
  desired behaviour); only the merchant's tile blocks, because
  bumping the merchant opens the shop instead of moving. After the
  fix the same seed descends floor 1 in 37 turns and dies on floor
  7 at turn 267. No counted run used the buggy pathing.
- **Harness checks:** 19 PASS, 0 FAIL — all 2,016 runs executed,
  every run in a valid state (floor 1–25, won/dead/stalled, turns ≤
  cap, no invalid transitions), no exceptions, every cell 42 runs,
  determinism spot-check passed. The harness also exports
  `runAttempt` / `runPolicy` behind a `require.main === module`
  guard for WS-6 reuse, and carries a `WS3_DEBUG_RUN=1` env-gated
  single-run tracer (diagnostic aid, not part of the 2,016).
- **Full suite:** re-run as part of WS-3 verification (runner log:
  `tests/harness/mc-phase8-ws3-suite.log`; per-harness last lines
  only — the log is the record). **12 pass, 27 fail out of 39
  harnesses** (plus WS-3 itself: 19/19). The authority harness
  `mc-phase7-integration.cjs` is green (96/96), as are
  `mc-phase4-balance.cjs` (10/10), `mc-baseline.cjs`,
  `mc-phase1-defects.cjs`, `mc-phase5-ws1..ws4`,
  `mc-phase7-ws1`, `mc-ws1-pathfinding-rng`,
  `mc-ws4-regression`, and `loop2-gamepad-harness.cjs`. All 27
  failures are **pre-existing on the design-freeze base**: WS-3
  changed no tracked file (`git status` shows only WS-3's own new
  files; `git diff` is empty), so no failure can have been caused
  by WS-3. Classification of the 27:
  - **Load-order / version anchor staleness (12 harnesses):**
    `mc-phase2-extraction` (S1a, 33 modules),
    `mc-phase3-integration` (A1 33 modules; H1 serial v1 vs v2
    now), `mc-phase3-ws6` (C1 serial v1),
    `mc-phase4-integration` (A1/A2, 33 modules/tags),
    `mc-phase5-integration` (H1, 33), `mc-phase5-ws5` (R10, 33),
    `mc-phase6-integration` (A1, 37), `mc-phase6-ws4` (F5, 33),
    `mc-phase7-ws2` (A4, 37), `mc-phase7-ws3` (H6/H7, 37),
    `mc-phase7-ws4` (G1/G2, 37), `mc-phase7-ws5` (A10/K1, 37).
    The tree has 40 modules and serial v2; these harnesses assert
    the old counts. Spent anchors — do not rewrite to fake green
    (D-8.6).
  - **WS-harness patch-state staleness (14 harnesses):** the
    per-workstream harnesses apply in-memory patches against
    pre-integration source anchors, and fail because the integrated
    tree already carries the patches (or, for `mc-phase4-ws6`,
    because its NEG checks expect the R-1 blast-kill bug to still
    be present — it is fixed in-tree): `mc-phase3-ws1` (29),
    `mc-phase3-ws3` (4), `mc-phase3-ws4` (7), `mc-phase3-ws5` (4),
    `mc-phase4-ws1` (12), `mc-phase4-ws2` (4), `mc-phase4-ws3`
    (9), `mc-phase4-ws4` (12), `mc-phase4-ws5` (11),
    `mc-phase4-ws6` (NEG), `mc-phase6-ws1` (2),
    `mc-phase6-ws2` (3), `mc-phase6-ws3` (3), `mc-phase6-ws4`
    (11, audio patch-state). Pre-existing; same spent pattern.
  - **Harness's own patch crash (1):** `mc-phase3-ws2` throws
    `TypeError` in its in-memory `patch-tryMove` (its scratch
    player has no `consumables`) — the real `tryMove` is proven
    by the 2,016 WS-3 runs. Pre-existing harness staleness.
  - **Behavioural, needs coordinator triage (2 checks in 2
    harnesses, one already counted above):** `mc-phase7-ws5` C2
    (pause menu opens and pauses — C3–C5 pass — but focus does
    not land on Resume as asserted) and C8 (the `buildScreens()`
    idempotency check; `buildScreens()` IS guarded by
    `_screensBuilt` in-tree, so the failure mechanism is
    undetermined from the log alone) — this harness is already
    counted in the 12 anchor harnesses (A10/K1), so the buckets
    sum to 28 counts over 27 unique failing harnesses;
    `mc-ws5-presentation` W-FOCUSe — **proven stale, not a game
    bug:** WS-3 reproduced the scenario and Space DOES restart
    from the end screen (`playing`, fresh run); the check asserts
    the Phase 5 knight HP of 32, but the knight is 40 HP in the
    current tree. Neither was caused or changed by WS-3; both
    need a coordinator decision (fix the harness expectation vs
    investigate the game), not WS-3 action.

## §7 Open items for the coordinator (not WS-3 decisions)

1. **D-8.2 bands:** skilled 0.0% on all three difficulties vs
   35–55 / 15–30 / 5–15%. Confirm or revise with written
   rationale at integration — WS-3 makes no recommendation.
2. **Turn cap (D-8.9):** the 600-turn cap binds the tail (§5) —
   no policy can win inside it at ~35–38 turns/floor. The design
   allows a justified different cap; the decision and its
   justification belong to integration.
3. **Early melee deaths:** 85% of deaths are ordinary melee on
   floors 2–8. Whether that is intended difficulty or a tuning
   target is a D-8.5 retune decision on this evidence.
4. **Cautious retreat kiting:** 100 stall events, floors 2–5 —
   the retreat rule as specified produces BOT stalls. If a future
   policy revision wants fewer, the rule (not the game) is what
   changes.
5. **Merchant as a gold sink:** 0.0–0.3 buys/run for bots; gold
   earned (339–461/run) is barely spent. Human-play evidence
   (WS-4) may differ; do not retune the economy on bots alone.
6. **WS-6 verification:** re-run this harness and the full suite
   on the integrated tree; the harness is deterministic, so any
   divergence after integration is a real change, not noise.
