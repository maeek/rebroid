'use client'

import type { ReactNode } from 'react'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'

const DialogBody = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/** The frame every storage form shares: a title, the fields, a failure and Cancel/submit. */
export const StorageDialog = ({
  open,
  onOpenChange,
  onClosed,
  title,
  description,
  submitLabel,
  pendingLabel,
  pending,
  error,
  wide = false,
  onSubmit,
  children
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Resets the form once the dialog has closed. */
  onClosed?: () => void
  title: ReactNode
  description?: ReactNode
  submitLabel: ReactNode
  pendingLabel: ReactNode
  pending: boolean
  error?: string
  wide?: boolean
  onSubmit: () => void
  children: ReactNode
}) => (
  <ResponsiveDialog
    open={open}
    onOpenChange={next => {
      if (!pending) onOpenChange(next)
    }}
    onOpenChangeComplete={next => {
      if (!next) onClosed?.()
    }}
  >
    <ResponsiveDialogContent
      dialogClassName={wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}
      drawerClassName='max-h-[92dvh]'
    >
      <DialogBody>
        <DialogHeader>
          <ResponsiveDialogTitle className='pe-8'>{title}</ResponsiveDialogTitle>
          {description ? <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription> : null}
        </DialogHeader>
        <form
          noValidate
          className='grid min-w-0 gap-4'
          onSubmit={event => {
            event.preventDefault()
            if (!pending) onSubmit()
          }}
        >
          <fieldset
            disabled={pending}
            className='grid min-w-0 gap-4'
          >
            {children}
            {error ? <Notice tone='danger'>{error}</Notice> : null}
            <DialogActions
              onCancel={() => onOpenChange(false)}
              submitLabel={submitLabel}
              pending={pending}
              pendingLabel={pendingLabel}
            />
          </fieldset>
        </form>
      </DialogBody>
    </ResponsiveDialogContent>
  </ResponsiveDialog>
)
