import { useCallback, useEffect, useRef, useState } from 'react'
import type { FolderView, PresetInfo } from '../../shared/ipc'
import type { JobSummary } from '../../shared/jobs'
import { useZoom } from './hooks/use-zoom'
import { call, messageOf, wasCanceled } from './lib/api'
import { on } from './lib/events'
import { launchedFolder } from './lib/folders'
import type { Reading } from './lib/summary'
import { CloseDialog } from './components/close-dialog'
import { FolderScreen } from './components/folder-screen'
import { DiscardDialog } from './components/discard-dialog'
import { StartScreen } from './components/start-screen'

export const App = (): React.JSX.Element => {
  const [folder, setFolder] = useState<FolderView | null>(null)
  const [presets, setPresets] = useState<PresetInfo[]>([])
  const [launchError, setLaunchError] = useState('')
  const [reading, setReading] = useState<Reading>(null)
  useEffect(() => on('folder:reading', setReading), [])
  useEffect(() => on('folder:read', ({ canceled }) => setReading(canceled ? 'canceled' : null)), [])
  const cancelReading = (): void => {
    if (reading !== null && reading !== 'canceled') setReading({ ...reading, canceling: true })
    call('folder_cancel').catch(() => {})
  }
  /** What another launch left to say: why it could not be opened, or that it was canceled. */
  const clearLaunchError = useCallback((): void => {
    setLaunchError('')
    setReading((r) => (r === 'canceled' ? null : r))
  }, [])
  // Kept here because a run can finish while no folder screen is listening to it.
  const finishedJobs = useRef(new Map<string, JobSummary>())

  // Another launch asked for this folder while the preset editor has changes.
  const [launching, setLaunching] = useState<string | null>(null)
  const unsaved = useRef(false)
  const onUnsavedChange = useCallback((value: boolean): void => {
    if (unsaved.current === value) return
    unsaved.current = value
    call('window_unsaved', { unsaved: value }).catch(() => {})
  }, [])

  // The person asked to close the window, and this would be lost.
  const [closing, setClosing] = useState<{ unsaved: boolean; applying: boolean } | null>(null)
  useEffect(
    () =>
      on('window:close-requested', ({ applying }) => {
        if (applying || unsaved.current) setClosing({ applying, unsaved: unsaved.current })
        else call('window_close').catch(() => {})
      }),
    []
  )
  // Only once the question is on the screen: until then, the app lets the next try close it.
  useEffect(() => {
    if (closing) call('window_close_asked').catch(() => {})
  }, [closing])

  useZoom()

  useEffect(() => on('job:done', (done) => finishedJobs.current.set(done.jobId, done)), [])

  // A folder from "Abrir no Lume" (or `lume <pasta>`): at start and from later launches.
  const openLaunched = useCallback((): void => {
    launchedFolder().then(
      (view) => {
        if (!view) return
        setLaunchError('')
        setFolder(view)
      },
      (error) => {
        if (!wasCanceled(error)) setLaunchError(messageOf(error))
      }
    )
  }, [])

  useEffect(() => openLaunched(), [openLaunched])

  const openPath = folder?.path
  useEffect(
    () =>
      on('folder:launch-requested', ({ folder: requested }) => {
        // The folder on the screen stays as it is; any other one closes the editor.
        if (unsaved.current && requested !== null && requested !== openPath) setLaunching(requested)
        else openLaunched()
      }),
    [openLaunched, openPath]
  )

  const reloadPresets = useCallback(async (): Promise<PresetInfo[]> => {
    const list = await call('presets_list').catch(() => [])
    setPresets(list)
    return list
  }, [])

  useEffect(() => {
    call('presets_list').then(setPresets, () => setPresets([]))
  }, [])

  const closeDialog = closing && (
    <CloseDialog
      {...closing}
      onLeave={() => call('window_close').catch(() => {})}
      onStay={() => setClosing(null)}
    />
  )

  if (!folder)
    return (
      <>
        <StartScreen
          onOpen={setFolder}
          reading={reading}
          onCancelReading={cancelReading}
          launchError={launchError}
          onClearLaunchError={clearLaunchError}
        />
        {closeDialog}
      </>
    )
  return (
    <>
      <FolderScreen
        key={folder.path}
        folder={folder}
        presets={presets}
        finishedJobs={finishedJobs}
        onPresetsChanged={reloadPresets}
        onUnsavedChange={onUnsavedChange}
        reading={reading}
        onCancelReading={cancelReading}
        launchError={launchError}
        onClearLaunchError={clearLaunchError}
        onClose={() => {
          clearLaunchError()
          call('folder_close').catch(() => {})
          setFolder(null)
        }}
      />
      {launching !== null && (
        <DiscardDialog
          nextFolder={launching}
          onDiscard={() => {
            setLaunching(null)
            openLaunched()
          }}
          onKeep={() => setLaunching(null)}
        />
      )}
      {closeDialog}
    </>
  )
}
