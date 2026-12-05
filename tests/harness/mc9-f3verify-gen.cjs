'use strict';
// MC9 Addendum Group C (MC-068/MC-081) — generation census, floors 1-6.
// Revalidates the F3/F4 count curve + elite introduction on the KEEP base
// (ws-mc9-sovereign @ 1df2976: P1+P2+P3 retune + telegraph fix + Sovereign
// HP 180). Extends the Step 1 E0 census (floors 1-4) to floors 5-6 and
// adds per-elite HP/atk detail (elite strength was not specifically
// evaluated before). Diagnostic only; no game-code changes.
// Run: node tests/harness/mc9-f3verify-gen.cjs
// Output: verify/mc9-f3verify/gen-census.json
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { gameScript } = require('./load-game.cjs');

const ROOT = path.join(__dirname, '..', '..');
const script = gameScript();

// Boot stub copied from tests/harness/mc-phase8-integration.cjs (stub DOM).
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: { add: (c) => el._cls.add(c), remove: (c) => el._cls.delete(c), contains: (c) => el._cls.has(c) },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
    querySelector: () => null, querySelectorAll: () => [], focus: () => {},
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
function boot(sc) {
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
  ids.forEach((id) => { elements[id] = makeEl(id, {}); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, {}),
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', {}), title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 }, document: documentStub,
    navigator: { getGamepads: () => [] }, window: null,
    addEventListener: () => {}, requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {}, AudioContext: undefined,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(sc, sandbox, { filename: 'mc9-step1-gen' });
  return sandbox;
}

function floorNeighbours(G, x, y) {
  let n = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (G.isFloor(x + dx, y + dy)) n++;
  return n;
}

const rows = [];
for (const diff of ['wanderer', 'nightmare']) {
  for (let seed = 1; seed <= 100; seed++) {
    const G = boot(script);
    G.setDifficulty(diff);
    G.resetRun('knight');
    G.RNG.setSeed(seed);
    for (let f = 1; f <= 6; f++) {
      G.floorNum = f;
      G.genFloor();
      let floorTiles = 0;
      for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) if (G.grid[y][x] === G.TILE_FLOOR) floorTiles++;
      const types = {};
      let elites = 0, within12 = 0, minD = 99, corridorEnemies = 0;
      const eliteStats = [];
      for (const e of G.enemies) {
        types[e.type] = (types[e.type] || 0) + 1;
        if (e.elite) { elites++; eliteStats.push({ type: e.type, hp: e.hp, maxhp: e.maxhp, atk: e.atk }); }
        const d = G.dist(e.x, e.y, G.player.x, G.player.y);
        if (d <= 12) within12++;
        if (d < minD) minD = d;
        if (floorNeighbours(G, e.x, e.y) <= 2) corridorEnemies++;
      }
      const potions = G.items.filter((i) => i.kind === 'potion').length;
      const goldPiles = G.items.filter((i) => i.kind === 'gold');
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      const mXY = G.merchant ? { x: G.merchant.x, y: G.merchant.y } : null;
      const sXY = G.stairs ? { x: G.stairs.x, y: G.stairs.y } : null;
      const wXY = weapons.length ? { x: weapons[0].x, y: weapons[0].y } : null;
      rows.push({
        diff, seed, floor: f, gameCommit: '1df29760361adf09b6fb3c7e082760d4aed32a16',
        enemies: G.enemies.length, types, elites, eliteStats,
        boss: G.enemies.filter((e) => e.boss).length,
        within12, minSpawnDist: minD, corridorEnemies,
        floorTiles, potions, goldPiles: goldPiles.length,
        goldTotal: goldPiles.reduce((a, g) => a + g.amt, 0),
        traps: (G.traps || []).length,
        merchant: !!G.merchant,
        merchantXY: mXY, stairsXY: sXY,
        merchantDistToStairs: (mXY && sXY) ? Math.abs(mXY.x - sXY.x) + Math.abs(mXY.y - sXY.y) : null,
        weaponDueIdx: G.genWeaponDueIdx,
        weaponPlaced: weapons.map((w) => w.idx),
        weaponXY: wXY,
        weaponDistToPlayer: wXY ? Math.abs(wXY.x - G.player.x) + Math.abs(wXY.y - G.player.y) : null,
        weaponDistToStairs: (wXY && sXY) ? Math.abs(wXY.x - sXY.x) + Math.abs(wXY.y - sXY.y) : null,
        genAttempts: G.lastGenAttempts,
      });
    }
  }
}

const outDir = path.join(ROOT, 'verify', 'mc9-f3verify');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'gen-census.json'), JSON.stringify(rows, null, 1));

// Summarise.
for (const diff of ['wanderer', 'nightmare']) {
  for (let f = 1; f <= 6; f++) {
    const sub = rows.filter((r) => r.diff === diff && r.floor === f);
    const mean = (k) => (sub.reduce((a, r) => a + r[k], 0) / sub.length).toFixed(2);
    const dist = {};
    for (const r of sub) dist[r.enemies] = (dist[r.enemies] || 0) + 1;
    const typeTotals = {};
    for (const r of sub) for (const t in r.types) typeTotals[t] = (typeTotals[t] || 0) + r.types[t];
    const merchRows = sub.filter((r) => r.merchantDistToStairs !== null);
    const merchAdj = merchRows.filter((r) => r.merchantDistToStairs <= 2).length;
    const wRows = sub.filter((r) => r.weaponDistToPlayer !== null);
    const allElites = sub.flatMap((r) => r.eliteStats);
    const eliteHp = allElites.length ? (allElites.reduce((a, e) => a + e.hp, 0) / allElites.length).toFixed(1) : 'n/a';
    const eliteAtk = allElites.length ? (allElites.reduce((a, e) => a + e.atk, 0) / allElites.length).toFixed(2) : 'n/a';
    const eliteTypes = {};
    for (const e of allElites) eliteTypes[e.type] = (eliteTypes[e.type] || 0) + 1;
    console.log(`${diff} F${f}: enemies mean ${mean('enemies')} dist ${JSON.stringify(dist)} | elites mean ${mean('elites')} (n=${allElites.length}, meanHP ${eliteHp}, meanAtk ${eliteAtk}, types ${JSON.stringify(eliteTypes)}) | boss ${sub.reduce((a, r) => a + r.boss, 0)} | within12 mean ${mean('within12')} | minSpawnDist mean ${mean('minSpawnDist')} | corridorEnemies mean ${mean('corridorEnemies')} | floorTiles mean ${mean('floorTiles')} | potions mean ${mean('potions')} | goldTotal mean ${mean('goldTotal')} | traps mean ${mean('traps')} | merchant ${sub.filter((r) => r.merchant).length}/100 | merchant<=2fromStairs ${merchAdj}/${merchRows.length} | weaponDue ${JSON.stringify([...new Set(sub.map((r) => r.weaponDueIdx))])} | weaponDistToPlayer mean ${wRows.length ? (wRows.reduce((a, r) => a + r.weaponDistToPlayer, 0) / wRows.length).toFixed(2) : 'n/a'} | types ${JSON.stringify(typeTotals)}`);
  }
}
console.log('rows=' + rows.length + ' -> verify/mc9-f3verify/gen-census.json');
