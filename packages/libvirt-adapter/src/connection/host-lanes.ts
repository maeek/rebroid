import type { CallPoolLimits } from './call-pool';

/**
 * The lanes of one host. libvirtd runs 5 calls per client
 * (`max_client_requests`) and then stops reading that connection, keepalive
 * included, and it cannot cancel a call. So calls that can wait get
 * connections of their own and stay below 5 on each. It has 20 workers for
 * all clients (`max_workers`): with the 2 upload connections at most 17 calls
 * of the adapter wait at once, which leaves workers for fast reads and other
 * clients.
 *
 * What a call may do decides its lane. In libvirt 8.0 and 12.10 (QEMU driver):
 *
 * - `events` and `read`: calls that start no job of the machine and touch no
 *   storage. Lookups, lists, `domainGetState`, `domainGetMessages`,
 *   `domainGetControlInfo`, vCPU counts and pins, scheduler, memory, NUMA and
 *   interface parameters, snapshot and checkpoint lists and XML, backup XML,
 *   capabilities, node facts, node devices, networks and their leases,
 *   `domainInterfaceAddresses` from leases and ARP.
 *   `domainGetXmlDesc` starts a job since 11.0: read it with `readDomainXml`.
 * - `slow`: `domainGetBlockInfo`, `domainGetBlockJobInfo`,
 *   `domainGetBlockIoTune`, `domainGetDiskErrors`, `domainMemoryStats`,
 *   `domainGetIothreadInfo`, `domainScreenshot`, `domainGetJobStats` and
 *   `connectGetAllDomainStats` start a job and ask QEMU, for which there is no time limit; with `NOWAIT`
 *   the last one skips a machine whose job is taken, but still starts one on a
 *   machine that hangs since. `domainGetGuestInfo` and the agent source of
 *   `domainInterfaceAddresses` wait for the guest. Reads of a volume or of one
 *   storage pool wait while that pool is refreshed, because it stays locked;
 *   `storageVolLookupByPath` locks every pool, and `storageVolGetInfo` and
 *   `storageVolGetXmlDesc` open the file.
 * - `pools`: listing the storage pools, which locks each of them. It has a
 *   place of its own so that machines that hang cannot stop a host snapshot.
 * - `power`: `domainDestroyFlags` ends QEMU before it waits for the machine's
 *   job, so it works while a change of the machine hangs, and frees it.
 *
 * Lanes do not help when the storage of a host hangs: libvirt then holds the
 * lock of a machine while it opens its files, and listing the machines takes
 * every lock.
 */
export type HostLane =
  'events' | 'read' | 'slow' | 'pools' | 'change' | 'long' | 'power';

/** The lanes for calls that can wait. A task on them has one call waiting at a time. */
const waiting = (connections: number, perConnection: number) => ({
  connections,
  perConnection,
  onePerSubject: true,
});

/** The daemon answers these at once, so many are sent ahead of its 5 at a time. */
const quick = (connections: number) => ({
  connections,
  perConnection: 32,
  onePerSubject: false,
});

export const HOST_LANES: Readonly<Record<HostLane, CallPoolLimits>> = {
  events: quick(1),
  read: quick(2),
  slow: waiting(1, 3),
  pools: waiting(1, 1),
  change: waiting(2, 3),
  long: waiting(1, 3),
  power: waiting(1, 2),
};

/** Volume uploads of one host at once, each on a connection of its own. */
export const MAX_DEDICATED_CLIENTS = 2;

/** The deadline of a call that does not name one. */
export const laneDeadlineMs = (lane: HostLane): number =>
  lane === 'change' || lane === 'long' || lane === 'power' ? 30_000 : 10_000;
