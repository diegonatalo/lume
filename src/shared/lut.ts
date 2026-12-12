import type { Rgb } from './presets/operations'

/**
 * 3D lookup table: `size`³ nodes over [0, 1]³, RGB float triplets stored with
 * red varying fastest (the `.cube` order), so it can be uploaded as a 3D
 * texture as is. Values are not clipped: clipping happens after the vignette.
 */
export type Lut3d = {
  size: number
  data: Float32Array
}

export const DEFAULT_LUT_SIZE = 33

export const compileLut = (transform: (c: Rgb) => Rgb, size = DEFAULT_LUT_SIZE): Lut3d => {
  if (!Number.isInteger(size) || size < 2) throw new Error('LUT size must be an integer >= 2')
  const data = new Float32Array(size * size * size * 3)
  const step = 1 / (size - 1)
  let i = 0
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const out = transform([r * step, g * step, b * step])
        data[i++] = out[0]
        data[i++] = out[1]
        data[i++] = out[2]
      }
    }
  }
  return { size, data }
}

/**
 * Tetrahedral interpolation of `lut` at (r, g, b) in [0, 1], written to `out`.
 * The cube around the point is split in 6 tetrahedra along its main diagonal;
 * each result is a weighted sum of 4 corners.
 */
export const sampleLut = (
  lut: Lut3d,
  r: number,
  g: number,
  b: number,
  out: Rgb = [0, 0, 0]
): Rgb => {
  const n = lut.size - 1
  const fr = clampUnit(r) * n
  const fg = clampUnit(g) * n
  const fb = clampUnit(b) * n
  const r0 = Math.min(Math.floor(fr), n - 1)
  const g0 = Math.min(Math.floor(fg), n - 1)
  const b0 = Math.min(Math.floor(fb), n - 1)
  interpolate(lut, r0, g0, b0, fr - r0, fg - g0, fb - b0, out)
  return out
}

const clampUnit = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Shared core: corner (r0, g0, b0) and fractional offsets in [0, 1]. */
export const interpolate = (
  lut: Lut3d,
  r0: number,
  g0: number,
  b0: number,
  dr: number,
  dg: number,
  db: number,
  out: Rgb
): void => {
  const { size, data } = lut
  const sr = 3
  const sg = 3 * size
  const sb = 3 * size * size
  const base = r0 * sr + g0 * sg + b0 * sb
  // Offsets (in floats) of the corners visited along the chosen path.
  let w0: number, w1: number, w2: number, w3: number
  let o1: number, o2: number
  if (dr >= dg) {
    if (dg >= db) {
      // r > g > b
      w0 = 1 - dr
      w1 = dr - dg
      w2 = dg - db
      w3 = db
      o1 = sr
      o2 = sr + sg
    } else if (dr >= db) {
      // r > b > g
      w0 = 1 - dr
      w1 = dr - db
      w2 = db - dg
      w3 = dg
      o1 = sr
      o2 = sr + sb
    } else {
      // b > r > g
      w0 = 1 - db
      w1 = db - dr
      w2 = dr - dg
      w3 = dg
      o1 = sb
      o2 = sb + sr
    }
  } else if (db >= dg) {
    // b > g > r
    w0 = 1 - db
    w1 = db - dg
    w2 = dg - dr
    w3 = dr
    o1 = sb
    o2 = sb + sg
  } else if (db >= dr) {
    // g > b > r
    w0 = 1 - dg
    w1 = dg - db
    w2 = db - dr
    w3 = dr
    o1 = sg
    o2 = sg + sb
  } else {
    // g > r > b
    w0 = 1 - dg
    w1 = dg - dr
    w2 = dr - db
    w3 = db
    o1 = sg
    o2 = sg + sr
  }
  const o3 = sr + sg + sb
  for (let c = 0; c < 3; c++) {
    const p = base + c
    out[c] = w0 * data[p] + w1 * data[p + o1] + w2 * data[p + o2] + w3 * data[p + o3]
  }
}

/**
 * Per 8-bit level: the lower LUT node and the fractional offset. Lets the
 * pixel loop skip the divisions and floors.
 */
export const levelTables = (size: number): { node: Int32Array; frac: Float64Array } => {
  const n = size - 1
  const node = new Int32Array(256)
  const frac = new Float64Array(256)
  for (let v = 0; v < 256; v++) {
    const f = (v / 255) * n
    const i = Math.min(Math.floor(f), n - 1)
    node[v] = i
    frac[v] = f - i
  }
  return { node, frac }
}

/**
 * Runs the LUT over packed 8-bit RGB pixels and returns float RGB in the
 * LUT's range (not clipped), ready for position-dependent effects.
 */
export const applyLut = (lut: Lut3d, rgb: Uint8Array | Uint8ClampedArray): Float32Array => {
  const { node, frac } = levelTables(lut.size)
  const out = new Float32Array(rgb.length)
  const px: Rgb = [0, 0, 0]
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i]
    const g = rgb[i + 1]
    const b = rgb[i + 2]
    interpolate(lut, node[r], node[g], node[b], frac[r], frac[g], frac[b], px)
    out[i] = px[0]
    out[i + 1] = px[1]
    out[i + 2] = px[2]
  }
  return out
}
