import { describe, expect, it } from 'vitest'
import { applyLut, compileLut, sampleLut } from './lut'
import { colorTransform, type Rgb } from './presets/operations'
import { findPreset, presets } from './presets'

const identity = (c: Rgb): Rgb => [c[0], c[1], c[2]]

/** Deterministic pseudo-random numbers (mulberry32). */
const random = (seed: number): (() => number) => {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('compileLut', () => {
  it('stores nodes with red varying fastest', () => {
    const lut = compileLut(identity, 3)
    expect(lut.data.length).toBe(3 * 3 * 3 * 3)
    // node (r=1, g=0, b=0) is the second triplet; (0, 1, 0) the fourth; (0, 0, 1) the tenth.
    expect([...lut.data.slice(3, 6)]).toEqual([0.5, 0, 0])
    expect([...lut.data.slice(9, 12)]).toEqual([0, 0.5, 0])
    expect([...lut.data.slice(27, 30)]).toEqual([0, 0, 0.5])
  })

  it('rejects sizes below 2', () => {
    expect(() => compileLut(identity, 1)).toThrow()
  })
})

describe('sampleLut', () => {
  it('reproduces linear transforms exactly (tetrahedral interpolation is exact on them)', () => {
    const linear = (c: Rgb): Rgb => [
      0.2 + 0.5 * c[0] - 0.1 * c[2],
      c[1] * c[1] * 0 + 0.3 * c[1],
      1 - c[0]
    ]
    const lut = compileLut(linear, 5)
    const next = random(1)
    for (let i = 0; i < 1000; i++) {
      const c: Rgb = [next(), next(), next()]
      const got = sampleLut(lut, c[0], c[1], c[2])
      const want = linear(c)
      for (let k = 0; k < 3; k++) expect(got[k]).toBeCloseTo(want[k], 6)
    }
  })

  it('hits the nodes and clamps out-of-range input', () => {
    const lut = compileLut(identity, 33)
    expect(sampleLut(lut, 1, 1, 1).map((v) => +v.toFixed(6))).toEqual([1, 1, 1])
    expect(sampleLut(lut, -0.5, 2, 0.5).map((v) => +v.toFixed(6))).toEqual([0, 1, 0.5])
  })

  it('covers all six tetrahedra consistently with the exact transform', () => {
    const transform = colorTransform(findPreset('dark-aesthetic')!.operations)
    const lut = compileLut(transform, 33)
    const orders: Rgb[] = [
      [0.6, 0.4, 0.2],
      [0.6, 0.2, 0.4],
      [0.4, 0.2, 0.6],
      [0.2, 0.4, 0.6],
      [0.2, 0.6, 0.4],
      [0.4, 0.6, 0.2]
    ].map((c) => c.map((v) => v + 0.013) as Rgb)
    for (const c of orders) {
      const got = sampleLut(lut, ...c)
      const want = transform(c)
      for (let k = 0; k < 3; k++) expect(Math.abs(got[k] - want[k])).toBeLessThan(0.0005)
    }
  })
})

describe('LUT precision of the built-in presets', () => {
  it.each(presets.map((p) => p.id))(
    '%s stays within a fraction of an 8-bit level of the exact formula',
    (id) => {
      const transform = colorTransform(findPreset(id)!.operations)
      const lut = compileLut(transform, 33)
      // Every 8-bit level on each axis combined with random others, plus the gray axis.
      const next = random(7)
      const samples: number[] = []
      for (let v = 0; v < 256; v++) {
        samples.push(v, v, v)
        for (let k = 0; k < 6; k++)
          samples.push(v, Math.floor(next() * 256), Math.floor(next() * 256))
        for (let k = 0; k < 6; k++)
          samples.push(Math.floor(next() * 256), Math.floor(next() * 256), v)
      }
      const pixels = Uint8Array.from(samples)
      const got = applyLut(lut, pixels)
      let sum = 0
      let max = 0
      for (let i = 0; i < pixels.length; i += 3) {
        const want = transform([pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255])
        for (let k = 0; k < 3; k++) {
          const err = Math.abs(got[i + k] - want[k]) * 255
          sum += err
          max = Math.max(max, err)
        }
      }
      const mean = sum / pixels.length
      // In 8-bit levels: far below the 1/255 the fidelity test allows.
      expect(mean).toBeLessThan(0.02)
      expect(max).toBeLessThan(0.25)
    }
  )
})
