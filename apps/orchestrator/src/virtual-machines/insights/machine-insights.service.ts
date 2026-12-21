import { Inject, Injectable } from '@nestjs/common';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import { supportsDeviceFields } from '../../libvirt/contracts/libvirt-machine-definition';
import {
  LIBVIRT_MACHINE_INSIGHTS,
  type LibvirtMachineInsightsPort,
  type MachineCompatibility,
  type MachineGuestInfo,
  type MachineHealth,
  type MachinePendingChanges,
  type PendingChange,
} from '../../libvirt/contracts/libvirt-machine-insights';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';

/** The settings an owner may edit, and so may see pending: the editor's resources. */
const ownerSettings = new Set(['setting:processor', 'setting:memory']);
const ownerResourceFields = new Set(['vcpus', 'memoryMiB']);

/** What an owner sees of a pending change: only parts the hardware editor shows them. */
const ownerChange = (change: PendingChange): PendingChange | null => {
  if (change.scope === 'device')
    return supportsDeviceFields(change.kind) ? change : null;
  if (!ownerSettings.has(change.id)) return null;
  const fields = change.fields.filter((field) =>
    ownerResourceFields.has(field.name),
  );
  return fields.length ? { ...change, fields } : null;
};

/** Whether an owner sees every pending change whole, so dropping them all drops nothing hidden from them. */
export const ownerSeesAllPending = (changes: readonly PendingChange[]) =>
  changes.every(
    (change) => ownerChange(change)?.fields.length === change.fields.length,
  );

/** Device ids an owner's editor shows: `disk:`, `interface:` and `graphics:`. */
const ownerSubject = (subject: string) =>
  subject === 'setting:vcpus' ||
  ['disk:', 'interface:', 'graphics:'].some((prefix) =>
    subject.startsWith(prefix),
  );

/**
 * Read-only insights into a machine: what it gets at its next start, what the
 * host supports for it, its health and what its guest agent reports. Every
 * read is for callers who can see the machine; an owner-scoped caller sees no
 * host paths, no hypervisor messages and only the devices and settings their
 * hardware editor shows. Nothing here changes a machine.
 */
@Injectable()
export class MachineInsightsService {
  constructor(
    @Inject(LIBVIRT_MACHINE_INSIGHTS)
    private readonly insights: LibvirtMachineInsightsPort,
    private readonly model: InventoryReadModel,
  ) {}

  async pendingChanges(
    caller: Caller,
    ref: MachineRef,
  ): Promise<MachinePendingChanges> {
    this.assertVisible(caller, ref);
    const result = await this.insights.pendingChanges(ref);
    if (caller.scope === 'all') return result;
    return {
      ...result,
      changes: result.changes
        .map(ownerChange)
        .filter((change) => change !== null),
      // The XML names host paths and devices an owner's editor does not show.
      xml: null,
    };
  }

  async compatibility(
    caller: Caller,
    ref: MachineRef,
  ): Promise<MachineCompatibility> {
    this.assertVisible(caller, ref);
    const result = await this.insights.compatibility(ref);
    if (caller.scope === 'all') return result;
    return {
      ...result,
      target: { ...result.target, emulator: null },
      checks: result.checks.filter((check) => ownerSubject(check.subject)),
    };
  }

  async health(caller: Caller, ref: MachineRef): Promise<MachineHealth> {
    this.assertVisible(caller, ref);
    const result = await this.insights.health(ref);
    return caller.scope === 'all' ? result : { ...result, messages: [] };
  }

  async guest(caller: Caller, ref: MachineRef): Promise<MachineGuestInfo> {
    this.assertVisible(caller, ref);
    return this.insights.guest(ref);
  }

  /** A machine outside the caller's scope is `NotFound`, as one that does not exist. */
  private assertVisible(caller: Caller, ref: MachineRef) {
    if (!this.model.isVisible(caller, ref))
      throw new LibvirtAdapterError('NotFound');
  }
}
