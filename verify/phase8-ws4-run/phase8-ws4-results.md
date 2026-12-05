# Phase 8 WS-4 — Live input-driven attempts (LIVE-INPUT measurements)

Driver: `verify/drive-phase8-100.cjs` · mode `full` · policy: skilled-bot (BFS stair-seeking + attack adjacent incl. bosses + drink <=35% HP)

| Field | Value |
|---|---|
| Game version | 1.0.0 |
| Revision | 31286b302a5bff3c654a5f931a536093177abf2b |
| Electron | /home/hatch/workspace/penguin-peaks-audit/repo/node_modules/electron/dist/electron (45.6.1) — Linux Electron (NOT Windows proof) |
| Turn cap | 1200 (D-8.9 justification: a 25-floor win needs far more than the 600-turn sim cap; runs ending at the cap are STALLED) |
| Time cap / attempt | 300000 ms |
| Step delay | 20 ms between real key events |
| Started | 2026-12-04T23:00:55.701Z |
| Finished | 2026-12-05T00:38:11.302Z |
| Page exceptions | 0 |

> These are LIVE-INPUT measurements only (real key/mouse events into the real Electron game). They are NEVER merged with the seeded-sim numbers (WS-3) or the historical statistics (D-8.1).

## Aggregate — overall

| attempts | wins | deaths | stalled | setup-failed | win rate | mean floors | mean turns | mean dmg dealt | mean dmg taken | mean kills |
|---|---|---|---|---|---|---|---|---|---|---|
| 100 | 0 | 81 | 19 | 0 | 0.0% | 7.1 | 440.8 | 3609.6 | 737.2 | 118 |

Death causes (overall): {"combat":73,"trap":8}

## Aggregate — per difficulty

| difficulty | attempts | wins | deaths | stalled | win rate | mean floors | mean turns |
|---|---|---|---|---|---|---|---|
| delver | 36 | 0 | 23 | 13 | 0.0% | 10.1 | 672.5 |
| nightmare | 32 | 0 | 31 | 1 | 0.0% | 3.6 | 178.7 |
| wanderer | 32 | 0 | 27 | 5 | 0.0% | 7.1 | 442.4 |

## Aggregate — per class

| class | attempts | wins | deaths | stalled | win rate | mean floors | mean turns |
|---|---|---|---|---|---|---|---|
| acolyte | 25 | 0 | 18 | 7 | 0.0% | 8.8 | 587.3 |
| knight | 25 | 0 | 21 | 4 | 0.0% | 6.1 | 355 |
| ranger | 25 | 0 | 21 | 4 | 0.0% | 7.9 | 493.8 |
| rogue | 25 | 0 | 21 | 4 | 0.0% | 5.4 | 327.3 |

## Aggregate — per difficulty × class cell

| cell | attempts | wins | deaths | stalled | win rate | mean floors | mean turns | death causes |
|---|---|---|---|---|---|---|---|---|
| delver / acolyte | 9 | 0 | 4 | 5 | 0.0% | 12.4 | 910.6 | {"combat":3,"trap":1} |
| delver / knight | 9 | 0 | 5 | 4 | 0.0% | 9.7 | 628 | {"combat":5} |
| delver / ranger | 9 | 0 | 7 | 2 | 0.0% | 10.1 | 636.2 | {"combat":6,"trap":1} |
| delver / rogue | 9 | 0 | 7 | 2 | 0.0% | 8 | 515.1 | {"combat":3,"trap":4} |
| nightmare / acolyte | 8 | 0 | 7 | 1 | 0.0% | 4.9 | 279 | {"combat":7} |
| nightmare / knight | 8 | 0 | 8 | 0 | 0.0% | 2.4 | 80.8 | {"combat":7,"trap":1} |
| nightmare / ranger | 8 | 0 | 8 | 0 | 0.0% | 4.8 | 277.9 | {"combat":8} |
| nightmare / rogue | 8 | 0 | 8 | 0 | 0.0% | 2.5 | 77.3 | {"combat":8} |
| wanderer / acolyte | 8 | 0 | 7 | 1 | 0.0% | 8.6 | 532 | {"combat":7} |
| wanderer / knight | 8 | 0 | 8 | 0 | 0.0% | 5.9 | 322 | {"combat":7,"trap":1} |
| wanderer / ranger | 8 | 0 | 6 | 2 | 0.0% | 8.5 | 549.5 | {"combat":6} |
| wanderer / rogue | 8 | 0 | 6 | 2 | 0.0% | 5.5 | 366 | {"combat":6} |

## Per-attempt table

| # | seed | difficulty | class | outcome | floors | turns | kills | dmg dealt | dmg taken | potions | gold | weapon | relics | death cause | killer | stall reason | duration s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 80001 | delver | knight | stalled | 16 | 1117 | 379 | 14714 | 1821 | 24 | 6819 | Bloodmoon Blade | sharp-edge,heart-vessel,swift-boots,blood-pact,leech-charm,keen-eye,bears-endurance,alchemists-flask |  |  | time-cap-ms | 300 |
| 2 | 80002 | delver | rogue | dead | 6 | 258 | 57 | 924 | 372 | 18 | 531 | Chipped Dagger | bears-endurance,giants-belt,windstep,golden-chalice,mossy-heart,leech-charm | combat | Slime |  | 80 |
| 3 | 80003 | delver | acolyte | dead | 3 | 147 | 16 | 432 | 194 | 5 | 132 | Oak Club | saints-bandage | combat | Slime |  | 39 |
| 4 | 80004 | delver | ranger | dead | 8 | 457 | 110 | 2223 | 521 | 19 | 1015 | Hunter's Bow | giants-belt,sharp-edge,iron-spikes,saints-bandage,vampiric-fang,phantom-cloak,leech-charm,swift-boots | combat | Brood Slime |  | 129 |
| 5 | 80005 | wanderer | knight | dead | 4 | 117 | 20 | 388 | 169 | 8 | 255 | Rusty Sword | titan-grip,giants-belt | combat | Elite Brood Slime |  | 46 |
| 6 | 80006 | wanderer | rogue | stalled | 10 | 799 | 162 | 4359 | 1113 | 19 | 3334 | Chipped Dagger | brittle-charm,executioners-mask,shadow-veil,titan-grip,soul-siphon,heavy-crown,ember-heart,windstep |  |  | bot-no-progress | 193 |
| 7 | 80007 | wanderer | acolyte | dead | 7 | 319 | 71 | 1575 | 736 | 16 | 898 | Knight's Blade | heavy-crown,whetstone,lucky-coin,ember-heart,giants-belt,golden-chalice,alchemists-flask,keen-eye | combat | Hollow Wraith |  | 71 |
| 8 | 80008 | wanderer | ranger | dead | 14 | 1067 | 301 | 11347 | 3506 | 34 | 4722 | Vampire Fang | golden-chalice,ember-heart,vampiric-fang,misers-purse,heavy-crown,titan-grip,saints-bandage,thornmail | combat | Crypt Archer |  | 233 |
| 9 | 80009 | nightmare | knight | dead | 3 | 146 | 21 | 288 | 153 | 7 | 171 | Rusty Sword |  | combat | Crypt Rat |  | 36 |
| 10 | 80010 | nightmare | rogue | dead | 3 | 71 | 12 | 175 | 79 | 3 | 127 | Chipped Dagger |  | combat | Crypt Thief |  | 19 |
| 11 | 80011 | nightmare | acolyte | dead | 4 | 176 | 38 | 468 | 315 | 7 | 397 | Oak Club | alchemists-flask,lucky-coin | combat | Dusk Charger |  | 37 |
| 12 | 80012 | nightmare | ranger | dead | 8 | 583 | 139 | 3663 | 588 | 30 | 1530 | Kingsbane | soul-siphon,executioners-mask,bramble-vest,vampiric-fang,blood-pact,sharp-edge,leech-charm,titan-grip | combat | Aegis Wight |  | 116 |
| 13 | 80013 | delver | knight | stalled | 17 | 1200 | 414 | 16900 | 2045 | 2 | 7742 | Bloodmoon Blade | dragons-hoard,ember-heart,golden-chalice,herbalists-kit,whetstone,heavy-crown,giants-belt,alchemists-flask |  |  | turn-cap-1200 | 243 |
| 14 | 80014 | delver | rogue | dead | 7 | 339 | 88 | 1747 | 309 | 19 | 944 | Chipped Dagger | titan-grip,herbalists-kit,blood-pact,spiked-buckler,greed-idol,sharp-edge,thornmail | trap | Poison Trap |  | 67 |
| 15 | 80015 | delver | acolyte | dead | 11 | 702 | 186 | 4191 | 1037 | 11 | 2671 | Grave Mace | brittle-charm,fortunes-favor,spiked-buckler,heavy-crown,lucky-coin,alchemists-flask,dragons-hoard,giants-belt | combat | Slime Mite |  | 139 |
| 16 | 80016 | delver | ranger | dead | 4 | 125 | 33 | 426 | 129 | 5 | 269 | Hunter's Bow | herbalists-kit,giants-belt | combat | Elite Dusk Charger |  | 29 |
| 17 | 80017 | wanderer | knight | dead | 4 | 163 | 29 | 548 | 229 | 10 | 293 | Rusty Sword | executioners-mask,blood-pact,brittle-charm,ember-heart,bears-endurance | combat | Dusk Charger |  | 32 |
| 18 | 80018 | wanderer | rogue | dead | 3 | 121 | 14 | 209 | 97 | 4 | 100 | Chipped Dagger |  | combat | Elite Slime |  | 29 |
| 19 | 80019 | wanderer | acolyte | dead | 5 | 227 | 43 | 620 | 287 | 6 | 800 | Knight's Blade | heavy-crown,greed-idol,fortunes-favor,brittle-charm | combat | Skeleton |  | 46 |
| 20 | 80020 | wanderer | ranger | stalled | 16 | 1200 | 389 | 13948 | 2762 | 16 | 4564 | Storm Reaper | iron-spikes,executioners-mask,shadow-veil,saints-bandage,windstep,herbalists-kit,ember-heart,heart-vessel |  |  | turn-cap-1200 | 239 |
| 21 | 80021 | nightmare | knight | dead | 2 | 63 | 9 | 125 | 75 | 2 | 65 | Rusty Sword |  | combat | Skeleton |  | 21 |
| 22 | 80022 | nightmare | rogue | dead | 2 | 44 | 6 | 94 | 61 | 2 | 45 | Chipped Dagger |  | combat | Skeleton |  | 16 |
| 23 | 80023 | nightmare | acolyte | dead | 4 | 210 | 36 | 445 | 324 | 10 | 359 | Oak Club | keen-eye | combat | Crypt Archer |  | 42 |
| 24 | 80024 | nightmare | ranger | dead | 3 | 86 | 12 | 193 | 46 | 1 | 105 | Hunter's Bow |  | combat | Skeleton |  | 20 |
| 25 | 80025 | delver | knight | dead | 6 | 285 | 56 | 885 | 267 | 8 | 518 | Vampire Fang | keen-eye,ember-heart,executioners-mask,greed-idol | combat | Crypt Thief |  | 55 |
| 26 | 80026 | delver | rogue | dead | 3 | 120 | 14 | 165 | 109 | 5 | 107 | Chipped Dagger |  | combat | Moss Acolyte |  | 29 |
| 27 | 80027 | delver | acolyte | dead | 11 | 771 | 218 | 5916 | 1109 | 3 | 3915 | Vampire Fang | heart-vessel,fortunes-favor,greed-idol,brittle-charm,phantom-cloak,bramble-vest,dragons-hoard,blood-pact | trap | Spike Trap |  | 127 |
| 28 | 80028 | delver | ranger | stalled | 14 | 1200 | 347 | 10464 | 2049 | 32 | 6742 | Doomhammer | whetstone,keen-eye,greed-idol,soul-siphon,moonwater,bramble-vest,phantom-cloak,vampiric-fang |  |  | turn-cap-1200 | 121 |
| 29 | 80029 | wanderer | knight | dead | 3 | 102 | 12 | 196 | 106 | 4 | 92 | Rusty Sword | greed-idol | combat | Elite Skeleton |  | 13 |
| 30 | 80030 | wanderer | rogue | dead | 4 | 205 | 31 | 392 | 194 | 8 | 135 | Chipped Dagger | moonwater | combat | Crypt Thief |  | 23 |
| 31 | 80031 | wanderer | acolyte | dead | 8 | 439 | 94 | 1108 | 796 | 16 | 1199 | Oak Club | bramble-vest,heavy-crown,windstep,moonwater,lucky-coin,misers-purse,shadow-veil,executioners-mask | combat | Elite Crypt Rat |  | 46 |
| 32 | 80032 | wanderer | ranger | stalled | 16 | 1200 | 388 | 14747 | 1919 | 10 | 7274 | Storm Reaper | blood-pact,alchemists-flask,giants-belt,keen-eye,greed-idol,shadow-veil,bears-endurance,assassins-hood |  |  | turn-cap-1200 | 116 |
| 33 | 80033 | nightmare | knight | dead | 2 | 38 | 7 | 90 | 89 | 3 | 52 | Rusty Sword |  | combat | Dusk Charger |  | 8 |
| 34 | 80034 | nightmare | rogue | dead | 3 | 103 | 18 | 251 | 74 | 2 | 167 | Chipped Dagger | ember-heart | combat | Skeleton |  | 14 |
| 35 | 80035 | nightmare | acolyte | stalled | 3 | 336 | 32 | 453 | 177 | 3 | 349 | Oak Club | blood-pact,giants-belt,soul-siphon |  |  | bot-no-progress | 34 |
| 36 | 80036 | nightmare | ranger | dead | 14 | 1088 | 305 | 11309 | 2790 | 21 | 4309 | Grave Mace | executioners-mask,assassins-hood,iron-spikes,shadow-veil,thornmail,dragons-hoard,moonwater,alchemists-flask | combat | Elite Dusk Charger |  | 107 |
| 37 | 80037 | delver | knight | stalled | 16 | 1200 | 365 | 14933 | 2014 | 10 | 5875 | Floodcaller Spear | heart-vessel,golden-chalice,moonwater,giants-belt,giants-belt,spiked-buckler,mossy-heart,lucky-coin |  |  | turn-cap-1200 | 114 |
| 38 | 80038 | delver | rogue | dead | 5 | 258 | 48 | 578 | 241 | 6 | 564 | Chipped Dagger | vampiric-fang,leech-charm,herbalists-kit,golden-chalice,misers-purse,moonwater,brittle-charm | trap | Dart Trap |  | 28 |
| 39 | 80039 | delver | acolyte | stalled | 14 | 1200 | 378 | 6244 | 2957 | 21 | 6343 | Oak Club | titan-grip,crimson-thirst,windstep,dragons-hoard,alchemists-flask,phantom-cloak,fortunes-favor,assassins-hood |  |  | turn-cap-1200 | 115 |
| 40 | 80040 | delver | ranger | dead | 6 | 191 | 46 | 889 | 188 | 9 | 499 | Rune Sword | heavy-crown,titan-grip,golden-chalice | combat | Aegis Wight |  | 17 |
| 41 | 80041 | wanderer | knight | dead | 8 | 509 | 117 | 3094 | 643 | 27 | 1777 | Rune Sword | lucky-coin,bears-endurance,assassins-hood,vampiric-fang,dragons-hoard,whetstone,executioners-mask,blood-pact | combat | Slime |  | 38 |
| 42 | 80042 | wanderer | rogue | dead | 3 | 100 | 16 | 203 | 90 | 3 | 101 | Chipped Dagger | heavy-crown | combat | Skeleton |  | 11 |
| 43 | 80043 | wanderer | acolyte | dead | 11 | 696 | 189 | 4651 | 1157 | 14 | 2787 | Kingsbane | thornmail,brittle-charm,swift-boots,blood-pact,assassins-hood,heavy-crown,crimson-thirst,golden-chalice | combat | Ember Imp |  | 55 |
| 44 | 80044 | wanderer | ranger | dead | 5 | 250 | 50 | 907 | 175 | 9 | 492 | Hunter's Bow | windstep,assassins-hood,greed-idol,giants-belt,golden-chalice | combat | Elite Slime |  | 29 |
| 45 | 80045 | nightmare | knight | dead | 3 | 103 | 16 | 326 | 89 | 3 | 171 | Hunter's Bow | assassins-hood | combat | Dusk Charger |  | 12 |
| 46 | 80046 | nightmare | rogue | dead | 2 | 47 | 12 | 121 | 62 | 1 | 110 | Chipped Dagger | ember-heart | combat | Dusk Charger |  | 8 |
| 47 | 80047 | nightmare | acolyte | dead | 3 | 85 | 15 | 179 | 158 | 4 | 246 | Oak Club | dragons-hoard | combat | Elite Crypt Rat |  | 11 |
| 48 | 80048 | nightmare | ranger | dead | 2 | 49 | 7 | 154 | 48 | 1 | 76 | Hunter's Bow |  | combat | Slime |  | 8 |
| 49 | 80049 | delver | knight | dead | 3 | 150 | 21 | 288 | 105 | 3 | 175 | Vampire Fang | dragons-hoard | combat | Elite Slime |  | 17 |
| 50 | 80050 | delver | rogue | dead | 9 | 505 | 132 | 3322 | 637 | 22 | 2174 | Rune Sword | bramble-vest,golden-chalice,bears-endurance,heavy-crown,moonwater,phantom-cloak,dragons-hoard,misers-purse | combat | Aegis Wight |  | 40 |
| 51 | 80051 | delver | acolyte | stalled | 17 | 1200 | 419 | 18618 | 2394 | 4 | 8093 | Storm Reaper | golden-chalice,keen-eye,herbalists-kit,whetstone,saints-bandage,heavy-crown,brittle-charm,soul-siphon |  |  | turn-cap-1200 | 86 |
| 52 | 80052 | delver | ranger | dead | 8 | 423 | 105 | 1762 | 542 | 23 | 1020 | Hunter's Bow | whetstone,spiked-buckler,herbalists-kit,greed-idol,executioners-mask,heavy-crown,thornmail | combat | Aegis Wight |  | 70 |
| 53 | 80053 | wanderer | knight | dead | 3 | 107 | 19 | 222 | 151 | 6 | 211 | Rusty Sword | windstep,bears-endurance | combat | Slime |  | 25 |
| 54 | 80054 | wanderer | rogue | stalled | 13 | 1200 | 252 | 7804 | 2496 | 35 | 3190 | Storm Reaper | mossy-heart,alchemists-flask,moonwater,assassins-hood,phantom-cloak,leech-charm,brittle-charm,thornmail |  |  | turn-cap-1200 | 185 |
| 55 | 80055 | wanderer | acolyte | dead | 8 | 647 | 113 | 2380 | 1071 | 22 | 1613 | Hunter's Bow | shadow-veil,phantom-cloak,keen-eye,heart-vessel,ember-heart,fortunes-favor,dragons-hoard,whetstone | combat | Aegis Wight |  | 48 |
| 56 | 80056 | wanderer | ranger | dead | 3 | 132 | 18 | 297 | 149 | 6 | 152 | Hunter's Bow | keen-eye,ember-heart,heart-vessel | combat | Elite Crypt Thief |  | 8 |
| 57 | 80057 | nightmare | knight | dead | 2 | 59 | 4 | 69 | 93 | 3 | 31 | Rusty Sword |  | combat | Dusk Charger |  | 6 |
| 58 | 80058 | nightmare | rogue | dead | 3 | 143 | 20 | 320 | 114 | 5 | 152 | Chipped Dagger |  | combat | Dusk Charger |  | 9 |
| 59 | 80059 | nightmare | acolyte | dead | 4 | 142 | 23 | 298 | 283 | 9 | 266 | Hunter's Bow | ember-heart,fortunes-favor | combat | Brood Slime |  | 9 |
| 60 | 80060 | nightmare | ranger | dead | 3 | 128 | 23 | 408 | 102 | 4 | 249 | Hunter's Bow | lucky-coin,bramble-vest | combat | Elite Dusk Charger |  | 11 |
| 61 | 80061 | delver | knight | dead | 4 | 192 | 31 | 347 | 229 | 11 | 268 | Rusty Sword | windstep,heavy-crown | combat | Slime |  | 11 |
| 62 | 80062 | delver | rogue | stalled | 14 | 1200 | 343 | 8016 | 3180 | 37 | 4550 | Chipped Dagger | mossy-heart,crimson-thirst,heart-vessel,giants-belt,heavy-crown,greed-idol,thornmail,windstep |  |  | turn-cap-1200 | 56 |
| 63 | 80063 | delver | acolyte | stalled | 17 | 1200 | 400 | 15356 | 2784 | 8 | 6172 | Kingsbane | shadow-veil,phantom-cloak,lucky-coin,assassins-hood,herbalists-kit,titan-grip,leech-charm,bears-endurance |  |  | turn-cap-1200 | 123 |
| 64 | 80064 | delver | ranger | dead | 17 | 1178 | 393 | 14765 | 2272 | 42 | 4884 | Rune Sword | leech-charm,alchemists-flask,lucky-coin,giants-belt,blood-pact,herbalists-kit,shadow-veil,keen-eye | combat | Slime Mite |  | 121 |
| 65 | 80065 | wanderer | knight | dead | 6 | 323 | 45 | 886 | 350 | 13 | 499 | Rusty Sword | phantom-cloak,giants-belt,alchemists-flask,vampiric-fang,brittle-charm,shadow-veil | combat | Brood Slime |  | 34 |
| 66 | 80066 | wanderer | rogue | dead | 4 | 175 | 32 | 440 | 229 | 8 | 330 | Chipped Dagger | soul-siphon,executioners-mask,mossy-heart,alchemists-flask | combat | Slime |  | 22 |
| 67 | 80067 | wanderer | acolyte | dead | 6 | 303 | 61 | 888 | 474 | 13 | 659 | Vampire Fang | greed-idol,bears-endurance,executioners-mask,shadow-veil | combat | Crypt Rat |  | 33 |
| 68 | 80068 | wanderer | ranger | dead | 6 | 248 | 42 | 787 | 357 | 12 | 597 | Vampire Fang | vampiric-fang,dragons-hoard,bramble-vest,ember-heart,fortunes-favor,keen-eye | combat | Crypt Rat |  | 28 |
| 69 | 80069 | nightmare | knight | dead | 3 | 112 | 26 | 293 | 175 | 6 | 270 | Rusty Sword | vampiric-fang | combat | Slime |  | 16 |
| 70 | 80070 | nightmare | rogue | dead | 2 | 38 | 6 | 71 | 47 | 1 | 35 | Chipped Dagger |  | combat | Dusk Charger |  | 9 |
| 71 | 80071 | nightmare | acolyte | dead | 4 | 187 | 25 | 438 | 202 | 3 | 305 | Vampire Fang | windstep,iron-spikes,fortunes-favor | combat | Dusk Charger |  | 22 |
| 72 | 80072 | nightmare | ranger | dead | 3 | 133 | 22 | 333 | 171 | 5 | 162 | Hunter's Bow | vampiric-fang,moonwater | combat | Elite Crypt Thief |  | 17 |
| 73 | 80073 | delver | knight | dead | 3 | 99 | 15 | 188 | 90 | 3 | 107 | Rusty Sword | brittle-charm | combat | Elite Crypt Thief |  | 14 |
| 74 | 80074 | delver | rogue | stalled | 14 | 1200 | 384 | 11907 | 1686 | 42 | 4519 | Doomhammer | keen-eye,thornmail,sharp-edge,spiked-buckler,golden-chalice,lucky-coin,dragons-hoard,titan-grip |  |  | turn-cap-1200 | 119 |
| 75 | 80075 | delver | acolyte | stalled | 16 | 1200 | 342 | 16078 | 1320 | 4 | 6012 | Doomhammer | leech-charm,shadow-veil,windstep,saints-bandage,fortunes-favor,phantom-cloak,titan-grip,heart-vessel |  |  | turn-cap-1200 | 117 |
| 76 | 80076 | delver | ranger | dead | 7 | 303 | 86 | 1720 | 222 | 12 | 1075 | Rune Sword | phantom-cloak,windstep,giants-belt,executioners-mask,fortunes-favor,greed-idol | combat | Elite Crypt Archer |  | 34 |
| 77 | 80077 | wanderer | knight | dead | 16 | 1113 | 376 | 16130 | 2200 | 16 | 4629 | Bloodmoon Blade | phantom-cloak,keen-eye,leech-charm,fortunes-favor,blood-pact,dragons-hoard,thornmail,giants-belt | trap | Spike Trap |  | 112 |
| 78 | 80078 | wanderer | rogue | dead | 4 | 202 | 43 | 586 | 149 | 6 | 344 | Chipped Dagger | brittle-charm,shadow-veil,alchemists-flask,ember-heart | combat | Brood Slime |  | 25 |
| 79 | 80079 | wanderer | acolyte | stalled | 16 | 1200 | 349 | 14589 | 2759 | 7 | 3839 | Storm Reaper | keen-eye,spiked-buckler,dragons-hoard,mossy-heart,windstep,leech-charm,giants-belt,vampiric-fang |  |  | turn-cap-1200 | 117 |
| 80 | 80080 | wanderer | ranger | dead | 2 | 60 | 11 | 157 | 46 | 1 | 56 | Hunter's Bow |  | combat | Elite Slime |  | 10 |
| 81 | 80081 | nightmare | knight | dead | 2 | 68 | 12 | 144 | 106 | 4 | 101 | Rusty Sword |  | combat | Crypt Rat |  | 11 |
| 82 | 80082 | nightmare | rogue | dead | 2 | 51 | 5 | 96 | 61 | 2 | 86 | Chipped Dagger | shadow-veil | combat | Crypt Rat |  | 10 |
| 83 | 80083 | nightmare | acolyte | dead | 12 | 853 | 228 | 7343 | 1987 | 7 | 2741 | Grave Mace | windstep,herbalists-kit,keen-eye,moonwater,swift-boots,executioners-mask,leech-charm,fortunes-favor | combat | Dusk Charger |  | 83 |
| 84 | 80084 | nightmare | ranger | dead | 2 | 52 | 6 | 115 | 62 | 2 | 62 | Hunter's Bow |  | combat | Slime |  | 10 |
| 85 | 80085 | delver | knight | dead | 6 | 209 | 37 | 588 | 227 | 7 | 410 | Rusty Sword | herbalists-kit,keen-eye,executioners-mask,spiked-buckler,lucky-coin,bears-endurance,swift-boots | combat | Elite Dusk Charger |  | 23 |
| 86 | 80086 | delver | rogue | dead | 6 | 281 | 62 | 920 | 270 | 10 | 619 | Chipped Dagger | iron-spikes,vampiric-fang,brittle-charm,whetstone,fortunes-favor,heart-vessel | trap | Poison Trap |  | 31 |
| 87 | 80087 | delver | acolyte | stalled | 14 | 1200 | 431 | 13417 | 2025 | 8 | 7975 | Storm Reaper | moonwater,blood-pact,brittle-charm,shadow-veil,titan-grip,dragons-hoard,giants-belt,spiked-buckler |  |  | turn-cap-1200 | 118 |
| 88 | 80088 | delver | ranger | dead | 11 | 649 | 199 | 5706 | 635 | 3 | 3171 | Vampire Fang | heart-vessel,misers-purse,thornmail,crimson-thirst,soul-siphon,keen-eye,swift-boots,moonwater | trap | Poison Trap |  | 64 |
| 89 | 80089 | wanderer | knight | dead | 3 | 142 | 24 | 294 | 120 | 5 | 184 | Rusty Sword |  | combat | Elite Bat |  | 19 |
| 90 | 80090 | wanderer | rogue | dead | 3 | 126 | 14 | 295 | 117 | 3 | 174 | Chipped Dagger | crimson-thirst,fortunes-favor | combat | Elite Dusk Charger |  | 17 |
| 91 | 80091 | wanderer | acolyte | dead | 8 | 425 | 98 | 1459 | 744 | 17 | 1010 | Oak Club | bramble-vest,giants-belt,thornmail,golden-chalice,mossy-heart,dragons-hoard,whetstone | combat | Elite Crypt Rat |  | 46 |
| 92 | 80092 | wanderer | ranger | dead | 6 | 239 | 46 | 911 | 155 | 6 | 434 | Rune Sword | phantom-cloak,mossy-heart,lucky-coin,assassins-hood,greed-idol | combat | Brood Slime |  | 28 |
| 93 | 80093 | nightmare | knight | dead | 2 | 57 | 12 | 151 | 91 | 3 | 67 | Rusty Sword |  | trap | Spike Trap |  | 10 |
| 94 | 80094 | nightmare | rogue | dead | 3 | 121 | 18 | 289 | 96 | 4 | 227 | Chipped Dagger | whetstone,spiked-buckler | combat | Elite Moss Acolyte |  | 16 |
| 95 | 80095 | nightmare | acolyte | dead | 5 | 243 | 41 | 891 | 331 | 5 | 414 | Hunter's Bow | swift-boots,assassins-hood,crimson-thirst,moonwater,phantom-cloak,heavy-crown | combat | Elite Dusk Charger |  | 27 |
| 96 | 80096 | nightmare | ranger | dead | 3 | 104 | 20 | 322 | 115 | 5 | 125 | Hunter's Bow |  | combat | Elite Moss Acolyte |  | 15 |
| 97 | 80097 | delver | knight | stalled | 16 | 1200 | 410 | 14098 | 1874 | 9 | 7238 | Doomhammer | blood-pact,heart-vessel,saints-bandage,soul-siphon,lucky-coin,ember-heart,iron-spikes,mossy-heart |  |  | turn-cap-1200 | 136 |
| 98 | 80098 | delver | rogue | dead | 8 | 475 | 125 | 2519 | 324 | 17 | 1578 | Hunter's Bow | shadow-veil,alchemists-flask,dragons-hoard,herbalists-kit,swift-boots,blood-pact,misers-purse,brittle-charm | trap | Poison Trap |  | 55 |
| 99 | 80099 | delver | acolyte | dead | 9 | 575 | 109 | 2145 | 798 | 7 | 1531 | Vampire Fang | heart-vessel,greed-idol,keen-eye,sharp-edge,ember-heart,leech-charm,misers-purse | combat | Volatile Wisp |  | 65 |
| 100 | 80100 | delver | ranger | stalled | 16 | 1200 | 360 | 11235 | 2037 | 11 | 5086 | Doomhammer | vampiric-fang,phantom-cloak,lucky-coin,golden-chalice,heart-vessel,shadow-veil,iron-spikes,thornmail |  |  | turn-cap-1200 | 128 |

## Notes

- Turn cap 1200: runs ending at the cap are STALLED (D-8.9).
- Stalled states and invalid transitions are recorded per attempt in phase8-ws4-attempts.json.
- Setup-failed attempts (seed/class/difficulty could not be established via real input) are counted separately and never counted as wins, deaths, or stalls.
