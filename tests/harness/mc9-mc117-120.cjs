'use strict';
// THE MOSSY CRYPT — MC9 MC-117 / MC-119 / MC-120 regression harness
// (W-MC117-120, Wave D).
//
// MC-117 transactional relic replacement: resolveRelicOffer() clears the
// offer and removes the outgoing relic BEFORE applying the incoming
// relic, so a failed incoming application destroys the previous valid
// build. The fix is validated transactional replacement (preflight +
// snapshot + rollback; the offer survives a failed resolution).
// MC-119 interrupted tile-entry events: a pending relic decision makes
// tryMove return before later tile-entry events (trap / shrine /
// fountain / secret room / stairs). The fix records the deferred step
// and resumes it exactly once when the offer resolves.
// MC-120 relic-offer restoration: a pending offer must survive a
// genuine suspend/resume visibly and actionably, and no stale overlay
// may survive death / victory / abandonment / a fresh run.
//
// Written failing-first against 411eaf5 (see the red-run log in the
// evidence doc): every T/V/W check below asserts the FIXED behaviour.
// Neighbours pinned, not weakened: mc9-persist, persist-94101,
// mc9-mc111-113, mc9-relic-choice, combat-pipeline, merchant.
//
// Usage: node tests/harness/mc9-mc117-120.cjs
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
const script = gameScript();

// ---------- boot (adapted from mc9-relic-choice.cjs: localStorage stub,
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
  vm.runInContext(script, sandbox, { filename: 'mc9-mc117-120-boot' });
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
    // Click a dynamically created element (relic-offer replace buttons).
    clickEl: (el) => {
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
// Full relic-build snapshot: every field a relic application touches,
// the carried list, the unidentified list and the apply-time receipts.
function snapBuild(p) {
  return JSON.stringify({
    bonusAtk: p.bonusAtk, bonusMaxHp: p.bonusMaxHp, potionBonus: p.potionBonus,
    goldMult: p.goldMult, critChance: p.critChance, dodgeChance: p.dodgeChance,
    lifesteal: p.lifesteal, thorns: p.thorns, hp: p.hp, maxhp: p.maxhp,
    relics: (p.relics || []).slice(),
    unidentified: (p.unidentifiedRelics || []).slice(),
    deltas: JSON.parse(JSON.stringify(p.relicDeltas || {})),
  });
}
// Eight-relic build with exactly known deltas (mc9-relic-choice §1.6):
// bonusAtk 2, bonusMaxHp 8, potionBonus 10, lifesteal 0.10, crit 0.05,
// dodge 0.10, thorns 2, goldMult 1.25. Weakest by value: lucky-coin 0.6.
const EXACT8 = ['whetstone', 'heart-vessel', 'moonwater', 'vampiric-fang',
  'lucky-coin', 'swift-boots', 'thornmail', 'golden-chalice'];
const overlayHidden = (b) => b.elements['relicOfferOverlay']._cls.has('hidden');
const overlayButtons = (b) => b.elements['relicOfferList'].children;
// Find a clean step: hero tile + adjacent target tile, both floor, the
// target free of every feature. Returns {hx, hy, tx, ty, dx, dy} or null.
function findStep(G) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = 1; y < G.ROWS - 1; y++) {
    for (let x = 1; x < G.COLS - 1; x++) {
      if (!G.isFloor(x, y) || G.enemyAt(x, y)) continue;
      for (const [dx, dy] of dirs) {
        const tx = x + dx, ty = y + dy;
        if (!G.isFloor(tx, ty)) continue;
        if (G.enemyAt(tx, ty) || G.itemAt(tx, ty)) continue;
        if (typeof G.trapAt === 'function' && G.trapAt(tx, ty)) continue;
        if (typeof G.shrineAt === 'function' && G.shrineAt(tx, ty)) continue;
        if (typeof G.fountainAt === 'function' && G.fountainAt(tx, ty)) continue;
        if (G.stairs && G.stairs.x === tx && G.stairs.y === ty) continue;
        if (typeof G.merchantAt === 'function' && G.merchantAt(tx, ty)) continue;
        return { hx: x, hy: y, tx, ty, dx, dy };
      }
    }
  }
  return null;
}
// Stage a step scenario: hero on a clean tile, no enemies, target tile
// as found by findStep. Returns the step or null.
function stageStep(G) {
  const s = findStep(G);
  if (!s) return null;
  G.enemies = [];
  G.player.x = s.hx; G.player.y = s.hy;
  return s;
}

// ================= T: MC-117 transactional relic replacement =================
(function sectionT1() {
  // T1: incoming application failure — the outgoing relic must survive.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const before = snapBuild(p);
  const foundBefore = b.G.runStats.relicsFound;
  const incoming = b.G.getRelic('titan-grip');
  const origApply = incoming.apply;
  incoming.apply = function () { throw new Error('simulated apply failure'); };
  let res;
  try { res = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' }); }
  finally { incoming.apply = origApply; }
  check('T1 incoming apply failure returns {ok:false}',
    res && res.ok === false, JSON.stringify(res));
  check('T1 failed resolution keeps the offer pending (retryable)',
    p.pendingRelicOffer !== null && p.pendingRelicOffer.id === 'titan-grip',
    JSON.stringify(p.pendingRelicOffer));
  check('T1 failed resolution preserves the previous build exactly',
    snapBuild(p) === before, 'before=' + before + ' after=' + snapBuild(p));
  check('T1 failed resolution bumps no relic counters',
    b.G.runStats.relicsFound === foundBefore,
    'found=' + b.G.runStats.relicsFound + '/' + foundBefore);
})();

(function sectionT2() {
  // T2: interrupted replacement — fails once, then succeeds exactly once.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const before = snapBuild(p);
  const foundBefore = b.G.runStats.relicsFound;
  const incoming = b.G.getRelic('titan-grip');
  const origApply = incoming.apply;
  let calls = 0;
  incoming.apply = function (pl) { calls++; if (calls === 1) throw new Error('first attempt fails'); return origApply(pl); };
  let first;
  try { first = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' }); }
  finally { incoming.apply = origApply; }
  check('T2 first (interrupted) resolution fails, offer pending, build intact',
    first && first.ok === false && p.pendingRelicOffer !== null && snapBuild(p) === before,
    JSON.stringify(first));
  const second = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  check('T2 retry after interruption succeeds',
    second && second.ok === true && second.replaced === 'whetstone', JSON.stringify(second));
  check('T2 retry applies the incoming relic exactly once (bonusAtk 2-2+5=5)',
    p.bonusAtk === 5 && p.relics.length === 8 && p.relics.includes('titan-grip')
    && !p.relics.includes('whetstone'),
    'atk=' + p.bonusAtk + ' relics=' + p.relics.join(','));
  check('T2 relicsFound bumped exactly once across fail + retry',
    b.G.runStats.relicsFound === foundBefore + 1,
    'found=' + b.G.runStats.relicsFound + '/' + foundBefore);
})();

(function sectionT3() {
  // T3: the OUTGOING relic's own apply breaks (its table delta cannot
  // be computed) — the retirement must not half-run, and the offer
  // must survive.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const before = snapBuild(p);
  const outgoing = b.G.getRelic('whetstone');
  const origApply = outgoing.apply;
  outgoing.apply = function () { throw new Error('outgoing delta uncomputable'); };
  let res;
  try { res = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' }); }
  finally { outgoing.apply = origApply; }
  check('T3 uncomputable outgoing delta fails the resolution',
    res && res.ok === false, JSON.stringify(res));
  check('T3 offer stays pending, previous build intact',
    p.pendingRelicOffer !== null && p.pendingRelicOffer.id === 'titan-grip'
    && snapBuild(p) === before, 'after=' + snapBuild(p));
})();

(function sectionT4() {
  // T4: invalid receipt — a corrupt apply-time receipt for the outgoing
  // relic must never leak into the build (MC-099 sanitisation pins).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  p.relicDeltas['whetstone'] = { bonusAtk: 999, hp: -999, maxhp: -999, goldMult: 50 };
  const res = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  const fields = ['bonusAtk', 'bonusMaxHp', 'potionBonus', 'goldMult', 'critChance',
    'dodgeChance', 'lifesteal', 'thorns', 'hp', 'maxhp'];
  const noNaN = fields.every((f) => typeof p[f] === 'number' && isFinite(p[f]));
  check('T4 corrupt receipt: resolution still succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('T4 corrupt receipt: bonusAtk is exactly the table value (2-2+5=5)',
    p.bonusAtk === 5, 'atk=' + p.bonusAtk);
  check('T4 corrupt receipt: no NaN / non-finite effect field',
    noNaN, JSON.stringify(fields.map((f) => p[f])));
  check('T4 corrupt receipt: max HP untouched (whetstone has no HP effect)',
    p.maxhp === 48 && p.hp === 48, 'hp=' + p.hp + '/' + p.maxhp);
})();

(function sectionT5() {
  // T5: invalid replacement — a replaceId the player does not carry.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const before = snapBuild(p);
  const bad = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'not-carried' });
  check('T5 invalid replacement returns {ok:false}',
    bad && bad.ok === false, JSON.stringify(bad));
  check('T5 invalid replacement keeps the offer pending and the build intact',
    p.pendingRelicOffer !== null && p.pendingRelicOffer.id === 'titan-grip'
    && snapBuild(p) === before);
  const good = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'lucky-coin' });
  check('T5 a valid replacement still resolves after the invalid one',
    good && good.ok === true && good.replaced === 'lucky-coin', JSON.stringify(good));
})();

(function sectionT6() {
  // T6: the offered relic is already carried when the decision is made
  // (forced duplicate — the seams refuse it, but resolve must not
  // double-apply or destroy the build if it ever arrives).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  p.relics.push('titan-grip'); // forced: bypasses the offer seam
  const before = snapBuild(p);
  const res = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  check('T6 duplicate incoming returns {ok:false}, no double-apply',
    res && res.ok === false && p.relics.filter((r) => r === 'titan-grip').length === 1,
    JSON.stringify(res) + ' relics=' + p.relics.join(','));
  check('T6 duplicate incoming keeps the offer pending and the build intact',
    p.pendingRelicOffer !== null && snapBuild(p) === before);
  const rej = b.G.resolveRelicOffer(p, { action: 'reject' });
  check('T6 the offer is still rejectable after the duplicate failure',
    rej && rej.ok === true && rej.action === 'reject'
    && p.relics.filter((r) => r === 'titan-grip').length === 1, JSON.stringify(rej));
})();

(function sectionT7() {
  // T7: the offered relic vanishes from the table before the decision
  // (unknown offered relic) — the offer is unresolvable, so it must
  // be dropped rather than soft-locking the run; the build is intact.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const before = snapBuild(p);
  const idx = b.G.RELICS.findIndex((r) => r.id === 'titan-grip');
  const removed = b.G.RELICS.splice(idx, 1)[0];
  let res;
  try { res = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' }); }
  finally { b.G.RELICS.splice(idx, 0, removed); }
  check('T7 unknown offered relic returns {ok:false}',
    res && res.ok === false, JSON.stringify(res));
  check('T7 unknown offered relic clears the (unresolvable) offer, build intact',
    p.pendingRelicOffer === null && snapBuild(p) === before);
  const s = stageStep(b.G);
  const moved = s ? b.G.dispatchAction('move', { dx: s.dx, dy: s.dy }) : false;
  check('T7 board input works again after the dropped offer (modal gate lifted)',
    s !== null && moved === true, 'moved=' + moved);
})();

(function sectionT8() {
  // T8: repeated confirmation — exactly-once effects.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const foundBefore = b.G.runStats.relicsFound;
  const first = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  const afterFirst = snapBuild(p);
  const second = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  const third = b.G.resolveRelicOffer(p, { action: 'reject' });
  check('T8 first resolution succeeds',
    first && first.ok === true, JSON.stringify(first));
  check('T8 second resolution is a no-op ({ok:false}, build unchanged)',
    second && second.ok === false && snapBuild(p) === afterFirst, JSON.stringify(second));
  check('T8 third resolution (reject after replace) is a no-op',
    third && third.ok === false && snapBuild(p) === afterFirst, JSON.stringify(third));
  check('T8 relicsFound bumped exactly once',
    b.G.runStats.relicsFound === foundBefore + 1,
    'found=' + b.G.runStats.relicsFound + '/' + foundBefore);
})();

(function sectionT9() {
  // T9: rendering failure — a throwing overlay render must not break
  // the resolution (the offer still resolves, state stays correct).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const origRender = b.G.renderRelicOfferOverlay;
  b.G.renderRelicOfferOverlay = function () { throw new Error('render exploded'); };
  let res;
  try { res = b.G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' }); }
  finally { b.G.renderRelicOfferOverlay = origRender; }
  check('T9 resolution succeeds despite a throwing overlay render',
    res && res.ok === true && res.replaced === 'whetstone', JSON.stringify(res));
  check('T9 build is correct after the rendering failure',
    p.bonusAtk === 5 && p.relics.includes('titan-grip') && !p.relics.includes('whetstone')
    && p.pendingRelicOffer === null,
    'atk=' + p.bonusAtk + ' relics=' + p.relics.join(','));
})();

(function sectionT10() {
  // T10: unknown action — refused without clearing the offer.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  const before = snapBuild(p);
  const bad = b.G.resolveRelicOffer(p, { action: 'explode' });
  check('T10 unknown action returns {ok:false}',
    bad && bad.ok === false, JSON.stringify(bad));
  check('T10 unknown action keeps the offer pending and the build intact',
    p.pendingRelicOffer !== null && snapBuild(p) === before);
})();

(function sectionT11() {
  // T11: MC-117 x MC-119 — a failed resolution must NOT resume the
  // deferred tile step (the step is still interrupted); a successful
  // retry resumes it exactly once.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('T11 setup: a clean step exists', !!s);
  if (!s) return;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  G.tryMove(s.dx, s.dy);
  check('T11 setup: pickup opened the offer, trap armed, step deferred',
    !!p.pendingRelicOffer && G.trapAt(s.tx, s.ty).armed === true
    && !!p.deferredTileEntry, 'offer=' + JSON.stringify(p.pendingRelicOffer)
    + ' deferred=' + JSON.stringify(p.deferredTileEntry));
  const hpBefore = p.hp;
  const incoming = G.getRelic('titan-grip');
  const origApply = incoming.apply;
  incoming.apply = function () { throw new Error('simulated apply failure'); };
  let failed;
  try { failed = G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' }); }
  finally { incoming.apply = origApply; }
  check('T11 failed resolution does not fire the deferred trap',
    failed && failed.ok === false && G.trapAt(s.tx, s.ty).armed === true
    && p.hp === hpBefore && !!p.deferredTileEntry,
    JSON.stringify(failed) + ' hp=' + p.hp);
  const ok = G.resolveRelicOffer(p, { action: 'reject' });
  check('T11 retry resolves, then the deferred trap fires exactly once',
    ok && ok.ok === true && G.trapAt(s.tx, s.ty).armed === false
    && G.trapAt(s.tx, s.ty).triggered === true && p.hp < hpBefore,
    JSON.stringify(ok) + ' hp=' + hpBefore + '->' + p.hp);
})();

// ================= V: MC-119 interrupted tile-entry events =================
(function sectionV1() {
  // V1: relic pickup + armed trap on one tile — the trap fires when the
  // offer resolves (reject), exactly once, on the already-spent turn.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V1 setup: a clean step exists', !!s);
  if (!s) return;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  const hpBefore = p.hp, t0 = G.turnCount, survivedBefore = G.runStats.trapsSurvived;
  G.tryMove(s.dx, s.dy);
  check('V1 pickup opens the offer; the trap has NOT fired yet',
    !!p.pendingRelicOffer && G.trapAt(s.tx, s.ty).armed === true && p.hp === hpBefore
    && G.turnCount === t0 + 1,
    'hp=' + p.hp + ' turns=' + G.turnCount + '/' + t0);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V1 resolve (reject) succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('V1 the deferred trap fires on resolution, exactly once',
    G.trapAt(s.tx, s.ty).armed === false && G.trapAt(s.tx, s.ty).triggered === true
    && p.hp < hpBefore && p.hp >= hpBefore - 6
    && G.runStats.trapsSurvived === survivedBefore + 1,
    'hp=' + hpBefore + '->' + p.hp + ' survived=' + G.runStats.trapsSurvived);
  check('V1 resolution spends no second turn',
    G.turnCount === t0 + 1, 'turns=' + G.turnCount + '/' + t0);
})();

(function sectionV2() {
  // V2: the same deferred trap fires whatever the decision (replace).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V2 setup: a clean step exists', !!s);
  if (!s) return;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  const hpBefore = p.hp;
  G.tryMove(s.dx, s.dy);
  const res = G.resolveRelicOffer(p, { action: 'replace', replaceId: 'whetstone' });
  check('V2 resolve (replace) succeeds and the trap fires',
    res && res.ok === true && G.trapAt(s.tx, s.ty).armed === false && p.hp < hpBefore,
    JSON.stringify(res) + ' hp=' + hpBefore + '->' + p.hp);
  check('V2 the replacement still applied (titan-grip in, whetstone out)',
    p.relics.includes('titan-grip') && !p.relics.includes('whetstone') && p.bonusAtk === 5,
    'atk=' + p.bonusAtk);
})();

(function sectionV3() {
  // V3: relic pickup + shrine on one tile — the shrine pays and grants
  // when the offer resolves, exactly once.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V3 setup: a clean step exists', !!s);
  if (!s) return;
  G.gold = 50;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.shrines.push({ x: s.tx, y: s.ty, shrineId: 'ember-shrine', spent: false, offered: false });
  const atkBefore = p.bonusAtk;
  G.tryMove(s.dx, s.dy);
  check('V3 pickup opens the offer; the shrine has NOT been paid yet',
    !!p.pendingRelicOffer && G.gold === 50 && p.bonusAtk === atkBefore
    && G.shrineAt(s.tx, s.ty).spent === false,
    'gold=' + G.gold + ' atk=' + p.bonusAtk);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V3 resolve succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('V3 the deferred shrine pays 10 gold and grants +2 attack, once',
    G.gold === 40 && p.bonusAtk === atkBefore + 2
    && G.shrineAt(s.tx, s.ty).spent === true,
    'gold=' + G.gold + ' atk=' + p.bonusAtk);
})();

(function sectionV4() {
  // V4: relic pickup + fountain on one tile — the fountain heals when
  // the offer resolves, exactly once.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V4 setup: a clean step exists', !!s);
  if (!s) return;
  p.hp = p.maxhp - 15;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.fountains.push({ x: s.tx, y: s.ty, used: false });
  const hpBefore = p.hp;
  G.tryMove(s.dx, s.dy);
  check('V4 pickup opens the offer; the fountain has NOT healed yet',
    !!p.pendingRelicOffer && p.hp === hpBefore && G.fountainAt(s.tx, s.ty).used === false,
    'hp=' + p.hp);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V4 resolve succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('V4 the deferred fountain heals 10 HP, once, and runs dry',
    p.hp === hpBefore + 10 && G.fountainAt(s.tx, s.ty).used === true,
    'hp=' + hpBefore + '->' + p.hp);
})();

(function sectionV5() {
  // V5: relic pickup on the stairs tile — resolving the offer descends,
  // on the already-spent turn (no second turn, no stranded hero).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V5 setup: a clean step exists', !!s);
  if (!s) return;
  G.stairs = { x: s.tx, y: s.ty };
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  const t0 = G.turnCount, floorBefore = G.floorNum;
  G.tryMove(s.dx, s.dy);
  check('V5 pickup opens the offer; no descend yet',
    !!p.pendingRelicOffer && G.floorNum === floorBefore && G.turnCount === t0 + 1,
    'floor=' + G.floorNum + ' turns=' + G.turnCount);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V5 resolve succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('V5 the deferred descend happens on resolution',
    G.floorNum === floorBefore + 1, 'floor=' + G.floorNum);
  check('V5 the descend spends no second turn',
    G.turnCount === t0 + 1, 'turns=' + G.turnCount + '/' + t0);
})();

(function sectionV6() {
  // V6: relic pickup inside a secret room — discovery fires on
  // resolution, exactly once (reward + lore + counter).
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V6 setup: a clean step exists', !!s);
  if (!s) return;
  G.secretRoom = { x: s.hx - 1, y: s.hy - 1, w: 4, h: 4, cx: s.hx, cy: s.hy, found: false };
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  const secretsBefore = G.runStats.secretsFound, loreBefore = G.runStats.loreFound;
  G.tryMove(s.dx, s.dy);
  check('V6 pickup opens the offer; the secret room is NOT found yet',
    !!p.pendingRelicOffer && G.secretRoom.found === false
    && G.runStats.secretsFound === secretsBefore,
    'found=' + G.secretRoom.found);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V6 resolve succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('V6 the deferred discovery fires once (found, counters +1)',
    G.secretRoom.found === true && G.runStats.secretsFound === secretsBefore + 1
    && G.runStats.loreFound === loreBefore + 1,
    'secrets=' + G.runStats.secretsFound + ' lore=' + G.runStats.loreFound);
})();

(function sectionV7() {
  // V7: shrine grant at the cap (Nameless shrine) + trap on the shrine
  // tile — the second guard's deferred trap fires on resolution.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V7 setup: a clean step exists', !!s);
  if (!s) return;
  p.potions = 3;
  G.shrines.push({ x: s.tx, y: s.ty, shrineId: 'nameless-shrine', spent: false, offered: false });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  const hpBefore = p.hp;
  G.tryMove(s.dx, s.dy);
  check('V7 shrine grant opens the offer; potion paid, trap NOT fired yet',
    !!p.pendingRelicOffer && p.potions === 2 && G.trapAt(s.tx, s.ty).armed === true
    && G.shrineAt(s.tx, s.ty).spent === true,
    'potions=' + p.potions + ' spent=' + G.shrineAt(s.tx, s.ty).spent);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V7 resolve succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('V7 the deferred trap fires on resolution',
    G.trapAt(s.tx, s.ty).armed === false && p.hp < hpBefore,
    'hp=' + hpBefore + '->' + p.hp);
})();

(function sectionV8() {
  // V8: simultaneous combination — pickup + trap + fountain on one
  // tile: trap fires AND fountain heals, each once, in tile order.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V8 setup: a clean step exists', !!s);
  if (!s) return;
  p.hp = p.maxhp - 20;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  G.fountains.push({ x: s.tx, y: s.ty, used: false });
  const hpBefore = p.hp;
  G.tryMove(s.dx, s.dy);
  check('V8 pickup opens the offer; neither event has fired',
    !!p.pendingRelicOffer && G.trapAt(s.tx, s.ty).armed === true
    && G.fountainAt(s.tx, s.ty).used === false && p.hp === hpBefore);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V8 resolve succeeds',
    res && res.ok === true, JSON.stringify(res));
  // Spike on floor 1 deals 4–6; the fountain then heals 10.
  check('V8 trap fires AND fountain heals, each once (net +4..+6 HP)',
    G.trapAt(s.tx, s.ty).armed === false && G.fountainAt(s.tx, s.ty).used === true
    && p.hp >= hpBefore + 4 && p.hp <= hpBefore + 6,
    'hp=' + hpBefore + '->' + p.hp);
})();

(function sectionV9() {
  // V9: exactly-once — a second resolution cannot re-fire the deferred
  // events.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V9 setup: a clean step exists', !!s);
  if (!s) return;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  const hpBefore = p.hp, survivedBefore = G.runStats.trapsSurvived;
  G.tryMove(s.dx, s.dy);
  const first = G.resolveRelicOffer(p, { action: 'reject' });
  const hpAfterFirst = p.hp, survivedAfterFirst = G.runStats.trapsSurvived;
  const second = G.resolveRelicOffer(p, { action: 'reject' });
  check('V9 first resolution fires the trap once',
    first && first.ok === true && p.hp < hpBefore
    && survivedAfterFirst === survivedBefore + 1,
    'hp=' + hpBefore + '->' + hpAfterFirst);
  check('V9 second resolution is a no-op: no second trap, no HP change',
    second && second.ok === false && p.hp === hpAfterFirst
    && G.runStats.trapsSurvived === survivedAfterFirst
    && G.trapAt(s.tx, s.ty).armed === false,
    JSON.stringify(second) + ' hp=' + p.hp);
})();

(function sectionV10() {
  // V10: a lethal deferred trap kills the hero on resolution — later
  // events on the same tile (fountain, stairs) do NOT run for a dead
  // hero.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V10 setup: a clean step exists', !!s);
  if (!s) return;
  p.hp = 1;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  G.fountains.push({ x: s.tx, y: s.ty, used: false });
  const floorBefore = G.floorNum;
  G.tryMove(s.dx, s.dy);
  const res = G.resolveRelicOffer(p, { action: 'reject' });
  check('V10 resolve succeeds',
    res && res.ok === true, JSON.stringify(res));
  check('V10 the deferred lethal trap kills the hero',
    G.gameState === 'dead' && p.hp === 0, 'state=' + G.gameState + ' hp=' + p.hp);
  check('V10 the fountain is NOT consumed for a dead hero, no descend',
    G.fountainAt(s.tx, s.ty).used === false && G.floorNum === floorBefore,
    'fountain used=' + G.fountainAt(s.tx, s.ty).used + ' floor=' + G.floorNum);
})();

(function sectionV11() {
  // V11: turn accounting — the interrupted step costs exactly one turn
  // in total; the resolution costs none, even when it descends.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('V11 setup: a clean step exists', !!s);
  if (!s) return;
  G.stairs = { x: s.tx, y: s.ty };
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  const t0 = G.turnCount;
  G.tryMove(s.dx, s.dy);
  check('V11 the interrupted step costs exactly one turn',
    G.turnCount === t0 + 1, 'turns=' + G.turnCount + '/' + t0);
  G.resolveRelicOffer(p, { action: 'reject' });
  check('V11 the resolution (including the deferred descend) costs no turn',
    G.turnCount === t0 + 1 && G.floorNum === 2, 'turns=' + G.turnCount + ' floor=' + G.floorNum);
})();

(function sectionV12() {
  // V12: regression pins — ordinary steps (no offer) behave exactly as
  // before the tile-entry extraction: trap / fountain / stairs fire
  // inside the same tryMove, each costing one turn.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const G = b.G, p = G.player;
  let s = stageStep(G);
  check('V12 setup: a clean step exists', !!s);
  if (!s) return;
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  const hpBefore = p.hp, t0 = G.turnCount, survivedBefore = G.runStats.trapsSurvived;
  G.tryMove(s.dx, s.dy);
  check('V12a plain step onto a trap fires it immediately, one turn',
    G.trapAt(s.tx, s.ty).armed === false && p.hp < hpBefore
    && G.turnCount === t0 + 1 && G.runStats.trapsSurvived === survivedBefore + 1,
    'hp=' + hpBefore + '->' + p.hp + ' turns=' + G.turnCount);
  const b2 = boot({ store: {} });
  startRun(b2.G, 'wanderer', 'knight', 4242);
  const G2 = b2.G;
  const s2 = stageStep(G2);
  check('V12 setup 2: a clean step exists', !!s2);
  if (!s2) return;
  G2.player.hp = G2.player.maxhp - 15;
  G2.fountains.push({ x: s2.tx, y: s2.ty, used: false });
  const hp2Before = G2.player.hp, t2 = G2.turnCount;
  G2.tryMove(s2.dx, s2.dy);
  check('V12b plain step onto a fountain heals immediately, one turn',
    G2.fountainAt(s2.tx, s2.ty).used === true && G2.player.hp === hp2Before + 10
    && G2.turnCount === t2 + 1,
    'hp=' + hp2Before + '->' + G2.player.hp);
  const b3 = boot({ store: {} });
  startRun(b3.G, 'wanderer', 'knight', 4242);
  const G3 = b3.G;
  const s3 = stageStep(G3);
  check('V12 setup 3: a clean step exists', !!s3);
  if (!s3) return;
  G3.stairs = { x: s3.tx, y: s3.ty };
  const t3 = G3.turnCount;
  G3.tryMove(s3.dx, s3.dy);
  check('V12c plain step onto the stairs descends immediately, one turn',
    G3.floorNum === 2 && G3.turnCount === t3 + 1,
    'floor=' + G3.floorNum + ' turns=' + G3.turnCount);
})();

// ================= W: MC-120 relic-offer restoration =================
// Helper: open a pending offer, suspend, and resume in a FRESH boot
// (a genuine application restart) via the real Continue button.
// Returns {b1, b2, store} with b2 the resumed boot, or null on failure.
function suspendResumeWithOffer(offerId) {
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'wanderer', 'knight', 4242);
  const p = b1.G.player;
  carryRelics(b1.G, EXACT8);
  const opened = b1.G.offerRelic(p, offerId || 'titan-grip', { source: 'field' });
  if (!opened || !opened.pending) return null;
  const sus = b1.G.suspendRun();
  if (!sus || !sus.ok) return null;
  const b2 = boot({ store });
  b2.G.setDifficulty('delver'); // reopen selects something else (independent)
  const shown = b2.G.refreshContinueButton();
  if (shown !== true) return null;
  const clicked = b2.click('continueBtn');
  if (clicked !== true || b2.G.gameState !== 'playing') return null;
  return { b1, b2, store };
}

(function sectionW1() {
  // W1: genuine suspend/resume — the offer is VISIBLE, lists the
  // carried relics, and is actionable by keyboard; resolving it resumes
  // normal gameplay.
  const r = suspendResumeWithOffer('titan-grip');
  check('W1 setup: suspend + Continue resume works with a pending offer', !!r);
  if (!r) return;
  const b2 = r.b2, p2 = b2.G.player;
  check('W1 the offer survives the genuine resume',
    !!p2.pendingRelicOffer && p2.pendingRelicOffer.id === 'titan-grip',
    JSON.stringify(p2.pendingRelicOffer));
  check('W1 the offer overlay is VISIBLE after resume',
    !overlayHidden(b2), 'hidden=' + overlayHidden(b2));
  check('W1 the overlay names the offered relic',
    (b2.elements['relicOfferIncoming'].textContent || '').indexOf('Titan') !== -1,
    JSON.stringify(b2.elements['relicOfferIncoming'].textContent));
  check('W1 the overlay lists all 8 carried relics as replace buttons',
    overlayButtons(b2).length === 8,
    'buttons=' + overlayButtons(b2).length);
  check('W1 the carried relics are the restored build',
    p2.relics.length === 8 && EXACT8.every((id) => p2.relics.includes(id)),
    p2.relics.join(','));
  // Keyboard 0 keeps the build.
  b2.fireKeydown({ key: '0' });
  check('W1 keyboard 0 rejects the offer after resume',
    p2.pendingRelicOffer === null && overlayHidden(b2));
  const s = stageStep(b2.G);
  const moved = s ? b2.G.dispatchAction('move', { dx: s.dx, dy: s.dy }) : false;
  check('W1 board input works after resolving (normal gameplay resumes)',
    s !== null && moved === true, 'moved=' + moved);
})();

(function sectionW2() {
  // W2: keyboard 1-8 replaces the carried relic after a genuine resume.
  const r = suspendResumeWithOffer('titan-grip');
  check('W2 setup: suspend + Continue resume works with a pending offer', !!r);
  if (!r) return;
  const b2 = r.b2, p2 = b2.G.player;
  const third = p2.relics[2];
  b2.fireKeydown({ key: '3' });
  check('W2 keyboard 3 replaces the 3rd carried relic after resume',
    p2.pendingRelicOffer === null && !p2.relics.includes(third)
    && p2.relics.includes('titan-grip') && p2.relics.length === 8,
    'replaced=' + third + ' relics=' + p2.relics.join(','));
  check('W2 the overlay hides after the keyboard replacement',
    overlayHidden(b2));
})();

(function sectionW3() {
  // W3: mouse — an overlay replace button works after a genuine resume.
  const r = suspendResumeWithOffer('titan-grip');
  check('W3 setup: suspend + Continue resume works with a pending offer', !!r);
  if (!r) return;
  const b2 = r.b2, p2 = b2.G.player;
  const btns = overlayButtons(b2);
  check('W3 setup: 8 replace buttons exist after resume', btns.length === 8);
  if (btns.length !== 8) return;
  const first = p2.relics[0];
  const clicked = b2.clickEl(btns[0]);
  check('W3 clicking the first replace button resolves the offer',
    clicked === true && p2.pendingRelicOffer === null
    && !p2.relics.includes(first) && p2.relics.includes('titan-grip'),
    'clicked=' + clicked + ' replaced=' + first);
})();

(function sectionW4() {
  // W4: gamepad — A (button 0) keeps the build after a genuine resume,
  // and board actions stay inert while the offer is pending.
  const r = suspendResumeWithOffer('titan-grip');
  check('W4 setup: suspend + Continue resume works with a pending offer', !!r);
  if (!r) return;
  const b2 = r.b2, p2 = b2.G.player;
  const s = stageStep(b2.G);
  const blocked = s ? b2.G.dispatchAction('move', { dx: s.dx, dy: s.dy }) : null;
  check('W4 board move is inert while the offer is pending after resume',
    blocked === false, 'move=' + blocked);
  // Stub a connected pad with A held, then poll (draw() calls this).
  b2.G.navigator.getGamepads = () => [{
    connected: true,
    buttons: [{ pressed: true }],
    axes: [],
  }];
  b2.G.pollGamepad(1000);
  check('W4 gamepad A rejects the offer after resume',
    p2.pendingRelicOffer === null && overlayHidden(b2)
    && p2.relics.length === 8 && !p2.relics.includes('titan-grip'),
    'offer=' + JSON.stringify(p2.pendingRelicOffer));
  const moved = s ? b2.G.dispatchAction('move', { dx: s.dx, dy: s.dy }) : false;
  check('W4 board input works after the gamepad rejection',
    moved === true, 'moved=' + moved);
})();

(function sectionW5() {
  // W5: death with a pending offer — no stale overlay survives death
  // or the fresh run that follows.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  check('W5 setup: the offer overlay is visible before death',
    !overlayHidden(b));
  b.G.loseGame();
  check('W5 death clears the pending offer',
    p.pendingRelicOffer === null, JSON.stringify(p.pendingRelicOffer));
  check('W5 death hides the offer overlay (no stale overlay on the end screen)',
    overlayHidden(b), 'hidden=' + overlayHidden(b));
  b.G.setDifficulty('wanderer');
  b.G.resetRun('knight', 4242);
  check('W5 the fresh run starts with no offer and a hidden overlay',
    b.G.player.pendingRelicOffer === null && overlayHidden(b));
})();

(function sectionW6() {
  // W6: victory with a pending offer — no stale overlay survives.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  b.G.winGame();
  check('W6 victory clears the pending offer',
    p.pendingRelicOffer === null, JSON.stringify(p.pendingRelicOffer));
  check('W6 victory hides the offer overlay',
    overlayHidden(b), 'hidden=' + overlayHidden(b));
  check('W6 gameState is won', b.G.gameState === 'won', 'state=' + b.G.gameState);
})();

(function sectionW7() {
  // W7: suspend & quit with a pending offer — the overlay hides over
  // the start screen, and Continue brings the offer back visibly.
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'wanderer', 'knight', 4242);
  const p = b1.G.player;
  carryRelics(b1.G, EXACT8);
  b1.G.offerRelic(p, 'titan-grip', { source: 'field' });
  check('W7 setup: the offer overlay is visible before suspend & quit',
    !overlayHidden(b1));
  const sq = b1.G.suspendAndQuit();
  check('W7 suspend & quit succeeds with a pending offer',
    !!(sq && sq.ok), JSON.stringify(sq && sq.reason));
  check('W7 the overlay hides over the start screen after suspend & quit',
    overlayHidden(b1), 'hidden=' + overlayHidden(b1));
  check('W7 gameState is start after suspend & quit',
    b1.G.gameState === 'start', 'state=' + b1.G.gameState);
  const b2 = boot({ store });
  b2.G.refreshContinueButton();
  const clicked = b2.click('continueBtn');
  check('W7 Continue resumes the suspended run',
    clicked === true && b2.G.gameState === 'playing', 'state=' + b2.G.gameState);
  check('W7 the offer is visible again after the round trip',
    !!b2.G.player.pendingRelicOffer && !overlayHidden(b2)
    && overlayButtons(b2).length === 8,
    'offer=' + JSON.stringify(b2.G.player.pendingRelicOffer)
    + ' buttons=' + overlayButtons(b2).length);
})();

(function sectionW8() {
  // W8: quit to menu (abandon) with a pending offer — the overlay
  // hides, and the fresh run starts clean.
  const b = boot({ store: {} });
  startRun(b.G, 'wanderer', 'knight', 4242);
  const p = b.G.player;
  carryRelics(b.G, EXACT8);
  b.G.offerRelic(p, 'titan-grip', { source: 'field' });
  b.G.quitToMenu();
  check('W8 quit to menu hides the offer overlay',
    overlayHidden(b), 'hidden=' + overlayHidden(b));
  check('W8 gameState is start after quit to menu',
    b.G.gameState === 'start', 'state=' + b.G.gameState);
  b.G.setDifficulty('wanderer');
  b.G.resetRun('knight', 4242);
  check('W8 the fresh run after abandonment has no offer, overlay hidden',
    b.G.player.pendingRelicOffer === null && overlayHidden(b));
})();

(function sectionW9() {
  // W9: MC-119 x MC-120 — a deferred tile step survives a genuine
  // suspend/resume and fires when the offer resolves afterwards.
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'wanderer', 'knight', 4242);
  const G = b1.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('W9 setup: a clean step exists', !!s);
  if (!s) return;
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.traps.push({ x: s.tx, y: s.ty, kind: 'spike', armed: true, triggered: false });
  const hpBefore = p.hp;
  G.tryMove(s.dx, s.dy);
  check('W9 setup: the offer is pending and the step is deferred',
    !!p.pendingRelicOffer && !!p.deferredTileEntry,
    'deferred=' + JSON.stringify(p.deferredTileEntry));
  const sus = G.suspendRun();
  check('W9 suspend succeeds with a pending offer + deferred step',
    !!(sus && sus.ok), JSON.stringify(sus && sus.reason));
  const b2 = boot({ store });
  b2.G.refreshContinueButton();
  const clicked = b2.click('continueBtn');
  check('W9 Continue resumes the run',
    clicked === true && b2.G.gameState === 'playing', 'state=' + b2.G.gameState);
  const p2 = b2.G.player;
  check('W9 the offer AND the deferred step survive the resume',
    !!p2.pendingRelicOffer && !!p2.deferredTileEntry
    && p2.deferredTileEntry.x === s.tx && p2.deferredTileEntry.y === s.ty,
    'deferred=' + JSON.stringify(p2.deferredTileEntry));
  check('W9 the offer is visible after the resume',
    !overlayHidden(b2));
  const res = b2.G.resolveRelicOffer(p2, { action: 'reject' });
  check('W9 resolve succeeds after resume',
    res && res.ok === true, JSON.stringify(res));
  check('W9 the deferred trap fires on resolution after resume',
    b2.G.trapAt(s.tx, s.ty).armed === false && p2.hp < hpBefore,
    'hp=' + hpBefore + '->' + p2.hp);
})();

(function sectionW10() {
  // W10: input ownership after resume — while the offer is pending the
  // modal gate blocks board actions through dispatchAction; after the
  // resolution the same dispatch path moves the hero again.
  const r = suspendResumeWithOffer('titan-grip');
  check('W10 setup: suspend + Continue resume works with a pending offer', !!r);
  if (!r) return;
  const b2 = r.b2;
  const s = stageStep(b2.G);
  check('W10 setup: a clean step exists', !!s);
  if (!s) return;
  check('W10 move is refused while the offer is pending (modal gate)',
    b2.G.dispatchAction('move', { dx: s.dx, dy: s.dy }) === false);
  check('W10 drink is refused while the offer is pending (modal gate)',
    b2.G.dispatchAction('drink') === false);
  const ok = b2.G.dispatchAction('relicOffer', { action: 'reject' });
  check('W10 the offer resolves through dispatchAction',
    ok === true && b2.G.player.pendingRelicOffer === null, 'ok=' + ok);
  const moved = b2.G.dispatchAction('move', { dx: s.dx, dy: s.dy });
  check('W10 the same move dispatch works after the resolution',
    moved === true, 'moved=' + moved);
})();

(function sectionW11() {
  // W11: suspending while standing on the stairs with a pending offer
  // (the deferred-descend state) must succeed — the save validator's
  // "player is on the stairs tile" rule has a carve-out for exactly
  // this state — and resolving after resume descends.
  const store = {};
  const b1 = boot({ store });
  startRun(b1.G, 'wanderer', 'knight', 4242);
  const G = b1.G, p = G.player;
  carryRelics(G, EXACT8);
  const s = stageStep(G);
  check('W11 setup: a clean step exists', !!s);
  if (!s) return;
  G.stairs = { x: s.tx, y: s.ty };
  G.items.push({ kind: 'relic', relicId: 'titan-grip', x: s.tx, y: s.ty });
  G.tryMove(s.dx, s.dy);
  check('W11 setup: the hero stands on the stairs with an offer pending',
    !!p.pendingRelicOffer && p.x === s.tx && p.y === s.ty
    && G.stairs.x === s.tx && G.stairs.y === s.ty,
    'hero=' + p.x + ',' + p.y + ' stairs=' + G.stairs.x + ',' + G.stairs.y);
  const sus = G.suspendRun();
  check('W11 suspend succeeds from the deferred-descend state',
    !!(sus && sus.ok), JSON.stringify(sus && sus.reason));
  const b2 = boot({ store });
  b2.G.refreshContinueButton();
  const clicked = b2.click('continueBtn');
  check('W11 Continue resumes the run',
    clicked === true && b2.G.gameState === 'playing', 'state=' + b2.G.gameState);
  const p2 = b2.G.player;
  check('W11 the offer and the deferred descend survive the resume',
    !!p2.pendingRelicOffer && !!p2.deferredTileEntry
    && p2.deferredTileEntry.x === s.tx && p2.deferredTileEntry.y === s.ty,
    'deferred=' + JSON.stringify(p2.deferredTileEntry));
  const res = b2.G.resolveRelicOffer(p2, { action: 'reject' });
  check('W11 resolve succeeds after resume',
    res && res.ok === true, JSON.stringify(res));
  check('W11 the deferred descend happens on resolution after resume',
    b2.G.floorNum === 2, 'floor=' + b2.G.floorNum);
})();

console.log('\nmc9-mc117-120: ' + passes + ' passed, ' + failures.length + ' failed'
  + (failures.length ? ' — FAILURES: ' + failures.join(' | ') : ''));
process.exit(failures.length ? 1 : 0);
