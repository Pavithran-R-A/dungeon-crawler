# THE MOSSY CRYPT — PHASE 6 VERIFICATION (WS-6, INDEPENDENT)

Verifier: WS-6 (independent, own branch `mc-phase6-ws6`, no game edits).
Verified tree: integration HEAD `cd913b6432d919dc47c6e1f8e608561166d4dc03`
(branch `mc-phase6`, base `3f828fa` — the Phase 5 HEAD).
Date: 2026-12-05. $0 spent. No merges, no publish, no pushes.
Worktree: `~/workspace/dungeon-crawler-worktrees/mc-phase6-ws6`
(detached HEAD, sparse checkout `app docs src tests verify scripts`,
`git status` clean before verification; only WS-6 files added).

## Verdict: VERIFIED WITH FINDINGS

Phase 6 is verified: every harness failure matches the integration doc's
documented spent pattern exactly (no unmatched failure), the Phase 6
integration harness is 60/60, the real game in Electron schedules real
audio nodes through every driven path, mute/volume/suspend/focus all
work against the real AudioContext, the game plays fully with no
AudioContext at all, and four human-listenable WAV renders exist.
Findings V-1..V-8 are notes (harness artifacts and known pre-existing
items, each independently confirmed). Finding V-9 is an open gap, not a
game defect: no human listening judgement exists yet — the WAVs below
await the owner's ears. Nothing found is a blocker, major, or minor
real defect in the game.

Standing verdict unchanged: **NOT RELEASE-QUALIFIED** (Windows/Store/
human playtest still open — see design §6 item 10).

## §1. Harness results (full suite, re-run twice by WS-6)

Two full runs (2026-12-05 ~01:5x and ~02:1x IST); the second run's logs
are committed under `verify/phase6-live/harness-logs/`. Results were
identical in both runs. Exit 1 on a harness means "spent sections
only" — see §2.

| Harness | Result | Exit |
|---|---|---|
| mc-baseline | 21/21 PASS | 0 |
| mc-phase1-defects | 57/57 PASS | 0 |
| mc-phase2-extraction | 43 PASS, 1 FAIL (S1a), 2 SKIP (superseded) | 1 |
| mc-phase3-integration | 83 PASS, 1 FAIL (A1) — 84/84 content | 1 |
| mc-phase4-integration | 88 PASS, 2 FAIL (A1/A2) — 90 total | 1 |
| mc-phase4-balance | 10/10 PASS (~4 min wall) | 0 |
| mc-phase5-integration | 32 PASS, 1 FAIL (H1) — 33/33 content | 1 |
| mc-phase6-ws1 | 64 PASS, 2 FAIL (H3, F1) — 66 total | 1 |
| mc-phase6-ws2 | 48 PASS, 3 FAIL (A4, C3, C4) — 51 total | 1 |
| mc-phase6-ws3 | 46 PASS, 3 FAIL (A2, A4, H8) — 49 total | 1 |
| mc-phase6-ws4 | 47 PASS, 11 FAIL — 58 total | 1 |
| mc-phase6-integration | **60/60 PASS** | 0 |
| loop2-gamepad-harness | 30/30 PASS | 0 |
| mc-ws1-pathfinding-rng | 11/11 PASS | 0 |
| mc-ws4-regression | 12/12 PASS | 0 |
| mc-ws5-presentation | 32 PASS, 1 FAIL (W-FOCUSe only) — 33 total | 1 |

## §2. Spent-section verification (each claim checked, not assumed)

Every failure above is one the integration doc §5 documents, and WS-6
confirmed each independently:

- **Count anchors ("33 modules", now 37)** — S1a, A1 (phase 3), A1/A2
  (phase 4), H1 (phase 5), C4 (ws2), F5 (ws4). Confirmed:
  `src/load-order.json` lists **37** modules. Re-proven by the
  integration harness A1–A3 (37 modules, tags mirror load order).
- **WS-1 H3/F1** — "synth.js not yet in load-order" / "sfx holds exactly
  the 11 legacy effects". Both true of the pre-integration tree only;
  synth.js is in the load order and sfx now holds 24 names by design
  (integration §2 fix 2). F1's own output lists all 24 names.
- **WS-2 A4/C3/C4** — "23 total names" / "exactly the 12 frozen new
  names" / "33 modules". Got 24 / 13 / 37: `bossRoar` was added at
  integration (fix 2); its firing on boss-floor entry is proven by
  integration harness G4.
- **WS-3 A2/A4 (stub-gain artifacts)** — confirmed by source: the ws3
  harness injects stub `ambienceGain`/`musicGain` gain nodes into the
  sandbox (`mc-phase6-ws3.cjs` lines 158–159), but the real audio.js
  declares `var ambienceGain = null` / `var musicGain = null`
  (lines 35–36), which legitimately replaces the stubs — so the
  harness's "0 edges into ambienceGain" measures its own dead stub,
  not the game. Real routing is proven by integration C4 (bus edges),
  C5 (tone() through sfxGain), B6 (ambience layers created).
- **WS-3 H8 (measurement artifact)** — independently re-probed with
  WS-6's own probe (`verify/probe-h8-ws6.cjs`, output in
  `verify/phase6-live/harness-logs/probe-h8-ws6.log`):
  first triangle freqs after descending to floor 10 are
  `[523,659,784,1046,293.66,220.25,293.66,440.49]` — byte-identical
  to the integration doc's probe. The 523/659/784/1046 head is the
  achievement fanfare (`delver` unlocks on the descend); the Duchess
  root 293.66 is present and `isBossFloor(10)` is true. The boss theme
  plays the correct root; only the harness's "first note" reading is
  polluted. (An earlier WS-6 probe draft misread this as
  "boss floor? false" by calling `isBossFloor()` with no argument —
  probe bug, not a game bug; corrected in the committed probe.)
- **WS-4 B1/B5/D1/D4/E1–E4/E6/E7 (recording-stub artifacts)** —
  confirmed by source: the ws4 harness header (lines 27–33) documents
  that it installs recording stubs for the WS-1 engine setters before
  loading the game, and the real audio.js function declarations take
  the stubs' place at integration. Every behaviour they covered is
  re-proven against the real engine by integration D1–D8 (persistence
  round-trip, boot apply, slider input, legacy migration) and F1–F8
  (blur/focus/visibilitychange suspend + resume, never while muted).
  WS-6 additionally re-proved all of it live (§3).
- **mc-ws5 W-FOCUSe** — "Space restarts from the end screen" is the
  ONLY failure in the presentation harness; pre-existing (Phase 5),
  untouched by Phase 6. Confirmed.
- **No unmatched failure.** No harness failed on anything outside the
  documented spent pattern.

## §3. Live Electron verification (Linux ONLY — never Windows proof)

Driver: `verify/drive-verify-phase6.cjs` (CDP; counting wrapper for
`AudioContext` installed before page load; BFS walk + real arrow keys).
Electron 45.5.0 Linux, cached zip sha256-verified against the release
SHASUMS256.txt (`36b44cd0…`), extracted to /tmp; Xvfb 1280×800.
Full log: `verify/phase6-live/live-driver-run2.log` (clean exit 0;
an earlier run 1 corroborated every number and exposed two
driver-side bugs — float32 gain comparison and the medley
suspend race — both fixed in the driver, see §5).

Run 2 (the record), real game, real AudioContext:

- Start screen renders; 4 sliders present with defaults 80/70/60/90;
  `getAudioLevels()` = `{0.8, 0.7, 0.6, 0.9, muted:false}`.
  **No AudioContext before any gesture** (created count 0).
- Enter starts the run (HP 40/40). AC created on the gesture
  (count 1), state **running**, `audioReady()` true — Chromium runs
  the context on a null sink despite the VM having no audio device
  (`/dev/snd` absent). Ambience scheduled real nodes at start:
  5 oscillators, 9 gains, 1 buffer source, 1 filter, 16 connects.
- Arrow-key move (10,5)→(11,5): oscillators 5→6 (footstep fired).
- BFS walk + bump-attack: **kill in 4 steps / 2 bumps** — slew the
  Elite Skeleton, +7 gold, Golden Chalice relic (+17 gold, +25% gold);
  kills 0→1, gold 0→24, HUD kills 1, HP 30. Oscillators 6→44,
  gains 40→55, connects 82→115 (sword/armor/kill/coin scheduled).
- Mute button click: `muted:true`, master bus gain 0, label "Muted".
  Unmute: `muted:false`, master bus restored to 0.8 (float32 readback
  0.800000011920929), label "Sound".
- Music slider → 45 (real input event): `levels.music` 0.45, music
  bus 0.44999998807907104, output "45%". (Float32 readback — see §5.)
  Restored to 70 afterwards.
- `suspendAudio()`: AC state **suspended**. `resumeAudio()`: state
  **running**, `audioReady()` true.
- Window `blur` (synthetic event, real listeners): **suspended**.
  Window `focus`: **running** (unmuted).
- Fight on (no potions, 46 steps, descended to floor 2): **died
  naturally** — state `dead`, end screen visible, "You Died",
  floor 2, 5 kills, 59 gold, 53 turns. Total audio nodes by death:
  184 oscillators, 240 gains, 53 buffer sources, 53 filters,
  530 connects, 1 AudioContext.
- **0 uncaught page exceptions** across the whole live run.
- Screenshots: `p6-screenshot-start.png`, `p6-screenshot-after-kill.png`,
  `p6-screenshot-death.png` in `verify/phase6-live/`.

Not driven live (stated plainly): boss floor (floor 10) — not reachable
in a short real run; boss music is proven by the render (§4) and
integration G4. Win path — not reached live; victory music is proven
by integration harness + the medley render (sfx.win slot).

### No-AudioContext live check (supplementary)

Driver: `verify/drive-noac-check.cjs` — `window.AudioContext` deleted
before page scripts run. Log: `verify/phase6-live/live-driver-noac.log`.
Exit 0, ALL CHECKS PASSED: start screen reached, `audioReady()` false,
Enter starts the run, `AC` stays null, hero moves, **kill with no AC**
(kills 1, gold 30, HP 40, 5 steps), 0 exceptions. The game is fully
playable with audio entirely absent, live — not just in the vm harness.

## §4. Human-listenable WAV renders (OfflineAudioContext)

Renderer: `verify/render-phase6-audio.js`, run in the live game page via
CDP. Each piece renders the game's OWN code against a fresh
OfflineAudioContext (44.1 kHz, stereo 16-bit): the frozen note tables +
`__musicNote`/`__musicThump` for music, `startAmbience` +
`__ambiencePlip`/`__ambienceRumble`/`setAmbienceBiome` for ambience,
the real `sfx.*` functions for the medley — same functions, same
tables, same 4-bus gains (rebuilt on the offline context by `audio()`).
Nothing was "listened to" by WS-6 (no speakers on the VM, and no
speaker playback is claimed); the WAVs below are the listening
evidence for the owner. Verified after render: valid RIFF headers,
correct sample counts, non-silent (per-second RMS analysed).

| File | Content | Length | Bytes | Peak |
|---|---|---|---|---|
| `verify/phase6-live/phase6-audio/phase6-menu-motif.wav` | One full loop of the frozen MENU_MOTIF (16 A-minor plucks, 8 bars, step 0.45 s) | 30.0 s | 5,292,044 | 0.044 |
| `verify/phase6-live/phase6-audio/phase6-boss-theme-duchess.wav` | `bossIntro('duchess')` swell + drums, then 2 loops of BOSS_PATTERN at the Duchess root 146.83 Hz | 18.5 s | 3,263,444 | 0.129 |
| `verify/phase6-live/phase6-audio/phase6-ambience-bed-mossy-crypt.wav` | `startAmbience('mossy-crypt')` drone (55/55.7 Hz) + wind, 4 hand-fired drips, 1 rumble, biome retune to flooded-halls at 10 s (drone 55→49 Hz, wind 400→700 Hz) | 20.0 s | 3,528,044 | 0.084 |
| `verify/phase6-live/phase6-audio/phase6-sfx-medley.wav` | 15 SFX, one 1.2 s slot each + 0.3 s gaps: footstep, sword, armor, enemyAttack, coin, merchant, trap, secret, relic, achievement, heal, bossRoar, uiClick, win, death | 22.2 s | 3,916,124 | 0.100 |

Analysis notes: the menu motif's per-second RMS shows the sparse pluck
pattern (energy at 0, 2, 4, 6, 7, 9, 11, 13, 14, 17, 18, 20, 21, 24,
26, 27 s — matching the motif's step times); the boss theme is a
continuous pulse (RMS ~0.012–0.029 throughout, intro swell loudest
in seconds 0–1); the ambience bed is continuous (RMS 0.009–0.037) with
a level step at 10 s from the biome retune; the medley shows energy
in every 1.5 s slot and silence in the gaps, all 15 cues present.

## §5. Verification-method notes (driver bugs found and fixed)

These are defects in WS-6's own tooling, not the game — recorded so
the next verifier does not repeat them:

1. **Float32 gain readback.** WebAudio `AudioParam.value` is float32:
   a stored level of 0.8 reads back as 0.800000011920929 and 0.45 as
   0.44999998807907104. The first live run failed its unmute/slider
   checks on strict `===` against the JS number. Fixed in the driver
   with a 0.001 tolerance; the stored levels are exact.
2. **OfflineAudioContext suspend-stepping is incompatible with the
   game's SFX path.** Each `sfx.*` call runs `tone()` → `audio()` →
   `AC.resume()`, which resumes the offline context and lets the
   render thread race past the next suspend point (observed:
   `suspend(2)` failed, current frame 4.12 s). The medley now renders
   each SFX on its OWN 1.2 s OfflineAudioContext and the driver
   concatenates the parts with 0.3 s gaps. The ambience bed still
   uses suspend-stepping (its slot functions never call `audio()`),
   and rendered correctly.

## §6. Findings

- **V-1 — note, harness artifact.** WS-3 H8 failure is a measurement
  artifact, not a game defect (§2, re-probed independently).
- **V-2 — note, harness artifact.** WS-3 A2/A4 failures measure the
  harness's own dead stub gains, not the game (§2). Real bus routing
  proven by integration C4/C5/B6.
- **V-3 — note, harness artifact.** WS-4's 11 failures are
  recording-stub artifacts; all behaviours re-proven against the real
  engine by integration D/F sections and live (§3).
- **V-4 — note, harness artifact.** "33 modules" count anchors in six
  harnesses; the merged game has 37 modules by design (§2).
- **V-5 — note, harness artifact.** WS-1 H3/F1 and WS-2 A4/C3/C4 are
  pre-integration-state anchors (synth/sfx now in load order,
  `bossRoar` the 24th sfx name) (§2).
- **V-6 — note, pre-existing.** W-FOCUSe ("Space restarts from the
  end screen") is the only mc-ws5-presentation failure; pre-existing
  from Phase 5, untouched by Phase 6. Not re-filed.
- **V-7 — note, pre-existing (F4).** Start overlay clipped at 800 px
  CONFIRMED visually: at 1280×800 the start screenshot shows the
  overlay beginning mid-content (Touch/Gamepad lines at the top; the
  title and the mute button are cut off above the viewport). The four
  volume sliders and "Enter the Crypt" are visible. Consequence for
  audio: the mute button is off-screen at the default window size
  until the overlay is scrolled. Known item, Phase 7 territory —
  not re-filed.
- **V-8 — note, pre-existing (F5).** Floating damage numbers stack
  closely in the after-kill screenshot ("-5"/"-7" on adjacent lines
  near the slime). Consistent with known F5 floating-text overlap —
  not re-filed as new.
- **V-9 — note, open gap (needs the owner).** No human listening
  judgement exists yet. WS-6 rendered the four WAVs (§4) and verified
  them structurally (headers, lengths, per-second RMS, all cues
  present), but did not — and cannot, on this VM — listen to them:
  the VM has no audio device (`/dev/snd` absent, no speakers), and
  the mission requires genuine listening tests "where hardware and
  authorized testers are available". The WAVs are the evidence; the
  owner (or an authorized tester with hardware) should listen before
  Phase 6 audio is called finished. This does not block the
  VERIFIED WITH FINDINGS verdict — design acceptance §6 item 8
  (live Electron evidence + human-listenable WAV render exist) is met
  — but it is recorded honestly here, per the mission's "never claim
  that audio sounds excellent merely because playback produced no
  exceptions".

No blocker, major, or minor real defect was found in the game.

## §7. Design acceptance (§6 of PHASE6-DESIGN.md)

1. All 14 mission §10 sounds exist as named cues — YES (24 sfx +
   ambience + music APIs; integration B2/B4/B5; live §3; renders §4).
2. Volumes independently settable, mute works, all five persist and
   apply at boot without creating an AC — YES (integration C/D;
   live §3: slider applies live, mute persists, no AC pre-gesture).
3. No-AudioContext full play, zero throws, determinism holds — YES
   (integration E1–E5; live no-AC check §3).
4. Focus loss suspends, focus return resumes unless muted — YES
   (integration F1–F8; live §3: suspendAudio, resumeAudio, blur,
   focus all move the real AC state).
5. Ambience follows the biome; boss music on boss floors, stops on
   the next floor; menu music only on menus — YES (integration G2–G6;
   render §4 includes the biome retune; live boss floor not driven).
6. No binary assets, $0, no third-party audio, no new dependencies —
   YES. The Phase 6 diff (base `3f828fa` → HEAD) is 30 files, all
   text (js/md/json/html); the only binaries in the WS-6 commit are
   the verification WAVs + screenshots below.
7. Full suite green + integration harness green; no test re-baselined —
   YES, with the spent sections documented in §2 (same treatment as
   Phases 3–5).
8. Live Electron evidence + human-listenable WAV render — YES (§3, §4).
   Genuine listening judgement itself is still pending (V-9).
9. F4/F5 untouched; Phase 4 remainders untouched — YES (F4/F5
   confirmed still present, V-7/V-8; remainders out of scope, not
   re-filed).
10. Verdict stays NOT RELEASE-QUALIFIED — YES (standing).

## §8. Files added by WS-6 (this branch only, nothing modified)

- `docs/release/PHASE6-VERIFICATION.md` (this file)
- `verify/drive-verify-phase6.cjs` — live Electron driver (Phase A + B)
- `verify/drive-noac-check.cjs` — supplementary no-AudioContext driver
- `verify/render-phase6-audio.js` — OfflineAudioContext WAV renderer
- `verify/probe-h8-ws6.cjs` — independent H8 re-probe
- `verify/phase6-live/harness-logs/*.log` — second full-suite run logs
  (16 harnesses + H8 probe output)
- `verify/phase6-live/live-driver-run2.log` — clean exit-0 live run log
- `verify/phase6-live/live-driver-noac.log` — no-AC live run log
- `verify/phase6-live/phase6-live-summary.json` — live run machine summary
- `verify/phase6-live/p6-screenshot-start.png`,
  `p6-screenshot-after-kill.png`, `p6-screenshot-death.png`,
  `p6-screenshot-noac-after-kill.png`
- `verify/phase6-live/phase6-audio/phase6-menu-motif.wav`,
  `phase6-boss-theme-duchess.wav`,
  `phase6-ambience-bed-mossy-crypt.wav`, `phase6-sfx-medley.wav`

No game source, harness, or doc was modified. Nothing was pushed.
The `mc-phase6` branch was not touched. Electron used: 45.5.0 Linux,
cached zip sha256-verified (`36b44cd0c3d355ee74557bea2353e4539f96e1a09733
a52a052bd093134a6142`), Xvfb 1280×800. Live evidence is Linux-only and
is never presented as Windows proof.
