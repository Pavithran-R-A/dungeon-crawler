/*
 * src/presentation/ambience.js
 * Defines: AMBIENCE_BIOMES, AMBIENCE_DEFAULT_BIOME, startAmbience,
 *   stopAmbience, setAmbienceBiome
 * Uses: audio, AC, muted (presentation/audio.js); ambienceGain
 *   (presentation/audio.js — WS-1 bus; until it lands, layers fall
 *   back to ac.destination)
 * Phase 6 (WS-3): NEW in Phase 6. Crypt soundscape — low drone, wind,
 *   drips and distant rumble, retuned per biome. All layers are
 *   cosmetic: drip/rumble timing uses a small local mulberry32
 *   (seeded, cosmetic only) and NEVER the gameplay RNG. Everything is
 *   a no-op without an AudioContext and never throws.
 */
"use strict";

/* Per-biome table (frozen by the Phase 6 design, §2). droneFreq is the
   drone fundamental in Hz (a second oscillator sits ~1.3% sharp, so
   the two beat slowly against each other); windCutoff is the wind
   bandpass centre in Hz; dripRate / rumbleRate are dimensionless
   multipliers on the base drip interval (1.5–4.5 s) and the base
   rumble interval (20–40 s) — above 1 means more frequent. Unknown
   biome ids fall back to the Mossy Crypt row, never throw. */
var AMBIENCE_BIOMES = {
  "mossy-crypt":    { droneFreq: 55, windCutoff: 400, dripRate: 1.0,  rumbleRate: 1.0 },
  "flooded-halls":  { droneFreq: 49, windCutoff: 700, dripRate: 1.7,  rumbleRate: 0.8 },
  "ember-deep":     { droneFreq: 62, windCutoff: 300, dripRate: 0.45, rumbleRate: 1.6 },
  "fungal-grotto":  { droneFreq: 58, windCutoff: 550, dripRate: 1.2,  rumbleRate: 0.6 },
  "bone-cathedral": { droneFreq: 52, windCutoff: 350, dripRate: 0.8,  rumbleRate: 1.3 }
};
var AMBIENCE_DEFAULT_BIOME = "mossy-crypt";
var AMBIENCE_TICK_MS = 250;

function ambienceBiome(biomeId){
  var row = AMBIENCE_BIOMES[biomeId];
  return row || AMBIENCE_BIOMES[AMBIENCE_DEFAULT_BIOME];
}

/* Cosmetic PRNG (mulberry32) — seeded once, local state, never the
   gameplay RNG. Deterministic per page load, so the drip pattern is
   stable across runs in the same session. */
var __ambienceSeed = 0x6d2b79f5;
function __ambienceRnd(){
  __ambienceSeed = (__ambienceSeed + 0x6d2b79f5) | 0;
  var t = Math.imul(__ambienceSeed ^ (__ambienceSeed >>> 15), __ambienceSeed | 1);
  t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/* Runtime state. nodes[] holds every started node so stopAmbience can
   silence them all; timer is the drip/rumble scheduler. */
var __ambience = { running: false, biomeId: AMBIENCE_DEFAULT_BIOME,
                   timer: null, nodes: [], droneOsc: [], droneGain: null,
                   windFilter: null, nextDrip: 2, nextRumble: 25 };

function __ambienceAc(){
  return (typeof AC !== "undefined") ? AC : null;
}

/* WS-1's ambience bus when it exists; the raw destination until then
   (pre-integration the game still has sound, just no bus split). */
function ambienceDest(ac){
  try{
    if(typeof ambienceGain !== "undefined" && ambienceGain) return ambienceGain;
  }catch(e){}
  return ac.destination;
}

/* 2 s of seeded white noise for the wind layer. Prefers WS-1's shared
   synthNoiseBuffer (same seed, same output) and falls back to the local
   copy when synth.js is absent — the local copy is byte-identical
   mulberry32 output, so the fallback sounds the same. */
function __ambienceNoiseBuffer(ac){
  try{
    if(typeof synthNoiseBuffer === "function"){
      var shared = synthNoiseBuffer(ac, 0xC0FFEE);
      if(shared) return shared;
    }
  }catch(e){ /* fall through to the local copy */ }
  try{
    var len = Math.floor(ac.sampleRate * 2);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var data = buf.getChannelData(0);
    var s = 0xC0FFEE, i, t;
    for(i = 0; i < len; i++){
      s = (s + 0x6d2b79f5) | 0;
      t = Math.imul(s ^ (s >>> 15), s | 1);
      t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
      data[i] = (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
    }
    return buf;
  }catch(e){ return null; }
}

/* One drip: a short sine plip, 500–1400 Hz, sliding down. */
function __ambiencePlip(ac){
  try{
    var t = ac.currentTime;
    var freq = 500 + __ambienceRnd() * 900;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.55), t + 0.14);
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g); g.connect(ambienceDest(ac));
    o.start(t); o.stop(t + 0.2);
  }catch(e){}
}

/* One distant rumble: a low sine thump sliding 48 -> 28 Hz. */
function __ambienceRumble(ac){
  try{
    var t = ac.currentTime;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(48, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 1.4);
    g.gain.setValueAtTime(0.10, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    o.connect(g); g.connect(ambienceDest(ac));
    o.start(t); o.stop(t + 1.6);
  }catch(e){}
}

/* Scheduler tick (every AMBIENCE_TICK_MS): counts the drip/rumble
   countdowns down and fires when they elapse. */
function __ambienceTick(){
  var ac = __ambienceAc();
  if(!ac || !__ambience.running) return;
  var row = ambienceBiome(__ambience.biomeId);
  __ambience.nextDrip -= AMBIENCE_TICK_MS / 1000;
  __ambience.nextRumble -= AMBIENCE_TICK_MS / 1000;
  if(__ambience.nextDrip <= 0){
    __ambiencePlip(ac);
    __ambience.nextDrip = (1.5 + __ambienceRnd() * 3.0) / row.dripRate;
  }
  if(__ambience.nextRumble <= 0){
    __ambienceRumble(ac);
    __ambience.nextRumble = (20 + __ambienceRnd() * 20) / row.rumbleRate;
  }
}

/* Start the soundscape for a biome. Starting twice only retunes the
   running layers (no doubled drone, no second scheduler). A muted
   game never creates an AudioContext here. */
function startAmbience(biomeId){
  try{
    if(typeof muted !== "undefined" && muted) return;
    var ac = audio();
    if(!ac) return;
    var row = ambienceBiome(biomeId);
    __ambience.biomeId = AMBIENCE_BIOMES[biomeId] ? biomeId : AMBIENCE_DEFAULT_BIOME;
    if(__ambience.running){ setAmbienceBiome(__ambience.biomeId); return; }
    var dest = ambienceDest(ac);
    var t = ac.currentTime;
    // Drone: two detuned sines through a drone gain, breathed by a
    // slow LFO on that gain.
    var droneGain = ac.createGain();
    droneGain.gain.setValueAtTime(0.045, t);
    droneGain.connect(dest);
    var lfo = ac.createOscillator(), lfoGain = ac.createGain();
    lfo.type = "sine"; lfo.frequency.setValueAtTime(0.07, t);
    lfoGain.gain.setValueAtTime(0.02, t);
    lfo.connect(lfoGain); lfoGain.connect(droneGain.gain);
    var o1 = ac.createOscillator(), o2 = ac.createOscillator();
    o1.type = "sine"; o2.type = "sine";
    o1.frequency.setValueAtTime(row.droneFreq, t);
    o2.frequency.setValueAtTime(row.droneFreq * 1.013, t);
    o1.connect(droneGain); o2.connect(droneGain);
    // Wind: looped noise through a bandpass, swept by a slow LFO on
    // the filter frequency.
    var windGain = ac.createGain();
    windGain.gain.setValueAtTime(0.035, t);
    windGain.connect(dest);
    var filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(row.windCutoff, t);
    filter.Q.setValueAtTime(0.8, t);
    filter.connect(windGain);
    var noise = ac.createBufferSource();
    noise.buffer = __ambienceNoiseBuffer(ac);
    noise.loop = true;
    noise.connect(filter);
    var sweep = ac.createOscillator(), sweepGain = ac.createGain();
    sweep.type = "sine"; sweep.frequency.setValueAtTime(0.05, t);
    sweepGain.gain.setValueAtTime(150, t);
    sweep.connect(sweepGain); sweepGain.connect(filter.frequency);
    __ambience.nodes = [o1, o2, lfo, noise, sweep];
    __ambience.droneOsc = [o1, o2];
    __ambience.droneGain = droneGain;
    __ambience.windFilter = filter;
    o1.start(t); o2.start(t); lfo.start(t); noise.start(t); sweep.start(t);
    __ambience.nextDrip = (1.5 + __ambienceRnd() * 3.0) / row.dripRate;
    __ambience.nextRumble = (20 + __ambienceRnd() * 20) / row.rumbleRate;
    __ambience.timer = setInterval(__ambienceTick, AMBIENCE_TICK_MS);
    __ambience.running = true;
  }catch(e){ /* ambience must never break the game */ }
}

/* Retune the running layers to a biome. When nothing is running the
   biome is just remembered for the next startAmbience. Unknown ids
   fall back to the Mossy Crypt row, never throw. */
function setAmbienceBiome(biomeId){
  try{
    var row = ambienceBiome(biomeId);
    __ambience.biomeId = AMBIENCE_BIOMES[biomeId] ? biomeId : AMBIENCE_DEFAULT_BIOME;
    if(!__ambience.running) return;
    var ac = __ambienceAc();
    if(!ac) return;
    var t = ac.currentTime;
    if(__ambience.droneOsc[0]) __ambience.droneOsc[0].frequency.setValueAtTime(row.droneFreq, t);
    if(__ambience.droneOsc[1]) __ambience.droneOsc[1].frequency.setValueAtTime(row.droneFreq * 1.013, t);
    if(__ambience.windFilter) __ambience.windFilter.frequency.setValueAtTime(row.windCutoff, t);
  }catch(e){}
}

/* Silence everything and clear the scheduler. Safe to call when
   nothing is running; leaves no timer behind. */
function stopAmbience(){
  try{
    if(__ambience.timer !== null){
      try{ clearInterval(__ambience.timer); }catch(e){}
      __ambience.timer = null;
    }
    var ac = __ambienceAc();
    var t = ac ? ac.currentTime : 0;
    var i;
    for(i = 0; i < __ambience.nodes.length; i++){
      try{ __ambience.nodes[i].stop(t); }catch(e){}
    }
    __ambience.nodes = [];
    __ambience.droneOsc = [];
    __ambience.droneGain = null;
    __ambience.windFilter = null;
    __ambience.running = false;
  }catch(e){}
}
