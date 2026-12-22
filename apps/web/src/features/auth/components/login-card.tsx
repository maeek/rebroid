'use client'

import { useEffect, useRef, useState } from 'react'
import { IconArrowLeft } from '@tabler/icons-react'
import { signIn } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { beginLoginAction } from '@/server/users/actions/begin-login-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { authPageHref, requiredPasswordChangePath, safeReturnPath } from '@/shared/model/auth-return-path'
import { pagePath } from '@/shared/navigation/path'
import { AuthPanel } from './auth-panel'

export default function LoginCard({
  returnTo,
  navigate = path => window.location.assign(path)
}: {
  returnTo?: string
  navigate?: (path: string) => void
}) {
  const t = useTranslations('auth.login')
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
  const codeKind = recovering ? 'recovery' : 'authenticator'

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
      throw new Error(verifying ? t(`code.${codeKind}.incorrect`) : t('incorrectCredentials'))
    }

    navigate(
      passwordChangeRequired
        ? authPageHref(requiredPasswordChangePath, returnTo)
        : (safeReturnPath(returnTo) ?? pagePath('/machines'))
    )
  }

  const submitCredentials = async () => {
    if (!username || !password) {
      setError(t('missingCredentials'))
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
      setError(failureText.message(submitError, t('failed')))
    } finally {
      setIsSubmitting(false)
    }
  }

  const submitMfaCode = async () => {
    if (!mfaCode.trim()) {
      setError(t(`code.${codeKind}.missing`))
      return
    }
    setIsSubmitting(true)
    setError(null)
    try {
      await completeSignIn(mfaCode, requiresPasswordChange)
    } catch (submitError) {
      setError(failureText.message(submitError, t(`code.${codeKind}.failed`)))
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
      title={verifying ? t('verifyTitle') : t('title')}
      description={verifying ? t(`code.${codeKind}.instructions`) : t('description')}
    >
      <form
        className='grid gap-5'
        method='post'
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
              label={t('username')}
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
              label={t('password')}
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
            label={t(`code.${codeKind}.label`)}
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
            pendingLabel={verifying ? t('verifyPending') : t('submitPending')}
            size='lg'
          >
            {verifying ? t('verify') : t('submit')}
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
              {recovering ? t('useAuthenticator') : t('useRecoveryCode')}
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
              {t('useAnotherAccount')}
            </Button>
          ) : null}
        </div>
      </form>
    </AuthPanel>
  )
}
