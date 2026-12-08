'use strict';
// THE MOSSY CRYPT — MC9 MC-121 weapon tier ceiling regression harness
// (W-MC121, Wave D).
//
// Owner decision (brief §6.2 / Decision B, do not re-ask): enforce the
// intended weapon tier ceiling. The pre-existing monotonic clamp in
// generation.js (`due = pick; if (due <= current) due = current + 1`)
// ratchets one tier per floor once the player holds the top of the
// permitted tier: arrival on F1-F4 holding idx 7 (top tier 2) is owed
// idx 8 (tier 3); arrival on F6-F9 holding idx 11 is owed idx 12
// (tier 4); arrival on F11-F14 holding idx 15 is owed idx 16 (tier 5).
// Generation probe (seeds 1-60): 60/60 overshoot at every ceiling-top
// arrival; cascade walk (always take the due weapon): 59/60 runs hold
// an above-ceiling tier by F10. Run-level (weapon-lag arm-2 sweep,
// seeds 13-24, bot v1.2): tier-4 share at F9/F10 entry Delver 0.563 /
// 0.581, Wanderer 0.500 / 0.611. The merchant base stock has the same
// defect (`player.weaponIdx + 1`, 20/20 overshoot at ceiling-top
// arrival); the reroll stock (tier-band draw) is already compliant.
//
// THE CONTRACT (one mechanism, equipment.js):
//   ceilingMax(f) = top idx of tierForFloor(f) — the highest weapon
//     idx permitted on floor f (F1-5: 7, F6-10: 11, F11-15: 15,
//     F16-20: 19, F21-25: 23).
//   weaponDueIdxForFloor(f, current): null when current >= ceilingMax
//     (nothing is owed — NO out-of-tier weapon is generated merely to
//     satisfy the monotonic rule); otherwise the seeded within-tier
//     pick, clamped up to current+1 (still <= ceilingMax), so the due
//     weapon is always strictly above current and never above ceiling.
//     MC-LADDER (W-LADDER): the due is additionally always a UTILITY
//     upgrade — the pick is advanced past the four utility inversions,
//     and null is returned when no utility-superior weapon exists in
//     the band (Hexed Halberd on F16-20). C1 + C4 updated accordingly
//     (see MC9_LADDER_EVIDENCE.md §6); the merchant base offer is the
//     next utility rung, not idx+1.
//   Floor placement (generation.js, both sites): a null due places a
//     GOLD CACHE — one ordinary gold pile (same amount formula as the
//     floor's other gold piles) at the tile the weapon would have
//     occupied (corridor tile on F1-2 / F6-8, scatter otherwise) —
//     chosen because it is a normal exploration reward already present
//     on every floor (no new reward type, no new pickup rule, amount
//     inside normal floor-gold variance), it keeps the corridor route
//     worth walking, and it never heals (potions are load-bearing) or
//     hands out a consumable. Existing equipment is never discarded
//     and nothing is ever force-equipped (MC-105 leave-on-floor and
//     merchant-refusal rules unchanged).
//   Merchant base stock (economy.js): the weapon offer stays "next
//     weapon up" (+1) under the same ceiling; at the ceiling top the
//     slot is sold out (no weapon to offer). Reroll stock unchanged
//     (already tier-band, already compliant).
//   Save validation (serialization.js): UNCHANGED — any weaponIdx
//     0..23 validates, so legacy saves holding a pre-fix out-of-tier
//     weapon (or a pre-fix out-of-tier floor weapon not yet picked
//     up) still load; no new out-of-tier weapon can be generated.
//
// Sections (every check FAILS on the 411eaf5 baseline — failing-first):
//   C1  Contract units: ceiling + due rule for every floor x every idx.
//   C2  Generation per floor band: due idx / null / cache / validateFloor.
//   C3  Corridor preservation: due weapons still corridor-placed F1-2 /
//       F6-8; caches land on the narrow corridor tile on F6-8.
//   C4  Merchant: base stock + reroll under the ceiling; sold-out slot
//       refuses a buy without charging.
//   C5  Fallback floor: same contract (no weapon, cache, green).
//   C6  Save round-trip: cache floor, due-weapon floor, legacy
//       overshoot state — nothing discarded, nothing duplicated.
//   C7  Bot end-to-end (seeds 13-24, Delver, bot v1.2): the held tier
//       never exceeds the current floor's ceiling; T4 share at F9/F10
//       entry is 0. Wins/floors are REPORTED, not asserted (this is a
//       progression correction, not a balance fix).
//
// Usage: node tests/harness/mc9-mc121.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { boot, script } = require('./vm-boot.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs');

const TIER = (idx) => Math.floor(idx / 4) + 1;
const CEIL_TIER = (f) => (f <= 5 ? 2 : f <= 10 ? 3 : f <= 15 ? 4 : f <= 20 ? 5 : 6);
const CEIL_MAX = (f) => (CEIL_TIER(f) - 1) * 4 + 3;
const BOSS = (f) => f % 5 === 0;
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
function floorNeighbours(G, x, y) {
  let n = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (G.isFloor(x + dx, y + dy)) n++;
  return n;
}

// ================= C1: contract units =================
(function sectionC1() {
  const G = boot(script);
  G.setDifficulty('delver');
  G.resetRun('knight', 1);
  check('C1 weaponCeilingMaxIdx exists', typeof G.weaponCeilingMaxIdx === 'function');
  check('C1 weaponDueIdxForFloor exists', typeof G.weaponDueIdxForFloor === 'function');
  if (typeof G.weaponCeilingMaxIdx !== 'function' || typeof G.weaponDueIdxForFloor !== 'function') return;
  for (let f = 1; f <= 25; f++) {
    check(`C1 ceilingMax F${f} = ${CEIL_MAX(f)} (tier ${CEIL_TIER(f)})`,
      G.weaponCeilingMaxIdx(f) === CEIL_MAX(f), 'got ' + G.weaponCeilingMaxIdx(f));
  }
  // MC-LADDER (W-LADDER): the due rule is now utility-aware — the due
  // is null not only at/above the ceiling but also when no
  // utility-superior weapon exists within the ceiling (holding the
  // band's utility-max: Hexed Halberd idx 18 on F16-20, the only such
  // holding — every other band's utility-max is its top idx). Below
  // the ceiling with a superior weapon available, the due is a utility
  // upgrade strictly above current and within the ceiling.
  let bad = 0, n = 0;
  for (let f = 1; f <= 25; f++) {
    for (let cur = 0; cur <= 23; cur++) {
      n++;
      const due = G.weaponDueIdxForFloor(f, cur);
      let superiorExists = false;
      for (let i = cur + 1; i <= CEIL_MAX(f); i++) {
        if (G.weaponValue(i) > G.weaponValue(cur)) { superiorExists = true; break; }
      }
      if (cur >= CEIL_MAX(f) || !superiorExists) {
        if (due !== null) { bad++; if (bad <= 3) console.log(`  C1 violation: F${f} cur=${cur} due=${due} (expected null)`); }
      } else {
        if (due === null || !(due > cur) || due > CEIL_MAX(f) || TIER(due) > CEIL_TIER(f)
            || !(G.weaponValue(due) > G.weaponValue(cur))) {
          bad++;
          if (bad <= 3) console.log(`  C1 violation: F${f} cur=${cur} due=${due} (expected a utility upgrade in (${cur},${CEIL_MAX(f)}])`);
        }
      }
    }
  }
  check('C1 due rule holds for all 25 floors x 24 idx (null at/above ceiling or with no utility-superior weapon in band; utility upgrade in (cur,ceiling] otherwise)',
    bad === 0, `bad=${bad}/${n}`);
  // Determinism note: the due pick draws seeded rnd; the property above
  // holds for every draw, so no seed sweep is needed here.
})();

// ================= C2: generation per floor band =================
(function sectionC2() {
  // Arrival at the ceiling top: no weapon, gold cache, green.
  let cacheFloors = 0, cacheTotal = 0;
  for (let seed = 1; seed <= 20; seed++) {
    for (const f of NONBOSS) {
      const G = genAt(seed, f, CEIL_MAX(f));
      cacheTotal++;
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check(`C2 seed ${seed} F${f} arr=top-ceiling ${CEIL_MAX(f)}: no weapon placed`,
        weapons.length === 0, 'weapons=' + weapons.length);
      check(`C2 seed ${seed} F${f} arr=top-ceiling: genWeaponDueIdx is null`,
        G.genWeaponDueIdx === null, 'due=' + G.genWeaponDueIdx);
      const cache = G.genWeaponCacheTile;
      const cacheItem = cache && G.items.find((i) => i.kind === 'gold' && i.x === cache.x && i.y === cache.y);
      if (cache && cacheItem) cacheFloors++;
      check(`C2 seed ${seed} F${f} arr=top-ceiling: gold cache at the snapshot tile`,
        !!(cache && cacheItem), 'snapshot=' + JSON.stringify(cache));
      if (cacheItem) {
        check(`C2 seed ${seed} F${f} arr=top-ceiling: cache amount inside the ordinary gold-pile range`,
          cacheItem.amt >= 5 + f * 3 && cacheItem.amt <= 20 + f * 3,
          'amt=' + cacheItem.amt);
      }
      const v = G.validateFloor();
      check(`C2 seed ${seed} F${f} arr=top-ceiling: validateFloor green`,
        v && v.ok === true, v && v.reason);
    }
  }
  check('C2 gold cache present on every ceiling-top floor (rate 1.0)',
    cacheFloors === cacheTotal, `cache=${cacheFloors}/${cacheTotal}`);
  // Arrival mid-tier: exactly one weapon, within ceiling, above arrival.
  for (let seed = 1; seed <= 20; seed++) {
    for (const f of NONBOSS) {
      const mid = (CEIL_TIER(f) - 1) * 4 + 1; // second weapon of the ceiling tier
      const G = genAt(seed, f, mid - 1);
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check(`C2 seed ${seed} F${f} arr=${mid - 1}: exactly one weapon`,
        weapons.length === 1, 'count=' + weapons.length);
      if (weapons.length === 1) {
        check(`C2 seed ${seed} F${f} arr=${mid - 1}: due idx in (arrival, ceiling]`,
          weapons[0].idx > mid - 1 && weapons[0].idx <= CEIL_MAX(f),
          'idx=' + weapons[0].idx + ' ceiling=' + CEIL_MAX(f));
        check(`C2 seed ${seed} F${f} arr=${mid - 1}: genWeaponDueIdx matches the placed weapon`,
          G.genWeaponDueIdx === weapons[0].idx, 'due=' + G.genWeaponDueIdx);
        check(`C2 seed ${seed} F${f} arr=${mid - 1}: no gold cache when a weapon is due`,
          G.genWeaponCacheTile == null, 'cache=' + JSON.stringify(G.genWeaponCacheTile));
      }
      const v = G.validateFloor();
      check(`C2 seed ${seed} F${f} arr=${mid - 1}: validateFloor green`,
        v && v.ok === true, v && v.reason);
    }
  }
  // Boss floors: no weapon and no cache whatever the arrival idx.
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [5, 10, 15, 20, 25]) {
      for (const arr of [0, CEIL_MAX(f)]) {
        const G = genAt(seed, f, arr);
        const weapons = G.items.filter((i) => i.kind === 'weapon');
        check(`C2 seed ${seed} F${f} (boss) arr=${arr}: no weapon, no cache`,
          weapons.length === 0 && G.genWeaponDueIdx === null && G.genWeaponCacheTile == null,
          `weapons=${weapons.length} due=${G.genWeaponDueIdx} cache=${JSON.stringify(G.genWeaponCacheTile)}`);
      }
    }
  }
})();

// ================= C3: corridor preservation =================
(function sectionC3() {
  // Due weapons on F1-2 / F6-8 stay on the corridor (P3 + weapon-lag pins).
  let corrW = 0, totW = 0;
  for (let seed = 1; seed <= 20; seed++) {
    for (const f of [1, 2, 6, 7, 8]) {
      const G = genAt(seed, f, 0); // arrival on tier 1: a weapon is always due
      totW++;
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      if (weapons.length !== 1) continue;
      const t = G.genWeaponCorridorTile;
      if (t && t.x === weapons[0].x && t.y === weapons[0].y) corrW++;
    }
  }
  check('C3 F1-2/F6-8 due weapons on the corridor tile (rate >= 0.90)',
    corrW / totW >= 0.90, `corridor=${corrW}/${totW}`);
  // Gold caches on F6-8 land on the narrow (<=2-neighbour) corridor tile.
  let narrow = 0, totC = 0;
  for (let seed = 1; seed <= 20; seed++) {
    for (const f of [6, 7, 8]) {
      const G = genAt(seed, f, CEIL_MAX(f));
      totC++;
      const c = G.genWeaponCacheTile;
      if (c && floorNeighbours(G, c.x, c.y) <= 2) narrow++;
    }
  }
  check('C3 F6-8 gold caches on a narrow corridor tile (rate >= 0.90)',
    narrow / totC >= 0.90, `narrow=${narrow}/${totC}`);
})();

// ================= C4: merchant =================
(function sectionC4() {
  function merchantAt(G, seed, floor, weaponIdx) {
    G.setDifficulty('delver');
    G.resetRun('knight', seed);
    G.player.weaponIdx = weaponIdx;
    G.floorNum = floor;
    G.genFloor();
    return G;
  }
  function adjacentTile(G) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const d of dirs) {
      const x = G.merchant.x + d[0], y = G.merchant.y + d[1];
      if (G.isFloor(x, y)) return { x, y };
    }
    return null;
  }
  for (const f of [3, 8, 13, 18, 23]) {
    // At the ceiling top: weapon slot sold out, nothing above ceiling.
    for (let seed = 1; seed <= 10; seed++) {
      const G = merchantAt(boot(script), seed, f, CEIL_MAX(f));
      const stock = G.buildMerchantStock(f);
      check(`C4 seed ${seed} F${f} arr=top-ceiling: weapon slot is sold out`,
        !!(stock && stock[1] && stock[1].sold === true),
        'slot=' + JSON.stringify(stock && stock[1]));
      check(`C4 seed ${seed} F${f} arr=top-ceiling: no offered idx above the ceiling`,
        !(stock && stock[1] && typeof stock[1].idx === 'number' && stock[1].idx > CEIL_MAX(f)),
        'idx=' + (stock && stock[1] && stock[1].idx));
      // Buying the sold-out slot fails and charges nothing. The player
      // is given ample gold first, so on the baseline (slot NOT sold)
      // this buy SUCCEEDS and the check fails — a true red — while
      // after the fix the sold-out slot refuses it.
      if (G.merchant) {
        const t = adjacentTile(G);
        if (t) {
          G.player.x = t.x; G.player.y = t.y;
          G.gold = 10000;
          const goldBefore = G.gold;
          const ok = G.buyItem(G.player, 1);
          check(`C4 seed ${seed} F${f} arr=top-ceiling: buying the sold-out weapon slot fails without charging`,
            ok === false && G.gold === goldBefore, `ok=${ok} gold ${goldBefore}->${G.gold}`);
        }
      }
    }
    // One below the top: offer is exactly arrival+1, within ceiling —
    // MC-LADDER: except on F18, where arrival 18 is Hexed Halberd
    // (utility 31.05, the band's utility-max) and the next idx (19,
    // Soulrender 30.8) is a utility DOWNGRADE, so the ladder offers
    // nothing and the slot is sold out instead. On every other floor
    // arrival+1 is a utility upgrade, so the offer is unchanged.
    for (let seed = 1; seed <= 10; seed++) {
      const G = merchantAt(boot(script), seed, f, CEIL_MAX(f) - 1);
      const stock = G.buildMerchantStock(f);
      if (f === 18) {
        check(`C4 seed ${seed} F${f} arr=${CEIL_MAX(f) - 1} (Hexed Halberd, band utility-max): weapon slot is sold out, not a Soulrender downgrade`,
          !!(stock && stock[1] && stock[1].sold === true),
          'slot=' + JSON.stringify(stock && stock[1]));
      } else {
        check(`C4 seed ${seed} F${f} arr=${CEIL_MAX(f) - 1}: weapon offer is arrival+1 within the ceiling`,
          !!(stock && stock[1] && stock[1].idx === CEIL_MAX(f) && stock[1].sold !== true),
          'slot=' + JSON.stringify(stock && stock[1]));
      }
    }
    // Reroll: never offers above the ceiling, at ceiling-top or mid-tier arrival.
    for (let seed = 1; seed <= 10; seed++) {
      for (const arr of [CEIL_MAX(f), CEIL_MAX(f) - 2]) {
        const G = merchantAt(boot(script), seed, f, arr);
        const rr = G.buildRerollStock(f);
        check(`C4 seed ${seed} F${f} arr=${arr}: reroll weapon never above the ceiling`,
          !!(rr && rr[1] && (typeof rr[1].idx !== 'number' || rr[1].idx <= CEIL_MAX(f))),
          'idx=' + (rr && rr[1] && rr[1].idx));
      }
    }
  }
  // No merchant on non-merchant floors (unchanged pin).
  for (const f of [1, 2, 4, 6, 7]) {
    const G = merchantAt(boot(script), 1, f, 0);
    check(`C4 F${f}: no merchant (unchanged)`, !G.merchant);
  }
})();

// ================= C5: fallback floor =================
(function sectionC5() {
  for (let seed = 1; seed <= 10; seed++) {
    for (const [f, arr] of [[6, 11], [7, 11], [3, 7], [13, 15], [2, 7]]) {
      const G = boot(script);
      G.setDifficulty('delver');
      G.resetRun('knight', seed);
      G.player.weaponIdx = arr;
      G.floorNum = f;
      G.genFallbackFloor();
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check(`C5 seed ${seed} F${f} arr=${arr} (ceiling top): fallback places no weapon`,
        weapons.length === 0, 'weapons=' + weapons.length);
      check(`C5 seed ${seed} F${f} arr=${arr}: fallback due is null`,
        G.genWeaponDueIdx === null, 'due=' + G.genWeaponDueIdx);
      const c = G.genWeaponCacheTile;
      check(`C5 seed ${seed} F${f} arr=${arr}: fallback places a gold cache at the weapon tile`,
        !!(c && c.x === 2 && c.y === 1 && G.items.some((i) => i.kind === 'gold' && i.x === 2 && i.y === 1)),
        'cache=' + JSON.stringify(c));
      const v = G.validateFloor();
      check(`C5 seed ${seed} F${f} arr=${arr}: fallback validateFloor green`,
        v && v.ok === true, v && v.reason);
    }
    // Arrival below the ceiling top: fallback still owes a within-ceiling weapon.
    for (const [f, arr] of [[6, 7], [13, 12]]) {
      const G = boot(script);
      G.setDifficulty('delver');
      G.resetRun('knight', seed);
      G.player.weaponIdx = arr;
      G.floorNum = f;
      G.genFallbackFloor();
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check(`C5 seed ${seed} F${f} arr=${arr}: fallback owes one within-ceiling weapon`,
        weapons.length === 1 && weapons[0].idx > arr && weapons[0].idx <= CEIL_MAX(f),
        'weapons=' + JSON.stringify(weapons.map((w) => w.idx)));
    }
  }
})();

// ---------- C6 boot with a shared localStorage store ----------
// vm-boot's boot() carries no localStorage, so suspend/resume across
// boots needs the persist-harness boot shape (shared backing store,
// one object per simulated profile dir). Copied from
// mc9-weapon-lag.cjs's boot() (same stub DOM ids).
const gradStub = { addColorStop: () => {} };
const ctxStub2 = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => gradStub;
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return (...a) => undefined;
    return undefined;
  },
  set: () => true,
});
const BUTTON_IDS = new Set(['startBtn', 'againBtn', 'drinkBtn', 'muteBtn', 'dailyBtn',
  'continueBtn', 'tutorialBtn', 'tutorialCloseBtn', 'pauseBtn', 'resumeBtn',
  'suspendQuitBtn', 'quitMenuBtn', 'quitConfirmYes', 'quitConfirmNo',
  'inventoryCloseBtn', 'achievementsBtn', 'achievementsCloseBtn',
  'statsBtn', 'statsCloseBtn', 'creditsBtn', 'creditsCloseBtn',
  'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn',
  'merchantCloseBtn', 'canvasRetryBtn', 'canvasContinueBtn',
  'relicOfferKeepBtn']);
function makeEl2(id) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90, value: '', checked: false,
    _cls: new Set(), _handlers: {},
    _tag: BUTTON_IDS.has(id) ? 'button' : 'div',
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getClientRects: () => [{ width: 100, height: 40 }],
    getContext: () => ctxStub2,
    setAttribute: (k, v) => { el['attr:' + k] = v; },
    getAttribute: (k) => el['attr:' + k],
    querySelector: () => null,
    querySelectorAll: () => el.children.filter((c) =>
      c._tag === 'button' || c._tag === 'input' || c._tag === 'select' || c._tag === 'textarea'),
    appendChild: (child) => { el.children.push(child); return child; },
    focus: () => {},
  };
  return el;
}
const ALL_IDS2 = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
  'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
  'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
  'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
  'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
  'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
  'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
  'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
  'seedInput', 'dailyBtn', 'dailyInfo', 'buildSummaryLine',
  'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine',
  'boonLine', 'pauseOverlay', 'pauseTitle', 'resumeBtn', 'suspendQuitBtn',
  'quitMenuBtn', 'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
  'tutorialOverlay', 'tutorialTitle', 'tutorialBtn', 'tutorialCloseBtn',
  'inventoryOverlay', 'inventoryTitle', 'inventoryCloseBtn',
  'achievementsOverlay', 'achievementsTitle', 'achievementsBtn',
  'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
  'statsOverlay', 'statsTitle', 'statsBtn', 'statsCloseBtn', 'statsBody', 'runsBody',
  'creditsOverlay', 'creditsTitle', 'creditsBtn', 'creditsCloseBtn',
  'continueBtn', 'srAnnouncer', 'srAnnouncerAssertive',
  'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
  'relicOfferOverlay', 'relicOfferTitle', 'relicOfferIncoming', 'relicOfferList',
  'relicOfferKeepBtn'];
const vm = require('vm');
const { FakeAudioContext } = require('./fake-audio.cjs');
function bootStored(store) {
  FakeAudioContext.resetInstances();
  const elements = {};
  ALL_IDS2.forEach((id) => { elements[id] = makeEl2(id); });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'tutorialOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'continueBtn', 'quitConfirmRow',
    'relicOfferOverlay'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl2(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: () => makeEl2('dyn'),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    localStorage: lsStub,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: FakeAudioContext,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    Date,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc9-mc121-boot-stored' });
  return sandbox;
}

// ================= C6: save round-trip =================
(function sectionC6() {
  const store = {};
  // Cache floor: the gold cache survives suspend/resume identical.
  const b1 = bootStored(store);
  b1.setDifficulty('delver');
  b1.resetRun('knight', 7);
  b1.player.weaponIdx = CEIL_MAX(6);
  b1.floorNum = 6;
  b1.genFloor();
  const cacheBefore = b1.genWeaponCacheTile;
  check('C6 setup: F6 ceiling-top floor has a gold cache', !!cacheBefore,
    'cache=' + JSON.stringify(cacheBefore));
  const itemsBefore = JSON.stringify(b1.items.map((i) => [i.kind, i.x, i.y, i.idx || null, i.amt || null]));
  const sus = b1.suspendRun();
  check('C6 cache-floor suspend succeeds', !!(sus && sus.ok), sus && sus.reason);
  const b2 = bootStored(store);
  const res = b2.resumeRun();
  check('C6 cache-floor resume succeeds', !!(res && res.ok), res && res.reason);
  const itemsAfter = JSON.stringify(b2.items.map((i) => [i.kind, i.x, i.y, i.idx || null, i.amt || null]));
  check('C6 full item list (incl. gold cache) survives suspend/resume unchanged',
    itemsAfter === itemsBefore, 'before=' + itemsBefore.length + ' chars after=' + itemsAfter.length + ' chars');
  check('C6 resumed weaponIdx is unchanged (nothing discarded)',
    b2.player.weaponIdx === CEIL_MAX(6), 'weaponIdx=' + b2.player.weaponIdx);
  // Due-weapon floor: the weapon survives suspend/resume (W4 shape).
  const store2 = {};
  const c1 = bootStored(store2);
  c1.setDifficulty('delver');
  c1.resetRun('knight', 7);
  c1.player.weaponIdx = 7;
  c1.floorNum = 6;
  c1.genFloor();
  const wBefore = c1.items.filter((i) => i.kind === 'weapon');
  check('C6 setup: F6 mid-tier floor has exactly one due weapon', wBefore.length === 1,
    'count=' + wBefore.length);
  const itemsBefore2 = JSON.stringify(c1.items.map((i) => [i.kind, i.x, i.y, i.idx || null, i.amt || null]));
  const sus2 = c1.suspendRun();
  check('C6 due-weapon suspend succeeds', !!(sus2 && sus2.ok), sus2 && sus2.reason);
  const c2 = bootStored(store2);
  const res2 = c2.resumeRun();
  check('C6 due-weapon resume succeeds', !!(res2 && res2.ok), res2 && res2.reason);
  if (res2 && res2.ok) {
    const itemsAfter2 = JSON.stringify(c2.items.map((i) => [i.kind, i.x, i.y, i.idx || null, i.amt || null]));
    check('C6 due weapon survives suspend/resume unchanged',
      itemsAfter2 === itemsBefore2, 'before=' + itemsBefore2.length + ' chars after=' + itemsAfter2.length + ' chars');
  }
  // Legacy overshoot state: a save holding tier 4 on F9 loads fine and
  // the weapon is NOT discarded (validation accepts every legit state).
  const store3 = {};
  const d1 = bootStored(store3);
  d1.setDifficulty('delver');
  d1.resetRun('knight', 7);
  d1.player.weaponIdx = 12; // tier 4 held on F9 — pre-fix legacy state
  d1.floorNum = 9;
  d1.genFloor();
  const sus3 = d1.suspendRun();
  check('C6 legacy-state suspend succeeds', !!(sus3 && sus3.ok), sus3 && sus3.reason);
  const d2 = bootStored(store3);
  const res3 = d2.resumeRun();
  check('C6 legacy-state resume succeeds (save validation accepts idx 12)',
    !!(res3 && res3.ok), res3 && res3.reason);
  if (res3 && res3.ok) {
    check('C6 legacy tier-4 weapon is NOT silently discarded on resume',
      d2.player.weaponIdx === 12, 'weaponIdx=' + d2.player.weaponIdx);
  }
})();

// ================= C7: bot end-to-end (seeds 13-24, Delver) =================
(function sectionC7() {
  const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
  let runs = 0, overshootObs = 0, reachedF9 = 0, t4AtF9 = 0, reachedF10 = 0, t4AtF10 = 0, wins = 0;
  let maxFloor = 0, floorSum = 0;
  for (let seed = 13; seed <= 24; seed++) {
    for (const cls of CLASSES) {
      runs++;
      const G = boot(script);
      measure.startSeededRun(G, cls, 'delver', seed);
      const ctx = { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
      let iters = 0, lastFloor = 1, runOvershoot = 0;
      const entryTier = {};
      entryTier[1] = TIER(G.player.weaponIdx);
      while (G.gameState === 'playing' && G.turnCount < 3000 && iters < 10000) {
        iters++;
        bot.stepSkilledV12(G, ctx);
        if (G.floorNum !== lastFloor) {
          entryTier[G.floorNum] = TIER(G.player.weaponIdx);
          lastFloor = G.floorNum;
        }
        if (TIER(G.player.weaponIdx) > CEIL_TIER(G.floorNum)) runOvershoot++;
      }
      overshootObs += runOvershoot;
      if (entryTier[9] !== undefined) { reachedF9++; if (entryTier[9] >= 4) t4AtF9++; }
      if (entryTier[10] !== undefined) { reachedF10++; if (entryTier[10] >= 4) t4AtF10++; }
      if (G.gameState === 'won') wins++;
      maxFloor = Math.max(maxFloor, G.floorNum);
      floorSum += G.floorNum;
    }
  }
  check('C7 no run ever holds a tier above its current floor\'s ceiling (48 Delver runs, seeds 13-24)',
    overshootObs === 0, 'overshoot observations=' + overshootObs);
  check('C7 tier-4 share at F9 entry is 0',
    t4AtF9 === 0, `t4=${t4AtF9}/${reachedF9}`);
  check('C7 tier-4 share at F10 entry is 0',
    t4AtF10 === 0, `t4=${t4AtF10}/${reachedF10}`);
  console.log(`C7 INFO: runs=${runs} wins=${wins} meanFloor=${(floorSum / runs).toFixed(2)} maxFloor=${maxFloor} reachedF9=${reachedF9} reachedF10=${reachedF10} (wins/floors reported, not asserted)`);
})();

console.log(`\nmc9-mc121: ${passes} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('FAILURES:\n' + failures.map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
process.exit(0);
