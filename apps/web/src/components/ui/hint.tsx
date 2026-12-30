import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type HintTone = 'muted' | 'warning' | 'danger'

const toneClassNames: Record<HintTone, string> = {
  muted: 'text-foreground-muted',
  warning: 'text-warning',
  danger: 'text-danger'
}

/**
 * Words about one field, row or small state, as plain text where they belong. What concerns the whole page is a
 * `Notice` at its top, and what came of an action is a toast.
 */
export const Hint = ({
  id,
  tone = 'muted',
  live = false,
  title,
  actions,
  className,
  children
}: {
  id?: string
  tone?: HintTone
  /** Read out when it appears. A danger is always read out. */
  live?: boolean
  /** The short form in front, in the colour of the tone. The rest is muted then. */
  title?: ReactNode
  /** Small buttons or links below the words. */
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) => {
  let role: 'alert' | 'status' | undefined
  if (live) role = 'status'
  if (tone === 'danger') role = 'alert'
  return (
    <div
      id={id}
      role={role}
      data-tone={tone}
      className={cn(
        'grid min-w-0 gap-1 text-xs leading-relaxed [overflow-wrap:anywhere] touch:text-sm/5',
        toneClassNames[tone],
        className
      )}
    >
      {title ? <div className={cn('font-medium', tone === 'muted' && 'text-foreground')}>{title}</div> : null}
      {children ? <div className={cn(title && 'text-foreground-muted')}>{children}</div> : null}
      {actions ? <div className='flex flex-wrap items-center gap-2'>{actions}</div> : null}
    </div>
  )
}
