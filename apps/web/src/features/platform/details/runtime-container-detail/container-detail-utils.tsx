import { formatPlatformBytes } from '@/shared/ui/platform/platform-detail-parts'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'

/** The orchestrator caches Docker stats for five seconds, so sampling faster only repeats a value. */
export const containerStatsSampleIntervalMs = 5_000
/** Ten minutes of samples. The history lives only in this page and is never stored. */
export const containerStatsHistoryLimit = 120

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

const durationUnits: [unit: string, seconds: number][] = [
  ['d', 86_400],
  ['h', 3_600],
  ['m', 60],
  ['s', 1]
]

/**
 * Two most significant units, such as "2h 14m" or "3d 4h". At minute resolution, for a clock that only ticks each
 * minute, seconds are dropped and anything shorter reads "<1m".
 */
export const formatUptime = (milliseconds: number, resolution: 'seconds' | 'minutes' = 'seconds'): string => {
  if (resolution === 'minutes') {
    if (milliseconds < 60_000) return '<1m'
    return formatUptime(Math.floor(milliseconds / 60_000) * 60_000)
  }
  let remaining = Math.max(0, Math.floor(milliseconds / 1000))
  const parts: string[] = []
  for (const [unit, size] of durationUnits) {
    const value = Math.floor(remaining / size)
    remaining -= value * size
    if (value > 0 || (parts.length === 0 && unit === 's')) parts.push(`${value}${unit}`)
    if (parts.length === 2) break
  }
  return parts.join(' ')
}

/** Device runtimes restart through the device lifecycle, which owns their startup checks. */
export const canRestartThroughDevice = (container: {
  state: string
  component: string | null
  applicationId: string | null
}) => container.state === 'running' && container.component === 'runtime' && Boolean(container.applicationId)

export const formatByteRate = (bytesPerSecond: number) => `${formatPlatformBytes(Math.round(bytesPerSecond))}/s`

export const getActionButtonLabel = (pendingAction: ContainerPendingAction, forceRemove: boolean) => {
  if (pendingAction === 'stop') {
    return 'Stop container'
  }
  if (pendingAction === 'restart') {
    return 'Restart device'
  }

  return forceRemove ? 'Force remove container' : 'Remove container'
}
