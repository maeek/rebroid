import type { PlatformContainerDetails } from '@/shared/contracts/platform'

export type ContainerPendingAction = 'stop' | 'restart' | 'remove'

export const actionDialogCopy: Record<
  ContainerPendingAction,
  {
    verb: string
    description: string
    errorTitle: string
  }
> = {
  stop: {
    verb: 'Stop',
    description: 'The Docker container stops and remains available to start again.',
    errorTitle: 'Could not stop container'
  },
  restart: {
    verb: 'Restart',
    description:
      'The device stops and starts again through its own lifecycle, with its active profile. Viewers briefly disconnect.',
    errorTitle: 'Could not restart device'
  },
  remove: {
    verb: 'Remove',
    description: 'Permanently delete the Docker container and its writable data. Persistent volumes are kept.',
    errorTitle: 'Could not remove container'
  }
}

type ContainerPort = PlatformContainerDetails['container']['ports'][number]

export const formatContainerPort = (port: ContainerPort) =>
  port.publicPort
    ? `${port.ip ?? '*'}:${port.publicPort} → ${port.privatePort}/${port.type}`
    : `${port.privatePort}/${port.type}`

export const formatContainerPorts = (ports: ContainerPort[]) =>
  ports.length > 0 ? ports.map(formatContainerPort).join(', ') : 'none'

/** Device runtimes restart through the device lifecycle, which owns their startup checks. */
export const canRestartThroughDevice = (container: {
  state: string
  component: string | null
  applicationId: string | null
}) => container.state === 'running' && container.component === 'runtime' && Boolean(container.applicationId)

export const getActionButtonLabel = (pendingAction: ContainerPendingAction, forceRemove: boolean) => {
  if (pendingAction === 'stop') {
    return 'Stop container'
  }
  if (pendingAction === 'restart') {
    return 'Restart device'
  }

  return forceRemove ? 'Force remove container' : 'Remove container'
}
