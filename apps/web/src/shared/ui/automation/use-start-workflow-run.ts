import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import type { AutomationRun } from '@/shared/contracts/automation'

interface StartOptions {
  started: (run: AutomationRun) => void
  /** The inputs changed since the form read them: clears what was entered and reads the current fields. */
  staleInputs: () => void
  /** The title of a failure toast. Without it the failure is kept in `failure`. */
  failed?: string
  /** The text of a failure that brings none. */
  fallback?: string
}

/** Starts one workflow run at a time and shows why one did not start, in the language of the page. */
export const useStartWorkflowRun = () => {
  const t = useTranslations('sharedUi.runInputs')
  const { run, pending, failure } = useAction()
  const start = (
    request: () => Promise<ActionResult<AutomationRun | { staleInputs: true }>>,
    { started, staleInputs, ...failed }: StartOptions
  ) =>
    run(async () => {
      const result = unwrapActionResult(await request())
      if ('staleInputs' in result) {
        staleInputs()
        throw new Error(t('stale'))
      }
      started(result)
    }, failed)
  return { start, pending, failure }
}
