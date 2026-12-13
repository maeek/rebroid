import {
  GuestCommandFailedException,
  type GuestCommandResult,
} from '../device-runtime/contracts/device-guest-shell.port';
import type {
  RuntimeImageMetadata,
  RuntimeImageMetadataSource,
} from '@rebroid/core/android/redroid-runtime';

export interface ApplicationContainerSpec {
  applicationId: string;
  containerName: string;
  networkName: string;
  volumeName: string;
  image: string;
  dataMountPath: string;
  adbPort: number;
  privileged: boolean;
  persistentData: boolean;
  memoryLimitMb?: number | null;
  cpuLimitCpus?: number | null;
  containerArgs?: string | string[] | null;
  requireMatchingConfiguration?: boolean;
  securityOptions?: string[];
  cgroupnsMode?: string | null;
  devices?: string[];
  optionalDevices?: string[];
  /** Fixed IPv4 address on the app network; a dynamic address when absent. */
  networkIpv4?: string | null;
  /** Turns IPv6 off inside the container, for devices routed through an egress gateway. */
  disableIpv6?: boolean;
}

interface ManagedContainerResourceUsage {
  cpuUsagePercent: number;
  memoryUsageBytes: number;
}

export interface ManagedContainerResourceSample extends ManagedContainerResourceUsage {
  collectedAt: string | null;
  sampledContainers: number;
}

export interface ManagedContainerSummary {
  id: string;
  name: string;
  state: string;
  status: string;
}

export interface ContainerResourceUsage extends ManagedContainerResourceUsage {
  memoryLimitBytes: number | null;
  networkRxBytes: number;
  networkTxBytes: number;
  collectedAt: string;
}

export interface PlatformContainer {
  id: string;
  shortId: string;
  names: string[];
  image: string;
  imageId: string;
  command: string;
  createdAt: string;
  state: string;
  status: string;
  labels: Record<string, string>;
  managed: boolean;
  orphaned: boolean;
  applicationId: string | null;
  component: string | null;
  ports: {
    privatePort: number;
    publicPort: number | null;
    type: string;
    ip: string | null;
  }[];
  networks: string[];
}

export interface ContainerLogEntry {
  stream: 'stdout' | 'stderr';
  /** RFC 3339 time Docker recorded for the line, when timestamps were requested. */
  timestamp: string | null;
  text: string;
}

export interface PlatformContainerLog {
  source: 'container';
  collectedAt: string;
  entries: ContainerLogEntry[];
}

export interface PlatformImage {
  id: string;
  shortId: string;
  repoTags: string[];
  repoDigests: string[];
  sizeBytes: number;
  sharedSizeBytes: number;
  virtualSizeBytes: number;
  createdAt: string;
  labels: Record<string, string>;
  managed: boolean;
  containers: number;
  runtimeMetadata?: RuntimeImageMetadata | null;
  runtimeMetadataSource?: RuntimeImageMetadataSource | null;
}

export interface PlatformImageDetails {
  image: PlatformImage;
  inspect: unknown;
  relatedContainers: PlatformContainer[];
}

export interface PlatformNetwork {
  id: string;
  shortId: string;
  name: string;
  driver: string;
  scope: string;
  createdAt: string | null;
  internal: boolean;
  attachable: boolean;
  ingress: boolean;
  labels: Record<string, string>;
  managed: boolean;
  containers: string[];
  subnets: string[];
  gateways: string[];
}

export interface PlatformNetworkDetails {
  network: PlatformNetwork;
  inspect: unknown;
  relatedContainers: PlatformContainer[];
}

export interface PlatformContainerDetails {
  container: PlatformContainer;
  inspect: unknown;
  relatedImage: PlatformImage | null;
  relatedNetworks: PlatformNetwork[];
}

export interface PlatformContainerSummary {
  container: Pick<
    PlatformContainer,
    | 'id'
    | 'shortId'
    | 'names'
    | 'state'
    | 'managed'
    | 'orphaned'
    | 'applicationId'
    | 'component'
  >;
  startedAt: string | null;
}

export interface ServiceHealth {
  ok: boolean;
  status: 'healthy' | 'unhealthy' | 'offline';
  message: string;
  details?: Record<string, string | number | boolean | null>;
}

export type ContainerCommandResult = GuestCommandResult;

/** A container command that exited non-zero. */
export class ContainerCommandFailedException extends GuestCommandFailedException {}

/** How current a cached volume size is. */
export type VolumeSizeState =
  /** Measured, and nothing has written to the volume since. */
  | 'measured'
  /** Queued for or in a background measurement; any older estimate is kept. */
  | 'measuring'
  /**
   * Measured once, but the volume may have changed since (a running container
   * writes to it) or the size is older than the cache lifetime; not queued.
   */
  | 'stale'
  /** Needs a measurement, but no helper image is available to run one; any older estimate is kept. */
  | 'unavailable'
  /** Never measured, and no measurement is queued. */
  | 'unknown';

export interface VolumeSizeEstimate {
  volumeName: string;
  /** Bytes the volume used when last measured, or null before the first measurement. */
  bytes: number | null;
  measuredAt: string | null;
  state: VolumeSizeState;
}

export interface PlatformVolumeContainer {
  id: string;
  name: string;
}

export interface PlatformVolume {
  name: string;
  driver: string;
  scope: string;
  createdAt: string | null;
  labels: Record<string, string>;
  managed: boolean;
  /** Device the volume belongs to, from its Rebroid labels. */
  applicationId: string | null;
  /** Device profile the volume stores, when it is not the default profile. */
  profile: string | null;
  /** A Rebroid label names a device that no longer exists. */
  orphaned: boolean;
  /** Containers, running or not, that mount the volume. */
  containers: PlatformVolumeContainer[];
  size: VolumeSizeEstimate;
}
