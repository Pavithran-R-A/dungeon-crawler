# Performance Report (baseline — Phase 11 not yet run)

## Measured (prior loops, Linux only)

- App launches and plays cleanly under Xvfb + headless Chrome / Linux
  Electron 45.5.0; 0 page exceptions in all verification runs.
- No FPS / frame-time / CPU / memory measurements exist yet. No
  performance target has been validated. Do not invent benchmark numbers.

## Distribution size (unverified optimisation question)

- Windows package `dist/DungeonCrawler-win32-x64/`: ~358 MB (75 files);
  `DungeonCrawler.exe` 250,417,152 B (Electron 45.5.0 runtime dominates).
- ZIP: 157,913,581 B, SHA-256 `08a548ed…` (verified 2026-12-04).
- Phase 11 must investigate whether safe optimisation is possible WITHOUT
  compromising runtime reliability. Do not strip the runtime to chase size.

## Targets (mission §15 — to be measured, not claimed)

- Smooth 60 FPS on representative hardware; responsive turn processing;
  no sustained memory growth; fast startup; stable extended sessions;
  offline operation.
- Resolutions: 1280×720, 1366×768, 1920×1080, 2560×1440, 3840×2160;
  windowed + fullscreen; Windows scaling 100/125/150/200%.
- All Windows figures require real Windows hardware (owner-only O-01).
