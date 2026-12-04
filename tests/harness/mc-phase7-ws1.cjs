'use strict';
// THE MOSSY CRYPT — Phase 7 WS-1 harness (F4 + F5).
//
//   F4: start overlay taller than an 800px viewport, title clipped.
//       Fix is CSS-only in app/index.html: .overlay gets
//       overflow-y:auto; .card gets max-height:calc(100dvh - 32px) +
//       overflow-y:auto; start-card content compacts under a
//       @media (max-height:800px) query.
//   F5: floating combat text overlaps. Fix is renderer.js float block
//       only: floats on the same tile get lane x-offsets spread across
//       the tile (lane = index among same-tile live floats);
//       concurrent floats on one tile are capped at 4, the oldest
//       expiring early instead of stacking.
//
// Proves, in the real game script (vm sandbox, load-game.cjs pattern
// from mc-phase6-integration.cjs):
//   A. The F4 CSS rules exist in app/index.html (overlay scroll,
//      card max-height + scroll, compact media query, 320px fit).
//   B. Float lanes: several floats spawned on the same tile in one
//      frame draw at distinct positions, spread across the tile.
//   C. Float cap: at most 4 live floats per tile; the oldest expire
//      early; the cap is per-tile, not global.
//   D. No regression in float lifetime / G12 real-time decay / colour /
//      rise: a lone float still lives 1s of real time and rises.
//
// Usage: node tests/harness/mc-phase7-ws1.cjs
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

// ---------- recording canvas stub ----------
// Records every fillText call (text + position) so the harness can
// prove where each float was actually drawn. strokeText is recorded
// too, but the checks use fillText only (one record per float).
const gradStub = { addColorStop: () => {} };
const textCalls = [];
function makeCtxStub() {
  return new Proxy({}, {
    get: (t, p) => {
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
      if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'fillText') return (text, x, y) => { textCalls.push({ text: String(text), x, y }); };
      if (p === 'strokeText') return () => undefined;
      if (typeof p === 'string') return (...a) => undefined;
      return undefined;
    },
    set: () => true,
  });
}

function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90, value: '',
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : makeCtxStub()),
    setAttribute: (k, v) => { el['attr:' + k] = v; },
    getAttribute: (k) => el['attr:' + k],
    querySelector: () => null,
    focus: () => {},
  };
  return el;
}

function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
    'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut',
    'seedInput', 'dailyBtn', 'dailyInfo', 'buildSummaryLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  elements.volMaster.value = '80'; elements.volMusic.value = '70';
  elements.volAmbience.value = '60'; elements.volSfx.value = '90';

  const store = (opts.store) || {};
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };

  const docHandlers = {};
  const winHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
  };
  const liveIntervals = new Set();
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout,
    setInterval: (fn, ms, ...rest) => {
      const id = setInterval(fn, ms, ...rest);
      liveIntervals.add(id);
      return id;
    },
    clearInterval: (id) => { liveIntervals.delete(id); clearInterval(id); },
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    localStorage: lsStub,
    addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: FakeAudioContext,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase7-ws1' });
  return { G: sandbox, elements, docHandlers, winHandlers, liveIntervals, store };
}

// Stage a clean floor-1 run with an empty board.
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
  G.resize();
}

// Positions at which the given float texts were fillText-drawn.
function floatDraws(texts) {
  const want = new Set(texts);
  return textCalls.filter((c) => want.has(c.text));
}
const samePos = (a, b) => a.x === b.x && a.y === b.y;
function allDistinct(draws) {
  for (let i = 0; i < draws.length; i++) {
    for (let j = i + 1; j < draws.length; j++) {
      if (samePos(draws[i], draws[j])) return false;
    }
  }
  return true;
}

// ============ A: F4 CSS rules in app/index.html ============
{
  const style = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
  const overlayRule = (style.match(/\.overlay\{[^}]*\}/) || [''])[0];
  const cardRule = (style.match(/\.card\{[^}]*\}/) || [''])[0];
  const mediaBlock = (style.match(/@media \(max-height:800px\)\{[\s\S]*?\n  \}/) || [''])[0];

  check('A1 .overlay has overflow-y:auto (scrolls when content exceeds the viewport)',
    /overflow-y\s*:\s*auto/.test(overlayRule), overlayRule);
  check('A2 .card has max-height:calc(100dvh - 32px)',
    /max-height\s*:\s*calc\(100dvh - 32px\)/.test(cardRule), cardRule);
  check('A3 .card has overflow-y:auto (card scrolls instead of clipping)',
    /overflow-y\s*:\s*auto/.test(cardRule), cardRule);
  check('A4 @media (max-height:800px) compacts the start card (smaller h1 + tighter padding)',
    mediaBlock.length > 0
    && /#startScreen \.card\{[^}]*padding\s*:\s*16px 20px/.test(mediaBlock)
    && /#startScreen \.card h1\{[^}]*font-size\s*:\s*24px/.test(mediaBlock),
    'media block ' + (mediaBlock.length ? 'found' : 'MISSING'));
  check('A5 compact h1 (24px) is smaller than the base h1 (30px)',
    /\.card h1\{[^}]*font-size\s*:\s*30px/.test(style)
    && /#startScreen \.card h1\{[^}]*font-size\s*:\s*24px/.test(style));
  check('A6 .card still fits a 320px viewport (width:100%, max-width:520px, border-box)',
    /width\s*:\s*100%/.test(cardRule) && /max-width\s*:\s*520px/.test(cardRule)
    && /\*\{[^}]*box-sizing\s*:\s*border-box/.test(style));
  // Guard: the F4 edit must not have touched the script tags (integration
  // only) or the float lifetime / G12 decay in renderer.js.
  const order = loadOrder();
  const tags = [...html.matchAll(/<script[^>]*src="([^"]+)"[^>]*>/g)]
    .map((m) => m[1].replace(/^\.\.\//, ''));
  check('A7 index.html script tags still mirror load-order (37 modules, untouched)',
    tags.length === order.length && order.every((m, i) => tags[i] === m),
    'tags ' + tags.length + ' vs modules ' + order.length);
  const renderer = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'renderer.js'), 'utf8');
  check('A8 G12 real-time decay untouched (f.life -= dtMs / 1000)',
    /f\.life -= dtMs \/ 1000/.test(renderer));
}

// ============ B: float lanes — same tile, same frame, distinct positions ============
{
  const { G } = boot();
  stage(G);
  textCalls.length = 0;
  G.addFloat(5, 5, 'LANE-A', '#ffd166');
  G.addFloat(5, 5, 'LANE-B', '#ffd166');
  G.addFloat(5, 5, 'LANE-C', '#ffd166');
  G.draw(0);
  const draws = floatDraws(['LANE-A', 'LANE-B', 'LANE-C']);
  check('B1 three same-tile floats are all drawn (one fillText each)',
    draws.length === 3, 'drawn ' + draws.length);
  check('B2 no two live floats share the same draw position',
    draws.length === 3 && allDistinct(draws),
    JSON.stringify(draws));
  const xs = draws.map((d) => d.x);
  check('B3 lanes spread across the tile (distinct x offsets)',
    new Set(xs).size === 3, 'x ' + xs.join(','));
  const tileCenter = G.offX + 5 * G.tile + G.tile / 2;
  check('B4 every lane stays inside its tile (|x - centre| < tile/2)',
    draws.every((d) => Math.abs(d.x - tileCenter) < G.tile / 2),
    'centre ' + tileCenter + ', tile ' + G.tile + ', x ' + xs.join(','));
  check('B5 same-tile floats in the SAME frame share one y (rise is life-based) but differ in x',
    draws.length === 3 && draws[0].y === draws[1].y && draws[1].y === draws[2].y,
    'y ' + draws.map((d) => d.y).join(','));
}

// ============ C: float cap — oldest expire early, per tile ============
{
  const { G } = boot();
  stage(G);
  textCalls.length = 0;
  for (let i = 1; i <= 6; i++) G.addFloat(5, 5, 'CAP-' + i, '#ffd166');
  G.draw(0);
  check('C1 six floats on one tile are capped to 4 live floats',
    G.floats.length === 4, 'live ' + G.floats.length);
  const survivors = G.floats.map((f) => f.text).sort().join(',');
  check('C2 the OLDEST floats expire early (newest 4 survive)',
    survivors === 'CAP-3,CAP-4,CAP-5,CAP-6', 'survivors ' + survivors);
  const draws = floatDraws(['CAP-3', 'CAP-4', 'CAP-5', 'CAP-6']);
  check('C3 the 4 surviving floats draw at distinct positions',
    draws.length === 4 && allDistinct(draws),
    'drawn ' + draws.length + ' ' + JSON.stringify(draws));
  // Cap is per-tile: 4 on tile A + 4 on tile B all survive.
  const b2 = boot();
  stage(b2.G);
  textCalls.length = 0;
  for (let i = 1; i <= 4; i++) b2.G.addFloat(5, 5, 'TA-' + i, '#ffd166');
  for (let i = 1; i <= 4; i++) b2.G.addFloat(7, 7, 'TB-' + i, '#ffd166');
  b2.G.draw(0);
  check('C4 cap is per-tile: 4 + 4 on two tiles all survive',
    b2.G.floats.length === 8, 'live ' + b2.G.floats.length);
  const draws2 = floatDraws(['TA-1', 'TA-2', 'TA-3', 'TA-4', 'TB-1', 'TB-2', 'TB-3', 'TB-4']);
  check('C5 all 8 floats across two tiles draw at distinct positions',
    draws2.length === 8 && allDistinct(draws2), 'drawn ' + draws2.length);
}

// ============ D: lifetime / decay / colour / rise — no regression ============
{
  const { G } = boot();
  stage(G);
  textCalls.length = 0;
  G.addFloat(5, 5, 'LIFE-1', '#ffd166');
  G.draw(0);
  check('D1 float spawns with life 1 and keeps its colour',
    G.floats.length === 1 && G.floats[0].life === 1 && G.floats[0].color === '#ffd166',
    'life ' + (G.floats[0] && G.floats[0].life));
  const y0 = (floatDraws(['LIFE-1'])[0] || {}).y;
  // Five 100ms frames = 500ms of real time (G12 clamp is 100ms/frame).
  for (let t = 100; t <= 500; t += 100) G.draw(t);
  check('D2 after 500ms of real time the float has ~half its life left',
    G.floats.length === 1 && Math.abs(G.floats[0].life - 0.5) < 0.01,
    'life ' + (G.floats[0] && G.floats[0].life));
  textCalls.length = 0;
  G.draw(600);
  const yMid = (floatDraws(['LIFE-1'])[0] || {}).y;
  check('D3 the float still rises as it decays (drawn y moves up)',
    typeof y0 === 'number' && typeof yMid === 'number' && yMid < y0,
    'y ' + y0 + ' -> ' + yMid);
  // Six more 100ms frames: 1100ms total, past the 1s lifetime.
  for (let t = 700; t <= 1100; t += 100) G.draw(t);
  G.draw(1200); // one extra frame filters the expired float
  check('D4 after >1s of real time the float is gone (1s lifetime kept)',
    G.floats.length === 0, 'live ' + G.floats.length);
  // A lone float on an uncrowded tile is never capped away mid-life.
  const b2 = boot();
  stage(b2.G);
  b2.G.addFloat(3, 3, 'SOLO', '#8be08b');
  b2.G.draw(0);
  b2.G.draw(100);
  check('D5 a lone float survives uncapped at 100ms (life ~0.9)',
    b2.G.floats.length === 1 && Math.abs(b2.G.floats[0].life - 0.9) < 0.01,
    'life ' + (b2.G.floats[0] && b2.G.floats[0].life));
}

// ============ summary ============
console.log(failures.length
  ? '\nPHASE 7 WS-1 FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 7 WS-1 CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);
