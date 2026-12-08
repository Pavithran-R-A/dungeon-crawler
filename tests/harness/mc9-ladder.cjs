'use strict';
// THE MOSSY CRYPT — MC9 utility-aware weapon ladder regression harness
// (W-LADDER, Wave D round 2).
//
// Follow-up to the ladder stall found by W-MC122-125 (see
// MC9_MC122_125_EVIDENCE.md §Sweep): the merchant always offered
// `weaponIdx + 1` and the floor due-pick clamped to `> weaponIdx`,
// while "better" is now utility (MC-122 `weaponValue`) — so holding a
// high-utility lower-idx weapon stalled progression. Live case: holding
// Hexed Halberd (idx 18, utility 31.05) on F16-20, the merchant and
// every floor due weapon were Soulrender (idx 19, utility 30.8, lower),
// and both paths were blocked until F21.
//
// THE LADDER (one mechanism, src/progression/equipment.js):
//   weaponNextUpgradeIdx(fromIdx, currentIdx, ceilingMax) — the first
//     idx strictly above fromIdx and <= ceilingMax whose utility
//     exceeds the utility of currentIdx, or null when none exists.
//   weaponDueIdxForFloor(f, current) — the seeded within-tier pick,
//     clamped up to current+1 as before, then ADVANCED past any idx
//     whose utility does not beat the carried weapon, up to the first
//     utility-superior idx (or null when none exists within the
//     ceiling — the floor then places the MC-121 gold cache). When no
//     utility-superior weapon exists in the band at all, it returns
//     null WITHOUT drawing the pick, so the caller's cache-amount draw
//     keeps the RNG stream aligned (same 1-for-1 shape as MC-121).
//   buildMerchantStock() — the base weapon offer is the next UTILITY
//     rung (weaponNextUpgradeIdx from the carried weapon), not idx+1;
//     sold out exactly when no utility-superior weapon exists within
//     the floor's ceiling. Reroll stock is UNCHANGED (random tier-band
//     draw; MC-105 still refuses a lower-utility draw).
// The ladder SKIPS inversions instead of requiring the player to buy
// through them: buying a utility downgrade never unlocks a better next
// offer than holding the better weapon (the next offer from the lower
// idx is a subset — same ceiling, lower threshold — and the first
// utility-superior idx above it is one the holder's own scan also
// reaches), so no "rung to climb" purchase is ever needed, and MC-105
// keeps refusing genuine non-upgrades. The baseline run's Soulrender
// "climb" worked only via the MC-121 overshoot (idx-20 weapons
// generated on F18-20), which is fixed; under the corrected ceiling
// the same run reaches tier 6 via the F21 floor due instead.
// There are FOUR adjacent inversions in the table, not two: Ember Axe
// 16.1 -> Thornbrand 15.67 and Doomhammer 21.85 -> Bloodmoon 21.5 as
// well as the two MC-122 pairs (Halberd 31.05 -> Soulrender 30.8,
// Bane 34.5 -> Edge 34.4). The ladder fixes all four by the same rule.
// Halberd is the only band utility-max that is not the band's top idx
// (tier-5 band 16-19 maxes at idx 18), so it is the only holding with
// NO next rung inside its band: merchant sold out + floor gold cache
// until F21 — the honest "best in band" state, not a stall.
//
// Sections (written FAILING-FIRST against abb40c0; red run recorded in
// MC9_LADDER_EVIDENCE.md §0):
//   L1  weaponNextUpgradeIdx contract units (exact table + property).
//   L2  weaponDueIdxForFloor utility property + deterministic cases.
//   L3  Floor generation: due advances / null + cache at the inversions.
//   L4  Merchant: skip-forward offers, sold-out at Halberd, overlay
//       honesty, bot buys the skipped-to weapon.
//   L5  MC-105 preserved: direct injected downgrade offers still
//       refused (merchant + floor pickup); genuine upgrades still sell.
//   L6  Legacy boundary: a pre-fix overshoot save keeps its weapon;
//       the next floor owes nothing above the ceiling.
//
// Neighbours (exact counts, post-fix): merchant 41/41, relic-choice
// 93/93, weapon-lag 874/874, mc121 4671/4671, mc102 56/56, persist
// 245/245. Two neighbour expectations pin the OLD idx+1 rule and are
// updated to the NEW intended behaviour with reasons recorded in
// MC9_LADDER_EVIDENCE.md §6: mc121 C1 (due-null condition) and C4
// (F18 "one below the top" is now sold out).
//
// Usage: node tests/harness/mc9-ladder.cjs
// Exits 0 only if every check passes.
const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const CEIL_MAX = (f) => (f <= 5 ? 7 : f <= 10 ? 11 : f <= 15 ? 15 : f <= 20 ? 19 : 23);
const NONBOSS = [1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19, 21, 22, 23, 24];

function genAt(seed, floor, weaponIdx) {
  const G = boot(script);
  G.setDifficulty('delver');
  G.resetRun('knight', seed);
  G.player.weaponIdx = weaponIdx;
  G.floorNum = floor;
  G.genFloor();
  return G;
}
function merchantAt(seed, floor, weaponIdx) {
  return genAt(seed, floor, weaponIdx);
}
function adjacentTile(G) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const d of dirs) {
    const x = G.merchant.x + d[0], y = G.merchant.y + d[1];
    if (G.isFloor(x, y) && !G.enemies.some((e) => e.x === x && e.y === y)) return { x, y };
  }
  return null;
}
function standByMerchant(G) {
  const t = adjacentTile(G);
  if (!t) return false;
  G.player.x = t.x; G.player.y = t.y;
  return true;
}

// ================= L1: weaponNextUpgradeIdx — contract units =================
(function sectionL1() {
  const G = boot(script);
  G.setDifficulty('delver');
  G.resetRun('knight', 1);
  check('L1 weaponNextUpgradeIdx exists', typeof G.weaponNextUpgradeIdx === 'function');
  if (typeof G.weaponNextUpgradeIdx !== 'function') return;
  const nxt = G.weaponNextUpgradeIdx;
  // Exact table: [fromIdx, currentIdx, ceilingMax] -> expected.
  // The four inversions skip forward; every other holding offers idx+1.
  const table = [
    [[9, 9, 11], 11, 'Ember Axe 16.1 skips Thornbrand 15.67 -> Grave Mace 17.2'],
    [[13, 13, 15], 15, 'Doomhammer 21.85 skips Bloodmoon 21.5 -> Storm Reaper 24.2'],
    [[18, 18, 19], null, 'Hexed Halberd 31.05: nothing in band beats it -> null'],
    [[20, 20, 23], 22, 'Bane 34.5 skips Edge 34.4 -> Dawnbringer 34.67'],
    [[21, 21, 23], 22, 'Edge 34.4 -> Dawnbringer 34.67 (idx+1, upgrade)'],
    [[8, 8, 11], 9, 'Kingsbane 13.0 -> Ember Axe 16.1 (idx+1)'],
    [[0, 0, 7], 1, 'Rusty Sword 4.0 -> Chipped Dagger 5.5 (idx+1)'],
    [[17, 17, 19], 18, 'Sporebow 26.5 -> Hexed Halberd 31.05 (idx+1)'],
    [[19, 19, 19], null, 'Soulrender at its ceiling top -> null'],
    [[22, 22, 23], 23, 'Dawnbringer 34.67 -> Eternal Kingsbane 39.6 (idx+1)'],
    [[6, 6, 7], 7, 'Vampire Fang 10.75 -> Rune Sword 12.1 (idx+1)'],
    [[2, 2, 7], 3, 'Oak Club 6.67 -> Iron Sword 7.0 (idx+1)'],
    [[14, 14, 15], 15, 'Bloodmoon 21.5 -> Storm Reaper 24.2 (idx+1)'],
    [[10, 10, 11], 11, 'Thornbrand 15.67 -> Grave Mace 17.2 (idx+1)'],
    [[5, 5, 11], 6, 'Hunter Bow 10.5 -> Vampire Fang 10.75 (idx+1)'],
    [[12, 12, 15], 13, 'Floodcaller 19.5 -> Doomhammer 21.85 (idx+1)'],
    [[16, 16, 19], 17, 'Fungal Flail 24.67 -> Sporebow 26.5 (idx+1)'],
    [[3, 3, 7], 4, 'Iron Sword 7.0 -> Knight Blade 8.0 (idx+1)'],
    // fromIdx above currentIdx (the floor-due advance scan starts at the pick).
    [[10, 9, 11], 11, 'scan from pick 10 for Ember holder -> 11'],
    [[14, 13, 15], 15, 'scan from pick 14 for Doomhammer holder -> 15'],
    [[19, 18, 19], null, 'scan from pick 19 for Halberd holder -> null'],
    [[21, 20, 23], 22, 'scan from pick 21 for Bane holder -> 22'],
  ];
  for (const [[from, cur, ceil], exp, why] of table) {
    const got = nxt(from, cur, ceil);
    check('L1 next-rung ' + why, got === exp, 'got=' + got + ' exp=' + exp);
  }
  // Property: for every holding and every band ceiling, the result is
  // the FIRST idx above current with utility above current, or null
  // exactly when no such idx exists. Pure arithmetic (no RNG drawn).
  let bad = 0, n = 0;
  for (let cur = 0; cur <= 23; cur++) {
    for (const ceil of [7, 11, 15, 19, 23]) {
      if (cur >= ceil) continue;
      n++;
      let exp = null;
      for (let i = cur + 1; i <= ceil; i++) {
        if (G.weaponValue(i) > G.weaponValue(cur)) { exp = i; break; }
      }
      if (nxt(cur, cur, ceil) !== exp) {
        bad++;
        if (bad <= 3) console.log('  L1 violation: cur=' + cur + ' ceil=' + ceil + ' got=' + nxt(cur, cur, ceil) + ' exp=' + exp);
      }
    }
  }
  check('L1 next-rung property holds for all holdings x band ceilings',
    bad === 0, 'bad=' + bad + '/' + n);
})();

// ================= L2: weaponDueIdxForFloor — utility property =================
(function sectionL2() {
  const G = boot(script);
  G.setDifficulty('delver');
  G.resetRun('knight', 1);
  check('L2 weaponDueIdxForFloor exists', typeof G.weaponDueIdxForFloor === 'function');
  if (typeof G.weaponDueIdxForFloor !== 'function') return;
  // Property over all floors x all holdings: the due is null exactly
  // when nothing utility-superior exists within the ceiling (at/above
  // the ceiling, or holding the band's utility-max); otherwise it is
  // strictly above current, within the ceiling, AND a utility upgrade.
  // The property is draw-independent, so one call per cell suffices.
  let bad = 0, n = 0;
  for (let f = 1; f <= 25; f++) {
    for (let cur = 0; cur <= 23; cur++) {
      n++;
      const due = G.weaponDueIdxForFloor(f, cur);
      const ceil = CEIL_MAX(f);
      let superiorExists = false;
      for (let i = cur + 1; i <= ceil; i++) {
        if (G.weaponValue(i) > G.weaponValue(cur)) { superiorExists = true; break; }
      }
      const ok = superiorExists
        ? (due !== null && due > cur && due <= ceil && G.weaponValue(due) > G.weaponValue(cur))
        : (due === null);
      if (!ok) {
        bad++;
        if (bad <= 5) console.log('  L2 violation: F' + f + ' cur=' + cur + ' due=' + due + ' superiorExists=' + superiorExists);
      }
    }
  }
  check('L2 due utility property holds for all 25 floors x 24 idx',
    bad === 0, 'bad=' + bad + '/' + n);
  // Deterministic cases (the advance makes these pick-independent).
  for (let seed = 1; seed <= 10; seed++) {
    const g1 = boot(script); g1.setDifficulty('delver'); g1.resetRun('knight', seed);
    check('L2 seed ' + seed + ' F8 holding Ember Axe (9): due is Grave Mace (11)',
      g1.weaponDueIdxForFloor(8, 9) === 11, 'due=' + g1.weaponDueIdxForFloor(8, 9));
    const g2 = boot(script); g2.setDifficulty('delver'); g2.resetRun('knight', seed);
    check('L2 seed ' + seed + ' F13 holding Doomhammer (13): due is Storm Reaper (15)',
      g2.weaponDueIdxForFloor(13, 13) === 15, 'due=' + g2.weaponDueIdxForFloor(13, 13));
    const g3 = boot(script); g3.setDifficulty('delver'); g3.resetRun('knight', seed);
    check('L2 seed ' + seed + ' F18 holding Hexed Halberd (18): due is null (best in band)',
      g3.weaponDueIdxForFloor(18, 18) === null, 'due=' + g3.weaponDueIdxForFloor(18, 18));
  }
  for (let seed = 1; seed <= 10; seed++) {
    const g4 = boot(script); g4.setDifficulty('delver'); g4.resetRun('knight', seed);
    const d4 = g4.weaponDueIdxForFloor(23, 20);
    check('L2 seed ' + seed + ' F23 holding Bane (20): due is Dawnbringer (22) or Eternal Kingsbane (23)',
      d4 === 22 || d4 === 23, 'due=' + d4);
    const g5 = boot(script); g5.setDifficulty('delver'); g5.resetRun('knight', seed);
    const d5 = g5.weaponDueIdxForFloor(18, 17);
    check('L2 seed ' + seed + ' F18 holding Sporebow (17): due is Halberd (18) or Soulrender (19)',
      d5 === 18 || d5 === 19, 'due=' + d5);
  }
})();

// ================= L3: floor generation at the inversions =================
(function sectionL3() {
  // Holding Hexed Halberd on F16-20: no weapon, null due, gold cache,
  // validateFloor green (the "best in band" state, not a stall).
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [16, 17, 18, 19]) {
      const G = genAt(seed, f, 18);
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check('L3 seed ' + seed + ' F' + f + ' holding Halberd (18): no weapon placed',
        weapons.length === 0, 'weapons=' + weapons.length);
      check('L3 seed ' + seed + ' F' + f + ' holding Halberd (18): due is null',
        G.genWeaponDueIdx === null, 'due=' + G.genWeaponDueIdx);
      const cache = G.genWeaponCacheTile;
      const cacheItem = cache && G.items.find((i) => i.kind === 'gold' && i.x === cache.x && i.y === cache.y);
      check('L3 seed ' + seed + ' F' + f + ' holding Halberd (18): gold cache at the snapshot tile',
        !!(cache && cacheItem), 'snapshot=' + JSON.stringify(cache));
      const v = G.validateFloor();
      check('L3 seed ' + seed + ' F' + f + ' holding Halberd (18): validateFloor green',
        v && v.ok === true, v && v.reason);
    }
  }
  // Boss floor in the same band (F20): no weapon is ever due there,
  // and no cache either — boss floors are exempt from the due rule.
  for (let seed = 1; seed <= 5; seed++) {
    const G = genAt(seed, 20, 18);
    check('L3 seed ' + seed + ' F20 (boss) holding Halberd (18): no weapon, no cache, due null',
      G.items.filter((i) => i.kind === 'weapon').length === 0
      && G.genWeaponDueIdx === null && G.genWeaponCacheTile == null,
      'weapons=' + G.items.filter((i) => i.kind === 'weapon').length + ' due=' + G.genWeaponDueIdx);
    const v = G.validateFloor();
    check('L3 seed ' + seed + ' F20 (boss) holding Halberd (18): validateFloor green',
      v && v.ok === true, v && v.reason);
  }
  // Holding Ember Axe on F6-10: the due weapon is ALWAYS Grave Mace
  // (11) — never the refused Thornbrand (10).
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [6, 7, 8, 9]) {
      const G = genAt(seed, f, 9);
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check('L3 seed ' + seed + ' F' + f + ' holding Ember Axe (9): due is Grave Mace (11)',
        G.genWeaponDueIdx === 11, 'due=' + G.genWeaponDueIdx);
      check('L3 seed ' + seed + ' F' + f + ' holding Ember Axe (9): exactly one weapon, Grave Mace',
        weapons.length === 1 && weapons[0].idx === 11, 'weapons=' + JSON.stringify(weapons.map((w) => w.idx)));
      const v = G.validateFloor();
      check('L3 seed ' + seed + ' F' + f + ' holding Ember Axe (9): validateFloor green',
        v && v.ok === true, v && v.reason);
    }
  }
  // Boss floor in the same band (F10): no weapon, no cache, due null.
  for (let seed = 1; seed <= 5; seed++) {
    const G = genAt(seed, 10, 9);
    check('L3 seed ' + seed + ' F10 (boss) holding Ember Axe (9): no weapon, no cache, due null',
      G.items.filter((i) => i.kind === 'weapon').length === 0
      && G.genWeaponDueIdx === null && G.genWeaponCacheTile == null,
      'weapons=' + G.items.filter((i) => i.kind === 'weapon').length + ' due=' + G.genWeaponDueIdx);
    const v = G.validateFloor();
    check('L3 seed ' + seed + ' F10 (boss) holding Ember Axe (9): validateFloor green',
      v && v.ok === true, v && v.reason);
  }
  // Holding Doomhammer on F11-15: the due weapon is ALWAYS Storm
  // Reaper (15) — never the refused Bloodmoon (14).
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [11, 12, 13, 14]) {
      const G = genAt(seed, f, 13);
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check('L3 seed ' + seed + ' F' + f + ' holding Doomhammer (13): due is Storm Reaper (15)',
        G.genWeaponDueIdx === 15, 'due=' + G.genWeaponDueIdx);
      check('L3 seed ' + seed + ' F' + f + ' holding Doomhammer (13): exactly one weapon, Storm Reaper',
        weapons.length === 1 && weapons[0].idx === 15, 'weapons=' + JSON.stringify(weapons.map((w) => w.idx)));
      const v = G.validateFloor();
      check('L3 seed ' + seed + ' F' + f + ' holding Doomhammer (13): validateFloor green',
        v && v.ok === true, v && v.reason);
    }
  }
  // Boss floor in the same band (F15): no weapon, no cache, due null.
  for (let seed = 1; seed <= 5; seed++) {
    const G = genAt(seed, 15, 13);
    check('L3 seed ' + seed + ' F15 (boss) holding Doomhammer (13): no weapon, no cache, due null',
      G.items.filter((i) => i.kind === 'weapon').length === 0
      && G.genWeaponDueIdx === null && G.genWeaponCacheTile == null,
      'weapons=' + G.items.filter((i) => i.kind === 'weapon').length + ' due=' + G.genWeaponDueIdx);
    const v = G.validateFloor();
    check('L3 seed ' + seed + ' F15 (boss) holding Doomhammer (13): validateFloor green',
      v && v.ok === true, v && v.reason);
  }
  // Holding Bane on F21-25: the due weapon is Dawnbringer (22) or
  // Eternal Kingsbane (23) — never the refused Edge (21).
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [21, 22, 23, 24]) {
      const G = genAt(seed, f, 20);
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check('L3 seed ' + seed + ' F' + f + ' holding Bane (20): due is 22 or 23, never Edge (21)',
        G.genWeaponDueIdx === 22 || G.genWeaponDueIdx === 23, 'due=' + G.genWeaponDueIdx);
      check('L3 seed ' + seed + ' F' + f + ' holding Bane (20): exactly one weapon, 22 or 23',
        weapons.length === 1 && (weapons[0].idx === 22 || weapons[0].idx === 23),
        'weapons=' + JSON.stringify(weapons.map((w) => w.idx)));
      const v = G.validateFloor();
      check('L3 seed ' + seed + ' F' + f + ' holding Bane (20): validateFloor green',
        v && v.ok === true, v && v.reason);
    }
  }
  // Boss floor in the same band (F25): no weapon, no cache, due null.
  for (let seed = 1; seed <= 5; seed++) {
    const G = genAt(seed, 25, 20);
    check('L3 seed ' + seed + ' F25 (boss) holding Bane (20): no weapon, no cache, due null',
      G.items.filter((i) => i.kind === 'weapon').length === 0
      && G.genWeaponDueIdx === null && G.genWeaponCacheTile == null,
      'weapons=' + G.items.filter((i) => i.kind === 'weapon').length + ' due=' + G.genWeaponDueIdx);
    const v = G.validateFloor();
    check('L3 seed ' + seed + ' F25 (boss) holding Bane (20): validateFloor green',
      v && v.ok === true, v && v.reason);
  }
  // Control: holding Sporebow (17) on F16-20 is unchanged — due is
  // Halberd (18) or Soulrender (19), both real upgrades.
  for (let seed = 1; seed <= 5; seed++) {
    for (const f of [16, 17, 18, 19]) {
      const G = genAt(seed, f, 17);
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check('L3 seed ' + seed + ' F' + f + ' holding Sporebow (17): due is 18 or 19',
        G.genWeaponDueIdx === 18 || G.genWeaponDueIdx === 19, 'due=' + G.genWeaponDueIdx);
      check('L3 seed ' + seed + ' F' + f + ' holding Sporebow (17): exactly one weapon, 18 or 19',
        weapons.length === 1 && (weapons[0].idx === 18 || weapons[0].idx === 19),
        'weapons=' + JSON.stringify(weapons.map((w) => w.idx)));
      const v = G.validateFloor();
      check('L3 seed ' + seed + ' F' + f + ' holding Sporebow (17): validateFloor green',
        v && v.ok === true, v && v.reason);
    }
  }
})();

// ================= L4: merchant — skip-forward offers =================
(function sectionL4() {
  // Base stock at the four inversion holdings (seeds 1-5).
  const cases = [
    [9, 8, 11, 'Ember Axe (9) on F8 is offered Grave Mace (11)'],
    [13, 13, 15, 'Doomhammer (13) on F13 is offered Storm Reaper (15)'],
    [20, 23, 22, 'Bane (20) on F23 is offered Dawnbringer (22)'],
  ];
  for (const [cur, f, exp, why] of cases) {
    for (let seed = 1; seed <= 5; seed++) {
      const G = merchantAt(seed, f, cur);
      const stock = G.buildMerchantStock(f);
      check('L4 seed ' + seed + ' ' + why,
        !!(stock && stock[1] && stock[1].idx === exp && stock[1].sold !== true),
        'slot=' + JSON.stringify(stock && stock[1]));
    }
  }
  for (let seed = 1; seed <= 5; seed++) {
    const G = merchantAt(seed, 18, 18);
    const stock = G.buildMerchantStock(18);
    check('L4 seed ' + seed + ' Halberd (18) on F18: weapon slot is sold out (best in band)',
      !!(stock && stock[1] && stock[1].sold === true), 'slot=' + JSON.stringify(stock && stock[1]));
  }
  // Non-inversion holdings are unchanged (idx+1 still offered).
  const unchanged = [
    [0, 3, 1, 'Rusty Sword (0) on F3 is offered Chipped Dagger (1)'],
    [8, 8, 9, 'Kingsbane (8) on F8 is offered Ember Axe (9)'],
    [17, 18, 18, 'Sporebow (17) on F18 is offered Hexed Halberd (18)'],
    [21, 23, 22, 'Edge (21) on F23 is offered Dawnbringer (22)'],
    [22, 23, 23, 'Dawnbringer (22) on F23 is offered Eternal Kingsbane (23)'],
    [6, 8, 7, 'Vampire Fang (6) on F8 is offered Rune Sword (7)'],
  ];
  for (const [cur, f, exp, why] of unchanged) {
    const G = merchantAt(1, f, cur);
    const stock = G.buildMerchantStock(f);
    check('L4 ' + why,
      !!(stock && stock[1] && stock[1].idx === exp && stock[1].sold !== true),
      'slot=' + JSON.stringify(stock && stock[1]));
  }
  // Buying the sold-out Halberd slot fails without charging.
  for (let seed = 1; seed <= 3; seed++) {
    const G = merchantAt(seed, 18, 18);
    check('L4 seed ' + seed + ' Halberd F18 setup: hero adjacent to the merchant', standByMerchant(G));
    G.gold = 10000;
    const goldBefore = G.gold;
    const ok = G.buyItem(G.player, 1);
    check('L4 seed ' + seed + ' buying the sold-out Halberd slot fails without charging',
      ok === false && G.gold === goldBefore, 'ok=' + ok + ' gold ' + goldBefore + '->' + G.gold);
  }
  // Overlay honesty: the skipped-to offer reads as an upgrade with
  // both utility values; the Halberd slot reads sold out.
  (function overlayEmber() {
    const G = merchantAt(1, 8, 9);
    check('L4 overlay Ember F8 setup: hero adjacent to the merchant', standByMerchant(G));
    G.dispatchAction('merchant');
    const text = G.document.getElementById('merchantStock').textContent || '';
    check('L4 overlay: Ember holder is offered Grave Mace by name',
      text.indexOf('Grave Mace') !== -1, text.split('\n')[1] || text);
    check('L4 overlay: Ember line shows both utility values 16.1 and 17.2',
      text.indexOf('16.1') !== -1 && text.indexOf('17.2') !== -1, text.split('\n')[1] || text);
    check('L4 overlay: Ember line reads as an upgrade',
      /an upgrade/i.test(text), text.split('\n')[1] || text);
  })();
  (function overlayBane() {
    const G = merchantAt(1, 23, 20);
    check('L4 overlay Bane F23 setup: hero adjacent to the merchant', standByMerchant(G));
    G.dispatchAction('merchant');
    const text = G.document.getElementById('merchantStock').textContent || '';
    check('L4 overlay: Bane holder is offered Dawnbringer by name',
      text.indexOf('Dawnbringer') !== -1, text.split('\n')[1] || text);
    check('L4 overlay: Bane line shows both utility values 34.5 and 34.7',
      text.indexOf('34.5') !== -1 && text.indexOf('34.7') !== -1, text.split('\n')[1] || text);
    check('L4 overlay: Bane line reads as an upgrade',
      /an upgrade/i.test(text), text.split('\n')[1] || text);
  })();
  (function overlayHalberd() {
    const G = merchantAt(1, 18, 18);
    check('L4 overlay Halberd F18 setup: hero adjacent to the merchant', standByMerchant(G));
    G.dispatchAction('merchant');
    const text = G.document.getElementById('merchantStock').textContent || '';
    check('L4 overlay: Halberd holder sees the weapon slot sold out, not a downgrade offer',
      text.indexOf('No finer weapon') !== -1 && text.indexOf('SOLD') !== -1,
      text.split('\n')[1] || text);
  })();
  // Bot: shopNow buys the skipped-to weapon, and buys nothing holding
  // Halberd. Potions topped up + relic slot pre-sold to isolate the
  // weapon decision (same isolation as mc122-125 W2).
  function botCase(cur, f, expIdx, why) {
    const G = merchantAt(1, f, cur);
    check('L4 bot ' + why + ' setup: hero adjacent to the merchant', standByMerchant(G));
    G.gold = 500;
    G.player.potions = 3;
    G.merchant.stock[2].sold = true;
    const ctx = { tradedFloor: 0 };
    const gold0 = G.gold;
    bot.shopNow(G, ctx);
    check('L4 bot ' + why + ' buys idx ' + expIdx,
      G.player.weaponIdx === expIdx && G.merchant.stock[1].sold === true,
      'weaponIdx=' + G.player.weaponIdx + ' sold=' + G.merchant.stock[1].sold + ' gold=' + G.gold + '/' + gold0);
  }
  botCase(9, 8, 11, 'Ember Axe on F8');
  botCase(13, 13, 15, 'Doomhammer on F13');
  botCase(20, 23, 22, 'Bane on F23');
  (function botHalberd() {
    const G = merchantAt(1, 18, 18);
    check('L4 bot Halberd on F18 setup: hero adjacent to the merchant', standByMerchant(G));
    G.gold = 500;
    G.player.potions = 3;
    G.merchant.stock[2].sold = true;
    const ctx = { tradedFloor: 0 };
    const buys0 = (G.runStats.merchantBuys || 0);
    bot.shopNow(G, ctx);
    check('L4 bot Halberd on F18 buys no weapon (slot sold out, best in band)',
      G.player.weaponIdx === 18 && G.gold === 500 && (G.runStats.merchantBuys || 0) === buys0,
      'weaponIdx=' + G.player.weaponIdx + ' gold=' + G.gold + ' buys=' + (G.runStats.merchantBuys || 0));
  })();
})();

// ================= L5: MC-105 preserved =================
(function sectionL5() {
  // A directly injected downgrade offer is still refused before any
  // gold moves — at every inversion pair, and for a reroll-style draw.
  function refuseCase(cur, f, idx, name, why) {
    const G = merchantAt(1, f, cur);
    check('L5 ' + why + ' setup: hero adjacent to the merchant', standByMerchant(G));
    G.dispatchAction('merchant');
    G.merchant.stock[1] = { slot: 1, type: 'weapon', idx, name,
      price: 10, desc: 'Attack ' + G.WEAPONS[idx].atk + '. Replaces your current weapon.' };
    G.gold = 500;
    const g0 = G.gold;
    const refused = G.buyItem(G.player, 1);
    check('L5 MC-105 still refuses ' + name + ' over ' + G.WEAPONS[cur].name + ' (utility downgrade)',
      refused === false && G.gold === g0 && G.player.weaponIdx === cur
      && G.merchant.stock[1].sold !== true,
      'ok=' + refused + ' gold=' + G.gold + ' weaponIdx=' + G.player.weaponIdx);
    check('L5 MC-105 refusal message still cites utility',
      (G.messages[0] || '').indexOf('utility') !== -1,
      'msg=' + (G.messages[0] || ''));
  }
  refuseCase(18, 18, 19, 'Soulrender', 'Halberd F18');
  refuseCase(20, 23, 21, "Crypt Sovereign's Edge", 'Bane F23');
  refuseCase(9, 8, 10, 'Thornbrand', 'Ember Axe F8');
  // A genuine upgrade still sells (positive control).
  (function sellCase() {
    const G = merchantAt(1, 23, 20);
    check('L5 sell-control setup: hero adjacent to the merchant', standByMerchant(G));
    G.dispatchAction('merchant');
    G.merchant.stock[1] = { slot: 1, type: 'weapon', idx: 22, name: 'Dawnbringer',
      price: 10, desc: 'Attack 34. Replaces your current weapon.' };
    G.gold = 500;
    const allowed = G.buyItem(G.player, 1);
    check('L5 MC-105 still sells Dawnbringer over Bane (utility 34.67 > 34.5)',
      allowed === true && G.gold === 490 && G.player.weaponIdx === 22,
      'ok=' + allowed + ' gold=' + G.gold + ' weaponIdx=' + G.player.weaponIdx);
  })();
  // Floor pickup: Soulrender stays on the floor over Halberd (the
  // pickup rule is unchanged — it is the ladder's floor counterpart).
  (function pickupCase() {
    const G = boot(script);
    G.setDifficulty('wanderer');
    G.resetRun('knight', 4242);
    G.player.weaponIdx = 18;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let step = null;
    for (const [dx, dy] of dirs) {
      const nx = G.player.x + dx, ny = G.player.y + dy;
      if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !G.itemAt(nx, ny)
          && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)
          && !(typeof G.merchantAt === 'function' && G.merchantAt(nx, ny))) { step = { dx, dy }; break; }
    }
    check('L5 floor-pickup setup: free adjacent tile', !!step);
    if (step) {
      const tx = G.player.x + step.dx, ty = G.player.y + step.dy;
      G.items.push({ kind: 'weapon', idx: 19, x: tx, y: ty });
      const nBefore = G.items.length;
      G.tryMove(step.dx, step.dy);
      check('L5 floor pickup still leaves Soulrender on the floor over Halberd',
        G.player.weaponIdx === 18 && G.items.length === nBefore,
        'weaponIdx=' + G.player.weaponIdx + ' items=' + G.items.length);
    }
  })();
})();

// ================= L6: legacy boundary =================
(function sectionL6() {
  // A pre-fix save may hold an out-of-tier weapon (e.g. Halberd on F3
  // — impossible to acquire post-fix, legal to load). It still loads,
  // the weapon is never confiscated, and the next floor owes nothing
  // above the ceiling (due null + gold cache, validateFloor green).
  for (const [f, arr] of [[3, 18], [8, 20]]) {
    const G = genAt(1, f, arr);
    check('L6 legacy F' + f + ' holding idx ' + arr + ': weapon is kept, never confiscated',
      G.player.weaponIdx === arr, 'weaponIdx=' + G.player.weaponIdx);
    check('L6 legacy F' + f + ' holding idx ' + arr + ': due is null (already above the ceiling)',
      G.genWeaponDueIdx === null, 'due=' + G.genWeaponDueIdx);
    const v = G.validateFloor();
    check('L6 legacy F' + f + ' holding idx ' + arr + ': validateFloor green',
      v && v.ok === true, v && v.reason);
  }
})();

console.log('---');
console.log('passes: ' + passes + ' failures: ' + failures.length);
if (failures.length) {
  console.log('FAILURES:');
  failures.forEach((f) => console.log(' - ' + f));
  process.exit(1);
}
