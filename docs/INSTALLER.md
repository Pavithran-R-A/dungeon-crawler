# INSTALLER.md — Installer approach for a public Windows release

> **Addendum 2026-12-06 (W-STORE, Wave 2 §21):** the executable has been
> renamed for product identity — it is now `TheMossyCrypt.exe` in
> `dist/TheMossyCrypt-win32-x64/` (was `DungeonCrawler.exe` /
> `DungeonCrawler-win32-x64/`). `scripts/stage-win32.js` performs the
> rename; `installer/TheMossyCrypt.iss` (new) is the Inno Setup script
> specified in Step 3 below — written, **not compiled, not tested**
> (needs Windows/Wine + a stamped exe). The game icon now exists
> (`icon.ico` / `icon.png`, repo root) and is wired into the window
> (`main.js`) and staged into `resources/app/`. Everything else below
> is the 2026-11-29 text, still accurate unless marked otherwise; read
> the old `DungeonCrawler.exe` names as the previous name of the same
> artifact.

Date written: 2026-11-29. Applies to: The Mossy Crypt (Dungeon Crawler),
package `dungeon-crawler-demo` 1.0.0, Electron 45.5.0.

## Current state — NO installer exists

Stated plainly: **there is no installer of any kind.** No NSIS script, no
Inno Setup script, no MSIX package, no Steam depot, no signed anything.
What exists today is a loose folder:

- `dist/DungeonCrawler-win32-x64/` — **358 MB, 75 files**
- Entry point: `DungeonCrawler.exe` — **250,417,152 bytes**, PE32+ GUI x86-64
- The exe has never been executed (see `STATUS.md` / `STORE_GAPS.md` O-01).

The project README's current install instruction is "copy the folder,
double-click the exe". That is a developer hand-off, not a public release.

## Options compared

### Option 1 — Plain ZIP distribution (loose folder in a .zip)

How it works: zip `dist/DungeonCrawler-win32-x64/`, publish the zip
(e.g. itch.io, direct download). The player unzips anywhere and runs
`DungeonCrawler.exe`. No install step, no admin rights, no registry, no
uninstall (delete the folder).

| | |
|---|---|
| Pros | Zero tooling to build; works today from Linux (`zip -r`); no signing required to *function*; no admin rights for the player; trivial to re-issue per release; itch.io's standard flow. |
| Cons | No Start Menu / desktop shortcut; no file association; no uninstaller entry — looks amateurish next to Store/Steam releases; Windows SmartScreen still warns on an unsigned exe downloaded from the internet; the player sees a 358 MB folder of DLLs and may delete the wrong file; no auto-update. |
| Cost | $0. |
| Test status | **Not even this has been done yet**: no zip has been produced, no unzip-and-run test on Windows has happened. |

### Option 2 — Inno Setup installer (RECOMMENDED)

How it works: a free, scriptable installer (`*.iss` script) that copies the
folder to `Program Files`, creates Start Menu / desktop shortcuts, an
Add/Remove Programs entry with a real uninstaller, and optionally a
per-user (no-admin) install mode. Built on Windows, or on Linux under Wine.

| | |
|---|---|
| Pros | Free (BSD-style licence), mature, scriptable, small overhead; per-user install avoids admin rights; proper uninstaller; shortcuts make it feel like a real product; can bundle the version-stamped exe and icon; widely used by indie Electron games. |
| Cons | Needs a Windows machine (or Wine) to compile and test — not available here yet; an unsigned installer still gets a SmartScreen warning (signing is a separate, owner-only purchase); adds a build step that must be re-run per release. |
| Cost | $0 for the tool. Code-signing certificate is extra (owner-only, see `STORE_GAPS.md` O-05). |
| Test status | **Not built, not tested.** No `.iss` script exists. |

### Option 3 — NSIS installer

How it works: another free scriptable installer (`*.nsi`), similar end
result to Inno Setup (install dir, shortcuts, uninstaller).

| | |
|---|---|
| Pros | Free, very widely used, small installer stub, flexible scripting. |
| Cons | Scripting language is older and harder to read than Inno's Pascal-based scripting; same Windows/Wine build requirement; same unsigned-SmartScreen issue; no advantage over Inno Setup for this game — the only reason to pick it would be team familiarity, and there is none here. |
| Cost | $0 for the tool; signing extra (owner-only). |
| Test status | **Not built, not tested.** No `.nsi` script exists. |

### Option 4 — MSIX (Microsoft Store)

How it works: package the app as `.msix` for the Microsoft Store via
Partner Center. Requires a Store identity, a signing certificate, and a
manifest.

| | |
|---|---|
| Pros | The only route onto the Microsoft Store; clean install/uninstall/updates via the Store; Store trust signals. |
| Cons | Heaviest process of all options: Partner Center account, reserved app name, Store identity, signing, Store policies, and privacy-policy/support URLs (all owner-only); **Electron apps packaged as MSIX normally need the `runFullTrust` capability**, which is a known submission friction point for Electron/Store submissions and would need a written justification at submission time (unverified for this app — do not assume it will pass); MSIX tooling is Windows-only; pointless unless the Store is a genuine target. |
| Cost | Partner Center account fee applies (confirm current amount at signup); signing included via Store. |
| Test status | **Not attempted.** No manifest, no package, no account. |

### Option 5 — Steam depot (Steamworks)

How it works: upload the loose folder as a Steam depot via Steamworks;
Steam itself is the installer/updater/launcher.

| | |
|---|---|
| Pros | No installer to build at all — Steam handles install, shortcuts, updates, uninstall; the largest PC storefront. |
| Cons | Requires a Steam partner account and the Steam Direct fee (owner-only); store page, capsule art, screenshots and trailer are all required before launch (see `STORE_GAPS.md`); Steam review process; the game would still ship as the same unsigned loose files inside the depot. |
| Cost | Steam Direct fee applies (confirm current amount at signup). |
| Test status | **Not attempted.** No partner account, no depot, no app ID. |

## Recommendation

**Ship in two stages:**

1. **Now / first public release: plain ZIP + (in parallel) an Inno Setup
   installer.** Build the ZIP first because it is $0, needs no new tooling,
   and unblocks itch.io / direct-download testing on real Windows
   immediately. Then add Inno Setup as the "proper" installer — it is the
   best effort-to-result ratio for a small Electron game: free, per-user
   install without admin, real uninstaller, shortcuts, and a script that
   lives in the repo and is re-runnable per release.
2. **Later, only if the owner commits to a store: Steam depot** (Steam is
   the better store target for this game than the Microsoft Store — larger
   audience for indie roguelikes, no MSIX/`runFullTrust` friction). Do not
   start MSIX work unless the Microsoft Store is explicitly chosen; it is
   the most expensive path for the least return here.

Do NOT pick NSIS: it offers nothing Inno Setup does not, with a worse
scripting experience. Do NOT treat the ZIP as the final answer: it is the
bootstrap distribution, not a finished release experience.

## Exact steps (to be executed when the work is approved)

### Step 1 — ZIP distribution (agent-side, can be done from Linux today)

```sh
cd ~/workspace/demo-windows-20261127/dungeon-crawler
# 1. Confirm dist/ is the current build (rebuild first if unsure: npm run pack)
# 2. Zip from INSIDE dist/ so the folder name is clean:
cd dist && zip -r -9 ../TheMossyCrypt-1.0.0-win32-x64.zip DungeonCrawler-win32-x64/
cd ..
sha256sum TheMossyCrypt-1.0.0-win32-x64.zip
stat -c '%s bytes' TheMossyCrypt-1.0.0-win32-x64.zip
# 3. Record the SHA-256 next to the download link wherever it is published.
```

Still untested (owner/Windows step): unzip on a real Windows machine,
double-click `DungeonCrawler.exe`, confirm the game launches, and confirm
no files are missing (compare file count: 75 files).

### Step 2 — Version-stamp the exe first (gated)

Do **not** build the installer from an unstamped exe. Follow
`VERSION_METADATA.md` first (needs the owner's Wine decision or a Windows
machine, plus a real `icon.ico`). The installer should ship the stamped
exe and use the game icon for its shortcuts.

### Step 3 — Inno Setup installer (agent-side to write, Windows/Wine to build)

1. On a Windows machine (or Wine, owner-approved), install Inno Setup 6
   (free, <https://jrsoftware.org/isinfo.php>).
2. Write `installer/TheMossyCrypt.iss` in the repo (does not exist yet).
   Minimum contents:
   - `AppName=The Mossy Crypt`, `AppVersion=1.0.0`,
     `DefaultDirName={autopf}\The Mossy Crypt` (per-user fallback so no
     admin is required), `DefaultGroupName=The Mossy Crypt`,
     `SetupIconFile=..\assets\icon.ico`, `UninstallDisplayIcon` likewise.
   - `[Files]`: `Source: "..\dist\DungeonCrawler-win32-x64\*"; DestDir: "{app}"; Flags: recursesubdirs`.
   - `[Icons]`: Start Menu shortcut + optional desktop shortcut (ask the
     player via a `[Tasks]` checkbox, default off for desktop).
   - `[Run]`: optional "Launch The Mossy Crypt" checkbox after install.
   - `PrivilegesRequired=lowest` (per-user install, no admin prompt).
   - `OutputBaseFilename=TheMossyCrypt-Setup-1.0.0`.
3. Compile: `ISCC.exe installer\TheMossyCrypt.iss` (or the Inno GUI).
4. Test on a clean Windows machine / VM: install as a standard user,
   confirm Start Menu shortcut launches the game, confirm Add/Remove
   Programs lists it, confirm uninstall removes everything.
5. Record the installer SHA-256 and test result; publish alongside the ZIP.

### Step 4 — Code signing (owner-only, optional but recommended)

An unsigned installer/exe triggers Windows SmartScreen ("Windows protected
your PC") for players who download it. Signing removes most of that
friction but requires a code-signing certificate purchased under the
owner's legal identity (see `STORE_GAPS.md` O-05). Do not ship a
"borrowed" or self-signed certificate and claim the game is signed — a
self-signed cert does not suppress SmartScreen and misleads players.

### Step 5 — Store route (owner-only decision)

Only after the ZIP + Inno installer are proven on real Windows: if the
owner chooses Steam, build the depot from the same `dist/` folder
(Step 1's contents, not the installer — Steam is the installer). If the
owner chooses the Microsoft Store, MSIX work starts from scratch
(manifest, identity, signing) and this document must be revised.

## What is still untested — full list

- [ ] ZIP produced (not done).
- [ ] Unzip-and-run on real Windows (not done — exe never executed).
- [ ] Inno Setup script written (not done).
- [ ] Installer compiled (not done — needs Windows or Wine).
- [ ] Installer install/uninstall test on clean Windows (not done).
- [ ] Version-stamped exe inside the installer (blocked — see `VERSION_METADATA.md`).
- [ ] Game icon in the installer/shortcuts (blocked — no icon exists).
- [ ] Code signing (owner-only; no certificate).
- [ ] SmartScreen behaviour of the unsigned download (unknown until a real
      Windows download test happens).
- [ ] Steam depot / MSIX (not attempted; owner decision required).
