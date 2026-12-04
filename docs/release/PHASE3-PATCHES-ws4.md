# PHASE 3 — WS-4 (Weapons & Relics) PATCH SPEC

Author: WS-4. New files (already written, tested): `src/progression/equipment.js`
(24 weapons / 6 tiers), `src/progression/relics.js` (36 relics: 32 beneficial +
4 cursed), `tests/harness/mc-phase3-ws4.cjs` (**65 checks, 65 pass, 0 fail**).
This spec contains ONLY the shared-file edits the coordinator applies at
integration. WS-4 edited no shared file directly.

**Load order (coordinator only — do NOT edit `src/load-order.json` or
`app/index.html` in this workstream):**

| # | Module | Insert after | Insert before |
|---|---|---|---|
| 1 | `src/progression/equipment.js` | `src/core/rng.js` (uses seeded `rnd`) | `src/core/state.js` |
| 2 | `src/progression/relics.js` | `src/progression/equipment.js` (uses `WEAPONS`) | `src/core/state.js` |

Both must load before `src/dungeon/generation.js`, `src/combat/combat.js`,
`src/core/turn-engine.js`, and `src/presentation/interface.js` (all consume
`WEAPONS` / `getPlayerAtk()` / `applyRelic()`). Same relative order in the
`<script src="../src/...">` tags in `app/index.html`.

**Conflict note:** §5 below touches `src/dungeon/generation.js`, which WS-1
also patches (biome hook, boss-floor stairs). The WS-4 change is confined to
the weapon-placement block quoted in §5; apply it after / merged with WS-1's
edits to the same file, do not let one patch clobber the other. WS-2 also
targets `combat.js` (crit/dodge/ranged hooks) — WS-2 must use the
`getPlayerAtk()` / `getCritChance()` / `getDodgeChance()` helpers defined in
`relics.js` (they already read WS-2's `player.classAtkBonus` /
`classCritBonus` / `classDodgeBonus` fields when set) rather than adding a
second damage path.

**Conventions used below:** each patch gives the file, the exact anchor
lines to find (verified present by harness section P1 — 11 anchors), and
the exact replacement text. All gameplay randomness stays on the seeded
`RNG` stream (`rnd` / `RNG.next()`); no `Math.random` is introduced.

---

## §1 — `src/core/config.js`: remove the 5-weapon table

`equipment.js` owns `WEAPONS` now. A leftover copy in `config.js` would
silently shadow/replace the 24-weapon table depending on load order.

Anchor (header comment line + table, lines 3 and 15–21):

```
 * Defines: COLS, ROWS, LAST_FLOOR, MIN_TILE, TILE_WALL, TILE_FLOOR, WEAPONS
```

```
var WEAPONS = [
  {name:"Rusty Sword", atk:4},
  {name:"Iron Sword", atk:6},
  {name:"Knight's Blade", atk:8},
  {name:"Rune Sword", atk:11},
  {name:"Kingsbane", atk:14}
];
```

Replace the header line with:

```
 * Defines: COLS, ROWS, LAST_FLOOR, MIN_TILE, TILE_WALL, TILE_FLOOR
 * (WEAPONS moved to src/progression/equipment.js in Phase 3, WS-4.)
```

Delete the `var WEAPONS = [...]` block entirely (no replacement).
`LAST_FLOOR` stays 5 here — WS-1's patch sets it to 25.

---

## §2 — `src/combat/combat.js`: damage via helpers + crit / lifesteal / pierce / dodge / thorns / gold

### §2a — header `Globals used` line

Anchor:

```
 * Globals used: floats, WEAPONS, player, rnd, sfx, enemies, kills, gold, RNG,
```

Replace with:

```
 * Globals used: floats, WEAPONS, player, rnd, sfx, enemies, kills, gold, RNG,
 *   getPlayerAtk, getCritChance, getDodgeChance, getLifesteal, getThorns,
 *   getGoldMult (progression/relics.js),
```

(The pre-existing continuation lines that follow — `itemAt, items,
logMsg, winGame, ... turnCount, hasLineOfSight, stepToward` — stay
exactly as they are; only the first line is replaced and the helper
line is inserted after it. If the coordinator prefers to leave the
header untouched, this sub-patch may be skipped — it is documentation
only.)

### §2b — `playerAttack`: crit, lifesteal, pierce, gold multiplier

Anchor:

```
function playerAttack(e){
  var dmg = WEAPONS[player.weaponIdx].atk + rnd(0,2);
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg, "#ffd166");
  sfx.hit();
```

Replace with:

```
function playerAttack(e){
  var isCrit = RNG.next() < getCritChance();
  var dmg = getPlayerAtk() + rnd(0,2);
  if(isCrit) dmg *= 2;
  e.hp -= dmg; e.flash = 1;
  addFloat(e.x, e.y, "-"+dmg + (isCrit ? "!" : ""), "#ffd166");
  sfx.hit();
  // WS-4 lifesteal: heal a fraction of the damage dealt, capped at max HP.
  var ls = getLifesteal();
  if(ls > 0 && player.hp < player.maxhp){
    var healed = Math.min(player.maxhp - player.hp, Math.max(1, Math.floor(dmg * ls)));
    player.hp += healed;
    addFloat(player.x, player.y, "+"+healed, "#8be08b");
  }
  // WS-4 pierce: a second enemy adjacent to the target takes half damage.
  if(WEAPONS[player.weaponIdx].special === "pierce"){
    for(var pi=0; pi<enemies.length; pi++){
      var pe = enemies[pi];
      if(pe !== e && dist(pe.x, pe.y, e.x, e.y) === 1){
        var pdmg = Math.max(1, Math.floor(dmg/2));
        pe.hp -= pdmg; pe.flash = 1;
        addFloat(pe.x, pe.y, "-"+pdmg, "#ffd166");
        logMsg("Your blow pierces through to the " + pe.name + " for " + pdmg + ".");
        if(pe.hp <= 0){
          enemies.splice(enemies.indexOf(pe),1);
          kills++;
          var ploot = Math.round(rnd(2,9) * getGoldMult());
          gold += ploot;
          logMsg("You slew the " + pe.name + "! (+" + ploot + " gold)");
          if(pe.boss){ winGame(); }
        }
        break;
      }
    }
  }
```

Anchor (kill-loot lines inside the same function):

```
    var loot = rnd(2,9);
    gold += loot;
```

Replace with:

```
    var loot = Math.round(rnd(2,9) * getGoldMult());
    gold += loot;
```

Anchor (non-kill hit log line inside the same function):

```
    logMsg("You hit the " + e.name + " for " + dmg + ". (" + e.hp + "/" + e.maxhp + " HP left)");
```

Replace with:

```
    logMsg((isCrit ? "Critical hit! " : "") + "You hit the " + e.name + " for " + dmg + ". (" + e.hp + "/" + e.maxhp + " HP left)");
```

### §2c — `enemyDamagePlayer`: dodge, then thorns retaliation

Anchor:

```
function enemyDamagePlayer(e, dmg, label){
  player.hp -= dmg; player.flash = 1;
  addFloat(player.x, player.y, "-"+dmg, "#ff6b4a");
  sfx.hurt();
  logMsg(label || (e.name + " hits you for " + dmg + "."));
  if(player.hp <= 0){ player.hp = 0; loseGame(); }
```

Replace with:

```
function enemyDamagePlayer(e, dmg, label){
  // WS-4 dodge: the hit misses entirely (also dodges telegraphed boss hits).
  if(RNG.next() < getDodgeChance()){
    addFloat(player.x, player.y, "Dodged!", "#8be08b");
    logMsg("You dodge the " + e.name + "'s attack!");
    return;
  }
  player.hp -= dmg; player.flash = 1;
  addFloat(player.x, player.y, "-"+dmg, "#ff6b4a");
  sfx.hurt();
  logMsg(label || (e.name + " hits you for " + dmg + "."));
  // WS-4 thorns: retaliation can never land the killing blow (attacker
  // is left at 1 HP); the playerAttack kill path owns kill rewards.
  var th = getThorns();
  if(e && th > 0 && e.hp > 1){
    var thDmg = Math.min(th, e.hp - 1);
    e.hp -= thDmg; e.flash = 1;
    addFloat(e.x, e.y, "-"+thDmg, "#c77dff");
    logMsg("Thorns strike the " + e.name + " for " + thDmg + ".");
  }
  if(player.hp <= 0){ player.hp = 0; loseGame(); }
```

---

## §3 — `src/core/turn-engine.js`: relic pickup, weapon pickup, gold, potions, reach

### §3a — header `Uses` line

Anchor:

```
 *   totalPotionsDrunk, WEAPONS, LAST_FLOOR (config.js), audio, sfx
```

Replace with:

```
 *   totalPotionsDrunk, WEAPONS, LAST_FLOOR (config.js), audio, sfx,
 *   getPlayerAtk, getGoldMult, applyRelic (progression/relics.js)
```

(Documentation only; skippable like §2a.)

### §3b — `tryMove`: reach attack

Anchor:

```
  var e = enemyAt(nx, ny);
  if(e){ playerAttack(e); endTurn(); return; }
```

Insert immediately after it:

```
  // WS-4 reach: a reach weapon strikes an enemy two tiles away in the
  // stepped direction (through a floor tile) instead of moving.
  if(WEAPONS[player.weaponIdx].special === "reach" && isFloor(nx, ny)){
    var re = enemyAt(nx + dx, ny + dy);
    if(re){ playerAttack(re); endTurn(); return; }
  }
```

### §3c — `tryMove`: weapon + relic + gold pickup

Anchor:

```
    if(it.kind === "gold"){ gold += it.amt; sfx.pickup(); logMsg("Picked up " + it.amt + " gold."); }
    if(it.kind === "potion"){ player.potions++; sfx.pickup(); logMsg("Picked up a potion. (Q to drink)"); }
    if(it.kind === "weapon"){ player.weaponIdx = it.idx; sfx.weapon(); logMsg("Found the " + WEAPONS[it.idx].name + "! Attack is now " + WEAPONS[it.idx].atk + "."); }
```

Replace with:

```
    if(it.kind === "gold"){ var gAmt = Math.round(it.amt * getGoldMult()); gold += gAmt; sfx.pickup(); logMsg("Picked up " + gAmt + " gold."); }
    if(it.kind === "potion"){ player.potions++; sfx.pickup(); logMsg("Picked up a potion. (Q to drink)"); }
    if(it.kind === "weapon"){ player.weaponIdx = it.idx; sfx.weapon(); logMsg("Found the " + WEAPONS[it.idx].name + "! Attack is now " + getPlayerAtk() + "."); }
    if(it.kind === "relic"){ var relicResult = applyRelic(player, it.relicId); if(relicResult.ok){ sfx.pickup(); } }
```

Relic items are placed by WS-5 (elites / bosses / secret rooms / merchant)
as `{kind:"relic", x, y, relicId:"<id>"}`; `applyRelic` itself logs the
pickup and the cap-swap retirement. `it.relicId` must be a valid `RELICS`
id — `applyRelic` fails cleanly (`{ok:false}`) on an unknown id.

### §3d — `drinkPotion`: potion bonus

Anchor:

```
  var heal = 16;
```

Replace with:

```
  var heal = 16 + (player.potionBonus || 0);
```

(The `healed = Math.min(player.maxhp - player.hp, heal)` line below it is
unchanged, so the G03 actual-heal reporting still holds.)

---

## §4 — `src/core/state.js`: `player.relics` + consumables + effect fields in `resetRun`

Anchor:

```
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
```

Replace with:

```
  // WS-4: relic/effect fields (relics.js ensureRelicFields() defaults them
  // on any player object, but resetRun owns the canonical fresh-run shape)
  // + consumables (WS-5: bomb/bandage/smoke counts, keys B/N/V).
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0,
    relics:[], bonusMaxHp:0, bonusAtk:0, potionBonus:0, goldMult:1,
    critChance:0, dodgeChance:0, lifesteal:0, thorns:0,
    consumables:{bomb:0, bandage:0, smoke:0} };
```

No other `state.js` change. (WS-2's class fields, if any, are added by the
WS-2 patch to this same literal — merge, don't overwrite.)

---

## §5 — `src/dungeon/generation.js`: weapon-due uses `weaponIdxForFloor` (WS-1 overlap — see header note)

Anchor:

```
  if(floorNum < LAST_FLOOR && player.weaponIdx < WEAPONS.length-1){
    genWeaponDueIdx = player.weaponIdx+1;
    var wp = placeEssential(2);
    if(wp) items.push({kind:"weapon", x:wp.x, y:wp.y, idx:player.weaponIdx+1});
  }
```

Replace with:

```
  if(floorNum < LAST_FLOOR && player.weaponIdx < WEAPONS.length-1){
    // WS-4: the due weapon is the next-tier pick for this floor (seeded
    // rnd within the tier the floor band unlocks), clamped strictly above
    // the current weapon so progression is monotonic — a player who
    // skipped a pickup is never owed a downgrade. validateFloor()'s
    // weapon-due check (genWeaponDueIdx) is unchanged and still green.
    genWeaponDueIdx = weaponIdxForFloor(floorNum);
    if(genWeaponDueIdx <= player.weaponIdx) genWeaponDueIdx = player.weaponIdx + 1;
    var wp = placeEssential(2);
    if(wp) items.push({kind:"weapon", x:wp.x, y:wp.y, idx:genWeaponDueIdx});
  }
```

Semantics of `weaponIdxForFloor(f)` (defined in `equipment.js`, tested in
the harness): tier 1 is the starting tier; floors 1–5 unlock tier 2,
6–10 tier 3, 11–15 tier 4, 16–20 tier 5, 21–25 tier 6; the pick is a
seeded-`rnd` index inside that tier. Tier-1 weapons 1–3 (indices 1–3)
are therefore not placed by `genFloorAttempt()`; they are the class
starting-weapon pool (WS-2) and merchant stock (WS-5).

---

## §6 — Optional (recommended): `src/presentation/interface.js` HUD attack display

Not required for correctness — `WEAPONS[player.weaponIdx].atk` stays valid —
but the HUD should show the relic/class-boosted attack, not base weapon atk.

Anchor:

```
  document.getElementById("atkNum").textContent = WEAPONS[player.weaponIdx].atk;
```

Replace with:

```
  document.getElementById("atkNum").textContent = getPlayerAtk();
```

---

## Verification after applying

1. `node tests/harness/mc-phase3-ws4.cjs` — must still pass (65 checks).
   Note: harness section D1's snapshot tolerates the pre-patch absence of
   `player.relics`; after §4 is applied, `relics` is a real field and the
   same checks pass unchanged.
2. Existing harnesses `mc-baseline`, `mc-phase1-defects`,
   `mc-phase2-extraction` must stay green (no Phase 1/2 behaviour changed
   except where the design doc requires it: weapon table move, damage
   helpers, pickup handling).
3. Spot-check in a seeded run: pick up the floor-1 weapon (attack shown
   is the tier-2 weapon's atk), pick up a relic item (WS-5 placement),
   confirm `player.relics` grows and the 9th pickup retires the oldest
   with a log line.
