import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isWorkspaceResource } from '@/shared/model/platform/resource-machine'
import type { PlatformContainer, PlatformContainerDetails } from '@/shared/contracts/platform'

/** The actions a person confirms first. A device restarts through its own lifecycle, any other container in Docker. */
export type ContainerPendingAction = 'stop' | 'restart' | 'restartDevice' | 'update' | 'kill' | 'remove'

/** The actions that can be undone, so they run at once. */
export type ContainerInstantAction = 'start' | 'pause' | 'unpause'

type ContainerPort = PlatformContainerDetails['container']['ports'][number]

type ContainerIdentity = {
  state: string
  component: string | null
  applicationId: string | null
  managed: boolean
  labels: Record<string, string>
  ownService?: boolean
  update?: PlatformContainer['update']
}

export const formatContainerPort = (port: ContainerPort) =>
  port.publicPort
    ? `${port.ip ?? '*'}:${port.publicPort} → ${port.privatePort}/${port.type}`
    : `${port.privatePort}/${port.type}`

/** Device runtimes restart through the device lifecycle, which owns their startup checks. */
export const canRestartThroughDevice = (container: Omit<ContainerIdentity, 'managed'>) =>
  isContainerRunning(container) &&
  container.component === 'runtime' &&
  Boolean(container.applicationId) &&
  !isWorkspaceResource(container.labels)

/** Whether Docker alone looks after the container: it is neither a machine of Rebroid nor one of its services. */
export const isOrdinaryContainer = (container: Pick<ContainerIdentity, 'managed' | 'applicationId' | 'ownService'>) =>
  !container.managed && !container.applicationId && !container.ownService

/** What the state and the owner of a container leave possible, besides Start, Stop and Remove. */
export const containerChanges = (container: ContainerIdentity) => {
  const ordinary = isOrdinaryContainer(container)
  const running = isContainerRunning(container)
  let restart: 'restart' | 'restartDevice' | null = null
  if (ordinary && running) restart = 'restart'
  else if (canRestartThroughDevice(container)) restart = 'restartDevice'
  return {
    restart,
    pause: ordinary && running,
    unpause: ordinary && container.state === 'paused',
    kill: ordinary && running,
    /** Replaces the container, so one that is paused or keeps failing has to settle first. */
    update: ordinary && ['running', 'created', 'exited'].includes(container.state) && container.update !== 'current',
    rename: ordinary && container.state !== 'removing'
  }
}

/** The confirm button's message key under `platformDetails.container.actions`. */
export const getActionButtonLabel = (pendingAction: ContainerPendingAction, forceRemove: boolean) => {
  if (pendingAction === 'remove' && forceRemove) {
    return 'forceRemove.confirm' as const
  }

  return `${pendingAction}.confirm` as const
}
