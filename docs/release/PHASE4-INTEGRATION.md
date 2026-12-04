# Phase 4 Integration — The Mossy Crypt (Dungeon Crawler)

**Branch:** `mc-phase4` (off `af94160`, Phase 3 head; design commit `5e165b6`).
**Status:** INTEGRATED — all six workstreams merged into one candidate tree,
proven by `tests/harness/mc-phase4-integration.cjs` (**90/90 checks**).
Local commits only; the parent pushes via the website. `$0` spend.
No merge into `main`, no publish/submit.

**Sources (local commits only, nothing pushed):**
WS-1 `cc8c02d` · WS-2 `6b3c8d3` · WS-3 `bf714dc` · WS-4 `5e5004b` ·
WS-5 `90b3c82` · WS-6 `3793dbb` (each worktree's HEAD commit).

**Application order:** WS-6 R-1 blast patch first (it changes the kill
pipeline others hook into), then WS-1, WS-3, WS-4, WS-2, WS-5, then the
coordinator decisions. Every patch anchor was verified to occur exactly
once in the current tree before applying; no anchor failed.

## 1. Merges (one function/literal each — never layered blindly)

- **`resetRun` (`src/core/state.js`):** WS-2 seed seam (`seedOverride`
  arg) + WS-4 §2 relief reset (`lastReliefFloor = 0`, `fountains = []`)
  + WS-5 §3 boon application — one merged function. (WS-4 §2 / WS-5 §3
  were therefore NOT applied as standalone patches; their content is
  inside the merged function. WS-2's replacement text is otherwise
  verbatim.)
- **`runStats`:** WS-1 fields (`damageDealt`, `damageTaken`, `dodges`,
  `overheal`, `lastDamageSource`) + WS-3 `loreFound`, in BOTH definitions
  (`newRunStats` in `achievements.js`, fallback literal in
  `serialization.js`); WS-3 `mergeStats` runKeys addition too.
- **`tryMove` (`src/core/turn-engine.js`):** WS-3 shrine step-on +
  vault pickup + lore/secret + WS-4 fountain step-on branches, in the
  existing branch order (enemy → ranged → reach → merchant → wall →
  move → pickup → trap → secret → stairs), new branches in the spec
  positions (shrine step-on before the trap branch, fountain after it,
  shrine offer before stairs).
- **`generation.js` feature-hook phase:** WS-3 shrine/vault hooks +
  WS-4 merchant-note + fountain placement, in spec order (merchant
  note before the `reliefDue` check, fountain after
  `spawnConsumableLoot`, shrine/vault hooks last). WS-4 §1a (fountain
  reset) is folded into the WS-3 §1a replacement — the final text is
  identical to applying WS-4 §1a first and then WS-3 §1a (WS-4's
  anchor, traps line directly followed by the G04 comment, would
  otherwise no longer match once WS-3's lines sit between them).
  WS-4 §1b retry-safety restore included.
- **`showEnd` (`src/presentation/interface.js`):** WS-2 build-summary
  line + WS-1 §8 recap block (death recap + competence + personal
  bests), merged into one function — WS-1 §8 was applied AFTER WS-2's
  whole-function `showEnd` replacement, because that replacement
  would otherwise have wiped the recap block. `updateHUD`: WS-4
  objective line.
- **BINDINGS (`src/platform/input.js`):** WS-2 `y: "daily"` + WS-5
  `u: "cycle-boon"` in one merged line (both verified unconflicted).
  `dispatchAction`: WS-2 `"daily"` + WS-5 `"cycle-boon"`. `keydown`:
  both routes. `boot.js`: WS-2 seed/daily wiring + WS-5 boot-time
  unlocks + display.
- **`serialization.js`:** WS-2 `endRun` daily hook + WS-5
  `fireAchievementEvent` unlock check (different functions, each to
  its own anchor). `achievements.js`: WS-1 fields + WS-3 `loreFound`
  + `mergeStats` runKeys.
- **`index.html`:** all new elements + script tags from all six specs
  (end-screen recap divs, seed input + daily button + info,
  build-summary line, objective line, boon line).
- **Load order (29 modules):** `config, rng, difficulty, biomes,
  classes, equipment, relics, state, achievements, persistence, daily,
  unlocks, audio, generation, pathfinding, features, mysteries, pacing,
  enemies, bosses, combat, economy, turn-engine, serialization, recap,
  interface, renderer, input, boot`. Every WS position requirement is
  satisfied (recap after serialization; daily after persistence, before
  audio; mysteries after features, before enemies; pacing after
  features, before enemies; unlocks after persistence/relics/
  achievements). Script tags mirror it exactly.

## 2. WS-6 / WS-1 reconciliation (§5)

WS-6's blast replacement left the hero-damage line
(`enemyDamagePlayer(e, 4, "💥 … explodes for 4!")`) unchanged, so
WS-1 §5 applied verbatim — the blast now passes the `"blast"` source
kind exactly as WS-1 §5 specifies, and the blast still damages the
hero for 4. **No adaptation was needed.**

## 3. Coordinator decisions

- **(a) R-1 FOLLOW-ON GUARD (WS-6 spec §4):** in `playerAttack`'s
  MAIN kill block (`src/combat/combat.js`), right after the
  `onEnemyDeath` call, an early return when
  `floorNum !== floorAtStart || gameState !== "playing"` — mirroring
  the existing post-pierce guard. Proven by the integration harness
  §L7/L8: **40/40 blast descends correct AND 0 wall potions** (WS-6
  measured 4/40 wall potions without it). Trade-off (recorded in WS-6
  §4): the guard also skips the wisp's own loot when the hero died to
  the same blast — accepted per the task decision.
- **(b) SHRINE RENDERER GLYPH:** `⛩️` for unspent shrines in
  `src/presentation/renderer.js`, mirroring WS-4's fountain-glyph
  patch approach. No logic change. Proven by draw() no-throw checks
  (§A5/A6).
- **(c) KEPT AS-IS:** WS-2's midnight-crossing daily edge
  (documented); cursed relics in unidentified pools (disclosed as
  unknown); the `damageEnemy` (bomb) path unchanged (documented Phase
  3 decision for Phase 8).

## 4. Verification — full suite

Run in the integrated tree (see §5 for the spent-harness analysis):

| Harness | Result |
|---|---|
| `mc-baseline` | PASS |
| `mc-phase1-defects` | PASS |
| `mc-phase2-extraction` | PASS (after §6 count update) |
| `mc-phase3-integration` | **84/84 PASS** (after §6 count update) |
| `mc-phase3-ws6` | **199/199 PASS** |
| `mc-ws1-pathfinding-rng` | PASS |
| `mc-ws4-regression` | PASS |
| `mc-ws5-presentation` | 1 pre-existing failure (W-FOCUSe, see §5) |
| `mc-phase4-ws1` | 73 pass, 12 fail — all spent-anchor artifacts (§5) |
| `mc-phase4-ws2` | 96 pass, 3 fail — all spent-anchor artifacts (§5) |
| `mc-phase4-ws3` | 6 pass, 9 fail — patch application spent (§5) |
| `mc-phase4-ws4` | 80 pass, 10 fail — all spent-anchor artifacts (§5) |
| `mc-phase4-ws5` | 78 pass, 11 fail — all re-application artifacts (§5) |
| `mc-phase4-ws6` | 33 pass, 5 fail — all spent-anchor / NEG artifacts (§5) |
| `mc-phase4-integration` | **90/90 PASS** |
| `mc-phase4-balance` | **10/10 PASS** (both sweeps, §7) |
| Generation validation (integration §N1) | **1,050/1,050 cases** (25 floors × 3 difficulties × 14 seeds) |

## 5. WS-harness failures against the integrated tree — analysis

Every WS-harness failure below was reproduced against the pristine
base (`5e165b6`, temp worktree `/tmp/mc-phase4-base`) where marked
"pre-existing", or traced to the patch already being applied in the
integrated tree. **None is a behaviour regression:** the behaviour
each failing check was written to prove is proven directly by
`mc-phase4-integration.cjs` (90/90), quoted per item.

### 5.1 Phase 3 WS harnesses (not in the required suite; run as diligence)

- `mc-phase3-ws1`: **29 failing / 73 passed — IDENTICAL on base and
  integrated.** Stale anchors written against a LAST_FLOOR=5 tree.
  Pre-existing, not an integration regression.
- `mc-phase3-ws2`: **crashes identically on base and integrated**
  (same `TypeError` in its own in-memory patch application:
  `player.consumables` undefined in its scratch boot). Pre-existing.
- `mc-phase3-ws3`: **4 failing / 72 passed — IDENTICAL on base and
  integrated** (stale boss-floor / ordinary-spawn anchors;
  `bosses.js NOT yet in load-order` — it is registered now).
  Pre-existing.
- `mc-phase3-ws4`: base 6 failing / integrated **7 failing** — the
  +1 is `P1 anchor present: combat.js enemyDamagePlayer signature`,
  caused by the deliberate WS-1 §4a change (optional 4th `sourceKind`
  parameter; behaviour unchanged, proven by
  `mc-phase3-integration` 84/84). The other 6 are identical stale
  anchors on both trees.
- `mc-phase3-ws5`: base 5 failing / integrated **4 failing** — the
  four identical failures are negative controls (`E6/E7/M10/M11`)
  that assume the relic hook is unwired; it IS wired in the
  integrated tree. The fifth, `WS5-R2 fresh generated floor still
  validates`, **fails on base and passes integrated** (improvement).
- `mc-ws5-presentation`: `W-FOCUSe` (Space restarts from the end
  screen) fails identically on base and integrated. Pre-existing
  (already recorded in the WS-5 report).
- `mc-phase3-ws6`: 199/199 PASS on the integrated tree.

### 5.2 Phase 4 WS harnesses (spent in-memory re-application)

- **WS-1 (73/85):** 7× "B anchor once" (anchor text already replaced
  in-tree), 1× "recap.js is NOT in load-order yet" (registered),
  1× "N unpatched: recap module absent" (negative control), 3× §D
  `damageDealt` checks. The §D failures are a re-application
  artefact, proven directly: the §3a/§3b anchors survive as
  substrings of the patched code, so the harness's in-memory patch
  applies the bump a SECOND time (16 for an 8-damage float). The
  integrated game itself counts exactly once (repro script:
  float -8, `damageDealt` 8). Behaviour proven by integration §D-equivalents
  (damage tracking feeds the competence line, §K2) and §O1.
- **WS-2 (96/99):** `S1 resetRun` anchor (whole function replaced),
  `S8 defaultMeta` anchor (dailyBest inserted), "key y is
  unconflicted before patch" (y is now bound). All three are the
  patch already being applied. All 96 behavioural checks pass.
- **WS-3 (6/15, behavioural sections skipped):** §1b anchor fails
  because WS-4 §1c's lines now sit between `placeMerchant` and
  `spawnConsumableLoot`; §4a/§5 anchors fail because `loreFound` is
  already inserted; §2a/§2b/§2c anchors fail because the relics
  patches are applied. The harness aborts behavioural sections when
  patch application fails. Behaviour proven by integration §§D–G
  (shrines, vaults, unidentified hide/reveal, lore).
- **WS-4 (80/90):** all 10 failures are "A-… contains § anchor" /
  "patch applies once" — the spec anchors are already applied.
  All 80 behavioural checks pass (relief audit, fountain heal,
  objective line, determinism).
- **WS-5 (78/89):** §E2–E6/E10/E12 fail because `resetRun` now
  applies the selected boon (WS-5 §3, merged at integration), so
  the harness's manual second `applyStartingBoon` is a guarded
  no-op (`boonApplied`) — the behaviour (boon applied on run start)
  IS present, just applied earlier than the pre-integration harness
  expects. `F1/F5/F6` are negative controls invalidated by the now-live
  U binding. `I4` fails because `checkUnlocks` already ran inside
  `fireAchievementEvent` (§4), so the harness's explicit second call
  returns `[]` — the unlock itself happened on the live event.
  Behaviour proven by integration §§J1–J9.
- **WS-6 (33/38):** 2× SPEC (anchor / patched-differs — the R-1
  patch is already in-tree) + 3× NEG negative controls that expect
  the R-1 bug (blast boss does not descend, no boss kill, elite
  drops no relic). All 33 behavioural R-1 proofs pass. Behaviour
  proven by integration §§L1–L8.

## 6. Old-harness maintenance (not a re-baseline)

`mc-phase2-extraction` (S1a) and `mc-phase3-integration` (A1) each
asserted `load-order.json` lists **24** modules. Phase 4 legitimately
adds 5 modules (`daily`, `unlocks`, `mysteries`, `pacing`, `recap`),
so both counts were updated **24 → 29** with an explanatory comment.
The relative-order checks (A2, A3, …) are untouched and still pass.
This is a manifest count, not a behaviour — the same kind of update
Phase 3 made when it grew the module list.

## 7. R-2 balance sweep — BOTH tables (seeded-bot measurements only)

4 classes × 3 difficulties × 25 seeds (seeds 1–25, same set in every
cell) = 300 runs per policy, turn cap 600/run, integrated Phase 4
game (R-1 + follow-on guard). **Never merge across test types; no
retuning follows from either table.**

WS-6's original drive-policy measurement (in-memory R-1 patch, pre-integration
tree): **0/300 wins, 292/300 turn-cap stalls (8 dead).**
Re-measured here on the integrated tree (drive policy): **0/300 wins,
14 dead, 286 stalled** — the small shift (8 → 14 dead) is the
integrated tree's generation-RNG stream (shrines/vaults/fountains
consume draws) plus the coordinator guard; the policy and seeds are
unchanged.

### Drive policy (frozen)

Drink hp<20, else first open direction right/down/left/up; attack an
adjacent boss first. 300 runs: **0 wins, 14 dead, 286 stalled**,
mean floors reached **1.08**, mean distinct tiles **15.0**.

| class | difficulty | att | wins | meanFloor | meanTurns | meanTiles | dead | stalled | death causes |
|---|---|---|---|---|---|---|---|---|---|
| knight | delver | 25 | 0 | 1.08 | 579 | 15.4 | 1 | 24 | melee enemy:1 |
| knight | wanderer | 25 | 0 | 1.08 | 578 | 14.6 | 1 | 24 | ranged enemy:1 |
| knight | nightmare | 25 | 0 | 1.08 | 555 | 14.5 | 2 | 23 | melee enemy:2 |
| rogue | delver | 25 | 0 | 1.08 | 578 | 14.9 | 1 | 24 | melee enemy:1 |
| rogue | wanderer | 25 | 0 | 1.08 | 555 | 14.6 | 2 | 23 | melee enemy:2 |
| rogue | nightmare | 25 | 0 | 1.08 | 532 | 14.7 | 3 | 22 | melee enemy:3 |
| acolyte | delver | 25 | 0 | 1.08 | 600 | 15.5 | 0 | 25 | - |
| acolyte | wanderer | 25 | 0 | 1.08 | 578 | 15.2 | 1 | 24 | other:1 |
| acolyte | nightmare | 25 | 0 | 1.08 | 578 | 14.6 | 1 | 24 | other:1 |
| ranger | delver | 25 | 0 | 1.08 | 600 | 15.5 | 0 | 25 | - |
| ranger | wanderer | 25 | 0 | 1.08 | 600 | 15.4 | 0 | 25 | - |
| ranger | nightmare | 25 | 0 | 1.08 | 556 | 14.6 | 2 | 23 | melee enemy:2 |

### BFS policy (integration improvement)

Drink hp<20; attack an adjacent boss first, then any adjacent enemy;
else one BFS step toward the stairs (toward the boss on boss floors,
where stairs is null); fall back to the first open direction. 300
runs: **0 wins, 277 dead, 23 stalled**, mean floors reached **4.04**,
mean distinct tiles **59.9**.

| class | difficulty | att | wins | meanFloor | meanTurns | meanTiles | dead | stalled | death causes |
|---|---|---|---|---|---|---|---|---|---|
| knight | delver | 25 | 0 | 4.80 | 148 | 68.7 | 23 | 2 | melee enemy:18, other:5 |
| knight | wanderer | 25 | 0 | 3.76 | 111 | 56.7 | 23 | 2 | melee enemy:18, other:5 |
| knight | nightmare | 25 | 0 | 2.68 | 66 | 41.4 | 24 | 1 | melee enemy:17, other:4, ranged enemy:2, trap:1 |
| rogue | delver | 25 | 0 | 4.28 | 118 | 63.9 | 22 | 3 | boss melee:1, melee enemy:18, other:2, ranged enemy:1 |
| rogue | wanderer | 25 | 0 | 2.92 | 71 | 42.2 | 24 | 1 | melee enemy:20, other:2, trap:2 |
| rogue | nightmare | 25 | 0 | 2.12 | 47 | 31.4 | 25 | 0 | melee enemy:21, other:2, ranged enemy:1, trap:1 |
| acolyte | delver | 25 | 0 | 7.12 | 238 | 96.5 | 23 | 2 | melee enemy:11, other:12 |
| acolyte | wanderer | 25 | 0 | 4.80 | 148 | 74.6 | 22 | 3 | boss melee:1, melee enemy:7, other:13, trap:1 |
| acolyte | nightmare | 25 | 0 | 3.20 | 85 | 50.8 | 25 | 0 | melee enemy:4, other:21 |
| ranger | delver | 25 | 0 | 5.72 | 186 | 80.8 | 19 | 6 | melee enemy:15, other:4 |
| ranger | wanderer | 25 | 0 | 4.04 | 122 | 64.4 | 22 | 3 | melee enemy:16, other:6 |
| ranger | nightmare | 25 | 0 | 3.04 | 78 | 46.9 | 25 | 0 | melee enemy:21, other:3, ranged enemy:1 |

Reading: the BFS bot actually descends (mean floor 4.04 vs 1.08) and
then dies to ordinary melee enemies — it has no potion conservation,
no kiting, no crowd awareness. It measures the bot, not the game.
**0 wins under either policy; no retuning was done based on either
table.** Full Phase 8 verification (10,000 generation cases, 2,000
sims, 100 input-driven attempts) remains Phase 8's job.

## 8. Phase 4 acceptance — status

- Death recap shows the true killer, damage source, floor and one
  cause-tied tip for every death cause (combat, trap, exploder, boss,
  shrine) — proven in integration §K. ✓
- Daily run: same UTC date ⇒ same seed ⇒ same dungeon; daily-best
  recorded in meta — §B. ✓
- Seeded runs reproduce the same dungeon — §C. ✓
- Unidentified relics hide identity until picked up; identification
  reveals the true relic on descend — §§E–F. ✓
- ≥1 shrine and ≥1 vault reachable per campaign (8/8 seeded
  campaigns) with stated costs/effects; both optional — §§D–E. ✓
- HUD objective line always states the current floor goal — §I. ✓
- Pacing: relief gap ≤ 4, relic-source gap ≤ 3 (15-campaign audit) — §H. ✓
- ≥1 achievement-gated starting boon unlockable by play and
  selectable on a later run (5 boons); unlocks visible in meta — §J. ✓
- R-1: blast-killed elite drops its relic; blast-killed boss descends
  (floors 5/10/15/20) or wins (floor 25); follow-on guard 40/40 +
  0 wall potions — §L. ✓
- R-2: bounded seeded sweep reported per class/difficulty with both
  bot policies documented; no test types merged — §7. ✓
- Full harness suite green except the spent-harness artefacts
  documented in §5 (no behaviour regression). ✓
- Seeded determinism holds with all systems on — §M. ✓

## 9. Remaining gaps (for Phase 8 / Phase 7, not hidden)

1. **`damageEnemy` (bomb) path unchanged** (documented Phase 3
   decision): a bomb killing a splitter spawns no children and a bomb
   killing a wisp triggers no explosion. Phase 8 must decide whether
   to unify the bomb and blast kill paths. (Coordinator decision (c).)
2. **Cursed relics in unidentified pools** (WS-3 §6.2): a cursed
   relic granted by the Shrine of the Nameless or a vault applies its
   downside at grant while its identity is hidden; the curse is
   revealed on descend. Disclosed as unknown, kept as-is.
3. **WS-2 midnight-crossing daily edge** (documented in the WS-2
   spec/harness): kept as-is.
4. **Save shape (Phase 7):** `serializeRun()` / `restoreRun()` do
   not persist `shrines`, `vaults`, `fountains` or `lastReliefFloor`
   (fixed `SERIAL_VERSION = 1` field list). A suspended run restored
   mid-floor loses its fountain/shrine/vault state and the run's
   relief position. Proven as a boundary in integration §M5 (restore
   leaves them at boot defaults, no throw). `player.unidentifiedRelics`
   and the new `runStats` fields DO persist (integration §O1).
5. **Phase 3 WS-harness staleness (§5.1):** the five Phase 3 WS
   harnesses carry stale anchors / negative controls against the
   current tree; they were already failing identically on the base
   commit (except the +1 WS-4 anchor from WS-1 §4a and the WS-5 R2
   improvement). They are superseded by `mc-phase3-integration`
   (84/84) and `mc-phase4-integration` (90/90); nobody has fixed
   their anchors, and doing so is out of scope for this integration.
6. **No real-Windows / human verification in this integration:**
   the game has not been run on a real Windows machine or played by
   a human as part of Phase 4 (same standing gap as Phase 3). The
   WS-6 spec's live check (§6.4: kill a wisp next to a low-HP boss
   on floor 5 by hand) remains a human/Electron step.

## 10. Files changed vs `af94160` (push manifest)

New modules: `src/core/daily.js`, `src/dungeon/mysteries.js`,
`src/progression/pacing.js`, `src/progression/recap.js`,
`src/progression/unlocks.js`.
New harnesses: `tests/harness/mc-phase4-ws1.cjs`,
`mc-phase4-ws2.cjs`, `mc-phase4-ws3.cjs`, `mc-phase4-ws4.cjs`,
`mc-phase4-ws5.cjs`, `mc-phase4-ws6.cjs`, `mc-phase4-balance.cjs`,
`mc-phase4-integration.cjs`.
New docs: `docs/release/PHASE4-DESIGN.md`,
`docs/release/PHASE4-PATCHES-ws1.md` … `ws6.md`,
`docs/release/PHASE4-INTEGRATION.md` (this file).
Modified: `app/index.html`, `src/combat/combat.js`,
`src/combat/enemies.js`, `src/core/achievements.js`,
`src/core/boot.js`, `src/core/serialization.js`, `src/core/state.js`,
`src/core/turn-engine.js`, `src/dungeon/features.js`,
`src/dungeon/generation.js`, `src/load-order.json`,
`src/platform/input.js`, `src/platform/persistence.js`,
`src/presentation/interface.js`, `src/presentation/renderer.js`,
`src/progression/relics.js`,
`tests/harness/mc-phase2-extraction.cjs`,
`tests/harness/mc-phase3-integration.cjs` (count updates only, §6).
