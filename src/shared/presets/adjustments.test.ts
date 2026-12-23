import { describe, expect, it } from 'vitest'
import edges from '../../../src-tauri/fixtures/slider-edges.json'
import { presets } from '.'
import { fromAdjustments, NEUTRAL, SLIDERS, toAdjustments } from './adjustments'

describe('adjustments', () => {
  it.each(presets.map((p) => p.id))('%s opens in the editor and saves back unchanged', (id) => {
    const preset = presets.find((p) => p.id === id)!
    const adjustments = toAdjustments(preset)
    expect(adjustments).not.toBeNull()
    expect({ ...preset, ...fromAdjustments(adjustments!) }).toEqual(preset)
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

  /** The app checks that these are valid presets (`src-tauri/src/presets.rs`). */
  it('slider ranges make the presets the app was tested with', () => {
    const made = (['min', 'max'] as const).map((edge) => {
      const a = { ...NEUTRAL }
      for (const s of SLIDERS) a[s.key] = s[edge]
      return fromAdjustments(a)
    })
    expect(made).toEqual(edges)
  })

  it('every slider starts inside its range', () => {
    for (const s of SLIDERS) {
      expect(NEUTRAL[s.key]).toBeGreaterThanOrEqual(s.min)
      expect(NEUTRAL[s.key]).toBeLessThanOrEqual(s.max)
    }
  })
})
