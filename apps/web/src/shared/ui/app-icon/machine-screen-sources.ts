import {
  containerWorkspacesBffPath,
  parseContainerWorkspaceRecentId,
  type ContainerWorkspaceCondition
} from '@/shared/model/machines/container-workspace'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import type { MachineScreenSource } from './machine-screen'
import type { RecentApp } from '@/shared/contracts/recent-app'

const conditionsWithScreen: readonly ContainerWorkspaceCondition[] = ['running', 'stoppingSoon']

/** The picture of a running container's screen. */
export const containerWorkspaceScreen = ({ id, name }: { id: string; name: string }): MachineScreenSource => ({
  name,
  path: `${containerWorkspacesBffPath}/${encodeURIComponent(id)}/screenshot`,
  queryKey: ['container-screens', id]
})

/** The picture of a running virtual machine's screen. */
export const virtualMachineScreen = ({
  hostId,
  uuid,
  name
}: {
  hostId: string
  uuid: string
  name: string
}): MachineScreenSource => ({
  name,
  path: `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/console/screenshot`,
  queryKey: ['virtual-machines', 'screenshot', hostId, uuid]
})

/** The screen of a recent virtual machine or container, or null while it shows none or the account may not see it. */
export const recentMachineScreen = ({
  id,
  name,
  vm,
  workspace
}: Pick<RecentApp, 'id' | 'name' | 'vm' | 'workspace'>): MachineScreenSource | null => {
  if (vm) {
    const { hostId, uuid } = vm
    return vm.canViewScreen && !vm.stale && isVirtualMachineRunning(vm.state)
      ? virtualMachineScreen({ hostId, uuid, name })
      : null
  }
  const workspaceId = parseContainerWorkspaceRecentId(id)
  return workspaceId && workspace?.canViewScreen && conditionsWithScreen.includes(workspace.condition)
    ? containerWorkspaceScreen({ id: workspaceId, name })
    : null
}
