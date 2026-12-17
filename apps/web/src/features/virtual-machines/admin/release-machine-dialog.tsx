'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { machineTitle, ownerName } from './raw-machine-model'
import type { MachineOwnership } from './use-machine-ownership'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

/** Asks before a machine leaves its owner's Machines. `machine` is null while the dialog is closed. */
export const ReleaseMachineDialog = ({
  machine,
  accounts,
  ownership,
  onClose
}: {
  machine: VirtualMachineSummary | null
  accounts: readonly VirtualMachineAccount[]
  ownership: MachineOwnership
  onClose: () => void
}) => {
  const t = useTranslations('virtualMachines.admin')
  return (
    <ConfirmMutationDialog
      open={machine !== null}
      tone='warning'
      title={t('release.title', { name: machine ? machineTitle(machine) : '' })}
      description={t('release.description', {
        owner: (machine && ownerName(accounts, machine.ownerUserId)) ?? t('owner.unknownAccount')
      })}
      confirmLabel={t('release.confirm')}
      pendingLabel={t('release.pending')}
      pending={machine ? ownership.pending(machine) : false}
      onConfirm={() => {
        if (machine) void ownership.release(machine).then(result => result.ok && onClose())
      }}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    />
  )
}
