/**
 * A preset is data: a chain of per-pixel color operations (compiled into a 3D
 * LUT) plus an optional vignette, which depends on the pixel position and is
 * applied after the LUT. The app validates it (`src-tauri/src/presets.rs`).
 */
export type Preset = {
  id: string
  version: number
  name: string
  description: string
  cube?: CubeRef
  operations: Operation[]
  vignette?: Vignette
}

export type Operation =
  /** Warmer (temperature > 0) or cooler, greener (tint < 0) or more magenta. Both in [-1, 1]. */
  | { type: 'white-balance'; temperature: number; tint: number }
  /** out = in * 2^stops */
  | { type: 'exposure'; stops: number }
  /** Mixes each pixel with its luma: 1 keeps the color, 0 is grayscale. */
  | { type: 'saturation'; amount: number }
  /** S-curve per channel: > 0 adds contrast, < 0 flattens. In [-1, 1]. */
  | { type: 'contrast'; amount: number }
  /** out = in ^ gamma * gain */
  | { type: 'gamma'; gamma: number; gain: number }
  /** out = in + (1 - luma) * rgb: tints the shadows more than the highlights. */
  | { type: 'shadow-tint'; rgb: [number, number, number] }
  /** out = black + in * (white - black): lifted blacks, contained whites. */
  | { type: 'fade'; black: number; white: number }

export type Vignette = {
  /** Darkening at the radius where the falloff reaches 1. */
  amount: number
  /** Normalized radius (0 at the center, 1 at the middle of each edge) where it starts. */
  start: number
  power: number
}

/** An imported `.cube` LUT, applied before the operations. Stored by content hash. */
export type CubeRef = {
  /** Name of the file the user imported (for display). */
  file: string
  sha256: string
  /** Kept by the app (`src-tauri/src/presets.rs`). */
  aligned?: boolean
}

/** What the editor sends to save a preset: the app assigns the id (when new) and the version. */
export type PresetDraft = Omit<Preset, 'id' | 'version'> & { id?: string }
