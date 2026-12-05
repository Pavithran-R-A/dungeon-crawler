'use strict';
// THE MOSSY CRYPT — MC9 Addendum Group D reproduction harness.
//
// Revalidates MC-073 (merchant rerolls), MC-075 (custom seed in daily
// results), MC-076 (daily comparability) against the branch HEAD
// BEFORE any fix, using the shared vm boot (tests/harness/vm-boot.cjs).
//
// Usage: node verify/mc9-economy-daily-repro.cjs
// Exits 0 when the harness itself ran cleanly (findings are reported,
// not asserted as passes — read the verdict lines + the JSON output).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { boot, script } = require('../tests/harness/vm-boot.cjs');

const out = { head: null, mc073: {}, mc075: {}, mc076: {} };

function stockSig(stock) {
  if (!stock) return null;
  return stock.map((e) => {
    if (!e) return 'null';
    return (e.sold ? 'SOLD:' : '') + e.type + ':' + e.name +
      (typeof e.idx === 'number' ? '#' + e.idx : '') +
      ':' + e.price + (typeof e.qty === 'number' ? 'x' + e.qty : '');
  }).join(' | ');
}

function slotOverlap(a, b) {
  // Fraction of the 3 slots identical (name+price) between two stocks.
  if (!a || !b) return 0;
  let same = 0;
  for (let i = 0; i < 3; i++) {
    if (a[i] && b[i] && a[i].name === b[i].name && a[i].price === b[i].price) same++;
  }
  return same / 3;
}

// ---------------- boot ----------------
const G = boot(script);
out.head = (() => {
  try {
    const { execSync } = require('child_process');
    return execSync('git log --oneline -1', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch (e) { return 'unknown'; }
})();
console.log('HEAD: ' + out.head);
// Cosmetic audio must never break a headless boot.
G.audio = function () {};
if (G.sfx) { Object.keys(G.sfx).forEach((k) => { G.sfx[k] = function () {}; }); }

// ---------------- MC-073: reroll identity ----------------
console.log('\n=== MC-073: merchant rerolls ===');
G.resetRun('knight', 424242);
G.floorNum = 3;
G.gold = 100000;
G.merchant = { x: 2, y: 2, stock: G.buildMerchantStock(3) };
const initial = stockSig(G.merchant.stock);
console.log('initial stock : ' + initial);
const rerolls = [];
let identicalCount = 0;
for (let k = 0; k < 10; k++) {
  const ok = G.rerollMerchantStock();
  const sig = stockSig(G.merchant.stock);
  rerolls.push(sig);
  if (sig === initial) identicalCount++;
  console.log('reroll #' + (k + 1) + ' ok=' + ok + ' : ' + sig);
}
const overlaps = [];
for (let i = 1; i < rerolls.length; i++) {
  const a = rerolls[i - 1].split(' | ');
  const b = rerolls[i].split(' | ');
  // compare by name+price per slot (rebuild comparable objects)
  const pa = a.map((s) => { const m = s.match(/^(?:SOLD:)?[^:]+:[^:]+(?::\d+)?/); return s; });
  const pb = b.map((s) => s);
  let same = 0;
  for (let j = 0; j < 3; j++) if (pa[j] === pb[j]) same++;
  overlaps.push(same / 3);
}
const meanOverlap = overlaps.reduce((s, v) => s + v, 0) / overlaps.length;
out.mc073 = {
  initial,
  rerolls,
  rerollsIdenticalToInitial: identicalCount + ' of 10',
  meanConsecutiveOverlap: meanOverlap,
  verdict: (identicalCount === 10 && meanOverlap === 1)
    ? 'CONFIRMED — every reroll regenerates the identical offers (same items, same order, same prices)'
    : 'NOT-REPRODUCED — rerolls differ (see rerolls list)',
};
console.log('MC-073 verdict: ' + out.mc073.verdict);

// ---------------- MC-075: custom seed == today enters daily ----------------
console.log('\n=== MC-075: custom seed matching today\'s date ===');
const todaySeed = G.dailySeedForDate(new Date());
const todayKey = G.dailyDateKey(new Date());
console.log('today seed/key: ' + todaySeed + ' / ' + todayKey);
console.log('dailyBest before: ' + JSON.stringify(G.getDailyBest()));
// Custom-seed path: type today's date as a seed, play, finish.
G.setPendingSeed(todaySeed);
G.startGame();
G.floorNum = 4;
const summaryCustom = G.endRun(false);
console.log('custom-seed run summary: seed=' + summaryCustom.seed +
  ' dailyDateKey=' + summaryCustom.dailyDateKey + ' isDaily=' + summaryCustom.isDaily);
const bestAfterCustom = G.getDailyBest();
console.log('dailyBest after custom-seed run: ' + JSON.stringify(bestAfterCustom));
out.mc075 = {
  todaySeed,
  todayKey,
  summarySeed: summaryCustom.seed,
  summaryDailyDateKey: summaryCustom.dailyDateKey || null,
  summaryIsDaily: (typeof summaryCustom.isDaily === 'undefined') ? 'absent' : summaryCustom.isDaily,
  dailyBestAfterCustomSeedRun: bestAfterCustom,
  verdict: (bestAfterCustom && bestAfterCustom.floorsReached === 4)
    ? 'CONFIRMED — a custom-seed run whose seed equals today\'s date entered the daily results'
    : 'NOT-REPRODUCED — custom-seed run did not enter daily results',
};
console.log('MC-075 verdict: ' + out.mc075.verdict);
// Control: a genuine daily run DOES enter (expected behaviour, must keep working).
// endRun() alone does not change gameState (winGame/loseGame do in the
// live game); simulate the end screen so startDailyRun's playing-gate opens.
G.gameState = 'dead';
G.startDailyRun();
G.floorNum = 6;
const summaryDaily = G.endRun(false);
console.log('genuine daily summary: seed=' + summaryDaily.seed +
  ' dailyDateKey=' + summaryDaily.dailyDateKey + ' isDaily=' + summaryDaily.isDaily);
const bestAfterDaily = G.getDailyBest();
console.log('dailyBest after genuine daily run: ' + JSON.stringify(bestAfterDaily));
out.mc075.genuineDaily = {
  summarySeed: summaryDaily.seed,
  summaryDailyDateKey: summaryDaily.dailyDateKey || null,
  summaryIsDaily: (typeof summaryDaily.isDaily === 'undefined') ? 'absent' : summaryDaily.isDaily,
  dailyBestAfterGenuineDaily: bestAfterDaily,
};

// ---------------- MC-076: daily comparability ----------------
console.log('\n=== MC-076: daily comparability across class/difficulty/boon ===');
// Fresh meta so the two runs below are the only daily entries.
const G2 = boot(script);
G2.audio = function () {};
if (G2.sfx) { Object.keys(G2.sfx).forEach((k) => { G2.sfx[k] = function () {}; }); }
// Run A: Rogue on Nightmare, reaches floor 5.
G2.selectedClassId = 'rogue';
G2.setDifficulty('nightmare');
G2.startDailyRun();
G2.floorNum = 5;
const sumA = G2.endRun(false);
console.log('run A summary: class=' + sumA.classId + ' diff=' + sumA.difficultyId +
  ' boon=' + (sumA.startingBoonId || 'absent') + ' floors=' + sumA.floorsReached);
const bestA = G2.getDailyBest();
console.log('dailyBest after run A (rogue/nightmare, floor 5): ' + JSON.stringify(bestA));
// Run B: Knight on Wanderer, reaches floor 8 — overwrites A in the same slot.
// (gameState must leave "playing" first — endRun alone does not.)
G2.gameState = 'dead';
G2.selectedClassId = 'knight';
G2.setDifficulty('wanderer');
G2.startDailyRun();
G2.floorNum = 8;
const sumB = G2.endRun(false);
console.log('run B summary: class=' + sumB.classId + ' diff=' + sumB.difficultyId +
  ' boon=' + (sumB.startingBoonId || 'absent') + ' floors=' + sumB.floorsReached);
const bestB = G2.getDailyBest();
console.log('dailyBest after run B (knight/wanderer, floor 8): ' + JSON.stringify(bestB));
out.mc076 = {
  runA: { classId: sumA.classId, difficultyId: sumA.difficultyId, floorsReached: sumA.floorsReached },
  dailyBestAfterA: bestA,
  runB: { classId: sumB.classId, difficultyId: sumB.difficultyId, floorsReached: sumB.floorsReached },
  dailyBestAfterB: bestB,
  entryCarriesConfig: !!(bestB && (bestB.classId || bestB.difficultyId || bestB.boonId)),
  verdict: (bestB && bestB.floorsReached === 8 && !bestB.classId && !bestB.difficultyId)
    ? 'CONFIRMED — two daily runs differing only in class/difficulty share one date-keyed best slot and the stored entry records no config, so they are ranked as if identical'
    : 'NOT-REPRODUCED — see data above',
};
console.log('MC-076 verdict: ' + out.mc076.verdict);

const outDir = path.join(ROOT, 'verify', 'mc9-economy-daily');
fs.mkdirSync(outDir, { recursive: true });
// The output filename is derived from the current HEAD short SHA so a
// re-run on a different tree can never silently clobber a committed
// evidence file (a fixed-tree re-run once overwrote the base JSON —
// restored from git; see the report's §6 note). To reproduce the base
// evidence, check out the base and run; the file lands as
// repro-<head>.json. The committed base file (repro-base-1df2976.json)
// is the canonical base evidence; the committed fixed file
// (repro-fixed-03ddbd9.json) is the canonical fixed evidence.
const head = require('child_process').execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
const outName = 'repro-' + head + '.json';
fs.writeFileSync(path.join(outDir, outName), JSON.stringify(out, null, 2) + '\n');
console.log('\nWrote verify/mc9-economy-daily/' + outName + ' (HEAD ' + head + ')');
