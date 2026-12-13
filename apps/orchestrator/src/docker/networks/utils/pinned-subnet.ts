import { isIPv4 } from 'node:net';

/**
 * A Docker network whose IPv4 subnet is pinned: dynamic attachments (the
 * orchestrator, the display sidecar) draw from the upper half (`ipRange`), and
 * the lower half holds the gateway and one fixed address for the network's
 * primary container (the device, or a gateway's VPN container).
 */
export interface PinnedSubnetPlan {
  subnet: string;
  gateway: string;
  ipRange: string;
  fixedIp: string;
}

/** The smallest subnet with room for a gateway and a fixed host in its lower half. */
export const maxPinnedPrefix = 29;

/** Thrown for a subnet with no room for a fixed address beside the dynamic range. */
export class SubnetTooSmallToPinError extends Error {
  constructor(readonly subnet: string) {
    super(
      `Docker allocated subnet ${subnet}, which is too small to pin a fixed address.`,
    );
  }
}

const toNumber = (address: string) =>
  address.split('.').reduce((value, octet) => value * 256 + Number(octet), 0);

const toAddress = (value: number) =>
  [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.');

const parseCidr = (cidr: string) => {
  const [address, prefixText, extra] = cidr.trim().split('/');
  const prefix = Number(prefixText);
  if (
    extra !== undefined ||
    !address ||
    !isIPv4(address) ||
    !/^\d{1,2}$/.test(prefixText ?? '') ||
    prefix > 32
  ) {
    return null;
  }
  const size = 2 ** (32 - prefix);
  const network = Math.floor(toNumber(address) / size) * size;
  return { network, prefix, size };
};

/** Plans the pinned IPAM configuration for a subnet Docker allocated. */
export const pinnedSubnetPlan = (
  subnet: string,
  gateway: string,
): PinnedSubnetPlan => {
  const parsed = parseCidr(subnet);
  if (!parsed || !isIPv4(gateway)) {
    throw new Error(`Docker allocated an unusable IPv4 subnet: ${subnet}.`);
  }
  const { network, prefix, size } = parsed;
  if (prefix > maxPinnedPrefix) throw new SubnetTooSmallToPinError(subnet);
  const half = size / 2;
  const gatewayValue = toNumber(gateway);
  if (gatewayValue <= network || gatewayValue >= network + half) {
    throw new Error(
      `Docker network gateway ${gateway} is outside the lower half of ${subnet}.`,
    );
  }
  const afterGateway = gatewayValue + 1;
  let fixed = afterGateway;
  if (afterGateway >= network + half) {
    fixed = network + 1 === gatewayValue ? network + 2 : network + 1;
  }
  return {
    subnet: `${toAddress(network)}/${prefix}`,
    gateway,
    ipRange: `${toAddress(network + half)}/${prefix + 1}`,
    fixedIp: toAddress(fixed),
  };
};

interface IpamConfigEntry {
  Subnet?: string;
  Gateway?: string;
  IPRange?: string;
}

/**
 * The fixed address of a pinned network, or null for a network Rebroid did not
 * pin (for example one created before pinning existed).
 */
export const pinnedFixedIp = (config: IpamConfigEntry[] | undefined) => {
  if (config?.length !== 1) return null;
  const [entry] = config;
  if (!entry?.Subnet || !entry.Gateway || !entry.IPRange) return null;
  try {
    const plan = pinnedSubnetPlan(entry.Subnet, entry.Gateway);
    return plan.ipRange === entry.IPRange.trim() ? plan.fixedIp : null;
  } catch {
    return null;
  }
};
