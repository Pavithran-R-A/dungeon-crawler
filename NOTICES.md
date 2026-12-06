# Third-party notices — The Mossy Crypt

The game itself (code, design, and the icon artwork in `icon.png` /
`icon.ico`) is original work by Pavithran-R-A, all rights reserved
(`package.json` declares `"license": "UNLICENSED"`). The following
third-party components ship inside the packaged application; their
licences govern those components only and grant no rights over the game.

## Electron 45.5.0 (MIT)

The application runs on Electron 45.5.0, which includes Chromium.
Electron's licence (`LICENSE`) and the Chromium component licences
(`LICENSES.chromium.html`) ship inside the package itself, at the root
of the staged distribution folder (`dist/TheMossyCrypt-win32-x64/` and
`dist/TheMossyCrypt-linux-x64/`), exactly as the official Electron
release provides them. A copy of this file is staged into
`resources/app/NOTICES.md` so the notices travel with the app.

- Electron: https://github.com/electron/electron — MIT License,
  Copyright (c) Electron contributors (see `LICENSE` in the package).
- Chromium: https://www.chromium.org — BSD-style licences, see
  `LICENSES.chromium.html` in the package.

## System fonts

The game uses only fonts already installed on the player's system
(Georgia / "Times New Roman" / serif). No web fonts are downloaded and
no font files ship in the package.

## Emoji / Unicode glyphs

Enemy and item glyphs are Unicode/emoji characters rendered by the
player's system emoji font. Their exact appearance varies by system;
no emoji font files ship in the package.

## Audio

All sound effects are synthesized live with the WebAudio API
(oscillator tones). No audio files, samples, or music ship in the
package. There is no music in the game.

## What is NOT in the package

No third-party game art, music, analytics, advertising, or tracking
code. The game makes no network requests, has no accounts, and stores
saves, settings, achievements, and run statistics locally on the
device only.

*Written 2026-12-06 (W-STORE). If any third-party asset is added later
(icon, music, art), its source and licence must be recorded here
before release.*
