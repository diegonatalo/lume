import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GalleryPhoto } from '../../../shared/gallery'
import type { FolderView, PresetInfo } from '../../../shared/ipc'
import type { JobRequest, JobStartResult, JobSummary } from '../../../shared/jobs'
import { call, messageOf } from '../lib/api'
import { on } from '../lib/events'
import { toFolderView } from '../lib/folders'
import {
  choose,
  describeFolderChange,
  selectedEdited,
  selectedInOrder,
  selectionOf,
  type Choices
} from '../lib/selection'
import {
  cloudOnlyText,
  countLabel,
  readingText,
  summaryText,
  unreadableText,
  type Reading
} from '../lib/summary'
import { Button } from './button'
import { CompareDialog } from './compare-dialog'
import { Gallery } from './gallery'
import { OriginalsChangedDialog, OutputTakenDialog, PresetChangedDialog } from './job-dialogs'
import { PresetEditor } from './preset-editor'
import { ReadingProgress } from './reading-progress'

type Props = {
  folder: FolderView
  presets: PresetInfo[]
  /** Runs finished since the app opened, even with this screen closed. */
  finishedJobs: React.RefObject<Map<string, JobSummary>>
  /** Reloads the preset list after a change (import, save, delete). */
  onPresetsChanged: () => Promise<PresetInfo[]>
  /** The preset editor has, or no longer has, changes that closing it would throw away. */
  onUnsavedChange: (unsaved: boolean) => void
  /** Another folder being opened, by another launch. */
  reading?: Reading
  onCancelReading?: () => void
  /** Why what another launch asked for could not be opened. */
  launchError?: string
  /** The person moved on: that error is over. */
  onClearLaunchError?: () => void
  onClose: () => void
}

const NameList = ({ title, names }: { title: string; names: string[] }): React.JSX.Element => (
  <details className="text-sm">
    <summary className="cursor-pointer">{title}</summary>
    <ul className="text-ink-300 mt-1 max-h-40 list-disc overflow-y-auto pl-5">
      {names.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </ul>
  </details>
)

/** What the person already answered about a run. */
type Answers = Pick<JobRequest, 'choice' | 'originals' | 'outputName'>

type Dialog =
  | { kind: 'compare'; photo: GalleryPhoto }
  | {
      kind: 'preset-changed'
      result: Extract<JobStartResult, { kind: 'preset-changed' }>
      /** The folder the person named, if any: redoing everything goes there again. */
      outputName?: string
    }
  | { kind: 'originals-changed'; outputs: string[]; answers: Answers }
  | { kind: 'output-taken'; outputName: string }

export const FolderScreen = ({
  folder,
  presets,
  finishedJobs,
  onPresetsChanged,
  onUnsavedChange,
  reading = null,
  onCancelReading = () => {},
  launchError = '',
  onClearLaunchError,
  onClose
}: Props): React.JSX.Element => {
  // The folder is watched: the list follows photos added or removed on disk.
  const [photos, setPhotos] = useState(folder.photos)
  const photosRef = useRef(photos)
  const [unreadable, setUnreadable] = useState(folder.unreadable)
  const [cloudOnly, setCloudOnly] = useState(folder.cloudOnly)
  const [choices, setChoices] = useState<Choices>(new Map())
  const selection = useMemo(() => selectionOf(photos, choices), [photos, choices])
  const [presetId, setPresetId] = useState(presets[0]?.id ?? '')
  const [starting, setStarting] = useState(false)
  const [job, setJob] = useState(folder.job)
  const [summary, setSummary] = useState<JobSummary | null>(null)
  const [status, setStatus] = useState(folder.job ? 'Aplicação em andamento nesta pasta…' : '')
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const applyButton = useRef<HTMLButtonElement>(null)
  // Opened in the middle of a run (left for another folder and came back): follows it.
  const jobId = useRef(folder.job?.id ?? null)

  // The list may arrive after the screen: fall back to the first preset.
  const preset = presets.find((p) => p.id === presetId) ?? presets[0]
  const busy = starting || job !== null

  useEffect(() => {
    if (editing) return
    document.title = `${folder.name} · Lume`
  }, [folder.name, editing])

  useEffect(() => {
    heading.current?.focus()
  }, [])

  const finish = useCallback((done: JobSummary) => {
    const focusWasLost = document.activeElement === document.body || document.activeElement === null
    jobId.current = null
    setJob(null)
    setSummary(done)
    setStatus(summaryText(done))
    // The cancel button is gone: keep the focus on the page.
    if (focusWasLost || document.activeElement?.id === 'cancel-job') applyButton.current?.focus()
  }, [])

  useEffect(() => {
    return on('folder:changed', (changed) => {
      if (changed.path !== folder.path) return
      const view = toFolderView(changed)
      const before = photosRef.current
      photosRef.current = view.photos
      setPhotos(view.photos)
      setUnreadable(view.unreadable)
      setCloudOnly(view.cloudOnly)
      const unread = [...view.unreadable, ...view.cloudOnly]
      const change = describeFolderChange(before, view.photos, unread)
      if (change) setStatus(change)
    })
  }, [folder.path])

  useEffect(() => {
    const offProgress = on('job:progress', (progress) => {
      if (progress.jobId !== jobId.current) return
      setJob({ id: progress.jobId, total: progress.total, done: progress.done })
    })
    const offDone = on('job:done', (done) => {
      if (done.jobId === jobId.current) finish(done)
    })
    // It may have finished between the folder being read and this screen listening.
    const early = jobId.current ? finishedJobs.current.get(jobId.current) : undefined
    if (early) finish(early)
    return () => {
      offProgress()
      offDone()
    }
  }, [finish, finishedJobs])

  const clearErrors = (): void => {
    setError('')
    onClearLaunchError?.()
  }

  const start = async (answers: Answers = {}): Promise<void> => {
    if (busy) return
    setDialog(null)
    clearErrors()
    const include = selectedInOrder(photos, selection)
    if (include.length === 0) {
      setError('Selecione ao menos uma foto.')
      return
    }
    setStarting(true)
    setSummary(null)
    setStatus('Preparando…')
    try {
      if (!preset) return
      const result = await call('job_start', {
        folder: folder.path,
        presetId: preset.id,
        include,
        ...answers
      })
      if (result.kind === 'started') {
        jobId.current = result.jobId
        setJob({ id: result.jobId, total: result.total, done: 0 })
        setStatus(
          result.total > 0
            ? `Aplicando ${preset?.name ?? 'o preset'} em ${result.total} ${result.total === 1 ? 'foto' : 'fotos'}…`
            : 'Conferindo…'
        )
        // A run with nothing to do can finish before `job:start` answers.
        const done = finishedJobs.current.get(result.jobId)
        if (done) finish(done)
      } else {
        setStatus('')
        if (result.kind === 'preset-changed')
          setDialog({ kind: 'preset-changed', result, outputName: answers.outputName })
        else if (result.kind === 'originals-changed')
          setDialog({ kind: 'originals-changed', outputs: result.outputs, answers })
        else setDialog({ kind: 'output-taken', outputName: result.outputName })
      }
    } catch (e) {
      setStatus('')
      setError(messageOf(e))
    } finally {
      setStarting(false)
    }
  }

  const cancel = async (): Promise<void> => {
    if (!job) return
    clearErrors()
    setStatus('Cancelando… as fotos em andamento terminam primeiro.')
    try {
      await call('job_cancel', { jobId: job.id })
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const reveal = async (): Promise<void> => {
    if (!summary) return
    clearErrors()
    try {
      await call('folder_reveal', { path: folder.path, subfolder: summary.outputName })
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const importCube = async (): Promise<void> => {
    clearErrors()
    try {
      const imported = await call('presets_import_cube')
      if (!imported) return
      await onPresetsChanged()
      setPresetId(imported.id)
      setStatus(`LUT importada como “${imported.name}”.`)
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const openEditor = (): void => {
    if (!preset) return
    clearErrors()
    setEditing(true)
  }

  const closeEditor = (message?: string): void => {
    onClearLaunchError?.()
    setEditing(false)
    if (message) setStatus(message)
  }

  // Back from the editor: the focus returns to the button that opened it.
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus()
    wasEditing.current = editing
  }, [editing])

  const onSelect = useCallback(
    (name: string, selected: boolean) => setChoices((c) => choose(c, [name], selected)),
    []
  )
  // Also the ones that cannot be read now and may come back.
  const selectAll = (selected: boolean): void => {
    const names = [...photos.map((p) => p.name), ...unreadable, ...cloudOnly]
    setChoices((c) => choose(c, names, selected))
  }
  const onCompare = useCallback((photo: GalleryPhoto) => setDialog({ kind: 'compare', photo }), [])
  const edited = selectedEdited(photos, selection)

  if (editing && preset) {
    return (
      <PresetEditor
        preset={preset}
        photos={photos}
        initialPhoto={photos.find((p) => selection.has(p.name))?.hash ?? null}
        onUnsavedChange={onUnsavedChange}
        launchError={launchError}
        onClose={() => closeEditor()}
        onSaved={async (saved) => {
          await onPresetsChanged()
          setPresetId(saved.id)
          closeEditor(`Preset “${saved.name}” salvo (versão ${saved.version}).`)
        }}
        onDeleted={async () => {
          const list = await onPresetsChanged()
          setPresetId(list[0]?.id ?? '')
          closeEditor('Preset excluído.')
        }}
      />
    )
  }

  return (
    <div className="flex h-screen flex-col">
      <header className="border-ink-700 flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-6 py-3">
        <Button variant="ghost" onClick={onClose} aria-disabled={busy}>
          ← Pastas
        </Button>
        <div className="min-w-0 flex-1">
          <h1
            ref={heading}
            id="folder-name"
            tabIndex={-1}
            className="truncate text-xl font-semibold"
            title={folder.path}
          >
            {folder.name}
          </h1>
          <p className="text-ink-300 text-sm">{countLabel(photos.length, selection.size)}</p>
        </div>
      </header>

      <section aria-label="Aplicar preset" className="flex flex-col gap-3 px-6 py-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Preset
            <select
              value={preset?.id ?? ''}
              onChange={(event) => setPresetId(event.target.value)}
              className="bg-ink-900 border-ink-500 rounded-lg border px-3 py-2"
            >
              <optgroup label="Do app">
                {presets
                  .filter((p) => p.builtIn)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </optgroup>
              {presets.some((p) => !p.builtIn) && (
                <optgroup label="Meus presets">
                  {presets
                    .filter((p) => !p.builtIn)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </label>
          <Button ref={editButton} onClick={openEditor}>
            Editar preset
          </Button>
          <Button onClick={importCube}>Importar .cube</Button>
          <Button onClick={() => selectAll(true)}>Marcar todas</Button>
          <Button onClick={() => selectAll(false)}>Desmarcar todas</Button>
          <Button ref={applyButton} variant="primary" aria-disabled={busy} onClick={() => start()}>
            {busy ? 'Aplicando…' : 'Aplicar'}
          </Button>
          {job && (
            <Button id="cancel-job" variant="ghost" onClick={cancel}>
              Cancelar
            </Button>
          )}
        </div>
        {preset && <p className="text-ink-300 text-sm">{preset.description}</p>}
        <p className="text-ink-300 text-sm">
          As cópias editadas saem sem data, câmera, localização e autoria. As originais mantêm tudo.
        </p>

        {job && job.total > 0 && (
          <div className="flex items-center gap-3">
            <progress
              value={job.done}
              max={job.total}
              aria-label="Progresso da aplicação"
              className="accent-glow-400 h-2 w-64"
            />
            <span className="text-ink-300 text-sm tabular-nums">
              {job.done} de {job.total}
            </span>
          </div>
        )}

        <div role="status" className="text-sm">
          {status}
          {edited > 0 && !job && (
            <span className="mt-1 block text-amber-200">
              {edited === 1
                ? '1 foto selecionada já foi editada'
                : `${edited} fotos selecionadas já foram editadas`}{' '}
              pelo Lume: o efeito vai se somar à edição anterior.
            </span>
          )}
          {unreadable.length > 0 && (
            <span className="mt-1 block text-amber-200">{unreadableText(unreadable.length)}</span>
          )}
          {cloudOnly.length > 0 && (
            <span className="mt-1 block text-amber-200">{cloudOnlyText(cloudOnly.length)}</span>
          )}
          {reading && <span className="mt-1 block">{readingText(reading)}</span>}
        </div>
        <ReadingProgress reading={reading} onCancel={onCancelReading} focusAfter="folder-name" />
        {unreadable.length > 0 && (
          <NameList title="Ver as fotos que não foram lidas" names={unreadable} />
        )}
        {cloudOnly.length > 0 && (
          <NameList title="Ver as fotos que estão só na nuvem" names={cloudOnly} />
        )}
        <div role="alert" className="text-sm text-red-300">
          {launchError || error}
        </div>
        {summary && (
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={reveal}>Abrir a pasta {summary.outputName}</Button>
            {summary.failed.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer">Ver as fotos com erro</summary>
                <ul className="text-ink-300 mt-1 list-disc pl-5">
                  {summary.failed.map((f) => (
                    <li key={f.name}>
                      {f.name}: {f.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </section>

      {photos.length + unreadable.length + cloudOnly.length === 0 ? (
        <p className="text-ink-300 px-6">
          Nenhuma foto nesta pasta. O Lume lê JPEG, PNG, WebP e AVIF que estejam direto na pasta
          (não nas subpastas).
        </p>
      ) : (
        <Gallery photos={photos} selection={selection} onSelect={onSelect} onCompare={onCompare} />
      )}

      {dialog?.kind === 'compare' && preset && (
        <CompareDialog photo={dialog.photo} preset={preset} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'preset-changed' && preset && (
        <PresetChangedDialog
          presetName={preset.name}
          currentVersion={preset.version}
          previousVersions={dialog.result.previousVersions}
          newFolderName={dialog.result.newFolderName}
          included={selection.size}
          leftOut={dialog.result.leftOut}
          onRedoAll={() => start({ choice: 'redo-all', outputName: dialog.outputName })}
          onNewFolder={() => start({ choice: 'new-folder' })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'originals-changed' && (
        <OriginalsChangedDialog
          outputs={dialog.outputs}
          onReplace={() => start({ ...dialog.answers, originals: 'replace' })}
          onKeep={() => start({ ...dialog.answers, originals: 'keep' })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'output-taken' && (
        <OutputTakenDialog
          outputName={dialog.outputName}
          onSubmit={(outputName) => start({ outputName })}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}
