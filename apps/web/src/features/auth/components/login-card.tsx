'use client'

import { useEffect, useRef, useState } from 'react'
import { IconArrowLeft } from '@tabler/icons-react'
import { signIn } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { landingPath } from '@/lib/navigation/landing-path'
import { beginLoginAction } from '@/server/users/actions/begin-login-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { authPageHref, requiredPasswordChangePath, safeReturnPath } from '@/shared/model/auth-return-path'
import { AuthPanel } from './auth-panel'

export default function LoginCard({
  returnTo,
  navigate = path => window.location.assign(path)
}: {
  returnTo?: string
  navigate?: (path: string) => void
}) {
  const failureText = useFailureText()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const passwordInput = useRef<HTMLInputElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)
  const [mfaCode, setMfaCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [step, setStep] = useState<'credentials' | 'authenticator' | 'recovery'>('credentials')
  const [requiresPasswordChange, setRequiresPasswordChange] = useState(false)

  const verifying = step !== 'credentials'
  const recovering = step === 'recovery'
  const codeLabel = recovering ? 'Recovery code' : 'Authenticator code'

  const codeInstructions = recovering
    ? 'Enter one of your saved recovery codes.'
    : 'Enter the code from your authenticator app.'

  useEffect(() => {
    if (step !== 'credentials') codeInput.current?.focus()
  }, [step])

  const completeSignIn = async (authenticationCode: string | undefined, passwordChangeRequired: boolean) => {
    const result = await signIn('credentials', {
      username,
      password,
      mfaCode: authenticationCode,
      redirect: false
    })

    if (result?.error) {
      throw new Error(
        verifying ? `The ${codeLabel.toLowerCase()} is incorrect.` : 'The username or password is incorrect.'
      )
    }

    navigate(
      passwordChangeRequired
        ? authPageHref(requiredPasswordChangePath, returnTo)
        : (safeReturnPath(returnTo) ?? landingPath)
    )
  }

  const submitCredentials = async () => {
    if (!username || !password) {
      setError('Enter your username and password.')
      return
    }

    setIsSubmitting(true)
    setError(null)
    try {
      const result = unwrapActionResult(await beginLoginAction({ username, password }))
      if (result.mfaRequired) {
        setRequiresPasswordChange(result.passwordChangeRequired)
        setStep('authenticator')
        return
      }
      await completeSignIn(undefined, result.passwordChangeRequired)
    } catch (submitError) {
      setError(failureText.message(submitError, 'Login failed. Refresh the page and try again.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const submitMfaCode = async () => {
    if (!mfaCode.trim()) {
      setError(`Enter your ${codeLabel.toLowerCase()}.`)
      return
    }
    setIsSubmitting(true)
    setError(null)
    try {
      await completeSignIn(mfaCode, requiresPasswordChange)
    } catch (submitError) {
      setError(failureText.message(submitError, `Could not verify the ${codeLabel.toLowerCase()}.`))
    } finally {
      setIsSubmitting(false)
    }
  }

  const returnToCredentials = () => {
    setStep('credentials')
    setPassword('')
    setMfaCode('')
    setError(null)
  }

  return (
    <AuthPanel
      title={verifying ? 'Verify your identity' : 'Sign in'}
      description={verifying ? codeInstructions : 'Continue to your Rebroid workspace.'}
    >
      <form
        className='grid gap-5'
        noValidate
        onSubmit={event => {
          event.preventDefault()
          if (!isSubmitting) void (verifying ? submitMfaCode() : submitCredentials())
        }}
      >
        {step === 'credentials' ? (
          <>
            <FormField
              layout='vertical'
              label='Username'
            >
              <Input
                className='h-11'
                name='username'
                required
                autoComplete='username'
                onChange={event => setUsername(event.target.value)}
                value={username}
                onKeyDown={event => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  passwordInput.current?.focus()
                }}
              />
            </FormField>
            <FormField
              layout='vertical'
              label='Password'
            >
              <Input
                className='h-11'
                name='password'
                ref={passwordInput}
                type='password'
                required
                autoComplete='current-password'
                onChange={event => setPassword(event.target.value)}
                value={password}
              />
            </FormField>
          </>
        ) : (
          <FormField
            layout='vertical'
            label={codeLabel}
          >
            <Input
              className='h-11'
              ref={codeInput}
              key={step}
              name='mfa-code'
              required
              inputMode={recovering ? 'text' : 'numeric'}
              autoComplete={recovering ? 'off' : 'one-time-code'}
              autoCapitalize='none'
              spellCheck={false}
              value={mfaCode}
              onChange={event => setMfaCode(event.target.value)}
            />
          </FormField>
        )}
        {error ? (
          <Notice
            tone='danger'
            description={error}
            className='break-words'
          />
        ) : null}
        <div className='grid gap-2'>
          <MutationButton
            className='h-11'
            type='submit'
            pending={isSubmitting}
            pendingLabel={verifying ? 'Verifying…' : 'Signing in…'}
            size='lg'
          >
            {verifying ? 'Verify' : 'Sign in'}
          </MutationButton>
          {verifying && (
            <Button
              type='button'
              variant='link'
              disabled={isSubmitting}
              onClick={() => {
                setStep(recovering ? 'authenticator' : 'recovery')
                setMfaCode('')
                setError(null)
              }}
            >
              {recovering ? 'Use authenticator instead' : 'Use a recovery code'}
            </Button>
          )}
          {verifying ? (
            <Button
              type='button'
              variant='ghost'
              disabled={isSubmitting}
              onClick={returnToCredentials}
            >
              <IconArrowLeft className='size-4' />
              Use another account
            </Button>
          ) : null}
        </div>
      </form>
    </AuthPanel>
  )
}
