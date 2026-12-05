# Phase 8 WS-4 — Live input-driven attempts (LIVE-INPUT measurements)

Driver: `verify/drive-phase8-100.cjs` · mode `targeted` · policy: skilled-bot (BFS stair-seeking + attack adjacent incl. bosses + drink <=35% HP)

| Field | Value |
|---|---|
| Game version | 1.0.0 |
| Revision | 8325a489ece05b5acd2e8bd58ce21dc4f3977090 |
| Electron | /home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron (45.6.1) — Linux Electron (NOT Windows proof) |
| Turn cap | 2500 (D-8.9 justification: a 25-floor win needs far more than the 600-turn sim cap; runs ending at the cap are STALLED) |
| Time cap / attempt | 600000 ms |
| Step delay | 20 ms between real key events |
| Started | 2026-12-05T00:38:43.289Z |
| Finished | 2026-12-05T00:50:10.102Z |
| Page exceptions | 0 |

> These are LIVE-INPUT measurements only (real key/mouse events into the real Electron game). They are NEVER merged with the seeded-sim numbers (WS-3) or the historical statistics (D-8.1).

## Aggregate — overall

| attempts | wins | deaths | stalled | setup-failed | win rate | mean floors | mean turns | mean dmg dealt | mean dmg taken | mean kills |
|---|---|---|---|---|---|---|---|---|---|---|
| 6 | 3 | 3 | 0 | 0 | 50.0% | 13.5 | 1126.3 | 26966 | 3204.3 | 435.2 |

Death causes (overall): {"combat":3}

## Aggregate — per difficulty

| difficulty | attempts | wins | deaths | stalled | win rate | mean floors | mean turns |
|---|---|---|---|---|---|---|---|
| delver | 3 | 3 | 0 | 0 | 100.0% | 25 | 2204.7 |
| nightmare | 3 | 0 | 3 | 0 | 0.0% | 2 | 48 |

## Aggregate — per class

| class | attempts | wins | deaths | stalled | win rate | mean floors | mean turns |
|---|---|---|---|---|---|---|---|
| acolyte | 2 | 2 | 0 | 0 | 100.0% | 25 | 2238 |
| knight | 3 | 1 | 2 | 0 | 33.3% | 9.7 | 745 |
| rogue | 1 | 0 | 1 | 0 | 0.0% | 2 | 47 |

## Aggregate — per difficulty × class cell

| cell | attempts | wins | deaths | stalled | win rate | mean floors | mean turns | death causes |
|---|---|---|---|---|---|---|---|---|
| delver / acolyte | 2 | 2 | 0 | 0 | 100.0% | 25 | 2238 | {} |
| delver / knight | 1 | 1 | 0 | 0 | 100.0% | 25 | 2138 | {} |
| nightmare / knight | 2 | 0 | 2 | 0 | 0.0% | 2 | 48.5 | {"combat":2} |
| nightmare / rogue | 1 | 0 | 1 | 0 | 0.0% | 2 | 47 | {"combat":1} |

## Targeted restart probes

- after attempt 4: {"afterAttempt":4,"restartOk":true,"newSeed":1526762121,"prevSeed":80057,"state":"playing","turns":0,"floor":1}
- after attempt 5: {"afterAttempt":5,"restartOk":true,"newSeed":859527280,"prevSeed":80046,"state":"playing","turns":0,"floor":1}
- after attempt 6: {"afterAttempt":6,"restartOk":true,"newSeed":2571905540,"prevSeed":80033,"state":"playing","turns":0,"floor":1}

## Per-attempt table

| # | seed | difficulty | class | outcome | floors | turns | kills | dmg dealt | dmg taken | potions | gold | weapon | relics | death cause | killer | stall reason | duration s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 80013 | delver | knight | won | 25 | 2138 | 848 | 53712 | 6074 | 2 | 20141 | Eternal Kingsbane | bears-endurance,heavy-crown,soul-siphon,greed-idol,leech-charm,brittle-charm,moonwater,fortunes-favor |  |  |  | 216 |
| 2 | 80051 | delver | acolyte | won | 25 | 2260 | 871 | 53292 | 6509 | 4 | 19899 | Storm Reaper | blood-pact,sharp-edge,greed-idol,greed-idol,saints-bandage,shadow-veil,soul-siphon,leech-charm |  |  |  | 224 |
| 3 | 80063 | delver | acolyte | won | 25 | 2216 | 869 | 54512 | 6399 | 8 | 19727 | Soulrender | misers-purse,dragons-hoard,titan-grip,giants-belt,phantom-cloak,saints-bandage,ember-heart,heavy-crown |  |  |  | 217 |
| 4 | 80057 | nightmare | knight | dead | 2 | 59 | 4 | 69 | 93 | 3 | 31 | Rusty Sword |  | combat | Dusk Charger |  | 10 |
| 5 | 80046 | nightmare | rogue | dead | 2 | 47 | 12 | 121 | 62 | 1 | 110 | Chipped Dagger | ember-heart | combat | Dusk Charger |  | 9 |
| 6 | 80033 | nightmare | knight | dead | 2 | 38 | 7 | 90 | 89 | 3 | 52 | Rusty Sword |  | combat | Dusk Charger |  | 8 |

## Notes

- Turn cap 2500: runs ending at the cap are STALLED (D-8.9).
- Stalled states and invalid transitions are recorded per attempt in phase8-ws4-attempts.json.
- Setup-failed attempts (seed/class/difficulty could not be established via real input) are counted separately and never counted as wins, deaths, or stalls.
