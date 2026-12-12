import { describe, expect, it } from 'vitest'
import { applyLut, compileLut } from './lut'
import { findPreset } from './presets'
import { colorTransform } from './presets/operations'
import { processPixels } from './process'
import { finishPixels } from './vignette'

describe('processPixels', () => {
  it('matches applyLut followed by finishPixels exactly', () => {
    const preset = findPreset('dark-aesthetic')!
    const lut = compileLut(colorTransform(preset.operations))
    const width = 37
    const height = 23
    const rgb = new Uint8Array(width * height * 3)
    for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 97 + (i >> 3) * 31) & 255
    const twoPass = finishPixels(applyLut(lut, rgb), width, height, preset.vignette)
    expect(processPixels(lut, rgb, width, height, preset.vignette)).toEqual(twoPass)
  })

  it('rejects a buffer of the wrong size', () => {
    expect(() =>
      processPixels(
        compileLut((c) => c, 2),
        new Uint8Array(4),
        1,
        1
      )
    ).toThrow()
  })
})
