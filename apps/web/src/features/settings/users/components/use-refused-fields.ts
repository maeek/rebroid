'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFocusOnProblem } from '@/hooks/use-focus-on-problem'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import type { MessageKey } from '@/i18n/message-key'

/** Which field a refusal of the server is about. The rest is about the whole form. */
const fieldOfMessage = {
  'errors.accounts.usernameRequired': 'username',
  'errors.accounts.usernameTaken': 'username',
  'errors.accounts.groupsInvalid': 'groupIds',
  'errors.accounts.groupNameRequired': 'name',
  'errors.password.required': 'password',
  'errors.password.tooShort': 'password',
  'errors.password.tooLong': 'password'
} as const satisfies Partial<Record<MessageKey, string>>

type RefusableField = (typeof fieldOfMessage)[keyof typeof fieldOfMessage]

export type FieldErrors = Partial<Record<string, string>>

/** The field that a failure is about, with the words for it. Empty when it is about none. */
export const useRefusal = () => {
  const t = useTranslations()
  return (failure?: ActionError): Partial<Record<RefusableField, string>> => {
    if (!failure?.messageKey || !Object.hasOwn(fieldOfMessage, failure.messageKey)) return {}
    const field = fieldOfMessage[failure.messageKey as keyof typeof fieldOfMessage]
    return { [field]: asDynamicTranslator(t)(failure.messageKey, failure.messageValues) }
  }
}

/** The marked fields of a form that saves with a bar or creates with a button. Put `root` around its fields. */
export const useRefusedFields = () => {
  const refusal = useRefusal()
  const failureText = useFailureText()
  const { root, focusProblem } = useFocusOnProblem()
  const [errors, setErrors] = useState<FieldErrors>({})
  const mark = (next: FieldErrors) => {
    setErrors(next)
    focusProblem()
  }
  return {
    root,
    errors,
    mark,
    /** Marks the field that the server refused. A failure of the whole form is a toast. */
    refuse: (title: string, error: unknown) => {
      const refused = refusal(error instanceof ActionResultError ? error.failure : undefined)
      if (Object.keys(refused).length > 0) mark(refused)
      else failureText.toast(title, error)
    },
    /** An edited field is no longer marked. */
    edited: (patch: object) =>
      setErrors(current =>
        Object.fromEntries(Object.entries(current).filter(([field]) => !Object.hasOwn(patch, field)))
      ),
    clear: () => setErrors({})
  }
}
