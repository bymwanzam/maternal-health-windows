// The only things the pages can ask of Windows (used by src/mobile/boot.js). main.cjs answers them.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('mhraDesktop', {
  request: options => ipcRenderer.invoke('request', options),
  clearSession: () => ipcRenderer.invoke('clear-session'),
  saveFile: file => ipcRenderer.invoke('save-file', file),
  print: () => ipcRenderer.invoke('print'),
  /** How many changes are not sent yet: asked about when the window is closed. */
  setPending: n => ipcRenderer.send('pending', n),
  // Electron has no window.prompt(), and its own confirm() can leave the text fields without keyboard focus
  confirm: message => ipcRenderer.sendSync('confirm', String(message)),
  prompt: (message, value) => ipcRenderer.sendSync('prompt', String(message), String(value ?? '')),
})
