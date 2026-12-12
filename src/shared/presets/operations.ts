import type { Operation } from './schema'

export type Rgb = [number, number, number]

// Rec. 601 luma, as in the approved dark.py script.
export const LUMA: Rgb = [0.299, 0.587, 0.114]

export const luma = (c: Rgb): number => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2]

/** Largest channel gain of white balance at ±1. */
const WB_STRENGTH = 0.15

/**
 * Blends the value with a smoothstep S-curve (amount > 0) or away from it
 * (amount < 0). Outside [0, 1] (reachable after white balance or exposure) it
 * continues in a straight line with the curve's slope at the edge, so there is
 * no kink for the LUT to smear.
 */
const curve = (v: number, amount: number): number => {
  if (v < 0) return v * (1 - amount)
  if (v > 1) return 1 + (v - 1) * (1 - amount)
  const s = v * v * (3 - 2 * v)
  return v + amount * (s - v)
}

/** Applies one operation to a color in [0, 1] (values may leave the range; clipping is last). */
export const applyOperation = (c: Rgb, op: Operation): Rgb => {
  switch (op.type) {
    case 'white-balance': {
      const t = op.temperature * WB_STRENGTH
      const g = op.tint * WB_STRENGTH
      return [c[0] * (1 + t), c[1] * (1 - g), c[2] * (1 - t)]
    }
    case 'exposure': {
      const k = Math.pow(2, op.stops)
      return [c[0] * k, c[1] * k, c[2] * k]
    }
    case 'contrast':
      return [curve(c[0], op.amount), curve(c[1], op.amount), curve(c[2], op.amount)]
    case 'saturation': {
      const l = luma(c)
      return [l + (c[0] - l) * op.amount, l + (c[1] - l) * op.amount, l + (c[2] - l) * op.amount]
    }
    case 'gamma':
      return [
        Math.pow(Math.max(c[0], 0), op.gamma) * op.gain,
        Math.pow(Math.max(c[1], 0), op.gamma) * op.gain,
        Math.pow(Math.max(c[2], 0), op.gamma) * op.gain
      ]
    case 'shadow-tint': {
      const k = 1 - luma(c)
      return [c[0] + k * op.rgb[0], c[1] + k * op.rgb[1], c[2] + k * op.rgb[2]]
    }
    case 'fade': {
      const span = op.white - op.black
      return [op.black + c[0] * span, op.black + c[1] * span, op.black + c[2] * span]
    }
  }
}

/** The whole color chain of a preset, without the vignette. */
export const colorTransform =
  (operations: readonly Operation[]) =>
  (c: Rgb): Rgb =>
    operations.reduce(applyOperation, c)
