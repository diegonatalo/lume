// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderView } from '../../shared/ipc'
import type { JobSummary } from '../../shared/jobs'
import { App } from './app'

const summary = (jobId: string, folder: string): JobSummary => ({
  jobId,
  folder,
  outputName: 'dark-aesthetic',
  rendered: 3,
  copied: 0,
  skipped: 0,
  failed: [],
  canceled: false,
  remaining: 0
})

const view = (path: string, job: FolderView['job'] = null): FolderView => ({
  path,
  name: path,
  photos: [],
  job
})

const listeners = new Map<string, Set<(payload: unknown) => void>>()
const emit = (event: string, payload?: unknown): void =>
  listeners.get(event)?.forEach((listener) => listener(payload))
let launched: FolderView | null

beforeEach(() => {
  listeners.clear()
  window.lume = {
    invoke: vi.fn(async (channel: string) => ({
      ok: true,
      data: channel === 'folder:launch' ? launched : []
    })),
    on: (event: string, listener: (payload: unknown) => void) => {
      const set = listeners.get(event) ?? new Set()
      listeners.set(event, set.add(listener))
      return () => set.delete(listener)
    }
  } as unknown as typeof window.lume
})

afterEach(cleanup)

const launch = async (folder: FolderView): Promise<void> => {
  launched = folder
  await act(async () => emit('folder:launch-requested'))
}

const apply = (): HTMLElement => screen.getByRole('button', { name: /^Aplica/ })

describe('a folder opened in the middle of a run', () => {
  it('follows the run and is free again when it ends', async () => {
    launched = null
    render(<App />)
    await launch(view('fotos', { id: 'j1', done: 1, total: 3 }))
    expect(apply()).toHaveTextContent('Aplicando…')
    expect(screen.getByText('1 de 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()

    act(() => emit('job:progress', { jobId: 'j1', done: 2, total: 3, current: 'a.jpg' }))
    expect(screen.getByText('2 de 3')).toBeInTheDocument()

    act(() => emit('job:done', summary('j1', 'fotos')))
    expect(apply()).toHaveTextContent('Aplicar')
    expect(screen.getByRole('button', { name: '← Pastas' })).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )
  })

  it('is free when the run ended before the screen was there to hear it', async () => {
    launched = null
    render(<App />)
    await act(async () => {})
    act(() => emit('job:done', summary('j1', 'fotos')))
    await launch(view('fotos', { id: 'j1', done: 2, total: 3 }))
    expect(apply()).toHaveTextContent('Aplicar')
  })

  it('is not stuck when the folder on screen is launched again', async () => {
    launched = null
    render(<App />)
    await launch(view('fotos'))
    await launch(view('fotos', { id: 'j1', done: 0, total: 3 }))
    act(() => emit('job:done', summary('j1', 'fotos')))
    expect(apply()).toHaveTextContent('Aplicar')
  })
})
