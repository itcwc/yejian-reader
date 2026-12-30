const { contextBridge, ipcRenderer } = require('electron')
const { version } = require('../package.json')

contextBridge.exposeInMainWorld('yejian', {
  installLocale: process.argv.find(arg => arg.startsWith('--install-locale='))?.split('=')[1],
  platform: 'desktop',
  os: process.platform,
  version,
  setAppTheme: (theme, reading) => ipcRenderer.send('theme:set', theme, reading),
  davRequest: (payload) => ipcRenderer.invoke('dav:request', payload),
  lan: {
    addresses: () => ipcRenderer.invoke('lan:addresses'),
    start: (direction, payload, host) => ipcRenderer.invoke('lan:start', direction, payload, host),
    status: () => ipcRenderer.invoke('lan:status'),
    take: () => ipcRenderer.invoke('lan:take'),
    finish: (result) => ipcRenderer.invoke('lan:finish', result),
    stop: () => ipcRenderer.invoke('lan:stop'),
  },
  updates: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: (callback) => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('update:status', listener)
      return () => ipcRenderer.removeListener('update:status', listener)
    },
  },
})
