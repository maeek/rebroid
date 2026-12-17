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
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { virtualMachinePowerActions } from '@/shared/model/machines/virtual-machine-power-actions'
import type { VirtualMachineLifecycleAction } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

export const virtualMachineActionIcons: Record<VirtualMachineLifecycleAction, Icon> = {
  start: IconPlayerPlayFilled,
  resume: IconPlayerPlayFilled,
  shutdown: IconPlayerStopFilled,
  reboot: IconRefresh,
  pause: IconPlayerPauseFilled,
  'force-off': IconPower,
  reset: IconRotate2
}

/** The actions a machine offers now: permitted, valid for its state, and only while its host answers. */
export const availableVirtualMachineActions = (
  item: VirtualMachineListItem,
  abilities: VirtualMachineAbilities,
  options?: { inFlightShutdown?: boolean }
): VirtualMachineLifecycleAction[] =>
  isVirtualMachineHostCurrent(item.host) ? virtualMachinePowerActions(item.machine.state, abilities, options) : []

/** Labels of the lifecycle actions: `applications.devices.vm.action.<id>`. Force off and reset ask first, so they end in an ellipsis. */
export function useVirtualMachineActionLabels() {
  const t = useTranslations('applications.devices.vm.action')
  return (action: VirtualMachineLifecycleAction) => t(action)
}
