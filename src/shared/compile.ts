import { sampleCube, type CubeLut } from './cube'
import { compileLut, DEFAULT_LUT_SIZE, type Lut3d } from './lut'
import { presetMark } from './presets'
import { colorTransform, type Rgb } from './presets/operations'
import type { Preset, Vignette } from './presets/schema'

/** Everything needed to edit a photo with a preset: plain data, safe to send to a worker or the GPU. */
export type CompiledPreset = {
  lut: Lut3d
  vignette?: Vignette
  mark: string
}

/**
 * The preset's color chain (imported cube, then operations) baked into one 3D
 * LUT. A cube larger than the default keeps its own resolution.
 */
export const compilePreset = (preset: Preset, cube?: CubeLut | null): CompiledPreset => {
  if (preset.cube && !cube) throw new Error(`Preset ${preset.id} needs its .cube data`)
  const operations = colorTransform(preset.operations)
  const transform = cube ? (c: Rgb): Rgb => operations(sampleCube(cube, c)) : operations
  const size = cube ? Math.max(DEFAULT_LUT_SIZE, cube.size) : DEFAULT_LUT_SIZE
  return { lut: compileLut(transform, size), vignette: preset.vignette, mark: presetMark(preset) }
}
