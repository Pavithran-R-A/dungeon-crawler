# PHASE 5 — WS-2 PATCHES: sprite engine + tiles

Workstream: WS-2 (sprite engine + tiles) — The Mossy Crypt, Phase 5 art.
Base: local commit `37e169b` (Phase 4 HEAD).
Branch: `mc-phase5-ws2`. No files outside this workstream were touched;
no merge into main; no publish/submit; commit locally only.

## Files (all new)

| File | Purpose |
|---|---|
| `src/presentation/sprites.js` | Sprite engine: registry, `drawSprite`, deterministic hash, guarded lazy atlas |
| `src/presentation/sprites-tiles.js` | Tile + prop sprites: 5 biomes x floor/wall, `prop-stairs`, `prop-torch` |
| `tests/harness/mc-phase5-ws2.cjs` | Node harness, 43 checks, exit non-zero on any failure |
| `docs/release/PHASE5-PATCHES-ws2.md` | This document |

## 1. The engine (`src/presentation/sprites.js`)

Globals defined: `SPRITES`, `registerSprite`, `spriteExists`, `spriteIds`,
`hash2`, `hash01`, `drawSprite`, `drawSpriteFallback`,
`enableSpriteAtlas`, `disableSpriteAtlas`, `spriteAtlasEnabled`,
`spriteAtlasCanvas`, `SPRITE_ATLAS_SIZE`.
Globals used: `document` (only inside the guarded atlas path, never at
load time), `Math`.

Sprite contract (also stated in the file header, matching the style of
other `src/` modules):
- `fn(ctx, s, o)` draws ONLY vector path / fill / stroke calls inside a
  0..s box, origin top-left. `drawSprite` translates to (x, y) and scales
  the unit box to `size`, so sprite code works in fractions of `s` and is
  resolution-independent (line widths are fractions of `s` too).
- No text drawing inside sprite functions. No unseeded randomness: all
  variation comes from `o.seed` through `hash2()`, all animation from
  `o.t` (ms timestamp) through `sin` only. No document access at load
  time or inside sprite functions. Sprite functions must never throw
  for any finite `s > 0` and any finite `o.t` / `o.seed`.

API:
- `registerSprite(id, fn)` — throws on duplicate id, empty/non-string id,
  or non-function, so registry collisions fail loudly at load time
  instead of silently overwriting a sprite.
- `spriteExists(id)`, `spriteIds()` — registry queries.
- `hash2(x, y)` — deterministic 32-bit unsigned integer hash (integer
  multiply/xorshift only). `hash01(x, y)` is `hash2 / 2^32` in [0, 1).
- `drawSprite(ctx, id, x, y, size, opts)` — opts
  `{t, flip, flash, tint, seed}` (all optional; `t` defaults 0, `seed`
  defaults 0). Saves/restores ctx state. Unknown id draws the fallback
  (magenta square + white X, vector only) and returns `false`; a
  missing/invalid ctx returns `false` instead of throwing. `flash`
  overlays translucent white; `tint` overlays a translucent colour.
  Returns `true` when a registered sprite was drawn.
- Lazy atlas: OFF by default. `enableSpriteAtlas()` turns it on;
  `spriteAtlasCanvas()` pre-renders a sprite once per
  `id|size|seed|100ms-time-bucket` key to a 64 px offscreen canvas.
  Every step is feature-detected (`typeof document`, `createElement`,
  `getContext`) and wrapped in try/catch; any failure returns `null`
  and `drawSprite` falls back to direct vector drawing. Animated
  sprites are bucketed by 100 ms so a torch flame still animates.
  The direct vector path is the safe default in headless / stubbed
  environments and whenever the atlas is unavailable.

## 2. The tile sprites (`src/presentation/sprites-tiles.js`)

Globals defined: none besides the registration calls (helpers
`TILE_PALETTES`, `TILE_BIOMES`, `TILE_OUTLINE`, `tilePaletteFor`,
`makeFloorTile`, `makeWallTile`, `drawStairs`, `drawTorch` are
module-level vars in the shared game scope, like other `src/` modules).
Globals used: `SPRITES`, `registerSprite`, `hash2`, `hash01`
(`presentation/sprites.js`); `BIOMES` (`dungeon/biomes.js`, when loaded).

Registered ids (12):
- `tile-floor-<biome>` and `tile-wall-<biome>` for `mossy`, `flooded`,
  `ember`, `fungal`, `bone`.
- `prop-stairs`, `prop-torch`.

Palettes: `tilePaletteFor()` reads the LIVE biome palette from `BIOMES`
when it is loaded (single source of truth, `getBiomeForFloor`); the
embedded `TILE_PALETTES` table is a verbatim copy of the same hex values
from `src/dungeon/biomes.js`, used only as a fallback so the tiles stay
correct when this file is loaded standalone in a harness. The harness
(section G) verifies the drawn colours against the live palettes.

Design decisions (all sprites must read at 10 px = `MIN_TILE`, so bold
shapes, 2-3 colours + dark outline, no fine detail):
- Floor: base fill alternates `floor` / `floorAlt` deterministically per
  seed, so adjacent tiles never form a flat slab; 4 accent speckles
  (positions/sizes from the seed); 1-in-3 seeds get a dark jagged crack
  (wall colour); 1-in-4 seeds get a pale accent root/vein stroke; thin
  dark edge (wall colour) for grid legibility.
- Wall: `wall` base, deliberately darker than the floor so walls read as
  solid and floors as walkable; light top edge (floor colour, alpha
  0.35); two mortar courses + staggered vertical joints in `wallAlt`;
  2 accent moss blobs from the seed; high-contrast near-black outline
  (`#14161a`, shared by all tiles).
- `prop-stairs`: dark pit, three descending stone steps (each lower step
  narrower and lighter), warm gold chevron + halo glow (Mossy Crypt
  torch gold `#e9c46a`) as the "go down here" marker. Biome-independent
  by design — stone is stone in every biome.
- `prop-torch`: iron bracket (mount + arm + cup), warm halo, teardrop
  flame in two tones (`#ff9a3c` outer, `#ffd97a` inner). Flame height
  `0.30 + 0.07*sin(t/240)` and sway `0.02*sin(t/170)` — deterministic
  for a given timestamp, identical on every run.

## 3. Determinism note

Nothing in sprite code uses unseeded randomness or wall-clock time.
Per-tile variation is a pure function of `opts.seed` through `hash2`;
animation is a pure function of `opts.t` through `sin`. The same
(id, size, opts) therefore always produces the same canvas calls, and
the same dungeon seed always produces the same-looking tiles. The
harness proves this by running every sprite twice and comparing the
full recorded ctx call sequences (section E), and proves variation is
real by showing a different seed changes floor and wall tiles.

## 4. Harness (`tests/harness/mc-phase5-ws2.cjs`)

Pattern: follows `tests/harness/mc-phase3-ws1.cjs` — loads the game
script via `tests/harness/load-game.cjs`, appends `sprites.js` +
`sprites-tiles.js` in the same `vm` sandbox (the load-order.json
registration itself belongs to WS-5), with the same stub DOM /
`makeEl` / `ctxStub` Proxy as the integration harness. A recording ctx
(a Proxy logging every method call and property set) is used for the
draw/determinism checks.

What it asserts (43 checks, grouped A-K in the file):
- A. All 12 ids registered, exactly 12 total; `spriteExists` false for
  unknown ids.
- B. `registerSprite` throws on duplicate id, non-function, empty /
  non-string id.
- C. Every id draws at 10 px and 64 px without throwing, >= 1 ctx
  call, returns `true`; `flip`/`flash`/`tint` opts tolerated; null ctx
  returns `false` without throwing.
- D. Unknown id draws the magenta + white-X fallback without throwing,
  returns `false`.
- E. Determinism: identical inputs give identical call sequences for
  all 12 ids; a different seed changes floor and wall tiles.
- F. Torch flame differs between t=0 and t=500 (animation is real) and
  is identical for the same t twice.
- G. Tile sprites use the live biome palette colours (floor/floorAlt,
  wall, accent) for all 5 biomes, verified against
  `getBiomeForFloor()`; wall base differs from floor base per biome.
- H. No emoji codepoints, no unseeded-random calls, no text drawing in
  either new source file (source scan).
- I. The two sprite files load and draw in a `vm` sandbox with NO
  `document` object at all (proves no document access at load time and
  none needed on the direct draw path).
- J. Atlas is off by default; enabling it with the stub document draws
  without throwing and stays deterministic; disabling restores direct
  drawing; `hash2` is deterministic and 32-bit unsigned.
- K. The full game script still boots with the sprite files appended
  (start screen, floor 1, `validateFloor()` passes).

Result: **ALL WS-2 CHECKS PASS (43 passed, 0 failed)** —
`node tests/harness/mc-phase5-ws2.cjs`, exit 0.
Regression sanity: `node tests/harness/mc-phase4-integration.cjs`
still passes **90 PASS, 0 FAIL** (no existing file was modified; the
new files are not yet in `src/load-order.json`).

## 5. Integration notes for the Phase 5 coordinator / WS-5

- Add `src/presentation/sprites.js` then
  `src/presentation/sprites-tiles.js` to `src/load-order.json` BEFORE
  `src/presentation/renderer.js` (tiles need `BIOMES`, loaded earlier;
  both need to exist before the renderer calls `drawSprite`). WS-3
  (`sprites-entities.js`) and WS-4 (`sprites-items.js`) register into
  the same `SPRITES` registry; duplicate ids across workstreams will
  throw at load — that is intentional.
- The renderer should pass a per-tile seed (e.g. `hash2(x, y)` of tile
  coordinates) as `opts.seed` so neighbouring tiles vary, and pass the
  frame timestamp as `opts.t` so torches animate. Recommended call:
  `drawSprite(ctx, "tile-floor-" + biomeShortId, sx, sy, tile,
  { t: now, seed: hash2(x, y) })`.
- Atlas is off by default; the renderer (or boot) may call
  `enableSpriteAtlas()` after first paint if pre-rendering is wanted.
  It is safe to leave off — direct vector drawing is the tested path.
- `prop-stairs` replaces the `🪜` emoji in the renderer; `prop-torch`
  replaces the `🔥` emoji. The emoji strings stay in `renderer.js`
  until WS-5 rewires it — this workstream does not edit the renderer.

## 6. Remaining gaps (not this workstream's scope)

- Renderer rewiring (WS-5): nothing on screen changes yet — the
  renderer still draws emoji; these sprites are registered but not
  called by the game until `renderer.js` / `load-order.json` are
  updated.
- Entity and item sprites (WS-3 / WS-4): player, enemies, bosses,
  items are not covered here.
- Visual quality at real tile sizes is asserted structurally (bold
  shapes, palette use, 10 px draw test) but has NOT had a human visual
  inspection of rendered gameplay — that is a Phase 5 acceptance step
  for the coordinator, not something this harness can prove.
- Performance of per-frame vector drawing vs the atlas at large tile
  sizes / 60 FPS targets is not benchmarked here (Phase 11 scope).
