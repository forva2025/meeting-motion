const { contextBridge, ipcRenderer } = require('electron')

const subscribe = (channel, callback) => {
  const handler = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('meetingMotion', {
  state: {
    load: () => ipcRenderer.invoke('state:load'),
    saveSettings: (settings) => ipcRenderer.invoke('state:save-settings', settings),
    saveApiKey: (apiKey) => ipcRenderer.invoke('state:save-api-key', apiKey),
  },
  meetings: {
    create: (meeting) => ipcRenderer.invoke('meeting:create', meeting),
    update: (meeting) => ipcRenderer.invoke('meeting:update', meeting),
    remove: (id) => ipcRenderer.invoke('meeting:remove', id),
    export: (id, format) => ipcRenderer.invoke('meeting:export', { id, format }),
  },
  context: {
    importFiles: () => ipcRenderer.invoke('context:import-files'),
    captureScreen: () => ipcRenderer.invoke('context:capture-screen'),
  },
  ai: {
    ask: (payload) => ipcRenderer.invoke('ai:ask', payload),
    transcribe: (payload) => ipcRenderer.invoke('ai:transcribe', payload),
    notes: (payload) => ipcRenderer.invoke('ai:notes', payload),
  },
  overlay: {
    show: (payload) => ipcRenderer.invoke('overlay:show', payload),
    hide: () => ipcRenderer.invoke('overlay:hide'),
    update: (payload) => ipcRenderer.invoke('overlay:update', payload),
    action: (action) => ipcRenderer.invoke('overlay:action', action),
    onAction: (callback) => subscribe('overlay:action', callback),
    onState: (callback) => subscribe('overlay:state', callback),
  },
  autotype: {
    start: (payload) => ipcRenderer.invoke('autotype:start', payload),
    pause: () => ipcRenderer.invoke('autotype:pause'),
    resume: () => ipcRenderer.invoke('autotype:resume'),
    cancel: () => ipcRenderer.invoke('autotype:cancel'),
    onState: (callback) => subscribe('autotype:state', callback),
  },
  shortcuts: {
    onAction: (callback) => subscribe('shortcut:action', callback),
  },
})
