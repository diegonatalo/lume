import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findPreset } from '../shared/presets'
import { compilePreset, renderJpeg } from './render'
import { createScanner, findLumeMark } from './scan'

const sources = join(__dirname, 'fixtures', 'sources')
let folder: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lume-scan-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))

describe('findLumeMark', () => {
  it('finds the mark inside raw EXIF bytes', () => {
    const exif = Buffer.from('Exif\0\0MM\0*lume:dark-aesthetic@v12\0Lume\0', 'latin1')
    expect(findLumeMark(exif)).toBe('lume:dark-aesthetic@v12')
  })

  it('returns null without a mark', () => {
    expect(findLumeMark(undefined)).toBeNull()
    expect(findLumeMark(Buffer.from('Exif\0\0Canon'))).toBeNull()
  })
})

describe('scanFolder', () => {
  it('lists only top-level images, in natural order, with hashes and marks', async () => {
    copyFileSync(join(sources, 'gradient.png'), join(folder, 'foto-10.png'))
    copyFileSync(join(sources, 'gradient.png'), join(folder, 'foto-2.png'))
    copyFileSync(join(sources, 'tones.webp'), join(folder, 'Praia.webp'))
    writeFileSync(
      join(folder, 'edited.jpg'),
      await renderJpeg(compilePreset(findPreset('dark-aesthetic')!), join(sources, 'scene.jpg'))
    )
    writeFileSync(join(folder, 'notes.txt'), 'x')
    writeFileSync(join(folder, 'half.jpg.tmp'), 'x')
    writeFileSync(join(folder, 'phone.heic'), 'x')
    mkdirSync(join(folder, 'dark-aesthetic'))
    copyFileSync(join(sources, 'scene.jpg'), join(folder, 'dark-aesthetic', 'inside.jpg'))

    const photos = await createScanner().scanFolder(folder)
    expect(photos.map((p) => p.name)).toEqual([
      'edited.jpg',
      'foto-2.png',
      'foto-10.png',
      'Praia.webp'
    ])
    expect(photos[1].hash).toMatch(/^[0-9a-f]{64}$/)
    expect(photos[1].hash).toBe(photos[2].hash)
    expect(photos[0].lumeMark).toBe('lume:dark-aesthetic@v1')
    expect(photos[3].lumeMark).toBeNull()
  })

  it('notices when a file changes', async () => {
    const scanner = createScanner()
    copyFileSync(join(sources, 'gradient.png'), join(folder, 'a.png'))
    const [before] = await scanner.scanFolder(folder)
    copyFileSync(join(sources, 'noise.png'), join(folder, 'a.png'))
    const [after] = await scanner.scanFolder(folder)
    expect(after.hash).not.toBe(before.hash)
  })
})
