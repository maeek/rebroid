import { BlockList, isIP } from 'node:net';
import type { NetworkInterfaceInfo } from 'node:os';

/**
 * The names a container engine and Rebroid give their bridges: Docker's
 * default, Swarm and user-defined networks, Rebroid's egress networks and
 * podman. A bridge an administrator made, such as `br0`, has none of them.
 * `apps/stream-relay/src/container-bridges.ts` holds the same rule for
 * Rebroid's own host, because no package may be used by both.
 */
const containerBridge =
  /^(?:docker0|docker_gwbridge|br-[0-9a-f]{12}|rbeg\d+|(?:cni-)?podman\d+)$/;

/**
 * Whether `address` belongs to a network of the engine's containers on this
 * host. A bridge without a running container is not in `interfaces`, because
 * it has no carrier.
 */
export const isContainerAddress = (
  address: string,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): boolean => {
  const version = isIP(address);
  const family = version === 6 ? 'ipv6' : 'ipv4';
  const networks = new BlockList();
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (!containerBridge.test(name)) continue;
    for (const { cidr } of addresses ?? []) {
      const [own, prefix] = cidr?.split('/') ?? [];
      if (own && isIP(own) === version) {
        networks.addSubnet(own, Number(prefix), family);
      }
    }
  }
  return networks.check(address, family);
};
