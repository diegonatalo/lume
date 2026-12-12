import { useEffect, useState } from 'react'
import type { FolderView, PresetSummary } from '../../shared/ipc'
import { call } from './lib/api'
import { FolderScreen } from './components/folder-screen'
import { StartScreen } from './components/start-screen'

export const App = (): React.JSX.Element => {
  const [folder, setFolder] = useState<FolderView | null>(null)
  const [presets, setPresets] = useState<PresetSummary[]>([])

  useEffect(() => {
    call('presets:list').then(setPresets, () => setPresets([]))
  }, [])

  return folder ? (
    <FolderScreen
      key={folder.path}
      folder={folder}
      presets={presets}
      onClose={() => setFolder(null)}
    />
  ) : (
    <StartScreen onOpen={setFolder} />
  )
}
