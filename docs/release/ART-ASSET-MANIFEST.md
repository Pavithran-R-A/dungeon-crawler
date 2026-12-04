# Art Asset Manifest

## Phase 5 — procedural sprite register (WS-1 design, base 37e169b)

The game is moving from its placeholder Canvas 2D + emoji-glyph
renderer to original procedural vector sprites drawn in code
(`src/presentation/sprites.js`, see
`docs/release/PHASE5-DESIGN.md`). Every sprite below is original
vector art generated in code by the Phase 5 sprite modules: no
third-party art, no stock images, no AI-generated bitmaps, no copied
sprites, no emoji font glyphs. Provenance per sprite: "Original -
drawn in code, no third-party source". No binary art assets are
added by Phase 5; sprites are code, not files.

Status key: SPECIFIED = defined in PHASE5-DESIGN.md §3, not yet
implemented (implementation is WS-2/WS-3/WS-4 work). Module paths
are filled in by the implementing workstream when the sprite lands;
until then the module column reads `src/presentation/sprites.js`
(registry) as the integration point.

### Players (WS-3)

| Sprite id | Provenance | Status |
|---|---|---|
| player-knight | Original - drawn in code, no third-party source | SPECIFIED |
| player-rogue | Original - drawn in code, no third-party source | SPECIFIED |
| player-acolyte | Original - drawn in code, no third-party source | SPECIFIED |
| player-ranger | Original - drawn in code, no third-party source | SPECIFIED |

### Enemies (WS-3)

| Sprite id | Provenance | Status |
|---|---|---|
| enemy-skeleton | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-bat | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-slime | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-king | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-archer | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-charger | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-broodslime | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-mite | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-acolyte | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-molefiend | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-wisp | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-aegis | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-rat | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-wraith | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-ogre | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-thief | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-cultist | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-sporefiend | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-guardian | Original - drawn in code, no third-party source | SPECIFIED |
| enemy-imp | Original - drawn in code, no third-party source | SPECIFIED |

### Bosses (WS-3; enemy-king doubles as the floor-5 boss at boss size)

| Sprite id | Provenance | Status |
|---|---|---|
| boss-duchess | Original - drawn in code, no third-party source | SPECIFIED |
| boss-matriarch | Original - drawn in code, no third-party source | SPECIFIED |
| boss-sporemother | Original - drawn in code, no third-party source | SPECIFIED |
| boss-sovereign | Original - drawn in code, no third-party source | SPECIFIED |

### Tiles (WS-2)

| Sprite id | Provenance | Status |
|---|---|---|
| tile-floor-mossy | Original - drawn in code, no third-party source | SPECIFIED |
| tile-wall-mossy | Original - drawn in code, no third-party source | SPECIFIED |
| tile-floor-flooded | Original - drawn in code, no third-party source | SPECIFIED |
| tile-wall-flooded | Original - drawn in code, no third-party source | SPECIFIED |
| tile-floor-ember | Original - drawn in code, no third-party source | SPECIFIED |
| tile-wall-ember | Original - drawn in code, no third-party source | SPECIFIED |
| tile-floor-fungal | Original - drawn in code, no third-party source | SPECIFIED |
| tile-wall-fungal | Original - drawn in code, no third-party source | SPECIFIED |
| tile-floor-bone | Original - drawn in code, no third-party source | SPECIFIED |
| tile-wall-bone | Original - drawn in code, no third-party source | SPECIFIED |

### Props (WS-2)

| Sprite id | Provenance | Status |
|---|---|---|
| prop-stairs | Original - drawn in code, no third-party source | SPECIFIED |
| prop-torch | Original - drawn in code, no third-party source | SPECIFIED |
| prop-fountain | Original - drawn in code, no third-party source | SPECIFIED |
| prop-shrine-ember | Original - drawn in code, no third-party source | SPECIFIED |
| prop-shrine-blood | Original - drawn in code, no third-party source | SPECIFIED |
| prop-shrine-nameless | Original - drawn in code, no third-party source | SPECIFIED |
| prop-merchant | Original - drawn in code, no third-party source | SPECIFIED |
| prop-vault | Original - drawn in code, no third-party source | SPECIFIED |

### Items (WS-4)

| Sprite id | Provenance | Status |
|---|---|---|
| item-gold | Original - drawn in code, no third-party source | SPECIFIED |
| item-potion | Original - drawn in code, no third-party source | SPECIFIED |
| item-bomb | Original - drawn in code, no third-party source | SPECIFIED |
| item-bandage | Original - drawn in code, no third-party source | SPECIFIED |
| item-smoke | Original - drawn in code, no third-party source | SPECIFIED |
| item-relic | Original - drawn in code, no third-party source | SPECIFIED |
| item-relic-unidentified | Original - drawn in code, no third-party source | SPECIFIED |
| item-weapon | Original - drawn in code, no third-party source | SPECIFIED |

### Traps and effects (WS-4)

| Sprite id | Provenance | Status |
|---|---|---|
| trap-spike | Original - drawn in code, no third-party source | SPECIFIED |
| trap-poison | Original - drawn in code, no third-party source | SPECIFIED |
| trap-dart | Original - drawn in code, no third-party source | SPECIFIED |
| fx-elite-star | Original - drawn in code, no third-party source | SPECIFIED |

### Sprite system module

| Asset | Source / provenance | Status |
|---|---|---|
| `src/presentation/sprites.js` (registry: `SPRITES`, `registerSprite`, `drawSprite`, `spriteExists`; magenta-square + white-X fallback for unknown ids) | Original - drawn in code, no third-party source | SPECIFIED by WS-1 (PHASE5-DESIGN.md §2); implementation by the WS that lands the registry first |

Phase 5 total: 58 sprite ids (4 players, 20 enemies, 4 bosses,
10 tiles, 8 props, 8 items, 3 traps, 1 effect). Art-direction
document: `docs/release/PHASE5-DESIGN.md`. Acceptance checklist
there (§7) is NOT passed by this manifest: automated harnesses prove
coverage/determinism only; genuine visual quality still needs
human/Electron screenshot review.

## Existing assets (in repo)

| Asset | Source / provenance | Status |
|---|---|---|
| `icon.png` (256×256) + `icon.ico` (16/24/32/48/256) | Original hand-drawn PIL vector art (Worker E): stone crypt arch, moss, torches, Bone King crown | In repo; NOT stamped into the exe (needs Wine/Windows); owner approval still required |
| `store-assets/01–05` screenshots (1280×800) + `screenshots-1920/` (1920×1080) | Genuine gameplay captures (CDP-driven, Xvfb/Chrome) — see `store-assets/PROVENANCE.md` | Genuine; pre-Loop-2 file for the 1280 set; NO 1920 win-screen shot exists (0/12 Loop 3 attempts) |
| `store-assets/capsule/header-capsule.png` 460×215, `library-capsule.png` 600×900, `hero-capsule.png` 1920×622 | PIL compositions from genuine shots + icon + DejaVu Serif title | DONE but dimensions are NOT current Steam sizes — must be rebuilt to rechecked specs (Phase 13) |
| `store-assets/trailer/dungeon-crawler-trailer.mp4` (30 s, 1920×1080, 986,839 B, SHA-256 `cd52d89c…`) | Real floor-1 gameplay, Xvfb + ffmpeg; silent; no boss/win footage | DONE but floor-1 only — must be replaced with multi-floor footage (Phase 13) |

## Phase 5 implementation notes (WS-1)

Art-direction document (`PHASE5-DESIGN.md`) is delivered BEFORE the
asset library expands, as §9 requires. Sprite implementation is
WS-2/WS-3/WS-4 work against the §2 API contract and the §3 catalog
(58 ids). When a sprite is implemented, its manifest row moves from
SPECIFIED to IMPLEMENTED with its module path recorded; the
provenance column never changes — every sprite stays "Original -
drawn in code, no third-party source". Any non-code asset proposed
later needs source, licence and owner approval recorded here BEFORE
it is added.
