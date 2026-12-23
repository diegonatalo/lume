import { useState } from 'react'
import type { GalleryPhoto } from '../../../shared/gallery'
import type { PresetInfo } from '../../../shared/ipc'
import { afterUrl, beforeUrl } from '../lib/images'
import { Modal } from './modal'

type Props = { photo: GalleryPhoto; preset: PresetInfo; onClose: () => void }

const Side = ({
  label,
  src,
  alt
}: {
  label: string
  src: string
  alt: string
}): React.JSX.Element => {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  return (
    <figure className="flex min-w-0 flex-1 flex-col gap-2">
      <figcaption className="text-ink-300 text-sm font-semibold uppercase tracking-wide">
        {label}
      </figcaption>
      <div className="bg-ink-950 grid aspect-[4/5] max-h-[70vh] w-full place-items-center overflow-hidden rounded-lg">
        <img
          src={src}
          alt={alt}
          onLoad={() => setState('ready')}
          onError={() => setState('error')}
          className={state === 'ready' ? 'h-full w-full object-contain' : 'hidden'}
        />
        {state === 'loading' && <p className="text-ink-300 text-sm">Gerando a prévia…</p>}
        {state === 'error' && (
          <p className="text-sm text-red-300">Não foi possível abrir esta foto.</p>
        )}
      </div>
    </figure>
  )
}

export const CompareDialog = ({ photo, preset, onClose }: Props): React.JSX.Element => (
  <Modal title={photo.name} onClose={onClose} wide>
    <div className="flex flex-col gap-4 md:flex-row">
      <Side label="Antes" src={beforeUrl(photo.hash)} alt={`${photo.name}, original`} />
      <Side
        label={`Depois (${preset.name})`}
        src={afterUrl(photo.hash, preset)}
        alt={`${photo.name} com o preset ${preset.name}`}
      />
    </div>
  </Modal>
)
