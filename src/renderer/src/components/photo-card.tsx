import { memo, useState } from 'react'
import type { GalleryPhoto } from '../../../shared/gallery'
import { cn } from '../lib/cn'
import { thumbUrl } from '../lib/images'

type Props = {
  photo: GalleryPhoto
  selected: boolean
  position: number
  total: number
  onSelect: (name: string, selected: boolean) => void
  onCompare: (photo: GalleryPhoto) => void
}

export const PhotoCard = memo(function PhotoCard({
  photo,
  selected,
  position,
  total,
  onSelect,
  onCompare
}: Props): React.JSX.Element {
  const id = `photo-${position}`
  /** The content whose thumbnail failed: another one under the same name gets its own try. */
  const [unreadable, setUnreadable] = useState<string | null>(null)
  return (
    <div
      role="listitem"
      aria-posinset={position}
      aria-setsize={total}
      className={cn(
        'bg-ink-900 flex min-w-0 flex-col overflow-hidden rounded-xl border-2',
        selected ? 'border-glow-400' : 'border-ink-700'
      )}
    >
      <button
        type="button"
        onClick={() => onCompare(photo)}
        aria-label={`Ver antes e depois de ${photo.name}`}
        className="bg-ink-800 block aspect-square w-full overflow-hidden"
      >
        <img
          src={thumbUrl(photo.hash)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setUnreadable(photo.hash)}
          className={cn('h-full w-full object-cover', !selected && 'opacity-50')}
        />
      </button>
      <div className="flex min-h-16 flex-col gap-1 p-2">
        <label htmlFor={id} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
          <input
            id={id}
            type="checkbox"
            checked={selected}
            onChange={(event) => onSelect(photo.name, event.target.checked)}
            className="accent-glow-400 size-4 shrink-0"
          />
          <span className="sr-only">Incluir </span>
          <span className="truncate" title={photo.name}>
            {photo.name}
          </span>
        </label>
        <div className="flex flex-wrap gap-1">
          {unreadable === photo.hash && (
            <span className="rounded bg-red-900 px-1.5 py-0.5 text-xs text-red-100">
              Não foi possível ler
            </span>
          )}
          {photo.duplicateOf && (
            <span
              className="bg-ink-700 text-ink-100 rounded px-1.5 py-0.5 text-xs"
              title={`Igual a ${photo.duplicateOf}`}
            >
              Duplicada<span className="sr-only"> de {photo.duplicateOf}</span>
            </span>
          )}
          {photo.similarGroup !== null && (
            <span
              className="rounded bg-sky-900 px-1.5 py-0.5 text-xs text-sky-100"
              title={`Parecida com outras fotos do grupo ${photo.similarGroup}`}
            >
              Parecida<span className="sr-only">, grupo</span> {photo.similarGroup}
            </span>
          )}
          {photo.lumeMark && (
            <span className="rounded bg-amber-900 px-1.5 py-0.5 text-xs text-amber-100">
              Já editada
            </span>
          )}
        </div>
      </div>
    </div>
  )
})
