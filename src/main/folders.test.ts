import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFolderAccess } from './folders'
import { createSettingsStore } from './settings'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lume-folders-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('folder access', () => {
  it('refuses folders the user never picked', async () => {
    const access = createFolderAccess(createSettingsStore(join(dir, 'profile')))
    await expect(access.authorize(dir)).rejects.toMatchObject({ code: 'forbidden-folder' })
  })

  it('accepts folders picked in this session, under any spelling', async () => {
    const access = createFolderAccess(createSettingsStore(join(dir, 'profile')))
    access.allow(dir)
    expect(await access.authorize(join(dir, 'x', '..'))).toBe(dir)
  })

  it('accepts folders from the recent list', async () => {
    const settings = createSettingsStore(join(dir, 'profile'))
    await settings.addRecent(dir)
    expect(await createFolderAccess(settings).authorize(dir)).toBe(dir)
  })

  it('reports folders that no longer exist', async () => {
    const access = createFolderAccess(createSettingsStore(join(dir, 'profile')))
    access.allow(join(dir, 'gone'))
    await expect(access.authorize(join(dir, 'gone'))).rejects.toMatchObject({
      code: 'folder-missing'
    })
  })
})
