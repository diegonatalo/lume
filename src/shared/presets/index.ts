import bwMatte from './bw-matte.json'
import cleanBright from './clean-bright.json'
import darkAesthetic from './dark-aesthetic.json'
import filmWarm from './film-warm.json'
import { presetSchema, type Preset } from './schema'

/** Presets that ship with the app, in the order the picker shows them. */
export const builtInPresets: readonly Preset[] = [
  darkAesthetic,
  filmWarm,
  bwMatte,
  cleanBright
].map((p) => presetSchema.parse(p))

export const presets: readonly Preset[] = builtInPresets

export const findPreset = (id: string): Preset | undefined => presets.find((p) => p.id === id)

/** Mark written into the metadata of every JPEG the app produces, e.g. `lume:dark-aesthetic@v1`. */
export const presetMark = (preset: Pick<Preset, 'id' | 'version'>): string =>
  `lume:${preset.id}@v${preset.version}`

/** JSON with sorted keys: the same parameters always give the same text (and hash). */
export const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** The part of a preset that changes the result (name and description do not). */
export const presetParams = (preset: Preset): unknown => ({
  cube: preset.cube?.sha256,
  operations: preset.operations,
  vignette: preset.vignette
})
