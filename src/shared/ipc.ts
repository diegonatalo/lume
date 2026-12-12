import { z } from 'zod'

/**
 * Typed IPC contract between the renderer and the main process.
 *
 * Every channel declares the schema of its input (validated in the main
 * process with `safeParse`) and the type of its output. The preload only
 * forwards calls on the channels listed here.
 */

export const appInfoSchema = z.undefined()

export type AppInfo = {
  version: string
  platform: NodeJS.Platform
}

export const ipcContract = {
  'app:info': { input: appInfoSchema, output: {} as AppInfo }
} as const

export type IpcContract = typeof ipcContract
export type IpcChannel = keyof IpcContract
export type IpcInput<C extends IpcChannel> = z.input<IpcContract[C]['input']>
export type IpcOutput<C extends IpcChannel> = IpcContract[C]['output']

export const ipcChannels = Object.keys(ipcContract) as IpcChannel[]

/** Events pushed from the main process to the renderer. */
export type IpcEvents = Record<string, never>
export type IpcEventName = keyof IpcEvents
export const ipcEventNames: IpcEventName[] = []

export type IpcError = { code: string; message: string }
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError }

/** The API the preload exposes as `window.lume`. */
export type LumeApi = {
  invoke: <C extends IpcChannel>(
    channel: C,
    ...input: IpcInput<C> extends undefined ? [] : [IpcInput<C>]
  ) => Promise<IpcResult<IpcOutput<C>>>
  on: <E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void) => () => void
}
