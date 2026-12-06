/* src/presentation/audio.js
 *
 * Globals defined: AC, muted, setMuted, toggleMute, isMuted, audio, tone, sfx,
 *   masterGain, musicGain, ambienceGain, sfxGain, setMasterVolume,
 *   setMusicVolume, setAmbienceVolume, setSfxVolume, getAudioLevels,
 *   suspendAudio, resumeAudio, audioReady
 * Globals used: document, window
 * Source: app/index.html lines 212-255
 * Extracted verbatim from app/index.html lines 212-255 at c01e2a1 (Phase 2).
 * Rewritten in Phase 6 (WS-1): 4-bus engine (master/music/ambience/sfx),
 * per-bus volumes, suspend/resume, failure guards. The 11 legacy sfx
 * effects and tone()'s exact signature are unchanged.
 */
"use strict";

/* ================= Audio (WebAudio) ================= */
// G14 (corrected 2026-12-06, MC-090): mute/volume settings ARE
// persisted now — Phase 7 persists settings.audio to localStorage
// (persistence.js setAudioSettings, called from setMuted below and
// from the settings UI; boot.js loads them at startup). The in-memory
// `muted` flag below is the live value; the stored copy is the
// cross-session one.
// tone() is the single choke point for every SFX, so gating it here
// silences all sound effects; it also avoids creating or resuming an
// AudioContext at all while muted. A failed/absent AudioContext still
// never throws (audio() is try/catch-guarded, as before).
//
// Phase 6 bus graph (all created lazily with the AudioContext):
//   masterGain -> destination
//   musicGain, ambienceGain, sfxGain -> masterGain
// tone() routes through sfxGain (it used to connect straight to
// destination). music.js / ambience.js (WS-3) route through musicGain /
// ambienceGain. Every public function below never throws; with no
// AudioContext each is a silent no-op.
var AC = null;
var muted = false;
// Bus nodes; null until the first AudioContext is created.
var masterGain = null;
var musicGain = null;
var ambienceGain = null;
var sfxGain = null;
// Stored levels (linear 0..1). Defaults match the frozen Phase 6
// settings.audio defaults (design §2, WS-4). Levels set before any
// AudioContext exists are remembered and applied when the buses are
// created, so boot can apply stored settings pre-gesture without
// creating an AudioContext (autoplay policy).
var masterLevel = 0.8;
var musicLevel = 0.7;
var ambienceLevel = 0.6;
var sfxLevel = 0.9;

function clamp01(v){
  v = Number(v);
  if(isNaN(v)) return null;
  if(v < 0) return 0;
  if(v > 1) return 1;
  return v;
}
// Apply one stored level to its bus node, if the buses exist. Mute
// silences the master bus (gain 0) regardless of the stored level.
function applyBusLevel(node, level){
  if(!node || !node.gain) return;
  try{ node.gain.value = level; }catch(e){}
}
function applyMasterBus(){
  // Muted => master bus silent; unmuted => stored master level.
  applyBusLevel(masterGain, muted ? 0 : masterLevel);
}
function setMuted(m){
  muted = !!m;
  // WS-5 integration: persist the mute state for every toggle path,
  // not just the mute-button click (WS-4 gap 3). Guarded: persistence
  // is cosmetic-only here and can never throw into the game.
  try{ if(typeof setAudioSettings === "function") setAudioSettings({muted: muted}); }catch(e){}
  // Silence (or restore) the master bus immediately when it exists;
  // when it does not exist yet, the flag alone is enough — audio()
  // refuses to create an AudioContext while muted, and the buses are
  // built muted when creation eventually happens.
  applyMasterBus();
  var b = null;
  try{ b = document.getElementById("muteBtn"); }catch(e){ b = null; }
  if(b){
    // Phase 5 WS-4: the button now holds an inline speaker SVG plus a
    // <span class="lbl"> label — update ONLY the label text, never the
    // whole button, so the SVG is never wiped. Fallback: a minimal DOM
    // (harness stubs) with no querySelector/.lbl child gets the plain
    // label on the button itself, as before.
    var lbl = null;
    try{ lbl = (b.querySelector) ? b.querySelector(".lbl") : null; }catch(e){ lbl = null; }
    if(lbl) lbl.textContent = muted ? "Muted" : "Sound";
    else b.textContent = muted ? "Muted" : "Sound";
    b.title = muted ? "Unmute sound" : "Mute sound";
    if(b.setAttribute) b.setAttribute("aria-pressed", muted ? "true" : "false");
  }
}
function toggleMute(){ setMuted(!muted); }
function isMuted(){ return muted; }

// Build the 4-bus graph on a fresh AudioContext. Returns true when the
// buses exist afterwards. A partially-broken AudioContext (createGain
// throws, nodes without connect) leaves the buses null and every sound
// a silent no-op — never a throw.
function ensureBuses(ac){
  if(masterGain && musicGain && ambienceGain && sfxGain) return true;
  try{
    masterGain = ac.createGain();
    musicGain = ac.createGain();
    ambienceGain = ac.createGain();
    sfxGain = ac.createGain();
    musicGain.connect(masterGain);
    ambienceGain.connect(masterGain);
    sfxGain.connect(masterGain);
    masterGain.connect(ac.destination);
    applyBusLevel(musicGain, musicLevel);
    applyBusLevel(ambienceGain, ambienceLevel);
    applyBusLevel(sfxGain, sfxLevel);
    applyMasterBus();
    return true;
  }catch(e){
    masterGain = null; musicGain = null; ambienceGain = null; sfxGain = null;
    return false;
  }
}
function audio(){
  // Mute prevents AudioContext creation (as before, via tone()'s gate;
  // enforced here too so music/ambience callers get the same rule).
  if(muted) return null;
  if(!AC){
    try{ AC = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ AC = null; }
    if(AC) ensureBuses(AC);
  }
  // Retry bus creation if an earlier attempt failed on a half-broken
  // context (tone() retries too; this covers music/ambience callers).
  if(AC && !sfxGain) ensureBuses(AC);
  if(AC && AC.state === "suspended"){
    try{ var pr = AC.resume(); if(pr && pr.catch) pr.catch(function(){}); }catch(e){} }
  return AC;
}
function tone(freq, dur, type, vol, slideTo, delay){
  if(muted) return;
  var ac = audio(); if(!ac) return;
  if(!sfxGain && !ensureBuses(ac)) return;
  try{
    var t = ac.currentTime + (delay||0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type||"square"; o.frequency.setValueAtTime(freq, t);
    if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t+dur);
    g.gain.setValueAtTime(vol||0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t+dur);
    o.connect(g); g.connect(sfxGain); o.start(t); o.stop(t+dur+0.02);
  }catch(e){}
}
// Per-bus volumes: linear 0..1, clamped, stored even before any
// AudioContext exists and applied on creation. Non-numeric input is
// ignored (the stored level is unchanged); nothing here ever throws.
function setMasterVolume(v){ var c = clamp01(v); if(c === null) return; masterLevel = c; applyMasterBus(); }
function setMusicVolume(v){ var c = clamp01(v); if(c === null) return; musicLevel = c; applyBusLevel(musicGain, c); }
function setAmbienceVolume(v){ var c = clamp01(v); if(c === null) return; ambienceLevel = c; applyBusLevel(ambienceGain, c); }
function setSfxVolume(v){ var c = clamp01(v); if(c === null) return; sfxLevel = c; applyBusLevel(sfxGain, c); }
// Stored levels plus the mute flag. Levels are the user's chosen (unmuted)
// values; when muted the master bus itself is silent (gain 0) while the
// stored level is preserved for unmute.
function getAudioLevels(){
  return { master: masterLevel, music: musicLevel, ambience: ambienceLevel, sfx: sfxLevel, muted: muted };
}
// Suspend the AudioContext (focus loss / visibility hidden). No-op
// without one; never throws, including on contexts without suspend().
function suspendAudio(){
  if(!AC) return;
  try{ if(typeof AC.suspend === "function"){ var pr = AC.suspend(); if(pr && pr.catch) pr.catch(function(){}); } }catch(e){}
}
// Resume the AudioContext — only when not muted. No-op without one or
// while muted; never throws, including on a rejecting resume().
function resumeAudio(){
  if(muted || !AC) return;
  try{ if(typeof AC.resume === "function"){ var pr = AC.resume(); if(pr && pr.catch) pr.catch(function(){}); } }catch(e){}
}
// True only when an AudioContext exists and is running (audible).
function audioReady(){ return !!(AC && AC.state === "running"); }
var sfx = {
  hit:    function(){ tone(180,0.09,"square",0.14,70); },
  bump:   function(){ tone(90,0.07,"square",0.10,55); },
  hurt:   function(){ tone(140,0.14,"sawtooth",0.13,60); },
  kill:   function(){ tone(320,0.16,"square",0.12,60); tone(520,0.12,"square",0.08,90,0.05); },
  pickup: function(){ tone(660,0.08,"sine",0.13); tone(990,0.10,"sine",0.13,null,0.07); },
  potion: function(){ tone(420,0.10,"sine",0.13,700); tone(700,0.14,"sine",0.12,980,0.09); },
  weapon: function(){ tone(520,0.09,"triangle",0.14); tone(780,0.12,"triangle",0.14,null,0.08); tone(1040,0.16,"triangle",0.12,null,0.16); },
  stairs: function(){ tone(392,0.12,"sine",0.13); tone(330,0.12,"sine",0.13,null,0.11); tone(262,0.20,"sine",0.13,null,0.22); },
  boss:   function(){ tone(98,0.5,"sawtooth",0.16,65); tone(147,0.4,"sawtooth",0.12,98,0.15); tone(196,0.5,"square",0.10,130,0.3); },
  death:  function(){ tone(300,0.7,"sawtooth",0.14,40); },
  win:    function(){ [523,659,784,1046].forEach(function(f,i){ tone(f,0.22,"triangle",0.14,null,i*0.13); }); }
};
