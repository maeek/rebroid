import type { DockerCleanUpSettings } from "./docker-clean-up";

/** Values of the Docker contracts that forms in the browser check with, kept apart from zod. */

/** What Docker allows as a name of a container. */
export const containerNamePattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,127}$/;

const account = "[a-zA-Z0-9_][a-zA-Z0-9_.-]*";
/** A user of a container by its name or id, with a group or without one. */
export const containerUserPattern = new RegExp(`^${account}(?::${account})?$`);
export const maxContainerUserLength = 128;

/** Another name of a container on one network, as other containers may ask for it. */
export const networkAliasPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,252}$/;
export const maxNetworkAliases = 32;

/** Any printable character of ASCII but the `=` that ends the name of a variable. */
export const environmentNamePattern = /^[!-<>-~]{1,255}$/;
export const maxEnvironmentValueLength = 100_000;

export const portProtocols = ["tcp", "udp", "sctp"] as const;
export type PortProtocol = (typeof portProtocols)[number];

export const restartPolicyNames = [
  "no",
  "always",
  "unless-stopped",
  "on-failure",
] as const;

/** The least that Docker takes as a limit. */
export const minContainerMemoryBytes = 6 * 1024 * 1024;
export const nanoCpusPerCpu = 1_000_000_000;
export const minContainerNanoCpus = nanoCpusPerCpu / 100;

export const volumeNamePattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/;
/** An absolute path without `.` and `..`. Docker separates paths with a colon, so none may hold one. */
export const mountTargetPattern =
  /^(?:\/(?!\.{1,2}(?:\/|$))[^/:\p{Cc}]+)+\/?$/u;

export const containerMountTypes = ["volume", "bind", "tmpfs"] as const;
export type ContainerMountType = (typeof containerMountTypes)[number];

/**
 * Whether something can be mounted from here: a folder or file of the host, a
 * volume by its name, or null for a volume without one and for a `tmpfs`.
 */
export const isMountSource = (
  type: ContainerMountType,
  source: string | null,
): boolean => {
  if (type === "tmpfs") return source === null;
  if (type === "volume")
    return source === null || volumeNamePattern.test(source);
  return source !== null && (source === "/" || mountTargetPattern.test(source));
};

/** A place on the host where something listens. */
export interface HostPort {
  protocol: string;
  /** Null for all addresses of the host. */
  hostIp: string | null;
  /** Null when Docker chooses a free one. */
  hostPort: number | null;
}

/** Whether both listen on the same address, which `0.0.0.0` and `::` make all of their kind. */
const sharesAddress = (one: string | null, other: string | null) => {
  if (one === null || other === null || one === other) return true;
  if (one.includes(":") !== other.includes(":")) return false;
  return [one, other].some((ip) => ip === "0.0.0.0" || ip === "::");
};

/** Whether only one of the two can have its port. */
export const hostPortsClash = (one: HostPort, other: HostPort): boolean =>
  one.hostPort !== null &&
  one.hostPort === other.hostPort &&
  one.protocol === other.protocol &&
  sharesAddress(one.hostIp, other.hostIp);

/** What a network of Docker says about its addresses. */
export interface NetworkAddresses {
  /** With their prefix, such as `172.20.0.0/16` or `fd00:20::/64`. */
  subnets: readonly string[];
  gateways: readonly string[];
}

/** Why a network cannot give a container the address that somebody chose. */
export type FixedAddressProblem =
  | "not-an-address"
  /** The network has no subnet of this version of IP. */
  | "no-subnet"
  | "outside-subnets"
  /** The first address of a subnet, or the last one of an IPv4 subnet. */
  | "reserved"
  | "gateway";

export type IpVersion = 4 | 6;

// Addresses are compared as text of zeros and ones, because browsers are
// served a JavaScript without big numbers of its own.

const inBits = (values: number[], width: number) =>
  values.map((value) => value.toString(2).padStart(width, "0")).join("");

const ipv4Bits = (address: string) => {
  const parts = address.split(".");
  // A leading zero means octal to some readers, so the engine refuses it.
  const isIpv4 =
    parts.length === 4 &&
    parts.every(
      (part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) < 256,
    );
  return isIpv4 ? inBits(parts.map(Number), 8) : null;
};

/** Writes an IPv4 address at the end of an IPv6 address as the two groups it is. */
const withoutIpv4Tail = (address: string) =>
  address.replace(/:([\d.]+\.[\d.]+)$/, (whole, tail: string) => {
    const bits = ipv4Bits(tail);
    if (bits === null) return whole;
    const [high, low] = [bits.slice(0, 16), bits.slice(16)].map((group) =>
      parseInt(group, 2).toString(16),
    );
    return `:${high}:${low}`;
  });

const ipv6Bits = (address: string) => {
  const halves = withoutIpv4Tail(address).split("::");
  if (halves.length > 2) return null;
  const [head, rest] = halves.map((half) => (half ? half.split(":") : []));
  const known = [...head, ...(rest ?? [])];
  if (!known.every((group) => /^[0-9a-f]{1,4}$/i.test(group))) return null;
  const missing = 8 - known.length;
  if (rest ? missing < 1 : missing !== 0) return null;
  const zeros = Array<string>(missing).fill("0");
  const groups = [...head, ...zeros, ...(rest ?? [])];
  return inBits(
    groups.map((group) => parseInt(group, 16)),
    16,
  );
};

const bitsOf = (address: string, version: IpVersion) =>
  version === 4 ? ipv4Bits(address) : ipv6Bits(address);

/** The part of the address that all addresses of the subnet share. */
const networkPartOf = (subnet: string, version: IpVersion) => {
  const [address, prefix = "", ...more] = subnet.trim().split("/");
  const bits = bitsOf(address, version);
  const isSubnet =
    bits !== null &&
    more.length === 0 &&
    /^\d{1,3}$/.test(prefix) &&
    Number(prefix) <= bits.length;
  return isSubnet ? bits.slice(0, Number(prefix)) : null;
};

const isReserved = (hostPart: string, version: IpVersion) => {
  if (version === 6) return /^0+$/.test(hostPart);
  // One or two addresses leave no room for reserved ones.
  return hostPart.length > 1 && /^(0+|1+)$/.test(hostPart);
};

/**
 * Whether a network can give a container this address, by what the network
 * says about itself. Only the engine knows which addresses are taken.
 */
export const fixedAddressProblem = (
  address: string,
  version: IpVersion,
  { subnets, gateways }: NetworkAddresses,
): FixedAddressProblem | null => {
  const bits = bitsOf(address, version);
  if (bits === null) return "not-an-address";
  const networkParts = subnets
    .map((subnet) => networkPartOf(subnet, version))
    .filter((part) => part !== null);
  if (networkParts.length === 0) return "no-subnet";
  const networkPart = networkParts.find((part) => bits.startsWith(part));
  if (networkPart === undefined) return "outside-subnets";
  if (isReserved(bits.slice(networkPart.length), version)) return "reserved";
  const isGateway = gateways.some(
    (gateway) => bitsOf(gateway.split("/")[0], version) === bits,
  );
  return isGateway ? "gateway" : null;
};

/** What a clean-up can remove, in the order it does: a container frees its network, image and volumes. */
export const cleanUpKinds = [
  "containers",
  "networks",
  "images",
  "volumes",
  "buildCache",
] as const;
export type CleanUpKind = (typeof cleanUpKinds)[number];

/**
 * Which images count as unused: those without a name, which a newer image took
 * over, or every image that no container and no machine of Rebroid needs.
 */
export const imageCleanUpScopes = ["untagged", "all"] as const;
export type ImageCleanUpScope = (typeof imageCleanUpScopes)[number];

/** For how many days something can be told to be unused before a clean-up takes it. */
export const maxCleanUpDays = 365;

/** What a clean-up removes until an administrator chooses. */
export const defaultDockerCleanUpSettings: DockerCleanUpSettings = {
  containers: { include: true, days: 0 },
  networks: { include: true, days: 0 },
  images: { include: true, scope: "untagged", days: 0 },
  volumes: { include: false },
  buildCache: { include: false, days: 7 },
};
