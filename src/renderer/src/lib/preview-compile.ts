import type { CompiledPreset } from '../../../shared/compile'
import { sampleCube, type CubeLut } from '../../../shared/cube'
import { compileLut, DEFAULT_LUT_SIZE } from '../../../shared/lut'
import { colorTransform, type Rgb } from '../../../shared/presets/operations'
import type { Operation, Vignette } from '../../../shared/presets/schema'

/**
 * Same LUT as `shared/compile.ts` builds for the saved files, without the
 * preset registry (which would pull zod into the interface bundle).
 */
export const compileForPreview = (
  operations: readonly Operation[],
  vignette: Vignette | undefined,
  cube: CubeLut | null
): CompiledPreset => {
  const chain = colorTransform(operations)
  const transform = cube ? (c: Rgb): Rgb => chain(sampleCube(cube, c)) : chain
  const size = cube ? Math.max(DEFAULT_LUT_SIZE, cube.size) : DEFAULT_LUT_SIZE
  return { lut: compileLut(transform, size), vignette, mark: '' }
}
