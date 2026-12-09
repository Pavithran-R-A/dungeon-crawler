# Balance Report

## Win rates — SEPARATE statistics, never merged

These numbers come from DIFFERENT test types, drivers, seeds, and game
revisions. They must never be combined into one statistic.

| Source | Result | Test type | Driver / revision | Date |
|---|---|---|---|---|
| Competent-bot simulation | 21 wins / 30 attempts (70%) | Live CDP-driven play (real dispatched keys, Electron 45.5.0 under Xvfb) — the old "Headless simulation (internal calls)" label was WRONG, corrected by Phase 8 WS-1 | `bot-measure.cjs` v4, game file md5 `2ca0f60c…` = main `00d94248` | Measured 2026-11-30 |
| Live CDP-driven play | 2 wins / 25 attempts (~8%) | Genuine input-driven play (real dispatched keys, headless Chrome) | `harden-fixed-win*.mjs`, `loop2-win.mjs` — BFS-guided bot, drink at HP ≤ 20 | 2026-11-29 → 2026-11-30 |
| Hardening Loop 3 | 0 wins / 12 attempts (0%) | Genuine input-driven play (real dispatched keys, 1920×1080) | `loop3-win.mjs` + proven `harden-fixed-win2` driver | 2026-11-30 |

### Reconciliation (RESOLVED — Phase 8 WS-1, 2026-12-05; proven by `tests/harness/mc-phase8-ws1.cjs`, 68/68)

**The driver was recovered.** The "competent-bot simulation" was never a
headless simulation. The driver is `bot-measure.cjs` (v4, final) at
`~/workspace/demo-windows-20261127/dungeon-crawler/verification/` — live
CDP-driven play of the shipped `app/index.html` in the official Electron
45.5.0 Linux build under Xvfb, with REAL key events (arrows + Q + Enter).
Only the CHOICE of key uses state inspection; every move, attack, and potion
drink goes through the game's own `keydown → tryMove / drinkPotion` path.
It is the SAME test type as the 2/25 and 0/12 batches.

**Policy (from the driver source, not the doc).** Drink a potion at hp ≤ 12,
or hp ≤ 20 with no enemy within 3, or hp ≤ 18 on floor 5 (boss floor).
Adjacent enemy → bump-attack the weakest adjacent one, boss last unless it
is the only adjacent enemy. Otherwise, in priority order: collect the weapon
upgrade → collect a potion item (if carrying < 3) → fight the nearest
killable enemy (danger-aware BFS: among shortest paths, prefer the step
ending adjacent to the fewest enemies) → descend when the floor is done
(weapon + potions collected and no enemies left, or hp < 16). Gold ignored
(it buys nothing). Turn cap 1200 steps (the header comment says 2000; the
code enforces 1200), 40-step no-progress cap, 200-step wandering breaker.

**Seeds: none.** The old game had no seeded RNG (pre-G02, `Math.random`).
`bot-runs-20261130.json` carries no seed on any of its 46 records and the
driver contains no seed. The 21/30 is therefore NOT exactly reproducible
run-for-run — only its distribution is.

**Revision.** The measured file is md5 `2ca0f60c368fd686684c251b7706a86f`
(756 lines, 5 floors), byte-for-byte identical to main `00d94248:app/index.html`.
The 0/12 Loop 3 drivers cite the SAME md5 in their headers — same revision.
The 2/25 batches are documentary, not byte-verified: per
`HARDEN-FIXED-VERIFY.md` they ran against two nearby files (harden-fixed:
md5 `0b18decd`, 700 lines; reverify: the ts-spaces live copy, md5 `2a93d368`)
that differ from the pre-fix game by exactly the one-line H-01 `turnCount`
reset, which cannot affect in-run balance. Neither file survives on disk,
so that identity cannot be byte-checked today. The measured `2ca0f60c` file
itself already contains the H-01 fix (line 174), and the surviving win logs
corroborate the same constants (Rune Sword = top weapon ATK 14, floor-5 wins).

**Per-run recount (from `bot-runs-20261130.json`, not the doc table).**
46 records: 21 won / 9 dead / 9 timeout / 4 stuck / 3 bot-stalled. The
30 valid attempts (won + dead) are runs 1–6, 20, 21, 23, 25, 26, 28–46:
21 wins = 70.0%. Deaths: floor 3 ×1, floor 4 ×6, floor 5 ×2 — all 9 with
0 potions left. Mean valid-run length 370 turns (win mean 410, death mean 275).

**The 2/25 composition (recounted from the machine logs, never merged).**
2 + 8 + 1 + 6 + 6 + 2 = 25 attempts, 2 wins: reverify 2/1, harden 8/0,
harden-win2 1/1, harden-fixed 6/0, harden-fixed-win2 6/0, loop2 2/0.
Win #1: reverify attempt 2 — won floor 5, 27 kills, 448 turns, Rune Sword,
7 HP. Win #2: harden-win2 attempt 1 — won floor 5, 25 kills, 428 turns,
Rune Sword, 1 HP. Round 1 (14 attempts / 0 wins) is EXCLUDED: it ran against
the pre-fix game, before the 9 balance fixes.

**The 0/12 composition.** 2 + 4 + 6 = 12 attempts, 0 wins
(`loop3-shots.json`, `loop3-shots2.json`, `loop3-win.json`). The G01b stall
survives in machine form: loop3-shots2 attempt 6, still playing on floor 5,
27 kills, 219 gold, 679 turns, Kingsbane, 27 HP, 1 potion. (The old doc text
said "26 kills, 2 potions, 28 HP" for this run; the machine record says 27 kills,
1 potion, 27 HP — the machine record governs.)

**The gap is BOT POLICY, not the game.** Same balance revision, three
policies: the competent bot (potion discipline, weapon-first, danger-aware
BFS, weakest-adjacent boss-last, descend-when-done) wins 21/30; the live
clear-floor bot (drink at HP ≤ 20, nearest enemy, nearest NON-boss first on
the boss floor — the G01b stall policy) wins 2/25 and 0/12. The live bot has
no weapon-first / potion-discipline / danger-aware policy. Nothing about the
game changed between the 21/30 and the 0/12 (same md5); the 2/25 files differ
only by the balance-neutral H-01 reset line.

**Reproduction (the only valid re-run).** On 2026-12-05 the recovered driver
was re-run unmodified against the md5-verified original file (Electron
45.5.0, Xvfb, 6 fresh runs): 5 wins / 6 attempts, 6/6 valid outcomes, mean
353 turns; the single death repeats the known pattern (floor 4, melee slime,
0 potions). Evidence: `docs/release/phase8-ws1-repro/` (REPRO.md +
`bot-runs-repro-20261205.json`). 5/6 vs 21/30 is noise at n=6 — no rate is
asserted from 6 runs. The driver is not broken and the 21/30 was not a fluke.

**A verbatim re-run against the current code is INVALID** (proven in the
harness §C, not asserted): the driver's damage table covers only weaponIdx
0..4 (the current game has 24 weapons, so it yields NaN past idx 4); it
treats floor 5 as THE boss floor (current bosses: 5/10/15/20/25, win on
floor 25); its 1200-step cap is below the projected ~1850-turn length of a
25-floor run; it sends only arrows/Q/Enter and has no handling for classes,
difficulties, relics, merchant, or consumables. A verbatim re-run would
measure a degraded bot timing out, not the competent policy. The proper
re-measurement vehicle is WS-3's seeded sims (D-8.8 skilled policy).

Do NOT force a 70% win rate. A loss may be intended. An impossible seed,
a frozen encounter, or an unfair untelegraphed mandatory attack is a defect,
not difficulty — and no difficulty target is derived from these three
historical numbers (D-8.1).

## Required balance verification (Phase 8 — RUN; see PHASE8-INTEGRATION.md)

- 10,000 deterministic dungeon-generation cases — WS-2, 10,000/10,000 PASS.
- 2,000 complete seeded gameplay simulations (across difficulties/classes)
  — WS-3, 2,016 runs (4 policies × 4 classes × 3 difficulties × 42 seeds).
- 100 genuine input-driven gameplay attempts — WS-4, 100 attempts
  (0 wins / 81 deaths / 19 stalled; 3/3 deepest Delver seeds WON at
  raised caps).
- Targeted boss-encounter tests; multiple bot policies
  (novice-like, cautious, aggressive, skilled) — WS-5, 83/83
  (300 boss attempts; G09 effect −15% to −22% per boss, re-measured).
- Capture per attempt: seed, difficulty, class, outcome, floors reached,
  death cause, equipment, damage dealt/received, potions used, gold,
  turn count, stalled states, invalid transitions — per D-8.10, in all
  five workstream result files under `verify/` and `tests/harness/`.

## Current constants (baseline, updated by Phase 8 WS-1, 2026-12-05 — verified from the tree at `31286b3`)

25 floors · 5 biomes (mossy, flooded, ember, fungal, bone) · 3 difficulties
(Delver 0.8x enemy hp/atk, +1 starting potion; Wanderer 1.0x, 1 starting
potion; Nightmare 1.3x enemy hp / **1.2x enemy atk** [R-3, was 1.3x],
**0.85x** potion drops [R-3, was 0.75x], 1.25x gold) ·
4 classes (Knight / Rogue / Acolyte / Ranger) · 24 weapons, ATK 4–36 across
6 tiers · potion heal 16 (+ potionBonus; G03: the HUD/log now report the
ACTUAL HP restored, not the nominal 16) · kill potion-drop **0.40**
[R-2, was 0.35] · 36 relics (32 beneficial + 4
cursed; D-7.1: cursed relics never enter the unidentified pool) · 20 enemy
types (Crypt Thief and Moss Acolyte now unlock at floor **4** [R-1, was 3];
Crypt Archer stays 3) · 5 bosses on floors 5/10/15/20/25 · 30 achievements ·
slime spit 2 (cooldown 1 turn).

The old "5 floors / weapons ATK 4/6/8/11/14" constants in this section
described the PRE-Phase-3 game — the same revision the three historical
win-rate statistics were measured against. Do NOT compare Phase 8 numbers
against the historical 21/30, 2/25, or 0/12 as if they were the same game:
different floor count, weapon table, classes, difficulties, relics, and
boss structure.

Boss BONE SHATTER +4 every 4th turn, TELEGRAPHED (G09 fix): the telegraph
turn deals no damage and replaces a normal 6-damage hit, so vs a stationary
hero the Bone King deals 22 per 4-turn cycle instead of 28 (−21% boss DPS).
A hero who steps away avoids the +4 entirely. This is a real balance change
introduced by the G09 fix; Phase 8 must re-measure boss-encounter difficulty
(win rates, damage taken per boss attempt) against the new cycle before any
verdict on boss difficulty is drawn. Do NOT compare post-fix boss numbers
against pre-fix boss numbers as if they were the same encounter. (WS-5
re-measures boss DPS per D-8.4.)

Enemy movement is now genuinely shortest-path BFS (WS-1, merge
`6b06c25`), not greedy Manhattan: chasers close in, so kiting a chaser
in a 2-cycle no longer works at distance — the game is slightly harder
for a fleeing hero. This is the intended consequence of G01, not a
balance retune (no stats changed), but Phase 8 must measure its effect
on win rates. The Loop 3 250-turn boss stall is explained (see G01b in
AUDIT-LEDGER.md): primarily the bot's policy (nearest non-boss first,
ignores an adjacent boss), amplified by the old greedy movement. If the
Loop 3 bot is reused for balance measurement it needs the sane
targeting policy or a stuck-iteration detector — bot work, not game
work. Do NOT treat bot-policy stalls as game difficulty evidence.

## Phase 8 measurement + retune (2026-12-05; full record in PHASE8-INTEGRATION.md)

**Measured (pre-retune, skilled bot, cap 600, seeds 1–42):** 0/504 wins;
mean floors Delver 7.31 / Wanderer 5.00 / Nightmare 3.07; floor-3 death
share 605/1,835 = 0.330; 91% of runs die, 85.2% to ordinary melee.
**Live (WS-4, 100 input-driven attempts):** 0 wins / 81 deaths / 19
stalled; mean floors Delver 10.1 / Wanderer 7.1 / Nightmare 3.6; 3/3
deepest Delver seeds WON at raised caps (2500 turns) — the game is
winnable; the cap-600 bot result is a floor metric, not a human proxy.
**Bosses (WS-5, re-derived 2026-12-06 by W-DPS — see
PHASE8-WS5-RESULTS.md §1):** G09 telegraph effect per boss:
Bone King −20.8/−21.4/−21.9%, Drowned Duchess −20.0/−21.1/−21.7%
(ebb period 24/30/36 per 10 turns; the telegraph costs one `atk` per
period, the ebb is intended MC-091 behavior), Ember Matriarch
−21.1/−21.7/−22.2%, Spore Mother −15.3/−15.5/−15.7%, Crypt
Sovereign −17.9/−18.3/−18.6% (boss-only cycle 46/58/70; steady state
`atk+27`/turn from turn 23 once 3 mites bite). The pre-MC-091
Duchess/Sovereign figures (−16.7/−17.4/−17.9% and −17.9/−18.3/−18.7%)
are superseded. Boss encounters (starting gear, 300 attempts): 41 slain, 258 dead —
Bone King 20/20 Delver and Wanderer, 0/20 Nightmare; the other four
bosses 2/240, deaths overwhelmingly to telegraphed specials (197/258).

**Retune applied (numeric tables only, D-8.5):** R-1 thief + healer
minFloor 3 → 4; R-2 kill potion-drop 0.35 → 0.40; R-3 Nightmare
enemyAtkMult 1.3 → 1.2, potionDropMult 0.75 → 0.85. Plus two
stat-counter fixes from WS-4 findings: F-1 elite bonus purse now
bumps `runStats.goldEarned` (35,968 gold was undercounted in 79/100
live attempts); F-2 `grantRelic` now bumps `runStats.relicsFound`
(416 relics in 82/100 attempts were uncounted).

**Paired re-measurement (skilled, seeds 1–24, cap 600, n=288):**
Delver 7.1146 → 7.7292 (+0.61); Wanderer 4.9792 → 4.9583 (−0.02,
flat); Nightmare 2.9792 → 3.2188 (+0.24); floor-3 death share
0.3284 → 0.3438 (+0.015, within 0.5 SE); wins 0/288 both ways.
**D-8.2 bands revised** (with rationale): skilled-bot Delver 10–25% /
Wanderer 3–10% / Nightmare 0–5%, measured at the revised cap 1200
(D-8.9; a 25-floor win needs ~875–950 turns at bot pace).
**Floor-3 spike UNRESOLVED:** R-1's unlock stagger did not move it —
the spike is dominated by the enemy count jump 5 → 8 at floor 3, not
by the unlocks. The count-curve lever is identified for the next loop.

> Update 2026-12-06 (MC-087): measured floor-3 mean is 8.50 enemies,
> not the nominal 6 — the count-curve lever is bigger than stated.

**Do NOT compare** the Phase 8 skilled-bot numbers (0/288, cap 600)
against the historical 21/30 / 2/25 / 0/12 as if they were the same
game or the same measurement: different floor count, weapon table,
classes, difficulties, relics, boss structure — and a different bot
policy and turn cap. Per D-8.1 the three historical statistics stay
separate, forever.

## Step 1 retune sweep (2026-12-05/06; full record in verify/mc9-step1/)

**Measured (skilled bot, cap 1200, candidate 82c38984a669281b1a740e99cd32fe7da8bef0b2):**
Delver 23.81% (in band 10–25%), Wanderer 4.76% (in band 3–10%),
Nightmare 0.00% (in band 0–5%) — see `verify/mc9-step1/sweep-retune.json`,
adjudicated by the hardened `mc9-band-check.cjs` (MC-088/089, exit 0).
Balance targets MET on this candidate; the two-clean-cycles requirement
(FINAL-ACCEPTANCE.md) is still unmet, so the Difficulty gate stays OPEN.

**Caveat (MC-087, 2026-12-06):** the Step 1 retune was calibrated
against NOMINAL generation budgets, but measured populations run
1.29–1.66× nominal on 16 of 25 floors (F1 4.98 vs 3; F2 7.30 vs 5;
F3 8.50 vs 6; F4 10.61 vs 8; F6–F9 1.29–1.36×; F16–F19 1.26–1.28×;
F21–F24 1.18–1.19×) — swarmer groups cost 2 budget but spawn 3–5
(mean 4), and vault elite guards add +1 on ~35% of floors. The
retune's balance basis is therefore misstated until the generation
budget is fixed (W-MC102-110) and the sweep re-measured against the
corrected populations.

## Wave 2 promotion validation — PROMOTION FAILED (2026-12-06; full record in `MC9_BALANCE_EVIDENCE.md`)

**Measured on the integrated candidate `ws-mc9-integrated-wave1` @
`3a88148` (game code; the sweep JSONs record `gameCommit`
`aa11790`/`f398bc4`, each verified zero game-code difference from
`3a88148`): skilled bot v1.2, fresh held-out seeds 101–200, 1200 runs
(100 seeds × 4 classes × 3 difficulties), bounded-adaptive cap.
Result: 0 wins.**

| Difficulty | Wins (all-attempt) | Wilson 95% CI | Band | Verdict |
|---|---|---|---|---|
| Delver | **0/400 = 0.00%** | [0.00%, 0.95%] | 10–25% | **FAIL** |
| Wanderer | **0/400 = 0.00%** | [0.00%, 0.95%] | 3–10% | **FAIL** |
| Nightmare | **0/400 = 0.00%** | [0.00%, 0.95%] | 0–5% | PASS |

**1200 runs, 0 wins, 1186 deaths, 14 stalled (all Group B looping, 0
progressing), 0 exceptions, 0 invalid transitions.** Every batch
(seeds 101–104, 105–124, 125–144, 145–164, 165–184, 185–200)
independently fails the Delver and Wanderer bands. Mean floors:
Delver 9.30, Wanderer 6.47, Nightmare 4.36; max floor 20; F10+
237/1200 (19.8%), F15+ 17 (1.4%), F20+ 1 (0.08%), F25 0.

**The 23.81% Delver figure above is NOT the current figure.** It was
measured on the Step 1 retune candidate `82c38984` and was never
measured on the integrated candidate. The 22.92% held-out figure
(seeds 13–24, bot v1.1, base `1df2976`) likewise does NOT reproduce
on the integrated candidate. Neither figure may be presented as the
current balance state: the current measurement on the integrated
candidate is **0/400 Delver, 0/400 Wanderer**.

**Where the runs die:** F6 remains the top death floor, 205/1186 =
0.1728 (Delver 0.1548, Wanderer 0.2146, Nightmare 0.1490) — same
character as the retune baseline, not a new spike. The break is the
F10–F14 stretch: conditional survival F10+ → F15+ fell from 57%
(retune: 75/131) to **7%** (validation: 17/237); F11/F12 deaths are
12.9% of all deaths (vs 7.6% in the retune). Runs reach F10 at a
similar rate but collapse after the F10 boss.

**Ruled out:** bot version (paired v1.1/v1.2 on seeds 101–104:
identical 0-win outcome, 44/48 cells identical in outcome + floor);
seed generation (floor-entry HP/potions/gold/enemy/elite stats match
the retune within sampling noise); early game (F3 share 0.1526,
P1+P2+P3 fix holds); censoring (0 Group A stalls, cap not binding).

**Lineage gap:** `git log 4aca299..3a88148` = **53 commits** between
the retune measurement (Step 1C, `4aca299`, Delver 23.81% on seeds
1–42) and the integrated candidate. The 53 commits include the
MC-065–083 addendum groups, Step 2 persistence, and Wave 1
MC-084–101. **No sweep of the integrated candidate was ever run
before this task.** Prime suspects by mechanism only (none proven
causal): MC-091 boss differentiation, MC-069 `resolveKill`, MC-074
relic-retirement bonus removal, MC-094–101 cursed-relic validation,
MC-078 explicit-attack input.

**Next steps (diagnosis, not a retune — no retune was applied):**
D-1 — paired re-measurement on the OLD held-out seeds 13–24 at the
integrated candidate (144 runs, v1.2); D-2 — if D-1 confirms the
candidate is the cause, bisect the 53-commit range with paired sweeps
on seeds 13–24; D-3 — paired before/after experiment on the isolated
mechanism, then a targeted retune proposal. Do NOT stack changes; do
NOT trim F10–F14 density blindly (the F6 work proved density trims
displace deaths). Driver: new `tests/harness/mc9-balance-sweep.cjs`
(bot v1.2 only, runtime `GAME_COMMIT` — refuses to run without true
provenance); the three legacy sweep drivers now also resolve
`GAME_COMMIT` at runtime (git > `--candidate` flag > env > hardcoded
fallback with loud warning). See `MC9_BALANCE_EVIDENCE.md` §10–§11.

## Wave 3 — D-1 / D-2 / D-3a / D-3b (2026-12-07; full record in `MC9_BISECT_EVIDENCE.md` + `MC9_D3_EVIDENCE.md`)

**D-1 — paired re-measurement, old held-out seeds 13–24 at `240943f`**
(144 runs, bot v1.2, in-tree driver, exit 2 — band failed). JSON:
`verify/mc9-balance/sweep-validate-seeds13-24.json` (blob
`6015e472…`).

| Difficulty | Wins | Deaths | Stalled | All-attempt | Mean floors | Max floor | F10+ | F15+ |
|---|---|---|---|---|---|---|---|---|
| Delver | **0/48** | 47 | 1 | 0.00% | 8.96 | 14 | 21 | 0 |
| Wanderer | **0/48** | 48 | 0 | 0.00% | 6.29 | 12 | 6 | 0 |
| Nightmare | **0/48** | 48 | 0 | 0.00% | 4.38 | 7 | 0 | 0 |

The collapse is candidate-driven, NOT seed-driven: the same seeds
that measured Delver 22.92% (11/48, bot v1.1, base `1df2976`) give
0/48 at the integrated candidate.

**D-2 — bisection of the 53-commit range** (`4aca299..3a88148`,
seeds 13–24, bot v1.2, 144 runs per probe, 0 exceptions / 0 invalid
runs at every commit):

| # | Commit | What it is | Delver wins /48 | Delver meanF | Delver F10+ | Delver F15+ | F10+→F15+ | Wanderer /48 |
|---|---|---|---|---|---|---|---|---|
| 1 | `1df2976` | F3verify revalidation point (Sovereign HP 180) | **12 (25.0%)** | 13.92 | 25 | 20 | 80% | 5 (10.4%) |
| 2 | `57182d4` | Merge Step 2 persistence | **13 (27.1%)** | 14.06 | 25 | 21 | 84% | 5 (10.4%) |
| 3 | `409da73` | MC-069 `resolveKill` | **10 (20.8%)** | 13.29 | 24 | 17 | 71% | 0 |
| 4 | **`ffa6809`** | **MC-074 relic-retirement bonus removal** | **0 (0%)** | 9.35 | 24 | **0** | **0%** | 0 |
| 5 | `de08f06` | MC-077 merchant tiles reserved | 0 (0%) | 9.50 | 26 | 1 | 4% | 0 |
| 6 | `1820286` | Merge Group B | 0 (0%) | 9.06 | 21 | 0 | 0% | 0 |
| 7 | `240943f` | Wave 2 integrated (D-1) | 0 (0%) | 8.96 | 21 | 0 | 0% | 0 |

**Collapsing commit: `ffa6809` (MC-074).** F10+ reach is intact across
the boundary (24/48 → 24/48); conditional survival F10+→F15+ collapses
71% → 0%. Excluded by the bisection: MC-069 (passes alone), MC-077 and
MC-078 (come after the collapse point), MC-091, MC-094–101 (after the
collapse point). Mechanism: before MC-074, retiring the oldest relic
removed it from the carried list only — its applied bonus stayed
forever, and the grant pools exclude only currently-carried relics, so
a retired relic could be re-granted and stack without bound. After
MC-074, retirement reverses exactly the recorded effect. The retune's
23.81% was measured WITH the stacking bug. Paired-cell proof
(`409da73` vs `ffa6809`, same 144 cells): 113/144 identical; the 31
diverged cells all first diverge at F6–F12, concentrated F8 (10) and
F10 (10) — the floors where the relic count first hits the 8-cap and
retirements begin. Deep-run (F10+) mean end HP: 22.7 at `409da73` vs
**0.0** at `ffa6809`.

**D-3a — mechanism confirmation (overlay, `/tmp` copy only, never
committed).** Restoring ONLY pre-MC-074 retirement persistence
(`_removeRelicEffect` NOT called on retirement; duplicate refusal and
receipts KEPT) at the `240943f` candidate, same 144 runs:

| Difficulty | Wins | Deaths | Stalled | All-attempt | Mean floors | Max floor | F10+ | F15+ | F10+→F15+ |
|---|---|---|---|---|---|---|---|---|---|
| Delver | **9/48 (18.75%)** | 38 | 1 | in band | 12.52 | 25 | 23 | 14 | **61%** |
| Wanderer | **2/48 (4.17%)** | 46 | 0 | in band | 7.27 | 25 | 7 | 4 | 57% |
| Nightmare | 0/48 (0%) | 48 | 0 | in band | 4.52 | 14 | 1 | 0 | 0% |

Driver band verdict flips FAIL → **PASS**. Paired-cell proof vs the
clean baseline: 116/144 identical, 28 diverged, **no cell diverges
before F7**; **all 11 outcome flips are dead→won** (9 Delver + 2
Wanderer). Deep-run (F10+) mean end HP: 27.7 with the overlay vs 0.0
at the clean candidate. The residual 9-vs-10 gap to `409da73` is
explained by the deliberately kept duplicate-refusal (no re-grant
stacking), not by a second cause. **D-3a verdict: CONFIRMED — MC-074
is the sole cause of the collapse at this resolution.** JSON:
`verify/mc9-balance/sweep-validate-overlay-seeds13-24.json` (blob
`a8f962f7…`).

**D-3b — V12 ranged-attack port (harness-only, 7 lines,
`tests/harness/skilled-bot.cjs`, `stepSkilledV12` only; V11 FROZEN
untouched).** MC-078's explicit-attack bot fix was applied only to
`stepSkilledV10`; V12 never dispatched `'attack'`, so the sweep bot
could not shoot at range at all. The port fires — 42/144 cells
diverge, Ranger-dominated (24/36 strict, 35/36 any-metric) — but
wins stay **0/48 on every difficulty before and after: floor effect**.
Delver meanF 8.96 → 8.98, maxF 14 → 17, F15+ 0 → 2 (first F15+
reach at the clean candidate since the collapse, both runs still
die). The bot gap must be re-measured once the game is winnable
again (after W-RETUNE). JSONs:
`sweep-validate-v12before-seeds13-24.json` (blob `b2d1efb9…`),
`sweep-validate-v12ranged-seeds13-24.json` (blob `f2f4f9a6…`).

**COORDINATOR DECISION (Wave 3, recorded verbatim): KEEP the honest
MC-074 economy; retune the deep game (F10–14) to restore win rates
into band — reverting MC-074 would reintroduce unbounded relic
stacking, a bug, not a design.** Retune direction: the compensation
must buy back ~9 Delver wins per 48 and F10+→F15+ survival from 0%
to ~60%. Candidate levers (numbers only after measurement): deep-floor
enemy scaling, relic grant rates / merchant relic economy, potion
economy. The F6 concentration is unchanged by the overlay (27.3%),
so the early game is NOT the lever — the break is F10+. Bands NOT
lowered (owner decision). **W-RETUNE is the next authorized work
(queued, bases on this integrated tip). No retune was applied in
Wave 3.**

## Wave 4 — §4.1 recovery + power instrumentation + MC-087 exact budget (2026-12-07; full record in `MC9_RETUNE_RECOVERY.md` + `MC9_POWER_INSTRUMENT_EVIDENCE.md` + `MC9_MC102_EVIDENCE.md` + `MC9_LEDGER42_RECONCILIATION.md`)

**No retune was attempted in this wave — instrumentation + fixes only.
Balance remains PROMOTION-FAILED: Delver 0/400, Wanderer 0/400 on the
held-out seeds 101–200 (Wave 2 validation, `4d41ce1` game code).**

**§4.1 recovery — six failed retune candidates, reconciled.** The brief
said five; the checkpoint said five; all six are recovered, none dropped:
Mend 0/48, freeze 1/48, freeze+cap 0/48, freeze+cap+Mend 2/48, echo 0/48,
echo+boss-cut 0/48 — **864 runs, 3 Delver wins, 0 Wanderer wins in all
six** (paired seeds 13–24, bot v1.2). Melee ~85% of deaths in every
candidate; Delver dies with 7–8 potions unspent (10.7–13.8 for F10+
deaths) — potions never the constraint. D-3a overlay reference (PASSED):
Delver 9/48, Wanderer 2/48, F10+→F15+ 61%.

**Power instrumentation — the overlay replicates at `4d41ce1`.** Paired
seeds 13–24, bot v1.2, 144 runs per model, new harness
`tests/harness/mc9-power-telemetry.cjs` (host-side wrapping only, no
game-code edits; baseline sweep re-validated 144/144 cells vs the known
`4d41ce1` baseline JSON — harness proven non-invasive): baseline Delver
**0/48**, Wanderer **0/48**; D-3a overlay Delver **8/48 (16.67%, in
band)**, Wanderer **2/48 (4.17%, in band)** (D-3a at `240943f` measured
9/48 + 2/48 — one Delver cell of difference, inside noise at n=48).
**The missing capability is accumulated power, and its size is now
measured.** By F25 entry the overlay has retained over the baseline:
**+12.25 attack, +40.75 max HP, +0.25 crit, +0.22 dodge, +0.34
lifesteal, +10.13 thorns, +19.5 potionBonus, +1.58 goldMult** (Delver
means, n=8). At F15 entry: +5.69 atk, +15.38 max HP. That is the
product of ~20–29 relic grants, not of 8 relics — no 8-relic build can
hold it, which is why every bounded lever sized to an 8-relic economy
has failed. **A grant that triggers a retirement is worth ~nothing:**
+0.07 atk / +0.31 max HP / −0.52 potionBonus vs +0.52 / +1.07 / +0.90
without one; FIFO retires the oldest first (lifesteal first).
**Baseline attack FALLS F11→F12 (20.63→19.33)** while the overlay
rises — the retirement tax exceeds new grants plus weapon upgrades on
that floor.

**Two separate cliffs.** The overlay fully repairs F10+→F15+ (Delver
10.5%→61.9%, F15+→F20+ 0%→92.3%) but does NOT touch F6→F10 (27.4%
overall; Wanderer loses 19/48 runs on F6 alone — enemy HP pool 112→241,
nominal count 4→12, damage/turn ×1.8–2.0 against flat hero power).
Bosses are NOT the gate (F10 kill rate 23/26 baseline, 27/28 overlay;
0 deaths on F15/20/25). Deaths are NOT potion- or gold-starved (F11–14
deaths: 9.29 potions, 1,441 gold unspent). Weapons are NOT the
constraint (overlay winners finish on Ember Axe 14 / Bloodmoon 20).
F10-entry power does NOT separate winners from losers — the split
happens DURING F11–14 via the ongoing retirement tax. Nightmare is
untouched by the overlay (0 wins both models; an early-game problem).

**MC-087 exact budget — the §4.6 prerequisite is now satisfied.** The
population budget counts ACTUAL spawns: every floor 1.00× (100 seeds ×
25 floors, mean = min = max = nominal, 0% over / 0% under;
`validateFloor` failures 0/2500). No density calibration changed — same
nominal numbers, now honoured exactly. **Known consequence:** the
per-seed dungeon mapping changes (vault roll draws earlier), so
seed-anchored expectations shift; determinism is preserved. The F6
actual (15.46 vs nominal 12, 1.29×) is now 12 exactly — the §4.6
encounter-pressure work must use the new exact actuals, and the F6
death concentration must be re-measured against them (the overlay's
F6→F10 27.4% was measured pre-fix).

**Recommended next hypothesis (§4.4 relic replacement first).** Letting
the player choose the retired relic (or reject the incoming relic)
converts a ~zero-value grant into a ~full-value grant whenever a weak
relic can be sacrificed instead of a build-defining one — predicted
~half the F15 overlay gap, ~2–4 Delver wins per 48, one controlled
experiment (bot updated first: retire the lowest-value relic by a fixed
ranking; reject when the incoming relic's value is below the cheapest
carried relic's). §4.5 must be front-loaded (first tranche by F6–F10 —
the echo failed on timing, not size) and the F6–F10 pressure curve is
its own §4.6 lever. NOT recommended: bigger echo, stacking all levers,
band revision, boss cuts, MC-074 revert. D-3b bot-gap re-measurement is
now possible on the winnable overlay economy (owed, not run).

**MC-102–110 + MC-098 N4 + validateFloor all FIXED in this wave**
(`MC9_MC102_EVIDENCE.md`; new harness `mc9-mc102.cjs` 56/56, red run
24/56 on base). MC-114 RESOLVED: 13 of the 42 historical IDs
CONFIRMED-FIXED, 29 STILL-OPEN, 0 disproved
(`MC9_LEDGER42_RECONCILIATION.md`). Bands unchanged. Verdict remains
**NOT RELEASE-QUALIFIED**.

## Wave B (2026-12-07, integrated tip `ws-mc9-integrated-wave5`)

**§4.4 relic replacement — H1 REJECTED as stated, mechanic KEPT for
depth (coordinator decision).** Paired seeds 13–24, bot v1.2, 144 runs:
experimental Delver **0/48**, Wanderer 0/48, Nightmare 0/48 — 0
dead→won flips; the win criterion fails (predicted 2–4 Delver wins).
But the depth recovery is real and large: Delver F10+→F15+
conditional survival **8% → 34.6%**, F15+ reach **2 → 9 (×4.5)**,
mean kills 77.9 → 102.4, mean floors +0.84. The offer probe proves the
mechanism fires as designed (231 offers, 120 replaced, 111 rejected;
every replacement a positive-gap trade, mean +3.76 value; trajectories
validated 0/48 mismatches). No adjustment taken — the bot already
converts every positive-EV offer. Binding constraints are outside the
relic system: the untouched F6 cliff (28 deaths at F6 in both arms)
and the F16+ melee wall (all 9 deep Delver runs died at F16–19 to
melee with full 8-relic builds and potions in hand). **This is a
gameplay feature with measured depth improvement, NOT claimed as a
balance fix.** New harness `mc9-relic-choice.cjs` 91/91.

**MC-111 + MC-113 FIXED; MC-112 (§4.5) DESIGNED ONLY.** MC-111:
interruption-consistent suspend/resume (clear-before-write,
pending → consumed tombstone phases, resume-while-live-run refused,
primary-first commit order, `_restoreOld` never resurrects a
tombstoned save). MC-113: relic-retirement health semantics — no
invented HP reversal for receipt-less max-HP losses, max-HP ceiling
`baseMaxHp + bonusMaxHp` for loss-type fallbacks; receipt path
verified wound-preserving and unchanged. New harness
`mc9-mc111-113.cjs` 61/61. MC-112 §4.5 design: **Boss Milestone
Boons** (fixed grants after F5/F10/F15/F20 boss victories,
difficulty-scaled ×1.0/×1.25/×1.5, separate save ledger), sized so
milestones + §4.4 together land at ~84% atk / ~102% max HP / ~88%
potionBonus of the measured F15 gap — not implemented; staged
experiment M1 → M2 → Stage C. Milestones alone won't fix F6→F10.

**D-3b bot gap measured in wins: +1 Delver win, inside noise.**
Overlay economy, seeds 13–24, 144 runs/arm: WITH the V12 ranged port
Delver **10/48**, Wanderer 2/48; WITHOUT it Delver **9/48**,
Wanderer 2/48; Nightmare 0/48 both. The port's real systematic effect
is Wanderer progression, not wins (Wanderer meanF +1.50, kills +58%,
gold +91%; Wanderer Ranger kills 4.0×, damage 7.9× — yet still 0/12
wins). Largest bot-policy gap, diagnosis only: **the bot cannot
disengage while holding healing** (drink only at hpFrac ≤ 0.3; smoke
shadowed by the drink branch; retreat requires hpFrac ≤ 0.2 AND 0
potions AND 0 bandages). 42% of deaths hold ≥1 potion at the lethal
turn. Overlay replication, 3rd confirmation: Delver 10/48 +
Wanderer 2/48 at `94e394c`.

**F6–F10 pressure characterized (§4.6 prep, diagnostics only).**
F6→F10 conditional survival **39% overall** (Delver 57%, Wanderer
30%, Nightmare 6%); no single transition is the cliff. The MC-087
exact-budget fix already banked a third of the gap (Delver F6→F10
44.2%→54.3%, Wanderer 18.9%→28.6% paired vs `4d41ce1`). The F6
problem is a thin tail: median HP shortfall +1 HP; 43% of F6–F9
deaths already survivable on measured totals; a 10% damage cut saves
73% floor-locally. Wanderer-F6 has zero margin (turns-to-death 13.9
vs a 14.1-turn clear time; Delver has a 7-turn margin). Weapon lag:
tier-3 due at F6, mean weaponAtk stays 11.6–12.0 through F8.
Quantified §4.6 requirement: if §4.4/§4.5 recovers only half the
overlay deep-game rate, Wanderer F6→F10 must rise 0.30→≥0.37; at a
quarter it needs 0.75 — i.e. a ~10–20% cut to F6–F9 incoming
damage/turn (or equivalent effective HP). Recommended experiment
order: (1) close the weapon lag, (2) F6–F9 damage dose ~10%,
(3) Wanderer starting potion 1→2, (4) fountain relief cadence — one
arm at a time, paired seeds 1–24.

**Balance remains PROMOTION-FAILED (0/400 Delver, 0/400 Wanderer).**
Next hypotheses: the F6 cliff and F16+ melee scaling. Bands
unchanged. Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave C (2026-12-07, integrated tip `ws-mc9-integrated-wave6`)

Two measured components banked, one bot-policy improvement kept,
one wall characterized. Full records: `MC9_WEAPON_LAG_EVIDENCE.md`,
`MC9_MILESTONE_M1_EVIDENCE.md`, `MC9_DISENGAGE_EVIDENCE.md`,
`MC9_F16WALL_EVIDENCE.md`, `MC9_HARNESS_FIX_EVIDENCE.md`.

**§4.6 experiment #1 — weapon lag: HYPOTHESIS NOT ACCEPTED as stated;
arm KEPT as a component.** Paired seeds 13–24, bot v1.2, 144 runs/arm
vs the reused 2433037 baseline. Corridor placement of the due tier-3
weapon on F6–F8 closes the lag from F8 on: F8 entry weaponAtk
11.49→15.50 (Delver) / 12.19→15.24 (Wanderer); F6→F10 survival
Delver 0.565→0.674, Wanderer 0.400→0.514, overall 0.408→0.541; mean
floors +1.12 / +0.98; Nightmare reaches F10 for the first time (4/17).
But the F7 mechanism endpoint fails in both arms (tier-3 share 0.769 /
0.759 vs ≥0.85) and F6 deaths stay 7/6 vs ≤5. **Tier-4 clamp overshoot
disclosed, decision pending:** ~50–61% of runs hold a tier-4 weapon by
F9/F10 entry via the pre-existing monotonic clamp — gains partly
tier-4-driven. Wins stay 0/48 on every difficulty, as predicted. New
harness `mc9-weapon-lag.cjs` 833/0.

**§4.5 M1 — Boss Milestone Boons: NOT ACCEPTED as a balance fix;
mechanism VALIDATED, KEPT for M2.** Delver 0/48 wins, but mean floors
10.67→13.02 (+2.35), F10+→F15+ 34.6%→62.1%, F15+→F20+ 0%→44.4%.
The binding constraint visibly displaces to the F16+/F21+ melee wall.
Next: M2 combined arm (milestones + §4.4). New harness
`mc9-milestone.cjs` 125/125.

**Disengage bot policy: KEPT as bot hygiene, NOT a balance claim.**
Wins 0/144 both arms; mean floors 7.64→7.75 (+0.11); deaths-with-
potions 41.7%→25.0%. The bot no longer dies holding healing, but the
saved potions buy one more phase, not one more floor. **Secondary
finding: the D-3a overlay is a no-op at `a9341eb`** — §4.4 rerouted
all at-cap grants through `offerRelic`, so the auto-retirement block
the overlay patches is dead code. A future winnable-economy test needs
a NEW overlay patching `resolveRelicOffer`'s replace path. New harness
`mc9-disengage-tests.cjs` 21/21.

**F16–F19 melee wall: CHARACTERIZED.** 9 Delver runs reach F15+; all 9
die on F16–19 to melee enemy; zero reach F20. They die with mean 11.8
potions, 2,408 gold, weapon atk 18.9, full 8-relic builds — not a
potion, gold, weapon, relic-choice, or boss problem. Two death modes:
7 killed by a multi-adjacent burst above the bot's 30%-HP drink
trigger; 2 genuinely exhausted. The overlay's F16 advantage is the
multipliers (expDmg/action +23–28%), not attack, max HP, or weapon.
The HP deficit is built before F16 (F11–14; no free healing across
F13–F16).

**Harness anchors fixed (Wave 5 debt):** B6 (+B7) → 20/20;
C15/C16 → 198/199; E5/E9/F1 → 41 pass / 7 fail + same F3 crash;
D5 → 104/109. Remaining failures (ws6 C1; ws2 A4/A5/E1–E4/F2/F3-crash;
ws5 A10/C2/C8/D6/K1) are pre-existing and verified identical on
pristine `94e394c`.

**Balance remains PROMOTION-FAILED (0/400 Delver, 0/400 Wanderer).**
Next: M2 combined arm, then §4.6 experiment #2 (F6–F9 damage dose
~10%) after the tier-4 clamp decision. Bands unchanged. Verdict remains
**NOT RELEASE-QUALIFIED**.

## Wave 7 — frozen baseline, tier-ceiling correction, F16 telemetry re-derived (2026-12-07, branch `ws-mc9-integrated-wave7`, base `411eaf5`)

**Frozen `411eaf5` baseline (Baseline D, paired seeds 13–24, bot v1.2, 144 runs): 2/144 wins, both Delver** (Delver 2/48 = 4.17%, still below the 10–25% band); 142 deaths, 0 stalled; mean floors 9.88. This is the frozen baseline the MC-121 correction is measured against.

**MC-121 tier-ceiling correction (NOT a balance fix):** the pre-fix monotonic clamp manufactured out-of-tier weapons — 59/60 runs overshoot by F10, tier-4 share at F9/F10 entry 0.468/0.491, merchant base-stock overshoot 20/20 on F3/F8/F13/F18. Post-fix sweep (same seeds/bot): **0/144 wins, 0.000 overshoot at every floor**, tier-4 share at F9/F10 entry 0. The 2 baseline wins were tier-4-driven, not earned progression — removing them is the correction working, not a balance regression. The tier-4 clamp overshoot disclosed in Wave 6 is now CLOSED by construction (the ceiling contract, not a value tune).

**F16 telemetry re-derived on `411eaf5` (disengage bot, 144 runs):** 24 deep Delver runs reach F15+ (vs 9 on `a9341eb`); 10 reach F20+. A **second wall appears at F22–24** (8/22 deep-Delver deaths, same burst shape, bigger numbers). Death modes **burst 18 / attrition 4**; the hero now dies RICHER (potions left at death mean 24.2 vs 11.8, gold 3,086, weapon atk 22.9) because the bot drinks earlier and the bursts are bigger. Crit 0.048 / dodge 0.013 UNCHANGED from prior (overlay 0.31–0.34 / 0.17–0.21) — **the crit/dodge multiplier gap is now the binding power gap**; the entry-HP gap is half-closed (F16 entry 59.2/70.3 HP, 85.6%). Fountain drought CONFIRMED: **0 fountains on F13/14/15/16 for all 24 deep runs**. The re-derived numbers CORRECT the F16WALL figures — do not quote those for this baseline.

**LADDER-STALL follow-up (round-2 item, NOT fixed here):** the merchant's `weaponIdx + 1` offer and the due-pick `> weaponIdx` clamp assume utility is monotonic in index; the two MC-122 inversions break that assumption and stall a bot (or utility-following player) holding Hexed Halberd on F16–20 until F21. A fix touches the MC-105 pin, weapon-lag W5 and `validateFloor` — needs its own task + harness updates.

**Balance remains PROMOTION-FAILED (0/400 Delver, 0/400 Wanderer — and 0/144 on the frozen 411eaf5 baseline, 2/144 pre-correction).** Next: M2 combined arm, then the LADDER-STALL follow-up + §4.6 experiment #2 (F6–F9 damage dose ~10%). Bands unchanged. Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 8 — F6 dose + weapon ladder + M2 measured (2026-12-08, branch `ws-mc9-integrated-wave8`, tip `14e5875`)

Full records: `MC9_WAVE8_INTEGRATED_EVIDENCE.md`, `MC9_M2_EVIDENCE.md`,
`MC9_F6DOSE_CONFIRM_EVIDENCE.md`.

**M2 combined arm — FAILS as a balance fix (measured on `abb40c0`,
paired seeds 13–24, bot v1.2, 144 runs).** Delver **0/48**, Wanderer 0/48,
Nightmare 0/48; Delver mean floors 12.94 — BELOW M1 alone (13.02). The
combined effect is **SUB-ADDITIVE**: stacking milestones + §4.4 + weapon
accessibility + tier limits produces less than the sum — the MC-121 clamp
takes back more deep-game power than weapon accessibility added, because
M1's deep gains were partly tier-4-driven. φ = 0.00 (F10+→F25 0/29
Delver, 0/18 Wanderer): no F6 lever can rescue wins when the deep-game
conversion is zero. The binding constraint is unambiguously the deep game
(F16–19 wall + F21–24 second wall), not F6. Held-out seeds NOT run (gate
not met). No retune attempted.

**§4.6 experiment #2 — F6–F9 damage dose 10%: KEPT (confirmed).** One
parameter `MC9_F6DOSE_CUT_PERCENT = 10`, one call site in
`enemyDamagePlayer`, integer-residue aggregate (resets on floor change,
never reduces a hit below 1, no RNG). Paired seeds 13–24: Delver F6→F10
0.630 → **0.783**, Wanderer 0.500 → 0.639 (dose-only) / 0.611
(dose+ladder); F6–F9 deaths 42 → 31 / 32. Dose effect preserved exactly
on the integrated tip.

**Utility-aware weapon ladder: FIXED (LADDER-STALL closed).**
`weaponNextUpgradeIdx()` + `weaponCeilingMaxIdx()`; the merchant stocks
the next-utility-rung weapon instead of `weaponIdx + 1`. The ladder's
incremental sweep effect is within noise (mean floors +0.11 / 0.00 /
−0.03 vs dose-only) — it is a correctness/progression fix, not a balance
lever. INT-07-01 CLOSED as a consequence: `mc9-mc122-125.cjs` 122/130 →
**136/136** (restaged W2/W3 setups + the MC-125 live scroll fix's A11).

**Wave 8 baseline sweep (dose + ladder + scroll fix, seeds 13–24, 144
runs):** Delver **1/48 = 2.08%**, Wanderer 0/48, Nightmare 0/48; mean
floors 14.44 / 9.85 / 5.63; F6→F10 Delver 0.783 / Wanderer 0.611 /
Nightmare 0.467; tier-4 share at F9/F10 entry **0.000** on all
difficulties (MC-121 ceiling holds). Bands still FAIL — a baseline
measurement, not a regression.

**Suite:** 14/27/4/0 — IDENTICAL to the Wave 6 and Wave 7 baselines, zero
exit-code moves. **Balance remains PROMOTION-FAILED.** Verdict remains
**NOT RELEASE-QUALIFIED**.

## Wave 9 — Arm A + Arm B + F21 mechanism + fresh seeds 25–36 (2026-12-08, branch `ws-mc9-integrated-wave9`, tip `b5c00ec`)

Full records: `MC9_WAVE9_INTEGRATED_EVIDENCE.md`,
`MC9_BALANCE_ANALYSIS_WAVE9.md`.

**§7.3 Arm A — F16–19 damage dose 28%: KEPT as a component.**
`MC9_ARMA_CUT_PERCENT = 28`, same integer-residue form as the F6 dose.
F16 damage/turn 6.05 → ~4.36 (design R2 target −26–29%). Enemy identity
preserved exactly. Harness `mc9-arma.cjs` 24/24.

**§7.3 Arm B — max-2 adjacent melee strikers, F16+: KEPT as a
component.** Boss/ranged/aura exempt; budget resets each phase; no RNG.
`mc9-armb.cjs` re-baselined in Wave 9 for the F21 dose numbers (12/13 →
**25/25**; every failing expectation re-derived by hand against the dose
model, cap-selection assertions intact).

**§7.5 F21 mechanism — F21–24 damage dose 28%: KEPT as a component.**
`MC9_F21MECH_CUT_PERCENT = 28`. Paired seeds 13–24, bot v1.2, 144 runs:
Delver **11/48 = 22.92% (in band)**, Wanderer 1/48 = 2.08% (below band),
Nightmare 0/48; F20+→F25 Delver 0.611, Wanderer 0.143; F25 deaths 0.
Reproduction on the Wave 9 tip: **144/144 cells identical** to the F21
arm JSON. Harness `mc9-f21mech.cjs` 25/25.

**Fresh seeds 25–36 (first off-tuning-set measurement, 144 runs): the
candidate does NOT reproduce its tuning-set band position off the tuning
set.** Delver **21/48 = 43.75% (ABOVE the 25% band top; Wilson [30.7%,
57.7%] entirely above it)**, Wanderer 3/48 = 6.25% (IN band — first
Wanderer in-band result on any candidate), Nightmare 1/48 = 2.08% (in
band; first Nightmare win on this line). The gap is deep-game conversion,
not early game (Delver F6→F10 0.787 fresh vs 0.783 tuning; F16+→F20+
0.964 vs 0.783; F20+→F25 0.778 vs 0.611). The 21-vs-11 win gap is too
large to be noise at n=48 (p ≈ 0.001 if the true rate were the tuning
22.9%). No parameter change was made from the fresh measurement.

**Band verdict per seed set (Delver / Wanderer / Nightmare):** tuning
13–24: IN (22.92%) / BELOW (2.08%) / IN (0.00%) — overall FAIL.
Fresh 25–36: ABOVE (43.75%) / IN (6.25%) / IN (2.08%) — overall FAIL.
The candidate is not band-passing on either seed set, in opposite
directions per difficulty. A single global dose change cannot fix both
directions at once.

**Suite:** 12/29/4/0 (vs Wave 8 baseline 14/27/4/0). Two moves, both
dispositioned: `mc-phase8-ws4` 0 → 1 in the suite run only (individual
re-run 22/0 — transient); `mc-phase8-ws5` 0 → 1 — GENUINE, INT-09-01:
the Sovereign DPS model is stale under the Arm B cap (3rd mite crowded
out from turn 23; probe 28 = 10 + 2×9) — harness-update debt, NOT a game
regression, NOT fixed in Wave 9. **Balance remains PROMOTION-FAILED.**
Verdict remains **NOT RELEASE-QUALIFIED**.

## Wave 10 — Alt1 integrated + fresh seeds 61–84 + pooled n=288 (2026-12-08, branch `ws-mc9-integrated-wave10`, tip `d279b8f`)

Full records: `MC9_WAVE10_INTEGRATED_EVIDENCE.md`,
`MC9_ALT1_EVIDENCE.md`, `MC9_VALIDATE_37_60_EVIDENCE.md`.

**§7 Alternate 1 — difficulty-scoped Arm B cap: PARTIAL, 2 of 3
acceptance criteria met; NOT accepted as a complete fix; KEPT as a
component (coordinator §13 decision).** Delver only: max-3 adjacent
ordinary melee strikers per enemy phase on F16–24 (from max-2).
Wanderer/Nightmare stay max-2; F25 stays max-2 on all difficulties.
Pooled n=192: Delver wins 61/192 = 31.77% → **39/192 = 20.31%**
(Wilson [15.2%, 26.6%] — point estimate in band, CI straddles the 25%
top); Wanderer byte-identical 8/192 = 4.17% (**0/288 paired
divergences** — Delver-only scoping proven, not assumed); F25 deaths
2 → 1. Criterion (i) FAILS: pooled Delver F16→F20 only 0.902 → 0.794
(bar ≤0.70) — the cap moves wins mostly through F20→F25 (0.663 →
0.481), not the F16→F20 conversion it was sized to move. The falsifier
does NOT fire (tuning F16→F20 0.652 < 0.75, tuning wins 6/48 < 9/48) —
the cap IS a binding constraint, just not a sufficient one pooled. Per
the strategy-change rule: no second mechanism, no escalation to max-4.
Harness `mc9-alt1.cjs` 25/25 (red run 11/14 on `b5c00ec`).

**Seeds 13–24 reproduction on the integrated tip: EXACT — 144/144
per-run records identical** to the Alt1 arm JSON (excluding only the
`gameCommit` stamp).

**Fresh seeds 61–84 (first use of the reserved range, 288 runs): the
batch alone PASSES bands (driver exit 0).** Delver **22/96 = 22.92%**
(Wilson [15.6%, 32.3%]), Wanderer 4/96 = 4.17%, Nightmare 0/96.
Measurement only; no parameter was changed based on it. One Delver F25
death (acolyte, seed 65, melee, turn 1259) — first Delver F25 death on
the Alt1 candidate, on seeds with no baseline arm (fresh-seed
observation, not a paired increase).

**POOLED — all four seed sets (13–24 + 25–36 + 37–60 + 61–84;
n=288/difficulty, 864 runs) — the CURRENT balance figures:**

| Difficulty | Wins | Wilson 95% | Band | Verdict |
|---|---|---|---|---|
| Delver | **61/288 = 21.18%** | [16.9%, 26.3%] | 10–25% | **Point estimate in band; CI STILL STRADDLES the 25% top → "in band" is NOT confirmed** |
| Wanderer | **12/288 = 4.17%** | [2.4%, 7.1%] | 3–10% | Point estimate in band (CI lower bound dips below 3% — pre-existing condition; the coordinator's substance guard is the point estimate ≥3%, met) |
| Nightmare | **1/288 = 0.35%** | [0.1%, 1.9%] | 0–5% | **In band CONFIRMED** (CI entirely inside the band) |

Pooled funnels (Delver): F6→F10 225/271 = 0.830; F10+→F15+ 152/225 =
0.676; F16→F20 121/150 = 0.807; F20→F25 (wins) 61/121 = 0.504. Pooled
F25 deaths: D 1 / W 1 / N 0 (total 2 — the same total as the Alt1
baseline pooled). 0 stalled/ERROR runs, 0 invalid transitions, in all
864 pooled runs. Tier-4 share at F9/F10 entry 0.000 in all three
difficulties.

**The 0/400 Delver/Wanderer figure from Wave 2 is SUPERSEDED as the
current measurement** — it was measured on the `4d41ce1` game code,
before the F6 dose, Arm A/B, F21 dose and Alt1 cap. The current
measurement on the integrated candidate `d279b8f` is 61/288 Delver
pooled. **Promotion still FAILED in the strict sense:** the Delver band
is not statistically confirmed (CI straddles the top) and the
two-clean-cycles requirement is unmet. No further tuning was done in
Wave 10, and none is implied by this measurement.

**INT-09-01 CLOSED:** the ws5 re-baseline `b49dec5` (merged `--no-ff` as
`1676597`) re-derived the Sovereign DPS model with the cap;
`mc-phase8-ws5` re-run on the merged tip: **98/98, exit 0**.

**Suite:** 14 exit 0 / 27 exit 1 / 3 exit 124 / 1 exit 2 (45 harnesses).
Moves vs the Wave 9 + ws5-rebase baseline (13/28/4/0), all explained
and benign: `mc-phase8-ws5` 1 → 0 (INT-09-01 closed);
`mc-phase8-ws6-cap1200` 124 → 2 (completed: 504 runs, 0 exceptions,
BANDS FAIL — the honest outcome, same as Wave 3); `mc-phase8-ws4`
1 → 0 (transient gone). **All 15 key harnesses at exact counts, all
exit 0** (alt1 25/25, armb 25/25, arma 24/24, f6dose 22/22, f21mech
25/25, ws5 98/98, ladder 765/765, mc122-125 136/136, mc121 4671/4671,
mc117-120 139/139, mc126-127 54/54, milestone 125/125, relic-choice
93/93, mc102 56/56, mc111-113 61/61; ws2 10,000/10,000 ALL PASS).
No new failure.

## Current combat tuning (Wave 10 candidate `d279b8f` — verified from the tree)

Six parameters, all in `src/combat/combat.js`, all present and intact
in the merged file (grep-verified in the Wave 10 integration):

- `MC9_F6DOSE_CUT_PERCENT = 10` — F6–F9 incoming-damage dose (Wave 8)
- `MC9_ARMA_CUT_PERCENT = 28` — F16–19 incoming-damage dose (Arm A, Wave 9)
- `MC9_F21MECH_CUT_PERCENT = 28` — F21–24 incoming-damage dose (F21, Wave 9)
- `MC9_ARMB_MAX_ADJ_STRIKES = 2` — max adjacent ordinary melee strikers per enemy phase, F16+ (Arm B, Wave 9)
- `MC9_ALT1_MAX_ADJ_STRIKES_DELVER = 3` — Delver cap on F16–24 (Alt1, Wave 10)
- `MC9_ALT1_FLOOR_MAX = 24` — Alt1 scope ends at F24; F25 stays max-2 on all difficulties

All three doses use the same integer-residue aggregate form (deterministic,
no RNG, resets on floor change, never reduces a hit below 1). Bosses are
exempt from the striker cap; ranged/aura damage is exempt from the cap
but passes through the dose funnel. `src/progression/relics.js` is
unchanged across Waves 8–10 (zero diff vs the Wave 9 tip).

**Known open defects in this tuning (Wave 10 mission §7, MC-129–135,
verified in source at `d279b8f` — see AUDIT-LEDGER.md):** the three dose
residues are module-level globals, NOT serialized (MC-129) and NOT reset
by `resetRun` (MC-130); preconstructed log labels state pre-dose damage
on dose floors while the float/stats show the scaled damage (MC-131);
the crowding inference `dmg === e.atk || dmg === e.atk + 2` is still
numerical, not an explicit attack-kind contract (MC-132); the
phase-start snapshot can include non-attacking enemies (healing
acolyte, tunneling molefiend) that consume strike slots (MC-133); the
phase flag is cleared only on normal completion, not on early
return/exception/new-run (MC-134); the double-failure boss-floor
recovery leaves a boss-less floor with no way down (MC-135, documented
limitation). None of these was fixed in Waves 8–10; all are open P1/P2.
