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
  generation: number;
  revision?: number;
  startup?: true;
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
const APPLICATION_ID = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/;
const CONTAINER_ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const IPV4_ADDRESS =
  /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export const firewallChainName = (applicationId: string) =>
  `RB_APP_${applicationId.replace(/-/g, "").slice(0, 16).toUpperCase()}`;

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

const privateRanges = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"].map(
  (cidr) => ipv4Range(cidr)!,
);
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
      typeof body.allowInternet !== "boolean")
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
  if (startup && (enabled === false || allowCidrs.size > 0 || allowInternet)) {
    throw new InvalidFirewallPolicyError("Invalid startup policy.");
  }
  return {
    applicationId,
    containerId,
    containerIp: source.trim(),
    enabled: enabled !== false,
    allowCidrs: [...allowCidrs],
    ...(allowInternet ? { allowInternet: true } : {}),
    generation,
    ...(revision !== undefined ? { revision } : {}),
    ...(startup ? { startup: true } : {}),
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
  return desired;
};
