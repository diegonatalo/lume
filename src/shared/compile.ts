import { sampleCube, type CubeLut } from './cube'
import { compileLut, DEFAULT_LUT_SIZE, type Lut3d } from './lut'
import { colorTransform, type Rgb } from './presets/operations'
import type { Preset, Vignette } from './presets/schema'

/** Everything needed to draw a photo with a preset. */
export type CompiledPreset = { lut: Lut3d; vignette?: Vignette }

/**
 * Size of the LUT for a cube of `size` nodes: the first multiple of its grid with at least the
 * default resolution. Every node of the cube is a node of the LUT, so nothing is lost.
 */
const lutSizeFor = (size: number): number =>
  (size - 1) * Math.ceil((DEFAULT_LUT_SIZE - 1) / (size - 1)) + 1

/**
 * The preset's color chain (imported cube, then operations) baked into one 3D
 * LUT, as `src-tauri/src/color.rs` does for the saved files. `rough` keeps the default size, less
 * precise with a larger cube and many times faster.
 */
export const compilePreset = (
  { operations, vignette }: Pick<Preset, 'operations' | 'vignette'>,
  cube: CubeLut | null = null,
  rough = false
): CompiledPreset => {
  const chain = colorTransform(operations)
  const transform = cube ? (c: Rgb): Rgb => chain(sampleCube(cube, c)) : chain
  const size = cube && !rough ? lutSizeFor(cube.size) : DEFAULT_LUT_SIZE
  return { lut: compileLut(transform, size), vignette }
}
