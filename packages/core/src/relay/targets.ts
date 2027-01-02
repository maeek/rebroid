import { BlockList, isIP, isIPv4, isIPv6 } from "node:net";
import { networkInterfaces } from "node:os";
import type { RemoteDesktopProblem } from "../contracts/remote-desktop-values";
import { normalizeIpv4Cidr } from "../firewall/policy";
import { containerNetworks } from "./container-bridges";
import { TargetError } from "./target-error";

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

const loopback = subnetList("ipv4", [{ network: "127.0.0.0", prefix: 8 }]);
loopback.addAddress("::1", "ipv6");

/** Metadata services of clouds that are not at a link-local address. */
const neverRemoteIpv4 = subnetList("ipv4", [
  { network: "100.100.100.200", prefix: 32 },
  { network: "168.63.129.16", prefix: 32 },
  { network: "192.0.0.192", prefix: 32 },
]);
const neverRemoteIpv6 = subnetList("ipv6", [
  // Metadata and other services of AWS, and the metadata of Google Cloud, Oracle Cloud and Scaleway.
  { network: "fd00:ec2::", prefix: 32 },
  { network: "fd20:ce::254", prefix: 128 },
  { network: "fd00:c1::a9fe:a9fe", prefix: 128 },
  { network: "fd00:42::42", prefix: 128 },
  // These embed an IPv4 address: translated, NAT64, its local form, 6to4 and Teredo.
  { network: "::ffff:0:0:0", prefix: 96 },
  { network: "64:ff9b::", prefix: 96 },
  { network: "64:ff9b:1::", prefix: 48 },
  { network: "2002::", prefix: 16 },
  { network: "2001::", prefix: 32 },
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

const familyOf = (address: string) => (isIPv4(address) ? "ipv4" : "ipv6");

/** Whether the address is one of these, however it is written. */
export const isOneOf = (address: string, known: readonly string[]): boolean => {
  const family = familyOf(address);
  const list = new BlockList();
  for (const one of known)
    if (isIP(one) !== 0 && familyOf(one) === family)
      list.addAddress(one, family);
  return list.check(address, family);
};

/**
 * Decides which addresses the stream relay, or an agent on its own host, may
 * connect to.
 */
export class RelayTargets {
  private readonly workspaces: BlockList;

  constructor(
    workspaceSubnets: readonly Subnet[],
    /** Read for every request, because bridges come and go. */
    private readonly interfaces = networkInterfaces,
  ) {
    this.workspaces = subnetList("ipv4", workspaceSubnets);
  }

  /** A virtual machine: any unicast address that is neither the host's nor a workspace's. */
  guest(address: string): string {
    if (!this.allowsGuest(address)) throw new TargetError("target_refused");
    return address;
  }

  /**
   * Why no port that a user chose may be opened at `address`, or null when one
   * may: a guest's rules, and no cloud metadata, address in disguise or
   * container of the engine. `isServerAllowed` lets this server itself
   * through, and nothing else.
   */
  refusalOf(
    address: string,
    { isServerAllowed = false } = {},
  ): RemoteDesktopProblem | null {
    if (isIP(address) === 0) return "reserved_address";
    const family = familyOf(address);
    if (this.isHost(address) || loopback.check(address, family))
      return isServerAllowed && this.isServer(address) ? null : "own_address";
    if (this.workspaces.check(address, family) || this.isContainer(address))
      return "container_address";
    const never = isIPv4(address) ? neverRemoteIpv4 : neverRemoteIpv6;
    return never.check(address, family) || !this.allowsGuest(address)
      ? "reserved_address"
      : null;
  }

  /**
   * Whether other computers know this server by the address: one of its own,
   * and neither loopback nor its side of a network of containers.
   */
  isServer(address: string): boolean {
    if (isIP(address) === 0 || !this.isHost(address)) return false;
    const isIpv4 = isIPv4(address);
    const family = familyOf(address);
    return (
      ![
        this.workspaces,
        isIpv4 ? neverIpv4 : neverIpv6,
        isIpv4 ? neverRemoteIpv4 : neverRemoteIpv6,
      ].some((list) => list.check(address, family)) &&
      !this.isContainer(address)
    );
  }

  /** A container workspace: an address of a workspace block that a container can hold. */
  workspace(address: string): string {
    const place = isIPv4(address)
      ? Number(address.split(".")[3]) % WORKSPACE_BLOCK_SIZE
      : 0;
    // The network's own address, its gateway and its broadcast address.
    if (place <= 1 || place === WORKSPACE_BLOCK_SIZE - 1)
      throw new TargetError("target_refused");
    if (!this.workspaces.check(address, "ipv4") || this.isHost(address))
      throw new TargetError("target_refused");
    return address;
  }

  private allowsGuest(address: string): boolean {
    const refused = isIPv4(address)
      ? neverIpv4.check(address, "ipv4") ||
        this.workspaces.check(address, "ipv4")
      : !isIPv6(address) ||
        // A zone names one of the host's links.
        address.includes("%") ||
        neverIpv6.check(address, "ipv6");
    return !refused && !this.isHost(address);
  }

  private isContainer(address: string) {
    const family = familyOf(address);
    const containers = new BlockList();
    for (const network of containerNetworks(this.interfaces())) {
      const [own, prefix] = network.split("/");
      if (familyOf(own) === family)
        containers.addSubnet(own, Number(prefix), family);
    }
    return containers.check(address, family);
  }

  private isHost(address: string) {
    const own = Object.values(this.interfaces()).flatMap((addresses) =>
      (addresses ?? []).map((one) => one.address),
    );
    return isOneOf(address, own);
  }
}
