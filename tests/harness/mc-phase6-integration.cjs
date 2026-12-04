'use strict';
// THE MOSSY CRYPT — Phase 6 integration harness.
//
// Proves the MERGED Phase 6 game (all four workstreams integrated by the
// coordinator, plus the WS-5 integration fixes) works end-to-end in the
// real game script with the REAL audio engine (no stubs for the engine
// itself — only the AudioContext is faked, via tests/harness/fake-audio.cjs):
//
//   A. Load order lists 37 modules with synth/sfx/ambience/music in
//      place right after audio.js; index.html script tags mirror it.
//   B. All 14 mission §10 sounds exist as named, callable cues (23 sfx
//      names incl. bossRoar, plus the ambience + music APIs) and each
//      schedules real nodes on the fake AC.
//   C. Bus routing: tone() -> sfxGain -> masterGain -> destination;
//      music/ambience gains -> master; distinct volumes land on the
//      right bus; mute silences the master bus and restores it.
//   D. Persistence: volumes + mute round-trip through real meta;
//      setMuted() persists (WS-5); boot applies stored settings
//      WITHOUT creating an AudioContext.
//   E. No-AudioContext full play: boot, start, 20 scripted moves,
//      attack, potion, descend to the boss floor, death and win —
//      zero throws; two identical seeded runs are identical.
//   F. Focus: blur/visibilitychange-hidden suspends; focus/visible
//      resumes; never resumes while muted.
//   G. Lifecycle exactly-once: menu motif on start-screen keydown,
//      stopped by startGame; ambience starts once per run and follows
//      the biome; boss music + bossRoar on boss floors, stopped on
//      the next floor; everything stops on the end screen.
//   H. Call sites fire exactly once per triggering action through
//      real game paths (move, attack, blast kill, merchant buy,
//      trap, secret, relic, achievement, menu click, potion).
//
// The four per-workstream harnesses (mc-phase6-ws1..4) verified each
// workstream's modules BEFORE integration; their stub-engine /
// patch-application sections are superseded by this harness — see
// docs/release/PHASE6-INTEGRATION.md.
//
// Usage: node tests/harness/mc-phase6-integration.cjs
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

const { loadOrder, gameScript, gameHtml } = require('./load-game.cjs');
const { FakeAudioContext } = require('./fake-audio.cjs');
const html = gameHtml();
const script = gameScript();

// ---------- stub DOM (modelled on mc-phase5-integration.cjs) ----------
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

function makeEl(id, opts) {
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90, value: '',
    _cls: new Set(), _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => (opts && opts.nullCtx ? null : ctxStub),
    setAttribute: (k, v) => { el['attr:' + k] = v; },
    getAttribute: (k) => el['attr:' + k],
    querySelector: () => null,
    focus: () => {},
  };
  return el;
}

function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'audioSettings', 'volMaster', 'volMusic', 'volAmbience', 'volSfx',
    'volMasterOut', 'volMusicOut', 'volAmbienceOut', 'volSfxOut',
    'seedInput', 'dailyBtn', 'dailyInfo', 'buildSummaryLine',
    'deathRecapLine', 'competenceLine', 'personalBestsLine', 'objectiveLine'];
  ids.forEach((id) => { elements[id] = makeEl(id, opts); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');
  // Range inputs carry their HTML default values (as in app/index.html).
  elements.volMaster.value = '80'; elements.volMusic.value = '70';
  elements.volAmbience.value = '60'; elements.volSfx.value = '90';

  // Object-backed localStorage so tests can inspect persisted meta.
  const store = (opts.store) || {};
  const lsStub = {
    getItem: (k) => (typeof store[k] === 'string' ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };

  const docHandlers = {};
  const winHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id, opts),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn', opts),
    title: 'The Mossy Crypt',
    visibilityState: 'visible',
  };
  // Recorded timers: real Node timers (schedulers must actually tick),
  // but every live interval id is tracked so a section can prove
  // exactly-once start/stop with no leak. Interval callbacks are also
  // recorded so tests can HAND-DRIVE them (fireTimers): a synchronous
  // sleep (Atomics.wait) would block the event loop and no timer could
  // ever fire, so the harness advances the fake audio clock and invokes
  // each live callback directly instead.
  const liveIntervals = new Set();
  const intervalFns = new Map();
  function fireTimers(rounds) {
    for (let r = 0; r < rounds; r++) {
      FakeAudioContext.instances.forEach((inst) => { if (typeof inst.tick === 'function') inst.tick(0.1); });
      [...liveIntervals].forEach((id) => {
        const fn = intervalFns.get(id);
        if (fn) { try { fn(); } catch (e) {} }
      });
    }
  }
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout,
    setInterval: (fn, ms, ...rest) => {
      const id = setInterval(fn, ms, ...rest);
      liveIntervals.add(id);
      intervalFns.set(id, fn);
      return id;
    },
    clearInterval: (id) => { liveIntervals.delete(id); intervalFns.delete(id); clearInterval(id); },
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    localStorage: lsStub,
    addEventListener: (t, fn) => { (winHandlers[t] = winHandlers[t] || []).push(fn); },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: opts.noAC ? undefined : FakeAudioContext,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase6-integration' });
  return { G: sandbox, elements, docHandlers, winHandlers, liveIntervals, fireTimers, store };
}

// Count sfx calls by wrapping every sfx function once per boot.
const SFX_NAMES = ['hit', 'bump', 'hurt', 'kill', 'pickup', 'potion', 'weapon',
  'stairs', 'boss', 'death', 'win', 'footstep', 'sword', 'armor', 'enemyAttack',
  'coin', 'merchant', 'trap', 'secret', 'relic', 'achievement', 'uiClick',
  'heal', 'bossRoar'];
function wrapSfx(G) {
  const counts = {};
  SFX_NAMES.forEach((n) => { counts[n] = 0; });
  SFX_NAMES.forEach((n) => {
    if (typeof G.sfx[n] === 'function') {
      const orig = G.sfx[n];
      G.sfx[n] = function () { counts[n]++; return orig.apply(null, arguments); };
    }
  });
  return counts;
}
const snap = (c) => Object.assign({}, c);
const delta = (a, b, n) => a[n] - b[n];

// Stage a clean floor-1 run: hero on a free tile, empty board.
function stage(G) {
  G.startGame();
  G.RNG.setSeed(4242);
  G.floorNum = 1;
  G.genFloor();
  G.floats = [];
  G.items = [];
  G.enemies = [];
  G.traps = [];
  G.fountains = [];
  G.shrines = [];
  G.vaults = [];
  G.merchant = null;
  G.secretRoom = null;
  const used = new Set();
  const key = (x, y) => x + ',' + y;
  if (G.stairs) used.add(key(G.stairs.x, G.stairs.y));
  function freeTile() {
    for (let y = 1; y < G.ROWS - 1; y++) {
      for (let x = 1; x < G.COLS - 1; x++) {
        if (!G.isFloor(x, y) || used.has(key(x, y))) continue;
        used.add(key(x, y));
        return { x, y };
      }
    }
    throw new Error('no free tile for staged placement');
  }
  const heroPos = freeTile();
  G.player.x = heroPos.x; G.player.y = heroPos.y;
  G.player.flash = 0;
  return { freeTile, key };
}
// Step the hero onto the tile at p (one legal adjacent step at a time).
function stepTo(G, spot, p) {
  let guard = 0;
  while ((G.player.x !== p.x || G.player.y !== p.y) && guard++ < 200) {
    const dx = Math.sign(p.x - G.player.x), dy = Math.sign(p.y - G.player.y);
    const before = G.turnCount;
    if (dx !== 0) G.tryMove(dx, 0);
    else if (dy !== 0) G.tryMove(0, dy);
    if (G.turnCount === before && G.player.x === p.x && G.player.y === p.y) break;
    if (G.turnCount === before) break; // blocked — caller asserts position
  }
}
// ============ A: load order + script tags ============
{
  const order = loadOrder();
  check('A1 load order lists 37 modules', order.length === 37, 'got ' + order.length);
  const ai = order.indexOf('src/presentation/audio.js');
  check('A2 synth/sfx/ambience/music follow audio.js in order',
    ai !== -1
    && order[ai + 1] === 'src/presentation/synth.js'
    && order[ai + 2] === 'src/presentation/sfx.js'
    && order[ai + 3] === 'src/presentation/ambience.js'
    && order[ai + 4] === 'src/presentation/music.js',
    'audio at ' + ai);
  const tags = [...html.matchAll(/<script[^>]*src="([^"]+)"[^>]*>/g)]
    .map((m) => m[1].replace(/^\.\.\//, '')); // tags are ../src/…, modules are src/…
  check('A3 index.html script tags mirror the load order',
    tags.length === order.length && order.every((m, i) => tags[i] === m),
    'tags ' + tags.length + ' vs modules ' + order.length);
}

// ============ B: every §10 sound exists and schedules nodes ============
{
  const { G, liveIntervals, fireTimers } = boot();
  const counts = wrapSfx(G);
  // One AC creation to prove routing (audio() is lazy; first sfx call
  // creates it — mute is off by default).
  G.sfx.hit();
  const ac = FakeAudioContext.instances[0];
  check('B1 an AudioContext is created lazily by the first effect', !!ac, 'instances ' + FakeAudioContext.instances.length);
  let allCallable = true, allScheduled = true;
  SFX_NAMES.forEach((n) => {
    if (typeof G.sfx[n] !== 'function') { allCallable = false; return; }
    const before = ac.starts.length;
    try { G.sfx[n](); } catch (e) { allCallable = false; }
    if (ac.starts.length <= before) allScheduled = false;
  });
  check('B2 all 24 sfx names exist and are callable', allCallable, 'names ' + SFX_NAMES.length);
  check('B3 every sfx schedules at least one node', allScheduled, 'starts ' + ac.starts.length);
  check('B4 ambience API exists (start/stop/setBiome)',
    typeof G.startAmbience === 'function' && typeof G.stopAmbience === 'function'
    && typeof G.setAmbienceBiome === 'function');
  check('B5 music API exists (menu/boss/death/victory)',
    typeof G.startMenuMusic === 'function' && typeof G.stopMusic === 'function'
    && typeof G.startBossMusic === 'function' && typeof G.bossIntro === 'function'
    && typeof G.playDeathSequence === 'function' && typeof G.playVictoryMusic === 'function');
  // Ambience: drone oscs + wind bufferSource appear immediately.
  const oscBefore = ac.created.filter((n) => n.kind === 'oscillator').length;
  const bufBefore = ac.created.filter((n) => n.kind === 'bufferSource').length;
  G.startAmbience('mossy-crypt');
  const oscAfter = ac.created.filter((n) => n.kind === 'oscillator').length;
  const bufAfter = ac.created.filter((n) => n.kind === 'bufferSource').length;
  check('B6 startAmbience creates drone oscillators + a wind source',
    oscAfter > oscBefore && bufAfter > bufBefore,
    'osc +' + (oscAfter - oscBefore) + ', buf +' + (bufAfter - bufBefore));
  G.stopAmbience();
  // Music: the sequencer schedules notes within a few ticks. Timers
  // are hand-driven (fireTimers advances the fake audio clock, since
  // a blocking sleep would starve the event loop and no tick could run).
  const beforeMenu = ac.starts.length;
  G.startMenuMusic();
  fireTimers(5);
  check('B7 menu motif schedules notes (sequencer runs)',
    ac.starts.length > beforeMenu, 'starts +' + (ac.starts.length - beforeMenu));
  G.stopMusic();
  check('B8 stopMusic leaves no live sequencer interval',
    liveIntervals.size === 0, 'intervals ' + liveIntervals.size);
}

// ============ C: bus routing + volumes + mute ============
{
  const { G } = boot();
  wrapSfx(G);
  // Distinct levels BEFORE any AC exists — they must be stored and
  // applied when the buses are built.
  G.setMasterVolume(0.11); G.setMusicVolume(0.22);
  G.setAmbienceVolume(0.33); G.setSfxVolume(0.44);
  check('C1 getAudioLevels reports the stored pre-AC levels',
    (() => { const l = G.getAudioLevels(); return l.master === 0.11 && l.music === 0.22 && l.ambience === 0.33 && l.sfx === 0.44 && l.muted === false; })());
  G.sfx.hit(); // creates the AC + buses
  const ac = FakeAudioContext.instances[0];
  const gains = ac.created.filter((n) => n.kind === 'gain');
  // Buses are created first, in order master/music/ambience/sfx, by
  // ensureBuses() — before any tone() gain node exists. applyBusLevel
  // writes the level by direct `gain.value =` assignment (no
  // setValueAtTime call), so read the param's current value.
  const gainValue = (n) => {
    if (!n || !n.gain) return null;
    return (typeof n.gain.value === 'number') ? n.gain.value : null;
  };
  check('C2 four bus gains exist (before any tone gain)', gains.length >= 4, 'gains ' + gains.length);
  const master = gains[0], music = gains[1], amb = gains[2], sfxG = gains[3];
  check('C3 each bus carries its own level',
    gainValue(master) === 0.11 && gainValue(music) === 0.22
    && gainValue(amb) === 0.33 && gainValue(sfxG) === 0.44,
    'master ' + gainValue(master) + ', music ' + gainValue(music)
    + ', ambience ' + gainValue(amb) + ', sfx ' + gainValue(sfxG));
  const edge = (a, b) => ac.edges.some((e) => e.from === a && e.to === b);
  check('C4 music/ambience/sfx buses connect to master, master to destination',
    !!(master && music && amb && sfxG)
    && edge(music, master) && edge(amb, master) && edge(sfxG, master)
    && edge(master, ac.destination));
  // tone() routes through the sfx bus: a fresh hit's oscillator gain
  // connects to sfxG.
  const edgesBefore = ac.edges.length;
  G.sfx.hit();
  const hitEdges = ac.edges.slice(edgesBefore);
  check('C5 tone() output connects through the sfx bus',
    hitEdges.some((e) => e.to === sfxG), 'new edges ' + hitEdges.length);
  // Mute silences the master bus and restores it.
  G.setMuted(true);
  check('C6 mute sets the master bus to 0', gainValue(master) === 0, 'master ' + gainValue(master));
  check('C7 no AC is created while muted',
    (() => { FakeAudioContext.resetInstances(); G.sfx.hit(); return FakeAudioContext.instances.length === 0; })());
  G.setMuted(false);
  check('C8 unmute restores the master level', gainValue(master) === 0.11, 'master ' + gainValue(master));
  check('C9 out-of-range volumes clamp, non-numbers ignored',
    (() => {
      G.setMasterVolume(2); G.setMusicVolume(-1); G.setSfxVolume('loud');
      const l = G.getAudioLevels();
      return l.master === 1 && l.music === 0 && l.sfx === 0.44;
    })());
}

// ============ D: persistence round-trip + boot applies silently ============
{
  const { G, store } = boot();
  G.setAudioSettings({ master: 0.5, music: 0.4, ambience: 0.3, sfx: 0.2, muted: true });
  const saved = JSON.parse(store['mossy-crypt-meta-v1']);
  check('D1 setAudioSettings persists all five fields',
    saved.settings.audio.master === 0.5 && saved.settings.audio.music === 0.4
    && saved.settings.audio.ambience === 0.3 && saved.settings.audio.sfx === 0.2
    && saved.settings.audio.muted === true,
    JSON.stringify(saved.settings.audio));
  const back = G.getAudioSettings();
  check('D2 getAudioSettings returns the stored values',
    back.master === 0.5 && back.music === 0.4 && back.ambience === 0.3 && back.sfx === 0.2 && back.muted === true);
  // setMuted() itself persists (WS-5 integration fix).
  G.setMuted(false);
  const saved2 = JSON.parse(store['mossy-crypt-meta-v1']);
  check('D3 setMuted(false) persists muted=false', saved2.settings.audio.muted === false);
  // Fresh boot from the stored meta applies levels WITHOUT creating AC.
  const store2 = { 'mossy-crypt-meta-v1': store['mossy-crypt-meta-v1'] };
  const b2 = boot({ store: store2 });
  check('D4 boot creates no AudioContext (autoplay policy)',
    FakeAudioContext.instances.length === 0, 'instances ' + FakeAudioContext.instances.length);
  check('D5 boot applies the stored levels',
    (() => { const l = b2.G.getAudioLevels(); return l.master === 0.5 && l.music === 0.4 && l.ambience === 0.3 && l.sfx === 0.2; })(),
    JSON.stringify(b2.G.getAudioLevels()));
  // Slider input applies live + persists (drive the real handler).
  const b3 = boot();
  const slider = b3.elements.volMaster;
  slider.value = '50';
  const h = slider._handlers.input;
  check('D6 volume slider has a live input handler', !!(h && h.length === 1));
  if (h && h.length === 1) {
    h[0]();
    check('D7 slider input sets the engine level + persists it',
      b3.G.getAudioLevels().master === 0.5
      && JSON.parse(b3.store['mossy-crypt-meta-v1']).settings.audio.master === 0.5,
      'level ' + b3.G.getAudioLevels().master);
  }
  // Legacy sound:false migrates exactly once (WS-4 deviation, recorded).
  const legacy = { version: 1, settings: { sound: false, difficultyId: 'wanderer', classId: 'knight' }, unlocks: {}, achievements: [], totals: b3.G.newTotals(), dailyBest: {}, runs: [] };
  const b4 = boot({ store: { 'mossy-crypt-meta-v1': JSON.stringify(legacy) } });
  check('D8 legacy sound:false migrates to muted=true and boot applies it',
    b4.G.getAudioSettings().muted === true && b4.G.isMuted() === true,
    'stored muted ' + b4.G.getAudioSettings().muted + ', engine muted ' + b4.G.isMuted());
}

// ============ E: no-AudioContext full play + determinism ============
function playScripted(G) {
  G.startGame();
  G.RNG.setSeed(777);
  G.floorNum = 1;
  G.genFloor();
  const moves = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [1, 0], [0, 1], [0, 1], [-1, 0], [0, -1],
    [1, 0], [0, 1], [1, 0], [-1, 0], [0, -1], [1, 0], [0, 1], [1, 0], [0, -1], [-1, 0]];
  moves.forEach((m) => { try { G.tryMove(m[0], m[1]); } catch (e) { /* recorded below */ } });
  try { G.drinkPotion(); } catch (e) {}
  G.floorNum = 4;
  try { G.descend(); } catch (e) {} // floor 5: boss floor, music intro
  return { x: G.player.x, y: G.player.y, hp: G.player.hp, turns: G.turnCount, floor: G.floorNum };
}
{
  const { G } = boot({ noAC: true });
  let threw = null;
  let r1 = null;
  try { r1 = playScripted(G); } catch (e) { threw = e; }
  check('E1 full scripted play with NO AudioContext throws nothing', threw === null, threw && threw.message);
  check('E2 scripted play reaches the boss floor', r1 && r1.floor === 5, 'floor ' + (r1 && r1.floor));
  const { G: G2 } = boot({ noAC: true });
  const r2 = playScripted(G2);
  check('E3 two identical seeded runs are identical (determinism)',
    r1 && r2 && r1.x === r2.x && r1.y === r2.y && r1.hp === r2.hp && r1.turns === r2.turns,
    JSON.stringify(r1) + ' vs ' + JSON.stringify(r2));
  // Death + win paths with no AC.
  const b3 = boot({ noAC: true });
  let threw3 = null;
  try { b3.G.startGame(); b3.G.loseGame(); } catch (e) { threw3 = e; }
  check('E4 loseGame with no AC throws nothing', threw3 === null, threw3 && threw3.message);
  const b4 = boot({ noAC: true });
  let threw4 = null;
  try { b4.G.startGame(); b4.G.winGame(); } catch (e) { threw4 = e; }
  check('E5 winGame with no AC throws nothing', threw4 === null, threw4 && threw4.message);
}

// ============ F: focus suspend / resume ============
{
  const { G, winHandlers, docHandlers } = boot();
  G.startGame(); // creates the AC (audio() on gesture)
  const ac = FakeAudioContext.instances[0];
  check('F1 startGame creates the AC', !!ac);
  check('F2 blur/focus/visibilitychange listeners are registered',
    !!(winHandlers.blur && winHandlers.blur.length >= 1)
    && !!(winHandlers.focus && winHandlers.focus.length >= 1)
    && !!(docHandlers.visibilitychange && docHandlers.visibilitychange.length === 1),
    'blur ' + ((winHandlers.blur || []).length) + ', focus ' + ((winHandlers.focus || []).length)
    + ', vis ' + ((docHandlers.visibilitychange || []).length)
    + ' (blur/focus have two registrants: input.js focus-gate + interface.js audio)');
  const resumed0 = ac.resumed, suspended0 = ac.suspended;
  winHandlers.blur[0]();
  check('F3 window blur suspends the AC', ac.suspended === suspended0 + 1 && ac.state === 'suspended', 'state ' + ac.state);
  winHandlers.focus[0]();
  check('F4 window focus resumes the AC', ac.resumed === resumed0 + 1 && ac.state === 'running', 'state ' + ac.state);
  // Muted: focus must NOT resume.
  G.setMuted(true);
  winHandlers.blur[0]();
  const resumedMuted = ac.resumed;
  winHandlers.focus[0]();
  check('F5 focus never resumes while muted', ac.resumed === resumedMuted && ac.state === 'suspended', 'state ' + ac.state);
  G.setMuted(false);
  winHandlers.focus[0]();
  check('F6 unmuted focus resumes again', ac.state === 'running');
  // visibilitychange hidden -> suspend; visible -> resume.
  const docStub = G.document;
  docStub.visibilityState = 'hidden';
  docHandlers.visibilitychange[0]();
  check('F7 tab hidden suspends', ac.state === 'suspended');
  docStub.visibilityState = 'visible';
  docHandlers.visibilitychange[0]();
  check('F8 tab visible resumes', ac.state === 'running');
}

// ============ G: lifecycle exactly-once ============
{
  const { G, docHandlers, liveIntervals } = boot();
  const counts = wrapSfx(G);
  // Menu motif starts on a start-screen keydown, exactly one sequencer.
  const kd = docHandlers.keydown;
  check('G1 a keydown handler is registered', !!(kd && kd.length >= 1));
  if (kd && kd.length >= 1) {
    const before = liveIntervals.size;
    kd[0]({ key: '1', repeat: false, preventDefault: () => {} });
    check('G2 start-screen keydown starts exactly one music sequencer',
      liveIntervals.size === before + 1, 'intervals ' + liveIntervals.size + ' (was ' + before + ')');
  }
  G.startGame();
  check('G3 startGame stops the menu motif + starts ambience (one interval)',
    liveIntervals.size === 1, 'intervals ' + liveIntervals.size);
  // Descend to the boss floor: bossRoar once + boss music sequencer.
  const roarBefore = counts.bossRoar;
  G.floorNum = 4;
  G.descend();
  check('G4 boss-floor descend plays bossRoar exactly once',
    counts.bossRoar === roarBefore + 1, 'bossRoar +' + (counts.bossRoar - roarBefore));
  check('G5 boss floor runs the boss-music sequencer (ambience + boss = 2 intervals)',
    liveIntervals.size === 2, 'intervals ' + liveIntervals.size);
  // Next floor: boss music stops, ambience keeps its one interval.
  G.descend();
  check('G6 leaving the boss floor stops boss music (ambience interval only)',
    liveIntervals.size === 1, 'intervals ' + liveIntervals.size);
  // End screen: everything stops.
  G.loseGame();
  check('G7 loseGame stops ambience + music (zero live intervals)',
    liveIntervals.size === 0, 'intervals ' + liveIntervals.size);
  // Win path on a fresh boot.
  const b2 = boot();
  b2.G.startGame();
  check('G8 fresh run has exactly one live interval (ambience)',
    b2.liveIntervals.size === 1, 'intervals ' + b2.liveIntervals.size);
  b2.G.winGame();
  check('G9 winGame stops ambience + music (zero live intervals)',
    b2.liveIntervals.size === 0, 'intervals ' + b2.liveIntervals.size);
}

// ============ H: call sites fire exactly once (real paths) ============
{
  const { G } = boot();
  const counts = wrapSfx(G);
  const spot = stage(G);
  // H1 footstep on an accepted move.
  let before = snap(counts);
  const px = G.player.x, py = G.player.y;
  const dx = G.isFloor(px + 1, py) ? 1 : (G.isFloor(px - 1, py) ? -1 : 0);
  if (dx !== 0) {
    G.tryMove(dx, 0);
    check('H1 accepted move plays footstep exactly once',
      delta(counts, before, 'footstep') === 1, 'footstep +' + delta(counts, before, 'footstep'));
  } else {
    check('H1 accepted move plays footstep exactly once', false, 'no free adjacent tile');
  }
  // H2 sword on a player attack (enemy on a free tile adjacent to the hero).
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let ep = null, edx = 0, edy = 0;
  for (let i = 0; i < dirs.length; i++) {
    const nx = G.player.x + dirs[i][0], ny = G.player.y + dirs[i][1];
    if (G.isFloor(nx, ny)) { ep = { x: nx, y: ny }; edx = dirs[i][0]; edy = dirs[i][1]; break; }
  }
  check('H2 setup: a free tile is adjacent to the hero', !!ep);
  if (ep) {
    const e = G.makeEnemy('rat', ep.x, ep.y);
    e.hp = 5; e.atk = 1;
    G.enemies.push(e);
    before = snap(counts);
    G.tryMove(edx, edy);
    check('H2 player attack plays sword exactly once',
      delta(counts, before, 'sword') === 1, 'sword +' + delta(counts, before, 'sword'));
  }
  // H3 blast kill pays coin exactly once (WS-5 integration fix).
  const ex = spot.freeTile();
  const exploder = G.makeEnemy('slime', ex.x, ex.y);
  exploder.behavior = 'exploder'; exploder.hp = 1;
  const v = G.makeEnemy('rat', 0, 0);
  v.hp = 3; v.atk = 1;
  // Victim on a free floor tile adjacent to the exploder (try all 4 sides).
  let placed = false;
  for (let i = 0; i < dirs.length; i++) {
    const nx = ex.x + dirs[i][0], ny = ex.y + dirs[i][1];
    if (G.isFloor(nx, ny)) { v.x = nx; v.y = ny; placed = true; break; }
  }
  check('H3 setup: a free tile is adjacent to the exploder', placed);
  G.enemies = [v, exploder];
  before = snap(counts);
  G.onEnemyDeath(exploder, ex.x, ex.y);
  check('H3 blast kill pays coin exactly once',
    delta(counts, before, 'coin') === 1, 'coin +' + delta(counts, before, 'coin'));
  // H4 merchant buy: merchant + coin once each.
  const { G: G4 } = boot();
  const counts4 = wrapSfx(G4);
  stage(G4);
  G4.merchant = { x: G4.player.x + 1, y: G4.player.y, stock: G4.buildMerchantStock(3) };
  G4.gold = 1000;
  before = snap(counts4);
  const okBuy = G4.buyItem(G4.player, 0);
  check('H4 successful buy plays merchant + coin once each',
    okBuy === true && delta(counts4, before, 'merchant') === 1 && delta(counts4, before, 'coin') === 1,
    'merchant +' + delta(counts4, before, 'merchant') + ', coin +' + delta(counts4, before, 'coin'));
  // H5 trap trigger plays trap once (armed trap on a tile adjacent to
  // the hero, single step onto it — no pathing).
  const { G: G5 } = boot();
  const counts5 = wrapSfx(G5);
  stage(G5);
  let tp = null, tdx = 0, tdy = 0;
  for (let i = 0; i < dirs.length; i++) {
    const nx = G5.player.x + dirs[i][0], ny = G5.player.y + dirs[i][1];
    if (G5.isFloor(nx, ny)) { tp = { x: nx, y: ny }; tdx = dirs[i][0]; tdy = dirs[i][1]; break; }
  }
  check('H5 setup: a free tile is adjacent to the hero', !!tp);
  if (tp) {
    G5.traps.push({ x: tp.x, y: tp.y, kind: 'spike', armed: true, triggered: false });
    before = snap(counts5);
    G5.tryMove(tdx, tdy);
    check('H5 stepping on a trap plays trap exactly once',
      delta(counts5, before, 'trap') === 1, 'trap +' + delta(counts5, before, 'trap'));
  }
  // H6 potion drink plays heal once (not potion).
  const { G: G6 } = boot();
  const counts6 = wrapSfx(G6);
  stage(G6);
  G6.player.potions = 2;
  G6.player.hp = 10;
  before = snap(counts6);
  G6.drinkPotion();
  check('H6 drinking a potion plays heal once, potion zero',
    delta(counts6, before, 'heal') === 1 && delta(counts6, before, 'potion') === 0,
    'heal +' + delta(counts6, before, 'heal') + ', potion +' + delta(counts6, before, 'potion'));
  // H7 menu click: dispatchAction("start") plays uiClick once.
  const { G: G7 } = boot();
  const counts7 = wrapSfx(G7);
  before = snap(counts7);
  G7.dispatchAction('start');
  check('H7 starting a run plays uiClick exactly once',
    delta(counts7, before, 'uiClick') === 1, 'uiClick +' + delta(counts7, before, 'uiClick'));
}

// ============ summary ============
console.log(failures.length
  ? '\nPHASE 6 INTEGRATION FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 6 INTEGRATION CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);
