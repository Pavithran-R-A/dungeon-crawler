# Release Matrix — phases × status

| Phase | Scope | Status | Evidence / notes |
|---|---|---|---|
| 0 | Source of truth + baseline | DONE 2026-12-04 | Branch `release/mossy-crypt-commercial-v1` @ `00d9424`; baseline 20/20 PASS; ZIP hash verified `08a548ed…`; this ledger set |
| 1 | Fix all audit findings G01–G15 | IN PROGRESS | 5 workstreams (WS-1…WS-5); probes 20 fail / 4 pass on baseline |
| 2 | Modular architecture (src/core, dungeon, combat, progression, presentation, platform + tests/) | NOT STARTED | Incremental extraction only; keep the game working at every milestone |
| 3 | Commercial roguelike (15–25 floors, 4–5 biomes, 15–25 enemies, 4–6 bosses, 3–5 classes, 20–30 weapons, 30–50 relics, 3+ difficulties, 25–40 achievements) | NOT STARTED | Design doc first; no filler content |
| 4 | Player psychology / replayability | NOT STARTED | |
| 5 | Professional art (replace emoji renderer; original sprites/tilesets; provenance) | NOT STARTED | |
| 6 | Professional audio | NOT STARTED | Oscillator SFX only; no music |
| 7 | UX / accessibility / persistence (screens, suspend-resume without checkpoint exploit) | NOT STARTED | No save system exists (O-01) |
| 8 | Balance engineering (10,000 gen cases; 2,000 seeded sims; 100 input-driven attempts) | NOT STARTED | Win rates reconciled separately — see BALANCE-REPORT.md |
| 9 | Security + dependency hardening | NOT STARTED | Baseline posture in SECURITY-REPORT.md |
| 10 | Reproducible test infra + CI | IN PROGRESS (partial) | Baseline + defect harnesses exist; CI workflows not started |
| 11 | Performance + stability (60 FPS target; ~358 MB dist investigation) | NOT STARTED | |
| 12 | Windows release engineering (reproducible build, installer, metadata) | NOT STARTED | Linux-built only; NO Windows execution yet (O-01) |
| 13 | Steam prep (capsules rechecked; trailer replaced with multi-floor footage) | NOT STARTED | Existing capsules are 460×215 / 1920×622 — NOT current Steam sizes |
| 14 | Microsoft Store / GDK prep | NOT STARTED | Store choice not made (O-04) |
| 15 | Commercial strategy (premium, no ads/microtransactions/loot boxes without owner decision) | NOT STARTED | |
| 16 | Independent quality review | NOT STARTED | After implementation appears complete |

## Final gates (mission §21) — all OPEN

P0/P1 defects: open · Regression: baseline green, Phase 1 probes red ·
Generation: 200-floor check green, validation API missing · Deterministic
replay: missing · Bosses: reachable, telegraph missing · Persistence: none ·
Visual/audio: not reviewed · Accessibility: partial · Security: not audited ·
Performance: unmeasured · Windows exe: never executed · Installer: none ·
Steam/Store: not prepared · Assets: provenance partial · Docs: in progress.
