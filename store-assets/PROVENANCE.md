# Store screenshots — PROVENANCE

All five images in this folder are **genuine gameplay captures** — real
frames taken by automated CDP-driven play sessions of the actual game file.
No image has been edited, upscaled, cropped, or re-rendered. Each copy is
byte-identical to its source (md5s below match the sources exactly).

| File in this folder | Source file | Source run | Captured (file mtime, UTC) | Resolution | md5 |
|---|---|---|---|---|---|
| `01-start-screen.png` | `~/workspace/dungeon-crawler-verify/shots/01-start-desktop.png` | Baseline verification drivers (`verify*.mjs`, 2026-11-27) — title screen, desktop | 2026-11-27 13:41 | 1280×800 | `e03a38c9f7847e3b525cf2ec941d7182` |
| `02-combat.png` | `~/workspace/dungeon-crawler-verify/shots/34-combat.png` | Baseline verification drivers (`verify*.mjs`, 2026-11-27) — live combat, floor 1 | 2026-11-27 13:57 | 1280×800 | `e5b20800b2ff055d9ae82a0ab3dca6ca` |
| `03-boss-floor.png` | `~/workspace/dungeon-crawler-verify/shots/h73-boss-floor.png` | Hardening regression batch 2 (`harden-win2.mjs`, 2026-11-29) — the winning run's floor 5, the Bone King visible as a large gold crown with the label "50 BONE KING" | 2026-11-29 18:22 | 1280×800 | `b61003744aee82799731960b7df617ca` |
| `04-win-screen.png` | `~/workspace/dungeon-crawler-verify/shots/h75-win-screen.png` | Same winning run as above (`harden-win2.mjs`) — "👑 Victory!" screen, summary 5 / 25 / 221 (floor / kills / gold) | 2026-11-29 18:22 | 1280×800 | `f10b853322054e5f1d796a55ac56f59c` |
| `05-phone-play.png` | `~/workspace/dungeon-crawler-verify/shots/27-phone-gameplay.png` | Baseline verification phone drivers (2026-11-27) — gameplay with the on-screen touch pad, portrait phone viewport | 2026-11-27 13:55 | 780×1688 | `2fcfdf3dd04688ddc8709c23ea32f5cf` |

## Honest limitations

- Fresh Loop 2 captures exist (`~/workspace/dungeon-crawler-verify/shots/
  loop2-*.png`: death, restart, log, darkness, combat, focus) but they do
  NOT cover the start screen, boss floor, or win screen — no win was
  achieved in Loop 2. Re-capture start / boss / win frames from the final
  Loop 2 file before any store submission, and re-check the target store's
  required screenshot sizes at that time.
- Desktop shots are 1280×800 (the app's 1280×800 window). They are **not**
  the resolution any particular store requires — check the target store's
  current screenshot size rules at page-creation time and re-capture at that
  size if needed. Do not upscale these to meet a size requirement.
- The phone shot is from an emulated portrait viewport (780×1688), not a
  photo of a physical phone. No human has played on a real phone yet.

---

# Loop 3 — 1920×1080 re-captures (2026-11-30)

All shots below are **genuine gameplay captures** from the final game file
`../app/index.html` (md5 `2ca0f60c368fd686684c251b7706a86f`, verified unchanged
before and after the runs). Headless Chrome 157 (`/opt/meta-chromium/chrome`,
`--remote-debugging-port=9223`), CDP-driven real dispatched input, state
read-only to choose keys. **Zero console errors in every Loop 3 run.**
Drivers: `~/workspace/dungeon-crawler-verify/loop3-shots.mjs`,
`loop3-shots2.mjs`, `loop3-win.mjs` (+ `-stdout.log` files).

| File in `screenshots-1920/` | Source run | What it shows | Resolution | md5 |
|---|---|---|---|---|
| `01-start-screen-1920.png` | `loop3-shots.mjs` attempt 1 | Title modal ("The Mossy Crypt", "Enter the Crypt"), floor 1 behind it, 32/32 HP | 1920×1080 | `47bf90a9b6eadac242a023984e1dcb47` |
| `02-combat-1920.png` | `loop3-shots.mjs` attempt 1, floor 1 | Live combat: damage floats (−6/−3/+16), coins, potions, stairs; log "You slew the Skeleton!" | 1920×1080 | `7c94a49aa3056910b7a2bd574ed961c7` |
| `03-boss-floor-1920.png` | `loop3-shots2.mjs` attempt 6 | Floor 5 on arrival: "50 BONE KING" crown, Kingsbane ATK 14, 28/32 HP, 26 kills; log "The Bone King awaits on this floor." | 1920×1080 | `e804d06f7e329e345e7425c63b491995` |
| `03b-boss-combat-1920.png` | Same run, 2 turns into the boss fight | Boss fight in progress (extra frame; not a store screenshot, kept for reference) | 1920×1080 | `fec5cfa2eeb5487c762c7ca1957d71eb` |
| `05-phone-play-1920.png` | `loop3-shots.mjs`, fresh load | Emulated portrait viewport (390×844 @2×): floor-1 gameplay, skeleton + bat, torch light | 780×1688 | `c12b1796b08d2914bc446238b50bb1ea` |

## What did NOT happen — stated plainly
- **No win screen at 1920×1080.** 12 clear-floor win attempts were run
  (6 with the Loop 3 driver, 6 with the proven `harden-fixed-win2` driver
  that won on 2026-11-29): **0 wins.** Deaths: floors 2–4 (best runs:
  attempt 6 of the Loop 3 driver reached floor 5 with Kingsbane, 28 HP,
  2 potions — then the boss fight stalled at the 250-turn cap with the boss
  still alive, hero 27 HP, 27 kills, 219 gold; state still "playing").
  There is **no `04-win-screen-1920.png`** and none was fabricated.
  The only win-screen image that exists is the older 1280×800 one
  (`04-win-screen.png`, 2026-11-29, same game file) — do not present it
  as a 1920×1080 capture.
- The phone shot's on-screen touch pad is **not visible** in the frame
  (captured just after starting, before any touch input); it is genuine
  phone-viewport gameplay, not a photo of a physical phone.
- The game canvas is centred with black bars at 1920×1080 (the app renders
  at its internal size); the shots show the full viewport as captured,
  unedited and not upscaled.
