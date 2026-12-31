'use client'

import { FormEvent, useState } from 'react'
import { IconLogout } from '@tabler/icons-react'
import { signIn, signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { AuthPanel } from '@/features/auth/components/auth-panel'
import { SetupStepper } from '@/features/auth/components/setup-steps'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  completeRequiredPasswordChangeAction,
  skipRequiredPasswordChangeAction
} from '@/server/users/actions/complete-required-password-change-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { authPageHref, loginPath } from '@/shared/model/auth-return-path'
import { pagePath } from '@/shared/navigation/path'
import type { Route } from 'next'

type RequiredPasswordChangeProps =
  | { loading: true }
  | {
      loading?: false
      displayName: string
      username: string
      passwordMinimumLength: number
      returnTo?: Route
      canSkip: boolean
      /** Whether it is the first step of the setup, which the initial administrator goes through once. */
      firstStep?: boolean
      navigate?: (path: Route) => void
    }

export const RequiredPasswordChangePageClient = (props: RequiredPasswordChangeProps) => {
  const t = useTranslations('auth.passwordChange')
  const failureText = useFailureText()
  const passwordMinimumLength =
    props.loading || props.passwordMinimumLength <= 1 ? undefined : props.passwordMinimumLength
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<{ at: 'current' | 'new' | 'confirm'; message: string } | null>(null)
  const errorAt = (at: 'current' | 'new' | 'confirm') => (error?.at === at ? error.message : undefined)
  const [pendingAction, setPendingAction] = useState<'update' | 'skip' | null>(null)

  /**
   * Loads the page anew. The router would keep the layout that this page shares with the console, and when that layout
   * sends the first administrator on to the usage setup, it does so again on every arrival there, without end.
   */
  const continueToConsole = () => {
    if (props.loading) return
    const { navigate = path => window.location.replace(path) } = props
    navigate(props.returnTo ?? pagePath('/machines'))
  }

  const skip = async () => {
    if (props.loading || !props.canSkip || pendingAction) return
    setError(null)
    setPendingAction('skip')
    try {
      unwrapActionResult(await skipRequiredPasswordChangeAction())
      continueToConsole()
    } catch (skipError) {
      failureText.toast(t('errorTitle'), skipError)
      setPendingAction(null)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (props.loading || pendingAction) return
    if (!currentPassword || !newPassword) {
      setError({ at: currentPassword ? 'new' : 'current', message: t('missingPasswords') })
      return
    }
    if (newPassword !== confirmPassword) {
      setError({ at: 'confirm', message: t('mismatch') })
      return
    }

    setError(null)
    setPendingAction('update')
    try {
      unwrapActionResult(await completeRequiredPasswordChangeAction({ currentPassword, newPassword }))
      const signInResult = await signIn('credentials', {
        username: props.username,
        password: newPassword,
        redirect: false
      })
      if (!signInResult?.ok) {
        await signOut({ callbackUrl: authPageHref(loginPath, props.returnTo), redirect: true })
        return
      }
      continueToConsole()
    } catch (submitError) {
      failureText.toast(t('errorTitle'), submitError)
      setPendingAction(null)
    }
  }

  const form = (
    <form
      className='grid gap-5'
      method='post'
      onSubmit={event => void submit(event)}
    >
      <FormField
        controlId='current-password'
        label={t('currentPassword')}
        error={errorAt('current')}
        layout='vertical'
      >
        <Input
          type='password'
          autoComplete='current-password'
          required
          value={currentPassword}
          onChange={event => setCurrentPassword(event.target.value)}
        />
      </FormField>
      <FormField
        controlId='new-password'
        label={t('newPassword')}
        error={errorAt('new')}
        layout='vertical'
        description={
          props.loading ? (
            <Skeleton
              as='span'
              className='inline-block h-3 w-32'
            />
          ) : (
            passwordMinimumLength && t('minimumLength', { count: passwordMinimumLength })
          )
        }
      >
        <Input
          type='password'
          autoComplete='new-password'
          required
          minLength={passwordMinimumLength}
          value={newPassword}
          onChange={event => setNewPassword(event.target.value)}
        />
      </FormField>
      <FormField
        controlId='confirm-password'
        label={t('confirmPassword')}
        error={errorAt('confirm')}
        layout='vertical'
      >
        <Input
          type='password'
          autoComplete='new-password'
          required
          minLength={passwordMinimumLength}
          value={confirmPassword}
          onChange={event => setConfirmPassword(event.target.value)}
        />
      </FormField>
      <div className='grid gap-2'>
        <MutationButton
          type='submit'
          size='lg'
          variant={props.loading ? 'secondary' : 'primary'}
          disabled={props.loading || pendingAction !== null}
          pending={pendingAction === 'update'}
          pendingLabel={t('submitPending')}
        >
          {t('submit')}
        </MutationButton>
        {!props.loading && props.canSkip && (
          <MutationButton
            type='button'
            variant='outline'
            disabled={pendingAction !== null}
            pending={pendingAction === 'skip'}
            pendingLabel={t('skipPending')}
            onClick={() => void skip()}
          >
            {t('skip')}
          </MutationButton>
        )}
        <Button
          type='button'
          variant='ghost'
          disabled={props.loading || pendingAction !== null}
          onClick={() => void signOut({ callbackUrl: pagePath('/login'), redirect: true })}
        >
          <IconLogout className='size-4' />
          {t('signOut')}
        </Button>
      </div>
    </form>
  )

  const panel = (
    <AuthPanel
      title={t('title')}
      description={
        props.loading ? (
          <Skeleton className='h-5 w-52 max-w-full' />
        ) : (
          t(props.canSkip ? 'promptSkippable' : 'promptRequired', { name: props.displayName })
        )
      }
    >
      {props.loading ? <FormLoadingBoundary>{form}</FormLoadingBoundary> : form}
    </AuthPanel>
  )
  if (props.loading || !props.firstStep) return panel
  return (
    <div className='grid min-w-0 gap-5'>
      <SetupStepper current='password' />
      {panel}
    </div>
  )
}
