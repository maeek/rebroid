import type {
  DiskSource,
  MachineDefinition,
  MachineStorageDisk,
} from '@rebroid/libvirt-adapter/contracts';

/** A CD drive by its name in the guest, and what is in it. Null: no disc. */
interface CdDrive {
  target: string;
  source: DiskSource | null;
}

/** The CD drives a machine has now, and those of its next start. */
export interface CdDrives {
  running: boolean;
  now: CdDrive[];
  nextStart: CdDrive[];
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

const storedSource = (fields: Record<string, unknown>): DiskSource | null => {
  const pool = text(fields.pool);
  const volume = text(fields.volume);
  if (pool && volume) return { kind: 'volume', pool, volume };
  const path = text(fields.file);
  if (path) return { kind: 'file', path };
  return text(fields.sourceType) === 'file' ? null : { kind: 'other' };
};

export const cdDrivesOf = (
  disks: readonly MachineStorageDisk[],
  definition: Pick<MachineDefinition, 'devices' | 'running' | 'persistent'>,
): CdDrives => ({
  running: definition.running,
  now: disks
    .filter(({ device }) => device === 'cdrom')
    .map(({ target, source }) => ({ target, source })),
  nextStart: definition.persistent
    ? definition.devices.flatMap(({ kind, fields }) => {
        const target = text(fields.target);
        return kind === 'disk' && fields.device === 'cdrom' && target
          ? [{ target, source: storedSource(fields) }]
          : [];
      })
    : [],
});

type HoldsTools = (source: DiskSource) => boolean;

/**
 * Where a disc goes: over the guest tools that are in, else into an empty
 * drive, else into the last one, whose disc comes out. The last, because a
 * machine starts from the first. A null target is a new drive.
 */
export const driveForTools = (
  { now }: CdDrives,
  holdsTools: HoldsTools,
): { target: string | null; replacesDisc: boolean } => {
  const free =
    now.find(({ source }) => source !== null && holdsTools(source)) ??
    now.find(({ source }) => source === null);
  if (free) return { target: free.target, replacesDisc: false };
  const last = now.at(-1);
  return { target: last?.target ?? null, replacesDisc: last !== undefined };
};

/** The drives that hold guest tools, now or from the next start. */
export const drivesWithTools = (
  { now, nextStart }: CdDrives,
  holdsTools: HoldsTools,
): string[] => [
  ...new Set(
    [...now, ...nextStart]
      .filter(({ source }) => source !== null && holdsTools(source))
      .map(({ target }) => target),
  ),
];
