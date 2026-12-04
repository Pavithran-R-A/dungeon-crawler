# PHASE 5 — WS-4 PATCHES: item/feature/icon sprites + DOM UI + log migration

Workstream: WS-4 (item/feature/icon sprites, DOM UI, log migration).
Base: local commit `37e169b` (Phase 4 HEAD). Branch: `mc-phase5-ws4`.
Scope: presentation migration only — **no game logic, numbers, or behaviour
changed**. Every edit below drops an emoji prefix/icon or swaps it for an
original vector drawing; every word, number, id, class, and attribute the
game and the harnesses rely on is preserved.

Files owned by this workstream (only these were touched):

| File | Change |
|---|---|
| `src/presentation/sprites-items.js` | NEW — 17 original vector sprites |
| `app/index.html` | emoji → inline SVG icons |
| `src/presentation/interface.js` | end-screen / unlock strings |
| `src/presentation/audio.js` | mute label update preserves the SVG |
| `src/dungeon/features.js` | ADD `TRAP_SPRITE` map only |
| `src/progression/relics.js` | log strings only |
| `src/dungeon/mysteries.js` | log strings only |
| `src/combat/combat.js` | log strings only |
| `src/core/turn-engine.js` | log string only |
| `src/progression/pacing.js` | `FOUNTAIN_GLYPH` → `FOUNTAIN_SPRITE` (§7 item, see below) |
| `tests/harness/mc-phase5-ws4.cjs` | NEW harness |
| `tests/harness/mc-phase4-integration.cjs` | lore assertion migration |
| `tests/harness/mc-ws5-presentation.cjs` | mute-button markup regex |
| `tests/harness/mc-phase4-ws4.cjs` | §5a anchor + B5 |
| `tests/harness/mc-phase4-ws3.cjs` | relic/lore emoji in anchors + assertions |
| `tests/harness/mc-phase3-ws1.cjs` | turn-engine anchor/replacement emoji |

Not touched (other workstreams): `src/presentation/renderer.js`,
`src/load-order.json` (WS-5), `src/presentation/sprites.js` /
`sprites-tiles.js` (WS-2), `src/presentation/sprites-entities.js` (WS-3).

## 1. Sprite inventory — `src/presentation/sprites-items.js` (new)

Contract: `fn(ctx, s, o)` — draws in an `s×s` box whose top-left is the
current origin, working in a 32×32 unit space scaled by `s/32`. Vector
paths only: no `fillText`, no `Math.random`, deterministic, readable at
10px. If a global `registerSprite(id, fn)` exists, every id registers;
the `ITEM_SPRITES` table is always exposed as a global so the harness
(and any loader that runs before the registry exists) can use it
directly. Same stub pattern as WS-3. Load-order wiring is WS-5's
(`src/load-order.json` — not yet listing this file; WS-5 adds it when
the renderer starts drawing these).

| Sprite id | Drawing (all original vector art) |
|---|---|
| `item-gold` | coin pile — three gold coins, dark rim, highlight |
| `item-potion` | corked flask, round red body, pale highlight |
| `item-bomb` | black sphere, curved fuse, gold spark |
| `item-bandage` | pale wrap with binding lines + rolled end |
| `item-smoke` | three overlapping grey puffs |
| `item-relic` | bright blue faceted gem |
| `item-relic-unidentified` | same gem dark + violet shroud with knotted tie (distinct from identified) |
| `item-weapon` | diagonal steel blade, gold guard, brown hilt, gold pommel |
| `trap-spike` | stone base plate, three steel spikes |
| `trap-poison` | wall dart + green poison cloud — deliberately skull-free (the old skull glyph is retired, not redrawn) |
| `trap-dart` | stone wall plate firing a horizontal dart |
| `prop-fountain` | stone basin, pedestal bowl, blue water |
| `prop-shrine-ember` | stone brazier, two-tone flame |
| `prop-shrine-blood` | dark altar slab, red drips |
| `prop-shrine-nameless` | blank standing stone, deliberately uncarved |
| `prop-merchant` | hooded trader, violet cloak, pack with gold coin |
| `prop-vault` | banded treasure chest, gold lock, spilling coins |

## 2. Full inventory of removed emoji (old → new)

### 2a. `app/index.html` — inline SVG icons (original hand-drawn paths)

| Location | Old | New |
|---|---|---|
| `#drinkBtn` (line 108) | `🧪 Drink` | potion SVG + ` Drink` (same id, same `title`) |
| `#consBomb` label (110) | `💣` | bomb SVG inside the same `<span class="lbl">` |
| `#consBandage` label (111) | `🩹` | bandage SVG inside the same `<span class="lbl">` |
| `#consSmoke` label (112) | `💨` | smoke SVG inside the same `<span class="lbl">` |
| `#muteBtn` (113) | `🔊 Sound` | speaker SVG + `<span class="lbl">Sound</span>` (same id, `title`, `aria-pressed`) |
| start-screen `<h1>` (122) | `⚔️ The Mossy Crypt` | sword SVG + ` The Mossy Crypt` |
| `#merchantTitle` (166) | `🧑‍🌾 Wandering Merchant` | plain text `Wandering Merchant` |

CSS added (same file): HUD/button SVGs sized to the text baseline
(`#hud svg` 16px, `#hud .lbl svg` 14px, `.card h1 svg` 26px);
`#muteBtn .lbl` keeps the label at button size (the generic `.lbl`
rule would otherwise shrink/dim it). All SVGs are inline, no external
files, `aria-hidden="true"` (decorative).

### 2b. `src/presentation/audio.js` — `setMuted()`

| Old | New |
|---|---|
| `b.textContent = muted ? "🔇 Muted" : "🔊 Sound";` | updates only the `.lbl` span's `textContent` (`"Muted"` / `"Sound"`); the speaker SVG is never touched |

Fallback: a minimal DOM with no `querySelector` / no `.lbl` child
(harness stubs) gets the plain label on the button itself, as before —
so the old stub-DOM mute checks keep passing. `title` and
`aria-pressed` handling unchanged.

### 2c. `src/presentation/interface.js`

| Location | Old | New |
|---|---|---|
| `showEnd()` unlock line | `"🏆 Unlocked: " + names.join(", ")` | `"Unlocked: " + names.join(", ")` |
| `loseGame()` | `showEnd(false, "☠️ You Died", ...)` | `showEnd(false, "You Died", ...)` |
| `winGame()` log | `logMsg("👑 The Crypt Sovereign crumbles to dust. You win!")` | `logMsg("The Crypt Sovereign crumbles to dust. You win!")` |
| `winGame()` | `showEnd(true, "👑 Victory!", ...)` | `showEnd(true, "Victory!", ...)` |

(The win-log line was not in the task's §5 list but is a 👑 log line in
this file, covered by the §6 "any other 👑 log lines" rule.)

### 2d. Log strings — emoji prefix dropped, every word and number kept

**`src/combat/combat.js`** (12 lines):

| Old | New |
|---|---|
| `👑 The Bone King's BONE SHATTER fizzles as you slip away into the dark.` | `The Bone King's BONE SHATTER fizzles as you slip away into the dark.` |
| `🌿 The <name> mends the <patient> for <n>.` | `The <name> mends the <patient> for <n>.` |
| `🦡 The Molefiend burrows through the dark!` | `The Molefiend burrows through the dark!` |
| `👻 The Hollow Wraith blinks through the dark!` | `The Hollow Wraith blinks through the dark!` |
| `👹 The Crypt Ogre rears up — get clear!` | `The Crypt Ogre rears up — get clear!` |
| `👹 The Crypt Ogre slams you for <n>!` | `The Crypt Ogre slams you for <n>!` |
| `🥷 The Crypt Thief snatches <n> gold!` | `The Crypt Thief snatches <n> gold!` |
| `🧙 The Ember Cultist summons a Slime Mite!` | `The Ember Cultist summons a Slime Mite!` |
| `🦠 The Sporefiend's spores choke you for 2.` | `The Sporefiend's spores choke you for 2.` |
| `👑 The Bone King unleashes BONE SHATTER for <n>!` | `The Bone King unleashes BONE SHATTER for <n>!` |
| `👑 The Bone King raises his shattered blade — BONE SHATTER is coming! Step away!` | `The Bone King raises his shattered blade — BONE SHATTER is coming! Step away!` |
| `👑 The Bone King's BONE SHATTER fizzles — you stepped out of reach!` | `The Bone King's BONE SHATTER fizzles — you stepped out of reach!` |

**`src/progression/relics.js`** (3 lines):

| Old | New |
|---|---|
| `(relic.cursed ? "😈 Cursed relic! " : "")` | `(relic.cursed ? "Cursed relic! " : "")` |
| `🔍 The strange relic reveals itself: <name> — <desc>` | `The strange relic reveals itself: <name> — <desc>` |
| `🔍 A strange relic crumbles to dust before it can be identified.` | `A strange relic crumbles to dust before it can be identified.` |

**`src/dungeon/mysteries.js`** (2 lines):

| Old | New |
|---|---|
| `logMsg("📜 " + line)` (lore) | `logMsg("Lore — " + line)` |
| `return "⛩️ The " + def.name + " hums before you. ..."` (`shrineOfferText`, logged via `logMsg` in `checkShrineOffers`) | `return "The " + def.name + " hums before you. ..."` |

(The shrine-offer line was not enumerated in the task's §6 list, but it
is a log string in a file scoped "log string only", and the no-emoji
verification (§6) requires it. Recorded here as an additional find.)

**`src/core/turn-engine.js`** (1 line):

| Old | New |
|---|---|
| `👑 The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!` | `The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!` |

### 2e. Sprite-id maps

| File | Old | New |
|---|---|---|
| `src/dungeon/features.js` (after `TRAP_GLYPH`) | — | `var TRAP_SPRITE = { spike: "trap-spike", poison: "trap-poison", dart: "trap-dart" };` with a comment that `TRAP_GLYPH` is retained, deprecated, never rendered after WS-5 |
| `src/progression/pacing.js:70` | `var FOUNTAIN_GLYPH = "⛲";` | `var FOUNTAIN_SPRITE = "prop-fountain";` (header comment's globals list updated likewise). `FOUNTAIN_GLYPH` was only ever a display constant — verified: no reader anywhere in `src/`, `app/`, or `main.js` besides the old B5 harness assertion. |

## 3. Harness edits (documented intentional migration — same events, new strings)

Every edit below replaces an emoji-dependent assertion/anchor with an
equivalent one; no assertion was deleted without a replacement.

### `tests/harness/mc-phase4-integration.cjs` — §G lore, line ~497

Before:
```js
    && G.messages.join(' ').indexOf('📜') !== -1
```
After:
```js
    && G.messages.some((m) => m.indexOf('Lore — ') === 0)
```
Same event (a lore line was logged on first secret-room entry), matched
on the new prefix.

### `tests/harness/mc-ws5-presentation.cjs` — W-MUTEa, line ~272

Before:
```js
    G.muted === false && /id="muteBtn"[^>]*>🔊 Sound</.test(html),
```
After:
```js
    G.muted === false && /id="muteBtn"[^>]*>[\s\S]*?<svg[\s\S]*?<span class="lbl">Sound<\/span>/.test(html),
```
Same check (unmuted by default, markup label "Sound"), now also
requiring the inline SVG. W-MUTEc (`textContent` contains "Muted")
passes unchanged via the `audio.js` stub-DOM fallback (no
`querySelector` → label set on the button itself).

### `tests/harness/mc-phase4-ws4.cjs` — §5a anchor (line ~186) + B5 (line ~338)

Before:
```js
  check('A-index.html contains §5a anchor', html.includes('<button id="muteBtn" title="Mute sound" aria-pressed="false">🔊 Sound</button>'));
```
After:
```js
  check('A-index.html contains §5a anchor', html.includes('<button id="muteBtn" title="Mute sound" aria-pressed="false"><svg') && html.includes('<span class="lbl">Sound</span></button>'));
```

Before:
```js
  check('B5 FOUNTAIN_GLYPH is ⛲', G.FOUNTAIN_GLYPH === '⛲');
```
After:
```js
  check('B5 FOUNTAIN_SPRITE is prop-fountain', G.FOUNTAIN_SPRITE === 'prop-fountain');
```

### `tests/harness/mc-phase4-ws3.cjs` — relic/lore emoji

| Location | Before | After |
|---|---|---|
| §2b anchor (old `applyRelic` text) | `... "😈 Cursed relic! " ...` | `... "Cursed relic! " ...` |
| §2b replacement (new `applyRelic`) | `... "😈 Cursed relic! " ...` | `... "Cursed relic! " ...` |
| §2d replacement (`identifyRelics`) | `🔍 The strange relic reveals itself: ...` / `🔍 A strange relic crumbles ...` | same strings without `🔍 ` |
| §F line ~602 | `G.messages.find((m) => m.indexOf('📜 ') === 0)` | `G.messages.find((m) => m.indexOf('Lore — ') === 0)` |
| §F line ~604 | `G.LORE.indexOf(loreLine.slice(3))` | `G.LORE.indexOf(loreLine.slice(7))` (`"Lore — "` is 7 chars; `"📜 "` was 3) |
| §F line ~610 | `!G.messages.some((m) => m.indexOf('📜 ') === 0)` | `!G.messages.some((m) => m.indexOf('Lore — ') === 0)` |

Note: this harness was already failing at base (6 pass / 9 fail — all 9
are stale in-memory patch anchors, because Phase 4 integration already
landed those patches in source; behavioural sections are skipped).
These emoji edits do not change its pass/fail profile; the §F lore
checks are among the skipped sections at base and remain so.

### `tests/harness/mc-phase3-ws1.cjs` — turn-engine anchor/replacement (lines ~108–109)

Before (anchor): `logMsg("👑 The Bone King awaits on this floor. Slay him to escape the crypt!");`
After (anchor): `logMsg("The Bone King awaits on this floor. Slay him to escape the crypt!");`

Before (replacement): `logMsg("👑 The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!");`
After (replacement): `logMsg("The Crypt Sovereign awaits on this floor. Slay them to escape the crypt!");`

This patch entry was already failing at base (anchor occurrences = 0 —
the source already carries the Sovereign line from Phase 3
integration); the emoji removal only changes the echoed anchor text in
the failure message, not the outcome. Count unchanged (73 pass / 29 fail).

### Other harnesses checked (grep `tests/` for every removed emoji)

- `mc-phase4-ws1.cjs:91–92` — anchor/replacement for the `💥` wisp
  explosion line in `src/combat/enemies.js:165`. That log line is
  **outside WS-4 file scope** (see §6 gaps); the anchor still matches
  the untouched source, so it is left as-is.
- `mc-phase4-ws4.cjs:115,121,159` — `B7_RENDER` / `A7` patch blocks
  that apply the `⛲` fountain / `🧑‍🌾` merchant `fillText` draws to the
  in-memory renderer copy. Renderer-owned (WS-5); left as-is.
- `★` occurrences (`mc-phase3-integration.cjs:261`,
  `mc-phase3-ws2.cjs:471`, `mc-phase4-ws5.cjs:487,491`) — the retained
  text-star selection marker; untouched.

## 4. New harness — `tests/harness/mc-phase5-ws4.cjs`

65 checks, all passing at this commit:

- **A** — every one of the 17 sprite ids exists, draws under a recording
  stub ctx without throwing, issues ≥1 call, uses no `fillText`, is
  deterministic across two runs (identical call records), and also draws
  at 10px; the `registerSprite` path registers all 17 ids; the table is
  exposed with and without a registry; the file contains no
  `.fillText(` / `Math.random(` calls.
- **B** — `index.html` has zero emoji codepoints; mute button has SVG +
  `<span class="lbl">Sound</span>` with id/title/aria-pressed kept;
  drink button has SVG + "Drink"; exactly 3 stat-label SVGs; title and
  merchant headings emoji-free; none of the 22 removed emoji present.
- **C** — `interface.js` / `audio.js` have no pictograph emoji and none
  of the removed set; `★` selection marker still present;
  `audio.js` updates only `.lbl`.
- **D** — every new log string above is present verbatim; every old
  emoji-prefixed string is absent from its file.
- **E** — `TRAP_SPRITE` maps all three kinds; `TRAP_GLYPH` data
  unchanged; `FOUNTAIN_SPRITE === 'prop-fountain'` and
  `FOUNTAIN_GLYPH` is gone from `pacing.js`.

Usage: `node tests/harness/mc-phase5-ws4.cjs` — exits 0 only when every
check passes.

## 5. Glyph-data-retained decision (recorded)

The `glyph` DATA fields stay untouched as data — the renderer will stop
using them; WS-5 replaces the draws. This is a deliberate, recorded
decision, not an oversight:

- `src/combat/enemies.js` — `glyph` on every `ENEMY_TYPES` entry
  (💀🦇🟢👑🏹🐗🟣🔹🌿🦡💥🛡️🐀👻👹🥷🧙🦠🦴😈).
- `src/combat/bosses.js` — `glyph` on the four boss entries
  (🌊🔥🍄☠️).
- `src/dungeon/features.js` — `TRAP_GLYPH` (`▲`/`☠`/`➶`), retained
  with an explicit "deprecated, never rendered after WS-5" comment;
  `TRAP_SPRITE` is the new source of truth for the renderer.

Rationale: the fields are data, not rendering; deleting them would
change the enemy/boss table shape and break any consumer that reads
them, for zero presentation gain. WS-5's renderer must not read them.
If the coordinator later decides to purge the fields, that is a
separate data-cleanup change, not part of this migration.

Also retained deliberately (not emoji): the `★` (U+2605) text-star
class/boon selection marker (`interface.js:160`, `unlocks.js:267`,
`renderer.js:248`) — a plain text glyph, asserted by live harnesses,
not an emoji presentation. The inventory regex
`[\U0001F000-\U0001FAFF\u2600-\u27BF]` over-matches it; the WS-4
harness therefore checks pictograph ranges plus the removed-emoji set,
and asserts `★` is still present.

## 6. Remaining gaps / not mine to close

1. **`src/presentation/renderer.js` (WS-5)** — the remaining emoji in
   `src/` + `app/` after this workstream, for WS-5: `🪜` stairs
   (line 193), item glyphs `🪙🧪💣💨🗡️🩹` (202), `🧑‍🌾` merchant
   (218), `⛲` fountain (226) + its comment (220), `⛩️` shrine (235) +
   comment (228), `🛡️`/`🔥` hero/torch (275, 277), `★` elite marker
   (248, retained text star), and the `⚠️` log line (line 44:
   `"⚠️ The game board can't be drawn ..."` — a log string in WS-5's
   file; WS-5 should drop the prefix the same way).
2. **`src/combat/enemies.js:165`** — log string outside WS-4 scope:
   `enemyDamagePlayer(e, 4, "💥 The " + e.name + " explodes for 4!", "blast")`.
   Needs a coordinator decision (or a follow-up workstream) to drop the
   `💥 ` prefix; `mc-phase4-ws1.cjs:91–92` anchors on it and must be
   updated in the same change.
3. **`src/progression/unlocks.js:182`** — log string outside WS-4
   scope: `logMsg("🔓 Starting boon unlocked: " + b.name + " — " + b.desc)`.
   Same treatment as (2). (`unlocks.js:267` is the retained `★` marker.)
4. **Pre-existing harness failures at base `37e169b`** (verified before
   any edit; unchanged after — see §7): `mc-ws5-presentation`
   (W-FOCUSe), `mc-phase4-ws3` (9 stale patch anchors),
   `mc-phase4-ws4` (10 stale patch anchors), `mc-phase3-ws1` (29 stale
   patch anchors). All pre-date this workstream: the Phase 3/4
   integration already landed those patches in source, so the
   workstream harnesses' in-memory anchors no longer match. Not
   repaired here (out of scope; would touch other workstreams' specs).
5. **Load order** — `sprites-items.js` is not yet in
   `src/load-order.json` (WS-5 owns it) and therefore not yet part of
   the booted game; the renderer still draws the old emoji until WS-5
   lands. The new harness tests the sprite file standalone.
6. **Historical docs** (`docs/release/PHASE3-PATCHES-*.md`,
   `PHASE4-PATCHES-*.md`, `HARDEN-LOOP2.md`, `STATUS.md`,
   `VERIFICATION.md`, `docs/README-PUBLIC.md`, `store-assets/…`) still
   quote the old emoji strings as evidence of past phases. They are
   records, not live code; not edited.

## 7. Verification results

Baselines were captured at `37e169b` before any edit; "after" is this
workstream's HEAD. Fail lists are identical before/after except
`mc-phase3-ws1`, where one failure message's echoed anchor text changed
(`👑` → `T`, the first character of the migrated anchor) — same check,
same outcome.

| Harness | Base (37e169b) | After | Δ |
|---|---|---|---|
| `mc-phase5-ws4.cjs` (new) | — | **65 PASS, 0 FAIL** | new |
| `mc-phase4-integration.cjs` | 90 PASS, 0 FAIL | 90 PASS, 0 FAIL | none |
| `mc-ws5-presentation.cjs` | 32 PASS, 1 FAIL (W-FOCUSe, pre-existing) | 32 PASS, 1 FAIL | none |
| `mc-phase4-ws4.cjs` | 80 PASS, 10 FAIL (pre-existing stale anchors) | 80 PASS, 10 FAIL | none |
| `mc-phase4-ws3.cjs` | 6 PASS, 9 FAIL (pre-existing stale anchors) | 6 PASS, 9 FAIL | none |
| `mc-phase3-ws1.cjs` | 73 PASS, 29 FAIL (pre-existing stale anchors) | 73 PASS, 29 FAIL | none (echo text only) |

Syntax: `node --check` clean on all nine edited/created source files
and all five edited harnesses. The full game boots in the vm harness
(`mc-phase4-integration` 90/90 covers the edited modules), so no
edited file breaks load. No logic, numbers, or behaviour changed: the
only functional-adjacent edit is `audio.js`, whose stub-DOM fallback
preserves the old `textContent` behaviour where no `.lbl` exists.

## 8. Commit

Branch `mc-phase5-ws4`, base `37e169b`, one local commit (no push).
See the workstream report for the HEAD SHA and file list.
