'use client'

import { useId, useState } from 'react'
import { IconClipboard, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
} from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'
import { AutomationActionPicker } from '../catalog/automation-action-picker'
import type { AutomationCommand } from '@/shared/contracts/automation'

type PickerProps = {
  commands: AutomationCommand[]
  /** Where an inserted step lands, for example “before Wait”. */
  insertLabel?: string
  onAdd: (choice: string) => void
  onPaste: () => void
}

/** The step picker dialog's content: search actions and blocks, or paste a copied block. */
function StepPickerContent({ commands, insertLabel, onAdd, onPaste, close }: PickerProps & { close: () => void }) {
  const t = useTranslations('automationSteps.addStep')
  const searchId = useId()
  const title = insertLabel ? t('insertAt', { position: insertLabel }) : t('title')
  return (
    <ResponsiveDialogContent
      dialogClassName='max-w-full gap-4 sm:max-w-lg'
      drawerClassName='max-h-[92dvh]'
      initialFocus={() => document.getElementById(searchId)}
    >
      <ResponsiveDialogBody>
        <ResponsiveDialogTitle className='[overflow-wrap:anywhere]'>{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription className='sr-only'>{t('description')}</ResponsiveDialogDescription>
        <div className='grid min-w-0 gap-2'>
          <AutomationActionPicker
            id={searchId}
            aria-label={t('search')}
            commands={commands}
            includeBlocks
            inline
            value=''
            onChange={choice => {
              close()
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
              close()
              onPaste()
            }}
          >
            <IconClipboard
              aria-hidden
              className='size-4'
            />
            {insertLabel ? t('pasteAt', { position: insertLabel }) : t('paste')}
          </Button>
        </div>
      </ResponsiveDialogBody>
    </ResponsiveDialogContent>
  )
}

/** The picker opened from code, for a connection dropped on empty canvas. */
export function StepPickerDialog({
  open,
  onOpenChange,
  ...props
}: PickerProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <StepPickerContent
        {...props}
        close={() => onOpenChange(false)}
      />
    </ResponsiveDialog>
  )
}

/**
 * Opens the step picker from the canvas: `edge` is the round button on a connection, which inserts there and names
 * the spot in the dialog; `placeholder` stands in an empty branch and at the end of the workflow. `highlighted` marks
 * the spot a step dragged from the library would land.
 */
export function CanvasAddStep({
  variant,
  highlighted = false,
  ...props
}: PickerProps & { variant: 'edge' | 'placeholder'; highlighted?: boolean }) {
  const t = useTranslations('automationSteps.addStep')
  const [open, setOpen] = useState(false)
  const title = props.insertLabel ? t('insertAt', { position: props.insertLabel }) : t('title')
  const active = open || highlighted
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
    >
      <ResponsiveDialogTrigger asChild>
        {variant === 'edge' ? (
          <button
            type='button'
            aria-label={title}
            title={title}
            className={cn(
              'nopan nodrag relative flex size-6 touch-manipulation items-center justify-center rounded-full border border-surface-border bg-background text-foreground-muted opacity-0 transition-[opacity,color,background-color,border-color,scale] duration-150 ease-out',
              'after:absolute after:-inset-3 after:content-[""] hover:opacity-100 focus-visible:opacity-100 touch:opacity-100',
              'hover:border-primary/60 hover:bg-primary/10 hover:text-primary focus-visible:border-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95',
              active && 'scale-110 border-primary bg-primary/10 text-primary opacity-100'
            )}
          >
            <IconPlus
              aria-hidden
              className='size-3.5'
              strokeWidth={2.5}
            />
          </button>
        ) : (
          <button
            type='button'
            aria-label={title}
            title={title}
            className={cn(
              'nopan nodrag flex size-full items-center justify-center gap-1.5 rounded-control border border-dashed border-surface-border text-sm text-foreground-muted transition-colors duration-150 ease-out',
              'hover:border-primary/60 hover:bg-primary/10 hover:text-primary focus-visible:border-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active && 'border-primary bg-primary/10 text-primary'
            )}
          >
            <IconPlus
              aria-hidden
              className='size-4'
            />
            {t('title')}
          </button>
        )}
      </ResponsiveDialogTrigger>
      <StepPickerContent
        {...props}
        close={() => setOpen(false)}
      />
    </ResponsiveDialog>
  )
}
