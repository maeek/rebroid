'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { disableMfaAction } from '@/server/users/actions/mfa-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'

export const AccountMfaSettings = ({
  initialEnabled,
  required = false,
  loading = false
}: {
  initialEnabled: boolean
  /** The account policy requires MFA, so it cannot be turned off. */
  required?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('settingsSecurity.mfa')
  const failureText = useFailureText()
  const [mfaPassword, setMfaPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [isUpdatingMfa, setIsUpdatingMfa] = useState(false)

  const disableMfa = async () => {
    setIsUpdatingMfa(true)
    try {
      unwrapActionResult(await disableMfaAction({ currentPassword: mfaPassword, code: mfaCode }))
      toast({
        title: t('disabledTitle'),
        description: t('disabledDescription'),
        variant: 'success'
      })
      await signOut({ callbackUrl: '/login', redirect: true })
    } catch (error) {
      toast({ title: t('disableFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setIsUpdatingMfa(false)
    }
  }

  return (
    <Section
      surface='plain'
      title={t('title')}
      description={t('description')}
    >
      {initialEnabled && required ? <p className='text-sm text-foreground-muted'>{t('requiredNotice')}</p> : null}
      {initialEnabled && !required ? (
        <>
          <FormField
            label={t('currentPassword')}
            layout='vertical'
          >
            <Input
              type='password'
              disabled={loading || isUpdatingMfa}
              autoComplete='current-password'
              value={mfaPassword}
              onChange={event => setMfaPassword(event.target.value)}
            />
          </FormField>
          <FormField
            label={t('code')}
            layout='vertical'
          >
            <Input
              autoComplete='one-time-code'
              disabled={loading || isUpdatingMfa}
              value={mfaCode}
              onChange={event => setMfaCode(event.target.value)}
            />
          </FormField>
          <MutationButton
            className='self-start'
            variant='secondary'
            pending={isUpdatingMfa}
            pendingLabel={t('disabling')}
            disabled={loading || !mfaPassword || !mfaCode}
            onClick={() => void disableMfa()}
          >
            {t('disable')}
          </MutationButton>
        </>
      ) : null}
      {initialEnabled ? null : (
        <Button
          className='self-start'
          variant='secondary'
          disabled={loading}
          asChild={!loading}
        >
          {loading ? t('setUp') : <a href='/account/mfa-setup'>{t('setUp')}</a>}
        </Button>
      )}
    </Section>
  )
}
