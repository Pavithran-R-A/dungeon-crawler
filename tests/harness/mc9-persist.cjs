'use strict';
// THE MOSSY CRYPT — MC-047..MC-053 persistence defects (Wave 2, Step 2).
//
// Reproduces, then proves the fixes for, the seven owner-brief §5 defects:
//   A. MC-047/048 — difficulty consistency after resume (one run-difficulty contract).
//   B. MC-049/050 — deep save validation + transactional restore + fuzzing + orientation.
//   C. MC-051 — false durability (session-only fallback must never read as a durable save).
//   D. MC-052 — consumed-save protocol (deletion failures must not allow duplicate resumes).
//   E. MC-053 — backup-only recovery via the actual Continue button.
//   G. MC-070 — merchant identity, position and stock across suspend/resume.
//   H. MC-071 — secret-room discovery state (exactly-once rewards).
//   I. MC-072 — explicit dungeon dimensions across orientations.
//   F. Phase 7 regression baseline (mc-phase7-integration.cjs as a subprocess).
//
// Boot model: fresh vm context per "process" (cross-process simulation —
// a new boot shares ONLY the localStorage store object, exactly like a
// relaunch sharing the same profile dir). _memStore is per-context, so a
// memory-only suspend is invisible to the next boot, as in production.
//
// Usage: node tests/harness/mc9-persist.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const { FakeAudioContext } = require('./fake-audio.cjs');
const script = gameScript();
void gameHtml;

// ---------- stub DOM (modelled on mc-phase7-integration.cjs) ----------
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

// Boot one "process": a fresh vm context. opts:
//   store: shared localStorage backing object (one per simulated profile dir)
//   width/height: window size (portrait 500x900 vs landscape 1280x800)
//   noLocalStorage: true -> localStorage is undefined in this process
//   faults: { setItem:'throw-quota'|'truncate'|'throw-consumed-only',
//             removeItem:'throw'|'noop', getItem:'throw' }
//     consulted live, so a test can toggle faults between operations.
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
  const lsStub = {
    getItem: (k) => {
      if (faults.getItem === 'throw') throw new Error('simulated storage read failure');
      return (typeof store[k] === 'string' ? store[k] : null);
    },
    setItem: (k, v) => {
      if (faults.setItem === 'throw-quota') throw new Error('QuotaExceededError: simulated quota');
      if (faults.setItem === 'throw-consumed-only' && String(k).indexOf('.consumed') !== -1)
        throw new Error('QuotaExceededError: simulated quota on tombstone');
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
  vm.runInContext(script, sandbox, { filename: 'mc9-persist-boot' });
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

// Live-state snapshot: everything restoreRun can touch, as JSON, so a
// failed restore must leave it byte-identical.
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

const MULTS = {
  delver: { hp: 0.8, atk: 0.8, potion: 1, gold: 1, name: 'Delver', potions: 2 },
  wanderer: { hp: 1, atk: 1, potion: 1, gold: 1, name: 'Wanderer', potions: 1 },
  nightmare: { hp: 1.3, atk: 1.2, potion: 0.85, gold: 1.25, name: 'Nightmare', potions: 1 },
};

// Expected scaled HP/ATK of a freshly spawned enemy of `type` on `floor`.
function expectedScaled(G, type, floor, mult) {
  const base = G.ENEMY_TYPES[type];
  if (!base) return null;
  return {
    hp: Math.max(1, Math.round(base.hp(floor) * mult.hp)),
    atk: Math.max(1, Math.round(base.atk(floor) * mult.atk)),
  };
}


// ================= A. MC-047/048 — difficulty consistency after resume =================
(function sectionA() {
  const diffs = ['delver', 'wanderer', 'nightmare'];
  const others = { delver: 'nightmare', wanderer: 'delver', nightmare: 'delver' };
  diffs.forEach((d) => {
    const m = MULTS[d];
    const other = others[d];
    const store = {};
    // Process 1: start a run on difficulty d, suspend.
    const p1 = boot({ store });
    startRun(p1.G, d, 'knight', 4242);
    check('A-' + d + ' run starts with runDifficulty=' + d,
      p1.G.runDifficulty === d && p1.G.runStats.difficultyId === d,
      'runDifficulty=' + p1.G.runDifficulty + ' stats=' + (p1.G.runStats && p1.G.runStats.difficultyId));
    check('A-' + d + ' multipliers match ' + d + ' at start',
      p1.G.enemyHpMult() === m.hp && p1.G.enemyAtkMult() === m.atk &&
      p1.G.potionDropMult() === m.potion && p1.G.goldMult() === m.gold,
      'hp=' + p1.G.enemyHpMult() + ' atk=' + p1.G.enemyAtkMult() +
      ' potion=' + p1.G.potionDropMult() + ' gold=' + p1.G.goldMult());
    // Starting potions: rogue's class baseline is 1, so the Delver +1
    // is visible (knight starts at 2 and masks it via Math.max).
    const pr = boot({ store: {} });
    pr.G.setDifficulty(d);
    pr.G.resetRun('rogue', 4242);
    check('A-' + d + ' starting potions = ' + m.potions + ' (rogue baseline 1)',
      pr.G.player.potions === m.potions, 'potions=' + pr.G.player.potions);
    const floorBefore = p1.G.floorNum;
    const hpBefore = p1.G.player.hp;
    const sus = p1.G.suspendRun();
    check('A-' + d + ' suspend succeeds', !!(sus && sus.ok), sus && sus.reason);
    // Process 2 (reopen): a DIFFERENT difficulty is now selected.
    const p2 = boot({ store });
    p2.G.setDifficulty(other);
    check('A-' + d + ' reopen selects ' + other + ' (selection is independent)',
      p2.G.difficultyId === other, 'difficultyId=' + p2.G.difficultyId);
    // Customer-facing Continue path (the real button), not just resumeRun().
    const shown = p2.G.refreshContinueButton();
    check('A-' + d + ' Continue is offered after reopen',
      shown === true && !p2.elements.continueBtn._cls.has('hidden'));
    const clicked = p2.click('continueBtn');
    check('A-' + d + ' Continue click resumes the run', clicked === true && p2.G.gameState === 'playing',
      'state=' + p2.G.gameState);
    check('A-' + d + ' resumed run keeps runDifficulty=' + d + ' (selection stays ' + other + ')',
      p2.G.runDifficulty === d && p2.G.difficultyId === other,
      'runDifficulty=' + p2.G.runDifficulty + ' difficultyId=' + p2.G.difficultyId);
    check('A-' + d + ' multipliers after resume match ' + d,
      p2.G.enemyHpMult() === m.hp && p2.G.enemyAtkMult() === m.atk &&
      p2.G.potionDropMult() === m.potion && p2.G.goldMult() === m.gold,
      'hp=' + p2.G.enemyHpMult() + ' atk=' + p2.G.enemyAtkMult() +
      ' potion=' + p2.G.potionDropMult() + ' gold=' + p2.G.goldMult());
    check('A-' + d + ' runStats.difficultyId after resume is ' + d,
      p2.G.runStats && p2.G.runStats.difficultyId === d,
      'stats=' + (p2.G.runStats && p2.G.runStats.difficultyId));
    p2.G.updateDifficultyDisplay(false);
    check('A-' + d + ' displayed difficulty is ' + m.name,
      p2.elements.diffName.textContent === m.name,
      'diffName=' + JSON.stringify(p2.elements.diffName.textContent));
    check('A-' + d + ' resumed floor/hp unchanged',
      p2.G.floorNum === floorBefore && p2.G.player.hp === hpBefore,
      'floor=' + p2.G.floorNum + ' hp=' + p2.G.player.hp);
    // Descend a floor: freshly spawned enemies must carry the RUN's scaling.
    p2.G.descend();
    check('A-' + d + ' descend reaches floor 2', p2.G.floorNum === 2, 'floor=' + p2.G.floorNum);
    let spawned = 0, bad = 0, checkedTypes = [];
    for (let i = 0; i < p2.G.enemies.length; i++) {
      const e = p2.G.enemies[i];
      if (e.boss || e.elite) continue;
      const exp = expectedScaled(p2.G, e.type, 2, m);
      if (!exp) { bad++; continue; }
      spawned++;
      checkedTypes.push(e.type);
      if (e.hp !== exp.hp || e.atk !== exp.atk) bad++;
    }
    check('A-' + d + ' floor-2 enemies carry ' + d + ' scaling (' + spawned + ' checked)',
      spawned > 0 && bad === 0,
      'spawned=' + spawned + ' bad=' + bad + ' types=' + checkedTypes.slice(0, 4).join(','));
    check('A-' + d + ' multipliers still ' + d + ' after descend',
      p2.G.enemyHpMult() === m.hp && p2.G.goldMult() === m.gold,
      'hp=' + p2.G.enemyHpMult() + ' gold=' + p2.G.goldMult());
  });

  // Achievement eligibility follows the RUN's difficulty, not the selection.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'nightmare', 'knight', 777);
    check('A-nightmare-ach suspend ok', !!(p1.G.suspendRun() || {}).ok);
    const p2 = boot({ store });
    p2.G.setDifficulty('delver');
    p2.click('continueBtn');
    const summary = p2.G.endRun(true);
    check('A-nightmare-ach resumed Nightmare win counts as a Nightmare win',
      summary && summary.nightmareWins === 1 && p2.G.runStats.difficultyId === 'nightmare',
      'nightmareWins=' + (summary && summary.nightmareWins));
    const p3 = boot({ store: {} });
    startRun(p3.G, 'delver', 'knight', 778);
    const s3 = p3.G.endRun(true);
    check('A-delver-ach Delver win is NOT a Nightmare win',
      s3 && s3.nightmareWins === 0, 'nightmareWins=' + (s3 && s3.nightmareWins));
  })();

  // After a resumed run is abandoned, a NEW run uses the selection again.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'nightmare', 'knight', 4242);
    p1.G.suspendRun();
    const p2 = boot({ store });
    p2.G.setDifficulty('delver');
    p2.click('continueBtn');
    p2.G.quitToMenu();
    check('A-resume-quit selection stays delver',
      p2.G.difficultyId === 'delver' && p2.G.gameState !== 'playing');
    p2.G.setDifficulty('wanderer');
    p2.G.resetRun('knight', 4243);
    check('A-new-run-after-quit uses the selection (wanderer)',
      p2.G.runDifficulty === 'wanderer' && p2.G.enemyHpMult() === 1,
      'runDifficulty=' + p2.G.runDifficulty);
  })();
})();

// ================= B. MC-049/050 — validation, transactional restore, fuzz, orientation =================
(function sectionB() {
  function validSave(G) {
    startRun(G, 'wanderer', 'knight', 4242);
    const json = G.serializeRun();
    return { json, parsed: JSON.parse(json) };
  }
  function freshLive() {
    const b = boot({ store: {} });
    startRun(b.G, 'delver', 'rogue', 999);
    return b;
  }
  // --- B1: invalid-save battery. Each must fail AND leave the live run byte-identical.
  const mutations = [
    ['version 3', (s) => { s.version = 3; }],
    ['version 0', (s) => { s.version = 0; }],
    ['version string', (s) => { s.version = '2'; }],
    ['floorNum 0', (s) => { s.floorNum = 0; }],
    ['floorNum 26', (s) => { s.floorNum = 26; }],
    ['floorNum 1.5', (s) => { s.floorNum = 1.5; }],
    ['floorNum string', (s) => { s.floorNum = '1'; }],
    ['seed missing', (s) => { delete s.seed; }],
    ['seed negative', (s) => { s.seed = -5; }],
    ['rngState -1', (s) => { s.rngState = -1; }],
    ['rngState 2^53 (not exactly representable)', (s) => { s.rngState = 9007199254740992; }],
    ['rngState non-integer', (s) => { s.rngState = 1.5; }],
    ['player missing', (s) => { delete s.player; }],
    ['player hp 0', (s) => { s.player.hp = 0; }],
    ['player hp > maxhp', (s) => { s.player.hp = s.player.maxhp + 1; }],
    ['player maxhp 0', (s) => { s.player.maxhp = 0; }],
    ['player maxhp negative', (s) => { s.player.maxhp = -10; }],
    ['player x out of bounds', (s) => { s.player.x = 99; }],
    ['player y negative', (s) => { s.player.y = -1; }],
    ['player weaponIdx -1', (s) => { s.player.weaponIdx = -1; }],
    ['player weaponIdx 99', (s) => { s.player.weaponIdx = 99; }],
    ['player potions -1', (s) => { s.player.potions = -1; }],
    ['player relics unknown id', (s) => { s.player.relics = ['not-a-relic']; }],
    ['player relics too many', (s) => { s.player.relics = ['heart-vessel', 'whetstone', 'lucky-coin', 'swift-boots', 'thornmail', 'golden-chalice', 'bears-endurance', 'sharp-edge', 'assassins-hood']; }],
    ['player relics duplicated', (s) => { s.player.relics = ['heart-vessel', 'heart-vessel']; }],
    ['player consumables negative', (s) => { s.player.consumables = { bomb: -1, bandage: 1, smoke: 0 }; }],
    ['player classId unknown', (s) => { s.classId = 'wizard'; s.player.classId = 'wizard'; }],
    ['difficultyId unknown', (s) => { s.difficultyId = 'insane'; }],
    ['grid missing', (s) => { delete s.grid; }],
    ['grid ragged rows', (s) => { s.grid[1] = s.grid[1].slice(0, 5); }],
    ['grid wrong height', (s) => { s.grid = s.grid.slice(0, 5); }],
    ['grid tile value 2', (s) => { s.grid[1][1] = 2; }],
    ['grid tile value -1', (s) => { s.grid[1][1] = -1; }],
    ['grid tile value string', (s) => { s.grid[1][1] = '1'; }],
    ['player not on a floor tile', (s) => { s.grid[s.player.y][s.player.x] = 0; }],
    ['stairs not on a floor tile', (s) => { if (s.stairs) s.grid[s.stairs.y][s.stairs.x] = 0; }],
    ['stairs out of bounds', (s) => { s.stairs = { x: 99, y: 99 }; }],
    ['enemies not an array', (s) => { s.enemies = {}; }],
    ['enemy unknown type', (s) => { s.enemies.push({ type: 'dragon', name: 'Dragon', x: 2, y: 2, hp: 10, maxhp: 10, atk: 5 }); }],
    ['enemy hp 0', (s) => { if (s.enemies.length) s.enemies[0].hp = 0; }],
    ['enemy hp > maxhp', (s) => { if (s.enemies.length) s.enemies[0].hp = s.enemies[0].maxhp + 50; }],
    ['enemy x out of bounds', (s) => { if (s.enemies.length) s.enemies[0].x = 99; }],
    ['enemy atk 0', (s) => { if (s.enemies.length) s.enemies[0].atk = 0; }],
    ['enemy boss bad type', (s) => { s.enemies.push({ type: 'skeleton', name: 'Fake', x: 2, y: 2, hp: 10, maxhp: 10, atk: 5, boss: true, specialName: 'X' }); }],
    ['items not an array', (s) => { s.items = null; }],
    ['item unknown kind', (s) => { s.items.push({ kind: 'spaceship', x: 2, y: 2 }); }],
    ['item gold negative amt', (s) => { s.items.push({ kind: 'gold', x: 2, y: 2, amt: -5 }); }],
    ['item weapon bad idx', (s) => { s.items.push({ kind: 'weapon', x: 2, y: 2, idx: 99 }); }],
    ['item consumable bad sub', (s) => { s.items.push({ kind: 'consumable', sub: 'grenade', x: 2, y: 2 }); }],
    ['item relic unknown id', (s) => { s.items.push({ kind: 'relic', relicId: 'nope', x: 2, y: 2 }); }],
    ['item x out of bounds', (s) => { s.items.push({ kind: 'potion', x: -1, y: 2 }); }],
    ['gold negative', (s) => { s.gold = -1; }],
    ['kills negative', (s) => { s.kills = -1; }],
    ['turnCount non-integer', (s) => { s.turnCount = 2.5; }],
    ['traps bad kind', (s) => { s.traps.push({ x: 2, y: 2, kind: 'lava', armed: true, triggered: false }); }],
    ['traps x out of bounds', (s) => { s.traps.push({ x: 99, y: 2, kind: 'spike', armed: true, triggered: false }); }],
    ['shrines not an array', (s) => { s.shrines = 'nope'; }],
    ['vaults bad entry', (s) => { s.vaults.push({ x: 99, y: 99, w: 3, h: 3 }); }],
    ['fountains bad entry', (s) => { s.fountains.push({ x: 2 }); }],
    ['lastReliefFloor negative', (s) => { s.lastReliefFloor = -1; }],
    ['stats kills negative', (s) => { s.stats = Object.assign({}, s.stats, { kills: -3 }); }],
    ['stats wrong type', (s) => { s.stats = 'nope'; }],
    ['floats not an array', (s) => { s.floats = 42; }],
    ['messages not an array', (s) => { s.messages = {}; }],
    ['gameState dead', (s) => { s.gameState = 'dead'; }],
    ['gameState won', (s) => { s.gameState = 'won'; }],
    ['genWeaponDueIdx bad', (s) => { s.genWeaponDueIdx = 99; }],
    ['totalPotionsDrunk negative', (s) => { s.totalPotionsDrunk = -1; }],
  ];
  const probe = boot({ store: {} });
  const base = validSave(probe.G);
  let batteryFails = 0;
  mutations.forEach(([name, mutate]) => {
    const live = freshLive();
    const before = snapshot(live.G);
    const save = JSON.parse(JSON.stringify(base.parsed));
    try { mutate(save); } catch (e) { /* mutation itself invalid — skip */ return; }
    let result = null, threw = false;
    try { result = live.G.restoreRun(JSON.stringify(save)); }
    catch (e) { threw = true; result = { ok: false, reason: 'threw: ' + e.message }; }
    const intact = snapshot(live.G) === before;
    const ok = !threw && result && result.ok === false && intact;
    if (!ok) batteryFails++;
    check('B1 reject + live untouched: ' + name, ok,
      'threw=' + threw + ' ok=' + (result && result.ok) + ' intact=' + intact +
      ' reason=' + (result && result.reason));
  });
  check('B1 battery: all ' + mutations.length + ' invalid saves rejected with live state intact',
    batteryFails === 0, batteryFails + ' failures');

  // Corrupt JSON outright.
  (function () {
    const live = freshLive();
    const before = snapshot(live.G);
    const r1 = live.G.restoreRun('{not json');
    const r2 = live.G.restoreRun('');
    const r3 = live.G.restoreRun(null);
    check('B-corrupt-JSON rejected, live untouched',
      r1 && r1.ok === false && r2 && r2.ok === false && r3 && r3.ok === false &&
      snapshot(live.G) === before,
      'r1=' + (r1 && r1.ok) + ' r2=' + (r2 && r2.ok) + ' r3=' + (r3 && r3.ok));
  })();

  // Control: a valid v2 save restores exactly; a valid v1 save migrates (Phase 7 D-7.4).
  (function () {
    const live = freshLive();
    const r = live.G.restoreRun(base.json);
    check('B-control valid v2 save restores',
      r && r.ok === true && live.G.floorNum === base.parsed.floorNum &&
      live.G.player.hp === base.parsed.player.hp,
      'ok=' + (r && r.ok));
    const live2 = freshLive();
    const v1 = JSON.parse(JSON.stringify(base.parsed));
    v1.version = 1;
    delete v1.shrines; delete v1.vaults; delete v1.fountains; delete v1.lastReliefFloor;
    const r2 = live2.G.restoreRun(JSON.stringify(v1));
    check('B-control valid v1 save migrates (migratedFrom:1)',
      r2 && r2.ok === true && r2.migratedFrom === 1 &&
      Array.isArray(live2.G.shrines) && live2.G.lastReliefFloor === 0,
      'ok=' + (r2 && r2.ok) + ' migratedFrom=' + (r2 && r2.migratedFrom));
  })();

  // --- B-fuzz: seeded deterministic mutations of a valid save.
  (function () {
    let seed = 20261205;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const live0 = freshLive();
    let live = live0;
    let before = snapshot(live.G);
    let restoredOk = 0, rejected = 0, corruptLive = 0, threw = 0;
    const N = 300;
    for (let i = 0; i < N; i++) {
      const kind = Math.floor(rnd() * 5);
      let json = base.json;
      if (kind === 0) {
        // byte flips inside the JSON string
        const pos = Math.floor(rnd() * json.length);
        const ch = pick(['{', '}', '"', '0', '9', 'x', ',', ':', 'e']);
        json = json.slice(0, pos) + ch + json.slice(pos + 1);
      } else if (kind === 1) {
        // truncation
        json = json.slice(0, Math.floor(rnd() * json.length));
      } else if (kind === 2) {
        // delete a top-level key
        const s = JSON.parse(json);
        const keys = Object.keys(s);
        delete s[pick(keys)];
        json = JSON.stringify(s);
      } else if (kind === 3) {
        // corrupt a nested value's type
        const s = JSON.parse(json);
        const paths = [['player', 'hp'], ['floorNum'], ['gold'], ['grid'], ['enemies'],
          ['player', 'x'], ['rngState'], ['difficultyId'], ['stats', 'kills']];
        const p = pick(paths);
        let obj = s;
        for (let j = 0; j < p.length - 1; j++) obj = obj[p[j]];
        const bad = pick([null, 'x', -1, 1.5, [], {}, true, 999999]);
        obj[p[p.length - 1]] = bad;
        json = JSON.stringify(s);
      } else {
        // duplicate / swap two fields
        const s = JSON.parse(json);
        s.floorNum = s.gold; s.gold = s.floorNum;
        json = JSON.stringify(s);
      }
      let res = null;
      try { res = live.G.restoreRun(json); }
      catch (e) { threw++; continue; }
      if (res && res.ok) {
        restoredOk++;
        // A restore that SUCCEEDS must still leave a self-consistent run:
        // re-serialising the restored state must pass the same validator.
        // (validateFloor() is deliberately NOT re-run here: it enforces
        // generation-time accounting/occupancy that legitimate mid-run
        // states can violate — see _validateSave's note.)
        let re = null;
        try { re = JSON.parse(live.G.serializeRun()); } catch (e) { re = null; }
        const stillValid = !!re && live.G._validateSave ? live.G._validateSave(re) === null : !!re;
        if (!stillValid) corruptLive++;
      } else {
        rejected++;
        if (snapshot(live.G) !== before) corruptLive++;
      }
      // After a successful restore, re-boot the baseline so later
      // iterations keep comparing against a known-good live state.
      if (res && res.ok) { live = freshLive(); before = snapshot(live.G); }
    }
    check('B-fuzz 300 mutations: no throws, no live-state corruption',
      threw === 0 && corruptLive === 0,
      'threw=' + threw + ' corruptLive=' + corruptLive + ' restoredOk=' + restoredOk + ' rejected=' + rejected);
  })();

  // --- B-orientation: portrait <-> landscape resume keeps the dungeon's own geometry.
  (function () {
    // Portrait boot: 15x24 grid.
    const storeP = {};
    const p1 = boot({ store: storeP, width: 500, height: 900 });
    check('B-orient portrait boot uses 15x24', p1.G.COLS === 15 && p1.G.ROWS === 24,
      'COLS=' + p1.G.COLS + ' ROWS=' + p1.G.ROWS);
    startRun(p1.G, 'wanderer', 'knight', 5150);
    const px = p1.G.player.x, py = p1.G.player.y, pFloor = p1.G.floorNum;
    const sus = p1.G.suspendRun();
    check('B-orient portrait suspend ok', !!(sus && sus.ok), sus && sus.reason);
    // Landscape reopen.
    const p2 = boot({ store: storeP, width: 1280, height: 800 });
    check('B-orient landscape boot defaults 26x17 before resume',
      p2.G.COLS === 26 && p2.G.ROWS === 17, 'COLS=' + p2.G.COLS + ' ROWS=' + p2.G.ROWS);
    p2.click('continueBtn');
    check('B-orient portrait save resumes in landscape',
      p2.G.gameState === 'playing' && p2.G.floorNum === pFloor,
      'state=' + p2.G.gameState + ' floor=' + p2.G.floorNum);
    check('B-orient grid keeps portrait geometry 15x24 after resume',
      p2.G.COLS === 15 && p2.G.ROWS === 24 &&
      p2.G.grid.length === 24 && p2.G.grid[0].length === 15,
      'COLS=' + p2.G.COLS + ' ROWS=' + p2.G.ROWS +
      ' grid=' + p2.G.grid.length + 'x' + (p2.G.grid[0] && p2.G.grid[0].length));
    check('B-orient player position preserved across rotation',
      p2.G.player.x === px && p2.G.player.y === py, 'x=' + p2.G.player.x + ' y=' + p2.G.player.y);
    const vf = (typeof p2.G.validateFloor === 'function') ? p2.G.validateFloor() : { ok: true };
    check('B-orient resumed floor validates', vf.ok === true, vf.reason || '');
    // Descend in the resumed portrait-geometry run: next floor is 15x24 too.
    p2.G.descend();
    check('B-orient descend keeps 15x24 geometry',
      p2.G.COLS === 15 && p2.G.ROWS === 24 && p2.G.grid.length === 24,
      'COLS=' + p2.G.COLS + ' ROWS=' + p2.G.ROWS);
    // Reverse: landscape -> portrait.
    const storeL = {};
    const l1 = boot({ store: storeL, width: 1280, height: 800 });
    startRun(l1.G, 'delver', 'rogue', 5151);
    l1.G.suspendRun();
    const l2 = boot({ store: storeL, width: 500, height: 900 });
    l2.click('continueBtn');
    check('B-orient landscape save resumes in portrait with 26x17 geometry',
      l2.G.gameState === 'playing' && l2.G.COLS === 26 && l2.G.ROWS === 17 &&
      l2.G.grid.length === 17 && l2.G.grid[0].length === 26,
      'state=' + l2.G.gameState + ' COLS=' + l2.G.COLS + ' ROWS=' + l2.G.ROWS);
  })();
})();


// ================= C. MC-051 — false durability =================
(function sectionC() {
  // C1: no localStorage at all — the save lives only in this process's memory.
  (function () {
    const store = {};
    const p1 = boot({ store, noLocalStorage: true });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    const sus = p1.G.suspendRun();
    check('C1 no-localStorage suspend is NOT reported as durable success',
      !(sus && sus.ok === true && !sus.durability) && (sus && sus.ok === false),
      'ok=' + (sus && sus.ok) + ' durability=' + (sus && sus.durability) + ' reason=' + (sus && sus.reason));
    check('C1 no-localStorage suspend names the session-only fallback',
      sus && (sus.durability === 'session-only' || (sus.reason || '').indexOf('memory') !== -1 ||
        (sus.reason || '').indexOf('session') !== -1),
      'durability=' + (sus && sus.durability) + ' reason=' + (sus && sus.reason));
    // A fresh process cannot see a memory-only suspend.
    const p2 = boot({ store, noLocalStorage: true });
    check('C1 memory-only suspend is invisible to the next process',
      p2.G.hasSuspendedRun() === false, 'hasSuspendedRun=' + p2.G.hasSuspendedRun());
    // The detailed storage API distinguishes the three states.
    if (typeof p1.G.storageSetDetailed === 'function') {
      const d = p1.G.storageSetDetailed('probe-key', 'x');
      check('C1 storageSetDetailed reports memory fallback as not durable',
        d && d.ok === true && d.durable === false, JSON.stringify(d));
    } else {
      check('C1 storageSetDetailed exists', false, 'missing — MC-051 fix not present');
    }
  })();

  // C2: quota — setItem throws. A suspend must fail, and a pre-existing suspend must survive.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    const first = p1.G.suspendRun();
    check('C2 baseline suspend ok before quota fault', !!(first && first.ok), first && first.reason);
    const savedJson = store[p1.G.SUSPEND_KEY];
    p1.faults.setItem = 'throw-quota';
    const sus = p1.G.suspendRun();
    check('C2 quota suspend fails (not a false success)',
      sus && sus.ok === false, 'ok=' + (sus && sus.ok) + ' reason=' + (sus && sus.reason));
    check('C2 quota suspend reports session-only / failure, not durable',
      sus && sus.durability !== 'durable' && sus.durability !== undefined,
      'durability=' + (sus && sus.durability));
    check('C2 pre-existing suspend survives a failed suspend',
      store[p1.G.SUSPEND_KEY] === savedJson,
      'primary still present=' + (store[p1.G.SUSPEND_KEY] === savedJson));
    p1.faults.setItem = undefined;
    const p2 = boot({ store });
    p2.click('continueBtn');
    check('C2 old suspend still resumes after the failed suspend',
      p2.G.gameState === 'playing', 'state=' + p2.G.gameState);
    // suspendAndQuit surfaces the failure to the player instead of quitting silently.
    const p3 = boot({ store });
    startRun(p3.G, 'delver', 'rogue', 5152);
    p3.faults.setItem = 'throw-quota';
    const q = p3.G.suspendAndQuit();
    check('C2 suspendAndQuit reports quota failure and does not quit to menu',
      q && q.ok === false && p3.G.gameState === 'playing',
      'ok=' + (q && q.ok) + ' state=' + p3.G.gameState + ' reason=' + (q && q.reason));
  })();

  // C3: partial write — setItem stores a truncated value; read-back must catch it.
  // A storage layer that corrupts EVERY write cannot preserve the old
  // suspend through a restore (the restore itself would be truncated);
  // the requirement is that the corruption is DETECTED and reported,
  // never silently trusted — the stored keys must fail validation and
  // resume must fail cleanly with the live run untouched. (Preserving
  // the old suspend through a failing layer is proven by C2, where
  // writes throw before touching durable storage.)
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    const first = p1.G.suspendRun();
    check('C3 baseline suspend ok before partial-write fault', !!(first && first.ok));
    p1.faults.setItem = 'truncate';
    const sus = p1.G.suspendRun();
    check('C3 truncated write fails the suspend (read-back validation)',
      sus && sus.ok === false, 'ok=' + (sus && sus.ok) + ' reason=' + (sus && sus.reason));
    check('C3 truncated primary is detected as invalid, not trusted',
      p1.G.hasSuspendedRun() === false, 'hasSuspendedRun=' + p1.G.hasSuspendedRun());
    const live = boot({ store });
    startRun(live.G, 'delver', 'rogue', 999);
    const before = snapshot(live.G);
    const r = live.G.resumeRun();
    check('C3 resume of the truncated suspend fails cleanly, live run untouched',
      r && r.ok === false && snapshot(live.G) === before,
      'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
  })();

  // C4: durable path reports durable.
  (function () {
    const p1 = boot({ store: {} });
    if (typeof p1.G.storageSetDetailed === 'function') {
      const d = p1.G.storageSetDetailed('probe-key', 'x');
      check('C4 storageSetDetailed reports a durable write as durable',
        d && d.ok === true && d.durable === true, JSON.stringify(d));
    } else {
      check('C4 storageSetDetailed exists', false, 'missing — MC-051 fix not present');
    }
    startRun(p1.G, 'wanderer', 'knight', 4242);
    const sus = p1.G.suspendRun();
    check('C4 durable suspend reports durable',
      sus && sus.ok === true && (sus.durability === 'durable' || sus.durability === undefined),
      'ok=' + (sus && sus.ok) + ' durability=' + (sus && sus.durability));
  })();
})();

// ================= D. MC-052 — consumed-save protocol =================
(function sectionD() {
  // D1: normal path — resume deletes both keys; a second resume fails.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.suspendRun();
    const p2 = boot({ store });
    const r = p2.G.resumeRun();
    check('D1 resume succeeds', r && r.ok === true, r && r.reason);
    check('D1 resume deletes primary + backup',
      store[p2.G.SUSPEND_KEY] === undefined &&
      store[p2.G.SUSPEND_BACKUP_KEY] === undefined,
      'primary=' + (store[p2.G.SUSPEND_KEY] !== undefined) +
      ' backup=' + (store[p2.G.SUSPEND_BACKUP_KEY] !== undefined));
    check('D1 resume reports clean consumption',
      !r.consumed || r.consumed === 'deleted', 'consumed=' + r.consumed);
    const r2 = p2.G.resumeRun();
    check('D1 second resume fails (no duplicate)', r2 && r2.ok === false,
      'ok=' + (r2 && r2.ok) + ' reason=' + (r2 && r2.reason));
  })();

  // D2: deletion fails on BOTH keys — tombstone must block a duplicate resume.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'nightmare', 'acolyte', 4242);
    p1.G.suspendRun();
    const p2 = boot({ store });
    p2.faults.removeItem = 'throw';
    const r = p2.G.resumeRun();
    check('D2 resume still succeeds when deletion throws',
      r && r.ok === true, 'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
    check('D2 failed deletion is reported, not swallowed',
      r && r.consumed && r.consumed !== 'deleted',
      'consumed=' + (r && r.consumed));
    check('D2 keys remain (deletion really failed)',
      store[p2.G.SUSPEND_KEY] !== undefined,
      'primary present=' + (store[p2.G.SUSPEND_KEY] !== undefined));
    // A second resume in the SAME process must not duplicate the run.
    const r2 = p2.G.resumeRun();
    check('D2 second resume blocked despite keys still present',
      r2 && r2.ok === false, 'ok=' + (r2 && r2.ok) + ' reason=' + (r2 && r2.reason));
    // Crash recovery: a fresh process sees the tombstone, not a resumable run.
    p2.faults.removeItem = undefined;
    const p3 = boot({ store });
    check('D2 fresh process: Continue hidden for a consumed save',
      p3.G.hasSuspendedRun() === false && p3.G.refreshContinueButton() === false,
      'hasSuspendedRun=' + p3.G.hasSuspendedRun());
    const r3 = p3.G.resumeRun();
    check('D2 fresh process: resume of a consumed save fails',
      r3 && r3.ok === false, 'ok=' + (r3 && r3.ok) + ' reason=' + (r3 && r3.reason));
  })();

  // D3 (MC-085, 2026-12-06): deletion silently no-ops AND the tombstone
  // write fails — the resume is now BLOCKED (tombstone-before-restore):
  // nothing is mutated, the save stays intact for a retry, and a retry
  // after the fault clears succeeds exactly once. The old expectation
  // (ok:true with consumed:"failed") was the MC-085 defect and is gone.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.suspendRun();
    const p2 = boot({ store });
    p2.faults.removeItem = 'noop';
    p2.faults.setItem = 'throw-consumed-only';
    const r = p2.G.resumeRun();
    check('D3 resume is BLOCKED when consumption cannot be recorded',
      r && r.ok === false, 'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
    // NOTE: resumeRun aggregates the primary+backup failures into one
    // return that reports unresumability via `unresumable`, not the
    // per-candidate `dead` field — so the "not unresumable" assertion
    // reads `unresumable === false` here (the candidate-level
    // `dead:false` is folded into it). See MC9_MC84_93_EVIDENCE.md §MC-085.
    check('D3 blocked resume is NOT unresumable (save intact for retry)',
      r && r.unresumable === false, 'unresumable=' + (r && r.unresumable));
    check('D3 blocked resume does not enter the run',
      p2.G.gameState !== 'playing', 'gameState=' + p2.G.gameState);
    check('D3 suspend keys remain on disk and no tombstone is present',
      store[p2.G.SUSPEND_KEY] !== undefined &&
      store[p2.G.SUSPEND_BACKUP_KEY] !== undefined &&
      store[p2.G.SUSPEND_CONSUMED_KEY] === undefined,
      'primary=' + (store[p2.G.SUSPEND_KEY] !== undefined) +
      ' backup=' + (store[p2.G.SUSPEND_BACKUP_KEY] !== undefined) +
      ' tombstone=' + (store[p2.G.SUSPEND_CONSUMED_KEY] !== undefined));
    check('D3 Continue is still offered for the intact save',
      p2.G.hasSuspendedRun() === true,
      'hasSuspendedRun=' + p2.G.hasSuspendedRun());
    // Retry after the fault clears: succeeds exactly once.
    p2.faults.removeItem = undefined;
    p2.faults.setItem = undefined;
    const r2 = p2.G.resumeRun();
    check('D3 retry after the fault clears resumes exactly once',
      r2 && r2.ok === true && (r2.consumed === 'deleted' || r2.consumed === 'tombstone'),
      'ok=' + (r2 && r2.ok) + ' consumed=' + (r2 && r2.consumed));
    const r3 = p2.G.resumeRun();
    check('D3 second resume after a clean consume fails',
      r3 && r3.ok === false, 'ok=' + (r3 && r3.ok));
  })();

  // D4: interrupted deletion — primary gone, backup delete fails.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'delver', 'ranger', 4242);
    p1.G.suspendRun();
    const p2 = boot({ store });
    // Remove the primary by hand (simulating the crash between the two deletes),
    // then fail the backup delete.
    delete store[p2.G.SUSPEND_KEY];
    p2.faults.removeItem = 'throw';
    const r = p2.G.resumeRun();
    check('D4 resume from backup succeeds after primary loss',
      r && r.ok === true, 'ok=' + (r && r.ok) + ' reason=' + (r && r.reason));
    check('D4 tombstone blocks the leftover backup from a duplicate resume',
      p2.G.resumeRun().ok === false, 'second resume ok=' + p2.G.resumeRun().ok);
  })();

  // D5: re-suspend after a resume works — the tombstone is cleared by a new suspend.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.suspendRun();
    const p2 = boot({ store });
    p2.faults.removeItem = 'throw'; // consume via tombstone only
    const r = p2.G.resumeRun();
    check('D5 tombstone resume ok', r && r.ok === true);
    p2.faults.removeItem = undefined;
    // Play on, then suspend again: the new suspend supersedes the tombstone.
    const sus2 = p2.G.suspendRun();
    check('D5 re-suspend after a tombstone resume succeeds',
      sus2 && sus2.ok === true, 'ok=' + (sus2 && sus2.ok) + ' reason=' + (sus2 && sus2.reason));
    const p3 = boot({ store });
    check('D5 Continue is offered for the fresh suspend',
      p3.G.hasSuspendedRun() === true, 'hasSuspendedRun=' + p3.G.hasSuspendedRun());
    p3.click('continueBtn');
    check('D5 fresh suspend resumes after tombstone was cleared',
      p3.G.gameState === 'playing', 'state=' + p3.G.gameState);
  })();

  // D6: a failed resume deletes nothing (progress protected).
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.suspendRun();
    const savedPrimary = store[p1.G.SUSPEND_KEY];
    const savedBackup = store[p1.G.SUSPEND_BACKUP_KEY];
    store[p1.G.SUSPEND_KEY] = 'this is not json';
    store[p1.G.SUSPEND_BACKUP_KEY] = 'neither is this';
    const p2 = boot({ store });
    const r = p2.G.resumeRun();
    check('D6 both-corrupt resume fails', r && r.ok === false, 'ok=' + (r && r.ok));
    check('D6 failed resume deletes nothing',
      store[p2.G.SUSPEND_KEY] === 'this is not json' &&
      store[p2.G.SUSPEND_BACKUP_KEY] === 'neither is this',
      'keys preserved');
    // Restore the good saves and prove they still resume.
    store[p2.G.SUSPEND_KEY] = savedPrimary;
    store[p2.G.SUSPEND_BACKUP_KEY] = savedBackup;
    const r2 = p2.G.resumeRun();
    check('D6 good saves still resume after the failed attempt',
      r2 && r2.ok === true, 'ok=' + (r2 && r2.ok));
  })();
})();

// ================= E. MC-053 — backup-only recovery via the Continue button =================
(function sectionE() {
  function suspendOne(diff, cls, seed) {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, diff || 'wanderer', cls || 'knight', seed || 4242);
    const sus = p1.G.suspendRun();
    if (!sus || !sus.ok) throw new Error('setup suspend failed: ' + (sus && sus.reason));
    return { store, floor: p1.G.floorNum, hp: p1.G.player.hp, seed: p1.G.RNG._runSeed };
  }
  // E1: primary deleted, backup intact.
  (function () {
    const s = suspendOne('nightmare', 'knight', 4242);
    const p2 = boot({ store: s.store });
    delete s.store[p2.G.SUSPEND_KEY];
    check('E1 primary gone, backup intact: Continue is offered',
      p2.G.refreshContinueButton() === true &&
      !p2.elements.continueBtn._cls.has('hidden'),
      'refresh=' + p2.G.refreshContinueButton());
    check('E1 hasSuspendedRun sees the backup',
      p2.G.hasSuspendedRun() === true, 'has=' + p2.G.hasSuspendedRun());
    p2.click('continueBtn');
    check('E1 Continue click resumes the backup-only run',
      p2.G.gameState === 'playing' && p2.G.floorNum === s.floor &&
      p2.G.player.hp === s.hp && p2.G.runDifficulty === 'nightmare',
      'state=' + p2.G.gameState + ' floor=' + p2.G.floorNum +
      ' runDifficulty=' + p2.G.runDifficulty);
  })();
  // E2: primary corrupt, backup valid.
  (function () {
    const s = suspendOne('delver', 'rogue', 4243);
    const p2 = boot({ store: s.store });
    s.store[p2.G.SUSPEND_KEY] = '{"version":2,"seed":';
    check('E2 corrupt primary + valid backup: Continue is offered',
      p2.G.refreshContinueButton() === true, 'refresh=' + p2.G.refreshContinueButton());
    p2.click('continueBtn');
    check('E2 Continue click falls back to the backup',
      p2.G.gameState === 'playing' && p2.G.runDifficulty === 'delver',
      'state=' + p2.G.gameState + ' runDifficulty=' + p2.G.runDifficulty);
  })();
  // E3: both corrupt — Continue hidden, and the click path refuses cleanly.
  (function () {
    const s = suspendOne('wanderer', 'knight', 4244);
    const p2 = boot({ store: s.store });
    s.store[p2.G.SUSPEND_KEY] = 'garbage';
    s.store[p2.G.SUSPEND_BACKUP_KEY] = 'garbage';
    check('E3 both corrupt: Continue is hidden',
      p2.G.refreshContinueButton() === false &&
      p2.elements.continueBtn._cls.has('hidden'),
      'refresh=' + p2.G.refreshContinueButton());
    const ok = p2.G.handleContinueClick();
    check('E3 both corrupt: Continue click refuses (no crash, no fake resume)',
      ok === false && p2.G.gameState !== 'playing', 'ok=' + ok);
  })();
  // E4: no saves at all.
  (function () {
    const p = boot({ store: {} });
    check('E4 no saves: Continue is hidden',
      p.G.refreshContinueButton() === false &&
      p.elements.continueBtn._cls.has('hidden'));
  })();
  // E5: the Continue button re-checks on every return to the start screen.
  (function () {
    const s = suspendOne('wanderer', 'acolyte', 4245);
    const p2 = boot({ store: s.store });
    check('E5 Continue visible with a suspend present',
      p2.G.refreshContinueButton() === true);
    p2.click('continueBtn');
    check('E5 Continue hidden after a successful resume',
      p2.G.refreshContinueButton() === false &&
      p2.elements.continueBtn._cls.has('hidden'),
      'refresh=' + p2.G.refreshContinueButton());
  })();
})();

// ---- B1b: merchant / secret-room / dims mutations (needs feature saves) ----
(function sectionB1b() {
  function freshLiveB() {
    const b = boot({ store: {} });
    startRun(b.G, 'delver', 'rogue', 999);
    return b;
  }
  function floor3Save() {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.descend();
    b.G.descend();
    return { b, json: b.G.serializeRun(), parsed: JSON.parse(b.G.serializeRun()) };
  }
  const f3 = floor3Save();
  check('B1b setup: floor-3 run has a merchant',
    f3.b.G.floorNum === 3 && f3.b.G.merchant !== null && !!f3.b.G.merchant.stock,
    'floor=' + f3.b.G.floorNum + ' merchant=' + JSON.stringify(f3.b.G.merchant && { x: f3.b.G.merchant.x, y: f3.b.G.merchant.y }));
  function secretSave() {
    for (let seed = 100; seed < 140; seed++) {
      const b = boot({ store: {} });
      startRun(b.G, 'wanderer', 'knight', seed);
      if (b.G.secretRoom) return { b, json: b.G.serializeRun(), parsed: JSON.parse(b.G.serializeRun()), seed };
    }
    return null;
  }
  const ss = secretSave();
  check('B1b setup: found a seed with a secret room', !!ss, ss ? ('seed=' + ss.seed) : 'none in 100..139');
  const mutations = [];
  if (f3.b.G.merchant) {
    mutations.push(
      ['merchant x out of bounds', (s) => { s.merchant.x = 99; }],
      ['merchant on a wall tile', (s) => { s.grid[s.merchant.y][s.merchant.x] = 0; }],
      ['merchant on non-merchant floor', (s) => { s.floorNum = 1; }],
      ['merchant stock length 2', (s) => { s.merchant.stock = s.merchant.stock.slice(0, 2); }],
      ['merchant stock slot wrong', (s) => { s.merchant.stock[1].slot = 0; }],
      ['merchant stock type unknown', (s) => { s.merchant.stock[0].type = 'spaceship'; }],
      ['merchant stock price negative', (s) => { s.merchant.stock[0].price = -5; }],
      ['merchant stock weapon idx 99', (s) => { s.merchant.stock[1].idx = 99; }],
      ['merchant stock sold flag string', (s) => { s.merchant.stock[0].sold = 'yes'; }],
      ['merchant missing stock', (s) => { delete s.merchant.stock; }],
    );
  }
  if (ss) {
    mutations.push(
      ['secretRoom rect out of bounds', (s) => { s.secretRoom.x = 99; }],
      ['secretRoom centre outside rect', (s) => { s.secretRoom.cx = 0; s.secretRoom.cy = 0; }],
      ['secretRoom found string', (s) => { s.secretRoom.found = 'yes'; }],
      ['secretRoom found missing', (s) => { delete s.secretRoom.found; }],
      ['secretRoom w 0', (s) => { s.secretRoom.w = 0; }],
    );
  }
  mutations.push(
    ['cols mismatch grid', (s) => { s.cols = 99; }],
    ['rows mismatch grid', (s) => { s.rows = 99; }],
    ['cols wrong type', (s) => { s.cols = '26'; }],
  );
  let fails = 0;
  mutations.forEach(([name, mutate]) => {
    const live = freshLiveB();
    const before = snapshot(live.G);
    const base = (name.indexOf('merchant') === 0) ? f3.parsed : (ss && name.indexOf('secretRoom') === 0 ? ss.parsed : f3.parsed);
    const save = JSON.parse(JSON.stringify(base));
    try { mutate(save); } catch (e) { return; }
    let result = null, threw = false;
    try { result = live.G.restoreRun(JSON.stringify(save)); }
    catch (e) { threw = true; result = { ok: false }; }
    const ok = !threw && result && result.ok === false && snapshot(live.G) === before;
    if (!ok) fails++;
    check('B1b reject + live untouched: ' + name, ok,
      'threw=' + threw + ' ok=' + (result && result.ok) + ' intact=' + (snapshot(live.G) === before));
  });
  check('B1b battery: all ' + mutations.length + ' feature mutations rejected', fails === 0, fails + ' failures');
  // Controls: valid feature saves restore exactly.
  (function () {
    const live = freshLiveB();
    const r = live.G.restoreRun(f3.json);
    check('B1b control: floor-3 merchant save restores with merchant intact',
      r && r.ok === true && live.G.merchant !== null &&
      JSON.stringify(live.G.merchant) === JSON.stringify(f3.parsed.merchant),
      'ok=' + (r && r.ok) + ' merchant=' + JSON.stringify(live.G.merchant && live.G.merchant.stock));
    if (ss) {
      const live2 = freshLiveB();
      const r2 = live2.G.restoreRun(ss.json);
      check('B1b control: secret-room save restores with room intact',
        r2 && r2.ok === true && live2.G.secretRoom !== null &&
        JSON.stringify(live2.G.secretRoom) === JSON.stringify(ss.parsed.secretRoom),
        'ok=' + (r2 && r2.ok));
    }
  })();
})();

// ================= G. MC-070 — merchant identity, position, stock =================
(function sectionG() {
  function merchantFloorRun(seed) {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', seed || 4242);
    b.G.descend();
    b.G.descend();
    if (b.G.floorNum !== 3 || !b.G.merchant) return null;
    return b;
  }
  // MC-104 (W-MC102): transactions require the hero standing next to
  // the merchant. The G-sections buy via buyItem()/rerollMerchantStock()
  // directly, so the hero is staged adjacent first — the sections'
  // intent (stock survives suspend/resume and still trades) is
  // unchanged; only the staging is now a legal trading position.
  function placeHeroAdjacent(G) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const x = G.merchant.x + dx, y = G.merchant.y + dy;
      if (G.isFloor(x, y) && !G.enemies.some((e) => e.x === x && e.y === y)) {
        G.player.x = x; G.player.y = y;
        return true;
      }
    }
    return false;
  }
  // G1: buy + reroll, suspend, close, reopen, resume — merchant identical.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.descend(); p1.G.descend();
    check('G1 setup: floor 3 has a merchant',
      p1.G.floorNum === 3 && p1.G.merchant !== null, 'merchant=' + !!p1.G.merchant);
    p1.G.gold = 500;
    placeHeroAdjacent(p1.G);
    const bought = p1.G.buyItem(p1.G.player, 0);
    check('G1 setup: bought the potion (slot 0 sold)', bought === true && p1.G.merchant.stock[0].sold === true,
      'bought=' + bought + ' sold=' + (p1.G.merchant.stock[0] && p1.G.merchant.stock[0].sold));
    const goldAfterBuy = p1.G.gold;
    const rerolled = p1.G.rerollMerchantStock();
    check('G1 setup: reroll succeeded', rerolled === true, 'rerolled=' + rerolled);
    const goldAfterReroll = p1.G.gold;
    const beforeJson = JSON.stringify(p1.G.merchant);
    const beforeGold = p1.G.gold;
    const sus = p1.G.suspendRun();
    check('G1 suspend on a merchant floor ok', !!(sus && sus.ok), sus && sus.reason);
    // Reopen (fresh process): the merchant must be the SAVED one, not a fresh roll.
    const p2 = boot({ store });
    p2.click('continueBtn');
    check('G1 merchant survives suspend/resume identically',
      p2.G.gameState === 'playing' && p2.G.merchant !== null &&
      JSON.stringify(p2.G.merchant) === beforeJson,
      'state=' + p2.G.gameState + ' merchant=' + JSON.stringify(p2.G.merchant));
    check('G1 gold preserved across resume', p2.G.gold === beforeGold,
      'gold=' + p2.G.gold + ' wanted=' + beforeGold);
    check('G1 merchant overlay closed on resume', p2.G.merchantOpen === false,
      'merchantOpen=' + p2.G.merchantOpen);
    void goldAfterBuy; void goldAfterReroll;
  })();
  // G2/G3: the resumed merchant still trades — buy + reroll work post-resume.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.descend(); p1.G.descend();
    p1.G.gold = 500;
    const stockBefore = JSON.stringify(p1.G.merchant.stock);
    p1.G.suspendRun();
    const p2 = boot({ store });
    p2.click('continueBtn');
    check('G2 resumed stock equals pre-suspend stock',
      JSON.stringify(p2.G.merchant.stock) === stockBefore);
    // Buy the weapon (slot 1): weapon changes, gold drops by the price, slot marked sold.
    placeHeroAdjacent(p2.G);
    const wIdx = p2.G.merchant.stock[1].idx;
    const price = p2.G.merchant.stock[1].price;
    const goldBefore = p2.G.gold;
    const ok = p2.G.buyItem(p2.G.player, 1);
    check('G2 post-resume purchase works (weapon)',
      ok === true && p2.G.player.weaponIdx === wIdx &&
      p2.G.gold === goldBefore - price && p2.G.merchant.stock[1].sold === true,
      'ok=' + ok + ' weaponIdx=' + p2.G.player.weaponIdx + ' wanted=' + wIdx + ' gold=' + p2.G.gold);
    // Re-buying the same slot fails (already sold).
    check('G2 sold slot cannot be bought twice',
      p2.G.buyItem(p2.G.player, 1) === false);
    const goldBeforeReroll = p2.G.gold;
    const rok = p2.G.rerollMerchantStock();
    const cost = 10 + p2.G.floorNum * 2;
    check('G3 post-resume reroll works and charges',
      rok === true && p2.G.gold === goldBeforeReroll - cost &&
      Array.isArray(p2.G.merchant.stock) && p2.G.merchant.stock.length === 3 &&
      p2.G.merchant.stock[0].type === 'potion' && p2.G.merchant.stock[1].type === 'weapon' &&
      p2.G.merchant.stock[2].type === 'relic',
      'rok=' + rok + ' gold=' + p2.G.gold + ' stock=' + JSON.stringify(p2.G.merchant.stock.map((s) => s.type)));
    // The rerolled stock also survives a second suspend/resume.
    const afterReroll = JSON.stringify(p2.G.merchant);
    p2.G.suspendRun();
    const p3 = boot({ store });
    p3.click('continueBtn');
    check('G3 rerolled stock survives a second suspend/resume',
      p3.G.merchant !== null && JSON.stringify(p3.G.merchant) === afterReroll);
  })();
  // G4: a non-merchant floor resumes with no merchant (no stale backdrop merchant).
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    check('G4 setup: floor 1 has no merchant', p1.G.merchant === null);
    p1.G.suspendRun();
    const p2 = boot({ store });
    p2.click('continueBtn');
    check('G4 non-merchant floor resumes with no merchant',
      p2.G.gameState === 'playing' && p2.G.merchant === null,
      'state=' + p2.G.gameState + ' merchant=' + JSON.stringify(p2.G.merchant));
  })();
  // G5: the resumed merchant can be traded with through the real overlay path.
  (function () {
    const store = {};
    const p1 = boot({ store });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.descend(); p1.G.descend();
    p1.G.gold = 500;
    p1.G.suspendRun();
    const p2 = boot({ store });
    p2.click('continueBtn');
    // Teleport adjacent to the merchant (staging), then open via the real function.
    const m = p2.G.merchant;
    let adj = null;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      if (!adj && p2.G.isFloor(m.x + dx, m.y + dy) && !p2.G.enemyAt(m.x + dx, m.y + dy))
        adj = { x: m.x + dx, y: m.y + dy };
    });
    check('G5 setup: free tile adjacent to merchant', !!adj, JSON.stringify(adj));
    if (adj) {
      p2.G.player.x = adj.x; p2.G.player.y = adj.y;
      const opened = p2.G.openMerchant();
      check('G5 resumed merchant opens via the real overlay path',
        opened === true && p2.G.merchantOpen === true,
        'opened=' + opened + ' merchantOpen=' + p2.G.merchantOpen);
      check('G5 merchant overlay renders the resumed stock',
        (p2.elements.merchantStock.textContent || '').indexOf('Potion') !== -1,
        JSON.stringify(p2.elements.merchantStock.textContent));
      p2.G.closeMerchant();
      check('G5 merchant closes again', p2.G.merchantOpen === false);
    }
  })();
  void merchantFloorRun;
})();

// ================= H. MC-071 — secret-room discovery state =================
(function sectionH() {
  // Find a seed whose floor 1 has a secret room.
  function findSecretSeed() {
    for (let seed = 100; seed < 160; seed++) {
      const b = boot({ store: {} });
      startRun(b.G, 'wanderer', 'knight', seed);
      if (b.G.secretRoom) return { b, seed };
    }
    return null;
  }
  // Two adjacent free floor tiles inside the room, for a real tryMove discovery.
  function freePairInRoom(G) {
    const sr = G.secretRoom;
    if (!sr) return null;
    for (let y = sr.y; y < sr.y + sr.h; y++) {
      for (let x = sr.x; x < sr.x + sr.w - 1; x++) {
        if (!G.isFloor(x, y) || !G.isFloor(x + 1, y)) continue;
        if (G.enemyAt(x, y) || G.enemyAt(x + 1, y)) continue;
        if (G.itemAt(x, y) || G.itemAt(x + 1, y)) continue;
        if (G.stairs && ((G.stairs.x === x && G.stairs.y === y) || (G.stairs.x === x + 1 && G.stairs.y === y))) continue;
        if (G.merchant && ((G.merchant.x === x && G.merchant.y === y) || (G.merchant.x === x + 1 && G.merchant.y === y))) continue;
        return { from: { x, y }, to: { x: x + 1, y } };
      }
    }
    return null;
  }
  function discoverViaRealMove(G) {
    const pair = freePairInRoom(G);
    if (!pair) return null;
    G.player.x = pair.from.x; G.player.y = pair.from.y;
    const before = G.runStats.secretsFound;
    G.tryMove(pair.to.x - pair.from.x, pair.to.y - pair.from.y);
    return { pair, found: G.secretRoom && G.secretRoom.found === true, bumped: G.runStats.secretsFound === before + 1 };
  }
  const found = findSecretSeed();
  check('H setup: found a seed with a secret room', !!found, found ? ('seed=' + found.seed) : 'none in 100..159');
  if (found) {
    // H1: discover (real tryMove path), suspend, resume — discovery exactly once.
    (function () {
      const store = {};
      const p1 = boot({ store });
      startRun(p1.G, 'wanderer', 'knight', found.seed);
      const d = discoverViaRealMove(p1.G);
      check('H1 setup: real-move discovery works',
        d && d.found === true && d.bumped === true,
        'found=' + (d && d.found) + ' bumped=' + (d && d.bumped));
      const roomBefore = JSON.stringify(p1.G.secretRoom);
      const secretsBefore = p1.G.runStats.secretsFound;
      const lootBefore = p1.G.items.length;
      p1.G.suspendRun();
      const p2 = boot({ store });
      p2.click('continueBtn');
      check('H1 discovered room survives resume (found=true)',
        p2.G.gameState === 'playing' && p2.G.secretRoom !== null &&
        JSON.stringify(p2.G.secretRoom) === roomBefore,
        'state=' + p2.G.gameState + ' room=' + JSON.stringify(p2.G.secretRoom));
      check('H1 secretsFound stat preserved', p2.G.runStats.secretsFound === secretsBefore,
        'secretsFound=' + p2.G.runStats.secretsFound + ' wanted=' + secretsBefore);
      check('H1 room loot items preserved', p2.G.items.length === lootBefore,
        'items=' + p2.G.items.length + ' wanted=' + lootBefore);
      // Re-entering the room must NOT re-fire the discovery.
      const d2 = discoverViaRealMove(p2.G);
      check('H1 re-entry after resume does not re-fire discovery',
        d2 && d2.found === true && d2.bumped === false &&
        p2.G.runStats.secretsFound === secretsBefore,
        'bumped=' + (d2 && d2.bumped) + ' secretsFound=' + p2.G.runStats.secretsFound);
    })();
    // H2: undiscovered room survives resume and can still be discovered exactly once.
    (function () {
      const store = {};
      const p1 = boot({ store });
      startRun(p1.G, 'wanderer', 'knight', found.seed);
      check('H2 setup: room undiscovered', p1.G.secretRoom && p1.G.secretRoom.found === false);
      const roomBefore = JSON.stringify(p1.G.secretRoom);
      p1.G.suspendRun();
      const p2 = boot({ store });
      p2.click('continueBtn');
      check('H2 undiscovered room survives resume (found=false)',
        p2.G.gameState === 'playing' && p2.G.secretRoom !== null &&
        JSON.stringify(p2.G.secretRoom) === roomBefore,
        'room=' + JSON.stringify(p2.G.secretRoom));
      const d = discoverViaRealMove(p2.G);
      check('H2 discovery still possible after resume, exactly once',
        d && d.found === true && d.bumped === true && p2.G.runStats.secretsFound === 1,
        'found=' + (d && d.found) + ' bumped=' + (d && d.bumped) +
        ' secretsFound=' + p2.G.runStats.secretsFound);
      const d2 = discoverViaRealMove(p2.G);
      check('H2 second entry does not double-count',
        d2 && d2.bumped === false && p2.G.runStats.secretsFound === 1,
        'secretsFound=' + p2.G.runStats.secretsFound);
    })();
    // H3: discovery on a later floor (descend to a floor with a room) also persists.
    (function () {
      // Find a seed whose FLOOR 2 has a secret room (50% per floor).
      let h3 = null;
      for (let seed = 200; seed < 230 && !h3; seed++) {
        const b = boot({ store: {} });
        startRun(b.G, 'wanderer', 'knight', seed);
        b.G.descend();
        if (b.G.secretRoom) h3 = { seed, b };
      }
      check('H3 setup: found a seed with a floor-2 secret room', !!h3, h3 ? ('seed=' + h3.seed) : 'none in 200..229');
      if (!h3) return;
      const store = {};
      const p1 = boot({ store });
      startRun(p1.G, 'wanderer', 'knight', h3.seed);
      p1.G.descend();
      const d = discoverViaRealMove(p1.G);
      check('H3 setup: floor-2 discovery works', d && d.found === true && d.bumped === true);
      const roomBefore = JSON.stringify(p1.G.secretRoom);
      p1.G.suspendRun();
      const p2 = boot({ store });
      p2.click('continueBtn');
      check('H3 floor-2 discovered room survives resume',
        p2.G.gameState === 'playing' && p2.G.floorNum === 2 &&
        JSON.stringify(p2.G.secretRoom) === roomBefore,
        'floor=' + p2.G.floorNum + ' room=' + JSON.stringify(p2.G.secretRoom));
    })();
  }
})();

// ================= I. MC-072 — explicit dungeon dimensions =================
(function sectionI() {
  // I1: saves carry explicit cols/rows matching the grid.
  (function () {
    const b = boot({ store: {}, width: 1280, height: 800 });
    startRun(b.G, 'wanderer', 'knight', 4242);
    const s = JSON.parse(b.G.serializeRun());
    check('I1 landscape save carries explicit cols=26 rows=17',
      s.cols === 26 && s.rows === 17 && s.grid.length === 17 && s.grid[0].length === 26,
      'cols=' + s.cols + ' rows=' + s.rows);
    const p = boot({ store: {}, width: 500, height: 900 });
    startRun(p.G, 'wanderer', 'knight', 4242);
    const sp = JSON.parse(p.G.serializeRun());
    check('I1 portrait save carries explicit cols=15 rows=24',
      sp.cols === 15 && sp.rows === 24 && sp.grid.length === 24 && sp.grid[0].length === 15,
      'cols=' + sp.cols + ' rows=' + sp.rows);
  })();
  // I2: legacy saves without cols/rows still restore, deriving dims from the grid.
  (function () {
    const store = {};
    const p1 = boot({ store, width: 500, height: 900 });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.suspendRun();
    // Strip the explicit dims (simulating a pre-fix save) from BOTH keys.
    [p1.G.SUSPEND_KEY, p1.G.SUSPEND_BACKUP_KEY].forEach((k) => {
      const s = JSON.parse(store[k]);
      delete s.cols; delete s.rows;
      store[k] = JSON.stringify(s);
    });
    const p2 = boot({ store, width: 1280, height: 800 });
    p2.click('continueBtn');
    check('I2 legacy save without cols/rows restores with grid-derived 15x24',
      p2.G.gameState === 'playing' && p2.G.COLS === 15 && p2.G.ROWS === 24 &&
      p2.G.grid.length === 24 && p2.G.grid[0].length === 15,
      'state=' + p2.G.gameState + ' COLS=' + p2.G.COLS + ' ROWS=' + p2.G.ROWS);
  })();
  // I3: dims are sticky across repeated suspend/resume cycles and rotations.
  (function () {
    const store = {};
    const p1 = boot({ store, width: 500, height: 900 });
    startRun(p1.G, 'wanderer', 'knight', 4242);
    p1.G.suspendRun();
    const p2 = boot({ store, width: 1280, height: 800 });
    p2.click('continueBtn');
    check('I3 cycle 1: portrait dims kept in landscape', p2.G.COLS === 15 && p2.G.ROWS === 24);
    p2.G.suspendRun();
    const p3 = boot({ store, width: 500, height: 900 });
    p3.click('continueBtn');
    check('I3 cycle 2: dims still 15x24 after re-suspend in landscape + portrait reopen',
      p3.G.gameState === 'playing' && p3.G.COLS === 15 && p3.G.ROWS === 24 &&
      p3.G.grid.length === 24,
      'state=' + p3.G.gameState + ' COLS=' + p3.G.COLS + ' ROWS=' + p3.G.ROWS);
    p3.G.suspendRun();
    const p4 = boot({ store, width: 1280, height: 800 });
    p4.click('continueBtn');
    check('I3 cycle 3: dims still 15x24 after a third rotation',
      p4.G.gameState === 'playing' && p4.G.COLS === 15 && p4.G.ROWS === 24);
  })();
})();

// ================= F. Phase 7 regression baseline =================
(function sectionF() {
  let out = '';
  let code = -1;
  try {
    out = execFileSync(process.execPath,
      [path.join(ROOT, 'tests', 'harness', 'mc-phase7-integration.cjs')],
      { encoding: 'utf8', timeout: 120000 });
    code = 0;
  } catch (e) {
    code = (e.status !== undefined && e.status !== null) ? e.status : -1;
    out = (e.stdout || '') + (e.stderr || '') + '\n' + e.message;
  }
  const m = out.match(/(\d+)\s+PASS/i) || out.match(/(\d+)\/(\d+)/);
  check('F Phase 7 integration harness still green (96/96)',
    code === 0 && /96\/96|96 PASS/i.test(out),
    'exit=' + code + ' tail=' + out.trim().split('\n').slice(-3).join(' | ').slice(0, 300));
})();

console.log('\nmc9-persist: ' + passes + ' passed, ' + failures.length + ' failed');
if (failures.length) {
  console.log('FAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
  process.exit(1);
}
process.exit(0);
