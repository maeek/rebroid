import { useCallback } from 'react'
import { runFailureOf } from '@rebroid/core/automation/run-failures'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { namedFailureValues } from '@/i18n/named-failure-values'
import { workflowRunFailureMessage } from '@/shared/model/failures/workflow-failure'

/** Says in the active language what a run, a schedule or a delivery keeps as its reason. Null when it is not known. */
export const useRunFailureReason = () => {
  const t = useTranslations()
  return useCallback(
    (text: string) => {
      const failure = runFailureOf(text)
      return failure && asDynamicTranslator(t)('sharedUi.runFailure.reason', namedFailureValues(t, failure))
    },
    [t]
  )
}

/** What a run or step says about its failure, translated where the text is known. */
export const useRunFailureText = () => {
  const reasonOf = useRunFailureReason()
  return useCallback(
    (error: string | null | undefined, startedAt: string | null) =>
      (error && reasonOf(error)) || workflowRunFailureMessage(error, startedAt),
    [reasonOf]
  )
}
