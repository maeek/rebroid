'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'

export type ConfirmedVirtualMachineAction = 'shutdown' | 'force-off' | 'reset'

const confirmedActions: readonly string[] = ['shutdown', 'force-off', 'reset']

/** Whether a lifecycle action stops or restarts the guest and so asks first. */
export const needsVirtualMachineConfirmation = (action: string): action is ConfirmedVirtualMachineAction =>
  confirmedActions.includes(action)

/** Asks before an action that loses unsaved guest data. `action` is null while the dialog is closed. */
export const ConfirmVirtualMachineActionDialog = ({
  action,
  machineName,
  pending = false,
  onConfirm,
  onOpenChange
}: {
  action: ConfirmedVirtualMachineAction | null
  machineName: string
  pending?: boolean
  onConfirm: (action: ConfirmedVirtualMachineAction) => void
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.confirm')
  const shown = action ?? 'force-off'
  return (
    <ConfirmMutationDialog
      open={action !== null}
      title={t(`${shown}.title`, { name: machineName })}
      description={t(`${shown}.description`)}
      confirmLabel={t(`${shown}.confirm`)}
      pendingLabel={t(`${shown}.pending`)}
      pending={pending}
      onConfirm={() => {
        if (action) onConfirm(action)
      }}
      onOpenChange={onOpenChange}
    />
  )
}
