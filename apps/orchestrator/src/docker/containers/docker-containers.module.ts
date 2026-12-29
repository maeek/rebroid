import { Module } from '@nestjs/common';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { LocalEnginePortsModule } from '../hosts/local-engine-ports';
import { DockerImagesModule } from '../images/docker-images.module';
import { DockerResourcesModule } from '../resources/docker-resources.module';
import { DockerContainerArchiveService } from './services/docker-container-archive.service';
import { DockerContainerAccessService } from './services/docker-container-access.service';
import { DockerContainerExecService } from './services/docker-container-exec.service';
import { DockerContainerTerminalService } from './services/docker-container-terminal.service';
import { DockerContainerLifecycleService } from './services/docker-container-lifecycle.service';
import { DockerContainerProvisioningService } from './services/docker-container-provisioning.service';
import { DockerManagedContainerService } from './services/docker-managed-container.service';
import { DockerPlatformContainersService } from './services/docker-platform-containers.service';
import { DockerRebroidIdentityService } from './services/docker-rebroid-identity.service';
import { DockerWorkloadContainersService } from './services/docker-workload-containers.service';
import { DEVICE_GUEST_FILES } from '../../device-runtime/contracts/device-guest-files.port';
import { DOCKER_CONTAINER_ACCESS } from '../contracts/docker-container-access.port';
import { DOCKER_CONTAINER_TERMINAL } from '../contracts/docker-container-terminal.port';
import { DOCKER_CONTAINER_LIFECYCLE } from '../contracts/docker-container-lifecycle.port';
import { DOCKER_CONTAINER_PROVISIONING } from '../contracts/docker-container-provisioning.port';
import { DOCKER_PLATFORM_CONTAINERS } from '../contracts/docker-platform-containers.port';
import { DOCKER_WORKLOAD_CONTAINERS } from '../contracts/docker-workload-containers.port';
import { MANAGED_CONTAINERS } from '../contracts/managed-containers.port';
import { ManagedRuntimesModule } from '../contracts/managed-runtimes.module';

import { DOCKER_GAPPS_WORKER } from '../contracts/docker-gapps-worker.port';
import { DockerGappsWorkerService } from './services/docker-gapps-worker.service';
import { DockerDeviceRuntimeObservationService } from './services/docker-device-runtime-observation.service';
import { DEVICE_RUNTIME_OBSERVATION } from '../../device-runtime/contracts/device-runtime-observation.port';
import { DEVICE_GUEST_SHELL } from '../../device-runtime/contracts/device-guest-shell.port';
import { DEVICE_RUNTIME_LOOKUP } from '../../device-runtime/contracts/device-runtime-lookup.port';
import { DEVICE_RUNTIME_LIFECYCLE } from '../../device-runtime/contracts/device-runtime-lifecycle.port';

@Module({
  imports: [
    DockerEngineModule,
    DockerImagesModule,
    DockerResourcesModule,
    LocalEnginePortsModule,
    ManagedRuntimesModule,
  ],
  providers: [
    DockerGappsWorkerService,
    { provide: DOCKER_GAPPS_WORKER, useExisting: DockerGappsWorkerService },
    DockerContainerAccessService,
    DockerContainerArchiveService,
    DockerContainerExecService,
    DockerContainerTerminalService,
    DockerContainerLifecycleService,
    DockerContainerProvisioningService,
    DockerManagedContainerService,
    DockerPlatformContainersService,
    DockerRebroidIdentityService,
    DockerWorkloadContainersService,
    DockerDeviceRuntimeObservationService,
    { provide: DEVICE_GUEST_SHELL, useExisting: DockerContainerExecService },
    {
      provide: DEVICE_RUNTIME_OBSERVATION,
      useExisting: DockerDeviceRuntimeObservationService,
    },
    {
      provide: DEVICE_RUNTIME_LOOKUP,
      useExisting: DockerDeviceRuntimeObservationService,
    },
    {
      provide: DEVICE_GUEST_FILES,
      useExisting: DockerContainerArchiveService,
    },
    {
      provide: DOCKER_CONTAINER_ACCESS,
      useExisting: DockerContainerAccessService,
    },
    {
      provide: DOCKER_CONTAINER_TERMINAL,
      useExisting: DockerContainerTerminalService,
    },
    {
      provide: DOCKER_CONTAINER_LIFECYCLE,
      useExisting: DockerContainerLifecycleService,
    },
    {
      provide: DEVICE_RUNTIME_LIFECYCLE,
      useExisting: DockerContainerLifecycleService,
    },
    {
      provide: DOCKER_CONTAINER_PROVISIONING,
      useExisting: DockerContainerProvisioningService,
    },
    {
      provide: DOCKER_PLATFORM_CONTAINERS,
      useExisting: DockerPlatformContainersService,
    },
    {
      provide: DOCKER_WORKLOAD_CONTAINERS,
      useExisting: DockerWorkloadContainersService,
    },
    { provide: MANAGED_CONTAINERS, useExisting: DockerManagedContainerService },
  ],
  exports: [
    DEVICE_RUNTIME_OBSERVATION,
    DEVICE_RUNTIME_LOOKUP,
    DEVICE_RUNTIME_LIFECYCLE,
    DEVICE_GUEST_SHELL,
    DOCKER_GAPPS_WORKER,
    DockerContainerArchiveService,
    DockerContainerExecService,
    DockerContainerLifecycleService,
    DockerContainerProvisioningService,
    DockerPlatformContainersService,
    DEVICE_GUEST_FILES,
    DOCKER_CONTAINER_ACCESS,
    DOCKER_CONTAINER_TERMINAL,
    DOCKER_CONTAINER_LIFECYCLE,
    DOCKER_CONTAINER_PROVISIONING,
    DOCKER_PLATFORM_CONTAINERS,
    DOCKER_WORKLOAD_CONTAINERS,
    MANAGED_CONTAINERS,
  ],
})
export class DockerContainersModule {}
