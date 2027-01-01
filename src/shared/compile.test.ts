import { describe, expect, it } from 'vitest'
import compat from '../../src-tauri/fixtures/compat.json'
import { compilePreset } from './compile'
import { parseCube, sampleCube, type CubeLut } from './cube'
import { compileLut, sampleLut } from './lut'
import type { Rgb } from './presets/operations'
import type { Preset } from './presets/schema'
import { processPixels } from './process'

const bytes = (base64: string): Uint8Array => new Uint8Array(Buffer.from(base64, 'base64'))

/** Enough of a `.cube` reader for the one in the fixture. */
const readFixtureCube = (text: string): CubeLut => {
  const numbers = (line: string): number[] => line.split(' ').map(Number)
  const lines = text.split(/\r?\n/)
  return {
    size: Number(/LUT_3D_SIZE (\d+)/.exec(text)![1]),
    data: Float32Array.from(lines.filter((l) => /^\d/.test(l)).flatMap(numbers)),
    domainMin: [0, 0, 0],
    domainMax: numbers(/DOMAIN_MAX (.+?)\r?\n/.exec(text)![1]) as CubeLut['domainMax']
  }
}

/** The same file is read by the tests of `src-tauri/src/color.rs`: the two sides agree. */
describe('the live preview gives the colors of the saved files', () => {
  const cube = readFixtureCube(compat.cube)
  it.each(compat.presets.map((c) => [c.preset.id, c] as const))('%s', (_id, saved) => {
    const preset = saved.preset as Preset
    const { lut, vignette } = compilePreset(preset, preset.cube ? cube : null)
    expect(lut.size).toBe(saved.lutSize)
    saved.nodes.forEach((node, i) => expect(lut.data[i * 1009]).toBeCloseTo(node, 5))
    const pixels = processPixels(lut, bytes(compat.input), compat.width, compat.height, vignette)
    expect(pixels).toEqual(bytes(saved.pixels))
  })
})

describe('compilePreset with a cube', () => {
  it('keeps the resolution of a larger cube', () => {
    const identity = compileLut((c) => c, 65)
    const cube = { ...identity, domainMin: [0, 0, 0], domainMax: [1, 1, 1] } as CubeLut
    const { lut } = compilePreset({ operations: [{ type: 'saturation', amount: 0 }] }, cube)
    expect(lut.size).toBe(65)
    const [r, g, b] = sampleLut(lut, 0.8, 0.2, 0.4)
    expect(r).toBeCloseTo(g, 5)
    expect(g).toBeCloseTo(b, 5)
  })

  it('has a rough version, close enough to follow a slider', () => {
    const soft = ([r, g, b]: Rgb): Rgb => [r ** 0.8, g * g, (b + r) / 2]
    const cube = { ...compileLut(soft, 65), domainMin: [0, 0, 0], domainMax: [1, 1, 1] } as CubeLut
    const { lut } = compilePreset({ operations: [] }, cube, true)
    expect(lut.size).toBe(33)
    const c: Rgb = [0.8, 0.21, 0.4]
    sampleLut(lut, ...c).forEach((v, k) => expect(v).toBeCloseTo(soft(c)[k], 2))
  })

  // The same case as in `src-tauri/src/color.rs`.
  it.each([
    [2, 33],
    [17, 33],
    [25, 49],
    [32, 63],
    [33, 33],
    [64, 64]
  ])('keeps every node of a cube of %i', (size, expected) => {
    const strong = ([r, g, b]: Rgb): Rgb => [r ** 0.3, g ** 3, Math.sin(b * 9) / 2 + 0.5]
    const cube = { ...compileLut(strong, size), domainMin: [0, 0, 0], domainMax: [1, 1, 1] }
    const { lut } = compilePreset({ operations: [] }, cube as CubeLut)
    expect(lut.size).toBe(expected)
    let max = 0
    for (let i = 0; i < 4000; i++) {
      const c = [i % 256, (i * 97) % 256, (i * i * 31) % 256].map((v) => v / 255) as Rgb
      const direct = sampleCube(cube as CubeLut, c)
      sampleLut(lut, ...c).forEach((v, k) => (max = Math.max(max, Math.abs(v - direct[k]) * 255)))
    }
    expect(max).toBeLessThan(0.01)
  })
})

describe('parseCube', () => {
  it('reads the bytes the app packs', () => {
    const nodes = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]
    const packed = new Uint8Array(7 * 8 + nodes.length * 4)
    packed.set(new Uint8Array(Float64Array.of(2, 0, 0, 0, 2, 1, 1).buffer))
    packed.set(new Uint8Array(Float32Array.from(nodes).buffer), 56)
    const cube = parseCube(packed.buffer)
    expect(cube).toMatchObject({ size: 2, domainMin: [0, 0, 0], domainMax: [2, 1, 1] })
    expect([...cube.data]).toEqual(nodes)
    expect(sampleCube(cube, [1, 0.25, 1])).toEqual([0.5, 0.25, 1])
  })
})
