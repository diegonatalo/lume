import { readdirSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { findPreset } from '../shared/presets'
import { compilePreset, decodeRgb, renderJpeg } from './render'

/**
 * The app's dark-aesthetic must match the approved dark.py script. References
 * in fixtures/dark-aesthetic were made once by dark.py from fixtures/sources
 * (see scripts/make-fixtures.mts). Both sides are JPEG 97 4:4:4, decoded here
 * and compared per channel.
 */
const fixtures = join(__dirname, 'fixtures')
const sources = readdirSync(join(fixtures, 'sources')).sort()
const compiled = compilePreset(findPreset('dark-aesthetic')!)

const meanAbsDiff = (a: Uint8Array, b: Uint8Array): [number, number, number] => {
  const sum = [0, 0, 0]
  for (let i = 0; i < a.length; i++) sum[i % 3] += Math.abs(a[i] - b[i])
  const n = a.length / 3
  return [sum[0] / n, sum[1] / n, sum[2] / n]
}

describe('dark-aesthetic fidelity with dark.py', () => {
  it('has fixtures', () => {
    expect(sources.length).toBeGreaterThanOrEqual(5)
  })

  it.each(sources)('%s differs from the reference by less than 1/255 per channel', async (file) => {
    const reference = join(fixtures, 'dark-aesthetic', `${basename(file, extname(file))}.jpg`)
    const jpeg = await renderJpeg(compiled, join(fixtures, 'sources', file))
    const ours = await decodeRgb(jpeg)
    const theirs = await decodeRgb(reference)
    expect([ours.width, ours.height]).toEqual([theirs.width, theirs.height])
    const diff = meanAbsDiff(ours.data, theirs.data)
    for (const channel of diff) expect(channel).toBeLessThan(1)
  })

  it('writes JPEG 97 with 4:4:4 chroma, upright, and only the Lume mark as metadata', async () => {
    const jpeg = await renderJpeg(compiled, join(fixtures, 'sources', 'scene.jpg'))
    const meta = await sharp(jpeg).metadata()
    expect(meta.format).toBe('jpeg')
    expect(meta.chromaSubsampling).toBe('4:4:4')
    expect(meta.orientation ?? 1).toBe(1)
    // scene.jpg is stored 200×300 with orientation 6: upright it is 300×200.
    expect([meta.width, meta.height]).toEqual([300, 200])
    expect(meta.icc).toBeUndefined()
    expect(meta.exif?.toString('latin1')).toContain('lume:dark-aesthetic@v1')
  })
})
