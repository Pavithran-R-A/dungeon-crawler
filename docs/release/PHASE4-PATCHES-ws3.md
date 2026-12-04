# Phase 4 Patch Spec — WS-3 Mysteries (shrines, vaults, lore, unidentified relics)

**Workstream:** WS-3 (curiosity + risk/reward). **Branch:** `mc-phase4-ws3`.
**New files (written by WS-3, no coordinator edit needed):**
`src/dungeon/mysteries.js`, `tests/harness/mc-phase4-ws3.cjs`.
**Applies to:** the Phase 3 tree at `af94160` (the `mc-phase4` base).
**How to apply:** each section gives the file, the exact anchor lines
(verbatim from the base tree — verify with `grep -n` before editing),
and the exact code to insert or replace. Insertions are `typeof`-guarded
where the callee lives in the new module, so a partial boot cannot throw.

**Load order (coordinator registers; WS-3 never edits these files):**
add `src/dungeon/mysteries.js` after `src/dungeon/features.js` and
before `src/combat/enemies.js` in `src/load-order.json`, and mirror it
with a `<script src="../src/dungeon/mysteries.js"></script>` tag in
`app/index.html` between the `features.js` and `enemies.js` tags.
Rationale: the module needs `features.js` (`makeElite`, `trapAt`,
`merchantAt`) and only *calls* `enemies.js` (`makeEnemy`,
`pickSpawnType`) at run time, behind `typeof` guards.

**No `interface.js` change.** Shrine offers, bargain results, lore
lines and identifications are all delivered through the existing log
(`logMsg`, capped at 4 entries, newest first). No new HUD element is
needed. (Follow-up, not in this spec: a renderer glyph for shrines /
vault relics so the player can see them on the board before the
adjacency log fires; see §6.)

**Shrine table (frozen by this spec, coordinator confirms at
integration):** exactly 3 types, all in `SHRINES` in mysteries.js.
Effects use existing player fields only — no new effect mechanics.

| id | name | cost (stated) | effect (stated) |
|---|---|---|---|
| `ember-shrine` | Ember Shrine | 10 gold | +2 attack (`bonusAtk`) |
| `blood-shrine` | Blood Shrine | 8 max HP | +10% lifesteal (`lifesteal`) |
| `nameless-shrine` | Shrine of the Nameless | 1 potion | a strange, unidentified relic (via `grantRelic("shrine", {unidentified:true})`) |

**No deceptive patterns:** every cost/effect is logged when the hero
is adjacent, before the player commits; stepping on pays exactly the
stated cost; walking away (or being unable to pay) costs nothing; the
vault's reward is a visible ground item and its price is a visible
elite guard. A cursed relic granted unidentified applies its downside
at grant, like every unidentified grant — the player is told the relic
is unknown before accepting, and the identity (including any curse) is
revealed on the next descend. Unidentified grants come ONLY from
shrines/vaults: merchant and elite grants call `grantRelic` with no
options and reveal immediately, unchanged.

---

## §0. Overview of the shared-file edits

| § | File | Change |
|---|---|---|
| 1 | `src/dungeon/generation.js` | Reset `shrines`/`vaults` per floor attempt; call `placeShrines`/`placeVaults` in the feature-hook phase |
| 2 | `src/progression/relics.js` | `ensureRelicFields` defaults `player.unidentifiedRelics`; `applyRelic(p, id, opts)` gains `hideIdentity`; `grantRelic(source, opts)` gains `{unidentified:true}`; new `identifyRelics()` |
| 3 | `src/core/turn-engine.js` | `tryMove`: shrine step-on + adjacency offer + vault-relic pickup identity + secret-room lore hook; `descend`: identify + spawn-adjacent offer |
| 4 | `src/core/achievements.js` | `newRunStats()` + `mergeStats` runKeys gain `loreFound:0` |
| 5 | `src/core/serialization.js` | `resetRunStats()` fallback literal gains `loreFound:0` |

---

## §1. `src/dungeon/generation.js` — shrine/vault placement hooks

### §1a. Reset floor-scoped shrine/vault state per attempt

**Anchor** (`generation.js:121`):
```js
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
```

**Replace with:**
```js
  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }
  // Phase 4 WS-3: shrine/vault state is floor-scoped like traps.
  if(typeof shrines !== "undefined") shrines = [];
  if(typeof vaults !== "undefined") vaults = [];
```

### §1b. Call the placement hooks in the feature-hook phase

**Anchor** (`generation.js:272-276`):
```js
  if(typeof placeTraps === "function") placeTraps(grid, rooms, floorNum);
  if(typeof placeSecretRoom === "function") placeSecretRoom(rooms, floorNum);
  if(typeof placeElites === "function") placeElites(floorNum);
  if(typeof placeMerchant === "function") placeMerchant(rooms, floorNum);
  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);
}
```

**Replace with:**
```js
  if(typeof placeTraps === "function") placeTraps(grid, rooms, floorNum);
  if(typeof placeSecretRoom === "function") placeSecretRoom(rooms, floorNum);
  if(typeof placeElites === "function") placeElites(floorNum);
  if(typeof placeMerchant === "function") placeMerchant(rooms, floorNum);
  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);
  // Phase 4 WS-3: shrines (0-1/floor, 50%) and vault rooms (0-1/floor,
  // ~35%). Both only use free floor tiles, so validateFloor() stays green.
  if(typeof placeShrines === "function") placeShrines(grid, rooms, floorNum);
  if(typeof placeVaults === "function") placeVaults(grid, rooms, floorNum);
}
```

---

## §2. `src/progression/relics.js` — unidentified relics

### §2a. Default the new carried field

**Anchor** (`relics.js:57-58`):
```js
  if(!p.relics) p.relics = [];
  return p;
```

**Replace with:**
```js
  if(!p.relics) p.relics = [];
  if(!p.unidentifiedRelics) p.unidentifiedRelics = [];
  return p;
```

### §2b. `applyRelic` gains an identity-hiding option

**Anchor** (`relics.js:158-179`, the whole function):
```js
function applyRelic(p, id){
  ensureRelicFields(p);
  var relic = getRelic(id);
  if(!relic) return {ok:false, reason:"unknown relic: " + id};
  relic.apply(p);
  p.relics.push(id);
  var removed = null;
  if(p.relics.length > RELIC_MAX){
    removed = p.relics.shift();
    if(typeof logMsg === "function") logMsg("Your " + (getRelic(removed) ? getRelic(removed).name : removed) + " fades away to make room for the " + relic.name + ".");
  }
  if(typeof logMsg === "function") logMsg((relic.cursed ? "😈 Cursed relic! " : "") + "You gain the " + relic.name + " — " + relic.desc);
  return {ok:true, removed:removed};
}
```

**Replace with:**
```js
function applyRelic(p, id, opts){
  ensureRelicFields(p);
  var hideIdentity = !!(opts && opts.hideIdentity);
  var relic = getRelic(id);
  if(!relic) return {ok:false, reason:"unknown relic: " + id};
  relic.apply(p);
  p.relics.push(id);
  if(hideIdentity) p.unidentifiedRelics.push(id);
  var removed = null;
  if(p.relics.length > RELIC_MAX){
    removed = p.relics.shift();
    var retiredIdx = p.unidentifiedRelics.indexOf(removed);
    if(retiredIdx !== -1) p.unidentifiedRelics.splice(retiredIdx, 1);
    if(typeof logMsg === "function"){
      if(hideIdentity) logMsg("An old relic fades away to make room for the strange relic.");
      else logMsg("Your " + (getRelic(removed) ? getRelic(removed).name : removed) + " fades away to make room for the " + relic.name + ".");
    }
  }
  if(typeof logMsg === "function"){
    if(hideIdentity) logMsg("You gain a strange, unidentified relic. Its true nature is hidden until you descend.");
    else logMsg((relic.cursed ? "😈 Cursed relic! " : "") + "You gain the " + relic.name + " — " + relic.desc);
  }
  return {ok:true, removed:removed};
}
```

Notes: effects apply exactly as before (including a cursed relic's
downside); only the log hides the identity, and the id is tracked in
`player.unidentifiedRelics` until `identifyRelics()` reveals it. A
retired unidentified relic leaves the tracking list with it, so it can
never be "identified" after it has faded. Callers that pass no `opts`
behave byte-for-byte as before.

### §2c. `grantRelic` gains the unidentified option

**Anchor** (`relics.js:182`):
```js
function grantRelic(source){
```

**Replace with:**
```js
function grantRelic(source, opts){
```

**Anchor** (`relics.js:192`):
```js
    var result = applyRelic(player, relic.id);
```

**Replace with:**
```js
    var result = applyRelic(player, relic.id, (opts && opts.unidentified) ? {hideIdentity:true} : undefined);
```

Caller contract (unchanged otherwise): `grantRelic` still returns the
granted relic object, or `null`. **Callers that pass
`{unidentified:true}` must NOT log `relic.name`/`relic.desc`** — the
hiding lives in `applyRelic`'s log, and a caller that names the relic
would leak the identity. `mysteries.js` (`useShrine`) logs only the
generic line. Merchant (`economy.js`) and elite (`features.js`
`onEliteKilled`) call `grantRelic` with no options and reveal
immediately, unchanged.

### §2d. New `identifyRelics()` — reveal all carried unidentified relics

**Anchor** (`relics.js:193-197`, end of `grantRelic`):
```js
    return relic;
  }catch(e){ return null; }
}
```

**Insert after it:**
```js
// Reveal every carried unidentified relic at once: logs each true
// name/desc and clears the tracking list. Called from descend()
// (turn-engine.js patch §3d). Returns how many were identified.
// Never throws.
function identifyRelics(){
  try{
    if(typeof player === "undefined" || !player) return 0;
    ensureRelicFields(player);
    var ids = (player.unidentifiedRelics || []).slice();
    if(!ids.length) return 0;
    player.unidentifiedRelics = [];
    ids.forEach(function(id){
      var relic = getRelic(id);
      if(typeof logMsg === "function"){
        if(relic) logMsg("🔍 The strange relic reveals itself: " + relic.name + " — " + relic.desc);
        else logMsg("🔍 A strange relic crumbles to dust before it can be identified.");
      }
    });
    return ids.length;
  }catch(e){ return 0; }
}
```

---

## §3. `src/core/turn-engine.js` — shrine interaction, vault pickup, lore, identification

### §3a. `tryMove`: step onto a shrine

**Anchor** (`turn-engine.js:57`):
```js
  // WS-5: traps trigger on step (after pickup, before stairs); a lethal
```

**Insert before it:**
```js
  // Phase 4 WS-3: stepping onto a shrine pays its stated cost and grants
  // its stated effect (once, then spent); an unaffordable shrine costs
  // nothing and stays unspent.
  if(typeof stepOnShrine === "function") stepOnShrine(nx, ny);
```

### §3b. `tryMove`: vault relic pickup hides its identity

**Anchor** (`turn-engine.js:53`, the relic-pickup line):
```js
    if(it.kind === "relic"){ var relic = (typeof getRelic === "function") ? getRelic(it.relicId) : null; var relicResult = applyRelic(player, it.relicId); if(relicResult.ok){ sfx.pickup(); if(typeof bumpStat === "function"){ bumpStat("relicsFound", 1); if(relic && relic.cursed) bumpStat("cursedRelicsFound", 1); } if(typeof fireAchievementEvent === "function") fireAchievementEvent("relic"); } }
```

**Replace with:**
```js
    if(it.kind === "relic"){ var relic = (typeof getRelic === "function") ? getRelic(it.relicId) : null; var relicResult = applyRelic(player, it.relicId, (it.unidentified === true) ? {hideIdentity:true} : undefined); if(relicResult.ok){ sfx.pickup(); if(typeof bumpStat === "function"){ bumpStat("relicsFound", 1); if(relic && relic.cursed) bumpStat("cursedRelicsFound", 1); } if(typeof fireAchievementEvent === "function") fireAchievementEvent("relic"); } }
```

Only change: the `applyRelic` call gains the third argument. Vault
relics are the only ground relics ever created with
`unidentified:true` (see `placeVaults`); every other ground relic
(none exist in Phase 3) reveals immediately, as before.

### §3c. `tryMove`: secret-room entry logs lore; shrine offer on adjacency

**Anchor** (`turn-engine.js:66-72`):
```js
  if(typeof checkSecretRoomEntry === "function"){
    if(checkSecretRoomEntry()){
      if(typeof bumpStat === "function") bumpStat("secretsFound", 1);
      if(typeof fireAchievementEvent === "function") fireAchievementEvent("secretFound");
    }
  }
```

**Replace with:**
```js
  if(typeof checkSecretRoomEntry === "function"){
    if(checkSecretRoomEntry()){
      if(typeof bumpStat === "function") bumpStat("secretsFound", 1);
      // Phase 4 WS-3: first entry logs one seeded-choice lore line
      // and bumps runStats.loreFound (mysteries.js).
      if(typeof onSecretRoomFound === "function") onSecretRoomFound();
      if(typeof fireAchievementEvent === "function") fireAchievementEvent("secretFound");
    }
  }
```

**Anchor** (`turn-engine.js:73`):
```js
  // Stairs — descending costs a turn: the dungeon acts while you climb down
```

**Insert before it:**
```js
  // Phase 4 WS-3: a shrine next to the hero states its cost and effect
  // once in the log; walking away costs nothing.
  if(typeof checkShrineOffers === "function") checkShrineOffers();
```

### §3d. `descend()`: identify carried relics, announce a spawn-adjacent shrine

**Anchor** (`turn-engine.js:111-112`):
```js
  sfx.stairs();
  genFloor();
  logMsg("You descend to floor " + floorNum + ".");
```

**Replace with:**
```js
  sfx.stairs();
  genFloor();
  // Phase 4 WS-3: descending identifies every carried unidentified
  // relic at once, and announces any shrine beside the new spawn.
  if(typeof identifyRelics === "function") identifyRelics();
  if(typeof checkShrineOffers === "function") checkShrineOffers();
  logMsg("You descend to floor " + floorNum + ".");
```

---

## §4. `src/core/achievements.js` — `loreFound` run counter

### §4a. `newRunStats()`

**Anchor** (`achievements.js:113-114`):
```js
    cursedRelicsFound:0, secretsFound:0, merchantBuys:0, trapsSurvived:0,
    turns:0, classId:"knight", difficultyId:"wanderer", seed:0,
```

**Replace with:**
```js
    cursedRelicsFound:0, secretsFound:0, merchantBuys:0, trapsSurvived:0,
    loreFound:0, turns:0, classId:"knight", difficultyId:"wanderer", seed:0,
```

### §4b. `mergeStats()` runKeys (so achievement tests can read it)

**Anchor** (`achievements.js:128`):
```js
    "cursedRelicsFound","secretsFound","merchantBuys","trapsSurvived",
```

**Replace with:**
```js
    "cursedRelicsFound","secretsFound","merchantBuys","trapsSurvived",
    "loreFound",
```

---

## §5. `src/core/serialization.js` — `loreFound` fallback literal

`resetRunStats()` uses `newRunStats()` when it exists and only falls
back to this literal in a partial boot, but both definitions must stay
in sync (PHASE4-MAP.md §1.4).

**Anchor** (`serialization.js:42-43`):
```js
    relicsFound:0, cursedRelicsFound:0, secretsFound:0, merchantBuys:0,
    trapsSurvived:0, turns:0, classId:"knight", difficultyId:"wanderer",
```

**Replace with:**
```js
    relicsFound:0, cursedRelicsFound:0, secretsFound:0, merchantBuys:0,
    trapsSurvived:0, loreFound:0, turns:0, classId:"knight", difficultyId:"wanderer",
```

---

## §6. Known gaps / follow-ups (not in this spec)

1. **Renderer glyph:** shrines and vault relics have no canvas glyph
   yet — the player learns a shrine is there from the adjacency log,
   not from the board. A small renderer patch (draw `⛩️` for an
   unspent shrine, `💎` already covers the vault relic item) is a
   recommended integration follow-up; it changes no logic.
2. **Cursed unidentified relics:** a cursed relic granted by the
   Shrine of the Nameless or a vault applies its downside at grant
   while its identity is hidden — the player accepted an *unknown*
   relic knowingly, and the curse is revealed on descend. If the
   coordinator wants cursed relics excluded from unidentified pools,
   that is a one-line pool filter in `grantRelic` / `placeVaults`,
   not a redesign.
3. **Shrine/vault placement rates** (50% / ~35% per floor) are
   probabilities, not guarantees: a 25-floor campaign is expected to
   hold ~12 shrines and ~9 vaults, but a short unlucky run could hold
   fewer. The acceptance bar ("at least one shrine and one vault
   reachable per campaign") is proven over seeded campaigns in the
   harness (§G); a hard per-campaign guarantee would be WS-4 pacing
   work, not WS-3.
4. `player.unidentifiedRelics` rides inside `player`, so
   `serializeRun()` / `restoreRun()` carry it automatically — no
   serialization patch needed.

---

## §7. Verification

`tests/harness/mc-phase4-ws3.cjs` (written by WS-3) loads the real
game script, appends `src/dungeon/mysteries.js`, and applies the
replacements in §§1–5 to in-memory copies of the shared files (each
anchor asserted to occur exactly once) before booting — so the harness
exercises the *patched* game, not just the module in isolation. It
proves: all 3 shrines triggerable with exact stated cost/effect and
refusals costing nothing; vaults place an elite + a ground relic and
the relic-pickup branch works; unidentified relics hide identity
until descend, then reveal; lore logs on secret entry; seeded
determinism holds; and the WS-1 shrine-death attribution (§8) fires
before a lethal payment. Exit code is non-zero on any failure; counts print
at the end.

## §8. WS-1 death-recap contract — shrine attribution (no shared-file edit)

WS-1 (`PHASE4-PATCHES-ws1.md` §6) records every damage source before
its lethal check so the death recap can name the true killer. Shrine
payments honour it inside `useShrine` (`src/dungeon/mysteries.js`,
new module — no coordinator edit): when a shrine's cost kind is
`"maxhp"` — the only HP-costing cost in the frozen table — `useShrine`
sets `runStats.lastDamageSource = { kind:"shrine", name:<shrine name>,
type:"shrine", boss:false }` and calls `bumpStat("damageTaken", <cost
amount>)` BEFORE calling `def.pay(player)`, and after the payment, if
`player.hp <= 0`, clamps hp to 0 and calls `loseGame()`. Gold and
potion costs are not damage and record nothing.

Note: with the frozen table the Blood Shrine's `canPay` guard (max HP
must stay above 8) means a max-HP payment can never reduce a living
hero to 0 HP, so a lethal shrine payment is unreachable in live play
today; the hook exists so the attribution is correct if a future
shrine ever costs direct HP, and the harness (§K) proves the mechanism
end-to-end with a synthetically lethal payment. `runStats.damageTaken`
and `runStats.lastDamageSource` themselves are WS-1-owned fields
(added by WS-1's patch to `newRunStats`); this spec does not touch
them — `useShrine` writes them through the same guarded pattern WS-1
uses (`typeof runStats !== "undefined" && runStats`), and `bumpStat`
no-ops if the field is absent.
