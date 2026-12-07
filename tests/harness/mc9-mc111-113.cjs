'use strict';
// THE MOSSY CRYPT — MC-111 interruption consistency + MC-113 health /
// relic-retirement semantics (Wave B, W-MC111-113).
//
//   R. MC-111 — suspend / resume / restore interruption consistency:
//      identical re-suspend after a resume (same content-derived
//      fingerprint), reachable crash windows (primary-new/backup-old,
//      primary-absent/backup-new, corrupt-primary/valid-backup),
//      fail-fast when the tombstone cannot be cleared, interrupted
//      restore (pending tombstone stays retryable), resume while a
//      run is live, double-consume, same-process re-suspend/resume,
//      failed suspend restores the previous suspend (never a
//      tombstoned one).
//   S. MC-113 — health adjustment on relic retirement: the receipt
//      is exact wound accounting for live grants; the table is
//      authoritative for persistent modifiers; a pre-fix (receipt-
//      less) max-HP LOSS reverses no current HP and its max HP is
//      capped at baseMaxHp + bonusMaxHp; gain-type fallbacks stay
//      exact; replacement + reacquisition never stack or double-count;
//      retirement can never kill.
//
// Boot model: copied from tests/harness/mc9-persist-94101.cjs (fresh
// vm context per "process", shared localStorage store object only).
// The localStorage stub additionally supports faults.setItemFault,
// a per-call function (key, value, callCount) returning
// 'throw' | 'truncate' | 'skip' | null, for counting-fault tests.
//
// Usage: node tests/harness/mc9-mc111-113.cjs
// Exits 0 only if every check passes.
// Usage: node tests/harness/mc9-mc111-113.cjs
// Exits 0 only if every check passes (PENDING items are cross-worker
// dependencies, reported separately, and never fail the suite).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let pending = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};
// A check blocked on another worker's file: recorded, never fatal.
const checkPending = (name, ok, extra = '') => {
  if (ok) passes++;
  else pending.push(name);
  console.log((ok ? 'PASS' : 'PENDING') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const { FakeAudioContext } = require('./fake-audio.cjs');
const script = gameScript();
void gameHtml; void loadOrder;

const recordedTexts = [];
const gradStub = { addColorStop: () => {} };
const ctxStub = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (p === 'fillText' || p === 'strokeText') return (text, x, y) => { recordedTexts.push({ kind: p, text: String(text), x, y }); };
    if (typeof p === 'string') return (...a) => undefined;
    return undefined;
  },
  set: () => true,
});

let activeEl = null;
const BUTTON_IDS = new Set(['startBtn', 'againBtn', 'drinkBtn', 'muteBtn', 'dailyBtn',
  'continueBtn', 'tutorialBtn', 'tutorialCloseBtn', 'pauseBtn', 'resumeBtn',
  'suspendQuitBtn', 'quitMenuBtn', 'quitConfirmYes', 'quitConfirmNo',
  'inventoryCloseBtn', 'achievementsBtn', 'achievementsCloseBtn',
  'statsBtn', 'statsCloseBtn', 'creditsBtn', 'creditsCloseBtn',
  'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn',
  'merchantCloseBtn', 'canvasRetryBtn', 'canvasContinueBtn']);
const INPUT_IDS = new Set(['seedInput', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
  'a11yTextScale', 'a11yDarkness', 'a11yContrast', 'a11yReducedMotion',
  'a11yFlashing', 'a11yColorblind']);
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90, value: '', checked: false,
    _cls: new Set(), _handlers: {},
    _tag: BUTTON_IDS.has(id) ? 'button' : (INPUT_IDS.has(id) ? 'input' : 'div'),
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getClientRects: () => [{ width: 100, height: 40 }],
    getContext: () => ctxStub,
    setAttribute: (k, v) => { el['attr:' + k] = v; },
    getAttribute: (k) => el['attr:' + k],
    querySelector: () => null,
    querySelectorAll: () => el.children.filter((c) =>
      c._tag === 'button' || c._tag === 'input' || c._tag === 'select' || c._tag === 'textarea'),
    appendChild: (child) => { el.children.push(child); return child; },
    focus: () => { activeEl = el; },
  };
  return el;
}

const ALL_IDS = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
  'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
  'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
  'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
  'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
  'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
  'consBombLabel', 'consBandageLabel', 'consSmokeLabel',
  'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
  'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
  'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
  'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut',
  'seedInput', 'dailyBtn', 'dailyInfo', 'buildSummaryLine',
  'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
  'boonLine',
  'pauseBtn', 'pauseOverlay', 'pauseTitle', 'resumeBtn', 'suspendQuitBtn',
  'quitMenuBtn', 'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
  'tutorialOverlay', 'tutorialTitle', 'tutorialBtn', 'tutorialCloseBtn',
  'inventoryOverlay', 'inventoryTitle', 'inventoryCloseBtn', 'inventoryBody',
  'achievementsOverlay', 'achievementsTitle', 'achievementsBtn',
  'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
  'statsOverlay', 'statsTitle', 'statsBtn', 'statsCloseBtn', 'statsBody', 'runsBody',
  'creditsOverlay', 'creditsTitle', 'creditsBtn', 'creditsCloseBtn',
  'continueBtn', 'srAnnouncer', 'srAnnouncerAssertive',
  'a11ySettings', 'a11yTextScale', 'a11yDarkness', 'a11yContrast', 'a11yReducedMotion',
  'a11yFlashing', 'a11yColorblind'];

function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  activeEl = null;
  recordedTexts.length = 0;
  const elements = {};
  ALL_IDS.forEach((id) => { elements[id] = makeEl(id); });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'tutorialOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'continueBtn', 'quitConfirmRow'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  elements.volMaster.value = '80'; elements.volMusic.value = '70';
  elements.volAmbience.value = '60'; elements.volSfx.value = '90';
  elements.a11yTextScale.value = '100'; elements.a11yDarkness.value = '60';
  elements.a11yContrast.value = '100'; elements.a11yFlashing.checked = true;
  elements.startScreen.children = ['startBtn', 'seedInput', 'dailyBtn', 'continueBtn',
    'tutorialBtn', 'achievementsBtn', 'statsBtn', 'creditsBtn',
    'volMaster', 'volMusic', 'volAmbience', 'volSfx',
    'a11yTextScale', 'a11yDarkness', 'a11yContrast',
    'a11yReducedMotion', 'a11yFlashing', 'a11yColorblind'].map((i) => elements[i]);
  elements.endScreen.children = [elements.againBtn];
  elements.merchantOverlay.children = ['merchantBuy0', 'merchantBuy1', 'merchantBuy2',
    'merchantRerollBtn', 'merchantCloseBtn'].map((i) => elements[i]);
  elements.canvasError.children = [elements.canvasRetryBtn, elements.canvasContinueBtn];
  elements.tutorialOverlay.children = [elements.tutorialCloseBtn];
  elements.pauseOverlay.children = ['resumeBtn', 'suspendQuitBtn', 'quitMenuBtn',
    'quitConfirmYes', 'quitConfirmNo'].map((i) => elements[i]);
  elements.inventoryOverlay.children = [elements.inventoryCloseBtn];
  elements.achievementsOverlay.children = [elements.achievementsCloseBtn];
  elements.statsOverlay.children = [elements.statsCloseBtn];
  elements.creditsOverlay.children = [elements.creditsCloseBtn];

  const store = (opts.store) || {};
  const faults = opts.faults || {};
  let setItemCalls = 0;
  const lsStub = {
    getItem: (k) => {
      if (faults.getItem === 'throw') throw new Error('simulated storage read failure');
      return (typeof store[k] === 'string' ? store[k] : null);
    },
    setItem: (k, v) => {
      if (typeof faults.setItemFault === 'function') {
        const act = faults.setItemFault(k, v, ++setItemCalls);
        if (act === 'throw') throw new Error('QuotaExceededError: simulated quota (counting fault)');
        if (act === 'truncate') { store[k] = String(v).slice(0, Math.floor(String(v).length / 2)); return; }
        if (act === 'skip') return;
      }
      if (faults.setItem === 'throw-quota') throw new Error('QuotaExceededError: simulated quota');
      if (faults.setItem === 'truncate') { store[k] = String(v).slice(0, Math.floor(String(v).length / 2)); return; }
      store[k] = String(v);
    },
    removeItem: (k) => {
      if (faults.removeItem === 'throw') throw new Error('simulated remove failure');
      if (faults.removeItem === 'noop') return;
      delete store[k];
    },
  };

  const docHandlers = {};
  const winHandlers = {};
  const intervalFns = new Map();
  let nextIntervalId = 1;
  const bodyEl = makeEl('body');
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
    body: bodyEl,
  };
  Object.defineProperty(documentStub, 'activeElement', { get: () => activeEl });
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout,
    setInterval: (fn, ms) => { const id = nextIntervalId++; intervalFns.set(id, fn); return id; },
    clearInterval: (id) => { intervalFns.delete(id); },
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    localStorage: opts.noLocalStorage ? undefined : lsStub,
    addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: FakeAudioContext,
    innerWidth: opts.width || 1280, innerHeight: opts.height || 800, devicePixelRatio: 1,
    Date,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc9-persist-94101-boot' });
  return { G: sandbox, elements, store, faults,
    click: (id) => {
      const el = elements[id];
      const fns = el && el._handlers && el._handlers.click;
      if (!fns || !fns.length) return false;
      fns.forEach((fn) => { try { fn({}); } catch (e) { /* handler errors surface via return values */ } });
      return true;
    },
    fireKeydown: (ev) => {
      (docHandlers.keydown || []).forEach((fn) => { try { fn(ev); } catch (e) {} });
    } };
}

function snapshot(G) {
  try {
    return JSON.stringify({
      floorNum: G.floorNum, player: G.player, enemies: G.enemies, items: G.items,
      grid: G.grid, stairs: G.stairs, gold: G.gold, kills: G.kills,
      turnCount: G.turnCount, gameState: G.gameState, runStats: G.runStats,
      runDifficulty: G.runDifficulty, difficultyId: G.difficultyId,
      COLS: G.COLS, ROWS: G.ROWS, rngState: (G.RNG && G.RNG._state),
      traps: G.traps, shrines: G.shrines, vaults: G.vaults, fountains: G.fountains,
    });
  } catch (e) { return 'SNAPSHOT-FAILED:' + e.message; }
}

function startRun(G, diff, cls, seed) {
  G.setDifficulty(diff);
  G.resetRun(cls || 'knight', seed === undefined ? 4242 : seed);
}

// A valid save from a fresh run, plus its parsed form.
function validSave(G) {
  startRun(G, 'wanderer', 'knight', 4242);
  const json = G.serializeRun();
  return { json, parsed: JSON.parse(json) };
}
// Validate a parsed save in G's context; null = valid.
function validateIn(G, parsed) {
  return G._validateSave(JSON.parse(JSON.stringify(parsed)));
}
// Descend to `floor` (1-based) by repeated real descends.
function descendTo(G, floor) {
  while (G.floorNum < floor) G.descend();
  return G.floorNum === floor;
}
// A free floor tile adjacent to the player (for staging real moves).
function freeStepFrom(G) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of dirs) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) &&
        !(G.stairs && G.stairs.x === nx && G.stairs.y === ny) &&
        !(typeof G.merchantAt === 'function' && G.merchantAt(nx, ny)))
      return { dx, dy };
  }
  return null;
}

// ================= R. MC-111 — interruption consistency =================
(function sectionR() {
  const SUSPEND = 'mossy-crypt-suspend-v1';
  const fpOf = (json) => 'id:' + JSON.parse(json).suspendId;
  // R1: the full identical re-suspend cycle — resume, re-suspend the
  // unchanged run (byte-identical serialization), resume again.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    const s1 = b.G.serializeRun();
    check('R1 suspend 1 succeeds', b.G.suspendRun().ok === true);
    const b2 = boot({ store: b.store });
    const r2 = b2.G.resumeRun();
    check('R1 resume 1 succeeds (fresh boot)', r2.ok === true && r2.consumed === 'deleted',
      'ok=' + r2.ok + ' consumed=' + r2.consumed);
    const s2 = b2.G.serializeRun();
    check('R1 serialize is identical after resume with no action', s1 === s2);
    check('R1 identical re-suspend succeeds', b2.G.suspendRun().ok === true);
    const b3 = boot({ store: b.store });
    const rr = b3.G.resumeRun();
    check('R1 resume of the identical re-suspend succeeds',
      rr.ok === true && b3.G.gameState === 'playing' && b3.G.floorNum === 1,
      'ok=' + rr.ok + ' reason=' + (rr.reason || ''));
    check('R1 resumed state is the suspended state',
      b3.G.player.hp === JSON.parse(s1).player.hp && b3.G.gold === JSON.parse(s1).gold);
  })();
  // R2: reachable crash windows under primary-first write order.
  (function () {
    // P=new, B=old (crash between the primary and backup writes): the new primary wins.
    const c = boot({ store: {} });
    startRun(c.G, 'wanderer', 'knight', 4242);
    const sc1 = c.G.serializeRun();
    c.G.descend(); c.G.descend();
    const sc3 = c.G.serializeRun();
    c.store[SUSPEND] = sc3; c.store[SUSPEND + '.bak'] = sc1;
    const c2 = boot({ store: c.store });
    const rc = c2.G.resumeRun();
    check('R2 primary-new/backup-old resumes the NEW primary (floor 3)',
      rc.ok === true && c2.G.floorNum === 3, 'floor=' + c2.G.floorNum);
    // P absent, B=new (crash before the primary write completed): backup recovery.
    const d = boot({ store: {} });
    startRun(d.G, 'wanderer', 'knight', 4242);
    d.G.descend();
    const sd = d.G.serializeRun();
    d.store[SUSPEND + '.bak'] = sd;
    const d2 = boot({ store: d.store });
    const rd = d2.G.resumeRun();
    check('R2 primary-absent/backup-new resumes from the backup (floor 2)',
      rd.ok === true && d2.G.floorNum === 2, 'floor=' + d2.G.floorNum);
    // P corrupt, B valid: fallback to the backup.
    const e = boot({ store: {} });
    startRun(e.G, 'wanderer', 'knight', 4242);
    e.G.suspendRun();
    e.store[SUSPEND] = 'garbage{{{';
    const e2 = boot({ store: e.store });
    const re = e2.G.resumeRun();
    check('R2 corrupt primary falls back to the backup',
      re.ok === true && e2.G.floorNum === 1, 'ok=' + re.ok);
  })();
  // R3: fail-fast when the tombstone cannot be cleared for an
  // identical re-suspend — nothing is written, the live run is untouched.
  (function () {
    const store = {};
    const b = boot({ store });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.suspendRun();
    const b2 = boot({ store });
    b2.G.resumeRun(); // consumes; tombstone present, keys deleted
    b2.faults.removeItem = 'throw'; // the tombstone clear can never succeed
    const before = snapshot(b2.G);
    const r = b2.G.suspendRun();
    check('R3 identical re-suspend with a broken tombstone clear is refused',
      r && r.ok === false, 'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
    check('R3 refused suspend writes nothing',
      store[SUSPEND] === undefined && store[SUSPEND + '.bak'] === undefined);
    check('R3 refused suspend leaves the live run untouched',
      snapshot(b2.G) === before && b2.G.gameState === 'playing');
    // With the fault cleared the same suspend succeeds and resumes.
    b2.faults.removeItem = undefined;
    check('R3 retry after the fault clears succeeds', b2.G.suspendRun().ok === true);
    const b3 = boot({ store });
    check('R3 retried suspend resumes', b3.G.resumeRun().ok === true);
  })();
  // R4: interrupted restore — a pending tombstone + intact keys stays
  // retryable; a legacy phaseless tombstone still counts as consumed.
  (function () {
    const store = {};
    const b = boot({ store });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.suspendRun();
    const s = store[SUSPEND];
    store[SUSPEND + '.consumed'] = JSON.stringify(
      { fingerprint: fpOf(s), consumedAt: Date.now(), phase: 'pending' });
    const b2 = boot({ store });
    check('R4 Continue is offered for a pending-tombstone save',
      b2.G.hasSuspendedRun() === true);
    const r = b2.G.resumeRun();
    check('R4 resume after an interrupted restore succeeds',
      r.ok === true && b2.G.gameState === 'playing' && b2.G.floorNum === 1,
      'ok=' + r.ok + ' reason=' + (r.reason || ''));
    check('R4 retried restore consumed the save exactly once',
      b2.G.resumeRun().ok === false);
    const c = boot({ store: {} });
    startRun(c.G, 'wanderer', 'knight', 4242);
    c.G.suspendRun();
    const s3 = c.store[SUSPEND];
    c.store[SUSPEND + '.consumed'] = JSON.stringify(
      { fingerprint: fpOf(s3), consumedAt: Date.now() }); // pre-fix shape, no phase
    const c2 = boot({ store: c.store });
    check('R4 legacy phaseless tombstone still blocks the save',
      c2.G.resumeRun().ok === false && c2.G.hasSuspendedRun() === false);
  })();
  // R5: resume of a DIFFERENT run while one is live is refused and
  // the live run + the stored save both survive.
  (function () {
    const store = {};
    const b = boot({ store });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.player.hp = 7; b.G.gold = 123;
    const before = snapshot(b.G);
    const c = boot({ store: {} });
    startRun(c.G, 'delver', 'rogue', 999);
    c.G.descend(); c.G.descend();
    const sOther = c.G.serializeRun();
    store[SUSPEND] = sOther; store[SUSPEND + '.bak'] = sOther;
    const r = b.G.resumeRun();
    check('R5 resume of a different run while live is refused',
      r && r.ok === false, 'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
    check('R5 live run untouched by the refused resume',
      snapshot(b.G) === before && b.G.gameState === 'playing' && b.G.floorNum === 1);
    check('R5 refused save stays resumable afterwards',
      b.G.hasSuspendedRun() === true);
  })();
  // R6: double-consume — a second resume fails, including when the
  // keys could not be deleted (tombstone + in-process record).
  (function () {
    const store = {};
    const b = boot({ store });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.suspendRun();
    const b2 = boot({ store });
    b2.faults.removeItem = 'noop'; // deletes silently fail
    const r = b2.G.resumeRun();
    check('R6 resume succeeds when deletion no-ops (tombstone consumption)',
      r.ok === true && r.consumed === 'tombstone', 'consumed=' + r.consumed);
    check('R6 second resume in the same process is blocked',
      b2.G.resumeRun().ok === false);
    check('R6 Continue hidden in a fresh process for the consumed save',
      boot({ store }).G.hasSuspendedRun() === false);
    check('R6 resume in a fresh process is blocked',
      boot({ store }).G.resumeRun().ok === false);
  })();
  // R7: same-process re-suspend/resume through the real UI path
  // (suspendAndQuit + Continue click) — the in-process consumed
  // record must not block the fresh suspend.
  (function () {
    const store = {};
    const b = boot({ store });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.suspendRun();
    const b2 = boot({ store });
    check('R7 resume 1 succeeds', b2.G.resumeRun().ok === true);
    const sq = b2.G.suspendAndQuit();
    check('R7 suspend-and-quit of the resumed run succeeds',
      sq && sq.ok === true, 'ok=' + (sq && sq.ok));
    check('R7 back on the start screen', b2.G.gameState === 'start');
    b2.click('continueBtn');
    check('R7 Continue resumes the re-suspended run in the same process',
      b2.G.gameState === 'playing' && b2.G.floorNum === 1,
      'state=' + b2.G.gameState + ' floor=' + b2.G.floorNum);
  })();
  // R8: a failed suspend restores the previous suspend — and never
  // resurrects a save the tombstone had consumed.
  (function () {
    // Fail ONLY the primary write (call 1): old suspend must survive byte-identical.
    const store = {};
    const b = boot({ store });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.suspendRun();
    const oldP = store[SUSPEND], oldB = store[SUSPEND + '.bak'];
    let pCalls = 0;
    const b2 = boot({ store,
      faults: { setItemFault: (k) => (k === SUSPEND && ++pCalls === 1 ? 'throw' : null) } });
    startRun(b2.G, 'delver', 'rogue', 999); // a live run whose suspend will fail
    const r = b2.G.suspendRun();
    check('R8 suspend with a failing primary write reports failure',
      r && r.ok === false, 'ok=' + (r && r.ok));
    check('R8 failed suspend leaves the previous suspend byte-identical',
      store[SUSPEND] === oldP && store[SUSPEND + '.bak'] === oldB);
    check('R8 previous suspend still offered after the failed suspend',
      b2.G.hasSuspendedRun() === true);
    // Fail ONLY the backup write (call 2): the primary still commits, backup is reported.
    const store2 = {};
    const c = boot({ store: store2 });
    startRun(c.G, 'wanderer', 'knight', 4242);
    const c2 = boot({ store: store2,
      faults: { setItemFault: (k) => (k === SUSPEND + '.bak' ? 'throw' : null) } });
    startRun(c2.G, 'delver', 'rogue', 999);
    const r2 = c2.G.suspendRun();
    check('R8 suspend with a failing backup write still succeeds (primary is durable)',
      r2 && r2.ok === true && r2.backup !== 'durable',
      'ok=' + (r2 && r2.ok) + ' backup=' + (r2 && r2.backup));
    const c3 = boot({ store: store2 });
    const rr = c3.G.resumeRun();
    check('R8 primary committed despite the backup failure resumes the new run',
      rr.ok === true && c3.G.floorNum === 1 && c3.G.player.classId === 'rogue',
      'ok=' + rr.ok + ' floor=' + c3.G.floorNum);
    // Tombstoned old keys are never restored by a failed suspend.
    const store3 = {};
    const d = boot({ store: store3 });
    startRun(d.G, 'wanderer', 'knight', 4242);
    d.G.suspendRun();
    const d2 = boot({ store: store3 });
    d2.faults.removeItem = 'noop'; // resume consumes via tombstone only; keys stay
    d2.G.resumeRun();
    d2.faults.removeItem = undefined;
    d2.G.gold = 777; // play on: the new suspend differs from the consumed save
    let dCalls = 0;
    d2.faults.setItemFault = (k) => (k === SUSPEND && ++dCalls === 1 ? 'throw' : null);
    const r3 = d2.G.suspendRun();
    check('R8 failed re-suspend reports failure', r3 && r3.ok === false);
    check('R8 failed re-suspend does not resurrect the tombstoned save',
      store3[SUSPEND] === undefined && store3[SUSPEND + '.bak'] === undefined &&
      d2.G.hasSuspendedRun() === false);
    check('R8 live run untouched by the failed re-suspend',
      d2.G.gameState === 'playing' && d2.G.gold === 777);
  })();
})();

// ================= S. MC-113 — health / retirement semantics =================
(function sectionS() {
  // Fill 7 slots after the relic under test so the 9th grant retires it.
  const FILLERS = ['whetstone', 'lucky-coin', 'swift-boots', 'thornmail',
    'golden-chalice', 'bears-endurance', 'sharp-edge'];
  function grantAll(G, ids) { ids.forEach((id) => G.applyRelic(G.player, id)); }
  function retireOldest(G, id) { return G.applyRelic(G.player, id); } // 9th grant
  function validateOk(G) {
    const json = G.serializeRun();
    return json !== null && validateIn(G, JSON.parse(json)) === null;
  }
  // S1: receipt exactness — wound is preserved across damage + healing
  // + retirement, matching the no-relic counterfactual exactly.
  (function () {
    // Heart Vessel: gain at full (40/40 -> 48/48), take 25, heal 16, retire.
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242); // knight base 40
    b.G.applyRelic(b.G.player, 'heart-vessel'); // 48/48
    b.G.player.hp -= 25; // 23/48
    b.G.player.hp = Math.min(b.G.player.maxhp, b.G.player.hp + 16); // 39/48
    grantAll(b.G, FILLERS); // bears-endurance +12 -> 51/60
    const res = retireOldest(b.G, 'assassins-hood'); // retires heart-vessel
    check('S1 heart-vessel retirement preserves the wound (43/52)',
      res.removed === 'heart-vessel' && b.G.player.hp === 43 && b.G.player.maxhp === 52,
      'hp=' + b.G.player.hp + ' maxhp=' + b.G.player.maxhp);
    check('S1 post-retirement save validates', validateOk(b.G));
    // Counterfactual: same damage/heal without the relic, then bears:
    // 40-25+16 = 31/40, +12 = 43/52.
    const c = boot({ store: {} });
    startRun(c.G, 'wanderer', 'knight', 4242);
    c.G.player.hp -= 25;
    c.G.player.hp = Math.min(c.G.player.maxhp, c.G.player.hp + 16);
    c.G.applyRelic(c.G.player, 'bears-endurance');
    check('S1 counterfactual matches (43/52)', c.G.player.hp === 43 && c.G.player.maxhp === 52);
    // Blood Pact: gain at full (40->30), take 15, heal 16, retire.
    const d = boot({ store: {} });
    startRun(d.G, 'wanderer', 'knight', 4242);
    d.G.applyRelic(d.G.player, 'blood-pact'); // 30/30
    d.G.player.hp -= 25; // 5/30
    d.G.player.hp = Math.min(d.G.player.maxhp, d.G.player.hp + 16); // 21/30
    grantAll(d.G, FILLERS); // bears +12 -> 33/42
    const res2 = retireOldest(d.G, 'assassins-hood');
    check('S1 blood-pact retirement restores exactly the recorded loss (43/52)',
      res2.removed === 'blood-pact' && d.G.player.hp === 43 && d.G.player.maxhp === 52,
      'hp=' + d.G.player.hp + ' maxhp=' + d.G.player.maxhp);
    check('S1 blood-pact post-retirement save validates', validateOk(d.G));
  })();
  // S2: cursed disadvantages are removed exactly; combat modifiers too.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.applyRelic(b.G.player, 'greed-idol'); // goldMult +0.5, dodge -0.10
    const dodgeAfter = b.G.player.dodgeChance;
    grantAll(b.G, FILLERS);
    const res = retireOldest(b.G, 'assassins-hood');
    check('S2 greed-idol retirement restores dodge and gold exactly',
      res.removed === 'greed-idol' &&
      Math.abs(b.G.player.dodgeChance - 0.10) < 1e-9 && // swift-boots only
      Math.abs(b.G.player.goldMult - 1.25) < 1e-9, // golden-chalice +0.25 stays
      'dodge=' + b.G.player.dodgeChance + ' goldMult=' + b.G.player.goldMult);
    const c = boot({ store: {} });
    startRun(c.G, 'wanderer', 'knight', 4242);
    c.G.applyRelic(c.G.player, 'heavy-crown'); // +12 max HP, dodge -0.15
    grantAll(c.G, FILLERS);
    const res2 = retireOldest(c.G, 'assassins-hood');
    check('S2 heavy-crown retirement restores max HP and dodge',
      res2.removed === 'heavy-crown' && c.G.player.maxhp === 40 + 12 &&
      Math.abs(c.G.player.dodgeChance - 0.10) < 1e-9, // swift-boots only
      'maxhp=' + c.G.player.maxhp + ' dodge=' + c.G.player.dodgeChance);
    check('S2 post-retirement saves validate', validateOk(b.G) && validateOk(c.G));
  })();
  // S3: pre-fix save — blood-pact taken while hurt retires with NO
  // invented heal (the table's full-health -10 HP is not reversed).
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.player.hp = 5; // hurt: pact costs no current HP
    b.G.applyRelic(b.G.player, 'blood-pact');
    check('S3 live receipt records hp delta 0 for a hurt gain',
      b.G.player.relicDeltas['blood-pact'].hp === 0);
    grantAll(b.G, FILLERS); // bears-endurance heals +12 -> 17/42
    const save = JSON.parse(b.G.serializeRun());
    delete save.player.relicDeltas; // pre-fix shape: no receipts
    const live = boot({ store: {} });
    startRun(live.G, 'delver', 'rogue', 999);
    check('S3 pre-fix save restores', live.G.restoreRun(JSON.stringify(save)).ok === true);
    const res = live.G.applyRelic(live.G.player, 'assassins-hood');
    check('S3 fallback retirement invents no heal (hp 17, maxhp 52)',
      res.removed === 'blood-pact' && live.G.player.hp === 17 && live.G.player.maxhp === 52,
      'hp=' + live.G.player.hp + ' maxhp=' + live.G.player.maxhp);
    check('S3 post-retirement save validates', validateOk(live.G));
  })();
  // S4: pre-fix save — a GAIN-type relic's table delta is exact, so
  // its retirement still reverses the HP exactly (wound preserved).
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242); // 40/40
    b.G.applyRelic(b.G.player, 'heart-vessel'); // 48/48
    b.G.player.hp -= 10; // 38/48
    grantAll(b.G, FILLERS);
    const save = JSON.parse(b.G.serializeRun());
    delete save.player.relicDeltas;
    const live = boot({ store: {} });
    startRun(live.G, 'delver', 'rogue', 999);
    live.G.restoreRun(JSON.stringify(save));
    const res = live.G.applyRelic(live.G.player, 'assassins-hood');
    check('S4 gain-type fallback retirement reverses exactly (42/52)',
      res.removed === 'heart-vessel' && live.G.player.hp === 42 && live.G.player.maxhp === 52,
      'hp=' + live.G.player.hp + ' maxhp=' + live.G.player.maxhp);
    check('S4 post-retirement save validates', validateOk(live.G));
  })();
  // S5: pre-fix save — a clamped max-HP loss is not over-restored.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'rogue', 4242); // rogue base maxhp 28
    b.G.player.maxhp = 4; b.G.player.hp = 4; b.G.player.bonusMaxHp = -24;
    b.G.applyRelic(b.G.player, 'blood-pact'); // maxhp 4 -> 1 (clamped, true -3)
    check('S5 clamped gain records receipt maxhp -3 (not table -10)',
      b.G.player.relicDeltas['blood-pact'].maxhp === -3 &&
      b.G.player.relicDeltas['blood-pact'].hp === -3);
    grantAll(b.G, FILLERS); // bears +12 -> 13/13, bonus -22
    const save = JSON.parse(b.G.serializeRun());
    delete save.player.relicDeltas;
    const live = boot({ store: {} });
    startRun(live.G, 'delver', 'rogue', 999);
    live.G.restoreRun(JSON.stringify(save));
    const res = live.G.applyRelic(live.G.player, 'assassins-hood');
    check('S5 fallback retirement caps maxhp at base+bonus (16, not 23)',
      res.removed === 'blood-pact' && live.G.player.maxhp === 16 &&
      live.G.player.bonusMaxHp === -12,
      'maxhp=' + live.G.player.maxhp + ' bonus=' + live.G.player.bonusMaxHp);
    check('S5 fallback retirement invents no heal (hp 13)',
      live.G.player.hp === 13, 'hp=' + live.G.player.hp);
    check('S5 post-retirement save validates', validateOk(live.G));
  })();
  // S6: replacement + reacquisition — retire, re-grant, retire again:
  // no stacking, no double-count, wound preserved throughout.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.applyRelic(b.G.player, 'heart-vessel'); // 48/48
    b.G.player.hp -= 8; // 40/48
    grantAll(b.G, FILLERS); // bears +12 -> 52/60
    const r1 = retireOldest(b.G, 'assassins-hood'); // retires heart-vessel
    check('S6 first retirement: hp 44/52 (wound 8 preserved)',
      r1.removed === 'heart-vessel' && b.G.player.hp === 44 && b.G.player.maxhp === 52,
      'hp=' + b.G.player.hp + ' maxhp=' + b.G.player.maxhp);
    // Reacquire: a fresh grant heals +8 again (gain behaviour) and
    // retires the oldest filler (whetstone) as the 9th relic; then a
    // second retirement removes only the next-oldest (lucky-coin).
    const g = b.G.applyRelic(b.G.player, 'heart-vessel');
    check('S6 reacquisition grants once (52/60, no stacking)',
      g.ok === true && g.removed === 'whetstone' &&
      b.G.player.hp === 52 && b.G.player.maxhp === 60 &&
      b.G.player.relics.filter((x) => x === 'heart-vessel').length === 1,
      'hp=' + b.G.player.hp + ' maxhp=' + b.G.player.maxhp + ' removed=' + g.removed);
    const r2 = b.G.applyRelic(b.G.player, 'titan-grip'); // retires lucky-coin (oldest now)
    check('S6 second retirement removes only the oldest (lucky-coin)',
      r2.removed === 'lucky-coin' && b.G.player.bonusAtk === 3 + 5,
      'removed=' + r2.removed + ' bonusAtk=' + b.G.player.bonusAtk);
    check('S6 post-sequence save validates', validateOk(b.G));
  })();
  // S7: retirement can never kill — hero at 1 HP retires a +max-HP relic.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.applyRelic(b.G.player, 'heart-vessel'); // 48/48
    grantAll(b.G, FILLERS); // bears +12 -> 60 max
    b.G.player.hp = 1; // hurt to 1 HP just before the retirement
    const res = retireOldest(b.G, 'assassins-hood');
    check('S7 retirement at 1 HP never kills (hp 1, maxhp 52)',
      res.removed === 'heart-vessel' && b.G.player.hp === 1 && b.G.player.maxhp === 52,
      'hp=' + b.G.player.hp + ' maxhp=' + b.G.player.maxhp);
    check('S7 post-retirement save validates', validateOk(b.G));
  })();
})();

console.log('\nmc9-mc111-113: ' + passes + ' passed, ' + failures.length + ' failed');
if (failures.length) {
  console.log('FAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
  process.exit(1);
}
process.exit(0);
