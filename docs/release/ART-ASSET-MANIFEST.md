# Art Asset Manifest (baseline)

## Current visuals — placeholder-grade, NOT commercial art

The game renders with Canvas 2D + emoji glyphs (💀🦇🟢👑🛡️🔥🪙🧪🗡️🪜),
system serif fonts, and procedural moss/stone tile fills. This is the
placeholder renderer the mission requires replacing (Phase 5).

## Existing assets (in repo)

| Asset | Source / provenance | Status |
|---|---|---|
| `icon.png` (256×256) + `icon.ico` (16/24/32/48/256) | Original hand-drawn PIL vector art (Worker E): stone crypt arch, moss, torches, Bone King crown | In repo; NOT stamped into the exe (needs Wine/Windows); owner approval still required |
| `store-assets/01–05` screenshots (1280×800) + `screenshots-1920/` (1920×1080) | Genuine gameplay captures (CDP-driven, Xvfb/Chrome) — see `store-assets/PROVENANCE.md` | Genuine; pre-Loop-2 file for the 1280 set; NO 1920 win-screen shot exists (0/12 Loop 3 attempts) |
| `store-assets/capsule/header-capsule.png` 460×215, `library-capsule.png` 600×900, `hero-capsule.png` 1920×622 | PIL compositions from genuine shots + icon + DejaVu Serif title | DONE but dimensions are NOT current Steam sizes — must be rebuilt to rechecked specs (Phase 13) |
| `store-assets/trailer/dungeon-crawler-trailer.mp4` (30 s, 1920×1080, 986,839 B, SHA-256 `cd52d89c…`) | Real floor-1 gameplay, Xvfb + ffmpeg; silent; no boss/win footage | DONE but floor-1 only — must be replaced with multi-floor footage (Phase 13) |

## Phase 5 requirements (not started)

Original player sprites, distinct enemy silhouettes, boss sprites, detailed
tilesets, props, animated torches, moss/roots/cracks, weapon/item icons,
particles, status-effect visuals, combat/death/victory animation,
cohesive typography + UI. Art-direction document BEFORE expanding the
asset library. Provenance + licensing tracked for EVERY asset.
