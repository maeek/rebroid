import { normalizeIpv4Cidr } from '@rebroid/core/firewall/policy';

const PRIVATE_IPV4 = /^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./;

/**
 * Private IPv4 ranges from /16 to /24, separated by commas, or null when one
 * is not. The stream relay accepts the same ones.
 */
export const parseWorkspaceSubnets = (value: string): string[] | null => {
  const subnets: string[] = [];
  for (const entry of value.split(',')) {
    const [address = '', prefix] = normalizeIpv4Cidr(entry)?.split('/') ?? [];
    const bits = Number(prefix);
    if (!PRIVATE_IPV4.test(address) || bits < 16 || bits > 24) return null;
    const [first, second, third] = address.split('.').map(Number);
    // The range's own address, whichever of its addresses was given.
    const network = third & (0xff << (24 - bits));
    subnets.push(`${first}.${second}.${network}.0/${bits}`);
  }
  return subnets;
};
