'use client'

import {
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconPower,
  IconRefresh,
  IconRotate2,
  type Icon
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import type { VirtualMachineLifecycleAction } from '@/shared/contracts/virtual-machines'

export const virtualMachineActionIcons: Record<VirtualMachineLifecycleAction, Icon> = {
  start: IconPlayerPlayFilled,
  resume: IconPlayerPlayFilled,
  shutdown: IconPlayerStopFilled,
  reboot: IconRefresh,
  pause: IconPlayerPauseFilled,
  'force-off': IconPower,
  reset: IconRotate2
}

/** Labels of the lifecycle actions: `machines.vm.action.<id>`. */
export function useVirtualMachineActionLabels() {
  const t = useTranslations('machines.vm.action')
  return (action: VirtualMachineLifecycleAction) => t(action)
}
