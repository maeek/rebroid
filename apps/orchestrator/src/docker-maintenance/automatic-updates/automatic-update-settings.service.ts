import { Inject, Injectable } from '@nestjs/common';
import type {
  AutomaticUpdate,
  SetAutomaticUpdate,
} from '@rebroid/core/contracts/docker';
import {
  lastingUpdateRefusal,
  type PlatformContainer,
  type UpdatableContainer,
} from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import {
  DOCKER_HOSTS,
  explainedChange,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type DockerPlatformContainersPort,
} from '../../docker/contracts/docker-platform-containers.port';
import { isLocalHost } from '../hosts/docker-host-id';
import { remoteRead } from '../hosts/remote-answers';
import { AutomaticUpdatesRepository } from './automatic-updates.repository';
import type { ContainerAutomaticUpdate } from './container-automatic-update.entity';

type NamedContainer = Pick<PlatformContainer, 'id' | 'names'>;

/** Its own name. A link of Docker gives it another one below that of its partner. */
export const ownNameOf = ({ names }: Pick<NamedContainer, 'names'>) =>
  names.find((name) => !name.includes('/'));

/** Which containers Rebroid updates by itself. The choice belongs to the name of a container on its host. */
@Injectable()
export class AutomaticUpdateSettingsService {
  constructor(
    private readonly repository: AutomaticUpdatesRepository,
    @Inject(DOCKER_PLATFORM_CONTAINERS)
    private readonly containers: DockerPlatformContainersPort,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {}

  /** Adds to the containers of a host whether each is updated by itself. */
  async withAutomatic<Row extends NamedContainer>(
    hostId: string,
    rows: Row[],
  ): Promise<(Row & { automaticUpdate: boolean })[]> {
    const names = new Set(
      (await this.repository.ofHost(hostId))
        .filter(({ enabled }) => enabled)
        .map(({ containerName }) => containerName),
    );
    return rows.map((row) => ({
      ...row,
      automaticUpdate: row.names.some((name) => names.has(name)),
    }));
  }

  /** Adds to the details of a container what is set for it and what came of it. */
  async withSetting<Details extends { container: NamedContainer }>(
    hostId: string,
    details: Details,
  ): Promise<Details & { automaticUpdate: AutomaticUpdate | null }> {
    const { names } = details.container;
    const row = (await this.repository.ofHost(hostId)).find(
      ({ containerName }) => names.includes(containerName),
    );
    return { ...details, automaticUpdate: row ? this.viewOf(row) : null };
  }

  /** Refuses to turn it on for a container that can never be updated. */
  async set(
    hostId: string,
    id: string,
    { enabled, delayDays }: SetAutomaticUpdate,
  ): Promise<AutomaticUpdate> {
    const { container, refusal } = await explainedChange(
      this.describe(hostId, id, enabled),
    );
    if (refusal !== null)
      throw new RequestRejectedError(
        'conflict',
        refusal,
        'docker_change_failed',
      );
    const key = { hostId, containerName: ownNameOf(container) ?? container.id };
    await this.repository.set({
      ...key,
      containerId: container.id,
      enabled,
      delayDays,
    });
    const row = await this.repository.find(key);
    if (!row)
      throw new RequestRejectedError(
        'conflict',
        'This container was changed in the meantime.',
      );
    return this.viewOf(row);
  }

  /** Renames a container, and the choice follows it. */
  async whileRenaming<T>(
    hostId: string,
    id: string,
    name: string,
    change: () => Promise<T>,
  ): Promise<T> {
    const containerName = await this.nameOf(hostId, id);
    const renamed = await change();
    if (containerName !== null && containerName !== name)
      await this.repository.rename({ hostId, containerName }, name);
    return renamed;
  }

  /** Removes a container, and the choice with it. */
  async whileRemoving<T>(
    hostId: string,
    id: string,
    change: () => Promise<T>,
  ): Promise<T> {
    const containerName = await this.nameOf(hostId, id);
    const removed = await change();
    if (containerName !== null)
      await this.repository.forget({ hostId, containerName });
    return removed;
  }

  /** A new container does not take over what was set for an earlier one of its name. */
  forget(hostId: string, containerName: string): Promise<void> {
    return this.repository.forget({ hostId, containerName });
  }

  /** All containers of a host, also those that cannot be updated. */
  async containersOf(hostId: string): Promise<PlatformContainer[]> {
    return isLocalHost(hostId)
      ? this.containers.listPlatformContainers()
      : remoteRead(this.hosts.remote(hostId).inventory.listContainers());
  }

  /** A container as its engine sees it now. */
  read(hostId: string, id: string) {
    return isLocalHost(hostId)
      ? this.containers.getPlatformContainerDetails(id)
      : remoteRead(
          this.hosts.remote(hostId).ports.containers.inspect({ hostId, id }),
        );
  }

  private viewOf(row: ContainerAutomaticUpdate): AutomaticUpdate {
    const { enabled, delayDays, checkedAt, message } = row;
    return {
      enabled,
      delayDays,
      checkedAt: checkedAt?.toISOString() ?? null,
      result: this.repository.resultOf(row),
      message,
    };
  }

  /** Turning it off needs no look at whether the container may be changed. */
  private async describe(hostId: string, id: string, enabled: boolean) {
    if (!enabled)
      return {
        container: (await this.read(hostId, id)).container,
        refusal: null,
      };
    if (isLocalHost(hostId)) {
      const ordinary = await this.containers.ordinaryContainer(id);
      const { container, inspect } = await this.read(hostId, ordinary);
      return { container, refusal: refusalOf(inspect) };
    }
    const { container, inspect } = await this.read(hostId, id);
    if (container.kind !== null) return { container, refusal: ofMachine };
    const { refusal } = await remoteRead(
      this.hosts
        .remote(hostId)
        .ports.containers.changeTarget({ hostId, id: container.id }),
    );
    return { container, refusal: refusal ?? refusalOf(inspect) };
  }

  /** The name of a container that may have a choice, or null. No change fails because it is not found. */
  private async nameOf(hostId: string, id: string): Promise<string | null> {
    const rows = await this.repository.ofHost(hostId);
    if (rows.length === 0) return null;
    const containers = await this.containersOf(hostId).catch(() => []);
    const container =
      containers.find((one) => one.id === id || one.names.includes(id)) ??
      containers.find((one) => one.id.startsWith(id));
    const kept = rows.find(({ containerName }) =>
      container?.names.includes(containerName),
    );
    return kept?.containerName ?? null;
  }
}

const ofMachine =
  'This container belongs to a machine, so it is not updated by itself.';

const refusalOf = (inspect: unknown) =>
  lastingUpdateRefusal(inspect as UpdatableContainer);
