import { describe, expect, it } from 'vitest'
import { presetIdSchema } from './schema'
import { slugify, uniqueId } from './slug'

describe('slugify', () => {
  it.each([
    ['Noite Azul!', 'noite-azul'],
    ['  Café   da manhã ', 'cafe-da-manha'],
    ['***', 'preset'],
    ['x'.repeat(80), 'x'.repeat(40)]
  ])('%j -> %j', (name, slug) => {
    expect(slugify(name)).toBe(slug)
    expect(presetIdSchema.safeParse(slug).success).toBe(true)
  })
})

describe('uniqueId', () => {
  it('adds a counter while the id is taken', () => {
    expect(uniqueId('noite', new Set())).toBe('noite')
    expect(uniqueId('noite', new Set(['noite', 'noite-2']))).toBe('noite-3')
  })
})
