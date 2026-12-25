import { useRef } from 'react'
import { Button } from './button'
import { Modal } from './modal'

type Props = {
  /** The folder that opens if the changes go, when that is why the editor closes. */
  nextFolder?: string
  onDiscard: () => void
  onKeep: () => void
}

/** Asks before the changes of the preset editor are lost. */
export const DiscardDialog = ({ nextFolder, onDiscard, onKeep }: Props): React.JSX.Element => {
  const keepEditing = useRef<HTMLButtonElement>(null)
  return (
    <Modal title="Descartar as mudanças?" onClose={onKeep} initialFocus={keepEditing}>
      <p className="text-ink-300 break-words">
        {nextFolder && `Para abrir a pasta “${nextFolder}”, o editor precisa fechar. `}
        As mudanças neste preset ainda não foram salvas.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <Button ref={keepEditing} variant="ghost" onClick={onKeep}>
          Continuar editando
        </Button>
        <Button variant="primary" onClick={onDiscard}>
          {nextFolder ? 'Descartar e abrir' : 'Descartar'}
        </Button>
      </div>
    </Modal>
  )
}
