import { useRef } from 'react'
import { Button } from './button'
import { Modal } from './modal'

type Props = {
  /** The preset editor has changes that were not saved. */
  unsaved: boolean
  /** A preset is being applied, in this folder or in another one. */
  applying: boolean
  onLeave: () => void
  onStay: () => void
}

/** Asks before closing the window loses changes or stops a run. */
export const CloseDialog = ({ unsaved, applying, onLeave, onStay }: Props): React.JSX.Element => {
  const stay = useRef<HTMLButtonElement>(null)
  return (
    <Modal title="Fechar o Lume?" onClose={onStay} initialFocus={stay}>
      <div className="text-ink-300 flex flex-col gap-3">
        {unsaved && <p>As mudanças neste preset ainda não foram salvas.</p>}
        {applying && (
          <p>
            A aplicação do preset ainda não terminou. As fotos prontas ficam na pasta, e as que
            faltam são feitas quando você aplicar de novo.
          </p>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button ref={stay} variant="ghost" onClick={onStay}>
          Continuar no Lume
        </Button>
        <Button variant="primary" onClick={onLeave}>
          {unsaved ? 'Descartar e fechar' : 'Parar e fechar'}
        </Button>
      </div>
    </Modal>
  )
}
