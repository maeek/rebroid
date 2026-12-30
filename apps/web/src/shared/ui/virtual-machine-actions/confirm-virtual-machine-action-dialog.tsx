'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'

export type ConfirmedVirtualMachineAction = 'shutdown' | 'force-off' | 'reset'

const confirmedActions: readonly string[] = ['shutdown', 'force-off', 'reset']

/** Whether a lifecycle action stops or restarts the guest and so asks first. */
export const needsVirtualMachineConfirmation = (action: string): action is ConfirmedVirtualMachineAction =>
  confirmedActions.includes(action)

/**
 * Asks before an action that loses unsaved guest data. `action` is null while the dialog is closed. Confirming closes
 * it at once: an action that hangs must leave the page, and Force off on it, within reach.
 */
export const ConfirmVirtualMachineActionDialog = ({
  action,
  machineName,
  machines,
  onConfirm,
  onOpenChange
}: {
  action: ConfirmedVirtualMachineAction | null
  machineName: string
  /** The machines it is about, so that it says when a run uses one of them. */
  machines: readonly { hostId: string; uuid: string }[]
  onConfirm: (action: ConfirmedVirtualMachineAction) => void
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.confirm')
  const shown = action ?? 'force-off'
  return (
    <ConfirmMutationDialog
      open={action !== null}
      title={t(`${shown}.title`, { name: machineName })}
      description={
        <RunAwareDescription machines={machines.map(virtualMachineRef)}>
          {t(`${shown}.description`)}
        </RunAwareDescription>
      }
      confirmLabel={t(`${shown}.confirm`)}
      onConfirm={() => {
        if (!action) return
        onConfirm(action)
        onOpenChange(false)
      }}
      onOpenChange={onOpenChange}
    />
  )
}
