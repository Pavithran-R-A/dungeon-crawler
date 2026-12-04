/* src/presentation/a11y.js — WS-4 (Phase 7)
 *
 * Defines: defaultA11y, getA11ySettings, setA11ySettings,
 *   applyA11ySettings, resetA11ySettings, buildA11ySettings,
 *   syncA11ySettingsUI
 * Uses: loadMeta, saveMeta (platform/persistence.js), document, window
 *
 * Accessibility settings (design D-7.7, frozen shape):
 *   meta.settings.a11y = { textScale:1, darkness:0.6, contrast:1,
 *     reducedMotion:false, flashing:true, colorblind:false }
 * Defaults preserve current behaviour exactly (darkness 0.6 = today's
 * torch alpha; flashing true = today's hit flash; textScale 1 =
 * today's sizes). Meta version stays 1. There is NO screen-shake
 * setting: no shake exists in the renderer, and the mission forbids
 * advertising unvalidated features — do not add one.
 *
 * Renderer-readable state: applyA11ySettings() publishes the applied
 * settings as window.__a11y (a plain object on window, which is the
 * shared global in the browser and the vm sandbox alike). The renderer
 * reads window.__a11y every frame through a guarded _a11y() helper and
 * falls back to the defaults when a11y.js is absent (window.__a11y
 * undefined), so today's behaviour is preserved exactly. The vm
 * harness reads the same global, plus the renderer's _a11yProbe.
 *
 * Contrast: a slider 0.5..2, but the HUD/log contrast change is a
 * single body class `a11y-high-contrast` (CSS in app/index.html,
 * scoped to body.a11y-high-contrast, HUD/log colours only). The class
 * turns on at contrast >= 1.5 and off below it; intermediate values
 * are stored faithfully and re-applied if the threshold ever changes.
 * Text scale is applied as an inline font-size on #hud (base 15px)
 * and #log (base 14px) — the only two DOM text surfaces the setting
 * covers; canvas float text is untouched.
 *
 * Colourblind HUD labels: the three consumable icons in #hud are
 * inline SVG only, so #consBombLabel / #consBandageLabel /
 * #consSmokeLabel (short text, class "lbl", hidden by default in
 * app/index.html) are un-hidden by applyA11ySettings() exactly when
 * colorblind is on. The tile markers (trap = triangle, shrine =
 * circle, fountain = square, each plus a corner letter glyph) are
 * drawn by the renderer, not here.
 *
 * Settings UI: buildA11ySettings() wires the #a11ySettings controls
 * on the start screen (same panel treatment as #audioSettings).
 * Sliders apply live on `input` (persist + apply) and persist again
 * on `change`; checkboxes apply + persist on `change`. The module
 * self-wires at load through a guarded IIFE (same pattern as
 * interface.js's blur/focus IIFE), so no boot.js change is needed:
 * when the #a11ySettings markup is present the controls are wired
 * and the stored settings are applied; when it is absent (or the
 * persistence helpers are absent) the IIFE is a silent no-op.
 * Every function here never throws.
 */
"use strict";

/* defaultA11y() also lives in platform/persistence.js (it must: the
 * sanitiser there runs before this module loads, and must work when
 * this module is absent). The two definitions are identical by
 * construction; the harness checks both. */
function defaultA11y(){
  return { textScale:1, darkness:0.6, contrast:1, reducedMotion:false, flashing:true, colorblind:false };
}

/* High-contrast class threshold (see header). */
var _A11Y_HIGH_CONTRAST_AT = 1.5;
/* Base DOM font sizes the textScale setting multiplies. */
var _A11Y_HUD_FONT_PX = 15;
var _A11Y_LOG_FONT_PX = 14;

function _clampA11yNumber(v, lo, hi, fallback){
  if(typeof v !== "number" || isNaN(v)) return fallback;
  return Math.max(lo, Math.min(hi, v));
}

/* Merge a partial patch over `base` into a full, sanitised settings
 * object: numbers clamped (textScale 0.75..1.5, darkness 0..0.9,
 * contrast 0.5..2), booleans boolean-only, unknown keys ignored,
 * mistyped / missing fields keep the base value. Never throws. */
function _sanitizeA11yPatch(patch, base){
  var s = {
    textScale: base.textScale, darkness: base.darkness, contrast: base.contrast,
    reducedMotion: base.reducedMotion, flashing: base.flashing, colorblind: base.colorblind
  };
  try{
    if(!patch || typeof patch !== "object" || Array.isArray(patch)) return s;
    s.textScale = _clampA11yNumber(patch.textScale, 0.75, 1.5, base.textScale);
    s.darkness = _clampA11yNumber(patch.darkness, 0, 0.9, base.darkness);
    s.contrast = _clampA11yNumber(patch.contrast, 0.5, 2, base.contrast);
    if(typeof patch.reducedMotion === "boolean") s.reducedMotion = patch.reducedMotion;
    if(typeof patch.flashing === "boolean") s.flashing = patch.flashing;
    if(typeof patch.colorblind === "boolean") s.colorblind = patch.colorblind;
  }catch(e){}
  return s;
}

/* getA11ySettings() returns a CLONE of the stored settings, so
 * mutating the returned object can never corrupt stored meta.
 * Falls back to the defaults when persistence is absent. Never throws. */
function getA11ySettings(){
  try{
    if(typeof loadMeta === "function"){
      var meta = loadMeta();
      if(meta && meta.settings && meta.settings.a11y && typeof meta.settings.a11y === "object"){
        var a = meta.settings.a11y;
        return { textScale:a.textScale, darkness:a.darkness, contrast:a.contrast,
          reducedMotion:a.reducedMotion, flashing:a.flashing, colorblind:a.colorblind };
      }
    }
  }catch(e){}
  return defaultA11y();
}

/* setA11ySettings(patch) merges a partial patch over the stored
 * settings (clamped/validated as in _sanitizeA11yPatch), saves via
 * saveMeta, and returns the stored settings — or false when the patch
 * is unusable or persistence fails. Persists only; call
 * applyA11ySettings() (or the UI wiring below, which does both) to
 * make a change live. Never throws. */
function setA11ySettings(patch){
  try{
    if(!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
    if(typeof loadMeta !== "function" || typeof saveMeta !== "function") return false;
    var meta = loadMeta();
    if(!meta || typeof meta !== "object") return false;
    if(!meta.settings || typeof meta.settings !== "object") meta.settings = {};
    var base = (meta.settings.a11y && typeof meta.settings.a11y === "object")
      ? meta.settings.a11y : defaultA11y();
    meta.settings.a11y = _sanitizeA11yPatch(patch, base);
    if(!saveMeta(meta)) return false;
    return getA11ySettings();
  }catch(e){ return false; }
}

/* applyA11ySettings(settings?) publishes the settings as
 * window.__a11y (what the renderer reads every frame) and applies the
 * DOM effects: high-contrast body class, HUD/log text scale, and the
 * colourblind HUD labels. With no argument it applies the stored
 * settings; a partial argument is completed from the defaults (it is
 * not merged with stored settings — callers that want stored values
 * pass the stored object, as the UI wiring does). Returns the applied
 * settings (a fresh object), or false only when even the defaults
 * cannot be applied. Never throws. */
function applyA11ySettings(settings){
  try{
    var s = settings
      ? _sanitizeA11yPatch(settings, defaultA11y())
      : getA11ySettings();
    try{
      if(typeof window !== "undefined" && window){
        window.__a11y = { textScale:s.textScale, darkness:s.darkness, contrast:s.contrast,
          reducedMotion:s.reducedMotion, flashing:s.flashing, colorblind:s.colorblind };
      }
    }catch(e){}
    try{
      if(typeof document !== "undefined" && document){
        var body = document.body || null;
        if(body && body.classList && typeof body.classList.add === "function"
           && typeof body.classList.remove === "function"){
          if(s.contrast >= _A11Y_HIGH_CONTRAST_AT) body.classList.add("a11y-high-contrast");
          else body.classList.remove("a11y-high-contrast");
        }
        var hud = (typeof document.getElementById === "function") ? document.getElementById("hud") : null;
        if(hud && hud.style) hud.style.fontSize = (_A11Y_HUD_FONT_PX * s.textScale) + "px";
        var log = (typeof document.getElementById === "function") ? document.getElementById("log") : null;
        if(log && log.style) log.style.fontSize = (_A11Y_LOG_FONT_PX * s.textScale) + "px";
        var labels = ["consBombLabel", "consBandageLabel", "consSmokeLabel"];
        for(var i = 0; i < labels.length; i++){
          var el = (typeof document.getElementById === "function") ? document.getElementById(labels[i]) : null;
          if(el) el.hidden = !s.colorblind;
        }
      }
    }catch(e){}
    return { textScale:s.textScale, darkness:s.darkness, contrast:s.contrast,
      reducedMotion:s.reducedMotion, flashing:s.flashing, colorblind:s.colorblind };
  }catch(e){ return false; }
}

/* resetA11ySettings() restores the frozen defaults, persists them,
 * and applies them. Returns the stored defaults, or false when
 * persistence fails. Never throws. */
function resetA11ySettings(){
  try{
    var stored = setA11ySettings(defaultA11y());
    if(stored === false) return false;
    applyA11ySettings(stored);
    return stored;
  }catch(e){ return false; }
}

/* ---- Settings UI (start screen, #a11ySettings) ---- */
var _A11Y_SLIDERS = [
  { id:"a11yTextScale", outId:"a11yTextScaleOut", key:"textScale", min:75, max:150 },
  { id:"a11yDarkness", outId:"a11yDarknessOut", key:"darkness", min:0, max:90 },
  { id:"a11yContrast", outId:"a11yContrastOut", key:"contrast", min:50, max:200 }
];
var _A11Y_CHECKBOXES = [
  { id:"a11yReducedMotion", key:"reducedMotion" },
  { id:"a11yFlashing", key:"flashing" },
  { id:"a11yColorblind", key:"colorblind" }
];
var _a11ySettingsBuilt = false;

function _a11yStored(){
  try{
    if(typeof getA11ySettings === "function") return getA11ySettings();
  }catch(e){}
  return null;
}
function _a11yShowSlider(def, slider, pct){
  try{
    if(slider){
      slider.value = String(pct);
      if(typeof slider.setAttribute === "function") slider.setAttribute("aria-valuetext", pct + "%");
    }
    var out = (typeof document !== "undefined" && document && typeof document.getElementById === "function")
      ? document.getElementById(def.outId) : null;
    if(out) out.textContent = pct + "%";
  }catch(e){}
}
function _a11yApplySlider(def, slider){
  try{
    var pct = parseInt(slider.value, 10);
    if(isNaN(pct)) return;
    pct = Math.max(def.min, Math.min(def.max, pct));
    var patch = {};
    patch[def.key] = pct / 100;
    var stored = (typeof setA11ySettings === "function") ? setA11ySettings(patch) : false;
    if(stored !== false) applyA11ySettings(stored);
    _a11yShowSlider(def, slider, pct);
  }catch(e){}
}

function syncA11ySettingsUI(){
  try{
    var stored = _a11yStored();
    if(!stored) return;
    for(var i = 0; i < _A11Y_SLIDERS.length; i++){
      var def = _A11Y_SLIDERS[i];
      var slider = (typeof document !== "undefined" && document && typeof document.getElementById === "function")
        ? document.getElementById(def.id) : null;
      if(!slider) continue;
      var v = stored[def.key];
      if(typeof v !== "number" || isNaN(v)) continue;
      _a11yShowSlider(def, slider, Math.round(Math.max(def.min, Math.min(def.max, v * 100))));
    }
    for(var j = 0; j < _A11Y_CHECKBOXES.length; j++){
      var cdef = _A11Y_CHECKBOXES[j];
      var box = (typeof document !== "undefined" && document && typeof document.getElementById === "function")
        ? document.getElementById(cdef.id) : null;
      if(!box) continue;
      if(typeof stored[cdef.key] === "boolean") box.checked = stored[cdef.key];
    }
  }catch(e){}
}

function buildA11ySettings(){
  try{
    if(typeof document === "undefined" || !document || typeof document.getElementById !== "function") return;
    var block = document.getElementById("a11ySettings");
    if(!block) return;
    if(_a11ySettingsBuilt){ syncA11ySettingsUI(); return; }
    for(var i = 0; i < _A11Y_SLIDERS.length; i++){
      (function(def){
        var slider = document.getElementById(def.id);
        if(!slider || typeof slider.addEventListener !== "function") return;
        slider.addEventListener("input", function(){ _a11yApplySlider(def, slider); });
        slider.addEventListener("change", function(){
          var pct = parseInt(slider.value, 10);
          if(isNaN(pct)) return;
          var patch = {};
          patch[def.key] = Math.max(def.min, Math.min(def.max, pct)) / 100;
          var stored = (typeof setA11ySettings === "function") ? setA11ySettings(patch) : false;
          if(stored !== false) applyA11ySettings(stored);
        });
      })(_A11Y_SLIDERS[i]);
    }
    for(var j = 0; j < _A11Y_CHECKBOXES.length; j++){
      (function(cdef){
        var box = document.getElementById(cdef.id);
        if(!box || typeof box.addEventListener !== "function") return;
        box.addEventListener("change", function(){
          var patch = {};
          patch[cdef.key] = !!box.checked;
          var stored = (typeof setA11ySettings === "function") ? setA11ySettings(patch) : false;
          if(stored !== false) applyA11ySettings(stored);
        });
      })(_A11Y_CHECKBOXES[j]);
    }
    _a11ySettingsBuilt = true;
    syncA11ySettingsUI();
  }catch(e){}
}

/* Self-wire at load (same pattern as interface.js's blur/focus IIFE):
 * wire the settings controls when the markup is present, then apply
 * the stored settings so a returning player gets their settings
 * before the first frame. Guarded no-op when the markup (or
 * persistence) is absent. The coordinator wires nothing in boot.js
 * for this module. */
(function(){
  try{
    if(typeof document === "undefined" || !document) return;
    var block = null;
    try{ block = (typeof document.getElementById === "function") ? document.getElementById("a11ySettings") : null; }catch(e){}
    if(block) buildA11ySettings();
    applyA11ySettings();
  }catch(e){}
})();
