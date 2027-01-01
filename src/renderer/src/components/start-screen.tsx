import { useEffect, useState } from 'react'
import type { FolderView, RecentFolder } from '../../../shared/ipc'
import { call, messageOf, wasCanceled } from '../lib/api'
import { openFolder, pickFolder } from '../lib/folders'
import { readingText, sizeText, type Reading } from '../lib/summary'
import { Button } from './button'
import { ReadingProgress } from './reading-progress'

type Props = {
  onOpen: (folder: FolderView) => void
  /** The folder being opened, by this screen or by another launch. */
  reading?: Reading
  onCancelReading?: () => void
  /** Why the folder the app was launched with could not be opened. */
  launchError?: string
  /** The person moved on: that error is over. */
  onClearLaunchError?: () => void
}

export const StartScreen = ({
  onOpen,
  reading = null,
  onCancelReading = () => {},
  launchError = '',
  onClearLaunchError
}: Props): React.JSX.Element => {
  const [recent, setRecent] = useState<RecentFolder[]>([])
  /** Bytes of the thumbnails and previews on disk. */
  const [previews, setPreviews] = useState(0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    document.title = 'Lume'
    call('folder_recent').then(setRecent, () => setRecent([]))
    call('previews_usage').then(setPreviews, () => setPreviews(0))
  }, [])

  const clearErrors = (): void => {
    setError('')
    onClearLaunchError?.()
  }

  const open = async (load: () => Promise<FolderView | null>): Promise<void> => {
    if (busy) return
    setBusy(true)
    clearErrors()
    setStatus('Lendo as fotos da pasta…')
    try {
      const folder = await load()
      setStatus('')
      if (folder) onOpen(folder)
    } catch (e) {
      setStatus('')
      if (!wasCanceled(e)) setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  const forget = async (path: string): Promise<void> => {
    clearErrors()
    try {
      setRecent(await call('folder_forget', { path }))
      document.getElementById('pick-folder')?.focus()
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const clearPreviews = async (): Promise<void> => {
    clearErrors()
    try {
      const left = await call('previews_clear')
      setPreviews(left)
      setStatus(left > 0 ? 'Algumas prévias estão em uso e ficaram.' : 'Prévias apagadas.')
      // The button is gone.
      if (left === 0) document.getElementById('pick-folder')?.focus()
    } catch (e) {
      setError(messageOf(e))
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center gap-10 p-8">
      <div>
        <h1 className="text-5xl font-semibold tracking-tight">
          Lume<span className="text-glow-400">.</span>
        </h1>
        <p className="text-ink-300 mt-3 text-lg">
          Escolha uma pasta, confira as fotos e aplique um preset em todas de uma vez. As originais
          ficam intactas.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Button
            id="pick-folder"
            variant="primary"
            aria-disabled={busy}
            onClick={() => open(() => pickFolder())}
          >
            Escolher pasta
          </Button>
          <p role="status" className="text-ink-300 text-sm">
            {readingText(reading) || status}
          </p>
        </div>
        <div className="mt-3 empty:hidden">
          <ReadingProgress reading={reading} onCancel={onCancelReading} focusAfter="pick-folder" />
        </div>
        <p role="alert" className="mt-3 text-sm text-red-300">
          {launchError || error}
        </p>
      </div>

      {recent.length > 0 && (
        <section aria-labelledby="recent-title">
          <h2
            id="recent-title"
            className="text-ink-300 mb-3 text-sm font-semibold uppercase tracking-wide"
          >
            Pastas recentes
          </h2>
          <ul className="border-ink-700 divide-ink-700 divide-y rounded-xl border">
            {recent.map((folder) => (
              <li key={folder.path} className="flex items-center gap-2 p-2">
                <button
                  type="button"
                  onClick={() => open(() => openFolder(folder.path))}
                  className="hover:bg-ink-800 min-w-0 flex-1 rounded-lg px-3 py-2 text-left"
                >
                  <span className="block truncate font-medium">{folder.name}</span>
                  <span className="text-ink-500 block truncate text-sm">{folder.path}</span>
                </button>
                <Button
                  variant="ghost"
                  aria-label={`Remover ${folder.name} das recentes`}
                  onClick={() => forget(folder.path)}
                >
                  ×
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {previews > 0 && (
        <section aria-label="Prévias guardadas" className="flex flex-wrap items-center gap-4">
          <p className="text-ink-300 min-w-0 flex-1 text-sm">
            As prévias guardadas ocupam {sizeText(previews)} neste computador. O Lume as refaz
            quando precisa: limpar não mexe nas fotos nem nos presets.
          </p>
          <Button onClick={clearPreviews}>Limpar prévias</Button>
        </section>
      )}
    </main>
  )
}
