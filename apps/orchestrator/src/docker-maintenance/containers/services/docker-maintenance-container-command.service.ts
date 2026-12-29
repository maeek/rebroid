import { Inject, Injectable } from '@nestjs/common';
import { AndroidAppsFacadeService } from '../../../android-apps/services/android-apps-facade.service';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type AdmitPlatformContainerChange,
  type DockerPlatformContainersPort,
  type PlatformContainerAction,
} from '../../../docker/contracts/docker-platform-containers.port';

@Injectable()
export class DockerMaintenanceContainerCommandService {
  constructor(
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    private readonly applications: AndroidAppsFacadeService,
  ) {}

  start(id: string) {
    return this.containers.startPlatformContainer(id);
  }

  stop(id: string) {
    return this.containers.stopPlatformContainer(id, this.admit);
  }

  change(id: string, action: PlatformContainerAction) {
    return this.containers.changePlatformContainer(id, action);
  }

  rename(id: string, name: string) {
    return this.containers.renamePlatformContainer(id, name);
  }

  remove(id: string, force: boolean) {
    return this.containers.removePlatformContainer(id, force, this.admit);
  }

  private readonly admit: AdmitPlatformContainerChange = (target, operation) =>
    target.applicationId
      ? this.applications.applyPlatformContainerChange(
          target.applicationId,
          target.id,
          operation,
        )
      : operation();
}
