const { app, BrowserWindow, ipcMain, dialog, shell, session, protocol } = require('electron');
const path = require('node:path');
const { readVault, atomicSave, saveTarget } = require('./vault-file.cjs');
const { fetchPublic } = require('./network.cjs');
const { gitAction } = require('./git.cjs');
const { startupVaultStore } = require('./startup-vault.cjs');
let win,
  bound = null,
  queue = Promise.resolve();
const dev = process.argv.includes('--dev');
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'icit',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);
const serial = (fn) => {
  const task = queue.then(fn);
  queue = task.catch(() => {});
  return task;
};
function trusted(event) {
  const url = event.senderFrame?.url || '';
  const expected = dev ? 'http://127.0.0.1:5173/' : 'icit://app/';
  if (
    event.sender !== win.webContents ||
    event.senderFrame !== win.webContents.mainFrame ||
    !url.startsWith(expected)
  )
    throw new Error('Untrusted request.');
}
const handle = (name, fn) =>
  ipcMain.handle(name, (event, ...args) => {
    trusted(event);
    return fn(...args);
  });
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});
if (primary)
  app.whenReady().then(() => {
    const startup = startupVaultStore(app.getPath('userData'));
    if (!dev)
      protocol.handle('icit', async (request) => {
        try {
          const url = new URL(request.url);
          if (url.hostname !== 'app') return new Response('Not found', { status: 404 });
          const root = path.resolve(__dirname, '../dist');
          const file = path.resolve(
            root,
            '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname),
          );
          if (path.relative(root, file).startsWith('..'))
            return new Response('Not found', { status: 404 });
          const mime =
            {
              '.html': 'text/html',
              '.js': 'text/javascript',
              '.mjs': 'text/javascript',
              '.css': 'text/css',
              '.wasm': 'application/wasm',
              '.svg': 'image/svg+xml',
              '.png': 'image/png',
              '.webmanifest': 'application/manifest+json',
            }[path.extname(file)] || 'application/octet-stream';
          return new Response(await require('node:fs/promises').readFile(file), {
            headers: { 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff' },
          });
        } catch {
          return new Response('Not found', { status: 404 });
        }
      });
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
      callback(false),
    );
    win = new BrowserWindow({
      width: 1440,
      height: 940,
      minWidth: 860,
      minHeight: 620,
      backgroundColor: '#f4f6f3',
      title: 'ICit2',
      icon: path.join(__dirname, '../public/icon.png'),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    handle('vault:startup', () =>
      serial(async () => {
        const result = await startup.open();
        if (!result || result.error) return result;
        bound = { file: result.path, hash: result.hash };
        return { data: new Uint8Array(result.bytes), name: result.name, path: result.path };
      }),
    );
    handle('vault:set-startup', (enabled) =>
      serial(async () => {
        if (typeof enabled !== 'boolean') throw new Error('Invalid startup-file setting.');
        return startup.setPath(enabled ? bound?.file : null);
      }),
    );
    handle('vault:preserve-recovery', (bytes) => serial(() => startup.preserveRecovery(bytes)));
    handle('vault:open', () =>
      serial(async () => {
        const result = await dialog.showOpenDialog(win, {
          properties: ['openFile'],
          filters: [{ name: 'ICit2 inventory', extensions: ['icit'] }],
        });
        if (result.canceled) return null;
        const file = result.filePaths[0],
          { bytes, hash } = await readVault(file);
        bound = { file, hash };
        return { data: new Uint8Array(bytes), name: path.basename(file), path: file };
      }),
    );
    handle('vault:save', (input, mode, protectBackup) =>
      serial(async () => {
        if (!['save', 'export', 'saveAs'].includes(mode)) throw new Error('Invalid save mode.');
        const bytes = Buffer.from(input);
        let target = bound;
        if (!target || mode !== 'save') {
          const result = await dialog.showSaveDialog(win, {
            defaultPath:
              bound && mode === 'export'
                ? path.join(path.dirname(bound.file), path.parse(bound.file).name + '-copy.icit')
                : bound?.file || 'inventory.icit',
            filters: [{ name: 'ICit2 inventory', extensions: ['icit'] }],
          });
          if (result.canceled) return null;
          target = await saveTarget(bound, result.filePath);
        }
        const hash = await atomicSave(
          target.file,
          bytes,
          target.hash,
          protectBackup === true && target === bound,
        );
        if (mode === 'export' && bound && target !== bound)
          return { copy: true, path: target.file };
        bound = { file: target.file, hash };
        return { path: bound.file, name: path.basename(bound.file) };
      }),
    );
    handle('vault:detach', () =>
      serial(async () => {
        bound = null;
      }),
    );
    handle('supplier:fetch', async (url) =>
      (await fetchPublic(url, { supplier: true, limit: 8 * 1024 * 1024 })).data.toString('utf8'),
    );
    handle('asset:fetch', async (url) => {
      const result = await fetchPublic(url);
      return { ...result, data: new Uint8Array(result.data) };
    });
    handle('git:action', (action) =>
      serial(async () => {
        const result = await gitAction(bound?.file, action);
        if (action === 'pull') {
          const current = await readVault(bound.file);
          bound = { ...bound, hash: current.hash };
          return {
            ...result,
            data: new Uint8Array(current.bytes),
            name: path.basename(bound.file),
          };
        }
        return result;
      }),
    );
    handle('external:open', async (value) => {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw new Error('Invalid external URL.');
      await shell.openExternal(url.href);
    });
    if (dev) win.loadURL('http://127.0.0.1:5173/');
    else win.loadURL('icit://app/');
  });
app.on('window-all-closed', () => app.quit());
