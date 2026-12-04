'use strict';
// THE MOSSY CRYPT — WS-4 (Phase 6) harness: audio controls + persistence
// + focus behaviour.
//
// Proves, in the vm-loaded game script (load-game.cjs, as Phases 3–5
// did), with a minimal inline fake AudioContext stub (no shared
// fake-audio.cjs exists in this worktree yet):
//   A. persistence.js settings.audio: defaults, clamping of
//      out-of-range / NaN / mistyped values, legacy sound:false
//      migration, save/load round-trip of all five fields (with
//      achievements / totals / dailyBest / runs intact), clone
//      semantics, corrupted-meta fallback, setAudioSettings validation.
//   B. boot.js applies the stored settings (levels + mute) WITHOUT
//      creating an AudioContext, and works with no AudioContext at all.
//   C. app/index.html: #audioSettings with four labelled range inputs
//      (Master / Music / Ambience / Effects, 0–100, aria-valuetext),
//      the existing #muteBtn kept as the only mute control, CSS present.
//   D. interface.js sliders: live apply on input (engine setters +
//      persist), persist on change, syncAudioSettingsUI(), mute-button
//      sync, guarded no-op when the markup is absent.
//   E. Focus: window blur / visibilitychange hidden suspends;
//      focus / visible resumes; never resumes while muted; never
//      throws when the WS-1 engine functions are absent.
//   F. Source invariants: loseGame/winGame untouched, boot creates no
//      AC, load order unchanged, no innerHTML in the new UI code.
//
// The WS-1 engine setters (setMasterVolume / setMusicVolume /
// setAmbienceVolume / setSfxVolume / suspendAudio / resumeAudio /
// isMuted) do NOT exist in this worktree yet — the harness installs
// recording stubs for them on the sandbox BEFORE loading the game
// script, so it proves the WS-4 wiring (boot + UI + focus call the
// right functions with the right values) without depending on the
// engine. At integration the real WS-1 functions take the stubs'
// place; the guarded calls resolve to them unchanged.
//
// Usage: node tests/harness/mc-phase6-ws4.cjs
// Exits 0 only when every check passes.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const ROOT = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const html = gameHtml();
const script = gameScript();

const failures = [];
let passCount = 0;
const check = (name, ok, extra = '') => {
  if (ok) passCount++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
  if (!ok) failures.push(name);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Minimal inline fake AudioContext (records construction
// and suspend/resume; no real audio) ----------
function FakeAudioContext() {
  FakeAudioContext.calls.push('construct');
  FakeAudioContext.instances.push(this);
  this.state = 'running';
  this.currentTime = 0;
  this.destination = {};
  this._acCalls = [];
}
FakeAudioContext.calls = [];
FakeAudioContext.instances = [];
FakeAudioContext.prototype.suspend = function () {
  this._acCalls.push('suspend'); this.state = 'suspended'; return Promise.resolve();
};
FakeAudioContext.prototype.resume = function () {
  this._acCalls.push('resume'); this.state = 'running'; return Promise.resolve();
};

// ---------- Stub DOM (modeled on mc-phase3-integration.cjs, extended
// with the audio-settings ids + value/setAttribute for sliders) ----------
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

// opts: { store: Map (shared localStorage backing), noAC: bool,
//         noAudioStubs: bool, nullIds: string[] (getElementById -> null) }
function boot(opts) {
  opts = opts || {};
  FakeAudioContext.calls.length = 0;
  FakeAudioContext.instances.length = 0;
  const store = opts.store || new Map();
  const nullIds = new Set(opts.nullIds || []);
  const calls = []; // recording engine-stub calls, e.g. "setMasterVolume:0.45"
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'buildSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'seedInput', 'dailyBtn', 'dailyInfo', 'boonLine', 'objectiveLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine',
    'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
    'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  // Sliders start at the HTML defaults (0–100 scale).
  elements.volMaster.value = '80'; elements.volMaster.type = 'range';
  elements.volMusic.value = '70'; elements.volMusic.type = 'range';
  elements.volAmbience.value = '60'; elements.volAmbience.type = 'range';
  elements.volSfx.value = '90'; elements.volSfx.type = 'range';
  elements.volMaster.setAttribute('aria-valuetext', '80%');
  elements.volMusic.setAttribute('aria-valuetext', '70%');
  elements.volAmbience.setAttribute('aria-valuetext', '60%');
  elements.volSfx.setAttribute('aria-valuetext', '90%');

  const docHandlers = {};
  const winHandlers = {};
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
    AudioContext: opts.noAC ? undefined : FakeAudioContext,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  if (!opts.noAudioStubs) {
    // Recording stand-ins for the WS-1 engine API (not in this worktree
    // yet). They record the call and, for suspend/resume, drive the
    // fake AC the way the real engine will.
    ['setMasterVolume', 'setMusicVolume', 'setAmbienceVolume', 'setSfxVolume'].forEach((name) => {
      sandbox[name] = function (v) { calls.push(name + ':' + v); };
    });
    sandbox.suspendAudio = function () {
      calls.push('suspendAudio');
      if (sandbox.AC) sandbox.AC.suspend();
    };
    sandbox.resumeAudio = function () {
      calls.push('resumeAudio');
      if (sandbox.AC) sandbox.AC.resume();
    };
    sandbox.isMuted = function () { return sandbox.muted === true; };
  }
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase6-ws4' });
  return { G: sandbox, elements, docHandlers, winHandlers, store, calls, documentStub };
}

function fireWin(ctx, type) {
  (ctx.winHandlers[type] || []).forEach((fn) => fn({}));
}
function fireDoc(ctx, type) {
  (ctx.docHandlers[type] || []).forEach((fn) => fn({}));
}
function fireEl(el, type) {
  (el._handlers[type] || []).forEach((fn) => fn({ target: el }));
}
function hasCall(ctx, entry) { return ctx.calls.indexOf(entry) !== -1; }
function countCall(ctx, entry) {
  return ctx.calls.filter((c) => c === entry).length;
}

const DEFAULT_AUDIO = { master: 0.8, music: 0.7, ambience: 0.6, sfx: 0.9, muted: false };

// ---------- A. persistence: settings.audio ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  check('A1 getAudioSettings() returns the frozen defaults on empty storage',
    eq(G.getAudioSettings(), DEFAULT_AUDIO), JSON.stringify(G.getAudioSettings()));
  check('A2 defaultMeta() carries settings.audio defaults, version stays 1',
    G.defaultMeta().version === 1 && eq(G.defaultMeta().settings.audio, DEFAULT_AUDIO));

  const ret = G.setAudioSettings({ master: 1.5, music: -0.2, ambience: NaN, sfx: 'loud', muted: 'yes' });
  check('A3 setAudioSettings clamps out-of-range/NaN/string values, keeps the rest',
    ret && ret !== false && eq(ret, { master: 1, music: 0, ambience: 0.6, sfx: 0.9, muted: false }),
    JSON.stringify(ret));
  check('A4 clamped values are what getAudioSettings() reports afterwards',
    eq(G.getAudioSettings(), { master: 1, music: 0, ambience: 0.6, sfx: 0.9, muted: false }));
  G.setAudioSettings({ master: Infinity });
  check('A5 Infinity clamps to 1', G.getAudioSettings().master === 1);
  check('A6 setAudioSettings rejects a non-object patch with false',
    G.setAudioSettings(null) === false && G.setAudioSettings('loud') === false
    && G.setAudioSettings([0.5]) === false);
  const noChange = G.setAudioSettings({});
  check('A7 setAudioSettings({}) returns the current stored settings unchanged',
    noChange && noChange !== false && eq(noChange, G.getAudioSettings()));

  const clone = G.getAudioSettings();
  clone.master = 0; clone.muted = true;
  check('A8 getAudioSettings() returns a clone (mutating it does not mutate stored meta)',
    G.getAudioSettings().master === 1 && G.getAudioSettings().muted === false);
})();

// Legacy migration: crafted pre-Phase-6 meta (no audio object).
(function () {
  const store = new Map();
  store.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1,
    settings: { sound: false, difficultyId: 'wanderer', classId: 'knight' },
    unlocks: {}, achievements: [], totals: null, runs: [],
  }));
  const ctx = boot({ store });
  const m = ctx.G.loadMeta();
  check('A9 legacy sound:false (no audio object) migrates to audio.muted=true, levels default',
    m.settings.audio.muted === true && m.settings.audio.master === 0.8
    && m.settings.audio.music === 0.7 && m.settings.audio.ambience === 0.6
    && m.settings.audio.sfx === 0.9,
    JSON.stringify(m.settings.audio));
  check('A10 migration leaves the legacy sound field itself untouched (still false)',
    m.settings.sound === false);

  const store2 = new Map();
  store2.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1, settings: { sound: true, difficultyId: 'wanderer', classId: 'knight' },
  }));
  const m2 = boot({ store: store2 }).G.loadMeta();
  check('A11 legacy sound:true migrates to muted=false', m2.settings.audio.muted === false);

  // sound:false + an explicit audio object: audio wins (no re-muting),
  // so a saved muted:false round-trips — the phase3-ws6 B2 case.
  const store3 = new Map();
  store3.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1,
    settings: { sound: false, audio: { master: 0.5, music: 0.5, ambience: 0.5, sfx: 0.5, muted: false } },
  }));
  const ctx3 = boot({ store: store3 });
  const m3 = ctx3.G.loadMeta();
  check('A12 explicit audio.muted:false is NOT re-muted by a stale sound:false',
    m3.settings.audio.muted === false && m3.settings.audio.master === 0.5);
  ctx3.G.saveMeta(m3);
  check('A13 sound stays false in the stored object after a save/load cycle',
    ctx3.G.loadMeta().settings.sound === false
    && ctx3.G.loadMeta().settings.audio.muted === false);

  // Sanitizer: mistyped / missing audio fields fall back per-field.
  const store4 = new Map();
  store4.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1,
    settings: { sound: true, audio: { master: 'loud', music: 0.25, ambience: null, muted: 1 } },
  }));
  const m4 = boot({ store: store4 }).G.loadMeta();
  check('A14 _sanitizeMeta falls back per-field on mistyped audio values',
    m4.settings.audio.master === 0.8 && m4.settings.audio.music === 0.25
    && m4.settings.audio.ambience === 0.6 && m4.settings.audio.sfx === 0.9
    && m4.settings.audio.muted === false,
    JSON.stringify(m4.settings.audio));
})();

// Round-trip: all five fields + the rest of meta survive a re-boot.
(function () {
  const store = new Map();
  const ctx1 = boot({ store });
  ctx1.G.setAudioSettings({ master: 0.5, music: 0.25, ambience: 1, sfx: 0, muted: true });
  const m = ctx1.G.loadMeta();
  m.achievements = ['first-blood'];
  m.totals.totalKills = 42; m.totals.totalRuns = 3; m.totals.bestFloor = 7;
  m.dailyBest = { '20261205': { date: '20261205', floorsReached: 7, kills: 20, won: false } };
  m.runs = [{ seed: 1, kills: 3 }];
  ctx1.G.saveMeta(m);
  const ctx2 = boot({ store });
  const m2 = ctx2.G.loadMeta();
  check('A15 round-trip: all five audio fields survive a full re-boot',
    eq(ctx2.G.getAudioSettings(), { master: 0.5, music: 0.25, ambience: 1, sfx: 0, muted: true }),
    JSON.stringify(ctx2.G.getAudioSettings()));
  check('A16 round-trip: achievements / totals / dailyBest / runs survive with audio',
    m2.achievements[0] === 'first-blood' && m2.totals.totalKills === 42
    && m2.totals.totalRuns === 3 && m2.totals.bestFloor === 7
    && m2.dailyBest['20261205'] && m2.dailyBest['20261205'].floorsReached === 7
    && m2.runs.length === 1 && m2.runs[0].kills === 3);
})();

// Corrupted / unknown-version meta falls back to audio defaults.
(function () {
  const store = new Map();
  store.set('mossy-crypt-meta-v1', '{{{not json');
  let m = null, threw = false;
  try { m = boot({ store }).G.loadMeta(); } catch (e) { threw = true; }
  check('A17 corrupted meta JSON falls back to audio defaults, never throws',
    !threw && m && eq(m.settings.audio, DEFAULT_AUDIO));
  const store2 = new Map();
  store2.set('mossy-crypt-meta-v1', JSON.stringify({ version: 99, totals: { totalRuns: 7 } }));
  const m2 = boot({ store: store2 }).G.loadMeta();
  check('A18 unknown meta version falls back to audio defaults',
    m2.version === 1 && eq(m2.settings.audio, DEFAULT_AUDIO) && m2.totals.totalRuns === 0);
})();

// ---------- B. boot applies settings without creating an AC ----------
(function () {
  const store = new Map();
  store.set('mossy-crypt-meta-v1', JSON.stringify({
    version: 1,
    settings: { sound: true, audio: { master: 0.33, music: 0.44, ambience: 0.55, sfx: 0.66, muted: true } },
  }));
  const ctx = boot({ store });
  const G = ctx.G;
  check('B1 boot applies stored levels to the engine setters',
    hasCall(ctx, 'setMasterVolume:0.33') && hasCall(ctx, 'setMusicVolume:0.44')
    && hasCall(ctx, 'setAmbienceVolume:0.55') && hasCall(ctx, 'setSfxVolume:0.66'),
    ctx.calls.join(', '));
  check('B2 boot applies stored mute (muted flag + mute button label state)',
    G.muted === true
    && ctx.elements.muteBtn.getAttribute('aria-pressed') === 'true'
    && ctx.elements.muteBtn.textContent === 'Muted');
  check('B3 boot creates NO AudioContext (zero constructor calls, AC stays null)',
    FakeAudioContext.calls.length === 0 && G.AC === null,
    'constructs=' + FakeAudioContext.calls.length);
  check('B4 boot syncs the sliders to the stored settings',
    ctx.elements.volMaster.value === '33' && ctx.elements.volMusic.value === '44'
    && ctx.elements.volAmbience.value === '55' && ctx.elements.volSfx.value === '66');

  const ctxNoAC = boot({ noAC: true });
  check('B5 no-AudioContext boot: no throw, start screen reached, setters still applied',
    ctxNoAC.G.gameState === 'start' && hasCall(ctxNoAC, 'setMasterVolume:0.8')
    && ctxNoAC.G.AC === null);
  let audioNull = false;
  try { audioNull = ctxNoAC.G.audio() === null; } catch (e) { audioNull = false; }
  check('B6 audio() with no AudioContext returns null, never throws', audioNull);

  let threw = false;
  try { boot({ noAC: true, noAudioStubs: true }); } catch (e) { threw = true; }
  check('B7 boot with no engine functions at all (pre-integration) never throws', !threw);
})();

// ---------- C. app/index.html markup ----------
check('C1 #audioSettings block exists on the start screen',
  html.indexOf('id="audioSettings"') !== -1);
for (const [id, label, val] of [
  ['volMaster', 'Master', '80'], ['volMusic', 'Music', '70'],
  ['volAmbience', 'Ambience', '60'], ['volSfx', 'Effects', '90'],
]) {
  check('C2 slider ' + id + ': range input 0–100, labelled "' + label + '", aria-valuetext ' + val + '%',
    html.indexOf('id="' + id + '"') !== -1
    && new RegExp('id="' + id + '"[^>]*type="range"').test(html)
    && html.indexOf('<label for="' + id + '">' + label + '</label>') !== -1
    && html.indexOf('aria-valuetext="' + val + '%"') !== -1
    && html.indexOf('min="0"') !== -1 && html.indexOf('max="100"') !== -1);
}
check('C3 #muteBtn is still the only mute control (exactly once, not duplicated)',
  (html.match(/id="muteBtn"/g) || []).length === 1
  && html.indexOf('id="muteAudio"') === -1 && html.indexOf('id="muteToggle"') === -1);
check('C4 #audioSettings CSS present in the existing <style> block',
  html.indexOf('#audioSettings') !== -1 && html.indexOf('#audioSettings .arow') !== -1);

// ---------- D. slider behaviour ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  const el = ctx.elements;
  check('D0 buildAudioSettings/syncAudioSettingsUI are exposed as globals',
    typeof G.buildAudioSettings === 'function' && typeof G.syncAudioSettingsUI === 'function');

  el.volMaster.value = '45';
  fireEl(el.volMaster, 'input');
  check('D1 slider input applies live: engine setter called with 0.45',
    hasCall(ctx, 'setMasterVolume:0.45'));
  check('D2 slider input persists immediately via setAudioSettings',
    G.getAudioSettings().master === 0.45);
  check('D3 slider input updates aria-valuetext + output to 45%',
    el.volMaster.getAttribute('aria-valuetext') === '45%'
    && el.volMasterOut.textContent === '45%');
  check('D4 slider input creates no AudioContext',
    FakeAudioContext.calls.length === 0 && G.AC === null);

  el.volMusic.value = '30';
  fireEl(el.volMusic, 'change');
  check('D5 slider change persists (music 0.3)', G.getAudioSettings().music === 0.3);

  G.setAudioSettings({ sfx: 0.11, ambience: 0.05 });
  G.syncAudioSettingsUI();
  check('D6 syncAudioSettingsUI reflects stored settings in the sliders',
    el.volSfx.value === '11' && el.volAmbience.value === '5'
    && el.volSfx.getAttribute('aria-valuetext') === '11%'
    && el.volAmbienceOut.textContent === '5%');

  fireEl(el.muteBtn, 'click');
  check('D7 mute-button click still toggles mute and persists it',
    G.muted === true && G.getAudioSettings().muted === true
    && el.muteBtn.getAttribute('aria-pressed') === 'true');
  check('D8 mute-button click leaves slider positions in sync with stored levels',
    el.volMaster.value === '45' && el.volMusic.value === '30');
  fireEl(el.muteBtn, 'click');
  check('D9 second mute-button click unmutes and persists muted=false',
    G.muted === false && G.getAudioSettings().muted === false);

  // Guarded no-op when the markup is absent.
  const ctxNoMarkup = boot({
    nullIds: ['audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
      'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut'],
  });
  let threw = false;
  try {
    ctxNoMarkup.G.buildAudioSettings();
    ctxNoMarkup.G.syncAudioSettingsUI();
  } catch (e) { threw = true; }
  check('D10 build/syncAudioSettingsUI are no-ops (never throw) when the markup is absent', !threw);
})();

// ---------- E. focus behaviour ----------
(function () {
  const ctx = boot();
  const G = ctx.G;
  // Simulate the first user gesture creating the AC (boot must not).
  G.audio();
  check('E0 first-gesture audio() creates the fake AC exactly once',
    FakeAudioContext.calls.length === 1 && G.AC !== null);
  const ac = G.AC;

  fireWin(ctx, 'blur');
  check('E1 window blur suspends audio (suspendAudio + AC.suspend recorded)',
    countCall(ctx, 'suspendAudio') === 1 && ac._acCalls.indexOf('suspend') !== -1);
  fireWin(ctx, 'focus');
  check('E2 window focus resumes audio when unmuted',
    countCall(ctx, 'resumeAudio') === 1 && ac._acCalls.indexOf('resume') !== -1);

  ctx.documentStub.visibilityState = 'hidden';
  fireDoc(ctx, 'visibilitychange');
  check('E3 visibilitychange hidden suspends audio',
    countCall(ctx, 'suspendAudio') === 2);
  ctx.documentStub.visibilityState = 'visible';
  fireDoc(ctx, 'visibilitychange');
  check('E4 visibilitychange visible resumes audio when unmuted',
    countCall(ctx, 'resumeAudio') === 2);

  G.setMuted(true);
  const resumesBefore = countCall(ctx, 'resumeAudio');
  fireWin(ctx, 'focus');
  fireDoc(ctx, 'visibilitychange'); // still visible
  check('E5 muted: focus / visible NEVER resume audio',
    countCall(ctx, 'resumeAudio') === resumesBefore);
  fireWin(ctx, 'blur');
  check('E6 muted: blur still suspends (safe, no-op for playback)',
    countCall(ctx, 'suspendAudio') === 3);
  G.setMuted(false);
  fireWin(ctx, 'focus');
  check('E7 unmuted again: focus resumes',
    countCall(ctx, 'resumeAudio') === resumesBefore + 1);

  // No engine functions at all: focus events must never throw.
  const ctxBare = boot({ noAC: true, noAudioStubs: true });
  let threw = false;
  try {
    fireWin(ctxBare, 'blur');
    fireWin(ctxBare, 'focus');
    ctxBare.documentStub.visibilityState = 'hidden';
    fireDoc(ctxBare, 'visibilitychange');
    ctxBare.documentStub.visibilityState = 'visible';
    fireDoc(ctxBare, 'visibilitychange');
  } catch (e) { threw = true; }
  check('E8 focus events never throw when the WS-1 engine is absent', !threw);
})();

// ---------- F. source invariants ----------
const ifaceSrc = read('src/presentation/interface.js');
const bootSrc = read('src/core/boot.js');
const persistSrc = read('src/platform/persistence.js');
check('F1 loseGame/winGame untouched (WS-3 territory — original lines intact)',
  ifaceSrc.indexOf('sfx.death(); logMsg("You have fallen in the crypt…");') !== -1
  && ifaceSrc.indexOf('sfx.win(); logMsg("The Crypt Sovereign crumbles to dust. You win!");') !== -1);
check('F2 interface.js new UI block uses no innerHTML (code, not the comment saying so)',
  ifaceSrc.slice(ifaceSrc.indexOf('var _AUDIO_SLIDERS')).indexOf('.innerHTML') === -1);
check('F3 interface.js focus block present (blur/focus/visibilitychange, suspend/resume, muted guard)',
  ifaceSrc.indexOf('visibilitychange') !== -1
  && ifaceSrc.indexOf('suspendAudio') !== -1 && ifaceSrc.indexOf('resumeAudio') !== -1
  && ifaceSrc.indexOf('_audioIsMuted') !== -1);
// Code lines only (comment lines are stripped — the WS-4 comment
// itself names AudioContext/audio() while explaining the rule).
const bootCode = bootSrc.split('\n').filter((l) => l.trim().indexOf('//') !== 0).join('\n');
check('F4 boot.js applies stored settings but never creates an AudioContext',
  bootCode.indexOf('AudioContext') === -1 && bootCode.indexOf('audio()') === -1
  && bootSrc.indexOf('getAudioSettings') !== -1 && bootSrc.indexOf('buildAudioSettings') !== -1
  && bootSrc.indexOf('setMasterVolume') !== -1 && bootSrc.indexOf('setMuted') !== -1);
check('F5 load-order.json untouched (33 modules, version 1)',
  loadOrder().length === 33
  && JSON.parse(read('src/load-order.json')).version === 1);
check('F6 persistence.js keeps meta version 1 and documents the audio shape',
  persistSrc.indexOf('version:1') !== -1
  && persistSrc.indexOf('audio:{ master:0.8, music:0.7, ambience:0.6, sfx:0.9, muted:false }') !== -1
  && persistSrc.indexOf('getAudioSettings') !== -1 && persistSrc.indexOf('setAudioSettings') !== -1);

// ---------- Summary ----------
console.log('\nmc-phase6-ws4: ' + passCount + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES: ' + failures.join(' | '));
  process.exit(1);
}
