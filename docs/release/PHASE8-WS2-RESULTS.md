# The Mossy Crypt — Phase 8 WS-2: Generation Validation Results

Driver: `tests/harness/mc-phase8-ws2.cjs` (vm load-game harness, real
generation code: `src/dungeon/generation.js` + `biomes.js` + `features.js`
+ `mysteries.js` + `pacing.js`). Machine-readable results:
`verify/mc-phase8-ws2-results.json`.
Design: `docs/release/PHASE8-DESIGN.md` (D-8.1..D-8.10 frozen).
Base: `31286b3` (Phase 8 design freeze). Game version 1.0.0.

## Verdict: PASS — 10,000 / 10,000 generation cases pass, zero impossible seeds

## §1 Configuration matrix

- 400 seeded runs × 25 floors = **10,000 generated floors**.
- 400 runs = 3 difficulties (Delver / Wanderer / Nightmare) × 4 classes
  (Knight / Rogue / Acolyte / Ranger) × 33 seeds, plus 4 extra runs
  (Wanderer × 4 classes, seed 34) = 396 + 4.
- RNG seed for (difficulty d, class c, seed-number n):
  `seed = 1000003 + d*100000 + c*10000 + n` (d, c zero-based in the
  listed order). Every case is reproducible from its
  (difficulty, class, floor, seed) tuple.
- Each run walks floors 1..25 in order, simulating progression between
  floors (due weapon picked up, potions collected, hp restored), so
  later floors generate against realistic mid-run player state.
- Per-floor checks V1–V13 (see the harness header): `validateFloor()`,
  independent harness BFS (all floor tiles / stairs / boss / merchant
  reachable, start not enclosed), stairs/boss correctness, merchant
  schedule + stock, elite bounds, secret-room / trap / shrine / vault /
  fountain placement, enemy/item structure, ≥1 potion per floor,
  weapon-due presence, biome band.
- Determinism: 10 runs (250 floors) re-run in fresh boots — 0
  mismatched floors. Same seed + same actions = identical generation.
- `genFloor` retries: **10,000 / 10,000 cases validated on the first
  attempt** (`lastGenAttempts` = 1 everywhere). The G04 bounded-retry
  path never fired in this sweep.

## §2 Pass counts

| Slice | Pass / total |
|---|---|
| Delver | 3300 / 3300 |
| Wanderer | 3400 / 3400 |
| Nightmare | 3300 / 3300 |
| Knight / Rogue / Acolyte / Ranger | 2500 / 2500 each |
| Mossy Crypt (1–5) | 2000 / 2000 |
| Flooded Halls (6–10) | 2000 / 2000 |
| Ember Deep (11–15) | 2000 / 2000 |
| Fungal Grotto (16–20) | 2000 / 2000 |
| Bone Cathedral (21–25) | 2000 / 2000 |
| Every floor 1–25 | 400 / 400 each |

## §3 Feature presence (over 10,000 floors)

- Merchant: **2000 / 2000** merchant-floor cases (400 each on floors
  3, 8, 13, 18, 23); 0 merchants on any other floor.
- Secret rooms: 4984 / 10000 (49.8%, design: 50% of floors).
- Vaults: 3328 / 10000 (33.3%, design: ~35% of floors).
- Shrines: 4956 / 10000 (49.6%, design: 50% of floors).
- Fountains: 1600 / 10000 (relief pacing; merchant floors are relief
  floors, so fountains appear only where the relief gap exceeds 3).
- Enemy counts: boss floors 4–5 (1 boss + 3 minions, ±vault guard);
  non-boss floors rise from 3–15 (floor 1) to 50–83 (floor 24).
- Floor tiles: 82–224 per floor (grid 26×17).

## §4 Defects found and fixed (first sweep, pre-fix: 549 / 10,250 failing cases)

The first sweep ran with two harness bugs (see §5) and found two
genuine generation defects, both in merchant placement. Both are fixed
in this worktree; the final sweep above is post-fix, 10,000/10,000.

### Defect 1 — Items/enemies placed on the merchant tile (V5 overlap)

- **Cause A — consumable loot:** `spawnConsumableLoot` (features.js)
  runs AFTER `placeMerchant` and checked enemy/item/trap, but not the
  merchant. A consumable could land exactly on the merchant tile.
  Reproduced: Delver/Knight floor 23 seed 1000006 — smoke bomb at
  (3,3), the merchant tile.
- **Cause B — vault relic/guard:** `placeVaults`' `freeVaultTile`
  (mysteries.js) likewise never excluded the merchant tile. A vault
  relic could land exactly on the merchant tile. Reproduced:
  Delver/Knight floor 8 seed 1000008 — relic `giants-belt` at (19,7),
  the merchant tile (vault room centre).
- **Impact:** the item is permanently unpickable — the player can never
  step onto the merchant tile (bumping opens the shop instead) — and
  the tile is doubly occupied. A vault guard on the merchant tile would
  have been the same class of defect.
- **Fix:** both placements now skip the merchant tile
  (`merchantAt(x, y)` guard; same pattern `placeShrines` and
  `placeFountain` already used). `src/dungeon/features.js`,
  `src/dungeon/mysteries.js`.
- **Verification:** both seeds re-probed post-fix — merchant present,
  `enemyAt`/`itemAt`/`trapAt` on the merchant tile all null; the full
  10,000-case sweep shows 0 overlaps.

### Defect 2 — Merchant missing on a scheduled merchant floor (V5)

- **Cause:** `placeMerchant` (features.js) picked ONE candidate room
  and gave up if that room was full, even when free tiles existed
  elsewhere. Reproduced: Delver/Knight floor 23 seed 1000007 —
  merchant null despite **21 free tiles** on a 101-tile floor
  (66 enemies). Pre-fix, 139 of 2000 merchant-floor cases (6.95%)
  carried a V5 defect (missing merchant or merchant-tile overlap);
  in the first 200 recorded failures, 27 were missing-merchant cases,
  concentrated on deep floors 18/23.
- **Impact:** no shop on a scheduled merchant floor; the floor also
  lost its relief-floor note (fountain pacing partially covered it).
- **Fix:** `placeMerchant` now tries every candidate room (seeded
  order) and falls back to a deterministic row-major sweep for the
  first free floor tile, so a merchant floor has a merchant whenever
  any free tile exists. `src/dungeon/features.js`.
- **Verification:** seed 1000007 floor 23 re-probed post-fix —
  merchant present at (10,4) with full 3-item stock; full sweep shows
  2000/2000 merchant floors present.

## §5 Harness bugs found during the first sweep (not game defects)

- **Double-counted determinism re-run:** the first run tallied 10,250
  cases instead of 10,000 — the 10 determinism re-runs were tallied a
  second time. Fixed: `runOne(..., count)` skips tallying on re-runs.
- **Bone King function stats:** `ENEMY_TYPES.king.hp` / `.atk` are
  functions of the floor (`hp:function(f){ return 50; }`), so the V4
  expected-value computation compared numbers against function objects
  (410 spurious V4 failures, all floor 5). Fixed: call the function
  with the floor number.
- Pre-fix totals for the record: 549 failing cases / 10,250 tallied
  (410 V4-harness-bug cases, 139 genuine V5 cases — missing merchants
  and merchant-tile overlaps combined; the recorded first-200 subset
  contained 27 missing-merchant and 20 overlap cases).

## §6 Regression check

`tests/harness/mc-phase7-integration.cjs`: **96/96 PASS** after the
fixes (run in this worktree). No other harness was re-run; no other
source was touched. The older Phase 3 A1 / Phase 5 H1 / Phase 6 A1
load-order anchors remain documented-stale per D-8.6 (they expect
33/37 modules vs 40 now) and were not rewritten.

## §7 Open items

- None from this workstream. No impossible seeds, no unreachable
  stairs/boss/merchant, no enclosed player start in 10,000 cases.
- Note for WS-3/WS-4: deep non-boss floors generate up to 83 enemies
  (floor 19/22 maxima) — a balance/performance observation from the
  generation data, not a generation defect; enemy-count ranges per
  floor are in `verify/mc-phase8-ws2-results.json`.
