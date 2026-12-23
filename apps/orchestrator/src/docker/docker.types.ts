import {
  GuestCommandFailedException,
  type GuestCommandResult,
} from '../device-runtime/contracts/device-guest-shell.port';
import type { RedroidContainerProfile } from '../config/redroid-container-profile';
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
  securityProfile: RedroidContainerProfile;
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
  /** The kind of machine it belongs to, from its labels. Not part of the API. */
  kind: string | null;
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

/** A container beside an image, network or volume. An answer passes it on, so it has no kind. */
export type RelatedContainer = Omit<PlatformContainer, 'kind'>;

export interface PlatformImageDetails {
  image: PlatformImage;
  inspect: unknown;
  relatedContainers: RelatedContainer[];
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

export interface PlatformVolumeDetails {
  volume: PlatformVolume;
  inspect: unknown;
  relatedContainers: RelatedContainer[];
}

export interface PlatformNetworkDetails {
  network: PlatformNetwork;
  inspect: unknown;
  relatedContainers: RelatedContainer[];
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
    | 'kind'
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

/**
 * What Rebroid knows about a volume's size. Sizes are measured only when an
 * administrator asks or a scheduled maintenance task runs, never on a read.
 */
export type VolumeSizeState =
  /** Measured at `measuredAt`; the volume may have changed since. */
  | 'measured'
  /** Waiting for or in the running measurement; any older size is kept. */
  | 'measuring'
  /** The last attempt failed (see `failure`); any older size is kept. */
  | 'failed'
  /** Never measured, and no helper image is available to measure with. */
  | 'unavailable'
  /** Never measured. */
  | 'unknown';

interface VolumeSizeFailure {
  /** Why the size helper could not measure the volume. */
  reason: string;
  failedAt: string;
}

export interface VolumeSizeEstimate {
  volumeName: string;
  /** Bytes the volume used when last measured, or null before the first measurement. */
  bytes: number | null;
  measuredAt: string | null;
  state: VolumeSizeState;
  /** Set while the state is `failed`. */
  failure: VolumeSizeFailure | null;
}

/** The outcome of a requested measurement, counted in volumes. */
export interface VolumeSizeMeasurementRequest {
  queued: true;
  volumeCount: number;
}

/** The outcome of stopping the running measurement. */
export interface VolumeSizeMeasurementCancellation {
  /** False when nothing was being measured. */
  cancelled: boolean;
  /** Volumes waiting or being measured when it stopped; they keep their last sizes. */
  volumeCount: number;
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
  /** The kind of machine the volume belongs to, from its labels. Not part of the API. */
  kind: string | null;
  /** Machine the volume belongs to, from its Rebroid labels. */
  applicationId: string | null;
  /** Device profile the volume stores, when it is not the default profile. */
  profile: string | null;
  /** A Rebroid label names a machine that no longer exists. */
  orphaned: boolean;
  /** Containers, running or not, that mount the volume. */
  containers: PlatformVolumeContainer[];
  size: VolumeSizeEstimate;
}
