import { useCallback } from 'react'
import { containerFailure } from '@rebroid/core/automation/container-failures'
import { useTranslations } from 'next-intl'
import { workflowRunFailureMessage } from '@/shared/model/failures/workflow-failure'

/** What a run or step says about its failure, translated where the text is known. */
export const useRunFailureText = () => {
  const t = useTranslations('sharedUi.runFailure')
  return useCallback(
    (error: string | null | undefined, startedAt: string | null) => {
      const known = error && containerFailure(error.trim())
      return known ? t('container', known) : workflowRunFailureMessage(error, startedAt)
    },
    [t]
  )
}
