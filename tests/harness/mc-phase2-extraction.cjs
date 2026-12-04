'use strict';
// THE MOSSY CRYPT — Phase 2 extraction regression harness.
//
// Proves the modular extraction (src/ modules, Phase 2) is behavior-
// preserving, in two independent ways:
//
//  STRUCTURAL — the 13 modules contain exactly the original inline
//    script's code (multiset-equal, modulo blank lines, per-module
//    "use strict" directives and header comments); index.html loads
//    exactly those modules in load-order.json order with no inline
//    game script left; scripts/stage-win32.js stages src/ for packaging.
//  BEHAVIORAL — the OLD inline script (git show c01e2a1:app/index.html)
//    and the NEW concatenated modules are booted in two identical vm
//    sandboxes, driven with the same seed + the same fixed action
//    policy for 300 steps, and their canonical state snapshots must be
//    identical at every checkpoint.
//
// PHASE 3 STATUS (docs/release/PHASE3-INTEGRATION.md): the S3 union
// check and the E old-vs-new equivalence are SUPERSEDED — Phase 3
// intentionally changes behavior (25 floors, 24 weapons, classes,
// difficulty scaling, new enemies/bosses/features), so the modules no
// longer contain exactly the c01e2a1 script lines and the new game no
// longer snapshots identically to the old one. Those two sections SKIP
// when load-order.json lists more than the 13 Phase 2 modules. What
// still runs and must stay green: S1 (load order complete, 24 modules),
// S2 (index.html tags match load order, no inline script), S4
// (packaging stages src/), S5 (every module parses). Phase 3 behavior
// is proven by tests/harness/mc-phase3-integration.cjs instead.
//
// Usage: node tests/harness/mc-phase2-extraction.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const BASE_COMMIT = 'c01e2a1'; // Phase 1 COMPLETE baseline

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

// ============ S1: load order is complete and every module exists ============
const order = loadOrder();
check('S1a load-order.json lists 33 modules', order.length === 33, 'got ' + order.length); // Phase 5: +4 sprite modules (sprites, sprites-tiles, sprites-entities, sprites-items)
check('S1b load-order.json has no duplicates', new Set(order).size === order.length);
check('S1c every module path starts with src/', order.every((m) => m.startsWith('src/')));
const missing = order.filter((m) => !fs.existsSync(path.join(ROOT, m)));
check('S1d every listed module file exists', missing.length === 0, missing.join(','));

// ============ S2: index.html loads exactly those modules, no inline script ============
const tags = [...html.matchAll(/<script\s+src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const expectedTags = order.map((m) => '../' + m);
check('S2a index.html has exactly 24 <script src> tags in load order',
  JSON.stringify(tags) === JSON.stringify(expectedTags),
  'tags=' + JSON.stringify(tags));
check('S2b no inline <script> (without src) remains in index.html',
  !/<script(?!\s+src)[^>]*>[\s\S]*?<\/script>/.test(html) && !/<script>/.test(html));

// ============ S3: union check — modules contain exactly the old script ============
// Documented exception: the Phase 2 keyboard-start fix (see
// docs/release/PHASE2-SPLIT-MAP.md "Known intentional deviation"). The
// old handler's early return + preventDefault made Enter/Space unable to
// start the game from the keyboard. Exactly these 5 old lines were
// removed, and exactly the 8-line "G14 (Phase 2 fix)" comment was added;
// everything else must still match the original script exactly.
let oldHtml;
try {
  oldHtml = execSync('git show ' + BASE_COMMIT + ':app/index.html', { cwd: ROOT, encoding: 'utf8' });
} catch (e) {
  console.log('FAIL | S3 old script unreadable via git show ' + BASE_COMMIT + ':app/index.html — ' + e.message);
  failures.push('S3 git show baseline');
}
const DEVIATION_OLD = [
  '    // G14: if focus is on the start/again button itself, let the button\'s',
  '    // own click start the game — otherwise Enter/Space would dispatch',
  '    // start twice (the dispatcher\'s menu gate already ignores the second',
  '    // call once playing, but returning here keeps the intent explicit).',
  '    if(ev.target && (ev.target.id === "startBtn" || ev.target.id === "againBtn")) return;',
];
if (oldHtml && order.length === 13) {
  const oldScript = oldHtml.match(/<script>([\s\S]*)<\/script>/)[1];
  const strip = (lines) => lines.map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim() !== '' && l.trim() !== '"use strict";');
  let origLines = strip(oldScript.split('\n'));
  // Remove exactly one occurrence of each documented deviation line.
  let removedOld = 0;
  for (const dev of DEVIATION_OLD) {
    const i = origLines.indexOf(dev);
    if (i !== -1) { origLines.splice(i, 1); removedOld++; }
  }
  check('S3a documented Phase 2 fix lines removed from the old side (5)',
    removedOld === DEVIATION_OLD.length, 'removed ' + removedOld);
  const bodies = order.map((rel) => {
    let src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    src = src.replace(/^\/\*[\s\S]*?\*\//, ''); // header comment block
    src = src.split('\n').filter((l) => !/^\/\* ---- app\/index\.html lines \d+-\d+ .* ---- \*\/$/.test(l.trim())).join('\n');
    return src;
  });
  let newLines = strip(bodies.join('\n').split('\n'));
  // Remove the replacement fix comment block from the new side.
  let droppedNew = 0, inFix = false;
  newLines = newLines.filter((l) => {
    if (l.trim().startsWith('// G14 (Phase 2 fix):')) inFix = true;
    if (inFix) {
      droppedNew++;
      if (l.includes('gate ignores the second start once playing.')) inFix = false;
      return false;
    }
    return true;
  });
  check('S3b documented Phase 2 fix comment removed from the new side (8)',
    droppedNew === 8, 'dropped ' + droppedNew);
  const sorted = (arr) => [...arr].sort();
  const same = JSON.stringify(sorted(origLines)) === JSON.stringify(sorted(newLines));
  check('S3c module bodies contain exactly the original script lines (multiset-equal, fix lines excepted)',
    same, 'orig=' + origLines.length + ' new=' + newLines.length);
  const inputJs = fs.readFileSync(path.join(ROOT, 'src', 'platform', 'input.js'), 'utf8');
  check('S3d fix present in input.js, old early return gone',
    inputJs.includes('// G14 (Phase 2 fix):')
    && !inputJs.includes('if(ev.target && (ev.target.id === "startBtn"'));
} else if (order.length !== 13) {
  // Phase 3 supersede: the modules intentionally contain new/changed
  // lines (25 floors, classes, relics, features) — the union with the
  // c01e2a1 inline script cannot and should not hold any more.
  console.log('SKIP | S3 union check superseded by Phase 3 (see docs/release/PHASE3-INTEGRATION.md)');
}

// ============ S4: packaging stages src/ ============
const stageJs = fs.readFileSync(path.join(ROOT, 'scripts', 'stage-win32.js'), 'utf8');
check('S4 stage-win32.js copies src/ into the packaged app',
  /cpSync\(path\.join\(PROJECT, 'src'\)/.test(stageJs));

// ============ S5: every module compiles standalone ============
for (const rel of order) {
  try {
    new Function(fs.readFileSync(path.join(ROOT, rel), 'utf8')); // syntax check only, never runs
    check('S5 syntax: ' + rel, true);
  } catch (e) {
    check('S5 syntax: ' + rel, false, e.message);
  }
}

// ============ Behavioral equivalence: old script vs new modules ============
// Minimal faithful copy of the mc-baseline.cjs vm boot (stub DOM/canvas/audio).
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
function boot(code) {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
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
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'extraction-equivalence' });
  return sandbox;
}
function snapshot(G) {
  const sortBy = (arr, key) => [...arr].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions, weaponIdx: G.player.weaponIdx },
    gold: G.gold, kills: G.kills,
    enemies: sortBy(G.enemies, (e) => e.type + e.x + ',' + e.y).map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, telegraph: !!e.telegraph })),
    items: sortBy(G.items, (i) => i.kind + i.x + ',' + i.y).map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    grid: G.grid.map((row) => row.join('')).join('/'),
    messages: [...G.messages],
    floats: G.floats.map((f) => ({ x: f.x, y: f.y, t: f.text })),
    tile: G.tile, lastGenAttempts: G.lastGenAttempts,
    genPotionsPlaced: G.genPotionsPlaced, totalPotionsDrunk: G.totalPotionsDrunk,
  });
}
// Fixed deterministic policy: drink when hurt and able, else step toward
// the first open direction in fixed order (right, down, left, up).
// tryMove handles bump-attacks, pickups and descending — all deterministic.
function drive(G, steps) {
  const snaps = {};
  for (let s = 1; s <= steps; s++) {
    if (G.gameState === 'playing') {
      if (G.player.hp < 20 && G.player.potions > 0) {
        G.dispatchAction('drink');
      } else {
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const nx = G.player.x + dx, ny = G.player.y + dy;
          if (G.isFloor(nx, ny)) { G.dispatchAction('move', { dx, dy }); break; }
        }
      }
    }
    if (s === 50 || s === 100 || s === 200 || s === 300) snaps['step' + s] = snapshot(G);
  }
  return snaps;
}

if (oldHtml && order.length === 13) {
  const oldScript = oldHtml.match(/<script>([\s\S]*)<\/script>/)[1];
  for (const seed of [1234567, 987654321]) {
    const A = boot(oldScript);
    const B = boot(script);
    for (const G of [A, B]) {
      G.dispatchAction('start'); // resetRun (random seed) — overridden next line
      G.RNG.setSeed(seed);
      G.genFloor(); // deterministic floor from the fixed seed
    }
    const snapsA = drive(A, 300);
    const snapsB = drive(B, 300);
    for (const k of ['step50', 'step100', 'step200', 'step300']) {
      check('E seed=' + seed + ' ' + k + ' identical (old vs new)',
        snapsA[k] === snapsB[k],
        snapsA[k] === snapsB[k] ? '' : 'OLD=' + snapsA[k].slice(0, 200) + ' NEW=' + snapsB[k].slice(0, 200));
    }
  }
} else if (order.length !== 13) {
  // Phase 3 supersede: the new game intentionally behaves differently
  // from c01e2a1 (25 floors, classes, difficulty, new enemies) — the
  // old-vs-new snapshot identity cannot hold. Determinism of the new
  // game is proven by tests/harness/mc-phase3-integration.cjs instead.
  console.log('SKIP | E old-vs-new equivalence superseded by Phase 3 (see docs/release/PHASE3-INTEGRATION.md)');
}

console.log(failures.length ? '\nPHASE 2 EXTRACTION FAILING: ' + failures.length + ' — ' + failures.join(', ') : '\nALL PHASE 2 EXTRACTION CHECKS PASS');
process.exit(failures.length ? 1 : 0);
