# Capsule / key art — SOURCES

Built 2026-11-30 (Loop 3) with PIL 10.2.0 (`~/workspace/dungeon-crawler-verify/loop3-capsule.py`).
Every pixel comes from only two sources — nothing else was used:

1. **The real icon** — `../icon.png` (256×256, md5 `fdd15d8dad2e253667f39f4774c0b75d`),
   the PIL-drawn crypt arch + crown.
2. **Genuine gameplay screenshots** captured this loop at 1920×1080 from the
   final game file (`app/index.html`, md5 `2ca0f60c368fd686684c251b7706a86f`):
   `screenshots-1920/01-start-screen-1920.png`, `02-combat-1920.png`,
   `03-boss-floor-1920.png`.
3. **Title text only** — "THE MOSSY CRYPT" and taglines, set in system fonts
   (DejaVu Serif Bold / DejaVu Serif). No stock art, no other game's art,
   no invented screenshots, no AI-generated imagery.

| File | Size (verified from PNG header) | Composition | md5 |
|---|---|---|---|
| `header-capsule.png` | 460×215 | Combat screenshot background (darkened), icon left, title right | `60558ec5b5e6579dd0dcbb54d017cc80` |
| `library-capsule.png` | 600×900 | Start screen (top), icon + title on dark band, boss-floor shot (bottom, HUD/log cropped off first) | `8becf0f1bd9ffcc93c8793479554a868` |
| `hero-capsule.png` | 1920×622 | Boss-floor screenshot background (darkened), title left, icon right | `db3ca9a5457e7e7d0b49deb92b44fec0` |

Notes:
- The library capsule's bottom image is a centre crop of the boss-floor shot
  with its HUD (top ~55 px) and message log (bottom ~90 px) cropped off
  before compositing, so no HUD text collides with the capsule title.
- No win-screen image is used in any capsule: no win was achieved in this
  loop's 12 attempts (see `../HARDEN-LOOP3.md`), so no 1920×1080 win shot exists.
