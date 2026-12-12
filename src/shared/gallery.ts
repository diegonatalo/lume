import { groupSimilar } from './similar'

export type ScannedPhoto = {
  name: string
  size: number
  hash: string
  /** Lume mark found in the metadata (`lume:<preset>@v<n>`): the photo was made by the app. */
  lumeMark: string | null
  /** 64-bit difference hash (16 hex digits); null when the image could not be read. */
  dhash: string | null
}

export type GalleryPhoto = ScannedPhoto & {
  /** Name of the first photo with the same bytes, if this one is an exact duplicate. */
  duplicateOf: string | null
  /** Whether the photo starts selected. */
  includedByDefault: boolean
  /**
   * Group of visually similar photos (1, 2, …), or null. Only a hint: similar
   * photos are never left out on their own. Exact duplicates are not counted.
   */
  similarGroup: number | null
}

/**
 * Groups exact duplicates (same SHA-256) and picks the default selection:
 * the first copy of each group in, the others out; photos the app already
 * edited out too (applying the preset again would stack the effect).
 * Also numbers the groups of similar photos (dHash).
 */
export const analyzeGallery = (photos: readonly ScannedPhoto[]): GalleryPhoto[] => {
  const firstByHash = new Map<string, string>()
  const withDuplicates = photos.map((photo) => {
    const first = firstByHash.get(photo.hash)
    if (first === undefined) firstByHash.set(photo.hash, photo.name)
    return { ...photo, duplicateOf: first ?? null }
  })
  const groups = groupSimilar(withDuplicates.map((p) => (p.duplicateOf ? null : p.dhash)))
  return withDuplicates.map((photo, i) => ({
    ...photo,
    includedByDefault: photo.duplicateOf === null && photo.lumeMark === null,
    similarGroup: groups[i]
  }))
}

/** Natural order (foto-2 before foto-10), case-insensitive. */
export const compareNames = (a: string, b: string): number =>
  a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }) ||
  (a < b ? -1 : a > b ? 1 : 0)
