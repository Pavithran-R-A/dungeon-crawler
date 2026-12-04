# Phase 4 Design — Player Psychology and Replayability (DRAFT — freeze after PHASE4-MAP.md lands)

**Branch:** `mc-phase4` (off `af94160`, Phase 3 head). **Status: DRAFT.**
Local commits only; the parent pushes via the website. `$0` spend.
No merge into `main`, no publish/submit.

**Mission source:** `MASTER_EXECUTION_MISSION.md` §8 (Phase Four).
Design principles (verbatim from the mission): competence, autonomy,
curiosity, risk/reward, near-term goals, long-term progression, failure
motivation, reward pacing. **No deceptive scarcity, misleading rewards,
manipulative spending systems or artificial frustration designed to
extract money — ever.** The game is worth purchasing because it is
genuinely entertaining.

**Recorded Phase 3 remainders this phase must close (from the Phase 4
brief):**
- (R-1) Explosion-killed elites/boss die silently with no relic /
  descend / win. Every kill path must route through the same death
  pipeline as a melee kill.
- (R-2) Balance untested at scale (25-floor beatability, Nightmare
  difficulty, long-run curve only seeded-harness coverage). Phase 4
  runs a bounded, documented seeded balance sweep and reports per
  test-type statistics — never merged across test types (see
  `docs/release/BALANCE-REPORT.md`). Full Phase 8 verification
  (10,000 generation cases, 2,000 sims, 100 input-driven attempts)
  remains Phase 8's job; Phase 4 measures, it does not close Phase 8.

## 1. Systems (one per mission principle)

| # | Principle | System | New module |
|---|-----------|--------|------------|
| 1 | Competence | Run-skill feedback: per-run mastery read-out (damage dealt, damage avoided by movement, potions wasted vs used well, traps spotted) shown on the end screen and tracked in meta as personal bests | `src/progression/recap.js` (WS-1) |
| 2 | Failure motivation | Death recap: what killed you (exact killer + damage source), where (floor/biome), what you were carrying, and one cause-tied tip. Never blame the player; explain and invite another run | `src/progression/recap.js` (WS-1) |
| 3 | Autonomy | Seeded runs (player-entered seed) + daily run (UTC-date seed, same for every player that day) + daily-best tracking in meta; build summary on the end screen so the player sees what their build was | `src/core/daily.js` (WS-2) |
| 4 | Curiosity | Unidentified relics (identity revealed on pickup), lore fragments in secret rooms, shrine encounters with a visible cost/benefit | `src/dungeon/mysteries.js` (WS-3) |
| 5 | Risk / reward | Vault rooms (elite-guarded, visible reward) + shrine bargains (pay HP/gold for a named effect). Optional, understandable, never mandatory | `src/dungeon/mysteries.js` (WS-3) |
| 6 | Near-term goals | HUD objective line (current floor goal: find stairs / slay the boss / reach the exit) + floor-goal indicator | `src/progression/pacing.js` (WS-4) |
| 7 | Reward pacing | Pacing guarantees: a relief room (fountain or merchant) at least every N floors; relic-drop pacing floor so no long dry stretch; pacing audit function over generated floors | `src/progression/pacing.js` (WS-4) |
| 8 | Long-term progression | Fair meta-unlocks: achievement-gated starting boons (e.g. first-win unlocks one starting-relic choice). Earned by play only, never purchased, never paywalled; unlocks shown in meta | `src/progression/unlocks.js` (WS-5) |
| 9 | Phase 3 corners | R-1 explosion-kill pipeline fix; R-2 bounded seeded balance sweep (documented bot policy, per-class/per-difficulty reporting) | patches + `tests/harness/mc-phase4-balance.cjs` (WS-6) |

## 2. Workstreams (parallel; disjoint file ownership)

Same pattern as Phase 3. Each WS writes its new module(s) + a patch
spec at `docs/release/PHASE4-PATCHES-<ws>.md` (exact anchor lines +
exact code to insert/replace). The coordinator applies patches at
integration.

| WS | Owns (new files) | Patch-spec targets (shared files, coordinator applies) |
|---|---|---|
| WS-1 Recap | `src/progression/recap.js` | `state.js` (runStats capture: damage sources, killer), `combat.js`/`turn-engine.js` (death attribution hooks), `interface.js` (end-screen recap block), `persistence.js` (personal-best fields) |
| WS-2 Daily/seeded | `src/core/daily.js` | `rng.js`/`state.js` (seed entry + daily seed), `boot.js`/`input.js`/`interface.js` (seed entry UI, daily-run select), `persistence.js` (daily-best fields) |
| WS-3 Mysteries | `src/dungeon/mysteries.js` | `relics.js` (unidentified state), `features.js`/`generation.js` (shrine/vault/lore placement), `interface.js` (shrine prompt, lore display), `combat.js` (vault elite guard) |
| WS-4 Goals/pacing | `src/progression/pacing.js` | `generation.js` (relief-room + relic-pacing guarantees), `interface.js` (HUD objective line), `biomes.js` (relief-room hooks if needed) |
| WS-5 Unlocks | `src/progression/unlocks.js` | `achievements.js` (unlock conditions), `persistence.js` (unlock fields), `state.js` (starting-boon application in resetRun), `interface.js` (unlock display) |
| WS-6 Corners | (no new module; patches + harness) | `combat.js`/`turn-engine.js` (R-1 explosion-kill routing), `tests/harness/mc-phase4-balance.cjs` (R-2 sweep) |

Rules for every WS (same as Phase 3):
- **Never edit a shared file directly.** New files + patch spec only.
- **Never edit `src/load-order.json` or `app/index.html` script tags.**
  List required load-order entries (module path + position) in the patch
  spec; the coordinator registers them.
- **Tests are mandatory, same deliverable as the code.** Each WS writes
  `tests/harness/mc-phase4-<ws>.cjs` (own filename, no conflicts) using
  `load-game.cjs` + its own module source appended explicitly (its module
  is not in load-order.json yet). Harness must exit non-zero on any
  failure and print counts. Prove: every new entity exists and is
  reachable in-game, every new behavior executes without error, seeded
  determinism holds (same seed + actions = same state).
- **Counts are targets, not checkboxes.** Report the exact numbers built
  and tested. Never claim a number you did not build and test. No filler
  entities.
- **No logic changes to existing behavior** except where this design doc
  explicitly requires it (R-1 kill-pipeline routing, pacing guarantees,
  seed entry). Existing Phase 1/2/3 harnesses must stay green.
- **No deceptive patterns.** Every reward, cost and chance shown to the
  player must be truthful. No fake scarcity, no hidden odds, no
  misleading copy. Shrine/vault costs and effects are stated plainly
  before the player commits.

## 3. Integration (coordinator)

Apply patch specs in dependency order (WS-6 R-1 fix first — it changes
the kill pipeline every other WS hooks into — then WS-1/WS-2, WS-3/WS-4,
WS-5), register load-order + script tags, run every harness
(`mc-baseline`, `mc-phase1-defects`, `mc-phase2-extraction`,
`mc-phase3-*`, `mc-phase4-*`), run generation validation across 25
floors × 5 biomes × 3 difficulties (seeded, ≥1,000 cases), run the
bounded balance sweep, fix fallout in loops, commit per workstream with
the WS name in the message.

## 4. Phase 4 acceptance (all must hold)

- Death recap shows the true killer, damage source, floor and one
  cause-tied tip for every death cause (combat, trap, exploder, boss,
  shrine cost) — proven in tests.
- Daily run: same UTC date ⇒ same seed ⇒ same dungeon, proven in tests;
  daily-best recorded in meta.
- Seeded runs: player-entered seed reproduces the same dungeon.
- Unidentified relics hide their identity until picked up; identification
  reveals the true relic.
- At least one shrine and one vault reachable per campaign with stated
  costs/effects; both optional.
- HUD objective line always states the current floor goal.
- Pacing: no campaign goes more than N floors without a relief room
  (N frozen below from the pacing audit); relic-drop dry stretches
  bounded.
- At least one achievement-gated starting boon unlockable by play and
  selectable on a later run; unlocks visible in meta.
- R-1: explosion/bomb kill of an elite drops its relic; explosion/bomb
  kill of a boss descends (floors 5/10/15/20) or wins (floor 25) —
  proven in tests.
- R-2: bounded seeded sweep reported per class/difficulty with the bot
  policy documented; no test types merged.
- Full harness suite green, no Phase 1/2/3 regressions.
- Seeded determinism holds: same seed + actions = same state, including
  all new systems.

## 5. Frozen values (from PHASE4-MAP.md, 2026-12-04)

- **Relief-room maximum gap N = 4 floors.** A relief is a merchant
  (floors 3/8/13/18/23) or a fountain. Generation must place a
  fountain on any floor whose distance from the last relief floor would
  otherwise exceed 3; `pacing.js` tracks `lastReliefFloor` across floors
  within a run (reset in `resetRun`). Pacing audit proves the gap over
  generated campaigns.
- **Relic-source gap ≤ 3 floors for floors ≥ 3** (audit, not generation
  change — elites already spawn 1–2/floor from floor 3; WS-4 proves the
  bound with the audit, and reports if it ever fails).
- **Daily seed = UTC date as YYYYMMDD integer** (e.g. 20261204).
  `dailySeedForDate(d)` is a pure function; same UTC date ⇒ same seed ⇒
  same dungeon. Daily-best recorded in meta per date.
- **Seeded runs:** `resetRun(classId, seedOverride)` — optional second
  argument; when supplied, the run uses that seed instead of
  `Math.random()`. All seeded paths must go through this one seam so
  determinism holds.
- **Shrines:** exactly 3 shrine types (WS-3 proposes the table,
  coordinator freezes at integration). Costs are stated in the log when
  the hero is adjacent, before the player commits; stepping onto the
  shrine pays the cost and grants the effect; walking away costs
  nothing. Effects use existing player fields only (bonusAtk,
  bonusMaxHp, potions, gold, lifesteal) — no new effect mechanics.
- **Vaults:** a vault room holds one elite guard + one ground relic
  (`kind:"relic"` — this makes the existing `tryMove` relic-pickup
  branch reachable for the first time). The cache is the reward; the
  elite is the price.
- **Unidentified relics:** granted only by shrines/vaults (never by
  merchant/elite — those reveal immediately, unchanged). Effects apply
  at grant; name/desc are hidden until the next `descend()`, which
  identifies all carried unidentified relics at once. Tracked in
  `player.unidentifiedRelics` (new array field, defaulted by
  `ensureRelicFields`).
- **Unlocks:** ≥ 3 starting boons (WS-5 proposes the table, coordinator
  freezes at integration), each gated on a distinct existing
  achievement, each a small starting bonus, selectable on the start
  screen only (new keys must not conflict with 1–4 class select, D
  difficulty, Enter start). Unlocked boons are listed on the start
  screen; flags live in `meta.unlocks` and must survive a
  load/save round-trip (prove it in tests).
- **R-1 blast-kill fix (WS-6):** blast-killed enemies run the full kill
  sequence inline (same as the pierce kill at `combat.js:57-82`):
  splice, `kills++`, scaled loot, `bumpStat("goldEarned")`,
  `fireAchievementEvent("kill")`, potion-drop chance, elite →
  `onEliteKilled` + `bumpStat("eliteKills")` + `"eliteKill"` event.
  A blast-killed boss is recorded during the blast loop and
  `onBossKilled()` is called **once, after the loop**, only while
  `gameState === "playing"` (so a hero killed by the same blast does
  not also descend/win). **No `onEnemyDeath` recursion** — no chain
  reactions, no splitter children from blast kills (unchanged). The
  `damageEnemy` (bomb) path is deliberately NOT changed in Phase 4
  (its no-`onEnemyDeath` behavior was a documented Phase 3 decision);
  record it as a known limitation for Phase 8.
- **R-2 balance sweep (WS-6):** 4 classes × 3 difficulties × 25 seeds
  = 300 seeded bot runs, bounded turns, using the documented bot
  policy (harness `drive()` policy + sane boss targeting: attack an
  adjacent boss before other targets — the Loop 3 stall lesson).
  Report per class × difficulty: attempts, wins, mean floors reached,
  death-cause distribution. Never merge across test types.
