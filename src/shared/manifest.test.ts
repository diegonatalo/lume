import { describe, expect, it } from 'vitest'
import { emptyManifest, parseManifest, upsertEntry } from './manifest'

const entry = {
  source: 'a.png',
  sourceHash: 'a'.repeat(64),
  presetId: 'dark-aesthetic',
  presetVersion: 1,
  paramsHash: 'b'.repeat(64),
  output: 'a.jpg',
  createdAt: '2026-12-12T00:00:00.000Z'
}

describe('parseManifest', () => {
  it('accepts a valid manifest', () => {
    const manifest = { ...emptyManifest('dark-aesthetic'), entries: [entry] }
    expect(parseManifest(JSON.parse(JSON.stringify(manifest)))).toEqual(manifest)
  })

  it.each([
    null,
    'text',
    { app: 'other', format: 1, presetId: 'x', entries: [] },
    { app: 'lume', format: 2, presetId: 'x', entries: [] },
    { app: 'lume', format: 1, presetId: 'x', entries: [{ ...entry, sourceHash: 'short' }] },
    { app: 'lume', format: 1, presetId: 'x', entries: [{ ...entry, output: '../../evil.jpg' }] },
    { app: 'lume', format: 1, presetId: 'x', entries: [{ ...entry, output: 'C:evil.jpg' }] },
    { app: 'lume', format: 1, presetId: 'x', entries: [{ ...entry, source: '..' }] }
  ])('rejects %j', (value) => {
    expect(parseManifest(value)).toBeNull()
  })
})

describe('upsertEntry', () => {
  it('replaces the entry of the same source', () => {
    const first = upsertEntry(emptyManifest('dark-aesthetic'), entry)
    const second = upsertEntry(first, { ...entry, sourceHash: 'c'.repeat(64) })
    expect(second.entries).toEqual([{ ...entry, sourceHash: 'c'.repeat(64) }])
  })
})
