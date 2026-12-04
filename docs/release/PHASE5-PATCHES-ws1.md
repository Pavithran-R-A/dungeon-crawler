# Phase 5 WS-1 — patches record (design workstream)

Branch: `mc-phase5-ws1`. Base: `37e169b` (Phase 4 HEAD, branch `mc-phase4`).
Worktree: `~/workspace/dungeon-crawler-worktrees/mc-phase5-ws1`.
Scope: design only — no sprite code, no renderer changes, no other
workstream's files touched.

## Files created / changed

1. `docs/release/PHASE5-DESIGN.md` (NEW) — the art-direction document
   §9 requires BEFORE the asset library expands. Contents:
   - Art direction: ancient ruins, moss, weathered stone, warm
     torchlight, deep shadows, supernatural threats.
   - Biome palettes recorded VERBATIM from `src/dungeon/biomes.js`
     at base (all five biomes, wall/wallAlt/floor/floorAlt/accent/
     torch hex values).
   - Typography: keep existing Georgia/serif HUD, with reasons
     (identity, $0 spend, no new asset, legibility).
   - Lighting principles: atmosphere never obscures gameplay info;
     torch radius is ambience not a mask; stairs glow; telegraphs
     outrank lighting; flicker is deterministic in `t`; reduced
     motion freezes animation.
   - Sprite API contract ratified in writing: `SPRITES`,
     `registerSprite(id, fn)`, `drawSprite(ctx, id, x, y, size, opts)`
     with opts `{t, flip, flash, tint}`, `spriteExists(id)`; sprite
     fn signature `fn(ctx, s, o)` in a 0..s box, vector paths only,
     no `fillText`, no `Math.random` (coordinate-hash variation),
     no `document` at load time; no-emoji rule; fallback for unknown
     ids = magenta square + white X, vector only, never throws.
   - Complete sprite-id catalog: 58 ids (4 players, 20 enemies,
     4 bosses, 10 tiles, 8 props, 8 items, 3 traps, 1 effect) with
     depicts / owning workstream / status / base colours taken from
     `src/combat/enemies.js`, `src/combat/bosses.js`,
     `src/dungeon/biomes.js` at base.
   - Readability rules: MIN_TILE = 10 px (`src/core/config.js`),
     bold silhouettes, max 2-3 colours + outline, bosses larger /
     more detailed, elites marked with `fx-elite-star`, telegraphs
     unchanged.
   - Provenance policy: every sprite original vector art drawn in
     code; no third-party assets.
   - Visual acceptance checklist (§9 items) + honest limitation
     note: harnesses prove coverage/determinism only; genuine
     visual quality needs human/Electron screenshot review.
   - One correction made during drafting: `item-relic-unidentified`
     was first drafted with a question-mark mark; withdrawn because
     §2.3 forbids text in sprites — it is now a cloth-wrapped gem
     with a wax seal.
2. `docs/release/ART-ASSET-MANIFEST.md` (UPDATED) — the
   placeholder-grade section replaced with the Phase 5 asset
   register: all 58 sprite ids, each with provenance "Original -
   drawn in code, no third-party source" and SPECIFIED status, plus
   the `src/presentation/sprites.js` registry module row. The
   existing icon / screenshot / capsule / trailer rows and their
   caveats are kept intact, verbatim.
3. `tests/harness/mc-phase5-ws1.cjs` (NEW) — Node harness asserting
   (a) the design doc lists every catalog id, (b) the manifest
   records the provenance phrase for every sprite id, (c) no emoji
   codepoints in the three WS-1 files. Run: `node
   tests/harness/mc-phase5-ws1.cjs` from the repo root. Exit 0
   only if all checks pass.

## Verification

- Harness result: PASS — `node tests/harness/mc-phase5-ws1.cjs`
  exits 0; all 11 checks pass (58/58 ids in design doc, 58/58 with
  provenance in manifest, no emoji in any of the three WS-1 files).
- No other files modified: `git status` shows only the three files
  above (plus the harness itself, listed in §1 item 3).
- No push. Committed locally only on branch `mc-phase5-ws1`.
