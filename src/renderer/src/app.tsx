import { useCallback, useEffect, useState } from 'react'
import type { FolderView, PresetInfo } from '../../shared/ipc'
import { call } from './lib/api'
import { FolderScreen } from './components/folder-screen'
import { StartScreen } from './components/start-screen'

export const App = (): React.JSX.Element => {
  const [folder, setFolder] = useState<FolderView | null>(null)
  const [presets, setPresets] = useState<PresetInfo[]>([])

  const reloadPresets = useCallback(async (): Promise<PresetInfo[]> => {
    const list = await call('presets:list').catch(() => [])
    setPresets(list)
    return list
  }, [])

  useEffect(() => {
    call('presets:list').then(setPresets, () => setPresets([]))
  }, [])

  return folder ? (
    <FolderScreen
      key={folder.path}
      folder={folder}
      presets={presets}
      onPresetsChanged={reloadPresets}
      onClose={() => {
        call('folder:close').catch(() => {})
        setFolder(null)
      }}
    />
  ) : (
    <StartScreen onOpen={setFolder} />
  )
}
