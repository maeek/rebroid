'use client'

import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

/** A virtual machine's state as the shared badge shows it. */
export const VirtualMachineStateBadge = ({
  machine,
  inFlightShutdown = false,
  stale = false,
  variant,
  className
}: {
  machine: Pick<VirtualMachineSummary, 'state' | 'stateReason'>
  inFlightShutdown?: boolean
  stale?: boolean
  variant?: ComponentProps<typeof MachineStateBadge>['variant']
  className?: string
}) => {
  const t = useTranslations('sharedUi.machineState')
  const state = virtualMachineState(machine, { inFlightShutdown, stale })
  return (
    <MachineStateBadge
      tone={state.tone}
      label={t(`state.${state.labelKey}`)}
      reason={state.reasonKey ? t(`reason.${state.reasonKey}`) : null}
      stale={state.stale}
      variant={variant}
      className={className}
    />
  )
}
