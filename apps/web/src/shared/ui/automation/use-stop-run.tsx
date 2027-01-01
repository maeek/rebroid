import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import type { useWorkflowRunUpdates } from './use-workflow-run-updates'

/**
 * The button that stops a run. While the run does the steps at its end, stopping it leaves the rest of them out, so it
 * asks first.
 */
export const useStopRun = (
  { active, cleaningUp, stop }: Pick<ReturnType<typeof useWorkflowRunUpdates>, 'active' | 'cleaningUp' | 'stop'>,
  stopLabel: string
) => {
  const t = useTranslations('workflowLimits.run')
  const [asking, setAsking] = useState(false)
  return {
    label: cleaningUp ? t('stopNow') : stopLabel,
    onStop: () => {
      if (cleaningUp) setAsking(true)
      else void stop()
    },
    dialog: (
      <ConfirmMutationDialog
        open={asking && active && cleaningUp}
        onOpenChange={setAsking}
        title={t('stopNowTitle')}
        description={t('stopNowDescription')}
        cancelLabel={t('letFinish')}
        confirmLabel={t('stopNow')}
        tone='warning'
        onConfirm={() => {
          setAsking(false)
          void stop()
        }}
      />
    )
  }
}
