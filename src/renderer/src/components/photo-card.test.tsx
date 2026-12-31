// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { GalleryPhoto } from '../../../shared/gallery'
import { PhotoCard } from './photo-card'

afterEach(cleanup)

const card = (hash: string): React.JSX.Element => {
  const photo: GalleryPhoto = {
    name: 'a.jpg',
    size: 1,
    hash,
    lumeMark: null,
    dhash: null,
    duplicateOf: null,
    includedByDefault: true,
    similarGroup: null
  }
  return (
    <div role="list">
      <PhotoCard
        photo={photo}
        selected
        position={1}
        total={1}
        onSelect={() => {}}
        onCompare={() => {}}
      />
    </div>
  )
}

it('says that a photo could not be read, until its file is another one', () => {
  const { container, rerender } = render(card('a'.repeat(64)))
  expect(screen.queryByText('Não foi possível ler')).toBeNull()
  fireEvent.error(container.querySelector('img')!)
  expect(screen.getByText('Não foi possível ler')).toBeInTheDocument()
  rerender(card('b'.repeat(64)))
  expect(screen.queryByText('Não foi possível ler')).toBeNull()
})
