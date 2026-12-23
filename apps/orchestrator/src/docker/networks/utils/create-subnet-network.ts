import type { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  SubnetInUseError,
  type ManagedContainerNetwork,
} from '../../contracts/managed-containers.port';
import type { ManagedOwner } from '../../contracts/resource-labels';

/** Docker and Podman wording. Podman also calls a network's name "already used". */
const subnetConflict = /overlap|subnet \S+ is already (?:used|in use)/i;

/**
 * Creates an IPv4-only bridge network with the subnet the caller chose. Throws
 * `SubnetInUseError` when another network has it, so the caller can try the next.
 */
export const createSubnetNetwork = async (
  engine: DockerEngineService,
  owner: ManagedOwner,
  { name, subnet, gateway }: ManagedContainerNetwork,
) => {
  try {
    return await engine.mutate(
      () =>
        engine.docker.createNetwork({
          Name: name,
          Driver: 'bridge',
          Internal: false,
          CheckDuplicate: true,
          EnableIPv6: false,
          Labels: engine.labels(owner, 'network'),
          IPAM: {
            Driver: 'default',
            Config: [{ Subnet: subnet, Gateway: gateway }],
          },
        }),
      `Create network ${name}`,
      { resources: [dockerResource.network(name)] },
    );
  } catch (error) {
    if (subnetConflict.test(engine.errorMessage(error)))
      throw new SubnetInUseError(subnet, { cause: error });
    throw error;
  }
};
