# THE MOSSY CRYPT — PHASE 7 DESIGN FREEZE: UX, ACCESSIBILITY, PERSISTENCE

Branch `mc-phase7`, base `cd913b6` (Phase 6 HEAD). Mission §11.
$0 spent. No third-party assets. No new binary assets.

## §0. Frozen decisions (coordinator — do not re-litigate in workstreams)

- **D-7.1 Cursed relics excluded from unidentified grants.** Phase 4 froze
  "cursed relics in unidentified pools apply their downside at grant
  while hidden — disclosed as unknown, kept as-is". That is a hidden
  downside the player cannot see, avoid, or learn from before it hits,
  which violates the Phase 4 design rule "No hidden odds" and the
  mission's fair-engagement rule. DECISION: `grantRelic(source,
  {unidentified:true})` draws only from non-cursed relics. Identified
  grants are unchanged (cursed relics still exist, still visible, still
  grantable from identified sources). The Nameless Shrine offer text
  stays truthful ("a strange, unidentified relic").
- **D-7.2 Daily result stamped to the run-start UTC date.** The
  midnight-crossing edge: a daily run started before UTC midnight and
  finished after it was silently dropped by `recordDailyResult`
  (it compares `summary.seed` to *today's* seed at end time).
  DECISION: `startDailyRun()` stamps `runStats.dailyDateKey`
  (YYYYMMDD of the UTC date at start); `recordDailyResult()` uses the
  stamped key when present and falls back to today's key otherwise.
  A run started on day D counts for day D, however long it runs.
- **D-7.3 Escape keeps G14 semantics.** Escape stays a no-op everywhere
  except closing the merchant overlay (Phase 3 WS-5 carve-out). Pause
  opens with **P** and a HUD **Pause button** — never with Esc.
- **D-7.4 Save v2.** `SERIAL_VERSION` 1 → 2. New fields:
  `shrines`, `vaults`, `fountains`, `lastReliefFloor`
  (plus `dailyDateKey` from D-7.2, carried in `stats`).
  `restoreRun()` accepts v1 saves via migration: missing fields
  default to empty arrays / 0 and the restore records
  `migratedFrom:1` on the restored run (visible in the save object,
  not in the log). One-time cost, documented: a pre-v2 suspended run
  resumed under v2 loses that floor's shrines/vaults/fountains (they
  were generated live under v1 and never serialised). Re-generating
  them on restore was rejected: placement consumed the main RNG during
  `genFloor()`, so any re-placement would land on different tiles and
  could collide with walls/player. Fresh v2 suspends are complete.
- **D-7.5 Suspend atomicity + no-checkpoint-exploit.** `suspendRun()`
  writes the primary `SUSPEND_KEY` AND a backup key
  (`SUSPEND_KEY + ".bak"`, defined in serialization.js, not
  persistence.js — WS-2 must not touch persistence.js), then reads the
  primary back and validates it before returning ok. `resumeRun()`
  falls back to the backup when the primary is corrupt/unreadable.
  Resume deletes BOTH keys. `suspendRun()` refuses unless
  `gameState === "playing"` (no suspend from start/dead/won screens,
  no suspend while a modal overlay is open — the pause menu is the
  only suspend entry point). Resume-then-resume must fail
  ("no suspended run").
- **D-7.6 Focus trap.** New module `src/presentation/focus.js`:
  `trapFocus(overlayEl)` / `releaseFocus()` / `getFocusTrapState()`.
  Tab / Shift+Tab cycle within the topmost visible overlay; focus is
  restored to the invoking element on close. The canvas
  (`tabindex="-1"`) stays the play focus target. Traps apply to:
  start, end, merchant, canvas-error, and every new Phase 7 overlay.
- **D-7.7 Accessibility settings.** `meta.settings.a11y` (meta version
  stays 1 — this is a settings field, not a meta migration):
  `{ textScale:1, darkness:0.6, contrast:1, reducedMotion:false,
  flashing:true, colorblind:false }`. Defaults preserve current
  behaviour exactly (darkness 0.6 = today's alpha; flashing true =
  today's hit flash; textScale 1 = today's sizes). Persisted via
  `loadMeta`/`saveMeta` sanitise path. Applied at boot and live.
  **No setting for screen shake**: no shake exists in the renderer,
  and the mission forbids advertising unvalidated features — do not
  add a shake control. Every a11y control must have a harness check
  AND a live proof.
- **D-7.8 F4/F5 fixes.**
  - F4 (start overlay taller than an 800px viewport, title clipped):
    `.overlay` gets `overflow-y:auto`; `.card` gets
    `max-height:calc(100dvh - 32px); overflow-y:auto`; start-card
    content compacts under a `@media (max-height:800px)` query
    (smaller h1/padding). The card must never clip at 800px height
    or at 320px width.
  - F5 (floating combat text overlaps): floats spawned on the same
    tile in the same frame get lane x-offsets spread across the tile
    (lane = index among same-tile live floats); concurrent floats on
    one tile are capped (oldest expires early rather than stacking).
    No float may ever be drawn exactly on top of another live float
    on the same tile.
- **D-7.9 New screens.** New overlays in `app/index.html`: tutorial
  ("How to Play"), pause menu (Resume / Suspend & Quit / Settings /
  Quit to Menu with confirmation), inventory/equipment (I key),
  achievements, run statistics, credits. A **Continue** button on the
  start screen, shown ONLY when `hasSuspendedRun()` is true, resumes
  the suspended run. Quit-to-menu asks for confirmation when a run
  is in progress (discarding a live run without suspending); the
  confirmation is a row inside the pause menu, not a separate overlay
  (fewer traps to manage).
- **D-7.10 New modules, load order 37 → 40.** New:
  `src/presentation/focus.js`, `src/presentation/a11y.js`,
  `src/presentation/screens.js` (inserted after `interface.js`,
  before `renderer.js`; script tags in `app/index.html` mirror
  load-order exactly). Consequence, recorded now: the old count
  anchors fail on the integrated tree — Phase 2 S1a, Phase 3 A1,
  Phase 5 H1 (expect 33), Phase 6 A1–A3 (expect 37). That is the
  documented spent pattern (Phases 3–6 §5/§6), NOT a regression;
  the integration harness proves 40 modules load and tags mirror
  load-order. Do not rewrite old harnesses to fake green.
- **D-7.11 No advertised feature without proof.** Every new control,
  screen, and setting needs a harness check in its WS harness plus
  (for WS-6) a live Electron proof. Do not claim keyboard-only,
  screen-reader, or settings behaviour that was only exercised in vm.

## §1. Workstreams (6)

| WS | Scope | Files owned | Harness |
|---|---|---|---|
| WS-1 | F4 + F5 layout/readability | `app/index.html` (CSS only), `src/presentation/renderer.js` (float block only) | `mc-phase7-ws1.cjs` |
| WS-2 | Persistence v2: save shape, migration, atomic suspend, D-7.2 daily stamp, no-exploit proofs | `src/core/serialization.js`, `src/core/daily.js` | `mc-phase7-ws2.cjs` |
| WS-3 | Focus trap + keyboard navigation (D-7.6) | `src/presentation/focus.js` (new), `src/platform/input.js`, `src/presentation/interface.js` (focus calls only), `app/index.html` (tabindex/aria only) | `mc-phase7-ws3.cjs` |
| WS-4 | Accessibility settings (D-7.7) + announce() | `src/presentation/a11y.js` (new), `src/platform/persistence.js` (a11y sanitise only), `src/presentation/renderer.js` (darkness/contrast/reduced-motion/flashing only), `src/presentation/interface.js` (announce only), `app/index.html` (settings UI + aria-live region only) | `mc-phase7-ws4.cjs` |
| WS-5 | Screens + run flow (D-7.9) + D-7.1 cursed-pool fix | `src/presentation/screens.js` (new), `src/progression/relics.js` (grantRelic pool only), `src/core/boot.js` (wiring only), `app/index.html` (overlays + Continue button only) | `mc-phase7-ws5.cjs` |
| WS-6 | Independent verification (after integration) | none (verification only) | re-run all + live Electron |

File-ownership is exclusive per region: two WSs may touch the same
file ONLY in the disjoint regions named above. `src/load-order.json`
and `app/index.html` script tags are INTEGRATION ONLY (coordinator) —
no WS touches them; WS harnesses must load their new module by
explicit path in the harness, not via load-order. `interface.js` is
shared by WS-3 (focus calls), WS-4 (announce): WS-3 may add
`trapFocus`/`releaseFocus` calls in `showEnd` and merchant open/close
only; WS-4 may add `announce()` and its call sites only.

## §2. Acceptance criteria (all must hold on the integrated tree)

1. F4: start overlay fully visible at 1280×800 AND 320×568 (live
   screenshots); no clipped title; card scrolls if content exceeds
   the viewport.
2. F5: no two live floats share the same draw position on the same
   tile (harness proof + live screenshot after a multi-hit frame).
3. Save v2: suspend → resume round-trips shrines, vaults, fountains,
   `lastReliefFloor`, `dailyDateKey`, RNG position, and every v1
   field; v1 save restores with `migratedFrom:1` and defaults.
4. Atomicity: corrupted primary suspend → backup restores; corrupted
   both → clean failure, live run untouched; interrupted write
   (storage throws mid-write) → old suspend intact or clean failure,
   never a half-written primary.
5. No exploit: resume deletes the suspend; second resume fails;
   suspend refused when not playing or while a modal is open;
   suspend → resume → suspend → resume works (re-suspend allowed).
6. Focus: Tab cycles within each overlay (start/end/merchant/
   canvas-error/tutorial/pause/inventory/achievements/stats/credits);
   Shift+Tab reverses; focus returns to the invoker on close; Esc
   still a no-op except merchant close (G14 preserved).
7. A11y: every `settings.a11y` field persists across boot; textScale
   changes HUD/log sizes; darkness changes torch alpha; contrast
   changes HUD/log contrast; reducedMotion kills torch flicker and
   float rise; flashing:false kills the hit flash; colorblind adds
   non-colour markers (shape/text) to trap/shrine/fountain tiles and
   HUD status icons; `announce()` writes to the aria-live region.
8. Screens: tutorial, pause (P + button), inventory (I), achievements,
   stats, credits all open/close; Continue appears only with a
   suspended run and resumes it; quit-to-menu confirms when a run is
   live; pause suspends-and-quits to the start screen.
9. D-7.1: 200 unidentified grants contain zero cursed relics;
   identified grants can still yield cursed relics.
10. D-7.2: a daily run whose end falls on the next UTC date is
    recorded under the start date; a non-daily run never touches
    daily bests.
11. Full suite stays green except the documented spent pattern
    (count anchors 33/37, WS stub artifacts — see Phase 6
    INTEGRATION §5; new drift documented the same way in
    PHASE7-INTEGRATION §5). No test re-baselined.
12. Live Electron verification (Linux only — never Windows proof):
    real runs exercising pause, suspend/resume, overlays, focus,
    a11y toggles, 800px + 1280px screenshots, 0 uncaught exceptions.

## §3. Standing gaps carried (not Phase 7 work)

- Bomb kill-path unification → Phase 8 (unchanged).
- Owner listening judgement on the four Phase 6 WAVs (V-9) — owner-only.
- `prop-vault` sprite never drawn (Phase 5 G1) — untouched.
- No per-frame perf benchmark (Phase 11) — untouched.
- No real-Windows / MSIX / Store verification — standing.
- Verdict remains NOT RELEASE-QUALIFIED (standing).

## §4. Process

- Each WS: own worktree off `cd913b6`, own branch `mc-phase7-wsN`,
  local commits only, own harness green in its tree, report exact
  commits + test results to the coordinator. Do not push.
- Coordinator integrates WS-1..WS-5 (merge order WS-1, WS-2, WS-3,
  WS-4, WS-5), writes the integration harness (90 checks target),
  re-runs the full suite, then spawns WS-6 for independent
  verification against the integrated HEAD.
- Disk: 51G free at start. Sparse checkout not needed for this repo;
  never duplicate large files; WAVs/screenshots stay small.
