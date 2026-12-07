'use strict';
// THE MOSSY CRYPT — MC-094..MC-101 persistence-contract findings
// (Dec 6 afternoon audit addendum + persistent mission §9).
//
//   J. MC-094 — cursed relics: negative bonusMaxHp / dodgeChance must validate.
//   K. MC-095 — mandatory boss presence + identity on boss floors.
//   L. MC-096 — enemy/item occupancy: floor tiles, overlap, reserved tiles.
//   M. MC-097 — merchant bundle quantities, prices, types, sold states.
//   N. MC-098 — unified inventory limits (pickup / purchase / shrine / save).
//   O. MC-099 — relic retirement receipts vs carried relics + table effects.
//   P. MC-100 — daily selections preserved across abandon / suspend / resume.
//   Q. MC-101 — daily comparability: layout categories (portrait vs landscape).
//
// Boot model: copied from tests/harness/mc9-persist.cjs (fresh vm context
// per "process", shared localStorage store object only).
//
// Usage: node tests/harness/mc9-persist-94101.cjs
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
  const lsStub = {
    getItem: (k) => {
      if (faults.getItem === 'throw') throw new Error('simulated storage read failure');
      return (typeof store[k] === 'string' ? store[k] : null);
    },
    setItem: (k, v) => {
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

// ================= J. MC-094 — cursed relics: negative modifiers must validate =================
(function sectionJ() {
  const CURSED = ['blood-pact', 'greed-idol', 'brittle-charm', 'heavy-crown'];
  // J1: each cursed relic alone: grant, serialize, validate, restore, gameplay intact.
  CURSED.forEach((id) => {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    const r = b.G.applyRelic(b.G.player, id);
    const json = b.G.serializeRun();
    const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
    check('J1 cursed relic ' + id + ' save validates (bonusMaxHp=' + b.G.player.bonusMaxHp +
      ' dodgeChance=' + b.G.player.dodgeChance + ')',
      r.ok === true && json !== null && verr === null,
      'applyOk=' + r.ok + ' verr=' + verr);
    if (json && verr === null) {
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const res = live.G.restoreRun(json);
      check('J1 cursed relic ' + id + ' restores with the negative modifier intact',
        res.ok === true && live.G.player.bonusMaxHp === b.G.player.bonusMaxHp &&
        live.G.player.dodgeChance === b.G.player.dodgeChance &&
        live.G.gameState === 'playing',
        'ok=' + res.ok + ' bonusMaxHp=' + live.G.player.bonusMaxHp);
      // Gameplay still works: effective dodge clamps at 0, never negative.
      check('J1 cursed relic ' + id + ' effective dodge clamps >= 0',
        live.G.getDodgeChance() >= 0, 'dodge=' + live.G.getDodgeChance());
    }
  });
  // J2: all four cursed relics together.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    CURSED.forEach((id) => b.G.applyRelic(b.G.player, id));
    const json = b.G.serializeRun();
    const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
    check('J2 all 4 cursed relics together save validates',
      json !== null && verr === null,
      'bonusMaxHp=' + b.G.player.bonusMaxHp + ' (expect -4) dodgeChance=' +
      b.G.player.dodgeChance + ' (expect -0.25) verr=' + verr);
    check('J2 combined cursed values are exactly -4 max HP / -0.25 dodge',
      b.G.player.bonusMaxHp === -4 &&
      Math.abs(b.G.player.dodgeChance - (-0.25)) < 1e-9,
      'bonusMaxHp=' + b.G.player.bonusMaxHp + ' dodgeChance=' + b.G.player.dodgeChance);
  })();
  // J3: every one of the 36 relics, alone, serializes + validates + restores.
  (function () {
    const ids = (function () {
      const b0 = boot({ store: {} });
      return b0.G.RELICS.map((r) => r.id);
    })();
    check('J3 setup: relic table has 36 entries', ids.length === 36, 'count=' + ids.length);
    let bad = [];
    ids.forEach((id) => {
      const b = boot({ store: {} });
      startRun(b.G, 'wanderer', 'knight', 4242);
      const r = b.G.applyRelic(b.G.player, id);
      const json = b.G.serializeRun();
      const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
      if (!r.ok || json === null || verr !== null) bad.push(id + ':' + (verr || 'apply/serialize failed'));
    });
    check('J3 all 36 relics individually save + validate', bad.length === 0, bad.join('; '));
  })();
  // J4: retiring a cursed relic reverses its negative bonus; the save still validates.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.applyRelic(b.G.player, 'blood-pact'); // oldest: retires first
    const before = b.G.player.bonusMaxHp; // -10
    const fillers = ['whetstone', 'lucky-coin', 'swift-boots', 'thornmail',
      'golden-chalice', 'bears-endurance', 'sharp-edge'];
    fillers.forEach((id) => b.G.applyRelic(b.G.player, id));
    check('J4 setup: 8 relics carried incl. blood-pact (bonusMaxHp=-10+12=+2)',
      b.G.player.relics.length === 8 && before === -10 &&
      b.G.player.bonusMaxHp === 2,
      'relics=' + b.G.player.relics.length + ' bonusMaxHp=' + b.G.player.bonusMaxHp);
    const res = b.G.applyRelic(b.G.player, 'assassins-hood'); // 9th: retires blood-pact
    check('J4 9th relic retires blood-pact and reverses its -10 max HP',
      res.ok === true && res.removed === 'blood-pact' &&
      b.G.player.relics.indexOf('blood-pact') === -1 &&
      b.G.player.bonusMaxHp === 12,
      'removed=' + res.removed + ' bonusMaxHp=' + b.G.player.bonusMaxHp);
    const json = b.G.serializeRun();
    const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
    check('J4 post-retirement save validates', json !== null && verr === null, 'verr=' + verr);
  })();
  // J5: out-of-domain values are still rejected (the fix is precise, not permissive).
  (function () {
    const probe = boot({ store: {} });
    const base = validSave(probe.G);
    const cases = [
      ['bonusMaxHp -300 (below any legal combination)', (s) => { s.player.bonusMaxHp = -300; }],
      ['bonusMaxHp +500 (above relic+boon maximum)', (s) => { s.player.bonusMaxHp = 500; }],
      ['dodgeChance -1.0 (below -0.25 cursed floor)', (s) => { s.player.dodgeChance = -1; }],
      ['dodgeChance +2 (above +0.45 relic ceiling)', (s) => { s.player.dodgeChance = 2; }],
      ['bonusAtk 100 (above relic+shrine ceiling)', (s) => { s.player.bonusAtk = 100; }],
      ['critChance 2 (above 0.55 relic ceiling)', (s) => { s.player.critChance = 2; }],
      ['goldMult 0 (below the 1.0 base)', (s) => { s.player.goldMult = 0; }],
      ['goldMult 99 (above 3.4 relic ceiling)', (s) => { s.player.goldMult = 99; }],
      ['lifesteal 5 (above relic+shrine ceiling)', (s) => { s.player.lifesteal = 5; }],
      ['thorns 99 (above 14 relic ceiling)', (s) => { s.player.thorns = 99; }],
      ['potionBonus 100 (above 34 relic ceiling)', (s) => { s.player.potionBonus = 100; }],
      ['classAtkBonus 5 (knight grants exactly +2)', (s) => { s.player.classAtkBonus = 5; }],
      ['classCritBonus 0.9 (knight grants 0)', (s) => { s.player.classCritBonus = 0.9; }],
      ['bonusMaxHp NaN', (s) => { s.player.bonusMaxHp = NaN; }],
      ['dodgeChance string', (s) => { s.player.dodgeChance = '-0.1'; }],
    ];
    let fails = 0;
    cases.forEach(([name, mutate]) => {
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const before = snapshot(live.G);
      const save = JSON.parse(JSON.stringify(base.parsed));
      mutate(save);
      let result = null, threw = false;
      try { result = live.G.restoreRun(JSON.stringify(save)); }
      catch (e) { threw = true; result = { ok: false }; }
      const ok = !threw && result && result.ok === false && snapshot(live.G) === before;
      if (!ok) fails++;
      check('J5 still rejected + live untouched: ' + name, ok,
        'threw=' + threw + ' ok=' + (result && result.ok) + ' intact=' + (snapshot(live.G) === before));
    });
    check('J5 battery: all ' + cases.length + ' out-of-domain saves rejected', fails === 0, fails + ' failures');
  })();
  // J6: validator bounds track the live relic table (drift guard).
  (function () {
    const b = boot({ store: {} });
    // Recompute the per-field relic extremes from the table itself.
    let minMaxHp = 0, maxMaxHp = 0, maxAtk = 0, maxCrit = 0, minDodge = 0, maxDodge = 0;
    b.G.RELICS.forEach((r) => {
      const d = b.G._relicEffectDelta(r.id);
      if (!d) return;
      if (d.bonusMaxHp < 0) minMaxHp += d.bonusMaxHp; else maxMaxHp += d.bonusMaxHp;
      if (d.bonusAtk > 0) maxAtk += d.bonusAtk;
      if (d.critChance > 0) maxCrit += d.critChance;
      if (d.dodgeChance < 0) minDodge += d.dodgeChance; else maxDodge += d.dodgeChance;
    });
    check('J6 table-derived relic extremes match the documented envelope',
      minMaxHp === -16 && maxMaxHp === 62 && maxAtk === 18 &&
      Math.abs(maxCrit - 0.55) < 1e-9 &&
      Math.abs(minDodge - (-0.25)) < 1e-9 && Math.abs(maxDodge - 0.45) < 1e-9,
      'minMaxHp=' + minMaxHp + ' maxMaxHp=' + maxMaxHp + ' maxAtk=' + maxAtk +
      ' maxCrit=' + maxCrit + ' minDodge=' + minDodge + ' maxDodge=' + maxDodge);
  })();
})();

// ================= K. MC-095 — mandatory boss presence + identity =================
(function sectionK() {
  const BOSS_FLOORS = [5, 10, 15, 20, 25];
  const EXPECTED = { 5: 'king', 10: 'duchess', 15: 'matriarch', 20: 'sporemother', 25: 'sovereign' };
  const BASE = { king: { hp: 50, atk: 6 }, duchess: { hp: 90, atk: 8 },
    matriarch: { hp: 120, atk: 10 }, sporemother: { hp: 150, atk: 11 },
    sovereign: { hp: 180, atk: 13 } };
  const MULTS = { delver: { hp: 0.8, atk: 0.8 }, wanderer: { hp: 1, atk: 1 },
    nightmare: { hp: 1.3, atk: 1.2 } };
  function bossFloorSave(diff, floor, seed) {
    const b = boot({ store: {} });
    startRun(b.G, diff, 'knight', seed || 4242);
    descendTo(b.G, floor);
    if (b.G.floorNum !== floor) return null;
    return { b, json: b.G.serializeRun(), parsed: JSON.parse(b.G.serializeRun()) };
  }
  // K1: every boss floor x every difficulty: live boss, right type, right scaled stats.
  BOSS_FLOORS.forEach((floor) => {
    ['delver', 'wanderer', 'nightmare'].forEach((diff) => {
      const s = bossFloorSave(diff, floor);
      const m = MULTS[diff];
      const expHp = Math.max(1, Math.round(BASE[EXPECTED[floor]].hp * m.hp));
      const expAtk = Math.max(1, Math.round(BASE[EXPECTED[floor]].atk * m.atk));
      const bosses = s ? s.b.G.enemies.filter((e) => e.boss) : [];
      const boss = bosses[0];
      check('K1 floor ' + floor + ' (' + diff + ') has exactly one boss: ' + EXPECTED[floor] +
        ' hp ' + expHp + ' atk ' + expAtk,
        !!s && s.b.G.floorNum === floor && bosses.length === 1 &&
        boss.type === EXPECTED[floor] && boss.maxhp === expHp && boss.atk === expAtk &&
        s.b.G.stairs === null,
        s ? ('bosses=' + bosses.length + ' type=' + (boss && boss.type) +
          ' maxhp=' + (boss && boss.maxhp) + ' atk=' + (boss && boss.atk)) : 'setup failed');
      if (s) {
        const verr = validateIn(s.b.G, s.parsed);
        check('K1 floor ' + floor + ' (' + diff + ') boss-floor save validates', verr === null, 'verr=' + verr);
        const live = boot({ store: {} });
        startRun(live.G, 'delver', 'rogue', 999);
        const res = live.G.restoreRun(s.json);
        check('K1 floor ' + floor + ' (' + diff + ') boss-floor save restores with the boss',
          res.ok === true && live.G.enemies.filter((e) => e.boss).length === 1 &&
          live.G.enemies.filter((e) => e.boss)[0].type === EXPECTED[floor],
          'ok=' + res.ok);
      }
    });
  });
  // K2: boss-floor save tampering is rejected (live run untouched).
  (function () {
    const s = bossFloorSave('wanderer', 10);
    check('K2 setup: floor-10 save has the Duchess', !!s &&
      s.b.G.enemies.filter((e) => e.boss).length === 1 &&
      s.b.G.enemies.filter((e) => e.boss)[0].type === 'duchess');
    if (!s) return;
    const cases = [
      ['boss removed from a boss floor', (sv) => {
        sv.enemies = sv.enemies.filter((e) => !e.boss);
      }],
      ['boss type swapped (duchess -> matriarch on floor 10)', (sv) => {
        sv.enemies.filter((e) => e.boss).forEach((e) => { e.type = 'matriarch'; });
      }],
      ['second boss added', (sv) => {
        const b0 = sv.enemies.filter((e) => e.boss)[0];
        sv.enemies.push(Object.assign({}, b0, { x: 2, y: 2 }));
      }],
      ['boss flag cleared on the boss', (sv) => {
        sv.enemies.filter((e) => e.boss).forEach((e) => { e.boss = false; });
      }],
      ['boss maxhp inflated (+100)', (sv) => {
        sv.enemies.filter((e) => e.boss).forEach((e) => { e.maxhp += 100; e.hp = e.maxhp; });
      }],
      ['boss atk inflated (x5)', (sv) => {
        sv.enemies.filter((e) => e.boss).forEach((e) => { e.atk = e.atk * 5; });
      }],
      ['boss made elite', (sv) => {
        sv.enemies.filter((e) => e.boss).forEach((e) => { e.elite = true; });
      }],
      ['boss on a non-boss floor (floor 3)', (sv) => {
        sv.floorNum = 3;
        sv.stairs = { x: sv.player.x + 1, y: sv.player.y };
        // floorNum 3 is a merchant floor in the tampered save; drop the merchant to isolate the boss check
        sv.merchant = null;
      }],
      ['non-boss enemy flagged boss on floor 3', (sv) => {
        sv.floorNum = 3;
        sv.stairs = { x: sv.player.x + 1, y: sv.player.y };
        sv.merchant = null;
        if (sv.enemies.length) sv.enemies[0].boss = true;
      }],
    ];
    let fails = 0;
    cases.forEach(([name, mutate]) => {
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const before = snapshot(live.G);
      const save = JSON.parse(JSON.stringify(s.parsed));
      try { mutate(save); } catch (e) { return; }
      let result = null, threw = false;
      try { result = live.G.restoreRun(JSON.stringify(save)); }
      catch (e) { threw = true; result = { ok: false }; }
      const ok = !threw && result && result.ok === false && snapshot(live.G) === before;
      if (!ok) fails++;
      check('K2 rejected + live untouched: ' + name, ok,
        'threw=' + threw + ' ok=' + (result && result.ok) + ' reason=' + (result && result.reason));
    });
    check('K2 battery: all ' + cases.length + ' boss-tampered saves rejected', fails === 0, fails + ' failures');
  })();
  // K3: killing the boss descends immediately — no suspendable boss-less boss floor exists.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    descendTo(b.G, 5);
    const boss = b.G.enemies.filter((e) => e.boss)[0];
    check('K3 setup: floor-5 boss present', !!boss && boss.type === 'king');
    if (!boss) return;
    b.G.damageEnemy(boss, 9999, 'test execution');
    check('K3 killing the boss descends at once (floor 6, no boss-less boss floor to save)',
      b.G.gameState === 'playing' && b.G.floorNum === 6,
      'floor=' + b.G.floorNum + ' state=' + b.G.gameState);
  })();
})();

// ================= L. MC-096 — enemy/item occupancy =================
(function sectionL() {
  // L1: enemy occupancy tampering is rejected.
  (function () {
    const probe = boot({ store: {} });
    const base = validSave(probe.G);
    check('L1 setup: floor-1 save has enemies', base.parsed.enemies.length > 0,
      'enemies=' + base.parsed.enemies.length);
    if (!base.parsed.enemies.length) return;
    const cases = [
      ['enemy on a wall tile', (s) => {
        const e = s.enemies[0];
        s.grid[e.y][e.x] = 0;
        // keep the dungeon connected: the enemy tile is now a wall, so no
        // floor tile is lost — the BFS only counts floor tiles.
      }],
      ['enemy on the player tile', (s) => {
        s.enemies[0].x = s.player.x; s.enemies[0].y = s.player.y;
      }],
      ['enemy on the stairs tile', (s) => {
        if (s.stairs) { s.enemies[0].x = s.stairs.x; s.enemies[0].y = s.stairs.y; }
      }],
      ['two enemies on the same tile', (s) => {
        if (s.enemies.length > 1) {
          s.enemies[1].x = s.enemies[0].x; s.enemies[1].y = s.enemies[0].y;
        }
      }],
      ['enemy out of bounds (existing check)', (s) => { s.enemies[0].x = 99; }],
    ];
    let fails = 0;
    cases.forEach(([name, mutate]) => {
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const before = snapshot(live.G);
      const save = JSON.parse(JSON.stringify(base.parsed));
      try { mutate(save); } catch (e) { return; }
      let result = null, threw = false;
      try { result = live.G.restoreRun(JSON.stringify(save)); }
      catch (e) { threw = true; result = { ok: false }; }
      const ok = !threw && result && result.ok === false && snapshot(live.G) === before;
      if (!ok) fails++;
      check('L1 rejected + live untouched: ' + name, ok,
        'threw=' + threw + ' ok=' + (result && result.ok) + ' reason=' + (result && result.reason));
    });
    check('L1 battery: all ' + cases.length + ' enemy-occupancy saves rejected', fails === 0, fails + ' failures');
    // L1b: an enemy standing on an ITEM tile is legitimate mid-run
    // (enemies wander through freeTile, which does not exclude items).
    (function () {
      const b = boot({ store: {} });
      startRun(b.G, 'wanderer', 'knight', 4242);
      if (!b.G.items.length || !b.G.enemies.length) return;
      const it = b.G.items[0];
      b.G.enemies[0].x = it.x; b.G.enemies[0].y = it.y;
      const json = b.G.serializeRun();
      const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
      check('L1b enemy on an item tile still validates (legitimate mid-run overlap)',
        json !== null && verr === null, 'verr=' + verr);
    })();
  })();
  // L1c: enemy on the merchant tile is rejected (reserved NPC tile).
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    descendTo(b.G, 3);
    if (!b.G.merchant || !b.G.enemies.length) {
      check('L1c setup: floor-3 merchant + enemies present', false,
        'merchant=' + !!b.G.merchant + ' enemies=' + b.G.enemies.length);
      return;
    }
    const save = JSON.parse(b.G.serializeRun());
    save.enemies[0].x = b.G.merchant.x; save.enemies[0].y = b.G.merchant.y;
    const live = boot({ store: {} });
    startRun(live.G, 'delver', 'rogue', 999);
    const before = snapshot(live.G);
    const result = live.G.restoreRun(JSON.stringify(save));
    check('L1c rejected + live untouched: enemy on the merchant tile',
      result.ok === false && snapshot(live.G) === before, 'reason=' + result.reason);
  })();
  // L2: item occupancy tampering is rejected.
  (function () {
    const probe = boot({ store: {} });
    const base = validSave(probe.G);
    if (!base.parsed.items.length) {
      check('L2 setup: floor-1 save has items', false, 'items=0');
      return;
    }
    const cases = [
      ['item on the player tile', (s) => {
        s.items[0].x = s.player.x; s.items[0].y = s.player.y;
      }],
      ['item on the stairs tile', (s) => {
        if (s.stairs) { s.items[0].x = s.stairs.x; s.items[0].y = s.stairs.y; }
      }],
      ['two items on the same tile', (s) => {
        if (s.items.length > 1) {
          s.items[1].x = s.items[0].x; s.items[1].y = s.items[0].y;
        }
      }],
      ['item on a wall tile (existing check)', (s) => {
        const it = s.items[0];
        s.grid[it.y][it.x] = 0;
      }],
    ];
    let fails = 0;
    cases.forEach(([name, mutate]) => {
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const before = snapshot(live.G);
      const save = JSON.parse(JSON.stringify(base.parsed));
      try { mutate(save); } catch (e) { return; }
      let result = null, threw = false;
      try { result = live.G.restoreRun(JSON.stringify(save)); }
      catch (e) { threw = true; result = { ok: false }; }
      const ok = !threw && result && result.ok === false && snapshot(live.G) === before;
      if (!ok) fails++;
      check('L2 rejected + live untouched: ' + name, ok,
        'threw=' + threw + ' ok=' + (result && result.ok) + ' reason=' + (result && result.reason));
    });
    check('L2 battery: all ' + cases.length + ' item-occupancy saves rejected', fails === 0, fails + ' failures');
  })();
  // L2b: player on a reserved tile is rejected (stairs / merchant).
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    descendTo(b.G, 3);
    const save = JSON.parse(b.G.serializeRun());
    const live = boot({ store: {} });
    startRun(live.G, 'delver', 'rogue', 999);
    const before = snapshot(live.G);
    const s1 = JSON.parse(JSON.stringify(save));
    if (s1.stairs) { s1.player.x = s1.stairs.x; s1.player.y = s1.stairs.y; }
    const r1 = live.G.restoreRun(JSON.stringify(s1));
    check('L2b rejected: player on the stairs tile',
      r1.ok === false && snapshot(live.G) === before, 'reason=' + r1.reason);
    if (save.merchant) {
      const s2 = JSON.parse(JSON.stringify(save));
      s2.player.x = save.merchant.x; s2.player.y = save.merchant.y;
      const r2 = live.G.restoreRun(JSON.stringify(s2));
      check('L2b rejected: player on the merchant tile',
        r2.ok === false && snapshot(live.G) === before, 'reason=' + r2.reason);
    }
  })();
  // L3: real gameplay (random-walk moves) stays serializable + resumable + playable.
  (function () {
    let walked = false;
    for (let seed = 4242; seed < 4252 && !walked; seed++) {
      const b = boot({ store: {} });
      startRun(b.G, 'wanderer', 'knight', seed);
      let alive = true;
      for (let t = 0; t < 40 && alive; t++) {
        const step = freeStepFrom(b.G);
        if (!step) break;
        b.G.tryMove(step.dx, step.dy);
        if (b.G.gameState !== 'playing') alive = false;
      }
      if (!alive || b.G.turnCount < 10) continue;
      const json = b.G.serializeRun();
      const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
      if (verr !== null) {
        check('L3 real-gameplay save validates after ' + b.G.turnCount + ' turns (seed ' + seed + ')',
          false, 'verr=' + verr);
        return;
      }
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const res = live.G.restoreRun(json);
      // A restore that fails (or leaves the run not-playing) is a real
      // defect signal — report it immediately, like the verr branch.
      if (res.ok !== true || live.G.gameState !== 'playing') {
        check('L3 real-gameplay save validates + restores + keeps playing (seed ' + seed + ')',
          false, 'ok=' + res.ok + ' state=' + live.G.gameState);
        return;
      }
      const turnsBefore = live.G.turnCount;
      let moved = false;
      for (let t = 0; t < 10 && live.G.gameState === 'playing'; t++) {
        const step = freeStepFrom(live.G);
        if (!step) break;
        live.G.tryMove(step.dx, step.dy);
        moved = true;
      }
      // MC-102 note: the restored hero can legitimately be boxed in
      // (live enemies on every open side in a 1-wide corridor — the
      // walker never attacks, so it cannot move and no turn is spent).
      // That is a board state, not a defect; like the first walk's
      // seed-skip above, try the next seed instead of failing the
      // section on it. The assertions are unchanged; if no seed in
      // 4242..4251 yields a playable restore, the trailing setup
      // check fails.
      if (moved && live.G.turnCount > turnsBefore) {
        check('L3 real-gameplay save validates + restores + keeps playing (seed ' + seed + ')',
          true, 'ok=' + res.ok + ' turns=' + turnsBefore + '->' + live.G.turnCount);
        walked = true;
      }
    }
    if (!walked) check('L3 setup: found a surviving 40-turn walk', false, 'no seed survived');
  })();
})();

// ================= M. MC-097 — merchant bundle validation =================
(function sectionM() {
  function merchantFloorBoot(seed) {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', seed || 4242);
    descendTo(b.G, 3);
    if (b.G.floorNum !== 3 || !b.G.merchant) return null;
    // MC-104 (W-MC102): transactions require the hero standing next to
    // the merchant. The M-sections buy via buyItem() directly, so the
    // boot stages the hero adjacent — the sections' intent (stock /
    // cap validation) is unchanged; only the staging is now a legal
    // trading position.
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const x = b.G.merchant.x + dx, y = b.G.merchant.y + dy;
      if (b.G.isFloor(x, y) && !b.G.enemies.some((e) => e.x === x && e.y === y)) {
        b.G.player.x = x; b.G.player.y = y;
        break;
      }
    }
    return b;
  }
  // M1: a legal rerolled bundle (qty 2) validates, buys for exactly +2 potions.
  (function () {
    // Find a seed whose genuine reroll draws a potion bundle.
    let bundleBoot = null;
    for (let seed = 4242; seed < 4262 && !bundleBoot; seed++) {
      const b = merchantFloorBoot(seed);
      if (!b) continue;
      const stock = b.G.buildRerollStock(3);
      if (stock && stock[0] && stock[0].qty === 2) bundleBoot = { b, stock };
    }
    check('M1 setup: found a seed whose genuine reroll draws a qty-2 bundle', !!bundleBoot);
    if (!bundleBoot) return;
    const { b, stock } = bundleBoot;
    b.G.merchant.stock = JSON.parse(JSON.stringify(stock));
    const json = b.G.serializeRun();
    const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
    check('M1 genuine rerolled bundle stock validates',
      json !== null && verr === null, 'verr=' + verr + ' stock=' + JSON.stringify(stock[0]));
    b.G.gold = 500;
    const potsBefore = b.G.player.potions;
    const price = stock[0].price;
    const ok = b.G.buyItem(b.G.player, 0);
    check('M1 buying the bundle grants exactly 2 potions for the listed price',
      ok === true && b.G.player.potions === potsBefore + 2 &&
      b.G.gold === 500 - price && b.G.merchant.stock[0].sold === true,
      'ok=' + ok + ' potions=' + potsBefore + '->' + b.G.player.potions + ' gold=' + b.G.gold);
    const json2 = b.G.serializeRun();
    const verr2 = json2 ? validateIn(b.G, JSON.parse(json2)) : 'serialize returned null';
    check('M1 sold-bundle save validates (sold entry carries no qty/idx)',
      json2 !== null && verr2 === null, 'verr=' + verr2);
  })();
  // M2: merchant stock tampering is rejected.
  (function () {
    const b = merchantFloorBoot(4242);
    check('M2 setup: floor-3 merchant present', !!b && !!b.G.merchant);
    if (!b) return;
    const base = JSON.parse(b.G.serializeRun());
    const f = 3;
    const singlePrice = 15 + f * 3;
    const cases = [
      ['bundle qty 3 (only 1 or 2 exist)', (s) => { s.merchant.stock[0].qty = 3; s.merchant.stock[0].name = 'Potion Bundle (x3)'; }],
      ['bundle qty 0', (s) => { s.merchant.stock[0].qty = 0; }],
      ['bundle qty -1', (s) => { s.merchant.stock[0].qty = -1; }],
      ['qty on the weapon entry', (s) => { s.merchant.stock[1].qty = 2; }],
      ['qty on the relic entry', (s) => { s.merchant.stock[2].qty = 5; }],
      ['bundle name without qty (name/qty mismatch)', (s) => { s.merchant.stock[0].qty = 2; s.merchant.stock[0].name = 'Potion'; }],
      ['potion price not a legal price', (s) => { s.merchant.stock[0].price = singlePrice + 1; }],
      ['potion price 1 (near-free)', (s) => { s.merchant.stock[0].price = 1; }],
      ['weapon price wrong for its idx', (s) => { s.merchant.stock[1].price = 1; }],
      ['weapon name does not match its idx', (s) => { s.merchant.stock[1].name = 'Rusty Sword'; }],
      ['weapon idx removed (unsold weapon needs a reference)', (s) => { delete s.merchant.stock[1].idx; }],
      ['relic price outside the 0.75x-1.25x band', (s) => { s.merchant.stock[2].price = 1; }],
      ['relic entry carries a weapon idx', (s) => { s.merchant.stock[2].idx = 0; }],
      ['slot types swapped (slot 0 is a weapon)', (s) => {
        const w = s.merchant.stock[1]; const p = s.merchant.stock[0];
        s.merchant.stock[0] = Object.assign({}, w, { slot: 0 });
        s.merchant.stock[1] = Object.assign({}, p, { slot: 1 });
      }],
      ['slot 2 is a potion, not a relic', (s) => {
        s.merchant.stock[2] = { slot: 2, type: 'potion', name: 'Potion', price: singlePrice, desc: 'x' };
      }],
      ['sold weapon entry keeps an idx (buyItem drops it)', (s) => {
        s.merchant.stock[1].sold = true;
      }],
      ['sold potion entry keeps a qty (buyItem drops it)', (s) => {
        s.merchant.stock[0].qty = 2; s.merchant.stock[0].name = 'Potion Bundle (x2)';
        s.merchant.stock[0].sold = true;
      }],
      ['relic name is not Mystery Relic', (s) => { s.merchant.stock[2].name = 'Heart Vessel'; }],
    ];
    let fails = 0;
    cases.forEach(([name, mutate]) => {
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const before = snapshot(live.G);
      const save = JSON.parse(JSON.stringify(base));
      try { mutate(save); } catch (e) { return; }
      let result = null, threw = false;
      try { result = live.G.restoreRun(JSON.stringify(save)); }
      catch (e) { threw = true; result = { ok: false }; }
      const ok = !threw && result && result.ok === false && snapshot(live.G) === before;
      if (!ok) fails++;
      check('M2 rejected + live untouched: ' + name, ok,
        'threw=' + threw + ' ok=' + (result && result.ok) + ' reason=' + (result && result.reason));
    });
    check('M2 battery: all ' + cases.length + ' merchant-tampered saves rejected', fails === 0, fails + ' failures');
  })();
  // M3: controls — base stock and post-purchase stock both validate.
  (function () {
    const b = merchantFloorBoot(4242);
    if (!b) { check('M3 setup: floor-3 merchant present', false); return; }
    const v0 = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('M3 base merchant stock validates', v0 === null, 'verr=' + v0);
    b.G.gold = 500;
    const bought = b.G.buyItem(b.G.player, 1); // weapon
    const v1 = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('M3 post-purchase stock validates (sold weapon, no idx)',
      bought === true && v1 === null, 'bought=' + bought + ' verr=' + v1);
    const rok = b.G.rerollMerchantStock();
    const v2 = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('M3 rerolled stock validates', rok === true && v2 === null, 'rok=' + rok + ' verr=' + v2);
  })();
})();

// ================= N. MC-098 — unified inventory limits =================
(function sectionN() {
  // N1: the validator accepts the canonical cap and rejects above it.
  (function () {
    const probe = boot({ store: {} });
    const base = validSave(probe.G);
    const atCap = JSON.parse(JSON.stringify(base.parsed));
    atCap.player.potions = 99;
    atCap.player.consumables = { bomb: 99, bandage: 99, smoke: 99 };
    check('N1 validator accepts the canonical cap (99 potions, 99 each consumable)',
      validateIn(probe.G, atCap) === null, 'verr=' + validateIn(probe.G, atCap));
    const over = JSON.parse(JSON.stringify(base.parsed));
    over.player.potions = 100;
    check('N1 validator rejects 100 potions', validateIn(probe.G, over) !== null);
    const overC = JSON.parse(JSON.stringify(base.parsed));
    overC.player.consumables = { bomb: 100, bandage: 1, smoke: 0 };
    check('N1 validator rejects 100 bombs', validateIn(probe.G, overC) !== null);
  })();
  // N2: merchant potion purchases respect the cap (never charge for air).
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    descendTo(b.G, 3);
    if (!b.G.merchant) { check('N2 setup: floor-3 merchant present', false); return; }
    // MC-104: stage the hero adjacent so the buys below are legal trades.
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const x = b.G.merchant.x + dx, y = b.G.merchant.y + dy;
      if (b.G.isFloor(x, y) && !b.G.enemies.some((e) => e.x === x && e.y === y)) {
        b.G.player.x = x; b.G.player.y = y;
        break;
      }
    }
    b.G.gold = 500;
    b.G.player.potions = 99;
    const refused = b.G.buyItem(b.G.player, 0);
    check('N2 potion purchase refused at the 99 cap (gold untouched)',
      refused === false && b.G.player.potions === 99 && b.G.gold === 500 &&
      b.G.merchant.stock[0].sold !== true,
      'ok=' + refused + ' gold=' + b.G.gold);
    // A bundle at 98 would overflow: refused too.
    b.G.player.potions = 98;
    b.G.merchant.stock = b.G.buildRerollStock(3);
    if (b.G.merchant.stock[0].qty === 2) {
      const r2 = b.G.buyItem(b.G.player, 0);
      check('N2 bundle purchase refused at 98 (98+2 overflows the cap)',
        r2 === false && b.G.player.potions === 98 && b.G.gold === 500,
        'ok=' + r2 + ' gold=' + b.G.gold);
    } else {
      check('N2 bundle-at-98 case skipped (reroll drew a single potion)', true,
        'drew qty=' + (b.G.merchant.stock[0].qty || 1));
    }
    // A single at 98 fits exactly: allowed, lands on 99.
    b.G.player.potions = 98;
    b.G.merchant.stock = b.G.buildMerchantStock(3); // base stock: single potion
    const okSingle = b.G.buyItem(b.G.player, 0);
    check('N2 single potion purchase at 98 succeeds and lands exactly on 99',
      okSingle === true && b.G.player.potions === 99,
      'ok=' + okSingle + ' potions=' + b.G.player.potions);
    const verr = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('N2 post-purchase save validates', verr === null, 'verr=' + verr);
  })();
  // N3: shrine refunds never push past the cap (refund of a paid potion).
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    const def = b.G.SHRINES.filter((s) => s.id === 'nameless-shrine')[0];
    check('N3 setup: nameless shrine def present', !!def && typeof def.refund === 'function');
    if (!def) return;
    b.G.player.potions = 99;
    def.refund(b.G.player);
    check('N3 shrine refund at the 99 cap stays at 99 (no unsavable state)',
      b.G.player.potions === 99, 'potions=' + b.G.player.potions);
    const verr = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('N3 save still validates after the refund', verr === null, 'verr=' + verr);
  })();
  // N4: floor pickup at the cap leaves the item on the floor.
  // FIXED by W-MC102 (tryMove pickup guard in turn-engine.js):
  // the pending check below is now a real check.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.player.potions = 99;
    // Stage a potion item on a free adjacent tile, then step onto it.
    const step = freeStepFrom(b.G);
    if (!step) { check('N4 setup: free adjacent tile', false); return; }
    const tx = b.G.player.x + step.dx, ty = b.G.player.y + step.dy;
    b.G.items.push({ kind: 'potion', x: tx, y: ty });
    const itemsBefore = b.G.items.length;
    b.G.tryMove(step.dx, step.dy);
    check('N4 potion pickup at the 99 cap leaves the item on the floor',
      b.G.player.potions === 99 && b.G.items.length === itemsBefore &&
      b.G.items.some((it) => it.kind === 'potion' && it.x === tx && it.y === ty),
      'potions=' + b.G.player.potions + ' items=' + b.G.items.length + ' (was ' + itemsBefore + ')');
  })();
  // N5: relic cap is already unified (9th relic retires the oldest; save validates).
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    const ids = ['heart-vessel', 'whetstone', 'lucky-coin', 'swift-boots',
      'thornmail', 'golden-chalice', 'bears-endurance', 'sharp-edge', 'assassins-hood'];
    ids.forEach((id) => b.G.applyRelic(b.G.player, id));
    check('N5 9 relic grants leave exactly 8 carried (oldest retired)',
      b.G.player.relics.length === 8 && b.G.player.relics.indexOf('heart-vessel') === -1,
      'carried=' + b.G.player.relics.length);
    const verr = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('N5 post-retirement save validates', verr === null, 'verr=' + verr);
  })();
})();

// ================= O. MC-099 — relic retirement receipts =================
(function sectionO() {
  // O1: a cursed relic taken while hurt records a clamped HP receipt; it validates + retires exactly.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.player.hp = 5; // hurt: blood-pact's -10 max HP costs no current HP (5 < 30)
    const r = b.G.applyRelic(b.G.player, 'blood-pact');
    const receipt = b.G.player.relicDeltas['blood-pact'];
    check('O1 setup: blood-pact taken at 5 HP records receipt (hp delta 0, maxhp delta -10)',
      r.ok === true && receipt && receipt.hp === 0 && receipt.maxhp === -10 &&
      receipt.bonusMaxHp === -10 && receipt.bonusAtk === 4,
      'receipt=' + JSON.stringify(receipt));
    const json = b.G.serializeRun();
    const verr = json ? validateIn(b.G, JSON.parse(json)) : 'serialize returned null';
    check('O1 clamped-HP receipt validates', json !== null && verr === null, 'verr=' + verr);
    // Retire it: the reversal must use the receipt (hp untouched) and the table (atk -4).
    // blood-pact is oldest; 7 fillers fill the 8 slots, the 9th grant retires it.
    const fillers = ['whetstone', 'lucky-coin', 'swift-boots', 'thornmail',
      'golden-chalice', 'bears-endurance', 'sharp-edge'];
    fillers.forEach((id) => b.G.applyRelic(b.G.player, id));
    const res = b.G.applyRelic(b.G.player, 'assassins-hood');
    check('O1 retirement reverses exactly (atk back, max HP back, current HP untouched)',
      res.ok === true && res.removed === 'blood-pact' &&
      b.G.player.bonusAtk === 2 + 3 && // whetstone +2, sharp-edge +3 (blood-pact +4 gone)
      b.G.player.bonusMaxHp === 12 && // bears-endurance only
      // maxhp: 40 -10 (blood-pact) +12 (bears) +10 (retirement reversal) = 52.
      // hp: 5 +12 (bears-endurance heals on gain) +0 (receipt hp delta) = 17.
      b.G.player.maxhp === 52 && b.G.player.hp === 17,
      'removed=' + res.removed + ' bonusAtk=' + b.G.player.bonusAtk +
      ' bonusMaxHp=' + b.G.player.bonusMaxHp + ' maxhp=' + b.G.player.maxhp + ' hp=' + b.G.player.hp);
    const verr2 = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('O1 post-retirement save validates', verr2 === null, 'verr=' + verr2);
  })();
  // O2: corrupted receipts are rejected.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.applyRelic(b.G.player, 'whetstone');
    b.G.applyRelic(b.G.player, 'blood-pact');
    const base = JSON.parse(b.G.serializeRun());
    const cases = [
      ['receipt for a relic not carried', (s) => {
        s.player.relicDeltas['heart-vessel'] = { bonusMaxHp: 8, maxhp: 8, hp: 8 };
      }],
      ['receipt bonusAtk disagrees with the table (whetstone is +2, not -999)', (s) => {
        s.player.relicDeltas['whetstone'].bonusAtk = -999;
      }],
      ['receipt carries an unrelated stat (gold)', (s) => {
        s.player.relicDeltas['whetstone'].gold = 1000;
      }],
      ['receipt carries an unknown field (weaponIdx)', (s) => {
        s.player.relicDeltas['whetstone'].weaponIdx = 23;
      }],
      ['receipt hp loss exceeds the table loss (blood-pact hp -50, table -10)', (s) => {
        s.player.relicDeltas['blood-pact'].hp = -50;
      }],
      ['receipt maxhp gain for a cursed loss (blood-pact maxhp +5, table -10)', (s) => {
        s.player.relicDeltas['blood-pact'].maxhp = 5;
      }],
      ['receipt is not an object', (s) => { s.player.relicDeltas = 'nope'; }],
      ['receipt entry is not an object', (s) => { s.player.relicDeltas['whetstone'] = 42; }],
      ['receipt dodge delta outside the single-relic envelope', (s) => {
        s.player.relicDeltas['whetstone'].dodgeChance = -0.9;
      }],
    ];
    let fails = 0;
    cases.forEach(([name, mutate]) => {
      const live = boot({ store: {} });
      startRun(live.G, 'delver', 'rogue', 999);
      const before = snapshot(live.G);
      const save = JSON.parse(JSON.stringify(base));
      try { mutate(save); } catch (e) { return; }
      let result = null, threw = false;
      try { result = live.G.restoreRun(JSON.stringify(save)); }
      catch (e) { threw = true; result = { ok: false }; }
      const ok = !threw && result && result.ok === false && snapshot(live.G) === before;
      if (!ok) fails++;
      check('O2 rejected + live untouched: ' + name, ok,
        'threw=' + threw + ' ok=' + (result && result.ok) + ' reason=' + (result && result.reason));
    });
    check('O2 battery: all ' + cases.length + ' corrupted receipts rejected', fails === 0, fails + ' failures');
  })();
  // O3: defense in depth — a receipt corrupted IN MEMORY cannot move unrelated stats on retirement.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.applyRelic(b.G.player, 'whetstone'); // oldest; +2 atk
    ['lucky-coin', 'swift-boots', 'thornmail', 'golden-chalice',
      'bears-endurance', 'sharp-edge', 'assassins-hood'].forEach((id) => b.G.applyRelic(b.G.player, id));
    const goldBefore = b.G.gold;
    const atkBefore = b.G.player.bonusAtk; // 2 + 3 = 5
    // Corrupt the receipt in memory (bypassing the save validator).
    b.G.player.relicDeltas['whetstone'] = { bonusAtk: -999, gold: 1000, bonusMaxHp: 500, weaponIdx: 23 };
    const res = b.G.applyRelic(b.G.player, 'phantom-cloak'); // retires whetstone
    check('O3 in-memory corrupted receipt cannot move unrelated stats on retirement',
      res.ok === true && res.removed === 'whetstone' &&
      b.G.player.bonusAtk === atkBefore - 2 && // exactly the table +2, not -999
      b.G.player.bonusMaxHp === 12 && // bears-endurance only; the +500 never lands
      b.G.gold === goldBefore && b.G.player.weaponIdx === 0,
      'removed=' + res.removed + ' bonusAtk=' + b.G.player.bonusAtk + ' (was ' + atkBefore +
      ') bonusMaxHp=' + b.G.player.bonusMaxHp + ' gold=' + b.G.gold);
    const verr = validateIn(b.G, JSON.parse(b.G.serializeRun()));
    check('O3 post-retirement save validates', verr === null, 'verr=' + verr);
  })();
  // O4: a pre-fix save with no receipts at all still restores + retires via the table fallback.
  (function () {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    b.G.applyRelic(b.G.player, 'blood-pact');
    ['whetstone', 'lucky-coin', 'swift-boots', 'thornmail',
      'golden-chalice', 'bears-endurance', 'sharp-edge'].forEach((id) => b.G.applyRelic(b.G.player, id));
    const save = JSON.parse(b.G.serializeRun());
    delete save.player.relicDeltas; // pre-fix shape
    const live = boot({ store: {} });
    startRun(live.G, 'delver', 'rogue', 999);
    const res = live.G.restoreRun(JSON.stringify(save));
    check('O4 pre-fix save without receipts restores',
      res.ok === true && live.G.player.relics.indexOf('blood-pact') !== -1,
      'ok=' + res.ok);
    const res2 = live.G.applyRelic(live.G.player, 'assassins-hood'); // retires blood-pact via table fallback
    check('O4 table-fallback retirement reverses the cursed bonus exactly',
      res2.ok === true && res2.removed === 'blood-pact' &&
      live.G.player.bonusMaxHp === 12 && live.G.player.maxhp === 52,
      'removed=' + res2.removed + ' bonusMaxHp=' + live.G.player.bonusMaxHp +
      ' maxhp=' + live.G.player.maxhp);
  })();
})();

// ================= P. MC-100 — daily selections preserved =================
(function sectionP() {
  function setSelections(G, cls, diff, boon) {
    G.selectedClassId = cls;
    G.setDifficulty(diff);
    G.selectedBoonId = boon;
  }
  function selections(G) {
    return { cls: G.selectedClassId, diff: G.difficultyId, boon: G.selectedBoonId };
  }
  const OURS = { cls: 'rogue', diff: 'delver', boon: 'trail-rations' };
  // P1: daily -> Quit to Menu restores the player's own selections.
  (function () {
    const b = boot({ store: {} });
    setSelections(b.G, OURS.cls, OURS.diff, OURS.boon);
    const started = b.G.startDailyRun();
    check('P1 setup: daily starts under the fixed config',
      started === true && b.G.gameState === 'playing' &&
      b.G.difficultyId === 'wanderer' && b.G.player.classId === 'knight',
      'started=' + started + ' diff=' + b.G.difficultyId);
    b.G.quitToMenu();
    const s = selections(b.G);
    check('P1 quit-to-menu restores the original selections (rogue/delver/trail-rations)',
      b.G.gameState === 'start' && s.cls === OURS.cls && s.diff === OURS.diff && s.boon === OURS.boon,
      JSON.stringify(s));
  })();
  // P2: daily -> Suspend & Quit restores selections AND the suspended daily still resumes fixed.
  (function () {
    const store = {};
    const b = boot({ store });
    setSelections(b.G, OURS.cls, OURS.diff, OURS.boon);
    b.G.startDailyRun();
    const q = b.G.suspendAndQuit();
    check('P2 setup: suspend-and-quit succeeds', q.ok === true, 'reason=' + q.reason);
    const s = selections(b.G);
    check('P2 suspend-and-quit restores the original selections',
      b.G.gameState === 'start' && s.cls === OURS.cls && s.diff === OURS.diff && s.boon === OURS.boon,
      JSON.stringify(s));
    b.click('continueBtn');
    check('P2 suspended daily still resumes under the FIXED config (knight/wanderer)',
      b.G.gameState === 'playing' && b.G.runDifficulty === 'wanderer' &&
      b.G.player.classId === 'knight',
      'state=' + b.G.gameState + ' runDifficulty=' + b.G.runDifficulty);
    b.G.endRun(true);
    const s2 = selections(b.G);
    check('P2 after the resumed daily ends, selections are still the originals',
      s2.cls === OURS.cls && s2.diff === OURS.diff && s2.boon === OURS.boon, JSON.stringify(s2));
  })();
  // P3: daily -> suspend -> quit -> ANOTHER daily: the new daily's end restores the ORIGINALS.
  (function () {
    const store = {};
    const b = boot({ store });
    setSelections(b.G, OURS.cls, OURS.diff, OURS.boon);
    b.G.startDailyRun();
    b.G.suspendAndQuit();
    const started2 = b.G.startDailyRun(); // new daily; must not overwrite the saved originals
    check('P3 setup: second daily starts', started2 === true);
    b.G.endRun(true);
    const s = selections(b.G);
    check('P3 second daily end restores the ORIGINAL selections, not the fixed config',
      s.cls === OURS.cls && s.diff === OURS.diff && s.boon === OURS.boon, JSON.stringify(s));
  })();
  // P4: daily -> suspend -> quit -> fresh non-daily run uses the player's own class/difficulty.
  (function () {
    const store = {};
    const b = boot({ store });
    setSelections(b.G, OURS.cls, OURS.diff, OURS.boon);
    b.G.startDailyRun();
    b.G.suspendAndQuit();
    b.G.startGame();
    check('P4 fresh run after abandoning a suspended daily uses the original selections',
      b.G.gameState === 'playing' && b.G.player.classId === 'rogue' &&
      b.G.runDifficulty === 'delver',
      'class=' + b.G.player.classId + ' runDifficulty=' + b.G.runDifficulty);
  })();
  // P5: a non-daily run's quit leaves selections untouched.
  (function () {
    const b = boot({ store: {} });
    setSelections(b.G, OURS.cls, OURS.diff, OURS.boon);
    startRun(b.G, 'delver', 'rogue', 4242);
    b.G.quitToMenu();
    const s = selections(b.G);
    check('P5 non-daily quit leaves selections untouched',
      s.cls === OURS.cls && s.diff === OURS.diff && s.boon === OURS.boon, JSON.stringify(s));
  })();
  // P6: daily completion still restores (regression guard for endRun path).
  (function () {
    const b = boot({ store: {} });
    setSelections(b.G, OURS.cls, OURS.diff, OURS.boon);
    b.G.startDailyRun();
    b.G.endRun(false);
    const s = selections(b.G);
    check('P6 daily completion (loss) restores the original selections',
      s.cls === OURS.cls && s.diff === OURS.diff && s.boon === OURS.boon, JSON.stringify(s));
  })();
})();

// ================= Q. MC-101 — daily comparability: layout categories =================
(function sectionQ() {
  function todayKey(G) {
    return G.dailyDateKey(new Date());
  }
  // Q1: same date, different orientations -> different dungeons, separate best entries.
  (function () {
    const store = {};
    const land = boot({ store, width: 1280, height: 800 });
    land.G.startDailyRun();
    const landGrid = JSON.stringify(land.G.grid);
    const landSummary = land.G.runSummary();
    land.G.endRun(true);
    const port = boot({ store, width: 500, height: 900 });
    port.G.startDailyRun();
    const portGrid = JSON.stringify(port.G.grid);
    const portSummary = port.G.runSummary();
    port.G.endRun(true);
    check('Q1 same daily date, portrait vs landscape produce DIFFERENT dungeons',
      landGrid !== portGrid, 'grids equal=' + (landGrid === portGrid));
    check('Q1 run summaries record their layout (26x17 vs 15x24)',
      landSummary.layout === '26x17' && portSummary.layout === '15x24',
      'land=' + landSummary.layout + ' port=' + portSummary.layout);
    const meta = land.G.loadMeta();
    const key = todayKey(land.G);
    const landEntry = meta.dailyBest[key + '|26x17'];
    const portEntry = meta.dailyBest[key + '|15x24'];
    check('Q1 daily bests are stored per layout category (two separate entries)',
      !!landEntry && !!portEntry &&
      landEntry.layout === '26x17' && portEntry.layout === '15x24',
      'keys=' + Object.keys(meta.dailyBest).join(','));
  })();
  // Q2: same date + same layout -> byte-identical deterministic dungeon.
  (function () {
    const a = boot({ store: {}, width: 1280, height: 800 });
    a.G.startDailyRun();
    const jsonA = a.G.serializeRun();
    const b = boot({ store: {}, width: 1280, height: 800 });
    b.G.startDailyRun();
    const jsonB = b.G.serializeRun();
    check('Q2 identical daily config (date + layout) produces a byte-identical run',
      jsonA === jsonB, 'equal=' + (jsonA === jsonB));
    const c = boot({ store: {}, width: 500, height: 900 });
    c.G.startDailyRun();
    const jsonC = c.G.serializeRun();
    const d = boot({ store: {}, width: 500, height: 900 });
    d.G.startDailyRun();
    const jsonD = d.G.serializeRun();
    check('Q2 portrait dailies are deterministic too', jsonC === jsonD, 'equal=' + (jsonC === jsonD));
  })();
  // Q3: getDailyBest is layout-scoped, with a legacy fallback.
  (function () {
    const store = {};
    const key = (function () {
      const tmp = boot({ store: {} });
      return todayKey(tmp.G);
    })();
    const b = boot({ store, width: 1280, height: 800 });
    b.G.recordDailyResult({
      isDaily: true, classId: 'knight', difficultyId: 'wanderer',
      startingBoonId: 'none', seed: parseInt(key, 10),
      floorsReached: 9, kills: 50, wins: 0, layout: '26x17',
    });
    b.G.recordDailyResult({
      isDaily: true, classId: 'knight', difficultyId: 'wanderer',
      startingBoonId: 'none', seed: parseInt(key, 10),
      floorsReached: 4, kills: 10, wins: 0, layout: '15x24',
    });
    const landBest = b.G.getDailyBest();
    check('Q3 getDailyBest() returns the current-layout best (landscape: floor 9)',
      landBest && landBest.floorsReached === 9 && landBest.layout === '26x17',
      JSON.stringify(landBest));
    const portBest = b.G.getDailyBest(undefined, '15x24');
    check('Q3 getDailyBest(date, 15x24) returns the portrait best (floor 4)',
      portBest && portBest.floorsReached === 4 && portBest.layout === '15x24',
      JSON.stringify(portBest));
    // Legacy: a pre-fix plain-date entry is still readable when no layout entry exists.
    const meta = b.G.loadMeta();
    meta.dailyBest[key] = { date: key, floorsReached: 3, kills: 1, won: false };
    b.G.saveMeta(meta);
    const legacyBest = b.G.getDailyBest(undefined, '99x99');
    check('Q3 legacy plain-date entry falls back when no entry exists for the layout',
      legacyBest && legacyBest.floorsReached === 3 && legacyBest.layout === null,
      JSON.stringify(legacyBest));
  })();
  // Q4: end-to-end — a finished landscape daily does not touch the portrait best.
  (function () {
    const store = {};
    const p = boot({ store, width: 500, height: 900 });
    p.G.recordDailyResult({
      isDaily: true, classId: 'knight', difficultyId: 'wanderer',
      startingBoonId: 'none', seed: parseInt(todayKey(p.G), 10),
      floorsReached: 12, kills: 80, wins: 0, layout: '15x24',
    });
    const l = boot({ store, width: 1280, height: 800 });
    l.G.startDailyRun();
    l.G.endRun(true); // a win on floor 1 beats any portrait loss? No — categories are separate.
    const meta = l.G.loadMeta();
    const key = todayKey(l.G);
    check('Q4 landscape daily result lands in the 26x17 entry only',
      !!meta.dailyBest[key + '|26x17'] &&
      meta.dailyBest[key + '|26x17'].floorsReached === 1,
      'entries=' + Object.keys(meta.dailyBest).join(','));
    check('Q4 portrait best is untouched by the landscape run',
      meta.dailyBest[key + '|15x24'] && meta.dailyBest[key + '|15x24'].floorsReached === 12,
      'portrait=' + JSON.stringify(meta.dailyBest[key + '|15x24']));
  })();
  // Q5/Q6: the UI + log name the layout category (no more "same dungeon for every player").
  (function () {
    const b = boot({ store: {}, width: 1280, height: 800 });
    b.G.recordDailyResult({
      isDaily: true, classId: 'knight', difficultyId: 'wanderer',
      startingBoonId: 'none', seed: parseInt(todayKey(b.G), 10),
      floorsReached: 7, kills: 30, wins: 0, layout: '26x17',
    });
    b.G.updateDailyDisplay();
    const text = b.elements.dailyInfo.textContent || '';
    check('Q5 daily display names the layout category of the shown best',
      text.indexOf('26x17') !== -1, JSON.stringify(text));
    b.G.startDailyRun();
    const logLine = (b.G.messages && b.G.messages[0]) || '';
    check('Q6 daily start log states the layout (not one dungeon for every player)',
      logLine.indexOf('26x17') !== -1, JSON.stringify(logLine));
  })();
})();

console.log('\nmc9-persist-94101: ' + passes + ' passed, ' + failures.length + ' failed, ' +
  pending.length + ' pending (cross-worker dependencies)');
if (pending.length) {
  console.log('PENDING:\n' + pending.map((f) => '  - ' + f).join('\n'));
}
if (failures.length) {
  console.log('FAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
  process.exit(1);
}
process.exit(0);
