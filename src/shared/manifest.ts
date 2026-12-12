import { z } from 'zod'
import { isPlainFileName } from './naming'

const fileName = z.string().refine(isPlainFileName, 'not a plain file name')

/**
 * `.lume.json` in each output folder: what the app wrote there, so a second
 * run knows what to skip and what to redo.
 */
export const manifestEntrySchema = z.object({
  /** Name of the original, in the parent folder. */
  source: fileName,
  /** SHA-256 of the original's bytes. */
  sourceHash: z.string().regex(/^[0-9a-f]{64}$/),
  presetId: z.string().min(1),
  presetVersion: z.number().int().positive(),
  paramsHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** Name of the generated file, in the output folder. */
  output: fileName,
  createdAt: z.string()
})

export const manifestSchema = z.object({
  app: z.literal('lume'),
  format: z.literal(1),
  presetId: z.string().min(1),
  entries: z.array(manifestEntrySchema)
})

export type ManifestEntry = z.infer<typeof manifestEntrySchema>
export type Manifest = z.infer<typeof manifestSchema>

export const emptyManifest = (presetId: string): Manifest => ({
  app: 'lume',
  format: 1,
  presetId,
  entries: []
})

/** Validates an unknown value (parsed JSON); null if it is not a Lume manifest. */
export const parseManifest = (value: unknown): Manifest | null => {
  const result = manifestSchema.safeParse(value)
  return result.success ? result.data : null
}

/** Adds or replaces the entry for the same source name. */
export const upsertEntry = (manifest: Manifest, entry: ManifestEntry): Manifest => ({
  ...manifest,
  entries: [...manifest.entries.filter((e) => e.source !== entry.source), entry]
})
