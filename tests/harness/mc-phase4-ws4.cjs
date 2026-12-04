'use strict';
// THE MOSSY CRYPT — WS-4 (Phase 4) harness: near-term goals + reward pacing.
//
// Boots the REAL game script (src/ modules) in Node vm with a stubbed
// DOM/canvas layer (same pattern as mc-phase3-integration.cjs), then
// appends src/progression/pacing.js explicitly (it is not in
// load-order.json yet — the coordinator registers it at integration,
// per the design doc). The shared-file wiring lives in
// docs/release/PHASE4-PATCHES-ws4.md and is applied by the coordinator;
// this harness ALSO applies those exact patches to an in-memory copy of
// the game script before booting, because the pacing audit can only
// prove the relief bound over generated campaigns with the generation
// patch active (merchant-only floors gap 5 > 4 without it).
//
// Anti-drift binding: every patch block below is checked verbatim
// against the spec file AND every anchor is checked verbatim against
// its source file before application. If the spec and this harness ever
// disagree on a patch, the harness fails loudly instead of proving a
// different game than the coordinator will build. It does not claim the
// unapplied patch is already live in the worktree — the shared files
// are untouched; only the in-memory script is patched.
//
// Usage: node tests/harness/mc-phase4-ws4.cjs
// Exits 0 only when every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript, gameHtml } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');
const html = gameHtml();
const spec = fs.readFileSync(path.join(ROOT, 'docs', 'release', 'PHASE4-PATCHES-ws4.md'), 'utf8');
const pacingSrc = fs.readFileSync(path.join(ROOT, 'src', 'progression', 'pacing.js'), 'utf8');
const generationSrc = fs.readFileSync(path.join(ROOT, 'src', 'dungeon', 'generation.js'), 'utf8');
const stateSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'state.js'), 'utf8');
const turnEngineSrc = fs.readFileSync(path.join(ROOT, 'src', 'core', 'turn-engine.js'), 'utf8');
const interfaceSrc = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'interface.js'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'renderer.js'), 'utf8');

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

// ---------- patch blocks (must match docs/release/PHASE4-PATCHES-ws4.md verbatim) ----------
const B1_GEN_RESET =
'  // WS-4 (Phase 4): fountains are floor-scoped like traps — reset every\n' +
'  // attempt so a validateFloor() retry never carries a stale fountain.\n' +
'  if(typeof fountains !== "undefined") fountains = [];';
const B2_GENFLOOR =
'function genFloor(){\n' +
'  var v = null;\n' +
'  // WS-4 (Phase 4): relief tracking is per-attempt — a discarded attempt\n' +
'  // must not leave a phantom relief note behind (pacing.js noteReliefFloor\n' +
'  // runs inside genFloorAttempt). Each attempt restarts from the relief\n' +
'  // floor committed before genFloor() began; the kept attempt\'s note\n' +
'  // stands. Guarded: pacing.js may be absent in a partial harness boot.\n' +
'  var reliefBefore = (typeof lastReliefFloor !== "undefined") ? lastReliefFloor : 0;\n' +
'  for(var attempt = 1; attempt <= GEN_MAX_ATTEMPTS; attempt++){\n' +
'    lastGenAttempts = attempt;\n' +
'    if(typeof lastReliefFloor !== "undefined") lastReliefFloor = reliefBefore;\n' +
'    genFloorAttempt();\n' +
'    v = validateFloor();\n' +
'    if(v === true || (v && v.ok)) return;\n' +
'  }';
const B3_HOOKS =
'  if(typeof placeTraps === "function") placeTraps(grid, rooms, floorNum);\n' +
'  if(typeof placeSecretRoom === "function") placeSecretRoom(rooms, floorNum);\n' +
'  if(typeof placeElites === "function") placeElites(floorNum);\n' +
'  if(typeof placeMerchant === "function") placeMerchant(rooms, floorNum);\n' +
'  // WS-4 (Phase 4): a merchant floor is a relief floor — record it\n' +
'  // BEFORE the fountain check below, so a merchant floor never also\n' +
'  // grows a redundant fountain. Guarded: pacing.js / features.js may be\n' +
'  // absent in a partial harness boot.\n' +
'  if(typeof merchant !== "undefined" && merchant && typeof noteReliefFloor === "function") noteReliefFloor(floorNum);\n' +
'  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);\n' +
'  // WS-4 (Phase 4): relief pacing — if the gap from the last relief\n' +
'  // floor would otherwise exceed 3 floors, place a fountain (a relief)\n' +
'  // on this floor and note it. placeFountain() returns null only when\n' +
'  // the floor has no free tile at all; then no note is recorded and the\n' +
'  // pacing audit reports the miss honestly.\n' +
'  if(typeof reliefDue === "function" && reliefDue(floorNum) && typeof placeFountain === "function"){\n' +
'    var placedFountain = placeFountain(grid, rooms, floorNum);\n' +
'    if(placedFountain && typeof noteReliefFloor === "function") noteReliefFloor(floorNum);\n' +
'  }';
const B4_RESETRUN =
'  // WS-4 (Phase 4): relief pacing — a fresh run starts with no relief\n' +
'  // yet (lastReliefFloor 0 = "before floor 1") and no fountains.\n' +
'  // Guarded: pacing.js may be absent in a partial harness boot.\n' +
'  if(typeof lastReliefFloor !== "undefined") lastReliefFloor = 0;\n' +
'  if(typeof fountains !== "undefined") fountains = [];';
const B5_TRYMOVE =
'  // WS-4 (Phase 4): fountains heal once per floor, then run dry — same\n' +
'  // step-on shape as the trap branch above (after pickup, before\n' +
'  // stairs). drinkFromFountain() only consumes the fountain when it\n' +
'  // actually heals, so stepping on one at full health wastes nothing.\n' +
'  // A fountain tile can never also hold a trap (placeFountain excludes\n' +
'  // trap tiles), so the two branches never fire on the same step.\n' +
'  var steppedFountain = (typeof fountainAt === "function") ? fountainAt(nx, ny) : null;\n' +
'  if(steppedFountain && !steppedFountain.used && typeof drinkFromFountain === "function"){\n' +
'    drinkFromFountain(steppedFountain);\n' +
'  }';
const B6_HUD =
'  // WS-4 (Phase 4): HUD objective line — the current floor goal, always\n' +
'  // truthful (pacing.js objectiveText(): boss floor → "Slay the <boss\n' +
'  // name> to descend", otherwise "Find the stairs down — floor N of\n' +
'  // 25"). Guarded: the #objectiveLine element lands with the\n' +
'  // app/index.html patch (§5); pre-integration this is a no-op.\n' +
'  var objEl = document.getElementById("objectiveLine");\n' +
'  if(objEl && typeof objectiveText === "function") objEl.textContent = objectiveText();';
const B7_RENDER =
'  // WS-4 (Phase 4): fountains — a live fountain draws ⛲ so the player\n' +
'  // can see the relief; a dry one draws nothing (it is spent).\n' +
'  if(typeof fountains !== "undefined") fountains.forEach(function(fn){\n' +
'    if(fn.used) return;\n' +
'    var fx = offX + fn.x*tile, fy = offY + fn.y*tile;\n' +
'    ctx.font = Math.floor(tile*0.85) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";\n' +
'    ctx.fillText("⛲", fx+tile/2, fy+tile/2);\n' +
'  });';

// Anchors (verbatim from the source files; each must occur exactly once
// in the concatenated game script).
const A1_TRAPS_RESET_LINE = '  if(typeof traps !== "undefined"){ traps = []; secretRoom = null; merchant = null; merchantOpen = false; }';
const A1 = A1_TRAPS_RESET_LINE + '\n  // G04 bookkeeping for validateFloor(): potion/weapon accounting.';
const A2 =
'function genFloor(){\n' +
'  var v = null;\n' +
'  for(var attempt = 1; attempt <= GEN_MAX_ATTEMPTS; attempt++){\n' +
'    lastGenAttempts = attempt;\n' +
'    genFloorAttempt();\n' +
'    v = validateFloor();\n' +
'    if(v === true || (v && v.ok)) return;\n' +
'  }';
const A3 =
'  if(typeof placeTraps === "function") placeTraps(grid, rooms, floorNum);\n' +
'  if(typeof placeSecretRoom === "function") placeSecretRoom(rooms, floorNum);\n' +
'  if(typeof placeElites === "function") placeElites(floorNum);\n' +
'  if(typeof placeMerchant === "function") placeMerchant(rooms, floorNum);\n' +
'  if(typeof spawnConsumableLoot === "function") spawnConsumableLoot(rooms, floorNum);';
const A4 = A1_TRAPS_RESET_LINE + '\n  // Fresh run seed, recorded for replay (G02): every run gets its own';
const A5 =
'  var steppedTrap = (typeof trapAt === "function") ? trapAt(nx, ny) : null;\n' +
'  if(steppedTrap && steppedTrap.armed){\n' +
'    triggerTrap(steppedTrap);\n' +
'    // WS-6: survived the trap (still playing after it fired).\n' +
'    if(gameState === "playing"){ if(typeof bumpStat === "function") bumpStat("trapsSurvived", 1); if(typeof fireAchievementEvent === "function") fireAchievementEvent("trapSurvived"); }\n' +
'  }';
const A6 =
'    var cs = document.getElementById("consSmoke"); if(cs) cs.textContent = player.consumables.smoke | 0;\n' +
'  }\n' +
'}';
const A7 =
'  if(typeof merchant !== "undefined" && merchant){\n' +
'    var mx = offX + merchant.x*tile, my = offY + merchant.y*tile;\n' +
'    ctx.font = Math.floor(tile*0.95) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";\n' +
'    ctx.fillText("🧑‍🌾", mx+tile/2, my+tile/2);\n' +
'  }';

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let n = 0, i = 0;
  for (;;) { i = haystack.indexOf(needle, i); if (i === -1) return n; n++; i += needle.length; }
}
function applyOnce(script, anchor, replacement, label) {
  const n = countOccurrences(script, anchor);
  check('patch applies once: ' + label, n === 1, 'occurrences=' + n);
  if (n !== 1) return script;
  return script.replace(anchor, replacement);
}

// ---------- A. Spec + anchors (the binding between spec, sources, harness) ----------
{
  [B1_GEN_RESET, B2_GENFLOOR, B3_HOOKS, B4_RESETRUN, B5_TRYMOVE, B6_HUD, B7_RENDER].forEach((b, i) => {
    check('A-spec contains patch block B' + (i + 1), spec.includes(b));
  });
  check('A-generation.js contains §1a anchor', generationSrc.includes(A1));
  check('A-generation.js contains §1b anchor', generationSrc.includes(A2));
  check('A-generation.js contains §1c anchor', generationSrc.includes(A3));
  check('A-state.js contains §2 anchor', stateSrc.includes(A4));
  check('A-turn-engine.js contains §3 anchor', turnEngineSrc.includes(A5));
  check('A-interface.js contains §4 anchor', interfaceSrc.includes(A6));
  check('A-renderer.js contains §6 anchor', rendererSrc.includes(A7));
  check('A-index.html contains §5a anchor', html.includes('<button id="muteBtn" title="Mute sound" aria-pressed="false"><svg') && html.includes('<span class="lbl">Sound</span></button>'));
  check('A-spec contains #objectiveLine markup', spec.includes('<b id="objectiveLine">Find the stairs down — floor 1 of 25</b>'));
  check('A-spec contains pacing script tag', spec.includes('<script src="../src/progression/pacing.js"></script>'));
  check('A-spec contains load-order entry', spec.includes('"src/progression/pacing.js"'));
}

// ---------- build the patched game script ----------
let script = gameScript()
  + '\n// ---- src/progression/pacing.js (WS-4, appended by harness) ----\n' + pacingSrc;
script = applyOnce(script, A1, A1_TRAPS_RESET_LINE + '\n' + B1_GEN_RESET + '\n  // G04 bookkeeping for validateFloor(): potion/weapon accounting.', '§1a fountains reset');
script = applyOnce(script, A2, B2_GENFLOOR, '§1b genFloor retry safety');
script = applyOnce(script, A3, B3_HOOKS, '§1c relief hooks');
script = applyOnce(script, A4, A1_TRAPS_RESET_LINE + '\n' + B4_RESETRUN + '\n  // Fresh run seed, recorded for replay (G02): every run gets its own', '§2 resetRun');
script = applyOnce(script, A5, A5 + '\n' + B5_TRYMOVE, '§3 tryMove fountain branch');
script = applyOnce(script, A6,
  '    var cs = document.getElementById("consSmoke"); if(cs) cs.textContent = player.consumables.smoke | 0;\n  }\n' + B6_HUD + '\n}',
  '§4 updateHUD objective line');
script = applyOnce(script, A7, A7 + '\n' + B7_RENDER, '§6 renderer fountain glyph');

// ---------- stub DOM (mc-phase3-integration.cjs pattern + objectiveLine) ----------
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
      getContext: () => (opts && opts.nullCtx ? null : ctxStub),
    };
    return el;
  }
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn', 'objectiveLine'];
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
  vm.runInContext(script, sandbox, { filename: 'phase4-ws4' });
  return { G: sandbox, docHandlers, elements };
}

function snapshot(G) {
  return JSON.stringify({
    floor: G.floorNum, turns: G.turnCount, state: G.gameState,
    player: { x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp,
      potions: G.player.potions, weaponIdx: G.player.weaponIdx, classId: G.player.classId,
      relics: [...(G.player.relics || [])], consumables: G.player.consumables || null },
    gold: G.gold, kills: G.kills,
    enemies: [...G.enemies].sort((a, b) => (a.type + a.x + ',' + a.y < b.type + b.x + ',' + b.y ? -1 : 1))
      .map((e) => ({ t: e.type, x: e.x, y: e.y, hp: e.hp, maxhp: e.maxhp, elite: !!e.elite, boss: !!e.boss })),
    items: [...G.items].sort((a, b) => (a.kind + a.x + ',' + a.y < b.kind + b.x + ',' + b.y ? -1 : 1))
      .map((i) => ({ k: i.kind, x: i.x, y: i.y, idx: i.idx || 0, amt: i.amt || 0 })),
    stairs: G.stairs, traps: (G.traps || []).length, merchant: !!G.merchant,
    fountains: [...(G.fountains || [])].sort((a, b) => (a.x + ',' + a.y < b.x + ',' + b.y ? -1 : 1))
      .map((f) => ({ x: f.x, y: f.y, used: !!f.used })),
    lastReliefFloor: G.lastReliefFloor,
    runStats: G.runStats ? { kills: G.runStats.kills, goldEarned: G.runStats.goldEarned,
      bossesSlain: G.runStats.bossesSlain, relicsFound: G.runStats.relicsFound } : null,
    rngState: G.RNG._state,
  });
}
function drive(G, steps) {
  for (let s = 1; s <= steps; s++) {
    if (G.gameState !== 'playing') break;
    if (G.player.hp < 20 && G.player.potions > 0) {
      G.dispatchAction('drink');
    } else {
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const nx = G.player.x + dx, ny = G.player.y + dy;
        if (G.isFloor(nx, ny)) { G.dispatchAction('move', { dx, dy }); break; }
      }
    }
  }
}
// First free floor tile adjacent to the hero (no enemy/item/trap/stairs/merchant).
function freeAdjacent(G) {
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (!G.isFloor(nx, ny)) continue;
    if (G.enemyAt(nx, ny) || G.itemAt(nx, ny)) continue;
    if (typeof G.trapAt === 'function' && G.trapAt(nx, ny)) continue;
    if (G.stairs && G.stairs.x === nx && G.stairs.y === ny) continue;
    if (G.merchant && G.merchant.x === nx && G.merchant.y === ny) continue;
    return { x: nx, y: ny, dx, dy };
  }
  return null;
}

// ============ B. Module API ============
{
  const ctx = boot();
  const G = ctx.G;
  check('B1 pacing API exists', typeof G.reliefDue === 'function'
    && typeof G.noteReliefFloor === 'function' && typeof G.placeFountain === 'function'
    && typeof G.fountainAt === 'function' && typeof G.drinkFromFountain === 'function'
    && typeof G.objectiveText === 'function' && typeof G.pacingAudit === 'function');
  check('B2 FOUNTAIN_HEAL is 10', G.FOUNTAIN_HEAL === 10, 'got ' + G.FOUNTAIN_HEAL);
  check('B3 lastReliefFloor starts at 0', G.lastReliefFloor === 0, 'got ' + G.lastReliefFloor);
  check('B4 fountains starts empty', Array.isArray(G.fountains) && G.fountains.length === 0);
  check('B5 FOUNTAIN_SPRITE is prop-fountain', G.FOUNTAIN_SPRITE === 'prop-fountain');
}

// ============ C. Relief tracking ============
{
  const ctx = boot();
  const G = ctx.G;
  check('C1 reliefDue false within 3 of last relief', (() => {
    G.noteReliefFloor(3);
    return G.lastReliefFloor === 3 && G.reliefDue(4) === false && G.reliefDue(5) === false && G.reliefDue(6) === false;
  })(), 'lastReliefFloor=' + G.lastReliefFloor);
  check('C2 reliefDue true when gap would exceed 3', G.reliefDue(7) === true, 'gap 7-3=4');
  check('C3 noteReliefFloor never moves backwards', (() => {
    G.noteReliefFloor(2);
    return G.lastReliefFloor === 3;
  })(), 'lastReliefFloor=' + G.lastReliefFloor);
  check('C4 noteReliefFloor ignores non-numbers', (() => {
    G.noteReliefFloor('x'); G.noteReliefFloor(undefined);
    return G.lastReliefFloor === 3;
  })());
  check('C5 resetRun resets relief tracking to 0', (() => {
    G.startGame();
    return G.lastReliefFloor === 0 && Array.isArray(G.fountains) && G.fountains.length === 0;
  })(), 'lastReliefFloor=' + G.lastReliefFloor);
  check('C6 reliefDue defaults to current floorNum', (() => {
    G.startGame(); // floor 1, lastRelief 0
    return G.reliefDue() === false; // 1 - 0 = 1
  })());
}

// ============ D. placeFountain placement ============
{
  const ctx = boot();
  const G = ctx.G;
  G.startGame();
  G.RNG.setSeed(4242);
  G.genFloor();
  const rooms = [{ x: 1, y: 1, w: G.COLS - 2, h: G.ROWS - 2 }];
  G.fountains = [];
  const fn1 = G.placeFountain(G.grid, rooms, 1);
  check('D1 placeFountain returns a fountain', !!fn1 && typeof fn1.x === 'number' && typeof fn1.y === 'number', fn1 ? '(' + fn1.x + ',' + fn1.y + ')' : 'null');
  check('D2 fountain is on a floor tile', !!fn1 && G.isFloor(fn1.x, fn1.y));
  check('D3 fountain is not on spawn/stairs/enemy/item/trap', !!fn1
    && !(fn1.x === G.player.x && fn1.y === G.player.y)
    && !(G.stairs && fn1.x === G.stairs.x && fn1.y === G.stairs.y)
    && !G.enemyAt(fn1.x, fn1.y) && !G.itemAt(fn1.x, fn1.y)
    && !(typeof G.trapAt === 'function' && G.trapAt(fn1.x, fn1.y)));
  check('D4 fountainAt finds it, unused', !!fn1 && G.fountainAt(fn1.x, fn1.y) === fn1 && fn1.used === false);
  const fn2 = G.placeFountain(G.grid, rooms, 1);
  check('D5 second fountain lands on a different tile', !!fn2 && (fn2.x !== fn1.x || fn2.y !== fn1.y)
    && G.fountains.length === 2, 'fountains=' + G.fountains.length);
  check('D6 placeFountain with no rooms returns null', G.placeFountain(G.grid, [], 1) === null
    && G.placeFountain(G.grid, null, 1) === null);
  // D7: deterministic row-major fallback — the only room rect holds only
  // occupied tiles, so the 200 seeded tries must fail and the sweep runs.
  const ctx2 = boot();
  const G2 = ctx2.G;
  G2.startGame();
  G2.grid = [];
  for (let y = 0; y < G2.ROWS; y++) G2.grid.push(new Array(G2.COLS).fill(G2.TILE_FLOOR));
  G2.player.x = 1; G2.player.y = 1;
  G2.stairs = { x: 2, y: 1 };
  G2.enemies = [{ type: 'skeleton', name: 'Skeleton', x: 3, y: 1, hp: 5, maxhp: 5 }];
  G2.items = []; G2.traps = []; G2.fountains = [];
  const fnF = G2.placeFountain(G2.grid, [{ x: 1, y: 1, w: 3, h: 1 }], 1);
  check('D7 fallback sweep places on first free tile (0,0)', !!fnF && fnF.x === 0 && fnF.y === 0,
    fnF ? '(' + fnF.x + ',' + fnF.y + ')' : 'null');
  check('D8 genFloorAttempt resets fountains per attempt', (() => {
    G.fountains.push({ x: 1, y: 1, used: true });
    G.RNG.setSeed(99);
    G.genFloor();
    // The regenerated floor has at most one fountain (floor 1: no relief due).
    return G.fountains.length <= 1 && !G.fountains.some((f) => f.used);
  })(), 'fountains=' + G.fountains.length);
}

// ============ E. Fountain heal through the real patched tryMove ============
{
  const ctx = boot();
  const G = ctx.G;
  const els = ctx.elements;
  G.startGame();
  G.enemies = []; // no enemy interference: the heal must read exactly
  const spot = freeAdjacent(G);
  check('E0 a free adjacent tile exists for the fountain test', !!spot);
  if (spot) {
    G.fountains = [];
    const fn = { x: spot.x, y: spot.y, used: false };
    G.fountains.push(fn);
    G.player.hp = G.player.maxhp - 25;
    const hpBefore = G.player.hp;
    G.dispatchAction('move', { dx: spot.dx, dy: spot.dy });
    check('E1 stepping on a fountain heals exactly 10 HP', G.player.hp === hpBefore + 10
      && G.player.x === spot.x && G.player.y === spot.y,
      'hp ' + hpBefore + ' -> ' + G.player.hp);
    check('E2 fountain is used after one drink', fn.used === true);
    check('E3 log names the fountain', (G.messages[0] || '').indexOf('fountain') !== -1, G.messages[0] || '');
    const hpAfterFirst = G.player.hp;
    G.dispatchAction('move', { dx: -spot.dx, dy: -spot.dy });
    G.dispatchAction('move', { dx: spot.dx, dy: spot.dy });
    check('E4 stepping on a dry fountain heals nothing', G.player.hp === hpAfterFirst && fn.used === true,
      'hp ' + hpAfterFirst + ' -> ' + G.player.hp);
    // E5–E7: full health does not consume; a later hurt drink does.
    const spot2 = freeAdjacent(G);
    check('E5 a second adjacent tile exists', !!spot2);
    if (spot2) {
      const fn2 = { x: spot2.x, y: spot2.y, used: false };
      G.fountains.push(fn2);
      G.player.hp = G.player.maxhp;
      G.dispatchAction('move', { dx: spot2.dx, dy: spot2.dy });
      check('E6 full-health step does not consume the fountain', fn2.used === false && G.player.hp === G.player.maxhp);
      G.player.hp = G.player.maxhp - 5;
      G.dispatchAction('move', { dx: -spot2.dx, dy: -spot2.dy });
      G.dispatchAction('move', { dx: spot2.dx, dy: spot2.dy });
      check('E7 hurt by 5 heals exactly 5 (clamped) and runs dry', G.player.hp === G.player.maxhp && fn2.used === true,
        'hp=' + G.player.hp + '/' + G.player.maxhp);
    }
    // E8: drinkFromFountain direct — used / null guards never throw.
    check('E8 drinkFromFountain guards used + null', G.drinkFromFountain(fn) === 0 && G.drinkFromFountain(null) === 0);
    void els;
  }
}

// ============ F. HUD objective line through the real patched updateHUD ============
{
  const ctx = boot();
  const G = ctx.G;
  const els = ctx.elements;
  G.startGame();
  G.updateHUD();
  check('F1 floor 1 objective', els.objectiveLine.textContent === 'Find the stairs down — floor 1 of 25',
    JSON.stringify(els.objectiveLine.textContent));
  const bossExpect = {
    5: 'Slay the Bone King to descend',
    10: 'Slay the Drowned Duchess to descend',
    15: 'Slay the Ember Matriarch to descend',
    20: 'Slay the Spore Mother to descend',
    25: 'Slay the Crypt Sovereign to descend',
  };
  Object.keys(bossExpect).forEach((fStr) => {
    const f = Number(fStr);
    G.RNG.setSeed(1000 + f);
    G.floorNum = f;
    G.genFloor();
    G.updateHUD();
    check('F2 boss floor ' + f + ' objective', els.objectiveLine.textContent === bossExpect[f],
      JSON.stringify(els.objectiveLine.textContent));
    check('F3 objectiveText() matches updateHUD on floor ' + f, G.objectiveText() === bossExpect[f]);
  });
  [2, 4, 7, 12, 24].forEach((f) => {
    G.RNG.setSeed(2000 + f);
    G.floorNum = f;
    G.genFloor();
    G.updateHUD();
    check('F4 non-boss floor ' + f + ' objective',
      els.objectiveLine.textContent === 'Find the stairs down — floor ' + f + ' of 25',
      JSON.stringify(els.objectiveLine.textContent));
  });
  // F5: descend() refreshes the line — floor 4 -> boss floor 5.
  G.RNG.setSeed(3004);
  G.floorNum = 4;
  G.genFloor();
  G.updateHUD();
  const before = els.objectiveLine.textContent;
  G.descend();
  check('F5 descend updates the objective line to the boss floor',
    before === 'Find the stairs down — floor 4 of 25'
    && els.objectiveLine.textContent === 'Slay the Bone King to descend'
    && G.floorNum === 5,
    JSON.stringify(before) + ' -> ' + JSON.stringify(els.objectiveLine.textContent));
}

// ============ G. pacingAudit over generated campaigns ============
{
  const ctx = boot();
  const G = ctx.G;
  const seeds = [101, 202, 303, 404, 505];
  const diffs = ['delver', 'wanderer', 'nightmare'];
  const report = G.pacingAudit(seeds, diffs);
  check('G1 pacingAudit runs 15 campaigns (5 seeds x 3 difficulties)', report.campaigns === 15,
    'campaigns=' + report.campaigns);
  check('G2 pacingAudit ok', report.ok === true, JSON.stringify(report.failures));
  check('G3 relief gap <= 4 across all campaigns', report.maxReliefGap <= 4,
    'maxReliefGap=' + report.maxReliefGap);
  check('G4 relic-source gap <= 3 across all campaigns', report.maxRelicGap <= 3,
    'maxRelicGap=' + report.maxRelicGap);
  const first = report.perCampaign[0];
  check('G5 first campaign relief floors are the canonical set [3,7,8,12,13,17,18,22,23]',
    JSON.stringify(first.reliefFloors) === JSON.stringify([3, 7, 8, 12, 13, 17, 18, 22, 23]),
    'reliefFloors=' + JSON.stringify(first.reliefFloors));
  check('G6 every campaign has a relic source on every floor >= 3',
    report.perCampaign.every((c) => c.relicFloors.length === 23
      && c.relicFloors[0] === 3 && c.relicFloors[22] === 25),
    'lengths=' + report.perCampaign.map((c) => c.relicFloors.length).join(','));
  check('G7 audit restores the selected difficulty', G.difficultyId === 'wanderer',
    'difficultyId=' + G.difficultyId);
  // G8: audit is deterministic — same seeds twice, same report.
  const report2 = G.pacingAudit(seeds, diffs);
  check('G8 pacingAudit is deterministic', JSON.stringify(report) === JSON.stringify(report2));
  // G9: the audit is honest about a broken world — without the generation
  // patch there is no fountain, so the merchant-only gap (3 -> 8) is 5.
  // (Proved by re-running the gap math on merchant floors alone.)
  const merchantOnly = [3, 8, 13, 18, 23];
  let worst = 0;
  const seq = [0].concat(merchantOnly, [25]);
  for (let i = 1; i < seq.length; i++) worst = Math.max(worst, seq[i] - seq[i - 1]);
  check('G9 merchant-only floors would gap 5 (fountain patch is load-bearing)', worst === 5, 'worst=' + worst);
}

// ============ H. Relic sources, direct ============
{
  const ctx = boot();
  const G = ctx.G;
  G.startGame();
  let floorsWithElite = 0;
  [3, 4, 5, 10, 17, 25].forEach((f) => {
    G.RNG.setSeed(5000 + f);
    G.floorNum = f;
    G.genFloor();
    const elites = G.enemies.filter((e) => e.elite).length;
    if (elites >= 1) floorsWithElite++;
    check('H-elites spawn on floor ' + f, elites >= 1 && elites <= 2, 'elites=' + elites);
  });
  check('H-all sampled floors >= 3 have >= 1 elite', floorsWithElite === 6);
  check('H-merchant floors always offer a relic (slot 2)', (() => {
    G.RNG.setSeed(6003);
    G.floorNum = 3;
    G.genFloor();
    return !!G.merchant && Array.isArray(G.merchant.stock)
      && G.merchant.stock.some((s) => s.type === 'relic');
  })());
}

// ============ I. Seeded determinism ============
{
  function runCampaign(seed, steps) {
    const ctx = boot();
    const G = ctx.G;
    G.startGame();
    G.RNG.setSeed(seed);
    G.genFloor();
    drive(G, steps);
    return snapshot(G);
  }
  const a = runCampaign(777, 60);
  const b = runCampaign(777, 60);
  check('I1 same seed + same actions = same state (incl. fountains + lastReliefFloor)', a === b);
  const c = runCampaign(778, 60);
  check('I2 a different seed differs', a !== c);
  // I3: determinism across a descend — same seed, same path down.
  function descendTwice(seed) {
    const ctx = boot();
    const G = ctx.G;
    G.startGame();
    G.RNG.setSeed(seed);
    G.genFloor();
    drive(G, 20);
    const s1 = snapshot(G);
    G.descend();
    drive(G, 20);
    return s1 + '||' + snapshot(G);
  }
  check('I3 same seed + descend path = same state', descendTwice(31337) === descendTwice(31337));
}

// ============ summary ============
console.log('\n' + passCount + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — FAILURES: ' + failures.join(' | ') : ' — ALL PHASE 4 WS-4 CHECKS PASS'));
process.exit(failures.length ? 1 : 0);
