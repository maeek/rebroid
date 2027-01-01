import type { ContainerMountInput } from '@rebroid/core/contracts/docker';
import type { EngineRef } from '@rebroid/engine-adapter/contracts';

/** The id of Rebroid's own host in a ref. */
export { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';

export const DOCKER_ORDINARY_RESOURCES = Symbol('DOCKER_ORDINARY_RESOURCES');

/**
 * The Docker resources of any host that are not Rebroid's: neither its own
 * services, networks, volumes and images, nor those of its machines, nor what
 * a machine left behind. Every method refuses Rebroid's and answers with the
 * full id. What makes a resource Rebroid's is set when it is created, so a
 * change of that id cannot reach another one in the meantime.
 */
export interface DockerOrdinaryResourcesPort {
  container(ref: EngineRef): Promise<string>;
  /** One to connect a container to or detach it from. */
  network(ref: EngineRef): Promise<string>;
  /** One that Rebroid's own containers do not use either, also while they are off. */
  unusedNetwork(ref: EngineRef): Promise<string>;
  unusedVolume(ref: EngineRef): Promise<string>;
  unusedImage(ref: EngineRef): Promise<string>;
  /** Refuses a name that Rebroid's own services start from, which a pull or a build would give to another image. */
  assertImageName(reference: string): void;
  /**
   * Refuses mounts that the container does not have yet and that lead to the
   * host, its container engine or data of Rebroid. What it has can stay.
   */
  assertMounts(
    container: EngineRef,
    mounts: readonly ContainerMountInput[],
  ): Promise<void>;
}
