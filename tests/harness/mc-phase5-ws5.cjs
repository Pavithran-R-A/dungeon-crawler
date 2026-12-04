'use strict';
// THE MOSSY CRYPT — Phase 5 WS-5 renderer-integration harness.
//
// Proves the Phase 5 renderer integration (src/presentation/renderer.js,
// WS-5) draws every board entity through the sprite engine instead of
// emoji, and falls back to plain coloured rectangles when the engine is
// absent — with no logic, number or behaviour change.
//
// The four sprite modules (sprites.js, sprites-tiles.js,
// sprites-entities.js, sprites-items.js) are built by WS-2/3/4 in
// parallel and are NOT present in this tree; the harness injects a
// recording stub engine in their place (load-order position preserved),
// so the renderer is exercised exactly as the integrated game will
// exercise it. The stub's spriteExists() answers from the expected
// sprite-id catalog, so an id outside the catalog — or a boss id the
// engine does not have (boss-king) — resolves exactly as specified.
//
// Checks:
//   R1  every recorded drawSprite id is inside the expected catalog.
//   R2  zero fillText calls carry emoji codepoints (sprite mode).
//   R3  the hero sprite id follows selectedClassId (all four classes).
//   R4  a boss resolves to its boss-<type> id when the engine has it;
//       the Bone King resolves to enemy-king at boss size.
//   R5  tiles use tile-floor- / tile-wall-<biome> for the floor's biome,
//       with a per-tile seed that is stable across frames.
//   R6  every item kind maps to its sprite id (incl. unidentified relic).
//   R7  stairs / trap / merchant / fountain / shrine (incl. unknown-id
//       fallback to prop-shrine-ember) / torch (t: now) / elite star
//       all draw through drawSprite; "DOWN" stays a text label.
//   R8  draw() does not throw when drawSprite/spriteExists are absent
//       (fallback path) and draws plain rectangles instead.
//   R9  the hit-flash rect still decays e.flash exactly as before.
//   R10 load-order.json lists 33 modules with the four sprite modules
//       before interface.js and renderer.js.
//   R11 renderer.js itself contains zero emoji codepoints.
//
// Usage: node tests/harness/mc-phase5-ws5.cjs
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

// Emoji scan: pictographs, emoticons, dingbats/symbols, misc symbols,
// variation selector, ZWJ, regional indicators, tag characters.
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\uFE0F\u200D\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}]/u;
const hasEmoji = (s) => typeof s === 'string' && EMOJI_RE.test(s);

// ---------- expected sprite-id catalog (Phase 5 sprite system) ----------
const BIOMES = ['mossy', 'flooded', 'ember', 'fungal', 'bone'];
const ENEMY_TYPES = ['skeleton', 'bat', 'slime', 'king', 'archer', 'charger',
  'broodslime', 'mite', 'acolyte', 'molefiend', 'wisp', 'aegis', 'rat',
  'wraith', 'ogre', 'thief', 'cultist', 'sporefiend', 'guardian', 'imp'];
const CATALOG = new Set([
  ...BIOMES.map((b) => 'tile-floor-' + b),
  ...BIOMES.map((b) => 'tile-wall-' + b),
  'prop-stairs', 'prop-torch', 'prop-fountain',
  'prop-shrine-ember', 'prop-shrine-blood', 'prop-shrine-nameless',
  'prop-merchant', 'prop-vault',
  'item-gold', 'item-potion', 'item-bomb', 'item-bandage', 'item-smoke',
  'item-relic', 'item-relic-unidentified', 'item-weapon',
  'trap-spike', 'trap-poison', 'trap-dart',
  'player-knight', 'player-rogue', 'player-acolyte', 'player-ranger',
  ...ENEMY_TYPES.map((t) => 'enemy-' + t),
  'boss-duchess', 'boss-matriarch', 'boss-sporemother', 'boss-sovereign',
  'fx-elite-star',
]);

const SPRITE_MODULES = [
  'src/presentation/sprites.js',
  'src/presentation/sprites-tiles.js',
  'src/presentation/sprites-entities.js',
  'src/presentation/sprites-items.js',
];

// Recording stub sprite engine, injected in place of the four sprite
// modules. spriteExists answers from the catalog, so boss-king (not in
// the catalog) correctly resolves to enemy-king. hash2 is the engine's
// per-tile hash; a second boot omits it to exercise the renderer's own
// _ws5Hash2 fallback (see boot({hash2:false})).
function stubEngineSource(withHash2) {
  return '\n// ---- stub sprite engine (mc-phase5-ws5 harness) ----\n'
    + 'var SPRITE_CATALOG = ' + JSON.stringify([...CATALOG]) + ';\n'
    + 'function spriteExists(id){ return SPRITE_CATALOG.indexOf(id) !== -1; }\n'
    + 'function drawSprite(ctx, id, x, y, size, opts){\n'
    + '  __spriteCalls.push({id:id, x:x, y:y, size:size, opts: opts || null});\n'
    + '}\n'
    + (withHash2
      ? 'function hash2(x, y){ return ((x * 31 + y * 17) % 1000) / 1000; }\n'
      : '');
}

const { loadOrder } = require('./load-game.cjs');
function gameScript(opts) {
  return loadOrder().map((rel) => {
    if (rel === 'src/presentation/sprites.js') {
      return '\n// ---- ' + rel + ' (STUB) ----\n' + stubEngineSource(opts.hash2 !== false);
    }
    if (SPRITE_MODULES.indexOf(rel) !== -1) return '\n// ---- ' + rel + ' (STUB, empty) ----\n';
    return '\n// ---- ' + rel + ' ----\n' + fs.readFileSync(path.join(ROOT, rel), 'utf8');
  }).join('\n');
}

// ---------- stub DOM (modeled on mc-phase3-integration.cjs) ----------
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
  };
  return el;
}
const gradStub = { addColorStop: () => {} };
// Recording canvas context: fillText/fillRect calls are logged with
// their arguments (and the fillStyle in force) for the emoji + fallback
// checks; every other method is a no-op.
const fillTextCalls = [];
const fillRectCalls = [];
const ctxStub = {
  fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
  lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over',
  fillText(text, x, y) { fillTextCalls.push({ text: String(text), x, y }); },
  strokeText(text, x, y) { fillTextCalls.push({ text: String(text), x, y, stroke: true }); },
  fillRect(x, y, w, h) { fillRectCalls.push({ x, y, w, h, fillStyle: this.fillStyle }); },
  strokeRect() {}, clearRect() {}, setTransform() {},
  createRadialGradient: () => gradStub,
  createLinearGradient: () => gradStub,
  beginPath() {}, arc() {}, fill() {}, drawImage() {},
  measureText: () => ({ width: 10 }),
  getImageData: () => ({ data: [0, 0, 0, 255] }),
  save() {}, restore() {}, clip() {},
};

function boot(opts) {
  opts = opts || {};
  const spriteCalls = [];
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');

  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    __spriteCalls: spriteCalls,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(gameScript(opts), sandbox, { filename: 'phase5-ws5' });
  return { G: sandbox, elements, spriteCalls };
}

// Place one of every drawable kind on free floor tiles of the generated
// floor-1 dungeon, then draw one frame. Returns the recorded calls.
function stagedDraw(G, now) {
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
  G.merchant = null;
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
  // Hero first, so nothing else lands on the hero tile.
  const heroPos = freeTile();
  G.player.x = heroPos.x; G.player.y = heroPos.y;
  G.player.flash = 0;
  // One of each item kind.
  const itemSpecs = [
    { kind: 'gold', amt: 12 },
    { kind: 'potion' },
    { kind: 'consumable', sub: 'bomb' },
    { kind: 'consumable', sub: 'bandage' },
    { kind: 'consumable', sub: 'smoke' },
    { kind: 'relic', relicId: 'whetstone' },
    { kind: 'relic', relicId: 'thornmail', unidentified: true },
    { kind: 'weapon', idx: 3 },
  ];
  itemSpecs.forEach((spec) => {
    const p = freeTile();
    G.items.push(Object.assign({ x: p.x, y: p.y }, spec));
  });
  // One triggered trap of each kind (all three draw paths).
  ['spike', 'poison', 'dart'].forEach((kind) => {
    const p = freeTile();
    G.traps.push({ x: p.x, y: p.y, kind, armed: false, triggered: true });
  });
  // Merchant, fountain, shrines (one known id, one unknown id).
  const mp = freeTile();
  G.merchant = { x: mp.x, y: mp.y, stock: [] };
  const fp = freeTile();
  G.fountains.push({ x: fp.x, y: fp.y, used: false });
  const sh1 = freeTile();
  G.shrines.push({ x: sh1.x, y: sh1.y, shrineId: 'blood-shrine', spent: false, offered: false });
  const sh2 = freeTile();
  G.shrines.push({ x: sh2.x, y: sh2.y, shrineId: 'mystery-shrine', spent: false, offered: false });
  // Enemies: several ordinary types, one elite, one flashing, the Bone
  // King (boss, no boss- sprite) and the Drowned Duchess (boss, has one).
  const foeSpecs = [
    { type: 'skeleton', elite: false, flash: 0 },
    { type: 'bat', elite: false, flash: 0 },
    { type: 'wisp', elite: true, flash: 0 },
    { type: 'ogre', elite: false, flash: 1 },
  ];
  foeSpecs.forEach((spec) => {
    const p = freeTile();
    const e = G.makeEnemy(spec.type, p.x, p.y);
    e.elite = spec.elite;
    e.flash = spec.flash;
    G.enemies.push(e);
  });
  const kp = freeTile();
  const king = G.makeEnemy('king', kp.x, kp.y);
  king.flash = 0;
  G.enemies.push(king);
  const dp = freeTile();
  const duchess = G.makeBoss(10, dp.x, dp.y);
  duchess.flash = 0;
  G.enemies.push(duchess);
  G.resize();
  G.draw(now);
  return { duchess, king };
}

const idsOf = (calls) => calls.map((c) => c.id);
const hasId = (calls, id) => idsOf(calls).indexOf(id) !== -1;

// ============ R10/R11: load order + renderer source (static) ============
{
  const order = loadOrder();
  check('R10 load-order.json lists 33 modules', order.length === 33, 'got ' + order.length);
  const pos = (m) => order.indexOf(m);
  check('R10b sprite modules load before interface.js and renderer.js',
    SPRITE_MODULES.every((m) => pos(m) !== -1 && pos(m) < pos('src/presentation/interface.js')
      && pos(m) < pos('src/presentation/renderer.js')));
  const src = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'renderer.js'), 'utf8');
  check('R11 renderer.js contains zero emoji codepoints', !EMOJI_RE.test(src));
}

// ============ R1-R9: staged draw with the stub sprite engine ============
{
  const { G, spriteCalls } = boot({ hash2: true });
  fillTextCalls.length = 0;
  fillRectCalls.length = 0;
  const { duchess, king } = stagedDraw(G, 1000);
  const firstFrame = spriteCalls.slice();

  const outside = firstFrame.filter((c) => !CATALOG.has(c.id));
  check('R1 every recorded drawSprite id is inside the sprite catalog',
    outside.length === 0, outside.map((c) => c.id).join(',') || (firstFrame.length + ' calls, all in catalog'));

  const emojiTexts = fillTextCalls.filter((c) => hasEmoji(c.text));
  check('R2 zero fillText calls carry emoji codepoints (sprite mode)',
    emojiTexts.length === 0, emojiTexts.map((c) => JSON.stringify(c.text)).join(','));

  check('R3a hero draws player-knight for selectedClassId knight',
    hasId(firstFrame, 'player-knight') && G.selectedClassId === 'knight');
  // Class follows selectedClassId: re-draw as ranger / rogue / acolyte.
  for (const cls of ['ranger', 'rogue', 'acolyte']) {
    spriteCalls.length = 0;
    G.selectedClassId = cls;
    G.draw(1100);
    check('R3b hero draws player-' + cls + ' for selectedClassId ' + cls,
      hasId(spriteCalls, 'player-' + cls));
  }
  spriteCalls.length = 0;
  G.selectedClassId = 'knight';
  // Integration: features.js now provides TRAP_SPRITE (WS-4), so clear it
  // here — R7b must exercise the absent-map fallback, which R7b2 then
  // re-tests with the map present.
  G.TRAP_SPRITE = undefined;
  G.draw(1200);
  const frame = spriteCalls.slice();

  check('R4a boss duchess resolves to boss-duchess (engine has it)',
    hasId(frame, 'boss-duchess') && duchess.type === 'duchess');
  check('R4b Bone King resolves to enemy-king (no boss-king sprite)',
    hasId(frame, 'enemy-king') && king.type === 'king' && !hasId(frame, 'boss-king'));
  const kingCall = frame.find((c) => c.id === 'enemy-king');
  check('R4c Bone King draws at boss size (tile*1.7)',
    !!kingCall && Math.abs(kingCall.size - G.tile * 1.7) < 0.001, 'size=' + (kingCall && kingCall.size) + ' tile=' + G.tile);

  // Tiles: floor 1 is the Mossy Crypt biome.
  const tileCalls = frame.filter((c) => c.id.indexOf('tile-') === 0);
  check('R5a tiles use tile-floor-mossy / tile-wall-mossy on floor 1',
    tileCalls.length === G.COLS * G.ROWS
    && tileCalls.every((c) => c.id === 'tile-floor-mossy' || c.id === 'tile-wall-mossy'),
    tileCalls.length + ' tile calls');
  const seedOk = tileCalls.every((c) => c.opts && typeof c.opts.seed === 'number');
  check('R5b every tile call carries a numeric seed opt', seedOk);
  // Seed stability across frames: same tile -> same seed at t=2000.
  const seeds1 = tileCalls.map((c) => c.x + ',' + c.y + '=' + c.opts.seed).join('|');
  spriteCalls.length = 0;
  G.draw(2000);
  const tileCalls2 = spriteCalls.filter((c) => c.id.indexOf('tile-') === 0);
  const seeds2 = tileCalls2.map((c) => c.x + ',' + c.y + '=' + c.opts.seed).join('|');
  check('R5c per-tile seeds are identical across frames (stable variation)',
    seeds1 === seeds2);
  // The seed prefers the engine's hash2 when present.
  const probe = tileCalls[0];
  check('R5d tile seed equals the engine hash2(x,y) when present',
    !!probe && probe.opts.seed === G.hash2(Math.round((probe.x - G.offX) / G.tile), Math.round((probe.y - G.offY) / G.tile)),
    'seed=' + (probe && probe.opts.seed));

  check('R6a item-gold / item-potion / item-weapon drawn',
    hasId(frame, 'item-gold') && hasId(frame, 'item-potion') && hasId(frame, 'item-weapon'));
  check('R6b consumables draw item-bomb / item-bandage / item-smoke',
    hasId(frame, 'item-bomb') && hasId(frame, 'item-bandage') && hasId(frame, 'item-smoke'));
  check('R6c identified relic draws item-relic, unidentified draws item-relic-unidentified',
    hasId(frame, 'item-relic') && hasId(frame, 'item-relic-unidentified'));

  check('R7a stairs draw prop-stairs and the DOWN text label stays',
    hasId(frame, 'prop-stairs') && fillTextCalls.some((c) => c.text === 'DOWN'));
  check('R7b triggered traps fall back to trap-spike while TRAP_SPRITE is absent (WS-4)',
    frame.filter((c) => c.id === 'trap-spike').length === 3,
    frame.filter((c) => c.id.indexOf('trap-') === 0).map((c) => c.id).join(','));
  check('R7c merchant draws prop-merchant', hasId(frame, 'prop-merchant'));
  check('R7d live fountain draws prop-fountain', hasId(frame, 'prop-fountain'));
  check('R7e blood shrine draws prop-shrine-blood',
    hasId(frame, 'prop-shrine-blood'));
  check('R7f unknown shrine id falls back to prop-shrine-ember',
    hasId(frame, 'prop-shrine-ember') && !hasId(frame, 'prop-shrine-mystery'));
  const torch = frame.find((c) => c.id === 'prop-torch');
  check('R7g torch draws prop-torch with t: now',
    !!torch && torch.opts && torch.opts.t === 1200, 't=' + (torch && torch.opts && torch.opts.t));
  check('R7h elite draws fx-elite-star', hasId(frame, 'fx-elite-star'));
  check('R7i ordinary enemies draw enemy-<type> at tile*0.95',
    ['enemy-skeleton', 'enemy-bat', 'enemy-wisp', 'enemy-ogre'].every((id) => hasId(frame, id))
    && frame.find((c) => c.id === 'enemy-skeleton').size === G.tile * 0.95);

  // R9: the flashing ogre's e.flash decayed 0.08 per draw (1 -> 0.52
  // after the six draws above), exactly as before.
  const ogre = G.enemies.find((e) => e.type === 'ogre');
  check('R9 hit-flash still decays e.flash (1 -> 0.52 over six draws)',
    !!ogre && Math.abs(ogre.flash - 0.52) < 1e-6, 'flash=' + (ogre && ogre.flash));

  // R7b2: with the WS-4 TRAP_SPRITE map present, each trap kind draws
  // its own sprite (the map is defined here because this tree predates
  // WS-4; at integration features.js provides it).
  G.TRAP_SPRITE = { spike: 'trap-spike', poison: 'trap-poison', dart: 'trap-dart' };
  spriteCalls.length = 0;
  G.draw(2100);
  const trapFrame = spriteCalls.slice();
  check('R7b2 with TRAP_SPRITE present, traps draw trap-spike / trap-poison / trap-dart',
    hasId(trapFrame, 'trap-spike') && hasId(trapFrame, 'trap-poison') && hasId(trapFrame, 'trap-dart'));
  delete G.TRAP_SPRITE;
}

// ============ R8: fallback path — engine absent ============
{
  const { G, spriteCalls } = boot({ hash2: true });
  fillTextCalls.length = 0;
  fillRectCalls.length = 0;
  stagedDraw(G, 1000);
  check('R8a sprite mode draws sprites (sanity)', spriteCalls.length > 0);
  // Remove the engine mid-run and draw again: no throw, no sprite
  // calls, plain rectangles instead, still no emoji text. The engine
  // globals are vm function declarations (non-configurable), so they
  // are removed by assignment to undefined, not delete — the contract
  // the renderer guards on is typeof drawSprite !== "function".
  vm.runInContext('drawSprite = undefined; spriteExists = undefined; hash2 = undefined;', G);
  spriteCalls.length = 0;
  fillTextCalls.length = 0;
  fillRectCalls.length = 0;
  let threw = null;
  try { G.draw(3000); } catch (e) { threw = e; }
  check('R8b draw() does not throw when drawSprite is absent', threw === null,
    threw ? String(threw) : '');
  check('R8c no drawSprite calls in fallback mode', spriteCalls.length === 0);
  check('R8d fallback draws plain rectangles (fillRect calls present)',
    fillRectCalls.length > 0, fillRectCalls.length + ' fillRect calls');
  const emojiTexts = fillTextCalls.filter((c) => hasEmoji(c.text));
  check('R8e zero fillText calls carry emoji codepoints (fallback mode)',
    emojiTexts.length === 0, emojiTexts.map((c) => JSON.stringify(c.text)).join(','));
}

// ============ R5 fallback hash: engine without hash2 ============
{
  const { G, spriteCalls } = boot({ hash2: false });
  fillTextCalls.length = 0;
  stagedDraw(G, 1000);
  const tileCall = spriteCalls.find((c) => c.id.indexOf('tile-') === 0);
  const tx = Math.round((tileCall.x - G.offX) / G.tile);
  const ty = Math.round((tileCall.y - G.offY) / G.tile);
  check('R5e without engine hash2, tile seed equals renderer _ws5Hash2(x,y)',
    !!tileCall && tileCall.opts && tileCall.opts.seed === G._ws5Hash2(tx, ty),
    'seed=' + (tileCall && tileCall.opts && tileCall.opts.seed));
}

console.log(failures.length
  ? '\nPHASE 5 WS-5 FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 5 WS-5 CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);
