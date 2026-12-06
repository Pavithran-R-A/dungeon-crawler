# Owner Actions (consolidated — all still open, 2026-12-04)

These are the ONLY items the owner must do. Everything else is agent work.
Do not present ordinary engineering as owner-only.

| ID | Action needed | Blocks | Notes |
|---|---|---|---|
| O-01 | Real-Windows `.exe` execution + smoke test (copy `dist/` or the ZIP to a real Windows machine; launch, play, quit; record Windows version + hardware + errors) | Everything store-facing; final qualification | TOP BLOCKER. No agent workaround. |
| O-02 | Wine install decision (yes/no) on the Linux machine | A-01 stamping, A-03 installer | "No" is valid — routes work to Windows. |
| O-03 | Steamworks partner account + Direct fee + app creation + store-page approval | Steam submission (Phase 13) | Only when the game is qualified. |
| O-04 | Microsoft Store decision (only if Store is chosen) + Partner Center account + name reservation | Store submission (Phase 14) | Recommendation: Steam first; do not do both by default. |
| O-05 | Code-signing certificate purchase (legal identity) + approval to sign | Signed exe/installer; SmartScreen | Self-signed is NOT a substitute. |
| O-06 | Commercial decisions: price, publisher/developer name, legal entity, support contact | A-01 values, A-07 copy, A-08 policy | Do NOT invent any of these. |
| O-07 | Privacy policy approval + publication at a stable public URL | Store submission | Draft exists (A-08); entity/contact from O-06. Policy text corrected 2026-12-06 per MC-090 (now accurately describes local-only persistence; entity/contact still [TO SUPPLY]). |
| O-08 | Human playtests (full run to victory + to death, on real Windows; fun/fairness notes) | Balance validation (Phase 8) | No human has played this game yet. |
| O-09 | Sound by ear (real Windows, sound on) | Audio acceptance (Phase 6) | No human has heard the game. |
| O-10 | Gamepad hardware test (real pad, real Windows, full run on pad alone) | "Gamepad supported" claim | Code exists + harness-verified; hardware untested. |
| O-11 | Accessibility human audit (screen-reader pass, keyboard-only playthrough) | Accessibility acceptance (Phase 7) | Code fixes follow the audit (A-10). |

## Also owner-only (mission §22)

- Store developer enrollment, legal identity, commercial pricing approval,
  signing credentials, privacy publication approval, physical Windows /
  controller hardware access, human playtesting, content-rating
  declarations, store agreements, final publication approval.
