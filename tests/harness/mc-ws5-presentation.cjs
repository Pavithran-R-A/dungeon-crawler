'use strict';
// THE MOSSY CRYPT — WS-5 (presentation + reliability) regression checks.
// Covers G10–G15 beyond the three shared probes (P-FRAME / P-TILE /
// P-BRAND in mc-phase1-defects.cjs): DPR canvas sizing, time-based float
// fade at two frame rates, orientation-change relayout WITHOUT dungeon
// regeneration, overlay focus movement, and the mute toggle silencing SFX.
//
// Usage: node tests/harness/mc-ws5-presentation.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const PKG = path.join(__dirname, '..', '..', 'package.json');
const html = gameHtml();
const script = gameScript();

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

// ---------- stub DOM (same pattern as mc-baseline.cjs, extended) ----------
// - elements record focus() calls (G14) and click handlers (mute button)
// - the dynamically created light canvas is tracked (G11)
// - window handlers are recorded so resize/orientationchange can be fired (G13)
// - an optional fake AudioContext counts created oscillators (G14 mute)
const gradStub = { addColorStop: () => {} };
function makeCtxStub(rec) {
  const stub = {
    setTransform: (...a) => { rec.setTransform.push(a); },
    createRadialGradient: () => gradStub,
    createLinearGradient: () => gradStub,
    getImageData: () => ({ data: [0, 0, 0, 255] }),
    measureText: () => ({ width: 10 }),
  };
  for (const m of ['clearRect', 'fillRect', 'strokeRect', 'fillText', 'strokeText',
    'beginPath', 'arc', 'fill', 'drawImage', 'save', 'restore',
    // Phase 5: the sprite engine draws through drawSprite(), which needs
    // translate/scale, and sprite fns use path methods — the stub must
    // provide them or draw() throws here (it did: ctx.translate).
    'translate', 'scale', 'moveTo', 'lineTo', 'closePath', 'stroke',
    'quadraticCurveTo', 'bezierCurveTo', 'rect', 'ellipse']) stub[m] = () => {};
  return stub;
}
function makeEl(id, bootCtx) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: bootCtx.stageW, clientHeight: bootCtx.stageH,
    scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    setAttribute: (k, v) => { el[k] = v; },
    focus: () => { bootCtx.focusLog.push(id); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => bootCtx.ctxStub,
  };
  return el;
}

function boot(opts) {
  opts = opts || {};
  const bootCtx = {
    stageW: opts.stageW || 1280, stageH: opts.stageH || 652,
    focusLog: [], ctxRec: { setTransform: [] }, lightEl: null,
    audioStats: { osc: 0, gain: 0 },
    winHandlers: {},
  };
  bootCtx.ctxStub = makeCtxStub(bootCtx.ctxRec);
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'muteBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch'];
  ids.forEach((id) => { elements[id] = makeEl(id, bootCtx); });
  elements.endScreen._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, bootCtx),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => { bootCtx.lightEl = makeEl('light', bootCtx); return bootCtx.lightEl; },
    title: 'The Mossy Crypt',
  };
  const stats = bootCtx.audioStats;
  function FakeAC() {
    this.state = 'running';
    this.currentTime = 0;
    this.destination = {};
    this.resume = () => Promise.resolve();
    this.createOscillator = () => {
      stats.osc++;
      return { type: 'square', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} };
    };
    this.createGain = () => {
      stats.gain++;
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    };
  }
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: (t, fn) => { (bootCtx.winHandlers[t] = bootCtx.winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: opts.fakeAudio ? FakeAC : undefined,
    innerWidth: opts.innerWidth || 1280, innerHeight: opts.innerHeight || 800,
    devicePixelRatio: opts.dpr || 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'index.html-game' });
  return { G: sandbox, docHandlers, elements, bootCtx };
}
function keydown(ctx, key, target) {
  const ev = { key, target, preventDefault: () => {} };
  (ctx.docHandlers.keydown || []).forEach((fn) => fn(ev));
}
function click(el) { (el._handlers.click || []).forEach((fn) => fn()); }
function fireWin(ctx, type) { (ctx.bootCtx.winHandlers[type] || []).forEach((fn) => fn()); }

// ============ W-DPR: light canvas is DPR-sized like the main canvas ============
{
  const ctx = boot({ dpr: 2, fakeAudio: false });
  const { G, elements, bootCtx } = ctx;
  G.resize();
  check('W-DPRa main canvas is DPR-sized at dpr=2',
    elements.game.width === 2560 && elements.game.height === 1304,
    'game=' + elements.game.width + 'x' + elements.game.height);
  check('W-DPRb light canvas is DPR-sized at dpr=2 (not CSS-pixel sized)',
    bootCtx.lightEl && bootCtx.lightEl.width === 2560 && bootCtx.lightEl.height === 1304,
    bootCtx.lightEl ? 'light=' + bootCtx.lightEl.width + 'x' + bootCtx.lightEl.height : 'no light canvas');
  const dprTransforms = bootCtx.ctxRec.setTransform.filter((a) => a[0] === 2);
  check('W-DPRc setTransform(dpr=2) applied to both canvases',
    dprTransforms.length >= 2, dprTransforms.length + ' dpr=2 transforms');
  let threw = null;
  try { G.startGame(); G.draw(16); G.draw(32); } catch (e) { threw = e; }
  check('W-DPRd draw() at dpr=2 does not throw', threw === null, threw ? String(threw) : 'clean');

  const ctx1 = boot({ dpr: 1 });
  ctx1.G.resize();
  check('W-DPRe dpr=1 sanity: both canvases stay CSS-pixel sized',
    ctx1.elements.game.width === 1280 && ctx1.bootCtx.lightEl.width === 1280,
    'game=' + ctx1.elements.game.width + ' light=' + ctx1.bootCtx.lightEl.width);
}

// ============ W-FRAME: identical float fade at 120Hz vs 30Hz ============
{
  function fadeAt(hz) {
    const ctx = boot();
    const { G } = ctx;
    G.startGame();
    G.addFloat(5, 5, '-3', '#fff');
    const step = 1000 / hz;
    G.draw(0); // first frame: no decay (no previous timestamp)
    const n = Math.round(500 / step); // count-based: float loop bounds would
    for (let i = 1; i <= n; i++) G.draw(i * step); // drop the last step at some rates
    return G.floats.length ? G.floats[0].life : 0;
  }
  const life120 = fadeAt(120);
  const life30 = fadeAt(30);
  check('W-FRAMEa 500ms of 120Hz frames fades a float by ~0.5 (1s lifetime)',
    Math.abs(life120 - 0.5) < 0.01, 'life=' + life120);
  check('W-FRAMEb 500ms of 30Hz frames fades identically to 120Hz',
    Math.abs(life30 - life120) < 0.001, '30Hz life=' + life30 + ' vs 120Hz life=' + life120);
}

// ============ W-ORIENT: relayout without regenerating the dungeon ============
{
  const ctx = boot({ stageW: 1280, stageH: 800, innerWidth: 1280, innerHeight: 800 });
  const { G, elements, bootCtx } = ctx;
  G.startGame();
  const gridRef = G.grid;
  const snap = JSON.stringify({ grid: G.grid, cols: G.COLS, rows: G.ROWS, px: G.player.x, py: G.player.y, enemies: G.enemies.map((e) => [e.type, e.x, e.y]) });
  const cols0 = G.COLS, rows0 = G.ROWS;

  // Rotate to a portrait aspect mid-run (stage 800x1280).
  elements.stage.clientWidth = 800; elements.stage.clientHeight = 1280;
  fireWin(ctx, 'orientationchange');
  const expectTile = Math.floor(Math.min(800 / cols0, 1280 / rows0));
  check('W-ORIENTa orientationchange re-lays-out the same board (tile refit)',
    G.tile === expectTile, 'tile=' + G.tile + ' expected=' + expectTile);
  check('W-ORIENTb offsets centre the board in the new aspect',
    G.offX === Math.floor((800 - G.tile * cols0) / 2) && G.offY === Math.floor((1280 - G.tile * rows0) / 2),
    'offX=' + G.offX + ' offY=' + G.offY);
  check('W-ORIENTc dungeon NOT regenerated on rotation (same grid object + content, same COLS/ROWS)',
    G.grid === gridRef && G.COLS === cols0 && G.ROWS === rows0
      && JSON.stringify({ grid: G.grid, cols: G.COLS, rows: G.ROWS, px: G.player.x, py: G.player.y, enemies: G.enemies.map((e) => [e.type, e.x, e.y]) }) === snap,
    'COLS=' + G.COLS + ' ROWS=' + G.ROWS);
  check('W-ORIENTd game still playing after rotation', G.gameState === 'playing', G.gameState);

  // Shrink to the 240x320 stage via the resize listener: tile clamps to 10
  // and the board is centred with the documented 10px/side wall crop.
  elements.stage.clientWidth = 240; elements.stage.clientHeight = 320;
  fireWin(ctx, 'resize');
  check('W-ORIENTe 240x320 via resize: tile clamps to 10, board centred (offX -10 crop)',
    G.tile === 10 && G.offX === -10 && G.offY === Math.floor((320 - 10 * rows0) / 2),
    'tile=' + G.tile + ' offX=' + G.offX + ' offY=' + G.offY);
  check('W-ORIENTf dungeon still not regenerated at 240x320',
    G.grid === gridRef, 'same grid object');
}

// ============ W-FOCUS: focus moves into overlays, Space restarts, Escape is a no-op ============
{
  const ctx = boot();
  const { G, elements, bootCtx } = ctx;
  check('W-FOCUSa startBtn focused at boot', bootCtx.focusLog[0] === 'startBtn', 'first focus=' + bootCtx.focusLog[0]);
  G.startGame();
  check('W-FOCUSb board canvas focused on start', bootCtx.focusLog[bootCtx.focusLog.length - 1] === 'game', 'last focus=' + bootCtx.focusLog[bootCtx.focusLog.length - 1]);

  // Die: end screen must take focus.
  G.player.hp = 1;
  G.enemyDamagePlayer(G.enemies[0], 5);
  check('W-FOCUSc death reaches dead state', G.gameState === 'dead', G.gameState);
  check('W-FOCUSd againBtn focused when the end screen shows',
    bootCtx.focusLog[bootCtx.focusLog.length - 1] === 'againBtn', 'last focus=' + bootCtx.focusLog[bootCtx.focusLog.length - 1]);

  // Space (O-03) restarts from the end screen.
  keydown(ctx, ' ');
  check('W-FOCUSe Space restarts from the end screen',
    G.gameState === 'playing' && G.player.hp === 32, G.gameState);
  check('W-FOCUSf board canvas focused after restart', bootCtx.focusLog[bootCtx.focusLog.length - 1] === 'game', 'last focus=' + bootCtx.focusLog[bootCtx.focusLog.length - 1]);

  // Die again; Escape must change nothing.
  G.player.hp = 1;
  G.enemyDamagePlayer(G.enemies[0], 5);
  const turnsBefore = G.turnCount, hpBefore = G.player.hp;
  keydown(ctx, 'Escape');
  check('W-FOCUSg Escape is a no-op on the end screen (no restart, no turn, no throw)',
    G.gameState === 'dead' && G.turnCount === turnsBefore && G.player.hp === hpBefore, G.gameState);

  // Enter with focus on againBtn starts via keydown (Phase 2 fix — the old
  // assertion that it "does not double-start via keydown" encoded the
  // keyboard-start defect: the handler returned early relying on the
  // button's native click, which its own preventDefault() cancelled, so
  // Enter could never start the game from the keyboard. The dispatcher's
  // menu gate makes the following click a no-op instead.)
  keydown(ctx, 'Enter', { id: 'againBtn' });
  check('W-FOCUSh Enter on the focused againBtn starts via keydown (Phase 2 fix)',
    G.gameState === 'playing' && G.turnCount === 0, G.gameState);
  click(elements.againBtn);
  check('W-FOCUSi againBtn click after keyboard start does not restart',
    G.gameState === 'playing' && G.turnCount === 0, G.gameState);

  // Same on the start screen.
  const ctx2 = boot();
  keydown(ctx2, 'Enter', { id: 'startBtn' });
  check('W-FOCUSj Enter on the focused startBtn starts via keydown (Phase 2 fix)',
    ctx2.G.gameState === 'playing' && ctx2.G.turnCount === 0, ctx2.G.gameState);
  click(ctx2.elements.startBtn);
  check('W-FOCUSk startBtn click after keyboard start does not restart',
    ctx2.G.gameState === 'playing' && ctx2.G.turnCount === 0, ctx2.G.gameState);
}

// ============ W-MUTE: toggle silences SFX, works with no AudioContext ============
{
  const ctx = boot({ fakeAudio: true });
  const { G, elements, bootCtx } = ctx;
  G.startGame();
  // (The stub DOM starts every element with empty textContent, so the
  // initial label is checked against the markup instead.)
  check('W-MUTEa unmuted by default (state false, markup label "Sound")',
    G.muted === false && /id="muteBtn"[^>]*>[\s\S]*?<svg[\s\S]*?<span class="lbl">Sound<\/span>/.test(html),
    'muted=' + G.muted);
  const osc0 = bootCtx.audioStats.osc;
  G.sfx.hit();
  check('W-MUTEb unmuted SFX creates an oscillator', bootCtx.audioStats.osc > osc0, 'osc ' + osc0 + ' -> ' + bootCtx.audioStats.osc);
  click(elements.muteBtn);
  check('W-MUTEc toggle mutes (state + label)', G.muted === true && elements.muteBtn.textContent.indexOf('Muted') !== -1,
    'muted=' + G.muted + ' label=' + elements.muteBtn.textContent);
  const osc1 = bootCtx.audioStats.osc;
  G.sfx.hit(); G.sfx.kill(); G.sfx.potion();
  check('W-MUTEd muted SFX creates no oscillators', bootCtx.audioStats.osc === osc1, 'osc stayed ' + osc1);
  click(elements.muteBtn);
  const osc2 = bootCtx.audioStats.osc;
  G.sfx.hit();
  check('W-MUTEe unmuting restores SFX', G.muted === false && bootCtx.audioStats.osc > osc2, 'osc ' + osc2 + ' -> ' + bootCtx.audioStats.osc);

  // No AudioContext at all: toggle + SFX must never throw.
  const ctx2 = boot({ fakeAudio: false });
  let threw = null;
  try {
    ctx2.G.startGame();
    click(ctx2.elements.muteBtn);
    ctx2.G.sfx.hit(); ctx2.G.sfx.win();
    click(ctx2.elements.muteBtn);
    ctx2.G.sfx.hit();
  } catch (e) { threw = e; }
  check('W-MUTEf mute toggle + SFX with no AudioContext never throws', threw === null, threw ? String(threw) : 'clean');
}

// ============ W-BRAND-PKG: package name follows the rebrand ============
{
  const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));
  check('W-BRAND-PKGa package.json name is the-mossy-crypt', pkg.name === 'the-mossy-crypt', 'name=' + pkg.name);
  check('W-BRAND-PKGb package.json version stays 1.0.0', pkg.version === '1.0.0', 'version=' + pkg.version);
  check('W-BRAND-PKGc pack script still points at stage-win32.js', pkg.scripts && pkg.scripts.pack === 'node scripts/stage-win32.js', pkg.scripts && pkg.scripts.pack);
}

console.log(failures.length ? '\nWS-5 REGRESSION FAILURES: ' + failures.join(', ') : '\nALL WS-5 REGRESSION CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
