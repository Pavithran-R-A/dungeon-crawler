# Final Acceptance (mission §21 gates)

All gates OPEN as of Phase 0 (2026-12-04). Two consecutive clean
verification cycles against the exact final candidate are required before
any verdict above NOT RELEASE-QUALIFIED.

**Status update 2026-12-05 (WS-SOT, Phase 8 recovery):** several gates now
have green evidence (generation, deterministic replay, bosses) but NO gate
is closed — the two-clean-cycles requirement is unmet, balance targets are
NOT met (Delver 0.60% vs 10–25%), MC-047–MC-053 persistence defects are
open, and the 44-harness suite is 15 pass / 27 fail / 2 timeouts. Verdict
remains **NOT RELEASE-QUALIFIED**. Owner decision 2026-12-05: RETUNE AND
CONTINUE. Integrated candidate for all future tests: the
`release/mossy-crypt-commercial-v2` tip once created per
`MC9_WS6_PUSH_MANIFEST.md` (until then, local `mc-phase8-ws6` `6799f06`).

| Gate | Required result | Status |
|---|---|---|
| P0 defects | Zero unresolved | OPEN (MC-047–MC-052 open; G01, G02, G03, G09 fixed + integrated 2026-12-04) |
| P1 defects | Zero unresolved | OPEN (MC-053 + F-WS6-1/F-WS6-2 balance open; G04, G05–G07, G08 fixed + integrated 2026-12-04; SUITE-01 rebuild required) |
| Regression tests | All mandatory tests passing | OPEN (Phase 8 integration harness 20/20 green, but full suite 15/27/2 — rebuild required) |
| Dungeon generation | Validated across required seeded cases | OPEN — evidence green (10,000/10,000 WS-2, re-run clean by WS-6 2026-12-05) |
| Deterministic replay | Verified | OPEN — evidence green (seeded mulberry32 RNG; WS-2 determinism re-run clean) |
| Gameplay progression | Complete and functional | OPEN — evidence green (win/lose paths live; 100 input-driven attempts, 2,016 seeded sims) |
| Boss encounters | Reachable and winnable | OPEN — evidence green (telegraphed, live boss kills observed; boss DPS re-measured WS-5) |
| Difficulty | Supported by simulation + playtest evidence | OPEN — NOT MET (cap-1200: Delver 0.60% vs 10–25%, Wanderer 0% vs 3–10%; floor-3 spike 0.3383 unchanged; no human playtest) |
| Persistence | Verified, including failure recovery | OPEN (save system exists; MC-047–MC-053 open; no corrupted-save recovery verified) |
| Visual quality | Independent review passed | OPEN (58 original vector sprites integrated; no human artistic review yet) |
| Audio quality | Runtime + genuine listening checks passed | OPEN (engine + 24 SFX + music integrated; no human has heard it — V-9 owner listening owed) |
| Accessibility | Defined acceptance checks passed | OPEN (partial; Phase 7 integration 96/96; no human audit) |
| Security | No unresolved release-blocking findings | OPEN (audit not run; Electron launcher still permits arbitrary `file://` navigation) |
| Performance | Measured targets satisfied | OPEN (unmeasured; ~358 MB dist still to investigate) |
| Windows executable | Actually executed and tested | OPEN (never executed — O-01; Linux Electron is NEVER Windows proof) |
| Installer | Verified where applicable | OPEN (none built) |
| Steam preparation | Applicable requirements satisfied | OPEN |
| Microsoft Store preparation | Applicable requirements satisfied | OPEN (store choice not made) |
| Marketing assets | Genuine and compliant | PARTIAL (genuine; sizes/trailer need rebuild) |
| Asset licensing | Fully documented | PARTIAL |
| Release artifacts | Reproducible and hash-verified | PARTIAL (ZIP verified; rebuild not re-run) |
| Documentation | Accurate and complete | IN PROGRESS (this ledger set updated 2026-12-05 by WS-SOT) |

## Verdicts (use exactly one)

- **FULLY RELEASE-QUALIFIED** — all mandatory gates passed (distinguish
  from store approval).
- **ENGINEERING COMPLETE — OWNER ACTIONS REMAIN** — all independently
  actionable work passed; external/hardware/commercial/account items remain.
- **NOT RELEASE-QUALIFIED** — any mandatory gate unresolved. (Current.)
