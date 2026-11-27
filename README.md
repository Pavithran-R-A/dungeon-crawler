# The Mossy Crypt — Windows Desktop App

A standalone Windows build of **The Mossy Crypt**, a torch-lit roguelike
dungeon crawler (five floors down, defeat the Bone King on Floor 5 to win).
Single self-contained HTML game, packaged with Electron 45.5.0 — same
pattern as the Cat Cafe Diner Demo and Penguin Peaks Windows builds.

## Run on Windows

1. Copy `dist/DungeonCrawler-win32-x64/` to a Windows machine.
2. Double-click `DungeonCrawler.exe`. No installer, no admin rights, no
   network needed. A fresh run starts on every launch (no save system).

Controls: Arrow keys or WASD to move / bump-attack, Q to drink a potion,
walk onto the stairs to descend. Touch pad on phones (not applicable here).

## Project layout

| Path | What it is |
|---|---|
| `package.json` | `dungeon-crawler-demo` 1.0.0, main `main.js` |
| `main.js` | Electron main: 1280×800 window, title "The Mossy Crypt", no menu, no devtools, sandboxed renderer, quits on window close |
| `app/index.html` | The game, byte-identical to the verified source (md5 `2a93d3688eb0df37492588c4cfe48db5`) |
| `scripts/stage-win32.js` | Rebuilds the win32 package from the official Electron zip (`npm run pack`) |
| `dist/DungeonCrawler-win32-x64/` | The Windows package (assembled, not executed — see STATUS.md) |
| `verify/` | Live-verification driver, log and screenshots |

## Rebuild the Windows package (Linux)

```sh
npm run pack   # node scripts/stage-win32.js
```

This unzips the cached official `electron-v45.5.0-win32-x64.zip`
(sha256-verified against the release SHASUMS256.txt), renames
`electron.exe` → `DungeonCrawler.exe`, drops `resources/default_app.asar`,
and stages this project's files into `resources/app/`.
`electron-packager` win32 does NOT work on Linux without Wine — that is
why the staging is manual. No version metadata is stamped on the exe
(stamping needs Wine; owner's call).

## Live verification (Linux)

```sh
xvfb-run -a /tmp/dc-electron-linux/electron --remote-debugging-port=9333 \
  --no-sandbox --user-data-dir=/tmp/dc-verify-profile .
node verify/drive-verify.cjs /tmp/dc-electron-linux/electron . 9333 verify/
```

Drives the real app over CDP: start screen → Enter → arrow-key movement →
BFS walk to the nearest enemy → bump-attack kill → screenshots → clean quit.
See `VERIFICATION.md` for the evidence.

## Status

See `STATUS.md`. Short version: Windows package assembled and live-verified
on Linux; the `.exe` itself has **not** been executed (needs a real Windows
machine); no FileVersion stamped; Steam depot/upload steps need a Steam
partner account.
