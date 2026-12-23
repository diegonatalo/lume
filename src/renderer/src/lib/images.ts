/**
 * Images of the photos in the opened folders, served by the app (`lume` scheme in
 * `src-tauri/src/main.rs`) by content hash, never by path.
 */
const ORIGIN = 'http://lume.localhost'

export const thumbUrl = (hash: string): string => `${ORIGIN}/thumb/${hash}`

export const beforeUrl = (hash: string): string => `${ORIGIN}/before/${hash}`

/** The version keeps an image of an older one from being reused. */
export const afterUrl = (hash: string, preset: { id: string; version: number }): string =>
  `${ORIGIN}/after/${hash}/${preset.id}?v=${preset.version}`
