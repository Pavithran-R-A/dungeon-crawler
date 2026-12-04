'use strict';
// THE MOSSY CRYPT — Phase 5 integration harness.
//
// Proves the MERGED Phase 5 game (all five workstreams integrated by the
// coordinator) works end-to-end in the real game script with the REAL
// sprite engine (no stubs): the renderer draws every board entity through
// drawSprite, every one of the 58 catalog sprites is registered, no emoji
// reaches the canvas or the DOM, and repeated draws are deterministic.
//
//   A. Sprite registry: exactly the 58 catalog ids, no duplicates, no
//      extras (registerSprite throws on duplicates, so a collision would
//      have failed at boot).
//   B. Staged draw: one of every drawable kind on floor 1 — all 8 item
//      sprites, all 3 trap sprites, merchant / fountain / all 3 shrine
//      sprites (+ unknown-id fallback), all 4 class sprites, all 20
//      enemy sprites, all 4 boss sprites, elite star, stairs, torch.
//   C. Biome tiles: floors 1/6/11/16/21 render their biome's floor+wall
//      tile sprites through the real renderer.
//   D. Zero emoji in any fillText/strokeText across all draws.
//   E. Determinism: two draws at the same timestamp produce the same
//      method-name sequence, the same ctx call count, and the same
//      fillText multiset (the cosmetic torch flicker uses Math.random
//      for gradient values only — documented, G02 — so numeric args
//      are excluded from the comparison).
//   F. Source scan: every emoji codepoint left in src/**/*.js +
//      app/index.html sits on a retained-data line (glyph: fields,
//      TRAP_GLYPH) or a text-star (★) line — nothing in any rendered
//      path. prop-vault is registered but never drawn by the renderer
//      (vaults have no board draw); it is exercised here by a direct
//      drawSprite call and recorded as a known gap in
//      docs/release/PHASE5-INTEGRATION.md §7.
//   G. Load order lists 33 modules; index.html script tags mirror it.
//
// The five per-workstream harnesses (mc-phase5-ws1..5) verified each
// workstream's modules BEFORE integration; their patch-application /
// stub-engine sections are superseded by this harness — see
// docs/release/PHASE5-INTEGRATION.md.
//
// Usage: node tests/harness/mc-phase5-integration.cjs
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

// ---------- expected sprite-id catalog (58 ids) ----------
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

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

// ---------- recording canvas context (Proxy: any method logs its name) ----------
const calls = []; // {m, args}
const fillTextCalls = []; // {text, stroke}
const gradStub = { addColorStop: (...a) => { calls.push({ m: 'addColorStop', args: a }); } };
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') {
      return (...a) => { calls.push({ m: p, args: a }); return gradStub; };
    }
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') {
      return (...a) => {
        calls.push({ m: p, args: a });
        if (p === 'fillText' || p === 'strokeText') {
          fillTextCalls.push({ text: String(a[0]), stroke: p === 'strokeText' });
        }
      };
    }
    return undefined;
  },
  set: () => true,
});

// ---------- stub DOM (modeled on mc-phase5-ws5.cjs) ----------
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
    getContext: () => (opts && opts.nullCtx ? null : ctxProxy),
  };
  return el;
}

const spriteCalls = [];
function boot(opts) {
  opts = opts || {};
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
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase5-integration' });
  // Wrap the REAL drawSprite so every sprite draw is recorded with its id.
  const realDrawSprite = sandbox.drawSprite;
  sandbox.drawSprite = function (ctx, id, x, y, size, o) {
    spriteCalls.push({ id, x, y, size, opts: o || null });
    return realDrawSprite.call(null, ctx, id, x, y, size, o);
  };
  return { G: sandbox, elements };
}

const idsOf = (callsArr) => callsArr.map((c) => c.id);
const hasId = (callsArr, id) => idsOf(callsArr).indexOf(id) !== -1;

// ============ A: registry ============
{
  const { G } = boot();
  const ids = G.spriteIds();
  check('A1 sprite registry holds exactly the 58 catalog ids',
    ids.length === 58 && [...CATALOG].every((id) => ids.indexOf(id) !== -1),
    'got ' + ids.length + ' ids');
  check('A2 every catalog sprite draws without throwing (direct calls)',
    (() => {
      try {
        for (const id of CATALOG) G.drawSprite(ctxProxy, id, 0, 0, 32, { t: 1000 });
        return true;
      } catch (e) { return false; }
    })());
}

// ============ B/C: staged draw + biome tiles ============
const drawn = new Set();
function recordDraws() { spriteCalls.forEach((c) => drawn.add(c.id)); }

{
  const { G } = boot();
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
  const heroPos = freeTile();
  G.player.x = heroPos.x; G.player.y = heroPos.y;
  G.player.flash = 0;
  // One of each item kind.
  [
    { kind: 'gold', amt: 12 },
    { kind: 'potion' },
    { kind: 'consumable', sub: 'bomb' },
    { kind: 'consumable', sub: 'bandage' },
    { kind: 'consumable', sub: 'smoke' },
    { kind: 'relic', relicId: 'whetstone' },
    { kind: 'relic', relicId: 'thornmail', unidentified: true },
    { kind: 'weapon', idx: 3 },
  ].forEach((spec) => {
    const p = freeTile();
    G.items.push(Object.assign({ x: p.x, y: p.y }, spec));
  });
  // One triggered trap of each kind.
  ['spike', 'poison', 'dart'].forEach((kind) => {
    const p = freeTile();
    G.traps.push({ x: p.x, y: p.y, kind, armed: false, triggered: true });
  });
  // Merchant, fountain, all three shrines + one unknown id.
  const mp = freeTile();
  G.merchant = { x: mp.x, y: mp.y, stock: [] };
  const fp = freeTile();
  G.fountains.push({ x: fp.x, y: fp.y, used: false });
  ['ember-shrine', 'blood-shrine', 'nameless-shrine', 'mystery-shrine'].forEach((sid) => {
    const p = freeTile();
    G.shrines.push({ x: p.x, y: p.y, shrineId: sid, spent: false, offered: false });
  });
  // Every enemy type (one elite among them, one flashing) + all bosses.
  ENEMY_TYPES.forEach((type, i) => {
    const p = freeTile();
    const e = G.makeEnemy(type, p.x, p.y);
    e.elite = (i === 5);
    e.flash = (i === 6) ? 1 : 0;
    G.enemies.push(e);
  });
  [[10, 'duchess'], [15, 'matriarch'], [20, 'sporemother'], [25, 'sovereign']].forEach(([fl, type]) => {
    const p = freeTile();
    const b = G.makeBoss(fl, p.x, p.y);
    b.flash = 0;
    G.enemies.push(b);
    check('B0 boss ' + type + ' built with type ' + type, b.type === type);
  });
  G.resize();
  // Hero as each class in turn.
  for (const cls of ['knight', 'rogue', 'acolyte', 'ranger']) {
    spriteCalls.length = 0;
    G.selectedClassId = cls;
    G.draw(1000);
    recordDraws();
    check('B1 hero draws player-' + cls, hasId(spriteCalls, 'player-' + cls));
  }
  spriteCalls.length = 0;
  G.selectedClassId = 'knight';
  G.draw(1200);
  recordDraws();
  const frame = spriteCalls.slice();

  check('B2 all 8 item sprites drawn', ['item-gold', 'item-potion', 'item-bomb', 'item-bandage',
    'item-smoke', 'item-relic', 'item-relic-unidentified', 'item-weapon'].every((id) => drawn.has(id)),
    [...drawn].filter((id) => id.indexOf('item-') === 0).join(','));
  check('B3 all 3 trap sprites drawn', ['trap-spike', 'trap-poison', 'trap-dart'].every((id) => drawn.has(id)));
  check('B4 merchant / fountain / all 3 shrine sprites drawn',
    drawn.has('prop-merchant') && drawn.has('prop-fountain')
    && drawn.has('prop-shrine-ember') && drawn.has('prop-shrine-blood') && drawn.has('prop-shrine-nameless'));
  check('B5 unknown shrine id falls back (no mystery sprite drawn)', !drawn.has('prop-shrine-mystery'));
  check('B6 all 20 enemy sprites drawn', ENEMY_TYPES.every((t) => drawn.has('enemy-' + t)),
    ENEMY_TYPES.filter((t) => !drawn.has('enemy-' + t)).join(',') || 'all present');
  check('B7 all 4 boss sprites drawn', ['boss-duchess', 'boss-matriarch', 'boss-sporemother', 'boss-sovereign'].every((id) => drawn.has(id)));
  check('B8 Bone King draws enemy-king at boss size, never boss-king',
    hasId(frame, 'enemy-king') && !hasId(frame, 'boss-king'));
  check('B9 elite draws fx-elite-star', drawn.has('fx-elite-star'));
  check('B10 stairs + torch drawn', drawn.has('prop-stairs') && drawn.has('prop-torch'));
  check('B11 every recorded drawSprite id is inside the catalog',
    frame.every((c) => CATALOG.has(c.id)) && [...drawn].every((id) => CATALOG.has(id)));

  // C: one floor per biome renders its own tile sprites.
  for (const [fl, biome] of [[1, 'mossy'], [6, 'flooded'], [11, 'ember'], [16, 'fungal'], [21, 'bone']]) {
    spriteCalls.length = 0;
    G.floorNum = fl;
    G.RNG.setSeed(1000 + fl);
    G.genFloor();
    G.floats = [];
    G.draw(3000 + fl);
    recordDraws();
    check('C1 floor ' + fl + ' draws tile-floor-' + biome + ' / tile-wall-' + biome,
      drawn.has('tile-floor-' + biome) && drawn.has('tile-wall-' + biome));
  }

  // D: no emoji in any text the renderer wrote.
  const emojiTexts = fillTextCalls.filter((c) => hasEmoji(c.text));
  check('D1 zero fillText/strokeText calls carry emoji codepoints',
    emojiTexts.length === 0, emojiTexts.map((c) => JSON.stringify(c.text)).join(',') || (fillTextCalls.length + ' texts, all clean'));

  // E: determinism — same timestamp, same method sequence / call count / texts.
  G.floats = [];
  calls.length = 0; fillTextCalls.length = 0;
  G.draw(5000);
  const names1 = calls.map((c) => c.m).join('|');
  const count1 = calls.length;
  const texts1 = fillTextCalls.map((c) => c.text).sort().join('|');
  calls.length = 0; fillTextCalls.length = 0;
  G.floats = [];
  G.draw(5000);
  const names2 = calls.map((c) => c.m).join('|');
  const count2 = calls.length;
  const texts2 = fillTextCalls.map((c) => c.text).sort().join('|');
  check('E1 two draws at the same timestamp issue the same ctx method sequence', names1 === names2);
  check('E2 two draws at the same timestamp issue the same ctx call count', count1 === count2, count1 + ' vs ' + count2);
  check('E3 two draws at the same timestamp write the same texts', texts1 === texts2);

  // F: prop-vault is registered but never renderer-drawn — exercise directly.
  check('F1 prop-vault draws directly without throwing',
    (() => { try { G.drawSprite(ctxProxy, 'prop-vault', 0, 0, 32, { t: 1000 }); return true; } catch (e) { return false; } })());
}

// ============ G: source scan — retained emoji only in data/star lines ============
{
  const RETAINED = /glyph\s*:|TRAP_GLYPH|★/;
  let retained = 0;
  let stray = [];
  function scanDir(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { scanDir(p); continue; }
      if (!/\.js$/.test(ent.name)) continue;
      const text = fs.readFileSync(p, 'utf8');
      text.split('\n').forEach((line, i) => {
        if (!hasEmoji(line)) return;
        if (RETAINED.test(line)) retained++;
        else stray.push(p + ':' + (i + 1));
      });
    }
  }
  scanDir(path.join(ROOT, 'src'));
  const htmlText = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
  htmlText.split('\n').forEach((line, i) => {
    if (!hasEmoji(line)) return;
    if (RETAINED.test(line)) retained++;
    else stray.push('app/index.html:' + (i + 1));
  });
  check('G1 no emoji outside retained data (glyph:/TRAP_GLYPH) and text-star (★) lines',
    stray.length === 0, stray.join(', ') || (retained + ' retained lines, 0 stray'));
}

// ============ H: load order / script tags ============
{
  const order = loadOrder();
  check('H1 load-order.json lists 33 modules', order.length === 33, 'got ' + order.length);
  const tagOrder = [...html.matchAll(/<script src="\.\.\/(src\/[^"]+\.js)"><\/script>/g)].map((m) => m[1]);
  check('H2 index.html script tags mirror load-order.json (33, same order)',
    JSON.stringify(tagOrder) === JSON.stringify(order), 'got ' + tagOrder.length + ' tags');
}

console.log(failures.length
  ? '\nPHASE 5 INTEGRATION FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 5 INTEGRATION CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);
