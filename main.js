'use strict';

// The Mossy Crypt (Electron main process).
// Loads the game in app/index.html (game code in src/ modules, Phase 2).
// No network access, no Node in the renderer, no devtools in production.

const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

// The one page this app ever loads. Navigation is allowlisted to this
// exact file URL — not merely "any file://" — so a stray navigation
// (or a hostile local file) can never render another document.
const INDEX_URL = pathToFileURL(path.join(__dirname, 'app', 'index.html')).href;

// Defence in depth: the app has no webview tag anywhere, so no webview
// may ever attach (a webview could otherwise be created with its own
// webPreferences by page script). Registered once, covers every
// webContents the app ever creates.
app.on('web-contents-created', (event, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'The Mossy Crypt',
    // Window icon (taskbar / Alt-Tab). The file is staged into
    // resources/app/ by scripts/stage-win32.js and stage-linux.js.
    // The EXE's own icon (Explorer, shortcuts) is a separate PE
    // resource and still needs version-stamping (docs/VERSION_METADATA.md).
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: false,
      preload: undefined,
    },
  });

  // W-SEC-PERF (§19): the app loads no remote content and requests no
  // permissions (no notifications, geolocation, media, or clipboard).
  // Deny every permission request outright instead of relying on
  // Electron's auto-approve default.
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(false);
  });

  // Navigation guards: this app loads one local file and opens nothing
  // else. Deny new windows outright, and block any navigation that is not
  // the app's own index.html (the page has no links; this is defence in depth).
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== INDEX_URL) event.preventDefault();
  });

  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  win.on('closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
