import { Injectable } from '@nestjs/common';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';

/** Injection token for the owner lookup of the read model. */
export const MACHINE_OWNERSHIP = Symbol('MACHINE_OWNERSHIP');

/**
 * Who owns a machine. Ownership is Rebroid's own record (ticket 10), not
 * libvirt's, so it is a separate seam: the read model asks, and the scope
 * rules decide from the answer. Synchronous because it runs for every machine
 * of every list and stream message; ticket 10 binds an in-memory view.
 */
export interface MachineOwnership {
  /** The owning user's id, or null for a machine nobody owns. */
  ownerOf(ref: MachineRef): string | null;
}

/** Until ticket 10 every machine is unowned, so only `all` sees machines. */
@Injectable()
export class UnownedMachines implements MachineOwnership {
  ownerOf(): null {
    return null;
  }
}
