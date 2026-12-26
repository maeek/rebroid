'use client'

import { useRef } from 'react'
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SecretInput } from './credential-inputs'
import { QuestionDialog, type QuestionProps } from './question-dialog'
import { SignInForm, valueOf, type SignInProps } from './sign-in-dialog'
import type { SocketCredentials } from './sign-in-exchange'

type VncSignInProps = { onSignIn: (credentials: SocketCredentials) => void }

/** Asks for the password of a VNC server, which knows no user names. */
export const VncSignInDialog = ({ open, onOpenChange, ...form }: SignInProps & VncSignInProps) => (
  <QuestionDialog
    open={open}
    onOpenChange={onOpenChange}
  >
    <PasswordForm {...form} />
  </QuestionDialog>
)

const PasswordForm = ({ onSignIn, ...form }: Omit<SignInProps, keyof QuestionProps> & VncSignInProps) => {
  const t = useTranslations('remoteScreen.signIn')
  const password = useRef<HTMLInputElement>(null)
  return (
    <SignInForm
      {...form}
      onSubmit={() => {
        const credentials = { password: valueOf(password) }
        return () => onSignIn(credentials)
      }}
    >
      <FormField
        layout='vertical'
        label={t('password')}
        description={t('vncPasswordHint')}
      >
        <SecretInput
          ref={password}
          required
          maxLength={remoteDesktopLimits.password}
        />
      </FormField>
    </SignInForm>
  )
}
