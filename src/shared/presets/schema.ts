import { z } from 'zod'

/**
 * A preset is data: a chain of per-pixel color operations (compiled into a 3D
 * LUT) plus an optional vignette, which depends on the pixel position and is
 * applied after the LUT.
 */

const rgb = z.tuple([z.number(), z.number(), z.number()])

export const operationSchema = z.discriminatedUnion('type', [
  /** Warmer (temperature > 0) or cooler, greener (tint < 0) or more magenta. Both in [-1, 1]. */
  z.object({
    type: z.literal('white-balance'),
    temperature: z.number().min(-1).max(1),
    tint: z.number().min(-1).max(1)
  }),
  /** out = in * 2^stops */
  z.object({ type: z.literal('exposure'), stops: z.number().min(-4).max(4) }),
  /** Mixes each pixel with its luma: 1 keeps the color, 0 is grayscale. */
  z.object({ type: z.literal('saturation'), amount: z.number().min(0).max(4) }),
  /** S-curve per channel: > 0 adds contrast, < 0 flattens. In [-1, 1]. */
  z.object({ type: z.literal('contrast'), amount: z.number().min(-1).max(1) }),
  /** out = in ^ gamma * gain */
  z.object({ type: z.literal('gamma'), gamma: z.number().positive().max(10), gain: z.number() }),
  /** out = in + (1 - luma) * rgb: tints the shadows more than the highlights. */
  z.object({ type: z.literal('shadow-tint'), rgb }),
  /** out = black + in * (white - black): lifted blacks, contained whites. */
  z.object({ type: z.literal('fade'), black: z.number(), white: z.number() })
])

export const vignetteSchema = z.object({
  /** Darkening at the radius where the falloff reaches 1. */
  amount: z.number().min(0).max(1),
  /** Normalized radius (0 at the center, 1 at the middle of each edge) where it starts. */
  start: z.number().min(0),
  power: z.number().positive()
})

export const presetIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'kebab-case')
  .max(48)

/** An imported `.cube` LUT, applied before the operations. Stored by content hash. */
export const cubeRefSchema = z.object({
  /** Name of the file the user imported (for display). */
  file: z.string().min(1).max(255),
  sha256: z.string().regex(/^[0-9a-f]{64}$/)
})

export const presetSchema = z.object({
  id: presetIdSchema,
  version: z.number().int().positive(),
  name: z.string().min(1).max(60),
  description: z.string().max(200),
  cube: cubeRefSchema.optional(),
  operations: z.array(operationSchema).max(32),
  vignette: vignetteSchema.optional()
})

/** What the editor sends to save a preset: the store assigns the id (when new) and the version. */
export const presetDraftSchema = z.object({
  id: presetIdSchema.optional(),
  name: z.string().trim().min(1).max(60),
  description: z.string().max(200).default(''),
  cube: cubeRefSchema.optional(),
  operations: z.array(operationSchema).max(32),
  vignette: vignetteSchema.optional()
})

export type PresetDraft = z.infer<typeof presetDraftSchema>
export type Operation = z.infer<typeof operationSchema>
export type CubeRef = z.infer<typeof cubeRefSchema>
export type Vignette = z.infer<typeof vignetteSchema>
export type Preset = z.infer<typeof presetSchema>
