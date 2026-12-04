/* src/presentation/audio.js
 *
 * Globals defined: AC, muted, setMuted, toggleMute, audio, tone, sfx
 * Globals used: document, window
 * Source: app/index.html lines 212-255
 * Extracted verbatim from app/index.html lines 212-255 at c01e2a1 (Phase 2). No logic changes.
 */
"use strict";

/* ================= Audio (WebAudio) ================= */
var AC = null;
// G14: mute state lives in memory only (no save system yet — Phase 7 will
// persist settings). tone() is the single choke point for every SFX, so
// gating it here silences all sound effects; it also avoids creating or
// resuming an AudioContext at all while muted. A failed/absent
// AudioContext still never throws (audio() is try/catch-guarded, as before).
var muted = false;
function setMuted(m){
  muted = !!m;
  var b = document.getElementById("muteBtn");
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
function audio(){ if(!AC){ try{ AC = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} }
  if(AC && AC.state === "suspended"){ try{ var pr = AC.resume(); if(pr && pr.catch) pr.catch(function(){}); }catch(e){} } return AC; }
function tone(freq, dur, type, vol, slideTo, delay){
  if(muted) return;
  var ac = audio(); if(!ac) return;
  var t = ac.currentTime + (delay||0);
  var o = ac.createOscillator(), g = ac.createGain();
  o.type = type||"square"; o.frequency.setValueAtTime(freq, t);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t+dur);
  g.gain.setValueAtTime(vol||0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t+dur);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t+dur+0.02);
}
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
