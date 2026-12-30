import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ownContainerIdFromMounts } from '@rebroid/engine-adapter';
import type Dockerode from 'dockerode';
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  rebroidContainerOf,
  type RebroidIdentity,
} from '../../utils/protected-container';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';

/** What the orchestrator can tell about the place it runs in. */
export const ownSurroundings = {
  inContainer: () =>
    existsSync('/.dockerenv') || existsSync('/run/.containerenv'),
  mountInfo: () => {
    try {
      return readFileSync('/proc/self/mountinfo', 'utf8');
    } catch {
      return '';
    }
  },
};

const holds = (folder: string, path: string) => {
  const inside = relative(folder, path);
  return inside !== '..' && !inside.startsWith('../');
};

/** Finds Rebroid's own container, which most of its others are recognised by. */
@Injectable()
export class DockerRebroidIdentityService {
  private inspect: Dockerode.ContainerInspectInfo | null = null;

  constructor(
    private readonly engine: DockerEngineService,
    private readonly lifecycle: DockerContainerLifecycleService,
    private readonly config: ConfigService,
  ) {}

  /** Null when the orchestrator runs in a container that the engine does not know. */
  async read(options: DockerOperationOptions): Promise<RebroidIdentity | null> {
    const own = await this.ownContainer(options);
    if (!own && ownSurroundings.inContainer()) return null;
    return {
      container:
        own && rebroidContainerOf(own, this.engine.orchestratorHostname),
      displaySidecar: {
        id: this.config.get<string>('app.displaySidecar.containerId'),
        name: this.config.getOrThrow<string>(
          'app.displaySidecar.containerName',
        ),
      },
    };
  }

  /** What is mounted in Rebroid's own container, or null where `read` answers null or it runs in none. */
  async ownMounts(options: DockerOperationOptions) {
    return (await this.ownContainer(options))?.Mounts ?? null;
  }

  /**
   * Names of the other running containers that mount what Rebroid's own has at
   * this path. Empty where it runs in none.
   */
  async runningContainersSharing(path: string): Promise<string[]> {
    const own = await this.ownContainer({});
    const [mount] = (own?.Mounts ?? [])
      .filter(({ Destination }) => holds(Destination, path))
      .sort((a, b) => b.Destination.length - a.Destination.length);
    if (!own || !mount) return [];
    const containers = await this.engine.read(
      (signal) => this.engine.docker.listContainers({ abortSignal: signal }),
      'List running containers',
    );
    // A list names a volume but not where it is, and a folder has no name.
    return containers
      .filter(
        ({ Id, Mounts }) =>
          Id !== own.Id &&
          Mounts.some(({ Name, Source }) =>
            mount.Name ? Name === mount.Name : Source === mount.Source,
          ),
      )
      .map(({ Id, Names }) => Names?.[0]?.replace(/^\//, '') ?? Id);
  }

  // A container's id and mounts cannot change, so a success is kept. A failure is not.
  private async ownContainer(options: DockerOperationOptions) {
    this.inspect ??= await this.findOwnContainer(options);
    return this.inspect;
  }

  private async findOwnContainer(options: DockerOperationOptions) {
    const hostname = this.engine.orchestratorHostname;
    const byMounts = ownContainerIdFromMounts(ownSurroundings.mountInfo());
    // Docker names a container's host after its id unless told otherwise.
    const byHostname = /^[0-9a-f]{12,64}$/.test(hostname) ? hostname : null;
    for (const id of [byHostname, byMounts]) {
      if (!id) continue;
      const inspect = await this.lifecycle
        .inspectContainer(id, options)
        .catch((error: unknown) => {
          if (this.engine.isDockerNotFound(error)) return null;
          throw error;
        });
      if (inspect?.Id.startsWith(id)) return inspect;
    }
    return null;
  }
}
