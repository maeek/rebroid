import type { NetworkInterfaceInfo } from "node:os";

/**
 * The names a container engine and Rebroid give their bridges: Docker's
 * default, Swarm and user-defined networks, Rebroid's egress networks and
 * podman. A bridge an administrator made, such as `br0`, has none of them.
 * `packages/libvirt-adapter/src/guest/container-bridges.ts` holds the same
 * rule for the guests of virtual machines, because adapters do not use core.
 */
const containerBridge =
  /^(?:docker0|docker_gwbridge|br-[0-9a-f]{12}|rbeg\d+|(?:cni-)?podman\d+)$/;

/**
 * The networks of the engine's containers on this host, as CIDRs. A bridge
 * without a running container is missing, because it has no carrier.
 */
export const containerNetworks = (
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): string[] =>
  Object.entries(interfaces)
    .filter(([name]) => containerBridge.test(name))
    .flatMap(([, addresses]) => addresses ?? [])
    .flatMap(({ cidr }) => cidr ?? []);
