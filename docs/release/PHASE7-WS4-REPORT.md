# THE MOSSY CRYPT — PHASE 7 WS-4 REPORT: Accessibility settings (D-7.7) + announce()

Worktree `mc-phase7-ws4`, branch `mc-phase7-ws4`, base `cd913b6`.
Commit: `7c5a7aa` (plus this report — see git log).
Scope: accessibility settings + announce() only, per PHASE7-DESIGN.md §1 WS-4 row
and the WS-4 task brief. $0 spent. Local commits only, never pushed.

## What was built

- **New module `src/presentation/a11y.js`** — `defaultA11y()`,
  `getA11ySettings()` (clone), `setA11ySettings(patch)` (merge + clamp +
  persist via `saveMeta`, returns stored settings or `false`),
  `applyA11ySettings()` (publishes the applied settings as
  `window.__a11y` — the renderer-readable global — and applies the DOM
  effects), `resetA11ySettings()`, `buildA11ySettings()` /
  `syncA11ySettingsUI()`. Self-wires at load through a guarded IIFE
  (same pattern as interface.js's blur/focus IIFE), so **no boot.js
  change was needed**. Every function never throws.
  - Frozen shape: `{ textScale:1, darkness:0.6, contrast:1,
    reducedMotion:false, flashing:true, colorblind:false }`.
    Clamps: textScale 0.75–1.5, darkness 0–0.9, contrast 0.5–2;
    booleans boolean-only; mistyped/missing fields fall back per-field.
  - Contrast: the HUD/log change is a single body class
    `a11y-high-contrast`, on at contrast >= 1.5 (documented threshold).
  - Text scale: inline font-size on #hud (base 15px) and #log (base
    14px) — the only two DOM text surfaces the setting covers.
  - Colourblind HUD labels: `#consBombLabel` / `#consBandageLabel` /
    `#consSmokeLabel` (short text, class `lbl`, hidden by default)
    are un-hidden exactly when colorblind is on.
  - **No screen-shake setting**: none exists in the renderer, and the
    mission forbids advertising unvalidated features.
- **`src/platform/persistence.js` (a11y sanitise only)** —
  `defaultA11y()`, `defaultMeta()` gains `settings.a11y`,
  `_sanitizeMeta()` merges `settings.a11y` per-field (same pattern as
  the Phase 6 audio sanitise). Meta version stays 1. Nothing else
  touched there.
- **`src/presentation/renderer.js` (a11y hooks only)** — guarded
  `_a11y()` reads `window.__a11y` every frame; defaults = today's
  behaviour exactly when a11y.js is absent. Effects: darkness →
  torch alpha (default 0.6 = today's literal 0.60); reducedMotion →
  torch flick fixed at its mean (0.125) and float rise 0 (fade only);
  flashing:false → both hit-flash draws skipped (flash value still
  decays, so re-enabling never replays a stale hit — a discrete flash
  draw DOES exist: enemy flash + player flash, so no fallback was
  needed); colorblind → trap = triangle outline, shrine = circle,
  fountain = square, each plus a corner letter glyph (T/S/F), all in
  white so shape — never colour — differentiates. `_a11yProbe`
  records what `draw()` actually used each frame (torchAlpha, flick,
  floatRise, floatY, flashDrawn, markers) for the harness.
- **`src/presentation/interface.js` (announce only)** —
  `announce(msg, priority)` writes to `#srAnnouncer` (polite) or
  `#srAnnouncerAssertive` (assertive); returns true/false, never
  throws. Call sites: `showEnd` announces death/win assertively and
  achievement unlocks politely (from the newAchievementsLine block —
  `fireAchievementEvent` lives in serialization.js, not mine);
  boss-floor entry announced assertively exactly once per entry from
  `updateHUD` (floor-change tracking in `_a11yLastFloor`).
  `logMsg` deliberately does NOT call announce (the #log is already
  aria-live=polite). `loseGame`/`winGame` untouched (they go through
  `showEnd`).
- **`app/index.html` (settings UI + aria-live region only)** —
  `#a11ySettings` block on the start screen (3 sliders: Text size
  75–150, Darkness 0–90, Contrast 50–200; 3 checkboxes: Reduced
  motion, Flashing effects [checked], Colourblind markers), same panel
  treatment as `#audioSettings`; `#srAnnouncer` /
  `#srAnnouncerAssertive` visually-hidden live regions (`.sr-only`
  CSS); the three HUD colourblind label spans; small
  `body.a11y-high-contrast` CSS block (HUD/log colours only).
  Script tags and `src/load-order.json` untouched (integration-only).

## Harness

`tests/harness/mc-phase7-ws4.cjs` — **93 PASS, 0 FAIL**. Loads a11y.js
by explicit path, not via load-order. Covers: sanitise/persist
round-trip incl. mistyped fields; apply → `window.__a11y` + body
class + HUD/log sizes + HUD labels; renderer defaults = today's
values with no `window.__a11y`; torch alpha / flick mean / float-rise
draw-position proof / flash skip (player AND enemy) / markers
(3 live features, 0 when off or spent); announce() regions +
showEnd death/win/achievement + boss-floor once-per-entry;
settings-UI wiring + sync + guarded no-op without markup; source
invariants (load-order 37 modules v1, 37 script tags, no a11y.js tag,
meta v1, loseGame/winGame + logMsg untouched, no shake control, no
innerHTML in new code).
Run: `node tests/harness/mc-phase7-ws4.cjs`

## Full-suite comparison (baseline cd913b6 vs WS-4 tree 7c5a7aa)

Method: every `tests/harness/mc-*.cjs` run in a pristine `cd913b6`
worktree and in this tree (runner: `run-suite.sh`, 600s per-harness
timeout; `mc-phase4-balance.cjs` re-run standalone in both trees
with a 1500s timeout because it exceeds 600s under CPU contention).
Baseline: 32 harnesses, 11 exit 0. WS-4 tree: 33 harnesses (mine
added), 12 exit 0. **Every pre-existing harness has the identical
exit code and identical failure set in both trees.** All baseline
failures are pre-existing at cd913b6 (stale 33-module count anchors,
WS patch harnesses run against the integrated tree, etc. — the
documented spent pattern plus known pre-existing failures, e.g.
mc-phase6-ws4 47 PASS / 11 FAIL at baseline too). The single
differing failure *name* is the same non-deterministic check in both
trees with different random coordinates: mc-phase3-ws5 R2
"item on enemy at (15,13)" (baseline) vs "(15,3)" (WS-4 tree) —
same pre-existing generation-overlap failure, not a regression.
`mc-phase4-balance`: 10 PASS, 0 FAIL in both trees; all 24 CELL
lines byte-identical (only wall time differs: 304.3s vs 135.3s,
contention, not a result).

| Harness | Baseline (cd913b6) | WS-4 tree (7c5a7aa) |
|---|---|---|
| mc-baseline.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase1-defects.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase2-extraction.cjs | exit 1, 1 fail(s) | exit 1, 1 fail(s) |
| mc-phase3-integration.cjs | exit 1, 1 fail(s) | exit 1, 1 fail(s) |
| mc-phase3-ws1.cjs | exit 1, 35 fail(s) | exit 1, 35 fail(s) |
| mc-phase3-ws2.cjs | exit 1, 7 fail(s) | exit 1, 7 fail(s) |
| mc-phase3-ws3.cjs | exit 1, 4 fail(s) | exit 1, 4 fail(s) |
| mc-phase3-ws4.cjs | exit 1, 7 fail(s) | exit 1, 7 fail(s) |
| mc-phase3-ws5.cjs | exit 1, 5 fail(s) | exit 1, 5 fail(s) |
| mc-phase3-ws6.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase4-balance.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase4-integration.cjs | exit 1, 2 fail(s) | exit 1, 2 fail(s) |
| mc-phase4-ws1.cjs | exit 1, 15 fail(s) | exit 1, 15 fail(s) |
| mc-phase4-ws2.cjs | exit 1, 3 fail(s) | exit 1, 3 fail(s) |
| mc-phase4-ws3.cjs | exit 1, 9 fail(s) | exit 1, 9 fail(s) |
| mc-phase4-ws4.cjs | exit 1, 12 fail(s) | exit 1, 12 fail(s) |
| mc-phase4-ws5.cjs | exit 1, 11 fail(s) | exit 1, 11 fail(s) |
| mc-phase4-ws6.cjs | exit 1, 5 fail(s) | exit 1, 5 fail(s) |
| mc-phase5-integration.cjs | exit 1, 1 fail(s) | exit 1, 1 fail(s) |
| mc-phase5-ws1.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase5-ws2.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase5-ws3.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase5-ws4.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase5-ws5.cjs | exit 1, 1 fail(s) | exit 1, 1 fail(s) |
| mc-phase6-integration.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-phase6-ws1.cjs | exit 1, 3 fail(s) | exit 1, 3 fail(s) |
| mc-phase6-ws2.cjs | exit 1, 3 fail(s) | exit 1, 3 fail(s) |
| mc-phase6-ws3.cjs | exit 1, 3 fail(s) | exit 1, 3 fail(s) |
| mc-phase6-ws4.cjs | exit 1, 11 fail(s) | exit 1, 11 fail(s) |
| mc-phase7-ws4.cjs | — | exit 0, 0 fail(s) |
| mc-ws1-pathfinding-rng.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-ws4-regression.cjs | exit 0, 0 fail(s) | exit 0, 0 fail(s) |
| mc-ws5-presentation.cjs | exit 1, 1 fail(s) | exit 1, 1 fail(s) |

No test was re-baselined. The pristine baseline worktree
(`mc-baseline` off cd913b6) was removed after the comparison; it can
be recreated with `git worktree add <path> cd913b6`.

## Remaining gaps / notes for the coordinator

- **Integration-owned (not WS-4):** add `src/presentation/a11y.js`
  to `src/load-order.json` (after `interface.js`, before
  `renderer.js`, per D-7.10 — load order becomes 38 at this step,
  40 after all Phase 7 modules land) and mirror the script tag in
  `app/index.html`. The a11y.js IIFE self-wires, so no boot.js change
  is needed; the integration harness should prove the 38-module load.
  Until then, `a11y.js` is loaded in the harness by explicit path
  only — the settings UI and renderer hooks are **not live in the
  shipped page yet** (the markup is, the module is not).
- **Live proof outstanding (WS-6 territory):** per D-7.11 every a11y
  control needs a live Electron proof — the harness proves behaviour
  in vm only. Screen-reader behaviour (real SR announcing from the
  live regions, repeated identical messages) was NOT validated with
  a real screen reader; `announce()` sets `textContent` directly, so
  a repeated identical message may not re-announce in some SRs.
  Keyboard-only / focus behaviour of the new checkboxes/sliders was
  not live-tested (they are native controls, so this is low-risk).
- **Contrast is a threshold, not a gradient:** values 0.5–1.49 store
  faithfully but only >= 1.5 flips the high-contrast class; values
  below 1 do not lower contrast anywhere (there is no low-contrast
  mode — deliberately, to avoid advertising reduced readability).
- **Incident (mine, to be aware of):** while cleaning up stray
  harness processes I ran a broad `pkill -f "node tests/harness/…"`
  that also matched a sibling workstream's (WS-3) suite runs and
  killed several of its harness processes (observed: mc-phase4-ws4,
  mc-phase4-ws6 x2, mc-phase6-ws3, mc-ws5-presentation, mc-phase6-ws1,
  mc-phase6-ws3). WS-3's per-harness logs under /tmp/ws3-pristine
  and /tmp/ws3-after may have truncated entries for those harnesses;
  WS-3 should re-run the affected ones. My own suite results above
  were produced after the incident and are unaffected (the WS-4
  suite re-ran cleanly end-to-end afterwards).
- **Design decisions taken (within the frozen brief):**
  `window.__a11y` chosen as the renderer-readable global (documented
  in a11y.js and renderer.js); high-contrast threshold 1.5;
  reduced-motion flick fixed at the mean 0.125; flashing:false still
  decays flash values; tile markers are white shapes + corner
  letters (T/S/F); HUD labels are visible short text (Bomb/Bandage/
  Smoke), not visually-hidden; boss-floor announce reuses
  `objectiveText()` wording.
