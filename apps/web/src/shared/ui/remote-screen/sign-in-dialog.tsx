'use client'

import { useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { QuestionDialog, QuestionHeading, type QuestionProps } from './question-dialog'
import type { RdpCredentials } from '@/shared/ui/console-player/console-screen-props'

export type SignInProps = QuestionProps & {
  title: string
  description: string
  /** Why the last sign-in was turned away. */
  refusal: string | null
}

/**
 * The form of every sign-in. Its fields have no names and hold no state, so nothing keeps what was typed, and it is
 * empty again once it is sent.
 */
export const SignInForm = ({
  title,
  description,
  refusal,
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
      <DialogActions submitLabel={t('connect')} />
    </form>
  )
}

/** A field for something that is no secret. */
export const PlainInput = (props: ComponentProps<'input'>) => (
  <Input
    autoComplete='off'
    autoCapitalize='off'
    autoCorrect='off'
    spellCheck={false}
    {...props}
  />
)

export const SecretInput = (props: ComponentProps<'input'>) => (
  <Input
    type='password'
    // Browsers fill in the account of Rebroid itself for `off`.
    autoComplete='new-password'
    {...props}
  />
)

export const valueOf = (input: RefObject<HTMLInputElement | null>) => input.current?.value ?? ''

/** Asks for an account of the computer, for Remote Desktop. */
export const SignInDialog = ({
  domainHint,
  onSignIn,
  open,
  onOpenChange,
  ...form
}: SignInProps & {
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
  onSignIn,
  ...form
}: Omit<SignInProps, keyof QuestionProps> & {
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
          required
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('password')}
      >
        <SecretInput ref={password} />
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
