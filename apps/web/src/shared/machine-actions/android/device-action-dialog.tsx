'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useStopConfirmation } from '@/hooks/use-stop-confirmation'
import { deviceRef } from '@/shared/model/workflows/machine-refs'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import type { ApplicationName } from '@/shared/contracts/application'

export type AskedDeviceAction<Device extends ApplicationName = ApplicationName> = {
  action: 'stop' | 'delete'
  device: Device
}

/** Asks before an Android device is stopped or deleted, and says what becomes of its files. */
export const DeviceActionDialog = ({
  asked,
  removesData,
  pending = false,
  onClose,
  onConfirm
}: {
  asked: AskedDeviceAction | null
  /** Whether the deployment deletes saved profiles together with their device. */
  removesData: boolean
  pending?: boolean
  onClose: () => void
  onConfirm: () => void
}) => {
  const t = useTranslations('applications.list.dialog')
  const stops = asked?.action === 'stop'
  const name = asked?.device.name ?? t('selectedApp')
  const stop = useStopConfirmation(stops ? [asked.device] : [])
  const deletion = removesData ? t('deleteWithData') : t('deleteKeepData')
  return (
    <ConfirmMutationDialog
      open={asked !== null}
      title={stops ? t('stopTitle', { name }) : t('deleteTitle', { name })}
      description={
        <RunAwareDescription machines={[deviceRef(undefined, asked?.device)]}>
          {stops ? stop.description : deletion}
        </RunAwareDescription>
      }
      confirmDisabled={stops && stop.checking}
      tone={stops ? 'warning' : 'danger'}
      confirmLabel={stops ? t('stop') : t('delete')}
      pendingLabel={stops ? t('stopping') : t('deleting')}
      pending={pending}
      onOpenChange={open => {
        if (!open) onClose()
      }}
      onConfirm={onConfirm}
    />
  )
}
