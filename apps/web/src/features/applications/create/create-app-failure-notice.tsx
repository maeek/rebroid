'use client'

import { useEffect, useRef, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import type { CreateAppFailure } from './use-create-app-submission'

const focusFirstInvalidControl = (form: HTMLFormElement | null) => {
  const controls = form?.querySelectorAll<HTMLElement>('[aria-invalid="true"]')
  Array.from(controls ?? [])
    .find(control => !control.closest('[hidden], [inert], [aria-hidden="true"], :disabled'))
    ?.focus()
}

/** Why the device was not created. Takes the focus, unless the name is what to change. */
export const CreateAppFailureNotice = ({
  failure,
  form,
  hasFieldErrors
}: {
  failure: CreateAppFailure
  form: RefObject<HTMLFormElement | null>
  /** Whether a field still shows an error. */
  hasFieldErrors: boolean
}) => {
  const t = useTranslations('applications.create.form')
  const summary = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!failure.focusName) summary.current?.focus()
  }, [failure])
  return (
    <div
      ref={summary}
      tabIndex={-1}
    >
      <Notice
        tone='danger'
        title={t('failureTitle')}
        description={failure.hasFieldErrors && !hasFieldErrors ? t('retryWithUpdates') : failure.message}
        actions={
          hasFieldErrors ? (
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() => focusFirstInvalidControl(form.current)}
            >
              {t('goToFirstError')}
            </Button>
          ) : null
        }
      >
        {failure.requestId ? (
          <p className='text-xs text-foreground-muted'>{t('requestId', { id: failure.requestId })}</p>
        ) : null}
      </Notice>
    </div>
  )
}
