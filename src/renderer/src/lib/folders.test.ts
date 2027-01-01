import { expect, it } from 'vitest'
import { toFolderView } from './folders'

it('puts the photos in natural order before marking the duplicates', () => {
  const photo = (name: string, hash: string): Parameters<typeof toFolderView>[0]['photos'][0] => ({
    name,
    size: 1,
    hash,
    lumeMark: null,
    dhash: null
  })
  const view = toFolderView({
    path: 'C:\\fotos',
    name: 'fotos',
    unreadable: [],
    cloudOnly: [],
    photos: [photo('Praia.webp', 'c'), photo('foto-10.png', 'a'), photo('foto-2.png', 'a')],
    job: null
  })
  expect(view.photos.map((p) => [p.name, p.duplicateOf])).toEqual([
    ['foto-2.png', null],
    ['foto-10.png', 'foto-2.png'],
    ['Praia.webp', null]
  ])
})
