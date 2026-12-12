import { describe, expect, it } from 'vitest'
import { canonicalJson, presetParams, presets } from '.'
import { fromAdjustments, NEUTRAL, SLIDERS, toAdjustments } from './adjustments'
import { presetSchema } from './schema'

describe('adjustments', () => {
  it.each(presets.map((p) => p.id))('%s opens in the editor and saves back unchanged', (id) => {
    const preset = presets.find((p) => p.id === id)!
    const adjustments = toAdjustments(preset)
    expect(adjustments).not.toBeNull()
    const back = { ...preset, ...fromAdjustments(adjustments!) }
    expect(canonicalJson(presetParams(back))).toBe(canonicalJson(presetParams(preset)))
  })

  it('neutral sliders give no operations and no vignette', () => {
    expect(fromAdjustments(NEUTRAL)).toEqual({ operations: [], vignette: undefined })
  })

  it('refuses operations out of the standard order or repeated', () => {
    expect(
      toAdjustments({
        operations: [
          { type: 'fade', black: 0.1, white: 0.9 },
          { type: 'saturation', amount: 0.5 }
        ]
      })
    ).toBeNull()
    expect(
      toAdjustments({
        operations: [
          { type: 'saturation', amount: 0.5 },
          { type: 'saturation', amount: 0.5 }
        ]
      })
    ).toBeNull()
  })

  it('slider ranges always produce valid presets', () => {
    for (const edge of ['min', 'max'] as const) {
      const a = { ...NEUTRAL }
      for (const s of SLIDERS) a[s.key] = s[edge]
      const preset = { id: 'x', version: 1, name: 'x', description: '', ...fromAdjustments(a) }
      expect(presetSchema.safeParse(preset).success).toBe(true)
    }
  })

  it('every slider starts inside its range', () => {
    for (const s of SLIDERS) {
      expect(NEUTRAL[s.key]).toBeGreaterThanOrEqual(s.min)
      expect(NEUTRAL[s.key]).toBeLessThanOrEqual(s.max)
    }
  })
})
