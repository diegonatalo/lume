// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { findPreset } from '../../../shared/presets'
import { PresetEditor } from './preset-editor'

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
