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
