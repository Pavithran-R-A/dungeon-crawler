# THE MOSSY CRYPT — PHASE 6 WS-1 PATCHES (engine + synth)

Workstream WS-1, branch `mc-phase6-ws1`, base `4ef4d49` (Phase 6 design
freeze). Worktree `~/workspace/dungeon-crawler-worktrees/mc-phase6-ws1`.
Committed locally only; never pushed.

## Files changed (exclusive WS-1 ownership)

| File | Change |
|---|---|
| `src/presentation/audio.js` | Rewritten in place: 4-bus engine, volumes, suspend/resume, failure guards |
| `src/presentation/synth.js` | NEW: synthesis primitives |
| `tests/harness/fake-audio.cjs` | NEW: shared FakeAudioContext stub (+ minimal document stub) |
| `tests/harness/mc-phase6-ws1.cjs` | NEW: WS-1 harness (66 checks) |
| `docs/release/PHASE6-PATCHES-ws1.md` | This file |

No other file touched. No gameplay RNG, game state, turn cost, or log
text touched. No file outside this list modified (verified with
`git status --short` before commit).

## 1. `src/presentation/audio.js` — the engine rewrite

Bus graph (created lazily with the AudioContext, inside `ensureBuses`):

```
masterGain -> destination
musicGain, ambienceGain, sfxGain -> masterGain
```

- `tone(freq, dur, type, vol, slideTo, delay)` keeps its **exact
  signature** (`tone.length === 6`, proven in harness F4) and its exact
  envelope/timing behaviour; the only change is the final connection:
  `g.connect(sfxGain)` instead of `g.connect(ac.destination)`. All 11
  legacy `sfx` effects are byte-identical to the pre-Phase-6 file.
- New API (all never-throw; no AC means silent no-op):
  `isMuted()`, `setMasterVolume(v)`, `setMusicVolume(v)`,
  `setAmbienceVolume(v)`, `setSfxVolume(v)`,
  `getAudioLevels()` → `{master, music, ambience, sfx, muted}`,
  `suspendAudio()`, `resumeAudio()`, `audioReady()` → bool.
  `setMuted` / `toggleMute` keep their existing behaviour (mute-button
  label/aria update, `.lbl`-only so the Phase 5 SVG is never wiped).
- Volumes are linear 0..1, clamped; non-numeric input is ignored (the
  stored level is unchanged). Levels are stored in memory vars even
  before any AudioContext exists and applied to the bus gains when the
  buses are created — so boot (WS-4) can apply stored settings
  pre-gesture without creating an AudioContext (autoplay policy).
  Defaults are the frozen settings.audio defaults: master 0.8,
  music 0.7, ambience 0.6, sfx 0.9.
- Mute: silences the master bus (`masterGain.gain.value = 0`) AND
  prevents AudioContext creation/resume while muted. `audio()` now
  enforces this itself (returns `null` while muted) so the music /
  ambience callers WS-3 adds get the same rule as `tone()`'s gate.
  Unmute restores the stored master level; `getAudioLevels()` reports
  the stored (unmuted) levels plus the `muted` flag.
- `audio()` still resumes a suspended context on the gesture path and
  still swallows a rejecting `resume()` (baseline Context D / F-04).
  `suspendAudio()` / `resumeAudio()` guard `typeof AC.suspend/resume`
  so contexts without those methods never throw. `resumeAudio()`
  refuses while muted. `audioReady()` is true only when an AC exists
  and `state === "running"`.
- `ensureBuses` is try/catch-guarded: a half-broken AudioContext
  (e.g. `createGain` throws) leaves all buses null and every sound a
  silent no-op, never a throw; `audio()` and `tone()` both retry bus
  creation so a transient failure is not permanent.
- `setMuted` now wraps the `document.getElementById("muteBtn")` lookup
  in try/catch (the old code would throw on a document stub whose
  `getElementById` throws; the game must survive audio being absent).

Deliberate decision — `tone()` internals: the oscillator/gain creation
inside `tone()` is now wrapped in try/catch as well (previously only
`audio()` was guarded). A throwing node factory therefore cannot break
a turn; the tone is simply skipped.

## 2. `src/presentation/synth.js` — NEW primitives

`var`, function declarations, `"use strict"`, same header-comment style.
Globals defined: `synthNoiseBuffer`, `synthNoiseBurst`, `synthPluck`,
`synthPad`, `synthThump`, `synthShimmer` (prefixed to avoid colliding
with any future bare `noiseBuffer`/`pluck` names in the game scope).

- `synthNoiseBuffer(ac, seed)` — deterministic 1-second white-noise
  buffer; same seed ⇒ identical samples (proven, harness G2), different
  seed ⇒ different samples (G3). PRNG is mulberry32, the same family as
  `src/core/rng.js`, but its own local stream — cosmetic only, never
  the gameplay RNG. Returns `null` when the context cannot make a
  buffer. Harness G8 proves the gameplay RNG stream (`RNG._state`,
  `RNG._runSeed`) is untouched by any primitive, and G9 source-scans
  for `RNG.` / `getRunSeed(` / `Math.random` references (none).
- `synthNoiseBurst(ac, dest, {dur, filterType, freq, q, vol, slideTo, seed})`
  — bufferSource → biquad → gain → `dest`.
- `synthPluck(ac, dest, {freq, dur, vol, type})` — triangle (+ quiet
  octave harmonic) with a fast exponential decay.
- `synthPad(ac, dest, {freqs, dur, vol, attack})` — detuned sine stack
  with slow linear attack and exponential release.
- `synthThump(ac, dest, {freq, dur, vol})` — sine dropping ~60% in
  pitch over `dur`.
- `synthShimmer(ac, dest, {freq, dur, vol})` — high sine cluster
  (f, 1.5f, 2.02f), slow decay.
- Every primitive takes an explicit destination node, returns void,
  try/catch-guards node creation, and is a silent no-op on null
  context / null destination / missing opts (harness G7a/G7b).
- Envelope floor: exponential ramps cannot start from 0 in real
  WebAudio, so primitive volumes are floored at 0.001 on the ramp
  start (`synthGainEnv`); the ramp target is 0.001 as in `tone()`.
- `freqs` is duck-typed (`typeof o.freqs.length === "number"`) rather
  than `instanceof Array`, because callers may pass an array from
  another realm (vm sandbox / harness) where `instanceof Array` fails.

## 3. `tests/harness/fake-audio.cjs` — NEW shared stub

Exports `FakeAudioContext`, `makeFakeAudioContext(opts)`,
`makeMinimalElement(id)`, `makeMinimalDocument(ids)`.

- Records every node creation (oscillator / gain / bufferSource /
  biquad / destination), every `connect()` edge (`ac.edges` as
  `{from, to}` node references), every `start()` / `stop()` call
  (`ac.starts` / `ac.stops` with `{node, t}`), and every scheduled
  AudioParam call (each param keeps `_calls`).
- `FakeAudioContext.instances` collects every constructed context in
  order; `resetInstances()` clears it between boots so a harness can
  index `instances[0]` for its own boot.
- `createBuffer` returns a buffer whose `getChannelData(ch)` returns a
  persistent `Float32Array` per channel, so `noiseBuffer` fills and
  harnesses can read the samples back.
- `resume()` / `suspend()` flip `state` and return resolved promises;
  `resume()` counts calls (`resumed` / `suspended`).
- Failure-mode options: `{resumeRejects: true}` (resume returns a
  rejected promise — mirrors baseline Context D), `{throwOnCreate:
  'gain'|'oscillator'|'bufferSource'|'biquad'|'buffer'}`.
- `makeMinimalDocument` is the shared minimal-DOM approach for
  harnesses that only need the audio surface (`getElementById('muteBtn')`
  + `.lbl` label child + `setAttribute`). Harnesses that boot the whole
  game use their own fuller stub (modelled on
  `mc-phase5-integration.cjs`) and borrow only the element factory.

## 4. `tests/harness/mc-phase6-ws1.cjs` — NEW harness (66 checks)

Boots the vm-loaded game script (`load-game.cjs`) with `synth.js`
spliced in after `audio.js` at the frozen WS-5 position (see §5 below).
Sections: H splice (3), A bus routing (10), B volume clamping +
persistence (7), C mute gating (8), D suspend/resume (9), E failure
modes (9, incl. the deferred unhandled-rejection check E9), F legacy
sfx surface (5), G synth primitives (10).

Failure modes proven: no `AudioContext` at all (full game plays —
start + 10 moves + potion + draw + all 11 sfx + volume/mute/suspend,
zero throws, reaches `playing`); AC constructor throws; `resume()`
rejects (0 unhandled rejections after the run); `createGain` throws
(no nodes ever scheduled).

## 5. What was deliberately NOT done

- `src/load-order.json` NOT updated: adding `synth.js` (after
  audio.js: `synth.js`, `sfx.js`, `ambience.js`, `music.js`) is WS-5
  integration work. This harness splices `synth.js` into the loaded
  script at exactly that position and asserts it loads exactly once
  (H1–H3); if load-order already lists it, the splice is skipped.
- No persistence changes (`settings.audio`, `getAudioSettings`,
  `setAudioSettings`, legacy `settings.sound` migration) — WS-4.
- No new sfx effects, ambience, music, settings UI, or focus handling
  — WS-2 / WS-3 / WS-4.
- No call-site wiring changes anywhere (combat/turn-engine/features/
  economy/pacing/interface untouched).
- No test re-baselined. One prior harness does NOT pass on this tree —
  see §6; it fails identically on the pristine base commit, so it is
  reported as a genuine finding, not fixed and not re-baselined.

## 6. Test results (run in this worktree, base 4ef4d49 + WS-1 changes)

| Harness | Result |
|---|---|
| `mc-phase6-ws1` (WS-1, new) | **66/66 PASS** |
| `mc-baseline` | **ALL PASS** (incl. D1 rejecting resume: 0 unhandled rejections) |
| `mc-phase1-defects` | **ALL PASS** |
| `mc-phase2-extraction` | **CRASHES — pre-existing at base, NOT a WS-1 regression** (see below) |
| `mc-phase3-integration` | **84/84 PASS** |
| `mc-phase4-integration` | **90/90 PASS** |
| `mc-phase4-balance` | **10/10 PASS** |
| `mc-phase5-integration` | **33/33 PASS** |
| `loop2-gamepad-harness` | **ALL PASS** |

### mc-phase2-extraction — genuine pre-existing failure

The harness crashes part-way (after S2b, at the S4 section) with:

```
Error: ENOENT: no such file or directory, open '.../scripts/stage-win32.js'
    at .../tests/harness/mc-phase2-extraction.cjs:136
```

`scripts/stage-win32.js` does not exist at base `4ef4d49` (the
`scripts/` directory is absent from the mc-phase6 line; it exists on
the `release/mossy-crypt-commercial-v1` branch at `c01e2a1`). Verified
by running the same harness in the pristine, untouched `mc-phase6`
worktree at `4ef4d49`: it crashes identically, before any WS-1 code
is involved. S1–S2b checks pass before the crash; S4/S5 and the
behavioural-equivalence sections never run. Left untouched per the
no-re-baseline rule — this is coordinator/WS-5 territory (either the
harness's S4 assumption or the missing `scripts/` directory on this
line needs a decision). The sparse checkout of this worktree
(app/docs/src/tests/verify) is not the cause: the file is absent from
the base commit itself.

### mc-phase4-balance / loop2-gamepad

Both pass on this tree: `mc-phase4-balance` 10 PASS, 0 FAIL;
`loop2-gamepad-harness` ALL HARNESS CHECKS PASSED. (Note:
`mc-phase4-balance` is a heavy simulation harness — ~9 minutes wall
time on this VM under parallel-workstream load; that is its normal
cost, not a hang.)

## 7. Remaining gaps / notes for the coordinator

1. **mc-phase2-extraction S4 crash** (above) — pre-existing at base;
   needs a coordinator decision, not a WS-1 fix.
2. **No live audio evidence**: everything here is fake-AC harness
   proof. Real speaker / OfflineAudioContext rendering is WS-6
   territory (design §5).
3. **`audioReady()` semantics**: true only when the AC exists and is
   `running`. After a `createGain`-throws failure the AC exists and
   resumes, so `audioReady()` is true while no sound can be produced
   (buses null). WS-3 callers should treat a missing bus gain as
   no-op, not rely on `audioReady()` alone — the primitives already
   no-op on null destinations.
4. **Mute + `audio()` callers**: `turn-engine.js`, `input.js`, and
   `daily.js` call bare `audio()` on the gesture path. With the new
   mute enforcement in `audio()`, those calls are no-ops while muted
   (previously they would have created an AC even while muted if
   called directly). That matches the frozen design ("mute prevents AC
   creation") and is proven by harness C8.
5. **Volume defaults**: engine defaults (0.8/0.7/0.6/0.9) match the
   frozen `settings.audio` defaults; WS-4's boot-time apply will call
   the setters with the stored values, which override them.
6. Verdict stays NOT RELEASE-QUALIFIED (standing — Windows/Store/
   human playtest still open; Phase 6 as a whole is not integrated
   yet: WS-2/3/4/5/6 remain).
