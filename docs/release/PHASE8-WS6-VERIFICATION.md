# The Mossy Crypt — Phase 8 (Balance) WS-6 Independent Verification

**Verifier:** WS-6 agent (independent; verifies, does not fix).
**Branch / HEAD verified:** `mc-phase8` @ `20648a4` ("Phase 8: fill push manifest in PHASE8-INTEGRATION.md").
**Worktree:** `~/workspace/dungeon-crawler-worktrees/mc-phase8-ws6` (fresh worktree off `20648a4`; nothing pushed, nothing merged, no game code modified).
**Date:** 2026-12-05 (IST). **Platform:** Linux Electron only — **nothing here is Windows proof** (O-01 remains owner-only).
**Verdict:** **PASS WITH FINDINGS** — see §7 (one minor finding: F-WS6-1; all gates in the task's FAIL list are green).

---

## §1. Independent re-run — all harnesses (standalone, sequential, no suite contention)

Run in order by `verify/mc-phase8-ws6-chain.log` (script `/tmp/ws6-run.sh`, sequential `node <harness>`):

| Harness | Command | Result | Expected | Evidence log |
|---|---|---|---|---|
| `mc-phase8-integration.cjs` | standalone | **ALL PASS (20 checks), exit 0, 389 s** | ALL PASS | `verify/mc-phase8-ws6-integration.log` |
| `mc-phase8-ws2.cjs` | standalone | **ALL 10,000 GENERATION CASES PASS, exit 0, 127 s** (determinism re-run clean; merchant floors present 2000/2000) | 10,000/10,000 | `verify/mc-phase8-ws6-ws2.log` |
| `mc-phase8-ws5.cjs` | standalone | **83 PASS, 0 FAIL, exit 0, 18 s** | 83/83 | `verify/mc-phase8-ws6-ws5.log` |
| `mc-phase7-integration.cjs` | standalone | **96 passed, 0 failed, ALL PASS, exit 0, 2 s** | ALL PASS | `verify/mc-phase8-ws6-phase7.log` |
| `mc-baseline.cjs` | standalone | **ALL BASELINE CHECKS PASSED, exit 0, 2 s** | ALL PASS | `verify/mc-phase8-ws6-baseline.log` |
| `mc-phase1-defects.cjs` | standalone | **ALL PHASE 1 DEFECT PROBES PASS, exit 0, 1 s** | ALL PASS | `verify/mc-phase8-ws6-phase1.log` |
| `mc-phase4-integration.cjs` | standalone | **88 PASS, 2 FAIL, exit 1, 15 s** — failures are ONLY A1 + A2 (load-order anchors expecting 33 modules; tree loads 40) | 88/2, A1/A2 only | `verify/mc-phase8-ws6-phase4.log` |

### §D pooled numbers reproduce EXACTLY (integration harness, seeds 1–24, cap 600, n=288)

| Metric | Integration doc claim | WS-6 re-run |
|---|---|---|
| Delver mean floors | 7.7292 | **7.7292** (delta +0.6146 vs baseline 7.1146) |
| Wanderer mean floors | 4.9583 | **4.9583** (delta −0.0209 vs baseline 4.9792) |
| Nightmare mean floors | 3.2188 | **3.2188** (delta +0.2395 vs baseline 2.9792) |
| Floor-3 death share | 88/256 = 0.3438 | **88/256 = 0.3438** (delta +0.0154 vs baseline 0.3284) |
| Wins (skilled, cap 600) | 0/288 | **0/288** |
| Gated checks D1–D3 | pass | **pass (0 exceptions, 0 invalid transitions, 288/288 runs)** |

Per-cell means observed in the re-run (skilled, cap 600, wins 0/12 every cell): knight D 6.42 / W 4.00 / N 2.96; rogue D 6.46 / W 4.50 / N 2.88; acolyte D 9.96 / W 6.46 / N 3.67; ranger D 8.08 / W 4.88 / N 3.38 (full log: `verify/mc-phase8-ws6-integration.log`).

---

## §2. Retune values live from the game state (independent probe)

Probe: `verify/mc-phase8-ws6-probe.cjs` (own checks, own seeds; boot stub copied from the integration harness so the game boots identically). **23/23 PASS, exit 0.**

| # | Value | Observed live |
|---|---|---|
| P1 | Crypt Thief minFloor 4 | `ENEMY_TYPES.thief.minFloor = 4` |
| P2 | Moss Acolyte (healer) minFloor 4 | `ENEMY_TYPES.acolyte.minFloor = 4` |
| P3 | Crypt Archer still floor 3 | `ENEMY_TYPES.archer.minFloor = 3` |
| P4 | Nightmare `enemyAtkMult` 1.2 | `getDifficulty('nightmare').enemyAtkMult = 1.2` |
| P5 | Nightmare `enemyHpMult` still 1.3 | `= 1.3` |
| P6 | Nightmare `potionDropMult` 0.85 | `= 0.85` |
| P7 | Delver unchanged (0.8/0.8, 2 potions) | confirmed |
| P8 | Wanderer unchanged (1/1, 1 potion) | confirmed |
| P9 | Kill potion-drop 0.40 | literal `0.40 * potionDropMult()` at `src/combat/combat.js:135` |

Source cross-check: `src/core/difficulty.js:36-38` (Nightmare `enemyHpMult: 1.3, enemyAtkMult: 1.2, potionDropMult: 0.85`); `src/combat/enemies.js:54` (acolyte minFloor 4), `:68` (thief minFloor 4), `:46` (archer minFloor 3).

---

## §3. Cap-1200 skilled sweep — revised D-8.2 bands (measurement targets, not gates)

Harness: `tests/harness/mc-phase8-ws6-cap1200.cjs` (new file in this worktree, uncommitted).
Policy provenance: `stepSkilled` + helpers + `runAttempt` copied from `mc-phase8-integration.cjs` §D; verified byte-identical by scripted diff (10,495 chars, identical). Only the measurement parameters differ: `TURN_CAP` 600 → 1200 (D-8.9 revision), seeds 1–24 → 1–42 (504 runs). `ITER_CAP` 5000 and `STALL_WINDOW` 100 unchanged.

### Results (504 runs, skilled only, seeds 1–42, turn cap 1200, wall 831.9 s)

**Execution: VALID** — all 504 runs executed, 0 exceptions, 0 invalid transitions, 0 iteration-bound stalls. Results file: `verify/mc-phase8-ws6-cap1200-results.json`. Log: `verify/mc-phase8-ws6-cap1200.log`.

| Difficulty | Wins | Band (revised D-8.2) | Band met? | Mean floors | Floor-3 death share | Mean turns of wins |
|---|---|---|---|---|---|---|
| Delver | **1/168 = 0.60%** | 10–25% | **NOT MET** | 8.8690 | 12/147 = 0.0816 | 1165.0 (n=1) |
| Wanderer | **0/168 = 0.00%** | 3–10% | **NOT MET** | 5.0893 | 46/160 = 0.2875 | n/a |
| Nightmare | **0/168 = 0.00%** | 0–5% | **MET** | 3.2619 | 101/163 = 0.6196 | n/a |
| **Overall** | **1/504 = 0.20%** | — | — | — | **159/470 = 0.3383** | 1165.0 |

Per-cell (wins / mean floors, n=42 each): knight D 0/7.76, W 0/4.14, N 0/3.00; rogue D 0/6.74, W 0/4.43, N 0/2.90; acolyte D **1/11.24**, W 0/6.29, N 0/3.74; ranger D 0/9.74, W 0/5.50, N 0/3.40.

Paired same-seed comparison (seeds 1–24 only, cap 600 → cap 1200 — the only clean cap comparison; computed from `verify/mc-phase8-ws6-cap1200-results.json`): Delver mean floors 7.7292 → **9.0104** (+1.28 — the 600 cap was binding Delver hard); Wanderer 4.9583 → **5.2292** (+0.27); Nightmare 3.2188 → **3.2188** (identical — Nightmare runs never reach either cap). Wins on seeds 1–24 at cap 1200: 0/288; the single win came from seeds 25–42. Floor-3 deaths on seeds 1–24 are **exactly identical at both caps: 88/268** — floor-3 deaths happen before either cap can matter, so the cap change moved nothing about the spike.

The single win: **seed 35, acolyte, Delver, floor 25, 1165 turns** — 35 turns short of the cap. It is the first skilled-bot win recorded at any cap (0/288 at cap 600; 0/504 in WS-3).

**Floor-3 spike: did NOT move at cap 1200.** Overall 159/470 = 0.3383 vs 0.3438 at cap 600 (88/256) — within noise. The spike is concentrated on Nightmare (101/163 = 0.6196 of Nightmare deaths are on floor 3), while Delver's floor-3 share fell to 0.0816 because Delver deaths spread over later floors at the longer cap. This confirms the integration §3 judgement: R-1's unlock stagger did not move the spike; the enemy-count jump 5 → 8 at floor 3 remains the prime suspect and the count-curve lever is still open for the next loop.

**The 1200 cap still binds the tail.** 33/504 runs stalled at the turn cap (20 Delver, 8 Wanderer, 5 Nightmare); 18 of them were on floors ≥ 19, including **2 stalled on floor 25** — runs that reached the final floor and ran out of turns. A win-rate measured at cap 1200 still partly measures the cap, not only the game. (6 stalls sat on floors 2–3 for the full 1200 turns — bot-policy stalls, recorded via `stalledStates`, 153 such detector firings across the sweep; not invalid transitions.)

**Death causes (470 deaths):** melee enemy 383 (81.5%), ranged enemy 57, trap 25, boss special 3, boss melee 2. No impossible-seed / frozen-encounter signal in the invalid-transition record (0).

**Plain answer to the task's two questions:** (a) the revised D-8.2 bands were **not met** at cap 1200 for Delver and Wanderer — only Nightmare met its band; (b) the floor-3 spike **did not move** at cap 1200 (0.3383 vs 0.3438 at cap 600).

## §4. Live Electron spot-check (Linux only, NEVER Windows proof)

Driver: `verify/mc-phase8-ws6-live.cjs` (CDP + real dispatched key events, WS-4 pattern; skilled bot from `verify/phase8-bot-policy.cjs` plays; the driver additionally bumps the merchant tile with a real arrow-key event because the bot treats the merchant tile as blocked). Electron **45.6.1** (`/home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron`, already on disk — no download), under `xvfb-run`. App dir: this worktree. Results: `verify/phase8-ws6-live/phase8-ws6-live-results.json`; screenshots in the same directory.

| Item | Observed |
|---|---|
| Attempt 1 — seed 80013, knight, Delver | Died floor 8, 448 turns, 112 kills, **8 elite kills**, 1 boss slain, 1281 gold earned. Death: "Slain by the Dusk Charger on floor 8 (Flooded Halls)" — legitimate melee death. No merchant encountered on this run. |
| Attempt 2 — seed 80051, acolyte, Delver | **Objectives met** at turn 143, floor 4: 27 kills, 3 elite kills, merchant opened. |
| Movement / combat | Worked throughout both attempts (bot played 448 + 143 real-input turns; floor 1 → 8 in attempt 1, floor 1 → 4 in attempt 2; boss floor 5 cleared in attempt 1 — `bossesSlain: 1`). |
| Elite kill pays bonus; HUD/log reflect it | Yes — 11 elite kills observed live. Examples: turn 29 floor 1, goldEarned 35 → 63 (delta 28), log "The Elite Skeleton drops a relic: Mossy Heart! (+25 gold)"; turn 88 floor 3, goldEarned 117 → 154 (delta 37), log "The Elite Slime drops a relic: Phantom Cloak! (+32 gold)". HUD gold matched game gold on every observation (e.g. 63 = 63, 154 = 154, 198 = 198). |
| Merchant opens | Yes — attempt 2, floor 3, turn 115: real arrow-key bump into the adjacent merchant tile opened the shop. Overlay showed "Wandering Merchant", "Your gold: 198", stock "1. Potion — 24 gold… 2. Iron Sword — 59 gold — Attack 7… 3. Mystery Relic — 70 gold…", Buy 1/2/3, Re-roll wares, Leave (M / Esc). `overlayHidden=false`. Closed with Escape; play continued. Screenshot: `verify/phase8-ws6-live/ws6-a2-merchant.png`. |
| Console errors / page exceptions | **0 page exceptions, 0 console errors** across both attempts. |
| Visual breakage | None seen. Screenshots inspected: floor 1, floor 3 (HUD, goal line, enemies with HP bars, torches, gold piles, DOWN stairs marker all render), merchant overlay, death screen ("You Died" with floor/kills/gold/turns tiles, seed/class/difficulty line, build summary incl. cursed relics, death recap, personal bests, New Run button). |

Checked and cleared (not a finding): attempt 1 showed gold 1267 vs goldEarned 1281 with goldSpent 0 — a 14-gold gap. This is the documented Crypt Thief steal mechanic (`src/combat/combat.js:358-360`: "The Crypt Thief snatches N gold!", 3–8 gold per steal), not an accounting defect; thieves unlock at floor 4 and attempt 1 reached floor 8.

## §5. Harness-anchor corrections — independently checked

**(a) WS-2 V4 now uses `enemyAtkMult` for the atk check.** Confirmed from live spawned bosses (probe `verify/mc-phase8-ws6-probe.cjs`, P10, 7 checks, all pass; base values read live from `ENEMY_TYPES.king` / `BOSS_TABLE`, mults read live from `getDifficulty`): Nightmare floor 5, seeds 11/22/33 — exactly 1 boss, The Bone King, **atk 7 = round(6 × 1.2), maxhp 65 = round(50 × 1.3)**; Nightmare floor 25, seeds 11/22/33 — exactly 1 boss, The Crypt Sovereign, **atk 16 = round(13 × 1.2), maxhp 260 = round(200 × 1.3)**. Delver control (floor 5, seed 11): atk 5 = round(6 × 0.8), maxhp 40 = round(50 × 0.8). The scaling path is `applyDifficultyToEnemy` (`src/core/difficulty.js:82-88`, applied to every boss at `src/dungeon/generation.js:231`). The old harness conflation (atk from `enemyHpMult`) would have expected 8 / 17 — the correction is genuine.

**(b) Phase-4 E4 now asserts `relicsFound === foundBeforeE4 + 1`.** Confirmed the E3 elite grant genuinely bumps `relicsFound` (probe P11–P17, own seed 5150, own elite type 'bat' — different from the phase-4 harness's 2001/skeleton): elite kill → relics 0 → 1, `relicsFound` 0 → 1 (exactly +1), `eliteKills` 1; ground vault pickup → `relicsFound` 1 → 2 (exactly +1 more); 10-grant loop → `relicsFound` delta == grants made (10), `cursedRelicsFound` delta == cursed grants (2). The F-2 fix works; E4's new assertion measures the pickup, not the bug.

## §6. Findings

**F-WS6-1 — Revised D-8.2 bands NOT met at cap 1200 (Delver, Wanderer).**
Severity: significant (measurement-target miss; explicitly NOT a pass/fail gate for humans per `PHASE8-INTEGRATION.md` §4 and the task brief — hence this report's verdict is PASS WITH FINDINGS, not FAIL).
Evidence: `verify/mc-phase8-ws6-cap1200.log` — Delver 1/168 = 0.60% vs 10–25% target; Wanderer 0/168 = 0.00% vs 3–10% target. Nightmare 0/168 is inside its 0–5% band. The higher cap did lift mean floors on the same seeds (Delver 7.73 → 9.01, Wanderer 4.96 → 5.23, Nightmare unchanged at 3.22 — §3) but did not move the skilled bot into the revised bands. Counterweight, stated plainly: the skilled bot is a floor metric, not a human proxy — it never shops, has no relic/consumable strategy, and fights head-on; live Delver wins exist (WS-4 3/3 deepest seeds at 2500 turns) and this sweep itself produced the first skilled-bot win (seed 35, acolyte, Delver, 1165 turns). No retune is recommended on this evidence alone beyond the already-identified next levers (see F-WS6-2/3).

**F-WS6-2 — Floor-3 death spike unchanged at cap 1200.**
Severity: minor (known-open item from integration §3; confirmed, not newly discovered).
Evidence: overall floor-3 share 159/470 = 0.3383 at cap 1200 vs 88/256 = 0.3438 at cap 600; Nightmare floor-3 share 101/163 = 0.6196. R-1 did not move it. Next lever (count curve 5 → 6 → 8) remains for the next loop, as the integration doc already records.

**F-WS6-3 — The 1200-turn cap still truncates deep runs (observation).**
Severity: minor (measurement artefact, not a game defect).
Evidence: 33/504 runs stalled at the cap; 18 on floors ≥ 19, including 2 on floor 25. Any future win-rate measurement that wants to stop measuring the cap needs a higher cap or a per-floor turn budget; the 600-turn cap in the integration harness is kept for paired comparability and is correctly labelled a floor metric.

**Non-findings (checked, cleared):** phase-4 A1/A2 are the documented spent 33-module load-order anchors (tree loads 40) — expected, not a regression. The 14-gold gap in live attempt 1 is the Crypt Thief steal mechanic (see §4). No console errors, no page exceptions, no visual breakage in the live spot check.

## §7. Verdict

**PASS WITH FINDINGS** (F-WS6-1, F-WS6-2, F-WS6-3 above).

No FAIL criterion from the task brief is met: the integration harness is green (20/20), WS-2 is 10,000/10,000, WS-5 is 83/83, phase-4 fails only on the known A1/A2 anchors, all retune values are live from game state, and the cap-1200 sweep executed cleanly (504/504 runs, 0 exceptions, 0 invalid transitions). The revised D-8.2 bands were **not** met at cap 1200 for Delver (0.60% vs 10–25%) and Wanderer (0% vs 3–10%); Nightmare met its band (0% within 0–5%). The floor-3 spike **did not move** at cap 1200 (0.3383 vs 0.3438 at cap 600). Phase 8 is verified as integrated; the balance targets remain open for the next loop.

## §8. Files, commands, reproducibility

Worktree: `~/workspace/dungeon-crawler-worktrees/mc-phase8-ws6` @ `20648a4`, clean except the untracked verification files below (nothing committed, nothing pushed, no game file touched; the `mc-phase8` and `mc-phase7` worktrees were not touched).

- This report: `docs/release/PHASE8-WS6-VERIFICATION.md` (in this worktree, uncommitted).
- Cap-1200 harness: `tests/harness/mc-phase8-ws6-cap1200.cjs` (policy byte-identical to integration §D; verified by scripted diff).
- Independent probe (retune + anchors 4a/4b): `verify/mc-phase8-ws6-probe.cjs` — 23/23 PASS.
- Live spot-check driver + results + 7 screenshots: `verify/mc-phase8-ws6-live.cjs`, `verify/phase8-ws6-live/phase8-ws6-live-results.json`, `verify/phase8-ws6-live/*.png`.
- Re-run logs: `verify/mc-phase8-ws6-{integration,ws2,ws5,phase7,baseline,phase1,phase4,cap1200}.log`, chain log `verify/mc-phase8-ws6-chain.log`, cap-1200 results JSON `verify/mc-phase8-ws6-cap1200-results.json`.

Commands run (all in the WS-6 worktree unless noted):
- `git worktree add ~/workspace/dungeon-crawler-worktrees/mc-phase8-ws6 20648a4`
- Sequential re-run chain (`/tmp/ws6-run.sh`): `node tests/harness/mc-phase8-integration.cjs`, `mc-phase8-ws2.cjs`, `mc-phase8-ws5.cjs`, `mc-phase7-integration.cjs`, `mc-baseline.cjs`, `mc-phase1-defects.cjs`, `mc-phase4-integration.cjs`, `mc-phase8-ws6-cap1200.cjs`
- `node verify/mc-phase8-ws6-probe.cjs` (23/23 PASS)
- `node verify/mc-phase8-ws6-live.cjs --app-dir . --port 9343 --out verify/phase8-ws6-live` (Electron 45.6.1, xvfb-run; objectives met, exit 0)

Not run (per the brief): the full 44-harness `run-suite.sh` (already done by the coordinator; base comparison in `verify/mc-phase8-suite-out*.txt` on `mc-phase8`). No Windows execution exists or is claimed.

