import type { Operation, Preset, Vignette } from './schema'

/**
 * The editor's view of a preset: one value per slider. Operations always run
 * in the standard order below, so every built-in preset (whose operations
 * follow it) can be opened in the editor without changing its look.
 */
export type Adjustments = {
  temperature: number
  tint: number
  exposure: number
  saturation: number
  contrast: number
  gamma: number
  gain: number
  shadowR: number
  shadowG: number
  shadowB: number
  fadeBlack: number
  fadeWhite: number
  vignetteAmount: number
  vignetteStart: number
  vignettePower: number
}

export type AdjustmentKey = keyof Adjustments

export const NEUTRAL: Adjustments = {
  temperature: 0,
  tint: 0,
  exposure: 0,
  saturation: 1,
  contrast: 0,
  gamma: 1,
  gain: 1,
  shadowR: 0,
  shadowG: 0,
  shadowB: 0,
  fadeBlack: 0,
  fadeWhite: 1,
  vignetteAmount: 0,
  vignetteStart: 0.35,
  vignettePower: 1.6
}

/** Operation types in the order the editor applies them. */
export const STANDARD_ORDER: readonly Operation['type'][] = [
  'white-balance',
  'exposure',
  'saturation',
  'contrast',
  'gamma',
  'shadow-tint',
  'fade'
]

/** Null when the preset's operations are not in the standard order (or repeat a type). */
export const toAdjustments = (
  preset: Pick<Preset, 'operations' | 'vignette'>
): Adjustments | null => {
  const a: Adjustments = { ...NEUTRAL }
  let last = -1
  for (const op of preset.operations) {
    const index = STANDARD_ORDER.indexOf(op.type)
    if (index <= last) return null
    last = index
    switch (op.type) {
      case 'white-balance':
        a.temperature = op.temperature
        a.tint = op.tint
        break
      case 'exposure':
        a.exposure = op.stops
        break
      case 'saturation':
        a.saturation = op.amount
        break
      case 'contrast':
        a.contrast = op.amount
        break
      case 'gamma':
        a.gamma = op.gamma
        a.gain = op.gain
        break
      case 'shadow-tint':
        ;[a.shadowR, a.shadowG, a.shadowB] = op.rgb
        break
      case 'fade':
        a.fadeBlack = op.black
        a.fadeWhite = op.white
        break
    }
  }
  if (preset.vignette) {
    a.vignetteAmount = preset.vignette.amount
    a.vignetteStart = preset.vignette.start
    a.vignettePower = preset.vignette.power
  }
  return a
}

/** Operations and vignette for the sliders; neutral steps are left out. */
export const fromAdjustments = (
  a: Adjustments
): { operations: Operation[]; vignette?: Vignette } => {
  const operations: Operation[] = []
  if (a.temperature !== 0 || a.tint !== 0) {
    operations.push({ type: 'white-balance', temperature: a.temperature, tint: a.tint })
  }
  if (a.exposure !== 0) operations.push({ type: 'exposure', stops: a.exposure })
  if (a.saturation !== 1) operations.push({ type: 'saturation', amount: a.saturation })
  if (a.contrast !== 0) operations.push({ type: 'contrast', amount: a.contrast })
  if (a.gamma !== 1 || a.gain !== 1)
    operations.push({ type: 'gamma', gamma: a.gamma, gain: a.gain })
  if (a.shadowR !== 0 || a.shadowG !== 0 || a.shadowB !== 0) {
    operations.push({ type: 'shadow-tint', rgb: [a.shadowR, a.shadowG, a.shadowB] })
  }
  if (a.fadeBlack !== 0 || a.fadeWhite !== 1) {
    operations.push({ type: 'fade', black: a.fadeBlack, white: a.fadeWhite })
  }
  const vignette =
    a.vignetteAmount > 0
      ? { amount: a.vignetteAmount, start: a.vignetteStart, power: a.vignettePower }
      : undefined
  return { operations, vignette }
}

export type SliderSpec = {
  key: AdjustmentKey
  label: string
  min: number
  max: number
  step: number
  group: string
}

/** The sliders, grouped as the editor shows them. Ranges fit the operation schemas. */
export const SLIDERS: readonly SliderSpec[] = [
  { key: 'temperature', label: 'Temperatura', min: -1, max: 1, step: 0.01, group: 'Cor' },
  { key: 'tint', label: 'Matiz (verde ↔ magenta)', min: -1, max: 1, step: 0.01, group: 'Cor' },
  { key: 'saturation', label: 'Saturação', min: 0, max: 2, step: 0.01, group: 'Cor' },
  { key: 'exposure', label: 'Exposição (stops)', min: -2, max: 2, step: 0.05, group: 'Luz' },
  { key: 'contrast', label: 'Contraste', min: -1, max: 1, step: 0.01, group: 'Luz' },
  { key: 'gamma', label: 'Gama', min: 0.5, max: 2, step: 0.01, group: 'Luz' },
  { key: 'gain', label: 'Ganho', min: 0.5, max: 1.5, step: 0.01, group: 'Luz' },
  {
    key: 'shadowR',
    label: 'Sombras: vermelho',
    min: -0.1,
    max: 0.1,
    step: 0.005,
    group: 'Sombras'
  },
  { key: 'shadowG', label: 'Sombras: verde', min: -0.1, max: 0.1, step: 0.005, group: 'Sombras' },
  { key: 'shadowB', label: 'Sombras: azul', min: -0.1, max: 0.1, step: 0.005, group: 'Sombras' },
  {
    key: 'fadeBlack',
    label: 'Pretos levantados',
    min: 0,
    max: 0.3,
    step: 0.005,
    group: 'Desbotado'
  },
  {
    key: 'fadeWhite',
    label: 'Brancos contidos',
    min: 0.7,
    max: 1,
    step: 0.005,
    group: 'Desbotado'
  },
  { key: 'vignetteAmount', label: 'Intensidade', min: 0, max: 1, step: 0.01, group: 'Vinheta' },
  { key: 'vignetteStart', label: 'Início (raio)', min: 0, max: 1.2, step: 0.01, group: 'Vinheta' },
  { key: 'vignettePower', label: 'Suavidade', min: 0.5, max: 4, step: 0.05, group: 'Vinheta' }
]
