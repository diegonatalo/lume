import { useRef, useState } from 'react'
import { validateFolderName } from '../../../shared/naming'
import { Button } from './button'
import { Modal } from './modal'

type PresetChangedProps = {
  presetName: string
  currentVersion: number
  previousVersions: number[]
  newFolderName: string
  onRedoAll: () => void
  onNewFolder: () => void
  onClose: () => void
}

export const PresetChangedDialog = ({
  presetName,
  currentVersion,
  previousVersions,
  newFolderName,
  onRedoAll,
  onNewFolder,
  onClose
}: PresetChangedProps): React.JSX.Element => {
  const first = useRef<HTMLButtonElement>(null)
  const versions = previousVersions.map((v) => `v${v}`).join(', ')
  return (
    <Modal title="O preset mudou" onClose={onClose} initialFocus={first}>
      <p className="text-ink-300">
        A pasta de saída tem fotos feitas com o {presetName} {versions}, e a versão atual é a v
        {currentVersion}. Nada será sobrescrito sem a sua escolha.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        <Button ref={first} variant="primary" onClick={onNewFolder}>
          Salvar numa pasta nova ({newFolderName})
        </Button>
        <Button onClick={onRedoAll}>Refazer todas na mesma pasta</Button>
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </Modal>
  )
}

type OutputTakenProps = {
  outputName: string
  onSubmit: (name: string) => void
  onClose: () => void
}

export const OutputTakenDialog = ({
  outputName,
  onSubmit,
  onClose
}: OutputTakenProps): React.JSX.Element => {
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(`${outputName}-lume`)
  const [error, setError] = useState<string | null>(null)

  return (
    <Modal title="Escolha outro nome" onClose={onClose} initialFocus={input}>
      <p className="text-ink-300">
        Já existe uma pasta “{outputName}” que não foi criada pelo Lume. Para não misturar arquivos,
        as fotos editadas vão para outra pasta.
      </p>
      <form
        className="mt-5 flex flex-col gap-2"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const problem = validateFolderName(name)
          setError(problem)
          if (problem) input.current?.focus()
          else onSubmit(name.trim())
        }}
      >
        <label htmlFor="output-name" className="text-sm font-medium">
          Nome da pasta
        </label>
        <input
          ref={input}
          id="output-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={error !== null}
          aria-describedby={error ? 'output-name-error' : undefined}
          className="bg-ink-950 border-ink-500 rounded-lg border px-3 py-2"
        />
        {error && (
          <p id="output-name-error" className="text-sm text-red-300">
            {error}
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary">
            Aplicar nessa pasta
          </Button>
        </div>
      </form>
    </Modal>
  )
}
