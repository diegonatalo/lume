import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { JobProgress, JobRequest, JobStartResult, JobSummary } from '../shared/jobs'
import { parseManifest, type Manifest } from '../shared/manifest'
import { createInlineExecutor } from './inline-executor'
import { createJobManager, type Executor, type JobManager } from './jobs'
import { createScanner, readLumeMark } from './scan'

const sources = join(__dirname, 'fixtures', 'sources')
let folder: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lume-jobs-'))
  for (const name of ['gradient.png', 'scene.jpg', 'tones.webp']) {
    copyFileSync(join(sources, name), join(folder, name))
  }
})

afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))

type Setup = {
  manager: JobManager
  progress: JobProgress[]
  apply: (
    request?: Partial<JobRequest>
  ) => Promise<{ start: JobStartResult; summary: JobSummary | null }>
}

const setup = (executor: () => Executor = () => createInlineExecutor()): Setup => {
  const manager = createJobManager({ scanner: createScanner(), createExecutor: executor })
  const progress: JobProgress[] = []
  const apply = async (
    request: Partial<JobRequest> = {}
  ): Promise<{ start: JobStartResult; summary: JobSummary | null }> => {
    let resolve!: (s: JobSummary) => void
    const done = new Promise<JobSummary>((r) => (resolve = r))
    const start = await manager.start(
      { folder, presetId: 'dark-aesthetic', include: readdirSync(folder), ...request },
      { progress: (p) => progress.push(p), done: resolve }
    )
    return { start, summary: start.kind === 'started' ? await done : null }
  }
  return { manager, apply, progress }
}

const out = (...parts: string[]): string => join(folder, 'dark-aesthetic', ...parts)
const manifest = (): Manifest | null =>
  parseManifest(JSON.parse(readFileSync(out('.lume.json'), 'utf8')))

describe('job manager', () => {
  it('edits every photo into <folder>/<preset>/ and writes the manifest', async () => {
    const { apply, progress } = setup()
    const { start, summary } = await apply()
    expect(start).toMatchObject({
      kind: 'started',
      outputName: 'dark-aesthetic',
      total: 3,
      skipped: 0
    })
    expect(summary).toMatchObject({
      rendered: 3,
      copied: 0,
      skipped: 0,
      failed: [],
      canceled: false
    })
    expect(readdirSync(out()).sort()).toEqual([
      '.lume.json',
      'gradient.jpg',
      'scene.jpg',
      'tones.jpg'
    ])
    expect(
      manifest()
        ?.entries.map((e) => [e.source, e.output, e.presetVersion])
        .sort()
    ).toEqual([
      ['gradient.png', 'gradient.jpg', 1],
      ['scene.jpg', 'scene.jpg', 1],
      ['tones.webp', 'tones.jpg', 1]
    ])
    expect(progress.at(-1)).toMatchObject({ done: 3, total: 3 })
    expect(await readLumeMark(out('scene.jpg'))).toBe('lume:dark-aesthetic@v1')
    // The originals are untouched.
    expect(readFileSync(join(folder, 'scene.jpg'))).toEqual(
      readFileSync(join(sources, 'scene.jpg'))
    )
  })

  it('redoes nothing on a second run', async () => {
    const { apply } = setup()
    await apply()
    const before = readFileSync(out('gradient.jpg'))
    const { start, summary } = await apply()
    expect(start).toMatchObject({ kind: 'started', total: 0, skipped: 3 })
    expect(summary).toMatchObject({ rendered: 0, copied: 0, skipped: 3 })
    expect(readFileSync(out('gradient.jpg'))).toEqual(before)
  })

  it('redoes only an original that changed', async () => {
    const { apply } = setup()
    await apply()
    copyFileSync(join(sources, 'noise.png'), join(folder, 'gradient.png'))
    const { summary } = await apply()
    expect(summary).toMatchObject({ rendered: 1, skipped: 2 })
    const entry = manifest()?.entries.find((e) => e.source === 'gradient.png')
    expect(entry?.output).toBe('gradient.jpg')
  })

  it('renders exact duplicates once and copies the result', async () => {
    copyFileSync(join(sources, 'gradient.png'), join(folder, 'gradient copy.png'))
    const { apply } = setup()
    const { summary } = await apply()
    expect(summary).toMatchObject({ rendered: 3, copied: 1 })
    expect(readFileSync(out('gradient copy.jpg'))).toEqual(readFileSync(out('gradient.jpg')))
  })

  it('never copies the result of an earlier run when the original failed now', async () => {
    const { apply } = setup()
    await apply({ include: ['scene.jpg'] })
    const before = readFileSync(out('scene.jpg'))
    // scene.jpg becomes another photo, with an exact duplicate, and its first edit fails.
    copyFileSync(join(sources, 'alpha.png'), join(folder, 'scene.jpg'))
    copyFileSync(join(sources, 'alpha.png'), join(folder, 'twin.png'))
    const inline = createInlineExecutor(1)
    let failures = 1
    const failsOnce: Executor = {
      ...inline,
      render: async (req) => {
        if (failures-- > 0) throw new Error('disk busy')
        await inline.render(req)
      }
    }
    const { summary } = await setup(() => failsOnce).apply({ include: ['scene.jpg', 'twin.png'] })
    expect(summary?.failed.map((f) => f.name)).toEqual(['scene.jpg'])
    expect(readFileSync(out('scene.jpg')).equals(before)).toBe(true)
    expect(readFileSync(out('twin.jpg')).equals(before)).toBe(false)
  })

  it('records the whole run even if the manifest was locked for a moment', async () => {
    const inline = createInlineExecutor(1)
    let renders = 0
    const locksManifest: Executor = {
      ...inline,
      render: async (req) => {
        await inline.render(req)
        // A folder in the way of the .tmp file makes every write fail until it goes.
        if (++renders === 1) {
          mkdirSync(out('.lume.json.tmp', 'x'), { recursive: true })
          setTimeout(() => rmSync(out('.lume.json.tmp'), { recursive: true, force: true }), 400)
        }
      }
    }
    const { summary } = await setup(() => locksManifest).apply()
    expect(summary).toMatchObject({ rendered: 3, failed: [] })
    expect(manifest()?.entries).toHaveLength(3)
    const { summary: again } = await setup().apply()
    expect(again).toMatchObject({ rendered: 0, skipped: 3 })
  })

  it('sends foto.png to foto-2.jpg when foto.jpg exists', async () => {
    copyFileSync(join(sources, 'noise.png'), join(folder, 'scene.png'))
    const { apply } = setup()
    await apply()
    const outputs = manifest()?.entries.map((e) => [e.source, e.output])
    expect(outputs).toContainEqual(['scene.jpg', 'scene.jpg'])
    expect(outputs).toContainEqual(['scene.png', 'scene-2.jpg'])
  })

  it('only applies to the photos the user included', async () => {
    const { apply } = setup()
    const { summary } = await apply({ include: ['scene.jpg'] })
    expect(summary).toMatchObject({ rendered: 1 })
    expect(readdirSync(out()).sort()).toEqual(['.lume.json', 'scene.jpg'])
  })

  it('refuses an existing folder without a manifest', async () => {
    mkdirSync(out())
    writeFileSync(out('mine.txt'), 'not from Lume')
    const { apply } = setup()
    const { start } = await apply()
    expect(start).toEqual({ kind: 'output-taken', outputName: 'dark-aesthetic' })
    expect(readdirSync(out())).toEqual(['mine.txt'])

    const other = await apply({ outputName: 'dark-feed' })
    expect(other.start).toMatchObject({ kind: 'started', outputName: 'dark-feed' })
  })

  it('asks when the folder holds another preset version, then honors the choice', async () => {
    const { apply } = setup()
    await apply()
    const tampered = manifest()!
    tampered.entries = tampered.entries.map((e) => ({ ...e, presetVersion: 99 }))
    writeFileSync(out('.lume.json'), JSON.stringify(tampered))

    const asked = await apply()
    expect(asked.start).toEqual({
      kind: 'preset-changed',
      previousVersions: [99],
      newFolderName: 'dark-aesthetic-v1'
    })

    const elsewhere = await apply({ choice: 'new-folder' })
    expect(elsewhere.start).toMatchObject({
      kind: 'started',
      outputName: 'dark-aesthetic-v1',
      total: 3
    })

    const redone = await apply({ choice: 'redo-all' })
    expect(redone.summary).toMatchObject({ rendered: 3 })
    expect(manifest()?.entries.every((e) => e.presetVersion === 1)).toBe(true)
  })

  it('runs one job per folder at a time', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const inline = createInlineExecutor(1)
    const slow: Executor = { ...inline, render: async (req) => (await gate, inline.render(req)) }
    const { manager, apply } = setup(() => slow)
    const first = apply()
    await expect.poll(() => manager.current(folder)?.total).toBe(3)
    expect(manager.current(folder)).toMatchObject({ done: 0, total: 3 })
    await expect(
      manager.start(
        { folder, presetId: 'dark-aesthetic', include: ['scene.jpg'] },
        { progress: () => {}, done: () => {} }
      )
    ).rejects.toMatchObject({ code: 'busy' })
    release()
    await first
    expect(manager.current(folder)).toBeNull()
  })

  it('stops on cancel and leaves no .tmp behind; the next run finishes the rest', async () => {
    const inline = createInlineExecutor(1)
    const holder: { manager?: JobManager } = {}
    const cancelAfterFirst: Executor = {
      ...inline,
      render: async (req) => {
        await inline.render(req)
        // Cancel while the first photo is finishing.
        holder.manager?.cancelAll()
      }
    }
    const env = setup(() => cancelAfterFirst)
    holder.manager = env.manager
    const { summary } = await env.apply()
    expect(summary).toMatchObject({ rendered: 1, canceled: true, remaining: 2 })
    expect(readdirSync(out()).filter((n) => n.endsWith('.tmp'))).toEqual([])

    const { summary: rest } = await setup().apply()
    expect(rest).toMatchObject({ rendered: 2, skipped: 1 })
  })

  it('cleans .tmp leftovers of an interrupted run', async () => {
    const { apply } = setup()
    await apply({ include: ['scene.jpg'] })
    writeFileSync(out('gradient.jpg.tmp'), 'half written')
    await apply()
    expect(readdirSync(out()).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('reports photos that fail and keeps going', async () => {
    writeFileSync(join(folder, 'broken.jpg'), 'not a jpeg')
    const { apply } = setup()
    const { summary } = await apply()
    expect(summary?.rendered).toBe(3)
    expect(summary?.failed).toEqual([{ name: 'broken.jpg', message: expect.any(String) }])
    expect(readdirSync(out())).not.toContain('broken.jpg')
    expect(manifest()?.entries.map((e) => e.source)).not.toContain('broken.jpg')
  })

  it('rejects unknown presets, empty selections and bad folder names', async () => {
    const { apply } = setup()
    await expect(apply({ presetId: 'nope' })).rejects.toMatchObject({ code: 'unknown-preset' })
    await expect(apply({ include: [] })).rejects.toMatchObject({ code: 'nothing-selected' })
    await expect(apply({ outputName: '../fora' })).rejects.toMatchObject({
      code: 'invalid-output-name'
    })
  })

  it('writes edits that keep the 4:4:4 JPEG settings', async () => {
    const { apply } = setup()
    await apply({ include: ['tones.webp'] })
    expect(await sharp(out('tones.jpg')).metadata()).toMatchObject({
      format: 'jpeg',
      chromaSubsampling: '4:4:4'
    })
  })

  it('applies user presets resolved by id, with their own mark and folder', async () => {
    const mine = {
      id: 'noite-azul',
      version: 3,
      name: 'Noite azul',
      description: '',
      operations: [{ type: 'saturation' as const, amount: 0.5 }]
    }
    const manager = createJobManager({
      scanner: createScanner(),
      createExecutor: () => createInlineExecutor(),
      resolvePreset: async (id) => (id === mine.id ? mine : undefined)
    })
    const summary = await new Promise<JobSummary>((resolve, reject) => {
      manager
        .start(
          { folder, presetId: 'noite-azul', include: ['scene.jpg'] },
          { progress: () => {}, done: resolve }
        )
        .catch(reject)
    })
    expect(summary).toMatchObject({ rendered: 1, outputName: 'noite-azul' })
    expect(await readLumeMark(join(folder, 'noite-azul', 'scene.jpg'))).toBe('lume:noite-azul@v3')
  })
})
