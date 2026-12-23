import { sampleLut, type Lut3d } from './lut'
import type { Rgb } from './presets/operations'

/** An imported `.cube` LUT. The file is read in `src-tauri/src/cube.rs`. */
export type CubeLut = Lut3d & { domainMin: Rgb; domainMax: Rgb }

/** The bytes of `Cube::to_bytes`: size and domain (64-bit floats), then the nodes (32-bit). */
export const parseCube = (bytes: ArrayBuffer): CubeLut => {
  const [size, ...domain] = new Float64Array(bytes, 0, 7)
  return {
    size,
    data: new Float32Array(bytes, 7 * Float64Array.BYTES_PER_ELEMENT),
    domainMin: domain.slice(0, 3) as Rgb,
    domainMax: domain.slice(3) as Rgb
  }
}

/** Looks a color up in the cube, mapping it from the cube's domain first. */
export const sampleCube = (cube: CubeLut, c: Rgb): Rgb => {
  const k = (v: number, i: number): number =>
    (v - cube.domainMin[i]) / (cube.domainMax[i] - cube.domainMin[i])
  return sampleLut(cube, k(c[0], 0), k(c[1], 1), k(c[2], 2))
}
