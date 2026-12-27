'use client'

import { useRef, type ReactNode, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { PlainInput, SecretInput } from './credential-inputs'
import { QuestionDialog, QuestionHeading, type QuestionProps } from './question-dialog'
import { SaveSignInField, type SaveChoice } from './save-sign-in-field'
import type { RdpCredentials } from '@/shared/ui/console-player/console-screen-props'

export type SignInProps = QuestionProps & {
  title: string
  description: string
  /** Why the last sign-in was turned away. */
  refusal: string | null
  /** Omit it where the sign-in cannot be saved. */
  save?: SaveChoice
}

/** The user name that is filled in, unless the last attempt had another. */
export type KnownUsername = { username?: string }

/**
 * The form of every sign-in. Its fields have no names and hold no state, so nothing keeps what was typed, and it is
 * empty again once it is sent.
 */
export const SignInForm = ({
  title,
  description,
  refusal,
  save,
  onSubmit,
  children
}: Omit<SignInProps, keyof QuestionProps> & {
  /** Reads the fields, and returns what to do with them, or null while something is missing. */
  onSubmit: () => (() => void) | null
  children: ReactNode
}) => {
  const t = useTranslations('remoteScreen.signIn')
  return (
    <form
      className='grid gap-4'
      autoComplete='off'
      onSubmit={event => {
        event.preventDefault()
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
      {children}
      {save ? <SaveSignInField {...save} /> : null}
      <DialogActions submitLabel={t('connect')} />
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
