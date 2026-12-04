# THE MOSSY CRYPT — PHASE 6 WS-4 PATCHES: controls + persistence + focus

Workstream WS-4 (controls + persistence + focus), Phase 6 design freeze
`docs/release/PHASE6-DESIGN.md` (§2 WS-4, §3 style rules, §5 test
strategy, §6 acceptance). Base commit `4ef4d49` (design freeze).
Branch `mc-phase6-ws4`, worktree
`~/workspace/dungeon-crawler-worktrees/mc-phase6-ws4`. Committed locally
only; never pushed.

## Files changed (exclusive WS-4 ownership)

| File | Change |
|---|---|
| `src/platform/persistence.js` | `settings.audio` + `getAudioSettings()` / `setAudioSettings()` |
| `app/index.html` | `#audioSettings` block + CSS |
| `src/presentation/interface.js` | `buildAudioSettings()` / `syncAudioSettingsUI()` + focus block |
| `src/core/boot.js` | Apply stored settings at boot + build the sliders |
| `tests/harness/mc-phase6-ws4.cjs` | NEW harness (58 checks) |
| `docs/release/PHASE6-PATCHES-ws4.md` | This file |

Nothing else was touched. In particular: `audio.js`, `synth.js`,
`sfx.js`, `ambience.js`, `music.js`, `turn-engine.js`, `combat.js`,
`input.js`, `load-order.json` are all untouched; gameplay RNG, game
state, turn costs and log text are untouched; `loseGame`/`winGame`
(WS-3 territory) are untouched — verified by harness check F1.

## 1. persistence.js — settings.audio

- `defaultAudio()` (new, single source of truth):
  `{ master:0.8, music:0.7, ambience:0.6, sfx:0.9, muted:false }` —
  the frozen defaults from design §2.
- `defaultMeta()` now includes `audio:defaultAudio()` in `settings`.
  Meta version stays **1**.
- `_sanitizeMeta()` sanitizes `settings.audio`: each level is kept
  only when a non-NaN number, clamped to 0..1; `muted` only when a
  boolean. Mistyped / missing / NaN fields fall back to the defaults
  **per field** (a bad `master` does not discard a good `music`).
- **Legacy migration** (`settings.sound:false` → `audio.muted=true`,
  one-way; `sound` itself is left untouched in the stored object):
  the migration fires **only when the stored meta has no `audio`
  object at all** (genuinely pre-Phase-6 meta). Once an `audio`
  object exists it is the source of truth, so a stored
  `audio.muted:false` is never re-muted by a stale `sound:false` on
  a later load — otherwise the save/load round-trip of all five
  fields would break, and the existing phase3-ws6 B2 check (which
  round-trips `settings.sound=false`) would change meaning. The
  migration is applied in `_sanitizeMeta` on every load; it is
  persisted the next time anything saves meta.
- `getAudioSettings()` returns a **clone** of the stored audio
  settings — mutating the returned object can never corrupt stored
  meta. Never throws.
- `setAudioSettings(patch)` merges a partial patch over the stored
  settings (unknown keys ignored; levels clamped 0..1, numbers only;
  `muted` boolean-only), saves via `saveMeta`, and returns the
  stored settings — or `false` when the patch is unusable
  (non-object) or persistence fails. Never throws.
- Existing meta (achievements / totals / dailyBest / runs) round-trips
  unchanged — harness A15/A16 proves it alongside the audio fields,
  and the pre-existing harnesses still pass (see §6).

## 2. app/index.html — #audioSettings

- Start-screen settings block `#audioSettings` (inside the start
  card, after the Seed/Daily rows, before "Enter the Crypt"), with
  four labelled range inputs, 0–100, step 1:
  `volMaster` 80 / `volMusic` 70 / `volAmbience` 60 / `volSfx` 90
  (the frozen defaults), each with a `<label>` (Master / Music /
  Ambience / Effects), an `aria-valuetext` percent, and an
  `<output>` showing the percent. Sliders are natively
  keyboard-focusable; `input[type="range"]:focus-visible` gets the
  same gold outline as buttons.
- The existing `#muteBtn` in the HUD is kept as the **only** mute
  control — no second mute control was added.
- Minimal CSS in the existing `<style>` block, same panel treatment
  as the other `.controls` rows (`--panel2` fields, `--gold`
  accents, `.arow` grid: label / slider / percent).
- No `innerHTML` anywhere for this UI (static markup only).
- Note: the block makes the start card slightly taller. F4 (start
  overlay clipped at 800px) is Phase 7 territory and was NOT fixed,
  per design §3.

## 3. interface.js — UI functions + focus block

- `buildAudioSettings()` / `syncAudioSettingsUI()` (globals, header
  updated): guarded no-ops when the markup (or the persistence
  helpers) is absent, as with every other Phase 3–5 UI addition.
  `buildAudioSettings()` is idempotent (a second call just re-syncs).
- Sliders apply **live on `input`**: the matching WS-1 engine setter
  (`setMasterVolume` / `setMusicVolume` / `setAmbienceVolume` /
  `setSfxVolume`, via `window[setter]`, guarded — absent
  pre-integration, so a no-op in this worktree) + `setAudioSettings`
  persist + `aria-valuetext` / `<output>` update. They persist again
  on `change`.
- The mute button is **not** rewired: `input.js` still owns the
  `toggleMute` click. `buildAudioSettings()` adds a second click
  listener (registered at boot, so it runs after the toggle) that
  persists the new mute state via `setAudioSettings({muted})` and
  calls `syncAudioSettingsUI()`, so the settings UI and the mute
  button never drift apart. `setMuted()` itself is untouched.
- **Focus block** (IIFE at the end of the file):
  - `window blur` → `suspendAudio()` (guarded).
  - `document visibilitychange` → hidden suspends, visible resumes.
  - `window focus` → `resumeAudio()` (guarded).
  - Resume happens **only if not muted**: muted is read via
    `isMuted()` when present (WS-1), else the `muted` global, else
    the stored settings. **Never resumes while muted.**
  - The whole block never throws; with the WS-1 engine absent every
    call is a guarded no-op.
- `loseGame` / `winGame` untouched (WS-3 owns the music calls there).

## 4. boot.js — apply stored settings at boot

- After the meta-restore block, before the first user gesture:
  `getAudioSettings()` → `setMasterVolume` / `setMusicVolume` /
  `setAmbienceVolume` / `setSfxVolume` / `setMuted`, every call
  `typeof`-guarded (pre-integration they are absent — no-ops) and
  wrapped in try/catch. `setMuted()` also refreshes the HUD mute
  button label to match the stored state.
- `buildAudioSettings()` is called at boot (guarded).
- **No AudioContext is created at boot**: no `audio()` / `tone()`
  call happens here; creation still waits for a user gesture
  (autoplay policy). Proven by harness B3 (zero constructor calls,
  `AC === null` after boot) and source check F4.

## 5. Harness — tests/harness/mc-phase6-ws4.cjs (58 checks, 58 PASS)

- Boots the real game script via `load-game.cjs` (as Phases 3–5
  did) with a stub DOM modelled on `mc-phase3-integration.cjs`.
- Embeds a **minimal inline fake AudioContext stub** (records
  construction + suspend/resume; no real audio) — the shared
  `fake-audio.cjs` does not exist in this worktree yet, per the task.
- The WS-1 engine functions (`setMasterVolume`, `setMusicVolume`,
  `setAmbienceVolume`, `setSfxVolume`, `suspendAudio`, `resumeAudio`,
  `isMuted`) do **not** exist in this worktree yet, so the harness
  installs **recording stubs** for them on the sandbox before loading
  the game script. It therefore proves the WS-4 wiring (boot + UI +
  focus call the right functions with the right values) without
  depending on the engine. At integration the real WS-1 functions
  take the stubs' place; the guarded calls resolve to them unchanged.
- Sections: A persistence (defaults, clamping incl. NaN/string/
  Infinity, legacy migration incl. the no-re-mute rule, round-trip
  of all five fields + achievements/totals/dailyBest/runs, clone
  semantics, corrupted/unknown-version fallback, patch validation);
  B boot applies settings with zero AC constructions + no-AC boot;
  C HTML markup (sliders, labels, aria, single mute button, CSS);
  D slider behaviour (live apply, persist on input/change, sync,
  mute-button sync + persistence, guarded no-op without markup);
  E focus (blur suspends, focus resumes, visibilitychange both ways,
  muted never resumes, never throws without the engine); F source
  invariants (loseGame/winGame untouched, no innerHTML in the new UI
  code, boot creates no AC, load order unchanged, meta version 1).

## 6. Test results (run in this worktree)

- `mc-phase6-ws4`: **58 PASS, 0 FAIL**.
- `mc-baseline`, `mc-phase1-defects`, `mc-phase3-integration`,
  `mc-phase4-integration`, `mc-phase5-integration`: see the
  coordinator report (run after the harness — counts recorded there).
  No test was re-baselined; no failing test was touched.

## Skipped / open gaps (for the coordinator / WS-5)

1. **Engine functions are stubs in this worktree.** The volume
   setters, `suspendAudio`/`resumeAudio`/`isMuted` are WS-1's; until
   WS-1 lands, the sliders and focus handlers call guarded no-ops
   and the real bus routing / mute gating is unproven. The
   integration harness (WS-5) must re-prove D1/D5/E1–E7 against the
   real engine, including that a slider move actually changes the
   gain-node values on the fake AC.
2. **No live-browser / Electron check.** Sliders, focus behaviour and
   the boot apply were proven only in the vm harness with stubs.
   Real-browser keyboard focus, slider dragging, and the autoplay
   policy (no AC pre-gesture) need WS-6's live check.
3. **Mute persistence relies on the UI click listener**, not on
   `setMuted()` itself: if mute is ever toggled through another path
   (e.g. a future keyboard shortcut calling `toggleMute()`
   directly), the stored `muted` will not update unless that path
   also persists it. WS-1 may choose to persist inside `setMuted()`
   instead — harmless duplication if it does (same value).
4. **Migration is load-time only.** A legacy `sound:false` meta
   migrates in memory on every load until something saves meta; the
   stored file keeps `sound:false` (by design — the field is left
   untouched). This is intentional, not a bug.
5. **F4/F5 and Phase 4 remainders untouched**, per design §3.
