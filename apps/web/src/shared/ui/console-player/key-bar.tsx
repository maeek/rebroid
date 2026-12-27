'use client'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type KeyBarKey = {
  id: string
  label: string
  icon?: ReactNode
  /** Whether it stays down. Left out for a key that is only tapped. */
  pressed?: boolean
  onPress: () => void
}

/** The keys that a phone's keyboard lacks, in a row above it. The screen keeps the focus. */
export const KeyBar = ({
  label,
  keys,
  disabled = false
}: {
  label: string
  keys: readonly KeyBarKey[]
  disabled?: boolean
}) => (
  <div
    role='toolbar'
    aria-label={label}
    className='flex shrink-0 gap-1 border-t border-terminal-border bg-terminal-bar p-1'
  >
    {keys.map(({ id, label: name, icon, pressed, onPress }) => (
      <Button
        key={id}
        type='button'
        variant='bare'
        aria-label={name}
        aria-pressed={pressed}
        disabled={disabled}
        // The screen keeps the focus, or the phone's keyboard would close with every key.
        onMouseDown={event => event.preventDefault()}
        onClick={onPress}
        className={cn(
          'h-10 min-w-0 flex-1 rounded-control bg-terminal-control px-1 text-sm font-medium text-terminal-foreground hover:text-terminal-foreground',
          pressed && 'bg-terminal-foreground text-terminal hover:text-terminal'
        )}
      >
        {icon ?? name}
      </Button>
    ))}
  </div>
)
