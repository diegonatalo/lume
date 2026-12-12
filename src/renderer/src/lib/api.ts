import type { IpcChannel, IpcInput, IpcOutput } from '../../../shared/ipc'

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

/** Calls the main process and unwraps the result; errors become `ApiError` with a message for the user. */
export const call = async <C extends IpcChannel>(
  channel: C,
  ...input: IpcInput<C> extends undefined ? [] : [IpcInput<C>]
): Promise<IpcOutput<C>> => {
  const result = await window.lume.invoke(channel, ...input)
  if (!result.ok) throw new ApiError(result.error.code, result.error.message)
  return result.data
}

export const messageOf = (error: unknown): string =>
  error instanceof ApiError ? error.message : 'Algo deu errado. Tente de novo.'
