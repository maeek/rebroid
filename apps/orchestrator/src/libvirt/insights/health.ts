import {
  DomainDiskErrorCode,
  DomainMemoryStatTags,
  type DomainMemoryStat,
} from '@rebroid/libvirt-rpc';
import type {
  MachineDiskHealth,
  MachineHealthMessage,
  MachineMemoryHealth,
} from '../contracts/libvirt-machine-insights';

/** The memory statistics libvirt can report, up to the last tag this version knows. */
export const MEMORY_STAT_COUNT = DomainMemoryStatTags.NR;

/** Turns libvirt's disk error number into the contract's name. */
export const diskErrorOf = (code: number): MachineDiskHealth['error'] => {
  if (code === DomainDiskErrorCode.NONE) return 'none';
  if (code === DomainDiskErrorCode.NO_SPACE) return 'no-space';
  return 'unspecified';
};

const KIB = 1024;

/** Reads balloon statistics; a value the guest does not report stays null, never zero. */
export const memoryHealthOf = (
  stats: readonly DomainMemoryStat[],
): MachineMemoryHealth => {
  const byTag = new Map(stats.map(({ tag, val }) => [tag, Number(val)]));
  const kib = (tag: number) => {
    const value = byTag.get(tag);
    return value === undefined ? null : value * KIB;
  };
  const lastUpdate = byTag.get(DomainMemoryStatTags.LAST_UPDATE);
  return {
    actualBytes: kib(DomainMemoryStatTags.ACTUAL_BALLOON),
    availableBytes: kib(DomainMemoryStatTags.AVAILABLE),
    unusedBytes: kib(DomainMemoryStatTags.UNUSED),
    usableBytes: kib(DomainMemoryStatTags.USABLE),
    diskCachesBytes: kib(DomainMemoryStatTags.DISK_CACHES),
    swapInBytes: kib(DomainMemoryStatTags.SWAP_IN),
    swapOutBytes: kib(DomainMemoryStatTags.SWAP_OUT),
    majorFaults: byTag.get(DomainMemoryStatTags.MAJOR_FAULT) ?? null,
    residentBytes: kib(DomainMemoryStatTags.RSS),
    // The guest reports seconds since the epoch; zero means it never did.
    updatedAtMs: lastUpdate ? lastUpdate * 1000 : null,
  };
};

/** The messages of one kind, without empty lines and repeats. */
export const messagesOf = (
  kind: MachineHealthMessage['kind'],
  texts: readonly string[],
): MachineHealthMessage[] =>
  [...new Set(texts.map((text) => text.trim()).filter(Boolean))].map(
    (text) => ({ kind, text }),
  );
