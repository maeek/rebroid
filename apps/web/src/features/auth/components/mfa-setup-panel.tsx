'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { beginMfaSetupAction, confirmMfaSetupAction } from '@/server/users/actions/mfa-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { AuthPanel } from './auth-panel'

/** `required` explains that the account policy requires setup before the console opens. */
export function MfaSetupPanel({ required = false }: { required?: boolean }) {
  const t = useTranslations('auth.mfaSetup')
  const failureText = useFailureText()
  const [mfaPassword, setMfaPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [mfaSecret, setMfaSecret] = useState<string | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [isUpdatingMfa, setIsUpdatingMfa] = useState(false)

  const beginMfaSetup = async () => {
    setIsUpdatingMfa(true)
    try {
      const setup = unwrapActionResult(await beginMfaSetupAction(mfaPassword))
      setMfaSecret(setup.secret)
      setMfaPassword('')
      setMfaCode('')
    } catch (error) {
      toast({ title: t('startFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setIsUpdatingMfa(false)
    }
  }

  const confirmMfaSetup = async () => {
    setIsUpdatingMfa(true)
    try {
      const result = unwrapActionResult(await confirmMfaSetupAction(mfaCode))
      setMfaSecret(null)
      setMfaCode('')
      setRecoveryCodes(result.recoveryCodes)
      toast({ title: t('enabled'), variant: 'success' })
    } catch (error) {
      toast({ title: t('enableFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setIsUpdatingMfa(false)
    }
  }

  if (recoveryCodes.length)
    return (
      <AuthPanel
        title={t('recovery.title')}
        description={t('recovery.description')}
      >
        <pre className='text-sm'>{recoveryCodes.join('\n')}</pre>
        <CopyButton
          value={recoveryCodes.join('\n')}
          label={t('recovery.copy')}
        />
        <Button onClick={() => window.location.replace(pagePath('/login'))}>{t('recovery.done')}</Button>
      </AuthPanel>
    )

  return (
    <AuthPanel
      title={t('title')}
      description={
        <>
          {required ? `${t('required')} ` : null}
          {mfaSecret ? t('addKey') : t('enterPassword')}
        </>
      }
    >
      <form
        className='grid gap-4'
        method='post'
        onSubmit={event => {
          event.preventDefault()
          if (!isUpdatingMfa) void (mfaSecret ? confirmMfaSetup() : beginMfaSetup())
        }}
      >
        {mfaSecret ? (
          <>
            <code className='break-all'>{mfaSecret}</code>
            <FormField
              layout='vertical'
              label={t('code')}
            >
              <Input
                required
                autoComplete='one-time-code'
                inputMode='numeric'
                value={mfaCode}
                onChange={event => setMfaCode(event.target.value)}
              />
            </FormField>
          </>
        ) : (
          <FormField
            layout='vertical'
            label={t('currentPassword')}
          >
            <Input
              required
              autoComplete='current-password'
              type='password'
              value={mfaPassword}
              onChange={event => setMfaPassword(event.target.value)}
            />
          </FormField>
        )}
        <MutationButton
          type='submit'
          pending={isUpdatingMfa}
          pendingLabel={mfaSecret ? t('verifyPending') : t('continuePending')}
          disabled={mfaSecret ? !mfaCode : !mfaPassword}
        >
          {mfaSecret ? t('verify') : t('continue')}
        </MutationButton>
        {required ? (
          <Button
            type='button'
            variant='ghost'
            disabled={isUpdatingMfa}
            onClick={() => void signOut({ callbackUrl: pagePath('/login'), redirect: true })}
          >
            {t('signOut')}
          </Button>
        ) : null}
      </form>
    </AuthPanel>
  )
}
