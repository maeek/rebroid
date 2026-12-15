'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { RuntimeConfirmationDialog } from '@/features/applications/viewer/actions/app-viewer-power-action/dialogs/runtime-confirmation-dialog'
import { StartProfileDialog } from '@/features/applications/viewer/actions/app-viewer-power-action/dialogs/start-profile-dialog'
import { useRuntimePowerActionContext } from '@/features/applications/viewer/actions/app-viewer-power-action/runtime-power-action-context'

const RecreateRuntimeDialog = () => {
  const t = useTranslations('viewer.actions.power')
  const context = useRuntimePowerActionContext()

  return (
    <ConfirmMutationDialog
      open={context.recreateDialogOpen}
      title={context.appName ? t('recreateTitle', { name: context.appName }) : t('recreateTitleFallback')}
      description={t('recreateDescription')}
      tone='danger'
      confirmLabel={t('recreateRuntime')}
      confirmDisabled={context.dialogDisabled}
      pendingLabel={t('phase.recreating')}
      pending={context.isRecreatingAction}
      onOpenChange={context.onRecreateDialogOpenChange}
      onConfirm={context.onRecreateConfirm}
    />
  )
}

export const RuntimePowerDialogs = () => (
  <>
    <StartProfileDialog />
    <RuntimeConfirmationDialog kind='stop' />
    <RuntimeConfirmationDialog kind='restart' />
    <RecreateRuntimeDialog />
  </>
)
