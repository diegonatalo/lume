import { describe, expect, it } from 'vitest'
import { canonicalJson, findPreset, presetMark, presetParams, presets } from '.'
import { presetSchema } from './schema'
import { applyOperation, colorTransform } from './operations'

describe('built-in presets', () => {
  it('have unique ids and valid definitions', () => {
    const ids = presets.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const preset of presets) expect(presetSchema.safeParse(preset).success).toBe(true)
  })

  it('ship four looks, dark-aesthetic first', () => {
    expect(presets.map((p) => p.id)).toEqual([
      'dark-aesthetic',
      'film-warm',
      'bw-matte',
      'clean-bright'
    ])
  })

  it('include dark-aesthetic v1', () => {
    expect(findPreset('dark-aesthetic')).toMatchObject({ id: 'dark-aesthetic', version: 1 })
    expect(findPreset('nope')).toBeUndefined()
  })
})

describe('presetMark', () => {
  it('names the preset and its version', () => {
    expect(presetMark({ id: 'dark-aesthetic', version: 2 })).toBe('lume:dark-aesthetic@v2')
  })
})

describe('canonicalJson', () => {
  it('ignores key order and undefined values', () => {
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: undefined }] })).toBe(
      canonicalJson({ a: [1, { d: 2 }], b: 1 })
    )
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
  })

  it('changes when a parameter changes, not when the name does', () => {
    const preset = findPreset('dark-aesthetic')!
    const renamed = { ...preset, name: 'Other' }
    const tweaked = { ...preset, vignette: { ...preset.vignette!, amount: 0.4 } }
    expect(canonicalJson(presetParams(renamed))).toBe(canonicalJson(presetParams(preset)))
    expect(canonicalJson(presetParams(tweaked))).not.toBe(canonicalJson(presetParams(preset)))
  })
})

describe('operations', () => {
  it('neutral settings leave the color untouched', () => {
    const c: [number, number, number] = [0.8, 0.5, 0.2]
    expect(applyOperation(c, { type: 'white-balance', temperature: 0, tint: 0 })).toEqual(c)
    expect(applyOperation(c, { type: 'exposure', stops: 0 })).toEqual(c)
    expect(applyOperation(c, { type: 'contrast', amount: 0 })).toEqual(c)
  })

  it('white balance warms, cools and tints', () => {
    const [r, , b] = applyOperation([0.5, 0.5, 0.5], {
      type: 'white-balance',
      temperature: 1,
      tint: 0
    })
    expect(r).toBeGreaterThan(0.5)
    expect(b).toBeLessThan(0.5)
    const [, g] = applyOperation([0.5, 0.5, 0.5], {
      type: 'white-balance',
      temperature: 0,
      tint: 1
    })
    expect(g).toBeLessThan(0.5)
  })

  it('exposure works in stops', () => {
    expect(applyOperation([0.25, 0.1, 0], { type: 'exposure', stops: 1 })).toEqual([0.5, 0.2, 0])
  })

  it('contrast keeps black, white and mid-gray and pushes the rest away from the middle', () => {
    const op = { type: 'contrast', amount: 1 } as const
    expect(applyOperation([0, 0.5, 1], op)).toEqual([0, 0.5, 1])
    const [dark, , light] = applyOperation([0.25, 0.5, 0.75], op)
    expect(dark).toBeLessThan(0.25)
    expect(light).toBeGreaterThan(0.75)
    const [flatDark] = applyOperation([0.25, 0.5, 0.75], { type: 'contrast', amount: -1 })
    expect(flatDark).toBeGreaterThan(0.25)
  })

  it('saturation 0 gives the luma on every channel', () => {
    const [r, g, b] = applyOperation([1, 0, 0], { type: 'saturation', amount: 0 })
    expect(r).toBeCloseTo(0.299)
    expect(g).toBeCloseTo(0.299)
    expect(b).toBeCloseTo(0.299)
  })

  it('fade maps black and white to the given levels', () => {
    const fade = { type: 'fade', black: 0.07, white: 0.86 } as const
    expect(applyOperation([0, 0, 0], fade)).toEqual([0.07, 0.07, 0.07])
    expect(applyOperation([1, 1, 1], fade)[0]).toBeCloseTo(0.86)
  })

  it('dark-aesthetic follows the dark.py formula step by step', () => {
    const c: [number, number, number] = [0.8, 0.5, 0.2]
    // dark.py, by hand
    const l0 = 0.299 * 0.8 + 0.587 * 0.5 + 0.114 * 0.2
    let a = c.map((v) => l0 + (v - l0) * 0.55)
    a = a.map((v) => Math.pow(v, 1.35) * 0.82)
    const l1 = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2]
    a = a.map((v, i) => v + (1 - l1) * [-0.02, 0.01, 0.025][i])
    a = a.map((v) => 0.07 + v * (0.86 - 0.07))
    const got = colorTransform(findPreset('dark-aesthetic')!.operations)(c)
    got.forEach((v, i) => expect(v).toBeCloseTo(a[i], 12))
  })
})
