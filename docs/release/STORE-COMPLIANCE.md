# Store Compliance (baseline)

Summary of `docs/STORE_GAPS.md` (2026-11-29; Loop 2/3 updates noted).

## Headline

22 gaps total: 11 owner-only, 11 agent-side. NOT READY for any public
store or paid sale. Top blocker O-01: the Windows `.exe` has never been
executed anywhere.

## Agent-side gaps — status after Loops 2–3

| ID | Item | Status |
|---|---|---|
| A-01 | Version stamping (procedure done) | BLOCKED — needs Wine/Windows + O-06 values + icon approval |
| A-02 | Game icon (.ico) | DONE (file exists) — NOT stamped, NOT owner-approved |
| A-03 | Installer + ZIP | ZIP DONE (157,913,581 B, SHA verified); installer NOT STARTED (needs Wine/Windows) |
| A-04 | Store screenshots | DONE (genuine sets) — re-capture from final file at store sizes before submission |
| A-05 | Capsule / key art | DONE (drafts) — dimensions NOT current Steam sizes; rebuild in Phase 13 |
| A-06 | Trailer | DONE (30 s, real floor-1) — replace with multi-floor footage in Phase 13 |
| A-07 | Store description draft | DONE (honest draft; price/publisher `[TO DECIDE]`) |
| A-08 | Privacy policy draft | DONE (draft; corrected 2026-12-06 per MC-090 — now accurately describes local-only persistence; entity/contact `[TO SUPPLY]`, must NOT be published by an agent) |
| A-09 | Gamepad support (code) | DONE (harness-verified) — hardware test still open (O-10) |
| A-10 | Accessibility code fixes | PARTIAL (focus-visible, aria-live, focusable buttons) — no full audit yet |
| A-11 | Electron security audit | NOT STARTED |

## Owner-only gaps — see OWNER-ACTIONS.md (all 11 still open)
