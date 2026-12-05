'use strict';
// THE MOSSY CRYPT — MC9 Addendum Group A render regression (MC-066 + MC-067).
//
// Boots the real game with a RECORDING canvas context (every fillRect /
// strokeRect / fillText / strokeText call is captured with the active
// fillStyle), places each boss in turn on an open floor with its
// telegraph set, calls draw(), and asserts:
//   MC-066: the danger-tile fills drawn while a telegraph is set are
//     EXACTLY the tiles the combat code would strike — i.e. the tiles
//     (x,y) with 1 <= dist((x,y), boss) <= specialRange — and NO danger
//     tile is drawn when no telegraph is set. Render and damage share
//     one source of truth: src/combat/bosses.js bossDangerTiles() /
//     bossSpecialHits(); the test recomputes the expected set from
//     bossSpecialHits itself, so a renderer that invented its own
//     geometry would fail.
//   MC-067: the HP label drawn above each boss carries THAT boss's own
//     name (upper-cased e.name), never another boss's name.
// Runs for every boss x difficulty (difficulty scales hp/atk, never
// the geometry — asserted anyway). Exit 0 iff every check passes.
// Run: node tests/harness/mc9-counterplay-render.cjs
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { gameScript } = require('./load-game.cjs');

const BOSS_FLOORS = [5, 10, 15, 20, 25];
const BOSS_NAMES = {
  5: 'THE BONE KING', 10: 'THE DROWNED DUCHESS', 15: 'THE EMBER MATRIARCH',
  20: 'THE SPORE MOTHER', 25: 'THE CRYPT SOVEREIGN',
};
const DIFFS = ['delver', 'wanderer', 'nightmare'];
// The danger-tile fill style the renderer must use (must stay distinct
// from every other fillStyle the board draws, so the test can isolate
// danger fills from floor/wall/HP-bar fills).
const DANGER_STYLE = 'rgba(255,60,40,0.32)';

let failures = [];
let passes = 0;
function check(name, ok, extra = '') {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
}

// Recording 2D context: property sets are remembered; calls are logged
// with the style/font active at call time.
function recordingCtx() {
  const calls = [];
  const state = { fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, textAlign: '', textBaseline: '' };
  const gradStub = { addColorStop: () => {} };
  const ctx = new Proxy({}, {
    get: (t, p) => {
      if (p === 'calls') return calls;
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
      if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
      if (p === 'measureText') return () => ({ width: 10 });
      if (p in state) return state[p];
      if (typeof p === 'string') {
        return (...a) => {
          calls.push({ method: p, args: a.slice(), fillStyle: state.fillStyle, strokeStyle: state.strokeStyle, font: state.font });
          return undefined;
        };
      }
      return undefined;
    },
    set: (t, p, v) => { if (p in state) state[p] = v; return true; },
  });
  return ctx;
}

function makeEl(id, ctx) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], value: '',
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: { add: (c) => el._cls.add(c), remove: (c) => el._cls.delete(c), contains: (c) => el._cls.has(c) },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctx,
    querySelector: () => null, querySelectorAll: () => [], focus: () => {},
  };
  return el;
}

function bootRecording() {
  const ctx = recordingCtx();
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
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn', 'bossTelegraphStat', 'bossTelegraphLine'];
  ids.forEach((id) => { elements[id] = makeEl(id, ctx); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, ctx),
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', ctx),
    title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub, navigator: { getGamepads: () => [] },
    window: null, addEventListener: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    AudioContext: undefined, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(gameScript(), sandbox, { filename: 'mc9-counterplay-render' });
  return { G: sandbox, ctx };
}

// Set up one boss on an open floor, hero adjacent, telegraph as asked.
function setupBoss(G, floor, diff, telegraph) {
  G.setDifficulty(diff);
  G.resetRun('knight', 7);
  G.RNG.setSeed(7);
  G.floorNum = floor;
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) { G.grid.push([]); for (let x = 0; x < G.COLS; x++) G.grid[y].push(G.TILE_FLOOR); }
  let boss;
  if (floor === 5) boss = G.makeEnemy('king', 12, 10);
  else boss = G.makeBoss(floor, 12, 10);
  boss = G.applyDifficultyToEnemy(boss);
  boss.telegraph = telegraph;
  boss.alerted = true;
  G.enemies = [boss];
  G.items = []; G.stairs = null; G.traps = [];
  G.player.x = 11; G.player.y = 10;
  G.gameState = 'playing'; G.turnCount = 0;
  if (typeof G.resize === 'function') G.resize();
  return boss;
}

// Danger fills recorded in this frame, converted back to tile coords.
function dangerTilesDrawn(G, ctx) {
  const tile = G.tile, offX = G.offX, offY = G.offY;
  const out = [];
  for (const c of ctx.calls) {
    if (c.method !== 'fillRect' || c.fillStyle !== DANGER_STYLE) continue;
    const tx = Math.round((c.args[0] - offX) / tile);
    const ty = Math.round((c.args[1] - offY) / tile);
    const w = Math.round(c.args[2] / tile), h = Math.round(c.args[3] / tile);
    if (w === 1 && h === 1) out.push(tx + ',' + ty);
  }
  return out.sort();
}
// HP labels drawn this frame: fillText texts starting with digits.
function hpLabelsDrawn(ctx) {
  return ctx.calls.filter((c) => c.method === 'fillText' && /^\d+ /.test(String(c.args[0]))).map((c) => String(c.args[0]));
}

for (const floor of BOSS_FLOORS) {
  for (const diff of DIFFS) {
    // --- telegraph SET: danger tiles must equal the damage geometry.
    {
      const { G, ctx } = bootRecording();
      const boss = setupBoss(G, floor, diff, true);
      ctx.calls.length = 0;
      G.draw(1000);
      // Expected set, derived from the COMBAT predicate (the damage
      // geometry), not from the renderer: every hero-occupiable tile
      // the special would strike, excluding the boss's own tile.
      const expected = [];
      const range = (typeof boss.specialRange === 'number') ? boss.specialRange : 1;
      for (let dx = -range; dx <= range; dx++) {
        for (let dy = -range; dy <= range; dy++) {
          if (dx === 0 && dy === 0) continue;
          if (Math.abs(dx) + Math.abs(dy) > range) continue;
          const x = boss.x + dx, y = boss.y + dy;
          const hits = (typeof G.bossSpecialHits === 'function')
            ? G.bossSpecialHits(boss, x, y)
            : (G.dist(x, y, boss.x, boss.y) <= range);
          if (hits) expected.push(x + ',' + y);
        }
      }
      expected.sort();
      const drawn = dangerTilesDrawn(G, ctx);
      check('MC-066 ' + BOSS_NAMES[floor] + '/' + diff + ': danger tiles == damage tiles',
        JSON.stringify(drawn) === JSON.stringify(expected),
        'drawn=[' + drawn.join(' ') + '] expected=[' + expected.join(' ') + ']');
      const labels = hpLabelsDrawn(ctx);
      check('MC-067 ' + BOSS_NAMES[floor] + '/' + diff + ': label carries its own name',
        labels.length === 1 && labels[0] === boss.hp + ' ' + BOSS_NAMES[floor],
        'labels=[' + labels.join(' | ') + '] hp=' + boss.hp);
      const otherNames = Object.values(BOSS_NAMES).filter((n) => n !== BOSS_NAMES[floor]);
      check('MC-067 ' + BOSS_NAMES[floor] + '/' + diff + ': label carries no other boss name',
        !labels.some((l) => otherNames.some((n) => l.indexOf(n) !== -1)),
        'labels=[' + labels.join(' | ') + ']');
    }
    // --- telegraph CLEAR: no danger tile may be drawn.
    {
      const { G, ctx } = bootRecording();
      setupBoss(G, floor, diff, false);
      ctx.calls.length = 0;
      G.draw(1000);
      const drawn = dangerTilesDrawn(G, ctx);
      check('MC-066 ' + BOSS_NAMES[floor] + '/' + diff + ': no danger tiles without a telegraph',
        drawn.length === 0, 'drawn=[' + drawn.join(' ') + ']');
    }
  }
}

console.log('\nMC9 COUNTERPLAY RENDER: ' + passes + ' passed, ' + failures.length + ' FAILED' + (failures.length ? ': ' + failures.join('; ') : ''));
process.exit(failures.length ? 1 : 0);
