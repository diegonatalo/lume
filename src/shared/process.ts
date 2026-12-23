import { interpolate, levelTables, type Lut3d } from './lut'
import type { Rgb } from './presets/operations'
import type { Vignette } from './presets/schema'
import { vignetteFactor } from './vignette'

/**
 * LUT, vignette, clipping and truncation in one pass over packed 8-bit RGB,
 * for the live preview without WebGL2. Truncates as `(clip(a, 0, 1) * 255).astype(uint8)`,
 * like the saved files (`src-tauri/src/color.rs`; `compile.test.ts` compares the two).
 */
export const processPixels = (
  lut: Lut3d,
  rgb: Uint8Array,
  width: number,
  height: number,
  vignette?: Vignette
): Uint8Array => {
  if (rgb.length !== width * height * 3) throw new Error('Pixel buffer does not match the size')
  const { node, frac } = levelTables(lut.size)
  const out = new Uint8Array(rgb.length)
  const px: Rgb = [0, 0, 0]
  let i = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const r = rgb[i]
      const g = rgb[i + 1]
      const b = rgb[i + 2]
      interpolate(lut, node[r], node[g], node[b], frac[r], frac[g], frac[b], px)
      const k = vignette ? vignetteFactor(x, y, width, height, vignette) : 1
      out[i] = toByte(px[0] * k)
      out[i + 1] = toByte(px[1] * k)
      out[i + 2] = toByte(px[2] * k)
      i += 3
    }
  }
  return out
}

const toByte = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 255 : Math.floor(v * 255))
