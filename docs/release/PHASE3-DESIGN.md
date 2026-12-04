# PHASE 3 — COMMERCIAL ROGUELIKE EXPANSION: DESIGN CONTRACT

Base: `7c9d859` (Phase 2, 13 src modules). Branch: `mc-phase3`. Worktree:
`~/workspace/dungeon-crawler-worktrees/mc-phase3`.
Parent pushes `mc-phase2`; Phase 3 agents commit LOCALLY ONLY, never push.

## 0. Architecture facts (read the code before touching it)

- Global-`var` modules, loaded as `<script>` tags in `app/index.html` in
  `src/load-order.json` order. Concatenated by `tests/harness/load-game.cjs`
  into one vm script for node harnesses. New modules MUST be added to
  `load-order.json` + `app/index.html` — **only the coordinator does this,
  at integration. Workstreams list required entries in their patch spec.**
- Gameplay RNG is the single seeded mulberry32 stream (`RNG`, `rnd`, `choice`).
  All gameplay randomness flows through it. Cosmetic randomness uses
  `Math.random` only. Same seed + same actions = identical state.
- `gameState`: `"start"` / `"playing"` / end via `showEnd()` (`winGame` /
  `loseGame` in `src/presentation/interface.js`).
- Player: `{x, y, hp, maxhp, weaponIdx, potions, flash}`.
  `WEAPONS[player.weaponIdx].atk + rnd(0,2)` is melee damage (combat.js).
- `genFloorAttempt()` builds rooms+corridors, scatters enemies/items, sets
  `stairs` (null on boss floor). `validateFloor()` enforces reachability,
  no-overlap, weapon-due and potion-accounting invariants; `genFloor()`
  retries up to 10 times. **New content must keep `validateFloor()` green.**
- `enemyTurn()` dispatches on `e.type` (bat wanders, slime spits, skeleton /
  king chase; king has a telegraphed BONE SHATTER cycle, `e.telegraph`).
  Slumber rule: enemies with `d > 12` and never `alerted` skip their turn.
- Tests: `node tests/harness/<file>.cjs` — each harness exits 0 on pass,
  non-zero on fail, and prints `PASS`/`FAIL` counts. Never weaken a
  passing test to get green. Never merge sim / live / edge-case results
  into one statistic. Never describe Linux Electron runs as Windows proof.

## 1. Frozen design decisions (do not re-litigate; implement them)

- **Floors: 25.** `LAST_FLOOR = 25`. Boss floors: 5, 10, 15, 20, 25.
  On boss floors `stairs = null`; killing that floor's boss descends to the
  next floor (floors 5/10/15/20) or wins the run (floor 25). Non-boss
  floors keep stairs in the farthest room.
- **Biomes: 5** (one per 5 floors): 1–5 Mossy Crypt (existing look),
  6–10 Flooded Halls, 11–15 Ember Deep, 16–20 Fungal Grotto, 21–25 Bone
  Cathedral. A biome defines: `id`, `name`, `floors`, wall/floor/torch
  palette (renderer reads it), enemy weight table, hazard set, ambient
  label. `getBiomeForFloor(f)` is the single source of truth.
- **Difficulties: 3** — Delver (0.8× enemy hp/atk, +1 starting potion),
  Wanderer / Normal (1.0×), Nightmare (1.3× enemy hp/atk, 0.75× potion
  drops, +25% gold). Selected on the start screen: `D` cycles difficulty
  (default Wanderer). Difficulty is part of the run seed record.
- **Classes: 4** — Knight (40 hp, sword, +2 atk, 2 potions), Rogue
  (28 hp, dagger, 20% crit ×2, 10% dodge), Acolyte (30 hp, mace,
  heals 4 HP on every kill, 2 potions), Ranger (30 hp, bow, attacks from
  2 tiles with −1 dmg, 1 potion). Selected on the start screen: keys
  `1`–`4` (default Knight). `player.classId` is set in `resetRun`.
- **Weapons: 24** in 6 tiers (4 per tier). Tier unlocks by floor band
  (tiers 1–2 floors 1–5, tier 3 floors 6–10, tier 4 floors 11–15, tier 5
  floors 16–20, tier 6 floors 21–25). Each weapon: `{name, atk, tier,
  kind, special}` where `special` is one of `none | crit | lifesteal |
  reach | pierce | thorns`. Weapon upgrade due each floor = next tier
  weapon (chosen by `rnd` within the tier). `WEAPONS` moves to
  `src/progression/equipment.js`; `config.js` drops its copy.
- **Relics: 36** (32 beneficial + 4 cursed, cursed clearly labelled).
  Each: `{id, name, desc, cursed, apply}` — effects expressed as player
  fields (`bonusMaxHp`, `bonusAtk`, `potionBonus`, `goldMult`,
  `critChance`, `dodgeChance`, `lifesteal`, `thorns`) consulted by
  helpers `getPlayerAtk()`, `getDodgeChance()`, `getCritChance()` in
  `src/progression/relics.js`. Sources: elites, bosses, secret rooms,
  merchant. Player carries `player.relics = []` (max 8; picking a 9th
  swaps out the oldest, logged).
- **Enemies: 20 total** (3 existing + Bone King + 16 new). Each new type
  needs: stat line scaled by floor, a distinct behavior branch in
  `enemyTurn()` (ranged / charger / splitter / healer / burrower /
  exploder / shielder / swarmer / etc.), and a spawn weight per biome.
  No behavior may stall a fight: every enemy must act or move every
  alerted turn.
- **Bosses: 5** — Bone King (floor 5, existing cycle) + Drowned Duchess
  (10), Ember Matriarch (15), Spore Mother (20), Crypt Sovereign (25).
  Each has a named telegraphed special on a fixed turn cycle (telegraph
  turn → strike turn, fizzle if the hero leaves range), distinct from the
  Bone King's. Boss kill on floors 5/10/15/20 descends; on 25 wins.
- **Features:** traps (spike / poison / dart — `traps[]` array, trigger
  on step, visible glyph after first trigger), secret rooms (1 per floor
  max, extra loot + "hidden cache" log on entry), elites (1–2 per floor
  from floor 3: 2× hp, +2 atk, drop a relic + bonus gold), merchant
  (floors 3, 8, 13, 18, 23: 3-item stock — potion / weapon / relic —
  buy with gold, keys `1`–`3` while adjacent, `M` toggles), cursed
  items (the 4 cursed relics), consumables (Bomb: damages adjacent
  enemies, Bandage: +8 HP, Smoke: de-alerts adjacent enemies — keys
  `B`, `N`, `V`; counts on `player.consumables`).
- **Achievements: 30**, event-driven via `achievements.check(event, state)`
  — events: `kill`, `bossKill`, `descend`, `win`, `death`, `gold`,
  `potion`, `relic`, `eliteKill`, `secretFound`, `merchantBuy`,
  `classWin`, `floorReach`, `trapSurvived`. Each achievement:
  `{id, name, desc, test}`; unlocked set persists in meta.
- **Persistence / serialization:** `src/platform/persistence.js`
  (localStorage `mossy-crypt-meta-v1`: settings, unlocks, achievements,
  run stats; in-memory fallback + no crash when `localStorage` is
  absent, e.g. vm harness) and `src/core/serialization.js`
  (`serializeRun()` / `restoreRun(json)` with `{version:1, ...}`,
  schema-version check, corrupted-save → clean failure, never a crash).
  Suspend/resume functions exposed; UI wiring is Phase 7, but the
  round-trip must be proven in tests.
- **Run statistics:** kills, floors reached, gold earned/spent, potions
  drunk, relics found, bosses slain, deaths, wins, turns, class,
  difficulty, seed — recorded in meta on run end; `runSummary()` returns
  the object.

## 2. Workstreams (parallel; disjoint file ownership)

| WS | Owns (new files) | Patch-spec targets (shared files, coordinator applies) |
|---|---|---|
| WS-1 Biomes/floors/difficulty | `src/dungeon/biomes.js`, `src/core/difficulty.js` | `config.js` (LAST_FLOOR=25), `generation.js` (biome hook, boss-floor stairs=null, boss spawn), `turn-engine.js` (boss-kill descend), `boot.js`/`input.js`/`interface.js` (D cycles difficulty) |
| WS-2 Classes | `src/progression/classes.js` | `state.js` (resetRun accepts class; player.classId + class fields), `combat.js` (crit/dodge/ranged hooks via relic-style helpers), `input.js`/`interface.js`/`boot.js` (keys 1–4 select class) |
| WS-3 Enemies/bosses | `src/combat/enemies.js` (expand), `src/combat/bosses.js` | `combat.js` (enemyTurn branches, boss cycles), `generation.js` (spawn tables per floor/biome) |
| WS-4 Weapons/relics | `src/progression/equipment.js`, `src/progression/relics.js` | `config.js` (drop WEAPONS), `combat.js` (getPlayerAtk/crit/lifesteal), `turn-engine.js` (relic/weapon pickup, relic cap swap), `state.js` (player.relics, consumables fields) |
| WS-5 Features | `src/dungeon/features.js`, `src/progression/economy.js` | `generation.js` (trap/secret/elite/merchant placement), `turn-engine.js` (trap trigger, merchant buy, consumable use), `input.js`/`interface.js` (M/1–3/B/N/V), `app/index.html` (merchant overlay, if needed) |
| WS-6 Meta | `src/core/achievements.js`, `src/platform/persistence.js`, `src/core/serialization.js` | `boot.js` (load order list), `combat.js`/`state.js`/`turn-engine.js` (event hooks: kill/bossKill/descend/win/death/gold/potion/relic), `interface.js` (run summary on end screen) |

Rules for every WS:
- **Never edit a shared file directly.** Write new files + a patch spec at
  `docs/release/PHASE3-PATCHES-<ws>.md` (exact anchor lines + exact code
  to insert/replace). The coordinator applies patches at integration.
- **Never edit `src/load-order.json` or `app/index.html` script tags.**
  List required load-order entries (module path + position) in the patch
  spec; the coordinator registers them.
- **Tests are mandatory, same deliverable as the code.** Each WS writes
  `tests/harness/mc-phase3-<ws>.cjs` (own filename, no conflicts) using
  `load-game.cjs` + its own module source appended explicitly (its module
  is not in load-order.json yet). Harness must exit non-zero on any
  failure and print counts. Prove: every new entity exists and is
  reachable in-game, every new behavior executes without error, seeded
  determinism holds (same seed + actions = same state).
- **Counts are targets, not checkboxes.** Report the exact numbers built
  and tested (e.g. "18/20 enemies"). Never claim a number you did not
  build and test. No filler entities.
- **No logic changes to existing behavior** except where the design doc
  above explicitly requires it (boss-floor stairs, weapon table move,
  boss-kill descend). Existing Phase 1/2 harnesses must stay green.

## 3. Integration (coordinator)

Apply patch specs in dependency order (WS-1 → WS-4 → WS-2/WS-3 → WS-5 →
WS-6), register load-order + script tags, run every harness
(`mc-baseline`, `mc-phase1-defects`, `mc-phase2-extraction`,
`mc-ws1/4/5`, `mc-phase3-*`), run generation validation across 25
floors × 5 biomes × 3 difficulties (seeded, ≥1,000 cases), run a
bounded boss-fight sim per boss (no stall > 200 turns), fix fallout in
loops, commit per workstream with the WS name in the message.

## 4. Phase 3 acceptance (all must hold)

- 25 floors generatable + validatable for every biome/difficulty/seed.
- 5 biomes distinct (palette + enemy mix + hazard set differ).
- ≥15 enemy types + 5 bosses, each behavior-proven in tests.
- 3–5 classes, each playable end-to-end (seeded run to floor 3+).
- ≥20 weapons, ≥30 relics, each with a working effect.
- 3 difficulties with measurably different outcomes.
- ≥25 achievements with working unlock conditions.
- Traps / secrets / elites / merchant / cursed items / consumables all
  triggerable in tests.
- Save/load round-trip identical; corrupted save fails cleanly.
- Full harness suite green, no Phase 1/2 regressions.
