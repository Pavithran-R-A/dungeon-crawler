# PHASE 3 — PATCH SPEC WS-5 (Dungeon Features: traps, secrets, elites, merchant, consumables)

Workstream: WS-5. New files (already written, do NOT edit them here):
- `src/dungeon/features.js` — traps, secret rooms, elites, merchant placement, consumables, `damageEnemy`.
- `src/progression/economy.js` — merchant stock/pricing, `buyItem`, re-roll gold sink, merchant overlay logic.

**Coordinator: apply in dependency order after WS-4** (the relic hook below
needs WS-4's `grantRelic`; both call sites are `typeof`-guarded, so the
game still runs pre-WS-4 — elites/merchants just pay gold and log honestly).
**Do NOT edit `src/load-order.json` or `app/index.html` script tags by hand
beyond §8** — §8 lists the exact entries. **Do NOT touch the new files.**

Conventions: every patch below gives the exact anchor text (copy verbatim
from the file at base `7c9d859` + design commit) and the exact code to
insert/replace. Anchors are unique strings in their file. After applying,
run `node tests/harness/mc-phase3-ws5.cjs` (must exit 0) plus the full
harness suite (`mc-baseline`, `mc-phase1-defects`, `mc-phase2-extraction`,
`mc-ws1-pathfinding-rng`, `mc-ws4-regression`, `mc-phase3-*`).

---

## §0. Relic-grant hook contract (WS-4 dependency — read first)

`features.js` (`onEliteKilled`) and `economy.js` (`buyItem`, relic slot)
consume relics through ONE hook, defined by WS-4 in
`src/progression/relics.js`:

```js
// WS-4: grantRelic(source) — source is "elite" | "merchant" (WS-4 may add
// "boss" | "secret"). Picks a relic per WS-4's rules (respecting the max-8
// cap + oldest-swap), applies it to the player, logs the grant, and
// RETURNS the granted relic object, or null if nothing could be granted.
// Must never throw.
function grantRelic(source){ /* WS-4 implementation */ }
```

Both WS-5 call sites guard with `typeof grantRelic === "function"`:
- missing hook → elite still pays bonus gold + logs "relic crumbles to dust";
  merchant relic purchase fails BEFORE deducting gold.
- hook returns null → merchant purchase refunds in full (`economy.js`).
If WS-4 names the hook differently, rename the two call sites
(`onEliteKilled` in `features.js`, relic branch of `buyItem` in
`economy.js`) — do not duplicate WS-4's relic table in WS-5 files.

---

## §1. `src/dungeon/generation.js` — placement hooks

### §1a. Reset feature state per attempt (keeps retries clean)

Anchor (in `genFloorAttempt`, first line of the body):

```js
  grid = []; enemies = []; items = []; floats = [];
```

Insert AFTER it:

```js
  // WS-5: feature state is floor-scoped — reset every attempt so a
  // validateFloor() retry never carries stale traps/merchant state.
  traps = []; secretRoom = null; merchant = null; merchantOpen = false;
```

### §1b. Place features at the end of generation

Anchor (end of `genFloorAttempt`, last two lines of the function):

```js
  // G04 — snapshot for validateFloor(): how many potions this attempt placed.
  genPotionsPlaced = items.filter(function(it){ return it.kind === "potion"; }).length;
}
```

Insert BEFORE the closing `}` (i.e. after the `genPotionsPlaced` line):

```js
  // WS-5: dungeon features — traps, secret room, elites, merchant, consumable loot.
  // Every placement helper only uses free floor tiles (never the player
  // spawn, stairs, an enemy, an item, or another trap/merchant), and
  // traps never block movement, so validateFloor() stays green.
  placeTraps(grid, rooms, floorNum);
  placeSecretRoom(rooms, floorNum);
  placeElites(floorNum);
  placeMerchant(rooms, floorNum);
  spawnConsumableLoot(rooms, floorNum);
```

No change to `validateFloor()` is needed: traps do not block movement,
merchant/secret rooms are ordinary floor tiles, elites are ordinary
enemies, and secret-room loot is placed with the same overlap guards as
other loot. Proven green in `mc-phase3-ws5.cjs` (WS5-S4, WS5-M4).

---

## §2. `src/core/turn-engine.js` — trap trigger, merchant bump, consumable pickup

### §2a. Bumping the merchant opens the shop (no turn, no move)

Anchor:

```js
  var e = enemyAt(nx, ny);
  if(e){ playerAttack(e); endTurn(); return; }
```

Insert AFTER it:

```js
  // WS-5: bumping the merchant opens the shop (no turn, no move).
  var merch = (typeof merchantAt === "function") ? merchantAt(nx, ny) : null;
  if(merch){ if(typeof openMerchant === "function") openMerchant(); return; }
```

### §2b. Consumable pickup underfoot

Anchor:

```js
    if(it.kind === "potion"){ player.potions++; sfx.pickup(); logMsg("Picked up a potion. (Q to drink)"); }
```

Insert AFTER it:

```js
    if(it.kind === "consumable"){ player.consumables[it.sub] = (player.consumables[it.sub]||0)+1; sfx.pickup(); logMsg("Picked up a " + CONSUMABLE_NAMES[it.sub] + ". (" + CONSUMABLE_KEYS[it.sub] + " to use)"); }
```

### §2c. Trap trigger + secret-room entry on step (before stairs)

Anchor:

```js
  // Stairs — descending costs a turn: the dungeon acts while you climb down
  if(stairs && nx === stairs.x && ny === stairs.y){ descend(); endTurn(); return; }
```

REPLACE with:

```js
  // WS-5: traps trigger on step (after pickup, before stairs); a lethal
  // trap ends the run here, so the stairs check is gameState-guarded.
  var steppedTrap = (typeof trapAt === "function") ? trapAt(nx, ny) : null;
  if(steppedTrap && steppedTrap.armed) triggerTrap(steppedTrap);
  // WS-5: secret-room entry check (logs "hidden cache" once).
  if(typeof checkSecretRoomEntry === "function") checkSecretRoomEntry();

  // Stairs — descending costs a turn: the dungeon acts while you climb down
  if(stairs && nx === stairs.x && ny === stairs.y && gameState === "playing"){ descend(); endTurn(); return; }
```

Note: when a trap kills the hero, flow falls through to the existing
`endTurn()` below; `enemyTurn()` is a no-op when `gameState !== "playing"`,
exactly as after a lethal bump-attack.

---

## §3. `src/combat/combat.js` — elite relic drop + smoke skip

### §3a. Elite relic drop in the `playerAttack` kill path

Anchor (inside `playerAttack`, kill branch):

```js
    logMsg("You slew the " + e.name + "! (+" + loot + " gold)");
```

Insert AFTER it:

```js
    // WS-5: elites drop a relic + bonus gold (onEliteKilled, features.js).
    if(e.elite && typeof onEliteKilled === "function") onEliteKilled(e);
```

### §3b. Smoked enemies skip one turn in `enemyTurn`

Anchor (top of the per-enemy loop body in `enemyTurn`):

```js
    var d = dist(e.x, e.y, player.x, player.y);
```

Insert AFTER it:

```js
    // WS-5: smoked enemies lose track of the hero for one turn. (Without
    // this, the d<=12 re-alert below would undo useSmoke() immediately.)
    if(e.smokeUntil !== undefined && turnCount <= e.smokeUntil){ e.alerted = false; continue; }
```

---

## §4. `src/platform/input.js` — keys M / B / N / V, 1–3 buy, Esc close

### §4a. Bindings

Anchor:

```js
  q: "drink", Enter: "start", " ": "start"
```

REPLACE with:

```js
  q: "drink", Enter: "start", " ": "start",
  m: "merchant", b: "bomb", n: "bandage", v: "smoke"
```

(Case-insensitive lookup already handles uppercase M/B/N/V.)

### §4b. `dispatchAction` branches

Anchor (end of the `drink` branch):

```js
  if(type === "drink"){
    if(payload.repeat) return false; // held Q / held X: one drink per press
    drinkPotion();
    return true;
  }
```

Insert AFTER it:

```js
  // WS-5: merchant toggle + consumables. All edge-triggered (a held key
  // fires once). Toggling/buying spends no turn; the consumable
  // functions spend the turn themselves, exactly like drinkPotion.
  if(type === "merchant"){
    if(payload.repeat) return false;
    toggleMerchant();
    return true;
  }
  if(type === "bomb"){ if(payload.repeat) return false; useBomb(); return true; }
  if(type === "bandage"){ if(payload.repeat) return false; useBandage(); return true; }
  if(type === "smoke"){ if(payload.repeat) return false; useSmoke(); return true; }
  if(type === "buy"){
    if(payload.repeat) return false;
    if(merchantOpen) buyItem(player, payload.slot);
    return true;
  }
```

### §4c. `keydown` handler — Esc close + 1–3 buy + dispatch routing

Anchor:

```js
document.addEventListener("keydown", function(ev){
  var key = ev.key || "";
  var action = BINDINGS[key] || BINDINGS[key.toLowerCase()];
  if(!action) return;
```

Insert AFTER the `var key = ev.key || "";` line (before the `action` lookup):

```js
  // WS-5: Esc closes the merchant overlay when it is open. Narrow
  // carve-out from G14 (Escape is otherwise a no-op everywhere): Esc
  // still does nothing when the merchant overlay is closed.
  if(key === "Escape" && typeof merchantOpen !== "undefined" && merchantOpen){
    closeMerchant();
    return;
  }
  // WS-5: keys 1-3 buy merchant slots 0-2 while the overlay is open.
  // (On the start screen 1-4 select a class — WS-2 — so this is gated
  // on playing + overlay open.)
  if((key === "1" || key === "2" || key === "3") && gameState === "playing" && typeof merchantOpen !== "undefined" && merchantOpen){
    dispatchAction("buy", { slot: Number(key) - 1 });
    return;
  }
```

Anchor (drink dispatch branch):

```js
  } else if(action === "drink"){
    dispatchAction("drink", { repeat: ev.repeat });
  } else {
```

REPLACE with:

```js
  } else if(action === "drink"){
    dispatchAction("drink", { repeat: ev.repeat });
  } else if(action === "merchant" || action === "bomb" || action === "bandage" || action === "smoke"){
    dispatchAction(action, { repeat: ev.repeat });
  } else {
```

---

## §5. `src/presentation/interface.js` — consumable counts in the HUD

Anchor (end of `updateHUD`):

```js
  document.getElementById("potNum").textContent = player.potions;
}
```

REPLACE with:

```js
  document.getElementById("potNum").textContent = player.potions;
  // WS-5: consumable counts (guarded: the HUD spans are added with the
  // merchant overlay in app/index.html §8; pre-integration this is a no-op).
  if(player.consumables){
    var cb = document.getElementById("consBomb"); if(cb) cb.textContent = player.consumables.bomb | 0;
    var cd = document.getElementById("consBandage"); if(cd) cd.textContent = player.consumables.bandage | 0;
    var cs = document.getElementById("consSmoke"); if(cs) cs.textContent = player.consumables.smoke | 0;
  }
}
```

---

## §6. `src/core/state.js` + `src/core/boot.js` — initialise WS-5 state

### §6a. `state.js` — `resetRun`

Anchor:

```js
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
```

REPLACE with:

```js
  player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0,
             consumables:{ bomb:1, bandage:1, smoke:0 } };
```

(Starting kit: one bomb, one bandage to learn with; smoke is found as
loot. WS-4 adds `relics: []` to this same literal in its own patch —
merge, don't overwrite.)

Anchor:

```js
  floorNum = 1; kills = 0; gold = 0; turnCount = 0;
```

Insert AFTER it:

```js
  traps = []; secretRoom = null; merchant = null; merchantOpen = false;
```

(`genFloorAttempt` §1a resets the same state per floor; this is the
per-run reset so a fresh run never inherits a previous run's floor.)

### §6b. `boot.js` — backdrop player literal (pre-start only; `resetRun` overwrites on start)

Anchor:

```js
player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0 };
```

REPLACE with:

```js
player = { x:1, y:1, hp:32, maxhp:32, weaponIdx:0, potions:1, flash:0,
           consumables:{ bomb:1, bandage:1, smoke:0 } };
```

---

## §7. `src/presentation/renderer.js` — draw triggered traps, merchant, elites, consumable loot

Optional but recommended (visual proof of the features; no logic change).
All insertions are guarded so a missing WS-5 global never throws.

### §7a. Consumable loot glyphs

Anchor:

```js
    var glyph = it.kind==="gold" ? "🪙" : it.kind==="potion" ? "🧪" : "🗡️";
```

REPLACE with:

```js
    var glyph = it.kind==="gold" ? "🪙" : it.kind==="potion" ? "🧪" : it.kind==="consumable" ? (it.sub==="bomb" ? "💣" : it.sub==="bandage" ? "🩹" : "💨") : "🗡️";
```

### §7b. Triggered traps + merchant (insert after the Items `forEach` block)

Anchor:

```js
    ctx.fillText(glyph, px+tile/2, py+tile/2);
  });

  // Enemies (with HP number + bar)
```

REPLACE with:

```js
    ctx.fillText(glyph, px+tile/2, py+tile/2);
  });

  // WS-5: triggered traps show their glyph (hidden until first trigger);
  // the merchant is drawn on his tile.
  if(typeof traps !== "undefined") traps.forEach(function(t){
    if(!t.triggered) return;
    var tx = offX + t.x*tile, ty = offY + t.y*tile;
    ctx.font = Math.floor(tile*0.72) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#c9a227";
    ctx.fillText(TRAP_GLYPH[t.kind] || "▲", tx+tile/2, ty+tile/2);
  });
  if(typeof merchant !== "undefined" && merchant){
    var mx = offX + merchant.x*tile, my = offY + merchant.y*tile;
    ctx.font = Math.floor(tile*0.95) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("🧑‍🌾", mx+tile/2, my+tile/2);
  }

  // Enemies (with HP number + bar)
```

### §7c. Elite star above elite enemies

Anchor (inside the enemies `forEach`, after the glyph draw):

```js
    ctx.fillText(e.glyph, px+tile/2, py+tile/2);
```

Insert AFTER it:

```js
    if(e.elite){
      ctx.font = "bold " + Math.max(10, Math.floor(tile*0.5)) + "px Georgia,serif";
      ctx.fillStyle = "#e9c46a";
      ctx.fillText("★", px+tile/2, py - tile*0.35);
    }
```

---

## §8. `app/index.html` + `src/load-order.json` (coordinator only)

### §8a. Merchant overlay HTML — insert BEFORE the `canvasError` overlay

Anchor:

```html
  <div class="overlay hidden" id="canvasError" role="alertdialog" aria-labelledby="canvasErrorTitle">
```

Insert BEFORE it (exact HTML):

```html
  <div class="overlay hidden" id="merchantOverlay" role="dialog" aria-labelledby="merchantTitle">
    <div class="card">
      <h1 id="merchantTitle">🧑‍🌾 Wandering Merchant</h1>
      <p>Your gold: <b id="merchantGold" style="color:var(--gold)">0</b></p>
      <pre id="merchantStock" style="text-align:left;white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.7;color:var(--dim)"></pre>
      <p>
        <button class="bigbtn" id="merchantBuy0">Buy 1</button>
        <button class="bigbtn" id="merchantBuy1">Buy 2</button>
        <button class="bigbtn" id="merchantBuy2">Buy 3</button>
      </p>
      <p>
        <button class="bigbtn ghostbtn" id="merchantRerollBtn">Re-roll wares</button>
        <button class="bigbtn ghostbtn" id="merchantCloseBtn">Leave (M / Esc)</button>
      </p>
      <p style="font-size:13px;color:var(--dim)">Keys 1–3 buy · M or Esc closes · buying costs no turn, only gold.</p>
    </div>
  </div>

```

### §8b. HUD consumable counters — insert BEFORE the mute button

Anchor:

```html
  <button id="muteBtn" title="Mute sound" aria-pressed="false">🔊 Sound</button>
```

Insert BEFORE it:

```html
  <span class="stat"><span class="lbl">💣</span><b id="consBomb">1</b></span>
  <span class="stat"><span class="lbl">🩹</span><b id="consBandage">1</b></span>
  <span class="stat"><span class="lbl">💨</span><b id="consSmoke">0</b></span>
```

### §8c. Script tags + load-order entries

`app/index.html` — insert after the pathfinding tag:

```html
<script src="../src/dungeon/features.js"></script>
```

Anchor: `<script src="../src/dungeon/pathfinding.js"></script>`

`app/index.html` — insert after the combat tag:

```html
<script src="../src/progression/economy.js"></script>
```

Anchor: `<script src="../src/combat/combat.js"></script>`

`src/load-order.json` — same positions (modules list, in order):
- `"src/dungeon/features.js"` immediately after `"src/dungeon/pathfinding.js"` (position 7 of 15).
- `"src/progression/economy.js"` immediately after `"src/combat/combat.js"` (position 9 of 15).

Rationale: `features.js` needs `state.js`/`rng.js` (positions 2–3) and is
used by `generation.js`/`turn-engine.js` only at call time, so any slot
after `state.js` works; placing it after `pathfinding.js` keeps dungeon
modules together. `economy.js` needs `features.js` (merchant globals) and
`config.js` (`WEAPONS`); placing it after `combat.js` keeps progression
modules adjacent to the combat code that calls the elite hook.

---

## §9. Verification checklist for the coordinator (after applying)

1. `node tests/harness/mc-phase3-ws5.cjs` — exit 0 (53 checks).
2. Full suite green: `mc-baseline`, `mc-phase1-defects`,
   `mc-phase2-extraction`, `mc-ws1-pathfinding-rng`, `mc-ws4-regression`,
   all `mc-phase3-*` — no Phase 1/2 regressions.
3. Generation validation: 25 floors × several seeds — `validateFloor()`
   green with traps/secrets/merchant placed (WS-4/WS-1 integration may
   change `LAST_FLOOR` to 25; re-check merchant floors 3/8/13/18/23 then).
4. Live play: step on each trap kind; enter a secret room; kill an elite
   (relic granted once WS-4 lands); buy all 3 merchant slots; use B/N/V.
5. `git status` shows only the §8 files + this spec changed in shared
   files; `src/dungeon/features.js`, `src/progression/economy.js`,
   `tests/harness/mc-phase3-ws5.cjs` are the new files.
