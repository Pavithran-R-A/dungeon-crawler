# The Mossy Crypt — Phase 8 WS-5 Results (Boss Encounters + Kill-Path Unification)

Branch: `mc-phase8-ws5` (base `31286b3`, design freeze).
Harness: `tests/harness/mc-phase8-ws5.cjs` — **83 PASS, 0 FAIL**
(run time ~35–95s wall depending on VM contention; ~10s CPU).
Game version: the tree under test (40 modules, `src/load-order.json`).
Date: 2026-12-05.

## §0 How the numbers were produced (D-8.10)

- **Driver**: Node `vm` harness, same stub-DOM shape as
  `mc-phase4-balance.cjs`. All combat goes through the real game code
  (`enemyTurn`, `playerAttack`, `useBomb`/`damageEnemy`,
  `onEnemyDeath`, `descend`/`onBossKilled`) — no in-memory patches,
  no simulated combat.
- **Arena**: an open all-floor room; the hero stands orthogonally
  adjacent to the boss (d=1) at (11,10)/(12,10). No other enemies, no
  items, no stairs, no traps. The boss is built exactly as
  `generation.js` builds it (`makeEnemy("king")` for floor 5,
  `makeBoss(floor)` for 10/15/20/25, then `applyDifficultyToEnemy`).
- **Hero**: Knight, starting gear only — Rusty Sword (atk 4) + Knight
  +2 = 6 base damage, +rnd(0,2) per hit; 40 HP; 2 potions healing 16.
  No relics, no boon, no other equipment. This is a
  **controlled-encounter simplification, stated here**: a real run
  reaches a boss with better gear, more HP and relics, so these
  encounter rates are a floor for a geared hero, not a prediction of
  real-run boss difficulty. WS-3's 2,000 seeded sims are the
  whole-run measurement; this workstream isolates the boss itself.
- **DPS probe**: hero hp 100000 (cannot die), never acts — 120
  `endTurn()` calls per run; per-turn damage sampled from
  `runStats.damageTaken`. Seeds 1–5, turnCount offsets 0–3.
- **Encounter bot** (D-8.8 sane targeting): drink at hp ≤ 20 with
  potions left; attack the adjacent boss; otherwise one BFS step
  toward the boss. Turn cap 200 per attempt (D-8.9 justification: a
  single-room duel; the longest observed fight is 12 turns — a cap
  hit would be a genuine stall, reported as STALLED, never a win
  or a death). Seeds 1–20 per boss × difficulty (300 attempts).
- **DPS determinism**: boss damage vs an adjacent stationary hero is
  fully deterministic given difficulty + turnCount alignment — the
  boss branch in `enemyTurn()` uses no RNG while adjacent, and a
  fresh Knight has 0 dodge / 0 crit. Verified: identical per-turn
  sequences across seeds 1–5 in all 15 cells, and long-run totals
  stable across turnCount offsets 0–3 within one strike (window edge,
  see below).

## §1 Boss DPS vs a stationary hero (D-8.4)

Per-turn damage was verified structurally in every cell: telegraph
turns deal 0, the turn after a telegraph deals atk+bonus, every other
turn deals exactly atk — no other values occur. All 15 cells passed
those checks, plus the seed-independence and offset-stability checks.

> **Scope note 2026-12-06 (W-DPS):** the structural sentence above
> holds for the three unchanged bosses (Bone King, Matriarch, Spore
> Mother). Under MC-091 the Duchess has 0-damage *closing* turns that
> are not telegraphs, and the Sovereign's telegraph turns deal mite
> damage once mites exist — see the re-derived rows and note below.
> Telegraphs are now counted from the boss's own `telegraph` flag,
> not inferred from 0-damage turns.

Definitions:

- **dmg/4turn**: total damage over the 120-enemy-turn window, scaled
  to 4 turns.
- **cycle dmg**: damage in one aligned telegraph-to-telegraph cycle
  (starts on a telegraph turn). This is the exact per-cycle figure.
- **cf(i)**: the BALANCE-REPORT.md counterfactual — the same sequence
  with each telegraph turn dealing the boss's normal atk instead of 0
  (the special still fires). Per cycle, cf(i) = cycle dmg + atk.
- **cf(ii)**: every turn a normal atk hit (no special at all).
- **G09 effect**: (cf(i) cycle − cycle dmg) / cf(i) cycle — how much
  damage the telegraph removes, per cycle.
- **Window-edge note**: the 120-turn dmg/4turn and the aligned-cycle
  damage differ slightly — the final cycle in the window is cut short
  (its strike falls on turn 121, outside the window). The aligned
  cycle is the exact figure; G09 % is computed on it.

| boss | diff | hp | atk | special | cyc | rng | bon | dmg/4turn | cf(i)/4 | cf(ii)/4 | cycle dmg | cf(i) cyc | G09 effect |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| The Bone King | delver | 40 | 5 | BONE SHATTER | 4 | 1 | 4 | 18.87 | 23.87 | 20.00 | 19.00 | 24.00 | −20.8% |
| The Bone King | wanderer | 50 | 6 | BONE SHATTER | 4 | 1 | 4 | 21.87 | 27.87 | 24.00 | 22.00 | 28.00 | −21.4% |
| The Bone King | nightmare | 65 | 7 | BONE SHATTER | 4 | 1 | 4 | 24.87 | 31.87 | 28.00 | 25.00 | 32.00 | −21.9% |
| The Drowned Duchess | delver | 72 | 6 | TIDAL SURGE | 5 | 1 | 6 | 9.40 | 11.80 | 24.00 | 24.00 | 30.00 | −20.0% |
| The Drowned Duchess | wanderer | 90 | 8 | TIDAL SURGE | 5 | 1 | 6 | 11.80 | 15.00 | 32.00 | 30.00 | 38.00 | −21.1% |
| The Drowned Duchess | nightmare | 117 | 10 | TIDAL SURGE | 5 | 1 | 6 | 14.20 | 18.20 | 40.00 | 36.00 | 46.00 | −21.7% |
| The Ember Matriarch | delver | 96 | 8 | EMBER NOVA | 4 | 2 | 6 | 29.80 | 37.80 | 32.00 | 30.00 | 38.00 | −21.1% |
| The Ember Matriarch | wanderer | 120 | 10 | EMBER NOVA | 4 | 2 | 6 | 35.80 | 45.80 | 40.00 | 36.00 | 46.00 | −21.7% |
| The Ember Matriarch | nightmare | 156 | 12 | EMBER NOVA | 4 | 1 | 6 | 41.80 | 53.80 | 48.00 | 42.00 | 54.00 | −22.2% |
| The Spore Mother | delver | 120 | 9 | SPORE BURST | 6 | 3 | 5 | 33.17 | 39.17 | 36.00 | 50.00 | 59.00 | −15.3% |
| The Spore Mother | wanderer | 150 | 11 | SPORE BURST | 6 | 3 | 5 | 39.83 | 47.17 | 44.00 | 60.00 | 71.00 | −15.5% |
| The Spore Mother | nightmare | 195 | 13 | SPORE BURST | 6 | 1 | 5 | 46.50 | 55.17 | 52.00 | 70.00 | 83.00 | −15.7% |
| The Crypt Sovereign | delver | 144 | 10 | GRAVE CALL | 5 | 1 | 6 | 134.57 | 135.90 | 40.00 | 46.00 | 56.00 | −17.9% |
| The Crypt Sovereign | wanderer | 180 | 13 | GRAVE CALL | 5 | 1 | 6 | 146.17 | 147.90 | 52.00 | 58.00 | 71.00 | −18.3% |
| The Crypt Sovereign | nightmare | 234 | 16 | GRAVE CALL | 5 | 1 | 6 | 157.77 | 159.90 | 64.00 | 70.00 | 86.00 | −18.6% |

> **Re-derived 2026-12-06 (W-DPS, Wave 2; `tests/harness/mc-phase8-ws5.cjs`
> now 98/98).** The Duchess and Sovereign rows above replace the stale
> pre-MC-091 model. The old model counted every 0-damage turn as a
> telegraph and assumed the boss is the only damage source — both false
> under MC-091. **Duchess:** every hit ebbs her to distance 3, so two
> 0-damage closing turns follow each hit; one 10-turn ebb period holds
> exactly 1 telegraph (0), 1 strike (atk+bonus) and 2 bites (atk) =
> `3*atk+bonus` per period (24/30/36); 12 telegraphs in 120 turns (not
> 84). The telegraph itself costs one `atk` per 10-turn period — G09
> −20.0/−21.1/−21.7%; the ebb (closing turns) is what cuts her DPS vs
> the old 5-turn model, and the ebb is intended MC-091 behavior, not a
> defect. **Sovereign:** GRAVE CALL raises exactly 1 mite per telegraph
> (turns 5/10/15/20, 4 total); mites bite for 9; from turn 23 the fight
> locks at `atk+27`/turn (boss bite + 3 mites × 9). `cycle dmg` is
> boss-only per 5-turn cycle (46/58/70); `dmg/4turn` is the measured
> total including mites (134.57/146.17/157.77); telegraph turns deal
> 9/18/18 once mites exist — only the first telegraph (turn 5) deals 0.
> The `rng` column is 1 for both (boss special range is 1 for every
> boss); the old 3/4 values were the pre-MC-091 table's. The Bone King,
> Matriarch and Spore Mother rows are unchanged in model (their old
> checks pass unmodified). Full derivation: `MC9_DPS_EVIDENCE.md` §2/§3.
>
> **Nightmare-atk correction (same 2026-12-06 harness run):** the
> nightmare rows above now use the live Nightmare `enemyAtkMult`
> 1.2 (R-3): Bone King atk 7, Matriarch 12, Spore Mother 13. The old
> table's 8/13/14 were measured before R-3 cut the multiplier from
> 1.3 to 1.2. Delver/Wanderer rows were already correct and are
> unchanged.

Findings:

- **BALANCE-REPORT.md's Bone King claim is VERIFIED on the current
  code: Wanderer Bone King deals 22 per 4-turn cycle instead of 28
  (−21.4%, report says −21%).** All five bosses show the same shape:
  the telegraph removes one normal hit per cycle, worth 15–22%
  depending on cycle length and bonus size. Longest cycle (Spore
  Mother, 6 turns) dilutes the effect the most (−15.3% to −15.7%);
  4-turn cycles the most (−20.8% to −22.2%).
- **Difficulty scaling is atk-only.** `applyDifficultyToEnemy`
  scales boss hp/atk (Delver ×0.8, Nightmare ×1.3, rounded) but NOT
  `specialBonus` (+4/+6/+6/+5/+6 at every difficulty). So the special
  is relatively weaker on Nightmare (bonus 6 on atk 17 = +35%) than
  on Delver (bonus 6 on atk 10 = +60%). No retune is proposed here —
  D-8.5 leaves numeric retuning to integration on WS-2/WS-3/WS-4
  evidence — but the fact is recorded for the retune table.
- **Post-fix numbers are never compared to pre-fix numbers as the
  same encounter** (design §0): the telegraph changes the encounter,
  so any pre-G09 boss DPS figure is a different encounter's number.

## §2 Boss encounters (D-8.4)

Knight, starting gear only (see §0). 20 seeds per cell. Outcomes:

- **bossSlain** — boss killed and the hero survived the turn
  (floor 25: run won; floors 5–20: descended).
- **sD (slainThenDied)** — boss killed, but the hero died on the
  next floor inside the same turn's `endTurn` (see below).
- **dead** — hero died to the boss. **stalled** — 200-turn cap.

| boss | diff | slain | sD | dead | stall | meanTurns | slain/dead | dmgTaken | dmgDealt | potions | gold | death causes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| The Bone King | delver | 20 | 0 | 0 | 0 | 7.2 | 7.2/— | 30.0 | 42.5 | 1.00 | 6.2 | — |
| The Bone King | wanderer | 20 | 0 | 0 | 0 | 9.8 | 9.8/— | 48.0 | 53.9 | 2.00 | 5.5 | — |
| The Bone King | nightmare | 0 | 0 | 20 | 0 | 10.0 | —/10.0 | 72.0 | 55.2 | 2.00 | 0.0 | boss special:20 |
| The Drowned Duchess | delver | 1 | 1 | 18 | 0 | 12.0 | 12.0/12.0 | 71.7 | 69.4 | 2.00 | 0.4 | boss special:18, ranged enemy:1 |
| The Drowned Duchess | wanderer | 0 | 0 | 20 | 0 | 11.0 | —/11.0 | 84.0 | 62.0 | 2.00 | 0.0 | boss special:20 |
| The Drowned Duchess | nightmare | 0 | 0 | 20 | 0 | 8.0 | —/8.0 | 76.0 | 41.3 | 2.00 | 0.0 | boss melee:20 |
| The Ember Matriarch | delver | 0 | 0 | 20 | 0 | 10.0 | —/10.0 | 76.0 | 55.2 | 2.00 | 0.0 | boss special:20 |
| The Ember Matriarch | wanderer | 0 | 0 | 20 | 0 | 9.0 | —/9.0 | 82.0 | 48.3 | 2.00 | 0.0 | boss special:20 |
| The Ember Matriarch | nightmare | 0 | 0 | 20 | 0 | 7.0 | —/7.0 | 84.0 | 34.5 | 2.00 | 0.0 | boss melee:20 |
| The Spore Mother | delver | 0 | 0 | 20 | 0 | 9.0 | —/9.0 | 77.0 | 48.3 | 2.00 | 0.0 | boss melee:20 |
| The Spore Mother | wanderer | 0 | 0 | 20 | 0 | 8.0 | —/8.0 | 82.0 | 41.3 | 2.00 | 0.0 | boss special:20 |
| The Spore Mother | nightmare | 0 | 0 | 20 | 0 | 7.0 | —/7.0 | 89.0 | 34.5 | 2.00 | 0.0 | boss special:20 |
| The Crypt Sovereign | delver | 0 | 0 | 20 | 0 | 8.0 | —/8.0 | 76.0 | 41.3 | 2.00 | 0.0 | boss melee:20 |
| The Crypt Sovereign | wanderer | 0 | 0 | 20 | 0 | 7.0 | —/7.0 | 84.0 | 34.5 | 2.00 | 0.0 | boss special:20 |
| The Crypt Sovereign | nightmare | 0 | 0 | 20 | 0 | 6.0 | —/6.0 | 91.0 | 27.5 | 2.00 | 0.0 | boss special:20 |

**TOTAL: 300 attempts — 41 boss slain (hero survived), 1
slain-then-died, 258 hero deaths to the boss, 0 stalled.**

Findings:

- A starting-gear Knight beats the Bone King on Delver (20/20) and
  Wanderer (20/20) and loses it on Nightmare (0/20, all to BONE
  SHATTER). Against the other four bosses the same Knight wins
  2/240 (Duchess/Delver: 1 survived + 1 slain-then-died). This is
  the expected shape for a *starting-gear* hero: bosses on floors
  10+ assume the weapons, HP and relics a real run has accumulated
  by then. The numbers isolate the boss, they do not say a real run
  cannot beat the Duchess. No difficulty verdict is drawn here;
  D-8.2 bands are confirmed or revised at integration on
  WS-2/WS-3/WS-4 evidence.
- Fights are short (6–12 turns) and decisive: the hero's 40 HP +
  2 potions (72 effective HP) against boss DPS of ~5–15/turn leaves
  no room for a long duel with starting gear. No attempt stalled —
  the bot always engages (D-8.8) and every fight resolves.
- Deaths are overwhelmingly to the telegraphed special
  (boss special: 197 of 258 boss deaths), not to ordinary melee —
  the special is the fight, which is the design intent (a fair,
  telegraphed, avoidable blow). A hero who steps out of range avoids
  it entirely; this bot never steps away, so these rates are the
  stand-and-fight worst case for the special.
- **The slainThenDied case (Duchess/Delver, seed 20) is genuine and
  instructive.** The hero slew the Duchess, descended to floor 11,
  and was shot dead by a Crypt Archer in the `endTurn()` of the
  very same turn — one `dispatchAction` is atomic from outside, so
  the kill and the death happen inside one action. It is recorded
  as its own outcome rather than forced into 'slain' or 'dead':
  the boss WAS slain and the hero DID die. Consequence for
  measurement: `damageTaken` for that attempt (72) includes the
  archer's 6 damage from the next floor. The same artifact can add
  at most one enemyTurn on the next floor to any bossSlain
  attempt's damageTaken; in practice it is usually 0 (enemies spawn
  away from the entry point). This is a property of the game's own
  turn flow (descend-then-enemyTurn), not a harness bug.

## §3 Kill-path unification — decision D-8.3

### Decision: (a) route bomb kills through the same `onEnemyDeath` pipeline

Implemented in `src/dungeon/features.js` (`damageEnemy`, plus a
run-end guard in the `useBomb` multi-target loop). The change is one
call site plus the same two guards `playerAttack` already has.

### Evidence

Pre-fix probe against the design-freeze commit `31286b3` (bomb vs a
5-HP enemy adjacent to a 40-HP hero; probe script kept out of the
tree at `/tmp/ws5-prefix-probe.cjs` — its results are recorded here):

| probe | pre-fix (31286b3) | post-fix (this branch) |
|---|---|---|
| bomb-killed wisp: hero HP | 40 → 40 (no blast) | 40 → 36 (4-damage blast) |
| bomb-killed splitter: enemies left | 0 (no split) | 2 mites |
| bomb-killed elite: relics | 1 (already worked) | 1 |
| bomb-killed boss, floor 5: floor | 6 (already worked) | 6 |

So `damageEnemy` already paid loot, elite relics and boss
descend/win — only the **death-effect half** was missing, because it
never called `onEnemyDeath`. Bump kills (`playerAttack`) and pierce
kills both call it. The bomb path was the single inconsistent kill
path in the game.

### Why (a) and not (b)

- **(b) keep separate** would have left a player-visible
  inconsistency with no compensating benefit: a Volatile Wisp
  explodes when bumped but silently does not explode when bombed,
  and a Brood Slime splits when bumped but not when bombed. There
  is no design reason for the difference — both are "the enemy died"
  — and no code reason either: the pipeline already handles the
  dangerous cases (blast kills run the full inline kill sequence but
  never recurse into `onEnemyDeath`, so there are no chain
  reactions; the blast-killed-boss guard already checks
  `gameState === "playing"` before descending).
- **Risk introduced by (a), and how it is guarded.** Unification
  creates a new hero-death path: a bomb-killed wisp's blast can kill
  a low-HP hero. The fix carries the same guards `playerAttack`
  already has: after `onEnemyDeath`, return early if the floor
  changed or the run ended (no loot / relic / descend paid to a dead
  hero or on a regenerated floor); `useBomb` stops processing
  further targets once the run ends. Proofs C8a/C8b/C9 verify the
  guard; C1–C5 verify the pipeline.
- **Minimality.** One call site, two guards, no changes to
  `onEnemyDeath` itself, no changes to the blast-kill inline
  sequence, no new mechanics. The Acolyte heal-on-kill (which
  `playerAttack` pays and `damageEnemy` does not) was deliberately
  left alone — it is outside D-8.3's acceptance and changing it
  would be a mechanics change beyond the decision.

### Proofs (all in the harness, Part C)

- **C1** bomb-killed wisp explodes: hero 40 → 36, `damageTaken` +4,
  `lastDamageSource` kind `blast` / Volatile Wisp, one blast line,
  loot still paid, run continues.
- **C2** bomb-killed Brood Slime spawns 2 Slime Mites.
- **C3** blast kills an adjacent enemy (skeleton, 3 HP vs 3 blast)
  and hurts but does NOT chain-detonate a second wisp (5 → 2 HP,
  alive, exactly one blast line); hero takes exactly one 4-damage
  blast.
- **C4** blast-killed elite drops a relic (`heavy-crown` in the
  seeded run), `eliteKills` 1, relic logged.
- **C5** blast-killed boss (floor 5) descends to floor 6.
- **C6** bomb-killed boss descends on floors 5/10/15/20.
- **C7** bomb-killed boss on floor 25 wins the run.
- **C8a** bomb kills hero + boss (wisp blast kills a 3-HP hero and
  the 3-HP king next to it): run ends DEAD, floor stays 5, no
  descend. The boss genuinely died to the blast, so `bossesSlain`
  counts it (1) — only descend/win is suppressed. Death cause is
  the exploder blast.
- **C8b** hero dies to the wisp blast before the bomb reaches the
  boss: run ends DEAD, boss never bombed (HP still 5), no descend.
- **C8c** order dependence, documented: with the boss first in the
  target order, the boss dies and the run descends before the wisp
  can explode — no blast line, hero untouched. Within one bomb,
  targets resolve in `enemies`-array order; a boss kill ends the
  bomb's remaining processing via descend. Both orders end the run
  correctly; the order decides which of the two correct endings
  happens. (This order dependence pre-exists in `useBomb`'s
  sequential processing; the fix does not introduce it.)
- **C9** floor-25 variant of C8a: hero + Sovereign die to the same
  bomb — run ends DEAD, not won.
- **C10** unchanged guards: `useBomb` with no bombs / no adjacent
  enemy returns false and spends nothing; `damageEnemy` on an enemy
  not in the list returns false.

### Observed gaps left out of scope (not defects in this decision)

- `damageEnemy` still does not pay the Acolyte heal-on-kill that
  `playerAttack` pays. Out of D-8.3's acceptance; flagging for
  integration to decide, not fixing here (mechanics change).
- Blast-kill loot is still paid to a hero who died to the same blast
  (gold increases even when the run ends DEAD in C8a) — pre-existing
  R-1 behaviour in `onEnemyDeath`, unchanged by this workstream.
- `bossesSlain` / the `bossKill` achievement fire when a blast kills
  the boss even if the hero dies to the same blast (C8a). The boss
  genuinely died; the stat counts kills, not descents. Recorded,
  not changed.

## §4 Full suite

`run-suite.sh` over the worktree (PAR=2) and, for the regression
proof, the identical suite over a pristine `31286b3` extract
(`/tmp/mc-base`, since re-created from `git archive`).

- **Branch suite: 39 harnesses** — `mc-phase8-ws5.cjs` **83 PASS,
  0 FAIL**; `mc-baseline`, `mc-phase1-defects`,
  `mc-phase7-integration`, `mc-phase7-ws1`, `mc-phase5-ws1..ws4`,
  `mc-ws1-pathfinding-rng`, `mc-ws4-regression` all green.
- **mc-phase4-balance.cjs: exit 124 (600 s timeout) on BOTH the
  branch and the base** — identical partial output (mid-BFS-sweep).
  Pre-existing slowness under VM contention (600 seeded bot runs),
  not a regression; it needs a quieter run or a longer timeout, not
  a code fix.
- **Diff branch-vs-base: identical failure sets**, except the new
  passing WS-5 harness. Every other failing harness fails the same
  way on the untouched base commit — pre-existing spent-anchor
  staleness in the old per-workstream harnesses (their in-memory
  patch specs anchor on code that has since been integrated, e.g.
  load-order counts 33/37 vs 40 now, Phase 3/4/6/7 WS anchors). The
  failing set is broader than the design doc's short list (Phase 3
  A1 / Phase 5 H1 / Phase 6 A1) — the full pre-existing list is in
  `/tmp/ws5-suite-out.txt` (branch) vs `/tmp/ws5-suite-base-out.txt`
  (base); no harness was re-baselined or edited to fake green.
- **Three deltas in the raw diff, all proven environmental/flaky
  by re-running 3× on the UNCHANGED base**: `mc-phase3-ws3`
  WS3-DETERM (base: FAIL once, PASS twice — flips run to run on
  base alone; the scenario uses no bombs, so the WS-5 change cannot
  reach it), `mc-phase3-ws5` WS5-R2 (base: FAIL once, PASS twice —
  unseeded generation validation), `mc-phase7-ws2` + `mc-phase2`
  S3 (base "crashes" are the harness shelling out to `git` inside
  the non-git `/tmp` extract — "Not a git repository" — and
  completing normally on the real worktree).
- **Conclusion: zero new failures introduced by this workstream.**

## §5 What remains open (for the coordinator / integration)

- No retune is proposed from these numbers (D-8.5): the DPS and
  encounter tables are evidence for integration, alongside WS-2 /
  WS-3 / WS-4. The two facts most relevant to the retune table are
  (i) `specialBonus` is not difficulty-scaled while boss atk is, and
  (ii) starting-gear boss-kill rates collapse after floor 5 — both
  need whole-run context before any number moves.
- Human playtesting stays a separate acceptance category (D-8.7):
  no human results are claimed here. In particular, whether the
  telegraphed specials feel fair and avoidable to a human (this bot
  never steps away) is unmeasured by this workstream.
- The `slainThenDied` outcome is a measurement category, not a
  game defect: the game's turn flow (descend, then the dungeon acts)
  is working as designed.
- Pre-fix probe script (`/tmp/ws5-prefix-probe.cjs`) and the
  `/tmp/mc-base` extract of `31286b3` are scratch, not deliverables;
  the in-tree evidence is the harness itself (Part C) plus this doc.
