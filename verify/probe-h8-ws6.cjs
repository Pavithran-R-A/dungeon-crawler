'use strict';
// WS-6 independent re-probe of the documented WS-3 H8 measurement artifact
// (see docs/release/PHASE6-INTEGRATION.md §5). Boots the integrated game
// with the shared fake AudioContext, starts a run, descends to floor 10
// (Duchess), drives the music sequencer, and prints the first
// triangle-oscillator frequencies. The WS-3 harness H8 reads the FIRST
// triangle note and expects the Duchess root (293.66); on the integrated
// tree the first notes are the achievement fanfare (523/659/784/1046)
// because descending to floor 10 unlocks `delver`, and the Duchess root
// follows. If the output shows the fanfare head followed by 293.66, H8's
// failure is a measurement artifact, not a game defect.
// Throwaway probe — not a harness. Usage: node verify/probe-h8-ws6.cjs
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const { gameScript } = require(path.join(ROOT, 'tests/harness/load-game.cjs'));
const { FakeAudioContext } = require(path.join(ROOT, 'tests/harness/fake-audio.cjs'));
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
function makeEl(id) {
  const el = { id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90, value: '',
    _cls: new Set(), _handlers: {},
    classList: { add: (c) => el._cls.add(c), remove: (c) => el._cls.delete(c), contains: (c) => el._cls.has(c) },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
    setAttribute: (k, v) => { el['attr:' + k] = v; },
    getAttribute: (k) => el['attr:' + k],
    querySelector: () => null, focus: () => {} };
  return el;
}
const elements = {};
['game','log','hud','stage','startScreen','endScreen','startBtn','againBtn','drinkBtn','hpnum','hpfill','floorNum','goldNum','killNum','weapName','atkNum','potNum','endTitle','endSub','sumFloor','sumKills','sumGold','sumTurns','runSummaryLine','newAchievementsLine','touch','muteBtn','canvasError','canvasErrorDetail','canvasRetryBtn','canvasContinueBtn','diffName','classSelect','consBomb','consBandage','consSmoke','merchantOverlay','merchantGold','merchantStock','merchantBuy0','merchantBuy1','merchantBuy2','merchantRerollBtn','merchantCloseBtn','audioSettings','volMaster','volMusic','volAmbience','volSfx','volMasterOut','volMusicOut','volAmbienceOut','volSfxOut','seedInput','dailyBtn','dailyInfo','buildSummaryLine','deathRecapLine','competenceLine','personalBestsLine','objectiveLine'].forEach((id) => { elements[id] = makeEl(id); });
elements.endScreen._cls.add('hidden');
elements.merchantOverlay._cls.add('hidden');
elements.canvasError._cls.add('hidden');
elements.volMaster.value = '80'; elements.volMusic.value = '70';
elements.volAmbience.value = '60'; elements.volSfx.value = '90';
const store = {};
const lsStub = { getItem: (k) => (typeof store[k] === 'string' ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const liveIntervals = new Set();
const intervalFns = new Map();
function fireTimers(rounds) {
  for (let r = 0; r < rounds; r++) {
    FakeAudioContext.instances.forEach((inst) => { if (typeof inst.tick === 'function') inst.tick(0.1); });
    [...liveIntervals].forEach((id) => { const fn = intervalFns.get(id); if (fn) { try { fn(); } catch (e) {} } });
  }
}
const sandbox = { console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
  setTimeout, clearTimeout,
  setInterval: (fn, ms, ...rest) => { const id = setInterval(fn, ms, ...rest); liveIntervals.add(id); intervalFns.set(id, fn); return id; },
  clearInterval: (id) => { liveIntervals.delete(id); intervalFns.delete(id); clearInterval(id); },
  performance: { now: () => 0 },
  document: { getElementById: (id) => elements[id] || makeEl(id), querySelector: () => null, querySelectorAll: () => [],
    addEventListener: () => {}, createElement: () => makeEl('dyn'), title: 'The Mossy Crypt', visibilityState: 'visible' },
  navigator: { getGamepads: () => [] }, window: null, localStorage: lsStub,
  addEventListener: () => {}, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
  AudioContext: FakeAudioContext, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1 };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox, { filename: 'ws6-probe-h8' });
const G = sandbox;

const triFreq = (ac) => ac.starts
  .filter((s) => s.node.kind === 'oscillator' && s.node.type === 'triangle')
  .map((s) => {
    const f = s.node.frequency;
    const last = f._calls && f._calls.length ? f._calls[f._calls.length - 1].v : f.value;
    return Math.round(last * 100) / 100;
  });

G.startGame();
G.floorNum = 9; G.descend();
fireTimers(20);
const ac = FakeAudioContext.instances[0];
const freqs = triFreq(ac);
console.log('first triangle freqs after descend to floor 10:', JSON.stringify(freqs.slice(0, 12)));
console.log('Duchess root 293.66 present:', freqs.some((f) => Math.abs(f - 293.66) < 0.01));
console.log('achievement fanfare head 523/659/784/1046 present:', [523, 659, 784, 1046].every((v) => freqs.includes(v)));
console.log('floor:', G.floorNum, '| isBossFloor(10):', G.isBossFloor(10));
console.log('total connect edges:', ac.edges.length, '| edges into destination:', ac.edges.filter((e) => e.to === ac.destination).length);
process.exit(0);
