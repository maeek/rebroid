import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isWorkspaceResource } from '@/shared/model/platform/resource-machine'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'

export type ContainerPendingAction = 'stop' | 'restart' | 'remove'

type ContainerPort = PlatformContainerDetails['container']['ports'][number]

export const formatContainerPort = (port: ContainerPort) =>
  port.publicPort
    ? `${port.ip ?? '*'}:${port.publicPort} → ${port.privatePort}/${port.type}`
    : `${port.privatePort}/${port.type}`

/** Device runtimes restart through the device lifecycle, which owns their startup checks. */
export const canRestartThroughDevice = (container: {
  state: string
  component: string | null
  applicationId: string | null
  labels: Record<string, string>
}) =>
  isContainerRunning(container) &&
  container.component === 'runtime' &&
  Boolean(container.applicationId) &&
  !isWorkspaceResource(container.labels)

/** The confirm button's message key under `platformDetails.container.actions`. */
export const getActionButtonLabel = (pendingAction: ContainerPendingAction, forceRemove: boolean) => {
  if (pendingAction === 'remove' && forceRemove) {
    return 'forceRemove.confirm' as const
  }

  return `${pendingAction}.confirm` as const
}
