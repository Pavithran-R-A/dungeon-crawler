# Privacy Policy — DRAFT (not approved, not published)

> Status: agent draft, 2026-11-30 (Loop 2); corrected 2026-12-06 (MC-090 —
> the local-storage section now accurately describes the save system).
> This text is accurate to the verified facts of the game as shipped.
> It must **not** be published by an agent: the owner must supply the
> legal entity name and contact details (marked `[TO SUPPLY]` below),
> approve the text, and publish it at a stable public URL (STORE_GAPS
> O-06 / O-07).

## The Mossy Crypt — Privacy Policy (draft)

**Last updated:** [TO SUPPLY — date of publication]
**Publisher:** [TO SUPPLY — legal entity / developer name]
**Contact:** [TO SUPPLY — email or URL]

### What this game collects: nothing

The Mossy Crypt does not collect, transmit, or share any personal
data — or any data at all — with anyone. Specifically:

- **No network access.** The game loads a single local file on your device
  and makes no network requests. Verified: the game file contains zero
  web addresses, zero `fetch` / network calls, and the app's launcher
  blocks any navigation that is not a local file load.
- **No accounts.** There is no sign-in, no user profile, and no online service.
- **No analytics, tracking, or advertising.** There is no analytics code,
  no tracking code, and no advertising in the game.
- **Local saves and settings only — nothing leaves your device.** The game
  DOES keep saved data on your device, in the app's local storage
  (browser localStorage, keys `mossy-crypt-meta-v1` and
  `mossy-crypt-suspend-v1`): a suspended run (pause menu → Suspend &
  Quit, resumed with Continue on the start screen), your settings
  (audio levels, difficulty/class selection, accessibility options),
  unlocked achievements, and lifetime run statistics / recent-run
  history. All of it stays on your device: the game makes no network
  requests (see above), so none of it is ever transmitted, uploaded,
  or shared. Deleting the app's stored data on your device removes it.
- **No in-app purchases.** The game contains no purchases of any kind.
- **No access to your files, camera, microphone, or contacts.** The game
  does not request or use any of these.

### What leaves your device: nothing

Because the game makes no network requests, no information about you
or your play ever leaves your device. Saves, settings, achievements
and run statistics are stored locally on your device only (see
above) and are never sent anywhere.

### Children

The game collects no data from anyone, including children.

### Changes to this policy

If a future version of the game changes any of the above (for example, by
adding online features or analytics), this policy will be updated
before that version is released, and the updated policy will describe
exactly what changed.

### Contact

Questions about this policy: [TO SUPPLY — email or URL].

---

## Verification notes (for the owner, not part of the published policy)

CORRECTED 2026-12-06 (MC-090): the 2026-11-30 verification below was
true for the demo-era single-file build, which had no save system.
The Phase 7 save system (suspend/resume, settings, achievements,
run statistics) stores data in localStorage — the policy text above
now says so. The old "no saves / no browser storage" claim was
false for the current game and has been removed from the policy.

Current verification (2026-12-06, branch `mc9-integration`):

- `src/platform/persistence.js`: localStorage-backed meta, key
  `mossy-crypt-meta-v1` (settings incl. audio + accessibility,
  unlocks, achievements, run totals, run history, daily bests).
- `src/core/serialization.js`: suspend/resume, keys
  `mossy-crypt-suspend-v1` (+ `.bak` backup, `.consumed` tombstone).
- No network use: the game still makes no network requests, has no
  accounts, no analytics, no ads, no in-app purchases — those claims
  in the policy remain verified (see the 2026-11-30 checks below,
  which are unaffected by the save-system correction).

Checked 2026-11-30 against the Loop 2 game file
(`app/index.html`, md5 `2ca0f60c368fd686684c251b7706a86f`) and `main.js`:

- `grep` for `http://` / `https://` across `app/index.html`, `main.js`,
  `package.json`: **0 matches**.
- `grep` for `localStorage`, `sessionStorage`, `indexedDB`, `fetch(`,
  `XMLHttpRequest`, `analytics`, `tracking`, `telemetry`: **0 matches**
  (in the Loop 2 single-file build — STALE for saves: the current
  `src/` build uses localStorage as documented above).
- `main.js`: loads only the local file (`loadFile(.../app/index.html)`);
  new windows are denied and non-`file://` navigation is blocked; renderer
  runs sandboxed with no Node access and no devtools in production.
- The game has no third-party libraries, fonts, images, or sounds loaded
  from anywhere: single self-contained file, system fonts only,
  canvas-drawn art, synthesized WebAudio sound effects.
