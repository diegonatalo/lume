import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSettingsStore } from './settings'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lume-settings-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('settings store', () => {
  it('starts empty and keeps recent folders, newest first, without repeats', async () => {
    const store = createSettingsStore(dir)
    expect(await store.load()).toEqual({ recentFolders: [] })
    await store.addRecent('/a')
    await store.addRecent('/b')
    expect(await store.addRecent('/a')).toEqual(['/a', '/b'])
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))).toEqual({
      recentFolders: ['/a', '/b']
    })
    expect(await createSettingsStore(dir).load()).toEqual({ recentFolders: ['/a', '/b'] })
  })

  it('keeps at most 8 folders', async () => {
    const store = createSettingsStore(dir)
    for (let i = 0; i < 10; i++) await store.addRecent(`/f${i}`)
    expect((await store.load()).recentFolders).toHaveLength(8)
  })

  it('removes a folder', async () => {
    const store = createSettingsStore(dir)
    await store.addRecent('/a')
    expect(await store.removeRecent('/a')).toEqual([])
  })

  it('falls back to defaults on a corrupt file', async () => {
    writeFileSync(join(dir, 'settings.json'), '{ not json')
    expect(await createSettingsStore(dir).load()).toEqual({ recentFolders: [] })
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ recentFolders: 'x' }))
    expect(await createSettingsStore(dir).load()).toEqual({ recentFolders: [] })
  })
})
