import { describe, expect, it, vi } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import { AppError, runHandler } from './ipc'

const event = {} as IpcMainInvokeEvent

describe('runHandler', () => {
  it('rejects input that does not match the channel schema', async () => {
    const handler = vi.fn()
    const result = await runHandler('app:info', handler, { evil: true }, event)
    expect(result).toEqual({
      ok: false,
      error: { code: 'invalid-input', message: 'Dados inválidos.' }
    })
    expect(handler).not.toHaveBeenCalled()
  })

  it('wraps the handler output', async () => {
    const result = await runHandler(
      'app:info',
      async () => ({ version: '1.0.0', platform: 'linux' }),
      undefined,
      event
    )
    expect(result).toEqual({ ok: true, data: { version: '1.0.0', platform: 'linux' } })
  })

  it('passes AppError codes through and hides other errors', async () => {
    const known = await runHandler(
      'app:info',
      async () => {
        throw new AppError('busy', 'Ocupado.')
      },
      undefined,
      event
    )
    expect(known).toEqual({ ok: false, error: { code: 'busy', message: 'Ocupado.' } })

    vi.spyOn(console, 'error').mockImplementation(() => {})
    const unknown = await runHandler(
      'app:info',
      async () => {
        throw new Error('secret path C:\\Users')
      },
      undefined,
      event
    )
    expect(unknown).toEqual({ ok: false, error: { code: 'internal', message: 'Algo deu errado.' } })
  })
})
