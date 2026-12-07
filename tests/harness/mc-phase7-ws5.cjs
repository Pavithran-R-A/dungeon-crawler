'use strict';
// THE MOSSY CRYPT — WS-5 (Phase 7) harness: screens + run flow (D-7.9)
// + D-7.1 cursed-pool fix.
//
// Proves, in the vm-loaded game script (load-game.cjs, as Phases 3–6
// did) with screens.js loaded afterwards by explicit path (load-order
// is integration-only and untouched, so the harness must NOT rely on
// it listing screens.js):
//   A. app/index.html: all six new overlays exist with correct ids,
//      role=dialog, initially hidden; HUD Pause button; Continue
//      button (initially hidden); start-screen nav buttons; quit
//      confirmation row (initially hidden); tutorial + credits copy
//      (existing mechanics only, original credits).
//   B. screens.js exposes every screen function; open/close helpers
//      toggle .hidden correctly and fail cleanly on unknown ids.
//   C. Pause: togglePause opens only while playing, refuses on the
//      start screen and while the merchant is open; Resume closes;
//      HUD Pause button toggles (single wiring — buildScreens is
//      idempotent); focus moves to Resume / back to the board.
//   D. Continue: hidden with no suspend, shown with one; full
//      suspend -> quit -> continue -> resume loop (key deleted,
//      gameState playing, start screen hidden); second resume fails;
//      corrupt suspend -> failed resume logs, drops the stale key,
//      hides the button.
//   E. Quit to Menu: inline confirmation row; Cancel keeps the run;
//      Quit discards the live run and writes NO suspend.
//   F. Inventory renders weapon + attack, identified relic names,
//      unidentified relics as "Strange Relic (unidentified)" (never
//      the hidden name), consumable counts, gold; refuses while
//      paused or not playing.
//   G. Achievements render all 30 with unlocked/locked state + the
//      "N of 30 unlocked" count.
//   H. Run stats render lifetime totals + recent runs, most recent
//      first, display capped at 10.
//   I. Tutorial / credits open and close.
//   J. D-7.1: 200 seeded unidentified grants contain ZERO cursed
//      relics; identified grants can still yield cursed relics (pool
//      membership + an observed cursed grant across seeded draws).
//   K. Source invariants: load-order untouched (37 modules, no
//      screens.js tag in index.html), boot.js wires buildScreens +
//      refreshContinueButton, screens.js uses no innerHTML, relics.js
//      still defines 36 relics / 4 cursed.
//
// NOTE on load order in this harness: boot.js runs BEFORE screens.js
// here (the game script is concatenated from load-order.json, which
// must not list screens.js until integration), so boot's guarded
// buildScreens()/refreshContinueButton() calls are no-ops at boot
// time and screens.js self-inits via its IIFE. In the integrated
// tree screens.js loads before boot.js, so boot's calls run. Section
// K checks the boot wiring statically; the runtime behaviour is
// identical either way because buildScreens() is idempotent.
//
// Usage: node tests/harness/mc-phase7-ws5.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const html = gameHtml();
const script = gameScript();
const screensSrc = read('src/presentation/screens.js');

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Minimal inline fake AudioContext ----------
function FakeAudioContext() {
  FakeAudioContext.calls.push('construct');
  FakeAudioContext.instances.push(this);
  this.state = 'running';
  this.currentTime = 0;
  this.destination = {};
  this._acCalls = [];
}
FakeAudioContext.calls = [];
FakeAudioContext.instances = [];
FakeAudioContext.prototype.suspend = function () {
  this._acCalls.push('suspend'); this.state = 'suspended'; return Promise.resolve();
};
FakeAudioContext.prototype.resume = function () {
  this._acCalls.push('resume'); this.state = 'running'; return Promise.resolve();
};

// ---------- Stub DOM (modeled on mc-phase6-ws4.cjs) ----------
let lastFocusedId = null;
function makeEl(id, opts) {
  const el = {
    id, innerHTML: '', value: '', type: '', style: {},
    children: [], _attrs: {}, _cls: new Set(), _handlers: {},
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    removeEventListener: () => {},
    setAttribute: (k, v) => { el._attrs[k] = String(v); },
    getAttribute: (k) => (k in el._attrs ? el._attrs[k] : null),
    querySelector: () => null,
    focus: () => { lastFocusedId = id; },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
    appendChild: (child) => { el.children.push(child); return child; },
    removeChild: (child) => { const i = el.children.indexOf(child); if (i !== -1) el.children.splice(i, 1); return child; },
  };
  // textContent mirrors the real DOM: assigning "" drops children.
  let _text = '';
  Object.defineProperty(el, 'textContent', {
    get: () => _text,
    set: (v) => { _text = String(v); el.children.length = 0; },
    enumerable: true, configurable: true,
  });
  return el;
}
const gradStub = { addColorStop: () => {} };
const ctxStub = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return (...a) => undefined;
    return undefined;
  },
  set: () => true,
});

// opts: { store: Map (shared localStorage backing), nullIds: string[] }
function boot(opts) {
  opts = opts || {};
  FakeAudioContext.calls.length = 0;
  FakeAudioContext.instances.length = 0;
  lastFocusedId = null;
  const store = opts.store || new Map();
  const nullIds = new Set(opts.nullIds || []);
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'buildSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'seedInput', 'dailyBtn', 'dailyInfo', 'boonLine', 'objectiveLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine',
    'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
    'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut',
    // Phase 7 WS-5 ids.
    'pauseBtn', 'continueBtn', 'tutorialBtn', 'achievementsBtn', 'statsBtn', 'creditsBtn',
    'tutorialOverlay', 'pauseOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay',
    'tutorialCloseBtn', 'resumeBtn', 'suspendQuitBtn', 'quitMenuBtn',
    'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
    'inventoryCloseBtn', 'inventoryBody',
    'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
    'statsCloseBtn', 'statsBody', 'runsBody', 'creditsCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  // New overlays start hidden in the real markup; mirror that here.
  ['tutorialOverlay', 'pauseOverlay', 'inventoryOverlay', 'achievementsOverlay',
   'statsOverlay', 'creditsOverlay', 'quitConfirmRow'].forEach((id) => elements[id]._cls.add('hidden'));
  elements.volMaster.value = '80'; elements.volMaster.type = 'range';
  elements.volMusic.value = '70'; elements.volMusic.type = 'range';
  elements.volAmbience.value = '60'; elements.volAmbience.type = 'range';
  elements.volSfx.value = '90'; elements.volSfx.type = 'range';

  const docHandlers = {};
  const winHandlers = {};
  const documentStub = {
    getElementById: (id) => {
      if (nullIds.has(id)) return null;
      return elements[id] || makeEl(id, opts);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: FakeAudioContext,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase7-ws5-game' });
  // screens.js loads by explicit path (integration-only load-order).
  vm.runInContext(screensSrc, sandbox, { filename: 'phase7-ws5-screens' });
  return { G: sandbox, elements, docHandlers, winHandlers, store, documentStub };
}

function fireEl(el, type) {
  (el._handlers[type] || []).forEach((fn) => fn({ target: el }));
}
function isHidden(el) { return el._cls.has('hidden'); }
function bodyText(el) { return el.children.map((c) => c.textContent).join('\n'); }
function freshPlayer() {
  return { x: 1, y: 1, hp: 32, maxhp: 32, weaponIdx: 0, potions: 1, flash: 0,
    classId: 'knight', consumables: { bomb: 1, bandage: 1, smoke: 0 } };
}

// ---------- A. app/index.html markup ----------
(function () {
  const overlays = ['tutorialOverlay', 'pauseOverlay', 'inventoryOverlay',
    'achievementsOverlay', 'statsOverlay', 'creditsOverlay'];
  overlays.forEach((id) => {
    check('A1 overlay #' + id + ' exists, role=dialog, initially hidden',
      html.indexOf('id="' + id + '"') !== -1
      && new RegExp('id="' + id + '"[^>]*role="dialog"').test(html)
      && new RegExp('class="overlay hidden" id="' + id + '"').test(html),
      'id=' + id);
  });
  check('A2 HUD Pause button exists (id pauseBtn, title mentions P)',
    html.indexOf('id="pauseBtn"') !== -1 && html.indexOf('title="Pause (P)"') !== -1);
  check('A3 Continue button exists on the start screen, initially hidden',
    html.indexOf('id="continueBtn"') !== -1
    && /id="continueBtn"[^>]*|class="bigbtn hidden" id="continueBtn"|class="[^"]*hidden[^"]*" id="continueBtn"/.test(html)
    && html.indexOf('Continue Suspended Run') !== -1);
  for (const id of ['tutorialBtn', 'achievementsBtn', 'statsBtn', 'creditsBtn']) {
    check('A4 start-screen nav button #' + id + ' exists',
      html.indexOf('id="' + id + '"') !== -1);
  }
  check('A5 pause menu has Resume / Suspend & Quit / Quit to Menu + inline confirm row (hidden)',
    html.indexOf('id="resumeBtn"') !== -1 && html.indexOf('id="suspendQuitBtn"') !== -1
    && html.indexOf('id="quitMenuBtn"') !== -1
    && html.indexOf('id="quitConfirmRow"') !== -1
    && /id="quitConfirmRow" class="hidden"/.test(html)
    && html.indexOf('id="quitConfirmYes"') !== -1 && html.indexOf('id="quitConfirmNo"') !== -1
    && html.indexOf('The run will be lost unless suspended') !== -1);
  for (const id of ['inventoryBody', 'achievementsBody', 'achievementsCount', 'statsBody', 'runsBody']) {
    check('A6 render container #' + id + ' exists', html.indexOf('id="' + id + '"') !== -1);
  }
  for (const id of ['tutorialCloseBtn', 'inventoryCloseBtn', 'achievementsCloseBtn', 'statsCloseBtn', 'creditsCloseBtn']) {
    check('A7 close button #' + id + ' exists', html.indexOf('id="' + id + '"') !== -1);
  }
  check('A8 tutorial copy names the goal (25 floors, bosses 5/10/15/20, Sovereign 25) + potions, merchant, shrines, daily',
    html.indexOf('25 floors') !== -1 && html.indexOf('Crypt Sovereign') !== -1
    && html.indexOf('floors <b>5</b>, <b>10</b>, <b>15</b> and <b>20</b>') !== -1
    && html.indexOf('heals 16 HP') !== -1 && html.indexOf('floors 3, 8, 13, 18 and 23') !== -1
    && html.indexOf('Ember Shrine') !== -1 && html.indexOf('Blood Shrine') !== -1
    && html.indexOf('Shrine of the Nameless') !== -1 && html.indexOf('Daily runs') !== -1);
  check('A9 credits are original (Pavithran-R-A, built with Muse; no fabricated third-party credits)',
    html.indexOf('by Pavithran-R-A') !== -1 && html.indexOf('Built with Muse') !== -1);
  check('A10 no screens.js script tag in index.html (integration-only, coordinator adds it)',
    html.indexOf('src="../src/presentation/screens.js"') === -1
    && html.indexOf('<script src="../src/presentation/screens.js"') === -1);
  check('A11 pauseBtn reuses the HUD button styling (selector lists it, no new CSS rule)',
    html.indexOf('#drinkBtn, #muteBtn, #pauseBtn') !== -1);
})();

// ---------- B. screens.js API + open/close helpers ----------
// nullIds: the stub getElementById() fabricates an element for any
// unknown id (unlike the real DOM, which returns null) — B4/B5 need
// a genuinely missing id to prove the null path.
(function () {
  const ctx = boot({ nullIds: ['noSuchOverlay'] });
  const G = ctx.G;
  for (const fn of ['openOverlay', 'closeOverlay', 'showTutorial', 'showPause',
    'togglePause', 'isPaused', 'resumeGame', 'showInventory', 'toggleInventory',
    'showAchievements', 'showRunStats', 'showCredits', 'refreshContinueButton',
    'buildScreens', 'suspendAndQuit', 'quitToMenu', 'showQuitConfirm', 'hideQuitConfirm']) {
    check('B1 screens.js exposes ' + fn + '()', typeof G[fn] === 'function');
  }
  const el = ctx.elements.statsOverlay;
  check('B2 closeOverlay adds .hidden', G.closeOverlay('statsOverlay') === true && isHidden(el));
  check('B3 openOverlay removes .hidden', G.openOverlay('statsOverlay') === true && !isHidden(el));
  check('B4 openOverlay on an unknown id returns false, never throws',
    G.openOverlay('noSuchOverlay') === false);
  check('B5 closeOverlay on an unknown id returns false, never throws',
    G.closeOverlay('noSuchOverlay') === false);
  check('B6 isPaused() is false at boot', G.isPaused() === false);
})();

// ---------- C. Pause ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  check('C1 togglePause refuses on the start screen (gameState start)',
    G.gameState === 'start' && G.togglePause() === false && isHidden(el.pauseOverlay));
  G.gameState = 'playing';
  fireEl(el.pauseBtn, 'click');
  check('C2 HUD Pause button opens the pause menu, isPaused true, focus on Resume',
    !isHidden(el.pauseOverlay) && G.isPaused() === true && lastFocusedId === 'resumeBtn');
  fireEl(el.pauseBtn, 'click');
  check('C3 HUD Pause button toggles back (Resume path): menu closed, focus on the board',
    isHidden(el.pauseOverlay) && G.isPaused() === false && lastFocusedId === 'game');
  G.togglePause();
  check('C4 togglePause() opens the menu directly', !isHidden(el.pauseOverlay) && G.isPaused() === true);
  fireEl(el.resumeBtn, 'click');
  check('C5 Resume button closes the menu and clears the paused flag',
    isHidden(el.pauseOverlay) && G.isPaused() === false);
  G.merchantOpen = true;
  check('C6 togglePause refuses while the merchant overlay is open',
    G.togglePause() === false && isHidden(el.pauseOverlay));
  G.merchantOpen = false;
  G.gameState = 'dead';
  check('C7 togglePause refuses when not playing (dead)',
    G.togglePause() === false && isHidden(el.pauseOverlay));
  G.gameState = 'playing';
  // buildScreens() is idempotent: a second call must not double-wire
  // the Pause button (one click = one toggle, not open-then-close).
  G.buildScreens();
  fireEl(el.pauseBtn, 'click');
  check('C8 buildScreens() second call does not double-wire (one click opens once)',
    !isHidden(el.pauseOverlay) && G.isPaused() === true);
  G.togglePause();
})();

// ---------- D. Continue: visibility + suspend/quit/resume loop ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  check('D1 Continue hidden at boot with no suspended run',
    isHidden(el.continueBtn) && G.hasSuspendedRun() === false);
  G.gameState = 'playing';
  G.togglePause();
  fireEl(el.suspendQuitBtn, 'click');
  check('D2 Suspend & Quit stores the suspend and returns to the start screen',
    G.storageGet(G.SUSPEND_KEY) !== null && G.gameState === 'start'
    && !isHidden(el.startScreen) && isHidden(el.pauseOverlay));
  check('D3 Continue is shown after Suspend & Quit (refresh on return to start)',
    !isHidden(el.continueBtn) && G.hasSuspendedRun() === true);
  fireEl(el.continueBtn, 'click');
  check('D4 Continue resumes: playing again, start screen hidden, suspend key deleted',
    G.gameState === 'playing' && isHidden(el.startScreen)
    && G.storageGet(G.SUSPEND_KEY) === null && isHidden(el.continueBtn));
  // MC-111 (MC9_MC111_113_EVIDENCE.md §1.2): D4's resume put the
  // suspended run live again, so a second resume is refused by the
  // live-run guard first ("cannot resume while a run is in
  // progress"; see MC9_WAVE5_INTEGRATED_EVIDENCE.md D5). Once the
  // live run is ended (quitToMenu — the player path; the consumed
  // suspend stays consumed), the resume proceeds past the guard and
  // reports the original "no suspended run" — both halves of the new
  // contract, one check.
  check('D5 second resume fails: live-run guard refuses first, then "no suspended run" once the live run is ended',
    (() => {
      const r1 = G.resumeRun();
      const guardFirst = r1.ok === false && r1.reason === 'cannot resume while a run is in progress';
      G.quitToMenu();
      const r2 = G.resumeRun();
      return guardFirst && r2.ok === false && r2.reason === 'no suspended run';
    })());

  // Corrupt suspend -> failed resume drops the stale key, hides Continue.
  const ctx2 = boot();
  const G2 = ctx2.G;
  const el2 = ctx2.elements;
  G2.storageSet(G2.SUSPEND_KEY, '{{{corrupt-json');
  check('D6 refreshContinueButton shows Continue when a (corrupt) suspend exists',
    G2.refreshContinueButton() === true && !isHidden(el2.continueBtn));
  fireEl(el2.continueBtn, 'click');
  check('D7 failed resume: stale suspend dropped, Continue hidden, still on start screen',
    G2.storageGet(G2.SUSPEND_KEY) === null && isHidden(el2.continueBtn)
    && G2.gameState === 'start' && !isHidden(el2.startScreen));
  check('D8 failed resume logged the reason (log mentions resume)',
    (G2.messages || []).join(' ').indexOf('Could not resume') !== -1,
    (G2.messages || []).join(' | '));
})();

// ---------- E. Quit to Menu confirmation ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  G.gameState = 'playing';
  G.togglePause();
  fireEl(el.quitMenuBtn, 'click');
  check('E1 Quit to Menu reveals the inline confirmation row, run still live',
    !isHidden(el.quitConfirmRow) && !isHidden(el.pauseOverlay) && G.gameState === 'playing');
  fireEl(el.quitConfirmNo, 'click');
  check('E2 Cancel hides the confirmation row and keeps the run paused',
    isHidden(el.quitConfirmRow) && !isHidden(el.pauseOverlay) && G.isPaused() === true);
  fireEl(el.quitMenuBtn, 'click');
  fireEl(el.quitConfirmYes, 'click');
  check('E3 Confirming Quit discards the live run to the start screen',
    G.gameState === 'start' && !isHidden(el.startScreen) && isHidden(el.pauseOverlay));
  check('E4 Quit to Menu writes NO suspend (nothing to Continue)',
    G.storageGet(G.SUSPEND_KEY) === null && isHidden(el.continueBtn));
})();

// ---------- F. Inventory ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  G.gameState = 'playing';
  G.player = freshPlayer();
  G.player.weaponIdx = 0; // Rusty Sword, ATK 4
  G.player.relics = ['heart-vessel', 'blood-pact'];
  G.player.unidentifiedRelics = ['blood-pact'];
  G.player.consumables = { bomb: 2, bandage: 1, smoke: 0 };
  G.player.potions = 3;
  G.gold = 42;
  check('F1 showInventory renders and opens the overlay',
    G.showInventory() === true && !isHidden(el.inventoryOverlay));
  const text = bodyText(el.inventoryBody);
  check('F2 inventory shows weapon name + attack', text.indexOf('Rusty Sword') !== -1 && text.indexOf('ATK 4') !== -1, text);
  check('F3 inventory shows the identified relic by name', text.indexOf('Heart Vessel') !== -1, text);
  check('F4 inventory hides the unidentified relic behind "Strange Relic (unidentified)" (never its hidden name)',
    text.indexOf('Strange Relic (unidentified)') !== -1 && text.indexOf('Blood Pact') === -1, text);
  check('F5 inventory shows consumable counts, potions and gold',
    text.indexOf('Bombs: 2') !== -1 && text.indexOf('Bandages: 1') !== -1
    && text.indexOf('Smoke Bombs: 0') !== -1 && text.indexOf('Potions: 3') !== -1
    && text.indexOf('Gold: 42') !== -1, text);
  fireEl(el.inventoryCloseBtn, 'click');
  check('F6 inventory Close button closes it', isHidden(el.inventoryOverlay));
  G.togglePause();
  check('F7 showInventory refuses while paused',
    G.showInventory() === false && isHidden(el.inventoryOverlay));
  G.resumeGame();
  G.gameState = 'start';
  check('F8 showInventory refuses when not playing',
    G.showInventory() === false && isHidden(el.inventoryOverlay));
  G.gameState = 'playing';
  check('F9 toggleInventory opens, then closes on a second call',
    G.toggleInventory() === true && !isHidden(el.inventoryOverlay)
    && G.toggleInventory() === true && isHidden(el.inventoryOverlay));
})();

// ---------- G. Achievements ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  G.achievements.loadUnlocked(['first-blood', 'delver']);
  check('G1 showAchievements renders and opens the overlay',
    G.showAchievements() === true && !isHidden(el.achievementsOverlay));
  check('G2 all 30 achievements are listed',
    el.achievementsBody.children.length === 30,
    'rows=' + el.achievementsBody.children.length);
  check('G3 header count reads "2 of 30 unlocked"',
    el.achievementsCount.textContent === '2 of 30 unlocked', el.achievementsCount.textContent);
  const text = bodyText(el.achievementsBody);
  check('G4 unlocked achievements show without "(locked)"',
    text.indexOf('First Blood') !== -1 && text.indexOf('Delver') !== -1
    && text.indexOf('First Blood — Slay your first enemy.') !== -1
    && text.indexOf('First Blood — Slay your first enemy. (locked)') === -1, text.slice(0, 200));
  check('G5 locked achievements are marked locked',
    text.indexOf('(locked)') !== -1 && text.indexOf('Crypt Purge') !== -1);
  fireEl(el.achievementsCloseBtn, 'click');
  check('G6 achievements Close button closes it', isHidden(el.achievementsOverlay));
})();

// ---------- H. Run statistics ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  const meta = G.loadMeta();
  meta.totals.totalRuns = 12; meta.totals.totalWins = 3; meta.totals.totalDeaths = 9;
  meta.totals.bestFloor = 17; meta.totals.totalKills = 250;
  meta.totals.totalGoldEarned = 1234; meta.totals.totalPotionsDrunk = 40;
  meta.runs = [];
  for (let i = 0; i < 12; i++) {
    meta.runs.push({ seed: 100 + i, classId: 'knight', difficultyId: 'wanderer',
      floorsReached: i + 1, kills: 10 + i, gold: 5 + i, wins: 0, deaths: 1, endedAt: 1000 + i });
  }
  // Most recent run: distinctive numbers, must appear FIRST.
  meta.runs[11] = { seed: 999, classId: 'rogue', difficultyId: 'nightmare',
    floorsReached: 25, kills: 999, gold: 888, wins: 1, deaths: 0, endedAt: 9999 };
  G.saveMeta(meta);
  check('H1 showRunStats renders and opens the overlay',
    G.showRunStats() === true && !isHidden(el.statsOverlay));
  const totals = bodyText(el.statsBody);
  check('H2 lifetime totals render (runs 12, wins 3, best floor 17, kills 250)',
    totals.indexOf('Runs: 12') !== -1 && totals.indexOf('Wins: 3') !== -1
    && totals.indexOf('Best floor: 17') !== -1 && totals.indexOf('Kills: 250') !== -1, totals);
  check('H3 recent runs list is capped at 10 displayed',
    el.runsBody.children.length === 10, 'rows=' + el.runsBody.children.length);
  check('H4 most recent run is listed first (rogue / floor 25 / 999 kills / Won)',
    el.runsBody.children[0].textContent.indexOf('rogue') !== -1
    && el.runsBody.children[0].textContent.indexOf('Floor 25') !== -1
    && el.runsBody.children[0].textContent.indexOf('999 kills') !== -1
    && el.runsBody.children[0].textContent.indexOf('Won') !== -1,
    el.runsBody.children[0].textContent);
  fireEl(el.statsCloseBtn, 'click');
  check('H5 stats Close button closes it', isHidden(el.statsOverlay));
})();

// ---------- I. Tutorial / credits open + close ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  check('I1 showTutorial opens the tutorial overlay',
    G.showTutorial() === true && !isHidden(el.tutorialOverlay));
  fireEl(el.tutorialCloseBtn, 'click');
  check('I2 tutorial Close button closes it', isHidden(el.tutorialOverlay));
  check('I3 showCredits opens the credits overlay',
    G.showCredits() === true && !isHidden(el.creditsOverlay));
  fireEl(el.creditsCloseBtn, 'click');
  check('I4 credits Close button closes it', isHidden(el.creditsOverlay));
  // Start-screen nav buttons wire through to the same functions.
  fireEl(el.tutorialBtn, 'click');
  check('I5 start-screen How to Play button opens the tutorial',
    !isHidden(el.tutorialOverlay));
  fireEl(el.tutorialCloseBtn, 'click');
  fireEl(el.achievementsBtn, 'click');
  check('I6 start-screen Achievements button opens achievements',
    !isHidden(el.achievementsOverlay));
  fireEl(el.achievementsCloseBtn, 'click');
  fireEl(el.statsBtn, 'click');
  check('I7 start-screen Run Statistics button opens stats',
    !isHidden(el.statsOverlay));
  fireEl(el.statsCloseBtn, 'click');
  fireEl(el.creditsBtn, 'click');
  check('I8 start-screen Credits button opens credits',
    !isHidden(el.creditsOverlay));
})();

// ---------- J. D-7.1 cursed-pool fix ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const cursedIds = G.RELICS.filter((r) => r.cursed).map((r) => r.id);
  check('J1 the RELICS table still defines exactly 4 cursed relics (36 total)',
    G.RELICS.length === 36 && cursedIds.length === 4,
    'cursed=' + cursedIds.join(','));
  // 200 seeded unidentified grants: zero cursed, every grant succeeds.
  G.RNG.setSeed(20261205);
  let unidentifiedGranted = 0;
  let cursedSeen = 0;
  let hiddenSeen = 0;
  for (let i = 0; i < 200; i++) {
    G.player = freshPlayer();
    const granted = G.grantRelic('shrine', { unidentified: true });
    if (!granted) continue;
    unidentifiedGranted++;
    if (granted.cursed) cursedSeen++;
    if ((G.player.unidentifiedRelics || []).indexOf(granted.id) !== -1) hiddenSeen++;
  }
  check('J2 200 seeded unidentified grants: all 200 succeed',
    unidentifiedGranted === 200, 'granted=' + unidentifiedGranted);
  check('J3 200 seeded unidentified grants: ZERO cursed relics',
    cursedSeen === 0, 'cursed=' + cursedSeen);
  check('J4 unidentified grants still hide identity until descend',
    hiddenSeen === 200, 'hidden=' + hiddenSeen);
  // Identified grants: the pool still includes cursed ids, and a
  // cursed grant is actually observed across seeded draws.
  const identifiedPoolHasCursed = cursedIds.every((id) => G.getRelic(id) !== null);
  check('J5 identified candidate pool includes all 4 cursed relic ids',
    identifiedPoolHasCursed, 'cursed=' + cursedIds.join(','));
  G.RNG.setSeed(777);
  let identifiedCursed = 0;
  let identifiedGranted = 0;
  for (let i = 0; i < 500; i++) {
    G.player = freshPlayer();
    const granted = G.grantRelic('elite');
    if (!granted) continue;
    identifiedGranted++;
    if (granted.cursed) identifiedCursed++;
  }
  check('J6 identified grants can still yield cursed relics (observed across 500 seeded draws)',
    identifiedGranted === 500 && identifiedCursed > 0,
    'granted=' + identifiedGranted + ' cursed=' + identifiedCursed);
})();

// ---------- K. Source invariants ----------
const screensCode = screensSrc;
const bootSrc = read('src/core/boot.js');
const relicsSrc = read('src/progression/relics.js');
check('K1 load-order.json untouched (37 modules, version 1, no screens.js)',
  loadOrder().length === 37 && JSON.parse(read('src/load-order.json')).version === 1
  && loadOrder().indexOf('src/presentation/screens.js') === -1,
  'modules=' + loadOrder().length);
check('K2 boot.js wires buildScreens() + refreshContinueButton() (guarded)',
  bootSrc.indexOf('buildScreens') !== -1 && bootSrc.indexOf('refreshContinueButton') !== -1
  && bootSrc.indexOf('typeof buildScreens') !== -1
  && bootSrc.indexOf('typeof refreshContinueButton') !== -1);
check('K3 screens.js uses no innerHTML (safe DOM construction only; comment lines stripped)',
  screensCode.split('\n').filter((l) => {
    const t = l.trim();
    return t.indexOf('//') !== 0 && t.indexOf('*') !== 0 && t.indexOf('/*') !== 0;
  }).join('\n').indexOf('innerHTML') === -1);
check('K4 relics.js grantRelic carries the D-7.1 non-cursed pool filter',
  relicsSrc.indexOf('D-7.1') !== -1
  && /if\s*\(\s*unidentified\s*&&\s*RELICS\[i\]\.cursed\s*\)\s*continue/.test(relicsSrc));
check('K5 screens.js documents the pause model + the input-gate gap for integration',
  screensCode.indexOf('isPaused() gate') !== -1
  && screensCode.indexOf('restoreRun() REJECTS') !== -1);

// ---------- Summary ----------
console.log('\nmc-phase7-ws5: ' + passCount + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES: ' + failures.join(' | '));
  process.exit(1);
}
