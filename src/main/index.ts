import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerIpcHandlers } from './ipc'
import { hardenSession, secureWebPreferences, setRendererUrl } from './security'

// Tests point the app to a throwaway profile so they never touch the user's data.
if (process.env['LUME_USER_DATA_DIR']) app.setPath('userData', process.env['LUME_USER_DATA_DIR'])

const createWindow = (): BrowserWindow => {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Lume',
    backgroundColor: '#0d0d10',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: secureWebPreferences(join(__dirname, '../preload/index.js'))
  })

  window.on('ready-to-show', () => window.show())

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    setRendererUrl(process.env['ELECTRON_RENDERER_URL'])
    void window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    setRendererUrl('file:')
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

void app.whenReady().then(() => {
  electronApp.setAppUserModelId('dev.diegonatalo.lume')
  hardenSession()

  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  registerIpcHandlers({
    'app:info': async () => ({ version: app.getVersion(), platform: process.platform })
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
