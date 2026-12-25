// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockIPC } from '@tauri-apps/api/mocks'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PresetInfo } from '../../../shared/ipc'
import type { JobRequest, JobStartResult } from '../../../shared/jobs'
import { findPreset } from '../../../shared/presets'
import { toFolderView } from '../lib/folders'
import { FolderScreen } from './folder-screen'

const preset: PresetInfo = { ...findPreset('dark-aesthetic')!, builtIn: true }

/** The answers of the app to each `job_start`, in order, and what the page asked for. */
let answers: JobStartResult[]
let requests: JobRequest[]

beforeEach(() => {
  requests = []
  mockIPC((command, args) => {
    if (command !== 'job_start') return null
    requests.push((args as { input: JobRequest }).input)
    return answers.shift()
  })
})

afterEach(cleanup)

const show = (unreadable: string[] = []): void => {
  const photo = { name: 'a.jpg', size: 1, hash: 'a'.repeat(64), lumeMark: null, dhash: null }
  const folder = { path: 'C:\\fotos', name: 'fotos', photos: [photo], unreadable, job: null }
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

describe('applying to a folder with another name', () => {
  it('redoes everything in the folder the person named', async () => {
    answers = [
      { kind: 'output-taken', outputName: 'dark-aesthetic' },
      { kind: 'preset-changed', previousVersions: [1], newFolderName: 'dark-aesthetic-v2' },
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
