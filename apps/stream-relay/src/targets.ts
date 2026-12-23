import { BlockList, isIPv4, isIPv6 } from "node:net";
import { networkInterfaces } from "node:os";
import { normalizeIpv4Cidr } from "@rebroid/core/firewall/policy";
import { RelayError } from "./relay-error";

interface Subnet {
  network: string;
  prefix: number;
}

const subnetList = (family: "ipv4" | "ipv6", subnets: readonly Subnet[]) => {
  const list = new BlockList();
  for (const { network, prefix } of subnets)
    list.addSubnet(network, prefix, family);
  return list;
};

// One list per family: a list with the IPv4-mapped range matches every IPv4 address.
const neverIpv4 = subnetList("ipv4", [
  { network: "0.0.0.0", prefix: 8 },
  { network: "127.0.0.0", prefix: 8 },
  { network: "169.254.0.0", prefix: 16 },
  // Multicast, reserved and broadcast.
  { network: "224.0.0.0", prefix: 3 },
]);
const neverIpv6 = subnetList("ipv6", [
  // Unspecified, loopback and IPv4-compatible.
  { network: "::", prefix: 96 },
  // IPv4-mapped.
  { network: "::ffff:0:0", prefix: 96 },
  { network: "fe80::", prefix: 10 },
  { network: "ff00::", prefix: 8 },
]);

const privateIpv4 = subnetList("ipv4", [
  { network: "10.0.0.0", prefix: 8 },
  { network: "172.16.0.0", prefix: 12 },
  { network: "192.168.0.0", prefix: 16 },
]);

/** Every workspace network is a /28 whose first address is the host's bridge. */
const WORKSPACE_BLOCK_SIZE = 16;

/** Private IPv4 ranges from /16 to /24, separated by commas, or null when one is not. */
export const parseWorkspaceSubnets = (value: string): Subnet[] | null => {
  const subnets: Subnet[] = [];
  for (const entry of value.split(",")) {
    const [network, prefix] = normalizeIpv4Cidr(entry)?.split("/") ?? [];
    if (!network || !privateIpv4.check(network, "ipv4")) return null;
    if (Number(prefix) < 16 || Number(prefix) > 24) return null;
    subnets.push({ network, prefix: Number(prefix) });
  }
  return subnets;
};

const interfaceAddresses = () =>
  Object.values(networkInterfaces()).flatMap((addresses) =>
    (addresses ?? []).map(({ address }) => address),
  );

/** Decides which addresses the relay may connect to. */
export class RelayTargets {
  private readonly workspaces: BlockList;

  constructor(
    workspaceSubnets: readonly Subnet[],
    /** Read for every request, because bridges come and go. */
    private readonly hostAddresses: () => string[] = interfaceAddresses,
  ) {
    this.workspaces = subnetList("ipv4", workspaceSubnets);
  }

  /** A virtual machine: any unicast address that is neither the host's nor a workspace's. */
  guest(address: string): string {
    const refused = isIPv4(address)
      ? neverIpv4.check(address, "ipv4") ||
        this.workspaces.check(address, "ipv4")
      : !isIPv6(address) ||
        // A zone names one of the host's links.
        address.includes("%") ||
        neverIpv6.check(address, "ipv6");
    if (refused || this.isHost(address)) throw new RelayError("target_refused");
    return address;
  }

  /** A container workspace: an address of a workspace block that a container can hold. */
  workspace(address: string): string {
    const place = isIPv4(address)
      ? Number(address.split(".")[3]) % WORKSPACE_BLOCK_SIZE
      : 0;
    // The network's own address, its gateway and its broadcast address.
    if (place <= 1 || place === WORKSPACE_BLOCK_SIZE - 1)
      throw new RelayError("target_refused");
    if (!this.workspaces.check(address, "ipv4") || this.isHost(address))
      throw new RelayError("target_refused");
    return address;
  }

  private isHost(address: string) {
    const [isFamily, family] = isIPv4(address)
      ? ([isIPv4, "ipv4"] as const)
      : ([isIPv6, "ipv6"] as const);
    const own = new BlockList();
    for (const hostAddress of this.hostAddresses())
      if (isFamily(hostAddress)) own.addAddress(hostAddress, family);
    return own.check(address, family);
  }
}
