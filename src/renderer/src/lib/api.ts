import { invoke } from '@tauri-apps/api/core'
import type { LumeCommands } from '../../../shared/ipc'

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

type Input<C extends keyof LumeCommands> = LumeCommands[C]['input']

/** Calls the app; its errors become `ApiError` with a message for the user. */
export const call = async <C extends keyof LumeCommands>(
  command: C,
  ...[input]: Input<C> extends undefined ? [] : [Input<C>]
): Promise<LumeCommands[C]['output']> => {
  try {
    return await invoke(command, { input })
  } catch (error) {
    const { code, message } = (error ?? {}) as Partial<ApiError>
    if (!code || !message) throw error
    throw new ApiError(code, message)
  }
}

export const messageOf = (error: unknown): string =>
  error instanceof ApiError ? error.message : 'Algo deu errado. Tente de novo.'
