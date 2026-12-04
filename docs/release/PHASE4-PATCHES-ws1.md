# PHASE 4 — PATCH SPEC: WS-1 (Death recap + competence feedback)

Coordinator applies this spec at integration. **Do not edit the new WS-1
file to apply it** — the patches below touch shared files only. All
inserted tracking code is guarded with `typeof ... === "function"` /
`typeof ... !== "undefined"` so the game still boots if the WS-1 module
failed to load. Tracking adds no RNG draws and no logic changes to
existing behavior: it only accumulates counters and records the last
damage source.

New file (already written, tested, uncommitted in the worktree):
- `src/progression/recap.js` — `DEATH_CAUSES`, `trapDisplayName`,
  `causeFromSource`, `buildBuildSummary`, `buildDeathRecap`,
  `deathRecapText`, `buildCompetenceLine`, `personalBestsLine`.
  Pure helpers; no RNG, no writes except reading globals.
- Tests: `tests/harness/mc-phase4-ws1.cjs` (see counts in the harness
  header; run with `node tests/harness/mc-phase4-ws1.cjs`).

## §0. Load order (coordinator registers — WS-1 does NOT edit these files)

### §0a. `src/load-order.json` — insert by relative position

| Module | Insert immediately AFTER |
|---|---|
| `src/progression/recap.js` | `src/core/serialization.js` |

(recap.js reads `runStats` from serialization.js and is called by
`showEnd` in interface.js, which loads after it. Its function
declarations hoist across the shared script scope, so the tracking
hooks in combat.js / features.js / turn-engine.js may call
`trapDisplayName` at runtime regardless of relative position.)

Anchor (current file):
```json
    "src/core/serialization.js",
    "src/presentation/interface.js",
```
Replace with:
```json
    "src/core/serialization.js",
    "src/progression/recap.js",
    "src/presentation/interface.js",
```

### §0b. `app/index.html` — matching `<script>` tag, same relative order

Anchor (current file):
```html
<script src="../src/core/serialization.js"></script>
<script src="../src/presentation/interface.js"></script>
```
Insert between them:
```html
<script src="../src/progression/recap.js"></script>
```

### §0c. `app/index.html` — end-screen recap markup (§5)

Anchor (lines 149–151, current file):
```html
      <div id="runSummaryLine"></div>
      <div id="newAchievementsLine"></div>
      <button class="bigbtn" id="againBtn">New Run</button>
```
Replace with:
```html
      <div id="runSummaryLine"></div>
      <div id="newAchievementsLine"></div>
      <div id="deathRecapLine"></div>
      <div id="competenceLine"></div>
      <div id="personalBestsLine"></div>
      <button class="bigbtn" id="againBtn">New Run</button>
```

## §1. `src/core/achievements.js` — new runStats fields (definition 1 of 2)

Anchor (exact lines, `newRunStats()`):
```js
    turns:0, classId:"knight", difficultyId:"wanderer", seed:0,
    nightmareWins:0,
    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 }
```
Replace with:
```js
    turns:0, classId:"knight", difficultyId:"wanderer", seed:0,
    nightmareWins:0,
    damageDealt:0, damageTaken:0, dodges:0, overheal:0,
    lastDamageSource:null,
    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 }
```

## §2. `src/core/serialization.js` — new runStats fields (definition 2 of 2, fallback literal)

Anchor (exact lines, `resetRunStats()` fallback):
```js
    seed:0, nightmareWins:0,
    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 } };
```
Replace with:
```js
    seed:0, nightmareWins:0,
    damageDealt:0, damageTaken:0, dodges:0, overheal:0,
    lastDamageSource:null,
    classWins:{ knight:0, rogue:0, acolyte:0, ranger:0 } };
```

Notes:
- `lastDamageSource` is an object, not a number, so `bumpStat()` (which
  no-ops for non-numeric fields) cannot set it: the tracking hooks
  below assign it directly, guarded by `typeof runStats !== "undefined"`.
- The four numeric counters flow through `bumpStat()` like every other
  run stat. `runSummary()` deep-copies `runStats`, so the recap fields
  ride along in the summary; `recordRun()`'s whitelist does not persist
  them to `meta.runs` — the recap is built from live `runStats` on the
  end screen, never from stored runs. No schema change anywhere.

## §3. `src/combat/combat.js` — damage-dealt tracking in playerAttack

### §3a. Main target

Anchor (exact lines):
```js
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg + (isCrit ? "!" : ""), "#ffd166");
```
Replace with:
```js
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg + (isCrit ? "!" : ""), "#ffd166");
  // Phase 4 WS-1: total damage dealt (matches the float shown). Counts
  // the post-armor, post-crit damage actually applied, including
  // overkill — the same number the player sees.
  if(typeof bumpStat === "function") bumpStat("damageDealt", dmg);
```

### §3b. Pierce secondary target

Anchor (exact lines):
```js
        var pdmg = Math.max(1, Math.floor(dmg/2));
        pe.hp -= pdmg; pe.flash = 1;
```
Replace with:
```js
        var pdmg = Math.max(1, Math.floor(dmg/2));
        pe.hp -= pdmg; pe.flash = 1;
        // Phase 4 WS-1: pierce damage is damage dealt too.
        if(typeof bumpStat === "function") bumpStat("damageDealt", pdmg);
```

## §4. `src/combat/combat.js` — damage-taken / dodge / killer attribution in enemyDamagePlayer

### §4a. Signature: accept the damage-source kind

Anchor (exact line):
```js
function enemyDamagePlayer(e, dmg, label){
```
Replace with:
```js
// Phase 4 WS-1: optional 4th arg sourceKind — "enemy" (default) or
// "blast" (exploder death blast, passed by onEnemyDeath). It decides
// the death cause the recap reports; it never changes the damage.
function enemyDamagePlayer(e, dmg, label, sourceKind){
```

### §4b. Dodge branch: count the dodge

Anchor (exact lines):
```js
  if(dodgeChance > 0 && RNG.next() < dodgeChance){
    addFloat(player.x, player.y, "DODGED", "#b088d8");
    logMsg("You dodge the " + e.name + "'s attack!");
    return;
  }
  player.hp -= dmg; player.flash = 1;
```
Replace with:
```js
  if(dodgeChance > 0 && RNG.next() < dodgeChance){
    addFloat(player.x, player.y, "DODGED", "#b088d8");
    logMsg("You dodge the " + e.name + "'s attack!");
    // Phase 4 WS-1: a dodged attack deals no damage and is not
    // damage taken — it is a counted dodge.
    if(typeof bumpStat === "function") bumpStat("dodges", 1);
    return;
  }
  // Phase 4 WS-1: record who hit the player last, and how much damage
  // the player has taken. Set BEFORE the lethal check so a killing
  // blow is attributed to its source.
  if(typeof runStats !== "undefined" && runStats){
    runStats.lastDamageSource = { kind:(typeof sourceKind === "string" ? sourceKind : "enemy"),
      name:(e && e.name) || "Unknown foe", type:(e && e.type) || "",
      boss:!!(e && e.boss) };
  }
  if(typeof bumpStat === "function") bumpStat("damageTaken", dmg);
  player.hp -= dmg; player.flash = 1;
```

## §5. `src/combat/enemies.js` — exploder blast passes its source kind

Anchor (exact line, `onEnemyDeath` exploder branch):
```js
      enemyDamagePlayer(e, 4, "💥 The " + e.name + " explodes for 4!");
```
Replace with:
```js
      // Phase 4 WS-1: the blast is its own damage source — the recap
      // must say "explosion", not "combat".
      enemyDamagePlayer(e, 4, "💥 The " + e.name + " explodes for 4!", "blast");
```

## §6. `src/dungeon/features.js` — trap damage attribution in triggerTrap

Anchor (exact lines):
```js
  var dmg = trapDamage(t.kind);
  player.hp -= dmg;
```
Replace with:
```js
  var dmg = trapDamage(t.kind);
  // Phase 4 WS-1: record the trap as the last damage source, and count
  // the damage taken. Set BEFORE the lethal check so a killing trap is
  // attributed to the trap, not to an earlier enemy hit.
  if(typeof runStats !== "undefined" && runStats){
    runStats.lastDamageSource = { kind:"trap",
      name:(typeof trapDisplayName === "function") ? trapDisplayName(t.kind) : "Trap",
      type:"trap", boss:false };
  }
  if(typeof bumpStat === "function") bumpStat("damageTaken", dmg);
  player.hp -= dmg;
```

Notes for WS-3 (shrine bargain deaths):
- The recap already handles cause `"shrine"` (`recap.js` DEATH_CAUSES
  + `causeFromSource`); WS-3's shrine-payment code must record it the
  same way before any lethal check:
  `runStats.lastDamageSource = { kind:"shrine", name:<shrine name>, type:"shrine", boss:false };`
  plus `bumpStat("damageTaken", cost)` when the shrine costs HP.
- Until WS-3 lands, a shrine death cannot occur (no shrines exist in
  Phase 3), so the `"shrine"` cause is reachable only synthetically —
  proven in the WS-1 harness (§I-shrine) by seeding
  `lastDamageSource` directly. If WS-3 omits the hook, a shrine death
  would misattribute to the previous damage source; that is WS-3's
  patch to carry, not this spec's.

## §7. `src/core/turn-engine.js` — potion overheal in drinkPotion

Anchor (exact lines):
```js
  var healed = Math.min(player.maxhp - player.hp, heal);
  player.hp += healed;
```
Replace with:
```js
  var healed = Math.min(player.maxhp - player.hp, heal);
  // Phase 4 WS-1: potion healing wasted to overheal (nominal heal minus
  // HP actually restored). 0 when the full potion took effect.
  if(typeof bumpStat === "function") bumpStat("overheal", heal - healed);
  player.hp += healed;
```

## §8. `src/presentation/interface.js` — end-screen recap block in showEnd

Anchor (exact line):
```js
  document.getElementById("endScreen").classList.remove("hidden");
```
Replace with:
```js
  // Phase 4 WS-1: death recap + competence line + personal bests.
  // Every line is guarded: pre-integration (no markup yet) each
  // getElementById returns a stub/no-op, and a missing recap module
  // never breaks the end screen. The recap line shows only on death;
  // the competence and personal-bests lines show on death and on win.
  var recapLine = document.getElementById("deathRecapLine");
  if(recapLine){
    if(!win && typeof buildDeathRecap === "function" && typeof deathRecapText === "function"){
      recapLine.textContent = deathRecapText(buildDeathRecap());
    } else {
      recapLine.textContent = "";
    }
  }
  var compLine = document.getElementById("competenceLine");
  if(compLine && typeof buildCompetenceLine === "function"){
    compLine.textContent = buildCompetenceLine();
  }
  var pbLine = document.getElementById("personalBestsLine");
  if(pbLine && typeof personalBestsLine === "function"){
    pbLine.textContent = personalBestsLine();
  }
  document.getElementById("endScreen").classList.remove("hidden");
```

Notes:
- Personal bests need no schema change: `bestFloor` comes from
  `meta.totals.bestFloor`, and most-kills-in-one-run is the max of
  `meta.runs[].kills` (both already recorded by `recordRun`). `endRun`
  records the just-finished run before `showEnd` runs, so the current
  run is already included in the bests.
- `buildDeathRecap()` reads live `runStats` + globals; it is called
  after `endRun`/`recordRun` in `loseGame`, which do not clear
  `runStats`.

## §9. Known limitations (not defects)

- `damageDealt` counts `playerAttack` damage only (main target +
  pierce, per the WS-1 brief). Bomb damage (`damageEnemy`) and thorns
  retaliation are player-caused damage that is NOT counted; the recap
  never claims otherwise — it reports "damage dealt" from the tracked
  counter only.
- `damageDealt` counts the full applied damage number, including
  overkill on the killing blow — the same number the floating damage
  text shows.
- A death with no recorded damage source (no enemy/trap/blast/shrine
  ever hit the player — not reachable in Phase 3 play) reports cause
  `"unknown"` with a generic tip; it never invents a killer.
