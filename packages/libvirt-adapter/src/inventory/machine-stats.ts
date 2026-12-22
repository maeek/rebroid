import type { TypedParam } from '@rebroid/libvirt-rpc';
import type { MachineStats } from '../contracts/libvirt-machine-stats';

const KIB = 1024;

type Params = ReadonlyMap<string, number | string>;

const paramsOf = (params: readonly TypedParam[]): Params => {
  const map = new Map<string, number | string>();
  for (const { field, value } of params) {
    if (value.type === 7) map.set(field, value.value);
    else if (value.type === 3 || value.type === 4)
      map.set(field, Number(value.value));
    else map.set(field, value.value);
  }
  return map;
};

const num = (params: Params, key: string): number | null => {
  const value = params.get(key);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const kib = (params: Params, key: string): number | null => {
  const value = num(params, key);
  return value === null ? null : value * KIB;
};

const text = (params: Params, key: string): string | null => {
  const value = params.get(key);
  return typeof value === 'string' ? value : null;
};

/** Memory the guest reports as in use: what it sees minus what it can still hand out. */
const usedOf = (params: Params): number | null => {
  const available = kib(params, 'balloon.available');
  if (available === null) return null;
  const free = kib(params, 'balloon.usable') ?? kib(params, 'balloon.unused');
  return free === null ? null : Math.max(0, available - free);
};

/** The `block.N.*` or `net.N.*` entries, in libvirt's order. */
const entriesOf = <T>(
  params: Params,
  prefix: 'block' | 'net',
  read: (key: (suffix: string) => string, target: string) => T,
): T[] => {
  const count = num(params, `${prefix}.count`) ?? 0;
  const entries: T[] = [];
  for (let index = 0; index < count; index += 1) {
    const key = (suffix: string): string => `${prefix}.${index}.${suffix}`;
    const target = text(params, key('name'));
    if (target !== null) entries.push(read(key, target));
  }
  return entries;
};

/**
 * Reads the typed parameters of one `virConnectGetAllDomainStats` record.
 * Null when the machine is not active: libvirt then returns no CPU time.
 */
export const readMachineStats = (
  rawParams: readonly TypedParam[],
  sampledAtMs: number,
): MachineStats | null => {
  const params = paramsOf(rawParams);
  const cpuTimeNs = num(params, 'cpu.time');
  if (cpuTimeNs === null) return null;
  return {
    sampledAtMs,
    cpuTimeNs,
    vcpus: num(params, 'vcpu.current'),
    memory: {
      currentBytes: kib(params, 'balloon.current'),
      maximumBytes: kib(params, 'balloon.maximum'),
      availableBytes: kib(params, 'balloon.available'),
      usedBytes: usedOf(params),
      residentBytes: kib(params, 'balloon.rss'),
    },
    disks: entriesOf(params, 'block', (key, target) => ({
      target,
      readBytes: num(params, key('rd.bytes')),
      writeBytes: num(params, key('wr.bytes')),
      readRequests: num(params, key('rd.reqs')),
      writeRequests: num(params, key('wr.reqs')),
    })),
    interfaces: entriesOf(params, 'net', (key, target) => ({
      target,
      receivedBytes: num(params, key('rx.bytes')),
      sentBytes: num(params, key('tx.bytes')),
      receivedPackets: num(params, key('rx.pkts')),
      sentPackets: num(params, key('tx.pkts')),
    })),
  };
};
