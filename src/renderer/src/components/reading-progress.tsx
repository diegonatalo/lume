import { useLayoutEffect } from 'react'
import type { Reading } from '../lib/summary'
import { Button } from './button'

type Props = {
  reading: Reading
  onCancel: () => void
  /** Id of the element that gets the focus if the cancel button goes away with it. */
  focusAfter: string
}

const Progress = ({
  reading,
  onCancel,
  focusAfter
}: Props & { reading: Exclude<Reading, string | null> }): React.JSX.Element => {
  // Runs while the button is still on the page.
  useLayoutEffect(
    () => () => {
      if (document.activeElement?.id === 'cancel-reading')
        document.getElementById(focusAfter)?.focus()
    },
    [focusAfter]
  )
  return (
    <div className="flex flex-wrap items-center gap-3">
      <progress
        value={reading.done}
        max={reading.total}
        aria-label="Progresso da leitura"
        className="accent-glow-400 h-2 w-64"
      />
      <span className="text-ink-300 text-sm tabular-nums">
        {reading.done} de {reading.total}
      </span>
      <Button
        id="cancel-reading"
        variant="ghost"
        aria-disabled={reading.canceling}
        onClick={onCancel}
      >
        Cancelar leitura
      </Button>
    </div>
  )
}

/** How far the folder being opened is, and the button that gives up on it. */
export const ReadingProgress = ({ reading, ...props }: Props): React.JSX.Element | null =>
  reading === null || reading === 'canceled' ? null : <Progress reading={reading} {...props} />
