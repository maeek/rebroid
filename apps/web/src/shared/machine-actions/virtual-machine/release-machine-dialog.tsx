'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { ownerName } from '@/shared/model/machines/virtual-machine-owners'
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
  // The words stay while the dialog closes.
  const [shown, setShown] = useState(machine)
  if (machine && machine !== shown) setShown(machine)
  return (
    <ConfirmMutationDialog
      open={machine !== null}
      tone='warning'
      title={t('release.title', { name: shown ? virtualMachineName(shown) : '' })}
      description={t('release.description', {
        owner: (shown && ownerName(accounts, shown.ownerUserId)) ?? t('owner.unknownAccount')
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
