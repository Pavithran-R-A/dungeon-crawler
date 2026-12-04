# PHASE 5 — WS-5 PATCHES: renderer integration

Workstream: WS-5 (renderer integration), Phase 5 art.
Base: `37e169b` (Phase 4 HEAD). Branch: `mc-phase5-ws5`.
Scope: `src/presentation/renderer.js`, `src/load-order.json`,
`tests/harness/mc-phase5-ws5.cjs` (new), this document, plus the two
one-line harness count updates listed in §5. No other files touched.

## 1. Replaced draw calls (renderer.js `draw()` only — presentation)

Every replacement keeps the old position, size, ordering and
surrounding behaviour (lighting, warm tint, HP bars/numbers, floats,
telegraph ring + "!", DPR handling, `resize()`, G08 handling). No
logic, number or behaviour change. `draw()` still mutates `e.flash`
and `player.flash` exactly as before.

| Old (emoji `fillText` / flat rect) | New (sprite) | Fallback (engine absent) |
|---|---|---|
| Tiles: flat `fillRect` palette + moss-patch rects | `drawSprite(ctx, "tile-floor-"/"tile-wall-" + biomeShort, px, py, tile, {seed: _tileSeed(x,y)})`; `biomeShort` = `getBiomeForFloor(floorNum).shortId`, `"mossy"` when the biome module is absent | The old flat palette rendering, verbatim (incl. moss patches) |
| Stairs: dark rect + 🪜 | `drawSprite(ctx, "prop-stairs", sx, sy, tile)` | Dark rect `#2c2f28` as before |
| Stairs label | `"DOWN"` text label kept (still `fillText`) | Same |
| Items: 🪙/🧪/💣/🩹/💨/💎/🗡️ by kind/sub | `_itemSpriteId(it)`: `item-gold`, `item-potion`, `item-bomb`, `item-bandage`, `item-smoke`, `item-relic`, `item-relic-unidentified` (see §4), `item-weapon` | Plain rect in `_ITEM_FALLBACK_COLOR[id]` (gold `#e9c46a`, potion `#e4572e`, bomb `#4a4a4a`, bandage `#f2e6c9`, smoke `#9db8c9`, relic `#7fc8e8`, relic-unidentified `#b48ce8`, weapon `#c9a86a`) |
| Traps (triggered only): `TRAP_GLYPH[t.kind]` / `▲` | `(TRAP_SPRITE && TRAP_SPRITE[t.kind]) \|\| "trap-spike"` | Gold rect `#c9a227` |
| Merchant: 🧑‍🌾 | `drawSprite(ctx, "prop-merchant", mx, my, tile)` | Tan rect `#c9a86a` |
| Fountains (unused only): ⛲ | `drawSprite(ctx, "prop-fountain", fx, fy, tile)` | Blue rect `#7fc8e8` |
| Shrines (unspent only): ⛩️ | `"prop-shrine-" + shrineId` with `"-shrine"` stripped (`ember`/`blood`/`nameless`); unknown id → `prop-shrine-ember` via `spriteExists` | Purple rect `#b48ce8` |
| Enemies: `e.glyph` | `id = (e.boss && spriteExists("boss-"+e.type)) ? "boss-"+e.type : "enemy-"+e.type`; centred on the tile at `size` = boss `tile*1.7` / else `tile*0.95` | Plain rect in `e.color` (or `#e8e4cf`) at the same box |
| Elite ★ | `drawSprite(ctx, "fx-elite-star", …)` centred on the old ★ position, size `tile*0.5` | Small gold rect `#e9c46a` at the same centre |
| Hero: 🛡️ | `drawSprite(ctx, "player-" + (selectedClassId \|\| "knight"), …)` at `tile*0.95`, centred; unknown class → `player-knight` via `spriteExists` | Gold rect `#e9c46a` |
| Torch: 🔥 | `drawSprite(ctx, "prop-torch", …)` at the old flame offset, size `tile*0.5`, opts `{t: now}` | Orange rect `#ff9f43` |
| Boss telegraph ring + `"!"`, HP bar + number, `"BONE KING"` label, hero HP number, floats | Unchanged (still `fillText`/`strokeText` text labels) | Unchanged |

Grid lines: the `strokeRect` grid lines are kept in both the sprite
and the fallback tile paths (wall `rgba(0,0,0,.35)`, floor
`rgba(0,0,0,.18)`).

After this change `renderer.js` contains **zero emoji codepoints**
(verified by regex scan in the harness, R11) and the only remaining
`fillText`/`strokeText` calls draw text labels: `"DOWN"`, `"!"`, HP
numbers, float text. The `⚠️` in the G08 `showCanvasError` log line
was replaced with the plain text `WARNING:` — the only string change
in the file; the log call, G08 behaviour and recovery flow are
unchanged. The only other non-ASCII left in the file is the pre-existing
em dash (U+2014) and `§` (U+A7) in comments, neither of which is emoji.

Sprite ids the renderer can emit (58-id catalog in the harness):
`tile-floor-`/`tile-wall-` × mossy/flooded/ember/fungal/bone,
`prop-stairs`, `prop-torch`, `prop-fountain`,
`prop-shrine-ember`/`-blood`/`-nameless`, `prop-merchant`,
`item-gold`/`-potion`/`-bomb`/`-bandage`/`-smoke`/`-relic`/`-relic-unidentified`/`-weapon`,
`trap-spike`/`-poison`/`-dart`, `player-knight`/`-rogue`/`-acolyte`/`-ranger`,
`enemy-<type>` × 20, `boss-duchess`/`-matriarch`/`-sporemother`/`-sovereign`,
`fx-elite-star`. `prop-vault` is in the catalog (WS-2/3/4 sprite id)
but the renderer never draws a vault: vaults have no separate board
glyph today — a vault's relic is a normal ground item and its guard a
normal enemy, both already drawn. `boss-king` is deliberately NOT in
the catalog: the Bone King has no boss sprite, so he resolves to
`enemy-king` at boss size.

## 2. Fallback design

- `_spritesOn()` returns true only when **both** `drawSprite` and
  `spriteExists` are functions. It is evaluated on **every** `draw()`
  call, not cached at load, so removing the engine mid-run falls back
  cleanly on the next frame (harness R8 does exactly this).
- Every sprite call site has an `else` branch drawing a plain coloured
  rectangle in the entity colour — never emoji, never a throw. Tile
  fallback is the old flat palette rendering verbatim.
- Guards for parallel-workstream globals that do not exist in this
  tree yet: `TRAP_SPRITE` (WS-4) is read only behind a `typeof`
  check, falling back to `"trap-spike"`; `hash2` (WS-2) is preferred
  when present, else the renderer's own `_ws5Hash2(x, y)` (a tiny
  deterministic integer hash defined in renderer.js) supplies the
  per-tile seed. Both branches are harness-tested (R5d, R5e, R7b, R7b2).
- `spriteExists` is consulted before using a `boss-<type>` id, a
  `player-<class>` id and a `prop-shrine-<suffix>` id; each has a
  defined fallback (`enemy-<type>`, `player-knight`,
  `prop-shrine-ember`).

## 3. load-order.json

Inserted before `"src/presentation/interface.js"` (so all sprite
modules load before `renderer.js`, which is after `interface.js`):

```json
"src/presentation/sprites.js",
"src/presentation/sprites-tiles.js",
"src/presentation/sprites-entities.js",
"src/presentation/sprites-items.js",
```

Module count: 29 → **33**.

**`version` decision: NOT bumped (stays 1).** Grep shows `version`
in `load-order.json` is not consumed by any loader: `src/core/boot.js`
never reads `load-order.json` (it does not mention it at all), the
runtime loads modules from the hardcoded `<script>` tags in
`app/index.html`, and the harnesses (`tests/harness/load-game.cjs`)
read only the `.modules` array. `version` is an unused manifest field;
bumping it would change nothing the loader does. Recorded here per
the task instruction.

**Integration note (not WS-5's file):** `app/index.html` still has the
29 hardcoded `<script>` tags — the four sprite `<script>` tags must be
inserted before `interface.js` there too, at integration time
(WS-4 owns `index.html`). Until then the old harnesses that compare
`index.html` tags against `load-order.json` (S2/A6) will mismatch in
any partial tree; see §6.

## 4. Item-shape finding: `unidentified` flag EXISTS

`items.push({ kind:"relic", relicId:relicId, unidentified:true, … })`
in `src/dungeon/mysteries.js:269` (vault relic grants), and
`src/core/turn-engine.js:53` reads `it.unidentified === true` on
pickup. So the mapping is real, not assumed:

- `it.kind === "relic" && it.unidentified` → `item-relic-unidentified`
- `it.kind === "relic"` otherwise → `item-relic`

Other shapes verified in source before mapping: gold `{kind:"gold",
amt}`, potion `{kind:"potion"}`, consumable `{kind:"consumable",
sub:"bomb"|"bandage"|"smoke"}` (`src/dungeon/generation.js`,
`src/dungeon/features.js`), weapon `{kind:"weapon", idx}`,
fountains `{x, y, used}` (`src/progression/pacing.js`), shrines
`{x, y, shrineId:"ember-shrine"|"blood-shrine"|"nameless-shrine",
spent, offered}` (`src/dungeon/mysteries.js`), merchant `{x, y,
stock}` (`src/dungeon/features.js`), traps `{x, y, kind, armed,
triggered}` (`src/dungeon/features.js`), enemies incl. `flash`,
`elite`, `boss`, `color` (`src/combat/enemies.js`, `src/combat/bosses.js`).

## 5. Old-harness count updates (one line each + comment)

- `tests/harness/mc-phase2-extraction.cjs` S1a: `29 modules` → **33
  modules** (`order.length === 33`), comment now cites Phase 5 +4
  sprite modules.
- `tests/harness/mc-phase3-integration.cjs`: A1 `29 modules` → **33
  modules** (`order.length === 33`) with the same Phase 5 comment;
  also updated the two stale `24 modules` references left over from
  Phase 4 (header comment §A and the A6 label) to 33.

## 6. Harness results

New harness `tests/harness/mc-phase5-ws5.cjs` — boots the real game
script in Node `vm` (mc-phase3-integration scaffolding) with a
recording stub sprite engine injected in place of the four sprite
modules (which do not exist in this tree), stages one of every
drawable kind on a generated floor, and draws fixed-timestamp frames.

**Result: ALL PHASE 5 WS-5 CHECKS PASS (36 checks)** — 0 failures.
Covered: catalog containment (R1), zero emoji `fillText` in sprite and
fallback modes (R2, R8e), hero id follows `selectedClassId` for all
four classes (R3), boss→`boss-duchess` / Bone King→`enemy-king` at
`tile*1.7` (R4), biome tile ids + stable per-tile seeds + engine
`hash2` preference + renderer `_ws5Hash2` fallback (R5),
all eight item sprite ids incl. unidentified relic (R6), stairs/DOWN,
traps (fallback + `TRAP_SPRITE` branch), merchant, fountain, shrines
incl. unknown-id → ember fallback, torch `t: now`, elite star,
enemy sizes (R7), fallback path no-throw + rectangles (R8),
hit-flash decay `1 → 0.52` over six draws (R9), load order 33 with
sprites before interface/renderer (R10), zero emoji codepoints in
`renderer.js` (R11).

`mc-baseline.cjs` in this tree: **crashes at load with ENOENT** for
`src/presentation/sprites.js` — `tests/harness/load-game.cjs`
reads every module listed in `load-order.json`, and the four sprite
modules are built by WS-2/3/4 in parallel and do not exist in this
partial tree. This is a harness-loader failure, not a behavioural
regression. Isolated check: with `src/load-order.json` temporarily
reverted (renderer.js change in place), **ALL BASELINE CHECKS PASSED**
(exit 0); the load-order change was then restored. The same ENOENT
blocks `mc-phase2-extraction.cjs` and `mc-phase3-integration.cjs`
at load in this tree; their count assertions (S1a/A1 = 33) are
verified correct against the 33-module list by harness R10. All three
harnesses are expected to run again once the coordinator merges the
four sprite modules (and the `index.html` script tags) into the
integrated tree.

## 7. Remaining gaps (for the coordinator / integration)

1. The four sprite modules do not exist in this tree (WS-2/3/4 own
   them); the renderer calls them only behind the `_spritesOn()`
   guard, so the game still draws (fallback rects) without them.
2. `app/index.html` needs the four sprite `<script>` tags inserted
   before `interface.js` (WS-4 owns `index.html`); until then the
   browser build loads 29 modules while `load-order.json` lists 33.
3. `TRAP_SPRITE` (WS-4, `features.js`) is not in this tree; traps
   fall back to `trap-spike` until it lands. The `TRAP_SPRITE`
   branch is harness-tested with an injected map (R7b2).
4. No visual inspection was done: the sprite art itself is WS-2/3/4's
   work and was stubbed here. Genuine rendered-gameplay review belongs
   to integration, after the real sprite modules land.
5. `load-order.json` `version` stays 1 (see §3) — no loader consumes it.
