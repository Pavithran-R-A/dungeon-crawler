'use strict';
// THE MOSSY CRYPT — Phase 6 WS-3 harness (ambience + music).
//
// Proves, in the vm-loaded game script (load-game.cjs) plus the two new
// WS-3 modules appended in WS-5 load order (audio.js -> ambience.js ->
// music.js), with an inline fake AudioContext stub (the shared
// fake-audio.cjs does not exist in this worktree yet — WS-1 owns it):
//
//   A. Ambience layers route through ambienceGain (drone + wind gains
//      connect to the WS-1 bus when it exists; they fall back to
//      ac.destination when it does not).
//   B. Per-biome table covers all 5 biome ids (mossy-crypt,
//      flooded-halls, ember-deep, fungal-grotto, bone-cathedral) with
//      sane values; an unknown biome id falls back to the Mossy Crypt
//      default, never throws.
//   C. Drip scheduler starts/stops cleanly: exactly one live interval
//      after start, none after stop, none leaked across a second
//      start; drips actually fire when the scheduler is driven.
//   D. Music note tables are deterministic: the menu motif schedules
//      the identical frequency sequence on two fresh boots.
//   E. Boss theme root differs per boss (king A / duchess D /
//      matriarch F / sporemother G / sovereign C).
//   F. Start/stop lifecycle: starting a theme twice leaves one live
//      timer; stop clears it; starting a theme stops the previous one.
//   G. Everything is callable with no AudioContext at all — zero
//      throws, including the real hooks (startGame, descend,
//      loseGame, winGame, keydown menu-music start).
//   H. Hook wiring: keydown on the start screen starts menu music
//      (once); startGame stops it and starts ambience; descend to a
//      boss floor plays the intro + boss theme and retunes ambience;
//      descend to a non-boss floor stops boss music and retunes
//      ambience; loseGame schedules the death line; winGame schedules
//      the victory arpeggio.
//   I. Source rules: new files use var / function declarations /
//      "use strict", no Math.random, no gameplay RNG.
//
// The fake AC records every node creation, connect() edge, param
// write, and start/stop call, so routing and scheduling are asserted
// from evidence, not from the source text. Timers are stubbed and
// driven by hand (no real waiting); the fake clock is advanced
// explicitly.
//
// Usage: node tests/harness/mc-phase6-ws3.cjs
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
const script = gameScript()
  + '\n// ---- src/presentation/ambience.js ----\n'
  + fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'ambience.js'), 'utf8')
  + '\n// ---- src/presentation/music.js ----\n'
  + fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'music.js'), 'utf8');

// ---------- recording canvas context (Proxy: any method logs its name) ----------
const ctxCalls = [];
const ctxProxy = new Proxy({}, {
  get: (t, p) => {
    if (p === 'createRadialGradient' || p === 'createLinearGradient') {
      return (...a) => { ctxCalls.push({ m: p, args: a }); return { addColorStop: () => {} }; };
    }
    if (p === 'getImageData') return () => ({ data: [0, 0, 0, 255] });
    if (p === 'measureText') return () => ({ width: 10 });
    if (typeof p === 'string') return (...a) => { ctxCalls.push({ m: p, args: a }); };
    return undefined;
  },
  set: () => true,
});

// ---------- stub DOM (modeled on mc-phase5-integration.cjs) ----------
function makeEl(id) {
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
    getContext: () => ctxProxy,
    querySelector: () => null,
    setAttribute: () => {},
  };
  return el;
}

function boot(opts) {
  opts = opts || {};
  // --- fake AudioContext: records nodes, connects, params, starts ---
  const rec = { nodes: [], connects: [], params: [], starts: [], stops: [], ac: null };
  let nextId = 1;
  function param() {
    const p = {
      value: 0, _firstSet: null,
      // A ramp call overwrites .value in this stub (as it would the
      // scheduled value), so start() reports the FIRST set value —
      // the note's real pitch — not the ramp target.
      setValueAtTime(v, t) { p.value = v; if (p._firstSet === null) p._firstSet = v; rec.params.push({ v, t }); },
      linearRampToValueAtTime(v, t) { p.value = v; rec.params.push({ v, t, kind: 'lin' }); },
      exponentialRampToValueAtTime(v, t) { p.value = v; rec.params.push({ v, t, kind: 'exp' }); },
    };
    return p;
  }
  function node(kind) {
    const n = {
      __kind: kind, __id: kind + '#' + (nextId++),
      connect(dest) { rec.connects.push([n.__id, dest && dest.__id ? dest.__id : 'destination']); },
      disconnect() {},
      start(t) {
        rec.starts.push({ id: n.__id, kind, type: n.type || null,
          freq: n.frequency ? (n.frequency._firstSet !== null ? n.frequency._firstSet : n.frequency.value) : null, t: t || 0 });
      },
      stop(t) { rec.stops.push({ id: n.__id, kind, t: t || 0 }); },
    };
    if (kind === 'oscillator') { n.type = 'sine'; n.frequency = param(); }
    if (kind === 'gain') { n.gain = param(); }
    if (kind === 'filter') { n.type = 'bandpass'; n.frequency = param(); n.Q = param(); }
    if (kind === 'bufferSource') { n.buffer = null; n.loop = false; }
    return n;
  }
  class FakeAC {
    constructor() {
      this.currentTime = 0; this.state = 'running'; this.sampleRate = 44100;
      this.destination = { __kind: 'destination', __id: 'destination' };
      rec.ac = this;
    }
    createOscillator() { const n = node('oscillator'); rec.nodes.push(n); return n; }
    createGain() { const n = node('gain'); rec.nodes.push(n); return n; }
    createBiquadFilter() { const n = node('filter'); rec.nodes.push(n); return n; }
    createBufferSource() { const n = node('bufferSource'); rec.nodes.push(n); return n; }
    createBuffer(ch, len, sr) {
      return { numberOfChannels: ch, length: len, sampleRate: sr,
        getChannelData: () => new Float32Array(len) };
    }
    resume() { return { catch() {} }; }
    suspend() { return { catch() {} }; }
  }
  // --- stubbed timers: captured, driven by hand, leak-counted ---
  const timers = {};
  let timerSeq = 0, intervalCalls = 0, clearCalls = 0;
  const liveTimers = () => Object.keys(timers).filter((id) => !timers[id].cleared);
  // --- WS-1 buses (simulated: fake gain nodes the modules must route through) ---
  const ambienceGain = node('gain'); ambienceGain.__id = 'ambienceGain';
  const musicGain = node('gain'); musicGain.__id = 'musicGain';

  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName',
    'atkNum', 'potNum', 'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold',
    'sumTurns', 'runSummaryLine', 'newAchievementsLine', 'touch',
    'muteBtn', 'canvasError', 'canvasErrorDetail', 'canvasRetryBtn', 'canvasContinueBtn',
    'diffName', 'classSelect', 'consBomb', 'consBandage', 'consSmoke',
    'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn',
    'seedInput', 'dailyBtn', 'deathRecapLine', 'competenceLine', 'personalBestsLine'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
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
  const sandbox = {
    console,
    Math, JSON, parseInt, parseFloat, isNaN, isFinite, Float32Array,
    setTimeout, clearTimeout,
    setInterval: (fn, ms) => { timerSeq++; timers[timerSeq] = { fn, ms, cleared: false }; intervalCalls++; return timerSeq; },
    clearInterval: (id) => { if (timers[id]) timers[id].cleared = true; clearCalls++; },
    performance: { now: () => 0 },
    document: documentStub,
    navigator: { getGamepads: () => [] },
    window: null,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    AudioContext: opts.noAC ? undefined : FakeAC,
    ambienceGain, musicGain,
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'phase6-ws3' });
  // Drive every live stubbed timer once, advancing the fake clock.
  const drive = (n, dt) => {
    for (let i = 0; i < n; i++) {
      if (rec.ac) rec.ac.currentTime += dt;
      for (const id of liveTimers()) {
        if (!timers[id].cleared) timers[id].fn();
      }
    }
  };
  const counts = () => ({ intervalCalls, clearCalls, live: liveTimers().length });
  return { G: sandbox, elements, rec, timers, liveTimers, drive, counts, docHandlers };
}

// Helpers over the recording.
const oscStarts = (rec, type) => rec.starts.filter((s) => s.kind === 'oscillator' && (!type || s.type === type));
const connectsTo = (rec, id) => rec.connects.filter((c) => c[1] === id).length;

// ============ A: ambience routing ============
{
  const { G, rec } = boot();
  G.startAmbience('mossy-crypt');
  check('A1 startAmbience creates drone oscillators at 55 / 55.7 Hz',
    oscStarts(rec, 'sine').some((s) => s.freq === 55)
    && oscStarts(rec, 'sine').some((s) => Math.abs(s.freq - 55.715) < 0.01),
    oscStarts(rec, 'sine').map((s) => s.freq).join(','));
  check('A2 drone + wind gains connect through ambienceGain',
    connectsTo(rec, 'ambienceGain') >= 2,
    connectsTo(rec, 'ambienceGain') + ' edges into ambienceGain');
  check('A3 wind uses a looped noise buffer source into a bandpass filter',
    rec.nodes.some((n) => n.__kind === 'bufferSource' && n.loop === true)
    && rec.nodes.some((n) => n.__kind === 'filter'),
    'bufferSources: ' + rec.nodes.filter((n) => n.__kind === 'bufferSource').length
    + ', filters: ' + rec.nodes.filter((n) => n.__kind === 'filter').length);
  check('A4 music notes route through musicGain (menu motif)',
    (() => {
      const b = boot();
      b.G.startMenuMusic();
      b.drive(30, 0.2);
      return connectsTo(b.rec, 'musicGain') >= 1;
    })());
}

// ============ B: per-biome table + unknown-id fallback ============
{
  const { G } = boot();
  const table = G.AMBIENCE_BIOMES;
  const ids = ['mossy-crypt', 'flooded-halls', 'ember-deep', 'fungal-grotto', 'bone-cathedral'];
  check('B1 per-biome table covers all 5 biome ids',
    ids.every((id) => table && table[id]), Object.keys(table || {}).join(','));
  check('B2 every biome row has sane {droneFreq, windCutoff, dripRate, rumbleRate}',
    ids.every((id) => {
      const r = table[id];
      return typeof r.droneFreq === 'number' && r.droneFreq >= 30 && r.droneFreq <= 80
        && typeof r.windCutoff === 'number' && r.windCutoff >= 100 && r.windCutoff <= 1000
        && typeof r.dripRate === 'number' && r.dripRate > 0
        && typeof r.rumbleRate === 'number' && r.rumbleRate > 0;
    }));
  check('B3 biome rows differ (not five copies of one row)',
    new Set(ids.map((id) => JSON.stringify(table[id]))).size === 5);
  const b2 = boot();
  let threw = false;
  try {
    b2.G.startAmbience('no-such-biome');
    b2.G.setAmbienceBiome('also-not-a-biome');
  } catch (e) { threw = true; }
  check('B4 unknown biome id never throws and falls back to Mossy Crypt',
    !threw && b2.G.__ambience.biomeId === 'mossy-crypt'
    && oscStarts(b2.rec, 'sine').some((s) => s.freq === 55),
    'biomeId=' + b2.G.__ambience.biomeId);
  check('B5 setAmbienceBiome retunes a running drone (flooded-halls = 49 Hz)',
    (() => {
      const b = boot();
      b.G.startAmbience('mossy-crypt');
      const before = b.rec.params.length;
      b.G.setAmbienceBiome('flooded-halls');
      return b.rec.params.slice(before).some((p) => p.v === 49)
        && b.G.__ambience.biomeId === 'flooded-halls';
    })());
}

// ============ C: drip scheduler lifecycle ============
{
  const b = boot();
  b.G.startAmbience('mossy-crypt');
  check('C1 startAmbience leaves exactly one live interval (the scheduler)',
    b.counts().live === 1, 'live=' + b.counts().live);
  const before = oscStarts(b.rec, 'sine').filter((s) => s.freq >= 500 && s.freq <= 1400).length;
  b.drive(200, 0.25); // 50 s of simulated scheduler time
  const plips = oscStarts(b.rec, 'sine').filter((s) => s.freq >= 500 && s.freq <= 1400).length - before;
  check('C2 drips fire while the scheduler runs (plips in 500-1400 Hz)',
    plips >= 5, plips + ' plips in 50 s');
  const rumbles = oscStarts(b.rec, 'sine').filter((s) => s.freq === 48).length;
  check('C3 distant rumble fires at least once in 100 s of scheduler time',
    (() => { b.drive(200, 0.25); return oscStarts(b.rec, 'sine').filter((s) => s.freq === 48).length >= 1; })(),
    rumbles + ' rumbles after first 50 s');
  b.G.startAmbience('ember-deep'); // second start: retune, no new timer
  check('C4 starting ambience twice leaves one live interval (no leak)',
    b.counts().live === 1 && b.counts().intervalCalls === 1,
    'live=' + b.counts().live + ', setInterval calls=' + b.counts().intervalCalls);
  const clearsBefore = b.counts().clearCalls;
  b.G.stopAmbience();
  check('C5 stopAmbience clears the scheduler (no live interval, clearInterval called)',
    b.counts().live === 0 && b.counts().clearCalls > clearsBefore,
    'live=' + b.counts().live + ', clearCalls=' + b.counts().clearCalls);
  check('C6 stopAmbience is idempotent (second stop is a no-op, still no timer)',
    (() => { try { b.G.stopAmbience(); return b.counts().live === 0; } catch (e) { return false; } })());
}

// ============ D: menu motif determinism ============
function menuFreqs() {
  const b = boot();
  b.G.startMenuMusic();
  b.drive(160, 0.2); // 32 s: a full 64-step loop at 0.45 s/step
  return oscStarts(b.rec, 'triangle').map((s) => s.freq);
}
{
  const seq1 = menuFreqs();
  const seq2 = menuFreqs();
  check('D1 menu motif schedules the identical frequency sequence on two fresh boots',
    seq1.length > 0 && JSON.stringify(seq1) === JSON.stringify(seq2),
    seq1.length + ' notes: ' + seq1.slice(0, 8).join(','));
  check('D2 menu motif is the frozen 16-note A-minor table (16 events, loop repeats)',
    (() => {
      const b = boot();
      return b.G.MENU_MOTIF.length === 16
        && b.G.MENU_MOTIF.every((ev) => ev[0] >= 0 && ev[0] < 64 && ev[1] > 0)
        && seq1.length >= 16; // at least one full loop played
    })(),
    'table=' + boot().G.MENU_MOTIF.length + ' events');
  check('D3 menu motif notes are all in A minor (A/C/D/E/G)',
    (() => {
      const allowed = [110, 164.81, 196, 220, 261.63, 329.63, 440];
      return seq1.every((f) => allowed.indexOf(f) !== -1);
    })());
}

// ============ E: boss theme root per boss ============
{
  const ROOTS = { king: 110, duchess: 146.83, matriarch: 174.61, sporemother: 196, sovereign: 130.81 };
  let allOk = true, detail = [];
  for (const bossId of Object.keys(ROOTS)) {
    const b = boot();
    b.G.startBossMusic(bossId);
    b.drive(20, 0.2); // 4 s: covers steps 0-13, first pluck at step 1
    const plucks = oscStarts(b.rec, 'triangle').map((s) => s.freq);
    const firstPluck = plucks[0];
    const ok = typeof firstPluck === 'number' && Math.abs(firstPluck - ROOTS[bossId] * 2) < 0.01;
    if (!ok) allOk = false;
    detail.push(bossId + '=' + firstPluck);
  }
  check('E1 boss theme first pluck is root x2 for every boss (root differs per boss)',
    allOk, detail.join(', '));
  check('E2 boss theme thump sits on the root (quarter-note pulse)',
    (() => {
      const b = boot();
      b.G.startBossMusic('matriarch');
      b.drive(20, 0.2);
      return oscStarts(b.rec, 'sine').some((s) => Math.abs(s.freq - 174.61) < 0.01);
    })());
  check('E3 unknown boss id falls back to the Bone King root (A, 110 Hz)',
    (() => {
      const b = boot();
      b.G.startBossMusic('no-such-boss');
      b.drive(20, 0.2);
      const plucks = oscStarts(b.rec, 'triangle').map((s) => s.freq);
      return plucks.length > 0 && Math.abs(plucks[0] - 220) < 0.01;
    })());
  check('E4 boss intro schedules a saw swell + drum hits (one-shot, no timer)',
    (() => {
      const b = boot();
      b.G.bossIntro('duchess');
      const saws = oscStarts(b.rec, 'sawtooth');
      return saws.length >= 3 && b.counts().live === 0;
    })());
}

// ============ F: music start/stop lifecycle ============
{
  const b = boot();
  b.G.startMenuMusic();
  check('F1 startMenuMusic leaves exactly one live interval', b.counts().live === 1);
  b.G.startMenuMusic(); // second start while playing: no-op
  check('F2 starting the same theme twice leaves one live interval',
    b.counts().live === 1 && b.counts().intervalCalls === 1,
    'live=' + b.counts().live + ', setInterval calls=' + b.counts().intervalCalls);
  b.G.startBossMusic('king'); // new theme stops the old one
  check('F3 starting a boss theme stops the menu theme (still one live interval)',
    b.counts().live === 1 && b.G.__music.theme === 'boss',
    'theme=' + b.G.__music.theme);
  b.G.startBossMusic('duchess');
  check('F4 starting a second boss theme still leaves one live interval',
    b.counts().live === 1 && b.counts().intervalCalls === 3,
    'live=' + b.counts().live + ', setInterval calls=' + b.counts().intervalCalls);
  b.G.stopMusic();
  check('F5 stopMusic clears the sequencer timer', b.counts().live === 0);
  check('F6 stopMusic is idempotent', (() => { try { b.G.stopMusic(); return b.counts().live === 0; } catch (e) { return false; } })());
  check('F7 death sequence schedules a descending 4-note line, then silence (no timer)',
    (() => {
      const d = boot();
      d.G.playDeathSequence();
      const notes = oscStarts(d.rec, 'sawtooth').map((s) => s.freq);
      return JSON.stringify(notes) === JSON.stringify([220, 196, 164.81, 110]) && d.counts().live === 0;
    })(),
    'got: ' + (() => { const d = boot(); d.G.playDeathSequence(); return oscStarts(d.rec, 'sawtooth').map((s) => s.freq).join(','); })());
  check('F8 victory arpeggio opens with the sfx.win notes, then rises',
    (() => {
      const d = boot();
      d.G.playVictoryMusic();
      const notes = oscStarts(d.rec, 'triangle').map((s) => s.freq);
      return notes.length >= 7
        && notes[0] === 523.25 && notes[1] === 659.25 && notes[2] === 783.99 && notes[3] === 1046.5
        && notes[4] > notes[3] && d.counts().live === 0;
    })());
}

// ============ G: no AudioContext at all — zero throws ============
{
  const b = boot({ noAC: true });
  const calls = [
    ['startAmbience', () => b.G.startAmbience('mossy-crypt')],
    ['stopAmbience', () => b.G.stopAmbience()],
    ['setAmbienceBiome', () => b.G.setAmbienceBiome('ember-deep')],
    ['startMenuMusic', () => b.G.startMenuMusic()],
    ['stopMusic', () => b.G.stopMusic()],
    ['startBossMusic', () => b.G.startBossMusic('king')],
    ['bossIntro', () => b.G.bossIntro('duchess')],
    ['playDeathSequence', () => b.G.playDeathSequence()],
    ['playVictoryMusic', () => b.G.playVictoryMusic()],
  ];
  let threw = null;
  for (const [name, fn] of calls) { try { fn(); } catch (e) { threw = name + ': ' + e.message; break; } }
  check('G1 all WS-3 calls are no-ops (zero throws) with no AudioContext',
    threw === null, threw || 'no throw');
  check('G2 no timers leak with no AudioContext', b.counts().live === 0);
  let hookThrew = null;
  try {
    b.G.startGame();
    b.G.floorNum = 4; b.G.descend();
    b.G.loseGame();
  } catch (e) { hookThrew = 'run/death path: ' + e.message; }
  check('G3 startGame + descend + loseGame play with no AudioContext (zero throws)',
    hookThrew === null, hookThrew || 'no throw');
  let winThrew = null;
  try {
    const w = boot({ noAC: true });
    w.G.startGame();
    w.G.winGame();
  } catch (e) { winThrew = e.message; }
  check('G4 winGame plays with no AudioContext (zero throws)', winThrew === null, winThrew || 'no throw');
  check('G5 keydown menu-music start is a no-op with no AudioContext',
    (() => {
      try {
        const w = boot({ noAC: true });
        w.docHandlers.keydown[0]({ key: 'x', preventDefault() {}, repeat: false });
        return w.counts().live === 0;
      } catch (e) { return false; }
    })());
}

// ============ H: hook wiring through the real game paths ============
{
  const b = boot();
  const keydown = b.docHandlers.keydown[0];
  check('H0 a keydown handler is registered', typeof keydown === 'function');
  keydown({ key: 'x', preventDefault() {}, repeat: false });
  check('H1 keydown on the start screen starts menu music (once)',
    b.G.__music.theme === 'menu' && b.counts().live === 1,
    'theme=' + b.G.__music.theme + ', live=' + b.counts().live);
  keydown({ key: 'x', preventDefault() {}, repeat: false });
  check('H2 a second keydown does not start a second menu theme',
    b.counts().live === 1 && b.counts().intervalCalls === 1);
  b.G.startGame();
  check('H3 startGame stops menu music and starts ambience',
    b.G.__music.theme === null && b.G.__ambience.running === true
    && b.G.__ambience.biomeId === 'mossy-crypt' && b.counts().live === 1,
    'theme=' + b.G.__music.theme + ', ambience=' + b.G.__ambience.running
    + ', biome=' + b.G.__ambience.biomeId + ', live=' + b.counts().live);
  b.G.floorNum = 4;
  b.G.descend(); // -> floor 5, Bone King
  check('H4 descend to a boss floor plays intro + boss theme, ambience stays mossy',
    b.G.floorNum === 5 && b.G.__music.theme === 'boss'
    && oscStarts(b.rec, 'sawtooth').some((s) => s.freq === 110) // intro pad on the Bone King root
    && b.G.__ambience.biomeId === 'mossy-crypt',
    'floor=' + b.G.floorNum + ', theme=' + b.G.__music.theme);
  b.G.descend(); // -> floor 6, flooded halls, non-boss
  check('H5 descend past the boss floor stops boss music, ambience retunes to flooded',
    b.G.floorNum === 6 && b.G.__music.theme === null
    && b.G.__ambience.biomeId === 'flooded-halls'
    && b.rec.params.some((p) => p.v === 49),
    'floor=' + b.G.floorNum + ', theme=' + b.G.__music.theme
    + ', biome=' + b.G.__ambience.biomeId);
  b.G.loseGame();
  check('H6 loseGame schedules the death line and stops the theme',
    (() => {
      const notes = oscStarts(b.rec, 'sawtooth').map((s) => s.freq);
      return notes.slice(-4).join(',') === '220,196,164.81,110' && b.G.__music.theme === null;
    })(),
    'last saw notes: ' + oscStarts(b.rec, 'sawtooth').map((s) => s.freq).slice(-4).join(','));
  const w = boot();
  w.G.startGame();
  w.G.winGame();
  check('H7 winGame schedules the victory arpeggio and stops the theme',
    (() => {
      // winGame plays sfx.win first (integer triangle freqs
      // 523/659/784/1046); the arpeggio follows with .25/.99
      // fractional freqs — find it after the sfx notes.
      const notes = oscStarts(w.rec, 'triangle').map((s) => s.freq);
      const at = notes.indexOf(523.25);
      const arp = at === -1 ? [] : notes.slice(at);
      return arp.length >= 11 && arp[0] === 523.25 && arp[1] === 659.25
        && arp[2] === 783.99 && arp[3] === 1046.5 && arp[6] === 2093
        && w.G.__music.theme === null;
    })(),
    'triangle notes: ' + oscStarts(w.rec, 'triangle').map((s) => s.freq).join(','));
  check('H8 descend to floor 10 (Duchess) uses her root, floor 15 the Matriarch',
    (() => {
      const d = boot();
      d.G.startGame();
      d.G.floorNum = 9; d.G.descend(); // floor 10
      d.drive(20, 0.2);
      const plucks10 = oscStarts(d.rec, 'triangle').map((s) => s.freq);
      const ok10 = plucks10.length > 0 && Math.abs(plucks10[0] - 146.83 * 2) < 0.01;
      const before15 = oscStarts(d.rec, 'triangle').length;
      d.G.floorNum = 14; d.G.descend(); // floor 15
      d.drive(20, 0.2);
      const newPlucks = oscStarts(d.rec, 'triangle').slice(before15).map((s) => s.freq);
      const ok15 = newPlucks.length > 0 && newPlucks.some((f) => Math.abs(f - 174.61 * 2) < 0.01);
      return ok10 && ok15;
    })());
}

// ============ I: source rules ============
{
  const amb = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'ambience.js'), 'utf8');
  const mus = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'music.js'), 'utf8');
  check('I1 new files start with "use strict"',
    amb.indexOf('"use strict"') !== -1 && mus.indexOf('"use strict"') !== -1);
  check('I2 new files use var / function declarations only (no let/const)',
    !/\b(let|const)\b/.test(amb) && !/\b(let|const)\b/.test(mus));
  check('I3 no Math.random and no gameplay RNG in the new files',
    (() => {
      // Strip comments first: the header docs mention "gameplay RNG"
      // in prose ("never the gameplay RNG") — only code use counts.
      const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      const a = strip(amb), m = strip(mus);
      return a.indexOf('Math.random') === -1 && m.indexOf('Math.random') === -1
        && !/\bRNG\b/.test(a) && !/\brnd\s*\(/.test(a)
        && !/\bRNG\b/.test(m) && !/\brnd\s*\(/.test(m);
    })());
  check('I4 new files never touch game state, turn costs or log text',
    amb.indexOf('logMsg') === -1 && mus.indexOf('logMsg') === -1
    && amb.indexOf('floorNum') === -1 && mus.indexOf('floorNum') === -1
    && amb.indexOf('turnCount') === -1 && mus.indexOf('turnCount') === -1);
  check('I5 hook call sites are guarded (typeof fn === "function")',
    (() => {
      const input = fs.readFileSync(path.join(ROOT, 'src', 'platform', 'input.js'), 'utf8');
      const turn = fs.readFileSync(path.join(ROOT, 'src', 'core', 'turn-engine.js'), 'utf8');
      const iface = fs.readFileSync(path.join(ROOT, 'src', 'presentation', 'interface.js'), 'utf8');
      return input.indexOf('typeof stopMusic === "function"') !== -1
        && input.indexOf('typeof startAmbience === "function"') !== -1
        && input.indexOf('typeof startMenuMusic === "function"') !== -1
        && turn.indexOf('typeof setAmbienceBiome === "function"') !== -1
        && turn.indexOf('typeof bossIntro === "function"') !== -1
        && turn.indexOf('typeof startBossMusic === "function"') !== -1
        && iface.indexOf('typeof playDeathSequence === "function"') !== -1
        && iface.indexOf('typeof playVictoryMusic === "function"') !== -1;
    })());
}

console.log(failures.length
  ? '\nPHASE 6 WS-3 FAILING: ' + failures.length + ' — ' + failures.join(', ')
  : '\nALL PHASE 6 WS-3 CHECKS PASS (' + passes + ' checks)');
process.exit(failures.length ? 1 : 0);
