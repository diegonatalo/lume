// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockIPC } from '@tauri-apps/api/mocks'
import { afterEach, describe, expect, it } from 'vitest'
import { StartScreen } from './start-screen'

afterEach(cleanup)

/** Bytes of the previews on disk, and what is left after clearing them. */
const show = (used: number, left = 0): void => {
  mockIPC((command) => {
    if (command === 'previews_usage') return used
    return command === 'previews_clear' ? left : []
  })
  render(<StartScreen onOpen={() => {}} />)
}

it('does not show a canceled folder as an error', async () => {
  mockIPC((command) => {
    if (command === 'folder_pick') throw { code: 'open-canceled', message: 'Leitura cancelada.' }
    return command === 'previews_usage' ? 0 : []
  })
  render(<StartScreen onOpen={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Escolher pasta' }))
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(screen.getByRole('alert')).toBeEmptyDOMElement()
})

describe('the previews on disk', () => {
  it('shows how much they take and clears them', async () => {
    show(340_000_000)
    expect(await screen.findByText(/ocupam 340 MB/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Limpar prévias' }))
    expect(await screen.findByText('Prévias apagadas.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Limpar prévias' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Escolher pasta' })).toHaveFocus()
  })

  it('says when some of them stayed', async () => {
    show(340_000_000, 2_000_000)
    await userEvent.click(await screen.findByRole('button', { name: 'Limpar prévias' }))
    expect(await screen.findByText('Algumas prévias estão em uso e ficaram.')).toBeInTheDocument()
    expect(screen.getByText(/ocupam 2 MB/)).toBeInTheDocument()
  })

  it('offers nothing when there are none', async () => {
    show(0)
    await screen.findByRole('button', { name: 'Escolher pasta' })
    expect(screen.queryByRole('button', { name: 'Limpar prévias' })).toBeNull()
  })
})
