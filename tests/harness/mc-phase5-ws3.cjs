'use strict';
// THE MOSSY CRYPT — Phase 5 WS-3 harness (entity sprites).
//
// Proves, against src/presentation/sprites-entities.js loaded standalone
// in a vm sandbox (sprites.js / registerSprite do NOT exist in this
// worktree yet, so a stub registerSprite is supplied):
//   A. Every expected sprite id is registered (via the stub) and exposed
//      on the ENTITY_SPRITES global: 4 classes, 20 enemies, 4 bosses,
//      fx-elite-star = 29 ids.
//   B. Every sprite draws at s=32 and at s=10 without throwing and
//      issues >= 5 recorded ctx calls.
//   C. Determinism: the same sprite at the same size issues the
//      identical call sequence twice.
//   D. DISTINCTNESS: with colour arguments stripped, the recorded call
//      sequence differs between every pair of the 20 enemy sprites,
//      between every pair of the 4 class sprites, between each boss and
//      every ordinary enemy, and across all 29 sprites — real proof the
//      sprites are distinct silhouettes, not recolourings.
//   E. Colour budget: each sprite uses at most 4 distinct colours
//      (3 fills + the dark outline).
//   F. Static source bans: no emoji codepoints, no text-drawing call,
//      no unseeded-randomness call, no DOM access anywhere in the file.
//   G. The file parses standalone and the registerSprite guard fires
//      only when registerSprite is a function (second boot without the
//      stub still exposes ENTITY_SPRITES and does not throw).
//   H. Every drawn point stays inside the 0..s box at s=32 (no
//      clipping, no off-tile bleed).
//
// Usage: node tests/harness/mc-phase5-ws3.cjs
// Exits 0 only if every check passes; prints PASS/FAIL counts.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SPRITE_FILE = 'src/presentation/sprites-entities.js';

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const src = fs.readFileSync(path.join(ROOT, SPRITE_FILE), 'utf8');

const EXPECTED_IDS = [
  'player-knight', 'player-rogue', 'player-acolyte', 'player-ranger',
  'enemy-skeleton', 'enemy-bat', 'enemy-slime', 'enemy-king',
  'enemy-archer', 'enemy-charger', 'enemy-broodslime', 'enemy-mite',
  'enemy-acolyte', 'enemy-molefiend', 'enemy-wisp', 'enemy-aegis',
  'enemy-rat', 'enemy-wraith', 'enemy-ogre', 'enemy-thief',
  'enemy-cultist', 'enemy-sporefiend', 'enemy-guardian', 'enemy-imp',
  'boss-duchess', 'boss-matriarch', 'boss-sporemother', 'boss-sovereign',
  'fx-elite-star',
];
const ENEMY_IDS = EXPECTED_IDS.filter((id) => id.startsWith('enemy-'));
const CLASS_IDS = EXPECTED_IDS.filter((id) => id.startsWith('player-'));
const BOSS_IDS = EXPECTED_IDS.filter((id) => id.startsWith('boss-'));
// Ordinary-enemy counterpart for each boss (same theme, must differ).
const BOSS_COUNTERPART = {
  'boss-duchess': 'enemy-acolyte',   // robed figure
  'boss-matriarch': 'enemy-cultist', // ember figure
  'boss-sporemother': 'enemy-sporefiend', // fungal mass
  'boss-sovereign': 'enemy-king',    // crowned bone figure
};

// ============ F: static source bans ============
check('F no emoji codepoints in ' + SPRITE_FILE,
  !/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/u.test(src));
check('F no text-drawing call in sprite code', src.indexOf('fillText') === -1);
check('F no unseeded-randomness call in sprite code', src.indexOf('Math.random') === -1);
check('F no DOM access in sprite code', src.indexOf('document') === -1);
check('F sprite table is exposed as a global ENTITY_SPRITES',
  src.indexOf('var ENTITY_SPRITES') !== -1);
check('F registerSprite use is guarded by a typeof check',
  src.indexOf('typeof registerSprite === "function"') !== -1);

// ============ Recording stub ctx ============
// Every method call and every property set is recorded in order, so the
// recorded sequence is a complete fingerprint of what a sprite draws.
function makeRecordingCtx() {
  const calls = [];
  const handler = {
    get: (t, p) => {
      if (p === '__calls') return calls;
      return (...args) => { calls.push(['call', String(p), ...args]); return undefined; };
    },
    set: (t, p, v) => { calls.push(['set', String(p), v]); return true; },
  };
  return new Proxy({}, handler);
}
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
function serialize(calls, s) {
  // Colour arguments stripped: fillStyle/strokeStyle sets are dropped
  // entirely and any colour-valued argument is dropped, so two sprites
  // with identical geometry in different colours serialise identically.
  // Coordinates are divided by s (arc/ellipse angles are not — they are
  // scale-free), so the signature is size-invariant: the same sprite at
  // s=10 and s=32 serialises identically.
  const parts = [];
  for (const entry of calls) {
    const kind = entry[0];
    if (kind === 'set') {
      if (entry[1] === 'fillStyle' || entry[1] === 'strokeStyle') continue;
      const v = typeof entry[2] === 'number' ? (entry[2] / s).toFixed(6) : JSON.stringify(entry[2]);
      parts.push('set:' + entry[1] + '=' + v);
    } else {
      const name = entry[1];
      const args = entry.slice(2).filter((a) => !(typeof a === 'string' && COLOR_RE.test(a)));
      const norm = args.map((a, i) => {
        if (typeof a !== 'number') return JSON.stringify(a);
        if (name === 'arc' && i >= 3) return a.toFixed(6);
        if (name === 'ellipse' && i >= 4) return a.toFixed(6);
        return (a / s).toFixed(6);
      });
      parts.push('call:' + name + '(' + norm.join(',') + ')');
    }
  }
  return parts.join(';');
}
function distinctColors(calls) {
  const colors = new Set();
  for (const entry of calls) {
    if (entry[0] === 'set' && (entry[1] === 'fillStyle' || entry[1] === 'strokeStyle')
      && typeof entry[2] === 'string' && COLOR_RE.test(entry[2])) colors.add(entry[2].toLowerCase());
  }
  return colors;
}

function boot(withRegisterStub) {
  const registered = {};
  const sandbox = {
    console, Math, JSON,
    registerSprite: withRegisterStub
      ? (id, fn) => { registered[id] = fn; }
      : undefined,
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'mc-phase5-ws3' });
  return { sandbox, registered };
}

const { sandbox, registered } = boot(true);
const TABLE = sandbox.ENTITY_SPRITES;

// ============ A: registration + exposure ============
check('A ENTITY_SPRITES is an object', TABLE !== null && typeof TABLE === 'object');
check('A registerSprite stub was called for all 29 ids',
  EXPECTED_IDS.every((id) => typeof registered[id] === 'function'),
  'registered=' + Object.keys(registered).length);
check('A ENTITY_SPRITES exposes all 29 ids',
  EXPECTED_IDS.every((id) => typeof TABLE[id] === 'function'),
  'exposed=' + Object.keys(TABLE).length);
check('A no unexpected sprite ids',
  Object.keys(TABLE).length === EXPECTED_IDS.length,
  'extra=' + Object.keys(TABLE).filter((id) => !EXPECTED_IDS.includes(id)).join(','));
check('A registered fns are the same functions as ENTITY_SPRITES entries',
  EXPECTED_IDS.every((id) => registered[id] === TABLE[id]));
check('A all 20 enemy ids present', ENEMY_IDS.length === 20);
check('A all 4 class ids present', CLASS_IDS.length === 4);
check('A all 4 boss ids present', BOSS_IDS.length === 4);

// ============ B/C/E: draw, determinism, colour budget ============
const sequences = {};   // id -> colour-stripped serialisation at s=32
const sequences10 = {}; // id -> colour-stripped serialisation at s=10
for (const id of EXPECTED_IDS) {
  const fn = TABLE[id];
  let calls32, calls10, calls32b;
  let threw = null;
  try {
    const ctx1 = makeRecordingCtx();
    fn(ctx1, 32, {});
    calls32 = ctx1.__calls;
    const ctx2 = makeRecordingCtx();
    fn(ctx2, 10, {});
    calls10 = ctx2.__calls;
    const ctx3 = makeRecordingCtx();
    fn(ctx3, 32, {});
    calls32b = ctx3.__calls;
  } catch (e) { threw = e; }
  check('B ' + id + ' draws at s=32 and s=10 without throwing', threw === null,
    threw ? String(threw) : '');
  if (threw) continue;
  check('B ' + id + ' issues >= 5 ctx calls at s=32', calls32.length >= 5,
    'calls=' + calls32.length);
  check('B ' + id + ' issues >= 5 ctx calls at s=10', calls10.length >= 5,
    'calls=' + calls10.length);
  sequences[id] = serialize(calls32, 32);
  sequences10[id] = serialize(calls10, 10);
  check('C ' + id + ' is deterministic (same calls twice at s=32)',
    serialize(calls32b, 32) === sequences[id]);
  check('C ' + id + ' draws the same shape at s=10 as at s=32 (scaled)',
    sequences10[id] === sequences[id]);
  const colors = distinctColors(calls32);
  check('E ' + id + ' uses at most 4 distinct colours (3 + outline)',
    colors.size <= 4, 'colours=' + [...colors].join(','));
  // H: every drawn point stays inside the 0..s box (no clipping, no
  // off-tile bleed). Arc/ellipse: centre +/- radius must fit.
  let outOfBox = null;
  const inBox = (x, y) => x >= -0.0001 && x <= 32.0001 && y >= -0.0001 && y <= 32.0001;
  for (const e of calls32) {
    if (e[0] !== 'call') continue;
    const n = e[1], a = e.slice(2);
    if ((n === 'moveTo' || n === 'lineTo') && !inBox(a[0], a[1])) { outOfBox = n + '(' + a[0] + ',' + a[1] + ')'; break; }
    if (n === 'arc' && (!inBox(a[0] - a[2], a[1] - a[2]) || !inBox(a[0] + a[2], a[1] + a[2]))) { outOfBox = 'arc r=' + a[2] + ' at (' + a[0] + ',' + a[1] + ')'; break; }
    if (n === 'ellipse' && (!inBox(a[0] - a[2], a[1] - a[3]) || !inBox(a[0] + a[2], a[1] + a[3]))) { outOfBox = 'ellipse at (' + a[0] + ',' + a[1] + ')'; break; }
    if (n === 'fillRect' && (!inBox(a[0], a[1]) || !inBox(a[0] + a[2], a[1] + a[3]))) { outOfBox = 'fillRect(' + a.join(',') + ')'; break; }
  }
  check('H ' + id + ' stays inside the 0..32 box', outOfBox === null, outOfBox || '');
}

// ============ D: distinctness (colour-stripped sequences) ============
function pairCheck(label, ids) {
  const seen = new Map();
  let dup = null;
  for (const id of ids) {
    const sig = sequences[id];
    if (seen.has(sig)) { dup = seen.get(sig) + ' == ' + id; break; }
    seen.set(sig, id);
  }
  check('D ' + label, dup === null, dup || ids.length + ' distinct signatures');
}
pairCheck('all 20 enemy sprites are pairwise distinct silhouettes', ENEMY_IDS);
pairCheck('all 4 class sprites are pairwise distinct silhouettes', CLASS_IDS);
pairCheck('all 29 sprites are pairwise distinct silhouettes', EXPECTED_IDS);
for (const boss of BOSS_IDS) {
  check('D ' + boss + ' differs from its ordinary counterpart ' + BOSS_COUNTERPART[boss],
    sequences[boss] !== sequences[BOSS_COUNTERPART[boss]]);
  const clashes = ENEMY_IDS.filter((e) => sequences[boss] === sequences[e]);
  check('D ' + boss + ' differs from every ordinary enemy sprite',
    clashes.length === 0, clashes.join(','));
}
// Sanity: the colour-stripping itself works — recolouring a sprite must
// NOT create a distinct signature. (Guards against a vacuous D pass in
// which colour-stripping accidentally erased the geometry too.)
check('D sanity: colour-stripping keeps geometry (skeleton sig is long)',
  sequences['enemy-skeleton'] && sequences['enemy-skeleton'].length > 200,
  'len=' + (sequences['enemy-skeleton'] || '').length);

// ============ G: boot without the registerSprite stub ============
let threwNoStub = null;
let tableNoStub = null;
try {
  const b2 = boot(false);
  tableNoStub = b2.sandbox.ENTITY_SPRITES;
} catch (e) { threwNoStub = e; }
check('G boots without registerSprite defined (guard holds)', threwNoStub === null,
  threwNoStub ? String(threwNoStub) : '');
check('G ENTITY_SPRITES still exposed without the stub',
  tableNoStub !== null && typeof tableNoStub === 'object'
  && EXPECTED_IDS.every((id) => typeof tableNoStub[id] === 'function'));

console.log(failures.length
  ? '\nWS-3 FAILING: ' + failures.length + ' — ' + failures.join(', ') + ' (' + passes + ' passed)'
  : '\nALL WS-3 CHECKS PASS (' + passes + ' passed, 0 failed)');
process.exit(failures.length ? 1 : 0);
