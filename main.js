'use strict';

// The Mossy Crypt — Dungeon Crawler Demo (Electron main process).
// Loads the single self-contained game file in app/index.html.
// No network access, no Node in the renderer, no devtools in production.

const { app, BrowserWindow } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'The Mossy Crypt',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: false,
      preload: undefined,
    },
  });

  // Navigation guards: this app loads one local file and opens nothing
  // else. Deny new windows outright, and block any navigation that is not
  // a local file load (the page has no links; this is defence in depth).
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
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
