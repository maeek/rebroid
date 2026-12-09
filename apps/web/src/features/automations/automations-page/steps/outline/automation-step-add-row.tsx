'use client'

import { useId, useState } from 'react'
import { IconClipboard, IconPlus } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { AutomationActionPicker } from '../catalog/automation-action-picker'
import type { AutomationCommand } from '@/shared/contracts/automation'

/**
 * Opens the step picker. The full-width row appends to a list; the `gap` variant sits between two steps on the
 * sequence's connector line and inserts at that position, so the dialog names where the step will go.
 */
export function AutomationStepAddRow({
  dropping = false,
  commands,
  variant = 'row',
  insertLabel,
  onAdd,
  onPaste
}: {
  dropping?: boolean
  commands: AutomationCommand[]
  variant?: 'row' | 'gap'
  /** Where an inserted step lands, for example “before Wait”. */
  insertLabel?: string
  onAdd: (choice: string) => void
  onPaste: () => void
}) {
  const [open, setOpen] = useState(false)
  const searchId = useId()
  const title = insertLabel ? `Insert step ${insertLabel}` : 'Add step'
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      {variant === 'gap' ? (
        <div
          data-step-insert-gap=''
          className='group/insert relative flex h-6 items-center'
        >
          <span
            aria-hidden
            className='absolute inset-y-0 left-[calc(var(--step-spine-x)-0.5px)] w-px bg-surface-border'
          />
          <DialogTrigger asChild>
            <button
              type='button'
              aria-label={title}
              title={title}
              className={cn(
                'relative z-10 ml-[calc(var(--step-spine-x)-0.625rem)] flex size-5 touch-manipulation items-center justify-center rounded-full border border-surface-border bg-background text-foreground-muted transition-[color,background-color,border-color,scale] duration-150 ease-out',
                'after:absolute after:-inset-x-3 after:-inset-y-1 after:content-[""] touch:after:-inset-3',
                'hover:border-primary/60 hover:bg-primary/10 hover:text-primary focus-visible:border-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                'group-hover/insert:border-primary/40 group-hover/insert:text-foreground active:scale-95',
                open && 'border-primary bg-primary/10 text-primary'
              )}
            >
              <IconPlus
                aria-hidden
                className='size-3'
                strokeWidth={2.5}
              />
            </button>
          </DialogTrigger>
        </div>
      ) : (
        <DialogTrigger asChild>
          <Button
            type='button'
            variant='secondary'
            className='w-full justify-start'
          >
            <IconPlus
              aria-hidden
              className='size-4'
            />
            {dropping ? 'Drop step here' : 'Add step'}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        className='max-w-full gap-4 sm:max-w-lg'
        initialFocus={() => document.getElementById(searchId)}
      >
        <DialogTitle className='[overflow-wrap:anywhere]'>{title}</DialogTitle>
        <DialogDescription className='sr-only'>Choose an action or a control block to insert.</DialogDescription>
        <div className='grid min-w-0 gap-2'>
          <AutomationActionPicker
            id={searchId}
            aria-label='Search steps'
            commands={commands}
            includeBlocks
            inline
            value=''
            onChange={choice => {
              setOpen(false)
              onAdd(choice)
            }}
          />
        </div>
        <div className='border-t border-surface-border/60 pt-2'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={() => {
              setOpen(false)
              onPaste()
            }}
          >
            <IconClipboard
              aria-hidden
              className='size-4'
            />
            {insertLabel ? `Paste block ${insertLabel}` : 'Paste block'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
