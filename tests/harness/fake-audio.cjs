'use strict';
// THE MOSSY CRYPT — Phase 6 shared fake AudioContext (WS-1).
//
// A stub AudioContext recording every node creation (oscillator / gain /
// bufferSource / biquad), every connect() edge, every start()/stop() call
// and every scheduled AudioParam call — so harnesses can assert bus
// routing, volumes, mute gating and scheduler behaviour WITHOUT real
// audio. Shared by the WS-1..4 harnesses and the Phase 6 integration
// harness; each harness installs it as sandbox.AudioContext (the game
// reads window.AudioContext, and sandbox.window === sandbox).
//
// Usage:
//   const { FakeAudioContext } = require('./fake-audio.cjs');
//   FakeAudioContext.resetInstances();
//   sandbox.AudioContext = FakeAudioContext;   // before vm.runInContext
//   ... run the game ...
//   const ac = FakeAudioContext.instances[0]; // the context the game made
//   ac.edges   // [{from, to}] — node objects, compare by .kind/.id
//   ac.created // every node, in creation order
//   ac.starts / ac.stops // [{node, t}]
//
// Failure modes for the failure-mode tests:
//   new FakeAudioContext({ resumeRejects: true }) — resume() returns a
//     rejected promise (mirrors mc-baseline.cjs Context D, F-04).
//   new FakeAudioContext({ throwOnCreate: 'gain' }) — createGain throws.
//   Or install a class whose constructor throws (no AudioContext at all
//   is the plain `AudioContext: undefined` sandbox case).
//
// The minimal document stub below (makeMinimalDocument) is the shared
// approach for harnesses that only need the DOM surface audio.js touches
// (getElementById('muteBtn') + .lbl label + setAttribute). Harnesses
// that boot the whole game use their own fuller stub (modelled on
// mc-phase5-integration.cjs) and only borrow the element factory here.
//
//   node tests/harness/mc-phase6-ws1.cjs
let _nextNodeId = 1;

function makeParam() {
  const calls = [];
  const p = {
    value: 0,
    _calls: calls,
    setValueAtTime(v, t) { calls.push({ m: 'setValueAtTime', v, t }); p.value = v; return p; },
    linearRampToValueAtTime(v, t) { calls.push({ m: 'linearRampToValueAtTime', v, t }); p.value = v; return p; },
    exponentialRampToValueAtTime(v, t) { calls.push({ m: 'exponentialRampToValueAtTime', v, t }); p.value = v; return p; },
    cancelScheduledValues(t) { calls.push({ m: 'cancelScheduledValues', t }); return p; },
  };
  return p;
}

function makeNode(ac, kind) {
  const node = {
    kind,
    id: _nextNodeId++,
    _ac: ac,
    connect(dest) {
      ac.edges.push({ from: node, to: dest });
      return dest;
    },
    disconnect() {},
    start(t) { ac.starts.push({ node, t }); },
    stop(t) { ac.stops.push({ node, t }); },
  };
  if (kind === 'oscillator') {
    node.type = 'sine';
    node.frequency = makeParam();
    node.detune = makeParam();
  }
  if (kind === 'gain') {
    node.gain = makeParam();
  }
  if (kind === 'bufferSource') {
    node.buffer = null;
    node.loop = false;
    node.playbackRate = makeParam();
  }
  if (kind === 'biquad') {
    node.type = 'lowpass';
    node.frequency = makeParam();
    node.Q = makeParam();
    node.gain = makeParam();
  }
  if (kind === 'destination') {
    // destination has no start/stop in the real API; keep connect only.
    delete node.start;
    delete node.stop;
  }
  ac.created.push(node);
  return node;
}

class FakeAudioContext {
  constructor(opts) {
    opts = opts || {};
    this.sampleRate = 44100;
    this.currentTime = 0;
    this.state = 'suspended';
    this.resumeRejects = !!opts.resumeRejects;
    this.throwOnCreate = opts.throwOnCreate || null;
    this.created = [];
    this.edges = [];
    this.starts = [];
    this.stops = [];
    this.buffers = [];
    this.resumed = 0;
    this.suspended = 0;
    this.destination = makeNode(this, 'destination');
    FakeAudioContext.instances.push(this);
  }

  // Advance the fake clock (schedulers read currentTime).
  tick(dt) { this.currentTime += dt; return this.currentTime; }

  resume() {
    this.resumed++;
    if (this.resumeRejects) return Promise.reject(new Error('FakeAudioContext resume denied'));
    this.state = 'running';
    return Promise.resolve();
  }

  suspend() {
    this.suspended++;
    this.state = 'suspended';
    return Promise.resolve();
  }

  createOscillator() {
    if (this.throwOnCreate === 'oscillator') throw new Error('FakeAudioContext createOscillator failed');
    return makeNode(this, 'oscillator');
  }

  createGain() {
    if (this.throwOnCreate === 'gain') throw new Error('FakeAudioContext createGain failed');
    return makeNode(this, 'gain');
  }

  createBufferSource() {
    if (this.throwOnCreate === 'bufferSource') throw new Error('FakeAudioContext createBufferSource failed');
    return makeNode(this, 'bufferSource');
  }

  createBiquadFilter() {
    if (this.throwOnCreate === 'biquad') throw new Error('FakeAudioContext createBiquadFilter failed');
    return makeNode(this, 'biquad');
  }

  createBuffer(numChannels, length, sampleRate) {
    if (this.throwOnCreate === 'buffer') throw new Error('FakeAudioContext createBuffer failed');
    const channels = [];
    for (let c = 0; c < numChannels; c++) channels.push(new Float32Array(length));
    const buf = {
      numberOfChannels: numChannels,
      length,
      sampleRate: sampleRate || this.sampleRate,
      duration: length / (sampleRate || this.sampleRate),
      getChannelData: (ch) => channels[ch],
      _channels: channels,
    };
    this.buffers.push(buf);
    return buf;
  }
}

// Every context the game constructs, in order. Reset between boots so a
// harness can index instances[0] for its own boot.
FakeAudioContext.instances = [];
FakeAudioContext.resetInstances = () => { FakeAudioContext.instances.length = 0; };

function makeFakeAudioContext(opts) {
  return new FakeAudioContext(opts);
}

// ---------- minimal document stub (audio surface only) ----------
// Element factory: textContent, style, classList, addEventListener,
// setAttribute, querySelector('.lbl') for the mute button label child.
function makeMinimalElement(id) {
  const lbl = {
    textContent: 'Sound',
    setAttribute() {},
  };
  const el = {
    id,
    textContent: '',
    innerHTML: '',
    style: {},
    children: [],
    _cls: new Set(),
    _attrs: {},
    _handlers: {},
    classList: {
      add: (c) => el._cls.add(c),
      remove: (c) => el._cls.delete(c),
      contains: (c) => el._cls.has(c),
    },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    setAttribute: (k, v) => { el._attrs[k] = v; },
    getAttribute: (k) => el._attrs[k],
    querySelector: (sel) => (sel === '.lbl' && id === 'muteBtn' ? lbl : null),
    getContext: () => null,
    _lbl: lbl,
  };
  return el;
}

function makeMinimalDocument(ids) {
  const elements = {};
  (ids || ['muteBtn']).forEach((id) => { elements[id] = makeMinimalElement(id); });
  return {
    _elements: elements,
    getElementById: (id) => elements[id] || makeMinimalElement(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: (tag) => makeMinimalElement('dyn-' + tag),
    title: 'The Mossy Crypt',
  };
}

module.exports = {
  FakeAudioContext,
  makeFakeAudioContext,
  makeMinimalElement,
  makeMinimalDocument,
};
