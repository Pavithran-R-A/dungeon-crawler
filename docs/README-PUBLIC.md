# The Mossy Crypt

*A torch-lit roguelike dungeon crawler for Windows.*

You are a delver with a torch and a rusty sword. Descend through
**25 floors across 5 biomes** of mossy stone crypts, slay skeletons,
bats and slimes, gather gold, relics and better blades — and on
**Floor 25**, defeat the **Crypt Sovereign** to win. Death is
permanent: a dead run cannot be continued, though a live run can be
suspended from the pause menu and resumed with Continue.

> **Status: pre-release.** This build has been verified on Linux in
> Electron, but the Windows `.exe` itself has **not yet been run on a real
> Windows machine**. See "Current status" below before treating this as a
> finished release.

> **Correction note (2026-12-06, W-STORE):** earlier versions of this
> file described the old 5-floor prototype (one knight, Bone King on
> Floor 5 as the final boss). The game is now 25 floors, 4 classes,
> 5 biomes and 5 bosses — see "The run" below. The 5-floor wording
> elsewhere in older docs and in `store-assets/` screenshots is
> obsolete and must not be used for store listings.

## How to play

- **Start:** press **Enter** (or click *Enter the Crypt*) on the title screen.
- **Move / Attack:** **Arrow keys** or **WASD**. There is no separate attack
  button — walk (bump) into an enemy to hit it.
- **Drink a potion:** **Q**, or click the 🧪 *Drink* button in the HUD.
- **Descend:** walk onto the **stairs** to go down a floor. On boss
  floors (5, 10, 15, 20, 25) there are no stairs — kill the boss to descend.
- **Touch:** on touch devices an on-screen direction pad appears.
- **Difficulty:** press **D** on the title screen to cycle Delver /
  Wanderer / Nightmare.
- **New run:** after death or victory, click *New Run*. You can also
  pause and Suspend & Quit to save a live run, then resume it with
  *Continue* on the title screen — but death is permanent: a dead run
  cannot be continued.

### The run

| | |
|---|---|
| Floors | 25, randomly generated each run (26×17 grid), across 5 biomes: Mossy Crypt (1–5), Flooded Halls (6–10), Ember Deep (11–15), Fungal Grotto (16–20), Bone Cathedral (21–25) |
| You | 4 classes — Knight, Rogue, Acolyte, Ranger — each with its own starting kit; 3 difficulties — Delver, Wanderer, Nightmare |
| Enemies | Skeletons, bats, slimes and 16 further enemy types across the biomes, plus traps (spikes, darts, poison) |
| Bosses | One per biome gate: Bone King (Floor 5), Drowned Duchess (Floor 10), Ember Matriarch (Floor 15), Spore Mother (Floor 20), Crypt Sovereign (Floor 25) |
| Loot | Gold piles, potions, weapon upgrades, relics, and a merchant who appears on some floors |
| Extras | Daily seeded runs (same dungeon for everyone each day), achievements, run history and statistics, suspend/resume |
| Win | Defeat the Crypt Sovereign on Floor 25 |
| Lose | Your HP reaches 0 — the run ends permanently |

## Controls

| Action | Key / input |
|---|---|
| Move / bump-attack | Arrow keys or WASD |
| Start game / confirm | Enter or Space (on the title screen), or click the button |
| Drink potion | Q, or click 🧪 Drink |
| Descend stairs | Walk onto the stairs (boss floors: kill the boss instead) |
| Change difficulty | D on the title screen |
| Touch movement | On-screen arrow pad (appears on touch devices) |
| Gamepad | D-pad / left stick to move, A to start, X to drink — implemented, but **not yet tested on real gamepad hardware** (see below) |

Keys cannot be remapped in this build. Mouse is only used for the
on-screen buttons.

## System requirements

Only measured figures are listed here. Anything not measured is marked
**unknown** rather than guessed.

| | |
|---|---|
| OS | Windows, 64-bit. The exact minimum Windows version has **not been tested** — the Windows build has never been executed. Electron 45 (the framework this game is built on) targets modern Windows 10/11; older Windows versions are **not verified**. |
| Download / disk space | The Windows package is **~358 MB** (75 files, measured on the previous `DungeonCrawler-win32-x64` build; the renamed `TheMossyCrypt-win32-x64` build is the same content and will be re-measured at the next pack). The executable alone is **250,417,152 bytes (~239 MB)** for Electron 45.5.0. |
| Display | The game window is **1280×800**. It has not been tested at other sizes or on high-DPI / multi-monitor setups. |
| CPU | **Unknown** — no measurement has been made. |
| RAM | **Unknown** — no measurement has been made. |
| Graphics | **Unknown** — no measurement has been made. No dedicated GPU is expected to be required (the game is 2D canvas rendering), but that has **not been verified**. |
| Network | **None required.** The game loads only a local file and makes no network requests. |
| Other | No account, no sign-in, no installer yet (current distribution is a folder — see `INSTALLER.md`; an Inno Setup installer script exists in `installer/` but has not been compiled or tested). Sound is synthesized in-game (WebAudio); no audio files are downloaded. |

## Installation

Current distribution is a folder, not an installer:

1. Copy the `TheMossyCrypt-win32-x64` folder to a Windows machine.
2. Double-click `TheMossyCrypt.exe`.
3. No admin rights and no network are needed. To uninstall, delete the folder. (Local saves live in the user's Electron user-data folder, not in the game folder, so deleting the folder does not delete saves.)

A proper installer (Inno Setup script in `installer/`) and a stamped
version are planned — see `INSTALLER.md` and `VERSION_METADATA.md` in
this `docs/` folder. **Do not treat the current folder as a finished
public release.**

## Current status (honest)

What has been verified, and what has not:

- ✅ **Verified (Linux, Electron 45.5.0):** the app code runs and plays
  under Xvfb and CDP-driven sessions — title screen renders, Enter
  starts a run, arrow keys move the hero, bump-attacks kill, suspend/
  resume works, clean quit with 0 stray processes, 0 page exceptions.
  Evidence: `verify/`, `VERIFICATION.md`, and the Wave 1 mc9 harness
  results (see `~/workspace/dungeon-crawler-release-mission/
  MC9_WAVE1_INTEGRATED_EVIDENCE.md`).
- ✅ **Linux distribution builds:** `npm run pack:linux` stages a
  runnable Linux build from the verified official Electron 45.5.0 zip
  (SHA-256 checked). It proves the staging pipeline works — it is
  **not** evidence about Windows.
- ❌ **Not verified:** the Windows `.exe` has **never been executed**
  anywhere. First launch on real Windows is still untested.
- ❌ **Not done:** no version metadata stamped on the exe (it still
  carries Electron's stock version info), no installer compiled or
  tested, no code signing, no store listing.
- ❌ **Not done:** no human playtest, no sound check by ear, no gamepad
  hardware test, no accessibility audit.

Full list: `STORE_GAPS.md`.

## License & attribution

- **This game: all rights reserved.** `package.json` declares
  `"license": "UNLICENSED"` and `"private": true`, author
  `Pavithran-R-A`. No licence is granted to copy, redistribute, modify or
  sell this game. Do not redistribute the download.
- **Third-party software included in the package:** the app is built on
  **Electron 45.5.0** (which includes Chromium). Their licences ship inside
  the package itself: `LICENSE` (Electron) and `LICENSES.chromium.html`
  (Chromium components). Those files govern the framework only — they do
  not grant any rights over the game. See `NOTICES.md` at the repo root.
- **Game assets — verified self-contained:** the game is a single file,
  `app/index.html` (30,948 bytes), plus the `src/` modules it loads.
  Verified by inspection (2026-11-29, and re-confirmed for the current
  tree in the Wave 2 packaging audit):
  - **No external files:** zero `http` references in the game file; no
    images, audio files, fonts or data files are loaded. The favicon is an
    empty `data:` URI.
  - **Fonts:** system fonts only — Georgia / "Times New Roman" / serif.
    No web fonts are downloaded.
  - **Art:** all visuals are drawn in code on a canvas (tiles, torch
    lighting, floating damage numbers). Enemy and item glyphs are
    Unicode/emoji characters (⚔️ 💀 🦇 🟢 👑 🪙 🧪 🗡️), rendered by the
    player's system emoji font — their exact appearance varies by system.
    The window/taskbar icon (`icon.png` / `icon.ico`) is original art.
  - **Audio:** all sound effects are synthesized live with the WebAudio API
    (oscillator tones) — there are no audio files. Sound quality has
    **not** been checked by ear. There is no music.
  - **No third-party game assets were found.** If any asset is added later
    (music, art), its source and licence must be recorded in `NOTICES.md`
    before release.
- **Unknown / not verified:** whether the emoji glyphs render acceptably on
  all Windows systems (depends on the system emoji font); whether the
  synthesized sounds are pleasant (never heard by a human). Both are listed
  as gaps in `STORE_GAPS.md`.

## Support

There is no support channel, privacy policy or store page yet — those are
open gaps (see `STORE_GAPS.md`). A privacy-policy draft exists in
`store-assets/privacy-policy.md` but is not published and still needs the
owner's legal entity and contact details. Until these exist, this game is
a pre-release build, not a supported product.
