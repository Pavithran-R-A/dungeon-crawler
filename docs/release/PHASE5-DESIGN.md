# Phase 5 — Art Direction (PHASE5-DESIGN.md)

Author: WS-1 (design). Base: Phase 4 HEAD `37e169b` (branch `mc-phase4`).
Mission: `MASTER_EXECUTION_MISSION.md` §9 (Phase 5 — Professional Art Direction).
Status: DESIGN ONLY. This document ratifies the direction and the sprite
contract BEFORE the asset library expands. No sprite code is shipped by
WS-1; WS-2 (tiles/props), WS-3 (entities) and WS-4 (items/features/icons)
implement sprites against this contract. Nothing in this document is a
claim about visual quality already achieved — see §7.

## 0. What is being replaced

At base `37e169b` the game renders with Canvas 2D + emoji glyphs on
player-visible surfaces:

- `src/presentation/renderer.js` — board glyphs for stairs, items, traps,
  merchant, fountains, shrines, enemies, hero + torch; elite star marker;
  floating combat text.
- `app/index.html` — HUD buttons and titles.
- `src/presentation/interface.js` — end screens.
- `src/presentation/audio.js` — mute button.
- Log messages — emoji prefixes.

Every one of those glyphs is replaced by an original procedural vector
sprite drawn in code (see §2). No emoji glyph may remain on any
player-visible surface after Phase 5 integration. Text labels that are
plain ASCII (for example "DOWN" under the stairs, HP numbers, "!" alert
marks) are text, not emoji, and are governed by the readability rules
in §5, not by the no-emoji rule.

## 1. Art direction

### 1.1 Identity

Ancient ruins, moss, weathered stone, warm torchlight, deep shadows,
supernatural threats. The Mossy Crypt is a place that was once built by
people and has since been reclaimed: carved stone softened by moss,
roots prising apart flagstones, water finding its way in, embers that
never quite went out, and things in the dark that were never people.

### 1.2 Visual pillars

- **Weathered stone first.** Floors and walls are stone, never flat
  colour fields. Every tile carries cracks, chips, moss patches or
  root lines (deterministic variation — see §2.4).
- **Moss as the signature.** Moss green is the game's accent colour in
  the home biome and recurs as a unifying motif in every biome, even
  where the biome palette shifts.
- **Warm torchlight against deep shadow.** Light is warm amber; shadow
  is cool and dark. The contrast between the two is the game's depth
  cue. Nothing important is ever lit only by shadow colour.
- **Supernatural threats read as wrong.** Enemies are not cute and not
  gory. They read as wrong by silhouette, glow or asymmetry: hollow
  eyes, too many limbs, spores, unnatural colour. Bosses read as
  larger, more detailed versions of the same wrongness, never as a
  recolour of a normal enemy.
- **Restraint.** A sprite that cannot be read at 10 px is a failed
  sprite, however pretty it is at 64 px. Detail is earned by size:
  tiles are texture, entities are silhouette, bosses are detail.

### 1.3 Biome palettes (verbatim from `src/dungeon/biomes.js` at base)

These are the ONLY palette values the sprite modules may use for
tiles. Do not invent new biome colours. `wall` / `wallAlt` and
`floor` / `floorAlt` are the two-tone pair for deterministic tile
variation; `accent` is the biome's moss/trim colour; `torch` is the
biome's light colour.

| Biome (floors) | wall | wallAlt | floor | floorAlt | accent | torch |
|---|---|---|---|---|---|---|
| Mossy Crypt (1-5) | #454c40 | #3d4438 | #585d50 | #52584c | #5a7247 | #e9c46a |
| Flooded Halls (6-10) | #2e3d46 | #28363f | #3a4d57 | #354750 | #4a7a8c | #7fd4c0 |
| Ember Deep (11-15) | #4a2c22 | #40261e | #5d3a2c | #553527 | #c65a2e | #ff9a3c |
| Fungal Grotto (16-20) | #3d3a4d | #353244 | #4d4862 | #47425a | #9a7fd4 | #c9a7ff |
| Bone Cathedral (21-25) | #4a463c | #413d34 | #5e594a | #565145 | #d8cfae | #f2e6b8 |

Biome character notes (palette-driven, not new colours):

- **Mossy Crypt** — damp green-grey stone, warm amber torchlight.
  The baseline look; every other biome is a departure from this.
- **Flooded Halls** — cold blue-grey stone, teal torchlight; water
  sheen on floors, darker wall bases. Torch colour #7fd4c0 is cool,
  so warm accents must come from props (merchant lamp, shrine glow),
  not from the tile light.
- **Ember Deep** — hot red-brown stone, orange torchlight; ash and
  ember flecks. The warmest biome; enemy silhouettes need the
  darkest outlines here or they dissolve into the floor.
- **Fungal Grotto** — violet-grey stone, lavender torchlight; spores
  as the ambient motif. The most supernatural biome; keep tile
  detail sparse so glowing fungal props read clearly.
- **Bone Cathedral** — pale bone-cream accent on warm grey stone,
  pale gold torchlight. The brightest biome; shadows must stay
  genuinely dark or the "deep shadows" pillar collapses.

### 1.4 Typography — keep the existing Georgia/serif HUD

The HUD, menus and log already use Georgia / serif system fonts.
KEEP them. Reasons:

- Serif type is part of the identity: carved, old, bookish. A
  sans-serif HUD would fight the ancient-ruins direction.
- No new font asset is needed: $0 spend, no licensing, no download,
  no load failure mode on any platform.
- Serif at small sizes stays legible where a decorative display font
  would not, which matters at the minimum viewport.

Rules: headings may use small caps / letter-spacing for emphasis;
body and log text stay plain serif; numbers (HP, damage, gold) stay
in the same serif stack so the HUD reads as one voice. No new
typeface may be introduced without an update to this document and a
provenance entry in `ART-ASSET-MANIFEST.md`.

### 1.5 Lighting principles

1. **Atmosphere must never obscure gameplay information.** A tile's
   contents (enemy, item, trap, stairs) must be identifiable at a
   glance at minimum zoom, in every biome, with or without torch
   flicker. If a lighting effect makes a trap or an enemy harder to
   see, the effect is cut, not the information.
2. **Torch radius is ambience, not a mask.** Torches and the hero's
   torch warm the tiles near them; they never darken distant tiles
   below the base floor/wall palette. Darkness is a vignette at the
   edges of the board, never a fog over the middle of it.
3. **Stairs glow.** The exit stairs are always the brightest warm
   point on a floor (torch colour at full strength + a soft halo),
   so the player's objective is visible from anywhere on the board.
4. **Telegraphs outrank lighting.** Boss telegraphs, trap markers
   and elite markers are drawn AFTER lighting, at full brightness,
   in colours that do not occur in any biome palette. Lighting never
   dims a telegraph.
5. **Flicker is time-based, not random.** Torch animation uses the
   `t` (milliseconds) option passed to `drawSprite` (see §2). It
   must be a smooth deterministic function of `t`; it must never
   use `Math.random`, so replays and screenshots stay reproducible.
6. **Reduced motion respected.** When the reduced-motion setting is
   on, flicker amplitude goes to zero (steady torch) and sprite
   animation freezes to its `t = 0` pose. Lighting still applies;
   motion does not.

## 2. Sprite API contract (ratified)

New module: `src/presentation/sprites.js`. It is the ONLY place
sprites are defined and drawn from. The renderer, HUD and interface
call it; they never draw emoji glyphs and never draw entity art
inline again.

### 2.1 Registry

```js
SPRITES           // registry object: id -> sprite function
registerSprite(id, fn)   // registers fn under id; duplicate id is an error
drawSprite(ctx, id, x, y, size, opts)
spriteExists(id)         // true if id is registered
```

- `registerSprite(id, fn)` throws (or logs a hard error, per the
  module's error policy) on a duplicate `id` or a non-function `fn`.
  Silent overwrite is forbidden: two workstreams registering the
  same id must fail loudly at load time, not silently win.
- `spriteExists(id)` is the pre-flight check renderers use before
  drawing an optional sprite (for example a shrine variant).

### 2.2 Draw call

```js
drawSprite(ctx, id, x, y, size, opts)
```

- `ctx` — Canvas 2D context.
- `id` — sprite id from the catalog in §3.
- `x, y` — top-left corner of the sprite's box, in canvas pixels.
- `size` — side length of the square box, in canvas pixels.
- `opts` — optional object:
  - `t` — milliseconds (animation clock). Default `0`.
  - `flip` — boolean, mirror horizontally. Default `false`.
  - `flash` — boolean, draw the hit-flash variant (white overlay).
    Default `false`.
  - `tint` — CSS colour string, applied as a translucent overlay
    for status effects (for example poison green). Default none.

### 2.3 Sprite function signature

```js
fn(ctx, s, o)   // draws vector paths only, inside a 0..s box
```

- `ctx` — Canvas 2D context, already translated so the sprite's
  box origin is (0, 0).
- `s` — box side length in pixels. The sprite draws ONLY inside
  `0 <= x <= s`, `0 <= y <= s`. Nothing may bleed outside the box:
  no glow, halo or shadow may exceed it (halos are drawn by the
  caller, e.g. the stairs glow in §1.5 rule 3, not by the sprite).
- `o` — the same `opts` object passed to `drawSprite`
  (`{ t, flip, flash, tint }`).
- The function draws vector paths only: `fillRect`, `beginPath`,
  `arc`, `moveTo`, `lineTo`, `quadraticCurveTo`, `fill`, `stroke`.
  `fillText` / `strokeText` are FORBIDDEN inside sprite functions.
  A sprite is a picture, never text.
- The function must save/restore any context state it changes
  (`ctx.save()` / `ctx.restore()`), so one sprite cannot leak a
  fill style, transform or alpha into the next.

### 2.4 Determinism rule

- NO `Math.random` inside any sprite function or inside the sprite
  module at load time. All variation comes from a deterministic
  coordinate hash: the tile's (or entity's) grid coordinates are
  hashed to pick between the two palette tones, crack patterns,
  moss placement and similar variation. Same coordinates, same
  pixels, every run.
- Animation is a deterministic function of `o.t` only (sine-based
  flicker, bob, pulse). Same `t`, same frame.
- NO `document` access at module load time. The module must be
  loadable in Node harnesses (for coverage and determinism tests)
  without a DOM. `document` use, if ever needed by a caller, lives
  outside this module.

### 2.5 No-emoji rule

- No emoji codepoint may appear in any sprite module, in the
  renderer, HUD, interface or audio code paths that draw or label
  player-visible surfaces, or in the Phase 5 design/manifest/patch
  documents. The `glyph` fields in `src/combat/enemies.js` and
  `src/combat/bosses.js` are legacy data: WS-3's integration must
  stop the renderer from reading them, and a later cleanup may
  remove them. They are not to be copied into new code.
- The no-emoji rule covers code AND documentation for Phase 5
  deliverables, so that a grep for emoji codepoints over the
  Phase 5 file set returns nothing (enforced by the WS-1 harness,
  `tests/harness/mc-phase5-ws1.cjs`).

### 2.6 Fallback behaviour for unknown ids

`drawSprite` with an unregistered `id` MUST NOT throw, MUST NOT
draw nothing, and MUST NOT draw an emoji. It draws, in vector
paths only:

- a solid magenta square filling the box (`#ff00ff`), and
- a white X across it (two diagonal strokes, line width `s / 8`,
  minimum 1 px).

Magenta-plus-X is the universal "missing art" signal: it is
impossible to mistake for a real sprite, it is visible at 10 px,
and it shows up in screenshots so a missing sprite can never pass
unnoticed. The fallback also logs a warning (once per unknown id
per session) so the missing registration is diagnosable.

## 3. Sprite-id catalog

Every id below MUST exist in `SPRITES` after Phase 5 integration.
"Depicts" is the brief the implementing workstream works to; the
base colour is the starting colour taken from the existing data
(`src/combat/enemies.js`, `src/combat/bosses.js`, `src/dungeon/biomes.js`)
so sprites stay consistent with the game's existing colour language.
Status at WS-1 delivery: all ids are SPECIFIED (this document),
none are IMPLEMENTED yet — implementation is WS-2/3/4 work.

### 3.1 Players — WS-3 (entities)

| id | Depicts | Base colour | Status |
|---|---|---|---|
| player-knight | Armoured knight, heater shield left, short sword right, plume crest; broad stance | steel #b8c0cc, plume #e9c46a | specified |
| player-rogue | Hooded rogue, slim, dagger held low, scarf tail; crouched stance | dark grey #5c6b7a, scarf #7fb069 | specified |
| player-acolyte | Robed acolyte, hood up, mace raised, holy sigil on chest; upright stance | robe #8fce6e, sigil #f2e6b8 | specified |
| player-ranger | Hooded ranger, bow across body, quiver on back, cloak; ready stance | cloak #5a7247, bow #a8763e | specified |

Class identity at 10 px comes from silhouette + one accent:
knight = wide shield block, rogue = hood point + dagger line,
acolyte = robe triangle + sigil dot, ranger = bow arc across body.
Weapon is part of the sprite, not a separate item sprite.

### 3.2 Enemies — WS-3 (entities)

Base colours are the existing `color` values in
`src/combat/enemies.js` at base `37e169b`. Behaviour (chase, wander,
spit, ranged, charger, splitter, swarmer, healer, burrower, exploder,
shielder, blinker, bruiser, thief, summoner, aura, patroller,
skirmisher) is gameplay, not art — but the sprite should hint it
where cheap: archer carries a bow, aegis carries a shield, wisp
glows, broodslime bulges.

| id | Depicts | Base colour | Status |
|---|---|---|---|
| enemy-skeleton | Grinning skull, ribcage, thin limbs, rusty blade | #e8e4cf | specified |
| enemy-bat | Spread-wing bat, fangs, small body; wings up | #b088d8 | specified |
| enemy-slime | Green blob, wobbling dome, two dark eyes | #7fb069 | specified |
| enemy-king | The Bone King: crowned skeleton, greatsword, tattered cape; ALSO the floor-5 boss at boss size | #e9c46a | specified |
| enemy-archer | Hooded skeleton archer, bow drawn, quiver | #c9a86a | specified |
| enemy-charger | Boar-like beast, tusks, lowered head, bristled back | #a8763e | specified |
| enemy-broodslime | Large violet slime, smaller buds bulging inside | #9b7ede | specified |
| enemy-mite | Tiny violet slime droplet, one eye, skittering | #b388eb | specified |
| enemy-acolyte | Moss-robed cultist, leafy hood, wooden staff | #8fce6e | specified |
| enemy-molefiend | Burrowing mole-fiend, huge digging claws, snout | #8a7a5c | specified |
| enemy-wisp | Floating flame wisp, bright core, trailing sparks | #ff9f43 | specified |
| enemy-aegis | Armoured wight, tall shield, hollow visor slit | #9db8c9 | specified |
| enemy-rat | Grey rat, long tail curled, red eyes, hunched | #9c8e82 | specified |
| enemy-wraith | Pale hooded wraith, no legs, hollow face, drifting | #cfd8dc | specified |
| enemy-ogre | Hulking ogre, broad shoulders, knuckled fists | #7d8c5c | specified |
| enemy-thief | Masked thief, hood, dagger, coin purse at belt | #5c6b7a | specified |
| enemy-cultist | Ember cultist, red robe, horned hood, ritual dagger | #e05d44 | specified |
| enemy-sporefiend | Spore-capped brute, mushroom cap, spore puffs | #a3c14a | specified |
| enemy-guardian | Bone guardian, skull helm, halberd, bone pauldrons | #d8d2c0 | specified |
| enemy-imp | Small red imp, horns, forked tail, grin | #d94f30 | specified |

### 3.3 Bosses — WS-3 (entities)

Bosses are drawn at a LARGER box than ordinary enemies (see §5)
with added detail: crown / regalia, weapon, aura ring, distinct
silhouette. `enemy-king` doubles as the floor-5 boss at boss size;
it gets no separate `boss-king` id. Base colours are the existing
`color` values in `src/combat/bosses.js`.

| id | Depicts | Base colour | Boss floor | Status |
|---|---|---|---|---|
| boss-duchess | The Drowned Duchess: drowned queen, waterlogged crown, trailing veil, trident | #7fc8e8 | 10 | specified |
| boss-matriarch | The Ember Matriarch: crowned ember queen, molten seams, great sceptre | #e86a3c | 15 | specified |
| boss-sporemother | The Spore Mother: vast fungal matriarch, cap crown, spore halo | #b48ce8 | 20 | specified |
| boss-sovereign | The Crypt Sovereign: colossal crowned skeleton king, black cape, greatsword | #f2e6c9 | 25 | specified |

### 3.4 Tiles — WS-2 (tiles/props)

One floor id and one wall id per biome (short biome id: mossy,
flooded, ember, fungal, bone — matching `shortId` in
`src/dungeon/biomes.js`). Floor tiles carry the deterministic
variation (cracks, moss, roots, water sheen, ash, spores, bone
flecks) via the coordinate hash; wall tiles are darker, with a
carved top edge and moss/drip detail so walls read as raised stone,
not as dark floor.

| id | Depicts | Status |
|---|---|---|
| tile-floor-mossy | Mossy flagstone, green moss patches, hairline cracks | specified |
| tile-wall-mossy | Dark mossy wall block, carved top edge, hanging moss | specified |
| tile-floor-flooded | Wet flagstone, water sheen, dark grout, ripple flecks | specified |
| tile-wall-flooded | Dark wet wall block, tide stain, drip lines | specified |
| tile-floor-ember | Ash-dusted flagstone, ember flecks, heat cracks | specified |
| tile-wall-ember | Dark ember wall block, soot, glowing fissure fleck | specified |
| tile-floor-fungal | Violet flagstone, pale fungal spots, spore dots | specified |
| tile-wall-fungal | Dark fungal wall block, shelf mushrooms, spore dust | specified |
| tile-floor-bone | Pale bone-flecked flagstone, worn smooth centre | specified |
| tile-wall-bone | Dark bone wall block, carved bone inlay, skull chip | specified |

### 3.5 Props — WS-2 (tiles/props)

| id | Depicts | Status |
|---|---|---|
| prop-stairs | Stone stairwell descending, warm glow from below, carved arch | specified |
| prop-torch | Wall torch: iron bracket, flame (animated by `t`), warm halo handled by caller | specified |
| prop-fountain | Stone basin fountain, still dark water, carved rim | specified |
| prop-shrine-ember | Ember shrine: small brazier on a plinth, ember glow | specified |
| prop-shrine-blood | Blood shrine: dark altar stone, red offering bowl | specified |
| prop-shrine-nameless | Shrine of the Nameless: blank faceless statue, no offering | specified |
| prop-merchant | Hooded merchant behind a small stall, lantern, coin pouch | specified |
| prop-vault | Sealed stone vault door, iron bands, keyhole | specified |

Shrine variants are separate ids (not one shrine with a tint),
because the three shrines differ in shape, not just colour:
brazier vs bowl vs statue. A spent shrine draws nothing (existing
renderer behaviour, unchanged).

### 3.6 Items — WS-4 (items/features/icons)

| id | Depicts | Status |
|---|---|---|
| item-gold | Small pile of gold coins, one coin standing | specified |
| item-potion | Round red healing flask, cork, highlight | specified |
| item-bomb | Round black bomb, fuse, spark (animated by `t`) | specified |
| item-bandage | Rolled white bandage, red cross wrap | specified |
| item-smoke | Grey smoke puff, swirling, semi-transparent | specified |
| item-relic | Faceted gem relic, bright core, gold setting | specified |
| item-relic-unidentified | Same gem shape, dimmed, with a "?" — NO: text is forbidden in sprites. Dimmed gem with a cloth wrap and a wax seal instead | specified |
| item-weapon | Crossed sword silhouette on a dark plaque (generic weapon pickup) | specified |

Note on `item-relic-unidentified`: the first draft of this row said
"with a question mark". That is withdrawn — §2.3 forbids text in
sprites. The unidentified relic reads as "wrapped and sealed"
instead, and the HUD/log text (outside the sprite) supplies the
word "unidentified".

### 3.7 Traps — WS-4 (items/features/icons)

Traps are hidden until first triggered (existing behaviour,
unchanged). Once revealed they must be unmistakable.

| id | Depicts | Status |
|---|---|---|
| trap-spike | Floor spikes: three iron spikes jutting from a dark slot | specified |
| trap-poison | Poison vent: dark grate, green vapour curls (animated by `t`) | specified |
| trap-dart | Dart hole: dark wall slit with a loaded dart tip visible | specified |

### 3.8 Effects — WS-4 (items/features/icons)

| id | Depicts | Status |
|---|---|---|
| fx-elite-star | Five-point elite star marker, gold, drawn above elite enemies (replaces the text star the renderer currently draws) | specified |

Total catalog: 4 players + 20 enemies + 4 bosses + 10 tiles +
8 props + 8 items + 3 traps + 1 effect = **58 sprite ids**.

## 4. Sprite module layout (for WS-2/3/4)

- `src/presentation/sprites.js` — registry, `SPRITES`,
  `registerSprite`, `drawSprite`, `spriteExists`, fallback
  (§2.6), coordinate-hash helper, shared outline/shading helpers.
  Owned by whichever workstream lands the registry first; the
  others register into it. No sprite art lives in this file beyond
  the fallback.
- Sprite definitions register into `SPRITES` from the owning
  workstream's module(s) under `src/presentation/` (exact file
  split is the implementing workstream's choice, recorded in
  `ART-ASSET-MANIFEST.md` when it lands). Definitions must not
  reach into game state; they are pure drawing functions of
  `(ctx, s, o)`.
- The renderer calls `drawSprite` for every entity/prop/item/trap/
  tile it currently draws with a glyph. HUD buttons, end screens
  and the mute button use sprite ids from §3.6/§3.8 (or plain text
  labels) — never glyphs.
- Log-message prefixes: plain text words only (for example
  "[TRAP]", "[GOLD]") or no prefix. No emoji prefixes.

## 5. Readability rules

1. **Minimum tile is 10 px** (`MIN_TILE = 10` in
   `src/core/config.js`). Every sprite MUST read at 10 px: bold
   silhouette, at most 2-3 colours plus a dark outline, one focal
   feature (eyes, crown, weapon, flame). If it does not read at
   10 px, it is redrawn simpler — never enlarged by breaking the
   grid.
2. **Outline discipline.** Every entity, prop and item sprite gets
   a dark outline (near-black, 1 px at 10 px tile, scaling with
   `s`) so it separates from every biome floor, including Ember
   Deep's warm floor and Bone Cathedral's pale floor. No sprite
   may rely on its fill colour alone for separation.
3. **Colour discipline.** At most 2-3 colours per sprite plus the
   outline. The base colour in §3 is the dominant colour; the
   second colour is the accent (eyes, weapon, flame); a third is
   allowed only for bosses and props. Tile sprites use only their
   biome palette (§1.3).
4. **Bosses are larger and more detailed.** Bosses draw at a larger
   box than ordinary enemies (renderer decision, at least 1.5x the
   normal tile sprite) and may use up to 5 colours plus outline,
   aura ring and weapon detail. `enemy-king` at boss size follows
   the same rule.
5. **Elites are marked.** Elite enemies always carry `fx-elite-star`
   above them (gold, full brightness, drawn after lighting). The
   star is the ONLY elite marker; do not also recolour the enemy.
6. **Telegraphs unchanged.** Boss attack telegraphs, trap markers
   and the "!" alert are gameplay signals, not art. Their shape,
   colour, timing and placement do not change in Phase 5. Art must
   work around them, never restyle them.
7. **Contrast floor.** Entity sprites must contrast with the floor
   tile beneath them in every biome they can appear in. WS-3 must
   check each enemy against all five floor colours, not just its
   home biome: spawn weights (see `src/combat/enemies.js`) put
   most types in several biomes.
8. **Animation is secondary.** `t`-driven motion (torch flicker,
   slime wobble, wisp pulse, bomb spark, poison curl) is a bonus,
   never the carrier of identity. At `t = 0` (or reduced motion)
   the sprite must still be fully identifiable.
9. **Spacing.** Sprites sit inside their box with a small margin
   (roughly `s / 12` on each side) so adjacent sprites do not
   visually merge at 10 px. Bosses may fill more of the box; tiles
   fill it completely.

## 6. Provenance policy

- **Every sprite is original vector art generated in code by the
  Phase 5 sprite modules.** No third-party art, no stock images,
  no AI-generated bitmaps, no copied sprites, no emoji font glyphs.
  Each sprite is drawn from `moveTo` / `lineTo` / `arc` calls
  written for this game.
- **Per-asset record.** `ART-ASSET-MANIFEST.md` records every one
  of the 58 ids with provenance "Original - drawn in code, no
  third-party source", its owning workstream and its module path
  when implemented. A sprite that cannot show that record does not
  ship.
- **No binary art assets in Phase 5.** Sprites are code, not files.
  The existing binary assets (icon, screenshots, capsules, trailer)
  keep their existing provenance rows in the manifest, unchanged
  except where Phase 5 replaces them (screenshots and trailer are
  Phase 13 work, not Phase 5).
- **Licensing.** Original code art needs no licence grant and
  carries no third-party restriction. If any later workstream
  proposes a non-code asset, it must be recorded with source,
  licence and owner approval BEFORE it is added — it cannot be
  slipped in as "procedural".

## 7. Visual acceptance checklist (§9)

To be applied to genuine rendered gameplay (Electron screenshots /
recordings), never to isolated sprite sheets alone:

- [ ] First impressions — the first screen reads as a game, not a
  prototype: board, HUD and title feel like one product.
- [ ] Composition — board, HUD, log and menus sit in a coherent
  layout with no crowding or dead space at 1280x720 and 1920x1080.
- [ ] Visual hierarchy — stairs, player, nearest threat, then
  everything else. The eye lands on the objective first.
- [ ] Character readability — each class and each enemy is
  identifiable at a glance at minimum tile size (10 px).
- [ ] Enemy readability — no two enemy types are confusable at
  10 px; bosses are unmistakably bosses.
- [ ] Combat effects — hits, flashes, floating numbers and deaths
  are visible without obscuring the board.
- [ ] Interface spacing — HUD buttons, inventory and menus have
  consistent padding; nothing overlaps at the minimum viewport.
- [ ] Colour contrast — text and sprites meet readable contrast
  against every biome floor and wall colour (§1.3).
- [ ] Environmental consistency — tiles, props and lighting match
  the biome they are in; no mossy tile in Ember Deep, no ember
  fleck in Flooded Halls.
- [ ] Animation quality — torch flicker, wobble and pulses are
  smooth, deterministic and calm; nothing strobes or distracts.
- [ ] Overall visual cohesion — the whole game looks like it was
  drawn by one hand, in one palette family, on purpose.

### Honest limitation note

Automated harnesses can prove coverage (all 58 ids registered),
determinism (same seed + same `t` = same pixels), the no-emoji rule
and the fallback behaviour. They CANNOT prove that the art looks
good. Genuine visual quality still needs human review of real
Electron screenshots and gameplay recordings, by the owner and by
an independent reviewer, before any claim of commercial visual
quality is made. This document makes no such claim. If the sprites
as implemented look placeholder-grade, the honest verdict is
placeholder-grade, and the rework loop in §9 of the mission
continues. Never describe Linux Electron runs as Windows proof.

## 8. Open decisions for the Phase 5 coordinator

1. Which workstream lands `src/presentation/sprites.js` first
   (registry + fallback + hash helper) so the others can register
   into it without merge conflicts.
2. Whether the legacy `glyph` fields in `enemies.js` / `bosses.js`
   are removed in Phase 5 or kept as dead data until a later
   cleanup (WS-1 recommendation: remove them at integration, so
   no future renderer can accidentally read them).
3. Whether HUD icons use the item sprite ids or plain text labels
   (either is acceptable; mixing both on one screen is not).
4. Screenshot set for the §7 checklist: which floors / biomes /
   bosses the acceptance screenshots must cover (WS-1
   recommendation: at least one floor per biome, one boss floor,
   one elite encounter, one trap reveal).

## 9. Traceability

- Mission §9 (Phase 5 — Professional Art Direction).
- Base commit `37e169b` (Phase 4 HEAD).
- Palettes: `src/dungeon/biomes.js` (verbatim, §1.3).
- Enemy colours / behaviours: `src/combat/enemies.js`.
- Boss colours / floors: `src/combat/bosses.js`.
- Minimum tile: `MIN_TILE = 10`, `src/core/config.js`.
- Current emoji surfaces: `src/presentation/renderer.js`,
  `app/index.html`, `src/presentation/interface.js`,
  `src/presentation/audio.js`.
- Manifest: `docs/release/ART-ASSET-MANIFEST.md` (Phase 5 register).
- Harness: `tests/harness/mc-phase5-ws1.cjs`.
