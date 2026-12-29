import { Inject, Injectable } from '@nestjs/common';
import {
  LOCAL_ENGINE_HOST,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import type { StorageVolumeGroup } from '@rebroid/core/contracts/storage';
import { OperationDeadline } from '../../common/operation-deadline';
import {
  DockerRebroidIdentityService,
  ownSurroundings,
} from '../containers/services/docker-rebroid-identity.service';
import {
  DOCKER_PLATFORM_VOLUMES,
  type DockerPlatformVolumesPort,
} from '../contracts/docker-platform-volumes.port';
import type {
  DockerStorage,
  DockerStoragePort,
  OwnMount,
} from '../contracts/docker-storage.port';
import { fromLocalEngine } from '../hosts/engine-errors';
import { LOCAL_ENGINE_PORTS } from '../hosts/local-engine-ports';
import type { PlatformVolume } from '../docker.types';

const inspectTimeoutMs = 4_000;

/** One group for each kind of machine, and one for the volumes that belong to none. */
const groupsOf = (volumes: readonly PlatformVolume[]) => {
  const groups = new Map<string | null, StorageVolumeGroup>();
  for (const { kind, size } of volumes) {
    const group = groups.get(kind) ?? {
      kind,
      count: 0,
      bytes: 0,
      unmeasured: 0,
    };
    group.count += 1;
    if (size.bytes === null) group.unmeasured += 1;
    else group.bytes += size.bytes;
    groups.set(kind, group);
  }
  return [...groups.values()];
};

@Injectable()
export class DockerStorageService implements DockerStoragePort {
  constructor(
    @Inject(LOCAL_ENGINE_PORTS) private readonly ports: EnginePorts,
    @Inject(DOCKER_PLATFORM_VOLUMES)
    private readonly volumes: DockerPlatformVolumesPort,
    private readonly rebroid: DockerRebroidIdentityService,
  ) {}

  get inContainer() {
    return ownSurroundings.inContainer();
  }

  async read(): Promise<DockerStorage> {
    const [info, volumes, ownMounts] = await Promise.all([
      fromLocalEngine(this.ports.system.info(LOCAL_ENGINE_HOST)),
      this.volumes.listPlatformVolumes(),
      this.ownMounts(),
    ]);
    const own = new Set(ownMounts?.map(({ volume }) => volume));
    return {
      dataRoot: info.dataRoot ?? null,
      storageDriver: info.storageDriver ?? null,
      ownMounts,
      volumes: groupsOf(volumes.filter(({ name }) => !own.has(name))),
    };
  }

  private async ownMounts(): Promise<OwnMount[] | null> {
    const mounts = await this.rebroid.ownMounts({
      deadline: new OperationDeadline(inspectTimeoutMs),
    });
    if (!mounts) return this.inContainer ? null : [];
    return mounts.map(({ Type, Name, Source, Destination }) => ({
      path: Destination,
      hostPath: Source,
      volume: Type === 'volume' && Name ? Name : null,
    }));
  }
}
