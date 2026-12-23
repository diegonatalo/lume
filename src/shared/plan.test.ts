import { describe, expect, it } from 'vitest'
import { emptyManifest, type Manifest, type ManifestEntry } from './manifest'
import { planJob, versionedFolderName, type JobPlan, type PlanPhoto, type PresetRef } from './plan'

const h = (c: string): string => c.repeat(64)
const preset: PresetRef = { id: 'dark-aesthetic', version: 1, paramsHash: h('p') }

const entry = (
  source: string,
  hash: string,
  output: string,
  extra: Partial<ManifestEntry> = {}
): ManifestEntry => ({
  source,
  sourceHash: hash,
  presetId: preset.id,
  presetVersion: preset.version,
  paramsHash: preset.paramsHash,
  output,
  createdAt: '2026-12-12T00:00:00.000Z',
  ...extra
})

const manifestWith = (...entries: ManifestEntry[]): Manifest => ({
  ...emptyManifest(preset.id),
  entries
})

const plan = (
  photos: PlanPhoto[],
  options: { manifest?: Manifest | null; outputFiles?: string[]; redoAll?: boolean } = {}
): JobPlan => {
  const result = planJob({
    photos,
    manifest: options.manifest ?? null,
    preset,
    outputFiles: options.outputFiles ?? [],
    folderNames: photos.map((p) => p.name),
    redoAll: options.redoAll
  })
  if (result.kind !== 'plan') throw new Error(`expected a plan, got ${result.kind}`)
  return result.plan
}

describe('planJob', () => {
  it('renders every photo into <stem>.jpg on the first run', () => {
    expect(
      plan([
        { name: 'a.png', hash: h('1') },
        { name: 'b.jpeg', hash: h('2') }
      ])
    ).toEqual({
      tasks: [
        { kind: 'render', source: 'a.png', sourceHash: h('1'), output: 'a.jpg' },
        { kind: 'render', source: 'b.jpeg', sourceHash: h('2'), output: 'b.jpg' }
      ],
      skipped: []
    })
  })

  it('skips photos whose original and preset version match the manifest', () => {
    const result = plan([{ name: 'a.png', hash: h('1') }], {
      manifest: manifestWith(entry('a.png', h('1'), 'a.jpg')),
      outputFiles: ['a.jpg']
    })
    expect(result).toEqual({ tasks: [], skipped: ['a.png'] })
  })

  it('redoes only the original that changed, keeping its output name', () => {
    const result = plan(
      [
        { name: 'a.png', hash: h('9') },
        { name: 'b.png', hash: h('2') }
      ],
      {
        manifest: manifestWith(entry('a.png', h('1'), 'a.jpg'), entry('b.png', h('2'), 'b.jpg')),
        outputFiles: ['a.jpg', 'b.jpg']
      }
    )
    expect(result.tasks).toEqual([
      { kind: 'render', source: 'a.png', sourceHash: h('9'), output: 'a.jpg' }
    ])
    expect(result.skipped).toEqual(['b.png'])
  })

  it('redoes a photo whose output file was deleted', () => {
    const result = plan([{ name: 'a.png', hash: h('1') }], {
      manifest: manifestWith(entry('a.png', h('1'), 'a.jpg')),
      outputFiles: []
    })
    expect(result.tasks).toHaveLength(1)
  })

  it('gives foto-2.jpg to the second of foto.jpg and foto.png', () => {
    const result = plan([
      { name: 'foto.jpg', hash: h('1') },
      { name: 'foto.png', hash: h('2') }
    ])
    expect(result.tasks.map((t) => t.output)).toEqual(['foto.jpg', 'foto-2.jpg'])
  })

  it('keeps the names stable on later runs', () => {
    const manifest = manifestWith(
      entry('foto.jpg', h('1'), 'foto.jpg'),
      entry('foto.png', h('2'), 'foto-2.jpg')
    )
    const result = plan(
      [
        { name: 'foto.jpg', hash: h('1') },
        { name: 'foto.png', hash: h('3') }
      ],
      {
        manifest,
        outputFiles: ['foto.jpg', 'foto-2.jpg']
      }
    )
    expect(result.tasks).toEqual([
      { kind: 'render', source: 'foto.png', sourceHash: h('3'), output: 'foto-2.jpg' }
    ])
  })

  it('never takes the name of a file it did not create, ignoring case', () => {
    const result = plan([{ name: 'Praia.png', hash: h('1') }], { outputFiles: ['praia.JPG'] })
    expect(result.tasks[0].output).toBe('Praia-2.jpg')
  })

  it('does not hand a name promised to another original, even if its file is gone', () => {
    const result = plan([{ name: 'a.webp', hash: h('5') }], {
      manifest: manifestWith(entry('a.png', h('1'), 'a.jpg')),
      outputFiles: []
    })
    expect(result.tasks[0].output).toBe('a-2.jpg')
  })

  it('renders an exact duplicate once and copies the result', () => {
    const result = plan([
      { name: 'a.jpg', hash: h('1') },
      { name: 'a copy.jpg', hash: h('1') },
      { name: 'b.jpg', hash: h('2') }
    ])
    expect(result.tasks).toEqual([
      { kind: 'render', source: 'a.jpg', sourceHash: h('1'), output: 'a.jpg' },
      {
        kind: 'copy',
        source: 'a copy.jpg',
        sourceHash: h('1'),
        output: 'a copy.jpg',
        from: 'a.jpg'
      },
      { kind: 'render', source: 'b.jpg', sourceHash: h('2'), output: 'b.jpg' }
    ])
  })

  it('copies a duplicate from a result made in an earlier run', () => {
    const result = plan(
      [
        { name: 'a.jpg', hash: h('1') },
        { name: 'z.jpg', hash: h('1') }
      ],
      {
        manifest: manifestWith(entry('a.jpg', h('1'), 'a.jpg')),
        outputFiles: ['a.jpg']
      }
    )
    expect(result).toEqual({
      tasks: [
        { kind: 'copy', source: 'z.jpg', sourceHash: h('1'), output: 'z.jpg', from: 'a.jpg' }
      ],
      skipped: ['a.jpg']
    })
  })

  it('never copies from a file the same run writes over', () => {
    // a.png and b.png swapped names since the last run.
    const swapped = manifestWith(entry('a.png', h('1'), 'a.jpg'), entry('b.png', h('2'), 'b.jpg'))
    expect(
      plan(
        [
          { name: 'a.png', hash: h('2') },
          { name: 'b.png', hash: h('1') }
        ],
        { manifest: swapped, outputFiles: ['a.jpg', 'b.jpg'] }
      ).tasks
    ).toEqual([
      { kind: 'render', source: 'a.png', sourceHash: h('2'), output: 'a.jpg' },
      { kind: 'render', source: 'b.png', sourceHash: h('1'), output: 'b.jpg' }
    ])
  })

  it('edits a renamed photo again when its old name now belongs to another one', () => {
    // a.png became c.png, and a new photo took the name a.png.
    expect(
      plan(
        [
          { name: 'a.png', hash: h('9') },
          { name: 'c.png', hash: h('1') }
        ],
        { manifest: manifestWith(entry('a.png', h('1'), 'a.jpg')), outputFiles: ['a.jpg'] }
      ).tasks
    ).toEqual([
      { kind: 'render', source: 'a.png', sourceHash: h('9'), output: 'a.jpg' },
      { kind: 'render', source: 'c.png', sourceHash: h('1'), output: 'c.jpg' }
    ])
  })

  it('asks before touching results of another preset version', () => {
    const result = planJob({
      photos: [{ name: 'a.png', hash: h('1') }],
      manifest: manifestWith(
        entry('a.png', h('1'), 'a.jpg', { presetVersion: 0 + 1, paramsHash: h('o') })
      ),
      preset: { ...preset, version: 2 },
      outputFiles: ['a.jpg'],
      folderNames: ['a.png']
    })
    expect(result).toEqual({ kind: 'preset-changed', previousVersions: [1] })
  })

  it('treats changed parameters without a version bump as a change too', () => {
    const result = planJob({
      photos: [{ name: 'a.png', hash: h('1') }],
      manifest: manifestWith(entry('a.png', h('1'), 'a.jpg', { paramsHash: h('o') })),
      preset,
      outputFiles: ['a.jpg'],
      folderNames: ['a.png']
    })
    expect(result.kind).toBe('preset-changed')
  })

  it('redoes everything, in place, when the user chooses to', () => {
    const result = plan([{ name: 'a.png', hash: h('1') }], {
      manifest: manifestWith(entry('a.png', h('1'), 'a.jpg', { presetVersion: 7 })),
      outputFiles: ['a.jpg'],
      redoAll: true
    })
    expect(result.tasks).toEqual([
      { kind: 'render', source: 'a.png', sourceHash: h('1'), output: 'a.jpg' }
    ])
  })

  it('ignores old-version results whose original is gone', () => {
    const result = plan([{ name: 'b.png', hash: h('2') }], {
      manifest: manifestWith(entry('a.png', h('1'), 'a.jpg', { presetVersion: 7 })),
      outputFiles: ['a.jpg']
    })
    expect(result.tasks.map((t) => t.output)).toEqual(['b.jpg'])
  })
})

describe('versionedFolderName', () => {
  it('appends the version', () => {
    expect(versionedFolderName('dark-aesthetic', 2)).toBe('dark-aesthetic-v2')
  })
})
