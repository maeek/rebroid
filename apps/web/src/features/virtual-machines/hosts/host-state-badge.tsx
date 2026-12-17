'use client'

import { useTranslations } from 'next-intl'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { hostStateTone } from './host-model'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

export const HostStateBadge = ({ host, className }: { host: VirtualMachineHost; className?: string }) => {
  const t = useTranslations('virtualMachines.hostState')
  return (
    <MachineStateBadge
      tone={hostStateTone(host.state.state)}
      label={t(host.state.state)}
      className={className}
    />
  )
}
