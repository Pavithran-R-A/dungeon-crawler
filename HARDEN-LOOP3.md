# HARDEN-LOOP3 — store marketing assets from genuine gameplay only

Date: 2026-11-30. Worker F (final loop). Game file
`~/workspace/demo-windows-20261127/dungeon-crawler/app/index.html`,
md5 `2ca0f60c368fd686684c251b7706a86f` (756 lines) — verified **unchanged**
before and after this loop. **No code changes were made.** The live space
copy `~/workspace/ts-spaces/dungeon-crawler-demo/index.html` was untouched.
No system execution-risk flag tripped at any step.

## 1. High-res screenshots — DONE (1920×1080, genuine)
Method: headless Chrome 157 (`/opt/meta-chromium/chrome`,
`--remote-debugging-port=9223`, Hatch WebGL flags from HARDEN-REGRESSION.md),
CDP over native WebSocket, `Emulation.setDeviceMetricsOverride` 1920×1080,
real dispatched input (`Input.dispatchKeyEvent` arrows/WASD/Q/Enter),
game state read-only to choose keys. Drivers:
`~/workspace/dungeon-crawler-verify/loop3-shots.mjs`,
`loop3-shots2.mjs`, `loop3-win.mjs` (+ `-stdout.log`, `loop3-shots*.json`).
**Zero console errors in every run** (`CONSOLE-PROBLEMS []`).

Saved to `store-assets/screenshots-1920/` (all visually inspected):

| File | Resolution | md5 | Content |
|---|---|---|---|
| `01-start-screen-1920.png` | 1920×1080 | `47bf90a9b6eadac242a023984e1dcb47` | Title modal, "Enter the Crypt", 32/32 HP |
| `02-combat-1920.png` | 1920×1080 | `7c94a49aa3056910b7a2bd574ed961c7` | Floor-1 combat, damage floats, "You slew the Skeleton!" |
| `03-boss-floor-1920.png` | 1920×1080 | `e804d06f7e329e345e7425c63b491995` | Floor 5, "50 BONE KING", Kingsbane ATK 14, 28/32 HP |
| `03b-boss-combat-1920.png` | 1920×1080 | `fec5cfa2eeb5487c762c7ca1957d71eb` | Boss fight in progress (reference extra) |
| `05-phone-play-1920.png` | 780×1688 | `c12b1796b08d2914bc446238b50bb1ea` | Emulated portrait viewport (390×844 @2×), floor-1 play |

### Win attempts — NO WIN, stated plainly
12 clear-floor win attempts total, **0 wins**:
- Loop 3 driver, attempts 1–2: died floor 3 (11 kills, 217 turns) and
  floor 4 (17 kills, 224 turns).
- Loop 3 driver continued, attempts 3–6: died floor 3 (12 kills), floor 2
  (3 kills), floor 2 (2 kills); attempt 6 **reached floor 5** with Kingsbane,
  28 HP, 2 potions, 26 kills — then the boss fight stalled at the 250-turn
  cap with the Bone King still alive (hero 27 HP, 27 kills, 219 gold,
  state still "playing", 679 turns). No win, no death.
- Proven `harden-fixed-win2` driver (the one that won on 2026-11-29),
  re-run at 1920×1080, attempts 1–6: died floor 3 (×4: 11/8/9/11 kills)
  and floor 4 (×2: 14/17 kills).

There is **no `04-win-screen-1920.png`** and none was fabricated. The only
win-screen image in existence is the older 1280×800 `04-win-screen.png`
(2026-11-29, same game file). This is variance/bot weakness on floors 3–4,
not a code change — the file md5 is identical to the start of the loop.
Honest limit: the bot dies on floors 3–4 in most seeds; a human win, or
many more bot attempts, is the only honest route to a 1920 win shot.

Other honest limits: the game canvas is centred with black bars at
1920×1080 (app renders at its internal size); shots are the full viewport,
unedited, not upscaled. The phone shot's on-screen touch pad is not visible
in the frame (captured just after starting, before any touch input).

## 2. Capsule / key art — DONE
Built with PIL 10.2.0 (`~/workspace/dungeon-crawler-verify/loop3-capsule.py`)
from **only** the real `icon.png` + the genuine 1920×1080 screenshots above
+ title text in system fonts (DejaVu Serif). No stock art, no other game's
art, no invented screenshots. Dimensions verified by reading PNG headers;
all three images visually inspected. Sources: `store-assets/capsule/SOURCES.md`.

| File | Size | md5 | Composition |
|---|---|---|---|
| `capsule/header-capsule.png` | 460×215 | `60558ec5b5e6579dd0dcbb54d017cc80` | Combat shot bg, icon left, title right |
| `capsule/library-capsule.png` | 600×900 | `8becf0f1bd9ffcc93c8793479554a868` | Start screen top, icon+title band, boss shot bottom |
| `capsule/hero-capsule.png` | 1920×622 | `db3ca9a5457e7e7d0b49deb92b44fec0` | Boss-floor shot bg, title left, icon right |

Note: the first library-capsule draft had the title overlapping the boss
shot's HUD; it was rebuilt with the HUD/log cropped off the boss image
first. No win-screen image is used in any capsule (none exists at 1920).

## 3. Trailer — DONE (real gameplay, 30 s)
Method: Xvfb `:99` at 1920×1080×24, headed Muse Browser 157 in kiosk mode
(port 9224), `ffmpeg 8.1.2` x11grab (`-framerate 30 -t 30 -c:v libx264
-pix_fmt yuv420p -preset medium -crf 20`), game driven by real dispatched
CDP input (driver `loop3-trailer.mjs`, 62 moves, no death/restart in the
kept take). Zero console errors. Full provenance:
`store-assets/trailer/TRAILER-PROVENANCE.md`.

- `store-assets/trailer/dungeon-crawler-trailer.mp4` — H.264, 1920×1080,
  30 fps, **30.000 s**, 986,839 bytes,
  SHA-256 `cd52d89cb8417aeb68a2bc769c40d10f2309e2a648287cd2e3f6588926d1a392`
- `store-assets/trailer/trailer-thumbnail.png` — 1920×1080, md5
  `a12b404f90a37702b858718c4f0f9743`, real gameplay frame from the trailer (t=15 s)

Measured content (from extracted frames): ~0–3 s title card (real icon +
title text); ~3–26 s genuine floor-1 gameplay (one continuous run;
t=15 s: slime at 11 HP, damage floats, "You slew the Bat!", 2 kills);
~26–30 s end card (real icon + title text). No slideshow, no other game's
footage, no fake UI.
- Take 1 (29.7 s) was superseded and overwritten: its end card rendered
  late and was visible only ~1.4 s. The kept take 2 fixes the timing.
- Limits: gameplay is floor 1 only (no boss/win footage); trailer is
  silent (no in-game audio track exists); the X mouse cursor is visible
  in some gameplay frames.

## 4. Provenance / inventory — DONE
- `store-assets/PROVENANCE.md` — updated with the Loop 3 1920×1080 table
  and the no-win statement.
- `store-assets/STORE-ASSETS.md` (new) — full inventory of every asset,
  its source, and what is still missing for a store listing.
- `store-assets/capsule/SOURCES.md` (new) — capsule sources + hashes.
- `store-assets/trailer/TRAILER-PROVENANCE.md` (new) — trailer method,
  timeline, hashes, limits.

## Remaining agent-side gaps after this loop
1. **No 1920×1080 win-screen screenshot** (0/12 attempts). Needs more win
   attempts or a human win. Do not upscale or mislabel the 1280×800 win shot.
2. **No boss-defeat / victory footage in the trailer** (same cause as 1).
3. **No human playtest evidence** on real PC or real phone; all footage is
   bot-driven. The phone shot is emulated, and its touch pad is not visible.
4. **Store submission itself** is untouched: target store's current asset
   size rules must be re-checked at page-creation time; Partner Center /
   Steamworks setup, pricing, age rating, real .msix / Steam packaging,
   and the unpublished privacy policy (draft exists) are all still open
   and owner-side.
5. The game file itself was not changed in this loop, so any game-side
   gaps (difficulty/balance on floors 3–4, which is exactly where the bot
   keeps dying) remain as they were.
