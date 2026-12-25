/**
 * Similar photos by difference hash (dHash): the photo shrunk to 9×8 gray
 * pixels, one bit per pair of horizontal neighbours (left brighter than
 * right). Re-encoded, resized or lightly edited copies stay a few bits apart.
 * The app makes the hashes (`src-tauri/src/images.rs`); here they are compared.
 */

/** Hamming distance up to which two photos count as similar (of 64 bits). */
export const SIMILAR_THRESHOLD = 10

const popcount32 = (n: number): number => {
  n = n - ((n >>> 1) & 0x55555555)
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24
}

/** The two 32-bit halves of a hash. */
const halves = (hash: string): [number, number] => [
  parseInt(hash.slice(0, 8), 16),
  parseInt(hash.slice(8, 16), 16)
]

export const hammingDistance = (a: string, b: string): number => {
  const [a0, a1] = halves(a)
  const [b0, b1] = halves(b)
  return popcount32(a0 ^ b0) + popcount32(a1 ^ b1)
}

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
  // Every pair is compared: each hash is read as numbers only once.
  const known = hashes.flatMap((hash, i) => (hash === null ? [] : [i]))
  const high = new Int32Array(known.length)
  const low = new Int32Array(known.length)
  known.forEach((at, i) => ([high[i], low[i]] = halves(hashes[at]!)))
  for (let i = 0; i < known.length; i++) {
    const a0 = high[i]
    const a1 = low[i]
    for (let j = i + 1; j < known.length; j++) {
      if (popcount32(a0 ^ high[j]) + popcount32(a1 ^ low[j]) <= threshold) {
        const ra = find(known[i])
        const rb = find(known[j])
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
