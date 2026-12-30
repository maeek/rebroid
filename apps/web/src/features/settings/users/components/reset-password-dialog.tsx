'use client'

import { useState, type ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { useAction } from '@/hooks/use-action'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { toast } from '@/hooks/use-toast'
import { updateUserAction } from '@/server/users/actions/update-user-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { NewPasswordField } from './new-password-field'
import { useRefusal } from './use-refused-fields'
import type { PublicUser, UserListEntry } from '@/shared/contracts/auth-user'

type ResetPasswordProps = {
  user: Pick<UserListEntry, 'id' | 'name' | 'username'>
  /** The account of the person who resets it, who is signed out as well. */
  own: boolean
  minimumLength: number
  onReset: (user: PublicUser) => void
}

const ResetPasswordForm = ({ user, own, minimumLength, onReset }: ResetPasswordProps) => {
  const t = useTranslations('settingsUsers.resetPassword')
  const refusal = useRefusal()
  const [password, setPassword] = useState('')
  const { run, pending, failure, clearFailure } = useAction()
  const refused = refusal(failure?.details).password
  const reset = () =>
    run(async () => {
      const saved = unwrapActionResult(await updateUserAction(user.id, { password }))
      toast({ title: t('done'), variant: 'success' })
      onReset(saved)
    })
  return (
    <DialogForm
      onSubmit={() => void reset()}
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={pending}
      submitDisabled={!password}
      failure={refused ? null : failure}
      failed={failure !== null}
      failureTitle={t('failed')}
    >
      <NewPasswordField
        label={t('password')}
        description={t('passwordHint')}
        error={refused}
        value={password}
        minimumLength={minimumLength}
        onChange={next => {
          clearFailure()
          setPassword(next)
        }}
      />
      {own ? <p className='text-sm text-warning'>{t('own')}</p> : null}
    </DialogForm>
  )
}

/** Sets a new password for an account. It takes effect at once and signs the account out everywhere. */
export const ResetPasswordDialog = ({
  user,
  currentUserId,
  onClose,
  finalFocus,
  ...form
}: Pick<ResetPasswordProps, 'minimumLength' | 'onReset'> & {
  /** Whose password it is. The dialog is open while there is one. */
  user: ResetPasswordProps['user'] | null
  currentUserId?: string
  onClose: () => void
  finalFocus?: ComponentProps<typeof FormDialog>['finalFocus']
}) => {
  const t = useTranslations('settingsUsers.resetPassword')
  const { payload: shown, onOpenChangeComplete } = useDialogPayload(user)
  return (
    <FormDialog
      open={user !== null}
      onOpenChange={open => {
        if (!open) onClose()
      }}
      onClosed={() => onOpenChangeComplete(false)}
      finalFocus={finalFocus}
      title={t('title', { name: shown?.name || shown?.username || '' })}
      description={t('description')}
    >
      {shown ? (
        <ResetPasswordForm
          {...form}
          user={shown}
          own={shown.id === currentUserId}
        />
      ) : null}
    </FormDialog>
  )
}
