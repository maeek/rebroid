import type {
  ContainerInspect,
  ContainerInspectEndpoint,
  ContainerInspectHealth,
  ContainerInspectMount,
  ImageInspect
} from '@/shared/model/platform/docker-inspect'

/**
 * What the panel beside a list of Docker resources reads about one of them. It holds nothing that may be a secret: of
 * variables only their number, and no driver options or output of health checks.
 */

/** A container that uses the resource. */
export interface GlanceContainer {
  id: string
  name: string
  state: string
}

export interface ContainerGlance extends Pick<
  ContainerInspect,
  | 'startedAt'
  | 'finishedAt'
  | 'exitCode'
  | 'outOfMemory'
  | 'error'
  | 'restartPolicy'
  | 'restartCount'
  | 'cpuLimit'
  | 'memoryLimitBytes'
  | 'networkMode'
> {
  /** Null for a container without a health check. */
  health: Pick<ContainerInspectHealth, 'status' | 'failingStreak' | 'retries'> | null
  endpoints: Pick<ContainerInspectEndpoint, 'network' | 'ipAddress' | 'ipv6Address'>[]
  mounts: Pick<ContainerInspectMount, 'type' | 'source' | 'destination' | 'writable' | 'anonymous'>[]
}

export interface ImageGlance extends Pick<
  ImageInspect,
  'os' | 'architecture' | 'layers' | 'user' | 'workingDir' | 'entrypoint' | 'command' | 'exposedPorts' | 'volumes'
> {
  variableCount: number
  containers: GlanceContainer[]
}

export interface NetworkGlance {
  ipv6: boolean | null
  ipRanges: string[]
  /** Whether its containers reach each other. Null where the driver has no such setting. */
  interContainer: boolean | null
  containers: (GlanceContainer & { address: string | null })[]
}

export interface VolumeGlance {
  mountpoint: string | null
  /** `mounts` is null for a container that could not be read, or that is one of many. */
  containers: (GlanceContainer & { mounts: Pick<ContainerInspectMount, 'destination' | 'writable'>[] | null })[]
}
