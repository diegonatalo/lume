import { useEffect, useMemo, useRef, useState } from 'react'
import { compilePreset, type CompiledPreset } from '../../../shared/compile'
import { parseCube, type CubeLut } from '../../../shared/cube'
import type { GalleryPhoto } from '../../../shared/gallery'
import type { PresetInfo } from '../../../shared/ipc'
import { DEFAULT_LUT_SIZE } from '../../../shared/lut'
import {
  fromAdjustments,
  NEUTRAL,
  SLIDERS,
  toAdjustments,
  type Adjustments,
  type AdjustmentKey
} from '../../../shared/presets/adjustments'
import { useLivePreview } from '../hooks/use-live-preview'
import { call, messageOf } from '../lib/api'
import { beforeUrl } from '../lib/images'
import { Button } from './button'
import { DiscardDialog } from './discard-dialog'
import { Modal } from './modal'

type Props = {
  preset: PresetInfo
  photos: GalleryPhoto[]
  initialPhoto: string | null
  onSaved: (saved: PresetInfo) => void
  onDeleted: () => void
  /** Whether closing the editor now would throw changes away. False when it closes. */
  onUnsavedChange: (unsaved: boolean) => void
  /** Why what another launch asked for could not be opened. */
  launchError?: string
  onClose: () => void
}

/** How long the sliders must rest before a large LUT is compiled in full. */
const REST_MS = 250

const groups = [...new Set(SLIDERS.map((s) => s.group))]

const format = (key: AdjustmentKey, value: number): string =>
  key === 'exposure'
    ? `${value > 0 ? '+' : ''}${value.toFixed(2)}`
    : value.toFixed(key.startsWith('shadow') ? 3 : 2)

const Preview = ({
  hash,
  showOriginal,
  compiled
}: {
  hash: string
  showOriginal: boolean
  compiled: CompiledPreset
}): React.JSX.Element => {
  const canvas = useRef<HTMLCanvasElement>(null)
  const url = beforeUrl(hash)
  const state = useLivePreview(canvas, url, compiled)
  return (
    <div className="bg-ink-950 relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg p-2">
      <canvas
        ref={canvas}
        role="img"
        aria-label="Prévia com o preset"
        data-renderer={state.kind ?? ''}
        className={
          showOriginal || state.status !== 'ready'
            ? 'hidden'
            : 'absolute inset-0 h-full w-full object-contain p-2'
        }
      />
      {showOriginal && (
        <img
          src={url}
          alt="Foto original"
          className="absolute inset-0 h-full w-full object-contain p-2"
        />
      )}
      {state.status === 'loading' && <p className="text-ink-300 text-sm">Carregando a foto…</p>}
      {state.status === 'error' && (
        <p className="text-sm text-red-300">Não foi possível abrir esta foto.</p>
      )}
    </div>
  )
}

export const PresetEditor = ({
  preset,
  photos,
  initialPhoto,
  onSaved,
  onDeleted,
  onUnsavedChange,
  launchError = '',
  onClose
}: Props): React.JSX.Element => {
  const initial = useMemo(() => toAdjustments(preset), [preset])
  const start = initial ?? NEUTRAL
  const [adjustments, setAdjustments] = useState<Adjustments>(start)
  const initialName = preset.builtIn ? `${preset.name} (meu)` : preset.name
  const [name, setName] = useState(initialName)
  const [photo, setPhoto] = useState(initialPhoto ?? photos[0]?.hash ?? null)
  const [cube, setCube] = useState<CubeLut | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    heading.current?.focus()
  }, [])

  useEffect(() => {
    if (!preset.cube) return
    call('presets_cube', { sha256: preset.cube.sha256 }).then(
      (bytes) => setCube(parseCube(bytes)),
      (e) => setError(messageOf(e))
    )
  }, [preset.cube])

  const draft = fromAdjustments(adjustments)
  const [rested, setRested] = useState(adjustments)
  useEffect(() => {
    const timer = setTimeout(() => setRested(adjustments), REST_MS)
    return () => clearTimeout(timer)
  }, [adjustments])
  // In full it takes up to half a second with a large cube, which would hold the slider back.
  const rough = cube !== null && cube.size > DEFAULT_LUT_SIZE && rested !== adjustments
  const compiled = useMemo(
    () => compilePreset(draft, cube, rough),
    // `draft` is derived from `adjustments`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [adjustments, cube, rough]
  )
  const changed = name !== initialName || SLIDERS.some((s) => adjustments[s.key] !== start[s.key])
  useEffect(() => {
    onUnsavedChange(changed)
    return () => onUnsavedChange(false)
  }, [changed, onUnsavedChange])
  const waitingCube = preset.cube !== undefined && cube === null

  const save = async (asNew: boolean): Promise<void> => {
    if (saving) return
    const trimmed = name.trim()
    if (!trimmed) {
      setNameError('Dê um nome ao preset.')
      nameInput.current?.focus()
      return
    }
    setNameError(null)
    setSaving(true)
    setError('')
    try {
      const saved = await call('presets_save', {
        id: asNew ? undefined : preset.id,
        name: trimmed,
        description:
          preset.builtIn || asNew ? `Feito a partir de ${preset.name}.` : preset.description,
        cube: preset.cube,
        ...draft
      })
      onSaved(saved)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    try {
      await call('presets_delete', { id: preset.id })
      setConfirmDelete(false)
      onDeleted()
    } catch (e) {
      setConfirmDelete(false)
      setError(messageOf(e))
    }
  }

  return (
    // On a narrow window the page scrolls under the preview; on a wide one, only the adjustments.
    <div className="flex min-h-screen flex-col md:h-screen">
      <header className="border-ink-700 flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-6 py-3">
        <Button variant="ghost" onClick={() => (changed ? setConfirmDiscard(true) : onClose())}>
          ← Voltar
        </Button>
        <h1 ref={heading} tabIndex={-1} className="min-w-0 flex-1 truncate text-xl font-semibold">
          Editar: {preset.name}
        </h1>
        {photos.length > 0 && (
          <label className="flex items-center gap-2 text-sm">
            Foto da prévia
            <select
              value={photo ?? ''}
              onChange={(event) => setPhoto(event.target.value)}
              className="bg-ink-900 border-ink-500 max-w-56 rounded-lg border px-2 py-1"
            >
              {photos.map((p) => (
                <option key={p.name} value={p.hash}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button aria-pressed={showOriginal} onClick={() => setShowOriginal((v) => !v)}>
          Ver original
        </Button>
      </header>

      <p role="alert" className="px-6 text-sm text-red-300 not-empty:pt-3">
        {launchError}
      </p>

      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 md:flex-row">
        <section
          aria-label="Prévia"
          className="bg-ink-950 flex min-w-0 flex-col max-md:sticky max-md:top-0 max-md:z-10 max-md:h-[45vh] max-md:py-2 md:flex-1"
        >
          {photo && !waitingCube ? (
            <Preview key={photo} hash={photo} showOriginal={showOriginal} compiled={compiled} />
          ) : (
            <p className="text-ink-300 p-4 text-sm">
              {waitingCube ? 'Carregando a LUT…' : 'Abra uma pasta com fotos para ver a prévia.'}
            </p>
          )}
        </section>

        <section
          aria-label="Ajustes"
          // The focus never lands behind the preview.
          className="flex w-full shrink-0 flex-col gap-4 max-md:**:scroll-mt-[50vh] md:w-80 md:overflow-y-auto"
        >
          {initial === null && (
            <p className="text-sm text-amber-200">
              Este preset usa uma ordem de ajustes que o editor não representa; os controles começam
              do zero.
            </p>
          )}
          {preset.cube && (
            <p className="text-ink-300 text-sm">
              LUT: {preset.cube.file}. Os ajustes abaixo são aplicados depois dela.
            </p>
          )}
          {groups.map((group) => (
            <fieldset key={group} className="border-ink-700 rounded-lg border p-3">
              <legend className="px-1 text-sm font-semibold">{group}</legend>
              {SLIDERS.filter((s) => s.group === group).map((s) => {
                const id = `slider-${s.key}`
                return (
                  <div key={s.key} className="mt-2">
                    <div className="flex justify-between text-sm">
                      <label htmlFor={id}>{s.label}</label>
                      <output htmlFor={id} className="text-ink-300 tabular-nums">
                        {format(s.key, adjustments[s.key])}
                      </output>
                    </div>
                    <input
                      id={id}
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={adjustments[s.key]}
                      onChange={(event) =>
                        setAdjustments((a) => ({ ...a, [s.key]: Number(event.target.value) }))
                      }
                      className="accent-glow-400 w-full"
                    />
                  </div>
                )
              })}
            </fieldset>
          ))}

          <Button onClick={() => setAdjustments(start)}>Desfazer mudanças</Button>

          <div className="border-ink-700 flex flex-col gap-2 rounded-lg border p-3">
            <label htmlFor="preset-name" className="text-sm font-medium">
              Nome do preset
            </label>
            <input
              ref={nameInput}
              id="preset-name"
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={nameError !== null}
              aria-describedby={nameError ? 'preset-name-error' : undefined}
              className="bg-ink-950 border-ink-500 rounded-lg border px-3 py-2"
            />
            {nameError && (
              <p id="preset-name-error" className="text-sm text-red-300">
                {nameError}
              </p>
            )}
            {!preset.builtIn && (
              <Button variant="primary" aria-disabled={saving} onClick={() => save(false)}>
                Salvar
              </Button>
            )}
            <Button
              variant={preset.builtIn ? 'primary' : 'secondary'}
              aria-disabled={saving}
              onClick={() => save(true)}
            >
              Salvar como novo preset
            </Button>
            {!preset.builtIn && (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                Excluir preset
              </Button>
            )}
          </div>
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        </section>
      </div>

      {confirmDiscard && (
        <DiscardDialog onDiscard={onClose} onKeep={() => setConfirmDiscard(false)} />
      )}

      {confirmDelete && (
        <Modal title="Excluir preset?" onClose={() => setConfirmDelete(false)}>
          <p className="text-ink-300">
            “{preset.name}” sai da lista. As fotos já editadas com ele continuam como estão.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={remove}>
              Excluir
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
