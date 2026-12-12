import { describe, expect, it } from 'vitest'
import { analyzeGallery, compareNames, type ScannedPhoto } from './gallery'

const photo = (
  name: string,
  hash: string,
  lumeMark: string | null = null,
  dhash: string | null = null
): ScannedPhoto => ({
  name,
  size: 1,
  hash: hash.repeat(64),
  lumeMark,
  dhash
})

describe('analyzeGallery', () => {
  it('marks exact duplicates and leaves only the first one selected', () => {
    const result = analyzeGallery([photo('a.jpg', '1'), photo('b.jpg', '2'), photo('c.jpg', '1')])
    expect(result.map((p) => [p.name, p.duplicateOf, p.includedByDefault])).toEqual([
      ['a.jpg', null, true],
      ['b.jpg', null, true],
      ['c.jpg', 'a.jpg', false]
    ])
  })

  it('leaves photos already edited by Lume out by default', () => {
    const [edited] = analyzeGallery([photo('a.jpg', '1', 'lume:dark-aesthetic@v1')])
    expect(edited.includedByDefault).toBe(false)
    expect(edited.duplicateOf).toBeNull()
  })

  it('groups similar photos without leaving any out, and ignores exact duplicates', () => {
    const result = analyzeGallery([
      photo('a.jpg', '1', null, '0000000000000000'),
      photo('b.jpg', '2', null, 'ffffffffffffffff'),
      photo('c.jpg', '3', null, '0000000000000003'),
      photo('d.jpg', '1', null, '0000000000000000'),
      photo('e.jpg', '4', null, null)
    ])
    expect(result.map((p) => [p.name, p.similarGroup, p.includedByDefault])).toEqual([
      ['a.jpg', 1, true],
      ['b.jpg', null, true],
      ['c.jpg', 1, true],
      ['d.jpg', null, false],
      ['e.jpg', null, true]
    ])
  })
})

describe('compareNames', () => {
  it('sorts naturally and ignores case', () => {
    expect(['foto-10.jpg', 'Foto-2.jpg', 'foto-1.jpg'].sort(compareNames)).toEqual([
      'foto-1.jpg',
      'Foto-2.jpg',
      'foto-10.jpg'
    ])
  })

  it('puts foto.jpg before foto.png', () => {
    expect(['foto.png', 'foto.jpg'].sort(compareNames)).toEqual(['foto.jpg', 'foto.png'])
  })
})
