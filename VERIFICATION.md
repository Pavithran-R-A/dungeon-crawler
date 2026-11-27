# VERIFICATION — The Mossy Crypt Windows build (live, Linux Electron)

Date: 2026-11-27 ~14:28 UTC (19:58 IST). Method: run the shipped app code
(`package.json` + `main.js` + `app/index.html`) in the official Electron
45.5.0 Linux build under Xvfb, drive it over CDP with
`verify/drive-verify.cjs`. The win32 `.exe` itself was NOT run (cannot run
on Linux) — only the identical app code, in the matching Electron version.

## Setup

- Electron Linux zip: cached `electron-v45.5.0-linux-x64.zip`, sha256
  `36b44cd0c3d355ee74557bea2353e4539f96e1a09733a52a052bd093134a6142`
  (matches official SHASUMS256.txt), extracted to `/tmp/dc-electron-linux/`.
- Launch: `xvfb-run -a /tmp/dc-electron-linux/electron
  --remote-debugging-port=9333 --no-sandbox
  --user-data-dir=/tmp/dc-verify-profile
  ~/workspace/demo-windows-20261127/dungeon-crawler`
- Driver: `node verify/drive-verify.cjs <electron> <app-dir> 9333 verify/`
- The driver asserts the CDP page URL is exactly
  `file://<app-dir>/app/index.html` before touching anything, so a stale
  DevTools session can never be mistaken for this app.

## What the driver does

1. Reads start-screen state (`#startScreen` visible, h1 text, `gameState`).
2. Sends a real Enter key (CDP `Input.dispatchKeyEvent`) to start the run.
3. Sends real arrow keys and confirms the hero's `(x, y)` changes.
4. BFS-paths across the live `grid` (re-planned every step, stairs avoided)
   to the nearest enemy and walks there with real arrow keys; when adjacent,
   bumps into it until `kills` increments. Only the *choice* of key uses
   state inspection — every move/attack is a genuine key event through the
   game's own `keydown` → `tryMove` → `playerAttack` path.
5. Captures `screenshot-start.png` and `screenshot-after-kill.png`.
6. Closes the browser (`Browser.close`) — the launcher then confirms no
   Electron processes remain.

## Results — final run (exit 0, ALL CHECKS PASSED)

From `verify/verify-live.log` (19:58 IST, fresh random dungeon):

```
page target: file:///home/hatch/workspace/demo-windows-20261127/dungeon-crawler/app/index.html
start screen state: {"title":"Dungeon Crawler Demo","h1":"⚔️ The Mossy Crypt","startVisible":true,"canvas":true,"state":"start"}
PASS | app launches, start screen visible | ⚔️ The Mossy Crypt
saved screenshot-start.png
after Enter: {"state":"playing","startHidden":true,"p":{"x":3,"y":12,"hp":32,"maxhp":32,"weaponIdx":0,"potions":1,"flash":0},"hp":"32/32"}
PASS | Enter starts the run | hp=32/32
PASS | hero moves with arrow keys | right {"x":3,"y":12} -> {"x":4,"y":12}
final: {"state":"playing","kills":1,"gold":4,"hp":21,"hudKills":"1","log":"You slew the Slime! (+4 gold)Slime hits you for 3.You hit the Slime for 4. (2/11 HP left)Slime hits you for 3."} | steps: 9 | bumps: 3
PASS | bump-attack kill works | kills 0 -> 1, gold 0 -> 4, hud=1
PASS | hero survives the fight | hp=21
saved screenshot-after-kill.png
combat log tail: You slew the Slime! (+4 gold)Slime hits you for 3.You hit the Slime for 4. (2/11 HP left)Slime hits you for 3.
ALL CHECKS PASSED
```

- Start screenshot: title card, HUD (HP 32/32, Floor 1, Gold 0, Kills 0,
  Rusty Sword ATK 4, Potions 1), "Enter the Crypt" button, torch-lit
  dungeon backdrop — renders correctly.
- After-kill screenshot: HUD HP 21/32, Gold 4, Kills 1; hero with torch
  next to a Slime (11 HP), floating damage numbers, gold coins, stairs,
  a Skeleton below, combat log at the bottom — renders correctly.
- Clean quit: `ps` after the run shows **0** Electron processes.
- No page exceptions in either run.
- A second, independent run minutes earlier passed identically on a
  different random dungeon (hero (22,8)→(23,8); Slime kill, kills 0→1,
  gold 0→2, hp 21, 7 steps, 3 bumps).

## Incident during verification (caught, fixed, re-run clean)

The FIRST driver run attached to a stale DevTools session: port 9222 was
already held by an earlier dungeon-crawler verification process, so the
fresh Electron could not bind it and the driver drove the stale page
(`file:///home/hatch/workspace/ts-spaces/dungeon-crawler-demo/index.html`,
already mid-run with a kill banked). Its gameplay checks passed, but
against the wrong session — those results were DISCARDED, not reported.
Fix: the driver now fails fast unless the page URL is exactly this app's
file, and the run moved to free port 9333. Both clean runs above used the
guard and the correct page target. The stale processes were killed; a
sibling agent's Chrome on port 9223 (`/tmp/dc-record`) was left untouched.

## Non-issues noted

- Xvfb runs log repeated Chromium raster warnings
  (`cc/raster/one_copy_raster_buffer_provider.cc: Creation of
  StagingBuffer's SharedImage failed`) on stderr. Cosmetic: both
  screenshots render fully and gameplay is unaffected.
- The driver's first version hung after `Browser.close` (its reply never
  arrives once the socket drops) and exited before printing its summary;
  fixed with a 3 s timeout race. The close itself worked in all runs.

## What this does NOT prove

- The win32 `.exe` has not been executed anywhere. It is a correctly
  assembled PE32+ GUI x86-64 binary with the right staged app files, but
  first launch on real Windows is still untested.
- No FileVersion / icon stamping was verified (none exists).
- No Steam depot, installer, or Store packaging was attempted.
