# Mossy Crypt Phase 5 — INDEPENDENT VERIFICATION (WS-6)

Independent reviewer: WS-6. Not the implementer; nothing below is taken on
trust from `PHASE5-INTEGRATION.md` — every claim was re-run, re-read or
re-captured. Worktree `~/workspace/dungeon-crawler-worktrees/mc-phase5-ws6`,
branch `mc-phase5-ws6`, HEAD `914f40055fc194ab15b7ca6df5490b553a2fc8bc`
(verified before any work). Base for the delta check: `37e169b` (Phase 4).
The `mc-phase5` worktree was not modified. No push; commit local only.
Linux Electron 45.5.0 only — **nothing here is Windows proof**.

## Verdict: PASS WITH FINDINGS

Phase 5's art claims verify: 58 original procedural sprites, all registered,
renderer draws every board entity through `drawSprite`, zero emoji in any
rendered path, full harness suite green, live play verified end-to-end by
independent driving. The one HIGH finding is **not a Phase 5 game defect**
— it is a pre-existing bug in the repo's own live-verification driver
(`verify/drive-verify.cjs`) that makes the integration doc's §5 claim
("live Electron drive-verify ALL CHECKS PASSED") **not reproducible as
stated**: the stock driver failed 4 of my 6 runs (see §3). I verified live
gameplay independently with a corrected driver (2/2 pass) plus deeper
automated play (descents to floors 2 and 3, 15 kills, death by elite archer)
and a sprite-removal fallback boot. The §5 claim needs the driver fixed and
a fresh saved log before it can stand. All other findings are LOW visual /
cosmetic, several already recorded as known gaps.

## 1. Harness suite — re-run in full (Task A)

Every `tests/harness/*.cjs` (29 files) run by me in this worktree.
`load-game.cjs` is a loader library (exit 0, no checks of its own).

| Harness | My result | Integration doc §4 | Match |
|---|---|---|---|
| loop2-gamepad-harness | PASS | PASS | yes |
| mc-baseline | PASS | PASS | yes |
| mc-phase1-defects | PASS | PASS | yes |
| mc-phase2-extraction | PASS (SKIP note E) | PASS | yes |
| mc-phase3-integration | 84/84 PASS | 84/84 | yes |
| mc-phase3-ws1 | 73 passed, 29 failed (exit 1, spent) | 73/29 | yes |
| mc-phase3-ws2 | Node CRASH (pre-existing) | CRASH (Node) | yes |
| mc-phase3-ws3 | 72 passed, 4 failed (spent) | 72/4 | yes |
| mc-phase3-ws4 | 58 passed, 7 failed (spent) | 58/7 | yes |
| mc-phase3-ws5 | 49 passed, 4 failed (spent) | 49/4 | yes |
| mc-phase3-ws6 | PASS (199 checks) | PASS | yes |
| mc-phase4-balance | **10/10 PASS** (see note) | 10/10 | yes |
| mc-phase4-integration | 90 PASS, 0 FAIL | 90/90 | yes |
| mc-phase4-ws1 | 73 passed, 12 failed (spent) | 73/12 | yes |
| mc-phase4-ws2 | 96 passed, 3 failed (spent) | 96/3 | yes |
| mc-phase4-ws3 | 6 passed, 9 failed (spent) | 6/9 | yes |
| mc-phase4-ws4 | **78 passed, 12 failed** (spent) | 78/12 | yes — delta verified, §2 |
| mc-phase4-ws5 | 78 PASS, 11 FAIL (spent) | FAILING | yes |
| mc-phase4-ws6 | NEG lines (spent) | NEG line | yes |
| mc-phase5-integration | **33/33 PASS** | 33/33 | yes |
| mc-phase5-ws1 | 11/11 PASS | 11/11 | yes |
| mc-phase5-ws2 | 43/43 PASS | 43/43 | yes |
| mc-phase5-ws3 | 231/231 PASS | 231/231 | yes |
| mc-phase5-ws4 | 65 PASS, 0 FAIL | 65/65 | yes |
| mc-phase5-ws5 | 36/36 PASS | 36/36 | yes |
| mc-ws1-pathfinding-rng | PASS | PASS | yes |
| mc-ws4-regression | PASS | PASS | yes |
| mc-ws5-presentation | 32 PASS, 1 FAIL — W-FOCUSe only (pre-existing) | 32/1 | yes |

Note on mc-phase4-balance: my first run hit **my own** 300 s per-harness
runner timeout (exit 124, mid-run — not a harness failure). Re-ran with no
timeout: `mc-phase4-balance: 10 PASS, 0 FAIL`. The harness needs ~10 min;
do not run it under a 300 s cap.

Spent harnesses (Phase 3/4 workstream anchors) fail exactly as documented;
no live suite is red: the live suites are mc-phase3-integration 84/84,
mc-phase4-integration 90/90, mc-phase4-balance 10/10,
mc-phase5-integration 33/33, plus the five Phase 5 workstream harnesses.

## 2. mc-phase4-ws4 delta 80/10 → 78/12 — verified against the real base

I created a second worktree at base `37e169b` and ran
`mc-phase4-ws4.cjs` there: **80 passed, 10 failed**. The 10 base failures
are exactly §1a, §1b, §1c, §2, §4 (anchor + patch-applies-once each).
At HEAD `914f400` the same 10 fail, **plus exactly two more**:

- `FAIL | A-renderer.js contains §6 anchor`
- `FAIL | patch applies once: §6 renderer fountain glyph`

Both §6 checks passed at base (the anchor was the pre-patch
`ctx.fillText("⛲", …)` text, which WS-5 replaced with the
`prop-fountain` sprite call). The delta is exactly the two §6 checks and
nothing else. The fountain now draws `prop-fountain` through the real
renderer (proven by mc-phase5-integration B4 and by live screenshots).
Not a regression — the documented spent-section pattern.

## 3. Live Electron driving — the stock driver is flaky (HIGH finding)

Environment: cached Linux Electron 45.5.0 zip from
`~/.cache/electron/3b240e2bf8f7a3bdbf4436b08f324ce6cefbc1d217c9b8ec4db54ca8fa1ca8de/`
(extracted to scratch, `--version` confirmed `v45.5.0`), Xvfb `:99`
1280x800, `--no-sandbox --disable-gpu`, port 9222+, worktree app dir.

### 3a. Stock `verify/drive-verify.cjs`: 2 pass / 4 fail on random floors

| Run | Result | Detail |
|---|---|---|
| 1 (stock) | FAIL — kill check | 300 steps, 0 bumps, kills 0, hp 40/40 |
| 2 (stock) | FAIL — kill check | 300 steps, 0 bumps, kills 0, hp 40/40 |
| 3 (stock, logged copy) | PASS | kill in 6 steps (Skeleton, +5 gold, hp 37) |
| 4 (stock, logged copy) | PASS | kill in 2 steps (Crypt Rat, +9 gold, hp 40) |
| 5 (stock, logged copy) | FAIL — kill check | 300 steps, 0 bumps, kills 0, hp 40/40 |
| 6 (stock, logged copy) | FAIL — kill check | 300 steps, 0 bumps, kills 0, hp 40/40 |

The other four checks passed in **all six** runs (launch, start screen,
Enter starts knight 40/40, arrow-key movement, hero survives). The
integration doc's "ALL CHECKS PASSED" is one lucky run, not a reproducible
result. A fresh screenshot from every run is in my scratch dir
(`~/workspace/ws6-scratch/shots*/`); the two committed screenshots were
re-captured by me (§6).

### 3b. Root cause: `bfsStep` backtrack returns the wrong step

The failing runs share one signature (per-step logging): the hero moves a
few tiles, then the driver returns the same direction ~300 times while the
hero never moves and **no enemy ever moves either** (no turns spent).
Example, run 5: hero `(6,7)`, BFS says `up` for steps 2–300; enemies
frozen at identical coordinates throughout. Run 6: hero `(21,13)`, BFS
says `up` for steps 7–300.

A live probe on a stuck state showed the target tile is a genuine wall
(`isFloor: false, gridVal: 0`, `tryMove` also cannot move) — so the
keypresses were **not** dropped (focus stayed `true`, `ev.repeat` was
`false` on every dispatched key, direct `tryMove` agreed). The driver's
BFS was returning a direction into a wall. Why: its backtrack mislabels
parent steps.

`verify/drive-verify.cjs`, `bfsStep` (Phase 2 era — **not** Phase 5 code):

```js
prev.set(k, [x, y, name]);            // [from-cell, direction from-cell -> k]
if (targets.has(k)) {
  let cur = [nx, ny, name], first = name;
  while (prev.get(cur[0] + ',' + cur[1])) {
    const p = prev.get(cur[0] + ',' + cur[1]);
    if (!p) break;
    first = cur[2];   // BUG: cur[2] is the direction INTO the old cur,
    cur = p;          // not into the new one — off by one level
  }
  return first;
}
```

`cur = p` carries the old cell's direction into the new cell, so `first`
ends up as the direction of the **last (or middle) step** of the path,
not the first. It is correct only for 1-step paths and straight-line
paths (where first == last). Proved in isolation with the verbatim
function: hero `(0,2)`, enemy `(4,2)`, wall row forcing the path up
first — it returns `"right"` (into the wall) instead of `"up"`.
Straight-line control returns correctly. The game's own `stepToward`
(`src/dungeon/pathfinding.js`) does **not** share this bug — it stores
parent cells only and walks back properly.

Consequence: whenever the shortest route to an enemy bends, the driver
steers the hero into a wall; wall bumps spend no turn, enemies never act,
state never changes, and the driver repeats the same wrong direction for
all 300 steps. The coordinator's claimed pass (kill in 9 steps) is
consistent with a straight-line / short-path floor.

**Suggested fix** (coordinator decides; do not apply to `mc-phase5`
without review): one line — `first = cur[2]` → `first = p[2]`
(`p[2]` is the direction from `p`'s cell into `cur`; walking back, the
last assignment is the direction out of the start cell). Verified in
isolation: bent path now returns `"up"`, straight control still `"down"`,
and 500 random grids never produce a step into a wall.

### 3c. Fixed driver: 2/2 ALL CHECKS PASSED

Same driver with only that one line changed (copy in scratch,
`~/workspace/ws6-scratch/drive-verify-fixed.cjs`):

- Run 1: kill in 4 steps (Skeleton, +7 gold, hp 34), ALL CHECKS PASSED.
- Run 2: kill in 6 steps (Crypt Rat, +12 gold, hp 38), ALL CHECKS PASSED.

Plus my own diagnostic driver (correct BFS): kill in 11 steps (bat).
And a 30-move input probe: every CDP arrow key registered
(`repeat=false`, focus stayed `true`, 26/30 moved; the 4 "stuck" were
genuine bump-attacks/walls, verified by position + enemy adjacency).
**The game is fine; the driver was the defect.**

### 3d. Deeper play: descent to floors 2 and 3, death on floor 3

A stairs-rushing bot (fixed BFS, bump adjacent enemies, drink at low HP)
descended floor 1 → 2 (step 23, hp 20) → 3 (step 60, hp 13) and died on
floor 3 at step 74 (15 kills, killed by an Elite Crypt Archer).
Screenshots: `ws6-floor2.png`, and `floor3.png` in scratch. A second
biome was **not** reached: floors 1–5 are all Mossy Crypt
(`src/dungeon/biomes.js`); Flooded Halls starts at floor 6, and reaching
it needs the floor-5 boss kill, which this bot did not attempt. Not a
defect — a coverage limit, recorded honestly.

## 4. Adversarial checks (Task C)

### (i) Sprites removed from load order — PASS
Temp copy (`~/workspace/ws6-scratch/no-sprites`) with all 4 sprite
`<script>` tags removed from `app/index.html` (load-order.json untouched —
the browser uses the tags). Booted under Electron: `drawSprite` /
`spriteExists` undefined, `_spritesOn()` false, **0 page exceptions**,
start screen renders, Enter starts (knight 40/40), bump-attack kill works
(Crypt Rat, +5 gold, log confirms), DOM text contains **no emoji**.
Screenshot `ws6-nosprite-fallback.png`: flat-palette coloured squares for
every entity (green slime, purple bat, grey rat, tan hero), torchlight
still works, `DOWN` label present. The fallback is exactly what
`renderer.js` promises (coloured rects, no emoji). No throw, no emoji.

### (ii) Every sprite at tile=10 — PASS
Own script (`~/workspace/ws6-scratch/ws6-tile10.cjs`, real engine via
`load-game.cjs`, own minimal DOM stub): all **58 registered ids** draw at
size 10 without throwing (21–85 recorded ctx calls each), deterministic
at s=10 (identical call sequences on repeat draws), unknown id does not
throw (magenta fallback). Registered ids match the 58-id catalog exactly
(4 players, 20 enemies, 4 bosses, 10 biome tiles, 8 props, 8 items,
3 traps, `fx-elite-star`).

### (iii) Emoji grep — PASS, matches the doc exactly
Python codepoint scan of `src/` + `app/index.html` (my first `grep -P`
returned nothing — locale issue; the Python scan is authoritative):

- 24 emoji-bearing `glyph:` lines: 20 in `src/combat/enemies.js`
  (lines 35–75), 4 in `src/combat/bosses.js` (lines 10, 15, 20, 25).
  `.glyph` is **never read for display** — the only other `.glyph`
  occurrence is the copy into enemy objects (`enemies.js:84`,
  `glyph:def.glyph`); no `fillText`/`innerText` path reads it.
- 1 `TRAP_GLYPH` line (`src/dungeon/features.js:40`: `▲ ☠ ➶`) —
  never read outside `features.js`; the renderer uses `TRAP_SPRITE`.
- 2 `★` text-star lines (`interface.js:160`, `unlocks.js:267`) —
  typographic class-select markers, asserted by live harnesses.
- Rendered-path `fillText` calls (`renderer.js:267,348,357,383,420`) are
  only `"DOWN"`, `"!"`, enemy labels, HP numbers and floating combat text.
  Zero emoji in any rendered path. Confirmed.

### (iv) Sprite-file static bans — PASS
- `Math.random`: only a comment (`sprites-items.js:13`, "no Math.random").
- `fillText`: only comments (`sprites-items.js:12`).
- `document` access: only the guarded atlas path
  (`sprites.js:89-93`: `typeof document === "undefined"` check +
  try/catch, returns null; never at load time — sprite functions
  themselves contain no document access). `Math` use is `sin`/`imuli`
  only, per the engine contract.

### (v) Committed screenshots are genuine — PASS
Pixel-diff of committed PNGs vs my fresh captures (same 1279×799):

- Start: **1.698% of pixels differ, max channel delta 15** — same layout,
  same daily seed `20261204`, same placeholder HP 32/32. That is rendering
  jitter between two genuine captures, not a copied file (a copy would be
  0% different).
- After-kill: ~39% differ vs my runs — expected: different random floors /
  seeds, same HUD layout, same sprite style, same 1279×799 frame.
- My fresh captures: `ws6-start.png`, `ws6-after-kill-fixed.png`,
  `ws6-floor2.png` (in `docs/release/phase5-screenshots/`).

### (vi) Known gaps re-checked
- `prop-vault` registered (`sprites-items.js:276`) but never drawn:
  confirmed — no renderer reference. Gap stands.
- No perf benchmark: stands (Phase 11 item). The integration doc's
  "14,510 ctx calls per staged frame" figure was **not** re-measured by
  me; do not quote it as verified.
- `verify/verify-live.log` in the branch is **stale** (last touched in
  commit `2dd7653`, the Nov 2026 v1.0.0 import — old demo path, emoji
  title `⚔️ The Mossy Crypt`, hp 32/32). There is **no saved Phase 5
  drive log in the branch**; see finding F2.

## 5. Visual judgement — §9 checklist (Task B)

Judged from 10 screenshots I captured or re-captured myself (start,
after-kill × several runs, floors 2 and 3, no-sprite fallback) plus the
two committed PNGs, all read as images.

| Checklist item | Judgement |
|---|---|
| First impressions | Strong: gold serif title, torch-lit board, cohesive dark palette. Hurt by the clipped title (see F4). |
| Composition | Board centred, HUD top, log bottom; good. |
| Visual hierarchy | Clear: HUD → board → log; HP bar prominent; enemy HP bars/numbers legible. |
| Character readability | Knight reads (shield, sword, shoulder torch flame); classes distinct by colour/silhouette at 32px; fine detail (rogue hood) not resolvable at 32px — consistent with WS-3's note. |
| Enemy readability | Good inside torchlight (colour + silhouette + HP bar: bat wings, slime blob, white skeleton, grey rat, brown charger). **Poor in darkness** — see F3. |
| Combat effects | Hit flash (orange tile under hero), floating damage numbers, gold/kill log lines all present. Floats can stack/overlap (see F5). |
| Interface spacing | HUD fits at 1280×800; Drink/Sound buttons fine; class/difficulty panels readable. Start overlay overflows (see F4). |
| Color contrast | Gold on dark green reads well; log text readable; red HP bars visible. Dark-area sprites are low contrast by design. |
| Environmental consistency | Mossy tiles (speckle/cracks), torch glow, stairs + `DOWN` consistent across floors 1–3. |
| Animation quality | Torch flame is animated in code (`t` param, 100 ms atlas buckets); I could not judge motion from stills — **not verified from video**. No animation errors in any driven run. |
| Overall visual cohesion | Cohesive: one palette, one line style. It reads as a drawn roguelike, not an emoji board. |

**Strongest points:** the palette + torchlight atmosphere is genuinely
cohesive; the sprite system is deterministic and fully harness-covered;
zero emoji in rendered output (verified independently, not on trust); the
no-sprite fallback degrades gracefully to coloured squares instead of
throwing or leaking emoji.

**Weakest points:** darkness readability (F3); the clipped start overlay
(F4); small-tile enemy detail (rats read as grey blobs — HP bars do most
of the identification work); floating-text clutter (F5).

## 6. Defect list

### F1 — HIGH — `verify/drive-verify.cjs` BFS backtrack returns the wrong step
- Location: `verify/drive-verify.cjs`, `bfsStep`, the `while (prev.get(...))`
  backtrack loop (`first = cur[2]; cur = p;`).
- Evidence: §3a–§3b. Stock driver 2/6 pass; isolation test returns
  `"right"` (into a wall) where `"up"` is correct; probe2 live diag
  (target tile `gridVal: 0`, `tryMove` agrees, focus/repeat clean).
- Impact: the integration doc §5 "ALL CHECKS PASSED" is not reproducible;
  the driver cannot gate live verification until fixed. Pre-existing
  (Phase 2 era), **not** a Phase 5 regression; the game is exonerated by
  §3c.
- Suggested fix: `first = cur[2]` → `first = p[2]` (verified in isolation
  + 500 random grids), or rewrite the backtrack to store parent cells
  only, as `src/dungeon/pathfinding.js:stepToward` does. Then re-run the
  stock driver 3× and save the log (see F2).

### F2 — MEDIUM — no saved Phase 5 drive log in the branch
- Location: `verify/verify-live.log` (stale, commit `2dd7653`).
- Evidence: the file still shows the Nov 2026 demo (`⚔️` title, hp 32/32).
  The §5 claim therefore has no saved log artifact.
- Suggested fix: after F1, run the stock driver, save its stdout to
  `verify/verify-live.log` (or a `phase5-` log file) and commit it.

### F3 — MEDIUM — enemies in darkness are nearly invisible (readability)
- Location: `src/presentation/renderer.js` torchlight/darkness rendering
  (visual; no single line).
- Evidence: floor-2 screenshot — enemies outside the torch radius show
  only a red HP bar + number (e.g. the `5` bars at top with no visible
  sprite); floor-3 screenshot — same for the `11`/`12` bars at the edges.
  Mission §9: "Lighting must communicate atmosphere without obscuring
  essential gameplay information." HP bars save it from being a gameplay
  blocker, but enemy *identity* is unreadable in the dark.
- Suggested fix: render a faint silhouette (e.g. 25–35% alpha sprite) for
  enemies outside the lit radius, or dim the HP bar and keep a minimum
  sprite visibility. Owner/design decision.

### F4 — LOW — start overlay taller than an 800px viewport; title clipped
- Evidence: my fresh `ws6-start.png` (identical to the committed one) —
  only the bottom of "The Mossy Crypt" and part of the sword SVG are
  visible; the top is cut. Pre-existing layout, already recorded as known
  gap #4. No change in Phase 5; noted for Phase 7 (UX).

### F5 — LOW — floating combat text overlaps
- Evidence: `ws6-after-kill-fixed.png` — `-6`, `-8`, `-3` and the hero HP
  `34` stack on the same tiles during a multi-hit frame.
- Suggested fix: stagger float positions / lifetimes per event
  (`renderer.js:420` float-text path).

### F6 — LOW — `DOWN` label can be obscured by an enemy on the stairs
- Evidence: floor-3 screenshot — a bat sits over the stairs tile and the
  `DOWN` label reads as `DO…` under it; the label also overlaps the
  stairs sprite itself.
- Suggested fix: draw the label after entities, or offset it above the
  tile when occupied.

### F7 — LOW — start-screen HUD shows placeholder HP 32/32
- Location: `src/core/boot.js:14`
  (`player = { …, hp:32, maxhp:32, …, classId:"knight" }`).
- Evidence: every start screenshot shows HP 32/32, which matches no class
  (knight 40, rogue 28, acolyte 30, ranger 30 — `classes.js`). The real
  stats apply on Enter (`state.js:62`, `hp:cls.hp`). Pre-existing, not
  Phase 5.
- Suggested fix: hide the HUD until a run starts, or initialise the
  placeholder from the selected class.

### Confirmed, already recorded (not new)
- G1 `prop-vault` never drawn (§4(vi)). G2 No perf benchmark (§4(vi)).
  G3 Rogue hood subtle at small sizes / molefiend face blends (WS-3
  notes; consistent with what 32px screenshots show — detail below
  silhouette level is not resolvable). G4 Start overlay height (F4).
  G5 Standing Phase 4 remainders untouched (bomb kill-path, cursed relics
  in unidentified pools, midnight-crossing daily edge, save shape v1 not
  persisting shrines/vaults/fountains/`lastReliefFloor`).

## 7. What was NOT verified
- No real-Windows / MSIX / Store verification; no human playtest (standing).
- Torch animation judged from code + stills only; motion not evaluated
  from video.
- Second biome (Flooded Halls, floor 6+) not reached by automated play
  (bot died on floor 3); biome tiles for flooded/ember/fungal/bone are
  proven only by the vm harness (all 10 biome tile sprites draw) and the
  registry, not by live screenshots.
- The "14,510 ctx calls per staged frame" figure was not re-measured.
- Boss sprites (duchess/matriarch/sporemother/sovereign) are proven by
  harness + registry only — no live boss-floor screenshot in this session.

## 8. Evidence and scratch
- Harness logs: `/tmp/ws6-h-*.log`; full-run summary `/tmp/ws6-harness-results.txt`;
  balance re-run log `/tmp/ws6-h-mc-phase4-balance-rerun.log` (10/10).
- Driver logs: `~/workspace/ws6-scratch/drive-verify-ws6.log` (run 1, FAIL),
  `drive-verify-ws6-run2.log` (run 2, FAIL), `drive-logged-run3.log` /
  `drive-logged-run4.log` (PASS), `drive-logged-run5/6` output in the
  background-run record (FAIL with STEPLOG traces), `drive-verify-fixed`
  runs (2/2 PASS, in `~/workspace/ws6-scratch/` logs), `descend3.log`
  (floors 2–3, death on 3), `probe1.log` (input probe),
  `probe2-run2.log` (stuck-state diagnosis), `nosprite.log` (fallback).
- Isolation proof: `/tmp/ws6-bfstest.cjs` (verbatim driver BFS fails the
  bent path) and `/tmp/ws6-bfsfix.cjs` (one-line fix passes + 500 random
  grids). My tile-10 script: `~/workspace/ws6-scratch/ws6-tile10.cjs`.
  My corrected drivers (scratch only, never in the worktree):
  `drive-verify-logged.cjs`, `drive-verify-fixed.cjs`, `descend-driver.cjs`,
  `diag-driver.cjs`, `probe-input.cjs`, `probe2.cjs`, `nosprite-driver.cjs`.
- Screenshots committed with this doc (all fresh captures of this head):
  `docs/release/phase5-screenshots/ws6-start.png`,
  `ws6-after-kill-fixed.png`, `ws6-floor2.png`,
  `ws6-nosprite-fallback.png`. Further fresh captures in
  `~/workspace/ws6-scratch/shots*/` (runs 1–6, fixed 1–2, descend floors).
- Electron 45.5.0 extracted from the cached zip to
  `~/workspace/ws6-scratch/electron-extract/` (scratch, not committed).
  `/tmp` filled up mid-task (512M tmpfs, pre-existing
  `/tmp/electron-linux` 274M) — extraction was moved to workspace scratch;
  the leftover `/tmp/electron-linux` is not mine and was not touched.

## 9. Verdict restated
**PASS WITH FINDINGS.** Phase 5 art is verified as claimed. The blocking
item for the release record is F1 (fix the live driver, re-run it, save the
log — F2); nothing in Phase 5 itself failed. Visual findings F3–F7 are
small and mostly pre-existing. **NOT RELEASE-QUALIFIED** (standing: no
Windows execution, Phases 6–16 remain).

## 10. Coordinator follow-up (after this report)

The coordinator applied the following to branch `mc-phase5` on top of
the verified HEAD `914f400` (cherry-picked this doc as `2057f7d`):

- **F1 FIXED** — `verify/drive-verify.cjs:78`: `first = cur[2]` →
  `first = p[2]`. Verified in isolation against a reference BFS:
  bent path returns the correct first step (`up`), straight control
  (`right`), 431 random reachable grids with 0 mismatches.
- **F2 FIXED** — fixed stock driver re-run 3× under Xvfb + cached
  Linux Electron 45.5.0: **3/3 ALL CHECKS PASSED** (kills in 11, 9, 8
  steps — real BFS walks, not short-path luck). Log saved to
  `verify/verify-live.log`, replacing the stale Nov 2026 demo log.
- **F3 MITIGATED** — darkness alpha `0.70` → `0.60`
  (`src/presentation/renderer.js`); fresh screenshot
  (`docs/release/phase5-screenshots/followup-after-kill.png`) shows
  dark-area enemies (skeleton, rats, slime) faintly readable while the
  torchlight mood holds. A fuller silhouette treatment is a design
  decision for a later pass if wanted.
- **F6 FIXED** — the `DOWN` label is now drawn after entities, so an
  enemy on the stairs can no longer cover it.
- **F7 FIXED** — boot placeholder HP initialised from the default class
  (`src/core/boot.js`: knight 40/40, was a hardcoded 32/32); live runs
  confirm the start screen now shows 40/40.
- **F4, F5 OPEN** — start-overlay clipping and float overlap remain as
  recorded (pre-existing / cosmetic, Phase 7 territory).
- The "14,510 ctx calls" figure IS measured — by the integration
  harness itself (`mc-phase5-integration.cjs` E2: two draws at the same
  timestamp issued identical 14,510-call sequences), not quoted
  second-hand.
- Re-run suite after the follow-up fixes: baseline, Phase 1 defects,
  Phase 2 extraction, Phase 3 integration 84/84, Phase 4 integration
  90/90, Phase 5 integration 33/33, WS-5 36/36, mc-ws5-presentation
  back to its base state (W-FOCUSe only) — all green.
