import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useRef, useState } from 'react'
import type { GalleryPhoto } from '../../../shared/gallery'
import { PhotoCard } from './photo-card'

type Props = {
  photos: GalleryPhoto[]
  selection: ReadonlySet<string>
  onSelect: (name: string, selected: boolean) => void
  onCompare: (photo: GalleryPhoto) => void
}

const MIN_CARD = 180
const GAP = 12
const CARD_TEXT = 72

/** Virtualized grid: only the rows on screen (plus a few) are in the DOM. */
export const Gallery = ({ photos, selection, onSelect, onCompare }: Props): React.JSX.Element => {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const columns = Math.max(1, Math.floor((width + GAP) / (MIN_CARD + GAP)))
  const cardWidth = width > 0 ? (width - GAP * (columns - 1)) / columns : MIN_CARD
  const rowHeight = cardWidth + CARD_TEXT + GAP
  const rows = Math.ceil(photos.length / columns)

  // TanStack Virtual returns a mutable object the React Compiler cannot memoize; this component stays uncompiled.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 3
  })

  useEffect(() => virtualizer.measure(), [rowHeight, virtualizer])

  return (
    // In a low window the page scrolls down to it, instead of leaving it with no height.
    <div
      ref={scrollRef}
      className="min-h-[min(18rem,100vh)] flex-1 overflow-y-auto px-6 pb-6"
      data-testid="gallery"
    >
      <div
        role="list"
        aria-label="Fotos da pasta"
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((row) => (
          <div
            key={row.key}
            role="presentation"
            className="absolute left-0 top-0 grid w-full"
            style={{
              transform: `translateY(${row.start}px)`,
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              gap: GAP
            }}
          >
            {photos.slice(row.index * columns, row.index * columns + columns).map((photo, i) => (
              <PhotoCard
                key={photo.name}
                photo={photo}
                selected={selection.has(photo.name)}
                position={row.index * columns + i + 1}
                total={photos.length}
                onSelect={onSelect}
                onCompare={onCompare}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
