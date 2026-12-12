export type ScannedPhoto = {
  name: string
  size: number
  hash: string
  /** Lume mark found in the metadata (`lume:<preset>@v<n>`): the photo was made by the app. */
  lumeMark: string | null
}

export type GalleryPhoto = ScannedPhoto & {
  /** Name of the first photo with the same bytes, if this one is an exact duplicate. */
  duplicateOf: string | null
  /** Whether the photo starts selected. */
  includedByDefault: boolean
}

/**
 * Groups exact duplicates (same SHA-256) and picks the default selection:
 * the first copy of each group in, the others out; photos the app already
 * edited out too (applying the preset again would stack the effect).
 */
export const analyzeGallery = (photos: readonly ScannedPhoto[]): GalleryPhoto[] => {
  const firstByHash = new Map<string, string>()
  return photos.map((photo) => {
    const first = firstByHash.get(photo.hash)
    if (first === undefined) firstByHash.set(photo.hash, photo.name)
    const duplicateOf = first ?? null
    return {
      ...photo,
      duplicateOf,
      includedByDefault: duplicateOf === null && photo.lumeMark === null
    }
  })
}

/** Natural order (foto-2 before foto-10), case-insensitive. */
export const compareNames = (a: string, b: string): number =>
  a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }) ||
  (a < b ? -1 : a > b ? 1 : 0)
