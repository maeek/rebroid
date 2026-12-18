import type { NetworkDefinition } from '../../libvirt/contracts/libvirt-network';

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;
/** Linux interface names stop at 15 characters. */
const BRIDGE = /^[A-Za-z][A-Za-z0-9._-]{0,14}$/;

export type NetworkDefinitionProblem =
  'name' | 'bridge' | 'address' | 'prefix' | 'dhcp';

export interface NetworkDefinitionInput {
  name: string;
  forward: 'nat' | 'isolated';
  bridge?: string | null;
  ipv4: {
    address: string;
    prefix: number;
    dhcp?: { start: string; end: string } | null;
  };
}

/** The 32-bit value of a dotted IPv4 address, or null when the text is not one. */
export const ipv4ToNumber = (text: string): number | null => {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
};

const maskOf = (prefix: number): number =>
  prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;

/**
 * Pure policy for a network an administrator defines: a safe name, an IPv4
 * address that is a host address of its subnet, and an optional DHCP range
 * inside that subnet that leaves out the network and broadcast addresses and
 * the network's own address. Returns the definition, or what is wrong.
 */
export const checkNetworkDefinition = (
  input: NetworkDefinitionInput,
):
  | { ok: true; definition: NetworkDefinition }
  | { ok: false; problem: NetworkDefinitionProblem } => {
  if (!NAME.test(input.name)) return { ok: false, problem: 'name' };
  const bridge = input.bridge?.trim() ? input.bridge.trim() : null;
  if (bridge !== null && !BRIDGE.test(bridge)) {
    return { ok: false, problem: 'bridge' };
  }
  const { address, prefix } = input.ipv4;
  if (!Number.isInteger(prefix) || prefix < 8 || prefix > 30) {
    return { ok: false, problem: 'prefix' };
  }
  const own = ipv4ToNumber(address);
  if (own === null) return { ok: false, problem: 'address' };
  const mask = maskOf(prefix);
  const network = (own & mask) >>> 0;
  const broadcast = (network | ~mask) >>> 0;
  if (own === network || own === broadcast) {
    return { ok: false, problem: 'address' };
  }
  const dhcp = input.ipv4.dhcp ?? null;
  if (dhcp) {
    const start = ipv4ToNumber(dhcp.start);
    const end = ipv4ToNumber(dhcp.end);
    const inside = (value: number | null): value is number =>
      value !== null && value > network && value < broadcast;
    if (!inside(start) || !inside(end) || start > end) {
      return { ok: false, problem: 'dhcp' };
    }
    if (own >= start && own <= end) return { ok: false, problem: 'dhcp' };
  }
  return {
    ok: true,
    definition: {
      name: input.name,
      forward: input.forward,
      bridge,
      ipv4: { address, prefix, dhcp: dhcp ? { ...dhcp } : null },
    },
  };
};
