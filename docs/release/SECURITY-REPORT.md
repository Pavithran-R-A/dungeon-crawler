# Security Report (baseline — Phase 9 not yet run)

## Verified posture at 00d9424 (code inspection + prior audit)

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`,
  no preload, local `loadFile` only, menu removed, no devtools in
  production (`devTools: false` added F-05).
- `setWindowOpenHandler` denies new windows; `will-navigate` blocks any
  navigation not starting with `file://` (F-05).
- No network: 0 `http` references in `app/index.html`; 0 `fetch` calls;
  no storage / analytics / tracking; no accounts, saves, ads, or purchases.
- `logMsg` uses `innerHTML` but only internal constants + numbers flow
  into it (N-14); Phase 9 replaces it with safe DOM construction anyway.
- `scripts/stage-win32.js` audited (N-23): zip SHA-256 verified before
  unzipping; fixed output path; failures throw loudly.

## NOT yet verified (Phase 9)

- No runtime verification of the F-05 guards (O-04 — no Electron binary
  executed in the audit environment for main.js changes).
- No Content Security Policy (the page is a local file; CSP still to be
  evaluated for the packaged app).
- No dependency vulnerability scan of Electron 45.5.0 / Chromium (A-11).
- No permission-denial policy tests, no new-window runtime test, no
  save-file parsing tests (no saves exist yet).
- No production/debug separation audit beyond the flags above.

## Rules

- Re-audit against https://www.electronjs.org/docs/latest/tutorial/security
  at Phase 9 execution time. Do not blindly upgrade Electron without
  re-running full verification + a fresh Windows smoke test (O-01).
