// Debug: replicate ws3 DETERM and show the trap mechanism behind its
// flakiness. Two variants per trial: (a) verbatim setup (traps survive
// openRoom, placed from the Math.random-seeded genFloor stream);
// (b) traps cleared after openRoom (removes the nondeterministic input).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = '/home/hatch/workspace/dungeon-crawler-worktrees/ws-mc9-sot';
const { boot, gameScript } = require(ROOT + '/tests/harness/vm-boot.cjs');
const SPEC_PATH = path.join(ROOT, 'docs', 'release', 'PHASE3-PATCHES-ws3.md');
const specText = fs.readFileSync(SPEC_PATH, 'utf8');
function extractPatch(label) {
  const re = new RegExp('<!-- PATCH-CODE: ' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' -->\\n```js\\n([\\s\\S]*?)\\n```\\n<!-- /PATCH-CODE -->');
  const m = specText.match(re);
  return m ? m[1] : null;
}
const patchedEnemyTurn = extractPatch('combat.js:enemyTurn');
const patchedPlayerAttack = extractPatch('combat.js:playerAttack');
function bootPatched() {
  const G = boot(gameScript());
  vm.runInContext(patchedEnemyTurn, G, { filename: 'PATCHED-enemyTurn' });
  vm.runInContext(patchedPlayerAttack, G, { filename: 'PATCHED-playerAttack' });
  return { G };
}
function openRoom(G, px, py, enemies) {
  G.startGame();
  for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) G.grid[y][x] = 1;
  G.player.x = px; G.player.y = py;
  G.player.hp = 500; G.player.maxhp = 500; G.player.potions = 99;
  G.stairs = null; G.items = [];
  G.enemies = enemies;
  G.turnCount = 0;
}
function scriptedRun(seed, clearTraps) {
  const { G } = bootPatched();
  const types = ['archer', 'charger', 'acolyte', 'molefiend', 'wraith', 'ogre',
    'cultist', 'imp', 'guardian', 'sporefiend', 'thief', 'aegis'];
  G.floorNum = 12;
  const list = types.map((t, i) => G.makeEnemy(t, 5 + (i % 6), 3 + Math.floor(i / 6)));
  openRoom(G, 13, 8, list);
  G.floorNum = 12;
  G.RNG.setSeed(seed);
  G.player.weaponIdx = 2;
  const trapsBefore = (G.traps || []).map(function (t) { return t.x + ',' + t.y; }).join(' ');
  if (clearTraps && typeof G.traps !== 'undefined') G.traps = [];
  const moves = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [1, 0], [0, 1], [0, 1],
    [-1, 0], [0, -1], [1, 0], [0, 1], [1, 0], [-1, 0], [0, -1], [0, 1]];
  for (let i = 0; i < moves.length; i++) {
    G.tryMove(moves[i][0], moves[i][1]);
    if (G.gameState !== 'playing') break;
  }
  return {
    snap: JSON.stringify({
      player: [G.player.x, G.player.y, G.player.hp, G.player.potions],
      enemies: G.enemies.map((e) => [e.type, e.x, e.y, e.hp, e.telegraph]),
      kills: G.kills, gold: G.gold, turns: G.turnCount, state: G.gameState,
    }),
    traps: trapsBefore,
  };
}
for (let trial = 1; trial <= 4; trial++) {
  const a = scriptedRun(777, false), b = scriptedRun(777, false);
  console.log('trial ' + trial + ' verbatim: ' + (a.snap === b.snap ? 'IDENTICAL' : 'DIFFER')
    + ' | trapsA=[' + a.traps + '] trapsB=[' + b.traps + ']');
  const c = scriptedRun(777, true), d = scriptedRun(777, true);
  console.log('trial ' + trial + ' traps-cleared: ' + (c.snap === d.snap ? 'IDENTICAL' : 'DIFFER'));
}
