# THE MOSSY CRYPT — PHASE 6 WS-2 PATCHES: SFX SET

Workstream WS-2 (SFX set), Phase 6 design freeze 4ef4d49.
Branch `mc-phase6-ws2`, worktree
`~/workspace/dungeon-crawler-worktrees/mc-phase6-ws2`.
Committed locally only; never pushed.

## §1. What was built

### New file: `src/presentation/sfx.js`

Extends the `sfx` object AFTER audio.js loads (frozen load position
audio.js -> synth.js -> sfx.js; WS-5 registers it in load-order.json).
Adds exactly the 12 frozen new names — footstep, sword, armor,
enemyAttack, coin, merchant, trap, secret, relic, achievement, uiClick,
heal — and NEVER redefines or replaces any of the 11 existing names
(hit, bump, hurt, kill, pickup, potion, weapon, stairs, boss, death,
win). Proven by harness §B (legacy oscillator counts pinned) and §C1
(source scan: no `sfx.<legacy> =` assignment).

Every effect is built on `tone()`, the single SFX choke point, so it
routes through the sfx bus and honours mute exactly like the legacy
effects. Each effect guards its primitive (`_sfxTone` checks
`typeof tone === "function"` and try/catch-wraps the call), so a
missing/failed primitive is a silent no-op, never a throw — the game
stays fully playable with audio entirely absent (harness §K, §L).

**Synth texture deliberately deferred.** `synth.js` does not exist in
this worktree yet (WS-1 owns it), and the frozen design names no
accessor for the sfx bus node a synth primitive would need as its
destination. Rather than invent an API or route a noise layer through
`ac.destination` (which would bypass the sfx bus and the mute path),
the WS-2 effects are complete `tone()` figures. Layering filtered-noise
texture (footstep thud, sword swish, trap snap) under these figures is
integration work for WS-5 once synth.js and a bus accessor exist; the
effect functions are small self-contained figures, so a texture layer
slots in without touching call sites. The harness proves the
tone()-only figures end to end through the real call paths.

Effect figures (all `tone()` calls, freq/dur/type/vol/slideTo/delay):

| name | figure |
|---|---|
| footstep | 72 Hz sine thud, 0.06 s, slide to 48 |
| sword | 920 Hz sawtooth swish sliding to 320 + 1500 Hz triangle ping |
| armor | 220 Hz square clang sliding to 110 + 164 Hz triangle |
| enemyAttack | 150 Hz sawtooth swing sliding to 65 + 300 Hz square |
| coin | 1318 Hz + 1760 Hz sine clink |
| merchant | 660 / 880 / 1318 Hz triangle chime |
| trap | 300 Hz square snap sliding to 90 + 1800 Hz sawtooth hiss |
| secret | 523 / 784 / 1046 Hz sine shimmer |
| relic | 440 / 554 / 659 / 880 Hz triangle arpeggio |
| achievement | 523 / 659 / 784 / 1046 Hz triangle fanfare |
| uiClick | 700 Hz sine blip, 0.04 s |
| heal | 520→880, 880→1320, 1320 Hz sine rise — brighter than potion |

### The heal / potion decision

`heal` is a distinct brighter figure (see table), NOT an alias of
potion. Only ONE call site switches: `drinkPotion()` in
`src/core/turn-engine.js` now plays `heal` instead of `potion` — no
double-play. `sfx.potion` keeps working and stays wired at its other
two sites, which are not potion drinks: bandage (`useBandage`,
features.js) and fountain (`drinkFromFountain`, pacing.js). Harness
§G7–G9 proves all three: drink → heal ×1 / potion ×0; bandage →
potion ×1 / heal ×0; fountain → potion ×1 / heal ×0.

## §2. Call sites (every change, file by file)

All insertions are guarded `typeof sfx.<name> === "function"` checks
on a single line; no turn cost, state, RNG, or log-text change
anywhere. Harness §C5 source-scans every new-name call for its guard.

### `src/core/turn-engine.js`

- **footstep** — in `tryMove`, immediately after
  `player.x = nx; player.y = ny;`. Reached only by a genuine step:
  wall bumps return earlier (they already play `bump`), bump-attacks /
  ranged / reach / merchant-bump all return earlier. Exactly once per
  accepted move (harness §D1–D3).
- **relic** — in the `it.kind === "relic"` pickup branch, REPLACES the
  `sfx.pickup()` call. Gold / potion / weapon / consumable pickups
  keep `pickup` / `weapon` exactly as before (harness §G5–G6).
- **heal** — in `drinkPotion`, replaces `sfx.potion()` (see §1).

### `src/combat/combat.js`

- **sword** — in `playerAttack`, next to the existing `sfx.hit()`.
  `playerAttack` is the single funnel for bump, reach and ranged
  attacks, so this ONE site covers all three and `tryMove` carries no
  second sword call — no double-play (harness §E1, §E4, §E5). The
  ranged (Ranger 2-tile) shot therefore plays the sword figure too;
  there is no separate bow/arrow cue in the frozen name list.
- **enemyAttack** — at the top of `enemyDamagePlayer`, BEFORE the
  dodge roll, on purpose: a dodged swing still makes a sound (the
  swing happened, it missed). Every enemy branch in `enemyTurn`
  funnels through this one function, so it fires exactly once per
  strike attempt, including boss specials, spits, arrows, fireballs
  and the spore aura (harness §F1, §F3).
- **armor** — in `enemyDamagePlayer`, next to the existing `sfx.hurt()`.
  Only when the hit actually lands: a dodged attack returns before
  this line (harness §F1, §F3–F4). Note the game has no player armor
  stat to gate on, so — per the WS-2 brief, "armor when the player
  takes a hit" — it plays on every landed hit, not only on blocked
  ones.
- **coin** — on gold gain, at both kill-loot sites in `playerAttack`
  (main kill and pierce kill). The kill cue still plays; coin marks
  the gold landing in the purse (harness §E3).

### `src/dungeon/features.js`

- **trap** — in `triggerTrap`, next to the existing `sfx.hurt()`.
  Fires exactly once per trigger (`armed` guards re-trigger); a
  re-step on the disarmed trap is silent (harness §G1–G2).
- **secret** — in `checkSecretRoomEntry`, where `secretRoom.found`
  is set. This is the single reveal point (the `found` flag gates
  re-entry), so it fires exactly once per room (harness §G3–G4).
- **coin** — in `onEliteKilled`, after `gold += bonus` (elite bonus
  purse).

### `src/progression/economy.js`

- **merchant + coin** — in `buyItem`, on the success path, REPLACING
  the trailing `sfx.pickup()`. A completed purchase plays merchant
  (transaction chime) + coin (gold changing hands), exactly once
  each. The legacy `pickup` cue is retired at THIS site only — floor
  pickups keep it. Failed buys keep `bump` (all three failure paths
  untouched). Weapon buys keep their `sfx.weapon()` as well (that is
  the equip cue, pre-existing). There is NO sell function anywhere in
  the game (grep for "sell" finds only `sold` flags), so "buy/sell"
  reduces to buy (harness §H1–H3).
- **coin** — in `buyItem`'s relic-refund path, after
  `gold += entry.price` (gold back in the purse; no merchant cue —
  no purchase completed) (harness §H4).
- Re-roll (`rerollMerchantStock`) deliberately gets NO cue: it is
  neither a buy nor a gold gain, and no cue is assigned to it by the
  design. A later WS may add `coin` there; the call is one line.

### `src/core/achievements.js`

- **achievement** — in `achievements.check()`, after the unlock loop,
  when `newly.length > 0`. `check()` is the single fire path:
  `fireAchievementEvent` (serialization.js) calls it once per event,
  and `newly` is non-empty only when something actually unlocked, so
  this fires exactly once per unlock (harness §I1–I2). There is NO
  toast UI in the game — `unlockAchievement` (persistence.js) only
  persists the id, and neither serialization.js nor persistence.js is
  in the WS-2 file list — so the cue lives here, at the decision
  point, rather than in a toast path that does not exist.

### `src/platform/input.js`

- **uiClick** — in `dispatchAction`, in the three mutually exclusive
  menu branches of the single dispatcher funnel (one funnel, not
  per-button): `"start"` (after `startGame()` — covers the start /
  again buttons, Enter / Space, gamepad A / Start), `"daily"` (after
  a successful `startDailyRun()`), and `"select-"` (after a
  successful `selectClass()`). Ignored dispatches (mid-run start,
  held-key repeats) stay silent (harness §J1–J5). Difficulty cycling
  (D) and boon cycling (U) deliberately get NO click: they are key
  cycles with no button activation. The mute button (`toggleMute`)
  and drink button get none either — they are not menu activations
  in the brief's sense.

### `src/dungeon/mysteries.js` — SKIPPED, no change

No shrine/vault reveal path exists to hook. Shrines announce
*offers* via `checkShrineOffers` (the shrine is visible on the board;
stepping on it is the acceptance, not a reveal), and vaults carry a
`found` flag that nothing ever sets — there is no vault-reveal
function at all. Wiring `secret` into `checkShrineOffers` would
mislabel an offer as a reveal and would fire once per shrine rather
than per discovery. Left for a future WS if a genuine reveal path is
added; the secret-room reveal is covered in features.js instead.

## §3. Files NOT touched (ownership)

audio.js, synth.js (absent), ambience.js, music.js, persistence.js,
interface.js, boot.js, app/index.html, load-order.json (still 33
modules, no sfx.js — WS-5 registers it), serialization.js,
enemies.js, pacing.js, state.js, and every other file. In
particular, no gameplay RNG, game state, turn cost, or log text was
changed — every edit is a guarded sfx call (or the pickup→relic /
pickup→merchant / potion→heal cue substitutions above, which change
sound only).

## §4. Harness: `tests/harness/mc-phase6-ws2.cjs`

51 checks, all passing. The game script is vm-loaded via
load-game.cjs with sfx.js appended after it (its frozen load
position), driven through real call paths with a recording fake
AudioContext embedded in the harness file (the shared
tests/harness/fake-audio.cjs does not exist in this worktree yet, so
nothing outside the harness file is required). Coverage:

- A: all 12 new names exist, callable with no AC (zero throws, zero
  oscillators); sfx holds 23 names total.
- B: all 11 legacy effects keep their tone() call counts (oscillator
  counts pinned: hit 1, bump 1, hurt 1, kill 2, pickup 2, potion 2,
  weapon 3, stairs 3, boss 3, death 1, win 4).
- C: source scans — no legacy redefinition, no RNG/Math.random in
  sfx.js, exactly the 12 frozen names, load-order.json untouched,
  every new-name call site typeof-guarded.
- D: footstep ×1 per accepted move, ×0 on wall bump.
- E: sword ×1 per attack (bump / non-lethal / Ranger ranged shot);
  kill loot coin ×1, ×0 when nothing dies.
- F: enemy strike enemyAttack + armor + hurt ×1 each; dodged strike
  enemyAttack ×1, armor + hurt ×0, no damage.
- G: trap ×1 (×0 re-stepped disarmed), secret ×1 (×0 re-entry),
  relic ×1 with pickup ×0, gold pickup ×1 with coin ×0, potion
  drink heal ×1 / potion ×0, bandage + fountain potion ×1 / heal ×0.
- H: buy merchant + coin ×1 each, pickup ×0; failed buy bump ×1,
  merchant + coin ×0; refund coin ×1, merchant ×0, gold unchanged.
- I: achievement ×1 on first unlock, ×0 on a later kill with no
  new unlock.
- J: uiClick ×1 per accepted start / daily / class-select dispatch,
  ×0 on ignored dispatches.
- K: tone() deleted → all 12 fns silent no-ops; sfx.footstep
  deleted → the game still moves, no throw.
- L: full game (boot + moves + attack + drink) with no AudioContext
  at all — zero throws, run plays, zero oscillators.

## §5. Regression results (this worktree)

| harness | pass | fail |
|---|---|---|
| mc-phase6-ws2 (this WS) | 51 | 0 |
| mc-baseline | 21 | 0 |
| mc-phase1-defects | 57 | 0 |
| mc-phase3-integration | 84 | 0 |
| mc-phase4-integration | 90 | 0 |
| mc-phase5-integration | 33 | 0 |

No test re-baselined. `mc-phase2-extraction` was also run: it
crashes reading `scripts/stage-win32.js`, which is tracked at
4ef4d49 but absent from this worktree's sparse checkout (sparse set
is app/docs/src/tests/verify, per the WS brief) — and absent from
the mc-phase6 worktree too. Pre-existing environment artifact, not
caused by any WS-2 change, and not in the required suite list; left
for the coordinator (either widen the sparse set or record the
harness as environment-blocked).

## §6. Remaining gaps / coordinator decisions

1. **bossRoar not defined.** The design §2 name list includes
   `bossRoar`, but the WS-2 brief's frozen list has only the 12
   names above. bossRoar belongs with the boss-intro cues
   (music.js territory); WS-2 did not invent it. Coordinator: assign
   it (WS-3?) or drop it from the design list.
2. **Synth texture deferred** (see §1): tone()-only figures until
   synth.js + a bus accessor exist; WS-5 integration point.
3. **Blast loot has no coin.** `onEnemyDeath` (enemies.js:181) pays
   gold for blast kills, but enemies.js is outside the WS-2 file
   list, so that gold gain is silent. One guarded line, needs a
   file-list extension or another WS.
4. **No sell mechanic exists**, so "merchant on buy/sell" is buy
   only. If a sell feature lands later, it should play merchant +
   coin on the same pattern as `buyItem`.
5. **Reroll has no cue** (see §2, economy.js) — deliberate skip,
   one line to add if wanted.
6. **Shrine/vault reveal has no hook point** (see §2,
   mysteries.js) — needs a genuine reveal path before `secret` can
   be wired there.
7. **No live listening evidence.** This WS is vm-harness only by
   design; the OfflineAudioContext WAV render + human listening is
   WS-6's job (design §5).
8. **sfx.js is not in load-order.json yet** — WS-5 registers it
   (after synth.js). Until then the file loads only in this harness.
