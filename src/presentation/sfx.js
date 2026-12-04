/* src/presentation/sfx.js
 *
 * Globals defined: (extends sfx — see below; no new global of its own)
 * Globals used: sfx, tone (presentation/audio.js), synth
 *   (presentation/synth.js — WS-1, optional at call time)
 * NEW in Phase 6 (WS-2): extended effect table.
 * Source: none — written for this game in Phase 6.
 *
 * Extends the `sfx` object AFTER audio.js loads (load order: audio.js
 * -> synth.js -> sfx.js; WS-5 registers it there). NEVER redefines or
 * replaces the 11 existing sfx names (hit, bump, hurt, kill, pickup,
 * potion, weapon, stairs, boss, death, win) — additions only, so the
 * Phase 1–5 harnesses keep passing. New names (frozen, design §2):
 *   footstep, sword, armor, enemyAttack, coin, merchant, trap, secret,
 *   relic, achievement, uiClick, heal.
 * (bossRoar was listed in the design but omitted from the WS-2 brief;
 * it is defined here at WS-5 integration, alongside the boss-intro cue
 * in music.js — see docs/release/PHASE6-INTEGRATION.md §2.)
 *
 * Every effect is built on tone(), the single SFX choke point, so it
 * routes through the sfx bus and honours mute exactly like the 11
 * legacy effects. WS-5 integration layers filtered-noise texture under
 * footstep / armor / trap via synthNoiseBurst (WS-1), guarded so a
 * missing synth or a missing sfx bus is a silent skip — the tone()
 * figure alone is still the complete sound. The noise destination is
 * the sfx bus node itself (never ac.destination directly, which would
 * bypass mute); when the bus does not exist yet the texture is skipped.
 * Each effect guards its primitive, so a missing tone() is a silent
 * no-op, never a throw, and the game stays fully playable with audio
 * entirely absent.
 */
"use strict";

/* Guarded tone() wrapper: a missing/failed primitive never throws. */
function _sfxTone(freq, dur, type, vol, slideTo, delay){
  try{
    if(typeof tone !== "function") return;
    tone(freq, dur, type, vol, slideTo, delay);
  }catch(e){ /* a failed primitive never breaks the game */ }
}

/* Guarded noise-texture wrapper (WS-5 integration): a short filtered
 * noise burst through the SFX BUS node only. sfxGain is the WS-1
 * engine's bus (null until an AudioContext exists); when it is absent
 * the texture is skipped — the tone() figure alone is the sound — so
 * the texture can never bypass mute or throw. */
function _sfxNoise(o){
  try{
    if(typeof synthNoiseBurst !== "function") return;
    if(typeof audio !== "function") return;
    var ac = audio();
    if(!ac) return;
    if(typeof sfxGain === "undefined" || !sfxGain) return;
    synthNoiseBurst(ac, sfxGain, o);
  }catch(e){ /* texture is cosmetic; never breaks the game */ }
}

if(typeof sfx !== "undefined" && sfx){
  /* Soft low thud — one accepted step. Single deterministic figure. */
  sfx.footstep = function(){ _sfxTone(72, 0.06, "sine", 0.09, 48); _sfxNoise({dur:0.06, filterType:"lowpass", freq:300, vol:0.05}); };
  /* Metallic swish — the hero's blade on every player attack. */
  sfx.sword = function(){
    _sfxTone(920, 0.07, "sawtooth", 0.09, 320);
    _sfxTone(1500, 0.05, "triangle", 0.06, 620, 0.02);
  };
  /* Dull clang — the blow landing on the hero. */
  sfx.armor = function(){
    _sfxTone(220, 0.10, "square", 0.11, 110);
    _sfxTone(164, 0.13, "triangle", 0.08, 82, 0.03);
    _sfxNoise({dur:0.08, filterType:"bandpass", freq:900, vol:0.06});
  };
  /* Heavy swing — an enemy strike, dodged or not. */
  sfx.enemyAttack = function(){
    _sfxTone(150, 0.10, "sawtooth", 0.12, 65);
    _sfxTone(300, 0.06, "square", 0.08, 130, 0.02);
  };
  /* Bright clink — gold changing hands (loot, elite bonus, merchant). */
  sfx.coin = function(){
    _sfxTone(1318, 0.06, "sine", 0.10);
    _sfxTone(1760, 0.10, "sine", 0.09, null, 0.05);
  };
  /* Friendly chime — a completed merchant purchase. */
  sfx.merchant = function(){
    _sfxTone(660, 0.10, "triangle", 0.10);
    _sfxTone(880, 0.13, "triangle", 0.10, null, 0.09);
    _sfxTone(1318, 0.15, "triangle", 0.08, null, 0.18);
  };
  /* Snap + hiss — a trap firing underfoot. */
  sfx.trap = function(){
    _sfxTone(300, 0.05, "square", 0.11, 90);
    _sfxTone(1800, 0.11, "sawtooth", 0.05, 900, 0.03);
    _sfxNoise({dur:0.12, filterType:"highpass", freq:2400, vol:0.05});
  };
  /* Shimmer — a secret room revealed. */
  sfx.secret = function(){
    _sfxTone(523, 0.12, "sine", 0.09);
    _sfxTone(784, 0.16, "sine", 0.09, null, 0.10);
    _sfxTone(1046, 0.22, "sine", 0.08, null, 0.20);
  };
  /* Magical arpeggio — a relic granted. */
  sfx.relic = function(){
    _sfxTone(440, 0.10, "triangle", 0.10);
    _sfxTone(554, 0.10, "triangle", 0.10, null, 0.08);
    _sfxTone(659, 0.12, "triangle", 0.10, null, 0.16);
    _sfxTone(880, 0.20, "triangle", 0.09, null, 0.24);
  };
  /* Fanfare — an achievement unlocked. */
  sfx.achievement = function(){
    _sfxTone(523, 0.12, "triangle", 0.11);
    _sfxTone(659, 0.12, "triangle", 0.11, null, 0.11);
    _sfxTone(784, 0.12, "triangle", 0.11, null, 0.22);
    _sfxTone(1046, 0.28, "triangle", 0.11, null, 0.33);
  };
  /* Short blip — a menu button activation. */
  sfx.uiClick = function(){ _sfxTone(700, 0.04, "sine", 0.08); };
  /* Brighter rising figure — drinking a potion. Distinct from the
   * legacy potion figure (420->700, 700->980): heal starts higher
   * (520->880, 880->1320) and adds a third, top note, so the drink
   * reads as relief rather than a pickup. */
  sfx.heal = function(){
    _sfxTone(520, 0.10, "sine", 0.12, 880);
    _sfxTone(880, 0.12, "sine", 0.11, 1320, 0.08);
    _sfxTone(1320, 0.16, "sine", 0.09, null, 0.16);
  };
  /* Low roar — the SFX-layer boss cue at boss-floor entry (WS-5
   * integration; the design named it, WS-2's brief dropped it). It
   * complements music.js bossIntro (the swell + drums), it does not
   * duplicate it: one short guttural figure on the sfx bus. */
  sfx.bossRoar = function(){
    _sfxTone(70, 0.5, "sawtooth", 0.14, 45);
    _sfxTone(105, 0.4, "square", 0.08, 60, 0.08);
    _sfxNoise({dur:0.45, filterType:"lowpass", freq:220, vol:0.10});
  };
}
