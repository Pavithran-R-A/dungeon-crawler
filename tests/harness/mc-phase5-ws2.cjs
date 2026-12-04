'use strict';
// THE MOSSY CRYPT — Phase 5 WS-2 harness (sprite engine + tiles).
//
// Proves, against the game script with sprites.js + sprites-tiles.js
// appended (load-order registration itself belongs to WS-5):
//   A. All 12 tile/prop sprite ids are registered, exactly once.
//   B. registerSprite throws on duplicate ids and non-functions;
//      spriteExists / spriteIds behave.
//   C. drawSprite draws every registered id at 10 px and 64 px without
//      throwing, issuing >= 1 ctx call, and returns true.
//   D. Unknown ids draw the magenta-square + white-X fallback without
//      throwing, and drawSprite returns false.
//   E. Determinism: same inputs (id, size, opts) produce identical ctx
//      call sequences; a different seed changes a floor tile.
//   F. The torch flame genuinely animates: t=0 vs t=500 differ, and
//      t=0 twice is identical.
//   G. Tile sprites use the real biome palette colours (floor/wall).
//   H. No emoji codepoints, no unseeded-random calls and no text
//      drawing in the two new source files.
//   I. The sprite files load and draw with NO document object at all
//      (no document access at load time; direct vector path needs none).
//   J. The optional atlas path is guarded: enabling it with the stub
//      document draws without throwing, and disabling restores direct
//      drawing. hash2 is deterministic.
//   K. The full game script still boots with the sprite files appended
//      (start screen, floor 1).
//
// Usage: node tests/harness/mc-phase5-ws2.cjs
// Exits 0 only if every check passes; prints PASS/FAIL counts.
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

const { loadOrder, gameScript } = require('./load-game.cjs');

function readRel(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
const spritesSrc = readRel('src/presentation/sprites.js');
const tilesSrc = readRel('src/presentation/sprites-tiles.js');
const biomesSrc = readRel('src/dungeon/biomes.js');
const fullScript = gameScript() + '\n// ---- src/presentation/sprites.js ----\n'
  + spritesSrc + '\n// ---- src/presentation/sprites-tiles.js ----\n' + tilesSrc;

// ============ vm boot (stub DOM/canvas/audio; cf. mc-phase3-ws1) ============
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
  };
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
function boot(code, preSeed) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const keyHandlers = [];
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { if (t === 'keydown') keyHandlers.push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null, addEventListener: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (preSeed) Object.assign(sandbox, preSeed);
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'mc-phase5-ws2' });
  sandbox.__elements = elements;
  sandbox.__keydown = (ev) => keyHandlers.forEach((fn) => fn(ev));
  return sandbox;
}

// ============ Recording ctx: every call and property set is logged ============
function safeArg(a) {
  if (typeof a === 'number') return Number.isInteger(a) ? String(a) : a.toFixed(4);
  if (typeof a === 'string') return JSON.stringify(a);
  if (typeof a === 'boolean' || a === null || a === undefined) return String(a);
  return '[object]';
}
function recordingCtx() {
  const calls = [];
  const ctx = new Proxy({}, {
    get(t, p) {
      if (p === '__calls') return calls;
      if (typeof p === 'string') {
        return (...a) => { calls.push(p + '(' + a.map(safeArg).join(',') + ')'); };
      }
      return undefined;
    },
    set(t, p, v) { calls.push('set ' + String(p) + '=' + safeArg(v)); return true; },
  });
  return ctx;
}

const TILE_IDS = [
  'tile-floor-mossy', 'tile-wall-mossy',
  'tile-floor-flooded', 'tile-wall-flooded',
  'tile-floor-ember', 'tile-wall-ember',
  'tile-floor-fungal', 'tile-wall-fungal',
  'tile-floor-bone', 'tile-wall-bone',
  'prop-stairs', 'prop-torch',
];
const BIOME_SHORT = ['mossy', 'flooded', 'ember', 'fungal', 'bone'];

// Syntax: both new files must parse standalone.
for (const [name, src] of [['sprites.js', spritesSrc], ['sprites-tiles.js', tilesSrc]]) {
  try { new Function(src); check('syntax: src/presentation/' + name, true); }
  catch (e) { check('syntax: src/presentation/' + name, false, e.message); }
}

const G = boot(fullScript);

// ============ A: registration ============
check('A exactly 12 sprites registered', G.spriteIds().length === 12,
  'got ' + G.spriteIds().length + ': ' + G.spriteIds().join(','));
for (const id of TILE_IDS) {
  check('A registered: ' + id, G.spriteExists(id));
}
check('A spriteExists is false for unknown ids',
  !G.spriteExists('tile-floor-nope') && !G.spriteExists('') && !G.spriteExists('prop-dragon'));

// ============ B: registerSprite guards ============
check('B registerSprite throws on duplicate id', (() => {
  try { G.registerSprite('prop-torch', function () {}); return false; }
  catch (e) { return /duplicate/.test(e.message); }
})());
check('B registerSprite throws on non-function', (() => {
  try { G.registerSprite('prop-new', 42); return false; }
  catch (e) { return /function/.test(e.message); }
})());
check('B registerSprite throws on empty / non-string id', (() => {
  let n = 0;
  try { G.registerSprite('', function () {}); } catch (e) { n++; }
  try { G.registerSprite(7, function () {}); } catch (e) { n++; }
  return n === 2;
})());

// ============ C: every id draws at 10 px and 64 px ============
let drawOk = true, drawDetail = '';
for (const id of TILE_IDS) {
  for (const size of [10, 64]) {
    const ctx = recordingCtx();
    let ret = false, threw = null;
    try {
      ret = G.drawSprite(ctx, id, 5, 7, size,
        { t: 250, flip: false, flash: false, tint: null, seed: 1234 });
    } catch (e) { threw = e; }
    if (threw || ret !== true || ctx.__calls.length < 1) {
      drawOk = false;
      drawDetail += id + '@' + size + ' threw=' + !!threw + ' ret=' + ret
        + ' calls=' + ctx.__calls.length + '; ';
    }
  }
}
check('C every id draws at 10 px and 64 px (>=1 ctx call, returns true)',
  drawOk, drawDetail || '12 ids x 2 sizes, all drew');
check('C drawSprite tolerates flip/flash/tint opts without throwing', (() => {
  const ctx = recordingCtx();
  try {
    G.drawSprite(ctx, 'prop-torch', 0, 0, 32,
      { t: 100, flip: true, flash: true, tint: '#ff0000', seed: 7 });
    G.drawSprite(ctx, 'tile-wall-ember', 0, 0, 32, {});
    G.drawSprite(ctx, 'tile-floor-bone', 0, 0, 32);
    return ctx.__calls.length > 0;
  } catch (e) { return false; }
})());
check('C drawSprite with null ctx returns false, does not throw', (() => {
  try { return G.drawSprite(null, 'prop-torch', 0, 0, 32) === false; }
  catch (e) { return false; }
})());

// ============ D: unknown-id fallback ============
check('D unknown id draws the fallback (magenta + white X) without throwing', (() => {
  const ctx = recordingCtx();
  let ret = null;
  try { ret = G.drawSprite(ctx, 'sprite-that-does-not-exist', 0, 0, 32, { seed: 1 }); }
  catch (e) { return false; }
  const calls = ctx.__calls.join('\n');
  return ret === false && calls.includes('"#ff00ff"') && calls.includes('"#ffffff"')
    && ctx.__calls.length >= 3;
})());

// ============ E: determinism ============
function drawCalls(id, size, opts) {
  const ctx = recordingCtx();
  G.drawSprite(ctx, id, 3, 4, size, opts);
  return ctx.__calls;
}
let detOk = true, detDetail = '';
for (const id of TILE_IDS) {
  const a = drawCalls(id, 32, { t: 123, seed: 99 });
  const b = drawCalls(id, 32, { t: 123, seed: 99 });
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    detOk = false; detDetail += id + ' differs across identical runs; ';
  }
}
check('E identical inputs produce identical ctx call sequences (all 12 ids)',
  detOk, detDetail || '12/12 deterministic');
check('E a different seed changes a floor tile (variation is real)', (() => {
  const a = drawCalls('tile-floor-mossy', 32, { t: 0, seed: 1 });
  const b = drawCalls('tile-floor-mossy', 32, { t: 0, seed: 2 });
  return JSON.stringify(a) !== JSON.stringify(b);
})());
check('E a different seed changes a wall tile', (() => {
  const a = drawCalls('tile-wall-fungal', 32, { t: 0, seed: 5 });
  const b = drawCalls('tile-wall-fungal', 32, { t: 0, seed: 6 });
  return JSON.stringify(a) !== JSON.stringify(b);
})());

// ============ F: torch animation ============
check('F torch flame differs between t=0 and t=500 (animation is real)', (() => {
  const a = drawCalls('prop-torch', 32, { t: 0, seed: 0 });
  const b = drawCalls('prop-torch', 32, { t: 500, seed: 0 });
  return JSON.stringify(a) !== JSON.stringify(b);
})());
check('F torch flame is identical for the same t twice', (() => {
  const a = drawCalls('prop-torch', 32, { t: 500, seed: 0 });
  const b = drawCalls('prop-torch', 32, { t: 500, seed: 0 });
  return JSON.stringify(a) === JSON.stringify(b);
})());

// ============ G: real biome palette colours ============
let palOk = true, palDetail = '';
for (const short of BIOME_SHORT) {
  const pal = G.getBiomeForFloor(
    { mossy: 1, flooded: 6, ember: 11, fungal: 16, bone: 21 }[short]).palette;
  const floorCalls = drawCalls('tile-floor-' + short, 32, { t: 0, seed: 3 }).join('\n');
  const wallCalls = drawCalls('tile-wall-' + short, 32, { t: 0, seed: 3 }).join('\n');
  const floorHit = floorCalls.includes('"' + pal.floor + '"')
    || floorCalls.includes('"' + pal.floorAlt + '"');
  const wallHit = wallCalls.includes('"' + pal.wall + '"');
  const accentHit = floorCalls.includes('"' + pal.accent + '"')
    && wallCalls.includes('"' + pal.accent + '"');
  if (!floorHit || !wallHit || !accentHit) {
    palOk = false;
    palDetail += short + ' floor=' + floorHit + ' wall=' + wallHit + ' accent=' + accentHit + '; ';
  }
}
check('G tile sprites use the live biome palette (floor/wall/accent per biome)',
  palOk, palDetail || '5/5 biomes match getBiomeForFloor() palettes');
check('G wall tiles are darker than floor tiles (wall != floor base)', (() => {
  for (const short of BIOME_SHORT) {
    const pal = G.getBiomeForFloor(
      { mossy: 1, flooded: 6, ember: 11, fungal: 16, bone: 21 }[short]).palette;
    if (pal.wall === pal.floor) return false;
  }
  return true;
})());

// ============ H: source hygiene (emoji / randomness / text) ============
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{2300}-\u{23FF}]/u;
check('H no emoji codepoints in src/presentation/sprites.js',
  !EMOJI_RE.test(spritesSrc));
check('H no emoji codepoints in src/presentation/sprites-tiles.js',
  !EMOJI_RE.test(tilesSrc));
check('H no unseeded-random calls in src/presentation/sprites.js',
  !spritesSrc.includes('Math.random'));
check('H no unseeded-random calls in src/presentation/sprites-tiles.js',
  !tilesSrc.includes('Math.random'));
check('H no text drawing in src/presentation/sprites.js',
  !spritesSrc.includes('fillText'));
check('H no text drawing in src/presentation/sprites-tiles.js',
  !tilesSrc.includes('fillText'));
check('H sprite files contain no document access at load time (see I)', true);

// ============ I: no document needed ============
check('I sprite files load + draw with no document object in scope', (() => {
  try {
    const sandbox = { console, Math, JSON, parseInt, parseFloat, isNaN, isFinite };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(spritesSrc + '\n' + tilesSrc, sandbox, { filename: 'no-document' });
    const ctx = recordingCtx();
    const ok = sandbox.drawSprite(ctx, 'prop-stairs', 0, 0, 16, { t: 0, seed: 4 })
      && sandbox.drawSprite(ctx, 'tile-floor-ember', 0, 0, 16, { t: 0, seed: 4 })
      && ctx.__calls.length > 0;
    return ok && sandbox.spriteIds().length === 12;
  } catch (e) {
    console.log('  (I error: ' + e.message + ')');
    return false;
  }
})());

// ============ J: atlas guard + hash2 ============
check('J hash2 is deterministic and returns a 32-bit unsigned int', (() => {
  const a = G.hash2(3, 4), b = G.hash2(3, 4);
  return a === b && Number.isInteger(a) && a >= 0 && a <= 4294967295
    && G.hash2(3, 4) !== G.hash2(4, 3) && G.hash2(0, 0) !== G.hash2(0, 1);
})());
check('J atlas is off by default (direct vector path)', G.spriteAtlasEnabled() === false);
check('J enabling the atlas with the stub document draws without throwing', (() => {
  try {
    G.enableSpriteAtlas();
    const ctx = recordingCtx();
    const ok = G.drawSprite(ctx, 'tile-floor-mossy', 0, 0, 32, { t: 0, seed: 9 })
      && ctx.__calls.length > 0;
    const ctx2 = recordingCtx();
    G.drawSprite(ctx2, 'prop-torch', 0, 0, 32, { t: 0, seed: 0 });
    const ctx3 = recordingCtx();
    G.drawSprite(ctx3, 'prop-torch', 0, 0, 32, { t: 0, seed: 0 });
    const det = JSON.stringify(ctx2.__calls) === JSON.stringify(ctx3.__calls);
    G.disableSpriteAtlas();
    return ok && det && G.spriteAtlasEnabled() === false;
  } catch (e) {
    console.log('  (J error: ' + e.message + ')');
    try { G.disableSpriteAtlas(); } catch (e2) { /* already off */ }
    return false;
  }
})());
check('J after disabling the atlas, drawing is direct again', (() => {
  const ctx = recordingCtx();
  G.drawSprite(ctx, 'tile-floor-bone', 0, 0, 32, { t: 0, seed: 1 });
  // Direct path issues fillRect/fill calls; the atlas path would only
  // issue a single drawImage for the sprite body.
  return ctx.__calls.some((c) => c.indexOf('fillRect(') === 0);
})());

// ============ K: game still boots with the sprite files appended ============
check('K full script + sprites boots: start screen, floor 1, validates',
  G.gameState === 'start' && G.floorNum === 1
  && (G.validateFloor() === true || (G.validateFloor() && G.validateFloor().ok)));

console.log(failures.length
  ? '\nWS-2 FAILING: ' + failures.length + ' — ' + failures.join(', ') + ' (' + passes + ' passed)'
  : '\nALL WS-2 CHECKS PASS (' + passes + ' passed, 0 failed)');
process.exit(failures.length ? 1 : 0);
