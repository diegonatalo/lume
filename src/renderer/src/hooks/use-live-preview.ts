import { useEffect, useRef, useState, type RefObject } from 'react'
import type { CompiledPreset } from '../../../shared/compile'
import { createPreviewRenderer, type PreviewRenderer } from '../lib/preview-renderer'

type State = { status: 'loading' | 'ready' | 'error'; kind: PreviewRenderer['kind'] | null }

/**
 * Loads `imageUrl` into the canvas and redraws it with `compiled` on the next
 * frame after each change, so dragging a slider never queues more than one draw.
 */
export const useLivePreview = (
  canvas: RefObject<HTMLCanvasElement | null>,
  imageUrl: string,
  compiled: CompiledPreset
): State => {
  const [state, setState] = useState<State>({ status: 'loading', kind: null })
  const renderer = useRef<PreviewRenderer | null>(null)
  const latest = useRef(compiled)
  const frame = useRef<number | null>(null)

  useEffect(() => {
    latest.current = compiled
    if (!renderer.current || frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      renderer.current?.render(latest.current)
    })
  }, [compiled])

  useEffect(() => {
    let alive = true
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      if (!alive || !canvas.current) return
      renderer.current?.dispose()
      // The canvas keeps its first context: a new photo needs a fresh canvas element (keyed by URL).
      renderer.current = createPreviewRenderer(canvas.current, image)
      renderer.current.render(latest.current)
      setState({ status: 'ready', kind: renderer.current.kind })
    }
    image.onerror = () => alive && setState({ status: 'error', kind: null })
    image.src = imageUrl
    return () => {
      alive = false
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
      renderer.current?.dispose()
      renderer.current = null
    }
  }, [canvas, imageUrl])

  return state
}
