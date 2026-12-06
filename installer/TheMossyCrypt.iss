; TheMossyCrypt.iss — Inno Setup 6 script for The Mossy Crypt.
; Written 2026-12-06 (W-STORE, Wave 2 §21). NOT compiled or tested:
; compiling needs Inno Setup on Windows (or Wine, owner's call) and a
; version-stamped exe (docs/VERSION_METADATA.md). Do NOT build an
; installer from an unstamped exe, and do NOT present an uncompiled
; script as a tested installer.
;
; Build (on Windows, from the repo root):
;   ISCC.exe installer\TheMossyCrypt.iss
; Prerequisite: run `npm run pack` first so dist\TheMossyCrypt-win32-x64\
; exists and is current. Output: installer\output\TheMossyCrypt-Setup-1.0.0.exe
; Test on a clean Windows machine as a standard (non-admin) user:
; install, launch from the Start Menu shortcut, check Add/Remove Programs,
; uninstall and confirm everything is removed. Record the installer
; SHA-256 and the test result; see docs/INSTALLER.md Step 3.

#define MyAppName "The Mossy Crypt"
#define MyAppVersion "1.0.0"
#define MyAppExeName "TheMossyCrypt.exe"
#define MyAppPublisher "Pavithran-R-A"
; TODO (owner decision, O-06): replace MyAppPublisher with the legal
; publisher/developer name and add a support URL/email before release.

[Setup]
AppId={{8F3A1C2E-4B7D-4E9A-9C1F-2A6D5E8B0C41}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\The Mossy Crypt
DefaultGroupName={#MyAppName}
; Per-user install: no admin prompt, standard-user friendly.
PrivilegesRequired=lowest
; Game icon for the installer and shortcuts (repo-root icon.ico).
SetupIconFile=..\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
; Keep the installer small and single-file.
Compression=lzma2/ultra64
SolidCompression=yes
OutputDir=output
OutputBaseFilename=TheMossyCrypt-Setup-{#MyAppVersion}
; The game makes no network requests and needs no firewall rule.
; No file associations, no services, no drivers.

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "startmenuicon"; Description: "Create a Start Menu shortcut"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checked

[Files]
; Everything staged by `npm run pack` (Electron runtime + app).
Source: "..\dist\TheMossyCrypt-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: startmenuicon
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Local saves live in the user's Electron user-data folder, NOT in {app},
; so uninstalling the program does not delete saves. That is deliberate:
; a reinstall keeps the player's suspended runs, settings, achievements
; and run history. If a full wipe is ever wanted, it must be a separate,
; explicit user action — never silent data loss on uninstall.
