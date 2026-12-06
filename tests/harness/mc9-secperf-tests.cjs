'use strict';
// THE MOSSY CRYPT — W-SEC-PERF: security tests (§19).
//
// Behavioral checks for the §19 hardening on this branch:
//   S1  CSP meta tag present in app/index.html with restrictive directives
//       (script-src 'self' only, no unsafe-inline/unsafe-eval, no '*',
//       no http:, connect/media/frame/worker/object 'none').
//   S2  No inline <script> in app/index.html (so script-src 'self' holds).
//   S3  main.js window hardening: contextIsolation, sandbox,
//       nodeIntegration:false, devTools:false, no preload file.
//   S4  main.js navigation allowlist is the exact app file URL
//       (not a file:// prefix test).
//   S5  main.js denies new windows, denies all permission requests,
//       and prevents webview attachment.
//   S6  No IPC surface: no ipcMain/ipcRenderer/contextBridge anywhere.
//   S7  No network surface: no fetch/XHR/WebSocket/http in app code.
//   S8  No shell.openExternal / window.open / webview / iframe.
//   S9  logMsg() escapes hostile strings (tag + entity payloads) —
//       live call through the real game code in the vm sandbox.
//   S10 updateClassDisplay() escapes hostile class name/desc — live
//       call with a hostile CLASSES override; the real class list
//       still renders its <b> markup afterwards.
//   S11 Electron 45.x (supported line; EOL 27 Apr 2027 per endoflife.date).
//
// Usage: node tests/harness/mc9-secperf-tests.cjs
// Exits 0 only when every check passes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const { gameScript } = require('./load-game.cjs');
const script = gameScript();

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; failures.push(name + (detail ? ': ' + detail : '')); console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

const indexHtml = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
const mainJs = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// ---------- S1: CSP ----------
const cspMatch = indexHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"\s*\/?>/);
check('S1a CSP meta tag present', !!cspMatch);
let csp = '';
if (cspMatch) {
  csp = cspMatch[1];
  const dirs = {};
  for (const part of csp.split(';')) {
    const t = part.trim().split(/\s+/);
    if (t[0]) dirs[t[0]] = t.slice(1);
  }
  check('S1b script-src is exactly self', JSON.stringify(dirs['script-src']) === JSON.stringify(["'self'"]), 'got ' + JSON.stringify(dirs['script-src']));
  check('S1c no unsafe-inline/unsafe-eval in script-src', !/unsafe-inline|unsafe-eval/.test(csp.split(';').find((p) => p.trim().startsWith('script-src')) || ''));
  check('S1d no wildcard or http: source anywhere', !/(^|\s)\*(;|\s|$)|http:/.test(csp), csp);
  check('S1e connect-src none', JSON.stringify(dirs['connect-src']) === JSON.stringify(["'none'"]), 'got ' + JSON.stringify(dirs['connect-src']));
  check('S1f object-src none', JSON.stringify(dirs['object-src']) === JSON.stringify(["'none'"]));
  check('S1g base-uri none', JSON.stringify(dirs['base-uri']) === JSON.stringify(["'none'"]));
  check('S1h form-action none', JSON.stringify(dirs['form-action']) === JSON.stringify(["'none'"]));
  check('S1i frame-src none', JSON.stringify(dirs['frame-src']) === JSON.stringify(["'none'"]));
  check('S1j worker-src none', JSON.stringify(dirs['worker-src']) === JSON.stringify(["'none'"]));
  check('S1k media-src none', JSON.stringify(dirs['media-src']) === JSON.stringify(["'none'"]));
  check('S1l style-src unsafe-inline (inline <style> + style attrs exist)', (dirs['style-src'] || []).indexOf("'unsafe-inline'") !== -1, 'got ' + JSON.stringify(dirs['style-src']));
  check('S1m img-src self + data: (favicon only)', JSON.stringify(dirs['img-src']) === JSON.stringify(["'self'", 'data:']), 'got ' + JSON.stringify(dirs['img-src']));
}

// ---------- S2: no inline scripts ----------
check('S2 no inline <script> in index.html', !/<script(?![^>]*\bsrc=)[^>]*>/i.test(indexHtml));
check('S2b no inline event-handler attributes in index.html', !/\s(on\w+)\s*=/i.test(indexHtml.replace(/content="[^"]*"/g, '')));

// ---------- S3–S5: main.js ----------
check('S3a contextIsolation: true', /contextIsolation:\s*true/.test(mainJs));
check('S3b sandbox: true', /sandbox:\s*true/.test(mainJs));
check('S3c nodeIntegration: false', /nodeIntegration:\s*false/.test(mainJs));
check('S3d devTools: false', /devTools:\s*false/.test(mainJs));
check('S3e no preload script', /preload:\s*undefined/.test(mainJs) && !/preload:\s*path\.join/.test(mainJs));
check('S4a will-navigate allowlist is the exact app URL', /url !== INDEX_URL/.test(mainJs), 'expected `url !== INDEX_URL`');
check('S4b no file:// prefix allowlist remains', !/startsWith\('file:\/\/'\)/.test(mainJs));
check('S5a setWindowOpenHandler deny', /setWindowOpenHandler\(\(\) => \(\{\s*action:\s*'deny'\s*\}\)\)/.test(mainJs));
check('S5b permission handler denies all', /setPermissionRequestHandler\([\s\S]*?callback\(false\)/.test(mainJs));
check('S5c will-attach-webview prevented', /will-attach-webview[\s\S]*?preventDefault\(\)/.test(mainJs));
check('S5d loadFile used (no loadURL of remote content)', /loadFile\(/.test(mainJs) && !/loadURL\(/.test(mainJs));

// ---------- S6–S8: code-surface greps ----------
function walkJs(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walkJs(p, out); }
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const appJs = walkJs(path.join(ROOT, 'src'), []).concat([path.join(ROOT, 'main.js')]);
// Strip comments before the surface greps: words like "fetch" and
// "webview" appear in explanatory comments (e.g. sprites.js "Try to
// fetch (or pre-render) an atlas canvas") and must not count as code.
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^\S:])\/\/.*$/gm, '$1');
}
const appCode = stripComments(appJs.map((p) => fs.readFileSync(p, 'utf8')).join('\n'));
check('S6 no IPC surface (ipcMain/ipcRenderer/contextBridge)', !/ipcMain|ipcRenderer|contextBridge/.test(appCode));
check('S7a no fetch/XHR/WebSocket in app code', !/fetch\s*\(|XMLHttpRequest|WebSocket/.test(appCode));
check('S7b no http requires/calls in app code', !/require\(['"]https?['"]\)|http\.get|net\.request/.test(appCode));
check('S8a no shell.openExternal', !/openExternal/.test(appCode));
check('S8b no window.open', !/window\.open/.test(appCode));
check('S8c no webview/iframe in markup or code', !/<webview|<iframe/.test(indexHtml) && !/<webview|<iframe/.test(appCode));
check('S8d no eval / new Function in app code', !/\beval\s*\(|new Function\s*\(/.test(appCode));
check('S8e webSecurity never disabled', !/webSecurity:\s*false/.test(appCode));
check('S8f allowRunningInsecureContent never enabled', !/allowRunningInsecureContent:\s*true/.test(appCode));

// ---------- S9–S10: live DOM-escape behaviour ----------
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
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [],
    clientWidth: 1280, clientHeight: 652, scrollTop: 0, scrollHeight: 90,
    _cls: new Set(), _handlers: {},
    classList: { add: (c) => el._cls.add(c), remove: (c) => el._cls.delete(c), contains: (c) => el._cls.has(c) },
    addEventListener: (t, fn) => { (el._handlers[t] = el._handlers[t] || []).push(fn); },
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 40, bottom: 40, right: 100 }),
    getContext: () => ctxStub,
  };
  return el;
}
function boot() {
  const elements = {};
  const ids = ['game', 'log', 'hud', 'stage', 'startScreen', 'endScreen', 'startBtn', 'againBtn',
    'drinkBtn', 'hpnum', 'hpfill', 'floorNum', 'goldNum', 'killNum', 'weapName', 'atkNum', 'potNum',
    'endTitle', 'endSub', 'sumFloor', 'sumKills', 'sumGold', 'sumTurns', 'runSummaryLine',
    'newAchievementsLine', 'touch', 'muteBtn', 'canvasError', 'canvasErrorDetail',
    'canvasRetryBtn', 'canvasContinueBtn', 'diffName', 'classSelect', 'consBomb', 'consBandage',
    'consSmoke', 'merchantOverlay', 'merchantGold', 'merchantStock', 'merchantBuy0', 'merchantBuy1',
    'merchantBuy2', 'merchantRerollBtn', 'merchantCloseBtn', 'seedInput', 'dailyBtn', 'dailyInfo',
    'boonLine', 'inventoryBody', 'achievementsBody', 'statsBody', 'runsBody', 'pauseOverlay',
    'inventoryOverlay', 'achievementsOverlay', 'statsOverlay', 'tutorialOverlay', 'creditsOverlay'];
  ids.forEach((id) => { elements[id] = makeEl(id); });
  const documentStub = {
    getElementById: (id) => elements[id] || makeEl(id),
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: () => {}, createElement: () => makeEl('dyn'), title: 'The Mossy Crypt',
  };
  const sandbox = {
    console, Math, JSON, parseInt, parseFloat, isNaN, isFinite,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => 0 }, document: documentStub,
    navigator: { getGamepads: () => [] }, window: null, addEventListener: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    AudioContext: undefined, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'mc9-secperf-tests' });
  return { G: sandbox, elements };
}
const { G, elements } = boot();

const payloads = [
  '<img src=x onerror=alert(1)>',
  '<script>alert(2)</script>',
  '"><svg onload=alert(3)>',
  '&lt;script&gt;alert(4)&lt;/script&gt;',
  '<b>bold</b> & "quoted"',
];
for (let i = 0; i < payloads.length; i++) {
  elements.log.innerHTML = '';
  G.logMsg(payloads[i]);
  const html = elements.log.innerHTML;
  const hasLiveTag = /<(img|script|svg|b)\b/i.test(html);
  check('S9 logMsg escapes payload ' + (i + 1) + ' (' + payloads[i].slice(0, 24) + '…)', !hasLiveTag, 'innerHTML=' + html);
}
check('S9f logMsg escapes & so entities render as text',
  (function () { elements.log.innerHTML = ''; G.logMsg('&lt;script&gt;'); return elements.log.innerHTML.indexOf('&amp;lt;script&amp;gt;') !== -1; })());
check('S9g logMsg keeps plain text readable',
  (function () { elements.log.innerHTML = ''; G.logMsg('You hit the Bat for 5 damage.'); return elements.log.innerHTML.indexOf('You hit the Bat for 5 damage.') !== -1; })());

const realClasses = G.CLASSES;
G.CLASSES = [{ id: 'x', key: '9', name: '<img src=x onerror=alert(1)>', desc: '<script>alert(2)</script> & "quoted"' }];
G.selectedClassId = 'x';
G.updateClassDisplay();
{
  const html = elements.classSelect.innerHTML;
  check('S10a hostile class name cannot inject markup', !/<(img|script)\b/i.test(html), 'innerHTML=' + html);
  check('S10b hostile class desc is escaped', html.indexOf('&lt;script&gt;') !== -1 && html.indexOf('&amp;') !== -1, 'innerHTML=' + html);
}
G.CLASSES = realClasses;
G.selectedClassId = 'knight';
G.updateClassDisplay();
{
  const html = elements.classSelect.innerHTML;
  check('S10c real class list still renders <b> markup', /<b>Knight<\/b>/.test(html) && /<b>Rogue<\/b>/.test(html), 'innerHTML=' + html.slice(0, 200));
}

// ---------- S11: Electron version ----------
const ev = (pkg.devDependencies && pkg.devDependencies.electron) || '';
check('S11 Electron is 45.x (current supported line)', /^45\./.test(ev), 'pinned ' + ev);

console.log('\nmc9-secperf-tests: ' + pass + ' passed, ' + fail + ' failed');
if (failures.length) { console.log('failures:'); for (const f of failures) console.log('  - ' + f); }
process.exit(fail ? 1 : 0);
