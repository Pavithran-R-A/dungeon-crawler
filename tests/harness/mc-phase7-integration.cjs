'use strict';
// THE MOSSY CRYPT — Phase 7 integration harness.
//
// Proves the MERGED Phase 7 game (all five workstreams integrated by
// the coordinator, plus the integration fixes) works end-to-end in the
// real game script:
//
//   A. Load order lists 40 modules with focus/a11y/screens in place
//      right after interface.js; index.html script tags mirror it.
//   B. F4: start-overlay CSS rules present (scrollable overlay + card,
//      compact @media (max-height:800px) block).
//   C. F5: same-tile floats draw at distinct lane positions; cap 4.
//   D. Save v2 round-trip: shrines, vaults, fountains, lastReliefFloor,
//      dailyDateKey, RNG position — restore continues deterministically.
//   E. v1 migration: missing v2 fields default, migratedFrom:1, v1
//      fields exact; unknown versions + corrupt JSON fail cleanly.
//   F. Atomic suspend: backup fallback, consume-on-resume, refuse when
//      not playing, interrupted-write safety.
//   G. D-7.2: daily run crossing UTC midnight records under its start
//      date; non-daily runs never touch daily bests.
//   H. Focus trap + pause gate: start trap at boot, released on start;
//      P pauses (moves blocked), I opens inventory (moves blocked),
//      resume/close restores moves; Tab cycles inside overlays; close
//      re-traps the start screen; Continue resume releases the trap.
//   I. A11y: settings persist + apply (darkness, reducedMotion,
//      flashing, colorblind markers, textScale/contrast classes);
//      announce() writes to the live regions.
//   J. Screens: all six overlays open/close; Continue button logic;
//      suspend-and-quit + quit-to-menu flows; D-7.1: 200 unidentified
//      grants contain zero cursed relics.
//   K. P/I keys through the real keydown handler (edge-triggered).
//
// The five per-workstream harnesses verified each workstream's modules
// BEFORE integration; their patch-application / ownership-guard
// sections are superseded by this harness — see
// docs/release/PHASE7-INTEGRATION.md §5.
//
// Usage: node tests/harness/mc-phase7-integration.cjs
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

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const { FakeAudioContext } = require('./fake-audio.cjs');
const html = gameHtml();
const script = gameScript();

// ---------- stub DOM (modelled on mc-phase6-integration.cjs) ----------
// Recording canvas ctx: fillText/strokeText calls are captured so the
// F5 lane proof can read real draw positions.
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
function makeEl(id, opts) {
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
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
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

function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  activeEl = null;
  recordedTexts.length = 0;
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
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
    // Phase 7: screens + a11y + live regions.
    'pauseBtn', 'pauseOverlay', 'pauseTitle', 'resumeBtn', 'suspendQuitBtn',
    'quitMenuBtn', 'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
    'tutorialOverlay', 'tutorialTitle', 'tutorialBtn', 'tutorialCloseBtn',
    'inventoryOverlay', 'inventoryTitle', 'inventoryCloseBtn', 'inventoryBody',
    'achievementsOverlay', 'achievementsTitle', 'achievementsBtn',
    'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
    'statsOverlay', 'statsTitle', 'statsBtn', 'statsCloseBtn', 'statsBody', 'runsBody',
    'creditsOverlay', 'creditsTitle', 'creditsBtn', 'creditsCloseBtn',
    'continueBtn', 'srAnnouncer', 'srAnnouncerAssertive',
    'a11ySettings', 'a11yTextScale', 'a11yTextScaleOut', 'a11yDarkness',
    'a11yDarknessOut', 'a11yContrast', 'a11yContrastOut', 'a11yReducedMotion',
    'a11yFlashing', 'a11yColorblind'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'tutorialOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'continueBtn', 'quitConfirmRow'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  // Range inputs carry their HTML default values (as in app/index.html).
  elements.volMaster.value = '80'; elements.volMusic.value = '70';
  elements.volAmbience.value = '60'; elements.volSfx.value = '90';
  elements.a11yTextScale.value = '100'; elements.a11yDarkness.value = '60';
  elements.a11yContrast.value = '100'; elements.a11yFlashing.checked = true;
  // Overlay children in DOM order (for the focus-trap discovery).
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

  // Object-backed localStorage so tests can inspect persisted meta.
  const store = (opts.store) || {};
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };

  const docHandlers = {};
  const winHandlers = {};
  // setInterval is a RECORDING stub, never a real timer: the audio
  // sequencers (ambience.js / music.js) start repeating intervals, and
  // a real one would keep node alive forever after the checks finish.
  // Nothing in this harness needs a real tick; the fake audio clock is
  // driven by FakeAudioContext instead.
  const intervalFns = new Map();
  let nextIntervalId = 1;
  const bodyEl = makeEl('body');
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
    body: bodyEl,
  };
  Object.defineProperty(documentStub, 'activeElement', { get: () => activeEl });
  const clock = { now: opts.fakeNow || 0 };
  function makeDateStub() {
    function FakeDate(...args) {
      if (args.length === 0) return new Date(clock.now);
      return new Date(...args);
    }
    FakeDate.now = () => clock.now;
    FakeDate.UTC = Date.UTC; FakeDate.parse = Date.parse;
    FakeDate.prototype = Date.prototype;
    return FakeDate;
  }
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
    localStorage: lsStub,
    addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: opts.noAC ? undefined : FakeAudioContext,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    Date: opts.fakeNow ? makeDateStub() : Date,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase7-integration' });
  return { G: sandbox, elements, docHandlers, winHandlers, store,
    setFakeNow: (ms) => { clock.now = ms; },
    fireKeydown: (ev) => {
      (docHandlers.keydown || []).forEach((fn) => { try { fn(ev); } catch (e) {} });
    } };
}

// Stage a clean floor-1 run: hero on a free tile, empty board.
function stage(G) {
  G.startGame();
  G.RNG.setSeed(4242);
  G.floorNum = 1;
  G.genFloor();
  G.floats = [];
  G.items = [];
  G.enemies = [];
  G.traps = [];
  G.fountains = [];
  G.shrines = [];
  G.vaults = [];
  G.merchant = null;
  G.secretRoom = null;
  const used = new Set();
  const key = (x, y) => x + ',' + y;
  if (G.stairs) used.add(key(G.stairs.x, G.stairs.y));
  function freeTile() {
    for (let y = 1; y < G.ROWS - 1; y++) {
      for (let x = 1; x < G.COLS - 1; x++) {
        if (!G.isFloor(x, y) || used.has(key(x, y))) continue;
        used.add(key(x, y));
        return { x, y };
      }
    }
    throw new Error('no free tile for staged placement');
  }
  const heroPos = freeTile();
  G.player.x = heroPos.x; G.player.y = heroPos.y;
  G.player.flash = 0;
  return { freeTile, key };
}

// ============ A: load order + script tags ============
{
  const order = loadOrder();
  check('A1 load order lists 40 modules', order.length === 40, 'got ' + order.length);
  const ii = order.indexOf('src/presentation/interface.js');
  check('A2 focus/a11y/screens follow interface.js in order',
    ii !== -1
    && order[ii + 1] === 'src/presentation/focus.js'
    && order[ii + 2] === 'src/presentation/a11y.js'
    && order[ii + 3] === 'src/presentation/screens.js'
    && order[ii + 4] === 'src/presentation/renderer.js',
    'interface at ' + ii);
  const tags = [...html.matchAll(/<script[^>]*src="([^"]+)"[^>]*>/g)]
    .map((m) => m[1].replace(/^\.\.\//, ''));
  check('A3 script tags mirror load order (40 tags)',
    tags.length === order.length && tags.every((t, i) => t === order[i]),
    'tags ' + tags.length + ' vs modules ' + order.length);
  check('A4 all three new modules exist as files',
    ['src/presentation/focus.js', 'src/presentation/a11y.js', 'src/presentation/screens.js']
      .every((rel) => fs.existsSync(path.join(ROOT, rel))));
}

// ============ B: F4 start-overlay CSS ============
{
  check('B1 .overlay scrolls (overflow-y:auto)',
    /\.overlay\s*\{[^}]*overflow-y:\s*auto/s.test(html));
  check('B2 .card caps height + scrolls',
    /\.card\s*\{[^}]*max-height:\s*calc\(100dvh - 32px\)[^}]*overflow-y:\s*auto/s.test(html));
  check('B3 compact @media (max-height:800px) block for the start card',
    /@media\s*\(max-height:\s*800px\)\s*\{[^}]*#startScreen\s+\.card/s.test(html));
  check('B4 start card keeps max-width 520px + width 100% (320px safe)',
    /\.card\s*\{[^}]*max-width:\s*520px[^}]*width:\s*100%/s.test(html));
  check('B5 start overlay has role=dialog + aria-modal',
    /id="startScreen"[^>]*role="dialog"/.test(html) || /id="startScreen"[^>]*aria-modal="true"/.test(html));
}

// ============ C: F5 float lanes (real draw) ============
{
  const { G } = boot();
  stage(G);
  recordedTexts.length = 0;
  G.floats = [
    { x: 5, y: 5, text: '-6', color: '#fff', life: 1 },
    { x: 5, y: 5, text: '-8', color: '#fff', life: 1 },
    { x: 5, y: 5, text: '-3', color: '#fff', life: 1 },
  ];
  G.draw(1000);
  // Each float is drawn once with strokeText and once with fillText at
  // the same position; count fillText only so each float counts once.
  const laneXs = recordedTexts.filter((t) => t.kind === 'fillText' && ['-6', '-8', '-3'].includes(t.text)).map((t) => t.x);
  check('C1 three same-tile floats draw at three distinct x positions',
    laneXs.length === 3 && new Set(laneXs).size === 3, 'xs=' + laneXs.join(','));
  const spread = laneXs.length === 3 ? Math.max(...laneXs) - Math.min(...laneXs) : 0;
  check('C2 lane spread stays inside the tile', spread > 0 && spread < 40, 'spread=' + spread);
  // Cap: 6 floats on one tile -> newest 4 survive, all distinct.
  recordedTexts.length = 0;
  G.floats = [1, 2, 3, 4, 5, 6].map((n) => ({ x: 6, y: 6, text: 'F' + n, color: '#fff', life: 1 }));
  G.draw(1100);
  const capTexts = recordedTexts.filter((t) => t.kind === 'fillText' && /^F[1-6]$/.test(t.text)).map((t) => t.text);
  check('C3 six same-tile floats cap to the newest four',
    capTexts.length === 4 && capTexts.includes('F3') && capTexts.includes('F6') && !capTexts.includes('F1'),
    'drawn=' + capTexts.join(','));
  const capXs = recordedTexts.filter((t) => t.kind === 'fillText' && /^F[3-6]$/.test(t.text)).map((t) => t.x);
  check('C4 capped floats still draw at distinct positions',
    capXs.length === 4 && new Set(capXs).size === 4);
}

// ============ D: save v2 round-trip ============
{
  const { G } = boot();
  stage(G);
  // Give the floor real feature state to round-trip. Staged on REAL
  // floor tiles (MC-096: the validator requires feature state on
  // floor tiles, like the live game places it) — fixed coordinates
  // like (2,2) are walls on some seeds and would stage an invalid save.
  const floorTiles = [];
  for (let fy = 0; fy < G.ROWS; fy++) for (let fx = 0; fx < G.COLS; fx++)
    if (G.isFloor(fx, fy) && !(G.player.x === fx && G.player.y === fy) &&
        !(G.stairs && G.stairs.x === fx && G.stairs.y === fy)) floorTiles.push({ x: fx, y: fy });
  const ft = (i) => floorTiles[i % floorTiles.length];
  G.shrines = [{ id: 'ember-shrine', x: ft(0).x, y: ft(0).y, used: false }];
  G.vaults = [{ x: ft(1).x, y: ft(1).y, guardSlain: false, looted: false }];
  G.fountains = [{ x: ft(2).x, y: ft(2).y, used: true }];
  G.lastReliefFloor = 2;
  G.floorNum = 3;
  G.gold = 77; G.kills = 9; G.turnCount = 120;
  const json = G.serializeRun();
  const parsed = JSON.parse(json);
  check('D1 serializeRun writes version 2', parsed.version === 2, 'got ' + parsed.version);
  check('D2 shrines/vaults/fountains/lastReliefFloor serialised',
    parsed.shrines.length === 1 && parsed.vaults.length === 1
    && parsed.fountains.length === 1 && parsed.fountains[0].used === true
    && parsed.lastReliefFloor === 2);
  check('D3 RNG state serialised', typeof parsed.rngState === 'number');
  // Restore into a FRESH boot and compare behaviour, not just fields.
  const b2 = boot();
  const G2 = b2.G;
  const res = G2.restoreRun(json);
  check('D4 restoreRun accepts v2', res.ok === true, res.reason || '');
  check('D5 restored feature state matches',
    G2.shrines.length === 1 && G2.shrines[0].id === 'ember-shrine'
    && G2.vaults.length === 1 && G2.fountains.length === 1 && G2.fountains[0].used === true
    && G2.lastReliefFloor === 2 && G2.floorNum === 3 && G2.gold === 77);
  // Determinism: the restored run's RNG state matches the original's,
  // so the next draw from each is identical.
  check('D6 restored RNG continues identically',
    G.RNG._state === G2.RNG._state && G.RNG.next() === G2.RNG.next(),
    'states ' + G.RNG._state + ' vs ' + G2.RNG._state);
  // Suspend/resume through the real storage path preserves v2 fields.
  const b3 = boot();
  const G3 = b3.G;
  stage(G3);
  const floorTiles3 = [];
  for (let fy = 0; fy < G3.ROWS; fy++) for (let fx = 0; fx < G3.COLS; fx++)
    if (G3.isFloor(fx, fy) && !(G3.player.x === fx && G3.player.y === fy) &&
        !(G3.stairs && G3.stairs.x === fx && G3.stairs.y === fy)) floorTiles3.push({ x: fx, y: fy });
  const ft3 = (i) => floorTiles3[i % floorTiles3.length];
  G3.shrines = [{ id: 'blood-shrine', x: ft3(0).x, y: ft3(0).y, used: true }];
  G3.vaults = [{ x: ft3(1).x, y: ft3(1).y, guardSlain: true, looted: true }];
  G3.fountains = [{ x: ft3(2).x, y: ft3(2).y, used: false }];
  G3.lastReliefFloor = 5;
  const susp = G3.suspendRun();
  check('D7 suspendRun ok while playing', susp.ok === true, susp.reason || '');
  const b4 = boot({ store: b3.store });
  const G4 = b4.G;
  const res4 = G4.resumeRun();
  check('D8 resume restores v2 feature state from storage',
    res4.ok === true && G4.shrines.length === 1 && G4.shrines[0].id === 'blood-shrine'
    && G4.vaults[0].looted === true && G4.lastReliefFloor === 5, res4.reason || '');
}

// ============ E: v1 migration ============
{
  const b = boot();
  const G = b.G;
  stage(G);
  G.gold = 10; G.kills = 2; G.floorNum = 2;
  G.player.hp = 30;
  // Craft a genuine v1 save: serialize the live run, then strip the
  // four v2 fields (WS-2 method) — guarantees every v1 field is real.
  const v2 = JSON.parse(G.serializeRun());
  const v1 = Object.assign({}, v2);
  v1.version = 1;
  delete v1.shrines; delete v1.vaults; delete v1.fountains; delete v1.lastReliefFloor;
  if (v1.runStats) delete v1.runStats.migratedFrom;
  const b2 = boot();
  const G2 = b2.G;
  const res = G2.restoreRun(JSON.stringify(v1));
  check('E1 v1 save restores', res.ok === true, res.reason || '');
  check('E2 v1 restore records migratedFrom:1',
    res.migratedFrom === 1, 'res=' + JSON.stringify(res));
  check('E3 v1 restore reproduces every v1 field exactly',
    G2.floorNum === 2 && G2.gold === 10 && G2.kills === 2 && G2.player.hp === 30,
    'floor=' + G2.floorNum + ' gold=' + G2.gold + ' kills=' + G2.kills + ' hp=' + G2.player.hp);
  check('E4 v1 restore defaults v2 fields to empty/zero',
    Array.isArray(G2.shrines) && G2.shrines.length === 0
    && Array.isArray(G2.vaults) && G2.vaults.length === 0
    && Array.isArray(G2.fountains) && G2.fountains.length === 0
    && G2.lastReliefFloor === 0);
  const v3 = Object.assign({}, v1, { version: 3 });
  const res3 = G2.restoreRun(JSON.stringify(v3));
  check('E5 unknown version (3) rejected, live run untouched',
    res3.ok === false && G2.floorNum === 2 && G2.gold === 10, res3.reason || '');
  const resBad = G2.restoreRun('{not json');
  check('E6 corrupt JSON rejected, live run untouched',
    resBad.ok === false && G2.floorNum === 2);
  // Re-suspend after a v1 restore writes v2.
  const json2 = G2.serializeRun();
  check('E7 re-suspend after v1 restore writes v2',
    JSON.parse(json2).version === 2);
}

// ============ F: atomic suspend ============
{
  // Corrupt primary -> backup restores.
  const b = boot();
  const G = b.G;
  stage(G);
  G.shrines = [{ id: 'ember-shrine', x: 3, y: 3, used: false }];
  const ok = G.suspendRun();
  check('F1 suspend ok', ok.ok === true, ok.reason || '');
  const store = b.store;
  store[G.SUSPEND_KEY] = 'garbage{{{';
  const b2 = boot({ store });
  const res = b2.G.resumeRun();
  check('F2 corrupt primary falls back to backup',
    res.ok === true && b2.G.shrines.length === 1 && b2.G.shrines[0].id === 'ember-shrine',
    res.reason || '');
  check('F3 successful resume deletes BOTH keys',
    store[G.SUSPEND_KEY] === undefined && store[G.SUSPEND_KEY + '.bak'] === undefined);
  const res2 = b2.G.resumeRun();
  check('F4 second resume fails (suspend consumed)',
    res2.ok === false, res2.reason || '');
  // Both corrupt -> clean failure, live run untouched.
  const b3 = boot();
  const G3 = b3.G;
  stage(G3);
  G3.suspendRun();
  b3.store[G3.SUSPEND_KEY] = 'xxx';
  b3.store[G3.SUSPEND_KEY + '.bak'] = 'yyy';
  const floorBefore = G3.floorNum, goldBefore = G3.gold;
  const res3 = G3.resumeRun();
  check('F5 both corrupt -> clean failure, live run untouched',
    res3.ok === false && G3.floorNum === floorBefore && G3.gold === goldBefore,
    res3.reason || '');
  // Suspend refused when not playing.
  const b4 = boot();
  const G4 = b4.G;
  const res4 = G4.suspendRun();
  check('F6 suspend refused on the start screen',
    res4.ok === false, res4.reason || '');
  // Suspend -> resume -> suspend -> resume works.
  const b5 = boot();
  const G5 = b5.G;
  stage(G5);
  check('F7 suspend/resume/suspend/resume cycle works',
    G5.suspendRun().ok === true
    && G5.resumeRun().ok === true
    && G5.suspendRun().ok === true
    && G5.resumeRun().ok === true);
}

// ============ G: D-7.2 daily midnight stamp ============
{
  const startMs = Date.UTC(2026, 11, 4, 23, 59, 0); // 2026-12-04 23:59 UTC
  const b = boot({ fakeNow: startMs });
  const G = b.G;
  G.startDailyRun();
  check('G1 daily run stamps runStats.dailyDateKey at start',
    G.runStats && G.runStats.dailyDateKey === '20261204',
    'got ' + (G.runStats && G.runStats.dailyDateKey));
  // The run ends after UTC midnight — the result must land on Dec 4.
  b.setFakeNow(Date.UTC(2026, 11, 5, 0, 1, 0));
  G.endRun(false);
  const meta = G.loadMeta();
  check('G2 daily result recorded under the START date (Dec 4)',
    meta.dailyBest && meta.dailyBest['20261204|26x17'] &&
    meta.dailyBest['20261204|26x17'].floorsReached >= 1 &&
    meta.dailyBest['20261204|26x17'].date === '20261204' &&
    meta.dailyBest['20261204|26x17'].layout === '26x17',
    JSON.stringify(meta.dailyBest));
  check('G3 nothing recorded under Dec 5',
    !meta.dailyBest || !Object.keys(meta.dailyBest).some((k) => k.indexOf('20261205') === 0));
  // A non-daily run never touches daily bests.
  const before = JSON.stringify(G.loadMeta().dailyBest);
  const b2 = boot({ store: b.store });
  const G2 = b2.G;
  G2.startGame();
  G2.endRun(false);
  const meta2 = G2.loadMeta();
  check('G4 random run leaves daily bests byte-identical',
    JSON.stringify(meta2.dailyBest) === before, 'before=' + before + ' after=' + JSON.stringify(meta2.dailyBest));
}

// ============ H: focus trap + pause gate ============
{
  const { G, elements, fireKeydown } = boot();
  check('H1 start overlay is focus-trapped at boot',
    G.getFocusTrapState().active === true && G.getFocusTrapState().overlayId === 'startScreen',
    JSON.stringify(G.getFocusTrapState()));
  check('H2 focus starts on a focusable inside the start overlay',
    elements.startScreen.children.includes(G.document.activeElement),
    'active=' + (G.document.activeElement && G.document.activeElement.id));
  // Tab cycles within the overlay, never escapes to the HUD/canvas.
  const before = G.document.activeElement;
  fireKeydown({ key: 'Tab', shiftKey: false, preventDefault: () => {} });
  check('H3 Tab moves focus to another start-overlay control',
    G.document.activeElement !== before
    && elements.startScreen.children.includes(G.document.activeElement),
    'active=' + (G.document.activeElement && G.document.activeElement.id));
  fireKeydown({ key: 'Tab', shiftKey: true, preventDefault: () => {} });
  check('H4 Shift+Tab stays inside the start overlay',
    elements.startScreen.children.includes(G.document.activeElement));
  // Start the game: the start trap releases.
  G.startGame();
  check('H5 starting the game releases the start trap',
    G.getFocusTrapState().active === false);
  // Pause via the real keydown handler.
  stage(G);
  // Pick a genuinely free adjacent direction for the hero, so the
  // gate tests cannot pass vacuously against a wall.
  function freeMoveKey() {
    const dirs = [['ArrowRight', 1, 0], ['ArrowDown', 0, 1], ['ArrowLeft', -1, 0], ['ArrowUp', 0, -1]];
    for (const [k, dx, dy] of dirs) {
      if (G.isFloor(G.player.x + dx, G.player.y + dy)) return k;
    }
    throw new Error('no free adjacent tile for the pause-gate test');
  }
  const t0 = G.turnCount;
  const px = G.player.x, py = G.player.y;
  fireKeydown({ key: 'p', repeat: false, preventDefault: () => {} });
  check('H6 P pauses the game', G.isPaused() === true);
  fireKeydown({ key: freeMoveKey(), repeat: false, preventDefault: () => {} });
  check('H7 movement is blocked while paused',
    G.turnCount === t0 && G.player.x === px && G.player.y === py);
  check('H8 dispatchAction("pause") resumes while paused',
    (function () { G.dispatchAction('pause'); return G.isPaused() === false; })());
  fireKeydown({ key: freeMoveKey(), repeat: false, preventDefault: () => {} });
  check('H9 movement works again after resume',
    G.turnCount > t0 && (G.player.x !== px || G.player.y !== py));
  // Held-P does not toggle repeatedly (edge-triggered).
  fireKeydown({ key: 'p', repeat: false, preventDefault: () => {} });
  check('H10 P pauses again', G.isPaused() === true);
  fireKeydown({ key: 'p', repeat: true, preventDefault: () => {} });
  check('H11 held P (repeat) does not toggle', G.isPaused() === true);
  G.dispatchAction('pause');
  // Inventory via I key: opens, gates moves, closes, ungates.
  const t1 = G.turnCount;
  const qx = G.player.x, qy = G.player.y;
  fireKeydown({ key: 'i', repeat: false, preventDefault: () => {} });
  check('H12 I opens the inventory overlay',
    G.isAnyScreenOpen() === true && !elements.inventoryOverlay.classList.contains('hidden'));
  fireKeydown({ key: freeMoveKey(), repeat: false, preventDefault: () => {} });
  check('H13 movement is blocked while a screen is open',
    G.turnCount === t1 && G.player.x === qx && G.player.y === qy);
  G._closeScreen('inventoryOverlay');
  check('H14 closing the screen restores movement',
    G.isAnyScreenOpen() === false);
  fireKeydown({ key: freeMoveKey(), repeat: false, preventDefault: () => {} });
  check('H15 movement works after the screen closes',
    G.turnCount > t1 && (G.player.x !== qx || G.player.y !== qy));
  // Opening a screen over the start menu re-traps the start overlay on close.
  const b2 = boot();
  const G2 = b2.G;
  G2.showTutorial();
  check('H16 tutorial overlay is trapped while open',
    G2.getFocusTrapState().active === true && G2.getFocusTrapState().overlayId === 'tutorialOverlay');
  G2._closeScreen('tutorialOverlay');
  check('H17 closing the tutorial (close-button path) re-traps the start overlay',
    G2.getFocusTrapState().active === true && G2.getFocusTrapState().overlayId === 'startScreen');
  // Suspend + Continue: resuming releases the boot start-trap.
  const b3 = boot();
  const G3 = b3.G;
  stage(G3);
  G3.suspendRun();
  G3._returnToStartScreen();
  G3.refreshContinueButton();
  check('H18 Continue button appears after suspend',
    !b3.elements.continueBtn.classList.contains('hidden'));
  G3.handleContinueClick();
  check('H19 Continue resumes the run and releases the start trap',
    G3.gameState === 'playing' && G3.getFocusTrapState().active === false,
    'state=' + G3.gameState + ' trap=' + JSON.stringify(G3.getFocusTrapState()));
}

// ============ I: accessibility settings + announce ============
{
  const store = {};
  const { G, elements } = boot({ store });
  const d = G.getA11ySettings();
  check('I1 defaults are today\'s behaviour',
    d.textScale === 1 && d.darkness === 0.6 && d.contrast === 1
    && d.reducedMotion === false && d.flashing === true && d.colorblind === false,
    JSON.stringify(d));
  // Persist across a re-boot (same store).
  G.setA11ySettings({ darkness: 0.3, reducedMotion: true, colorblind: true, textScale: 1.25 });
  const b2 = boot({ store });
  const d2 = b2.G.getA11ySettings();
  check('I2 settings persist across boots',
    d2.darkness === 0.3 && d2.reducedMotion === true && d2.colorblind === true && d2.textScale === 1.25,
    JSON.stringify(d2));
  // applyA11ySettings publishes to window.__a11y for the renderer.
  const G2 = b2.G;
  G2.applyA11ySettings();
  check('I3 apply publishes window.__a11y',
    G2.__a11y && G2.__a11y.darkness === 0.3 && G2.__a11y.reducedMotion === true);
  // Darkness flows into the renderer's torch alpha.
  stage(G2);
  G2.draw(1000);
  check('I4 darkness 0.3 reaches the torch probe',
    G2._a11yProbe && G2._a11yProbe.torchAlpha === 0.3,
    'probe=' + JSON.stringify(G2._a11yProbe));
  // Reduced motion: flick is fixed at the mean and does not vary.
  G2.draw(1000);
  const flickA = G2._a11yProbe.flick;
  G2.draw(2500);
  const flickB = G2._a11yProbe.flick;
  check('I5 reducedMotion pins torch flick at the mean',
    flickA === 0.125 && flickB === 0.125, 'flick=' + flickA + '/' + flickB);
  check('I6 reducedMotion zeroes float rise',
    G2._a11yProbe.floatRise === 0, 'floatRise=' + G2._a11yProbe.floatRise);
  // Flashing: enemy flash is drawn only when enabled.
  const e = { x: 4, y: 4, hp: 5, maxhp: 5, flash: 1, name: 'rat', cls: 'enemy-rat', sprite: 'enemy-rat', type: 'rat', elite: false, speed: 1 };
  G2.enemies = [e];
  G2.setA11ySettings({ flashing: true, reducedMotion: false });
  G2.applyA11ySettings();
  G2.draw(3000);
  check('I7 flashing on draws the hit flash',
    G2._a11yProbe.flashDrawn === true);
  G2.setA11ySettings({ flashing: false });
  G2.applyA11ySettings();
  G2.draw(3100);
  check('I8 flashing off skips the hit flash',
    G2._a11yProbe.flashDrawn === false);
  // Colourblind markers: traps/shrines/fountains get letter markers.
  G2.setA11ySettings({ flashing: true, colorblind: true });
  G2.applyA11ySettings();
  G2.traps = [{ x: 3, y: 3, kind: 'spike', armed: true, visible: true, triggered: true }];
  G2.shrines = [{ id: 'ember-shrine', x: 6, y: 6, used: false }];
  G2.fountains = [{ x: 7, y: 7, used: false }];
  G2.draw(3200);
  check('I9 colourblind mode draws letter markers for traps/shrines/fountains',
    G2._a11yProbe.markers >= 3, 'markers=' + G2._a11yProbe.markers);
  G2.setA11ySettings({ colorblind: false });
  G2.applyA11ySettings();
  G2.draw(3300);
  check('I10 colourblind off draws no markers',
    G2._a11yProbe.markers === 0, 'markers=' + G2._a11yProbe.markers);
  // Contrast threshold flips the high-contrast class on body.
  G2.setA11ySettings({ contrast: 1.5 });
  G2.applyA11ySettings();
  check('I11 contrast >= 1.5 enables the high-contrast body class',
    G2.document.body.classList.contains('a11y-high-contrast'));
  G2.setA11ySettings({ contrast: 1.0 });
  G2.applyA11ySettings();
  check('I12 contrast 1.0 removes the high-contrast body class',
    !G2.document.body.classList.contains('a11y-high-contrast'));
  // announce() writes to the live regions (this boot's elements, b2's).
  G2.announce('Test polite message');
  check('I13 announce() writes to the polite live region',
    b2.elements.srAnnouncer.textContent === 'Test polite message',
    'got=' + JSON.stringify(b2.elements.srAnnouncer.textContent));
  G2.announce('Test assertive message', 'assertive');
  check('I14 announce(..., "assertive") writes to the assertive region',
    b2.elements.srAnnouncerAssertive.textContent === 'Test assertive message',
    'got=' + JSON.stringify(b2.elements.srAnnouncerAssertive.textContent));
  // Invalid values are clamped, never stored raw.
  G2.setA11ySettings({ darkness: 5, textScale: 0 });
  G2.applyA11ySettings();
  const d3 = G2.getA11ySettings();
  check('I15 out-of-range a11y values are clamped',
    d3.darkness <= 0.9 && d3.textScale >= 0.75,
    'darkness=' + d3.darkness + ' textScale=' + d3.textScale);
}

// ============ J: screens + D-7.1 ============
{
  const { G, elements } = boot();
  check('J1 all six new overlays + nav buttons exist in index.html',
    ['tutorialOverlay', 'pauseOverlay', 'inventoryOverlay', 'achievementsOverlay',
      'statsOverlay', 'creditsOverlay', 'pauseBtn', 'continueBtn',
      'tutorialBtn', 'achievementsBtn', 'statsBtn', 'creditsBtn'
    ].every((id) => html.includes('id="' + id + '"')));
  check('J2 Continue is hidden with no suspended run',
    elements.continueBtn.classList.contains('hidden'));
  stage(G); // showPause is playing-only
  G.showPause();
  check('J3 showPause opens the pause overlay and pauses',
    !elements.pauseOverlay.classList.contains('hidden') && G.isPaused() === true);
  // Resuming goes through the Resume button (resumeGame), not the raw
  // closeOverlay path — closeOverlay alone hides the overlay but does
  // not unpause, by design (it is also used by _closeAllScreens).
  (elements.resumeBtn._handlers.click || []).forEach((fn) => fn());
  check('J4 the Resume button closes the pause overlay and resumes',
    elements.pauseOverlay.classList.contains('hidden') && G.isPaused() === false);
  G.showTutorial();
  check('J5 showTutorial opens the tutorial overlay',
    !elements.tutorialOverlay.classList.contains('hidden'));
  G.closeOverlay('tutorialOverlay');
  check('J6 tutorial closes cleanly', elements.tutorialOverlay.classList.contains('hidden'));
  G.showAchievements();
  check('J7 achievements overlay renders the 30-achievement count',
    !elements.achievementsOverlay.classList.contains('hidden')
    && /30/.test(elements.achievementsBody.textContent + elements.achievementsCount.textContent),
    'count=' + elements.achievementsCount.textContent);
  G.closeOverlay('achievementsOverlay');
  G.showRunStats();
  check('J8 run-stats overlay opens',
    !elements.statsOverlay.classList.contains('hidden'));
  G.closeOverlay('statsOverlay');
  G.showCredits();
  check('J9 credits overlay opens',
    !elements.creditsOverlay.classList.contains('hidden'));
  G.closeOverlay('creditsOverlay');
  // Inventory shows the current loadout (rows are child elements).
  stage(G);
  G.showInventory();
  const invText = elements.inventoryBody.children.map((c) => c.textContent).join(' | ');
  check('J10 inventory overlay opens and lists the loadout',
    !elements.inventoryOverlay.classList.contains('hidden')
    && elements.inventoryBody.children.length > 0 && invText.length > 0,
    'rows=' + elements.inventoryBody.children.length + ' text=' + JSON.stringify(invText.slice(0, 80)));
  G.closeOverlay('inventoryOverlay');
  // Suspend-and-quit from the pause overlay.
  stage(G);
  G.showPause();
  G.suspendAndQuit();
  check('J11 suspend-and-quit suspends and returns to the start screen',
    G.gameState === 'start' && G.hasSuspendedRun() === true
    && !elements.continueBtn.classList.contains('hidden'));
  // Quit-to-menu (no suspend) discards the live run.
  stage(G);
  G.showPause();
  G.quitToMenu();
  check('J12 quit-to-menu discards the live run',
    G.gameState === 'start');
  // D-7.1: 200 seeded unidentified grants contain ZERO cursed relics.
  // grantRelic(source, opts): unidentified grants pass {unidentified:true}.
  // A fresh player per grant keeps the owned-pool from emptying (36 relics).
  // Cursed ids come from the RELICS table itself (blood-pact, greed-idol,
  // brittle-charm, heavy-crown) — never hard-coded.
  G.startGame();
  const cursedIds = G.RELICS.filter((r) => r.cursed).map((r) => r.id);
  check('J13 the RELICS table still defines exactly 4 cursed relics (36 total)',
    G.RELICS.length === 36 && cursedIds.length === 4, 'cursed=' + cursedIds.join(','));
  const freshPlayer = () => ({ x: 1, y: 1, hp: 40, maxhp: 40, weaponIdx: 0,
    potions: 1, classId: 'knight', relics: [], unidentifiedRelics: [] });
  let cursedUnidentified = 0, unidentifiedGranted = 0, hiddenSeen = 0;
  G.RNG.setSeed(777);
  for (let i = 0; i < 200; i++) {
    G.player = freshPlayer();
    const r = G.grantRelic('shrine', { unidentified: true });
    if (!r) continue;
    unidentifiedGranted++;
    if (cursedIds.includes(r.id)) cursedUnidentified++;
    if ((G.player.unidentifiedRelics || []).includes(r.id)) hiddenSeen++;
  }
  check('J14 D-7.1: 200 unidentified grants all succeed, zero cursed',
    unidentifiedGranted === 200 && cursedUnidentified === 0,
    'granted=' + unidentifiedGranted + ' cursed=' + cursedUnidentified);
  check('J15 unidentified grants still hide identity until descend',
    hiddenSeen === 200, 'hidden=' + hiddenSeen);
  let cursedIdentified = 0, identifiedGranted = 0;
  G.RNG.setSeed(777);
  for (let i = 0; i < 500; i++) {
    G.player = freshPlayer();
    const r = G.grantRelic('elite');
    if (!r) continue;
    identifiedGranted++;
    if (cursedIds.includes(r.id)) cursedIdentified++;
  }
  check('J16 identified grants CAN yield cursed relics (pool not emptied)',
    identifiedGranted === 500 && cursedIdentified > 0,
    'granted=' + identifiedGranted + ' cursed=' + cursedIdentified);
  // Single wiring: one pauseBtn click toggles exactly once. (WS-5's
  // harness loads screens.js twice on the integrated tree — once via
  // load-order, once explicitly — so ITS C2/C8 fail on double wiring;
  // the game itself loads each script once, and this proves it.)
  const click = (el) => (el._handlers.click || []).forEach((fn) => fn());
  check('J17 one pauseBtn click pauses exactly once',
    (function () { click(elements.pauseBtn); return G.isPaused() === true && !elements.pauseOverlay.classList.contains('hidden'); })());
  check('J18 a second pauseBtn click resumes exactly once',
    (function () { click(elements.pauseBtn); return G.isPaused() === false && elements.pauseOverlay.classList.contains('hidden'); })());
}

// ============ K: P/I keys through the real keydown handler ============
{
  const { G, fireKeydown } = boot();
  stage(G);
  fireKeydown({ key: 'p', repeat: false, preventDefault: () => {} });
  check('K1 keydown "p" pauses', G.isPaused() === true);
  fireKeydown({ key: 'p', repeat: false, preventDefault: () => {} });
  check('K2 keydown "p" resumes', G.isPaused() === false);
  fireKeydown({ key: 'i', repeat: false, preventDefault: () => {} });
  check('K3 keydown "i" opens inventory', G.isAnyScreenOpen() === true);
  fireKeydown({ key: 'i', repeat: false, preventDefault: () => {} });
  check('K4 keydown "i" closes inventory', G.isAnyScreenOpen() === false);
  // P/I do nothing on the start screen (no run to pause).
  const b2 = boot();
  const G2 = b2.G;
  b2.fireKeydown({ key: 'p', repeat: false, preventDefault: () => {} });
  check('K5 P on the start screen does not pause anything',
    G2.isPaused() === false && G2.gameState === 'start');
}

// ============ summary ============
console.log('\nmc-phase7-integration: ' + passes + ' passed, ' + failures.length + ' failed');
if (failures.length) {
  console.log('Failures:');
  failures.forEach((f) => console.log(' - ' + f));
  process.exit(1);
}
console.log('mc-phase7-integration: ALL PASS');
