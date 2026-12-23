import { invoke } from '@tauri-apps/api/core'
import { useEffect } from 'react'
import { savedZoom, saveZoom, zoomAfter } from '../lib/zoom'

const apply = (factor: number): void => {
  invoke('window_zoom', { factor }).catch((error) => console.error('window_zoom failed', error))
}

/** Ctrl with +, − or 0 changes the size of everything, and the app keeps it. */
export const useZoom = (): void => {
  useEffect(() => {
    // The window opens in the normal size.
    if (savedZoom() !== 1) apply(savedZoom())
    const press = (event: KeyboardEvent): void => {
      const next = zoomAfter(savedZoom(), event)
      if (next === null) return
      event.preventDefault()
      saveZoom(next)
      apply(next)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [])
}
