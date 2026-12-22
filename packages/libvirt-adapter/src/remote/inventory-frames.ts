import type { WireError } from '@rebroid/agent-protocol';
import { z } from 'zod';
import type { HostInfo, SafeReason } from '../contracts/libvirt-host';
import type { InventoryChange } from '../contracts/libvirt-inventory-events.port';
import type { MachineDetail } from '../contracts/libvirt-machine';
import type { NetworkSummary } from '../contracts/libvirt-network';
import type { StoragePoolSummary } from '../contracts/libvirt-storage';
import {
  hostInfo,
  machine,
  network,
  pool,
  safeReason,
  uuid,
} from '../operations/results';
import { schemaOf } from '../operations/schema-of';

/** The feed's name on the wire. */
export const INVENTORY_FEED = 'libvirt.inventory.watch';

type ObjectChange = Extract<InventoryChange, { uuid: string }>;

/** One line of the inventory feed. */
export type InventoryFrame =
  | { type: 'host'; state: 'connected'; info: HostInfo }
  | {
      type: 'host';
      state: 'connecting' | 'unreachable' | 'unsupported';
      reason?: SafeReason;
    }
  /** A snapshot follows: its parts in any order, then its end. */
  | { type: 'resynced' }
  | { type: 'machine'; machine: MachineDetail }
  | { type: 'network'; network: NetworkSummary }
  | { type: 'pool'; pool: StoragePoolSummary }
  | { type: 'snapshot'; error: WireError | null }
  | ({ type: 'change' } & Omit<ObjectChange, 'hostId'>);

const framesByType: Readonly<
  Record<InventoryFrame['type'], z.ZodType<InventoryFrame>>
> = {
  host: z.discriminatedUnion('state', [
    z.object({
      type: z.literal('host'),
      state: z.literal('connected'),
      info: hostInfo,
    }),
    z.object({
      type: z.literal('host'),
      state: z.enum(['connecting', 'unreachable', 'unsupported']),
      reason: safeReason.optional(),
    }),
  ]),
  resynced: z.object({ type: z.literal('resynced') }),
  machine: z.object({ type: z.literal('machine'), machine }),
  network: z.object({ type: z.literal('network'), network }),
  pool: z.object({ type: z.literal('pool'), pool }),
  snapshot: z.object({
    type: z.literal('snapshot'),
    error: z
      .object({ type: z.string(), message: z.string() })
      .catchall(z.string().nullable())
      .nullable(),
  }),
  change: z.object({
    type: z.literal('change'),
    kind: schemaOf<ObjectChange['kind']>()(
      z.enum(['machine', 'network', 'storage-pool']),
    ),
    uuid,
    change: schemaOf<ObjectChange['change']>()(
      z.enum([
        'defined',
        'undefined',
        'started',
        'stopped',
        'paused',
        'resumed',
        'config',
      ]),
    ),
  }),
};

const typed = z.object({ type: z.string() });

/** Reads a line. Null for a type this version does not know. Throws when the line is not usable. */
export const readInventoryFrame = (line: unknown): InventoryFrame | null => {
  const { type } = typed.parse(line);
  if (!Object.hasOwn(framesByType, type)) return null;
  return framesByType[type as InventoryFrame['type']].parse(line);
};
