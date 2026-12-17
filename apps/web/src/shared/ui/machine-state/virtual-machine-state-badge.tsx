'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { MachineStateBadge, type MachineStateBadgeProps } from './machine-state-badge'
import type { VirtualMachineState } from '@/shared/model/machines/virtual-machine-state'

/** The translated label and reason of a virtual machine's state, for surfaces that draw their own badge. */
export function useVirtualMachineStateText() {
  const t = useTranslations('sharedUi.machineState')
  return useCallback(
    (state: Pick<VirtualMachineState, 'labelKey' | 'reasonKey' | 'stale'>) => {
      const label = t(`state.${state.labelKey}`)
      const reason = state.reasonKey ? t(`reason.${state.reasonKey}`) : undefined
      return {
        label,
        reason,
        /** The whole state in one line, as the badge writes it: "Paused (By user) · Stale". */
        text: [reason ? `${label} (${reason})` : label, state.stale ? t('stale') : null].filter(Boolean).join(' · ')
      }
    },
    [t]
  )
}

/** A virtual machine's state as the shared badge: the mapped tone, the translated label and reason, and the stale mark. */
export function VirtualMachineStateBadge({
  state,
  ...props
}: { state: VirtualMachineState } & Pick<MachineStateBadgeProps, 'variant' | 'className'>) {
  const text = useVirtualMachineStateText()
  const { label, reason } = text(state)
  return (
    <MachineStateBadge
      tone={state.tone}
      label={label}
      reason={reason}
      stale={state.stale}
      {...props}
    />
  )
}
