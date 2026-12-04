'use strict';
// THE MOSSY CRYPT — Phase 7 WS-3 harness (focus trap + keyboard nav, D-7.6).
//
// Proves, in the vm-loaded game script (load-game.cjs) plus the new
// WS-3 module src/presentation/focus.js appended by EXPLICIT PATH
// (never via load-order.json — load-order is integration-only, and the
// harness asserts focus.js is absent from it, §H7):
//
//   A. Module API + stub-DOM robustness: trapFocus/releaseFocus/
//      getFocusTrapState exist; null/undefined/non-object overlays,
//      release-with-no-trap, and an overlay with no querySelectorAll
//      and no explicit list never throw; the explicit-list path works
//      on a bare stub overlay.
//   B. Tab cycling: forward Tab wraps last->first, Shift+Tab reverses,
//      Tab never escapes to a background element, non-Tab keys are
//      ignored, Tab is preventDefaulted while trapped.
//   C. Focusable filtering: .hidden, tabindex="-1", disabled and
//      display:none elements are skipped by discovery.
//   D. Replacement + release: trapping a second overlay replaces the
//      first (only the topmost traps); release restores focus to the
//      invoker; release-with-no-trap is a no-op.
//   E. Wiring — start/end/daily: boot traps the start overlay on
//      startBtn; startGame releases it and focuses the canvas;
//      showEnd traps the end overlay on againBtn; startDailyRun
//      releases the trap too.
//   F. Wiring — merchant (genuine path: floor 3 genFloor places the
//      merchant, player moved adjacent, openMerchant): open traps on
//      the first buy button; close releases and returns focus to the
//      canvas; Esc closes the merchant (G14 carve-out) and is a no-op
//      everywhere else.
//   G. Wiring — canvas error (noCtx boot): error overlay traps while
//      visible; dismissing it releases the trap and re-traps the start
//      screen; a failed retry re-traps the error overlay.
//   H. Static HTML: canvas keeps tabindex="-1"; the four overlays
//      carry dialog/alertdialog roles + aria-modal; script tags are
//      untouched (37 = base load-order count).
//   I. Gameplay keys unaffected: with no trap active, Tab is not
//      intercepted and focus stays on the canvas.
//
// The stub DOM models the mc-phase6-ws3 stub, extended with focus()
// (which tracks document.activeElement), getAttribute/setAttribute,
// a querySelectorAll shim on overlay elements (children filtered by a
// tiny selector matcher), and getClientRects. Timers are captured and
// never fire; a minimal FakeAC keeps audio() from throwing.
//
// Usage: node tests/harness/mc-phase7-ws3.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { gameScript, gameHtml, loadOrder } = require('./load-game.cjs');
// WS-3 module load: focus.js is spliced in AFTER interface.js and
// BEFORE renderer.js — the D-7.10 integration position — NOT appended
// at the end. Appending after boot.js breaks it: function declarations
// hoist, so boot.js CAN call trapFocus at load, but focus.js's
// top-level `var` initializers then run after boot.js and wipe the
// trap state (and re-arm the listener flag, double-registering the
// Tab handler). Loading here, before boot.js, is the real order.
const script = loadOrder().map((rel) => {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const chunk = '\n// ---- ' + rel + ' ----\n' + src;
  if (rel === 'src/presentation/interface.js') {
    return chunk
      + '\n// ---- src/presentation/focus.js (WS-3, explicit path) ----\n'
      + fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'focus.js'), 'utf8');
  }
  return chunk;
}).join('\n');

// ---------- recording canvas context ----------
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') {
      return (...a) => ({ addColorStop: () => {} });
    }
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return (...a) => {};
    return undefined;
  },
  set: () => true,
});

// ---------- stub DOM ----------
function boot(opts) {
  opts = opts || {};
  const noCtx = !!opts.noCtx;
  const docHandlers = {};
  const focusLog = [];
  // doc is created first so makeEl's focus() can close over it.
  const documentStub = {
    activeElement: null,
    title: 'The Mossy Crypt',
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
  };
  function makeEl(id, tag) {
    const el = {
      id, tag: tag || 'div', textContent: '', innerHTML: '', style: {}, children: [],
      clientWidth: 1280, clientHeight: 652,
      scrollTop: 0, scrollHeight: 90, value: '', disabled: false,
      attrs: {}, _cls: new Set(), _handlers: {},
      classList: {
        add: (c) => el._cls.add(c),
        remove: (c) => el._cls.delete(c),
        contains: (c) => el._cls.has(c),
      },
      addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
      getAttribute: (n) => (n in el.attrs ? el.attrs[n] : null),
      setAttribute: (n, v) => { el.attrs[n] = String(v); },
      getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
      getClientRects: () => [{ width: 100, height: 40 }],
      getContext: () => (noCtx ? null : ctxProxy),
      querySelector: () => null,
      // Small querySelectorAll shim: children filtered by a tiny
      // matcher for the focus.js selector
      // (a[href], button, input, select, textarea, [tabindex]).
      querySelectorAll: (sel) => {
        const parts = String(sel).split(',').map((s) => s.trim());
        return (el.children || []).filter((c) => parts.some((p) => {
          if (p === 'button') return c.tag === 'button';
          if (p === 'input') return c.tag === 'input';
          if (p === 'a[href]') return c.tag === 'a';
          if (p === 'select') return c.tag === 'select';
          if (p === 'textarea') return c.tag === 'textarea';
          if (p === '[tabindex]') return c.attrs && ('tabindex' in c.attrs);
          return false;
        }));
      },
      focus: () => { documentStub.activeElement = el; focusLog.push(el.id); },
    };
    return el;
  }
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'buildSummaryLine', 'newAchievementsLine',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'seedInput', 'dailyBtn', 'deathRecapLine', 'competenceLine', 'personalBestsLine',
    'dailyInfo', 'boonLine', 'objectiveLine', 'touch',
    'volMaster', 'volMasterOut', 'volMusic', 'volMusicOut',
    'volAmbience', 'volAmbienceOut', 'volSfx', 'volSfxOut', 'audioSettings'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  // Tags for the focusable-discovery shim.
  const tagOf = { startBtn: 'button', againBtn: 'button', dailyBtn: 'button',
    seedInput: 'input', merchantBuy0: 'button', merchantBuy1: 'button',
    merchantBuy2: 'button', merchantRerollBtn: 'button', merchantCloseBtn: 'button',
    canvasRetryBtn: 'button', canvasContinueBtn: 'button', drinkBtn: 'button',
    muteBtn: 'button', game: 'canvas' };
  Object.keys(tagOf).forEach((id) => { if (elements[id]) elements[id].tag = tagOf[id]; });
  // Overlay children in DOM order (what querySelectorAll returns).
  elements.startScreen.children = [elements.seedInput, elements.dailyBtn, elements.startBtn];
  elements.endScreen.children = [elements.againBtn];
  elements.merchantOverlay.children = [elements.merchantBuy0, elements.merchantBuy1,
    elements.merchantBuy2, elements.merchantRerollBtn, elements.merchantCloseBtn];
  elements.canvasError.children = [elements.canvasRetryBtn, elements.canvasContinueBtn];
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  // Minimal FakeAC: audio() must not throw when startGame runs.
  class FakeAC {
    constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; }
    createOscillator() { return { connect() {}, start() {}, stop() {}, type: 'sine', frequency: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
    createGain() { return { connect() {}, disconnect() {}, gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
    createBiquadFilter() { return { connect() {}, frequency: { value: 0, setValueAtTime() {} }, Q: { value: 0 }, type: 'bandpass' }; }
    createBufferSource() { return { connect() {}, start() {}, stop() {}, buffer: null, loop: false }; }
    createBuffer(ch, len, sr) { return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) }; }
    resume() { return { catch() {} }; }
    suspend() { return { catch() {} }; }
  }
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite, Float32Array,
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: () => 0, clearInterval: () => {},
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: FakeAC,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase7-ws3' });
  // Fire a document keydown through every registered listener, in
  // registration order (input.js first, focus.js second — as loaded).
  const fireKey = (key, extra) => {
    const ev = Object.assign({ key, shiftKey: false, repeat: false,
      preventDefault: function () { ev.defaultPrevented = true; } }, extra || {});
    (docHandlers.keydown || []).forEach((fn) => { try { fn(ev); } catch (e) { ev.threw = e; } });
    return ev;
  };
  const fireTab = (shift) => fireKey('Tab', { shiftKey: !!shift });
  const activeId = () => (documentStub.activeElement ? documentStub.activeElement.id : null);
  return { G: sandbox, elements, docHandlers, documentStub, fireKey, fireTab, activeId, focusLog, makeEl };
}

// ============ A: module API + stub-DOM robustness ============
{
  const b = boot();
  check('A1 trapFocus/releaseFocus/getFocusTrapState are functions',
    typeof b.G.trapFocus === 'function' && typeof b.G.releaseFocus === 'function'
    && typeof b.G.getFocusTrapState === 'function');
  let threw = false;
  let r1 = null, r2 = null, r3 = null;
  try {
    r1 = b.G.trapFocus(null);
    r2 = b.G.trapFocus(undefined);
    r3 = b.G.trapFocus('not-an-element');
  } catch (e) { threw = true; }
  check('A2 trapFocus(null/undefined/string) returns false, never throws',
    !threw && r1 === false && r2 === false && r3 === false,
    'r=' + [r1, r2, r3].join(','));
  // NB: boot itself traps the start overlay (spliced load order), so
  // the FIRST release returns true (it releases the boot trap); only
  // the SECOND release, with no trap left, is the no-op.
  const bootRelease = b.G.releaseFocus();
  check('A3a the boot trap exists and releases (returns true)',
    bootRelease === true && b.G.getFocusTrapState().active === false,
    'bootRelease=' + bootRelease);
  const r4 = b.G.releaseFocus();
  check('A3 releaseFocus with no trap is a no-op returning false',
    r4 === false && b.G.getFocusTrapState().active === false);
  check('A4 getFocusTrapState with no trap reports inactive + 0 focusables',
    (() => { const s = b.G.getFocusTrapState();
      return s.active === false && s.overlayId === null && s.focusableCount === 0; })());
  // Explicit-list path on a bare stub overlay (no querySelectorAll).
  const bare = { id: 'bareOverlay' };
  const b1 = b.makeEl('bareB1', 'button');
  const b2 = b.makeEl('bareB2', 'button');
  const okTrap = b.G.trapFocus(bare, [b1, b2]);
  check('A5 explicit focusable list works on an overlay with no querySelectorAll',
    okTrap === true && b.G.getFocusTrapState().overlayId === 'bareOverlay'
    && b.G.getFocusTrapState().focusableCount === 2 && b.activeId() === 'bareB1',
    'active=' + b.activeId());
  b.fireTab(false);
  check('A6 Tab cycles the explicit list (bareB1 -> bareB2)',
    b.activeId() === 'bareB2', 'active=' + b.activeId());
  b.fireTab(false);
  check('A7 Tab wraps the explicit list (bareB2 -> bareB1)',
    b.activeId() === 'bareB1', 'active=' + b.activeId());
  b.G.releaseFocus();
  // No querySelectorAll AND no explicit list: trap records, Tab no-ops.
  const bare2 = { id: 'bareOverlay2' };
  let threw2 = false;
  try {
    b.G.trapFocus(bare2);
    b.fireTab(false);
    b.G.releaseFocus();
  } catch (e) { threw2 = true; }
  check('A8 overlay with no discovery path traps harmlessly, Tab no-ops, no throw',
    !threw2 && b.G.getFocusTrapState().active === false);
}

// ============ B: Tab cycling (querySelectorAll shim path) ============
{
  const b = boot();
  // Focus the canvas first (the invoker, as in real play).
  b.elements.game.focus();
  const ok = b.G.trapFocus(b.elements.merchantOverlay);
  const st = b.G.getFocusTrapState();
  check('B1 trapFocus(merchantOverlay) activates, 5 focusables, lands on first button',
    ok === true && st.active === true && st.overlayId === 'merchantOverlay'
    && st.focusableCount === 5 && b.activeId() === 'merchantBuy0',
    'state=' + JSON.stringify(st) + ' active=' + b.activeId());
  const seq = [];
  for (let i = 0; i < 5; i++) { b.fireTab(false); seq.push(b.activeId()); }
  check('B2 forward Tab cycles Buy0->Buy1->Buy2->Reroll->Close->Buy0',
    seq.join(',') === 'merchantBuy1,merchantBuy2,merchantRerollBtn,merchantCloseBtn,merchantBuy0',
    seq.join(','));
  b.fireTab(true);
  check('B3 Shift+Tab from first wraps to last (Close)',
    b.activeId() === 'merchantCloseBtn', 'active=' + b.activeId());
  b.fireTab(true);
  check('B4 Shift+Tab reverses (Close -> Reroll)',
    b.activeId() === 'merchantRerollBtn', 'active=' + b.activeId());
  // Tab never escapes to a background element. Trapping while focus
  // sits outside lands inside IMMEDIATELY (at trap time); the next
  // Tab then continues within the overlay.
  b.elements.drinkBtn.focus();
  b.G.trapFocus(b.elements.merchantOverlay);
  check('B5 trapping from a background element lands inside the overlay at once',
    b.activeId() === 'merchantBuy0', 'active=' + b.activeId());
  const ev = b.fireTab(false);
  check('B5b the next Tab continues inside the overlay (Buy0 -> Buy1)',
    b.activeId() === 'merchantBuy1', 'active=' + b.activeId());
  check('B6 Tab is preventDefaulted while a trap is active',
    ev.defaultPrevented === true);
  let escaped = false;
  for (let i = 0; i < 12; i++) {
    b.fireTab(false);
    if (b.activeId() === 'drinkBtn' || b.activeId() === 'game') escaped = true;
  }
  check('B7 twelve Tabs never reach a background element (drinkBtn/canvas)',
    !escaped, 'last active=' + b.activeId());
  const before = b.activeId();
  // NB: Enter is NOT fired here — on the start screen it legitimately
  // starts the game (dispatchAction "start"), which releases the trap.
  b.fireKey('a');
  b.fireKey('q');
  check('B8 non-Tab keys are ignored by the trap (focus unchanged)',
    b.activeId() === before, 'active=' + b.activeId());
  b.G.releaseFocus();
}

// ============ C: focusable filtering ============
{
  const b = boot();
  const ov = b.makeEl('filterOverlay');
  const ok1 = b.makeEl('fOk1', 'button');
  const ok2 = b.makeEl('fOk2', 'button');
  const hiddenBtn = b.makeEl('fHidden', 'button');
  hiddenBtn.classList.add('hidden');
  const negBtn = b.makeEl('fNeg', 'button');
  negBtn.setAttribute('tabindex', '-1');
  const disBtn = b.makeEl('fDis', 'button');
  disBtn.disabled = true;
  const noneBtn = b.makeEl('fNone', 'button');
  noneBtn.style.display = 'none';
  ov.children = [ok1, hiddenBtn, negBtn, ok2, disBtn, noneBtn];
  b.G.trapFocus(ov);
  check('C1 discovery skips .hidden, tabindex=-1, disabled, display:none (2 left)',
    b.G.getFocusTrapState().focusableCount === 2,
    'count=' + b.G.getFocusTrapState().focusableCount);
  const seen = [b.activeId()];
  for (let i = 0; i < 4; i++) { b.fireTab(false); seen.push(b.activeId()); }
  check('C2 Tab cycles ONLY the two visible focusables',
    seen.every((id) => id === 'fOk1' || id === 'fOk2')
    && seen.join(',') === 'fOk1,fOk2,fOk1,fOk2,fOk1',
    seen.join(','));
  b.G.releaseFocus();
}

// ============ D: replacement + release ============
{
  const b = boot();
  b.elements.game.focus();
  b.G.trapFocus(b.elements.startScreen);
  check('D1 first trap is the start overlay',
    b.G.getFocusTrapState().overlayId === 'startScreen'
    && b.activeId() === 'seedInput', // first focusable in DOM order
    'active=' + b.activeId());
  b.G.trapFocus(b.elements.merchantOverlay);
  const st = b.G.getFocusTrapState();
  check('D2 trapping a second overlay REPLACES the first (only topmost traps)',
    st.active === true && st.overlayId === 'merchantOverlay' && st.focusableCount === 5,
    'state=' + JSON.stringify(st));
  b.fireTab(false);
  check('D3 Tab after replacement cycles the NEW overlay only',
    b.activeId() === 'merchantBuy1', 'active=' + b.activeId());
  const released = b.G.releaseFocus();
  // The invoker recorded when the merchant trap activated was
  // seedInput (D1's trap had moved focus there) — release restores
  // to THAT element, not to the canvas.
  check('D4 releaseFocus returns true and restores focus to the invoker (seedInput)',
    released === true && b.G.getFocusTrapState().active === false
    && b.activeId() === 'seedInput', 'active=' + b.activeId());
  const before = b.activeId();
  const released2 = b.G.releaseFocus();
  check('D5 second release is a no-op (false, focus unchanged)',
    released2 === false && b.activeId() === before);
}

// ============ E: wiring — start / end / daily ============
{
  const b = boot();
  check('E1 boot traps the start overlay and focuses startBtn',
    b.G.gameState === 'start'
    && b.G.getFocusTrapState().overlayId === 'startScreen'
    && b.activeId() === 'startBtn',
    'state=' + JSON.stringify(b.G.getFocusTrapState()) + ' active=' + b.activeId());
  b.G.dispatchAction('start');
  check('E2 startGame releases the trap and focuses the canvas',
    b.G.gameState === 'playing' && b.G.getFocusTrapState().active === false
    && b.activeId() === 'game',
    'gameState=' + b.G.gameState + ' active=' + b.activeId());
  b.G.showEnd(false, 'You Died', 'test end');
  check('E3 showEnd traps the end overlay and focuses againBtn',
    b.G.gameState === 'dead' && b.G.getFocusTrapState().overlayId === 'endScreen'
    && b.activeId() === 'againBtn',
    'state=' + JSON.stringify(b.G.getFocusTrapState()) + ' active=' + b.activeId());
  b.fireTab(false);
  check('E4 Tab on the single-button end overlay stays on againBtn',
    b.activeId() === 'againBtn', 'active=' + b.activeId());
  b.G.dispatchAction('start');
  check('E5 start from the end screen releases the trap, focuses the canvas',
    b.G.gameState === 'playing' && b.G.getFocusTrapState().active === false
    && b.activeId() === 'game',
    'gameState=' + b.G.gameState + ' active=' + b.activeId());
}
{
  // Daily start also releases the start trap.
  const b = boot();
  b.G.startDailyRun();
  check('E6 startDailyRun releases the start trap and focuses the canvas',
    b.G.gameState === 'playing' && b.G.getFocusTrapState().active === false
    && b.activeId() === 'game',
    'gameState=' + b.G.gameState + ' active=' + b.activeId());
}

// ============ F: wiring — merchant (genuine path) ============
{
  const b = boot();
  b.G.dispatchAction('start');
  // Floor 3 is a merchant floor: regenerate there, then step adjacent.
  b.G.floorNum = 3;
  b.G.genFloor();
  check('F0 floor 3 generates a merchant',
    !!b.G.merchant && typeof b.G.merchant.x === 'number',
    'merchant=' + JSON.stringify(b.G.merchant));
  b.G.player.x = b.G.merchant.x + 1;
  b.G.player.y = b.G.merchant.y;
  const opened = b.G.openMerchant();
  check('F1 openMerchant traps the merchant overlay on the first buy button',
    opened === true && b.G.merchantOpen === true
    && b.G.getFocusTrapState().overlayId === 'merchantOverlay'
    && b.activeId() === 'merchantBuy0',
    'state=' + JSON.stringify(b.G.getFocusTrapState()) + ' active=' + b.activeId());
  b.G.closeMerchant();
  check('F2 closeMerchant releases the trap and returns focus to the canvas',
    b.G.merchantOpen === false && b.G.getFocusTrapState().active === false
    && b.activeId() === 'game', 'active=' + b.activeId());
  // Esc closes the merchant (G14 carve-out).
  b.G.openMerchant();
  const escEv = b.fireKey('Escape');
  check('F3 Esc closes the merchant overlay, releases the trap, focuses the canvas',
    b.G.merchantOpen === false && b.G.getFocusTrapState().active === false
    && b.activeId() === 'game' && !escEv.threw,
    'merchantOpen=' + b.G.merchantOpen + ' active=' + b.activeId());
  // Esc elsewhere is a no-op (G14 preserved).
  const gsBefore = b.G.gameState;
  const trapBefore = b.G.getFocusTrapState().active;
  const esc2 = b.fireKey('Escape');
  check('F4 Esc while playing with no merchant open is a no-op',
    b.G.gameState === gsBefore && b.G.getFocusTrapState().active === trapBefore
    && !esc2.threw, 'gameState=' + b.G.gameState);
}
{
  const b = boot();
  const esc = b.fireKey('Escape');
  check('F5 Esc on the start screen is a no-op (no pause, no close, no trap change)',
    b.G.gameState === 'start' && b.G.getFocusTrapState().overlayId === 'startScreen'
    && !esc.threw, 'gameState=' + b.G.gameState);
}

// ============ G: wiring — canvas error (noCtx boot) ============
{
  const b = boot({ noCtx: true });
  check('G1 boot with no canvas context shows the error and traps it on Retry',
    b.G.canvasErrorShown === true
    && b.G.getFocusTrapState().overlayId === 'canvasError'
    && b.activeId() === 'canvasRetryBtn',
    'shown=' + b.G.canvasErrorShown
    + ' state=' + JSON.stringify(b.G.getFocusTrapState()) + ' active=' + b.activeId());
  b.fireTab(false);
  check('G2 Tab cycles Retry -> Continue inside the error overlay',
    b.activeId() === 'canvasContinueBtn', 'active=' + b.activeId());
  b.fireTab(false);
  check('G3 Tab wraps Continue -> Retry',
    b.activeId() === 'canvasRetryBtn', 'active=' + b.activeId());
  b.G.continueWithoutGraphics();
  check('G4 dismissing the error releases its trap and re-traps the start screen',
    b.G.canvasErrorShown === false
    && b.G.getFocusTrapState().overlayId === 'startScreen'
    && b.activeId() === 'startBtn',
    'state=' + JSON.stringify(b.G.getFocusTrapState()) + ' active=' + b.activeId());
  b.G.showCanvasError('game board');
  check('G5 re-showing the error re-traps it (topmost wins again)',
    b.G.getFocusTrapState().overlayId === 'canvasError'
    && b.activeId() === 'canvasRetryBtn',
    'state=' + JSON.stringify(b.G.getFocusTrapState()) + ' active=' + b.activeId());
  b.G.retryCanvas();
  check('G6 failed retry keeps the error overlay trapped (context still null)',
    b.G.canvasErrorShown === true
    && b.G.getFocusTrapState().overlayId === 'canvasError',
    'shown=' + b.G.canvasErrorShown);
  b.G.hideCanvasError();
  // Focus was inside the error overlay (Retry) when it was re-shown,
  // so the re-trap lands on the start overlay's FIRST focusable in
  // DOM order (seedInput) — correct trap behaviour, still inside.
  check('G7 hideCanvasError releases the trap and re-traps the start screen',
    b.G.getFocusTrapState().overlayId === 'startScreen'
    && b.activeId() === 'seedInput',
    'state=' + JSON.stringify(b.G.getFocusTrapState()) + ' active=' + b.activeId());
}

// ============ H: static HTML / load-order guards ============
{
  const html = gameHtml();
  const canvasTag = (html.match(/<canvas[^>]*id="game"[^>]*>/i) || [''])[0];
  check('H1 canvas keeps tabindex="-1" (gameplay keys stay on the board)',
    /tabindex="-1"/.test(canvasTag), canvasTag);
  const startTag = (html.match(/<div[^>]*id="startScreen"[^>]*>/i) || [''])[0];
  check('H2 start overlay is a labelled modal dialog',
    /role="dialog"/.test(startTag) && /aria-modal="true"/.test(startTag)
    && /aria-label=/.test(startTag), startTag);
  const endTag = (html.match(/<div[^>]*id="endScreen"[^>]*>/i) || [''])[0];
  check('H3 end overlay is a modal dialog labelled by endTitle',
    /role="dialog"/.test(endTag) && /aria-modal="true"/.test(endTag)
    && /aria-labelledby="endTitle"/.test(endTag), endTag);
  const merchTag = (html.match(/<div[^>]*id="merchantOverlay"[^>]*>/i) || [''])[0];
  check('H4 merchant overlay keeps role=dialog and gains aria-modal',
    /role="dialog"/.test(merchTag) && /aria-modal="true"/.test(merchTag), merchTag);
  const errTag = (html.match(/<div[^>]*id="canvasError"[^>]*>/i) || [''])[0];
  check('H5 canvas-error overlay keeps role=alertdialog and gains aria-modal',
    /role="alertdialog"/.test(errTag) && /aria-modal="true"/.test(errTag), errTag);
  const scriptTags = (html.match(/<script\s+src=/g) || []).length;
  check('H6 script tags untouched: 37 = base load-order count (integration-only)',
    scriptTags === 37 && loadOrder().length === 37,
    'scriptTags=' + scriptTags + ' loadOrder=' + loadOrder().length);
  check('H7 focus.js is NOT in load-order.json (harness loads it by explicit path)',
    !loadOrder().includes('src/presentation/focus.js')
    && !gameScript().includes('// ---- src/presentation/focus.js ----'),
    'loadOrder has focus.js: ' + loadOrder().includes('src/presentation/focus.js'));
  // Every overlay's buttons are reachable in DOM order (the trap cycles
  // the shim order, which is the children/DOM order asserted in B2).
  check('H8 merchant buttons appear in DOM order Buy1, Buy2, Buy3, Re-roll, Leave',
    (() => {
      const i0 = html.indexOf('id="merchantBuy0"');
      const i1 = html.indexOf('id="merchantBuy1"');
      const i2 = html.indexOf('id="merchantBuy2"');
      const ir = html.indexOf('id="merchantRerollBtn"');
      const ic = html.indexOf('id="merchantCloseBtn"');
      return i0 > 0 && i0 < i1 && i1 < i2 && i2 < ir && ir < ic;
    })());
}

// ============ I: gameplay keys unaffected with no trap ============
{
  const b = boot();
  b.G.dispatchAction('start');
  b.elements.game.focus();
  const ev = b.fireTab(false);
  check('I1 Tab with no trap active is NOT intercepted (focus stays on canvas)',
    ev.defaultPrevented !== true && b.activeId() === 'game',
    'active=' + b.activeId());
  let threw = false;
  try { b.G.dispatchAction('move', { dx: 0, dy: -1 }); } catch (e) { threw = true; }
  check('I2 a move still dispatches cleanly after the trap was released',
    !threw && b.G.gameState === 'playing');
}

// ============ summary ============
console.log('\nmc-phase7-ws3: ' + passes + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — ' + failures.join('; ') : ''));
process.exit(failures.length ? 1 : 0);
