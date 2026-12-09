'use strict';
// MC-136 + MC-137 harness (W-STAB-C, Wave 10 stabilization).
// MC-136: complete controller-only gameplay — the relic offer, the
//   merchant, the menus, the start-screen settings and the confirmation
//   dialogs must all be operable from a gamepad alone (verified here
//   with a MOCKED navigator.getGamepads; real hardware stays
//   owner-gated — see MC9_MC136_137_EVIDENCE.md §6), with keyboard
//   parity for the same cursors.
// MC-137: investigate-only — pins the game facts the fixed-scalar
//   weaponValue misranks per class/build (Rogue crit dilution, Ranger
//   reach redundancy, class-blind lifesteal/thorns). No balance config
//   is touched by this harness or by the MC-136 work.
// Boots the REAL game script (src/ modules) in Node vm with a stubbed
// DOM/canvas/audio layer (loop2-gamepad-harness.cjs style) and a mocked
// gamepad. Usage: node mc9-mc136-137.cjs
// Exits 0 only if every check passes.

const fs = require('fs');
const vm = require('vm');

const path = require('path');
const { gameScript, gameHtml } = require('./load-game.cjs');
const html = gameHtml();
const script = gameScript();

const failures = [];
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};

// ---------- stub DOM (loop2 style, plus focus/click/input events) ----------
let documentStub = null; // assigned below; makeEl.focus() writes here
function makeEl(id) {
  const el = {
    id, textContent: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90, clientHeight: 90,
    tagName: 'DIV', type: '', value: '', min: '', max: '', step: '',
    _cls: new Set(), _handlers: {}, _innerHTML: '',
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
      toggle: (c, force) => {
        if (force === undefined) { if (el._cls.has(c)) el._cls.delete(c); else el._cls.add(c); }
        else if (force) el._cls.add(c); else el._cls.delete(c);
        return el._cls.has(c);
      },
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    removeEventListener: () => {},
    dispatchEvent: (ev) => {
      (el._handlers[ev.type] || []).forEach((fn) => fn(ev));
      return true;
    },
    focus: () => { if (documentStub) documentStub.activeElement = el; },
    click: () => { (el._handlers.click || []).forEach((fn) => fn()); },
    appendChild: (child) => { el.children.push(child); return child; },
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
    setAttribute: () => {},
  };
  Object.defineProperty(el, 'innerHTML', {
    get: () => el._innerHTML,
    set: (v) => { el._innerHTML = v; el.children = []; },
    configurable: true,
  });
  return el;
}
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
const elements = {};
['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
 'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
 'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
 'touch', 'pauseBtn', 'muteBtn',
 'merchantOverlay', 'merchantStock', 'merchantGold',
 'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
 'relicOfferOverlay', 'relicOfferIncoming', 'relicOfferList', 'relicOfferKeepBtn',
 'pauseOverlay', 'resumeBtn', 'suspendQuitBtn', 'quitMenuBtn',
 'quitConfirmRow', 'quitConfirmYes', 'quitConfirmNo',
 'inventoryOverlay', 'inventoryCloseBtn', 'inventoryBody',
 'tutorialOverlay', 'tutorialCloseBtn',
 'achievementsOverlay', 'achievementsCloseBtn',
 'statsOverlay', 'statsCloseBtn',
 'creditsOverlay', 'creditsCloseBtn',
 'classSelect', 'diffName', 'boonLine', 'seedInput', 'dailyBtn', 'continueBtn',
 'volMaster', 'volMasterOut', 'volMusic', 'volAmbience', 'volSfx',
 'a11yTextScale', 'a11yDarkness', 'a11yContrast',
 'a11yReducedMotion', 'a11yFlashing', 'a11yColorblind',
 'srAnnouncer', 'srAnnouncerAssertive'].forEach((id) => { elements[id] = makeEl(id); });
// buttons are BUTTONs; the seed box is a text input; sliders are ranges
['startBtn', 'againBtn', 'drinkBtn', 'pauseBtn', 'muteBtn',
 'merchantBuy0', 'merchantBuy1', 'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
 'relicOfferKeepBtn', 'resumeBtn', 'suspendQuitBtn', 'quitMenuBtn',
 'quitConfirmYes', 'quitConfirmNo', 'inventoryCloseBtn', 'tutorialCloseBtn',
 'achievementsCloseBtn', 'statsCloseBtn', 'creditsCloseBtn', 'dailyBtn',
 'continueBtn'].forEach((id) => { elements[id].tagName = 'BUTTON'; });
elements.seedInput.tagName = 'INPUT'; elements.seedInput.type = 'text';
['volMaster', 'volMusic', 'volAmbience', 'volSfx',
 'a11yTextScale', 'a11yDarkness', 'a11yContrast'].forEach((id) => {
  elements[id].tagName = 'INPUT'; elements[id].type = 'range';
  elements[id].min = '0'; elements[id].max = '100'; elements[id].step = '1'; elements[id].value = '80';
});
elements.volMaster.value = '80';
// start screen visible at boot, end screen + overlays hidden (real markup)
elements.endScreen._cls.add('hidden');
['merchantOverlay', 'relicOfferOverlay', 'pauseOverlay', 'inventoryOverlay',
 'tutorialOverlay', 'achievementsOverlay', 'statsOverlay', 'creditsOverlay',
 'quitConfirmRow', 'continueBtn'].forEach((id) => elements[id]._cls.add('hidden'));

const docHandlers = {};
documentStub = {
  getElementById: (id) => elements[id] || makeEl(id),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
  createElement: (tag) => {
    const el = makeEl('dyn');
    el.tagName = (tag || 'div').toUpperCase();
    return el;
  },
  title: 'Dungeon Crawler Demo',
  activeElement: null,
};

// Mock gamepad: mutable from the test. buttons[] = {pressed}, axes = [x, y].
const mockPad = { connected: true, id: 'Mock Pad 360', buttons: [], axes: [0, 0] };
function setPad(buttons, axes) {
  mockPad.buttons = buttons;
  mockPad.axes = axes || [0, 0];
}
function padState() {
  return {
    connected: true, id: 'Mock Pad 360',
    buttons: mockPad.buttons.map((p) => ({ pressed: !!p })),
    axes: mockPad.axes.slice(),
  };
}
let getGamepadsImpl = () => [padState()];
const navigatorStub = { getGamepads: () => getGamepadsImpl() };

let rafCb = null;
const winHandlers = {};
const sandbox = {
  console,
  Math, JSON, parseInt, parseFloat, isNaN, isFinite,
  setTimeout, clearTimeout, setInterval, clearInterval,
  performance: { now: () => 0 },
  document: documentStub,
  navigator: navigatorStub,
  window: null, // set to sandbox itself below
  addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
  requestAnimationFrame: (cb) => { rafCb = cb; return 1; },
  cancelAnimationFrame: () => {},
  AudioContext: undefined,
  Event: function Event(type, opts) { this.type = type; this.bubbles = !!(opts && opts.bubbles); },
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox, { filename: 'index.html-game' });
const G = sandbox; // game globals live on the context

// helpers
let T = 1000; // mock poll clock (ms); advanced per poll so repeats behave
function keydown(key) {
  const ev = { key, preventDefault: () => {} };
  (docHandlers.keydown || []).forEach((fn) => fn(ev));
}
function padPoll() { T += 200; G.pollGamepad(T); }
function setButtons(map) {
  const arr = [];
  for (let i = 0; i < 17; i++) arr[i] = !!map[i];
  setPad(arr, mockPad.axes);
}
function pressPad(map) { setButtons(map); padPoll(); }
function releaseAll() { setButtons({}); padPoll(); }
function state() {
  return {
    state: G.gameState, floor: G.floorNum, hp: G.player.hp, maxhp: G.player.maxhp,
    x: G.player.x, y: G.player.y, kills: G.kills, gold: G.gold,
    potions: G.player.potions, turns: G.turnCount,
    weapon: G.WEAPONS[G.player.weaponIdx].name, atk: G.WEAPONS[G.player.weaponIdx].atk,
    enemies: G.enemies.length,
  };
}
const DPAD = { up: 12, down: 13, left: 14, right: 15 };
function dpad(dir) { pressPad({ [DPAD[dir]]: true }); releaseAll(); }
function padBtn(idx) { pressPad({ [idx]: true }); releaseAll(); }
function freeDir() {
  for (const [name, dx, dy] of [['right', 1, 0], ['left', -1, 0], ['down', 0, 1], ['up', 0, -1]]) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny) && !(G.stairs && G.stairs.x === nx && G.stairs.y === ny)) return { name, dx, dy };
  }
  return null;
}
function hidden(id) { return elements[id]._cls.has('hidden'); }
function stockText() { return elements.merchantStock.textContent || ''; }

// ============ 1. Boot state ============
check('boot state is start screen, Knight/Wanderer selected',
  G.gameState === 'start' && G.selectedClassId === 'knight' && G.difficultyId === 'wanderer',
  JSON.stringify({ state: G.gameState, cls: G.selectedClassId, diff: G.difficultyId }));
check('selection accessors exist (MC-136)',
  typeof G.getRelicOfferSelection === 'function' && typeof G.getMerchantSelection === 'function'
  && typeof G.cycleClass === 'function' && typeof G.getOpenScreenId === 'function');

// ============ 2. Start screen — gamepad class / difficulty / boon ============
dpad('right');
check('gamepad D-pad right cycles class knight -> rogue', G.selectedClassId === 'rogue', G.selectedClassId);
dpad('right');
check('gamepad D-pad right cycles class rogue -> acolyte', G.selectedClassId === 'acolyte', G.selectedClassId);
dpad('left');
check('gamepad D-pad left cycles class acolyte -> rogue', G.selectedClassId === 'rogue', G.selectedClassId);
dpad('left'); dpad('left');
check('gamepad D-pad left wraps knight -> ranger', G.selectedClassId === 'ranger', G.selectedClassId);
dpad('down');
check('gamepad D-pad down cycles difficulty wanderer -> nightmare',
  G.difficultyId === 'nightmare', G.difficultyId);
dpad('down');
check('gamepad D-pad down cycles difficulty nightmare -> delver',
  G.difficultyId === 'delver', G.difficultyId);
{
  // Y cycles the starting boon: no boons unlocked in a fresh profile,
  // so it stays "none" — but it must not throw or start the run.
  const before = G.selectedBoonId;
  padBtn(3);
  check('gamepad Y cycles boon without throwing or starting',
    G.gameState === 'start' && G.selectedBoonId === before,
    JSON.stringify({ state: G.gameState, boon: G.selectedBoonId }));
}

// ============ 3. Start screen — gamepad settings slider ============
{
  let inputFired = false;
  elements.volMaster.addEventListener('input', () => { inputFired = true; });
  elements.volMaster.focus();
  check('setup: slider focused', documentStub.activeElement === elements.volMaster);
  const clsBefore = G.selectedClassId;
  dpad('right');
  check('gamepad D-pad right on a focused slider raises its value 80 -> 81',
    elements.volMaster.value === '81', elements.volMaster.value);
  check('slider adjustment fires the input event the settings listen to', inputFired);
  check('slider adjustment does NOT cycle the class', G.selectedClassId === clsBefore, G.selectedClassId);
  dpad('left');
  check('gamepad D-pad left on a focused slider lowers its value 81 -> 80',
    elements.volMaster.value === '80', elements.volMaster.value);
  documentStub.activeElement = elements.game; // unfocus the slider for the keyboard checks
}

// ============ 4. Start screen — keyboard arrow parity ============
keydown('ArrowRight');
check('keyboard ArrowRight cycles class ranger -> knight (wrap)', G.selectedClassId === 'knight', G.selectedClassId);
keydown('ArrowDown');
check('keyboard ArrowDown cycles difficulty delver -> wanderer', G.difficultyId === 'wanderer', G.difficultyId);
keydown('ArrowLeft');
check('keyboard ArrowLeft cycles class knight -> ranger (wrap)', G.selectedClassId === 'ranger', G.selectedClassId);
keydown('ArrowRight'); // back to knight for the run
check('keyboard ArrowRight restores knight', G.selectedClassId === 'knight', G.selectedClassId);

// ============ 5. A starts; movement still works (regression) ============
padBtn(0);
check('A button starts the run', G.gameState === 'playing' && G.turnCount === 0, JSON.stringify(state()));
{
  const d = freeDir();
  check('setup: a free adjacent tile exists', !!d, d ? d.name : 'none');
  if (d) {
    const b = state();
    dpad(d.name);
    const a = state();
    check('D-pad ' + d.name + ' still moves exactly 1 tile, +1 turn (no regression)',
      a.x === b.x + d.dx && a.y === b.y + d.dy && a.turns === b.turns + 1,
      JSON.stringify({ before: b, after: a }));
  }
}

// ============ 6. Pause menu — gamepad nav, confirm dialog, resume ============
padBtn(9); // Start pauses mid-run
check('gamepad Start pauses mid-run (was a no-op before MC-136)',
  G.isPaused() === true && !hidden('pauseOverlay'), JSON.stringify({ paused: G.isPaused() }));
check('pause focuses Resume first', documentStub.activeElement === elements.resumeBtn);
dpad('down');
check('menu D-pad down moves focus Resume -> Suspend & Quit',
  documentStub.activeElement === elements.suspendQuitBtn);
dpad('down');
check('menu D-pad down moves focus Suspend & Quit -> Quit to Menu',
  documentStub.activeElement === elements.quitMenuBtn);
padBtn(0); // A activates Quit to Menu -> inline confirmation row
check('menu A activates Quit to Menu: confirmation row appears',
  !hidden('quitConfirmRow') && documentStub.activeElement === elements.quitConfirmYes,
  JSON.stringify({ rowHidden: hidden('quitConfirmRow') }));
padBtn(1); // B cancels the confirmation
check('menu B cancels the quit confirmation (run is NOT quit)',
  hidden('quitConfirmRow') && G.isPaused() === true && G.gameState === 'playing',
  JSON.stringify({ rowHidden: hidden('quitConfirmRow'), paused: G.isPaused() }));
padBtn(1); // B resumes
check('menu B on pause resumes the game',
  G.isPaused() === false && hidden('pauseOverlay'), JSON.stringify({ paused: G.isPaused() }));

// ============ 7. Inventory — Back opens, B closes ============
padBtn(8); // Back opens the inventory
check('gamepad Back opens the inventory',
  G.isAnyScreenOpen() === true && !hidden('inventoryOverlay'),
  JSON.stringify({ anyOpen: G.isAnyScreenOpen() }));
check('inventory focuses its Close button', documentStub.activeElement === elements.inventoryCloseBtn);
padBtn(1); // B closes
check('menu B closes the inventory',
  G.isAnyScreenOpen() === false && hidden('inventoryOverlay'),
  JSON.stringify({ anyOpen: G.isAnyScreenOpen() }));
{
  // B while playing still drinks (unchanged behaviour, not a close).
  G.player.hp = 10; G.player.potions = 1; G.floats = [];
  const b = state();
  padBtn(1);
  const a = state();
  check('B while playing still drinks a potion (no behaviour change)',
    G.floats.some((f) => f.text === '+16') && a.potions === 0 && a.turns === b.turns + 1,
    JSON.stringify({ before: b, after: a }));
}

// ============ 8. Relic offer — gamepad chooses WHICH relic to replace ============
const EIGHT = ['heart-vessel', 'whetstone', 'vampiric-fang', 'lucky-coin',
  'swift-boots', 'thornmail', 'golden-chalice', 'alchemists-flask'];
G.player.relics = EIGHT.slice();
G.player.unidentifiedRelics = [];
{
  const off = G.offerRelic(G.player, 'sharp-edge', { source: 'elite' });
  check('setup: offer created at the 8-relic cap', off && off.pending === true
    && G.player.pendingRelicOffer && G.player.pendingRelicOffer.id === 'sharp-edge',
    JSON.stringify(off));
}
check('offer resets the cursor to Keep Build (-1)', G.getRelicOfferSelection() === -1);
check('offer marks Keep Build with the cursor',
  (elements.relicOfferKeepBtn.textContent || '').indexOf('▶') === 0,
  elements.relicOfferKeepBtn.textContent);
check('offer renders 8 replace buttons',
  elements.relicOfferList.children.length === 8,
  'children=' + elements.relicOfferList.children.length);
check('no replace button is marked while the cursor is on Keep',
  !elements.relicOfferList.children.some((c) => (c.textContent || '').indexOf('▶') === 0));
dpad('right');
check('offer D-pad right moves the cursor to relic 0', G.getRelicOfferSelection() === 0);
check('offer marks relic 0 with the cursor',
  (elements.relicOfferList.children[0].textContent || '').indexOf('▶') === 0,
  elements.relicOfferList.children[0].textContent);
padBtn(0); // A confirms: replace relic 0 (Heart Vessel) with Sharp Edge
check('offer A confirms the cursor: Heart Vessel replaced by Sharp Edge',
  !G.player.pendingRelicOffer && G.player.relics.indexOf('sharp-edge') !== -1
  && G.player.relics.indexOf('heart-vessel') === -1 && G.player.relics.length === 8,
  JSON.stringify(G.player.relics));
{
  // B rejects outright (the old A-only behaviour, now on B).
  const before = G.player.relics.slice();
  const off = G.offerRelic(G.player, 'giants-belt', { source: 'elite' });
  check('setup: second offer created', !!(off && off.pending));
  check('second offer resets the cursor to Keep', G.getRelicOfferSelection() === -1);
  padBtn(1); // B rejects
  check('offer B rejects: build untouched, offer gone',
    !G.player.pendingRelicOffer && JSON.stringify(G.player.relics) === JSON.stringify(before),
    JSON.stringify(G.player.relics));
}
{
  // Keyboard arrows + Enter: replace relic 1 (Whetstone) with Titan's Grip.
  const off = G.offerRelic(G.player, 'titan-grip', { source: 'elite' });
  check('setup: third offer created', !!(off && off.pending));
  keydown('ArrowRight'); keydown('ArrowRight');
  check('keyboard ArrowRight x2 moves the cursor to relic 1', G.getRelicOfferSelection() === 1);
  keydown('Enter');
  check('keyboard Enter confirms: Vampiric Fang (relic 1) replaced by Titan\'s Grip',
    !G.player.pendingRelicOffer && G.player.relics.indexOf('titan-grip') !== -1
    && G.player.relics.indexOf('vampiric-fang') === -1,
    JSON.stringify(G.player.relics));
}
{
  // Wrap-around: Left from Keep lands on the last relic; Right returns to Keep.
  const before = G.player.relics.slice();
  const off = G.offerRelic(G.player, 'bears-endurance', { source: 'elite' });
  check('setup: fourth offer created', !!(off && off.pending));
  keydown('ArrowLeft');
  check('offer cursor wraps left from Keep to relic 7', G.getRelicOfferSelection() === 7);
  keydown('ArrowRight');
  check('offer cursor wraps right from relic 7 back to Keep', G.getRelicOfferSelection() === -1);
  keydown('Enter'); // Enter on Keep rejects
  check('keyboard Enter on Keep rejects: build untouched',
    !G.player.pendingRelicOffer && JSON.stringify(G.player.relics) === JSON.stringify(before),
    JSON.stringify(G.player.relics));
}

// ============ 9. Merchant — gamepad buys, re-rolls, leaves ============
{
  // Place a merchant adjacent to the hero (floor-1 test setup).
  let spot = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = G.player.x + dx, ny = G.player.y + dy;
    if (G.isFloor(nx, ny) && !G.enemyAt(nx, ny)) { spot = { x: nx, y: ny }; break; }
  }
  check('setup: a free adjacent tile exists for the merchant', !!spot, JSON.stringify(spot));
  G.gold = 1000;
  G.merchant = { x: spot.x, y: spot.y, stock: G.buildMerchantStock(3) };
  const opened = G.openMerchant();
  check('setup: merchant opens', opened === true && G.merchantOpen === true);
}
check('merchant resets the buy cursor to slot 0', G.getMerchantSelection() === 0);
check('merchant marks slot 0 with the cursor',
  stockText().indexOf('▶ 1. Potion') !== -1, JSON.stringify(stockText().split('\n')[0]));
keydown('ArrowLeft');
check('merchant keyboard ArrowLeft wraps slot 0 -> slot 2', G.getMerchantSelection() === 2);
keydown('ArrowRight');
check('merchant keyboard ArrowRight wraps slot 2 -> slot 0', G.getMerchantSelection() === 0);
keydown('Enter'); // buy the potion in slot 0 (potions 0 -> 1: the only one was drunk in §7)
{
  const a = state();
  check('merchant keyboard Enter buys slot 0 (potion): +1 potion, -24 gold',
    a.potions === 1 && a.gold === 976, JSON.stringify(a));
}
dpad('right');
check('merchant gamepad D-pad right moves the cursor to slot 1', G.getMerchantSelection() === 1);
check('merchant marks slot 1 with the cursor',
  stockText().indexOf('▶ 2.') !== -1, JSON.stringify(stockText().split('\n')[1]));
{
  const weaponBefore = G.player.weaponIdx;
  const goldBefore = G.gold;
  padBtn(0); // A buys the weapon in slot 1 (next utility rung: Chipped Dagger)
  const a = state();
  check('merchant gamepad A buys slot 1 (weapon upgrade): weapon changes, gold drops',
    G.player.weaponIdx !== weaponBefore && G.player.weaponIdx === 1 && a.gold < goldBefore,
    JSON.stringify({ weaponBefore, weaponAfter: G.player.weaponIdx, goldBefore, goldAfter: a.gold }));
}
{
  const goldBefore = G.gold;
  padBtn(2); // X re-rolls (cost 10 + floorNum*2; the run is on floor 1 -> 12)
  check('merchant gamepad X re-rolls: 12 gold spent (floor 1)',
    G.gold === goldBefore - 12, JSON.stringify({ goldBefore, goldAfter: G.gold }));
}
padBtn(1); // B leaves
check('merchant gamepad B closes the merchant',
  G.merchantOpen === false && hidden('merchantOverlay'),
  JSON.stringify({ open: G.merchantOpen }));

// ============ 10. MC-137 — the facts behind the fixed-scalar misranking ============
check('weaponValue inversions still pinned (Hexed Halberd > Soulrender, Bane > Edge)',
  G.weaponValue(18) === 31.05 && G.weaponValue(19) === 30.8
  && G.weaponValue(20) === 34.5 && G.weaponValue(21) === 34.4,
  JSON.stringify([G.weaponValue(18), G.weaponValue(19), G.weaponValue(20), G.weaponValue(21)]));
{
  // Rogue crit dilution: the weapon's +10% crit is worth less on a
  // Rogue (20% base crit) than the scalar's flat +10% of atk assumes.
  const rogueCrit = G.getCritChance({ weaponIdx: 1, critChance: 0, classCritBonus: 0.20,
    dodgeChance: 0, lifesteal: 0, thorns: 0, bonusAtk: 0, classAtkBonus: 0 });
  const knightCrit = G.getCritChance({ weaponIdx: 1, critChance: 0, classCritBonus: 0,
    dodgeChance: 0, lifesteal: 0, thorns: 0, bonusAtk: 0, classAtkBonus: 0 });
  const rogueMarginal = (1 + rogueCrit) / (1 + 0.20) - 1; // +8.33% expected damage
  const knightMarginal = (1 + knightCrit) / 1 - 1; // +10% expected damage
  check('MC-137 Rogue crit: Chipped Dagger gives 30% total crit (20% class + 10% weapon)',
    Math.abs(rogueCrit - 0.30) < 1e-9, 'rogueCrit=' + rogueCrit);
  check('MC-137 Rogue crit marginal is +8.33%, not the scalar +10%',
    Math.abs(rogueMarginal - 1 / 12) < 1e-9 && Math.abs(knightMarginal - 0.10) < 1e-9,
    JSON.stringify({ rogueMarginal, knightMarginal }));
}
{
  // Ranger reach redundancy, proven functionally with a playerAttack
  // spy: the Ranger's innate 2-tile shot (with its -1 penalty) fires
  // BEFORE the reach-weapon strike in tryAttack, so a reach weapon's
  // strike is unreachable for a Ranger — while a Knight's identical
  // reach strike fires at full damage (no dmgOverride).
  function placeTwoTileTarget() {
    // Teleport the hero to a spot with a clear 2-tile line to the right.
    for (let y = 1; y < 25; y++) {
      for (let x = 1; x < 25; x++) {
        if (G.isFloor(x, y) && G.isFloor(x + 1, y) && G.isFloor(x + 2, y)
          && !G.enemyAt(x + 1, y) && !G.enemyAt(x + 2, y)
          && !(G.stairs && G.stairs.x === x + 2 && G.stairs.y === x + 2)) {
          G.player.x = x; G.player.y = y;
          G.enemies = [{ x: x + 2, y, hp: 500, maxhp: 500, armor: 0, name: 'Test Skeleton', flash: 0 }];
          return true;
        }
      }
    }
    return false;
  }
  const origPA = G.playerAttack;
  let seenOverride = 'unset';
  G.playerAttack = function (e, d) { seenOverride = d; return origPA(e, d); };
  let placed = placeTwoTileTarget();
  check('MC-137 setup: 2-tile target placed', placed);
  if (placed) {
    G.player.classId = 'ranger';
    G.player.weaponIdx = 5; // Hunter's Bow (reach)
    seenOverride = 'unset';
    G.tryAttack(1, 0);
    check('MC-137 Ranger + reach bow: innate shot fires (dmgOverride set, -1 penalty path)',
      typeof seenOverride === 'number',
      'dmgOverride=' + JSON.stringify(seenOverride));
    check('MC-137 Ranger + reach bow: the shot still damages the 2-tile target',
      G.enemies[0].hp < 500, 'enemyHp=' + G.enemies[0].hp);
    // Same weapon, same geometry, Knight: the reach strike fires instead.
    placed = placeTwoTileTarget();
    G.player.classId = 'knight';
    G.player.weaponIdx = 5; // Hunter's Bow (reach)
    seenOverride = 'unset';
    G.tryAttack(1, 0);
    check('MC-137 Knight + reach bow: reach strike fires at full damage (no dmgOverride)',
      seenOverride === undefined,
      'dmgOverride=' + JSON.stringify(seenOverride));
    check('MC-137 Knight + reach bow: the strike damages the 2-tile target',
      G.enemies[0].hp < 500, 'enemyHp=' + G.enemies[0].hp);
  }
  G.playerAttack = origPA;
  G.player.classId = 'knight';
  G.player.weaponIdx = 1;
}
check('MC-137 class passives pinned (Ranger range 2 / -1, Rogue 10% dodge, Acolyte +4 heal/kill)',
  G.classAttackRange('ranger') === 2 && G.classRangedPenalty('ranger') === 1
  && G.classDodgeChance('rogue') === 0.10 && G.classHealOnKill('acolyte') === 4,
  JSON.stringify([G.classAttackRange('ranger'), G.classRangedPenalty('ranger'),
    G.classDodgeChance('rogue'), G.classHealOnKill('acolyte')]));
{
  // Lifesteal / thorns are class-blind in the getters — the scalar
  // prices them identically for every class and build.
  const ls = G.getLifesteal({ weaponIdx: 6, critChance: 0, classCritBonus: 0,
    dodgeChance: 0, lifesteal: 0, thorns: 0, bonusAtk: 0, classAtkBonus: 0 });
  const th = G.getThorns({ weaponIdx: 2, critChance: 0, classCritBonus: 0,
    dodgeChance: 0, lifesteal: 0, thorns: 0, bonusAtk: 0, classAtkBonus: 0 });
  check('MC-137 Vampire Fang lifesteal is +0.15 for any class (scalar is class-blind)',
    ls === 0.15, 'lifesteal=' + ls);
  check('MC-137 Oak Club thorns is +2 for any class (scalar is class-blind)',
    th === 2, 'thorns=' + th);
}

// ============ 11. No balance/difficulty change (spot constants) ============
check('balance constants (24 weapons atk 4..36, base heal 16, floors 25)',
  G.WEAPONS.length === 24 && G.WEAPONS[0].atk === 4 && G.WEAPONS[23].atk === 36 && G.LAST_FLOOR === 25);
check('hint lines document the new gamepad map',
  html.includes('on a relic offer D-pad chooses the relic, A confirms, B keeps your build')
  && html.includes('at the merchant D-pad chooses the ware, A buys, X re-rolls, B leaves')
  && html.includes('in menus D-pad up/down moves between buttons, A activates, B closes'));

// ============ 12. No pad / no API never throws (regression) ============
getGamepadsImpl = () => [];
check('empty getGamepads[] polls without throwing', (() => { try { padPoll(); return true; } catch (e) { return false; } })());
G.navigator.getGamepads = undefined;
check('missing getGamepads polls without throwing', (() => { try { padPoll(); return true; } catch (e) { return false; } })());

console.log(failures.length ? '\nHARNESS FAILURES: ' + failures.join(', ') : '\nALL HARNESS CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
