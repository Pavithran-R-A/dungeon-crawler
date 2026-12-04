# THE MOSSY CRYPT — PHASE 6 PATCHES, WS-3 (ambience + music)

Workstream WS-3 of the Phase 6 design freeze
(`docs/release/PHASE6-DESIGN.md` §2 WS-3, §3, §5, §6).
Base: design-freeze commit `4ef4d49`. Branch: `mc-phase6-ws3`.
Worktree: `~/workspace/dungeon-crawler-worktrees/mc-phase6-ws3`.
$0 spend. No third-party audio, no binary assets, no new dependencies.

## 1. Files changed

| File | Change |
|---|---|
| `src/presentation/ambience.js` | NEW (232 lines): crypt soundscape |
| `src/presentation/music.js` | NEW (252 lines): procedural music sequencer |
| `src/platform/input.js` | Hook: `maybeStartMenuMusic()` + keydown call; `startGame()` stops menu music, starts ambience |
| `src/core/turn-engine.js` | Hook: `descend()` retunes ambience, boss floors play intro + theme, other floors stop boss music |
| `src/presentation/interface.js` | Hook: `loseGame()` death sequence + stop; `winGame()` victory music + stop |
| `tests/harness/mc-phase6-ws3.cjs` | NEW (49 checks): WS-3 harness with inline fake AudioContext |
| `docs/release/PHASE6-PATCHES-ws3.md` | This file |

Nothing else touched. In particular NOT touched: `audio.js`, `synth.js`
(does not exist yet — WS-1), `sfx.js` (WS-2), `persistence.js`,
`boot.js`, `app/index.html`, `src/load-order.json` (WS-5 owns the
insertion of the two new modules after `audio.js`). No gameplay RNG,
game state, turn cost, or log text changed anywhere.

## 2. Ambience (`src/presentation/ambience.js`)

API: `startAmbience(biomeId)`, `stopAmbience()`,
`setAmbienceBiome(biomeId)`. All no-ops without an AudioContext and
never throw; a muted game never creates an AudioContext here.

Layers, all routed through `ambienceGain` when WS-1's bus exists
(guarded `typeof ambienceGain !== "undefined"`), falling back to
`ac.destination` until then:

- **Drone** — two detuned sines at `droneFreq` and `droneFreq * 1.013`
  (~55 / 55.7 Hz in the Mossy Crypt), through a drone gain breathed
  by a 0.07 Hz LFO.
- **Wind** — a looped 2 s seeded white-noise buffer through a
  bandpass filter, swept by a 0.05 Hz LFO on the filter frequency.
- **Drips** — a `setInterval` scheduler (250 ms tick) fires a short
  sine plip (500–1400 Hz, sliding down) every 1.5–4.5 s at the
  default rate; the pitch and the next interval come from a local
  mulberry32 (seeded, cosmetic only) — never the gameplay RNG.
- **Distant rumble** — the same scheduler fires a rare low thump
  (sine 48 → 28 Hz) every 20–40 s at the default rate.

`stopAmbience()` clears the scheduler (no timer leaks) and stops
every started node; it is idempotent. Starting twice only retunes
the running layers — no doubled drone, no second scheduler.

### Per-biome table (`AMBIENCE_BIOMES`, frozen)

`dripRate` / `rumbleRate` are dimensionless multipliers on the base
drip interval (1.5–4.5 s) and rumble interval (20–40 s); above 1
means more frequent.

| Biome id | droneFreq | windCutoff | dripRate | rumbleRate |
|---|---|---|---|---|
| `mossy-crypt` | 55 Hz | 400 Hz | 1.0 | 1.0 |
| `flooded-halls` | 49 Hz | 700 Hz | 1.7 | 0.8 |
| `ember-deep` | 62 Hz | 300 Hz | 0.45 | 1.6 |
| `fungal-grotto` | 58 Hz | 550 Hz | 1.2 | 0.6 |
| `bone-cathedral` | 52 Hz | 350 Hz | 0.8 | 1.3 |

Unknown biome ids fall back to the Mossy Crypt row, never throw
(`startAmbience("no-such-biome")` and `setAmbienceBiome(...)` are
both covered by the harness). `setAmbienceBiome()` on a stopped
soundscape just remembers the biome for the next start.

## 3. Music (`src/presentation/music.js`)

Step sequencer with lookahead scheduling: `setInterval` every
100 ms, schedules 200 ms ahead. All note tables are frozen arrays
— no randomness in any melody. Everything routes through
`musicGain` when it exists (same guarded fallback as ambience).
Starting a theme stops the previous one; the sequencer timer is
cleared on stop; nothing leaks across runs.

API: `startMenuMusic()`, `stopMusic()`, `startBossMusic(bossId)`,
`bossIntro(bossId)`, `playDeathSequence()`, `playVictoryMusic()`.

### Note tables (frozen)

- **`MENU_MOTIF`** — sparse A-minor plucks, 8 bars × 8 eighth-note
  steps (64 steps), step 0.45 s, ~29 s loop. 16 events on A2 110 /
  E3 164.81 / G3 196 / A3 220 / C4 261.63 / E4 329.63 / A4 440.
- **`BOSS_ROOTS`** — root per boss id: Bone King (`king`) A2 110 Hz,
  Drowned Duchess (`duchess`) D3 146.83 Hz, Ember Matriarch
  (`matriarch`) F3 174.61 Hz, Spore Mother (`sporemother`) G3 196 Hz,
  Crypt Sovereign (`sovereign`) C3 130.81 Hz. Boss ids are the combat
  ids — `king` from `makeEnemy("king")`, the rest from `BOSS_TABLE`
  (`src/combat/bosses.js`). Unknown ids fall back to the Bone King root.
- **`BOSS_PATTERN`** — driving pulse, 4 bars × 8 steps (32 steps),
  step 0.28 s (~107 BPM), looping: quarter-note sine thump on the
  even steps, off-beat triangle plucks at root × {1.5, 2, 2.5, 3}.
  The pattern is identical for every boss; only the root differs.
- **`bossIntro(bossId)`** — one-shot, plays once on boss-floor entry:
  low saw-pad swell (root + fifth + a dissonant minor-second rub at
  root × 1.06, slow attack) over three drum hits at 0 / 0.5 / 1.0 s.
  It does not touch the sequencer; the caller starts the boss theme
  right after it.
- **`DEATH_SEQUENCE`** — descending 4-note line A3 220 → G3 196 →
  E3 164.81 → A2 110 (sawtooth), then silence. One-shot.
- **`VICTORY_ARPEGGIO`** — rising arpeggio that EXTENDS the existing
  `sfx.win` notes (C5 523.25 / E5 659.25 / G5 783.99 / C6 1046.50)
  upward through E6 / G6 / C7, then closes on a held tonic chord.
  One-shot.

## 4. Hook call sites (all guarded `typeof fn === "function"`)

- **`src/platform/input.js`** — `maybeStartMenuMusic()` (new, called
  from the `keydown` handler when `gameState === "start"`; see §6 for
  the gesture limitation). `startGame()`: `stopMusic()` then
  `startAmbience(getBiomeForFloor(floorNum).id)` after `resetRun()`.
- **`src/core/turn-engine.js`** — `descend()` only (WS-2 owns the
  `tryMove` call sites; this diff stays in `descend()`/boss-entry
  lines): `setAmbienceBiome(getBiomeForFloor(floorNum).id)`; on a
  boss floor, `bossIntro(_bossId)` + `startBossMusic(_bossId)` where
  `_bossId` is `"king"` on floor 5 and `BOSS_TABLE[floorNum].type`
  otherwise; on a non-boss floor, `stopMusic()`.
- **`src/presentation/interface.js`** — `loseGame()`/`winGame()` only
  (WS-4 owns the settings UI functions): `loseGame()` calls
  `playDeathSequence()` + `stopMusic()`; `winGame()` calls
  `playVictoryMusic()` + `stopMusic()`. The death/victory notes are
  one-shots already scheduled on the AudioContext, so the `stopMusic()`
  after them cannot cancel the sequence.

## 5. Test results

Harness: `tests/harness/mc-phase6-ws3.cjs` — **49/49 PASS**.
It loads the real game script via `load-game.cjs` plus the two new
modules appended in WS-5 load order, with an **inline minimal fake
AudioContext stub** (the shared `fake-audio.cjs` does not exist in
this worktree yet — WS-1 owns it; the stub here is self-contained
and records node creation, `connect()` edges, param writes, and
start/stop calls). Timers are stubbed and driven by hand; the fake
clock is advanced explicitly. What it proves: ambience layers route
through `ambienceGain`; the per-biome table covers all 5 ids +
unknown-id fallback; the drip scheduler starts/stops cleanly (one
live interval after start, none after stop, none leaked on a second
start; plips and rumbles actually fire under the driven scheduler);
the menu motif schedules the identical frequency sequence on two
fresh boots; the boss theme root differs per boss; start-twice =
one theme, stop clears the timer; everything is callable with no
AudioContext (zero throws, including the real `startGame` /
`descend` / `loseGame` / `winGame` / keydown paths); the hook wiring
through the real game paths (menu music on keydown → stopped by
startGame → ambience starts; boss floor 5 intro + theme; floor 6
stops boss music and retunes to flooded; death line; victory
arpeggio; Duchess root on floor 10, Matriarch root on floor 15).

Regression suite (same worktree, no re-baselining):

| Harness | Result |
|---|---|
| `mc-baseline` | 21 PASS, 0 FAIL |
| `mc-phase1-defects` | 57 PASS, 0 FAIL |
| `mc-phase3-integration` | 84 PASS, 0 FAIL |
| `mc-phase4-integration` | 90 PASS, 0 FAIL |
| `mc-phase5-integration` | 33 PASS, 0 FAIL |
| `mc-phase6-ws3` (this workstream) | 49 PASS, 0 FAIL |

## 6. Menu-music gesture limitation (honest note)

Menu music **cannot** start on page load — the browser autoplay
policy forbids creating/resuming an AudioContext before a user
gesture. It starts on the **first keydown while the start screen is
shown** (`maybeStartMenuMusic()` in the `keydown` handler) and plays
once per start-screen visit (`startMenuMusic()` no-ops while the
motif is already playing). `startGame()` stops it again. Consequence:
a mouse-only visitor who never presses a key hears no menu music
(the Start button click starts the game, which stops the motif
before it could play). Widening the trigger to start-screen button
clicks is a one-line WS-5/coordinator decision; the current behaviour
is exactly what the task specified (keydown handler only).

## 7. Skipped / open items (nothing hidden)

- **Ambience on the end screens is NOT stopped.** The task's hook
  spec for `loseGame()`/`winGame()` lists only the death/victory
  music + `stopMusic()`; the design (§2) says ambience "stops on end
  screens only if the run ends", which would argue for a
  `stopAmbience()` call there. I followed the task's explicit call
  list and did not add it. Behaviour as delivered: the drone/wind
  keep playing over the death/win screen, and the next `startGame()`
  retunes the running layers to the floor-1 biome. If the coordinator
  wants it stopped, it is a one-line guarded addition in each of
  `loseGame()`/`winGame()` — flagging here rather than deciding
  unilaterally.
- **No shared `fake-audio.cjs`.** WS-1 owns that stub; my harness
  embeds its own minimal fake AudioContext (documented in the file
  header). WS-5 may consolidate the two stubs at integration.
- **No local noise-buffer primitive.** The wind layer builds its own
  2 s seeded noise buffer inline; WS-1's `synth.js` `noiseBuffer()`
  will own a shared one after integration, and this file can switch
  to it with a guarded call (the fallback is already structured for
  that). The noise seed (`0xC0FFEE`) is cosmetic only.
- **`load-order.json` untouched** (WS-5 integration): the two new
  modules are not yet in the load order, so a plain boot of the
  game in this worktree does not load them — the harness appends
  them explicitly, and the hooks are all guarded no-ops until then.
  The regression harnesses above therefore ran the game *without*
  the new modules loaded, which is exactly the pre-integration
  state; the WS-3 harness is the one that proves the modules.
- **No live listening evidence.** WS-6 owns the Electron check and
  the OfflineAudioContext WAV render; nothing here claims speaker
  playback. The fake-AC recordings prove scheduling/routing, not
  how it sounds.
- **Muted gating is belt-and-braces.** Every public entry point
  returns early while `muted` is set (so no AudioContext is created
  while muted, as the current `audio.js` requires). After WS-1
  lands, mute will additionally silence the master bus; the early
  return stays harmless.
