# The Mossy Crypt

*A torch-lit roguelike dungeon crawler for Windows.*

You are a knight with a torch and a rusty sword. Descend through five
floors of mossy stone crypts, slay skeletons, bats and slimes, gather gold
and better blades — and on **Floor 5**, defeat the **Bone King** to win.
Death is permanent. There are no continues.

> **Status: demo / pre-release.** This build has been verified on Linux in
> Electron, but the Windows `.exe` itself has **not yet been run on a real
> Windows machine**. See "Current status" below before treating this as a
> finished release.

## How to play

- **Start:** press **Enter** (or click *Enter the Crypt*) on the title screen.
- **Move / Attack:** **Arrow keys** or **WASD**. There is no separate attack
  button — walk (bump) into an enemy to hit it.
- **Drink a potion:** **Q**, or click the 🧪 *Drink* button in the HUD.
- **Descend:** walk onto the **stairs** to go down a floor.
- **Touch:** on touch devices an on-screen direction pad appears.
- **New run:** after death or victory, click *New Run*. Every launch starts
  a fresh run — there is **no save system** by design.

### The run

| | |
|---|---|
| Floors | 5, randomly generated each run (26×17 grid) |
| You | Knight, 32 HP, Rusty Sword (ATK 4), 1 potion at the start |
| Enemies | Slime, Bat, Skeleton — and the **Bone King** (50 HP) on Floor 5 |
| Loot | Gold piles, potions, and one weapon upgrade per floor (Rusty Sword → Iron Sword → Knight's Blade → Rune Sword → Kingsbane, ATK 4 → 14) |
| Win | Defeat the Bone King on Floor 5 |
| Lose | Your HP reaches 0 — the run ends permanently |

## Controls

| Action | Key / input |
|---|---|
| Move / bump-attack | Arrow keys or WASD |
| Start game / confirm | Enter or Space (on the title screen), or click the button |
| Drink potion | Q, or click 🧪 Drink |
| Descend stairs | Walk onto the stairs |
| Touch movement | On-screen arrow pad (appears on touch devices) |

There is **no gamepad support** in this build, and keys cannot be
remapped. Mouse is only used for the on-screen buttons.

## System requirements

Only measured figures are listed here. Anything not measured is marked
**unknown** rather than guessed.

| | |
|---|---|
| OS | Windows, 64-bit. The exact minimum Windows version has **not been tested** — the Windows build has never been executed. Electron 45 (the framework this game is built on) targets modern Windows 10/11; older Windows versions are **not verified**. |
| Download / disk space | The Windows package is **358 MB** (75 files). The executable alone is **250,417,152 bytes (~239 MB)**. |
| Display | The game window is **1280×800**. It has not been tested at other sizes or on high-DPI / multi-monitor setups. |
| CPU | **Unknown** — no measurement has been made. |
| RAM | **Unknown** — no measurement has been made. |
| Graphics | **Unknown** — no measurement has been made. No dedicated GPU is expected to be required (the game is 2D canvas rendering), but that has **not been verified**. |
| Network | **None required.** The game loads only a local file and makes no network requests. |
| Other | No account, no sign-in, no installer (current distribution is a folder — see `INSTALLER.md`). Sound is synthesized in-game (WebAudio); no audio files are downloaded. |

## Installation

Current distribution is a folder, not an installer:

1. Copy the `DungeonCrawler-win32-x64` folder to a Windows machine.
2. Double-click `DungeonCrawler.exe`.
3. No admin rights and no network are needed. To uninstall, delete the folder.

A proper installer and a stamped version are planned — see
`INSTALLER.md` and `VERSION_METADATA.md` in this `docs/` folder.
**Do not treat the current folder as a finished public release.**

## Current status (honest)

What has been verified, and what has not:

- ✅ **Verified (Linux, Electron 45.5.0):** the identical app code was run
  twice under Xvfb and driven over CDP — title screen renders, Enter
  starts a run (32/32 HP), arrow keys move the hero, a bump-attack kills a
  Slime (kills 0→1, gold 0→4), clean quit with 0 stray processes, 0 page
  exceptions. Evidence: `verify/verify-live.log`, screenshots in `verify/`,
  `VERIFICATION.md`.
- ❌ **Not verified:** the Windows `.exe` has **never been executed**
  anywhere. First launch on real Windows is still untested.
- ❌ **Not done:** no version metadata stamped on the exe (it still
  carries Electron's stock version info), no game icon, no installer,
  no code signing, no store listing.
- ❌ **Not done:** no human playtest, no sound check by ear, no gamepad,
  no accessibility audit.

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
  not grant any rights over the game.
- **Game assets — verified self-contained:** the game is a single file,
  `app/index.html` (30,948 bytes). Verified by inspection (2026-11-29):
  - **No external files:** zero `http` references in the game file; no
    images, audio files, fonts or data files are loaded. The favicon is an
    empty `data:` URI.
  - **Fonts:** system fonts only — Georgia / "Times New Roman" / serif.
    No web fonts are downloaded.
  - **Art:** all visuals are drawn in code on a canvas (tiles, torch
    lighting, floating damage numbers). Enemy and item glyphs are
    Unicode/emoji characters (⚔️ 💀 🦇 🟢 👑 🪙 🧪 🗡️), rendered by the
    player's system emoji font — their exact appearance varies by system.
  - **Audio:** all sound effects are synthesized live with the WebAudio API
    (oscillator tones) — there are no audio files. Sound quality has
    **not** been checked by ear.
  - **No third-party game assets were found.** If any asset is added later
    (icon, music, art), its source and licence must be recorded here before
    release.
- **Unknown / not verified:** whether the emoji glyphs render acceptably on
  all Windows systems (depends on the system emoji font); whether the
  synthesized sounds are pleasant (never heard by a human). Both are listed
  as gaps in `STORE_GAPS.md`.

## Support

There is no support channel, privacy policy or store page yet — those are
open gaps (see `STORE_GAPS.md`). Until they exist, this game is a demo
build, not a supported product.
