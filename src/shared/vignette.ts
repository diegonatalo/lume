import type { Vignette } from './presets/schema'

/**
 * Darkening factor at pixel (x, y) of a w×h image. The radius is normalized
 * per axis (1 at the middle of each edge, about 1.41 at the corners), so the
 * vignette follows the image's aspect ratio and does not depend on its size.
 */
export const vignetteFactor = (x: number, y: number, w: number, h: number, v: Vignette): number => {
  const nx = (x - w / 2) / (w / 2)
  const ny = (y - h / 2) / (h / 2)
  const over = Math.sqrt(nx * nx + ny * ny) - v.start
  return over > 0 ? 1 - v.amount * Math.pow(over, v.power) : 1
}

/**
 * Applies the vignette (if any) to float RGB pixels, clips to [0, 1] and
 * converts to 8 bits by truncation, as `(clip(a, 0, 1) * 255).astype(uint8)`.
 */
export const finishPixels = (
  pixels: Float32Array,
  width: number,
  height: number,
  vignette?: Vignette
): Uint8Array => {
  if (pixels.length !== width * height * 3) throw new Error('Pixel buffer does not match the size')
  const out = new Uint8Array(pixels.length)
  let i = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = vignette ? vignetteFactor(x, y, width, height, vignette) : 1
      out[i] = toByte(pixels[i] * k)
      out[i + 1] = toByte(pixels[i + 1] * k)
      out[i + 2] = toByte(pixels[i + 2] * k)
      i += 3
    }
  }
  return out
}

const toByte = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 255 : Math.floor(v * 255))
