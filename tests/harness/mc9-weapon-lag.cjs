'use strict';
// THE MOSSY CRYPT — MC9 §4.6 experiment #1 (weapon lag) regression harness
// (W-WEAPON-LAG, Wave C).
//
// The due tier-3 weapon (atk 13-16) is placed on every non-boss floor, but
// on F6-F8 the random scatter leaves it unfound: mean weaponAtk stays
// 11.6-12.0 through F8 and only jumps at F9 via the F8 merchant
// (MC9_F6PRESSURE_EVIDENCE.md §3/§6). The fix relocates the F6-F8 due
// weapon onto the stairs-route corridor out of the start room — the proven
// Step 1 P3 mechanism (F3-entry tier-2 share 40% -> 0.958).
//
// Every section is written to FAIL on the frozen baseline (a9341eb, which
// scatters the F6-F8 due weapon): W1's corridor rate is ~1-5% there, and
// W3's F7-entry tier-3 share is ~40% there. Nothing here weakens an
// existing expectation.
//
//   W1  F6-F8 due weapon is on the rooms[0]->rooms[1] corridor (or the
//       fallback provably had no free corridor tile); exactly one weapon;
//       due idx is tier 3; validateFloor() green.
//   W2  F1-F2 corridor placement still holds (P3 pin); F3-F5/F9 due idx
//       rule + single weapon + validateFloor; F10 boss floor has no
//       due weapon.
//   W3  Bot end-to-end: Delver, seeds 1-12 x 4 classes, stepSkilledV12
//       to F7; >= 85% of F7-entrants hold a tier-3 weapon; weaponIdx
//       never decreases across floors (no downgrade, MC-105).
//   W4  Save round-trip: a corridor-placed F6 weapon survives
//       suspend/resume with identical x/y/idx and no duplicated items.
//   W5  Tier-4 clamp pin: arriving on F7 holding the top tier-3 (idx 11)
//       the due pick clamps to idx 12 and is still corridor-placed
//       (pre-existing monotonic rule, not created by this arm).
//
// Usage: node tests/harness/mc9-weapon-lag.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

let failures = [];
let passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

const { gameScript } = require('./load-game.cjs');
const { FakeAudioContext } = require('./fake-audio.cjs');
const bot = require('./skilled-bot.cjs');
const measure = require('./mc9-measure.cjs');
const script = gameScript();

// ---------- boot (adapted from mc9-relic-choice.cjs: localStorage stub,
// captured keydown handlers, all overlay ids) ----------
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
const BUTTON_IDS = new Set(['startBtn', 'againBtn', 'drinkBtn', 'muteBtn', 'dailyBtn',
  'continueBtn', 'tutorialBtn', 'tutorialCloseBtn', 'pauseBtn', 'resumeBtn',
  'suspendQuitBtn', 'quitMenuBtn', 'quitConfirmYes', 'quitConfirmNo',
  'inventoryCloseBtn', 'achievementsBtn', 'achievementsCloseBtn',
  'statsBtn', 'statsCloseBtn', 'creditsBtn', 'creditsCloseBtn',
  'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn',
  'merchantCloseBtn', 'canvasRetryBtn', 'canvasContinueBtn',
  'relicOfferKeepBtn']);
function makeEl(id) {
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
    getContext: () => ctxStub,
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
const ALL_IDS = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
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
function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  const elements = {};
  ALL_IDS.forEach((id) => { elements[id] = makeEl(id); });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'tutorialOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'continueBtn', 'quitConfirmRow',
    'relicOfferOverlay'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  const store = (opts.store) || {};
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
  };
  let activeEl = null;
  Object.defineProperty(documentStub, 'activeElement', { get: () => activeEl });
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
  vm.runInContext(script, sandbox, { filename: 'mc9-weapon-lag-boot' });
  return {
    G: sandbox, elements, store,
    fireKeydown: (ev) => {
      (docHandlers.keydown || []).forEach((fn) => { try { fn(ev); } catch (e) {} });
    },
    click: (id) => {
      const el = elements[id];
      const fns = el && el._handlers && el._handlers.click;
      if (!fns || !fns.length) return false;
      fns.forEach((fn) => { try { fn({}); } catch (e) {} });
      return true;
    },
  };
}

// ---------- corridor placement (via the genWeaponCorridorTile snapshot) ----------
// generation.js records the corridor tile the due weapon was placed on
// (or null when it stayed at its scatter tile) in the bare global
// genWeaponCorridorTile — same snapshot style as genWeaponDueIdx /
// lastGenAttempts. `rooms` is a local inside genFloorAttempt and is NOT
// visible to harnesses, so the corridor path cannot be recomputed here;
// the snapshot is the mechanism's own record of where it put the weapon.
// A null snapshot on F6-F8/F1-F2 means the fallback fired (no free
// corridor tile); the weapon must still exist with the right idx.
function weaponOnCorridor(G, weapon) {
  const t = G.genWeaponCorridorTile;
  return !!t && t.x === weapon.x && t.y === weapon.y;
}

// Generate one floor in a fresh boot and return the game context.
function genFloorAt(seed, floor, weaponIdx) {
  const b = boot({});
  b.G.setDifficulty('delver');
  b.G.resetRun('knight', seed);
  b.G.player.weaponIdx = weaponIdx;
  b.G.floorNum = floor;
  b.G.genFloor();
  return b;
}

// ================= W1: F6-F8 due weapon on the corridor =================
(function sectionW1() {
  let corridor = 0, fallback = 0, total = 0;
  for (let seed = 1; seed <= 40; seed++) {
    for (const f of [6, 7, 8]) {
      const b = genFloorAt(seed, f, 7); // arrive on Rune Sword (tier-2 top)
      const G = b.G;
      total++;
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check(`W1 seed ${seed} F${f}: exactly one weapon item on the floor`,
        weapons.length === 1, 'count=' + weapons.length);
      if (weapons.length !== 1) continue;
      const w = weapons[0];
      check(`W1 seed ${seed} F${f}: due idx is tier 3 (8-11)`,
        w.idx >= 8 && w.idx <= 11, 'idx=' + w.idx);
      check(`W1 seed ${seed} F${f}: genWeaponDueIdx matches the placed weapon`,
        G.genWeaponDueIdx === w.idx, 'due=' + G.genWeaponDueIdx + ' placed=' + w.idx);
      const onCorr = weaponOnCorridor(G, w);
      // The snapshot is the mechanism's own record: onCorridor means the
      // relocate ran; a null snapshot means the fallback fired (no free
      // corridor tile) and the weapon stayed at its scatter tile.
      check(`W1 seed ${seed} F${f}: weapon is on the corridor tile recorded by the mechanism`,
        onCorr, 'snapshot=' + JSON.stringify(G.genWeaponCorridorTile) + ' at ' + w.x + ',' + w.y);
      if (onCorr) corridor++;
      else fallback++;
      const v = G.validateFloor();
      check(`W1 seed ${seed} F${f}: validateFloor green`,
        v && v.ok === true, v && v.reason);
    }
  }
  const rate = corridor / total;
  check('W1 corridor-placement rate F6-F8 >= 0.90',
    rate >= 0.90, `corridor=${corridor} fallback=${fallback} total=${total} rate=${rate.toFixed(3)}`);
})();

// ================= W2: F1-F2 pin, F3-F5/F9 rule, F10 no weapon =================
(function sectionW2() {
  // F1-F2: P3 corridor placement still holds (arrival on tier 1).
  let corridor12 = 0, total12 = 0;
  for (let seed = 1; seed <= 20; seed++) {
    for (const f of [1, 2]) {
      const b = genFloorAt(seed, f, 0);
      const G = b.G;
      total12++;
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      if (weapons.length !== 1) continue;
      if (weaponOnCorridor(G, weapons[0])) corridor12++;
      const v = G.validateFloor();
      check(`W2 seed ${seed} F${f}: validateFloor green`, v && v.ok === true, v && v.reason);
    }
  }
  check('W2 F1-F2 corridor-placement rate >= 0.90 (P3 pin)',
    corridor12 / total12 >= 0.90, `corridor=${corridor12}/${total12}`);
  // F3/F4/F9: due idx rule + single weapon + validateFloor (no placement
  // change there; the sweep's F1-F5 identity check covers "unchanged").
  // Arrival idx 7 (Rune Sword): F3/F4 tier-2 pick (4-7) is <= 7, so the
  // monotonic clamp makes the due idx exactly 8 (Kingsbane, tier 3);
  // F9 tier-3 pick (8-11) is already above 7, so idx is 8-11.
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [3, 4, 9]) {
      const b = genFloorAt(seed, f, 7);
      const G = b.G;
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check(`W2 seed ${seed} F${f}: exactly one weapon item`,
        weapons.length === 1, 'count=' + weapons.length);
      if (weapons.length === 1) {
        if (f === 9) {
          check(`W2 seed ${seed} F9: due idx is tier 3 (8-11)`,
            weapons[0].idx >= 8 && weapons[0].idx <= 11, 'idx=' + weapons[0].idx);
        } else {
          check(`W2 seed ${seed} F${f}: due idx is exactly 8 (tier-2 pick clamped above arrival 7)`,
            weapons[0].idx === 8, 'idx=' + weapons[0].idx);
        }
        check(`W2 seed ${seed} F${f}: no corridor snapshot (scatter kept outside the arm)`,
          G.genWeaponCorridorTile === null, 'snapshot=' + JSON.stringify(G.genWeaponCorridorTile));
      }
      const v = G.validateFloor();
      check(`W2 seed ${seed} F${f}: validateFloor green`, v && v.ok === true, v && v.reason);
    }
  }
  // F5 and F10 are boss floors: no due weapon is placed.
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [5, 10]) {
      const b = genFloorAt(seed, f, 7);
      const weapons = b.G.items.filter((i) => i.kind === 'weapon');
      check(`W2 seed ${seed} F${f} (boss): no due weapon placed`,
        weapons.length === 0, 'count=' + weapons.length);
    }
  }
})();

// ================= W5: tier-4 clamp pin (arrival holding top tier-3) ======
(function sectionW5() {
  let corridor = 0, total = 0;
  for (let seed = 1; seed <= 10; seed++) {
    for (const f of [7, 8]) {
      const b = genFloorAt(seed, f, 11); // holding Grave Mace (idx 11)
      const G = b.G;
      total++;
      const weapons = G.items.filter((i) => i.kind === 'weapon');
      check(`W5 seed ${seed} F${f}: exactly one weapon item`,
        weapons.length === 1, 'count=' + weapons.length);
      if (weapons.length !== 1) continue;
      // Pre-existing monotonic clamp: pick (8-11) <= 11 clamps to 12.
      check(`W5 seed ${seed} F${f}: due idx clamps to 12 (tier 4, one band early)`,
        weapons[0].idx === 12, 'idx=' + weapons[0].idx);
      if (weaponOnCorridor(G, weapons[0])) corridor++;
    }
  }
  check('W5 clamp-case weapon is corridor-placed whenever a free tile exists (rate >= 0.90)',
    corridor / total >= 0.90, `corridor=${corridor}/${total}`);
})();

// ================= W3: bot end-to-end pickup =================
(function sectionW3() {
  const CLASSES = ['knight', 'rogue', 'acolyte', 'ranger'];
  let reachedF7 = 0, tier3AtF7 = 0, downgrades = 0, runs = 0;
  for (let seed = 1; seed <= 12; seed++) {
    for (const cls of CLASSES) {
      runs++;
      const b = boot({});
      const G = b.G;
      measure.startSeededRun(G, cls, 'delver', seed);
      const ctx = { rng: bot.mulberry32((seed * 2654435761) ^ (3 + 1) * 40503), tradedFloor: 0 };
      let iters = 0, maxWeaponIdx = G.player.weaponIdx, sawF7 = false;
      while (G.gameState === 'playing' && G.turnCount < 3000 && iters < 10000) {
        iters++;
        bot.stepSkilledV12(G, ctx);
        if (G.player.weaponIdx < maxWeaponIdx) downgrades++;
        maxWeaponIdx = Math.max(maxWeaponIdx, G.player.weaponIdx);
        if (G.floorNum >= 7) { sawF7 = true; break; }
      }
      if (sawF7) {
        reachedF7++;
        if (G.player.weaponIdx >= 8) tier3AtF7++;
      }
    }
  }
  check('W3 bot reaches F7 in most Delver runs (sanity: no early collapse)',
    reachedF7 >= 40, `reachedF7=${reachedF7}/${runs}`);
  const share = reachedF7 ? tier3AtF7 / reachedF7 : 0;
  check('W3 >= 85% of F7-entrants hold a tier-3 weapon (idx >= 8)',
    share >= 0.85, `tier3=${tier3AtF7}/${reachedF7} share=${share.toFixed(3)}`);
  check('W3 weaponIdx never decreases across a run (no downgrade)',
    downgrades === 0, 'downgrades=' + downgrades);
})();

// ================= W4: save round-trip of a corridor weapon ==============
(function sectionW4() {
  const store = {};
  const b1 = boot({ store });
  b1.G.setDifficulty('delver');
  b1.G.resetRun('knight', 7);
  b1.G.player.weaponIdx = 7;
  b1.G.floorNum = 6;
  b1.G.genFloor();
  const before = b1.G.items.filter((i) => i.kind === 'weapon');
  check('W4 setup: exactly one F6 weapon before suspend',
    before.length === 1, 'count=' + before.length);
  const w0 = before[0];
  check('W4 setup: F6 weapon is corridor-placed',
    weaponOnCorridor(b1.G, w0), 'at ' + w0.x + ',' + w0.y + ' idx=' + w0.idx);
  const itemsBefore = JSON.stringify(b1.G.items.map((i) => [i.kind, i.x, i.y, i.idx || null]));
  const sus = b1.G.suspendRun();
  check('W4 suspend succeeds', !!(sus && sus.ok), sus && sus.reason);
  const b2 = boot({ store });
  const res = b2.G.resumeRun();
  check('W4 resume succeeds', !!(res && res.ok), res && res.reason);
  const after = b2.G.items.filter((i) => i.kind === 'weapon');
  check('W4 resumed floor has exactly one weapon (no duplication)',
    after.length === 1, 'count=' + after.length);
  if (after.length === 1) {
    check('W4 corridor weapon survives suspend/resume (same x/y/idx)',
      after[0].x === w0.x && after[0].y === w0.y && after[0].idx === w0.idx,
      `before=${w0.x},${w0.y},${w0.idx} after=${after[0].x},${after[0].y},${after[0].idx}`);
  }
  const itemsAfter = JSON.stringify(b2.G.items.map((i) => [i.kind, i.x, i.y, i.idx || null]));
  check('W4 full item list survives suspend/resume unchanged',
    itemsAfter === itemsBefore, 'before=' + itemsBefore.length + ' chars after=' + itemsAfter.length + ' chars');
})();

console.log(`\nmc9-weapon-lag: ${passes} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('FAILURES:\n' + failures.map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
process.exit(0);
