# STORE_GAPS.md — Complete gaps list for a real public release

> **Addendum 2026-12-06 (W-STORE, Wave 2 §21–24):** packaging-prep
> pass on branch `ws-mc9-store` (base Wave 1 integrated `3a88148`).
> - **A-02 (icon) — DONE.** `icon.ico` (5 sizes) + `icon.png` (256×256)
>   exist at the repo root, are wired into the window (`main.js`) and
>   staged into `resources/app/` by both stage scripts. Owner approval
>   of the look is still owed before it ships as the public face.
> - **A-03 (installer) — PARTIAL.** `installer/TheMossyCrypt.iss` is
>   written (per-user, no admin, Start Menu + optional desktop
>   shortcut, launch-after-install); **not compiled, not tested**
>   (needs Windows/Wine + stamped exe). ZIP distribution still untested
>   on Windows.
> - **Exe renamed** `DungeonCrawler.exe` → `TheMossyCrypt.exe`
>   (product identity); dist folder renamed likewise. Old names below
>   refer to the same artifact under its previous name.
> - **`docs/README-PUBLIC.md` corrected** — it described the obsolete
>   5-floor prototype; the game is 25 floors / 5 biomes / 4 classes /
>   5 bosses. `store-assets/` screenshots, capsules, trailer and
>   `store-description.md` **still depict the 5-floor prototype and
>   must be replaced, not reused** (see `MC9_STEAM_PREP.md`).
> - **Linux build added:** `npm run pack:linux` stages a Linux
>   Electron distribution from the verified official zip; it is a test
>   artifact only, NOT Windows proof.
> - **Notices added:** `NOTICES.md` (Electron/Chromium/fonts/emoji/
>   audio) staged into `resources/app/`.
> - **Still open, unchanged:** O-01 (Windows exe never executed — top
>   blocker), O-02 (Wine decision), O-03/O-04 (Steam/Store accounts),
>   O-05 (signing), O-06 (price/publisher/support — see
>   `MC9_COMMERCIAL_RECOMMENDATION.md` for the recommendation),
>   O-07 (privacy policy — draft exists, unpublished), O-08/O-09/O-10/
>   O-11 (human playtest, sound by ear, gamepad hardware, accessibility
>   audit), A-01 (stamping, still gated), A-04/A-05/A-06 (screenshots,
>   capsule, trailer — all obsolete, must be re-captured/rebuilt),
>   A-07 (store copy — new draft in `MC9_STEAM_PREP.md`, supersedes the
>   5-floor draft), A-08 (policy draft exists), A-09 (gamepad code
>   exists, hardware test owed), A-10 (fixes await audit), A-11
>   (Electron security audit — not run in this pass).
> - Full Wave 2 §21–24 record: `MC9_PACKAGING_AUDIT.md`,
>   `MC9_STEAM_PREP.md`, `MC9_STORE_PREP.md`,
>   `MC9_COMMERCIAL_RECOMMENDATION.md` in
>   `~/workspace/dungeon-crawler-release-mission/`.
>
> The 2026-11-29 text below is preserved as the dated record; where it
> says "no icon", "no .iss", "5 floors" or "DungeonCrawler.exe", the
> addendum above supersedes it.

Date written: 2026-11-29. Game: The Mossy Crypt (Dungeon Crawler),
package `dungeon-crawler-demo` 1.0.0, Electron 45.5.0.
Windows package: `dist/DungeonCrawler-win32-x64/` (358 MB, 75 files;
`DungeonCrawler.exe` 250,417,152 bytes, PE32+ GUI x86-64).

## Headline

- **22 gaps total: 11 OWNER-ONLY, 11 AGENT-SIDE.**
- **Nothing in this list is marked done without evidence.** Items that
  look done are listed under "Already verified" with their evidence.
- The release is **NOT READY** for any public store or paid sale. The
  single biggest blocker is O-01: the Windows `.exe` has never been
  executed anywhere.

## How to read this list

- **OWNER-ONLY** — only the owner (or another human with the owner's
  authority, account, money, hardware or judgement) can do it. No agent
  work can substitute.
- **AGENT-SIDE** — an agent can do the work, but several items are gated
  behind an owner decision, a Windows machine, or Wine (marked where).
- **Status** is one of: NOT STARTED / BLOCKED / IN PROGRESS / DONE
  (with evidence) / NOT APPLICABLE (with reason).

---

## OWNER-ONLY gaps (11)

### O-01 — Real-Windows `.exe` execution and smoke test
- **Status: NOT STARTED. The top blocker.**
- Evidence: `STATUS.md` ("assembled but NOT executed"); `VERIFICATION.md`
  ("The win32 `.exe` has not been executed anywhere"). Re-confirmed
  2026-11-29: the exe cannot run on Linux, and no Windows execution has
  been recorded anywhere in the project.
- What is needed: copy `dist/DungeonCrawler-win32-x64/` to a real Windows
  machine, double-click `DungeonCrawler.exe`, and confirm: the window
  opens (1280×800, title "The Mossy Crypt"), the title screen renders,
  Enter starts a run, movement/combat work, sound plays, and the app quits
  cleanly. Record the Windows version, hardware, and any errors.
- Why it matters: everything else in this list is secondary. Until this
  passes, there is no proof the shipped product works at all.

### O-02 — Wine install decision
- **Status: NOT STARTED — awaiting the owner's call.**
- Evidence: `STATUS.md` ("Stamping needs Wine installed — the user's
  call"); checked 2026-11-29: Wine is not installed (`which wine wine64`
  → not found, no `/usr/bin/wine*`). This task did not install it.
- What is needed: a yes/no from the owner on installing Wine on the Linux
  machine. Wine unlocks version stamping (A-01) and Inno Setup compiling
  (A-03) on Linux; without it, both must happen on a Windows machine.
- Note: a "no" is a valid answer — it just routes the work to Windows.

### O-03 — Steam partner account and store submission
- **Status: NOT STARTED.**
- Evidence: `STATUS.md` ("Steam depot/upload steps need a Steam partner
  account (not set up)"). No partner account, no app ID, no depot.
- What is needed: owner creates (or provides access to) a Steamworks
  partner account, pays the Steam Direct fee (confirm the current amount
  at signup — do not rely on a remembered figure), creates the app,
  and approves the store page and submission. Agents cannot create
  accounts, pay fees, or sign partner agreements for the owner.
- Dependency: store assets (A-04, A-05, A-06) and the pricing decision
  (O-06) must exist first.

### O-04 — Microsoft Store / Partner Center account (only if Store is chosen)
- **Status: NOT STARTED. Decision not made.**
- Evidence: no Partner Center account, no reserved name, no Store
  identity anywhere in the project.
- What is needed: only if the owner explicitly chooses the Microsoft
  Store as a target. Then: Partner Center account + fee (confirm current
  amount at signup), app name reservation, Store identity, MSIX packaging
  (see `INSTALLER.md` Option 4 — including the known Electron
  `runFullTrust` submission friction, unverified for this app), and Store
  policy compliance. If Steam is chosen instead, this item is
  NOT APPLICABLE — do not do both stores by default.
- Recommendation in `INSTALLER.md`: Steam first; Store only on an
  explicit decision.

### O-05 — Code-signing certificate
- **Status: NOT STARTED.**
- Evidence: no certificate exists; the exe is unsigned (it is a renamed
  stock `electron.exe` — see `VERSION_METADATA.md`).
- What is needed: owner purchases a code-signing certificate under their
  legal identity (identity validation required by the CA) and approves its
  use for signing the exe/installer. Cost and identity checks are the
  owner's. A self-signed certificate is NOT a substitute — it does not
  suppress SmartScreen and must not be presented as signing.
- Consequence of skipping: unsigned downloads trigger Windows SmartScreen
  warnings ("Windows protected your PC"). The game still runs, but a
  significant share of players will abandon the install.

### O-06 — Commercial decisions: price, publisher identity, legal entity, support contact
- **Status: NOT STARTED — no decisions recorded.**
- Evidence: `package.json` says `"license": "UNLICENSED"`,
  `"private": true`, author `Pavithran-R-A`. No price, no publisher name,
  no legal entity, no support email/URL anywhere in the project.
- What is needed: owner decides (a) free vs paid and the price;
  (b) the publisher/developer name to show publicly (currently only the
  author string `Pavithran-R-A` exists); (c) the legal entity and
  copyright holder for the version metadata and store page;
  (d) a support contact (email/URL) for the store page and privacy
  policy. These decisions gate A-01 (stamping values), A-07 (store
  description) and A-08 (privacy policy).
- Note: do NOT invent a price, a company name, or a support address.
  All are empty until the owner supplies them.

### O-07 — Privacy policy publication
- **Status: NOT STARTED.**
- Evidence: no privacy policy exists in the project or at any URL.
- What is needed: owner supplies the legal entity and contact details
  (O-06), approves the policy text (draft is agent-side, A-08), and
  publishes it at a stable public URL that the store page can link to.
  The game itself collects nothing (no network, no accounts — saves,
  settings, achievements and run statistics are stored locally on the
  device only, corrected 2026-12-06, MC-090; see
  `store-assets/privacy-policy.md`), so the policy is short — but it must
  still exist and be truthful, and only the owner can publish it under
  their name.

### O-08 — Human playtests (fun, balance, difficulty)
- **Status: NOT STARTED. No human has played this game.**
- Evidence: verification so far is automated only — two CDP-driven runs
  on Linux (see `VERIFICATION.md`). No human playtest of any kind is
  recorded: no one has judged whether the game is fun, whether Floor 1–5
  difficulty is fair, whether the Bone King fight is beatable by a human,
  or whether a full 5-floor run is completable. The automated runs only
  reached the first kill on Floor 1.
- What is needed: at least one human plays a full run to victory (and at
  least one to death), on real Windows, and records: time to complete,
  deaths per floor, whether the game felt fair/fun, and any confusion
  (controls, stairs, potions). Balance numbers (enemy HP/attack scaling,
  potion drops, weapon upgrades) are currently unvalidated by any human.
- Also untested by a human: the touch direction pad (code exists for
  `pointer:coarse` devices, but no human has tapped it — see A-04 note).

### O-09 — Sound by ear
- **Status: NOT STARTED. No human has heard the game.**
- Evidence: SFX are synthesized WebAudio oscillator tones
  (`app/index.html`, `sfx` object: hit/bump/hurt/kill/pickup/potion/
  death/win). The Linux verification runs produced no audio (headless
  Xvfb) and recorded nothing about sound.
- What is needed: a human plays with sound on (real Windows) and judges:
  are the effects audible, pleasant, too loud/quiet, annoying over a full
  run? Is there any missing feedback (e.g. no sound for descending
  stairs)? No music exists — that is a design fact, not a defect, but a
  human should confirm the silence is acceptable.

### O-10 — Gamepad hardware testing
- **Status: NOT STARTED — and gamepad support does not exist yet.**
- Evidence: `grep` of `app/index.html` for `gamepad` returns 0 matches.
  No gamepad code, no gamepad testing.
- What is needed: AFTER agent-side implementation (A-09), a human tests
  with a real gamepad on Windows: D-pad/left-stick movement, a button to
  drink a potion, a button to start/confirm, and confirms the game is
  playable start-to-finish on pad alone. Do not claim "gamepad supported"
  until this test passes.

### O-11 — Accessibility human audit
- **Status: NOT STARTED.**
- Evidence: the game has minimal accessibility features — `#log` has
  `aria-live="polite"` and touch buttons have `aria-label`s, but there is
  no screen-reader testing, no keyboard-only audit beyond the game's own
  keys, no contrast measurement, and no reduced-motion option. No audit
  of any kind has been performed.
- What is needed: a human audit (ideally including a screen-reader pass
  and a keyboard-only playthrough) on real Windows, producing a findings
  list. Code fixes that follow are agent-side (A-10).

---

## AGENT-SIDE gaps (11)

### A-01 — Version stamping execution (procedure done, execution pending)
- **Status: BLOCKED — procedure documented, execution gated.**
- Evidence: `docs/VERSION_METADATA.md` (written 2026-11-29) contains the
  exact tools, commands and verification steps. Current state verified by
  PE resource parse: stock Electron 45.5.0 resource only (FileVersion
  `45.5.0`, CompanyName `GitHub, Inc.`, OriginalFilename `electron.exe`);
  game strings occur 0 times in the exe.
- Gated on: O-02 (Wine decision) or a Windows machine; O-06 (CompanyName
  / LegalCopyright values); A-02 (icon, for the `--set-icon` step).
- Done when: the stamped exe's `RT_VERSION` reads the game values, the
  SHA-256 is recorded, and a Windows launch test confirms Explorer shows
  the game details. Must be re-run after every rebuild (`npm run pack`
  produces a fresh unstamped exe).

### A-02 — Game icon (.ico)
- **Status: NOT STARTED. No icon exists.**
- Evidence: no `.ico` file anywhere in the project; no icon referenced in
  `main.js` or `package.json`; the exe carries only Electron's stock icon
  (RT_GROUP_ICON present, stock). Favicon is an empty `data:` URI.
- What is needed: original icon art for The Mossy Crypt (torch/crypt
  motif), exported as a multi-size ICO (16, 24, 32, 48, 256 px). Agent
  can generate the art; the owner must approve the final look before it
  ships. The ICO feeds A-01 (exe icon), A-03 (installer + shortcuts) and
  A-05 (store art family).
- Done when: `icon.ico` is in the repo, the stamped exe shows it in
  Explorer/taskbar, and the owner has approved it.

### A-03 — Installer + ZIP distribution
- **Status: NOT STARTED. Procedure documented, nothing built.**
- Evidence: `docs/INSTALLER.md` (written 2026-11-29) compares ZIP vs
  Inno Setup vs NSIS vs MSIX vs Steam depot and recommends ZIP now +
  Inno Setup as the proper installer, Steam later if a store is chosen.
  No zip, no `.iss`/`.nsi` script, no installer binary exists.
- Gated on: A-01 (stamp first — do not build an installer from an
  unstamped exe), A-02 (icon for shortcuts), and O-01/O-02 (Windows or
  Wine to compile/test the installer).
- Done when: a ZIP is published with a recorded SHA-256 and an
  unzip-and-run test passes on real Windows; an Inno Setup installer
  installs/uninstalls cleanly on a standard-user Windows account.

### A-04 — Store screenshots (real gameplay captures)
- **Status: NOT STARTED. No store screenshots exist.**
- Evidence: the only screenshots in the project are `verify/
  screenshot-start.png` and `verify/screenshot-after-kill.png` — automated
  verification captures at 1280×800, not composed store shots.
- What is needed: 5+ composed screenshots of real gameplay (title, early
  combat, a later floor, the Bone King, victory/death screen) at the
  store's required resolution. Agent-side capture is feasible on Linux
  (same Xvfb + CDP method as `VERIFICATION.md`); final shots should
  ideally be re-taken from the real Windows build once O-01 passes.
- Note: do not present the two verification screenshots as store assets —
  they are evidence captures, not marketing shots.

### A-05 — Capsule / key art
- **Status: NOT STARTED. No art exists.**
- Evidence: no capsule image, header image, logo or key art anywhere in
  the project. The game has no logo — its title is rendered as text
  ("⚔️ The Mossy Crypt") in the start screen.
- What is needed: store capsule art in the store's required sizes
  (Steam: 460×215 capsule minimum, plus header/library assets — confirm
  current required sizes at page-creation time, do not rely on remembered
  dimensions), in the game's visual style. Agent can generate drafts;
  owner must approve the final art — capsule art is the storefront's
  first impression and a human quality judgement is required.
- Dependency: A-02 (icon) should share the same art direction.

### A-06 — Trailer
- **Status: NOT STARTED. No video exists.**
- Evidence: no video file anywhere in the project; no recording has been
  made.
- What is needed: a short trailer (30–60 s) of real gameplay: title →
  combat → descending floors → Bone King → victory. Agent-side recording
  is feasible on Linux (Xvfb screen capture of the Electron build, as
  done for similar projects), but footage should be re-recorded from the
  real Windows build once O-01 passes, and a human must review the cut
  before it is published. No trailer may be assembled from stills alone
  and presented as gameplay footage.

### A-07 — Store description draft
- **Status: PARTIALLY DONE — public README written, store copy not drafted.**
- Evidence: `docs/README-PUBLIC.md` (written 2026-11-29) is a complete
  public-facing description with honest system requirements. No
  store-specific copy (short description, feature bullets, "About this
  game" text) exists.
- What is needed: agent drafts store copy from `README-PUBLIC.md`,
  keeping every claim verifiable (no invented features, no "gamepad
  support", no system requirements beyond measured figures). Owner
  approves the final wording before submission.
- Gated on: O-06 (price/positioning affects the copy).

### A-08 — Privacy policy draft text
- **Status: NOT STARTED.**
- Evidence: no policy text exists.
- What is needed: agent drafts a short, truthful policy from verified
  facts: the game makes no network requests, collects no data, has no
  accounts, no analytics, no ads, no in-app purchases
  (all verified — see "Already verified"); saves, settings,
  achievements and run statistics are stored locally on the device only
  (corrected 2026-12-06, MC-090 — the draft is in
  `store-assets/privacy-policy.md`). Owner supplies entity/contact
  (O-06), approves the text, and publishes it (O-07). The draft must not
  be published by an agent and must not name an entity the owner has not
  supplied.

### A-09 — Gamepad support implementation
- **Status: NOT STARTED. No code exists.**
- Evidence: 0 `gamepad` matches in `app/index.html`; no Gamepad API use.
- What is needed: agent implements Gamepad API polling (D-pad/stick to
  move, button to drink potion, button to start/confirm), with on-screen
  hints when a pad is connected. Implementation alone is not "support" —
  it is only done when O-10 (human hardware test) passes. Do not list
  gamepad support in any store copy until then.

### A-10 — Accessibility code fixes
- **Status: NOT STARTED. No findings list exists yet.**
- Evidence: only the baseline noted in O-11 (`aria-live` log, labelled
  touch buttons). No contrast ratios measured, no focus handling, no
  remappable keys, no reduced-motion option.
- What is needed: AFTER the O-11 audit produces findings, agent fixes
  what is fixable in code (e.g. focus visibility, remappable keys,
  contrast of HUD/log text, a reduced-motion toggle for screen shake /
  flashing if any is added). Cannot start meaningfully before the audit.
- Known limitation to record honestly: a canvas-rendered game is
  inherently hard for screen readers; full screen-reader play may not be
  achievable — the audit should say what "accessible enough" means for
  this game rather than promising full support.

### A-11 — Dependency / Electron security audit
- **Status: NOT STARTED.**
- Evidence: the app pins Electron 45.5.0 (`package.json` devDependency,
  sha256-verified official zips per `STATUS.md`). No vulnerability scan
  of Electron/Chromium 45.5.0 has been run for this project, and no
  update check has been done.
- What is needed: agent checks Electron 45.5.0 against the published
  Electron security advisories / CVE list, records any applicable issues,
  and (only with owner approval, since it changes the shipped binary)
  updates to a patched Electron version and re-runs the full verification
  (`VERIFICATION.md` method) plus a fresh Windows smoke test (O-01).
  The app's attack surface is small (no network, sandboxed renderer,
  no Node in the renderer — verified), but an outdated Chromium still
  matters for a downloadable executable.

---

## Already verified — NOT gaps (with evidence)

These are done and must not be re-listed as gaps:

- **App code runs and plays (Linux Electron 45.5.0):** two full clean
  runs, ALL CHECKS PASSED, exit 0 (`VERIFICATION.md`, `verify/
  verify-live.log`, 2026-11-27 ~19:58 IST). Start screen → Enter →
  movement (3,12)→(4,12) → bump-attack Slime kill (kills 0→1, gold 0→4,
  HP 21) → clean quit, 0 stray processes, 0 page exceptions.
- **Packaged files are correct:** `resources/app/` holds exactly
  `package.json`, `main.js`, `app/index.html`; `index.html` md5
  `2a93d3688eb0df37492588c4cfe48db5`, byte-identical to the verified
  source; `default_app.asar` removed (`STATUS.md`).
- **Electron source integrity:** win32 + linux zips sha256-verified
  against the official `SHASUMS256.txt` (`STATUS.md`).
- **No network:** `main.js` loads only the local file; `app/index.html`
  contains 0 `http` references; sandboxed renderer, `contextIsolation`,
  no Node in the renderer, no devtools in production.
- **Self-contained assets:** single 30,948-byte HTML file; system fonts
  only (Georgia/Times New Roman/serif); canvas-drawn art; emoji glyphs;
  synthesized WebAudio SFX; no external files (verified 2026-11-29).
- **Local-only saves / no accounts:** the game suspends/resumes runs
  and stores settings, achievements and run statistics in localStorage
  on the device only — nothing is transmitted (corrected 2026-12-06,
  MC-090; the 2026-11-29 "0 matches" check predates the Phase 7 save
  system — see `store-assets/privacy-policy.md`).
- **Rebuildable:** `npm run pack` re-stages the package from the cached
  zip with hash verification (`scripts/stage-win32.js`).
- **Documentation written 2026-11-29 (this task):**
  `docs/VERSION_METADATA.md`, `docs/INSTALLER.md`,
  `docs/README-PUBLIC.md`, and this file.

## Open design questions (not gaps, but decisions the owner should make)

- **Save system:** none exists by design. If a public release is
  expected to have saves / run history, that is a feature decision
  (owner) plus implementation (agent) — not currently scoped.
- **Price / free-vs-paid:** undecided (O-06). The game currently has no
  monetisation of any kind (no IAP, no ads — verified by code inspection).
- **Window behaviour:** `main.js` sets a 1280×800 window with no minimum
  size and no explicit resizable flag (default: resizable). Behaviour at
  other sizes, on high-DPI displays, and on multi-monitor setups is
  untested — fold into the O-01 Windows smoke test rather than treating
  as a separate gap.
- **Music:** none exists (SFX only). Adding music is a design decision,
  not a release blocker, but should be decided before the trailer (A-06)
  is cut.

## Things deliberately NOT claimed in this document

- The GitHub repo HEAD `2dd76538` (supplied with this task) could **not**
  be verified from this machine: the workspace copy is a staged build
  directory, not a git checkout (`git rev-parse` fails — not a git
  repository). The repo state is therefore **unverified**, not confirmed.
- No CPU/RAM/GPU requirements are stated anywhere — they are unknown
  (see `README-PUBLIC.md`). Do not copy requirements from other games.
- No store acceptance is predicted. Steam review, SmartScreen behaviour,
  and (if pursued) Microsoft Store `runFullTrust` acceptance are all
  unknown until submission.
- No dates are promised for any item above. The owner-only items have no
  agent-side workaround, and no workaround was attempted.

## Suggested order of work

1. O-01 (Windows smoke test) + O-02 (Wine decision) — unblock everything.
2. O-06 (commercial decisions) + A-02 (icon) — unblock stamping/installer.
3. A-01 (stamp) → A-03 (ZIP + Inno installer) → re-test on Windows.
4. A-04/A-05/A-06 (screenshots, capsule, trailer) + A-07/A-08 (store copy,
   privacy draft) — in parallel with O-08/O-09/O-11 (human playtest,
   sound, accessibility audit).
5. A-09/A-10 (gamepad, accessibility fixes) → O-10 (gamepad hardware test).
6. O-03 (Steam) or O-04 (Store) + O-05 (signing) — only when 1–5 are done.
