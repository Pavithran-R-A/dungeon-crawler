# STATUS — The Mossy Crypt (Dungeon Crawler Demo) Windows build

Date: 2026-11-27 ~14:28 UTC (19:58 IST). Electron 45.5.0. Version 1.0.0.

## What was built

Standalone Windows desktop app of "The Mossy Crypt", packaged exactly like
the Cat Cafe Diner Demo and Penguin Peaks Windows builds (manual staging
from the official Electron zip — `electron-packager` win32 fails on Linux
without Wine).

- Project: `/home/hatch/workspace/demo-windows-20261127/dungeon-crawler/`
- Windows package: `dist/DungeonCrawler-win32-x64/` — 358 MB, 75 files
- Executable: `dist/DungeonCrawler-win32-x64/DungeonCrawler.exe`
  - **250,417,152 bytes (238.8 MB)**
  - `file`: **PE32+ executable (GUI) x86-64, for MS Windows**, 15 sections
  - `resources/app/` contains `package.json`, `main.js`, `app/index.html`
    (index.html md5 `2a93d3688eb0df37492588c4cfe48db5` — byte-identical to
    the verified source at `~/workspace/ts-spaces/dungeon-crawler-demo/index.html`)
  - `resources/default_app.asar` removed (verified: `resources/` holds only `app`)
- Electron source: cached official zips in `~/.cache/electron/`, both
  sha256-verified against the release `SHASUMS256.txt`:
  - win32-x64: `20155c8b…f2c69bd` (158,528,093 bytes)
  - linux-x64: `36b44cd0…3a6142` (123,890,853 bytes) — used for live verification only
- `main.js`: 1280×800 window, title "The Mossy Crypt", menu removed,
  no devtools in production, `contextIsolation` + `sandbox`, no Node in the
  renderer, no external network (loads only the local game file), quits when
  the window closes.
- Rebuildable: `npm run pack` (`scripts/stage-win32.js`) re-stages the
  package from the cached zip with hash verification.

## What was verified live

The same app code was run in the Linux Electron 45.5.0 build under Xvfb
and driven over CDP. **Two full clean runs, both ALL CHECKS PASSED**
(exit 0). Final run (19:58 IST):

- App launches cleanly; start screen renders ("⚔️ The Mossy Crypt",
  `gameState === "start"`) — confirmed visually in screenshot.
- Enter starts the run (HP 32/32, start screen hidden).
- Hero moves with arrow keys: (3,12) → (4,12).
- Bump-attack kill: BFS walk to nearest enemy with real arrow keys,
  3 bumps slew a Slime — kills 0 → 1, gold 0 → 4, HUD `killNum` = 1,
  hero survives at 21 HP, still playing. Combat log confirms
  ("You slew the Slime! (+4 gold)").
- App quits cleanly via window close; **0 stray Electron processes** after.
- No page exceptions during either run.

Evidence: `verify/verify-live.log`, `verify/screenshot-start.png`,
`verify/screenshot-after-kill.png`, `verify/drive-verify.cjs`, and
`VERIFICATION.md` (includes a first-run stale-session incident that was
caught by the driver's page-URL guard and re-run clean).

## Known gaps — what remains

1. **The win32 `.exe` is assembled but NOT executed.** It cannot run on
   Linux; it needs a real Windows machine to launch and smoke-test.
2. **No version metadata stamped.** `DungeonCrawler.exe` has no FileVersion
   / ProductVersion / icon resources. Stamping needs Wine installed — the
   user's call, not done here.
3. **No Steam packaging yet.** Steam depot/upload steps need a Steam
   partner account (not set up).
4. **No GitHub push, no pCloud backup, no submission** — deliberately not
   done, per the task.
5. Cosmetic only: Xvfb runs log harmless Chromium raster warnings
   (`Creation of StagingBuffer's SharedImage failed`) — rendering and
   screenshots are unaffected.
6. No save system by design — a fresh run starts on every launch.
