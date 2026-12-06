'use strict';
// THE MOSSY CRYPT — MC-085: resume must NOT proceed when the
// consumed-save protection fails.
//
// The consumed-save protocol (MC-052) exists so one suspend can be
// resumed exactly once: the tombstone records the consumption BEFORE
// the suspend keys are deleted, and a deletion failure can never
// silently allow a duplicate resume. On the base code the order was
// reversed — restoreRun() mutated the live game FIRST, then
// _consumeSave() ran, and its "failed" result was merely reported
// (result.consumed === "failed") while the resume still returned
// ok:true. With the tombstone write failing AND both deletes failing,
// the keys stayed on disk with no tombstone, so a fresh process
// offered Continue again and the SAME save resumed a second time
// (duplicate run, double-counted totals).
//
// The fix (serialization.js _tryCandidate): record the tombstone
// BEFORE restoreRun() mutates anything. If the tombstone cannot be
// recorded durably, the resume is BLOCKED (ok:false) with nothing
// mutated, so the intact save stays available for a retry. A restore
// that then fails releases the marker again (best effort).
//
// This harness reproduces the defect on the base code (T1/T2 fail
// there: resume proceeds, then the same save resumes again) and
// passes on the fixed code. It uses the mc9-persist.cjs boot shape
// (one vm "process" per boot, shared localStorage backing object,
// live fault toggles) so the storage-failure scenarios are exact.
//
// Usage: node tests/harness/mc9-mc85-consume.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');
const script = gameScript();

const failures = [];
const passes = [];
function check(name, ok, extra = '') {
  if (ok) { passes.push(name); console.log('PASS | ' + name + (extra ? ' | ' + extra : '')); }
  else { failures.push(name); console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
}

// ---------- stub DOM (mc9-persist.cjs shape, trimmed) ----------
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

function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {}, _attrs: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
      toggle: (c, f) => { if (f === undefined) { if (el._cls.has(c)) el._cls.delete(c); else el._cls.add(c); } else if (f) el._cls.add(c); else el._cls.delete(c); },
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getAttribute: (a) => el._attrs[a],
    setAttribute: (a, v) => { el._attrs[a] = String(v); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
    querySelector: () => null,
    querySelectorAll: () => [],
    focus: () => {},
    click: () => { (el._handlers.click || []).forEach((fn) => fn()); },
  };
  return el;
}

const ALL_IDS = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
  'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
  'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
  'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'buildSummaryLine',
  'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
  'boonLine', 'dailyInfo', 'seedInput', 'dailyBtn', 'touch',
  'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
  'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
  'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
  'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
  'pauseBtn', 'pauseOverlay', 'pauseTitle', 'resumeBtn', 'suspendQuitBtn',
  'quitMenuBtn', 'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
  'continueBtn', 'srAnnouncer', 'srAnnouncerAssertive'];

// Boot one "process": a fresh vm context. opts:
//   store: shared localStorage backing object (one per simulated profile dir)
//   faults: { setItem:'throw-quota'|'throw-consumed-only',
//             removeItem:'throw'|'noop', getItem:'throw' }
//     consulted live, so a test can toggle faults between operations.
function boot(opts) {
  opts = opts || {};
  const elements = {};
  ALL_IDS.forEach((id) => { elements[id] = makeEl(id); });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'quitConfirmRow', 'continueBtn'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  elements.startScreen.children = ['startBtn', 'seedInput', 'dailyBtn', 'continueBtn'].map((i) => elements[i]);
  elements.endScreen.children = [elements.againBtn];
  elements.pauseOverlay.children = ['resumeBtn', 'suspendQuitBtn', 'quitMenuBtn',
    'quitConfirmYes', 'quitConfirmNo'].map((i) => elements[i]);

  const store = (opts.store) || {};
  const faults = opts.faults || {};
  const lsStub = {
    getItem: (k) => {
      if (faults.getItem === 'throw') throw new Error('simulated storage read failure');
      return (typeof store[k] === 'string' ? store[k] : null);
    },
    setItem: (k, v) => {
      if (faults.setItem === 'throw-quota') throw new Error('QuotaExceededError: simulated quota');
      if (faults.setItem === 'throw-consumed-only' && String(k).indexOf('.consumed') !== -1)
        throw new Error('QuotaExceededError: simulated quota on tombstone');
      store[k] = String(v);
    },
    removeItem: (k) => {
      if (faults.removeItem === 'throw') throw new Error('simulated remove failure');
      if (faults.removeItem === 'noop') return;
      delete store[k];
    },
  };

  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
    body: makeEl('body'),
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {},
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    localStorage: lsStub,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    Date,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc9-mc85-boot' });
  return { G: sandbox, elements, store, faults,
    click: (id) => {
      const el = elements[id];
      const fns = el && el._handlers && el._handlers.click;
      if (!fns || !fns.length) return false;
      fns.forEach((fn) => { try { fn({}); } catch (e) {} });
      return true;
    } };
}

function startRun(G, diff, cls, seed) {
  G.setDifficulty(diff);
  G.resetRun(cls || 'knight', seed === undefined ? 4242 : seed);
}

// Live-state snapshot: everything restoreRun can touch.
function snapshot(G) {
  try {
    return JSON.stringify({
      floorNum: G.floorNum, player: G.player, enemies: G.enemies, items: G.items,
      gold: G.gold, kills: G.kills, turnCount: G.turnCount, gameState: G.gameState,
    });
  } catch (e) { return 'SNAPSHOT-FAILED:' + e.message; }
}

// ================= T1: resume is BLOCKED when consumption cannot be recorded =================
{
  const store = {};
  const p1 = boot({ store });
  startRun(p1.G, 'wanderer', 'knight', 4242);
  const sus = p1.G.suspendRun();
  check('T1 suspend succeeds', !!(sus && sus.ok), sus && sus.reason);
  const p2 = boot({ store });
  const before = snapshot(p2.G);
  p2.faults.removeItem = 'noop';          // deletes silently do nothing
  p2.faults.setItem = 'throw-consumed-only'; // tombstone write throws (quota)
  const r = p2.G.resumeRun();
  check('T1 resume is BLOCKED when the tombstone cannot be recorded',
    r && r.ok === false, 'ok=' + (r && r.ok) + ' consumed=' + (r && r.consumed) + ' reason=' + (r && r.reason));
  check('T1 blocked resume reports the consumption failure, not corruption',
    r && typeof r.reason === 'string' && /consum/i.test(r.reason),
    'reason=' + (r && r.reason));
  check('T1 blocked resume does NOT mutate the live game into the run',
    snapshot(p2.G) === before, 'gameState=' + p2.G.gameState);
  check('T1 blocked resume leaves the save intact for a retry',
    store[p2.G.SUSPEND_KEY] !== undefined && p2.G.hasSuspendedRun() === true,
    'primary present=' + (store[p2.G.SUSPEND_KEY] !== undefined));
  // The same save must NOT be resumable twice from a fresh process
  // while the fault stands — and must resume cleanly once it clears.
  const p3 = boot({ store });
  p3.faults.removeItem = 'noop';
  p3.faults.setItem = 'throw-consumed-only';
  const r3 = p3.G.resumeRun();
  check('T1 fresh process: resume stays blocked while the fault stands',
    r3 && r3.ok === false, 'ok=' + (r3 && r3.ok));
  p3.faults.removeItem = undefined;
  p3.faults.setItem = undefined;
  const r3b = p3.G.resumeRun();
  check('T1 retry after the fault clears resumes exactly once',
    r3b && r3b.ok === true && r3b.consumed === 'deleted',
    'ok=' + (r3b && r3b.ok) + ' consumed=' + (r3b && r3b.consumed));
  const r3c = p3.G.resumeRun();
  check('T1 second resume after a clean consume fails (exactly-once)',
    r3c && r3c.ok === false, 'ok=' + (r3c && r3c.ok));
}

// ================= T2: the Continue button path blocks the same way =================
{
  const store = {};
  const p1 = boot({ store });
  startRun(p1.G, 'wanderer', 'knight', 4242);
  p1.G.suspendRun();
  const p2 = boot({ store });
  p2.faults.removeItem = 'noop';
  p2.faults.setItem = 'throw-consumed-only';
  const shown = p2.G.refreshContinueButton();
  check('T2 Continue is offered for the stored suspend', shown === true);
  const clicked = p2.click('continueBtn');
  check('T2 Continue click does NOT enter the run while consumption fails',
    p2.G.gameState !== 'playing', 'gameState=' + p2.G.gameState);
  check('T2 Continue stays offered after the blocked resume',
    p2.G.refreshContinueButton() === true && !p2.elements.continueBtn._cls.has('hidden'));
  p2.faults.removeItem = undefined;
  p2.faults.setItem = undefined;
  p2.click('continueBtn');
  check('T2 Continue click resumes once the fault clears',
    p2.G.gameState === 'playing', 'gameState=' + p2.G.gameState);
}

// ================= T3: tombstone-only consume still resumes (D2 preserved) =================
{
  const store = {};
  const p1 = boot({ store });
  startRun(p1.G, 'nightmare', 'acolyte', 4242);
  p1.G.suspendRun();
  const p2 = boot({ store });
  p2.faults.removeItem = 'throw'; // deletes fail, tombstone write works
  const r = p2.G.resumeRun();
  check('T3 resume succeeds when deletion throws but the tombstone records',
    r && r.ok === true, 'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
  check('T3 failed deletion is reported as tombstone, not deleted',
    r && r.consumed === 'tombstone', 'consumed=' + (r && r.consumed));
  const r2 = p2.G.resumeRun();
  check('T3 second resume blocked by the tombstone despite keys present',
    r2 && r2.ok === false, 'ok=' + (r2 && r2.ok));
  p2.faults.removeItem = undefined;
  const p3 = boot({ store });
  check('T3 fresh process: Continue hidden for a tombstone-consumed save',
    p3.G.hasSuspendedRun() === false && p3.G.refreshContinueButton() === false);
}

// ================= T4: normal path unchanged =================
{
  const store = {};
  const p1 = boot({ store });
  startRun(p1.G, 'delver', 'ranger', 4242);
  const sus = p1.G.suspendRun();
  check('T4 suspend succeeds', !!(sus && sus.ok));
  const p2 = boot({ store });
  const r = p2.G.resumeRun();
  check('T4 normal resume succeeds with clean consumption',
    r && r.ok === true && r.consumed === 'deleted',
    'ok=' + (r && r.ok) + ' consumed=' + (r && r.consumed));
  check('T4 normal resume deletes both keys',
    store[p2.G.SUSPEND_KEY] === undefined && store[p2.G.SUSPEND_BACKUP_KEY] === undefined);
  check('T4 second resume fails (no duplicate)', p2.G.resumeRun().ok === false);
}

// ================= T5: a failed restore releases the tombstone (no save lost) =================
{
  const store = {};
  const p1 = boot({ store });
  startRun(p1.G, 'wanderer', 'knight', 4242);
  p1.G.suspendRun();
  // Corrupt the primary into valid JSON that FAILS validation (floor 99),
  // so its restore fails AFTER the tombstone is written; the backup is
  // intact, so the resume must release the marker and fall back to it.
  const bad = JSON.parse(store[p1.G.SUSPEND_KEY]);
  bad.floorNum = 99;
  store[p1.G.SUSPEND_KEY] = JSON.stringify(bad);
  const p2 = boot({ store });
  const r = p2.G.resumeRun();
  check('T5 corrupt primary falls back to the backup',
    r && r.ok === true, 'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
  check('T5 fallback resume still consumes exactly once',
    p2.G.resumeRun().ok === false, 'second resume ok=' + p2.G.resumeRun().ok);
}

console.log('\n' + (failures.length
  ? 'MC-085 CONSUME CHECKS FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : 'ALL MC-085 CONSUME CHECKS PASS (' + passes.length + ' checks)'));
process.exit(failures.length ? 1 : 0);
