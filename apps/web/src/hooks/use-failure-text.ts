'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { toastFailure } from '@/hooks/use-toast'
import { describeFailure, failureToastFields, getDisplayErrorMessage } from '@/lib/error-utils'

/**
 * Failure text in the active language: a translated line for the kind of failure, then the server's message as
 * received (or its translation when the web app wrote it) and the support reference.
 */
export function useFailureText() {
  const t = useTranslations()
  return useMemo(
    () => ({
      /** One line for inline text, with the support reference. */
      message: (error: unknown, fallback?: string) => getDisplayErrorMessage(t, error, fallback),
      /** The parts, for a layout that shows them separately. */
      describe: (error: unknown, fallback?: string) => describeFailure(t, error, fallback),
      /** "2 succeeded, 1 failed." for a bulk action, counted in the active language. */
      bulkSummary: (succeeded: number, failed: number) => t('common.bulk.summary', { succeeded, failed }),
      /** Fields to spread into `toast()`. */
      toastFields: (error: unknown, fallback?: string) => failureToastFields(t, error, fallback),
      /** Shows a failure toast: the outcome as the title, the reason below, the reference on demand. */
      toast: (title: string, error: unknown, options?: Parameters<typeof toastFailure>[3]) =>
        toastFailure(t, title, error, options)
    }),
    [t]
  )
}

export type FailureText = ReturnType<typeof useFailureText>
