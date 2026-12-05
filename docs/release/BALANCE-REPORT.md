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
**Bosses (WS-5):** G09 telegraph effect re-measured per boss:
Bone King −20.8/−21.4/−22.2%, Drowned Duchess −16.7/−17.4/−17.9%,
Ember Matriarch −21.1/−21.7/−22.4%, Spore Mother −15.3/−15.5/−15.7%,
Crypt Sovereign −17.9/−18.3/−18.7% (Delver/Wanderer/Nightmare).
Boss encounters (starting gear, 300 attempts): 41 slain, 258 dead —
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

**Do NOT compare** the Phase 8 skilled-bot numbers (0/288, cap 600)
against the historical 21/30 / 2/25 / 0/12 as if they were the same
game or the same measurement: different floor count, weapon table,
classes, difficulties, relics, boss structure — and a different bot
policy and turn cap. Per D-8.1 the three historical statistics stay
separate, forever.
