import { app, BrowserWindow, dialog, shell } from 'electron'
import { join } from 'node:path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import workerPath from './worker?modulePath'
import { analyzeGallery } from '../shared/gallery'
import type { FolderView } from '../shared/ipc'
import { validateFolderName } from '../shared/naming'
import { createFolderAccess, folderName } from './folders'
import { AppError, registerIpcHandlers, sendEvent } from './ipc'
import { createFolderWatcher, type FolderWatcher } from './watcher'
import { folderForLaunch, pathFromArgv } from './launch'
import { createJobManager } from './jobs'
import { createPresetCompiler } from './preset-compiler'
import { createPresetStore } from './preset-store'
import { createPreviewCache } from './previews'
import { registerImageProtocol, registerSchemePrivileges } from './protocol'
import { createScanner } from './scan'
import { hardenSession, secureWebPreferences, setRendererUrl } from './security'
import { createSettingsStore } from './settings'
import { createWorkerExecutor } from './worker-pool'

// Tests point the app to a throwaway profile so they never touch the user's data.
if (process.env['LUME_USER_DATA_DIR']) app.setPath('userData', process.env['LUME_USER_DATA_DIR'])

registerSchemePrivileges()

// One app at a time: a second launch ("Abrir no Lume" on another folder) hands
// its folder to the window already open. The lock is per profile (userData).
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()

const runningThroughElectron = process.defaultApp === true
// Folder from the command line, waiting for the window to ask for it.
let pendingLaunch = pathFromArgv(process.argv, runningThroughElectron, process.cwd())

const createWindow = (): BrowserWindow => {
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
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
  if (!isFirstInstance) return
  electronApp.setAppUserModelId('dev.diegonatalo.lume')
  hardenSession()
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  const userData = app.getPath('userData')
  const settings = createSettingsStore(userData)
  const access = createFolderAccess(settings)
  const scanner = createScanner()
  const presetStore = createPresetStore(join(userData, 'presets'))
  const compile = createPresetCompiler(presetStore.loadCube)
  const previews = createPreviewCache(join(userData, 'cache'), compile)
  const jobs = createJobManager({
    scanner,
    resolvePreset: presetStore.find,
    compile,
    createExecutor: () => createWorkerExecutor(workerPath)
  })

  // Content hash -> path of the photos in the folders opened in this session.
  const photoPaths = new Map<string, string>()
  registerImageProtocol(previews, (hash) => photoPaths.get(hash), presetStore.find)

  const viewFolder = async (folder: string): Promise<FolderView> => {
    const photos = analyzeGallery(await scanner.scanFolder(folder))
    for (const photo of photos) photoPaths.set(photo.hash, join(folder, photo.name))
    return { path: folder, name: folderName(folder), photos, running: jobs.isRunning(folder) }
  }

  // One watched folder per window: the one its screen shows.
  const watchers = new Map<number, FolderWatcher>()
  const watchFor = (sender: Electron.WebContents, folder: string): void => {
    let watcher = watchers.get(sender.id)
    if (!watcher) {
      watcher = createFolderWatcher({
        onChange: (changed) => {
          viewFolder(changed).then(
            (view) => sendEvent(sender, 'folder:changed', view),
            (error) => console.warn('[watch] rescan failed', error)
          )
        },
        onError: (failed) => console.warn('[watch] cannot watch', failed)
      })
      watchers.set(sender.id, watcher)
      const id = sender.id
      sender.once('destroyed', () => {
        watchers.get(id)?.stop()
        watchers.delete(id)
      })
    }
    watcher.watch(folder)
  }

  const openFolder = async (folder: string, sender: Electron.WebContents): Promise<FolderView> => {
    const view = await viewFolder(folder)
    await settings.addRecent(folder)
    watchFor(sender, folder)
    return view
  }

  const recent = async (): Promise<{ path: string; name: string }[]> =>
    (await settings.load()).recentFolders.map((path) => ({ path, name: folderName(path) }))

  registerIpcHandlers({
    'app:info': async () => ({ version: app.getVersion(), platform: process.platform }),
    'presets:list': presetStore.list,
    'presets:save': presetStore.save,
    'presets:delete': ({ id }) => presetStore.remove(id),
    'presets:import-cube': async (_input, event) => {
      const window = BrowserWindow.fromWebContents(event.sender)
      const options: Electron.OpenDialogOptions = {
        title: 'Importar LUT .cube',
        properties: ['openFile'],
        filters: [{ name: 'LUT 3D', extensions: ['cube'] }]
      }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      const chosen = result.filePaths[0]
      if (result.canceled || !chosen) return null
      return presetStore.importCube(chosen)
    },
    'presets:cube': ({ sha256 }) => presetStore.loadCube(sha256),
    'folder:pick': async (_input, event) => {
      const window = BrowserWindow.fromWebContents(event.sender)
      const options: Electron.OpenDialogOptions = {
        title: 'Escolha a pasta com as fotos',
        properties: ['openDirectory']
      }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      const chosen = result.filePaths[0]
      if (result.canceled || !chosen) return null
      return openFolder(await access.authorize(access.allow(chosen)), event.sender)
    },
    'folder:open': async ({ path }, event) =>
      openFolder(await access.authorize(path), event.sender),
    'folder:launch': async (_input, event) => {
      const path = pendingLaunch
      pendingLaunch = null
      if (path === null) return null
      const folder = await folderForLaunch(path)
      if (folder === null) {
        throw new AppError('launch-not-folder', `“${path}” não é uma pasta nem uma foto.`)
      }
      return openFolder(access.allow(folder), event.sender)
    },
    'folder:close': async (_input, event) => watchers.get(event.sender.id)?.stop(),
    'folder:recent': recent,
    'folder:forget': async ({ path }) => {
      await settings.removeRecent(path)
      return recent()
    },
    'folder:reveal': async ({ path, subfolder }) => {
      const folder = await access.authorize(path)
      if (subfolder !== undefined && validateFolderName(subfolder)) {
        throw new AppError('invalid-output-name', 'Pasta inválida.')
      }
      const error = await shell.openPath(subfolder ? join(folder, subfolder) : folder)
      if (error) throw new AppError('reveal-failed', 'Não foi possível abrir a pasta.')
    },
    'job:start': async (request, event) => {
      const folder = await access.authorize(request.folder)
      return jobs.start(
        { ...request, folder },
        {
          progress: (progress) => sendEvent(event.sender, 'job:progress', progress),
          done: (summary) => sendEvent(event.sender, 'job:done', summary)
        }
      )
    },
    'job:cancel': async ({ jobId }) => jobs.cancel(jobId)
  })

  createWindow()

  app.on('second-instance', (_event, argv, workingDirectory) => {
    const window = BrowserWindow.getAllWindows()[0]
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
    const path = pathFromArgv(argv, runningThroughElectron, workingDirectory)
    if (path === null) return
    pendingLaunch = path
    sendEvent(window.webContents, 'folder:launch-requested', { path })
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  // Closing mid-run: stop dispatching. Finished photos are already in the
  // manifest; a half-written one is only a .tmp, removed on the next run.
  app.on('before-quit', () => jobs.cancelAll())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
