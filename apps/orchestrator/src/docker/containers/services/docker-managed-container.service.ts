import { Injectable } from '@nestjs/common';
import {
  ManagedContainers,
  type ManagedContainerCreation,
} from '@rebroid/engine-adapter';
import type {
  ManagedContainerNetwork,
  ManagedContainerSpec,
  ManagedContainersPort,
} from '../../contracts/managed-containers.port';
import type { ManagedOwner } from '../../contracts/resource-labels';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { fromLocalEngine } from '../../hosts/engine-errors';
import { DockerImageRuntimeService } from '../../images/services/docker-image-runtime.service';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';

/** The containers of machines on Rebroid's own host, and the public port for the kinds outside Android. */
@Injectable()
export class DockerManagedContainerService implements ManagedContainersPort {
  private readonly containers: ManagedContainers;

  constructor(
    engine: DockerEngineService,
    images: DockerImageRuntimeService,
    lifecycle: DockerContainerLifecycleService,
  ) {
    this.containers = new ManagedContainers(engine, lifecycle, (image) =>
      images.ensureImage(image),
    );
  }

  /** Creates the container, or returns the one of the same owner that has its name. */
  createContainer(spec: ManagedContainerCreation) {
    return fromLocalEngine(this.containers.createContainer(spec));
  }

  create(spec: ManagedContainerSpec) {
    return fromLocalEngine(this.containers.create(spec));
  }

  start(owner: ManagedOwner) {
    return fromLocalEngine(this.containers.start(owner));
  }

  stop(owner: ManagedOwner, timeoutSeconds: number) {
    return fromLocalEngine(this.containers.stop(owner, timeoutSeconds));
  }

  remove(owner: ManagedOwner) {
    return fromLocalEngine(this.containers.remove(owner));
  }

  inspect(owner: ManagedOwner) {
    return fromLocalEngine(this.containers.inspect(owner));
  }

  list(kind: string) {
    return fromLocalEngine(this.containers.list(kind));
  }

  createNetwork(owner: ManagedOwner, network: ManagedContainerNetwork) {
    return fromLocalEngine(this.containers.createNetwork(owner, network));
  }

  removeNetwork(owner: ManagedOwner) {
    return fromLocalEngine(this.containers.removeNetwork(owner));
  }

  createVolume(owner: ManagedOwner, name: string) {
    return fromLocalEngine(this.containers.createVolume(owner, name));
  }

  removeVolume(owner: ManagedOwner, name: string) {
    return fromLocalEngine(this.containers.removeVolume(owner, name));
  }
}
