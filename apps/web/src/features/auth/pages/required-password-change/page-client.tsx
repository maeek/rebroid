'use client'

import { FormEvent, useState, type ReactNode } from 'react'
import { IconLogout } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { signIn, signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { AuthPanel } from '@/features/auth/components/auth-panel'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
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
      /** Restore from backup, offered to the initial administrator of an empty instance. */
      restore?: ReactNode
    }

export const RequiredPasswordChangePageClient = (props: RequiredPasswordChangeProps) => {
  const t = useTranslations('auth.passwordChange')
  const failureText = useFailureText()
  const router = useRouter()
  const passwordMinimumLength =
    props.loading || props.passwordMinimumLength <= 1 ? undefined : props.passwordMinimumLength
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<'update' | 'skip' | null>(null)

  const continueToConsole = () => {
    if (props.loading) return
    router.replace(props.returnTo ?? pagePath('/machines'))
    router.refresh()
  }

  const skip = async () => {
    if (props.loading || !props.canSkip || pendingAction) return
    setError(null)
    setPendingAction('skip')
    try {
      unwrapActionResult(await skipRequiredPasswordChangeAction())
      continueToConsole()
    } catch (skipError) {
      setError(failureText.message(skipError))
    } finally {
      setPendingAction(null)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (props.loading || pendingAction) return
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError(t('missingPasswords'))
      return
    }
    if (newPassword !== confirmPassword) {
      setError(t('mismatch'))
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
      toast({ title: t('updated'), variant: 'success' })
      continueToConsole()
    } catch (submitError) {
      setError(failureText.message(submitError))
    } finally {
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
      {error ? (
        <Notice
          tone='danger'
          title={t('errorTitle')}
          description={error}
        />
      ) : null}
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

  return (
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
      {props.loading ? null : props.restore}
    </AuthPanel>
  )
}
