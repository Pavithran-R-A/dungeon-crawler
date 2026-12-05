'use strict';
// MC9 F6 / deep-approach diagnosis — generation census (diagnostic only,
// no game-code changes). Floors 1..25, sequential per seed so the relief
// tracker (lastReliefFloor) sees a real run's history (bossdoor census
// lesson: per-floor-isolated generation wrongly grows a fountain on every
// floor >= 4). Fresh knight run per seed, seeds 1..100, wanderer +
// nightmare. Records what genFloor actually places per floor: actual
// enemies vs nominal, type histogram, elites (+mean elite HP/atk),
// within-12 alerted, min spawn distance, potions, gold, traps (+kinds),
// merchant/fountain presence, weapon-due idx, lastReliefFloor.
// Run: node tests/harness/mc9-f6diag-gen.cjs  (from the ws-mc9-f3 worktree)
const fs = require('fs');
const path = require('path');
const { boot, script } = require('./vm-boot.cjs');

const ROOT = path.join(__dirname, '..', '..');

function nominalFor(f) {
  if ([5, 10, 15, 20, 25].indexOf(f) !== -1) return 'boss+3';
  if (f === 1) return 3;
  if (f === 2) return 5;
  if (f === 3) return 6;
  if (f === 4) return 8;
  // WS-F6DIAG band fix: F6 10, F7 12, F8 14, F9 16 (was 2f: 12/14/16/18).
  if (f === 6) return 10;
  if (f === 7) return 12;
  if (f === 8) return 14;
  if (f === 9) return 16;
  return 2 * f;
}

const rows = [];
for (const diff of ['wanderer', 'nightmare']) {
  for (let seed = 1; seed <= 100; seed++) {
    const G = boot(script);
    G.setDifficulty(diff);
    G.resetRun('knight');
    G.RNG.setSeed(seed);
    for (let f = 1; f <= 25; f++) {
      G.floorNum = f;
      G.genFloor();
      let floorTiles = 0;
      for (let y = 0; y < G.ROWS; y++) for (let x = 0; x < G.COLS; x++) if (G.grid[y][x] === G.TILE_FLOOR) floorTiles++;
      const types = {};
      let elites = 0, eliteHp = 0, eliteAtk = 0, within12 = 0, minD = 99;
      for (const e of G.enemies) {
        types[e.type] = (types[e.type] || 0) + 1;
        if (e.elite) { elites++; eliteHp += e.hp; eliteAtk += e.atk; }
        const d = G.dist(e.x, e.y, G.player.x, G.player.y);
        if (d <= 12) within12++;
        if (d < minD) minD = d;
      }
      const potions = G.items.filter((i) => i.kind === 'potion').length;
      const goldPiles = G.items.filter((i) => i.kind === 'gold');
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      const mXY = G.merchant ? { x: G.merchant.x, y: G.merchant.y } : null;
      const sXY = G.stairs ? { x: G.stairs.x, y: G.stairs.y } : null;
      const wXY = weapons.length ? { x: weapons[0].x, y: weapons[0].y } : null;
      const trapKinds = {};
      for (const t of (G.traps || [])) trapKinds[t.kind] = (trapKinds[t.kind] || 0) + 1;
      rows.push({
        diff, seed, floor: f,
        biome: (typeof G.getBiomeForFloor === 'function') ? G.getBiomeForFloor(f).shortId : null,
        nominal: nominalFor(f),
        enemies: G.enemies.length, types, elites,
        meanEliteHp: elites ? +(eliteHp / elites).toFixed(1) : null,
        meanEliteAtk: elites ? +(eliteAtk / elites).toFixed(2) : null,
        within12, minSpawnDist: minD,
        floorTiles, potions,
        goldPiles: goldPiles.length,
        goldTotal: goldPiles.reduce((a, g) => a + g.amt, 0),
        traps: (G.traps || []).length, trapKinds,
        merchant: !!G.merchant,
        merchantDistToStairs: (mXY && sXY) ? Math.abs(mXY.x - sXY.x) + Math.abs(mXY.y - sXY.y) : null,
        fountains: (G.fountains || []).length,
        lastReliefFloor: G.lastReliefFloor,
        weaponDueIdx: G.genWeaponDueIdx,
        weaponPlaced: weapons.map((w) => w.idx),
        weaponDistToPlayer: wXY ? Math.abs(wXY.x - G.player.x) + Math.abs(wXY.y - G.player.y) : null,
        genAttempts: G.lastGenAttempts,
      });
    }
  }
}

const outDir = path.join(ROOT, 'verify', 'mc9-f6diag');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'gen-census-f1-f25.json'), JSON.stringify(rows, null, 1));

for (const diff of ['wanderer', 'nightmare']) {
  for (let f = 1; f <= 25; f++) {
    const sub = rows.filter((r) => r.diff === diff && r.floor === f);
    const mean = (k) => (sub.reduce((a, r) => a + r[k], 0) / sub.length).toFixed(2);
    const typeTotals = {};
    for (const r of sub) for (const t in r.types) typeTotals[t] = (typeTotals[t] || 0) + r.types[t];
    console.log(`${diff} F${f} (${sub[0].biome}, nom ${sub[0].nominal}): enemies mean ${mean('enemies')} | elites mean ${mean('elites')} (hp ${mean('meanEliteHp')} atk ${mean('meanEliteAtk')}) | within12 mean ${mean('within12')} | minSpawnDist mean ${mean('minSpawnDist')} | potions mean ${mean('potions')} | goldTotal mean ${mean('goldTotal')} | traps mean ${mean('traps')} | merchant ${sub.filter((r) => r.merchant).length}/100 | fountains ${sub.filter((r) => r.fountains > 0).length}/100 | lastRelief ${sub[0].lastReliefFloor} | weaponDue ${JSON.stringify([...new Set(sub.map((r) => r.weaponDueIdx))])} | types ${JSON.stringify(typeTotals)}`);
  }
}
console.log('rows=' + rows.length + ' -> verify/mc9-f6diag/gen-census-f1-f25.json');
