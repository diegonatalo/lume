import { useEffect, useId, useRef, type ReactNode } from 'react'

type Props = {
  title: string
  onClose: () => void
  children: ReactNode
  /** Wider layout for images. */
  wide?: boolean
  /** Element focused when the dialog opens (defaults to the first focusable one). */
  initialFocus?: React.RefObject<HTMLElement | null>
}

/**
 * Native modal `<dialog>`: the rest of the page is inert while it is open, Esc
 * closes it, and the focus goes back to the element that opened it.
 */
export const Modal = ({
  title,
  onClose,
  children,
  wide,
  initialFocus
}: Props): React.JSX.Element => {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement as HTMLElement | null
    if (dialog && !dialog.open) dialog.showModal()
    initialFocus?.current?.focus()
    return () => {
      dialog?.close()
      opener?.focus()
    }
    // Opens once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className={
        'bg-ink-900 text-ink-100 border-ink-600 m-auto rounded-xl border p-0 shadow-2xl backdrop:bg-black/70 ' +
        (wide ? 'w-[min(96vw,1400px)]' : 'w-[min(92vw,520px)]')
      }
    >
      <div className="flex items-center justify-between gap-4 border-b border-ink-700 px-5 py-3">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="text-ink-300 hover:bg-ink-800 hover:text-ink-100 rounded-md px-2 py-1 text-xl leading-none"
        >
          ×
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  )
}
