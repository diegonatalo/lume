import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { LumeApi } from '../shared/ipc'
import { allowedChannels, allowedEvents } from './allowlist'

const api: LumeApi = {
  invoke: (channel, ...input) => {
    if (!allowedChannels.includes(channel)) {
      return Promise.reject(new Error(`Unknown channel ${channel}`))
    }
    return ipcRenderer.invoke(channel, input[0])
  },
  on: (event, listener) => {
    if (!allowedEvents.includes(event)) throw new Error(`Unknown event ${String(event)}`)
    const wrapped = (_e: IpcRendererEvent, payload: unknown): void =>
      listener(payload as Parameters<typeof listener>[0])
    ipcRenderer.on(event, wrapped)
    return () => {
      ipcRenderer.removeListener(event, wrapped)
    }
  }
}

contextBridge.exposeInMainWorld('lume', api)
