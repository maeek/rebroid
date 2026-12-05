'use client'

import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useStopConfirmation } from '@/features/applications/manage/use-stop-confirmation'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'

export const RuntimeConfirmationDialog = ({ kind }: { kind: 'stop' | 'restart' }) => {
  const context = useRuntimePowerActionContext()
  const isStop = kind === 'stop'
  const appName = context.appName || 'app'
  const open = isStop ? context.stopDialogOpen : context.restartDialogOpen
  const stop = useStopConfirmation(isStop && open && context.app ? [context.app] : [])
  const onOpenChange = isStop ? context.onStopDialogOpenChange : context.onRestartDialogOpenChange
  const isWorking = isStop ? context.isStoppingAction : context.isRestartingAction
  const onConfirm = isStop ? context.onStopConfirm : context.onRestartConfirm

  return (
    <ConfirmMutationDialog
      open={open}
      title={isStop ? `Stop ${appName}?` : `Restart ${appName}?`}
      description={
        isStop ? stop.description : 'Viewers briefly disconnect while Android restarts with the active profile.'
      }
      tone='warning'
      confirmLabel={isStop ? 'Stop app' : 'Restart app'}
      confirmDisabled={context.dialogDisabled || (isStop && stop.checking)}
      pendingLabel={isStop ? 'Stopping…' : 'Restarting…'}
      pending={isWorking}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
    />
  )
}
