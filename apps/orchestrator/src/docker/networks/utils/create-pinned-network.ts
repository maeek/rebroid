import type Dockerode from 'dockerode';
import { SerialQueue } from '../../../common/serial-queue';
import type { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  maxPinnedPrefix,
  pinnedSubnetPlan,
  SubnetTooSmallToPinError,
} from './pinned-subnet';

const maxAttempts = 3;

/**
 * Probing, releasing and pinning a subnet is one step for the whole process:
 * otherwise two creates probe the same free subnet and both pin it.
 */
const pinnedNetworkCreation = new SerialQueue();

/** Docker and Podman wording for a subnet another network already uses. */
const isPoolConflict = (engine: DockerEngineService, error: unknown) =>
  /overlap|already (?:used|in use)/i.test(engine.errorMessage(error));

type NetworkCreateOptions = Omit<Dockerode.NetworkCreateOptions, 'IPAM'>;

export interface PinnedNetworkOptions {
  /**
   * Who needs the network's fixed address, named in the error when the
   * engine's address pool hands out subnets too small to pin. Null keeps the
   * unpinned network instead, whose containers get dynamic addresses.
   */
  fixedAddressFor: string | null;
}

/**
 * Creates an IPv4-only bridge network whose subnet is pinned with an
 * `IPRange` over its upper half. Docker picks the subnet from its address
 * pools: a first create reads the allocation, then the network is re-created
 * with it pinned. Creates run one at a time in this process; a network created
 * elsewhere can still take the subnet in between, so a pool conflict starts
 * over. Each step is a short mutation.
 */
export const createPinnedNetwork = (
  engine: DockerEngineService,
  options: NetworkCreateOptions,
  pinning: PinnedNetworkOptions,
): Promise<Dockerode.Network> =>
  pinnedNetworkCreation.run(() => createPinned(engine, options, pinning));

const createPinned = async (
  engine: DockerEngineService,
  options: NetworkCreateOptions,
  { fixedAddressFor }: PinnedNetworkOptions,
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
    let plan: ReturnType<typeof pinnedSubnetPlan> | null = null;
    let planError: unknown = null;
    try {
      if (allocation?.Subnet && allocation.Gateway) {
        plan = pinnedSubnetPlan(allocation.Subnet, allocation.Gateway);
      }
    } catch (error) {
      planError = error;
    }
    // The probe is already a usable network, just with dynamic addresses only.
    if (planError instanceof SubnetTooSmallToPinError && !fixedAddressFor)
      return probe;
    await engine.mutate(
      () => probe.remove() as Promise<unknown>,
      `Release the subnet probe for network ${name}`,
      resources,
    );
    if (planError instanceof SubnetTooSmallToPinError) {
      throw new Error(
        `The container engine gave network ${name} the subnet ${planError.subnet}, which is too small to give ${fixedAddressFor} a fixed address. Configure address pools of /${maxPinnedPrefix} or larger.`,
      );
    }
    if (planError) throw planError;
    if (!plan) {
      throw new Error(
        `The container engine did not allocate an IPv4 subnet for network ${name}.`,
      );
    }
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
