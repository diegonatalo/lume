// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Channel } from '@tauri-apps/api/core'
import { mockIPC } from '@tauri-apps/api/mocks'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScannedPhoto } from '../../../shared/gallery'
import type { PresetInfo, ScannedFolder } from '../../../shared/ipc'
import type { JobRequest, JobStartResult } from '../../../shared/jobs'
import { findPreset } from '../../../shared/presets'
import { toFolderView } from '../lib/folders'
import { FolderScreen } from './folder-screen'

const preset: PresetInfo = { ...findPreset('dark-aesthetic')!, builtIn: true }

/** The answers of the app to each `job_start`, in order, and what the page asked for. */
let answers: JobStartResult[]
let requests: JobRequest[]
// The page subscribes once and keeps its channel.
let events: Channel<unknown> | undefined

beforeEach(() => {
  requests = []
  mockIPC((command, args) => {
    if (command === 'events_subscribe') events = (args as { events: Channel<unknown> }).events
    if (command !== 'job_start') return null
    requests.push((args as { input: JobRequest }).input)
    return answers.shift()
  })
})

afterEach(cleanup)

/** The same content is an exact duplicate. */
const photo = (name: string, content = 'a'): ScannedPhoto => ({
  name,
  size: 1,
  hash: content.repeat(64),
  lumeMark: null,
  dhash: null
})

const fotos = (
  photos: ScannedPhoto[],
  unreadable: string[] = [],
  cloudOnly: string[] = []
): ScannedFolder => ({
  path: 'C:\\fotos',
  name: 'fotos',
  photos,
  unreadable,
  cloudOnly,
  job: null
})

const show = (
  unreadable: string[] = [],
  photos = [photo('a.jpg')],
  cloudOnly: string[] = []
): void => {
  const folder = fotos(photos, unreadable, cloudOnly)
  render(
    <FolderScreen
      folder={toFolderView(folder)}
      presets={[preset]}
      finishedJobs={{ current: new Map() }}
      onPresetsChanged={async () => [preset]}
      onUnsavedChange={() => {}}
      onClose={() => {}}
    />
  )
}

describe('photos that could not be read', () => {
  it('says how many and which ones', () => {
    show(['b.jpg', 'c.jpg'])
    expect(screen.getByRole('status')).toHaveTextContent(/^2 fotos não puderam ser lidas/)
    expect(screen.getByText('b.jpg')).toBeInTheDocument()
    expect(screen.getByText('c.jpg')).toBeInTheDocument()
  })

  it('says nothing when all of them were', () => {
    show()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

describe('photos that are only in the cloud', () => {
  it('says how many, which ones and what to do, and lists them once they are downloaded', () => {
    show([], [], ['b.jpg'])
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent(/^1 foto está só na nuvem e ficou fora da lista/)
    expect(screen.getByText('b.jpg')).toBeInTheDocument()
    expect(screen.queryByText(/Nenhuma foto nesta pasta/)).toBeNull()
    act(() => events?.onmessage({ event: 'folder:changed', payload: fotos([photo('b.jpg')]) }))
    expect(status).toHaveTextContent('Pasta atualizada: 1 foto nova.')
    expect(status).not.toHaveTextContent('nuvem')
  })

  it('does not take a photo that left this computer for a removed one', () => {
    show()
    act(() => events?.onmessage({ event: 'folder:changed', payload: fotos([], [], ['a.jpg']) }))
    expect(screen.getByRole('status')).toHaveTextContent(/^1 foto está só na nuvem/)
  })
})

describe('applying to a folder with another name', () => {
  it('redoes everything in the folder the person named', async () => {
    answers = [
      { kind: 'output-taken', outputName: 'dark-aesthetic' },
      {
        kind: 'preset-changed',
        previousVersions: [1],
        newFolderName: 'dark-aesthetic-v2',
        leftOut: 0
      },
      { kind: 'started', jobId: 'j1', outputName: 'dark-feed', total: 1, skipped: 0 }
    ]
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))
    const name = await screen.findByRole('textbox', { name: 'Nome da pasta' })
    await user.clear(name)
    await user.type(name, 'dark-feed')
    await user.click(screen.getByRole('button', { name: 'Aplicar nessa pasta' }))
    await user.click(await screen.findByRole('button', { name: 'Refazer todas na mesma pasta' }))
    expect(requests).toHaveLength(3)
    expect(requests[2]).toMatchObject({ choice: 'redo-all', outputName: 'dark-feed' })
  })
})

describe('applying to a folder with edits of another version', () => {
  const ask = async (previousVersions: number[], leftOut: number): Promise<HTMLElement> => {
    answers = [
      { kind: 'preset-changed', previousVersions, newFolderName: 'dark-aesthetic-v1-2', leftOut }
    ]
    show([], [photo('a.jpg', '1'), photo('b.jpg', '2')])
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    return screen.findByRole('dialog', { name: 'O preset mudou' })
  }

  it('says how many it redoes and how many it leaves', async () => {
    expect(await ask([3], 4)).toHaveTextContent('4 fotos da pasta de saída não estão marcadas')
    expect(
      screen.getByRole('button', { name: 'Refazer só as 2 marcadas na mesma pasta' })
    ).toBeInTheDocument()
  })

  it('speaks of all of them only when none is left', async () => {
    const dialog = await ask([3], 0)
    expect(dialog).toHaveTextContent('Dark aesthetic v3, e a versão atual é a v1.')
    expect(dialog).not.toHaveTextContent('não está')
    expect(screen.getByRole('button', { name: 'Refazer todas na mesma pasta' })).toBeInTheDocument()
  })

  it('does not call another version what has the same number', async () => {
    const dialog = await ask([1], 0)
    expect(dialog).toHaveTextContent('fotos feitas com outros ajustes do Dark aesthetic.')
    expect(dialog).not.toHaveTextContent('v1,')
    cleanup()
    expect(await ask([1, 3], 0)).toHaveTextContent(
      'Dark aesthetic v3 e com outros ajustes desta versão, e a versão atual é a v1.'
    )
  })
})

describe('applying when an original changed under the same name', () => {
  const asked: JobStartResult = { kind: 'originals-changed', outputs: ['a.jpg'] }
  const started: JobStartResult = {
    kind: 'started',
    jobId: 'j1',
    outputName: 'dark-aesthetic',
    total: 1,
    skipped: 0
  }

  it.each([
    ['Manter a antiga e gravar a nova com outro nome', 'keep'],
    ['Substituir pela nova', 'replace']
  ])('asks, and "%s" answers', async (button, originals) => {
    answers = [asked, started]
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Substituir a edição antiga?' })
    expect(dialog).toHaveTextContent('a.jpg')
    expect(requests).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: button }))
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ originals })
  })

  it('changes nothing when the person cancels', async () => {
    answers = [asked]
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))
    await screen.findByRole('dialog')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(requests).toHaveLength(1)
  })

  it('remembers what was answered before about the version of the preset', async () => {
    answers = [
      {
        kind: 'preset-changed',
        previousVersions: [1],
        newFolderName: 'dark-aesthetic-v2',
        leftOut: 0
      },
      asked,
      started
    ]
    const user = userEvent.setup()
    show()
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))
    await user.click(await screen.findByRole('button', { name: 'Refazer todas na mesma pasta' }))
    await user.click(await screen.findByRole('button', { name: 'Substituir pela nova' }))
    expect(requests[2]).toMatchObject({ choice: 'redo-all', originals: 'replace' })
  })
})

it('says that the copies leave without the data of the camera', () => {
  show()
  expect(screen.getByText(/sem data, câmera, localização e autoria/)).toBeInTheDocument()
})

describe('the selection when the folder changes on disk', () => {
  const [a, copy, c] = [photo('a.jpg', '1'), photo('b.jpg', '1'), photo('c.jpg', '2')]

  // The gallery only draws the rows that fit, and jsdom has no layout.
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(2000)
    answers = [{ kind: 'started', jobId: 'j1', outputName: 'dark-aesthetic', total: 1, skipped: 0 }]
  })
  afterEach(() => vi.restoreAllMocks())

  const change = (photos: ScannedPhoto[], unreadable: string[] = []): void =>
    act(() => events?.onmessage({ event: 'folder:changed', payload: fotos(photos, unreadable) }))

  const applied = async (): Promise<string[]> => {
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    return requests[0].include
  }

  it('applies to the copy that is left when the marked one is deleted', async () => {
    show([], [a, copy, c])
    expect(screen.getByRole('checkbox', { name: /b.jpg$/ })).not.toBeChecked()
    change([copy, c])
    expect(screen.getByRole('checkbox', { name: /b.jpg$/ })).toBeChecked()
    expect(await applied()).toEqual(['b.jpg', 'c.jpg'])
  })

  it('never applies to a photo the person unmarked and that could not be read for a while', async () => {
    show([], [a, c])
    await userEvent.click(screen.getByRole('checkbox', { name: /a.jpg$/ }))
    change([c], ['a.jpg'])
    change([a, c])
    expect(screen.getByRole('checkbox', { name: /a.jpg$/ })).not.toBeChecked()
    expect(await applied()).toEqual(['c.jpg'])
  })

  it('counts a photo that cannot be read now in "Desmarcar todas"', async () => {
    show([], [a, c])
    change([c], ['a.jpg'])
    await userEvent.click(screen.getByRole('button', { name: 'Desmarcar todas' }))
    change([a, c])
    expect(screen.getByText('2 fotos · 0 selecionadas')).toBeInTheDocument()
  })
})
