'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { beginMfaSetupAction, confirmMfaSetupAction } from '@/server/users/actions/mfa-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { AuthPanel } from './auth-panel'

/** `required` explains that the account policy requires setup before the console opens. */
export function MfaSetupPanel({ required = false }: { required?: boolean }) {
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
      toast({ title: 'Could not start MFA setup', ...failureText.toastFields(error), variant: 'danger' })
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
      toast({ title: 'Multi-factor authentication enabled', variant: 'success' })
    } catch (error) {
      toast({ title: 'Could not enable MFA', ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setIsUpdatingMfa(false)
    }
  }

  if (recoveryCodes.length)
    return (
      <AuthPanel
        title='Save your recovery codes'
        description='Keep these codes somewhere safe before signing in again. Each code works once.'
      >
        <pre className='text-sm'>{recoveryCodes.join('\n')}</pre>
        <CopyButton
          value={recoveryCodes.join('\n')}
          label='Copy recovery codes'
        />
        <Button onClick={() => window.location.replace('/login')}>I saved my codes. Sign in again</Button>
      </AuthPanel>
    )

  return (
    <AuthPanel
      title='Set up multi-factor authentication'
      description={
        <>
          {required ? 'Your administrator requires multi-factor authentication before you continue. ' : null}
          {mfaSecret
            ? 'Add this key to your authenticator app, then enter its six-digit code.'
            : 'Enter your current password to connect an authenticator app.'}
        </>
      }
    >
      <form
        className='grid gap-4'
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
              label='Authentication code'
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
            label='Current password'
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
          pendingLabel={mfaSecret ? 'Verifying…' : 'Starting setup…'}
          disabled={mfaSecret ? !mfaCode : !mfaPassword}
        >
          {mfaSecret ? 'Verify and enable' : 'Continue'}
        </MutationButton>
        {required ? (
          <Button
            type='button'
            variant='ghost'
            disabled={isUpdatingMfa}
            onClick={() => void signOut({ callbackUrl: '/login', redirect: true })}
          >
            Sign out
          </Button>
        ) : null}
      </form>
    </AuthPanel>
  )
}
