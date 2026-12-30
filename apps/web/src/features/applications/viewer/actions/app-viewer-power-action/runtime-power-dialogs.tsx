'use client'

import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useStopConfirmation } from '@/hooks/use-stop-confirmation'
import { deviceRef } from '@/shared/model/workflows/machine-refs'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import { powerPhases, type PowerAction } from './power-actions'
import { useRuntimePowerActionContext } from './runtime-power-action-context'
import { StartProfileDialog } from './start-profile-dialog'

const PowerConfirmation = ({
  power,
  confirmDisabled = false,
  description,
  ...content
}: { power: Exclude<PowerAction, 'start'> } & Pick<
  ComponentProps<typeof ConfirmMutationDialog>,
  'title' | 'description' | 'tone' | 'confirmLabel' | 'confirmDisabled'
>) => {
  const t = useTranslations('viewer.actions.power')
  const { app, dialog, isWorking, runningAction, closeDialog, confirm } = useRuntimePowerActionContext()

  return (
    <ConfirmMutationDialog
      {...content}
      description={<RunAwareDescription machines={[deviceRef(undefined, app)]}>{description}</RunAwareDescription>}
      open={dialog === power}
      confirmDisabled={!app || isWorking || confirmDisabled}
      pendingLabel={t(`phase.${powerPhases[power]}`)}
      pending={runningAction === power}
      onOpenChange={closeDialog}
      onConfirm={() => confirm(power)}
    />
  )
}

export const RuntimePowerDialogs = () => {
  const t = useTranslations('viewer.actions.power')
  const { app, dialog } = useRuntimePowerActionContext()
  const stop = useStopConfirmation(dialog === 'stop' && app ? [app] : [])
  const name = app?.name || t('appFallback')

  return (
    <>
      <StartProfileDialog />
      <PowerConfirmation
        power='stop'
        title={t('stopTitle', { name })}
        description={stop.description}
        tone='warning'
        confirmLabel={t('stopApp')}
        confirmDisabled={stop.checking}
      />
      <PowerConfirmation
        power='restart'
        title={t('restartTitle', { name })}
        description={t('restartDescription')}
        tone='warning'
        confirmLabel={t('restartApp')}
      />
      <PowerConfirmation
        power='recreate'
        title={app?.name ? t('recreateTitle', { name: app.name }) : t('recreateTitleFallback')}
        description={t('recreateDescription')}
        tone='danger'
        confirmLabel={t('recreateRuntime')}
      />
    </>
  )
}
