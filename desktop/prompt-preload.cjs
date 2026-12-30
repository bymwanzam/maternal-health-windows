// For prompt.html, the small window that stands in for window.prompt().
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ask', {
  question: () => ipcRenderer.invoke('prompt-question'),
  answer: value => ipcRenderer.send('prompt-answer', value),
})
