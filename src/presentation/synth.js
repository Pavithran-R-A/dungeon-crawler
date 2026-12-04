/* src/presentation/synth.js
 *
 * Globals defined: synthNoiseBuffer, synthNoiseBurst, synthPluck,
 *   synthPad, synthThump, synthShimmer
 * Globals used: Math
 * NEW in Phase 6 (WS-1): WebAudio synthesis primitives for the Phase 6
 * sound set (sfx.js, ambience.js, music.js). Pure functions: every
 * primitive takes an explicit AudioContext and destination node, returns
 * void, and is try/catch-guarded so a missing/failed node is a silent
 * no-op, never a throw. No primitive touches the gameplay RNG (RNG),
 * game state, or any global besides its arguments. The seeded noise uses
 * mulberry32 — the same PRNG family as src/core/rng.js — but its own
 * local stream, cosmetic only; it never consumes gameplay randomness.
 */
"use strict";

/* ---- Seeded PRNG (mulberry32, same family as src/core/rng.js) ---- */
function synthMulberry32(seed){
  var a = (seed >>> 0) || 1;
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---- Small option helpers (never throw on missing/mistyped opts) ---- */
function synthNum(o, key, fallback){
  var v = (o && typeof o[key] === "number") ? o[key] : fallback;
  return isNaN(v) ? fallback : v;
}
function synthGainEnv(g, t, vol, dur){
  // Exponential ramps cannot start from (or target) 0 in real WebAudio,
  // so floor the start value; the ramp target is already 0.001.
  var v = vol;
  if(!(v > 0)) v = 0.001;
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
}
function synthStartStop(node, t, dur){
  node.start(t);
  node.stop(t + dur + 0.02);
}

/* ---- noiseBuffer(ac, seed): deterministic 1s white-noise buffer ----
 * Same seed => identical samples (prove it in the harness). Returns
 * null when the context cannot make a buffer. */
function synthNoiseBuffer(ac, seed){
  try{
    if(!ac || typeof ac.createBuffer !== "function") return null;
    var rate = ac.sampleRate || 44100;
    var len = rate;
    var buf = ac.createBuffer(1, len, rate);
    var data = buf.getChannelData(0);
    var rand = synthMulberry32(seed);
    for(var i = 0; i < len; i++) data[i] = rand() * 2 - 1;
    return buf;
  }catch(e){ return null; }
}

/* ---- noiseBurst(ac, dest, {dur, filterType, freq, q, vol, slideTo, seed})
 * Filtered noise hit: wind gusts, drips' splash, impacts, shimmer tails. */
function synthNoiseBurst(ac, dest, o){
  try{
    if(!ac || !dest) return;
    var dur = Math.max(0.01, synthNum(o, "dur", 0.3));
    var vol = synthNum(o, "vol", 0.15);
    var t = ac.currentTime || 0;
    var src = ac.createBufferSource();
    src.buffer = synthNoiseBuffer(ac, synthNum(o, "seed", 12345));
    var filt = ac.createBiquadFilter();
    filt.type = o && typeof o.filterType === "string" ? o.filterType : "bandpass";
    filt.frequency.setValueAtTime(synthNum(o, "freq", 1200), t);
    var slideTo = synthNum(o, "slideTo", 0);
    if(slideTo > 0) filt.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    filt.Q.setValueAtTime(synthNum(o, "q", 1), t);
    var g = ac.createGain();
    synthGainEnv(g, t, vol, dur);
    src.connect(filt); filt.connect(g); g.connect(dest);
    synthStartStop(src, t, dur);
  }catch(e){}
}

/* ---- pluck(ac, dest, {freq, dur, vol, type})
 * Karplus-strong-ish pluck: triangle oscillator + fast decay, with a
 * quiet octave harmonic for body. Menu motifs, coin ticks, UI blips. */
function synthPluck(ac, dest, o){
  try{
    if(!ac || !dest) return;
    var dur = Math.max(0.01, synthNum(o, "dur", 0.3));
    var vol = synthNum(o, "vol", 0.15);
    var freq = synthNum(o, "freq", 440);
    if(!(freq > 0)) freq = 440;
    var type = (o && typeof o.type === "string") ? o.type : "triangle";
    var t = ac.currentTime || 0;
    var g = ac.createGain();
    synthGainEnv(g, t, vol, dur);
    g.connect(dest);
    var osc = ac.createOscillator();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    osc.connect(g); synthStartStop(osc, t, dur);
    var harm = ac.createOscillator();
    harm.type = type; harm.frequency.setValueAtTime(freq * 2, t);
    var hg = ac.createGain();
    var hv = vol * 0.3; if(!(hv > 0)) hv = 0.001;
    hg.gain.setValueAtTime(hv, t);
    hg.gain.exponentialRampToValueAtTime(0.001, t + dur);
    harm.connect(hg); hg.connect(dest);
    synthStartStop(harm, t, dur);
  }catch(e){}
}

/* ---- pad(ac, dest, {freqs, dur, vol, attack})
 * Detuned sine stack with a slow attack and slow release: drones,
 * boss swells, victory beds. freqs is an array of Hz. */
function synthPad(ac, dest, o){
  try{
    if(!ac || !dest) return;
    // Duck-type the array: callers may pass an array from another realm
    // (harness / vm sandbox), where instanceof Array would fail.
    var freqs = (o && o.freqs && typeof o.freqs.length === "number") ? o.freqs : [110];
    if(freqs.length === 0) freqs = [110];
    var dur = Math.max(0.05, synthNum(o, "dur", 2));
    var vol = synthNum(o, "vol", 0.1);
    var attack = Math.max(0.01, Math.min(synthNum(o, "attack", 0.4), dur));
    var t = ac.currentTime || 0;
    var g = ac.createGain();
    var v = vol; if(!(v > 0)) v = 0.001;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(v, t + attack);
    g.gain.setValueAtTime(v, t + dur - 0.05 > t + attack ? t + dur - 0.05 : t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    g.connect(dest);
    for(var i = 0; i < freqs.length; i++){
      var f = freqs[i];
      if(!(f > 0)) continue;
      var osc = ac.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, t);
      // Detune neighbours by a few cents so the stack breathes.
      if(osc.detune && typeof osc.detune.setValueAtTime === "function"){
        try{ osc.detune.setValueAtTime((i % 2 === 0 ? 4 : -4) * (i + 1), t); }catch(e2){}
      }
      osc.connect(g); synthStartStop(osc, t, dur);
    }
  }catch(e){}
}

/* ---- thump(ac, dest, {freq, dur, vol})
 * Sine drop for drums and heavy impacts: pitch falls ~60% over dur. */
function synthThump(ac, dest, o){
  try{
    if(!ac || !dest) return;
    var dur = Math.max(0.01, synthNum(o, "dur", 0.25));
    var vol = synthNum(o, "vol", 0.2);
    var freq = synthNum(o, "freq", 90);
    if(!(freq > 0)) freq = 90;
    var t = ac.currentTime || 0;
    var osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(freq * 0.4, 1), t + dur);
    var g = ac.createGain();
    synthGainEnv(g, t, vol, dur);
    osc.connect(g); g.connect(dest);
    synthStartStop(osc, t, dur);
  }catch(e){}
}

/* ---- shimmer(ac, dest, {freq, dur, vol})
 * High sine cluster (f, 1.5f, 2.02f) with a slow decay: relic glints,
 * achievement sparkles, secret-room reveals. */
function synthShimmer(ac, dest, o){
  try{
    if(!ac || !dest) return;
    var dur = Math.max(0.05, synthNum(o, "dur", 1));
    var vol = synthNum(o, "vol", 0.08);
    var freq = synthNum(o, "freq", 1200);
    if(!(freq > 0)) freq = 1200;
    var t = ac.currentTime || 0;
    var ratios = [1, 1.5, 2.02];
    for(var i = 0; i < ratios.length; i++){
      var osc = ac.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * ratios[i], t);
      var g = ac.createGain();
      synthGainEnv(g, t, vol / ratios.length, dur);
      osc.connect(g); g.connect(dest);
      synthStartStop(osc, t, dur);
    }
  }catch(e){}
}
