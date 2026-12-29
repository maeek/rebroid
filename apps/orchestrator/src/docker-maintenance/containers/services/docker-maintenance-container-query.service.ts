import { Inject, Injectable } from '@nestjs/common';
import {
  DOCKER_CONTAINER_ACCESS,
  type DockerContainerAccessPort,
} from '../../../docker/contracts/docker-container-access.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../../docker/contracts/docker-platform-containers.port';
import {
  MANAGED_RUNTIMES,
  findOrphans,
  type ManagedRuntimeOwner,
} from '../../../docker/contracts/managed-runtimes.port';
import type { ManagedOwner } from '../../../docker/contracts/resource-labels';
import type { PlatformContainer } from '../../../docker/docker.types';

const machineOf = ({
  kind,
  applicationId,
}: Pick<PlatformContainer, 'applicationId' | 'kind'>): ManagedOwner | null =>
  kind && applicationId ? { kind, id: applicationId } : null;

@Injectable()
export class DockerMaintenanceContainerQueryService {
  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(MANAGED_RUNTIMES)
    private readonly owners: ManagedRuntimeOwner[],
    @Inject(DOCKER_CONTAINER_ACCESS)
    private readonly access: DockerContainerAccessPort,
  ) {}

  async listContainers() {
    const rows = await this.containers.listPlatformContainers();
    return this.markOrphaned(await this.access.markOwnServices(rows));
  }

  async getContainer(id: string) {
    const details = await this.containers.getPlatformContainerDetails(id);
    const [container] = await this.markOrphaned([details.container]);
    return { ...details, container };
  }

  async getContainerSummary(id: string) {
    const summary = await this.containers.getPlatformContainerSummary(id);
    const [container] = await this.markOrphaned([summary.container]);
    return { ...summary, container };
  }

  /** Marks containers whose machine no longer exists. The kind stays out of the API. */
  private async markOrphaned<
    T extends Pick<PlatformContainer, 'applicationId' | 'kind' | 'orphaned'>,
  >(containers: T[]): Promise<Omit<T, 'kind'>[]> {
    const isOrphan = await findOrphans(
      this.owners,
      containers.flatMap((container) => machineOf(container) ?? []),
    );
    return containers.map((container) => {
      const machine = machineOf(container);
      const { kind: _, ...shown } = container;
      return { ...shown, orphaned: machine !== null && isOrphan(machine) };
    });
  }
}
