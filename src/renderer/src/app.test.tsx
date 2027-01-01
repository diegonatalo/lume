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
  cloudOnly: [],
  job
})

// The page subscribes once and keeps its channel.
let events: Channel<unknown> | undefined
const emit = (event: string, payload?: unknown): void => events?.onmessage({ event, payload })
let launched: ScannedFolder | null
let launchError: { code: string; message: string } | null
/** Holds the answer about the launched folder until it is called, when set. */
let hold: Promise<void> | null
let canceled = 0
let launches = 0
/** What the page said about closing the window, in order. */
let closing: string[]

beforeEach(() => {
  launches = 0
  launchError = null
  hold = null
  canceled = 0
  closing = []
  mockIPC((command, args) => {
    if (command.startsWith('window_')) {
      const { input } = args as { input?: { unsaved: boolean } }
      closing.push(input ? `${command} ${input.unsaved}` : command)
      return null
    }
    if (command === 'events_subscribe') events = (args as { events: Channel<unknown> }).events
    if (command === 'presets_list') return [{ ...findPreset('dark-aesthetic')!, builtIn: true }]
    if (command === 'folder_cancel') canceled++
    if (command !== 'folder_launch') return []
    launches++
    const answer = (): ScannedFolder | null => {
      if (launchError) throw launchError
      return launched
    }
    return hold ? hold.then(answer) : answer()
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

describe('closing the window', () => {
  const close = (applying: boolean): void => act(() => emit('window:close-requested', { applying }))
  const question = (): HTMLElement | null => screen.queryByRole('dialog')

  it('asks before losing the changes of a preset, and stays if the person wants', async () => {
    await edit(true)
    expect(closing).toEqual(['window_unsaved true'])
    close(false)
    expect(question()).toHaveAccessibleName('Fechar o Lume?')
    expect(question()).toHaveTextContent('As mudanças neste preset ainda não foram salvas.')
    expect(question()).not.toHaveTextContent('aplicação')
    // The app knows that the page is not stuck, each time.
    close(false)
    expect(closing.slice(1)).toEqual(['window_close_asked', 'window_close_asked'])

    await userEvent.click(screen.getByRole('button', { name: 'Continuar no Lume' }))
    expect(question()).toBeNull()
    expect(screen.getByRole('slider', { name: 'Contraste' })).toHaveValue('0.3')
    expect(closing).not.toContain('window_close')

    close(false)
    await userEvent.click(screen.getByRole('button', { name: 'Descartar e fechar' }))
    expect(closing.at(-1)).toBe('window_close')
  })

  it('has nothing to ask once the changes are gone', async () => {
    await edit(true)
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer mudanças' }))
    expect(closing).toEqual(['window_unsaved true', 'window_unsaved false'])
    // It was already on its way.
    close(false)
    expect(question()).toBeNull()
    expect(closing.at(-1)).toBe('window_close')
  })

  it('asks in the middle of a run, on any screen', async () => {
    launched = null
    render(<App />)
    await act(async () => {})
    close(true)
    expect(question()).toHaveTextContent('A aplicação do preset ainda não terminou.')
    expect(question()).not.toHaveTextContent('salvas')
    await userEvent.click(screen.getByRole('button', { name: 'Parar e fechar' }))
    expect(closing).toEqual(['window_close_asked', 'window_close'])
  })
})

describe('a launch with something that cannot be opened', () => {
  const message = '“nota.txt” não é uma pasta nem uma foto.'
  const launchNote = async (): Promise<void> => {
    launchError = { code: 'launch-not-folder', message }
    await act(async () => emit('folder:launch-requested', { folder: null }))
    launchError = null
  }

  it('says why over the open folder, until the next action', async () => {
    launched = null
    render(<App />)
    await launch(view('fotos'))
    await launchNote()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    await userEvent.click(apply())
    expect(screen.getByRole('alert')).toHaveTextContent('Selecione ao menos uma foto.')
    await launchNote()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    await userEvent.click(screen.getByRole('button', { name: '← Pastas' }))
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('says why over the editor, which keeps the changes', async () => {
    await edit(true)
    await launchNote()
    expect(screen.getByText(message)).toHaveAttribute('role', 'alert')
    expect(screen.getByRole('slider', { name: 'Contraste' })).toHaveValue('0.3')
    await userEvent.click(screen.getByRole('button', { name: '← Voltar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('does not say it again after another folder was opened', async () => {
    launched = null
    render(<App />)
    await launchNote()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    await launch(view('fotos'))
    await userEvent.click(screen.getByRole('button', { name: '← Pastas' }))
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })
})

describe('another folder launched while a preset is being edited', () => {
  const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 })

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

describe('a folder that takes long to open', () => {
  const read = (done: number): void =>
    act(() => emit('folder:reading', { name: 'praia', done, total: 900 }))
  /** The person launches it; the returned function is the answer of the app. */
  const launchSlow = async (): Promise<() => Promise<void>> => {
    let answer = (): void => {}
    hold = new Promise((done) => (answer = done))
    await launch(view('praia'))
    return () => act(async () => answer())
  }
  const cancel = (): HTMLElement | null =>
    screen.queryByRole('button', { name: 'Cancelar leitura' })
  const status = (): HTMLElement => screen.getByRole('status')

  it('shows the progress on the first screen, until it opens', async () => {
    launched = null
    render(<App />)
    await act(async () => {})
    const answer = await launchSlow()
    expect(screen.queryByRole('progressbar')).toBeNull()
    read(12)
    expect(status()).toHaveTextContent('Lendo as fotos da pasta “praia”…')
    expect(screen.getByText('12 de 900')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Progresso da leitura' })).toHaveValue(12)
    act(() => emit('folder:read', { canceled: false }))
    await answer()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('praia')
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it.each(['the first screen', 'another folder'])('can be canceled from %s', async (place) => {
    launched = null
    render(<App />)
    await act(async () => {})
    const inFolder = place === 'another folder'
    if (inFolder) await launch(view('fotos'))
    const answer = await launchSlow()
    read(12)
    await userEvent.click(cancel()!)
    expect(canceled).toBe(1)
    expect(status()).toHaveTextContent('Cancelando…')
    await userEvent.click(cancel()!)
    expect(canceled).toBe(1)

    launchError = { code: 'open-canceled', message: 'Leitura cancelada.' }
    act(() => emit('folder:read', { canceled: true }))
    await answer()
    expect(cancel()).toBeNull()
    expect(status()).toHaveTextContent('Leitura cancelada.')
    // It was the person who wanted it: not an error.
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    const after = inFolder
      ? screen.getByRole('heading', { level: 1, name: 'fotos' })
      : screen.getByRole('button', { name: 'Escolher pasta' })
    expect(after).toHaveFocus()

    await userEvent.click(
      inFolder ? apply() : screen.getByRole('button', { name: 'Escolher pasta' })
    )
    expect(status()).not.toHaveTextContent('cancelada')
  })
})
