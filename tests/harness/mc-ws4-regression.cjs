'use strict';
// THE MOSSY CRYPT — WS-4 (G08 canvas failure recovery + G09 boss telegraphs)
// regression checks. These go beyond the shared Phase 1 probes
// (mc-phase1-defects.cjs): retry/continue behaviour, mid-run context loss,
// strike landing / missing, the telegraph visual cue, and slime-spit
// preservation. Boots the REAL app/index.html script in Node vm with a
// stubbed DOM/canvas layer (same pattern as the other harnesses).
// Usage: node tests/harness/mc-ws4-regression.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', '..', 'app', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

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

function boot(opts) {
  opts = opts || {};
  // ctxMode: 'ok' | 'null' | 'recoverable' (null for the first 2
  // getContext calls — the boot-time ones — then a real stub, so Retry
  // can succeed) | 'recording' (records every ctx method call).
  let ctxCalls = 0;
  const calls = [];
  const recordingCtx = new Proxy({}, {
    get: (t, p) => {
      if (typeof p !== 'string') return undefined;
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return (...a) => { calls.push([p, ...a]); return gradStub; };
      if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
      if (p === 'measureText') return () => ({ width: 10 });
      return (...a) => { calls.push([p, ...a]); return undefined; };
    },
    set: () => true,
  });
  function makeEl(id) {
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
      getContext: () => {
        if (opts.ctxMode === 'null') return null;
        if (opts.ctxMode === 'recoverable') { ctxCalls++; return ctxCalls <= 2 ? null : ctxStub; }
        if (opts.ctxMode === 'recording') return recordingCtx;
        return ctxStub;
      },
    };
    return el;
  }
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'touch'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  const documentStub = {
    // Browser-like: the same element object is returned every time, and
    // the canvasError overlay starts with the 'hidden' class it has in
    // the markup, so classList assertions are meaningful.
    getElementById: (id) => {
      if (!elements[id]) elements[id] = makeEl(id);
      if (id === 'canvasError') elements[id]._cls.add('hidden');
      return elements[id];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: () => makeEl('dyn'),
    title: 'Dungeon Crawler Demo',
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
  vm.runInContext(script, sandbox, { filename: 'index.html-game' });
  return { G: sandbox, elements, calls };
}
function click(el) { (el._handlers.click || []).forEach((fn) => fn()); }
function fire(el, type, ev) { (el._handlers[type] || []).forEach((fn) => fn(ev || { preventDefault() {} })); }

// Place the hero on a free tile adjacent to the king; isolate the king so
// no other enemy's attack muddies the boss-cycle assertions.
function setupKingFight(G) {
  G.startGame();
  G.floorNum = 5; G.genFloor();
  const king = G.enemies.find((e) => e.boss);
  if (!king) return null;
  G.enemies = [king];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const hx = king.x + dx, hy = king.y + dy;
    if (G.isFloor(hx, hy) && !G.enemyAt(hx, hy)) { G.player.x = hx; G.player.y = hy; return king; }
  }
  return null;
}

// ============ G08: error screen, retry, continue, context loss ============
{
  const { G, elements } = boot({ ctxMode: 'null' });
  check('W4-G08a null-ctx boot shows the error (flag true, overlay visible, names the game board)',
    G.canvasErrorShown === true
      && !elements.canvasError._cls.has('hidden')
      && /game board/.test(G.canvasErrorDetailEl.textContent),
    'flag=' + G.canvasErrorShown + ' detail=' + G.canvasErrorDetailEl.textContent);
}
{
  const { G, elements } = boot({ ctxMode: 'null' });
  let threw = null;
  try { click(G.canvasRetryBtn); } catch (e) { threw = e; }
  check('W4-G08b Retry with a still-null context: no throw, error stays up',
    threw === null && G.canvasErrorShown === true && !elements.canvasError._cls.has('hidden'),
    threw ? String(threw) : 'still shown');
}
{
  const { G, elements } = boot({ ctxMode: 'null' });
  click(G.canvasContinueBtn);
  const dismissedOk = G.canvasErrorShown === false && G.canvasErrorDismissed === true
    && elements.canvasError._cls.has('hidden');
  G.startGame();
  // The game must stay playable by HUD/log/input alone: a real move
  // consumes exactly one turn and the HUD + log keep updating.
  let moved = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (G.isFloor(G.player.x + dx, G.player.y + dy) && !G.enemyAt(G.player.x + dx, G.player.y + dy)) {
      const t = G.turnCount;
      G.tryMove(dx, dy);
      moved = G.turnCount === t + 1;
      break;
    }
  }
  let threw = null;
  try { G.draw(16); } catch (e) { threw = e; }
  check('W4-G08c Continue without graphics: overlay dismissed, game still plays (move +1 turn, HUD/log live, draw clean)',
    dismissedOk && moved && G.gameState === 'playing'
      && elements.hpnum.textContent === '32/32' && G.messages.length > 0 && threw === null,
    'dismissed=' + dismissedOk + ' moved=' + moved + ' hpnum=' + elements.hpnum.textContent);
}
{
  const { G, elements } = boot({ ctxMode: 'recoverable' });
  const shownAtBoot = G.canvasErrorShown === true;
  let threw = null;
  try { click(G.canvasRetryBtn); G.draw(16); } catch (e) { threw = e; }
  check('W4-G08d Retry after a transient failure restores drawing (flag cleared, overlay hidden, ctx back, draw clean)',
    shownAtBoot && threw === null && G.canvasErrorShown === false
      && elements.canvasError._cls.has('hidden') && !!G.ctx && !!G.lctx,
    'shownAtBoot=' + shownAtBoot + ' ctx=' + !!G.ctx + ' lctx=' + !!G.lctx);
}
{
  const { G, elements } = boot({ ctxMode: 'ok' });
  G.startGame();
  fire(elements.game, 'contextlost');
  const gameLost = G.canvasErrorShown === true && !elements.canvasError._cls.has('hidden')
    && /game board/.test(G.canvasErrorDetailEl.textContent);
  fire(G.light, 'contextlost');
  const lightLost = /lighting/.test(G.canvasErrorDetailEl.textContent);
  check('W4-G08e mid-run contextlost on game + light canvases surfaces the error screen',
    gameLost && lightLost, 'gameLost=' + gameLost + ' lightLost=' + lightLost);
}
check('W4-G08f overlay markup has Retry + Continue buttons and plain-language wording',
  /id="canvasRetryBtn"/.test(html) && /id="canvasContinueBtn"/.test(html)
    && /can.t be drawn/.test(html) && /Continue without graphics/.test(html));

// ============ G09: telegraph cycle, strike, miss, visual cue ============
{
  const { G } = boot();
  const king = setupKingFight(G);
  if (!king) {
    check('W4-G09a telegraph turn: no damage, telegraph set, warning logged', false, 'no boss');
    check('W4-G09b strike lands the following turn (10 damage)', false, 'no boss');
    check('W4-G09c cycle repeats on the next 4th turn', false, 'no boss');
  } else {
    G.player.hp = 32; G.turnCount = 4; G.messages = [];
    G.enemyTurn();
    check('W4-G09a telegraph turn: no damage, telegraph set, warning logged',
      G.player.hp === 32 && king.telegraph === true
        && G.messages.some((m) => /Bone King/i.test(m) && /BONE SHATTER/i.test(m)),
      'hp=' + G.player.hp + ' telegraph=' + king.telegraph);
    G.turnCount = 5; G.messages = [];
    G.enemyTurn();
    check('W4-G09b strike lands the following turn (10 damage, telegraph cleared)',
      G.player.hp === 22 && king.telegraph === false
        && G.messages.some((m) => /unleashes BONE SHATTER for 10/.test(m)),
      'hp=' + G.player.hp + ' telegraph=' + king.telegraph + ' msgs: ' + G.messages.join(' | '));
    G.turnCount = 8; G.messages = [];
    G.enemyTurn();
    check('W4-G09c cycle repeats on the next 4th turn (telegraph again, no damage)',
      G.player.hp === 22 && king.telegraph === true,
      'hp=' + G.player.hp + ' telegraph=' + king.telegraph);
  }
}
{
  const { G } = boot();
  const king = setupKingFight(G);
  if (!king) {
    check('W4-G09d stepping away dodges the shatter (no damage, fizzle logged)', false, 'no boss');
  } else {
    G.player.hp = 32; G.turnCount = 4; G.messages = [];
    G.enemyTurn(); // telegraph
    // Step two tiles away from the king (test setup: direct placement).
    let away = false;
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const hx = king.x + dx, hy = king.y + dy;
      if (G.isFloor(hx, hy) && !G.enemyAt(hx, hy)) { G.player.x = hx; G.player.y = hy; away = true; break; }
    }
    G.turnCount = 5; G.messages = [];
    G.enemyTurn();
    check('W4-G09d stepping away dodges the shatter (no damage, fizzle logged, telegraph cleared)',
      away && G.player.hp === 32 && king.telegraph === false
        && G.messages.some((m) => /fizzles/.test(m) && /BONE SHATTER/.test(m)),
      'away=' + away + ' hp=' + G.player.hp + ' telegraph=' + king.telegraph + ' msgs: ' + G.messages.join(' | '));
  }
}
{
  const { G, calls } = boot({ ctxMode: 'recording' });
  const king = setupKingFight(G);
  if (!king) {
    check('W4-G09e telegraph visual cue drawn (pulsing ring + "!")', false, 'no boss');
  } else {
    G.turnCount = 4; G.messages = [];
    G.enemyTurn(); // telegraph
    calls.length = 0;
    let threw = null;
    try { G.draw(16); } catch (e) { threw = e; }
    const bang = calls.some((c) => c[0] === 'fillText' && c[1] === '!');
    const ring = calls.some((c) => c[0] === 'strokeRect');
    check('W4-G09e telegraph visual cue drawn (pulsing ring + "!" above the king, draw clean)',
      threw === null && king.telegraph === true && bang && ring,
      threw ? String(threw) : 'bang=' + bang + ' ring=' + ring);
  }
}
{
  // Slime spit (untouched by WS-4) still works with its 1-turn cooldown.
  const { G } = boot();
  G.startGame();
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  const slime = G.makeEnemy('slime', 5, 5);
  slime.lastSpit = -99;
  G.enemies = [slime];
  G.player.x = 7; G.player.y = 5; G.player.hp = 32;
  G.turnCount = 10; G.messages = [];
  G.enemyTurn();
  const spat = G.player.hp === 30 && slime.lastSpit === 10
    && G.messages.some((m) => /spits acid/.test(m));
  G.turnCount = 11;
  G.enemyTurn();
  check('W4-G09f slime spit preserved: spits for 2 on the open turn, steps closer on cooldown (no spit)',
    spat && G.player.hp === 30 && slime.x === 6 && slime.y === 5,
    'hp=' + G.player.hp + ' slime@(' + slime.x + ',' + slime.y + ') lastSpit=' + slime.lastSpit);
}

console.log(failures.length ? '\nWS-4 REGRESSION FAILURES: ' + failures.length + ' — ' + failures.join(', ') : '\nALL WS-4 REGRESSION CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
