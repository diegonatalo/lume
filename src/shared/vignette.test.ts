import { describe, expect, it } from 'vitest'
import { finishPixels, vignetteFactor } from './vignette'

const v = { amount: 0.35, start: 0.35, power: 1.6 }

describe('vignetteFactor', () => {
  it('leaves the center untouched', () => {
    expect(vignetteFactor(50, 40, 100, 80, v)).toBe(1)
  })

  it('starts at the given normalized radius', () => {
    // x = 67.5 of 100 is radius 0.35 from the center.
    expect(vignetteFactor(67.5, 40, 100, 80, v)).toBe(1)
    expect(vignetteFactor(70, 40, 100, 80, v)).toBeLessThan(1)
  })

  it('matches dark.py at the corner', () => {
    const r = Math.SQRT2 - 0.35
    expect(vignetteFactor(0, 0, 100, 80, v)).toBeCloseTo(1 - 0.35 * r ** 1.6, 10)
  })

  it('follows the aspect ratio: edges of a wide image get the same factor', () => {
    expect(vignetteFactor(0, 50, 400, 100, v)).toBeCloseTo(vignetteFactor(200, 0, 400, 100, v), 10)
  })
})

describe('finishPixels', () => {
  it('clips and truncates like numpy astype(uint8)', () => {
    const out = finishPixels(Float32Array.from([-0.2, 0.5, 1.3, 0.999, 0.0039, 0.00393]), 2, 1)
    expect([...out]).toEqual([0, 127, 255, 254, 0, 1])
  })

  it('darkens the corners when a vignette is given', () => {
    const flat = new Float32Array(5 * 5 * 3).fill(0.5)
    const out = finishPixels(flat, 5, 5, v)
    const center = (2 * 5 + 2) * 3
    expect(out[center]).toBe(127)
    expect(out[0]).toBeLessThan(out[center])
  })

  it('rejects a buffer of the wrong size', () => {
    expect(() => finishPixels(new Float32Array(5), 2, 1)).toThrow()
  })
})
