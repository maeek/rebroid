'use client'

import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import { IconLock, IconVariable } from '@tabler/icons-react'
import { cn } from '@/lib/utils'

/** A workflow input shown as a token, in the inputs list and under the step fields that can use it. */
export const WorkflowVariableChip = forwardRef<
  HTMLButtonElement,
  ComponentPropsWithoutRef<'button'> & { name: string; secret?: boolean; required?: boolean }
>(function VariableChip({ name, secret = false, required = false, className, ...props }, ref) {
  const Icon = secret ? IconLock : IconVariable
  return (
    <button
      ref={ref}
      type='button'
      className={cn(
        'inline-flex h-7 max-w-full min-w-0 touch-manipulation items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-2.5 font-mono text-xs text-foreground transition-[background-color,border-color,scale] duration-150 ease-out select-none',
        'hover:border-primary/45 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
        'touch:h-9 touch:px-3',
        className
      )}
      {...props}
    >
      <Icon
        aria-hidden
        className='size-3.5 shrink-0 text-primary'
      />
      <span className='min-w-0 truncate'>{name}</span>
      {required ? (
        <span
          aria-hidden
          className='-ml-1 text-foreground-muted'
        >
          {'*'}
        </span>
      ) : null}
    </button>
  )
})
