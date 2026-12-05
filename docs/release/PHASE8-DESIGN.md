# The Mossy Crypt — Phase 8 Design Freeze (Balance Engineering)

Mission §12. Base: `68494bc` (Phase 7 integration, 40 modules).
Branch: `mc-phase8`. Design freeze commit: this file.

## §0 State entering Phase 8 (verified from the tree, not assumed)

- Game: 25 floors / 5 biomes / 3 difficulties (Delver / Wanderer /
  Nightmare) / 4 classes (Knight / Rogue / Acolyte / Ranger) / 24 weapons /
  36 relics / 20 enemy types / 5 bosses / 30 achievements / merchant /
  traps / secrets / elites / consumables / daily + seeded runs / 4-bus
  WebAudio / original procedural sprites / save v2 with atomic suspend.
- `docs/release/BALANCE-REPORT.md` already holds the three historical
  win-rate statistics as SEPARATE statistics (never merged) and the open
  reconciliation questions. The "Current constants" section of that
  report is STALE (it still says 5 floors, pre-Phase-3) — WS-1 updates
  it as part of the reconciliation.
- G01b (250-turn stalled boss fight) is EXPLAINED in
  `AUDIT-LEDGER.md`: bot policy (nearest non-boss first, ignores an
  adjacent boss) amplified by the old greedy movement; fixed in Phase 1
  (BFS pathfinding). Residual 2/30 stalls are bot kiting, not a
  pathfinding stall. Phase 8 does NOT re-litigate G01b.
- G09 boss DPS: telegraphed BONE SHATTER deals no damage on the
  telegraph turn and replaces a normal 6-damage hit, so vs a stationary
  hero the Bone King deals 22 per 4-turn cycle instead of 28 (−21%
  boss DPS). A hero who steps away avoids the +4 entirely. Post-fix
  boss numbers must NEVER be compared against pre-fix boss numbers as
  if they were the same encounter.
- Phase 4 balance harness `tests/harness/mc-phase4-balance.cjs` exists
  (drive policy + BFS policy, 300 runs each, turn cap 600, 4 classes ×
  3 difficulties × 25 seeds). Its R-2 tables measure the BOT, not the
  game (drive bot oscillates and never leaves floor 1; BFS bot descends
  then dies to ordinary melee). Phase 8 builds on it; it does not
  re-use its numbers as verdicts.
- Phase 4 R-1 (blast-kill pipeline) is proven; the `damageEnemy`
  (bomb) kill path is NOT unified with it — that decision is WS-5's.
- Phase 7 D-7.1 already excluded cursed relics from unidentified
  grants. WS-1 verifies it in-tree; Phase 8 does not re-decide it.
- Standing remainders carried forward untouched by Phase 8:
  midnight-crossing daily edge; `prop-vault` sprite never drawn;
  frame-based hit-flash; canvas-lost-while-merchant edge; no
  screen-reader validation; V-9 owner listening to the four Phase 6
  WAVs (owner-only).

## §1 Frozen decisions

- **D-8.1** — The three historical win rates (21/30 competent-bot sim,
  2/25 live CDP play, 0/12 Loop 3) stay separate statistics, never
  merged, never averaged. Reconciliation is descriptive: recover the
  driver, policy, seeds, and revision behind each number, re-run each
  against the current code where the driver is recoverable, and record
  what explains the gap. No difficulty target is derived from them.
- **D-8.2** — Provisional difficulty targets, as SKILLED-bot win-rate
  bands (skilled = BFS stair-seeking + sane targeting, see D-8.8),
  to be CONFIRMED or REVISED at integration on WS-2/WS-3/WS-4
  evidence with a written rationale per change: Delver 35–55%,
  Wanderer 15–30%, Nightmare 5–15%. Novice / cautious / aggressive
  policies are reported per policy with no asserted band. A loss may
  be intended. An impossible seed, a frozen encounter, or an unfair
  untelegraphed mandatory attack is a defect, not difficulty.
- **D-8.3** — Bomb/blast kill-path unification is WS-5's decision,
  from evidence. Candidates: (a) route bomb kills through the same
  `onEnemyDeath` pipeline as blast kills; (b) keep the paths separate
  with a documented reason. Acceptance either way: bomb-killed elites
  drop relics, bomb-killed bosses descend (floors 5/10/15/20) or win
  (floor 25), a bomb that also kills the hero ends the run correctly
  with no descend/win — the same proofs Phase 4 R-1 established for
  blast kills.
- **D-8.4** — Boss DPS re-measurement uses the BALANCE-REPORT.md
  protocol: damage per 4-turn cycle vs a stationary hero, PLUS damage
  taken per boss attempt across the seeded sims, PLUS per-boss
  win/loss/stall rates. All five bosses, all three difficulties.
- **D-8.5** — Retune scope at integration: NUMERIC tuning tables
  only (`src/core/config.js`, `src/core/difficulty.js`, enemy
  scaling, potion/gold economy numbers). No mechanics changes at
  integration except WS-5's kill-path decision. Every retuned number
  cites the WS-2/WS-3/WS-4 evidence table that motivated it in
  `PHASE8-INTEGRATION.md`.
- **D-8.6** — No test re-baselining. Load-order anchor drift in older
  integration harnesses (Phase 3 A1 / Phase 5 H1 / Phase 6 A1 expect
  33 or 37 modules; the tree now has 40) is documented spent-anchor
  staleness, not a regression. New harness
  `mc-phase8-integration.cjs` is the authority for the integrated
  tree. Any new anchor drift is documented the same way.
- **D-8.7** — Human playtesting stays a separate acceptance
  category. Phase 8 claims no human results. V-9 owner listening
  stays owner-only.
- **D-8.8** — Bot-policy rule (G01b lesson): any bot reused for
  win-rate measurement MUST use sane targeting (attack an adjacent
  enemy, boss included) or a stuck-iteration detector. Stalls caused
  by bot policy are reported as BOT stalls, never as game-difficulty
  evidence. The Phase 4 drive policy (oscillates, never leaves floor
  1) is kept only as a documented negative control, never as a
  difficulty measurement.
- **D-8.9** — Turn caps: seeded sims use the Phase 4 precedent (600
  turns/run) unless the workstream justifies a different cap in
  writing. A run ending at the cap is reported as STALLED, never as
  a win or a death.
- **D-8.10** — Per-attempt capture (mission §12): seed, difficulty,
  class, outcome, floors reached, death cause, equipment acquired,
  damage dealt/received, potions used, gold earned/spent, turn count,
  encounter duration, stalled states, invalid state transitions.
  Every results file records its driver, policy, seeds, revision,
  and game version with the numbers.

## §2 Workstreams (each in its own worktree off this design commit)

| WS | Scope | Harness |
|----|-------|---------|
| WS-1 | Reconciliation: hunt the competent-bot sim driver (main repo history, docs, harness dirs, /tmp); recover policy/seeds/revision; re-run vs current code if recoverable, else record as unrecoverable with the full search trail; verify D-7.1 in-tree; update `BALANCE-REPORT.md` §1 + constants section | `mc-phase8-ws1.cjs` |
| WS-2 | Generation validation: 10,000 deterministic generation cases across difficulties × classes × biomes × floors (25 × 3 × seeds); stairs reachability, merchant/elite/secret placement, boss floors, no impossible seeds | `mc-phase8-ws2.cjs` |
| WS-3 | Seeded sims: 2,000 complete seeded gameplay simulations across difficulties × classes; 4 policies (novice, cautious, aggressive, skilled); per-attempt capture per D-8.10; per-policy-per-class-per-difficulty tables, never merged | `mc-phase8-ws3.cjs` |
| WS-4 | Input-driven attempts: 100 genuine input-driven attempts via live Electron driver (real input events, Xvfb+CDP, reusing Phase 5/6 driver patterns); targeted live victories/deaths/restarts | `mc-phase8-ws4.cjs` + driver in `verify/` |
| WS-5 | Boss encounters + kill-path unification: repeated boss-specific encounter tests (all 5 bosses × 3 difficulties); re-measure boss DPS per D-8.4; decide + implement D-8.3 | `mc-phase8-ws5.cjs` |
| WS-6 | Independent verification (after integration): re-run full suite + all new harnesses, live Electron spot-check, verdict | (verification branch) |

## §3 Integration (coordinator)

Merge WS-1..WS-5 in order with `--no-ff` merges. Apply the retune
per D-8.5 on WS-2/WS-3/WS-4 evidence; confirm or revise the D-8.2
bands with written rationale. Write `PHASE8-INTEGRATION.md` (evidence
tables, retune table with citations, spent-anchor record) and update
`BALANCE-REPORT.md`. New `mc-phase8-integration.cjs` proves the
retuned game (retune values asserted; all prior integration harnesses
re-run green except documented spent anchors).

## §4 Acceptance

- 10,000 generation cases run, results recorded, zero impossible seeds.
- 2,000 seeded sims run with 4 policies, tables recorded per policy.
- 100 genuine input-driven attempts run, results recorded.
- Boss DPS re-measured for all 5 bosses × 3 difficulties; G09 effect
  quantified against the current cycle.
- Bomb/blast decision made, implemented, and proven per D-8.3.
- Retune applied with per-number evidence citations; D-8.2 bands
  confirmed or revised with rationale.
- Full suite green except documented spent anchors; WS-6 verdict PASS.
- No human results claimed; no test types merged; no test re-baselined.
