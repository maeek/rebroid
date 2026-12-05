'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { toast } from '@/hooks/use-toast'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { disableMfaAction } from '@/server/users/actions/mfa-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'

export const AccountMfaSettings = ({
  initialEnabled,
  loading = false
}: {
  initialEnabled: boolean
  loading?: boolean
}) => {
  const [mfaPassword, setMfaPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [isUpdatingMfa, setIsUpdatingMfa] = useState(false)

  const disableMfa = async () => {
    setIsUpdatingMfa(true)
    try {
      unwrapActionResult(await disableMfaAction({ currentPassword: mfaPassword, code: mfaCode }))
      toast({
        title: 'Multi-factor authentication disabled',
        description: 'Log in again to continue.',
        variant: 'success'
      })
      await signOut({ callbackUrl: '/login', redirect: true })
    } catch (error) {
      toast({ title: 'Could not disable MFA', description: getDisplayErrorMessage(error), variant: 'danger' })
    } finally {
      setIsUpdatingMfa(false)
    }
  }

  return (
    <Section
      surface='plain'
      title='Multi-factor authentication'
      description='Use an authenticator app. Each recovery code works once.'
    >
      {initialEnabled ? (
        <>
          <FormField
            label='Current password'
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
            label='Authentication or recovery code'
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
            pendingLabel='Disabling…'
            disabled={loading || !mfaPassword || !mfaCode}
            onClick={() => void disableMfa()}
          >
            Disable MFA
          </MutationButton>
        </>
      ) : (
        <Button
          className='self-start'
          variant='secondary'
          disabled={loading}
          asChild={!loading}
        >
          {loading ? 'Set up MFA' : <a href='/account/mfa-setup'>Set up MFA</a>}
        </Button>
      )}
    </Section>
  )
}
