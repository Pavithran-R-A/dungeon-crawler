'use strict';
// Phase 8 WS-4 — in-process seed screener for the TARGETED live probes.
//
// Runs the SAME shared skilled-bot policy (verify/phase8-bot-policy.cjs)
// in-process (vm sandbox, same shape as tests/harness/mc-phase4-balance.cjs)
// over candidate seeds, to find:
//   (a) seeds where the bot WINS (for targeted live-victory probes), and
//   (b) seeds where the bot dies fast (for targeted live-death probes).
// Screening only SELECTS seeds. The live victory/death itself is still
// proven by real input events in the Electron game
// (verify/drive-phase8-100.cjs --mode targeted); a screened seed that
// fails live is reported as failing live, never papered over.
//
// Usage:
//   node verify/screen-ws4-seeds.cjs [seedBase] [count] [turnCap]
// Defaults: seedBase 81001, count 200, turnCap 1200.
// Prints one line per winning seed and a summary; exits 0.

const vm = require('vm');
const policy = require('./phase8-bot-policy.cjs');
const { gameScript } = require('../tests/harness/load-game.cjs');

const SEED_BASE = Number(process.argv[2] || '81001');
const COUNT = Number(process.argv[3] || '200');
const TURN_CAP = Number(process.argv[4] || '1200');

const script = gameScript();

// ---- minimal DOM stub (same shape as mc-phase4-balance.cjs) ----
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: { add: (c) => el._cls.add(c), remove: (c) => el._cls.delete(c), contains: (c) => el._cls.has(c) },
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

function boot() {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'buildSummaryLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
    'boonLine', 'dailyInfo', 'seedInput', 'dailyBtn', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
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
  vm.runInContext(script, sandbox, { filename: 'screen-ws4-seeds' });
  return sandbox;
}

function snapshot(G) {
  return {
    x: G.player.x, y: G.player.y, hp: G.player.hp, maxhp: G.player.maxhp, potions: G.player.potions,
    enemies: G.enemies.map((e) => ({ x: e.x, y: e.y, hp: e.hp, boss: !!e.boss, elite: !!e.elite })),
    stairs: G.stairs ? { x: G.stairs.x, y: G.stairs.y } : null,
    grid: G.grid, floor: G.floorNum, bossFloor: G.isBossFloor(G.floorNum),
    merchant: (typeof G.merchant !== 'undefined' && G.merchant) ? { x: G.merchant.x, y: G.merchant.y } : null,
    merchantOpen: !!G.merchantOpen, kills: G.kills, turns: G.turnCount,
  };
}

function runSeed(G, seed, difficulty, classId) {
  G.setDifficulty(difficulty);
  G.resetRun(classId, seed);
  const stuck = new policy.StuckDetector();
  let prevPos = null;
  let actions = 0;
  while (G.gameState === 'playing' && actions < TURN_CAP) {
    const snap = snapshot(G);
    const stalled = stuck.observe(snap);
    if (stalled) return { outcome: 'stalled', reason: stalled, floor: G.floorNum, turns: G.turnCount, kills: G.kills };
    const d = policy.decide(Object.assign({}, snap, {
      prevX: prevPos ? prevPos.x : undefined, prevY: prevPos ? prevPos.y : undefined,
    }));
    prevPos = { x: snap.x, y: snap.y };
    if (d.kind === 'drink') G.dispatchAction('drink');
    else if (d.kind === 'close-merchant') { /* vm has no Escape path; merchant never opens in vm (no bump into it: BFS avoids the tile) */ return { outcome: 'stalled', reason: 'merchant-open', floor: G.floorNum, turns: G.turnCount, kills: G.kills }; }
    else if (d.kind === 'attack' || d.kind === 'move') G.dispatchAction('move', { dx: d.dx, dy: d.dy });
    else return { outcome: 'stalled', reason: 'no-move', floor: G.floorNum, turns: G.turnCount, kills: G.kills };
    actions++;
  }
  if (G.gameState === 'playing') return { outcome: 'stalled', reason: 'turn-cap', floor: G.floorNum, turns: G.turnCount, kills: G.kills };
  return { outcome: G.gameState === 'won' ? 'won' : 'dead', floor: G.floorNum, turns: G.turnCount, kills: G.kills };
}

const G = boot();
const wins = { delver: [] };
const outcomes = {};
for (let i = 0; i < COUNT; i++) {
  const seed = SEED_BASE + i;
  // Targeted victories: Delver / Knight (easiest cell).
  const v = runSeed(G, seed, 'delver', 'knight');
  const k = v.outcome + (v.reason ? ':' + v.reason : '');
  outcomes[k] = (outcomes[k] || 0) + 1;
  if (v.outcome === 'won') { wins.delver.push({ seed, ...v }); console.log('WIN delver/knight seed=' + seed + ' turns=' + v.turns + ' kills=' + v.kills); }
}
console.log('---');
console.log('screened ' + COUNT + ' seeds (' + SEED_BASE + '..' + (SEED_BASE + COUNT - 1) + '), turnCap ' + TURN_CAP);
console.log('delver/knight wins: ' + wins.delver.length + ' -> ' + JSON.stringify(wins.delver.map((w) => w.seed)));
console.log('outcome distribution: ' + JSON.stringify(outcomes));
