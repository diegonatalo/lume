import { useRef, useState } from 'react'
import { validateFolderName } from '../../../shared/naming'
import { Button } from './button'
import { Modal } from './modal'

type PresetChangedProps = {
  presetName: string
  currentVersion: number
  previousVersions: number[]
  newFolderName: string
  /** Photos marked now. */
  included: number
  /** Photos of the output folder that redoing leaves as they are, because they are not marked. */
  leftOut: number
  onRedoAll: () => void
  onNewFolder: () => void
  onClose: () => void
}

/** What the output folder holds. The version is the same for a preset deleted and made again. */
const madeBefore = (presetName: string, previous: number[], current: number): string => {
  const others = previous.filter((v) => v !== current).map((v) => `v${v}`)
  if (others.length === 0) return `fotos feitas com outros ajustes do ${presetName}`
  const more = previous.includes(current) ? ' e com outros ajustes desta versão' : ''
  return `fotos feitas com o ${presetName} ${others.join(', ')}${more}, e a versão atual é a v${current}`
}

const leftOutText = (count: number): string =>
  count === 1
    ? '1 foto da pasta de saída não está marcada: se você refizer, ela fica como está.'
    : `${count} fotos da pasta de saída não estão marcadas: se você refizer, elas ficam como estão.`

export const PresetChangedDialog = ({
  presetName,
  currentVersion,
  previousVersions,
  newFolderName,
  included,
  leftOut,
  onRedoAll,
  onNewFolder,
  onClose
}: PresetChangedProps): React.JSX.Element => {
  const first = useRef<HTMLButtonElement>(null)
  return (
    <Modal title="O preset mudou" onClose={onClose} initialFocus={first}>
      <p className="text-ink-300">
        A pasta de saída tem {madeBefore(presetName, previousVersions, currentVersion)}. Nada será
        sobrescrito sem a sua escolha.
      </p>
      {leftOut > 0 && <p className="text-ink-300 mt-3">{leftOutText(leftOut)}</p>}
      <div className="mt-5 flex flex-col gap-2">
        <Button ref={first} variant="primary" onClick={onNewFolder}>
          Salvar numa pasta nova ({newFolderName})
        </Button>
        <Button onClick={onRedoAll}>
          {leftOut === 0
            ? 'Refazer todas na mesma pasta'
            : included === 1
              ? 'Refazer só a marcada na mesma pasta'
              : `Refazer só as ${included} marcadas na mesma pasta`}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </Modal>
  )
}

type OriginalsChangedProps = {
  /** Files of the output folder that the run would write over. */
  outputs: string[]
  onReplace: () => void
  onKeep: () => void
  onClose: () => void
}

export const OriginalsChangedDialog = ({
  outputs,
  onReplace,
  onKeep,
  onClose
}: OriginalsChangedProps): React.JSX.Element => {
  const first = useRef<HTMLButtonElement>(null)
  const one = outputs.length === 1
  return (
    <Modal
      title={one ? 'Substituir a edição antiga?' : 'Substituir as edições antigas?'}
      onClose={onClose}
      initialFocus={first}
    >
      <p className="text-ink-300">
        {one
          ? 'A original desta foto mudou desde a última edição: foi corrigida ou é outra foto com o mesmo nome.'
          : `As originais destas ${outputs.length} fotos mudaram desde a última edição: foram corrigidas ou são outras fotos com os mesmos nomes.`}{' '}
        Nada será substituído sem a sua escolha.
      </p>
      <ul
        aria-label={one ? 'Edição antiga' : 'Edições antigas'}
        tabIndex={0}
        className="mt-3 max-h-40 list-disc overflow-y-auto pl-5 text-sm"
      >
        {outputs.map((name) => (
          <li key={name} className="break-words">
            {name}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-col gap-2">
        <Button ref={first} variant="primary" onClick={onKeep}>
          {one
            ? 'Manter a antiga e gravar a nova com outro nome'
            : 'Manter as antigas e gravar as novas com outro nome'}
        </Button>
        <Button onClick={onReplace}>
          {one ? 'Substituir pela nova' : 'Substituir pelas novas'}
        </Button>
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
