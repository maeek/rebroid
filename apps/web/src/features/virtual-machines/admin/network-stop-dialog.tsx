'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import type { VirtualMachineNetwork } from '@/shared/contracts/virtual-machines'

/** Asks before stopping networks: machines attached to a stopped network lose their connection. */
export const StopNetworksDialog = ({
  networks,
  pending,
  onConfirm,
  onOpenChange
}: {
  /** The networks to stop; null while the dialog is closed. */
  networks: readonly VirtualMachineNetwork[] | null
  pending: boolean
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.admin.networks.stop')
  const count = networks?.length ?? 0
  return (
    <ConfirmMutationDialog
      open={networks !== null}
      title={count === 1 ? t('title', { name: networks?.[0].name ?? '' }) : t('bulkTitle', { count })}
      description={t('description')}
      tone='warning'
      confirmLabel={count === 1 ? t('confirm') : t('bulkConfirm', { count })}
      pendingLabel={t('stopping')}
      pending={pending}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  )
}
