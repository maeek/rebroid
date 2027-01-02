import { Module } from '@nestjs/common';
import { localEnginePorts, type EngineGuard } from '@rebroid/engine-adapter';
import {
  LOCAL_ENGINE_HOST,
  type EnginePorts,
  type EngineRef,
} from '@rebroid/engine-adapter/contracts';
import { DockerEngineModule } from '../engine/docker-engine.module';
import { DockerEngineService } from '../engine/services/docker-engine.service';
import { DockerInventoryModule } from '../inventory/docker-inventory.module';
import { DockerInventoryService } from '../inventory/docker-inventory.service';
import { platformNetworkDetachRefusal } from '../networks/utils/platform-network-detach-policy';
import { DockerVolumeArchiveModule } from '../volumes/docker-volume-archive.module';
import { DockerHelperImageService } from '../volumes/services/docker-helper-image.service';

/** The ports of the engine Rebroid itself runs on. */
export const LOCAL_ENGINE_PORTS = Symbol('LOCAL_ENGINE_PORTS');

/** A resource of the engine Rebroid itself runs on. */
export const localRef = (id: string): EngineRef => ({
  hostId: LOCAL_ENGINE_HOST,
  id,
});

/** Keeps Rebroid from stopping itself and from taking its networks apart. */
export const localEngineGuard = ({
  orchestratorHostname,
}: Pick<DockerEngineService, 'orchestratorHostname'>): EngineGuard => ({
  container: ({ Id, Config }) =>
    Id.startsWith(orchestratorHostname) ||
    Config?.Hostname === orchestratorHostname
      ? 'The orchestrator container cannot change its own state.'
      : null,
  networkDetach: (network, container) =>
    platformNetworkDetachRefusal(
      {
        name: network.Name,
        driver: network.Driver,
        labels: network.Labels ?? {},
      },
      { labels: container.Config?.Labels ?? {} },
    ),
  // The labels alone refuse nothing here: the platform services ask the owners.
  labelled: () => null,
});

const missingVolumeHelper =
  'Volume sizes cannot be measured: this orchestrator has no helper image. Run the orchestrator in its container, or set BACKUP_HELPER_IMAGE and restart it.';

export const createLocalEnginePorts = (
  engine: DockerEngineService,
  inventory: DockerInventoryService,
  helperImage?: Pick<DockerHelperImageService, 'resolve'>,
): EnginePorts =>
  localEnginePorts({
    hostId: LOCAL_ENGINE_HOST,
    engine,
    inventory,
    guard: localEngineGuard(engine),
    retryRemoval: true,
    volumeSizeHelper: helperImage && {
      image: () => helperImage.resolve(),
      missing: missingVolumeHelper,
    },
  });

@Module({
  imports: [
    DockerEngineModule,
    DockerInventoryModule,
    DockerVolumeArchiveModule,
  ],
  providers: [
    {
      provide: LOCAL_ENGINE_PORTS,
      inject: [
        DockerEngineService,
        DockerInventoryService,
        DockerHelperImageService,
      ],
      useFactory: createLocalEnginePorts,
    },
  ],
  exports: [LOCAL_ENGINE_PORTS],
})
export class LocalEnginePortsModule {}
