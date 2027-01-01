// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockIPC } from '@tauri-apps/api/mocks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compileLut } from '../../../shared/lut'
import { findPreset } from '../../../shared/presets'
import { useLivePreview } from '../hooks/use-live-preview'
import { PresetEditor } from './preset-editor'

// jsdom does not draw.
vi.mock('../hooks/use-live-preview', () => ({
  useLivePreview: vi.fn(() => ({ status: 'ready', kind: 'cpu' }))
}))

afterEach(cleanup)

const show = (onUnsavedChange: (unsaved: boolean) => void = () => {}): (() => void) => {
  const onClose = vi.fn()
  render(
    <PresetEditor
      preset={{ ...findPreset('dark-aesthetic')!, builtIn: true }}
      photos={[]}
      initialPhoto={null}
      onSaved={() => {}}
      onDeleted={() => {}}
      onUnsavedChange={onUnsavedChange}
      onClose={onClose}
    />
  )
  return onClose
}

const back = (): HTMLElement => screen.getByRole('button', { name: '← Voltar' })

describe('leaving the editor', () => {
  it('goes straight back when nothing changed', async () => {
    const onClose = show()
    await userEvent.click(back())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('asks before throwing the changes away', async () => {
    const user = userEvent.setup()
    const onClose = show()
    fireEvent.change(screen.getByRole('slider', { name: 'Contraste' }), {
      target: { value: '0.3' }
    })
    await user.click(back())
    expect(screen.getByRole('dialog', { name: 'Descartar as mudanças?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar editando' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('slider', { name: 'Contraste' })).toHaveValue('0.3')
    expect(onClose).not.toHaveBeenCalled()

    await user.click(back())
    await user.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('tells the app while there are changes to lose', () => {
    const onUnsavedChange = vi.fn()
    show(onUnsavedChange)
    expect(onUnsavedChange).toHaveBeenLastCalledWith(false)
    fireEvent.change(screen.getByRole('slider', { name: 'Contraste' }), {
      target: { value: '0.3' }
    })
    expect(onUnsavedChange).toHaveBeenLastCalledWith(true)
    cleanup()
    expect(onUnsavedChange).toHaveBeenLastCalledWith(false)
  })

  it('counts the name, and not a change that was undone', async () => {
    const user = userEvent.setup()
    const onClose = show()
    const name = screen.getByRole('textbox', { name: 'Nome do preset' })
    await user.type(name, '!')
    await user.click(back())
    await user.click(screen.getByRole('button', { name: 'Continuar editando' }))
    await user.type(name, '{Backspace}')
    fireEvent.change(screen.getByRole('slider', { name: 'Contraste' }), {
      target: { value: '0.3' }
    })
    await user.click(screen.getByRole('button', { name: 'Desfazer mudanças' }))
    await user.click(back())
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('the preview of a preset with a cube', () => {
  /** Nodes per side of the LUT on the screen. */
  const drawn = (): number => vi.mocked(useLivePreview).mock.lastCall![2].lut.size
  const open = async (size: number): Promise<void> => {
    const { data } = compileLut((c) => c, size)
    const bytes = new Uint8Array(7 * 8 + data.byteLength)
    bytes.set(new Uint8Array(Float64Array.of(size, 0, 0, 0, 1, 1, 1).buffer))
    bytes.set(new Uint8Array(data.buffer), 7 * 8)
    mockIPC(() => bytes.buffer)
    const cube = { file: 'look.cube', sha256: 'a'.repeat(64), aligned: true }
    const photo = {
      name: 'a.jpg',
      size: 1,
      hash: 'b'.repeat(64),
      lumeMark: null,
      dhash: null,
      duplicateOf: null,
      includedByDefault: true,
      similarGroup: null
    }
    render(
      <PresetEditor
        preset={{ ...findPreset('dark-aesthetic')!, id: 'look', cube, builtIn: false }}
        photos={[photo]}
        initialPhoto={null}
        onSaved={() => {}}
        onDeleted={() => {}}
        onUnsavedChange={() => {}}
        onClose={() => {}}
      />
    )
    await act(async () => {})
  }
  const drag = (value: string): void => {
    fireEvent.change(screen.getByRole('slider', { name: 'Contraste' }), { target: { value } })
  }

  afterEach(() => vi.useRealTimers())

  it('follows the slider with a rough LUT and gets the full one when it rests', async () => {
    vi.useFakeTimers()
    await open(41)
    expect(drawn()).toBe(41)
    drag('0.2')
    expect(drawn()).toBe(33)
    act(() => vi.advanceTimersByTime(200))
    drag('0.3')
    act(() => vi.advanceTimersByTime(200))
    expect(drawn()).toBe(33)
    act(() => vi.advanceTimersByTime(100))
    expect(drawn()).toBe(41)
  })

  it('is always the full one when it is not large', async () => {
    await open(25)
    drag('0.2')
    expect(drawn()).toBe(49)
  })
})
