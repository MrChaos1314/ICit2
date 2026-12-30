const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('icitDesktop', {
  startupVault: () => ipcRenderer.invoke('vault:startup'),
  setStartupVault: (enabled) => ipcRenderer.invoke('vault:set-startup', enabled),
  preserveRecovery: (bytes) => ipcRenderer.invoke('vault:preserve-recovery', bytes),
  openVault: () => ipcRenderer.invoke('vault:open'),
  saveVault: (bytes, saveAs = false, protectBackup = false) =>
    ipcRenderer.invoke('vault:save', bytes, saveAs, protectBackup),
  detach: () => ipcRenderer.invoke('vault:detach'),
  fetchProduct: (url) => ipcRenderer.invoke('supplier:fetch', url),
  fetchAsset: (url) => ipcRenderer.invoke('asset:fetch', url),
  git: (action) => ipcRenderer.invoke('git:action', action),
  openExternal: (url) => ipcRenderer.invoke('external:open', url),
});
