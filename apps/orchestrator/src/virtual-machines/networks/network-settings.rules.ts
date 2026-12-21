import {
  directForwardModes,
  editableForwardModes,
  type NetworkBandwidth,
  type NetworkRate,
  type NetworkSettings,
} from '../../libvirt/contracts/libvirt-network-config';
import { isHostOf, parseIp, subnetOf, type IpAddress } from './ip-address';

/** Linux interface names stop at 15 characters. */
const DEVICE = /^[A-Za-z][A-Za-z0-9._-]{0,14}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;
const HOSTNAME =
  /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const MAC = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/;
/** libvirt stores rates as unsigned 32-bit KiB/s. */
const MAX_RATE = 4_294_967_295;
/** Lists in one network stay far below what an administrator types by hand. */
const MAX_ITEMS = 1024;

export type NetworkSettingsErrorCode =
  'invalid' | 'required' | 'duplicate' | 'outside' | 'not_allowed';

/** One refused field. `field` is a dotted path into the settings, such as `ips.0.dhcp.hosts.2.mac`. */
export interface NetworkSettingsError {
  field: string;
  code: NetworkSettingsErrorCode;
}

const isCount = (value: number | null, min: number, max: number): boolean =>
  value === null || (Number.isInteger(value) && value >= min && value <= max);

class Problems {
  readonly list: NetworkSettingsError[] = [];

  add(field: string, code: NetworkSettingsErrorCode): void {
    this.list.push({ field, code });
  }

  check(
    ok: boolean,
    field: string,
    code: NetworkSettingsErrorCode = 'invalid',
  ): void {
    if (!ok) this.add(field, code);
  }
}

const checkRate = (
  problems: Problems,
  rate: NetworkRate | null,
  field: string,
): void => {
  if (!rate) return;
  problems.check(isCount(rate.average, 1, MAX_RATE), `${field}.average`);
  problems.check(isCount(rate.peak, 1, MAX_RATE), `${field}.peak`);
  problems.check(isCount(rate.burst, 1, MAX_RATE), `${field}.burst`);
  if (rate.peak !== null && rate.peak < rate.average) {
    problems.add(`${field}.peak`, 'invalid');
  }
};

const checkBandwidth = (
  problems: Problems,
  bandwidth: NetworkBandwidth | null,
  field: string,
): void => {
  if (!bandwidth) return;
  checkRate(problems, bandwidth.inbound, `${field}.inbound`);
  checkRate(problems, bandwidth.outbound, `${field}.outbound`);
};

const checkUnique = <T>(
  problems: Problems,
  items: readonly T[],
  key: (item: T) => string | null,
  field: (index: number) => string,
): void => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const value = key(item);
    if (value === null) return;
    if (seen.has(value)) problems.add(field(index), 'duplicate');
    seen.add(value);
  });
};

const checkIps = (problems: Problems, settings: NetworkSettings): void => {
  const dhcpFamilies = new Set<string>();
  settings.ips.forEach((ip, index) => {
    const field = `ips.${index}`;
    const address = parseIp(ip.address);
    if (!address || address.family !== ip.family) {
      problems.add(`${field}.address`, 'invalid');
      return;
    }
    const maxPrefix = ip.family === 'ipv4' ? 30 : 126;
    if (!isCount(ip.prefix, 8, maxPrefix)) {
      problems.add(`${field}.prefix`, 'invalid');
      return;
    }
    const subnet = subnetOf(address, ip.prefix);
    problems.check(isHostOf(address, subnet), `${field}.address`);
    if (!ip.dhcp) return;
    if (dhcpFamilies.has(ip.family)) {
      // dnsmasq serves one DHCP range set per address family.
      problems.add(`${field}.dhcp`, 'not_allowed');
    }
    dhcpFamilies.add(ip.family);
    if (ip.family === 'ipv6' && ip.prefix !== 64) {
      problems.add(`${field}.prefix`, 'invalid');
    }
    const inside = (text: string): IpAddress | null => {
      const parsed = parseIp(text);
      return parsed && parsed.family === ip.family && isHostOf(parsed, subnet)
        ? parsed
        : null;
    };
    problems.check(ip.dhcp.ranges.length <= MAX_ITEMS, `${field}.dhcp.ranges`);
    problems.check(ip.dhcp.hosts.length <= MAX_ITEMS, `${field}.dhcp.hosts`);
    ip.dhcp.ranges.forEach((range, rangeIndex) => {
      const rangeField = `${field}.dhcp.ranges.${rangeIndex}`;
      const start = inside(range.start);
      const end = inside(range.end);
      if (!start) problems.add(`${rangeField}.start`, 'outside');
      if (!end) problems.add(`${rangeField}.end`, 'outside');
      if (!start || !end) return;
      if (start.value > end.value) problems.add(`${rangeField}.end`, 'invalid');
      else if (address.value >= start.value && address.value <= end.value) {
        problems.add(`${rangeField}.start`, 'invalid');
      }
    });
    ip.dhcp.hosts.forEach((host, hostIndex) => {
      const hostField = `${field}.dhcp.hosts.${hostIndex}`;
      const hostIp = inside(host.ip);
      if (!hostIp) problems.add(`${hostField}.ip`, 'outside');
      else if (hostIp.value === address.value) {
        problems.add(`${hostField}.ip`, 'invalid');
      }
      if (host.mac !== null) {
        problems.check(MAC.test(host.mac), `${hostField}.mac`);
        problems.check(ip.family === 'ipv4', `${hostField}.mac`, 'not_allowed');
      }
      if (host.name !== null) {
        problems.check(HOSTNAME.test(host.name), `${hostField}.name`);
      }
      if (host.mac === null && host.name === null) {
        problems.add(
          ip.family === 'ipv4' ? `${hostField}.mac` : `${hostField}.name`,
          'required',
        );
      }
    });
    checkUnique(
      problems,
      ip.dhcp.hosts,
      (host) => host.mac,
      (hostIndex) => `${field}.dhcp.hosts.${hostIndex}.mac`,
    );
    checkUnique(
      problems,
      ip.dhcp.hosts,
      (host) => parseIp(host.ip)?.value.toString() ?? null,
      (hostIndex) => `${field}.dhcp.hosts.${hostIndex}.ip`,
    );
  });
  checkUnique(
    problems,
    settings.ips,
    (ip) => parseIp(ip.address)?.value.toString() ?? null,
    (index) => `ips.${index}.address`,
  );
};

/**
 * Pure policy for the settings of an existing network. Returns every refused
 * field, an empty list when libvirt may be asked to store them. Whether the
 * host accepts them (a bridge name in use, an overlapping range) is libvirt's
 * answer.
 */
export const checkNetworkSettings = (
  settings: NetworkSettings,
): NetworkSettingsError[] => {
  const problems = new Problems();
  const { forward, bridge } = settings;
  const mode = forward.mode;
  problems.check(
    (editableForwardModes as readonly string[]).includes(mode),
    'forward.mode',
  );
  const direct = (directForwardModes as readonly string[]).includes(mode);
  const hostBridge = mode === 'bridge';
  const addressed = !direct && !hostBridge;

  problems.check(
    forward.device === null || DEVICE.test(forward.device),
    'forward.device',
  );
  problems.check(forward.interfaces.length <= 64, 'forward.interfaces');
  forward.interfaces.forEach((dev, index) =>
    problems.check(DEVICE.test(dev), `forward.interfaces.${index}`),
  );
  checkUnique(
    problems,
    forward.interfaces,
    (dev) => dev,
    (index) => `forward.interfaces.${index}`,
  );
  if (direct && forward.interfaces.length === 0 && forward.device === null) {
    problems.add('forward.interfaces', 'required');
  }
  if (!direct && !hostBridge && forward.interfaces.length > 0) {
    problems.add('forward.interfaces', 'not_allowed');
  }
  if (forward.natPorts) {
    const { start, end } = forward.natPorts;
    problems.check(mode === 'nat', 'forward.natPorts', 'not_allowed');
    problems.check(isCount(start, 1, 65535), 'forward.natPorts.start');
    problems.check(
      isCount(end, 1, 65535) && end >= start,
      'forward.natPorts.end',
    );
  }

  problems.check(
    bridge.name === null || DEVICE.test(bridge.name),
    'bridge.name',
  );
  if (hostBridge && forward.interfaces.length === 0 && bridge.name === null) {
    problems.add('bridge.name', 'required');
  }
  problems.check(isCount(bridge.delay, 0, 300), 'bridge.delay');
  problems.check(isCount(settings.mtu, 68, 65535), 'mtu');

  if (settings.domain.name !== null) {
    problems.check(addressed, 'domain.name', 'not_allowed');
    problems.check(HOSTNAME.test(settings.domain.name), 'domain.name');
  }

  if (!addressed && settings.ips.length > 0) {
    problems.add('ips', 'not_allowed');
  } else {
    problems.check(settings.ips.length <= 16, 'ips');
    checkIps(problems, settings);
  }

  const { dns } = settings;
  if (!addressed && (dns.forwarders.length > 0 || dns.hosts.length > 0)) {
    problems.add('dns', 'not_allowed');
  }
  problems.check(dns.forwarders.length <= 16, 'dns.forwarders');
  dns.forwarders.forEach((addr, index) =>
    problems.check(parseIp(addr) !== null, `dns.forwarders.${index}`),
  );
  problems.check(dns.hosts.length <= MAX_ITEMS, 'dns.hosts');
  dns.hosts.forEach((host, index) => {
    problems.check(parseIp(host.ip) !== null, `dns.hosts.${index}.ip`);
    if (host.hostnames.length === 0) {
      problems.add(`dns.hosts.${index}.hostnames`, 'required');
    }
    host.hostnames.forEach((hostname, nameIndex) =>
      problems.check(
        HOSTNAME.test(hostname),
        `dns.hosts.${index}.hostnames.${nameIndex}`,
      ),
    );
  });
  checkUnique(
    problems,
    dns.hosts,
    (host) => parseIp(host.ip)?.value.toString() ?? null,
    (index) => `dns.hosts.${index}.ip`,
  );

  problems.check(settings.portGroups.length <= 256, 'portGroups');
  settings.portGroups.forEach((group, index) => {
    problems.check(NAME.test(group.name), `portGroups.${index}.name`);
    problems.check(
      isCount(group.vlanTag, 0, 4095),
      `portGroups.${index}.vlanTag`,
    );
    checkBandwidth(problems, group.bandwidth, `portGroups.${index}.bandwidth`);
  });
  checkUnique(
    problems,
    settings.portGroups,
    (group) => group.name,
    (index) => `portGroups.${index}.name`,
  );
  if (settings.portGroups.filter((group) => group.isDefault).length > 1) {
    problems.add('portGroups', 'duplicate');
  }
  checkBandwidth(problems, settings.bandwidth, 'bandwidth');
  return problems.list;
};
