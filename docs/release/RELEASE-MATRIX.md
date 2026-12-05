# Release Matrix — phases × status

| Phase | Scope | Status | Evidence / notes |
|---|---|---|---|
| 0 | Source of truth + baseline | DONE 2026-12-04 | Branch `release/mossy-crypt-commercial-v1` @ `00d9424`; baseline 20/20 PASS; ZIP hash verified `08a548ed…`; this ledger set |
| 1 | Fix all audit findings G01–G15 | DONE 2026-12-04 | Merges WS-1 `6b06c25`, WS-2 `c45da88`, WS-3 `1ad4e8a`, WS-4 `cfc3689`, WS-5 `62f6426`; all 24 defect probes green; see PROGRESS.md + AUDIT-LEDGER.md. Local head `c01e2a1`; remote snapshot `53fd687` |
| 2 | Modular architecture (src/core, dungeon, combat, progression, presentation, platform + tests/) | DONE 2026-12-04 | 13 modules, 194 checks 0 failures, live Electron drive-verify passed; see PROGRESS.md |
| 3 | Commercial roguelike (15–25 floors, 4–5 biomes, 15–25 enemies, 4–6 bosses, 3–5 classes, 20–30 weapons, 30–50 relics, 3+ difficulties, 25–40 achievements) | INTEGRATED — harness green | Phase 3 integration 84/84 (per Phase 5 section of PROGRESS.md); design + integration docs `PHASE3-DESIGN.md` / `PHASE3-INTEGRATION.md` |
| 4 | Player psychology / replayability | INTEGRATED — harness green | Phase 4 integration 90/90 at Phase 5 time; WS-6 re-run 2026-12-05: 88 pass / 2 fail, failures ONLY the spent A1/A2 33-module load-order anchors (tree loads 40) — not a regression |
| 5 | Professional art (replace emoji renderer; original sprites/tilesets; provenance) | DONE 2026-12-04/05 | 58 original vector sprites; integration harness 33/33; zero emoji in rendered paths |
| 6 | Professional audio | INTEGRATED 2026-12-05 | 4-bus WebAudio engine, 24 SFX, ambience + procedural music; integration harness 60/60. NO human listening yet (V-9 owner listening still owed); no live Electron verification of audio yet |
| 7 | UX / accessibility / persistence (screens, suspend-resume without checkpoint exploit) | INTEGRATED — harness green; NEW DEFECTS OPEN | Phase 7 integration 96/96, re-run green by WS-6 2026-12-05. Persistence EXISTS but MC-047–MC-053 defects OPEN (owner brief 2026-12-05 §5): difficulty-after-resume, save validation/transactional restore, false durability, consumed-save deletion, backup-only recovery |
| 8 | Balance engineering (10,000 gen cases; 2,000 seeded sims; 100 input-driven attempts) | INTEGRATED — BALANCE TARGETS NOT MET | 10,000/10,000 gen cases; 2,016 seeded sims; 100 live attempts; integration harness 20/20. Cap-1200 skilled sweep (504 runs): Delver 0.60% vs 10–25% NOT MET, Wanderer 0% vs 3–10% NOT MET, Nightmare 0% vs 0–5% MET. Floor-3 spike unchanged (0.3383). OWNER DECISION 2026-12-05: RETUNE AND CONTINUE. See `PHASE8-WS6-VERIFICATION.md` + BALANCE-REPORT.md |
| 9 | Security + dependency hardening | NOT STARTED | Baseline posture in SECURITY-REPORT.md; Electron launcher still permits arbitrary `file://` navigation (owner brief §7) |
| 10 | Reproducible test infra + CI | IN PROGRESS (partial) — REBUILD REQUIRED | Harnesses exist, but current state per owner brief §6: 44 harnesses, 15 pass / 27 fail / 2 timeouts. Authoritative runner + lockfile + CI workflows still to build |
| 11 | Performance + stability (60 FPS target; ~358 MB dist investigation) | NOT STARTED | |
| 12 | Windows release engineering (reproducible build, installer, metadata) | NOT STARTED | Linux-built only; NO Windows execution yet (O-01). Linux Electron runs are NEVER Windows proof |
| 13 | Steam prep (capsules rechecked; trailer replaced with multi-floor footage) | NOT STARTED | Existing capsules are 460×215 / 1920×622 — NOT current Steam sizes |
| 14 | Microsoft Store / GDK prep | NOT STARTED | Store choice not made (O-04) |
| 15 | Commercial strategy (premium, no ads/microtransactions/loot boxes without owner decision) | NOT STARTED | |
| 16 | Independent quality review | NOT STARTED | After implementation appears complete |

## Final gates (mission §21) — all OPEN (verdict: NOT RELEASE-QUALIFIED, 2026-12-05)

P0/P1 defects: open (MC-047–MC-053 persistence defects; balance targets
unmet) · Regression: Phase 8 integration harness green 20/20, but the
full 44-harness suite is 15 pass / 27 fail / 2 timeouts — rebuild required ·
Generation: 10,000/10,000 green (WS-2, re-run clean by WS-6) · Deterministic
replay: seeded RNG verified, determinism re-run clean · Bosses: reachable,
telegraphed, live boss kills observed · Difficulty: NOT MET (Delver 0.60%
vs 10–25%, Wanderer 0% vs 3–10%) · Persistence: save system exists,
MC-047–053 open · Visual/audio: sprites integrated, no human review; audio
no human listening yet · Accessibility: partial · Security: not audited ·
Performance: unmeasured · Windows exe: never executed · Installer: none ·
Steam/Store: not prepared · Assets: provenance partial · Docs: this ledger
set updated 2026-12-05 (WS-SOT).
