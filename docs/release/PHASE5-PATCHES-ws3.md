# PHASE 5 — WS-3 PATCHES (entity sprites)

Workstream: WS-3 (entity sprites), Phase 5 art.
Base: `37e169b` (Phase 4 HEAD). Branch: `mc-phase5-ws3`.
Files (only these three were touched):

- `src/presentation/sprites-entities.js` (new)
- `tests/harness/mc-phase5-ws3.cjs` (new)
- `docs/release/PHASE5-PATCHES-ws3.md` (this file)

No other file was edited. `src/combat/enemies.js` and
`src/combat/bosses.js` were read only; their glyph fields stay as
data and the renderer will stop using them in WS-5.

## What was built

`src/presentation/sprites-entities.js` defines 29 original vector
sprites in the `ENTITY_SPRITES` table, each a `fn(ctx, s, o)` that
draws inside the 0..s box with path/fill/stroke calls only:

| Group | Ids |
|---|---|
| Classes (4) | `player-knight`, `player-rogue`, `player-acolyte`, `player-ranger` |
| Enemies (20) | `enemy-skeleton`, `enemy-bat`, `enemy-slime`, `enemy-king`, `enemy-archer`, `enemy-charger`, `enemy-broodslime`, `enemy-mite`, `enemy-acolyte`, `enemy-molefiend`, `enemy-wisp`, `enemy-aegis`, `enemy-rat`, `enemy-wraith`, `enemy-ogre`, `enemy-thief`, `enemy-cultist`, `enemy-sporefiend`, `enemy-guardian`, `enemy-imp` |
| Bosses (4) | `boss-duchess`, `boss-matriarch`, `boss-sporemother`, `boss-sovereign` |
| FX (1) | `fx-elite-star` |

Sprite contract (enforced by the harness, §H below): vector calls
only; no text-drawing call; no unseeded randomness; no DOM access;
deterministic (same inputs → same call sequence); at most 3 fill
colours + the shared dark outline `#241b12` per sprite; every drawn
point stays inside the 0..s box. `o` is reserved for future per-draw
options (elite/flash) and is currently ignored. All coordinates are
normalised 0..1 and scaled by `s`, so the same code draws at 10px
and at 64px; no feature is thinner than `s*0.02` or smaller than
`s*0.05`, so silhouettes stay readable at the 10px minimum.

## Per-sprite design notes

### Classes — four distinct silhouettes, not recolourings

- **player-knight** (steel blue-grey `#8fa8bc`, silver `#d8dee2`,
  dark `#3a4a58`): domed helm with crest spike, broad trapezoid
  torso, heater shield on the left, sword raised on the right.
- **player-rogue** (dark teal `#2e6f6b`, near-black `#16302e`,
  pale blade `#cfd8dc`): slim pointed hood, face in shadow with two
  pale eyes, tapered robe, belt, dagger held low on the right.
- **player-acolyte** (moss green `#7fae5a`, glow `#e8e4a8`, dark
  `#3a4a2e`): round hood, wide bell robe, diagonal sash, tall staff
  on the right topped with a glow orb.
- **player-ranger** (brown-green `#8a7d4a`, dark `#4a3d24`, light
  `#c9b078`): floppy hood with a drooping side flap, belted tunic,
  quiver on the back, recurve bow (arc + string) on the right.

### Enemies — accent colour verbatim from `ENEMY_TYPES`

- **skeleton** `#e8e4cf`: skull with eye sockets, jaw bar, ribbed
  torso (three bars), stick arms and legs.
- **bat** `#b088d8`: two scalloped wings, small eared head, fangs.
- **slime** `#7fb069`: low dome blob, two eyes, small mouth arc,
  pale highlight.
- **king** (The Bone King) `#e8e4cf` + gold `#e9c46a`: three-point
  crown, skull, long robe with rib bars, gold-orb sceptre.
- **archer** `#c9a86a`: hood, quiver over the shoulder, bow arc +
  arrow on the right.
- **charger** `#a8763e`: horizontal boar body, bristle ridge,
  snout, two tusks, four legs, tail.
- **broodslime** `#9b7ede`: large blob with two budding bumps on
  top, three eyes, two mites budding inside.
- **mite** `#b388eb`: small blob, two antennae with tip dots, two
  eyes, feet.
- **acolyte** `#8fce6e`: leaf-pointed hood, robe with moss dots,
  leaf-tipped staff.
- **molefiend** `#8a7a5c`: squat body, snout head, two huge
  three-clawed forepaws in front, hind feet, tail.
- **wisp** `#ff9f43`: teardrop flame, bright inner flame core,
  ember tail strokes below.
- **aegis** `#9db8c9`: helmed head with slit, tall heater shield
  with a boss covering the torso, arms at the shield edges.
- **rat** `#9c8e82`: low body, big pink-lined ears, long tail
  curling right in three segments.
- **wraith** `#cfd8dc`: shroud with a wavy zig-zag hem, pale face,
  hollow eyes and mouth, wisp arms.
- **ogre** `#7d8c5c`: hulking torso, heavy brow, thick arms, club
  in the right hand.
- **thief** `#5c6b7a`: masked hood (dark band + pale eyes), slim
  body, dagger right, gold loot sack left.
- **cultist** `#e05d44`: tall robe, shadowed hood with ember eyes,
  flame cupped in a raised hand, ember dots down the robe.
- **sporefiend** `#a3c14a`: lumpy polygonal mass, two cap buds on
  top, five spore dots, mouth arc.
- **guardian** `#d8d2c0`: horned-helm skull, shoulder pads, ribbed
  torso, gold-tipped spear held upright.
- **imp** `#d94f30`: small horned head, bat wings, grin, forked
  tail, feet.

### Bosses — larger and more detailed than ordinary enemies

Boss colours are verbatim from `BOSS_TABLE` (`bosses.js`). The
Bone King (floor 5) is `enemy-king` above; the four new bosses are:

- **boss-duchess** `#7fc8e8` (The Drowned Duchess): tall robe with
  a wavy hem, pale face, branching coral crown `#e0785a` with tip
  dots, sleeves, water drips.
- **boss-matriarch** `#e86a3c` (The Ember Matriarch): wide robe,
  three-tongue flame crown `#ffb347`, flame-orb sceptre, ember
  dots.
- **boss-sporemother** `#b48ce8` (The Spore Mother): great fungal
  mass with three mushroom caps (pale stems, dark cap spots),
  eyes, mouth, spore dots.
- **boss-sovereign** `#f2e6c9` (The Crypt Sovereign): crimson cape
  behind a long robe, five-point gold-tipped bone crown, shoulder
  spikes, skull-orb sceptre.

### FX

- **fx-elite-star**: a drawn 5-point star (computed path with
  `Math.cos`/`Math.sin`, outer r 0.44s, inner r 0.185s), gold
  `#ffd94a` with the dark outline. Never a text glyph.

## Distinctness method (harness §D)

The harness records every ctx call a sprite issues (method calls
and property sets, via a `Proxy` stub) and serialises the sequence
with **colour arguments stripped**: `fillStyle`/`strokeStyle`
sets are dropped entirely and any colour-valued argument is
dropped. Two sprites with identical geometry in different colours
therefore serialise identically and FAIL. Coordinates are divided
by `s` (arc/ellipse angles are scale-free and kept as-is), so the
signature is size-invariant. The harness then asserts:

- all 20 enemy signatures pairwise distinct;
- all 4 class signatures pairwise distinct;
- all 29 signatures pairwise distinct;
- each boss differs from its ordinary-enemy counterpart
  (duchess↔acolyte, matriarch↔cultist, sporemother↔sporefiend,
  sovereign↔king) and from every ordinary enemy.

A sanity check guards against a vacuous pass: the skeleton
signature must stay long (>200 chars), i.e. stripping colours did
not erase the geometry.

## The registerSprite stub point (integration)

`src/presentation/sprites.js` (WS-2, the registry) does **not**
exist in this worktree yet, so this module cannot call
`registerSprite()` unconditionally. It does both of these:

1. Exposes the table as the global `ENTITY_SPRITES` (the harness
   inspects this directly).
2. Registers only when the registry exists:
   `if (typeof registerSprite === "function") { for (var id in
   ENTITY_SPRITES) registerSprite(id, ENTITY_SPRITES[id]); }`

Integration (coordinator / WS-5) must:

- load `src/presentation/sprites.js` **before** this file, and
- add `src/presentation/sprites-entities.js` to
  `src/load-order.json` after it.

No change to this file is needed for that: once the registry
exists, the guard fires and every id registers. The harness
verifies both modes — with a stub `registerSprite` (all 29 ids
registered, same function objects as `ENTITY_SPRITES`) and
without one (boots cleanly, table still exposed).

## Harness

`tests/harness/mc-phase5-ws3.cjs` — `node
tests/harness/mc-phase5-ws3.cjs`, exit 0 only if every check
passes. Checks: A registration/exposure (29 ids, no extras);
B every sprite draws at s=32 and s=10 without throwing, ≥5 ctx
calls; C determinism (same calls twice) and size-invariance
(s=10 signature == s=32 signature); D distinctness as above;
E colour budget ≤4 distinct colours per sprite; F static bans
(no emoji codepoints, no text-drawing call, no unseeded
randomness, no DOM access, `registerSprite` use guarded);
G boots with and without the stub; H every drawn point stays
inside the 0..s box.

Result at commit time: **ALL WS-3 CHECKS PASS (231 passed,
0 failed)**.

The H check caught two genuine defects during development and
they were fixed in the sprite code (not by weakening the test):
the ranger's bow arc poked past the right edge of the box
(centre 0.82s + radius 0.21s) and the duchess's crown tip dot
poked above the top edge (centre 0.02s − radius 0.025s).

## Visual check

No rasterizer (Chromium / ImageMagick / node canvas / cairosvg)
is installed on this VM, so a throwaway dependency-free
rasterizer (`/tmp/ws3-render.cjs`, not committed) drew all 29
sprites at 64px into `/tmp/ws3-sprites.png` (384×320 sheet,
6 per row, in id order). All 29 silhouettes render inside their
tiles and are visually distinct and recognisable at that size:
knight shield+sword, rogue pointed hood, acolyte bell robe+orb
staff, ranger bow, bat wings, charger boar, wisp flame, wraith
shroud, imp horns+tail, the four bosses with crowns/caps/cape,
and the gold star. Two cosmetic notes for a future art pass (not
defects): the rogue's hood point is subtle at small sizes, and
the molefiend's face blends into its body — its clawed forepaws
carry the read. The render script and PNG are ephemeral
(`/tmp`); re-run the script to reproduce.

## Remaining gaps / open items (for the coordinator)

- **Integration (WS-5 / coordinator):** wire this file into
  `src/load-order.json` after `sprites.js`, and confirm the
  renderer calls `ENTITY_SPRITES`/registry ids (`player-<class>`,
  `enemy-<type>`, `boss-<type>`, `fx-elite-star`) instead of the
  emoji glyphs. Not done here — out of scope for WS-3.
- **Runtime visual proof:** sprites are proven geometrically and
  by a 64px offline render, but have not yet been seen in the
  running game on a real canvas (renderer integration pending).
  No claim is made about in-game appearance or Windows
  execution.
- **Art direction review:** the sprites are deliberately bold and
  simple for 10px readability; a human art pass may still refine
  the rogue hood point and molefiend face noted above.
