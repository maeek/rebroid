import type { MachineColorKey } from '@rebroid/core/machines/colors';
import type { MachineIconKey } from '@rebroid/core/machines/icons';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';

/** Injection token for the owner lookup of the read model. */
export const MACHINE_OWNERSHIP = Symbol('MACHINE_OWNERSHIP');

/**
 * What Rebroid records about a machine: its owner, tags, note, display name, icon and colour. These are
 * Rebroid's own records, not libvirt's, so they are a separate seam: the read
 * model asks, and the scope rules decide from the owner. Synchronous because
 * it runs for every machine of every list and stream message; the metadata
 * store binds an in-memory view of its table.
 */
export interface MachineOwnership {
  /** The owning user's id, or null for a machine nobody owns. */
  ownerOf(ref: MachineRef): string | null;
  /** Tags, note, display name, icon and colour. A binding without metadata shows every machine without them. */
  metadataOf?(ref: MachineRef): {
    tags: string[];
    note: string;
    displayName: string | null;
    icon: MachineIconKey | null;
    color: MachineColorKey | null;
  };
}
