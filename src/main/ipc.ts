import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import {
  ipcContract,
  type IpcChannel,
  type IpcEventName,
  type IpcEvents,
  type IpcOutput,
  type IpcResult
} from '../shared/ipc'
import { isTrustedUrl } from './security'

type Parsed<C extends IpcChannel> = (typeof ipcContract)[C]['input'] extends {
  _zod: { output: infer O }
}
  ? O
  : never

export type IpcHandlers = {
  [C in IpcChannel]: (input: Parsed<C>, event: IpcMainInvokeEvent) => Promise<IpcOutput<C>>
}

/** Error with a stable code that the renderer can react to. */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

export const runHandler = async <C extends IpcChannel>(
  channel: C,
  handler: IpcHandlers[C],
  rawInput: unknown,
  event: IpcMainInvokeEvent
): Promise<IpcResult<IpcOutput<C>>> => {
  const parsed = ipcContract[channel].input.safeParse(rawInput)
  if (!parsed.success) {
    return { ok: false, error: { code: 'invalid-input', message: 'Dados inválidos.' } }
  }
  try {
    const data = await handler(parsed.data as Parsed<C>, event)
    return { ok: true, data }
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, error: { code: error.code, message: error.message } }
    }
    console.error(`[ipc] ${channel} failed`, error)
    return { ok: false, error: { code: 'internal', message: 'Algo deu errado.' } }
  }
}

export const registerIpcHandlers = (handlers: IpcHandlers): void => {
  for (const channel of Object.keys(handlers) as IpcChannel[]) {
    ipcMain.handle(channel, (event, rawInput: unknown) => {
      // Only the app's own page may call the main process.
      if (!isTrustedUrl(event.senderFrame?.url ?? '')) {
        return { ok: false, error: { code: 'forbidden', message: 'Origem não permitida.' } }
      }
      return runHandler(channel, handlers[channel] as IpcHandlers[typeof channel], rawInput, event)
    })
  }
}

export const sendEvent = <E extends IpcEventName>(
  target: WebContents,
  event: E,
  payload: IpcEvents[E]
): void => {
  if (!target.isDestroyed()) target.send(event, payload)
}
