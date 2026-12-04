/*
 * src/presentation/music.js
 * Defines: MENU_MOTIF, BOSS_ROOTS, BOSS_PATTERN, DEATH_SEQUENCE,
 *   VICTORY_ARPEGGIO, startMenuMusic, stopMusic, startBossMusic,
 *   bossIntro, playDeathSequence, playVictoryMusic
 * Uses: audio, AC, muted (presentation/audio.js); musicGain
 *   (presentation/audio.js — WS-1 bus; until it lands, music falls
 *   back to ac.destination)
 * Phase 6 (WS-3): NEW in Phase 6. Procedural music — a step sequencer
 *   with lookahead scheduling (100 ms tick, 200 ms lookahead) over
 *   frozen deterministic note tables. No randomness in any melody.
 *   Everything is a no-op without an AudioContext and never throws.
 */
"use strict";

/* --- Frozen note tables (deterministic arrays; no randomness) --- */

/* Menu motif: sparse A-minor plucks, 8 bars of 8 eighth-note steps
   (64 steps), step 0.45 s, ~29 s per loop. Each entry is
   [step, freqHz, durSec]. A2 110 / E3 164.81 / G3 196 / A3 220 /
   C4 261.63 / E4 329.63 / A4 440. */
var MENU_STEP_DUR = 0.45;
var MENU_MOTIF = [
  [0, 220.00, 0.9], [6, 329.63, 0.9], [10, 261.63, 0.9], [14, 220.00, 0.9],
  [16, 164.81, 0.9], [22, 196.00, 0.9], [26, 220.00, 0.9], [30, 261.63, 0.9],
  [32, 329.63, 0.9], [38, 440.00, 0.9], [42, 329.63, 0.9], [46, 261.63, 0.9],
  [48, 220.00, 0.9], [54, 196.00, 0.9], [58, 164.81, 0.9], [62, 110.00, 1.6]
];

/* Boss roots (Hz): Bone King A2, Drowned Duchess D3, Ember Matriarch
   F3, Spore Mother G3, Crypt Sovereign C3. Boss ids are the combat
   ids — "king" for the Bone King (src/combat/enemies.js), the rest
   from BOSS_TABLE (src/combat/bosses.js). Unknown ids fall back to
   the Bone King root. */
var BOSS_ROOTS = {
  king: 110.00, duchess: 146.83, matriarch: 174.61,
  sporemother: 196.00, sovereign: 130.81
};

/* Boss theme: driving pulse, 4 bars of 8 eighth-note steps (32 steps),
   step 0.28 s (~107 BPM), looping. Each entry is [step, kind, mult]
   where mult scales the boss root — "thump" is a quarter-note sine
   drop on the even steps, "pluck" an off-beat triangle note. The
   pattern is identical for every boss; only the root differs. */
var BOSS_STEP_DUR = 0.28;
var BOSS_PATTERN = [
  [0, "thump", 1], [1, "pluck", 2], [2, "thump", 1], [3, "pluck", 1.5],
  [4, "thump", 1], [5, "pluck", 2], [6, "thump", 1], [7, "pluck", 3],
  [8, "thump", 1], [9, "pluck", 2], [10, "thump", 1], [11, "pluck", 1.5],
  [12, "thump", 1], [13, "pluck", 2.5], [14, "thump", 1], [15, "pluck", 2],
  [16, "thump", 1], [17, "pluck", 3], [18, "thump", 1], [19, "pluck", 2],
  [20, "thump", 1], [21, "pluck", 1.5], [22, "thump", 1], [23, "pluck", 2],
  [24, "thump", 1], [25, "pluck", 2], [26, "thump", 1], [27, "pluck", 3],
  [28, "thump", 1], [29, "pluck", 2], [30, "thump", 1], [31, "pluck", 1.5]
];

/* Death sequence: a descending 4-note line (A3 G3 E3 A2), then
   silence. Each entry is [offsetSec, freqHz, durSec]. One-shot. */
var DEATH_SEQUENCE = [
  [0.0, 220.00, 0.55], [0.65, 196.00, 0.55],
  [1.3, 164.81, 0.55], [1.95, 110.00, 1.4]
];

/* Victory music: a rising arpeggio that EXTENDS the existing sfx.win
   notes (C5 523.25 / E5 659.25 / G5 783.99 / C6 1046.50) upward
   through E6 / G6 / C7, then closes on a held tonic chord. Each
   entry is [offsetSec, freqHz, durSec]. One-shot. */
var VICTORY_ARPEGGIO = [
  [0.0, 523.25, 0.22], [0.13, 659.25, 0.22], [0.26, 783.99, 0.22],
  [0.39, 1046.50, 0.22], [0.52, 1318.51, 0.22], [0.65, 1567.98, 0.22],
  [0.78, 2093.00, 0.3],
  [1.1, 523.25, 0.9], [1.1, 659.25, 0.9], [1.1, 783.99, 0.9], [1.1, 1046.50, 0.9]
];

/* --- Sequencer state --- */
var __music = { theme: null, events: null, stepDur: 0, len: 0,
                loop: false, root: 0, step: 0, nextTime: 0, timer: null };

function __musicAc(){
  return (typeof AC !== "undefined") ? AC : null;
}

/* WS-1's music bus when it exists; the raw destination until then
   (pre-integration the game still has sound, just no bus split). */
function musicDest(ac){
  try{
    if(typeof musicGain !== "undefined" && musicGain) return musicGain;
  }catch(e){}
  return ac.destination;
}

/* One pitched note through the music bus. */
function __musicNote(freq, t, dur, type, vol){
  var ac = __musicAc();
  if(!ac) return;
  try{
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(musicDest(ac));
    o.start(t); o.stop(t + dur + 0.02);
  }catch(e){}
}

/* One drum thump: a sine dropping to half its start frequency. */
function __musicThump(freq, t, vol){
  var ac = __musicAc();
  if(!ac) return;
  try{
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.5), t + 0.22);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    o.connect(g); g.connect(musicDest(ac));
    o.start(t); o.stop(t + 0.3);
  }catch(e){}
}

/* One slow-attack pad voice (sawtooth, for the boss intro swell). */
function __musicPad(freq, t, dur, vol){
  var ac = __musicAc();
  if(!ac) return;
  try{
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.4);
    g.gain.setValueAtTime(vol, t + dur - 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(musicDest(ac));
    o.start(t); o.stop(t + dur + 0.02);
  }catch(e){}
}

/* Schedule every event that falls on one sequencer step. */
function __musicScheduleStep(step, t){
  var evs = __music.events, i, ev;
  if(!evs) return;
  for(i = 0; i < evs.length; i++){
    ev = evs[i];
    if(ev[0] !== step) continue;
    if(__music.theme === "boss"){
      if(ev[1] === "thump") __musicThump(__music.root * ev[2], t, 0.16);
      else __musicNote(__music.root * ev[2], t, 0.22, "triangle", 0.07);
    } else {
      __musicNote(ev[1], t, ev[2], "triangle", 0.08);
    }
  }
}

/* Sequencer tick (every 100 ms): schedule everything due in the
   next 200 ms. Loops the theme, or stops at the end of a one-shot. */
function __musicTick(){
  try{
    if(!__music.theme) return;
    var ac = __musicAc();
    if(!ac){ stopMusic(); return; }
    var horizon = ac.currentTime + 0.2;
    while(__music.nextTime < horizon){
      __musicScheduleStep(__music.step, __music.nextTime);
      __music.step++;
      __music.nextTime += __music.stepDur;
      if(__music.step >= __music.len){
        if(__music.loop){ __music.step = 0; }
        else { stopMusic(); return; }
      }
    }
  }catch(e){}
}

/* Stop any running theme, then start a new one. Returns false when
   there is no AudioContext (the caller then stays silent). */
function __startMusicTheme(theme, events, stepDur, len, loop, root){
  stopMusic();
  var ac = audio();
  if(!ac) return false;
  __music.theme = theme;
  __music.events = events;
  __music.stepDur = stepDur;
  __music.len = len;
  __music.loop = loop;
  __music.root = root || 0;
  __music.step = 0;
  __music.nextTime = ac.currentTime + 0.1;
  __music.timer = setInterval(__musicTick, 100);
  return true;
}

/* Start the menu motif. No-ops while it is already playing, so a
   start screen is scored once per visit. A muted game never creates
   an AudioContext here. */
function startMenuMusic(){
  try{
    if(typeof muted !== "undefined" && muted) return;
    if(__music.theme === "menu") return;
    __startMusicTheme("menu", MENU_MOTIF, MENU_STEP_DUR, 64, true, 0);
  }catch(e){}
}

/* Stop whatever theme is playing and clear the sequencer timer.
   Safe to call when nothing is playing; leaves no timer behind. */
function stopMusic(){
  try{
    if(__music.timer !== null){
      try{ clearInterval(__music.timer); }catch(e){}
      __music.timer = null;
    }
    __music.theme = null;
    __music.events = null;
    __music.step = 0;
  }catch(e){}
}

/* Start the driving boss theme for a boss id. Unknown ids fall back
   to the Bone King root. Starting a theme stops the previous one. */
function startBossMusic(bossId){
  try{
    if(typeof muted !== "undefined" && muted) return;
    var root = BOSS_ROOTS[bossId] || BOSS_ROOTS.king;
    __startMusicTheme("boss", BOSS_PATTERN, BOSS_STEP_DUR, 32, true, root);
  }catch(e){}
}

/* Boss introduction cue, played once on boss-floor entry: a low
   swell (root + fifth + a dissonant minor-second rub, saw pad) over
   three drum hits. One-shot — it does not touch the sequencer, so
   the caller starts the boss theme right after it. */
function bossIntro(bossId){
  try{
    if(typeof muted !== "undefined" && muted) return;
    var ac = audio();
    if(!ac) return;
    var root = BOSS_ROOTS[bossId] || BOSS_ROOTS.king;
    var t0 = ac.currentTime + 0.05;
    __musicPad(root, t0, 2.5, 0.05);
    __musicPad(root * 1.5, t0, 2.5, 0.04);
    __musicPad(root * 1.06, t0, 2.5, 0.04);
    __musicThump(root * 0.5, t0, 0.18);
    __musicThump(root * 0.5, t0 + 0.5, 0.18);
    __musicThump(root * 0.5, t0 + 1.0, 0.22);
  }catch(e){}
}

/* Death sequence: stop the theme, then play the descending line
   once. The scheduled notes are one-shots, so a later stopMusic
   cannot cancel them. */
function playDeathSequence(){
  try{
    if(typeof muted !== "undefined" && muted) return;
    var ac = audio();
    if(!ac) return;
    stopMusic();
    var t0 = ac.currentTime + 0.05, i, ev;
    for(i = 0; i < DEATH_SEQUENCE.length; i++){
      ev = DEATH_SEQUENCE[i];
      __musicNote(ev[1], t0 + ev[0], ev[2], "sawtooth", 0.09);
    }
  }catch(e){}
}

/* Victory music: stop the theme, then play the rising arpeggio
   (extending the sfx.win notes) once. */
function playVictoryMusic(){
  try{
    if(typeof muted !== "undefined" && muted) return;
    var ac = audio();
    if(!ac) return;
    stopMusic();
    var t0 = ac.currentTime + 0.05, i, ev;
    for(i = 0; i < VICTORY_ARPEGGIO.length; i++){
      ev = VICTORY_ARPEGGIO[i];
      __musicNote(ev[1], t0 + ev[0], ev[2], "triangle", 0.09);
    }
  }catch(e){}
}
