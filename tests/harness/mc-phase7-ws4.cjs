'use strict';
// THE MOSSY CRYPT — WS-4 (Phase 7) harness: accessibility settings +
// announce().
//
// Proves, in the vm-loaded game script (load-game.cjs, as Phases 3–6
// did) with src/presentation/a11y.js appended by EXPLICIT path (NOT
// via load-order.json — load-order and the index.html script tags are
// integration-only, coordinator-owned; this harness must not touch
// them), with a minimal stub DOM modeled on mc-phase6-ws4.cjs:
//   A. persistence.js settings.a11y: defaults in defaultMeta (meta
//      version stays 1), per-field sanitise/clamp of out-of-range /
//      NaN / mistyped values, missing / non-object a11y falls back
//      to defaults, round-trip across a re-boot with the rest of meta
//      intact, corrupted-meta fallback.
//   B. a11y.js get/set/apply/reset: clone semantics, clamp on set,
//      persist round-trip, reset restores defaults, rejects
//      non-object patches, never throws without persistence.
//   C. applyA11ySettings(): publishes window.__a11y (the
//      renderer-readable global), toggles body.a11y-high-contrast at
//      contrast >= 1.5, scales #hud/#log font sizes by textScale,
//      un-hides the colourblind HUD labels exactly when colorblind is
//      on, never throws without document.body.
//   D. renderer.js honours the applied settings through _a11yProbe:
//      defaults = today's values when a11y.js is absent (no
//      window.__a11y); darkness changes the torch alpha; reducedMotion
//      fixes the flick at its mean (0.125) and kills the float rise
//      (draw-position proof); flashing:false skips the hit-flash draw
//      (player AND enemy); colorblind draws one marker per live
//      trap/shrine/fountain and none when off or when the feature is
//      spent/untriggered.
//   E. announce(): writes to #srAnnouncer (polite) /
//      #srAnnouncerAssertive (assertive), rejects bad input, returns
//      false (never throws) when the region is absent; showEnd
//      announces death/win (assertive) and achievement unlocks
//      (polite); boss-floor entry is announced exactly once per entry
//      from updateHUD.
//   F. Settings UI: markup present in app/index.html (#a11ySettings
//      with three sliders + three checkboxes, both live regions, HUD
//      colourblind labels, contrast + sr-only CSS); slider input
//      applies live + persists; checkbox change applies + persists;
//      syncA11ySettingsUI() reflects stored settings; guarded no-op
//      when the markup is absent.
//   G. Source invariants: load-order.json untouched (37 modules,
//      version 1, no a11y.js entry), index.html script tags untouched
//      (no a11y.js tag), persistence.js keeps meta version 1 and the
//      audio shape, loseGame/winGame and logMsg untouched, no
//      screen-shake setting anywhere, no innerHTML in the new code.
//
// Usage: node tests/harness/mc-phase7-ws4.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const html = gameHtml();
// a11y.js is loaded by explicit path (integration-only load-order is
// NOT modified by this workstream).
const script = gameScript()
  + '\n// ---- src/presentation/a11y.js (explicit, WS-4) ----\n'
  + read('src/presentation/a11y.js');

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Stub DOM (modeled on mc-phase6-ws4.cjs, extended with
// the a11y ids, document.body, and the announcer regions) ----------
function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', value: '', type: '', style: {},
    children: [], _attrs: {}, _cls: new Set(), _handlers: {},
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    removeEventListener: () => {},
    setAttribute: (k, v) => { el._attrs[k] = String(v); },
    getAttribute: (k) => (k in el._attrs ? el._attrs[k] : null),
    querySelector: () => null,
    focus: () => {},
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
  };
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

// opts: { store: Map (shared localStorage backing),
//         noBody: bool (document.body undefined),
//         nullIds: string[] (getElementById -> null) }
function boot(opts) {
  opts = opts || {};
  const store = opts.store || new Map();
  const nullIds = new Set(opts.nullIds || []);
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'buildSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'consBombLabel', 'consBandageLabel', 'consSmokeLabel',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'seedInput', 'dailyBtn', 'dailyInfo', 'boonLine', 'objectiveLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine',
    'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
    'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut',
    'a11ySettings', 'a11yTextScale', 'a11yDarkness', 'a11yContrast',
    'a11yReducedMotion', 'a11yFlashing', 'a11yColorblind',
    'a11yTextScaleOut', 'a11yDarknessOut', 'a11yContrastOut',
    'srAnnouncer', 'srAnnouncerAssertive'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  // Sliders start at the HTML defaults.
  elements.volMaster.value = '80'; elements.volMusic.value = '70';
  elements.volAmbience.value = '60'; elements.volSfx.value = '90';
  elements.a11yTextScale.value = '100'; elements.a11yTextScale.type = 'range';
  elements.a11yDarkness.value = '60'; elements.a11yDarkness.type = 'range';
  elements.a11yContrast.value = '100'; elements.a11yContrast.type = 'range';
  elements.a11yTextScale.setAttribute('aria-valuetext', '100%');
  elements.a11yDarkness.setAttribute('aria-valuetext', '60%');
  elements.a11yContrast.setAttribute('aria-valuetext', '100%');
  elements.a11yTextScaleOut.textContent = '100%';
  elements.a11yDarknessOut.textContent = '60%';
  elements.a11yContrastOut.textContent = '100%';
  elements.a11yReducedMotion.checked = false;
  elements.a11yFlashing.checked = true;
  elements.a11yColorblind.checked = false;
  elements.consBombLabel.hidden = true;
  elements.consBandageLabel.hidden = true;
  elements.consSmokeLabel.hidden = true;

  const docHandlers = {};
  const winHandlers = {};
  const bodyEl = opts.noBody ? undefined : makeEl('body', opts);
  const documentStub = {
    getElementById: (id) => {
      if (nullIds.has(id)) return null;
      return elements[id] || makeEl(id, opts);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
    body: bodyEl,
  };
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase7-ws4' });
  return { G: sandbox, elements, docHandlers, winHandlers, store, documentStub, bodyEl };
}

function fireEl(el, type) {
  (el._handlers[type] || []).forEach((fn) => fn({ target: el }));
}

const DEFAULT_A11Y = { textScale: 1, darkness: 0.6, contrast: 1, reducedMotion: false, flashing: true, colorblind: false };

// ---------- A. persistence: settings.a11y ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  check('A1 getA11ySettings() returns the frozen defaults on empty storage',
    eq(G.getA11ySettings(), DEFAULT_A11Y), JSON.stringify(G.getA11ySettings()));
  check('A2 defaultMeta() carries settings.a11y defaults, version stays 1',
    G.defaultMeta().version === 1 && eq(G.defaultMeta().settings.a11y, DEFAULT_A11Y));
  check('A3 defaultA11y() (persistence.js) matches the frozen defaults',
    eq(G.defaultA11y(), DEFAULT_A11Y));

  // Sanitiser: out-of-range / NaN / mistyped fields fall back per-field.
  const store = new Map();
  store.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1,
    settings: { sound: true, audio: { master: 0.5, music: 0.5, ambience: 0.5, sfx: 0.5, muted: false },
      a11y: { textScale: 2.5, darkness: -1, contrast: 'high', reducedMotion: 'yes', flashing: 0, colorblind: 1 } },
  }));
  const m = boot({ store }).G.loadMeta();
  check('A4 _sanitizeMeta clamps/falls back per-field on bad a11y values',
    m.settings.a11y.textScale === 1.5 && m.settings.a11y.darkness === 0
    && m.settings.a11y.contrast === 1 && m.settings.a11y.reducedMotion === false
    && m.settings.a11y.flashing === true && m.settings.a11y.colorblind === false,
    JSON.stringify(m.settings.a11y));
  check('A5 audio sanitise is untouched by the a11y edit (levels survive)',
    m.settings.audio.master === 0.5 && m.settings.audio.muted === false);

  const store2 = new Map();
  store2.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1,
    settings: { sound: true, a11y: { textScale: NaN, darkness: 0.9, contrast: 0.1 } },
  }));
  const m2 = boot({ store: store2 }).G.loadMeta();
  check('A6 NaN textScale falls back, darkness 0.9 and contrast 0.1 clamp to the range ends',
    m2.settings.a11y.textScale === 1 && m2.settings.a11y.darkness === 0.9
    && m2.settings.a11y.contrast === 0.5 && m2.settings.a11y.flashing === true,
    JSON.stringify(m2.settings.a11y));

  const store3 = new Map();
  store3.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1, settings: { sound: true, a11y: 'none' },
  }));
  const m3 = boot({ store: store3 }).G.loadMeta();
  check('A7 non-object a11y falls back to the full defaults',
    eq(m3.settings.a11y, DEFAULT_A11Y));

  const store4 = new Map();
  store4.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1, settings: { sound: true },
  }));
  const m4 = boot({ store: store4 }).G.loadMeta();
  check('A8 missing a11y falls back to the full defaults',
    eq(m4.settings.a11y, DEFAULT_A11Y));

  // Corrupted meta falls back to a11y defaults, never throws.
  const store5 = new Map();
  store5.set('mossy-crypt-meta-v1', '{{{not json');
  let m5 = null, threw = false;
  try { m5 = boot({ store: store5 }).G.loadMeta(); } catch (e) { threw = true; }
  check('A9 corrupted meta JSON falls back to a11y defaults, never throws',
    !threw && m5 && eq(m5.settings.a11y, DEFAULT_A11Y));
})();

// Round-trip: all six fields + the rest of meta survive a re-boot.
(function () {
  const store = new Map();
  const ctx1 = boot({ store });
  ctx1.G.setA11ySettings({ textScale: 1.25, darkness: 0.3, contrast: 1.75,
    reducedMotion: true, flashing: false, colorblind: true });
  const m = ctx1.G.loadMeta();
  m.achievements = ['first-blood'];
  m.totals.totalKills = 42; m.totals.totalRuns = 3; m.totals.bestFloor = 7;
  m.settings.audio = { master: 0.5, music: 0.25, ambience: 1, sfx: 0, muted: true };
  ctx1.G.saveMeta(m);
  const ctx2 = boot({ store });
  const m2 = ctx2.G.loadMeta();
  check('A10 round-trip: all six a11y fields survive a full re-boot',
    eq(ctx2.G.getA11ySettings(), { textScale: 1.25, darkness: 0.3, contrast: 1.75,
      reducedMotion: true, flashing: false, colorblind: true }),
    JSON.stringify(ctx2.G.getA11ySettings()));
  check('A11 round-trip: audio / achievements / totals survive alongside a11y',
    m2.settings.audio.master === 0.5 && m2.settings.audio.muted === true
    && m2.achievements[0] === 'first-blood' && m2.totals.totalKills === 42
    && m2.totals.bestFloor === 7);
})();

// ---------- B. a11y.js get/set/reset ----------
(function () {
  const ctx = boot();
  const G = ctx.G;

  const ret = G.setA11ySettings({ textScale: 9, darkness: -0.5, contrast: 0, reducedMotion: 'yes', flashing: 'no', colorblind: 1 });
  check('B1 setA11ySettings clamps out-of-range values, ignores mistyped booleans',
    ret && ret !== false && eq(ret, { textScale: 1.5, darkness: 0, contrast: 0.5,
      reducedMotion: false, flashing: true, colorblind: false }),
    JSON.stringify(ret));
  check('B2 clamped values are what getA11ySettings() reports afterwards',
    eq(G.getA11ySettings(), { textScale: 1.5, darkness: 0, contrast: 0.5,
      reducedMotion: false, flashing: true, colorblind: false }));
  G.setA11ySettings({ textScale: Infinity });
  check('B3 Infinity textScale clamps to 1.5', G.getA11ySettings().textScale === 1.5);
  check('B4 setA11ySettings rejects a non-object patch with false',
    G.setA11ySettings(null) === false && G.setA11ySettings('big') === false
    && G.setA11ySettings([1]) === false);
  const noChange = G.setA11ySettings({});
  check('B5 setA11ySettings({}) returns the current stored settings unchanged',
    noChange && noChange !== false && eq(noChange, G.getA11ySettings()));
  check('B6 setA11ySettings ignores unknown keys',
    G.setA11ySettings({ shake: true, foo: 1 }) && G.getA11ySettings().shake === undefined
    && !('shake' in G.getA11ySettings()));

  const clone = G.getA11ySettings();
  clone.textScale = 0.75; clone.flashing = false;
  check('B7 getA11ySettings() returns a clone (mutating it does not mutate stored meta)',
    G.getA11ySettings().textScale === 1.5 && G.getA11ySettings().flashing === true);

  const reset = G.resetA11ySettings();
  check('B8 resetA11ySettings() restores the frozen defaults and persists them',
    reset && eq(reset, DEFAULT_A11Y) && eq(G.getA11ySettings(), DEFAULT_A11Y));

  let threw = false;
  try {
    G.getA11ySettings(); G.setA11ySettings({ darkness: 0.2 });
    G.applyA11ySettings(); G.resetA11ySettings();
  } catch (e) { threw = true; }
  check('B9 the a11y API never throws in normal use', !threw);
})();

// ---------- C. applyA11ySettings(): window.__a11y + DOM ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;

  const applied = G.applyA11ySettings({ textScale: 1.25, darkness: 0.3, contrast: 2,
    reducedMotion: true, flashing: false, colorblind: true });
  check('C1 applyA11ySettings returns the applied settings',
    applied && eq(applied, { textScale: 1.25, darkness: 0.3, contrast: 2,
      reducedMotion: true, flashing: false, colorblind: true }));
  check('C2 window.__a11y is published (the renderer-readable global)',
    G.window.__a11y && eq(G.window.__a11y, { textScale: 1.25, darkness: 0.3, contrast: 2,
      reducedMotion: true, flashing: false, colorblind: true }),
    JSON.stringify(G.window.__a11y));
  check('C3 contrast 2 adds body.a11y-high-contrast',
    ctx.bodyEl.classList.contains('a11y-high-contrast'));
  check('C4 textScale 1.25 scales #hud (15px) and #log (14px) font sizes',
    el.hud.style.fontSize === '18.75px' && el.log.style.fontSize === '17.5px',
    'hud=' + el.hud.style.fontSize + ' log=' + el.log.style.fontSize);
  check('C5 colorblind un-hides all three HUD status labels',
    el.consBombLabel.hidden === false && el.consBandageLabel.hidden === false
    && el.consSmokeLabel.hidden === false);

  G.applyA11ySettings({ contrast: 1.4 });
  check('C6 contrast 1.4 (below the 1.5 threshold) removes the high-contrast class',
    !ctx.bodyEl.classList.contains('a11y-high-contrast'));
  G.applyA11ySettings({ contrast: 1.5 });
  check('C7 contrast exactly 1.5 turns the high-contrast class on',
    ctx.bodyEl.classList.contains('a11y-high-contrast'));
  G.applyA11ySettings({ contrast: 1 });
  check('C8 contrast 1 removes the class again', !ctx.bodyEl.classList.contains('a11y-high-contrast'));

  G.applyA11ySettings({ colorblind: false });
  check('C9 colorblind off re-hides the HUD labels',
    el.consBombLabel.hidden === true && el.consBandageLabel.hidden === true
    && el.consSmokeLabel.hidden === true);
  G.applyA11ySettings({ textScale: 1 });
  check('C10 textScale 1 restores the base HUD/log sizes',
    el.hud.style.fontSize === '15px' && el.log.style.fontSize === '14px');

  // Stored settings are applied when no argument is given.
  G.setA11ySettings({ darkness: 0.45 });
  G.applyA11ySettings();
  check('C11 applyA11ySettings() with no argument applies the stored settings',
    G.window.__a11y.darkness === 0.45);

  // No document.body: never throws.
  const ctxNoBody = boot({ noBody: true });
  let threw = false;
  try { ctxNoBody.G.applyA11ySettings({ contrast: 2, textScale: 1.5, colorblind: true }); } catch (e) { threw = true; }
  check('C12 applyA11ySettings never throws when document.body is absent',
    !threw && ctxNoBody.G.window.__a11y && ctxNoBody.G.window.__a11y.contrast === 2);
})();

// ---------- D. renderer honours the applied settings ----------
(function () {
  const ctx = boot();
  const G = ctx.G;

  // D0: a11y.js absent == no window.__a11y -> today's values.
  delete G.__a11y;
  G.draw(1000);
  check('D0 no window.__a11y (a11y.js absent): torch alpha is today\'s 0.60',
    G._a11yProbe.torchAlpha === 0.6, 'torchAlpha=' + G._a11yProbe.torchAlpha);
  check('D0b no window.__a11y: float rise is today\'s 1.1',
    G._a11yProbe.floatRise === 1.1);
  check('D0c no window.__a11y: no flash drawn, no markers (nothing flashing / nothing colourblind)',
    G._a11yProbe.flashDrawn === false && G._a11yProbe.markers === 0);

  // D1: darkness changes the torch alpha actually used.
  G.setA11ySettings({ darkness: 0.3 });
  G.applyA11ySettings();
  G.draw(1000);
  check('D1 darkness 0.3 -> torch alpha 0.3 on the next frame',
    G._a11yProbe.torchAlpha === 0.3, 'torchAlpha=' + G._a11yProbe.torchAlpha);
  G.setA11ySettings({ darkness: 0 });
  G.applyA11ySettings();
  G.draw(1000);
  check('D1b darkness 0 -> torch alpha 0 (no darkness at all)',
    G._a11yProbe.torchAlpha === 0);

  // D2: reducedMotion fixes the flick at its mean and kills float rise.
  G.setA11ySettings({ darkness: 0.6, reducedMotion: true });
  G.applyA11ySettings();
  G.draw(1000);
  const flickA = G._a11yProbe.flick;
  G.draw(2000);
  const flickB = G._a11yProbe.flick;
  check('D2 reducedMotion: flick is fixed at its mean 0.125 at two timestamps',
    flickA === 0.125 && flickB === 0.125, 'flickA=' + flickA + ' flickB=' + flickB);
  G.floats = [{ x: 5, y: 5, life: 0.5, text: '-3', color: '#ffffff' }];
  G.draw(1000);
  const yStill = G._a11yProbe.floatY;
  check('D2b reducedMotion: float rise factor is 0 (fade only)',
    G._a11yProbe.floatRise === 0, 'floatRise=' + G._a11yProbe.floatRise);
  G.setA11ySettings({ reducedMotion: false });
  G.applyA11ySettings();
  G.floats = [{ x: 5, y: 5, life: 0.5, text: '-3', color: '#ffffff' }];
  G.draw(1000);
  const yRising = G._a11yProbe.floatY;
  check('D2c reducedMotion off: float rise factor is back to 1.1',
    G._a11yProbe.floatRise === 1.1);
  check('D2d draw-position proof: the rising float sits (1-life)*tile*1.1 higher than the still one',
    yStill !== null && yRising !== null
    && Math.abs((yStill - yRising) - 0.5 * G.tile * 1.1) < 0.001,
    'yStill=' + yStill + ' yRising=' + yRising + ' tile=' + G.tile);
  G.setA11ySettings({ reducedMotion: false });
  G.applyA11ySettings();
  G.draw(1000);
  check('D2e reducedMotion off: flick is a live (finite, in-range) value again',
    isFinite(G._a11yProbe.flick) && G._a11yProbe.flick >= -1.05 && G._a11yProbe.flick <= 1.05,
    'flick=' + G._a11yProbe.flick);

  // D3: flashing:false skips the hit-flash draw (player AND enemy).
  G.setA11ySettings({ flashing: true });
  G.applyA11ySettings();
  G.player.flash = 1;
  if (G.enemies && G.enemies.length) G.enemies[0].flash = 1;
  G.draw(1000);
  check('D3 flashing on: a live hit flash is drawn',
    G._a11yProbe.flashDrawn === true);
  G.setA11ySettings({ flashing: false });
  G.applyA11ySettings();
  G.player.flash = 1;
  if (G.enemies && G.enemies.length) G.enemies[0].flash = 1;
  G.draw(1000);
  check('D3b flashing off: no hit flash is drawn for player or enemy',
    G._a11yProbe.flashDrawn === false);
  check('D3c flashing off: the flash value still decays (no stale replay on re-enable)',
    G.player.flash < 1, 'player.flash=' + G.player.flash);
  G.setA11ySettings({ flashing: true });
  G.applyA11ySettings();

  // D4: colorblind markers — one per live trap/shrine/fountain.
  G.traps = [{ x: 5, y: 5, triggered: true, kind: 'spike' }];
  G.shrines = [{ x: 6, y: 5, spent: false, shrineId: 'ember-shrine' }];
  G.fountains = [{ x: 7, y: 5, used: false }];
  G.setA11ySettings({ colorblind: true });
  G.applyA11ySettings();
  G.draw(1000);
  check('D4 colorblind on: one marker per live trap + shrine + fountain (3)',
    G._a11yProbe.markers === 3, 'markers=' + G._a11yProbe.markers);
  G.setA11ySettings({ colorblind: false });
  G.applyA11ySettings();
  G.draw(1000);
  check('D4b colorblind off: no markers drawn',
    G._a11yProbe.markers === 0);
  G.setA11ySettings({ colorblind: true });
  G.applyA11ySettings();
  G.traps = [{ x: 5, y: 5, triggered: false, kind: 'spike' }];
  G.shrines = [{ x: 6, y: 5, spent: true, shrineId: 'ember-shrine' }];
  G.fountains = [{ x: 7, y: 5, used: true }];
  G.draw(1000);
  check('D4c colorblind on but untriggered trap / spent shrine / dry fountain: no markers',
    G._a11yProbe.markers === 0);
  G.setA11ySettings({ colorblind: false });
  G.applyA11ySettings();
})();

// ---------- E. announce() ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;

  check('E0 announce() is exposed as a global',
    typeof G.announce === 'function');
  check('E1 announce("hello") writes to the polite region and returns true',
    G.announce('hello') === true && el.srAnnouncer.textContent === 'hello');
  check('E2 announce(msg, "assertive") writes to the assertive region only',
    G.announce('urgent', 'assertive') === true
    && el.srAnnouncerAssertive.textContent === 'urgent'
    && el.srAnnouncer.textContent === 'hello');
  check('E3 announce rejects empty / non-string messages with false',
    G.announce('') === false && G.announce(42) === false && G.announce(null) === false);
  check('E4 announce("x", "polite") writes to the polite region',
    G.announce('polite one', 'polite') === true && el.srAnnouncer.textContent === 'polite one');

  // Missing region: false, never throws.
  const ctxNoRegion = boot({ nullIds: ['srAnnouncer', 'srAnnouncerAssertive'] });
  let threw = false, r1 = null, r2 = null;
  try {
    r1 = ctxNoRegion.G.announce('hello');
    r2 = ctxNoRegion.G.announce('urgent', 'assertive');
  } catch (e) { threw = true; }
  check('E5 announce returns false (never throws) when the live region is absent',
    !threw && r1 === false && r2 === false);

  // Death / win via showEnd.
  G.showEnd(false, 'You Died', 'The Bone King\'s crypt claims another knight.');
  check('E6 showEnd(false) announces death assertively',
    el.srAnnouncerAssertive.textContent === 'You Died. The Bone King\'s crypt claims another knight.',
    JSON.stringify(el.srAnnouncerAssertive.textContent));
  G.showEnd(true, 'Victory!', 'The Crypt Sovereign is defeated and the crypt\'s gold is yours.');
  check('E7 showEnd(true) announces the win assertively',
    el.srAnnouncerAssertive.textContent === 'Victory! The Crypt Sovereign is defeated and the crypt\'s gold is yours.',
    JSON.stringify(el.srAnnouncerAssertive.textContent));

  // Achievement unlocks via the showEnd newAchievementsLine block.
  G.lastNewAchievements = ['first-blood'];
  G.showEnd(false, 'You Died', 'The crypt keeps its secrets.');
  check('E8 showEnd with a new achievement announces the unlock (polite)',
    el.srAnnouncer.textContent === 'Achievement unlocked: First Blood',
    JSON.stringify(el.srAnnouncer.textContent));
  check('E8b the end screen still renders the unlock line',
    el.newAchievementsLine.textContent === 'Unlocked: First Blood');

  // Boss-floor entry via updateHUD (once per entry).
  G.floorNum = 5;
  G.updateHUD();
  check('E9 entering floor 5 announces the boss floor assertively',
    el.srAnnouncerAssertive.textContent.indexOf('Boss floor.') === 0
    && el.srAnnouncerAssertive.textContent.indexOf('Bone King') !== -1,
    JSON.stringify(el.srAnnouncerAssertive.textContent));
  const bossMsg = el.srAnnouncerAssertive.textContent;
  G.updateHUD();
  check('E10 a second updateHUD on the same floor does NOT re-announce',
    el.srAnnouncerAssertive.textContent === bossMsg);
  G.floorNum = 6;
  G.updateHUD();
  check('E11 entering non-boss floor 6 does not announce',
    el.srAnnouncerAssertive.textContent === bossMsg);
  G.floorNum = 10;
  G.updateHUD();
  check('E12 entering boss floor 10 announces again',
    el.srAnnouncerAssertive.textContent.indexOf('Boss floor.') === 0
    && el.srAnnouncerAssertive.textContent !== bossMsg,
    JSON.stringify(el.srAnnouncerAssertive.textContent));
})();

// ---------- F. settings UI ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;

  check('F0 buildA11ySettings/syncA11ySettingsUI are exposed as globals',
    typeof G.buildA11ySettings === 'function' && typeof G.syncA11ySettingsUI === 'function');

  el.a11yTextScale.value = '125';
  fireEl(el.a11yTextScale, 'input');
  check('F1 text-size slider input applies live (window.__a11y) and persists',
    G.window.__a11y.textScale === 1.25 && G.getA11ySettings().textScale === 1.25);
  check('F2 text-size slider input updates aria-valuetext + output + HUD size',
    el.a11yTextScale.getAttribute('aria-valuetext') === '125%'
    && el.a11yTextScaleOut.textContent === '125%'
    && el.hud.style.fontSize === '18.75px');

  el.a11yDarkness.value = '30';
  fireEl(el.a11yDarkness, 'input');
  check('F3 darkness slider input persists and applies (torch alpha follows on draw)',
    G.getA11ySettings().darkness === 0.3 && G.window.__a11y.darkness === 0.3);
  G.draw(1000);
  check('F3b darkness slider input is what the renderer draws',
    G._a11yProbe.torchAlpha === 0.3);

  el.a11yContrast.value = '200';
  fireEl(el.a11yContrast, 'change');
  check('F4 contrast slider change persists (200 -> 2)',
    G.getA11ySettings().contrast === 2);
  check('F4b contrast 2 turns the high-contrast class on via the change handler',
    ctx.bodyEl.classList.contains('a11y-high-contrast'));

  el.a11yReducedMotion.checked = true;
  fireEl(el.a11yReducedMotion, 'change');
  check('F5 reduced-motion checkbox change persists + applies',
    G.getA11ySettings().reducedMotion === true && G.window.__a11y.reducedMotion === true);
  el.a11yFlashing.checked = false;
  fireEl(el.a11yFlashing, 'change');
  check('F6 flashing checkbox change persists + applies',
    G.getA11ySettings().flashing === false && G.window.__a11y.flashing === false);
  el.a11yColorblind.checked = true;
  fireEl(el.a11yColorblind, 'change');
  check('F7 colourblind checkbox change persists + applies + un-hides HUD labels',
    G.getA11ySettings().colorblind === true && G.window.__a11y.colorblind === true
    && el.consBombLabel.hidden === false);

  G.setA11ySettings({ textScale: 1.5, darkness: 0, contrast: 0.5, reducedMotion: false, flashing: true, colorblind: false });
  G.applyA11ySettings();
  G.syncA11ySettingsUI();
  check('F8 syncA11ySettingsUI reflects stored settings in sliders + checkboxes',
    el.a11yTextScale.value === '150' && el.a11yDarkness.value === '0' && el.a11yContrast.value === '50'
    && el.a11yTextScale.getAttribute('aria-valuetext') === '150%'
    && el.a11yDarknessOut.textContent === '0%' && el.a11yContrastOut.textContent === '50%'
    && el.a11yReducedMotion.checked === false && el.a11yFlashing.checked === true
    && el.a11yColorblind.checked === false,
    'text=' + el.a11yTextScale.value + ' dark=' + el.a11yDarkness.value + ' con=' + el.a11yContrast.value);

  // Guarded no-op when the markup is absent.
  const ctxNoMarkup = boot({
    nullIds: ['a11ySettings', 'a11yTextScale', 'a11yDarkness', 'a11yContrast',
      'a11yReducedMotion', 'a11yFlashing', 'a11yColorblind',
      'a11yTextScaleOut', 'a11yDarknessOut', 'a11yContrastOut'],
  });
  let threw = false;
  try {
    ctxNoMarkup.G.buildA11ySettings();
    ctxNoMarkup.G.syncA11ySettingsUI();
    ctxNoMarkup.G.applyA11ySettings();
  } catch (e) { threw = true; }
  check('F9 build/sync/applyA11ySettings are no-ops (never throw) when the markup is absent', !threw);
})();

// ---------- F-markup: app/index.html ----------
check('F10 #a11ySettings block exists on the start screen',
  html.indexOf('id="a11ySettings"') !== -1);
for (const [id, label, min, max, val] of [
  ['a11yTextScale', 'Text size', '75', '150', '100'],
  ['a11yDarkness', 'Darkness', '0', '90', '60'],
  ['a11yContrast', 'Contrast', '50', '200', '100'],
]) {
  check('F11 slider ' + id + ': range ' + min + '–' + max + ', labelled "' + label + '", default ' + val,
    html.indexOf('id="' + id + '"') !== -1
    && new RegExp('id="' + id + '"[^>]*type="range"').test(html)
    && html.indexOf('<label for="' + id + '">' + label + '</label>') !== -1
    && html.indexOf('min="' + min + '"') !== -1 && html.indexOf('max="' + max + '"') !== -1
    && new RegExp('id="' + id + '"[^>]*value="' + val + '"').test(html));
}
for (const [id, label, checked] of [
  ['a11yReducedMotion', 'Reduced motion', false],
  ['a11yFlashing', 'Flashing effects', true],
  ['a11yColorblind', 'Colourblind markers', false],
]) {
  check('F12 checkbox ' + id + ': labelled "' + label + '"' + (checked ? ', checked by default' : ''),
    html.indexOf('id="' + id + '"') !== -1
    && new RegExp('id="' + id + '"[^>]*type="checkbox"').test(html)
    && html.indexOf('<label for="' + id + '">' + label + '</label>') !== -1
    && (checked ? new RegExp('id="' + id + '"[^>]*checked').test(html) : true));
}
check('F13 both live regions exist with the right aria-live values',
  html.indexOf('id="srAnnouncer"') !== -1 && html.indexOf('aria-live="polite"') !== -1
  && html.indexOf('id="srAnnouncerAssertive"') !== -1 && html.indexOf('aria-live="assertive"') !== -1);
check('F14 #a11ySettings CSS + high-contrast CSS + .sr-only CSS present',
  html.indexOf('#a11ySettings') !== -1 && html.indexOf('#a11ySettings .arow') !== -1
  && html.indexOf('body.a11y-high-contrast') !== -1 && html.indexOf('.sr-only') !== -1);
check('F15 HUD colourblind labels present (hidden by default)',
  html.indexOf('id="consBombLabel"') !== -1 && html.indexOf('id="consBandageLabel"') !== -1
  && html.indexOf('id="consSmokeLabel"') !== -1
  && html.indexOf('id="consBombLabel" hidden') !== -1);
check('F16 no screen-shake control in the settings UI block',
  (function () {
    const start = html.indexOf('id="a11ySettings"');
    const end = html.indexOf('id="startBtn"');
    return start !== -1 && end !== -1
      && html.slice(start, end).toLowerCase().indexOf('shake') === -1;
  })());

// ---------- G. source invariants ----------
const ifaceSrc = read('src/presentation/interface.js');
const bootSrc = read('src/core/boot.js');
const persistSrc = read('src/platform/persistence.js');
const rendererSrc = read('src/presentation/renderer.js');
const a11ySrc = read('src/presentation/a11y.js');
check('G1 load-order.json untouched (37 modules, version 1, no a11y.js entry)',
  loadOrder().length === 37 && JSON.parse(read('src/load-order.json')).version === 1
  && loadOrder().indexOf('src/presentation/a11y.js') === -1);
check('G2 index.html script tags untouched (no a11y.js tag, still 37 scripts)',
  html.indexOf('a11y.js') === -1
  && (html.match(/<script src=/g) || []).length === 37);
check('G3 persistence.js keeps meta version 1, the audio shape, and the a11y shape',
  persistSrc.indexOf('version:1') !== -1
  && persistSrc.indexOf('audio:{ master:0.8, music:0.7, ambience:0.6, sfx:0.9, muted:false }') !== -1
  && persistSrc.indexOf('return { textScale:1, darkness:0.6, contrast:1, reducedMotion:false, flashing:true, colorblind:false };') !== -1
  && persistSrc.indexOf('a11y:defaultA11y()') !== -1
  && persistSrc.indexOf('defaultA11y') !== -1);
check('G4 loseGame/winGame untouched (original lines intact)',
  ifaceSrc.indexOf('sfx.death(); logMsg("You have fallen in the crypt…");') !== -1
  && ifaceSrc.indexOf('sfx.win(); logMsg("The Crypt Sovereign crumbles to dust. You win!");') !== -1);
check('G5 logMsg does not call announce (log lines are not double-announced)',
  (function () {
    const start = ifaceSrc.indexOf('function logMsg(msg){');
    const end = ifaceSrc.indexOf('}', ifaceSrc.indexOf('logEl.scrollTop = 0;', start));
    return start !== -1 && ifaceSrc.slice(start, end).indexOf('announce(') === -1;
  })());
check('G6 renderer reads window.__a11y with defaults, exposes _a11yProbe, keeps the flash draws',
  rendererSrc.indexOf('window.__a11y') !== -1 && rendererSrc.indexOf('_a11yProbe') !== -1
  && rendererSrc.indexOf('rgba(255,80,50,.55)') !== -1 && rendererSrc.indexOf('rgba(255,80,50,.5)') !== -1
  && rendererSrc.indexOf('"rgba(4,5,2,0.60)"') === -1);
check('G7 a11y.js defines the full API and documents window.__a11y; no innerHTML in the new code',
  a11ySrc.indexOf('function getA11ySettings') !== -1
  && a11ySrc.indexOf('function setA11ySettings') !== -1
  && a11ySrc.indexOf('function applyA11ySettings') !== -1
  && a11ySrc.indexOf('function resetA11ySettings') !== -1
  && a11ySrc.indexOf('function buildA11ySettings') !== -1
  && a11ySrc.indexOf('window.__a11y') !== -1
  && a11ySrc.indexOf('.innerHTML') === -1
  && (function () {
    const start = ifaceSrc.indexOf('function announce(');
    const end = ifaceSrc.indexOf('function logMsg(msg){', start);
    return start !== -1 && end !== -1 && ifaceSrc.slice(start, end).indexOf('.innerHTML') === -1;
  })());
check('G8 boot.js untouched by WS-4 (no a11y wiring added there)',
  bootSrc.indexOf('a11y') === -1 && bootSrc.indexOf('A11y') === -1);

// ---------- Summary ----------
console.log('\nmc-phase7-ws4: ' + passCount + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES: ' + failures.join(' | '));
  process.exit(1);
}
