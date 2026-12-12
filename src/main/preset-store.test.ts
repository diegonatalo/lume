import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PresetDraft } from '../shared/presets/schema'
import { createPresetStore } from './preset-store'

let dir: string
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'lume-presets-')), 'presets')
})
afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }))

const draft: PresetDraft = {
  name: 'Noite azul',
  description: '',
  operations: [{ type: 'saturation', amount: 0.7 }]
}

describe('preset store', () => {
  it('lists the built-in presets first, marked as such', async () => {
    const list = await createPresetStore(dir).list()
    expect(list[0]).toMatchObject({ id: 'dark-aesthetic', builtIn: true })
    expect(list.every((p) => p.builtIn)).toBe(true)
  })

  it('creates a preset with an id from its name, version 1', async () => {
    const store = createPresetStore(dir)
    const saved = await store.save(draft)
    expect(saved).toMatchObject({ id: 'noite-azul', version: 1, builtIn: false })
    expect(readdirSync(dir)).toEqual(['noite-azul.json'])
    expect(await store.find('noite-azul')).toMatchObject({ name: 'Noite azul' })
    expect((await store.save(draft)).id).toBe('noite-azul-2')
  })

  it('never takes the id of a built-in preset', async () => {
    const saved = await createPresetStore(dir).save({ ...draft, name: 'Dark aesthetic' })
    expect(saved.id).toBe('dark-aesthetic-2')
  })

  it('bumps the version only when the result changes', async () => {
    const store = createPresetStore(dir)
    const { id } = await store.save(draft)
    expect((await store.save({ ...draft, id, name: 'Outro nome' })).version).toBe(1)
    const changed = await store.save({
      ...draft,
      id,
      operations: [{ type: 'saturation', amount: 0.6 }]
    })
    expect(changed.version).toBe(2)
    expect(
      (await store.save({ ...draft, id, vignette: { amount: 0.2, start: 0.4, power: 2 } })).version
    ).toBe(3)
  })

  it('refuses to change or delete built-in presets', async () => {
    const store = createPresetStore(dir)
    await expect(store.save({ ...draft, id: 'dark-aesthetic' })).rejects.toMatchObject({
      code: 'read-only-preset'
    })
    await expect(store.remove('dark-aesthetic')).rejects.toMatchObject({ code: 'read-only-preset' })
    await expect(store.save({ ...draft, id: 'nope' })).rejects.toMatchObject({
      code: 'unknown-preset'
    })
  })

  it('deletes a user preset', async () => {
    const store = createPresetStore(dir)
    const { id } = await store.save(draft)
    await store.remove(id)
    expect(await store.find(id)).toBeUndefined()
  })

  it('skips invalid files and files whose name does not match the id', async () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'broken.json'), '{')
    writeFileSync(join(dir, 'wrong.json'), JSON.stringify({ ...draft, id: 'other', version: 1 }))
    writeFileSync(
      join(dir, 'dark-aesthetic.json'),
      JSON.stringify({ ...draft, id: 'dark-aesthetic', version: 9 })
    )
    const list = await createPresetStore(dir).list()
    expect(list.filter((p) => !p.builtIn)).toEqual([])
    expect(list.find((p) => p.id === 'dark-aesthetic')?.version).toBe(1)
  })
})

describe('cube import', () => {
  const cubeFile = (text: string): string => {
    const path = join(dir, '..', 'look.cube')
    writeFileSync(path, text)
    return path
  }
  const identity = (title = ''): string =>
    `${title ? `TITLE "${title}"\n` : ''}LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n`

  it('creates a preset named after the title, and keeps a copy of the cube by hash', async () => {
    const store = createPresetStore(dir)
    const preset = await store.importCube(cubeFile(identity('Cinema')))
    expect(preset).toMatchObject({ id: 'cinema', name: 'Cinema', version: 1, operations: [] })
    expect(preset.cube?.file).toBe('look.cube')
    expect(readdirSync(join(dir, 'cubes'))).toEqual([`${preset.cube?.sha256}.cube`])
    const cube = await store.loadCube(preset.cube!.sha256)
    expect(cube.size).toBe(2)
  })

  it('names the preset after the file when the cube has no title', async () => {
    const preset = await createPresetStore(dir).importCube(cubeFile(identity()))
    expect(preset.name).toBe('look')
  })

  it('rejects invalid cubes with the reason', async () => {
    await expect(
      createPresetStore(dir).importCube(cubeFile('LUT_3D_SIZE 2\n0 0 0\n'))
    ).rejects.toMatchObject({
      code: 'invalid-cube',
      message: expect.stringContaining('esperava 8')
    })
  })

  it('refuses a stored cube that was changed on disk', async () => {
    const store = createPresetStore(dir)
    const preset = await store.importCube(cubeFile(identity('X')))
    writeFileSync(join(dir, 'cubes', `${preset.cube!.sha256}.cube`), identity('Y'))
    await expect(store.loadCube(preset.cube!.sha256)).rejects.toMatchObject({
      code: 'invalid-cube'
    })
  })
})
