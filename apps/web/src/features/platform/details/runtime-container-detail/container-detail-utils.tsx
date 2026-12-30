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
  /** The machine it belonged to is gone. */
  orphaned?: boolean
  ownService?: boolean
  update?: PlatformContainer['update']
}

export const formatContainerPort = (port: ContainerPort) =>
  port.publicPort
    ? `${port.ip ?? '*'}:${port.publicPort} → ${port.privatePort}/${port.type}`
    : `${port.privatePort}/${port.type}`

const everyAddress = new Set(['', '0.0.0.0', '::'])

/**
 * The ports in short, each once: Docker lists a port for IPv4 and IPv6 separately. Those published on every address of
 * the host come without one, and `exposed` are those that only other containers reach.
 */
export const summarizePorts = (ports: readonly ContainerPort[]) => {
  const published = ports.flatMap(({ ip, publicPort, privatePort, type }) => {
    if (!publicPort) return []
    const host = ip?.includes(':') ? `[${ip}]` : ip
    return `${everyAddress.has(ip ?? '') ? '' : `${host}:`}${publicPort} → ${privatePort}/${type}`
  })
  const open = new Set(ports.flatMap(port => (port.publicPort ? `${port.privatePort}/${port.type}` : [])))
  const exposed = ports.map(port => `${port.privatePort}/${port.type}`).filter(port => !open.has(port))
  return { published: [...new Set(published)], exposed: [...new Set(exposed)] }
}

/** Device runtimes restart through the device lifecycle, which owns their startup checks. */
export const canRestartThroughDevice = (container: Omit<ContainerIdentity, 'managed'>) =>
  isContainerRunning(container) &&
  container.component === 'runtime' &&
  Boolean(container.applicationId) &&
  !isWorkspaceResource(container.labels)

/** Whether Docker alone looks after the container: it is neither a machine of Rebroid nor one of its services. */
export const isOrdinaryContainer = (container: Pick<ContainerIdentity, 'managed' | 'applicationId' | 'ownService'>) =>
  !container.managed && !container.applicationId && !container.ownService

/**
 * Whether the container may only be started here, as the orchestrator decides too (`container-change-policy.ts`): one of
 * Rebroid's own services, or one of a workspace, which is stopped and removed as a machine. What a helper of Rebroid
 * left behind has its labels and can go.
 */
const isKept = ({ ownService, managed, labels, applicationId, orphaned }: ContainerIdentity) =>
  managed ? isWorkspaceResource(labels) && Boolean(applicationId) && !orphaned : Boolean(ownService)

/** What the state and the owner of a container leave possible. */
export const containerChanges = (container: ContainerIdentity) => {
  const kept = isKept(container)
  const ordinary = isOrdinaryContainer(container)
  const running = isContainerRunning(container)
  // What replaces the container waits until one that is paused or keeps failing has settled.
  const settled = ['running', 'created', 'exited'].includes(container.state)
  let restart: 'restart' | 'restartDevice' | null = null
  if (ordinary && running) restart = 'restart'
  else if (canRestartThroughDevice(container)) restart = 'restartDevice'
  return {
    /** Docker starts only what was created or has ended. A machine starts from its own page. */
    start: ['created', 'exited'].includes(container.state) && !container.applicationId,
    stop: running && !kept,
    remove: !kept,
    restart,
    pause: ordinary && running,
    unpause: ordinary && container.state === 'paused',
    kill: ordinary && running,
    update: ordinary && settled && container.update !== 'current' && container.update !== 'local',
    rename: ordinary && container.state !== 'removing',
    /** An edit replaces the container too. */
    edit: ordinary && settled,
    /** A copy leaves the original alone, whatever it does. */
    duplicate: ordinary && !['removing', 'dead'].includes(container.state)
  }
}

/** The confirm button's message key under `platformDetails.container.actions`. */
export const getActionButtonLabel = (pendingAction: ContainerPendingAction, forceRemove: boolean) => {
  if (pendingAction === 'remove' && forceRemove) {
    return 'forceRemove.confirm' as const
  }

  return `${pendingAction}.confirm` as const
}
