# Trailer — PROVENANCE

## File
- `dungeon-crawler-trailer.mp4` — H.264, **1920×1080, 30 fps, 30.000 s**,
  986,839 bytes, SHA-256 `cd52d89cb8417aeb68a2bc769c40d10f2309e2a648287cd2e3f6588926d1a392`
- `trailer-thumbnail.png` — 1920×1080 PNG, md5 `a12b404f90a37702b858718c4f0f9743`,
  a real gameplay frame extracted from the trailer itself at t=15 s
  (floor-1 combat: slime at 11 HP, damage floats −2/−4, "You slew the Bat!").

## Recording method (all genuine, no slideshow, no other game's footage)
- Xvfb virtual display `:99` at 1920×1080×24; headed Muse Browser 157
  (`/opt/meta-chromium/chrome`, kiosk mode, `--window-size=1920,1080`,
  remote-debugging port 9224).
- `ffmpeg 8.1.2` x11grab on `:99` (`-framerate 30 -t 30 -c:v libx264
  -pix_fmt yuv420p -preset medium -crf 20`), recording the live display.
- The game was driven by **real dispatched CDP input** only
  (`Input.dispatchKeyEvent` arrows/WASD/Q/Enter; driver
  `~/workspace/dungeon-crawler-verify/loop3-trailer.mjs`); game state was
  read-only to choose keys. No internal game function was called.
- **Zero console errors** in the trailer run (`CONSOLE-PROBLEMS []`).

## What the footage shows (measured from extracted frames, not assumed)
- ~0–3 s — title card: the real `icon.png` + "THE MOSSY CRYPT" +
  "A torch-lit roguelike — five floors down, one way out."
  (Card HTML: `/tmp/loop3-trailer/title.html`; icon + title text only.)
- ~3–26 s — **genuine live gameplay** of the final file
  (`app/index.html`, md5 `2ca0f60c368fd686684c251b7706a86f`): one continuous
  floor-1 run, 62 dispatched moves, no death/restart. Frames verified:
  t=10 s hero approaching a skeleton and a bat; t=15 s combat with damage
  floats, 2 kills, 15 gold; t=20 s (take 1) 3 kills, 22 gold.
- ~26–30 s — end card: real icon + "THE MOSSY CRYPT" +
  "Slay skeletons, bats and slimes. Defeat the Bone King."
  (Card HTML: `/tmp/loop3-trailer/end.html`; icon + title text only.)

## Takes
- Take 1 (2026-11-30 ~19:20 IST): 29.7 s, SHA-256
  `e2761e1eed0e3397ac00e4d36308c09552fed435f4e75c3aa7a05a9d92081201`.
  **Superseded and overwritten** — its end card rendered late and was only
  visible for ~1.4 s. The gameplay in it was genuine (reached floor 2,
  6 kills, 38 gold at t=28 s), but the cut was re-taken for timing.
- Take 2 (kept): 30.000 s, timings above. Driver log:
  `~/workspace/dungeon-crawler-verify/loop3-trailer-stdout2.log`.

## Honest limitations
- The gameplay section is floor 1 only (one run, no descent, no boss, no win
  screen in the footage). A win was not achieved in any of this loop's
  12 attempts, so no victory footage exists.
- No audio: the game has no music/SFX track in this build, so the trailer
  is silent. Do not add music from another source without checking its licence.
- The mouse cursor is visible in some gameplay frames (the X display's
  default cursor sitting mid-screen); it is part of the honest capture, not
  a staged element.
