# THE MOSSY CRYPT — PHASE 6 DESIGN FREEZE: PROFESSIONAL AUDIO

Branch `mc-phase6`, base `3f828fa` (Phase 5 HEAD). Mission §10.
Design frozen by the Phase 6 coordinator, 2026-12-05 ~01:05 IST.
$0 spend. No third-party audio. No binary assets — every sound is
synthesised at runtime with WebAudio (oscillators + filtered noise).
All original work; provenance: written for this game in this phase.

## §0. Current state (what exists)

- `src/presentation/audio.js` (61 lines): lazy `AudioContext`, single
  `tone(freq, dur, type, vol, slideTo, delay)` choke point, `sfx` object
  with 11 effects (hit, bump, hurt, kill, pickup, potion, weapon, stairs,
  boss, death, win). `muted` lives in memory only. No volume controls,
  no music, no ambience, no persistence, no focus behaviour.
- Call sites: combat.js (hit/kill/hurt), turn-engine.js (bump/pickup/
  weapon/potion/stairs/boss), features.js (hurt/kill/hit/potion),
  economy.js (bump/weapon/pickup), pacing.js (potion), interface.js
  (death/win).
- Meta (`src/platform/persistence.js`, version 1): `settings` holds
  `sound:true, difficultyId, classId`. `sound` is the legacy mute flag.
- Mute button `#muteBtn` exists in `app/index.html`; `setMuted()` updates
  its label/aria. No settings panel, no sliders.
- Load order: 33 modules, `src/load-order.json` version 1; audio.js is
  module 13 (after unlocks.js, before generation.js).

## §1. What Phase 6 builds (mission §10, all of it)

| # | Requirement | Where |
|---|---|---|
| 1 | Ambient crypt soundscape (drone, drips, wind, distant rumble) | ambience.js |
| 2 | Dungeon-specific ambience — per-biome variation (5 biomes) | ambience.js |
| 3 | Footsteps | sfx.js |
| 4 | Sword strikes (per weapon family where audible) | sfx.js |
| 5 | Armor impacts | sfx.js |
| 6 | Enemy attacks | sfx.js |
| 7 | Item pickups | sfx.js (existing pickup, extended) |
| 8 | Healing | sfx.js (existing potion, extended) |
| 9 | Merchant interactions (coin + chime) | sfx.js |
| 10 | Boss introduction cues | music.js |
| 11 | Boss combat music | music.js |
| 12 | Death sequences | music.js (+ existing sfx.death) |
| 13 | Victory music | music.js (+ existing sfx.win) |
| 14 | Menu interaction sounds | sfx.js |
| 15 | Separate master / music / ambience / SFX controls | audio.js + UI |
| 16 | Mute + persistent volume settings | persistence.js + UI |
| 17 | Graceful audio-device failure handling | audio.js |
| 18 | Behaviour when the game loses focus | audio-ui / focus hook |
| 19 | Automated tests + genuine listening evidence | harnesses + WS-6 |

## §2. Architecture (frozen)

```
src/presentation/audio.js      WS-1 — engine (rewritten in place)
  AC lifecycle (lazy create, resume on gesture), 4 buses:
    masterGain -> destination
    musicGain, ambienceGain, sfxGain -> masterGain
  tone() stays the SFX choke point, now routed through sfxGain.
  API (all never-throw, no-op when no AC):
    audio(), setMuted(m), toggleMute(), isMuted(),
    setMasterVolume(v), setMusicVolume(v), setAmbienceVolume(v),
    setSfxVolume(v), getAudioLevels() -> {master,music,ambience,sfx,muted}
    suspendAudio(), resumeAudio(), audioReady() -> bool
  Volumes are linear 0..1, clamped. Mute silences the master bus AND
  prevents AC creation/resume while muted (as before).

src/presentation/synth.js     WS-1 — NEW, primitives (pure functions)
  noiseBuffer(ac, seed) — deterministic seeded white-noise buffer
    (mulberry32, same PRNG family as core/rng.js; cosmetic only, never
    the gameplay RNG).
  noiseBurst(ac, dest, {dur, filterType, freq, q, vol, slideTo})
  pluck(ac, dest, {freq, dur, vol, type}) — Karplus-strong-ish via
    triangle + fast decay; no delay-node feedback tricks that leak.
  pad(ac, dest, {freqs[], dur, vol, attack}) — detuned sines, slow attack.
  thump(ac, dest, {freq, dur, vol}) — sine drop for drums/impacts.
  shimmer(ac, dest, {freq, dur, vol}) — high sine cluster, slow decay.
  Every primitive takes an explicit destination node and returns void;
  every primitive try/catch-guards node creation. No primitive touches
  the gameplay RNG, Date-based seeds except the cosmetic drip timer,
  or any global besides its arguments.

src/presentation/sfx.js       WS-2 — NEW, extended effect table
  Extends the `sfx` object AFTER audio.js loads (load order: audio.js
  -> synth.js -> sfx.js). Never redefines the 11 existing names;
  replaces none of them — additions only, so Phase 1–5 harnesses keep
  passing. New names (frozen):
    footstep, sword, armor, enemyAttack, coin, merchant, trap, secret,
    relic, achievement, uiClick, heal (alias of potion's shape, distinct
    brighter figure), bossRoar
  Each is a function calling tone()/synth primitives through the sfx
  bus, guarded so a missing primitive is a no-op, never a throw.
  Call-site wiring (guarded `typeof sfx.x === "function"`):
    footstep on every accepted move (turn-engine tryMove);
    sword on player attack, armor when the player blocks/takes a hit
      with armor (combat.js); enemyAttack on enemy strikes;
    coin/merchant on merchant buy/sell (economy.js);
    trap on trap trigger, secret on secret-room reveal (features.js /
    mysteries.js); relic on relic grant (turn-engine); achievement on
    unlock toast (achievements.js fire path); uiClick on menu button
    clicks (start/again/daily/class select — input.js dispatch start
    path + boot.js daily button); heal on potion drink (already
    sfx.potion — add heal as the same call site, do not double-play).
  No call-site change may alter game logic, turn costs, or log text.

src/presentation/ambience.js  WS-3 — NEW, crypt soundscape
  startAmbience(biomeId), stopAmbience(), setAmbienceBiome(biomeId).
  Layers (all through ambienceGain): low drone (2 detuned sines ~55/55.7
  Hz + slow LFO on gain), wind (looped filtered noise, bandpass sweep),
  drips (lookahead scheduler: every 1.5–4.5s a short sine plip with
  random-ish pitch from the COSMETIC rng — never gameplay RNG; the
  scheduler uses setInterval and is stopped on stopAmbience), distant
  rumble (rare low thump, same scheduler).
  Per-biome table (frozen): each of the 5 biome ids maps to
  {droneFreq, windCutoff, dripRate, rumbleRate}. Unknown biome id falls
  back to the Mossy Crypt default, never throws.
  Starts on first user gesture (startGame path), stops on end screens
  only if the run ends — ambience persists across floors within a run.

src/presentation/music.js     WS-4? NO — WS-3 — NEW, procedural music
  Step sequencer with lookahead scheduling (setInterval 100ms,
  schedule 200ms ahead). Note tables are frozen arrays (deterministic,
  no randomness in melody):
    menuMotif — sparse minor-key plucks (A minor, 8 bars, slow).
    bossIntro(bossId) — low swell + drum hits + dissonant brass-ish
      saw pad; plays once on boss-floor entry.
    bossTheme(bossId) — driving pulse (quarter-note thump + off-beat
      plucks), root note per boss (Bone King A, others D/F/G/C).
    deathSequence — descending line, 4 notes, then silence.
    victoryMusic — rising arpeggio figure (existing sfx.win notes
      kept as the stinger head; the music line extends it).
  API: startMenuMusic(), stopMusic(), startBossMusic(bossId),
  playDeathSequence(), playVictoryMusic(). All routed through
  musicGain. Starting a theme stops the previous one. All no-ops
  without an AC. Sequencer timer is cleared on stop; never leaks
  across runs (startGame stops menu music, death/win stop boss music).

src/platform/persistence.js  WS-4 — settings.audio
  Meta version stays 1. `settings.audio = { master:0.8, music:0.7,
  ambience:0.6, sfx:0.9, muted:false }` (defaults frozen here).
  _sanitizeMeta clamps each to 0..1 (numbers only; mistyped/missing
  fields fall back to defaults). Legacy `settings.sound:false` maps
  to `audio.muted=true` on load (one-way migration; `sound` itself is
  left untouched in the stored object). New helpers:
    getAudioSettings() -> cloned {master,music,ambience,sfx,muted}
    setAudioSettings(patch) -> validates, clamps, saves, returns
      the stored settings (or false when persistence is unusable).

app/index.html + interface.js + boot.js   WS-4 — controls + focus
  Start-screen settings block `#audioSettings` with four labelled
  range inputs (Master / Music / Ambience / Effects, 0–100) + the
  existing mute button (kept, still the mute control). Sliders are
  keyboard-focusable, labelled, aria-valuetext as percent; changes
  apply live (input event) and persist on change. interface.js gains
  buildAudioSettings() / syncAudioSettingsUI() (guarded no-ops when
  markup is absent, as with every other Phase 3–5 UI addition).
  boot.js applies stored settings at boot (levels + mute) before the
  first user gesture; it must NOT create an AudioContext (creation
  still waits for a gesture — autoplay policy).
  Focus: window blur / document visibilitychange hidden -> suspend
  the AC (ambience + music pause with it; SFX simply cannot fire
  while suspended) and duck nothing else; focus/visible -> resume
  only if not muted. Implemented in interface.js as a small guarded
  listener block; never throws; never resumes while muted.

src/load-order.json          WS-5 (coordinator integration)
  Insert after audio.js, in this order: synth.js, sfx.js,
  ambience.js, music.js. (persistence.js already loads before
  audio.js, so settings helpers exist at boot.) Version stays 1.
```

## §3. Style + safety rules (binding on every WS)

- `var`, function declarations, `"use strict"` at file top, same header
  comment style as existing modules (Globals defined/used, Source line
  where applicable; new files say "NEW in Phase 6").
- Never touch gameplay RNG (`RNG`), game state, turn costs, or log
  text except the guarded sfx call insertions in §2.
- Every new call site is guarded (`typeof fn === "function"`); every
  audio call is guarded so a missing/failed AudioContext is a silent
  no-op. The game must be fully playable with audio entirely absent
  (no `window.AudioContext` at all) — prove it in the harness.
- No `innerHTML` for settings UI (build nodes with createElement or
  static markup in index.html only). No new dependencies. No binary
  files. No network fetches.
- Do not fix F4 (start overlay clipped at 800px) or F5 (floating-text
  overlap) — Phase 7 territory; do not touch those code paths.
- Do not touch the Phase 4 remainders (bomb kill-path unification,
  cursed relics in unidentified pools, midnight-crossing daily edge,
  save v1 not persisting shrines/vaults/fountains/lastReliefFloor).
- Do not re-baseline any failing test. Spent harness sections stay
  spent; document them exactly as Phase 3–5 did.

## §4. Workstreams (6)

- WS-1 engine+synth: audio.js rewrite (buses, volumes, suspend/
  resume, failure guards) + synth.js + mc-phase6-ws1.cjs.
- WS-2 SFX set: sfx.js + call-site wiring + mc-phase6-ws2.cjs.
- WS-3 ambience+music: ambience.js + music.js + floor/boss hooks +
  mc-phase6-ws3.cjs.
- WS-4 controls: persistence.js settings.audio + index.html settings
  UI + interface.js UI fns + boot.js apply-at-boot + focus handling
  + mc-phase6-ws4.cjs.
- WS-5 integration (coordinator): merge WS-1..4, load-order.json,
  PHASE6-INTEGRATION.md, mc-phase6-integration.cjs, full suite.
- WS-6 verification (independent): re-run all harnesses, live
  Electron check + OfflineAudioContext WAV render for human
  listening, adversarial review. Own branch, no integration edits.

Each WS works in its own worktree off this design commit, commits
locally only, and delivers a PHASE6-PATCHES-wsN.md. File ownership is
exclusive per §2 except turn-engine.js (WS-2 call sites in tryMove/
combat-adjacent lines; WS-3 hooks in descend()/boss-entry lines —
different functions; coordinator resolves any merge conflict).

## §5. Test strategy

- FakeAudioContext in harnesses: a stub AC recording every node
  creation (oscillator/gain/bufferSource/biquad), connect() edges,
  start/stop calls and scheduled params — so tests assert bus routing,
  volumes, mute gating and scheduler behaviour WITHOUT real audio.
  (WS-1 delivers the stub as tests/harness/fake-audio.cjs, shared by
  WS-2..4 harnesses and the integration harness.)
- Each WS harness proves its own system in the vm-loaded game script
  (load-game.cjs, as Phases 3–5 did) plus the fake AC.
- Integration harness mc-phase6-integration.cjs proves the merged
  game: all 14 §1 sounds fire through real call paths; volumes/mute
  persist across a meta round-trip; no-AC boot plays the full game
  (determinism run); focus suspend/resume transitions; ambience +
  music start/stop exactly once per run lifecycle.
- Full suite must stay green: baseline, Phase 1 defects, Phase 2
  extraction, Phase 3 integration (84/84), Phase 4 integration
  (90/90), Phase 5 integration (33/33), Phase 4 balance (10/10),
  loop2-gamepad, mc-ws1, mc-ws4.
- Live Electron (WS-6): boot the real game, drive a short run,
  assert scheduled audio nodes exist in the page; render the music +
  ambience + a SFX medley through OfflineAudioContext in the page,
  export WAV, save under verify/ for human listening. If the VM has
  no audio device, say so explicitly — never claim speaker playback
  that did not happen.

## §6. Acceptance (§6 of the design doc — all must hold)

1. All 14 mission §10 sounds exist as named, callable cues.
2. Master/music/ambience/SFX volumes are independently settable
   (0..1), mute works, and all five persist across sessions and
   apply at boot without creating an AudioContext pre-gesture.
3. With no AudioContext (deleted from the stub window) the full game
   plays: determinism run, combat, boss, death, win — zero throws.
4. Focus loss suspends audio; focus return resumes (unless muted).
5. Ambience follows the biome; boss music starts on boss floors and
   stops at run end; menu music plays only on menus.
6. No binary assets, $0, no third-party audio, no new dependencies.
7. Full suite green + integration harness green; no test re-baselined.
8. Live Electron evidence + a human-listenable WAV render exist.
9. F4/F5 untouched; Phase 4 remainders untouched.
10. Verdict stays NOT RELEASE-QUALIFIED (standing — Windows/Store/
    human playtest still open).
