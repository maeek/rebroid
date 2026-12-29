import type { DockerContainerAccess } from '@rebroid/core/contracts/docker';
import type { PlatformContainer } from '../docker.types';

export const DOCKER_CONTAINER_ACCESS = Symbol('DOCKER_CONTAINER_ACCESS');

/** What tells one of Rebroid's own services, from a row of the container list. */
export type ListedContainer = Pick<
  PlatformContainer,
  'id' | 'names' | 'labels' | 'image' | 'networks'
>;

export interface DockerContainerAccessPort {
  /**
   * What an administrator may do in a container of Rebroid's own host. Null
   * while Rebroid cannot tell which containers are its own.
   */
  read(
    containerId: string,
    signal?: AbortSignal,
  ): Promise<DockerContainerAccess | null>;
  /**
   * Marks Rebroid's own services among rows of the container list. A row that
   * cannot be told from them counts as one.
   */
  markOwnServices<Row extends ListedContainer>(
    rows: readonly Row[],
  ): Promise<(Row & { ownService: boolean })[]>;
}
