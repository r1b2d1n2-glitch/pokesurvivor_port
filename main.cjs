const { app, BrowserWindow, ipcMain, session } = require('electron');
const { isIPv4 } = require('net');
const path = require('path');
const { fileURLToPath } = require('url');
const { server } = require('./game/tools/lan.cjs');

const gameDirectory = path.join(__dirname, 'game');
let window, lanOrigin, lanStarting;

function isGamePage(url) {
  try {
    const relative = path.relative(gameDirectory, fileURLToPath(url));
    return relative !== '' && !path.isAbsolute(relative) && !relative.startsWith('..' + path.sep) && relative !== '..';
  } catch {
    return false;
  }
}

function privateAddress(host) {
  if (host === 'localhost') return true;
  if (!isIPv4(host)) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 10 || a === 127 || (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}

function isLANRequest(details) {
  const url = new URL(details.url);
  return details.webContentsId === window?.webContents.id && url.origin === lanOrigin &&
    /^\/lan\/(room|events|send|video)$/.test(url.pathname);
}

function enableLAN() {
  if (!lanStarting) {
    lanStarting = new Promise((resolve, reject) => {
      server.once('error', reject);
      // El sistema asigna un puerto libre, incluso con dos instancias abiertas.
      server.listen(0, '0.0.0.0', () => {
        server.removeListener('error', reject);
        resolve('http://127.0.0.1:' + server.address().port);
      });
    });
  }
  return lanStarting;
}

ipcMain.handle('lan:connect', async (event, action, address) => {
  if (event.sender !== window?.webContents || !event.senderFrame || !isGamePage(event.senderFrame.url)) {
    throw Error('Origen LAN no admitido.');
  }
  if (action === 'create') lanOrigin = await enableLAN();
  else if (action === 'join') {
    let url;
    try { url = new URL(address); } catch { throw Error('Introduce la dirección HTTP que aparece en la sala.'); }
    if (url.protocol !== 'http:' || !privateAddress(url.hostname) || url.username || url.password) {
      throw Error('Introduce la dirección local IPv4 que aparece en la sala.');
    }
    lanOrigin = url.origin;
  } else throw Error('Acción LAN no disponible.');
  return lanOrigin;
});

function openGame() {
  window = new BrowserWindow({
    title: 'PokéSurvivor Offline',
    width: 1280,
    height: 800,
    minWidth: 680,
    minHeight: 450,
    backgroundColor: '#171625',
    autoHideMenuBar: true,
    icon: path.join(gameDirectory, 'assets', 'icons', 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  window.webContents.setWindowOpenHandler(({url}) => (
    isGamePage(url) ? {action: 'allow'} : {action: 'deny'}
  ));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isGamePage(url)) event.preventDefault();
  });
  window.loadFile(path.join(gameDirectory, 'index.html'));
}

app.whenReady().then(() => {
  const filter = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };
  const requests = session.defaultSession.webRequest;
  requests.onBeforeRequest(filter, (details, callback) => callback({ cancel: !isLANRequest(details) }));
  // Sólo esta ventana y la dirección elegida pueden usar las rutas HTTP de LAN.
  requests.onBeforeSendHeaders(filter, (details, callback) => {
    const headers = details.requestHeaders;
    if (isLANRequest(details)) for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'origin') delete headers[key];
    }
    callback({ requestHeaders: headers });
  });
  requests.onHeadersReceived(filter, (details, callback) => {
    if (!isLANRequest(details)) return callback({});
    callback({ responseHeaders: {
      ...details.responseHeaders,
      'Access-Control-Allow-Origin': ['null'],
      'Access-Control-Allow-Methods': ['GET, POST, OPTIONS'],
      'Access-Control-Allow-Headers': ['Content-Type, X-Room-Token, X-Frame-Number']
    } });
  });
  openGame();
});

app.on('window-all-closed', () => app.quit());
