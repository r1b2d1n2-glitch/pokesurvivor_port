const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('PokeSurvivorDesktop', {
  lan: (action, address) => ipcRenderer.invoke('lan:connect', action, address)
});
