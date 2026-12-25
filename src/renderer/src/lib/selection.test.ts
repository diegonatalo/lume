import { describe, expect, it } from 'vitest'
import type { GalleryPhoto } from '../../../shared/gallery'
import {
  defaultSelection,
  describeFolderChange,
  mergeSelection,
  selectedEdited,
  selectedInOrder,
  toggle
} from './selection'

const photo = (name: string, extra: Partial<GalleryPhoto> = {}): GalleryPhoto => ({
  name,
  size: 1,
  hash: 'a'.repeat(64),
  lumeMark: null,
  dhash: null,
  duplicateOf: null,
  includedByDefault: true,
  similarGroup: null,
  ...extra
})

const photos = [
  photo('a.jpg'),
  photo('b.jpg', { duplicateOf: 'a.jpg', includedByDefault: false }),
  photo('c.jpg', { lumeMark: 'lume:dark-aesthetic@v1', includedByDefault: false })
]

describe('selection', () => {
  it('starts with the default photos', () => {
    expect([...defaultSelection(photos)]).toEqual(['a.jpg'])
  })

  it('toggles without changing the original set', () => {
    const start = defaultSelection(photos)
    const next = toggle(start, 'c.jpg')
    expect([...start]).toEqual(['a.jpg'])
    expect(selectedInOrder(photos, next)).toEqual(['a.jpg', 'c.jpg'])
    expect(selectedInOrder(photos, toggle(next, 'a.jpg'))).toEqual(['c.jpg'])
  })

  it('counts selected photos already edited by Lume', () => {
    expect(selectedEdited(photos, new Set(['a.jpg']))).toBe(0)
    expect(selectedEdited(photos, new Set(['a.jpg', 'c.jpg']))).toBe(1)
  })
})

describe('mergeSelection', () => {
  it('keeps choices, adds new photos by default and drops removed ones', () => {
    const before = [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')]
    const after = [
      photo('a.jpg'),
      photo('c.jpg'),
      photo('d.jpg'),
      photo('e.jpg', { includedByDefault: false })
    ]
    // The person left a.jpg out and kept c.jpg.
    const merged = mergeSelection(before, new Set(['b.jpg', 'c.jpg']), after)
    expect([...merged]).toEqual(['c.jpg', 'd.jpg'])
  })
})

describe('describeFolderChange', () => {
  const a = photo('a.jpg')
  const b = photo('b.jpg')
  const c = photo('c.jpg')
  it('counts new and removed photos', () => {
    expect(describeFolderChange([a], [a, b])).toBe('Pasta atualizada: 1 foto nova.')
    expect(describeFolderChange([a], [a, b, c])).toBe('Pasta atualizada: 2 fotos novas.')
    expect(describeFolderChange([a, b], [a])).toBe('Pasta atualizada: 1 foto removida.')
    expect(describeFolderChange([a, b, c], [a])).toBe('Pasta atualizada: 2 fotos removidas.')
    expect(describeFolderChange([a, b], [a, c])).toBe('Pasta atualizada: 1 foto nova e 1 removida.')
  })

  it('does not call removed a photo that is there but could not be read', () => {
    expect(describeFolderChange([a, b], [a], ['b.jpg'])).toBeNull()
    expect(describeFolderChange([a, b, c], [a], ['b.jpg'])).toBe(
      'Pasta atualizada: 1 foto removida.'
    )
  })

  it('is null when only contents changed', () => {
    expect(describeFolderChange([a], [{ ...a, hash: 'b'.repeat(64) }])).toBeNull()
  })
})
