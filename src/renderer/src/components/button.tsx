import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '../lib/cn'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost'
  ref?: Ref<HTMLButtonElement>
}

/**
 * Button that stays focusable when unavailable: pass `aria-disabled` instead of
 * `disabled`, and the click is ignored.
 */
export const Button = ({
  variant = 'secondary',
  className,
  onClick,
  ...props
}: Props): React.JSX.Element => {
  const unavailable = props['aria-disabled'] === true || props['aria-disabled'] === 'true'
  return (
    <button
      type="button"
      {...props}
      onClick={(event) => {
        if (unavailable) return
        onClick?.(event)
      }}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors',
        variant === 'primary' && 'bg-glow-400 text-ink-950 hover:bg-glow-300',
        variant === 'secondary' && 'border-ink-500 bg-ink-800 text-ink-100 hover:bg-ink-700 border',
        variant === 'ghost' && 'text-ink-300 hover:bg-ink-800 hover:text-ink-100',
        unavailable && 'cursor-not-allowed opacity-60',
        className
      )}
    />
  )
}
