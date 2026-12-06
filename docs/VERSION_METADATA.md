# VERSION_METADATA.md — Stamping version info onto TheMossyCrypt.exe

> **Addendum 2026-12-06 (W-STORE, Wave 2 §21):** the exe was renamed
> for product identity — `TheMossyCrypt.exe` (was `DungeonCrawler.exe`);
> the stamping targets below now read InternalName / OriginalFilename
> `TheMossyCrypt.exe`. The game icon **now exists** (`icon.ico`, repo
> root, 5 sizes 16–256 px) and is staged + wired into the window, so
> the `--set-icon` step is unblocked. Everything else is unchanged:
> stamping is still gated on Wine (owner's call) or a Windows machine,
> and on the owner decisions for CompanyName / LegalCopyright. The
> 2026-11-29 text below still describes the current unstamped state,
> with the old exe name read as the previous name.

Date written: 2026-11-29. Applies to: `dist/DungeonCrawler-win32-x64/DungeonCrawler.exe`
(package `dungeon-crawler-demo` 1.0.0, Electron 45.5.0).

## Current state — UNSTAMPED (game metadata absent)

Stated plainly: **no game-specific version metadata has ever been stamped
on this exe.** The exe is a renamed stock `electron.exe` (see
`scripts/stage-win32.js`, which renames the file and stages the app, and
does no resource editing).

Verified 2026-11-29 by parsing the PE resource directory (`.rsrc`,
type 16 `RT_VERSION`, lang 1033, 816 bytes) of the shipped exe:

| Field | Current value in the exe | What it should be after stamping |
|---|---|---|
| FileVersion | `45.5.0` (Electron's) | `1.0.0.0` |
| ProductVersion | `45.5.0` (Electron's) | `1.0.0.0` |
| CompanyName | `GitHub, Inc.` | Owner/publisher name — **not yet decided** |
| FileDescription | `Electron` | `The Mossy Crypt` |
| ProductName | `Electron` | `The Mossy Crypt` |
| InternalName | `electron.exe` | `DungeonCrawler.exe` |
| OriginalFilename | `electron.exe` | `DungeonCrawler.exe` |
| LegalCopyright | `Copyright (C) 2015 GitHub, Inc. All rights reserved.` | Owner's copyright line — **not yet decided** |
| Icon | Electron stock icon only | Game icon — **does not exist yet** (no `.ico` anywhere in the project) |

Correction to earlier wording: `STATUS.md` says "no FileVersion / ProductVersion /
icon resources". That is imprecise. A version resource **does** exist — it is
Electron's stock one, carried over verbatim by the rename. What is missing is
*game* metadata. Windows Explorer Properties → Details on the current exe
shows Electron's values, not the game's. The icon shown is Electron's logo.

Other verified facts about the exe (2026-11-29, this machine):

- Size: **250,417,152 bytes**; `file`: PE32+ executable (GUI) x86-64, 15 sections.
- Byte scan: the strings `The Mossy Crypt` and `DungeonCrawler` occur **0 times**
  anywhere in the exe (ASCII or UTF-16LE). The exe does not identify itself as
  this game in any embedded string.
- The exe has **never been executed** (cannot run on Linux). Stamping does not
  change that: a stamped exe still needs a first launch on real Windows.

## Blocker — read before doing anything

Stamping needs **Wine** (to run the Windows resource editor on Linux) **or** a
real Windows machine. **Wine is NOT installed** on this machine
(`which wine wine64` → not found, checked 2026-11-29) and installing it is
**the owner's call — do NOT install it without the owner's explicit word.**
Do not attempt to run Wine, do not substitute another emulator, and do not
try to stamp the exe with a Linux-only PE editor unless the owner approves
that specific tool. If the owner prefers, all steps below can instead be done
on a real Windows machine (Option B).

## Option A — Stamp on Linux with Wine + rcedit (recommended once Wine exists)

### A1. Prerequisites (owner-approved step)

```sh
# Owner decision required first. Then, on this Linux machine:
sudo apt update && sudo apt install wine64
wine --version        # record the version in the run log
```

### A2. Get rcedit

`rcedit` is the standard tool for editing Electron exe resources
(used by `electron-packager` / `electron-builder` under the hood).
Download the standalone `rcedit-x64.exe` release from
<https://github.com/electron/rcedit/releases> (verify the release
checksum published on that page before use) and place it somewhere stable,
e.g. `~/workspace/demo-windows-20261127/dungeon-crawler/tools/rcedit-x64.exe`.
Record the exact rcedit version used.

### A3. Prepare the icon first

Stamping the icon requires a real `icon.ico` — it does not exist yet.
It must be built before this step (see `STORE_GAPS.md` A-02): a multi-size
ICO (16, 24, 32, 48, 256 px). Do not stamp with a placeholder icon; a
placeholder shipped by accident is worse than Electron's stock icon because
it looks intentional. If no icon is ready, stamp the version strings now
and the icon later — rcedit can be re-run, but see §A5 on re-stamping.

### A4. Work on a copy, never the only original

```sh
cd ~/workspace/demo-windows-20261127/dungeon-crawler
cp -r dist/DungeonCrawler-win32-x64 /tmp/DungeonCrawler-stamp-test
# Stamp the COPY first. Only copy back over dist/ after verification passes.
```

### A5. Stamp commands

Decide the values with the owner first. Suggested values (CompanyName and
LegalCopyright are **placeholders until the owner supplies them**):

```sh
cd /tmp/DungeonCrawler-stamp-test
wine ~/workspace/demo-windows-20261127/dungeon-crawler/tools/rcedit-x64.exe \
  "DungeonCrawler.exe" \
  --set-version-string "CompanyName"     "Pavithran-R-A" \
  --set-version-string "FileDescription" "The Mossy Crypt" \
  --set-version-string "ProductName"     "The Mossy Crypt" \
  --set-version-string "LegalCopyright"  "Copyright (C) 2026 Pavithran-R-A. All rights reserved." \
  --set-version-string "OriginalFilename" "DungeonCrawler.exe" \
  --set-version-string "InternalName"    "DungeonCrawler.exe" \
  --set-file-version "1.0.0.0" \
  --set-product-version "1.0.0.0" \
  --set-icon "icon.ico"
```

Notes:

- `--set-file-version` / `--set-product-version` take four-part versions.
  Use `1.0.0.0` for package version `1.0.0`. Bump the 3rd/4th parts on
  patches; keep the scheme in step with `package.json` (see §A7).
- If `icon.ico` is not ready yet, omit `--set-icon` and re-run later with
  only that flag. rcedit edits in place; re-running it on an already-stamped
  exe is supported, but always re-verify afterwards (§A6) and re-record the
  hash (§A7).
- rcedit under Wine is slow on a 250 MB exe; allow several minutes and do
  not interrupt it mid-write. A half-written exe is corrupt — that is why
  you work on a copy.
- Alternative tool if rcedit fails under Wine: Resource Hacker
  (<http://www.angusj.com/resourcehacker/>) on a real Windows machine
  (Option B). Do not improvise a third tool without recording why.

### A6. Verification (must pass before the stamped exe replaces dist/)

1. **Re-parse the PE resource on Linux** (no Wine needed). Use the same
   method used to establish the current state: parse `.rsrc` type 16
   `RT_VERSION` and confirm every string field above now reads the game
   values, `FileVersion`/`ProductVersion` read `1.0.0.0`, and
   `OriginalFilename`/`InternalName` read `DungeonCrawler.exe`.
   (A small Python PE-resource parser is sufficient; `strings` alone is
   NOT sufficient — version strings are UTF-16LE.)
2. **Check the icon**: confirm RT_GROUP_ICON (type 14) no longer resolves
   to Electron's stock icon. Visual confirmation needs Windows Explorer or
   extracting the icon and viewing it — record which method was used.
3. **Hash and size**: record `sha256sum` and byte size of the stamped exe.
   The size will change slightly (resource section grows); the game code
   must not change — confirm `resources/app/` is byte-identical to before
   stamping (compare against the md5s in `STATUS.md`: `app/index.html`
   md5 `2a93d3688eb0df37492588c4cfe48db5`).
4. **Launch test on real Windows** (owner machine): double-click the
   stamped exe, confirm it launches, and confirm Explorer Properties →
   Details shows the game values. This is the only verification that
   counts as proof the stamp is visible to users. Until then the stamp is
   "applied, not user-verified".

### A7. Promote and record

Only after A6 passes:

```sh
# Replace dist/ with the verified stamped copy, then record:
sha256sum dist/DungeonCrawler-win32-x64/DungeonCrawler.exe
stat -c '%s bytes' dist/DungeonCrawler-win32-x64/DungeonCrawler.exe
```

Record in `STATUS.md` (or a dated stamp log): date, Wine version, rcedit
version, exact command used, new SHA-256, and the Windows launch-test
result. **Stamping is not a one-off**: every rebuild via `npm run pack`
produces a fresh unstamped exe (the stage script unzips stock Electron
again), so stamping must be re-run after every rebuild, and the version
numbers must be bumped in `package.json` and in the stamp command together.
Consider adding a stamp step to `scripts/stage-win32.js` only after the
manual flow has worked once end-to-end.

## Option B — Stamp on a real Windows machine (no Wine)

1. Copy the whole `dist/DungeonCrawler-win32-x64/` folder to Windows.
2. Download `rcedit-x64.exe` (same release page as A2) and run the same
   command as A5 from PowerShell/Command Prompt **without** `wine`:
   `rcedit-x64.exe "DungeonCrawler.exe" --set-version-string ...`
   (or use Resource Hacker's GUI: open the exe → Version Info → edit the
   string table → replace the icon → compile and save; record each value
   changed).
3. Verify in Explorer: right-click → Properties → Details (all fields),
   and visually confirm the icon in Explorer and on the taskbar.
4. Copy the stamped exe back, record its SHA-256 as in A7, and launch-test
   it on that same Windows machine.

## What stamping does NOT do

- It does not code-sign the exe (signing needs a certificate — owner-only,
  see `STORE_GAPS.md` O-05). An unsigned stamped exe still triggers
  Windows SmartScreen warnings on first run from the internet.
- It does not make the exe run on Linux, and it does not prove the game
  works — the stamped exe still needs its first real-Windows execution.
- It does not change the game, the Electron version, or the package size
  in any meaningful way.

## Evidence log

| Date | Check | Result |
|---|---|---|
| 2026-11-27 | `STATUS.md` | "No version metadata stamped. Stamping needs Wine — owner's call." |
| 2026-11-29 | `which wine wine64` | Not installed (no `/usr/bin/wine*`). Not installed by this task. |
| 2026-11-29 | PE `.rsrc` type 16 parse | Stock Electron 45.5.0 resource only: CompanyName `GitHub, Inc.`, FileDescription/ProductName `Electron`, FileVersion/ProductVersion `45.5.0`, OriginalFilename `electron.exe`. |
| 2026-11-29 | Byte scan of exe | `The Mossy Crypt` / `DungeonCrawler`: 0 occurrences (ASCII or UTF-16LE). Exe size 250,417,152 bytes. |
| 2026-11-29 | `which rcedit electron-packager makensis iscc` | None installed. |
