'use client'

import { useRef } from 'react'
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { SecretInput } from './credential-inputs'
import { QuestionDialog, type QuestionProps } from './question-dialog'
import { SignInForm, valueOf } from './sign-in-dialog'

/** `wrong` says that the last one did not open the key, and `number` tells one question from the next. */
export type PassphraseQuestion = { number: number; wrong: boolean }

type PassphraseProps = { title: string; onAnswer: (passphrase: string) => void }

/** Asks for the passphrase of a saved private key, which is used for this connection and not saved. */
export const PassphraseDialog = ({
  asked,
  title,
  onAnswer,
  ...question
}: QuestionProps & PassphraseProps & { asked: PassphraseQuestion | null }) => {
  const { payload, onOpenChangeComplete } = useDialogPayload(asked)
  return (
    <QuestionDialog
      {...question}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      {payload ? (
        <PassphraseForm
          key={payload.number}
          title={title}
          wrong={payload.wrong}
          onAnswer={onAnswer}
        />
      ) : null}
    </QuestionDialog>
  )
}

const PassphraseForm = ({ title, wrong, onAnswer }: PassphraseProps & { wrong: boolean }) => {
  const t = useTranslations('remoteScreen.signIn')
  const passphrase = useRef<HTMLInputElement>(null)
  return (
    <SignInForm
      title={title}
      description={t('passphraseDescription')}
      refusal={null}
      onSubmit={() => {
        const typed = valueOf(passphrase)
        return () => onAnswer(typed)
      }}
    >
      <FormField
        layout='vertical'
        label={t('passphrase')}
        error={wrong ? t('passphraseWrong') : undefined}
      >
        <SecretInput
          ref={passphrase}
          required
          maxLength={remoteDesktopLimits.password}
        />
      </FormField>
    </SignInForm>
  )
}
