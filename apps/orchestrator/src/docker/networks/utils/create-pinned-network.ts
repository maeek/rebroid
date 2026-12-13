import type Dockerode from 'dockerode';
import type { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { pinnedSubnetPlan } from './pinned-subnet';

const maxAttempts = 3;

/** Docker and Podman wording for a subnet another network already uses. */
const isPoolConflict = (engine: DockerEngineService, error: unknown) =>
  /overlap|already (?:used|in use)/i.test(engine.errorMessage(error));

type NetworkCreateOptions = Omit<Dockerode.NetworkCreateOptions, 'IPAM'>;

/**
 * Creates an IPv4-only bridge network whose subnet is pinned with an
 * `IPRange` over its upper half. Docker picks the subnet from its address
 * pools: a first create reads the allocation, then the network is re-created
 * with it pinned. Another network can take the subnet in between, so a pool
 * conflict starts over. Each step is a short mutation.
 */
export const createPinnedNetwork = async (
  engine: DockerEngineService,
  options: NetworkCreateOptions,
): Promise<Dockerode.Network> => {
  const name = options.Name;
  const resources = { resources: [dockerResource.network(name)] };
  const base = {
    ...options,
    Internal: options.Internal ?? false,
    CheckDuplicate: true,
    EnableIPv6: false,
  };
  for (let attempt = 1; ; attempt += 1) {
    const probe = await engine.mutate(
      () => engine.docker.createNetwork(base),
      `Allocate a subnet for network ${name}`,
      resources,
    );
    const inspect = await engine.read(
      () => probe.inspect() as Promise<Dockerode.NetworkInspectInfo>,
      `Inspect the subnet allocated for network ${name}`,
    );
    const [allocation] = inspect.IPAM?.Config ?? [];
    await engine.mutate(
      () => probe.remove() as Promise<unknown>,
      `Release the subnet probe for network ${name}`,
      resources,
    );
    if (!allocation?.Subnet || !allocation.Gateway) {
      throw new Error(
        `The container engine did not allocate an IPv4 subnet for network ${name}.`,
      );
    }
    const plan = pinnedSubnetPlan(allocation.Subnet, allocation.Gateway);
    try {
      return await engine.mutate(
        () =>
          engine.docker.createNetwork({
            ...base,
            IPAM: {
              Driver: 'default',
              Config: [
                {
                  Subnet: plan.subnet,
                  Gateway: plan.gateway,
                  IPRange: plan.ipRange,
                },
              ],
            },
          }),
        `Create network ${name}`,
        resources,
      );
    } catch (error) {
      if (attempt >= maxAttempts || !isPoolConflict(engine, error)) throw error;
    }
  }
};
