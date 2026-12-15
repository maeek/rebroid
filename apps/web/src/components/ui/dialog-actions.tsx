'use client'

import type { ReactNode, Ref } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogClose, DialogFooter } from '@/components/ui/dialog'
import { MutationButton } from '@/components/ui/mutation-button'

type DialogActionsProps = {
  className?: string
  /** Rendered before the cancel button, e.g. a Back, Remove or Retry action. */
  leading?: ReactNode
  cancelLabel?: ReactNode
  cancelVariant?: 'secondary' | 'ghost' | 'outline'
  cancelClassName?: string
  cancelRef?: Ref<HTMLButtonElement>
  /** Defaults to `pending`. */
  cancelDisabled?: boolean
  /** Without a handler the cancel button closes the dialog through DialogClose. */
  onCancel?: () => void
  /** Without a label the footer shows only the cancel button and `leading`. */
  submitLabel?: ReactNode
  /** Defaults to `button` when `onSubmit` is given, otherwise `submit`. */
  submitType?: 'submit' | 'button'
  submitVariant?: 'primary' | 'danger'
  submitClassName?: string
  /** Submits a form outside the footer. */
  form?: string
  disabled?: boolean
  /** Without a pending state the submit action is a plain button rather than a MutationButton. */
  pending?: boolean
  pendingLabel?: ReactNode
  onSubmit?: () => void
}

/** The standard dialog footer: a cancel button and the dialog's submit action. */
export const DialogActions = ({
  className,
  leading,
  cancelLabel,
  cancelVariant = 'secondary',
  cancelClassName,
  cancelRef,
  cancelDisabled,
  onCancel,
  submitLabel,
  submitType,
  submitVariant,
  submitClassName,
  form,
  disabled,
  pending,
  pendingLabel,
  onSubmit
}: DialogActionsProps) => {
  const t = useTranslations('ui')
  const cancel = (
    <Button
      ref={cancelRef}
      type='button'
      variant={cancelVariant}
      className={cancelClassName}
      disabled={cancelDisabled ?? pending}
      onClick={onCancel}
    >
      {cancelLabel ?? t('dialog.cancel')}
    </Button>
  )
  const submitProps = {
    type: submitType ?? (onSubmit ? 'button' : 'submit'),
    form,
    variant: submitVariant,
    className: submitClassName,
    disabled,
    onClick: onSubmit
  } as const
  let submit: ReactNode = null
  if (submitLabel !== undefined && pending !== undefined)
    submit = (
      <MutationButton
        {...submitProps}
        pending={pending}
        pendingLabel={pendingLabel}
      >
        {submitLabel}
      </MutationButton>
    )
  else if (submitLabel !== undefined) submit = <Button {...submitProps}>{submitLabel}</Button>

  return (
    <DialogFooter className={className}>
      {leading}
      {onCancel ? cancel : <DialogClose asChild>{cancel}</DialogClose>}
      {submit}
    </DialogFooter>
  )
}
