import { vi } from 'vitest';
import { DockerContainerLifecycleService } from '../containers/services/docker-container-lifecycle.service';
import {
  DockerRebroidIdentityService,
  ownSurroundings,
} from '../containers/services/docker-rebroid-identity.service';
import { DockerWorkloadContainersService } from '../containers/services/docker-workload-containers.service';
import { openFakeEngine } from './fake-container-engine';

/** The real port on a fake engine, for an orchestrator that runs outside a container. */
export const openWorkloadContainers = async () => {
  vi.spyOn(ownSurroundings, 'inContainer').mockReturnValue(false);
  vi.spyOn(ownSurroundings, 'mountInfo').mockReturnValue('');
  const world = await openFakeEngine();
  const lifecycle = new DockerContainerLifecycleService(world.engine);
  const port = new DockerWorkloadContainersService(
    world.engine,
    lifecycle,
    new DockerRebroidIdentityService(world.engine, lifecycle, world.config),
  );
  return { ...world, port };
};
