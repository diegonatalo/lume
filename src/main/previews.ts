import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Preset } from '../shared/presets/schema'
import { writeFileAtomic } from './files'
import { paramsHashOf } from './jobs'
import { applyPreset, compilePreset, decodeRgb, encodeJpeg, type CompiledPreset } from './render'
import { sharp } from './sharp-setup'

export const THUMB_SIZE = 360
export const PREVIEW_SIZE = 1600

/**
 * Thumbnails and before/after previews, cached in `<userData>/cache` under the
 * hash of the photo's bytes (and of the preset parameters, for "after"), so a
 * renamed or moved photo reuses them and an edited one never shows a stale image.
 */
export type PreviewCache = {
  thumbnail: (hash: string, sourcePath: string) => Promise<Buffer>
  before: (hash: string, sourcePath: string) => Promise<Buffer>
  after: (hash: string, sourcePath: string, preset: Preset) => Promise<Buffer>
}

export const createPreviewCache = (cacheDir: string): PreviewCache => {
  const compiled = new Map<string, CompiledPreset>()
  const inFlight = new Map<string, Promise<Buffer>>()

  const cached = (file: string, make: () => Promise<Buffer>): Promise<Buffer> => {
    const existing = inFlight.get(file)
    if (existing) return existing
    const promise = (async () => {
      try {
        return await readFile(file)
      } catch {
        const data = await make()
        await mkdir(cacheDir, { recursive: true })
        await writeFileAtomic(file, data)
        return data
      }
    })().finally(() => inFlight.delete(file))
    inFlight.set(file, promise)
    return promise
  }

  const thumbnail = (hash: string, sourcePath: string): Promise<Buffer> =>
    cached(join(cacheDir, `${hash}-thumb.jpg`), () =>
      sharp(sourcePath)
        .autoOrient()
        .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'inside', withoutEnlargement: true })
        .toColourspace('srgb')
        .jpeg({ quality: 80 })
        .toBuffer()
    )

  const before = (hash: string, sourcePath: string): Promise<Buffer> =>
    cached(join(cacheDir, `${hash}-before.jpg`), async () => {
      const image = await decodeRgb(sourcePath, PREVIEW_SIZE)
      return encodeJpeg(image.data, image.width, image.height)
    })

  /** The preset applied to the preview-sized image. The vignette scales with the image, so it matches the full edit. */
  const after = (hash: string, sourcePath: string, preset: Preset): Promise<Buffer> => {
    const paramsHash = paramsHashOf(preset)
    return cached(
      join(cacheDir, `${hash}-${preset.id}-${paramsHash.slice(0, 16)}.jpg`),
      async () => {
        let c = compiled.get(paramsHash)
        if (!c) {
          c = compilePreset(preset)
          compiled.set(paramsHash, c)
        }
        const image = await decodeRgb(sourcePath, PREVIEW_SIZE)
        return encodeJpeg(applyPreset(c, image), image.width, image.height)
      }
    )
  }

  return { thumbnail, before, after }
}
