/**
 * Similar photos by difference hash (dHash): the photo shrunk to 9×8 gray
 * pixels, one bit per pair of horizontal neighbours (left brighter than
 * right). Re-encoded, resized or lightly edited copies stay a few bits apart.
 */

export const DHASH_WIDTH = 9
export const DHASH_HEIGHT = 8

/** Hamming distance up to which two photos count as similar (of 64 bits). */
export const SIMILAR_THRESHOLD = 10

/** 64-bit dHash as 16 hex digits, from 9×8 gray pixels in row order. */
export const dhashFromPixels = (gray: ArrayLike<number>): string => {
  if (gray.length !== DHASH_WIDTH * DHASH_HEIGHT) {
    throw new Error(`dHash expects ${DHASH_WIDTH * DHASH_HEIGHT} pixels, got ${gray.length}`)
  }
  let hex = ''
  for (let y = 0; y < DHASH_HEIGHT; y++) {
    let byte = 0
    for (let x = 0; x < DHASH_WIDTH - 1; x++) {
      const i = y * DHASH_WIDTH + x
      byte = (byte << 1) | (gray[i] > gray[i + 1] ? 1 : 0)
    }
    hex += byte.toString(16).padStart(2, '0')
  }
  return hex
}

const popcount32 = (n: number): number => {
  n = n - ((n >>> 1) & 0x55555555)
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

export const hammingDistance = (a: string, b: string): number =>
  popcount32(parseInt(a.slice(0, 8), 16) ^ parseInt(b.slice(0, 8), 16)) +
  popcount32(parseInt(a.slice(8, 16), 16) ^ parseInt(b.slice(8, 16), 16))

/**
 * Groups items whose hashes are within `threshold` of each other (directly or
 * through a chain). Returns, for each item, its group number (1, 2, … in the
 * order the groups first appear) or null when it has no similar item.
 */
export const groupSimilar = (
  hashes: readonly (string | null)[],
  threshold = SIMILAR_THRESHOLD
): (number | null)[] => {
  const parent = hashes.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let i = 0; i < hashes.length; i++) {
    const a = hashes[i]
    if (a === null) continue
    for (let j = i + 1; j < hashes.length; j++) {
      const b = hashes[j]
      if (b !== null && hammingDistance(a, b) <= threshold) {
        const ra = find(i)
        const rb = find(j)
        if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
      }
    }
  }
  const sizes = new Map<number, number>()
  for (let i = 0; i < hashes.length; i++) sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1)
  const numbers = new Map<number, number>()
  return hashes.map((_, i) => {
    const root = find(i)
    if (sizes.get(root)! < 2) return null
    if (!numbers.has(root)) numbers.set(root, numbers.size + 1)
    return numbers.get(root)!
  })
}
