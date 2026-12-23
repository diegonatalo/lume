import { describe, expect, it } from 'vitest'
import { compileLut } from './lut'
import { processPixels } from './process'

const run = (
  levels: [number, number, number],
  vignette?: Parameters<typeof processPixels>[4]
): Uint8Array =>
  processPixels(
    compileLut(() => levels, 2),
    new Uint8Array(5 * 5 * 3),
    5,
    5,
    vignette
  )

describe('processPixels', () => {
  it('clips and truncates like numpy astype(uint8)', () => {
    expect([...run([-0.2, 0.5, 1.3]).slice(0, 3)]).toEqual([0, 127, 255])
    expect([...run([0.999, 0.0039, 0.00393]).slice(0, 3)]).toEqual([254, 0, 1])
  })

  it('darkens the corners when a vignette is given', () => {
    const out = run([0.5, 0.5, 0.5], { amount: 0.35, start: 0.35, power: 1.6 })
    const center = (2 * 5 + 2) * 3
    expect(out[center]).toBe(127)
    expect(out[0]).toBeLessThan(out[center])
  })

  it('rejects a buffer of the wrong size', () => {
    const lut = compileLut((c) => c, 2)
    expect(() => processPixels(lut, new Uint8Array(4), 1, 1)).toThrow()
  })
})
