# Phase 8 WS-1 — competent-bot driver reproduction (2026-12-05)

The competent-bot driver (`bot-measure.cjs` v4, recovered at
`~/workspace/demo-windows-20261127/dungeon-crawler/verification/`) was
re-run against the ORIGINAL revision — the only valid re-run, since a
verbatim re-run against the current 25-floor code is invalid (see
`BALANCE-REPORT.md` §1 and harness `tests/harness/mc-phase8-ws1.cjs` §C).

## How it was run

- Driver: `~/workspace/demo-windows-20261127/dungeon-crawler/verification/bot-measure.cjs`
  (v4 final, unmodified).
- Game: `~/workspace/demo-windows-20261127/dungeon-crawler/app/index.html`,
  md5 `2ca0f60c368fd686684c251b7706a86f` re-verified immediately before the run
  — byte-for-byte identical to main `00d94248:app/index.html` and to the file
  measured on 2026-11-30.
- Electron: official 45.5.0 Linux build (`~/.cache/electron/…/electron-v45.5.0-linux-x64.zip`,
  extracted to `/tmp/electron-45.5.0` for this run; `--version` reports v45.5.0),
  under `xvfb-run`, CDP port 9333, `--no-sandbox`.
- Command: `node bot-measure.cjs /tmp/electron-45.5.0/electron
  /home/hatch/workspace/demo-windows-20261127/dungeon-crawler 9333
  /tmp/mc-phase8-ws1-repro-out 6 1`
- Runs: 6 fresh attempts, runs 1–6. No seeds exist (pre-G02 `Math.random`
  game), so these are fresh random runs, not replays of the 2026-11-30 runs.
- Raw driver output (log + JSON as written by the driver) was copied to
  `bot-runs-repro-20261205.json` in this directory. $0 spent.

## Results — 5 wins / 6 attempts (83.3%), 6/6 valid outcomes

| Run | Outcome | Died on | Kills | Turns | HP at end | Weapon ATK | Potions | Death cause |
|-----|---------|---------|-------|-------|-----------|------------|---------|-------------|
| 1 | won | — | 29 | 340 | 24 | 14 | 2 | — |
| 2 | won | — | 29 | 377 | 14 | 14 | 0 | — |
| 3 | won | — | 29 | 420 | 9 | 14 | 0 | — |
| 4 | dead | F4 | 21 | 269 | 0 | 11 | 0 | melee — Slime |
| 5 | won | — | 27 | 290 | 19 | 14 | 2 | — |
| 6 | won | — | 28 | 424 | 23 | 14 | 1 | — |

No timeout / stuck / bot-stalled outcomes. Mean run length 353 turns
(2026-11-30 valid-run mean was 370). The single death repeats the known
pattern: floor 4, melee, 0 potions left.

## What this proves — and what it does not

- The driver still wins on its own revision at a comparable rate: 5/6 here
  vs 21/30 (70.0%) on 2026-11-30. With n=6 the difference is noise
  (one fewer win would be 4/6 = 66.7%); no rate is asserted from 6 runs.
  The driver is not broken, the file is not corrupted, and the 21/30 was
  not a one-off fluke of a dead driver.
- It does NOT reproduce the 21/30 exactly: no seeds exist, so no run can
  be replayed. Only the distribution is reproducible.
- It does NOT transfer to the current code: the driver is bound to the
  5-floor game (see §C of the harness). The proper re-measurement vehicle
  for the current 25-floor game is WS-3's seeded sims (D-8.8 skilled policy).
