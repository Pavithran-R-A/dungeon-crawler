'use strict';
// THE MOSSY CRYPT — MC9 §4.4 deliberate relic replacement regression
// harness (W-RELIC-CHOICE, Wave B).
//
// Every section is written to FAIL on the frozen baseline (94e394c,
// which has no offer seam): relicValue / offerRelic / resolveRelicOffer
// do not exist there, the 9th grant FIFO-retires the oldest relic, and
// the bot buys no merchant relic at the cap. Nothing here weakens an
// existing expectation: applyRelic keeps its FIFO primitive behavior
// (mc-phase3-ws4 R3a pins it and still passes — the choice lives in
// the new offerRelic grant seam, not in the primitive).
//
//   R1  relicValue ranking (shared bot + UI compare)
//   R2  offer creation (below cap / at cap / duplicate / second offer)
//   R3  resolve replace (exactness, MC-113 hurt case, cursed, unidentified)
//   R4  resolve reject (build untouched, merchant escrow — MC-123:
//       a rejected merchant offer costs nothing; the price settles
//       only on accept)
//   R5  exactly-once resolution (double dispatch, invalid replaceId)
//   R6  dispatch modal gate + keyboard 1-8/0 + overlay buttons
//   R7  save round-trip: pending offer survives suspend/resume;
//       validator rejects corrupt offers
//   R8  merchant interplay (buy at cap, pending blocks a second buy)
//   R9  bot policy relicChoiceForOffer + stepSkilledV12 resolves first
//   R10 live floor-pickup integration (tryMove -> offer -> resolve)
//
// Usage: node tests/harness/mc9-relic-choice.cjs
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
const script = gameScript();

// ---------- boot (adapted from mc9-mc102.cjs: localStorage stub,
// captured keydown handlers, all overlay ids + the relic-offer ids) ----------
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
  vm.runInContext(script, sandbox, { filename: 'mc9-relic-choice-boot' });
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

function startRun(G, diff, cls, seed) {
  G.setDifficulty(diff || 'wanderer');
  G.resetRun(cls || 'knight', seed === undefined ? 4242 : seed);
}
// Player carrying exactly the given relic ids (applied in order).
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
// Eight-relic build with exactly known deltas (see §1.6 of the evidence):
// bonusAtk 2, bonusMaxHp 8, potionBonus 10, lifesteal 0.10, crit 0.05,
// dodge 0.10, thorns 2, goldMult 1.25. Weakest by value: lucky-coin 0.6.
const EXACT8 = ['whetstone', 'heart-vessel', 'moonwater', 'vampiric-fang',
  'lucky-coin', 'swift-boots', 'thornmail', 'golden-chalice'];
// Weakest-first build for the bot tests: golden-chalice (0.75) is the
// weakest; lucky-coin (0.6) is the incoming relic to reject.
const BOT8 = ['golden-chalice', 'swift-boots', 'thornmail', 'keen-eye',
  'windstep', 'dragons-hoard', 'misers-purse', 'fortunes-favor'];

// ================= R1: relicValue ranking =================
(function sectionR1() {
  const b = boot({ store: {} });
  const v = b.G.relicValue;
  check('R1 relicValue exists and is a function', typeof v === 'function');
  if (typeof v !== 'function') return;
  const eq = (a, b2) => Math.abs(a - b2) < 1e-9;
  check('R1 titan-grip 15.0 > giants-belt 12.0 > whetstone 6.0',
    eq(v('titan-grip'), 15) && eq(v('giants-belt'), 12) && eq(v('whetstone'), 6),
    'titan=' + v('titan-grip') + ' giants=' + v('giants-belt') + ' whet=' + v('whetstone'));
  check('R1 heart-vessel 4.0, moonwater 4.0, ember-heart 7.0',
    eq(v('heart-vessel'), 4) && eq(v('moonwater'), 4) && eq(v('ember-heart'), 7),
    'heart=' + v('heart-vessel') + ' moon=' + v('moonwater') + ' ember=' + v('ember-heart'));
  check('R1 golden-chalice 0.75 < thornmail 2.0 < fortunes-favor 2.85',
    eq(v('golden-chalice'), 0.75) && eq(v('thornmail'), 2) && eq(v('fortunes-favor'), 2.85),
    'chalice=' + v('golden-chalice') + ' thorn=' + v('thornmail') + ' fortune=' + v('fortunes-favor'));
  check('R1 brittle-charm is net-negative (only negative relic)',
    v('brittle-charm') < 0, 'brittle=' + v('brittle-charm'));
  check('R1 blood-pact is net-positive (+4 atk outweighs -10 HP)',
    v('blood-pact') > 0, 'blood=' + v('blood-pact'));
  check('R1 crimson-thirst 5.0, vampiric-fang 2.5 (lifesteal priced)',
    eq(v('crimson-thirst'), 5) && eq(v('vampiric-fang'), 2.5),
    'crimson=' + v('crimson-thirst') + ' fang=' + v('vampiric-fang'));
  check('R1 unknown id values 0, does not throw',
    v('no-such-relic') === 0);
})();

// ================= R2: offer creation =================
(function sectionR2() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  check('R2 fresh run has no pending offer', p.pendingRelicOffer === null);
  const r1 = b.G.offerRelic(p, 'whetstone', { source: 'field' });
  check('R2 below-cap offer applies immediately, no offer created',
    r1.ok === true && r1.applied === true && p.pendingRelicOffer === null && p.relics.length === 1,
    JSON.stringify(r1));
  const rDup = b.G.offerRelic(p, 'whetstone', { source: 'field' });
  check('R2 duplicate id at any cap is refused, no offer',
    rDup.ok === false && p.pendingRelicOffer === null && p.relics.length === 1,
    JSON.stringify(rDup));
  const rUnknown = b.G.offerRelic(p, 'no-such-relic', { source: 'field' });
  check('R2 unknown id is refused, no offer',
    rUnknown.ok === false && p.pendingRelicOffer === null,
    JSON.stringify(rUnknown));
  carryRelics(b.G, ['heart-vessel', 'moonwater', 'vampiric-fang', 'lucky-coin',
    'swift-boots', 'thornmail', 'golden-chalice']);
  check('R2 setup reaches the 8-cap', p.relics.length === 8, 'n=' + p.relics.length);
  const atkBefore = p.bonusAtk, hpBefore = p.maxhp, potBefore = p.potionBonus;
  const r2 = b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  check('R2 at-cap offer is pending, relics + stats unchanged',
    r2.ok === false && r2.pending === true && p.relics.length === 8
    && !p.relics.includes('titan-grip') && p.bonusAtk === atkBefore
    && p.maxhp === hpBefore && p.potionBonus === potBefore,
    JSON.stringify(r2) + ' atk=' + p.bonusAtk + '/' + atkBefore);
  check('R2 pending offer records id + source + price 0',
    p.pendingRelicOffer && p.pendingRelicOffer.id === 'titan-grip'
    && p.pendingRelicOffer.source === 'field' && p.pendingRelicOffer.price === 0,
    JSON.stringify(p.pendingRelicOffer));
  const r3 = b.G.offerRelic(p, 'giants-belt', { source: 'elite' });
  check('R2 second offer while one is pending is refused, first offer kept',
    r3.ok === false && !r3.pending && p.pendingRelicOffer && p.pendingRelicOffer.id === 'titan-grip',
    JSON.stringify(r3));
  const g1 = b.G.grantRelic('elite');
  check('R2 grantRelic while an offer is pending returns null, offer kept',
    g1 === null && p.pendingRelicOffer && p.pendingRelicOffer.id === 'titan-grip',
    'grant=' + JSON.stringify(g1));
})();

// ================= R3: resolve replace =================
(function sectionR3() {
  // Exactness on the known EXACT8 build.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  const maxBefore = p.maxhp, hpBefore = p.hp, foundBefore = b.G.runStats.relicsFound;
  const r = b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  check('R3 setup: offer pending for titan-grip', r.pending === true);
  const res = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  check('R3 replace resolves ok, replaced whetstone',
    res.ok === true && res.action === 'replace' && res.replaced === 'whetstone',
    JSON.stringify(res));
  check('R3 replace: bonusAtk 2 - 2 + 5 = 5, max HP untouched',
    p.bonusAtk === 5 && p.maxhp === maxBefore && p.hp === hpBefore,
    'atk=' + p.bonusAtk + ' maxhp=' + p.maxhp + '/' + maxBefore + ' hp=' + p.hp);
  check('R3 replace: 8 carried, titan-grip in, whetstone out',
    p.relics.length === 8 && p.relics.includes('titan-grip') && !p.relics.includes('whetstone'),
    p.relics.join(','));
  check('R3 replace: outgoing receipt deleted, incoming receipt recorded (+5 atk)',
    p.relicDeltas['whetstone'] === undefined
    && p.relicDeltas['titan-grip'] && p.relicDeltas['titan-grip'].bonusAtk === 5,
    JSON.stringify(p.relicDeltas['titan-grip']));
  check('R3 replace: relicsFound bumped exactly once, at acceptance',
    b.G.runStats.relicsFound === foundBefore + 1,
    'found=' + b.G.runStats.relicsFound + '/' + foundBefore);
  check('R3 replace: offer cleared', p.pendingRelicOffer === null);
  check('R3 replace: other bonuses untouched (potionBonus 10, lifesteal 0.10)',
    p.potionBonus === 10 && Math.abs(p.lifesteal - 0.10) < 1e-9,
    'pot=' + p.potionBonus + ' ls=' + p.lifesteal);

  // MC-113: replace a max-HP relic while hurt — bonus HP removed, never life.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const p2 = b2.G.player;
  carryRelics(b2.G, EXACT8);
  p2.hp = 5; // hurt: heart-vessel's +8 max HP is partly life support
  const max2Before = p2.maxhp;
  b2.G.offerRelic(p2, 'titan-grip', { source: 'field' });
  const res2 = b2.G.resolveRelicOffer(p2, { action: 'replace', replaceId: 'heart-vessel' });
  check('R3 MC-113: replacing heart-vessel while hurt resolves ok',
    res2.ok === true && res2.replaced === 'heart-vessel', JSON.stringify(res2));
  check('R3 MC-113: max HP falls by exactly 8, current HP clamped to 1 (never killed)',
    p2.maxhp === max2Before - 8 && p2.hp === 1 && p2.hp >= 1,
    'maxhp=' + p2.maxhp + '/' + max2Before + ' hp=' + p2.hp);
  check('R3 MC-113: bonusMaxHp falls by exactly 8',
    p2.bonusMaxHp === 0, 'bonusMaxHp=' + p2.bonusMaxHp);

  // Cursed incoming: blood-pact accepted — +4 atk, -10 max HP, both applied.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'wanderer', 'knight', 4242);
  const p3 = b3.G.player;
  carryRelics(b3.G, EXACT8);
  const atk3 = p3.bonusAtk, max3 = p3.maxhp;
  b3.G.offerRelic(p3, 'blood-pact', { source: 'field' });
  const res3 = b3.G.resolveRelicOffer(p3, { action: 'replace', replaceId: 'lucky-coin' });
  check('R3 cursed incoming replaces ok',
    res3.ok === true && p3.relics.includes('blood-pact'), JSON.stringify(res3));
  check('R3 cursed incoming: bonusAtk +4, max HP -10 (net of the swap)',
    p3.bonusAtk === atk3 + 4 && p3.maxhp === max3 - 10,
    'atk=' + p3.bonusAtk + '/' + atk3 + ' maxhp=' + p3.maxhp + '/' + max3);
  check('R3 cursed incoming: cursedRelicsFound bumped',
    b3.G.runStats.cursedRelicsFound === 1, 'cursed=' + b3.G.runStats.cursedRelicsFound);

  // Unidentified (shrine) offer: identity hidden until accepted.
  const b4 = boot({ store: {} });
  startRun(b4.G, 'wanderer', 'knight', 4242);
  const p4 = b4.G.player;
  carryRelics(b4.G, EXACT8);
  b4.G.offerRelic(p4, 'giants-belt', { source: 'shrine', unidentified: true });
  check('R3 unidentified offer records the flag',
    p4.pendingRelicOffer && p4.pendingRelicOffer.unidentified === true,
    JSON.stringify(p4.pendingRelicOffer));
  const res4 = b4.G.resolveRelicOffer(p4, { action: 'replace', replaceId: 'lucky-coin' });
  check('R3 unidentified accept: relic carried + tracked unidentified',
    res4.ok === true && p4.relics.includes('giants-belt')
    && p4.unidentifiedRelics.includes('giants-belt'),
    'unidentified=' + JSON.stringify(p4.unidentifiedRelics));
})();

// ================= R4: resolve reject =================
(function sectionR4() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  const snap = snapStats(p);
  const foundBefore = b.G.runStats.relicsFound;
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const res = b.G.resolveRelicOffer(p, { action: 'reject' });
  check('R4 reject resolves ok', res.ok === true && res.action === 'reject', JSON.stringify(res));
  check('R4 reject: build byte-identical (stats + relics + receipts)',
    snapStats(p) === snap, 'after=' + snapStats(p));
  check('R4 reject: relicsFound NOT bumped', b.G.runStats.relicsFound === foundBefore);
  check('R4 reject: offer cleared', p.pendingRelicOffer === null);
  // Unknown action: refused, offer still pending (validation precedes the clear).
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const bad = b.G.resolveRelicOffer(p, { action: 'explode' });
  check('R4 unknown action refused, offer still pending',
    bad.ok === false && p.pendingRelicOffer && p.pendingRelicOffer.id === 'titan-grip',
    JSON.stringify(bad));
  // Merchant reject: MC-123 escrow — a merchant offer bought at the
  // cap is held, not paid for, until accept; a reject costs nothing
  // (the offer is simply gone). A direct (non-escrow) merchant offer
  // keeps the old shape: gold is untouched because nothing was
  // charged through this seam.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const p2 = b2.G.player;
  carryRelics(b2.G, EXACT8);
  b2.G.gold = 500;
  b2.G.offerRelic(p2, 'titan-grip', { source: 'merchant', price: 90, escrow: true });
  const goldBefore = b2.G.gold;
  const res2 = b2.G.resolveRelicOffer(p2, { action: 'reject' });
  check('R4 merchant escrow reject: gold unchanged (never charged; the offer is gone)',
    res2.ok === true && b2.G.gold === goldBefore,
    'gold=' + b2.G.gold + '/' + goldBefore);
  // And an escrow accept charges exactly the price, once.
  b2.G.offerRelic(p2, 'titan-grip', { source: 'merchant', price: 90, escrow: true });
  const goldBefore2 = b2.G.gold;
  const res2b = b2.G.resolveRelicOffer(p2, { action: 'replace', replaceId: 'lucky-coin' });
  check('R4 merchant escrow accept: gold charged exactly the price, once',
    res2b.ok === true && b2.G.gold === goldBefore2 - 90 && p2.relics.includes('titan-grip'),
    'gold=' + b2.G.gold + '/' + goldBefore2);
})();

// ================= R5: exactly-once =================
(function sectionR5() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const first = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  const snap = snapStats(p);
  const second = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'lucky-coin' });
  check('R5 second resolve after a replace fails, state unchanged',
    first.ok === true && second.ok === false && snapStats(p) === snap,
    JSON.stringify(second));
  const third = b.G.resolveRelicOffer(p, { action: 'reject' });
  check('R5 third resolve (reject after replace) also fails, no double-remove',
    third.ok === false && snapStats(p) === snap, JSON.stringify(third));
  // Invalid replaceId: refused AND the offer survives for a valid decision.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const p2 = b2.G.player;
  carryRelics(b2.G, EXACT8);
  b2.G.offerRelic(p2, 'titan-grip', { source: 'field' });
  const bad = b2.G.resolveRelicOffer(p2, { action: 'replace', replaceId: 'not-carried' });
  check('R5 replace of a non-carried relic refused, offer still pending',
    bad.ok === false && p2.pendingRelicOffer && p2.pendingRelicOffer.id === 'titan-grip',
    JSON.stringify(bad));
  const good = b2.G.resolveRelicOffer(p2, { action: 'replace', replaceId: 'lucky-coin' });
  check('R5 the same offer then resolves normally',
    good.ok === true && p2.relics.includes('titan-grip') && !p2.relics.includes('lucky-coin'),
    JSON.stringify(good));
  // applyRelic primitive UNCHANGED: 9th direct apply still FIFO-retires (R3a pin).
  const b3 = boot({ store: {} });
  startRun(b3.G, 'wanderer', 'knight', 4242);
  const p3 = b3.G.player;
  const ids = b3.G.RELICS.slice(0, 9).map((r) => r.id);
  let last = null;
  for (const id of ids) last = b3.G.applyRelic(p3, id);
  check('R5 applyRelic primitive unchanged: 9th apply FIFO-retires the oldest',
    p3.relics.length === 8 && !p3.relics.includes(ids[0]) && p3.relics.includes(ids[8])
    && p3.relics[0] === ids[1] && last.removed === ids[0],
    'removed=' + (last && last.removed));
})();

// ================= R6: dispatch gate + keyboard + overlay buttons =================
(function sectionR6() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  // Find a free adjacent step (floor tile, no enemy/item/stairs/merchant).
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let step = null;
  for (const [dx, dy] of dirs) {
    const nx = p.x + dx, ny = p.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !G.itemAt(nx, ny)
        && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)
        && !(typeof G.merchantAt === 'function' && G.merchantAt(nx, ny))) { step = { dx, dy }; break; }
  }
  check('R6 setup: a free adjacent step exists', !!step);
  G.offerRelic(p, 'titan-grip', { source: 'field' });
  const x0 = p.x, y0 = p.y, t0 = G.turnCount;
  const mv = G.dispatchAction('move', { dx: step.dx, dy: step.dy });
  check('R6 move refused while an offer is pending (no step, no turn)',
    mv === false && p.x === x0 && p.y === y0 && G.turnCount === t0,
    'mv=' + mv + ' pos=' + p.x + ',' + p.y + ' turns=' + G.turnCount);
  const dr = G.dispatchAction('drink', {});
  check('R6 drink refused while an offer is pending', dr === false);
  const ok = G.dispatchAction('relicOffer', { action: 'reject' });
  check('R6 relicOffer dispatch resolves (reject)', ok === true && p.pendingRelicOffer === null);
  const mv2 = G.dispatchAction('move', { dx: step.dx, dy: step.dy });
  check('R6 move works again after the offer resolves',
    mv2 === true && (p.x !== x0 || p.y !== y0), 'pos=' + p.x + ',' + p.y);

  // Keyboard 1 replaces relics[0]; keyboard 0 rejects.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const p2 = b2.G.player;
  carryRelics(b2.G, EXACT8);
  const firstId = p2.relics[0];
  b2.G.offerRelic(p2, 'titan-grip', { source: 'field' });
  b2.fireKeydown({ key: '1', repeat: false });
  check('R6 key 1 replaces the first carried relic',
    p2.pendingRelicOffer === null && p2.relics.includes('titan-grip') && !p2.relics.includes(firstId),
    'first=' + firstId + ' relics=' + p2.relics.join(','));
  b2.G.offerRelic(p2, 'giants-belt', { source: 'field' });
  b2.fireKeydown({ key: '0', repeat: false });
  check('R6 key 0 keeps the build (reject)',
    p2.pendingRelicOffer === null && !p2.relics.includes('giants-belt') && p2.relics.length === 8);

  // Overlay buttons: one per carried relic + Keep Build; overlay shows/hides.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'wanderer', 'knight', 4242);
  const p3 = b3.G.player;
  carryRelics(b3.G, EXACT8);
  check('R6 overlay hidden with no offer',
    b3.elements.relicOfferOverlay._cls.has('hidden'));
  b3.G.offerRelic(p3, 'titan-grip', { source: 'field' });
  check('R6 overlay shown when an offer is pending',
    !b3.elements.relicOfferOverlay._cls.has('hidden'));
  check('R6 overlay builds one button per carried relic (8)',
    b3.elements.relicOfferList.children.length === 8,
    'buttons=' + b3.elements.relicOfferList.children.length);
  const btn0 = b3.elements.relicOfferList.children[0];
  (btn0._handlers.click || []).forEach((fn) => fn({}));
  check('R6 overlay replace button resolves the offer (first relic out)',
    p3.pendingRelicOffer === null && p3.relics.includes('titan-grip'),
    'relics=' + p3.relics.join(','));
  check('R6 overlay hides again after resolution',
    b3.elements.relicOfferOverlay._cls.has('hidden'));
  b3.G.offerRelic(p3, 'giants-belt', { source: 'field' });
  const kept = b3.click('relicOfferKeepBtn');
  check('R6 Keep Build button rejects the offer',
    kept === true && p3.pendingRelicOffer === null && !p3.relics.includes('giants-belt'));
})();

// ================= R7: save round-trip =================
(function sectionR7() {
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'delver', 'knight', 4242);
  const p1 = b1.G.player;
  carryRelics(b1.G, EXACT8);
  b1.G.offerRelic(p1, 'titan-grip', { source: 'field' });
  const sus = b1.G.suspendRun();
  check('R7 suspend with a pending offer succeeds', !!(sus && sus.ok), sus && sus.reason);
  const b2 = boot({ store });
  const res = b2.G.resumeRun();
  check('R7 resume after suspend with a pending offer succeeds', !!(res && res.ok), res && res.reason);
  const p2 = b2.G.player;
  check('R7 pending offer survives suspend/resume (same id + source + price)',
    p2.pendingRelicOffer && p2.pendingRelicOffer.id === 'titan-grip'
    && p2.pendingRelicOffer.source === 'field' && p2.pendingRelicOffer.price === 0,
    JSON.stringify(p2.pendingRelicOffer));
  check('R7 carried relics survive suspend/resume (8, unchanged)',
    p2.relics.length === 8 && JSON.stringify(p2.relics) === JSON.stringify(p1.relics),
    p2.relics.join(','));
  const ok = b2.G.dispatchAction('relicOffer', { action: 'replace', replaceId: 'whetstone' });
  check('R7 the resumed offer resolves normally after resume',
    ok === true && p2.relics.includes('titan-grip') && !p2.relics.includes('whetstone'));

  // Validator rejects corrupt offers, accepts a valid one.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'wanderer', 'knight', 4242);
  carryRelics(b3.G, EXACT8);
  b3.G.offerRelic(b3.G.player, 'titan-grip', { source: 'field' });
  const save = JSON.parse(b3.G.serializeRun());
  check('R7 valid save with a pending offer validates',
    b3.G._validateSave(save) === null, String(b3.G._validateSave(save)));
  const badPrice = JSON.parse(JSON.stringify(save));
  badPrice.player.pendingRelicOffer.price = -5;
  check('R7 validator rejects a negative offer price',
    b3.G._validateSave(badPrice) !== null, String(b3.G._validateSave(badPrice)));
  const badId = JSON.parse(JSON.stringify(save));
  badId.player.pendingRelicOffer.id = 'no-such-relic';
  check('R7 validator rejects an unknown offered relic',
    b3.G._validateSave(badId) !== null, String(b3.G._validateSave(badId)));
  const badDup = JSON.parse(JSON.stringify(save));
  badDup.player.pendingRelicOffer.id = 'whetstone'; // already carried
  check('R7 validator rejects an offer duplicating a carried relic',
    b3.G._validateSave(badDup) !== null, String(b3.G._validateSave(badDup)));
  const badSrc = JSON.parse(JSON.stringify(save));
  badSrc.player.pendingRelicOffer.source = 'teleport';
  check('R7 validator rejects an illegal offer source',
    b3.G._validateSave(badSrc) !== null, String(b3.G._validateSave(badSrc)));
  const noOffer = JSON.parse(JSON.stringify(save));
  noOffer.player.pendingRelicOffer = null;
  check('R7 a save with no offer still validates',
    b3.G._validateSave(noOffer) === null, String(b3.G._validateSave(noOffer)));
})();

// ================= R8: merchant interplay =================
(function sectionR8() {
  // Buy the merchant relic at the cap: escrow opens, offer pending,
  // gold untouched until accept (MC-123).
  const b = boot({ store: {} });
  startRun(b.G, 'delver', 'knight', 1);
  b.G.floorNum = 3;
  b.G.genFloor();
  b.G.gold = 500;
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  // Stand adjacent to the merchant.
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let adj = false;
  for (const [dx, dy] of dirs) {
    const x = b.G.merchant.x + dx, y = b.G.merchant.y + dy;
    if (b.G.isFloor(x, y) && !b.G.enemies.some((e) => e.x === x && e.y === y)) {
      p.x = x; p.y = y; adj = true; break;
    }
  }
  check('R8 setup: hero adjacent to the merchant', adj);
  const gold0 = b.G.gold;
  const price = b.G.merchant.stock[2].price;
  b.G.dispatchAction('merchant');
  check('R8 merchant overlay opens', b.G.merchantOpen === true);
  const bought = b.G.dispatchAction('buy', { slot: 2 });
  check('R8 merchant relic buy at the cap opens an escrow offer (MC-123: gold NOT charged yet)',
    bought === true && p.pendingRelicOffer !== null
    && p.pendingRelicOffer.source === 'merchant'
    && p.pendingRelicOffer.price === price
    && p.pendingRelicOffer.escrow === true
    && b.G.gold === gold0,
    'bought=' + bought + ' offer=' + JSON.stringify(p.pendingRelicOffer)
    + ' gold=' + b.G.gold + '/' + gold0 + ' price=' + price);
  check('R8 merchant relic slot is marked sold at buy time',
    b.G.merchant.stock[2].sold === true);
  const goldAfterBuy = b.G.gold;
  const res = b.G.dispatchAction('relicOffer', { action: 'reject' });
  check('R8 merchant escrow offer rejects, gold never left the purse',
    res === true && b.G.gold === goldAfterBuy && b.G.gold === gold0 && p.pendingRelicOffer === null);
  // A fresh escrow buy settles on accept: gold leaves only then.
  const b4 = boot({ store: {} });
  startRun(b4.G, 'delver', 'knight', 1);
  b4.G.floorNum = 3;
  b4.G.genFloor();
  b4.G.gold = 500;
  const p4 = b4.G.player;
  carryRelics(b4.G, EXACT8);
  for (const [dx, dy] of dirs) {
    const x = b4.G.merchant.x + dx, y = b4.G.merchant.y + dy;
    if (b4.G.isFloor(x, y) && !b4.G.enemies.some((e) => e.x === x && e.y === y)) {
      p4.x = x; p4.y = y; break;
    }
  }
  b4.G.dispatchAction('merchant');
  const gold4 = b4.G.gold;
  const price4 = b4.G.merchant.stock[2].price;
  const bought4 = b4.G.dispatchAction('buy', { slot: 2 });
  const offered4 = p4.pendingRelicOffer && p4.pendingRelicOffer.id;
  const res4 = b4.G.dispatchAction('relicOffer', { action: 'replace', replaceId: 'lucky-coin' });
  check('R8 merchant escrow offer settles on accept (gold deducted exactly the price, at resolve)',
    bought4 === true && res4 === true && p4.relics.includes(offered4)
    && b4.G.gold === gold4 - price4,
    'bought=' + bought4 + ' offered=' + offered4 + ' gold=' + b4.G.gold + '/' + gold4 + ' price=' + price4);

  // A pending (field) offer blocks a merchant relic buy before charging.
  const b2 = boot({ store: {} });
  startRun(b2.G, 'delver', 'knight', 1);
  b2.G.floorNum = 3;
  b2.G.genFloor();
  b2.G.gold = 500;
  const p2 = b2.G.player;
  carryRelics(b2.G, EXACT8);
  for (const [dx, dy] of dirs) {
    const x = b2.G.merchant.x + dx, y = b2.G.merchant.y + dy;
    if (b2.G.isFloor(x, y) && !b2.G.enemies.some((e) => e.x === x && e.y === y)) {
      p2.x = x; p2.y = y; break;
    }
  }
  b2.G.offerRelic(p2, 'titan-grip', { source: 'field' });
  b2.G.dispatchAction('merchant');
  const gold2 = b2.G.gold;
  const refused = b2.G.buyItem(p2, 2);
  check('R8 merchant relic buy refused while an offer is pending (gold untouched, slot unsold)',
    refused === false && b2.G.gold === gold2 && b2.G.merchant.stock[2].sold !== true,
    'refused=' + refused + ' gold=' + b2.G.gold + '/' + gold2);

  // Below the cap the merchant relic still applies immediately.
  const b3 = boot({ store: {} });
  startRun(b3.G, 'delver', 'knight', 1);
  b3.G.floorNum = 3;
  b3.G.genFloor();
  b3.G.gold = 500;
  const p3 = b3.G.player;
  carryRelics(b3.G, ['whetstone', 'heart-vessel']);
  for (const [dx, dy] of dirs) {
    const x = b3.G.merchant.x + dx, y = b3.G.merchant.y + dy;
    if (b3.G.isFloor(x, y) && !b3.G.enemies.some((e) => e.x === x && e.y === y)) {
      p3.x = x; p3.y = y; break;
    }
  }
  b3.G.dispatchAction('merchant');
  const n3 = p3.relics.length;
  const bought3 = b3.G.dispatchAction('buy', { slot: 2 });
  check('R8 merchant relic buy below the cap applies immediately, no offer',
    bought3 === true && p3.pendingRelicOffer === null && p3.relics.length === n3 + 1,
    'bought=' + bought3 + ' n=' + p3.relics.length + '/' + n3);
})();

// ================= R9: bot policy =================
(function sectionR9() {
  const gv = boot({ store: {} });
  const rv = gv.G.relicValue;
  check('R9 setup: real relicValue available to the bot tests', typeof rv === 'function');
  const fakeG = (offer, relics) => ({ player: { pendingRelicOffer: offer, relics }, relicValue: rv });
  check('R9 no offer -> null (no action)',
    bot.relicChoiceForOffer(fakeG(null, BOT8)) === null);
  check('R9 unidentified offer -> reject (bot never uses hidden info)',
    JSON.stringify(bot.relicChoiceForOffer(fakeG({ id: 'titan-grip', unidentified: true }, BOT8)))
    === JSON.stringify({ action: 'reject' }));
  const c1 = bot.relicChoiceForOffer(fakeG({ id: 'titan-grip', unidentified: false }, BOT8));
  check('R9 titan-grip (15.0) replaces the weakest (golden-chalice 0.75)',
    c1 && c1.action === 'replace' && c1.replaceId === 'golden-chalice', JSON.stringify(c1));
  const c2 = bot.relicChoiceForOffer(fakeG({ id: 'lucky-coin', unidentified: false }, BOT8));
  check('R9 lucky-coin (0.6) vs weakest golden-chalice (0.75) -> reject',
    c2 && c2.action === 'reject', JSON.stringify(c2));
  const c3 = bot.relicChoiceForOffer(fakeG({ id: 'dragons-hoard', unidentified: false },
    ['swift-boots', 'thornmail', 'misers-purse', 'fortunes-favor', 'moonwater', 'ember-heart', 'whetstone', 'heart-vessel']));
  check('R9 tie (dragons-hoard 1.2 vs weakest swift-boots 1.2) -> reject, keep build',
    c3 && c3.action === 'reject', JSON.stringify(c3));
  const c4 = bot.relicChoiceForOffer(fakeG({ id: 'brittle-charm', unidentified: false }, BOT8));
  check('R9 net-negative incoming (brittle-charm) -> reject',
    c4 && c4.action === 'reject', JSON.stringify(c4));
  const noRv = { player: { pendingRelicOffer: { id: 'titan-grip', unidentified: false }, relics: BOT8 } };
  check('R9 no relicValue available -> reject (never decide blind)',
    JSON.stringify(bot.relicChoiceForOffer(noRv)) === JSON.stringify({ action: 'reject' }));
  const c5 = bot.relicChoiceForOffer(fakeG({ id: 'titan-grip', unidentified: false, source: 'merchant', price: 90 }, BOT8));
  check('R9 merchant offer uses the same rule (replace weakest)',
    c5 && c5.action === 'replace' && c5.replaceId === 'golden-chalice', JSON.stringify(c5));

  // stepSkilledV12 resolves a pending offer first, before any board action.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  carryRelics(b.G, BOT8);
  b.G.offerRelic(b.G.player, 'titan-grip', { source: 'field' });
  const ctx = { tradedFloor: 0 };
  bot.stepSkilledV12(b.G, ctx);
  check('R9 stepSkilledV12 resolves the pending offer first (titan-grip in, chalice out)',
    b.G.player.pendingRelicOffer === null && b.G.player.relics.includes('titan-grip')
    && !b.G.player.relics.includes('golden-chalice'),
    'relics=' + b.G.player.relics.join(','));
  // V11 is frozen: it must NOT resolve an offer (no policy change there).
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  carryRelics(b2.G, BOT8);
  b2.G.offerRelic(b2.G.player, 'titan-grip', { source: 'field' });
  bot.stepSkilledV11(b2.G, { tradedFloor: 0 });
  check('R9 stepSkilledV11 (frozen) leaves the offer pending',
    b2.G.player.pendingRelicOffer !== null && b2.G.player.pendingRelicOffer.id === 'titan-grip');
})();

// ================= R10: live floor-pickup integration =================
(function sectionR10() {
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let step = null;
  for (const [dx, dy] of dirs) {
    const nx = p.x + dx, ny = p.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !G.itemAt(nx, ny)
        && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)
        && !(typeof G.merchantAt === 'function' && G.merchantAt(nx, ny))) { step = { dx, dy, x: nx, y: ny }; break; }
  }
  check('R10 setup: a free empty adjacent tile exists', !!step);
  if (!step) return;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: step.x, y: step.y });
  const t0 = G.turnCount;
  const mv = G.dispatchAction('move', { dx: step.dx, dy: step.dy });
  check('R10 stepping on a relic at the cap opens a pending offer (no FIFO retire)',
    mv === true && p.pendingRelicOffer !== null && p.pendingRelicOffer.id === 'titan-grip'
    && p.relics.length === 8 && !p.relics.includes('titan-grip'),
    'mv=' + mv + ' offer=' + JSON.stringify(p.pendingRelicOffer));
  check('R10 the relic item is consumed by the pickup (not left on the floor)',
    !G.items.some((it) => it.kind === 'relic' && it.relicId === 'titan-grip'));
  check('R10 the pickup step still costs one turn',
    G.turnCount === t0 + 1, 'turns=' + G.turnCount + '/' + t0);
  const ok = G.dispatchAction('relicOffer', { action: 'replace', replaceId: 'lucky-coin' });
  check('R10 the offer resolves by dispatch (lucky-coin out, titan-grip in)',
    ok === true && p.relics.includes('titan-grip') && !p.relics.includes('lucky-coin'));
})();

console.log('\nmc9-relic-choice: ' + passes + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — FAILURES: ' + failures.join(' | ') : ''));
process.exit(failures.length ? 1 : 0);
