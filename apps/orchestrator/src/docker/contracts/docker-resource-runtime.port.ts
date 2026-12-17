import type Dockerode from 'dockerode';
import type {
  ContainerResourceUsage,
  ManagedContainerResourceSample,
  ManagedContainerSummary,
} from '../docker.types';

export const DOCKER_RESOURCE_RUNTIME = Symbol('DOCKER_RESOURCE_RUNTIME');

export interface DockerResourceRuntimePort {
  readonly inventoryRevision: number;
  engineSummary(): Promise<{
    id?: string;
    name?: string;
    serverVersion?: string;
    operatingSystem?: string;
    dockerRootDir?: string;
    cgroupVersion?: string;
    cgroupDriver?: string;
    kernelVersion?: string;
    securityOptions: string[];
  }>;
  hostCapacity(): Promise<{
    memoryBytes: number | null;
    cpuCores: number | null;
    dockerRootDir: string | null;
  }>;
  /** Creates or reuses the app's volume, labelled with the app and profile it holds. */
  createVolume(
    applicationId: string,
    volumeName: string,
    profileName?: string | null,
  ): Promise<Dockerode.Volume | Dockerode.VolumeCreateResponse>;
  removeVolume(volumeName: string): Promise<void>;
  inspectVolume(
    volumeName: string,
  ): Promise<Dockerode.VolumeInspectInfo | null>;
  /** Recent inventory for the system overview. */
  listManagedContainers(): Promise<ManagedContainerSummary[]>;
  getContainerResourceUsage(
    containerId: string,
  ): Promise<ContainerResourceUsage>;
  getManagedContainerResourceUsage(
    containers: ManagedContainerSummary[],
  ): Promise<ManagedContainerResourceSample>;
}
