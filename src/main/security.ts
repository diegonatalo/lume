import { app, session, shell, type BrowserWindow } from 'electron'

/** URL the renderer is served from (dev server in development, file in production). */
let rendererOrigin: string | null = null

export const setRendererUrl = (url: string): void => {
  rendererOrigin = url.startsWith('file:') ? 'file:' : new URL(url).origin
}

export const isTrustedUrl = (url: string): boolean => {
  if (!rendererOrigin || !url) return false
  if (rendererOrigin === 'file:') return url.startsWith('file:')
  try {
    return new URL(url).origin === rendererOrigin
  } catch {
    return false
  }
}

/** Process-wide hardening, applied once before any window is created. */
export const hardenSession = (): void => {
  // No camera, microphone, notifications, geolocation...: the app needs none.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false)
  )
  session.defaultSession.setPermissionCheckHandler(() => false)

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.on('will-navigate', (event, url) => {
      if (!isTrustedUrl(url)) event.preventDefault()
    })
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
  })
}

export const secureWebPreferences = (
  preload: string
): Electron.BrowserWindowConstructorOptions['webPreferences'] => ({
  preload,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  spellcheck: false
})

export type SecureWindow = BrowserWindow
