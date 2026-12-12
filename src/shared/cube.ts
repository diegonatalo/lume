import { sampleLut, type Lut3d } from './lut'
import type { Rgb } from './presets/operations'

/**
 * Adobe/Resolve `.cube` 3D LUTs: `LUT_3D_SIZE N`, optional `TITLE`,
 * `DOMAIN_MIN` and `DOMAIN_MAX`, then N³ lines of "r g b" with red varying
 * fastest (the same layout as `Lut3d`).
 */
export type CubeLut = Lut3d & { title: string | null; domainMin: Rgb; domainMax: Rgb }

export const MAX_CUBE_SIZE = 129

export class CubeError extends Error {}

const parseTriplet = (parts: string[], line: number): Rgb => {
  if (parts.length !== 3) throw new CubeError(`Linha ${line}: esperava três números.`)
  const values = parts.map(Number)
  if (values.some((v) => !Number.isFinite(v)))
    throw new CubeError(`Linha ${line}: número inválido.`)
  return values as Rgb
}

export const parseCube = (text: string): CubeLut => {
  let size: number | null = null
  let title: string | null = null
  let domainMin: Rgb = [0, 0, 0]
  let domainMax: Rgb = [1, 1, 1]
  let data: Float32Array | null = null
  let count = 0

  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const parts = line.split(/\s+/)
    const keyword = parts[0].toUpperCase()

    if (/^[-+.\d]/.test(keyword)) {
      if (!data || size === null) throw new CubeError('LUT_3D_SIZE precisa vir antes dos dados.')
      if (count >= size ** 3)
        throw new CubeError('O arquivo tem mais linhas de dados que o tamanho declarado.')
      data.set(parseTriplet(parts, i + 1), count * 3)
      count++
    } else if (keyword === 'TITLE') {
      title = line.slice(5).trim().replace(/^"|"$/g, '') || null
    } else if (keyword === 'LUT_3D_SIZE') {
      const n = Number(parts[1])
      if (!Number.isInteger(n) || n < 2 || n > MAX_CUBE_SIZE) {
        throw new CubeError(`Tamanho de LUT não suportado (de 2 a ${MAX_CUBE_SIZE}).`)
      }
      if (data) throw new CubeError('LUT_3D_SIZE aparece duas vezes.')
      size = n
      data = new Float32Array(n ** 3 * 3)
    } else if (keyword === 'LUT_1D_SIZE') {
      throw new CubeError('LUTs 1D não são suportadas; use uma LUT 3D.')
    } else if (keyword === 'DOMAIN_MIN') {
      domainMin = parseTriplet(parts.slice(1), i + 1)
    } else if (keyword === 'DOMAIN_MAX') {
      domainMax = parseTriplet(parts.slice(1), i + 1)
    } else if (keyword === 'LUT_3D_INPUT_RANGE') {
      const [lo, hi] = parts.slice(1).map(Number)
      if (!Number.isFinite(lo) || !Number.isFinite(hi))
        throw new CubeError(`Linha ${i + 1}: intervalo inválido.`)
      domainMin = [lo, lo, lo]
      domainMax = [hi, hi, hi]
    }
    // Other keywords (LUT_IN_VIDEO_RANGE...) do not change the colors here.
  }

  if (!data || size === null) throw new CubeError('Não é um arquivo .cube 3D (falta LUT_3D_SIZE).')
  if (count !== size ** 3) {
    throw new CubeError(`O arquivo tem ${count} linhas de dados; esperava ${size ** 3}.`)
  }
  if (domainMin.some((v, k) => v >= domainMax[k]))
    throw new CubeError('DOMAIN_MIN precisa ser menor que DOMAIN_MAX.')
  return { size, data, title, domainMin, domainMax }
}

/** Looks a color up in the cube, mapping it from the cube's domain first. */
export const sampleCube = (cube: CubeLut, c: Rgb): Rgb => {
  const k = (v: number, i: number): number =>
    (v - cube.domainMin[i]) / (cube.domainMax[i] - cube.domainMin[i])
  return sampleLut(cube, k(c[0], 0), k(c[1], 1), k(c[2], 2))
}

/** Writes a LUT as `.cube` text. */
export const formatCube = (lut: Lut3d, title?: string): string => {
  const lines: string[] = []
  if (title) lines.push(`TITLE "${title.replace(/"/g, "'")}"`)
  lines.push(`LUT_3D_SIZE ${lut.size}`)
  for (let i = 0; i < lut.data.length; i += 3) {
    lines.push(
      `${lut.data[i].toFixed(6)} ${lut.data[i + 1].toFixed(6)} ${lut.data[i + 2].toFixed(6)}`
    )
  }
  return lines.join('\n') + '\n'
}
