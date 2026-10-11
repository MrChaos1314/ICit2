const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('icitDesktop', {
  openVault: () => ipcRenderer.invoke('vault:open'),
  saveVault: (bytes, saveAs = false) => ipcRenderer.invoke('vault:save', bytes, saveAs),
  detach: () => ipcRenderer.invoke('vault:detach'),
  fetchProduct: (url) => ipcRenderer.invoke('supplier:fetch', url),
  fetchAsset: (url) => ipcRenderer.invoke('asset:fetch', url),
  git: (action) => ipcRenderer.invoke('git:action', action),
  openExternal: (url) => ipcRenderer.invoke('external:open', url),
});
