import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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

/** The ports of the engine Rebroid itself runs on. */
export const LOCAL_ENGINE_PORTS = Symbol('LOCAL_ENGINE_PORTS');

/** A resource of the engine Rebroid itself runs on. */
export const localRef = (id: string): EngineRef => ({
  hostId: LOCAL_ENGINE_HOST,
  id,
});

type GuardedEngine = Pick<
  DockerEngineService,
  'orchestratorHostname' | 'resourcePrefix'
>;

/** Keeps Rebroid from cutting itself and its services off. */
export const localEngineGuard = (
  { orchestratorHostname, resourcePrefix }: GuardedEngine,
  config: Pick<ConfigService, 'get'>,
): EngineGuard => ({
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
      {
        id: container.Id,
        name: container.Name?.replace(/^\//, '') || container.Id,
        hostname: container.Config?.Hostname || null,
        image: container.Config?.Image ?? container.Image,
        labels: container.Config?.Labels ?? {},
      },
      {
        orchestratorHostname,
        displaySidecar: {
          id: config.get<string>('app.displaySidecar.containerId'),
          name:
            config.get<string>('app.displaySidecar.containerName') ??
            `${resourcePrefix}-display-sidecar`,
        },
      },
    ),
  // The labels alone refuse nothing here: the platform services ask the owners.
  labelled: () => null,
});

export const createLocalEnginePorts = (
  engine: DockerEngineService,
  inventory: DockerInventoryService,
  config: ConfigService,
): EnginePorts =>
  localEnginePorts({
    hostId: LOCAL_ENGINE_HOST,
    engine,
    inventory,
    guard: localEngineGuard(engine, config),
    retryRemoval: true,
  });

@Module({
  imports: [DockerEngineModule, DockerInventoryModule],
  providers: [
    {
      provide: LOCAL_ENGINE_PORTS,
      inject: [DockerEngineService, DockerInventoryService, ConfigService],
      useFactory: createLocalEnginePorts,
    },
  ],
  exports: [LOCAL_ENGINE_PORTS],
})
export class LocalEnginePortsModule {}
