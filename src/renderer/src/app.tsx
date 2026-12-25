import { useCallback, useEffect, useRef, useState } from 'react'
import type { FolderView, PresetInfo } from '../../shared/ipc'
import type { JobSummary } from '../../shared/jobs'
import { useZoom } from './hooks/use-zoom'
import { call, messageOf } from './lib/api'
import { on } from './lib/events'
import { launchedFolder } from './lib/folders'
import { FolderScreen } from './components/folder-screen'
import { DiscardDialog } from './components/discard-dialog'
import { StartScreen } from './components/start-screen'

export const App = (): React.JSX.Element => {
  const [folder, setFolder] = useState<FolderView | null>(null)
  const [presets, setPresets] = useState<PresetInfo[]>([])
  const [launchError, setLaunchError] = useState('')
  // Kept here because a run can finish while no folder screen is listening to it.
  const finishedJobs = useRef(new Map<string, JobSummary>())

  // Another launch asked for this folder while the preset editor has changes.
  const [launching, setLaunching] = useState<string | null>(null)
  const unsaved = useRef(false)
  const onUnsavedChange = useCallback((value: boolean): void => {
    unsaved.current = value
  }, [])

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
      (error) => setLaunchError(messageOf(error))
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

  if (!folder) return <StartScreen onOpen={setFolder} launchError={launchError} />
  return (
    <>
      <FolderScreen
        key={folder.path}
        folder={folder}
        presets={presets}
        finishedJobs={finishedJobs}
        onPresetsChanged={reloadPresets}
        onUnsavedChange={onUnsavedChange}
        onClose={() => {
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
    </>
  )
}
