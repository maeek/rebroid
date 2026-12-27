import { appResourceHref } from './applications/app-resource-links'
import { externalDeviceHref } from './applications/external-device-links'
import { containerWorkspaceHref } from './machines/container-workspace'
import { remoteDesktopHref } from './machines/remote-desktop'
import { virtualMachineHref } from './machines/virtual-machine-links'
import type { MachineShortcutTarget } from '@/shared/contracts/workflow-shortcut'

/** The id of the machine among those of its kind. A virtual machine's is only unique on its host. */
export const machineShortcutId = (target: MachineShortcutTarget) => {
  if (target.kind === 'virtual-machine') return target.uuid
  return 'targetDeviceId' in target ? target.targetDeviceId : target.id
}

/** One text per machine. */
export const machineShortcutKey = (target: MachineShortcutTarget) =>
  [target.kind, ...(target.kind === 'virtual-machine' ? [target.hostId] : []), machineShortcutId(target)].join(':')

/** The page of the machine that a shortcut opens. */
export const machineShortcutHref = (target: MachineShortcutTarget) => {
  switch (target.kind) {
    case 'managed':
      return appResourceHref(target.targetDeviceId)
    case 'external':
      return externalDeviceHref(target.targetDeviceId)
    case 'virtual-machine':
      return virtualMachineHref(target.hostId, target.uuid)
    case 'container-workspace':
      return containerWorkspaceHref(target.id)
    case 'remote-desktop':
      return remoteDesktopHref(target.id)
  }
}
