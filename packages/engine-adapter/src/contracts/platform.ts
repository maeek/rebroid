/** Rows and samples of an engine as plain data, the same for every host. */

export interface ManagedContainerSummary {
  id: string;
  name: string;
  state: string;
  status: string;
}

export interface ContainerResourceUsage {
  cpuUsagePercent: number;
  memoryUsageBytes: number;
  memoryLimitBytes: number | null;
  networkRxBytes: number;
  networkTxBytes: number;
  collectedAt: string;
}

/** One of all the running containers of a host, measured together. */
export interface RunningContainerUsage extends ContainerResourceUsage {
  id: string;
  /** Counters since the container started, as those of the network are. */
  blockReadBytes: number;
  blockWrittenBytes: number;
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

/** The processes of a container, as `ps` on its host reports them. */
export interface ContainerProcesses {
  /** The headings of the columns, which differ between hosts. */
  titles: string[];
  /** One row for each process, with a value for each title. */
  processes: string[][];
}

export interface ContainerLogEntry {
  stream: 'stdout' | 'stderr';
  /** RFC 3339 time Docker recorded for the line, when timestamps were requested. */
  timestamp: string | null;
  text: string;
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

export interface PlatformVolumeContainer {
  id: string;
  name: string;
}

/** A volume as Docker lists it, before size estimates and owner checks. */
export interface InventoryVolume {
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
  /** Containers, running or not, that mount the volume. */
  containers: PlatformVolumeContainer[];
}
