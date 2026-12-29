'use client'

import { createContext, useCallback, useContext, useEffect, useRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import type { ActionFailure } from '@/hooks/use-action'

const HoldOpenContext = createContext<(hold: boolean) => void>(() => undefined)

const widths = {
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-xl',
  '2xl': 'sm:max-w-2xl',
  // For a form in columns.
  '5xl': 'sm:max-w-5xl',
  '7xl': 'sm:max-w-7xl'
}

/**
 * The frame of a dialog with one form: the title and the `DialogForm` in it, as a dialog or, on phones, a drawer.
 * It stays open while the form is pending. What it holds is mounted only while it shows, so a component that keeps
 * the fields and renders the `DialogForm` starts afresh each time the dialog opens.
 */
export const FormDialog = ({
  open,
  onOpenChange,
  onClosed,
  title,
  description,
  size = 'lg',
  editor = false,
  initialFocus,
  finalFocus,
  children
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Once the dialog has gone from the screen, to reset fields that are kept outside it. */
  onClosed?: () => void
  title: ReactNode
  description?: ReactNode
  size?: keyof typeof widths
  /** Lays the fields out as in an editor. */
  editor?: boolean
  initialFocus?: ComponentProps<typeof ResponsiveDialogContent>['initialFocus']
  finalFocus?: ComponentProps<typeof ResponsiveDialogContent>['finalFocus']
  children: ReactNode
}) => {
  const held = useRef(false)
  const holdOpen = useCallback((hold: boolean) => {
    held.current = hold
  }, [])
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!held.current) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) onClosed?.()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName={widths[size]}
        drawerClassName='max-h-[92dvh]'
        initialFocus={initialFocus}
        finalFocus={finalFocus}
        data-editor-dialog={editor ? '' : undefined}
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
            {description ? <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription> : null}
          </DialogHeader>
          <HoldOpenContext.Provider value={holdOpen}>{children}</HoldOpenContext.Provider>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

/**
 * The form of a `FormDialog`: the fields, why the last try failed, then Cancel and the submit button. While it is
 * pending the fields are disabled and the dialog does not close.
 */
export const DialogForm = ({
  onSubmit,
  submitLabel,
  pendingLabel,
  pending = false,
  submitDisabled,
  submitVariant,
  cancelLabel,
  leading,
  failure,
  failed = !!failure,
  failureTitle,
  browserValidation = false,
  children
}: {
  onSubmit: () => void
  submitLabel: ReactNode
  pendingLabel?: ReactNode
  pending?: boolean
  submitDisabled?: boolean
  submitVariant?: 'primary' | 'danger'
  cancelLabel?: ReactNode
  /** Before the cancel button, such as a Remove action. */
  leading?: ReactNode
  /** What `useAction` kept. When a field shows it, pass `failed` instead. */
  failure?: Pick<ActionFailure, 'message'> | null
  failed?: boolean
  /** What did not work, above the reason. */
  failureTitle?: ReactNode
  /** Lets the browser check the fields before it submits, for forms that show no errors of their own. */
  browserValidation?: boolean
  children?: ReactNode
}) => {
  const holdOpen = useContext(HoldOpenContext)
  const submittedFrom = useRef<Element | null>(null)

  useEffect(() => {
    holdOpen(pending)
    return () => holdOpen(false)
  }, [holdOpen, pending])

  // A disabled field loses the focus, so a person who pressed Enter in it gets it back to try again.
  useEffect(() => {
    if (pending || !failed) return
    const field = submittedFrom.current
    if (field instanceof HTMLElement && document.activeElement === document.body) field.focus()
  }, [pending, failed])

  return (
    <form
      noValidate={!browserValidation}
      className='grid min-w-0 gap-4'
      onSubmit={event => {
        event.preventDefault()
        // A dialog opened from inside another form must not submit that form too.
        event.stopPropagation()
        if (pending) return
        submittedFrom.current = document.activeElement
        onSubmit()
      }}
    >
      {children ? (
        // Only disables what is in it: as a group without a name it would say nothing to a screen reader.
        <fieldset
          role='presentation'
          disabled={pending}
          className='grid min-w-0 gap-4'
        >
          {children}
        </fieldset>
      ) : null}
      {failure ? (
        <Notice
          tone='danger'
          title={failureTitle ?? failure.message}
          description={failureTitle ? failure.message : undefined}
        />
      ) : null}
      <DialogActions
        leading={leading}
        cancelLabel={cancelLabel}
        submitLabel={submitLabel}
        submitVariant={submitVariant}
        disabled={submitDisabled}
        pending={pending}
        pendingLabel={pendingLabel}
      />
    </form>
  )
}
