'use client'

import { useRef } from 'react'
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { PlainInput, SecretInput } from './credential-inputs'
import { QuestionDialog, type QuestionProps } from './question-dialog'
import { SignInForm } from './sign-in-dialog'
import type { SignInPrompts } from './sign-in-exchange'

/** Shows what an SSH server asks, such as a one-time code. The words are the server's own. */
export const PromptsDialog = ({
  prompts,
  onAnswer,
  ...question
}: QuestionProps & {
  prompts: SignInPrompts | null
  onAnswer: (answers: string[]) => void
}) => {
  const { payload, onOpenChangeComplete } = useDialogPayload(prompts)
  return (
    <QuestionDialog
      {...question}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      {payload ? (
        <PromptsForm
          // A server can ask again, and the last answers are not for its next questions.
          key={payload.number}
          prompts={payload}
          onAnswer={onAnswer}
        />
      ) : null}
    </QuestionDialog>
  )
}

const PromptsForm = ({
  prompts: { name, instructions, prompts },
  onAnswer
}: {
  prompts: SignInPrompts
  onAnswer: (answers: string[]) => void
}) => {
  const t = useTranslations('remoteScreen.prompts')
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const words = [name, instructions].filter(text => text.trim()).join('\n')
  return (
    <SignInForm
      title={t('title')}
      description={t('description')}
      refusal={null}
      onSubmit={() => {
        const answers = prompts.map((_, index) => inputs.current[index]?.value ?? '')
        return () => onAnswer(answers)
      }}
    >
      {words ? <p className='text-sm [overflow-wrap:anywhere] whitespace-pre-wrap'>{words}</p> : null}
      {prompts.map(({ text, echo }, index) => {
        const Field = echo ? PlainInput : SecretInput
        return (
          <FormField
            key={index}
            layout='vertical'
            label={text.trim() || t('answer')}
          >
            <Field
              ref={input => {
                inputs.current[index] = input
              }}
              // Phones offer a code that came in a message, and no browser fills in a saved password.
              autoComplete='one-time-code'
              maxLength={remoteDesktopLimits.password}
            />
          </FormField>
        )
      })}
    </SignInForm>
  )
}
