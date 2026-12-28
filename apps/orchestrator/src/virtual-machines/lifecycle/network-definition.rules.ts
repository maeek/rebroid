import type { NetworkDefinition } from '@rebroid/libvirt-adapter/contracts';
import {
  isHostOf,
  parseIp,
  subnetOf,
  type IpAddress,
} from '../networks/ip-address';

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

const parseIpv4 = (text: string): IpAddress | null => {
  const address = parseIp(text);
  return address?.family === 'ipv4' ? address : null;
};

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
  const own = parseIpv4(address);
  if (!own) return { ok: false, problem: 'address' };
  const subnet = subnetOf(own, prefix);
  if (!isHostOf(own, subnet)) return { ok: false, problem: 'address' };
  const dhcp = input.ipv4.dhcp ?? null;
  if (dhcp) {
    const start = parseIpv4(dhcp.start);
    const end = parseIpv4(dhcp.end);
    if (!start || !end || !isHostOf(start, subnet) || !isHostOf(end, subnet)) {
      return { ok: false, problem: 'dhcp' };
    }
    if (start.value > end.value) return { ok: false, problem: 'dhcp' };
    if (own.value >= start.value && own.value <= end.value) {
      return { ok: false, problem: 'dhcp' };
    }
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
