'use client'

import { forwardRef, type ComponentPropsWithoutRef, type MouseEvent } from 'react'
import { IconLock, IconServer, IconVariable } from '@tabler/icons-react'
import { cn } from '@/lib/utils'

const chipClassName =
  'inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-2.5 text-xs text-foreground touch:h-9 touch:px-3'
const chipButtonClassName = cn(
  'touch-manipulation transition-[background-color,border-color,scale] duration-150 ease-out select-none',
  'hover:border-primary/45 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50'
)

/** The machine input, in front of the values. It is a button while its type can be changed. */
export const WorkflowMachineChip = ({
  label,
  title,
  onClick
}: {
  label: string
  title: string
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
}) => {
  const content = (
    <>
      <IconServer
        aria-hidden
        className='size-3.5 shrink-0 text-primary'
      />
      <span className='min-w-0 truncate'>{label}</span>
    </>
  )
  return onClick ? (
    <button
      type='button'
      title={title}
      className={cn(chipClassName, chipButtonClassName)}
      onClick={onClick}
    >
      {content}
    </button>
  ) : (
    <span
      title={title}
      className={chipClassName}
    >
      {content}
    </span>
  )
}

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
      className={cn(chipClassName, chipButtonClassName, 'font-mono', className)}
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
