'use client'

import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { PlainInput, SecretInput } from './credential-inputs'
import { QuestionDialog, QuestionHeading, type QuestionProps } from './question-dialog'
import { SaveSignInField, type SaveChoice } from './save-sign-in-field'
import { newSignIn, SavedSignInField, type SavedChoice } from './saved-sign-in-field'
import type { RdpCredentials } from '@/shared/ui/console-player/console-screen-props'

export type SignInProps = QuestionProps & {
  title: string
  description: string
  /** Why the last sign-in was turned away. */
  refusal: string | null
  /** Omit it where the sign-in cannot be saved. */
  save?: SaveChoice
  /** Omit it where no saved sign-in can be used. */
  saved?: SavedChoice
}

/** The user name that is filled in, unless the last attempt had another. */
export type KnownUsername = { username?: string }

/**
 * The form of every sign-in: a choice of the saved ones that fit, or fields to type one. The fields have no names and
 * hold no state, so nothing keeps what was typed, and they are empty again once it is sent.
 */
export const SignInForm = ({
  title,
  description,
  refusal,
  save,
  saved,
  notice,
  onSubmit,
  children
}: Omit<SignInProps, keyof QuestionProps> & {
  /** What the person has to know before they sign in, in whatever way. */
  notice?: ReactNode
  /** Reads the fields, and returns what to do with them, or null while something is missing. */
  onSubmit: () => (() => void) | null
  children: ReactNode
}) => {
  const t = useTranslations('remoteScreen.signIn')
  const [picked, setPicked] = useState<string | null>(null)
  const [pending, setPending] = useState<'use' | 'forget' | null>(null)
  const wanted = picked ?? saved?.first
  const chosen = saved?.signIns.find(({ id }) => id === wanted)?.id ?? null
  const apply = async (signInId: string | null) => {
    setPending(signInId === null ? 'forget' : 'use')
    await saved?.onUse(signInId)
    setPending(null)
    setPicked(null)
  }
  return (
    <form
      className='grid gap-4'
      autoComplete='off'
      // The list of saved ones can still arrive, and must not take the fields away from someone who types.
      onInput={() => setPicked(current => current ?? newSignIn)}
      onSubmit={event => {
        event.preventDefault()
        if (pending) return
        if (chosen !== null) {
          void apply(chosen)
          return
        }
        const send = onSubmit()
        if (!send) return
        // The dialog stays in the document while it closes.
        event.currentTarget.reset()
        send()
      }}
    >
      <QuestionHeading
        title={title}
        description={description}
      />
      {refusal ? (
        <Notice
          tone='danger'
          description={refusal}
        />
      ) : null}
      {notice}
      {saved?.signIns.length ? (
        <SavedSignInField
          signIns={saved.signIns}
          value={chosen ?? newSignIn}
          disabled={pending !== null}
          onValueChange={setPicked}
        />
      ) : null}
      {chosen === null ? (
        <>
          {children}
          {save ? <SaveSignInField {...save} /> : null}
        </>
      ) : null}
      <DialogActions
        submitLabel={t('connect')}
        pending={pending === 'use'}
        disabled={pending !== null}
        leading={
          saved && saved.used !== null ? (
            <Button
              type='button'
              variant='ghost'
              className='sm:mr-auto'
              disabled={pending !== null}
              onClick={() => void apply(null)}
            >
              {t('forget')}
            </Button>
          ) : null
        }
      />
    </form>
  )
}

export const valueOf = (input: RefObject<HTMLInputElement | null>) => input.current?.value ?? ''

/** Asks for an account of the computer, for Remote Desktop. */
export const SignInDialog = ({
  domainHint,
  onSignIn,
  open,
  onOpenChange,
  ...form
}: SignInProps &
  KnownUsername & {
    domainHint: string
    onSignIn: (credentials: RdpCredentials) => void
  }) => (
  <QuestionDialog
    open={open}
    onOpenChange={onOpenChange}
  >
    <AccountForm
      {...form}
      domainHint={domainHint}
      onSignIn={onSignIn}
    />
  </QuestionDialog>
)

const AccountForm = ({
  domainHint,
  username: knownUsername,
  onSignIn,
  ...form
}: Omit<SignInProps, keyof QuestionProps> &
  KnownUsername & {
    domainHint: string
    onSignIn: (credentials: RdpCredentials) => void
  }) => {
  const t = useTranslations('remoteScreen.signIn')
  const username = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const domain = useRef<HTMLInputElement>(null)
  return (
    <SignInForm
      {...form}
      onSubmit={() => {
        const credentials = {
          username: valueOf(username).trim(),
          password: valueOf(password),
          domain: valueOf(domain).trim() || undefined
        }
        return () => onSignIn(credentials)
      }}
    >
      <FormField
        layout='vertical'
        label={t('username')}
      >
        <PlainInput
          ref={username}
          defaultValue={knownUsername}
          required
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('password')}
      >
        <SecretInput
          ref={password}
          // An empty one cannot be saved.
          required={form.save?.checked}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('domain')}
        description={domainHint}
      >
        <PlainInput ref={domain} />
      </FormField>
    </SignInForm>
  )
}
