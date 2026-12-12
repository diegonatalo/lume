import { describe, expect, it } from 'vitest'
import { isInputImage, nameKey, stemOf, uniqueOutputName, validateFolderName } from './naming'

describe('isInputImage', () => {
  it('accepts the supported formats in any case', () => {
    for (const name of ['a.jpg', 'b.JPEG', 'c.png', 'd.webp', 'e.AVIF'])
      expect(isInputImage(name)).toBe(true)
  })

  it('rejects HEIC, other files, leftovers and names without an extension', () => {
    for (const name of ['a.heic', 'notes.txt', 'a.jpg.tmp', '.lume.json', 'jpg', '.jpg']) {
      expect(isInputImage(name)).toBe(false)
    }
  })
})

describe('stemOf', () => {
  it('drops only the last extension', () => {
    expect(stemOf('my.photo.png')).toBe('my.photo')
    expect(stemOf('README')).toBe('README')
  })
})

describe('uniqueOutputName', () => {
  it('counts up from -2 while the name is taken', () => {
    const taken = new Set(['foto.jpg', 'foto-2.jpg'].map(nameKey))
    expect(uniqueOutputName('foto.png', taken)).toBe('foto-3.jpg')
    expect(uniqueOutputName('outra.png', taken)).toBe('outra.jpg')
  })

  it('compares names without case', () => {
    expect(uniqueOutputName('FOTO.png', new Set(['foto.jpg']))).toBe('FOTO-2.jpg')
  })
})

describe('validateFolderName', () => {
  it('accepts plain names', () => {
    expect(validateFolderName('dark-aesthetic-v2')).toBeNull()
    expect(validateFolderName('Feed de dezembro')).toBeNull()
  })

  it.each([
    '',
    '   ',
    '../x',
    'a/b',
    'a\\b',
    'a:b',
    '.hidden',
    'name.',
    'CON',
    'lpt1.txt',
    'x'.repeat(65)
  ])('rejects %j', (name) => {
    expect(validateFolderName(name)).not.toBeNull()
  })
})
