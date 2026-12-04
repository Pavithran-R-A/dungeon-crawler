// Phase 6 (WS-6) offline WAV renderer — runs INSIDE the live game page
// (Electron) via CDP Runtime.evaluate. Uses the game's OWN audio code
// (tone/sfx, __musicNote/__musicThump, startAmbience, __ambiencePlip,
// __ambienceRumble, setAmbienceBiome, bossIntro) against fresh
// OfflineAudioContexts, so every rendered sample is the real cue the
// game schedules — same functions, same frozen tables, same bus gains
// (the 4 buses are rebuilt on the offline context by audio()).
//
// Method: window.AC is pointed at a fresh OfflineAudioContext and the
// bus vars are nulled so ensureBuses() rebuilds them on it. Sequenced
// pieces (menu motif, boss theme) are scheduled explicitly with the
// game's own note functions at absolute times (the live sequencer
// would need a real-time clock; the tables + note fns are identical).
// Ambience + SFX medley use the suspend-stepping technique: the render
// is suspended every 1 s of render time and cues are fired at the
// frozen currentTime, so each cue lands in its own 1 s slot.
//
// Each call renders ONE piece and returns {name, seconds, b64} where
// b64 is a 16-bit PCM stereo WAV (44.1 kHz). Call as:
//   await window.__ws6RenderPiece('menu') etc.
// Pieces: 'menu' (30 s), 'boss' (18.5 s, Duchess), 'ambience' (20 s),
// 'medley' (16 s).
window.__ws6RenderPiece = async function (piece) {
  var SR = 44100;
  function wavB64(buf) {
    var nCh = buf.numberOfChannels, len = buf.length, i, ch, d;
    var bytes = 44 + len * nCh * 2;
    var ab = new ArrayBuffer(bytes);
    var v = new DataView(ab);
    function wstr(off, s) { for (var k = 0; k < s.length; k++) v.setUint8(off + k, s.charCodeAt(k)); }
    wstr(0, 'RIFF'); v.setUint32(4, bytes - 8, true); wstr(8, 'WAVE');
    wstr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, nCh, true); v.setUint32(24, SR, true);
    v.setUint32(28, SR * nCh * 2, true); v.setUint16(32, nCh * 2, true);
    v.setUint16(34, 16, true); wstr(36, 'data'); v.setUint32(40, len * nCh * 2, true);
    var chans = [];
    for (ch = 0; ch < nCh; ch++) chans.push(buf.getChannelData(ch));
    var off = 44;
    for (i = 0; i < len; i++) {
      for (ch = 0; ch < nCh; ch++) {
        d = chans[ch][i];
        if (d > 1) d = 1; if (d < -1) d = -1;
        v.setInt16(off, d < 0 ? d * 32768 : d * 32767, true);
        off += 2;
      }
    }
    var bin = '', u8 = new Uint8Array(ab);
    for (var j = 0; j < u8.length; j += 8192) bin += String.fromCharCode.apply(null, u8.subarray(j, j + 8192));
    return btoa(bin);
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // Point the game at a fresh offline context with freshly built buses.
  function useOffline(seconds) {
    var ctx = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR);
    window.AC = ctx;
    window.masterGain = null; window.musicGain = null;
    window.ambienceGain = null; window.sfxGain = null;
    audio(); // builds the 4 buses on ctx (levels from stored defaults)
    return ctx;
  }
  // Suspend-stepping: suspend at each whole second, run slot(), resume.
  // Each next suspension is scheduled SYNCHRONOUSLY in the same block
  // as the resume, before any await — the render thread is paused at
  // t until resume(), so it cannot race past t+1 before the stop is
  // scheduled. The sleep afterwards just lets the game's own timers
  // (the 250 ms drip scheduler) fire while the render advances.
  async function stepRender(ctx, dur, slot) {
    var renderP = ctx.startRendering();
    var susp = ctx.suspend(1);
    for (var t = 1; t < dur; t += 1) {
      await susp;
      try { slot(t); } catch (e) {}
      ctx.resume();
      if (t + 1 < dur) susp = ctx.suspend(t + 1);
      await sleep(60);
    }
    return renderP;
  }

  var ctx, buf, name, seconds;
  if (piece === 'menu') {
    seconds = 30; name = 'menu-motif';
    ctx = useOffline(seconds);
    // One full loop of the frozen MENU_MOTIF (16 plucks, 8 bars).
    for (var m = 0; m < MENU_MOTIF.length; m++) {
      var ev = MENU_MOTIF[m];
      __musicNote(ev[1], ev[0] * MENU_STEP_DUR, ev[2], 'triangle', 0.08);
    }
    buf = await ctx.startRendering();
  } else if (piece === 'boss') {
    seconds = 18.5; name = 'boss-theme-duchess';
    ctx = useOffline(seconds);
    bossIntro('duchess'); // swell + drum hits at t=0.05 (game function)
    var root = BOSS_ROOTS.duchess, loop, s, pev, tt;
    for (loop = 0; loop < 2; loop++) {
      for (s = 0; s < BOSS_PATTERN.length; s++) {
        pev = BOSS_PATTERN[s];
        tt = 0.1 + (loop * 32 + pev[0]) * BOSS_STEP_DUR;
        if (pev[1] === 'thump') __musicThump(root * pev[2], tt, 0.16);
        else __musicNote(root * pev[2], tt, 0.22, 'triangle', 0.07);
      }
    }
    buf = await ctx.startRendering();
  } else if (piece === 'ambience') {
    seconds = 20; name = 'ambience-bed-mossy-crypt';
    ctx = useOffline(seconds);
    startAmbience('mossy-crypt'); // drone + wind start at t=0
    var plips = 0;
    buf = await stepRender(ctx, seconds, function (t) {
      // A few hand-fired drips/rumble at real game functions + a
      // mid-render biome retune (55 Hz -> 49 Hz drone, wind 400 -> 700).
      if (t === 5 || t === 9 || t === 14 || t === 17) { try { __ambiencePlip(); } catch (e) {} plips++; }
      if (t === 12) { try { __ambienceRumble(); } catch (e) {} }
      if (t === 10) { try { setAmbienceBiome('flooded-halls'); } catch (e) {} }
    });
    try { stopAmbience(); } catch (e) {}
    window.__ws6AmbiencePlips = plips;
  } else if (piece === 'medley') {
    // NOTE: suspend-stepping does NOT work for SFX. Each sfx call runs
    // tone() -> audio() -> AC.resume(), which resumes the offline
    // context and lets the render thread race past the next suspend
    // point (observed 2026-12-05: suspend(2) failed, current frame
    // 4.12 s). So each SFX is rendered on its OWN 1.2 s
    // OfflineAudioContext (currentTime frozen at 0, so each cue's
    // internal delays are intact) and the driver concatenates the
    // parts with 0.3 s silence gaps into one medley WAV.
    seconds = 16; name = 'sfx-medley';
    var slots = ['footstep', 'sword', 'armor', 'enemyAttack', 'coin',
      'merchant', 'trap', 'secret', 'relic', 'achievement', 'heal',
      'bossRoar', 'uiClick', 'win', 'death'];
    var parts = [];
    for (var si = 0; si < slots.length; si++) {
      var sctx = useOffline(1.2);
      try { sfx[slots[si]](); } catch (e) {}
      parts.push(await sctx.startRendering());
    }
    window.__ws6MedleyFired = slots.slice();
    return { name: name, seconds: seconds, parts: parts.map(wavB64), slots: slots, samples: 0 };
  } else {
    throw new Error('unknown piece: ' + piece);
  }
  return { name: name, seconds: seconds, b64: wavB64(buf), samples: buf.length };
};
