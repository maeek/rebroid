import { Injectable } from '@nestjs/common';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';

/** Injection token for the owner lookup of the read model. */
export const MACHINE_OWNERSHIP = Symbol('MACHINE_OWNERSHIP');

/**
 * What Rebroid records about a machine: its owner, tags and note. These are
 * Rebroid's own records, not libvirt's, so they are a separate seam: the read
 * model asks, and the scope rules decide from the owner. Synchronous because
 * it runs for every machine of every list and stream message; the metadata
 * store binds an in-memory view of its table.
 */
export interface MachineOwnership {
  /** The owning user's id, or null for a machine nobody owns. */
  ownerOf(ref: MachineRef): string | null;
  /** Tags and note. A binding without metadata shows every machine without them. */
  metadataOf?(ref: MachineRef): { tags: string[]; note: string };
}

/** Every machine is unowned, so only `all` sees machines. A default for tests. */
@Injectable()
export class UnownedMachines implements MachineOwnership {
  ownerOf(): null {
    return null;
  }
}
