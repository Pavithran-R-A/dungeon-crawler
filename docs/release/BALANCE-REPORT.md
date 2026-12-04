# Balance Report

## Win rates — SEPARATE statistics, never merged

These numbers come from DIFFERENT test types, drivers, seeds, and game
revisions. They must never be combined into one statistic.

| Source | Result | Test type | Driver / revision | Date |
|---|---|---|---|---|
| Competent-bot simulation | 21 wins / 30 attempts (70%) | Headless simulation (internal calls) | Competent-bot sim driver — **driver not yet recovered; exact policy, seeds, and revision unverified** | Reported pre-mission |
| Live CDP-driven play | 2 wins / 25 attempts (~8%) | Genuine input-driven play (real dispatched keys, headless Chrome) | `harden-fixed-win*.mjs`, `loop2-win.mjs` — BFS-guided bot, drink at HP ≤ 20 | 2026-11-29 → 2026-11-30 |
| Hardening Loop 3 | 0 wins / 12 attempts (0%) | Genuine input-driven play (real dispatched keys, 1920×1080) | `loop3-win.mjs` + proven `harden-fixed-win2` driver | 2026-11-30 |

### Reconciliation (open — Phase 8)

- The 21/30 sim vs 2/25 live gap is NOT yet explained. Candidates: the
  sim used a stronger policy and/or internal state access; the live bot
  is weaker on floors 3–4 (the dominant death zone in every batch);
  different seeds/revisions. Phase 8 must recover the sim driver, its
  seeds, policy, and revision, then re-run it against the current code.
- Dominant live death cause in every batch: combat death with 0 potions
  left, mostly floors 3–4. No run in Loop 3 reached a win; one run
  (attempt 6) reached floor 5 with Kingsbane, 28 HP, 2 potions, 26 kills
  and stalled the boss fight at the 250-turn cap (see G01b).
- Do NOT force a 70% win rate. A loss may be intended. An impossible
  seed, frozen encounter, or unfair untelegraphed mandatory attack is not.

## Required balance verification (Phase 8, not yet run)

- 10,000 deterministic dungeon-generation cases.
- 2,000 complete seeded gameplay simulations (across difficulties/classes).
- 100 genuine input-driven gameplay attempts.
- Targeted boss-encounter tests; multiple bot policies
  (novice-like, cautious, aggressive, skilled).
- Capture per attempt: seed, difficulty, class, outcome, floors reached,
  death cause, equipment, damage dealt/received, potions used, gold,
  turn count, stalled states, invalid transitions.

## Current constants (baseline, changed by G09 fix 2026-12-04)

Weapons ATK 4/6/8/11/14 · potion heal 16 · 5 floors · enemy counts
3/5/8/10 (floors 1–4) + boss floor · slime spit 2 (cooldown 1 turn) ·
boss BONE SHATTER +4 every 4th turn, now TELEGRAPHED (WS-4, merge
`cfc3689`): the telegraph turn deals no damage and replaces a normal
6-damage hit, so vs a stationary hero the king deals 22 per 4-turn
cycle instead of 28 (−21% boss DPS). A hero who steps away avoids the
+4 entirely. This is a real balance change introduced by the G09 fix;
Phase 8 must re-measure boss-encounter difficulty (win rates, damage
taken per boss attempt) against the new cycle before any verdict on
boss difficulty is drawn. Do NOT compare post-fix boss numbers against
pre-fix boss numbers as if they were the same encounter.

Enemy movement is now genuinely shortest-path BFS (WS-1, merge
`6b06c25`), not greedy Manhattan: chasers close in, so kiting a chaser
in a 2-cycle no longer works at distance — the game is slightly harder
for a fleeing hero. This is the intended consequence of G01, not a
balance retune (no stats changed), but Phase 8 must measure its effect
on win rates. The Loop 3 250-turn boss stall is explained (see G01b in
AUDIT-LEDGER.md): primarily the bot's policy (nearest non-boss first,
ignores an adjacent boss), amplified by the old greedy movement. If the
Loop 3 bot is reused for balance measurement it needs the sane
targeting policy or a stuck-iteration detector — bot work, not game
work. Do NOT treat bot-policy stalls as game difficulty evidence.
