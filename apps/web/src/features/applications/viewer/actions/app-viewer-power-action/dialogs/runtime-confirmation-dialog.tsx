'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'
import { useStopConfirmation } from '@/hooks/use-stop-confirmation'

export const RuntimeConfirmationDialog = ({ kind }: { kind: 'stop' | 'restart' }) => {
  const t = useTranslations('viewer.actions.power')
  const context = useRuntimePowerActionContext()
  const isStop = kind === 'stop'
  const appName = context.appName || t('appFallback')
  const open = isStop ? context.stopDialogOpen : context.restartDialogOpen
  const stop = useStopConfirmation(isStop && open && context.app ? [context.app] : [])
  const onOpenChange = isStop ? context.onStopDialogOpenChange : context.onRestartDialogOpenChange
  const isWorking = isStop ? context.isStoppingAction : context.isRestartingAction
  const onConfirm = isStop ? context.onStopConfirm : context.onRestartConfirm

  return (
    <ConfirmMutationDialog
      open={open}
      title={isStop ? t('stopTitle', { name: appName }) : t('restartTitle', { name: appName })}
      description={isStop ? stop.description : t('restartDescription')}
      tone='warning'
      confirmLabel={isStop ? t('stopApp') : t('restartApp')}
      confirmDisabled={context.dialogDisabled || (isStop && stop.checking)}
      pendingLabel={isStop ? t('phase.stopping') : t('phase.restarting')}
      pending={isWorking}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
    />
  )
}
