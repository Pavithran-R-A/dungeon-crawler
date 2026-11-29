# Store assets — complete inventory (Loop 3, 2026-11-30)

Game: **The Mossy Crypt** (Dungeon Crawler). Source of truth for all captures:
`../app/index.html`, md5 `2ca0f60c368fd686684c251b7706a86f` (verified unchanged
across Loop 3). Live space copy `~/workspace/ts-spaces/dungeon-crawler-demo/index.html`
was **not** edited in this loop. No code changes were made in this loop.

## Icons
| Asset | Source | Size / format |
|---|---|---|
| `../icon.png` | PIL-drawn crypt arch + crown (pre-existing) | 256×256 PNG, md5 `fdd15d8dad2e253667f39f4774c0b75d` |
| `../icon.ico` | Same artwork (pre-existing) | ICO |

## Screenshots — 1920×1080 (Loop 3, genuine gameplay)
In `screenshots-1920/` — see `PROVENANCE.md` for the per-shot table and hashes.
- `01-start-screen-1920.png` — title screen, 1920×1080
- `02-combat-1920.png` — live floor-1 combat, 1920×1080
- `03-boss-floor-1920.png` — floor 5, the Bone King, 1920×1080
- `03b-boss-combat-1920.png` — boss fight in progress (reference extra)
- `05-phone-play-1920.png` — emulated portrait phone viewport, 780×1688
  (touch pad not visible in this frame)

## Screenshots — older 1280×800 (pre-Loop 3, same game file)
In `store-assets/` root — see `PROVENANCE.md`. `04-win-screen.png` is the
**only** win-screen image that exists (2026-11-29 winning run); it is
1280×800, not 1920×1080.

## Capsule / key art — `capsule/`
Built only from the real icon + the genuine 1920×1080 screenshots + title
text in system fonts. See `capsule/SOURCES.md` for hashes.
- `header-capsule.png` — 460×215 (Steam header capsule size)
- `library-capsule.png` — 600×900 (Steam library capsule size)
- `hero-capsule.png` — 1920×622 (Steam hero size)

## Trailer — `trailer/`
- `dungeon-crawler-trailer.mp4` — H.264, 1920×1080, 30 fps, 30.000 s,
  SHA-256 `cd52d89cb8417aeb68a2bc769c40d10f2309e2a648287cd2e3f6588926d1a392`.
  Genuine gameplay (floor 1, one continuous run) + title/end cards drawn
  from the real icon + title text only. See `trailer/TRAILER-PROVENANCE.md`.
- `trailer-thumbnail.png` — 1920×1080, real gameplay frame from the trailer (t=15 s).

## Text assets (pre-existing)
- `store-description.md` — store description draft
- `privacy-policy.md` — privacy policy draft

## Still missing for a store listing
1. **A 1920×1080 win-screen screenshot** — no win in 12 attempts this loop
   (0/12; best run stalled on the boss). Do not fake one. Either run more
   win attempts (a win was achieved by the same driver on 2026-11-29, so it
   is a matter of attempts/variance, not a code defect), or submit without a
   win shot. The older 1280×800 win shot exists but must not be upscaled
   or mislabelled as 1920×1080.
2. **Store-required size check** — verify the target store's current
   screenshot/capsule/trailer size rules at page-creation time; the sizes
   used here are Steam's standard ones, but rules change.
3. **Human playtest evidence** — no human has played this build on a real
   PC or a real phone; all footage is bot-driven. The trailer is silent
   (no in-game audio track exists); do not add unlicensed music.
4. **Store submission itself** — nothing here has been submitted to Steam
   or the Microsoft Store; Partner Center / Steamworks setup, pricing,
   age rating, and the real .msix / Steam packaging are all still open
   (see `../HARDEN-LOOP3.md`).
5. **A boss-defeat / victory moment in the trailer** — the trailer shows
   floor-1 combat only; re-cut with boss/win footage once a win is captured.
