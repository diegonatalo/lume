import { sampleCube, type CubeLut } from './cube'
import { compileLut, DEFAULT_LUT_SIZE, type Lut3d } from './lut'
import { colorTransform, type Rgb } from './presets/operations'
import type { Preset, Vignette } from './presets/schema'

/** Everything needed to draw a photo with a preset. */
export type CompiledPreset = { lut: Lut3d; vignette?: Vignette }

/**
 * The preset's color chain (imported cube, then operations) baked into one 3D
 * LUT, as `src-tauri/src/color.rs` does for the saved files. A cube larger
 * than the default keeps its own resolution.
 */
export const compilePreset = (
  { operations, vignette }: Pick<Preset, 'operations' | 'vignette'>,
  cube: CubeLut | null = null
): CompiledPreset => {
  const chain = colorTransform(operations)
  const transform = cube ? (c: Rgb): Rgb => chain(sampleCube(cube, c)) : chain
  const size = cube ? Math.max(DEFAULT_LUT_SIZE, cube.size) : DEFAULT_LUT_SIZE
  return { lut: compileLut(transform, size), vignette }
}
