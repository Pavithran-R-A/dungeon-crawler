# Privacy Policy — DRAFT (not approved, not published)

> Status: agent draft, 2026-11-30 (Loop 2). This text is accurate to the
> verified facts of the game as shipped. It must **not** be published by an
> agent: the owner must supply the legal entity name and contact details
> (marked `[TO SUPPLY]` below), approve the text, and publish it at a
> stable public URL (STORE_GAPS O-06 / O-07).

## The Mossy Crypt — Privacy Policy (draft)

**Last updated:** [TO SUPPLY — date of publication]
**Publisher:** [TO SUPPLY — legal entity / developer name]
**Contact:** [TO SUPPLY — email or URL]

### What this game collects: nothing

The Mossy Crypt does not collect, store, transmit, or share any personal
data — or any data at all. Specifically:

- **No network access.** The game loads a single local file on your device
  and makes no network requests. Verified: the game file contains zero
  web addresses, zero `fetch` / network calls, and the app's launcher
  blocks any navigation that is not a local file load.
- **No accounts.** There is no sign-in, no user profile, and no online service.
- **No analytics, tracking, or advertising.** There is no analytics code,
  no tracking code, and no advertising in the game.
- **No saves or local storage.** The game keeps no saved games, settings,
  or history on your device — a fresh run starts every time you launch it.
  Verified: the game uses no browser storage of any kind.
- **No in-app purchases.** The game contains no purchases of any kind.
- **No access to your files, camera, microphone, or contacts.** The game
  does not request or use any of these.

### What leaves your device: nothing

Because the game makes no network requests and stores nothing, no
information about you or your play ever leaves your device.

### Children

The game collects no data from anyone, including children.

### Changes to this policy

If a future version of the game changes any of the above (for example, by
adding saves, online features, or analytics), this policy will be updated
before that version is released, and the updated policy will describe
exactly what changed.

### Contact

Questions about this policy: [TO SUPPLY — email or URL].

---

## Verification notes (for the owner, not part of the published policy)

Checked 2026-11-30 against the Loop 2 game file
(`app/index.html`, md5 `2ca0f60c368fd686684c251b7706a86f`) and `main.js`:

- `grep` for `http://` / `https://` across `app/index.html`, `main.js`,
  `package.json`: **0 matches**.
- `grep` for `localStorage`, `sessionStorage`, `indexedDB`, `fetch(`,
  `XMLHttpRequest`, `analytics`, `tracking`, `telemetry`: **0 matches**.
- `main.js`: loads only the local file (`loadFile(.../app/index.html)`);
  new windows are denied and non-`file://` navigation is blocked; renderer
  runs sandboxed with no Node access and no devtools in production.
- The game has no third-party libraries, fonts, images, or sounds loaded
  from anywhere: single self-contained file, system fonts only,
  canvas-drawn art, synthesized WebAudio sound effects.
