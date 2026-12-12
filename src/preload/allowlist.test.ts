import { describe, expect, it } from 'vitest'
import { ipcChannels, ipcEventNames } from '../shared/ipc'
import { allowedChannels, allowedEvents } from './allowlist'

describe('preload allowlist', () => {
  it('matches the IPC contract channels', () => {
    expect([...allowedChannels].sort()).toEqual([...ipcChannels].sort())
  })

  it('matches the IPC contract events', () => {
    expect([...allowedEvents].sort()).toEqual([...ipcEventNames].sort())
  })
})
