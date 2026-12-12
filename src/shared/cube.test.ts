import { describe, expect, it } from 'vitest'
import { compilePreset } from './compile'
import { CubeError, formatCube, parseCube, sampleCube } from './cube'
import { compileLut, sampleLut } from './lut'
import { findPreset } from './presets'

const identity2 = [
  'LUT_3D_SIZE 2',
  '0 0 0',
  '1 0 0',
  '0 1 0',
  '1 1 0',
  '0 0 1',
  '1 0 1',
  '0 1 1',
  '1 1 1'
].join('\n')

describe('parseCube', () => {
  it('reads size, title, domain and data, skipping comments and blank lines', () => {
    const cube = parseCube(
      `# made by hand\nTITLE "Teste"\n\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n${identity2}\n`
    )
    expect(cube.size).toBe(2)
    expect(cube.title).toBe('Teste')
    expect([...cube.data.slice(3, 6)]).toEqual([1, 0, 0])
    expect(sampleCube(cube, [0.3, 0.6, 0.9]).map((v) => +v.toFixed(6))).toEqual([0.3, 0.6, 0.9])
  })

  it('accepts Windows line endings and LUT_3D_INPUT_RANGE', () => {
    const cube = parseCube(`LUT_3D_INPUT_RANGE 0 2\r\n${identity2.replace(/\n/g, '\r\n')}`)
    expect(cube.domainMax).toEqual([2, 2, 2])
    expect(sampleCube(cube, [1, 1, 1]).map((v) => +v.toFixed(6))).toEqual([0.5, 0.5, 0.5])
  })

  it.each([
    ['', 'falta LUT_3D_SIZE'],
    ['LUT_1D_SIZE 16', 'LUTs 1D'],
    ['LUT_3D_SIZE 1', 'Tamanho'],
    ['LUT_3D_SIZE 500', 'Tamanho'],
    ['0 0 0\nLUT_3D_SIZE 2', 'antes dos dados'],
    ['LUT_3D_SIZE 2\n0 0 0', 'esperava 8'],
    [`${identity2}\n1 1 1`, 'mais linhas'],
    ['LUT_3D_SIZE 2\n0 0 x', 'número inválido'],
    ['LUT_3D_SIZE 2\n0 0', 'três números'],
    [`DOMAIN_MIN 1 1 1\nDOMAIN_MAX 0 0 0\n${identity2}`, 'DOMAIN_MIN']
  ])('rejects %j', (text, message) => {
    expect(() => parseCube(text)).toThrow(CubeError)
    expect(() => parseCube(text)).toThrow(message)
  })
})

describe('formatCube', () => {
  it('round-trips through parseCube', () => {
    const lut = compileLut((c) => [c[0] * 0.5, c[1], 1 - c[2]], 5)
    const back = parseCube(formatCube(lut, 'Ida e volta'))
    expect(back.title).toBe('Ida e volta')
    expect(back.size).toBe(5)
    for (let i = 0; i < lut.data.length; i++) expect(back.data[i]).toBeCloseTo(lut.data[i], 5)
  })
})

describe('compilePreset with a cube', () => {
  it('reproduces a preset exported as .cube and imported back', () => {
    const dark = findPreset('dark-aesthetic')!
    const exported = parseCube(formatCube(compilePreset(dark).lut))
    const imported = compilePreset(
      {
        ...dark,
        id: 'imported',
        operations: [],
        cube: { file: 'dark.cube', sha256: 'a'.repeat(64) }
      },
      exported
    )
    const colors: [number, number, number][] = [
      [0.1, 0.2, 0.3],
      [0.9, 0.5, 0.05],
      [0.5, 0.5, 0.5]
    ]
    for (const c of colors) {
      const want = sampleLut(compilePreset(dark).lut, ...c)
      const got = sampleLut(imported.lut, ...c)
      for (let k = 0; k < 3; k++) expect(Math.abs(got[k] - want[k])).toBeLessThan(0.5 / 255)
    }
  })

  it('applies the operations after the cube and keeps a larger cube resolution', () => {
    const cube = parseCube(formatCube(compileLut((c) => c, 65)))
    const preset = {
      ...findPreset('bw-matte')!,
      cube: { file: 'id.cube', sha256: 'b'.repeat(64) }
    }
    const compiled = compilePreset(preset, cube)
    expect(compiled.lut.size).toBe(65)
    const [r, g, b] = sampleLut(compiled.lut, 0.8, 0.2, 0.4)
    expect(r).toBeCloseTo(g, 5)
    expect(g).toBeCloseTo(b, 5)
  })

  it('refuses a cube preset without its data', () => {
    expect(() =>
      compilePreset({ ...findPreset('bw-matte')!, cube: { file: 'x', sha256: 'c'.repeat(64) } })
    ).toThrow()
  })
})
