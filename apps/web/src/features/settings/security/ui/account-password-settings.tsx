'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { changeCurrentPasswordAction } from '@/server/users/actions/change-current-password-action'
import { unwrapActionResult } from '@/shared/actions/action-result'

export const AccountPasswordSettings = ({ loading = false }: { loading?: boolean }) => {
  const t = useTranslations('settingsSecurity.password')
  const failureText = useFailureText()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [isChangingPassword, setIsChangingPassword] = useState(false)
  const [mismatch, setMismatch] = useState(false)
  const disabled = loading || isChangingPassword

  const changePassword = async () => {
    if (newPassword !== confirmNewPassword) {
      setMismatch(true)
      return
    }

    setIsChangingPassword(true)
    try {
      unwrapActionResult(await changeCurrentPasswordAction({ currentPassword, newPassword }))
      toast({ title: t('changedTitle'), description: t('changedDescription'), variant: 'success' })
      await signOut({ callbackUrl: '/login', redirect: true })
    } catch (error) {
      toast({
        title: t('failed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsChangingPassword(false)
    }
  }

  return (
    <Section
      surface='plain'
      title={t('title')}
      description={t('description')}
    >
      <FormField
        label={t('current')}
        layout='vertical'
      >
        <Input
          type='password'
          autoComplete='current-password'
          disabled={disabled}
          value={currentPassword}
          onChange={event => setCurrentPassword(event.target.value)}
        />
      </FormField>
      <div className='grid min-w-0 gap-x-form-column gap-y-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'>
        <FormField
          label={t('new')}
          layout='vertical'
        >
          <Input
            type='password'
            autoComplete='new-password'
            disabled={disabled}
            value={newPassword}
            onChange={event => {
              setMismatch(false)
              setNewPassword(event.target.value)
            }}
          />
        </FormField>
        <FormField
          label={t('confirm')}
          layout='vertical'
          error={mismatch ? t('mismatch') : undefined}
        >
          <Input
            type='password'
            autoComplete='new-password'
            disabled={disabled}
            value={confirmNewPassword}
            aria-invalid={mismatch || undefined}
            onChange={event => {
              setMismatch(false)
              setConfirmNewPassword(event.target.value)
            }}
          />
        </FormField>
      </div>
      <MutationButton
        className='self-start'
        variant='secondary'
        pending={isChangingPassword}
        pendingLabel={t('pending')}
        disabled={loading || !currentPassword || !newPassword || !confirmNewPassword}
        onClick={() => void changePassword()}
      >
        {t('submit')}
      </MutationButton>
    </Section>
  )
}
