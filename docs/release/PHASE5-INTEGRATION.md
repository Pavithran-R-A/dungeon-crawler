# Mossy Crypt Phase 5 — INTEGRATION (art: emoji renderer replaced)

Coordinator integration of five workstreams, all based on Phase 4 HEAD
`37e169b`. Branch `mc-phase5`, HEAD `f0a3bd8` + integration commit (see §8).
Nothing pushed — parent pushes via the website.

## 1. What Phase 5 is

Mission §9: the emoji-based renderer must not remain the principal visual
identity. Phase 5 replaces every emoji in every player-visible surface
with original procedural vector sprites drawn in code — no binary assets,
no third-party art, $0 spent. The sprite system is deterministic
(coordinate-hash variation, no `Math.random` in sprite code) and
regression-covered.

## 2. Workstreams (all local commits, cherry-picked clean, no conflicts)

| WS | Commit | Scope | Harness (own tree) |
|---|---|---|---|
| WS-1 design | `49dced1` | Art-direction doc, 58-id catalog, asset register | mc-phase5-ws1 11/11 |
| WS-2 engine + tiles | `0df9cd5` | `sprites.js` engine, 12 tile/prop sprites | mc-phase5-ws2 43/43 |
| WS-3 entities | `2a32f01` | 29 entity sprites (4 classes, 20 enemies, 4 bosses, elite star) | mc-phase5-ws3 231/231 |
| WS-4 items/DOM/logs | `cf132b1` | 17 item/feature sprites, SVG HUD, log migration | mc-phase5-ws4 65/65 |
| WS-5 renderer | `11a348e` | renderer.js sprite integration, load-order 29→33 | mc-phase5-ws5 36/36 |

Sprite catalog (58 ids, all registered — verified by the integration
harness against the real engine): 4 players, 20 enemies, 4 bosses
(king reuses `enemy-king` at boss size), 10 biome tiles, 8 props,
8 items, 3 traps, `fx-elite-star`. `prop-vault` is registered but never
drawn by the renderer — see §7.

## 3. Coordinator integration fixes

These were done by the coordinator in the `mc-phase5` tree, on top of
the five cherry-picks:

1. **`app/index.html`: 4 sprite `<script>` tags added** before
   `interface.js` (WS-4 owned the file but did not add them; load-order
   already listed them). Without this the browser build would have run
   the renderer's no-engine fallback.
2. **Last two log emoji removed:** `src/combat/enemies.js:165`
   (`💥 The … explodes for 4!` → `The … explodes for 4!`) and
   `src/progression/unlocks.js:182` (`🔓 Starting boon unlocked:` →
   `Starting boon unlocked:`). Words and numbers unchanged.
   `mc-phase4-ws1.cjs` anchor + replacement updated to match (its
   section is spent; fail count unchanged, 73/12 — §5).
3. **`mc-phase4-integration.cjs` A1/A2: 29 → 33 modules** (EXPECTED
   array + labels + header comment) — same one-line-count-update
   precedent as Phase 4. Result: 90/90 PASS.
4. **`mc-phase5-ws5.cjs` R7b:** the integrated tree provides
   `TRAP_SPRITE` (WS-4), so the absent-map fallback test now clears it
   explicitly (`G.TRAP_SPRITE = undefined`) before drawing. The
   fallback branch is still genuinely exercised. Result: 36/36 PASS.
5. **`mc-ws5-presentation.cjs` ctx stub extended** — the harness's
   minimal stub lacked `translate`/`scale`/path methods, so `draw()`
   threw `ctx.translate is not a function` once the sprite engine
   landed. Added the 10 methods the sprite code calls (enumerated
   from the sprite sources, not guessed). The harness is back to its
   base state: single pre-existing W-FOCUSe failure, nothing else.

## 4. Test results — integrated tree

New harness `tests/harness/mc-phase5-integration.cjs`: **33/33 PASS**
(real engine + real renderer, wrapped `drawSprite`; all 58 ids drawn;
zero emoji in 622 recorded texts; two draws at the same timestamp
produce identical method sequences, call counts (14,510) and texts).

| Harness | Integrated tree | Base `37e169b` | Note |
|---|---|---|---|
| mc-baseline | PASS | PASS | |
| mc-phase1-defects | PASS | PASS | |
| mc-phase2-extraction | PASS | PASS | |
| mc-phase3-integration | 84/84 PASS | 84/84 | |
| mc-phase4-integration | 90/90 PASS | 90/90 | after fix §3.3 |
| mc-phase4-balance | 10/10 PASS | 10/10 | |
| mc-phase5-ws1..5 | all PASS | — | 11+43+231+65+36 |
| mc-phase5-integration | 33/33 PASS | — | new |
| loop2-gamepad-harness | PASS | PASS | |
| mc-ws1-pathfinding-rng | PASS | PASS | |
| mc-ws4-regression | PASS | PASS | |
| mc-ws5-presentation | 32/1 (W-FOCUSe only) | 32/1 | after fix §3.5; W-FOCUSe pre-existing |
| mc-phase3-ws1 | 73/29 | 73/29 | spent anchors, unchanged |
| mc-phase3-ws2 | CRASH (Node) | CRASH (Node) | pre-existing, identical |
| mc-phase3-ws3 | 72/4 | 72/4 | spent anchors, unchanged |
| mc-phase3-ws4 | 58/7 | 58/7 | spent anchors, unchanged (Phase 3's "59/6" was a miscount) |
| mc-phase3-ws5 | 49/4 | 49/4 | spent, unchanged |
| mc-phase3-ws6 | PASS | PASS | |
| mc-phase4-ws1 | 73/12 | 73/12 | spent anchors, unchanged |
| mc-phase4-ws2 | 96/3 | 96/3 | spent anchors, unchanged |
| mc-phase4-ws3 | 6/9 | 6/9 | spent, unchanged |
| mc-phase4-ws4 | 78/12 | 80/10 | **delta explained below** |
| mc-phase4-ws5 | FAILING | FAILING | spent, unchanged |
| mc-phase4-ws6 | NEG line | NEG line | spent, unchanged |

**mc-phase4-ws4 80/10 → 78/12:** exactly two checks moved, both the
§6 renderer-fountain anchor (`A-renderer.js contains §6 anchor` and
`patch applies once: §6 renderer fountain glyph`). WS-5 replaced the
pre-patch anchor text (`ctx.fillText("⛲", …)`) with the sprite call,
so the spent harness can no longer find its anchor. This is the
documented spent-section pattern, not a regression: the fountain now
draws `prop-fountain` through the real renderer, proven by
mc-phase5-integration B4 and by the live screenshots (§5).

No test was re-baselined to fake green. Every harness edit in this
phase (WS-4's log-string assertion migrations, WS-5's count updates,
§3.2–§3.5) is listed in its workstream's PATCHES doc or above, with
the assertion still verifying the same event/behaviour.

## 5. Live Electron verification (real rendered gameplay)

`verify/drive-verify.cjs` against the integrated tree under Xvfb +
cached Linux Electron 45.5.0: **ALL CHECKS PASSED** — app launches,
start screen visible, Enter starts the run (knight, 40/40 HP), hero
moves with arrow keys, bump-attack kill works (Crypt Rat, +6 gold),
hero survives. Log tail contains no emoji.

Screenshots (genuine captures, in this branch):
- `docs/release/phase5-screenshots/screenshot-start.png` — start
  screen: gold serif title with sword SVG, class/difficulty/daily-run
  panels, no emoji.
- `docs/release/phase5-screenshots/screenshot-after-kill.png` —
  gameplay: mossy tile variation, knight hero, rats, slime, gold piles,
  potion, bomb, weapon, stairs + DOWN label, torchlight radius, SVG
  HUD icons, emoji-free log.
- `docs/release/phase5-screenshots/followup-start.png` /
  `followup-after-kill.png` — re-captured after the WS-6 follow-up
  fixes (F1 driver fix, F3 lighting 0.60, F6 DOWN label, F7 HP 40/40);
  the after-kill shot shows dark-area enemies faintly readable.

**Correction to the §5 claim (coordinator follow-up):** the first
"ALL CHECKS PASSED" run was a short-path floor (kill in 2 steps), so it
did not exercise the driver's BFS. WS-6 proved the stock driver failed
4 of 6 random-floor runs (pre-existing `bfsStep` backtrack bug, Phase 2
era — `first = cur[2]` returned a middle step instead of the first).
The coordinator fixed it (`first = p[2]`, verified in isolation: bent
path returns the correct first step, 431 random grids 0 mismatches vs a
reference BFS) and re-ran the stock driver **3/3 ALL CHECKS PASSED**
(kills in 11, 9, 8 steps — real BFS walks). The fresh log is saved as
`verify/verify-live.log` (the old Nov 2026 demo log is replaced).

Visual observations (honest, from the screenshots): sprites are
clearly distinguishable and cohesive at 32px tiles; the game reads as
a drawn roguelike rather than an emoji board. Small-tile detail is
inherently limited (rats read as grey shapes; WS-3 notes the rogue
hood is subtle at small sizes and the molefiend's face blends into its
body). The start overlay is taller than an 800px viewport, so the
title is slightly clipped at the top edge — pre-existing layout, not a
Phase 5 change; noted for Phase 7 (UX). No claim is made about Windows
execution — this is Linux Electron only.

## 6. Emoji status

Zero emoji in any rendered path: `renderer.js`, `interface.js`
(except the ★ text star), `audio.js`, `app/index.html`, all log
strings, all fillText output (622 texts checked). Retained, by
coordinator decision, as inert data — never rendered:

- `glyph:` fields in `src/combat/enemies.js` / `src/combat/bosses.js`
  (24 lines) — verified: `.glyph` is only copied into enemy objects,
  never read for display. WS-1 recommended removal; the coordinator
  kept them — removal would churn pinned tests and save shapes for
  zero visual gain.
- `TRAP_GLYPH` in `src/dungeon/features.js` (1 line) — retained;
  the renderer uses `TRAP_SPRITE` instead.
- `★` text star (2 lines, class-select marker) — typographic, not
  emoji presentation; live harnesses assert it.

## 7. Known gaps (recorded, not fixed)

1. `prop-vault` sprite exists but is never drawn — vaults
   (`src/dungeon/mysteries.js`) have no board draw. Needs a renderer
   follow-up (or Phase 7) to show vaults on the board.
2. No per-frame vector-drawing performance benchmark — Phase 11
   acceptance step; the integration harness draws 14,510 ctx calls per
   staged frame (measured by the harness itself, E2), which is the
   number to watch.
3. No human artistic review yet — WS-6 did the independent review
   (PHASE5-VERIFICATION.md); owner playtest still to come. Automated
   harnesses prove coverage and determinism only.
4. Start overlay taller than an 800px viewport (pre-existing; §5).
5. WS-3 cosmetic notes: rogue hood subtle at small sizes; molefiend
   face blends into its body.
6. Floating combat text can overlap on multi-hit frames (WS-6 F5) —
   needs per-float staggering, left for a later pass.
7. Standing Phase 4 remainders untouched: bomb kill-path unification
   (Phase 8 decides), cursed relics in unidentified pools apply their
   downside at grant while hidden, WS-2 midnight-crossing daily edge,
   save shape v1 does not persist shrines/vaults/fountains/
   `lastReliefFloor` (Phase 7).
8. No real-Windows / MSIX / Store verification; no human playtest.

## 7b. WS-6 follow-up fixes (coordinator, after independent verification)

WS-6's report is cherry-picked into this branch as
`docs/release/PHASE5-VERIFICATION.md` (branch `mc-phase5-ws6` also
holds it). Dispositions:

- **F1 HIGH — FIXED:** `verify/drive-verify.cjs` `bfsStep` backtrack
  (`first = cur[2]` → `first = p[2]`); verified in isolation (bent
  path, straight control, 431 random grids, 0 mismatches) and live
  (fixed driver 3/3 ALL CHECKS PASSED, kills in 11/9/8 steps).
- **F2 MEDIUM — FIXED:** fresh drive log saved to
  `verify/verify-live.log` (3 runs, all passing).
- **F3 MEDIUM — MITIGATED:** darkness alpha 0.70 → 0.60
  (`renderer.js`); fresh screenshot shows dark-area enemies faintly
  readable while torchlight mood holds. Full silhouette treatment left
  to a design pass if the owner wants more.
- **F4 LOW — OPEN:** start overlay clipping (pre-existing layout,
  Phase 7).
- **F5 LOW — OPEN:** floating-text overlap (needs staggering).
- **F6 LOW — FIXED:** DOWN label now drawn after entities
  (`renderer.js`); an enemy on the stairs can no longer cover it.
- **F7 LOW — FIXED:** boot placeholder HP now initialised from the
  default class (`boot.js`: knight 40/40 instead of 32/32); verified
  in the live runs and the re-run suite.

## 8. Push manifest (parent pushes via the website)

- **Repo:** Pavithran-R-A/dungeon-crawler
- **Branch:** `mc-phase5` (worktree
  `~/workspace/dungeon-crawler-worktrees/mc-phase5`)
- **Base:** `37e169b` (Phase 4 HEAD)
- **HEAD:** the integration commit on this branch (amending `f0a3bd8`,
  the last WS cherry-pick, with this doc, the harness, the §3 fixes and
  the screenshots — exact SHA in the coordinator's handover report).
- **Files changed vs `37e169b`:** run `git diff --name-only 37e169b...HEAD`
  at push time (WS-1 4 + WS-2 4 + WS-3 3 + WS-4 17 + WS-5 6 files,
  plus integration: `tests/harness/mc-phase5-integration.cjs`,
  `docs/release/PHASE5-INTEGRATION.md`,
  `docs/release/phase5-screenshots/*.png`,
  `docs/release/PROGRESS.md`, and the §3 fixes)
- **Do NOT merge into `main`; no publish/submit.**

## 9. Verdict

Phase 5 acceptance (§9 visual requirements) is met on the automated
side: original sprites for every player/enemy/boss/tile/prop/item,
animated torch, cohesive palette, lighting preserved, zero emoji in
rendered output, full suite green, live Electron run green with
genuine screenshots. Visual quality beyond "proven present and
distinct" still needs the independent review (WS-6) and the owner's
eye. **Verdict: NOT RELEASE-QUALIFIED** (standing: no Windows
execution, Phases 6–16 remain).
