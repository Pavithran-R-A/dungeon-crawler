'use strict';
// THE MOSSY CRYPT — MC9 MC-122 / MC-123 / MC-124 / MC-125 regression
// harness (W-MC122-125, Wave D).
//
// Written FAILING-FIRST against the integrated tip 411eaf5 (red run
// recorded in MC9_MC122_125_EVIDENCE.md §0): every new check below
// fails there, because 411eaf5 has no weaponValue, no merchant escrow,
// leaks unidentified relics in the offer dialog, and never traps focus
// in the relic offer overlay. Nothing here weakens an existing
// expectation: the neighbour harnesses (merchant 41/41, relic-choice
// 91/91, play-start-screen 14/14, persist 245/245, combat-pipeline
// 52/52) must stay green at their exact counts, and the two
// relic-choice checks that pin the OLD purchase-final behaviour (R4
// merchant reject, R8 merchant offer rejects) are updated in
// mc9-relic-choice.cjs to the NEW escrow behaviour the MC-123 brief
// mandates — gold never leaves the purse on a rejected merchant offer
// — with strictly stronger assertions (exact charge on accept, slot
// consumed on reject, no free re-draw).
//
//   W1  weaponValue: the shared utility (reach / lifesteal / thorns /
//       crit / pierce), exact values + the two atk/value inversions.
//   W2  bot weapon-choice policy (shopNow) + MC-105 merchant refusal
//       both use weaponValue, not raw attack.
//   W3  merchant UI comparison line + inventory weapon line show the
//       comparison (names, specials, utility values).
//   W4  floor pickup uses weaponValue too (shared rule, all three
//       acquisition paths).
//   E1  merchant relic at the cap is escrow: gold NOT deducted at buy;
//       offer pending with escrow flag + price; slot sold.
//   E2  escrow reject: gold never left the purse; slot stays sold (no
//       free re-draw); build untouched.
//   E3  escrow accept: gold deducted exactly the price at resolve;
//       merchantBuys/goldSpent bumped once, at accept, not at buy.
//   E4  escrow accept with insufficient gold is refused WITHOUT
//       clearing the offer and WITHOUT touching the build.
//   E5  below-cap merchant relic unchanged (pay now, relic granted).
//   E6  pre-purchase disclosure: merchant stock text + offer line state
//       the escrow terms before the player commits.
//   E7  escrow offer survives suspend/resume (flag + price intact);
//       validator accepts escrow, rejects a non-boolean escrow flag.
//   D1  carried UNIDENTIFIED relics in the offer list render as
//       "Strange Relic (unidentified)" — no name, desc or value.
//   D2  incoming unidentified offer still hides identity + value.
//   D3  resolve-replace log never names an unidentified OUTGOING relic.
//   D4  identified carried relics still show name + desc + value.
//   D5  inventory still hides unidentified relics (guard).
//   A1  initial focus: opening the offer focuses Keep Build.
//   A2  keyboard-only decision: 1-8 / 0 resolve via the keydown path.
//   A3  Tab / Shift+Tab containment: focus cycles only within the
//       offer's decision buttons, never to the merchant or canvas.
//   A4  focus restoration: resolve returns focus to the invoker
//       (merchant Buy button / canvas for a field offer).
//   A5  nested dialogs: merchant trap -> offer trap -> merchant trap
//       again on resolve; closeMerchant never drops the offer trap.
//   A6  pause and inventory refuse while an offer is pending.
//   A7  screen-reader semantics: dialog role/aria + assertive announce.
//   A8  gamepad A keeps the build (no soft-lock for pad-only players).
//   A9  re-rendering the overlay after a resume re-traps + refocuses.
//   A10 openMerchant refuses while an offer is pending.
//
// Usage: node tests/harness/mc9-mc122-125.cjs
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

const { gameScript, gameHtml } = require('./load-game.cjs');
const { FakeAudioContext } = require('./fake-audio.cjs');
const bot = require('./skilled-bot.cjs');
const script = gameScript();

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
  'inventoryOverlay', 'inventoryTitle', 'inventoryBody', 'inventoryCloseBtn',
  'achievementsOverlay', 'achievementsTitle', 'achievementsBtn',
  'achievementsCloseBtn', 'achievementsBody', 'achievementsCount',
  'statsOverlay', 'statsTitle', 'statsBtn', 'statsCloseBtn', 'statsBody', 'runsBody',
  'creditsOverlay', 'creditsTitle', 'creditsBtn', 'creditsCloseBtn',
  'continueBtn', 'srAnnouncer', 'srAnnouncerAssertive',
  'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
  'relicOfferOverlay', 'relicOfferTitle', 'relicOfferIncoming', 'relicOfferList',
  'relicOfferKeepBtn'];
// Overlay -> child ids, so the stub DOM has a real tree and the focus
// trap's querySelectorAll discovery finds the buttons (as a real
// browser does). The relic offer's replace buttons are created
// dynamically and appended to relicOfferList, which is itself a child
// of relicOfferOverlay.
const OVERLAY_CHILDREN = {
  merchantOverlay: ['merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'],
  relicOfferOverlay: ['relicOfferTitle', 'relicOfferIncoming', 'relicOfferList', 'relicOfferKeepBtn'],
  pauseOverlay: ['pauseTitle', 'resumeBtn', 'suspendQuitBtn', 'quitMenuBtn',
    'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo'],
  inventoryOverlay: ['inventoryTitle', 'inventoryBody', 'inventoryCloseBtn'],
  tutorialOverlay: ['tutorialTitle', 'tutorialCloseBtn'],
  achievementsOverlay: ['achievementsTitle', 'achievementsCloseBtn'],
  statsOverlay: ['statsTitle', 'statsCloseBtn'],
  creditsOverlay: ['creditsTitle', 'creditsCloseBtn'],
  startScreen: ['startBtn', 'continueBtn', 'tutorialBtn', 'achievementsBtn',
    'statsBtn', 'creditsBtn', 'dailyBtn', 'classSelect', 'dailyInfo'],
  endScreen: ['againBtn'],
};

function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  let activeEl = null; // focus tracking: el.focus() lands here
  let elSeq = 0;
  function isFocusableTag(el) {
    if (!el || typeof el !== 'object') return false;
    if (el._tag === 'button' || el._tag === 'input' || el._tag === 'select' || el._tag === 'textarea') return true;
    const ti = (typeof el.getAttribute === 'function') ? el.getAttribute('tabindex') : undefined;
    return ti !== undefined && ti !== null && parseInt(ti, 10) !== -1;
  }
  function collectFocusable(root) {
    const out = [];
    (function walk(node) {
      for (const c of (node.children || [])) {
        if (isFocusableTag(c)) out.push(c);
        walk(c);
      }
    })(root);
    return out;
  }
  function makeEl(id, tag) {
    const el = {
      id, style: {}, children: [], _cls: new Set(), _handlers: {},
      _tag: tag || (BUTTON_IDS.has(id) ? 'button' : 'div'),
      tagName: (tag || (BUTTON_IDS.has(id) ? 'button' : 'div')).toUpperCase(),
      clientWidth: 1280, clientHeight: 652,
      scrollTop: 0, scrollHeight: 90, value: '', checked: false, disabled: false,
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
      querySelectorAll: () => collectFocusable(el),
      appendChild: (child) => { child._parent = el; el.children.push(child); return child; },
      // A real browser focuses a clicked button; the stub mirrors that
      // so the focus trap records the true invoker.
      focus: () => { activeEl = el; },
      click: () => {
        activeEl = el;
        (el._handlers.click || []).forEach((fn) => { try { fn({}); } catch (e) {} });
      },
    };
    // textContent / innerHTML as accessors: setting to "" drops
    // children, as a real DOM does (renderRelicOfferOverlay clears
    // the list this way before rebuilding the replace buttons).
    let _text = '', _html = '';
    Object.defineProperty(el, 'textContent', {
      get: () => _text,
      set: (v) => { _text = String(v); if (v === '') el.children.length = 0; },
    });
    Object.defineProperty(el, 'innerHTML', {
      get: () => _html,
      set: (v) => { _html = String(v); if (v === '') el.children.length = 0; },
    });
    return el;
  }
  const elements = {};
  ALL_IDS.forEach((id) => { elements[id] = makeEl(id); });
  ['endScreen', 'merchantOverlay', 'canvasError', 'pauseOverlay',
    'tutorialOverlay', 'inventoryOverlay', 'achievementsOverlay',
    'statsOverlay', 'creditsOverlay', 'continueBtn', 'quitConfirmRow',
    'relicOfferOverlay'
  ].forEach((id) => elements[id]._cls.add('hidden'));
  // Link the overlay trees (see OVERLAY_CHILDREN above).
  for (const [parentId, childIds] of Object.entries(OVERLAY_CHILDREN)) {
    const parent = elements[parentId];
    if (!parent) continue;
    for (const cid of childIds) {
      const child = elements[cid];
      if (child && !parent.children.includes(child)) parent.appendChild(child);
    }
  }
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
    createElement: (tag) => makeEl('dyn-' + (++elSeq), tag || 'div'),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
  };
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
  vm.runInContext(script, sandbox, { filename: 'mc9-mc122-125-boot' });
  return {
    G: sandbox, elements, store,
    activeElement: () => activeEl,
    fireKeydown: (ev) => {
      (docHandlers.keydown || []).forEach((fn) => { try { fn(ev); } catch (e) {} });
    },
    fireTab: (shift) => {
      (docHandlers.keydown || []).forEach((fn) => {
        try { fn({ key: 'Tab', shiftKey: !!shift, preventDefault: () => {} }); } catch (e) {}
      });
    },
    click: (id) => {
      const el = elements[id];
      if (!el) return false;
      el.click();
      return true;
    },
  };
}

function startRun(G, diff, cls, seed) {
  G.setDifficulty(diff || 'wanderer');
  G.resetRun(cls || 'knight', seed === undefined ? 4242 : seed);
}
function carryRelics(G, ids) {
  for (const id of ids) {
    const r = G.applyRelic(G.player, id);
    if (!r || !r.ok) throw new Error('carryRelics failed for ' + id + ': ' + (r && r.reason));
  }
  return G.player;
}
function snapStats(p) {
  return JSON.stringify({
    bonusAtk: p.bonusAtk, bonusMaxHp: p.bonusMaxHp, potionBonus: p.potionBonus,
    goldMult: p.goldMult, critChance: p.critChance, dodgeChance: p.dodgeChance,
    lifesteal: p.lifesteal, thorns: p.thorns, hp: p.hp, maxhp: p.maxhp,
    relics: (p.relics || []).slice(), deltas: JSON.parse(JSON.stringify(p.relicDeltas || {})),
  });
}
const EXACT8 = ['whetstone', 'heart-vessel', 'moonwater', 'vampiric-fang',
  'lucky-coin', 'swift-boots', 'thornmail', 'golden-chalice'];
// Stand on a free floor tile adjacent to the merchant (floor 3).
function standByMerchant(b) {
  const G = b.G, p = G.player;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of dirs) {
    const x = G.merchant.x + dx, y = G.merchant.y + dy;
    if (G.isFloor(x, y) && !G.enemies.some((e) => e.x === x && e.y === y)) {
      p.x = x; p.y = y; return true;
    }
  }
  return false;
}
function freshMerchantAtCap() {
  const b = boot({ store: {} });
  startRun(b.G, 'delver', 'knight', 1);
  b.G.floorNum = 3;
  b.G.genFloor();
  b.G.gold = 500;
  carryRelics(b.G, EXACT8);
  const adj = standByMerchant(b);
  return { b, adj };
}

// ================= W1: weaponValue — the shared utility =================
(function sectionW1() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const wv = b.G.weaponValue;
  check('W1 weaponValue exists and is a function', typeof wv === 'function');
  if (typeof wv !== 'function') return;
  const eq = (a, b2) => Math.abs(a - b2) < 1e-9;
  // Exact values (atk-equivalents; see MC9_MC122_125_EVIDENCE.md §MC-122):
  // crit +10% atk, pierce +15% atk, lifesteal +7.5% atk, thorns +2/3,
  // reach +1.5 flat. Unknown index -> 0.
  check('W1 Rusty Sword 4.0, Chipped Dagger 5.5, Oak Club 6.67, Iron Sword 7.0',
    eq(wv(0), 4) && eq(wv(1), 5.5) && eq(wv(2), 6.67) && eq(wv(3), 7),
    '0=' + wv(0) + ' 1=' + wv(1) + ' 2=' + wv(2) + ' 3=' + wv(3));
  check('W1 Hunter Bow 10.5, Vampire Fang 10.75, Rune Sword 12.1',
    eq(wv(5), 10.5) && eq(wv(6), 10.75) && eq(wv(7), 12.1),
    '5=' + wv(5) + ' 6=' + wv(6) + ' 7=' + wv(7));
  check('W1 Ember Axe 16.1, Thornbrand 15.67, Grave Mace 17.2, Floodcaller 19.5',
    eq(wv(9), 16.1) && eq(wv(10), 15.67) && eq(wv(11), 17.2) && eq(wv(12), 19.5),
    '9=' + wv(9) + ' 10=' + wv(10) + ' 11=' + wv(11) + ' 12=' + wv(12));
  check('W1 Doomhammer 21.85, Bloodmoon 21.5, Storm Reaper 24.2, Soulrender 30.8',
    eq(wv(13), 21.85) && eq(wv(14), 21.5) && eq(wv(15), 24.2) && eq(wv(19), 30.8),
    '13=' + wv(13) + ' 14=' + wv(14) + ' 15=' + wv(15) + ' 19=' + wv(19));
  check('W1 special effects beat raw attack: Vampire Fang 10.75 > Hunter Bow 10.5 > Knight Blade 8.0',
    wv(6) > wv(5) && wv(5) > wv(4),
    'fang=' + wv(6) + ' bow=' + wv(5) + ' blade=' + wv(4));
  check('W1 INVERSION 1: Hexed Halberd (atk 27) 31.05 > Soulrender (atk 28) 30.8',
    wv(18) > wv(19), 'halberd=' + wv(18) + ' soulrender=' + wv(19));
  check('W1 INVERSION 2: Bone King Bane (atk 30) 34.5 > Crypt Edge (atk 32) 34.4',
    wv(20) > wv(21), 'bane=' + wv(20) + ' edge=' + wv(21));
  check('W1 unknown / out-of-range index -> 0 (never throws)',
    wv(99) === 0 && wv(-1) === 0 && wv('x') === 0 && wv(23) === 39.6,
    '99=' + wv(99) + ' -1=' + wv(-1) + ' 23=' + wv(23));
  check('W1 weaponSpecialText describes each special (reach / lifesteal / crit / pierce / thorns / none)',
    typeof b.G.weaponSpecialText === 'function'
    && /2 tiles/.test(b.G.weaponSpecialText(5))
    && /15%/.test(b.G.weaponSpecialText(6))
    && /crit/i.test(b.G.weaponSpecialText(7))
    && /second adjacent enemy/i.test(b.G.weaponSpecialText(9))
    && /2 damage/i.test(b.G.weaponSpecialText(2))
    && /no special/i.test(b.G.weaponSpecialText(0)),
    'bow=' + (typeof b.G.weaponSpecialText === 'function' ? b.G.weaponSpecialText(5) : 'n/a'));
})();

// ================= W2: bot policy + MC-105 use weaponValue =================
// ================= W2: bot policy + MC-105 use weaponValue =================
(function sectionW2() {
  // INT-07-01 (W-LADDER): the original W2 setups forced weaponIdx 18/11
  // on floor 3, where the MC-121 ceiling is idx 7 — an illegitimate
  // state (a weapon that floor could never have offered), so the base
  // stock came back sold out and 8 checks failed on the integrated
  // tree. Restaged on floors where the idx is within the ceiling, and
  // asserting the NEW ladder behaviour (MC-LADDER): the merchant now
  // offers the next UTILITY rung, not idx+1, so holding Hexed Halberd
  // on F18 the slot is sold out (best in band) instead of offering the
  // Soulrender downgrade. The Soulrender refusal itself still lives
  // here, on the direct buyItem path (b3), where the offer is injected
  // — MC-105 refusal semantics are unchanged.
  // NOTE: weaponIdx is set BEFORE genFloor — the stock is built at
  // genFloor time from the ladder rule. Potions are topped up and the
  // relic slot pre-sold so the weapon decision is isolated (gold and
  // the sold flag then speak only about the weapon slot).
  //
  // Bot: carrying Hexed Halberd (31.05) on F18, the weapon slot is
  // sold out — nothing in the F16-20 band beats it — so the bot buys
  // no weapon and its gold stays put.
  const b = boot({ store: {} });
  startRun(b.G, 'delver', 'knight', 1);
  b.G.player.weaponIdx = 18; // Hexed Halberd
  b.G.floorNum = 18;
  b.G.genFloor();
  b.G.gold = 500;
  b.G.player.potions = 3;
  b.G.merchant.stock[2].sold = true;
  const G = b.G, p = G.player;
  check('W2 setup: hero adjacent to the merchant', standByMerchant(b));
  check('W2 setup: stock weapon slot is sold out (Halberd is best in band, no finer weapon)',
    G.merchant.stock[1].sold === true, 'slot=' + JSON.stringify(G.merchant.stock[1]));
  const ctx = { tradedFloor: 0 };
  const gold0 = G.gold, buys0 = (G.runStats.merchantBuys || 0);
  bot.shopNow(G, ctx);
  check('W2 bot buys no weapon holding Hexed Halberd on F18 (slot sold out, utility 31.05 unbeaten in band)',
    p.weaponIdx === 18 && G.gold === gold0 && (G.runStats.merchantBuys || 0) === buys0,
    'weaponIdx=' + p.weaponIdx + ' sold=' + G.merchant.stock[1].sold + ' gold=' + G.gold + '/' + gold0);
  // Ladder skip-forward: carrying Ember Axe (16.1) on F8, the merchant
  // offers Grave Mace (17.2) — skipping Thornbrand (15.67) — and the
  // bot buys it.
  const bE = boot({ store: {} });
  startRun(bE.G, 'delver', 'knight', 1);
  bE.G.player.weaponIdx = 9; // Ember Axe
  bE.G.floorNum = 8;
  bE.G.genFloor();
  bE.G.gold = 500;
  bE.G.player.potions = 3;
  bE.G.merchant.stock[2].sold = true;
  check('W2 ladder setup: hero adjacent to the merchant', standByMerchant(bE));
  check('W2 ladder setup: stock weapon is Grave Mace (skip-forward over Thornbrand)',
    bE.G.merchant.stock[1].idx === 11, 'idx=' + bE.G.merchant.stock[1].idx);
  const ctxE = { tradedFloor: 0 };
  bot.shopNow(bE.G, ctxE);
  check('W2 bot BUYS Grave Mace over Ember Axe (utility 17.2 > 16.1, skipping Thornbrand 15.67)',
    bE.G.player.weaponIdx === 11 && bE.G.merchant.stock[1].sold === true,
    'weaponIdx=' + bE.G.player.weaponIdx + ' sold=' + bE.G.merchant.stock[1].sold);
  // Control: Grave Mace (17.2) -> Floodcaller Spear (19.5) is a real
  // upgrade by both rules; the bot still buys it. Restaged on F13
  // (ceiling 15), where Grave Mace is within the ceiling.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'delver', 'knight', 1);
  b2.G.player.weaponIdx = 11; // Grave Mace
  b2.G.floorNum = 13;
  b2.G.genFloor();
  b2.G.gold = 500;
  b2.G.player.potions = 3;
  b2.G.merchant.stock[2].sold = true;
  check('W2 control setup: hero adjacent to the merchant', standByMerchant(b2));
  check('W2 control setup: stock weapon is Floodcaller Spear (weaponIdx+1)',
    b2.G.merchant.stock[1].idx === 12, 'idx=' + b2.G.merchant.stock[1].idx);
  const ctx2 = { tradedFloor: 0 };
  bot.shopNow(b2.G, ctx2);
  check('W2 bot still BUYS Floodcaller Spear over Grave Mace (utility 19.5 > 17.2)',
    b2.G.player.weaponIdx === 12 && b2.G.merchant.stock[1].sold === true,
    'weaponIdx=' + b2.G.player.weaponIdx + ' sold=' + b2.G.merchant.stock[1].sold);
  // MC-105 merchant refusal, direct buyItem path: same inversion.
  // Restaged on F18 (ceiling 19), where both Halberd and Soulrender
  // are legitimate holdings; the offer is injected, as before.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'delver', 'knight', 1);
  b3.G.floorNum = 18;
  b3.G.genFloor();
  b3.G.gold = 500;
  b3.G.player.weaponIdx = 18;
  check('W2 MC-105 setup: hero adjacent to the merchant', standByMerchant(b3));
  b3.G.dispatchAction('merchant');
  b3.G.merchant.stock[1] = { slot: 1, type: 'weapon', idx: 19, name: 'Soulrender',
    price: 10, desc: 'Attack 28. Replaces your current weapon.' };
  const g3 = b3.G.gold;
  const refused = b3.G.buyItem(b3.G.player, 1);
  check('W2 MC-105 merchant refuses Soulrender over Hexed Halberd (utility, not raw atk)',
    refused === false && b3.G.gold === g3 && b3.G.player.weaponIdx === 18
    && b3.G.merchant.stock[1].sold !== true,
    'ok=' + refused + ' gold=' + b3.G.gold + ' weaponIdx=' + b3.G.player.weaponIdx);
  check('W2 MC-105 refusal message cites utility, not raw attack',
    (b3.G.messages[0] || '').indexOf('utility') !== -1,
    'msg=' + (b3.G.messages[0] || ''));
  // Control: the same offer over a weaker weapon still sells.
  b3.G.player.weaponIdx = 11; // Grave Mace 17.2
  b3.G.merchant.stock[1] = { slot: 1, type: 'weapon', idx: 19, name: 'Soulrender',
    price: 10, desc: 'Attack 28. Replaces your current weapon.' };
  const g3b = b3.G.gold;
  const allowed = b3.G.buyItem(b3.G.player, 1);
  check('W2 MC-105 merchant still sells Soulrender over Grave Mace (utility 30.8 > 17.2)',
    allowed === true && b3.G.gold === g3b - 10 && b3.G.player.weaponIdx === 19,
    'ok=' + allowed + ' gold=' + b3.G.gold + ' weaponIdx=' + b3.G.player.weaponIdx);
})();

// ================= W3: merchant UI comparison =================
(function sectionW3() {
  // INT-07-01 (W-LADDER): restaged like W2 (F3 -> F18/F13/F8 — the
  // floors where the staged idx is within the ceiling) and asserting
  // the NEW ladder behaviour: holding Halberd on F18 the stock line
  // is the sold-out slot, not a "no upgrade" downgrade line; holding
  // Ember Axe on F8 the line shows the skipped-to Grave Mace as an
  // upgrade with both utility values.
  const b = boot({ store: {} });
  startRun(b.G, 'delver', 'knight', 1);
  b.G.player.weaponIdx = 18; // Hexed Halberd — before genFloor (stock built from it)
  b.G.floorNum = 18;
  b.G.genFloor();
  b.G.gold = 500;
  check('W3 setup: hero adjacent to the merchant', standByMerchant(b));
  b.G.dispatchAction('merchant');
  const stockText = b.G.document.getElementById('merchantStock').textContent || '';
  check('W3 merchant stock line shows the weapon slot sold out for the best-in-band Halberd',
    stockText.indexOf('No finer weapon') !== -1 && stockText.indexOf('SOLD') !== -1,
    stockText.split('\n')[1] || stockText);
  // Ladder skip-forward line: Ember Axe over Grave Mace reads as an
  // upgrade with both values.
  const bE = boot({ store: {} });
  startRun(bE.G, 'delver', 'knight', 1);
  bE.G.player.weaponIdx = 9; // Ember Axe — before genFloor (stock built from it)
  bE.G.floorNum = 8;
  bE.G.genFloor();
  bE.G.gold = 500;
  check('W3 ladder setup: hero adjacent to the merchant', standByMerchant(bE));
  bE.G.dispatchAction('merchant');
  const stockTextE = bE.G.document.getElementById('merchantStock').textContent || '';
  check('W3 ladder: Ember holder is offered Grave Mace (skipped over Thornbrand)',
    stockTextE.indexOf('Grave Mace') !== -1,
    stockTextE.split('\n')[1] || stockTextE);
  check('W3 ladder: Grave Mace line shows both utility values 16.1 and 17.2 and reads as an upgrade',
    stockTextE.indexOf('16.1') !== -1 && stockTextE.indexOf('17.2') !== -1
    && /an upgrade/i.test(stockTextE),
    stockTextE.split('\n')[1] || stockTextE);
  // Control: over Grave Mace the same offer reads as an upgrade.
  // Restaged on F13 (ceiling 15).
  const b2 = boot({ store: {} });
  startRun(b2.G, 'delver', 'knight', 1);
  b2.G.player.weaponIdx = 11; // Grave Mace — before genFloor (stock built from it)
  b2.G.floorNum = 13;
  b2.G.genFloor();
  b2.G.gold = 500;
  check('W3 control setup: hero adjacent to the merchant', standByMerchant(b2));
  b2.G.dispatchAction('merchant');
  const stockText2 = b2.G.document.getElementById('merchantStock').textContent || '';
  check('W3 control: Floodcaller over Grave Mace reads as an upgrade with both values',
    stockText2.indexOf('Floodcaller Spear') !== -1 && /an upgrade/i.test(stockText2)
    && stockText2.indexOf('17.2') !== -1 && stockText2.indexOf('19.5') !== -1,
    stockText2.split('\n')[1] || stockText2);
  // Inventory weapon line carries the same comparison data.
  // Restaged on F18 so holding Halberd is a legitimate state.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'delver', 'knight', 4242);
  b3.G.floorNum = 18;
  b3.G.player.weaponIdx = 18;
  b3.G.showInventory();
  const invText = b3.elements.inventoryBody.children.map((c) => c.textContent || '').join(' | ');
  check('W3 inventory weapon line shows name, special and utility value',
    invText.indexOf('Hexed Halberd') !== -1 && /pierce/i.test(invText)
    && invText.indexOf('31.1') !== -1, invText.split(' | ')[0] || invText);
})();


// ================= W4: floor pickup uses weaponValue =================
(function sectionW4() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G;
  G.player.weaponIdx = 19; // Soulrender, utility 30.8
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let step = null;
  for (const [dx, dy] of dirs) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !G.itemAt(nx, ny)
        && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)
        && !(typeof G.merchantAt === 'function' && G.merchantAt(nx, ny))) { step = { dx, dy }; break; }
  }
  check('W4 setup: free adjacent tile', !!step);
  if (step) {
    const tx = G.player.x + step.dx, ty = G.player.y + step.dy;
    // Hexed Halberd: LOWER attack (27 < 28) but HIGHER utility (31.05).
    G.items.push({ kind: 'weapon', idx: 18, x: tx, y: ty });
    G.tryMove(step.dx, step.dy);
    check('W4 floor pickup takes Hexed Halberd over Soulrender (utility 31.05 > 30.8, despite atk 27 < 28)',
      G.player.weaponIdx === 18, 'weaponIdx=' + G.player.weaponIdx);
  }
  // Control: a genuinely weaker weapon by utility stays on the floor.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const G2 = b2.G;
  G2.player.weaponIdx = 18; // Hexed Halberd 31.05
  let step2 = null;
  for (const [dx, dy] of dirs) {
    const nx = G2.player.x + dx, ny = G2.player.y + dy;
    if (G2.isFloor(nx, ny) && !G2.enemyAt(nx, ny) && !G2.itemAt(nx, ny)
        && !(G2.stairs && G2.stairs.x === nx && G2.stairs.y === ny)
        && !(typeof G2.merchantAt === 'function' && G2.merchantAt(nx, ny))) { step2 = { dx, dy }; break; }
  }
  check('W4 control setup: free adjacent tile', !!step2);
  if (step2) {
    const tx = G2.player.x + step2.dx, ty = G2.player.y + step2.dy;
    G2.items.push({ kind: 'weapon', idx: 19, x: tx, y: ty }); // Soulrender 30.8
    const nBefore = G2.items.length;
    G2.tryMove(step2.dx, step2.dy);
    check('W4 floor pickup leaves Soulrender on the floor over Hexed Halberd (utility 30.8 < 31.05)',
      G2.player.weaponIdx === 18 && G2.items.length === nBefore,
      'weaponIdx=' + G2.player.weaponIdx + ' items=' + G2.items.length);
  }
})();

// ================= E1: merchant relic at the cap is escrow =================
(function sectionE1() {
  const { b, adj } = freshMerchantAtCap();
  const G = b.G, p = G.player;
  check('E1 setup: hero adjacent to the merchant', adj);
  const gold0 = G.gold;
  const price = G.merchant.stock[2].price;
  b.click('merchantBuy2');
  check('E1 buy at the cap opens a pending merchant offer (escrow, price recorded)',
    p.pendingRelicOffer !== null && p.pendingRelicOffer.source === 'merchant'
    && p.pendingRelicOffer.price === price && p.pendingRelicOffer.escrow === true,
    'offer=' + JSON.stringify(p.pendingRelicOffer) + ' price=' + price);
  check('E1 gold NOT deducted at buy time (escrow: pay only on accept)',
    G.gold === gold0, 'gold=' + G.gold + '/' + gold0 + ' price=' + price);
  check('E1 relic slot is marked sold at buy time (no free re-draw)',
    G.merchant.stock[2].sold === true);
  check('E1 merchantBuys / goldSpent NOT bumped at buy time (bumped at accept)',
    (G.runStats.merchantBuys || 0) === 0 && (G.runStats.goldSpent || 0) === 0,
    'buys=' + (G.runStats.merchantBuys || 0) + ' spent=' + (G.runStats.goldSpent || 0));
  check('E1 offer overlay is visible with the escrow terms stated',
    !b.elements.relicOfferOverlay._cls.has('hidden')
    && (b.elements.relicOfferIncoming.textContent || '').indexOf('paid only if you take it') !== -1,
    b.elements.relicOfferIncoming.textContent || '');
})();

// ================= E2: escrow reject =================
(function sectionE2() {
  const { b, adj } = freshMerchantAtCap();
  const G = b.G, p = G.player;
  check('E2 setup: hero adjacent to the merchant', adj);
  const gold0 = G.gold;
  const price = G.merchant.stock[2].price;
  const snap = snapStats(p);
  const foundBefore = G.runStats.relicsFound;
  b.click('merchantBuy2');
  check('E2 setup: escrow offer pending', p.pendingRelicOffer !== null && p.pendingRelicOffer.escrow === true);
  const res = G.dispatchAction('relicOffer', { action: 'reject' });
  check('E2 reject resolves ok', res === true && p.pendingRelicOffer === null);
  check('E2 reject: gold never left the purse (full escrow, nothing to refund)',
    G.gold === gold0, 'gold=' + G.gold + '/' + gold0 + ' price=' + price);
  check('E2 reject: build byte-identical (stats + relics + receipts)',
    snapStats(p) === snap, 'after=' + snapStats(p));
  check('E2 reject: relicsFound NOT bumped', G.runStats.relicsFound === foundBefore);
  check('E2 reject: slot stays sold — declining forfeits the offer, not the gold',
    G.merchant.stock[2].sold === true);
  check('E2 reject log says the gold stays in the purse',
    (G.messages[0] || '').indexOf('stays in your purse') !== -1,
    'msg=' + (G.messages[0] || ''));
  check('E2 reject: a second buy of the sold slot is refused, gold untouched',
    G.buyItem(p, 2) === false && G.gold === gold0,
    'gold=' + G.gold + '/' + gold0);
})();

// ================= E3: escrow accept =================
(function sectionE3() {
  const { b, adj } = freshMerchantAtCap();
  const G = b.G, p = G.player;
  check('E3 setup: hero adjacent to the merchant', adj);
  const gold0 = G.gold;
  const price = G.merchant.stock[2].price;
  b.click('merchantBuy2');
  const offeredId = p.pendingRelicOffer.id;
  const weakest = 'lucky-coin'; // weakest by relicValue in EXACT8 (0.6)
  check('E3 setup: escrow offer pending for a known relic', p.pendingRelicOffer !== null && typeof offeredId === 'string');
  const res = G.dispatchAction('relicOffer', { action: 'replace', replaceId: weakest });
  check('E3 accept resolves ok, incoming relic joins the build, weakest leaves',
    res === true && p.relics.includes(offeredId) && !p.relics.includes(weakest),
    'relics=' + p.relics.join(','));
  check('E3 accept: gold deducted exactly the price, at resolve time',
    G.gold === gold0 - price, 'gold=' + G.gold + '/' + gold0 + ' price=' + price);
  check('E3 accept: merchantBuys / goldSpent bumped exactly once, at accept',
    (G.runStats.merchantBuys || 0) === 1 && (G.runStats.goldSpent || 0) === price,
    'buys=' + (G.runStats.merchantBuys || 0) + ' spent=' + (G.runStats.goldSpent || 0));
  check('E3 accept: relicsFound bumped once at accept',
    G.runStats.relicsFound === 1, 'found=' + G.runStats.relicsFound);
})();

// ================= E4: escrow accept without enough gold =================
(function sectionE4() {
  const { b, adj } = freshMerchantAtCap();
  const G = b.G, p = G.player;
  check('E4 setup: hero adjacent to the merchant', adj);
  b.click('merchantBuy2');
  const price = p.pendingRelicOffer.price;
  const offeredId = p.pendingRelicOffer.id;
  const snap = snapStats(p);
  // The purse is emptied by an out-of-band path while the offer is
  // pending (buyItem/reroll/combat are all gated; this is the
  // defensive check, driven directly).
  G.gold = 0;
  const res = G.resolveRelicOffer(p, { action: 'replace', replaceId: 'lucky-coin' });
  check('E4 accept with insufficient gold is refused',
    res.ok === false, JSON.stringify(res));
  check('E4 offer stays pending after the refused accept',
    p.pendingRelicOffer !== null && p.pendingRelicOffer.id === offeredId
    && p.pendingRelicOffer.price === price,
    JSON.stringify(p.pendingRelicOffer));
  check('E4 build untouched after the refused accept',
    snapStats(p) === snap, 'after=' + snapStats(p));
  // Restore the purse: the same offer now resolves normally.
  G.gold = 500;
  const res2 = G.resolveRelicOffer(p, { action: 'replace', replaceId: 'lucky-coin' });
  check('E4 offer resolves normally once the gold is there again',
    res2.ok === true && p.relics.includes(offeredId) && G.gold === 500 - price,
    'gold=' + G.gold + ' price=' + price);
  // Buys are refused while ANY offer is pending (the dispatch gate
  // blocks "buy", but the overlay buttons call buyItem directly).
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const p2 = b2.G.player;
  carryRelics(b2.G, EXACT8);
  b2.G.floorNum = 3;
  b2.G.genFloor();
  b2.G.gold = 500;
  check('E4b setup: hero adjacent to the merchant', standByMerchant(b2));
  b2.G.offerRelic(p2, 'titan-grip', { source: 'field' });
  const gold2 = b2.G.gold;
  const refused = b2.G.buyItem(p2, 0); // potion, while a field offer is pending
  check('E4b potion buy refused while an offer is pending (gold untouched, slot unsold)',
    refused === false && b2.G.gold === gold2 && b2.G.merchant.stock[0].sold !== true,
    'ok=' + refused + ' gold=' + b2.G.gold + '/' + gold2);
  const rerolled = b2.G.rerollMerchantStock();
  check('E4b re-roll refused while an offer is pending (gold untouched)',
    rerolled === false && b2.G.gold === gold2, 'ok=' + rerolled + ' gold=' + b2.G.gold);
})();

// ================= E5: below-cap merchant relic unchanged =================
(function sectionE5() {
  const b = boot({ store: {} });
  startRun(b.G, 'delver', 'knight', 1);
  b.G.floorNum = 3;
  b.G.genFloor();
  b.G.gold = 500;
  const p = b.G.player;
  carryRelics(b.G, ['whetstone', 'heart-vessel']);
  check('E5 setup: hero adjacent to the merchant', standByMerchant(b));
  const gold0 = b.G.gold;
  const price = b.G.merchant.stock[2].price;
  const n0 = p.relics.length;
  b.click('merchantBuy2');
  check('E5 below the cap: relic applies immediately, no offer, no escrow',
    p.pendingRelicOffer === null && p.relics.length === n0 + 1,
    'n=' + p.relics.length + '/' + n0);
  check('E5 below the cap: gold deducted at once, as before',
    b.G.gold === gold0 - price, 'gold=' + b.G.gold + '/' + gold0);
  check('E5 below the cap: merchantBuys bumped at buy time, as before',
    (b.G.runStats.merchantBuys || 0) === 1, 'buys=' + (b.G.runStats.merchantBuys || 0));
})();

// ================= E6: pre-purchase disclosure =================
(function sectionE6() {
  const { b, adj } = freshMerchantAtCap();
  const G = b.G;
  check('E6 setup: hero adjacent to the merchant', adj);
  G.dispatchAction('merchant');
  const stockText = G.document.getElementById('merchantStock').textContent || '';
  check('E6 merchant stock states the escrow terms while the satchel is full',
    stockText.indexOf('pay its price only if you take it') !== -1
    && stockText.indexOf('declining forfeits this offer, not your gold') !== -1,
    stockText);
  // Below the cap there is nothing to disclose: no escrow line.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'delver', 'knight', 1);
  b2.G.floorNum = 3;
  b2.G.genFloor();
  b2.G.gold = 500;
  carryRelics(b2.G, ['whetstone', 'heart-vessel']);
  check('E6 control setup: hero adjacent to the merchant', standByMerchant(b2));
  b2.G.dispatchAction('merchant');
  const stockText2 = b2.G.document.getElementById('merchantStock').textContent || '';
  check('E6 control: no escrow line below the cap',
    stockText2.indexOf('pay its price only if you take it') === -1, stockText2);
})();

// ================= E7: escrow offer save round-trip =================
(function sectionE7() {
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'delver', 'knight', 1);
  b1.G.floorNum = 3;
  b1.G.genFloor();
  b1.G.gold = 500;
  carryRelics(b1.G, EXACT8);
  check('E7 setup: hero adjacent to the merchant', standByMerchant(b1));
  const price = b1.G.merchant.stock[2].price;
  b1.click('merchantBuy2');
  const offeredId = b1.G.player.pendingRelicOffer.id;
  const sus = b1.G.suspendRun();
  check('E7 suspend with a pending escrow offer succeeds', !!(sus && sus.ok), sus && sus.reason);
  const b2 = boot({ store });
  const res = b2.G.resumeRun();
  check('E7 resume after suspend with a pending escrow offer succeeds', !!(res && res.ok), res && res.reason);
  const p2 = b2.G.player;
  check('E7 escrow offer survives suspend/resume (id + source + price + escrow flag)',
    p2.pendingRelicOffer && p2.pendingRelicOffer.id === offeredId
    && p2.pendingRelicOffer.source === 'merchant'
    && p2.pendingRelicOffer.price === price
    && p2.pendingRelicOffer.escrow === true,
    JSON.stringify(p2.pendingRelicOffer));
  const gold2 = b2.G.gold;
  const ok = b2.G.dispatchAction('relicOffer', { action: 'replace', replaceId: 'lucky-coin' });
  check('E7 the resumed escrow offer settles on accept (gold deducted exactly the price)',
    ok === true && p2.relics.includes(offeredId) && b2.G.gold === gold2 - price,
    'gold=' + b2.G.gold + '/' + gold2 + ' price=' + price);
  // Validator: a valid escrow offer validates; a non-boolean escrow
  // flag is rejected.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'wanderer', 'knight', 4242);
  carryRelics(b3.G, EXACT8);
  b3.G.offerRelic(b3.G.player, 'titan-grip', { source: 'merchant', price: 90, escrow: true });
  const save = JSON.parse(b3.G.serializeRun());
  check('E7 valid save with a pending escrow offer validates',
    b3.G._validateSave(save) === null, String(b3.G._validateSave(save)));
  const badEscrow = JSON.parse(JSON.stringify(save));
  badEscrow.player.pendingRelicOffer.escrow = 'yes';
  check('E7 validator rejects a non-boolean escrow flag',
    b3.G._validateSave(badEscrow) !== null, String(b3.G._validateSave(badEscrow)));
  const noEscrow = JSON.parse(JSON.stringify(save));
  delete noEscrow.player.pendingRelicOffer.escrow;
  check('E7 a save with no escrow flag (pre-escrow offer) still validates',
    b3.G._validateSave(noEscrow) === null, String(b3.G._validateSave(noEscrow)));
})();

// ================= D1-D5: unidentified relic disclosure =================
(function sectionD() {
  // One carried relic is unidentified (whetstone, hidden at grant).
  function bootWithHiddenCarried() {
    const b = boot({ store: {} });
    startRun(b.G, 'wanderer', 'knight', 4242);
    const p = b.G.player;
    b.G.applyRelic(p, 'whetstone', { hideIdentity: true });
    carryRelics(b.G, ['heart-vessel', 'moonwater', 'vampiric-fang',
      'lucky-coin', 'swift-boots', 'thornmail', 'golden-chalice']);
    return { b, p };
  }
  function offerListTexts(b) {
    return b.elements.relicOfferList.children.map((c) => c.textContent || '');
  }
  const { b, p } = bootWithHiddenCarried();
  check('D setup: whetstone carried but unidentified',
    p.relics.includes('whetstone') && p.unidentifiedRelics.includes('whetstone'));
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const texts = offerListTexts(b);
  check('D1 offer list has one button per carried relic', texts.length === 8,
    'n=' + texts.length);
  const hiddenLine = texts[0]; // whetstone is carried first
  check('D1 unidentified carried relic renders as "Strange Relic (unidentified)"',
    hiddenLine.indexOf('Strange Relic (unidentified)') !== -1,
    'line=' + hiddenLine);
  check('D1 unidentified carried relic leaks NO name, desc or numeric value',
    hiddenLine.indexOf('Whetstone') === -1 && hiddenLine.indexOf('+2 attack') === -1
    && !/\(value [0-9]/.test(hiddenLine) && hiddenLine.indexOf('value unknown') !== -1,
    'line=' + hiddenLine);
  check('D1 no other offer line names the hidden relic either',
    texts.slice(1).every((t) => t.indexOf('Whetstone') === -1),
    texts.join(' | '));
  // D2: the incoming unidentified relic stays hidden too.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const p2 = b2.G.player;
  carryRelics(b2.G, EXACT8);
  b2.G.offerRelic(p2, 'titan-grip', { source: 'field', unidentified: true });
  const inc = b2.G.document.getElementById('relicOfferIncoming').textContent || '';
  check('D2 incoming unidentified offer hides its identity and value',
    inc.indexOf('Titan') === -1 && inc.indexOf('+5 attack') === -1
    && inc.indexOf('Value unknown') !== -1, 'inc=' + inc);
  // D3: replacing the HIDDEN carried relic must not name it in the log.
  const res = b.G.dispatchAction('relicOffer', { action: 'replace', replaceId: 'whetstone' });
  check('D3 replace of the hidden relic resolves ok', res === true);
  check('D3 replace log never names the unidentified outgoing relic',
    (b.G.messages[0] || '').indexOf('Whetstone') === -1,
    'msg=' + (b.G.messages[0] || ''));
  check('D3 replace log still describes the exchange honestly',
    (b.G.messages[0] || '').indexOf('strange relic') !== -1
    && (b.G.messages[0] || '').indexOf('Titan') !== -1,
    'msg=' + (b.G.messages[0] || ''));
  // D4: identified carried relics still show name + desc + value.
  const b4 = boot({ store: {} });
  startRun(b4.G, 'wanderer', 'knight', 4242);
  const p4 = b4.G.player;
  carryRelics(b4.G, EXACT8);
  b4.G.offerRelic(p4, 'titan-grip', { source: 'field' });
  const texts4 = offerListTexts(b4);
  const whetLine = texts4[0];
  check('D4 identified carried relic still shows name, desc and value',
    whetLine.indexOf('Whetstone') !== -1 && whetLine.indexOf('+2 attack') !== -1
    && whetLine.indexOf('(value 6.0)') !== -1, 'line=' + whetLine);
  // D5: the inventory still hides unidentified relics (guard).
  const { b: b5, p: p5 } = bootWithHiddenCarried();
  b5.G.showInventory();
  const invTexts = b5.elements.inventoryBody.children.map((c) => c.textContent || '');
  check('D5 inventory hides the unidentified relic (guard)',
    invTexts.some((t) => t.indexOf('Strange Relic (unidentified)') !== -1)
    && invTexts.every((t) => t.indexOf('Whetstone') === -1),
    invTexts.join(' | '));
})();

// ================= A1-A10: relic dialog accessibility =================
(function sectionA() {
  // A1: initial focus lands on Keep Build (the safe, no-change default).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.elements.game.focus(); // in-play focus is the board
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  check('A1 offer opens the overlay', !b.elements.relicOfferOverlay._cls.has('hidden'));
  check('A1 initial focus is the Keep Build button',
    b.activeElement() === b.elements.relicOfferKeepBtn,
    'active=' + (b.activeElement() && b.activeElement().id));
  const trap1 = b.G.getFocusTrapState();
  check('A1 the offer overlay owns the focus trap (9 decision controls)',
    trap1.active === true && trap1.overlayId === 'relicOfferOverlay'
    && trap1.focusableCount === 9, JSON.stringify(trap1));
  // A2: keyboard-only decision via the 1-8 / 0 keydown path.
  b.fireKeydown({ key: '2', repeat: false, preventDefault: () => {} });
  check('A2 key "2" replaces the 2nd carried relic (heart-vessel) by keyboard alone',
    p.pendingRelicOffer === null && p.relics.includes('titan-grip')
    && !p.relics.includes('heart-vessel'), 'relics=' + p.relics.join(','));
  b.G.offerRelic(p, 'giants-belt', { source: 'field' });
  b.fireKeydown({ key: '0', repeat: false, preventDefault: () => {} });
  check('A2 key "0" keeps the build by keyboard alone',
    p.pendingRelicOffer === null && !p.relics.includes('giants-belt'),
    'relics=' + p.relics.join(','));
  // A3: Tab containment — cycle through the decision buttons only.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'wanderer', 'knight', 4242);
  const p3 = b3.G.player;
  carryRelics(b3.G, EXACT8);
  b3.G.offerRelic(p3, 'titan-grip', { source: 'field' });
  const offerBtns = new Set([...b3.elements.relicOfferList.children, b3.elements.relicOfferKeepBtn]);
  const seen = [];
  for (let i = 0; i < 9; i++) {
    b3.fireTab(false);
    seen.push(b3.activeElement());
  }
  check('A3 Tab cycles only within the offer decision buttons (9 stops, back to start)',
    seen.every((el) => offerBtns.has(el)) && seen[8] === b3.elements.relicOfferKeepBtn
    && new Set(seen).size === 9,
    'seen=' + seen.map((el) => (el && el.id) || '?').join(','));
  check('A3 Tab never lands on the merchant buttons or the canvas',
    seen.every((el) => el !== b3.elements.merchantBuy0 && el !== b3.elements.game),
    'seen=' + seen.map((el) => (el && el.id) || '?').join(','));
  b3.fireTab(true); // Shift+Tab from Keep wraps to the last replace button
  check('A3 Shift+Tab from Keep wraps to the last replace button',
    b3.activeElement() === b3.elements.relicOfferList.children[7],
    'active=' + (b3.activeElement() && b3.activeElement().id));
  // A4: focus restoration — field offer returns focus to the board.
  const res4 = b3.G.dispatchAction('relicOffer', { action: 'reject' });
  check('A4 field-offer reject resolves', res4 === true);
  check('A4 focus returns to the invoking element (the game board)',
    b3.activeElement() === b3.elements.game,
    'active=' + (b3.activeElement() && b3.activeElement().id));
  check('A4 no trap remains active after the offer closes',
    b3.G.getFocusTrapState().active === false,
    JSON.stringify(b3.G.getFocusTrapState()));
  // A5: nested merchant + relic dialogs.
  const { b: b5 } = freshMerchantAtCap();
  const G5 = b5.G, p5 = G5.player;
  G5.dispatchAction('merchant');
  const trapM = G5.getFocusTrapState();
  check('A5 merchant overlay owns the trap while open (5 controls)',
    trapM.active === true && trapM.overlayId === 'merchantOverlay'
    && trapM.focusableCount === 5, JSON.stringify(trapM));
  b5.click('merchantBuy2'); // buys the escrow relic; the offer opens over the merchant
  check('A5 setup: escrow offer pending over the merchant',
    p5.pendingRelicOffer !== null && p5.pendingRelicOffer.escrow === true);
  const trapO = G5.getFocusTrapState();
  check('A5 the offer trap REPLACES the merchant trap (topmost overlay traps)',
    trapO.active === true && trapO.overlayId === 'relicOfferOverlay'
    && trapO.focusableCount === 9, JSON.stringify(trapO));
  check('A5 initial focus in the nested offer is still Keep Build',
    b5.activeElement() === b5.elements.relicOfferKeepBtn,
    'active=' + (b5.activeElement() && b5.activeElement().id));
  // Closing the merchant UNDER the offer must not drop the offer trap.
  b5.click('merchantCloseBtn');
  check('A5 closing the merchant under a pending offer keeps the offer trap',
    G5.getFocusTrapState().active === true
    && G5.getFocusTrapState().overlayId === 'relicOfferOverlay',
    JSON.stringify(G5.getFocusTrapState()));
  check('A5 focus stays inside the offer after the merchant closes',
    b5.activeElement() === b5.elements.relicOfferKeepBtn,
    'active=' + (b5.activeElement() && b5.activeElement().id));
  const res5 = G5.dispatchAction('relicOffer', { action: 'reject' });
  check('A5 nested offer still resolves after the merchant closed', res5 === true);
  check('A5 after resolve with the merchant closed, focus is back on the board',
    b5.activeElement() === b5.elements.game,
    'active=' + (b5.activeElement() && b5.activeElement().id));
  check('A5 no trap remains active after the nested offer closes',
    G5.getFocusTrapState().active === false,
    JSON.stringify(G5.getFocusTrapState()));
  // Nested, merchant left open: resolve returns the trap to the merchant.
  const { b: b5b } = freshMerchantAtCap();
  const G5b = b5b.G;
  G5b.dispatchAction('merchant');
  b5b.click('merchantBuy2');
  check('A5b setup: escrow offer pending over the open merchant',
    G5b.player.pendingRelicOffer !== null);
  const res5b = G5b.dispatchAction('relicOffer', { action: 'reject' });
  check('A5b offer resolves with the merchant still open', res5b === true);
  const trapM2 = G5b.getFocusTrapState();
  check('A5b the merchant trap is re-established after the offer resolves',
    trapM2.active === true && trapM2.overlayId === 'merchantOverlay',
    JSON.stringify(trapM2));
  check('A5b focus returns to the invoking merchant button (Buy 3)',
    b5b.activeElement() === b5b.elements.merchantBuy2,
    'active=' + (b5b.activeElement() && b5b.activeElement().id));
  const closed = G5b.closeMerchant();
  check('A5b closing the merchant releases the trap and focuses the board',
    closed === true && G5b.getFocusTrapState().active === false
    && b5b.activeElement() === b5b.elements.game,
    'active=' + (b5b.activeElement() && b5b.activeElement().id));
  // A6: pause and inventory refuse while an offer is pending.
  const b6 = boot({ store: {} });
  startRun(b6.G, 'wanderer', 'knight', 4242);
  const p6 = b6.G.player;
  carryRelics(b6.G, EXACT8);
  b6.G.offerRelic(p6, 'titan-grip', { source: 'field' });
  check('A6 showPause refuses while an offer is pending',
    b6.G.showPause() === false && b6.G.isPaused() === false);
  check('A6 showInventory refuses while an offer is pending',
    b6.G.showInventory() === false && b6.G.isAnyScreenOpen() === false);
  const res6 = b6.G.dispatchAction('relicOffer', { action: 'reject' });
  check('A6 setup: offer resolved', res6 === true);
  check('A6 pause works again once the offer is resolved',
    b6.G.showPause() === true && b6.G.isPaused() === true);
  // A7: screen-reader semantics (markup + live announcement).
  const html = gameHtml();
  const offerDiv = html.match(/<div[^>]*id="relicOfferOverlay"[^>]*>/);
  check('A7 relic offer overlay declares role=dialog, aria-modal, aria-labelledby + aria-describedby',
    !!offerDiv && /role="dialog"/.test(offerDiv[0]) && /aria-modal="true"/.test(offerDiv[0])
    && /aria-labelledby="relicOfferTitle"/.test(offerDiv[0])
    && /aria-describedby="relicOfferIncoming"/.test(offerDiv[0]),
    offerDiv ? offerDiv[0] : 'overlay div not found');
  const b7 = boot({ store: {} });
  startRun(b7.G, 'wanderer', 'knight', 4242);
  const p7 = b7.G.player;
  carryRelics(b7.G, EXACT8);
  b7.G.offerRelic(p7, 'titan-grip', { source: 'field' });
  const sr = (b7.elements.srAnnouncerAssertive.textContent || '');
  check('A7 opening the offer announces it assertively for screen readers',
    /relic/i.test(sr) && /choose|keep your build/i.test(sr), 'sr=' + sr);
  // A8: gamepad A keeps the build (no soft-lock for pad-only players).
  const b8 = boot({ store: {} });
  startRun(b8.G, 'wanderer', 'knight', 4242);
  const p8 = b8.G.player;
  carryRelics(b8.G, EXACT8);
  b8.G.offerRelic(p8, 'titan-grip', { source: 'field' });
  const snap8 = snapStats(p8);
  b8.G.navigator.getGamepads = () => [{
    connected: true,
    buttons: [{ pressed: true }, { pressed: false }, { pressed: false }, { pressed: false }],
    axes: [0, 0],
  }];
  b8.G.pollGamepad(1000);
  check('A8 gamepad A rejects the offer (keeps the build)',
    p8.pendingRelicOffer === null && !p8.relics.includes('titan-grip'),
    'relics=' + p8.relics.join(','));
  check('A8 gamepad reject leaves the build untouched',
    snapStats(p8) === snap8, 'after=' + snapStats(p8));
  // A9: re-rendering the overlay after a resume re-traps + refocuses.
  const store9 = {};
  const b9 = boot({ store: store9 });
  startRun(b9.G, 'delver', 'knight', 4242);
  const p9 = b9.G.player;
  carryRelics(b9.G, EXACT8);
  b9.G.offerRelic(p9, 'titan-grip', { source: 'field' });
  const sus9 = b9.G.suspendRun();
  check('A9 setup: suspend with a pending offer succeeds', !!(sus9 && sus9.ok));
  const b9b = boot({ store: store9 });
  const res9 = b9b.G.resumeRun();
  check('A9 setup: resume succeeds', !!(res9 && res9.ok));
  check('A9 setup: offer still pending after resume',
    b9b.G.player.pendingRelicOffer !== null);
  b9b.G.renderRelicOfferOverlay(); // what the resume path must call
  check('A9 re-render after resume shows the overlay',
    !b9b.elements.relicOfferOverlay._cls.has('hidden'));
  check('A9 re-render after resume traps focus in the offer',
    b9b.G.getFocusTrapState().active === true
    && b9b.G.getFocusTrapState().overlayId === 'relicOfferOverlay',
    JSON.stringify(b9b.G.getFocusTrapState()));
  check('A9 re-render after resume focuses Keep Build',
    b9b.activeElement() === b9b.elements.relicOfferKeepBtn,
    'active=' + (b9b.activeElement() && b9b.activeElement().id));
  // A10: the merchant cannot open over a pending offer.
  const b10 = boot({ store: {} });
  startRun(b10.G, 'delver', 'knight', 1);
  b10.G.floorNum = 3;
  b10.G.genFloor();
  b10.G.gold = 500;
  const p10 = b10.G.player;
  carryRelics(b10.G, EXACT8);
  check('A10 setup: hero adjacent to the merchant', standByMerchant(b10));
  b10.G.offerRelic(p10, 'titan-grip', { source: 'field' });
  check('A10 openMerchant refuses while an offer is pending',
    b10.G.openMerchant() === false && b10.G.merchantOpen !== true);
  const res10 = b10.G.dispatchAction('relicOffer', { action: 'reject' });
  check('A10 setup: offer resolved', res10 === true);
  check('A10 merchant opens normally once the offer is resolved',
    b10.G.openMerchant() === true && b10.G.merchantOpen === true);
  // A11 (MC-125 live finding §6): the offer card opens scrolled to the
  // top, not to the bottom. In a real browser, focusing Keep Build
  // scrolls the capped card (content ~925px, cap ~560px) to its
  // maximum scroll, hiding the title, the offered-relic line and
  // replace buttons 1-2 from mouse users. The stub has no layout, so
  // the test pre-sets the card's scrollTop to 365 (the live-measured
  // maximum) to simulate the browser's focus-scroll, then asserts the
  // open resets it to 0 — while focus stays on Keep Build.
  const b11 = boot({ store: {} });
  startRun(b11.G, 'delver', 'knight', 4242);
  const p11 = b11.G.player;
  carryRelics(b11.G, EXACT8);
  const card11 = { scrollTop: 365, scrollHeight: 925, clientHeight: 560 };
  b11.elements.relicOfferOverlay.querySelector = (sel) =>
    (sel === '.card' ? card11 : null);
  b11.G.offerRelic(p11, 'titan-grip', { source: 'field' });
  check('A11 offer opens with the card scrolled to the top (scrollTop 0)',
    card11.scrollTop === 0, 'scrollTop=' + card11.scrollTop);
  check('A11 the scroll reset does not move focus off Keep Build',
    b11.activeElement() === b11.elements.relicOfferKeepBtn,
    'active=' + (b11.activeElement() && b11.activeElement().id));
})();

// ================= summary =================
console.log('\nmc9-mc122-125: ' + passes + ' passed, ' + failures.length + ' failed');
if (failures.length) {
  console.log('FAILURES:\n' + failures.map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
console.log('mc9-mc122-125: ALL PASS');
