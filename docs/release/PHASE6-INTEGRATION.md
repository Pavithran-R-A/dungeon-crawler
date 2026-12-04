# THE MOSSY CRYPT — PHASE 6 INTEGRATION: PROFESSIONAL AUDIO

Branch `mc-phase6`, base `3f828fa` (Phase 5 HEAD), design freeze `4ef4d49`.
Integrated by the Phase 6 coordinator, 2026-12-05 ~02:00 IST.
Mission §10. $0 spent. No third-party audio. No binary assets — every
sound is synthesised at runtime with WebAudio (oscillators + filtered
noise). All original work; provenance: written for this game in Phases 1–6.

## §1. Merges (all local, clean, no conflicts)

| Merge | Branch | Head | Contents |
|---|---|---|---|
| WS-1 | `mc-phase6-ws1` | `24a02b9` | 4-bus engine, synth.js, fake-audio.cjs, ws1 harness 66/66 |
| WS-2 | `mc-phase6-ws2` | `4d5fda6` | sfx.js (12 new effects), call sites, ws2 harness 51/51 |
| WS-3 | `mc-phase6-ws3` | `b1b85fa` | ambience.js, music.js, hooks, ws3 harness 49/49 |
| WS-4 | `mc-phase6-ws4` | `ade6dfb` | settings.audio, settings UI, boot apply, focus, ws4 harness 58/58 |
| WS-5 | integration (this doc) | — | load-order, integration fixes (§2), integration harness 60/60 |

Integration branch HEAD before the WS-5 commit: `ce97087` (merge WS-4).
Design freeze: `4ef4d49`. All four WS branches were verified by the
coordinator before merging (HEAD + clean tree + own harness re-run).

## §2. Integration fixes (WS-5 — all in the integration commit)

1. **Load order** (`src/load-order.json`): `synth.js`, `sfx.js`,
   `ambience.js`, `music.js` inserted after `audio.js` (37 modules).
   **Script tags** (`app/index.html`): the same four tags added after
   the audio.js tag — the WSs updated load-order only in their trees,
   and the game loads via index.html in the browser, so without this
   the new modules would never load in the real game. Caught by the
   integration harness A3 (it failed until the tags were added).
2. **`sfx.bossRoar`** (design §2 named it; the WS-2 brief dropped it):
   defined in `sfx.js` (low roar figure + lowpass noise texture) and
   called once from `descend()` on boss-floor entry, next to WS-3's
   `bossIntro` — it complements the music swell, it does not duplicate
   it. The sfx table now holds 24 names (11 legacy + 13 new).
3. **Noise texture** (`sfx.js`): `_sfxNoise()` helper layers a guarded
   `synthNoiseBurst` under footstep / armor / trap, routed through the
   sfx bus node only — never `ac.destination` directly (that would
   bypass mute); when the bus does not exist yet the texture is
   silently skipped and the tone() figure alone is the sound.
4. **Blast-kill coin** (`src/combat/enemies.js`, WS-2 §6 gap 3): the
   R-1 blast-kill loot path paid gold with no cue; a guarded
   `sfx.coin()` now fires there. Proven by integration harness H3.
5. **Ambience stops on end screens** (`interface.js` loseGame/winGame):
   design §2 says ambience persists across floors within a run only;
   WS-3 followed its hook list and left it running. One guarded
   `stopAmbience()` per end function. Proven by G7/G9.
6. **Menu music for mouse-only visitors** (`interface.js`
   `_audioApplySlider`): dragging a volume slider is a user gesture
   on the start screen, so it now also calls `maybeStartMenuMusic()`
   (guarded; the motif only ever starts while gameState is "start").
   Keydown already did this (input.js).
7. **Shared noise buffer** (`ambience.js`): `__ambienceNoiseBuffer`
   now prefers WS-1's `synthNoiseBuffer(ac, 0xC0FFEE)` and falls back
   to its byte-identical local copy when synth.js is absent.
8. **Mute persists on every path** (`audio.js` `setMuted`): the
   WS-4 gap 3 — mute persistence rode only on the mute-button click
   listener. `setMuted()` now persists via guarded `setAudioSettings`
   too, so any future non-UI toggle path persists as well.
9. **Sparse checkout**: `scripts/` was missing from the worktree
   sparse set, so `mc-phase2-extraction` crashed at S4 (ENOENT
   `scripts/stage-win32.js`) in every WS worktree. Added `scripts/`
   to the mc-phase6 sparse checkout; extraction passes. WS-6's
   worktree needs the same.

### Deviations from the design freeze (accepted, recorded)

- **WS-4 migration rule**: legacy `settings.sound:false` migrates to
  `audio.muted=true` ONLY when no `audio` object exists yet. A literal
  unconditional migration would re-mute a stored `audio.muted:false`
  on every load (since `sound` stays in the stored object), breaking
  the round-trip requirement. Proven by integration harness D8.
- **WS-3 ambience on end screens**: see fix 5 above (design §2
  reading adopted at integration).
- **Menu music start**: starts on first keydown OR first slider input
  on the start screen — never on page load (autoplay policy). A
  visitor who only looks at the start screen hears nothing until
  they interact; documented honestly, not a defect.

## §3. What was built (merged game)

- **Engine** (`audio.js`): lazy AudioContext, 4 buses (master →
  destination; music/ambience/sfx → master). `tone()` keeps its exact
  6-arg signature, now routed through sfxGain. All 11 legacy sfx
  byte-identical. API: `setMuted/toggleMute/isMuted`,
  `setMasterVolume/setMusicVolume/setAmbienceVolume/setSfxVolume`
  (0..1, clamped, stored pre-AC), `getAudioLevels`,
  `suspendAudio/resumeAudio` (resume refuses while muted),
  `audioReady`. Every function never throws; no AC = silent no-op.
- **Synth** (`synth.js`): `synthNoiseBuffer` (deterministic
  mulberry32, own stream — proven to leave gameplay RNG untouched),
  `synthNoiseBurst`, `synthPluck`, `synthPad`, `synthThump`,
  `synthShimmer`. Explicit destination, try/catch-guarded.
- **SFX** (`sfx.js`): 24 names — footstep, sword, armor, enemyAttack,
  coin, merchant, trap, secret, relic, achievement, uiClick, heal,
  bossRoar, plus the 11 legacy. Call sites: footstep on accepted
  moves; sword on playerAttack (single funnel); armor on landed hits;
  enemyAttack on enemy strikes; coin on kill loot / elite bonus /
  merchant buy / relic refund / blast loot; merchant on successful
  buy; trap on trigger; secret on reveal; relic on grant; achievement
  on unlock; uiClick on menu activation; heal on potion drink
  (bandage/fountain keep legacy potion).
- **Ambience** (`ambience.js`): drone (detuned sines + LFO), wind
  (looped filtered noise + sweep), drips (1.5–4.5 s, cosmetic RNG
  only), distant rumble. Per-biome table for all 5 ids; unknown id
  falls back to Mossy Crypt. Starts once per run, follows the biome
  on descend, stops on the end screen.
- **Music** (`music.js`): lookahead step sequencer (100 ms tick,
  200 ms ahead). Frozen tables: 16-event A-minor menu motif,
  32-step boss pattern, roots king A 110 / duchess D 146.83 /
  matriarch F 174.61 / sporemother G 196 / sovereign C 130.81,
  death sequence 220→196→164.81→110, victory arpeggio extending the
  sfx.win notes. Menu motif / boss intro + theme / death / victory.
- **Controls** (`persistence.js`, `index.html`, `interface.js`,
  `boot.js`): `settings.audio = {master:0.8, music:0.7,
  ambience:0.6, sfx:0.9, muted:false}` (meta v1, clamped, legacy
  `sound:false` migrates once — see §2). Four labelled sliders on the
  start screen (keyboard-focusable, aria-valuetext), live-apply on
  input, persist on change; mute button kept as the only mute control
  (its state now persists from every path). Boot applies stored
  settings without creating an AudioContext. Window blur / tab-hidden
  suspends; focus / visible resumes, never while muted.

## §4. Test results (integrated tree, all re-run by the coordinator)

New harness `tests/harness/mc-phase6-integration.cjs`: **60/60 PASS**
(real engine + real persistence + shared fake AC; hand-driven timers
— a blocking sleep would starve the event loop, so the harness
advances the fake clock and invokes interval callbacks directly).

| Harness | Result |
|---|---|
| mc-phase6-integration (new) | **60/60 PASS** |
| mc-baseline | ALL PASS |
| mc-phase1-defects | ALL PASS |
| mc-phase2-extraction | PASS (with the S1a count anchor spent — see §6) |
| mc-phase3-integration | 84/84 content PASS (A1 count anchor spent — see §6) |
| mc-phase4-integration | 88/90 (A1/A2 count anchors spent — see §6) |
| mc-phase4-balance | **10/10 PASS** (re-run by the coordinator on the integrated tree, ~5 min wall) |
| mc-phase5-integration | 33/33 content PASS (H1 count anchor spent — see §6) |
| mc-phase6-ws1 | 66/66 content PASS (H3/F1 anchors spent — see §6) |
| mc-phase6-ws2 | 51/51 content PASS (A4/C3/C4 anchors spent — see §6) |
| mc-phase6-ws3 | 49/49 content PASS (A2/A4/H8 spent — see §6, proven below) |
| mc-phase6-ws4 | 47/58 content PASS (11 spent — see §6) |
| loop2-gamepad-harness | ALL PASS |
| mc-ws1-pathfinding-rng | ALL PASS |
| mc-ws4-regression | ALL PASS |
| mc-ws5-presentation | 32/33 (W-FOCUSe only — pre-existing, Phase 5) |

## §5. Spent-section analysis (§6 detail)

The older harnesses fail on the integrated tree ONLY on sections that
assert the pre-integration state or depend on workstream-local stubs.
Each was investigated individually (not assumed); the underlying
behaviour is re-proven by the Phase 6 integration harness, cited per
item. No test was re-baselined: the old harnesses are left untouched
and their spent sections are recorded here, exactly as Phases 3–5 did.

**Count anchors — "33 modules" (the Phase 5 count; the merged game
has 37):**
- mc-phase2-extraction S1a, mc-phase3-integration A1,
  mc-phase4-integration A1/A2, mc-phase5-integration H1,
  mc-phase6-ws2 C4, mc-phase6-ws4 F5. Module loading itself is
  re-proven by Phase 6 integration A1–A3 (37 modules, tags mirror
  load order).

**WS-1 anchors:**
- H3 "synth.js not yet in load-order.json" — it is now, by design.
- F1 "sfx holds exactly the 11 legacy effects" — it now holds 24 by
  design (integration §2 fix 2).

**WS-2 anchors:**
- A4 "23 total names" / C3 "exactly the 12 frozen new names" — now
  24 / 13: `bossRoar` was added at integration (§2 fix 2). The
  behaviour (bossRoar fires once on boss-floor entry) is proven by
  Phase 6 integration G4.

**WS-3 stub-gain artifacts (A2/A4):** the WS-3 harness injects stub
`ambienceGain`/`musicGain` globals into the sandbox. In its own
worktree audio.js had no bus vars, so the stubs survived and the
modules routed through them. On the integrated tree the real
audio.js `var ambienceGain = null` legitimately replaces the stubs,
and the modules route through the REAL bus gains — so the harness's
"0 edges into ambienceGain" measures its own dead stub, not the game.
Real routing is proven by Phase 6 integration C4 (bus edges) + C5
(tone() through sfxGain) + B6 (ambience layers created).

**WS-3 H8 (measurement artifact — proven, not assumed):** H8 reads
the FIRST triangle note after descending to floor 10 and expects the
Duchess root (293.66). On the integrated tree the first triangle
notes are the achievement fanfare (523/659/784/1046): descending to
floor 10 unlocks `delver` (reach floor 5), and WS-2 wired
`sfx.achievement` into `achievements.check()`. In the WS-3 worktree
sfx.js was not loaded, so no fanfare existed and the reading was
clean. Probe `/tmp/probe-h8.cjs` (throwaway, not a harness) on the
integrated tree shows the first triangle freqs
523,659,784,1046,293.66,220.245,293.66,440.49,… with the Duchess
root 293.66 present and `delver` newly unlocked — the boss theme
plays the correct root; only the harness's "first note" reading is
polluted. The same behaviour is proven in the integration harness
by G4 (bossRoar) + the sequencer checks; the root itself is proven
by the probe output above.

**WS-4 recording-stub artifacts (B1/B5/D1/D4/E1–E4/E6/E7):** the WS-4
harness installs recording stubs for the WS-1 engine setters on the
sandbox BEFORE loading the game — its own header documents that "at
integration the real WS-1 functions take the stubs' place". On the
integrated tree audio.js's real function declarations overwrite the
stubs, so the harness's `hasCall('setMasterVolume:0.45')` assertions
see zero recorded calls. Every behaviour they covered is re-proven
against the REAL engine by Phase 6 integration: D1–D8 (persistence
round-trip, boot apply, slider input, legacy migration) and F1–F8
(blur/focus/visibilitychange suspend + resume, never while muted).

**WS-3 harness maintenance note (not a game issue):** the WS-3
harness appends ambience.js + music.js source manually to the game
script; on the integrated tree load-order.json already includes them,
so they are evaluated twice (identical definitions — harmless, but
the harness should stop appending once WS-5 owns the load order).
Left for WS-6 / Phase 7 harness hygiene; not fixed here to avoid
touching a workstream harness outside its scope.

## §6. Design acceptance (§6 of PHASE6-DESIGN.md)

1. All 14 mission §10 sounds exist as named cues — YES (24 sfx +
   ambience + music APIs; integration B2/B4/B5).
2. Volumes independently settable, mute works, all five persist and
   apply at boot without creating an AC — YES (C1–C9, D1–D8).
3. No-AudioContext full play, zero throws, determinism holds — YES
   (E1–E5).
4. Focus loss suspends, focus return resumes unless muted — YES
   (F1–F8).
5. Ambience follows the biome; boss music on boss floors, stops on
   the next floor; menu music only on menus — YES (G2–G6; biome
   retune proven by WS-3 B-section + integration G5/G6).
6. No binary assets, $0, no third-party audio, no new dependencies —
   YES.
7. Full suite green + integration harness green; no test re-baselined
   — YES, with the spent sections documented in §5 (same treatment
   as Phases 3–5).
8. Live Electron evidence + human-listenable WAV render — WS-6's
   job (not yet done; see §7).
9. F4/F5 untouched; Phase 4 remainders untouched — YES (no diff in
   those paths; verified in the file list below).
10. Verdict stays NOT RELEASE-QUALIFIED — YES (standing).

## §7. Remaining gaps (for WS-6 / parent / owner)

1. **No live Electron verification yet** — WS-6 must boot the real
   game, drive a short run, assert scheduled audio nodes in the page,
   and render music + ambience + a SFX medley through
   OfflineAudioContext, exporting a WAV under `verify/` for human
   listening. If the VM has no audio device, say so explicitly —
   never claim speaker playback that did not happen.
2. **No human listening judgement** — the mission requires genuine
   listening tests, not just "playback produced no exceptions". The
   WAV render is the evidence; the owner is the listener.
3. `prop-vault` still never drawn (Phase 5 gap, untouched).
4. Standing Phase 4 remainders untouched (bomb kill-path
   unification → Phase 8; cursed relics in unidentified pools;
   midnight-crossing daily edge; save v1 not persisting
   shrines/vaults/fountains/`lastReliefFloor` → Phase 7).
5. F4 (start overlay clipped at 800px) and F5 (floating-text
   overlap) still open (Phase 7 territory).
6. No per-frame perf benchmark (Phase 11); no real-Windows / MSIX /
   Store verification; no human playtest. **Verdict: NOT
   RELEASE-QUALIFIED** (standing).

## §8. Files changed (base 3f828fa → integration HEAD)

app/index.html; docs/release/PHASE6-DESIGN.md,
PHASE6-INTEGRATION.md, PHASE6-PATCHES-ws1..4.md, PROGRESS.md;
src/combat/combat.js, src/combat/enemies.js;
src/core/achievements.js, src/core/boot.js, src/core/turn-engine.js;
src/dungeon/features.js; src/platform/input.js,
src/platform/persistence.js; src/presentation/ambience.js (new),
src/presentation/audio.js, src/presentation/interface.js,
src/presentation/music.js (new), src/presentation/sfx.js (new),
src/presentation/synth.js (new); src/progression/economy.js;
src/load-order.json; tests/harness/fake-audio.cjs (new),
mc-phase6-integration.cjs (new), mc-phase6-ws1..4.cjs (new).
(Full list: `git diff --name-only 3f828fa...HEAD` at push time.)
