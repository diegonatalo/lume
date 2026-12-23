import { describe, expect, it } from 'vitest'
import { vignetteFactor } from './vignette'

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
