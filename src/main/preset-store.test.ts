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
