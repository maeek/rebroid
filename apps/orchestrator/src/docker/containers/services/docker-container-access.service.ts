import { Injectable } from '@nestjs/common';
import type { DockerContainerAccess } from '@rebroid/core/contracts/docker';
import { commandRefusalOf, withVolumeHostPaths } from '@rebroid/engine-adapter';
import type Dockerode from 'dockerode';
import { OperationDeadline } from '../../../common/operation-deadline';
import type {
  DockerContainerAccessPort,
  ListedContainer,
} from '../../contracts/docker-container-access.port';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import { managedOwnerOf, platformKind } from '../../contracts/resource-labels';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import {
  factsOfInspect,
  ownNameOf,
  protectionOf,
  type RebroidIdentity,
} from '../../utils/protected-container';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { DockerRebroidIdentityService } from './docker-rebroid-identity.service';

const readTimeoutMs = 10_000;
/** The list waits only this long to learn which rows are Rebroid's own. */
const listTimeoutMs = 2_000;

/** A machine's container carries Rebroid's labels too, but it is no service. */
const belongsToMachine = (labels: Record<string, string>) => {
  const owner = managedOwnerOf(labels);
  return owner !== null && owner.kind !== platformKind;
};

/** Tells Rebroid's own containers from others, and which ones lead to the host. */
@Injectable()
export class DockerContainerAccessService implements DockerContainerAccessPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly lifecycle: DockerContainerLifecycleService,
    private readonly rebroid: DockerRebroidIdentityService,
  ) {}

  async read(containerId: string, signal?: AbortSignal) {
    const options = { signal, deadline: new OperationDeadline(readTimeoutMs) };
    return this.of(
      await this.lifecycle.inspectContainer(containerId, options),
      options,
    );
  }

  /** The same for a container that was inspected already. */
  async of(
    inspect: Dockerode.ContainerInspectInfo,
    options: DockerOperationOptions = {
      deadline: new OperationDeadline(readTimeoutMs),
    },
  ): Promise<DockerContainerAccess | null> {
    const identity = await this.rebroid.read(options);
    if (!identity) return null;
    const [ownService, mounted] = await Promise.all([
      this.isInspectedOwnService(inspect, identity, options),
      withVolumeHostPaths(inspect, (name) =>
        this.lifecycle.findVolume(name, options),
      ),
    ]);
    return {
      ownService,
      hostAccess: commandRefusalOf(
        mounted,
        identity.container,
        this.engine.localSocketPath,
      ),
    };
  }

  private async isInspectedOwnService(
    inspect: Dockerode.ContainerInspectInfo,
    identity: RebroidIdentity,
    options: DockerOperationOptions,
  ) {
    const find = async (
      reference: string,
    ): Promise<Dockerode.ContainerInspectInfo | null> =>
      this.lifecycle
        .inspectContainer(reference, options)
        .catch((error: unknown) => {
          if (this.engine.isDockerNotFound(error)) return null;
          throw error;
        });
    const protection = await protectionOf(
      factsOfInspect(inspect),
      identity,
      async (reference) => {
        const joined = await find(reference);
        return joined && factsOfInspect(joined);
      },
    );
    return (
      protection !== null && !belongsToMachine(inspect.Config?.Labels ?? {})
    );
  }

  async markOwnServices<Row extends ListedContainer>(rows: readonly Row[]) {
    const options = { deadline: new OperationDeadline(listTimeoutMs) };
    const identity = await this.rebroid.read(options).catch(() => null);
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        ownService: await this.isOwnService(row, identity, options),
      })),
    );
  }

  private async isOwnService(
    row: ListedContainer,
    identity: RebroidIdentity | null,
    options: DockerOperationOptions,
  ) {
    if (belongsToMachine(row.labels)) return false;
    if (!identity) return true;
    const facts = {
      id: row.id,
      name: ownNameOf(row.names) ?? '',
      hostname: null,
      labels: row.labels,
      image: row.image,
      namespaceModes: [],
    };
    if (await protectionOf(facts, identity, async () => null)) return true;
    // Every container has a network, also `none`, except one that shares the
    // network of another. The list does not say whose.
    if (row.networks.length > 0) return false;
    try {
      const inspect = await this.lifecycle.inspectContainer(row.id, options);
      return await this.isInspectedOwnService(inspect, identity, options);
    } catch {
      return true;
    }
  }
}
