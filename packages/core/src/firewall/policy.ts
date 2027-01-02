/** Routes a device's internet-bound traffic through an egress gateway with host policy routing. */
export interface FirewallPolicyEgress {
  /** IPv4 address of the gateway container on its egress network. */
  gatewayIp: string;
  /** Host bridge interface of the egress network. */
  egressBridge: string;
  /** Host bridge interface of the device's per-app network. */
  sourceBridge: string;
  /** Gateway route table, from `EGRESS_ROUTE_TABLE_MIN` to `EGRESS_ROUTE_TABLE_MAX`. */
  table: number;
}

export interface FirewallPolicy {
  applicationId: string;
  containerId: string;
  containerIp: string;
  enabled: boolean;
  allowCidrs: string[];
  /**
   * Also allow public internet destinations. Local and private networks stay
   * blocked except for `allowCidrs` and DNS.
   */
  allowInternet?: true;
  /**
   * The container may not open connections to the host's own addresses. Replies
   * to connections the host opened still pass.
   */
  blockHost?: true;
  generation: number;
  revision?: number;
  startup?: true;
  /**
   * Installed whether or not `enabled` is set: a disabled (unrestricted) policy with an egress
   * section gets the routing and its fail-closed rules without destination filtering.
   */
  egress?: FirewallPolicyEgress;
}

export type FirewallAgentPolicy = Omit<FirewallPolicy, "applicationId">;

export class InvalidFirewallPolicyError extends Error {}

const MAX_ALLOW_CIDRS = 256;

/**
 * Destinations a device set to internet-only access cannot reach: private,
 * carrier-grade NAT, link-local, multicast and reserved IPv4 ranges.
 */
export const LOCAL_NETWORK_CIDRS = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "224.0.0.0/4",
  "240.0.0.0/4",
] as const;
/** Rule 1 of a routed device: the main table without its default route. */
export const EGRESS_RULE_PRIORITY_MAIN = 15200;
/** Rule 2 of a routed device: the gateway table. */
export const EGRESS_RULE_PRIORITY_GATEWAY = 15201;
/** The firewall agent removes any rule in this priority range that it did not install. */
export const EGRESS_RULE_PRIORITY_MIN = 15200;
export const EGRESS_RULE_PRIORITY_MAX = 15299;
/** The firewall agent removes any route in this table range that it did not install. */
export const EGRESS_ROUTE_TABLE_MIN = 52000;
export const EGRESS_ROUTE_TABLE_MAX = 52999;
/** Metric of the unreachable default that keeps a gateway table closed without its gateway route. */
export const EGRESS_UNREACHABLE_METRIC = 4278198272;

export const egressRouteTable = (slot: number) => {
  const table = EGRESS_ROUTE_TABLE_MIN + slot;
  if (
    !Number.isSafeInteger(slot) ||
    slot < 0 ||
    table > EGRESS_ROUTE_TABLE_MAX
  ) {
    throw new RangeError("Egress route table slot is out of range.");
  }
  return table;
};

const APPLICATION_ID = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/;
const CONTAINER_ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const IPV4_ADDRESS =
  /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
// Linux interface names; "." and ".." are reserved.
const INTERFACE_NAME = /^(?!\.{1,2}$)[a-zA-Z0-9_.-]{1,15}$/;

const chainSuffix = (applicationId: string) =>
  applicationId.replace(/-/g, "").slice(0, 16).toUpperCase();

/** Of 28 characters at most, as iptables allows no more. */
export const firewallChainName = (applicationId: string, prefix = "RB_APP") =>
  `${prefix}_${chainSuffix(applicationId)}`;

/** The fail-closed chain a routed device's forwarded traffic passes first. */
export const egressChainName = (applicationId: string) =>
  `RB_EG_${chainSuffix(applicationId)}`;

export const normalizeIpv4Cidr = (value: string) => {
  const [address, prefix = "32", extra] = value.trim().split("/");
  if (
    extra !== undefined ||
    !IPV4_ADDRESS.test(address) ||
    !/^\d{1,2}$/.test(prefix)
  ) {
    return null;
  }

  const numericPrefix = Number(prefix);
  return numericPrefix <= 32 ? `${address}/${numericPrefix}` : null;
};

const parseJsonStringArray = (value: string) => {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
};

export const parseAllowCidrs = (value: string) =>
  parseJsonStringArray(value)
    .map((item) => normalizeIpv4Cidr(item))
    .filter((item): item is string => Boolean(item));

const isBroadInternetCidr = (cidr: string) => {
  const normalized = cidr.trim().toLowerCase();
  return normalized === "0.0.0.0/0" || normalized === "::/0";
};

const ipv4Range = (cidr: string) => {
  const normalized = normalizeIpv4Cidr(cidr);
  if (!normalized) {
    return null;
  }

  const [address, rawPrefix] = normalized.split("/");
  const octets = address.split(".").map(Number);
  const prefix = Number(rawPrefix);
  const value = octets.reduce((result, octet) => result * 256 + octet, 0);
  const size = 2 ** (32 - prefix);
  const start = Math.floor(value / size) * size;
  return { start, end: start + size - 1 };
};

/** The ranges of a local network. Link-local addresses are none: clouds serve credentials there. */
export const PRIVATE_NETWORK_CIDRS = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
] as const;
const privateRanges = PRIVATE_NETWORK_CIDRS.map((cidr) => ipv4Range(cidr)!);

/** Whether every address of the range is on a local network. */
export const isPrivateNetworkCidr = (cidr: string): boolean => {
  const range = ipv4Range(cidr);
  return (
    range !== null &&
    privateRanges.some(
      ({ start, end }) => start <= range.start && range.end <= end,
    )
  );
};

export const ipv4CidrsOverlap = (left: string, right: string): boolean => {
  const a = ipv4Range(left);
  const b = ipv4Range(right);
  return a !== null && b !== null && a.start <= b.end && b.start <= a.end;
};
const broadPublicAddressCount = 2 ** 16;

export const allowsBroadInternetAccess = (cidrs: string[]) => {
  if (cidrs.some(isBroadInternetCidr)) {
    return true;
  }

  const ranges = cidrs
    .map(ipv4Range)
    .filter((range): range is NonNullable<typeof range> => Boolean(range))
    .sort((left, right) => left.start - right.start);
  let coveredThrough = -1;
  let publicAddresses = 0;
  for (const range of ranges) {
    const start = Math.max(range.start, coveredThrough + 1);
    if (start > range.end) continue;
    let addressCount = range.end - start + 1;
    for (const privateRange of privateRanges) {
      addressCount -= Math.max(
        0,
        Math.min(range.end, privateRange.end) -
          Math.max(start, privateRange.start) +
          1,
      );
    }
    publicAddresses += addressCount;
    if (publicAddresses >= broadPublicAddressCount) return true;
    coveredThrough = range.end;
  }

  return false;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonnegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const isFirewallApplicationId = (value: unknown): value is string =>
  typeof value === "string" && APPLICATION_ID.test(value);

const validateEgress = (
  value: unknown,
  containerIp: string,
): FirewallPolicyEgress => {
  const invalid = () => new InvalidFirewallPolicyError("Invalid egress route.");
  if (!isRecord(value)) throw invalid();
  const { gatewayIp, egressBridge, sourceBridge, table } = value;
  if (
    typeof gatewayIp !== "string" ||
    !IPV4_ADDRESS.test(gatewayIp) ||
    gatewayIp === containerIp ||
    typeof egressBridge !== "string" ||
    !INTERFACE_NAME.test(egressBridge) ||
    typeof sourceBridge !== "string" ||
    !INTERFACE_NAME.test(sourceBridge) ||
    sourceBridge === egressBridge ||
    typeof table !== "number" ||
    !Number.isSafeInteger(table) ||
    table < EGRESS_ROUTE_TABLE_MIN ||
    table > EGRESS_ROUTE_TABLE_MAX
  ) {
    throw invalid();
  }
  return { gatewayIp, egressBridge, sourceBridge, table };
};

/**
 * Rejects policies that would install different routes into one gateway table, or route one
 * egress bridge through more than one table.
 */
export const assertCompatibleEgress = (policies: Iterable<FirewallPolicy>) => {
  const byTable = new Map<number, FirewallPolicyEgress>();
  const tableByBridge = new Map<string, number>();
  for (const { egress } of policies) {
    if (!egress) continue;
    const sharedTable = byTable.get(egress.table);
    const bridgeTable = tableByBridge.get(egress.egressBridge);
    if (
      (sharedTable &&
        (sharedTable.gatewayIp !== egress.gatewayIp ||
          sharedTable.egressBridge !== egress.egressBridge)) ||
      (bridgeTable !== undefined && bridgeTable !== egress.table)
    ) {
      throw new InvalidFirewallPolicyError("Conflicting egress route.");
    }
    byTable.set(egress.table, egress);
    tableByBridge.set(egress.egressBridge, egress.table);
  }
};

export const validatePolicy = (
  applicationId: unknown,
  body: unknown,
): FirewallPolicy => {
  if (!isFirewallApplicationId(applicationId)) {
    throw new InvalidFirewallPolicyError("Invalid application id.");
  }
  if (!isRecord(body)) throw new InvalidFirewallPolicyError("Invalid policy.");
  const { containerId, containerIp, generation, revision, enabled } = body;
  if (typeof containerId !== "string" || !CONTAINER_ID.test(containerId)) {
    throw new InvalidFirewallPolicyError("Invalid container id.");
  }
  if (
    (enabled !== undefined && typeof enabled !== "boolean") ||
    (body.startup !== undefined && typeof body.startup !== "boolean") ||
    (body.allowInternet !== undefined &&
      typeof body.allowInternet !== "boolean") ||
    (body.blockHost !== undefined && typeof body.blockHost !== "boolean")
  ) {
    throw new InvalidFirewallPolicyError("Invalid policy flags.");
  }
  const startup = body.startup === true;
  const allowInternet = body.allowInternet === true;
  const source = typeof containerIp === "string" ? containerIp : "";
  const sourceCidr = normalizeIpv4Cidr(source);
  if (
    !sourceCidr ||
    (startup
      ? !/\/([1-9]|[12]\d|3[0-2])$/.test(source) || sourceCidr !== source
      : source.includes("/"))
  ) {
    throw new InvalidFirewallPolicyError("Invalid container address.");
  }
  if (!isNonnegativeInteger(generation)) {
    throw new InvalidFirewallPolicyError("Invalid policy generation.");
  }
  if (revision !== undefined && (!isNonnegativeInteger(revision) || startup)) {
    throw new InvalidFirewallPolicyError("Invalid policy revision.");
  }
  if (
    !Array.isArray(body.allowCidrs) ||
    body.allowCidrs.length > MAX_ALLOW_CIDRS
  ) {
    throw new InvalidFirewallPolicyError("Invalid allowlist.");
  }
  const allowCidrs = new Set<string>();
  for (const value of body.allowCidrs) {
    const cidr =
      typeof value === "string" && value.includes("/")
        ? normalizeIpv4Cidr(value)
        : null;
    if (!cidr)
      throw new InvalidFirewallPolicyError("Only IPv4 CIDRs are supported.");
    allowCidrs.add(cidr);
  }
  if (
    startup &&
    (enabled === false ||
      allowCidrs.size > 0 ||
      allowInternet ||
      body.egress !== undefined)
  ) {
    throw new InvalidFirewallPolicyError("Invalid startup policy.");
  }
  const egress =
    body.egress === undefined
      ? undefined
      : validateEgress(body.egress, source.trim());
  return {
    applicationId,
    containerId,
    containerIp: source.trim(),
    enabled: enabled !== false,
    allowCidrs: [...allowCidrs],
    ...(allowInternet ? { allowInternet: true } : {}),
    ...(body.blockHost === true ? { blockHost: true } : {}),
    generation,
    ...(revision !== undefined ? { revision } : {}),
    ...(startup ? { startup: true } : {}),
    ...(egress ? { egress } : {}),
  };
};

export const validatePolicies = (body: unknown) => {
  if (!isRecord(body) || !Array.isArray(body.policies)) {
    throw new InvalidFirewallPolicyError("Invalid policy list.");
  }
  const desired = new Map<string, FirewallPolicy>();
  for (const row of body.policies) {
    if (!isRecord(row)) throw new InvalidFirewallPolicyError("Invalid policy.");
    const policy = validatePolicy(row.applicationId, row);
    desired.set(policy.applicationId, policy);
  }
  assertCompatibleEgress(desired.values());
  return desired;
};
