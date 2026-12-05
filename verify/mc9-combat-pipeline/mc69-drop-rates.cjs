'use strict';
// THE MOSSY CRYPT — MC-069 drop-rate measurement (Group B).
//
// Samples the kill potion-drop rate per kill path (primary, pierce,
// bomb, blast) over n seeded trials each and reports the observed rate
// with a 95% Wilson/normal CI. One trial = one forced kill with a
// fresh seed; the potion is counted only on the death tile of the
// enemy killed BY THAT PATH (the primary target's own drop is ignored
// for the pierce/blast trials).
//
// Usage: node verify/mc9-combat-pipeline/mc69-drop-rates.cjs [n] [out.json]
// Defaults: n=2000, out=verify/mc9-combat-pipeline/mc69-drop-rates.json
// Exits 0; the JSON carries the verdict per path (PASS = rate within
// the 95% CI of 0.40).

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { gameScript } = require('../../tests/harness/load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');

const N = parseInt(process.argv[2], 10) || 2000;
const OUT = process.argv[3] || path.join(__dirname, 'mc69-drop-rates.json');

const { boot } = require('../../tests/harness/vm-boot.cjs');
const G = boot(gameScript());

function flatFloor(seed) {
  // One boot only: per trial just reseed + reset the minimal state.
  // No genFloor per trial (the board is overridden flat below).
  G.RNG.setSeed(seed);
  G.grid = [];
  for (let y = 0; y < G.ROWS; y++) G.grid.push(new Array(G.COLS).fill(G.TILE_FLOOR));
  G.enemies = [];
  G.items = [];
  G.floats = [];
  G.traps = [];
  G.merchant = null;
  G.stairs = { x: G.COLS - 2, y: G.ROWS - 2 };
  G.player.x = 13; G.player.y = 8;
  G.player.hp = G.player.maxhp;
  G.gameState = 'playing';
  G.floorNum = 1;
}

// Boot once: a single startGame gives us a live player + runStats.
G.startGame();
G.player.classId = 'knight';

function potionsAt(x, y) {
  return G.items.filter((it) => it.kind === 'potion' && it.x === x && it.y === y).length;
}

function trial(pathName, seed) {
  flatFloor(seed);
  G.player.weaponIdx = 0;
  G.player.classId = 'knight';
  if (pathName === 'primary') {
    const foe = G.makeEnemy('skeleton', 14, 8);
    foe.hp = 1; foe.maxhp = 1;
    G.enemies = [foe];
    G.playerAttack(foe);
    return potionsAt(14, 8);
  }
  if (pathName === 'pierce') {
    G.player.weaponIdx = 9; // Ember Axe
    const target = G.makeEnemy('skeleton', 14, 8);
    target.hp = 1; target.maxhp = 1;
    const victim = G.makeEnemy('skeleton', 15, 8);
    victim.hp = 1; victim.maxhp = 1;
    G.enemies = [target, victim];
    G.playerAttack(target);
    return potionsAt(15, 8);
  }
  if (pathName === 'bomb') {
    const foe = G.makeEnemy('skeleton', 14, 8);
    foe.hp = 1; foe.maxhp = 1;
    G.enemies = [foe];
    G.damageEnemy(foe, 8, 'The bomb blasts the ' + foe.name);
    return potionsAt(14, 8);
  }
  if (pathName === 'blast') {
    const wisp = G.makeEnemy('wisp', 18, 8);
    wisp.hp = 1; wisp.maxhp = 1;
    const victim = G.makeEnemy('skeleton', 19, 8);
    victim.hp = 1; victim.maxhp = 1;
    G.enemies = [wisp, victim];
    G.playerAttack(wisp);
    return potionsAt(19, 8);
  }
  throw new Error('unknown path ' + pathName);
}

const results = {};
for (const pathName of ['primary', 'pierce', 'bomb', 'blast']) {
  let drops = 0;
  for (let i = 0; i < N; i++) {
    drops += trial(pathName, 500000 + i * 7919);
    if (i % 500 === 499) G.messages = [];
  }
  const p = drops / N;
  const se = Math.sqrt(p * (1 - p) / N);
  const lo = Math.max(0, p - 1.96 * se);
  const hi = Math.min(1, p + 1.96 * se);
  results[pathName] = {
    n: N, drops, rate: +p.toFixed(4),
    ci95: [+lo.toFixed(4), +hi.toFixed(4)],
    expected: 0.40,
    withinCIof040: lo <= 0.40 && 0.40 <= hi,
  };
  console.log(pathName.padEnd(8) + ' n=' + N + ' drops=' + drops + ' rate=' + p.toFixed(4)
    + ' 95%CI=[' + lo.toFixed(4) + ', ' + hi.toFixed(4) + ']'
    + ' within-CI-of-0.40: ' + results[pathName].withinCIof040);
}

const out = {
  generated: new Date().toISOString(),
  base: 'ws-mc9-combat-pipeline (see report for HEAD)',
  nPerPath: N,
  difficulty: 'wanderer (potionDropMult=1)',
  paths: results,
  verdict: Object.values(results).every((r) => r.withinCIof040)
    ? 'PASS — all paths within 95% CI of 0.40'
    : 'FAIL — at least one path outside 95% CI of 0.40',
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(out.verdict + ' -> ' + OUT);
