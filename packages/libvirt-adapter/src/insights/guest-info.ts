import {
  IPAddrType,
  type DomainInterface,
  type TypedParam,
} from '@rebroid/libvirt-rpc';
import type {
  GuestFilesystem,
  GuestInterface,
  MachineGuestInfo,
} from '../contracts/libvirt-machine-insights';

type GuestFacts = Pick<
  MachineGuestInfo,
  'hostname' | 'os' | 'timezone' | 'filesystems'
>;

const paramsOf = (params: readonly TypedParam[]) => {
  const values = new Map<string, string | number>();
  for (const { field, value } of params) {
    values.set(
      field,
      typeof value.value === 'bigint' ? Number(value.value) : value.value,
    );
  }
  const text = (field: string) => {
    const value = values.get(field);
    return typeof value === 'string' && value !== '' ? value : null;
  };
  const number = (field: string) => {
    const value = values.get(field);
    return typeof value === 'number' ? value : null;
  };
  return { text, number };
};

/**
 * Reads `virDomainGetGuestInfo`'s typed parameters: `hostname`, `os.*`,
 * `timezone.name` and `fs.<n>.*`. Users are never asked for.
 */
export const guestFactsOf = (params: readonly TypedParam[]): GuestFacts => {
  const { text, number } = paramsOf(params);
  const filesystems: GuestFilesystem[] = [];
  for (let index = 0; index < (number('fs.count') ?? 0); index += 1) {
    const prefix = `fs.${index}`;
    const disks: string[] = [];
    for (
      let disk = 0;
      disk < (number(`${prefix}.disk.count`) ?? 0);
      disk += 1
    ) {
      const alias = text(`${prefix}.disk.${disk}.alias`);
      if (alias) disks.push(alias);
    }
    filesystems.push({
      mountpoint: text(`${prefix}.mountpoint`) ?? '',
      name: text(`${prefix}.name`) ?? '',
      type: text(`${prefix}.fstype`) ?? '',
      totalBytes: number(`${prefix}.total-bytes`),
      usedBytes: number(`${prefix}.used-bytes`),
      disks,
    });
  }
  const osFields = {
    id: text('os.id'),
    name: text('os.pretty-name') ?? text('os.name'),
    version: text('os.version'),
    kernel: text('os.kernel-release'),
    machine: text('os.machine'),
  };
  return {
    hostname: text('hostname'),
    os: Object.values(osFields).some((value) => value !== null)
      ? osFields
      : null,
    timezone: text('timezone.name'),
    filesystems,
  };
};

/** Interfaces with their addresses; the loopback interface is left out. */
export const guestInterfacesOf = (
  interfaces: readonly DomainInterface[],
): GuestInterface[] =>
  interfaces
    .filter((iface) => iface.name !== 'lo')
    .map((iface) => ({
      name: iface.name,
      mac: iface.hwaddr?.toLowerCase() ?? null,
      addresses: iface.addrs.map((address) => ({
        address: address.addr,
        prefix: address.prefix,
        family: address.type === IPAddrType.IPV6 ? 'ipv6' : 'ipv4',
      })),
    }));
