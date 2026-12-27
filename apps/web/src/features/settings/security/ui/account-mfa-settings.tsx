'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { disableMfaAction } from '@/server/users/actions/mfa-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { SettingsBlock, SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'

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
  const [mfaPassword, setMfaPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const { run, pending: isUpdatingMfa } = useAction()

  const disableMfa = () =>
    run(
      async () => {
        unwrapActionResult(await disableMfaAction({ currentPassword: mfaPassword, code: mfaCode }))
        toast({
          title: t('disabledTitle'),
          description: t('disabledDescription'),
          variant: 'success'
        })
        await signOut({ callbackUrl: pagePath('/login'), redirect: true })
      },
      { failed: t('disableFailed') }
    )

  let status = t('status.off')
  if (initialEnabled) status = required ? t('requiredNotice') : t('status.on')

  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      <SettingsItem
        title={t('status.title')}
        description={status}
      >
        {initialEnabled ? null : (
          <Button
            variant='secondary'
            disabled={loading}
            asChild={!loading}
          >
            {loading ? t('setUp') : <a href={pagePath('/setup/mfa')}>{t('setUp')}</a>}
          </Button>
        )}
      </SettingsItem>
      {initialEnabled && !required ? (
        <>
          <SettingsField
            label={t('currentPassword')}
            wide
          >
            <Input
              type='password'
              className='w-full'
              disabled={loading || isUpdatingMfa}
              autoComplete='current-password'
              value={mfaPassword}
              onChange={event => setMfaPassword(event.target.value)}
            />
          </SettingsField>
          <SettingsField
            label={t('code')}
            wide
          >
            <Input
              className='w-full'
              autoComplete='one-time-code'
              disabled={loading || isUpdatingMfa}
              value={mfaCode}
              onChange={event => setMfaCode(event.target.value)}
            />
          </SettingsField>
          <SettingsBlock className='flex justify-end'>
            <MutationButton
              variant='danger-ghost'
              pending={isUpdatingMfa}
              pendingLabel={t('disabling')}
              disabled={loading || !mfaPassword || !mfaCode}
              onClick={() => void disableMfa()}
            >
              {t('disable')}
            </MutationButton>
          </SettingsBlock>
        </>
      ) : null}
    </SettingsSection>
  )
}
