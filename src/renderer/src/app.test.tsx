// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockIPC } from '@tauri-apps/api/mocks'
import type { Channel } from '@tauri-apps/api/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ScannedFolder } from '../../shared/ipc'
import type { JobSummary } from '../../shared/jobs'
import { findPreset } from '../../shared/presets'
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

const view = (path: string, job: ScannedFolder['job'] = null): ScannedFolder => ({
  path,
  name: path,
  photos: [],
  unreadable: [],
  job
})

// The page subscribes once and keeps its channel.
let events: Channel<unknown> | undefined
const emit = (event: string, payload?: unknown): void => events?.onmessage({ event, payload })
let launched: ScannedFolder | null
let launches = 0

beforeEach(() => {
  launches = 0
  mockIPC((command, args) => {
    if (command === 'events_subscribe') events = (args as { events: Channel<unknown> }).events
    if (command === 'presets_list') return [{ ...findPreset('dark-aesthetic')!, builtIn: true }]
    if (command !== 'folder_launch') return []
    launches++
    return launched
  })
})

afterEach(cleanup)

const launch = async (folder: ScannedFolder): Promise<void> => {
  launched = folder
  await act(async () => emit('folder:launch-requested', { folder: folder.path }))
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

describe('another folder launched while a preset is being edited', () => {
  const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 })

  const edit = async (change: boolean): Promise<void> => {
    launched = null
    render(<App />)
    await launch(view('fotos'))
    await userEvent.click(screen.getByRole('button', { name: 'Editar preset' }))
    if (!change) return
    fireEvent.change(screen.getByRole('slider', { name: 'Contraste' }), {
      target: { value: '0.3' }
    })
  }

  it('asks before throwing the changes away, and keeps the folder if they stay', async () => {
    await edit(true)
    const before = launches
    await launch(view('praia'))
    expect(screen.getByRole('dialog', { name: 'Descartar as mudanças?' })).toHaveTextContent(
      'praia'
    )
    expect(launches).toBe(before)
    await userEvent.click(screen.getByRole('button', { name: 'Continuar editando' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('slider', { name: 'Contraste' })).toHaveValue('0.3')

    await launch(view('praia'))
    await userEvent.click(screen.getByRole('button', { name: 'Descartar e abrir' }))
    expect(heading()).toHaveTextContent('praia')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens it right away when there is nothing to lose', async () => {
    await edit(false)
    await launch(view('praia'))
    expect(heading()).toHaveTextContent('praia')
  })

  it('does not ask when it is the folder on the screen', async () => {
    await edit(true)
    await launch(view('fotos'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('slider', { name: 'Contraste' })).toHaveValue('0.3')
  })
})
