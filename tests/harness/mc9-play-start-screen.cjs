'use strict';
// THE MOSSY CRYPT — W-PLAY (MC9 play audit) regression checks.
//
// The live Electron play audit (2026-12-06, seed 80013/80051) found the
// start screen unusable as loaded at 1280x800:
//   (1) the start card (max-height 100dvh) is taller than the stage it
//       lives in, so its bottom row — How to Play / Achievements / Run
//       Statistics / Credits — sits below the stage/log boundary
//       (y 714-752 vs overlay ending at 708) and clicks land on #log;
//   (2) the boot focus on startBtn scrolls the card to its bottom, so
//       the title and class picker are above the viewport at load
//       (card scrollTop 603 = max, h1 577px above the viewport);
//   (3) Enter / Space on the start screen always starts the run (the
//       handler preventDefaults + dispatches "start"), so a keyboard-only
//       player can never activate those four buttons (verified live:
//       focus on tutorialBtn + Enter started a run).
//
// Fixes under test:
//   F1 app/index.html — `.overlay .card{ max-height:calc(100% - 32px); }`
//      caps overlay cards to the overlay (stage) height. The base .card
//      rule is untouched (mc-phase7-ws1 A2 / mc-phase7-integration still
//      assert its 100dvh value).
//   F2 src/presentation/screens.js + src/core/boot.js —
//      _scrollStartCardToTop() resets the start card to scrollTop 0 at
//      boot and whenever the start screen regains focus after an overlay
//      closes. Focus stays on startBtn.
//   F3 src/platform/input.js — Enter / Space while focus is on one of
//      the four informational buttons activates THAT button via an
//      explicit el.click() (the live probe showed the native click does
//      NOT fire for a dispatched Enter keydown even with no
//      preventDefault, so relying on native activation would leave Enter
//      broken). preventDefault cancels the native attempt so the button
//      activates exactly once; held keys are edge-triggered. startBtn /
//      dailyBtn / continueBtn keep the dispatch path (their clicks also
//      start/resume, and the type-a-seed, Tab, Enter flow depends on it).
//
// Usage: node tests/harness/mc9-play-start-screen.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

const gradStub = { addColorStop: () => {} };
function makeCtxStub() {
  const stub = {
    setTransform: () => {}, createRadialGradient: () => gradStub,
    createLinearGradient: () => gradStub,
    getImageData: () => ({ data: [0, 0, 0, 255] }),
    measureText: () => ({ width: 10 }),
  };
  for (const m of ['clearRect', 'fillRect', 'strokeRect', 'fillText', 'strokeText',
    'beginPath', 'arc', 'fill', 'drawImage', 'save', 'restore',
    'translate', 'scale', 'moveTo', 'lineTo', 'closePath', 'stroke',
    'quadraticCurveTo', 'bezierCurveTo', 'rect', 'ellipse']) stub[m] = () => {};
  return stub;
}

function boot() {
  const ctxStub = makeCtxStub();
  const elements = {};
  const focusLog = [];
  const documentStub = {
    activeElement: null,
    title: 'The Mossy Crypt',
    getElementById: (id) => elements[id] || null,
    // The start card: the one element _scrollStartCardToTop touches.
    // Pre-scrolled to 603 (the measured at-load value on the unfixed
    // build) so the boot reset is actually exercised.
    querySelector: (sel) => (sel === '#startScreen .card' ? elements.startCard : null),
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('light'),
  };
  const docHandlers = {};
  function makeEl(id, tag) {
    const el = {
      id, tagName: tag || 'DIV', textContent: '', innerHTML: '', style: {},
      children: [], clientWidth: 1280, clientHeight: 628,
      scrollTop: 0, scrollHeight: 1367,
      _cls: new Set(), _handlers: {},
      classList: {
        add: (c) => el._cls.add(c),
        remove: (c) => el._cls.delete(c),
        contains: (c) => el._cls.has(c),
      },
      addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
      // Real buttons have .click(); the game (input.js F3) activates a
      // focused button explicitly with it, so the stub must too.
      click: () => { (el._handlers.click || []).forEach((fn) => fn()); },
      setAttribute: (k, v) => { el[k] = v; },
      focus: () => { focusLog.push(id); documentStub.activeElement = el; },
      getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
      getContext: () => ctxStub,
    };
    return el;
  }
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen',
    'startBtn', 'againBtn', 'drinkBtn', 'muteBtn', 'hpnum', 'hpfill',
    'floorNum', 'goldNum', 'killNum', 'weapName', 'atkNum', 'potNum',
    'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'sumTurns',
    'runSummaryLine', 'buildSummaryLine', 'newAchievementsLine', 'touch',
    'diffName', 'classSelect', 'seedInput', 'dailyBtn', 'dailyInfo', 'boonLine',
    'objectiveLine', 'deathRecapLine', 'competenceLine', 'personalBestsLine',
    'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
    'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut',
    'pauseBtn', 'continueBtn', 'tutorialBtn', 'achievementsBtn', 'statsBtn', 'creditsBtn',
    'tutorialOverlay', 'pauseOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'quitConfirmRow',
    'tutorialCloseBtn', 'resumeBtn', 'suspendQuitBtn', 'quitMenuBtn',
    'quitConfirmYes', 'quitConfirmNo', 'inventoryCloseBtn', 'inventoryBody',
    'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
    'statsCloseBtn', 'statsBody', 'runsBody', 'creditsCloseBtn',
    'merchantOverlay', 'merchantGold', 'merchantStock',
    'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'consBomb', 'consBandage', 'consSmoke', 'bossTelegraphLine', 'bossTelegraphStat'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  ['tutorialBtn', 'achievementsBtn', 'statsBtn', 'creditsBtn', 'dailyBtn',
   'startBtn', 'againBtn', 'continueBtn'].forEach((id) => { elements[id].tagName = 'BUTTON'; });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  ['tutorialOverlay', 'pauseOverlay', 'inventoryOverlay', 'achievementsOverlay',
   'statsOverlay', 'creditsOverlay', 'quitConfirmRow'].forEach((id) => elements[id]._cls.add('hidden'));
  // The start card itself (not an id in the markup — selected by class).
  elements.startCard = makeEl('startCard');
  elements.startCard.scrollTop = 603; // the unfixed at-load value
  elements.startCard.scrollHeight = 1367;
  elements.startCard.clientHeight = 764;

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
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800,
    devicePixelRatio: 1,
  };
  const winHandlers = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'index.html-game' });
  return { G: sandbox, docHandlers, elements, focusLog, documentStub };
}
function keydown(ctx, key, opts) {
  const ev = { key, repeat: !!(opts && opts.repeat),
    target: ctx.documentStub.activeElement, preventDefault: () => { ev.defaultPrevented = true; } };
  (ctx.docHandlers.keydown || []).forEach((fn) => fn(ev));
  return ev;
}
// The game activates a focused informational button explicitly with
// el.click() (input.js F3), so no native-activation simulation is
// needed here: the click is delivered by the game code itself, in the
// vm exactly as in a real browser. pressKey is just keydown.
function pressKey(ctx, key, opts) { return keydown(ctx, key, opts); }
function isHidden(el) { return el._cls.has('hidden'); }

// ---------- F1: overlay cards cap to the overlay height ----------
{
  const rule = /\.overlay\s+\.card\s*\{\s*max-height\s*:\s*calc\(100%\s*-\s*32px\)\s*;\s*\}/.test(html);
  check('P-PLAY-F1 overlay cards cap to the overlay height (.overlay .card max-height calc(100% - 32px))', rule);
  check('P-PLAY-F1b base .card rule still caps to the viewport (100dvh) — harness contract kept',
    /\.card\s*\{[^}]*max-height\s*:\s*calc\(100dvh\s*-\s*32px\)/.test(html));
}

// ---------- F2: start card shows its top at boot ----------
{
  const ctx = boot();
  const { G, elements, focusLog } = ctx;
  check('P-PLAY-F2a startBtn still focused at boot', focusLog[0] === 'startBtn', 'first focus=' + focusLog[0]);
  check('P-PLAY-F2b start card scrollTop reset to 0 at boot (was 603 pre-fix)',
    elements.startCard.scrollTop === 0, 'scrollTop=' + elements.startCard.scrollTop);
  check('P-PLAY-F2c game still on the start screen after boot', G.gameState === 'start', G.gameState);
}

// ---------- F3: Enter / Space on the informational buttons opens them ----------
{
  const ctx = boot();
  const { G, elements } = ctx;
  // Enter on How to Play: opens the tutorial, does NOT start a run.
  elements.tutorialBtn.focus();
  const ev1 = pressKey(ctx, 'Enter');
  check('P-PLAY-F3a Enter on tutorialBtn opens the tutorial (no run start)',
    G.gameState === 'start' && !isHidden(elements.tutorialOverlay),
    'state=' + G.gameState + ' tutorialHidden=' + isHidden(elements.tutorialOverlay));
  check('P-PLAY-F3b Enter on tutorialBtn preventDefaults (native attempt cancelled; the explicit .click() is the single activation)',
    !!ev1.defaultPrevented, 'defaultPrevented=' + !!ev1.defaultPrevented);
  G._closeScreen('tutorialOverlay');
  check('P-PLAY-F3c closing the tutorial returns the card to its top',
    elements.startCard.scrollTop === 0, 'scrollTop=' + elements.startCard.scrollTop);
  check('P-PLAY-F3d closing the tutorial returns focus to startBtn',
    ctx.focusLog[ctx.focusLog.length - 1] === 'startBtn', 'last focus=' + ctx.focusLog[ctx.focusLog.length - 1]);
  // Space on Run Statistics: opens stats, does NOT start a run.
  elements.statsBtn.focus();
  pressKey(ctx, ' ');
  check('P-PLAY-F3e Space on statsBtn opens Run Statistics (no run start)',
    G.gameState === 'start' && !isHidden(elements.statsOverlay),
    'state=' + G.gameState + ' statsHidden=' + isHidden(elements.statsOverlay));
  G._closeScreen('statsOverlay');
  // Enter on Achievements / Credits.
  elements.achievementsBtn.focus();
  pressKey(ctx, 'Enter');
  check('P-PLAY-F3f Enter on achievementsBtn opens Achievements (no run start)',
    G.gameState === 'start' && !isHidden(elements.achievementsOverlay),
    'state=' + G.gameState);
  G._closeScreen('achievementsOverlay');
  elements.creditsBtn.focus();
  pressKey(ctx, 'Enter');
  check('P-PLAY-F3g Enter on creditsBtn opens Credits (no run start)',
    G.gameState === 'start' && !isHidden(elements.creditsOverlay),
    'state=' + G.gameState);
  G._closeScreen('creditsOverlay');
  // A held Enter (repeat) must not re-activate: edge-triggered, like
  // the rest of the handler. Fresh boot, tutorial closed: repeat Enter
  // on tutorialBtn leaves it closed.
  elements.tutorialBtn.focus();
  pressKey(ctx, 'Enter', { repeat: true });
  check('P-PLAY-F3h2 held (repeat) Enter on tutorialBtn does not activate',
    G.gameState === 'start' && isHidden(elements.tutorialOverlay),
    'state=' + G.gameState + ' tutorialHidden=' + isHidden(elements.tutorialOverlay));
}

// ---------- No regression: Enter on startBtn still starts the run ----------
{
  const ctx = boot();
  const { G, elements } = ctx;
  elements.startBtn.focus();
  pressKey(ctx, 'Enter');
  check('P-PLAY-F3h Enter on startBtn still starts the run (Phase 2 fix kept)',
    G.gameState === 'playing', 'state=' + G.gameState);
}

console.log(failures.length === 0 ? 'ALL PLAY START-SCREEN CHECKS PASSED' : 'PLAY START-SCREEN FAILING: ' + failures.length);
process.exit(failures.length ? 1 : 0);
