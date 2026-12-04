# PHASE 4 — PATCH SPEC: WS-6 (R-1 explosion-kill pipeline fix; R-2 balance sweep)

Coordinator applies this spec at integration. **Do not edit the new WS-6
files to apply it** — the patch below touches one shared file only
(`src/combat/enemies.js`). All inserted code follows the existing guarded
style (`typeof ... === "function"` where the pierce kill already guards).

New files (already written, tested, uncommitted in the worktree):
- Tests: `tests/harness/mc-phase4-ws6.cjs` (R-1 proofs, patch applied
  in-memory from §1 below) and `tests/harness/mc-phase4-balance.cjs`
  (R-2 sweep, same patch applied in-memory). No new game module — this
  WS is patches + harness only, per `docs/release/PHASE4-DESIGN.md` §2.

Frozen design: `docs/release/PHASE4-DESIGN.md` §5 (R-1 blast-kill fix,
R-2 balance sweep). Map: `~/workspace/scratch-mc-phase4/PHASE4-MAP.md`
§2.6 (`onEnemyDeath`), §2.7 (Phase 3 corner table), §2.4 (pierce kill
`combat.js:57-82`), §3.4 (`onBossKilled`), §3.5 (`descend`), §9
(harness pattern).

## §0. Load order / markup (nothing to register)

No new module, no load-order change, no `app/index.html` change.
`src/load-order.json` and the script tags are untouched.

## §1. `src/combat/enemies.js` — R-1: blast kills run the full kill sequence

### What changes and why

Today a blast-killed enemy is removed with only `kills++` and a log
line (Phase 3 corner, map §2.7): no loot, no potion drop, no
`kill` / `eliteKill` / `bossKill` achievement events, no relic from a
blast-killed elite, and a blast-killed boss never descends / wins — the
boss is gone but `stairs` stays `null`, soft-locking the run. The fix
runs the full kill sequence **inline** in the blast branch, mirroring
the pierce kill at `combat.js:57-82`, and records a blast-killed boss
during the loop so `onBossKilled()` runs **once, after the loop**, only
while `gameState === "playing"`. It must never run inside the loop:
`onBossKilled()` → `descend()` → `genFloor()` regenerates the floor,
which would invalidate the iteration. No `onEnemyDeath` recursion —
no chain reactions, no splitter children from blast kills (unchanged).

### Anchor (exact lines, current file `src/combat/enemies.js:162-175`)

<!-- PATCH-ANCHOR: enemies.js:blast-kill -->
```js
    for(var j=enemies.length-1;j>=0;j--){
      var other = enemies[j];
      if(dist(dropX, dropY, other.x, other.y) === 1){
        other.hp -= 3;
        addFloat(other.x, other.y, "-3", "#ff9f43");
        if(other.hp <= 0){
          enemies.splice(j, 1);
          kills++;
          logMsg("The blast finishes the " + other.name + "!");
        }
      }
    }
```
<!-- /PATCH-ANCHOR -->

### Replacement (exact code — replace the anchor block with this)

<!-- PATCH-REPLACEMENT: enemies.js:blast-kill -->
```js
    var blastBoss = null;
    for(var j=enemies.length-1;j>=0;j--){
      var other = enemies[j];
      if(dist(dropX, dropY, other.x, other.y) === 1){
        other.hp -= 3;
        addFloat(other.x, other.y, "-3", "#ff9f43");
        if(other.hp <= 0){
          enemies.splice(j, 1);
          kills++;
          // Phase 4 WS-6 (R-1): a blast kill runs the FULL kill sequence
          // inline — the same rewards the pierce kill pays
          // (combat.js:57-82) — but NEVER recurses into onEnemyDeath:
          // no chain reactions, no splitter children from blast kills.
          var bLoot = Math.round(rnd(2,9) * goldMult() * getGoldMult());
          gold += bLoot;
          if(typeof bumpStat === "function") bumpStat("goldEarned", bLoot);
          if(typeof fireAchievementEvent === "function") fireAchievementEvent("kill");
          logMsg("The blast finishes the " + other.name + "! (+" + bLoot + " gold)");
          if(other.elite){
            if(typeof onEliteKilled === "function") onEliteKilled(other);
            if(typeof bumpStat === "function") bumpStat("eliteKills", 1);
            if(typeof fireAchievementEvent === "function") fireAchievementEvent("eliteKill");
          }
          if(!other.boss && RNG.next() < 0.35 * potionDropMult() && !itemAt(other.x, other.y)){
            items.push({kind:"potion", x:other.x, y:other.y});
            logMsg("The " + other.name + " dropped a potion!");
          }
          if(other.boss){
            if(typeof bumpStat === "function") bumpStat("bossesSlain", 1);
            if(typeof fireAchievementEvent === "function") fireAchievementEvent("bossKill");
            blastBoss = other;
          }
        }
      }
    }
    // A blast-killed boss is recorded during the loop and handled ONCE,
    // AFTER it: onBossKilled() -> descend() regenerates the floor, so it
    // must never run inside the iteration. Only while still playing, so
    // a hero killed by the same blast does not also descend / win.
    if(blastBoss && gameState === "playing" && typeof onBossKilled === "function") onBossKilled();
```
<!-- /PATCH-REPLACEMENT -->

Notes on the replacement (why each line is as it is):

- Loot formula is the pierce/main-kill formula verbatim:
  `Math.round(rnd(2,9) * goldMult() * getGoldMult())` — difficulty gold
  × relic gold. `goldMult()` / `getGoldMult()` / `potionDropMult()` are
  called unguarded, exactly as the main kill block does (`combat.js:105,
  117`); they are always defined in the full build.
- Potion drop mirrors the main kill block (`combat.js:117-120`): 35% ×
  `potionDropMult()`, never for a boss, never when an item already sits
  on the victim's tile. The drop goes on the **victim's own tile**
  (`other.x, other.y`), which is free (the victim was just spliced).
  The `RNG.next()` roll is short-circuited for bosses, so boss blast
  kills do not consume the stream — same as the main kill block.
- Elite hook order mirrors the main kill block: `onEliteKilled(e)`
  (relic + bonus gold) first, then `bumpStat("eliteKills")`, then the
  `"eliteKill"` event.
- Boss hook mirrors the main kill block except for the descend/win:
  `bumpStat("bossesSlain")` + `"bossKill"` event fire inside the loop
  (they only touch stats/achievements), while `onBossKilled()` — the
  only call that regenerates the floor — is deferred to after the loop
  via `blastBoss`. Only one boss exists per floor, so recording the
  last one is sufficient.
- The hero-damage line above the loop (`enemyDamagePlayer(e, 4, ...)`)
  is unchanged and still runs before the loop: a hero killed by the
  blast sets `gameState` to `"dead"` first, so the post-loop
  `gameState === "playing"` guard blocks `onBossKilled()` and a
  same-blast boss kill can never also descend / win.

## §2. `src/combat/enemies.js` — file header: globals-used list

Anchor (exact lines, current file, lines 8-13):
```js
 * Globals used: floorNum, RNG, rnd, choice, enemies, player, dist,
 *   freeTile, enemyDamagePlayer, logMsg, addFloat
```
Replace with:
```js
 * Globals used: floorNum, RNG, rnd, choice, enemies, player, dist,
 *   freeTile, enemyDamagePlayer, logMsg, addFloat, gold, kills, items,
 *   gameState, goldMult, getGoldMult, potionDropMult, itemAt, bumpStat,
 *   fireAchievementEvent, onEliteKilled, onBossKilled
```
(The old list already omitted `kills`, which the blast branch used
before this patch; the new list is complete for the patched function.)

## §3. Deliberately NOT changed

- **`damageEnemy()` (bomb path, `src/dungeon/features.js:189-235`) is
  NOT changed.** Its no-`onEnemyDeath` behavior was a documented Phase 3
  decision (map §2.8): a bomb killing a splitter spawns no children
  and a bomb killing a wisp triggers no explosion. That asymmetry
  (bomb kills pay full loot/elite/boss hooks, but never trigger death
  effects) stands. Recorded here as a **known limitation for Phase 8**:
  the bomb path and the blast path still route kills through different
  code, and Phase 8 must decide whether to unify them.
- **No `onEnemyDeath` recursion.** A blast-killed wisp does not
  explode, and a blast-killed splitter spawns no children. Unchanged
  from Phase 3; proven by harness checks R1-NOCHAIN / R1-NOSPLIT.
- **No Acolyte heal-on-kill, no lifesteal, no `sfx.kill()` in the blast
  branch.** The frozen R-1 sequence lists splice, kills, scaled loot,
  `goldEarned`, `kill` event, potion chance, elite hook, boss hook —
  nothing else. The pierce kill (the mirror) has none of those three
  either. The wisp's own main-kill block still pays its own loot /
  heal as before.
- **No other file is touched.** `combat.js`, `turn-engine.js`,
  `features.js`, `state.js`, `load-order.json`, `index.html` are all
  unchanged by this spec.

## §4. Known follow-on (NOT part of R-1 — coordinator decision)

Measured while proving R-1 (harness probe, 40 seeds, floor-5
blast-boss-kill descend): after `onEnemyDeath` returns to
`playerAttack`'s **main** kill block (`combat.js:92-127`), the block
continues on the NEW floor — the post-pierce guard (`combat.js:85-86`)
only protects the pierce path, not the main path. The wisp's own
potion drop (`combat.js:117-120`) then uses the wisp's OLD-floor
coordinates (`dropX/dropY`) against the new floor: in **4 of 40 seeds
(10%)** the dropped potion landed on a **wall tile** of the new floor
(an unreachable bonus potion; `validateFloor`'s no-item-on-walls
invariant is violated after the fact — no crash, no soft-lock, no
progression impact). Loot / stats / events in the continued block are
unaffected.

Candidate guard (for the coordinator to approve or reject — **do not
apply silently**): in the main kill block, immediately after the
`onEnemyDeath(e, dropX, dropY)` call, return early when the floor
changed, mirroring the post-pierce guard:

```js
    if(typeof onEnemyDeath === "function") onEnemyDeath(e, dropX, dropY);
    // A blast boss-kill may have descended / won inside onEnemyDeath:
    // the floor (and the original coordinates) are gone — nothing
    // further to process here. (Mirrors the post-pierce guard above.)
    if(floorNum !== floorAtStart || gameState !== "playing") return;
```

Note the trade-off: this also skips the wisp's own loot when the hero
died to the same blast (today the dead hero's wisp kill still pays
loot — pre-existing behavior the guard would change). A narrower
alternative is to guard only the potion-drop line with
`floorNum === floorAtStart`. Either way it is a `combat.js` change
outside the frozen R-1 scope, so it needs its own decision; the R-1
harness records the wall-potion count as a measurement
(`R1-FOLLOWON` in `mc-phase4-ws6.cjs`), not a failure.

## §5. R-2 balance sweep — `tests/harness/mc-phase4-balance.cjs`

No patch; the harness applies the §1 patch in-memory (same extraction
as `mc-phase4-ws6.cjs`) so the sweep measures the game **with** the
R-1 fix. 4 classes × 3 difficulties × 25 seeds (seeds 1–25, same set
in every cell) = **300 seeded bot runs**, turn cap **600** per run
(2.4× the Loop 3 250-turn cap; a 5,000-turn probe showed more turns do
not change the outcome — see §6).

Bot policy (documented, frozen): the harness `drive()` policy — drink
when `hp < 20` and potions remain, else step toward the first open
direction in order right/down/left/up — **plus sane boss targeting**:
attack an adjacent boss before other targets (the Loop 3 stall
lesson). One `dispatchAction` per turn; a run ends `won`, `dead`, or
`stalled` (turn cap reached while still playing).

Reported per class × difficulty (never merged across test types):
attempts, wins, mean floors reached, death-cause distribution
(classified from the killing log line), mean distinct tiles visited,
mean turns. These are **seeded-bot measurements only** — the bot
policy and seeds are recorded with the numbers, and no verdict or
retune follows from them. Full Phase 8 verification (10,000
generation cases, 2,000 sims, 100 input-driven attempts) remains
Phase 8's job.

## §6. Verification after applying

1. `node tests/harness/mc-phase4-ws6.cjs` — R-1 proofs green
   (patched in-memory from §1; includes a negative control proving the
   unpatched code still soft-locks on a blast boss kill).
2. `node tests/harness/mc-phase4-balance.cjs` — 300-run sweep
   completes; per-cell table printed.
3. Full suite stays green: `mc-baseline`, `mc-phase1-defects`,
   `mc-phase2-extraction`, `mc-phase3-integration`,
   `mc-phase3-ws1..6`, `mc-ws1-pathfinding-rng`,
   `mc-ws4-regression`, `mc-ws5-presentation`,
   `loop2-gamepad-harness`.
4. Boot the game, kill a wisp next to a low-HP boss on floor 5 → the
   boss's death descends to floor 6 (or wins on floor 25) — by hand,
   once, after integration.
5. §4 follow-on: coordinator decides on the candidate guard (or the
   narrower potion-only guard) before calling R-1 closed.
