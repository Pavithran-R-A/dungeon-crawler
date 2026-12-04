'use strict';
// THE MOSSY CRYPT — Phase 6 WS-1 harness (engine + synth).
//
// Proves the rewritten src/presentation/audio.js (4-bus engine) and the
// new src/presentation/synth.js in the vm-loaded game script
// (load-game.cjs, as Phases 3–5 did) plus the shared fake AC
// (tests/harness/fake-audio.cjs):
//
//   A. Bus routing: tone() goes through sfxGain -> masterGain ->
//      destination; music/ambience/sfx buses all feed masterGain.
//   B. Volume clamping + persistence: levels set before any
//      AudioContext exists are clamped, stored, and applied to the bus
//      gains when the context is created; non-numeric input ignored.
//   C. Mute gating: no AC is created while muted, no nodes scheduled;
//      mute silences the master bus on a live context and restores the
//      stored level on unmute; mute button label updates.
//   D. Suspend/resume transitions (+ audioReady), including resume
//      refusing while muted.
//   E. Failure modes: no AudioContext at all (full game plays), AC
//      constructor throws, resume() rejects (0 unhandled rejections),
//      createGain throws (silent no-op, no nodes scheduled).
//   F. All 11 legacy sfx callable with no AC; tone() keeps its exact
//      6-arg signature.
//   G. Synth primitives: deterministic seeded noise, explicit-dest
//      routing, null-dest / missing-opts / no-AC no-ops, and proof the
//      synth never consumes the gameplay RNG.
//   H. Splice check: synth.js loads exactly once, after audio.js
//      (WS-5 will add it to load-order.json; until then this harness
//      splices it in at the frozen position).
//
// Usage: node tests/harness/mc-phase6-ws1.cjs
// Exits 0 only if every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const { loadOrder, gameScript } = require('./load-game.cjs');
const { FakeAudioContext, makeMinimalDocument } = require('./fake-audio.cjs');

let failures = [];
let passes = 0;
let unhandledRejections = 0;
process.on('unhandledRejection', () => { unhandledRejections++; });
const check = (name, ok, extra = '') => {
  if (ok) passes++;
  else failures.push(name);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''));
};

// ---------- script: game modules + synth.js spliced after audio.js ----------
const synthSrc = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'synth.js'), 'utf8');
let script = gameScript();
const SYNTH_MARKER = '// ---- src/presentation/synth.js ----';
if (script.indexOf(SYNTH_MARKER) === -1) {
  // WS-5 adds synth.js to load-order.json after audio.js; until then,
  // splice it at the frozen position (before generation.js, the module
  // that follows audio.js today).
  const anchor = '\n// ---- src/dungeon/generation.js ----';
  if (script.indexOf(anchor) === -1) throw new Error('splice anchor not found in game script');
  script = script.replace(anchor, '\n' + SYNTH_MARKER + '\n' + synthSrc + anchor);
}

// ---------- recording canvas context (Proxy: any method logs its name) ----------
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') {
      return () => ({ addColorStop: () => {} });
    }
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return () => {};
    return undefined;
  },
  set: () => true,
});

// ---------- stub DOM (modelled on mc-phase5-integration.cjs) ----------
function makeEl(id) {
  const lbl = { textContent: 'Sound' };
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652,
    scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _attrs: {}, _handlers: {},
    _lbl: lbl,
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    setAttribute: (k, v) => { el._attrs[k] = v; },
    getAttribute: (k) => el._attrs[k],
    querySelector: (sel) => (sel === '.lbl' && id === 'muteBtn' ? lbl : null),
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxProxy,
  };
  return el;
}

const EL_IDS = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
  'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
  'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
  'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
  'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
  'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
  'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
  'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn'];

// opts.audio: 'fake' | 'none' | 'throwing' | 'rejectResume' | 'throwGain'
function boot(opts) {
  opts = opts || {};
  FakeAudioContext.resetInstances();
  const elements = {};
  EL_IDS.forEach((id) => { elements[id] = makeEl(id); });
  elements.endScreen._cls.add('hidden');
  elements.merchantOverlay._cls.add('hidden');
  elements.canvasError._cls.add('hidden');

  const docHandlers = {};
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docHandlers[t] = docHandlers[t] || []).push(fn); },
    createElement: () => makeEl('dyn'),
    title: 'The Mossy Crypt',
  };
  let ACtor;
  if (opts.audio === 'none' || !opts.audio) ACtor = undefined;
  else if (opts.audio === 'throwing') ACtor = function () { throw new Error('no audio device'); };
  else if (opts.audio === 'rejectResume') ACtor = function () { return new FakeAudioContext({ resumeRejects: true }); };
  else if (opts.audio === 'throwGain') ACtor = function () { return new FakeAudioContext({ throwOnCreate: 'gain' }); };
  else ACtor = FakeAudioContext;
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: ACtor,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase6-ws1' });
  return { G: sandbox, elements, docHandlers };
}

const LEGACY_SFX = ['hit', 'bump', 'hurt', 'kill', 'pickup', 'potion', 'weapon', 'stairs', 'boss', 'death', 'win'];

// ============ H: synth splice ============
{
  const occurrences = script.split(SYNTH_MARKER).length - 1;
  check('H1 synth.js loads exactly once in the test script', occurrences === 1, occurrences + ' occurrence(s)');
  const audioIdx = script.indexOf('// ---- src/presentation/audio.js ----');
  const synthIdx = script.indexOf(SYNTH_MARKER);
  const genIdx = script.indexOf('// ---- src/dungeon/generation.js ----');
  check('H2 synth.js sits after audio.js and before generation.js (frozen order)',
    audioIdx !== -1 && synthIdx > audioIdx && genIdx !== -1 && synthIdx < genIdx);
  check('H3 synth.js not yet in load-order.json (WS-5 adds it; harness splices)',
    loadOrder().indexOf('src/presentation/synth.js') === -1,
    loadOrder().indexOf('src/presentation/synth.js') === -1 ? 'not listed yet, as expected' : 'already listed — harness splice skipped it');
}

// ============ A: bus routing ============
{
  const { G } = boot({ audio: 'fake' });
  const ac = G.audio();
  check('A1 audio() creates exactly one AudioContext', FakeAudioContext.instances.length === 1 && !!ac, 'instances: ' + FakeAudioContext.instances.length);
  const gains = ac.created.filter((n) => n.kind === 'gain');
  check('A2 exactly 4 bus gains exist after audio()', gains.length === 4, 'got ' + gains.length);
  const [masterGain, musicGain, ambienceGain, sfxGain] = gains;
  const hasEdge = (from, to) => ac.edges.some((e) => e.from === from && e.to === to);
  check('A3 musicGain -> masterGain', hasEdge(musicGain, masterGain));
  check('A4 ambienceGain -> masterGain', hasEdge(ambienceGain, masterGain));
  check('A5 sfxGain -> masterGain', hasEdge(sfxGain, masterGain));
  check('A6 masterGain -> destination (only bus to destination)', hasEdge(masterGain, ac.destination)
    && !hasEdge(musicGain, ac.destination) && !hasEdge(ambienceGain, ac.destination) && !hasEdge(sfxGain, ac.destination));
  check('A7 default bus levels applied at creation (0.8/0.7/0.6/0.9)',
    masterGain.gain.value === 0.8 && musicGain.gain.value === 0.7
    && ambienceGain.gain.value === 0.6 && sfxGain.gain.value === 0.9,
    [masterGain.gain.value, musicGain.gain.value, ambienceGain.gain.value, sfxGain.gain.value].join('/'));
  const edgesBefore = ac.edges.length;
  G.sfx.hit();
  const toneGain = ac.created.filter((n) => n.kind === 'gain').slice(-1)[0];
  check('A8 tone() gain connects to sfxGain, not destination',
    hasEdge(toneGain, sfxGain) && !ac.edges.slice(edgesBefore).some((e) => e.to === ac.destination));
  check('A9 one oscillator started per tone() call', ac.starts.filter((s) => s.node.kind === 'oscillator').length === 1);
  G.sfx.win();
  check('A10 sfx.win schedules 4 tones (4 oscillators started)',
    ac.starts.filter((s) => s.node.kind === 'oscillator').length === 5, 'got ' + ac.starts.length);
}

// ============ B: volume clamping + persistence pre-AC ============
{
  const { G } = boot({ audio: 'fake' });
  check('B1 defaults are the frozen levels {0.8,0.7,0.6,0.9,muted:false}',
    JSON.stringify(G.getAudioLevels()) === JSON.stringify({ master: 0.8, music: 0.7, ambience: 0.6, sfx: 0.9, muted: false }),
    JSON.stringify(G.getAudioLevels()));
  G.setMasterVolume(2);
  G.setMusicVolume(-0.5);
  G.setAmbienceVolume(0.6);
  G.setSfxVolume(0.5);
  check('B2 out-of-range volumes clamp to 0..1 before any AC exists',
    G.getAudioLevels().master === 1 && G.getAudioLevels().music === 0
    && G.getAudioLevels().ambience === 0.6 && G.getAudioLevels().sfx === 0.5,
    JSON.stringify(G.getAudioLevels()));
  G.setMasterVolume('junk');
  G.setSfxVolume(NaN);
  G.setMusicVolume(undefined);
  check('B3 non-numeric volumes are ignored (stored levels unchanged)',
    G.getAudioLevels().master === 1 && G.getAudioLevels().sfx === 0.5 && G.getAudioLevels().music === 0);
  check('B4 no AC created by volume setters alone', FakeAudioContext.instances.length === 0);
  const ac = G.audio();
  const gains = ac.created.filter((n) => n.kind === 'gain');
  check('B5 pre-AC levels applied to bus gains at creation (1/0/0.6/0.5)',
    gains[0].gain.value === 1 && gains[1].gain.value === 0
    && gains[2].gain.value === 0.6 && gains[3].gain.value === 0.5,
    gains.map((g) => g.gain.value).join('/'));
  G.setSfxVolume(0.25);
  check('B6 setSfxVolume after creation updates the live sfxGain', gains[3].gain.value === 0.25);
  G.setMasterVolume(0.4);
  check('B7 setMasterVolume after creation updates the live masterGain', gains[0].gain.value === 0.4);
}

// ============ C: mute gating ============
{
  const { G, elements } = boot({ audio: 'fake' });
  G.setMuted(true);
  check('C1 setMuted(true): isMuted true + mute button label "Muted"',
    G.isMuted() === true && elements.muteBtn._lbl.textContent === 'Muted',
    elements.muteBtn._lbl.textContent);
  check('C2 no AC created while muted (sfx + audio() calls)', (() => {
    G.sfx.hit(); G.sfx.win(); G.sfx.boss(); G.audio();
    return FakeAudioContext.instances.length === 0;
  })());
  check('C3 no nodes scheduled while muted', FakeAudioContext.instances.length === 0);
  G.toggleMute();
  check('C4 toggleMute unmutes + label back to "Sound"',
    G.isMuted() === false && elements.muteBtn._lbl.textContent === 'Sound');
  G.sfx.hit();
  check('C5 AC created on first tone after unmute', FakeAudioContext.instances.length === 1);
  const ac = FakeAudioContext.instances[0];
  const masterGain = ac.created.filter((n) => n.kind === 'gain')[0];
  G.setMuted(true);
  check('C6 mute on a live context silences the master bus (gain 0)', masterGain.gain.value === 0);
  G.setMuted(false);
  check('C7 unmute restores the stored master level (0.8)', masterGain.gain.value === 0.8);
  // Mute must not create an AC on a fresh boot even via the bare audio() path.
  const boot2 = boot({ audio: 'fake' });
  boot2.G.setMuted(true);
  boot2.G.audio();
  check('C8 muted audio() returns null and creates nothing',
    boot2.G.audio() === null && FakeAudioContext.instances.length === 0);
}

// ============ D: suspend / resume / audioReady ============
{
  const { G } = boot({ audio: 'fake' });
  check('D1 audioReady() false with no AC', G.audioReady() === false);
  check('D2 suspend/resume with no AC never throw', (() => { try { G.suspendAudio(); G.resumeAudio(); return true; } catch (e) { return false; } })());
  const ac = G.audio();
  check('D3 audio() resumes the suspended fake AC (state running)', ac.state === 'running');
  check('D4 audioReady() true once running', G.audioReady() === true);
  G.suspendAudio();
  check('D5 suspendAudio() suspends the AC', ac.state === 'suspended' && ac.suspended === 1);
  check('D6 audioReady() false while suspended', G.audioReady() === false);
  G.resumeAudio();
  check('D7 resumeAudio() resumes the AC', ac.state === 'running' && ac.resumed === 2);
  G.setMuted(true);
  G.suspendAudio();
  const resumedBefore = ac.resumed;
  G.resumeAudio();
  check('D8 resumeAudio() refuses while muted (state + count unchanged)',
    ac.state === 'suspended' && ac.resumed === resumedBefore);
  G.setMuted(false);
  G.resumeAudio();
  check('D9 resumeAudio() works again after unmute', ac.state === 'running');
}

// ============ E: failure modes ============
{
  // E1: no AudioContext at all — the full game still plays.
  const { G } = boot({ audio: 'none' });
  let threw = null;
  try {
    G.startGame();
    for (let i = 0; i < 10; i++) G.tryMove(1, 0);
    G.drinkPotion();
    G.draw(16);
    LEGACY_SFX.forEach((name) => G.sfx[name]());
    G.setMuted(true); G.setMuted(false);
    G.setMasterVolume(0.5); G.suspendAudio(); G.resumeAudio();
  } catch (e) { threw = e; }
  check('E1 no AudioContext: start + 10 moves + potion + draw + all sfx + volume/mute/suspend, zero throws',
    threw === null, threw ? String(threw) : 'clean');
  check('E2 no AudioContext: game reaches playing state', G.gameState === 'playing', String(G.gameState));
  check('E3 no AudioContext: audio() returns null, audioReady() false',
    G.audio() === null && G.audioReady() === false);

  // E4: AC constructor throws.
  const b4 = boot({ audio: 'throwing' });
  let threw4 = null;
  try {
    b4.G.startGame();
    for (let i = 0; i < 5; i++) b4.G.tryMove(0, 1);
    LEGACY_SFX.forEach((name) => b4.G.sfx[name]());
  } catch (e) { threw4 = e; }
  check('E4 throwing AC constructor: game plays, all sfx no-op, zero throws',
    threw4 === null && b4.G.audio() === null, threw4 ? String(threw4) : 'clean');

  // E5: resume() rejects — swallowed, 0 unhandled rejections (checked at exit).
  const b5 = boot({ audio: 'rejectResume' });
  let threw5 = null;
  let ac5 = null;
  try {
    ac5 = b5.G.audio();
    for (let i = 0; i < 5; i++) b5.G.tryMove(1, 0);
    LEGACY_SFX.forEach((name) => b5.G.sfx[name]());
  } catch (e) { threw5 = e; }
  check('E5 rejecting resume(): audio() + moves + sfx, zero throws',
    threw5 === null && !!ac5, threw5 ? String(threw5) : 'clean');
  check('E6 rejecting resume(): AC stays suspended, audioReady() false',
    ac5 && ac5.state === 'suspended' && b5.G.audioReady() === false);

  // E7: createGain throws — buses never build, tones silently no-op.
  const b7 = boot({ audio: 'throwGain' });
  let threw7 = null;
  let ac7 = null;
  try {
    ac7 = b7.G.audio();
    LEGACY_SFX.forEach((name) => b7.G.sfx[name]());
    b7.G.setSfxVolume(0.3);
  } catch (e) { threw7 = e; }
  check('E7 createGain throws: audio() + all sfx + volume set, zero throws', threw7 === null,
    threw7 ? String(threw7) : 'clean');
  check('E8 createGain throws: no oscillator/gain nodes ever scheduled',
    ac7 && ac7.starts.length === 0 && ac7.created.filter((n) => n.kind === 'gain').length === 0,
    ac7 ? ac7.starts.length + ' starts' : 'no AC');
}

// ============ F: legacy sfx surface ============
{
  const { G } = boot({ audio: 'none' });
  const names = Object.keys(G.sfx).sort();
  check('F1 sfx object still holds exactly the 11 legacy effects',
    JSON.stringify(names) === JSON.stringify(LEGACY_SFX.slice().sort()), names.join(','));
  check('F2 every legacy sfx is a function', LEGACY_SFX.every((n) => typeof G.sfx[n] === 'function'));
  let threw = null;
  try { LEGACY_SFX.forEach((n) => G.sfx[n]()); } catch (e) { threw = e; }
  check('F3 all 11 legacy sfx callable with no AC, zero throws', threw === null);
  check('F4 tone() keeps its exact 6-arg signature', G.tone.length === 6, 'tone.length=' + G.tone.length);
  check('F5 audio API surface present (isMuted, volumes, levels, suspend/resume, ready)',
    ['isMuted', 'setMasterVolume', 'setMusicVolume', 'setAmbienceVolume', 'setSfxVolume',
     'getAudioLevels', 'suspendAudio', 'resumeAudio', 'audioReady']
      .every((fn) => typeof G[fn] === 'function'));
}

// ============ G: synth primitives ============
{
  const { G } = boot({ audio: 'fake' });
  check('G1 synth primitives are globals',
    ['synthNoiseBuffer', 'synthNoiseBurst', 'synthPluck', 'synthPad', 'synthThump', 'synthShimmer']
      .every((fn) => typeof G[fn] === 'function'));
  const ac = new FakeAudioContext();
  const dest = ac.createGain();
  const nodesBefore = ac.created.length;
  // G2: deterministic seeded noise.
  const b1 = G.synthNoiseBuffer(ac, 7);
  const b2 = G.synthNoiseBuffer(ac, 7);
  const b3 = G.synthNoiseBuffer(ac, 8);
  const d1 = b1.getChannelData(0);
  const d2 = b2.getChannelData(0);
  const d3 = b3.getChannelData(0);
  let same = b1.length === 44100 && d1.length === 44100;
  let diff = false;
  for (let i = 0; i < d1.length; i++) {
    if (d1[i] !== d2[i]) same = false;
    if (d1[i] !== d3[i]) diff = true;
  }
  check('G2 noiseBuffer same seed => identical samples (44100, deterministic)', same);
  check('G3 noiseBuffer different seed => different samples', diff);
  check('G4 noiseBuffer with no AC returns null', G.synthNoiseBuffer(null, 1) === null);
  check('G5 noiseBuffer samples stay in [-1, 1]',
    (() => { for (let i = 0; i < d1.length; i++) if (d1[i] < -1 || d1[i] > 1) return false; return true; })());
  // G6: each primitive routes to the given destination and schedules nodes.
  const primCalls = [
    ['noiseBurst', () => G.synthNoiseBurst(ac, dest, { dur: 0.2, freq: 800, vol: 0.2 })],
    ['pluck', () => G.synthPluck(ac, dest, { freq: 440, dur: 0.3, vol: 0.2 })],
    ['pad', () => G.synthPad(ac, dest, { freqs: [110, 165], dur: 1, vol: 0.1 })],
    ['thump', () => G.synthThump(ac, dest, { freq: 90, dur: 0.2, vol: 0.2 })],
    ['shimmer', () => G.synthShimmer(ac, dest, { freq: 1200, dur: 0.5, vol: 0.1 })],
  ];
  primCalls.forEach(([name, fn]) => {
    const e0 = ac.edges.length;
    const s0 = ac.starts.length;
    let threw = null;
    try { fn(); } catch (e) { threw = e; }
    const routed = ac.edges.slice(e0).some((e) => e.to === dest);
    check('G6 ' + name + ' routes to the given destination + schedules nodes, no throw',
      threw === null && routed && ac.starts.length > s0, threw ? String(threw) : '');
  });
  // G7: null dest / missing opts / no AC are silent no-ops.
  const n0 = ac.created.length;
  let threw7 = null;
  try {
    G.synthNoiseBurst(null, dest, {});
    G.synthPluck(ac, null, { freq: 440 });
    G.synthThump(ac, null);
    G.synthShimmer(null, null);
  } catch (e) { threw7 = e; }
  check('G7a null dest / null AC: no throw, zero nodes created',
    threw7 === null && ac.created.length === n0, threw7 ? String(threw7) : (ac.created.length - n0) + ' nodes');
  let threw7b = null;
  try {
    G.synthPad(ac, dest);
    G.synthNoiseBurst(ac, dest, null);
  } catch (e) { threw7b = e; }
  check('G7b missing opts with a valid dest: no throw (defaults apply)',
    threw7b === null, threw7b ? String(threw7b) : 'clean');
  // G8: synth never consumes the gameplay RNG.
  G.RNG.setSeed(99);
  const stateBefore = G.RNG._state;
  G.synthNoiseBuffer(ac, 42);
  G.synthNoiseBurst(ac, dest, { seed: 5 });
  G.synthPluck(ac, dest, { freq: 330 });
  G.synthPad(ac, dest, { freqs: [55, 82.5] });
  G.synthThump(ac, dest, {});
  G.synthShimmer(ac, dest, {});
  check('G8 synth calls leave the gameplay RNG stream untouched',
    G.RNG._state === stateBefore && G.RNG._runSeed === 99);
  // G9: synth source never references the gameplay RNG or Math.random.
  const synthText = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'synth.js'), 'utf8');
  check('G9 synth.js source has no gameplay-RNG / Math.random reference',
    !/RNG\.|RNG\[|getRunSeed\(|Math\.random/.test(synthText));
  check('G10 fake-audio.cjs is the shared stub (FakeAudioContext exported)',
    typeof FakeAudioContext === 'function' && typeof makeMinimalDocument === 'function');
  void nodesBefore;
}

// ---------- finish: let rejected-resume promises surface, then report ----------
setTimeout(() => {
  check('E9 rejecting resume(): 0 unhandled rejections after the run', unhandledRejections === 0,
    unhandledRejections + ' rejection(s)');
  console.log(failures.length
    ? '\nPHASE 6 WS-1 FAILING: ' + failures.length + ' — ' + failures.join(', ')
    : '\nALL PHASE 6 WS-1 CHECKS PASS (' + passes + ' checks)');
  process.exit(failures.length ? 1 : 0);
}, 50);
