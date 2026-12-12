import { useEffect, useState } from 'react'
import type { AppInfo } from '../../shared/ipc'

export const App = (): React.JSX.Element => {
  const [info, setInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    void window.lume.invoke('app:info').then((result) => {
      if (result.ok) setInfo(result.data)
    })
  }, [])

  return (
    <main className="grid min-h-screen place-items-center p-8">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-tight">Lume</h1>
        <p className="text-ink-300 mt-2">
          Presets para pastas inteiras de fotos, no seu computador.
        </p>
        {info && <p className="text-ink-500 mt-6 text-sm">Versão {info.version}</p>}
      </div>
    </main>
  )
}
