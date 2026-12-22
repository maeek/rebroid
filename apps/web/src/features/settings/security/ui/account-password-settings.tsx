'use client'

import { useState } from 'react'
import { IconLock } from '@tabler/icons-react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { changeCurrentPasswordAction } from '@/server/users/actions/change-current-password-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { SettingsBlock, SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'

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
      await signOut({ callbackUrl: pagePath('/login'), redirect: true })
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
    <SettingsSection
      icon={<IconLock />}
      title={t('title')}
      description={t('description')}
    >
      <SettingsField
        label={t('current')}
        wide
      >
        <Input
          type='password'
          className='w-full'
          autoComplete='current-password'
          disabled={disabled}
          value={currentPassword}
          onChange={event => setCurrentPassword(event.target.value)}
        />
      </SettingsField>
      <SettingsField
        label={t('new')}
        wide
      >
        <Input
          type='password'
          className='w-full'
          autoComplete='new-password'
          disabled={disabled}
          value={newPassword}
          onChange={event => {
            setMismatch(false)
            setNewPassword(event.target.value)
          }}
        />
      </SettingsField>
      <SettingsField
        label={t('confirm')}
        error={mismatch ? t('mismatch') : undefined}
        wide
      >
        <Input
          type='password'
          className='w-full'
          autoComplete='new-password'
          disabled={disabled}
          value={confirmNewPassword}
          aria-invalid={mismatch || undefined}
          onChange={event => {
            setMismatch(false)
            setConfirmNewPassword(event.target.value)
          }}
        />
      </SettingsField>
      <SettingsBlock className='flex justify-end'>
        <MutationButton
          variant='secondary'
          pending={isChangingPassword}
          pendingLabel={t('pending')}
          disabled={loading || !currentPassword || !newPassword || !confirmNewPassword}
          onClick={() => void changePassword()}
        >
          {t('submit')}
        </MutationButton>
      </SettingsBlock>
    </SettingsSection>
  )
}
