import { describe, expect, it } from 'vitest'
import { analyzeGallery, type GalleryPhoto } from '../../../shared/gallery'
import {
  choose,
  describeFolderChange,
  selectedEdited,
  selectedInOrder,
  selectionOf,
  type Choices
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

const untouched: Choices = new Map()

describe('selection', () => {
  it('starts with the default photos', () => {
    expect([...selectionOf(photos, untouched)]).toEqual(['a.jpg'])
  })

  it('follows what the person chose, without changing the earlier choices', () => {
    const marked = choose(untouched, ['c.jpg'], true)
    expect(untouched.size).toBe(0)
    expect(selectedInOrder(photos, selectionOf(photos, marked))).toEqual(['a.jpg', 'c.jpg'])
    const unmarked = choose(marked, ['a.jpg'], false)
    expect(selectedInOrder(photos, selectionOf(photos, unmarked))).toEqual(['c.jpg'])
  })

  it('counts selected photos already edited by Lume', () => {
    expect(selectedEdited(photos, new Set(['a.jpg']))).toBe(0)
    expect(selectedEdited(photos, new Set(['a.jpg', 'c.jpg']))).toBe(1)
  })
})

describe('the selection after the folder changed on disk', () => {
  /** Photos given as [name, content]: the same content is an exact duplicate. */
  const folder = (...files: [name: string, content: string][]): GalleryPhoto[] =>
    analyzeGallery(files.map(([name, content]) => photo(name, { hash: content.repeat(64) })))

  it('keeps choices, adds new photos by default and drops removed ones', () => {
    const choices = choose(untouched, ['a.jpg'], false)
    const after = [
      photo('a.jpg'),
      photo('c.jpg'),
      photo('d.jpg'),
      photo('e.jpg', { includedByDefault: false })
    ]
    expect([...selectionOf(after, choices)]).toEqual(['c.jpg', 'd.jpg'])
  })

  it('selects a copy left alone when the first of its group is removed', () => {
    const before = folder(['a.jpg', '1'], ['b.jpg', '1'], ['c.jpg', '2'])
    expect([...selectionOf(before, untouched)]).toEqual(['a.jpg', 'c.jpg'])
    const after = folder(['b.jpg', '1'], ['c.jpg', '2'])
    expect([...selectionOf(after, untouched)]).toEqual(['b.jpg', 'c.jpg'])
    // Unless the person had said no to it.
    expect([...selectionOf(after, choose(untouched, ['b.jpg'], false))]).toEqual(['c.jpg'])
  })

  it('leaves out a photo the person unmarked that could not be read for a while', () => {
    const before = folder(['a.jpg', '1'], ['c.jpg', '2'])
    const choices = choose(untouched, ['a.jpg'], false)
    expect([...selectionOf(folder(['c.jpg', '2']), choices)]).toEqual(['c.jpg'])
    expect([...selectionOf(before, choices)]).toEqual(['c.jpg'])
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
