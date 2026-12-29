import { Inject, Injectable } from '@nestjs/common';
import type {
  ContainerCopy,
  ContainerSettings,
  CopyContainer,
  StartContainerEdit,
  StartedContainerUpdate,
} from '@rebroid/core/contracts/docker';
import {
  DOCKER_HOSTS,
  explainedChange,
  type DockerHostsPort,
} from '../../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../../docker/contracts/docker-platform-containers.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';
import { AutomaticUpdateSettingsService } from '../../automatic-updates/automatic-update-settings.service';
import { isLocalHost } from '../../hosts/docker-host-id';
import { remoteChange, remoteRead } from '../../hosts/remote-answers';
import { DockerContainerUpdateService } from './docker-container-update.service';

/**
 * Edits and copies the ordinary containers of any host. A request holds the
 * values of variables, so it is never logged.
 */
@Injectable()
export class DockerContainerEditService {
  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    private readonly updates: DockerContainerUpdateService,
    private readonly automatic: AutomaticUpdateSettingsService,
  ) {}

  async settings(hostId: string, id: string): Promise<ContainerSettings> {
    return explainedChange(
      isLocalHost(hostId)
        ? this.containers.getPlatformContainerSettings(id)
        : remoteRead(this.remoteContainers(hostId).settings({ hostId, id })),
    );
  }

  /** Its progress is read like that of an update. */
  async start(
    hostId: string,
    { containerId, ...edit }: StartContainerEdit,
  ): Promise<StartedContainerUpdate> {
    if (!isLocalHost(hostId))
      return explainedChange(
        remoteChange(
          this.remoteContainers(hostId).startEdit(
            { hostId, id: containerId },
            edit,
          ),
        ),
      );
    return explainedChange(
      this.admission.admit('upload', async () => {
        const started = await this.containers.startPlatformContainerEdit(
          containerId,
          edit,
        );
        this.updates.trackUntilEnded(started.id);
        return started;
      }),
    );
  }

  async copy(
    hostId: string,
    id: string,
    copy: CopyContainer,
  ): Promise<ContainerCopy> {
    const copied = await explainedChange(
      isLocalHost(hostId)
        ? this.admission.admit('upload', () =>
            this.containers.copyPlatformContainer(id, copy),
          )
        : remoteChange(
            this.remoteContainers(hostId).copy({ hostId, id }, copy),
          ),
    );
    await this.automatic.forget(hostId, copy.name);
    return copied;
  }

  private remoteContainers(hostId: string) {
    return this.hosts.remote(hostId).ports.containers;
  }
}
