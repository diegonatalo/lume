import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { sharp } from './sharp-setup'
import { compareNames, type ScannedPhoto } from '../shared/gallery'
import { isInputImage } from '../shared/naming'
import { DHASH_HEIGHT, DHASH_WIDTH, dhashFromPixels } from '../shared/similar'
import { hashFile, mapLimit } from './files'

const MARK_PATTERN = /lume:[a-z0-9]+(?:-[a-z0-9]+)*@v\d+/

/** Finds the Lume mark in a raw EXIF block, if any. */
export const findLumeMark = (exif: Buffer | undefined): string | null => {
  if (!exif) return null
  return MARK_PATTERN.exec(exif.toString('latin1'))?.[0] ?? null
}

export const readLumeMark = async (path: string): Promise<string | null> => {
  try {
    const { exif } = await sharp(path).metadata()
    return findLumeMark(exif)
  } catch {
    // Unreadable image: it shows in the gallery and fails, with a message, if applied.
    return null
  }
}

/** dHash of the oriented photo, or null when it cannot be decoded. */
export const readDhash = async (path: string): Promise<string | null> => {
  try {
    const gray = await sharp(path)
      .autoOrient()
      .greyscale()
      .resize(DHASH_WIDTH, DHASH_HEIGHT, { fit: 'fill', kernel: 'linear' })
      .raw()
      .toBuffer()
    return dhashFromPixels(gray)
  } catch {
    return null
  }
}

type CacheEntry = {
  size: number
  mtimeMs: number
  hash: string
  lumeMark: string | null
  dhash: string | null
}

/**
 * Lists the photos at the top level of `dir` (subfolders, such as the ones the
 * app creates, and `.tmp` leftovers are ignored), with each file's SHA-256
 * Lume mark and dHash. Results are cached by path, size and modification time.
 */
export type Scanner = { scanFolder: (dir: string) => Promise<ScannedPhoto[]> }

export const createScanner = (): Scanner => {
  const cache = new Map<string, CacheEntry>()

  const scanFolder = async (dir: string): Promise<ScannedPhoto[]> => {
    const entries = await readdir(dir, { withFileTypes: true })
    const names = entries
      .filter((e) => e.isFile() && isInputImage(e.name))
      .map((e) => e.name)
      .sort(compareNames)

    const photos = await mapLimit(names, 4, async (name): Promise<ScannedPhoto | null> => {
      const path = join(dir, name)
      try {
        const info = await stat(path)
        const cached = cache.get(path)
        if (cached && cached.size === info.size && cached.mtimeMs === info.mtimeMs) {
          const { hash, lumeMark, dhash } = cached
          return { name, size: info.size, hash, lumeMark, dhash }
        }
        const [hash, lumeMark, dhash] = await Promise.all([
          hashFile(path),
          readLumeMark(path),
          readDhash(path)
        ])
        cache.set(path, { size: info.size, mtimeMs: info.mtimeMs, hash, lumeMark, dhash })
        return { name, size: info.size, hash, lumeMark, dhash }
      } catch {
        // Removed or locked while scanning: leave it out of this listing.
        return null
      }
    })
    return photos.filter((p): p is ScannedPhoto => p !== null)
  }

  return { scanFolder }
}
