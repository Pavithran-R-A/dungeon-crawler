'use strict';
// THE MOSSY CRYPT — MC9 Addendum Group D verification harness.
//
// Proves the MC-073 / MC-075 / MC-076 fixes on branch
// ws-mc9-economy-daily, against the acceptance criteria in
// MC9_ADDENDUM_ECONOMY_DAILY_MC073_075_076.md. Uses the shared vm
// boot (tests/harness/vm-boot.cjs).
//
// Usage: node verify/mc9-economy-daily-verify.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { boot, script } = require('../tests/harness/vm-boot.cjs');

const failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (ok) passes++; else failures.push(name);
};

function freshBoot() {
  const G = boot(script);
  G.audio = function () {};
  if (G.sfx) { Object.keys(G.sfx).forEach((k) => { G.sfx[k] = function () {}; }); }
  return G;
}
function sig(stock) {
  return stock.map((e) => (e.sold ? 'SOLD:' : '') + e.type + ':' + e.name +
    (typeof e.idx === 'number' ? '#' + e.idx : '') + ':' + e.price +
    (typeof e.qty === 'number' ? 'x' + e.qty : '')).join(' | ');
}
function slotOverlap(a, b) {
  let same = 0;
  for (let i = 0; i < 3; i++) {
    if (a[i] && b[i] && a[i].name === b[i].name && a[i].price === b[i].price) same++;
  }
  return same / 3;
}

// ================= MC-073 =================
console.log('=== MC-073: reroll variety ===');
{
  const G = freshBoot();
  G.resetRun('knight', 424242);
  G.floorNum = 3;
  G.gold = 100000;
  G.merchant = { x: 2, y: 2, stock: G.buildMerchantStock(3) };
  const rngBefore = G.RNG._state;
  const seq = [sig(G.merchant.stock)];
  const stocks = [G.merchant.stock.slice()];
  const shapes = [];
  for (let k = 0; k < 10; k++) {
    const ok = G.rerollMerchantStock();
    const s = G.merchant.stock;
    seq.push(sig(s));
    stocks.push(s.slice());
    shapes.push(s);
    if (!ok) break;
  }
  let identicalPairs = 0;
  const overlaps = [];
  for (let i = 1; i < seq.length; i++) {
    if (seq[i] === seq[i - 1]) identicalPairs++;
    overlaps.push(slotOverlap(stocks[i - 1], stocks[i]));
  }
  const meanOverlap = overlaps.reduce((a, b) => a + b, 0) / overlaps.length;
  check('A1 no reroll is identical to the one before it (0/10 identical pairs)',
    identicalPairs === 0, identicalPairs + ' identical pairs; seq=' + JSON.stringify(seq));
  check('A1 mean per-slot overlap across consecutive rerolls < 0.5',
    meanOverlap < 0.5, 'mean=' + meanOverlap.toFixed(3));
  check('A2 every reroll keeps the 3-slot shape (potion/weapon/relic, priced, named)',
    shapes.every((s) => s.length === 3 && s[0].type === 'potion' && s[1].type === 'weapon'
      && s[2].type === 'relic' && s.every((e) => e.price > 0 && e.name)),
    JSON.stringify(shapes[0]));
  check('A2 rerolled weapon is never the weapon the player carries',
    shapes.every((s) => s[1].idx !== G.player.weaponIdx),
    'carried idx=' + G.player.weaponIdx);
  check('A2 rerolled weapon tier never exceeds the floor-unlocked tier (floor 3 -> tier 2)',
    shapes.every((s) => G.tierOf(s[1].idx) <= G.tierForFloor(3)),
    'tiers=' + shapes.map((s) => G.tierOf(s[1].idx)).join(','));
  check('A3 rerolling consumes no shared RNG (stream position unchanged)',
    G.RNG._state === rngBefore, 'before=' + rngBefore + ' after=' + G.RNG._state);
  // A3 determinism: same seed + same reroll count -> identical sequence.
  function rerollSeq(seed, n) {
    const H = freshBoot();
    H.resetRun('knight', seed);
    H.floorNum = 3; H.gold = 100000;
    H.merchant = { x: 2, y: 2, stock: H.buildMerchantStock(3) };
    const out = [sig(H.merchant.stock)];
    for (let i = 0; i < n; i++) { H.rerollMerchantStock(); out.push(sig(H.merchant.stock)); }
    return out;
  }
  const seqA = rerollSeq(777001, 5);
  const seqB = rerollSeq(777001, 5);
  check('A3 determinism: same seed + same reroll count reproduces the identical sequence',
    JSON.stringify(seqA) === JSON.stringify(seqB), JSON.stringify(seqA));
  const seqC = rerollSeq(777002, 5);
  check('A3 different seed draws a different reroll sequence',
    JSON.stringify(seqA) !== JSON.stringify(seqC));
  // A3b save/load neutrality: the reroll chain is derived from the
  // stock itself, so a JSON round-trip of the stock must not change
  // the next reroll (this is the MC-070 interaction surface).
  const H1 = freshBoot();
  H1.resetRun('knight', 515151);
  H1.floorNum = 3; H1.gold = 100000;
  H1.merchant = { x: 2, y: 2, stock: H1.buildMerchantStock(3) };
  H1.rerollMerchantStock();
  const afterOne = sig(H1.merchant.stock);
  H1.merchant.stock = JSON.parse(JSON.stringify(H1.merchant.stock)); // simulate persist round-trip
  H1.rerollMerchantStock();
  const afterRoundTrip = sig(H1.merchant.stock);
  const H2 = freshBoot();
  H2.resetRun('knight', 515151);
  H2.floorNum = 3; H2.gold = 100000;
  H2.merchant = { x: 2, y: 2, stock: H2.buildMerchantStock(3) };
  H2.rerollMerchantStock(); H2.rerollMerchantStock();
  check('A3b stock round-trip does not change the next reroll (chain lives in the stock)',
    afterRoundTrip === sig(H2.merchant.stock),
    'round-trip=' + afterRoundTrip + ' direct=' + sig(H2.merchant.stock) + ' (first=' + afterOne + ')');
  // A4 cost + sold refresh + broke behaviour.
  const G4 = freshBoot();
  G4.resetRun('knight', 424242);
  G4.floorNum = 3; G4.gold = 100;
  G4.merchant = { x: 2, y: 2, stock: G4.buildMerchantStock(3) };
  G4.buyItem(G4.player, 0); // sell slot 0
  const goldBeforeReroll = G4.gold;
  const soldBefore = !!G4.merchant.stock[0].sold;
  const okR = G4.rerollMerchantStock();
  check('A4 reroll costs exactly 10 + 2*floor gold and refreshes sold slots',
    okR && soldBefore && G4.gold === goldBeforeReroll - 16
    && G4.merchant.stock.every((s) => !s.sold),
    'gold ' + goldBeforeReroll + '->' + G4.gold);
  G4.gold = 1;
  check('A4 broke reroll fails cleanly (gold untouched)',
    G4.rerollMerchantStock() === false && G4.gold === 1);
  // A4b bundle purchase grants 2 potions when a bundle is offered.
  const G4b = freshBoot();
  G4b.resetRun('knight', 424242);
  G4b.floorNum = 3; G4b.gold = 100000;
  G4b.merchant = { x: 2, y: 2, stock: G4b.buildMerchantStock(3) };
  let bundleSeen = false;
  for (let i = 0; i < 12 && !bundleSeen; i++) {
    G4b.rerollMerchantStock();
    const s0 = G4b.merchant.stock[0];
    if (s0.qty === 2) {
      bundleSeen = true;
      const potsBefore = G4b.player.potions;
      const price = s0.price;
      const goldBefore = G4b.gold;
      const bought = G4b.buyItem(G4b.player, 0);
      check('A4b potion bundle purchase grants +2 potions for the bundle price',
        bought && G4b.player.potions === potsBefore + 2 && G4b.gold === goldBefore - price,
        'price=' + price + ' potions ' + potsBefore + '->' + G4b.player.potions);
    }
  }
  if (!bundleSeen) check('A4b potion bundle appears within 12 rerolls', false, 'no bundle drawn');
  // A5 UI clarity.
  const G5 = freshBoot();
  G5.resetRun('knight', 424242);
  G5.floorNum = 3; G5.gold = 100000;
  G5.merchant = { x: 2, y: 2, stock: G5.buildMerchantStock(3) };
  G5.rerollMerchantStock();
  const btnLabel = G5.document.getElementById('merchantRerollBtn').textContent;
  const logHit = (G5.messages || []).join(' ').includes('fresh offers');
  check('A5 reroll button states its cost and that offers change',
    btnLabel.includes('16 gold') && btnLabel.includes('new offers'), JSON.stringify(btnLabel));
  check('A5 reroll log line says the offers are fresh',
    logHit, JSON.stringify((G5.messages || []).slice(0, 3)));
}

// ================= MC-075 =================
console.log('\n=== MC-075: daily identity ===');
{
  const todaySeed = (function () { const G = freshBoot(); return G.dailySeedForDate(new Date()); })();
  const G = freshBoot();
  check('B1 custom-seed run whose seed equals today\'s date does NOT enter daily results',
    (function () {
      G.setPendingSeed(todaySeed);
      G.startGame();
      G.floorNum = 4;
      const sum = G.endRun(false);
      return sum.isDaily === false && G.getDailyBest() === null;
    })(), 'best=' + JSON.stringify(G.getDailyBest()));
  check('B3 non-date custom-seed run does NOT enter daily results',
    (function () {
      G.gameState = 'dead';
      G.setPendingSeed(12345);
      G.startGame();
      G.floorNum = 9;
      G.endRun(false);
      return G.getDailyBest() === null;
    })(), 'best=' + JSON.stringify(G.getDailyBest()));
  check('B2 genuine daily run DOES enter daily results',
    (function () {
      G.gameState = 'dead';
      const started = G.startDailyRun();
      G.floorNum = 6;
      const sum = G.endRun(false);
      const best = G.getDailyBest();
      return started && sum.isDaily === true && best !== null && best.floorsReached === 6;
    })(), 'best=' + JSON.stringify(G.getDailyBest()));
  // B4 stamped-date path (D-7.2 preserved): a summary stamped with a
  // past date + that date's seed records under the stamped date.
  const G4 = freshBoot();
  const yKey = G4.dailyDateKey(new Date(Date.now() - 86400000));
  const ySeed = parseInt(yKey, 10);
  const recorded = G4.recordDailyResult({
    isDaily: true, dailyDateKey: yKey, seed: ySeed,
    classId: 'knight', difficultyId: 'wanderer', startingBoonId: 'none',
    floorsReached: 3, kills: 5, wins: 0,
  });
  check('B4 stamped start-date path still records under the start date (D-7.2)',
    recorded === true && G4.getDailyBest(yKey) !== null
    && G4.getDailyBest(yKey).floorsReached === 3,
    'yesterday=' + yKey + ' best=' + JSON.stringify(G4.getDailyBest(yKey)));
  // Direct gate checks on recordDailyResult.
  const G5 = freshBoot();
  check('B1b recordDailyResult rejects a summary without the daily stamp even with the daily seed',
    G5.recordDailyResult({ seed: todaySeed, floorsReached: 9, kills: 50, wins: 0 }) === false
    && G5.getDailyBest() === null);
  check('B1c recordDailyResult rejects null / non-object summaries, never throws',
    G5.recordDailyResult(null) === false && G5.recordDailyResult('nope') === false);
}

// ================= MC-076 =================
console.log('\n=== MC-076: fixed daily config ===');
{
  const G = freshBoot();
  // Player's own selections: Rogue / Nightmare / Trail Rations (forced
  // via direct assignment — the boon need not be unlocked to test
  // that the daily overrides the selection).
  G.selectedClassId = 'rogue';
  G.setDifficulty('nightmare');
  G.selectedBoonId = 'trail-rations';
  G.gameState = 'start';
  const started = G.startDailyRun();
  check('C1 startDailyRun enforces Knight / Wanderer / no boon regardless of selections',
    started && G.player.classId === 'knight' && G.difficultyId === 'wanderer'
    && G.selectedBoonId === 'none' && G.runStats.classId === 'knight'
    && G.runStats.difficultyId === 'wanderer' && G.runStats.startingBoonId === 'none'
    && G.runStats.isDaily === true,
    'class=' + G.player.classId + ' diff=' + G.difficultyId + ' boon=' + G.selectedBoonId
    + ' stats=' + JSON.stringify({ c: G.runStats.classId, d: G.runStats.difficultyId, b: G.runStats.startingBoonId, daily: G.runStats.isDaily }));
  G.floorNum = 7;
  const sum = G.endRun(false);
  check('C1 daily summary carries the fixed config + identity',
    sum.isDaily === true && sum.classId === 'knight' && sum.difficultyId === 'wanderer'
    && sum.startingBoonId === 'none',
    JSON.stringify({ daily: sum.isDaily, c: sum.classId, d: sum.difficultyId, b: sum.startingBoonId }));
  const best = G.getDailyBest();
  check('C3 stored daily entry records the fixed config it was earned under',
    best !== null && best.classId === 'knight' && best.difficultyId === 'wanderer'
    && best.boonId === 'none' && best.floorsReached === 7,
    JSON.stringify(best));
  check('C5 player selections are restored when the daily run ends',
    G.selectedClassId === 'rogue' && G.difficultyId === 'nightmare'
    && G.selectedBoonId === 'trail-rations',
    'class=' + G.selectedClassId + ' diff=' + G.difficultyId + ' boon=' + G.selectedBoonId);
  // C2 defence-in-depth: a stamped summary with a non-fixed config is refused.
  const G2 = freshBoot();
  const todaySeed = G2.dailySeedForDate(new Date());
  check('C2 recordDailyResult rejects a stamped summary with a non-fixed config',
    G2.recordDailyResult({
      isDaily: true, seed: todaySeed,
      classId: 'rogue', difficultyId: 'nightmare', startingBoonId: 'none',
      floorsReached: 9, kills: 50, wins: 0,
    }) === false && G2.getDailyBest() === null);
  // C4 UI states the fixed config.
  const G3 = freshBoot();
  G3.updateDailyDisplay();
  const diText = G3.document.getElementById('dailyInfo').textContent;
  check('C4 daily display states the fixed config (Knight, Wanderer, no starting boon)',
    diText.includes('Knight, Wanderer, no starting boon') && diText.includes('Daily run'),
    JSON.stringify(diText));
  // Legacy entries (pre-fix, no config) survive sanitize and report unknown config.
  const G4 = freshBoot();
  const key = G4.dailyDateKey(new Date());
  const meta = G4.loadMeta();
  meta.dailyBest = {};
  meta.dailyBest[key] = { date: key, floorsReached: 2, kills: 3, won: false };
  G4.saveMeta(meta);
  const legacy = G4.getDailyBest();
  check('C3b legacy daily entry (no config) survives and reports config as unknown, not mislabelled',
    legacy !== null && legacy.floorsReached === 2 && legacy.classId === null
    && legacy.difficultyId === null && legacy.boonId === null,
    JSON.stringify(legacy));
  // A second genuine daily run improves the same single slot (one best per day).
  const G5 = freshBoot();
  G5.gameState = 'start';
  G5.startDailyRun();
  G5.floorNum = 5;
  G5.endRun(false);
  G5.gameState = 'dead';
  G5.startDailyRun();
  G5.floorNum = 8;
  G5.endRun(false);
  check('C3c two genuine daily runs share one date-keyed best (deeper run wins the slot)',
    G5.getDailyBest() !== null && G5.getDailyBest().floorsReached === 8
    && G5.getDailyBest().classId === 'knight',
    JSON.stringify(G5.getDailyBest()));
}

console.log('\n' + passes + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — FAILURES: ' + failures.join('; ') : ''));
const outDir = path.join(ROOT, 'verify', 'mc9-economy-daily');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'verify-results.json'),
  JSON.stringify({ passes, failures, head: 'ws-mc9-economy-daily' }, null, 2) + '\n');
process.exit(failures.length ? 1 : 0);
